import { parseOrError } from "@contracts/errors";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { z } from "zod";

import {
  dispatchLayoutPanelsSet,
  type FeatureLayoutKey,
  LAYOUT_PANELS_APPLY_EVENT,
  type LayoutPanelsApplyDetail,
  readFeaturePanelState,
} from "../../features/layout/panel-events";
import { cn } from "../../lib/utils";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../ui/resizable";
import { Sheet, SheetContent } from "../ui/sheet";
import { useRightMode } from "./feature-panels-right-mode";

type Props = {
  feature: FeatureLayoutKey;
  center: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  /** When true the right panel is never rendered, regardless of saved state */
  hideRight?: boolean;
  /**
   * Full-width strip above the panels — module-level state the user must see
   * before reading the panels (today: SCALE-1's "showing N of M"). Renders
   * nothing when absent, and the panels keep their exact previous layout.
   */
  notice?: ReactNode;
  /**
   * When false, the side panels render as fixed-width columns (no drag
   * handles, no per-feature width persistence). Defaults to true.
   */
  resizable?: boolean;
  /**
   * The center renders edge-to-edge with no padding and no outer scroll — for
   * surfaces that own their own scroller + sticky chrome (Chat's conversation).
   */
  flushCenter?: boolean;
  /**
   * A wider right panel while something in it needs the room (Chat's reply
   * chain, chat final call 7: about 420 px). Opt-in: the panel resizes in
   * place to `size`, or to the width you last dragged it to in this mode
   * (kept per feature and `key`), and goes back to its usual width after.
   * The usual width's saved layout is left alone meanwhile.
   */
  rightMode?: { key: string; size: string } | null;
};

type RailMode = "full" | "sheet" | "hidden";
type Layout = Record<string, number>;

const BP_NARROW = 900;
const LAYOUT_STORAGE_PREFIX = "moduo:panels-layout:v2";
// The left rail's floor, and the right panel's: never narrower than 280 px, so
// property values wrap instead of truncating (tasks-v3 call 89, SH-1).
const LEFT_MIN = "240px";
const RIGHT_MIN = "280px";

function useViewportWidth(): number {
  const [width, setWidth] = useState(() =>
    typeof window === "undefined" ? 1280 : window.innerWidth,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

function resolveMode(viewport: number, requested: boolean): RailMode {
  if (!requested) return "hidden";
  if (viewport < BP_NARROW) return "sheet";
  return "full";
}

const layoutSchema = z.record(z.string(), z.number().finite());

function readPersistedLayout(key: string): Layout | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return undefined;
    const parsed = parseOrError(layoutSchema, JSON.parse(raw));
    if (!parsed.success) return undefined;
    const entries = Object.entries(parsed.data);
    if (entries.length === 0) return undefined;
    return parsed.data;
  } catch {
    return undefined;
  }
}

function writePersistedLayout(key: string, layout: Layout): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(layout));
  } catch {
    /* quota or storage disabled — non-fatal */
  }
}

const RAIL_WRAPPER =
  "min-h-0 min-w-0 h-full w-full rounded-xl border border-border bg-card flex flex-col overflow-hidden";
const CENTER_WRAPPER =
  "min-h-0 min-w-0 h-full w-full rounded-xl border border-border bg-card overflow-auto relative";
const CENTER_WRAPPER_FLUSH =
  "min-h-0 min-w-0 h-full w-full rounded-xl border border-border bg-card overflow-hidden relative flex flex-col";

// One inset system for the three panels (MOD-121, tokens.css §10), fixed across
// densities. Side panels hold their fills --panel-pad from the edge (concentric
// with rounded-xl); the centre's text column sits --panel-inset from the edge,
// and its title line centres on the side panels' first row (--panel-title-top).
const RAIL_PAD = { padding: "var(--panel-pad)" } as const;
const CENTER_PAD = {
  padding: "var(--panel-title-top) var(--panel-inset) var(--panel-inset)",
} as const;

