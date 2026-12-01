// Google Calendar calls for a stored refresh token. A refresh token is bound to
// the OAuth client that issued it: the desktop client or the web one.
// `_shared/google-token.ts` `refreshAny` tries each pair, so every desktop and web
// read and write goes through the server.

import {
  type CalendarFeed,
  combineFeeds,
  type FeedAnswer,
  readFeedCursor,
  coversWindow,
  type FeedCursorEntry,
  FeedTooLarge,
  type FeedWindow,
  snapshotRange,
} from "./calendar-feed.ts";

export type GoogleAuth = { accessToken: string; refreshToken: string; expiresAt: string | null };

type TokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
};

export async function refreshGoogleAccess(input: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<{ accessToken: string; expiresAt: string; refreshToken: string }> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    client_id: input.clientId,
    client_secret: input.clientSecret,
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json()) as TokenResponse & { error?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error || "google_refresh_failed");
  }
  const expiresAt = new Date(Date.now() + (json.expires_in ?? 3600) * 1000).toISOString();
  return {
    accessToken: json.access_token,
    expiresAt,
    refreshToken: json.refresh_token || input.refreshToken,
  };
}

export async function exchangeGoogleCode(input: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  /** PKCE verifier, when the consent URL carried a code_challenge. */
  codeVerifier?: string;
}): Promise<{ accessToken: string; refreshToken: string | null; expiresAt: string }> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    client_id: input.clientId,
    client_secret: input.clientSecret,
    redirect_uri: input.redirectUri,
  });
  if (input.codeVerifier) body.set("code_verifier", input.codeVerifier);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json()) as TokenResponse & { error?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error || "google_exchange_failed");
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (json.expires_in ?? 3600) * 1000).toISOString(),
  };
}

/** Google takes at most 50 calendars a freeBusy request. */
const FREEBUSY_BATCH = 50;

/**
 * freeBusy for several calendars of one login (booking-live.ts): per calendar
 * id its busy blocks, or null when Google answered that calendar with an error
 * or the request failed. Null, never []: a failed read must not vouch for it.
 */
export async function googleFreeBusyCalendars(
  accessToken: string,
  ids: string[],
  timeMin: string,
  timeMax: string,
  signal?: AbortSignal,
): Promise<Map<string, { start: string; end: string }[] | null>> {
  const out = new Map<string, { start: string; end: string }[] | null>();
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += FREEBUSY_BATCH) batches.push(ids.slice(i, i + FREEBUSY_BATCH));
  await Promise.all(
    batches.map(async (batch) => {
      for (const id of batch) out.set(id, null);
      const res = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
        method: "POST",
        signal,
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
        body: JSON.stringify({ timeMin, timeMax, items: batch.map((id) => ({ id })) }),
      }).catch(() => null);
      if (!res?.ok) return;
      const json = (await res.json().catch(() => ({}))) as {
        calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }>;
      };
      for (const id of batch) {
        const cal = json.calendars?.[id];
        if (cal && (cal.errors?.length ?? 0) === 0) out.set(id, cal.busy ?? []);
      }
    }),
  );
  return out;
}

export async function googleUserEmail(accessToken: string): Promise<string | null> {
  const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { email?: string };
  return json.email?.trim() || null;
}

