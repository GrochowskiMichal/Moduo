// Contract tests for SF-1 (specs/ship-fast.md): the one-time repair of prod's
// migration history and the drift check SF-2's release job runs before a push.
import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CATALOG_CHECKS,
  checkDrift,
  fingerprint,
  parseRepoFile,
  planRepair,
  type ProdRow,
  renderRepairSql,
  type RepoFile,
} from "./migration-history.ts";

const prodRow = (version: string, name: string): ProdRow => ({ version, name });
const repoFiles = (...names: string[]): RepoFile[] => names.map((n) => parseRepoFile(`${n}.sql`));
const versions = (rows: { version: string }[]) => rows.map((r) => r.version).sort();

describe("parseRepoFile", () => {
  it("splits a migration file name into version and name", () => {
    expect(parseRepoFile("20261009210000_api_key_expiry.sql")).toEqual({
      version: "20261009210000",
      name: "api_key_expiry",
    });
  });

  it("refuses a name that is not a migration", () => {
    expect(() => parseRepoFile("README.md")).toThrow();
    expect(() => parseRepoFile("2026_x.sql")).toThrow();
  });
});

describe("planRepair", () => {
  it("plans a repair from prod and repo lists", () => {
    const prod = [
      prodRow("20260101000000", "applied_in_the_editor"),
      prodRow("20260512092241", "fix_a"),
      prodRow("20261001233514", "dup"),
      prodRow("20261008015849", "dup"),
      prodRow("20261020120000", "same"),
    ];
    const repo = repoFiles(
      "20260512120000_fix_a",
      "20261008120000_dup",
      "20261020120000_same",
      "20261129200000_new_pending",
    );

    const plan = planRepair({ prod, repo, checks: {} });

    // Every prod version the repo doesn't have goes, renamed or not.
    expect(plan.remove.slice().sort()).toEqual([
      "20260101000000",
      "20260512092241",
      "20261001233514",
      "20261008015849",
    ]);
    // Files applied under another version come back under their own.
    expect(versions(plan.insert)).toEqual(["20260512120000", "20261008120000"]);
    // A file newer than the cutoff with no match anywhere is work prod hasn't seen.
    expect(versions(plan.pending)).toEqual(["20261129200000"]);
    expect(plan.unmatched).toEqual([]);
    expect(plan.ready).toBe(true);
    // After the repair prod lists exactly the repo, minus what is pending.
    expect(plan.expectedVersions).toEqual(["20260512120000", "20261008120000", "20261020120000"]);
  });

  it("matches renamed files by name, unmatched ones need a check", () => {
    const prod = [
      prodRow("20260628215535", "contacts_v2_schema"),
      prodRow("20260628215625", "contacts_v2_ops"),
      prodRow("20260606120000", "create_tasks_module_x"),
      prodRow("20260611131017", "create_tasks_module"),
    ];
    const repo = repoFiles(
      "20260606120000_create_tasks_module",
      "20260628140000_contacts_v2",
      "20261129200000_rls_set_tasks_read",
    );

    const unchecked = planRepair({ prod, repo, checks: {} });
    // create_tasks_module is on prod under another version: matched by name, no check.
    expect(versions(unchecked.insert)).toEqual([]);
    expect(unchecked.remove).not.toContain("20260606120000");
    expect(unchecked.remove).toContain("20260611131017");
    // contacts_v2 predates the cutoff and has no name in prod: it needs its catalog check.
    expect(unchecked.unmatched).toEqual([
      { file: { version: "20260628140000", name: "contacts_v2" }, check: "missing" },
    ]);
    expect(versions(unchecked.pending)).toEqual(["20261129200000"]);
    expect(unchecked.ready).toBe(false);

    const checked = planRepair({ prod, repo, checks: { contacts_v2: true } });
    expect(checked.unmatched).toEqual([
      { file: { version: "20260628140000", name: "contacts_v2" }, check: "pass" },
    ]);
    expect(versions(checked.insert)).toEqual(["20260628140000"]);
    expect(checked.ready).toBe(true);
    expect(checked.expectedVersions).toEqual(["20260606120000", "20260628140000"]);
  });

  it("a file sharing its name with one prod already has under the repo's version stays pending", () => {
    // Validator, SF-1: the name only counts when prod's row belongs to no repo file.
    const prod = [prodRow("20260101000000", "fix_rls")];
    const repo = repoFiles("20260101000000_fix_rls", "20261201000000_fix_rls");
    const plan = planRepair({ prod, repo, checks: {} });
    expect(versions(plan.insert)).toEqual([]);
    expect(versions(plan.pending)).toEqual(["20261201000000"]);
    expect(plan.expectedVersions).toEqual(["20260101000000"]);
  });

  it("a prod-only name that two repo files share needs a check for both", () => {
    const prod = [prodRow("20260101000000", "dup")];
    const repo = repoFiles("20260102000000_dup", "20260103000000_dup");
    const plan = planRepair({ prod, repo, checks: {} });
    expect(versions(plan.insert)).toEqual([]);
    expect(plan.unmatched.map((u) => [u.file.version, u.check])).toEqual([
      ["20260102000000", "missing"],
      ["20260103000000", "missing"],
    ]);
    expect(plan.ready).toBe(false);
  });

  it("refuses when a catalog check is missing or fails", () => {
    const prod = [prodRow("20260101000000", "something_else")];
    const repo = repoFiles("20261009210000_api_key_expiry");

    const failed = planRepair({ prod, repo, checks: { api_key_expiry: false } });
    expect(failed.unmatched).toEqual([
      { file: { version: "20261009210000", name: "api_key_expiry" }, check: "fail" },
    ]);
    expect(failed.ready).toBe(false);
    expect(versions(failed.insert)).toEqual([]);
    expect(() => renderRepairSql(failed, prod)).toThrow(/api_key_expiry/);

    const missing = planRepair({ prod, repo, checks: {} });
    expect(missing.ready).toBe(false);
    expect(() => renderRepairSql(missing, prod)).toThrow(/api_key_expiry/);
  });
});

