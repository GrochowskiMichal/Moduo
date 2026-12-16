// HW-51 — Agenda's week (W03, specs/home-widgets.md): Today's day line over
// seven days. Events and work sessions, no tasks due at a time; all-day
// events lead their day and are never on or joinable; today's past events
// drop off; empty days go; an overnight event shows on both its days with
// its own key; teammates', held and cancelled events stay out.
process.env.TZ = "Europe/Warsaw";

import { describe, expect, it } from "@rstest/core";

import {
  AGENDA_DAYS,
  type AgendaDay,
  agendaDays,
  agendaNext,
  shapeAgenda,
  withoutItem,
} from "./agenda";
import type { CalendarAccountModel, CalendarEventModel } from "./events";
import {
  canJoin,
  type DayItem,
  dayItemLive,
  dayItemOver,
  type DayLineTask,
  shapeDayLine,
} from "./today";

const ME = "me";
/** Monday 14 December 2026 (the studio's day), at a time. */
const DAY = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const at = (d: number, h = 0, m = 0) => DAY(d, h, m).getTime();
const NOW = DAY(14, 10, 40);

function event(over: Partial<CalendarEventModel>): CalendarEventModel {
  return {
    id: "e1",
    workspaceId: "w",
    ownerId: ME,
    sourceAccountId: null,
    externalEventId: null,
    calendarId: "c",
    title: "event",
    description: "",
    startsAt: DAY(14, 9, 30).toISOString(),
    endsAt: DAY(14, 9, 45).toISOString(),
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

function task(over: Partial<DayLineTask>): DayLineTask {
  return {
    id: "t1",
    title: "task",
    scheduledAt: null,
    durationMinutes: 45,
    status: "todo",
    statusCategory: null,
    deletedAt: null,
    dueOn: null,
    dueTime: null,
    assigneeId: ME,
    creatorId: ME,
    creatorUnknown: false,
    bucketId: "b-northwind",
    ...over,
  };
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

const MEET = {
  conferenceUrl: "https://meet.google.com/abc",
  conferenceProvider: "google_meet" as const,
};

function week(input: Partial<Parameters<typeof shapeAgenda>[0]>) {
  return shapeAgenda({
    tasks: [],
    events: [],
    accounts: [],
    self: ME,
    projectNames: new Map([["b-northwind", "Northwind"]]),
    now: NOW,
    ...input,
  });
}

const ids = (day: { items: DayItem[] } | undefined) => day?.items.map((i) => i.entityId) ?? [];

describe("Agenda's week (shapeDayLines over seven days)", () => {
  it("covers today and the six days after it, today first, empty days included", () => {
    const { days } = week({});
    expect(days).toHaveLength(AGENDA_DAYS);
    expect(days.map((d) => d.key)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(days[0]?.startMs).toBe(at(14));
  });

  it("puts each event on its day and leaves the eighth day out", () => {
    const { days } = week({
      events: [
        event({ id: "standup", title: "Standup", ...MEET }),
        event({
          id: "workshop",
          title: "Workshop",
          startsAt: DAY(15, 11).toISOString(),
          endsAt: DAY(15, 12, 30).toISOString(),
        }),
        event({
          id: "far",
          title: "A week on",
          startsAt: DAY(21, 9).toISOString(),
          endsAt: DAY(21, 10).toISOString(),
        }),
      ],
    });
    expect(ids(days[0])).toEqual(["standup"]);
    expect(ids(days[1])).toEqual(["workshop"]);
    expect(days.flatMap((d) => d.items).some((i) => i.entityId === "far")).toBe(false);
  });

  it("repeats a daily meeting on every day", () => {
    const { days } = week({
      events: [event({ id: "standup", title: "Standup", rrule: "FREQ=DAILY", ...MEET })],
    });
    expect(days.map((d) => ids(d))).toEqual(Array.from({ length: 7 }, () => ["standup"]));
    const keys = days.map((d) => d.items[0]?.key);
    expect(new Set(keys).size).toBe(7);
  });

  it("leads a day with its all-day events, never on now or joinable", () => {
    const { days } = week({
      events: [
        event({
          id: "standup",
          title: "Standup",
          startsAt: DAY(16, 9, 30).toISOString(),
          endsAt: DAY(16, 9, 45).toISOString(),
          ...MEET,
        }),
        event({
          id: "away",
          title: "Ana away",
          allDay: true,
          location: "Out of office",
          startsAt: DAY(16).toISOString(),
          endsAt: DAY(17).toISOString(),
          ...MEET,
        }),
      ],
    });
    const wed = days[2];
    expect(ids(wed)).toEqual(["away", "standup"]);
    expect(ids(days[3])).not.toContain("away");
    const away = wed?.items[0] as DayItem;
    expect(away).toMatchObject({
      allDay: true,
      startMs: at(16),
      endMs: at(17),
      where: "Out of office",
      joinUrl: null,
    });
    expect(dayItemLive(away, at(16, 12))).toBe(false);
    expect(canJoin(away, at(16, 12))).toBe(false);
    expect(dayItemOver(away, at(16, 23, 59))).toBe(false);
    expect(dayItemOver(away, at(17))).toBe(true);
  });

  it("shows an overnight event on both its days, each with its own key", () => {
    const { days } = week({
      events: [
        event({
          id: "flight",
          title: "Night flight",
          startsAt: DAY(15, 22).toISOString(),
          endsAt: DAY(16, 6).toISOString(),
        }),
      ],
    });
    const [tue, wed] = [days[1]?.items[0], days[2]?.items[0]];
    expect(tue).toMatchObject({ entityId: "flight", startMs: at(15, 22), endMs: at(16, 6) });
    expect(wed).toMatchObject({ entityId: "flight", startMs: at(16), endMs: at(16, 6) });
    expect(tue?.key).not.toBe(wed?.key);
  });

  it("keeps your work sessions as blocks, and leaves tasks due at a time out", () => {
    const { days } = week({
      tasks: [
        task({ id: "scope", title: "Revised scope", scheduledAt: DAY(15, 10).toISOString() }),
        task({ id: "send", title: "Send the scope", dueOn: "2026-12-15", dueTime: "14:00" }),
      ],
    });
    expect(days[1]?.items.map((i) => [i.entityId, i.kind, i.where])).toEqual([
      ["scope", "block", "Task in Northwind"],
    ]);
  });

  it("leaves out teammates' shown calendars, offered holds and cancelled events", () => {
    const { days } = week({
      shared: [{ calendarId: "ana-cal" }],
      events: [
        event({ id: "mine", title: "Mine" }),
        event({ id: "ana", title: "Ana", ownerId: "ana", calendarRef: "ana-cal" }),
        event({ id: "gone", title: "Cancelled", status: "cancelled" }),
        event({ id: "hold", title: "Held", kind: "hold" }),
      ],
    });
    expect(ids(days[0])).not.toContain("ana");
    expect(ids(days[0])).not.toContain("gone");
    expect(ids(days[0])).not.toContain("hold");
    expect(ids(days[0])).toContain("mine");
  });

  it("says whether a calendar of your own is connected", () => {
    expect(week({}).connected).toBe(false);
    expect(week({ accounts: [account("google")] }).connected).toBe(true);
    expect(week({ accounts: [account("moduo")] }).connected).toBe(false);
  });

  it("leaves Today's one day as it was: no all-day events, tasks due at a time in", () => {
    const input = {
      tasks: [task({ id: "send", title: "Send", dueOn: "2026-12-14", dueTime: "14:00" })],
      events: [
        event({ id: "standup", title: "Standup" }),
        event({
          id: "away",
          title: "Away",
          allDay: true,
          startsAt: DAY(14).toISOString(),
          endsAt: DAY(15).toISOString(),
        }),
      ],
      accounts: [],
      self: ME,
      now: NOW,
    };
    // Today's own line (one day, the defaults) against Agenda's options on the same input.
    expect(shapeDayLine(input).items.map((i) => i.entityId)).toEqual(["standup", "send"]);
    expect(ids(shapeAgenda(input).days[0])).toEqual(["away", "standup"]);
  });

  it("an all-day event over several days shows on each of them and stops at its end", () => {
    const { days } = week({
      events: [
        event({
          id: "trip",
          title: "Berlin trip",
          allDay: true,
          startsAt: DAY(15).toISOString(),
          endsAt: DAY(18).toISOString(),
        }),
      ],
    });
    expect(days.map((d) => ids(d).includes("trip"))).toEqual([
      false,
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(new Set(days.flatMap((d) => d.items.map((i) => i.key))).size).toBe(3);
  });

  it("a timed event over several days reads All day on the days it fills", () => {
    const { days } = week({
      events: [
        event({
          id: "conf",
          title: "Conference",
          startsAt: DAY(14, 9).toISOString(),
          endsAt: DAY(16, 17).toISOString(),
          ...MEET,
        }),
      ],
    });
    expect(days[0]?.items[0]).toMatchObject({ startMs: at(14, 9), joinUrl: MEET.conferenceUrl });
    expect(days[1]?.items[0]).toMatchObject({ allDay: true, startMs: at(15), joinUrl: null });
    expect(days[2]?.items[0]).toMatchObject({ startMs: at(16), endMs: at(16, 17), joinUrl: null });
    expect(days[2]?.items[0]?.allDay).toBeUndefined();
  });

  it("an overnight call offers Join on its first day only", () => {
    const { days } = week({
      events: [
        event({
          id: "late",
          title: "Call with Tokyo",
          startsAt: DAY(14, 23, 30).toISOString(),
          endsAt: DAY(15, 1).toISOString(),
          ...MEET,
        }),
      ],
    });
    const [mon, tue] = [days[0]?.items[0], days[1]?.items[0]];
    expect(mon?.joinUrl).toBe(MEET.conferenceUrl);
    expect(tue).toMatchObject({ entityId: "late", kind: "meeting", joinUrl: null });
    expect(canJoin(mon as DayItem, at(14, 23, 50))).toBe(true);
    expect(canJoin(tue as DayItem, at(14, 23, 50))).toBe(false);
  });

  it("Today keeps Join on a call that started last night", () => {
    const today = shapeDayLine({
      tasks: [],
      events: [
        event({
          id: "late",
          title: "Call with Tokyo",
          startsAt: DAY(13, 23, 30).toISOString(),
          endsAt: DAY(14, 1).toISOString(),
          ...MEET,
        }),
      ],
      accounts: [],
      self: ME,
      now: DAY(14, 0, 10),
    });
    expect(today.items[0]?.joinUrl).toBe(MEET.conferenceUrl);
  });
});

describe("Agenda's days at a minute (agendaDays)", () => {
  const shaped = () =>
    week({
      events: [
        event({ id: "standup", title: "Standup", ...MEET }),
        event({
          id: "checkin",
          title: "Northwind check-in",
          startsAt: DAY(14, 11, 30).toISOString(),
          endsAt: DAY(14, 12).toISOString(),
          ...MEET,
        }),
        event({
          id: "dentist",
          title: "Dentist",
          startsAt: DAY(15, 16).toISOString(),
          endsAt: DAY(15, 17).toISOString(),
        }),
        event({
          id: "retro",
          title: "Team retro",
          startsAt: DAY(18, 15).toISOString(),
          endsAt: DAY(18, 16).toISOString(),
        }),
      ],
    }).days;

  it("starts from now: today's past events drop off, empty days go, labels name the days", () => {
    const days = agendaDays(shaped(), NOW.getTime());
    expect(days.map((d) => [d.label, d.today, ids(d)])).toEqual([
      ["Today", true, ["checkin"]],
      ["Tomorrow", false, ["dentist"]],
      [expect.stringMatching(/^Fri /), false, ["retro"]],
    ]);
  });

  it("keeps what's over when asked (the expanded view)", () => {
    const days = agendaDays(shaped(), NOW.getTime(), { keepOver: true });
    expect(ids(days[0])).toEqual(["standup", "checkin"]);
  });

  it("drops today once it's done", () => {
    const days = agendaDays(shaped(), at(14, 23));
    expect(days[0]?.label).toBe("Tomorrow");
    expect(days[0]?.today).toBe(false);
  });

  it("is empty when nothing is left in the week", () => {
    expect(agendaDays(week({}).days, NOW.getTime())).toEqual([]);
  });
});

describe("the wide tile's left column (agendaNext)", () => {
  const item = (over: Partial<DayItem> & Pick<DayItem, "entityId">): DayItem => ({
    key: over.entityId,
    kind: "meeting",
    entityType: "event",
    title: over.entityId,
    startMs: at(14, 11),
    endMs: at(14, 12),
    where: "",
    hue: null,
    joinUrl: null,
    ...over,
  });
  const day = (items: DayItem[], today = true): AgendaDay => ({
    key: "2026-12-14",
    label: today ? "Today" : "Tomorrow",
    today,
    items,
  });

  it("picks today's next meeting that hasn't started, past what's on now", () => {
    const first = day([
      item({ entityId: "on", startMs: at(14, 10, 30), endMs: at(14, 11, 30) }),
      item({ entityId: "block", kind: "block", startMs: at(14, 10, 45) }),
      item({ entityId: "next", startMs: at(14, 11, 30) }),
    ]);
    expect(agendaNext(first, at(14, 10, 40))?.entityId).toBe("next");
  });

  it("on a later day, its first meeting; else its first timed item; else its first", () => {
    const away = item({ entityId: "away", allDay: true, kind: "personal" });
    const lunch = item({ entityId: "lunch", kind: "personal", startMs: at(15, 13) });
    const call = item({ entityId: "call", startMs: at(15, 16) });
    expect(agendaNext(day([away, lunch, call], false), NOW.getTime())?.entityId).toBe("call");
    expect(agendaNext(day([away, lunch], false), NOW.getTime())?.entityId).toBe("lunch");
    expect(agendaNext(day([away], false), NOW.getTime())?.entityId).toBe("away");
  });

  it("the rest leaves it out, and a day left empty goes", () => {
    const next = item({ entityId: "next" });
    const days = [day([next]), { ...day([item({ entityId: "later" })], false), key: "b" }];
    expect(withoutItem(days, next).map((d) => ids(d))).toEqual([["later"]]);
  });
});
