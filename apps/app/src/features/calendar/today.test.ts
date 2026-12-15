import { describe, expect, it } from "@rstest/core";

import type { CalendarAccountModel, CalendarEventModel } from "./events";
import type { LensTask } from "./lens";
import {
  canJoin,
  dayItemLive,
  dayItemOver,
  dayLineHours,
  type DayLineTask,
  nextMeeting,
  shapeDayLine,
  shapeToday,
  startsInLabel,
} from "./today";

const NOW = new Date(2026, 6, 2, 14, 0); // Thu Jul 2 2026, 14:00 local

function task(over: Partial<LensTask>): LensTask {
  return {
    id: over.id ?? "t1",
    title: over.title ?? "task",
    scheduledAt: over.scheduledAt ?? null,
    durationMinutes: over.durationMinutes ?? 30,
    status: over.status ?? "todo",
    deletedAt: over.deletedAt ?? null,
  };
}
function event(over: Partial<CalendarEventModel>): CalendarEventModel {
  return {
    id: over.id ?? "e1",
    workspaceId: "w",
    ownerId: "u",
    sourceAccountId: over.sourceAccountId ?? null,
    externalEventId: over.externalEventId ?? null,
    calendarId: "c",
    title: over.title ?? "event",
    description: "",
    startsAt: over.startsAt ?? new Date(2026, 6, 2, 15, 0).toISOString(),
    endsAt: over.endsAt ?? new Date(2026, 6, 2, 16, 0).toISOString(),
    allDay: over.allDay ?? false,
    rrule: over.rrule ?? null,
    status: over.status ?? "confirmed",
    color: null,
    createdAt: "",
    updatedAt: "",
    deletedAt: null,
  };
}
function iso(h: number, m = 0): string {
  return new Date(2026, 6, 2, h, m).toISOString();
}

describe("today — the dashboard widget shaper (AC14)", () => {
  it("composes today's timed chips (events + blocks) sorted by start", () => {
    const view = shapeToday({
      tasks: [
        task({ id: "morning", scheduledAt: iso(9) }),
        task({ id: "afternoon", scheduledAt: iso(16) }),
      ],
      events: [event({ id: "mtg", startsAt: iso(15), endsAt: iso(15, 30) })],
      weekStartsOn: 1,
      now: NOW,
    });
    expect(view.chips.map((c) => c.entityId)).toEqual(["morning", "mtg", "afternoon"]);
    expect(view.chips.map((c) => c.entityType)).toEqual(["task", "event", "task"]);
  });

  it("picks next-up = the first not-ended, not-done chip; remaining = upcoming only", () => {
    const view = shapeToday({
      tasks: [
        task({ id: "past", scheduledAt: iso(9) }), // ended before now
        task({ id: "soon", scheduledAt: iso(15) }), // upcoming
      ],
      events: [event({ id: "later", startsAt: iso(16), endsAt: iso(17) })],
      weekStartsOn: 1,
      now: NOW,
    });
    expect(view.next?.entityId).toBe("soon");
    expect(view.remaining.map((c) => c.entityId)).toEqual(["soon", "later"]);
  });

  it("excludes done blocks from next-up/remaining but keeps them in chips", () => {
    const view = shapeToday({
      tasks: [task({ id: "done", scheduledAt: iso(15), status: "done" })],
      events: [],
      weekStartsOn: 1,
      now: NOW,
    });
    expect(view.chips.map((c) => c.entityId)).toEqual(["done"]);
    expect(view.next).toBeNull();
    expect(view.remaining).toEqual([]);
  });

  it("caps remaining to maxRemaining", () => {
    const tasks = [16, 17, 18, 19, 20].map((h) => task({ id: `t${h}`, scheduledAt: iso(h) }));
    const view = shapeToday({ tasks, events: [], weekStartsOn: 1, now: NOW, maxRemaining: 3 });
    expect(view.remaining).toHaveLength(3);
    expect(view.remaining.map((c) => c.entityId)).toEqual(["t16", "t17", "t18"]);
  });

  it("counts the strip (open tasks whose scheduled block passed)", () => {
    const view = shapeToday({
      tasks: [
        task({ id: "elapsed", scheduledAt: iso(9) }), // 9:00–9:30, passed → strip
        task({ id: "upcoming", scheduledAt: iso(16) }),
      ],
      events: [],
      weekStartsOn: 1,
      now: NOW,
    });
    expect(view.stripCount).toBe(1);
  });

  it("puts the now-line at the right minute into today", () => {
    const view = shapeToday({ tasks: [], events: [], weekStartsOn: 1, now: NOW });
    expect(view.nowMinutes).toBe(14 * 60);
  });

  it("excludes all-day events — the widget is a timed agenda (pinned intent)", () => {
    const view = shapeToday({
      tasks: [],
      events: [
        event({
          id: "allday",
          allDay: true,
          startsAt: new Date(2026, 6, 2, 0, 0).toISOString(),
          endsAt: new Date(2026, 6, 3, 0, 0).toISOString(),
        }),
      ],
      weekStartsOn: 1,
      now: NOW,
    });
    expect(view.chips).toEqual([]);
  });

  it("only counts today (a task tomorrow doesn't chip)", () => {
    const view = shapeToday({
      tasks: [task({ id: "tomorrow", scheduledAt: new Date(2026, 6, 3, 10, 0).toISOString() })],
      events: [],
      weekStartsOn: 1,
      now: NOW,
    });
    expect(view.chips).toEqual([]);
  });
});

