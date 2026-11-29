// One Claude Code setup across the profiles a person runs side by side.
//
//   bun run agent:profiles            sync every profile to the base, then report
//   bun run agent:profiles --check    report only; exit 1 if a profile drifted
//   bun run agent:profiles <dir> …    only these profile dirs
//
// A profile is a CLAUDE_CONFIG_DIR with its own claude.ai seat (aliases such as
// `claude2='CLAUDE_CONFIG_DIR="$HOME/.claude-account2" claude'`). The base is ~/.claude:
// the desktop app and plain `claude` use it, so it is where settings are changed.
//
// Shared from the base:
//   - settings.json, regenerated as the base's settings deep-merged with the profile's
//     own `settings.profile.json` (optional overrides, e.g. {"model": "sonnet"}).
//     A copy, not a symlink: Claude Code rewrites settings.json in place, which would
//     replace a link with a plain file.
//   - the base's personal skills, agents and commands, one symlink per entry
//     (skills/synced is the seat's own claude.ai sync and stays per profile).
//   - the base's enabled plugins, installed into the profile with `claude plugin install`.
// Kept per profile: the sign-in and MCP OAuth state (.claude.json, the Keychain),
// history, projects, sessions. MCP servers come from the repo's .mcp.json in every
// profile; each profile signs in to each server once (`/mcp`).
//
// Environment: CLAUDE_BASE_DIR (default ~/.claude), CLAUDE_PROFILE_DIRS
// (space-separated; default every ~/.claude-account<n> holding a .claude.json).

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

type Json = Record<string, unknown>;

const LINKED_DIRS = ["skills", "agents", "commands"] as const;
const PER_PROFILE_ENTRIES = new Set(["synced"]);
const OVERRIDES = "settings.profile.json";
const STALE_ENV = ["MODUO_MCP_KEY"];

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Base settings with the profile's overrides on top; nested objects merge, everything else is replaced. */
export function mergeSettings(base: Json, overrides: Json): Json {
  const out: Json = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    const current = out[key];
    out[key] = isObject(current) && isObject(value) ? mergeSettings(current, value) : value;
  }
  return out;
}

export function render(settings: Json): string {
  return `${JSON.stringify(settings, null, 2)}\n`;
}

export type Link = { at: string; to: string };

/** The symlinks a profile should hold: one per entry of the base's skills, agents and commands. */
export function plannedLinks(base: string, profile: string): Link[] {
  const links: Link[] = [];
  for (const dir of LINKED_DIRS) {
    const from = path.join(base, dir);
    if (!existsSync(from)) continue;
    for (const entry of readdirSync(from)) {
      if (PER_PROFILE_ENTRIES.has(entry) || entry.startsWith(".")) continue;
      links.push({ at: path.join(profile, dir, entry), to: path.join(from, entry) });
    }
  }
  return links;
}

export function linkState(link: Link): "ok" | "missing" | "other" {
  let stat;
  try {
    stat = lstatSync(link.at);
  } catch {
    return "missing";
  }
  return stat.isSymbolicLink() && readlinkSync(link.at) === link.to ? "ok" : "other";
}

/** Enabled plugin ids (`name@marketplace`) in settings that the profile hasn't installed. */
export function missingPlugins(settings: Json, installed: Json): string[] {
  const enabled = isObject(settings.enabledPlugins) ? settings.enabledPlugins : {};
  const have = isObject(installed.plugins) ? installed.plugins : installed;
  return Object.entries(enabled)
    .filter(([id, on]) => on === true && !(id in have))
    .map(([id]) => id);
}

function readJson(file: string): Json {
  try {
    const value: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isObject(value) ? value : {};
  } catch {
    return {};
  }
}

