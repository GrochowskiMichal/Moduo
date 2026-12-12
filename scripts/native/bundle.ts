// Builds the native app's release bundle (ND-1, specs/native-distribution.md).
//
//   bun run native:bundle                         this Mac's arch, signed ad hoc
//   bun run native:bundle --universal             Apple Silicon + Intel in one binary (lipo)
//   bun run native:bundle --arch x86_64           one arch
//   bun run native:bundle --sign "Developer ID Application: … (TEAMID)"
//   bun run native:bundle --out <dir> --channel staging
//   bun run native:bundle --features e2e[,e2e-never-ready]   a TEST build for ND-10's update
//       e2e (scripts/native/update-e2e.ts): ad hoc signed and staging only, named "Moduo Native
//       E2E" (com.moduo.native.e2e); MODUO_UPDATE_SERVER is baked in when set
//
// Needs PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_PUBLISHABLE_KEY in the environment: a release
// build bakes them in and never reads the repo's env files. PUBLIC_POSTHOG_KEY / _HOST are baked
// in too when set (crash and launch health, ND-2); without them the build reports nothing. Version and build come from
// MODUO_VERSION / MODUO_BUILD / MODUO_GIT_SHA when set (CI), else from VERSION and git. Writes
// <out>/Moduo Native.app and <out>/symbols/<arch>/moduo-app.dSYM (the crash-report symbols).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const NATIVE = join(ROOT, "apps/native");
const ICONS = join(ROOT, "apps/desktop/src-tauri/icons");

/** Who the app is to macOS: the release identity in apps/native/crates/config/src/identity.rs. */
export const APP = {
  name: "Moduo Native",
  id: "com.moduo.native",
  exe: "moduo-app",
  minOs: "14.0",
};

export type Arch = "aarch64" | "x86_64";
const ARCHS: Arch[] = ["aarch64", "x86_64"];
/**
 * A test build's identity (ND-10): the Rust `identity::E2E` the `e2e` feature selects, so a
 * test run never touches an installed Moduo Native.
 */
export const E2E_APP = { ...APP, name: "Moduo Native E2E", id: "com.moduo.native.e2e" };

/** What the binary may say it is (`MODUO_CHANNEL`): the updater trusts it. */
const CHANNELS = ["dev", "staging", "production"];

/**
 * moduo-app's test-only Cargo features (ND-10): the test key, ad hoc updates, the local update
 * server, and a build that never reports ready. Never in a shipped build: a build with any of
 * them is ad hoc signed and on staging, or this script refuses it.
 */
export const TEST_FEATURES = ["e2e", "e2e-never-ready"];

export interface Options {
  archs: Arch[];
  sign: string;
  out: string;
  channel: string;
  /** Test features (TEST_FEATURES); empty for every real build. */
  features: string[];
}

class UsageError extends Error {}

/** One flag's effect on the options; `value` reads the flag's argument. */
type FlagHandler = (opts: Options, value: () => string) => void;

const FLAGS: Record<string, FlagHandler> = {
  "--universal": (opts) => {
    opts.archs = [...ARCHS];
  },
  "--arch": (opts, value) => {
    const a = value();
    if (!ARCHS.includes(a as Arch)) throw new UsageError(`--arch is aarch64 or x86_64, not ${a}`);
    opts.archs = [a as Arch];
  },
  "--sign": (opts, value) => {
    opts.sign = value();
  },
  "--out": (opts, value) => {
    opts.out = resolve(value());
  },
  "--channel": (opts, value) => {
    const c = value();
    if (!CHANNELS.includes(c))
      throw new UsageError(`--channel is ${CHANNELS.join(", ")}, not ${c}`);
    opts.channel = c;
  },
  "--features": (opts, value) => {
    const list = value()
      .split(",")
      .map((f) => f.trim())
      .filter(Boolean);
    const bad = list.find((f) => !TEST_FEATURES.includes(f));
    if (bad) throw new UsageError(`--features takes ${TEST_FEATURES.join(", ")}, not ${bad}`);
    opts.features = [...new Set(list)];
  },
};

