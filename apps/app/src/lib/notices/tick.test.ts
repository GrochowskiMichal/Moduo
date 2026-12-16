// DP-5 (specs/data-plane.md AC9, Assumption 8): the leader tab's one
// client_tick a minute replaces five polls (the client heartbeat, chat_now,
// focus_claims, anw_workspace_enabled and the held count) and feeds each of
// them its part. Which device rings depends on the stamp it carries, so it
// still runs from a hidden leader, asking for the stamp alone.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";

import { createLeader } from "../sync/conductor/leader";
import type { LifecycleEvent } from "../sync/conductor/lifecycle";
import { createTick, TICK_MS, type TickRpc } from "./tick";

type Call = { fn: string; args: Record<string, unknown> };
type Answer = { data: unknown; error: { message: string; code?: string } | null };

const FULL = (ws: unknown) => ({
  seen: { id: "c1", surface: "web", latest: true },
  now: [{ user_id: "ada", focusing: true, ws }],
  claims: [{ user_id: "ada", task_id: "t1" }],
  anw: ws === "W1",
  held: 3,
});

function harness(
  answer: (call: Call) => Answer | Promise<Answer> = (c) => ({
    data: c.args.p_shown ? FULL(c.args.p_workspace_id) : { seen: FULL(null).seen },
    error: null,
  }),
) {
  const calls: Call[] = [];
  let hidden = false;
  let id = "c1";
  const listeners = new Set<(event: LifecycleEvent) => void>();
  const leader = createLeader({
    locks: null,
    channel: () => null,
    hidden: () => hidden,
    onLifecycle: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  });
  leader.start("me");
  const rpc: TickRpc = async (fn, args) => {
    const call = { fn, args };
    calls.push(call);
    return answer(call);
  };
  const tick = createTick({
    rpc,
    poll: (spec, onResult) => leader.poll(spec, onResult),
    hidden: () => hidden,
    surface: () => "web",
    clientId: () => id,
    remint: () => {
      id = "c2";
      return id;
    },
    heldCount: async () => 7,
  });
  return {
    calls,
    tick,
    leader,
    ticks: () => calls.filter((c) => c.fn === "client_tick"),
    setHidden(value: boolean) {
      hidden = value;
      for (const fn of [...listeners]) fn(value ? "hidden" : "visible");
    },
  };
}

/** Five consumers of one workspace's tick, recording what each was fed. */
function feedAll(tick: ReturnType<typeof harness>["tick"], ws: string | null) {
  const got = {
    latest: [] as unknown[],
    now: [] as unknown[],
    claims: [] as unknown[],
    anw: [] as unknown[],
    held: [] as unknown[],
  };
  const stops = [
    tick.subscribe(ws, "latest", (v) => got.latest.push(v)),
    tick.subscribe(ws, "now", (v) => got.now.push(v)),
    tick.subscribe(ws, "claims", (v) => got.claims.push(v)),
    tick.subscribe(ws, "anw", (v) => got.anw.push(v)),
    tick.subscribe(ws, "held", (v) => got.held.push(v)),
  ];
  return { got, stop: () => stops.forEach((s) => s()) };
}

const settle = () => rs.advanceTimersByTimeAsync(0);

beforeEach(() => {
  rs.useFakeTimers();
});

afterEach(() => {
  rs.useRealTimers();
});

