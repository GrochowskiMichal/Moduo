import { describe, expect, it } from "@rstest/core";

import type { CalendarEventModel } from "../calendar/events";
import { liveMeeting, MEETING_LEAD_MS } from "./live-meeting";
import { meetingCapsule, meetingCard } from "./live-words";

const ME = "u-me";

/** A local wall-clock instant on 1 December 2026 (the fixtures are local, like rrule's). */
function at(h: number, m: number, s = 0): number {
  return new Date(2026, 11, 1, h, m, s).getTime();
}
const iso = (ms: number) => new Date(ms).toISOString();

let seq = 0;
function ev(over: Partial<CalendarEventModel> & { from: number; to: number }): CalendarEventModel {
  const { from, to, ...rest } = over;
  seq += 1;
  return {
    id: `e${seq}`,
    workspaceId: "ws-1",
    ownerId: ME,
    sourceAccountId: null,
    externalEventId: null,
    calendarId: "cal-1",
    title: "Standup",
    description: "",
    startsAt: iso(from),
    endsAt: iso(to),
    allDay: false,
    rrule: null,
    status: "confirmed",
    color: null,
    createdAt: iso(at(8, 0)),
    updatedAt: iso(at(8, 0)),
    deletedAt: null,
    kind: "event",
    attendees: [
      { email: "me@example.com", name: "Me", status: "accepted", self: true },
      { email: "anna@example.com", name: "Anna", status: "accepted" },
    ],
    ...rest,
  };
}

const title = (events: CalendarEventModel[], now: number) =>
  liveMeeting(events, ME, now)?.event.title ?? null;

describe("liveMeeting (AC3, DI8, audit A3)", () => {
  it("picks the meeting that counts", () => {
    const now = at(9, 52);
    const standup = ev({ from: at(10, 0), to: at(10, 30) });

    // A meeting of mine starting in 8 minutes.
    expect(liveMeeting([standup], ME, now)).toMatchObject({
      event: { id: standup.id },
      startMs: at(10, 0),
      endMs: at(10, 30),
      phase: "soon",
    });

    // An invitation (mirrored from Google, so it carries me as its owner) counts,
    // whatever I answered so far.
    const invite = ev({
      from: at(10, 0),
      to: at(10, 30),
      title: "Invite",
      sourceAccountId: "acc-1",
      externalEventId: "g-1",
      attendees: [
        { email: "lead@example.com", name: "Lead", status: "accepted" },
        { email: "me@example.com", name: "Me", status: "needsAction", self: true },
      ],
    });
    expect(title([invite], now)).toBe("Invite");

    // In progress counts.
    expect(liveMeeting([ev({ from: at(9, 30), to: at(10, 15) })], ME, now)?.phase).toBe("on");

    // Never a capsule: declined by me, cancelled, all-day, focus time, a hold,
    // deleted, someone else's, solo without a link.
    const never: CalendarEventModel[] = [
      ev({
        from: at(10, 0),
        to: at(10, 30),
        attendees: [
          { email: "me@example.com", name: "Me", status: "declined", self: true },
          { email: "anna@example.com", name: "Anna", status: "accepted" },
        ],
      }),
      ev({ from: at(10, 0), to: at(10, 30), status: "cancelled" }),
      ev({ from: at(0, 0), to: at(24, 0), allDay: true }),
      ev({ from: at(9, 30), to: at(10, 30), kind: "focus", attendees: [] }),
      ev({ from: at(10, 0), to: at(10, 30), kind: "hold" }),
      ev({ from: at(10, 0), to: at(10, 30), deletedAt: iso(at(9, 0)) }),
      ev({ from: at(10, 0), to: at(10, 30), ownerId: "someone-else" }),
      ev({ from: at(10, 0), to: at(10, 30), title: "Solo", attendees: [] }),
      ev({
        from: at(10, 0),
        to: at(10, 30),
        title: "Solo",
        attendees: [{ email: "me@example.com", name: "Me", status: "accepted", self: true }],
      }),
    ];
    for (const e of never) expect(title([e], now)).toBeNull();

    // Solo with a meeting link counts: a stored link, or one in the place or the notes.
    expect(
      title(
        [
          ev({
            from: at(10, 0),
            to: at(10, 30),
            attendees: [],
            conferenceUrl: "https://meet.google.com/abc-defg-hij",
          }),
        ],
        now,
      ),
    ).toBe("Standup");
    expect(
      title(
        [
          ev({
            from: at(10, 0),
            to: at(10, 30),
            attendees: [],
            description: "Join https://zoom.us/j/123",
          }),
        ],
        now,
      ),
    ).toBe("Standup");

    // Further ahead than 10 minutes: not yet; exactly 10: yes.
    expect(title([ev({ from: at(10, 3), to: at(10, 30) })], now)).toBeNull();
    expect(title([ev({ from: at(10, 2), to: at(10, 30) })], now)).toBe("Standup");
    expect(MEETING_LEAD_MS).toBe(10 * 60_000);

    // Over: gone.
    expect(title([ev({ from: at(9, 0), to: at(9, 52) })], now)).toBeNull();

    // Without me, nothing.
    expect(liveMeeting([standup], null, now)).toBeNull();
  });

  it("back to back: the one in progress until it ends, then the next", () => {
    const first = ev({ from: at(9, 30), to: at(10, 0), title: "First" });
    const second = ev({ from: at(10, 0), to: at(10, 30), title: "Second" });
    expect(title([second, first], at(9, 52))).toBe("First");
    expect(title([second, first], at(9, 59, 59))).toBe("First");
    expect(liveMeeting([second, first], ME, at(10, 0))).toMatchObject({
      event: { title: "Second" },
      phase: "on",
    });
  });

  it("overlapping: the one that started last; the other shows when it's the one left", () => {
    const long = ev({ from: at(9, 0), to: at(10, 30), title: "Long" });
    const short = ev({ from: at(9, 45), to: at(10, 15), title: "Short" });
    expect(title([long, short], at(9, 52))).toBe("Short");
    expect(title([short, long], at(9, 52))).toBe("Short");
    expect(title([long, short], at(10, 20))).toBe("Long");
    // In progress wins over one about to start.
    const soon = ev({ from: at(10, 0), to: at(10, 30), title: "Soon" });
    expect(title([soon, long], at(9, 55))).toBe("Long");
  });

  it("expands repeats per occurrence and honours skipped ones", () => {
    const daily = ev({
      from: at(10, 0) - 7 * 86_400_000,
      to: at(10, 30) - 7 * 86_400_000,
      title: "Daily",
      rrule: "FREQ=DAILY",
    });
    expect(liveMeeting([daily], ME, at(9, 52))).toMatchObject({
      event: { id: daily.id },
      startMs: at(10, 0),
      endMs: at(10, 30),
      phase: "soon",
    });
    // Today's occurrence skipped (deleted, or replaced by an override).
    expect(title([{ ...daily, exdates: [iso(at(10, 0))] }], at(9, 52))).toBeNull();
    // An override of a deleted series goes with it.
    const deletedSeries = { ...daily, deletedAt: iso(at(8, 0)) };
    const override = ev({
      from: at(10, 5),
      to: at(10, 35),
      title: "Daily (moved)",
      seriesId: daily.id,
      originalStart: iso(at(10, 0)),
    });
    expect(title([deletedSeries, override], at(9, 56))).toBeNull();
    expect(title([{ ...daily, exdates: [iso(at(10, 0))] }, override], at(9, 56))).toBe(
      "Daily (moved)",
    );
  });

  it("breaks a tie the same way every time", () => {
    // The same meeting through two logins: the copy with the link, then the lower id.
    const a = ev({ from: at(10, 0), to: at(10, 30), id: "b-copy" });
    const b = ev({
      from: at(10, 0),
      to: at(10, 30),
      id: "a-copy",
    });
    const linked = ev({
      from: at(10, 0),
      to: at(10, 30),
      id: "z-copy",
      conferenceUrl: "https://meet.google.com/abc-defg-hij",
    });
    expect(liveMeeting([a, b], ME, at(9, 52))?.event.id).toBe("a-copy");
    expect(liveMeeting([b, a], ME, at(9, 52))?.event.id).toBe("a-copy");
    expect(liveMeeting([a, linked, b], ME, at(9, 52))?.event.id).toBe("z-copy");
    expect(liveMeeting([a, linked, b], ME, at(9, 52))?.joinUrl).toBe(
      "https://meet.google.com/abc-defg-hij",
    );
  });
});

