// HW-52 — Month's shaper (W04, specs/home-widgets.md): the weeks, your own
// events by day, the layouts the studio draws at 2×2 in each window, and the
// `?day=` deep link its title and ⌘-click use.
process.env.TZ = "Europe/Warsaw";

import { describe, expect, it } from "@rstest/core";

import type { CalendarAccountModel, CalendarEventModel } from "./events";
import {
  busyDots,
  canStepMonth,
  dayList,
  dayTitles,
  monthAnchorKey,
  monthEvents,
  monthLabel,
  monthWeeks,
  shiftMonth,
  weekdayHeads,
  weeksSpan,
} from "./month";
import { validateCalendarSearch } from "./search";

const ME = "u-me";
const DEC = { year: 2026, month: 11 };
const TODAY = "2026-12-14";
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);

function event(over: Partial<CalendarEventModel>): CalendarEventModel {
  return {
    id: "e1",
    workspaceId: "w",
    ownerId: ME,
    sourceAccountId: null,
    externalEventId: null,
    calendarId: "c",
    title: "Standup",
    description: "",
    startsAt: at(14, 9, 30).toISOString(),
    endsAt: at(14, 9, 45).toISOString(),
    allDay: false,
    rrule: null,
    status: "confirmed",
    color: null,
    createdAt: "",
    updatedAt: "",
    deletedAt: null,
    ...over,
  };
}

function account(provider: string, over: Partial<CalendarAccountModel> = {}): CalendarAccountModel {
  return {
    id: `acc-${provider}`,
    workspaceId: "w",
    ownerId: ME,
    provider,
    externalId: "x",
    displayLabel: provider,
    isDefaultTarget: false,
    color: null,
    lastSyncAt: null,
    status: "active",
    syncToken: null,
    deletedAt: null,
    ...over,
  };
}

function december(
  events: CalendarEventModel[],
  extra: Partial<Parameters<typeof monthEvents>[0]> = {},
) {
  const weeks = monthWeeks(DEC, TODAY);
  const span = weeksSpan(weeks);
  return monthEvents({ events, accounts: [], self: ME, ...extra }, span.from, span.to);
}

describe("month weeks", () => {
  it("December 2026: five weeks, Monday first, the neighbours' days around it", () => {
    const weeks = monthWeeks(DEC, TODAY);
    expect(weeks).toHaveLength(5);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0][0]).toMatchObject({ key: "2026-11-30", date: 30, inMonth: false });
    expect(weeks[0][1]).toMatchObject({ key: "2026-12-01", date: 1, inMonth: true, past: true });
    expect(weeks[4][6]).toMatchObject({ key: "2027-01-03", inMonth: false });
    const today = weeks.flat().filter((d) => d.today);
    expect(today.map((d) => d.key)).toEqual([TODAY]);
    expect(weeks.flat().find((d) => d.key === "2026-12-15")?.past).toBe(false);
  });

  it("four to six weeks, as drawn: February 2027 has four, May 2027 six", () => {
    expect(monthWeeks({ year: 2027, month: 1 }, TODAY)).toHaveLength(4);
    expect(monthWeeks({ year: 2027, month: 4 }, TODAY)).toHaveLength(6);
  });

  it("names the month and the weekday heads, short from 60 px a column", () => {
    expect(monthLabel(DEC, "en-GB")).toBe("December 2026");
    expect(weekdayHeads(true, "en-GB")).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(weekdayHeads(false, "en-GB")).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
  });

  it("steps a month at a time, a month inside the calendar's first read (11 back, 23 on)", () => {
    expect(shiftMonth(DEC, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth(DEC, -12)).toEqual({ year: 2025, month: 11 });
    expect(canStepMonth(DEC, DEC, -1)).toBe(true);
    expect(canStepMonth(shiftMonth(DEC, -11), DEC, -1)).toBe(false);
    expect(canStepMonth(shiftMonth(DEC, -10), DEC, -1)).toBe(true);
    expect(canStepMonth(shiftMonth(DEC, 23), DEC, 1)).toBe(false);
    expect(canStepMonth(shiftMonth(DEC, 22), DEC, 1)).toBe(true);
  });

  it("the title opens Calendar on today in this month, else on the month's first day", () => {
    expect(monthAnchorKey(DEC, TODAY)).toBe(TODAY);
    expect(monthAnchorKey({ year: 2027, month: 0 }, TODAY)).toBe("2027-01-01");
  });
});

