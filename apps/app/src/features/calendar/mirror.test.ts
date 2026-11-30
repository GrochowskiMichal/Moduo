// NOTE: TZ pinned before any Date math so the all-day local-midnight
// normalization is deterministic across machines.
process.env.TZ = "Europe/Warsaw";

import { describe, expect, it } from "@rstest/core";

import {
  deletedExternalIds,
  mapGoogleEvent,
  mapOutlookEvent,
  mapProviderEvents,
  unloadedRemovals,
} from "./mirror";

describe("mirror — Google provider→row mapper (AC12)", () => {
  it("maps a timed Google event to the mirror input shape", () => {
    const row = mapGoogleEvent({
      id: "g-evt-1",
      status: "confirmed",
      summary: "Standup",
      description: "daily sync",
      start: { dateTime: "2026-07-02T09:00:00+02:00" },
      end: { dateTime: "2026-07-02T09:30:00+02:00" },
      calendarId: "google:me@x.com:primary",
    });
    expect(row).toEqual({
      externalEventId: "g-evt-1",
      title: "Standup",
      startsAt: "2026-07-02T07:00:00.000Z", // +02:00 → UTC
      endsAt: "2026-07-02T07:30:00.000Z",
      allDay: false,
      rrule: null,
      status: "confirmed",
      description: "daily sync",
      calendarId: "google:me@x.com:primary",
      conferenceUrl: null,
      isPrivate: false,
      attendees: [],
    });
  });

  it("normalizes an all-day Google event to LOCAL midnight (no UTC day-spill)", () => {
    const row = mapGoogleEvent({
      id: "g-allday",
      summary: "Holiday",
      start: { date: "2026-07-02" },
      end: { date: "2026-07-03" },
    });
    expect(row?.allDay).toBe(true);
    // Warsaw is +02:00 in July → local midnight is 22:00 UTC the prior day.
    expect(row?.startsAt).toBe("2026-07-01T22:00:00.000Z");
    expect(row?.endsAt).toBe("2026-07-02T22:00:00.000Z");
  });

  it("extracts the RRULE line from Google's recurrence array", () => {
    const row = mapGoogleEvent({
      id: "g-rec",
      summary: "Weekly review",
      start: { dateTime: "2026-07-02T15:00:00Z" },
      end: { dateTime: "2026-07-02T16:00:00Z" },
      recurrence: ["EXDATE;...:20260709", "RRULE:FREQ=WEEKLY;BYDAY=TH"],
    });
    expect(row?.rrule).toBe("FREQ=WEEKLY;BYDAY=TH");
  });

  it("marks a cancelled Google event so the grid hides it", () => {
    const row = mapGoogleEvent({
      id: "g-cancelled",
      status: "cancelled",
      start: { dateTime: "2026-07-02T09:00:00Z" },
      end: { dateTime: "2026-07-02T09:30:00Z" },
    });
    expect(row?.status).toBe("cancelled");
  });

  it("drops an event with no id or no resolvable times", () => {
    expect(mapGoogleEvent({ summary: "no id" })).toBeNull();
    expect(mapGoogleEvent({ id: "x", start: {}, end: {} })).toBeNull();
  });

  it("is idempotent — same input maps to the same output (re-sync updates, never dupes)", () => {
    const raw = {
      id: "g-1",
      summary: "S",
      start: { dateTime: "2026-07-02T09:00:00Z" },
      end: { dateTime: "2026-07-02T09:30:00Z" },
    };
    expect(mapGoogleEvent(raw)).toEqual(mapGoogleEvent(raw));
  });
});

describe("mirror — Microsoft-Graph provider→row mapper (AC12)", () => {
  it("maps a timed Graph event (subject/times/bodyPreview)", () => {
    const row = mapOutlookEvent({
      id: "o-1",
      subject: "1:1",
      bodyPreview: "sync",
      isAllDay: false,
      isCancelled: false,
      start: { dateTime: "2026-07-02T11:00:00.0000000", timeZone: "UTC" },
      end: { dateTime: "2026-07-02T11:30:00.0000000", timeZone: "UTC" },
    });
    expect(row).toMatchObject({
      externalEventId: "o-1",
      title: "1:1",
      allDay: false,
      status: "confirmed",
      description: "sync",
    });
    expect(row?.startsAt).toBe("2026-07-02T11:00:00.000Z");
  });

  it("converts a weekly Graph recurrence pattern to RRULE", () => {
    const row = mapOutlookEvent({
      id: "o-rec",
      subject: "Weekly",
      start: { dateTime: "2026-07-02T09:00:00.0000000" },
      end: { dateTime: "2026-07-02T09:30:00.0000000" },
      recurrence: {
        pattern: { type: "weekly", interval: 2, daysOfWeek: ["tuesday", "thursday"] },
      },
    });
    expect(row?.rrule).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH");
  });

  it("drops a naive Graph event tagged with a non-UTC zone (no silent shift)", () => {
    // Windows zone names can't be resolved here; a wrong-slot chip is worse than
    // a missing one (the desktop sync requests UTC, so this shouldn't occur).
    expect(
      mapOutlookEvent({
        id: "o-tz",
        subject: "PST meeting",
        start: { dateTime: "2026-07-02T09:00:00.0000000", timeZone: "Pacific Standard Time" },
        end: { dateTime: "2026-07-02T10:00:00.0000000", timeZone: "Pacific Standard Time" },
      }),
    ).toBeNull();
  });

  it("honors an explicit offset even without a UTC zone tag", () => {
    const row = mapOutlookEvent({
      id: "o-off",
      subject: "offset",
      start: { dateTime: "2026-07-02T09:00:00-07:00" },
      end: { dateTime: "2026-07-02T10:00:00-07:00" },
    });
    expect(row?.startsAt).toBe("2026-07-02T16:00:00.000Z");
  });

  it("marks a cancelled Graph event", () => {
    const row = mapOutlookEvent({
      id: "o-x",
      subject: "gone",
      isCancelled: true,
      start: { dateTime: "2026-07-02T09:00:00.0000000" },
      end: { dateTime: "2026-07-02T09:30:00.0000000" },
    });
    expect(row?.status).toBe("cancelled");
  });
});

