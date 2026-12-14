// Mail v4's reader, the parts that are words and order (specs/mail-v4.md §3): how a
// long conversation folds, the position, the to-line, the summary line under the
// subject and the invite bar's sentences. Pure, so the frames' copy is pinned in tests.

import type { MailInviteInfo, MailMessage } from "@/lib/runtime.types.mail-engine";
import { formatDate, formatTime } from "@/lib/time-format";

import type { MailThreadLink } from "../commands/spine";

/** Conversations longer than this fold (#reader-long). */
export const V4_FOLD_AFTER = 5;

export type V4StackItem =
  | { kind: "message"; message: MailMessage; index: number }
  | { kind: "fold"; count: number; key: string };

/**
 * The first message, "26 earlier", then the newest three; everything once unfolded. The
 * ones in `keep` (unread when the conversation opened, W6) never hide in the fold: it
 * ends before the earliest of them, and everything from there shows.
 */
export function v4StackItems(
  messages: readonly MailMessage[],
  unfolded: boolean,
  keep: ReadonlySet<string> = new Set(),
): V4StackItem[] {
  const all = messages.map((message, index): V4StackItem => ({ kind: "message", message, index }));
  if (unfolded || messages.length <= V4_FOLD_AFTER) return all;
  const firstKept = messages.findIndex((m, i) => i > 0 && keep.has(m.id));
  const tail = Math.min(messages.length - 3, firstKept > 0 ? firstKept : messages.length);
  // Two or more to hide, or the fold is no shorter than the rows it hides.
  if (tail - 1 < 2) return all;
  return [all[0]!, { kind: "fold", count: tail - 1, key: "fold" }, ...all.slice(tail)];
}

/** "30 messages from 7 people", shown above a folded conversation. */
export function peopleLine(messages: readonly MailMessage[]): string | null {
  if (messages.length <= V4_FOLD_AFTER) return null;
  const people = new Set(messages.map((m) => m.from.email.toLowerCase())).size;
  return `${messages.length} messages from ${people} ${people === 1 ? "person" : "people"}`;
}

/** "1 of 7": where the open email sits in the list. */
export function positionText(ids: readonly string[], id: string | null): string | null {
  const i = id ? ids.indexOf(id) : -1;
  return i < 0 ? null : `${i + 1} of ${ids.length}`;
}

export function neighbours(ids: readonly string[], id: string | null) {
  const i = id ? ids.indexOf(id) : -1;
  return {
    prev: i > 0 ? (ids[i - 1] ?? null) : null,
    next: i >= 0 ? (ids[i + 1] ?? null) : null,
  };
}

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** "10:42" today, "14 Nov" before, "14 Nov 2025" in another year; the clock and the
 *  order of day and month follow Settings → Time & region (W13). */
export function messageWhen(ms: number, nowMs: number): string {
  if (startOfDay(ms) === startOfDay(nowMs)) return formatTime(ms);
  return formatDate(ms, new Date(nowMs));
}

/** "to you, Tomasz Nowak"; past two names "and 5 others". */
export function toLineV4(m: MailMessage, self: ReadonlySet<string>): string {
  const names = [...m.to, ...m.cc].map((p) =>
    self.has(p.email.toLowerCase()) ? "you" : p.name.trim() || p.email,
  );
  const unique = [...new Set(names)].sort((a, b) => Number(b === "you") - Number(a === "you"));
  if (unique.length === 0) return "to you";
  const shown = unique.slice(0, 2);
  const rest = unique.length - shown.length;
  const tail = rest > 0 ? ` and ${rest} ${rest === 1 ? "other" : "others"}` : "";
  return `to ${shown.join(", ")}${tail}`;
}

/** What the email is joined to, for its one line under the subject (28 a). */
export type V4ReaderWork = {
  task?: { title: string };
  /** The teammate it's assigned to, by first name. */
  assignedTo?: string;
  /** The other things linked (project, event, note, chat): "and 2 more". */
  more: number;
};

/** "Task: Send two harbour crops to Ana, and 4 more"; "Assigned to Tomasz: …". */
export function summaryText(work: V4ReaderWork | null): string | null {
  if (!work) return null;
  const head = work.assignedTo
    ? `Assigned to ${work.assignedTo}${work.task ? `: ${work.task.title}` : ""}`
    : work.task
      ? `Task: ${work.task.title}`
      : null;
  if (!head) return null;
  return work.more > 0 ? `${head}, and ${work.more} more` : head;
}

const KIND: Record<string, string> = {
  task: "Task",
  note: "Note",
  event: "Event",
  calendar_event: "Event",
  contact: "Contact",
  project: "Project",
};

/** The same line from the spine's links (a task first). */
export function summaryFromLinks(links: readonly MailThreadLink[]): string | null {
  if (links.length === 0) return null;
  const first = links.find((l) => l.entity.type === "task") ?? links[0]!;
  const head = `${KIND[first.entity.type] ?? "Linked"}: ${first.entity.label?.trim() || "Untitled"}`;
  const more = links.length - 1;
  return more > 0 ? `${head}, and ${more} more` : head;
}

