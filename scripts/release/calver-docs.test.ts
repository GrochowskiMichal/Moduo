import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseArea } from "../docs/decisions.ts";

// VER-4 (specs/calver.md AC9): the docs and agent rules describe calendar versions.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

/** Docs that describe how a release is versioned or tagged today. */
const DOCS = [
  "AGENTS.md",
  "docs/agents/rules.md",
  "CONTRIBUTING.md",
  "docs/release.md",
  "docs/release-notes.md",
  ".claude/rules/ci-release.md",
  ".claude/skills/stack/SKILL.md",
  "docs/agents/tooling.md",
  ".changes/README.md",
  ".claude/hooks/guard-git.sh",
  ".github/workflows/_deploy-mcp-proxy.yml",
  ".github/workflows/_deploy-web.yml",
  ".github/workflows/landing-deploy.yml",
  ".github/workflows/moduo-sync.yml",
];

describe("calver docs", () => {
  it.each(DOCS)("%s names no SemVer release tag or minor/patch bump", (f) => {
    const text = read(f);
    expect(text).not.toMatch(/\bvX\.Y\.Z\b|release\/vX|`X\.Y\.Z`|Release X\.Y\.Z|SemVer on 1\.x/);
    expect(text).not.toMatch(/→ minor|→ patch|ship a patch/);
  });

  it("AGENTS.md rule 8 and docs/agents/rules.md rule 8 name the date tag", () => {
    for (const f of ["AGENTS.md", "docs/agents/rules.md"]) {
      const rule8 = read(f)
        .split("\n")
        .find((l) => l.startsWith("8. "));
      expect(rule8).toContain("vYYYY.M.D.N");
    }
  });

  it("docs/release.md explains the scheme and the 1.x redeploy gap", () => {
    const text = read("docs/release.md");
    for (const s of ["vYYYY.M.D.N", "YYYY.MMDD.N", "YYYYMMDDNNNN", "Warsaw"])
      expect(text).toContain(s);
    expect(text).toMatch(
      /1\.x[^\n]*(deploy-prod|desktop-release-prod)|(deploy-prod|desktop-release-prod)[^\n]*1\.x/,
    );
  });
});

describe("calver decision", () => {
  const area = (name: string) => parseArea(name, read(`docs/decisions/${name}.md`));

  it("one current desktop-release entry supersedes the 1.x VERSION entry", () => {
    const entries = area("desktop-release").entries;
    // Found by date and title: newer entries go on top of the area.
    const calver = entries.find((e) => e.date === "2026-12-09" && /calendar/i.test(e.title))!;
    expect(calver.status).toBe("current");
    const old = entries.find(
      (e) => e.date === "2026-10-17" && e.title.includes("starting at 1.1.0"),
    )!;
    expect(old.status).toBe("superseded");
    expect(old.by.length).toBeGreaterThan(0);
  });

  it("the Release v2 SemVer half and the SF-5 About lines are partly superseded", () => {
    const v2 = area("workflow").entries.find(
      (e) => e.date === "2026-10-19" && e.title.startsWith("Release v2"),
    )!;
    expect(v2.status).toBe("current");
    expect(v2.by.length).toBeGreaterThan(0);
    const sf5 = area("desktop-release").entries.find((e) => e.title.startsWith("SF-5"))!;
    expect(sf5.status).toBe("current");
    expect(sf5.by.length).toBeGreaterThan(0);
  });
});
