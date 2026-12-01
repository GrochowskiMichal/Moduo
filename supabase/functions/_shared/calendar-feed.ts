// The provider change feed a calendar sync reads (macro-calendar-change-feed),
// after Macro's Google sync (crates/calendar_events: StoredGoogleCalendar::sync_plan,
// GoogleEventSyncBatch). Per provider calendar the account keeps a cursor: Google's
// nextSyncToken or Graph's deltaLink, plus the range the full snapshot that minted it
// enumerated. With a cursor that still covers the sync window, a sync reads only
// what changed, and a deletion is only what the provider reports (Google
// status=cancelled, Graph @removed confirmed gone). Without one (first sync, 410
// Gone, a window the range no longer covers) it takes one full snapshot, and only
// that may infer deletions from absence, inside its own range (a scope).
//
// The cursor is opaque to the app: it sends the stored one, mirrors the answer,
// then stores the answer's cursor (calendar_op_account_cursor). The desktop
// Outlook engine (apps/desktop/src-tauri/src/commands/calendar_feed.rs) writes
// the same JSON, so either side can carry on from the other's cursor.

export type FeedWindow = { timeMin: string; timeMax: string };

/** One calendar's cursor: the provider's token and the range its snapshot enumerated. */
export type FeedCursorEntry = { token: string; timeMin: string; timeMax: string };

/**
 * Where a deletion may be inferred from absence: mirrored events of `calendarId`
 * (of `seriesId` only, when set) that overlap [timeMin, timeMax) and that the
 * answer doesn't carry.
 */
export type FeedScope = { calendarId: string; seriesId?: string; timeMin: string; timeMax: string };

/**
 * An event the provider says is gone, on the calendar that said so: Google reuses
 * one event id across the calendars of a login, so a cancellation on one never
 * removes the copy on another.
 */
export type FeedRemoval = { calendarId: string; id: string };

/** One calendar's answer. `entry` null: nothing to carry on from (a bounded snapshot). */
export type CalendarFeed = {
  events: Record<string, unknown>[];
  removed: FeedRemoval[];
  scopes: FeedScope[];
  entry: FeedCursorEntry | null;
};

/** The `events` answer for a request that sent `cursor` (the app's ProviderChanges). */
export type FeedAnswer = {
  events: Record<string, unknown>[];
  removed: FeedRemoval[];
  scopes: FeedScope[];
  cursor: string | null;
};

/**
 * How far past the sync window a snapshot reaches. The window moves a day a day;
 * the slack lets a cursor serve about a month before a rebuild extends it (Macro's
 * maintained horizon, without its tail extension).
 */
export const SNAPSHOT_SLACK_DAYS = 30;
const DAY = 86_400_000;

/** The range a full snapshot enumerates for a sync window. */
export function snapshotRange(window: FeedWindow): FeedWindow {
  return {
    timeMin: new Date(Date.parse(window.timeMin)).toISOString(),
    timeMax: new Date(Date.parse(window.timeMax) + SNAPSHOT_SLACK_DAYS * DAY).toISOString(),
  };
}

/** Whether a cursor's range still covers the window, so its feed is enough. */
export function coversWindow(entry: FeedCursorEntry | null | undefined, window: FeedWindow): entry is FeedCursorEntry {
  if (!entry) return false;
  return Date.parse(entry.timeMin) <= Date.parse(window.timeMin) && Date.parse(entry.timeMax) >= Date.parse(window.timeMax);
}

function isEntry(value: unknown): value is FeedCursorEntry {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.token === "string" &&
    v.token.length > 0 &&
    typeof v.timeMin === "string" &&
    Number.isFinite(Date.parse(v.timeMin)) &&
    typeof v.timeMax === "string" &&
    Number.isFinite(Date.parse(v.timeMax))
  );
}

/** The stored cursor by calendar tag; anything unreadable is no cursor (a full snapshot). */
export function readFeedCursor(raw: unknown): Record<string, FeedCursorEntry> {
  if (typeof raw !== "string" || !raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  const calendars = (parsed as { v?: unknown; calendars?: unknown } | null)?.calendars;
  if ((parsed as { v?: unknown }).v !== 1 || !calendars || typeof calendars !== "object") return {};
  const out: Record<string, FeedCursorEntry> = {};
  for (const [tag, entry] of Object.entries(calendars as Record<string, unknown>)) {
    if (!isEntry(entry)) return {};
    out[tag] = { token: entry.token, timeMin: entry.timeMin, timeMax: entry.timeMax };
  }
  return out;
}

/** The cursor to store; null when no calendar has one. */
export function writeFeedCursor(entries: Record<string, FeedCursorEntry>): string | null {
  if (Object.keys(entries).length === 0) return null;
  return JSON.stringify({ v: 1, calendars: entries });
}

/**
 * Every calendar's feed as one answer. A calendar the old cursor had and the
 * provider no longer lists (removed or unshared) gets a scope over all time, so
 * its mirrored events go, as a full-account diff did before.
 */
export function combineFeeds(
  feeds: { tag: string; feed: CalendarFeed }[],
  previous: Record<string, FeedCursorEntry>,
): FeedAnswer {
  const answer: FeedAnswer = { events: [], removed: [], scopes: [], cursor: null };
  const next: Record<string, FeedCursorEntry> = {};
  for (const { tag, feed } of feeds) {
    answer.events.push(...feed.events);
    answer.removed.push(...feed.removed);
    answer.scopes.push(...feed.scopes);
    if (feed.entry) next[tag] = feed.entry;
  }
  const listed = new Set(feeds.map((f) => f.tag));
  for (const tag of Object.keys(previous)) {
    if (!listed.has(tag)) {
      answer.scopes.push({ calendarId: tag, timeMin: "1970-01-01T00:00:00.000Z", timeMax: "9999-12-31T00:00:00.000Z" });
    }
  }
  answer.cursor = writeFeedCursor(next);
  return answer;
}

/** A page cap that is its own outcome: a snapshot cut short must never read as complete. */
export class FeedTooLarge extends Error {
  constructor(what: string) {
    super(`calendar_feed_too_large:${what}`);
    this.name = "FeedTooLarge";
  }
}
