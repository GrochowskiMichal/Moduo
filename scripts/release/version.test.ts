import { describe, expect, it } from "bun:test";

import {
  buildNumber,
  compareVersions,
  desktopVersion,
  readBaseVersion,
  tagForVersion,
  versionForTag,
  warsawDate,
} from "./version.mjs";

describe("release version", () => {
  it("reads a plain MAJOR.MINOR.PATCH from VERSION", () => {
    expect(readBaseVersion()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("numbers staging desktop builds by run and leaves production plain", () => {
    expect(desktopVersion("1.1.0", "staging", "42")).toBe("1.1.0-rc.42");
    expect(desktopVersion("1.1.0", "production", "42")).toBe("1.1.0");
    expect(() => desktopVersion("1.1.0", "staging", "")).toThrow();
    expect(() => desktopVersion("1.1.0", "beta", "1")).toThrow();
  });

  // The updater only installs a higher version. These are the installed apps
  // when the VERSION scheme replaced 1.0.<run number> (2026-10-17).
  it("keeps already installed desktop apps updating", () => {
    const base = readBaseVersion();
    expect(compareVersions(desktopVersion(base, "production", "1"), "1.0.22")).toBeGreaterThan(0);
    expect(compareVersions(desktopVersion(base, "staging", "1"), "1.0.41")).toBeGreaterThan(0);
  });

  it("orders versions the way semver (and the updater) does", () => {
    expect(compareVersions("1.1.0-rc.10", "1.1.0-rc.9")).toBeGreaterThan(0);
    expect(compareVersions("1.1.0", "1.1.0-rc.99")).toBeGreaterThan(0);
    expect(compareVersions("1.1.0-rc", "1.1.0-rc.1")).toBeLessThan(0);
    expect(compareVersions("1.2.0-rc.1", "1.1.9")).toBeGreaterThan(0);
    expect(compareVersions("1.1.0", "1.1.0")).toBe(0);
    expect(compareVersions("1.0.41", "1.0.22")).toBeGreaterThan(0);
    expect(() => compareVersions("1.1", "1.1.0")).toThrow();
  });

  // CalVer (VER-1): tag vYYYY.M.D.N ↔ app version YYYY.MMDD.N ↔ build YYYYMMDDNNNN.
  it("calver conversions", () => {
    expect(versionForTag("v2026.12.9.0")).toBe("2026.1209.0");
    expect(versionForTag("v2027.1.5.12")).toBe("2027.105.12");
    expect(tagForVersion("2026.1209.0")).toBe("v2026.12.9.0");
    expect(tagForVersion("2027.105.12")).toBe("v2027.1.5.12");
    expect(buildNumber("2026.1209.0")).toBe("202612090000");
    expect(buildNumber("2027.105.12")).toBe("202701050012");
    // Legacy SemVer releases keep their tags.
    expect(versionForTag("v1.9.3")).toBe("1.9.3");
    expect(tagForVersion("1.9.3")).toBe("v1.9.3");
    expect(() => buildNumber("1.9.3")).toThrow();
    // Not a date, or not a release tag.
    expect(() => versionForTag("v2026.13.1.0")).toThrow();
    expect(() => versionForTag("v2026.2.30.0")).toThrow();
    expect(() => versionForTag("v2026.12.9")).toThrow();
    expect(() => versionForTag("2026.12.9.0")).toThrow();
    expect(() => versionForTag("v2026.12.9.10000")).toThrow();
    expect(() => tagForVersion("2026.1309.0")).toThrow();
    expect(() => tagForVersion("2026.0109.0")).toThrow();
  });

  it("calver order across the switch", () => {
    expect(compareVersions("2026.1209.0", "1.9.3")).toBeGreaterThan(0);
    expect(compareVersions("2026.1209.1", "2026.1209.0")).toBeGreaterThan(0);
    expect(compareVersions("2027.105.0", "2026.1231.3")).toBeGreaterThan(0);
    expect(compareVersions("2026.1210.0", "2026.1209.0-rc.512")).toBeGreaterThan(0);
    expect(compareVersions("2026.1209.0-rc.512", "2026.1209.0")).toBeLessThan(0);
  });

  it("dates a release in Warsaw, not UTC", () => {
    expect(warsawDate(new Date("2026-12-09T23:30:00Z"))).toBe("2026-12-10");
    expect(warsawDate(new Date("2026-12-09T22:59:00Z"))).toBe("2026-12-09");
    expect(warsawDate(new Date("2026-07-01T22:30:00Z"))).toBe("2026-07-02");
    expect(warsawDate(new Date("2026-07-01T21:59:00Z"))).toBe("2026-07-01");
  });
});
