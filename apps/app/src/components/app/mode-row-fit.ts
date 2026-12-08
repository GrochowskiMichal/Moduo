/**
 * How many of a mode's actions fit inline in the bottom bar's centre (dock
 * call 3, 2026-12-08). The rest go under More ▾, last first, as past the cap.
 * Pure: the bar measures, this decides. Widths are the actions' natural ones,
 * never the row as rendered, so hiding one can't make room that brings it back.
 */
import { BOTTOM_BAR_MODE_CAP } from "./bottom-bar-mode";

export type ModeRowSizes = {
  /** Each action's button width, in order; `undefined` until measured. */
  actions: readonly (number | undefined)[];
  /** More ▾'s button width. */
  more: number;
  /** The hairline between two inline actions. */
  separator: number;
  /** The row's gap between any two of its items. */
  gap: number;
  /** The note with its leading margin; 0 when the mode has none. */
  note: number;
};

function widthWith(sizes: ModeRowSizes, count: number): number {
  let width = sizes.note;
  let items = sizes.note > 0 ? 1 : 0;
  for (let i = 0; i < count; i++) width += sizes.actions[i] ?? 0;
  items += count;
  if (count > 1) {
    width += (count - 1) * sizes.separator;
    items += count - 1;
  }
  if (count < sizes.actions.length) {
    width += sizes.more;
    items += 1;
  }
  return width + Math.max(items - 1, 0) * sizes.gap;
}

/**
 * The most actions (up to `cap`, at least one) whose row fits in `room`. An
 * unmeasured width counts as nothing, so the action renders and is measured.
 */
export function modeRowFit(sizes: ModeRowSizes, room: number, cap = BOTTOM_BAR_MODE_CAP): number {
  const most = Math.min(cap, sizes.actions.length);
  for (let count = most; count > 1; count--) {
    if (widthWith(sizes, count) <= room) return count;
  }
  return Math.min(most, 1);
}
