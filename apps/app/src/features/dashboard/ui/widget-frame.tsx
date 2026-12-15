import { MoreHorizontal, Settings2, X } from "lucide-react";
import { type MouseEvent, type PointerEvent, type ReactNode, useMemo, useRef } from "react";

import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

import { useWidgetActions } from "../context/widget-actions-context";
import { isKnownKind } from "../engine/grid-engine";
import type { WidgetInstance, WidgetSize } from "../engine/types";
import type { TileBox } from "../kit/fit";
import { TILE_FOCUS_RING } from "../kit/focus-ring";
import { KEY_CLICKS } from "../kit/keys";
import { type TileActions, TileActionsProvider, wantsModule } from "../kit/tile-actions";
import { TileBoxProvider, TileNameProvider } from "../kit/tile-box";
import { widgetLink, widgetMeta } from "../registry/catalog";
import { openModuleRoute } from "../widget-nav";
import { isTitleHidden, widgetName } from "../widget-settings";
import { WidgetBody } from "./widget-body";

/** A grid tile's size outside its border (the frame) and inside it (the body). */
export interface TilePreview {
  outer: TileBox;
  inner: TileBox;
}

export interface WidgetFrameProps {
  widget: WidgetInstance;
  /** Edit mode reveals settings and remove; a press there moves the tile (AC4). */
  editing?: boolean;
  onRemove?: (id: string) => void;
  /**
   * Unread: settings resize through `WidgetActions.resize` (HW-3) and the
   * corner through the grid's corner resize (HW-5, `corner-resize.tsx`).
   */
  onResize?: (id: string, size: WidgetSize) => void;
  /**
   * Draw the tile at exactly this size, inert: the live tile beside the
   * settings (H24 a). No clicks, no controls, no grid id.
   */
  preview?: TilePreview;
  /**
   * The page's one tab stop among its tiles (HW-4's roving focus): Tab lands
   * here, the arrows reach the others. A grid tile is focusable either way.
   */
  tabStop?: boolean;
}

/**
 * What in a tile is a control of its own (its click is its own, never the
 * tile's). A click inside one of these, or from a portal (a body's popover),
 * doesn't expand. A body can mark anything else with `data-no-expand`.
 */
const OWN_CONTROL =
  "button, a[href], input, textarea, select, label, summary, [contenteditable='true'], [role='button'], [role='link'], [role='checkbox'], [role='radio'], [role='switch'], [role='slider'], [role='tab'], [role='menuitem'], [role='option'], [data-no-expand]";

/** A press that travelled further than this (px) was a drag or a swipe, not a click. */
const CLICK_SLOP = 5;

function isOwnControl(target: EventTarget, tile: Element): boolean {
  if (!(target instanceof Element) || !tile.contains(target)) return true;
  const control = target.closest(OWN_CONTROL);
  return control !== null && tile.contains(control);
}

/** Text the person just selected in the tile (a drag-select ends in a click). */
function selectedInside(tile: Element): boolean {
  const selection = typeof window === "undefined" ? null : window.getSelection();
  return Boolean(
    selection &&
    selection.type === "Range" &&
    selection.anchorNode &&
    tile.contains(selection.anchorNode),
  );
}

/**
 * The tile's own click (H21 b): expand, or the module on ⌘-click. Never for a
 * control of the body's own, a drag, a swipe or a text selection.
 */
function useTileClick(interactive: boolean, actions: TileActions) {
  const pressAt = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    pressAt.current = { x: e.clientX, y: e.clientY };
  };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const from = pressAt.current;
    pressAt.current = null;
    if (!interactive || e.defaultPrevented) return;
    if (isOwnControl(e.target, e.currentTarget) || selectedInside(e.currentTarget)) return;
    // A click made by keys (Enter, HW-4) has no press to measure from.
    const byKeys = KEY_CLICKS.has(e.nativeEvent);
    if (from && !byKeys && Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_SLOP) return;
    if (wantsModule(e)) actions.openModule?.();
    else actions.expand();
  };
  return { onPointerDown, onClick };
}

