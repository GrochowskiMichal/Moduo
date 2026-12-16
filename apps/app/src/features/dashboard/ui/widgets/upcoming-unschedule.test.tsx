// HW-50 — Upcoming's Unschedule, live: the row leaves at once, the server
// write waits until the Undo toast closes, Undo only reverts locally (no
// server call), and a refused write reverts with an error. Plus the wide
// tile's day columns.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const fake = rs.hoisted(() => {
  const calls: string[] = [];
  const write = {
    settle: (_answers?: unknown) => calls.push("settle"),
    fail: () => calls.push("fail"),
    add: () => {},
    op: 1,
  };
  const begun: unknown[] = [];
  const store = {
    begin: (changes: unknown) => {
      begun.push(changes);
      return write;
    },
  };
  const server = { refuse: false };
  const runtime = {
    tasks: {
      opUnschedule: (q: { taskId: string }) => {
        calls.push(`unschedule ${q.taskId}`);
        return server.refuse
          ? Promise.reject(new Error("no"))
          : Promise.resolve({ id: q.taskId, scheduledAt: null });
      },
    },
  };
  const toasts: { label: unknown; onUndo: () => void; onCommit?: () => void }[] = [];
  const errors: string[] = [];
  return { calls, begun, store, runtime, server, toasts, errors };
});

rs.mock("@/lib/runtime", () => ({ ...actualRuntime, getRuntime: () => fake.runtime }));
rs.mock("@/lib/sync/store", () => ({
  ...actualStore,
  findWorkspaceStore: () => fake.store,
}));
rs.mock("@/lib/undo-toast", () => ({
  ...actualUndo,
  undoToast: (label: unknown, opts: { onUndo: () => void; onCommit?: () => void }) => {
    fake.toasts.push({ label, ...opts });
    return 1;
  },
}));
rs.mock("sonner", () => ({
  ...actualSonner,
  toast: Object.assign(() => 1, { error: (m: string) => fake.errors.push(m) }),
}));

import * as actualSonner from "sonner" with { rstest: "importActual" };

import { TooltipProvider } from "@/components/ui/tooltip";
import { makeTask } from "@/features/tasks/helpers";
import type { UpcomingDay } from "@/features/tasks/home-upcoming";
import type { Task, TasksModuleBundle } from "@/features/tasks/model";
import * as actualRuntime from "@/lib/runtime" with { rstest: "importActual" };
import * as actualStore from "@/lib/sync/store" with { rstest: "importActual" };
import * as actualUndo from "@/lib/undo-toast" with { rstest: "importActual" };

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetInstance } from "../../engine/types";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { dayColumns } from "./upcoming-parts";
import { UpcomingWidget } from "./upcoming-widget";

afterEach(cleanup);
beforeEach(() => {
  fake.calls.length = 0;
  fake.begun.length = 0;
  fake.toasts.length = 0;
  fake.errors.length = 0;
  fake.server.refuse = false;
});

function dayAt(days: number, h = 0, m = 0): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, m).toISOString();
}

const SESSION: Task = {
  ...makeTask({ workspaceId: "w", bucketId: "p", title: "Send the revised scope", position: "a" }),
  id: "t-session",
  assigneeId: null,
  statusCategory: "todo",
  scheduledAt: dayAt(0, 23, 30),
  durationMinutes: 45,
};

const WIDGET: WidgetInstance = {
  id: "w-upcoming",
  type: "upcoming",
  size: "4x4",
  x: 0,
  y: 0,
  config: {},
};

function Live() {
  const bundle = {
    buckets: [],
    tasks: [SESSION],
    tags: [],
    tagLinks: [],
    taskRelations: [],
    truncated: [],
  } as unknown as TasksModuleBundle;
  const data = makeMockDashboardData({ tasks: loadedSource(bundle) });
  return (
    <TooltipProvider>
      <DashboardSources value={data}>
        <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "4x4")}>
          <UpcomingWidget widget={WIDGET} size="4x4" canWrite updateConfig={() => {}} />
        </TileBoxProvider>
      </DashboardSources>
    </TooltipProvider>
  );
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("Upcoming's Unschedule", () => {
  it("takes the session off at once and writes nothing until the toast closes", () => {
    render(<Live />);
    fireEvent.click(screen.getByRole("button", { name: "Unschedule" }));
    expect(fake.begun).toEqual([
      [{ table: "tasks", patch: { id: "t-session", fields: { scheduledAt: null } } }],
    ]);
    expect(fake.toasts.map((t) => t.label)).toEqual(["Unscheduled"]);
    expect(fake.calls).toEqual([]);
  });

  it("Undo puts it back locally and never calls the server", async () => {
    render(<Live />);
    fireEvent.click(screen.getByRole("button", { name: "Unschedule" }));
    fake.toasts[0]?.onUndo();
    await flush();
    expect(fake.calls).toEqual(["fail"]);
  });

  it("commits when the toast closes, and settles with the server's row", async () => {
    render(<Live />);
    fireEvent.click(screen.getByRole("button", { name: "Unschedule" }));
    fake.toasts[0]?.onCommit?.();
    await flush();
    expect(fake.calls).toEqual(["unschedule t-session", "settle"]);
    expect(fake.errors).toEqual([]);
  });

  it("a refused write reverts and says so", async () => {
    fake.server.refuse = true;
    render(<Live />);
    fireEvent.click(screen.getByRole("button", { name: "Unschedule" }));
    fake.toasts[0]?.onCommit?.();
    await flush();
    expect(fake.calls).toEqual(["unschedule t-session", "fail"]);
    expect(fake.errors).toEqual(["Couldn't unschedule that task."]);
  });
});

describe("the wide tile's day columns", () => {
  const day = (key: string): UpcomingDay => ({ key, label: key, late: false, rows: [] });
  const keys = (cols: UpcomingDay[][]) => cols.map((c) => c.map((d) => d.key));

  it("puts Earlier with Today, then a day each, the rest stacked in the last", () => {
    const days = ["earlier", "today", "tomorrow", "day2", "day3", "later"].map(day);
    // 3 columns fit in 816 px (264 each, gaps included).
    expect(keys(dayColumns(days, 816))).toEqual([
      ["earlier", "today"],
      ["tomorrow"],
      ["day2", "day3", "later"],
    ]);
  });

  it("keeps Today alone when nothing is late, and always offers two columns", () => {
    const days = ["today", "tomorrow", "day2"].map(day);
    expect(keys(dayColumns(days, 300))).toEqual([["today"], ["tomorrow", "day2"]]);
  });

  it("never merges Earlier with a day other than Today", () => {
    const days = ["earlier", "tomorrow"].map(day);
    expect(keys(dayColumns(days, 2000))).toEqual([["earlier"], ["tomorrow"]]);
  });
});
