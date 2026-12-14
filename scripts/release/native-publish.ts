#!/usr/bin/env bun
// Publishes a Moduo Native build to R2 and checks the live update server offers it (ND-5,
// specs/native-distribution.md AC6). _native-release.yml's publish job runs it after
// native-manifest.ts verify; the update server (infra/update-server/src/native.ts) reads:
//
//   native/<channel>/builds/<build>/Moduo-Native_<arch>.zip, Moduo-Native.dmg,
//       manifest-<arch>.sig, manifest-<arch>.json      immutable, written first
//   native/<channel>/latest.json  {"build": N}           the pointer, written last, only forward
//
// The build number is the commit's time, so a re-run of the same commit publishes under the same
// number, and a pointer at or past it means nothing is written at all. A pointer that can't be
// read (anything but "not there") stops the run before any write.
//
//   bun scripts/release/native-publish.ts publish --dir <dir> --channel <c>
//       uploads with `$WRANGLER r2 object …` into `$BUCKET`, or a notice when the pointer is at or past the build
//   bun scripts/release/native-publish.ts check --dir <dir> --channel <c> --origin <url>
//       [--channel-config <the KV value native:<c>, or none>]
//       the post-publish checks against the live server; with the channel's settings, a 204 from
//       the update check fails unless the channel is paused or partly rolled out
//   bun scripts/release/native-publish.ts current --channel <c> --origin <url>
//       the channel's published build (from the latest .dmg redirect), empty when none
//   bun scripts/release/native-publish.ts key-id
//       the id of MODUO_NATIVE_KEY's public key, for native-manifest.ts pack --key-id
//
// Exit 0: done. 1: failed. 2: usage.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { keyIdOf } from "./native-manifest";
import { publicKeyOf } from "./ota-manifest";

export const ARCHS = ["aarch64", "x86_64"];
export const DMG = "Moduo-Native.dmg";
export const TARGET = "darwin";
export const zipName = (arch: string) => `Moduo-Native_${arch}.zip`;

const IMMUTABLE = "public, max-age=31536000, immutable";
const TYPES: Record<string, string> = {
  ".zip": "application/zip",
  ".dmg": "application/x-apple-diskimage",
  ".json": "application/json",
  ".sig": "text/plain; charset=utf-8",
};

/** One R2 write: a local file, or a small body (the pointer). */
export interface Put {
  key: string;
  file?: string;
  body?: string;
  contentType: string;
  cacheControl: string;
}

/** The bucket as the publish step sees it: get is null for "not there" and throws on anything else. */
export interface Bucket {
  get(key: string): Promise<string | null>;
  put(p: Put): Promise<void>;
}

export const pointerKey = (channel: string) => `native/${channel}/latest.json`;

/** The build a pointer names; throws unless it is {"build": <positive integer>}. */
export function parsePointer(text: string): number {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`the pointer is not JSON: ${JSON.stringify(text.slice(0, 80))}`);
  }
  const build = (value as { build?: unknown } | null)?.build;
  if (typeof build !== "number" || !Number.isSafeInteger(build) || build <= 0) {
    throw new Error(`the pointer holds no build number: ${JSON.stringify(text.slice(0, 80))}`);
  }
  return build;
}

export const pointerJson = (build: number) => JSON.stringify({ build });

/** Forward only: a build is published only when it is newer than the channel's pointer. */
export function shouldPublish(current: number | null, build: number): boolean {
  return current === null || build > current;
}

/** True when wrangler's error says the object isn't there, as opposed to any other failure. */
export function r2Missing(stderr: string): boolean {
  // Only R2's own wording: a looser match ("command not found", an npm 404) would read as "no
  // pointer", the one case that could move the pointer backwards.
  return /The specified key does not exist|NoSuchKey|\b10007\b/.test(stderr);
}

/** One manifest's build, after checking its channel, arch and file. */
function manifestBuild(dir: string, channel: string, arch: string): number {
  const name = `manifest-${arch}.json`;
  const file = path.join(dir, name);
  if (!existsSync(file)) throw new Error(`${name} is missing from ${dir}`);
  const m = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  const problem =
    m.channel !== channel
      ? `is for channel ${String(m.channel)}, not ${channel}`
      : m.arch !== arch
        ? `names arch ${String(m.arch)}`
        : m.file !== zipName(arch)
          ? `names file ${String(m.file)}, not ${zipName(arch)}`
          : null;
  if (problem) throw new Error(`${name} ${problem}`);
  const build = m.build;
  if (typeof build !== "number" || !Number.isSafeInteger(build) || build <= 0) {
    throw new Error(`${name} has no build number`);
  }
  return build;
}

/**
 * The build the folder's manifests name, after checking they agree with each other, the channel,
 * their arch and the zip they name.
 */
