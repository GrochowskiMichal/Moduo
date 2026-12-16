// HW-50 — rows under their group's label (a day, a list), the studio's
// `g5pack` and `g5fit` (studio-group5.js): the richest row that fits every
// item; else whole rows of the last (densest) variant, a group starting only
// with its label and one row, stopping at the first group it can't finish,
// and a pinned "N more", never "1 more". Upcoming draws its days with it.

import { MORE_LINE_H, type RowVariant } from "./fit";

/** A group's small-caps label, px (the studio's `glab`, 28 px). */
export const GROUP_LABEL_H = 28;

export interface GroupFit<V extends RowVariant = RowVariant> {
  /** The variant every shown row uses. */
  variant: V;
  /** Rows to draw in each group, from its top; 0 leaves the group (and its label) out. */
  shown: number[];
  /** How many the pinned "more" line counts: 0 or at least 2, never 1. */
  more: number;
}

const tallOf = (sizes: readonly number[], row: number, label: number) =>
  sizes.reduce((sum, n) => sum + (n > 0 ? label + n * row : 0), 0);

function pack(
  sizes: readonly number[],
  height: number,
  row: number,
  label: number,
  moreHeight: number,
): { shown: number[]; more: number } {
  const total = sizes.reduce((s, n) => s + n, 0);
  if (tallOf(sizes, row, label) <= height) return { shown: [...sizes], more: 0 };
  const shown = sizes.map(() => 0);
  let room = height - moreHeight;
  let last = -1;
  for (let i = 0; i < sizes.length; i++) {
    const n = sizes[i] ?? 0;
    if (n === 0) continue;
    if (room < label + row) break;
    const k = Math.min(n, Math.floor((room - label) / row));
    shown[i] = k;
    last = i;
    room -= label + k * row;
    if (k < n) break;
  }
  let more = total - shown.reduce((s, n) => s + n, 0);
  // Never "1 more": one row fewer makes it 2 (its label goes with its last row).
  if (more === 1 && last >= 0) {
    shown[last] = (shown[last] ?? 0) - 1;
    more = 2;
  }
  // Not even one row fits beside the line: nothing (the widget draws another layout).
  if (shown.every((n) => n === 0)) return { shown, more: 0 };
  return { shown, more };
}

/**
 * Fit `sizes` (rows per group, in order) into `height`. `variants` go richest
 * first; under 300 px inside the caller passes two-line rows only, as with
 * `fitRows`. Shown all 0 and more 0 means not even one row fits.
 */
export function fitGroups<V extends RowVariant>(
  sizes: readonly number[],
  height: number,
  variants: readonly V[],
  opts: { labelHeight?: number; moreHeight?: number } = {},
): GroupFit<V> {
  if (variants.length === 0) throw new Error("fitGroups needs at least one row variant");
  const label = opts.labelHeight ?? GROUP_LABEL_H;
  const moreHeight = opts.moreHeight ?? MORE_LINE_H;
  const clean = sizes.map((n) => Math.max(0, Math.floor(n)));
  for (const variant of variants) {
    const fit = pack(clean, height, variant.height, label, moreHeight);
    if (fit.more === 0 && fit.shown.some((n) => n > 0)) return { variant, ...fit };
  }
  const variant = variants[variants.length - 1] as V;
  return { variant, ...pack(clean, height, variant.height, label, moreHeight) };
}
