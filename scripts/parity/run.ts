#!/usr/bin/env bun
// `bun run parity` (specs/native-visual-parity.md, NV-4): seeds the parity workspace, captures
// every scene from the web app (Playwright, e2e/parity) and from the native app (the moduo-app
// `parity` build), diffs each pair overall and per region against the calibrated budget, and
// writes .parity/report/index.html (side by side, overlay slider, diff). Exits 1 when a scene
// fails or a side is missing, 2 when the run itself can't go.
//
//   bun run parity                     every scene, once
//   bun run parity --scene row-menu    one scene (or a comma list)
//   bun run parity --twice             two full runs; also fails when their verdicts differ
//   bun run parity --sweep             every look in scenes.json's "looks"
//   bun run parity --calibrate         the budget's noise floor (scripts/parity/calibrate.ts)
//   --skip-web / --skip-native         diff the pictures already in .parity/runs (no capture)
//
// Local stack only (the seed refuses anything else). Each native capture runs with its own empty
// HOME, so the device folder starts fresh and nothing one scene left reaches the next.

import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { calibrate, describeCalibration } from "./calibrate";
import { type Box, BUDGET, compareImages, decodePng } from "./diff";
import { type SceneResult, writeReport } from "./report";
import { loadScenes, type Scene } from "./scenes";
import { seededFixture, seedParity, stack } from "./seed";

const ROOT = path.resolve(import.meta.dir, "../..");
const NATIVE = path.join(ROOT, "apps/native");
const PARITY = path.join(ROOT, ".parity");
const WEB_OUT = path.join(PARITY, "web");
/** A native capture's limit: the app's own watchdog stops it at 180 s. */
const NATIVE_TIMEOUT_MS = 200_000;

/** The native region each web region is boxed by (findable ids). */
export const NATIVE_REGION_IDS: Record<string, string> = {
  topbar: "top-bar",
  rail: "panel-left",
  centre: "panel-center",
  detail: "panel-right",
  header: "view-header",
};

type Args = {
  scenes: string[];
  twice: boolean;
  sweep: boolean;
  calibrate: boolean;
  web: boolean;
  native: boolean;
};

function parseArgs(argv: string[]): Args {
  const a: Args = {
    scenes: [],
    twice: false,
    sweep: false,
    calibrate: false,
    web: true,
    native: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--scene") a.scenes.push(...(argv[++i] ?? "").split(",").filter(Boolean));
    else if (arg.startsWith("--scene=")) a.scenes.push(...arg.slice(8).split(",").filter(Boolean));
    else if (arg === "--twice") a.twice = true;
    else if (arg === "--sweep") a.sweep = true;
    else if (arg === "--calibrate") a.calibrate = true;
    else if (arg === "--skip-web") a.web = false;
    else if (arg === "--skip-native") a.native = false;
    else throw new Error(`Unknown argument ${arg}. See scripts/parity/run.ts.`);
  }
  return a;
}

function sh(cmd: string[], opts: { cwd?: string; env?: Record<string, string> } = {}) {
  const r = Bun.spawnSync(cmd, {
    cwd: opts.cwd ?? ROOT,
    env: { ...process.env, ...opts.env },
    stdio: ["ignore", "inherit", "inherit"],
  });
  return r.exitCode;
}

function buildNative(pkg: "moduo-app" | "moduo-gallery"): string {
  console.log(`parity: building ${pkg} (--features parity)…`);
  // From inside apps/native: the toolchain pin is read from the working directory.
  if (sh(["cargo", "build", "-p", pkg, "--features", "parity"], { cwd: NATIVE }) !== 0)
    throw new Error(`cargo build -p ${pkg} --features parity failed.`);
  return path.join(NATIVE, "target/debug", pkg);
}

/** The web pictures: one Playwright run over the scenes, moved from .parity/web into `dir`. */
function captureWeb(scenes: Scene[], dir: string, look: string | null): Map<string, string> {
  const missing = new Map<string, string>();
  for (const s of scenes)
    for (const ext of [".png", ".regions.json", ".failed.aria.yml"])
      rmSync(path.join(WEB_OUT, s.id + ext), { force: true });
  console.log(`parity: web capture of ${scenes.length} scene(s)…`);
  const code = sh(["scripts/agent/e2e.sh", "--project=parity", "parity/capture.spec.ts"], {
    env: { PARITY_SCENES: scenes.map((s) => s.id).join(","), PARITY_LOOK: look ?? "" },
  });
  mkdirSync(dir, { recursive: true });
  for (const s of scenes) {
    const png = path.join(WEB_OUT, `${s.id}.png`);
    if (!existsSync(png)) {
      const tree = path.join(WEB_OUT, `${s.id}.failed.aria.yml`);
      missing.set(
        s.id,
        existsSync(tree)
          ? `a web step failed (its page: .parity/web/${s.id}.failed.aria.yml)`
          : `no web picture (Playwright exit ${code})`,
      );
      continue;
    }
    cpSync(png, path.join(dir, `${s.id}.png`));
    const regions = path.join(WEB_OUT, `${s.id}.regions.json`);
    if (existsSync(regions)) cpSync(regions, path.join(dir, `${s.id}.regions.json`));
  }
  return missing;
}

