// HW-11 — Focus timer (W10, specs/home-widgets.md AC1–AC5): the shared Focus
// run's clock on Home. Pomodoro, renamed: it drives the same run as Focus, the
// top-bar timer and Calendar's blocks, so a block started here is saved to the
// task it ran on and keeps going on any page. Shaped by
// `features/focus/home.ts` (`focusTimerView`). Frames: the studio's `timerW`
// (studio-group1.js).
//
//   1×1   the word, the digits, the bar and one round control.
//   2×1   the digits on the left; the task (or the break, or "No task
//         picked") and the controls beside them.
//   2×2   the digits, the bar, the task being timed with its checklist, and
//         the controls pinned to the bottom. A 2×1 as tall as a 2×2 draws
//         this too (the studio's rule).
//
// The time is the widget: there's no left column at any width. The digits
// take the largest display step that fits, measured once per shape of the
// time (every digit is as wide as any other), so they never jump a step as
// the seconds run. Nothing animates. Start, Pause, Resume, Skip and Skip
// break are one-step controls: they never expand the tile.

import { Check, Pause, Play, SkipForward } from "lucide-react";
import { type ComponentType, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { IconButton } from "@/components/ui/icon-button";
import {
  type FocusTimerAction,
  type FocusTimerControl,
  type FocusTimerTask,
  focusTimerView,
  type FocusTimerWidgetView,
} from "@/features/focus/home";
import {
  focusOn,
  moveFocusTo,
  skipFocusBreakHere,
  toggleFocusPause,
  useFocusTimer,
} from "@/features/focus/timer";
import { useFocusPrefs } from "@/lib/focus-prefs";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { WidgetSize } from "../../engine/types";
import {
  DISPLAY_CLASS,
  fitRows,
  Keep,
  Tile,
  useFitBig,
  useTileBox,
  useTileLayout,
  WidgetState,
} from "../../kit";
import { ONE_STEP } from "../../kit/keys";
import type { WidgetComponentProps } from "../../registry/types";

const NAME = "Focus timer";

/** The digits' face: the app font, light, tight, tabular (the studio's `.dg`). */
const DIGITS = "whitespace-nowrap tabular-nums leading-none font-light tracking-tight";

/** The studio's rule for the tall layout: a 2×2's height (2 × 137 + 8 at 1024) and 220 px inside. */
const TALL_TILE = 282;
const TALL_INNER = 220;
/** Below this inner width a 2×1's control is the round icon alone. */
const LABELS_MIN = 330;
/** A checklist step, px (the studio's `.ck`). */
const STEP_H = 28;
/** The "3 more steps" line, px. */
const STEPS_MORE_H = 20;

// ── Pieces ──────────────────────────────────────────────────────────────────

/** The round's dots: done, the one under way, the rest. */
function Sessions({ sessions }: { sessions: FocusTimerWidgetView["sessions"] }) {
  if (!sessions) return null;
  return (
    <span
      className="ml-1 inline-flex gap-0.75"
      role="img"
      aria-label={`${sessions.done} of ${sessions.total} blocks done`}
    >
      {Array.from({ length: sessions.total }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: the dots are positions, nothing else
          key={i}
          className={cn(
            "size-1.25 rounded-full",
            i === sessions.current
              ? "bg-foreground"
              : i < sessions.done
                ? "bg-muted-foreground"
                : "bg-foreground/20",
          )}
        />
      ))}
    </span>
  );
}

/** The word above the digits ("Focus"), with the round's dots beside it. */
export function TimerWord({ view, dots = true }: { view: FocusTimerWidgetView; dots?: boolean }) {
  return (
    <span className="flex h-4 shrink-0 items-center">
      <Eyebrow>
        <Keep>{view.word}</Keep>
      </Eyebrow>
      {dots ? <Sessions sessions={view.sessions} /> : null}
    </span>
  );
}

/** The phase's bar; nothing when no phase counts down (Per task, Off). */
export function TimerBar({ progress, className }: { progress: number | null; className?: string }) {
  if (progress === null) return null;
  return (
    <div
      role="progressbar"
      aria-label="Time gone in this block"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      className={cn(
        "h-1 w-full max-w-80 shrink-0 overflow-hidden rounded-full bg-foreground/15",
        className,
      )}
    >
      {/* The bar's length is geometry from the run, not a design value. */}
      <div className="h-full rounded-full bg-foreground/70" style={{ width: `${progress}%` }} />
    </div>
  );
}