describe("your events by day", () => {
  it("counts your events per day: all-day first, a repeat on every day it falls", () => {
    const { byDay } = december([
      event({ id: "standup", rrule: "FREQ=DAILY;COUNT=3" }),
      event({
        id: "review",
        title: "Design review",
        startsAt: at(14, 14).toISOString(),
        endsAt: at(14, 15).toISOString(),
      }),
      event({
        id: "away",
        title: "Ana away",
        allDay: true,
        startsAt: at(14, 0).toISOString(),
        endsAt: at(15, 0).toISOString(),
      }),
    ]);
    expect(byDay.get("2026-12-14")?.map((e) => e.eventId)).toEqual(["away", "standup", "review"]);
    expect(byDay.get("2026-12-15")?.map((e) => e.eventId)).toEqual(["standup"]);
    expect(byDay.get("2026-12-16")?.map((e) => e.eventId)).toEqual(["standup"]);
    expect(byDay.get("2026-12-17")).toBeUndefined();
    expect(byDay.get("2026-12-14")?.[0]).toMatchObject({ allDay: true, title: "Ana away" });
  });

  it("leaves out teammates' calendars, offered holds, cancelled and deleted events", () => {
    const { byDay } = december(
      [
        event({ id: "mine" }),
        event({ id: "anas", calendarRef: "ana-cal", ownerId: "ana" }),
        event({ id: "held", kind: "hold" }),
        event({ id: "off", status: "cancelled" }),
        event({ id: "gone", deletedAt: "2026-12-01T00:00:00Z" }),
      ],
      { shared: [{ calendarId: "ana-cal" }] },
    );
    expect(byDay.get("2026-12-14")?.map((e) => e.eventId)).toEqual(["mine"]);
  });

  it("is connected once you have a calendar of your own, not Moduo's", () => {
    expect(december([]).connected).toBe(false);
    expect(december([], { accounts: [account("moduo")] }).connected).toBe(false);
    expect(december([], { accounts: [account("google")] }).connected).toBe(true);
    expect(
      december([], { accounts: [account("google", { deletedAt: "2026-12-01T00:00:00Z" })] })
        .connected,
    ).toBe(false);
  });

  it("a day's list: its all-day events, then Today's rows for the timed ones", () => {
    const list = dayList(
      {
        events: [
          event({
            id: "standup",
            startsAt: at(16, 9, 30).toISOString(),
            endsAt: at(16, 9, 45).toISOString(),
          }),
          event({
            id: "away",
            title: "Ana away",
            allDay: true,
            startsAt: at(16, 0).toISOString(),
            endsAt: at(17, 0).toISOString(),
          }),
          event({ id: "other" }),
        ],
        accounts: [],
        self: ME,
      },
      "2026-12-16",
    );
    expect(list.allDay.map((e) => e.eventId)).toEqual(["away"]);
    expect(list.items.map((i) => i.entityId)).toEqual(["standup"]);
    expect(dayList({ events: [], accounts: [], self: ME }, "not a day")).toEqual({
      allDay: [],
      items: [],
    });
  });
});

describe("marks and layouts", () => {
  it("up to three dots a day (H82 a)", () => {
    expect([0, 1, 2, 3, 6].map(busyDots)).toEqual([0, 1, 2, 3, 3]);
  });

  it("titles in a day: all when they fit, else one line fewer and N more, never 1 more", () => {
    // 109 px: four lines under the number.
    expect(dayTitles(3, 109)).toEqual({ shown: 3, more: 0 });
    expect(dayTitles(4, 109)).toEqual({ shown: 4, more: 0 });
    expect(dayTitles(5, 109)).toEqual({ shown: 3, more: 2 });
    for (let n = 0; n < 12; n++) {
      for (const h of [64, 80, 109, 140]) expect(dayTitles(n, h).more).not.toBe(1);
    }
  });
});

describe("the ?day= deep link", () => {
  it("keeps a day key, drops anything else, beside ?event=", () => {
    expect(validateCalendarSearch({ day: "2026-12-16" })).toEqual({ day: "2026-12-16" });
    expect(validateCalendarSearch({ day: "tomorrow" })).toEqual({});
    expect(validateCalendarSearch({ day: "2026-13-45" })).toEqual({});
    expect(validateCalendarSearch({ event: "e1", day: "2026-12-16" })).toEqual({
      event: "e1",
      day: "2026-12-16",
    });
    expect(validateCalendarSearch({ event: "e1" })).toEqual({ event: "e1" });
  });
});
