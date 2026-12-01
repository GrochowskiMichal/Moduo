/**
 * booking-public's open times (booking-live-availability): the host's busy
 * time for a window (their counted calendars, read live where the server can
 * reach them, else the mirror while fresh; Moduo events, work sessions, the
 * link's bookings) and the times it leaves open, for one host, every host of a
 * collective link, or an offer's own times.
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2?target=deno";

import {
  busyFromHostEvents,
  busyIds,
  CalendarRefusedError,
  hostCalendarGate,
  intersectDates,
  readHostEvents,
} from "../_shared/booking-busy.ts";
import { sessionBusyIntervals, TASKS_BUSY_ID } from "../_shared/booking-sessions.ts";
import { googleClients } from "../_shared/google-token.ts";
import {
  computeOpenSlots,
  type Interval,
  normalizeWeeklyHours,
} from "../../../apps/app/src/features/calendar/booking/slots.ts";
import { hostLive } from "./live.ts";
import { freeOfferSlots, type LoadedOffer, offerSlots } from "./offer.ts";

const ENC = Deno.env.get("MODUO_TOKEN_ENCRYPTION_SECRET") ?? "";
const GOOGLE_CLIENTS = googleClients((name) => Deno.env.get(name));

export type LinkRow = {
  id: string;
  slot_id: string;
  slug: string;
  name: string;
  description: string;
  duration_minutes: number;
  buffer_before_minutes: number;
  buffer_after_minutes: number;
  date_range_days: number;
  min_notice_minutes: number;
  host_timezone: string;
  weekly_hours: unknown;
  busy_calendar_ids: unknown;
  note_enabled: boolean;
  guests_enabled: boolean;
  questions_json: unknown;
  paused: boolean;
  video_provider: string | null;
  owner_user_id: string;
  owner_email: string | null;
  owner_display_name: string | null;
  owner_avatar_url: string | null;
  workspace_id: string | null;
};

/**
 * An open offer's times the host is still free for (their busy calendars as the
 * link reads them, bookings through the link included), its own holds aside.
 * null when the busy read fails: "can't check times", never every time free.
 */
export async function offerOpenSlots(
  db: SupabaseClient,
  link: LinkRow,
  found: LoadedOffer<LinkRow>,
  now: Date,
  fresh: boolean,
): Promise<Date[] | null> {
  const slots = offerSlots(found.offer, found.times, now);
  if (slots.length === 0) return slots;
  const last = new Date(Math.max(...found.times.map((t) => Date.parse(t.end_at))));
  try {
    const busy = await busyIntervals(db, link, now, last, fresh);
    return freeOfferSlots(slots, found.offer.duration_minutes, busy, found.times);
  } catch (err) {
    if (err instanceof CalendarRefusedError) throw err;
    console.error("[booking-public] offer availability read failed:", err);
    return null;
  }
}

export async function busyIntervals(
  db: SupabaseClient,
  link: LinkRow,
  from: Date,
  to: Date,
  fresh: boolean,
): Promise<Interval[]> {
  const ids = new Set(busyIds(link.busy_calendar_ids));
  // Every counted calendar is read live where the server can reach it; one it
  // can't is served from the mirror only while that is fresh (hostCalendarGate).
  const accounts = db
    .from("calendar_accounts")
    .select("id, provider, external_id, sync_token, status, last_sync_at")
    .eq("workspace_id", link.workspace_id ?? "")
    .eq("owner_id", link.owner_user_id)
    .is("deleted_at", null);
  const live = await hostCalendarGate(() => accounts, ids, (rows) =>
    hostLive(db, { link, accounts: rows, ids }, { from, to, fresh }, { encSecret: ENC, googleClients: GOOGLE_CLIENTS }),
  );
  // PERM-0: only the host's own calendar decides their availability (a
  // teammate's events must neither block slots nor be inferable here), with
  // repeats expanded over the window on the server. A day either side, so an
  // occurrence inside a buffer of the first or last slot still counts.
  const rows = await readHostEvents((fn, args, page) => db.rpc(fn, args).range(page.from, page.to), {
    workspaceId: link.workspace_id,
    hostId: link.owner_user_id,
    from: new Date(from.getTime() - 86_400_000),
    to: new Date(to.getTime() + 86_400_000),
    zone: link.host_timezone,
  });
  const intervals: Interval[] = busyFromHostEvents(rows, ids);

  // TV-D10 (default d): the host's work sessions from Tasks, when the link's
  // busy list has them. Times only; a guest never learns what the work is.
  if (ids.has(TASKS_BUSY_ID) && link.workspace_id) {
    intervals.push(
      ...(await sessionBusyIntervals(db, {
        workspaceId: link.workspace_id,
        userId: link.owner_user_id,
        from,
        to,
      })),
    );
  }

  const bookings = await db
    .from("slot_bookings")
    .select("start_at, end_at, status, updated_at")
    .eq("slot_id", link.slot_id)
    .in("status", ["pending", "confirmed"])
    .lt("start_at", to.toISOString())
    .gt("end_at", from.toISOString());
  // Booked times hide slots: a failed read must not offer them again.
  if (bookings.error) throw new Error(`bookings: ${bookings.error.message}`);
  const staleBefore = Date.now() - 5 * 60_000;
  for (const row of bookings.data ?? []) {
    if (row.status === "pending" && Date.parse(String(row.updated_at)) < staleBefore) continue;
    intervals.push({
      start: new Date(String(row.start_at)),
      end: new Date(String(row.end_at)),
    });
  }

  // Mirrored rows stay counted beside the live blocks: never fewer busy times than either.
  for (const block of live) {
    intervals.push({ start: new Date(block.start), end: new Date(block.end) });
  }
  return intervals;
}

export async function collectiveOpenSlots(
  db: SupabaseClient,
  link: LinkRow,
  now: Date,
  horizonEnd: Date,
  fresh: boolean,
): Promise<Date[] | "paused"> {
  const hosts = await db
    .from("booking_link_hosts")
    .select("user_id, status")
    .eq("link_id", link.id);
  const rows = (hosts.data ?? []) as { user_id: string; status: string }[];
  if (rows.some((row) => row.status !== "accepted")) return "paused";
  const people = [link.owner_user_id, ...rows.map((row) => row.user_id)];
  // Every host at once: each one's calendars are read live in parallel too.
  const lists = await Promise.all(
    people.map(async (person) => {
      const busy = await busyIntervals(db, { ...link, owner_user_id: person }, now, horizonEnd, fresh);
      return openSlots({ ...link, owner_user_id: person }, busy, now);
    }),
  );
  return intersectDates(lists);
}

export function openSlots(link: LinkRow, busy: Interval[], now: Date): Date[] {
  return computeOpenSlots({
    now,
    hostTimeZone: link.host_timezone || "UTC",
    weeklyHours: normalizeWeeklyHours(link.weekly_hours),
    durationMinutes: link.duration_minutes,
    bufferBeforeMinutes: link.buffer_before_minutes,
    bufferAfterMinutes: link.buffer_after_minutes,
    horizonDays: link.date_range_days,
    minNoticeMinutes: link.min_notice_minutes,
    busy,
  });
}

