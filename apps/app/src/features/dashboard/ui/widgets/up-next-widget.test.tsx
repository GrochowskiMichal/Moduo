// HW-13 — Home's Up next (W02, specs/home-widgets.md AC1–AC5): the next
// meeting with its countdown and Join, in a meeting now, the next task with
// Start when no meeting is left, and nothing left. Join and Start are
// one-step controls: they act and never expand the tile.
import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { DayItem } from "@/features/calendar/today";
import type { UpNextThing } from "@/features/calendar/up-next";
import { makeTask } from "@/features/tasks/helpers";
import type { FocusRow } from "@/features/tasks/home";
import type { Task, TaskQueueEntry } from "@/features/tasks/model";
import { AuthContext } from "@/providers/auth-provider";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetSize } from "../../engine/types";
import { TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { UpNextExpanded } from "./up-next-expanded";
import { combinedUpdatedAt, UpNextBody, UpNextWidget } from "./up-next-widget";

afterEach(cleanup);

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m).getTime();

const CHECKIN: DayItem = {
  key: "checkin",
  kind: "meeting",
  entityType: "event",
  entityId: "checkin",
  title: "Northwind check-in",
  startMs: at(11, 30),
  endMs: at(12),
  where: "Google Meet, Jonas Schmidt and Ana Nowak",
  hue: "blue",
  joinUrl: "https://meet.google.com/checkin",
};

const ROW: FocusRow = {
  task: { id: "scope", title: "Send Northwind the revised scope" } as Task,
  done: false,
  project: "Northwind",
  projectColor: "blue",
  when: "14:00",
  late: false,
  estimate: "45 min",
};

const meeting = (live: boolean, joinable: boolean): UpNextThing => ({
  kind: "meeting",
  item: CHECKIN,
  live,
  joinable,
  later: [],
});

const AT_1440 = TILE_BOXES[2];

function draw(
  size: WidgetSize,
  thing: UpNextThing,
  opts: { nowMs?: number; canWrite?: boolean; onJoin?: () => void; onStart?: () => void } = {},
  expand = rs.fn(),
) {
  return render(
    <TileActionsProvider
      actions={{ expand, openSettings: () => {}, openModule: null, expanded: false }}
    >
      <TileBoxProvider box={tileBoxFor(AT_1440, size)}>
        <UpNextBody
          size={size}
          thing={thing}
          nowMs={opts.nowMs ?? at(10, 40)}
          canWrite={opts.canWrite ?? true}
          onJoin={opts.onJoin}
          onStart={opts.onStart}
        />
      </TileBoxProvider>
    </TileActionsProvider>,
  );
}