export async function createGoogleMeetEvent(input: {
  accessToken: string;
  summary: string;
  description: string;
  start: string;
  end: string;
  timeZone: string;
  hostEmail: string;
  guestEmail: string;
  guestName: string;
  guestEmails?: string[];
  requestId: string;
  /** A meeting made elsewhere (Zoom). The event points at it instead of adding a Meet. */
  externalLink?: string;
}): Promise<{ eventId: string; meetLink: string }> {
  const url = input.externalLink
    ? "https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all"
    : "https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all";
  const res = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${input.accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      summary: input.summary,
      description: input.description,
      start: { dateTime: input.start, timeZone: input.timeZone },
      end: { dateTime: input.end, timeZone: input.timeZone },
      attendees: [
        { email: input.hostEmail, responseStatus: "accepted" },
        { email: input.guestEmail, displayName: input.guestName },
        ...(input.guestEmails ?? [])
          .map((email) => email.trim().toLowerCase())
          .filter(
            (email) =>
              email.length > 0 &&
              email !== input.hostEmail.trim().toLowerCase() &&
              email !== input.guestEmail.trim().toLowerCase(),
          )
          .map((email) => ({ email })),
      ],
      ...(input.externalLink
        ? { location: input.externalLink }
        : {
            conferenceData: {
              createRequest: {
                requestId: input.requestId,
                conferenceSolutionKey: { type: "hangoutsMeet" },
              },
            },
          }),
    }),
  });
  const json = (await res.json()) as {
    id?: string;
    hangoutLink?: string;
    error?: { message?: string };
    conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  };
  if (!res.ok || !json.id) {
    throw new Error(json.error?.message || "google_event_failed");
  }
  const meet =
    input.externalLink ||
    json.hangoutLink ||
    json.conferenceData?.entryPoints?.find((point) => point.entryPointType === "video")?.uri ||
    "";
  if (!meet) throw new Error("google_meet_missing");
  return { eventId: json.id, meetLink: meet };
}

/** accessRole is Google's (owner · writer · reader · freeBusyReader); '' when absent. */
export type GoogleCalendarInfo = { id: string; summary: string; primary: boolean; accessRole: string };

export async function listGoogleCalendars(accessToken: string, signal?: AbortSignal): Promise<GoogleCalendarInfo[]> {
  const res = await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList", {
    headers: { authorization: `Bearer ${accessToken}` },
    signal,
  });
  if (!res.ok) throw new Error("google_calendars_failed");
  const json = (await res.json()) as {
    items?: { id?: string; summary?: string; primary?: boolean; accessRole?: string }[];
  };
  return (json.items ?? [])
    .filter((item) => typeof item.id === "string" && item.id.length > 0)
    .map((item) => ({
      id: item.id as string,
      summary: item.summary?.trim() || (item.id as string),
      primary: Boolean(item.primary),
      accessRole: item.accessRole ?? "",
    }));
}

export async function listGoogleEvents(input: {
  accessToken: string;
  calendarId: string;
  timeMin: string;
  timeMax: string;
}): Promise<Record<string, unknown>[]> {
  const events: Record<string, unknown>[] = [];
  let pageToken = "";
  for (let page = 0; page < 20; page++) {
    const url = new URL(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(input.calendarId)}/events`,
    );
    url.searchParams.set("timeMin", input.timeMin);
    url.searchParams.set("timeMax", input.timeMax);
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("orderBy", "startTime");
    url.searchParams.set("maxResults", "2500");
    url.searchParams.set("showDeleted", "false");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { headers: { authorization: `Bearer ${input.accessToken}` } });
    if (!res.ok) throw new Error("google_events_failed");
    const json = (await res.json()) as { items?: Record<string, unknown>[]; nextPageToken?: string };
    events.push(...(json.items ?? []));
    pageToken = json.nextPageToken ?? "";
    if (!pageToken) return events;
  }
  // A list cut short must never read as the whole window: the sync would infer
  // every event past the cut as deleted.
  throw new FeedTooLarge("google_events");
}

// ── The change feed (macro-calendar-change-feed) ─────────────────────────────
// Google's incremental sync: a syncToken read returns every event changed since
// the token, deletions included as status=cancelled (showDeleted may not be
// false with a token). Google refuses timeMin/timeMax/orderBy beside a token, and
// a token remembers the bounds it was minted with, so the token is minted with
// timeMin only: a timeMax would hide events later created or moved past it.
// The feed reads masters (singleEvents=false), as Macro's does: with
// singleEvents=true and no timeMax Google would expand every endless repeat.
// The mirror keeps instances, so a changed repeat is re-read through /instances
// inside the cursor's range; a 410 Gone drops the token for one full snapshot.

/** Google's 410: the sync token expired or was invalidated. */
class GoogleSyncTokenGone extends Error {
  constructor() {
    super("google_sync_token_gone");
  }
}

const FEED_PAGE_CAP = 40;

/** Every page of one events-list read; returns the items and the final nextSyncToken. */
async function readAllPages(
  accessToken: string,
  first: URL,
): Promise<{ items: Record<string, unknown>[]; nextSyncToken: string | null }> {
  const items: Record<string, unknown>[] = [];
  let pageToken = "";
  for (let page = 0; page < FEED_PAGE_CAP; page++) {
    const url = new URL(first);
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` } });
    if (res.status === 410) throw new GoogleSyncTokenGone();
    if (!res.ok) throw new Error("google_events_failed");
    const json = (await res.json()) as {
      items?: Record<string, unknown>[];
      nextPageToken?: string;
      nextSyncToken?: string;
    };
    items.push(...(json.items ?? []));
    pageToken = json.nextPageToken ?? "";
    if (!pageToken) return { items, nextSyncToken: json.nextSyncToken ?? null };
  }
  throw new FeedTooLarge("google_feed");
}

