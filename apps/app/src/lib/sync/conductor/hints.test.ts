import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";

// DP-6 (specs/data-plane.md AC11; decisions 5–6): the server says only which
// lanes changed, on a private topic, and the client pulls those lanes. The
// puller pulls at once, then at most once a second per workspace with what
// arrived meanwhile; a hidden tab only remembers; one pull at a time.

type Handler = (msg: { event: string; payload: unknown }) => void;
const h = rs.hoisted(() => ({
  channels: [] as {
    topic: string;
    opts: unknown;
    binds: { kind: string; filter: unknown; fn: Handler }[];
    status: ((s: string) => void) | null;
    removed: boolean;
  }[],
}));

rs.mock("@/lib/runtime.web.client", () => ({
  supabaseClient: {
    channel: (topic: string, opts?: unknown) => {
      const ch = {
        topic,
        opts,
        binds: [] as { kind: string; filter: unknown; fn: Handler }[],
        status: null as ((s: string) => void) | null,
        removed: false,
      };
      h.channels.push(ch);
      const api = {
        on: (kind: string, filter: unknown, fn: Handler) => {
          ch.binds.push({ kind, filter, fn });
          return api;
        },
        subscribe: (cb?: (s: string) => void) => {
          ch.status = cb ?? null;
          return api;
        },
        __ch: ch,
      };
      return api;
    },
    removeChannel: (api: { __ch: { removed: boolean } }) => {
      api.__ch.removed = true;
      return Promise.resolve("ok");
    },
  },
}));

const { createHintPuller, listenHints, personTopic, workspaceTopic } = await import("./hints");

/** Say `payload` on a channel the way Realtime hands a broadcast over. */
function say(topic: string, payload: unknown, event = "changed") {
  const ch = h.channels.filter((c) => c.topic === topic && !c.removed).at(-1)!;
  for (const b of ch.binds) {
    const f = b.filter as { event?: string };
    if (b.kind === "broadcast" && (f.event === event || f.event === "*")) b.fn({ event, payload });
  }
}

describe("topics", () => {
  it("are ws:<workspace> and u:<person>", () => {
    expect(workspaceTopic("w1")).toBe("ws:w1");
    expect(personTopic("p1")).toBe("u:p1");
  });
});

describe("listenHints", () => {
  beforeEach(() => {
    h.channels.length = 0;
  });

  it("shares one private channel per topic and hands over the lanes, nothing else", () => {
    const a: unknown[] = [];
    const b: unknown[] = [];
    const stopA = listenHints("ws:w1", (e) => a.push(e));
    const stopB = listenHints("ws:w1", (e) => b.push(e));
    expect(h.channels).toHaveLength(1);
    expect(h.channels[0]!.topic).toBe("ws:w1");
    expect(h.channels[0]!.opts).toMatchObject({ config: { private: true } });

    say("ws:w1", { lanes: ["tasks", "tags"], id: "m1" });
    expect(a).toEqual([{ type: "hint", lanes: ["tasks", "tags"] }]);
    expect(b).toEqual(a);

    // What can't be read is dropped: no lanes, not a list, not strings.
    say("ws:w1", { lanes: "tasks" });
    say("ws:w1", {});
    say("ws:w1", { lanes: [1, null, "buckets"] });
    expect(a.slice(1)).toEqual([{ type: "hint", lanes: ["buckets"] }]);

    stopA();
    expect(h.channels[0]!.removed).toBe(false);
    stopB();
    stopB();
    expect(h.channels[0]!.removed).toBe(true);
  });

  it("says rejoin on every join after the first (what was said meanwhile went to nobody)", () => {
    const got: unknown[] = [];
    const stop = listenHints("u:p1", (e) => got.push(e));
    const ch = h.channels[0]!;
    ch.status!("SUBSCRIBED");
    expect(got).toEqual([]);
    ch.status!("CHANNEL_ERROR");
    ch.status!("SUBSCRIBED");
    expect(got).toEqual([{ type: "rejoin" }]);
    stop();
  });

  it("a listener that joins an open topic hears from then on, and topics don't mix", () => {
    const one: unknown[] = [];
    const two: unknown[] = [];
    const stopOne = listenHints("ws:w1", (e) => one.push(e));
    const stopTwo = listenHints("ws:w2", (e) => two.push(e));
    expect(h.channels.map((c) => c.topic)).toEqual(["ws:w1", "ws:w2"]);
    say("ws:w2", { lanes: ["tasks"] });
    expect(one).toEqual([]);
    expect(two).toHaveLength(1);
    stopOne();
    stopTwo();
  });
});

