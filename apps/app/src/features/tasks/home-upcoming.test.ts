// HW-50 · Upcoming (W48): the Upcoming widget's days (`home-upcoming.ts`),
// Upcoming's own coverage, order and day groups for the next 7 or 14 days.

import { describe, expect, it } from "@rstest/core";

import { formatDate, formatTime } from "../../lib/time-format";
import { makeTask } from "./helpers";
import { upcomingDays } from "./home-upcoming";
import type { Bucket, Task } from "./model";
import { upcomingGroupOf } from "./upcoming";

const ME = "u-me";
const MIKE = "u-mike";

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: "w1", bucketId: "b1", title: id, position: id }),
    id,
    creatorId: ME,
    statusCategory: "todo",
    ...over,
  };
}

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
    const done = { assigneeId: ME, statusCategory: "done" as const, status: "done" as const };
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
