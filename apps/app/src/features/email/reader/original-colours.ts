// Which conversations show their HTML mail in its own colours instead of on Moduo's dark
// surface (Mail v4, Mike's list 3): the reader's ⋯ menu toggles it for the conversation,
// apart from the trackers line, which is about privacy. Held for this session only.

import { useSyncExternalStore } from "react";

let shown: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

/** Whether this conversation shows its mail's own colours. */
export const originalColoursOn = (threadId: string) => shown.has(threadId);

/** Flips the conversation between its mail's own colours and Moduo's dark surface. */
export function toggleOriginalColours(threadId: string): void {
  const next = new Set(shown);
  if (next.has(threadId)) next.delete(threadId);
  else next.add(threadId);
  shown = next;
  for (const f of listeners) f();
}

export function useOriginalColours(threadId: string | null | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (threadId ? shown.has(threadId) : false),
    () => false,
  );
}
