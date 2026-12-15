// Writing a booking link's row (`exposed_slot_links`): the one write both the rail's
// dialog and the bar's New → Booking link (SN-9) make. The table carries legacy CHECKs
// (video_provider, location_type, schedule_type), so the row is built in one place.

import { supabaseClient } from "../../../lib/runtime.web.client";
import { defaultBusyIds } from "../account-picks";
import type { CalendarAccountModel } from "../events";
import type { LinkDraft } from "../ui/booking-link-dialog";
import { DEFAULT_GUEST_REMINDER_MINUTES } from "../ui/booking-link-dialog";
import { DEFAULT_WEEKLY_HOURS, normalizeWeeklyHours } from "./slots";

/** PostgREST's answer when a written column doesn't exist (the migration isn't applied yet). */
export function isMissingReminderColumn(
  error: { code?: string; message?: string } | null,
): boolean {
  return (
    !!error &&
    (error.code === "PGRST204" || error.code === "42703") &&
    (error.message ?? "").includes("guest_reminder_minutes")
  );
}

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
export async function linkPayload(draft: LinkDraft, userId: string) {
  const name = draft.name.trim();
  const user = await supabaseClient.auth.getUser();
  const profile = await supabaseClient
    .from("profiles")
    .select("display_name, avatar_url")
    .eq("id", userId)
    .maybeSingle();
  if (user.error || profile.error) {
    throw new Error(
      "Couldn't read your profile, so the link wasn't saved. Check your connection and try again.",
    );
  }
  const email = user.data.user?.email ?? null;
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
      owner_display_name: profile.data?.display_name || email || "Host",
      owner_avatar_url: profile.data?.avatar_url ?? null,
      updated_at: new Date().toISOString(),
    },
  };
}

/** A new link's row: its id once stored. `slug` is the address it gets (`slugFor`). */
export async function insertLink(input: {
  draft: LinkDraft;
  workspaceId: string;
  userId: string;
  slug: string;
}): Promise<string> {
  const { draft, workspaceId, userId, slug } = input;
  const { email, payload } = await linkPayload(draft, userId);
  // TX-6's column; a database without it yet saves the rest (the reminder
  // then stays at the default the migration gives every link).
  const withReminder = { ...payload, guest_reminder_minutes: draft.guestReminderMinutes };
  const fresh = {
    slot_id: crypto.randomUUID(),
    slug,
    owner_user_id: userId,
    owner_handle: (email ?? "host").split("@")[0] || "host",
    workspace_id: workspaceId,
  };
  let { data: inserted, error: insertError } = await supabaseClient
    .from("exposed_slot_links")
    .insert({ ...withReminder, ...fresh })
    .select("id")
    .single();
  if (isMissingReminderColumn(insertError)) {
    ({ data: inserted, error: insertError } = await supabaseClient
      .from("exposed_slot_links")
      .insert({ ...payload, ...fresh })
      .select("id")
      .single());
  }
  if (insertError || !inserted) throw insertError ?? new Error("Could not save the link.");
  return inserted.id;
}

/** Whether Google (for Meet) is connected for booking links, and Zoom; false when it can't tell. */
export async function bookingVideoConnected(): Promise<{ google_meet: boolean; zoom: boolean }> {
  const [google, zoom] = await Promise.all([
    supabaseClient.rpc("booking_google_connected").then(
      (r) => !r.error && Boolean(r.data),
      () => false,
    ),
    supabaseClient.functions.invoke("booking-zoom-connect", { body: { action: "status" } }).then(
      (r) => !r.error && (r.data as { connected?: unknown } | null)?.connected === true,
      () => false,
    ),
  ]);
  return { google_meet: google, zoom };
}

/** Soft delete: the slug stops working, cancel links for booked meetings keep working. */
export async function deleteLink(id: string): Promise<void> {
  const { error } = await supabaseClient
    .from("exposed_slot_links")
    .update({ deleted_at: new Date().toISOString(), paused: true })
    .eq("id", id);
  if (error) throw error;
}
