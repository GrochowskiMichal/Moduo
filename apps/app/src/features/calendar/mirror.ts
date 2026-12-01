// The provider→mirror mapper (CAL-6, AC12). The desktop sync engine fetches raw
// Google / Microsoft-Graph events; this pure layer normalizes them to the
// `CalendarMirrorEventInput` shape the `calendar_op_mirror_events` op takes,
// so the web (and desktop) render one Supabase-owned truth. Keeping it pure +
// tested is the AC12 proof; the op is idempotent by (account, external id), so
// re-syncing updates and never duplicates.
//
// All-day normalization (the events.ts note): a provider all-day carries a
// date-only ("2026-07-02"), which naively parsed as UTC midnight spills a day
// east of UTC. We resolve it to LOCAL midnight so the grid's local-day math
// lands it on the right column.

// Extensions and no app aliases: the server-side sync loads this file under Deno.
import { googleConferenceUrl, graphConferenceUrl } from "./meeting-link.ts";
import type { CalendarAttendee, CalendarMirrorEventInput } from "./mirror-input.ts";

/** Loosely-typed provider JSON — we read only the fields we normalize. */
export type RawProviderEvent = Record<string, unknown>;

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

/** ISO instant for LOCAL midnight of a YYYY-MM-DD date-only value (all-day). */
export function localMidnightIso(dateOnly: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateOnly);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Normalize any ISO-ish instant to a canonical ISO string; null if unparseable. */
function instantIso(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Graph's UTC zone aliases — the only naive zone we can normalize losslessly. */
function isUtcZone(tz: string | null): boolean {
  if (!tz) return true; // absent → the desktop sync's UTC contract
  const t = tz.toLowerCase();
  return t === "utc" || t === "etc/utc" || t === "coordinated universal time";
}

/**
 * A Microsoft-Graph timed instant. Graph returns a NAIVE wall value (no offset)
 * beside a `timeZone` field; the desktop sync engine requests events in UTC
 * (`Prefer: outlook.timezone="UTC"`), so a naive value is UTC — append `Z`.
 * Values with an explicit offset/`Z` parse as-is. A naive value tagged with a
 * NON-UTC zone means the UTC contract was broken upstream: rather than emit an
 * 8-hour-wrong instant, we DROP the event (Graph uses Windows zone names, which
 * `Intl` can't resolve here) — a missing chip beats a wrong-slot one. In
 * practice this branch never fires because our own sync sets the header.
 */
function graphTimedInstant(v: unknown, timeZone: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  if (hasZone) return instantIso(s);
  if (!isUtcZone(str(timeZone))) return null; // contract violated — drop, don't lie
  return instantIso(`${s}Z`);
}

/** Provider status → the two the op keeps: 'confirmed' | 'cancelled'. */
function normalizeStatus(raw: string | null): "confirmed" | "cancelled" {
  return raw === "cancelled" ? "cancelled" : "confirmed";
}

// KNOWN GAP (v1 = series edits, spec §7c): a cancelled SINGLE OCCURRENCE of a
// recurring series often arrives with no start/end (just an originalStartTime),
// so it maps to null and its tombstone never reaches the op — that one instance
// keeps rendering. Acceptable at alpha; a per-occurrence exception tombstone is
// a follow-up. CALR-11 stores an instance's externalSeriesId and originalStart,
// but the op still skips a row without times.

/** Only send `location` when there is one, so the sync never clears it by accident. */
function withLocation(value: string | null): { location?: string } {
  return value ? { location: value } : {};
}

/**
 * Always send `conferenceUrl`: the provider event is the whole truth, so null says
 * its meeting link was removed and the op clears the stored one (CALR-6). A meeting
 * URL someone pasted into the location still fills in: the op splits the location.
 * The op drops a value that is no web address.
 */
function withConferenceUrl(value: string | null): { conferenceUrl: string | null } {
  return { conferenceUrl: value };
}

/** A trimmed, non-empty string or null. */
function trimmed(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

// ── Google Calendar API v3 event → mirror input ──────────────────────────────

/** Google's guests → the stored shape; guests without an email are dropped. */
function googleAttendees(value: unknown): CalendarAttendee[] {
  if (!Array.isArray(value)) return [];
  const out: CalendarAttendee[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const email = str(raw.email);
    if (!email) continue;
    out.push({
      email,
      name: str(raw.displayName) ?? "",
      status: str(raw.responseStatus) ?? "needsAction",
      ...(raw.self === true ? { self: true } : {}),
    });
  }
  return out;
}

/**
 * Map one Google event. Returns null when it lacks an id or resolvable times.
 * Google `recurrence` is an array of RFC-5545 lines — we take the RRULE line.
 * All-day events use `start.date`/`end.date` (date-only); timed use `dateTime`.
 */
export function mapGoogleEvent(raw: RawProviderEvent): CalendarMirrorEventInput | null {
  const externalEventId = str(raw.id);
  if (!externalEventId) return null;

  const start = (raw.start ?? {}) as Record<string, unknown>;
  const end = (raw.end ?? {}) as Record<string, unknown>;
  const startDate = str(start.date);
  const endDate = str(end.date);
  const allDay = Boolean(startDate);

  const startsAt = allDay
    ? startDate
      ? localMidnightIso(startDate)
      : null
    : instantIso(start.dateTime);
  const endsAt = allDay ? (endDate ? localMidnightIso(endDate) : null) : instantIso(end.dateTime);
  if (!startsAt || !endsAt) return null;

  const recurrence = Array.isArray(raw.recurrence) ? (raw.recurrence as unknown[]) : [];
  const rruleLine = recurrence
    .map((l) => (typeof l === "string" ? l : ""))
    .find((l) => l.toUpperCase().startsWith("RRULE:"));
  const rrule = rruleLine ? rruleLine.slice("RRULE:".length).trim() || null : null;

  return {
    externalEventId,
    title: str(raw.summary) ?? "",
    startsAt,
    endsAt,
    allDay,
    rrule,
    status: normalizeStatus(str(raw.status)),
    description: str(raw.description) ?? "",
    calendarId: str(raw.calendarId) ?? undefined,
    // The place and the meeting link travel separately (CALR-6).
    ...withLocation(trimmed(raw.location)),
    ...withConferenceUrl(googleConferenceUrl(raw)),
    // CALR-8: privacy and guests, always sent (Google's event is the whole truth).
    isPrivate: raw.visibility === "private" || raw.visibility === "confidential",
    attendees: googleAttendees(raw.attendees),
    // CALR-11: an instance of a repeat says which one, and which occurrence it replaces.
    ...googleInstance(raw),
    // CALR-20b: which meeting it is, and whether you organize it.
    ...googleIdentity(raw),
  };
}

/**
 * Google's iCalUID and whether you organize the event (organizer.self), each
 * sent only when Google gives it, so the stored value stays otherwise.
 */
function googleIdentity(
  raw: RawProviderEvent,
): Pick<CalendarMirrorEventInput, "iCalUID" | "isOrganizer"> {
  const iCalUID = str(raw.iCalUID);
  const organizer = raw.organizer && typeof raw.organizer === "object" ? raw.organizer : null;
  return {
    ...(iCalUID ? { iCalUID } : {}),
    ...(organizer ? { isOrganizer: (organizer as Record<string, unknown>).self === true } : {}),
  };
}

/** The repeat an instance belongs to; nothing for an event that is no instance. */
function googleInstance(
  raw: RawProviderEvent,
): Pick<CalendarMirrorEventInput, "externalSeriesId" | "originalStart"> {
  const externalSeriesId = str(raw.recurringEventId);
  const original = (raw.originalStartTime ?? {}) as Record<string, unknown>;
  const date = str(original.date);
  const originalStart = date ? localMidnightIso(date) : instantIso(original.dateTime);
  return {
    ...(externalSeriesId ? { externalSeriesId } : {}),
    ...(originalStart ? { originalStart } : {}),
  };
}

// ── Microsoft Graph event → mirror input ─────────────────────────────────────

/** Graph recurrence patterns → a best-effort RRULE; null for unsupported ones. */
function graphRecurrenceToRrule(recurrence: unknown): string | null {
  if (!recurrence || typeof recurrence !== "object") return null;
  const pattern = (recurrence as Record<string, unknown>).pattern as
    Record<string, unknown> | undefined;
  if (!pattern) return null;
  const type = str(pattern.type)?.toLowerCase();
  const interval = typeof pattern.interval === "number" ? pattern.interval : 1;
  const intervalPart = interval > 1 ? `;INTERVAL=${interval}` : "";
  const DAYS: Record<string, string> = {
    sunday: "SU",
    monday: "MO",
    tuesday: "TU",
    wednesday: "WE",
    thursday: "TH",
    friday: "FR",
    saturday: "SA",
  };
  const byday = Array.isArray(pattern.daysOfWeek)
    ? (pattern.daysOfWeek as unknown[])
        .map((d) => DAYS[str(d)?.toLowerCase() ?? ""] ?? "")
        .filter(Boolean)
        .join(",")
    : "";
  switch (type) {
    case "daily":
      return `FREQ=DAILY${intervalPart}`;
    case "weekly":
      return `FREQ=WEEKLY${intervalPart}${byday ? `;BYDAY=${byday}` : ""}`;
    case "absolutemonthly":
    case "relativemonthly":
      return `FREQ=MONTHLY${intervalPart}`;
    case "absoluteyearly":
    case "relativeyearly":
      return `FREQ=YEARLY${intervalPart}`;
    default:
      return null; // unsupported → render as a single occurrence
  }
}

/** Map one Microsoft-Graph event. Returns null without an id or times. */
export function mapOutlookEvent(raw: RawProviderEvent): CalendarMirrorEventInput | null {
  const externalEventId = str(raw.id);
  if (!externalEventId) return null;

  const start = (raw.start ?? {}) as Record<string, unknown>;
  const end = (raw.end ?? {}) as Record<string, unknown>;
  const allDay = raw.isAllDay === true;

  // Graph timed events carry a naive dateTime + a timeZone; all-day ones are
  // date-midnight in the account zone. We normalize the wall value to local.
  const startsAt = allDay
    ? localMidnightIso(str(start.dateTime) ?? "")
    : graphTimedInstant(start.dateTime, start.timeZone);
  const endsAt = allDay
    ? localMidnightIso(str(end.dateTime) ?? "")
    : graphTimedInstant(end.dateTime, end.timeZone);
  if (!startsAt || !endsAt) return null;

  const cancelled = raw.isCancelled === true;

  return {
    externalEventId,
    title: str(raw.subject) ?? "",
    startsAt,
    endsAt,
    allDay,
    rrule: graphRecurrenceToRrule(raw.recurrence),
    status: cancelled ? "cancelled" : "confirmed",
    description: str(raw.bodyPreview) ?? "",
    calendarId: str(raw.calendarId) ?? undefined,
    // The place and the meeting link travel separately (CALR-6).
    ...withLocation(
      trimmed((raw.location as { displayName?: unknown } | null | undefined)?.displayName),
    ),
    ...withConferenceUrl(graphConferenceUrl(raw)),
  };
}

// ── batch mapping (what the sync orchestrator calls) ─────────────────────────

export type CalendarProviderKind = "google" | "microsoft";

/** Map a provider's fetched events, dropping any that can't be normalized. */
export function mapProviderEvents(
  provider: CalendarProviderKind,
  raws: RawProviderEvent[],
): CalendarMirrorEventInput[] {
  const map = provider === "google" ? mapGoogleEvent : mapOutlookEvent;
  const out: CalendarMirrorEventInput[] = [];
  for (const raw of raws) {
    const mapped = map(raw);
    if (mapped) out.push(mapped);
  }
  return out;
}

// ── what a sync may tombstone (macro-calendar-change-feed) ─────────────────────
// After Macro's Google sync: a deletion is either one the provider reports (a
// change feed's `removed`: Google status=cancelled, Graph @removed read back as
// gone) or one inferred from absence, and only a full snapshot may infer one, only
// inside the range it enumerated. A sync once diffed every loaded event (−12/+24
// months) against a −30/+120-day fetch, so an event outside the fetch or one the
// mapper couldn't read was tombstoned, and calendar_events_booking_follow read a
// tombstoned future booking as a host cancel and emailed its guests.
/** Where absence may be read as deletion; `calendarId` null = the whole account. */
export type SnapshotScope = {
  calendarId: string | null;
  seriesId?: string;
  timeMin: string;
  timeMax: string;
};

/** What a deletion diff never touches: ids still at the provider, and repeats not read whole. */
export type MirrorKeep = { ids: Set<string>; series: Set<string> };

/** A mirrored event, as much as the diff reads. */
export type MirroredRef = {
  externalEventId: string | null;
  calendarId: string;
  startsAt: string;
  endsAt: string;
  externalSeriesId?: string | null;
};

function overlaps(event: MirroredRef, scope: SnapshotScope): boolean {
  const start = Date.parse(event.startsAt);
  const end = Date.parse(event.endsAt);
  // Times it can't read: never inferred gone.
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  return start < Date.parse(scope.timeMax) && Math.max(end, start + 1) > Date.parse(scope.timeMin);
}

function inScope(event: MirroredRef, scope: SnapshotScope): boolean {
  if (scope.calendarId !== null && event.calendarId !== scope.calendarId) return false;
  if (scope.seriesId !== undefined && event.externalSeriesId !== scope.seriesId) return false;
  return overlaps(event, scope);
}

function kept(id: string, keep: MirrorKeep): boolean {
  if (keep.ids.has(id)) return true;
  const sep = id.indexOf("::");
  return sep > 0 && keep.series.has(id.slice(0, sep));
}

/**
 * The external ids to tombstone: what the provider says is gone (a repeat's id
 * takes its mirrored instances with it), plus mirrored events inside a snapshot
 * scope that the snapshot didn't carry and `keep` doesn't hold. An id the
 * answer still carries is never tombstoned (an event moved between calendars).
 */
export function deletedExternalIds(input: {
  mirrored: MirroredRef[];
  present: CalendarMirrorEventInput[];
  /** Gone at the provider, per calendar (Google reuses an id across a login's calendars). */
  removed: { calendarId: string; id: string }[];
  scopes: SnapshotScope[];
  keep: MirrorKeep;
}): string[] {
  const present = new Set(input.present.map((e) => e.externalEventId));
  const removed = new Set(input.removed.map((r) => JSON.stringify([r.calendarId, r.id])));
  const isRemoved = (calendarId: string, id: string | null | undefined) =>
    Boolean(id) && removed.has(JSON.stringify([calendarId, id]));
  const out = new Set<string>();
  for (const event of input.mirrored) {
    const id = event.externalEventId;
    if (!id || present.has(id)) continue;
    if (isRemoved(event.calendarId, id) || isRemoved(event.calendarId, event.externalSeriesId)) {
      out.add(id);
      continue;
    }
    if (kept(id, input.keep)) continue;
    if (input.scopes.some((scope) => inScope(event, scope))) out.add(id);
  }
  return [...out];
}

/**
 * The removals the loaded list doesn't hold (past its window or cap): the cursor
 * moves past them, so they go to calendar_op_mirror_removals, which matches each
 * on its own calendar (the external id, or the repeat's instances).
 */
export function unloadedRemovals(input: {
  mirrored: MirroredRef[];
  present: CalendarMirrorEventInput[];
  removed: { calendarId: string; id: string }[];
}): { calendarId: string; id: string }[] {
  const loaded = new Set(input.mirrored.flatMap((e) => [e.externalEventId, e.externalSeriesId]));
  const present = new Set(input.present.map((e) => e.externalEventId));
  return input.removed.filter((r) => !loaded.has(r.id) && !present.has(r.id));
}

/** The ids of provider events the mapper couldn't read: never inferred gone. */
export function unreadableIds(
  raws: RawProviderEvent[],
  mapped: CalendarMirrorEventInput[],
): Set<string> {
  const read = new Set(mapped.map((e) => e.externalEventId));
  const out = new Set<string>();
  for (const raw of raws) {
    const id = str(raw.id);
    if (id && !read.has(id)) out.add(id);
  }
  return out;
}
