// HW-51 — Home's Agenda (W03, specs/home-widgets.md; studio-group5.js
// `agendaW`): the next seven days of your calendar, from now, by day. Shaped
// by Today's own day line over several days (`shapeDayLines`), so the two
// widgets read the same rows: your own events and work sessions, no tasks due
// at a time (Agenda is events), and all-day events leading their day. What's
// over and the days left empty are asked of `now` here, per render, so the
// tile re-asks every minute without shaping the week again.

import { formatDayHeading } from "@/lib/time-format";

import {
  type DayItem,
  dayItemOver,
  type DayLineDay,
  type DayLineInput,
  type DayLines,
  type DayLinesOptions,
  shapeDayLines,
} from "./today";

/** How many days Agenda covers, today included. */
export const AGENDA_DAYS = 7;

/** Agenda's shape of the day line: a week, all-day events in, due tasks out. */
export const AGENDA_LINE: Readonly<DayLinesOptions> = {
  days: AGENDA_DAYS,
  allDay: true,
  due: false,
};

/** Agenda's week for `self`, what's over included (`agendaDays` drops it). */
export function shapeAgenda(input: DayLineInput): DayLines {
  return shapeDayLines(input, AGENDA_LINE);
}

/** One day on the Agenda tile. */
export type AgendaDay = {
  /** The day's local date key, YYYY-MM-DD. */
  key: string;
  /** "Today", "Tomorrow", "Wed 16 Dec". */
  label: string;
  /** Today's group: its times count down to now. */
  today: boolean;
  /** What's left of the day, all-day events first. */
  items: DayItem[];
};

/**
 * The days to draw at `nowMs`: what's over drops off (today's past meetings;
 * the expanded view keeps them), and a day with nothing left goes.
 */
export function agendaDays(
  days: readonly DayLineDay[],
  nowMs: number,
  opts: { keepOver?: boolean } = {},
): AgendaDay[] {
  const now = new Date(nowMs);
  const out: AgendaDay[] = [];
  for (const [i, day] of days.entries()) {
    const items = opts.keepOver ? day.items : day.items.filter((x) => !dayItemOver(x, nowMs));
    if (items.length === 0) continue;
    out.push({ key: day.key, label: formatDayHeading(day.startMs, now), today: i === 0, items });
  }
  return out;
}

/**
 * The wide tile's left column (H56 a): from the first day drawn, the next
 * meeting that hasn't started (today), else its first meeting, else its
 * first timed item, else its first item (a day of all-day events).
 */
export function agendaNext(first: AgendaDay, nowMs: number): DayItem | null {
  const timed = first.items.filter((x) => !x.allDay);
  const meetings = timed.filter((x) => x.kind === "meeting");
  return (
    (first.today ? meetings.find((x) => x.startMs > nowMs) : undefined) ??
    meetings[0] ??
    timed[0] ??
    first.items[0] ??
    null
  );
}

/** The days without `item` (the left column holds it), empty days dropped. */
export function withoutItem(days: readonly AgendaDay[], item: DayItem): AgendaDay[] {
  return days
    .map((d) => ({ ...d, items: d.items.filter((x) => x.key !== item.key) }))
    .filter((d) => d.items.length > 0);
}
