// HW-25 — W50 Catch up's drawing (studio-group2.js `catchW`, `expanded2`), on
// the kit: the layout per size, the rows, the wide split and the states. Pure
// view: the rows come from `shapeCatchupWidget` (features/chat/catchup/widget.ts)
// and every action from the caller, so the stories draw it with fixture rows.
//
//   2×1, 2×2   a list, newest first: two lines per item while every item
//              fits that way (under 300 px inside, two lines only), else one
//              line with the time on the right; "N more" when they don't fit.
//   wide       from 860 px inside (a 2×2 in the widest windows), the count on
//              the left with "waiting for you", as Inbox's (Catch up has no
//              next thing to lift); the rows beside it.
//
// A row: who (an avatar, the name bold), why it's yours, and the time; the
// second line starts with the time (rule 6), then what they said. A quiet
// line (someone added you) is drawn quieter, listed but never counted. Hover
// (or a key inside the row) swaps the time for Reply, Later and Done, as in
// Catch up; Done comes first in the DOM, so Space on the row presses it.

import { Check, Clock, MessageCircle, Reply } from "lucide-react";
import type { ReactNode } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { IconButton } from "@/components/ui/icon-button";
import type { CatchupWidgetRow } from "@/features/chat/catchup/widget";
import { cn } from "@/lib/utils";

import { BigNumber } from "../../kit/big-number";
import { fitRows, type RowVariant } from "../../kit/fit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { Keep, MoreLine, Tile, TileList, TileRow, TileRowControl } from "../../kit/tile";
import { useRowClick } from "../../kit/tile-actions";
import { useRowHeights, useTileLayout } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";

export const CATCH_NAME = "Catch up";
/** The empty state, in Catch up's own words. */
export const CATCH_EMPTY = "All caught up";
/** A first failed read (the frame's offline words). */
export const CATCH_ERROR = "Can't reach Chat right now";
export const CATCH_NO_ACCESS = "No access to Chat";

/** Under this inner width, a list keeps two-line rows (the studio's `fitRows`). */
const NARROW_ROWS = 300;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;

/** The studio's `caughtUp`: a speech bubble, and a small tick. */
export const CAUGHT_UP_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 14h48a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H34l-12 10V50h-4a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4Z" />
      <path d="M26 26h32M26 36h20" />
    </g>
    <circle
      className={cn(ILL_DETAIL, "fill-card")}
      cx="72"
      cy="50"
      r="11"
      stroke="currentColor"
      strokeWidth={1.25}
    />
    <path
      className={ILL_DETAIL}
      d="m67 50 3.5 3.5L77 47"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </>
);

/** A row as the tile draws it: the shaped row and its time ("10:31", "Yesterday"). */
export type CatchUpRow = CatchupWidgetRow & { when: string };

/** What Catch up's rows do; the widget wires them to Chat. Absent: no controls (a story). */
export interface CatchUpActions {
  /** Reply: open the message in its conversation. */
  reply: (row: CatchUpRow) => void;
  /** Later: put it off (Catch up's Later times). */
  later: (row: CatchUpRow) => void;
  /** Done: it leaves the list (with Undo). */
  done: (row: CatchUpRow) => void;
}

/** Nothing waiting: the bubble and its tick, quiet words, no full stop. */
export function CatchUpEmpty() {
  return <WidgetState kind="empty" title={CATCH_EMPTY} illustration={CAUGHT_UP_DRAWING} />;
}

/** Who the line is about: their avatar, or a bubble for a line about a conversation. */
function Who({ row }: { row: CatchUpRow }) {
  if (!row.who) {
    return (
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-full bg-state-active text-subtle-foreground"
      >
        <MessageCircle className="size-icon-xs" />
      </span>
    );
  }
  return <PersonAvatar name={row.who} id={row.whoId ?? undefined} size="sm" />;
}

/**
 * "<b>Marta Kowalczyk</b> mentioned you, design": only the name is strong
 * (H53 a). The why gives way first; a name too long for the row ends in "…".
 */
function Main({ row }: { row: CatchUpRow }) {
  return (
    <span
      className={cn(
        "flex min-w-0 items-baseline gap-1 text-md",
        row.quiet ? "text-subtle-foreground" : "text-muted-foreground",
      )}
    >
      {row.who ? (
        <span
          className={cn(
            "min-w-0 max-w-full shrink-0 truncate",
            !row.quiet && "font-medium text-foreground",
          )}
        >
          {row.who}
        </span>
      ) : null}
      <span className="min-w-0 truncate">{row.line}</span>
    </span>
  );
}

/** Hover's Reply, Later and Done. Done first in the DOM (Space presses it), drawn last. */
function RowActions({
  row,
  actions,
  forced,
}: {
  row: CatchUpRow;
  actions: CatchUpActions;
  forced: boolean;
}) {
  return (
    <TileRowControl
      className={cn("gap-0.5", forced ? "flex" : "hidden group-focus-within:flex group-hover:flex")}
    >
      <IconButton
        icon={Check}
        label={`Done: ${row.who ?? ""} ${row.line}`.trim()}
        tooltip="Done"
        className="order-3"
        onClick={() => actions.done(row)}
      />
      {/* A quiet line has nothing to reply to or put off, as in Catch up. */}
      {!row.quiet ? (
        <IconButton
          icon={Clock}
          label="Later"
          className="order-2"
          onClick={() => actions.later(row)}
        />
      ) : null}
      {!row.quiet && row.messageId ? (
        <IconButton
          icon={Reply}
          label="Reply"
          className="order-1"
          onClick={() => actions.reply(row)}
        />
      ) : null}
    </TileRowControl>
  );
}

