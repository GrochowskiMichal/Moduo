// `/book`'s booking links (specs/mail-v4.md §4, 30 b): the person's open booking link
// from Calendar (CALR-17's `firstOpenBookingLink` and `bookingLink`), written as
// "moduo.app/b/northwind/rebrand, 1 hour, next 2 weeks". Calendar has no list of
// every link for Mail yet, so the real runtime offers the first open one; the v4
// fixture stands in with two.

import type { CalendarRuntime } from "@/lib/runtime.types.calendar";

import { bookingPublicUrl } from "../../calendar/booking/public-origin";
import type { BookingLink } from "./composer-editor";

/** "1 hour", "30 minutes", "1 hour 30 minutes". */
export function durationText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h ? `${h} ${h === 1 ? "hour" : "hours"}` : "";
  const mins = m ? `${m} ${m === 1 ? "minute" : "minutes"}` : "";
  return [hours, mins].filter(Boolean).join(" ") || "0 minutes";
}

/** "next week", "next 2 weeks", "next 10 days". */
export function rangeText(days: number): string {
  if (days === 7) return "next week";
  if (days > 0 && days % 7 === 0) return `next ${days / 7} weeks`;
  return `next ${days} ${days === 1 ? "day" : "days"}`;
}

export function bookingDetail(durationMinutes: number, rangeDays: number): string {
  return `${durationText(durationMinutes)}, ${rangeText(rangeDays)}`;
}

/** The first open booking link in the workspace, as `/book` offers it; [] without one. */
export async function loadRuntimeBookingLinks(
  calendar: Pick<CalendarRuntime, "firstOpenBookingLink" | "bookingLink">,
  input: { workspaceId: string; userId: string },
): Promise<BookingLink[]> {
  if (!calendar.firstOpenBookingLink) return [];
  const linkId = await calendar.firstOpenBookingLink(input);
  if (!linkId) return [];
  const got = await calendar.bookingLink({ linkId, workspaceId: input.workspaceId });
  if (!got) return [];
  const { link } = got;
  return [
    {
      id: link.id,
      name: link.name,
      url: bookingPublicUrl(link.slug, window.location),
      detail: bookingDetail(link.duration_minutes, link.date_range_days),
    },
  ];
}
