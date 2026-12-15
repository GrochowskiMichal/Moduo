// HW-42 — Countdown (W46, studio-group4.js `countW`): the pure half. Its
// config, what it counts to (a date, or an item: an event or a task's due
// date), the days left in the person's calendar, and the layout each face takes
// in a room. The body (ui/widgets/countdown-widget.tsx) measures text and
// draws; this decides. It counts whole days, so the tile redraws only when the
// day changes (no seconds, no ticking).
//
// Config keys (all optional; a saved tile from before HW-42 keeps working):
//   countdownMode      "date" | "item": which the settings show (an item reads
//                      Calendar and the task store, a date reads nothing)
//   countdownTitle     what a date counts to ("Lisbon trip")
//   countdownOn        the date, "YYYY-MM-DD" (HW-42 writes this)
//   countdownTargetIso the date as an instant (DB-6 wrote this; read as its day)
//   countdownItem      { kind: "event" | "task", id, title, on }: the item, with
//                      its title and day when it was picked, drawn while the
//                      item's source has no answer yet
//   countdownSetOn     the day it was set: Days and Ring count from it

import { isOpenTask } from "@contracts/vocabularies";

import type { CalendarEventModel, EventChip } from "@/features/calendar/events";
import { eventChipsInRange } from "@/features/calendar/events";
import { localDayKey, type VisibleRange } from "@/features/calendar/lens";
import { splitTeammateEvents } from "@/features/calendar/teammates";
import {
  CALENDAR_WINDOW_FUTURE_MONTHS,
  CALENDAR_WINDOW_PAST_MONTHS,
} from "@/features/calendar/window";
import type { Task } from "@/features/tasks/model";
import { zonedDay } from "@/lib/zoned-time";

import { type CountdownItemKind, readCountdownItemRef } from "./countdown-needs";
import { clockDateLong, type ClockDateOrder, clockDateShort, type Room } from "./faces/clock";

// ── Days ───────────────────────────────────────────────────────────────────

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A "YYYY-MM-DD" day as a day number (days since 1970-01-01); null if it isn't one. */
export function dayNumber(key: string): number | null {
  const m = DAY_KEY.exec(key);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(ms) ? null : Math.round(ms / 86_400_000);
}

/** Days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number | null {
  const a = dayNumber(from);
  const b = dayNumber(to);
  return a === null || b === null ? null : b - a;
}

// ── Config ─────────────────────────────────────────────────────────────────

export type { CountdownItemKind };

export interface CountdownItem {
  kind: CountdownItemKind;
  id: string;
  /** Its title when picked. */
  title: string;
  /** Its day when picked ("YYYY-MM-DD"). */
  on: string;
}

export type CountdownMode = "date" | "item";

