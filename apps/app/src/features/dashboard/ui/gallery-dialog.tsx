// HW-5 — the add-widget gallery, in the expanded view's box (H59 a, H84 a,
// the studio's g5gallery: "gallery", "gallery-search", "gallery-full").
//
// Three columns in the one centred box: search and the categories (by module,
// then Across modules, then Extras: H18, H29); the chosen category's widgets;
// the chosen widget's live preview at the exact size it will have on this
// page, its sizes and "Add to this page" (or, on a full page, "Add to a new
// page", as shipped: DB-8). The preview draws the widget's real body over
// sample data (`gallery-preview-data.ts`), inert. A preview bigger than its
// column scrolls there, as the settings' live tile does (HW-3); no frame draws
// one yet.
//
// Click Add, or drag the preview onto the page: the box gets out of the way
// while the widget is held, an outline shows where it lands (or "No room"),
// and letting go off the grid or with no room brings the box back. The drag
// is hand-rolled like the grid's (three exits, Escape in the capture phase).
//
// Keys (the gallery's own, HW-5): ↑/↓ move through the categories and the
// widgets, Enter on a widget adds it, typing in the search finds across
// categories, Esc closes. Lists' fixed keys, so not in the key table.

import { Search, X } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Eyebrow } from "@/components/ui/eyebrow";
import { IconButton } from "@/components/ui/icon-button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

import { DashboardSources } from "../context/dashboard-data-context";
import { spanOf } from "../engine/grid-engine";
import {
  GRID_COLS,
  GRID_ROWS,
  SIZE_LABELS,
  type WidgetInstance,
  type WidgetSize,
  type WidgetType,
} from "../engine/types";
import { type Cell, cellMetrics, pointerToTargetCell } from "../grid-geometry";
import { holdGesture } from "../hooks/held-gesture";
import { allowedSizesFor, widgetMeta } from "../registry/catalog";
import {
  type GalleryCategory,
  galleryCategory,
  galleryGroups,
  searchGallery,
} from "../registry/gallery";
import { galleryPreviewData } from "./gallery-preview-data";
import { ResizeGhost } from "./resize-ghost";
import { type TilePreview, WidgetFrame } from "./widget-frame";

export interface GalleryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Types offered (already permission, platform and agents filtered by the caller). */
  available: WidgetType[];
  /** The grid of the page on screen: previews take its cell size. */
  gridRef: RefObject<HTMLDivElement | null>;
  /** Whether this page has a free spot for the size (else "Add to a new page"). */
  fits: (size: WidgetSize) => boolean;
  /** Add to the page on screen; false when it can't fit (offer a new page). */
  onAdd: (type: WidgetType, size: WidgetSize) => boolean;
  onAddToNewPage: (type: WidgetType, size: WidgetSize) => void;
  /** Whether a widget of this size can land at this cell of the page on screen. */
  canPlaceAt: (type: WidgetType, size: WidgetSize, cell: Cell) => boolean;
  /** Place it there (the drag's drop). */
  onPlaceAt: (type: WidgetType, size: WidgetSize, cell: Cell) => void;
}

/** "4x2" → "4×2". */
const span = (size: WidgetSize) => size.replace("x", "×");

/** The widget list, which the category tabs control. */
const GALLERY_LIST_ID = "home-gallery-widgets";

/** Travel past which a press on the preview is a drag. */
const SLOP_PX = 6;

interface GridBox {
  left: number;
  top: number;
  stepX: number;
  stepY: number;
  gapX: number;
  gapY: number;
}

function measureGrid(grid: HTMLElement | null): GridBox | null {
  if (!grid) return null;
  const rect = grid.getBoundingClientRect();
  const cs = getComputedStyle(grid);
  const gapX = Number.parseFloat(cs.columnGap) || 0;
  const gapY = Number.parseFloat(cs.rowGap) || 0;
  const { stepX, stepY } = cellMetrics(rect, gapX, gapY);
  return { left: rect.left, top: rect.top, stepX, stepY, gapX, gapY };
}

