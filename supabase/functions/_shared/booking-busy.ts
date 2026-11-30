/**
 * Which of a booking link host's events hide times (CALR-14, AC23). Pure.
 * Focus time is free for links unless the busy list has the pseudo-calendar
 * "focus"; every other row is busy when its account is ticked, or when it is a
 * Moduo row (no account, calendar "moduo" or empty) and "moduo" is ticked.
 * An offer's hold (CALR-19, AC34) is busy for every link, whatever the list ticks.
 * Intervals come back in start order.
 */

import { TASKS_BUSY_ID } from "./booking-sessions.ts";

/** The busy list's id for focus time (the app's FOCUS_BUSY_ID, apps/app/src/features/calendar/booking/model.ts; the test checks they match). */
export const FOCUS_BUSY_ID = "focus";

export type HostEventRow = {
  start_time: unknown;
  end_time: unknown;
  source_account_id?: unknown;
  calendar_id?: unknown;
  kind?: unknown;
};

export type Interval = { start: Date; end: Date };

export function busyFromHostEvents(rows: readonly HostEventRow[], busyIds: Iterable<string>): Interval[] {
  const ids = new Set(busyIds);
  const out: Interval[] = [];
  for (const row of rows) {
    const account = (row.source_account_id as string | null | undefined) ?? null;
    const calendarId = (row.calendar_id as string | null | undefined) ?? "moduo";
    const isModuo = account == null && (calendarId === "moduo" || calendarId === "");
    const selected =
      row.kind === "hold" ||
      (row.kind === "focus"
        ? ids.has(FOCUS_BUSY_ID)
        : (account != null && ids.has(account)) || (isModuo && ids.has("moduo")));
    if (selected) out.push({ start: new Date(String(row.start_time)), end: new Date(String(row.end_time)) });
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

type Read = { data: unknown; error: { code?: string; message: string } | null };

/** The server read of a host's busy rows, repeats expanded (20261029180000_booking_host_events.sql). */
export const HOST_EVENTS_FN = "calendar__booking_host_events";

export type HostEventsWindow = {
  workspaceId: string | null;
  hostId: string;
  from: Date;
  to: Date;
  /** The link's host zone: the server expands repeats in the host's saved zone, else this one. */
  zone: string;
};

/**
 * The host's events for the window, one row per occurrence: the server
 * expands Moduo repeats (COUNT/UNTIL, skipped and moved occurrences, the
 * host's wall clock), so a weekly 1:1 that began weeks ago blocks this week.
 * Any failed read throws, a missing function (migration not applied yet)
 * included: a link must never offer the host's busy time as free, and the
 * table alone would count a repeat only at its first start.
 */
/** PostgREST answers at most max_rows (1000) a request: the read pages until a short page. */
export const HOST_EVENTS_PAGE = 1000;
/** Past this many pages the read gives up (503) rather than offer the rest as free. */
const MAX_PAGES = 20;

export async function readHostEvents(
  rpc: (fn: string, args: Record<string, unknown>, rows: { from: number; to: number }) => PromiseLike<Read>,
  window: HostEventsWindow,
): Promise<HostEventRow[]> {
  // A null workspace matches nothing, which would read as all free.
  if (!window.workspaceId) throw new Error("host events: the link has no workspace");
  const args = {
    p_workspace_id: window.workspaceId,
    p_owner_id: window.hostId,
    p_from: window.from.toISOString(),
    p_to: window.to.toISOString(),
    p_zone: window.zone || "UTC",
  };
  const out: HostEventRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * HOST_EVENTS_PAGE;
    const res = await rpc(HOST_EVENTS_FN, args, { from, to: from + HOST_EVENTS_PAGE - 1 });
    if (res.error) throw new Error(`host events: ${res.error.message}`);
    if (!Array.isArray(res.data)) throw new Error("host events: the answer is not a list");
    out.push(...(res.data as HostEventRow[]));
    if (res.data.length < HOST_EVENTS_PAGE) return out;
  }
  throw new Error(`host events: more than ${MAX_PAGES * HOST_EVENTS_PAGE} rows`);
}

/**
 * How long after a calendar's last sync booking keeps offering time from its
 * mirrored events. Moduo's sync writer runs every 15 minutes while someone has
 * the calendar open (use-calendar-sync.ts) and retries a failure within 10, so
 * a healthy mirror is never this old; past it, booking would offer times from
 * a mirror it can't vouch for. The same window as Macro's calendar scheduling.
 */
export const STALE_AVAILABILITY_WINDOW_MS = 45 * 60_000;

/** Why a counted calendar can't back a booking link's times. Server-side only: the guest is told the calendar is unavailable, never why. */
export const CALENDAR_REFUSALS = ["not_synced", "stale", "reauth_required"] as const;
export type CalendarRefusal = (typeof CALENDAR_REFUSALS)[number];

/** The calendar_accounts columns the freshness check reads. */
export type CalendarAccountHealth = {
  id: string;
  provider: unknown;
  external_id: unknown;
  /** 'ok' | 'error' | 'reauth' (calendar_accounts_status_contract). */
  status: unknown;
  last_sync_at: unknown;
};

export type CalendarUse =
  | { kind: "current" }
  /** The last sync failed; it last synced `staleForMs` ago, inside the window. */
  | { kind: "within_window"; staleForMs: number }
  | { kind: "refused"; reason: CalendarRefusal };

/**
 * How booking may use one calendar's mirrored events at `now`. A calendar a
 * live provider read just covered is current whatever its mirror. A revoked
 * sign-in refuses; a mirror never synced refuses; otherwise its age decides,
 * and an 'ok' status doesn't stretch the window: the writer only runs while
 * the app is open, so an old 'ok' is as stale as an old failure.
 */
export function calendarUse(account: CalendarAccountHealth, now: Date, liveCovered = false): CalendarUse {
  if (liveCovered) return { kind: "current" };
  if (account.status === "reauth") return { kind: "refused", reason: "reauth_required" };
  const synced = typeof account.last_sync_at === "string" ? Date.parse(account.last_sync_at) : Number.NaN;
  if (Number.isNaN(synced)) return { kind: "refused", reason: "not_synced" };
  const staleForMs = Math.max(0, now.getTime() - synced);
  if (staleForMs > STALE_AVAILABILITY_WINDOW_MS) return { kind: "refused", reason: "stale" };
  return account.status === "ok" ? { kind: "current" } : { kind: "within_window", staleForMs };
}

/** A booking entry point refused: a counted calendar isn't current enough to offer the host's time. */
export class CalendarRefusedError extends Error {
  constructor(
    readonly reason: CalendarRefusal,
    readonly accountId: string,
  ) {
    super(`calendar ${accountId} refused: ${reason}`);
    this.name = "CalendarRefusedError";
  }
}

/**
 * The one gate every booking entry point (preview, an offer's times, book)
 * passes through: each of the host's accounts the link counts as busy must be
 * usable. Throws CalendarRefusedError on the first refusal; else says whether
 * a failing calendar was served inside the window. Accounts the link doesn't
 * count never matter.
 */
export function checkHostCalendars(
  accounts: readonly CalendarAccountHealth[],
  busyIds: Iterable<string>,
  now: Date,
  liveCovered: ReadonlySet<string>,
): { served: "current" | "within_window" } {
  const ids = new Set(busyIds);
  let served: "current" | "within_window" = "current";
  for (const account of accounts) {
    if (!ids.has(account.id)) continue;
    const use = calendarUse(account, now, liveCovered.has(account.id));
    if (use.kind === "refused") throw new CalendarRefusedError(use.reason, account.id);
    if (use.kind === "within_window") {
      console.info("[booking] offering times from a calendar whose sync is failing", {
        accountId: account.id,
        staleSeconds: Math.round(use.staleForMs / 1000),
      });
      served = "within_window";
    }
  }
  return { served };
}

/**
 * The accounts a Google freeBusy read of `email`'s primary calendar covered
 * (its login row `google:<email>` and primary `google:<email>:<email>`), or
 * none when there was no read: no token, or freeBusy failed.
 */
export function googleLiveCovered(accounts: readonly CalendarAccountHealth[], email: string | null): Set<string> {
  const out = new Set<string>();
  if (!email) return out;
  const address = email.trim().toLowerCase();
  const keys = new Set([`google:${address}`, `google:${address}:${address}`]);
  for (const account of accounts) {
    if (account.provider !== "google" || typeof account.external_id !== "string") continue;
    if (keys.has(account.external_id.toLowerCase())) out.add(account.id);
  }
  return out;
}

type Busy = { start: string; end: string };

/**
 * The gate's reads for one host: their live calendar accounts and, when the
 * link counts a Google calendar and a token is at hand, Google's freeBusy for
 * their primary calendar. Throws CalendarRefusedError when a counted calendar
 * isn't current (a failed accounts read throws too: never "all free"); else
 * returns the live busy blocks, null when there was no live read.
 */
export async function hostCalendarGate(
  readAccounts: () => PromiseLike<Read>,
  busyIds: ReadonlySet<string>,
  google: { email: string | null; read: () => Promise<Busy[] | null> } | null,
  now = new Date(),
): Promise<Busy[] | null> {
  const res = await readAccounts();
  if (res.error) throw new Error(`calendar accounts: ${res.error.message}`);
  if (!Array.isArray(res.data)) throw new Error("calendar accounts: the answer is not a list");
  const accounts = res.data as CalendarAccountHealth[];
  const wantsGoogle = accounts.some((a) => a.provider === "google" && busyIds.has(a.id));
  const live = google && wantsGoogle ? await google.read() : null;
  const covered = googleLiveCovered(accounts, live ? (google?.email ?? null) : null);
  checkHostCalendars(accounts, busyIds, now, covered);
  return live;
}

/** The times every host of a collective link is free for, in order (booking-public). */
export function intersectDates(lists: Date[][]): Date[] {
  if (lists.length === 0) return [];
  const key = (d: Date) => d.toISOString();
  let set = new Set(lists[0].map(key));
  for (const list of lists.slice(1)) {
    const next = new Set(list.map(key));
    set = new Set([...set].filter((iso) => next.has(iso)));
  }
  return [...set].map((iso) => new Date(iso)).sort((a, b) => a.getTime() - b.getTime());
}

/** A link's busy list (busy_calendar_ids); unset means Moduo events and work sessions. */
export function busyIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ["moduo", TASKS_BUSY_ID];
  return raw.filter((id): id is string => typeof id === "string" && id.length > 0);
}