/** Today's bodies' title row, drawn by the frame (kit bodies draw their own). */
function FrameTitle({ label, onOpen }: { label: string; onOpen: (() => void) | null }) {
  return (
    <div data-frame-title="" className="shrink-0 px-3 py-2">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="max-w-full truncate rounded-sm font-display text-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {label}
        </button>
      ) : (
        <span className="block truncate font-display text-sm font-medium text-foreground">
          {label}
        </span>
      )}
    </div>
  );
}

/** A body under the frame's title row; a null title is the row hidden. */
function TitledBody({
  title,
  onOpen,
  children,
}: {
  title: string | null;
  onOpen: (() => void) | null;
  children: ReactNode;
}) {
  return (
    <>
      {title === null ? null : <FrameTitle label={title} onOpen={onOpen} />}
      <div className="min-h-0 flex-1">{children}</div>
    </>
  );
}

/** A corner cluster that owns its presses, so they resolve as clicks, never a drag. */
function Corner({ children, className }: { children: ReactNode; className: string }) {
  return (
    <div data-no-drag className={className} onPointerDown={(e) => e.stopPropagation()}>
      {children}
    </div>
  );
}

/**
 * The card that wraps every widget on the grid (DB-3, HW-3).
 *
 * The click model (H21 b, H26 a; the kit's `useTileActions` documents it for
 * bodies): in normal mode a click anywhere on the tile opens its expanded view;
 * a control of the body's own does its own thing; ⌘-click (Ctrl elsewhere) or
 * the title opens the module. Edit mode never expands. The ⋯ (normal mode)
 * and the gear (edit mode) open the widget's settings in the expanded view.
 *
 * Each body sits in a `TileBoxProvider` (its pixel size and the Title row
 * setting) and a `TileActionsProvider` (the click model). Today's bodies get
 * the frame's own title row; a body built on the kit's `<Tile>` draws its own
 * (`drawsOwnTitle` in the catalog). The corner clusters carry `data-no-drag`
 * so pressing them can't start a widget drag.
 */
/**
 * A grid tile takes focus (HW-4): one tab stop per page, the others reached by
 * the arrows. A preview (the settings' live copy) takes none.
 */
function focusProps(live: boolean, label: string, tabStop: boolean) {
  if (!live) return {};
  return { role: "group", "aria-label": label, tabIndex: tabStop ? 0 : -1 } as const;
}

/**
 * The person's name for the widget (HW-7), else its kind's: the frame's title
 * row and a kit body's title and "more" line (`custom`, through
 * TileNameProvider). A renamed tile still says what it is: "Client calls, Agenda".
 */
function tileNames(widget: WidgetInstance, meta: { label: string } | null) {
  const custom = widgetName(widget.config);
  const label = custom ?? meta?.label ?? "Widget";
  const spoken = custom && meta ? `${custom}, ${meta.label}` : label;
  return { custom, label, spoken };
}

export function WidgetFrame({
  widget,
  editing = false,
  onRemove,
  preview,
  tabStop = false,
}: WidgetFrameProps) {
  const { meta, known, live, interactive, resizable, tileActions } = useFrameModel(
    widget,
    editing,
    preview,
  );
  const titleHidden = isTitleHidden(widget.config);
  const { custom, label, spoken } = tileNames(widget, meta);
  const click = useTileClick(interactive, tileActions);
  const ownsTitle = meta?.drawsOwnTitle === true;

  const body = (
    <TileBoxProvider box={ownsTitle ? preview?.inner : undefined} titleHidden={titleHidden}>
      <TileNameProvider name={custom}>
        <WidgetBody widget={widget} />
      </TileNameProvider>
    </TileBoxProvider>
  );

  return (
    // The tile is a big click target over its own controls. On the grid it
    // takes focus too: its keys (Enter expands, ⌘↵ opens the module) are
    // Home's, from the key table (ui/tile-keys.tsx, HW-4).
    <div
      data-widget-id={live ? widget.id : undefined}
      data-kind={widget.type}
      data-size={widget.size}
      {...focusProps(live, spoken, tabStop)}
      onClick={click.onClick}
      onPointerDown={click.onPointerDown}
      inert={preview ? true : undefined}
      className={cn(
        "group relative flex h-full w-full flex-col overflow-hidden rounded-lg border border-border bg-card",
        TILE_FOCUS_RING,
      )}
      // The live tile beside the settings is drawn at the grid tile's size (geometry).
      style={preview ? { width: preview.outer.width, height: preview.outer.height } : undefined}
    >
      <TileActionsProvider actions={tileActions}>
        {ownsTitle ? (
          body
        ) : (
          <TitledBody title={titleHidden ? null : label} onOpen={tileActions.openModule}>
            {body}
          </TitledBody>
        )}
      </TileActionsProvider>

      <FrameCorners
        mode={interactive ? "rest" : editing && live ? "edit" : "none"}
        known={known}
        onSettings={tileActions.openSettings}
        onRemove={onRemove ? () => onRemove(widget.id) : undefined}
      />
      {resizable ? <ResizeCorner /> : null}
    </div>
  );
}

