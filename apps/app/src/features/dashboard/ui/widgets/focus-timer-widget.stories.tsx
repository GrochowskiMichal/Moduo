import type { Meta, StoryObj } from "@storybook/react";

import { type FocusTimerRun, focusTimerView } from "@/features/focus/home";
import { makeTask } from "@/features/tasks/helpers";
import type { Task, TaskQueueEntry } from "@/features/tasks/model";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage } from "../../kit";
import { FocusTimerBody, type TimerActions } from "./focus-timer-widget";

// HW-11 — the Focus timer at the three sizes it offers, with the studio's
// data (studio-group1.js `timerW`, `CHECK`): running at 18:42 on "Send
// Northwind the revised scope", two of five steps done. Then each state:
// idle, paused, on a break, no task picked, Per task.
// e2e/tests/visual/home-fit.spec.ts runs the fit check over every tile here
// (FIT_STORIES).

const ME = "u-me";
const WS = "w1";

function task(id: string, title: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: WS, bucketId: "b1", title, position: id }),
    id,
    creatorId: ME,
    statusCategory: "todo",
    ...over,
  };
}

const step = (id: string, title: string, done: boolean): Task =>
  task(id, title, {
    parentId: "scope",
    ...(done ? { status: "done", statusCategory: "done" } : {}),
  });

const TASKS: Task[] = [
  task("scope", "Send Northwind the revised scope"),
  task("hiring", "Review the Q1 hiring plan comments"),
  step("s1", "Re-read Jonas's notes", true),
  step("s2", "Change the March milestone to draft", true),
  step("s3", "Move the review call to Thursday", false),
  step("s4", "Export the PDF", false),
  step("s5", "Send it", false),
];

const queue = (ids: string[]): TaskQueueEntry[] =>
  ids.map((taskId, i) => ({
    id: `${ME}:${taskId}`,
    workspaceId: WS,
    userId: ME,
    taskId,
    position: String(i),
    queuedAt: "2026-12-14T08:00:00Z",
    updatedAt: "2026-12-14T08:00:00Z",
  }));

const IDLE: FocusTimerRun = {
  active: false,
  running: false,
  timer: "pomodoro",
  phase: "work",
  longBreak: false,
  bigClock: 0,
  phaseSeconds: 0,
  sessionSeconds: 0,
  completedWork: 0,
  taskId: null,
  taskTitle: "",
  workspaceId: null,
};

const RUNNING: FocusTimerRun = {
  ...IDLE,
  active: true,
  running: true,
  phaseSeconds: 25 * 60,
  bigClock: 18 * 60 + 42,
  completedWork: 2,
  taskId: "scope",
  taskTitle: "Send Northwind the revised scope",
  workspaceId: WS,
};

const PREFS = {
  workMinutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  sessionsBeforeLongBreak: 4,
  autoStartNext: false,
};

function view(run: FocusTimerRun, ids: string[] = ["scope", "hiring"]) {
  return focusTimerView({
    run,
    prefs: PREFS,
    tasks: TASKS,
    buckets: [{ id: "b1", name: "Northwind" }],
    queue: queue(ids),
    userId: ME,
    workspaceId: WS,
  });
}

/** As the live tile: Start needs a task, Skip a next one. */
function actionsFor(v: ReturnType<typeof view>): TimerActions {
  return {
    run: () => {},
    enabled: (a) => (a === "start" ? v.startOn !== null : a === "skip" ? v.skipTo !== null : true),
  };
}

function Body({ size, run, ids }: { size: WidgetSize; run: FocusTimerRun; ids?: string[] }) {
  const v = view(run, ids);
  return <FocusTimerBody size={size} view={v} actions={actionsFor(v)} />;
}

const meta: Meta = {
  title: "Home fit/Focus timer",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{(s) => <Body size={s} run={RUNNING} />}</FitMatrix>
    </FitPage>
  ),
});

/** 1×1: the word, the digits, the bar and one control. */
export const Small = sizeStory("1x1");
/** 2×1: the digits, the task and its controls beside them. */
export const Medium = sizeStory("2x1");
/** 2×2: the digits, the task and its checklist. */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["1x1", "2x1", "2x2"];

const STATES: { name: string; run: FocusTimerRun; ids?: string[] }[] = [
  { name: "idle", run: IDLE },
  { name: "paused", run: { ...RUNNING, running: false, bigClock: 12 * 60 + 5 } },
  { name: "break", run: { ...RUNNING, phase: "break", phaseSeconds: 300, bigClock: 250 } },
  { name: "no task", run: IDLE, ids: [] },
  { name: "per task", run: { ...RUNNING, timer: "per_task", phaseSeconds: 0, bigClock: 4321 } },
];

/** Ready, paused, on a break, no task picked and Per task, at every size. */
export const States: Story = {
  render: () => (
    <FitPage>
      {STATES.map((s) => (
        <FitMatrix key={s.name} sizes={ALL} densities={["comfortable"]}>
          {(size) => <Body size={size} run={s.run} ids={s.ids} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
