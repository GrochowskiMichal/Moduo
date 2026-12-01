/**
 * Outlook Calendar through Microsoft Graph, for calendar-microsoft-web: the
 * sign-in endpoints, token exchange and refresh, and the read calls. View only,
 * like the desktop app (Calendars.Read). Pure (fetch only, no esm.sh imports)
 * so Node tests can import it.
 *
 * The Web platform client of the Entra app registration that the desktop app
 * uses as a public client: one app, two platforms. `common` takes work and
 * personal Microsoft accounts.
 */

import { decryptToken, encryptToken } from "./token-cipher.ts";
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

export const MICROSOFT_AUTHORIZE_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
export const MICROSOFT_TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
export const MICROSOFT_SCOPES = "openid email profile offline_access User.Read Calendars.Read";

const GRAPH = "https://graph.microsoft.com/v1.0";

/** What the app's mapper reads (mapOutlookEvent, graphConferenceUrl): no full HTML bodies. */
const EVENT_FIELDS = "id,subject,start,end,isAllDay,isCancelled,bodyPreview,location,recurrence,onlineMeeting";

/** The next page, only on Graph itself: the bearer token never goes anywhere else. */
function nextPage(page: Record<string, unknown>): string | null {
  const link = page["@odata.nextLink"];
  return typeof link === "string" && link.startsWith(`${GRAPH}/`) ? link : null;
}

export type MicrosoftClient = { id: string; secret: string };

export type MicrosoftTokens = { accessToken: string; refreshToken: string | null; expiresAt: string };

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
};

async function tokenRequest(body: URLSearchParams, fallback: string): Promise<MicrosoftTokens> {
  const res = await fetch(MICROSOFT_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !json.access_token) throw new Error(json.error || fallback);
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (json.expires_in ?? 3600) * 1000).toISOString(),
  };
}

export async function exchangeMicrosoftCode(input: {
  client: MicrosoftClient;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<MicrosoftTokens> {
  return await tokenRequest(
    new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      client_id: input.client.id,
      client_secret: input.client.secret,
      redirect_uri: input.redirectUri,
      code_verifier: input.codeVerifier,
      scope: MICROSOFT_SCOPES,
    }),
    "microsoft_exchange_failed",
  );
}

/** A fresh access token; Microsoft rotates the refresh token, so keep the one it returns. Throws `invalid_grant` when revoked. */
export async function refreshMicrosoftAccess(input: {
  client: MicrosoftClient;
  refreshToken: string;
}): Promise<MicrosoftTokens> {
  return await tokenRequest(
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.client.id,
      client_secret: input.client.secret,
      scope: MICROSOFT_SCOPES,
    }),
    "microsoft_refresh_failed",
  );
}