/** A tile of `size` on this grid, outside and inside its 1 px border (floored, as the grid's). */
function tileOf(grid: GridBox | null, size: WidgetSize): TilePreview | null {
  if (!grid || grid.stepX <= 0) return null;
  const { w, h } = spanOf(size);
  const width = Math.floor(w * grid.stepX - grid.gapX);
  const height = Math.floor(h * grid.stepY - grid.gapY);
  return {
    outer: { width, height },
    inner: { width: width - 2, height: height - 2 },
  };
}

/** The page's grid, measured now and again as the window resizes. */
function useGridBox(gridRef: RefObject<HTMLDivElement | null>, open: boolean): GridBox | null {
  const [box, setBox] = useState<GridBox | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const grid = gridRef.current;
    const read = () => setBox(measureGrid(gridRef.current));
    read();
    if (!grid || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [gridRef, open]);
  return box;
}

/** A widget held over the page, from the gallery. */
interface Held {
  type: WidgetType;
  size: WidgetSize;
  preview: TilePreview;
  /** Where in the preview it was picked up (px). */
  grab: { x: number; y: number };
  pointer: { x: number; y: number };
  grid: GridBox;
  /** The cell it would land on, or null off the grid. */
  cell: Cell | null;
  fits: boolean;
}

export function GalleryDialog({
  open,
  onOpenChange,
  available,
  gridRef,
  fits,
  onAdd,
  onAddToNewPage,
  canPlaceAt,
  onPlaceAt,
}: GalleryDialogProps) {
  const groups = useMemo(() => galleryGroups(available), [available]);
  const [category, setCategory] = useState<GalleryCategory | null>(null);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<WidgetType | null>(null);
  const [sizes, setSizes] = useState<Partial<Record<WidgetType, WidgetSize>>>({});
  const [held, setHeld] = useState<Held | null>(null);
  const grid = useGridBox(gridRef, open || held !== null);
  const sample = useMemo(() => galleryPreviewData(), []);
  // A hold reads the page's latest callbacks, and stops if Home goes away.
  const latest = useRef({ canPlaceAt, onPlaceAt, onOpenChange });
  useEffect(() => {
    latest.current = { canPlaceAt, onPlaceAt, onOpenChange };
  });
  const abortHold = useRef<(() => void) | null>(null);
  useEffect(() => () => abortHold.current?.(), []);

  const searching = query.trim().length > 0;
  const current = groups.find((g) => g.category === category) ?? groups[0];
  const list = searching ? searchGallery(available, query) : (current?.types ?? []);
  // The list's head: the app's own words (a category, or how many matched).
  const listLabel = searching ? `${list.length} found` : (current?.category ?? "");
  const selected = chosen && list.includes(chosen) ? chosen : (list[0] ?? null);
  const sizeOf = (type: WidgetType): WidgetSize => {
    const pick = sizes[type];
    return pick && allowedSizesFor(type).includes(pick) ? pick : widgetMeta(type).defaultSize;
  };

  const add = (type: WidgetType) => {
    const size = sizeOf(type);
    if (fits(size) && onAdd(type, size)) onOpenChange(false);
    else {
      onAddToNewPage(type, size);
      onOpenChange(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          still
          showCloseButton={false}
          aria-describedby={undefined}
          // Focus the search, not the close button (its tooltip would pop up).
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const box = e.currentTarget as HTMLElement | null;
            box?.querySelector<HTMLInputElement>("input[role='searchbox']")?.focus();
          }}
          className="flex h-(--home-expanded-h) w-(--home-expanded-w) max-w-none flex-col gap-0 overflow-hidden p-0"
        >
          <div className="flex h-(--home-expanded-head-h) shrink-0 items-center gap-2.5 border-b border-border pr-2.5 pl-4">
            <DialogTitle className="truncate font-sans text-base font-semibold">
              Add a widget
            </DialogTitle>
            <span className="flex-1" />
            <DialogClose asChild>
              <IconButton icon={X} label="Close" />
            </DialogClose>
          </div>

          <div className="flex min-h-0 flex-1 gap-6 px-4 pt-3.5 pb-4">
            <div className="flex w-(--home-gallery-cats-w) shrink-0 flex-col xl:w-(--home-gallery-cats-w-wide)">
              <GallerySearch value={query} onChange={setQuery} />
              {searching ? null : (
                <Categories
                  groups={groups.map((g) => ({ category: g.category, count: g.types.length }))}
                  current={current?.category ?? null}
                  onPick={(next) => {
                    setCategory(next);
                    setChosen(null);
                  }}
                />
              )}
            </div>

            <div className="flex w-(--home-gallery-list-w) shrink-0 flex-col gap-1 overflow-y-auto scrollbar-thin xl:w-(--home-gallery-list-w-wide)">
              <Eyebrow as="p" className="flex h-8 shrink-0 items-center">
                {listLabel}
              </Eyebrow>
              <WidgetList
                types={list}
                selected={selected}
                searching={searching}
                onPick={setChosen}
                onAdd={add}
              />
              {searching && list.length === 0 ? (
                <p className="py-1.5 text-sm text-subtle-foreground">No widget by that name</p>
              ) : null}
            </div>

            <div className="flex min-w-0 flex-1 flex-col overflow-auto scrollbar-thin">
              {selected ? (
                <Chosen
                  type={selected}
                  size={sizeOf(selected)}
                  preview={tileOf(grid, sizeOf(selected))}
                  sample={sample}
                  fits={fits(sizeOf(selected))}
                  onSize={(size) => setSizes((prev) => ({ ...prev, [selected]: size }))}
                  onAdd={() => add(selected)}
                  onPickUp={(e, preview) => {
                    const from = { x: e.clientX, y: e.clientY };
                    const rect = e.currentTarget.getBoundingClientRect();
                    const grab = { x: e.clientX - rect.left, y: e.clientY - rect.top };
                    abortHold.current = startHold({
                      from,
                      pointerId: e.pointerId,
                      start: () => {
                        const box = measureGrid(gridRef.current);
                        if (!box) return null;
                        latest.current.onOpenChange(false);
                        return { type: selected, size: sizeOf(selected), preview, grab, grid: box };
                      },
                      onMove: setHeld,
                      canPlaceAt: (type, size, cell) => latest.current.canPlaceAt(type, size, cell),
                      onDrop: (h) => {
                        abortHold.current = null;
                        if (h?.cell && h.fits) latest.current.onPlaceAt(h.type, h.size, h.cell);
                        else if (h) latest.current.onOpenChange(true);
                      },
                    });
                  }}
                />
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {held ? <HeldWidget held={held} sample={sample} /> : null}
    </>
  );
}

/**
 * The hold: past the slop it starts (the box closes), follows the pointer and
 * resolves the cell under the preview's top-left each move; it ends on
 * pointerup, pointercancel, a move with no button down, or Escape. While held
 * it counts as Home's gesture, so the page keys wait. Returns an abort that
 * drops it quietly (Home unmounting).
 */
function startHold(args: {
  from: { x: number; y: number };
  pointerId: number;
  start: () => Omit<Held, "pointer" | "cell" | "fits"> | null;
  onMove: (held: Held | null) => void;
  canPlaceAt: (type: WidgetType, size: WidgetSize, cell: Cell) => boolean;
  onDrop: (held: Held | null) => void;
}): () => void {
  let base: Omit<Held, "pointer" | "cell" | "fits"> | null = null;
  let last: Held | null = null;
  let release: (() => void) | null = null;

  const resolve = (x: number, y: number): Held | null => {
    if (!base) return null;
    const { grid, size, grab } = base;
    const tl = { x: x - grab.x, y: y - grab.y };
    const right = grid.left + GRID_COLS * grid.stepX;
    const bottom = grid.top + GRID_ROWS * grid.stepY;
    const over = x >= grid.left && x <= right && y >= grid.top && y <= bottom;
    const cell = over
      ? pointerToTargetCell({
          originalCell: { x: 0, y: 0 },
          delta: { x: tl.x - grid.left, y: tl.y - grid.top },
          size,
          metrics: { stepX: grid.stepX, stepY: grid.stepY },
        })
      : null;
    return {
      ...base,
      pointer: { x, y },
      cell,
      fits: cell ? args.canPlaceAt(base.type, size, cell) : false,
    };
  };

  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    document.body.style.userSelect = "";
    release?.();
  };
  const end = (drop: boolean) => {
    stop();
    const held = last;
    args.onMove(null);
    if (base) args.onDrop(drop ? held : held && { ...held, cell: null });
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== args.pointerId) return;
    if (e.buttons === 0) {
      end(false);
      return;
    }
    if (!base) {
      if (Math.hypot(e.clientX - args.from.x, e.clientY - args.from.y) <= SLOP_PX) return;
      base = args.start();
      if (!base) {
        end(false);
        return;
      }
      release = holdGesture();
      document.body.style.userSelect = "none";
    }
    e.preventDefault();
    last = resolve(e.clientX, e.clientY);
    args.onMove(last);
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== args.pointerId) return;
    end(true);
  };
  const cancel = () => end(false);
  const key = (e: globalThis.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    // Before the slop the box is still up: Escape closes it, and the press is over.
    if (!base) {
      end(false);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    end(false);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
  return stop;
}

/** The held widget under the pointer, and where it would land on the page. */
function HeldWidget({
  held,
  sample,
}: {
  held: Held;
  sample: ReturnType<typeof galleryPreviewData>;
}) {
  const { grid, cell, size } = held;
  const { w, h } = spanOf(size);
  const instance = previewInstance(held.type, size);
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-(--z-overlay)">
      {cell ? (
        <ResizeGhost
          fits={held.fits}
          label={held.fits ? span(size) : `No room for ${span(size)}`}
          // Geometry: the cells it would cover, on the page's grid.
          style={{
            left: grid.left + cell.x * grid.stepX,
            top: grid.top + cell.y * grid.stepY,
            width: w * grid.stepX - grid.gapX,
            height: h * grid.stepY - grid.gapY,
          }}
          className="absolute"
        />
      ) : null}
      <div
        className="absolute opacity-90 shadow-lg"
        // Geometry: follows the pointer where it was picked up.
        style={{ left: held.pointer.x - held.grab.x, top: held.pointer.y - held.grab.y }}
      >
        <DashboardSources value={sample}>
          <WidgetFrame widget={instance} preview={held.preview} />
        </DashboardSources>
      </div>
    </div>,
    document.body,
  );
}