const weekdayOf = (ms: number, style: "long" | "short") =>
  new Intl.DateTimeFormat(undefined, { weekday: style }).format(ms);

/** "Thursday 27 Nov" (the bar) or "Thu 27 Nov" (the panel's title), with the year when it
 *  isn't this one; the order of day and month follows Time & region. */
export function inviteDay(ms: number, short = false, nowMs = Date.now()): string {
  return `${weekdayOf(ms, short ? "short" : "long")} ${formatDate(ms, new Date(nowMs))}`;
}

/** "Thursday 27 Nov, 14:00 – 15:00" (or "2:00 PM – 3:00 PM" on a 12-hour clock). */
export function inviteWhen(
  info: Pick<MailInviteInfo, "startMs" | "endMs">,
  nowMs = Date.now(),
): string {
  return `${inviteDay(info.startMs, false, nowMs)}, ${formatTime(info.startMs)} – ${formatTime(info.endMs)}`;
}

/** "Google Meet with Priya Raman and 3 others". */
export function invitePeople(info: MailInviteInfo): string {
  const who = info.organizer?.name || info.organizer?.email || "";
  const others = info.attendees ?? 0;
  const people = who
    ? `${who}${others > 0 ? ` and ${others} ${others === 1 ? "other" : "others"}` : ""}`
    : "";
  const place = info.location?.trim() ?? "";
  if (place && people) return `${place} with ${people}`;
  return place || (people ? `With ${people}` : "");
}

export type V4InviteState =
  "default" | "nocal" | "recurring" | "answered" | "updated" | "cancelled" | "past";

/** Which bar an invite shows (the answer's own error and offline lines come after). */
export function inviteState(
  info: MailInviteInfo,
  ctx: { nowMs: number; calendar: boolean },
): V4InviteState {
  if (info.method === "CANCEL") return "cancelled";
  if (info.endMs < ctx.nowMs) return "past";
  if (!ctx.calendar) return "nocal";
  if (info.previousStartMs != null && info.previousStartMs !== info.startMs) return "updated";
  if (info.myStatus) return "answered";
  if (info.recurrence) return "recurring";
  return "default";
}

const firstOf = (name: string) => name.trim().split(/\s+/)[0] || name;

/** "Priya moved it one hour later". */
function movedText(organizer: string, fromMs: number, toMs: number): string {
  const hours = Math.round((toMs - fromMs) / 3_600_000);
  if (hours === 0) return `${organizer} moved it`;
  const n = Math.abs(hours);
  const amount = n === 1 ? "one hour" : `${n} hours`;
  return `${organizer} moved it ${amount} ${hours > 0 ? "later" : "earlier"}`;
}

/** Monday of the week holding `ms`, at midnight. */
const weekOf = (ms: number) => {
  const d = new Date(startOfDay(ms));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
};

/** "This was last week", "This was yesterday" or "This was on 3 Oct". */
function pastText(startMs: number, nowMs: number): string {
  const days = Math.round((startOfDay(nowMs) - startOfDay(startMs)) / 86_400_000);
  if (days < 1) return "This was earlier today";
  if (days === 1) return "This was yesterday";
  const weeks = Math.round((weekOf(nowMs) - weekOf(startMs)) / (7 * 86_400_000));
  if (weeks === 0) return `This was on ${weekdayOf(startMs, "long")}`;
  if (weeks === 1) return "This was last week";
  return `This was on ${formatDate(startMs, new Date(nowMs))}`;
}

const ANSWER_WORD = { ACCEPTED: "said yes", TENTATIVE: "said maybe", DECLINED: "said no" };

/** The bar's second line under the people (the clash, the change, the answer). */
export function inviteNote(
  info: MailInviteInfo,
  state: V4InviteState,
  ctx: { nowMs: number; clash: string | null },
): string | null {
  const organizer = firstOf(info.organizer?.name || info.organizer?.email || "The organizer");
  if (state === "cancelled") return `${organizer} cancelled this event`;
  if (state === "past") return pastText(info.startMs, ctx.nowMs);
  if (state === "updated")
    return movedText(organizer, info.previousStartMs ?? info.startMs, info.startMs);
  if (state === "answered" && info.myStatus) {
    const when = info.answeredAtMs ? ` on ${inviteDay(info.answeredAtMs, true, ctx.nowMs)}` : "";
    return `You ${ANSWER_WORD[info.myStatus]}${when}`;
  }
  if (state === "recurring") return info.recurrence ?? null;
  if (state === "nocal") return null;
  return ctx.clash ? `overlaps ${ctx.clash}` : null;
}

/** The chip an answered invite shows: "Yes" (one set of answer words, Calendar C54 a). */
export const ANSWER_CHIP = { ACCEPTED: "Yes", TENTATIVE: "Maybe", DECLINED: "No" };

/** The organizer's first name, for "Sends to Priya…" and the error line. */
export const organizerFirst = (info: MailInviteInfo) =>
  firstOf(info.organizer?.name || info.organizer?.email || "the organizer");