/**
 * The time at the largest display step that fits `maxWidth` × `maxHeight`.
 * Measured on the time's shape ("00:00"), so it holds its step while the
 * seconds run. When not even 32 fits it falls back to the largest text step.
 */
export function TimerDigits({
  value,
  maxWidth,
  maxHeight,
  label,
}: {
  value: string;
  maxWidth: number;
  maxHeight: number;
  label: string;
}) {
  const probe = useRef<HTMLSpanElement>(null);
  const shape = value.replace(/\d/g, "0");
  const step = useFitBig(probe, shape, maxWidth, maxHeight, DIGITS);
  return (
    <span role="timer" aria-label={label} className="relative block shrink-0">
      <span
        ref={probe}
        aria-hidden="true"
        className={cn(DIGITS, "pointer-events-none invisible absolute top-0 left-0")}
      >
        {shape}
      </span>
      {step === undefined ? null : (
        // The step class joins after cn: tailwind-merge reads text-display-*
        // as a colour (the kit's BigNumber does the same).
        <span
          aria-hidden="true"
          data-display-step={step ?? undefined}
          className={`${cn(DIGITS, "block text-foreground")} ${step ? DISPLAY_CLASS[step] : "text-2xl"}`}
        >
          <Keep className="block">{value}</Keep>
        </span>
      )}
    </span>
  );
}

const ICONS: Record<FocusTimerAction, ComponentType<{ className?: string }>> = {
  start: Play,
  resume: Play,
  pause: Pause,
  skip: SkipForward,
  skipBreak: Play,
};

export type TimerActions = {
  /** Run a control; false where it can't run (no task to start on). */
  run: (action: FocusTimerAction) => void;
  enabled: (action: FocusTimerAction) => boolean;
};

/** A control as a labelled button: the primary one solid, while running quiet (the studio's `.btn` and `.btn.q`). */
export function TimerButton({
  control,
  quiet,
  actions,
  oneStep = false,
}: {
  control: FocusTimerControl;
  quiet: boolean;
  actions: TimerActions;
  /** The tile's one-step control: Space on the focused tile presses it (HW-4). */
  oneStep?: boolean;
}) {
  const Icon = ICONS[control.action];
  return (
    <Button
      {...(oneStep ? ONE_STEP : {})}
      type="button"
      size="sm"
      variant={quiet ? "secondary" : "default"}
      disabled={!actions.enabled(control.action)}
      onClick={() => actions.run(control.action)}
    >
      <Icon />
      <Keep>{control.label}</Keep>
    </Button>
  );
}

/** A control as the round icon (the studio's `.ib`). */
function TimerIcon({
  control,
  actions,
  oneStep = false,
}: {
  control: FocusTimerControl;
  actions: TimerActions;
  oneStep?: boolean;
}) {
  return (
    <IconButton
      {...(oneStep ? ONE_STEP : {})}
      icon={ICONS[control.action]}
      label={control.label}
      variant="secondary"
      className="rounded-full"
      disabled={!actions.enabled(control.action)}
      onClick={() => actions.run(control.action)}
    />
  );
}

/** The project's dot, neutral as in Focus's rows on Home. */
function ProjectDot() {
  return (
    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-subtle-foreground" />
  );
}

/** The task's title, at Tasks' 15 px (H67 a), two lines at most. */
function TaskTitle({ title }: { title: string }) {
  return <p className="line-clamp-2 shrink-0 text-md leading-5.25 text-foreground">{title}</p>;
}

/** The task's project and how far its checklist is: "Northwind  2 of 5 steps". */
export function TaskMeta({ task }: { task: FocusTimerTask }) {
  if (!task.project && !task.stepsLabel) return null;
  return (
    <p className="flex h-5 min-w-0 shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      {task.project ? (
        <>
          <ProjectDot />
          <span className="truncate">{task.project}</span>
        </>
      ) : null}
      {task.stepsLabel ? (
        <Keep className={cn("text-subtle-foreground tabular-nums", task.project && "ml-1")}>
          {task.stepsLabel}
        </Keep>
      ) : null}
    </p>
  );
}

/** A checklist step's mark: Focus's small ring, filled when done. */
export function StepMark({ done }: { done: boolean }) {
  return done ? (
    <span
      aria-hidden="true"
      className="grid size-3.5 shrink-0 place-items-center rounded-full bg-muted-foreground text-card"
    >
      <Check className="size-2.5" strokeWidth={3} />
    </span>
  ) : (
    <span
      aria-hidden="true"
      className="size-3.5 shrink-0 rounded-full border-2 border-muted-foreground"
    />
  );
}

