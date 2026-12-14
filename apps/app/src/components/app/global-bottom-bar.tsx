import { ChevronDown } from "lucide-react";
import { Fragment, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

import { useMarkBottomBar, useMarkBottomBarSurface } from "../../lib/bottom-bar-presence";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Kbd } from "../ui/kbd";
import { Separator } from "../ui/separator";
import {
  BOTTOM_BAR_MODE_CAP,
  type BottomBarAction,
  type BottomBarMode,
  useBottomBarMode,
} from "./bottom-bar-mode";
import { modeRowFit, type ModeRowSizes } from "./mode-row-fit";

/** One action of a mode's row: its label, then its key. `extra`: outside the
 *  fitted actions (an end action), measured with the row's other extras. */
function ModeButton({ action, extra = false }: { action: BottomBarAction; extra?: boolean }) {
  return (
    <Button
      variant={action.primary ? "default" : "ghost"}
      size="sm"
      disabled={action.disabled}
      onClick={action.run}
      data-mode-action={extra ? undefined : action.id}
      data-mode-extra={extra ? "" : undefined}
      className={action.primary ? undefined : "text-muted-foreground hover:text-foreground"}
    >
      {action.label}
      {action.keyHint ? <Kbd>{action.keyHint}</Kbd> : null}
    </Button>
  );
}

/** The cache key of an action's measured width: what changes its button. */
function widthKey(action: BottomBarAction): string {
  return `${action.id}\u0000${action.label}\u0000${action.keyHint ?? ""}`;
}

/** A row item's width with its inline margins. */
function outerWidth(el: Element | null): number {
  if (!(el instanceof HTMLElement)) return 0;
  const style = getComputedStyle(el);
  return el.offsetWidth + (Number.parseFloat(style.marginInlineStart) || 0);
}

/** Reads the row's measured sizes; caches each rendered action's width. */
function measureRow(
  row: HTMLElement,
  mode: BottomBarMode,
  widths: Map<string, number>,
  moreWidth: { current: number },
): ModeRowSizes {
  for (const el of row.querySelectorAll<HTMLElement>("[data-mode-action]")) {
    const action = mode.actions.find((a) => a.id === el.dataset.modeAction);
    if (action) widths.set(widthKey(action), el.offsetWidth);
  }
  const more = row.querySelector<HTMLElement>("[data-mode-more]");
  if (more) moreWidth.current = more.offsetWidth;
  const separator = row.querySelector<HTMLElement>("[data-slot=separator]");
  const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
  // The lead, status, end actions and an always-shown More (a mode with its own
  // extras) take room whatever fits: they count with the note, as one item.
  const fixed = [
    ...row.querySelectorAll("[data-mode-extra]"),
    row.querySelector("[data-mode-note]"),
  ].filter(Boolean);
  const fixedWidth = fixed.reduce((sum, el) => sum + outerWidth(el), 0);
  return {
    actions: mode.actions.map((a) => widths.get(widthKey(a))),
    more: mode.more?.length ? 0 : moreWidth.current,
    separator: separator?.offsetWidth ?? 1,
    gap,
    note: fixed.length > 0 ? fixedWidth + (fixed.length - 1) * gap : 0,
  };
}

/** Whether keyboard focus is on an action at or past `from` (about to leave the row). */
function focusLeaves(row: HTMLElement, mode: BottomBarMode, from: number): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !row.contains(active)) return false;
  const id = active.dataset.modeAction;
  return id !== undefined && mode.actions.findIndex((a) => a.id === id) >= from;
}

/**
 * How many of the mode's actions show inline, given the room the centre has
 * (`null`: unmeasured, so the cap). Widths are cached by action as they render;
 * More's and the note's are read from the row, so each pass converges before
 * paint. A focused action that moves under More hands focus to More.
 */
function useModeRowFit(
  mode: BottomBarMode,
  room: number | null,
): { rowRef: RefObject<HTMLDivElement | null>; count: number } {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const widths = useRef(new Map<string, number>());
  const moreWidth = useRef(0);
  const focusMore = useRef(false);
  const [fit, setFit] = useState<number | null>(null);
  const cap = Math.min(BOTTOM_BAR_MODE_CAP, mode.actions.length);
  const count = room === null || fit === null ? cap : Math.min(fit, cap);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const more = row.querySelector<HTMLElement>("[data-mode-more]");
    if (focusMore.current && more) {
      focusMore.current = false;
      more.focus();
    }
    if (room === null) return;
    const next = modeRowFit(measureRow(row, mode, widths.current, moreWidth), room, cap);
    if (next === count) return;
    if (next < count && focusLeaves(row, mode, next)) focusMore.current = true;
    setFit(next);
  }, [mode, room, count, cap]);
  return { rowRef, count };
}

/**
 * A mode's row (82b): its lead, its first six actions with their keys, divided
 * by a short hairline, then More ▾ for the rest (and the mode's own extras), its
 * status, its end actions and its note. When the centre is
 * too short for six (a 1024 px window beside every Live capsule), the last
 * ones join More too (dock call 3, 2026-12-08).
 */
