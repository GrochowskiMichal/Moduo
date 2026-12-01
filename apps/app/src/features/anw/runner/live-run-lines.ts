// Which thread messages are the progress line of a run live on this computer
// (ANW-17): all the chat stream needs to decide whether to offer Watch. The
// run store (`run-store.ts`, lazy, with each run's lines) keeps it current.
// In the first-load chunk through the chat stream: keep it tiny.

import { useSyncExternalStore } from "react";

const byMessage = new Map<string, string>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export const liveRunLines = {
  set(messageId: string, runId: string) {
    byMessage.set(messageId, runId);
    emit();
  },
  /** The run ended: its line offers Watch no more. */
  remove(runId: string) {
    for (const [m, r] of byMessage) if (r === runId) byMessage.delete(m);
    emit();
  },
  get(messageId: string): string | null {
    return byMessage.get(messageId) ?? null;
  },
  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  clear() {
    byMessage.clear();
    emit();
  },
};

/** The live run of this computer whose progress line is this message, or null. */
export function useLiveRunFor(messageId: string): string | null {
  return useSyncExternalStore(
    liveRunLines.subscribe,
    () => liveRunLines.get(messageId),
    () => null,
  );
}
