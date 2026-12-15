/** The web runtime's new-booking-link calls (SN-9): the host's public face, the insert, video. */

import { isMissingReminderColumn } from "./booking-link-columns";
import type { CalendarRuntime } from "./runtime.types";
import { supabaseClient } from "./runtime.web.client";
import { getAuthedUserOrThrow } from "./runtime.web.shared";

export const webCalendarBookingLinks: Pick<
  CalendarRuntime,
  "bookingHost" | "createBookingLink" | "bookingVideo"
> = {
  async bookingHost(userId) {
    const failed = new Error(
      "Couldn't read your profile, so the link wasn't saved. Check your connection and try again.",
    );
    const [user, profile] = await Promise.all([
      getAuthedUserOrThrow().catch(() => {
        throw failed;
      }),
      supabaseClient
        .from("profiles")
        .select("display_name, avatar_url")
        .eq("id", userId)
        .maybeSingle(),
    ]);
    if (!user || profile.error) throw failed;
    return {
      email: user.email ?? null,
      displayName: profile.data?.display_name ?? null,
      avatarUrl: profile.data?.avatar_url ?? null,
    };
  },
  async createBookingLink(row) {
    let { data, error } = await supabaseClient
      .from("exposed_slot_links")
      .insert(row)
      .select("id")
      .single();
    if (isMissingReminderColumn(error) && row.guest_reminder_minutes !== undefined) {
      const { guest_reminder_minutes: _dropped, ...rest } = row;
      ({ data, error } = await supabaseClient
        .from("exposed_slot_links")
        .insert(rest)
        .select("id")
        .single());
    }
    if (error || !data) throw error ?? new Error("Could not save the link.");
    return data.id;
  },
  async bookingVideo() {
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
  },
};
