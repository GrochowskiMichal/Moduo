/**
 * Public booking API. Deploy with verify_jwt = false — guests have no session.
 * The slug (and the cancel token) are the capability. Writes go through
 * service_role and booking_op_commit / booking_op_release.
 *
 * POST { action: "preview", slug, timeZone }
 * POST { action: "book", slug, start, timeZone, name, email, note, guests, answers, video, origin }
 * An offer (/book/r/<slug>) sends `offer: <slug>` instead of `slug` (offer.ts).
 *
 * `book` is rate-limited per IP and per host (booking_rate_check). `origin` is
 * only a hint for which of our own hosts the guest email's cancel link uses;
 * an unknown value gets moduo.app (see _shared/app-origin.ts).
 *
 * Emails (TX-5): `book` and `cancel` queue the booking emails through
 * `email_enqueue`; `email-worker` renders and sends them. Which ones, and
 * with what, is decided in `emails.ts` (pure, unit-tested).
 *
 * A link's video_provider is google_meet, zoom, or guest_choice. The guest only
 * ever sees platforms the host has connected (Google refresh token / Zoom login).
 * POST { action: "cancel-preview", token }
 * POST { action: "cancel", token }
 */

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2?target=deno";

import {
  createGoogleMeetEvent,
  deleteGoogleEvent,
  googleFreeBusy,
  googleUserEmail,
} from "../_shared/google-calendar.ts";
import { googleAccessForRow, googleClients, type GoogleTokenRow } from "../_shared/google-token.ts";
import {
  appOrigin,
  bookingCancelUrl,
  bookingOrigin,
  CANONICAL_BOOKING_ORIGIN,
} from "../_shared/app-origin.ts";
import {
  busyFromHostEvents,
  busyIds,
  CalendarRefusedError,
  hostCalendarGate,
  intersectDates,
  readHostEvents,
} from "../_shared/booking-busy.ts";
import { sessionBusyIntervals, TASKS_BUSY_ID } from "../_shared/booking-sessions.ts";
import { clientIp } from "../_shared/client-ip.ts";
import { escapeHtml, singleLine } from "../_shared/escape.ts";
import { getDefaultSecretKey } from "../_shared/secret-keys.ts";
import {
  createZoomMeeting,
  deleteZoomMeeting,
  zoomAccess,
  zoomConfigured,
  zoomConnected,
  zoomMeetingIdFromLink,
} from "../_shared/zoom.ts";
import {
  type BookingFacts,
  bookEmails,
  cancelEmails,
  type EnqueueRequest,
  emailContext,
  guestTimeZone,
} from "./emails.ts";
import {
  bookOffer,
  commitFailure,
  freeOfferSlots,
  guestPageUrl,
  type LoadedOffer,
  loadOffer,
  offerSlots,
  offerState,
  rebookSlug,
} from "./offer.ts";
import { isEmailAddress, parseGuestEmails } from "../../../apps/app/src/features/calendar/booking/guests.ts";
import {
  computeOpenSlots,
  normalizeWeeklyHours,
  type Interval,
} from "../../../apps/app/src/features/calendar/booking/slots.ts";
import {
  pickVideo,
  VIDEO_LABEL,
  type VideoProvider,
  videoOptions,
  videoSetting,
} from "../../../apps/app/src/features/calendar/booking/video.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SECRET = getDefaultSecretKey();
const ENC = Deno.env.get("MODUO_TOKEN_ENCRYPTION_SECRET") ?? "";
const GOOGLE_CLIENTS = googleClients((name) => Deno.env.get(name));
const APP_ORIGIN = appOrigin(Deno.env.get("APP_URL"));

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type LinkRow = {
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

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, ...headers, "content-type": "application/json; charset=utf-8" },
  });
}

// IPs are never stored raw: HMAC-SHA256 keyed with the project secret key,
// same as waitlist-join (different prefix, so the two ledgers don't correlate).
const hmacKey = crypto.subtle.importKey(
  "raw",
  new TextEncoder().encode(SECRET),
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign"],
);

