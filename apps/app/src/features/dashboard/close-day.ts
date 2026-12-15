// HW-16 — W53 Close the day's shaper (specs/home-widgets.md, studio-group1.js
// `closeW`): what's still open across modules at the end of the day, each
// with its one step. Pure: it composes what Home already reads (assumption
// 16) and reads nothing of its own.
//
//   tasks to roll   your open tasks whose scheduled time has passed (the MCP
//                   `tasks_drift` rule, `isDrifted`); the step is Tomorrow.
//   replies owed    mail whose "Remind me if no reply" is due by tonight (the
//                   desktop engine's Follow-ups; none on the web) and chat
//                   asked of you (Catch up's mentions, messages, your team and
//                   your chains); the step is Reply.
//   meetings        today's meetings that are over and have no linked note;
//                   the step is Add notes.
//
// Oldest first, by when each began to wait on you. The day's close lives in
// the widget's config (`closedOn`, the local day, and `closedAt`), so it opens
// again the next morning.

import { addDays, localDayKey, startOfLocalDay } from "@/features/calendar/lens";
import { type DayItem, dayItemOver } from "@/features/calendar/today";
import { messageTree } from "@/features/chat/markup-v2/cache";
import { toExcerptText } from "@/features/chat/markup-v2/text";
import { DI_TYPE } from "@/features/chat/markup-v2/types";
import type {
  ChatCatchupItem,
  ChatCatchupReason,
  ChatChannel,
  ChatMessage,
  ChatPerson,
  ChatUnread,
} from "@/features/chat/model";
import { authorName } from "@/features/chat/stream/author";
import { waitingAge, type WaitingMail } from "@/features/tasks/home-waiting";
import { isDrifted, type Task, taskAttentionUserId } from "@/features/tasks/model";
import { formatPastDay, formatTime } from "@/lib/time-format";

export type CloseDayKind = "task" | "mail" | "chat" | "meeting";

/** Each kind's one step, in the frame's words. */
export const CLOSE_DAY_STEP: Record<CloseDayKind, string> = {
  task: "Tomorrow",
  mail: "Reply",
  chat: "Reply",
  meeting: "Add notes",
};

export interface CloseDayItem {
  /** Unique across kinds: `task:<id>`, `mail:<thread>`, `chat:<item>`, `meeting:<occurrence>`. */
  key: string;
  kind: CloseDayKind;
  /** The task, the mail thread, the Catch up item or the event. */
  id: string;
  title: string;
  /** The second line's first part, never cut: "09:30", "2 days", "Yesterday". */
  first: string;
  /** What it is: "Task in Operations", "No reply yet", "Asked you in chat". */
  detail: string;
  /** When it began to wait on you (the order, oldest first). */
  sinceMs: number;
  /** A task's scheduled time now (what Tomorrow moves, and its Undo puts back). */
  scheduledAt?: string;
  /** A chat item's message, where Reply opens it. */
  chat?: { channelId: string; messageId: string | null };
}

/** What Close the day reads of chat: Catch up's open items and what they point at. */
export interface CatchupChatData {
  items: ChatCatchupItem[];
  /** Message id → the message (only the ones the items name). */
  messages: Readonly<Record<string, ChatMessage>>;
  people: ChatPerson[];
  channels: ChatChannel[];
  /**
   * HW-25: per conversation, how many are new (an Every-message line in
   * Catch up says "acme, 3 new"). Absent when that read failed.
   */
  unread?: ChatUnread[];
}

/** Which of today's meetings were asked for linked notes, and which have one. */
export interface MeetingNotesData {
  /** Event ids whose links were read. */
  read: string[];
  /** Of those, the ones with a linked note. */
  withNotes: string[];
}

export interface CloseDayInput {
  me: string | null;
  tasks: readonly Task[];
  /** Project (bucket) id → name, for "Task in Northwind". */
  projectNames: ReadonlyMap<string, string>;
  /** The mail with a reminder; null when mail isn't shown (the web). */
  mail: readonly WaitingMail[] | null;
  chat: CatchupChatData | null;
  /** The D.I. room shows only while agents are on. */
  anwOn: boolean;
  /** Today's day line (`shapeDayLine`): its meetings that are over count. */
  day: readonly DayItem[];
  meetingNotes: MeetingNotesData | null;
  nowMs: number;
  /** A clock time ("14:10"); the app's own by default. */
  clock?: (ms: number) => string;
  /** A past day ("Yesterday", "Mon"); the app's own by default. */
  pastDay?: (ms: number, nowMs: number) => string;
}

