// HW-16 — Close the day's writes, live: the button rolls each of your drifted
// tasks to the same time tomorrow and then closes the day; a task that won't
// move keeps the day open; a view member's button only closes it.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const fake = rs.hoisted(() => {
  const calls: { taskId: string; scheduledAt: string }[] = [];
  const state = { refuse: new Set<string>() };
  const runtime = {
    email: { engine: null },
    tasks: {
      opReschedule: (args: { taskId: string; scheduledAt: string }) => {
        calls.push({ taskId: args.taskId, scheduledAt: args.scheduledAt });
        return state.refuse.has(args.taskId)
          ? Promise.reject(new Error("refused"))
          : Promise.resolve({ id: args.taskId, scheduledAt: args.scheduledAt });
      },
    },
  };
  const write = { settle: () => {}, fail: () => {} };
  const store = { begin: () => write };
  return { calls, state, runtime, store };
});

rs.mock("@/lib/runtime", () => ({ getRuntime: () => fake.runtime }));

type Toast = { said: string; undo?: () => void };
const toasts = rs.hoisted(() => ({ shown: [] as Toast[], errors: [] as Toast[] }));
rs.mock("sonner", () => {
  const record = (list: Toast[]) => (said: string, opts?: { action?: { onClick: () => void } }) => {
    list.push({ said, undo: opts?.action?.onClick });
  };
  return { toast: Object.assign(record(toasts.shown), { error: record(toasts.errors) }) };
});

import * as actualStore from "@/lib/sync/store" with { rstest: "importActual" };
rs.mock("@/lib/sync/store", () => ({
  ...actualStore,
  findWorkspaceStore: () => fake.store,
}));

import { makeTask } from "@/features/tasks/helpers";
import type { Task } from "@/features/tasks/model";
import { AuthContext, type AuthContextValue } from "@/providers/auth-provider";

import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "../../../workspaces/workspace-context";
import { tomorrowAt } from "../../close-day";
import {
  type DashboardData,
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import { TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { ROLL_LABEL } from "./close-day-parts";
import { CloseDayWidget } from "./close-day-widget";

afterEach(cleanup);
beforeEach(() => {
  fake.calls.length = 0;
  fake.state.refuse.clear();
  toasts.shown.length = 0;
  toasts.errors.length = 0;
});

const ME = "u-me";
const HOUR = 3_600_000;

function task(id: string, hoursAgo: number): Task {
  return {
    ...makeTask({ workspaceId: "w1", bucketId: "ops", title: id, position: id }),
    id,
    creatorId: ME,
    assigneeId: ME,
    statusCategory: "todo",
    scheduledAt: new Date(Date.now() - hoursAgo * HOUR).toISOString(),
  };
}

const A = task("a", 3);
const B = task("b", 2);

function renderLive(canWrite = true) {
  const data: Partial<DashboardData> = {
    workspaceId: "w1",
    tasks: loadedSource({
      buckets: [],
      tasks: [A, B],
      tags: [],
      tagLinks: [],
      taskRelations: [],
      truncated: [],
    }),
    calendar: { ...makeMockDashboardData().calendar, updatedAt: 1 },
  };
  const updateConfig = rs.fn();
  render(
    <AuthContext.Provider value={{ userId: ME } as AuthContextValue}>
      <WorkspaceContext.Provider
        value={
          {
            anwEnabled: false,
            modulePermissions: { notes: "edit" },
          } as unknown as WorkspaceContextValue
        }
      >
        <DashboardSources value={makeMockDashboardData(data)}>
          <TileActionsProvider
            actions={{
              expand: () => {},
              openSettings: () => {},
              openModule: null,
              expanded: false,
            }}
          >
            <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "2x2")}>
              <CloseDayWidget
                widget={{ id: "cd1", type: "close-day", size: "2x2", x: 0, y: 0, config: {} }}
                size="2x2"
                canWrite={canWrite}
                updateConfig={updateConfig}
              />
            </TileBoxProvider>
          </TileActionsProvider>
        </DashboardSources>
      </WorkspaceContext.Provider>
    </AuthContext.Provider>,
  );
  return updateConfig;
}

describe("Close the day's roll (HW-16, AC2)", () => {
  it("moves each of your drifted tasks to the same time tomorrow, then closes the day", async () => {
    const updateConfig = renderLive();
    fireEvent.click(screen.getByRole("button", { name: ROLL_LABEL }));
    await waitFor(() => expect(updateConfig).toHaveBeenCalledTimes(1));
    const at = Date.now();
    expect(fake.calls.map((c) => c.taskId).sort()).toEqual(["a", "b"]);
    for (const c of fake.calls) {
      const from = c.taskId === "a" ? A.scheduledAt : B.scheduledAt;
      // Same clock time, the next day (at the same minute the roll ran).
      expect(new Date(c.scheduledAt).getTime()).toBe(
        new Date(tomorrowAt(from as string, at)).getTime(),
      );
    }
    expect(updateConfig.mock.calls[0]?.[0]).toMatchObject({
      closedOn: expect.any(String),
      closedAt: expect.any(Number),
    });
  });

  it("a task that won't move keeps the day open", async () => {
    fake.state.refuse.add("b");
    const updateConfig = renderLive();
    fireEvent.click(screen.getByRole("button", { name: ROLL_LABEL }));
    await waitFor(() => expect(fake.calls).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 0));
    expect(updateConfig).not.toHaveBeenCalled();
  });

  it("a view member's button only closes the day, moving nothing", () => {
    const updateConfig = renderLive(false);
    fireEvent.click(screen.getByRole("button", { name: "Close the day" }));
    expect(fake.calls).toHaveLength(0);
    expect(updateConfig).toHaveBeenCalledTimes(1);
  });
});

describe("Close the day's Undo (HW-16)", () => {
  it("Tomorrow's Undo puts the task back, and says so when it can't", async () => {
    renderLive();
    fireEvent.click(screen.getByRole("button", { name: "Tomorrow: a" }));
    await waitFor(() => expect(toasts.shown.map((t) => t.said)).toEqual(["Moved to tomorrow"]));
    fake.state.refuse.add("a");
    toasts.shown[0]?.undo?.();
    await waitFor(() =>
      expect(toasts.errors.map((t) => t.said)).toEqual(["Couldn't move that back."]),
    );
    expect(fake.calls.at(-1)).toEqual({ taskId: "a", scheduledAt: A.scheduledAt });
  });

  it("the roll's Undo opens the day and moves every task back", async () => {
    const updateConfig = renderLive();
    fireEvent.click(screen.getByRole("button", { name: ROLL_LABEL }));
    await waitFor(() => expect(toasts.shown).toHaveLength(1));
    expect(toasts.shown[0]?.said).toBe("Moved 2 tasks to tomorrow");
    toasts.shown[0]?.undo?.();
    await waitFor(() => expect(fake.calls).toHaveLength(4));
    expect(updateConfig.mock.calls.at(-1)?.[0]).toEqual({ closedOn: null, closedAt: null });
    const back = fake.calls
      .slice(2)
      .map((c) => [c.taskId, c.scheduledAt])
      .sort();
    expect(back).toEqual([
      ["a", A.scheduledAt],
      ["b", B.scheduledAt],
    ]);
    expect(toasts.errors).toHaveLength(0);
  });
});