/** One step of the checklist, 28 px, struck through when done. */
function Step({ title, done }: { title: string; done: boolean }) {
  return (
    <div className="flex h-7 shrink-0 items-center gap-2.5 overflow-hidden text-sm">
      <StepMark done={done} />
      <span
        className={cn(
          "min-w-0 truncate",
          done
            ? "text-muted-foreground line-through decoration-subtle-foreground"
            : "text-foreground",
        )}
      >
        {title}
        {done ? <span className="sr-only">, done</span> : null}
      </span>
    </div>
  );
}

/** The height left for the checklist: what its flex-1 box measures. */
function useRoom() {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setHeight(Math.floor(el.getBoundingClientRect().height));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, height] as const;
}

/** As many steps as fit the room left above the controls, then "3 more steps" (never "1 more"). */
function Checklist({ task }: { task: FocusTimerTask }) {
  const [roomRef, roomHeight] = useRoom();
  // The 10 px above the first step and 8 px above the controls come out of the room.
  const fit = fitRows(task.steps.length, roomHeight - 18, [{ lines: 1, height: STEP_H }], {
    moreHeight: STEPS_MORE_H,
  });
  return (
    <div ref={roomRef} className="flex min-h-0 flex-1 flex-col overflow-hidden pt-2.5 pb-2">
      {task.steps.slice(0, fit.shown).map((s) => (
        <Step key={s.id} title={s.title} done={s.done} />
      ))}
      {fit.more > 0 ? (
        <p className="flex h-5 shrink-0 items-center text-xs text-subtle-foreground tabular-nums">
          <Keep>{`${fit.more} more steps`}</Keep>
        </p>
      ) : null}
    </div>
  );
}

// ── Layouts ─────────────────────────────────────────────────────────────────

type ViewProps = { view: FocusTimerWidgetView; actions: TimerActions };

const timeLabel = (view: FocusTimerWidgetView) => `${view.word}, ${view.clock}`;

/** 1×1: the word, the digits, the bar and one round control. */
function SmallView({ view, actions }: ViewProps) {
  const layout = useTileLayout();
  return (
    <Tile name={NAME}>
      <div className="flex min-h-0 flex-1 flex-col justify-between">
        <TimerWord view={view} dots={false} />
        <TimerDigits
          value={view.clock}
          label={timeLabel(view)}
          maxWidth={layout.inner.width}
          maxHeight={layout.inner.height * 0.42}
        />
        <TimerBar progress={view.progress} />
        <span className="flex shrink-0">
          <TimerIcon control={view.primary} actions={actions} oneStep />
        </span>
      </div>
    </Tile>
  );
}

/** 2×1: the digits on the left; the task and its controls beside them. */
function WideView({ view, actions }: ViewProps) {
  const layout = useTileLayout();
  const { inner } = layout;
  const labels = inner.width >= LABELS_MIN;
  const running = view.state === "running";
  return (
    <Tile name={NAME} bodyClassName="flex-row gap-6">
      <div className="flex shrink-0 flex-col justify-center gap-2">
        <TimerWord view={view} />
        <TimerDigits
          value={view.clock}
          label={timeLabel(view)}
          maxWidth={Math.min(inner.width * 0.5, 520)}
          maxHeight={inner.height * 0.6}
        />
        <TimerBar progress={view.progress} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-2.5">
        {view.task ? (
          <TaskTitle title={view.task.title} />
        ) : (
          <p className="line-clamp-2 text-base leading-5 text-muted-foreground">{view.line}</p>
        )}
        {labels ? (
          <div className="flex shrink-0 flex-nowrap gap-2">
            <TimerButton control={view.primary} quiet={running} actions={actions} oneStep />
            {view.secondary ? <TimerIcon control={view.secondary} actions={actions} /> : null}
          </div>
        ) : (
          <span className="flex shrink-0">
            <TimerIcon control={view.primary} actions={actions} oneStep />
          </span>
        )}
      </div>
    </Tile>
  );
}

