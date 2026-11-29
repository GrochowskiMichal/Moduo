// What Mail v4's other places say (specs/mail-v4.md §12, AC58–AC60; #snoozed, #drafts,
// #sent, #new-senders, #recent, 2a:places-follow, 2a:places-empty, 2a:places-backfill),
// as pure functions: each place's title, its rows' names and flag chips, its line and
// its empty line, the backfill lines at the end of an account's Archive, and Recently
// seen's place chip. Rows keep the v4 list's style; only their extras differ.

import type {
  MailAccount,
  MailMailbox,
  MailThreadRow,
  MailView,
} from "@/lib/runtime.types.mail-engine";
import { dayOffset, formatDate, formatTime } from "@/lib/time-format";

import { upcomingDay } from "../ui/mail-row-model";
import type { MailRowExtras } from "./list-model";

/** The places with their own rows and lines (the Inbox and Set aside have theirs). */
export type V4PlaceKey =
  | "snoozed"
  | "followups"
  | "drafts"
  | "sent"
  | "new_senders"
  | "recent"
  | "archive"
  | "trash"
  | "spam"
  | "folder";

const ROLE_KEYS: Partial<Record<string, V4PlaceKey>> = {
  drafts: "drafts",
  sent: "sent",
  archive: "archive",
  trash: "trash",
  spam: "spam",
};

export function v4PlaceKey(
  view: MailView,
  mailboxes: Readonly<Record<string, readonly MailMailbox[]>> = {},
): V4PlaceKey | null {
  switch (view.kind) {
    case "snoozed":
    case "followups":
    case "new_senders":
    case "recent":
      return view.kind;
    case "unified":
      return ROLE_KEYS[view.role] ?? null;
    case "mailbox": {
      const role = Object.values(mailboxes)
        .flat()
        .find((b) => b.id === view.mailboxId)?.role;
      return (role && ROLE_KEYS[role]) || (role === "inbox" ? null : "folder");
    }
    default:
      return null;
  }
}

const TITLES: Partial<Record<V4PlaceKey, string>> = {
  snoozed: "Snoozed",
  followups: "Follow-ups",
  new_senders: "New senders",
  recent: "Recently seen",
  drafts: "Drafts",
  sent: "Sent",
  archive: "Archive",
  trash: "Deleted",
  spam: "Spam",
};

/** The list's name: the place's (Deleted, never Trash; §0.5), else the folder's. */
export function v4PlaceTitle(key: V4PlaceKey | null, folderName: string): string | null {
  if (!key) return null;
  return TITLES[key] ?? folderName;
}

const weekday = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: "short" });
const days = (ms: number, nowMs: number) => dayOffset(ms, new Date(nowMs));

/** "Back at 15:00", "Back tomorrow 9:00", "Back Mon 1 Dec, 9:00" (#snoozed). */
export function backText(untilMs: number, nowMs: number): string {
  const d = days(untilMs, nowMs);
  const time = formatTime(untilMs);
  if (d <= 0) return `Back at ${time}`;
  if (d === 1) return `Back tomorrow ${time}`;
  return `Back ${weekday(untilMs)} ${formatDate(untilMs, new Date(nowMs))}, ${time}`;
}

/** "No reply, due today" once due (amber in the panel's dot), else "Remind Thu"
 *  (2a:places-follow). */
export function followUpText(atMs: number, nowMs: number): { text: string; hot: boolean } {
  if (atMs > nowMs) return { text: `Remind ${upcomingDay(atMs, nowMs)}`, hot: false };
  const d = days(atMs, nowMs);
  const when = d === 0 ? "today" : d === -1 ? "yesterday" : upcomingDay(atMs, nowMs);
  return { text: `No reply, due ${when}`, hot: true };
}

const nameOf = (p: { name: string; email: string }) =>
  p.name.trim() || p.email.split("@")[0] || p.email;

/** "To Marco Bellini" from the row's recipients; null when the engine didn't say. */
export function toWho(row: MailThreadRow): string | null {
  const first = row.to?.[0];
  if (!first) return null;
  const more = (row.to?.length ?? 1) - 1;
  return `To ${nameOf(first)}${more > 0 ? ` +${more}` : ""}`;
}

/** Sent before today: Send again opens a copy as a new draft (the monthly report, an
 *  invoice reminder). Something sent today isn't offered; it just went. */
export const offersSendAgain = (row: MailThreadRow, nowMs: number) =>
  days(row.lastDateMs, nowMs) < 0;

/** The extras each place's rows carry (merged over the work flags). */
export function v4PlaceExtras(
  key: V4PlaceKey | null,
  rows: readonly MailThreadRow[],
  nowMs: number,
): Record<string, MailRowExtras> {
  const out: Record<string, MailRowExtras> = {};
  if (!key) return out;
  for (const row of rows) {
    const x = rowExtras(key, row, nowMs);
    if (x) out[row.threadId] = x;
  }
  return out;
}

