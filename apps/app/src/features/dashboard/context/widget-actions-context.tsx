// DB-6 → HW-3 — the widget actions context: carries the layout's write paths
// and the expanded view down to every frame without prop-drilling through
// pager → canvas → frame. `WidgetHost` (ui/widget-host.tsx) provides it;
// WidgetFrame binds it to its widget id. Defaults to no-ops (story-safe).

import { createContext, type ReactNode, useContext } from "react";

import type { WidgetSize } from "../engine/types";
import type { ExpandOptions } from "../kit/tile-actions";

export interface WidgetActions {
  /** Merge a patch into the widget's config (position-preserving; never `commitWidgets`). */
  updateConfig: (widgetId: string, patch: Record<string, unknown>) => void;
  /** Change the widget's size on its page; a size that can't fit keeps the old one. */
  resize: (widgetId: string, size: WidgetSize) => void;
  /** Open the widget's expanded view (HW-3), optionally on one row. */
  expand: (widgetId: string, opts?: ExpandOptions) => void;
  /** Open the widget's expanded view on its settings. */
  openSettings: (widgetId: string) => void;
  /** Take the widget off Home, from whichever page holds it (HW-42: a passed Countdown's Remove). */
  remove?: (widgetId: string) => void;
}

const NOOP_ACTIONS: WidgetActions = {
  updateConfig: () => {},
  resize: () => {},
  expand: () => {},
  openSettings: () => {},
};

const WidgetActionsContext = createContext<WidgetActions>(NOOP_ACTIONS);

export function WidgetActionsProvider({
  actions,
  children,
}: {
  actions: WidgetActions;
  children: ReactNode;
}) {
  return <WidgetActionsContext.Provider value={actions}>{children}</WidgetActionsContext.Provider>;
}

export function useWidgetActions(): WidgetActions {
  return useContext(WidgetActionsContext);
}