/** Catch up's reasons that ask something of you: a reply is owed. */
const ASKED: Partial<Record<ChatCatchupReason, string>> = {
  mention: "Asked you in chat",
  team_mention: "Asked your team in chat",
  dm: "Sent you a message",
  reply: "Replied in your chain",
};

const defaultClock = (ms: number) => formatTime(ms);
const defaultPastDay = (ms: number, nowMs: number) => formatPastDay(ms, new Date(nowMs));

/** A moment as the row says it: its time today, else its day. */
function whenText(ms: number, input: CloseDayInput): string {
  const now = new Date(input.nowMs);
  const sameDay = localDayKey(new Date(ms)) === localDayKey(now);
  return sameDay
    ? (input.clock ?? defaultClock)(ms)
    : (input.pastDay ?? defaultPastDay)(ms, input.nowMs);
}

/** Your open tasks whose scheduled time has passed (`tasks_drift`). */
function taskItems(input: CloseDayInput): CloseDayItem[] {
  if (!input.me) return [];
  const now = new Date(input.nowMs);
  const out: CloseDayItem[] = [];
  for (const t of input.tasks) {
    if (t.deletedAt || !t.scheduledAt || !isDrifted(t, now)) continue;
    if (taskAttentionUserId(t) !== input.me) continue;
    const at = Date.parse(t.scheduledAt);
    if (Number.isNaN(at)) continue;
    const project = input.projectNames.get(t.bucketId);
    out.push({
      key: `task:${t.id}`,
      kind: "task",
      id: t.id,
      title: t.title.trim() || "Untitled",
      first: whenText(at, input),
      detail: project ? `Task in ${project}` : "Task",
      sinceMs: at,
      scheduledAt: t.scheduledAt,
    });
  }
  return out;
}

/** Mail whose "Remind me if no reply" is due by tonight. */
function mailItems(input: CloseDayInput): CloseDayItem[] {
  if (!input.mail) return [];
  const tonight = addDays(startOfLocalDay(new Date(input.nowMs)), 1).getTime();
  return (
    input.mail
      // The engine lists only reminders already due; one with no time counts as due.
      .filter((m) => (m.dueMs ?? 0) < tonight)
      .map((m) => {
        const known = m.whoEmail !== null;
        return {
          key: `mail:${m.threadId}`,
          kind: "mail" as const,
          id: m.threadId,
          title: known ? `${m.who}: ${m.subject}` : m.subject,
          first: waitingAge(m.sinceMs, input.nowMs),
          detail: "No reply yet",
          sinceMs: m.sinceMs,
        };
      })
  );
}

/** How a mention reads in an excerpt: "@Ana", "@team", "@D.I.". */
function mentionNamer(people: ReadonlyMap<string, ChatPerson>) {
  const fixed: Record<string, string> = { team: "@team", [DI_TYPE]: "@D.I." };
  return (type: string, id: string) =>
    type === "person"
      ? `@${people.get(id)?.name ?? "former member"}`
      : (fixed[type] ?? "a linked item");
}

/** Whether a Catch up item is still yours to answer now. */
function askedNow(item: ChatCatchupItem, channel: ChatChannel | undefined, input: CloseDayInput) {
  if (!ASKED[item.reason]) return false;
  if (item.laterUntil && Date.parse(item.laterUntil) > input.nowMs) return false;
  return !channel?.anwRoom || input.anwOn;
}

