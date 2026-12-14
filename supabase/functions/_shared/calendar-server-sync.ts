/**
 * The server's calendar sync (booking-live-availability): keeps the mirror (and
 * so the app and booking's fallback) fresh with nobody's app open. pg_cron calls
 * the calendar-sync function every 5 minutes (calendar_sync__kick); it claims a
 * capped batch of due accounts (calendar_sync__claim: Google, Outlook and
 * CalDAV and ICS ones the server holds a credential for, not synced by anyone in the
 * last 4 minutes, FOR UPDATE SKIP LOCKED under a lease) and syncs each here.
 *
 * Each account reads the provider exactly as the app's sync does (the change
 * feed of macro-calendar-change-feed for Google and Outlook, a window snapshot
 * for CalDAV, the whole feed for ICS), plans the write with the app's own mapper and deletion rules
 * (apps/app/src/features/calendar/mirror.ts, ics-mirror.ts, as
 * use-calendar-sync.ts planMirror does) and writes through the app's mirror ops
 * as the account's owner (calendar_sync__write). The app and the server never
 * fight: both write the same idempotent ops; the server stores a cursor only
 * with its own write, and only if the cursor is still the one it claimed with;
 * and an all-day event keeps the zone its row was written in (anchorAllDay).
 * One account's failure is recorded on that account and never stops the batch.
 */

import {
  deletedExternalIds,
  mapProviderEvents,
  type MirroredRef,
  type MirrorKeep,
  type SnapshotScope,
  unloadedRemovals,
  unreadableIds,
} from "../../../apps/app/src/features/calendar/mirror.ts";
import { mapIcsSnapshot } from "../../../apps/app/src/features/calendar/ics-mirror.ts";
import type { CalendarMirrorEventInput } from "../../../apps/app/src/features/calendar/mirror-input.ts";
import { zonedTimeToUtc } from "../../../apps/app/src/features/calendar/booking/slots.ts";
import type { FeedAnswer, FeedWindow } from "./calendar-feed.ts";
import { safeErrorCode } from "./safe-fetch.ts";

export const SERVER_SYNC = {
  /** pg_cron's schedule (20261201107000_calendar_server_sync.sql). */
  cron: "*/5 * * * *",
  /** Accounts one run claims. */
  batch: 25,
  /** Accounts synced at once. */
  concurrency: 4,
  /** An account synced (by the app or the server) this recently isn't due. */
  minAgeSeconds: 240,
  /** A claim lapses before the next run, so an account a run never reached is due again. */
  leaseSeconds: 240,
  /** No account starts after this long into a run (the function's wall clock is longer). */
  deadlineMs: 100_000,
} as const;

const DAY = 86_400_000;

/** The app's sync window (apps/app/src/features/calendar/sync.ts syncWindow): 30 days back, 120 ahead. */
export function serverSyncWindow(now: Date): FeedWindow {
  return {
    timeMin: new Date(now.getTime() - 30 * DAY).toISOString(),
    timeMax: new Date(now.getTime() + 120 * DAY).toISOString(),
  };
}

/** An account calendar_sync__claim handed this run. */
export type ClaimedAccount = {
  id: string;
  workspace_id: string;
  owner_id: string;
  provider: string;
  external_id: string;
  provider_cursor: string | null;
  /** The owner's saved zone (user_preferences.time_zone), for a new all-day event. */
  time_zone: string | null;
  /** The CalDAV descriptor. */
  sync_token?: string | null;
};

/** A CalDAV or ICS read: ICS resources (a feed is one, untagged, as the desktop reads it), a snapshot with no cursor. */
export type SnapshotAnswer = { kind: "snapshot"; resources: { ics: string; calendarId?: string; url?: string }[] };

export type ProviderRead =
  | { kind: "ok"; answer: FeedAnswer | SnapshotAnswer }
  /** The sign-in or password was refused: the account goes reauth. */
  | { kind: "revoked" }
  /** The server can't read this account (no stored credential): nothing changes. */
  | { kind: "skipped"; reason: string };

export type ServerMirrorPlan = {
  events: CalendarMirrorEventInput[];
  deletedExternalIds: string[];
  unloaded: { calendarId: string; id: string }[];
  /** The cursor to store with the write; undefined keeps the stored one (a snapshot has none). */
  cursor: string | null | undefined;
  /** The cursor the claim read: the write is superseded if it moved since. */
  expectedCursor: string | null;
};

