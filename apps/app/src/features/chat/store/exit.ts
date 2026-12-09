// What hands its pending writes to the chat store when the page hides or
// closes: a composer's draft waits 400 ms before it reaches the store, and a
// closing page has no 400 ms. The store runs these first, then writes its copy.

const flushers = new Set<() => void>();

/** Run `flush` when the page hides or closes, before the store writes its copy. */
export function onChatExit(flush: () => void): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

export function flushChatExit(): void {
  for (const flush of flushers) flush();
}
