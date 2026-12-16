// HW-13 — Up next (W02, specs/home-widgets.md AC1–AC5): what's next today.
// Picked by `features/calendar/up-next.ts` (`upNextThing`) from Today's day
// line and the Focus line-up. Frames: the studio's `upNextW` (studio-group1.js).
//
//   1×1   the countdown ("In 50 min", "Now, 18 min left"), the start time as
//         a big number on the display steps, the title as far as it fits, and
//         Join from 15 minutes before. No meeting left: "Next task", its title
//         and Start.
//   2×1   the countdown and the time on the left; the title, its times and
//         place, and Join on the right; from 860 px inside, "Later" beside
//         them. No meeting left: "No more meetings. Next task" with Start.
//   Nothing left: "Nothing else today".
//
// Join and Start are the tile's one-step controls (Space presses them, HW-4):
// they act and never expand. ⇧⌘J stays Today's. "Now" re-asks the clock every
// minute without re-shaping the day, and nothing animates.

import { Play, Video } from "lucide-react";
import { type ReactNode, useCallback, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { IconButton } from "@/components/ui/icon-button";
import type { DayItem } from "@/features/calendar/today";
import { upNextLabel, type UpNextThing, upNextThing } from "@/features/calendar/up-next";
import { focusOn, useFocusTaskState } from "@/features/focus/timer";
import { type FocusRow, focusRows } from "@/features/tasks/home";
import { useFocusPrefs } from "@/lib/focus-prefs";
import { formatShortTime } from "@/lib/time-format";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { WidgetSize } from "../../engine/types";
import {
  BigNumber,
  Keep,
  ONE_STEP,
  type RowVariant,
  snapDisplay,
  SourceGate,
  Tile,
  TileList,
  useRowHeights,
  useTileLayout,
  WidgetState,
} from "../../kit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity } from "../../widget-nav";
import { ProjectDot, When } from "./focus-parts";
import { DayRow, joinMeeting, useTodayLine } from "./today-widget";

const NAME = "Up next";

/** The studio's `nothingNext`: a clock, done, on a line. */
const NOTHING_NEXT = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="42" cy="38" r="24" />
      <path d="M42 24v14l9 6" />
      <path d="M14 64h56" />
    </g>
    <path
      className={ILL_DETAIL}
      d="m62 18 4 4 8-8"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </>
);

export const UP_NEXT_EMPTY_TITLE = "Nothing else today";

// ── Fit (px, from the classes below) ────────────────────────────────────────
/** The countdown's line (`h-3.5`). */
const CAP_H = 14;
/** A 1×1 meeting title's line (`leading-4.75`, the studio's 19 px). */
const SMALL_LINE = 19;
/** A task title's line at 1×1 (`leading-5`). */
const TASK_LINE = 20;
/** A 2×1 title's line (`leading-5.25`, the studio's 21 px). */
const WIDE_LINE = 21;
/** A control and the gap above it. */
const CONTROL_H = 30;
/** The stale line. */
const STALE_H = 20;
/** The 2×1's gap between its columns (the studio's 28 px, `gap-7`). */
const COLUMN_GAP = 28;
/** The 2×1 shows the meeting's place from this wide inside (the studio's 300). */
const WHERE_MIN = 300;
/** "Later" takes this share of a wide 2×1. */
const LATER_SHARE = 0.34;

/**
 * About how wide an eyebrow (11 px, upper case, tracked) draws `text`: a
 * little over, so a label picked by it is never cut. The fit check measures
 * the real one in every window.
 */
export function eyebrowWidth(text: string): number {
  let w = 0;
  for (const ch of text)
    w += ch === " " || ch === "," || ch === "." ? 4 : /\d/.test(ch) ? 7.5 : 8.5;
  return w;
}

/** The live dot and its gap (`size-1.5`, `mr-1.5`). */
const DOT_W = 12;

/**
 * The countdown's words: the full ones while they fit, else the short ones
 * ("18 min left"), else, on now in the narrowest tile, "Now".
 */