export type FinishOutcome = { kind: "error" | "reauth" | "skipped"; error?: string };

export type ServerSyncDeps = {
  now(): Date;
  read(account: ClaimedAccount, window: FeedWindow): Promise<ProviderRead>;
  /** The account's mirrored events that end on or after `since`. */
  mirrored(account: ClaimedAccount, since: string): Promise<MirroredRef[]>;
  write(account: ClaimedAccount, plan: ServerMirrorPlan): Promise<"written" | "superseded" | "gone">;
  finish(account: ClaimedAccount, outcome: FinishOutcome): Promise<void>;
};

function isSnapshot(answer: FeedAnswer | SnapshotAnswer): answer is SnapshotAnswer {
  return (answer as SnapshotAnswer).kind === "snapshot";
}

/**
 * What one account's answer writes: the app's planMirror (use-calendar-sync.ts)
 * on the server. A change feed deletes what the provider reports and what its
 * scopes enumerated without; a CalDAV snapshot deletes only inside the window,
 * and nothing when a resource didn't parse. Nothing the mapper couldn't read is
 * ever deleted.
 */
export function planServerMirror(
  provider: string,
  answer: FeedAnswer | SnapshotAnswer,
  mirrored: MirroredRef[],
  zone: string | null,
  range?: FeedWindow,
): Omit<ServerMirrorPlan, "expectedCursor"> {
  let events: CalendarMirrorEventInput[];
  let keep: MirrorKeep;
  let scopes: SnapshotScope[];
  let removed: { calendarId: string; id: string }[] = [];
  let cursor: string | null | undefined;
  if (isSnapshot(answer)) {
    if (!range) throw new Error("calendar_sync_no_window");
    // A floating time is the owner's wall clock (the app reads it in the viewer's).
    const snapshot = mapIcsSnapshot(answer.resources, { ...range, floatingZone: zone });
    events = snapshot.events;
    keep = snapshot.keep;
    scopes = snapshot.complete ? [{ calendarId: null, ...range }] : [];
    cursor = undefined;
  } else {
    if (provider !== "google" && provider !== "microsoft") throw new Error(`calendar_sync_provider:${provider}`);
    events = mapProviderEvents(provider, answer.events);
    keep = { ids: unreadableIds(answer.events, events), series: new Set() };
    scopes = answer.scopes;
    removed = answer.removed;
    cursor = answer.cursor;
  }
  return {
    events,
    deletedExternalIds: deletedExternalIds({ mirrored, present: events, removed, scopes, keep }),
    unloaded: unloadedRemovals({ mirrored, present: events, removed }),
    cursor,
  };
}

/** The YYYY-MM-DD an instant falls on in `zone`. */
function dayInZone(ms: number, zone: string): number | null {
  try {
    const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
      new Date(ms),
    );
    const [y, m, d] = ymd.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  } catch {
    return null;
  }
}

/**
 * The UTC midnight of the day an all-day row's start names, whatever zone
 * wrote it. With the owner's zone, the day it falls on there (zones run from
 * UTC−12 to UTC+14, so the nearest midnight alone is wrong east of +12);
 * without one, the nearest midnight.
 */
function rowDay(ms: number, zone: string | null): number {
  const near = Math.round(ms / DAY) * DAY;
  if (!zone) return near;
  const day = dayInZone(ms + 1, zone);
  // The writer's zone may differ a little from the saved one: only trust it when
  // the offset it implies is a real zone's.
  return day !== null && ms - day >= -14 * 3_600_000 && ms - day <= 12 * 3_600_000 ? day : near;
}

/** The day the mapper's local midnight names (the mapper uses this runtime's zone). */
function localDay(iso: string): { y: number; m: number; d: number } {
  const t = new Date(iso);
  return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate() };
}

function dayAt(day: { y: number; m: number; d: number }, offsetMs: number): string {
  return new Date(Date.UTC(day.y, day.m - 1, day.d) + offsetMs).toISOString();
}

/**
 * All-day events at the midnight their rows already use. The app writes an
 * all-day event at its viewer's local midnight; the server has no viewer, so it
 * keeps the offset the stored row has (a moved day moves with it), and writes a
 * new one at midnight in the owner's saved zone (UTC without one; the app's
 * next sync rewrites that once, and the server follows the row from then on).
 */
