// HW-20 — W14 Waiting on's drawing (studio-group2.js `waitingW`, `expanded2`),
// on the kit: the layout per size, the rows, the wide split and the states.
// Pure view: the rows come from `waitingOnForHome` / `keepGotIt`
// (features/tasks/home-waiting.ts) and every action from the caller, so the
// stories draw it with fixture rows.
//
//   2×1, 2×2   a list, oldest first: two lines per item when every item fits
//              that way, else one; one-line rows name who in the middle from
//              560 px inside.
//   4×2 wide   from 860 px inside, the count on the left (Waiting on has no
//              next thing to lift, §11.1 rule 3 widened) and the rows beside
//              it, one line each once that side is 560 px wide. One column
//              at any width (the frame's).
//
// A row: who (an avatar), what, and a second line with the age first, then
// who, then where. Got it is the one step: the row strikes through and stays
// until you leave Home (H27 a). Nudge shows on hover and opens the thread.
// On the web, mail is left out and one quiet line at the bottom says so.

import { Check, Hourglass, Mail } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { waitingAge, type WaitingOnRow } from "@/features/tasks/home-waiting";
import { cn } from "@/lib/utils";

import type { WidgetSize } from "../../engine/types";
import { BigNumber } from "../../kit/big-number";
import { fitRows, MORE_LINE_H, type RowVariant } from "../../kit/fit";
import { ROW_FOCUS_RING } from "../../kit/focus-ring";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { Keep, MoreLine, Tile, TileList, TileRow, TileRowControl } from "../../kit/tile";
import { useRowClick } from "../../kit/tile-actions";
import { useRowHeights, useTileLayout } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";

export const WAITING_NAME = "Waiting on";

/** What Waiting on's rows do; the widget wires them to the store and the mail engine. */
export interface WaitingOnActions {
  /** Got it: clear the wait (with Undo); `index` is its row, where it stays (H27 a). */
  gotIt: (row: WaitingOnRow, index: number) => void;
  /** Press a got row again: the Got it's Undo. */
  undo: (row: WaitingOnRow) => void;
  /** Nudge: open the thread (the task in Tasks, the mail in Mail). */
  nudge: (row: WaitingOnRow) => void;
  /** Open the item (⌘-click, or a click in the expanded view). */
  open: (row: WaitingOnRow) => void;
}

export interface WaitingOnViewProps {
  rows: readonly WaitingOnRow[];
  actions: WaitingOnActions;
  /** false on a "view" member: no Got it or Nudge; rows still open. */
  canWrite: boolean;
  size: WidgetSize;
  nowMs: number;
  /** On the web: mail is left out, and the bottom line says so. */
  web?: boolean;
  /** The "Updated 10:31" line when a source is stale. */
  stale?: ReactNode;
  /** Stories only: draw this row's hover (the studio's hover frame). */
  hoverRow?: number;
}

/** From this width inside, one-line rows name who in the middle (the frame's 560 px). */
const WIDE_ROWS = 560;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;
/** The web line's room: the more line's. */
const WEB_H = MORE_LINE_H;

const DONE = "line-through decoration-subtle-foreground opacity-50";

/** The studio's `waitNone`: an hourglass run out, and a small check. */
export const WAIT_NONE_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M30 8h36M30 64h36M34 8v10c0 6 14 12 14 18s-14 12-14 18v10M62 8v10c0 6-14 12-14 18s14 12 14 18v10" />
    </g>
    <path
      className={ILL_DETAIL}
      d="m66 30 4 4 8-8"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </>
);

/** The tile's words for nothing waiting and for a first failed read. */
export const WAITING_EMPTY = "Nobody owes you anything";
export const WAITING_ERROR = "Couldn't load what you're waiting on";

/**
 * Nothing waiting: the hourglass, quiet words, no full stop. On the web the
 * line that mail is on your Mac stays under it (mail may be waiting there).
 */
export function WaitingOnEmpty({ web, stale }: { web?: boolean; stale?: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
      <div className="min-h-0 flex-1">
        <WidgetState kind="empty" title={WAITING_EMPTY} illustration={WAIT_NONE_DRAWING} />
      </div>
      <StaleLine stale={stale} />
      {web ? <WebLine /> : null}
    </div>
  );
}

/** Who it waits on: their avatar, or an hourglass for a wait on a thing. */
function Who({ row }: { row: WaitingOnRow }) {
  const { item } = row;
  if (item.kind === "task" && item.whoId === null) {
    return (
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-full bg-state-active text-subtle-foreground"
      >
        <Hourglass className="size-icon-xs" />
      </span>
    );
  }
  return <PersonAvatar name={item.who} id={item.whoId ?? undefined} size="sm" />;
}

