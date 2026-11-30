// Contract tests for SF-6 (specs/ship-fast.md, AC14): with OTA UI bundles (SF-3 to SF-5), a
// release builds the native desktop app only when the shell changed, not for UI-only changes.

import { describe, expect, it } from "bun:test";

import { decideDesktop, SHELL_PATHS, WEEKLY_REFRESH_DAYS } from "./desktop-needed";

const base = {
  live: "1.4.0",
  liveTagExists: true,
  changedShellFiles: [] as string[],
  liveNativeApi: 3 as number | null,
  nativeApi: 3,
  liveTagAgeDays: 2 as number | null,
};

describe("decideDesktop", () => {
  it("skips the native build for a UI-only release", () => {
    const d = decideDesktop(base);
    expect(d.desktop).toBe(false);
    expect(d.reason).toMatch(/UI/);
  });

  it("builds when a shell file changed", () => {
    expect(
      decideDesktop({ ...base, changedShellFiles: ["apps/desktop/src-tauri/src/lib.rs"] }).desktop,
    ).toBe(true);
  });

  it("builds when NATIVE_API differs from the live shell's, or the live shell predates it", () => {
    expect(decideDesktop({ ...base, nativeApi: 4 }).desktop).toBe(true);
    expect(decideDesktop({ ...base, liveNativeApi: null }).desktop).toBe(true);
  });

  it("builds when nothing says what production runs, or its tag is missing", () => {
    expect(decideDesktop({ ...base, live: null }).desktop).toBe(true);
    expect(decideDesktop({ ...base, liveTagExists: false }).desktop).toBe(true);
  });

  it("refreshes the downloadable app weekly, so a new install starts from a recent UI", () => {
    expect(WEEKLY_REFRESH_DAYS).toBe(7);
    expect(decideDesktop({ ...base, liveTagAgeDays: 6.9 }).desktop).toBe(false);
    expect(decideDesktop({ ...base, liveTagAgeDays: 7 }).desktop).toBe(true);
    expect(decideDesktop({ ...base, liveTagAgeDays: null }).desktop).toBe(true);
  });

  it("every answer says why", () => {
    for (const input of [base, { ...base, live: null }, { ...base, changedShellFiles: ["x"] }]) {
      expect(decideDesktop(input).reason.length).toBeGreaterThan(10);
    }
  });
});

describe("SHELL_PATHS", () => {
  it("is the shell, its build inputs and its toolchain, not the UI", () => {
    expect(SHELL_PATHS).toContain("apps/desktop");
    for (const ui of ["apps/app", "packages", "assets"]) expect(SHELL_PATHS).not.toContain(ui);
  });
});
