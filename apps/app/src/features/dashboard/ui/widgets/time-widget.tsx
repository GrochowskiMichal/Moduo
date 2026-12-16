// HW-43 — Time (W11, specs/home-widgets.md AC1–AC5): your tracked time over
// the last 7 days (H76 a), by project. Shaped by `features/tasks/home.ts`
// (`timeByProject`, `lastSevenDays`) from TV-D14's report rows, your own only
// (decision 12). Frames: the studio's `timeW` (studio-group4.js). The layout
// comes from the tile's pixels, as drawn, not its cells:
//
//   under 200 px wide   "Last 7 days" and the total as a big number.
//   under 200 px inside, tall   (a 2×1) from 330 px inside, the total on the
//         left and the projects beside it; narrower, the total over one bar
//         of the projects and the top project's line.
//   200 px inside and taller   (a 2×2, and a 1×1 or 2×1 in a tall window)
//         a running timer at the top, the total, the days as bars (today
//         strong) and the projects.
//
// The total is hours with a smaller unit ("31" "h 20m"), measured together on
// the five display steps (H63 a); under an hour it is minutes ("45" "m").
// Nothing animates; a running timer's line redraws on its own. There's no
// one-step control: a click expands, a project row opens the project in Tasks.

import { type ReactNode, useMemo, useRef } from "react";

import { normalizeLabelColor } from "@/components/tag-colors";
import { Eyebrow } from "@/components/ui/eyebrow";
import { useFocusTaskState, useFocusTimer } from "@/features/focus/timer";
import {
  lastSevenDays,
  timeByProject,
  type TimeDays,
  type TimeProject,
} from "@/features/tasks/home";
import { PRIVATE_PROJECT_LABEL } from "@/features/tasks/model";
import { formatTracked } from "@/features/tasks/time-format";
import { useToday } from "@/features/tasks/use-today";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import { useDashboardSource } from "../../context/dashboard-data-context";
import {
  DISPLAY_CLASS,
  fitRows,
  Keep,
  MoreLine,
  snapDisplay,
  SourceGate,
  Tile,
  TileList,
  TileRow,
  useFitBig,
  useRowClick,
  useRowHeights,
  useTileBox,
  useTileLayout,
  WidgetState,
} from "../../kit";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";

const NAME = "Time";
/** What the tile counts (H76 a). */
export const TIME_RANGE = "Last 7 days";

/** Narrower tiles draw the total alone (the studio's `tw < 200`). */
const SMALL_TILE_W = 200;
/** Under this much room inside, a tile is a 2×1 (the studio's `r.H < 200`). */
const TALL_INNER = 200;
/** A 2×1 with this much room inside puts the projects beside the total. */
const SIDE_MIN = 330;
/** The 2×1's left column: this share of the room, at most… */
const SIDE_LEFT_SHARE = 0.42;
/** …this wide, px. */
const SIDE_LEFT_MAX = 300;
/** The caption line under or over the total (the studio's 22 px). */
const CAPTION_H = 22;
/** The running timer's line, px. */
const RUNNING_H = 34;
/** The day bars: the tallest bar is this share of the room inside… */
const BARS_SHARE = 0.22;
/** …between these, px. */
const BARS_MIN = 46;
const BARS_MAX = 90;
/** The weekday labels under the bars, with their gap. */
const BAR_LABELS_H = 18;
/** The total in a 2×2: at most this tall, and this share of the room. */
const LARGE_TOTAL_MAX = 88;
const LARGE_TOTAL_SHARE = 0.26;
/** The gaps over the bars and the rows (mt-4, mt-3) and the bars' labels, px. */
const LARGE_GAPS = 16 + 12 + BAR_LABELS_H;
/** Below this the empty state drops its second line (the studio's 200 px). */
const EMPTY_DETAIL_W = 200;
/** A bar's day counts as at least an hour high, so a quiet week isn't all tall bars. */
const BAR_FLOOR_SECONDS = 3600;
/** The room left beside the total's measure (the studio's 12 px, less the kit's 2). */
const TOTAL_SLACK = 10;

