import {
  type CSSProperties,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  ViewTransition,
} from "react";

import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { cn } from "@/lib/utils";

import { spanOf } from "../engine/grid-engine";
import { GRID_COLS, GRID_ROWS, type WidgetInstance, type WidgetSize } from "../engine/types";
import type { DragRender } from "../hooks/use-grid-drag";
import { shownOnHome } from "../registry/catalog";
import { WidgetFrame } from "./widget-frame";

/**
 * Home's keys (HW-4). Out of the first load (it draws nothing), but fetched as
 * soon as this module runs, so it's in before the tiles show and a first key
 * is never lost.
 */
const loadTileKeys = () => import("./tile-keys");
const TileKeys = lazy(loadTileKeys);
void loadTileKeys();

/**
 * The corner resize (HW-5): its own chunk, fetched once Home is up (like the
 * keys) so the first press in edit mode finds it already there.
 */
const loadCornerResize = () => import("./corner-resize");
const CornerResize = lazy(loadCornerResize);
void loadCornerResize();

// Motion tuning (transform factors, not design tokens — the DS has no scale scale).
/** Every widget eases down a hair in edit mode so the grid reads as "liftable" (AC4). */
const EDIT_SCALE = 0.985;
/** The dragged widget lifts slightly above the rest. */
const ACTIVE_SCALE = 1.03;

/** Inline grid placement from a widget's cell + size span (the one sanctioned runtime-geometry style). */
function placementStyle(widget: WidgetInstance): CSSProperties {
  const { w, h } = spanOf(widget.size);
  return {
    gridColumn: `${widget.x + 1} / span ${w}`,
    gridRow: `${widget.y + 1} / span ${h}`,
  };
}

/** The faint 8×4 scaffold that fades in behind the widgets in edit mode (AC4). */
function GridLines({ editing }: { editing: boolean }) {
  const cells = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      cells.push(
        <div
          key={`${x}-${y}`}
          aria-hidden
          className={cn(
            "pointer-events-none rounded-md border border-dashed border-border/40",
            "transition-opacity duration-(--motion-fade) ease-(--ease-out)",
            editing ? "opacity-100" : "opacity-0",
          )}
          style={{ gridColumn: `${x + 1}`, gridRow: `${y + 1}` }}
        />,
      );
    }
  }
  return <>{cells}</>;
}

export interface GridCanvasProps {
  widgets: WidgetInstance[];
  editing?: boolean;
  drag?: DragRender | null;
  gridRef?: React.Ref<HTMLDivElement>;
  onWidgetPointerDown?: (id: string, event: React.PointerEvent) => void;
  onRemove?: (id: string) => void;
  onResize?: (id: string, size: WidgetSize) => void;
  /** The page on screen: only its keys are on (HW-4). */
  active?: boolean;
  /** An arrow at the page's left or right edge turns the page. */
  onPage?: (dir: -1 | 1) => void;
  /** Save the page after a keyboard move or resize (edit mode). */
  onCommit?: (next: WidgetInstance[]) => void;
}

/**
 * The fixed 8×4 grid (AC1). A CSS grid of eight `1fr` columns × four `1fr` rows
 * fills the content area edge-to-edge and never scrolls — resizing only rescales
 * the cells; the composition never reflows. Each widget is a grid child placed by
 * its (x,y)+size span (DB-2).
 *
 * DB-3 layers on the edit/drag surface: while a drag is live we render its
 * `preview` positions instead of the stored ones, and the pushed neighbours glide
 * to their new cells: each cell sits in a React `<ViewTransition>`, the drag hook
 * sets a new preview inside a `dashboard-grid` transition, and global.css times
 * the glide with the motion tokens. The dragged widget stays in its pre-drag cell,
 * translated by the pointer's travel so it follows the finger 1:1; it opts out of
 * the glide while held (it would lag the cursor) and glides into place on the
 * drop. The cell element never changes type, so the active↔idle switch never
 * remounts the widget body.
 *
 * HW-4: the cells sit in the DOM in reading order (the stored positions, so a
 * drag's preview never reorders them under the pointer), which is Tab's order,
 * and the page on screen gets Home's keys (`tile-keys.tsx`) around its one tab
 * stop among the tiles.
 */
