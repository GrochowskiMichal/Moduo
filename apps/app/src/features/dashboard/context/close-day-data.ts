// HW-16 — Close the day's two Home reads: Catch up's open items with the
// messages they name (chat asked of you), and which of today's meetings have
// a linked note (one links read per meeting, read again when the calendar or
// the day changes). Both load their code on demand. HW-25's Catch up tile
// reads the same chat read (`catchUp`); it reads again when the workspace's
// live Catch up count moves (the Chat tab's number), so a new mention shows
// while Home is open.

import { useMemo } from "react";

import type { CalendarModuleBundle } from "@/features/calendar/events";
import { useToday } from "@/features/tasks/use-today";
import { useChatCounts } from "@/lib/notices/chat-counts";
import { getRuntime } from "@/lib/runtime";

import type { CatchupChatData, MeetingNotesData } from "../close-day";
import { useSource, type WidgetSource } from "./use-source";

export const EMPTY_CATCHUP_CHAT: CatchupChatData = {
  items: [],
  messages: {},
  people: [],
  channels: [],
};
export const NO_MEETING_NOTES: MeetingNotesData = { read: [], withNotes: [] };

export function useCloseDayData({
  enabled,
  catchUp = false,
  chatVisible,
  userId,
  workspaceId,
  calendar,
  calendarShared,
  waitingMail,
}: {
  enabled: boolean;
  /** HW-25: a Catch up tile is placed, so the chat read is on without Close the day. */
  catchUp?: boolean;
  chatVisible: boolean;
  userId: string | null;
  workspaceId: string | null;
  calendar: WidgetSource<CalendarModuleBundle>;
  calendarShared: WidgetSource<readonly { calendarId: string }[]>;
  /** Waiting on's mail read (the desktop engine's Follow-ups); none on the web. */
  waitingMail: WidgetSource<unknown>;
}) {
  const chatOn = (enabled || catchUp) && chatVisible;
  // The open workspace's Catch up count, live from the chat store the app
  // chrome holds: when it moves, the list moved (a new mention, a Done in Chat).
  const liveCount = useChatCounts().byWorkspace[workspaceId ?? ""] ?? -1;
  const catchupChat = useSource<CatchupChatData>(
    "catchup-chat",
    chatOn,
    userId,
    workspaceId,
    EMPTY_CATCHUP_CHAT,
    async (rt, ws) => {
      const { readCatchupChat } = await import("../close-day-sources");
      return readCatchupChat(rt, ws);
    },
    liveCount,
  );
  const dayKey = useToday();
  // Read again when the day turns or the events change, not on every calendar
  // read (a refresh reads the calendar again with the same events).
  const events = calendar.data.events;
  const eventIds = useMemo(() => events.map((e) => e.id).join(","), [events]);
  const stamp = `${eventIds}:${calendarShared.data.length}:${dayKey}`;
  // Only once the calendar has answered: a read with no events yet would
  // answer "no meetings" and look done.
  const calendarAnswered = (calendar.updatedAt ?? null) !== null || calendar.error;
  const meetingNotes = useSource<MeetingNotesData>(
    "meeting-notes",
    enabled && calendarAnswered,
    userId,
    workspaceId,
    NO_MEETING_NOTES,
    async (rt, ws) => {
      const { readMeetingNotes } = await import("../close-day-sources");
      return readMeetingNotes(rt, ws, {
        events: calendar.data.events,
        accounts: calendar.data.accounts,
        self: userId,
        shared: calendarShared.data,
        nowMs: Date.now(),
      });
    },
    stamp,
  );
  // A read that's on but hasn't answered yet counts as loading from the first
  // render (its fetch starts in an effect), so the tile never says "Nothing
  // left open" before it has heard back. The meetings' notes also wait on the
  // calendar (they're read after it), and on the desktop on the mail read.
  const mailOn = enabled && Boolean(getRuntime()?.email.engine);
  const mailWaits = mailOn && neverAnswered(waitingMail);
  return {
    catchupChat: useMemo(() => pendingWhile(catchupChat, chatOn), [catchupChat, chatOn]),
    meetingNotes: useMemo(
      () =>
        mailWaits && !meetingNotes.loading
          ? { ...meetingNotes, loading: true }
          : pendingWhile(meetingNotes, enabled),
      [meetingNotes, enabled, mailWaits],
    ),
  };
}

function neverAnswered(source: Pick<WidgetSource<unknown>, "updatedAt" | "error">): boolean {
  return (source.updatedAt ?? null) === null && !source.error;
}

/** The source, loading while it's on and has never answered (nor failed). */
export function pendingWhile<T>(source: WidgetSource<T>, on: boolean): WidgetSource<T> {
  const never = on && neverAnswered(source);
  return never && !source.loading ? { ...source, loading: true } : source;
}