/** The big number's face: the app font, light and tight (the studio's `.dg`). */
const DIGITS = "whitespace-nowrap tabular-nums leading-none font-light tracking-tight";
/** Its unit, smaller and muted, about 0.3 of the step (tokens.css --text-display-unit). */
const UNIT = "ml-1 font-normal tracking-normal text-muted-foreground text-display-unit";

/** The studio's `g4timeNone`: a few bars on a baseline and a small clock. */
const NOTHING_TRACKED = (
  <>
    <g
      className="text-subtle-foreground"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 60h68M22 60V48M34 60V40M46 60V52M58 60V44M70 60V56" />
    </g>
    <g
      className="text-muted-foreground"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
    >
      <circle cx="70" cy="20" r="10" />
      <path d="M70 14v6l4 2" />
    </g>
  </>
);

// ── Pieces ──────────────────────────────────────────────────────────────────

/** A total as the big number and its unit: "31" "h 20m", "7" "h", "45" "m". */
export function totalParts(seconds: number): { number: string; unit: string; short: string } {
  const minutes = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return { number: String(m), unit: "m", short: "m" };
  return { number: String(h), unit: m ? `h ${m}m` : "h", short: "h" };
}

/** The hours and unit, measured together; the minutes give way before the number shrinks past 32. */
function Total({
  seconds,
  maxWidth,
  maxHeight,
}: {
  seconds: number;
  maxWidth: number;
  maxHeight: number;
}) {
  const { number, unit, short } = totalParts(seconds);
  // Without its minutes the hours round to the nearest (31h 40m reads "32h").
  const shortNumber = short === "h" ? String(Math.round(seconds / 3600)) : number;
  const full = useRef<HTMLSpanElement>(null);
  const brief = useRef<HTMLSpanElement>(null);
  const width = Math.max(0, maxWidth - TOTAL_SLACK);
  const stepFull = useFitBig(full, `${number}${unit}`, width, maxHeight, DIGITS);
  const stepBrief = useFitBig(brief, `${shortNumber}${short}`, width, maxHeight, DIGITS);
  const useFull = stepFull !== null;
  const step = useFull ? stepFull : stepBrief;
  const probe = "pointer-events-none invisible absolute top-0 left-0";
  return (
    <span
      role="img"
      aria-label={`${formatTracked(seconds)} tracked`}
      className="relative block shrink-0"
    >
      <span ref={full} aria-hidden="true" className={cn(DIGITS, probe)}>
        {number}
        <span className={UNIT}>{unit}</span>
      </span>
      <span ref={brief} aria-hidden="true" className={cn(DIGITS, probe)}>
        {shortNumber}
        <span className={UNIT}>{short}</span>
      </span>
      {step === undefined ? null : (
        // The step class joins after cn: tailwind-merge reads text-display-*
        // as a colour (the kit's BigNumber does the same).
        <span
          aria-hidden="true"
          data-display-step={step ?? undefined}
          className={`${cn(DIGITS, "block text-foreground")} ${DISPLAY_CLASS[step ?? 32]}`}
        >
          {/* Block: an inline box at leading-none overhangs its line by the descent. */}
          <Keep className="block">
            {useFull ? number : shortNumber}
            <span className={UNIT}>{useFull ? unit : short}</span>
          </Keep>
        </span>
      )}
    </span>
  );
}

/** A project's hue for its dot and bar (a label colour name), null without one. */
export type ProjectColors = ReadonlyMap<string, string | null>;

const projectName = (p: TimeProject) => p.name ?? PRIVATE_PROJECT_LABEL;
const colorOf = (p: TimeProject, colors: ProjectColors) =>
  p.projectId ? (colors.get(p.projectId) ?? null) : null;

/** The project's dot in its label hue (the studio's `pdot`); neutral without one. */
export function ProjectDot({ color }: { color: string | null }) {
  return (
    <span
      aria-hidden="true"
      data-label={color ? normalizeLabelColor(color) : undefined}
      className={cn("size-1.5 shrink-0 rounded-full", color ? "tag-dot" : "bg-subtle-foreground")}
    />
  );
}