describe("mirror — batch + deletion diff", () => {
  it("maps a batch and drops unmappable rows", () => {
    const rows = mapProviderEvents("google", [
      {
        id: "a",
        start: { dateTime: "2026-07-02T09:00:00Z" },
        end: { dateTime: "2026-07-02T10:00:00Z" },
      },
      { summary: "no id" },
    ]);
    expect(rows.map((r) => r.externalEventId)).toEqual(["a"]);
  });

  it("diffs vanished external ids for tombstoning, only inside a snapshot scope", () => {
    const at = (
      externalEventId: string,
      day: string,
      extra: { externalSeriesId?: string } = {},
    ) => ({
      externalEventId,
      calendarId: "cal",
      startsAt: `${day}T09:00:00.000Z`,
      endsAt: `${day}T10:00:00.000Z`,
      ...extra,
    });
    const present = mapProviderEvents("google", [
      {
        id: "a",
        start: { dateTime: "2026-07-02T09:00:00Z" },
        end: { dateTime: "2026-07-02T10:00:00Z" },
      },
    ]);
    const scope = {
      calendarId: "cal",
      timeMin: "2026-07-01T00:00:00Z",
      timeMax: "2026-08-01T00:00:00Z",
    };
    const keep = { ids: new Set(["unreadable"]), series: new Set(["ics-series"]) };
    expect(
      deletedExternalIds({
        mirrored: [
          at("a", "2026-07-02"),
          at("b", "2026-07-03"),
          at("after", "2026-09-01"),
          at("unreadable", "2026-07-04"),
          at("ics-series::2026-07-05T09:00:00", "2026-07-05"),
          at("standup_1", "2026-12-01", { externalSeriesId: "standup" }),
        ],
        present,
        removed: [
          { calendarId: "cal", id: "standup" },
          // The same id on another calendar of the login: not this copy.
          { calendarId: "other-cal", id: "a" },
          { calendarId: "other-cal", id: "after" },
        ],
        scopes: [scope],
        keep,
      }).sort(),
    ).toEqual(["b", "standup_1"]);
  });

  it("hands removals the loaded list doesn't hold to the op, with their calendar", () => {
    const loaded = {
      externalEventId: "standup_1",
      externalSeriesId: "standup",
      calendarId: "cal",
      startsAt: "2026-07-02T09:00:00.000Z",
      endsAt: "2026-07-02T10:00:00.000Z",
    };
    const removed = [
      { calendarId: "cal", id: "far-future" },
      { calendarId: "other-cal", id: "far-future" },
      { calendarId: "cal", id: "standup" },
    ];
    expect(unloadedRemovals({ mirrored: [loaded], present: [], removed })).toEqual([
      { calendarId: "cal", id: "far-future" },
      { calendarId: "other-cal", id: "far-future" },
    ]);
    expect(
      deletedExternalIds({
        mirrored: [],
        present: [],
        removed,
        scopes: [],
        keep: { ids: new Set(), series: new Set() },
      }),
    ).toEqual([]);
  });
});

describe("mirror — meeting link beside the place (CALR-6)", () => {
  const timed = {
    start: { dateTime: "2026-11-05T10:00:00Z" },
    end: { dateTime: "2026-11-05T11:00:00Z" },
  };

  it("Google: the conference link goes to conferenceUrl, the location stays the place", () => {
    const row = mapGoogleEvent({
      id: "g-1",
      summary: "Board",
      ...timed,
      location: "Hale & Co, 12 Rua Augusta",
      hangoutLink: "https://meet.google.com/abc-defg-hij",
    });
    expect(row?.location).toBe("Hale & Co, 12 Rua Augusta");
    expect(row?.conferenceUrl).toBe("https://meet.google.com/abc-defg-hij");
  });

  it("Google: conferenceData's video entry point is the link", () => {
    const row = mapGoogleEvent({
      id: "g-2",
      summary: "Zoom",
      ...timed,
      conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://zoom.us/j/1" }] },
    });
    expect(row?.conferenceUrl).toBe("https://zoom.us/j/1");
    expect(row && "location" in row).toBe(false);
  });

  it("Google: no conference sends conferenceUrl null, so a link removed in Google goes", () => {
    const row = mapGoogleEvent({ id: "g-3", summary: "Lunch", ...timed, location: "Café" });
    expect(row?.location).toBe("Café");
    expect(row?.conferenceUrl).toBeNull();
  });

  it("Graph: the online meeting is the link and displayName the place", () => {
    const row = mapOutlookEvent({
      id: "o-1",
      subject: "Sync",
      start: { dateTime: "2026-11-05T10:00:00.0000000", timeZone: "UTC" },
      end: { dateTime: "2026-11-05T11:00:00.0000000", timeZone: "UTC" },
      location: { displayName: "Room 4" },
      onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/abc" },
    });
    expect(row?.location).toBe("Room 4");
    expect(row?.conferenceUrl).toBe("https://teams.microsoft.com/l/meetup-join/abc");
  });
});
