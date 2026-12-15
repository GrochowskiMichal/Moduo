// HW-42 — Countdown's pure half: what it counts to, the days left in the
// person's calendar, Passed and Since (H77 a), the item picker's choices, and
// the face layouts (studio-group4.js `countW`).

import { describe, expect, it } from "@rstest/core";

import type { CalendarEventModel } from "@/features/calendar/events";
import type { Task } from "@/features/tasks/model";

import {
  countdownChoices,
  type CountdownConfig,
  countdownCount,
  countdownTarget,
  dayPatch,
  daysBetween,
  daysGrid,
  daysToLabel,
  FALLBACK_SPAN_DAYS,
  itemPatch,
  MIN_DOT_PITCH,
  passedLabel,
  readCountdownConfig,
  ringLayout,
  sinceLabel,
} from "./countdown";
import { countdownNeedsItems } from "./countdown-needs";
import type { DashboardLayout, WidgetInstance } from "./engine/types";

const ZONE = "Europe/Warsaw";
/** The studio's sample day: Monday 14 December, 10:40 in Warsaw. */
const TODAY = "2026-12-14";
const NOW = Date.parse("2026-12-14T09:40:00Z");

function event(over: Partial<CalendarEventModel> & { id: string }): CalendarEventModel {
  return {
    workspaceId: "ws",
    ownerId: "me",
    sourceAccountId: null,
    externalEventId: null,
    calendarId: "c",
    title: "Northwind launch",
    description: "",
    startsAt: "2026-12-18T09:00:00Z",
    endsAt: "2026-12-18T10:00:00Z",
    allDay: false,
    rrule: null,
    status: "confirmed",
    color: null,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    deletedAt: null,
    kind: "event",
    ...over,
  };
}

function task(over: Partial<Task> & { id: string }): Task {
  return {
    title: "Send the proposal",
    status: "todo",
    statusCategory: "todo",
    dueDate: null,
    dueOn: "2026-12-20",
    deletedAt: null,
    ...over,
  } as Task;
}

/** Local midnight of a December 2026 day: all-day events start there. */
const localIso = (day: number) => new Date(2026, 11, day).toISOString();

const dateCfg = (over: Partial<CountdownConfig> = {}): CountdownConfig => ({
  mode: "date",
  title: "Lisbon trip",
  on: "2026-12-27",
  item: null,
  setOn: "2026-11-27",
  ...over,
});

const none = { items: [], answered: false };

