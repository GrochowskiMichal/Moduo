// HW-48 · W25 Project progress (specs/home-widgets.md, "progress"): a
// project's open against done (Backlog and Won't do out, subtasks in), what's
// due next, the page's project or the tile's pick, archived projects, and the
// time-against-done face with its words.

import { describe, expect, it } from "@rstest/core";

import { makeTask } from "./helpers";
import {
  findProgressProject,
  nextDue,
  openCaption,
  progressProjectId,
  projectProgress,
  spokenGap,
  timeAgainstDone,
  timeDoneLine,
} from "./home-progress";
import type { Bucket, Task, TasksModuleBundle } from "./model";

// Wednesday, Oct 14 2026, 10:00 local.
const NOW = new Date(2026, 9, 14, 10, 0, 0);
const TODAY = "2026-10-14";

const project = (over: Partial<Bucket> = {}): Bucket => ({
  id: "p-site",
  workspaceId: "w",
  ownerId: "u",
  name: "Website relaunch",
  isSystem: false,
  group: null,
  position: "a",
  color: "blue",
  createdAt: "2026-09-01T09:00:00Z",
  updatedAt: "2026-09-01T09:00:00Z",
  deletedAt: null,
  ...over,
});

let seq = 0;
const task = (over: Partial<Task> = {}): Task => {
  seq += 1;
  return {
    ...makeTask({ workspaceId: "w", bucketId: "p-site", title: `Task ${seq}`, position: "a" }),
    id: `t${seq}`,
    statusCategory: "todo",
    ...over,
  };
};

const bundle = (tasks: Task[], buckets: Bucket[] = [project()]): TasksModuleBundle => ({
  buckets,
  tasks,
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
});

describe("progress: open against done", () => {
  it("counts the project's own work: Backlog and Won't do out, subtasks in", () => {
    const tasks = [
      task({ statusCategory: "done" }),
      task({ statusCategory: "done" }),
      task({ statusCategory: "in_progress" }),
      task(),
      task({ parentId: "t1" }),
      task({ statusCategory: "backlog" }),
      task({ statusCategory: "wont_do" }),
      task({ bucketId: "p-other" }),
      task({ deletedAt: "2026-10-01T00:00:00Z" }),
    ];
    const p = projectProgress({
      bundle: bundle(tasks),
      projectId: "p-site",
      today: TODAY,
      now: NOW,
    });
    expect(p).not.toBeNull();
    expect(p?.done).toBe(2);
    expect(p?.open).toBe(3);
    expect(p?.total).toBe(5);
    expect(p?.pct).toBe(40);
    expect(p?.name).toBe("Website relaunch");
    expect(p?.color).toBe("blue");
  });

  it("a project with no work is 0 of 0, never a division by zero", () => {
    const p = projectProgress({ bundle: bundle([]), projectId: "p-site", today: TODAY, now: NOW });
    expect(p?.total).toBe(0);
    expect(p?.pct).toBe(0);
    expect(p?.open).toBe(0);
  });

  it("captions: the 2×1 says the total, the 1×1 only the done", () => {
    expect(openCaption({ done: 7, total: 20 }, false)).toBe("open, 7 of 20 done");
    expect(openCaption({ done: 7, total: 20 }, true)).toBe("open, 7 done");
  });

  it("a project that's gone is null; an archived one is still found, with its tasks", () => {
    expect(
      projectProgress({ bundle: bundle([]), projectId: "p-gone", today: TODAY, now: NOW }),
    ).toBeNull();
    const archived = project({ id: "p-old", archivedAt: "2026-10-01T00:00:00Z" });
    const b: TasksModuleBundle = {
      ...bundle([]),
      archivedBuckets: [archived],
      archivedTasks: [task({ bucketId: "p-old", statusCategory: "done" })],
    };
    const found = findProgressProject(b, "p-old");
    expect(found.state).toBe("found");
    const p = projectProgress({ bundle: b, projectId: "p-old", today: TODAY, now: NOW });
    expect(p?.archived).toBe(true);
    expect(p?.done).toBe(1);
  });

  it("a deleted project row is missing", () => {
    const b = bundle([], [project({ deletedAt: "2026-10-01T00:00:00Z" })]);
    expect(findProgressProject(b, "p-site").state).toBe("missing");
  });
});