function countdownLabel(item: DayItem, nowMs: number, room: number, live: boolean): string {
  const fits = (text: string) => eyebrowWidth(text) + (live ? DOT_W : 0) <= room;
  const full = upNextLabel(item, nowMs);
  if (fits(full)) return full;
  const short = upNextLabel(item, nowMs, { short: true });
  return !live || fits(short) ? short : "Now";
}

/** How many lines of a title fit in `room` px, from 0 to `max`. */
function linesIn(room: number, line: number, max: number): number {
  return Math.max(0, Math.min(max, Math.floor(room / line)));
}

const CLAMP = ["line-clamp-1", "line-clamp-2", "line-clamp-3"] as const;

/** "11:30 to 12:00": the big time keeps the countdown's context, so no AM / PM. */
function shortRange(item: DayItem): string {
  const start = formatShortTime(item.startMs);
  return item.endMs === null ? start : `${start} to ${formatShortTime(item.endMs)}`;
}

// ── Pieces ──────────────────────────────────────────────────────────────────

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** The countdown; on now it's in the foreground with the ring's dot (never colour alone). */
function Countdown({ label, live }: { label: string; live: boolean }) {
  return (
    <span className="flex h-3.5 shrink-0 items-center">
      {live ? (
        <span aria-hidden="true" className="mr-1.5 size-1.5 shrink-0 rounded-full bg-ring" />
      ) : null}
      <Eyebrow className={cn("leading-3.5", live && "text-foreground")}>
        <Keep>{label}</Keep>
      </Eyebrow>
    </span>
  );
}

/** The start time on the display steps (the app font, light and tight). */
function BigTime({
  item,
  maxWidth,
  maxHeight,
}: {
  item: DayItem;
  maxWidth: number;
  maxHeight: number;
}) {
  return (
    <span className="block shrink-0 text-foreground">
      <BigNumber
        value={formatShortTime(item.startMs)}
        maxWidth={maxWidth}
        maxHeight={maxHeight}
        className="font-light tracking-tight"
      />
    </span>
  );
}

type Actions = {
  /** Open the meeting's link. */
  onJoin: (item: DayItem) => void;
  /** Start the shared Focus run on the task. */
  onStart: (row: FocusRow) => void;
};

function JoinIcon({ item, onJoin }: { item: DayItem; onJoin: Actions["onJoin"] }) {
  return (
    <IconButton
      {...ONE_STEP}
      icon={Video}
      label={`Join ${item.title}`}
      tooltip={null}
      variant="default"
      className="rounded-full"
      onClick={() => onJoin(item)}
    />
  );
}

function JoinButton({ item, onJoin }: { item: DayItem; onJoin: Actions["onJoin"] }) {
  return (
    <Button
      {...ONE_STEP}
      type="button"
      variant="secondary"
      size="sm"
      aria-label={`Join ${item.title}`}
      onClick={() => onJoin(item)}
    >
      <Video />
      <Keep>Join</Keep>
    </Button>
  );
}

function StartIcon({ row, onStart }: { row: FocusRow; onStart: Actions["onStart"] }) {
  return (
    <IconButton
      {...ONE_STEP}
      icon={Play}
      label={`Start ${row.task.title}`}
      tooltip={null}
      variant="secondary"
      className="rounded-full"
      onClick={() => onStart(row)}
    />
  );
}

export function StartButton({ row, onStart }: { row: FocusRow; onStart: Actions["onStart"] }) {
  return (
    <Button
      {...ONE_STEP}
      type="button"
      size="sm"
      aria-label={`Start ${row.task.title}`}
      onClick={() => onStart(row)}
    >
      <Play />
      <Keep>Start</Keep>
    </Button>
  );
}

/** The task's date, or its project when it has none. */
export function TaskMeta({ row }: { row: FocusRow }) {
  return (
    <span className="flex h-5 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <ProjectDot color={row.projectColor} />
      {row.when ? <When row={row} /> : <span className="truncate">{row.project}</span>}
    </span>
  );
}

// ── Views ───────────────────────────────────────────────────────────────────

