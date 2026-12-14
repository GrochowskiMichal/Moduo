// What landed while the stream was on screen (chat final, calls 3 and 5).
//
// - Call 3: messages that land while you're at the end get no "New" pill.
//   The store's mark (`ChatWindow.newAfter`, set when the conversation
//   opened) is raised past them here, for the eye only; a pill already drawn
//   (unread when you opened, or something that landed while you were scrolled
//   up) stays where it is.
// - Call 5: a message that just landed fades up (`motion-arrive`); the first
//   paint, an older page and your send turning confirmed never do.
//
// One state per stream, read and moved by each build of its rows (a pure step
// the stream calls inside its rows memo, so the pill never draws for a frame).

import type { ChatKey, ChatMessage } from "../model";
import { compareKeys, keyOf } from "../store/keys";
import type { ChatWindow } from "../store/store";
import { buildStream, type StreamItem } from "../timeline";

/** A message that landed this recently is drawn with its fade (a remount right after keeps it). */
export const ARRIVAL_MS = 1_000;

export type LiveState = {
  conv: string | null;
  /** The window had loaded at the last build: only then does a new row count as landing. */
  loaded: boolean;
  /** The newest row (sent or not) at the last build. */
  newest: ChatKey | null;
  /** Every id drawn so far in this conversation. */
  seen: Set<string>;
  /** The pill may not sit before this (what landed while you were at the end). */
  floor: ChatKey | null;
  /** The last build drew a pill. */
  pill: boolean;
  /** When each message landed (ms). */
  arrived: Map<string, number>;
};

export function liveState(): LiveState {
  return {
    conv: null,
    loaded: false,
    newest: null,
    seen: new Set(),
    floor: null,
    pill: false,
    arrived: new Map(),
  };
}

function newestOf(rows: readonly ChatMessage[]): ChatKey | null {
  let out: ChatKey | null = null;
  for (const m of rows) {
    const k = keyOf(m);
    if (!out || compareKeys(k, out) > 0) out = k;
  }
  return out;
}

/**
 * One build's step: notes what landed since the last build and returns the
 * mark the pill goes after (the store's, or the floor past what landed while
 * you were at the end). Call `notePill` with the build's answer after.
 */
export function liveStep(
  state: LiveState,
  input: {
    conv: string;
    /** The window loaded and reaching the newest message (not a jump window). */
    loaded: boolean;
    rows: readonly ChatMessage[];
    storeMark: ChatKey | null;
    /** At the end of the stream and on screen (a hidden tab sees nothing land). */
    atEnd: boolean;
    now: number;
  },
): ChatKey | null {
  const { conv, loaded, rows, storeMark, atEnd, now } = input;
  if (state.conv !== conv) {
    Object.assign(state, liveState(), { conv });
  }
  for (const [id, at] of state.arrived) if (now - at >= ARRIVAL_MS) state.arrived.delete(id);
  const newest = newestOf(rows);
  const landed = noteArrivals(state, rows, loaded, now);
  if (landed && atEnd && !state.pill) {
    // Server rows only: your unsent send never moves the mark.
    const server = newestOf(rows.filter((m) => !m.sendState));
    if (server) state.floor = server;
  }
  state.loaded = loaded;
  if (newest) state.newest = newest;
  const floor = state.floor;
  return floor && (!storeMark || compareKeys(floor, storeMark) > 0) ? floor : storeMark;
}

/** Notes the rows not drawn before; true when one landed past the newest (not an older page). */
function noteArrivals(
  state: LiveState,
  rows: readonly ChatMessage[],
  loaded: boolean,
  now: number,
): boolean {
  const before = state.loaded && loaded ? state.newest : null;
  let landed = false;
  for (const m of rows) {
    if (state.seen.has(m.id)) continue;
    state.seen.add(m.id);
    if (before && compareKeys(keyOf(m), before) > 0) {
      state.arrived.set(m.id, now);
      landed = true;
    }
  }
  return landed;
}

/** Notes whether this build drew a pill; true when one drawn before went away (you sent). */
export function notePill(state: LiveState, pill: boolean): boolean {
  const gone = state.pill && !pill;
  state.pill = pill;
  return gone;
}

/** Whether `id` just landed (its row fades up). */
export function justArrived(state: LiveState, id: string, now: number): boolean {
  const at = state.arrived.get(id);
  return at !== undefined && now - at < ARRIVAL_MS;
}

/**
 * One build of the stream's rows with the live rules (split out of
 * `message-stream.tsx`): the pill's mark, the rows, and whether the pill just
 * left under a reader at the end (`pinEnd`: the stream keeps its end).
 */
export function liveStream(
  state: LiveState,
  input: {
    conv: string;
    win: Pick<ChatWindow, "rows" | "loaded" | "hasNewer" | "hasOlder" | "newAfter">;
    atEnd: boolean;
    selfId: string | null;
    hidden: ReadonlySet<string>;
  },
): { items: StreamItem[]; pinEnd: boolean } {
  const { win, atEnd } = input;
  const newAfter = liveStep(state, {
    conv: input.conv,
    // A jump window's newer pages aren't arrivals; a hidden tab sees nothing land.
    loaded: win.loaded && !win.hasNewer,
    rows: win.rows,
    storeMark: win.newAfter,
    atEnd: atEnd && globalThis.document?.visibilityState !== "hidden",
    now: Date.now(),
  });
  const items = buildStream(win.rows, {
    hasOlder: win.hasOlder,
    newAfter,
    selfId: input.selfId,
    hidden: input.hidden,
  });
  const gone = notePill(
    state,
    items.some((i) => i.type === "new"),
  );
  return { items, pinEnd: gone && atEnd };
}
