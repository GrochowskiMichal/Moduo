// HW-16 — Close the day's two Home reads: Catch up's open items with the
// messages they name (chat asked of you), and which of today's meetings have
// a linked note (one links read per meeting, read again when the calendar or
// the day changes). Both load their code on demand.

import { useMemo } from "react";

import type { CalendarModuleBundle } from "@/features/calendar/events";
import { useToday } from "@/features/tasks/use-today";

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
  chatVisible,
  userId,
  workspaceId,
  calendar,
  calendarShared,
}: {
  enabled: boolean;
  chatVisible: boolean;
  userId: string | null;
  workspaceId: string | null;
  calendar: WidgetSource<CalendarModuleBundle>;
  calendarShared: WidgetSource<readonly { calendarId: string }[]>;
}) {
  const catchupChat = useSource<CatchupChatData>(
    "catchup-chat",
    enabled && chatVisible,
    userId,
    workspaceId,
    EMPTY_CATCHUP_CHAT,
    async (rt, ws) => {
      const { readCatchupChat } = await import("../close-day-sources");
      return readCatchupChat(rt, ws);
    },
  );
  const dayKey = useToday();
  const stamp = `${calendar.updatedAt ?? 0}:${calendar.data.events.length}:${calendarShared.data.length}:${dayKey}`;
  const meetingNotes = useSource<MeetingNotesData>(
    "meeting-notes",
    enabled && !calendar.loading,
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
  // left open" before it has heard back.
  const chatOn = enabled && chatVisible;
  return {
    catchupChat: useMemo(() => pendingWhile(catchupChat, chatOn), [catchupChat, chatOn]),
    meetingNotes: useMemo(() => pendingWhile(meetingNotes, enabled), [meetingNotes, enabled]),
  };
}

/** The source, loading while it's on and has never answered (nor failed). */
export function pendingWhile<T>(source: WidgetSource<T>, on: boolean): WidgetSource<T> {
  const never = on && (source.updatedAt ?? null) === null && !source.error;
  return never && !source.loading ? { ...source, loading: true } : source;
}