export function buildOf(dir: string, channel: string, archs: string[]): number {
  const builds = archs.map((arch) => manifestBuild(dir, channel, arch));
  if (builds.length === 0) throw new Error("no arch to publish");
  if (new Set(builds).size !== 1) {
    throw new Error(`the manifests disagree on the build (${builds.join(", ")})`);
  }
  return builds[0]!;
}

/** Every write, in order: zips, the .dmg, signatures, manifests, then the pointer. */
export function publishPlan(input: {
  dir: string;
  channel: string;
  build: number;
  archs: string[];
}): Put[] {
  const prefix = `native/${input.channel}/builds/${input.build}/`;
  const names = [
    ...input.archs.map(zipName),
    DMG,
    ...input.archs.map((a) => `manifest-${a}.sig`),
    // The manifests last among the files: the server offers a build only once its manifest is there.
    ...input.archs.map((a) => `manifest-${a}.json`),
  ];
  const files: Put[] = names.map((name) => {
    const file = path.resolve(input.dir, name);
    if (!existsSync(file) || statSync(file).size === 0)
      throw new Error(`${name} is missing or empty in ${input.dir}`);
    return {
      key: prefix + name,
      file,
      contentType: TYPES[path.extname(name)]!,
      cacheControl: IMMUTABLE,
    };
  });
  return [
    ...files,
    {
      key: pointerKey(input.channel),
      body: pointerJson(input.build),
      contentType: "application/json",
      cacheControl: "no-store",
    },
  ];
}

/** Publishes the folder's build unless the pointer is already at or past it. */
export async function publish(input: {
  bucket: Bucket;
  dir: string;
  channel: string;
  archs: string[];
}): Promise<{ published: boolean; build: number; current: number | null }> {
  const build = buildOf(input.dir, input.channel, input.archs);
  const plan = publishPlan({ dir: input.dir, channel: input.channel, build, archs: input.archs });
  const raw = await input.bucket.get(pointerKey(input.channel));
  const current = raw === null ? null : parsePointer(raw);
  if (!shouldPublish(current, build)) return { published: false, build, current };
  for (const p of plan) await input.bucket.put(p);
  return { published: true, build, current };
}

// ── The live server ─────────────────────────────────────────────────────────────────────────────

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** The channel's published build, read from where the latest .dmg redirects; null when none. */
export async function currentBuild(input: {
  origin: string;
  channel: string;
  fetch?: Fetch;
}): Promise<number | null> {
  const f = input.fetch ?? fetch;
  const res = await f(`${input.origin}/download/native/${input.channel}/latest/${DMG}`, {
    redirect: "manual",
  });
  if (res.status === 404) return null;
  const location = res.headers.get("location") ?? "";
  const m = new RegExp(
    `/download/native/${input.channel}/builds/(\\d+)/${DMG.replace(".", "\\.")}$`,
  ).exec(location);
  if (res.status < 300 || res.status >= 400 || !m) {
    throw new Error(`latest/${DMG} answered HTTP ${res.status} ${location}`.trim());
  }
  return Number(m[1]);
}

type Report = { errors: string[]; warnings: string[] };

/** Waits for latest/ to reach `build` (or pass it); the build it last saw, null when none. */
async function settledBuild(
  input: {
    origin: string;
    channel: string;
    fetch: Fetch;
    sleep: (ms: number) => Promise<void>;
    tries: number;
  },
  build: number,
  report: Report,
): Promise<number | null> {
  let current: number | null = null;
  for (let i = 0; i < input.tries; i++) {
    try {
      current = await currentBuild(input);
    } catch (err) {
      current = null;
      if (i === input.tries - 1) report.errors.push((err as Error).message);
    }
    if (current !== null && current >= build) return current;
    if (i < input.tries - 1) await sleep(input.sleep);
  }
  return current;
}

const sleep = (fn: (ms: number) => Promise<void>) => fn(10_000);

/** The offer the update check makes to one arch, against the manifest and signature published. */
async function checkOffer(
  input: {
    origin: string;
    channel: string;
    dir: string;
    fetch: Fetch;
    channelConfig?: string | null;
  },
  build: number,
  arch: string,
  report: Report,
): Promise<void> {
  const url = `${input.origin}/native/${input.channel}/${TARGET}/${arch}?build=0&install=ci-post-publish`;
  const res = await input.fetch(url);
  if (res.status === 204) {
    // The server answers 204 for a pause or a partial rollout, and also for a pointer, manifest or
    // signature it can't read. Only the first two are fine, so with the channel's settings known
    // (the KV value `native:<channel>`), a 204 they don't explain is an error.
    if (input.channelConfig !== undefined && !mayWithhold(input.channelConfig)) {
      report.errors.push(
        `${arch}: the update check answers 204 though the channel is neither paused nor partly rolled out`,
      );
    } else {
      report.warnings.push(
        `${arch}: the update check answers 204 (the channel is paused or not rolled out to everyone)`,
      );
    }
    return;
  }
  if (res.status !== 200) {
    report.errors.push(`${arch}: the update check answers HTTP ${res.status}`);
    return;
  }
  const body = (await res.json()) as Record<string, unknown>;
  if (typeof body.build === "number" && body.build > build) {
    report.warnings.push(`${arch}: the server offers the newer build ${body.build}`);
    return;
  }
  const problem = offerProblem(input, build, arch, body);
  if (problem) report.errors.push(`${arch}: ${problem}`);
}