interface RowProps {
  row: CatchUpRow;
  variant: RowVariant;
  actions?: CatchUpActions;
  /** Draw the hover (a story, the frame's hover picture). */
  hover?: boolean;
  /** The expanded view's highlighted row (H26 a). */
  highlight?: boolean;
  onOpen: (row: CatchUpRow) => void;
}

/** One item: who and why, the time, and what they said. */
export function CatchUpRowView({ row, variant, actions, hover, highlight, onOpen }: RowProps) {
  const rowClick = useRowClick();
  const hideOnHover = actions
    ? hover
      ? "hidden"
      : "group-focus-within:hidden group-hover:hidden"
    : undefined;
  const label = [row.who ? `${row.who} ${row.line}` : row.line, row.when].join(", ");
  return (
    <TileRow
      height={variant.height}
      onClick={rowClick(row.id, () => onOpen(row))}
      label={label}
      className={cn("group gap-3.5", highlight ? "bg-state-active" : hover && "bg-state-hover")}
    >
      {variant.lines === 1 ? (
        <>
          <Who row={row} />
          <span className="flex min-w-0 flex-1">
            <Main row={row} />
          </span>
          <span
            className={cn(
              "min-w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums",
              hideOnHover,
            )}
          >
            <Keep>{row.when}</Keep>
          </span>
        </>
      ) : (
        <>
          <span className="flex h-10 shrink-0 items-start">
            <Who row={row} />
          </span>
          <span className="grid min-w-0 flex-1">
            <span className="flex min-w-0 leading-5">
              <Main row={row} />
            </span>
            <span className="flex h-5 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Keep className="tabular-nums">{row.when}</Keep>
              {row.snippet ? (
                <span className="min-w-0 truncate text-subtle-foreground">{row.snippet}</span>
              ) : null}
            </span>
          </span>
        </>
      )}
      {actions ? <RowActions row={row} actions={actions} forced={!!hover} /> : null}
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

export interface CatchUpViewProps {
  rows: readonly CatchUpRow[];
  /** Waiting for you (quiet lines aren't counted): the wide tile's number. */
  count: number;
  /** "Updated 10:31" when the last read failed. */
  stale?: ReactNode;
  actions?: CatchUpActions;
  /** Stories only: draw this row's hover (the studio's hover frame). */
  hoverRow?: number;
  /** Open an item (⌘-click, or a click in the expanded view). */
  onOpen: (row: CatchUpRow) => void;
}

/** Rows from the top: the richest that fit every item, else whole rows and "N more". */
function Rows({
  rows,
  stale,
  actions,
  hoverRow,
  onOpen,
  width,
  height,
}: Omit<CatchUpViewProps, "count"> & { width: number; height: number }) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const room = height - (stale ? STALE_H : 0);
  const variants = width < NARROW_ROWS ? [two] : [two, one];
  let fit = fitRows(rows.length, room, variants);
  // Not even one two-line row fits beside the more line: one-line rows instead.
  if (fit.shown === 0 && rows.length > 0) fit = fitRows(rows.length, room, [one]);
  const shown = rows.slice(0, Math.max(fit.shown, Math.min(1, rows.length)));
  return (
    <TileList>
      {shown.map((row, i) => (
        <CatchUpRowView
          key={row.id}
          row={row}
          variant={fit.variant}
          actions={actions}
          hover={hoverRow === i}
          onOpen={onOpen}
        />
      ))}
      <StaleLine stale={stale} />
      <MoreLine count={fit.more} name={layout.title ? undefined : CATCH_NAME} />
    </TileList>
  );
}

/** Wide: the count on the left, large and light, with its words; the rows beside it. */
function Split(props: CatchUpViewProps) {
  const layout = useTileLayout();
  return (
    <Tile name={CATCH_NAME}>
      <div
        className="flex min-h-0 shrink-0 flex-col"
        // The column's width is geometry from the tile's layout.
        style={{ width: layout.leftWidth }}
      >
        <BigNumber
          value={String(props.count)}
          maxWidth={layout.leftWidth}
          maxHeight={layout.inner.height * 0.3}
          className="font-light tracking-tight"
        />
        <p className="mt-2.5 text-sm text-muted-foreground">
          <Keep>waiting for you</Keep>
        </p>
      </div>
      <div
        className="flex min-h-0 shrink-0 flex-col"
        // The rows' width is geometry from the tile's layout.
        style={{ width: layout.rightWidth }}
      >
        <Rows {...props} width={layout.rightWidth} height={layout.inner.height} />
      </div>
    </Tile>
  );
}

/** Catch up's tile body at its size. */
export function CatchUpView(props: CatchUpViewProps) {
  const layout = useTileLayout();
  if (props.rows.length === 0) {
    return (
      <Tile name={CATCH_NAME}>
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <CatchUpEmpty />
          </div>
          <StaleLine stale={props.stale} />
        </div>
      </Tile>
    );
  }
  if (layout.split) return <Split {...props} />;
  return (
    <Tile name={CATCH_NAME}>
      <Rows {...props} width={layout.inner.width} height={layout.inner.height} />
    </Tile>
  );
}

/**
 * The expanded view (studio `expanded2`): every item as a two-line row,
 * newest first, the clicked row highlighted (H26 a), Reply, Later and Done
 * on hover.
 */
export function CatchUpExpandedView({
  rows,
  stale,
  actions,
  onOpen,
  item,
}: Omit<CatchUpViewProps, "count" | "hoverRow"> & { item?: string }) {
  const heights = useRowHeights();
  const two: RowVariant = { lines: 2, height: heights.two };
  return (
    <TileList>
      {rows.map((row) => (
        <CatchUpRowView
          key={row.id}
          row={row}
          variant={two}
          actions={actions}
          highlight={row.id === item}
          onOpen={onOpen}
        />
      ))}
      <StaleLine stale={stale} />
    </TileList>
  );
}