/** One native picture, from a fresh window with an empty HOME. The reason, when there is none. */
async function captureNative(binary: string, scene: Scene, dir: string, look: string | null) {
  mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `${scene.id}.png`);
  rmSync(out, { force: true });
  const home = mkdtempSync(path.join(os.tmpdir(), "moduo-parity-"));
  try {
    const proc = Bun.spawn([binary], {
      cwd: ROOT,
      env: {
        ...process.env,
        HOME: home,
        MODUO_SCENE: scene.id,
        MODUO_SNAPSHOT: dir,
        MODUO_AGENT_LOGIN: "parity",
        MODUO_LOOK: look ?? "",
        RUST_LOG: "warn",
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    // A display that sleeps stops the window drawing and the capture never ticks: caffeinate
    // wakes it (-u) and keeps it on (-d) until the app exits (-w).
    Bun.spawn(["caffeinate", "-d", "-u", "-i", "-w", String(proc.pid)], {
      stdio: ["ignore", "ignore", "ignore"],
    });
    const timer = setTimeout(() => proc.kill(), NATIVE_TIMEOUT_MS);
    const [code, err] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
    clearTimeout(timer);
    if (code === 0 && existsSync(out)) return null;
    // The capture names what it couldn't do: "moduo parity: scene …: step 2: …" (exit 4).
    const said = err
      .split("\n")
      .reverse()
      .find((l) => l.startsWith("moduo parity:"));
    return said
      ? said.replace(/^moduo parity: (scene [^:]+: )?/, "")
      : `the app exited ${code ?? "on the timeout"} without a picture`;
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Diffs one scene's pair. */
function judgeScene(
  scene: Scene,
  dirs: { web: string; native: string },
  why: { web?: string; native?: string },
  scale: number,
): SceneResult {
  const webPng = path.join(dirs.web, `${scene.id}.png`);
  const nativePng = path.join(dirs.native, `${scene.id}.png`);
  const base = { id: scene.id, title: scene.title, webPng, nativePng };
  if (why.web || !existsSync(webPng))
    return { ...base, verdict: "web missing", reason: why.web ?? "no web picture" };
  if (why.native || !existsSync(nativePng))
    return { ...base, verdict: "native missing", reason: why.native ?? "no native picture" };
  const webBoxes =
    readJson<Record<string, Box>>(path.join(dirs.web, `${scene.id}.regions.json`)) ?? {};
  const nativeBoxes =
    readJson<Record<string, Box>>(path.join(dirs.native, `${scene.id}.boxes.json`)) ?? {};
  const regions: Record<string, Box> = {};
  const unboxed: string[] = [];
  for (const name of scene.regions) {
    if (webBoxes[name]) regions[name] = webBoxes[name]!;
    else unboxed.push(name);
  }
  const cmp = compareImages(decodePng(readFileSync(webPng)), decodePng(readFileSync(nativePng)), {
    regions,
    scale,
  });
  const boxes = Object.fromEntries(
    Object.keys(regions).map((name) => {
      const id = NATIVE_REGION_IDS[name];
      return [name, { web: regions[name]!, native: id ? (nativeBoxes[id] ?? null) : null }];
    }),
  );
  return {
    ...base,
    verdict: cmp.pass ? "pass" : "fail",
    reason: cmp.sizeMismatch ? "the pictures differ in size" : undefined,
    comparison: cmp,
    boxes,
    unboxed,
  };
}

type Pass = { label: string; results: SceneResult[]; reseeded?: boolean };
type Why = Map<string, { web?: string; native?: string }>;

/** Every scene's native picture, each from a fresh app; the reason for each one missing. */
async function captureNativeAll(binary: string, scenes: Scene[], dir: string, look: string | null) {
  const missing = new Map<string, string>();
  for (const scene of scenes) {
    process.stdout.write(`parity: native ${scene.id}… `);
    let reason = await captureNative(binary, scene, dir, look);
    // The app's watchdog (exit 5): macOS stopped drawing the window for a while (it was hidden
    // or occluded), so no frame ticked. Not a verdict on the scene: one more try.
    if (reason?.startsWith("no picture after")) {
      process.stdout.write(`stalled (${reason}), again… `);
      reason = await captureNative(binary, scene, dir, look);
    }
    console.log(reason ? `missing (${reason})` : "ok");
    if (reason) missing.set(scene.id, reason);
  }
  return missing;
}

async function runPass(
  scenes: Scene[],
  args: Args,
  look: string | null,
  label: string,
  native: string | null,
): Promise<Pass> {
  const dir = path.join(PARITY, "runs", label);
  const dirs = { web: path.join(dir, "web"), native: path.join(dir, "native") };
  // Every pass starts from the fixture: the seed wipes whatever the last captures left behind.
  if ((await seedParity()).seeded) console.log("parity: the workspace was reseeded");
  const fixture = seededFixture();
  const webMissing = args.web ? captureWeb(scenes, dirs.web, look) : new Map<string, string>();
  const nativeMissing = native
    ? await captureNativeAll(native, scenes, dirs.native, look)
    : new Map<string, string>();
  // Why a picture is missing, kept beside the pictures so a later --skip-web/--skip-native diff
  // still names the reason.
  const kept =
    readJson<Record<string, { web?: string; native?: string }>>(path.join(dir, "why.json")) ?? {};
  const why: Why = new Map(
    scenes.map((s) => [
      s.id,
      {
        web: args.web ? webMissing.get(s.id) : kept[s.id]?.web,
        native: native ? nativeMissing.get(s.id) : kept[s.id]?.native,
      },
    ]),
  );
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "why.json"),
    JSON.stringify({ ...kept, ...Object.fromEntries(why) }, null, 2),
  );
  // The stack is shared: a checkout with another fixture that seeds meanwhile rewrites the
  // workspace under the captures. Its pictures can't be trusted, so say so loudly.
  const reseeded = seededFixture() !== fixture;
  if (reseeded)
    console.warn(
      "parity: another checkout reseeded the workspace with a different fixture during this pass; run again",
    );
  const scale = loadScenes().window.scale;
  return {
    label,
    reseeded,
    results: scenes.map((s) => judgeScene(s, dirs, why.get(s.id) ?? {}, scale)),
  };
}

function pickScenes(args: Args): Scene[] {
  const file = loadScenes();
  const unknown = args.scenes.filter((id) => !file.scenes.some((s) => s.id === id));
  if (unknown.length)
    throw new Error(`No parity scene ${unknown.join(", ")} in e2e/parity/scenes.json.`);
  return args.scenes.length ? file.scenes.filter((s) => args.scenes.includes(s.id)) : file.scenes;
}

/** Every pass: each look (`--sweep`: all of them), once or twice. */
async function runAll(scenes: Scene[], args: Args, native: string | null): Promise<Pass[]> {
  const looks: Array<string | null> = args.sweep ? Object.keys(loadScenes().looks) : [null];
  const runs = args.twice ? 2 : 1;
  const passes: Pass[] = [];
  for (const look of looks) {
    for (let n = 1; n <= runs; n++) {
      const label = [look ?? "scene-look", runs > 1 ? `run${n}` : ""].filter(Boolean).join("/");
      console.log(`parity: pass ${label}`);
      passes.push(await runPass(scenes, args, look, label, native));
    }
  }
  return passes;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args.calibrate) {
    const gallery = buildNative("moduo-gallery");
    console.log(describeCalibration(await calibrate(gallery)));
    return 0;
  }
  stack(); // refuses anything but the local stack, before anything is built or written
  const scenes = pickScenes(args);
  const native = args.native ? buildNative("moduo-app") : null;
  const passes = await runAll(scenes, args, native);
  const unstable = args.twice ? unstableScenes(passes) : [];
  const report = writeReport(path.join(PARITY, "report"), passes, { budget: BUDGET, unstable });
  console.log(`\n${report.summary}\n\nReport: ${path.relative(ROOT, report.index)}`);
  if (unstable.length) console.log(`Verdicts changed between runs: ${unstable.join(", ")}`);
  if (passes.some((p) => p.reseeded))
    console.log(
      "Another checkout reseeded the parity workspace mid-run: these verdicts are unreliable.",
    );
  const allPass = passes.every((p) => !p.reseeded && p.results.every((r) => r.verdict === "pass"));
  return allPass && unstable.length === 0 ? 0 : 1;
}

/** The scenes whose verdict differs between two runs of one look. */
function changed(a: Pass, b: Pass, suffix: string): string[] {
  return a.results.flatMap((r) => {
    const other = b.results.find((x) => x.id === r.id);
    return other && other.verdict !== r.verdict
      ? [`${r.id}${suffix}: ${r.verdict} → ${other.verdict}`]
      : [];
  });
}

/** Scenes whose verdict differs between the two runs of a look (`--twice`, AC2). */
function unstableScenes(passes: Pass[]): string[] {
  const byLook = Map.groupBy(passes, (p) => p.label.split("/")[0]!);
  return [...byLook].flatMap(([look, [a, b]]) =>
    a && b ? changed(a, b, byLook.size > 1 ? ` (${look})` : "") : [],
  );
}

if (import.meta.main) {
  try {
    process.exit(await main());
  } catch (error) {
    console.error(`parity: ${(error as Error).message}`);
    process.exit(2);
  }
}