/** 2×2: the digits, the bar, the task being timed with its checklist, the controls. */
function TallView({ view, actions }: ViewProps) {
  const layout = useTileLayout();
  const { inner } = layout;
  const digitsH = inner.height * 0.32;
  const running = view.state === "running";
  return (
    <Tile name={NAME}>
      <div className="flex min-h-0 flex-1 flex-col">
        <TimerWord view={view} />
        <div className="mt-1.5">
          <TimerDigits
            value={view.clock}
            label={timeLabel(view)}
            maxWidth={inner.width}
            maxHeight={digitsH}
          />
        </div>
        <TimerBar progress={view.progress} className="mt-3" />
        {view.task ? (
          <div className="mt-4.5 flex min-h-0 flex-1 flex-col">
            <TaskTitle title={view.task.title} />
            <TaskMeta task={view.task} />
            {view.task.steps.length > 0 ? <Checklist task={view.task} /> : null}
          </div>
        ) : (
          <p className="mt-4.5 line-clamp-3 text-base leading-5 text-muted-foreground">
            {view.detail}
          </p>
        )}
        <div className="mt-auto flex h-8 shrink-0 items-end gap-2">
          <TimerButton control={view.primary} quiet={running} actions={actions} oneStep />
          {view.secondary ? <TimerButton control={view.secondary} quiet actions={actions} /> : null}
        </div>
      </div>
    </Tile>
  );
}

// ── The body ────────────────────────────────────────────────────────────────

export type FocusTimerBodyProps = {
  size: WidgetSize;
  view: FocusTimerWidgetView;
  actions: TimerActions;
};

/** The Focus timer's tile, drawn from its view: pure, for stories and tests. */
export function FocusTimerBody({ size, view, actions }: FocusTimerBodyProps) {
  const box = useTileBox();
  const layout = useTileLayout();
  if (size === "1x1") return <SmallView view={view} actions={actions} />;
  const tall = box.height >= TALL_TILE && layout.inner.height >= TALL_INNER;
  return tall ? (
    <TallView view={view} actions={actions} />
  ) : (
    <WideView view={view} actions={actions} />
  );
}

// ── Data ────────────────────────────────────────────────────────────────────

/** The run, the lengths and my Up next, shaped; and the controls that drive the run. */
export function useFocusTimerView(canWrite: boolean) {
  const run = useFocusTimer();
  const { prefs } = useFocusPrefs();
  const tasks = useDashboardSource("tasks");
  const queue = useDashboardSource("taskQueue");
  const workspaceId = useDashboardSource("workspaceId");
  const { userId } = useAuth();
  const bundle = tasks.data;
  const view = useMemo(
    () =>
      focusTimerView({
        run,
        prefs,
        tasks: bundle.tasks,
        buckets: bundle.buckets,
        queue: queue.data,
        userId,
        workspaceId,
      }),
    [run, prefs, bundle.tasks, bundle.buckets, queue.data, userId, workspaceId],
  );
  const actions = useMemo<TimerActions>(
    () => ({
      enabled: (action) => {
        if (!canWrite) return false;
        if (action === "start") return view.startOn !== null;
        if (action === "skip") return view.skipTo !== null;
        return true;
      },
      run: (action) => {
        if (!canWrite) return;
        if (action === "start") {
          // Pomodoro's rhythm, as the widget always started (it's Pomodoro, renamed).
          if (view.startOn) focusOn(view.startOn, { timer: "pomodoro" });
        } else if (action === "pause" || action === "resume") {
          toggleFocusPause();
        } else if (action === "skipBreak") {
          skipFocusBreakHere();
        } else if (action === "skip" && view.skipTo) {
          // The clock moves on with its rhythm; the task stays in Up next.
          moveFocusTo(view.skipTo);
        }
      },
    }),
    [canWrite, view.startOn, view.skipTo],
  );
  // Before the tasks arrive, or when they failed, "No task picked" would be a guess.
  const unsure = !run.active && view.state === "notask";
  const waiting = unsure && (tasks.loading || queue.loading);
  const failed = unsure && !waiting && (tasks.error || queue.error);
  const reload = () => {
    void tasks.reload();
    void queue.reload();
  };
  return { view, actions, waiting, failed, reload };
}

/** The Home tile. */
export function FocusTimerWidget({ size, canWrite }: WidgetComponentProps) {
  const { view, actions, waiting, failed, reload } = useFocusTimerView(canWrite);
  if (waiting || failed) {
    return (
      <Tile name={NAME}>
        {failed ? (
          <WidgetState kind="error" title="Couldn't load your Up next" onRetry={reload} />
        ) : (
          <WidgetState kind="loading" />
        )}
      </Tile>
    );
  }
  return <FocusTimerBody size={size} view={view} actions={actions} />;
}
