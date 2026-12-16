// TV-H1 · Home's Tasks widgets (specs/tasks-v3.md §18, AC4.5; decision 12;
// Chat's CH70): the Tasks widget's Focus/Open rows, call 87's subtask rule
// shared with the module, the time widget's week, the Team widget's load
// rows (ownership, never time or runs per person) and the Upcoming widget's
// days (HW-50, `home-upcoming.ts`).

import { describe, expect, it } from "@rstest/core";

import { formatDate, formatTime } from "../../lib/time-format";
import { makeTask } from "./helpers";
import {
  DEADLINE_HORIZON_DAYS,
  deadlinesForHome,
  deadlineUnit,
  deadlineWhen,
  focusOrOpen,
  focusRows,
  lastSevenDays,
  loadLine,
  spokenDuration,
  subtasksToFinish,
  teamLoad,
  type TeamPerson,
  timeByProject,
} from "./home";
import { upcomingDays } from "./home-upcoming";
import {
  keepGotIt,
  waitingAge,
  type WaitingMail,
  waitingOnForHome,
  type WaitingOnItem,
} from "./home-waiting";
import type { Bucket, Task, TaskQueueEntry, TaskWaitingEntry, TimeReportRow } from "./model";
import { upcomingGroupOf } from "./upcoming";

const ME = "u-me";
const MIKE = "u-mike";
const OLA = "u-ola";
// Wednesday, Oct 14 2026, 10:00 local.
const NOW = new Date(2026, 9, 14, 10, 0, 0);
const at = (day: number) => new Date(2026, 9, day).toISOString();

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: "w1", bucketId: "b1", title: id, position: id }),
    id,
    creatorId: ME,
    statusCategory: "todo",
    ...over,
  };
}

function entry(userId: string, taskId: string, position: string): TaskQueueEntry {
  return {
    id: `${userId}:${taskId}`,
    workspaceId: "w1",
    userId,
    taskId,
    position,
    queuedAt: "2026-10-14T08:00:00Z",
    updatedAt: "2026-10-14T08:00:00Z",
  };
}