function previewInstance(type: WidgetType, size: WidgetSize): WidgetInstance {
  return {
    id: `gallery-${type}`,
    type,
    size,
    x: 0,
    y: 0,
    config: { ...widgetMeta(type).defaultConfig },
  };
}

function GallerySearch({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return (
    <label className="mb-2.5 flex h-8 items-center gap-2 rounded-md px-2.5 ring-1 ring-border ring-inset focus-within:ring-2 focus-within:ring-ring">
      <Search className="size-icon-sm shrink-0 text-subtle-foreground" aria-hidden />
      <input
        type="text"
        role="searchbox"
        aria-label="Search widgets"
        placeholder="Search widgets"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // ↓ goes to the chosen widget in the list.
          if (e.key !== "ArrowDown") return;
          const box = e.currentTarget.closest("[role='dialog']");
          const option = box?.querySelector<HTMLElement>("[role='option'][tabindex='0']");
          if (option) {
            e.preventDefault();
            option.focus();
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-subtle-foreground"
      />
    </label>
  );
}

/** ↑/↓ (and Home/End) move focus through a list's items and pick the one reached. */
function listKeys<T>(
  e: KeyboardEvent<HTMLElement>,
  items: readonly T[],
  current: T | null,
  pick: (item: T) => void,
) {
  const i = current === null ? -1 : items.indexOf(current);
  let next = i;
  if (e.key === "ArrowDown") next = Math.min(items.length - 1, i + 1);
  else if (e.key === "ArrowUp") next = Math.max(0, i - 1);
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = items.length - 1;
  else return;
  e.preventDefault();
  const item = items[next];
  if (item === undefined) return;
  pick(item);
  const buttons = e.currentTarget.querySelectorAll<HTMLElement>("[data-gallery-item]");
  buttons[next]?.focus();
}

const ROW =
  "-mx-2 flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-left text-sm whitespace-nowrap text-muted-foreground hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const ROW_ON = "bg-state-hover text-foreground";

function Categories({
  groups,
  current,
  onPick,
}: {
  groups: { category: GalleryCategory; count: number }[];
  current: GalleryCategory | null;
  onPick: (category: GalleryCategory) => void;
}) {
  const names = groups.map((g) => g.category);
  return (
    <div
      role="tablist"
      aria-orientation="vertical"
      aria-label="Categories"
      className="flex flex-col"
      onKeyDown={(e) => listKeys(e, names, current, onPick)}
    >
      {groups.map(({ category, count }) => {
        const on = category === current;
        return (
          <button
            key={category}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={GALLERY_LIST_ID}
            aria-label={category}
            tabIndex={on ? 0 : -1}
            data-gallery-item=""
            onClick={() => onPick(category)}
            className={cn(ROW, on && ROW_ON)}
          >
            <span className="truncate">{category}</span>
            <span className="ml-auto text-xs text-subtle-foreground tabular-nums">{count}</span>
          </button>
        );
      })}
    </div>
  );
}

function WidgetList({
  types,
  selected,
  searching,
  onPick,
  onAdd,
}: {
  types: readonly WidgetType[];
  selected: WidgetType | null;
  searching: boolean;
  onPick: (type: WidgetType) => void;
  onAdd: (type: WidgetType) => void;
}) {
  return (
    <div
      id={GALLERY_LIST_ID}
      role="listbox"
      aria-label="Widgets"
      className="flex flex-col"
      onKeyDown={(e) => {
        if (e.key === "Enter" && selected) {
          e.preventDefault();
          onAdd(selected);
          return;
        }
        listKeys(e, types, selected, onPick);
      }}
    >
      {types.map((type) => {
        const on = type === selected;
        const meta = widgetMeta(type);
        return (
          <button
            key={type}
            type="button"
            role="option"
            aria-selected={on}
            aria-label={meta.label}
            tabIndex={on ? 0 : -1}
            data-gallery-item=""
            onClick={() => onPick(type)}
            className={cn(ROW, on && ROW_ON)}
          >
            <span className="truncate">{meta.label}</span>
            <span className="ml-auto text-xs text-subtle-foreground">
              {searching ? galleryCategory(type) : meta.sizes.map(span).join(", ")}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Chosen({
  type,
  size,
  preview,
  sample,
  fits,
  onSize,
  onAdd,
  onPickUp,
}: {
  type: WidgetType;
  size: WidgetSize;
  preview: TilePreview | null;
  sample: ReturnType<typeof galleryPreviewData>;
  fits: boolean;
  onSize: (size: WidgetSize) => void;
  onAdd: () => void;
  onPickUp: (e: ReactPointerEvent<HTMLDivElement>, preview: TilePreview) => void;
}) {
  const meta = widgetMeta(type);
  return (
    <div className="flex flex-col items-start">
      {preview ? (
        <div
          data-gallery-preview=""
          className="shrink-0 cursor-grab touch-none"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            onPickUp(e, preview);
          }}
        >
          <DashboardSources value={sample}>
            <WidgetFrame widget={previewInstance(type, size)} preview={preview} />
          </DashboardSources>
        </div>
      ) : null}
      <div className="mt-3.5 flex items-center gap-3">
        <span className="font-sans text-base font-semibold whitespace-nowrap text-foreground">
          {meta.label}
        </span>
        {meta.sizes.length > 1 ? (
          <SegmentedControl
            aria-label={`${meta.label} size`}
            size="sm"
            value={size}
            items={meta.sizes.map((s) => ({
              value: s,
              label: span(s),
              ariaLabel: `${SIZE_LABELS[s]}, ${span(s)}`,
            }))}
            onValueChange={(next) => {
              if (next) onSize(next as WidgetSize);
            }}
          />
        ) : (
          <span className="text-xs text-subtle-foreground">{span(size)}</span>
        )}
      </div>
      {fits ? (
        <div className="mt-3 flex items-center gap-3">
          <Button size="sm" onClick={onAdd}>
            Add to this page
          </Button>
          <span className="text-xs whitespace-nowrap text-subtle-foreground">
            or drag it onto the page
          </span>
        </div>
      ) : (
        <div className="mt-3 flex items-center gap-3">
          <span className="text-xs whitespace-nowrap text-subtle-foreground">
            This page is full.
          </span>
          <Button size="sm" onClick={onAdd}>
            Add to a new page
          </Button>
        </div>
      )}
    </div>
  );
}
