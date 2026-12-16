// The bounded-grid engine — the risk core of the dashboard rebuild (DB-1).
//
// Pure, immutable, deterministic. Zero React/DOM imports so it can
// be exhaustively unit-tested and reused from anywhere. Everything here operates
// on plain `WidgetInstance[]` and returns NEW arrays and NEW widget objects, each
// with a freshly shallow-copied `config` — inputs are never mutated (the "a
// rejected drop leaves the layout byte-identical" contract, AC3, depends on this).
// `config` values are opaque JSON the engine never reads or writes; the shallow
// copy severs the top-level reference (deeply-nested config the app still edits
// immutably — replace, never mutate in place).
//
// The model is iOS/iPadOS home-screen physics on a fixed 8×4 that never scrolls:
//   • widgets exist only at the six size spans (1×1 … 8×2, HW-1);
//   • dragging pushes neighbours out of the way and gaps auto-close up-then-left;
//   • nothing can ever be placed or pushed outside the bounds — a drop that can't
//     be resolved is REJECTED (returns null → the UI snaps back). Never wrap.
//
// Completeness note: `resolveDrag` uses greedy nearest-free relocation for
// displaced widgets, not an exhaustive packer. It never produces an invalid
// layout, always terminates, and rejects conservatively — on a nearly-full grid
// it may reject a drop that a global rearrangement could technically fit. That is
// acceptable-by-design (reject == snap-back); correctness/termination/no-overlap
// are the guarantees, not maximal packing.

import type {
  DashboardLayout,
  DashboardPage,
  PageScope,
  PageScopeKind,
  Rect,
  UnknownScopeKind,
  UnknownWidgetKind,
  WidgetInstance,
  WidgetKind,
  WidgetSize,
  WidgetType,
} from "./types";
import {
  GRID_COLS,
  GRID_ROWS,
  LAYOUT_VERSION,
  PAGE_SCOPE_KINDS,
  SIZE_SPANS,
  V1_SIZE_MAP,
  WIDGET_SIZES,
  WIDGET_TYPES,
} from "./types";

// ── Primitives ──────────────────────────────────────────────────────────────

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** A fresh widget object with a freshly shallow-copied config (and stack) — the output unit. */
function cloneWidget(w: WidgetInstance): WidgetInstance {
  const copy: WidgetInstance = { ...w, config: { ...w.config } };
  if (w.stack) copy.stack = w.stack.map((entry) => ({ ...entry }));
  return copy;
}

const KNOWN_TYPES: ReadonlySet<string> = new Set(WIDGET_TYPES);

/** True for a kind this client can draw; false for one a newer client saved (kept, never dropped). */
export function isKnownKind(kind: string): kind is WidgetType {
  return KNOWN_TYPES.has(kind);
}

/** Cell span for a size preset. */
export function spanOf(size: WidgetSize): { w: number; h: number } {
  return SIZE_SPANS[size];
}

/** The grid rectangle a placed widget occupies. */
export function rectOf(widget: WidgetInstance): Rect {
  const { w, h } = spanOf(widget.size);
  return { x: widget.x, y: widget.y, w, h };
}

/** True when the rect sits fully inside the 8×4 grid. */
export function inBounds(r: Rect): boolean {
  return r.x >= 0 && r.y >= 0 && r.x + r.w <= GRID_COLS && r.y + r.h <= GRID_ROWS;
}

/** Axis-aligned overlap test (touching edges do NOT overlap). */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Can `rect` be placed given `occupants`, ignoring the widgets in `ignoreIds`? */
export function canPlace(
  occupants: readonly WidgetInstance[],
  rect: Rect,
  ignoreIds: ReadonlySet<string> = EMPTY_SET,
): boolean {
  if (!inBounds(rect)) return false;
  for (const w of occupants) {
    if (ignoreIds.has(w.id)) continue;
    if (overlaps(rect, rectOf(w))) return false;
  }
  return true;
}

const EMPTY_SET: ReadonlySet<string> = new Set();