describe("countdown config", () => {
  it("an empty config is an unset date countdown", () => {
    const cfg = readCountdownConfig({}, ZONE);
    expect(cfg).toEqual({ mode: "date", title: "", on: null, item: null, setOn: null });
    expect(countdownTarget(cfg, { events: none, tasks: none, zone: ZONE, today: TODAY })).toEqual({
      state: "unset",
    });
  });

  it("a tile saved before HW-42 counts to the day its instant falls on, in the person's zone", () => {
    // 23:30 UTC on the 26th is already the 27th in Warsaw.
    const cfg = readCountdownConfig(
      { countdownTitle: " Lisbon trip ", countdownTargetIso: "2026-12-26T23:30:00.000Z" },
      ZONE,
    );
    expect(cfg).toMatchObject({ mode: "date", title: "Lisbon trip", on: "2026-12-27" });
  });

  it("reads the date, the item and the day it was set; junk is dropped", () => {
    expect(
      readCountdownConfig(
        {
          countdownMode: "item",
          countdownItem: { kind: "event", id: "e1", title: "Northwind launch", on: "2026-12-18" },
          countdownSetOn: "2026-12-01",
        },
        ZONE,
      ),
    ).toMatchObject({
      mode: "item",
      item: { kind: "event", id: "e1", title: "Northwind launch", on: "2026-12-18" },
      setOn: "2026-12-01",
    });
    expect(
      readCountdownConfig(
        { countdownOn: "27/12", countdownItem: { kind: "note", id: "n" }, countdownSetOn: 5 },
        ZONE,
      ),
    ).toEqual({ mode: "date", title: "", on: null, item: null, setOn: null });
  });

  it("writes a date or an item with the day it was set", () => {
    expect(dayPatch("2026-12-27", TODAY)).toEqual({
      countdownMode: "date",
      countdownOn: "2026-12-27",
      countdownSetOn: TODAY,
    });
    const item = { kind: "task" as const, id: "t1", title: "Send", on: "2026-12-20" };
    expect(itemPatch(item, TODAY)).toEqual({
      countdownMode: "item",
      countdownItem: item,
      countdownSetOn: TODAY,
    });
  });

  it("only a countdown to an item (or picking one) reads Calendar and the task store", () => {
    const layout = (widgets: Partial<WidgetInstance>[]): DashboardLayout =>
      ({
        version: 2,
        pages: [
          {
            id: "p",
            widgets: widgets.map((w, i) => ({
              id: `w${i}`,
              type: "countdown",
              size: "1x1",
              x: i,
              y: 0,
              config: {},
              ...w,
            })),
          },
        ],
      }) as unknown as DashboardLayout;
    expect(countdownNeedsItems(layout([{ config: { countdownOn: "2026-12-27" } }]))).toBe(false);
    // Switched back to a date: the item it had is kept, but nothing is read for it.
    expect(
      countdownNeedsItems(
        layout([{ config: { countdownMode: "date", countdownItem: { kind: "task", id: "t" } } }]),
      ),
    ).toBe(false);
    expect(countdownNeedsItems(layout([{ config: { countdownMode: "item" } }]))).toBe(true);
    expect(
      countdownNeedsItems(layout([{ config: { countdownItem: { kind: "task", id: "t" } } }])),
    ).toBe(true);
    expect(
      countdownNeedsItems(layout([{ type: "clock", config: { countdownMode: "item" } }])),
    ).toBe(false);
  });
});

describe("what it counts to", () => {
  const itemCfg = (kind: "event" | "task", id: string): CountdownConfig =>
    dateCfg({ mode: "item", item: { kind, id, title: "Picked", on: "2026-12-18" } });

  it("a date counts to its day, named by its title", () => {
    expect(
      countdownTarget(dateCfg(), { events: none, tasks: none, zone: ZONE, today: TODAY }),
    ).toEqual({
      state: "set",
      what: "Lisbon trip",
      on: "2026-12-27",
      kind: null,
    });
  });

  it("an event counts to its live day and title: a moved event moves the count", () => {
    const events = {
      items: [event({ id: "e1", title: "Launch", startsAt: "2026-12-21T23:30:00Z" })],
      answered: true,
    };
    expect(
      countdownTarget(itemCfg("event", "e1"), { events, tasks: none, zone: ZONE, today: TODAY }),
    ).toEqual({
      state: "set",
      what: "Launch",
      on: "2026-12-22",
      kind: "event",
    });
  });

  it("a repeating event keeps the occurrence it was picked for", () => {
    const events = {
      items: [event({ id: "e1", rrule: "FREQ=WEEKLY", startsAt: "2026-11-06T09:00:00Z" })],
      answered: true,
    };
    expect(
      countdownTarget(itemCfg("event", "e1"), { events, tasks: none, zone: ZONE, today: TODAY }),
    ).toMatchObject({
      on: "2026-12-18",
    });
  });

  it("a task counts to its due day", () => {
    const tasks = {
      items: [task({ id: "t1", title: "Proposal", dueOn: "2026-12-23" })],
      answered: true,
    };
    expect(
      countdownTarget(itemCfg("task", "t1"), { events: none, tasks, zone: ZONE, today: TODAY }),
    ).toEqual({
      state: "set",
      what: "Proposal",
      on: "2026-12-23",
      kind: "task",
    });
  });

  it("while its source has no answer, it counts to the day it had when picked", () => {
    expect(
      countdownTarget(itemCfg("event", "e1"), {
        events: none,
        tasks: none,
        zone: ZONE,
        today: TODAY,
      }),
    ).toEqual({
      state: "set",
      what: "Picked",
      on: "2026-12-18",
      kind: "event",
    });
  });

  it("once its source answers without it, it's gone", () => {
    const answered = { items: [], answered: true };
    expect(
      countdownTarget(itemCfg("task", "t1"), {
        events: none,
        tasks: answered,
        zone: ZONE,
        today: TODAY,
      }),
    ).toEqual({ state: "gone", kind: "task" });
    const deleted = {
      items: [event({ id: "e1", deletedAt: "2026-12-10T00:00:00Z" })],
      answered: true,
    };
    expect(
      countdownTarget(itemCfg("event", "e1"), {
        events: deleted,
        tasks: none,
        zone: ZONE,
        today: TODAY,
      }),
    ).toEqual({ state: "gone", kind: "event" });
  });

  it("an event outside the calendar read (a Since a year on) isn't gone: it keeps its day", () => {
    const answered = { items: [], answered: true };
    const longAgo = dateCfg({
      mode: "item",
      item: { kind: "event", id: "e1", title: "Launch", on: "2025-11-01" },
    });
    expect(
      countdownTarget(longAgo, { events: answered, tasks: none, zone: ZONE, today: TODAY }),
    ).toEqual({ state: "set", what: "Launch", on: "2025-11-01", kind: "event" });
  });
});

