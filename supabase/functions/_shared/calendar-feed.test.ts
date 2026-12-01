// Provider change feeds for calendar sync (macro-calendar-change-feed), after
// Macro's Google sync: a syncToken / deltaLink cursor per calendar, deletions only
// as the provider reports them, and a full snapshot (which may infer deletions,
// only inside its range) on the first sync, a 410 or a window the cursor no longer covers.

import { afterEach, describe, expect, it, rs } from "@rstest/core";

import { type FeedCursorEntry, readFeedCursor, SNAPSHOT_SLACK_DAYS, writeFeedCursor } from "./calendar-feed.ts";
import { googleCalendarFeed } from "./google-calendar.ts";
import { microsoftCalendarFeed } from "./microsoft-calendar.ts";

const DAY = 86_400_000;
const WINDOW = { timeMin: "2026-11-01T00:00:00.000Z", timeMax: "2027-03-31T00:00:00.000Z" };
const SNAPSHOT_MAX = new Date(Date.parse(WINDOW.timeMax) + SNAPSHOT_SLACK_DAYS * DAY).toISOString();
const TAG = "google:robin.hale@gmail.com:work";

type Route = (url: URL) => { status?: number; body: unknown } | null;

/** Stub fetch with routes; every request is recorded. */
function stubFetch(...routes: Route[]) {
  const seen: URL[] = [];
  rs.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    seen.push(url);
    for (const route of routes) {
      const answer = route(url);
      if (answer) {
        return new Response(JSON.stringify(answer.body), {
          status: answer.status ?? 200,
          headers: { "content-type": "application/json" },
        });
      }
    }
    throw new Error(`unrouted ${url.href}`);
  });
  return seen;
}

function gEvent(id: string, start: string, extra: Record<string, unknown> = {}) {
  return { id, status: "confirmed", start: { dateTime: start }, end: { dateTime: start }, ...extra };
}

afterEach(() => {
  rs.restoreAllMocks();
});

describe("the cursor", () => {
  it("round-trips per calendar and reads anything else as empty", () => {
    const entry: FeedCursorEntry = { token: "t1", timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX };
    expect(readFeedCursor(writeFeedCursor({ [TAG]: entry }))).toEqual({ [TAG]: entry });
    expect(readFeedCursor(null)).toEqual({});
    expect(readFeedCursor("not json")).toEqual({});
    expect(readFeedCursor(JSON.stringify({ v: 1, calendars: { x: { token: 3 } } }))).toEqual({});
    expect(writeFeedCursor({})).toBeNull();
  });
});