export interface CountdownConfig {
  mode: CountdownMode;
  /** What a date counts to; "" when unnamed. */
  title: string;
  /** The date's day, or null when there's none. */
  on: string | null;
  item: CountdownItem | null;
  /** The day it was set, or null (saved before HW-42). */
  setOn: string | null;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function readItem(v: unknown): CountdownItem | null {
  const ref = readCountdownItemRef(v);
  if (!ref) return null;
  const o = v as Record<string, unknown>;
  const on = str(o.on);
  if (dayNumber(on) === null) return null;
  return { ...ref, title: str(o.title), on };
}

/**
 * The countdown's settings from its config, in `zone` (Time & region's): an
 * old tile's `countdownTargetIso` counts to the day that instant falls on.
 */
export function readCountdownConfig(
  config: Record<string, unknown>,
  zone: string,
): CountdownConfig {
  const item = readItem(config.countdownItem);
  let on: string | null =
    dayNumber(str(config.countdownOn)) === null ? null : str(config.countdownOn);
  if (on === null) {
    const iso = str(config.countdownTargetIso);
    const at = iso ? new Date(iso) : null;
    if (at && !Number.isNaN(at.getTime())) on = zonedDay(at, zone);
  }
  const mode: CountdownMode =
    config.countdownMode === "item" || (config.countdownMode !== "date" && item && !on)
      ? "item"
      : "date";
  const setOn = dayNumber(str(config.countdownSetOn)) === null ? null : str(config.countdownSetOn);
  return { mode, title: str(config.countdownTitle).trim(), on, item, setOn };
}

/** The patch that counts to a day (and stamps today as the day it was set). */
export function dayPatch(on: string, today: string): Record<string, unknown> {
  return { countdownMode: "date", countdownOn: on, countdownSetOn: today };
}

/** The patch that counts to an item (and stamps today as the day it was set). */
export function itemPatch(item: CountdownItem, today: string): Record<string, unknown> {
  return { countdownMode: "item", countdownItem: item, countdownSetOn: today };
}

// ── Items ──────────────────────────────────────────────────────────────────

/** How far ahead the item picker looks: a year. */
export const ITEM_HORIZON_DAYS = 366;

/** A thing a countdown can count to. */
export interface CountdownChoice {
  kind: CountdownItemKind;
  id: string;
  title: string;
  on: string;
}

/** The day a task is due on. */
function taskDay(task: Pick<Task, "dueOn" | "dueDate">, zone: string): string | null {
  if (task.dueOn && dayNumber(task.dueOn) !== null) return task.dueOn;
  if (!task.dueDate) return null;
  const at = new Date(task.dueDate);
  return Number.isNaN(at.getTime()) ? null : zonedDay(at, zone);
}

/**
 * A chip's day, when it's still ahead: a timed occurrence from now on, an
 * all-day one from today (by its own start, so an ongoing one is over).
 */
function chipDay(chip: EventChip, start: number, zone: string, nowMs: number): string | null {
  const on = chip.allDay
    ? localDayKey(new Date(chip.startMs))
    : zonedDay(new Date(chip.startMs), zone);
  const day = dayNumber(on);
  if (day === null || day < start) return null;
  return chip.allDay || chip.startMs >= nowMs ? on : null;
}

/** An event's next occurrence from today on, as a choice (a series: its next one). */
function eventChoices(
  events: readonly CalendarEventModel[],
  today: string,
  zone: string,
  nowMs: number,
): CountdownChoice[] {
  const start = dayNumber(today);
  if (start === null) return [];
  // Chip expansion reads only the span; `view` and `days` are for drawing a view.
  const range: VisibleRange = {
    view: "month",
    days: [],
    startMs: nowMs - 86_400_000,
    endMs: nowMs + ITEM_HORIZON_DAYS * 86_400_000,
  };
  const ids = new Set(events.filter((e) => (e.kind ?? "event") === "event").map((e) => e.id));
  const chips = eventChipsInRange([...events], range, () => false);
  const first = new Map<string, CountdownChoice & { startMs: number }>();
  for (const chip of [...chips.timed.values(), ...chips.allDay.values()].flat()) {
    const on = ids.has(chip.eventId) ? chipDay(chip, start, zone, nowMs) : null;
    const seen = first.get(chip.eventId);
    if (on === null || (seen && seen.startMs <= chip.startMs)) continue;
    first.set(chip.eventId, {
      kind: "event",
      id: chip.eventId,
      title: chip.title,
      on,
      startMs: chip.startMs,
    });
  }
  return [...first.values()]
    .sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title))
    .map(({ startMs: _s, ...choice }) => choice);
}

/** Open tasks due from today on, soonest first. */
function taskChoices(tasks: readonly Task[], today: string, zone: string): CountdownChoice[] {
  const start = dayNumber(today);
  if (start === null) return [];
  const out: CountdownChoice[] = [];
  for (const t of tasks) {
    if (t.deletedAt || !isOpenTask(t)) continue;
    const on = taskDay(t, zone);
    const day = on ? dayNumber(on) : null;
    if (on === null || day === null || day < start || day > start + ITEM_HORIZON_DAYS) continue;
    out.push({ kind: "task", id: t.id, title: t.title, on });
  }
  return out.sort((a, b) => a.on.localeCompare(b.on) || a.title.localeCompare(b.title));
}

/**
 * What the item picker offers: your own coming events (bookings among them;
 * teammates' calendars shown to you stay out, as on Today) and open tasks
 * with a due date.
 */
export function countdownChoices(input: {
  events: readonly CalendarEventModel[];
  /** Teammates' calendars shown to you. */
  shared?: readonly { calendarId: string }[];
  self?: string | null;
  tasks: readonly Task[];
  today: string;
  zone: string;
  nowMs: number;
}): { events: CountdownChoice[]; tasks: CountdownChoice[] } {
  const { mine } = splitTeammateEvents(input.events, input.shared ?? [], input.self ?? null);
  return {
    events: eventChoices(mine, input.today, input.zone, input.nowMs),
    tasks: taskChoices(input.tasks, input.today, input.zone),
  };
}

// ── What it counts to ──────────────────────────────────────────────────────

/** What the tile counts to, resolved. */
export type CountdownTarget =
  | { state: "unset" }
  /** Its item's source answered and the item isn't there (deleted, or no longer yours to see). */
  | { state: "gone"; kind: CountdownItemKind }
  | { state: "set"; what: string; on: string; kind: CountdownItemKind | null };

/** An item source's answer, as the target needs it. */
export interface ItemSource<T> {
  items: readonly T[];
  /** Answered: its items are complete, so an absent item is gone. */
  answered: boolean;
}

/** Home's calendar read reaches this far around today (`calendar/window.ts`), less a margin. */
const EVENTS_READ_PAST_DAYS = CALENDAR_WINDOW_PAST_MONTHS * 30 - 7;
const EVENTS_READ_AHEAD_DAYS = CALENDAR_WINDOW_FUTURE_MONTHS * 30 - 7;

