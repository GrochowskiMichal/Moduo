// HW-2 — the kit's pure fit rules (specs/home-widgets.md §Fitting, assumption 9),
// ported from the widget studio: `PAD`, `TITLE_MIN`, `LCMIN`, `fitRows`
// (studio-group1.js) and `fitBig`'s five steps (studio-group4.js). These are
// layout numbers in TypeScript, never styles: sizes on screen come from tokens.

import type { WidgetDensity } from "../widget-density";

/** A tile's size in CSS pixels (the whole tile, padding included). */
export interface TileBox {
  width: number;
  height: number;
}

/** Below this height (px) the title row hides; the "more" line carries the name (§11.1 rule 5). */
export const TITLE_MIN = 160;
/** The title row's height (px), as drawn. */
export const TITLE_ROW_H = 30;
/** From this inner width (px) a list splits: the next thing or key number on the left (H55 a, H56 a). */
export const SPLIT_MIN = 860;
/** From this inner width (px) rows go to two columns. */
export const TWO_COLUMNS_MIN = 1700;
/** A tile wider than this many times its height lays out side by side (rule 8). */
export const SIDE_BY_SIDE_RATIO = 1.7;
/** The pinned bottom line ("7 more", a widget's buttons), px. */
export const MORE_LINE_H = 32;
/** The split's left column: about a quarter of the room, 220 to 340 px. */
export const SPLIT_LEFT_MIN = 220;
export const SPLIT_LEFT_MAX = 340;
export const SPLIT_LEFT_SHARE = 0.24;
/** The gap between the split's two sides, px. */
export const SPLIT_GUTTER = 40;
/** A small tile (narrow or short) is padded 12 px, any other 16 px. */
const SMALL_TILE_W = 200;

/** The five big-number steps (H35, H63 a), px. Each has a token and a class. */
export const DISPLAY_STEPS = [32, 48, 64, 88, 120] as const;
export type DisplayStep = (typeof DISPLAY_STEPS)[number];

/** The class for each step (static, so Tailwind sees every one). */
export const DISPLAY_CLASS: Record<DisplayStep, string> = {
  32: "text-display-32",
  48: "text-display-48",
  64: "text-display-64",
  88: "text-display-88",
  120: "text-display-120",
};

/** One way to draw a row: how many lines it shows and its fixed height. */
export interface RowVariant {
  lines: number;
  height: number;
}

/**
 * Row heights per density, px: one line and two lines. Rows keep these
 * heights; spare room never stretches a row. Comfortable and compact are the
 * studio's (ROW1, ROWH); dense is the kit's own step below compact.
 */
const ROW_HEIGHTS: Record<WidgetDensity, { one: number; two: number }> = {
  comfortable: { one: 34, two: 54 },
  compact: { one: 30, two: 48 },
  dense: { one: 28, two: 44 },
};

export function rowHeights(density: WidgetDensity): { one: number; two: number } {
  return ROW_HEIGHTS[density];
}

export interface RowFit<V extends RowVariant = RowVariant> {
  /** The variant every shown row uses. */
  variant: V;
  /** How many rows to draw, from the top. */
  shown: number;
  /** How many the pinned "more" line counts: 0 or at least 2, never 1. */
  more: number;
}

/**
 * Rule 2: the richest row that fits every item; else whole rows of the last
 * (densest) variant and a pinned "N more". Never "1 more": the row is shown
 * when it fits, else one more is dropped. When not even one row fits beside
 * the line, nothing is shown (shown 0, more 0): the widget picks another layout.
 * `variants` go richest first.
 */
