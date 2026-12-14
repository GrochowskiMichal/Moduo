// Chat timeline — pure list maths (specs/chat.md §Conversation).
//
// Messages are kept oldest→newest. Realtime, optimistic sends and paging all
// funnel through `upsertMessage` / `mergeMessages`, so ordering + dedupe live in
// one tested place. `buildTimeline` turns the list into render rows: day
// dividers, the "New" marker at the read mark, and author grouping.

import type { ChatChannel, ChatKey, ChatMessage, ChatPerson } from "./model";
import { compareKeys, keyOf } from "./store/keys";

/** Consecutive messages by one author within this window collapse together. */
export const GROUP_WINDOW_MS = 5 * 60 * 1000;

export function compareMessages(a: ChatMessage, b: ChatMessage): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Insert or replace one message. An optimistic row (matched by clientId) is
 * replaced by its confirmed twin; an older realtime echo never overwrites a
 * newer local state of the same row unless it carries edits/reactions.
 */
export function upsertMessage(list: ChatMessage[], msg: ChatMessage): ChatMessage[] {
  const idx = list.findIndex(
    (m) => m.id === msg.id || (msg.clientId !== null && m.clientId === msg.clientId),
  );
  if (idx >= 0) {
    const next = list.slice();
    next[idx] = { ...msg, pending: false, failed: false };
    // createdAt can move when the server stamps an optimistic row — re-sort.
    return next.sort(compareMessages);
  }
  // Fast path: appending the newest message.
  const last = list[list.length - 1];
  if (!last || compareMessages(last, msg) <= 0) return [...list, msg];
  return [...list, msg].sort(compareMessages);
}

/** Merge a page (any order) into the list, deduping by id. */
export function mergeMessages(list: ChatMessage[], page: ChatMessage[]): ChatMessage[] {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of page) {
    const existing = byId.get(m.id);
    // Keep a local optimistic flag off a confirmed row.
    byId.set(m.id, existing ? { ...existing, ...m, pending: false, failed: false } : m);
  }
  return [...byId.values()].sort(compareMessages);
}

export type TimelineRow =
  | { kind: "day"; key: string; date: string }
  | { kind: "new"; key: string }
  | { kind: "message"; key: string; message: ChatMessage; grouped: boolean };

function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/**
 * Render rows. `lastReadAt` places the "New" marker before the first message
 * from someone else after the read mark (never before your own).
 */
export function buildTimeline(
  messages: ChatMessage[],
  opts: { lastReadAt?: string | null; selfId?: string | null } = {},
): TimelineRow[] {
  const rows: TimelineRow[] = [];
  let prev: ChatMessage | null = null;
  let newPlaced = false;
  for (const m of messages) {
    const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
    if (newDay) rows.push({ kind: "day", key: `day:${dayKey(m.createdAt)}`, date: m.createdAt });

    let markNew = false;
    if (
      !newPlaced &&
      opts.lastReadAt &&
      m.createdAt > opts.lastReadAt &&
      // A post through your key (CV-21) is new to you.
      (m.authorId !== opts.selfId || m.authorKind === "api_key") &&
      !m.pending
    ) {
      rows.push({ kind: "new", key: "new" });
      newPlaced = true;
      markNew = true;
    }

    const grouped =
      !!prev &&
      !newDay &&
      !markNew &&
      !prev.deletedAt &&
      !m.deletedAt &&
      prev.authorId === m.authorId &&
      // Two different apps both have authorId null — never merge them.
      prev.authorKind === m.authorKind &&
      prev.authorLabel === m.authorLabel &&
      prev.replyCount === 0 &&
      Date.parse(m.createdAt) - Date.parse(prev.createdAt) < GROUP_WINDOW_MS;

    rows.push({ kind: "message", key: m.clientId ?? m.id, message: m, grouped });
    prev = m;
  }
  return rows;
}

