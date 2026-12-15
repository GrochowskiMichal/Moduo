// Writing a booking link's row (`exposed_slot_links`): the one write both the rail's
// dialog and the bar's New → Booking link (SN-9) make. The table carries legacy CHECKs
// (video_provider, location_type, schedule_type), so the row is built in one place; the
// runtime's calendar port stores it.

import { isMissingReminderColumn } from "../../../lib/booking-link-columns";
import type { CalendarRuntime } from "../../../lib/runtime.types.calendar";
import { defaultBusyIds } from "../account-picks";
import type { CalendarAccountModel } from "../events";
import type { LinkDraft } from "../ui/booking-link-dialog";
import { DEFAULT_GUEST_REMINDER_MINUTES } from "../ui/booking-link-dialog";
import { DEFAULT_WEEKLY_HOURS, normalizeWeeklyHours } from "./slots";

export { isMissingReminderColumn };

/** A new link as the dialog starts it: 30 minutes, the default week, Google Meet. */
export function emptyLinkDraft(accounts: readonly CalendarAccountModel[]): LinkDraft {
  return {
    id: null,
    slotId: null,
    slug: null,
    name: "",
    description: "",
    durationMinutes: 30,
    bufferBefore: 0,
    bufferAfter: 0,
    horizonDays: 14,
    minNoticeMinutes: 240,
    hostTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    weeklyHours: normalizeWeeklyHours(DEFAULT_WEEKLY_HOURS),
    busyCalendarIds: defaultBusyIds([...accounts]),
    noteEnabled: true,
    guestsEnabled: true,
    questions: [],
    paused: false,
    video: "google_meet",
    guestReminderMinutes: DEFAULT_GUEST_REMINDER_MINUTES,
    cohostIds: [],
    savedCohostIds: [],
  };
}

/**
 * The row's fields from a draft, with the host's public name and picture read now. A failed
 * read is not "no name, no photo": saving the fallbacks would replace the host's public name
 * and picture on the link (644-1), so it throws instead.
 */
export async function linkPayload(
  calendar: Pick<CalendarRuntime, "bookingHost">,
  draft: LinkDraft,
  userId: string,
) {
  const name = draft.name.trim();
  const host = await calendar.bookingHost(userId);
  const email = host.email;
  return {
    email,
    payload: {
      name,
      link_name: name,
      description: draft.description.trim(),
      duration_minutes: draft.durationMinutes,
      buffer_before_minutes: draft.bufferBefore,
      buffer_after_minutes: draft.bufferAfter,
      date_range_days: draft.horizonDays,
      min_notice_minutes: draft.minNoticeMinutes,
      host_timezone: draft.hostTimeZone,
      weekly_hours: draft.weeklyHours,
      busy_calendar_ids: draft.busyCalendarIds,
      note_enabled: draft.noteEnabled,
      guests_enabled: draft.guestsEnabled,
      questions_json: draft.questions.filter((question) => question.label.trim()),
      paused: draft.paused,
      video_provider: draft.video,
      location_type: "video",
      schedule_type: "weekly",
      conflict_calendars: JSON.stringify(draft.busyCalendarIds),
      owner_email: email,
      owner_display_name: host.displayName || email || "Host",
      owner_avatar_url: host.avatarUrl,
      updated_at: new Date().toISOString(),
    },
  };
}

/** A new link's row: its id once stored. `slug` is the address it gets (`slugFor`). */
export async function insertLink(input: {
  calendar: Pick<CalendarRuntime, "bookingHost" | "createBookingLink">;
  draft: LinkDraft;
  workspaceId: string;
  userId: string;
  slug: string;
}): Promise<string> {
  const { calendar, draft, workspaceId, userId, slug } = input;
  const { email, payload } = await linkPayload(calendar, draft, userId);
  return calendar.createBookingLink({
    ...payload,
    // TX-6's column; the port drops it for a database without it yet.
    guest_reminder_minutes: draft.guestReminderMinutes,
    slot_id: crypto.randomUUID(),
    slug,
    owner_user_id: userId,
    owner_handle: (email ?? "host").split("@")[0] || "host",
    workspace_id: workspaceId,
  });
}