describe("Google", () => {
  const list = (url: URL) => url.pathname.endsWith("/calendars/work/events");

  it("a first sync takes the token with timeMin only, then lists the snapshot range and scopes deletions to it", async () => {
    const seen = stubFetch((url) => {
      if (!list(url)) return null;
      if (url.searchParams.get("singleEvents") === "false") {
        return {
          body: {
            items: [
              gEvent("standup", "2026-01-05T09:00:00Z", { recurrence: ["RRULE:FREQ=DAILY"] }),
              gEvent("meeting", "2026-12-02T09:00:00Z"),
              // A booking moved past the snapshot range: still there, so mirrored.
              gEvent("booking-moved-far", "2027-09-01T09:00:00Z"),
            ],
            nextSyncToken: "token-1",
          },
        };
      }
      return {
        body: {
          items: [
            gEvent("meeting", "2026-12-02T09:00:00Z"),
            { id: "gone_20261203", status: "cancelled", recurringEventId: "gone" },
          ],
        },
      };
    });
    const feed = await googleCalendarFeed({ accessToken: "a", calendarId: "work", tag: TAG, window: WINDOW, entry: null });

    const tokenCall = seen.find((u) => u.searchParams.get("singleEvents") === "false")!;
    expect(tokenCall.searchParams.get("timeMin")).toBe(WINDOW.timeMin);
    // timeMax would be baked into the token and hide events created past it.
    expect(tokenCall.searchParams.has("timeMax")).toBe(false);
    expect(tokenCall.searchParams.get("showDeleted")).toBe("true");
    // The token comes first: a change between the two reads is replayed next time.
    expect(seen.indexOf(tokenCall)).toBe(0);

    expect(feed.events.map((e) => e.id)).toEqual(["meeting", "booking-moved-far"]);
    expect(feed.events.every((e) => e.calendarId === TAG)).toBe(true);
    expect(feed.removed).toEqual([{ calendarId: TAG, id: "gone_20261203" }]);
    expect(feed.scopes).toEqual([{ calendarId: TAG, timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX }]);
    expect(feed.entry).toEqual({ token: "token-1", timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX });
  });

  it("a later sync reads only the change feed: cancellations removed, a changed series re-read in its range", async () => {
    const entry = { token: "token-1", timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX };
    const seen = stubFetch(
      (url) =>
        url.pathname.endsWith("/events/standup/instances")
          ? { body: { items: [gEvent("standup_20261203T090000Z", "2026-12-03T09:00:00Z", { recurringEventId: "standup" })] } }
          : null,
      (url) =>
        list(url) && url.searchParams.get("syncToken") === "token-1"
          ? {
              body: {
                items: [
                  { id: "cancelled-one", status: "cancelled" },
                  gEvent("moved-far", "2027-09-01T09:00:00Z"),
                  gEvent("standup", "2026-01-05T09:00:00Z", { recurrence: ["RRULE:FREQ=DAILY"] }),
                ],
                nextSyncToken: "token-2",
              },
            }
          : null,
    );
    const feed = await googleCalendarFeed({ accessToken: "a", calendarId: "work", tag: TAG, window: WINDOW, entry });

    const feedCall = seen.find((u) => u.searchParams.has("syncToken"))!;
    // Google refuses these with a sync token; deletions arrive as status=cancelled.
    for (const banned of ["timeMin", "timeMax", "orderBy"]) expect(feedCall.searchParams.has(banned)).toBe(false);
    expect(feedCall.searchParams.get("showDeleted")).toBe("true");
    const instances = seen.find((u) => u.pathname.endsWith("/instances"))!;
    expect(instances.searchParams.get("timeMin")).toBe(entry.timeMin);
    expect(instances.searchParams.get("timeMax")).toBe(entry.timeMax);

    expect(feed.events.map((e) => e.id).sort()).toEqual(["moved-far", "standup_20261203T090000Z"]);
    expect(feed.removed).toEqual([{ calendarId: TAG, id: "cancelled-one" }]);
    expect(feed.scopes).toEqual([{ calendarId: TAG, seriesId: "standup", timeMin: entry.timeMin, timeMax: entry.timeMax }]);
    expect(feed.entry).toEqual({ ...entry, token: "token-2" });
  });

  it("on 410 Gone drops the token and takes one full snapshot", async () => {
    const entry = { token: "stale", timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX };
    stubFetch((url) => {
      if (!list(url)) return null;
      if (url.searchParams.get("syncToken") === "stale") return { status: 410, body: { error: { code: 410 } } };
      if (url.searchParams.get("singleEvents") === "false") return { body: { items: [], nextSyncToken: "fresh" } };
      return { body: { items: [gEvent("meeting", "2026-12-02T09:00:00Z")] } };
    });
    const feed = await googleCalendarFeed({ accessToken: "a", calendarId: "work", tag: TAG, window: WINDOW, entry });
    expect(feed.entry?.token).toBe("fresh");
    expect(feed.scopes).toEqual([{ calendarId: TAG, timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX }]);
  });

  it("rebuilds when the sync window has moved past the token's range, after draining the old feed", async () => {
    const entry = { token: "old", timeMin: "2026-08-01T00:00:00.000Z", timeMax: "2027-01-01T00:00:00.000Z" };
    const seen = stubFetch((url) => {
      if (!list(url)) return null;
      if (url.searchParams.get("syncToken") === "old") {
        return { body: { items: [gEvent("moved-just-now", "2027-08-01T09:00:00Z")], nextSyncToken: "drained" } };
      }
      if (url.searchParams.get("singleEvents") === "false") return { body: { items: [], nextSyncToken: "new" } };
      return { body: { items: [] } };
    });
    const feed = await googleCalendarFeed({ accessToken: "a", calendarId: "work", tag: TAG, window: WINDOW, entry });
    expect(seen[0].searchParams.get("syncToken")).toBe("old");
    expect(feed.events.map((e) => e.id)).toEqual(["moved-just-now"]);
    expect(feed.entry).toEqual({ token: "new", timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX });
    expect(feed.scopes).toEqual([{ calendarId: TAG, timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX }]);
  });

  it("fails rather than answer a partial snapshot when Google fails mid-way", async () => {
    stubFetch((url) => {
      if (!list(url)) return null;
      if (url.searchParams.get("singleEvents") === "false") return { body: { items: [], nextSyncToken: "t" } };
      return { status: 500, body: {} };
    });
    await expect(
      googleCalendarFeed({ accessToken: "a", calendarId: "work", tag: TAG, window: WINDOW, entry: null }),
    ).rejects.toThrow();
  });
});

