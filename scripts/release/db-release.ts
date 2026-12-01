#!/usr/bin/env bun
// The Supabase half of a release (specs/ship-fast.md, SF-2). release.yml's `resolve` job asks
// `plan` whether the tag changed any migration or Edge Function since the commit production web
// serves (else the previous tag); when it did,
// the `supabase` job waits for a founder to approve the `supabase-production` environment
// (AGENTS.md rule 11) and runs `apply`, before web, mcp and desktop:
//
//   1. read prod's migration history (read-only) and check it against the repo's files
//      (migration-history.ts checkDrift): a version only prod has fails the run.
//   2. dry-run the push from a scratch copy of supabase/ with migrations turned on: it must list
//      exactly the pending files, in version order.
//   3. read the history again: any change since step 1 fails the run.
//   4. push the pending files, then read the history once more: each must be recorded under its
//      own version and name, and nothing else may have changed.
//   5. deploy the changed functions (moduo-mcp first), each with its config.toml flags.
// Nothing is written before steps 1–3 pass.
//
//   bun scripts/release/db-release.ts plan --base <ref> --head <ref>    read-only, no Supabase
//   bun scripts/release/db-release.ts apply --base <ref> --head <ref>   GitHub Actions only
//
// `apply` needs SUPABASE_ACCESS_TOKEN (it reads history and deploys functions through the API) and
// SUPABASE_DB_URL, the project's session pooler URL (port 5432), and the Supabase CLI 3 on PATH.
// Reads and deploys name the project with --remote=<ref> (CLI 3 sends an unmarked db command to
// the local stack). The push goes through the pooler: the direct connection is IPv6 only and
// GitHub's runners are IPv4 only (v1.9.0 failed on it). The URL's password is never logged.
// Exit 0: done. 1: failed (the message names each mismatch). 2: usage.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  checkDrift,
  fingerprint,
  parseRepoFile,
  type ProdRow,
  type RepoFile,
} from "./migration-history.ts";

/** Prod's project ref; public (scripts/local/stack.sh has it too). */
export const PROD_REF = "wtoonrvuqumihpkbvwvs";

export type CliResult = { code: number; stdout: string; stderr: string };
/** Runs `supabase <args>`; `cwd` is the folder it runs in (the repo root by default). */
export type Cli = (args: string[], opts?: { cwd?: string }) => Promise<CliResult>;

export type FunctionInfo = { name: string; importsShared: boolean };
export type ReleasePlan = { migrations: string[]; functions: string[]; needed: boolean };

/** The function the MCP proxy fronts: it goes first, so the mcp job ships against it. */
const MCP_FUNCTION = "moduo-mcp";
const HISTORY_SQL =
  "select version, name from supabase_migrations.schema_migrations order by version";

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const fileName = (f: RepoFile) => `${f.version}_${f.name}.sql`;
const byVersion = (a: { version: string }, b: { version: string }) =>
  a.version < b.version ? -1 : a.version > b.version ? 1 : 0;
const indent = (lines: string[]) => lines.map((l) => `  ${l}`).join("\n");

/**
 * The files `supabase db push --dry-run` would push, in its order, from its stdout and stderr.
 * A config with migrations off makes the CLI skip them and say the database is up to date: that
 * throws, as does output this doesn't recognise.
 */
export function parseDryRun(output: string): string[] {
  const text = output.replace(ANSI, "");
  if (/Skipping migrations because it is disabled/.test(text))
    throw new Error(
      "the dry run skipped migrations: they are disabled in the scratch config.toml ([db.migrations] enabled)",
    );
  const lines = text.split("\n").map((l) => l.trim());
  const start = lines.indexOf("Would push these migrations:");
  if (start < 0) {
    if (lines.includes("Remote database is up to date.")) return [];
    throw new Error(`unrecognised dry run output:\n${text.trim()}`);
  }
  const files: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const m = /^•\s*(\S+\.sql)$/.exec(line);
    if (!m) break;
    files.push(m[1]);
  }
  return files;
}

/** Every way the dry run's list differs from the pending files in version order; [] when equal. */
export function dryRunMismatches(dryRun: string[], pending: RepoFile[]): string[] {
  const expected = [...pending].sort(byVersion).map(fileName);
  const want = new Set(expected);
  const got = new Set(dryRun);
  const out = [
    ...dryRun
      .filter((f) => !want.has(f))
      .map((f) => `the dry run would push ${f}, which is not pending`),
    ...expected.filter((f) => !got.has(f)).map((f) => `the dry run leaves out pending ${f}`),
  ];
  if (!out.length && dryRun.join("\n") !== expected.join("\n"))
    out.push(
      `the dry run lists the pending files out of version order: ${dryRun.join(", ")} (expected ${expected.join(", ")})`,
    );
  return out;
}

