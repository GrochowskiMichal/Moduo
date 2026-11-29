import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  isInside,
  linkState,
  mergeSettings,
  missingPlugins,
  plannedLinks,
  profileDirs,
  type Run,
  syncProfile,
} from "./claude-profiles";

describe("mergeSettings", () => {
  it("lays the profile's overrides over the base, merging nested objects", () => {
    const base = { model: "opus", env: { A: "1", B: "2" }, enabledPlugins: { x: true } };
    expect(mergeSettings(base, { model: "sonnet", env: { B: "3" } })).toEqual({
      model: "sonnet",
      env: { A: "1", B: "3" },
      enabledPlugins: { x: true },
    });
  });

  it("replaces arrays rather than concatenating them", () => {
    expect(mergeSettings({ list: [1, 2] }, { list: [3] })).toEqual({ list: [3] });
  });

  it("leaves the base untouched", () => {
    const base = { env: { A: "1" } };
    mergeSettings(base, { env: { A: "2" } });
    expect(base).toEqual({ env: { A: "1" } });
  });
});

describe("plannedLinks / linkState", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "claude-profiles-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const base = path.join(root, "base");
  const profile = path.join(root, "profile");
  mkdirSync(path.join(base, "skills", "rex"), { recursive: true });
  mkdirSync(path.join(base, "skills", "synced"), { recursive: true });
  mkdirSync(path.join(profile, "skills"), { recursive: true });

  it("links each personal skill but keeps the seat's synced skills per profile", () => {
    expect(plannedLinks(base, profile)).toEqual([
      { at: path.join(profile, "skills", "rex"), to: path.join(base, "skills", "rex") },
    ]);
  });

  it("tells a missing link, the right link and a stray copy apart", () => {
    const [link] = plannedLinks(base, profile);
    if (!link) throw new Error("no link planned");
    expect(linkState(link)).toBe("missing");
    symlinkSync(link.to, link.at);
    expect(linkState(link)).toBe("ok");
    const stray = { at: path.join(profile, "skills", "copy"), to: link.to };
    writeFileSync(stray.at, "x");
    expect(linkState(stray)).toBe("other");
  });
});

describe("missingPlugins", () => {
  it("lists enabled plugins the profile hasn't installed", () => {
    const settings = { enabledPlugins: { "a@m": true, "b@m": true, "c@m": false } };
    expect(missingPlugins(settings, { plugins: { "a@m": [] } })).toEqual(["b@m"]);
  });

  it("treats no enabledPlugins as nothing to install", () => {
    expect(missingPlugins({}, {})).toEqual([]);
  });
});

describe("syncProfile on a fixture home", () => {
  const roots: string[] = [];
  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });
  function fixture() {
    const root = mkdtempSync(path.join(os.tmpdir(), "claude-profiles-sync-"));
    roots.push(root);
    const base = path.join(root, ".claude");
    mkdirSync(path.join(base, "skills", "rex"), { recursive: true });
    writeFileSync(path.join(base, "skills", "rex", "SKILL.md"), "rex");
    writeFileSync(path.join(base, "settings.json"), JSON.stringify({ model: "opus" }));
    const run: Run = {
      base,
      baseSettings: { model: "opus" },
      fix: true,
      stamp: "20261129000000",
    };
    return { root, base, run };
  }

  it("copies the settings, links the skill and backs the old files up outside skills/", () => {
    const { root, base, run } = fixture();
    const profile = path.join(root, ".claude-account2");
    mkdirSync(path.join(profile, "skills", "rex"), { recursive: true });
    writeFileSync(path.join(profile, "settings.json"), JSON.stringify({ model: "fable" }));
    expect(syncProfile(run, profile)).toBe(0);
    expect(JSON.parse(readFileSync(path.join(profile, "settings.json"), "utf8"))).toEqual({
      model: "opus",
    });
    expect(readlinkSync(path.join(profile, "skills", "rex"))).toBe(
      path.join(base, "skills", "rex"),
    );
    const backups = path.join(profile, ".pre-share", run.stamp);
    expect(existsSync(path.join(backups, "settings.json"))).toBe(true);
    expect(existsSync(path.join(backups, "skills", "rex"))).toBe(true);
    expect(readdirSync(path.join(profile, "skills"))).toEqual(["rex"]);
    expect(syncProfile({ ...run, fix: false }, profile)).toBe(0);
  });

  it("never moves anything in the base when a profile folder links into it", () => {
    const { root, base, run } = fixture();
    const profile = path.join(root, ".claude-account3");
    mkdirSync(profile);
    symlinkSync(path.join(base, "skills"), path.join(profile, "skills"));
    symlinkSync(path.join(base, "settings.json"), path.join(profile, "settings.json"));
    syncProfile({ ...run, baseSettings: { model: "sonnet" } }, profile);
    expect(readdirSync(path.join(base, "skills"))).toEqual(["rex"]);
    expect(lstatSync(path.join(base, "skills", "rex")).isDirectory()).toBe(true);
    expect(readFileSync(path.join(base, "settings.json"), "utf8")).toBe(
      JSON.stringify({ model: "opus" }),
    );
  });

  it("never treats the base, or a link to it, as a profile", () => {
    const { root, base } = fixture();
    const alias = path.join(root, ".claude-account9");
    symlinkSync(base, alias);
    expect(profileDirs([base, alias, path.join(base, "skills")], base, root)).toEqual([]);
  });

  it("isInside follows symlinks", () => {
    const { root, base } = fixture();
    const link = path.join(root, "link");
    symlinkSync(path.join(base, "skills"), link);
    expect(isInside(path.join(link, "rex"), base)).toBe(true);
    expect(isInside(root, base)).toBe(false);
  });
});