describe("Microsoft", () => {
  const MTAG = "outlook:robin@contoso.com:cal-1";
  const delta = (url: URL) => url.pathname.endsWith("/me/calendars/cal-1/calendarView/delta");
  const DELTA_LINK = "https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=d1";

  it("a first sync walks calendarView/delta over the snapshot range and keeps the deltaLink", async () => {
    const seen = stubFetch((url) =>
      delta(url)
        ? { body: { value: [{ id: "m1", subject: "Standup" }], "@odata.deltaLink": DELTA_LINK } }
        : null,
    );
    const feed = await microsoftCalendarFeed({ accessToken: "a", calendarId: "cal-1", tag: MTAG, window: WINDOW, entry: null });
    expect(seen[0].searchParams.get("startDateTime")).toBe(WINDOW.timeMin);
    expect(seen[0].searchParams.get("endDateTime")).toBe(SNAPSHOT_MAX);
    expect(feed.events).toEqual([{ id: "m1", subject: "Standup", calendarId: MTAG }]);
    expect(feed.scopes).toEqual([{ calendarId: MTAG, timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX }]);
    expect(feed.entry).toEqual({ token: DELTA_LINK, timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX });
  });

  it("an @removed event is removed only when Graph no longer has it; one moved out of the window is kept", async () => {
    const entry = { token: DELTA_LINK, timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX };
    stubFetch(
      (url) =>
        url.href === DELTA_LINK
          ? {
              body: {
                value: [
                  { id: "deleted", "@removed": { reason: "deleted" } },
                  { id: "moved-out", "@removed": { reason: "deleted" } },
                ],
                "@odata.deltaLink": `${DELTA_LINK}2`,
              },
            }
          : null,
      (url) => (url.pathname.endsWith("/me/calendars/cal-1/events/deleted") ? { status: 404, body: { error: { code: "ErrorItemNotFound" } } } : null),
      (url) =>
        url.pathname.endsWith("/me/calendars/cal-1/events/moved-out")
          ? { body: { id: "moved-out", subject: "Booked", start: { dateTime: "2027-09-01T09:00:00" } } }
          : null,
    );
    const feed = await microsoftCalendarFeed({ accessToken: "a", calendarId: "cal-1", tag: MTAG, window: WINDOW, entry });
    expect(feed.removed).toEqual([{ calendarId: MTAG, id: "deleted" }]);
    expect(feed.events.map((e) => e.id)).toEqual(["moved-out"]);
    expect(feed.events[0].calendarId).toBe(MTAG);
    expect(feed.scopes).toEqual([]);
    expect(feed.entry).toEqual({ ...entry, token: `${DELTA_LINK}2` });
  });

  it("on 410 (sync state gone) drops the deltaLink and takes one full snapshot", async () => {
    const entry = { token: DELTA_LINK, timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX };
    stubFetch(
      (url) => (url.href === DELTA_LINK ? { status: 410, body: { error: { code: "SyncStateNotFound" } } } : null),
      (url) => (delta(url) ? { body: { value: [], "@odata.deltaLink": `${DELTA_LINK}new` } } : null),
    );
    const feed = await microsoftCalendarFeed({ accessToken: "a", calendarId: "cal-1", tag: MTAG, window: WINDOW, entry });
    expect(feed.entry?.token).toBe(`${DELTA_LINK}new`);
    expect(feed.scopes).toHaveLength(1);
  });

  it("never follows a page link off Graph (the bearer token stays on Graph)", async () => {
    const entry = { token: "https://evil.example.com/delta", timeMin: WINDOW.timeMin, timeMax: SNAPSHOT_MAX };
    const seen = stubFetch((url) => (delta(url) ? { body: { value: [], "@odata.deltaLink": DELTA_LINK } } : null));
    await microsoftCalendarFeed({ accessToken: "a", calendarId: "cal-1", tag: MTAG, window: WINDOW, entry });
    expect(seen.every((u) => u.host === "graph.microsoft.com")).toBe(true);
  });
});