// ── Chat v2's stream (CV-7a) ────────────────────────────────────────────────
//
// `buildStream` turns a store window (`ChatWindow.rows`, oldest first) into the
// rows `MessageStream` draws: centred day separators, the "New" pill at the
// read mark, message rows that know whether they start a new person (24/20/16
// px above) or continue one (6 px), event lines, and "Deleted message" for a
// deleted message that still has replies. Keys are ids, so a row keeps its
// measured height across renders (the measurement cache).

export type StreamItem =
  | { type: "day"; key: string; at: string }
  | { type: "new"; key: "new" }
  | {
      type: "message";
      key: string;
      message: ChatMessage;
      first: boolean;
      /**
       * A reply in a run of replies to the same message (call 6): only the
       * run's first draws the quote; this one draws a small "↳ Name" link.
       */
      inRun?: boolean;
    }
  | { type: "deleted"; key: string; message: ChatMessage; first: boolean }
  | { type: "event"; key: string; message: ChatMessage };

/** The local calendar day of a stamp, `YYYY-MM-DD` (separators and their keys). */
export function localDay(iso: string): string {
  const d = new Date(iso);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function sameAuthor(a: ChatMessage, b: ChatMessage): boolean {
  return (
    a.authorId === b.authorId && a.authorKind === b.authorKind && a.authorLabel === b.authorLabel
  );
}

/**
 * Call 1: a person's rows group while each comes within 5 minutes of the
 * last; an event line, a reply, or a message with replies starts a new group
 * (a new day and the "New" pill do too, in the caller). The row after a root
 * may still group with it: wrapping a chain up hides its replies, and the
 * rows below must keep their shape (the stream mustn't jump).
 */
function startsGroup(prev: ChatMessage | null, m: ChatMessage): boolean {
  if (!prev) return true;
  return (
    prev.kind === "event" ||
    !!prev.deletedAt ||
    !!m.deletedAt ||
    !!m.replyToId ||
    m.replyCount > 0 ||
    !sameAuthor(prev, m) ||
    Date.parse(m.createdAt) - Date.parse(prev.createdAt) >= GROUP_WINDOW_MS
  );
}

function streamRow(m: ChatMessage, first: boolean, inRun: boolean): StreamItem {
  if (m.deletedAt) return { type: "deleted", key: m.id, message: m, first: true };
  if (inRun) return { type: "message", key: m.id, message: m, first, inRun };
  return { type: "message", key: m.id, message: m, first };
}

/**
 * The stream's rows.
 * - `hasOlder`: the window's oldest row is the one past the edge (the store
 *   loads 51 and the stream draws 50): it sets the first drawn row's grouping
 *   and separator but isn't drawn.
 * - `newAfter`: the read mark when the conversation opened (it never moves
 *   while open). The pill sits before the first message after it from someone
 *   else; your own messages and unsent sends never count.
 * - `hidden`: ids deleted on this screen and still inside their Undo time.
 */
export function buildStream(
  rows: readonly ChatMessage[],
  opts: {
    hasOlder?: boolean;
    newAfter?: ChatKey | null;
    selfId?: string | null;
    hidden?: ReadonlySet<string>;
  } = {},
): StreamItem[] {
  const out: StreamItem[] = [];
  const seen = new Set<string>();
  let prev: ChatMessage | null = null;
  let newPlaced = !opts.newAfter;
  // The message the last drawn reply answered: a reply to the same one continues its run.
  let runTo: string | null = null;
  const start = opts.hasOlder && rows.length > 0 ? 1 : 0;
  if (start === 1) prev = rows[0] ?? null;
  if (prev) seen.add(prev.id);

  for (let i = start; i < rows.length; i += 1) {
    const m = rows[i]!;
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    if (opts.hidden?.has(m.id)) continue;
    // A deleted message without replies leaves no trace, nor does an event
    // line its Undo deleted (CV-16).
    if (m.deletedAt && (m.replyCount === 0 || m.kind === "event")) continue;

    const day = localDay(m.createdAt);
    const newDay = !prev || localDay(prev.createdAt) !== day;
    if (newDay) out.push({ type: "day", key: `d:${day}`, at: m.createdAt });

    let afterPill = false;
    if (
      !newPlaced &&
      opts.newAfter &&
      m.kind !== "event" &&
      !m.sendState &&
      (m.authorId !== (opts.selfId ?? undefined) || m.authorKind === "api_key") &&
      compareKeys(opts.newAfter, keyOf(m)) < 0
    ) {
      out.push({ type: "new", key: "new" });
      newPlaced = true;
      afterPill = true;
    }

    if (m.kind === "event") {
      out.push({ type: "event", key: m.id, message: m });
      prev = m;
      runTo = null;
      continue;
    }

    const first = newDay || afterPill || startsGroup(prev, m);
    const inRun = !!m.replyToId && !m.deletedAt && !newDay && m.replyToId === runTo;
    runTo = m.deletedAt ? null : m.replyToId;
    out.push(streamRow(m, first, inRun));
    prev = m;
  }
  return out;
}

/**
 * Replies whose chain is wrapped up (CV-12): the stream doesn't draw them (a
 * drawing rule on the root; they stay rows for unread, Catch up, search and
 * export). The root is read from the window first (your pending Wrap up shows
 * at once), then from what the store holds; a reply whose root isn't held
 * stays drawn, and so do your unsent sends. Joined with the ids deleted
 * inside their Undo: same path.
 */
export function wrappedReplyIds(
  rows: readonly ChatMessage[],
  rowById: (id: string) => ChatMessage | undefined,
  base?: ReadonlySet<string>,
): ReadonlySet<string> {
  const inWindow = new Map<string, ChatMessage>();
  for (const m of rows) inWindow.set(m.id, m);
  let out: Set<string> | null = null;
  for (const m of rows) {
    if (!m.parentId || m.sendState) continue;
    const root = inWindow.get(m.parentId) ?? rowById(m.parentId);
    // A reply after the wrap-up reopened it (CH54): it shows before the root's change arrives.
    if (!root?.wrappedAt || m.createdAt > root.wrappedAt) continue;
    out ??= new Set(base);
    out.add(m.id);
  }
  return out ?? base ?? new Set();
}

/**
 * The read mark's candidate: the newest server message at or above `index`
 * (the last row on screen). Unsent sends and event lines never count; null
 * when nothing on screen is a message.
 */
export function lastSeenMessage(items: readonly StreamItem[], index: number): ChatMessage | null {
  for (let i = Math.min(index, items.length - 1); i >= 0; i -= 1) {
    const it = items[i]!;
    if (it.type !== "message" && it.type !== "deleted") continue;
    if (it.message.sendState) continue;
    return it.message;
  }
  return null;
}

/**
 * Where the read mark goes when `seenId` is on screen: past the rows after it
 * that the stream doesn't draw (replies of a wrapped-up chain, CV-12), so a
 * conversation whose newest messages are hidden replies can still be read.
 * Their Catch up items stay open until the chain is read (the server's rule).
 */
export function readThroughHidden(
  rows: readonly ChatMessage[],
  seenId: string,
  hidden: ReadonlySet<string>,
): string {
  const at = rows.findIndex((m) => m.id === seenId);
  if (at < 0) return seenId;
  let out = seenId;
  for (let i = at + 1; i < rows.length; i += 1) {
    const m = rows[i]!;
    // Unsent sends and event lines are never the mark; they don't stop it either.
    if (m.sendState || m.kind === "event") continue;
    if (!hidden.has(m.id)) return seenId;
    out = m.id;
  }
  return out;
}

/** How many messages from others arrived after `afterId` (the floating "N new ↓" chip). */
export function countNewSince(
  rows: readonly ChatMessage[],
  afterId: string | null,
  selfId: string | null,
  hidden?: ReadonlySet<string>,
): number {
  if (!afterId) return 0;
  let n = 0;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const m = rows[i]!;
    if (m.id === afterId) return n;
    // A post through your key (CV-21) is new to you; your own writing isn't.
    const yours = m.authorId === selfId && m.authorKind === "user";
    if (m.kind === "event" || m.sendState || m.deletedAt || yours) continue;
    // A row the stream doesn't draw can't be scrolled to.
    if (hidden?.has(m.id)) continue;
    n += 1;
  }
  return 0;
}