export function fitRows<V extends RowVariant>(
  count: number,
  height: number,
  variants: readonly V[],
  /** `columns`: rows laid out in that many columns (two from 1700 px inside); each column is as tall as `height`. */
  opts: { moreHeight?: number; columns?: number } = {},
): RowFit<V> {
  if (variants.length === 0) throw new Error("fitRows needs at least one row variant");
  const moreHeight = opts.moreHeight ?? MORE_LINE_H;
  const columns = Math.max(1, Math.floor(opts.columns ?? 1));
  const n = Math.max(0, Math.floor(count));
  const tall = (rows: number, h: number) => Math.ceil(rows / columns) * h;
  for (const variant of variants) {
    if (tall(n, variant.height) <= height) return { variant, shown: n, more: 0 };
  }
  const variant = variants[variants.length - 1];
  const perColumn = Math.max(0, Math.floor((height - moreHeight) / variant.height));
  let shown = Math.min(n, perColumn * columns);
  // All n rows didn't fit (the loop above), so "1 more" can only become "2 more".
  if (n - shown === 1) shown -= 1;
  if (shown <= 0) return { variant, shown: 0, more: 0 };
  return { variant, shown, more: n - shown };
}

/**
 * The "more" line's words: "7 more", or "Focus, 7 more" when the title row is
 * hidden; with a `noun` (HW-44) "7 more sounds". Null for 0 or 1.
 */
export function moreLabel(count: number, name?: string, noun?: string): string | null {
  if (count < 2) return null;
  const more = noun ? `${count} more ${noun}` : `${count} more`;
  return name ? `${name}, ${more}` : more;
}

export function tilePadding(box: TileBox): 12 | 16 {
  return box.width < SMALL_TILE_W || box.height < TITLE_MIN ? 12 : 16;
}

export interface TileLayout {
  /** Padding on every side, px. */
  pad: 12 | 16;
  /** Whether the title row shows. */
  title: boolean;
  /** The room inside, after padding and the title row. */
  inner: TileBox;
  /** From 860 px inside: a left column and the list beside it. */
  split: boolean;
  /** The left column's width (0 when not split). */
  leftWidth: number;
  /** The gap between the two sides (0 when not split). */
  gutter: number;
  /** The list's width beside the left column (the whole inner width when not split). */
  rightWidth: number;
  /** Rows in one column, or two from 1700 px inside. */
  columns: 1 | 2;
  /** A tile wider than 1.7× its height, not split: lay its parts side by side. */
  sideBySide: boolean;
}

/**
 * A widget picks its layout from its size in pixels, not cells (§Fitting).
 * `titleHidden` is the widget's setting (HW-3); faces pass it always (H75 a).
 */
export function layoutFor(box: TileBox, opts: { titleHidden?: boolean } = {}): TileLayout {
  const pad = tilePadding(box);
  const title = !opts.titleHidden && box.height >= TITLE_MIN;
  const inner = {
    width: Math.max(0, box.width - pad * 2),
    height: Math.max(0, box.height - pad * 2 - (title ? TITLE_ROW_H : 0)),
  };
  const split = inner.width >= SPLIT_MIN;
  const leftWidth = split
    ? Math.round(Math.min(SPLIT_LEFT_MAX, Math.max(SPLIT_LEFT_MIN, inner.width * SPLIT_LEFT_SHARE)))
    : 0;
  const gutter = split ? SPLIT_GUTTER : 0;
  return {
    pad,
    title,
    inner,
    split,
    leftWidth,
    gutter,
    rightWidth: inner.width - leftWidth - gutter,
    columns: inner.width >= TWO_COLUMNS_MIN ? 2 : 1,
    sideBySide: !split && box.width > SIDE_BY_SIDE_RATIO * box.height,
  };
}

/** A target size snapped down to a step, never under 32 (H63 a). */
export function snapDisplay(target: number): DisplayStep {
  let best: DisplayStep = DISPLAY_STEPS[0];
  for (const step of DISPLAY_STEPS) if (step <= target) best = step;
  return best;
}

/**
 * The largest step whose measured width fits `maxWidth` and whose size fits
 * `maxHeight`; null when even 32 doesn't. `measure` gives the text's width at
 * a step (the DOM, with tabular digits: `useFitBig`).
 */
export function pickDisplayStep(
  measure: (step: DisplayStep) => number,
  maxWidth: number,
  maxHeight: number,
): DisplayStep | null {
  for (let i = DISPLAY_STEPS.length - 1; i >= 0; i--) {
    const step = DISPLAY_STEPS[i];
    if (step <= maxHeight && measure(step) <= maxWidth) return step;
  }
  return null;
}
