// HW-4 — Home from the keyboard (H37 b): which tile an arrow goes to, and the
// edit-mode moves and resizes. Pure geometry over one page's widgets, on top of
// the engine's own drag resolver, so a key does what a drag of the same tile
// would.

import { commitLayout, isValidPlacement, rectOf, resolveDrag } from "./grid-engine";
import { resizeInPlace } from "./resize";
import { GRID_COLS, GRID_ROWS, WIDGET_SIZES, type WidgetInstance, type WidgetSize } from "./types";

export type Direction = "left" | "right" | "up" | "down";

const STEP: Record<Direction, { dx: number; dy: number }> = {
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
};

/** The page's widgets top to bottom, then left to right (Tab's order, the DOM's). */
export function inReadingOrder(widgets: readonly WidgetInstance[]): WidgetInstance[] {
  return [...widgets].sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1));
}

/** How far apart two spans [a0, a1) and [b0, b1) are on one axis: 0 when they overlap. */
function spanGap(a0: number, a1: number, b0: number, b1: number): number {
  if (b1 <= a0) return a0 - b1 + 1;
  if (b0 >= a1) return b0 - a1 + 1;
  return 0;
}

type Rect = ReturnType<typeof rectOf>;

/** How far `b` lies beyond `a` along the arrow: negative when it isn't beyond. */
function alongArrow(a: Rect, b: Rect, dir: Direction): number {
  if (dir === "right") return b.x - (a.x + a.w);
  if (dir === "left") return a.x - (b.x + b.w);
  if (dir === "down") return b.y - (a.y + a.h);
  return a.y - (b.y + b.h);
}

/**
 * How `b` ranks as the arrow's target from `a` (lower is better): sharing
 * `a`'s rows (or columns) first, then nearest along the arrow, then the best
 * lined up. Null when it isn't beyond `a`.
 */
function rank(a: Rect, b: Rect, dir: Direction): number[] | null {
  const along = alongArrow(a, b, dir);
  if (along < 0) return null;
  const across = dir === "left" || dir === "right";
  const off = across
    ? spanGap(a.y, a.y + a.h, b.y, b.y + b.h)
    : spanGap(a.x, a.x + a.w, b.x, b.x + b.w);
  const aligned = across ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x);
  return [off === 0 ? 0 : 1, along + off, aligned];
}

/**
 * The tile an arrow moves to from `fromId`: the nearest one beyond it in that
 * direction, preferring one that shares its rows (or columns), then the one
 * nearest along the arrow, then the best lined up. Null at the page's edge.
 */
export function neighbourTile(
  widgets: readonly WidgetInstance[],
  fromId: string,
  dir: Direction,
): string | null {
  const from = widgets.find((w) => w.id === fromId);
  if (!from) return null;
  const a = rectOf(from);
  let best: { id: string; score: number[] } | null = null;
  for (const w of inReadingOrder(widgets)) {
    const score = w.id === fromId ? null : rank(a, rectOf(w), dir);
    if (score && (!best || lessThan(score, best.score))) best = { id: w.id, score };
  }
  return best?.id ?? null;
}

function lessThan(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

/** Whether `moved` sits further in `dir` than `from` did. */
function went(from: WidgetInstance, moved: WidgetInstance, dir: Direction): boolean {
  const { dx, dy } = STEP[dir];
  return dx !== 0 ? Math.sign(moved.x - from.x) === dx : Math.sign(moved.y - from.y) === dy;
}

/**
 * The tile swapped with the one right beside it in `dir`, when that one spans
 * the same rows (left, right) or columns (up, down): each takes the other's
 * place along the move. Null when there is none or the swap doesn't fit.
 */
function swapped(
  widgets: readonly WidgetInstance[],
  from: WidgetInstance,
  dir: Direction,
): WidgetInstance[] | null {
  const a = rectOf(from);
  const across = dir === "left" || dir === "right";
  const nb = widgets.find((w) => {
    if (w.id === from.id) return false;
    const b = rectOf(w);
    if (across ? b.y !== a.y || b.h !== a.h : b.x !== a.x || b.w !== a.w) return false;
    if (dir === "left") return b.x + b.w === a.x;
    if (dir === "right") return a.x + a.w === b.x;
    if (dir === "up") return b.y + b.h === a.y;
    return a.y + a.h === b.y;
  });
  if (!nb) return null;
  const b = rectOf(nb);
  const place = (w: WidgetInstance): WidgetInstance => {
    if (w.id === from.id) {
      if (dir === "left") return { ...w, x: b.x };
      if (dir === "right") return { ...w, x: a.x + b.w };
      if (dir === "up") return { ...w, y: b.y };
      return { ...w, y: a.y + b.h };
    }
    if (w.id !== nb.id) return w;
    if (dir === "left") return { ...w, x: b.x + a.w };
    if (dir === "right") return { ...w, x: a.x };
    if (dir === "up") return { ...w, y: b.y + a.h };
    return { ...w, y: a.y };
  };
  const next = widgets.map(place);
  return isValidPlacement(next) ? commitLayout(next) : null;
}

/**
 * Edit mode's arrow (AC11): the tile with `id` moved one place in `dir`. Beside
 * a tile of the same height (left, right) or width (up, down) the two swap;
 * otherwise as a drop there would leave it (neighbours pushed, then gravity).
 * A one-cell step that gravity would undo (a tile beside empty room, or one
 * that only nudges a neighbour) tries the next cell, so the key always does
 * something visible when the tile can go that way at all. Null when it can't.
 */
export function moveTile(
  widgets: readonly WidgetInstance[],
  id: string,
  dir: Direction,
): WidgetInstance[] | null {
  const from = widgets.find((w) => w.id === id);
  if (!from) return null;
  const swap = swapped(widgets, from, dir);
  const swappedTile = swap?.find((w) => w.id === id);
  if (swap && swappedTile && went(from, swappedTile, dir)) return swap;
  const { dx, dy } = STEP[dir];
  for (let step = 1; step < Math.max(GRID_COLS, GRID_ROWS); step++) {
    const target = { x: from.x + dx * step, y: from.y + dy * step };
    const r = rectOf(from);
    if (target.x < 0 || target.y < 0 || target.x + r.w > GRID_COLS || target.y + r.h > GRID_ROWS) {
      break;
    }
    const dropped = resolveDrag(widgets, id, target);
    if (!dropped) continue;
    const next = commitLayout(dropped);
    const moved = next.find((w) => w.id === id);
    if (moved && went(from, moved, dir)) return next;
  }
  return null;
}

/**
 * Edit mode's ⇧arrow: the page with `id` at its next size up (`by` 1) or down
 * (-1) among `allowed`, in the picker's order, skipping a size with no room.
 * Null when there's no bigger (or smaller) size that fits. It resizes in place
 * from the top-left, like the corner (HW-5, H85 a): nothing else moves.
 */
export function stepSize(
  widgets: readonly WidgetInstance[],
  id: string,
  allowed: readonly WidgetSize[],
  by: 1 | -1,
): WidgetInstance[] | null {
  const from = widgets.find((w) => w.id === id);
  if (!from) return null;
  const rank = (s: WidgetSize) => WIDGET_SIZES.indexOf(s);
  const order = [...allowed].sort((a, b) => (rank(a) - rank(b)) * by);
  for (const size of order) {
    if ((rank(size) - rank(from.size)) * by <= 0) continue;
    const next = resizeInPlace(widgets, id, size);
    if (next) return next;
  }
  return null;
}
