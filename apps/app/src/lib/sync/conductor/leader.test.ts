import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
// DP-2 (specs/data-plane.md AC5): one tab per person runs the background polls
// and shares what they read. Every tab registers its polls with the leader; the
// leader reads each key on its own clock and broadcasts the answer, so a
// follower shows current results without sending anything on a timer. A hidden
// tab polls nothing (only a `background` poll, the client heartbeat, runs from
// a hidden leader), and nothing runs without a signed-in person.
//
// The tabs here share an in-memory Web Locks and BroadcastChannel, with the
// browser's semantics: an exclusive lock per name, queued requests granted in
// order, `steal` taking the lock from its holder (whose request rejects with
// an AbortError), `signal` withdrawing a queued request, and messages delivered
// asynchronously, as structured clones, to every other open channel of a name.

import { attachConductorUser, createLeader, registerPoll } from "./leader";
import { onLifecycle } from "./lifecycle";

type LifecycleEvent = "focus" | "online" | "offline" | "visible" | "hidden";

// ── the fake browser ─────────────────────────────────────────────────────────

const abortError = () => new DOMException("The request was aborted.", "AbortError");

type LockRequest = {
  callback: (lock: { name: string; mode: "exclusive" } | null) => unknown;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

type LockOptions = { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal };

class FakeLocks {
  private held = new Map<string, LockRequest>();
  private queues = new Map<string, LockRequest[]>();

  request(
    name: string,
    options: LockOptions,
    callback: (lock: { name: string; mode: "exclusive" } | null) => unknown,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const req: LockRequest = { callback, resolve, reject };
      if (options.signal?.aborted) {
        reject(abortError());
        return;
      }
      if (options.steal) {
        const current = this.held.get(name);
        if (current) {
          this.held.delete(name);
          current.reject(abortError());
        }
        this.grant(name, req);
        return;
      }
      const queue = this.queues.get(name) ?? [];
      this.queues.set(name, queue);
      if (!this.held.has(name) && queue.length === 0) {
        this.grant(name, req);
        return;
      }
      if (options.ifAvailable) {
        Promise.resolve()
          .then(() => callback(null))
          .then(resolve, reject);
        return;
      }
      queue.push(req);
      options.signal?.addEventListener("abort", () => {
        const at = queue.indexOf(req);
        if (at < 0) return;
        queue.splice(at, 1);
        reject(abortError());
      });
    });
  }

  private grant(name: string, req: LockRequest): void {
    this.held.set(name, req);
    queueMicrotask(() => {
      Promise.resolve()
        .then(() => req.callback({ name, mode: "exclusive" }))
        .then(
          (value) => {
            this.release(name, req);
            req.resolve(value);
          },
          (error) => {
            this.release(name, req);
            req.reject(error);
          },
        );
    });
  }

  private release(name: string, req: LockRequest): void {
    if (this.held.get(name) !== req) return;
    this.held.delete(name);
    const next = this.queues.get(name)?.shift();
    if (next) this.grant(name, next);
  }
}

class FakeChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  closed = false;
  constructor(
    private readonly hub: Hub,
    readonly name: string,
  ) {}
  postMessage(data: unknown): void {
    if (this.closed) throw new DOMException("closed", "InvalidStateError");
    this.hub.sent.push({ name: this.name, data });
    const copy = structuredClone(data);
    for (const other of this.hub.open(this.name)) {
      if (other === this) continue;
      queueMicrotask(() => {
        if (!other.closed) other.onmessage?.({ data: copy });
      });
    }
  }
  close(): void {
    this.closed = true;
  }
}

class Hub {
  readonly channels: FakeChannel[] = [];
  readonly sent: Array<{ name: string; data: unknown }> = [];
  open(name: string): FakeChannel[] {
    return this.channels.filter((c) => c.name === name && !c.closed);
  }
  channel(name: string): FakeChannel {
    const c = new FakeChannel(this, name);
    this.channels.push(c);
    return c;
  }
}

type Tab = ReturnType<typeof createLeader> & {
  hide(): void;
  show(): void;
  focus(): void;
};

