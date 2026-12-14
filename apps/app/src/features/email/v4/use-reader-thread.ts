// The v4 reader's conversation and its read-ahead (specs/mail-v4.md §3, 40 a, AC24):
// conversations already read are kept per engine, so the open one shows at once and
// re-reads behind; once it's open, the next and previous are read too, and the engine
// is asked to download their bodies first (`readAhead`, optional), so j never shows a
// loading body. Without `readAhead` the engine's own order applies (opened, then the
// rows on screen) and only the reads are ahead.

import { useEffect, useState } from "react";

import type { MailEngine, MailThread } from "@/lib/runtime.types.mail-engine";

type Entry = { version: number; thread: MailThread };

/** Conversations kept per engine: enough for a triage run, then the oldest go. */
const KEEP = 40;
const caches = new WeakMap<MailEngine, Map<string, Entry>>();

function cacheOf(engine: MailEngine): Map<string, Entry> {
  let c = caches.get(engine);
  if (!c) {
    c = new Map();
    caches.set(engine, c);
  }
  return c;
}

function keep(cache: Map<string, Entry>, id: string, entry: Entry) {
  cache.delete(id);
  cache.set(id, entry);
  while (cache.size > KEEP) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** True while every body in it is here (or failed): nothing to show a skeleton for. */
const settled = (t: MailThread) => t.messages.every((m) => m.bodyState === "full" || m.bodyError);

export function useReaderThread(
  engine: MailEngine | null,
  threadId: string | null,
  version: number,
  ahead: readonly (string | null)[],
) {
  const [got, setGot] = useState<{ key: string; thread: MailThread | null } | null>(null);
  const key = `${threadId}:${version}`;
  const cached = engine && threadId ? cacheOf(engine).get(threadId) : undefined;

  useEffect(() => {
    if (!engine || !threadId) return;
    let gone = false;
    void engine.getThread(threadId).then(
      (thread) => {
        if (thread) keep(cacheOf(engine), threadId, { version, thread });
        if (!gone) setGot({ key, thread });
      },
      () => {
        if (!gone) setGot({ key, thread: null });
      },
    );
    return () => {
      gone = true;
    };
  }, [engine, threadId, key, version]);

  const fresh = got?.key === key ? got.thread : undefined;
  const thread =
    fresh !== undefined ? fresh : cached?.thread.row.threadId === threadId ? cached.thread : null;
  const loading = fresh === undefined && !cached;
  const openId = thread?.row.threadId ?? null;
  const [a, b] = ahead;

  // Read ahead once the open one is here: the bodies first, then the conversations.
  useEffect(() => {
    if (!engine || !openId) return;
    const ids = [a, b].filter((x): x is string => !!x && x !== openId);
    if (ids.length === 0) return;
    const cache = cacheOf(engine);
    const need = ids.filter((id) => {
      const c = cache.get(id);
      return !c || !settled(c.thread);
    });
    if (need.length === 0) return;
    let gone = false;
    void (async () => {
      await engine.readAhead?.(need).catch(() => {});
      for (const id of need) {
        if (gone) return;
        const t = await engine.getThread(id).catch(() => null);
        if (t) keep(cache, id, { version, thread: t });
      }
    })();
    return () => {
      gone = true;
    };
  }, [engine, openId, a, b, version]);

  return { thread, loading };
}
