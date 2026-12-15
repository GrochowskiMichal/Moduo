// HW-13 — Up next (W02, specs/home-widgets.md): what's next, picked from what
// Today already shapes. No day of its own: the meetings are `shapeDayLine`'s
// items (features/calendar/today.ts) and the next task is the head of the
// Focus line-up (`focusRows`, features/tasks/home.ts). Pure; the widget asks
// it again each minute with the same shapes.
//
//   1. a meeting on now (the one that started last), with the minutes it has left;
//   2. else the next meeting today, with its countdown; Join from 15 minutes before;
//   3. else (no meeting left today) the Focus line-up's next open task, with Start;
//   4. else nothing.
//
// Personal events and your own work (focus time, task blocks, tasks due at a
// time) are never the next thing: the studio's frame is the next meeting.

import { type FocusRow, spokenDuration } from "../tasks/home";
import { canJoin, type DayItem, dayItemLive, dayItemOver, nextMeeting } from "./today";

const MINUTE = 60_000;

export type UpNextThing =
  | {
      kind: "meeting";
      item: DayItem;
      /** On now. */
      live: boolean;
      /** Join shows: a link, and on now or within 15 minutes. */
      joinable: boolean;
      /** What's on after it today, for a wide tile's "Later" (no tasks due at a time). */
      later: DayItem[];
    }
  | { kind: "task"; row: FocusRow }
  | { kind: "none" };

/** The meeting on now that started last; null when none is on. */
function liveMeeting(items: readonly DayItem[], nowMs: number): DayItem | null {
  let found: DayItem | null = null;
  for (const item of items) {
    if (item.kind !== "meeting" || !dayItemLive(item, nowMs)) continue;
    if (!found || item.startMs >= found.startMs) found = item;
  }
  return found;
}

/** What's next: a meeting on now, the next meeting, the next task, or nothing. */
export function upNextThing(input: {
  /** Today's items (`shapeDayLine`). */
  items: readonly DayItem[];
  /** The Focus line-up's rows (`focusRows`); a row checked off this visit is skipped. */
  tasks: readonly FocusRow[];
  nowMs: number;
}): UpNextThing {
  const { items, nowMs } = input;
  const live = liveMeeting(items, nowMs);
  const item = live ?? nextMeeting(items, nowMs);
  if (item) {
    const later = items.filter(
      (i) => i !== item && i.kind !== "task" && i.startMs > item.startMs && !dayItemOver(i, nowMs),
    );
    return { kind: "meeting", item, live: live !== null, joinable: canJoin(item, nowMs), later };
  }
  const row = input.tasks.find((r) => !r.done);
  return row ? { kind: "task", row } : { kind: "none" };
}

/**
 * The countdown's words: "In 50 min", "In 5 h 20 min"; on now "Now, 18 min
 * left", or "18 min left" in a narrow tile (the dot beside it says now).
 */
export function upNextLabel(item: DayItem, nowMs: number, opts: { short?: boolean } = {}): string {
  if (item.endMs !== null && dayItemLive(item, nowMs)) {
    const left = `${spokenDuration(Math.ceil((item.endMs - nowMs) / MINUTE))} left`;
    return opts.short ? left : `Now, ${left}`;
  }
  const mins = Math.max(1, Math.ceil((item.startMs - nowMs) / MINUTE));
  return `In ${spokenDuration(mins)}`;
}
