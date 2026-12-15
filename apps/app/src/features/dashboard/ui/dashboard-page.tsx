import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { goneLine } from "../engine/page-scope";
import { type OpeningPage, pageLabel, readWhen } from "../engine/pages";
import { placeNewAt, resizeInPlace } from "../engine/resize";
import type { WidgetSize, WidgetType } from "../engine/types";
import { useDashboardLayout } from "../hooks/use-dashboard-layout";
import { useEditMode } from "../hooks/use-edit-mode";
import { useGridDrag } from "../hooks/use-grid-drag";
import { useOpeningContext } from "../hooks/use-opening-context";
import { usePageScopes } from "../hooks/use-page-scopes";
import { galleryTypes } from "../registry/catalog";
import { newWidgetInstance } from "../registry/instance";
import { DashboardPager } from "./dashboard-pager";
import { GridSkeleton } from "./grid-skeleton";
import { WidgetHost } from "./widget-host";

/** The add-widget gallery: fetched right after the first screen, which never shows it. */
const GalleryDialog = lazy(() =>
  import("./gallery-dialog").then((m) => ({ default: m.GalleryDialog })),
);

/** The Page box (HW-6): fetched when it first opens, from the page's name by the dots. */
const PageBox = lazy(() => import("./page-box").then((m) => ({ default: m.PageBox })));

/** How long the dots show a page's name after a switch, the reason on arrival, a gone scope (H7 b, H87 a, H88 a). */
const FLASH_NAME_MS = 1200;
const FLASH_REASON_MS = 2000;
const FLASH_GONE_MS = 6000;
/** A gone scope's line shows once per device (H88 a). */
const GONE_SEEN_PREFIX = "moduo:dashboard:scope-gone-seen:";

function seenGone(key: string): boolean {
  try {
    return window.localStorage.getItem(GONE_SEEN_PREFIX + key) === "1";
  } catch {
    return false;
  }
}

