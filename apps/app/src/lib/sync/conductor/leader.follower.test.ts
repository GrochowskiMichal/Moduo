import { afterEach, beforeEach, expect, it, rs } from "@rstest/core";
// DP-5 (specs/data-plane.md AC9): client_tick is a background poll with one key
// per workspace. The leader asks another tab to read a key only that tab holds;
// hidden, that tab must not answer, or every workspace open in a background tab
// would stamp the same client again each minute.

import { type ChannelLike, createLeader } from "./leader";

beforeEach(() => {
  rs.useFakeTimers();
});

afterEach(() => {
  rs.useRealTimers();
});

it("a follower the leader asks reads a background poll only while it is shown", async () => {
  let hidden = true;
  const channel: ChannelLike = { postMessage: () => {}, close: () => {}, onmessage: null };
  const follower = createLeader({
    // Another tab holds the lock: this one never leads.
    locks: { request: () => new Promise(() => {}) },
    channel: () => channel,
    hidden: () => hidden,
    onLifecycle: () => () => {},
  });
  follower.start("me");
  const read = rs.fn(async () => 1);
  follower.poll({ key: "tick:W2", everyMs: 60_000, background: true, read }, () => {});
  const asked = () => channel.onmessage?.({ data: { t: "run", tab: follower.id, key: "tick:W2" } });

  asked();
  await rs.advanceTimersByTimeAsync(0);
  expect(follower.leading()).toBe(false);
  expect(read).toHaveBeenCalledTimes(0);

  hidden = false;
  asked();
  await rs.advanceTimersByTimeAsync(0);
  expect(read).toHaveBeenCalledTimes(1);
});
