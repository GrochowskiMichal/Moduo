// HW-14 — Deadlines (W05, specs/home-widgets.md AC1–AC5): the next due dates
// across projects, as days left. Shaped by `features/tasks/home.ts`
// (`deadlinesForHome`): open tasks with a due day in Upcoming's coverage, the
// late ones and the next month. Frames: the studio's `deadlinesW`
// (studio-group1.js).
//
//   1×1   the nearest as a big number, its word ("days", "days late") and
//         its title.
//   2×1   a list; a tile shorter than a 2×2 at 1024 (274 px) with 360 px
//         inside puts the nearest large on the left (36 % of the room) and
//         the rest beside it (the studio's rule).
//   2×2   a list, two lines per deadline while they fit, else one (two only
//         under 300 px inside); from 860 px inside, the kit's split.
//
// Late is factual, never a red wall (P2): the words say "2 days late", an
// alert icon sits beside them, and only that "when" and the big number take
// the warning text colour. Nothing animates; the days roll over at midnight
// (`useToday`). There's no one-step control: a click expands, a row opens its
// task in Tasks.

import { CircleAlert } from "lucide-react";
import { type ReactNode, useMemo } from "react";

import { normalizeLabelColor } from "@/components/tag-colors";
import { Eyebrow } from "@/components/ui/eyebrow";
import { type Deadline, deadlinesForHome, deadlineUnit, deadlineWhen } from "@/features/tasks/home";
import { teamIdsOf } from "@/features/tasks/teams";
import { useToday } from "@/features/tasks/use-today";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { WidgetSize } from "../../engine/types";
import {
  BigNumber,
  fitRows,
  Keep,
  MoreLine,
  type RowVariant,
  SourceGate,
  Tile,
  TileList,
  TileRow,
  useRowClick,
  useRowHeights,
  useTileBox,
  useTileLayout,
  WidgetState,
} from "../../kit";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity } from "../../widget-nav";

const NAME = "Deadlines";

/** The studio's short-tile split: shorter than a 2×2 at 1024 (2 × 137 px)… */
const SHORT_TILE = 274;
/** …with this much room inside. */
const SHORT_SPLIT_MIN = 360;
/** The short split's left column: this share of the room. */
const SHORT_LEFT_SHARE = 0.36;
/** The gap between the left column and the rows (the studio's 32 px, `gap-8`). */
const LEFT_GUTTER = 32;
/** Under this inner width, a list keeps two-line rows (the studio's `fitRows`; its split doesn't). */
const NARROW_ROWS = 300;
/** A tile this narrow says the shorter empty line. */
const NARROW_TILE = 200;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;

/** The studio's `noDeadlines`: a flag on its pole and a small circle. */
const NO_DEADLINES = (
  <>
    <g
      className="text-subtle-foreground"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M28 64V10" />
      <path d="M28 12c8-4 16 4 24 0s12-2 16 0v24c-4-2-8-4-16 0s-16-4-24 0" />
      <path d="M14 64h56" />
    </g>
    <circle
      className="text-muted-foreground"
      cx="74"
      cy="56"
      r="3"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
    />
  </>
);

const openTask = (d: Deadline) => openEntity("task", d.taskId);

/** The big number's face: the app font, light and tight (the studio's `.dg`). */
const DIGITS = "font-light tracking-tight";

