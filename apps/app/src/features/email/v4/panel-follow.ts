// What Mail v4's right panel follows when no email is open (call 159): the row under the
// keyboard cursor (j/k; hover never moves it), else the row j would land on, so the
// Contact view is only empty when the list is. While a New email is written, Contact
// shows its first To person once one is entered. A held j doesn't read every row it
// passes: the cursor-only follow settles first (the first move after a pause shows at
// once, a run of moves shows where it stops).

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { addressEmail } from "../compose";
import { entryLabel, splitEntries } from "../compose/address-list";
import type { ComposeSession } from "../compose/session";

/** How long a run of cursor moves waits before the panel follows (about a key repeat's
 *  pause: a held j shows nothing in between). */
export const FOLLOW_MS = 150;

/** The shell's word beside the cursor: whether an email is open, and the first row j
 *  would land on (null on an empty list). */
export type V4PanelFollow = { open: boolean; first: string | null };

const OPEN: V4PanelFollow = { open: true, first: null };

/** The page's half: the cursor goes to the page's `current`, the rest to the panel. */
export function useV4PanelFollow(setCurrent: (threadId: string | null) => void) {
  const [follow, setFollow] = useState<V4PanelFollow>(OPEN);
  const onCursorChange = useCallback(
    (threadId: string | null, next?: V4PanelFollow) => {
      setCurrent(threadId);
      if (next)
        setFollow((f) => (f.open === next.open && f.first === next.first ? f : { ...next }));
    },
    [setCurrent],
  );
  return { follow, onCursorChange };
}

/** The shell's half: the cursor, whether it is open, and the first row j would land on
 *  (a search's first result's conversation). */
export function useReportCursor(
  report: ((threadId: string | null, follow?: V4PanelFollow) => void) | undefined,
  found: {
    readerId: string | null;
    search: { active: boolean; threadOf(id: string | null): string | null };
  },
  ids: readonly string[],
  opened: string | null,
): void {
  const top = ids[0] ?? null;
  const first = found.search.active ? found.search.threadOf(top) : top;
  const open = opened !== null;
  const readerId = found.readerId;
  useEffect(() => {
    report?.(readerId, { open, first });
  }, [readerId, open, first, report]);
}

/**
 * The id the panel reads on. An open email shows at once; a cursor-only move after a
 * pause too, but a move within `ms` of the last one waits until the moves stop.
 */
export function useSettledId(id: string | null, defer: boolean, ms = FOLLOW_MS): string | null {
  const [shown, setShown] = useState(id);
  const changedAt = useRef(Number.NEGATIVE_INFINITY);
  const seen = useRef(id);
  useEffect(() => {
    if (seen.current === id) return;
    seen.current = id;
    const now = Date.now();
    const quiet = now - changedAt.current >= ms;
    changedAt.current = now;
    if (!defer || quiet) {
      setShown(id);
      return;
    }
    const timer = setTimeout(() => setShown(id), ms);
    return () => clearTimeout(timer);
  }, [id, defer, ms]);
  // A cleared timer (the panel went from cursor-only to open meanwhile) never strands it.
  useEffect(() => {
    if (!defer) setShown(id);
  }, [defer, id]);
  return defer ? shown : id;
}

type Person = { name: string; email: string };

/** A complete address: one @ and a dotted domain (a half-typed token isn't one). */
const COMPLETE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The first complete person in a recipient field ("Ana Ruiz <ana@…>, …"). */
export function firstPerson(raw: string): Person | null {
  for (const entry of splitEntries(raw)) {
    const email = addressEmail(entry);
    if (!COMPLETE.test(email)) continue;
    const label = entryLabel(entry);
    return { name: label.toLowerCase() === email ? "" : label, email };
  }
  return null;
}

const NO_SUBSCRIBE = () => () => {};
const NOTHING = () => null;

/** While a New email is written: its first To person (null before one is entered);
 *  undefined when no New email is open. */
export function useWritingTo(
  session: ComposeSession | null,
  /** The centre's New email (the composer's column), when one is open. */
  column: unknown,
): Person | null | undefined {
  const active = useSyncExternalStore(
    session?.subscribe ?? NO_SUBSCRIBE,
    session ? () => session.active : NOTHING,
  );
  if (!column) return undefined;
  return firstPerson(active?.to ?? "");
}

/** Which ids the panel reads: the settled open/cursor email for every view, and for
 *  Contact the To person while writing, else that email or the first row. */
export function usePanelIds(
  live: string | null,
  follow: V4PanelFollow | undefined,
  writingTo: Person | null | undefined,
) {
  const f = follow ?? OPEN;
  const threadId = useSettledId(live, !f.open);
  const writing = writingTo !== undefined;
  const contactId = writing ? null : (threadId ?? f.first);
  return { threadId, contactId, readId: threadId ?? contactId, writing };
}
