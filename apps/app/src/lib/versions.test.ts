// VER-3 (AC8, specs/calver.md): the app's version order and build number across the switch from
// 1.x SemVer to calendar versions (YEAR.MMDD.REVISION).

import { describe, expect, it } from "@rstest/core";

import { buildNumber, compareVersions, newerVersion } from "./versions";

describe("calver order", () => {
  it("sorts 1.x below calendar versions, revisions in order and January after December", () => {
    const shuffled = [
      "2027.105.0",
      "1.9.3",
      "2026.1209.1",
      "2026.1231.3",
      "1.10.0",
      "2026.1209.0",
      "2027.101.0",
      "2026.1209.0-rc.5",
      "2026.105.0",
    ];
    expect([...shuffled].sort(compareVersions)).toEqual([
      "1.9.3",
      "1.10.0",
      "2026.105.0",
      "2026.1209.0-rc.5",
      "2026.1209.0",
      "2026.1209.1",
      "2026.1231.3",
      "2027.101.0",
      "2027.105.0",
    ]);
  });

  it("an installed 1.x version sees a calendar version as newer", () => {
    expect(compareVersions("2026.1209.0", "1.9.3")).toBeGreaterThan(0);
    expect(newerVersion("1.9.3", "2026.1209.0")).toBe("2026.1209.0");
    expect(newerVersion("2027.101.0", "2026.1231.3")).toBe("2027.101.0");
  });
});

describe("buildNumber", () => {
  it("is YYYYMMDD and a four-digit revision for a calendar version", () => {
    expect(buildNumber("2026.1209.0")).toBe("202612090000");
    expect(buildNumber("2027.105.12")).toBe("202701050012");
  });

  it("is null for a staging (-rc) version, a 1.x version or anything else", () => {
    expect(buildNumber("2026.1209.0-rc.12")).toBeNull();
    expect(buildNumber("2026.1209.0-rc")).toBeNull();
    expect(buildNumber("1.9.3")).toBeNull();
    expect(buildNumber("0.0.0")).toBeNull();
    expect(buildNumber("2026.1332.0")).toBeNull();
    expect(buildNumber("")).toBeNull();
  });
});