describe("progress: next due", () => {
  it("open tasks with a due date, late first, then by day, time (untimed last) and title", () => {
    const tasks = [
      task({ title: "Launch checklist", dueOn: "2026-10-16" }),
      task({ title: "Send the revised scope", dueOn: "2026-10-14", dueTime: "14:00" }),
      task({ title: "Staging notes", dueOn: "2026-10-14" }),
      task({ title: "Overdue copy", dueOn: "2026-10-10" }),
      task({ title: "No date" }),
      task({ title: "Finished", dueOn: "2026-10-13", statusCategory: "done" }),
      task({ title: "Someday", dueOn: "2026-10-13", statusCategory: "backlog" }),
      task({ title: "Elsewhere", dueOn: "2026-10-13", bucketId: "p-other" }),
    ];
    expect(nextDue(tasks, "p-site").map((t) => t.title)).toEqual([
      "Overdue copy",
      "Send the revised scope",
      "Staging notes",
      "Launch checklist",
    ]);
  });

  it("rows say the due date, even when scheduled sooner, and late in words", () => {
    const tasks = [
      task({
        title: "Overdue copy",
        dueOn: "2026-10-10",
        dueDate: "2026-10-10T12:00:00",
        scheduledAt: "2026-10-09T09:00:00",
      }),
    ];
    const p = projectProgress({
      bundle: bundle(tasks),
      projectId: "p-site",
      today: TODAY,
      now: NOW,
    });
    expect(p?.next[0].late).toBe(true);
    expect(p?.next[0].when).not.toBeNull();
  });
});

describe("progress: which project", () => {
  it("the tile's pick wins, else the page's project; other scopes ask for a pick", () => {
    expect(progressProjectId("p-pick", { kind: "project", id: "p-page" })).toBe("p-pick");
    expect(progressProjectId(null, { kind: "project", id: "p-page" })).toBe("p-page");
    expect(progressProjectId(null, { kind: "client", id: "co1" })).toBeNull();
    expect(progressProjectId(null, { kind: "tag", id: "tag1" })).toBeNull();
    expect(progressProjectId(null, null)).toBeNull();
  });
});

describe("progress: time against done", () => {
  it("the share of days gone from start to target, against the share done", () => {
    // Oct 1 to Oct 31: 13 of 30 days gone on Oct 14.
    const t = timeAgainstDone(
      { startsOn: "2026-10-01", targetOn: "2026-10-31", createdAt: "" },
      20,
      TODAY,
    );
    expect(t?.timePct).toBe(43);
    expect(t?.donePct).toBe(20);
    expect(t?.lagDays).toBe(7);
    expect(t?.past).toBe(false);
  });

  it("starts from the day the project was made when it has no start date", () => {
    const t = timeAgainstDone(
      { startsOn: null, targetOn: "2026-10-24", createdAt: "2026-10-04T09:00:00" },
      50,
      TODAY,
    );
    expect(t?.timePct).toBe(50);
  });

  it("no target date, no face numbers; past the target is all the time gone", () => {
    expect(
      timeAgainstDone({ startsOn: "2026-10-01", targetOn: null, createdAt: "" }, 0, TODAY),
    ).toBeNull();
    const past = timeAgainstDone(
      { startsOn: "2026-09-01", targetOn: "2026-10-01", createdAt: "" },
      50,
      TODAY,
    );
    expect(past?.timePct).toBe(100);
    expect(past?.past).toBe(true);
  });

  it("before the start, no time is gone", () => {
    const t = timeAgainstDone(
      { startsOn: "2026-11-01", targetOn: "2026-12-01", createdAt: "" },
      0,
      TODAY,
    );
    expect(t?.timePct).toBe(0);
  });

  it("says it in words: behind as drawn, ahead, on pace, past the target, all done", () => {
    const behind = { timePct: 57, donePct: 35, lagDays: 14, past: false };
    expect(timeDoneLine(behind, 13, true)).toBe("Done runs about two weeks behind the time gone");
    expect(timeDoneLine(behind, 13, false)).toBe("Done is behind the time");
    const ahead = { timePct: 30, donePct: 50, lagDays: -6, past: false };
    expect(timeDoneLine(ahead, 5, true)).toBe("Done runs about six days ahead of the time gone");
    expect(timeDoneLine(ahead, 5, false)).toBe("Done is ahead of the time");
    const pace = { timePct: 50, donePct: 48, lagDays: 1, past: false };
    expect(timeDoneLine(pace, 5, true)).toBe("Done keeps pace with the time gone");
    expect(timeDoneLine({ ...behind, past: true }, 3, true)).toBe("The target date has passed");
    expect(timeDoneLine(behind, 0, true)).toBe("All done");
  });

  it("gaps read as the studio says them", () => {
    expect(spokenGap(1)).toBe("a day");
    expect(spokenGap(3)).toBe("three days");
    expect(spokenGap(7)).toBe("a week");
    expect(spokenGap(14)).toBe("two weeks");
    expect(spokenGap(-20)).toBe("three weeks");
    expect(spokenGap(90)).toBe("three months");
    expect(spokenGap(500)).toBe("17 months");
  });
});