// Emoji-only messages draw large ("jumbo", CH29): one paragraph of at most
// this many emoji and nothing else but spaces.
export const JUMBO_MAX = 8;
const EMOJI_RUN =
  /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Component}|️|‍|\s)+$/u;
const EMOJI_ONE =
  /\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?(?:‍\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?)*/gu;

/** True when a plain text is only emoji (1…JUMBO_MAX of them). */
export function isEmojiOnlyText(text: string, customEmoji = 0): boolean {
  const t = text.trim();
  if (!t) return customEmoji > 0 && customEmoji <= JUMBO_MAX;
  if (/[0-9#*]/.test(t) || !EMOJI_RUN.test(t)) return false;
  const n = (t.match(EMOJI_ONE)?.length ?? 0) + customEmoji;
  return n > 0 && n <= JUMBO_MAX;
}

// ── Reactions ────────────────────────────────────────────────────────────────

/** Optimistic toggle — mirrors chat_op_react. */
export function toggleReaction(
  reactions: Record<string, string[]>,
  emoji: string,
  userId: string,
): Record<string, string[]> {
  const list = reactions[emoji] ?? [];
  const next = { ...reactions };
  if (list.includes(userId)) {
    const rest = list.filter((u) => u !== userId);
    if (rest.length === 0) delete next[emoji];
    else next[emoji] = rest;
  } else {
    next[emoji] = [...list, userId];
  }
  return next;
}

// ── Channels / sidebar ───────────────────────────────────────────────────────

/** Everyone in a DM except me (a DM with only me is "notes to self"). */
export function dmOtherIds(channel: ChatChannel, selfId: string): string[] {
  return (channel.dmKey ?? "").split(",").filter((id) => id && id !== selfId);
}

export function channelTitle(
  channel: ChatChannel,
  selfId: string,
  personOf: (id: string) => ChatPerson | undefined,
): string {
  if (channel.kind === "channel") return channel.name ?? "channel";
  const others = dmOtherIds(channel, selfId);
  if (others.length === 0) return `${personOf(selfId)?.name ?? "You"} (you)`;
  return others.map((id) => personOf(id)?.name ?? "Former member").join(", ");
}

export type SidebarEntry = {
  channel: ChatChannel;
  unread: number;
  mentions: number;
  starred: boolean;
  muted: boolean;
  isMember: boolean;
};

export type SidebarSections = {
  starred: SidebarEntry[];
  channels: SidebarEntry[];
  dms: SidebarEntry[];
};

/**
 * Sidebar order: Starred (by name), Channels I'm in (alphabetical, Slack-like),
 * Direct messages (most recent first — people think of DMs by recency).
 * Archived channels and public channels I haven't joined stay out of the rail
 * (they're in "Browse channels").
 */
export function buildSidebar(
  entries: SidebarEntry[],
  titleOf: (c: ChatChannel) => string,
): SidebarSections {
  const live = entries.filter((e) => !e.channel.archivedAt && e.isMember);
  const byName = (a: SidebarEntry, b: SidebarEntry) =>
    titleOf(a.channel).localeCompare(titleOf(b.channel));
  const byRecent = (a: SidebarEntry, b: SidebarEntry) =>
    (b.channel.lastMessageAt ?? b.channel.createdAt).localeCompare(
      a.channel.lastMessageAt ?? a.channel.createdAt,
    );
  return {
    starred: live.filter((e) => e.starred).sort(byName),
    channels: live.filter((e) => !e.starred && e.channel.kind === "channel").sort(byName),
    dms: live.filter((e) => !e.starred && e.channel.kind === "dm").sort(byRecent),
  };
}