/** Reading-order comparator: top-to-bottom, then left-to-right, id as a stable tiebreak. */
function byReadingOrder(a: WidgetInstance, b: WidgetInstance): number {
  return a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// ── Placement queries ───────────────────────────────────────────────────────

/**
 * First free slot for a span, scanning in reading order (row-major). Returns the
 * top-left cell, or null when nothing fits. `ignoreIds` lets a widget ignore its
 * own current footprint when searching (used by resize).
 */
export function findFirstFit(
  widgets: readonly WidgetInstance[],
  span: { w: number; h: number },
  ignoreIds: ReadonlySet<string> = EMPTY_SET,
): { x: number; y: number } | null {
  for (let y = 0; y <= GRID_ROWS - span.h; y++) {
    for (let x = 0; x <= GRID_COLS - span.w; x++) {
      if (canPlace(widgets, { x, y, w: span.w, h: span.h }, ignoreIds)) {
        return { x, y };
      }
    }
  }
  return null;
}

// ── Compaction ──────────────────────────────────────────────────────────────

/**
 * Gravity: slide every widget as far up as it can go, then as far left, repeated
 * to a fixpoint so gaps close (AC3). Deterministic (reading-order sweep) and
 * idempotent — `compact(compact(x))` deep-equals `compact(x)`. Output preserves
 * the input array's order; only x/y change. Widgets in `pinnedIds` never move
 * (used to hold the actively-dragged widget under the cursor during a preview).
 */
export function compact(
  widgets: readonly WidgetInstance[],
  pinnedIds: ReadonlySet<string> = EMPTY_SET,
): WidgetInstance[] {
  let current: WidgetInstance[] = widgets.map(cloneWidget);
  // Each move strictly lowers a widget's (y*COLS + x), so the process converges;
  // the cap is a defensive backstop far above any real convergence bound.
  const cap = GRID_COLS * GRID_ROWS * current.length + 1;

  for (let pass = 0; pass < cap; pass++) {
    let moved = false;
    const order = [...current].sort(byReadingOrder);
    for (const w of order) {
      if (pinnedIds.has(w.id)) continue;
      const span = spanOf(w.size);
      const others = current.filter((o) => o.id !== w.id);
      let nx = w.x;
      let ny = w.y;
      while (ny > 0 && canPlace(others, { x: nx, y: ny - 1, w: span.w, h: span.h })) ny--;
      while (nx > 0 && canPlace(others, { x: nx - 1, y: ny, w: span.w, h: span.h })) nx--;
      if (nx !== w.x || ny !== w.y) {
        current = current.map((o) => (o.id === w.id ? { ...o, x: nx, y: ny } : o));
        moved = true;
      }
    }
    if (!moved) break;
  }
  return current;
}

// ── Drag resolution (the crux) ──────────────────────────────────────────────

/** Fits `rect` against a set of already-settled rects (bounds + no overlap). */
function fitsAgainst(rect: Rect, settled: ReadonlyMap<string, Rect>): boolean {
  if (!inBounds(rect)) return false;
  for (const r of settled.values()) {
    if (overlaps(rect, r)) return false;
  }
  return true;
}

/**
 * Place one displaced widget: keep its start position if still free, else slide
 * it to the nearest free slot (Manhattan distance, reading-order tiebreak) so it
 * "gets out of the way" of the settled set. Null when nothing fits.
 */
function placeNearest(
  start: Rect,
  span: { w: number; h: number },
  settled: ReadonlyMap<string, Rect>,
): Rect | null {
  if (fitsAgainst(start, settled)) return start;

  let best: Rect | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let y = 0; y <= GRID_ROWS - span.h; y++) {
    for (let x = 0; x <= GRID_COLS - span.w; x++) {
      const candidate: Rect = { x, y, w: span.w, h: span.h };
      if (!fitsAgainst(candidate, settled)) continue;
      // Distance first, then reading order — a stable, deterministic pick.
      const score = (Math.abs(x - start.x) + Math.abs(y - start.y)) * 100 + y * GRID_COLS + x;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
  }
  return best;
}

/**
 * Resolve a drag of `activeId` to `target` (top-left cell). The active widget is
 * pinned at the clamped target; every other widget keeps its spot if free, or is
 * relocated to its nearest free slot. Result is then compacted with active still
 * pinned (so the drop target doesn't drift under the cursor during a live preview).
 *
 * Returns a full new placement, or **null** when some widget can't be placed —
 * the caller treats null as "reject", keeping the previous layout untouched.
 */
export function resolveDrag(
  widgets: readonly WidgetInstance[],
  activeId: string,
  target: { x: number; y: number },
): WidgetInstance[] | null {
  const active = widgets.find((w) => w.id === activeId);
  if (!active) return null;

  const aSpan = spanOf(active.size);
  const aRect: Rect = {
    x: clamp(Math.round(target.x), 0, GRID_COLS - aSpan.w),
    y: clamp(Math.round(target.y), 0, GRID_ROWS - aSpan.h),
    w: aSpan.w,
    h: aSpan.h,
  };

  const settled = new Map<string, Rect>();
  settled.set(activeId, aRect);

  // Place the rest in reading order of their ORIGINAL positions, preferring their
  // own spot and only relocating those the active widget (or an earlier
  // relocation) displaced. One placement per widget → guaranteed termination.
  const rest = widgets.filter((w) => w.id !== activeId).sort(byReadingOrder);
  for (const w of rest) {
    const span = spanOf(w.size);
    const placed = placeNearest({ x: w.x, y: w.y, w: span.w, h: span.h }, span, settled);
    if (!placed) return null; // no room for everyone → reject the whole drag
    settled.set(w.id, placed);
  }

  const resolved = widgets.map((w) => {
    const r = settled.get(w.id) as Rect;
    return { ...w, x: r.x, y: r.y };
  });
  return compact(resolved, new Set([activeId]));
}

// ── Mutations ───────────────────────────────────────────────────────────────

/**
 * Add a widget at the first free slot for its size. Returns the extended,
 * compact layout, or null when the grid is full (the gallery then offers a new
 * page). The instance's incoming x/y are ignored — placement is chosen.
 */
export function addWidget(
  widgets: readonly WidgetInstance[],
  instance: WidgetInstance,
): WidgetInstance[] | null {
  const pos = findFirstFit(widgets, spanOf(instance.size));
  if (!pos) return null;
  return [...widgets.map(cloneWidget), cloneWidget({ ...instance, x: pos.x, y: pos.y })];
}

/** Remove a widget and close the gap it left (full compaction). Never fails. */
export function removeWidget(widgets: readonly WidgetInstance[], id: string): WidgetInstance[] {
  return compact(widgets.filter((w) => w.id !== id));
}

/**
 * Change a widget's size in place. The bigger/smaller footprint is anchored at
 * the widget's current (clamped) position and neighbours are pushed via the same
 * resolver. Returns null when it can't fit — the caller keeps the old size.
 */
export function resizeWidget(
  widgets: readonly WidgetInstance[],
  id: string,
  newSize: WidgetSize,
): WidgetInstance[] | null {
  const target = widgets.find((w) => w.id === id);
  if (!target) return null;
  if (target.size === newSize) return widgets.map(cloneWidget);

  const span = spanOf(newSize);
  const resized = widgets.map((w) => (w.id === id ? { ...w, size: newSize } : w));
  const anchor = {
    x: clamp(target.x, 0, GRID_COLS - span.w),
    y: clamp(target.y, 0, GRID_ROWS - span.h),
  };
  return resolveDrag(resized, id, anchor);
}

/** Commit a previewed layout: full gravity so nothing floats after a drop. */
export function commitLayout(widgets: readonly WidgetInstance[]): WidgetInstance[] {
  return compact(widgets);
}

// ── Page-level ops (DB-4) ────────────────────────────────────────────────────
//
// A layout is one-or-more pages; these are the pure, immutable page mutations the
// pager/edit-mode wire to. Widget geometry stays per-page; nothing here touches
// the grid math above.

/** Append a fresh empty page. The caller supplies a unique id (a uuid at the app layer). */
export function addPage(layout: DashboardLayout, newPageId: string): DashboardLayout {
  return { version: LAYOUT_VERSION, pages: [...layout.pages, { id: newPageId, widgets: [] }] };
}

/**
 * Remove a page. No-op when it's the last one — a dashboard always keeps ≥1 page
 * (AC5, the "can't delete the last page away" edge case) — and no-op when the id
 * isn't present, so callers never have to guard.
 */
export function removePage(layout: DashboardLayout, pageId: string): DashboardLayout {
  if (layout.pages.length <= 1) return layout;
  const pages = layout.pages.filter((p) => p.id !== pageId);
  if (pages.length === layout.pages.length) return layout;
  return { version: LAYOUT_VERSION, pages };
}

/** Replace one page's widgets (the drag/resize/remove commit target). New layout, no mutation. */
export function setPageWidgets(
  layout: DashboardLayout,
  pageId: string,
  widgets: WidgetInstance[],
): DashboardLayout {
  return {
    version: LAYOUT_VERSION,
    pages: layout.pages.map((p) => (p.id === pageId ? { ...p, widgets } : p)),
  };
}

/**
 * Merge a config patch into a widget (found by id across all pages). Position-
 * preserving — a config change never moves/compacts widgets (DB-6). Immutable:
 * fresh page/widget/config objects. Used by self-configuring widgets (Weather
 * city, Countdown target, Pinned entity) and DB-8's config popover.
 */
export function updateWidgetConfig(
  layout: DashboardLayout,
  id: string,
  patch: Record<string, unknown>,
): DashboardLayout {
  return {
    version: LAYOUT_VERSION,
    pages: layout.pages.map((page) => ({
      ...page,
      widgets: page.widgets.map((w) =>
        w.id === id ? { ...w, config: { ...w.config, ...patch } } : w,
      ),
    })),
  };
}

// ── Sanitisation (AC11, HW-1) ───────────────────────────────────────────────
//
// Persisted JSONB is untrusted (hand-edited rows, older/newer clients, partial
// writes). Every load runs through here so a corrupt layout degrades to a valid
// grid — never a crash, never an overlap, never an out-of-bounds cell.
// Hand-rolled (no schema lib) to keep the engine dependency-free and the repair
// rules explicit.
//
// Layout v1's sizes (S/M/L/XL) convert on read: each preset becomes the v2 size
// with the same span, so every tile keeps its place. The two size vocabularies
// never overlap, so a size reads the same whatever the version says. The
// result is always v2; it reaches the cloud only on the next real save (DF-12).
// A kind this client doesn't know is kept as it is (a newer client saved it).

const KNOWN_SIZES: ReadonlySet<string> = new Set(WIDGET_SIZES);
const V1_SIZES: Readonly<Record<string, WidgetSize>> = V1_SIZE_MAP;
const SCOPE_KINDS: ReadonlySet<string> = new Set(PAGE_SCOPE_KINDS);
function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const WIDGET_KEYS: ReadonlySet<string> = new Set([
  "id",
  "type",
  "size",
  "x",
  "y",
  "config",
  "stack",
]);
const PAGE_KEYS: ReadonlySet<string> = new Set(["id", "name", "scope", "when", "widgets"]);
const SCOPE_KEYS: ReadonlySet<string> = new Set(["kind", "id", "label", "entity"]);

/**
 * The fields of `raw` this client doesn't read, copied as they are: a newer
 * client's additions survive this client's next save (last writer wins).
 */
function unreadFields(
  raw: Record<string, unknown>,
  read: ReadonlySet<string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (read.has(key) || key === "__proto__") continue;
    // A deep copy: a sanitised layout never aliases the untrusted parsed JSONB.
    out[key] = structuredClone(value);
  }
  return out;
}

