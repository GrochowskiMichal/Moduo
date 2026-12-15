// HW-3 — the host every Home tile sits in: it gives the frames the layout's
// write paths and the expanded view (WidgetActions), and draws the one
// expanded box. One box for the whole page, outside the pager and the grid's
// context menu, so a press inside it never reaches a tile, a drag or a page
// turn. The box follows the live layout: a widget that goes away closes it.
//
// HW-4: when the box closes, focus goes back to the tile it opened from,
// never to the tile's ⋯ (or a row's button): its tooltip would stay open
// after a mouse close. The tile has no tooltip, and its ring shows
// only after keys (focus-visible), so a mouse close leaves nothing showing.

import { type ReactNode, useEffect, useMemo, useState } from "react";

import { type WidgetActions, WidgetActionsProvider } from "../context/widget-actions-context";
import { resizeInPlace } from "../engine/resize";
import type { DashboardLayout, WidgetSize } from "../engine/types";
import { ExpandedView, type ExpandedViewKind } from "./expanded-view";

interface ExpandRequest {
  widgetId: string;
  view: ExpandedViewKind;
  item?: string;
}

export interface WidgetHostProps {
  layout: DashboardLayout;
  updateConfig: (widgetId: string, patch: Record<string, unknown>) => void;
  /** Resize on the widget's page; a size with no room keeps the old one. */
  resize: (widgetId: string, size: WidgetSize) => void;
  /** Take a widget off its page (a body's own Remove, HW-42). */
  remove?: (widgetId: string) => void;
  /** The box opened or closed (Home pauses its page keys meanwhile). */
  onExpandedChange?: (open: boolean) => void;
  children: ReactNode;
}

export function WidgetHost({
  layout,
  updateConfig,
  resize,
  remove,
  onExpandedChange,
  children,
}: WidgetHostProps) {
  const [request, setRequest] = useState<ExpandRequest | null>(null);

  const actions = useMemo<WidgetActions>(
    () => ({
      updateConfig,
      resize,
      expand: (widgetId, opts) => setRequest({ widgetId, view: "content", item: opts?.item }),
      openSettings: (widgetId) => setRequest({ widgetId, view: "settings" }),
      remove,
    }),
    [updateConfig, resize, remove],
  );

  const page = request
    ? layout.pages.find((p) => p.widgets.some((w) => w.id === request.widgetId))
    : undefined;
  const widget = page?.widgets.find((w) => w.id === request?.widgetId);
  const open = Boolean(request && widget);

  // The widget was removed (or its page) while the box was open: close it.
  useEffect(() => {
    if (request && !widget) setRequest(null);
  }, [request, widget]);

  useEffect(() => {
    onExpandedChange?.(open);
  }, [open, onExpandedChange]);

  return (
    <WidgetActionsProvider actions={actions}>
      {children}
      {request && widget && page ? (
        <ExpandedView
          key={widget.id}
          widget={widget}
          view={request.view}
          item={request.item}
          // Back from settings keeps the row the tile was clicked on (H26 a).
          onView={(view) => setRequest((r) => r && { ...r, view })}
          onClose={() => setRequest(null)}
          updateConfig={(patch) => updateConfig(widget.id, patch)}
          canFit={(size) => resizeInPlace(page.widgets, widget.id, size) !== null}
          onResize={(size) => resize(widget.id, size)}
          onReturnFocus={() => {
            // The grid tile (the settings' live copy has no id); not one on a page
            // that went off screen (it's inert) or one that went away.
            const tile = document.querySelector<HTMLElement>(
              `[data-widget-id="${CSS.escape(widget.id)}"]:not([inert] *)`,
            );
            tile?.focus({ preventScroll: true });
          }}
        />
      ) : null}
    </WidgetActionsProvider>
  );
}
