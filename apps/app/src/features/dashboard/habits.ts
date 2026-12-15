// DB-7 — pure habit logic (streaks, checks, ordering). No React/runtime, so it's
// unit-testable; the widget + runtime handle IO. Checks are local-date strings
// ('YYYY-MM-DD') so "today" is calendar-local, never UTC-shifted.
//
// HW-44 — the shaper for W47 Habits (studio-group4.js `habitsW`): each habit
// as its row (ticked today, the streak, the last six days, the last four
// weeks). Drawn marks replace the emoji: a saved emoji is kept, never shown,
// and new habits save none.

import type { HabitRow } from "@/lib/runtime.types";

/** Shift a 'YYYY-MM-DD' key by `delta` days (local, DST-safe — date-only math). */
export function addDays(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1);
  date.setDate(date.getDate() + delta);
  const yy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function isChecked(checks: readonly string[], dateKey: string): boolean {
  return checks.includes(dateKey);
}

/** Toggle a date in a checks array; returns a new de-duped, sorted array. */
export function toggleCheck(checks: readonly string[], dateKey: string): string[] {
  const set = new Set(checks);
  if (set.has(dateKey)) set.delete(dateKey);
  else set.add(dateKey);
  return [...set].sort();
}

/**
 * Consecutive-day streak counting back from `today`. If today is checked the run
 * includes it; if not, the run counts back from yesterday (an as-yet-unchecked
 * today doesn't zero an active streak). Returns 0 when neither is checked.
 */
export function computeStreak(checks: readonly string[], today: string): number {
  const set = new Set(checks);
  let cursor = today;
  if (!set.has(cursor)) {
    cursor = addDays(today, -1);
    if (!set.has(cursor)) return 0;
  }
  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/** The last `n` date keys ending at `today`, oldest→newest (for a mini week grid). */
export function recentDays(today: string, n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDays(today, -i));
  return out;
}

/** Sort habits by their fractional `position`, then creation as a tiebreak. */
export function sortHabits(habits: readonly HabitRow[]): HabitRow[] {
  return [...habits].sort(
    (a, b) => a.position.localeCompare(b.position) || a.createdAt.localeCompare(b.createdAt),
  );
}

/**
 * The end `position` for a new habit appended after the current set — always
 * `a<maxSuffix+1>`, so it's collision-free even after removals (a count-based
 * key would reuse a freed suffix). Legacy/empty positions count as -1.
 */
export function nextPosition(habits: readonly HabitRow[]): string {
  let maxN = -1;
  for (const habit of habits) {
    const match = /^a(\d+)$/.exec(habit.position);
    if (match) maxN = Math.max(maxN, Number(match[1]));
  }
  return `a${String(maxN + 1).padStart(4, "0")}`;
}

/** Days the expanded view draws: the last four weeks, today last. */
export const HABIT_WEEKS_DAYS = 28;
/** Days before today the tile draws as dots, from 320 px wide. */
export const HABIT_DOT_DAYS = 6;

/** One habit as Home draws it. */
export interface HabitView {
  id: string;
  name: string;
  /** Ticked today. */
  done: boolean;
  /** Days in a row, counting today when ticked, else from yesterday. */
  streak: number;
  /** The six days before today, oldest first: ticked or not. */
  recent: boolean[];
  /** The last four weeks, oldest first, today last. */
  weeks: boolean[];
}

/**
 * The habits in their order, each shaped for its row. `checksOf` gives a
 * habit's checks (an unsaved tick wins over the server's); `hidden` leaves out
 * habits being removed.
 */
export function shapeHabits(
  habits: readonly HabitRow[],
  today: string,
  opts: {
    checksOf?: (habit: HabitRow) => readonly string[];
    hidden?: ReadonlySet<string>;
  } = {},
): HabitView[] {
  const recentKeys = recentDays(addDays(today, -1), HABIT_DOT_DAYS);
  const weekKeys = recentDays(today, HABIT_WEEKS_DAYS);
  return sortHabits(habits)
    .filter((habit) => !opts.hidden?.has(habit.id))
    .map((habit) => {
      const checks = opts.checksOf?.(habit) ?? habit.checks;
      const set = new Set(checks);
      return {
        id: habit.id,
        name: habit.name,
        done: set.has(today),
        streak: computeStreak(checks, today),
        recent: recentKeys.map((key) => set.has(key)),
        weeks: weekKeys.map((key) => set.has(key)),
      };
    });
}

/**
 * The streak's words. Wide: "9 days", "1 day"; narrow: "9". No streak says
 * nothing on the tile and "None" in the expanded view.
 */
export function streakLabel(streak: number, form: "wide" | "narrow" | "expanded"): string {
  if (streak <= 0) return form === "expanded" ? "None" : "";
  if (form === "narrow") return String(streak);
  return streak === 1 ? "1 day" : `${streak} days`;
}

/** The weekday's letter for a date key ("M", "T"), in English as the app is. */
export function dayLetter(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1);
  return new Intl.DateTimeFormat("en", { weekday: "narrow" }).format(date);
}

/** The letters over the tile's dots: the six days before today, oldest first. */
export function recentDayLetters(today: string): string[] {
  return recentDays(addDays(today, -1), HABIT_DOT_DAYS).map(dayLetter);
}
