import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { getRuntime } from "@/lib/runtime";
import type { RuntimeCapabilities } from "@/lib/runtime.types";

import { useAppHotkeys } from "../../../lib/hotkeys";
import { DashboardDataProvider } from "../context/dashboard-data-context";
import {
  DASHBOARD_OPEN_GALLERY_EVENT,
  DASHBOARD_PAGE_ACTION_EVENT,
  DASHBOARD_TOGGLE_EDIT_EVENT,
  type DashboardPageAction,
  dispatchDashboardEditChanged,
  dispatchDashboardPager,
} from "../edit-mode-events";
import { findFirstFit, removeWidget, spanOf } from "../engine/grid-engine";
import { placeNewAt, resizeInPlace } from "../engine/resize";
import type { WidgetSize, WidgetType } from "../engine/types";
import { useDashboardLayout } from "../hooks/use-dashboard-layout";
import { useEditMode } from "../hooks/use-edit-mode";
import { useGridDrag } from "../hooks/use-grid-drag";
import { galleryTypes } from "../registry/catalog";
import { newWidgetInstance } from "../registry/instance";
import { DashboardPager } from "./dashboard-pager";
import { GridSkeleton } from "./grid-skeleton";
import { WidgetHost } from "./widget-host";

/** The add-widget gallery: fetched right after the first screen, which never shows it. */
const GalleryDialog = lazy(() =>
  import("./gallery-dialog").then((m) => ({ default: m.GalleryDialog })),
);

const WEB_FALLBACK_CAPS: RuntimeCapabilities = {
  isDesktop: false,
  isWeb: true,
  hasEmail: false,
  hasTimeTracking: false,
  hasCalendarOAuth: false,
  hasLocalMnemonic: false,
  hasOfflineMode: false,
};

/**
 * The Home feature root. Full-bleed — it owns the whole content area (no
 * FeaturePanelsShell, no left/right rails; the grid IS the page, per the spec).
 *
 * DB-4 makes the layout real: {@link useDashboardLayout} loads it per
 * user+workspace (cache-first, cloud-synced, seeded default), and the surface
 * becomes multi-page — a horizontal pager with dots / arrow-keys / trackpad-swipe
 * navigation and edit-mode page CRUD. DB-3's edit mode + drag now operate on the
 * active page; DB-5 puts real data behind each frame.
 */