describe("the Tasks widget: Focus, else Open", () => {
  const tasks = [
    task("t1", { position: "0000000003" }),
    task("t2", { position: "0000000001" }),
    task("t3", { position: "0000000002", status: "done", statusCategory: "done" }),
    task("t4", { position: "0000000004", bucketId: "b2" }),
    task("parked", { position: "0000000005", statusCategory: "backlog" }),
  ];

  it("is my line-up's open tasks in order, headed Focus, not someone else's", () => {
    const queue = [
      entry(ME, "t1", "2"),
      entry(ME, "t3", "1"),
      entry(ME, "t2", "3"),
      entry(MIKE, "t4", "1"),
    ];
    const out = focusOrOpen({ tasks, queue, userId: ME });
    expect(out.heading).toBe("Focus");
    expect(out.rows.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(out.nowId).toBe("t1");
  });

  it("puts the task a session is on first, as Focus's Now does", () => {
    const queue = [entry(ME, "t1", "1"), entry(ME, "t2", "2")];
    const out = focusOrOpen({ tasks, queue, userId: ME, sessionTaskId: "t2" });
    expect(out.rows.map((t) => t.id)).toEqual(["t2", "t1"]);
    expect(out.nowId).toBe("t2");
  });

  it("falls back to the open tasks in list order, headed Open, without Backlog", () => {
    const out = focusOrOpen({ tasks, queue: [entry(MIKE, "t1", "1")], userId: ME });
    expect(out.heading).toBe("Open");
    expect(out.rows.map((t) => t.id)).toEqual(["t2", "t1", "t4"]);
  });

  it("leaves another team's unclaimed work out of Open (Upcoming's rule)", () => {
    const theirs = task("theirs", { assigneeId: null, teamId: "dev", position: "0000000000" });
    const ours = task("ours", { assigneeId: null, teamId: "design", position: "0000000006" });
    const out = focusOrOpen({
      tasks: [...tasks, theirs, ours],
      queue: [],
      userId: ME,
      myTeams: new Set(["design"]),
    });
    expect(out.rows.map((t) => t.id)).toEqual(["t2", "t1", "t4", "ours"]);
  });

  it("keeps to the widget's projects", () => {
    const queue = [entry(ME, "t4", "1")];
    expect(focusOrOpen({ tasks, queue, userId: ME, projectIds: ["b1"] }).heading).toBe("Open");
    expect(
      focusOrOpen({ tasks, queue, userId: ME, projectIds: ["b2"] }).rows.map((t) => t.id),
    ).toEqual(["t4"]);
  });
});

describe("call 87: the subtasks a finishing parent takes along", () => {
  const parent = task("p");
  const open = task("s1", { parentId: "p" });
  const parked = task("s2", { parentId: "p", statusCategory: "backlog" });
  const done = task("s3", { parentId: "p", status: "done", statusCategory: "done" });
  const wont = task("s4", { parentId: "p", status: "archived", statusCategory: "wont_do" });
  const saving = task("tmp-s5", { parentId: "p" });
  const gone = task("s6", { parentId: "p", deletedAt: "2026-10-13T00:00:00Z" });
  const all = [parent, open, parked, done, wont, saving, gone];

  it("finishes the open ones, Backlog included, never closed, unsaved or deleted ones", () => {
    expect(subtasksToFinish(parent, all).map((t) => t.id)).toEqual(["s1", "s2"]);
  });

  it("takes nothing for a subtask, a repeating parent or a parent already finished", () => {
    expect(subtasksToFinish(open, all)).toEqual([]);
    expect(
      subtasksToFinish(
        { ...parent, recurrence: { rrule: "FREQ=DAILY", dtstart: null, nextOccurrence: null } },
        all,
      ),
    ).toEqual([]);
    expect(subtasksToFinish({ ...parent, status: "done", statusCategory: "done" }, all)).toEqual(
      [],
    );
  });
});

function row(over: Partial<TimeReportRow>): TimeReportRow {
  return {
    entryId: Math.random().toString(36),
    taskId: "t1",
    taskTitle: "Homepage",
    projectId: "b1",
    projectName: "Acme",
    projectIsInbox: false,
    userId: ME,
    isMine: true,
    day: "2026-10-14",
    seconds: 600,
    kind: "manual",
    reason: null,
    note: null,
    ...over,
  };
}

// HW-43 (H76 a): the Time widget counts the last 7 days, by project and day.
describe("week time: your tracked time over the last 7 days, by project", () => {
  const DAYS = lastSevenDays("2026-10-14");

  it("is the 7 days ending today, oldest first, across a month's end", () => {
    expect(DAYS).toEqual([
      "2026-10-08",
      "2026-10-09",
      "2026-10-10",
      "2026-10-11",
      "2026-10-12",
      "2026-10-13",
      "2026-10-14",
    ]);
    expect(lastSevenDays("2026-11-02")[0]).toBe("2026-10-27");
  });

  it("sums your own entries per project, most first, with each day's share", () => {
    const week = timeByProject(
      [
        row({ taskId: "t1", seconds: 1800, day: "2026-10-12" }),
        row({ taskId: "t1", seconds: 600 }),
        row({ taskId: "t3", seconds: 600, day: "2026-10-08" }),
        row({
          taskId: "t2",
          taskTitle: "Logo",
          projectId: "b2",
          projectName: "Northwind",
          seconds: 3600,
          day: "2026-10-13",
        }),
      ],
      DAYS,
    );
    expect(week.totalSeconds).toBe(6600);
    expect(week.projects.map((p) => [p.name, p.seconds])).toEqual([
      ["Northwind", 3600],
      ["Acme", 3000],
    ]);
    expect(week.projects[1].days).toEqual([600, 0, 0, 0, 1800, 0, 600]);
    expect(week.days.map((d) => d.label)).toEqual([
      "Thu",
      "Fri",
      "Sat",
      "Sun",
      "Mon",
      "Tue",
      "Wed",
    ]);
    expect(week.days.map((d) => d.seconds)).toEqual([600, 0, 0, 0, 1800, 3600, 600]);
  });

  it("leaves out days outside the 7, and a teammate's time even for the owner", () => {
    const week = timeByProject(
      [
        row({ seconds: 600 }),
        row({ seconds: 900, day: "2026-10-07" }),
        row({ userId: MIKE, isMine: false, seconds: 7200 }),
      ],
      DAYS,
    );
    expect(week.totalSeconds).toBe(600);
  });

  it("nets a give-back out on its task's day, never below zero, and every sum agrees", () => {
    const week = timeByProject(
      [
        row({ taskId: "t1", seconds: 600 }),
        row({ taskId: "t1", seconds: -900, kind: "adjustment", reason: "give_back" }),
        row({ taskId: "t4", seconds: 1200 }),
        row({ taskId: "t2", seconds: 300, day: "2026-10-12" }),
      ],
      DAYS,
    );
    // t1's day nets to zero and drops; t4's time that day is untouched by it.
    expect(week.totalSeconds).toBe(1500);
    expect(week.days.map((d) => d.seconds)).toEqual([0, 0, 0, 0, 300, 0, 1200]);
    const byDays = week.days.reduce((s, d) => s + d.seconds, 0);
    const byProjects = week.projects.reduce((s, p) => s + p.seconds, 0);
    expect(byDays).toBe(week.totalSeconds);
    expect(byProjects).toBe(week.totalSeconds);
  });

  it("nets a give-back dated the next day against its task, latest days first", () => {
    const week = timeByProject(
      [
        // A Focus run past midnight: its time on the 12th, its give-back on the 13th.
        row({ taskId: "t5", seconds: 3000, day: "2026-10-12" }),
        row({ taskId: "t5", seconds: -1200, day: "2026-10-13", kind: "adjustment" }),
        // Owed 900: 600 from the 13th first, then 300 from the 10th.
        row({ taskId: "t6", seconds: 600, day: "2026-10-10" }),
        row({ taskId: "t6", seconds: 600, day: "2026-10-13" }),
        row({ taskId: "t6", seconds: -900, day: "2026-10-14", kind: "adjustment" }),
      ],
      DAYS,
    );
    expect(week.days.map((d) => d.seconds)).toEqual([0, 0, 300, 0, 1800, 0, 0]);
    expect(week.totalSeconds).toBe(2100);
  });

  it("names the Inbox, and folds every project you can't see into one row (last on a tie)", () => {
    const week = timeByProject(
      [
        row({ taskId: "a", projectId: "in", projectIsInbox: true, projectName: null }),
        row({ taskId: "b", projectId: "h1", projectName: null }),
        row({ taskId: "c", projectId: "h2", projectName: null }),
        row({ taskId: "d", projectId: "b9", projectName: "Zeta", seconds: 1200 }),
      ],
      DAYS,
    );
    expect(week.projects.map((p) => [p.key, p.name, p.seconds])).toEqual([
      ["b9", "Zeta", 1200],
      ["private", null, 1200],
      ["in", "Inbox", 600],
    ]);
  });

  it("nothing tracked is no projects and a zero total", () => {
    const week = timeByProject([], DAYS);
    expect(week.projects).toEqual([]);
    expect(week.totalSeconds).toBe(0);
    expect(week.days).toHaveLength(7);
  });
});

const people: TeamPerson[] = [
  { userId: OLA, name: "Ola", avatarUrl: null, canTakeTasks: true },
  { userId: ME, name: "Maciej", avatarUrl: null, canTakeTasks: true },
  { userId: MIKE, name: "Mike", avatarUrl: null, canTakeTasks: true },
  { userId: "u-viewer", name: "Vic", avatarUrl: null, canTakeTasks: false },
];

describe("the Team widget's load (AC4.5, decision 12)", () => {
  const tasks = [
    task("q1", { assigneeId: MIKE, estimateMinutes: 60 }),
    task("q2", {
      assigneeId: MIKE,
      estimateMinutes: 30,
      statusCategory: "in_progress",
      status: "in_progress",
    }),
    task("w1", { assigneeId: MIKE }),
    task("due-thu", { assigneeId: MIKE, dueOn: "2026-10-15" }),
    task("late", { assigneeId: MIKE, dueOn: "2026-10-01" }),
    task("next-week", { assigneeId: MIKE, dueOn: "2026-10-20" }),
    task("parked", { assigneeId: MIKE, statusCategory: "backlog", dueOn: "2026-10-15" }),
    task("done", { assigneeId: MIKE, status: "done", statusCategory: "done", dueOn: "2026-10-15" }),
    task("mine", { assigneeId: ME, estimateMinutes: 45 }),
    task("unclaimed", { assigneeId: null, teamId: "design" }),
    task("claimed", { assigneeId: OLA, teamId: "design" }),
  ];
  const queue = [
    entry(MIKE, "q1", "1"),
    entry(MIKE, "q2", "2"),
    entry(MIKE, "done", "3"),
    // A lined-up task this reader can't see isn't in their copy: it counts for nothing.
    entry(MIKE, "hidden", "4"),
    entry(ME, "mine", "1"),
  ];
  const base = {
    tasks,
    queue,
    waitingTaskIds: new Set(["w1", "parked"]),
    people,
    teamMembers: [{ teamId: "design", userId: OLA }],
    teamIds: ["design", "dev"],
    me: ME,
    weekEnd: "2026-10-18",
  };

  it("lists one row per person who can take tasks, me first, then by name", () => {
    const { rows } = teamLoad(base);
    expect(rows.map((r) => r.userId)).toEqual([ME, MIKE, OLA]);
    expect(rows[0]?.isMe).toBe(true);
  });

  it("counts Focus and its estimates, in progress, waiting and due this week, open work only", () => {
    const mike = teamLoad(base).rows.find((r) => r.userId === MIKE);
    expect(mike).toMatchObject({
      focus: 2,
      focusMinutes: 90,
      inProgress: 1,
      waiting: 1,
      dueThisWeek: 2,
    });
  });

  it("says nothing about runs or tracked time per person", () => {
    const mike = teamLoad(base).rows.find((r) => r.userId === MIKE) ?? {};
    expect(Object.keys(mike).sort()).toEqual(
      [
        "avatarUrl",
        "dueThisWeek",
        "focus",
        "focusMinutes",
        "inProgress",
        "isMe",
        "name",
        "userId",
        "waiting",
      ].sort(),
    );
  });

  it("lists someone who can only view when they still have load", () => {
    const withViewerLoad = teamLoad({
      ...base,
      tasks: [...tasks, task("v", { assigneeId: "u-viewer", dueOn: "2026-10-15" })],
    });
    expect(withViewerLoad.rows.map((r) => r.userId)).toContain("u-viewer");
    expect(teamLoad(base).rows.map((r) => r.userId)).not.toContain("u-viewer");
  });

  it("narrows to one team, with its unclaimed work; an unknown team is everyone", () => {
    const design = teamLoad({ ...base, teamId: "design" });
    expect(design.rows.map((r) => r.userId)).toEqual([OLA]);
    expect(design.unclaimed).toEqual([{ teamId: "design", count: 1 }]);
    expect(teamLoad({ ...base, teamId: "gone" }).rows).toHaveLength(3);
    expect(teamLoad(base).unclaimed).toEqual([{ teamId: "design", count: 1 }]);
  });

  it("reads as one quiet line, zeros left out", () => {
    const fmt = (m: number) => `${m}m`;
    const mike = teamLoad(base).rows.find((r) => r.userId === MIKE);
    const ola = teamLoad(base).rows.find((r) => r.userId === OLA);
    expect(mike && loadLine(mike, fmt)).toBe(
      "Focus 2 · ~90m · 1 in progress · 1 waiting · 2 due this week",
    );
    expect(ola && loadLine(ola, fmt)).toBe("Nothing lined up");
  });
});

// HW-50 · Upcoming (W48): scheduled and due tasks for the next days, by day.
describe("upcoming", () => {
  // Monday 14 December 2026, 10:40 (the studio's sample day).
  const MON = new Date(2026, 11, 14, 10, 40, 0);
  const day = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m).toISOString();
  const coverage = { me: ME, myTeams: new Set<string>() };
  const buckets = [
    { id: "b1", name: "Northwind", color: "blue" },
    { id: "b2", name: "Admin", color: null },
  ] as unknown as Bucket[];
  const days = (tasks: Task[], over: Partial<Parameters<typeof upcomingDays>[0]> = {}) =>
    upcomingDays({ tasks, buckets, coverage, now: MON, ...over });

  it("is the days with work in them, in order, open tasks in Upcoming's coverage only", () => {
    const tasks = [
      task("late", { assigneeId: ME, dueDate: day(12), bucketId: "b2" }),
      task("today", { assigneeId: ME, dueDate: day(14) }),
      task("wed", { assigneeId: ME, dueDate: day(16) }),
      task("later", { assigneeId: ME, dueDate: day(28) }),
      task("doneWed", { assigneeId: ME, dueDate: day(16), statusCategory: "done", status: "done" }),
      task("mike", { assigneeId: MIKE, dueDate: day(15) }),
      task("undated", { assigneeId: ME }),
    ];
    const shaped = days(tasks);
    expect(shaped.map((d) => [d.key, d.rows.map((r) => r.task.id)])).toEqual([
      ["earlier", ["late"]],
      ["today", ["today"]],
      ["day2", ["wed"]],
      ["later", ["later"]],
    ]);
    expect(shaped.map((d) => d.late)).toEqual([true, false, false, false]);
  });

  it("names the days Earlier, Today, Tomorrow, the weekday with its date, then Later", () => {
    const tasks = [12, 14, 15, 16, 20, 28].map((d) =>
      task(`d${d}`, { assigneeId: ME, dueDate: day(d) }),
    );
    const labels = days(tasks).map((d) => d.label);
    expect(labels[0]).toBe("Earlier");
    expect(labels[1]).toBe("Today");
    expect(labels[2]).toBe("Tomorrow");
    expect(labels[3]).toMatch(/^Wed /);
    expect(labels[3]).toContain("16");
    expect(labels[4]).toMatch(/^Sun /);
    expect(labels[5]).toBe("Later");
    for (const label of labels) expect(label).not.toContain("·");
  });

  it("groups the next 7 days exactly as Tasks' Upcoming does (one rule, not a fork)", () => {
    const tasks = Array.from({ length: 24 }, (_, i) =>
      task(`t${i}`, { assigneeId: ME, dueDate: day(10 + i) }),
    );
    const shaped = days(tasks);
    expect(shaped.flatMap((d) => d.rows)).toHaveLength(24);
    for (const d of shaped) {
      for (const r of d.rows) expect(upcomingGroupOf(r.task, MON)).toBe(d.key);
    }
  });

  it("gives each of 14 days its own group when asked, the rest stays Later", () => {
    const tasks = [
      task("in10", { assigneeId: ME, dueDate: day(24) }),
      task("in20", { assigneeId: ME, dueDate: day(34) }),
    ];
    expect(days(tasks).map((d) => d.key)).toEqual(["later"]);
    expect(days(tasks, { span: 14 }).map((d) => d.key)).toEqual(["day10", "later"]);
  });

  it("says when: the time inside a day, days late in Earlier, the date in Later", () => {
    const tasks = [
      task("late", { assigneeId: ME, dueDate: day(12) }),
      task("oneLate", { assigneeId: ME, dueDate: day(13) }),
      task("session", { assigneeId: ME, scheduledAt: day(14, 14, 0), durationMinutes: 45 }),
      task("untimed", { assigneeId: ME, dueDate: day(14) }),
      task("tomorrow", { assigneeId: ME, scheduledAt: day(15, 10, 0) }),
      task("later", { assigneeId: ME, dueDate: day(28) }),
    ];
    const rows = new Map(days(tasks).flatMap((d) => d.rows.map((r) => [r.task.id, r])));
    expect(rows.get("late")).toMatchObject({ when: "2 days", late: true });
    expect(rows.get("oneLate")).toMatchObject({ when: "1 day", late: true });
    expect(rows.get("session")?.when).toBe(formatTime(new Date(2026, 11, 14, 14, 0)));
    expect(rows.get("session")?.late).toBe(false);
    expect(rows.get("untimed")?.when).toBeNull();
    expect(rows.get("tomorrow")?.when).toBe(formatTime(new Date(2026, 11, 15, 10, 0)));
    expect(rows.get("later")?.when).toBe(formatDate(new Date(2026, 11, 28), MON));
  });

  it("puts timed work first in a day, and carries the project and the estimate", () => {
    const tasks = [
      task("untimed", { assigneeId: ME, dueDate: day(14), estimateMinutes: 30 }),
      task("timed", { assigneeId: ME, scheduledAt: day(14, 14, 0), bucketId: "b2" }),
      task("hidden", { assigneeId: ME, dueDate: day(14), bucketId: "gone" }),
    ];
    const today = days(tasks).find((d) => d.key === "today");
    expect(today?.rows.map((r) => r.task.id)).toEqual(["timed", "untimed", "hidden"]);
    expect(today?.rows[0]).toMatchObject({ project: "Admin", projectColor: null });
    expect(today?.rows[1]).toMatchObject({
      project: "Northwind",
      projectColor: "blue",
      estimate: "30 min",
    });
    expect(today?.rows[2]?.project).toBe("Private project");
  });

  it("keeps a task checked off here in its day, struck through (H27 a), late ones too", () => {
    const done = { assigneeId: ME, statusCategory: "done" as const, status: "done" };
    const tasks = [
      task("lateDone", { ...done, dueDate: day(12) }),
      task("todayDone", { ...done, dueDate: day(14) }),
      task("open", { assigneeId: ME, dueDate: day(14) }),
      task("otherDone", { ...done, dueDate: day(14) }),
    ];
    const checked = new Map([
      ["lateDone", 0],
      ["todayDone", 1],
    ]);
    const shaped = days(tasks, { checked });
    expect(shaped.map((d) => [d.key, d.rows.map((r) => [r.task.id, r.done])])).toEqual([
      ["earlier", [["lateDone", true]]],
      [
        "today",
        [
          ["todayDone", true],
          ["open", false],
        ],
      ],
    ]);
  });

  it("is nothing when nothing is due", () => {
    expect(days([])).toEqual([]);
    expect(days([task("undated", { assigneeId: ME })])).toEqual([]);
  });
});

