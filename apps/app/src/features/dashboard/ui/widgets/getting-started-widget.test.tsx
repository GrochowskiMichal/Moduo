// HW-47 — the live Getting started tile, drawn through the dashboard data
// context (outside a provider too: a key missing from the defaults crashed
// HW-42's tile): its steps tick from real facts, a step's row opens its setup,
// × takes it off Home, and once every step is done it says "You're all set"
// and leaves Home by itself, but only as a live tile with every fact read.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { CalendarModuleBundle } from "@/features/calendar/events";
import { SETTINGS_OPEN_EVENT } from "@/features/settings/settings-events";
import type { TasksModuleBundle } from "@/features/tasks/model";
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "@/features/workspaces/workspace-context";
import { CAPTURE_OPEN_EVENT } from "@/lib/capture-open";

import {
  type DashboardData,
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetSize } from "../../engine/types";
import { ALL_SET_LEAVE_MS } from "../../getting-started";
import { TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { GettingStartedWidget } from "./getting-started-widget";

const ME = "user-me";

// The app shell holds a TooltipProvider (the × has a tooltip).
const render = (ui: ReactElement) => rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

rs.mock("@/providers/auth-provider", () => ({ useAuth: () => ({ userId: "user-me" }) }));

// Whether the tile is in the window (the test DOM lays nothing out).
const view = { inView: true };
class FakeIntersectionObserver {
  constructor(private readonly report: IntersectionObserverCallback) {}
  observe(target: Element) {
    this.report(
      [{ isIntersecting: view.inView, target } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
  disconnect() {}
  unobserve() {}
}
const realObserver = globalThis.IntersectionObserver;

afterEach(() => {
  cleanup();
  rs.useRealTimers();
  globalThis.IntersectionObserver = realObserver;
});
beforeEach(() => {
  rs.useRealTimers();
  view.inView = true;
  globalThis.IntersectionObserver =
    FakeIntersectionObserver as unknown as typeof IntersectionObserver;
});

const bundle = (titles: string[]) =>
  ({
    buckets: [],
    tasks: titles.map((title, i) => ({ id: `t${i}`, title, creatorId: ME })),
    tags: [],
    tagLinks: [],
    taskRelations: [],
    truncated: [],
  }) as unknown as TasksModuleBundle;

const calendar = (own: boolean) =>
  ({
    events: [],
    accounts: own ? [{ id: "a1", ownerId: ME, deletedAt: null }] : [],
    degraded: false,
    truncated: [],
  }) as unknown as CalendarModuleBundle;

const workspace = (others: number, pending = 0) =>
  ({
    loading: false,
    members: [
      { userId: ME, isActive: true, removedAt: null },
      ...Array.from({ length: others }, (_, i) => ({
        userId: `user-${i}`,
        isActive: true,
        removedAt: null,
      })),
    ],
    invites: Array.from({ length: pending }, () => ({ status: "pending" })),
  }) as unknown as WorkspaceContextValue;

interface Facts {
  tasks?: string[];
  calendar?: boolean;
  mac?: boolean;
  madeYours?: boolean;
  others?: number;
}

function data(f: Facts): DashboardData {
  return makeMockDashboardData({
    tasks: loadedSource(bundle(f.tasks ?? [])),
    calendar: loadedSource(calendar(f.calendar ?? false)),
    gettingStarted: loadedSource({ macApp: f.mac ?? false, madeYours: f.madeYours ?? false }),
  });
}

const ALL: Facts = {
  tasks: ["Send Northwind the revised scope"],
  calendar: true,
  mac: true,
  madeYours: true,
  others: 1,
};

function Live({
  facts,
  size = "2x2",
  remove,
  children,
}: {
  facts: Facts;
  size?: WidgetSize;
  remove?: () => void;
  children?: ReactNode;
}) {
  const tile = (
    <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
      <GettingStartedWidget
        widget={{ id: "w-gs", type: "getting-started", size, x: 0, y: 0, config: {} }}
        size={size}
        canWrite
        updateConfig={() => {}}
      />
      {children}
    </TileBoxProvider>
  );
  return (
    <WorkspaceContext.Provider value={workspace(facts.others ?? 0)}>
      <DashboardSources value={data(facts)}>
        {remove ? (
          <TileActionsProvider
            actions={{
              expand: () => {},
              openSettings: () => {},
              openModule: null,
              expanded: false,
              remove,
            }}
          >
            {tile}
          </TileActionsProvider>
        ) : (
          tile
        )}
      </DashboardSources>
    </WorkspaceContext.Provider>
  );
}

describe("the live Getting started tile", () => {
  it("draws outside a data provider (every source has a default)", () => {
    render(
      <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "2x2")}>
        <GettingStartedWidget
          widget={{ id: "w-gs", type: "getting-started", size: "2x2", x: 0, y: 0, config: {} }}
          size="2x2"
          canWrite
          updateConfig={() => {}}
        />
      </TileBoxProvider>,
    );
    expect(screen.getByText("0 of 5")).toBeTruthy();
  });

  it("ticks steps from real facts, the teaching tasks left out", () => {
    render(
      <Live
        facts={{
          tasks: [
            "Press ⌘⇧K anywhere to capture a task",
            "Press Q on this task to line it up in Focus",
          ],
          calendar: true,
        }}
      />,
    );
    expect(screen.getByText("1 of 5")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1");
    // At 2×2 every step shows; the next one (Capture) has its button.
    expect(screen.getByText("Connect a calendar")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start: Capture a task" })).toBeTruthy();
  });

  it("shows only the steps left on a 2×1", () => {
    render(<Live facts={{ tasks: ["My own task"], calendar: true }} size="2x1" />);
    expect(screen.getByText("2 of 5")).toBeTruthy();
    expect(screen.queryByText("Capture a task")).toBeNull();
    expect(screen.getByText("Get the Mac app for Mail")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download: Get the Mac app for Mail" })).toBeTruthy();
  });

  it("opens a step's setup from its row and from the next step's button", () => {
    const opened: string[] = [];
    const onCapture = () => opened.push("capture");
    const onSettings = (e: Event) =>
      opened.push(`settings:${(e as CustomEvent<{ section?: string }>).detail.section}`);
    window.addEventListener(CAPTURE_OPEN_EVENT, onCapture);
    window.addEventListener(SETTINGS_OPEN_EVENT, onSettings);
    try {
      render(<Live facts={{}} />);
      fireEvent.click(screen.getByRole("button", { name: "Start: Capture a task" }));
      fireEvent.click(screen.getByRole("button", { name: "Connect a calendar" }));
      fireEvent.click(screen.getByRole("button", { name: "Invite your team" }));
    } finally {
      window.removeEventListener(CAPTURE_OPEN_EVENT, onCapture);
      window.removeEventListener(SETTINGS_OPEN_EVENT, onSettings);
    }
    expect(opened).toEqual(["capture", "settings:integrations", "settings:access"]);
  });

  it("takes itself off Home with ×, only where it can", () => {
    const remove = rs.fn();
    const { unmount } = render(<Live facts={{}} remove={remove} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Getting started from Home" }));
    expect(remove).toHaveBeenCalledTimes(1);
    unmount();
    // A preview or the expanded box: no ×.
    render(<Live facts={{}} />);
    expect(screen.queryByRole("button", { name: "Remove Getting started from Home" })).toBeNull();
  });

  it("says you're all set, then leaves Home by itself after a while", () => {
    rs.useFakeTimers();
    const remove = rs.fn();
    render(<Live facts={ALL} remove={remove} />);
    expect(screen.getByText("You're all set")).toBeTruthy();
    expect(screen.getByText("This leaves Home on its own")).toBeTruthy();
    act(() => {
      rs.advanceTimersByTime(ALL_SET_LEAVE_MS - 1);
    });
    expect(remove).not.toHaveBeenCalled();
    act(() => {
      rs.advanceTimersByTime(1);
    });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("never leaves while a fact is still unread", () => {
    rs.useFakeTimers();
    const remove = rs.fn();
    render(
      <WorkspaceContext.Provider value={workspace(1)}>
        <DashboardSources
          value={{
            ...data(ALL),
            calendar: { ...loadedSource(calendar(true)), error: true },
          }}
        >
          <TileActionsProvider
            actions={{
              expand: () => {},
              openSettings: () => {},
              openModule: null,
              expanded: false,
              remove,
            }}
          >
            <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "2x2")}>
              <GettingStartedWidget
                widget={{
                  id: "w-gs",
                  type: "getting-started",
                  size: "2x2",
                  x: 0,
                  y: 0,
                  config: {},
                }}
                size="2x2"
                canWrite
                updateConfig={() => {}}
              />
            </TileBoxProvider>
          </TileActionsProvider>
        </DashboardSources>
      </WorkspaceContext.Provider>,
    );
    act(() => {
      rs.advanceTimersByTime(ALL_SET_LEAVE_MS * 2);
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("never leaves from off screen (another Home page)", () => {
    rs.useFakeTimers();
    view.inView = false;
    const remove = rs.fn();
    render(<Live facts={ALL} remove={remove} />);
    act(() => {
      rs.advanceTimersByTime(ALL_SET_LEAVE_MS * 2);
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("finished while Home stays open: all set, but it leaves only on the next opening", () => {
    rs.useFakeTimers();
    const remove = rs.fn();
    const { rerender } = render(<Live facts={{ ...ALL, mac: false }} remove={remove} />);
    expect(screen.getByText("4 of 5")).toBeTruthy();
    rerender(
      <TooltipProvider>
        <Live facts={ALL} remove={remove} />
      </TooltipProvider>,
    );
    expect(screen.getByText("You're all set")).toBeTruthy();
    // As drawn: no × once all set.
    expect(screen.queryByRole("button", { name: "Remove Getting started from Home" })).toBeNull();
    act(() => {
      rs.advanceTimersByTime(ALL_SET_LEAVE_MS * 2);
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("draws nothing while a fact is still on its way, not steps ticking one by one", () => {
    const loading = { ...loadedSource(calendar(false)), loading: true };
    render(
      <WorkspaceContext.Provider value={workspace(0)}>
        <DashboardSources value={{ ...data({ tasks: ["My own task"] }), calendar: loading }}>
          <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "2x2")}>
            <GettingStartedWidget
              widget={{ id: "w-gs", type: "getting-started", size: "2x2", x: 0, y: 0, config: {} }}
              size="2x2"
              canWrite
              updateConfig={() => {}}
            />
          </TileBoxProvider>
        </DashboardSources>
      </WorkspaceContext.Provider>,
    );
    expect(screen.queryByText("1 of 5")).toBeNull();
    expect(screen.getByTestId("widget-state").getAttribute("data-state")).toBe("loading");
  });

  it("gives the next step's button its step's name", () => {
    render(<Live facts={{}} />);
    expect(screen.getByRole("button", { name: "Start: Capture a task" })).toBeTruthy();
  });
});