describe("renderRepairSql", () => {
  const prod = [prodRow("20260512092241", "fix_a"), prodRow("20261020120000", "same")];
  const repo = repoFiles("20260512120000_fix_a", "20261020120000_same", "20261129200000_new");
  const plan = planRepair({ prod, repo, checks: {} });
  const sql = renderRepairSql(plan, prod);

  it("is one transaction that keeps a copy of the table first", () => {
    expect(sql.trimStart().toLowerCase().startsWith("begin;")).toBe(true);
    expect(sql.trimEnd().toLowerCase().endsWith("commit;")).toBe(true);
    const copy = sql.toLowerCase().indexOf("schema_migrations_pre_sf1");
    const del = sql.toLowerCase().indexOf("delete from supabase_migrations.schema_migrations");
    expect(copy).toBeGreaterThan(-1);
    expect(del).toBeGreaterThan(copy);
  });

  it("refuses to run when prod changed since the plan", () => {
    // The fingerprint of the rows the plan was made from is asserted before any write.
    expect(sql).toContain(fingerprint(prod));
    expect(sql.toLowerCase()).toContain("raise exception");
  });

  it("deletes the prod-only versions and inserts the repo versions with empty statements", () => {
    expect(sql).toContain("'20260512092241'");
    expect(sql).toMatch(/\('20260512120000',\s*'fix_a',\s*ARRAY\[\]::text\[\]\)/);
    expect(sql).not.toContain("20261129200000");
  });

  it("checks the row count it leaves behind", () => {
    expect(sql).toContain(String(plan.expectedVersions.length));
  });
});

describe("fingerprint", () => {
  it("is the md5 of version:name pairs in version order, as Postgres computes it", () => {
    const rows = [prodRow("20261020120000", "b"), prodRow("20260512092241", "a")];
    const expected = createHash("md5").update("20260512092241:a,20261020120000:b").digest("hex");
    expect(fingerprint(rows)).toBe(expected);
  });
});

describe("checkDrift", () => {
  it("drift: prod-only version fails", () => {
    const repo = repoFiles("20261020120000_same", "20261129200000_new");
    const drifted = checkDrift(
      [prodRow("20261020120000", "same"), prodRow("20261201000000", "from_the_editor")],
      repo,
    );
    expect(drifted.ok).toBe(false);
    expect(drifted.prodOnly).toEqual([prodRow("20261201000000", "from_the_editor")]);

    const clean = checkDrift([prodRow("20261020120000", "same")], repo);
    expect(clean.ok).toBe(true);
    expect(clean.prodOnly).toEqual([]);
    expect(versions(clean.pending)).toEqual(["20261129200000"]);
  });

  it("drift: the check command exits non-zero and names the version", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "migration-history-"));
    const migrations = path.join(dir, "migrations");
    fs.mkdirSync(migrations);
    fs.writeFileSync(path.join(migrations, "20261020120000_same.sql"), "select 1;\n");
    const prodFile = path.join(dir, "prod.json");
    fs.writeFileSync(
      prodFile,
      JSON.stringify([
        prodRow("20261020120000", "same"),
        prodRow("20261201000000", "from_the_editor"),
      ]),
    );

    const script = path.join(import.meta.dir, "migration-history.ts");
    const run = (prod: string) =>
      Bun.spawnSync(["bun", script, "check", "--prod", prod, "--migrations", migrations]);

    const bad = run(prodFile);
    expect(bad.exitCode).not.toBe(0);
    expect(`${bad.stdout.toString()}${bad.stderr.toString()}`).toContain("20261201000000");

    fs.writeFileSync(prodFile, JSON.stringify([prodRow("20261020120000", "same")]));
    expect(run(prodFile).exitCode).toBe(0);
  });
});

describe("CATALOG_CHECKS", () => {
  it("has a probe for each file prod has under no name", () => {
    expect(Object.keys(CATALOG_CHECKS).sort()).toEqual([
      "api_key_expiry",
      "companies_delete",
      "contacts_v2",
    ]);
    for (const probe of Object.values(CATALOG_CHECKS)) {
      expect(probe.toLowerCase()).toMatch(/^\s*select\b/);
    }
  });
});