describe("the count", () => {
  it("the studio's sample: 13 days to Lisbon, set 30 days before it", () => {
    expect(
      countdownCount({ on: "2026-12-27", today: TODAY, setOn: "2026-11-27", face: "number" }),
    ).toEqual({ phase: "ahead", days: 13, total: 30, gone: 17, face: "number" });
  });

  it("counts calendar days, not 24-hour spans", () => {
    expect(daysBetween("2026-12-14", "2026-12-15")).toBe(1);
    // Across the clocks going forward in Warsaw (29 March).
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
  });

  it("the day itself says Today", () => {
    expect(countdownCount({ on: TODAY, today: TODAY, setOn: null, face: "ring" })).toMatchObject({
      phase: "today",
      days: 0,
    });
  });

  it("a day that passed says so on every face but Since, and never flips on its own (H77 a)", () => {
    for (const face of ["number", "days", "ring"]) {
      expect(countdownCount({ on: "2026-12-12", today: TODAY, setOn: null, face })).toMatchObject({
        phase: "passed",
        days: 2,
      });
    }
  });

  it("Since counts up from a day that passed", () => {
    expect(
      countdownCount({ on: "2026-12-12", today: TODAY, setOn: null, face: "since" }),
    ).toMatchObject({ phase: "since", days: 2, face: "since" });
  });

  it("Since before its day counts down as Number: there's nothing to count up yet", () => {
    expect(
      countdownCount({ on: "2026-12-27", today: TODAY, setOn: null, face: "since" }),
    ).toMatchObject({ phase: "ahead", days: 13, face: "number" });
  });

  it("without the day it was set, Days and Ring count from 30 days before", () => {
    expect(
      countdownCount({ on: "2026-12-27", today: TODAY, setOn: null, face: "days" }),
    ).toMatchObject({ total: FALLBACK_SPAN_DAYS, gone: FALLBACK_SPAN_DAYS - 13 });
    // A day further off than that: nothing gone yet.
    expect(
      countdownCount({ on: "2027-03-01", today: TODAY, setOn: null, face: "ring" }),
    ).toMatchObject({ total: 77, gone: 0 });
  });

  it("an unknown face counts as Number", () => {
    expect(countdownCount({ on: "2026-12-27", today: TODAY, setOn: null, face: "sky" })?.face).toBe(
      "number",
    );
  });
});

describe("words", () => {
  const sat = { weekday: "Sat", date: "12 Dec" };
  it("Passed is quiet, with no emoji and no dot", () => {
    expect(passedLabel(2, false, sat)).toBe("Passed 2 days ago");
    expect(passedLabel(1, false, sat)).toBe("Passed yesterday");
    expect(passedLabel(2, true, sat)).toBe("Passed Sat");
    expect(passedLabel(9, true, sat)).toBe("Passed 12 Dec");
  });

  it("Since and Days name their unit, one day or many", () => {
    expect(sinceLabel(2, "Lisbon trip")).toBe("days since Lisbon trip");
    expect(sinceLabel(1, "")).toBe("day since");
    expect(daysToLabel(13)).toBe("days to");
    expect(daysToLabel(1)).toBe("day to");
  });
});

