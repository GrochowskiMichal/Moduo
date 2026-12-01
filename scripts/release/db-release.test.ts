// Contract tests for SF-2 (specs/ship-fast.md): release.yml's `supabase` job applies prod's
// pending migrations and deploys the changed Edge Functions, after a founder approved the
// `supabase-production` environment. Every Supabase call goes through an injected CLI, so
// nothing here reaches a hosted project.
import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  type Cli,
  deployArgs,
  dryRunMismatches,
  type FunctionInfo,
  listFunctions,
  parseDryRun,
  planFromDiff,
  poolerUrlProblem,
  prepareScratch,
  PROD_REF,
  redactDbPassword,
  redactRowValues,
  runRelease,
} from "./db-release.ts";
import { parseRepoFile, type ProdRow, type RepoFile } from "./migration-history.ts";

const root = path.resolve(import.meta.dirname, "../..");
const repoFiles = (...names: string[]): RepoFile[] => names.map((n) => parseRepoFile(`${n}.sql`));
const rows = (files: RepoFile[]): ProdRow[] =>
  files.map((f) => ({ version: f.version, name: f.name }));
const fileName = (f: RepoFile) => `${f.version}_${f.name}.sql`;

const temps: string[] = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "db-release-"));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// What CLI 3.4.0 prints for `db push --dry-run` (DbPush.run): the list goes to stderr, each name
// bold on a terminal.
const dryRunOutput = (names: string[]) =>
  [
    "DRY RUN: migrations will *not* be pushed to the database.",
    ...(names.length
      ? ["Would push these migrations:", ...names.map((n) => ` • \u001b[1m${n}\u001b[22m`)]
      : ["Remote database is up to date."]),
    "",
  ].join("\n");

describe("parseDryRun", () => {
  it("reads the files a dry run would push, in the order it lists them", () => {
    expect(
      parseDryRun(
        dryRunOutput(["20261129200000_rls_set_tasks_read.sql", "20261201090000_next_thing.sql"]),
      ),
    ).toEqual(["20261129200000_rls_set_tasks_read.sql", "20261201090000_next_thing.sql"]);
  });

  it("reads nothing when the database is up to date", () => {
    expect(parseDryRun(dryRunOutput([]))).toEqual([]);
  });

  it("refuses a dry run that skipped migrations (the scratch config left them disabled)", () => {
    const skipped =
      "DRY RUN: migrations will *not* be pushed to the database.\n" +
      "Skipping migrations because it is disabled in supabase/config.toml for project: moduo\n" +
      "Remote database is up to date.\n";
    expect(() => parseDryRun(skipped)).toThrow(/disabled/);
  });
});

describe("pending set equals the dry run", () => {
  const pending = repoFiles("20261129200000_rls_set_tasks_read", "20261201090000_next_thing");

  it("passes when the dry run lists exactly the pending files, in version order", () => {
    expect(dryRunMismatches(pending.map(fileName), pending)).toEqual([]);
    expect(dryRunMismatches([], [])).toEqual([]);
  });

  it("names a file the dry run would push that isn't pending", () => {
    const extra = "20261010000000_already_applied.sql";
    const out = dryRunMismatches([extra, ...pending.map(fileName)], pending);
    expect(out.length).toBeGreaterThan(0);
    expect(out.join("\n")).toContain(extra);
  });

  it("names each pending file the dry run leaves out", () => {
    const out = dryRunMismatches([fileName(pending[0])], pending);
    expect(out.join("\n")).toContain(fileName(pending[1]));
    expect(out.join("\n")).not.toContain(fileName(pending[0]));
  });

  it("names a pending file whose name differs from the dry run's under the same version", () => {
    const out = dryRunMismatches(["20261129200000_renamed.sql", fileName(pending[1])], pending);
    expect(out.join("\n")).toContain("20261129200000_renamed.sql");
    expect(out.join("\n")).toContain(fileName(pending[0]));
  });

  it("refuses the right files in the wrong order", () => {
    expect(dryRunMismatches([...pending].reverse().map(fileName), pending).length).toBeGreaterThan(
      0,
    );
  });
});

