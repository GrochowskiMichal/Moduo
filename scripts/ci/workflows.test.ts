import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

// Contract tests for SF-2 (specs/ship-fast.md): release.yml's `supabase` job. Text checks, like
// config-traps.test.ts: the repo has no YAML parser.
const root = path.resolve(import.meta.dirname, "../..");
const release = fs.readFileSync(path.join(root, ".github/workflows/release.yml"), "utf8");

// Comments may say anything; the checks are about what runs.
const code = (text: string) =>
  text
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n");

/** One job of a workflow: from `  <name>:` to the next job at the same indent. */
function job(text: string, name: string): string {
  const jobs = code(text).split(/\njobs:\n/)[1] ?? "";
  const start = jobs.search(new RegExp(`^  ${name}:\\s*$`, "m"));
  if (start < 0) return "";
  const rest = jobs.slice(start);
  const next = rest.slice(1).search(/^  [A-Za-z0-9_-]+:\s*$/m);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** The job's `needs`, as a list, from `needs: x` or `needs: [x, y]`. */
function needs(block: string): string[] {
  const m = /^ {4}needs:\s*(.+)$/m.exec(block);
  if (!m) return [];
  return m[1]
    .replace(/[[\]]/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The job's `if`, joined onto one line (it may be a `>-` block). */
function condition(block: string): string {
  const lines = block.split("\n");
  const i = lines.findIndex((l) => /^ {4}if:/.test(l));
  if (i < 0) return "";
  const out = [lines[i].replace(/^ {4}if:\s*(>-|\|)?/, "")];
  for (const l of lines.slice(i + 1)) {
    if (!/^ {6,}/.test(l)) break;
    out.push(l.trim());
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

describe("release.yml: supabase job gates web, mcp, desktop", () => {
  const resolve = job(release, "resolve");
  const supabase = job(release, "supabase");

  it("resolve decides whether the release needs it, with db-release.ts plan", () => {
    expect(resolve).toMatch(/^\s+supabase:\s*\$\{\{\s*steps\.[\w-]+\.outputs\.supabase\s*\}\}/m);
    expect(resolve).toMatch(/^\s+base:\s*\$\{\{\s*steps\.[\w-]+\.outputs\.base\s*\}\}/m);
    expect(resolve).toMatch(/bun scripts\/release\/db-release\.ts plan\b/);
  });

  it("runs after resolve, only when needed, in the supabase-production environment", () => {
    expect(supabase).not.toBe("");
    expect(needs(supabase)).toEqual(["resolve"]);
    // A job-level `if`: when it's false the job is skipped before its environment asks anyone.
    expect(condition(supabase)).toContain("needs.resolve.outputs.supabase == 'true'");
    expect(supabase).toMatch(/^ {4}environment:\s*supabase-production\s*$/m);
  });

  it("applies and deploys with db-release.ts from the commit resolve checked", () => {
    expect(supabase).toMatch(/bun scripts\/release\/db-release\.ts apply\b/);
    expect(supabase).toContain("needs.resolve.outputs.sha");
    expect(supabase).toContain("needs.resolve.outputs.base");
    expect(supabase).toMatch(
      /SUPABASE_ACCESS_TOKEN:\s*\$\{\{\s*secrets\.SUPABASE_ACCESS_TOKEN\s*\}\}/,
    );
    expect(supabase).toMatch(/uses:\s*supabase\/setup-cli@[0-9a-f]{40}/);
    expect(supabase).toMatch(/uses:\s*oven-sh\/setup-bun@[0-9a-f]{40}/);
  });

  // The steps of a job, each from its `- name:`/`- uses:` line to the next step.
  const steps = (block: string) => block.split(/\n(?=\s+- (?:name|uses|id):)/);

  it("refuses to apply unless supabase-production requires a reviewer", () => {
    // A job naming a missing environment creates it with no rules: a secret added to that one
    // later would let CI write to prod with no approval.
    const all = steps(supabase);
    const check = all.findIndex((s) => s.includes("environments/supabase-production"));
    const apply = all.findIndex((s) => /db-release\.ts apply\b/.test(s));
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(apply);
    expect(all[check]).toContain("required_reviewers");
  });

  it("gives the Supabase token to the apply step alone", () => {
    const withToken = steps(supabase).filter((s) => s.includes("SUPABASE_ACCESS_TOKEN"));
    expect(withToken).toHaveLength(1);
    expect(withToken[0]).toMatch(/db-release\.ts apply\b/);
  });

  it("plans from production web's build only when it is a commit hash", () => {
    expect(resolve).toContain("app.moduo.app/config.json");
    expect(resolve).toMatch(/\^\[0-9a-f\]\{7,40\}\$/);
  });

  it("is the only job that names supabase-production or the Supabase secrets", () => {
    for (const other of ["resolve", "web", "mcp", "desktop", "notes"]) {
      const block = job(release, other);
      expect(block).not.toContain("supabase-production");
      expect(block).not.toContain("SUPABASE_ACCESS_TOKEN");
      expect(block).not.toContain("SUPABASE_DB_PASSWORD");
    }
  });

  for (const name of ["web", "mcp", "desktop"]) {
    it(`${name} needs it, and runs when it succeeded or was skipped`, () => {
      const block = job(release, name);
      expect(block).not.toBe("");
      expect(needs(block)).toContain("resolve");
      expect(needs(block)).toContain("supabase");
      const cond = condition(block);
      // A skipped `needs` skips the job too unless its `if` has a status function.
      expect(cond).toMatch(/!cancelled\(\)|always\(\)/);
      expect(cond).toContain("needs.resolve.result == 'success'");
      expect(cond).toContain("needs.supabase.result == 'success'");
      expect(cond).toContain("needs.supabase.result == 'skipped'");
      expect(cond).not.toMatch(/needs\.supabase\.result\s*!=/);
    });
  }

  it("desktop still builds only when resolve says so", () => {
    expect(condition(job(release, "desktop"))).toContain("needs.resolve.outputs.desktop == 'true'");
  });
});
