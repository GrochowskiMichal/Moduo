// HW-43 — Time (W11), live: the widget through the dashboard data context
// (outside a provider too: a key missing from the defaults crashed HW-42's
// tile), on a scoped page, and the provider's read of the last 7 days for a
// placed Time tile (a saved timetracking tile reads it too).

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render, screen } from "@testing-library/react";

const fake = rs.hoisted(() => {
  const reads: { workspaceId: string; from: string; to: string; zone?: string | null }[] = [];
  const runtime = {
    tasks: {
      timeReport(q: { workspaceId: string; from: string; to: string; zone?: string | null }) {
        reads.push(q);
        return Promise.resolve({ rows: [], truncated: false });
      },
    },
  };
  // The Focus run: off unless a test turns it on.
  const focus = { active: false, running: false, taskId: null as string | null };
  return { reads, runtime, focus };
});

rs.mock("@/lib/runtime", () => ({ getRuntime: () => fake.runtime }));
rs.mock("@/features/focus/timer", () => ({
  useFocusTaskState: () => ({ ...fake.focus, elsewhere: false, workspaceId: "ws1", timer: null }),
  useFocusTimer: () => ({ taskSeconds: 42 * 60, sessionSeconds: 0 }),
}));
// The shared task store isn't this test's: no store, an empty snapshot.
rs.mock("@/lib/sync/react", () => ({
  ...actualSyncReact,
  useWorkspaceStore: () => null,
}));

import { lastSevenDays } from "@/features/tasks/home";
import type { TasksModuleBundle, TimeReportRow } from "@/features/tasks/model";
import { sessionResources } from "@/lib/resource-cache";
import * as actualSyncReact from "@/lib/sync/react" with { rstest: "importActual" };
import { getResolvedTimeRegion } from "@/lib/time-region";
import { zonedDay } from "@/lib/zoned-time";
import { AuthContext, type AuthContextValue } from "@/providers/auth-provider";

