// SF-8 review: the React Compiler memoizes on `flags.on`, so the snapshot's
// `on` must change identity with every change, and `ready` says the store has
// started for a person (the unknown-route redirect waits for it).
import { afterEach, describe, expect, it, rs } from "@rstest/core";

const h = rs.hoisted(() => ({
  runtime: {
    flags: {
      fetch: async () => ({ flags: { "new-thing": true }, at: "2026-11-30T12:00:00.000Z" }),
    },
  },
}));
rs.mock("./runtime", () => ({ getRuntime: () => h.runtime, initRuntime: async () => h.runtime }));

import { type FlagKey, flagsSnapshot, startFlags, stopFlags } from "./flags";

const ctx = {
  userId: "11111111-1111-4111-8111-111111111111",
  workspaceId: null,
  platform: "web" as const,
  environment: "production" as const,
  build: "1.0.0",
};

afterEach(() => {
  stopFlags();
  localStorage.clear();
});

describe("flagsSnapshot", () => {
  it("is not ready until started, then ready, and not ready again once stopped", () => {
    expect(flagsSnapshot().ready).toBe(false);
    startFlags(ctx);
    expect(flagsSnapshot().ready).toBe(true);
    stopFlags();
    expect(flagsSnapshot().ready).toBe(false);
  });

  it("stays the same object between changes, and gets a new `on` with each change", async () => {
    const before = flagsSnapshot();
    expect(flagsSnapshot()).toBe(before);
    startFlags(ctx);
    const started = flagsSnapshot();
    expect(started.on).not.toBe(before.on);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    const fetched = flagsSnapshot();
    expect(fetched.on).not.toBe(started.on);
    expect(fetched.on("new-thing" as FlagKey)).toBe(true);
    expect(flagsSnapshot()).toBe(fetched);
  });
});
