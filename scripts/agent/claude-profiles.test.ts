import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { linkState, mergeSettings, missingPlugins, plannedLinks } from "./claude-profiles";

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
