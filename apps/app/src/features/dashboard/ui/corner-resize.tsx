// HW-5 — the corner resize (H60 a, H85 a; the studio's "resize" and "noroom"
// frames). In edit mode a tile's bottom-right corner (`data-resize-corner`,
// drawn by the frame) resizes it: the tile redraws live at each size it offers
// as the corner passes it, an outline shows the size, and the size reads in
// its corner. A size that runs into a neighbour or off the grid shows "No room
// for 4×4" in the warning colour; let go and the tile keeps its size. Nothing
// else moves (`resizeInPlace`), the same rule as ⇧arrows and the Size picker.
//
// Loaded lazily and mounted on the page on screen, edited or not, so the
// listener is already there when editing starts (mounting it then would land
// a beat late); the corners it answers to exist only in edit mode. It draws
// nothing until a corner is pressed. The gesture is hand-rolled like the grid's drag
// (.claude/rules/ui-drag.md): window listeners, three exits, Escape cancels in
// the capture phase so it doesn't also finish editing.

import { type RefObject, useEffect, useRef, useState } from "react";

import { isKnownKind, spanOf } from "../engine/grid-engine";
import { resizeInPlace, snapSize } from "../engine/resize";
import { GRID_COLS, GRID_ROWS, type WidgetInstance, type WidgetSize } from "../engine/types";
import { cellMetrics } from "../grid-geometry";
import { holdGesture } from "../hooks/held-gesture";
import { allowedSizesFor } from "../registry/catalog";
import { ResizeGhost } from "./resize-ghost";

export interface CornerResizeProps {
  gridRef: RefObject<HTMLDivElement | null>;
  /** The page's widgets as stored. */
  widgets: readonly WidgetInstance[];
  /** The live layout while a corner is held (the tile at its new size), or null. */
  onPreview: (next: WidgetInstance[] | null) => void;
  /** Save the page with the tile at its new size. */
  onCommit: (next: WidgetInstance[]) => void;
}

interface Reach {
  id: string;
  x: number;
  y: number;
  size: WidgetSize;
  fits: boolean;
}

/** "4x2" → "4×2". */
const span = (size: WidgetSize) => size.replace("x", "×");

export default function CornerResize({ gridRef, widgets, onPreview, onCommit }: CornerResizeProps) {
  const [reach, setReach] = useState<Reach | null>(null);
  // The listeners read the latest props without re-subscribing mid-gesture.
  const latest = useRef({ widgets, onPreview, onCommit });
  useEffect(() => {
    latest.current = { widgets, onPreview, onCommit };
  });

  useEffect(() => {
    let stop: (() => void) | null = null;

    // At the document, in the capture phase: a grid redrawn under the layer is
    // still the one read, and nothing in the tile can stop the press first.
    const onDown = (e: PointerEvent) => {
      const grid = gridRef.current;
      if (e.button !== 0 || stop || !grid) return;
      if (!(e.target instanceof Node) || !grid.contains(e.target)) return;
      const corner = e.target instanceof Element ? e.target.closest("[data-resize-corner]") : null;
      const id = corner?.closest("[data-widget-id]")?.getAttribute("data-widget-id");
      const start = id ? latest.current.widgets.find((w) => w.id === id) : undefined;
      if (!start || !isKnownKind(start.type)) return;
      e.preventDefault();
      const allowed = allowedSizesFor(start.type);
      const rect = grid.getBoundingClientRect();
      const cs = getComputedStyle(grid);
      const metrics = cellMetrics(
        rect,
        Number.parseFloat(cs.columnGap) || 0,
        Number.parseFloat(cs.rowGap) || 0,
      );
      const from = spanOf(start.size);
      let last: { size: WidgetSize; next: WidgetInstance[] | null } | null = null;

      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        if (ev.buttons === 0) {
          end(false);
          return;
        }
        ev.preventDefault();
        const cols = from.w + (metrics.stepX > 0 ? (ev.clientX - e.clientX) / metrics.stepX : 0);
        const rows = from.h + (metrics.stepY > 0 ? (ev.clientY - e.clientY) / metrics.stepY : 0);
        const size = snapSize(allowed, cols, rows);
        if (last?.size === size) return;
        const next = resizeInPlace(latest.current.widgets, start.id, size);
        last = { size, next };
        setReach({ id: start.id, x: start.x, y: start.y, size, fits: next !== null });
        // The tile redraws at the size while it fits; with no room it keeps its own.
        latest.current.onPreview(next);
      };
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        end(true);
      };
      const cancel = () => end(false);
      const key = (ev: KeyboardEvent) => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        end(false);
      };
      function end(commit: boolean) {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("keydown", key, true);
        document.body.style.userSelect = "";
        stop = null;
        release();
        const done = last;
        setReach(null);
        latest.current.onPreview(null);
        if (commit && done?.next && done.size !== start?.size) latest.current.onCommit(done.next);
      }
      stop = () => end(false);
      const release = holdGesture();
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", key, true);
    };

    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      stop?.();
    };
  }, [gridRef]);

  if (!reach) return null;
  const { w, h } = spanOf(reach.size);
  return (
    <ResizeGhost
      fits={reach.fits}
      label={reach.fits ? span(reach.size) : `No room for ${span(reach.size)}`}
      // Placement: the cells the new size covers, cut at the grid's edge.
      style={{
        gridColumn: `${reach.x + 1} / span ${Math.min(w, GRID_COLS - reach.x)}`,
        gridRow: `${reach.y + 1} / span ${Math.min(h, GRID_ROWS - reach.y)}`,
      }}
      className="z-(--z-sticky)"
    />
  );
}
