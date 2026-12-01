// Mail v4's places the engine doesn't list (specs/mail-v4.md §6, §12): the Outbox, read
// from the compose port (MV4-7), and Recently seen (MV4-9), read from this person's record
// of what they opened. The shell asks `v4PlaceRows` for a place's rows and row extras, and
// the left panel's Outbox facts; every other place reads the engine's window.

import { useEffect, useMemo, useState } from "react";

import type { MailEngine, MailThreadRow, MailView } from "@/lib/runtime.types.mail-engine";
import { useAuth } from "@/providers/auth-provider";

import type { MailRowExtras } from "./list-model";
import { seenFlag } from "./places-model";
import { readRecentlySeen } from "./recently-seen";
import type { V4OutboxState } from "./use-v4-outbox";

export type V4PlaceRows = {
  rows: MailThreadRow[];
  extras: Readonly<Record<string, MailRowExtras>>;
  loaded: boolean;
};

/** Recently seen's rows, wherever each went: the engine's `rowsFor`, else one
 *  `getThread` each (at most 20). */
async function readSeenRows(engine: MailEngine, ids: string[]): Promise<MailThreadRow[]> {
  if (ids.length === 0) return [];
  if (engine.rowsFor) return engine.rowsFor(ids);
  const threads = await Promise.all(ids.map((id) => engine.getThread(id).catch(() => null)));
  return threads.flatMap((t) => (t ? [t.row] : []));
}

/** Recently seen (g r): what you opened lately, read once as you arrive so rows never
 *  jump while you open them; each row says where it went. Null off the place. */
export function useV4Recent(a: {
  v4: boolean;
  view: MailView;
  engine: MailEngine | null;
  version: number;
}): V4PlaceRows | null {
  const { engine, version } = a;
  const enabled = a.v4 && a.view.kind === "recent";
  const { userId } = useAuth();
  const [ids, setIds] = useState<string[] | null>(null);
  const [rows, setRows] = useState<MailThreadRow[] | null>(null);
  // The list is taken when you arrive (and again on the next visit).
  useEffect(() => {
    setIds(enabled ? readRecentlySeen(userId).map((e) => e.id) : null);
    if (!enabled) setRows(null);
  }, [enabled, userId]);
  useEffect(() => {
    if (!engine || !ids) return;
    let live = true;
    void readSeenRows(engine, ids).then(
      (got) => {
        if (!live) return;
        const byId = new Map(got.map((r) => [r.threadId, r]));
        setRows(ids.flatMap((id) => byId.get(id) ?? []));
      },
      () => live && setRows([]),
    );
    return () => {
      live = false;
    };
  }, [engine, ids, version]);
  const extras = useMemo(() => {
    const out: Record<string, MailRowExtras> = {};
    for (const r of rows ?? []) {
      const place = seenFlag(r);
      if (place) out[r.threadId] = { place };
    }
    return out;
  }, [rows]);
  if (!enabled) return null;
  return { rows: rows ?? [], extras, loaded: rows !== null || !engine };
}

/** The rows and extras of a place the engine doesn't list, and the Outbox's left-panel
 *  facts (failed sends included) whenever v4 is on. */
export function v4PlaceRows(
  v4: boolean,
  box: V4OutboxState | null,
  recent: V4PlaceRows | null,
  view: MailView,
) {
  const on = v4 && box !== null;
  const outbox = on && view.kind === "outbox";
  const seen = v4 && view.kind === "recent" ? recent : null;
  return {
    rows: outbox ? box : seen,
    extras: outbox ? box.extras : (seen?.extras ?? null),
    /** The Outbox's one note above its rows while it holds a scheduled email (D11). */
    note: outbox ? (box.note ?? null) : null,
    places: on ? { outboxCount: box.place.count, outboxFailed: box.place.failed } : {},
  };
}