describe("listFunctions", () => {
  it("lists the repo's deployable functions, never _shared, each with whether it imports _shared", () => {
    const fns = listFunctions(path.join(root, "supabase/functions"));
    const names = fns.map((f) => f.name);
    expect(names).toContain("moduo-mcp");
    expect(names).not.toContain("_shared");
    expect(names.every((n) => !n.startsWith("_") && !n.startsWith("."))).toBe(true);
    expect(fns.find((f) => f.name === "moduo-mcp")?.importsShared).toBe(true);
  });

  it("tells an importer of _shared from a function that imports nothing from it", () => {
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, "_shared"));
    fs.writeFileSync(path.join(dir, "_shared/cors.ts"), "export const cors = {};\n");
    fs.mkdirSync(path.join(dir, "uses-shared/lib"), { recursive: true });
    fs.writeFileSync(path.join(dir, "uses-shared/index.ts"), 'import { x } from "./lib/x.ts";\n');
    fs.writeFileSync(
      path.join(dir, "uses-shared/lib/x.ts"),
      'export { cors as x } from "../../_shared/cors.ts";\n',
    );
    fs.mkdirSync(path.join(dir, "standalone"));
    fs.writeFileSync(path.join(dir, "standalone/index.ts"), 'import { z } from "zod";\n');
    fs.writeFileSync(path.join(dir, "deno.json"), "{}\n");
    const fns = listFunctions(dir);
    expect(fns.map((f) => f.name).sort()).toEqual(["standalone", "uses-shared"]);
    expect(fns.find((f) => f.name === "uses-shared")?.importsShared).toBe(true);
    expect(fns.find((f) => f.name === "standalone")?.importsShared).toBe(false);
  });
});

describe("functions to deploy from a diff", () => {
  const fns: FunctionInfo[] = [
    { name: "booking-public", importsShared: true },
    { name: "moduo-mcp", importsShared: true },
    { name: "push-send", importsShared: true },
    { name: "standalone", importsShared: false },
  ];

  it("deploys each function whose own files changed, and needs the job", () => {
    const plan = planFromDiff(
      ["supabase/functions/push-send/index.ts", "apps/app/src/main.tsx"],
      fns,
    );
    expect(plan.functions).toEqual(["push-send"]);
    expect(plan.migrations).toEqual([]);
    expect(plan.needed).toBe(true);
  });

  it("redeploys every importer when _shared changes, moduo-mcp first", () => {
    const plan = planFromDiff(["supabase/functions/_shared/cors.ts"], fns);
    expect(plan.functions).toEqual(["moduo-mcp", "booking-public", "push-send"]);
  });

  it("puts moduo-mcp first whatever else changed", () => {
    const plan = planFromDiff(
      ["supabase/functions/push-send/index.ts", "supabase/functions/moduo-mcp/tools.ts"],
      fns,
    );
    expect(plan.functions).toEqual(["moduo-mcp", "push-send"]);
  });

  it("redeploys every function when the import map or its lock changes", () => {
    for (const file of ["supabase/functions/deno.json", "supabase/functions/deno.lock"])
      expect(planFromDiff([file], fns).functions).toEqual([
        "moduo-mcp",
        "booking-public",
        "push-send",
        "standalone",
      ]);
  });

  it("ignores test files", () => {
    const plan = planFromDiff(
      ["supabase/functions/push-send/index.test.ts", "supabase/functions/_shared/cors.test.ts"],
      fns,
    );
    expect(plan.functions).toEqual([]);
    expect(plan.needed).toBe(false);
  });

  it("ignores a function that no longer exists (deleted in the diff)", () => {
    expect(planFromDiff(["supabase/functions/retired/index.ts"], fns).functions).toEqual([]);
  });

  it("needs the job for a new migration, with no function to deploy", () => {
    const plan = planFromDiff(["supabase/migrations/20261201090000_next_thing.sql"], fns);
    expect(plan.migrations).toEqual(["supabase/migrations/20261201090000_next_thing.sql"]);
    expect(plan.functions).toEqual([]);
    expect(plan.needed).toBe(true);
  });

  it("skips the job when neither migrations nor functions changed", () => {
    const plan = planFromDiff(
      ["apps/app/src/main.tsx", "supabase/tests/rls.test.sql", "docs/release.md"],
      fns,
    );
    expect(plan).toEqual({ migrations: [], functions: [], needed: false });
  });
});

