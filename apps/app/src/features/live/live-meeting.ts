// Which meeting Live shows (specs/live-capsules.md assumption 2; DI8, audit A3).
// Pure, with test vectors Moduo Native's screen edge ports, so every surface
// picks the same meeting.
//
// A meeting is a timed event on your calendar (your own, or an invitation
// mirrored from your Google or Microsoft account: the mirror writes you as its
// owner, `calendar_op_mirror_events`): not all-day, not cancelled, not
// declined by you, not focus time or a hold, and with other people or a
// meeting link. Back to back, the one in progress until it ends, then the
// next; overlapping, the one that started last. Focus's `nextMeeting()`
// (features/tasks/focus-screen.ts) keeps its own, narrower rule for the
// divider.

import type { CalendarEventModel } from "../calendar/events";
import { meetingLinkOf } from "../calendar/meeting-link";
import { expandEventOccurrences } from "../calendar/recurrence-expand";
import { MEETING_LEAD_MS } from "./live-words";

export { MEETING_LEAD_MS };

/** What the rule reads of an event. */
export type MeetingEvent = Pick<
  CalendarEventModel,
  | "id"
  | "title"
  | "startsAt"
  | "endsAt"
  | "allDay"
  | "rrule"
  | "status"
  | "deletedAt"
  | "ownerId"
  | "kind"
  | "attendees"
  | "conferenceUrl"
  | "location"
  | "description"
  | "exdates"
  | "seriesId"
>;

/** The meeting that counts now: this occurrence, and whether it's on. */
export interface LiveMeeting<E extends MeetingEvent = CalendarEventModel> {
  event: E;
  startMs: number;
  endMs: number;
  phase: "soon" | "on";
  joinUrl: string | null;
}

/** The pick, with the moment it was made (what the capsule's words need). */
export type LiveMeetingNow = LiveMeeting & { nowMs: number };

const DAY_MS = 24 * 60 * 60_000;

/** Timed, standing, yours, not declined, not focus time or a hold, with people or a link. */
function isMeeting(e: MeetingEvent, me: string): boolean {
  if (e.deletedAt || e.allDay || e.status === "cancelled") return false;
  if (e.ownerId !== me) return false;
  if (e.kind === "focus" || e.kind === "hold") return false;
  const people = e.attendees ?? [];
  if (people.some((a) => a.self && a.status === "declined")) return false;
  return people.some((a) => !a.self) || meetingLinkOf(e) !== null;
}

/** Of two candidates at the same start, the one with a link, then the lower id. */
function beats<E extends MeetingEvent>(a: LiveMeeting<E>, b: LiveMeeting<E>): boolean {
  if (a.startMs !== b.startMs) return false;
  if (!!a.joinUrl !== !!b.joinUrl) return !!a.joinUrl;
  return a.event.id < b.event.id;
}

/** Every occurrence of a meeting that is on at `nowMs` or starts within the lead. */
function candidates<E extends MeetingEvent>(
  events: readonly E[],
  me: string,
  nowMs: number,
): LiveMeeting<E>[] {
  // An override goes with its series: a deleted series takes it along.
  const deleted = new Set(events.filter((e) => e.deletedAt).map((e) => e.id));
  const out: LiveMeeting<E>[] = [];
  for (const event of events) {
    if (event.seriesId && deleted.has(event.seriesId)) continue;
    if (!isMeeting(event, me)) continue;
    const joinUrl = meetingLinkOf(event)?.url ?? null;
    for (const occ of expandEventOccurrences(event, nowMs - DAY_MS, nowMs + DAY_MS)) {
      const phase = phaseAt(occ, nowMs);
      if (phase) out.push({ event, startMs: occ.startMs, endMs: occ.endMs, phase, joinUrl });
    }
  }
  return out;
}

/** On between its start and its end; soon within the lead before it; else neither. */
function phaseAt(occ: { startMs: number; endMs: number }, nowMs: number): "on" | "soon" | null {
  if (occ.startMs <= nowMs) return nowMs < occ.endMs ? "on" : null;
  return occ.startMs - nowMs <= MEETING_LEAD_MS ? "soon" : null;
}

/**
 * The meeting Live shows at `nowMs`: in progress first (of several, the one
 * that started last), else the first to start within 10 minutes. Repeats
 * count per occurrence. Null when there's none.
 */
export function liveMeeting<E extends MeetingEvent>(
  events: readonly E[],
  me: string | null,
  nowMs: number,
): LiveMeeting<E> | null {
  if (!me) return null;
  let on: LiveMeeting<E> | null = null;
  let soon: LiveMeeting<E> | null = null;
  for (const pick of candidates(events, me, nowMs)) {
    if (pick.phase === "on") {
      if (!on || pick.startMs > on.startMs || beats(pick, on)) on = pick;
    } else if (!soon || pick.startMs < soon.startMs || beats(pick, soon)) {
      soon = pick;
    }
  }
  return on ?? soon;
}
