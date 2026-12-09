// Contract tests for SF-6 (specs/ship-fast.md, AC14): with OTA UI bundles (SF-3 to SF-5), a
// release builds the native desktop app only when the shell changed, not for UI-only changes.

import { describe, expect, it } from "bun:test";

import {
  decideDesktop,
  SHELL_PATHS,
  WEEKLY_REFRESH_DAYS,
} from "./desktop-needed";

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
      decideDesktop({
        ...base,
        changedShellFiles: ["apps/desktop/src-tauri/src/lib.rs"],
      }).desktop,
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
    for (const input of [
      base,
      { ...base, live: null },
      { ...base, changedShellFiles: ["x"] },
    ]) {
      expect(decideDesktop(input).reason.length).toBeGreaterThan(10);
    }
  });
});

describe("SHELL_PATHS", () => {
  it("is the shell, its build inputs and its toolchain, not the UI", () => {
    expect(SHELL_PATHS).toContain("apps/desktop");
    for (const ui of ["apps/app", "packages", "assets"])
      expect(SHELL_PATHS).not.toContain(ui);
  });
});

// SF-6 review: the facts from a real repository, not only the pure rules.
describe("gatherFacts on a real repository", () => {
  const { mkdtempSync, mkdirSync, writeFileSync } =
    require("node:fs") as typeof import("node:fs");
  const { tmpdir } = require("node:os") as typeof import("node:os");
  const path = require("node:path") as typeof import("node:path");

  function repo() {
    const dir = mkdtempSync(path.join(tmpdir(), "desktop-needed-"));
    const git = (...args: string[]) => {
      const r = Bun.spawnSync(["git", ...args], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      if (r.exitCode !== 0) throw new Error(r.stderr.toString());
      return r.stdout.toString().trim();
    };
    const write = (file: string, text: string) => {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    };
    git("init", "-q");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    write(
      "apps/desktop/src-tauri/src/native_api.rs",
      "pub const NATIVE_API: u32 = 3;\n",
    );
    write("apps/app/src/a.ts", "1");
    git("add", ".");
    git("commit", "-qm", "base");
    git("tag", "v1.0.0");
    return { dir, git, write };
  }

  it("a change under apps/app alone is UI-only: no native build", async () => {
    const { gatherFacts } = await import("./desktop-needed");
    const r = repo();
    r.write("apps/app/src/a.ts", "2");
    r.git("commit", "-qam", "ui");
    const facts = gatherFacts(r.git("rev-parse", "HEAD"), "1.0.0", r.dir);
    expect(facts.changedShellFiles).toEqual([]);
    expect(facts.liveNativeApi).toBe(3);
    expect(decideDesktop(facts).desktop).toBe(false);
  });

  it("a shell change or a missing tag builds; an unknown commit throws", async () => {
    const { gatherFacts } = await import("./desktop-needed");
    const r = repo();
    r.write("apps/desktop/src-tauri/src/lib.rs", "fn main() {}");
    r.git("add", ".");
    r.git("commit", "-qm", "shell");
    const head = r.git("rev-parse", "HEAD");
    expect(gatherFacts(head, "1.0.0", r.dir).changedShellFiles).toEqual([
      "apps/desktop/src-tauri/src/lib.rs",
    ]);
    expect(decideDesktop(gatherFacts(head, "0.9.0", r.dir)).desktop).toBe(true);
    expect(() => gatherFacts("0000000", "1.0.0", r.dir)).toThrow();
  });
});
// VER-2 AC6 (specs/calver.md) · live calver: production desktop reports its app version
// (2026.1209.0); its tag is v2026.12.9.0, and 1.x versions keep their vX.Y.Z tags.
describe("live calver", () => {
  const { mkdtempSync, mkdirSync, writeFileSync } =
    require("node:fs") as typeof import("node:fs");
  const { tmpdir } = require("node:os") as typeof import("node:os");
  const path = require("node:path") as typeof import("node:path");

  function repo(tag: string) {
    const dir = mkdtempSync(path.join(tmpdir(), "desktop-needed-calver-"));
    const git = (...args: string[]) => {
      const r = Bun.spawnSync(["git", ...args], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      if (r.exitCode !== 0) throw new Error(r.stderr.toString());
      return r.stdout.toString().trim();
    };
    const write = (file: string, text: string) => {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    };
    git("init", "-q");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    write(
      "apps/desktop/src-tauri/src/native_api.rs",
      "pub const NATIVE_API: u32 = 3;\n",
    );
    write("apps/app/src/a.ts", "1");
    git("add", ".");
    git("commit", "-qm", "base");
    git("tag", tag);
    return { dir, git, write };
  }

  it("finds the tag of a calendar version and diffs the shell from it", async () => {
    const { gatherFacts } = await import("./desktop-needed");
    const r = repo("v2026.12.9.0");
    r.write("apps/desktop/src-tauri/src/lib.rs", "fn main() {}");
    r.git("add", ".");
    r.git("commit", "-qm", "shell");
    const facts = gatherFacts(r.git("rev-parse", "HEAD"), "2026.1209.0", r.dir);
    expect(facts.liveTagExists).toBe(true);
    expect(facts.liveNativeApi).toBe(3);
    expect(facts.changedShellFiles).toEqual([
      "apps/desktop/src-tauri/src/lib.rs",
    ]);
  });

  it("a UI-only change since a calendar release skips the native build", async () => {
    const { gatherFacts } = await import("./desktop-needed");
    const r = repo("v2027.1.5.2");
    r.write("apps/app/src/a.ts", "2");
    r.git("commit", "-qam", "ui");
    const facts = gatherFacts(r.git("rev-parse", "HEAD"), "2027.105.2", r.dir);
    expect(facts.liveTagExists).toBe(true);
    expect(decideDesktop(facts).desktop).toBe(false);
  });

  it("still finds a 1.x release's tag", async () => {
    const { gatherFacts } = await import("./desktop-needed");
    const r = repo("v1.9.3");
    expect(
      gatherFacts(r.git("rev-parse", "HEAD"), "1.9.3", r.dir).liveTagExists,
    ).toBe(true);
  });

  it("names the release by its tag in the reason", () => {
    const facts = { ...base, live: "2026.1209.0", changedShellFiles: ["x"] };
    expect(decideDesktop(facts).reason).toContain("v2026.12.9.0");
    expect(decideDesktop(facts).reason).not.toContain("v2026.1209.0");
  });
});