/** A test build trusts the test key and ad hoc updates: it must never look shippable. */
function checkTestBuild(opts: Options) {
  if (opts.features.length === 0) return;
  if (opts.sign !== "-")
    throw new UsageError("--features makes a test build: it is signed ad hoc only, never --sign");
  if (opts.channel !== "staging")
    throw new UsageError("--features makes a test build: it is on --channel staging only");
}

export function parseArgs(argv: string[]): Options {
  const here: Arch = process.arch === "arm64" ? "aarch64" : "x86_64";
  const opts: Options = {
    archs: [here],
    sign: "-",
    out: join(NATIVE, "target/bundle"),
    channel: "dev",
    features: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]!;
    const handler = Object.hasOwn(FLAGS, flag) ? FLAGS[flag] : undefined;
    if (!handler) throw new UsageError(`unknown flag ${flag}`);
    handler(opts, () => {
      const v = argv[++i];
      if (!v) throw new UsageError(`${flag} needs a value`);
      return v;
    });
  }
  checkTestBuild(opts);
  return opts;
}

/** Who the bundle is to macOS: the release identity, or the test one with test features. */
export function appFor(features: string[]) {
  return features.length > 0 ? E2E_APP : APP;
}

/**
 * The values Bun would load from env files in `cwd`, read with Bun's own parser (quotes,
 * comments, `export`). A release build must not bake those in (a developer's `.env.local`
 * points at the local stack), so they count as not set; `native:bundle` also runs with
 * `--no-env-file`.
 */
export function envFileValues(cwd: string): Map<string, string> {
  const res = Bun.spawnSync([process.execPath, "-e", "console.log(JSON.stringify(process.env))"], {
    cwd,
    env: {},
  });
  const loaded = JSON.parse(res.stdout.toString() || "{}") as Record<string, string>;
  return new Map(Object.entries(loaded));
}

/** `env` without the values that came from an env file in `cwd`. */
export function shellEnv(env: Record<string, string | undefined>, cwd: string) {
  const files = envFileValues(cwd);
  // No prototype: an env name like "__proto__" stays a plain key.
  const out: Record<string, string | undefined> = Object.create(null);
  for (const [k, v] of Object.entries(env)) if (v === undefined || files.get(k) !== v) out[k] = v;
  return out;
}

/**
 * The PostHog project a release build reports crashes and launches to (ND-2): the web's
 * `PUBLIC_POSTHOG_KEY` / `_HOST`, baked in when the shell has them. No key, no health.
 */
export function posthogEnv(env: Record<string, string | undefined>): Record<string, string> {
  const key = env.PUBLIC_POSTHOG_KEY?.trim();
  if (!key) return {};
  const host = env.PUBLIC_POSTHOG_HOST?.trim();
  return host
    ? { PUBLIC_POSTHOG_KEY: key, PUBLIC_POSTHOG_HOST: host }
    : { PUBLIC_POSTHOG_KEY: key };
}

/** The backend a release build bakes in; throws naming the first missing value. */
export function requireBackend(env: Record<string, string | undefined>): {
  url: string;
  key: string;
} {
  const url = env.PUBLIC_SUPABASE_URL?.trim();
  if (!url)
    throw new UsageError("PUBLIC_SUPABASE_URL is not set: a release build bakes in its backend");
  const key = env.PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!key)
    throw new UsageError(
      "PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set: a release build bakes in its backend",
    );
  return { url, key };
}

