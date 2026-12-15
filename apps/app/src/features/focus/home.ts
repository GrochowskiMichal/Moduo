// HW-11 — Home's Focus timer (W10, specs/home-widgets.md): the pure shaper
// behind the widget. It reads the shared Focus run (the one clock, through
// `useFocusTimer`), the person's lengths and their Up next, and says what the
// studio's `timerW` frames draw: the state, the word above the digits, the
// time, the bar, the session dots, the task being timed with its checklist,
// and the controls. Pure: no React, no IO (types only from the run's surface).

import { isClosedTask, taskCategoryOf } from "@contracts/vocabularies";

import type { Task, TaskQueueEntry } from "@/features/tasks/model";
import { queueEntriesOf } from "@/features/tasks/queue";
import type { FocusPrefs } from "@/lib/focus-prefs";

import { formatFocusClock } from "./clock";
import type { FocusTimerView } from "./timer";

/** What the widget reads of the run (a slice of `useFocusTimer()`). */
export type FocusTimerRun = Pick<
  FocusTimerView,
  | "active"
  | "running"
  | "timer"
  | "phase"
  | "longBreak"
  | "bigClock"
  | "phaseSeconds"
  | "sessionSeconds"
  | "completedWork"
  | "taskId"
  | "taskTitle"
  | "workspaceId"
>;

export type FocusTimerPrefs = Pick<
  FocusPrefs,
  "workMinutes" | "breakMinutes" | "longBreakMinutes" | "sessionsBeforeLongBreak" | "autoStartNext"
>;

export interface FocusTimerInput {
  run: FocusTimerRun;
  prefs: FocusTimerPrefs;
  /** Home's tasks (the workspace's shared store). */
  tasks: readonly Task[];
  buckets: readonly { id: string; name: string }[];
  queue: readonly TaskQueueEntry[];
  userId: string | null;
  /** Home's workspace: a run on a task elsewhere has no checklist here. */
  workspaceId: string | null;
}

/** idle: Up next has a task to start; notask: it doesn't. */
export type FocusTimerState = "idle" | "running" | "paused" | "break" | "notask";

export type FocusTimerAction = "start" | "pause" | "resume" | "skipBreak" | "skip";

export interface FocusTimerControl {
  action: FocusTimerAction;
  label: string;
}

/** A task the clock can go to (Start, Skip): what `focusOn` and `moveFocusTo` take. */
export interface FocusTimerTaskRef {
  id: string;
  title: string;
  bucketName: string | null;
  workspaceId: string;
}

export interface FocusTimerStep {
  id: string;
  title: string;
  done: boolean;
}

/** The task being timed (or Start's, while idle), with its checklist: its subtasks. */
export interface FocusTimerTask {
  id: string;
  title: string;
  workspaceId: string | null;
  project: string | null;
  steps: FocusTimerStep[];
  /** "2 of 5 steps"; null with no checklist. */
  stepsLabel: string | null;
}

export interface FocusTimerWidgetView {
  state: FocusTimerState;
  /** Above the digits: Ready, Focus, Paused, Break, Long break. */
  word: string;
  /** The time: Pomodoro's countdown, the task's own clock, or the work length while idle. */
  clock: string;
  /** How far the Pomodoro phase is, 0 to 100; null when nothing counts down. */
  progress: number | null;
  /** The round's dots: blocks done of the round, and the one under way. Null outside Pomodoro. */
  sessions: { total: number; done: number; current: number | null } | null;
  /** The timed task (running, paused) or the one Start runs on (idle); null on a break or with none. */
  task: FocusTimerTask | null;
  /** Start's task (Up next's head) while no run is on. */
  startOn: FocusTimerTaskRef | null;
  /** Skip's task: the next in Up next after the timed one. */
  skipTo: FocusTimerTaskRef | null;
  /** The line in place of the task on a break or with none: short (2×1). */
  line: string | null;
  /** The same, with what happens next (2×2). */
  detail: string | null;
  primary: FocusTimerControl;
  secondary: FocusTimerControl | null;
  /** The lengths, said once: "25 min focus, 5 min break, a long break every 4". */
  lengths: string;
}

