// The app's feature flags (SF-7, specs/ship-fast.md AC15, AC17, AC19): values
// come from our feature-flags function through getRuntime(), are cached per
// person on this device, are off until a value was fetched, refetch on an
// interval and on focus, and take `?flag=` overrides outside production only.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";

const h = rs.hoisted(() => {
  const state = {
    answers: [] as Array<{ flags: Record<string, boolean>; at: string } | Error>,
    requests: [] as Array<Record<string, unknown>>,
  };
  const runtime = {
    flags: {
      async fetch(input: Record<string, unknown>) {
        state.requests.push(input);
        const next = state.answers.length > 1 ? state.answers.shift() : state.answers[0];
        if (!next) throw new Error("offline");
        if (next instanceof Error) throw next;
        return next;
      },
    },
  };
  return { state, runtime };
});

rs.mock("./runtime", () => ({
  initRuntime: async () => h.runtime,
  getRuntime: () => h.runtime,
}));

import {
  FLAG_REFRESH_MS,
  type FlagContext,
  type FlagKey,
  flagOn,
  flagsVersion,
  startFlags,
  stopFlags,
  subscribeFlags,
} from "./flags";
import { attachConductorUser } from "./sync/conductor/leader";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "33333333-3333-4333-8333-333333333333";
const WORKSPACE = "22222222-2222-4222-8222-222222222222";
const KEY = "new-thing" as FlagKey;

function ctx(over: Partial<FlagContext> = {}): FlagContext {
  return {
    userId: USER,
    workspaceId: WORKSPACE,
    platform: "web",
    environment: "production",
    build: "1.0.0",
    ...over,
  };
}

const answer = (flags: Record<string, boolean>) => ({ flags, at: "2026-11-30T12:00:00.000Z" });

/** Let the fetch's promise chain settle. */
async function settle() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

function setUrl(search: string) {
  window.history.replaceState(null, "", `/tasks${search}`);
}

beforeEach(() => {
  localStorage.clear();
  h.state.answers = [];
  h.state.requests = [];
  setUrl("");
  rs.useFakeTimers({ now: Date.parse("2026-11-30T12:00:00Z") });
  // DP-2 (AC5): polls run only for a signed-in person.
  attachConductorUser(USER);
});

afterEach(() => {
  stopFlags();
  attachConductorUser(null);
  rs.useRealTimers();
});

describe("defaults and the cache (AC15)", () => {
  it("is off before anything was ever fetched, and off when the fetch fails", async () => {
    expect(flagOn(KEY)).toBe(false);
    startFlags(ctx());
    expect(flagOn(KEY)).toBe(false);
    await settle();
    expect(flagOn(KEY)).toBe(false);
  });

  it("turns on once the server says so, and asks with the person's context", async () => {
    h.state.answers = [answer({ "new-thing": true })];
    startFlags(ctx({ platform: "desktop", environment: "staging", build: "1.2.3" }));
    await settle();
    expect(flagOn(KEY)).toBe(true);
    expect(h.state.requests[0]).toEqual({
      workspaceId: WORKSPACE,
      platform: "desktop",
      environment: "staging",
      build: "1.2.3",
    });
  });

  it("keeps the last fetched values for this person on this device while offline", async () => {
    h.state.answers = [answer({ "new-thing": true })];
    startFlags(ctx());
    await settle();
    stopFlags();

    h.state.answers = [new Error("offline")];
    startFlags(ctx());
    // From the cache at once, before the fetch settles, and still after it fails.
    expect(flagOn(KEY)).toBe(true);
    await settle();
    expect(flagOn(KEY)).toBe(true);
  });

  it("never shows one person's values to another, and is all off once signed out", async () => {
    h.state.answers = [answer({ "new-thing": true })];
    startFlags(ctx());
    await settle();
    expect(flagOn(KEY)).toBe(true);

    stopFlags();
    expect(flagOn(KEY)).toBe(false);

    h.state.answers = [new Error("offline")];
    startFlags(ctx({ userId: OTHER }));
    await settle();
    expect(flagOn(KEY)).toBe(false);
    // The first person's cache stays on the device.
    expect(localStorage.getItem(`moduo:flags:${USER}`)).not.toBeNull();
  });

  it("drops an answer that arrives after the person changed", async () => {
    let release: (v: unknown) => void = () => {};
    const slow = new Promise((resolve) => {
      release = resolve;
    });
    const original = h.runtime.flags.fetch;
    h.runtime.flags.fetch = async (input) => {
      await slow;
      return original(input);
    };
    try {
      h.state.answers = [answer({ "new-thing": true })];
      startFlags(ctx());
      startFlags(ctx({ userId: OTHER }));
      release(undefined);
      await settle();
      await settle();
      expect(localStorage.getItem(`moduo:flags:${USER}`)).toBeNull();
    } finally {
      h.runtime.flags.fetch = original;
    }
  });

  it("notifies subscribers and moves the snapshot only when a value changes", async () => {
    const seen: number[] = [];
    const unsubscribe = subscribeFlags(() => seen.push(flagsVersion()));
    h.state.answers = [answer({ "new-thing": true }), answer({ "new-thing": true })];
    startFlags(ctx());
    await settle();
    const after = flagsVersion();
    expect(flagsVersion()).toBe(after);
    rs.advanceTimersByTime(FLAG_REFRESH_MS);
    await settle();
    expect(flagsVersion()).toBe(after);
    expect(seen.length).toBeGreaterThan(0);
    unsubscribe();
  });
});

