// CF-8 review fixes: a retry after a lost answer reuses the schedule's id (no
// duplicate), and an in-place edit keeps its editor and words until the
// server confirms.

import { describe, expect, it, rs } from "@rstest/core";

import type { ChatScheduledMessage } from "../model";
import type { ChatStore } from "../store/store";
import { saveScheduledEdit } from "./scheduled-here";
import { ScheduledStore } from "./scheduled-store";

const C = "00000000-0000-4000-8000-0000000000c1";
const row = (id: string): ChatScheduledMessage => ({
  id,
  workspaceId: "w",
  channelId: C,
  authorId: "me",
  replyToId: null,
  body: "Monday plan",
  sendAt: "2030-01-07T09:00:00Z",
  failedAt: null,
  failedReason: null,
  createdAt: "2026-12-08T09:00:00Z",
  updatedAt: "2026-12-08T09:00:00Z",
});

function fakeStore(schedule: (args: { id: string }) => Promise<unknown>) {
  return {
    onLiveMessage: () => () => {},
    transport: { schedule },
  } as unknown as ChatStore;
}

describe("Send later's retry", () => {
  it("a retry after a lost answer goes under the same id", async () => {
    const ids: string[] = [];
    let lose = true;
    const store = fakeStore(async ({ id }) => {
      ids.push(id);
      if (lose) {
        lose = false;
        return { data: null, error: { code: null, message: "Failed to fetch" } };
      }
      return { data: row(id), error: null };
    });
    const scheduled = new ScheduledStore(store);
    const args = { channelId: C, body: "Monday plan", sendAt: "2030-01-07T09:00:00Z" };
    expect((await scheduled.schedule(args)).ok).toBe(false);
    expect((await scheduled.schedule(args)).ok).toBe(true);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
    // A new schedule after that one is a new message.
    await scheduled.schedule(args);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("a refusal doesn't hold the id", async () => {
    const ids: string[] = [];
    const store = fakeStore(async ({ id }) => {
      ids.push(id);
      return { data: null, error: { code: "22023", message: "Pick a time in the future." } };
    });
    const scheduled = new ScheduledStore(store);
    const args = { channelId: C, body: "x", sendAt: "2030-01-07T09:00:00Z" };
    await scheduled.schedule(args);
    await scheduled.schedule(args);
    expect(ids[1]).not.toBe(ids[0]);
  });
});

describe("an in-place edit of a scheduled message", () => {
  it("keeps the editor open until the server confirms", async () => {
    let answer: (r: { ok: boolean; offline?: boolean; message?: string }) => void = () => {};
    const here = {
      scheduled: { edit: () => new Promise((r) => (answer = r)) },
      setEditingId: rs.fn(),
    };
    const onDone = rs.fn();
    expect(saveScheduledEdit(here as never, row("a"), "new words", onDone)).toBe(false);
    expect(here.setEditingId).not.toHaveBeenCalled();
    answer({ ok: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(here.setEditingId).toHaveBeenCalledWith(null);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("a refusal keeps the editor and its words", async () => {
    const here = {
      scheduled: {
        edit: async () => ({ ok: false, offline: false, message: "It already went." }),
      },
      setEditingId: rs.fn(),
    };
    const onDone = rs.fn();
    expect(saveScheduledEdit(here as never, row("a"), "new words", onDone)).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(here.setEditingId).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });
});