/** The longest round Settings allows (`lib/focus-prefs.ts`). */
const MAX_ROUND = 12;

const bytewise = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const usable = (t: Task | undefined): t is Task =>
  !!t && !t.deletedAt && !isClosedTask(t) && !t.id.startsWith("tmp-");

/** My Up next, in order: the open tasks I can start. */
function upNext(input: FocusTimerInput): Task[] {
  const byId = new Map(input.tasks.map((t) => [t.id, t]));
  return queueEntriesOf([...input.queue], input.userId)
    .map((e) => byId.get(e.taskId))
    .filter(usable);
}

function bucketName(input: FocusTimerInput, bucketId: string): string | null {
  return input.buckets.find((b) => b.id === bucketId)?.name ?? null;
}

function refOf(input: FocusTimerInput, t: Task): FocusTimerTaskRef {
  return {
    id: t.id,
    title: t.title || "Untitled",
    bucketName: bucketName(input, t.bucketId),
    workspaceId: t.workspaceId,
  };
}

/** A task's checklist: its live subtasks in list order, Won't do left out. */
function stepsOf(input: FocusTimerInput, parentId: string): FocusTimerStep[] {
  return input.tasks
    .filter(
      (t) =>
        t.parentId === parentId &&
        !t.deletedAt &&
        !t.id.startsWith("tmp-") &&
        taskCategoryOf(t) !== "wont_do",
    )
    .sort((a, b) => bytewise(a.position, b.position))
    .map((t) => ({ id: t.id, title: t.title || "Untitled", done: taskCategoryOf(t) === "done" }));
}

function taskOf(input: FocusTimerInput, t: Task): FocusTimerTask {
  const steps = stepsOf(input, t.id);
  const done = steps.filter((s) => s.done).length;
  return {
    id: t.id,
    title: t.title || "Untitled",
    workspaceId: t.workspaceId,
    project: bucketName(input, t.bucketId),
    steps,
    stepsLabel: steps.length > 0 ? `${done} of ${steps.length} steps` : null,
  };
}

/** The run's task: Home's copy when it's in this workspace, else the run's own title. */
function timedTask(input: FocusTimerInput): FocusTimerTask | null {
  const { run } = input;
  if (!run.taskId) return null;
  const here =
    run.workspaceId === input.workspaceId
      ? input.tasks.find((t) => t.id === run.taskId && !t.deletedAt)
      : undefined;
  if (here) return taskOf(input, here);
  return {
    id: run.taskId,
    title: run.taskTitle || "Untitled",
    workspaceId: run.workspaceId,
    project: null,
    steps: [],
    stepsLabel: null,
  };
}

const minutes = (n: number) => (n === 1 ? "1 minute" : `${n} minutes`);

const roundOf = (prefs: FocusTimerPrefs) =>
  Math.min(MAX_ROUND, Math.max(1, Math.round(prefs.sessionsBeforeLongBreak)));

const lengthsOf = (prefs: FocusTimerPrefs) =>
  `${prefs.workMinutes} min focus, ${prefs.breakMinutes} min break, a long break every ${roundOf(prefs)}`;

/** No run: Start on Up next's head, or "No task picked". */
function idleView(input: FocusTimerInput, lineup: Task[]): FocusTimerWidgetView {
  const { prefs } = input;
  const head = lineup[0] ?? null;
  return {
    state: head ? "idle" : "notask",
    word: "Ready",
    clock: formatFocusClock(prefs.workMinutes * 60),
    progress: 0,
    sessions: { total: roundOf(prefs), done: 0, current: null },
    task: head ? taskOf(input, head) : null,
    startOn: head ? refOf(input, head) : null,
    skipTo: null,
    line: head ? null : "No task picked",
    detail: head ? null : "No task picked. Pick one in Focus to start it here",
    primary: { action: "start", label: "Start" },
    secondary: null,
    lengths: lengthsOf(prefs),
  };
}