function areaOf(size: WidgetSize): number {
  return SIZE_SPANS[size].w * SIZE_SPANS[size].h;
}

/**
 * Read a stored size id. A v1 preset maps to its span; the six ids stay. A "WxH" id
 * this client doesn't have (a newer client's size) becomes the largest known
 * size inside that span, so the widget survives; anything else is unusable.
 */
function readSize(raw: unknown): WidgetSize | null {
  if (typeof raw !== "string") return null;
  // The two vocabularies never overlap, so either reads in either version: a
  // mislabelled blob keeps its widgets instead of losing all of them.
  if (Object.prototype.hasOwnProperty.call(V1_SIZES, raw)) return V1_SIZES[raw]!;
  if (KNOWN_SIZES.has(raw)) return raw as WidgetSize;
  const span = /^(\d+)x(\d+)$/.exec(raw);
  if (!span) return null;
  const w = Number(span[1]);
  const h = Number(span[2]);
  const inside = WIDGET_SIZES.filter((s) => SIZE_SPANS[s].w <= w && SIZE_SPANS[s].h <= h);
  // Largest area first; ties keep WIDGET_SIZES order.
  return [...inside].sort((a, b) => areaOf(b) - areaOf(a))[0] ?? null;
}

/**
 * Coerce one raw widget into a valid `WidgetInstance`, or null if unusable (no
 * id, no kind or no readable size). An unknown kind is NOT unusable: it's kept.
 * Position is NOT clamped here — that's the page repairer's job, which also
 * resolves overlaps (a widget's clamped-but-overlapping spot must be relocated,
 * which needs the whole-page context).
 */
