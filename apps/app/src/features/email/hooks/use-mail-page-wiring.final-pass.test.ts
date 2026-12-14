// Mail v4 final pass (the Mail route's wiring): the Task view's check answers true only
// when Tasks took the change (P17), and Tasks' side of the v4 rows' task flags (P4).
// Run: bun run --cwd apps/app test src/features/email/hooks/use-mail-page-wiring.final-pass.test.ts

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { renderHook } from "@testing-library/react";

import { makeTask } from "../../tasks/helpers";
import type { Task } from "../../tasks/model";
import { publishLinkedTasks, resetRowLinksForTest, useLinkedRowExtras } from "../v4/row-links";

const fake = rs.hoisted(() => ({
  auth: { runtime: null, userId: "me" },
  workspace: {
    selectedWorkspaceId: "w",
    modulePermissions: { calendar: "none" },
    members: [{ userId: "tom", displayName: "Tomasz Nowak" }],
  },
  calendar: { events: [] },
  tissue: { tissueRefs: [] },
  commands: {
    patchTask: async () => {},
    toggleDone: (_t: unknown) => {},
  },
  data: { inbox: null, liveTasks: [] as unknown[], buckets: [], statuses: [] },
}));

rs.mock("@/providers/auth-provider", () => ({ useAuth: () => fake.auth }));
rs.mock("@/providers/workspace-provider", () => ({ useWorkspace: () => fake.workspace }));
rs.mock("../../calendar/hooks/use-calendar-module", () => ({
  useCalendarModule: () => fake.calendar,
}));
rs.mock("../../tasks/tasks-context", () => ({
  useTasksSelector: (pick: (d: typeof fake.data) => unknown) => pick(fake.data),
  useTaskCommands: () => fake.commands,
  useTasksReader: () => () => fake.data,
}));
rs.mock("./use-email-tissue", () => ({ useEmailTissue: () => fake.tissue }));

import { useMailPageWiring } from "./use-mail-page-wiring";

const task = (id: string, fields: Partial<Task>): Task => ({
  ...makeTask({ workspaceId: "w", bucketId: "inbox", title: id, position: "a" }),
  id,
  ...fields,
});

afterEach(() => {
  fake.data.liveTasks = [];
  fake.commands.toggleDone = () => {};
  resetRowLinksForTest();
});

describe("P17: the Task view's check answers what Tasks did", () => {
  it("false when Tasks refused the change, true when it took it", () => {
    fake.data.liveTasks = [task("t1", { status: "todo" })];
    // Refused (no edit access): the task is as it was.
    fake.commands.toggleDone = () => {};
    const { result } = renderHook(() => useMailPageWiring());
    expect(result.current.completeTask?.("t1", true)).toBe(false);
    // Taken: Tasks shows it done at once.
    fake.commands.toggleDone = () => {
      fake.data.liveTasks = [task("t1", { status: "done" })];
    };
    expect(result.current.completeTask?.("t1", true)).toBe(true);
    expect(result.current.completeTask?.("missing", true)).toBe(false);
  });

  it("names the assignee: you, or the teammate", () => {
    fake.data.liveTasks = [task("t1", { assigneeId: "tom" }), task("t2", { assigneeId: "me" })];
    const { result } = renderHook(() => useMailPageWiring());
    expect(result.current.taskFor?.("t1")?.assignee).toEqual({ name: "Tomasz Nowak", you: false });
    expect(result.current.taskFor?.("t2")?.assignee).toEqual({ name: "You", you: true });
  });
});

describe("P4: v4's rows say an email's task and its due day on the real backend", () => {
  it("joins the spine's links with Tasks' open tasks", () => {
    publishLinkedTasks("w", ["th1", "th2"], { th1: ["t1"], th2: ["t2"] });
    fake.data.liveTasks = [
      task("t1", { dueOn: "2026-12-04", assigneeId: "tom" }),
      task("t2", { status: "done" }),
    ];
    renderHook(() => useMailPageWiring());
    const { result } = renderHook(() => useLinkedRowExtras(true, "w"));
    expect(result.current).toEqual({
      th1: { task: { due: "2026-12-04" }, assignedTo: "Tomasz" },
    });
  });
});
