/** The runtime port's calendar (implemented in runtime.web.calendar.ts). */

import type { CalendarItemKind, ConferenceProvider } from "@contracts/vocabularies";

import type {
  CalendarAccountModel,
  CalendarAttendeeInput,
  CalendarEventModel,
  CalendarEventPatch,
  CalendarLiveEvent,
  CalendarMirrorEventInput,
  CalendarModuleBundle,
} from "../features/calendar/events";
import type { CalendarWindow } from "../features/calendar/window";
import type { Database } from "../types/supabase";
import type { SharedCalendar } from "./calendar-busy";

/** A booking link as stored (`exposed_slot_links`); the calendar feature reads it into a BookingLink. */
export type BookingLinkRow = Database["public"]["Tables"]["exposed_slot_links"]["Row"];
/** A new booking link's row, as `createBookingLink` stores it. */
export type BookingLinkInsert = Database["public"]["Tables"]["exposed_slot_links"]["Insert"];

/** An offer as made (CALR-19). */
export type SlotOffer = {
  id: string;
  slug: string;
  status: string;
  expiresAt: string;
  holdEventIds: string[];
};

export type CalendarRuntime = {
  // ── Wave-2 module surface (workspace-scoped, Supabase-first) ──────────
  // (Bundle/patch shapes live below the ModuoRuntime type.)
  // Writes go through calendar_op_* RPCs (guard + write + entities upsert
  // + attributed activity in one txn); reads are indexed SELECTs.
  /**
   * Events + accounts bundle. Reads DEGRADE to empty pre-migration.
   *
   * `window` bounds the events read to a date range (SCALE-1 — it used to
   * fetch all history); omitted = {@link defaultCalendarWindow}. Recurring
   * series always come through regardless of the window, since their stored
   * start is the first occurrence, not the one you're looking at.
   */
  listModule(workspaceId: string, window?: CalendarWindow): Promise<CalendarModuleBundle>;
  /**
   * Preview as (CALR-16): the masked read and busy blocks run for `as`, cut to
   * your own events, and `as`'s level on each of your calendars. A failed read
   * is `failed`, never an empty week. Optional: web only.
   */
  preview?(q: { workspaceId: string; as: string; window: CalendarWindow }): Promise<{
    rows: CalendarEventModel[];
    busy: CalendarEventModel[];
    levels: { calendarId: string; level: "view" | "freebusy" | "none" }[];
    failed: boolean;
  }>;
  /** Teammates' calendars you can see, at their level (CALR-16); `[]` when the read fails. */
  sharedWithMe?(workspaceId: string): Promise<SharedCalendar[]>;
  createEvent(input: {
    workspaceId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    allDay?: boolean;
    rrule?: string | null;
    description?: string;
    // Event data v2 (CALR-6): each is sent only when set, so this build still
    // creates events against a database with the old 7-argument op.
    /** The calendars row id; omitted = your Moduo calendar. */
    calendarId?: string;
    location?: string;
    attendees?: CalendarAttendeeInput[];
    conferenceUrl?: string;
    /** Omit to read it from the link. */
    conferenceProvider?: ConferenceProvider;
    isPrivate?: boolean;
    kind?: CalendarItemKind;
    /** Only with kind "focus". */
    focusTaskId?: string;
  }): Promise<CalendarEventModel>;
  updateEvent(input: {
    workspaceId: string;
    eventId: string;
    patch: CalendarEventPatch;
  }): Promise<CalendarEventModel>;
  removeEvent(input: { workspaceId: string; eventId: string }): Promise<void>;
  /** Un-delete a soft-deleted native event (the delete toast's Undo, DF-5). */
  restoreEvent(input: { workspaceId: string; eventId: string }): Promise<CalendarEventModel>;
  // ── One occurrence (CALR-11): This event on a Moduo repeat. `originalStart` is
  // the occurrence's start as the series draws it (an ISO instant).
  /** Change one occurrence: its override, made the first time. Resolves with the override. */
  updateOccurrence(input: {
    workspaceId: string;
    seriesId: string;
    originalStart: string;
    patch: CalendarEventPatch;
  }): Promise<CalendarEventModel>;
  /** Delete one occurrence: an exdate on the series, and its override if it has one. */
  removeOccurrence(input: {
    workspaceId: string;
    seriesId: string;
    originalStart: string;
  }): Promise<void>;
  /** The occurrence delete's Undo. Resolves with the series. */
  restoreOccurrence(input: {
    workspaceId: string;
    seriesId: string;
    originalStart: string;
  }): Promise<CalendarEventModel>;
  upsertAccount(input: {
    workspaceId: string;
    provider: string;
    externalId: string;
    displayLabel: string;
    color?: string | null;
    status?: string | null;
    lastSyncAt?: string | null;
    /**
     * CAL-8: the CalDAV/ICS connection descriptor JSON. OMIT (undefined) to
     * keep the stored value — the RPC param is only sent when provided, so
     * OAuth callers keep working against a pre-CAL-8 database.
     */
    syncToken?: string | null;
    /** CALR-20: sent only when defined, like syncToken. */
    readOnly?: boolean;
    busyDefault?: boolean;
  }): Promise<CalendarAccountModel>;
  removeAccount(input: { workspaceId: string; accountId: string }): Promise<void>;
  /** CALR-20: Remove's Undo; brings back the account and the events that Remove took. */
  restoreAccount(input: { workspaceId: string; accountId: string }): Promise<CalendarAccountModel>;
  /** CALR-20: Counts as busy for booking links. */
  setAccountBusy(input: {
    workspaceId: string;
    accountId: string;
    busy: boolean;
  }): Promise<CalendarAccountModel>;
  /**
   * Live events (CALR-7): follow inserts, updates and deletes of the
   * workspace's calendar events as they happen, plus a `resync` whenever
   * changes may have been missed (a rejoin, the network coming back) or you
   * come back to the window. One channel per workspace and person is shared
   * by every listener. Returns the stop function (safe to call twice).
   * `via` is "rejoin" when a `resync` comes from the socket rejoining, which
   * waits out the rejoin jitter (the network coming back reads the same).
   */
  listenLive(
    input: { workspaceId: string; selfId: string },
    listener: (event: CalendarLiveEvent, via?: "rejoin") => void,
  ): () => void;
  /** Batched idempotent mirror upsert (the desktop sync engine's write). */
  mirrorEvents(input: {
    workspaceId: string;
    accountId: string;
    events: CalendarMirrorEventInput[];
    deletedExternalIds?: string[];
  }): Promise<{ upserted: number; removed: number }>;

  /**
   * Save a change to a mirrored Google event on Google first (CALR-8), then
   * mirror Google's answer. Resolves with the event as saved; throws Google's
   * reason when it refuses, and nothing is stored.
   */
  updateGoogleEvent(input: {
    workspaceId: string;
    event: CalendarEventModel;
    account: CalendarAccountModel;
    patch: CalendarEventPatch;
  }): Promise<CalendarEventModel>;
  /**
   * All events on a Google repeat (CALR-11): patch the series (`instance.externalSeriesId`)
   * on Google, without times, then store the change on `instances`, the ones shown.
   */
  updateGoogleSeries(input: {
    workspaceId: string;
    account: CalendarAccountModel;
    instance: CalendarEventModel;
    instances: CalendarEventModel[];
    patch: CalendarEventPatch;
  }): Promise<void>;
  /** Delete a Google repeat's series on Google, then tombstone `instances` (CALR-11). */
  removeGoogleSeries(input: {
    workspaceId: string;
    account: CalendarAccountModel;
    instance: CalendarEventModel;
    instances: CalendarEventModel[];
  }): Promise<void>;
  /** Delete a mirrored Google event on Google (guests are told), then tombstone the mirror (CALR-8). */
  removeGoogleEvent(input: {
    workspaceId: string;
    event: CalendarEventModel;
    account: CalendarAccountModel;
  }): Promise<void>;

  /**
   * What the Event view shows beyond the row (CALR-10): the calendar it is on
   * (name, kind, owner), that calendar's sharing as `share_op_state` reports
   * it, and the booking link it was booked through. Each part is null when it
   * can't be read; this never throws for a missing piece.
   */
  eventContext(input: { eventId: string; calendarRef: string | null }): Promise<{
    calendar: { name: string; kind: string; ownerId: string } | null;
    share: {
      workspaceLevel: string | null;
      people: { userId: string; level: string }[];
    } | null;
    booking: { linkName: string | null; bookedAt: string } | null;
  }>;

  /**
   * A booking link as its panel shows it (CALR-17): the link, its co-hosts and
   * their answers, and its upcoming bookings. Null when there is no such link (a failed read throws);
   * hosts and bookings fail soft to empty.
   */
  bookingLink(input: { linkId: string; workspaceId: string }): Promise<{
    link: BookingLinkRow;
    hosts: { userId: string; status: string }[];
    bookings: { id: string; name: string; email: string; startsAt: string; endsAt: string }[];
  } | null>;
  /**
   * The host's email, public name and picture, as a booking link stores them. A failed read
   * throws: saving fallbacks would replace the host's public name and picture (644-1).
   */
  bookingHost(userId: string): Promise<{
    email: string | null;
    displayName: string | null;
    avatarUrl: string | null;
  }>;
  /**
   * Store a new booking link and answer its id (SN-9). A database without TX-6's
   * `guest_reminder_minutes` yet saves the rest.
   */
  createBookingLink(row: BookingLinkInsert): Promise<string>;
  /** Whether Google (for Meet) and Zoom are connected for booking links; false when it can't tell. */
  bookingVideo(): Promise<{ google_meet: boolean; zoom: boolean }>;
  /** Write only the fields set on a booking link (CALR-17). */
  updateBookingLink(input: {
    linkId: string;
    patch: { paused?: boolean; durationMinutes?: number; busyCalendarIds?: string[] };
  }): Promise<void>;
  /** Offer specific times from a booking link, held or not (CALR-19); title, length and video default to the link's. Web only. */
  createOffer?(input: {
    workspaceId: string;
    linkId: string;
    startsAt: string[];
    hold: boolean;
    title?: string;
    durationMinutes?: number;
    videoProvider?: string;
  }): Promise<SlotOffer>;
  /** Release an offer's holds together; answers its status after. Web only. */
  releaseOffer?(input: { workspaceId: string; offerId: string }): Promise<string>;
  /** Your first unpaused booking link in the workspace, the one O offers from with none open. */
  firstOpenBookingLink?(input: { workspaceId: string; userId: string }): Promise<string | null>;

  /**
   * Outlook Calendar through calendar-microsoft-web (view only; web and desktop
   * share it). A refusal throws an Error whose message is the function's code
   * (`outlook_reauth`, `outlook_not_connected`, …).
   */
  /** The Microsoft consent URL for a connect that returns to `origin`. */
  startOutlookConnect?(origin: string): Promise<string>;
  /**
   * Every calendar of one `outlook:<email>` login in the window, never a partial
   * list. No web token for the login, or no Microsoft client on the server,
   * throws `web_provider_sync_skipped` (the sync loop leaves the account alone).
   */
  outlookEvents?(input: {
    externalAccountId: string;
    timeMin: string;
    timeMax: string;
    /** Sent (null on a first sync) for the delta feed; omitted for the window's list. */
    cursor?: string | null;
  }): Promise<ProviderFetch>;
  /** Drop the stored web sign-in of a Microsoft login. */
  disconnectOutlook?(email: string): Promise<void>;

  /**
   * CalDAV kept live for booking links (calendar-live-web, booking-live-availability):
   * the server reads a CalDAV calendar only with a password the host gave it.
   * The ids of the caller's CalDAV and ICS calendars it can read.
   */
  liveCalendarIds?(): Promise<string[]>;
  /** Give the server a CalDAV calendar's password (checked against the server first). Refusals throw their code. */
  storeCaldavPassword?(input: { accountId: string; password: string }): Promise<void>;
  /** Give the server an ICS feed's address (the one the calendar was added with). Refusals throw their code. */
  storeIcsUrl?(input: { accountId: string; url: string }): Promise<void>;

  /**
   * Fetch a connected account's RAW provider events for a window. Desktop
   * uses the Tauri OAuth engine. Web fetches Google and Outlook through the
   * stored refresh token and throws for providers it cannot read (so the sync
   * loop does not treat "unsupported" as "this calendar is empty").
   * `externalAccountId` is the provider account id.
   */
  fetchExternalEvents(input: {
    provider: "google" | "microsoft" | "caldav" | "ics";
    externalAccountId: string;
    timeMin: string;
    timeMax: string;
    /** CAL-8: the account row's connection descriptor (caldav needs server+username; ignored by OAuth providers). */
    syncToken?: string | null;
    /**
     * The account's provider cursor (`calendar_accounts.provider_cursor`), null on
     * a first sync. Google and Outlook then answer their change feed; CalDAV and
     * ICS ignore it and answer the window's list.
     */
    cursor?: string | null;
  }): Promise<ProviderFetch>;
  /**
   * Store the cursor a change feed answered, after its mirror write. Optional,
   * and the sync carries on when it fails (a database without the column).
   */
  setAccountCursor?(input: {
    workspaceId: string;
    accountId: string;
    cursor: string | null;
  }): Promise<void>;
  /**
   * Tombstone what a change feed reports gone but the app hasn't loaded, each on
   * its own calendar (the external id, or the repeat's instances). Optional.
   */
  mirrorRemovals?(input: {
    workspaceId: string;
    accountId: string;
    removals: { calendarId: string; id: string }[];
  }): Promise<void>;
};

/**
 * Where a deletion may be inferred from absence: mirrored events of
 * `calendarId` (and of `seriesId` only, when set) overlapping [timeMin, timeMax)
 * that the answer doesn't carry. Mirrors supabase/functions/_shared/calendar-feed.ts.
 */
export type ProviderScope = {
  calendarId: string;
  seriesId?: string;
  timeMin: string;
  timeMax: string;
};

/** A provider's change feed (macro-calendar-change-feed). */
export type ProviderChanges = {
  /** Events to mirror, each tagged with its `calendarId`. */
  events: Record<string, unknown>[];
  /**
   * What the provider says is gone, on the calendar that said so (Google reuses
   * one id across a login's calendars); a repeat's id also retires its instances.
   */
  removed: { calendarId: string; id: string }[];
  /** What was enumerated whole; empty for a pure change read. */
  scopes: ProviderScope[];
  /** The cursor to store after the mirror; null = none (the next sync takes a full snapshot). */
  cursor: string | null;
};

/** A bare list is a full snapshot of the requested window (CalDAV, ICS, an older function). */
export type ProviderFetch = Record<string, unknown>[] | ProviderChanges;
