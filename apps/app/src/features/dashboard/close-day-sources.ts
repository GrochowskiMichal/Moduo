// HW-16 — Close the day's reads that need more than one call, loaded on
// demand from the dashboard data context (so none of this is in the first
// load). The shaping is `close-day.ts`'s.

import type { CalendarAccountModel, CalendarEventModel } from "@/features/calendar/events";
import { shapeDayLine } from "@/features/calendar/today";
import { PREP_MAX_EVENTS, readPrepLinks } from "@/features/calendar/ui/use-day-prep";
import type { ChatCatchupItem, ChatMessage } from "@/features/chat/model";
import type { ModuoRuntime } from "@/lib/runtime.types";

import { type CatchupChatData, meetingIdsOf, type MeetingNotesData } from "./close-day";

/**
 * Which of today's meetings have a linked note: one links read per meeting
 * (Day view's prep read, capped as it is) and one registry batch.
 */
export async function readMeetingNotes(
  runtime: ModuoRuntime,
  workspaceId: string,
  input: {
    events: readonly CalendarEventModel[];
    accounts: readonly CalendarAccountModel[];
    self: string | null;
    shared: readonly { calendarId: string }[];
    nowMs: number;
  },
): Promise<MeetingNotesData> {
  const { items } = shapeDayLine({
    tasks: [],
    events: input.events,
    accounts: input.accounts,
    self: input.self,
    shared: input.shared,
    now: new Date(input.nowMs),
  });
  const ids = meetingIdsOf(items).slice(0, PREP_MAX_EVENTS);
  if (ids.length === 0) return { read: [], withNotes: [] };
  const links = await readPrepLinks(runtime, workspaceId, ids);
  return {
    read: ids,
    withNotes: ids.filter((id) => (links.get(id)?.notes.length ?? 0) > 0),
  };
}

/**
 * Catch up's open items, the messages they point at, the people, the channels
 * and each conversation's new count. Close the day (HW-16) and Catch up
 * (HW-25) share this one read.
 */
export async function readCatchupChat(
  runtime: ModuoRuntime,
  workspaceId: string,
): Promise<CatchupChatData> {
  const chat = runtime.chat;
  const [open, people, channels, counts] = await Promise.all([
    chat.catchupOpen(workspaceId),
    chat.people(workspaceId),
    chat.listChannels(workspaceId),
    // HW-25: Catch up's "acme, 3 new"; a failed count only drops the number.
    chat.counts(workspaceId).catch(() => null),
  ]);
  if (open.error) throw new Error(open.error.message);
  if (people.error) throw new Error(people.error.message);
  const items: ChatCatchupItem[] = open.data;
  const ids = [...new Set(items.map((i) => i.messageId).filter((id): id is string => !!id))];
  const messages: Record<string, ChatMessage> = {};
  if (ids.length > 0) {
    const read = await chat.messages(ids);
    if (read.error) throw new Error(read.error.message);
    for (const m of read.data) messages[m.id] = m;
  }
  const unread = counts && !counts.error ? counts.data : undefined;
  return { items, messages, people: people.data, channels, ...(unread ? { unread } : {}) };
}