describe("client_tick (AC9)", () => {
  it("one request a minute from the leader feeds notices, statuses, focus, ANW and the held count", async () => {
    const h = harness();
    const { got } = feedAll(h.tick, "W1");
    await settle();
    expect(h.calls).toEqual([
      {
        fn: "client_tick",
        args: {
          p_client_id: "c1",
          p_surface: "web",
          p_active: false,
          p_shown: true,
          p_workspace_id: "W1",
        },
      },
    ]);
    expect(got.latest).toEqual([true]);
    expect(got.now).toEqual([FULL("W1").now]);
    expect(got.claims).toEqual([FULL("W1").claims]);
    expect(got.anw).toEqual([true]);
    expect(got.held).toEqual([3]);

    await rs.advanceTimersByTimeAsync(TICK_MS - 1);
    expect(h.calls).toHaveLength(1);
    await rs.advanceTimersByTimeAsync(1);
    expect(h.calls).toHaveLength(2);
    await rs.advanceTimersByTimeAsync(TICK_MS * 3);
    expect(h.calls).toHaveLength(5);
    expect(h.calls.every((c) => c.fn === "client_tick")).toBe(true);
    expect(TICK_MS).toBe(60_000);
  });

  it("reports the tab's attention in the stamp", async () => {
    const h = harness();
    h.tick.setAttention(() => true);
    feedAll(h.tick, "W1");
    await settle();
    expect(h.calls[0]?.args.p_active).toBe(true);
  });

  it("a hidden leader asks only for the stamp, and a return reads everything at once", async () => {
    const h = harness();
    h.setHidden(true);
    const { got } = feedAll(h.tick, "W1");
    await settle();
    expect(h.ticks()).toHaveLength(1);
    expect(h.ticks()[0]?.args).toMatchObject({ p_shown: false });
    expect(got.latest).toEqual([true]);
    expect(got.now).toEqual([]);
    expect(got.anw).toEqual([]);

    // Hidden, it goes on stamping every minute: which device rings depends on it.
    await rs.advanceTimersByTimeAsync(TICK_MS);
    expect(h.ticks()).toHaveLength(2);
    expect(h.ticks()[1]?.args).toMatchObject({ p_shown: false });

    // Back after a few seconds: the stamp-only answer doesn't count as fresh.
    await rs.advanceTimersByTimeAsync(3_000);
    h.setHidden(false);
    await settle();
    expect(h.ticks()).toHaveLength(3);
    expect(h.ticks()[2]?.args).toMatchObject({ p_shown: true, p_workspace_id: "W1" });
    expect(got.now).toEqual([FULL("W1").now]);
    expect(got.anw).toEqual([true]);
    expect(got.held).toEqual([3]);
  });

  it("each open workspace is its own tick, and answers never cross", async () => {
    const h = harness();
    const one: unknown[] = [];
    const two: unknown[] = [];
    h.tick.subscribe("W1", "anw", (v) => one.push(v));
    h.tick.subscribe("W2", "anw", (v) => two.push(v));
    await settle();
    expect(
      h
        .ticks()
        .map((c) => c.args.p_workspace_id)
        .sort(),
    ).toEqual(["W1", "W2"]);
    expect(one).toEqual([true]);
    expect(two).toEqual([false]);
  });

  it("with no workspace open, the tick still stamps and counts what Focus holds", async () => {
    const h = harness((c) => ({ data: { seen: { latest: false }, held: 2 }, error: null }));
    const { got } = feedAll(h.tick, null);
    await settle();
    expect(h.calls[0]?.args).toMatchObject({ p_workspace_id: null, p_shown: true });
    expect(got.latest).toEqual([false]);
    expect(got.held).toEqual([2]);
    expect(got.now).toEqual([]);
  });

  it("another person's client id: mints a new one and asks again", async () => {
    const h = harness((c) =>
      c.args.p_client_id === "c1"
        ? { data: null, error: { message: "Unknown client.", code: "22023" } }
        : { data: FULL(c.args.p_workspace_id), error: null },
    );
    const { got } = feedAll(h.tick, "W1");
    await settle();
    expect(h.ticks().map((c) => c.args.p_client_id)).toEqual(["c1", "c2"]);
    expect(got.anw).toEqual([true]);
  });

  it("a failed tick keeps the last answers", async () => {
    let fail = false;
    const h = harness((c) =>
      fail
        ? { data: null, error: { message: "upstream timeout", code: "57014" } }
        : { data: FULL(c.args.p_workspace_id), error: null },
    );
    const { got } = feedAll(h.tick, "W1");
    await settle();
    fail = true;
    await rs.advanceTimersByTimeAsync(TICK_MS);
    expect(h.ticks()).toHaveLength(2);
    expect(got.anw).toEqual([true]);
    expect(got.held).toEqual([3]);
  });

  it("a server without client_tick: the separate calls, and no more tries of it", async () => {
    const h = harness((c) => {
      if (c.fn === "client_tick")
        return {
          data: null,
          error: { message: "Could not find the function public.client_tick", code: "PGRST202" },
        };
      if (c.fn === "user_op_client_seen") return { data: { latest: true }, error: null };
      if (c.fn === "chat_now") return { data: [{ user_id: "ada" }], error: null };
      if (c.fn === "focus_claims")
        return { data: [{ user_id: "ada", task_id: "t1" }], error: null };
      if (c.fn === "anw_workspace_enabled") return { data: true, error: null };
      return { data: null, error: { message: "unexpected" } };
    });
    const { got } = feedAll(h.tick, "W1");
    await settle();
    expect(h.calls.map((c) => c.fn).sort()).toEqual(
      [
        "anw_workspace_enabled",
        "chat_now",
        "client_tick",
        "focus_claims",
        "user_op_client_seen",
      ].sort(),
    );
    expect(got).toEqual({
      latest: [true],
      now: [[{ user_id: "ada" }]],
      claims: [[{ user_id: "ada", task_id: "t1" }]],
      anw: [true],
      held: [7],
    });
    await rs.advanceTimersByTimeAsync(TICK_MS);
    expect(h.ticks()).toHaveLength(1);
  });

  it("a tick that fails still stamps the client, so it goes on ringing", async () => {
    const h = harness((c) =>
      c.fn === "client_tick"
        ? { data: null, error: { message: "upstream timeout", code: "57014" } }
        : { data: { latest: true }, error: null },
    );
    h.tick.setAttention(() => true);
    const { got } = feedAll(h.tick, "W1");
    await settle();
    expect(h.calls.map((c) => c.fn)).toEqual(["client_tick", "user_op_client_seen"]);
    expect(h.calls[1]?.args).toEqual({ p_client_id: "c1", p_surface: "web", p_active: true });
    expect(got.anw).toEqual([]);
    // The next minute tries the tick again.
    await rs.advanceTimersByTimeAsync(TICK_MS);
    expect(h.ticks()).toHaveLength(2);
  });

  it("shown while a hidden stamp is still out: reads everything once it lands", async () => {
    let land = () => {};
    const h = harness((c) =>
      c.args.p_shown
        ? { data: FULL(c.args.p_workspace_id), error: null }
        : new Promise<Answer>((resolve) => {
            land = () => resolve({ data: { seen: FULL(null).seen }, error: null });
          }),
    );
    h.setHidden(true);
    const { got } = feedAll(h.tick, "W1");
    await settle();
    h.setHidden(false);
    await settle();
    expect(h.ticks()).toHaveLength(1);
    land();
    await settle();
    expect(h.ticks().map((c) => c.args.p_shown)).toEqual([false, true]);
    expect(got.anw).toEqual([true]);
  });

  it("the last consumer gone, the clock stops", async () => {
    const h = harness();
    const { stop } = feedAll(h.tick, "W1");
    await settle();
    stop();
    await rs.advanceTimersByTimeAsync(TICK_MS * 3);
    expect(h.calls).toHaveLength(1);
  });
});

describe("a stamp outside the clock (a return, a notice's ring check)", () => {
  it("is a tick that asks only for the client, and answers whether it rings", async () => {
    const h = harness();
    await expect(h.tick.stamp(true)).resolves.toBe(true);
    expect(h.calls).toEqual([
      {
        fn: "client_tick",
        args: {
          p_client_id: "c1",
          p_surface: "web",
          p_active: true,
          p_shown: false,
          p_workspace_id: null,
        },
      },
    ]);
  });

  it("never throws: a failure answers null, so nothing rings twice", async () => {
    const h = harness(() => ({ data: null, error: { message: "offline" } }));
    await expect(h.tick.stamp(true)).resolves.toBeNull();
  });

  it("falls back to user_op_client_seen on a server without client_tick", async () => {
    const h = harness((c) =>
      c.fn === "client_tick"
        ? { data: null, error: { message: "missing", code: "PGRST202" } }
        : { data: { latest: false }, error: null },
    );
    await expect(h.tick.stamp(false)).resolves.toBe(false);
    expect(h.calls.map((c) => c.fn)).toEqual(["client_tick", "user_op_client_seen"]);
    expect(h.calls[1]?.args).toEqual({ p_client_id: "c1", p_surface: "web", p_active: false });
  });
});