type MeetingThing = Extract<UpNextThing, { kind: "meeting" }>;

type ViewProps = Actions & {
  nowMs: number;
  canWrite: boolean;
  stale?: ReactNode;
};

/** 1×1: the countdown, the time large, the title as far as it fits, Join. */
function SmallMeeting({ thing, nowMs, stale, onJoin }: ViewProps & { thing: MeetingThing }) {
  const { inner } = useTileLayout();
  const big = snapDisplay(inner.height * 0.36);
  const control = thing.joinable ? CONTROL_H : 0;
  const staleH = stale ? STALE_H : 0;
  // The countdown, 2 px, the time, 6 px, then the title's lines.
  const lines = linesIn(inner.height - CAP_H - 2 - big - 6 - control - staleH, SMALL_LINE, 2);
  return (
    <Tile name={NAME}>
      <div className="flex min-h-0 flex-1 flex-col">
        <Countdown
          label={countdownLabel(thing.item, nowMs, inner.width, thing.live)}
          live={thing.live}
        />
        <span className="mt-0.5">
          <BigTime item={thing.item} maxWidth={inner.width} maxHeight={inner.height * 0.36} />
        </span>
        {lines > 0 ? (
          <p className={cn("mt-1.5 text-base leading-4.75 text-foreground", CLAMP[lines - 1])}>
            {thing.item.title}
          </p>
        ) : null}
        {thing.joinable ? (
          <div className="mt-auto flex pt-1">
            <JoinIcon item={thing.item} onJoin={onJoin} />
          </div>
        ) : null}
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** 2×1 from 860 px inside: what's on later today, one line each. */
function Later({ items, nowMs, width }: { items: DayItem[]; nowMs: number; width: number }) {
  const { inner } = useTileLayout();
  const rows = useRowHeights();
  const variant: RowVariant = { lines: 1, height: rows.one };
  const shown = items.slice(0, Math.max(0, Math.floor((inner.height - CAP_H - 4) / rows.one)));
  if (shown.length === 0) return null;
  return (
    <div
      data-testid="up-next-later"
      className="flex min-h-0 shrink-0 flex-col justify-center border-l border-hairline pl-6"
      // The column's width is geometry from the tile's layout.
      style={{ width }}
    >
      <Eyebrow className="mb-1 leading-3.5">Later</Eyebrow>
      <TileList className="flex-none">
        {shown.map((item) => (
          <DayRow
            key={item.key}
            item={item}
            variant={variant}
            nowMs={nowMs}
            onOpen={(i) => openEntity(i.entityType, i.entityId)}
            shortcut={false}
          />
        ))}
      </TileList>
    </div>
  );
}

/** 2×1: the countdown and time on the left, the meeting and Join beside them. */
function WideMeeting({ thing, nowMs, stale, onJoin }: ViewProps & { thing: MeetingThing }) {
  const layout = useTileLayout();
  const { inner } = layout;
  const later = layout.split && thing.later.length > 0;
  const laterWidth = later ? Math.round(inner.width * LATER_SHARE) : 0;
  const left = inner.width * 0.5;
  const control = thing.joinable ? 36 : 0;
  const staleH = stale ? STALE_H : 0;
  // The title's lines, 2 px, the times line, Join.
  const lines = linesIn(inner.height - 22 - control - staleH, WIDE_LINE, 2);
  const label = countdownLabel(thing.item, nowMs, left, thing.live);
  return (
    <Tile name={NAME} bodyClassName="flex-row items-stretch gap-7">
      <div className="flex min-h-0 shrink-0 flex-col justify-center">
        <Countdown label={label} live={thing.live} />
        <span className="mt-1">
          <BigTime
            item={thing.item}
            maxWidth={left}
            maxHeight={Math.min(inner.height * 0.62, inner.height - CAP_H - 4)}
          />
        </span>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-center">
        {lines > 0 ? (
          <p className={cn("text-md leading-5.25 text-foreground", CLAMP[lines - 1])}>
            {thing.item.title}
          </p>
        ) : null}
        <p className="mt-0.5 flex h-5 min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          <Keep>{shortRange(thing.item)}</Keep>
          {inner.width - laterWidth >= WHERE_MIN && thing.item.where ? (
            <span className="truncate text-subtle-foreground">{thing.item.where}</span>
          ) : null}
        </p>
        {thing.joinable ? (
          <div className="mt-2.5 flex">
            <JoinButton item={thing.item} onJoin={onJoin} />
          </div>
        ) : null}
        <StaleLine stale={stale} />
      </div>
      {later ? <Later items={thing.later} nowMs={nowMs} width={laterWidth - COLUMN_GAP} /> : null}
    </Tile>
  );
}

/** 1×1, no meeting left: "Next task", its title, Start. */
function SmallTask({ row, canWrite, stale, onStart }: ViewProps & { row: FocusRow }) {
  const { inner } = useTileLayout();
  const control = canWrite ? CONTROL_H : 0;
  const staleH = stale ? STALE_H : 0;
  const lines = linesIn(inner.height - CAP_H - 4 - control - staleH, TASK_LINE, 3);
  return (
    <Tile name={NAME}>
      <div className="flex min-h-0 flex-1 flex-col">
        <Countdown label="Next task" live={false} />
        {lines > 0 ? (
          <p className={cn("mt-1 text-md leading-5 text-foreground", CLAMP[lines - 1])}>
            {row.task.title}
          </p>
        ) : null}
        {canWrite ? (
          <div className="mt-auto flex pt-1">
            <StartIcon row={row} onStart={onStart} />
          </div>
        ) : null}
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** 2×1, no meeting left: "No more meetings. Next task", its title, Start and its date. */
function WideTask({ row, canWrite, stale, onStart }: ViewProps & { row: FocusRow }) {
  const { inner } = useTileLayout();
  const control = 36;
  const staleH = stale ? STALE_H : 0;
  const lines = linesIn(inner.height - CAP_H - 4 - control - staleH, WIDE_LINE, 2);
  const full = "No more meetings. Next task";
  return (
    <Tile name={NAME}>
      <div className="flex min-h-0 flex-1 flex-col justify-center">
        <Countdown label={eyebrowWidth(full) <= inner.width ? full : "Next task"} live={false} />
        {lines > 0 ? (
          <p className={cn("mt-1 text-md leading-5.25 text-foreground", CLAMP[lines - 1])}>
            {row.task.title}
          </p>
        ) : null}
        <div className="mt-2.5 flex h-6.5 min-w-0 items-center gap-2.5">
          {canWrite ? <StartButton row={row} onStart={onStart} /> : null}
          <TaskMeta row={row} />
        </div>
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** Nothing left today: the clock drawing, quiet words, no full stop. */
export function UpNextEmpty() {
  return <WidgetState kind="empty" title={UP_NEXT_EMPTY_TITLE} illustration={NOTHING_NEXT} />;
}

export type UpNextBodyProps = {
  size: WidgetSize;
  /** What's next (`upNextThing`). */
  thing: UpNextThing;
  nowMs: number;
  /** false on a "view" member: no Start (Join stays: it writes nothing). */
  canWrite: boolean;
  /** "Updated 10:31" when a source's last read failed. */
  stale?: ReactNode;
  onJoin?: () => void;
  onStart?: () => void;
};

const joinItem = (item: DayItem) => {
  if (item.joinUrl) joinMeeting(item.joinUrl);
};

/** Up next's tile, drawn from what's next: pure, for stories and tests. */
export function UpNextBody({
  size,
  thing,
  nowMs,
  canWrite,
  stale,
  onJoin,
  onStart,
}: UpNextBodyProps) {
  const props: ViewProps = {
    nowMs,
    canWrite,
    stale,
    onJoin: onJoin ? () => onJoin() : joinItem,
    onStart: onStart ? () => onStart() : () => {},
  };
  if (thing.kind === "meeting") {
    return size === "1x1" ? (
      <SmallMeeting {...props} thing={thing} />
    ) : (
      <WideMeeting {...props} thing={thing} />
    );
  }
  if (thing.kind === "task") {
    return size === "1x1" ? (
      <SmallTask {...props} row={thing.row} />
    ) : (
      <WideTask {...props} row={thing.row} />
    );
  }
  return (
    <Tile name={NAME}>
      <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
        <div className="min-h-0 flex-1">
          <UpNextEmpty />
        </div>
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

// ── Data ────────────────────────────────────────────────────────────────────

type Signals = { loading: boolean; error: boolean; updatedAt?: number | null };

/**
 * When the value shown last came, for sources read as one: a source still on
 * its first read, or one that failed with no good value of its own, has none
 * (null: loading, or the error state); else the oldest stamp among the failed
 * ones ("Updated 10:31"), or the oldest of all.
 */
export function combinedUpdatedAt(parts: readonly Signals[]): number | null {
  if (parts.some((p) => p.loading && (p.updatedAt ?? null) === null)) return null;
  const failed = parts.filter((p) => p.error);
  const pool = failed.length > 0 ? failed : parts;
  if (failed.some((p) => (p.updatedAt ?? null) === null)) return null;
  const stamps = pool.map((p) => p.updatedAt).filter((t): t is number => typeof t === "number");
  return stamps.length > 0 ? Math.min(...stamps) : null;
}

/**
 * What's next for the signed-in person: Today's line (`useTodayLine`) and the
 * Focus line-up (`focusRows`), with Start on the shared Focus run.
 */
export function useUpNext(canWrite: boolean) {
  const { line, nowMs, source: calendar } = useTodayLine();
  const tasks = useDashboardSource("tasks");
  const queue = useDashboardSource("taskQueue");
  const workspaceId = useDashboardSource("workspaceId");
  const { userId } = useAuth();
  const focus = useFocusTaskState();
  const { prefs } = useFocusPrefs();
  const sessionTaskId = focus.active && focus.workspaceId === workspaceId ? focus.taskId : null;
  const rows = useMemo(
    () =>
      focusRows({
        tasks: tasks.data.tasks,
        buckets: tasks.data.buckets,
        queue: queue.data,
        userId,
        sessionTaskId,
        now: new Date(),
      }),
    [tasks.data.tasks, tasks.data.buckets, queue.data, userId, sessionTaskId],
  );
  const thing = useMemo(
    () => upNextThing({ items: line.items, tasks: rows, nowMs }),
    [line.items, rows, nowMs],
  );
  const start = useCallback(
    (row: FocusRow) => {
      if (!canWrite) return;
      focusOn(
        { id: row.task.id, title: row.task.title, bucketName: row.project, workspaceId },
        { timer: prefs.timer },
      );
    },
    [canWrite, prefs.timer, workspaceId],
  );
  const reloadCalendar = calendar.reload;
  const reloadTasks = tasks.reload;
  const source = useMemo(
    () => ({
      loading: calendar.loading || tasks.loading || queue.loading,
      error: calendar.error || tasks.error || queue.error,
      updatedAt: combinedUpdatedAt([calendar, tasks, queue]),
      reload: async () => {
        await Promise.all([reloadCalendar(), reloadTasks()]);
      },
    }),
    [calendar, tasks, queue, reloadCalendar, reloadTasks],
  );
  return { thing, line, nowMs, source, start };
}

/** The Home tile: what's next through its sources' states. */
export function UpNextWidget({ size, canWrite }: WidgetComponentProps) {
  const { thing, nowMs, source, start } = useUpNext(canWrite);
  return (
    <SourceGate
      source={source}
      tile={{ name: NAME }}
      isEmpty={false}
      empty={{ title: UP_NEXT_EMPTY_TITLE }}
      errorTitle="Couldn't load what's next"
      now={new Date(nowMs)}
    >
      {(stale) => (
        <UpNextBody
          size={size}
          thing={thing}
          nowMs={nowMs}
          canWrite={canWrite}
          stale={stale}
          onStart={thing.kind === "task" ? () => start(thing.row) : undefined}
        />
      )}
    </SourceGate>
  );
}
