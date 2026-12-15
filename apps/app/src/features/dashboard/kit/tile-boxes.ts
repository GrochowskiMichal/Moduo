// HW-2 — the seven windows Home is checked in (1024×700 to 5120×1440) and the
// real grid's cell in each: measured once in the app (8×4, `--panel-gap`, the
// app's own chrome), not from the studio's formula. Measured 2026-12-15 on the
// web app: Home's chrome takes 88 px across and 152 px down at every window.
// e2e/tests/home-tile-boxes.spec.ts measures them again and fails, printing
// the new numbers, when the chrome changes.

import { SIZE_SPANS, type WidgetSize } from "../engine/types";
import type { TileBox } from "./fit";

export interface WindowCells {
  /** The app window. */
  window: { width: number; height: number };
  /** One grid cell, px (the grid's `1fr` track, floored). */
  cell: { width: number; height: number };
  /** The gap between cells, px (`--panel-gap`). */
  gap: number;
}

export const TILE_BOXES: readonly WindowCells[] = [
  { window: { width: 1024, height: 700 }, cell: { width: 117, height: 137 }, gap: 8 },
  { window: { width: 1280, height: 800 }, cell: { width: 149, height: 162 }, gap: 8 },
  { window: { width: 1440, height: 900 }, cell: { width: 169, height: 187 }, gap: 8 },
  { window: { width: 1920, height: 1080 }, cell: { width: 229, height: 232 }, gap: 8 },
  { window: { width: 2560, height: 1440 }, cell: { width: 309, height: 322 }, gap: 8 },
  { window: { width: 3440, height: 1440 }, cell: { width: 419, height: 322 }, gap: 8 },
  { window: { width: 5120, height: 1440 }, cell: { width: 629, height: 322 }, gap: 8 },
];

/** A size's tile in a window, px: its cells and the gaps between them, floored. */
export function tileBoxFor(win: WindowCells, size: WidgetSize): TileBox {
  const span = SIZE_SPANS[size];
  return {
    width: Math.floor(span.w * win.cell.width + (span.w - 1) * win.gap),
    height: Math.floor(span.h * win.cell.height + (span.h - 1) * win.gap),
  };
}

/** "1440×900": a window's name in fit labels. */
export function windowLabel(win: WindowCells): string {
  return `${win.window.width}×${win.window.height}`;
}