/** The project's dot in its label hue (the studio's `pdot`); neutral without one. */
function ProjectDot({ color }: { color: string | null }) {
  if (!color) {
    return (
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-subtle-foreground" />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-label={normalizeLabelColor(color)}
      className="tag-dot size-1.5 shrink-0 rounded-full"
    />
  );
}

function LateIcon() {
  return <CircleAlert aria-hidden="true" className="size-3 shrink-0" />;
}

/** The days, late or left, as a big number in the warning colour when late. */
function Days({
  deadline,
  maxWidth,
  maxHeight,
}: {
  deadline: Deadline;
  maxWidth: number;
  maxHeight: number;
}) {
  const late = deadline.daysLeft < 0;
  return (
    <span className={cn("block shrink-0", late ? "text-warning-text" : "text-foreground")}>
      <BigNumber
        value={String(Math.abs(deadline.daysLeft))}
        maxWidth={maxWidth}
        maxHeight={maxHeight}
        className={DIGITS}
      />
    </span>
  );
}

/** The word under the big number: "days", "day late", "due today", with the alert when late. */
function Unit({ deadline, className }: { deadline: Deadline; className?: string }) {
  return (
    <span className={cn("flex h-4 shrink-0 items-center gap-1.5 text-muted-foreground", className)}>
      {deadline.daysLeft < 0 ? <LateIcon /> : null}
      <Eyebrow>
        <Keep>{deadlineUnit(deadline.daysLeft)}</Keep>
      </Eyebrow>
    </span>
  );
}

/** The project's dot and name, on a meta line. */
function Project({ name, color }: { name: string | null; color: string | null }) {
  if (!name) return null;
  return (
    <>
      <ProjectDot color={color} />
      <span className="truncate">{name}</span>
    </>
  );
}

type RowProps = {
  deadline: Deadline;
  variant: RowVariant;
  onOpen: (d: Deadline) => void;
  /** The row the tile was clicked on (H26 a). */
  highlight?: boolean;
  /** A "when" in this list is long ("23 days late"): every row's column is wider, so titles line up. */
  wideWhen?: boolean;
};

/** The frame's "when" column holds "2 days late"; a longer one widens the whole list's. */
const WHEN_LONG = "2 days late".length;

/** Whether a list needs the wider "when" column. */
export function needsWideWhen(deadlines: readonly Deadline[]): boolean {
  return deadlines.some((d) => deadlineWhen(d.daysLeft).length > WHEN_LONG);
}

/** One deadline: when (late in words, with the alert), the title and its project. */
export function DeadlineRow({ deadline, variant, onOpen, highlight, wideWhen }: RowProps) {
  const rowClick = useRowClick();
  const late = deadline.daysLeft < 0;
  const two = variant.lines !== 1;
  return (
    <TileRow
      height={variant.height}
      // The "when" is words too, for assistive tech (late is never colour alone).
      label={`${deadline.title}, ${deadlineWhen(deadline.daysLeft)}`}
      onClick={rowClick(deadline.taskId, () => onOpen(deadline))}
      className={cn(highlight && "bg-state-active")}
    >
      <span className={cn(wideWhen ? "w-24" : "w-20", "shrink-0", two && "h-10")}>
        <span
          data-late={late || undefined}
          className={cn(
            "flex h-5 items-center gap-1.25 text-xs tabular-nums",
            late ? "text-warning-text" : "text-muted-foreground",
          )}
        >
          {late ? <LateIcon /> : null}
          <Keep>{deadlineWhen(deadline.daysLeft)}</Keep>
        </span>
      </span>
      {two ? (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-md leading-5 text-foreground">{deadline.title}</span>
          <span className="flex h-5 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Project name={deadline.project} color={deadline.projectColor} />
          </span>
        </span>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate text-md text-foreground">{deadline.title}</span>
          {deadline.project ? (
            <span className="flex max-w-1/3 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Project name={deadline.project} color={deadline.projectColor} />
            </span>
          ) : null}
        </>
      )}
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

type ViewProps = {
  deadlines: Deadline[];
  stale?: ReactNode;
  onOpen: (d: Deadline) => void;
};

/** Rows from the top: the richest that fit every deadline, else whole rows and "N more". */
function Rows({
  deadlines,
  stale,
  onOpen,
  twoLinesOnly,
  height,
}: ViewProps & { twoLinesOnly: boolean; height: number }) {
  const layout = useTileLayout();
  const rows = useRowHeights();
  const one: RowVariant = { lines: 1, height: rows.one };
  const two: RowVariant = { lines: 2, height: rows.two };
  const room = height - (stale ? STALE_H : 0);
  const variants = twoLinesOnly ? [two] : [two, one];
  let fit = fitRows(deadlines.length, room, variants);
  // Not even one two-line row fits beside the more line: one-line rows instead.
  if (fit.shown === 0) fit = fitRows(deadlines.length, room, [one]);
  const shown = Math.max(1, fit.shown);
  const visible = deadlines.slice(0, shown);
  const wideWhen = needsWideWhen(visible);
  return (
    <TileList>
      {visible.map((d) => (
        <DeadlineRow
          key={d.taskId}
          deadline={d}
          variant={fit.variant}
          onOpen={onOpen}
          wideWhen={wideWhen}
        />
      ))}
      <StaleLine stale={stale} />
      <MoreLine count={fit.more} name={layout.title ? undefined : NAME} />
    </TileList>
  );
}

/** 1×1: the nearest as a big number, its word and its title. */
function SmallView({ deadlines, stale }: ViewProps) {
  const layout = useTileLayout();
  const first = deadlines[0];
  return (
    <Tile name={NAME}>
      <div className="flex min-h-0 flex-1 flex-col">
        <Days
          deadline={first}
          maxWidth={layout.inner.width}
          maxHeight={layout.inner.height * 0.42}
        />
        <Unit deadline={first} className="mt-1" />
        <p
          className={cn(
            "mt-auto text-md leading-5 text-foreground",
            stale ? "line-clamp-1" : "line-clamp-2",
          )}
        >
          {first.title}
        </p>
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** The nearest, large on the left; the rest beside it. */
function SplitView({ deadlines, stale, onOpen }: ViewProps) {
  const layout = useTileLayout();
  const { inner } = layout;
  const leftWidth = layout.split ? layout.leftWidth : Math.round(inner.width * SHORT_LEFT_SHARE);
  const rightWidth = inner.width - leftWidth - LEFT_GUTTER;
  const [first, ...rest] = deadlines;
  return (
    <Tile name={NAME} bodyClassName="flex-row gap-8">
      <div
        className="flex min-h-0 shrink-0 flex-col"
        // The column's width is geometry from the tile's layout.
        style={{ width: leftWidth }}
      >
        <Days deadline={first} maxWidth={leftWidth} maxHeight={inner.height * 0.5} />
        <Unit deadline={first} className="mt-1.5" />
        <p className="mt-auto line-clamp-2 text-md leading-5.25 text-foreground">{first.title}</p>
        {first.project ? (
          <p className="flex h-5 min-w-0 shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Project name={first.project} color={first.projectColor} />
          </p>
        ) : null}
      </div>
      <div
        className="flex min-h-0 shrink-0 flex-col"
        // The rows' width is geometry from the tile's layout.
        style={{ width: rightWidth }}
      >
        {rest.length > 0 ? (
          <Rows
            deadlines={rest}
            stale={stale}
            onOpen={onOpen}
            twoLinesOnly={false}
            height={inner.height}
          />
        ) : (
          <TileList>
            <StaleLine stale={stale} />
          </TileList>
        )}
      </div>
    </Tile>
  );
}

/** A list of deadlines. */
function ListView(props: ViewProps) {
  const layout = useTileLayout();
  return (
    <Tile name={NAME}>
      <Rows
        {...props}
        twoLinesOnly={layout.inner.width < NARROW_ROWS}
        height={layout.inner.height}
      />
    </Tile>
  );
}

/** Nothing due: the flag, quiet words, no full stop. */
export function DeadlinesEmpty({ title }: { title: string }) {
  return <WidgetState kind="empty" title={title} illustration={NO_DEADLINES} />;
}

/** The empty line: "None due" in a narrow tile, else the month it looks at. */
export function emptyTitle(width: number): string {
  return width < NARROW_TILE ? "None due" : "Nothing due in the next month";
}

export type DeadlinesBodyProps = {
  size: WidgetSize;
  /** The deadlines, nearest first (`deadlinesForHome`). */
  deadlines: Deadline[];
  /** "Updated 10:31" when the tasks' last read failed. */
  stale?: ReactNode;
  /** Open a deadline's task (⌘-click, or a click in the expanded view). */
  onOpen?: (d: Deadline) => void;
};

/** Deadlines' tile, drawn from shaped data: pure, for stories and tests. */
export function DeadlinesBody({ size, deadlines, stale, onOpen = openTask }: DeadlinesBodyProps) {
  const box = useTileBox();
  const layout = useTileLayout();
  if (deadlines.length === 0) {
    return (
      <Tile name={NAME}>
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <DeadlinesEmpty title={emptyTitle(box.width)} />
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  if (size === "1x1") return <SmallView deadlines={deadlines} stale={stale} onOpen={onOpen} />;
  const shortSplit = box.height < SHORT_TILE && layout.inner.width >= SHORT_SPLIT_MIN;
  if (layout.split || shortSplit) {
    return <SplitView deadlines={deadlines} stale={stale} onOpen={onOpen} />;
  }
  return <ListView deadlines={deadlines} stale={stale} onOpen={onOpen} />;
}

// ── Data ────────────────────────────────────────────────────────────────────

/** The signed-in person's deadlines, re-shaped when the tasks or the day change. */
export function useDeadlines() {
  const tasks = useDashboardSource("tasks");
  const { userId } = useAuth();
  const today = useToday();
  const { buckets, teamMembers } = tasks.data;
  const deadlines = useMemo(
    () =>
      deadlinesForHome({
        tasks: tasks.data.tasks,
        coverage: { me: userId, myTeams: teamIdsOf(teamMembers ?? [], userId) },
        today,
        projectNames: new Map(buckets.map((b) => [b.id, b.name])),
        projectColors: new Map(buckets.map((b) => [b.id, b.color ?? null])),
      }),
    [tasks.data.tasks, buckets, teamMembers, userId, today],
  );
  return { deadlines, source: tasks };
}

/** The Home tile: shaped data through the tasks source's states. */
export function DeadlinesWidget({ size }: WidgetComponentProps) {
  const { deadlines, source } = useDeadlines();
  return (
    <SourceGate
      source={source}
      tile={{ name: NAME }}
      isEmpty={false}
      empty={{ title: "Nothing due in the next month" }}
      errorTitle="Couldn't load your tasks"
    >
      {(stale) => <DeadlinesBody size={size} deadlines={deadlines} stale={stale} />}
    </SourceGate>
  );
}
