// Contract tests for SF-5 (specs/ship-fast.md, AC7, AC10, AC12): the desktop app checks for a new
// UI bundle 8 s after launch and every 60 minutes, and applies a downloaded one on Reload or when
// the window is hidden, never while a reload hold is set. (At launch, the shell applies a pending
// bundle itself before the first document loads: apps/desktop/src-tauri/src/bundle/startup.rs.)

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";

import { activeBundleHolds, resetBundleHoldsForTests, setBundleHold } from "./bundle-holds";
import {
  BUNDLE_CHECK_DELAY_MS,
  BUNDLE_CHECK_INTERVAL_MS,
  type BundleCheckResult,
  startBundleUpdater,
} from "./use-bundle-updater";

type Call = { cmd: string; args?: unknown };

function fakeDocument() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (type: string, fn: () => void) => {
      if (type === "visibilitychange") listeners.add(fn);
    },
    removeEventListener: (type: string, fn: () => void) => {
      if (type === "visibilitychange") listeners.delete(fn);
    },
    hide() {
      this.visibilityState = "hidden";
      for (const fn of listeners) fn();
    },
    show() {
      this.visibilityState = "visible";
      for (const fn of listeners) fn();
    },
  };
}

function harness(answers: BundleCheckResult[]) {
  const calls: Call[] = [];
  const ready: { build: number; version: string; reload: () => void }[] = [];
  let native = 0;
  const document = fakeDocument();
  const queue = [...answers];
  const stop = startBundleUpdater({
    invoke: async (cmd: string, args?: unknown) => {
      calls.push({ cmd, args });
      if (cmd === "bundle_check") return queue.shift() ?? { status: "none" };
      if (cmd === "bundle_apply") return { applied: true };
      return null;
    },
    onReady: (bundle, reload) => ready.push({ ...bundle, reload }),
    onNativeUpdateRequired: () => {
      native += 1;
    },
    document,
  });
  const cmds = () => calls.map((c) => c.cmd);
  return { calls, cmds, ready, document, stop, native: () => native };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  rs.useFakeTimers();
  resetBundleHoldsForTests();
});
afterEach(() => {
  rs.useRealTimers();
  resetBundleHoldsForTests();
});

describe("checking", () => {
  it("checks 8 seconds after launch, then every 60 minutes", async () => {
    expect(BUNDLE_CHECK_DELAY_MS).toBe(8_000);
    expect(BUNDLE_CHECK_INTERVAL_MS).toBe(60 * 60_000);
    const h = harness([]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS - 1);
    expect(h.cmds()).toEqual([]);
    await rs.advanceTimersByTimeAsync(1);
    expect(h.cmds()).toEqual(["bundle_check"]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_INTERVAL_MS);
    expect(h.cmds()).toEqual(["bundle_check", "bundle_check"]);
    h.stop();
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_INTERVAL_MS * 3);
    expect(h.cmds()).toEqual(["bundle_check", "bundle_check"]);
  });

  it("stays quiet on errors and keeps checking", async () => {
    const h = harness([{ status: "error", message: "offline" }, { status: "none" }]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS + BUNDLE_CHECK_INTERVAL_MS);
    expect(h.cmds()).toEqual(["bundle_check", "bundle_check"]);
    expect(h.ready).toEqual([]);
  });

  it("asks the native updater when the bundle needs a newer app", async () => {
    const h = harness([{ status: "native_update_required", minNativeApi: 3 }]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS);
    expect(h.native()).toBe(1);
    expect(h.ready).toEqual([]);
  });
});