/** Chat asked of you, in the message's own words. */
function chatItems(input: CloseDayInput): CloseDayItem[] {
  const chat = input.chat;
  if (!chat || !input.me) return [];
  const people = new Map(chat.people.map((p) => [p.userId, p]));
  const channels = new Map(chat.channels.map((c) => [c.id, c]));
  const nameOf = mentionNamer(people);
  const out: CloseDayItem[] = [];
  for (const item of chat.items) {
    const channel = channels.get(item.channelId);
    if (!askedNow(item, channel, input)) continue;
    const message = item.messageId ? chat.messages[item.messageId] : undefined;
    if (!message || message.deletedAt) continue;
    const who = authorName(message, message.authorId ? people.get(message.authorId) : undefined);
    const text = toExcerptText(messageTree(message.id, message.updatedAt, message.body), nameOf);
    const where = channel?.kind === "channel" && channel.name ? ` in #${channel.name}` : "";
    const at = Date.parse(item.at);
    out.push({
      key: `chat:${item.id}`,
      kind: "chat",
      id: item.id,
      title: `${who}${where}: ${text}`,
      first: whenText(at, input),
      detail: ASKED[item.reason] as string,
      sinceMs: at,
      chat: { channelId: item.channelId, messageId: item.messageId },
    });
  }
  return out;
}

/** Today's meetings that are over, read for links, with no note linked. */
function meetingItems(input: CloseDayInput): CloseDayItem[] {
  const notes = input.meetingNotes;
  if (!notes) return [];
  const read = new Set(notes.read);
  const withNotes = new Set(notes.withNotes);
  const out: CloseDayItem[] = [];
  const seen = new Set<string>();
  for (const item of input.day) {
    if (item.kind !== "meeting" || !dayItemOver(item, input.nowMs)) continue;
    // A meeting not read yet isn't claimed to have no notes.
    if (!read.has(item.entityId) || withNotes.has(item.entityId)) continue;
    if (seen.has(item.entityId)) continue;
    seen.add(item.entityId);
    out.push({
      key: `meeting:${item.key}`,
      kind: "meeting",
      id: item.entityId,
      title: item.title,
      first: (input.clock ?? defaultClock)(item.startMs),
      detail: "Meeting with no notes",
      sinceMs: item.endMs ?? item.startMs,
    });
  }
  return out;
}

/** What's still open at the end of the day, oldest first. */
export function closeDayItems(input: CloseDayInput): CloseDayItem[] {
  return [
    ...taskItems(input),
    ...mailItems(input),
    ...chatItems(input),
    ...meetingItems(input),
  ].sort((a, b) => a.sinceMs - b.sinceMs || (a.key < b.key ? -1 : 1));
}

/** The meetings Close the day asks about: today's, from the day line. */
export function meetingIdsOf(day: readonly DayItem[]): string[] {
  return [...new Set(day.filter((i) => i.kind === "meeting").map((i) => i.entityId))];
}

/** Tomorrow at the same clock time as `scheduledAt` (Tomorrow's new time). */
export function tomorrowAt(scheduledAt: string, nowMs: number): string {
  const from = new Date(scheduledAt);
  const day = addDays(startOfLocalDay(new Date(nowMs)), 1);
  day.setHours(from.getHours(), from.getMinutes(), 0, 0);
  return day.toISOString();
}

/** The day's close, as the widget's config keeps it. */
export interface CloseDayConfig {
  /** The local day it was closed ("2026-12-14"). */
  closedOn: string | null;
  /** When, ms. */
  closedAt: number | null;
}

export function closeDayConfig(config: Record<string, unknown>): CloseDayConfig {
  return {
    closedOn: typeof config.closedOn === "string" ? config.closedOn : null,
    closedAt: typeof config.closedAt === "number" ? config.closedAt : null,
  };
}

/** When today was closed, or null (a close from another day has lapsed). */
export function closedToday(config: CloseDayConfig, nowMs: number): number | null {
  if (!config.closedOn || config.closedAt === null) return null;
  return config.closedOn === localDayKey(new Date(nowMs)) ? config.closedAt : null;
}

/** The config patch that closes the day now. */
export function closePatch(nowMs: number): Record<string, unknown> {
  return { closedOn: localDayKey(new Date(nowMs)), closedAt: nowMs };
}

/** The config patch that opens the day again (a close's Undo). */
export const REOPEN_PATCH: Readonly<Record<string, unknown>> = { closedOn: null, closedAt: null };