describe("refetching (AC17)", () => {
  it("refetches on the interval, which with the server's 60 s cache stays within 10 minutes", async () => {
    expect(FLAG_REFRESH_MS + 60_000).toBeLessThanOrEqual(10 * 60_000);
    h.state.answers = [answer({ "new-thing": false }), answer({ "new-thing": true })];
    startFlags(ctx());
    await settle();
    expect(flagOn(KEY)).toBe(false);
    rs.advanceTimersByTime(FLAG_REFRESH_MS);
    await settle();
    expect(h.state.requests).toHaveLength(2);
    expect(flagOn(KEY)).toBe(true);
  });

  it("refetches on focus only once the last fetch is old enough", async () => {
    h.state.answers = [answer({ "new-thing": false })];
    startFlags(ctx());
    await settle();
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(h.state.requests).toHaveLength(1);

    stopFlags();
    h.state.requests = [];
    startFlags(ctx());
    await settle();
    // The window was away (timers frozen) past the refresh age.
    rs.setSystemTime(Date.now() + FLAG_REFRESH_MS + 1);
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(h.state.requests).toHaveLength(2);
  });

  it("refetches with the new workspace when the person switches", async () => {
    h.state.answers = [answer({})];
    startFlags(ctx());
    await settle();
    startFlags(ctx({ workspaceId: "44444444-4444-4444-8444-444444444444" }));
    await settle();
    expect(h.state.requests.map((r) => r.workspaceId)).toEqual([
      WORKSPACE,
      "44444444-4444-4444-8444-444444444444",
    ]);
  });

  it("stops asking once signed out", async () => {
    h.state.answers = [answer({})];
    startFlags(ctx());
    await settle();
    stopFlags();
    rs.advanceTimersByTime(FLAG_REFRESH_MS * 3);
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(h.state.requests).toHaveLength(1);
  });
});

describe("?flag= overrides (AC19)", () => {
  it("forces a flag on, or off, for this browser profile in development and staging", async () => {
    for (const environment of ["development", "staging"] as const) {
      localStorage.clear();
      h.state.answers = [answer({ "new-thing": false })];
      setUrl("?flag=new-thing");
      startFlags(ctx({ environment }));
      await settle();
      expect(flagOn(KEY), environment).toBe(true);
      stopFlags();

      // It stays for this profile after the parameter is gone.
      setUrl("");
      startFlags(ctx({ environment }));
      await settle();
      expect(flagOn(KEY), environment).toBe(true);
      stopFlags();

      h.state.answers = [answer({ "new-thing": true })];
      setUrl("?flag=-new-thing");
      startFlags(ctx({ environment }));
      await settle();
      expect(flagOn(KEY), environment).toBe(false);
      stopFlags();

      setUrl("?flag=reset");
      startFlags(ctx({ environment }));
      await settle();
      expect(flagOn(KEY), environment).toBe(true);
      stopFlags();
    }
  });

  it("is ignored in production, including overrides saved earlier on this device", async () => {
    h.state.answers = [answer({ "new-thing": false })];
    setUrl("?flag=new-thing");
    startFlags(ctx({ environment: "staging" }));
    await settle();
    expect(flagOn(KEY)).toBe(true);
    stopFlags();

    startFlags(ctx({ environment: "production" }));
    await settle();
    expect(flagOn(KEY)).toBe(false);
    stopFlags();

    setUrl("?flag=new-thing");
    startFlags(ctx({ environment: "production" }));
    await settle();
    expect(flagOn(KEY)).toBe(false);
  });

  it("takes several flags in one URL", async () => {
    h.state.answers = [answer({ "new-thing": false, "old-thing": true })];
    setUrl("?flag=new-thing&flag=-old-thing");
    startFlags(ctx({ environment: "development" }));
    await settle();
    expect(flagOn(KEY)).toBe(true);
    expect(flagOn("old-thing" as FlagKey)).toBe(false);
  });
});
