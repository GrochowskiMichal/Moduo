// HW-47 — Getting started's rules: the five steps in the studio's order, each
// ticked by a real fact (never a stored checkbox), what a tile lists, and when
// it may leave Home.
import { describe, expect, it } from "@rstest/core";

import { teachingTaskTitles } from "@/features/tasks/onboarding";

import { createDefaultLayout } from "./engine/default-layout";
import { sanitizeLayout } from "./engine/grid-engine";
import type { DashboardLayout } from "./engine/types";
import {
  ALL_STEPS_MIN_H,
  calendarConnected,
  capturedATask,
  hasMacApp,
  isTeachingTask,
  listedSteps,
  madeItYours,
  mayLeave,
  NO_FACTS,
  progressLabel,
  shapeSteps,
  STEPS,
  teamInvited,
} from "./getting-started";

const ME = "user-me";

describe("the steps", () => {
  it("are the studio's five, in order, with the next one's button word", () => {
    expect(STEPS.map((s) => [s.title, s.action])).toEqual([
      ["Capture a task", "Start"],
      ["Connect a calendar", "Start"],
      ["Get the Mac app for Mail", "Download"],
      ["Invite your team", "Invite"],
      ["Make it yours", "Customise"],
    ]);
  });

  it("count what's done and point at the first step left", () => {
    const model = shapeSteps({ ...NO_FACTS, capture: true, calendar: true });
    expect(model.done).toBe(2);
    expect(model.total).toBe(5);
    expect(model.next).toBe("mac");
    expect(model.allDone).toBe(false);
    expect(progressLabel(model.done, model.total)).toBe("2 of 5");
  });

  it("are all done only when every fact says so", () => {
    const all = shapeSteps({
      capture: true,
      calendar: true,
      mac: true,
      invite: true,
      customise: true,
    });
    expect(all.allDone).toBe(true);
    expect(all.next).toBeNull();
    expect(shapeSteps({ ...NO_FACTS, customise: true }).next).toBe("capture");
  });

  it("list every step on a tall tile, else only the steps left", () => {
    const model = shapeSteps({ ...NO_FACTS, capture: true, calendar: true });
    expect(listedSteps(model, ALL_STEPS_MIN_H).map((s) => s.id)).toEqual([
      "capture",
      "calendar",
      "mac",
      "invite",
      "customise",
    ]);
    expect(listedSteps(model, ALL_STEPS_MIN_H - 1).map((s) => s.id)).toEqual([
      "mac",
      "invite",
      "customise",
    ]);
  });
});

describe("Capture a task", () => {
  const task = (title: string, creatorId = ME) => ({ title, creatorId });

  it("isn't done for a new owner who only opened Tasks (the teaching tasks are seeded in their name)", () => {
    const seeded = [...teachingTaskTitles("⌘⇧K"), ...teachingTaskTitles("Ctrl Shift K")].map((t) =>
      task(t),
    );
    expect(seeded.every((t) => isTeachingTask(t.title))).toBe(true);
    expect(capturedATask(seeded, ME)).toBe(false);
  });

  it("is done on a task you made", () => {
    expect(capturedATask([task("Send Northwind the revised scope")], ME)).toBe(true);
  });

  it("isn't done on someone else's task", () => {
    expect(capturedATask([task("Book the offsite venue", "user-marta")], ME)).toBe(false);
  });

  it("isn't done before we know who you are", () => {
    expect(capturedATask([task("Anything")], null)).toBe(false);
  });
});

describe("Connect a calendar", () => {
  it("is done on a calendar login of your own", () => {
    expect(calendarConnected([{ ownerId: ME, deletedAt: null }], ME)).toBe(true);
  });

  it("isn't done on a removed login or someone else's", () => {
    expect(calendarConnected([{ ownerId: ME, deletedAt: "2026-12-01T10:00:00Z" }], ME)).toBe(false);
    expect(calendarConnected([{ ownerId: "user-marta", deletedAt: null }], ME)).toBe(false);
    expect(calendarConnected([], ME)).toBe(false);
  });
});

describe("Get the Mac app for Mail", () => {
  it("is done in the desktop app, or once your account has opened it", () => {
    expect(hasMacApp(true, [])).toBe(true);
    expect(hasMacApp(false, ["web", "desktop"])).toBe(true);
    expect(hasMacApp(false, ["web"])).toBe(false);
  });
});