export function DashboardPage() {
  const dash = useDashboardLayout();
  const { selectedWorkspaceId, modulePermissions, anwEnabled } = useWorkspace();
  const editMode = useEditMode();
  const { editing, exit, enter, toggle } = editMode;
  const [galleryOpen, setGalleryOpen] = useState(false);

  // The types offered in the Add gallery — permission + platform filtered (AC8/AC9).
  const galleryAvailable = useMemo<WidgetType[]>(() => {
    const caps = getRuntime()?.capabilities ?? WEB_FALLBACK_CAPS;
    return galleryTypes(
      { tasks: modulePermissions.tasks, notes: modulePermissions.notes },
      { ...caps, anw: anwEnabled },
    );
  }, [modulePermissions.tasks, modulePermissions.notes, anwEnabled]);

  const onAddWidget = (type: WidgetType, size: WidgetSize): boolean => {
    const added = dash.tryAddWidget(type, size);
    return added;
  };
  const onAddWidgetToNewPage = (type: WidgetType, size: WidgetSize) => {
    dash.addWidgetToNewPage(type, size);
    toast("Added to a new page");
  };
  // The gallery's drag (HW-5): a new widget dropped at a cell of this page.
  const placeNew = (type: WidgetType, size: WidgetSize, cell: { x: number; y: number }) =>
    placeNewAt(activePage.widgets, newWidgetInstance(type, size), cell);

  const activePage = dash.layout.pages[dash.activeIndex] ?? dash.layout.pages[0];
  const { goToIndex, activeIndex, addPage, removePage } = dash;
  const pageCount = dash.layout.pages.length;

  const { gridRef, drag, startWidgetDrag, isGestureLive } = useGridDrag({
    pageId: activePage.id,
    widgets: activePage.widgets,
    editing,
    onCommit: (next) => dash.commitWidgets(activePage.id, next),
    onLongPress: enter,
  });

  const onRemove = (id: string) =>
    dash.commitWidgets(activePage.id, removeWidget(activePage.widgets, id));
  // A resize with no room keeps the current size, and nothing else moves (H85 a).
  const onResize = (id: string, size: WidgetSize) => {
    const next = resizeInPlace(activePage.widgets, id, size);
    if (next) dash.commitWidgets(activePage.id, next);
  };

  // Settings change a widget's size on whichever page holds it (HW-3).
  const { layout, commitWidgets } = dash;
  const resizeOnItsPage = useCallback(
    (id: string, size: WidgetSize) => {
      const page = layout.pages.find((p) => p.widgets.some((w) => w.id === id));
      const next = page ? resizeInPlace(page.widgets, id, size) : null;
      if (page && next) commitWidgets(page.id, next);
    },
    [layout, commitWidgets],
  );
  // A body's own Remove (HW-42: a passed Countdown) takes it off whichever page holds it.
  const removeOnItsPage = useCallback(
    (id: string) => {
      const page = layout.pages.find((p) => p.widgets.some((w) => w.id === id));
      if (page) commitWidgets(page.id, removeWidget(page.widgets, id));
    },
    [layout, commitWidgets],
  );
  // While a widget's expanded view is open, Home's own keys wait: Escape
  // closes the box, and ←/→ belong to it, not the pages behind it.
  const [expandedOpen, setExpandedOpen] = useState(false);

  // Escape exits edit mode (registry: `home.exit-edit`). An in-flight drag
  // consumes Escape first (capture phase in the drag hook) and stops it, so
  // this only fires when idle-editing.
  useAppHotkeys({ "home.exit-edit": () => exit() }, { enabled: editing && !expandedOpen });
  // E edits Home and finishes editing (HW-4; registry: `home.toggle-edit`).
  useAppHotkeys(
    {
      "home.toggle-edit": () => {
        if (isGestureLive()) return false;
        toggle();
      },
    },
    { enabled: !expandedOpen && !galleryOpen },
  );

  // The Edit/Done control lives in the app-chrome bottom bar (the panel-toggle
  // slot, empty on Home). Broadcast our state so it renders the right icon, and
  // take its toggle presses. DashboardPage stays the sole owner of edit mode.
  useEffect(() => {
    dispatchDashboardEditChanged(editing);
  }, [editing]);
  useEffect(() => {
    const onToggle = () => toggle();
    window.addEventListener(DASHBOARD_TOGGLE_EDIT_EVENT, onToggle);
    return () => window.removeEventListener(DASHBOARD_TOGGLE_EDIT_EVENT, onToggle);
  }, [toggle]);

  // The edit-mode "Add" control (app-chrome) opens the gallery (AC9).
  useEffect(() => {
    const onOpen = () => setGalleryOpen(true);
    window.addEventListener(DASHBOARD_OPEN_GALLERY_EVENT, onOpen);
    return () => window.removeEventListener(DASHBOARD_OPEN_GALLERY_EVENT, onOpen);
  }, []);

  // The page dots live in the app-chrome bottom-bar LEFT slot. Broadcast the
  // pager shape so they render, and handle the actions they dispatch back.
  const activePageId = activePage.id;
  useEffect(() => {
    dispatchDashboardPager({ count: pageCount, activeIndex });
  }, [pageCount, activeIndex]);
  useEffect(() => {
    const onAction = (e: Event) => {
      const action = (e as CustomEvent<DashboardPageAction>).detail;
      // The page never changes under a held widget (MOD-163).
      if (!action || isGestureLive()) return;
      if (action.type === "goto") goToIndex(action.index);
      else if (action.type === "add") addPage();
      else if (action.type === "remove") removePage(activePageId);
    };
    window.addEventListener(DASHBOARD_PAGE_ACTION_EVENT, onAction);
    return () => window.removeEventListener(DASHBOARD_PAGE_ACTION_EVENT, onAction);
  }, [goToIndex, addPage, removePage, activePageId, isGestureLive]);

  // ←/→ turn pages (AC5) — ignored while typing or with a modifier held
  // (registry: `home.prev-page` / `home.next-page`).
  const turn = (by: 1 | -1) => () => {
    if (isGestureLive()) return; // not under a held widget (MOD-163)
    // The page keys are on, so focus isn't on a tile by keys (HW-4): keep it
    // on the pages, not handed to the next page's tile (whose keys would then
    // take the next ←/→).
    const pager = document.querySelector<HTMLElement>("[data-home-pager]");
    if (pager?.contains(document.activeElement)) pager.focus({ preventScroll: true });
    goToIndex(activeIndex + by);
  };
  useAppHotkeys(
    { "home.prev-page": turn(-1), "home.next-page": turn(1) },
    { enabled: !expandedOpen },
  );

  return (
    <DashboardDataProvider layout={dash.layout} workspaceId={selectedWorkspaceId}>
      <WidgetHost
        layout={dash.layout}
        updateConfig={dash.updateWidgetConfig}
        resize={resizeOnItsPage}
        remove={removeOnItsPage}
        onExpandedChange={setExpandedOpen}
      >
        <div className="relative flex h-full min-h-0 w-full flex-col bg-background">
          {/* Right-click → Edit/Done. Desktop-only surface: on a touchscreen Radix's
              own long-press-to-open (~700ms) would race the drag hook's long-press-
              to-edit (450ms); mobile is out of scope, so this stays a known latent. */}
          <ContextMenu>
            <ContextMenuTrigger asChild>
              {/* The pages carry the padding themselves (the pager), so a focus ring
                  at the grid's edge sits inside the clipped viewport (HW-4). */}
              <div className="flex min-h-0 flex-1 flex-col">
                {dash.loading ? (
                  <div className="flex min-h-0 flex-1 flex-col p-4">
                    <GridSkeleton />
                  </div>
                ) : (
                  <DashboardPager
                    layout={dash.layout}
                    activeIndex={dash.activeIndex}
                    editing={editing}
                    drag={drag}
                    gridRef={gridRef}
                    onWidgetPointerDown={startWidgetDrag}
                    onRemove={onRemove}
                    onResize={onResize}
                    onCommit={(next) => {
                      // Not under a held widget: its drop would overwrite the move.
                      if (!isGestureLive()) dash.commitWidgets(activePage.id, next);
                    }}
                    onPage={(dir) => {
                      // A swipe never turns the page under a held widget (MOD-163).
                      if (!isGestureLive()) dash.goToIndex(dash.activeIndex + dir);
                    }}
                  />
                )}
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem onSelect={editing ? exit : enter}>
                {editing ? "Done editing" : "Edit dashboard"}
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>

          <Suspense fallback={null}>
            <GalleryDialog
              open={galleryOpen}
              onOpenChange={setGalleryOpen}
              available={galleryAvailable}
              gridRef={gridRef}
              fits={(size) => findFirstFit(activePage.widgets, spanOf(size)) !== null}
              onAdd={onAddWidget}
              onAddToNewPage={onAddWidgetToNewPage}
              canPlaceAt={(type, size, cell) => placeNew(type, size, cell) !== null}
              onPlaceAt={(type, size, cell) => {
                const next = placeNew(type, size, cell);
                if (next) dash.commitWidgets(activePage.id, next);
              }}
            />
          </Suspense>
        </div>
      </WidgetHost>
    </DashboardDataProvider>
  );
}