export function sanitizeWidget(raw: unknown): WidgetInstance | null {
  if (!isObject(raw)) return null;
  const { id, type } = raw;
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof type !== "string" || type.length === 0) return null;
  const size = readSize(raw.size);
  if (!size) return null;

  const x = Number.isFinite(raw.x) ? Math.trunc(raw.x as number) : 0;
  const y = Number.isFinite(raw.y) ? Math.trunc(raw.y as number) : 0;
  // Shallow-copy so a sanitised layout never aliases the untrusted parsed JSONB.
  const config = isObject(raw.config) ? { ...(raw.config as Record<string, unknown>) } : {};
  const kind: WidgetKind = isKnownKind(type) ? type : (type as UnknownWidgetKind);

  const widget: WidgetInstance = {
    ...unreadFields(raw, WIDGET_KEYS),
    id,
    type: kind,
    size,
    x,
    y,
    config,
  };
  if (Array.isArray(raw.stack)) {
    widget.stack = raw.stack.filter(isObject).map((entry) => structuredClone(entry));
  }
  return widget;
}

/**
 * Repair a page's widgets into a legal arrangement: drop unusable/duplicate
 * entries, clamp into bounds, relocate anything that would overlap. The result
 * is always overlap-free and in-bounds. It compacts only when a repair moved or
 * dropped something: a legal page keeps its gaps (a replaced kind's freed cells
 * stay empty, HW-1), and every page a commit saved was already compacted.
 */
