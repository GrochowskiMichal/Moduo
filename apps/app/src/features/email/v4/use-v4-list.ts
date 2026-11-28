// Mail v4's list state beside the shell's selection (specs/mail-v4.md §2): the
// items the chosen Inbox layout lists, the ids j/k walk, an opened grouped sender,
// unfolded sections and cards, and "Seen today" (conversations opened today and
// left in the inbox, read once when the list mounts so rows never jump while you
// triage). Pure layout lives in list-model.ts; this hook only holds the state.

import { useEffect, useMemo, useState } from "react";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { MailInboxLayout } from "../engine/behavior";
import {
  foldGroupedSenders,
  type GroupedRow,
  NO_GROUPED_SENDERS,
} from "../views/newsletter-groups";
import { useGroupedSenders } from "./grouped-senders";
import {
  buildCards,
  buildListItems,
  buildSectionItems,
  type V4Card,
  type V4Item,
  v4NavigableIds,
  type V4Section,
} from "./list-model";

const SEEN_KEY = "moduo:mail:seen-today";

function today(nowMs: number) {
  return new Date(nowMs).toDateString();
}

/** The conversations opened today on this device. */
export function readSeenToday(nowMs: number): Set<string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? "null") as {
      day?: string;
      ids?: unknown;
    } | null;
    if (raw?.day !== today(nowMs) || !Array.isArray(raw.ids)) return new Set();
    return new Set(raw.ids.filter((x): x is string => typeof x === "string"));
  } catch {
    return new Set();
  }
}

function markSeen(id: string, nowMs: number) {
  const ids = readSeenToday(nowMs);
  if (ids.has(id)) return;
  ids.add(id);
  try {
    window.localStorage.setItem(
      SEEN_KEY,
      JSON.stringify({ day: today(nowMs), ids: [...ids].slice(-500) }),
    );
  } catch {
    /* storage disabled: nothing remembered */
  }
}

export type V4ListLayout = MailInboxLayout | "place";

export type V4List = {
  layout: V4ListLayout;
  items: V4Item[];
  cards: V4Card[] | null;
  ids: string[];
  /** The opened grouped sender, or null. */
  group: GroupedRow | null;
  /** The grouped sender whose newest conversation is `threadId`. */
  groupAt(threadId: string | null): GroupedRow | null;
  openGroup(key: string | null): void;
  unfold(section: V4Section): void;
  /** Leaves the opened group and folds sections back (a tab or place change). */
  reset(): void;
};

export function useV4List(args: {
  enabled: boolean;
  rows: readonly MailThreadRow[];
  /** The Inbox's layout; outside the Inbox every place is a plain list. */
  layout: V4ListLayout;
  /** The conversation open now (it joins "Seen today" for the next visit). */
  openId: string | null;
  nowMs: number;
}): V4List {
  const { enabled, rows, layout, openId, nowMs } = args;
  // Grouped senders fold in the Inbox only; other places list every conversation.
  const allGrouped = useGroupedSenders();
  const grouped = layout === "place" ? NO_GROUPED_SENDERS : allGrouped;
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<V4Section>>(() => new Set());
  const [seen] = useState(() => (enabled ? readSeenToday(nowMs) : new Set<string>()));
  useEffect(() => {
    if (enabled && openId) markSeen(openId, nowMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, openId]);

  const groups = useMemo(() => {
    const out = new Map<string, GroupedRow>();
    if (!enabled) return out;
    for (const f of foldGroupedSenders(rows, grouped))
      if (f.kind === "group") out.set(f.group.key, f.group);
    return out;
  }, [enabled, rows, grouped]);
  const group = groupKey ? (groups.get(groupKey) ?? null) : null;

  const { items, cards } = useMemo((): { items: V4Item[]; cards: V4Card[] | null } => {
    if (!enabled) return { items: [], cards: null };
    if (group)
      return {
        items: group.rows.map((row) => ({ kind: "row", key: row.threadId, row, section: null })),
        cards: null,
      };
    if (layout === "sections")
      return { items: buildSectionItems(rows, grouped, { seen, open }), cards: null };
    if (layout === "cards") {
      const c = buildCards(rows, grouped, open);
      return { items: c.flatMap((card) => card.items), cards: c };
    }
    return { items: buildListItems(rows, grouped), cards: null };
  }, [enabled, group, layout, rows, grouped, seen, open]);
  const ids = useMemo(() => v4NavigableIds(items), [items]);

  return {
    layout,
    items,
    cards,
    ids,
    group,
    groupAt: (threadId) => {
      if (!threadId) return null;
      for (const g of groups.values()) if (g.rows[0]?.threadId === threadId) return g;
      return null;
    },
    openGroup: setGroupKey,
    unfold: (section) => setOpen((s) => new Set([...s, section])),
    reset: () => {
      setGroupKey(null);
      setOpen((s) => (s.size > 0 ? new Set() : s));
    },
  };
}
