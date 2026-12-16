// HW-52 · Home's Month widget (W04, specs/home-widgets.md; the studio's
// `monthW` and `monthGrid` in studio-group5.js). The pure half: the month's
// weeks (Monday first, four to six of them), your own events by day, and the
// geometry that picks between dots, titles in the days and the side-by-side
// layout. The widget (features/dashboard/ui/widgets/month-*.tsx) only draws.
//
// Your own events are Today's (`shapeDayLine`): a teammate's calendar shown
// to you leaves the month, a meeting reached through two logins counts once,
// offered holds stay out. All-day events count too: they lead their day.

import { resolveAccountHues } from "./accounts";
import {
  type CalendarAccountModel,
  type CalendarEventModel,
  eventChipsInRange,
  eventHue,
} from "./events";
import type { CalendarHue } from "./hue";
import { addDays, localDayKey, parseDayKey, startOfLocalDay, type VisibleRange } from "./lens";
import { oneChipPerMeeting } from "./one-meeting";
import { splitTeammateEvents } from "./teammates";
import { type DayItem, shapeDayLine } from "./today";

/** A month: its year and its index (0 = January). */
export type MonthKey = { year: number; month: number };

export function monthOfDay(day: Date): MonthKey {
  return { year: day.getFullYear(), month: day.getMonth() };
}

/** The month `n` months on (back when negative). */
export function shiftMonth(m: MonthKey, n: number): MonthKey {
  const d = new Date(m.year, m.month + n, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/** Months from `a` to `b` (positive when `b` is later). */
export function monthsBetween(a: MonthKey, b: MonthKey): number {
  return (b.year - a.year) * 12 + (b.month - a.month);
}

/** The month a day key ("2026-12-16") falls in; null for a bad key. */
export function monthOfKey(key: string): MonthKey | null {
  const day = parseDayKey(key);
  return day ? monthOfDay(day) : null;
}

/**
 * How far Month steps from this month: the calendar's first read
 * (`defaultCalendarWindow`, 12 months back and 24 on, from today, not the 1st),
 * so its edge months are only part read: Month stops a month inside it. Past
 * that the events aren't loaded, so an empty month would lie.
 */
export const MONTH_STEPS = { back: 11, forward: 23 } as const;

/** Whether the arrow that way still has a month to show. */
export function canStepMonth(shown: MonthKey, current: MonthKey, dir: 1 | -1): boolean {
  const offset = monthsBetween(current, shown) + dir;
  return offset >= -MONTH_STEPS.back && offset <= MONTH_STEPS.forward;
}

/** "December 2026", in the device's language. */
export function monthLabel(m: MonthKey, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
    new Date(m.year, m.month, 1),
  );
}

/** The weekday heads, Monday first: "Mon" from 60 px a column, else "M". */
export function weekdayHeads(short: boolean, locale?: string): string[] {
  const f = new Intl.DateTimeFormat(locale, { weekday: short ? "short" : "narrow" });
  // 2 November 2026 is a Monday.
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2026, 10, 2 + i)));
}

export type MonthDay = {
  /** Its day key, "2026-12-16". */
  key: string;
  /** The day of its month, 1 to 31. */
  date: number;
  /** In the month shown; the days around it are the neighbours' (no marks, no click). */
  inMonth: boolean;
  /** Before today. */
  past: boolean;
  today: boolean;
};

/** The month's whole weeks, Monday first: four to six of them, as drawn. */
export function monthWeeks(m: MonthKey, todayKey: string): MonthDay[][] {
  const first = new Date(m.year, m.month, 1);
  const days = new Date(m.year, m.month + 1, 0).getDate();
  // Monday first: how many of the previous month's days lead the first week.
  const lead = (first.getDay() + 6) % 7;
  const count = Math.ceil((lead + days) / 7);
  const start = addDays(first, -lead);
  const weeks: MonthDay[][] = [];
  for (let w = 0; w < count; w++) {
    const week: MonthDay[] = [];
    for (let i = 0; i < 7; i++) {
      const day = addDays(start, w * 7 + i);
      const key = localDayKey(day);
      week.push({
        key,
        date: day.getDate(),
        inMonth: day.getMonth() === m.month,
        past: key < todayKey,
        today: key === todayKey,
      });
    }
    weeks.push(week);
  }
  return weeks;
}

/** One of your events on one day: what a busy mark counts and a day's title shows. */
export type MonthEvent = {
  /** Unique per day: the occurrence. */
  key: string;
  eventId: string;
  title: string;
  /** Its calendar's colour; null for focus time (your own work). */
  hue: CalendarHue | null;
  allDay: boolean;
  /** Its start (an all-day event's day). */
  startMs: number;
};

export type MonthInput = {
  events: readonly CalendarEventModel[];
  accounts: readonly CalendarAccountModel[];
  self: string | null;
  /** Teammates' calendars shown to you: their events leave the month. */
  shared?: readonly { calendarId: string }[];
};

export type MonthEvents = {
  /** Day key → your events that day: all-day first, then by start. */
  byDay: Map<string, MonthEvent[]>;
  /** You've connected a calendar of your own (Google, Outlook, CalDAV, a feed). */
  connected: boolean;
};

function liveAccountsOf(input: MonthInput): CalendarAccountModel[] {
  return input.accounts.filter(
    (a) => !a.deletedAt && (input.self === null || !a.ownerId || a.ownerId === input.self),
  );
}

