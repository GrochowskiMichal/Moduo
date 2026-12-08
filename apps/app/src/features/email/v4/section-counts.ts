// Sections' and Cards' unread numbers from the engine's counts (Mail v4 final pass, L3):
// the list loads 200 conversations at a time, so counting loaded rows undercounts a big
// Inbox. The engine counts unread per Inbox tab; People is Personal plus your own tabs.
// "Show N more" and "Show all N" stay on the loaded rows: the engine counts unread only.

import { mailViewKey } from "@/lib/runtime.types";
import type { MailCounts, MailView } from "@/lib/runtime.types.mail-engine";

import type { V4Card, V4Item, V4Section } from "./list-model";

export type SectionUnread = Partial<Record<Exclude<V4Section, "seen">, number>>;

/** Each section's unread count for `view` (the Inbox, or one account's), null without counts. */
export function sectionUnread(counts: MailCounts | null, view: MailView): SectionUnread | null {
  if (!counts) return null;
  const by = counts.byViewKey;
  const key = (kind: "personal" | "notifications" | "newsletters") =>
    by[mailViewKey(view, { kind })] ?? 0;
  const customPrefix = `${mailViewKey(view)}|custom:`;
  const custom = Object.entries(by)
    .filter(([k]) => k.startsWith(customPrefix))
    .reduce((n, [, v]) => n + v, 0);
  return {
    people: key("personal") + custom,
    notifications: key("notifications"),
    newsletters: key("newsletters"),
  };
}

/** Section heads with the engine's unread numbers ("Seen today" keeps its own). */
export function withSectionUnread(items: V4Item[], unread: SectionUnread | null): V4Item[] {
  if (!unread) return items;
  return items.map((it) =>
    it.kind === "head" && it.section !== "seen"
      ? { ...it, unread: unread[it.section] ?? it.unread }
      : it,
  );
}

/** Cards with the engine's unread numbers. */
export function withCardUnread(cards: V4Card[] | null, unread: SectionUnread | null) {
  if (!cards || !unread) return cards;
  return cards.map((c) => ({ ...c, unread: unread[c.section] ?? c.unread }));
}
