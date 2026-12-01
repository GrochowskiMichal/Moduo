// What Mail v4's list draws (specs/mail-v4.md §2), as pure functions so every
// layout and row case is tested without a DOM: the row's name line, its date
// slot, its flags and spoken name, and the items each Inbox layout lists (Tabs
// and Simple list: rows with grouped senders folded; Sections: People,
// Notifications, Newsletters and "Seen today", folding past 50; Cards: the top
// three of each).

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import {
  counterpart,
  formatRowTime,
  stripSubject,
  upcoming,
  upcomingDay,
} from "../ui/mail-row-model";
import {
  foldGroupedSenders,
  type GroupedRow,
  type GroupedSenders,
} from "../views/newsletter-groups";
import { lateShort } from "./outbox-model";

/** What a row shows beside the engine's facts: the work and calendar bits (Tasks,
 *  Calendar and the agents feed them; the v4 fixture stands in, `use-row-extras.ts`). */
export type MailRowExtras = {
  /** An open task made from this email, and its due day (YYYY-MM-DD) or null. */
  task?: { due: string | null };
  /** A reply came after the task was made. */
  newReply?: boolean;
  /** "Assigned to Tomasz": the teammate's first name. */
  assignedTo?: string;
  /** Written by an agent. */
  agentDraft?: boolean;
  /** The attachment's kind as the row names it ("PDF"). */
  attachment?: string;
  /** The invite's start. */
  inviteAtMs?: number;
  /** A grouped sender's one-line summary ("4 updates: 2 deploy previews, …"). */
  groupSummary?: string;
  /** Mail v4 Outbox (MV4-7): the row's name ("To Ana Ruiz"), date slot and line. */
  who?: string;
  when?: string;
  snippet?: string;
  /** "Sends Mon 1 Dec, 9:00", or "Couldn't send at 9:00" in amber. */
  outbox?: { text: string; tone: "warn" | null };
  /** Not a conversation (an Outbox email): no hover actions, picking or dragging. */
  still?: boolean;
  /** Mail v4 places (MV4-9): the place's own chip ("Back tomorrow 9:00", "Remind Thu",
   *  "Done at 10:51, in Archive"), drawn after the work flags. */
  place?: { id: V4PlaceFlagId; text: string; hot?: boolean };
  /** Sent: a "Send again" chip that opens a copy as a new draft. */
  sendAgain?: boolean;
  /** New senders: the address beside the name, and Allow y and Block b in the slot. */
  screen?: { address: string };
};

export type V4PlaceFlagId = "back" | "followup" | "done" | "in" | "moved";

export type V4FlagId =
  | "task"
  | "reply"
  | "assigned"
  | "attachment"
  | "invite"
  | "agent"
  | "grouped"
  | "sends"
  | "failed"
  | "late"
  | "send-again"
  | V4PlaceFlagId;

/** A flag under the snippet; `hot` ones (a new reply, an agent's draft) read stronger,
 *  `warn` ones (a send that failed) in amber. */
export type V4Flag = { id: V4FlagId; text: string; hot?: boolean; warn?: boolean };

const displayName = (s: { name: string; email: string }) =>
  s.name.trim() || s.email.split("@")[0] || s.email;

/** More people than this (you aside) read as "Newest, Next +N". */
const NAMES_BEFORE_PLUS = 3;

/**
 * The row's name: the newest person in the conversation who isn't you (as drawn,
 * "Ana Ruiz", never the whole chain). A big conversation names the two newest and
 * counts the rest: "Dana Whitfield, Alexandra Konstantinidou-Whitfield +38".
 */
export function v4Who(row: MailThreadRow, self: ReadonlySet<string>): string {
  const others = row.senders.filter((s) => !self.has(s.email.trim().toLowerCase()));
  if (others.length > NAMES_BEFORE_PLUS) {
    const newest = [...others].reverse();
    return `${displayName(newest[0]!)}, ${displayName(newest[1]!)} +${others.length - 2}`;
  }
  const who = counterpart(row, self) ?? row.senders[row.senders.length - 1];
  return who ? displayName(who) : "(no sender)";
}