describe("deploy flags per function", () => {
  const config = `
[functions.moduo-mcp]
verify_jwt = false
import_map = "./functions/deno.json"

[functions.checks-jwt]
verify_jwt = true
import_map = "./functions/deno.json"

[functions.no-map]
verify_jwt = false
`;

  it("deploys to prod through the API, unattended", () => {
    const args = deployArgs("moduo-mcp", config, PROD_REF);
    expect(args.slice(0, 3)).toEqual(["functions", "deploy", "moduo-mcp"]);
    expect(args).toContain(`--remote=${PROD_REF}`);
    expect(args).toContain("--use-api");
    expect(args).toContain("--yes");
  });

  it("passes --no-verify-jwt and the import map exactly as config.toml pins them", () => {
    const mcp = deployArgs("moduo-mcp", config, PROD_REF);
    expect(mcp).toContain("--no-verify-jwt");
    expect(mcp[mcp.indexOf("--import-map") + 1]).toBe("supabase/functions/deno.json");

    const jwt = deployArgs("checks-jwt", config, PROD_REF);
    expect(jwt).not.toContain("--no-verify-jwt");
    expect(jwt).toContain("--import-map");

    const noMap = deployArgs("no-map", config, PROD_REF);
    expect(noMap).toContain("--no-verify-jwt");
    expect(noMap).not.toContain("--import-map");
  });

  it("refuses a function config.toml doesn't pin (the CLI default would verify JWTs)", () => {
    expect(() => deployArgs("unpinned", config, PROD_REF)).toThrow(/unpinned/);
  });

  it("pins every function in the repo", () => {
    const repoConfig = fs.readFileSync(path.join(root, "supabase/config.toml"), "utf8");
    for (const f of listFunctions(path.join(root, "supabase/functions")))
      expect(() => deployArgs(f.name, repoConfig, PROD_REF)).not.toThrow();
  });
});

