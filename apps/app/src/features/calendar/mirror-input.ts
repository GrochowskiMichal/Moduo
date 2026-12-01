// The calendar_op_mirror_events input shapes. No imports: the server-side sync
// (supabase/functions/_shared/calendar-server-sync.ts) loads mirror.ts and
// ics-mirror.ts, which take their types from here, under Deno.

/** One person on an event, as calendar_op_event_create/update store them. */
export type CalendarAttendee = {
  email: string;
  name: string;
  /** Google's response status words ("needsAction", "accepted", …). */
  status: string;
  /** The account's own person (Google's `self`). */
  self?: boolean;
};

/** One provider event as the desktop sync engine hands it to the mirror op. */
export type CalendarMirrorEventInput = {
  externalEventId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay?: boolean;
  rrule?: string | null;
  status?: string;
  description?: string;
  calendarId?: string;
  /** The place. Sent only when the provider has one. */
  location?: string;
  /** The provider's meeting link (CALR-6). Sent only when there is one; absent keeps the stored link. */
  conferenceUrl?: string | null;
  /** The provider's privacy (CALR-8). Absent keeps the stored value. */
  isPrivate?: boolean;
  /** The provider's guests (CALR-8), the list as a whole. Absent keeps the stored ones. */
  attendees?: CalendarAttendee[];
  /** A repeat instance's recurringEventId (CALR-11). Absent keeps the stored one. */
  externalSeriesId?: string;
  /** A repeat instance's originalStartTime as an ISO instant (CALR-11). Absent keeps the stored one. */
  originalStart?: string;
  /** Google's iCalUID. Absent keeps the stored one. */
  iCalUID?: string;
  /** Google's organizer.self. Sent only when Google names an organizer; absent keeps the stored one. */
  isOrganizer?: boolean;
};
