import { describe, expect, it } from "@rstest/core";

import {
  ABOUT_LINKS,
  ABOUT_RUNTIME_LINE,
  ABOUT_STORAGE_LINE,
  ABOUT_TAGLINE,
  aboutVersionLines,
  APP_VERSION,
  desktopDownloads,
  minBuildCurrentVersion,
  resolveAppEnvironment,
  resolveDesktopChannel,
  versionLabel,
} from "./about";

// Every human-facing string About renders, gathered so the copy assertions
// below can't miss one.
const ALL_COPY = [
  ABOUT_TAGLINE,
  ABOUT_STORAGE_LINE,
  ABOUT_RUNTIME_LINE,
  versionLabel(),
  ...ABOUT_LINKS.flatMap((l) => [l.label, l.href]),
].join(" ");

describe("About copy is cloud-first (AC12)", () => {
  it("contains no local-first / on-device wording", () => {
    const lower = ALL_COPY.toLowerCase();
    expect(lower).not.toContain("local-first");
    expect(lower).not.toContain("redb");
    expect(lower).not.toContain("on your machine");
    expect(lower).not.toContain("local vault");
  });

  it("states cloud sync as the storage truth", () => {
    expect(ABOUT_STORAGE_LINE.toLowerCase()).toContain("cloud");
    expect(ABOUT_STORAGE_LINE.toLowerCase()).toContain("supabase");
  });
});

describe("About shows version + build (AC12)", () => {
  it("version label carries the app version and a build id", () => {
    expect(APP_VERSION).toBeTruthy();
    const label = versionLabel();
    expect(label).toContain(APP_VERSION);
    expect(label).toContain("build");
  });
});

describe("About links (AC12)", () => {
  it("includes the full changelog on moduo.app (REL-4, AC9)", () => {
    const changelog = ABOUT_LINKS.find((l) => l.kind === "changelog");
    expect(changelog).toBeDefined();
    expect(changelog?.label).toBe("Full changelog");
    expect(changelog?.href).toBe("https://moduo.app/changelog");
  });

  it("includes Privacy, Terms, and Support links", () => {
    const labels = ABOUT_LINKS.map((l) => l.label.toLowerCase());
    expect(labels).toContain("privacy");
    expect(labels).toContain("terms");
    expect(labels).toContain("support");
  });

  it("every link is an absolute https URL", () => {
    for (const link of ABOUT_LINKS) {
      expect(link.href).toMatch(/^https:\/\//);
    }
  });
});

describe("Desktop downloads", () => {
  it("staging points at the staging channel's current version", () => {
    expect(desktopDownloads("staging").map((d) => d.href)).toEqual([
      "https://updates.moduo.app/download/desktop/staging/latest/Moduo_universal.dmg",
      "https://updates.moduo.app/download/desktop/staging/latest/Moduo_x64-setup.exe",
    ]);
  });

  it("production points at the production channel's current version", () => {
    expect(desktopDownloads("production").map((d) => d.href)).toEqual([
      "https://updates.moduo.app/download/desktop/production/latest/Moduo_universal.dmg",
      "https://updates.moduo.app/download/desktop/production/latest/Moduo_x64-setup.exe",
    ]);
  });

  it("resolves the channel from env, then from the prod web host", () => {
    expect(resolveDesktopChannel({ channel: "production" }, undefined)).toBe("production");
    expect(resolveDesktopChannel({ stagingPortal: "true" }, "app.moduo.app")).toBe("staging");
    expect(resolveDesktopChannel({}, "app.moduo.app")).toBe("production");
    expect(resolveDesktopChannel({}, "app.staging.moduo.app")).toBeNull();
    expect(resolveDesktopChannel({}, "127.0.0.1")).toBeNull();
  });
});

describe("resolveAppEnvironment (analytics' and feature flags' `environment`)", () => {
  it("is the channel when there is one, else development on this machine, else preview", () => {
    expect(resolveAppEnvironment("production", "localhost")).toBe("production");
    expect(resolveAppEnvironment("staging", "app.staging.moduo.app")).toBe("staging");
    expect(resolveAppEnvironment(null, "localhost")).toBe("development");
    expect(resolveAppEnvironment(null, "127.0.0.1")).toBe("development");
    expect(resolveAppEnvironment(null, "app.localhost")).toBe("development");
    expect(resolveAppEnvironment(null, "moduo-git-x.vercel.app")).toBe("preview");
    expect(resolveAppEnvironment(null, "")).toBe("preview");
  });
});

// VER-3 (AC8, specs/calver.md): desktop shows the shell's Version and its Build number; a UI line
// only when an OTA bundle runs another UI version. Web shows one Version line.
describe("version lines", () => {
  it("desktop: Version and Build from the shell, no UI line when the UI matches", () => {
    expect(
      aboutVersionLines({
        desktop: true,
        shell: "2026.1209.0",
        ui: "2026.1209.0",
        build: "abc1234",
      }),
    ).toEqual([
      { label: "Version", value: "2026.1209.0" },
      { label: "Build", value: "202612090000" },
    ]);
  });

  it("desktop: a UI line with its build when the UI differs from the shell", () => {
    expect(
      aboutVersionLines({
        desktop: true,
        shell: "2026.1209.0",
        ui: "2027.105.1",
        build: "abc1234",
      }),
    ).toEqual([
      { label: "Version", value: "2026.1209.0" },
      { label: "Build", value: "202612090000" },
      { label: "UI", value: "2027.105.1 · build abc1234" },
    ]);
  });

  it("desktop: no Build line for a staging (-rc) or a 1.x shell", () => {
    expect(
      aboutVersionLines({
        desktop: true,
        shell: "2026.1209.0-rc.12",
        ui: "2026.1209.0-rc.12",
        build: "abc1234",
      }),
    ).toEqual([{ label: "Version", value: "2026.1209.0-rc.12" }]);
    expect(
      aboutVersionLines({ desktop: true, shell: "1.9.3", ui: "2026.1209.0", build: "abc1234" }),
    ).toEqual([
      { label: "Version", value: "1.9.3" },
      { label: "UI", value: "2026.1209.0 · build abc1234" },
    ]);
  });

  it("desktop before the shell version is known, and web: one Version line", () => {
    expect(
      aboutVersionLines({ desktop: true, shell: null, ui: "2026.1209.0", build: "abc1234" }),
    ).toEqual([{ label: "Version", value: "2026.1209.0 · build abc1234" }]);
    expect(
      aboutVersionLines({ desktop: false, shell: "1.9.3", ui: "2026.1209.0", build: "abc1234" }),
    ).toEqual([{ label: "Version", value: "2026.1209.0 · build abc1234" }]);
  });

  it("min_build compares the UI's version, not the shell's", () => {
    expect(minBuildCurrentVersion()).toBe(APP_VERSION);
  });
});
