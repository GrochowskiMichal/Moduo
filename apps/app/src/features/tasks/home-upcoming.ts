// HW-50 — Home's Upcoming widget (W48, studio-group5.js `upcomingW`): your
// scheduled and due tasks for the next days, by day. Pure: no React, no IO.
//
// One answer to "what's coming": Tasks' Upcoming decides who's in it
// (`inUpcoming`, `inCoverage`) and the order (`orderUpcoming`); its day
// groups are Tasks' own (`upcomingGroupOf`) for the next 7 days, and the
// expanded view's 14 days only split Later further. Home writes its own words:
// the days as "Wed 16 Dec" (the studio's, no "·"), and a row's "when" is the
// time inside a day, the days late in Earlier, the date in Later. Rows are
// Home's task row (`homeTaskRow`: project, its hue, the estimate), so Focus,
// View and Upcoming read the same.

import { isOpenTask } from "@contracts/vocabularies";

import { dayOffset, formatDate, formatTime } from "../../lib/time-format";
import { rowDateOf } from "./helpers";
import { type FocusRow, homeTaskRow } from "./home";
import type { Bucket, Task } from "./model";
import {
  inCoverage,
  inUpcoming,
  orderUpcoming,
  placedOnSession,
  type UpcomingCoverage,
  upcomingGroupOf,
} from "./upcoming";

/** How many days the widget names one by one before Later: the tile's 7, or 14 (the expanded view). */
export const UPCOMING_SPANS = [7, 14] as const;
export type UpcomingSpan = (typeof UPCOMING_SPANS)[number];

/** One day of the widget, with its rows. */
export type UpcomingDay = {
  /** "earlier", "today", "tomorrow", "day2"…"day13", "later". */
  key: string;
  /** "Earlier", "Today", "Tomorrow", "Wed 16 Dec", "Later". */
  label: string;
  /** Earlier: every row in it is late (its "when" takes the warning colour). */
  late: boolean;
  rows: FocusRow[];
};

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "short" });

/** A day's key from its distance from today, `span` days named one by one. */
function keyOf(offset: number, span: UpcomingSpan): string {
  if (offset < 0) return "earlier";
  if (offset === 0) return "today";
  if (offset === 1) return "tomorrow";
  return offset < span ? `day${offset}` : "later";
}

/** A day's label: "Earlier", "Today", "Tomorrow", "Wed 16 Dec" (the person's date order), "Later". */
function labelOf(key: string, offset: number, now: Date): string {
  if (key === "earlier") return "Earlier";
  if (key === "today") return "Today";
  if (key === "tomorrow") return "Tomorrow";
  if (key === "later") return "Later";
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return `${WEEKDAY.format(day)} ${formatDate(day, now)}`;
}

/** The moment a row's date stands for when it has a time: its session's start, else its due time. */
function timeOf(task: Task): Date | null {
  if (placedOnSession(task) && task.scheduledAt) return new Date(task.scheduledAt);
  if (!task.dueDate || !task.dueTime) return null;
  const [h, m] = task.dueTime.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const d = new Date(task.dueDate);
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d;
}

/**
 * A row's "when": inside a day the time ("14:00"), nothing when untimed;
 * in Earlier how late, "2 days" with `late` (drawn "2 days late"); in Later
 * the date ("4 Jan"). A done row checked here keeps its day's words.
 */
function whenOf(
  task: Task,
  key: string,
  at: Date,
  now: Date,
): { when: string | null; late: boolean } {
  if (key === "earlier") {
    const days = Math.max(1, -dayOffset(at, now));
    return { when: `${days} ${days === 1 ? "day" : "days"}`, late: true };
  }
  if (key === "later") return { when: formatDate(at, now), late: false };
  const time = timeOf(task);
  return { when: time ? formatTime(time) : null, late: false };
}

/**
 * The widget's days, in order, only the ones with work in them: Earlier,
 * Today, Tomorrow, then each day by name up to `span` (7: Tasks' own
 * groups), then Later. Open tasks in Upcoming's coverage, in Upcoming's
 * order. A task checked off on Home this visit (`checked`) stays in its day,
 * struck through (H27 a), late ones included, until the person leaves.
 */
export function upcomingDays(input: {
  tasks: readonly Task[];
  buckets: readonly Bucket[];
  coverage: UpcomingCoverage;
  now: Date;
  /** Tasks checked off on Home this visit, by the row they were on. */
  checked?: ReadonlyMap<string, number>;
  span?: UpcomingSpan;
}): UpcomingDay[] {
  const { now, coverage } = input;
  const span = input.span ?? 7;
  const checked = input.checked ?? new Map<string, number>();
  const keep = (t: Task) =>
    checked.has(t.id)
      ? !t.deletedAt && rowDateOf(t) !== null && inCoverage(t, coverage)
      : isOpenTask(t) && inUpcoming(t, coverage, now);
  const rank = new Map(input.buckets.map((b, i) => [b.id, i]));
  const ordered = orderUpcoming(
    input.tasks.filter(keep),
    (id) => rank.get(id) ?? Number.MAX_SAFE_INTEGER,
  );
  const bucketOf = new Map(input.buckets.map((b) => [b.id, b]));
  // Upcoming's order is by day first, so the days come in order.
  const days = new Map<string, UpcomingDay>();
  for (const task of ordered) {
    const at = rowDateOf(task);
    if (!at) continue;
    const offset = dayOffset(at, now);
    // Tasks' own groups for its 7 days; 14 only names the days Later holds.
    const key = offset < 7 ? upcomingGroupOf(task, now) : keyOf(offset, span);
    let day = days.get(key);
    if (!day) {
      day = { key, label: labelOf(key, offset, now), late: key === "earlier", rows: [] };
      days.set(key, day);
    }
    const row = homeTaskRow(task, bucketOf, now, checked.has(task.id) && !isOpenTask(task));
    day.rows.push({ ...row, ...whenOf(task, key, at, now) });
  }
  return [...days.values()];
}