/** Your own events on every day from `from` up to (not including) `to`. */
export function monthEvents(input: MonthInput, from: Date, to: Date): MonthEvents {
  const live = liveAccountsOf(input);
  const hues = resolveAccountHues(live);
  const { mine } = splitTeammateEvents(input.events, input.shared ?? [], input.self);
  const own = oneChipPerMeeting(mine, input.accounts, input.self);
  const startMs = startOfLocalDay(from).getTime();
  const endMs = startOfLocalDay(to).getTime();
  const range: VisibleRange = { view: "month", days: [], startMs, endMs };
  const { timed, allDay } = eventChipsInRange(own, range);
  const byDay = new Map<string, MonthEvent[]>();
  const add = (chips: typeof timed) => {
    for (const [key, list] of chips) {
      const kept = list
        .filter((c) => !c.held)
        .map((c) => ({
          key: c.occurrenceKey,
          eventId: c.eventId,
          title: c.title || "Untitled",
          hue: c.focus ? null : eventHue(c, hues),
          allDay: c.allDay,
          startMs: c.startMs,
        }));
      if (kept.length) byDay.set(key, [...(byDay.get(key) ?? []), ...kept]);
    }
  };
  add(allDay);
  add(timed);
  return { byDay, connected: live.some((a) => a.provider !== "moduo") };
}

/** The first and the last day (exclusive) the weeks cover. */
export function weeksSpan(weeks: readonly MonthDay[][]): { from: Date; to: Date } {
  const first = parseDayKey(weeks[0][0].key) ?? new Date();
  const lastWeek = weeks[weeks.length - 1];
  const last = parseDayKey(lastWeek[lastWeek.length - 1].key) ?? first;
  return { from: first, to: addDays(last, 1) };
}

/** One day's list, beside the month and in the expanded view. */
export type MonthDayList = {
  /** All-day events: they lead the day. */
  allDay: MonthEvent[];
  /** The timed events, Today's rows. */
  items: DayItem[];
};

/** One day's events, as Today's rows (`shapeDayLine` with no tasks) under its all-day ones. */
export function dayList(input: MonthInput, dayKey: string): MonthDayList {
  const day = parseDayKey(dayKey);
  if (!day) return { allDay: [], items: [] };
  const { byDay } = monthEvents(input, day, addDays(day, 1));
  const allDay = (byDay.get(dayKey) ?? []).filter((e) => e.allDay);
  const { items } = shapeDayLine({ ...input, tasks: [], now: day });
  return { allDay, items };
}

// ── Geometry (the studio's monthW / monthGrid) ─────────────────────────────

/** The weekday heads' row, px. */
export const MONTH_HEAD_H = 20;
/** Days show their events' titles from this big (px). */
export const TITLES_MIN = { width: 96, height: 64 } as const;
/** "Mon" rather than "M" from this wide a column (px). */
export const SHORT_HEADS_MIN = 60;
/** The gap between the month and the day beside it (px, `gap-10`). */
export const MONTH_SIDE_GAP = 40;
/** A day with titles: the number's line, then one line per title (px). */
const TITLE_TOP = 28;
const TITLE_LINE = 18;

export type MonthLayout = {
  /** Wider than 1.7 times its height: the day's events beside the month. */
  side: boolean;
  /** The month's own width and height (px). */
  grid: { width: number; height: number };
  /** The list beside it, px (0 when not side by side). */
  listWidth: number;
  /** One day's cell (px). */
  cell: { width: number; height: number };
  /** Days show their events' titles; else up to three dots. */
  titles: boolean;
  /** "Mon" heads; else "M". */
  shortHeads: boolean;
};

/** Which of Month's layouts the room inside the tile holds, for `weeks` weeks. */
export function monthLayout(room: { width: number; height: number }, weeks: number): MonthLayout {
  const side = room.width > room.height * 1.7;
  const gridWidth = side
    ? Math.min(Math.round(room.width * 0.6), Math.round(room.height * 1.9))
    : room.width;
  const cell = { width: gridWidth / 7, height: (room.height - MONTH_HEAD_H) / Math.max(1, weeks) };
  return {
    side,
    grid: { width: gridWidth, height: room.height },
    listWidth: side ? Math.max(0, room.width - gridWidth - MONTH_SIDE_GAP) : 0,
    cell,
    titles: cell.width >= TITLES_MIN.width && cell.height >= TITLES_MIN.height,
    shortHeads: cell.width >= SHORT_HEADS_MIN,
  };
}

/** A busy day's dots: one per event, three at most (H82 a). */
export function busyDots(count: number): number {
  return Math.min(3, count);
}

/**
 * The titles a day of `height` px shows of `count` events: all when they fit,
 * else one line fewer and "N more" (never "1 more").
 */
export function dayTitles(count: number, height: number): { shown: number; more: number } {
  const lines = Math.max(0, Math.floor((height - TITLE_TOP) / TITLE_LINE));
  const shown = count > lines ? Math.max(0, lines - 1) : count;
  return { shown, more: count - shown };
}

/** Where the title opens Calendar: today in this month, else the month's first day. */
export function monthAnchorKey(m: MonthKey, todayKey: string): string {
  const today = monthOfKey(todayKey);
  if (today && today.year === m.year && today.month === m.month) return todayKey;
  return localDayKey(new Date(m.year, m.month, 1));
}
