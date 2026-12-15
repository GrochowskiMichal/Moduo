// Display → Show → Unread only (Mike's list 13, the quick read/unread filter Apple Mail
// has): the list keeps its unread conversations, and the one open stays until you move
// on. Held for this session, as a filter you reach for, not a setting.

import { useSyncExternalStore } from "react";

let on = false;
const listeners = new Set<() => void>();

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

export function setUnreadOnly(next: boolean): void {
  if (next === on) return;
  on = next;
  for (const f of listeners) f();
}

export const unreadOnlyNow = () => on;

export function useUnreadOnly(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => on,
    () => false,
  );
}

/** The rows the list shows: unread ones, and the open one, while the filter is on. */
export function unreadRows<R extends { unread: boolean; threadId: string }>(
  rows: readonly R[],
  openId: string | null,
  filter: boolean,
): readonly R[] {
  if (!filter) return rows;
  return rows.filter((r) => r.unread || r.threadId === openId);
}
