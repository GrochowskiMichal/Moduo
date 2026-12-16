// HW-52 — the month a Month widget shows, per widget, in memory. The tile, its
// settings preview and its expanded box are separate copies of the body, so
// they share it here; back and forward are navigation, never saved or synced
// (no `updateConfig`). Nothing stored means this month, so the tile moves on
// by itself at the turn of a month. Kept for the session.

import { useCallback, useSyncExternalStore } from "react";

import type { MonthKey } from "@/features/calendar/month";

const shown = new Map<string, MonthKey>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const same = (a: MonthKey, b: MonthKey) => a.year === b.year && a.month === b.month;

/** Show `month` in this widget; this month clears the choice. */
export function showMonth(widgetId: string, month: MonthKey, current: MonthKey): void {
  const before = shown.get(widgetId);
  if (same(month, current)) {
    if (!before) return;
    shown.delete(widgetId);
  } else {
    if (before && same(before, month)) return;
    shown.set(widgetId, month);
  }
  for (const l of listeners) l();
}

/** The month this widget shows (this month unless someone stepped), and a setter. */
export function useShownMonth(
  widgetId: string,
  current: MonthKey,
): [MonthKey, (month: MonthKey) => void] {
  const picked = useSyncExternalStore(
    subscribe,
    () => shown.get(widgetId),
    () => undefined,
  );
  const set = useCallback(
    (month: MonthKey) => showMonth(widgetId, month, current),
    [widgetId, current],
  );
  return [picked ?? current, set];
}

/** Tests: forget every choice. */
export function resetShownMonths(): void {
  shown.clear();
}