describe("the item picker", () => {
  it("offers coming events (a series by its next occurrence) and open tasks due ahead, soonest first", () => {
    const events = [
      event({
        id: "late",
        title: "Board review",
        startsAt: "2026-12-22T09:00:00Z",
        endsAt: "2026-12-22T10:00:00Z",
      }),
      event({ id: "soon", title: "Northwind launch" }),
      event({
        id: "weekly",
        title: "Standup",
        rrule: "FREQ=WEEKLY",
        startsAt: "2026-11-02T08:00:00Z",
        endsAt: "2026-11-02T08:15:00Z",
      }),
      event({ id: "past", startsAt: "2026-12-10T09:00:00Z", endsAt: "2026-12-10T10:00:00Z" }),
      event({ id: "focus", kind: "focus" }),
      event({ id: "hold", kind: "hold" }),
      event({ id: "gone", deletedAt: "2026-12-01T00:00:00Z" }),
      // All-day, by its own start: an ongoing one is over, a coming one counts.
      event({ id: "ongoing", allDay: true, startsAt: localIso(12), endsAt: localIso(17) }),
      event({
        id: "trip",
        title: "Trip",
        allDay: true,
        startsAt: localIso(19),
        endsAt: localIso(21),
      }),
      // A teammate's calendar shown to you, and a masked busy block, stay out (as on Today).
      event({ id: "theirs", calendarRef: "cal-mate", ownerId: "mate" }),
      event({ id: "busy", calendarId: "busy" }),
    ];
    const tasks = [
      task({ id: "b", title: "B", dueOn: "2026-12-20" }),
      task({ id: "a", title: "A", dueOn: "2026-12-16" }),
      task({ id: "done", statusCategory: "done", status: "done" }),
      task({ id: "old", dueOn: "2026-12-01" }),
      task({ id: "undated", dueOn: null }),
    ];
    const out = countdownChoices({
      events,
      shared: [{ calendarId: "cal-mate" }],
      self: "me",
      tasks,
      today: TODAY,
      zone: ZONE,
      nowMs: NOW,
    });
    expect(out.events.map((c) => [c.id, c.on])).toEqual([
      ["soon", "2026-12-18"],
      ["trip", "2026-12-19"],
      ["weekly", "2026-12-21"],
      ["late", "2026-12-22"],
    ]);
    expect(out.tasks.map((c) => [c.id, c.on])).toEqual([
      ["a", "2026-12-16"],
      ["b", "2026-12-20"],
    ]);
  });
});

describe("layouts", () => {
  it("Days draws a dot a day, as large as the room allows", () => {
    const g = daysGrid({ width: 218, height: 113 }, 30);
    expect(g.shown).toBe(30);
    expect(g.cols * g.rows).toBeGreaterThanOrEqual(30);
    expect(g.cols * g.pitch).toBeLessThanOrEqual(218);
    expect(g.rows * g.pitch).toBeLessThanOrEqual(113 - 44);
  });

  it("Days with more days than fit shows a row gone, today and the days ahead", () => {
    const g = daysGrid({ width: 93, height: 113 }, 400, 100);
    expect(g.pitch).toBeGreaterThanOrEqual(MIN_DOT_PITCH);
    expect(g.shown).toBeLessThan(400);
    expect(g.offset).toBe(100 - g.cols);
    // Today's dot is in view.
    expect(100).toBeGreaterThanOrEqual(g.offset);
    expect(100).toBeLessThan(g.offset + g.shown);
    // Near its day: the last days, up to it.
    expect(daysGrid({ width: 93, height: 113 }, 400, 399).offset).toBe(400 - g.shown);
  });

  it("Ring sits beside its words when the room is wide, else over them", () => {
    expect(ringLayout({ width: 400, height: 113 })).toMatchObject({ wide: true, size: 113 });
    expect(ringLayout({ width: 93, height: 113 })).toMatchObject({
      wide: false,
      size: 93,
      caption: false,
    });
    expect(ringLayout({ width: 93, height: 140 })).toMatchObject({
      size: 93,
      caption: true,
      unit: false,
    });
  });
});