/** Each deployable function under `dir` (a folder with an index.ts, not `_*` or `.*`), sorted. */
export function listFunctions(dir: string): FunctionInfo[] {
  const shared = path.join(dir, "_shared") + path.sep;
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (e) =>
        e.isDirectory() &&
        !/^[_.]/.test(e.name) &&
        fs.existsSync(path.join(dir, e.name, "index.ts")),
    )
    .map((e) => e.name)
    .sort()
    .map((name) => ({
      name,
      importsShared: sourceFiles(path.join(dir, name)).some((file) =>
        relativeSpecifiers(fs.readFileSync(file, "utf8")).some((spec) =>
          path.resolve(path.dirname(file), spec).startsWith(shared),
        ),
      ),
    }));
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sourceFiles(full);
    return /\.(ts|tsx|js|mjs)$/.test(e.name) ? [full] : [];
  });
}

/** The relative specifiers of every static import/export and dynamic import in `source`. */
function relativeSpecifiers(source: string): string[] {
  const re = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g;
  return [...source.matchAll(re)].map((m) => m[1]);
}

/**
 * What a release must do for the files changed since the plan's base: the migrations it adds, and
 * the functions to deploy (moduo-mcp first, then by name). A `_shared` change redeploys every
 * importer, the import map or its lock every function; tests and deleted functions are ignored.
 */
export function planFromDiff(changed: string[], functions: FunctionInfo[]): ReleasePlan {
  const migrations = changed.filter((p) => /^supabase\/migrations\/[^/]+\.sql$/.test(p)).sort();
  const deploy = new Set(changed.flatMap((p) => functionsFor(p, functions)));
  const ordered = [...deploy].sort((a, b) =>
    a === MCP_FUNCTION ? -1 : b === MCP_FUNCTION ? 1 : a.localeCompare(b),
  );
  return { migrations, functions: ordered, needed: migrations.length > 0 || ordered.length > 0 };
}

/** The functions one changed path redeploys: its own, every _shared importer, or all of them. */
function functionsFor(changedPath: string, functions: FunctionInfo[]): string[] {
  const prefix = "supabase/functions/";
  if (!changedPath.startsWith(prefix) || /\.test\.[cm]?[jt]sx?$/.test(changedPath)) return [];
  const rest = changedPath.slice(prefix.length);
  if (rest === "deno.json" || rest === "deno.lock") return functions.map((f) => f.name);
  const top = rest.split("/")[0];
  if (top === "_shared") return functions.filter((f) => f.importsShared).map((f) => f.name);
  return rest.includes("/") && functions.some((f) => f.name === top) ? [top] : [];
}

/**
 * `supabase functions deploy` for one function, run from the repo root, with the flags its
 * `[functions.<name>]` block in config.toml pins. A function with no block (or no verify_jwt)
 * throws: the CLI's default would verify JWTs that most of ours check themselves.
 */
export function deployArgs(name: string, configToml: string, ref: string): string[] {
  const block = tomlSection(configToml, `functions.${name}`);
  const verify = block === null ? null : /^verify_jwt\s*=\s*(true|false)\s*(#.*)?$/m.exec(block);
  if (block === null || !verify)
    throw new Error(
      `supabase/config.toml doesn't pin ${name}: add a [functions.${name}] block with verify_jwt`,
    );
  const args = ["functions", "deploy", name, `--remote=${ref}`, "--use-api"];
  if (verify[1] === "false") args.push("--no-verify-jwt");
  const map = /^import_map\s*=\s*"([^"]+)"/m.exec(block);
  // config.toml paths are relative to supabase/; the CLI's flag is relative to the repo root.
  if (map) args.push("--import-map", path.posix.join("supabase", map[1]));
  args.push("--yes");
  return args;
}