function repairWidgets(rawWidgets: unknown): WidgetInstance[] {
  const list = Array.isArray(rawWidgets) ? rawWidgets : [];
  const accepted: WidgetInstance[] = [];
  const seenIds = new Set<string>();
  let repaired = false;

  for (const raw of list) {
    const widget = sanitizeWidget(raw);
    if (!widget || seenIds.has(widget.id)) {
      repaired = true; // unusable, or a duplicate id (first occurrence wins)
      continue;
    }
    seenIds.add(widget.id);

    const span = spanOf(widget.size);
    const clamped = {
      x: clamp(widget.x, 0, GRID_COLS - span.w),
      y: clamp(widget.y, 0, GRID_ROWS - span.h),
    };
    if (clamped.x !== widget.x || clamped.y !== widget.y) repaired = true;
    if (canPlace(accepted, { x: clamped.x, y: clamped.y, w: span.w, h: span.h })) {
      accepted.push({ ...widget, x: clamped.x, y: clamped.y });
    } else {
      repaired = true;
      const pos = findFirstFit(accepted, span);
      if (pos) accepted.push({ ...widget, x: pos.x, y: pos.y });
      // else: grid over-full → drop the extra widget rather than overlap.
    }
  }
  return repaired ? compact(accepted) : accepted;
}

