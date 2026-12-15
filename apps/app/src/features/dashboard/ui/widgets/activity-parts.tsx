// HW-35 — W35 Activity's drawing (studio-group3.js `activityW`, `expanded3`), on
// the kit: the rows under their day labels, "N more", the states. Pure view:
// the rows come from `shapeActivity` (features/dashboard/activity.ts) and
// every action from the caller, so the stories draw it with fixture rows.
//
//   2×2, 4×4   rows under their day ("Today", "Yesterday", "Earlier"), newest
//              first; a day label only for days shown. Narrower than 560 px
//              inside, two lines a row (the sentence, then the time and where)
//              while that still shows three items, else one line with the time
//              on the right; from 560 px, one line with where it happened
//              beside the time. "N more" opens the bell.
//
// A row: the unread dot (kept as space when read), the sentence with who did
// it set apart, and the time. Unread lines stay strong; read ones go muted.

import type { ReactNode } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { cn } from "@/lib/utils";

import { ACTIVITY_WIDE, type ActivityRow, fitActivity } from "../../activity";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { Keep, MoreLine, Tile, TileList, TileRow } from "../../kit/tile";
import { useRowClick } from "../../kit/tile-actions";
import { useRowHeights, useTileLayout } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";

export const ACTIVITY_NAME = "Activity";
/** The empty state, quiet, no full stop. */
export const ACTIVITY_EMPTY = "Nothing has happened yet";
/** A first failed read. */
export const ACTIVITY_ERROR = "Couldn't load Activity";

/** A scoped page's tile names its scope: "Northwind activity". */
export function activityName(scopeLabel?: string | null): string {
  const label = scopeLabel?.trim();
  return label ? `${label} activity` : ACTIVITY_NAME;
}

/** Room under the rows for the stale line, px. */
const STALE_H = 20;

/** The studio's `feedNone`: three lines with their dots, one more to come. */
export const FEED_NONE_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M28 18h44M28 32h36M28 46h40" />
      <circle cx="18" cy="18" r="2.5" />
      <circle cx="18" cy="32" r="2.5" />
      <circle cx="18" cy="46" r="2.5" />
    </g>
    <path
      className={ILL_DETAIL}
      d="M28 60h18"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeDasharray="3 3"
    />
  </>
);

/** Nothing yet: the feed drawing, quiet words, no full stop. */
export function ActivityEmpty() {
  return <WidgetState kind="empty" title={ACTIVITY_EMPTY} illustration={FEED_NONE_DRAWING} />;
}

/** A day's small-caps label, 28 px (the studio's `glab`). */
function DayLabel({ day }: { day: string }) {
  return (
    <Eyebrow as="p" tone="muted" className="flex h-7 shrink-0 items-center">
      <Keep>{day}</Keep>
    </Eyebrow>
  );
}

/** The unread dot; read rows keep its space so the sentences line up. */
function Dot({ unread }: { unread: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-1.5 shrink-0 rounded-full", unread ? "bg-foreground" : "bg-transparent")}
    />
  );
}

/**
 * "<who> commented on …": who set apart; unread stays strong, read goes muted.
 * Two boxes, so a name too long for the row ends in "…" inside it rather than
 * running past the edge; the rest takes what's left.
 */
function Sentence({ row }: { row: ActivityRow }) {
  return (
    <span
      className={cn(
        "flex min-w-0 flex-1 gap-1 text-base leading-5",
        row.unread ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "min-w-0 truncate text-foreground",
          row.unread ? "font-medium" : "font-normal",
        )}
      >
        {row.who}
      </span>
      <span className="min-w-0 flex-1 truncate">{row.line}</span>
    </span>
  );
}

interface RowProps {
  row: ActivityRow;
  lines: 1 | 2;
  height: number;
  /** From 560 px inside: where it happened, beside the time. */
  wide: boolean;
  /** Draw the hover (a story, the frame's hover picture). */
  hover?: boolean;
  /** The expanded view's highlighted row (H26 a). */
  highlight?: boolean;
  onOpen: (row: ActivityRow) => void;
}

