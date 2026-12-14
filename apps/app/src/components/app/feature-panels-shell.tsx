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
  /**
   * Opt-in (Mail v4, call 46 a): below this window width the right card hides by
   * default, and the bottom bar's right toggle shows it over the centre card
   * instead of beside it, so the centre never narrows. Widening restores the
   * person's own setting, kept across reloads. Absent: today's rule only (the
   * 900 px sheets).
   */
  rightOverlayBelow?: number;
};

type RailMode = "full" | "sheet" | "hidden";
type Layout = Record<string, number>;
/** full: cards side by side; overlay: the right card floats over the centre; sheet: both slide over. */
type ViewportMode = "full" | "overlay" | "sheet";

const BP_NARROW = 900;
// The right panel's setting for a wide window, while a narrow one hides it.
const WIDE_RIGHT_PREFIX = "moduo:panels-right-wide:v1";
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

/** The person's wide-window right panel setting, saved while a narrow window hides it. */
function readWideRight(feature: FeatureLayoutKey): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${WIDE_RIGHT_PREFIX}:${feature}`);
    return raw === "1" ? true : raw === "0" ? false : null;
  } catch {
    return null;
  }
}

function writeWideRight(feature: FeatureLayoutKey, value: boolean | null): void {
  if (typeof window === "undefined") return;
  try {
    const key = `${WIDE_RIGHT_PREFIX}:${feature}`;
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
    /* storage disabled: the setting lives for this mount only */
  }
}

function viewportModeFor(viewport: number, overlayBelow: number | undefined): ViewportMode {
  if (viewport < BP_NARROW) return "sheet";
  if (overlayBelow !== undefined && viewport < overlayBelow) return "overlay";
  return "full";
}

type Panels = { left: boolean; right: boolean };

/**
 * What moving between viewport modes does: the panels to set, the wide-window
 * snapshot to keep (`pref`), and the right card's saved wide setting (`wide`:
 * a value to save, null to clear, absent to leave). Null: nothing to do.
 */
type ModeChange = { panels: Panels; pref: Panels; wide?: boolean | null };
type ModeContext = { cur: Panels; pref: Panels; wide: boolean | null; optIn: boolean };

function modeChange(
  prev: ViewportMode | "init",
  next: ViewportMode,
  ctx: ModeContext,
): ModeChange | null {
  if (prev === "init") return modeAtMount(next, ctx);
  if (next === "overlay") return intoOverlay(prev, ctx);
  if (next === "sheet") {
    const right = prev === "overlay" ? (ctx.wide ?? false) : ctx.cur.right;
    return { panels: { left: false, right: false }, pref: { left: ctx.cur.left, right } };
  }
  return intoFull(prev, ctx);
}

/** Mounting: wide, a setting saved while narrow comes back; narrow, the right card hides. */
function modeAtMount(next: ViewportMode, { cur, wide, optIn }: ModeContext): ModeChange | null {
  if (next === "overlay")
    return { panels: { ...cur, right: false }, pref: cur, wide: wide ?? cur.right };
  if (next !== "full") return null;
  if (!optIn || wide === null) return { panels: cur, pref: cur };
  const panels = { ...cur, right: wide };
  return { panels, pref: panels, wide: null };
}

/** Narrowing under the overlay width: the right card hides, its setting saved. */
function intoOverlay(prev: ViewportMode, { cur, pref, wide }: ModeContext): ModeChange {
  if (prev === "full") return { panels: { ...cur, right: false }, pref: cur, wide: cur.right };
  // Up from the sheets: the left card returns, the right stays hidden.
  return { panels: { left: pref.left, right: false }, pref, wide: wide ?? pref.right };
}

/** Widening: the right card's own setting returns. */
function intoFull(prev: ViewportMode, { cur, pref, wide, optIn }: ModeContext): ModeChange {
  if (prev === "overlay") {
    const panels = { ...cur, right: wide ?? cur.right };
    return { panels, pref: panels, wide: null };
  }
  const panels = { left: pref.left, right: wide ?? pref.right };
  return optIn ? { panels, pref, wide: null } : { panels, pref };
}

const RAIL_WRAPPER =
  "min-h-0 min-w-0 h-full w-full rounded-xl border border-border bg-card flex flex-col overflow-hidden";
const CENTER_WRAPPER =
  "min-h-0 min-w-0 h-full w-full rounded-xl border border-border bg-card overflow-auto relative";
const CENTER_WRAPPER_FLUSH =
  "min-h-0 min-w-0 h-full w-full rounded-xl border border-border bg-card overflow-hidden relative flex flex-col";
// The right card over the centre (rightOverlayBelow): where it would sit, at the
// window's 16 px edge, the rail's width, lifted by a shadow; no scrim, so the
// bar's toggle beside it stays in reach.
const RAIL_OVERLAY =
  "absolute inset-y-0 right-4 z-(--z-rail) w-(--width-rail) min-h-0 rounded-xl border border-border bg-card flex flex-col overflow-hidden shadow-lg";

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
  rightOverlayBelow,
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
  const lastViewportModeRef = useRef<ViewportMode | "init">("init");
  const mountChangeRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
  const overlayOptIn = rightOverlayBelow !== undefined;
  const viewportMode = viewportModeFor(viewport, rightOverlayBelow);

  // Drive transitions between the viewport modes (modeChange). The overlay mode
  // keeps the person's wide setting for the right card in storage, so a reload
  // while narrow doesn't turn the hidden card into their setting.
  useEffect(() => {
    const prev = lastViewportModeRef.current;
    lastViewportModeRef.current = viewportMode;
    if (prev === viewportMode) return;
    const wide = overlayOptIn ? readWideRight(feature) : null;
    const change = modeChange(prev, viewportMode, {
      cur: panelState,
      pref: fullModePreferenceRef.current,
      wide,
      optIn: overlayOptIn,
    });
    if (!change) return;
    fullModePreferenceRef.current = change.pref;
    if (viewportMode === "sheet") {
      // Force-close in sheet mode so the sheet doesn't pop open just because
      // the panel was open at full width. User re-opens via the toggle.
      setLeftSheetOpen(false);
      setRightSheetOpen(false);
    }
    const { left, right } = change.panels;
    const send = () => {
      // The saved setting changes with the panels, never ahead of them.
      if (change.wide !== undefined) writeWideRight(feature, change.wide);
      if (left !== panelState.left || right !== panelState.right) {
        dispatchLayoutPanelsSet({ feature, left, right });
      }
    };
    // At mount the app chrome may not listen yet (its effect runs after this
    // child's on a cold load): the first change waits a turn.
    if (prev !== "init") return send();
    mountChangeRef.current = setTimeout(() => {
      mountChangeRef.current = null;
      send();
    }, 0);
  }, [feature, overlayOptIn, panelState, viewportMode]);
  // Unmounted before it was sent: drop it, and plan again if mounted again.
  useEffect(
    () => () => {
      if (mountChangeRef.current === null) return;
      clearTimeout(mountChangeRef.current);
      mountChangeRef.current = null;
      lastViewportModeRef.current = "init";
    },
    [],
  );

  // The overlay opens only from a toggle while narrow: the forced hide on the way
  // in, and the stored setting at mount, never show it on their own.
  const [overlayOpen, setOverlayOpen] = useState(false);
  const prevRightRef = useRef(panelState.right);
  useEffect(() => {
    const was = prevRightRef.current;
    prevRightRef.current = panelState.right;
    if (viewportMode !== "overlay") setOverlayOpen(false);
    else if (was !== panelState.right) setOverlayOpen(panelState.right);
  }, [panelState.right, viewportMode]);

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

  const showLeftFull = viewportMode !== "sheet" && panelState.left;
  const showRightFull = viewportMode === "full" && showRight;
  const showRightOverlay = viewportMode === "overlay" && overlayOpen && showRight;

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

  const modeWidth = useRightMode(`${LAYOUT_STORAGE_PREFIX}:${feature}`, rightMode, showRightFull);
  const onLayoutChanged = useCallback(
    (layout: Layout) => {
      if (!resizable) return;
      // In a wider mode the width you drag is that mode's; the usual layout stays.
      const left = layout[`${feature}-left`];
      if (modeWidth.inMode()) {
        modeWidth.remember();
        // The rail's own width still counts; the usual layout stays as it was.
        if (left !== undefined) writePersistedLayout(leftKey, { [`${feature}-left`]: left });
        return;
      }
      writePersistedLayout(layoutKey, layout);
      if (left !== undefined) writePersistedLayout(leftKey, { [`${feature}-left`]: left });
    },
    [layoutKey, leftKey, resizable, feature, modeWidth],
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
          panelRef={modeWidth.panelRef}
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

  // Outside the panel group, so opening it never resizes the centre.
  const overlay = showRightOverlay ? (
    <aside
      className={cn(RAIL_OVERLAY, "motion-panel")}
      data-side="right"
      data-rail-mode="overlay"
      style={RAIL_PAD}
    >
      {rightSlot}
    </aside>
  ) : null;

  return (
    <>
      {notice ? (
        <div className="flex h-full min-h-0 flex-col bg-background px-4">
          {notice}
          <div className={cn("flex min-h-0 flex-1", overlayOptIn && "relative")}>
            {panels}
            {overlay}
          </div>
        </div>
      ) : (
        <div className={cn("flex h-full min-h-0 bg-background px-4", overlayOptIn && "relative")}>
          {panels}
          {overlay}
        </div>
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