const xml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** The bundle's Info.plist. `build` is CFBundleVersion: the number the updater orders by. */
export function infoPlist({
  version,
  build,
  app = APP,
}: {
  version: string;
  build: number;
  app?: typeof APP;
}): string {
  const entries: [string, string | boolean][] = [
    ["CFBundleDevelopmentRegion", "en"],
    ["CFBundleDisplayName", app.name],
    ["CFBundleExecutable", app.exe],
    ["CFBundleIconFile", "icon"],
    // The Liquid Glass icon in Assets.car, as the Tauri app ships it.
    ["CFBundleIconName", "Moduo"],
    ["CFBundleIdentifier", app.id],
    ["CFBundleInfoDictionaryVersion", "6.0"],
    ["CFBundleName", app.name],
    ["CFBundlePackageType", "APPL"],
    ["CFBundleShortVersionString", version],
    ["CFBundleVersion", String(build)],
    ["LSApplicationCategoryType", "public.app-category.productivity"],
    ["LSMinimumSystemVersion", app.minOs],
    ["NSHighResolutionCapable", true],
    ["NSSupportsAutomaticGraphicsSwitching", true],
  ];
  const body = entries
    .map(
      ([k, v]) =>
        `\t<key>${k}</key>\n\t${typeof v === "boolean" ? (v ? "<true/>" : "<false/>") : `<string>${xml(v)}</string>`}`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${body}
</dict>
</plist>
`;
}

function run(cmd: string[], opts: { cwd?: string; env?: Record<string, string> } = {}): string {
  const res = Bun.spawnSync(cmd, {
    cwd: opts.cwd ?? ROOT,
    env: { ...process.env, ...opts.env },
    stdout: "pipe",
    stderr: "inherit",
  });
  if (res.exitCode !== 0) throw new Error(`${cmd.join(" ")} exited ${res.exitCode}`);
  return res.stdout.toString();
}

/** Signs `app` with the hardened runtime (`-` is ad hoc; a real identity adds a secure timestamp). */
export function signBundle(app: string, identity: string) {
  const cmd = ["codesign", "--force", "--options", "runtime", "--sign", identity];
  if (identity !== "-") cmd.push("--timestamp");
  run([...cmd, app]);
}

/** Flags and backend, or exit 2 with the reason. */
function setup(): {
  opts: Options;
  backend: { url: string; key: string };
  posthog: Record<string, string>;
} {
  try {
    return {
      opts: parseArgs(process.argv.slice(2)),
      backend: requireBackend(shellEnv(process.env, process.cwd())),
      posthog: posthogEnv(shellEnv(process.env, process.cwd())),
    };
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    console.error(`native:bundle: ${err.message}`);
    process.exit(2);
  }
}

/** The version, build number and commit: CI's values, else VERSION and git. */
function stamp() {
  const version = process.env.MODUO_VERSION ?? readFileSync(join(ROOT, "VERSION"), "utf8").trim();
  const build = Number(process.env.MODUO_BUILD ?? run(["git", "log", "-1", "--format=%ct"]).trim());
  const sha = process.env.MODUO_GIT_SHA ?? run(["git", "rev-parse", "--short=7", "HEAD"]).trim();
  if (!Number.isSafeInteger(build) || build <= 0) throw new Error(`bad build number ${build}`);
  return { version, build, sha };
}

function requireTargets(archs: Arch[]) {
  const installed = run(["rustup", "target", "list", "--installed"], { cwd: NATIVE });
  const missing = archs.filter((a) => !installed.includes(`${a}-apple-darwin`));
  if (missing.length === 0) return;
  console.error(
    `native:bundle: run \`cd apps/native && rustup target add ${missing.map((a) => `${a}-apple-darwin`).join(" ")}\` first`,
  );
  process.exit(2);
}

/** Copies each arch's .dSYM beside the bundle (the crash-report symbols). */
function copySymbols(targetDir: string, out: string, archs: Arch[]) {
  for (const arch of archs) {
    const dsym = join(targetDir, `${arch}-apple-darwin/release/${APP.exe}.dSYM`);
    const dest = join(out, "symbols", arch, `${APP.exe}.dSYM`);
    rmSync(dest, { recursive: true, force: true });
    // Cargo's dSYM is a symlink into build/: copy what it points at.
    if (existsSync(dsym)) cpSync(dsym, dest, { recursive: true, dereference: true });
    else console.warn(`native:bundle: no ${dsym}: crash stacks for ${arch} will be unreadable`);
  }
}