/** What the frame knows about its widget, and the click model it hands the body. */
function useFrameModel(widget: WidgetInstance, editing: boolean, preview: TilePreview | undefined) {
  // A kind a newer client saved has no catalog entry: no link, no settings.
  const meta = isKnownKind(widget.type) ? widgetMeta(widget.type) : null;
  const known = meta !== null;
  const actions = useWidgetActions();
  const live = !preview;
  const interactive = known && live && !editing;
  // The edit-mode corner, on tiles that have another size to go to (HW-5).
  const resizable = editing && live && (meta?.sizes.length ?? 0) > 1;
  // The title (the frame's or the kit's) opens the module only at rest.
  const link = useMemo(
    () => (meta && live && !editing ? widgetLink(meta, widget.config) : null),
    [meta, live, editing, widget.config],
  );
  const route = link?.route;
  const search = link?.search;

  const tileActions = useMemo<TileActions>(
    () => ({
      expand: (opts) => {
        if (interactive) actions.expand(widget.id, opts);
      },
      openSettings: () => {
        if (known && live) actions.openSettings(widget.id);
      },
      openModule: route ? () => openModuleRoute(route, search) : null,
      expanded: false,
      remove: interactive && actions.remove ? () => actions.remove?.(widget.id) : undefined,
    }),
    [actions, widget.id, interactive, known, live, route, search],
  );
  return { meta, known, live, interactive, resizable, tileActions };
}

/**
 * The edit-mode resize corner (HW-5, H60 a; the studio's g5hd): every tile
 * with more than one size shows it, stronger on hover. The grid's corner
 * resize (`corner-resize.tsx`) runs the gesture; ⇧arrows and the Size picker
 * are the keyboard's way, so the corner takes no focus.
 */
function ResizeCorner() {
  return (
    <div
      data-resize-corner=""
      data-no-drag=""
      aria-hidden
      className="absolute right-0 bottom-0 grid size-6 cursor-nwse-resize place-items-center"
    >
      <span className="size-3 translate-x-0.5 translate-y-0.5 rounded-br-sm border-r-2 border-b-2 border-muted-foreground group-hover:border-foreground" />
    </div>
  );
}

/**
 * The tile's corner: at rest the hover ⋯ (settings, H24 a); in edit mode the
 * gear and remove. A preview, or a resting unknown kind, has none.
 */
function FrameCorners({
  mode,
  known,
  onSettings,
  onRemove,
}: {
  mode: "rest" | "edit" | "none";
  known: boolean;
  onSettings: () => void;
  onRemove?: () => void;
}) {
  if (mode === "rest") {
    return (
      <Corner className="absolute right-1.5 top-1.5 opacity-0 transition-opacity duration-(--motion-fade) focus-within:opacity-100 group-hover:opacity-100">
        <IconButton icon={MoreHorizontal} label="Widget settings" onClick={onSettings} />
      </Corner>
    );
  }
  if (mode === "none") return null;
  return (
    <Corner className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-md bg-card p-0.5 shadow-sm">
      {known ? <IconButton icon={Settings2} label="Widget settings" onClick={onSettings} /> : null}
      {onRemove ? <IconButton icon={X} label="Remove widget" onClick={onRemove} /> : null}
    </Corner>
  );
}