/**
 * True when the channel's settings (the raw KV value, null when unset) let the server withhold an
 * offer: paused, or rolled out to less than everyone. As the server reads them
 * (infra/update-server/src/server.ts parseConfig): unset is 100% and unpaused, unreadable is paused.
 */
export function mayWithhold(raw: string | null): boolean {
  if (raw === null) return false;
  try {
    const value = JSON.parse(raw) as { rollout?: unknown; paused?: unknown } | null;
    if (typeof value !== "object" || value === null) return true;
    const rollout = value.rollout ?? 100;
    const paused = value.paused ?? false;
    if (typeof rollout !== "number" || !Number.isFinite(rollout) || typeof paused !== "boolean")
      return true;
    return paused || rollout < 100;
  } catch {
    return true;
  }
}

function offerProblem(
  input: { origin: string; channel: string; dir: string },
  build: number,
  arch: string,
  body: Record<string, unknown>,
): string | null {
  const manifest = readFileSync(path.join(input.dir, `manifest-${arch}.json`), "utf8");
  const signature = readFileSync(path.join(input.dir, `manifest-${arch}.sig`), "utf8").trim();
  const wantUrl = `${input.origin}/download/native/${input.channel}/builds/${build}/${zipName(arch)}`;
  if (body.status !== "update" || body.build !== build)
    return `offers build ${String(body.build)}, not ${build}`;
  if (body.manifest !== manifest) return "the offered manifest is not the one published";
  if (body.signature !== signature) return "the offered signature is not the one published";
  if (body.url !== wantUrl) return `the offered url is ${String(body.url)}, not ${wantUrl}`;
  return null;
}

/**
 * After publishing: the server offers the build (its exact manifest and signature) to each arch,
 * every file answers, and latest/Moduo-Native.dmg redirects to this build. A newer build already
 * on the channel, or a channel that is paused or rolled out to 0% (204), is a warning; anything
 * else is an error. The pointer gets a few tries to settle.
 */
export async function postPublishChecks(input: {
  origin: string;
  channel: string;
  dir: string;
  archs: string[];
  fetch?: Fetch;
  sleep?: (ms: number) => Promise<void>;
  tries?: number;
  /** The KV value `native:<channel>` (null when unset); left out, a 204 is only a warning. */
  channelConfig?: string | null;
}): Promise<{ build: number } & Report> {
  const ctx = {
    ...input,
    fetch: input.fetch ?? fetch,
    sleep: input.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))),
    tries: input.tries ?? 6,
  };
  const build = buildOf(input.dir, input.channel, input.archs);
  const report: Report = { errors: [], warnings: [] };

  // 1. latest/ points at this build (or a newer one: then this one may never have been uploaded).
  const current = await settledBuild(ctx, build, report);
  if (current !== null && current > build) {
    report.warnings.push(
      `The channel already serves the newer build ${current}; not checking ${build}.`,
    );
    return { build, ...report };
  }
  if (current !== build)
    report.errors.push(`latest/${DMG} points at build ${current ?? "none"}, not ${build}`);

  // 2. Every file of the build answers.
  const files = [
    ...input.archs.map(zipName),
    DMG,
    ...input.archs.flatMap((a) => [`manifest-${a}.json`, `manifest-${a}.sig`]),
  ];
  for (const name of files) {
    const res = await ctx.fetch(
      `${input.origin}/download/native/${input.channel}/builds/${build}/${name}`,
      { method: "HEAD" },
    );
    if (res.status !== 200) report.errors.push(`${name} answers HTTP ${res.status}`);
  }

  // 3. The update check offers it, with the manifest and signature as published.
  for (const arch of input.archs) await checkOffer(ctx, build, arch, report);
  return { build, ...report };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────

