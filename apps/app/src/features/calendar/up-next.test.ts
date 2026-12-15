// HW-13 — Up next (W02): what's next, picked from Today's day line and the
// Focus line-up. A meeting on now comes first, then the next meeting, then
// (no meeting left today) the next task, then nothing.
import { describe, expect, it } from "@rstest/core";

import type { FocusRow } from "../tasks/home";
import type { Task } from "../tasks/model";
import type { DayItem } from "./today";
import { upNextLabel, upNextThing } from "./up-next";

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m).getTime();

function item(over: Partial<DayItem> & Pick<DayItem, "entityId" | "title">): DayItem {
  return {
    key: over.entityId,
    kind: "meeting",
    entityType: "event",
    startMs: at(9, 30),
    endMs: at(9, 45),
    where: "Google Meet",
    hue: "blue",
    joinUrl: null,
    ...over,
  };
}

const STANDUP = item({ entityId: "standup", title: "Standup", joinUrl: "https://meet/standup" });
const SCOPE = item({
  entityId: "scope",
  title: "Revised scope for Northwind",
  kind: "block",
  entityType: "task",
  startMs: at(10),
  endMs: at(11),
  hue: null,
});
const CHECKIN = item({
  entityId: "checkin",
  title: "Northwind check-in",
  startMs: at(11, 30),
  endMs: at(12),
  joinUrl: "https://meet/checkin",
});
const LUNCH = item({
  entityId: "lunch",
  title: "Lunch with Tomasz",
  kind: "personal",
  startMs: at(13),
  endMs: at(14),
});
const DUE = item({
  entityId: "due",
  title: "Send Northwind the revised scope",
  kind: "task",
  entityType: "task",
  startMs: at(14),
  endMs: null,
  hue: null,
});
const REVIEW = item({
  entityId: "review",
  title: "Design review: Home widgets",
  startMs: at(15, 30),
  endMs: at(16, 15),
  joinUrl: "https://meet/review",
});
const DAY = [STANDUP, SCOPE, CHECKIN, LUNCH, DUE, REVIEW];

function row(id: string, done = false): FocusRow {
  return {
    task: { id, title: `Task ${id}` } as Task,
    done,
    project: "Northwind",
    projectColor: "blue",
    when: "14:00",
    late: false,
    estimate: null,
  };
}

describe("next thing", () => {
  it("the next meeting, with what's later beside it (no due tasks)", () => {
    const next = upNextThing({ items: DAY, tasks: [row("a")], nowMs: at(10, 40) });
    expect(next.kind).toBe("meeting");
    if (next.kind !== "meeting") return;
    expect(next.item.entityId).toBe("checkin");
    expect(next.live).toBe(false);
    expect(next.joinable).toBe(false);
    expect(next.later.map((i) => i.entityId)).toEqual(["lunch", "review"]);
  });

  it("Join shows from 15 minutes before", () => {
    const next = upNextThing({ items: DAY, tasks: [], nowMs: at(11, 22) });
    expect(next.kind === "meeting" && next.joinable).toBe(true);
  });

  it("a meeting on now comes before the next one", () => {
    const next = upNextThing({ items: DAY, tasks: [], nowMs: at(11, 42) });
    expect(next.kind).toBe("meeting");
    if (next.kind !== "meeting") return;
    expect(next.item.entityId).toBe("checkin");
    expect(next.live).toBe(true);
    expect(next.joinable).toBe(true);
  });

  it("of two meetings on now, the one that started last", () => {
    const long = item({ entityId: "long", title: "Offsite", startMs: at(9), endMs: at(17) });
    const next = upNextThing({ items: [long, CHECKIN], tasks: [], nowMs: at(11, 42) });
    expect(next.kind === "meeting" && next.item.entityId).toBe("checkin");
  });

  it("personal events and your own work are never the next thing", () => {
    const next = upNextThing({ items: [SCOPE, LUNCH, DUE], tasks: [], nowMs: at(9) });
    expect(next.kind).toBe("none");
  });

  it("no meeting left today: the Focus line-up's next open task", () => {
    const next = upNextThing({
      items: DAY,
      tasks: [row("checked", true), row("b"), row("c")],
      nowMs: at(16, 30),
    });
    expect(next.kind).toBe("task");
    if (next.kind !== "task") return;
    expect(next.row.task.id).toBe("b");
  });

  it("nothing left: no meeting and nothing lined up", () => {
    expect(upNextThing({ items: DAY, tasks: [], nowMs: at(20, 30) }).kind).toBe("none");
    expect(upNextThing({ items: [], tasks: [row("x", true)], nowMs: at(9) }).kind).toBe("none");
  });
});

describe("the countdown's words", () => {
  it("in minutes, then hours", () => {
    expect(upNextLabel(CHECKIN, at(10, 40))).toBe("In 50 min");
    expect(upNextLabel(REVIEW, at(10, 10))).toBe("In 5 h 20 min");
  });

  it("on now: the time left, shorter when the tile is narrow", () => {
    expect(upNextLabel(CHECKIN, at(11, 42))).toBe("Now, 18 min left");
    expect(upNextLabel(CHECKIN, at(11, 42), { short: true })).toBe("18 min left");
    const long = item({ entityId: "long", title: "Offsite", startMs: at(9), endMs: at(17) });
    expect(upNextLabel(long, at(11, 40))).toBe("Now, 5 h 20 min left");
  });
});
