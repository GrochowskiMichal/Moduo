// HW-42 — what a placed Countdown reads, kept apart from countdown.ts so the
// data context (first load) takes only this: a date countdown reads nothing;
// one set to count to an item (or about to pick one) reads Calendar and the
// task store, the item picker's sources.

import { isKnownKind } from "./engine/grid-engine";
import type { DashboardLayout } from "./engine/types";

export type CountdownItemKind = "event" | "task";

/** An item reference in a countdown's config (`countdownItem`): its kind and id. */
export function readCountdownItemRef(v: unknown): { kind: CountdownItemKind; id: string } | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.kind !== "event" && o.kind !== "task") return null;
  return typeof o.id === "string" && o.id ? { kind: o.kind, id: o.id } : null;
}

/**
 * Whether a countdown's config counts to an item (or is picking one): the mode
 * says so, or there's no mode and only an item (as `readCountdownConfig` reads it).
 */
function countsToAnItem(config: Record<string, unknown>): boolean {
  if (config.countdownMode === "item") return true;
  if (config.countdownMode === "date") return false;
  const hasDay = Boolean(config.countdownOn || config.countdownTargetIso);
  return !hasDay && readCountdownItemRef(config.countdownItem) !== null;
}

/** Whether any placed Countdown, on any page, counts to an item or is picking one. */
export function countdownNeedsItems(layout: DashboardLayout): boolean {
  for (const page of layout.pages) {
    for (const w of page.widgets) {
      if (!isKnownKind(w.type) || w.type !== "countdown") continue;
      if (countsToAnItem(w.config)) return true;
    }
  }
  return false;
}
