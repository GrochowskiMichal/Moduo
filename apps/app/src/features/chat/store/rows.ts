// Small reads over a conversation's held rows (moved out of store.ts, which
// sits at its size ratchet).

import type { ChatKey, ChatMessage } from "../model";
import { compareKeys, keyOf } from "./keys";

/**
 * A line that takes ids away from the conversation it's in: a live moved_out
 * line (CV-16), or a moved_in line its Undo deleted (the messages went back).
 */
export const isMoveLine = (row: ChatMessage) =>
  row.kind === "event" &&
  Array.isArray(row.event?.ids) &&
  ((row.event?.type === "moved_out" && !row.deletedAt) ||
    (row.event?.type === "moved_in" && !!row.deletedAt));

/** The newest row's key. */
export function newestKey(rows: Iterable<ChatMessage>): ChatKey | null {
  let newest: ChatKey | null = null;
  for (const row of rows) {
    const key = keyOf(row);
    if (!newest || compareKeys(key, newest) > 0) newest = key;
  }
  return newest;
}

/** Messages from `from` on that count as unread (not yours, not deleted, not event lines). */
export function unreadFrom(
  rows: Iterable<ChatMessage>,
  from: ChatMessage,
  own: (row: ChatMessage) => boolean,
): number {
  let n = 0;
  for (const row of rows) {
    if (own(row) || row.deletedAt || row.kind !== "message") continue;
    if (compareKeys(keyOf(row), keyOf(from)) >= 0) n += 1;
  }
  return n;
}
