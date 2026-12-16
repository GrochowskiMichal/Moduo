import { afterEach, beforeEach, expect, it, rs } from "@rstest/core";
// DP-5 (specs/data-plane.md AC9): client_tick is a background poll with one key
// per workspace. The leader asks another tab to read a key only that tab holds;
// hidden, that tab must not answer, or every workspace open in a background tab
// would stamp the same client again each minute. Only when the leader has no
// background poll of its own (a page outside the app's shell) does it answer
// hidden, so an open Moduo is always stamped. And a hidden leader's stamp, which
// carries no answer to show, never counts as a fresh one.

import { type ChannelLike, createLeader } from "./leader";

type Sent = { t: string; key?: string; cover?: boolean; tab?: string };

beforeEach(() => {
  rs.useFakeTimers();
});

afterEach(() => {
  rs.useRealTimers();
});

/** One tab; `leads`: it gets the lock at once, else another tab holds it. */
function makeTab(leads: boolean, startHidden: boolean) {
  let hidden = startHidden;
  const sent: Sent[] = [];
  const channel: ChannelLike = {
    postMessage: (m) => sent.push(m as Sent),
    close: () => {},
    onmessage: null,
  };
  const tab = createLeader({
    locks: {
      request: (_name, _options, callback) =>
        leads ? Promise.resolve().then(() => callback({})) : new Promise(() => {}),
    },
    channel: () => channel,
    hidden: () => hidden,
    onLifecycle: () => () => {},
  });
  tab.start("me");
  return {
    tab,
    sent,
    hear: (data: unknown) => channel.onmessage?.({ data }),
    setHidden: (v: boolean) => {
      hidden = v;
    },
  };
}

const settle = () => rs.advanceTimersByTimeAsync(0);
const TICK = { everyMs: 60_000, background: true };

it("a follower the leader asks reads a background poll only while it is shown", async () => {
  const { tab, hear, setHidden } = makeTab(false, true);
  const read = rs.fn(async () => 1);
  tab.poll({ ...TICK, key: "tick:W2", read }, () => {});

  hear({ t: "run", tab: tab.id, key: "tick:W2" });
  await settle();
  expect(tab.leading()).toBe(false);
  expect(read).toHaveBeenCalledTimes(0);

  setHidden(false);
  hear({ t: "run", tab: tab.id, key: "tick:W2" });
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
});

it("hidden, it still reads a background poll the leader can't cover, and no other", async () => {
  const { tab, hear } = makeTab(false, true);
  const stamp = rs.fn(async () => 1);
  const shownOnly = rs.fn(async () => 1);
  tab.poll({ ...TICK, key: "tick:W2", read: stamp }, () => {});
  tab.poll({ key: "flags", everyMs: 60_000, read: shownOnly }, () => {});
  hear({ t: "run", tab: tab.id, key: "tick:W2", cover: true });
  hear({ t: "run", tab: tab.id, key: "flags", cover: true });
  await settle();
  expect(stamp).toHaveBeenCalledTimes(1);
  expect(shownOnly).toHaveBeenCalledTimes(0);
});

it("a leader asks for cover only when it has no background poll of its own", async () => {
  const { tab, sent, hear } = makeTab(true, true);
  await settle();
  const keys = [{ ...TICK, key: "tick:W2", returnMs: 10_000, wait: false }];
  const runs = () => sent.filter((m) => m.t === "run");
  hear({ t: "keys", tab: "other", keys });
  await settle();
  expect(runs()).toEqual([{ t: "run", tab: "other", key: "tick:W2", cover: true }]);

  tab.poll({ ...TICK, key: "tick:W1", read: async () => 1 }, () => {});
  await rs.advanceTimersByTimeAsync(60_000);
  expect(runs().at(-1)).toEqual({ t: "run", tab: "other", key: "tick:W2", cover: false });
});

it("a shown leader that takes up a key with only a hidden stamp reads it at once", async () => {
  const { tab, hear } = makeTab(true, false);
  await settle();
  hear({ t: "result", key: "tick:W1", value: "stamp", at: Date.now(), part: true });
  await rs.advanceTimersByTimeAsync(1000);
  const read = rs.fn(async () => "whole");
  const got: unknown[] = [];
  const spec = { ...TICK, key: "tick:W1", read, fresh: (v: string) => v === "whole" };
  tab.poll(spec, (v) => got.push(v));
  tab.poll(spec, () => {});
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
  expect(got.at(-1)).toBe("whole");
});

it("a shown leader asks again for a follower's key with only a hidden stamp", async () => {
  const { sent, hear } = makeTab(true, false);
  await settle();
  hear({ t: "result", key: "tick:W1", value: "stamp", at: Date.now(), part: true });
  await rs.advanceTimersByTimeAsync(1000);
  const keys = [{ ...TICK, key: "tick:W1", returnMs: 10_000, wait: false }];
  hear({ t: "keys", tab: "other", keys });
  expect(sent.filter((m) => m.t === "run")).toHaveLength(1);
  // Asked already: the same keys again don't ask twice.
  hear({ t: "keys", tab: "other", keys });
  expect(sent.filter((m) => m.t === "run")).toHaveLength(1);
});
