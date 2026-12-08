// Calls 3 and 5 (chat final): no "New" pill for what lands while you're at the
// end; a pill already drawn stays; only live arrivals fade up.

import { describe, expect, it } from "@rstest/core";

import type { ChatMessage } from "../model";
import { message } from "../store/testing";
import { buildStream } from "../timeline";
import { justArrived, liveState, liveStep, notePill } from "./live-arrivals";

const C = "00000000-0000-4000-8000-0000000000c1";
const ME = "00000000-0000-4000-8000-0000000000e1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (min: number) => `2026-12-08T10:${String(min).padStart(2, "0")}:00Z`;
const row = (n: number, extra: Partial<ChatMessage> = {}) => message(id(n), C, at(n), extra);

/** One build, as the stream does it: the step, the rows, the pill noted. */
function build(
  state: ReturnType<typeof liveState>,
  rows: ChatMessage[],
  opts: { atEnd: boolean; storeMark: { at: string; id: string } | null; now?: number },
) {
  const newAfter = liveStep(state, {
    conv: C,
    loaded: true,
    rows,
    storeMark: opts.storeMark,
    atEnd: opts.atEnd,
    now: opts.now ?? 0,
  });
  const items = buildStream(rows, { newAfter, selfId: ME });
  notePill(
    state,
    items.some((i) => i.type === "new"),
  );
  return items;
}
const hasPill = (items: ReturnType<typeof buildStream>) => items.some((i) => i.type === "new");

describe("the New pill and what lands while you watch (call 3)", () => {
  const read = [row(1), row(2)];
  const mark = { at: at(2), id: id(2) };

  it("no pill for a message that lands while you're at the end", () => {
    const state = liveState();
    expect(hasPill(build(state, read, { atEnd: true, storeMark: mark }))).toBe(false);
    expect(hasPill(build(state, [...read, row(3)], { atEnd: true, storeMark: mark }))).toBe(false);
  });

  it("a pill for a message that lands while you're scrolled up, and it stays", () => {
    const state = liveState();
    build(state, read, { atEnd: false, storeMark: mark });
    expect(hasPill(build(state, [...read, row(3)], { atEnd: false, storeMark: mark }))).toBe(true);
    // Back at the end, more lands: the pill keeps its place.
    const items = build(state, [...read, row(3), row(4)], { atEnd: true, storeMark: mark });
    expect(items.findIndex((i) => i.type === "new")).toBe(
      items.findIndex((i) => i.type === "message" && i.message.id === id(3)) - 1,
    );
  });

  it("a pill drawn when the conversation opened stays when more lands at the end", () => {
    const state = liveState();
    const unread = { at: at(1), id: id(1) };
    expect(hasPill(build(state, read, { atEnd: true, storeMark: unread }))).toBe(true);
    expect(hasPill(build(state, [...read, row(3)], { atEnd: true, storeMark: unread }))).toBe(true);
  });

  it("the window's first load is not an arrival (an unread page keeps its pill)", () => {
    const state = liveState();
    liveStep(state, {
      conv: C,
      loaded: false,
      rows: [row(1)],
      storeMark: null,
      atEnd: true,
      now: 0,
    });
    const unread = { at: at(1), id: id(1) };
    expect(
      hasPill(build(state, [row(1), row(2), row(3)], { atEnd: true, storeMark: unread })),
    ).toBe(true);
  });
});

describe("the pill leaving", () => {
  it("says when a drawn pill went away (you sent), so the stream can keep its end", () => {
    const state = liveState();
    expect(notePill(state, true)).toBe(false);
    expect(notePill(state, false)).toBe(true);
    expect(notePill(state, false)).toBe(false);
  });
});

describe("arrivals fade up (call 5)", () => {
  it("only rows past the newest, after the first load, for a moment", () => {
    const state = liveState();
    build(state, [row(5), row(6)], { atEnd: true, storeMark: null, now: 0 });
    expect(justArrived(state, id(6), 0)).toBe(false);
    // An older page and a new message land together.
    build(state, [row(3), row(4), row(5), row(6), row(7)], {
      atEnd: true,
      storeMark: null,
      now: 100,
    });
    expect(justArrived(state, id(4), 100)).toBe(false);
    expect(justArrived(state, id(7), 100)).toBe(true);
    expect(justArrived(state, id(7), 2_000)).toBe(false);
  });

  it("a jump window's newer page isn't an arrival", () => {
    const state = liveState();
    const step = (rows: ChatMessage[], loaded: boolean, now: number) =>
      liveStep(state, { conv: C, loaded, rows, storeMark: null, atEnd: true, now });
    step([row(1), row(2)], true, 0);
    // Jumped away (loaded false: the window doesn't reach the newest), then back to the newest.
    step([row(1), row(2)], false, 10);
    step([row(1), row(2), row(3), row(4)], true, 20);
    expect(justArrived(state, id(4), 20)).toBe(false);
  });

  it("your send turning confirmed doesn't land again", () => {
    const state = liveState();
    build(state, [row(1)], { atEnd: true, storeMark: null, now: 0 });
    const sending = row(2, { authorId: ME, sendState: "sending" });
    build(state, [row(1), sending], { atEnd: true, storeMark: null, now: 10 });
    expect(justArrived(state, id(2), 10)).toBe(true);
    const confirmed = { ...sending, sendState: undefined, createdAt: at(3) };
    build(state, [row(1), confirmed], { atEnd: true, storeMark: null, now: 1_500 });
    expect(justArrived(state, id(2), 1_500)).toBe(false);
  });
});
