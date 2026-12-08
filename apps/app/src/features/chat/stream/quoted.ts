// A reply's quote line for an original that isn't loaded (chat fixes D, U17):
// the stream draws a stub that keeps the quote's height ("Replying to an
// earlier message") and asks for every missing original in one batch, so the
// quote fills in without a jump. Fetched originals stay here, never in the
// window's rows (they'd change what the stream draws). One that can't be read
// (deleted, out of reach) stays a stub; nothing asks for it again.

import { useEffect, useSyncExternalStore } from "react";

import { getRuntime } from "@/lib/runtime";

import type { ChatMessage, ChatRuntime } from "../model";

type Cache = {
  /** A fetched original, or null: asked for and not readable. */
  rows: Map<string, ChatMessage | null>;
  asking: Set<string>;
  listeners: Set<() => void>;
  version: number;
  subscribe: (fn: () => void) => () => void;
};

const caches = new WeakMap<ChatRuntime, Cache>();
/** Originals kept per runtime; the oldest go first. */
const KEEP = 500;

function cacheFor(chat: ChatRuntime): Cache {
  let c = caches.get(chat);
  if (!c) {
    const listeners = new Set<() => void>();
    c = {
      rows: new Map(),
      asking: new Set(),
      listeners,
      version: 0,
      subscribe: (fn) => {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
    };
    caches.set(chat, c);
  }
  return c;
}

/** Ask for these originals in one request (the ones not held or on their way). */
export function fetchQuoted(chat: ChatRuntime, ids: readonly string[]): Promise<void> {
  const c = cacheFor(chat);
  const want = [...new Set(ids)].filter((id) => !c.rows.has(id) && !c.asking.has(id));
  if (want.length === 0) return Promise.resolve();
  for (const id of want) c.asking.add(id);
  return chat.messages(want).then((res) => {
    for (const id of want) c.asking.delete(id);
    // A failed request leaves them unasked: the next window change asks again.
    if (res.error) return;
    const got = new Map(res.data.map((m) => [m.id, m]));
    for (const id of want) c.rows.set(id, got.get(id) ?? null);
    while (c.rows.size > KEEP) {
      const oldest = c.rows.keys().next().value;
      if (oldest === undefined) break;
      c.rows.delete(oldest);
    }
    c.version += 1;
    for (const fn of c.listeners) fn();
  });
}

/** Tests only. */
export function forgetQuoted(chat: ChatRuntime): void {
  caches.delete(chat);
}

const noSubscribe = () => () => {};

/**
 * The quote lookup the stream draws with: a held row (`rowById`), else a
 * fetched original. The window's replies whose originals are neither are
 * asked for in one batch.
 */
export function useQuoted(
  rows: readonly ChatMessage[],
  rowById: (id: string) => ChatMessage | undefined,
): (id: string) => ChatMessage | undefined {
  const chat = getRuntime()?.chat ?? null;
  const c = chat ? cacheFor(chat) : null;
  // The snapshot is the cache's version, so a fetch landing redraws the rows.
  useSyncExternalStore(
    c?.subscribe ?? noSubscribe,
    () => c?.version ?? 0,
    () => c?.version ?? 0,
  );
  const missing = rows
    .flatMap((m) => (m.replyToId && !rowById(m.replyToId) ? [m.replyToId] : []))
    .sort()
    .join(",");
  useEffect(() => {
    if (chat && missing) void fetchQuoted(chat, missing.split(","));
  }, [chat, missing]);
  return (id) => rowById(id) ?? c?.rows.get(id) ?? undefined;
}
