#!/usr/bin/env bun
// ND-10 (specs/native-distribution.md AC11): the whole Moduo Native update loop on a real Mac.
// Builds three TEST bundles (`native:bundle --features e2e`: ad hoc signed, the ND-3 test key,
// identity "Moduo Native E2E"), runs the update server Worker with `wrangler dev` on a local R2,
// publishes to it with the real publish code (native-publish.ts) and manifests signed by the test
// key (native-manifest.ts), then:
//
//   1. installs N in a writable folder, opens it, and waits for it to stage N+1;
//   2. quits it and opens it again: the launch hands N+1 to the supervisor, which swaps it in
//      and sees it get ready (the installed app is N+1, the old one gone);
//   3. N+1 stages N+2, a build that never gets ready (`e2e-never-ready`); quit and open again:
//      the supervisor swaps it in, waits 15 s for its ready receipt, swaps N+1 back, reopens it
//      and marks N+2 bad; the reopened N+1 says so.
//
//   bun scripts/native/update-e2e.ts [--work <dir>] [--keep]
//
// Never touches an installed Moduo Native: the test identity has its own bundle id, Keychain
// items and data folder (~/Library/Application Support/com.moduo.native.e2e, wiped before and
// after unless --keep). Nothing leaves the Mac: Supabase and PostHog are off in these builds,
// and the server is 127.0.0.1. Env: WRANGLER (default the CI pin), E2E_PORT (8787).
// Exit 0: the loop works. 1: a step failed (the logs are copied to <work>/logs). 2: usage.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { packNative, testPrivateKey } from "../release/native-manifest";
import {
  type Bucket,
  DMG,
  postPublishChecks,
  publish,
  r2Missing,
  zipName,
} from "../release/native-publish";
import { E2E_APP } from "./bundle";

const ROOT = resolve(import.meta.dir, "../..");
const SERVER_DIR = join(ROOT, "infra/update-server");
const CHANNEL = "staging";
const BUCKET = "moduo-releases";
/** The ND-3 test key's id (apps/native/crates/updater/tests/fixtures/vectors.json). */
export const TEST_KEY_ID = "dbd2a2df";
const ARCH = process.arch === "arm64" ? "aarch64" : "x86_64";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const log = (line: string) => console.log(`[update-e2e] ${line}`);

