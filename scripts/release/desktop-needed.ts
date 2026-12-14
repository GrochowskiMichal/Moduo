/**
 * Does a production release need a native desktop build? (SF-6, specs/ship-fast.md AC14)
 *
 * Since SF-3 to SF-5 the desktop app takes signed OTA UI bundles, published after every web
 * release, so a UI-only release reaches desktop users without a native build. The native app
 * builds only when the shell itself changed (SHELL_PATHS), when NATIVE_API differs from the shell
 * production runs, or once a week, so the downloadable .dmg / .exe a new install starts from
 * carries a recent UI (the "weekly" call, docs/decisions/desktop-release.md).
 *
 *   bun scripts/release/desktop-needed.ts --sha <commit> [--update-server <url>]
 *
 * Writes `desktop=true|false` to $GITHUB_OUTPUT and the reason to $GITHUB_STEP_SUMMARY.
 */

import { appendFileSync } from "node:fs";

import { readNativeApi } from "../ci/native-api";
import { tagForVersion } from "./version.mjs";

/** What the native app is built from, apart from the UI (apps/app, packages, assets: OTA). */
export const SHELL_PATHS = [
  "apps/desktop",
  "supabase/functions/_shared",
  "bun.lock",
  "package.json",
  "tsconfig.base.json",
  ".bun-version",
  ".nvmrc",
  // _desktop-release.yml runs from the tag (github.workflow_sha), with these CI scripts: its
  // Tauri config overlay (version, updater endpoints, which SF-3 reads the OTA channel from),
  // the built-in bundle manifest, and signing and notarizing.
  ".github/workflows/_desktop-release.yml",
  "scripts/release/ota-manifest.ts",
  "scripts/ci-*",
];

/** The downloadable app is rebuilt at a release when production's is at least this old. */
export const WEEKLY_REFRESH_DAYS = 7;

const NATIVE_API_FILE = "apps/desktop/src-tauri/src/native_api.rs";

export type DesktopFacts = {
  /** The version production desktop runs (the update server's latest.json), if known. */
  live: string | null;
  liveTagExists: boolean;
  /** Files under SHELL_PATHS that differ between the live release's tag and this commit. */
  changedShellFiles: string[];
  /** NATIVE_API at the live release's tag; null when that shell predates it (no OTA there). */
  liveNativeApi: number | null;
  nativeApi: number;
  /** Days since the live release was tagged; null when unknown. */
  liveTagAgeDays: number | null;
};

export type DesktopDecision = { desktop: boolean; reason: string };

/**
 * The release tag of the version production desktop runs: v2026.12.9.0 for 2026.1209.0 (VER-2,
 * specs/calver.md), v1.9.3 for a 1.x version. A version that is neither keeps the old v<version>,
 * which no tag has, so the release builds.
 */
export function liveTag(live: string): string {
  try {
    return tagForVersion(live);
  } catch {
    return `v${live}`;
  }
}

/** The rules, first match wins. */
export function decideDesktop(f: DesktopFacts): DesktopDecision {
  if (!f.live) {
    return {
      desktop: true,
      reason: "the update server didn't say which version production desktop runs",
    };
  }
  const tag = liveTag(f.live);
  if (!f.liveTagExists) {
    return { desktop: true, reason: `production desktop runs ${f.live}, which has no tag` };
  }
  if (f.changedShellFiles.length > 0) {
    return {
      desktop: true,
      reason: `${f.changedShellFiles.length} shell file(s) changed since ${tag}`,
    };
  }
  // NATIVE_API lives under apps/desktop, so a change is a shell change above; these two rules are a
  // defence in case the file ever moves out of SHELL_PATHS.
  if (f.liveNativeApi === null) {
    return { desktop: true, reason: `${tag} predates OTA bundles (no NATIVE_API)` };
  }
  if (f.liveNativeApi !== f.nativeApi) {
    return {
      desktop: true,
      reason: `NATIVE_API is ${f.nativeApi}, production desktop (${tag}) runs ${f.liveNativeApi}`,
    };
  }
  if (f.liveTagAgeDays === null || f.liveTagAgeDays >= WEEKLY_REFRESH_DAYS) {
    return {
      desktop: true,
      reason: `the downloadable app (${tag}) is a week old or more: refreshing its built-in UI`,
    };
  }
  return {
    desktop: false,
    reason: `UI-only since ${tag} (shell and NATIVE_API ${f.nativeApi} unchanged): it reaches desktop as an OTA bundle`,
  };
}

// ── Facts from git and the update server ─────────────────────────────────────────────────────────

function git(args: string[], cwd?: string): { ok: boolean; out: string } {
  const r = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe", cwd });
  return { ok: r.exitCode === 0, out: r.stdout.toString().trim() };
}

function nativeApiAt(ref: string, cwd?: string): number | null {
  const shown = git(["show", `${ref}:${NATIVE_API_FILE}`], cwd);
  if (!shown.ok) return null;
  try {
    return readNativeApi(shown.out);
  } catch {
    return null;
  }
}

async function liveVersion(server: string): Promise<string | null> {
  try {
    const res = await fetch(`${server}/desktop/production/latest.json`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { version?: unknown };
    return typeof body.version === "string" && body.version ? body.version : null;
  } catch {
    return null;
  }
}

/** The facts from git, given the version production desktop runs. `cwd` is the repository. */
export function gatherFacts(sha: string, live: string | null, cwd?: string): DesktopFacts {
  const nativeApi = nativeApiAt(sha, cwd);
  if (nativeApi === null) throw new Error(`no NATIVE_API in ${NATIVE_API_FILE} at ${sha}`);
  const tag = live ? liveTag(live) : "";
  const liveTagExists =
    Boolean(live) && git(["rev-parse", "--verify", "--quiet", `${tag}^{commit}`], cwd).ok;
  if (!live || !liveTagExists) {
    return {
      live,
      liveTagExists,
      changedShellFiles: [],
      liveNativeApi: null,
      nativeApi,
      liveTagAgeDays: null,
    };
  }
  // A diff that fails must never read as "nothing changed".
  const diff = git(["diff", "--name-only", tag, sha, "--", ...SHELL_PATHS], cwd);
  if (!diff.ok) throw new Error(`git diff ${tag} ${sha} failed`);
  const taggedAt = Number(git(["log", "-1", "--format=%ct", tag], cwd).out);
  return {
    live,
    liveTagExists,
    changedShellFiles: diff.out ? diff.out.split("\n") : [],
    liveNativeApi: nativeApiAt(tag, cwd),
    nativeApi,
    liveTagAgeDays:
      Number.isFinite(taggedAt) && taggedAt > 0 ? (Date.now() / 1000 - taggedAt) / 86_400 : null,
  };
}

function flag(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const sha = flag(argv, "--sha");
  const server =
    flag(argv, "--update-server") ?? process.env.UPDATE_SERVER_URL ?? "https://updates.moduo.app";
  if (!sha) {
    console.error(
      "usage: bun scripts/release/desktop-needed.ts --sha <commit> [--update-server <url>]",
    );
    process.exit(2);
  }
  const decision = decideDesktop(gatherFacts(sha, await liveVersion(server)));
  const line = `Desktop: **${decision.desktop ? "builds" : "skipped"}** (${decision.reason}).`;
  console.log(line);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `desktop=${decision.desktop}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}