// ── HW-12 · the Home Today widget's day line (specs/home-widgets.md W01) ─────

const DAY = (h: number, m = 0) => new Date(2026, 11, 14, h, m);
const at = (h: number, m = 0) => DAY(h, m).getTime();
const ME = "me";

function lineTask(over: Partial<DayLineTask>): DayLineTask {
  return {
    id: over.id ?? "t1",
    title: over.title ?? "task",
    scheduledAt: over.scheduledAt ?? null,
    durationMinutes: over.durationMinutes ?? 45,
    status: over.status ?? "todo",
    statusCategory: over.statusCategory ?? null,
    deletedAt: over.deletedAt ?? null,
    dueOn: over.dueOn ?? null,
    dueTime: over.dueTime ?? null,
    assigneeId: over.assigneeId === undefined ? ME : over.assigneeId,
    creatorId: over.creatorId ?? ME,
    creatorUnknown: over.creatorUnknown ?? false,
    bucketId: over.bucketId ?? "b-northwind",
  };
}
function dayEvent(over: Partial<CalendarEventModel>): CalendarEventModel {
  return {
    ...event({ id: over.id ?? "e1", title: over.title ?? "event" }),
    ownerId: ME,
    startsAt: DAY(9, 30).toISOString(),
    endsAt: DAY(9, 45).toISOString(),
    ...over,
  };
}
const PROJECTS = new Map([["b-northwind", "Northwind"]]);
function line(input: Partial<Parameters<typeof shapeDayLine>[0]>) {
  return shapeDayLine({
    tasks: [],
    events: [],
    accounts: [],
    self: ME,
    projectNames: PROJECTS,
    now: DAY(10, 40),
    ...input,
  });
}
function account(provider: string): CalendarAccountModel {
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
  };
}
const person = (name: string, self = false) => ({
  email: `${name.toLowerCase().replace(/\s/g, "")}@x.test`,
  name,
  status: "accepted",
  self,
});