/** Lays out `<out>/Moduo Native.app` from the built binaries; returns the app and its executable. */
function assemble(
  binaries: string[],
  out: string,
  stampValues: { version: string; build: number },
  identity: typeof APP,
) {
  const { version, build } = stampValues;
  const app = join(out, `${identity.name}.app`);
  rmSync(app, { recursive: true, force: true });
  mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
  mkdirSync(join(app, "Contents/Resources"), { recursive: true });
  const exe = join(app, "Contents/MacOS", APP.exe);
  if (binaries.length === 1) cpSync(binaries[0]!, exe);
  else run(["lipo", "-create", "-output", exe, ...binaries]);
  // Local symbols go: the .dSYM beside the bundle holds them, matched by the same Mach-O UUID
  // (about 17% of the binary).
  run(["strip", "-x", exe]);
  cpSync(join(ICONS, "icon.icns"), join(app, "Contents/Resources/icon.icns"));
  cpSync(join(ICONS, "Assets.car"), join(app, "Contents/Resources/Assets.car"));
  writeFileSync(join(app, "Contents/Info.plist"), infoPlist({ version, build, app: identity }));
  writeFileSync(join(app, "Contents/PkgInfo"), "APPL????");
  return { app, exe };
}

function main() {
  const { opts, backend, posthog } = setup();
  if (!posthog.PUBLIC_POSTHOG_KEY)
    console.warn("native:bundle: PUBLIC_POSTHOG_KEY is not set: this build reports no crashes");
  const { version, build, sha } = stamp();
  requireTargets(opts.archs);
  const env = {
    MODUO_VERSION: version,
    MODUO_BUILD: String(build),
    MODUO_GIT_SHA: sha,
    MODUO_CHANNEL: opts.channel,
    PUBLIC_SUPABASE_URL: backend.url,
    PUBLIC_SUPABASE_PUBLISHABLE_KEY: backend.key,
    // Always set, so a value dropped as an env file's never reaches cargo through process.env.
    PUBLIC_POSTHOG_KEY: posthog.PUBLIC_POSTHOG_KEY ?? "",
    PUBLIC_POSTHOG_HOST: posthog.PUBLIC_POSTHOG_HOST ?? "",
    // Read only by a test build (the updater's `test-server`); empty for every real one.
    MODUO_UPDATE_SERVER: opts.features.length > 0 ? (process.env.MODUO_UPDATE_SERVER ?? "") : "",
  };
  const identity = appFor(opts.features);
  if (opts.features.length > 0)
    console.warn(`native:bundle: TEST build (${opts.features.join(",")}): never ship it`);
  const targetDir = process.env.CARGO_TARGET_DIR
    ? resolve(NATIVE, process.env.CARGO_TARGET_DIR)
    : join(NATIVE, "target");
  const started = Date.now();
  for (const arch of opts.archs) {
    const cmd = [
      "cargo",
      "build",
      "--release",
      "--locked",
      "-p",
      "moduo-app",
      "--target",
      `${arch}-apple-darwin`,
      ...(opts.features.length > 0 ? ["--features", opts.features.join(",")] : []),
    ];
    console.log(cmd.join(" "));
    run(cmd, { cwd: NATIVE, env });
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  const binaries = opts.archs.map((a) => join(targetDir, `${a}-apple-darwin/release/${APP.exe}`));
  const { app, exe } = assemble(binaries, opts.out, { version, build }, identity);
  copySymbols(targetDir, opts.out, opts.archs);
  signBundle(app, opts.sign);
  const mb = (statSync(exe).size / 1e6).toFixed(1);
  const signed = opts.sign === "-" ? "ad hoc" : opts.sign;
  console.log(
    `${app}\n  ${version} · build ${build} · ${sha} · ${opts.archs.join("+")} · binary ${mb} MB · cargo ${seconds}s · signed ${signed}`,
  );
}

if (import.meta.main) main();