describe("prepareScratch", () => {
  it("copies config, migrations and templates, turning on migrations in the copy only", () => {
    const repo = tempDir();
    const sb = path.join(repo, "supabase");
    fs.mkdirSync(path.join(sb, "migrations"), { recursive: true });
    fs.mkdirSync(path.join(sb, "templates"), { recursive: true });
    fs.mkdirSync(path.join(sb, "functions"), { recursive: true });
    const config = [
      'project_id = "moduo"',
      "",
      "[db.migrations]",
      "# If disabled, migrations will be skipped during a db push or reset.",
      "enabled = false",
      "schema_paths = []",
      "",
      "[db.seed]",
      "enabled = false",
      "",
      "[functions.moduo-mcp]",
      "verify_jwt = false",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(sb, "config.toml"), config);
    fs.writeFileSync(
      path.join(sb, "migrations/20261129200000_rls_set_tasks_read.sql"),
      "select 1;\n",
    );
    fs.writeFileSync(path.join(sb, "templates/invite.html"), "<p>hi</p>\n");

    const scratch = path.join(tempDir(), "scratch");
    prepareScratch(repo, scratch);

    const copied = fs.readFileSync(path.join(scratch, "supabase/config.toml"), "utf8");
    const section = (text: string, name: string) =>
      text.split(/\n(?=\[)/).find((s) => s.startsWith(`[${name}]`)) ?? "";
    expect(section(copied, "db.migrations")).toMatch(/^enabled = true$/m);
    expect(section(copied, "db.seed")).toMatch(/^enabled = false$/m);
    expect(copied).toContain("[functions.moduo-mcp]");
    expect(fs.readFileSync(path.join(sb, "config.toml"), "utf8")).toBe(config);
    expect(fs.readdirSync(path.join(scratch, "supabase/migrations"))).toEqual([
      "20261129200000_rls_set_tasks_read.sql",
    ]);
    expect(fs.existsSync(path.join(scratch, "supabase/templates/invite.html"))).toBe(true);
  });

  it("refuses a config.toml with no [db.migrations] enabled line to turn on", () => {
    const repo = tempDir();
    fs.mkdirSync(path.join(repo, "supabase/migrations"), { recursive: true });
    fs.mkdirSync(path.join(repo, "supabase/templates"), { recursive: true });
    fs.writeFileSync(path.join(repo, "supabase/config.toml"), "[db]\nport = 54322\n");
    expect(() => prepareScratch(repo, path.join(tempDir(), "scratch"))).toThrow(/db\.migrations/);
  });
});

// A fake Supabase CLI: prod's history is a variable a push updates, so the order of reads,
// dry run, push and deploys is what the test sees.
type Fake = {
  cli: Cli;
  calls: string[][];
  writes: () => string[][];
};
function fakeCli(o: {
  history: ProdRow[];
  dryRun: string[];
  afterPush?: ProdRow[];
  onRead?: (n: number, history: ProdRow[]) => ProdRow[];
  failDeploy?: string;
  wrapRows?: boolean;
}): Fake {
  const calls: string[][] = [];
  let history = o.history;
  let reads = 0;
  const cli: Cli = async (args) => {
    calls.push(args);
    if (args.includes("query")) {
      reads += 1;
      if (o.onRead) history = o.onRead(reads, history);
      const body = o.wrapRows ? { rows: history } : history;
      return { code: 0, stdout: JSON.stringify(body), stderr: "" };
    }
    if (args.includes("push") && args.includes("--dry-run"))
      return {
        code: 0,
        stdout: "Finished supabase db push.\n",
        stderr: dryRunOutput(o.dryRun),
      };
    if (args.includes("push")) {
      if (o.afterPush) history = o.afterPush;
      return { code: 0, stdout: "Finished supabase db push.\n", stderr: "" };
    }
    if (args.includes("deploy")) {
      const name = args[args.indexOf("deploy") + 1];
      return name === o.failDeploy
        ? { code: 1, stdout: "", stderr: `failed to deploy ${name}` }
        : { code: 0, stdout: `Deployed Function ${name}`, stderr: "" };
    }
    return {
      code: 1,
      stdout: "",
      stderr: `unexpected call: ${args.join(" ")}`,
    };
  };
  const writes = () =>
    calls.filter((a) => (a.includes("push") && !a.includes("--dry-run")) || a.includes("deploy"));
  return { cli, calls, writes };
}

describe("runRelease", () => {
  const applied = repoFiles("20261010000000_first", "20261122120000_tasks_rrule_until_wall_clock");
  const pending = repoFiles("20261129200000_rls_set_tasks_read");
  const repo = [...applied, ...pending];
  const config = ["moduo-mcp", "push-send"]
    .map((n) => `[functions.${n}]\nverify_jwt = false\nimport_map = "./functions/deno.json"\n`)
    .join("\n");
  const base = {
    repo,
    configToml: config,
    ref: PROD_REF,
    scratch: "/scratch",
    root: "/repo",
    log: () => {},
  };

  it("checks, dry-runs, re-checks, pushes, verifies, then deploys functions in the given order", async () => {
    const fake = fakeCli({
      history: rows(applied),
      dryRun: pending.map(fileName),
      afterPush: rows(repo),
    });
    const out = await runRelease({
      ...base,
      cli: fake.cli,
      functions: ["moduo-mcp", "push-send"],
    });
    expect(out.applied).toEqual(pending.map((f) => f.version));
    expect(out.deployed).toEqual(["moduo-mcp", "push-send"]);

    const kinds = fake.calls.map((a) =>
      a.includes("query")
        ? "read"
        : a.includes("--dry-run")
          ? "dry-run"
          : a.includes("push")
            ? "push"
            : `deploy ${a[a.indexOf("deploy") + 1]}`,
    );
    const push = kinds.indexOf("push");
    expect(kinds.indexOf("read")).toBeLessThan(kinds.indexOf("dry-run"));
    expect(kinds.slice(kinds.indexOf("dry-run"), push)).toContain("read");
    expect(kinds.slice(push)).toContain("read");
    expect(kinds.slice(push + 1).filter((k) => k.startsWith("deploy"))).toEqual([
      "deploy moduo-mcp",
      "deploy push-send",
    ]);
    expect(kinds.filter((k) => k === "push")).toHaveLength(1);
    const lastRead = kinds.lastIndexOf("read");
    expect(lastRead).toBeGreaterThan(push);
    expect(lastRead).toBeLessThan(kinds.indexOf("deploy moduo-mcp"));
  });

  it("reads prod read-only, and pushes from the scratch folder with the flags that make it real", async () => {
    const fake = fakeCli({
      history: rows(applied),
      dryRun: pending.map(fileName),
      afterPush: rows(repo),
    });
    await runRelease({ ...base, cli: fake.cli, functions: [] });
    for (const read of fake.calls.filter((a) => a.includes("query"))) {
      expect(read).toContain("--read-only");
      expect(read).toContain(`--remote=${PROD_REF}`);
    }
    const dry = fake.calls.find((a) => a.includes("--dry-run"));
    const push = fake.calls.find((a) => a.includes("push") && !a.includes("--dry-run"));
    for (const call of [dry, push]) {
      expect(call).toBeDefined();
      expect(call).toContain("--include-all");
      expect(call).toContain("--skip-vault");
      expect(call).toContain(`--remote=${PROD_REF}`);
      expect(call?.[call.indexOf("--workdir") + 1]).toBe("/scratch");
    }
    expect(push).toContain("--yes");
  });

  it("deploys each function with deployArgs", async () => {
    const fake = fakeCli({ history: rows(repo), dryRun: [] });
    await runRelease({
      ...base,
      cli: fake.cli,
      functions: ["moduo-mcp", "push-send"],
    });
    const deploys = fake.calls.filter((a) => a.includes("deploy"));
    expect(deploys).toEqual([
      deployArgs("moduo-mcp", config, PROD_REF),
      deployArgs("push-send", config, PROD_REF),
    ]);
  });

  it("reads a history the CLI wraps in {rows} (it does when it detects an agent)", async () => {
    const fake = fakeCli({
      history: rows(applied),
      dryRun: pending.map(fileName),
      afterPush: rows(repo),
      wrapRows: true,
    });
    const out = await runRelease({ ...base, cli: fake.cli, functions: [] });
    expect(out.applied).toEqual(pending.map((f) => f.version));
  });

  it("with nothing pending, pushes nothing and still deploys the functions", async () => {
    const fake = fakeCli({ history: rows(repo), dryRun: [] });
    const out = await runRelease({
      ...base,
      cli: fake.cli,
      functions: ["push-send"],
    });
    expect(out.applied).toEqual([]);
    expect(out.deployed).toEqual(["push-send"]);
    expect(fake.writes().filter((a) => a.includes("push"))).toEqual([]);
  });

  it("fails before writing when prod has a version the repo doesn't, naming it", async () => {
    const fake = fakeCli({
      history: [...rows(applied), { version: "20261125000000", name: "hotfix_in_sql_editor" }],
      dryRun: pending.map(fileName),
    });
    await expect(runRelease({ ...base, cli: fake.cli, functions: ["moduo-mcp"] })).rejects.toThrow(
      /20261125000000/,
    );
    expect(fake.writes()).toEqual([]);
  });

  it("fails before writing when the dry run lists anything but the pending set, naming it", async () => {
    const fake = fakeCli({
      history: rows(applied),
      dryRun: ["20261122120000_tasks_rrule_until_wall_clock.sql", ...pending.map(fileName)],
    });
    await expect(runRelease({ ...base, cli: fake.cli, functions: ["moduo-mcp"] })).rejects.toThrow(
      /20261122120000_tasks_rrule_until_wall_clock/,
    );
    expect(fake.writes()).toEqual([]);
  });

  it("fails before writing when the history changes between check and push, naming the change", async () => {
    const fake = fakeCli({
      history: rows(applied),
      dryRun: pending.map(fileName),
      onRead: (n, h) =>
        n === 2 ? [...h, { version: "20261130120000", name: "someone_elses" }] : h,
    });
    await expect(runRelease({ ...base, cli: fake.cli, functions: ["moduo-mcp"] })).rejects.toThrow(
      /20261130120000/,
    );
    expect(fake.writes()).toEqual([]);
  });

  it("fails when a pushed file isn't recorded under its version afterwards, and deploys nothing", async () => {
    // The silent no-op: the push "succeeds" and prod's history is unchanged.
    const fake = fakeCli({
      history: rows(applied),
      dryRun: pending.map(fileName),
    });
    await expect(runRelease({ ...base, cli: fake.cli, functions: ["moduo-mcp"] })).rejects.toThrow(
      /20261129200000/,
    );
    expect(fake.writes().filter((a) => a.includes("deploy"))).toEqual([]);
  });

  it("fails when the push records a version under another name", async () => {
    const fake = fakeCli({
      history: rows(applied),
      dryRun: pending.map(fileName),
      afterPush: [...rows(applied), { version: "20261129200000", name: "something_else" }],
    });
    await expect(runRelease({ ...base, cli: fake.cli, functions: [] })).rejects.toThrow(
      /20261129200000/,
    );
  });

  it("stops at the first function that fails to deploy, naming it", async () => {
    const fake = fakeCli({
      history: rows(repo),
      dryRun: [],
      failDeploy: "moduo-mcp",
    });
    await expect(
      runRelease({
        ...base,
        cli: fake.cli,
        functions: ["moduo-mcp", "push-send"],
      }),
    ).rejects.toThrow(/moduo-mcp/);
    expect(fake.calls.filter((a) => a.includes("deploy")).map((a) => a[2])).toEqual(["moduo-mcp"]);
  });

  it("fails on a CLI error instead of reading an empty history", async () => {
    const cli: Cli = async () => ({
      code: 1,
      stdout: "",
      stderr: "Unauthorized",
    });
    await expect(runRelease({ ...base, cli, functions: [] })).rejects.toThrow(/Unauthorized/);
  });
});

describe("redactRowValues", () => {
  it("keeps Postgres row values out of the public Actions log", () => {
    const stderr = [
      'ERROR: duplicate key value violates unique constraint "contacts_email_key" (SQLSTATE 23505)',
      "DETAIL: Key (workspace_id, email)=(7f1c, ada@example.com) already exists.",
      "At statement 3: insert into contacts …",
    ].join("\n");
    const out = redactRowValues(stderr);
    expect(out).not.toContain("ada@example.com");
    expect(out).toContain("contacts_email_key");
    expect(out).toContain("Key (workspace_id, email)=(…)");
  });

  it("drops a DETAIL line that carries a failing row", () => {
    const out = redactRowValues(
      "ERROR: new row violates check constraint\nDETAIL: Failing row contains (1, ada@example.com, null).",
    );
    expect(out).not.toContain("ada@example.com");
    expect(out).toContain("new row violates check constraint");
  });

  it("is the error runRelease throws for a failed CLI call", async () => {
    const cli: Cli = async () => ({
      code: 1,
      stdout: "",
      stderr: "ERROR: boom\nDETAIL: Key (email)=(ada@example.com) already exists.",
    });
    const err = await runRelease({
      repo: repoFiles("20261010000000_first"),
      configToml: "",
      ref: PROD_REF,
      scratch: "/scratch",
      root: "/repo",
      functions: [],
      log: () => {},
      cli,
    }).catch((e: Error) => e);
    expect(String(err)).toContain("boom");
    expect(String(err)).not.toContain("ada@example.com");
  });
});

describe("the apply command", () => {
  it("refuses to run outside GitHub Actions, before calling Supabase", () => {
    const env = { ...process.env };
    delete env.GITHUB_ACTIONS;
    delete env.CI;
    const run = Bun.spawnSync(
      [
        process.execPath,
        path.join(import.meta.dirname, "db-release.ts"),
        "apply",
        "--base",
        "v0.0.0",
        "--head",
        "HEAD",
      ],
      {
        cwd: root,
        env: {
          ...env,
          PATH: "/usr/bin:/bin:" + path.dirname(process.execPath),
        },
      },
    );
    expect(run.exitCode).toBe(2);
    expect(run.stderr.toString()).toMatch(/GitHub Actions|release\.yml/);
  });
});

// Database URLs for the tests, built at run time so no URL with a literal password sits in the
// source (secret scanners flag one, even a fixture).
const FAKE_SECRET = ["fixture", "only", "value"].join("-");
const dbUrlFor = (user: string, secret: string, host: string, port = 5432) =>
  ["postgresql://", user, secret ? `:${secret}` : "", "@", host, `:${port}/postgres`].join("");
const POOLER_HOST = "aws-1-eu-central-1.pooler.supabase.com";

// v1.9.0's supabase job failed at the dry run: "IPv6 is not supported on your current network".
// The direct connection is IPv6 only and GitHub's runners are IPv4 only, so the push goes
// through the session pooler (IPv4), passed as SUPABASE_DB_URL. Reads and deploys stay on the API.
describe("pushes through the session pooler (IPv4)", () => {
  const password = FAKE_SECRET;
  const poolerUrl = dbUrlFor(`postgres.${PROD_REF}`, password, POOLER_HOST);
  const applied = repoFiles("20261010000000_first");
  const pending = repoFiles("20261129200000_rls_set_tasks_read");
  const repo = [...applied, ...pending];
  const config = `[functions.push-send]\nverify_jwt = false\nimport_map = "./functions/deno.json"\n`;
  const base = { repo, configToml: config, ref: PROD_REF, scratch: "/scratch", root: "/repo" };

  it("dry-runs and pushes through the database URL, and reads and deploys through the API", async () => {
    const fake = fakeCli({
      history: rows(applied),
      dryRun: pending.map(fileName),
      afterPush: rows(repo),
    });
    await runRelease({
      ...base,
      dbUrl: poolerUrl,
      cli: fake.cli,
      log: () => {},
      functions: ["push-send"],
    });
    for (const call of fake.calls.filter((a) => a.includes("push"))) {
      expect(call).toContain(`--remote=${poolerUrl}`);
      expect(call).not.toContain(`--remote=${PROD_REF}`);
    }
    for (const call of fake.calls.filter((a) => a.includes("query") || a.includes("deploy")))
      expect(call).toContain(`--remote=${PROD_REF}`);
  });

  it("never logs the database password, and keeps it out of a failed push's error", async () => {
    const logs: string[] = [];
    const ok = fakeCli({
      history: rows(applied),
      dryRun: pending.map(fileName),
      afterPush: rows(repo),
    });
    await runRelease({
      ...base,
      dbUrl: poolerUrl,
      cli: ok.cli,
      log: (l) => logs.push(l),
      functions: [],
    });
    expect(logs.join("\n")).not.toContain(password);
    expect(logs.join("\n")).toContain("pooler.supabase.com");

    const failing: Cli = async (args) =>
      args.includes("query")
        ? { code: 0, stdout: JSON.stringify(rows(applied)), stderr: "" }
        : { code: 1, stdout: "", stderr: `failed to connect to ${poolerUrl}: timeout` };
    const err = await runRelease({
      ...base,
      dbUrl: poolerUrl,
      cli: failing,
      log: () => {},
      functions: [],
    }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain(password);
  });
});

describe("redactDbPassword", () => {
  it("hides a password that holds a raw @ or :, up to the host's @ (validator, #1076)", () => {
    const secret = ["pa", "ss:wd@more"].join("@");
    const line = redactDbPassword(
      `→ supabase db push --remote=${dbUrlFor("postgres.x", secret, POOLER_HOST)}`,
    );
    expect(line).not.toContain("ss:wd");
    expect(line).not.toContain("more");
    expect(line).toContain(`@${POOLER_HOST}`);
  });

  it("hides the password whatever the scheme's case", () => {
    const line = redactDbPassword(dbUrlFor("postgres.x", FAKE_SECRET, POOLER_HOST).toUpperCase());
    expect(line).not.toContain(FAKE_SECRET.toUpperCase());
  });
});

describe("poolerUrlProblem", () => {
  const ok = dbUrlFor(`postgres.${PROD_REF}`, FAKE_SECRET, POOLER_HOST);

  it("accepts the project's session pooler URL", () => {
    expect(poolerUrlProblem(ok, PROD_REF)).toBeUndefined();
    expect(poolerUrlProblem(ok.replace("postgresql:", "postgres:"), PROD_REF)).toBeUndefined();
  });

  it("refuses the direct connection, which is IPv6 only", () => {
    expect(
      poolerUrlProblem(dbUrlFor("postgres", FAKE_SECRET, `db.${PROD_REF}.supabase.co`), PROD_REF),
    ).toMatch(/pooler/);
  });

  it("refuses transaction mode (port 6543), which can't run migrations", () => {
    expect(
      poolerUrlProblem(dbUrlFor(`postgres.${PROD_REF}`, FAKE_SECRET, POOLER_HOST, 6543), PROD_REF),
    ).toMatch(/5432|session/);
  });

  it("refuses another project's pooler URL and one without a password", () => {
    expect(
      poolerUrlProblem(dbUrlFor("postgres.otherproject", FAKE_SECRET, POOLER_HOST), PROD_REF),
    ).toMatch(new RegExp(PROD_REF));
    expect(poolerUrlProblem(dbUrlFor(`postgres.${PROD_REF}`, "", POOLER_HOST), PROD_REF)).toMatch(
      /password/,
    );
  });

  it("refuses the dashboard's [YOUR-PASSWORD] placeholder", () => {
    expect(
      poolerUrlProblem(dbUrlFor(`postgres.${PROD_REF}`, "[YOUR-PASSWORD]", POOLER_HOST), PROD_REF),
    ).toMatch(/placeholder|password/i);
  });

  it("refuses a URL that turns TLS off or lets it fall back to plaintext", () => {
    for (const mode of ["disable", "allow", "prefer"])
      expect(poolerUrlProblem(`${ok}?sslmode=${mode}`, PROD_REF)).toMatch(/sslmode|TLS/);
    expect(poolerUrlProblem(`${ok}?sslmode=require`, PROD_REF)).toBeUndefined();
  });

  it("accepts an upper-case host, and names the port when the URL has none", () => {
    expect(
      poolerUrlProblem(
        dbUrlFor(`postgres.${PROD_REF}`, FAKE_SECRET, POOLER_HOST.toUpperCase()),
        PROD_REF,
      ),
    ).toBeUndefined();
    expect(poolerUrlProblem(ok.replace(":5432/", "/"), PROD_REF)).toMatch(/5432/);
  });

  it("refuses another database than postgres", () => {
    expect(poolerUrlProblem(ok.replace(":5432/postgres", ":5432/other"), PROD_REF)).toMatch(
      /postgres/,
    );
  });

  it("refuses something that isn't a URL, without echoing it", () => {
    const problem = poolerUrlProblem("not a url with secret-bits", PROD_REF);
    expect(problem).toBeDefined();
    expect(problem).not.toContain("secret-bits");
  });
});