/** Got it: a ring that fills when pressed; pressed again, it's the Undo. */
function GotIt({
  row,
  index,
  actions,
}: {
  row: WaitingOnRow;
  index: number;
  actions: WaitingOnActions;
}) {
  return (
    <TileRowControl className="order-2">
      <button
        type="button"
        aria-label={row.done ? `Undo Got it on ${row.item.what}` : `Got it: ${row.item.what}`}
        aria-pressed={row.done}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          if (row.done) actions.undo(row);
          else actions.gotIt(row, index);
        }}
        className={cn("grid size-7 place-items-center rounded-full", ROW_FOCUS_RING)}
      >
        <span
          aria-hidden="true"
          className={cn(
            "grid size-5.5 place-items-center rounded-full border",
            row.done
              ? "border-foreground bg-foreground text-card"
              : "border-subtle-foreground text-subtle-foreground",
          )}
        >
          <Check className="size-icon-xs" strokeWidth={2.5} />
        </span>
      </button>
    </TileRowControl>
  );
}

/** Nudge: shown on hover (or focus inside the row), opens the thread. */
function Nudge({
  row,
  actions,
  forced,
}: {
  row: WaitingOnRow;
  actions: WaitingOnActions;
  forced: boolean;
}) {
  return (
    <TileRowControl
      className={cn("order-1", forced ? "flex" : "hidden group-focus-within:flex group-hover:flex")}
    >
      <Button size="sm" variant="ghost" onClick={() => actions.nudge(row)}>
        <Keep>Nudge</Keep>
      </Button>
    </TileRowControl>
  );
}

const KIND_ICON = { task: Check, mail: Mail } as const;

interface RowProps {
  row: WaitingOnRow;
  index: number;
  variant: RowVariant;
  nowMs: number;
  canWrite: boolean;
  actions: WaitingOnActions;
  /** One-line rows name who in the middle (560 px and wider). */
  wide: boolean;
  /** Stories: draw the hover. */
  hover: boolean;
  /** The expanded view's highlighted row (H26 a). */
  highlight?: boolean;
}

/** One wait: who, what, and the age first on the second line (rule 6). */
export function WaitingOnRowView({
  row,
  index,
  variant,
  nowMs,
  canWrite,
  actions,
  wide,
  hover,
  highlight,
}: RowProps) {
  const rowClick = useRowClick();
  const { item, done } = row;
  const age = waitingAge(item.sinceMs, nowMs);
  const acts = canWrite && !done;
  const hideOnHover = acts && (hover ? "hidden" : "group-focus-within:hidden group-hover:hidden");
  const KindIcon = KIND_ICON[item.kind];
  return (
    <TileRow
      height={variant.height}
      onClick={rowClick(item.key, () => actions.open(row))}
      label={`${item.what}, ${item.who}, ${age}`}
      className={cn("group gap-3.5", (hover || highlight) && "bg-state-hover")}
    >
      <Who row={row} />
      {variant.lines === 1 ? (
        <>
          <span className={cn("min-w-0 flex-1 truncate text-md text-foreground", done && DONE)}>
            {item.what}
          </span>
          {wide ? (
            <span
              className={cn(
                "flex max-w-1/3 min-w-0 items-center gap-1.5 text-xs text-muted-foreground",
                done && "opacity-50",
              )}
            >
              <KindIcon
                aria-hidden="true"
                className="size-icon-sm shrink-0 text-subtle-foreground"
              />
              <span className="truncate">{item.who}</span>
            </span>
          ) : null}
          <span
            className={cn(
              "min-w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums",
              hideOnHover,
              done && "opacity-50",
            )}
          >
            <Keep>{age}</Keep>
          </span>
        </>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn("truncate text-md leading-5 text-foreground", done && DONE)}>
            {item.what}
          </span>
          <span
            className={cn(
              "flex h-5 min-w-0 items-center gap-1.5 text-xs text-muted-foreground",
              done && "opacity-50",
            )}
          >
            <Keep className="tabular-nums">{age}</Keep>
            <span className="min-w-0 shrink truncate">{item.who}</span>
            <span className="min-w-0 flex-1 truncate text-subtle-foreground">{item.where}</span>
          </span>
        </span>
      )}
      {/* Got it comes first in the DOM, so Space on the row presses it (H37 b);
          Nudge is drawn before it (order). */}
      {canWrite ? <GotIt row={row} index={index} actions={actions} /> : null}
      {acts ? <Nudge row={row} actions={actions} forced={hover} /> : null}
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** On the web: mail lives on your Mac (K10), said once, quietly, at the bottom. */
function WebLine() {
  return (
    <div className="mt-auto flex h-8 shrink-0 items-end text-xs text-subtle-foreground">
      <span className="flex min-w-0 items-center gap-1.5">
        <Mail aria-hidden="true" className="size-icon-sm shrink-0" />
        <span className="truncate">Mail you're waiting on shows in Moduo for Mac</span>
      </span>
    </div>
  );
}

/**
 * Rows from the top: the richest that fit every item (two lines, else one),
 * else whole rows and "N more". `oneLineOnly` past 560 px beside the count.
 */
function Rows({
  rows,
  actions,
  canWrite,
  nowMs,
  web,
  stale,
  hoverRow,
  width,
  height,
  oneLineOnly,
}: Omit<WaitingOnViewProps, "size"> & { width: number; height: number; oneLineOnly: boolean }) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const variants = oneLineOnly ? [one] : [two, one];
  const fitIn = (room: number) => {
    const fit = fitRows(rows.length, room, variants);
    // Not even one two-line row fits beside the more line: one-line rows instead.
    return fit.shown === 0 ? fitRows(rows.length, room, [one]) : fit;
  };
  const room = height - (stale ? STALE_H : 0);
  // The web line shows only when every row does, so its room is kept only then.
  let fit = fitIn(room);
  if (web && fit.more === 0) fit = fitIn(room - WEB_H);
  const shown = Math.max(1, fit.shown);
  const wide = width >= WIDE_ROWS;
  return (
    <TileList>
      {rows.slice(0, shown).map((row, index) => (
        <WaitingOnRowView
          key={row.item.key}
          row={row}
          index={index}
          variant={fit.variant}
          nowMs={nowMs}
          canWrite={canWrite}
          actions={actions}
          wide={wide}
          hover={hoverRow === index}
        />
      ))}
      <StaleLine stale={stale} />
      {fit.more > 0 ? (
        <MoreLine count={fit.more} name={layout.title ? undefined : WAITING_NAME} />
      ) : web ? (
        <WebLine />
      ) : null}
    </TileList>
  );
}