function ModeRow({ mode, room }: { mode: BottomBarMode; room: number | null }) {
  const { rowRef, count } = useModeRowFit(mode, room);
  const shown = mode.actions.slice(0, count);
  const more = [...mode.actions.slice(count), ...(mode.more ?? [])];
  // More opens upward into the toasts' spot: they step under it while it's open.
  const [moreOpen, setMoreOpen] = useState(false);
  // Overflow gone (the window grew) with More open: it closes, and doesn't
  // reopen on its own when the overflow comes back.
  if (moreOpen && more.length === 0) setMoreOpen(false);
  useMarkBottomBarSurface(moreOpen && more.length > 0);
  return (
    <div
      ref={rowRef}
      data-slot="global-bottom-bar"
      data-mode={mode.id}
      className="flex flex-row items-center justify-center gap-2"
      style={{ height: "var(--bar-h)" }}
      role="toolbar"
      aria-label={mode.label}
    >
      {mode.lead ? (
        <span
          data-mode-extra=""
          className="me-2 font-sans text-sm font-medium whitespace-nowrap text-foreground"
        >
          {mode.lead}
        </span>
      ) : null}
      {shown.map((action, i) => (
        <Fragment key={action.id}>
          {i > 0 ? (
            // A short hairline, as other toolbars divide their groups (no middle
            // dot in copy). The row's gap spaces it, so it's narrower than the dot was.
            <Separator
              orientation="vertical"
              className="bg-hairline data-[orientation=vertical]:h-4"
            />
          ) : null}
          <ModeButton action={action} />
        </Fragment>
      ))}
      {more.length > 0 ? (
        <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              data-mode-more=""
              data-mode-extra={mode.more?.length ? "" : undefined}
              className="text-muted-foreground hover:text-foreground"
            >
              More
              <ChevronDown aria-hidden className="size-icon-xs" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="center" className="min-w-40">
            {more.map((action) => (
              <DropdownMenuItem key={action.id} disabled={action.disabled} onSelect={action.run}>
                {action.label}
                {action.keyHint ? (
                  <DropdownMenuShortcut>{action.keyHint}</DropdownMenuShortcut>
                ) : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {mode.status ? (
        <span
          data-mode-extra=""
          className="font-sans text-xs whitespace-nowrap text-muted-foreground tabular-nums"
        >
          {mode.status}
        </span>
      ) : null}
      {mode.end?.map((action) => (
        <ModeButton key={action.id} action={action} extra />
      ))}
      {mode.note ? (
        <span
          data-mode-note=""
          className="ms-2 font-sans text-xs whitespace-nowrap text-muted-foreground"
        >
          {mode.note}
        </span>
      ) : null}
    </div>
  );
}

/** A slot's content width: from its first child's edge to its last's. */
function contentWidth(el: Element | null): number {
  if (!el) return 0;
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect().width;
}

/**
 * The width a mode's row may take: the bar's inside, less what its side slots
 * hold and the Live capsules beside it. The centre sizes to its content, so its
 * own width can't say how much more it could take. `null` when it can't be measured.
 */
function centreRoom(root: HTMLElement, live: HTMLElement | null): number | null {
  const bar = root.parentElement;
  // No bar, or one with no layout (hidden, or a test without one): unmeasured.
  if (!bar || bar.clientWidth === 0) return null;
  const barStyle = getComputedStyle(bar);
  const inside =
    bar.clientWidth -
    (Number.parseFloat(barStyle.paddingLeft) || 0) -
    (Number.parseFloat(barStyle.paddingRight) || 0);
  const sides = contentWidth(root.previousElementSibling) + contentWidth(root.nextElementSibling);
  const liveWidth = live?.offsetWidth ?? 0;
  const gap = liveWidth > 0 ? Number.parseFloat(getComputedStyle(root).columnGap) || 0 : 0;
  return Math.floor(inside - sides - liveWidth - gap);
}

/** Watches the bar, its side slots and Live while a mode is on (`modeId`). */
function useCentreRoom(
  rootRef: RefObject<HTMLDivElement | null>,
  liveRef: RefObject<HTMLDivElement | null>,
  modeId: string | undefined,
): number | null {
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !modeId || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const next = centreRoom(root, liveRef.current);
      setRoom((prev) => (prev === next ? prev : next));
    };
    const observer = new ResizeObserver(measure);
    const sides = [root.previousElementSibling, root.nextElementSibling];
    const watch = () => {
      observer.disconnect();
      for (const el of [root.parentElement, liveRef.current, ...sides]) {
        if (el) observer.observe(el);
      }
      for (const side of sides) for (const child of side?.children ?? []) observer.observe(child);
    };
    // A side slot swapping its content (Home's Edit for Add and Done) resizes
    // nothing the observer watches: re-watch and re-measure.
    const swaps = new MutationObserver(() => {
      watch();
      measure();
    });
    for (const side of sides) if (side) swaps.observe(side, { childList: true });
    watch();
    measure();
    return () => {
      observer.disconnect();
      swaps.disconnect();
    };
  }, [rootRef, liveRef, modeId]);
  return modeId ? room : null;
}

/**
 * The bottom bar's centre: what's going on (dock and island DI3.1). A page's
 * mode (the Inbox's triage, a multi-select) takes it while it applies; Live
 * (`live`, the app shell passes `LiveCapsules`) sits after it, compact beside a
 * mode (DI3.5 a). Nothing live and no mode: the centre is empty. Search and New
 * are in the top bar since LC-3, and Quick capture keeps only its key (DI3.3).
 * It keeps one place in the tree, so a card stays open and nothing remounts
 * when a mode starts or ends.
 */
export function GlobalBottomBar({ live }: { live?: (compact: boolean) => ReactNode } = {}) {
  const mode = useBottomBarMode();
  // Toasts sit just above this bar; without it they drop to the window's edge.
  useMarkBottomBar();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef<HTMLDivElement | null>(null);
  const room = useCentreRoom(rootRef, liveRef, mode?.id);
  return (
    <div ref={rootRef} className="flex min-w-0 flex-row items-center justify-center gap-4">
      {/* Keyed by the mode: a new mode starts with More closed. */}
      {mode ? <ModeRow key={mode.id} mode={mode} room={room} /> : null}
      {/* Live keeps its width; the mode's last actions yield to More instead. */}
      <div ref={liveRef} className="flex shrink-0 items-center empty:hidden">
        {live?.(!!mode)}
      </div>
    </div>
  );
}