async function graphGet(url: string, accessToken: string, fallback: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${accessToken}`, prefer: 'outlook.timezone="UTC"' },
  });
  if (!res.ok) throw new Error(`${fallback}:${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

/** The login's address, lowercased: `mail`, else the user principal name (personal accounts often have no `mail`). */
export async function microsoftUserEmail(accessToken: string): Promise<string | null> {
  const me = await graphGet(`${GRAPH}/me?$select=mail,userPrincipalName`, accessToken, "microsoft_me_failed");
  const mail = typeof me.mail === "string" && me.mail.trim() ? me.mail : me.userPrincipalName;
  return typeof mail === "string" && mail.trim() ? mail.trim().toLowerCase() : null;
}

export type MicrosoftCalendarInfo = { id: string; name: string };

/** Busy as Graph's free/busy reads it: not cancelled, and shown as anything but free. */
const NOT_BUSY = new Set(["free", "workingelsewhere"]);
const BUSY_PAGE_CAP = 20;

/** "2030-03-05T09:00:00.0000000" (UTC by the Prefer header) → an ISO instant. */
function graphUtc(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const iso = /([zZ]|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** A calendarView item's busy block; null when it doesn't block time or has no readable times. */
function busyBlock(
  item: Record<string, unknown>,
  allDay: (ymd: string) => string,
): { start: string; end: string } | null {
  if (item.isCancelled === true || NOT_BUSY.has(String(item.showAs ?? "").toLowerCase())) return null;
  const start = (item.start ?? {}) as Record<string, unknown>;
  const end = (item.end ?? {}) as Record<string, unknown>;
  if (item.isAllDay === true) {
    const from = String(start.dateTime ?? "").slice(0, 10);
    const to = String(end.dateTime ?? "").slice(0, 10);
    return from && to ? { start: allDay(from), end: allDay(to) } : null;
  }
  const s = graphUtc(start.dateTime);
  const e = graphUtc(end.dateTime);
  return s && e ? { start: s, end: e } : null;
}

/**
 * One Outlook calendar's busy blocks in the range, read live for booking
 * (booking-live.ts): its calendarView in UTC, every page. An all-day event's
 * day is taken as the host's (`allDay` converts it). Throws on any refused or
 * capped page: a partial read must not vouch for the calendar.
 */
export async function microsoftCalendarBusy(input: {
  accessToken: string;
  calendarId: string;
  timeMin: string;
  timeMax: string;
  allDay: (ymd: string) => string;
  signal?: AbortSignal;
}): Promise<{ start: string; end: string }[]> {
  const first = new URL(`${GRAPH}/me/calendars/${encodeURIComponent(input.calendarId)}/calendarView`);
  first.searchParams.set("startDateTime", input.timeMin);
  first.searchParams.set("endDateTime", input.timeMax);
  first.searchParams.set("$top", "250");
  first.searchParams.set("$select", "start,end,isAllDay,isCancelled,showAs");
  const out: { start: string; end: string }[] = [];
  let next: string | null = first.toString();
  for (let page = 0; next; page++) {
    if (page >= BUSY_PAGE_CAP) throw new FeedTooLarge("microsoft_busy");
    const res = await fetch(next, {
      headers: { authorization: `Bearer ${input.accessToken}`, prefer: 'outlook.timezone="UTC"' },
      signal: input.signal,
    });
    if (!res.ok) throw new Error(`microsoft_busy_failed:${res.status}`);
    const body = (await res.json()) as Record<string, unknown>;
    for (const raw of Array.isArray(body.value) ? body.value : []) {
      const block = busyBlock((raw ?? {}) as Record<string, unknown>, input.allDay);
      if (block) out.push(block);
    }
    next = nextPage(body);
  }
  return out;
}

export async function listMicrosoftCalendars(accessToken: string): Promise<MicrosoftCalendarInfo[]> {
  const out: MicrosoftCalendarInfo[] = [];
  let next: string | null = `${GRAPH}/me/calendars?$select=id,name`;
  while (next) {
    const page = await graphGet(next, accessToken, "microsoft_calendars_failed");
    for (const item of Array.isArray(page.value) ? page.value : []) {
      const cal = item as Record<string, unknown>;
      if (typeof cal.id === "string" && cal.id) {
        out.push({ id: cal.id, name: typeof cal.name === "string" ? cal.name : "" });
      }
    }
    next = nextPage(page);
  }
  return out;
}

/** One calendar's events in the window (recurring ones expanded), every page. Times come in UTC. */
export async function listMicrosoftEvents(input: {
  accessToken: string;
  calendarId: string;
  timeMin: string;
  timeMax: string;
}): Promise<Record<string, unknown>[]> {
  const first = new URL(`${GRAPH}/me/calendars/${encodeURIComponent(input.calendarId)}/calendarView`);
  first.searchParams.set("startDateTime", input.timeMin);
  first.searchParams.set("endDateTime", input.timeMax);
  first.searchParams.set("$top", "250");
  first.searchParams.set("$select", EVENT_FIELDS);
  const out: Record<string, unknown>[] = [];
  let next: string | null = first.toString();
  while (next) {
    const page = await graphGet(next, input.accessToken, "microsoft_events_failed");
    for (const item of Array.isArray(page.value) ? page.value : []) {
      if (item && typeof item === "object") out.push(item as Record<string, unknown>);
    }
    next = nextPage(page);
  }
  return out;
}

// ── The change feed (macro-calendar-change-feed) ─────────────────────────────
// Graph's delta query on a calendar view: the first round walks the view over the
// snapshot range and ends in a deltaLink; later rounds read only what changed.
// The deltaLink keeps the range it was opened with (it can't move) and `$select`
// isn't supported. An `@removed` entry also means "left the view" (an event moved
// out of the range), so each is read back: only a 404 is a deletion, and an event
// still there is mirrored with its new times. 410 (sync state gone) drops the
// deltaLink for one full snapshot. Macro reads the same way (email_api_client
// outlook/calendar.rs calendar_page, refresh_calendar_event).

const DELTA_PAGE_CAP = 200;
const READ_BACK_BATCH = 8;

/** Graph forgot the round (410, or a 400 naming a stale sync state). */
class MicrosoftDeltaGone extends Error {
  constructor() {
    super("microsoft_delta_gone");
  }
}

const GONE_CODES = ["syncstatenotfound", "resyncrequired", "syncstateinvalid", "invaliddeltatoken"];

async function deltaGet(url: string, accessToken: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      prefer: 'outlook.timezone="UTC", odata.maxpagesize=250',
    },
  });
  if (res.ok) return (await res.json()) as Record<string, unknown>;
  if (res.status === 410) throw new MicrosoftDeltaGone();
  const text = (await res.text().catch(() => "")).toLowerCase();
  if (res.status === 400 && GONE_CODES.some((code) => text.includes(code))) throw new MicrosoftDeltaGone();
  throw new Error(`microsoft_events_failed:${res.status}`);
}

/** One event read back on its calendar; null when Graph no longer has it there. */
async function microsoftEventOrNull(
  accessToken: string,
  calendarId: string,
  id: string,
): Promise<Record<string, unknown> | null> {
  const path = `${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`;
  const res = await fetch(`${path}?$select=${EVENT_FIELDS}`, {
    headers: { authorization: `Bearer ${accessToken}`, prefer: 'outlook.timezone="UTC"' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`microsoft_event_failed:${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

type DeltaRound = { items: Record<string, unknown>[]; removed: string[]; deltaLink: string };

/** One delta page's entries into the round: `@removed` ids apart from the rest. */
function collectDeltaPage(body: Record<string, unknown>, round: Pick<DeltaRound, "items" | "removed">): void {
  for (const raw of Array.isArray(body.value) ? body.value : []) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "string" && item.id ? item.id : null;
    if (!id) continue;
    if (item["@removed"]) round.removed.push(id);
    else round.items.push(item);
  }
}

/** The page's deltaLink, only on Graph itself. */
function deltaLinkOf(body: Record<string, unknown>): string | null {
  const link = body["@odata.deltaLink"];
  return typeof link === "string" && link.startsWith(`${GRAPH}/`) ? link : null;
}

/** Walk one delta round from `first` to its deltaLink. */
async function deltaRound(first: string, accessToken: string): Promise<DeltaRound> {
  const round = { items: [] as Record<string, unknown>[], removed: [] as string[] };
  let next: string | null = first;
  for (let page = 0; page < DELTA_PAGE_CAP && next; page++) {
    const body = await deltaGet(next, accessToken);
    collectDeltaPage(body, round);
    const deltaLink = deltaLinkOf(body);
    if (deltaLink) return { ...round, deltaLink };
    next = nextPage(body);
    if (!next) throw new Error("microsoft_delta_incomplete");
  }
  throw new FeedTooLarge("microsoft_delta");
}

/** The cursor's own round, or null when there is none to read (off Graph, or 410). */
async function drainMicrosoft(accessToken: string, entry: FeedCursorEntry | null): Promise<DeltaRound | null> {
  // A deltaLink not on Graph is no cursor: the bearer token never leaves Graph.
  if (!entry || !entry.token.startsWith(`${GRAPH}/`)) return null;
  try {
    return await deltaRound(entry.token, accessToken);
  } catch (err) {
    if (err instanceof MicrosoftDeltaGone) return null;
    throw err;
  }
}

/** A new round over the snapshot range, after what the old cursor drained. */
async function microsoftSnapshot(
  accessToken: string,
  calendarId: string,
  range: FeedWindow,
  drained: DeltaRound | null,
): Promise<DeltaRound> {
  const first = new URL(`${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/calendarView/delta`);
  first.searchParams.set("startDateTime", range.timeMin);
  first.searchParams.set("endDateTime", range.timeMax);
  const round = await deltaRound(first.toString(), accessToken);
  if (!drained) return round;
  return {
    items: [...drained.items, ...round.items],
    removed: [...drained.removed, ...round.removed],
    deltaLink: round.deltaLink,
  };
}

/**
 * One Outlook calendar's changes for the sync: the delta round when the cursor
 * covers the window, else one full snapshot. Events come tagged `calendarId: tag`.
 * A window the cursor no longer covers still drains its round first, so an event
 * moved out of the new snapshot's range since is read back, not missed.
 */
export async function microsoftCalendarFeed(input: {
  accessToken: string;
  calendarId: string;
  tag: string;
  window: FeedWindow;
  entry: FeedCursorEntry | null;
}): Promise<CalendarFeed> {
  const { accessToken, calendarId, tag, window, entry } = input;
  const drained = await drainMicrosoft(accessToken, entry);
  const incremental = drained !== null && coversWindow(entry, window);
  const range = incremental ? { timeMin: entry!.timeMin, timeMax: entry!.timeMax } : snapshotRange(window);
  const round = incremental ? drained : await microsoftSnapshot(accessToken, calendarId, range, drained);
  const feed: CalendarFeed = {
    events: round.items.map((item) => ({ ...item, calendarId: tag })),
    removed: [],
    scopes: incremental ? [] : [{ calendarId: tag, ...range }],
    entry: { token: round.deltaLink, ...range },
  };
  // Read back a few at a time: a deleted long series is many removals.
  for (let i = 0; i < round.removed.length; i += READ_BACK_BATCH) {
    const ids = round.removed.slice(i, i + READ_BACK_BATCH);
    const found = await Promise.all(ids.map((id) => microsoftEventOrNull(accessToken, calendarId, id)));
    ids.forEach((id, k) => {
      const still = found[k];
      if (still) feed.events.push({ ...still, calendarId: tag });
      else feed.removed.push({ calendarId: tag, id });
    });
  }
  return feed;
}

/**
 * Every calendar's delta feed of one Outlook login as one answer, events tagged
 * `<accountId>:<calendarId>` (calendar-microsoft-web and the server sync,
 * calendar-sync). Throws on any failed read.
 */
export async function microsoftAccountFeed(input: {
  accessToken: string;
  accountId: string;
  cursor: unknown;
  window: FeedWindow;
}): Promise<FeedAnswer> {
  const previous = readFeedCursor(input.cursor);
  const feeds: { tag: string; feed: CalendarFeed }[] = [];
  for (const cal of await listMicrosoftCalendars(input.accessToken)) {
    const tag = `${input.accountId}:${cal.id}`;
    const feed = await microsoftCalendarFeed({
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

/** The stored token columns of one user_integrations row (provider microsoft_calendar). */
export type MicrosoftTokenRow = {
  id: string;
  refresh_token_enc: string | null;
  access_token_enc: string | null;
  token_expiry: string | null;
};

/** The part of a Supabase client a refresh writes through (service role). */
export type MicrosoftTokenDb = {
  from(table: string): {
    update(values: Record<string, unknown>): {
      eq(column: string, value: string): PromiseLike<unknown>;
    };
  };
};

export type MicrosoftAccessOutcome =
  | { kind: "ok"; accessToken: string }
  | { kind: "revoked" }
  | { kind: "unavailable" };

export type MicrosoftTokenDeps = {
  db: MicrosoftTokenDb;
  /** MODUO_TOKEN_ENCRYPTION_SECRET. */
  encSecret: string;
  client: MicrosoftClient;
  /** Overridable for tests. */
  refresh?: typeof refreshMicrosoftAccess;
  now?: () => number;
};

/** The stored access token while it has over a minute left; null otherwise. */
async function storedAccess(deps: MicrosoftTokenDeps, userId: string, row: MicrosoftTokenRow, now: number) {
  const expiry = row.token_expiry ? Date.parse(row.token_expiry) : 0;
  if (expiry <= now + 60_000 || !row.access_token_enc) return null;
  try {
    return await decryptToken(row.access_token_enc, deps.encSecret, userId);
  } catch {
    return null;
  }
}

/** Save a refresh's tokens to that row (by id: a person can connect several Microsoft logins). */
async function saveFresh(
  deps: MicrosoftTokenDeps,
  userId: string,
  row: MicrosoftTokenRow,
  oldRefresh: string,
  fresh: MicrosoftTokens,
  now: number,
): Promise<void> {
  const rotated = fresh.refreshToken !== null && fresh.refreshToken !== oldRefresh;
  const saved = (await deps.db
    .from("user_integrations")
    .update({
      access_token_enc: await encryptToken(fresh.accessToken, deps.encSecret, userId),
      refresh_token_enc: rotated
        ? await encryptToken(fresh.refreshToken as string, deps.encSecret, userId)
        : row.refresh_token_enc,
      token_expiry: fresh.expiresAt,
      updated_at: new Date(now).toISOString(),
    })
    .eq("id", row.id)) as { error?: { message?: string } | null } | null;
  // The token still works for this call; a lost rotated refresh token means a reconnect later.
  if (saved?.error) console.error("[microsoft-token] refreshed token not saved:", row.id, saved.error.message);
}

/**
 * The row's access token, refreshed and saved back to that row when it has
 * under a minute left. "revoked" when Microsoft answers invalid_grant
 * (reconnect), "unavailable" otherwise.
 */
export async function microsoftAccessOutcome(
  deps: MicrosoftTokenDeps,
  userId: string,
  row: MicrosoftTokenRow,
): Promise<MicrosoftAccessOutcome> {
  const unavailable = { kind: "unavailable" } as const;
  if (!deps.encSecret || !row.refresh_token_enc || !deps.client.id) return unavailable;
  const now = deps.now?.() ?? Date.now();
  const stored = await storedAccess(deps, userId, row, now);
  if (stored) return { kind: "ok", accessToken: stored };
  let refresh: string;
  try {
    refresh = await decryptToken(row.refresh_token_enc, deps.encSecret, userId);
  } catch {
    return unavailable;
  }
  let fresh: MicrosoftTokens;
  try {
    fresh = await (deps.refresh ?? refreshMicrosoftAccess)({ client: deps.client, refreshToken: refresh });
  } catch (err) {
    const code = err instanceof Error ? err.message : String(err);
    if (code === "invalid_grant") return { kind: "revoked" };
    // invalid_client here usually means MICROSOFT_CALENDAR_WEB_CLIENT_SECRET expired: renew it in Entra.
    console.error("[microsoft-token] refresh failed:", row.id, code);
    return unavailable;
  }
  await saveFresh(deps, userId, row, refresh, fresh, now);
  return { kind: "ok", accessToken: fresh.accessToken };
}

/** `outlook:<email>` (the app's account id) → the email, lowercased; null for anything else. */
export function outlookAccountEmail(externalAccountId: unknown): string | null {
  if (typeof externalAccountId !== "string" || !externalAccountId.startsWith("outlook:")) return null;
  const email = externalAccountId.slice("outlook:".length).trim().toLowerCase();
  return email && !email.includes(":") ? email : null;
}
