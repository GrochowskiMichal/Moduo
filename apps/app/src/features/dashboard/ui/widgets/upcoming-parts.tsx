// HW-50 — W48 Upcoming's drawing (studio-group5.js `upcomingW`, `expanded5`),
// on the kit. Pure view: the days come from `upcomingDays`
// (features/tasks/home-upcoming.ts) and every action from the caller, so the
// stories draw it with fixture days.
//
//   List      the days under their labels (Earlier, Today, Tomorrow, Wed 16
//             Dec, Later): two lines a task when every task fits that way, else
//             one line with "N more" (`fitGroups`); two lines only under 300 px
//             inside. One-line rows drop the project under 460 px.
//   Columns   from 860 px inside (H80 a): a column per day, Earlier and Today
//             sharing the first, as many as fit at 264 px each; the days that
//             don't get one stack in the last. Each column fits on its own.
//
// Rows are Home's task row (Focus, View): the ring checks a task off in one
// step and it stays struck through until you leave (H27 a); hover has Start
// and, for a task on a work session, Unschedule. Earlier's "when" is in the
// warning colour on one-line rows. On a project's page one-line rows drop the
// project (the title row says it); two-line rows keep it, as drawn.

import type { ReactNode } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import type { FocusRow } from "@/features/tasks/home";
import type { UpcomingDay } from "@/features/tasks/home-upcoming";
import { placedOnSession } from "@/features/tasks/upcoming";

import {
  fitGroups,
  type GroupFit,
  Keep,
  MoreLine,
  type RowVariant,
  SPLIT_MIN,
  Tile,
  TileList,
  useRowHeights,
  useTileLayout,
} from "../../kit";
import { type FocusActions, FocusTaskRow, type HoverLabels, ProjectDot } from "./focus-parts";

export const UPCOMING_NAME = "Upcoming";
/** The empty state: quiet, no full stop. */
export const UPCOMING_EMPTY = "Nothing due in the next days";
export const UPCOMING_ERROR = "Couldn't load your tasks";

/** Under this inner width a list keeps two-line rows (the studio's `g5fit`). */
const NARROW_ROWS = 300;
/** One-line rows show the project from this wide (the studio's 460). */
const PROJECT_MIN = 460;
/** A day column's least width, with its gap (the studio's 264 = 240 + 24). */
const COLUMN_STEP = 264;
/** The gap between day columns (`gap-6`). */
const COLUMN_GAP = 24;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;

/** What the title row says on a scoped page, and whether one-line rows drop their project. */
export interface UpcomingScope {
  label: string;
  /** The project's hue (a project's page), else null. */
  color: string | null;
  /** The page is about one project: one-line rows leave it out. */
  project: boolean;
}

export interface UpcomingViewProps {
  days: readonly UpcomingDay[];
  actions: FocusActions;
  /** false on a "view" member: no check, Start or Unschedule; rows still open. */
  canWrite: boolean;
  /** The "Updated 10:31" line when the source is stale. */
  stale?: ReactNode;
  scope?: UpcomingScope | null;
  /** Stories only: draw this task's hover actions (the studio's hover frame). */
  hoverId?: string;
}

const START_UNSCHEDULE: HoverLabels = { focus: "Start", remove: "Unschedule" };
const START_ONLY: HoverLabels = { focus: "Start", remove: null };

/** Hover's controls: Start, and Unschedule for a task on a work session (due dates stay). */
export function upcomingHover(row: FocusRow): HoverLabels {
  return placedOnSession(row.task) ? START_UNSCHEDULE : START_ONLY;
}

export function UpcomingScopeLabel({ scope }: { scope: UpcomingScope }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap text-subtle-foreground">
      {scope.project ? <ProjectDot color={scope.color} /> : null}
      <span className="truncate">{scope.label}</span>
    </span>
  );
}