function rowExtras(key: V4PlaceKey, row: MailThreadRow, nowMs: number): MailRowExtras | null {
  const who = toWho(row) ?? undefined;
  switch (key) {
    case "snoozed": {
      if (row.snoozedUntilMs == null) return null;
      const hot = days(row.snoozedUntilMs, nowMs) <= 1;
      return { place: { id: "back", text: backText(row.snoozedUntilMs, nowMs), hot } };
    }
    case "followups": {
      // Waiting on a reply: the newest message is yours ("You: Here are the three…").
      const snippet = row.snippet ? `You: ${row.snippet}` : undefined;
      if (row.followUpAtMs == null) return { who, snippet };
      const f = followUpText(row.followUpAtMs, nowMs);
      return { who, snippet, place: { id: "followup", text: f.text, hot: f.hot } };
    }
    case "drafts":
      return who ? { who } : null;
    case "sent":
      return { who, sendAgain: offersSendAgain(row, nowMs) || undefined };
    case "new_senders": {
      const s = row.senders[row.senders.length - 1];
      return s ? { screen: { address: s.email } } : null;
    }
    default:
      return null;
  }
}

/** Merges each id's place extras over its work extras. */
export function mergeExtras(
  base: Readonly<Record<string, MailRowExtras>>,
  over: Readonly<Record<string, MailRowExtras>>,
): Readonly<Record<string, MailRowExtras>> {
  const ids = Object.keys(over);
  if (ids.length === 0) return base;
  const out: Record<string, MailRowExtras> = { ...base };
  for (const id of ids) out[id] = { ...base[id], ...over[id] };
  return out;
}

const ROLE_NAMES: Partial<Record<string, string>> = {
  inbox: "Inbox",
  archive: "Archive",
  sent: "Sent",
  drafts: "Drafts",
  trash: "Deleted",
  spam: "Spam",
};

/** Recently seen's chip: "Done at 10:51, in Archive", "In Inbox", "In Snoozed"; null
 *  when the engine doesn't say where it is. */
export function seenFlag(row: MailThreadRow): MailRowExtras["place"] | null {
  if (row.snoozedUntilMs != null) return { id: "in", text: "In Snoozed" };
  if (row.setAsideAtMs != null) return { id: "in", text: "In Set aside" };
  const name = row.mailboxRole ? ROLE_NAMES[row.mailboxRole] : undefined;
  if (row.mailboxRole === "archive" && row.doneAtMs != null)
    return { id: "done", text: `Done at ${formatTime(row.doneAtMs)}, in Archive` };
  if (!name) return null;
  return { id: row.mailboxRole === "inbox" ? "in" : "moved", text: `In ${name}` };
}

/** Each place's empty line: a title, then a key and what it does (2a:places-empty). */
export type V4EmptyLine = { title: string; key?: string; line: string };

export const PLACE_EMPTY: Record<V4PlaceKey, V4EmptyLine> = {
  snoozed: {
    title: "Nothing snoozed",
    key: "s",
    line: "on an email hides it until the time you pick.",
  },
  followups: {
    title: "No follow-ups",
    key: "w",
    line: "on an email you sent reminds you if no one replies.",
  },
  drafts: { title: "No drafts", line: "An email you start and don't send waits here." },
  sent: { title: "Nothing sent yet", line: "Emails you send show here." },
  new_senders: {
    title: "No new senders",
    line: "Someone writing to you for the first time waits here until you allow them.",
  },
  recent: {
    title: "Nothing opened yet",
    line: "The last 20 emails you open show here, wherever they went.",
  },
  archive: {
    title: "Nothing in Archive",
    key: "e",
    line: "on an email marks it Done and keeps it here.",
  },
  trash: { title: "Nothing deleted", line: "Emails you delete wait here." },
  spam: { title: "No spam", line: "Mail that looks like spam lands here, out of your way." },
  folder: { title: "Nothing in this folder", key: "m", line: "on an email moves it here." },
};

/** Recently seen keeps the last this many you opened. */
export const RECENT_CAP = 20;

const DEPTH_MONTHS: Record<string, number> = { threeMonths: 3, sixMonths: 6, twelveMonths: 12 };

/** Where the mail on this computer begins: the engine's floor, else the depth's. */
export function historyFloor(account: MailAccount, nowMs: number): number | null {
  if (account.historyFloorMs != null) return account.historyFloorMs;
  const months = account.historyDepth ? DEPTH_MONTHS[account.historyDepth] : undefined;
  if (!months) return null;
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth() - months, 1).getTime();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Sep 2023", the same on every computer. */
const monthYear = (ms: number) => {
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
const fmt = (n: number) => n.toLocaleString("en-US");

/** The end of an account's Archive (2a:places-backfill): what isn't on this computer and,
 *  while it comes in, how far. Null with everything here. */
export function backfillLines(
  account: MailAccount,
  nowMs: number,
  /** More than one account's history ends this Archive: each line names its account. */
  named = false,
): { missing: string; progress: number | null; bringing: string | null } | null {
  const floor = historyFloor(account, nowMs);
  if (floor === null) return null;
  const whose = named ? `${account.displayName || account.address}'s mail` : "Mail";
  const missing = `${whose} before ${monthYear(floor)} isn't on this computer`;
  const c = account.backfillCounts;
  if (account.syncState !== "backfilling" && !c) return { missing, progress: null, bringing: null };
  const progress = c && c.total > 0 ? c.done / c.total : account.backfillProgress;
  const range = c
    ? `${new Date(c.fromMs).getFullYear()}–${new Date(floor).getFullYear()}`
    : "older mail";
  const counts = c ? `: ${fmt(c.done)} of ${fmt(c.total)}` : "";
  return { missing, progress: progress ?? null, bringing: `Bringing in ${range}${counts}` };
}
