// HW-51 — Agenda's sample week for stories and tests: the studio's `AGD`
// (studio-group5.js), Monday 14 December 2026 from 10:40, Warsaw. Today is
// Today's day without its tasks (Agenda is events); the four days after it
// are the studio's.

import type { DayItem, DayLineDay } from "@/features/calendar/today";

const day = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m).getTime();
export const AGENDA_NOW = day(14, 10, 40);
const MEET = "https://meet.google.com/abc-defg-hij";

type Row = [
  key: string,
  start: [number, number] | "all",
  end: [number, number] | null,
  title: string,
  kind: DayItem["kind"],
  where: string,
  hue: DayItem["hue"],
  join?: boolean,
];

function item(d: number, [key, start, end, title, kind, where, hue, join]: Row): DayItem {
  const allDay = start === "all";
  return {
    key: `${key}@${d}`,
    kind,
    entityType: kind === "block" ? "task" : "event",
    entityId: key,
    title,
    startMs: allDay ? day(d) : day(d, start[0], start[1]),
    endMs: allDay ? day(d + 1) : end ? day(d, end[0], end[1]) : null,
    where,
    hue,
    joinUrl: join ? MEET : null,
    ...(allDay ? { allDay: true } : {}),
  };
}

const WEEK: Record<number, Row[]> = {
  14: [
    ["standup", [9, 30], [9, 45], "Standup", "meeting", "Google Meet", "blue", true],
    ["scope", [10, 0], [11, 0], "Revised scope for Northwind", "block", "Task in Northwind", null],
    [
      "checkin",
      [11, 30],
      [12, 0],
      "Northwind check-in",
      "meeting",
      "Google Meet, Jonas Schmidt and Ana Nowak",
      "blue",
      true,
    ],
    ["lunch", [13, 0], [14, 0], "Lunch with Tomasz", "personal", "Bar Mleczny, Hoża 54", "green"],
    [
      "review",
      [15, 30],
      [16, 15],
      "Design review: Home widgets",
      "meeting",
      "Google Meet, 6 people",
      "blue",
      true,
    ],
    ["ana", [17, 0], [17, 30], "1:1 with Ana", "meeting", "Room 2", "blue"],
    ["climbing", [18, 30], [20, 0], "Climbing", "personal", "Bloc 8", "green"],
  ],
  15: [
    ["standup", [9, 30], [9, 45], "Standup", "meeting", "Google Meet", "blue", true],
    [
      "workshop",
      [11, 0],
      [12, 30],
      "Workshop contract with Paulina",
      "meeting",
      "Café Relaks, Puławska 48",
      "blue",
    ],
    ["dentist", [16, 0], [17, 0], "Dentist", "personal", "Mokotowska 12", "green"],
  ],
  16: [
    ["away", "all", null, "Ana away", "meeting", "Out of office", "blue"],
    ["standup", [9, 30], [9, 45], "Standup", "meeting", "Google Meet", "blue", true],
    [
      "staging",
      [10, 0],
      [11, 0],
      "Northwind staging review",
      "meeting",
      "Google Meet, Jonas Schmidt",
      "blue",
      true,
    ],
  ],
  17: [
    ["acme", [9, 0], [13, 0], "Acme launch", "personal", "Acme office, Prosta 20", "blue"],
    ["dinner", [19, 0], [22, 0], "Dinner at Ola's", "personal", "Żoliborz", "green"],
  ],
  18: [
    ["standup", [9, 30], [9, 45], "Standup", "meeting", "Google Meet", "blue", true],
    ["retro", [15, 0], [16, 0], "Team retro", "meeting", "Room 2", "blue"],
  ],
};

const LONG = "Quarterly planning with the whole Northwind team about the phase two estimate";

/** The week as `shapeAgenda` shapes it: seven days from Monday 14, what's over included. */
export function agendaSample(
  opts: { only?: (row: DayItem) => boolean; long?: boolean } = {},
): DayLineDay[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = 14 + i;
    const items = (WEEK[d] ?? [])
      .map((row) => item(d, row))
      .map((x) =>
        opts.long ? { ...x, title: `${x.title}: ${LONG}`, where: `${x.where}, ${LONG}` } : x,
      )
      .filter((x) => opts.only?.(x) ?? true);
    return { key: `2026-12-${d}`, startMs: day(d), items };
  });
}

/** On Northwind's page (H6 b): its events only. */
export const northwindOnly = (x: DayItem) =>
  /Northwind/.test(x.title) || (/Jonas/.test(x.where) && x.title !== "Standup");

/** A week with nothing in it. */
export const emptyWeek = (): DayLineDay[] => agendaSample({ only: () => false });