function eventsUrl(calendarId: string, suffix = ""): URL {
  return new URL(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events${suffix}`,
  );
}

/** A fresh token: every event since timeMin, masters and one-offs (no expansion). */
async function mintGoogleSyncToken(
  accessToken: string,
  calendarId: string,
  timeMin: string,
): Promise<{ token: string; items: Record<string, unknown>[] }> {
  const url = eventsUrl(calendarId);
  url.searchParams.set("singleEvents", "false");
  url.searchParams.set("showDeleted", "true");
  url.searchParams.set("maxResults", "2500");
  url.searchParams.set("timeMin", timeMin);
  const { items, nextSyncToken } = await readAllPages(accessToken, url);
  if (!nextSyncToken) throw new Error("google_no_sync_token");
  return { token: nextSyncToken, items };
}

/** One repeat's instances inside a range (a changed series, re-read whole). */
async function listGoogleInstances(
  accessToken: string,
  calendarId: string,
  eventId: string,
  range: { timeMin: string; timeMax: string },
): Promise<Record<string, unknown>[]> {
  const url = eventsUrl(calendarId, `/${encodeURIComponent(eventId)}/instances`);
  url.searchParams.set("timeMin", range.timeMin);
  url.searchParams.set("timeMax", range.timeMax);
  url.searchParams.set("maxResults", "2500");
  return (await readAllPages(accessToken, url)).items;
}

function isCancelled(item: Record<string, unknown>): boolean {
  return item.status === "cancelled";
}

function idOf(item: Record<string, unknown>): string | null {
  return typeof item.id === "string" && item.id ? item.id : null;
}

/** The cursor's own feed, or null when Google forgot the token (410). */
async function drainGoogle(
  accessToken: string,
  calendarId: string,
  tag: string,
  entry: FeedCursorEntry,
): Promise<CalendarFeed | null> {
  try {
    return await googleChanges(accessToken, calendarId, tag, entry);
  } catch (err) {
    if (err instanceof GoogleSyncTokenGone) return null;
    throw err;
  }
}

/**
 * One Google calendar's changes for the sync: the change feed when the cursor
 * covers the window, else one full snapshot. Events come tagged `calendarId: tag`.
 */
export async function googleCalendarFeed(input: {
  accessToken: string;
  calendarId: string;
  tag: string;
  window: FeedWindow;
  entry: FeedCursorEntry | null;
}): Promise<CalendarFeed> {
  const { accessToken, calendarId, tag, window, entry } = input;
  // A window the cursor no longer covers still drains its feed first, so an
  // event moved out of the new snapshot's range since is mirrored, not missed.
  // A 410 means one full snapshot, as Macro's needs_full_rebuild.
  const drained = entry ? await drainGoogle(accessToken, calendarId, tag, entry) : null;
  if (drained && coversWindow(entry, window)) return drained;
  return googleSnapshot(accessToken, calendarId, tag, snapshotRange(window), drained);
}

async function googleSnapshot(
  accessToken: string,
  calendarId: string,
  tag: string,
  range: FeedWindow,
  drained: CalendarFeed | null,
): Promise<CalendarFeed> {
  // Token first: a change between the two reads is replayed by the next feed.
  const minted = await mintGoogleSyncToken(accessToken, calendarId, range.timeMin);
  const items = await listGoogleEvents({ accessToken, calendarId, ...range });
  const feed: CalendarFeed = {
    events: drained?.events ?? [],
    removed: drained?.removed ?? [],
    scopes: [...(drained?.scopes ?? []), { calendarId: tag, ...range }],
    entry: { token: minted.token, ...range },
  };
  const listed = new Set<string>();
  for (const item of items) {
    const id = idOf(item);
    if (id) listed.add(id);
    addItem(feed, item, tag);
  }
  // One-offs the token read found past the range (a booking moved beyond it):
  // mirrored with their times, so the snapshot's scope never reads them as gone.
  for (const item of minted.items) {
    const id = idOf(item);
    if (id && !repeats(item) && !listed.has(id) && !isCancelled(item)) {
      feed.events.push({ ...item, calendarId: tag });
    }
  }
  return feed;
}

function repeats(item: Record<string, unknown>): boolean {
  return Array.isArray(item.recurrence) && item.recurrence.length > 0;
}

/** A cancelled item is a removal; anything else an event to mirror. */
function addItem(feed: CalendarFeed, item: Record<string, unknown>, tag: string): void {
  const id = idOf(item);
  if (isCancelled(item)) {
    if (id) feed.removed.push({ calendarId: tag, id });
    return;
  }
  feed.events.push({ ...item, calendarId: tag });
}

async function googleChanges(
  accessToken: string,
  calendarId: string,
  tag: string,
  entry: FeedCursorEntry,
): Promise<CalendarFeed> {
  const url = eventsUrl(calendarId);
  url.searchParams.set("syncToken", entry.token);
  url.searchParams.set("singleEvents", "false");
  url.searchParams.set("showDeleted", "true");
  url.searchParams.set("maxResults", "2500");
  const { items, nextSyncToken } = await readAllPages(accessToken, url);
  if (!nextSyncToken) throw new Error("google_no_sync_token");
  const range = { timeMin: entry.timeMin, timeMax: entry.timeMax };
  const feed: CalendarFeed = { events: [], removed: [], scopes: [], entry: { ...range, token: nextSyncToken } };
  for (const item of items) {
    const id = idOf(item);
    if (id && repeats(item) && !isCancelled(item)) {
      // A changed repeat: its instances in the range, read whole, so an
      // instance it no longer has is inferred gone only within this series.
      for (const instance of await listGoogleInstances(accessToken, calendarId, id, range)) {
        addItem(feed, instance, tag);
      }
      feed.scopes.push({ calendarId: tag, seriesId: id, ...range });
      continue;
    }
    // A cancelled master's id also retires its mirrored instances (the app
    // matches it on externalSeriesId); a cancelled exception carries its own id.
    addItem(feed, item, tag);
  }
  return feed;
}

/**
 * Every listed calendar's change feed as one answer, for the login `email`
 * (calendar-google-web's events action and the server sync, calendar-sync).
 * Throws on any failed read: a partial answer would read as deletions.
 */
export async function googleAccountFeed(input: {
  accessToken: string;
  email: string;
  calendars: { id: string }[];
  cursor: unknown;
  window: FeedWindow;
}): Promise<FeedAnswer> {
  const previous = readFeedCursor(input.cursor);
  const feeds: { tag: string; feed: CalendarFeed }[] = [];
  for (const cal of input.calendars) {
    const tag = `google:${input.email}:${cal.id}`;
    const feed = await googleCalendarFeed({
      accessToken: input.accessToken,
      calendarId: cal.id,
      tag,
      window: input.window,
      entry: previous[tag] ?? null,
    });
    feeds.push({ tag, feed });
  }
  return combineFeeds(feeds, previous);
}

export async function insertGoogleEvent(input: {
  accessToken: string;
  calendarId: string;
  summary: string;
  description: string;
  start: { date?: string; dateTime?: string; timeZone?: string };
  end: { date?: string; dateTime?: string; timeZone?: string };
  recurrence?: string[];
  location?: string;
  attendees?: { email: string; displayName?: string }[];
  visibility?: "private" | "default";
  conferenceData?: Record<string, unknown>;
  sendUpdates?: "all" | "none";
  /**
   * The id the app made for the event (base32hex, see isGoogleEventId), so a
   * retried insert can't make a second copy: Google answers 409 for an id it
   * has, and the event already there is the answer.
   */
  id?: string;
}): Promise<Record<string, unknown>> {
  const url = new URL(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(input.calendarId)}/events`,
  );
  if (input.conferenceData) url.searchParams.set("conferenceDataVersion", "1");
  if (input.sendUpdates) url.searchParams.set("sendUpdates", input.sendUpdates);
  const res = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${input.accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      id: input.id,
      summary: input.summary,
      description: input.description,
      start: input.start,
      end: input.end,
      recurrence: input.recurrence,
      location: input.location,
      attendees: input.attendees,
      visibility: input.visibility,
      conferenceData: input.conferenceData,
    }),
  });
  if (res.status === 409 && input.id) {
    const existing = await getGoogleEvent({
      accessToken: input.accessToken,
      calendarId: input.calendarId,
      eventId: input.id,
    });
    if (existing) return existing;
  }
  const json = (await res.json()) as Record<string, unknown> & { error?: { message?: string } };
  if (!res.ok || typeof json.id !== "string") {
    throw new Error(json.error?.message || "google_event_failed");
  }
  return json;
}