export function anchorAllDay(
  events: CalendarMirrorEventInput[],
  mirrored: MirroredRef[],
  zone: string | null,
): CalendarMirrorEventInput[] {
  const stored = new Map(mirrored.filter((m) => m.externalEventId).map((m) => [m.externalEventId as string, m]));
  return events.map((event) => {
    if (!event.allDay) return event;
    const start = localDay(event.startsAt);
    const end = localDay(event.endsAt);
    const row = stored.get(event.externalEventId);
    if (row && Number.isFinite(Date.parse(row.startsAt)) && Number.isFinite(Date.parse(row.endsAt))) {
      const startOffset = Date.parse(row.startsAt) - rowDay(Date.parse(row.startsAt), zone);
      const endOffset = Date.parse(row.endsAt) - rowDay(Date.parse(row.endsAt), zone);
      return { ...event, startsAt: dayAt(start, startOffset), endsAt: dayAt(end, endOffset) };
    }
    if (!zone) return { ...event, startsAt: dayAt(start, 0), endsAt: dayAt(end, 0) };
    return {
      ...event,
      startsAt: zonedTimeToUtc(start.y, start.m, start.d, 0, 0, zone).toISOString(),
      endsAt: zonedTimeToUtc(end.y, end.m, end.d, 0, 0, zone).toISOString(),
    };
  });
}

export type SyncOutcome = "synced" | "superseded" | "gone" | "reauth" | "skipped" | "failed";

/** Only a fixed code is logged or stored: a provider error's message may hold a feed's address. */
function message(err: unknown): string {
  return safeErrorCode(err, "sync_failed").slice(0, 200);
}

/** Sync one claimed account. Never throws: a failure is recorded on the account. */
export async function syncServerAccount(deps: ServerSyncDeps, account: ClaimedAccount): Promise<SyncOutcome> {
  const window = serverSyncWindow(deps.now());
  try {
    const read = await deps.read(account, window);
    if (read.kind === "revoked") {
      await deps.finish(account, { kind: "reauth" });
      return "reauth";
    }
    if (read.kind === "skipped") {
      await deps.finish(account, { kind: "skipped", error: read.reason });
      return "skipped";
    }
    // From a day before the window: a feed's removals of older rows go as unloaded removals.
    const since = new Date(Date.parse(window.timeMin) - DAY).toISOString();
    const mirrored = await deps.mirrored(account, since);
    const plan = planServerMirror(account.provider, read.answer, mirrored, account.time_zone, window);
    const out = await deps.write(account, {
      ...plan,
      events: anchorAllDay(plan.events, mirrored, account.time_zone),
      expectedCursor: account.provider_cursor,
    });
    return out === "written" ? "synced" : out;
  } catch (err) {
    console.warn("[calendar-sync] account failed:", account.id, account.provider, message(err));
    await deps.finish(account, { kind: "error", error: message(err) }).catch(() => {});
    return "failed";
  }
}

export type RunSummary = { claimed: number; unstarted: number } & Record<SyncOutcome, number>;

/** One run: claim a batch, sync a few at a time until done or past the deadline. */
export async function runServerSync(
  deps: ServerSyncDeps & { claim(limit: number): Promise<ClaimedAccount[]> },
  opts: { limit?: number; concurrency?: number; deadlineMs?: number; clock?: () => number } = {},
): Promise<RunSummary> {
  const clock = opts.clock ?? Date.now;
  const started = clock();
  const accounts = await deps.claim(opts.limit ?? SERVER_SYNC.batch);
  const summary: RunSummary = {
    claimed: accounts.length,
    unstarted: 0,
    synced: 0,
    superseded: 0,
    gone: 0,
    reauth: 0,
    skipped: 0,
    failed: 0,
  };
  let next = 0;
  const deadline = opts.deadlineMs ?? SERVER_SYNC.deadlineMs;
  const worker = async () => {
    while (next < accounts.length) {
      if (clock() - started >= deadline) return;
      const account = accounts[next++];
      summary[await syncServerAccount(deps, account)] += 1;
    }
  };
  const workers = Math.max(1, Math.min(opts.concurrency ?? SERVER_SYNC.concurrency, accounts.length));
  await Promise.all(Array.from({ length: workers }, worker));
  summary.unstarted = accounts.length - next;
  return summary;
}