/** A day's small-caps label, 28 px (the studio's `glab`, `GROUP_LABEL_H`). */
function DayLabel({ label }: { label: string }) {
  return (
    <Eyebrow as="p" tone="muted" className="flex h-7 shrink-0 items-center">
      <Keep>{label}</Keep>
    </Eyebrow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

interface DaysProps {
  days: readonly UpcomingDay[];
  fit: GroupFit;
  /** The room's width, for the one-line rows' project. */
  width: number;
  props: UpcomingViewProps;
  /** Each task's place in the whole list, for a check-off. */
  indexOf: ReadonlyMap<string, number>;
  highlight?: string;
}

/** The fitted days: a label, then the rows that fit, each day as far as it got. */
function Days({ days, fit, width, props, indexOf, highlight }: DaysProps) {
  const { actions, canWrite, scope, hoverId } = props;
  return (
    <>
      {days.map((day, i) => {
        const n = fit.shown[i] ?? 0;
        if (n === 0) return null;
        return (
          <div key={day.key} className="flex shrink-0 flex-col">
            <DayLabel label={day.label} />
            {day.rows.slice(0, n).map((row) => (
              <FocusTaskRow
                key={row.task.id}
                row={row}
                index={indexOf.get(row.task.id) ?? 0}
                variant={fit.variant}
                showProject={width >= PROJECT_MIN}
                hideProject={scope?.project ?? false}
                lateTone={day.late}
                whenSlot
                canWrite={canWrite}
                actions={actions}
                hover={hoverId === row.task.id}
                hoverLabels={upcomingHover(row)}
                highlight={highlight === row.task.id}
              />
            ))}
          </div>
        );
      })}
    </>
  );
}

function indexMap(days: readonly UpcomingDay[]): Map<string, number> {
  return new Map(days.flatMap((d) => d.rows).map((r, i) => [r.task.id, i]));
}

/** Two lines a task when all fit, else one with "N more"; two only under 300 px. */
function useDayFit(days: readonly UpcomingDay[], width: number, height: number): GroupFit {
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const sizes = days.map((d) => d.rows.length);
  const fit = fitGroups(sizes, height, width < NARROW_ROWS ? [two] : [two, one]);
  // Not even one two-line row fits a narrow, short room: one-line rows instead.
  return fit.shown.some((n) => n > 0) ? fit : fitGroups(sizes, height, [one]);
}

/** One column of days (the whole list, or one of the wide tile's columns). */
function DayColumn({
  days,
  width,
  height,
  props,
  indexOf,
  moreName,
  className,
}: {
  days: readonly UpcomingDay[];
  width: number;
  height: number;
  props: UpcomingViewProps;
  indexOf: ReadonlyMap<string, number>;
  moreName?: string;
  className?: string;
}) {
  const fit = useDayFit(days, width, height);
  return (
    <TileList className={className}>
      <Days days={days} fit={fit} width={width} props={props} indexOf={indexOf} />
      <MoreLine count={fit.more} name={moreName} />
    </TileList>
  );
}

/** The wide tile's columns: Earlier and Today first, a day each, the rest in the last. */
export function dayColumns(days: readonly UpcomingDay[], width: number): UpcomingDay[][] {
  const order: UpcomingDay[][] = [];
  for (const day of days) {
    const first = order[0];
    if (day.key === "today" && first?.[0]?.key === "earlier" && order.length === 1) first.push(day);
    else order.push([day]);
  }
  const count = Math.min(order.length, Math.max(2, Math.floor((width + COLUMN_GAP) / COLUMN_STEP)));
  if (count <= 1) return order;
  return [...order.slice(0, count - 1), order.slice(count - 1).flat()];
}

/** Upcoming's tile body: the days as a list, or as columns from 860 px inside. */
export function UpcomingView(props: UpcomingViewProps) {
  const { days, stale, scope } = props;
  const layout = useTileLayout();
  const width = layout.inner.width;
  const height = layout.inner.height - (stale ? STALE_H : 0);
  const indexOf = indexMap(days);
  const moreName = layout.title ? undefined : UPCOMING_NAME;
  const right = scope ? <UpcomingScopeLabel scope={scope} /> : undefined;
  if (width >= SPLIT_MIN) {
    const cols = dayColumns(days, width);
    // Each column's width is geometry from the fit, not a design value.
    const colWidth = Math.floor((width - COLUMN_GAP * (cols.length - 1)) / cols.length);
    return (
      <Tile name={UPCOMING_NAME} right={right}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 gap-6">
            {cols.map((col) => (
              <div key={col[0]?.key} className="flex min-h-0 shrink-0" style={{ width: colWidth }}>
                <DayColumn
                  days={col}
                  width={colWidth}
                  height={height}
                  props={props}
                  indexOf={indexOf}
                  moreName={moreName}
                />
              </div>
            ))}
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  return (
    <Tile name={UPCOMING_NAME} right={right}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DayColumn
          days={days}
          width={width}
          height={height}
          props={props}
          indexOf={indexOf}
          moreName={moreName}
        />
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/**
 * The expanded view (studio `expanded5`): every day, every task as a
 * two-line row, the clicked one highlighted (H26 a).
 */
export function UpcomingExpandedView({
  days,
  item,
  ...rest
}: Omit<UpcomingViewProps, "hoverId"> & { item?: string }) {
  const heights = useRowHeights();
  const two: RowVariant = { lines: 2, height: heights.two };
  const fit: GroupFit = { variant: two, shown: days.map((d) => d.rows.length), more: 0 };
  return (
    <TileList>
      <Days
        days={days}
        fit={fit}
        width={Number.POSITIVE_INFINITY}
        props={{ days, ...rest }}
        indexOf={indexMap(days)}
        highlight={item}
      />
      <StaleLine stale={rest.stale} />
    </TileList>
  );
}
