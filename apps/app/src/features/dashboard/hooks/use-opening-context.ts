// HW-6 — what a page's "when" is checked against when Home opens (H36 b).
//
// Only what's already known at that moment counts: the clock in your Time &
// region zone, whether you're focusing (your Focus run, as Chat's "now" holds
// it), and whether you're in a meeting (your status says so, or an event in the
// calendar Home already holds is on now). Nothing here waits for a read: an
// answer that came later would switch the page under you, which a "when" never
// does.

import { useCallback, useEffect, useRef } from "react";

import type { CalendarModuleBundle } from "@/features/calendar/events";
import { expandEventOccurrences } from "@/features/calendar/recurrence-expand";
import { splitTeammateEvents } from "@/features/calendar/teammates";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { usePeopleNow } from "@/lib/statuses/store";
import { getResolvedTimeRegion } from "@/lib/time-region";
import { useAuth } from "@/providers/auth-provider";

import { peekDashboardSource } from "../context/dashboard-data-context";
import { type WhenContext, zonedClock } from "../engine/pages";

type CalendarEvent = CalendarModuleBundle["events"][number];

/** You said no to it (Google's response status on your own attendee row). */
function declined(e: Pick<CalendarEvent, "attendees">): boolean {
  return (e.attendees ?? []).some((a) => a.self && a.status === "declined");
}

/**
 * Whether one of your own timed meetings (not a Focus block, a hold, an
 * all-day event, one you declined or one on a teammate's shown calendar) is
 * on at `nowMs`.
 */
export function meetingOn(
  events: readonly CalendarEvent[],
  nowMs: number,
  shared: readonly { calendarId: string }[] = [],
  self: string | null = null,
): boolean {
  const { mine } = splitTeammateEvents(events, shared, self);
  return mine.some(
    (e) =>
      !e.deletedAt &&
      (self === null || !e.ownerId || e.ownerId === self) &&
      !e.allDay &&
      e.status !== "cancelled" &&
      (e.kind ?? "event") === "event" &&
      !declined(e) &&
      expandEventOccurrences(e, nowMs, nowMs + 1).length > 0,
  );
}

/** A getter for the context a "when" is checked against, read at the moment Home opens. */
export function useOpeningContext(): () => WhenContext {
  const { userId } = useAuth();
  const { selectedWorkspaceId } = useWorkspace();
  const now = usePeopleNow(userId, selectedWorkspaceId ?? null);
  const latest = useRef({ userId, selectedWorkspaceId, now });
  useEffect(() => {
    latest.current = { userId, selectedWorkspaceId, now };
  });

  return useCallback(() => {
    const { userId: me, selectedWorkspaceId: ws, now: people } = latest.current;
    const at = new Date();
    const mine = me ? people.people.get(me) : undefined;
    const calendar = peekDashboardSource<CalendarModuleBundle>("calendar", me, ws ?? null);
    const shared =
      peekDashboardSource<readonly { calendarId: string }[]>("calendar-shared", me, ws ?? null) ??
      [];
    return {
      ...zonedClock(at, getResolvedTimeRegion().timeZone),
      focusing: !!mine?.focusing,
      inMeeting:
        mine?.status?.preset === "meeting" ||
        (calendar ? meetingOn(calendar.events, at.getTime(), shared, me) : false),
    };
  }, []);
}