function real(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** True when `p` resolves to `dir` or somewhere inside it (through any symlink). */
export function isInside(p: string, dir: string): boolean {
  const rel = path.relative(real(dir), real(p));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** The profiles to sync, never the base itself or anything that resolves into it. */
export function profileDirs(args: string[], base: string, home = os.homedir()): string[] {
  const fromEnv = process.env.CLAUDE_PROFILE_DIRS?.trim();
  const given = args.length > 0 ? args : fromEnv ? fromEnv.split(/\s+/) : null;
  const dirs = given
    ? given.map((d) => path.resolve(d.replace(/^~/, home)))
    : readdirSync(home)
        .filter((name) => /^\.claude-account\d+$/.test(name))
        .map((name) => path.join(home, name))
        .filter((dir) => existsSync(path.join(dir, ".claude.json")));
  return dirs.filter((dir) => {
    const ok = !isInside(dir, base) && !isInside(base, dir);
    if (!ok) console.log(`! skipping ${dir}: it is, or contains, the base ${base}`);
    return ok;
  });
}

/** Move `p` into `<profile>/.pre-share/<stamp>/…`, out of every folder Claude Code loads from. */
export function backUp(profile: string, p: string, stamp: string): string {
  let dest = path.join(profile, ".pre-share", stamp, path.relative(profile, p));
  for (let n = 2; existsSync(dest); n += 1) dest = `${dest.replace(/~\d+$/, "")}~${n}`;
  mkdirSync(path.dirname(dest), { recursive: true });
  renameSync(p, dest);
  return dest;
}

function claude(profile: string, args: string[]): boolean {
  let why: string;
  try {
    const run = Bun.spawnSync(["claude", ...args], {
      env: { ...process.env, CLAUDE_CONFIG_DIR: profile },
      timeout: 180_000,
    });
    if (run.exitCode === 0) return true;
    why = (run.stderr.toString() || run.stdout.toString()).trim().split("\n").pop() ?? "";
  } catch (error) {
    why = error instanceof Error ? error.message : String(error); // `claude` not on PATH
  }
  console.log(`    ! claude ${args.join(" ")}: ${why}`);
  return false;
}

/** The marketplace's source in the base (`owner/repo`, URL or path), for `claude plugin marketplace add`. */
function marketplaceSource(markets: Json, market: string): string | null {
  const entry = markets[market];
  const source = isObject(entry) ? entry.source : undefined;
  if (!isObject(source)) return null;
  const where = source.repo ?? source.url ?? source.path;
  return typeof where === "string" ? where : null;
}

function installPlugin(profile: string, id: string, baseMarkets: Json, profileMarkets: Json) {
  const market = id.split("@")[1] ?? "";
  const source = marketplaceSource(baseMarkets, market);
  if (market && !(market in profileMarkets) && source) {
    claude(profile, ["plugin", "marketplace", "add", source]);
  }
  return claude(profile, ["plugin", "install", id, "--scope", "user"]);
}

export type Run = { base: string; baseSettings: Json; fix: boolean; stamp: string };

function syncPlugins(run: Run, profile: string, settings: Json): number {
  const installed = readJson(path.join(profile, "plugins", "installed_plugins.json"));
  const missing = missingPlugins(settings, installed);
  if (!run.fix) {
    for (const id of missing) console.log(`  ✗ plugin ${id} not installed`);
    return missing.length;
  }
  const baseMarkets = readJson(path.join(run.base, "plugins", "known_marketplaces.json"));
  const profileMarkets = readJson(path.join(profile, "plugins", "known_marketplaces.json"));
  let failed = 0;
  for (const id of missing) {
    const ok = installPlugin(profile, id, baseMarkets, profileMarkets);
    console.log(`  ${ok ? "+" : "✗"} plugin ${id}`);
    if (!ok) failed += 1;
  }
  return failed;
}

function syncSettings(run: Run, profile: string, settingsFile: string, want: string): number {
  if (existsSync(settingsFile) && isInside(settingsFile, run.base)) {
    console.log("  ! settings.json points into the base; left alone");
    return 0;
  }
  const have = existsSync(settingsFile) ? readFileSync(settingsFile, "utf8") : "";
  if (have === want) {
    console.log("  ✓ settings.json");
    return 0;
  }
  if (!run.fix) {
    console.log("  ✗ settings.json differs from the base");
    return 1;
  }
  const kept = have ? ` (old one kept at ${backUp(profile, settingsFile, run.stamp)})` : "";
  writeFileSync(settingsFile, want);
  console.log(`  + settings.json${kept}`);
  return 0;
}

function syncLink(run: Run, profile: string, link: Link): number {
  const state = linkState(link);
  // A profile folder that already resolves into the base (profile/skills -> ~/.claude/skills)
  // shares everything in it: nothing to link, and nothing there may be moved.
  if (state === "ok" || isInside(path.dirname(link.at), run.base)) return 0;
  const label = path.relative(profile, link.at);
  if (!run.fix) {
    console.log(`  ✗ ${label} ${state === "missing" ? "missing" : "is not the shared copy"}`);
    return 1;
  }
  if (state === "other") backUp(profile, link.at, run.stamp);
  mkdirSync(path.dirname(link.at), { recursive: true });
  symlinkSync(link.to, link.at);
  console.log(`  + ${label} → base`);
  return 0;
}

export function syncProfile(run: Run, profile: string): number {
  console.log(profile);
  const settings = mergeSettings(run.baseSettings, readJson(path.join(profile, OVERRIDES)));
  const want = render(settings);
  const settingsFile = path.join(profile, "settings.json");
  let drift = syncSettings(run, profile, settingsFile, want);
  for (const link of plannedLinks(run.base, profile)) drift += syncLink(run, profile, link);
  drift += syncPlugins(run, profile, settings);
  // `claude plugin marketplace add` / `install` write to the profile's settings.json; put the
  // shared copy back so the next --check stays clean (the installs themselves live in plugins/).
  if (run.fix && !isInside(settingsFile, run.base) && readFileSync(settingsFile, "utf8") !== want) {
    writeFileSync(settingsFile, want);
  }
  return drift;
}

function staleEnv(run: Run): number {
  const env = isObject(run.baseSettings.env) ? run.baseSettings.env : {};
  const stale = STALE_ENV.filter((name) => name in env);
  for (const name of stale) {
    console.log(
      `! ${run.base}/settings.json still sets ${name}; it is retired (docs/agent-setup.md).`,
    );
  }
  return stale.length;
}

function main() {
  const argv = process.argv.slice(2);
  const base = path.resolve(process.env.CLAUDE_BASE_DIR ?? path.join(os.homedir(), ".claude"));
  const run: Run = {
    base,
    baseSettings: readJson(path.join(base, "settings.json")),
    fix: !argv.includes("--check"),
    stamp: new Date().toISOString().slice(0, 19).replace(/[:T]/g, ""),
  };
  const profiles = profileDirs(
    argv.filter((a) => !a.startsWith("--")),
    base,
  );
  if (profiles.length === 0)
    console.log("No profiles found (~/.claude-account<n> with a .claude.json).");
  let drift = staleEnv(run);
  for (const profile of profiles) drift += syncProfile(run, profile);

  if (!run.fix && drift > 0) {
    console.log(`\n${drift} difference(s). Run \`bun run agent:profiles\` to sync.`);
    process.exit(1);
  }
  console.log("\nEach profile signs in to each MCP server once: run it, then /mcp.");
}

if (import.meta.main) main();
