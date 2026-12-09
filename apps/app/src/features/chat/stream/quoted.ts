// A reply's quote line for an original that isn't loaded (chat fixes D, U17):
// the stream draws a stub that keeps the quote's height ("Replying to an
// earlier message") and asks for every missing original in one batch, so the
// quote fills in without a jump. Fetched originals stay in the session's
// cache (`sessionResources`), never in the window's rows (they'd change what
// the stream draws), and go with it when the signed-in person changes: a
// batch that started before that is dropped when it answers. One that can't
// be read (deleted, out of reach) stays a stub. A held original is read again
// when the window next changes after a minute, so a later edit or delete shows.

import { useEffect } from "react";

import { sessionResources, useResource } from "@/lib/resource-cache";
import { getRuntime } from "@/lib/runtime";

import type { ChatMessage, ChatRuntime } from "../model";

/** The session's generation: a new object after every clear (a change of person). */
const GENERATION = "chat:quotes:generation";
/** Bumped as each batch lands, so the stream redraws. */
const VERSION = "chat:quotes:version";
const rowKey = (id: string) => `chat:quote:${id}`;
/** A failed batch is asked once more after this. */
const RETRY_MS = 5_000;

/** A fetched original, or null: asked for and not readable. */
type Held = { row: ChatMessage | null; at: number };

/** A held original is read again after this (an edit or delete since shows then). */
const FRESH_MS = 60_000;
const fresh = (h: Held | undefined) => !!h && Date.now() - h.at < FRESH_MS;

function generation(): object {
  const held = sessionResources.peek<object>(GENERATION).data;
  if (held) return held;
  const fresh = {};
  sessionResources.set(GENERATION, fresh);
  return fresh;
}

/** Ids on their way, with the generation that asked. */
const asking = new Map<string, object>();

function held(id: string): Held | undefined {
  return sessionResources.peek<Held>(rowKey(id)).data;
}

/** Ask for these originals in one request (the ones not held or on their way). */
export function fetchQuoted(
  chat: ChatRuntime,
  ids: readonly string[],
  retry = true,
): Promise<void> {
  const gen = generation();
  const want = [...new Set(ids)].filter((id) => !fresh(held(id)) && asking.get(id) !== gen);
  if (want.length === 0) return Promise.resolve();
  for (const id of want) asking.set(id, gen);
  return chat.messages(want).then((res) => {
    for (const id of want) if (asking.get(id) === gen) asking.delete(id);
    // The person changed while it was on its way: not theirs to see.
    if (sessionResources.peek<object>(GENERATION).data !== gen) return;
    // A failed request leaves them unasked: asked once more in a moment (then
    // again on the next window change), never in a loop.
    if (res.error) {
      if (!retry) return;
      setTimeout(() => void fetchQuoted(chat, want, false), RETRY_MS);
      return;
    }
    const got = new Map(res.data.map((m) => [m.id, m]));
    const at = Date.now();
    for (const id of want) sessionResources.set<Held>(rowKey(id), { row: got.get(id) ?? null, at });
    sessionResources.set(VERSION, {});
  });
}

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
  // Redraw as batches land (and when the session's cache is cleared).
  useResource(VERSION);
  const missing = rows
    .flatMap((m) => (m.replyToId && !rowById(m.replyToId) ? [m.replyToId] : []))
    .sort()
    .join(",");
  useEffect(() => {
    if (chat && missing) void fetchQuoted(chat, missing.split(","));
  }, [chat, missing]);
  return (id) => rowById(id) ?? held(id)?.row ?? undefined;
}