/** Whether Home's calendar read covers a day: outside it, a one-off event isn't read at all. */
function eventDayRead(on: string, today: string): boolean {
  const day = daysBetween(today, on);
  return day !== null && day >= -EVENTS_READ_PAST_DAYS && day <= EVENTS_READ_AHEAD_DAYS;
}

function eventTarget(
  item: CountdownItem,
  events: ItemSource<CalendarEventModel>,
  zone: string,
  today: string,
): CountdownTarget {
  const ev = events.items.find((e) => e.id === item.id);
  if (ev && !ev.deletedAt && ev.status !== "cancelled") {
    // A series keeps the occurrence it was picked for; a single event follows its moves.
    let on = item.on;
    if (!ev.rrule) {
      on = ev.allDay ? localDayKey(new Date(ev.startsAt)) : zonedDay(new Date(ev.startsAt), zone);
    }
    return { state: "set", what: ev.title || item.title, on, kind: "event" };
  }
  // Gone only when the read is whole and covers its day (a year on, a Since
  // to a one-off event falls out of the read without being gone).
  if (events.answered && eventDayRead(item.on, today)) return { state: "gone", kind: "event" };
  return { state: "set", what: item.title, on: item.on, kind: "event" };
}

function taskTarget(item: CountdownItem, tasks: ItemSource<Task>, zone: string): CountdownTarget {
  const task = tasks.items.find((t) => t.id === item.id);
  if (task && !task.deletedAt) {
    const on = taskDay(task, zone) ?? item.on;
    return { state: "set", what: task.title || item.title, on, kind: "task" };
  }
  if (tasks.answered) return { state: "gone", kind: "task" };
  return { state: "set", what: item.title, on: item.on, kind: "task" };
}

/**
 * What the countdown counts to now. A date counts to its day. An item counts
 * to its live day and title (a moved event moves the count); while its source
 * has no whole answer (loading, failed, cut at its ceiling, the device copy)
 * it counts to the day it had when picked; once its source answers without
 * it, it's gone.
 */
export function countdownTarget(
  cfg: CountdownConfig,
  sources: {
    events: ItemSource<CalendarEventModel>;
    tasks: ItemSource<Task>;
    zone: string;
    today: string;
  },
): CountdownTarget {
  if (cfg.mode === "date") {
    return cfg.on ? { state: "set", what: cfg.title, on: cfg.on, kind: null } : { state: "unset" };
  }
  const item = cfg.item;
  if (!item) return { state: "unset" };
  return item.kind === "event"
    ? eventTarget(item, sources.events, sources.zone, sources.today)
    : taskTarget(item, sources.tasks, sources.zone);
}

// ── The count ──────────────────────────────────────────────────────────────

export type CountdownFaceKey = "number" | "days" | "ring" | "since";

/**
 * What a face draws:
 *   ahead   days to go (the face's own drawing)
 *   today   the day itself: "Today"
 *   passed  it says so quietly, with Count up or Remove (H77 a), on every
 *           face but Since
 *   since   counting up from a day that passed (the Since face)
 */
export type CountdownPhase = "ahead" | "today" | "passed" | "since";

export interface CountdownCount {
  phase: CountdownPhase;
  /** Days to go (ahead), or days since (passed, since); 0 on the day. */
  days: number;
  /** Days from the day it was set to its day, at least 1 (Days and Ring). */
  total: number;
  /** Of those, the days gone. */
  gone: number;
  /** The face to draw: Since before its day draws Number (there is nothing to count up yet). */
  face: CountdownFaceKey;
}

/** Without a day it was set (a tile from before HW-42), Days and Ring count from 30 days before. */
export const FALLBACK_SPAN_DAYS = 30;

export function countdownCount(input: {
  on: string;
  today: string;
  setOn: string | null;
  face: string;
}): CountdownCount | null {
  const target = dayNumber(input.on);
  const today = dayNumber(input.today);
  if (target === null || today === null) return null;
  const left = target - today;
  const face: CountdownFaceKey =
    input.face === "days" || input.face === "ring" || input.face === "since"
      ? input.face
      : "number";
  const set = input.setOn ? dayNumber(input.setOn) : null;
  const from = Math.min(set ?? target - FALLBACK_SPAN_DAYS, today, target - 1);
  const total = Math.max(1, target - from);
  const gone = Math.min(total, Math.max(0, total - left));
  if (left === 0) return { phase: "today", days: 0, total, gone, face };
  if (left > 0) {
    return { phase: "ahead", days: left, total, gone, face: face === "since" ? "number" : face };
  }
  return { phase: face === "since" ? "since" : "passed", days: -left, total, gone: total, face };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The unset state's words (the studio's `countW`). */