describe("applying", () => {
  it("offers a ready bundle once, and Reload applies it", async () => {
    const h = harness([
      { status: "ready", build: 200, version: "1.4.0" },
      { status: "ready", build: 200, version: "1.4.0" },
    ]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS + BUNDLE_CHECK_INTERVAL_MS);
    expect(h.ready.map((r) => [r.build, r.version])).toEqual([[200, "1.4.0"]]);
    expect(h.cmds()).not.toContain("bundle_apply");
    h.ready[0]!.reload();
    await flush();
    expect(h.cmds().filter((c) => c === "bundle_apply")).toHaveLength(1);
  });

  it("applies when the window is hidden", async () => {
    const h = harness([{ status: "ready", build: 200, version: "1.4.0" }]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS);
    h.document.hide();
    await flush();
    expect(h.cmds()).toContain("bundle_apply");
  });

  it("does nothing when hidden with nothing pending", async () => {
    const h = harness([{ status: "none" }]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS);
    h.document.hide();
    await flush();
    expect(h.cmds()).not.toContain("bundle_apply");
  });

  it("goes back to the built-in UI at the next moment when the running build is revoked, without a toast", async () => {
    const h = harness([{ status: "clear" }]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS);
    expect(h.ready).toEqual([]);
    h.document.hide();
    await flush();
    expect(h.cmds()).toContain("bundle_apply");
  });
});

describe("holds", () => {
  it("never applies while a hold is set, and a requested reload applies once the last hold clears", async () => {
    const h = harness([{ status: "ready", build: 200, version: "1.4.0" }]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS);
    setBundleHold("compose", true);
    setBundleHold("oauth", true);
    expect(activeBundleHolds().sort()).toEqual(["compose", "oauth"]);

    h.ready[0]!.reload();
    h.document.hide();
    await flush();
    expect(h.cmds()).not.toContain("bundle_apply");

    setBundleHold("compose", false);
    await flush();
    expect(h.cmds()).not.toContain("bundle_apply");

    setBundleHold("oauth", false);
    await flush();
    expect(h.cmds().filter((c) => c === "bundle_apply")).toHaveLength(1);
  });

  it("a hidden window that came back before the hold cleared waits for Reload or the next hide", async () => {
    const h = harness([{ status: "ready", build: 200, version: "1.4.0" }]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS);
    setBundleHold("chat-draft", true);
    h.document.hide();
    h.document.show();
    setBundleHold("chat-draft", false);
    await flush();
    expect(h.cmds()).not.toContain("bundle_apply");
    h.document.hide();
    await flush();
    expect(h.cmds()).toContain("bundle_apply");
  });

  it("holds are a set: setting one twice and clearing it once clears it", () => {
    setBundleHold("native-update", true);
    setBundleHold("native-update", true);
    setBundleHold("native-update", false);
    expect(activeBundleHolds()).toEqual([]);
  });
});

// SF-5 review follow-ups (validator, 2026-11-30).
describe("review follow-ups", () => {
  it("two holders of one reason: one finishing never clears the other's hold", async () => {
    const { acquireBundleHold } = await import("./bundle-holds");
    const a = acquireBundleHold("chat-draft");
    const b = acquireBundleHold("chat-draft");
    a();
    a();
    expect(activeBundleHolds()).toEqual(["chat-draft"]);
    b();
    expect(activeBundleHolds()).toEqual([]);
  });

  it("a revoked build is left at once when nothing holds", async () => {
    const h = harness([{ status: "clear" }]);
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS);
    await flush();
    expect(h.cmds()).toContain("bundle_apply");
  });

  it("a Reload the shell refused stays pending for the next moment", async () => {
    const calls: string[] = [];
    const ready: (() => void)[] = [];
    const doc = fakeDocument();
    let applied = false;
    startBundleUpdater({
      invoke: async (cmd: string) => {
        calls.push(cmd);
        if (cmd === "bundle_check") return { status: "ready", build: 200, version: "1.4.0" };
        if (cmd === "bundle_apply") return { applied };
        return null;
      },
      onReady: (_bundle, reload) => ready.push(reload),
      onNativeUpdateRequired: () => {},
      document: doc,
    });
    await rs.advanceTimersByTimeAsync(BUNDLE_CHECK_DELAY_MS);
    ready[0]!();
    await flush();
    applied = true;
    doc.hide();
    await flush();
    expect(calls.filter((c) => c === "bundle_apply")).toHaveLength(2);
  });
});
