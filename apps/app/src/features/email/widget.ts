// HW-18 — the Inbox widget's shaper (W49, REPLAN §12). Over the desktop mail
// engine's own rows (`MailThreadRow`), it reads the three parts the tile draws:
// Unread (the unread Inbox conversations), Back today (snoozed ones that return
// by the end of today) and Waiting for a reply (your follow-ups). Each part
// carries its true count apart from its rows, so "N more" counts what's there,
// never the cut list. The account lines and the widget's states use Mail's own
// words (system-copy, mail-states). Pure: unit-tested in widget.test.ts.

import { LABEL_COLORS, type LabelColor } from "@/components/tag-colors";
import { mailViewKey } from "@/lib/runtime.types";
import type { MailAccount, MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { dayOffset } from "@/lib/time-format";

import type { MailHomeSnapshot } from "./home-source";
import { accountLabel } from "./ui/system-copy";
import { v4Person, v4Subject, v4When, v4Who } from "./v4/list-model";
import { backText, followUpText, toWho } from "./v4/places-model";

const INBOX_KEY = mailViewKey({ kind: "unified", role: "inbox" });

export type { MailHomeSnapshot } from "./home-source";

export type InboxPartKey = "unread" | "back" | "wait";

export type InboxFlag = { id: "attachment" | "invite" | "followup"; text: string; warn?: boolean };

/** One conversation as the tile's row draws it (Mail's row, REPLAN §12). */
export type EmailInboxThreadRow = {
  /** The engine's thread id (Mail opens it with `?thread=`). */
  refId: string;
  accountId: string;
  /** The row's name: the newest person who isn't you, or "To …" while you wait. */
  fromName: string;
  /** Whose initials the avatar shows (and whose hue). */
  person: { name: string; email: string };
  /** Notifications and newsletters: the avatar goes grey. */
  automated: boolean;
  subject: string;
  snippet: string | null;
  messageCount: number;
  unread: boolean;
  hasAttachments: boolean;
  hasInvite: boolean;
  /** The date slot: the time, "Back at 15:00", or how long you've waited. */
  slot: string;
  /** Waiting for a reply: when it reminds you, else null. */
  followUpAtMs: number | null;
  /** The reminder's time has come ("No reply, due today"). */
  followUpDue: boolean;
  flags: InboxFlag[];
  /** The account's ring, while two or more accounts are connected (Mail's call 140). */
  ring: LabelColor | null;
};

export type InboxPart = {
  key: InboxPartKey;
  name: string;
  rows: EmailInboxThreadRow[];
  /** The true count: the engine's, or every row the part has. */
  total: number;
};

export type InboxLine = {
  kind: "reconnect" | "error" | "offline";
  /** The account it is about (null: every account, the offline line). */
  accountId: string | null;
  title: string;
  body: string | null;
};

export type InboxAccount = { id: string; label: string; ring: LabelColor | null };

export type InboxState = "web" | "connect" | "first" | "ready";

export type EmailInboxView = {
  state: InboxState;
  unread: InboxPart;
  back: InboxPart;
  wait: InboxPart;
  lines: InboxLine[];
  accounts: InboxAccount[];
};

/** Which parts the tile shows (its settings); Unread always shows. */
export type InboxShow = { back: boolean; wait: boolean };

export type InboxShapeOptions = {
  now: Date;
  /** Only this account's mail (the settings' account filter); null or absent: all. */
  account?: string | null;
  show?: InboxShow;
};

export const INBOX_PART_NAMES: Record<InboxPartKey, string> = {
  unread: "Unread",
  back: "Back today",
  wait: "Waiting for a reply",
};

const AUTOMATED_TABS = new Set(["notifications", "newsletters"]);

function endOfLocalDayMs(now: Date): number {
  const d = new Date(now.getTime());
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/** How long you've waited: "Today", "1 day", "3 days". */
function waitedText(sentMs: number, now: Date): string {
  const d = Math.max(0, -dayOffset(sentMs, now));
  if (d === 0) return "Today";
  return d === 1 ? "1 day" : `${d} days`;
}

/** The waiting row's flag, as drawn: "Due today" (Mail's "No reply, due today"; the
 *  part's name already says there's no reply). */
function dueText(atMs: number, nowMs: number): string {
  const text = followUpText(atMs, nowMs).text.replace(/^No reply, /, "");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function workFlags(row: MailThreadRow): InboxFlag[] {
  const out: InboxFlag[] = [];
  if (row.hasAttachments) out.push({ id: "attachment", text: "Attachment" });
  if (row.hasInvite) out.push({ id: "invite", text: "Invite" });
  return out;
}

type RowContext = {
  self: ReadonlySet<string>;
  rings: Readonly<Record<string, LabelColor>> | null;
  nowMs: number;
};

function baseRow(row: MailThreadRow, ctx: RowContext): EmailInboxThreadRow {
  return {
    refId: row.threadId,
    accountId: row.accountId,
    fromName: v4Who(row, ctx.self),
    person: v4Person(row, ctx.self),
    automated: AUTOMATED_TABS.has(row.tab),
    subject: v4Subject(row),
    snippet: row.snippet?.trim() ? row.snippet.trim() : null,
    messageCount: row.messageCount,
    unread: row.unread,
    hasAttachments: row.hasAttachments,
    hasInvite: row.hasInvite,
    slot: v4When(row, ctx.nowMs),
    followUpAtMs: null,
    followUpDue: false,
    flags: workFlags(row),
    ring: ctx.rings?.[row.accountId] ?? null,
  };
}

function waitRow(row: MailThreadRow, ctx: RowContext, now: Date): EmailInboxThreadRow {
  const base = baseRow(row, ctx);
  const at = row.followUpAtMs ?? null;
  const due = at !== null && at <= ctx.nowMs;
  return {
    ...base,
    fromName: toWho(row) ?? base.fromName,
    snippet: base.snippet ? `You: ${base.snippet}` : null,
    slot: waitedText(row.lastDateMs, now),
    followUpAtMs: at,
    followUpDue: due,
    flags: due
      ? [{ id: "followup", text: dueText(at, ctx.nowMs), warn: true }, ...base.flags]
      : base.flags,
  };
}

function lineFor(a: MailAccount): InboxLine | null {
  const name = accountLabel(a);
  if (a.syncState === "reconnect")
    return {
      kind: "reconnect",
      accountId: a.id,
      title: `${name} needs you to sign in again`,
      body: "Its new mail is paused until you sign in; other accounts keep syncing.",
    };
  if (a.syncState === "error")
    return { kind: "error", accountId: a.id, title: `${name} couldn't sync`, body: null };
  return null;
}

/** Mail's lines over the list: sign in again first, then couldn't sync; offline once. */
function accountLines(accounts: readonly MailAccount[]): InboxLine[] {
  if (accounts.length > 0 && accounts.every((a) => a.syncState === "offline"))
    return [{ kind: "offline", accountId: null, title: "Offline, changes will sync", body: null }];
  const lines = accounts.map(lineFor).filter((l): l is InboxLine => l !== null);
  const rank = { reconnect: 0, error: 1, offline: 2 } as const;
  return lines.sort((a, b) => rank[a.kind] - rank[b.kind]);
}

function stateOf(snap: MailHomeSnapshot): InboxState {
  if (snap.web) return "web";
  if (snap.accounts.length === 0) return "connect";
  const empty = snap.inbox.length === 0 && snap.snoozed.length === 0 && snap.followups.length === 0;
  if (empty && snap.accounts.some((a) => a.syncState === "first_sync")) return "first";
  return "ready";
}

/** The account rings in Mail's order (the shell's `hues`): only with two or more. */
function ringsOf(accounts: readonly MailAccount[]): Record<string, LabelColor> | null {
  if (accounts.length < 2) return null;
  const out: Record<string, LabelColor> = {};
  accounts.forEach((a, i) => {
    out[a.id] = LABEL_COLORS[i % LABEL_COLORS.length]!;
  });
  return out;
}

const part = (key: InboxPartKey, rows: EmailInboxThreadRow[], total = rows.length): InboxPart => ({
  key,
  name: INBOX_PART_NAMES[key],
  rows,
  total: Math.max(total, rows.length),
});

export function shapeEmailInbox(snap: MailHomeSnapshot, opts: InboxShapeOptions): EmailInboxView {
  const now = opts.now;
  const nowMs = now.getTime();
  const show = opts.show ?? { back: true, wait: true };
  // An account that's gone (removed since the setting was saved) reads as all accounts.
  const accountFilter =
    opts.account && snap.accounts.some((a) => a.id === opts.account) ? opts.account : null;
  const rings = ringsOf(snap.accounts);
  const self = new Set(snap.accounts.map((a) => a.address.trim().toLowerCase()));
  const ctx: RowContext = { self, rings, nowMs };
  const inScope = (r: MailThreadRow) => !accountFilter || r.accountId === accountFilter;

  const unreadRows = snap.inbox
    .filter((r) => r.unread && inScope(r))
    .sort((a, b) => b.lastDateMs - a.lastDateMs)
    .map((r) => baseRow(r, ctx));
  // The engine's count is for every account; with a filter the rows are the count.
  const unreadTotal = accountFilter
    ? unreadRows.length
    : (snap.counts?.byViewKey[INBOX_KEY] ?? unreadRows.length);

  const endToday = endOfLocalDayMs(now);
  const backRows = show.back
    ? snap.snoozed
        .filter((r) => r.snoozedUntilMs != null && r.snoozedUntilMs <= endToday && inScope(r))
        .sort((a, b) => (a.snoozedUntilMs ?? 0) - (b.snoozedUntilMs ?? 0))
        .map((r) => ({ ...baseRow(r, ctx), slot: backText(r.snoozedUntilMs!, nowMs) }))
    : [];

  const waitRows = show.wait
    ? snap.followups
        .filter(inScope)
        .sort(
          (a, b) =>
            (a.followUpAtMs ?? Number.POSITIVE_INFINITY) -
            (b.followUpAtMs ?? Number.POSITIVE_INFINITY),
        )
        .map((r) => waitRow(r, ctx, now))
    : [];

  return {
    state: stateOf(snap),
    unread: part("unread", unreadRows, unreadTotal),
    back: part("back", backRows),
    wait: part("wait", waitRows),
    lines: accountLines(snap.accounts),
    accounts: snap.accounts.map((a) => ({
      id: a.id,
      label: accountLabel(a),
      ring: rings?.[a.id] ?? null,
    })),
  };
}
