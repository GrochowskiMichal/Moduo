import { describe, expect, it } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// check-tag.sh's release-PR path: a merge whose tree is the PR head's (and whose first parent the
// head contains) counts the PR head's `checks` run; anything else waits for a push run as before.
const SCRIPT = resolve(import.meta.dir, "check-tag.sh");

function sh(cwd: string, cmd: string[]) {
  const r = Bun.spawnSync(cmd, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  });
  if (r.exitCode !== 0)
    throw new Error(`${cmd.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString().trim();
}

type Opts = {
  moveDevelop?: boolean;
  tag?: string;
  version?: string;
  listed?: string;
};

/**
 * A repo where develop gets a release merge (VERSION = `version`, releases.json listing `listed`)
 * tagged `tag`; `moveDevelop` lands another commit first. Calendar versions by default (VER-2).
 */
function fixture(opts: Opts | boolean = {}) {
  const o = typeof opts === "boolean" ? { moveDevelop: opts } : opts;
  const tag = o.tag ?? "v2026.12.9.0";
  const version = o.version ?? "2026.1209.0";
  const listed = o.listed ?? version;
  const moveDevelop = o.moveDevelop ?? false;
  const dir = mkdtempSync(join(tmpdir(), "check-tag-"));
  const g = (...a: string[]) => sh(dir, ["git", ...a]);
  g("init", "-q", "-b", "develop");
  writeFileSync(join(dir, "VERSION"), "1.9.0\n");
  g("add", ".");
  g("commit", "-qm", "base");
  g("switch", "-qc", `release/${tag}`);
  writeFileSync(join(dir, "VERSION"), `${version}\n`);
  sh(dir, ["mkdir", "-p", "release-notes"]);
  writeFileSync(
    join(dir, "release-notes/releases.json"),
    JSON.stringify({ releases: [{ version: listed }] }),
  );
  g("add", ".");
  g("commit", "-qm", `Release ${version}`);
  const head = g("rev-parse", "HEAD");
  g("switch", "-q", "develop");
  if (moveDevelop) {
    writeFileSync(join(dir, "other.txt"), "x");
    g("add", ".");
    g("commit", "-qm", "other");
  }
  g("merge", "-q", "--no-ff", "-m", "Merge release", `release/${tag}`);
  g("tag", tag);
  g("update-ref", "refs/remotes/origin/develop", "develop");
  // A stub gh: a green PR run for the release head only, never a push run.
  const bin = join(dir, ".bin");
  sh(dir, ["mkdir", "-p", bin]);
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash
case "$*" in
  *"--commit ${head}"*"--event pull_request"*) echo '[{"conclusion":"success","headBranch":"release/${tag}","url":"https://ci/pr"}]' ;;
  *) echo '[]' ;;
esac
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  return { dir, bin, tag };
}

function check(f: { dir: string; bin: string; tag: string }) {
  const output = join(f.dir, ".github-output");
  writeFileSync(output, "");
  const r = Bun.spawnSync(["bash", SCRIPT, f.tag], {
    cwd: f.dir,
    env: {
      ...process.env,
      PATH: `${f.bin}:${process.env.PATH}`,
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: "",
    },
  });
  return {
    code: r.exitCode,
    out: r.stdout.toString() + r.stderr.toString(),
    output: readFileSync(output, "utf8"),
  };
}

describe("check-tag.sh: the release PR's checks", () => {
  it("counts them when the merge changed nothing", () => {
    const r = check(fixture(false));
    expect(r.code).toBe(0);
    expect(r.out).toContain(
      "checks passed on the release PR's head with the same tree (https://ci/pr)",
    );
  });

  it("doesn't when develop moved under the PR (another tree ships)", () => {
    const r = check(fixture(true));
    expect(r.code).toBe(1);
    expect(r.out).toContain("checks has not run on a push of");
  });
});
// VER-2 AC3 (specs/calver.md): a release tag is vYYYY.M.D.N; it ships the app version it converts to
// (v2026.12.9.0 → 2026.1209.0), which VERSION and releases.json must carry.
describe("check-tag.sh: calver tag", () => {
  it("accepts vYYYY.M.D.N whose converted version is VERSION and has a releases.json entry", () => {
    const r = check(fixture({ tag: "v2026.12.9.0", version: "2026.1209.0" }));
    expect(r.code).toBe(0);
    expect(r.out).toContain("VERSION 2026.1209.0");
    expect(r.output).toContain("version=2026.1209.0\n");
  });

  it("converts January without the zero (v2027.1.5.2 → 2027.105.2)", () => {
    const r = check(fixture({ tag: "v2027.1.5.2", version: "2027.105.2" }));
    expect(r.code).toBe(0);
    expect(r.output).toContain("version=2027.105.2\n");
  });

  it("refuses a three-part tag, even one whose VERSION matches", () => {
    const r = check(fixture({ tag: "v1.10.0", version: "1.10.0" }));
    expect(r.code).toBe(1);
    expect(r.out).toContain("not a release tag");
  });

  it("refuses a tag whose converted version isn't VERSION", () => {
    const r = check(fixture({ tag: "v2026.12.9.1", version: "2026.1209.0" }));
    expect(r.code).toBe(1);
    expect(r.out).toContain("VERSION at");
  });

  it("refuses a tag whose version has no releases.json entry", () => {
    const r = check(
      fixture({ tag: "v2026.12.9.0", version: "2026.1209.0", listed: "1.9.0" }),
    );
    expect(r.code).toBe(1);
    expect(r.out).toContain("has no 2026.1209.0 entry");
  });

  it("refuses a four-part tag that isn't a date", () => {
    const r = check(fixture({ tag: "v2026.13.9.0", version: "2026.1309.0" }));
    expect(r.code).toBe(1);
    expect(r.out).toContain("not a release tag");
  });
});