/** True for a scope kind this client can follow; false for one a newer client saved (kept). */
export function isKnownScopeKind(kind: string): kind is PageScopeKind {
  return SCOPE_KINDS.has(kind);
}

function sanitizeScope(raw: unknown): PageScope | undefined {
  if (!isObject(raw)) return undefined;
  const { kind, id } = raw;
  if (typeof kind !== "string" || kind.length === 0) return undefined;
  if (typeof id !== "string" || id.length === 0) return undefined;
  const scope: PageScope = {
    ...unreadFields(raw, SCOPE_KEYS),
    kind: isKnownScopeKind(kind) ? kind : (kind as UnknownScopeKind),
    id,
  };
  if (typeof raw.label === "string" && raw.label.length > 0) scope.label = raw.label;
  if (raw.entity === "contact" || raw.entity === "company") scope.entity = raw.entity;
  // A newer client's entity is kept as it is (this one follows the id alone).
  else if (typeof raw.entity === "string") Object.assign(scope, { entity: raw.entity });
  return scope;
}

function sanitizePage(raw: unknown, index: number): DashboardPage {
  const obj = isObject(raw) ? raw : {};
  const id = typeof obj.id === "string" && obj.id.length > 0 ? obj.id : `page-${index}`;
  const page: DashboardPage = {
    ...unreadFields(obj, PAGE_KEYS),
    id,
    widgets: repairWidgets(obj.widgets),
  };
  if (typeof obj.name === "string" && obj.name.length > 0) page.name = obj.name;
  const scope = sanitizeScope(obj.scope);
  if (scope) page.scope = scope;
  if (isObject(obj.when)) page.when = structuredClone(obj.when);
  return page;
}

/**
 * Turn an untrusted stored value (v1 or v2) into a valid v2 `DashboardLayout`.
 * Guarantees: version 2, ≥1 page, unique page ids, every page overlap-free and
 * in-bounds, unknown kinds kept.
 */
export function sanitizeLayout(raw: unknown): DashboardLayout {
  const obj = isObject(raw) ? raw : {};
  const rawPages = Array.isArray(obj.pages) ? obj.pages : [];

  const usedIds = new Set<string>();
  const pages: DashboardPage[] = rawPages.map((p, i) => {
    let page = sanitizePage(p, i);
    if (usedIds.has(page.id)) page = { ...page, id: `page-${i}` };
    usedIds.add(page.id);
    return page;
  });

  if (pages.length === 0) pages.push({ id: "page-0", widgets: [] });
  return { version: LAYOUT_VERSION, pages };
}

/**
 * Fit every widget to a size its type still offers (a type may drop a size:
 * chat's widget dropped L in CV-22). A saved size the type no longer has
 * becomes the largest allowed size that fits inside its old span, so the page
 * stays overlap-free. Nothing moves: the cells it frees stay empty (AC2, HW-40;
 * it used to compact the page, which moved its neighbours). `allowed` comes
 * from the catalog (the engine stays dependency-free).
 */