describe("day line", () => {
  it("draws meetings, personal things, focus time, task blocks and tasks due at a time, sorted by start", () => {
    const { items } = line({
      events: [
        dayEvent({
          id: "standup",
          title: "Standup",
          conferenceUrl: "https://meet.google.com/abc-defg-hij",
          conferenceProvider: "google_meet",
        }),
        dayEvent({
          id: "lunch",
          title: "Lunch with Tomasz",
          location: "Bar Mleczny, Hoża 54",
          startsAt: DAY(13).toISOString(),
          endsAt: DAY(14).toISOString(),
        }),
        dayEvent({
          id: "focus",
          title: "Deep work",
          kind: "focus",
          startsAt: DAY(8).toISOString(),
          endsAt: DAY(9).toISOString(),
        }),
      ],
      tasks: [
        lineTask({ id: "scope", title: "Revised scope", scheduledAt: DAY(10).toISOString() }),
        lineTask({ id: "send", title: "Send the scope", dueOn: "2026-12-14", dueTime: "14:00" }),
      ],
    });
    expect(items.map((i) => [i.entityId, i.kind])).toEqual([
      ["focus", "block"],
      ["standup", "meeting"],
      ["scope", "block"],
      ["lunch", "personal"],
      ["send", "task"],
    ]);
    const byId = new Map(items.map((i) => [i.entityId, i]));
    expect(byId.get("standup")).toMatchObject({
      entityType: "event",
      joinUrl: "https://meet.google.com/abc-defg-hij",
      where: "Google Meet",
      startMs: at(9, 30),
      endMs: at(9, 45),
    });
    expect(byId.get("standup")?.hue).not.toBeNull();
    expect(byId.get("lunch")).toMatchObject({ where: "Bar Mleczny, Hoża 54", joinUrl: null });
    expect(byId.get("focus")).toMatchObject({ hue: null, where: "Focus time" });
    expect(byId.get("scope")).toMatchObject({
      entityType: "task",
      hue: null,
      where: "Task in Northwind",
      endMs: at(10, 45),
    });
    expect(byId.get("send")).toMatchObject({
      entityType: "task",
      endMs: null,
      startMs: at(14),
      where: "Due, Northwind",
    });
  });

  it("names a meeting's people: one or two by name, more as a count", () => {
    const { items } = line({
      events: [
        dayEvent({
          id: "two",
          location: "Room 2",
          attendees: [person("You", true), person("Jonas Schmidt"), person("Ana Nowak")],
        }),
        dayEvent({
          id: "many",
          startsAt: DAY(11).toISOString(),
          endsAt: DAY(12).toISOString(),
          conferenceUrl: "https://meet.google.com/xyz",
          conferenceProvider: "google_meet",
          attendees: [person("You", true), person("A"), person("B"), person("C")],
        }),
      ],
    });
    expect(items.map((i) => [i.kind, i.where])).toEqual([
      ["meeting", "Room 2, Jonas Schmidt and Ana Nowak"],
      ["meeting", "Google Meet, 4 people"],
    ]);
  });

  it("keeps your own day only: no teammate's calendar, no holds, no one else's tasks, nothing closed", () => {
    const { items } = line({
      shared: [{ calendarId: "ana-cal" }],
      events: [
        dayEvent({ id: "mine" }),
        dayEvent({ id: "anas", calendarRef: "ana-cal", ownerId: "ana" }),
        dayEvent({ id: "held", kind: "hold" }),
      ],
      tasks: [
        lineTask({ id: "ana-task", assigneeId: "ana", scheduledAt: DAY(15).toISOString() }),
        lineTask({ id: "done", status: "done", scheduledAt: DAY(15).toISOString() }),
        lineTask({ id: "tomorrow", dueOn: "2026-12-15", dueTime: "09:00" }),
        lineTask({ id: "no-time", dueOn: "2026-12-14" }),
      ],
    });
    expect(items.map((i) => i.entityId)).toEqual(["mine"]);
  });

  it("is connected once you've connected a calendar of your own", () => {
    expect(line({}).connected).toBe(false);
    expect(line({ accounts: [account("moduo")] }).connected).toBe(false);
    expect(
      line({ accounts: [{ ...account("google"), deletedAt: "2026-12-01T00:00:00Z" }] }).connected,
    ).toBe(false);
    expect(line({ accounts: [account("google")] }).connected).toBe(true);
  });

  it("knows what's over, what's on and what you can join", () => {
    const { items } = line({
      events: [
        dayEvent({
          id: "checkin",
          startsAt: DAY(11, 30).toISOString(),
          endsAt: DAY(12).toISOString(),
          conferenceUrl: "https://meet.google.com/abc",
        }),
        dayEvent({
          id: "ana",
          startsAt: DAY(17).toISOString(),
          endsAt: DAY(17, 30).toISOString(),
          location: "Room 2",
          attendees: [person("Ana"), person("Me", true)],
        }),
      ],
      tasks: [lineTask({ id: "send", dueOn: "2026-12-14", dueTime: "14:00" })],
    });
    const [checkin, send, ana] = items;
    if (!checkin || !send || !ana) throw new Error("expected three items");
    expect(dayItemOver(checkin, at(11))).toBe(false);
    expect(dayItemOver(checkin, at(12))).toBe(true);
    expect(dayItemLive(checkin, at(11, 40))).toBe(true);
    expect(dayItemLive(checkin, at(11, 20))).toBe(false);
    // A task due at a time is a point: over the minute after.
    expect(dayItemOver(send, at(14))).toBe(false);
    expect(dayItemOver(send, at(14, 1))).toBe(true);
    // Join from 15 minutes before to the end, and only with a link.
    expect(canJoin(checkin, at(11, 14))).toBe(false);
    expect(canJoin(checkin, at(11, 15))).toBe(true);
    expect(canJoin(checkin, at(11, 59))).toBe(true);
    expect(canJoin(ana, at(17, 10))).toBe(false);
    expect(canJoin(send, at(14))).toBe(false);
  });

  it("finds the next meeting: the first one that starts after now", () => {
    const { items } = line({
      events: [
        dayEvent({ id: "standup", conferenceUrl: "https://meet.google.com/a" }),
        dayEvent({
          id: "checkin",
          startsAt: DAY(11, 30).toISOString(),
          endsAt: DAY(12).toISOString(),
          conferenceUrl: "https://meet.google.com/b",
        }),
        dayEvent({
          id: "walk",
          startsAt: DAY(11).toISOString(),
          endsAt: DAY(11, 20).toISOString(),
        }),
      ],
    });
    expect(nextMeeting(items, at(10, 40))?.entityId).toBe("checkin");
    expect(nextMeeting(items, at(12))).toBeNull();
  });

  it("says when the next thing starts", () => {
    const item = { startMs: at(11, 30), endMs: at(12) };
    expect(startsInLabel(item, at(10, 40))).toBe("In 50 min");
    expect(startsInLabel(item, at(10, 10))).toBe("In 1 h 20 min");
    expect(startsInLabel(item, at(9, 30))).toBe("In 2 h");
    expect(startsInLabel(item, at(11, 40))).toBe("Now");
  });

  it("runs the line 08:00 to 21:00, widened to the hour around anything outside it", () => {
    expect(dayLineHours([])).toEqual({ from: 8, to: 21 });
    expect(dayLineHours([{ startMs: at(7, 30), endMs: at(8, 15) }])).toEqual({ from: 7, to: 21 });
    expect(dayLineHours([{ startMs: at(21, 30), endMs: at(22, 15) }])).toEqual({
      from: 8,
      to: 23,
    });
    expect(dayLineHours([{ startMs: at(20, 45), endMs: null }])).toEqual({ from: 8, to: 21 });
    // Past midnight runs the line to the day's end.
    const tomorrow = new Date(2026, 11, 15, 1, 0).getTime();
    expect(dayLineHours([{ startMs: at(23), endMs: tomorrow }])).toEqual({ from: 8, to: 24 });
  });

  it("draws each of your work sessions today as its own block, not a teammate's", () => {
    const session = (id: string, userId: string, h: number) => ({
      id,
      taskId: "scope",
      userId,
      startsAt: DAY(h).toISOString(),
      endsAt: DAY(h + 1).toISOString(),
    });
    const { items } = line({
      tasks: [
        lineTask({ id: "scope", title: "Revised scope", scheduledAt: DAY(15).toISOString() }),
      ],
      sessions: [session("s1", ME, 9), session("s2", ME, 15), session("s3", "ana", 12)],
    });
    expect(items.map((i) => [i.entityId, i.startMs])).toEqual([
      ["scope", at(9)],
      ["scope", at(15)],
    ]);
  });

  it("keeps a meeting's real end past midnight, so its minutes left stay true", () => {
    const late = dayEvent({
      id: "late",
      startsAt: DAY(23).toISOString(),
      endsAt: new Date(2026, 11, 15, 1, 0).toISOString(),
      conferenceUrl: "https://meet.google.com/late",
      conferenceProvider: "google_meet",
    });
    const [item] = line({ events: [late], now: DAY(23, 30) }).items;
    expect(item.endMs).toBe(new Date(2026, 11, 15, 1, 0).getTime());
    expect(dayItemLive(item, at(23, 30))).toBe(true);
  });
});