function markGoneSeen(key: string): void {
  try {
    window.localStorage.setItem(GONE_SEEN_PREFIX + key, "1");
  } catch {
    /* ignore */
  }
}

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
  // A page's "when" picks the page Home opens on (HW-6, H36 b).
  const openingContext = useOpeningContext();
  const dash = useDashboardLayout({ openingContext });
  // What each page is about, and whether it's still there (HW-6, H6 b, H88 a).
  const scopes = usePageScopes(dash.layout, dash.layoutWorkspaceId);
  // A page's name on demand (H7 b): its own, else its scope's name as it is now.
  const labelOf = useCallback(
    (page: (typeof dash.layout.pages)[number], index: number) =>
      page.name?.trim() || scopes.get(page.id)?.label || pageLabel(page, index),
    [scopes],
  );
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

  // The Page box (HW-6, H86 a): one page's name, scope and "when", in edit
  // mode. `pick` opens it on the scope search (a page just added).
  const [pageBox, setPageBox] = useState<{ pageId: string; pick: boolean } | null>(null);
  const boxPage = pageBox ? dash.layout.pages.find((p) => p.id === pageBox.pageId) : undefined;
  const pageBoxOpen = !!(pageBox && boxPage && editing);
  const closePageBox = useCallback(() => setPageBox(null), []);
  // It's about the page on show: a page turn, Done or a deleted page closes it.
  useEffect(() => {
    if (pageBox && (!editing || !boxPage || pageBox.pageId !== activePage.id)) setPageBox(null);
  }, [pageBox, editing, boxPage, activePage.id]);

  // Escape exits edit mode (registry: `home.exit-edit`). An in-flight drag
  // consumes Escape first (capture phase in the drag hook) and stops it, so
  // this only fires when idle-editing.
  useAppHotkeys(
    { "home.exit-edit": () => exit() },
    { enabled: editing && !expandedOpen && !pageBoxOpen },
  );
  // E edits Home and finishes editing (HW-4; registry: `home.toggle-edit`).
  useAppHotkeys(
    {
      "home.toggle-edit": () => {
        if (isGestureLive()) return false;
        toggle();
      },
    },
    { enabled: !expandedOpen && !galleryOpen && !pageBoxOpen },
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

  // The line by the dots for a moment (HW-6): a page's name after a switch
  // (H7 b), the name and the reason when a "when" picked the page (H87 a), and
  // once, a scope that's gone (H88 a). No fade (H62 b): it shows, then goes.
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<number | null>(null);
  const showFlash = useCallback((text: string, ms: number) => {
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    setFlash(text);
    flashTimer.current = window.setTimeout(() => {
      flashTimer.current = null;
      setFlash(null);
    }, ms);
  }, []);
  useEffect(
    () => () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    },
    [],
  );
  const activePageId = activePage.id;
  const activeLabel = labelOf(activePage, activeIndex);
  const shownPageRef = useRef<string | null>(null);
  const arrivalShownRef = useRef<OpeningPage | null>(null);
  useEffect(() => {
    if (dash.loading) return;
    const before = shownPageRef.current;
    shownPageRef.current = activePageId;
    const arrival = dash.arrival;
    if (arrival && arrival !== arrivalShownRef.current && arrival.pageId === activePageId) {
      arrivalShownRef.current = arrival;
      showFlash(`${activeLabel}, ${arrival.reason}`, FLASH_REASON_MS);
      return;
    }
    if (before !== null && before !== activePageId && !editing)
      showFlash(activeLabel, FLASH_NAME_MS);
  }, [dash.loading, dash.arrival, activePageId, activeLabel, editing, showFlash]);
  // A scope that's gone says so once, on its page (H88 a).
  const activeGone = scopes.get(activePageId)?.gone ?? null;
  const goneKey =
    activeGone && activePage.scope
      ? `${selectedWorkspaceId ?? ""}:${activePageId}:${activePage.scope.kind}:${activePage.scope.id}`
      : null;
  useEffect(() => {
    if (!activeGone || !goneKey || dash.loading || editing || seenGone(goneKey)) return;
    markGoneSeen(goneKey);
    showFlash(goneLine(activeGone.label, activeGone.deleted), FLASH_GONE_MS);
  }, [activeGone, goneKey, dash.loading, editing, showFlash]);

  // The page dots live in the app-chrome bottom-bar LEFT slot. Broadcast the
  // pager shape so they render, and handle the actions they dispatch back.
  const dotPages = useMemo(
    () =>
      dash.layout.pages.map((page, i) => ({
        label: labelOf(page, i),
        when: readWhen(page.when) !== null,
      })),
    [dash.layout.pages, labelOf],
  );
  useEffect(() => {
    dispatchDashboardPager({ count: pageCount, activeIndex, pages: dotPages, flash, pageBoxOpen });
  }, [pageCount, activeIndex, dotPages, flash, pageBoxOpen]);
  useEffect(() => {
    const onAction = (e: Event) => {
      const action = (e as CustomEvent<DashboardPageAction>).detail;
      // The page never changes under a held widget (MOD-163).
      if (!action || isGestureLive()) return;
      if (action.type === "goto") goToIndex(action.index);
      // A new page opens on choosing what it's about (the `scope-pick` frame).
      else if (action.type === "add") setPageBox({ pageId: addPage(), pick: true });
      else if (action.type === "remove") removePage(activePageId);
      else if (action.type === "page-box") {
        setPageBox((open) => (open ? null : { pageId: activePageId, pick: false }));
      }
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
    { enabled: !expandedOpen && !pageBoxOpen },
  );

  return (
    <DashboardDataProvider layout={dash.layout} workspaceId={selectedWorkspaceId}>
      <WidgetHost
        layout={dash.layout}
        updateConfig={dash.updateWidgetConfig}
        resize={resizeOnItsPage}
        remove={removeOnItsPage}
        onExpandedChange={setExpandedOpen}
        pageScopes={scopes}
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
                    pageScopes={scopes}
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

          {pageBoxOpen && pageBox && boxPage ? (
            <Suspense fallback={null}>
              <PageBox
                key={boxPage.id}
                page={boxPage}
                pickFirst={pageBox.pick}
                onPatch={(patch) => dash.updatePage(boxPage.id, patch)}
                onClose={closePageBox}
              />
            </Suspense>
          ) : null}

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