export function fitAllowedSizes(
  layout: DashboardLayout,
  allowed: (type: WidgetType) => readonly WidgetSize[],
): DashboardLayout {
  let changed = false;
  const pages = layout.pages.map((page) => {
    let pageChanged = false;
    const widgets = page.widgets.map((w) => {
      // A kind this client doesn't know keeps the size its newer client saved.
      if (!isKnownKind(w.type)) return w;
      const sizes = allowed(w.type);
      if (sizes.length === 0 || sizes.includes(w.size)) return w;
      const old = spanOf(w.size);
      const inside = sizes
        .filter((s) => spanOf(s).w <= old.w && spanOf(s).h <= old.h)
        .sort((a, b) => spanOf(b).w * spanOf(b).h - spanOf(a).w * spanOf(a).h);
      const size = inside[0];
      // No allowed size fits inside the old span: it keeps its size.
      if (!size) return w;
      pageChanged = true;
      return { ...w, size, config: { ...w.config } };
    });
    if (!pageChanged) return page;
    changed = true;
    return { ...page, widgets };
  });
  return changed ? { ...layout, pages } : layout;
}

// ── Replacing a kind (HW-1; used by the widget blocks, HW-10 onwards) ────────
//
// A widget block that builds a successor (e.g. `pomodoro` → Focus timer) turns
// the saved tiles of the old kind into the new one, so a saved layout keeps its
// widgets (AC2). Never compacts: the cells a smaller successor frees stay empty.

export interface ReplaceKindOptions {
  /** Id for the page added when no page has room. Default: the first unused "page-N". */
  newPageId?: () => string;
  /**
   * On a page with a tile of kind `from`, the tiles already of kind `to` merge
   * too, and are kept first (HW-35: Recently linked folds into Activity, which
   * keeps its kind, so a page with both keeps its Activity tile).
   */
  mergeExisting?: boolean;
}

/**
 * Offered sizes nearest to `from` first: by span distance (|Δw| + |Δh|), then
 * the smaller footprint (it stays inside the old cells), then size order.
 */
function nearestSizes(from: WidgetSize, offered: readonly WidgetSize[]): WidgetSize[] {
  // A successor that offers nothing keeps the tile's size.
  if (offered.length === 0) return [from];
  const a = spanOf(from);
  const distance = (s: WidgetSize) => Math.abs(spanOf(s).w - a.w) + Math.abs(spanOf(s).h - a.h);
  const area = (s: WidgetSize) => spanOf(s).w * spanOf(s).h;
  return [...offered].sort(
    (x, y) =>
      distance(x) - distance(y) ||
      area(x) - area(y) ||
      WIDGET_SIZES.indexOf(x) - WIDGET_SIZES.indexOf(y),
  );
}

function unusedPageId(pages: readonly DashboardPage[]): string {
  const used = new Set(pages.map((p) => p.id));
  let n = pages.length;
  while (used.has(`page-${n}`)) n++;
  return `page-${n}`;
}

/**
 * Replace every saved tile of kind `from` with kind `to`, which offers
 * `offeredSizes`. Each tile keeps its id, place and config, and takes the
 * nearest offered size that fits where it stands (anchored at its top-left);
 * cells it frees stay empty. When no offered size fits there, it moves to the
 * first page with room (its own page included), else to a new page at the end.
 *
 * Several kinds merging into one (`from` as a list, e.g. Needs attention and
 * Reconnect → People to reach): each page keeps as many tiles as its
 * most-placed listed kind had, the first ones in reading order; the others
 * are removed, their cells freed. One tile of each kind → one tile; two of
 * one kind and none of the other → both stay.
 *
 * Returns the same layout object when no tile has kind `from`.
 */
export function replaceKind(
  layout: DashboardLayout,
  from: WidgetKind | readonly WidgetKind[],
  to: WidgetType,
  offeredSizes: readonly WidgetSize[],
  opts: ReplaceKindOptions = {},
): DashboardLayout {
  const fromKinds: ReadonlySet<string> = new Set(typeof from === "string" ? [from] : from);
  if (!layout.pages.some((p) => p.widgets.some((w) => fromKinds.has(w.type)))) return layout;

  const homeless: Homeless[] = [];
  const pages = layout.pages.map((page) => {
    const result = replaceOnPage(page, fromKinds, to, offeredSizes, opts.mergeExisting ?? false);
    homeless.push(...result.homeless);
    return result.page;
  });

  for (const { tile, was } of homeless) {
    const sizes = nearestSizes(was, offeredSizes);
    if (placeOnFirstPageWithRoom(pages, tile, sizes)) continue;
    // Any size fits an empty 8×4 page.
    const wanted = opts.newPageId?.();
    const id = wanted && !pages.some((p) => p.id === wanted) ? wanted : unusedPageId(pages);
    pages.push({ id, widgets: [{ ...tile, size: sizes[0]!, x: 0, y: 0 }] });
  }

  return { version: LAYOUT_VERSION, pages };
}