/** The round's dots. On a break the next block is marked (the studio's frame); a long break fills the row. */
function sessionsOf(input: FocusTimerInput): FocusTimerWidgetView["sessions"] {
  const { run, prefs } = input;
  if (run.timer !== "pomodoro") return null;
  const total = roundOf(prefs);
  const onBreak = run.phase === "break";
  let done = Math.max(0, run.completedWork) % total;
  // The last block of a round just ended: the long break fills the row.
  if (onBreak && run.longBreak && done === 0 && run.completedWork > 0) done = total;
  return { total, done, current: done < total ? done : null };
}

/** The Pomodoro phase's bar, 0 to 100; null when nothing counts down. */
function progressOf(run: FocusTimerRun): number | null {
  if (run.timer !== "pomodoro" || run.phaseSeconds <= 0) return null;
  return Math.min(100, Math.max(0, ((run.phaseSeconds - run.bigClock) / run.phaseSeconds) * 100));
}

function breakView(input: FocusTimerInput): FocusTimerWidgetView {
  const { run, prefs } = input;
  const name = run.longBreak ? "Long break" : "Break";
  const fallback = run.longBreak ? prefs.longBreakMinutes : prefs.breakMinutes;
  const length = run.phaseSeconds > 0 ? Math.round(run.phaseSeconds / 60) : fallback;
  const line = `${name}: ${minutes(length)}`;
  const next = prefs.autoStartNext ? "starts by itself" : "starts on your click";
  const skipBreak: FocusTimerControl = { action: "skipBreak", label: "Skip break" };
  return {
    state: "break",
    word: name,
    clock: formatFocusClock(run.bigClock),
    progress: progressOf(run),
    sessions: sessionsOf(input),
    task: null,
    startOn: null,
    skipTo: null,
    line,
    // The studio's sentence, as drawn (a break is not an empty state).
    detail: `${line}. The next session ${next}.`,
    primary: run.running ? skipBreak : { action: "resume", label: "Resume" },
    secondary: run.running ? null : skipBreak,
    lengths: lengthsOf(prefs),
  };
}

/**
 * Skip's task: the next usable one after the timed task in Up next, wrapping
 * to the head, so Skip walks the whole list (Home doesn't reorder it). When
 * the timed task isn't queued, the head.
 */
function nextAfter(lineup: Task[], taskId: string): Task | null {
  const at = lineup.findIndex((t) => t.id === taskId);
  for (let step = 1; step <= lineup.length; step++) {
    const t = lineup[(at + step) % lineup.length];
    if (t && t.id !== taskId) return t;
  }
  return null;
}

function workView(input: FocusTimerInput, lineup: Task[]): FocusTimerWidgetView {
  const { run } = input;
  const task = timedTask(input);
  const next = task && task.workspaceId === input.workspaceId ? nextAfter(lineup, task.id) : null;
  const skipTo = next ? refOf(input, next) : null;
  return {
    state: run.running ? "running" : "paused",
    word: run.running ? "Focus" : "Paused",
    clock: formatFocusClock(run.timer === "off" ? run.sessionSeconds : run.bigClock),
    progress: progressOf(run),
    sessions: sessionsOf(input),
    task,
    startOn: null,
    skipTo,
    line: null,
    detail: null,
    primary: run.running
      ? { action: "pause", label: "Pause" }
      : { action: "resume", label: "Resume" },
    secondary: run.running && skipTo ? { action: "skip", label: "Skip" } : null,
    lengths: lengthsOf(input.prefs),
  };
}

export function focusTimerView(input: FocusTimerInput): FocusTimerWidgetView {
  const lineup = upNext(input);
  if (!input.run.active) return idleView(input, lineup);
  if (input.run.phase === "break") return breakView(input);
  return workView(input, lineup);
}