async function hashIp(ip: string): Promise<string> {
  const sig = await crypto.subtle.sign(
    "HMAC",
    await hmacKey,
    new TextEncoder().encode(`booking:v1:${ip}`),
  );
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Counts this booking and says whether it may go ahead: 10 per IP per hour,
 * then 30 per host per hour, enforced atomically in SQL. No platform-wide
 * cap, so a burst can only ever throttle one host. Called once the request is
 * a valid booking of an offered slot, just before anything is created or
 * sent, so junk requests and a guest's own typos don't use up anyone's
 * budget. Only a missing function (deployed before its migration) lets
 * bookings through unchecked; any other error or answer stops them.
 */
async function bookingGate(
  db: SupabaseClient,
  req: Request,
  ownerId: string,
): Promise<"ok" | "rate_limited" | "host_busy" | "error"> {
  const { data, error } = await db.rpc("booking_rate_check", {
    p_ip_hash: await hashIp(clientIp(req)),
    p_owner_id: ownerId,
  });
  if (!error) {
    if (data === "ok" || data === "rate_limited" || data === "host_busy") return data;
    console.error("[booking-public] rate check returned", data);
    return "error";
  }
  console.error("[booking-public] rate check failed:", error.code, error.message);
  return error.code === "PGRST202" ? "ok" : "error";
}

async function loadLink(db: SupabaseClient, slug: string): Promise<LinkRow | null> {
  const res = await db
    .from("exposed_slot_links")
    .select("*")
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();
  if (res.error || !res.data) return null;
  return res.data as LinkRow;
}

/** The request's link: by the offer (overlaid) when it names one, else by its slug. */
async function requestedLink(db: SupabaseClient, body: Record<string, unknown>) {
  const offer = typeof body.offer === "string" ? body.offer.trim() : "";
  if (offer) {
    const found = await loadOffer<LinkRow>(db, offer);
    return { link: found?.link ?? null, found };
  }
  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  return { link: slug ? await loadLink(db, slug) : null, found: null };
}

/**
 * An open offer's times the host is still free for (their busy calendars as the
 * link reads them, bookings through the link included), its own holds aside.
 * null when the busy read fails: "can't check times", never every time free.
 */
async function offerOpenSlots(
  db: SupabaseClient,
  link: LinkRow,
  found: LoadedOffer<LinkRow>,
  now: Date,
  access: GoogleAccess | null,
): Promise<Date[] | null> {
  const slots = offerSlots(found.offer, found.times, now);
  if (slots.length === 0) return slots;
  const last = new Date(Math.max(...found.times.map((t) => Date.parse(t.end_at))));
  try {
    const busy = await busyIntervals(db, link, now, last, access);
    return freeOfferSlots(slots, found.offer.duration_minutes, busy, found.times);
  } catch (err) {
    if (err instanceof CalendarRefusedError) throw err;
    console.error("[booking-public] offer availability read failed:", err);
    return null;
  }
}

/** A picked, released or expired offer's answer: a 409 to book, its status to preview. */
function offerClosed(found: LoadedOffer<LinkRow>, action: string, base: object): Response | null {
  const status = offerState(found.offer, new Date());
  if (status === "open") return null;
  if (action === "book") return json({ error: "offer_closed" }, 409);
  return json({ ...base, slots: [], offer: { status } });
}

type GoogleAccess = { accessToken: string; email: string | null };

async function googleAccess(db: SupabaseClient, userId: string): Promise<GoogleAccess | null> {
  if (!ENC || GOOGLE_CLIENTS.length === 0) return null;
  const row = await db
    .from("user_integrations")
    .select("id, refresh_token_enc, access_token_enc, token_expiry")
    .eq("user_id", userId)
    .eq("provider", "google_calendar")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (row.error || !row.data) return null;
  const access = await googleAccessForRow(
    { db, encSecret: ENC, clients: GOOGLE_CLIENTS },
    userId,
    row.data as GoogleTokenRow,
  );
  if (!access) return null;
  const email = await googleUserEmail(access);
  return { accessToken: access, email };
}

async function busyIntervals(
  db: SupabaseClient,
  link: LinkRow,
  from: Date,
  to: Date,
  google: GoogleAccess | null,
): Promise<Interval[]> {
  const ids = new Set(busyIds(link.busy_calendar_ids));
  // A stale counted calendar refuses the booking (hostCalendarGate).
  const accounts = db
    .from("calendar_accounts")
    .select("id, provider, external_id, status, last_sync_at")
    .eq("workspace_id", link.workspace_id ?? "")
    .eq("owner_id", link.owner_user_id)
    .is("deleted_at", null);
  const live = await hostCalendarGate(
    () => accounts,
    ids,
    google && {
      email: google.email,
      read: () => googleFreeBusy(google.accessToken, from.toISOString(), to.toISOString()),
    },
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

  for (const block of live ?? []) {
    intervals.push({ start: new Date(block.start), end: new Date(block.end) });
  }
  return intervals;
}

/** The host's calendar account row that mirrors their primary Google calendar. */
async function googleMirrorAccount(
  db: SupabaseClient,
  link: LinkRow,
  email: string,
): Promise<{ id: string; calendarId: string } | null> {
  if (!link.workspace_id) return null;
  const address = email.toLowerCase();
  const primary = `google:${address}:${address}`;
  const res = await db
    .from("calendar_accounts")
    .select("id, external_id")
    .eq("workspace_id", link.workspace_id)
    .eq("owner_id", link.owner_user_id)
    .eq("provider", "google")
    .is("deleted_at", null)
    .in("external_id", [primary, `google:${address}`]);
  const rows = (res.data ?? []) as { id: string; external_id: string }[];
  const row = rows.find((item) => item.external_id === primary) ?? rows[0];
  return row ? { id: String(row.id), calendarId: primary } : null;
}

/** The link's open times: preview, an offer's times and book all pass this one gate. */
async function availability(
  db: SupabaseClient,
  link: LinkRow,
  found: LoadedOffer<LinkRow> | null,
  span: { now: Date; end: Date; access: GoogleAccess | null },
  action: string,
  base: object,
): Promise<Date[] | "paused" | Response> {
  try {
    const open = found
      ? await offerOpenSlots(db, link, found, span.now, span.access)
      : await collectiveOpenSlots(db, link, span.now, span.end);
    // A busy read that failed answers "can't check times", never every slot free.
    return open ?? json({ error: "unavailable" }, 503);
  } catch (err) {
    if (!(err instanceof CalendarRefusedError)) {
      console.error("[booking-public] availability read failed:", err);
      return json({ error: "unavailable" }, 503);
    }
    console.warn("[booking-public] calendar not current:", link.id, err.accountId, err.reason);
    if (action === "book") return json({ error: "calendar_unavailable" }, 409);
    const offer = found && { offer: { status: "open" } };
    return json({ ...base, calendarUnavailable: true, slots: [], ...offer });
  }
}

async function collectiveOpenSlots(
  db: SupabaseClient,
  link: LinkRow,
  now: Date,
  horizonEnd: Date,
): Promise<Date[] | "paused"> {
  const hosts = await db
    .from("booking_link_hosts")
    .select("user_id, status")
    .eq("link_id", link.id);
  const rows = (hosts.data ?? []) as { user_id: string; status: string }[];
  if (rows.some((row) => row.status !== "accepted")) return "paused";
  const people = [link.owner_user_id, ...rows.map((row) => row.user_id)];
  const lists: Date[][] = [];
  for (const person of people) {
    const access = await googleAccess(db, person).catch(() => null);
    const busy = await busyIntervals(db, { ...link, owner_user_id: person }, now, horizonEnd, access);
    lists.push(openSlots({ ...link, owner_user_id: person }, busy, now));
  }
  return intersectDates(lists);
}

function openSlots(link: LinkRow, busy: Interval[], now: Date): Date[] {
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

function publicAvatar(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim();
  if (url.startsWith("https://")) return url;
  if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) return url;
  return null;
}

/** The name and photo on the profile right now, not the copy saved with the link. */
async function hostIdentity(
  db: SupabaseClient,
  link: LinkRow,
): Promise<{ name: string; avatarUrl: string | null }> {
  const fallbackName = link.owner_display_name?.trim() || "Moduo";
  const fallbackAvatar = publicAvatar(link.owner_avatar_url);
  if (!link.owner_user_id) return { name: fallbackName, avatarUrl: fallbackAvatar };
  const profile = await db
    .from("profiles")
    .select("display_name, avatar_url")
    .eq("id", link.owner_user_id)
    .maybeSingle();
  const liveName =
    typeof profile.data?.display_name === "string" ? profile.data.display_name.trim() : "";
  return {
    name: liveName || fallbackName,
    avatarUrl: publicAvatar(profile.data?.avatar_url) || fallbackAvatar,
  };
}

function publicLink(
  link: LinkRow,
  host: { name: string; avatarUrl: string | null },
  video: VideoProvider[],
) {
  return {
    slug: link.slug,
    name: link.name,
    description: link.description,
    durationMinutes: link.duration_minutes,
    hostName: host.name,
    hostAvatarUrl: host.avatarUrl,
    hostTimeZone: link.host_timezone || "UTC",
    noteEnabled: link.note_enabled,
    guestsEnabled: link.guests_enabled === true,
    questions: Array.isArray(link.questions_json) ? link.questions_json : [],
    video: video[0] ?? null,
    videoOptions: video,
    paused: link.paused || video.length === 0,
  };
}

/**
 * The host's own inbox (their Moduo account), for the host emails. `account`
 * is that address only when it was read from Auth (verified at sign-in), never
 * the link's `owner_email`, which the owner can write.
 */
async function hostInbox(
  db: SupabaseClient,
  link: LinkRow,
): Promise<{ email: string; userId: string | null; account: string }> {
  const fallback = (link.owner_email ?? "").trim();
  if (!link.owner_user_id) return { email: fallback, userId: null, account: "" };
  const user = await db.auth.admin.getUserById(link.owner_user_id).catch(() => null);
  // Confirmed only: "Confirm email" is on in prod, but a local stack may not be.
  const account = user?.data?.user?.email_confirmed_at ? user.data.user.email?.trim() || "" : "";
  return { email: account || fallback, userId: link.owner_user_id, account };
}

/**
 * The address guest emails and calendar files name as the host (ORGANIZER,
 * Reply-To): the connected Google account or the Moduo account, both verified.
 * Guests are anyone the booker typed, so a typed address would let a host send
 * a "reply to security@bank.example" from our domain.
 */
function verifiedHostEmail(
  access: { email: string | null } | null,
  inbox: { account: string },
): string {
  return access?.email?.trim() || inbox.account;
}

/**
 * Queues the booking's emails. Never throws: the booking (or the cancel) has
 * already happened, so a queue failure is logged, not shown to the guest.
 */
async function queueEmails(
  db: SupabaseClient,
  enqueue: EnqueueRequest[],
  cancelPrefixes: string[] = [],
): Promise<void> {
  // Independent rows (each has its own dedupe key), so they go in parallel.
  await Promise.all([
    ...cancelPrefixes.map(async (prefix) => {
      const { error } = await db.rpc("email_cancel", { p_dedupe_key_prefix: prefix });
      if (error) console.error("[booking-public] email_cancel failed:", error.code, error.message);
    }),
    ...enqueue.map(async (request) => {
      const { error } = await db.rpc("email_enqueue", {
        p_kind: request.kind,
        p_to_email: request.to,
        p_to_user_id: request.toUserId,
        p_payload: request.payload,
        p_dedupe_key: request.dedupeKey,
        p_send_after: null,
      });
      if (error) console.error("[booking-public] email_enqueue failed:", request.kind, error.code, error.message);
    }),
  ]);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const action = typeof body.action === "string" ? body.action : "";
  const db = createClient(SUPABASE_URL, SECRET, { auth: { persistSession: false } });

  if (action === "cancel-preview" || action === "cancel") {
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!token) return json({ error: "not_found" }, 404);
    const booking = await db
      .from("slot_bookings")
      .select("*")
      .eq("cancel_token", token)
      .maybeSingle();
    if (booking.error || !booking.data) return json({ error: "not_found" }, 404);
    const row = booking.data as {
      id: string;
      status: string;
      start_at: string;
      end_at: string;
      slot_id: string;
      meeting_id: string | null;
      meeting_link: string | null;
      calendar_event_id: string | null;
      attendee_name: string;
      attendee_email: string;
      guest_emails: string[] | null;
      timezone: string | null;
      slot_slug: string | null;
    };
    const linkRes = await db
      .from("exposed_slot_links")
      .select("*")
      .eq("slot_id", row.slot_id)
      .maybeSingle();
    const link = (linkRes.data as LinkRow | null) ?? null;
    const host = link ? await hostIdentity(db, link) : { name: "Moduo", avatarUrl: null };
    if (action === "cancel-preview") {
      return json({
        status: row.status,
        start: row.start_at,
        end: row.end_at,
        hostName: host.name,
        name: link?.name || "Meeting",
      });
    }
    // Google created the event (its id is the meeting id), so the guests hold
    // Google's invite: only Google can take it back, and our calendar file can't.
    const googleCreated = row.meeting_id != null;
    if (row.status !== "confirmed") return json({ ok: true, status: row.status, googleInvites: googleCreated });
    // Marked first, before Google and Zoom are touched: a calendar sync that
    // lands in between then sees a cancelled booking, never a host's cancel
    // (TX-6's event trigger would otherwise email the guests "<host> canceled").
    const cancelledAt = new Date();
    const claimed = await db
      .from("slot_bookings")
      .update({ status: "cancelled", updated_at: cancelledAt.toISOString() })
      .eq("id", row.id)
      .eq("status", "confirmed")
      .select("id");
    if (!claimed.error && (claimed.data ?? []).length === 0) {
      // Another cancel got there first.
      return json({ ok: true, status: "cancelled", googleInvites: googleCreated });
    }
    const access = link ? await googleAccess(db, link.owner_user_id).catch(() => null) : null;
    let googleDropped = false;
    if (access && row.meeting_id) {
      googleDropped = await deleteGoogleEvent(access.accessToken, row.meeting_id).catch(() => false);
    }
    const zoomId = zoomMeetingIdFromLink(row.meeting_link);
    if (link && zoomId) {
      const zoomToken = await zoomAccess(db, link.owner_user_id, ENC).catch(() => null);
      if (zoomToken) await deleteZoomMeeting(zoomToken, zoomId).catch(() => {});
    }
    if (link?.workspace_id && row.calendar_event_id) {
      await db.rpc("booking_op_release", {
        p_workspace_id: link.workspace_id,
        p_owner_id: link.owner_user_id,
        p_event_id: row.calendar_event_id,
      });
    }
    if (claimed.error) {
      await db
        .from("slot_bookings")
        .update({ status: "cancelled", updated_at: cancelledAt.toISOString() })
        .eq("id", row.id);
    }
    // Whether the guest gets our calendar update (not after the meeting started,
    // and only for an event Google didn't create).
    let emailed = false;
    if (link) {
      const inbox = await hostInbox(db, link);
      const facts: BookingFacts = {
        bookingId: row.id,
        link: { name: link.name || "Meeting", durationMinutes: link.duration_minutes, hostZone: link.host_timezone },
        start: row.start_at,
        end: row.end_at,
        guestZone: row.timezone ?? "",
        video: zoomId ? VIDEO_LABEL.zoom : VIDEO_LABEL.google_meet,
        joinUrl: row.meeting_link ?? "",
        host: { name: host.name, avatarUrl: host.avatarUrl, email: verifiedHostEmail(access, inbox) },
        hostInbox: inbox,
        guest: { name: row.attendee_name, email: row.attendee_email },
        guests: Array.isArray(row.guest_emails) ? row.guest_emails : [],
        googleInvites: googleCreated,
        at: cancelledAt.toISOString(),
      };
      const planned = cancelEmails(facts, {
        // An offer's booking rebooks on the offer's page, never the host's link.
        rebookUrl: guestPageUrl(CANONICAL_BOOKING_ORIGIN, rebookSlug(row.slot_slug, link.slug)),
        nowMs: cancelledAt.getTime(),
        googleDropped,
      });
      emailed = !googleCreated && planned.enqueue.some((request) => request.kind === "booking_guest_cancelled");
      await queueEmails(db, planned.enqueue, planned.cancelPrefixes).catch(() => {});
    }
    // The page says Google drops its invite only when Google confirmed the delete.
    return json({ ok: true, status: "cancelled", googleInvites: googleCreated && googleDropped, emailed });
  }

  const { link, found } = await requestedLink(db, body);
  if (!link || !link.workspace_id) return json({ error: "not_found" }, 404);
  const host = await hostIdentity(db, link);
  const closed = found ? offerClosed(found, action, publicLink(link, host, [])) : null;
  if (closed) return closed;
  const setting = videoSetting(link.video_provider);
  // A `book` on a link that can't take bookings is an error, never the preview
  // payload: the guest page treats any 200 as booked.
  if (link.paused) {
    if (action === "book") return json({ error: "paused" }, 409);
    return json({ ...publicLink(link, host, []), paused: true, slots: [] });
  }

  const now = new Date();
  const horizonEnd = new Date(now.getTime() + Math.max(1, link.date_range_days) * 86_400_000);
  await db
    .from("slot_bookings")
    .delete()
    .eq("slot_id", link.slot_id)
    .eq("status", "pending")
    .lt("updated_at", new Date(now.getTime() - 5 * 60_000).toISOString());

  const access = await googleAccess(db, link.owner_user_id).catch(() => null);
  const zoomOn =
    setting === "google_meet" || !zoomConfigured()
      ? false
      : await zoomConnected(db, link.owner_user_id).catch(() => false);
  const video = videoOptions(setting, { google_meet: access != null, zoom: zoomOn });
  if (video.length === 0) {
    if (action === "book") return json({ error: "host_unavailable" }, 409);
    return json({ ...publicLink(link, host, video), slots: [] });
  }
  const span = { now, end: horizonEnd, access };
  const base = publicLink(link, host, video);
  const collective = await availability(db, link, found, span, action, base);
  if (collective instanceof Response) return collective;
  if (collective === "paused") {
    if (action === "book") return json({ error: "paused" }, 409);
    return json({ ...publicLink(link, host, video), paused: true, slots: [] });
  }
  const slots = collective;

  if (action === "preview") {
    return json({
      ...publicLink(link, host, video),
      slots: slots.map((slot) => slot.toISOString()),
      ...(found && { offer: { status: "open" } }),
    });
  }

  if (action !== "book") return json({ error: "unknown_action" }, 400);
  const platform = pickVideo(video, body.video);
  if (!platform) return json({ error: "host_unavailable" }, 409);

  const startRaw = typeof body.start === "string" ? body.start : "";
  const start = new Date(startRaw);
  if (Number.isNaN(start.getTime())) return json({ error: "bad_slot" }, 400);
  const offered = slots.some((slot) => Math.abs(slot.getTime() - start.getTime()) < 1000);
  if (!offered) return json({ error: "slot_taken" }, 409);

  // One line: the name lands in an email subject line and in Google's invite.
  const name = typeof body.name === "string" ? singleLine(body.name, 120) : "";
  // Strict, like the extra guests: this address is Resend's `to`.
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!name || !isEmailAddress(email)) return json({ error: "bad_guest" }, 400);
  const note = link.note_enabled && typeof body.note === "string" ? Array.from(body.note.trim()).slice(0, 2000).join("") : "";
  // (Cut by characters, not UTF-16 units: half an emoji is invalid JSON to PostgREST.)
  const guests = link.guests_enabled
    ? parseGuestEmails(body.guests, email)
    : { ok: true as const, emails: [] as string[] };
  if (!guests.ok) return json({ error: "bad_guest" }, 400);
  const inbox = await hostInbox(db, link);
  const hostEmail = verifiedHostEmail(access, inbox);
  const hostAddress = hostEmail.toLowerCase();
  const invitedEmails = guests.emails.filter((address) => address !== hostAddress);
  const answersIn = Array.isArray(body.answers) ? body.answers : [];
  const questions = Array.isArray(link.questions_json)
    ? (link.questions_json as { id?: string; label?: string; required?: boolean }[])
    : [];
  const answers: { id: string; label: string; value: string }[] = [];
  for (const question of questions) {
    const id = typeof question.id === "string" ? question.id : "";
    const label = typeof question.label === "string" ? question.label : "";
    const answer = answersIn.find(
      (item) => item && typeof item === "object" && (item as { id?: string }).id === id,
    ) as { value?: string } | undefined;
    const value = typeof answer?.value === "string" ? answer.value.trim() : "";
    if (question.required && !value) return json({ error: "missing_answer", id }, 400);
    if (id && value) answers.push({ id, label, value });
  }

  // An unusable zone falls back to the host's (AC30): Intl would otherwise
  // throw after the booking is committed, and the guest's email names the zone used.
  const guestZone = guestTimeZone(body.timeZone, link.host_timezone);
  if (!hostEmail) return json({ error: "host_unavailable" }, 409);

  const gate = await bookingGate(db, req, link.owner_user_id);
  if (gate === "rate_limited" || gate === "host_busy") {
    return json({ error: gate }, 429, { "Retry-After": "3600" });
  }
  if (gate === "error") return json({ error: "book_failed" }, 500);

  const end = new Date(start.getTime() + link.duration_minutes * 60_000);
  const cancelToken = crypto.randomUUID();
  const pending = await db
    .from("slot_bookings")
    .insert({
      slot_id: link.slot_id,
      slot_slug: link.slug,
      start_at: start.toISOString(),
      end_at: end.toISOString(),
      timezone: guestZone,
      attendee_name: name,
      attendee_email: email,
      attendee_notes: note || null,
      guest_emails: invitedEmails,
      status: "pending",
      answers_json: answers,
      cancel_token: cancelToken,
    })
    .select("id")
    .single();
  if (pending.error || !pending.data) {
    const taken = pending.error?.code === "23505";
    return json({ error: taken ? "slot_taken" : "book_failed" }, taken ? 409 : 500);
  }
  const bookingId = String((pending.data as { id: string }).id);

  const fail = async (error: string, status = 500) => {
    await db.from("slot_bookings").delete().eq("id", bookingId);
    return json({ error }, status);
  };

  const lines = [
    `Guest: ${name} (${email})`,
    invitedEmails.length > 0 ? `Also invited: ${invitedEmails.join(", ")}` : "",
    note ? `Note: ${note}` : "",
    ...answers.map((answer) => `${answer.label}: ${answer.value}`),
  ].filter(Boolean);

  // Zoom first (when chosen), then the Google event that invites everyone.
  let zoom: { token: string; meetingId: string; joinUrl: string } | null = null;
  if (platform === "zoom") {
    const zoomToken = await zoomAccess(db, link.owner_user_id, ENC).catch(() => null);
    if (!zoomToken) return fail("host_unavailable", 409);
    try {
      const created = await createZoomMeeting({
        accessToken: zoomToken,
        topic: `${link.name || "Meeting"} with ${name}`,
        agenda: lines.join("\n"),
        start: start.toISOString(),
        durationMinutes: link.duration_minutes,
        timeZone: link.host_timezone || "UTC",
      });
      zoom = { token: zoomToken, ...created };
    } catch {
      return fail("zoom_failed", 502);
    }
  }

  let meet: { eventId: string | null; meetLink: string };
  if (access) {
    try {
      meet = await createGoogleMeetEvent({
        accessToken: access.accessToken,
        summary: link.name || "Meeting",
        // Google renders the description as HTML and emails it to every
        // invitee, so what the guest typed is escaped (no disguised links).
        // Paragraphs, not newlines: calendar sync copies this back into the
        // Moduo event, which only decodes it when it starts with a tag.
        description: lines.map((line) => `<p>${escapeHtml(line)}</p>`).join(""),
        start: start.toISOString(),
        end: end.toISOString(),
        timeZone: link.host_timezone || "UTC",
        hostEmail,
        guestEmail: email,
        guestName: name,
        guestEmails: invitedEmails,
        requestId: bookingId,
        externalLink: zoom?.joinUrl,
      });
    } catch {
      if (!zoom) return fail("meet_failed", 502);
      // The Zoom meeting stands; the guest still gets it by email.
      meet = { eventId: null, meetLink: zoom.joinUrl };
    }
  } else if (zoom) {
    meet = { eventId: null, meetLink: zoom.joinUrl };
  } else {
    return fail("host_unavailable", 409);
  }
  const undoMeeting = async () => {
    if (access && meet.eventId) await deleteGoogleEvent(access.accessToken, meet.eventId).catch(() => {});
    if (zoom) await deleteZoomMeeting(zoom.token, zoom.meetingId).catch(() => {});
  };

  const answerHtml = answers
    .map((answer) => `<p><strong>${escapeHtml(answer.label)}</strong><br>${escapeHtml(answer.value)}</p>`)
    .join("");
  const description = [
    `<p>Booked with ${escapeHtml(name)} (${escapeHtml(email)})</p>`,
    invitedEmails.length > 0
      ? `<p>Also invited: ${invitedEmails.map((address) => escapeHtml(address)).join(", ")}</p>`
      : "",
    `<p><a href="${escapeHtml(meet.meetLink)}">Join ${VIDEO_LABEL[platform]}</a></p>`,
    note ? `<p>${escapeHtml(note)}</p>` : "",
    answerHtml,
  ].join("");

  // Saved as the Google event's own mirror row, so the next sync updates it
  // instead of adding a second copy.
  const mirror = meet.eventId && access?.email
    ? await googleMirrorAccount(db, link, access.email)
    : null;
  const committed = found
    ? await bookOffer(db, found, start, {
        description,
        location: meet.meetLink,
        name,
        email,
        hostEmail,
        mirror: mirror && { ...mirror, eventId: meet.eventId },
      })
    : await db.rpc("booking_op_commit", {
    p_workspace_id: link.workspace_id,
    p_owner_id: link.owner_user_id,
    p_title: link.name || "Meeting",
    p_description: description,
    p_starts_at: start.toISOString(),
    p_ends_at: end.toISOString(),
    p_location: meet.meetLink,
    p_attendee_name: name,
    p_attendee_email: email,
    p_host_email: hostEmail,
    p_source_account_id: mirror?.id ?? null,
    p_external_event_id: mirror ? meet.eventId : null,
    p_calendar_id: mirror?.calendarId ?? null,
    p_cohost_ids: (
      (await db.from("booking_link_hosts").select("user_id").eq("link_id", link.id).eq("status", "accepted")).data ??
      []
    ).map((row: { user_id: string }) => row.user_id),
  });
  if (committed.error || !committed.data) {
    await undoMeeting();
    const failure = commitFailure(found, committed.error);
    return fail(failure.error, failure.status);
  }
  const ids = committed.data as { event_id?: string; contact_id?: string };

  // Never from the request: body.origin only picks one of our own hosts.
  const origin = bookingOrigin(body.origin);
  const cancelUrl = bookingCancelUrl(origin, cancelToken);
  // Google created the event with sendUpdates=all, so it invites everyone itself.
  const googleInvites = meet.eventId != null;
  const facts: BookingFacts = {
    bookingId,
    link: { name: link.name || "Meeting", durationMinutes: link.duration_minutes, hostZone: link.host_timezone },
    start: start.toISOString(),
    end: end.toISOString(),
    guestZone,
    video: VIDEO_LABEL[platform],
    joinUrl: meet.meetLink,
    host: { name: host.name, avatarUrl: host.avatarUrl, email: hostEmail },
    hostInbox: inbox,
    guest: { name, email },
    guests: invitedEmails,
    googleInvites,
    at: new Date().toISOString(),
  };

  // Confirming queues the reminders (TX-6, a trigger), which render from the
  // email context saved with the booking, so both go in one update.
  const confirmed = {
    status: "confirmed",
    meeting_id: meet.eventId,
    meeting_link: meet.meetLink,
    calendar_event_id: ids.event_id ?? null,
    contact_id: ids.contact_id ?? null,
    calendar_synced: true,
    updated_at: new Date().toISOString(),
  };
  const context = emailContext(facts, { cancelUrl, rebookUrl: guestPageUrl(origin, link.slug) });
  const withContext = {
    ...(await db
      .from("slot_bookings")
      .update({ ...confirmed, email_context: context })
      .eq("id", bookingId)),
    context,
  };
  if (withContext.error) {
    console.error("[booking-public] confirm with email context failed:", withContext.error.code, withContext.error.message);
    const missingColumn =
      (withContext.error.code === "PGRST204" || withContext.error.code === "42703") &&
      withContext.error.message.includes("email_context");
    // Deployed before its migration: confirm without the context. Anything
    // else: try the same update once more, so a passing hiccup keeps it.
    const retry = await db
      .from("slot_bookings")
      .update(missingColumn ? confirmed : { ...confirmed, email_context: withContext.context })
      .eq("id", bookingId);
    if (retry.error) await db.from("slot_bookings").update(confirmed).eq("id", bookingId);
  }

  await queueEmails(
    db,
    bookEmails(facts, {
      cancelUrl,
      openUrl: ids.event_id ? `${APP_ORIGIN}/calendar?event=${encodeURIComponent(ids.event_id)}` : null,
      note: note || null,
      answers: answers.map(({ label, value }) => ({ label, value })),
    }),
  ).catch(() => {});

  return json({
    ok: true,
    start: start.toISOString(),
    end: end.toISOString(),
    meetLink: meet.meetLink,
    video: platform,
    guests: invitedEmails,
    googleInvites,
    cancelToken,
  });
});