export function GridCanvas({
  widgets,
  editing = false,
  drag = null,
  gridRef,
  onWidgetPointerDown,
  onRemove,
  onResize,
  active = false,
  onPage,
  onCommit,
}: GridCanvasProps) {
  const own = useRef<HTMLDivElement | null>(null);
  const setGrid = useCallback(
    (el: HTMLDivElement | null) => {
      own.current = el;
      if (typeof gridRef === "function") gridRef(el);
      else if (gridRef) (gridRef as React.RefObject<HTMLDivElement | null>).current = el;
    },
    [gridRef],
  );
  // A tile that needs agents shows only while they're on (AC12, HW-5); it
  // keeps its cells either way, so the engine always sees every widget.
  const agentsOn = useContext(WorkspaceContext)?.anwEnabled ?? false;
  // Edit mode draws them, so what moves, resizes or fills the page is what
  // the person sees, and they can remove one.
  const hidden = useMemo(
    () =>
      new Set(
        editing ? [] : widgets.filter((w) => !shownOnHome(w.type, agentsOn)).map((w) => w.id),
      ),
    [widgets, agentsOn, editing],
  );
  // A held corner redraws its tile at the new size (HW-5).
  const [resizing, setResizing] = useState<WidgetInstance[] | null>(null);
  // While dragging, render the live preview layout; otherwise the stored one,
  // in the stored reading order either way (top to bottom, then left to right).
  const stored = new Map(widgets.map((w) => [w.id, w.y * GRID_COLS + w.x]));
  const rendered = [...(resizing ?? drag?.preview ?? widgets)]
    .filter((w) => !hidden.has(w.id))
    .sort((a, b) => (stored.get(a.id) ?? 0) - (stored.get(b.id) ?? 0));
  // The page's one tab stop among its tiles (HW-4): the last one focused,
  // else the first in reading order.
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const tabStop = rendered.some((w) => w.id === focusedId) ? focusedId : (rendered[0]?.id ?? null);
  // The dragged widget's pre-drag placement: its translate is measured from there.
  const home = drag ? widgets.find((w) => w.id === drag.activeId) : undefined;

  // The gap is the panels' 8 (MOD-163). The drag reads it back off the
  // computed style at press, so the cell math follows it.
  return (
    <div
      ref={setGrid}
      data-home-grid=""
      className="grid h-full w-full grid-cols-8 grid-rows-4 gap-(--panel-gap)"
    >
      <Suspense fallback={null}>
        <TileKeys
          gridRef={own}
          widgets={widgets}
          active={active}
          editing={editing}
          tabStop={tabStop}
          hidden={hidden}
          onTileFocus={setFocusedId}
          onPage={onPage}
          onCommit={onCommit}
        />
      </Suspense>
      {active && onCommit ? (
        <Suspense fallback={null}>
          <CornerResize
            gridRef={own}
            widgets={widgets}
            onPreview={setResizing}
            onCommit={onCommit}
          />
        </Suspense>
      ) : null}
      <GridLines editing={editing} />
      {rendered.map((widget) => {
        const isActive = drag?.activeId === widget.id;
        // Geometry only (cell, pointer offset, lift), so it rides inline like the placement.
        const style: CSSProperties = {
          ...placementStyle(isActive && home ? home : widget),
          translate: isActive && drag ? `${drag.transform.x}px ${drag.transform.y}px` : undefined,
          scale: String(isActive ? ACTIVE_SCALE : editing ? EDIT_SCALE : 1),
        };
        return (
          // `default="none"`: only a layout change glides, never a mount or unmount.
          <ViewTransition
            key={widget.id}
            default="none"
            // Only the drag hook's transitions glide; a route change never does.
            update={isActive ? "none" : { "dashboard-grid": "dashboard-glide", default: "none" }}
          >
            <div
              style={style}
              // No wheel handler: a sideways swipe over a widget turns the page,
              // and the pager leaves one over a sideways scroller to it (MOD-163,
              // spec assumption 11).
              onPointerDown={(e) => onWidgetPointerDown?.(widget.id, e)}
              className={cn(
                "min-h-0 min-w-0",
                // The edit-mode ease-down eases; the held widget's lift is instant.
                !isActive && "transition-[scale] duration-(--motion-base) ease-(--ease-out)",
                editing && (isActive ? "cursor-grabbing" : "cursor-grab"),
                isActive && "z-[var(--z-sticky)] shadow-lg",
              )}
            >
              <WidgetFrame
                widget={widget}
                tabStop={widget.id === tabStop}
                editing={editing}
                onRemove={onRemove}
                onResize={onResize}
              />
            </div>
          </ViewTransition>
        );
      })}
    </div>
  );
}