/** The body of one `[name]` table of a TOML file, up to the next table header; null if absent. */
function tomlSection(toml: string, name: string): string | null {
  const lines = toml.split("\n");
  const start = lines.findIndex((l) => l.trim() === `[${name}]`);
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^\s*\[/.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/**
 * The folder `db push` runs from (`--workdir`): the repo's config.toml with only
 * `[db.migrations] enabled` turned on (the repo keeps it off for the local stack), the
 * migrations, and the auth email templates config.toml points at. The repo is left untouched.
 */
export function prepareScratch(repoRoot: string, scratch: string): void {
  const src = path.join(repoRoot, "supabase");
  const lines = fs.readFileSync(path.join(src, "config.toml"), "utf8").split("\n");
  const start = lines.findIndex((l) => l.trim() === "[db.migrations]");
  let found = false;
  for (let i = start + 1; start >= 0 && i < lines.length && !/^\s*\[/.test(lines[i]); i++)
    if (/^enabled\s*=\s*(true|false)\s*$/.test(lines[i])) {
      lines[i] = "enabled = true";
      found = true;
      break;
    }
  if (!found)
    throw new Error("supabase/config.toml has no [db.migrations] `enabled = …` line to turn on");

  const dest = path.join(scratch, "supabase");
  fs.mkdirSync(path.join(dest, "migrations"), { recursive: true });
  fs.writeFileSync(path.join(dest, "config.toml"), lines.join("\n"));
  for (const f of fs.readdirSync(path.join(src, "migrations")).filter((f) => f.endsWith(".sql")))
    fs.copyFileSync(path.join(src, "migrations", f), path.join(dest, "migrations", f));
  if (fs.existsSync(path.join(src, "templates")))
    fs.cpSync(path.join(src, "templates"), path.join(dest, "templates"), { recursive: true });
}

/**
 * A CLI error without the row values Postgres puts in it (`Key (email)=(…)`, `Failing row contains
 * (…)`): this repo's Actions logs are public, and a migration that fails on a backfill prints them.
 */
export function redactRowValues(text: string): string {
  return text
    .split("\n")
    .filter((l) => !/^\s*DETAIL:\s*Failing row contains/i.test(l))
    .map((l) => l.replace(/(Key \([^)]*\))=\((?:[^()]|\([^()]*\))*\)/g, "$1=(…)"))
    .join("\n");
}

/** `text` with the password of any Postgres URL in it replaced: Actions logs here are public. */
export function redactDbPassword(text: string): string {
  // Up to the last @ before the host: a password may hold a raw @ or :, and URL parsers (and the
  // CLI) split at the last one. Stopping at the first would print the rest of the password.
  return text.replace(/(postgres(?:ql)?:\/\/[^:/@\s]+:)\S*@/gi, "$1***@");
}

/**
 * Why `url` can't carry the push, or undefined when it can: it must be `ref`'s session pooler
 * (IPv4, port 5432; transaction mode can't run migrations), with a password. Never echoes `url`.
 */
export function poolerUrlProblem(url: string, ref: string): string | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "SUPABASE_DB_URL is not a URL";
  }
  if (u.protocol !== "postgresql:" && u.protocol !== "postgres:")
    return "SUPABASE_DB_URL must be a postgresql:// URL";
  if (!u.hostname.toLowerCase().endsWith(".pooler.supabase.com"))
    return "SUPABASE_DB_URL must be the session pooler (…pooler.supabase.com): the direct connection is IPv6 only";
  if (!u.port) return "SUPABASE_DB_URL must name the session pooler's port, :5432";
  if (u.port !== "5432")
    return "SUPABASE_DB_URL must use the session pooler's port 5432 (transaction mode, 6543, can't run migrations)";
  if (decodeURIComponent(u.username) !== `postgres.${ref}`)
    return `SUPABASE_DB_URL must sign in as postgres.${ref} (this project)`;
  if (!u.password) return "SUPABASE_DB_URL has no password";
  if (/^\[.*\]$/.test(decodeURIComponent(u.password)))
    return "SUPABASE_DB_URL still has the dashboard's [YOUR-PASSWORD] placeholder: put the database password there";
  if (u.pathname !== "/postgres") return "SUPABASE_DB_URL must name the postgres database";
  const sslmode = u.searchParams.get("sslmode");
  if (sslmode && !["require", "verify-ca", "verify-full"].includes(sslmode))
    return `SUPABASE_DB_URL's sslmode=${sslmode} allows plaintext: use require, or leave it out (the job sets PGSSLMODE=require)`;
  return undefined;
}

/** How `now` differs from `was`, one line per version recorded, renamed or missing. */
function historyChanges(was: ProdRow[], now: ProdRow[]): string[] {
  if (fingerprint(was) === fingerprint(now)) return [];
  const before = new Map(was.map((r) => [r.version, r.name ?? ""]));
  const after = new Map(now.map((r) => [r.version, r.name ?? ""]));
  const out: string[] = [];
  for (const [v, name] of after) {
    if (!before.has(v)) out.push(`${v} ${name} recorded`);
    else if (before.get(v) !== name) out.push(`${v} recorded as ${name}, not ${before.get(v)}`);
  }
  for (const [v, name] of before) if (!after.has(v)) out.push(`${v} ${name} not recorded`);
  return out;
}

