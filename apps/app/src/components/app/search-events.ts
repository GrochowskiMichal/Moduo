// The top bar's Search (CV-19; in the top bar since LC-3): a module that has its own search surface
// claims the press (Chat opens Chat's Search); anywhere else it opens ⌘K.
// The newest claimant wins, and a module claims only while it is mounted. While
// its search is open the bar shows Search as on (Mail v4, 49 a).

import { useSyncExternalStore } from "react";

type SearchHandler = () => boolean;

const handlers: SearchHandler[] = [];

/** Claim the top bar's Search while mounted; return true when handled. */
export function onSearchRequest(handler: SearchHandler): () => void {
  handlers.push(handler);
  return () => {
    const i = handlers.lastIndexOf(handler);
    if (i >= 0) handlers.splice(i, 1);
  };
}

/** Ask the mounted module to open its search; false when none did. */
export function requestModuleSearch(): boolean {
  for (let i = handlers.length - 1; i >= 0; i -= 1) {
    if (handlers[i]?.()) return true;
  }
  return false;
}

let on = false;
const watchers = new Set<() => void>();

/** The mounted module's search is open (or closed): the bar's Search reads on. */
export function setModuleSearchOn(next: boolean): void {
  if (on === next) return;
  on = next;
  for (const w of watchers) w();
}

export function useModuleSearchOn(): boolean {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => on,
    () => false,
  );
}