/** An id Google takes for a new event: base32hex (a–v, 0–9), 5 to 1024 characters. */
export function isGoogleEventId(value: unknown): value is string {
  return typeof value === "string" && /^[a-v0-9]{5,1024}$/.test(value);
}

/** One event by its id; null when Google has none (404, 410, or cancelled). Throws when it can't tell. */
export async function getGoogleEvent(input: {
  accessToken: string;
  calendarId: string;
  eventId: string;
}): Promise<Record<string, unknown> | null> {
  const res = await fetch(eventUrl(input.calendarId, input.eventId, {}), {
    headers: { authorization: `Bearer ${input.accessToken}` },
  });
  if (res.status === 404 || res.status === 410) return null;
  const json = (await res.json()) as Record<string, unknown> & { error?: { message?: string } };
  if (!res.ok || typeof json.id !== "string") {
    throw new Error(json.error?.message || "google_event_failed");
  }
  return json.status === "cancelled" ? null : json;
}

/** Deletes the event and has Google tell its guests. True when the event is gone (404/410: already gone). */
export async function deleteGoogleEvent(
  accessToken: string,
  eventId: string,
  calendarId = "primary",
): Promise<boolean> {
  const res = await fetch(eventUrl(calendarId, eventId, { sendUpdates: "all" }), {
    method: "DELETE",
    headers: { authorization: `Bearer ${accessToken}` },
  });
  return res.ok || res.status === 404 || res.status === 410;
}