/** Open a project's time in Tasks: the project, or Tasks for one you can't see. */
export function openProject(p: TimeProject) {
  if (p.projectId) openEntity("project", p.projectId);
  else openModuleRoute("/tasks");
}

/** One project: its dot, name and time. */
export function ProjectRow({
  project,
  colors,
  height,
  highlight,
}: {
  project: TimeProject;
  colors: ProjectColors;
  height: number;
  highlight?: boolean;
}) {
  const rowClick = useRowClick();
  const name = projectName(project);
  return (
    <TileRow
      height={height}
      label={`${name}, ${formatTracked(project.seconds)}`}
      onClick={rowClick(project.key, () => openProject(project))}
      className={cn("gap-2.5", highlight && "bg-state-active")}
    >
      <ProjectDot color={colorOf(project, colors)} />
      <span className="min-w-0 flex-1 truncate text-base text-foreground">{name}</span>
      <span className="min-w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        <Keep>{formatTracked(project.seconds)}</Keep>
      </span>
    </TileRow>
  );
}

/** The projects as one bar, each its share in its hue (a narrow 2×1). */
function ProjectBar({ projects, colors }: { projects: TimeProject[]; colors: ProjectColors }) {
  return (
    <div aria-hidden="true" className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full">
      {projects.map((p) => {
        const color = colorOf(p, colors);
        return (
          <i
            key={p.key}
            data-label={color ? normalizeLabelColor(color) : undefined}
            className={cn("block h-full min-w-0.75", color ? "tag-dot" : "bg-subtle-foreground")}
            // A segment's share is geometry from the data, not a design value.
            style={{ flexGrow: p.seconds, flexBasis: 0 }}
          />
        );
      })}
    </div>
  );
}

/** The days as bars, today strong, a day with nothing a dashed line (the studio's `g4days`). */
export function DayBars({ days, height }: { days: TimeDays["days"]; height: number }) {
  const most = Math.max(BAR_FLOOR_SECONDS, ...days.map((d) => d.seconds));
  return (
    <div
      aria-hidden="true"
      className="flex shrink-0 items-end gap-1.5"
      // The bars' room is geometry from the tile, not a design value.
      style={{ height: height + BAR_LABELS_H }}
    >
      {days.map((d, i) => {
        const today = i === days.length - 1;
        const h = d.seconds > 0 ? Math.max(3, Math.round((d.seconds / most) * height)) : 0;
        return (
          <span
            key={d.day}
            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
          >
            <i
              aria-hidden="true"
              className={cn(
                "block w-full max-w-7",
                h === 0
                  ? "border-t border-dashed border-foreground/30"
                  : today
                    ? "rounded-sm bg-foreground"
                    : "rounded-sm bg-foreground/25",
              )}
              // A bar's height is geometry from the data, not a design value.
              style={{ height: h }}
            />
            <span
              className={cn(
                "text-2xs leading-3.5",
                today ? "text-foreground" : "text-subtle-foreground",
              )}
            >
              <Keep>{d.label}</Keep>
            </span>
          </span>
        );
      })}
    </div>
  );
}

/** The timer running now, on a task in view: its time so far and the task. */
export type RunningTimer = { taskId: string; title: string };

/** The running timer's time on its task, "0:42"; redraws on its own every second. */
function RunningClock() {
  const view = useFocusTimer();
  const seconds = view.taskSeconds || view.sessionSeconds;
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const text = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
  return <>{text}</>;
}