import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "../../../workspaces/workspace-context";
import {
  DashboardDataProvider,
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import { PageScopeProvider, ScopedSources } from "../../context/page-scope";
import type { KnownScope } from "../../engine/page-scope";
import type { DashboardLayout, WidgetSize, WidgetType } from "../../engine/types";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { TimeExpanded } from "./time-expanded";
import { TimeWidget, totalParts } from "./time-widget";

afterEach(cleanup);
beforeEach(() => {
  sessionResources.clear();
  fake.reads.length = 0;
  Object.assign(fake.focus, { active: false, running: false, taskId: null });
});

const ME = "u-me";
const TODAY = zonedDay(new Date(), getResolvedTimeRegion().timeZone);
const DAYS = lastSevenDays(TODAY);

function row(over: Partial<TimeReportRow>): TimeReportRow {
  return {
    entryId: Math.random().toString(36),
    taskId: "t1",
    taskTitle: "Homepage",
    projectId: "acme",
    projectName: "Acme",
    projectIsInbox: false,
    userId: ME,
    isMine: true,
    day: TODAY,
    seconds: 3600,
    kind: "manual",
    reason: null,
    note: null,
    ...over,
  };
}

const BUNDLE = {
  buckets: [
    { id: "acme", name: "Acme", color: "pink", isSystem: false, deletedAt: null },
    { id: "nw", name: "Northwind", color: "blue", isSystem: false, deletedAt: null },
  ],
  tasks: [
    { id: "t1", bucketId: "acme", title: "Homepage" },
    { id: "t2", bucketId: "nw", title: "Revised scope" },
  ],
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
} as unknown as TasksModuleBundle;

const ROWS = [
  row({ taskId: "t1", seconds: 5400 }),
  row({ taskId: "t2", projectId: "nw", projectName: "Northwind", seconds: 1800, day: DAYS[0] }),
  // Eight days ago: outside the 7.
  row({
    taskId: "t2",
    projectId: "nw",
    projectName: "Northwind",
    seconds: 9000,
    day: "2000-01-01",
  }),
];

const widget = (size: WidgetSize) => (
  <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
    <TimeWidget
      widget={{ id: "w-time", type: "time", size, x: 0, y: 0, config: {} }}
      size={size}
      canWrite
      updateConfig={() => {}}
    />
  </TileBoxProvider>
);

describe("Time, live (HW-43)", () => {
  it("draws outside a data provider: every source it reads has a default", () => {
    render(widget("2x2"));
    expect(screen.getByText("Nothing tracked yet")).toBeTruthy();
  });

  it("counts the last 7 days by project, most first, from the report source", () => {
    render(
      <DashboardSources
        value={makeMockDashboardData({
          timeReport: loadedSource(ROWS),
          tasks: loadedSource(BUNDLE),
        })}
      >
        {widget("2x2")}
      </DashboardSources>,
    );
    expect(screen.getByRole("img", { name: "2h tracked" })).toBeTruthy();
    const rows = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(rows).toEqual(["Acme, 1h 30m", "Northwind, 30m"]);
    expect(screen.getByText("Last 7 days")).toBeTruthy();
  });

  it("on a project's page counts only that project's tasks (HW-6)", () => {
    const scope: KnownScope = { kind: "project", id: "nw", label: "Northwind" };
    render(
      <DashboardSources
        value={makeMockDashboardData({
          timeReport: loadedSource(ROWS),
          tasks: loadedSource(BUNDLE),
        })}
      >
        <PageScopeProvider value={{ scope, people: null }}>
          <ScopedSources kind="time">{widget("2x2")}</ScopedSources>
        </PageScopeProvider>
      </DashboardSources>,
    );
    expect(screen.getByRole("img", { name: "30m tracked" })).toBeTruthy();
    const rows = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(rows).toEqual(["Northwind, 30m"]);
  });

  it("shows a running timer on a task in view, and not on a task outside the page's scope", () => {
    Object.assign(fake.focus, { active: true, running: true, taskId: "t2" });
    const data = makeMockDashboardData({
      timeReport: loadedSource(ROWS),
      tasks: loadedSource(BUNDLE),
    });
    const view = render(<DashboardSources value={data}>{widget("2x2")}</DashboardSources>);
    expect(screen.getByRole("button", { name: "Timer running on Revised scope" })).toBeTruthy();
    expect(screen.getByText("0:42")).toBeTruthy();
    view.unmount();
    const acme: KnownScope = { kind: "project", id: "acme", label: "Acme" };
    render(
      <DashboardSources value={data}>
        <PageScopeProvider value={{ scope: acme, people: null }}>
          <ScopedSources kind="time">{widget("2x2")}</ScopedSources>
        </PageScopeProvider>
      </DashboardSources>,
    );
    expect(screen.queryByRole("button", { name: "Timer running on Revised scope" })).toBeNull();
  });

  it("says a total as hours and a smaller unit, minutes under an hour", () => {
    expect(totalParts(31 * 3600 + 20 * 60)).toEqual({ number: "31", unit: "h 20m", short: "h" });
    expect(totalParts(7 * 3600)).toEqual({ number: "7", unit: "h", short: "h" });
    expect(totalParts(45 * 60)).toEqual({ number: "45", unit: "m", short: "m" });
  });
});

describe("Time, expanded (HW-43)", () => {
  it("lists each project with its time per day and in all, then every project, the picked row lit", () => {
    const weekday = (day: string) =>
      new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
    render(
      <DashboardSources
        value={makeMockDashboardData({
          timeReport: loadedSource(ROWS),
          tasks: loadedSource(BUNDLE),
        })}
      >
        <TimeExpanded
          widget={{ id: "w-time", type: "time", size: "2x2", x: 0, y: 0, config: {} }}
          canWrite
          updateConfig={() => {}}
          close={() => {}}
          item="nw"
        />
      </DashboardSources>,
    );
    const acme = screen.getByRole("button", {
      name: `Acme, 1h 30m, ${weekday(TODAY)} 1h 30m`,
    });
    const northwind = screen.getByRole("button", {
      name: `Northwind, 30m, ${weekday(DAYS[0])} 30m`,
    });
    // The row (the button is its stretched link) carries the highlight.
    expect(northwind.parentElement?.className).toContain("bg-state-active");
    expect(acme.parentElement?.className).not.toContain("bg-state-active");
    expect(screen.getByText("Every project")).toBeTruthy();
    expect(screen.getAllByText("2h").length).toBeGreaterThan(0);
  });
});

describe("Time's read (HW-43, H76 a)", () => {
  const auth = { userId: ME } as AuthContextValue;
  const workspace = {
    anwEnabled: false,
    selectedWorkspaceId: "ws1",
    modulePermissions: {
      notes: "edit",
      tasks: "edit",
      calendar: "edit",
      contacts: "edit",
      chat: "edit",
    },
  } as unknown as WorkspaceContextValue;
  const layout = (type: WidgetType): DashboardLayout => ({
    version: 2,
    pages: [{ id: "home", widgets: [{ id: "w", type, size: "2x2", x: 0, y: 0, config: {} }] }],
  });
  const mount = (type: WidgetType, access = workspace) =>
    render(
      <AuthContext.Provider value={auth}>
        <WorkspaceContext.Provider value={access}>
          <DashboardDataProvider layout={layout(type)} workspaceId="ws1">
            <span />
          </DashboardDataProvider>
        </WorkspaceContext.Provider>
      </AuthContext.Provider>,
    );

  it("a placed Time tile reads the 7 days ending today, in Time & region's zone", async () => {
    mount("time");
    await act(async () => {});
    expect(fake.reads).toEqual([
      {
        workspaceId: "ws1",
        from: DAYS[0],
        to: TODAY,
        zone: getResolvedTimeRegion().timeZone,
      },
    ]);
  });

  it("a saved timetracking tile reads it too; no Time tile or no Tasks access reads nothing", async () => {
    mount("timetracking");
    await act(async () => {});
    expect(fake.reads).toHaveLength(1);
    cleanup();
    sessionResources.clear();
    fake.reads.length = 0;
    mount("clock");
    await act(async () => {});
    mount("time", {
      ...workspace,
      modulePermissions: { ...workspace.modulePermissions, tasks: "none" },
    } as WorkspaceContextValue);
    await act(async () => {});
    expect(fake.reads).toEqual([]);
  });
});