describe("createHintPuller", () => {
  let hidden = false;
  let showAgain: (() => void) | null = null;
  const pulls: string[][] = [];
  let finishPull: (() => void)[] = [];
  const make = (opts: { holdPulls?: boolean } = {}) =>
    createHintPuller<string>({
      pull: (lanes) => {
        pulls.push([...lanes].sort());
        if (!opts.holdPulls) return Promise.resolve();
        return new Promise<void>((resolve) => finishPull.push(resolve));
      },
      gapMs: 1000,
      hidden: () => hidden,
      onVisible: (fn) => {
        showAgain = fn;
        return () => {
          showAgain = null;
        };
      },
    });

  beforeEach(() => {
    rs.useFakeTimers();
    hidden = false;
    showAgain = null;
    pulls.length = 0;
    finishPull = [];
  });
  afterEach(() => {
    rs.useRealTimers();
  });

  it("20 hints in a burst make at most 2 pulls, only of the named lanes", async () => {
    const puller = make();
    for (let i = 0; i < 20; i += 1) puller.hint(i % 2 === 0 ? ["tasks"] : ["tags"]);
    await rs.advanceTimersByTimeAsync(5000);
    expect(pulls.length).toBeGreaterThanOrEqual(1);
    expect(pulls.length).toBeLessThanOrEqual(2);
    expect(new Set(pulls.flat())).toEqual(new Set(["tasks", "tags"]));
    puller.dispose();
  });

  it("the first hint pulls at once (a teammate's change shows within a second)", async () => {
    const puller = make();
    puller.hint(["tasks"]);
    await rs.advanceTimersByTimeAsync(0);
    expect(pulls).toEqual([["tasks"]]);
    puller.dispose();
  });

  it("pulls at most once a second, the trailing pull carrying every lane named meanwhile", async () => {
    const puller = make();
    puller.hint(["tasks"]);
    await rs.advanceTimersByTimeAsync(0);
    puller.hint(["buckets"]);
    puller.hint(["tasks", "queue"]);
    await rs.advanceTimersByTimeAsync(999);
    expect(pulls).toHaveLength(1);
    await rs.advanceTimersByTimeAsync(1);
    expect(pulls).toEqual([["tasks"], ["buckets", "queue", "tasks"]]);
    // A quiet second later, the next hint pulls at once again.
    await rs.advanceTimersByTimeAsync(2000);
    puller.hint(["tags"]);
    await rs.advanceTimersByTimeAsync(0);
    expect(pulls.at(-1)).toEqual(["tags"]);
    puller.dispose();
  });

  it("never runs two pulls at once: what arrives during one goes in one pull after it", async () => {
    const puller = make({ holdPulls: true });
    puller.hint(["tasks"]);
    await rs.advanceTimersByTimeAsync(0);
    puller.hint(["tags"]);
    puller.hint(["queue"]);
    await rs.advanceTimersByTimeAsync(3000);
    expect(pulls).toHaveLength(1);
    finishPull.shift()!();
    await rs.advanceTimersByTimeAsync(0);
    expect(pulls).toEqual([["tasks"], ["queue", "tags"]]);
    finishPull.shift()!();
    puller.dispose();
  });

  it("a hidden tab only remembers the lanes, and pulls them once when shown", async () => {
    const puller = make();
    hidden = true;
    puller.hint(["tasks"]);
    puller.hint(["tags"]);
    await rs.advanceTimersByTimeAsync(5000);
    expect(pulls).toEqual([]);
    hidden = false;
    showAgain!();
    await rs.advanceTimersByTimeAsync(0);
    expect(pulls).toEqual([["tags", "tasks"]]);
    // Shown again with nothing new: no pull.
    showAgain!();
    await rs.advanceTimersByTimeAsync(2000);
    expect(pulls).toHaveLength(1);
    puller.dispose();
  });

  it("a failed pull keeps its lanes for the next one", async () => {
    let fail = true;
    const puller = createHintPuller<string>({
      pull: (lanes) => {
        pulls.push([...lanes].sort());
        return fail ? Promise.reject(new Error("offline")) : Promise.resolve();
      },
      gapMs: 1000,
      hidden: () => false,
      onVisible: () => () => {},
    });
    puller.hint(["tasks"]);
    await rs.advanceTimersByTimeAsync(0);
    fail = false;
    puller.hint(["tags"]);
    await rs.advanceTimersByTimeAsync(1000);
    expect(pulls).toEqual([["tasks"], ["tags", "tasks"]]);
    puller.dispose();
  });

  it("pulls nothing once disposed", async () => {
    const puller = make();
    puller.hint(["tasks"]);
    await rs.advanceTimersByTimeAsync(0);
    puller.hint(["tags"]);
    puller.dispose();
    await rs.advanceTimersByTimeAsync(5000);
    expect(pulls).toEqual([["tasks"]]);
    puller.hint(["queue"]);
    await rs.advanceTimersByTimeAsync(5000);
    expect(pulls).toHaveLength(1);
    expect(showAgain).toBeNull();
  });
});
