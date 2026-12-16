// /calendar URL search params (DF-2, mirrors tasks DF-1 / contacts FX-1).
// An inbound `?event=<id>` is a deep link to a calendar event: the page
// navigates to that event's day, selects it, and opens its detail (a widget
// row, a linked chip, a notification). The param is a consume-once command,
// not held selection — the anchor day persists per-device (view state), so
// clearing `?event` on apply keeps the URL clean without losing the day.
// HW-52: `?day=YYYY-MM-DD` is the same kind of command for a day (Home's
// Month: its title and ⌘-click open Calendar there). The page moves to it and
// clears the param; the view (day, week, month) stays the person's.

import type { CalendarEventModel } from "./events";
import { localDayKey, parseDayKey } from "./lens";

export type CalendarSearch = {
  event?: string;
  /** A day to land on, "2026-12-16" (HW-52). */
  day?: string;
};

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** A real day: "2026-13-45" has the shape but would roll over to another date. */
function isDayKey(value: string): boolean {
  if (!DAY_KEY.test(value)) return false;
  const day = parseDayKey(value);
  return day !== null && localDayKey(day) === value;
}

export function validateCalendarSearch(search: Record<string, unknown>): CalendarSearch {
  const event =
    typeof search.event === "string" && search.event.length > 0 ? search.event : undefined;
  const day = typeof search.day === "string" && isDayKey(search.day) ? search.day : undefined;
  return { ...(event ? { event } : {}), ...(day ? { day } : {}) };
}

// ── inbound-target resolution ────────────────────────────────────────────────
// Pure: an inbound `?event=` is a native/mirrored event id (navigate to its
// series-anchor day + select) or unknown/stale (degrade quietly, never crash).
// `startsAt` is the ISO series start; the page turns it into a day key + the
// first occurrence's chip key.

export type CalendarDeepLinkTarget =
  { kind: "event"; eventId: string; startsAt: string } | { kind: "none" };

export function resolveCalendarDeepLink(
  id: string,
  ctx: { events: ReadonlyArray<Pick<CalendarEventModel, "id" | "startsAt">> },
): CalendarDeepLinkTarget {
  if (!id) return { kind: "none" };
  const event = ctx.events.find((e) => e.id === id);
  if (event?.startsAt) return { kind: "event", eventId: event.id, startsAt: event.startsAt };
  return { kind: "none" };
}
