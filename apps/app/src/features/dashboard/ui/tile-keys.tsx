// HW-4 — Home from the keyboard (H37 b, AC11), for the page on screen. The
// keys are the key table's (lib/keymap/commands.json, scopes `home-tile` and
// `home-edit`), so a person's own keys from Settings work here too. The grid
// loads this lazily (it draws nothing), so Home's first load doesn't carry it.
//
// Focus: one tab stop for the page's tiles (a roving focus, kept by the grid),
// first in reading order until another tile has had focus. On a tile, the
// arrows move between tiles (the nearest one that way; at the page's left or
// right edge, the next page), Enter expands, ⌘↵ opens the module, Space runs
// the tile's one-step control, Tab enters its rows and controls, Esc leaves
// the widgets (the page keys are back). Inside a tile, ↑/↓ step through its
// rows and controls, Tab walks them and then leaves the widgets, Space runs a
// row's one-step control, Enter is the row's own click, ⌘↵ opens the row's
// item, Esc goes back to the tile. In edit mode the arrows move the focused
// tile and ⇧arrows step through its sizes.
//
// Enter and ⌘↵ press the tile (a plain or a ⌘ click), so the keys always do
// what the click model does (widget-frame.tsx): edit mode never expands, an
// unknown kind does nothing.

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

import { isTypingTarget, useAppHotkeys, useHotkeyScope } from "@/lib/hotkeys";

import { isKnownKind } from "../engine/grid-engine";
import { type Direction, moveTile, neighbourTile, stepSize } from "../engine/keyboard";
import type { WidgetInstance } from "../engine/types";
import { KEY_CLICKS, ONE_STEP_SELECTOR, ROW_CONTROL_SELECTOR } from "../kit/keys";
import { allowedSizesFor } from "../registry/catalog";

/** What Tab can land on. */
const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A focus this soon (ms) after a press in the grid came from that press. */
const POINTER_FOCUS_MS = 500;

/** What the person can Tab to, in document order: not inert, not disabled, shown. */
function tabbables(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.closest("[inert]") && (el.checkVisibility?.() ?? true),
  );
}

const focusEl = (el: HTMLElement | null | undefined): boolean => {
  el?.focus({ preventScroll: true });
  return Boolean(el);
};

/** A press of the tile itself: a plain click expands, a ⌘ click opens the module. */
function press(el: HTMLElement, module: boolean): true {
  const click = new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: module });
  KEY_CLICKS.add(click);
  el.dispatchEvent(click);
  return true;
}

/** The tile (`[data-widget-id]`) that holds `el`, inside `grid`. */
function tileOf(el: EventTarget | null, grid: HTMLElement): HTMLElement | null {
  const tile = el instanceof Element ? el.closest<HTMLElement>("[data-widget-id]") : null;
  return tile && grid.contains(tile) ? tile : null;
}