/** One thing that happened: the dot, the sentence, the time (and where, given room). */
export function ActivityRowView({ row, lines, height, wide, hover, highlight, onOpen }: RowProps) {
  const rowClick = useRowClick();
  const label = [`${row.who} ${row.line}`, row.where, row.ago].filter(Boolean).join(", ");
  return (
    <TileRow
      height={height}
      onClick={rowClick(row.id, () => onOpen(row))}
      label={label}
      className={cn("gap-3.5", highlight ? "bg-state-active" : hover && "bg-state-hover")}
    >
      {lines === 1 ? (
        <>
          <Dot unread={row.unread} />
          <span className="flex min-w-0 flex-1">
            <Sentence row={row} />
          </span>
          {wide && row.where ? (
            <span className="max-w-1/4 shrink-0 truncate text-xs text-muted-foreground">
              {row.where}
            </span>
          ) : null}
          <span className="min-w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
            <Keep>{row.ago}</Keep>
          </span>
        </>
      ) : (
        <>
          <span className="flex h-10 shrink-0 flex-col">
            <span className="flex h-5 items-center">
              <Dot unread={row.unread} />
            </span>
          </span>
          <span className="grid min-w-0 flex-1">
            <span className="flex min-w-0">
              <Sentence row={row} />
            </span>
            <span className="flex h-5 min-w-0 items-center gap-1 text-xs text-muted-foreground">
              <Keep className="tabular-nums">{row.ago}</Keep>
              {row.where ? (
                <span className="ml-1 min-w-0 truncate text-subtle-foreground">{row.where}</span>
              ) : null}
            </span>
          </span>
        </>
      )}
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** Rows with a label where each day starts. */
function DayRows({
  rows,
  render,
}: {
  rows: readonly ActivityRow[];
  render: (row: ActivityRow, i: number) => ReactNode;
}) {
  return (
    <>
      {rows.map((row, i) => (
        <div key={row.id} className="contents">
          {i === 0 || rows[i - 1]!.day !== row.day ? <DayLabel day={row.day} /> : null}
          {render(row, i)}
        </div>
      ))}
    </>
  );
}

export interface ActivityViewProps {
  rows: readonly ActivityRow[];
  /** The tile's name ("Activity", "Northwind activity"). */
  name?: string;
  /** "Updated 10:31" when the last read failed. */
  stale?: ReactNode;
  /** Stories only: draw this row's hover (the studio's hover frame). */
  hoverRow?: number;
  /** Open what a row is about (⌘-click, or a click in the expanded view). */
  onOpen: (row: ActivityRow) => void;
  /** "N more": the bell, where every notice is. Absent: the kit's default (expand). */
  onMore?: () => void;
}

/** Activity's tile body at its size. */
export function ActivityView({
  rows,
  name = ACTIVITY_NAME,
  stale,
  hoverRow,
  onOpen,
  onMore,
}: ActivityViewProps) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  if (rows.length === 0) {
    return (
      <Tile name={name}>
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <ActivityEmpty />
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  const box = {
    width: layout.inner.width,
    height: layout.inner.height - (stale ? STALE_H : 0),
  };
  const fit = fitActivity(
    rows.map((r) => r.day),
    box,
    heights,
  );
  const wide = fit.lines === 1 && box.width >= ACTIVITY_WIDE;
  return (
    <Tile name={name}>
      <TileList>
        <DayRows
          rows={rows.slice(0, fit.shown)}
          render={(row, i) => (
            <ActivityRowView
              row={row}
              lines={fit.lines}
              height={fit.rowHeight}
              wide={wide}
              hover={hoverRow === i}
              onOpen={onOpen}
            />
          )}
        />
        <StaleLine stale={stale} />
        <MoreLine count={fit.more} name={layout.title ? undefined : name} onClick={onMore} />
      </TileList>
    </Tile>
  );
}

/**
 * The expanded view (studio `expanded3`): every row as one line, wide, under
 * its day, newest first, the clicked one highlighted (H26 a).
 */
export function ActivityExpandedView({
  rows,
  stale,
  onOpen,
  item,
}: Pick<ActivityViewProps, "rows" | "stale" | "onOpen"> & { item?: string }) {
  const heights = useRowHeights();
  if (rows.length === 0) return <ActivityEmpty />;
  return (
    <TileList>
      <DayRows
        rows={rows}
        render={(row) => (
          <ActivityRowView
            row={row}
            lines={1}
            height={heights.one}
            wide
            highlight={row.id === item}
            onOpen={onOpen}
          />
        )}
      />
      <StaleLine stale={stale} />
    </TileList>
  );
}
