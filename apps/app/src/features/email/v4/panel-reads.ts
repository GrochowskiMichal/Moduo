// The right panel's reads (MV4-5): one async read per key, and the open email's row,
// each keeping its last answer on screen while a re-read runs.

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { MailEngine, MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { MailSidePanelProps } from "../panels/side-panel";

export type Read<T> = { state: "idle" | "loading" | "ready" | "error"; value: T | null };
const IDLE: Read<never> = { state: "idle", value: null };
const LOADING: Read<never> = { state: "loading", value: null };
const FAILED: Read<never> = { state: "error", value: null };

/**
 * One async read per key. It re-runs when its source changes (Contacts loaded, a contact
 * added) or on Retry, and the last answer for the same key stays on screen meanwhile.
 */
export function useRead<T>(
  key: string | null,
  read: (() => Promise<T>) | null,
  source: unknown,
  again: number,
): Read<T> {
  const [got, setGot] = useState<{ key: string; ok: boolean; value: T | null } | null>(null);
  const run = useRef(read);
  useLayoutEffect(() => {
    run.current = read;
  });
  const has = !!read;
  useEffect(() => {
    const go = run.current;
    if (!key || !go) return;
    let gone = false;
    // The same answer again changes nothing (no redraw, so no read loop).
    const put = (ok: boolean, value: T | null) =>
      setGot((g) =>
        g && g.key === key && g.ok === ok && Object.is(g.value, value) ? g : { key, ok, value },
      );
    void go().then(
      (value) => !gone && put(true, value),
      () => !gone && put(false, null),
    );
    return () => {
      gone = true;
    };
  }, [key, has, source, again]);
  if (!key || !has) return IDLE;
  if (!got || got.key !== key) return LOADING;
  return got.ok ? { state: "ready", value: got.value } : FAILED;
}

/** The open email's row, re-read as the mail changes; the last one stays on screen while
 *  a re-read runs (the page's `rowOf` changes every render, so it rides a ref). */
export function useRow(
  threadId: string | null,
  rowOf: MailSidePanelProps["rowOf"],
  version: number,
  /** Re-read once the engine is there (a deep link opens before it is). */
  engine: MailEngine | null,
) {
  const [got, setGot] = useState<{ threadId: string; row: MailThreadRow | null } | null>(null);
  const read = useRef(rowOf);
  useLayoutEffect(() => {
    read.current = rowOf;
  });
  useEffect(() => {
    if (!threadId) return;
    let gone = false;
    void read.current(threadId).then(
      (row) => !gone && setGot({ threadId, row }),
      () => !gone && setGot({ threadId, row: null }),
    );
    return () => {
      gone = true;
    };
  }, [threadId, version, engine]);
  // Read (a row, or none for an email it can't read) versus not read yet.
  return got && got.threadId === threadId ? got : null;
}