function sh(cmd: string[], opts: { cwd?: string; env?: Record<string, string> } = {}): string {
  const res = Bun.spawnSync(cmd, {
    cwd: opts.cwd ?? ROOT,
    env: { ...process.env, ...opts.env },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (res.exitCode !== 0)
    throw new Error(`${cmd.join(" ")} exited ${res.exitCode}: ${res.stderr.toString().trim()}`);
  return res.stdout.toString();
}

/**
 * The pids of the app running from `exe` (its `Contents/MacOS/moduo-app`), from `ps -axo
 * pid=,command=`; the update supervisor (the same binary with --apply-update) isn't the app.
 */
export function appPids(ps: string, exe: string): number[] {
  return ps
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(.*)$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .filter(
      ([, , cmd]) =>
        cmd === exe || (cmd!.startsWith(`${exe} `) && !cmd!.includes("--apply-update")),
    )
    .map(([, pid]) => Number(pid));
}

/** Polls `done` every second until it is true, or throws naming `what` after `seconds`. */
export async function waitFor(what: string, seconds: number, done: () => boolean): Promise<void> {
  const until = Date.now() + seconds * 1000;
  while (!done()) {
    if (Date.now() > until) throw new Error(`timed out after ${seconds} s waiting for ${what}`);
    await sleep(1000);
  }
}

/** The local R2 that `wrangler dev --persist-to` serves, as native-publish's Bucket. */
function localBucket(wrangler: string[], persist: string): Bucket {
  const at = ["--local", "--persist-to", persist];
  return {
    async get(key) {
      const res = Bun.spawnSync(
        [...wrangler, "r2", "object", "get", `${BUCKET}/${key}`, ...at, "--pipe"],
        {
          cwd: SERVER_DIR,
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      if (res.exitCode === 0) return res.stdout.toString();
      const err = `${res.stderr.toString()}${res.stdout.toString()}`;
      if (r2Missing(err)) return null;
      throw new Error(`local R2 get ${key}: ${err}`);
    },
    async put(p) {
      let file = p.file;
      if (file === undefined) {
        file = join(persist, "..", `put-${process.pid}.json`);
        writeFileSync(file, p.body ?? "");
      }
      sh(
        [
          ...wrangler,
          "r2",
          "object",
          "put",
          `${BUCKET}/${p.key}`,
          ...at,
          "--file",
          file,
          "--content-type",
          p.contentType,
          "--cache-control",
          p.cacheControl,
        ],
        { cwd: SERVER_DIR },
      );
    },
  };
}

interface Ctx {
  work: string;
  origin: string;
  wrangler: string[];
  persist: string;
  apps: string;
  installed: string;
  exe: string;
  dataDir: string;
}

function build(ctx: Ctx, build: number, features: string, gitSha: string): string {
  const out = join(ctx.work, `build-${build}`);
  log(`building ${build} (${features})`);
  const res = Bun.spawnSync(
    [
      process.execPath,
      "--no-env-file",
      "scripts/native/bundle.ts",
      "--arch",
      ARCH,
      "--channel",
      CHANNEL,
      "--features",
      features,
      "--out",
      out,
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        MODUO_BUILD: String(build),
        MODUO_VERSION: `0.0.0-e2e.${build}`,
        MODUO_GIT_SHA: gitSha,
        MODUO_UPDATE_SERVER: ctx.origin,
        // No backend and no PostHog: a test build reaches nothing but the local update server.
        PUBLIC_SUPABASE_URL: "http://127.0.0.1:9",
        PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-no-backend",
        PUBLIC_POSTHOG_KEY: "",
        PUBLIC_POSTHOG_HOST: "",
      },
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  if (res.exitCode !== 0) throw new Error(`native:bundle for ${build} exited ${res.exitCode}`);
  return join(out, `${E2E_APP.name}.app`);
}

/** The update files for one build, as _native-release.yml stages them: zip, manifest, signature. */
function pack(ctx: Ctx, app: string, build: number, gitSha: string): string {
  const dir = join(ctx.work, `publish-${build}`);
  mkdirSync(dir, { recursive: true });
  const zip = join(dir, zipName(ARCH));
  sh(["ditto", "-c", "-k", "--keepParent", app, zip]);
  // publish() uploads the .dmg too; nothing in this run reads it.
  writeFileSync(join(dir, DMG), "update-e2e placeholder, not a disk image\n");
  packNative({
    file: zip,
    channel: CHANNEL,
    target: "darwin",
    arch: ARCH,
    build,
    version: `0.0.0-e2e.${build}`,
    gitSha,
    minOs: E2E_APP.minOs,
    keyId: TEST_KEY_ID,
    privateKey: testPrivateKey(),
  });
  return dir;
}

async function publishBuild(ctx: Ctx, dir: string) {
  const r = await publish({
    bucket: localBucket(ctx.wrangler, ctx.persist),
    dir,
    channel: CHANNEL,
    archs: [ARCH],
  });
  if (!r.published)
    throw new Error(`build ${r.build} not published (the channel is at ${r.current})`);
  const check = await postPublishChecks({
    origin: ctx.origin,
    channel: CHANNEL,
    dir,
    archs: [ARCH],
    channelConfig: null,
  });
  if (check.errors.length > 0)
    throw new Error(`the server doesn't offer ${r.build}: ${check.errors.join("; ")}`);
  log(`published ${r.build}; the server offers it`);
}

const pids = (ctx: Ctx) => appPids(sh(["/bin/ps", "-axo", "pid=,command="]), ctx.exe);
const installedBuild = (ctx: Ctx) =>
  Number(
    sh([
      "/usr/bin/plutil",
      "-extract",
      "CFBundleVersion",
      "raw",
      "-o",
      "-",
      join(ctx.installed, "Contents/Info.plist"),
    ]).trim(),
  );
const stagingDir = (ctx: Ctx, build: number) =>
  join(ctx.apps, `.${E2E_APP.name}.app.update-${build}`);
const staged = (ctx: Ctx, build: number) => existsSync(join(stagingDir(ctx, build), ".verified"));

function logs(ctx: Ctx): string {
  const dir = join(ctx.dataDir, "logs");
  if (!existsSync(dir)) return "";
  return readdirSync(dir)
    .sort()
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .join("");
}

function rejected(ctx: Ctx): number[] {
  const file = join(ctx.dataDir, "update-rejected");
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map(Number) : [];
}

function open(ctx: Ctx) {
  sh(["/usr/bin/open", "-n", ctx.installed]);
}

/** Asks the app to quit as the supervisor does (Cocoa's terminate, never forced). */
const TERMINATE = `ObjC.import('AppKit');
function run(a) {
  const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(a[0]));
  if (!app || app.isNil()) return 'gone';
  return app.terminate ? 'yes' : 'no';
}`;

async function quit(ctx: Ctx) {
  for (const pid of pids(ctx))
    sh(["/usr/bin/osascript", "-l", "JavaScript", "-e", TERMINATE, String(pid)]);
  await waitFor("the app to quit", 30, () => pids(ctx).length === 0);
}

async function startServer(ctx: Ctx, port: number) {
  log(`starting the update server on ${ctx.origin}`);
  const server = Bun.spawn(
    [
      ...ctx.wrangler,
      "dev",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      // Without it the Worker sees the custom domain's host (updates.moduo.app) in request.url,
      // and offers downloads from there.
      "--local-upstream",
      `127.0.0.1:${port}`,
      "--persist-to",
      ctx.persist,
      "--log-level",
      "warn",
    ],
    {
      cwd: SERVER_DIR,
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" },
      stdout: Bun.file(join(ctx.work, "wrangler.log")),
      stderr: Bun.file(join(ctx.work, "wrangler.err.log")),
    },
  );
  const until = Date.now() + 180_000;
  for (;;) {
    try {
      const res = await fetch(`${ctx.origin}/native/${CHANNEL}/darwin/${ARCH}?build=1`);
      if (res.status === 204) return server;
    } catch {
      // not up yet
    }
    if (server.exitCode !== null || Date.now() > until) {
      server.kill();
      throw new Error("wrangler dev didn't start: see wrangler.log / wrangler.err.log");
    }
    await sleep(1000);
  }
}

async function loop(ctx: Ctx) {
  const gitSha = sh(["git", "rev-parse", "HEAD"]).trim();
  // Fresh, increasing build numbers per run, so nothing a previous run left can match.
  const n = Math.floor(Date.now() / 1000);
  const appN = build(ctx, n, "e2e", gitSha);
  const appN1 = build(ctx, n + 1, "e2e", gitSha);
  const appN2 = build(ctx, n + 2, "e2e-never-ready", gitSha);
  const pubN1 = pack(ctx, appN1, n + 1, gitSha);
  const pubN2 = pack(ctx, appN2, n + 2, gitSha);

  await publishBuild(ctx, pubN1);
  mkdirSync(ctx.apps, { recursive: true });
  sh(["ditto", appN, ctx.installed]);

  log(`1/3 install ${n}, open it, wait for it to stage ${n + 1}`);
  open(ctx);
  await waitFor(`${n} to stage ${n + 1}`, 240, () => staged(ctx, n + 1));
  await quit(ctx);
  // N+1 checks as soon as it runs, and finds N+2.
  await publishBuild(ctx, pubN2);

  log(`2/3 open again: the launch applies ${n + 1}`);
  open(ctx);
  await waitFor(
    `${n + 1} applied and ready`,
    120,
    () =>
      logs(ctx).includes("update applied") &&
      installedBuild(ctx) === n + 1 &&
      !existsSync(stagingDir(ctx, n + 1)) &&
      pids(ctx).length > 0,
  );
  log(`${n + 1} is installed and running`);

  log(`3/3 ${n + 1} stages ${n + 2} (never ready); open again: it rolls back`);
  await waitFor(`${n + 1} to stage ${n + 2}`, 240, () => staged(ctx, n + 2));
  await quit(ctx);
  open(ctx);
  await waitFor(
    `${n + 2} rolled back to ${n + 1}`,
    180,
    () =>
      logs(ctx).includes("update rolled back: not ready within 15 s") &&
      installedBuild(ctx) === n + 1 &&
      rejected(ctx).includes(n + 2) &&
      pids(ctx).length > 0,
  );
  await waitFor("the reopened app to say it stayed", 60, () =>
    logs(ctx).includes("the last update was rolled back"),
  );
  await waitFor(`${n + 2}'s files to go`, 60, () => !existsSync(stagingDir(ctx, n + 2)));
  log(`${n + 2} never got ready: ${n + 1} is back, running, and ${n + 2} is marked bad`);
}

export function parseArgs(argv: string[]): { work?: string; keep: boolean } {
  const out: { work?: string; keep: boolean } = { keep: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--keep") out.keep = true;
    else if (argv[i] === "--work" && argv[i + 1]) out.work = resolve(argv[++i]!);
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return out;
}

async function main(): Promise<number> {
  if (process.platform !== "darwin") {
    console.error("update-e2e: macOS only");
    return 2;
  }
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(
      `update-e2e: ${(err as Error).message}\nusage: bun scripts/native/update-e2e.ts [--work <dir>] [--keep]`,
    );
    return 2;
  }
  const work =
    args.work ?? mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), "native-update-e2e-"));
  mkdirSync(work, { recursive: true });
  const port = Number(process.env.E2E_PORT ?? 8787);
  const apps = join(work, "Applications");
  const installed = join(apps, `${E2E_APP.name}.app`);
  const ctx: Ctx = {
    work,
    origin: `http://127.0.0.1:${port}`,
    wrangler: (process.env.WRANGLER ?? "npx --yes wrangler@4.147.0").split(/\s+/).filter(Boolean),
    persist: join(work, "wrangler-state"),
    apps,
    installed,
    exe: join(installed, "Contents/MacOS", E2E_APP.exe),
    dataDir: join(process.env.HOME ?? "", "Library/Application Support", E2E_APP.id),
  };
  rmSync(ctx.dataDir, { recursive: true, force: true });
  rmSync(ctx.persist, { recursive: true, force: true });
  rmSync(apps, { recursive: true, force: true });
  const started = Date.now();
  let server: ReturnType<typeof Bun.spawn> | undefined;
  let code = 0;
  try {
    server = await startServer(ctx, port);
    await loop(ctx);
    log(`the update loop works (${Math.round((Date.now() - started) / 1000)} s)`);
  } catch (err) {
    code = 1;
    console.error(`::error::update-e2e: ${(err as Error).message}`);
    console.error(logs(ctx).split("\n").slice(-60).join("\n"));
  } finally {
    await quit(ctx).catch(() => undefined);
    server?.kill();
    if (existsSync(join(ctx.dataDir, "logs")))
      cpSync(join(ctx.dataDir, "logs"), join(work, "logs"), { recursive: true });
    if (!args.keep) rmSync(ctx.dataDir, { recursive: true, force: true });
  }
  log(`work folder: ${work}`);
  return code;
}

if (import.meta.main) process.exit(await main());