/** The bucket through wrangler (`$WRANGLER`, e.g. `npx --yes wrangler@4.147.0`), bucket `$BUCKET`. */
function wranglerBucket(wrangler: string, bucket: string): Bucket {
  const cmd = wrangler.split(/\s+/).filter(Boolean);
  return {
    async get(key) {
      const res = Bun.spawnSync(
        [...cmd, "r2", "object", "get", `${bucket}/${key}`, "--remote", "--pipe"],
        {
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      if (res.exitCode === 0) return res.stdout.toString();
      const err = res.stderr.toString();
      if (r2Missing(err)) return null;
      console.error(err);
      throw new Error(`couldn't read ${key}; not publishing`);
    },
    async put(p) {
      let file = p.file;
      if (file === undefined) {
        file = path.join(process.env.RUNNER_TEMP ?? "/tmp", `native-pointer-${process.pid}.json`);
        await Bun.write(file, p.body ?? "");
      }
      const args = [
        ...cmd,
        "r2",
        "object",
        "put",
        `${bucket}/${p.key}`,
        "--remote",
        "--file",
        file,
      ];
      args.push("--content-type", p.contentType, "--cache-control", p.cacheControl);
      console.log(`put ${p.key}`);
      const res = Bun.spawnSync(args, { stdout: "inherit", stderr: "inherit" });
      if (res.exitCode !== 0) throw new Error(`wrangler put ${p.key} exited ${res.exitCode}`);
    },
  };
}

function flags(args: string[]): Record<string, string> {
  // No prototype: a flag named like "__proto__" stays a plain key.
  const out: Record<string, string> = Object.create(null);
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]!;
    const value = args[i + 1];
    if (!name.startsWith("--") || value === undefined) throw new Error(`bad argument ${name}`);
    out[name.slice(2)] = value;
  }
  return out;
}

const USAGE = `usage:
  bun scripts/release/native-publish.ts publish --dir <dir> --channel <staging|production>
  bun scripts/release/native-publish.ts check --dir <dir> --channel <c> --origin <url> [--channel-config <kv value|none>]
  bun scripts/release/native-publish.ts current --channel <c> --origin <url>
  bun scripts/release/native-publish.ts key-id`;

const CHANNEL = /^(staging|production)$/;

function runKeyId(): number {
  const key = process.env.MODUO_NATIVE_KEY ?? "";
  if (key.trim() === "") {
    console.error("::error::MODUO_NATIVE_KEY is empty.");
    return 1;
  }
  console.log(keyIdOf(publicKeyOf(key)));
  return 0;
}

async function runPublish(f: Record<string, string>): Promise<number> {
  const wrangler = process.env.WRANGLER ?? "";
  const bucket = process.env.BUCKET ?? "";
  if (!wrangler || !bucket) {
    console.error("::error::WRANGLER and BUCKET must be set.");
    return 2;
  }
  const r = await publish({
    bucket: wranglerBucket(wrangler, bucket),
    dir: f.dir!,
    channel: f.channel!,
    archs: ARCHS,
  });
  if (r.published)
    console.log(`Published build ${r.build} (pointer: ${r.current ?? "none"} → ${r.build}).`);
  else
    console.log(
      `::notice::The channel already points at build ${r.current}, not older than ${r.build}; nothing published.`,
    );
  return 0;
}

async function runCheck(f: Record<string, string>): Promise<number> {
  const config = f["channel-config"];
  const r = await postPublishChecks({
    origin: f.origin!,
    channel: f.channel!,
    dir: f.dir!,
    archs: ARCHS,
    channelConfig: config === undefined ? undefined : config === "none" ? null : config,
  });
  for (const w of r.warnings) console.log(`::warning::${w}`);
  for (const e of r.errors) console.error(`::error::${e}`);
  if (r.errors.length > 0) return 1;
  console.log(`The update server offers ${f.channel} build ${r.build}.`);
  return 0;
}

async function runCurrent(f: Record<string, string>): Promise<number> {
  console.log((await currentBuild({ origin: f.origin!, channel: f.channel! })) ?? "");
  return 0;
}

/** Each command, the flags it needs and what runs it. */
const COMMANDS: Record<
  string,
  { needs: string[]; run: (f: Record<string, string>) => Promise<number> }
> = {
  publish: { needs: ["dir", "channel"], run: runPublish },
  check: { needs: ["dir", "channel", "origin"], run: runCheck },
  current: { needs: ["channel", "origin"], run: runCurrent },
};

async function main(argv: string[]): Promise<number> {
  const [command = "", ...rest] = argv;
  if (command === "key-id" && rest.length === 0) return runKeyId();
  let f: Record<string, string>;
  try {
    f = flags(rest);
  } catch (err) {
    console.error(`${(err as Error).message}\n${USAGE}`);
    return 2;
  }
  const cmd = COMMANDS[command];
  if (!cmd || !cmd.needs.every((n) => f[n]) || !CHANNEL.test(f.channel ?? "")) {
    console.error(USAGE);
    return 2;
  }
  return cmd.run(f);
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (err) {
    console.error(`::error::${(err as Error).message}`);
    process.exit(1);
  }
}