/** The person whose initials the avatar shows: someone else in it, else whom you wrote
 *  to (Sent, Drafts, Follow-ups; MV4-9), else the newest sender. */
export function v4Person(row: MailThreadRow, self: ReadonlySet<string>) {
  return (
    counterpart(row, self) ??
    row.to?.[0] ??
    row.senders[row.senders.length - 1] ?? { name: "", email: "" }
  );
}

/** The subject as the row shows it (no Re:/Fwd:). */
export const v4Subject = (row: MailThreadRow) => stripSubject(row.subject) || "(no subject)";

/** The date slot: the time today, a weekday this week, then the date. */
export const v4When = (row: MailThreadRow, nowMs: number) => formatRowTime(row.lastDateMs, nowMs);

/** A local YYYY-MM-DD day as a timestamp at its start. */
function dayMs(day: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

/** A place's own chips, after the work flags (MV4-9): Send again, then the place's. */
function placeFlags(extras: MailRowExtras | undefined): V4Flag[] {
  const out: V4Flag[] = [];
  if (extras?.sendAgain) out.push({ id: "send-again", text: "Send again" });
  const place = extras?.place;
  if (place) out.push({ id: place.id, text: place.text, hot: place.hot });
  return out;
}

/** The row's flags in the drawn order: task, new reply, assignee, file, invite, agent, group. */
export function v4Flags(
  row: MailThreadRow,
  extras: MailRowExtras | undefined,
  nowMs: number,
  groupCount = 0,
): V4Flag[] {
  const out: V4Flag[] = [];
  // An Outbox email: when it sends, or that it couldn't (MV4-7).
  const box = extras?.outbox;
  if (box) out.push({ id: box.tone ? "failed" : "sends", text: box.text, warn: !!box.tone });
  // You scheduled it and it went out late (#sent-late).
  if (row.sentLate) out.push({ id: "late", text: lateShort(row.sentLate) });
  const due = extras?.task?.due ? dayMs(extras.task.due) : null;
  if (extras?.task) {
    const text = due === null ? "Task" : `Task due ${upcomingDay(due, nowMs)}`;
    out.push({ id: "task", text });
  }
  if (extras?.newReply) out.push({ id: "reply", text: "New reply", hot: true });
  if (extras?.assignedTo) out.push({ id: "assigned", text: `Assigned to ${extras.assignedTo}` });
  if (row.hasAttachments) out.push({ id: "attachment", text: extras?.attachment ?? "Attachment" });
  if (extras?.inviteAtMs !== undefined)
    out.push({ id: "invite", text: upcoming(extras.inviteAtMs, nowMs) });
  return [...out, ...agentAndGroup(row, extras, groupCount), ...placeFlags(extras)];
}

/** An agent's unsent draft in it (the engine's row, MV4-11; the fixture's extras), then
 *  a grouped sender's count. */
function agentAndGroup(
  row: MailThreadRow,
  extras: MailRowExtras | undefined,
  groupCount: number,
): V4Flag[] {
  const out: V4Flag[] = [];
  if (row.agentDraftBy || extras?.agentDraft)
    out.push({ id: "agent", text: "Agent draft", hot: true });
  if (groupCount > 1) out.push({ id: "grouped", text: `${groupCount} grouped` });
  return out;
}

/**
 * What a screen reader hears for a row, the parts with commas (AC70, B6):
 * "Ana Ruiz, unread, 4 messages, 10:42, Spring campaign: …, Task due Fri, Northwind Studio".
 */
export function v4SpokenName(parts: {
  who: string;
  row: MailThreadRow;
  when: string;
  subject: string;
  flags: readonly V4Flag[];
  account?: string | null;
  picked?: boolean;
}): string {
  const { row } = parts;
  return [
    parts.who,
    parts.picked ? "selected" : null,
    row.unread ? "unread" : null,
    row.messageCount > 1 ? `${row.messageCount} messages` : null,
    parts.when,
    parts.subject,
    ...parts.flags.map((f) => f.text),
    parts.account ?? null,
  ]
    .filter(Boolean)
    .join(", ");
}

// ── Layout items ────────────────────────────────────────────────────────────

export type V4Section = "people" | "notifications" | "newsletters" | "seen";

export const V4_SECTION_LABELS: Record<V4Section, string> = {
  people: "People",
  notifications: "Notifications",
  newsletters: "Newsletters",
  seen: "Seen today",
};

/** The section a row belongs to (the classifier's tab; your tabs are People's). */
export function rowSection(row: MailThreadRow): Exclude<V4Section, "seen"> {
  if (row.tab === "notifications") return "notifications";
  if (row.tab === "newsletters") return "newsletters";
  return "people";
}

/** A section folds past this many rows (spec §2, A). */
export const SECTION_FOLD_AT = 50;

export type V4Item =
  | { kind: "row"; key: string; row: MailThreadRow; section: V4Section | null }
  | { kind: "group"; key: string; group: GroupedRow; section: V4Section | null }
  /** A section's header: its unread count and every id "Done all" takes. */
  | { kind: "head"; key: string; section: V4Section; unread: number; ids: string[] }
  /** "Show 305 more in People". */
  | { kind: "more"; key: string; section: V4Section; count: number }
  /** "3 read and left in the inbox, folded". */
  | { kind: "seen"; key: string; count: number }
  /** Search's long results by month (MV4-8): "November 2025 41". */
  | { kind: "month"; key: string; label: string; count: number };

const ids = (rows: readonly MailThreadRow[]) => rows.map((r) => r.threadId);

function folded(
  rows: readonly MailThreadRow[],
  grouped: GroupedSenders,
  section: V4Section | null,
): V4Item[] {
  return foldGroupedSenders(rows, grouped).map((f) =>
    f.kind === "row"
      ? { kind: "row", key: f.row.threadId, row: f.row, section }
      : { kind: "group", key: `group:${f.group.key}`, group: f.group, section },
  );
}

/** Tabs and Simple list: the rows, grouped senders folded. */
export function buildListItems(rows: readonly MailThreadRow[], grouped: GroupedSenders): V4Item[] {
  return folded(rows, grouped, null);
}

export type SectionOptions = {
  /** Conversations opened today and left in the inbox: they sit in "Seen today". */
  seen: ReadonlySet<string>;
  /** Sections unfolded past 50 ("Show N more"), and "seen" once unfolded. */
  open: ReadonlySet<V4Section>;
};

/** Sections: People, Notifications, Newsletters, then "Seen today" folded. */
export function buildSectionItems(
  rows: readonly MailThreadRow[],
  grouped: GroupedSenders,
  opts: SectionOptions,
): V4Item[] {
  const out: V4Item[] = [];
  const seen = rows.filter((r) => opts.seen.has(r.threadId) && !r.unread);
  const seenIds = new Set(ids(seen));
  for (const section of ["people", "notifications", "newsletters"] as const) {
    const mine = rows.filter((r) => !seenIds.has(r.threadId) && rowSection(r) === section);
    if (mine.length === 0) continue;
    const unread = mine.filter((r) => r.unread).length;
    out.push({ kind: "head", key: `head:${section}`, section, unread, ids: ids(mine) });
    const items = folded(mine, grouped, section);
    const cut = opts.open.has(section) ? items.length : SECTION_FOLD_AT;
    out.push(...items.slice(0, cut));
    if (items.length > cut) {
      const hidden = items
        .slice(cut)
        .reduce((n, it) => n + (it.kind === "group" ? it.group.rows.length : 1), 0);
      out.push({ kind: "more", key: `more:${section}`, section, count: hidden });
    }
  }
  if (seen.length > 0) {
    out.push({ kind: "head", key: "head:seen", section: "seen", unread: 0, ids: [] });
    if (opts.open.has("seen")) out.push(...folded(seen, grouped, "seen"));
    else out.push({ kind: "seen", key: "seen", count: seen.length });
  }
  return out;
}

export type V4Card = {
  section: Exclude<V4Section, "seen">;
  unread: number;
  total: number;
  /** Every id "Done all" takes. */
  ids: string[];
  /** The rows shown: the top three, or all once "Show all" was pressed. */
  items: V4Item[];
  /** Every row j/k would walk in the card, shown or not: a Done steps within it. */
  order: string[];
};

/** Cards: People, Notifications, Newsletters, each with its top three (Dense too). */
export function buildCards(
  rows: readonly MailThreadRow[],
  grouped: GroupedSenders,
  open: ReadonlySet<V4Section>,
): V4Card[] {
  const out: V4Card[] = [];
  for (const section of ["people", "notifications", "newsletters"] as const) {
    const mine = rows.filter((r) => rowSection(r) === section);
    if (mine.length === 0) continue;
    const items = folded(mine, grouped, section);
    out.push({
      section,
      unread: mine.filter((r) => r.unread).length,
      total: mine.length,
      ids: ids(mine),
      items: open.has(section) ? items : items.slice(0, 3),
      order: v4NavigableIds(items),
    });
  }
  return out;
}

/** The thread an item stands for when the cursor is on it (a group: its newest). */
export function itemThread(item: V4Item): string | null {
  if (item.kind === "row") return item.row.threadId;
  if (item.kind === "group") return item.group.rows[0]?.threadId ?? null;
  return null;
}

/** The ids j/k walk, in list order. */
export function v4NavigableIds(items: readonly V4Item[]): string[] {
  const out: string[] = [];
  for (const it of items) {
    const id = itemThread(it);
    if (id) out.push(id);
  }
  return out;
}

/** The section the cursor's row sits in (⇧E's "Done all" there). */
export function sectionOf(items: readonly V4Item[], cursor: string | null): V4Item | null {
  if (!cursor) return null;
  let head: V4Item | null = null;
  for (const it of items) {
    if (it.kind === "head") head = it;
    else if (itemThread(it) === cursor) return head;
  }
  return null;
}

/** Each section's first row, in list order (a folded "Seen today" has none). */
function sectionStarts(items: readonly V4Item[]): { section: V4Section; first: string }[] {
  const out: { section: V4Section; first: string }[] = [];
  for (const it of items) {
    if (it.kind !== "row" && it.kind !== "group") continue;
    const id = itemThread(it);
    if (!id || !it.section || out.some((s) => s.section === it.section)) continue;
    out.push({ section: it.section, first: id });
  }
  return out;
}

/** `[` / `]` in Sections and Cards: the next or previous section's first row, round the
 *  end as the tabs go; null when the list has no sections. */
export function sectionStep(
  items: readonly V4Item[],
  cursor: string | null,
  delta: 1 | -1,
): string | null {
  const starts = sectionStarts(items);
  if (starts.length === 0) return null;
  const at = items.find((it) => itemThread(it) === cursor);
  const here = at && (at.kind === "row" || at.kind === "group") ? at.section : null;
  const i = starts.findIndex((s) => s.section === here);
  const from = i < 0 ? (delta > 0 ? -1 : 0) : i;
  const n = starts.length;
  return starts[(((from + delta) % n) + n) % n]!.first;
}

/** `g p` `g n` `g v` in Sections and Cards: that section's first row, null without one. */
export function sectionFirst(items: readonly V4Item[], section: V4Section): string | null {
  return sectionStarts(items).find((s) => s.section === section)?.first ?? null;
}
