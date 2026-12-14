import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
// DP-1 (specs/data-plane.md AC2): catch-ups are coalesced. One scheduler per
// module decides when it reads:
// - a leading run, then nothing closer than `windowMs` (2 s) to it;
// - inside the window a return (focus, visible) adds nothing, while a change
//   (online, an op, a manual ask) adds one trailing run at the window's end;
// - a realtime rejoin waits 2 s plus 0–3 s of jitter, and what arrives
//   meanwhile rides along with it;
// - a hidden tab only marks itself dirty and refreshes once when shown;
// - never two runs at once, and a failed run doesn't hold the window.

import { type CatchupReason, createScheduler } from "./scheduler";

type Gate = { resolve: () => void; reject: (e: unknown) => void };

function harness(
  opts: {
    random?: number;
    returnGapMs?: number;
    hold?: boolean;
    fail?: boolean;
  } = {},
) {
  let hidden = false;
  let active = 0;
  let maxActive = 0;
  const starts: number[] = [];
  const gates: Gate[] = [];
  const t0 = Date.now();
  const run = rs.fn(() => {
    starts.push(Date.now() - t0);
    active += 1;
    maxActive = Math.max(maxActive, active);
    if (opts.fail) {
      active -= 1;
      return Promise.reject(new Error("refused"));
    }
    if (!opts.hold) {
      active -= 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      gates.push({
        resolve: () => {
          active -= 1;
          resolve();
        },
        reject: (e) => {
          active -= 1;
          reject(e);
        },
      });
    });
  });
  const scheduler = createScheduler({
    run,
    windowMs: 2000,
    rejoinDelayMs: [2000, 5000],
    random: () => opts.random ?? 0,
    hidden: () => hidden,
    ...(opts.returnGapMs === undefined ? {} : { returnGapMs: opts.returnGapMs }),
  });
  return {
    scheduler,
    run,
    starts,
    gates,
    maxActive: () => maxActive,
    setHidden: (h: boolean) => {
      hidden = h;
    },
    ask: (reason: CatchupReason) => scheduler.request(reason),
  };
}

const advance = (ms: number) => rs.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  rs.useFakeTimers();
});

afterEach(() => {
  rs.useRealTimers();
});

