// Mail v4's list state beside the shell's selection (specs/mail-v4.md §2): the
// items the chosen Inbox layout lists, the ids j/k walk, an opened grouped sender,
// unfolded sections and cards, and "Seen today" (conversations opened today and
// left in the inbox, read once when the list mounts so rows never jump while you
// triage; kept per person, seen-today.ts). Pure layout lives in list-model.ts; this hook only holds the state.

import { useEffect, useMemo, useState } from "react";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { useAuth } from "@/providers/auth-provider";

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
import { noteOpened } from "./recently-seen";
import { markSeen, readSeenToday } from "./seen-today";
import { unreadRows, useUnreadOnly } from "./unread-filter";
import { isStillRowId } from "./use-v4-search";

export type V4ListLayout = MailInboxLayout | "place";

export type V4List = {
  layout: V4ListLayout;
  items: V4Item[];
  cards: V4Card[] | null;
  ids: string[];
  /** The opened grouped sender, or null. */
  group: GroupedRow | null;
  /** Display → Unread only is filtering this list (the Inbox only). */
  unreadOnly: boolean;
  /** The grouped sender whose newest conversation is `threadId`. */
  groupAt(threadId: string | null): GroupedRow | null;
  openGroup(key: string | null): void;
  unfold(section: V4Section): void;
  /** Leaves the opened group and folds sections back (a tab or place change). */
  reset(): void;
  /** What a key or the bar acts on: a folded grouped sender's row stands for all its
   *  conversations (as its hover actions do); inside an opened group, each is itself. */
  expand(ids: readonly string[]): string[];
  /** Cards: a Done inside one card steps within that card's rows (they refill its three),
   *  never into the next card; null elsewhere or when the card empties. */
  within(removed: readonly string[]): string[] | null;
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
  const { enabled, layout, openId, nowMs } = args;
  // Display → Unread only (Mike's list 13), in the Inbox; Drafts, Sent and the rest list all.
  const unreadOnly = useUnreadOnly() && layout !== "place";
  const rows = useMemo(
    () => unreadRows(args.rows, openId, unreadOnly),
    [args.rows, openId, unreadOnly],
  );
  // Grouped senders fold in the Inbox only; other places list every conversation.
  const { userId } = useAuth();
  const allGrouped = useGroupedSenders(userId);
  const grouped = layout === "place" ? NO_GROUPED_SENDERS : allGrouped;
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<V4Section>>(() => new Set());
  const [seen] = useState(() => (enabled ? readSeenToday(userId, nowMs) : new Set<string>()));
  useEffect(() => {
    if (!enabled || !openId) return;
    markSeen(userId, openId, nowMs);
    // Recently seen (MV4-9): conversations only, never an Outbox email or a file.
    if (!isStillRowId(openId)) noteOpened(userId, openId, nowMs);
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
    unreadOnly,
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
    expand: (list) => (group ? [...list] : expandLeads(list, groups)),
    within: (removed) => (group ? null : cardOrder(cards, removed)),
  };
}

/** Each folded group's lead (its newest) to every conversation in it. */
export function expandLeads(
  list: readonly string[],
  groups: ReadonlyMap<string, GroupedRow>,
): string[] {
  if (groups.size === 0) return [...list];
  const byLead = new Map<string, GroupedRow>();
  for (const g of groups.values()) if (g.rows[0]) byLead.set(g.rows[0].threadId, g);
  const out = new Set<string>();
  for (const id of list) {
    const g = byLead.get(id);
    if (g) for (const r of g.rows) out.add(r.threadId);
    else out.add(id);
  }
  return [...out];
}

/** The card every removed row is in, as the order j/k walks it, while rows stay in it. */
export function cardOrder(
  cards: readonly V4Card[] | null,
  removed: readonly string[],
): string[] | null {
  if (!cards || removed.length === 0) return null;
  const card = cards.find((c) => removed.every((id) => c.ids.includes(id)));
  if (!card) return null;
  const gone = new Set(removed);
  return card.ids.some((id) => !gone.has(id)) ? card.order : null;
}