/** The largest number of `tiles` that share one kind. */
function mostOfOneKind(tiles: readonly WidgetInstance[]): number {
  const counts = new Map<string, number>();
  for (const t of tiles) counts.set(t.type, (counts.get(t.type) ?? 0) + 1);
  return Math.max(0, ...counts.values());
}

/** A converted tile that didn't fit where it stood, with the size it had. */
interface Homeless {
  tile: WidgetInstance;
  was: WidgetSize;
}

/** `replaceKind` on one page: convert in place, free merged tiles, collect the ones that don't fit. */
function replaceOnPage(
  page: DashboardPage,
  fromKinds: ReadonlySet<string>,
  to: WidgetType,
  offeredSizes: readonly WidgetSize[],
  mergeExisting: boolean,
): { page: DashboardPage; homeless: Homeless[] } {
  if (!page.widgets.some((w) => fromKinds.has(w.type))) return { page, homeless: [] };
  const merging = (w: WidgetInstance) => fromKinds.has(w.type) || (mergeExisting && w.type === to);
  // The successor's own tiles first (when they merge), then reading order.
  const hits = page.widgets
    .filter(merging)
    .sort((a, b) => Number(a.type !== to) - Number(b.type !== to) || byReadingOrder(a, b));
  // Merging kinds: the page keeps as many tiles as its most-placed merged kind
  // had (the first ones in reading order) and frees the rest.
  const converting = hits.slice(0, mostOfOneKind(hits));
  const keep = new Set(converting.map((w) => w.id));
  let widgets = page.widgets.filter((w) => !merging(w) || keep.has(w.id)).map(cloneWidget);
  const homeless: Homeless[] = [];

  for (const old of converting) {
    const others = widgets.filter((w) => w.id !== old.id);
    const size = nearestSizes(old.size, offeredSizes).find((s) =>
      canPlace(others, { x: old.x, y: old.y, ...spanOf(s) }),
    );
    const next: WidgetInstance = { ...cloneWidget(old), type: to, size: size ?? old.size };
    if (size) {
      widgets = widgets.map((w) => (w.id === old.id ? next : w));
    } else {
      widgets = others;
      homeless.push({ tile: next, was: old.size });
    }
  }
  return { page: { ...page, widgets }, homeless };
}

/** Place `tile` at the first free slot on the first page with room, trying `sizes` in order. Mutates `pages`. */
function placeOnFirstPageWithRoom(
  pages: DashboardPage[],
  tile: WidgetInstance,
  sizes: readonly WidgetSize[],
): boolean {
  for (let pi = 0; pi < pages.length; pi++) {
    for (const size of sizes) {
      const pos = findFirstFit(pages[pi]!.widgets, spanOf(size));
      if (!pos) continue;
      pages[pi] = {
        ...pages[pi]!,
        widgets: [...pages[pi]!.widgets, { ...tile, size, x: pos.x, y: pos.y }],
      };
      return true;
    }
  }
  return false;
}

// ── Validation helper (shared by tests & repair reasoning) ──────────────────

/** A layout of widgets is valid iff every one is in-bounds and none overlap. */
export function isValidPlacement(widgets: readonly WidgetInstance[]): boolean {
  for (let i = 0; i < widgets.length; i++) {
    const ri = rectOf(widgets[i]);
    if (!inBounds(ri)) return false;
    for (let j = i + 1; j < widgets.length; j++) {
      if (overlaps(ri, rectOf(widgets[j]))) return false;
    }
  }
  return true;
}