export function FeaturePanelsShell({
  feature,
  center,
  left,
  right,
  hideRight = false,
  notice,
  resizable = true,
  flushCenter = false,
  rightMode = null,
}: Props) {
  const [panelState, setPanelState] = useState(() => readFeaturePanelState(feature));
  const viewport = useViewportWidth();

  // Snapshot the user's full-mode preference so we can restore it when the
  // viewport grows back. While in sheet mode the panels are forced closed
  // (no auto-open); the user re-opens via the toggle.
  const fullModePreferenceRef = useRef<{ left: boolean; right: boolean }>({
    left: panelState.left,
    right: panelState.right,
  });
  const lastViewportModeRef = useRef<"full" | "sheet" | "init">("init");

  const [leftSheetOpen, setLeftSheetOpen] = useState(false);
  const [rightSheetOpen, setRightSheetOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onApplyPanels = (event: Event) => {
      const detail = (event as CustomEvent<LayoutPanelsApplyDetail>).detail;
      if (detail?.feature !== feature) return;
      setPanelState({ left: detail.left, right: detail.right });
    };
    window.addEventListener(LAYOUT_PANELS_APPLY_EVENT, onApplyPanels);
    return () => window.removeEventListener(LAYOUT_PANELS_APPLY_EVENT, onApplyPanels);
  }, [feature]);

  const showRight = panelState.right && !hideRight;
  const viewportMode: "full" | "sheet" = viewport < BP_NARROW ? "sheet" : "full";

  // Drive transitions between full and sheet viewport modes.
  useEffect(() => {
    const prev = lastViewportModeRef.current;
    lastViewportModeRef.current = viewportMode;

    if (prev === "init") {
      if (viewportMode === "full") {
        fullModePreferenceRef.current = {
          left: panelState.left,
          right: panelState.right,
        };
      }
      return;
    }

    if (prev === "full" && viewportMode === "sheet") {
      fullModePreferenceRef.current = {
        left: panelState.left,
        right: panelState.right,
      };
      // Force-close in sheet mode so the sheet doesn't pop open just because
      // the panel was open at full width. User re-opens via the toggle.
      setLeftSheetOpen(false);
      setRightSheetOpen(false);
      if (panelState.left || panelState.right) {
        dispatchLayoutPanelsSet({ feature, left: false, right: false });
      }
      return;
    }

    if (prev === "sheet" && viewportMode === "full") {
      const restored = fullModePreferenceRef.current;
      if (panelState.left !== restored.left || panelState.right !== restored.right) {
        dispatchLayoutPanelsSet({ feature, left: restored.left, right: restored.right });
      }
    }
  }, [feature, panelState.left, panelState.right, viewportMode]);

  // In full mode, snapshot the user's panel preference so a later
  // sheet-mode transition has the right values to restore.
  useEffect(() => {
    if (viewportMode === "full") {
      fullModePreferenceRef.current = {
        left: panelState.left,
        right: panelState.right,
      };
    }
  }, [panelState.left, panelState.right, viewportMode]);

  // Sheet open state mirrors panelState in sheet mode. When user clicks the
  // toggle, panelState flips → sheet opens. When user clicks outside or
  // presses Escape, the Sheet's onOpenChange syncs panelState back to false
  // (see onLeftSheetOpenChange / onRightSheetOpenChange below) so the toggle
  // button isn't a click behind.
  useEffect(() => {
    if (viewportMode !== "sheet") return;
    setLeftSheetOpen(panelState.left);
  }, [panelState.left, viewportMode]);

  useEffect(() => {
    if (viewportMode !== "sheet") return;
    setRightSheetOpen(showRight);
  }, [showRight, viewportMode]);

  const onLeftSheetOpenChange = useCallback(
    (next: boolean) => {
      setLeftSheetOpen(next);
      if (!next && panelState.left) {
        dispatchLayoutPanelsSet({
          feature,
          left: false,
          right: panelState.right,
        });
      }
    },
    [feature, panelState.left, panelState.right],
  );

  const onRightSheetOpenChange = useCallback(
    (next: boolean) => {
      setRightSheetOpen(next);
      if (!next && panelState.right) {
        dispatchLayoutPanelsSet({
          feature,
          left: panelState.left,
          right: false,
        });
      }
    },
    [feature, panelState.left, panelState.right],
  );

  const showLeftFull = viewportMode === "full" && panelState.left;
  const showRightFull = viewportMode === "full" && showRight;

  // A side panel that just opened slides and fades in (motion pattern 1); the
  // panels a page mounts with, and the side that didn't change, stay still.
  // Measured before paint, so the panel never shows a frame before it moves.
  const [entering, setEntering] = useState({ left: false, right: false });
  const shownRef = useRef<{ left: boolean; right: boolean } | null>(null);
  useLayoutEffect(() => {
    const prev = shownRef.current;
    shownRef.current = { left: showLeftFull, right: showRightFull };
    if (!prev) return;
    setEntering({ left: !prev.left && showLeftFull, right: !prev.right && showRightFull });
  }, [showLeftFull, showRightFull]);

  const leftSlot = left ?? <div className="text-sm text-muted-foreground">Feature tools panel</div>;
  const rightSlot = right ?? <div className="text-sm text-muted-foreground">Details panel</div>;

  const layoutKey = `${LAYOUT_STORAGE_PREFIX}:${feature}:${showLeftFull ? "l" : "-"}${showRightFull ? "r" : "-"}`;
  // The sidebar keeps ONE width per module. Each open/closed combination
  // remembers its own layout, so opening the right panel used to snap the
  // sidebar to whatever width it last had with the panel open (Notes: 350 →
  // 275 px). The left share is remembered on its own and wins.
  const leftKey = `${LAYOUT_STORAGE_PREFIX}:${feature}:left`;
  const defaultLayout = useMemo<Layout | undefined>(() => {
    if (!resizable) return undefined;
    const saved = readPersistedLayout(layoutKey);
    const leftId = `${feature}-left`;
    const rightId = `${feature}-right`;
    const centerId = `${feature}-center`;
    const left = showLeftFull ? readPersistedLayout(leftKey)?.[leftId] : undefined;
    if (left === undefined) return saved;
    const right = showRightFull ? (saved?.[rightId] ?? 20) : 0;
    const center = 100 - left - right;
    if (center < 30) return saved;
    return {
      [leftId]: left,
      [centerId]: center,
      ...(showRightFull ? { [rightId]: right } : {}),
    };
  }, [layoutKey, leftKey, resizable, feature, showLeftFull, showRightFull]);

  const wide = useRightMode(`${LAYOUT_STORAGE_PREFIX}:${feature}`, rightMode, showRightFull);
  const onLayoutChanged = useCallback(
    (layout: Layout) => {
      if (!resizable) return;
      // In a wider mode the width you drag is that mode's; the usual layout stays.
      const left = layout[`${feature}-left`];
      if (wide.inMode()) {
        wide.remember();
        // The rail's own width still counts; the usual layout stays as it was.
        if (left !== undefined) writePersistedLayout(leftKey, { [`${feature}-left`]: left });
        return;
      }
      writePersistedLayout(layoutKey, layout);
      if (left !== undefined) writePersistedLayout(leftKey, { [`${feature}-left`]: left });
    },
    [layoutKey, leftKey, resizable, feature, wide],
  );

  const panels = (
    <ResizablePanelGroup
      key={layoutKey}
      direction="horizontal"
      defaultLayout={defaultLayout}
      onLayoutChanged={onLayoutChanged}
      disabled={!resizable}
      className="gap-0"
    >
      {showLeftFull ? (
        <ResizablePanel
          id={`${feature}-left`}
          defaultSize="20%"
          minSize={resizable ? LEFT_MIN : "20%"}
          maxSize={resizable ? "40%" : "20%"}
        >
          <aside
            className={cn(RAIL_WRAPPER, entering.left && "motion-panel")}
            data-side="left"
            data-rail-mode="full"
            style={RAIL_PAD}
          >
            {leftSlot}
          </aside>
        </ResizablePanel>
      ) : null}

      {showLeftFull ? <ResizableHandle /> : null}

      <ResizablePanel id={`${feature}-center`} defaultSize="60%" minSize="30%">
        <main
          className={flushCenter ? CENTER_WRAPPER_FLUSH : CENTER_WRAPPER}
          style={flushCenter ? undefined : CENTER_PAD}
        >
          {center}
        </main>
      </ResizablePanel>

      {showRightFull ? <ResizableHandle /> : null}

      {showRightFull ? (
        <ResizablePanel
          id={`${feature}-right`}
          panelRef={wide.panelRef}
          // A fixed (not resizable) right panel sits exactly at the floor: a
          // share of the window could fall under 280 px on a small one.
          defaultSize={resizable ? "20%" : RIGHT_MIN}
          minSize={RIGHT_MIN}
          maxSize={resizable ? "40%" : RIGHT_MIN}
        >
          <aside
            className={cn(RAIL_WRAPPER, entering.right && "motion-panel")}
            data-side="right"
            data-rail-mode="full"
            style={RAIL_PAD}
          >
            {rightSlot}
          </aside>
        </ResizablePanel>
      ) : null}
    </ResizablePanelGroup>
  );

  return (
    <>
      {notice ? (
        <div className="flex h-full min-h-0 flex-col bg-background px-4">
          {notice}
          <div className="flex min-h-0 flex-1">{panels}</div>
        </div>
      ) : (
        <div className="flex h-full min-h-0 bg-background px-4">{panels}</div>
      )}

      <Sheet open={leftSheetOpen} onOpenChange={onLeftSheetOpenChange}>
        <SheetContent side="left" className="w-[var(--width-sidebar)] max-w-[85vw] p-5">
          {leftSlot}
        </SheetContent>
      </Sheet>

      <Sheet open={rightSheetOpen} onOpenChange={onRightSheetOpenChange}>
        <SheetContent side="right" className="w-[var(--width-rail)] max-w-[85vw] p-4">
          {rightSlot}
        </SheetContent>
      </Sheet>
    </>
  );
}