// HW-14 · Deadlines (W05): the next due dates across projects, as days left.
describe("deadlines", () => {
  const TODAY = "2026-10-14";
  const coverage = { me: ME, myTeams: new Set<string>() };
  const names = new Map([
    ["b1", "Acme"],
    ["b2", "Northwind"],
  ]);
  const due = (id: string, dueOn: string, over: Partial<Task> = {}) =>
    task(id, { assigneeId: ME, dueOn, dueDate: null, ...over });

  it("lists open tasks by due day, late first, with the days left and the project's name", () => {
    const rows = deadlinesForHome({
      tasks: [
        due("in3", "2026-10-17", { bucketId: "b2" }),
        due("late2", "2026-10-12"),
        due("today", "2026-10-14"),
        due("tomorrow", "2026-10-15"),
      ],
      coverage,
      today: TODAY,
      projectNames: names,
    });
    expect(rows.map((r) => [r.taskId, r.daysLeft, r.project])).toEqual([
      ["late2", -2, "Acme"],
      ["today", 0, "Acme"],
      ["tomorrow", 1, "Acme"],
      ["in3", 3, "Northwind"],
    ]);
    expect(rows[0]).toMatchObject({ title: "late2", projectId: "b1", dueOn: "2026-10-12" });
  });

  it("reads the day from dueDate when a row has no dueOn", () => {
    const rows = deadlinesForHome({
      tasks: [task("old", { assigneeId: ME, dueOn: undefined, dueDate: at(20) })],
      coverage,
      today: TODAY,
      projectNames: names,
    });
    expect(rows.map((r) => [r.taskId, r.daysLeft])).toEqual([["old", 6]]);
  });

  it("counts calendar days, not hours, across a clock change", () => {
    // Europe's clocks go back on Oct 25 2026: still 31 days to Nov 14.
    const rows = deadlinesForHome({
      tasks: [due("nov", "2026-11-14")],
      coverage,
      today: TODAY,
      projectNames: names,
    });
    expect(rows).toEqual([]);
    const rows2 = deadlinesForHome({
      tasks: [due("nov", "2026-10-30")],
      coverage,
      today: TODAY,
      projectNames: names,
    });
    expect(rows2.map((r) => r.daysLeft)).toEqual([16]);
  });

  it("looks a month ahead: late work always, nothing past the horizon", () => {
    expect(DEADLINE_HORIZON_DAYS).toBe(30);
    const rows = deadlinesForHome({
      tasks: [due("edge", "2026-11-13"), due("past", "2026-11-14"), due("longLate", "2026-08-01")],
      coverage,
      today: TODAY,
      projectNames: names,
    });
    expect(rows.map((r) => r.taskId)).toEqual(["longLate", "edge"]);
  });

  it("leaves out finished, Backlog, deleted and undated tasks", () => {
    const rows = deadlinesForHome({
      tasks: [
        due("done", "2026-10-16", { status: "done", statusCategory: "done" }),
        due("wont", "2026-10-16", { status: "archived", statusCategory: "wont_do" }),
        due("backlog", "2026-10-16", { statusCategory: "backlog" }),
        due("gone", "2026-10-16", { deletedAt: "2026-10-13T00:00:00Z" }),
        task("undated", { assigneeId: ME, dueOn: null, dueDate: null }),
        due("open", "2026-10-16", { statusCategory: "in_progress", status: "in_progress" }),
      ],
      coverage,
      today: TODAY,
      projectNames: names,
    });
    expect(rows.map((r) => r.taskId)).toEqual(["open"]);
  });

  it("covers what Upcoming covers: mine and unassigned, not a teammate's or another team's", () => {
    const rows = deadlinesForHome({
      tasks: [
        due("mine", "2026-10-16"),
        due("unassigned", "2026-10-16", { assigneeId: null }),
        due("mike", "2026-10-16", { assigneeId: MIKE }),
        due("otherTeam", "2026-10-16", { assigneeId: null, teamId: "t-other" }),
      ],
      coverage,
      today: TODAY,
      projectNames: names,
    });
    expect(rows.map((r) => r.taskId)).toEqual(["mine", "unassigned"]);
  });

  it("orders one day by due time (untimed last), then title", () => {
    const rows = deadlinesForHome({
      tasks: [
        due("b", "2026-10-16"),
        due("a", "2026-10-16"),
        due("timed", "2026-10-16", { dueTime: "09:00" }),
      ],
      coverage,
      today: TODAY,
      projectNames: names,
    });
    expect(rows.map((r) => r.taskId)).toEqual(["timed", "a", "b"]);
  });

  it("names a project you can't see as nothing", () => {
    const rows = deadlinesForHome({
      tasks: [due("x", "2026-10-16", { bucketId: "b-hidden" })],
      coverage,
      today: TODAY,
      projectNames: names,
    });
    expect(rows[0].project).toBeNull();
  });

  it("says days left in words, a late one factually", () => {
    expect([-2, -1, 0, 1, 3, 21].map(deadlineWhen)).toEqual([
      "2 days late",
      "1 day late",
      "Today",
      "Tomorrow",
      "3 days",
      "21 days",
    ]);
  });

  it("gives the big number its word", () => {
    expect([-2, -1, 0, 1, 3].map(deadlineUnit)).toEqual([
      "days late",
      "day late",
      "due today",
      "day",
      "days",
    ]);
  });
});

