// HW-52 — Month's fixture data for stories: the studio's December 2026
// (studio-group5.js `MBUSY`, `MTIT`), today Monday 14 at 10:40, and the
// studio's other months (a six-week May 2027, January 2027).

import { localDayKey } from "@/features/calendar/lens";
import {
  type MonthDay,
  type MonthDayList,
  type MonthEvent,
  type MonthKey,
  monthWeeks,
} from "@/features/calendar/month";
import type { DayItem } from "@/features/calendar/today";

export const SAMPLE_NOW = new Date(2026, 11, 14, 10, 40).getTime();
export const SAMPLE_TODAY = localDayKey(new Date(SAMPLE_NOW));
export const DECEMBER: MonthKey = { year: 2026, month: 11 };

type Cal = "work" | "personal";
const HUE: Record<Cal, MonthEvent["hue"]> = { work: "blue", personal: "green" };

/** Events per day in December 2026, as drawn. */
const BUSY: Record<number, number> = {
  1: 1,
  2: 2,
  3: 1,
  4: 3,
  7: 2,
  8: 1,
  9: 2,
  10: 1,
  11: 2,
  14: 6,
  15: 3,
  16: 3,
  17: 2,
  18: 2,
  21: 1,
  22: 2,
  23: 1,
  28: 1,
  30: 1,
};
const TITLES: Record<number, [string, Cal][]> = {
  14: [
    ["Standup", "work"],
    ["Northwind check-in", "work"],
    ["Lunch with Tomasz", "personal"],
    ["Design review", "work"],
    ["1:1 with Ana", "work"],
    ["Climbing", "personal"],
  ],
  15: [
    ["Standup", "work"],
    ["Workshop with Paulina", "work"],
    ["Dentist", "personal"],
  ],
  16: [
    ["Ana away", "work"],
    ["Standup", "work"],
    ["Staging review", "work"],
  ],
  17: [
    ["Acme launch", "work"],
    ["Dinner at Ola's", "personal"],
  ],
  18: [
    ["Standup", "work"],
    ["Team retro", "work"],
  ],
  4: [
    ["Standup", "work"],
    ["Acme brief", "work"],
    ["Theatre", "personal"],
  ],
  2: [
    ["Standup", "work"],
    ["Brand review", "work"],
  ],
  9: [
    ["Standup", "work"],
    ["Northwind kickoff", "work"],
  ],
  11: [
    ["Christmas party", "work"],
    ["Hair", "personal"],
  ],
  7: [
    ["Standup", "work"],
    ["Podcast", "work"],
  ],
  22: [
    ["Standup", "work"],
    ["Gifts", "personal"],
  ],
};

function eventsOn(
  m: MonthKey,
  date: number,
  count: number,
  titles?: [string, Cal][],
): MonthEvent[] {
  const list = titles ?? Array.from({ length: count }, (): [string, Cal] => ["Standup", "work"]);
  return list.map(([title, cal], i) => ({
    key: `${m.year}-${m.month}-${date}-${i}`,
    eventId: `e-${m.month}-${date}-${i}`,
    title,
    hue: HUE[cal],
    // Wednesday 16's Ana away is all day, as drawn.
    allDay: title === "Ana away",
    startMs: new Date(m.year, m.month, date, 9 + i).getTime(),
  }));
}

/** A month's events by day key, from counts per day (December's titles as drawn). */
export function sampleByDay(
  m: MonthKey = DECEMBER,
  busy: Record<number, number> = BUSY,
): Map<string, MonthEvent[]> {
  const out = new Map<string, MonthEvent[]>();
  const december = m.year === 2026 && m.month === 11;
  for (const [d, n] of Object.entries(busy)) {
    const date = Number(d);
    const key = localDayKey(new Date(m.year, m.month, date));
    out.set(key, eventsOn(m, date, n, december ? TITLES[date] : undefined));
  }
  return out;
}

/** A six-week month, as drawn: May 2027. */
export const MAY_2027: MonthKey = { year: 2027, month: 4 };
export const MAY_BUSY: Record<number, number> = {
  3: 1,
  4: 2,
  6: 1,
  10: 2,
  12: 3,
  13: 1,
  17: 1,
  19: 2,
  20: 1,
  24: 2,
  27: 1,
  31: 1,
};
/** Moved on to January 2027, as drawn. */
export const JANUARY_2027: MonthKey = { year: 2027, month: 0 };
export const JANUARY_BUSY: Record<number, number> = {
  4: 1,
  5: 2,
  8: 1,
  11: 2,
  12: 1,
  15: 1,
  18: 1,
};

export function sampleWeeks(m: MonthKey = DECEMBER, today = SAMPLE_TODAY): MonthDay[][] {
  return monthWeeks(m, today);
}

const at = (date: number, h: number, min = 0) => new Date(2026, 11, date, h, min).getTime();

function item(
  date: number,
  key: string,
  start: [number, number],
  end: [number, number],
  title: string,
  where: string,
  cal: Cal,
): DayItem {
  return {
    key,
    kind: cal === "work" ? "meeting" : "personal",
    entityType: "event",
    entityId: key,
    title,
    startMs: at(date, start[0], start[1]),
    endMs: at(date, end[0], end[1]),
    where,
    hue: HUE[cal],
    joinUrl: null,
  };
}

/** Today's events (Monday 14), and Wednesday 16's with its all-day one, as drawn. */
const LISTS: Record<string, MonthDayList> = {
  "2026-12-14": {
    allDay: [],
    items: [
      item(14, "standup", [9, 30], [9, 45], "Standup", "Google Meet", "work"),
      item(14, "checkin", [11, 30], [12, 0], "Northwind check-in", "Google Meet", "work"),
      item(14, "lunch", [13, 0], [14, 0], "Lunch with Tomasz", "Bistro Kolonia", "personal"),
      item(14, "review", [14, 30], [15, 30], "Design review", "Room 2", "work"),
      item(14, "ana", [16, 0], [16, 30], "1:1 with Ana", "Google Meet", "work"),
      item(14, "climb", [19, 0], [21, 0], "Climbing", "Murall", "personal"),
    ],
  },
  "2026-12-16": {
    allDay: [
      {
        key: "away",
        eventId: "away",
        title: "Ana away",
        hue: "blue",
        allDay: true,
        startMs: at(16, 0),
      },
    ],
    items: [
      item(16, "standup16", [9, 30], [9, 45], "Standup", "Google Meet", "work"),
      item(16, "staging", [10, 0], [11, 0], "Northwind staging review", "Google Meet", "work"),
    ],
  },
};

export function sampleListFor(key: string): MonthDayList {
  return LISTS[key] ?? { allDay: [], items: [] };
}