describe("the Meeting capsule's words (AC2, AC3)", () => {
  const meeting = { title: "Standup", startMs: at(10, 0), endMs: at(10, 30) };
  const clock = (ms: number) => {
    const d = new Date(ms);
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  it("words before and during", () => {
    // Before: from 10 minutes ahead, a calendar, "in 8 min".
    expect(meetingCapsule({ ...meeting, nowMs: at(9, 49, 59) })).toBeNull();
    expect(meetingCapsule({ ...meeting, nowMs: at(9, 50) })?.trail).toBe("in 10 min");
    expect(meetingCapsule({ ...meeting, nowMs: at(9, 52) })).toMatchObject({
      kind: "meeting",
      icon: "calendar",
      label: "Standup",
      trail: "in 8 min",
      compact: "8m",
      spoken: "Standup, in 8 min",
    });
    // Never "in 0 min".
    expect(meetingCapsule({ ...meeting, nowMs: at(9, 59, 30) })?.trail).toBe("in 1 min");

    // During: people, "12 min left".
    expect(meetingCapsule({ ...meeting, nowMs: at(10, 0) })).toMatchObject({
      icon: "people",
      trail: "30 min left",
    });
    expect(meetingCapsule({ ...meeting, nowMs: at(10, 18) })).toMatchObject({
      kind: "meeting",
      icon: "people",
      label: "Standup",
      trail: "12 min left",
      compact: "12m",
      spoken: "Standup, 12 min left",
    });
    expect(meetingCapsule({ ...meeting, nowMs: at(10, 29, 30) })?.trail).toBe("1 min left");

    // Gone at the end.
    expect(meetingCapsule({ ...meeting, nowMs: at(10, 30) })).toBeNull();

    // An untitled one still reads.
    expect(meetingCapsule({ ...meeting, title: "  ", nowMs: at(9, 52) })?.label).toBe("A meeting");

    // The card: the title, then when.
    expect(meetingCard({ ...meeting, nowMs: at(9, 52) }, clock)).toEqual({
      title: "Standup",
      meta: "10:00 to 10:30, in 8 min",
      progress: null,
    });
    expect(meetingCard({ ...meeting, nowMs: at(10, 18) }, clock)).toEqual({
      title: "Standup",
      meta: "ends 10:30",
      progress: null,
    });
  });
});