describe("the Up next tile", () => {
  it("the next meeting: its countdown, time and title, no Join until 15 minutes before", () => {
    draw("2x1", meeting(false, false));
    expect(screen.getByText("In 50 min")).toBeTruthy();
    expect(screen.getByText("Northwind check-in")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Join/ })).toBeNull();
  });

  it("Join opens the meeting (a button: the frame's tile click skips it)", () => {
    const onJoin = rs.fn();
    const expand = rs.fn();
    draw("1x1", meeting(false, true), { nowMs: at(11, 22), onJoin }, expand);
    expect(screen.getByText("In 8 min")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Join Northwind check-in" }));
    expect(onJoin).toHaveBeenCalledTimes(1);
    expect(expand).not.toHaveBeenCalled();
  });

  it("in a meeting now: the minutes it has left, with Join", () => {
    draw("2x1", meeting(true, true), { nowMs: at(11, 42) });
    expect(screen.getByText("Now, 18 min left")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Join Northwind check-in" })).toBeTruthy();
  });

  it("no meeting left: the next task with Start", () => {
    const onStart = rs.fn();
    draw("2x1", { kind: "task", row: ROW }, { onStart });
    expect(screen.getByText("No more meetings. Next task")).toBeTruthy();
    expect(screen.getByText("Send Northwind the revised scope")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Start/ }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("a view-only member sees the task without Start", () => {
    draw("1x1", { kind: "task", row: ROW }, { canWrite: false });
    expect(screen.getByText("Send Northwind the revised scope")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
  });

  it("nothing left today, quietly and with no full stop", () => {
    draw("2x1", { kind: "none" });
    expect(screen.getByText("Nothing else today")).toBeTruthy();
  });
});

describe("the live tile", () => {
  const ME = "u1";
  const task: Task = {
    ...makeTask({
      workspaceId: "w1",
      bucketId: "b1",
      title: "Book the offsite venue",
      position: "0000000001",
    }),
    id: "venue",
    creatorId: ME,
    statusCategory: "todo",
  };
  const entry: TaskQueueEntry = {
    id: `${ME}:venue`,
    workspaceId: "w1",
    userId: ME,
    taskId: "venue",
    position: "0000000001",
    queuedAt: "2026-12-14T08:00:00Z",
    updatedAt: "2026-12-14T08:00:00Z",
  };
  const auth = {
    userId: ME,
    userEmail: null,
    accessToken: null,
    isSignedIn: true,
    loading: false,
    configError: null,
    runtime: null,
    planTier: "free" as const,
    signOut: async () => {},
    refreshPlanTier: async () => {},
  };

  function live(data = makeMockDashboardData()) {
    return render(
      <AuthContext.Provider value={auth}>
        <DashboardSources value={data}>
          <TileBoxProvider box={tileBoxFor(AT_1440, "2x1")}>
            <UpNextWidget
              widget={{ id: "w-next", type: "up-next", size: "2x1", x: 0, y: 0, config: {} }}
              size="2x1"
              canWrite
              updateConfig={rs.fn()}
            />
          </TileBoxProvider>
        </DashboardSources>
      </AuthContext.Provider>,
    );
  }

  it("draws through the data context's defaults, never the load error", () => {
    live();
    expect(screen.queryByText(/Couldn't load/)).toBeNull();
  });

  it("no meeting left: the Focus line-up's head", () => {
    live(
      makeMockDashboardData({
        tasks: loadedSource({ ...makeMockDashboardData().tasks.data, tasks: [task] }),
        taskQueue: loadedSource([entry]),
        calendar: loadedSource(makeMockDashboardData().calendar.data),
        calendarShared: loadedSource([]),
      }),
    );
    expect(screen.getByText("Book the offsite venue")).toBeTruthy();
  });

  it("waits for the calendar's first read before saying there's no meeting", () => {
    live(
      makeMockDashboardData({
        tasks: loadedSource({ ...makeMockDashboardData().tasks.data, tasks: [task] }),
        taskQueue: loadedSource([entry]),
        calendar: { ...loadedSource(makeMockDashboardData().calendar.data), loading: true },
        calendarShared: loadedSource([]),
      }),
    );
    expect(screen.queryByText("Book the offsite venue")).toBeNull();
    expect(screen.queryByText(/No more meetings/)).toBeNull();
  });

  it("the expanded view: the next task with Start when no meeting is left", () => {
    render(
      <AuthContext.Provider value={auth}>
        <DashboardSources
          value={makeMockDashboardData({
            tasks: loadedSource({ ...makeMockDashboardData().tasks.data, tasks: [task] }),
            taskQueue: loadedSource([entry]),
            calendar: loadedSource(makeMockDashboardData().calendar.data),
            calendarShared: loadedSource([]),
          })}
        >
          <UpNextExpanded
            widget={{ id: "w-next", type: "up-next", size: "2x1", x: 0, y: 0, config: {} }}
            canWrite
            updateConfig={rs.fn()}
            close={rs.fn()}
          />
        </DashboardSources>
      </AuthContext.Provider>,
    );
    expect(screen.getByText("Book the offsite venue")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Start/ })).toBeTruthy();
  });
});

describe("the two sources read as one", () => {
  const ok = (updatedAt: number | null) => ({ loading: false, error: false, updatedAt });
  it("a source still on its first read: no stamp (loading)", () => {
    expect(combinedUpdatedAt([ok(5), { loading: true, error: false, updatedAt: null }])).toBeNull();
  });
  it("a first failure: no stamp (the error state)", () => {
    expect(combinedUpdatedAt([ok(5), { loading: false, error: true, updatedAt: null }])).toBeNull();
  });
  it("stale: the oldest stamp among the failed ones", () => {
    expect(
      combinedUpdatedAt([
        ok(1),
        { loading: false, error: true, updatedAt: 7 },
        { loading: false, error: true, updatedAt: 4 },
      ]),
    ).toBe(4);
  });
  it("all fine: the oldest stamp", () => {
    expect(combinedUpdatedAt([ok(9), ok(3), ok(null)])).toBe(3);
  });
});