describe("Invite your team", () => {
  const member = (userId: string, active = true) => ({
    userId,
    isActive: active,
    removedAt: null,
  });

  it("isn't done with only you in the workspace", () => {
    expect(teamInvited([member(ME)], [], ME)).toBe(false);
  });

  it("is done with someone else in, or an invite waiting", () => {
    expect(teamInvited([member(ME), member("user-marta")], [], ME)).toBe(true);
    expect(teamInvited([member(ME)], [{ status: "pending" }], ME)).toBe(true);
  });

  it("doesn't count a revoked invite or someone who left", () => {
    expect(teamInvited([member(ME)], [{ status: "revoked" }], ME)).toBe(false);
    expect(
      teamInvited([member(ME), { userId: "user-marta", isActive: false, removedAt: "x" }], [], ME),
    ).toBe(false);
  });
});

describe("Make it yours", () => {
  const first = createDefaultLayout();
  const edit = (fn: (l: DashboardLayout) => void): DashboardLayout => {
    const copy = structuredClone(first);
    fn(copy);
    return copy;
  };

  it("isn't done on the first Home as given", () => {
    expect(madeItYours(createDefaultLayout(), first)).toBe(false);
    // As a person gets it: sanitized on load.
    expect(madeItYours(sanitizeLayout(createDefaultLayout()), first)).toBe(false);
  });

  it("isn't done by Getting started itself, or a widget's own settings", () => {
    const placed = edit((l) => {
      l.pages.push({
        id: "p2",
        widgets: [{ id: "gs", type: "getting-started", size: "2x2", x: 0, y: 0, config: {} }],
      });
      const clock = l.pages[0]?.widgets.find((w) => w.type === "clock");
      if (clock) clock.config = { face: "dial" };
    });
    expect(madeItYours(placed, first)).toBe(false);
  });

  it("is done once a widget moves, changes size or leaves", () => {
    const moved = edit((l) => {
      const clock = l.pages[0]?.widgets.find((w) => w.type === "clock");
      if (clock) clock.y = 0;
    });
    expect(madeItYours(moved, first)).toBe(true);
    const resized = edit((l) => {
      const clock = l.pages[0]?.widgets.find((w) => w.type === "clock");
      if (clock) clock.size = "2x1";
    });
    expect(madeItYours(resized, first)).toBe(true);
    const removed = edit((l) => {
      l.pages[0]!.widgets = l.pages[0]!.widgets.filter((w) => w.type !== "clock");
    });
    expect(madeItYours(removed, first)).toBe(true);
  });

  it("is done once a widget is added, or a page named", () => {
    const added = edit((l) => {
      l.pages.push({
        id: "p2",
        widgets: [{ id: "w", type: "weather", size: "2x1", x: 0, y: 0, config: {} }],
      });
    });
    expect(madeItYours(added, first)).toBe(true);
    const named = edit((l) => {
      l.pages[0]!.name = "Mornings";
    });
    expect(madeItYours(named, first)).toBe(true);
  });
});

describe("leaving Home", () => {
  const ready = { allDone: true, settled: true, live: true, doneWhenOpened: true, seen: true };

  it("waits for every step, every fact read, a live tile on screen", () => {
    expect(mayLeave(ready)).toBe(true);
    expect(mayLeave({ ...ready, allDone: false })).toBe(false);
    // A fact still loading or failed could be hiding a step that isn't done.
    expect(mayLeave({ ...ready, settled: false })).toBe(false);
    // A preview, the expanded box or edit mode never takes the tile off Home.
    expect(mayLeave({ ...ready, live: false })).toBe(false);
    // On another Home page, or a hidden tab: "You're all set" hasn't been seen.
    expect(mayLeave({ ...ready, seen: false })).toBe(false);
  });

  it("waits for the next opening when the last step is done while Home stays open", () => {
    // The layout this tab holds may be older than the cloud's (arranged on
    // the Mac app, say); taking the tile off would save it over the newer one.
    expect(mayLeave({ ...ready, doneWhenOpened: false })).toBe(false);
  });
});