describe("focus rows (HW-10, W09 Focus)", () => {
  it("writes estimates as the studio does", () => {
    expect([5, 45, 60, 90, 120].map(spokenDuration)).toEqual([
      "5 min",
      "45 min",
      "1 h",
      "1 h 30 min",
      "2 h",
    ]);
  });

  const bucket = (id: string, name: string, color: string | null = null): Bucket => ({
    id,
    workspaceId: "w1",
    ownerId: ME,
    name,
    isSystem: false,
    group: null,
    position: id,
    color,
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    deletedAt: null,
  });
  const buckets = [bucket("b1", "Northwind", "blue"), bucket("b2", "Operations")];
  const tasks = [
    task("t1", {
      title: "Send the scope",
      scheduledAt: new Date(2026, 9, 14, 14, 0).toISOString(),
    }),
    task("t2", { title: "Review the plan", dueDate: at(14), estimateMinutes: 30 }),
    task("t3", { title: "Book the venue", bucketId: "b2", dueDate: at(12) }),
    task("t4", { title: "Already done", status: "done", statusCategory: "done" }),
    task("t5", { title: "Hidden project", bucketId: "gone" }),
  ];
  const queue = [
    entry(ME, "t1", "1"),
    entry(ME, "t2", "2"),
    entry(ME, "t3", "3"),
    entry(ME, "t4", "4"),
    entry(ME, "t5", "5"),
    entry(MIKE, "t2", "0"),
  ];
  const rows = (over: Partial<Parameters<typeof focusRows>[0]> = {}) =>
    focusRows({ tasks, buckets, queue, userId: ME, now: NOW, ...over });

  it("is my line-up's open tasks in Focus's order, with project, date and estimate", () => {
    const out = rows();
    expect(out.map((r) => r.task.id)).toEqual(["t1", "t2", "t3", "t5"]);
    expect(out[0]).toMatchObject({ project: "Northwind", projectColor: "blue", done: false });
    expect(out[1]).toMatchObject({ when: "Today", estimate: "30 min", late: false });
    expect(out[3].project).toBe("Private project");
  });

  it("says a passed due date in words, without Tasks' dot", () => {
    const late = rows()[2];
    expect(late.late).toBe(true);
    expect(late.when).not.toContain("·");
    expect(late.when).not.toContain("late");
  });

  it("puts the task a session is on first", () => {
    expect(rows({ sessionTaskId: "t3" }).map((r) => r.task.id)).toEqual(["t3", "t1", "t2", "t5"]);
  });

  it("is empty when nothing is lined up, never another list", () => {
    expect(rows({ queue: [entry(MIKE, "t1", "1")] })).toEqual([]);
  });

  it("keeps to the widget's projects", () => {
    expect(rows({ projectIds: ["b2"] }).map((r) => r.task.id)).toEqual(["t3"]);
  });

  it("keeps a task checked off on Home in its place, struck through (H27 a)", () => {
    // Finishing t2 took it out of the line-up; it stays second, done.
    const finished = tasks.map((t) =>
      t.id === "t2" ? { ...t, status: "done" as const, statusCategory: "done" as const } : t,
    );
    const out = focusRows({
      tasks: finished,
      buckets,
      queue: queue.filter((e) => e.taskId !== "t2"),
      userId: ME,
      checked: new Map([["t2", 1]]),
      now: NOW,
    });
    expect(out.map((r) => [r.task.id, r.done])).toEqual([
      ["t1", false],
      ["t2", true],
      ["t3", false],
      ["t5", false],
    ]);
  });

  it("shows an unticked one open in its place until the line-up has it again", () => {
    const out = rows({
      queue: queue.filter((e) => e.taskId !== "t2"),
      checked: new Map([["t2", 1]]),
    });
    expect(out.map((r) => [r.task.id, r.done])).toEqual([
      ["t1", false],
      ["t2", false],
      ["t3", false],
      ["t5", false],
    ]);
    // Back in the line-up: its line-up place, once.
    expect(rows({ checked: new Map([["t2", 3]]) }).map((r) => r.task.id)).toEqual([
      "t1",
      "t2",
      "t3",
      "t5",
    ]);
  });
});