describe("the catch-up scheduler (DP-1, AC2)", () => {
  it("a first ask runs at once", async () => {
    const h = harness();
    h.ask("focus");
    await advance(0);
    expect(h.run).toHaveBeenCalledTimes(1);
    h.scheduler.dispose();
  });

  it("a burst of reasons within 2 s runs once (plus one trailing run)", async () => {
    const h = harness();
    h.ask("focus");
    await advance(300);
    h.ask("visible");
    await advance(300);
    h.ask("online");
    await advance(300);
    h.ask("focus");
    await advance(600);
    h.ask("op");
    await advance(499);
    // t = 1999: still only the leading run.
    expect(h.starts).toEqual([0]);
    await advance(20_000);
    expect(h.starts.length).toBe(2);
    expect(h.starts[1]).toBeGreaterThanOrEqual(2000);
    expect(h.starts[1]).toBeLessThan(2100);
    h.scheduler.dispose();
  });

  it("returns alone (focus and visibility on one return) run once, with no trailing run", async () => {
    const h = harness();
    h.ask("focus");
    h.ask("visible");
    await advance(500);
    h.ask("focus");
    await advance(20_000);
    expect(h.starts).toEqual([0]);
    h.scheduler.dispose();
  });

  it("runs never start closer than the window, however long the asking goes on", async () => {
    const h = harness();
    for (let i = 0; i < 40; i += 1) {
      h.ask(i % 2 ? "op" : "online");
      await advance(250);
    }
    await advance(10_000);
    for (let i = 1; i < h.starts.length; i += 1) {
      expect(h.starts[i]! - h.starts[i - 1]!).toBeGreaterThanOrEqual(2000);
    }
    // 10 s of asking: a run per window, not one per ask.
    expect(h.starts.length).toBeLessThanOrEqual(7);
    expect(h.starts.length).toBeGreaterThanOrEqual(5);
    h.scheduler.dispose();
  });

  it("a rejoin waits 2 s plus jitter: never sooner", async () => {
    const early = harness({ random: 0 });
    early.ask("rejoin");
    await advance(1999);
    expect(early.run).not.toHaveBeenCalled();
    await advance(1);
    expect(early.run).toHaveBeenCalledTimes(1);
    early.scheduler.dispose();
  });

  it("a rejoin waits at most 5 s", async () => {
    const late = harness({ random: 0.9999 });
    late.ask("rejoin");
    await advance(4900);
    expect(late.run).not.toHaveBeenCalled();
    await advance(100);
    expect(late.run).toHaveBeenCalledTimes(1);
    late.scheduler.dispose();
  });

  it("the jitter spreads rejoins between 2 and 5 s", async () => {
    const mid = harness({ random: 0.5 });
    mid.ask("rejoin");
    await advance(3499);
    expect(mid.run).not.toHaveBeenCalled();
    await advance(2);
    expect(mid.run).toHaveBeenCalledTimes(1);
    mid.scheduler.dispose();
  });

  it("whatever arrives while a rejoin waits rides along with it", async () => {
    const h = harness({ random: 0 });
    h.ask("rejoin");
    await advance(300);
    h.ask("rejoin");
    h.ask("focus");
    await advance(300);
    h.ask("online");
    h.ask("visible");
    await advance(20_000);
    expect(h.starts).toEqual([2000]);
    h.scheduler.dispose();
  });

  it("a rejoin after a run still reads, and no closer than the window", async () => {
    const h = harness({ random: 0 });
    h.ask("focus");
    await advance(500);
    h.ask("rejoin");
    await advance(20_000);
    expect(h.starts).toEqual([0, 2500]);
    h.scheduler.dispose();
  });

  it("a hidden tab reads nothing, then refreshes once when shown", async () => {
    const h = harness();
    h.setHidden(true);
    h.ask("online");
    h.ask("rejoin");
    h.ask("op");
    await advance(10_000);
    h.ask("focus");
    h.ask("manual");
    await advance(10_000);
    expect(h.run).not.toHaveBeenCalled();
    h.setHidden(false);
    h.ask("visible");
    await advance(100);
    h.ask("focus");
    await advance(20_000);
    expect(h.run).toHaveBeenCalledTimes(1);
    h.scheduler.dispose();
  });

  it("a hidden tab shown again refreshes once even when nothing was asked meanwhile", async () => {
    const h = harness();
    h.setHidden(true);
    await advance(60_000);
    h.setHidden(false);
    h.ask("visible");
    h.ask("focus");
    await advance(20_000);
    expect(h.run).toHaveBeenCalledTimes(1);
    h.scheduler.dispose();
  });

  it("never runs twice at once; asks during a run add one run after it", async () => {
    const h = harness({ hold: true });
    h.ask("focus");
    await advance(100);
    h.ask("op");
    await advance(100);
    h.ask("online");
    await advance(5000);
    expect(h.run).toHaveBeenCalledTimes(1);
    h.gates[0]!.resolve();
    await advance(10);
    expect(h.run).toHaveBeenCalledTimes(2);
    h.gates[1]!.resolve();
    await advance(20_000);
    expect(h.run).toHaveBeenCalledTimes(2);
    expect(h.maxActive()).toBe(1);
    h.scheduler.dispose();
  });

  it("a run that failed doesn't hold the window: the next ask runs at once", async () => {
    const h = harness({ fail: true });
    h.ask("focus");
    await advance(10);
    h.ask("focus");
    await advance(10);
    expect(h.run).toHaveBeenCalledTimes(2);
    h.scheduler.dispose();
  });

  it("a module's return gap drops returns, never changes", async () => {
    const h = harness({ returnGapMs: 30_000 });
    h.ask("focus");
    await advance(10_000);
    h.ask("focus");
    h.ask("visible");
    await advance(2000);
    expect(h.run).toHaveBeenCalledTimes(1);
    h.ask("online");
    await advance(10);
    expect(h.run).toHaveBeenCalledTimes(2);
    h.scheduler.dispose();
  });

  it("dispose stops what was waiting, and later asks do nothing", async () => {
    const h = harness({ random: 0 });
    h.ask("focus");
    await advance(100);
    h.ask("op");
    h.ask("rejoin");
    h.scheduler.dispose();
    h.ask("manual");
    await advance(20_000);
    expect(h.run).toHaveBeenCalledTimes(1);
  });
});