// ── CALR-8: Google two-way ───────────────────────────────────────────────────

/** Google said no (no writer access, a bad field, …). `message` is Google's reason. */
export class GoogleRefusal extends Error {
  status: number;
  constructor(status: number, message?: string | null) {
    super(message || "Google refused the change.");
    this.name = "GoogleRefusal";
    this.status = status;
  }
}

async function refusal(res: Response): Promise<GoogleRefusal> {
  let message: string | null = null;
  try {
    const json = (await res.json()) as { error?: { message?: unknown } };
    message = typeof json?.error?.message === "string" ? json.error.message : null;
  } catch {
    message = null;
  }
  return new GoogleRefusal(res.status, message);
}

function eventUrl(calendarId: string, eventId: string, params: Record<string, string>): URL {
  const url = new URL(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
  );
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

/** The YYYY-MM-DD an instant falls on in `timeZone` (an all-day event's Google date). */
export function ymdInZone(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

/**
 * The Google calendar id inside a mirrored event's calendar id
 * (`google:<email>:<calendarId>`; the email has no colon), else "primary".
 */
export function googleCalendarTarget(calendarId: string | null | undefined): string {
  if (!calendarId || !calendarId.startsWith("google:")) return "primary";
  const rest = calendarId.slice("google:".length);
  const colon = rest.indexOf(":");
  const target = colon < 0 ? "" : rest.slice(colon + 1);
  return target || "primary";
}

/** What the app changed on a Google event. Only present keys are sent. */
export type GoogleEventPatch = {
  title?: string;
  description?: string;
  location?: string | null;
  startsAt?: string;
  endsAt?: string;
  allDay?: boolean;
  attendees?: { email: string; name?: string }[];
  isPrivate?: boolean;
  meet?: "add" | "remove";
};

/** The Google events.patch body for a patch: only what changed. */
/** The calendar day after a YYYY-MM-DD date. */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Start and end for Google, sent together or not at all. */
function timesBody(patch: GoogleEventPatch, timeZone: string): Record<string, unknown> {
  if (patch.startsAt === undefined || patch.endsAt === undefined) return {};
  if (!patch.allDay) {
    return {
      start: { dateTime: patch.startsAt, timeZone },
      end: { dateTime: patch.endsAt, timeZone },
    };
  }
  // Google's all-day end date is exclusive: a range that ends on its start
  // day (a 9–10 meeting switched to all day) covers that one day.
  const start = ymdInZone(patch.startsAt, timeZone);
  const end = ymdInZone(patch.endsAt, timeZone);
  return { start: { date: start }, end: { date: end <= start ? nextDay(start) : end } };
}

export function googleEventBody(
  patch: GoogleEventPatch,
  options: { timeZone: string; requestId?: string },
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (patch.title !== undefined) body.summary = patch.title;
  if (patch.description !== undefined) body.description = patch.description;
  if (patch.location !== undefined) body.location = patch.location ?? "";
  Object.assign(body, timesBody(patch, options.timeZone));
  if (patch.attendees !== undefined) {
    body.attendees = patch.attendees.map((person) =>
      person.name ? { email: person.email, displayName: person.name } : { email: person.email },
    );
  }
  if (patch.isPrivate !== undefined) body.visibility = patch.isPrivate ? "private" : "default";
  if (patch.meet === "add") {
    body.conferenceData = {
      createRequest: {
        requestId: options.requestId ?? crypto.randomUUID(),
        conferenceSolutionKey: { type: "hangoutsMeet" },
      },
    };
  } else if (patch.meet === "remove") {
    body.conferenceData = null;
  }
  return body;
}

/** Guests hear about changes they'd notice; a privacy flip (or nothing) stays quiet. */
export function googleSendUpdates(patch: Record<string, unknown>): "all" | "none" {
  const keys = Object.keys(patch).filter((key) => patch[key] !== undefined);
  return keys.every((key) => key === "isPrivate") ? "none" : "all";
}

/** events.patch on the event's own calendar. Returns Google's event; throws GoogleRefusal. */
export async function patchGoogleEvent(input: {
  accessToken: string;
  calendarId: string;
  eventId: string;
  body: Record<string, unknown>;
  sendUpdates: "all" | "none";
}): Promise<Record<string, unknown>> {
  const url = eventUrl(input.calendarId, input.eventId, {
    conferenceDataVersion: "1",
    sendUpdates: input.sendUpdates,
  });
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${input.accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(input.body),
  });
  if (!res.ok) throw await refusal(res);
  return (await res.json()) as Record<string, unknown>;
}

/** events.delete on the event's own calendar. Already gone (404/410) counts as deleted. */
export async function removeGoogleEvent(input: {
  accessToken: string;
  calendarId: string;
  eventId: string;
  sendUpdates: "all" | "none";
}): Promise<void> {
  const res = await fetch(eventUrl(input.calendarId, input.eventId, { sendUpdates: input.sendUpdates }), {
    method: "DELETE",
    headers: { authorization: `Bearer ${input.accessToken}` },
  });
  if (res.ok || res.status === 404 || res.status === 410) return;
  throw await refusal(res);
}
