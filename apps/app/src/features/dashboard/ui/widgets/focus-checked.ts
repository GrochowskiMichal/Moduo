// HW-10 — what a Focus tile checked off this visit (H27 a): the row stays in
// its place, struck through, until you leave Home; unticking it is the Undo.
// One set per widget, shared by its tile and its expanded box, kept while any
// of them is on screen (Home's pager keeps other pages mounted, so turning a
// page keeps it) and dropped when the last one goes.

import { useEffect, useSyncExternalStore } from "react";

type Checked = {
  /** Each checked task's row index when it was checked. */
  rows: ReadonlyMap<string, number>;
  /** Each one's Undo (the toast's), for an untick. */
  undo: Map<string, () => void>;
  /** Unticked before the check-off was sent: its Undo runs when it arrives. */
  waiting: Set<string>;
  /** Unticked: leaves the set once the line-up has it back. */
  unticked: Set<string>;
};

const EMPTY: ReadonlyMap<string, number> = new Map();
const sets = new Map<string, Checked>();
const holders = new Map<string, number>();
const listeners = new Set<() => void>();

const emit = () => {
  for (const l of listeners) l();
};

function setOf(widgetId: string): Checked {
  let set = sets.get(widgetId);
  if (!set) {
    set = { rows: EMPTY, undo: new Map(), waiting: new Set(), unticked: new Set() };
    sets.set(widgetId, set);
  }
  return set;
}

/** Mark a task checked at its row (its Undo comes once the check-off is sent). */
export function markChecked(widgetId: string, taskId: string, index: number): void {
  const set = setOf(widgetId);
  set.unticked.delete(taskId);
  if (set.rows.has(taskId)) return;
  set.rows = new Map(set.rows).set(taskId, index);
  emit();
}

/**
 * The check-off's Undo, for an untick. Kept only while the row is still in
 * the set (after leaving Home it's the toast's alone); an untick that came
 * first runs it at once.
 */
export function keepUndo(widgetId: string, taskId: string, undo: () => void): void {
  const set = sets.get(widgetId);
  if (!set?.rows.has(taskId)) return;
  if (set.waiting.delete(taskId)) {
    set.unticked.add(taskId);
    undo();
    return;
  }
  set.undo.set(taskId, undo);
}

/** A check-off the server refused (or an unticked row back in the line-up): it leaves the set. */
export function forgetChecked(widgetId: string, taskId: string): void {
  const set = sets.get(widgetId);
  if (!set?.rows.has(taskId)) return;
  const rows = new Map(set.rows);
  rows.delete(taskId);
  set.rows = rows;
  set.undo.delete(taskId);
  set.waiting.delete(taskId);
  set.unticked.delete(taskId);
  emit();
}

/**
 * Untick: run the check-off's Undo, or, while the check-off is still on its
 * way, as soon as it arrives. The row keeps its place, open, until the line-up
 * has it back (`focusRows`, then `settleUnticked`). False when it was never
 * checked here.
 */
export function untick(widgetId: string, taskId: string): boolean {
  const set = sets.get(widgetId);
  if (!set?.rows.has(taskId) || set.unticked.has(taskId)) return false;
  const undo = set.undo.get(taskId);
  if (!undo) {
    set.waiting.add(taskId);
    return true;
  }
  set.undo.delete(taskId);
  set.unticked.add(taskId);
  undo();
  return true;
}

/** Unticked rows the line-up has back leave the set: their place is the line-up's again. */
export function settleUnticked(widgetId: string, backInLineup: (taskId: string) => boolean): void {
  const set = sets.get(widgetId);
  if (!set) return;
  for (const id of [...set.unticked]) if (backInLineup(id)) forgetChecked(widgetId, id);
}

/** Leaving: drop the widget's set (also for tests). */
export function clearChecked(widgetId?: string): void {
  if (widgetId === undefined) sets.clear();
  else sets.delete(widgetId);
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/**
 * The widget's checked rows. Holds the set while mounted; the last holder to
 * go (leaving Home, or removing the tile) drops it.
 */
export function useCheckedRows(widgetId: string): ReadonlyMap<string, number> {
  useEffect(() => {
    holders.set(widgetId, (holders.get(widgetId) ?? 0) + 1);
    return () => {
      const left = (holders.get(widgetId) ?? 1) - 1;
      if (left > 0) {
        holders.set(widgetId, left);
        return;
      }
      holders.delete(widgetId);
      // After this commit: a tile re-mounting in the same pass keeps its set.
      queueMicrotask(() => {
        if (!holders.has(widgetId)) clearChecked(widgetId);
      });
    };
  }, [widgetId]);
  const get = () => sets.get(widgetId)?.rows ?? EMPTY;
  return useSyncExternalStore(subscribe, get, get);
}
