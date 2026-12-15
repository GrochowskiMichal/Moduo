// HW-11 · the Focus timer widget's view (specs/home-widgets.md HW-11, W10,
// AC4): the pure shaper turns the shared Focus run, the person's lengths and
// their Up next into exactly what the studio's `timerW` frames show: idle,
// running, paused, on a break, or no task picked; the timed task and its
// checklist; the controls.

import { describe, expect, it } from "@rstest/core";

import { makeTask } from "@/features/tasks/helpers";
import type { Task, TaskQueueEntry } from "@/features/tasks/model";

import { type FocusTimerInput, type FocusTimerRun, focusTimerView } from "./home";

const ME = "u-me";
const WS = "w1";

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: WS, bucketId: "b1", title: id, position: id }),
    id,
    creatorId: ME,
    statusCategory: "todo",
    ...over,
  };
}

function entry(taskId: string, position: string, userId = ME): TaskQueueEntry {
  return {
    id: `${userId}:${taskId}`,
    workspaceId: WS,
    userId,
    taskId,
    position,
    queuedAt: "2026-12-14T08:00:00Z",
    updatedAt: "2026-12-14T08:00:00Z",
  };
}

const IDLE: FocusTimerRun = {
  active: false,
  running: false,
  timer: "per_task",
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

const PREFS = {
  workMinutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  sessionsBeforeLongBreak: 4,
  autoStartNext: false,
};

const SCOPE = task("scope", { title: "Send Northwind the revised scope" });
const HIRING = task("hiring", { title: "Review the Q1 hiring plan comments" });
const STEPS = [
  task("s1", {
    title: "Re-read Jonas's notes",
    parentId: "scope",
    position: "a",
    status: "done",
    statusCategory: "done",
  }),
  task("s2", {
    title: "Change the March milestone to draft",
    parentId: "scope",
    position: "b",
    status: "done",
    statusCategory: "done",
  }),
  task("s3", { title: "Move the review call to Thursday", parentId: "scope", position: "c" }),
  task("s4", { title: "Export the PDF", parentId: "scope", position: "d" }),
  task("s5", { title: "Send it", parentId: "scope", position: "e" }),
];

function input(over: Partial<FocusTimerInput> = {}): FocusTimerInput {
  return {
    run: IDLE,
    prefs: PREFS,
    tasks: [SCOPE, HIRING, ...STEPS],
    buckets: [{ id: "b1", name: "Northwind" }],
    queue: [entry("scope", "a"), entry("hiring", "b")],
    userId: ME,
    workspaceId: WS,
    ...over,
  };
}

const running = (over: Partial<FocusTimerRun> = {}): FocusTimerRun => ({
  ...IDLE,
  active: true,
  running: true,
  timer: "pomodoro",
  phaseSeconds: 25 * 60,
  bigClock: 18 * 60 + 42,
  completedWork: 2,
  taskId: "scope",
  taskTitle: "Send Northwind the revised scope",
  workspaceId: WS,
  ...over,
});

describe("widget view", () => {
  it("idle: Ready, the work length, Start on Up next's head with its checklist", () => {
    const v = focusTimerView(input());
    expect(v.state).toBe("idle");
    expect(v.word).toBe("Ready");
    expect(v.clock).toBe("25:00");
    expect(v.progress).toBe(0);
    expect(v.sessions).toEqual({ total: 4, done: 0, current: null });
    expect(v.primary).toEqual({ action: "start", label: "Start" });
    expect(v.secondary).toBeNull();
    expect(v.startOn).toEqual({
      id: "scope",
      title: "Send Northwind the revised scope",
      bucketName: "Northwind",
      workspaceId: WS,
    });
    expect(v.task?.title).toBe("Send Northwind the revised scope");
    expect(v.task?.project).toBe("Northwind");
    expect(v.task?.steps.map((s) => [s.title, s.done])).toEqual([
      ["Re-read Jonas's notes", true],
      ["Change the March milestone to draft", true],
      ["Move the review call to Thursday", false],
      ["Export the PDF", false],
      ["Send it", false],
    ]);
    expect(v.task?.stepsLabel).toBe("2 of 5 steps");
    expect(v.lengths).toBe("25 min focus, 5 min break, a long break every 4");
  });

  it("no task picked: nothing open in my Up next", () => {
    const v = focusTimerView(
      input({ queue: [entry("scope", "a", "u-other")], tasks: [SCOPE, HIRING] }),
    );
    expect(v.state).toBe("notask");
    expect(v.word).toBe("Ready");
    expect(v.task).toBeNull();
    expect(v.startOn).toBeNull();
    expect(v.primary).toEqual({ action: "start", label: "Start" });
    expect(v.line).toBe("No task picked");
  });

  it("a finished or deleted head is passed over", () => {
    const done: Task = { ...SCOPE, status: "done", statusCategory: "done" };
    expect(focusTimerView(input({ tasks: [done, HIRING] })).startOn?.id).toBe("hiring");
    const deleted: Task = { ...SCOPE, deletedAt: "2026-12-14T09:00:00Z" };
    expect(focusTimerView(input({ tasks: [deleted, HIRING] })).startOn?.id).toBe("hiring");
  });

  it("running a Pomodoro: Focus, the countdown, progress, sessions, Pause and Skip to the next", () => {
    const v = focusTimerView(input({ run: running() }));
    expect(v.state).toBe("running");
    expect(v.word).toBe("Focus");
    expect(v.clock).toBe("18:42");
    expect(v.progress).toBeCloseTo(25.2, 1);
    expect(v.sessions).toEqual({ total: 4, done: 2, current: 2 });
    expect(v.primary).toEqual({ action: "pause", label: "Pause" });
    expect(v.secondary).toEqual({ action: "skip", label: "Skip" });
    expect(v.skipTo?.id).toBe("hiring");
    expect(v.task?.id).toBe("scope");
    expect(v.task?.stepsLabel).toBe("2 of 5 steps");
  });

  it("Skip walks the whole of Up next, wrapping to the head", () => {
    const third: Task = { ...HIRING, id: "third", title: "Draft the invoice" };
    const tasks = [SCOPE, HIRING, third];
    const queue = [entry("scope", "a"), entry("hiring", "b"), entry("third", "c")];
    const on = (taskId: string) =>
      focusTimerView(input({ tasks, queue, run: running({ taskId }) })).skipTo?.id;
    expect(on("scope")).toBe("hiring");
    expect(on("hiring")).toBe("third");
    expect(on("third")).toBe("scope");
    // A timed task that isn't in Up next skips to its head.
    expect(on("elsewhere")).toBe("scope");
  });

  it("a round longer than eight blocks keeps its own length", () => {
    const v = focusTimerView(
      input({
        prefs: { ...PREFS, sessionsBeforeLongBreak: 12 },
        run: running({ completedWork: 9 }),
      }),
    );
    expect(v.sessions).toEqual({ total: 12, done: 9, current: 9 });
    expect(v.lengths).toBe("25 min focus, 5 min break, a long break every 12");
  });

  it("running with nothing after it in Up next: no Skip", () => {
    const v = focusTimerView(input({ run: running(), queue: [entry("scope", "a")] }));
    expect(v.secondary).toBeNull();
    expect(v.skipTo).toBeNull();
  });

  it("paused: Paused and Resume", () => {
    const v = focusTimerView(input({ run: running({ running: false, bigClock: 12 * 60 + 5 }) }));
    expect(v.state).toBe("paused");
    expect(v.word).toBe("Paused");
    expect(v.clock).toBe("12:05");
    expect(v.primary).toEqual({ action: "resume", label: "Resume" });
    expect(v.secondary).toBeNull();
  });

  it("on a break: Break, its length, Skip break, no task", () => {
    const v = focusTimerView(
      input({ run: running({ phase: "break", phaseSeconds: 5 * 60, bigClock: 4 * 60 + 10 }) }),
    );
    expect(v.state).toBe("break");
    expect(v.word).toBe("Break");
    expect(v.clock).toBe("4:10");
    expect(v.progress).toBeCloseTo(16.7, 1);
    // The studio marks the next block on a break.
    expect(v.sessions).toEqual({ total: 4, done: 2, current: 2 });
    expect(v.task).toBeNull();
    expect(v.line).toBe("Break: 5 minutes");
    expect(v.detail).toBe("Break: 5 minutes. The next session starts on your click.");
    expect(v.primary).toEqual({ action: "skipBreak", label: "Skip break" });
  });

  it("a long break after the last block of a round fills every dot", () => {
    const v = focusTimerView(
      input({
        run: running({
          phase: "break",
          longBreak: true,
          completedWork: 4,
          phaseSeconds: 15 * 60,
          bigClock: 600,
        }),
      }),
    );
    expect(v.word).toBe("Long break");
    expect(v.sessions).toEqual({ total: 4, done: 4, current: null });
    expect(v.line).toBe("Long break: 15 minutes");
  });

  it("a waiting break offers Resume and Skip break", () => {
    const v = focusTimerView(
      input({ run: running({ phase: "break", running: false, phaseSeconds: 300, bigClock: 300 }) }),
    );
    expect(v.primary).toEqual({ action: "resume", label: "Resume" });
    expect(v.secondary).toEqual({ action: "skipBreak", label: "Skip break" });
  });

  it("Per task counts up with no bar and no dots; Off shows the session's time", () => {
    const perTask = focusTimerView(
      input({ run: running({ timer: "per_task", phaseSeconds: 0, bigClock: 754 }) }),
    );
    expect(perTask.clock).toBe("12:34");
    expect(perTask.progress).toBeNull();
    expect(perTask.sessions).toBeNull();
    const off = focusTimerView(
      input({ run: running({ timer: "off", phaseSeconds: 0, bigClock: 0, sessionSeconds: 3725 }) }),
    );
    expect(off.clock).toBe("1:02:05");
    expect(off.progress).toBeNull();
  });

  it("a run in another workspace keeps its title and has no checklist", () => {
    const v = focusTimerView(
      input({
        run: running({ workspaceId: "w2", taskId: "elsewhere", taskTitle: "Write the brief" }),
      }),
    );
    expect(v.task).toEqual({
      id: "elsewhere",
      title: "Write the brief",
      workspaceId: "w2",
      project: null,
      steps: [],
      stepsLabel: null,
    });
    expect(v.skipTo).toBeNull();
  });

  it("no full stop, no middle dot, no emoji in any line", () => {
    const empty = focusTimerView(input({ queue: [] }));
    expect(empty.detail).toBe("No task picked. Pick one in Focus to start it here");
    const views = [
      focusTimerView(input()),
      empty,
      focusTimerView(input({ run: running() })),
      focusTimerView(input({ run: running({ running: false }) })),
      focusTimerView(input({ run: running({ phase: "break", phaseSeconds: 300, bigClock: 250 }) })),
    ];
    for (const v of views) {
      const lines = [v.word, v.clock, v.line ?? "", v.lengths, v.task?.stepsLabel ?? ""];
      for (const text of [...lines, v.primary.label, v.secondary?.label ?? ""]) {
        expect(text).not.toMatch(/·|\.$|\p{Extended_Pictographic}/u);
      }
      // The empty state never ends in a full stop; a break's sentence is the studio's.
      if (v.state !== "break") expect(v.detail ?? "").not.toMatch(/·|\.$/u);
    }
  });
});