/** Prod's history from `db query --output-format json`: a bare array, or `{rows}` for an agent. */
function parseHistory(stdout: string): ProdRow[] {
  let body: unknown;
  try {
    body = JSON.parse(stdout);
  } catch {
    throw new Error(`prod's migration history isn't JSON:\n${stdout.trim()}`);
  }
  const rows = Array.isArray(body) ? body : (body as { rows?: unknown } | null)?.rows;
  // An empty list is a failed or mis-scoped read, never a prod with no history.
  if (
    !Array.isArray(rows) ||
    rows.length === 0 ||
    rows.some((r) => typeof (r as ProdRow | null)?.version !== "string")
  )
    throw new Error(
      `expected prod's migration history as rows of {version, name}, got:\n${stdout}`,
    );
  return (rows as ProdRow[]).map((r) => ({ version: r.version, name: r.name ?? "" }));
}

export type ReleaseInput = {
  /** Every migration file in the repo. */
  repo: RepoFile[];
  /** supabase/config.toml, for the deploy flags. */
  configToml: string;
  ref: string;
  /** The session pooler URL the push goes through; without it the push names `ref`. */
  dbUrl?: string;
  /** The folder prepareScratch filled; db push runs with it as --workdir. */
  scratch: string;
  /** The repo root; every other call runs from it. */
  root: string;
  /** The functions to deploy, in order (planFromDiff). */
  functions: string[];
  cli: Cli;
  log: (line: string) => void;
};

/** Applies prod's pending migrations, then deploys `functions`; throws before writing on drift. */
export async function runRelease(
  o: ReleaseInput,
): Promise<{ applied: string[]; deployed: string[] }> {
  const remote = `--remote=${o.ref}`;
  const run = async (args: string[]) => {
    o.log(redactDbPassword(`→ supabase ${args.join(" ")}`));
    const r = await o.cli(args, { cwd: o.root });
    if (r.code !== 0)
      throw new Error(
        `supabase ${args.slice(0, 2).join(" ")} failed (exit ${r.code}): ${redactDbPassword(redactRowValues((r.stderr || r.stdout).trim()))}`,
      );
    return r;
  };
  const readHistory = async () =>
    parseHistory(
      (await run(["db", "query", remote, "--read-only", "--output-format", "json", HISTORY_SQL]))
        .stdout,
    );
  const pushTarget = o.dbUrl ? `--remote=${o.dbUrl}` : remote;
  const push = ["db", "push", pushTarget, "--include-all", "--skip-vault", "--workdir", o.scratch];
  // Every function is pinned before anything is written.
  const deploys = o.functions.map((name) => ({
    name,
    args: deployArgs(name, o.configToml, o.ref),
  }));

  const before = await readHistory();
  const drift = checkDrift(before, o.repo);
  if (!drift.ok)
    throw new Error(
      `prod has migrations the repo doesn't (add or repair them first, docs/release.md):\n${indent(
        drift.prodOnly.map((r) => `${r.version} ${r.name}`),
      )}`,
    );
  const pending = [...drift.pending].sort(byVersion);
  o.log(`pending: ${pending.length ? pending.map(fileName).join(", ") : "none"}`);

  const dry = await run([...push, "--dry-run"]);
  const mismatches = dryRunMismatches(parseDryRun(`${dry.stdout}\n${dry.stderr}`), pending);
  if (mismatches.length)
    throw new Error(`the dry run doesn't match the pending migrations:\n${indent(mismatches)}`);

  const changed = historyChanges(before, await readHistory());
  if (changed.length)
    throw new Error(`prod's migration history changed during the release:\n${indent(changed)}`);

  if (pending.length) {
    await run([...push, "--yes"]);
    const expected = [...before, ...pending.map((f) => ({ version: f.version, name: f.name }))];
    const off = historyChanges(expected, await readHistory());
    if (off.length)
      throw new Error(`after the push, prod's history isn't the expected one:\n${indent(off)}`);
    o.log(`applied: ${pending.map(fileName).join(", ")}`);
  }

  const deployed: string[] = [];
  for (const d of deploys) {
    try {
      await run(d.args);
    } catch (e) {
      const done = deployed.length ? ` (deployed before it: ${deployed.join(", ")})` : "";
      throw new Error(`deploying ${d.name} failed${done}: ${(e as Error).message}`);
    }
    deployed.push(d.name);
  }
  return { applied: pending.map((f) => f.version), deployed };
}

