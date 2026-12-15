// HW-3 — the click model, handed to a widget body by its frame (H21 b, H26 a).
// A click anywhere on a tile expands it; a control in the tile does its own
// thing; ⌘-click and the title open the module. The kit's Tile, TileRow and
// MoreLine read these, so a body rarely calls them itself.

import { createContext, type MouseEvent, type ReactNode, useContext, useMemo } from "react";

import { isMacPlatform } from "@/lib/hotkeys";

export interface ExpandOptions {
  /** The row the click came from: the expanded view opens with it highlighted (H26 a). */
  item?: string;
}

export interface TileActions {
  /** Open the expanded view (the centred box), optionally on one row. */
  expand: (opts?: ExpandOptions) => void;
  /** Open the expanded view on its settings ("Set up", the tile's ⋯). */
  openSettings: () => void;
  /** Open the widget's module, or null when it has none. */
  openModule: (() => void) | null;
  /** True inside the expanded view: rows there act, they don't expand again. */
  expanded: boolean;
  /** Take the widget off Home (a body's own Remove, HW-42); absent outside a live tile. */
  remove?: () => void;
}

const NOOP: TileActions = {
  expand: () => {},
  openSettings: () => {},
  openModule: null,
  expanded: false,
};

const TileActionsContext = createContext<TileActions>(NOOP);

export function TileActionsProvider({
  actions,
  children,
}: {
  actions: TileActions;
  children: ReactNode;
}) {
  return <TileActionsContext.Provider value={actions}>{children}</TileActionsContext.Provider>;
}

/** The tile's click model (no-ops outside a frame, so stories need no provider). */
export function useTileActions(): TileActions {
  return useContext(TileActionsContext);
}

/**
 * Whether a click asked for the module rather than the box: ⌘ (Meta), or Ctrl
 * off a Mac. On a Mac Ctrl-click is the secondary click (Home's context menu).
 */
export function wantsModule(e: Pick<MouseEvent, "metaKey" | "ctrlKey">): boolean {
  return e.metaKey || (e.ctrlKey && !isMacPlatform());
}

/**
 * A row's click: ⌘-click opens the item in its module; a plain click expands
 * the widget with that row highlighted (H26 a). Inside the expanded view a
 * plain click opens the item too (there is nowhere further to expand).
 *
 *   const rowClick = useRowClick();
 *   <TileRow label={t.title} onClick={rowClick(t.id, () => openEntity("task", t.id))} />
 */
export function useRowClick(): (item: string, openItem: () => void) => (e: MouseEvent) => void {
  const { expand, expanded } = useTileActions();
  return useMemo(
    () => (item, openItem) => (e) => {
      if (expanded || wantsModule(e)) openItem();
      else expand({ item });
    },
    [expand, expanded],
  );
}