const tileEl = (grid: HTMLElement, id: string) =>
  grid.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`);

/**
 * Whether focus came by keys (its ring shows): only then are a tile's keys on.
 * A click on a tile, or the box closed by mouse, focuses the tile too, and
 * ←/→ stay the page keys there.
 */
function byKeys(el: EventTarget | null): boolean {
  try {
    return el instanceof Element && el.matches(":focus-visible");
  } catch {
    return true; // no :focus-visible support (a test DOM): keys on
  }
}

/** The focused tile, and whether focus is on the tile itself, or null. */
function focusedTile(grid: HTMLElement | null) {
  const el = document.activeElement;
  const tile = grid ? tileOf(el, grid) : null;
  const id = tile?.getAttribute("data-widget-id");
  if (!grid || !tile || !id) return null;
  return { grid, el: el as HTMLElement, tile, id, onTile: el === tile };
}

/**
 * Esc (`home.leave`): from inside a tile back to the tile; from the tile out
 * of the widgets, onto the pages (←/→ turn them again).
 */
function leave(grid: HTMLElement | null): boolean {
  const at = focusedTile(grid);
  if (!at) return false;
  if (!at.onTile) return focusEl(at.tile);
  const pager = at.grid.closest<HTMLElement>("[data-home-pager]");
  if (pager) return focusEl(pager);
  at.tile.blur();
  return true;
}

export interface TileKeysProps {
  gridRef: RefObject<HTMLDivElement | null>;
  /** The page's widgets as stored (not a drag's preview). */
  widgets: readonly WidgetInstance[];
  /**
   * The page on screen: only its keys are on. Mounted for every page, so a
   * page turn never waits on a mount before its first key.
   */
  active: boolean;
  editing: boolean;
  /** The page's tab stop (the grid keeps it): Tab from outside lands there. */
  tabStop: string | null;
  /** Tiles kept in the layout but not shown (AC12): the arrows pass them by. */
  hidden?: ReadonlySet<string>;
  /** A tile (or something in it) took focus: it becomes the tab stop. */
  onTileFocus: (id: string) => void;
  /** Turn the page (an arrow at the page's left or right edge). */
  onPage?: (dir: -1 | 1) => void;
  /** Save the page after a keyboard move or resize (edit mode). */
  onCommit?: (next: WidgetInstance[]) => void;
}

export default function TileKeys({
  gridRef,
  widgets,
  active,
  editing,
  tabStop,
  hidden,
  onTileFocus,
  onPage,
  onCommit,
}: TileKeysProps) {
  // Focus in the grid, followed in the focus events themselves (not a tick
  // later), so a key right after Esc leaves already reaches the page keys.
  const [focused, setFocused] = useState(false);
  const atRest = active && !editing && focused;
  const editKeys = active && editing && focused;
  useHotkeyScope("home-tile", atRest);
  useHotkeyScope("home-edit", editKeys);

  // A tile moved from the keyboard is re-placed in the DOM (reading order),
  // which drops its focus: give it back once the page has redrawn.
  const refocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = refocus.current;
    refocus.current = null;
    const grid = gridRef.current;
    const el = id && grid ? tileEl(grid, id) : null;
    if (el && document.activeElement !== el) focusEl(el);
  }, [widgets, gridRef]);

  // The arrows pass by tiles kept but not shown (AC12).
  const shown = hidden?.size ? widgets.filter((w) => !hidden.has(w.id)) : widgets;

  /** An arrow between tiles: the neighbour, or at the left or right edge the next page. */
  const arrow = (dir: Direction) => () => {
    const at = focusedTile(gridRef.current);
    if (!at) return false;
    if (!at.onTile && (dir === "up" || dir === "down")) {
      const inside = tabbables(at.tile);
      const i = inside.indexOf(at.el);
      return focusEl(dir === "up" ? (i <= 0 ? at.tile : inside[i - 1]) : inside[i + 1]);
    }
    const next = neighbourTile(shown, at.id, dir);
    if (next) return focusEl(tileEl(at.grid, next));
    if ((dir === "left" || dir === "right") && onPage) {
      onPage(dir === "left" ? -1 : 1);
      return true;
    }
    return false;
  };

  /** Edit mode: move the tile (a direction), or step it to its next size (±1), and save. */
  const rearrange = (how: Direction | 1 | -1) => () => {
    const at = focusedTile(gridRef.current);
    const widget = at && widgets.find((w) => w.id === at.id);
    if (!at || !widget || !onCommit) return false;
    let next: WidgetInstance[] | null = null;
    if (typeof how === "string") next = moveTile(widgets, at.id, how);
    else if (isKnownKind(widget.type))
      next = stepSize(widgets, at.id, allowedSizesFor(widget.type), how);
    if (!next) return false;
    refocus.current = at.id;
    onCommit(next);
    return true;
  };

  useAppHotkeys(
    {
      "home.tile-left": arrow("left"),
      "home.tile-right": arrow("right"),
      "home.tile-up": arrow("up"),
      "home.tile-down": arrow("down"),
      // A button inside the tile keeps its own Enter (a row's is its click).
      "home.expand": () => {
        const at = focusedTile(gridRef.current);
        return Boolean(at?.onTile && press(at.tile, false));
      },
      // A row opens its item (its own button's ⌘-click, from any of its
      // controls); anything else in the tile, the module.
      "home.open": () => {
        const at = focusedTile(gridRef.current);
        if (!at) return false;
        const row = at.onTile ? null : at.el.closest<HTMLElement>("[data-row]");
        return press(row?.querySelector<HTMLElement>(":scope > button") ?? at.tile, true);
      },
      // The tile's one-step control; in a row, the focused row control, else
      // the row's first.
      "home.one-step": () => {
        const at = focusedTile(gridRef.current);
        if (!at) return false;
        const control = at.onTile
          ? at.tile.querySelector<HTMLElement>(ONE_STEP_SELECTOR)
          : at.el.closest("[data-row-control]")
            ? at.el
            : at.el.closest("[data-row]")?.querySelector<HTMLElement>(ROW_CONTROL_SELECTOR);
        control?.click();
        return Boolean(control);
      },
      "home.leave": () => leave(gridRef.current),
    },
    { enabled: atRest },
  );
  useAppHotkeys(
    {
      "home.move-left": rearrange("left"),
      "home.move-right": rearrange("right"),
      "home.move-up": rearrange("up"),
      "home.move-down": rearrange("down"),
      "home.grow": rearrange(1),
      "home.shrink": rearrange(-1),
    },
    { enabled: editKeys },
  );

  // The grid's own focus and Tab, read through a ref so the listeners stay put.
  const latest = useRef({ tabStop, onTileFocus, editing });
  useLayoutEffect(() => {
    latest.current = { tabStop, onTileFocus, editing };
  });
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    let pointerAt = Number.NEGATIVE_INFINITY;
    const onPointerDown = () => {
      pointerAt = performance.now();
    };
    setFocused(grid.contains(document.activeElement) && byKeys(document.activeElement));
    const onFocusOut = (e: FocusEvent) => {
      if (!(e.relatedTarget instanceof Node && grid.contains(e.relatedTarget))) setFocused(false);
    };
    const onFocusIn = (e: FocusEvent) => {
      setFocused(byKeys(e.target));
      const tile = tileOf(e.target, grid);
      const id = tile?.getAttribute("data-widget-id");
      if (!tile || !id) return;
      const { tabStop: stop, onTileFocus: report } = latest.current;
      // Tab from outside lands on the first control in the DOM, which may sit
      // in another tile: the widgets' tab stop is the remembered tile. A press
      // is the person's pick, never redirected.
      const fromOutside = !tileOf(e.relatedTarget, grid);
      const byPointer = performance.now() - pointerAt < POINTER_FOCUS_MS;
      if (fromOutside && !byPointer && e.target !== tile && stop && id !== stop) {
        if (focusEl(tileEl(grid, stop))) return;
      }
      report(id);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const at = focusedTile(grid);
      if (!at) return;
      // Esc (`home.leave`, a fixed key) runs here too, even when a tooltip
      // took the key to close itself first (one press, not two; a closing
      // tooltip keeps taking Esc until its exit animation ends). In edit mode
      // Esc on the tile is the page's: it finishes editing.
      // A text field keeps its own Esc (cancel, not blur-and-save).
      const leaves = !at.onTile || !latest.current.editing;
      if (e.key === "Escape" && leaves && !isTypingTarget(e.target)) {
        e.preventDefault();
        leave(grid);
        return;
      }
      // Tab walks the focused tile, then its rows and controls, then leaves the
      // widgets; the other tiles' controls are reached by arrowing to their tile.
      if (e.key !== "Tab" || e.defaultPrevented) return;
      const walk = [at.tile, ...tabbables(at.tile)];
      const i = walk.indexOf(at.el);
      const n = i + (e.shiftKey ? -1 : 1);
      let target: HTMLElement | undefined;
      if (i >= 0 && n >= 0 && n < walk.length) target = walk[n];
      else {
        const outside = tabbables(document).filter((el) => !grid.contains(el));
        const after = (el: HTMLElement) =>
          Boolean(grid.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
        target = e.shiftKey ? outside.filter((el) => !after(el)).pop() : outside.find(after);
      }
      if (target) {
        e.preventDefault();
        focusEl(target);
      }
    };
    grid.addEventListener("pointerdown", onPointerDown, true);
    grid.addEventListener("focusin", onFocusIn);
    grid.addEventListener("focusout", onFocusOut);
    grid.addEventListener("keydown", onKeyDown);
    return () => {
      grid.removeEventListener("pointerdown", onPointerDown, true);
      grid.removeEventListener("focusin", onFocusIn);
      grid.removeEventListener("focusout", onFocusOut);
      grid.removeEventListener("keydown", onKeyDown);
    };
  }, [gridRef]);

  return null;
}