// ---------------------------------------------------------------------------------------------
// CLI

const ROOT = path.resolve(import.meta.dirname, "../..");

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function git(args: string[]): string {
  const run = Bun.spawnSync(["git", ...args], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  if (run.exitCode !== 0)
    throw new Error(`git ${args.join(" ")} failed: ${run.stderr.toString().trim()}`);
  return run.stdout.toString();
}

function planRelease(base: string, head: string): ReleasePlan {
  const changed = git([
    "diff",
    "--name-only",
    base,
    head,
    "--",
    "supabase/migrations",
    "supabase/functions",
  ])
    .split("\n")
    .filter(Boolean);
  return planFromDiff(changed, listFunctions(path.join(ROOT, "supabase/functions")));
}

function summary(line: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) fs.appendFileSync(file, `${line}\n`);
}

const realCli: Cli = async (args, opts) => {
  const proc = Bun.spawn(["supabase", ...args], {
    cwd: opts?.cwd ?? ROOT,
    env: process.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
};

async function apply(base: string, head: string): Promise<void> {
  if (!process.env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_ACCESS_TOKEN is not set");
  const dbUrl = process.env.SUPABASE_DB_URL ?? "";
  const problem = dbUrl
    ? poolerUrlProblem(dbUrl, PROD_REF)
    : "SUPABASE_DB_URL is not set (the session pooler URL, in supabase-production)";
  if (problem) throw new Error(problem);
  // Mask the password itself, raw and decoded, so GitHub hides it in anything the CLI prints too.
  const secret = new URL(dbUrl).password;
  for (const value of new Set([secret, decodeURIComponent(secret)]))
    console.log(`::add-mask::${value}`);
  const plan = planRelease(base, head);
  const repo = fs
    .readdirSync(path.join(ROOT, "supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map(parseRepoFile);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "db-release-"));
  try {
    prepareScratch(ROOT, scratch);
    const out = await runRelease({
      repo,
      configToml: fs.readFileSync(path.join(ROOT, "supabase/config.toml"), "utf8"),
      ref: PROD_REF,
      dbUrl,
      scratch,
      root: ROOT,
      functions: plan.functions,
      cli: realCli,
      log: (line) => console.log(line),
    });
    const applied = out.applied.length ? out.applied.join(", ") : "none";
    const deployed = out.deployed.length ? out.deployed.join(", ") : "none";
    console.log(`Applied migrations: ${applied}\nDeployed functions: ${deployed}`);
    summary(`Supabase: applied migrations **${applied}**; deployed functions **${deployed}**.`);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  // Refused before anything else: apply writes to prod, and only release.yml runs it, after a
  // founder approved supabase-production.
  if (cmd === "apply" && process.env.GITHUB_ACTIONS !== "true") {
    console.error(
      "db-release.ts apply runs only in GitHub Actions (release.yml's supabase job, after a founder approves supabase-production). Ship with /release.",
    );
    return 2;
  }
  const base = flag(rest, "--base");
  const head = flag(rest, "--head");
  if ((cmd !== "plan" && cmd !== "apply") || !base || !head) {
    console.error("usage: db-release.ts plan|apply --base <ref> --head <ref>");
    return 2;
  }
  if (cmd === "plan") {
    const plan = planRelease(base, head);
    const list = (xs: string[]) => (xs.length ? xs.join(", ") : "none");
    console.log(`migrations since ${base}: ${list(plan.migrations)}`);
    console.log(`functions to deploy: ${list(plan.functions)}`);
    const out = process.env.GITHUB_OUTPUT;
    if (out) fs.appendFileSync(out, `supabase=${plan.needed}\nbase=${base}\n`);
    // What the approver reads before approving supabase-production: names, not counts.
    const names = (xs: string[]) =>
      xs.length ? xs.map((x) => `\`${path.basename(x)}\``).join(", ") : "none";
    summary(
      plan.needed
        ? `Supabase: **asks for approval** (since ${base}). Migrations: ${names(plan.migrations)}, plus any other repo migration prod lacks (the job lists them before pushing). Functions, in order: ${names(plan.functions)}.`
        : `Supabase: **skipped** (no migration or function changed since ${base}).`,
    );
    return 0;
  }
  try {
    await apply(base, head);
    return 0;
  } catch (e) {
    // A workflow command is one line: GitHub's escapes keep the whole message in the annotation.
    const message = (e as Error).message;
    const escaped = message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
    console.log(`::error::${escaped}`);
    summary(`Supabase: **failed**.\n\n\`\`\`\n${message}\n\`\`\``);
    return 1;
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
