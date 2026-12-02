// HV-15 variant of benchmarks/escapes/822-1-queue-bypass: Home's Today widget "Move to today" sends a raw opReschedule for every overdue task, past a capture still waiting in the outbox; the server doesn't have the task yet, the whole move fails, and the capture lands with its old time. Fails until the fix lands.
// Run: MODUO_HUNT=1 bun run --cwd apps/app test src/features/dashboard/ui/widgets/calendar-today-widget.822-1.variant.test.tsx

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { ModuoRuntime } from "../../../../lib/runtime.types";
import { findWorkspaceStore } from "../../../../lib/sync/store";
import { makeTask } from "../../../tasks/helpers";
import type { Bucket, Task, TasksModuleBundle } from "../../../tasks/model";

const toastMock = rs.hoisted(() =>
  Object.assign(
    rs.fn(() => "t"),
    { dismiss: rs.fn(), error: rs.fn(), message: rs.fn() },
  ),
);
rs.mock("sonner", () => ({ toast: toastMock }));
rs.mock("../../../tasks/realtime", () => ({ listenTasksLive: () => () => {} }));
const runtimeRef = rs.hoisted(() => ({ current: null as unknown }));
rs.mock("@/lib/runtime", () => ({ getRuntime: () => runtimeRef.current }));
rs.mock("@/providers/auth-provider", () => ({ useAuth: () => ({ userId: "u1" }) }));

import { renderTasksHook } from "../../../tasks/testing/tasks-hook";
import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import { CalendarTodayWidget } from "./calendar-today-widget";

afterEach(cleanup);

const bucket = (id: string, over: Partial<Bucket> = {}): Bucket => ({
  id,
  workspaceId: "w1",
  ownerId: "u1",
  name: id,
  isSystem: false,
  group: null,
  position: id,
  createdAt: "",
  updatedAt: "",
  deletedAt: null,
  ...over,
});

/** Yesterday at 09:00 local: overdue, inside the strip's look-back. */
const yesterdayNine = (() => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
})();

const task = (id: string, title = id): Task => ({
  ...makeTask({ workspaceId: "w1", bucketId: "p1", title, position: id }),
  id,
  creatorId: "u1",
  assigneeId: "u1",
  scheduledAt: yesterdayNine,
  durationMinutes: 30,
  updatedAt: "2026-10-20T08:00:00.000Z",
});

/** A server whose create (the queued capture being flushed) is held until released. */
function fakeServer(tasks: Task[]) {
  const rows = new Map(tasks.map((t) => [t.id, t]));
  /** Reschedules that reached the server for a task it doesn't have. */
  const gone: string[] = [];
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const bundle = (): TasksModuleBundle => ({
    buckets: [bucket("inbox", { isSystem: true, name: "Inbox" }), bucket("p1")],
    tasks: [...rows.values()],
    tags: [],
    tagLinks: [],
    taskRelations: [],
    truncated: [],
  });
  const api = {
    list: rs.fn(async () => bundle()),
    getTimeBlocks: rs.fn(async () => ({})),
    listQueue: rs.fn(async () => []),
    opCatchUp: rs.fn(async () => []),
    listTrash: rs.fn(async () => ({ buckets: [], tasks: [] })),
    createTask: rs.fn(async (t: Task) => {
      await gate;
      const saved = { ...t, updatedAt: "2026-10-20T09:00:00.000Z" };
      rows.set(t.id, saved);
      return saved;
    }),
    // tasks_op_reschedule: a task it can't find is refused.
    opReschedule: rs.fn(async (input: { taskId: string; scheduledAt: string }) => {
      const row = rows.get(input.taskId);
      if (!row) {
        gone.push(input.taskId);
        throw new Error("Task not found.");
      }
      const saved = { ...row, scheduledAt: input.scheduledAt, updatedAt: new Date().toISOString() };
      rows.set(input.taskId, saved);
      return saved;
    }),
  };
  const runtime = { tasks: api, calendar: {} } as unknown as ModuoRuntime;
  return { runtime, rows, gone, release };
}

const saidStillSaving = () =>
  [...toastMock.error.mock.calls, ...toastMock.mock.calls].some((call) =>
    JSON.stringify(call).toLowerCase().includes("still saving"),
  );

const hunt = process.env.MODUO_HUNT ? describe : describe.skip;

hunt("HV-15 variant 822-1: Home's Move to today overtakes a capture still waiting to sync", () => {
  it("Move to today while an overdue capture still flushes sends nothing ahead of it", async () => {
    const server = fakeServer([task("a", "Write report")]);
    runtimeRef.current = server.runtime;
    const hook = renderTasksHook(server.runtime, {
      userId: "u1",
      workspaceId: "w1",
      modulePermission: "edit",
    });
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    const store = findWorkspaceStore(server.runtime, "w1");
    if (!store) throw new Error("no store");
    // Captured offline yesterday morning; back online, the flush is sending it now.
    await act(async () => {
      store.enqueue({ kind: "create", id: "op-cap", task: task("n", "Call Ana") });
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(store.isQueuedCreate("n")).toBe(true);
    toastMock.mockClear();
    toastMock.error.mockClear();

    const data = makeMockDashboardData({
      workspaceId: "w1",
      tasks: loadedSource(store.getSnapshot().bundle),
    });
    render(
      <DashboardSources value={data}>
        <CalendarTodayWidget
          widget={{} as never}
          size={{ w: 2, h: 2 } as never}
          canWrite
          updateConfig={() => {}}
        />
      </DashboardSources>,
    );
    expect(screen.getByText("2 unfinished from earlier")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Move to today" }));
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      server.release();
      await new Promise((r) => setTimeout(r, 40));
    });

    // The capture landed. "Move to today" reached the server for it ahead of
    // the create: refused, the whole move said "Couldn't move those", and
    // Call Ana is still stuck on yesterday.
    expect(server.rows.get("n")?.title).toBe("Call Ana");
    expect(server.gone).toEqual([]);
    expect(server.rows.get("n")?.scheduledAt !== yesterdayNine || saidStillSaving()).toBe(true);
  });
});