describe("waiting on (HW-20, W14)", () => {
  const NOW_MS = Date.parse("2026-10-14T10:00:00Z");
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const ago = (ms: number) => new Date(NOW_MS - ms).toISOString();
  const NAMES: Record<string, string> = { [MIKE]: "Mike Grochowski", [OLA]: "Ola Wrona" };
  const personName = (id: string) => NAMES[id] ?? null;
  const projectNames = new Map([["b1", "Website relaunch"]]);

  function wait(
    id: string,
    taskId: string,
    over: Partial<TaskWaitingEntry> = {},
  ): TaskWaitingEntry {
    return {
      id,
      workspaceId: "w1",
      taskId,
      kind: "person",
      ref: MIKE,
      label: null,
      since: ago(2 * DAY),
      createdBy: ME,
      updatedAt: ago(2 * DAY),
      ...over,
    };
  }
  const mail = (threadId: string, sinceMs: number, who = "Jonas Schmidt"): WaitingMail => ({
    threadId,
    subject: `Re: ${threadId}`,
    who,
    whoEmail: "jonas@example.com",
    sinceMs,
  });
  const shape = (over: Partial<Parameters<typeof waitingOnForHome>[0]> = {}) =>
    waitingOnForHome({
      tasks: [],
      waiting: [],
      me: ME,
      personName,
      projectNames,
      nowMs: NOW_MS,
      ...over,
    });

  it("lists my open tasks that wait on someone I put there, with who, what, where and since", () => {
    const rows = shape({
      tasks: [task("Homepage illustrations")],
      waiting: [wait("w1", "Homepage illustrations")],
    });
    expect(rows).toEqual<WaitingOnItem[]>([
      {
        key: "task:Homepage illustrations",
        kind: "task",
        id: "Homepage illustrations",
        what: "Homepage illustrations",
        who: "Mike Grochowski",
        whoId: MIKE,
        where: "Waiting on, Website relaunch",
        sinceMs: NOW_MS - 2 * DAY,
        entryIds: ["w1"],
      },
    ]);
  });

  it("keeps a wait someone else put on a task assigned to me, and leaves out others' waits on others' tasks", () => {
    const rows = shape({
      tasks: [task("mine", { assigneeId: ME }), task("theirs", { assigneeId: OLA })],
      waiting: [wait("w1", "mine", { createdBy: OLA }), wait("w2", "theirs", { createdBy: OLA })],
    });
    expect(rows.map((r) => r.id)).toEqual(["mine"]);
  });

  it("leaves out closed, deleted and unsaved tasks, and tasks with no wait", () => {
    const rows = shape({
      tasks: [
        task("done", { statusCategory: "done" }),
        task("gone", { deletedAt: ago(DAY) }),
        task("tmp-1"),
        task("plain"),
      ],
      waiting: [wait("w1", "done"), wait("w2", "gone"), wait("w3", "tmp-1")],
    });
    expect(rows).toEqual([]);
  });

  it("one row per task: every wait on it, oldest first, named in order, aged from the oldest", () => {
    const rows = shape({
      tasks: [task("t1")],
      waiting: [
        wait("w2", "t1", { ref: OLA, since: ago(1 * DAY) }),
        wait("w1", "t1", {
          kind: "text",
          ref: null,
          label: "  Legal sign-off ",
          since: ago(3 * DAY),
        }),
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].who).toBe("Legal sign-off, Ola Wrona");
    expect(rows[0].whoId).toBe(OLA);
    expect(rows[0].sinceMs).toBe(NOW_MS - 3 * DAY);
    expect(rows[0].entryIds).toEqual(["w1", "w2"]);
  });

  it("names waits it can't name in words: a former member, an email, an agent, empty text", () => {
    const who = (over: Partial<TaskWaitingEntry>) =>
      shape({ tasks: [task("t1")], waiting: [wait("w1", "t1", over)] })[0].who;
    expect(who({ ref: "u-left" })).toBe("A former member");
    expect(who({ kind: "email", ref: "thread-1" })).toBe("An email");
    expect(who({ kind: "agent", ref: "key-1" })).toBe("An agent");
    expect(who({ kind: "text", ref: null, label: "   " })).toBe("Something");
  });

  it("says only Waiting on when the project isn't one I can see", () => {
    const rows = shape({
      tasks: [task("t1", { bucketId: "hidden" })],
      waiting: [wait("w1", "t1")],
    });
    expect(rows[0].where).toBe("Waiting on");
  });

  it("adds mail I asked to be reminded about, oldest first across tasks and mail", () => {
    const rows = shape({
      tasks: [task("t1")],
      waiting: [wait("w1", "t1", { since: ago(2 * DAY) })],
      mail: [
        mail("scope", NOW_MS - 5 * DAY),
        mail("invoice", NOW_MS - 8 * DAY, "Łukasz Wiśniewski"),
      ],
    });
    expect(rows.map((r) => r.key)).toEqual(["mail:invoice", "mail:scope", "task:t1"]);
    expect(rows[0]).toEqual<WaitingOnItem>({
      key: "mail:invoice",
      kind: "mail",
      id: "invoice",
      what: "Re: invoice",
      who: "Łukasz Wiśniewski",
      whoId: "jonas@example.com",
      where: "Mail, sent by you",
      sinceMs: NOW_MS - 8 * DAY,
      entryIds: [],
    });
  });

  it("the widget's settings: leave tasks or mail out, and show only what has waited long enough", () => {
    const input = {
      tasks: [task("t1")],
      waiting: [wait("w1", "t1", { since: ago(2 * DAY) })],
      mail: [mail("old", NOW_MS - 5 * DAY), mail("new", NOW_MS - 4 * HOUR)],
    };
    expect(shape({ ...input, include: { mail: false } }).map((r) => r.kind)).toEqual(["task"]);
    expect(shape({ ...input, include: { tasks: false } }).map((r) => r.kind)).toEqual([
      "mail",
      "mail",
    ]);
    expect(shape({ ...input, minDays: 1 }).map((r) => r.key)).toEqual(["mail:old", "task:t1"]);
    expect(shape({ ...input, minDays: 3 }).map((r) => r.key)).toEqual(["mail:old"]);
  });

  it("shows nothing for nobody signed in", () => {
    expect(shape({ me: null, tasks: [task("t1")], waiting: [wait("w1", "t1")] })).toEqual([]);
  });

  it("says an age in words, hours under a day, days after", () => {
    expect(waitingAge(NOW_MS - 20_000, NOW_MS)).toBe("Just now");
    expect(waitingAge(NOW_MS - 20 * 60_000, NOW_MS)).toBe("20 min");
    expect(waitingAge(NOW_MS - HOUR, NOW_MS)).toBe("1 hour");
    expect(waitingAge(NOW_MS - 4 * HOUR, NOW_MS)).toBe("4 hours");
    expect(waitingAge(NOW_MS - DAY, NOW_MS)).toBe("1 day");
    expect(waitingAge(NOW_MS - 8 * DAY - 5 * HOUR, NOW_MS)).toBe("8 days");
    // A clock a little ahead never says a negative age.
    expect(waitingAge(NOW_MS + 60_000, NOW_MS)).toBe("Just now");
  });

  it("Got it keeps the row in its place, struck through, until you leave (H27 a)", () => {
    const a = shape({ tasks: [task("a")], waiting: [wait("w1", "a", { since: ago(3 * DAY) })] })[0];
    const b = shape({ tasks: [task("b")], waiting: [wait("w2", "b", { since: ago(2 * DAY) })] })[0];
    const c = shape({ tasks: [task("c")], waiting: [wait("w3", "c", { since: ago(1 * DAY) })] })[0];
    // b was got at row 1 and has left the list; its held copy comes back in place.
    const rows = keepGotIt([a, c], new Map([[b.key, 1]]), new Map([[b.key, b]]));
    expect(rows.map((r) => [r.item.key, r.done])).toEqual([
      ["task:a", false],
      ["task:b", true],
      ["task:c", false],
    ]);
    // Still in the list (the write is on its way): marked done where it is, never twice.
    const still = keepGotIt([a, b, c], new Map([[b.key, 1]]), new Map([[b.key, b]]));
    expect(still.map((r) => [r.item.key, r.done])).toEqual([
      ["task:a", false],
      ["task:b", true],
      ["task:c", false],
    ]);
    // A row got past the end of a shorter list goes last.
    const end = keepGotIt([a], new Map([[c.key, 5]]), new Map([[c.key, c]]));
    expect(end.map((r) => r.item.key)).toEqual(["task:a", "task:c"]);
    // Nothing held for a key: nothing drawn for it.
    expect(keepGotIt([a], new Map([["task:x", 0]]), new Map())).toEqual([{ item: a, done: false }]);
  });
});