function makeTab(
  world: { hub: Hub; locks: FakeLocks | null },
  opts: { hidden?: boolean } = {},
): Tab {
  let hidden = opts.hidden ?? false;
  const listeners = new Set<(event: LifecycleEvent) => void>();
  const emit = (event: LifecycleEvent) => {
    for (const fn of listeners) fn(event);
  };
  const leader = createLeader({
    locks: world.locks,
    channel: (name: string) => world.hub.channel(name),
    hidden: () => hidden,
    onLifecycle: (fn: (event: LifecycleEvent) => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  });
  return Object.assign(leader, {
    hide() {
      hidden = true;
      emit("hidden");
    },
    show() {
      hidden = false;
      emit("visible");
    },
    focus() {
      hidden = false;
      emit("focus");
    },
  });
}

/** A poll's read, counting calls, answering 1, 2, 3, … */
function counter() {
  let n = 0;
  const read = rs.fn(async () => {
    n += 1;
    return n;
  });
  return read;
}

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "33333333-3333-4333-8333-333333333333";

let world: { hub: Hub; locks: FakeLocks | null };

beforeEach(() => {
  rs.useFakeTimers();
  world = { hub: new Hub(), locks: new FakeLocks() };
});

afterEach(() => {
  rs.useRealTimers();
  rs.restoreAllMocks();
});

/** Move the clock, letting every promise and message settle on the way. */
async function advance(ms: number) {
  await rs.advanceTimersByTimeAsync(ms);
}

/** Advance to `at` ms after the test's start. */
function clock() {
  const t0 = Date.now();
  return async (at: number) => {
    const wait = t0 + at - Date.now();
    if (wait > 0) await advance(wait);
  };
}

const leaders = (tabs: Tab[]) => tabs.filter((t) => t.leading());

describe("electing one leader per person (AC5)", () => {
  it("three tabs elect one leader, the first to start", async () => {
    const [a, b, c] = [makeTab(world), makeTab(world), makeTab(world)];
    a.start(USER);
    b.start(USER);
    c.start(USER);
    await advance(1000);
    expect(leaders([a, b, c])).toEqual([a]);
  });

  it("only the leader reads; every tab gets each result", async () => {
    const tabs = [makeTab(world), makeTab(world), makeTab(world)];
    const reads = tabs.map(() => counter());
    const got: number[][] = tabs.map(() => []);
    tabs.forEach((tab, i) => {
      tab.start(USER);
      tab.poll({ key: "held", everyMs: 30_000, read: reads[i]! }, (v: number) => got[i]!.push(v));
    });
    const at = clock();
    for (let k = 0; k <= 5; k += 1) {
      await at(30_000 * k + 2000);
      expect(reads[0]).toHaveBeenCalledTimes(1 + k);
      expect(reads[1]).not.toHaveBeenCalled();
      expect(reads[2]).not.toHaveBeenCalled();
      for (const g of got) expect(g.at(-1)).toBe(1 + k);
    }
  });

  it("a tab opened later gets the last result without a request", async () => {
    const a = makeTab(world);
    const readA = counter();
    a.start(USER);
    a.poll({ key: "held", everyMs: 30_000, read: readA }, () => {});
    await advance(10_000);
    expect(readA).toHaveBeenCalledTimes(1);

    const d = makeTab(world);
    const readD = counter();
    const gotD: number[] = [];
    d.start(USER);
    d.poll({ key: "held", everyMs: 30_000, read: readD }, (v: number) => gotD.push(v));
    await advance(1000);
    expect(readD).not.toHaveBeenCalled();
    expect(readA).toHaveBeenCalledTimes(1);
    expect(gotD).toEqual([1]);
  });

  it("closing the leader hands over within a second, and the cadence goes on", async () => {
    const [a, b, c] = [makeTab(world), makeTab(world), makeTab(world)];
    const reads = [counter(), counter(), counter()];
    const gotC: number[] = [];
    [a, b, c].forEach((tab, i) => {
      tab.start(USER);
      tab.poll({ key: "held", everyMs: 30_000, read: reads[i]! }, (v: number) =>
        i === 2 ? gotC.push(v) : undefined,
      );
    });
    const at = clock();
    await at(2000);
    expect(leaders([a, b, c])).toEqual([a]);
    expect(reads[0]).toHaveBeenCalledTimes(1);

    a.stop();
    await at(3000);
    const next = leaders([b, c]);
    expect(next).toHaveLength(1);
    expect(a.leading()).toBe(false);

    await at(32_000);
    const after = reads[1]!.mock.calls.length + reads[2]!.mock.calls.length;
    expect(after).toBe(1);
    await at(62_000);
    expect(reads[1]!.mock.calls.length + reads[2]!.mock.calls.length).toBe(2);
    // The follower that's left read nothing itself and still has the answers.
    const follower = next[0] === b ? 2 : 1;
    expect(reads[follower]).not.toHaveBeenCalled();
    expect(reads[0]).toHaveBeenCalledTimes(1);
    if (follower === 2) expect(gotC.at(-1)).toBe(2);
  });

  it("a key only a follower holds is read once per interval, by one tab", async () => {
    const [a, b, c] = [makeTab(world), makeTab(world), makeTab(world)];
    const readA = counter();
    const readB = counter();
    const readC = counter();
    const gotB: number[] = [];
    const gotC: number[] = [];
    a.start(USER);
    a.poll({ key: "tasks-home", everyMs: 30_000, read: readA }, () => {});
    b.start(USER);
    b.poll({ key: "notes-list:W", everyMs: 30_000, read: readB }, (v: number) => gotB.push(v));
    c.start(USER);
    c.poll({ key: "notes-list:W", everyMs: 30_000, read: readC }, (v: number) => gotC.push(v));
    const at = clock();
    for (let k = 0; k <= 3; k += 1) {
      await at(30_000 * k + 2000);
      expect(readB.mock.calls.length + readC.mock.calls.length).toBe(1 + k);
      expect(gotB.at(-1)).toBe(gotC.at(-1));
    }
    expect(readA).toHaveBeenCalledTimes(4);
    expect(leaders([a, b, c])).toEqual([a]);
  });

  it("results never cross to another person's tabs", async () => {
    const x = makeTab(world);
    const y = makeTab(world);
    const gotY: number[] = [];
    x.start(USER);
    x.poll({ key: "held", everyMs: 30_000, read: async () => 41 }, () => {});
    y.start(OTHER);
    y.poll({ key: "held", everyMs: 30_000, read: async () => 7 }, (v: number) => gotY.push(v));
    await advance(65_000);
    // Each person has their own leader.
    expect(x.leading()).toBe(true);
    expect(y.leading()).toBe(true);
    expect(gotY.length).toBeGreaterThan(0);
    expect(gotY.every((v) => v === 7)).toBe(true);
  });

  it("without Web Locks every tab leads, reading its own polls (today's behaviour)", async () => {
    world.locks = null;
    const a = makeTab(world);
    const b = makeTab(world);
    const readA = counter();
    const readB = counter();
    a.start(USER);
    b.start(USER);
    a.poll({ key: "held", everyMs: 30_000, read: readA }, () => {});
    b.poll({ key: "held", everyMs: 30_000, read: readB }, () => {});
    await advance(32_000);
    expect(a.leading()).toBe(true);
    expect(b.leading()).toBe(true);
    expect(readA).toHaveBeenCalledTimes(2);
    expect(readB).toHaveBeenCalledTimes(2);
  });
});

describe("hidden tabs (AC5)", () => {
  it("a hidden tab polls nothing until shown, then reads once", async () => {
    const a = makeTab(world, { hidden: true });
    const read = counter();
    const got: number[] = [];
    a.start(USER);
    a.poll({ key: "held", everyMs: 30_000, returnMs: 10_000, read }, (v: number) => got.push(v));
    await advance(5 * 60_000);
    expect(read).not.toHaveBeenCalled();
    expect(got).toEqual([]);

    a.show();
    await advance(1000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(got).toEqual([1]);
    await advance(30_000);
    expect(read).toHaveBeenCalledTimes(2);

    a.hide();
    await advance(5 * 60_000);
    expect(read).toHaveBeenCalledTimes(2);
    a.show();
    await advance(1000);
    expect(read).toHaveBeenCalledTimes(3);
    // A second return right after reads nothing more.
    a.focus();
    await advance(1000);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("a background poll (the client heartbeat) runs from a hidden leader", async () => {
    const a = makeTab(world, { hidden: true });
    const beat = counter();
    const shown = counter();
    a.start(USER);
    a.poll({ key: "client-seen", everyMs: 60_000, background: true, read: beat }, () => {});
    a.poll({ key: "held", everyMs: 30_000, read: shown }, () => {});
    await advance(2000);
    expect(beat).toHaveBeenCalledTimes(1);
    await advance(60_000);
    expect(beat).toHaveBeenCalledTimes(2);
    expect(shown).not.toHaveBeenCalled();
  });

  it("a visible tab takes over from a hidden leader", async () => {
    const a = makeTab(world);
    const b = makeTab(world);
    const readA = counter();
    const readB = counter();
    a.start(USER);
    b.start(USER);
    a.poll({ key: "held", everyMs: 30_000, read: readA }, () => {});
    b.poll({ key: "held", everyMs: 30_000, read: readB }, () => {});
    await advance(2000);
    expect(a.leading()).toBe(true);
    expect(readA).toHaveBeenCalledTimes(1);

    a.hide();
    await advance(1000);
    expect(b.leading()).toBe(true);
    expect(a.leading()).toBe(false);
    await advance(60_000);
    expect(readA).toHaveBeenCalledTimes(1);
    expect(readB.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("the tab you focus leads (its attention is what the heartbeat reports)", async () => {
    const a = makeTab(world);
    const b = makeTab(world);
    a.start(USER);
    b.start(USER);
    await advance(1000);
    expect(a.leading()).toBe(true);
    b.focus();
    await advance(1000);
    expect(b.leading()).toBe(true);
    expect(a.leading()).toBe(false);
  });

  it("a return reads a result older than returnMs at once, a fresh one not", async () => {
    const a = makeTab(world);
    const read = counter();
    a.start(USER);
    a.poll({ key: "anw:W", everyMs: 60_000, returnMs: 10_000, read }, () => {});
    await advance(5000);
    expect(read).toHaveBeenCalledTimes(1);
    a.focus();
    await advance(1000);
    expect(read).toHaveBeenCalledTimes(1);
    await advance(14_000);
    a.focus();
    await advance(1000);
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe("no session, no polls (AC5)", () => {
  it("a tab that wasn't started reads nothing and leads nothing", async () => {
    const a = makeTab(world);
    const read = counter();
    const got: number[] = [];
    a.poll({ key: "held", everyMs: 30_000, read }, (v: number) => got.push(v));
    a.focus();
    a.hide();
    a.show();
    await advance(5 * 60_000);
    expect(read).not.toHaveBeenCalled();
    expect(got).toEqual([]);
    expect(a.leading()).toBe(false);
    expect(world.hub.sent).toEqual([]);

    a.start(USER);
    await advance(1000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("a sign-out stops that person's polls; another person's tab goes on", async () => {
    const a = makeTab(world);
    const b = makeTab(world);
    const readA = counter();
    const readB = counter();
    a.start(USER);
    b.start(OTHER);
    a.poll({ key: "held", everyMs: 30_000, read: readA }, () => {});
    b.poll({ key: "held", everyMs: 30_000, read: readB }, () => {});
    await advance(2000);
    a.stop();
    const n = readA.mock.calls.length;
    a.focus();
    await advance(5 * 60_000);
    expect(readA).toHaveBeenCalledTimes(n);
    expect(a.leading()).toBe(false);
    // Another person's tab is untouched.
    expect(b.leading()).toBe(true);
    expect(readB.mock.calls.length).toBeGreaterThan(5);
  });

  it("the app's polls and catch-ups wait for a signed-in person, and a sign-out stops them", async () => {
    const read = counter();
    const heard: string[] = [];
    attachConductorUser(null);
    const stopPoll = registerPoll({ key: "held", everyMs: 30_000, read }, () => {});
    const stopHearing = onLifecycle((e) => heard.push(e));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
    await advance(5 * 60_000);
    expect(read).not.toHaveBeenCalled();
    expect(heard).toEqual([]);

    attachConductorUser(USER);
    await advance(1000);
    expect(read).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("online"));
    expect(heard).toEqual(["online"]);

    attachConductorUser(null);
    const n = read.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await advance(5 * 60_000);
    expect(read).toHaveBeenCalledTimes(n);
    expect(heard).toEqual(["online"]);
    stopPoll();
    stopHearing();
  });
});