function RunningRow({ running, clock }: { running: RunningTimer; clock?: ReactNode }) {
  const rowClick = useRowClick();
  const time = clock ?? <RunningClock />;
  return (
    <TileRow
      height={RUNNING_H}
      label={`Timer running on ${running.title}`}
      onClick={rowClick(running.taskId, () => openEntity("task", running.taskId))}
    >
      <span className="flex shrink-0 items-center gap-1.5 text-foreground">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-ring" />
        <Eyebrow className="text-foreground">
          <Keep>{time}</Keep>
        </Eyebrow>
      </span>
      <span className="min-w-0 flex-1 truncate text-base text-foreground">{running.title}</span>
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

// ── Layouts ─────────────────────────────────────────────────────────────────

type ViewProps = {
  week: TimeDays;
  colors: ProjectColors;
  stale?: ReactNode;
};

/** Under 200 px wide: "Last 7 days" and the total. */
function SmallView({ week, stale }: ViewProps) {
  const { inner } = useTileLayout();
  return (
    <Tile name={NAME}>
      <div className="flex min-h-0 flex-1 flex-col justify-between">
        <Eyebrow>
          <Keep>Last 7 days</Keep>
        </Eyebrow>
        <Total
          seconds={week.totalSeconds}
          maxWidth={inner.width}
          maxHeight={inner.height - CAPTION_H - 24 - (stale ? 20 : 0)}
        />
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** A 2×1: the total and the projects. */
function MediumView({ week, colors, stale }: ViewProps) {
  const layout = useTileLayout();
  const rows = useRowHeights();
  const { inner } = layout;
  const top = week.projects[0];
  if (inner.width < SIDE_MIN) {
    return (
      <Tile name={NAME}>
        <div className="flex min-h-0 flex-1 flex-col justify-between">
          <Total
            seconds={week.totalSeconds}
            maxWidth={inner.width}
            maxHeight={inner.height - CAPTION_H - 26 - (stale ? 20 : 0)}
          />
          <div className="grid gap-2">
            <ProjectBar projects={week.projects} colors={colors} />
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-subtle-foreground">
              <ProjectDot color={colorOf(top, colors)} />
              <span className="min-w-0 truncate">{projectName(top)}</span>
              <Keep>{formatTracked(top.seconds)}</Keep>
            </span>
            <StaleLine stale={stale} />
          </div>
        </div>
      </Tile>
    );
  }
  const leftWidth = Math.round(Math.min(inner.width * SIDE_LEFT_SHARE, SIDE_LEFT_MAX));
  const room = inner.height - (stale ? 20 : 0);
  const fit = fitRows(week.projects.length, room, [{ lines: 1, height: rows.one }]);
  return (
    <Tile name={NAME} bodyClassName="flex-row gap-7">
      <div
        className="flex shrink-0 flex-col justify-center gap-1.5"
        // The column's width is geometry from the tile, not a design value.
        style={{ width: leftWidth }}
      >
        <Total
          seconds={week.totalSeconds}
          maxWidth={leftWidth}
          maxHeight={inner.height - CAPTION_H}
        />
        <span className="text-xs text-subtle-foreground">
          <Keep>{TIME_RANGE}</Keep>
        </span>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-center">
        {week.projects.slice(0, fit.shown).map((p) => (
          <ProjectRow key={p.key} project={p} colors={colors} height={rows.one} />
        ))}
        <StaleLine stale={stale} />
        <MoreLine count={fit.more} name={layout.title ? undefined : NAME} />
      </div>
    </Tile>
  );
}

/** 200 px inside and taller: the running timer, the total, the days and the projects. */
function LargeView({
  week,
  colors,
  stale,
  running,
  clock,
}: ViewProps & { running: RunningTimer | null; clock?: ReactNode }) {
  const layout = useTileLayout();
  const rows = useRowHeights();
  const { inner } = layout;
  const totalMax = Math.min(LARGE_TOTAL_MAX, inner.height * LARGE_TOTAL_SHARE);
  const bars = Math.round(Math.min(BARS_MAX, Math.max(BARS_MIN, inner.height * BARS_SHARE)));
  // The rows' room: the studio's, less the running line and the stale line.
  // The total is at most the step its height allows (narrow tiles take less).
  const room =
    inner.height -
    snapDisplay(totalMax) -
    bars -
    LARGE_GAPS -
    (running ? RUNNING_H : 0) -
    (stale ? 20 : 0);
  const fit = fitRows(week.projects.length, room, [{ lines: 1, height: rows.one }]);
  return (
    <Tile
      name={NAME}
      right={
        <span className="text-xs font-medium text-subtle-foreground">
          <Keep>{TIME_RANGE}</Keep>
        </span>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {running ? <RunningRow running={running} clock={clock} /> : null}
        <Total seconds={week.totalSeconds} maxWidth={inner.width} maxHeight={totalMax} />
        <div className="mt-4">
          <DayBars days={week.days} height={bars} />
        </div>
        <TileList className="mt-3">
          {week.projects.slice(0, fit.shown).map((p) => (
            <ProjectRow key={p.key} project={p} colors={colors} height={rows.one} />
          ))}
          <StaleLine stale={stale} />
          <MoreLine count={fit.more} name={layout.title ? undefined : NAME} />
        </TileList>
      </div>
    </Tile>
  );
}

/** Nothing tracked: bars and a clock, quiet words, no full stop. */
export function TimeEmpty({ width }: { width: number }) {
  return (
    <WidgetState
      kind="empty"
      title="Nothing tracked yet"
      detail={width >= EMPTY_DETAIL_W ? "Start a timer on any task" : undefined}
      illustration={NOTHING_TRACKED}
    />
  );
}

export type TimeBodyProps = {
  week: TimeDays;
  colors: ProjectColors;
  /** The timer running now on a task in view (2×2 and taller only). */
  running?: RunningTimer | null;
  /** The running timer's time; the live Focus clock by default (stories pin it). */
  clock?: ReactNode;
  /** "Updated 10:31" when the report's last read failed. */
  stale?: ReactNode;
};

/** Time's tile, drawn from shaped data: pure, for stories and tests. */
export function TimeBody({ week, colors, running = null, clock, stale }: TimeBodyProps) {
  const box = useTileBox();
  const layout = useTileLayout();
  if (week.totalSeconds <= 0) {
    return (
      <Tile
        name={NAME}
        right={
          <span className="text-xs font-medium text-subtle-foreground">
            <Keep>{TIME_RANGE}</Keep>
          </span>
        }
      >
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <TimeEmpty width={box.width} />
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  if (box.width < SMALL_TILE_W) return <SmallView week={week} colors={colors} stale={stale} />;
  if (layout.inner.height < TALL_INNER) {
    return <MediumView week={week} colors={colors} stale={stale} />;
  }
  return <LargeView week={week} colors={colors} stale={stale} running={running} clock={clock} />;
}

// ── Data ────────────────────────────────────────────────────────────────────

/** The last 7 days by project, the projects' hues, and the report source. */
export function useTimeWeek() {
  const report = useDashboardSource("timeReport");
  const tasks = useDashboardSource("tasks");
  const { timeZone } = useTimeRegion();
  // The report dates entries in Time & region's zone; its today turns over at
  // that zone's midnight (MOD-110).
  const today = useToday(timeZone);
  const week = useMemo(
    () => timeByProject(report.data, lastSevenDays(today)),
    [report.data, today],
  );
  const { buckets } = tasks.data;
  const colors = useMemo<ProjectColors>(
    () => new Map(buckets.map((b) => [b.id, b.color ?? null])),
    [buckets],
  );
  return { week, colors, source: report, tasks: tasks.data.tasks };
}

/** The Focus run's task, when it runs in this workspace on a task in view (the page's scope). */
export function useRunningTimer(tasks: readonly { id: string; title: string }[]) {
  const focus = useFocusTaskState();
  return useMemo<RunningTimer | null>(() => {
    if (!focus.active || !focus.running || !focus.taskId) return null;
    const task = tasks.find((t) => t.id === focus.taskId);
    return task ? { taskId: task.id, title: task.title } : null;
  }, [focus.active, focus.running, focus.taskId, tasks]);
}

/** The Home tile: shaped data through the report source's states. */
export function TimeWidget(_: WidgetComponentProps) {
  const { week, colors, source, tasks } = useTimeWeek();
  const running = useRunningTimer(tasks);
  return (
    <SourceGate
      source={source}
      tile={{ name: NAME }}
      isEmpty={false}
      empty={{ title: "Nothing tracked yet" }}
      errorTitle="Couldn't load your time"
    >
      {(stale) => <TimeBody week={week} colors={colors} running={running} stale={stale} />}
    </SourceGate>
  );
}