export const COUNTDOWN_UNSET = "Count down to a date or an item";
/** An item it counted to that its source no longer has (deleted, or no longer yours to see). */
export const COUNTDOWN_GONE: Record<CountdownItemKind, string> = {
  event: "Can't find this event",
  task: "Can't find this task",
};

/** A day's words in the person's order: "Sunday 27 December", "Sun 27 Dec", "Sun", "27 Dec". */
export function dayWords(on: string, order: ClockDateOrder) {
  const at = new Date(`${on}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", weekday: "short" }).format(
    at,
  );
  const parts = new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    long: clockDateLong(at, "UTC", order),
    short: clockDateShort(at, "UTC", order),
    weekday,
    date:
      order === "day_month" ? `${part("day")} ${part("month")}` : `${part("month")} ${part("day")}`,
  };
}

/** The word with a count: "day" or "days". */
export function dayWord(n: number): string {
  return plural(n, "day", "days");
}

/** "Passed 2 days ago", "Passed yesterday"; narrow: "Passed Sat", or "Passed 12 Dec" past a week. */
export function passedLabel(
  days: number,
  narrow: boolean,
  shortDay: { weekday: string; date: string },
): string {
  if (!narrow) return days === 1 ? "Passed yesterday" : `Passed ${days} days ago`;
  return `Passed ${days < 7 ? shortDay.weekday : shortDay.date}`;
}

/** Since's words under the number: "days since Lisbon trip". */
export function sinceLabel(days: number, what: string): string {
  const unit = plural(days, "day since", "days since");
  return what ? `${unit} ${what}` : unit;
}

/** Days' words under the number: "days to". */
export function daysToLabel(days: number): string {
  return plural(days, "day to", "days to");
}

// ── Layouts ────────────────────────────────────────────────────────────────

/** From this wide (inside the padding) Number lays out side by side (`countW`). */
export const WIDE_FROM = 300;
/** Passed's buttons from this room (`countW`: 200 × 120). */
export const PASSED_BUTTONS = { width: 200, height: 120 } as const;
/** Set up shows from this wide (`countW`). */
export const SET_UP_FROM = 160;

export interface DaysGrid {
  cols: number;
  rows: number;
  /** The pitch between dot centres, px. */
  pitch: number;
  /** A dot's diameter, px. */
  dot: number;
  /** How many days the grid shows: when every day won't fit, a row gone, today and those ahead. */
  shown: number;
  /** The first shown day's index among all `total`. */
  offset: number;
}

/** The smallest pitch the dots take: below it the grid shows the last days that fit. */
export const MIN_DOT_PITCH = 6;

/**
 * Days: one dot a day since it was set, as large as the room allows (`countW`'s
 * "days"). With more days than fit, it shows a row of days gone, today, and
 * as many days ahead as fit.
 */
export function daysGrid(room: Room, total: number, gone = 0): DaysGrid {
  const capH = 44;
  const gw = room.width;
  const gh = Math.max(0, room.height - capH - 8);
  const fit = (n: number) => {
    let best = { p: 0, cols: Math.min(5, n), rows: 1 };
    for (let cols = Math.min(5, n); cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const p = Math.min(gw / cols, gh / rows);
      if (p > best.p) best = { p, cols, rows };
    }
    return best;
  };
  let shown = Math.max(1, total);
  let best = fit(shown);
  if (best.p < MIN_DOT_PITCH) {
    const cols = Math.max(1, Math.floor(gw / MIN_DOT_PITCH));
    const rows = Math.max(1, Math.floor(gh / MIN_DOT_PITCH));
    shown = Math.min(shown, cols * rows);
    best = fit(shown);
  }
  const pitch = Math.min(best.p, 26);
  return {
    cols: best.cols,
    rows: best.rows,
    pitch,
    dot: Math.max(4, pitch * 0.62),
    shown,
    offset: Math.max(0, Math.min(total - shown, gone - best.cols)),
  };
}

export interface RingLayout {
  /** The ring's diameter, px. */
  size: number;
  /** Wider than 1.6 × its height: the words go beside the ring. */
  wide: boolean;
  stroke: number;
  /** "days" under the number, from 110 px. */
  unit: boolean;
  /** Not wide: what it counts to under the ring, when 22 px are left. */
  caption: boolean;
}

/** Ring: the share of time gone since it was set (`countW`'s "ring"). */
export function ringLayout(room: Room): RingLayout {
  const { width: w, height: h } = room;
  const wide = w > h * 1.6;
  const size = Math.max(
    0,
    Math.floor(wide ? h : Math.min(w, h - (h - Math.min(w, h) >= 22 ? 22 : 0))),
  );
  return {
    size,
    wide,
    stroke: Math.max(4, size * 0.05),
    unit: size >= 110,
    caption: !wide && h - size >= 22,
  };
}