/** Wide: the count on the left, large and light, with its word and the oldest; the rows beside it. */
function Split(props: WaitingOnViewProps) {
  const { rows, nowMs } = props;
  const layout = useTileLayout();
  // Every row drawn, got ones too, as the studio counts (they stay until you leave Home).
  const oldest = rows[0]?.item ?? null;
  return (
    <Tile name={WAITING_NAME}>
      <div
        className="flex min-h-0 shrink-0 flex-col"
        // The column's width is geometry from the tile's layout.
        style={{ width: layout.leftWidth }}
      >
        <BigNumber
          value={String(rows.length)}
          maxWidth={layout.leftWidth}
          maxHeight={layout.inner.height * 0.3}
          className="font-light tracking-tight"
        />
        <p className="mt-2.5 text-sm text-muted-foreground">
          <Keep>waiting on others</Keep>
        </p>
        {oldest ? (
          <p className="mt-auto truncate text-xs text-subtle-foreground tabular-nums">
            {`Oldest ${waitingAge(oldest.sinceMs, nowMs)}, ${oldest.who}`}
          </p>
        ) : null}
      </div>
      <div
        className="flex min-h-0 shrink-0 flex-col"
        // The rows' width is geometry from the tile's layout.
        style={{ width: layout.rightWidth }}
      >
        <Rows
          {...props}
          width={layout.rightWidth}
          height={layout.inner.height}
          oneLineOnly={layout.rightWidth >= WIDE_ROWS}
        />
      </div>
    </Tile>
  );
}

/** Waiting on's tile body at its size. */
export function WaitingOnView(props: WaitingOnViewProps) {
  const layout = useTileLayout();
  if (props.rows.length === 0) {
    return (
      <Tile name={WAITING_NAME}>
        <WaitingOnEmpty web={props.web} stale={props.stale} />
      </Tile>
    );
  }
  if (layout.split) return <Split {...props} />;
  return (
    <Tile name={WAITING_NAME}>
      <Rows
        {...props}
        width={layout.inner.width}
        height={layout.inner.height}
        oneLineOnly={false}
      />
    </Tile>
  );
}

/**
 * The expanded view (studio `expanded2`): every wait as a two-line row,
 * oldest first, got ones struck through in place, the clicked row
 * highlighted (H26 a).
 */
export function WaitingOnExpandedView({
  rows,
  actions,
  canWrite,
  nowMs,
  web,
  stale,
  item,
}: Omit<WaitingOnViewProps, "size" | "hoverRow"> & { item?: string }) {
  const heights = useRowHeights();
  const two: RowVariant = { lines: 2, height: heights.two };
  return (
    <TileList>
      {rows.map((row, index) => (
        <WaitingOnRowView
          key={row.item.key}
          row={row}
          index={index}
          variant={two}
          nowMs={nowMs}
          canWrite={canWrite}
          actions={actions}
          wide
          hover={false}
          highlight={row.item.key === item}
        />
      ))}
      <StaleLine stale={stale} />
      {web ? <WebLine /> : null}
    </TileList>
  );
}
