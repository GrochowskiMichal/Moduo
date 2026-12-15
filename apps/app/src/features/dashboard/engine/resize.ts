// HW-5 — resizing a tile in place, and placing a new one at a cell (AC8).
//
// H60 a: a tile resizes by its corner, snapping to the sizes it offers.
// H85 a: a size that runs into a neighbour (or off the grid) is "No room":
// let go and nothing changes. Nothing you didn't touch moves, so a resize
// grows or shrinks the tile from its top-left and never pushes, wraps or
// compacts. The corner, ⇧arrows (`keyboard.ts` `stepSize`) and the Size
// picker in settings all go through `resizeInPlace`, so they agree.
//
// Pure and immutable, like the rest of the engine.

import { canPlace, rectOf, resolveDrag, spanOf } from "./grid-engine";
import type { WidgetInstance, WidgetSize } from "./types";

function cloneWidget(w: WidgetInstance): WidgetInstance {
  const copy: WidgetInstance = { ...w, config: { ...w.config } };
  if (w.stack) copy.stack = w.stack.map((entry) => ({ ...entry }));
  return copy;
}

/**
 * The tile at `size`, anchored at its top-left, with every other tile where it
 * was. Null when the new footprint leaves the grid or covers another tile.
 */
export function resizeInPlace(
  widgets: readonly WidgetInstance[],
  id: string,
  size: WidgetSize,
): WidgetInstance[] | null {
  const target = widgets.find((w) => w.id === id);
  if (!target) return null;
  if (target.size !== size) {
    const { w, h } = spanOf(size);
    if (!canPlace(widgets, { x: target.x, y: target.y, w, h }, new Set([id]))) return null;
  }
  return widgets.map((w) => (w.id === id ? { ...cloneWidget(w), size } : cloneWidget(w)));
}

/**
 * The offered size nearest the corner's reach, in cells from the tile's
 * top-left (fractional: 3.4 columns is a little past three). Nearest by the
 * squared distance of the spans; a tie goes to the smaller size.
 */
export function snapSize(allowed: readonly WidgetSize[], cols: number, rows: number): WidgetSize {
  let best = allowed[0] ?? "2x2";
  let bestScore = Number.POSITIVE_INFINITY;
  for (const size of allowed) {
    const { w, h } = spanOf(size);
    const score = (w - cols) ** 2 + (h - rows) ** 2;
    const area = w * h;
    const bestArea = spanOf(best).w * spanOf(best).h;
    if (score < bestScore || (score === bestScore && area < bestArea)) {
      best = size;
      bestScore = score;
    }
  }
  return best;
}

/**
 * A new tile (the gallery's drag) at `cell`: exactly there when those cells
 * are free, and nothing else moves; else it makes room the way a moved tile
 * does (`resolveDrag`). Null when the page has no room for everyone.
 */
export function placeNewAt(
  widgets: readonly WidgetInstance[],
  instance: Omit<WidgetInstance, "x" | "y">,
  cell: { x: number; y: number },
): WidgetInstance[] | null {
  const added = cloneWidget({ ...instance, x: cell.x, y: cell.y });
  if (canPlace(widgets, rectOf(added))) return [...widgets.map(cloneWidget), added];
  return resolveDrag([...widgets, added], added.id, cell);
}
