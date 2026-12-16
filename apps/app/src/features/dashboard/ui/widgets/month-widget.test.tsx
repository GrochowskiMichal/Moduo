// HW-52 — W04 Month (specs/home-widgets.md AC1–AC5): the layouts per window,
// the click model (a day expands Month on it, ⌘-click and the title open
// Calendar there), the day beside the month on wide tiles, the arrows, the
// connect state, the expanded view, and the live tile through the dashboard
// data context (a placed Month tile turns the calendar read on).
process.env.TZ = "Europe/Warsaw";

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";

const fake = rs.hoisted(() => {
  const reads: string[] = [];
  const state = { events: [] as unknown[] };
  const runtime = {
    calendar: {
      listModule(ws: string) {
        reads.push(ws);
        return Promise.resolve({ events: state.events, accounts: [], truncated: [] });
      },
      sharedWithMe: () => Promise.resolve([]),
    },
  };
  return { reads, state, runtime };
});

rs.mock("@/lib/runtime", () => ({ getRuntime: () => fake.runtime }));
// The shared task store isn't this test's: no store, an empty snapshot.
rs.mock("@/lib/sync/react", () => ({
  ...actualSyncReact,
  useWorkspaceStore: () => null,
}));

import { TooltipProvider } from "@/components/ui/tooltip";
import type { CalendarEventModel } from "@/features/calendar/events";
import { localDayKey } from "@/features/calendar/lens";
import { canStepMonth, monthLayout } from "@/features/calendar/month";
import { useCalendarDayDeepLink } from "@/features/calendar/ui/use-calendar-event-deep-link";
import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";
import { sessionResources } from "@/lib/resource-cache";
import * as actualSyncReact from "@/lib/sync/react" with { rstest: "importActual" };
import { AuthContext, type AuthContextValue } from "@/providers/auth-provider";

import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "../../../workspaces/workspace-context";
import { DashboardDataProvider } from "../../context/dashboard-data-context";
import type { DashboardLayout, WidgetInstance, WidgetType } from "../../engine/types";
import { layoutFor, type TileBox } from "../../kit/fit";
import { TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { MonthExpanded } from "./month-expanded";
import {
  DECEMBER,
  JANUARY_2027,
  SAMPLE_NOW,
  SAMPLE_TODAY,
  sampleByDay,
  sampleListFor,
  sampleWeeks,
} from "./month-sample";
import { resetShownMonths } from "./month-shown";
import { MonthBody, MonthWidget } from "./month-widget";

afterEach(cleanup);
beforeEach(() => {
  resetShownMonths();
  sessionResources.clear();
  fake.reads.length = 0;
  fake.state.events = [];
});

const box = (width: number) =>
  tileBoxFor(
    TILE_BOXES.find((w) => w.window.width === width)!,
    "2x2",
  );

/** Every Calendar open the tile asks for: its route and search. */
function opens() {
  const seen: { to?: string; search?: Record<string, string>; type?: string; id?: string }[] = [];
  const on = (e: Event) => seen.push((e as CustomEvent).detail);
  window.addEventListener(ENTITY_OPEN_EVENT, on);
  return { seen, stop: () => window.removeEventListener(ENTITY_OPEN_EVENT, on) };
}

function draw(
  tile: TileBox,
  over: { month?: typeof DECEMBER; unconnected?: boolean; onStep?: (d: 1 | -1) => void } = {},
  expand = rs.fn(),
) {
  const month = over.month ?? DECEMBER;
  return render(
    <TooltipProvider>
      <TileActionsProvider
        actions={{ expand, openSettings: () => {}, openModule: null, expanded: false }}
      >
        <TileBoxProvider box={tile}>
          <MonthBody
            unconnected={over.unconnected ?? false}
            month={month}
            weeks={sampleWeeks(month)}
            byDay={sampleByDay(month)}
            todayKey={SAMPLE_TODAY}
            nowMs={SAMPLE_NOW}
            steps={{
              canBack: canStepMonth(month, DECEMBER, -1),
              canForward: canStepMonth(month, DECEMBER, 1),
              onStep: over.onStep ?? (() => {}),
            }}
            listFor={sampleListFor}
            onDay={() => {}}
            onTitle={() => {}}
            onOpenEvent={() => {}}
          />
        </TileBoxProvider>
      </TileActionsProvider>
    </TooltipProvider>,
  );
}

describe("Month's layouts", () => {
  it("2×2 in the seven windows: dots to 2560, titles in the days at 3440, side by side at 5120", () => {
    const kinds = TILE_BOXES.map((win) => {
      const inner = layoutFor(tileBoxFor(win, "2x2")).inner;
      const fit = monthLayout(inner, 5);
      return `${win.window.width}:${fit.side ? "side" : fit.titles ? "titles" : "dots"}`;
    });
    expect(kinds).toEqual([
      "1024:dots",
      "1280:dots",
      "1440:dots",
      "1920:dots",
      "2560:dots",
      "3440:titles",
      "5120:side",
    ]);
  });

  it("a six-week month at 1024 with the stale line keeps room for a number and its dots", () => {
    const inner = layoutFor(box(1024)).inner;
    const fit = monthLayout({ width: inner.width, height: inner.height - 20 }, 6);
    expect(fit.cell.height).toBeGreaterThanOrEqual(29);
    expect(fit.shortHeads).toBe(false);
  });
});

describe("the Month tile", () => {
  it("titles the month, marks busy days with up to three dots, today filled", () => {
    draw(box(1440));
    expect(screen.getByText("December 2026")).toBeTruthy();
    const today = screen.getByRole("button", { name: /December 14, 6 events/ });
    expect(today.getAttribute("aria-current")).toBe("date");
    // Six events, three dots.
    expect(today.querySelectorAll("i")).toHaveLength(3);
    const wed = screen.getByRole("button", { name: /December 16, 3 events/ });
    expect(wed.querySelectorAll("i")).toHaveLength(3);
    const quiet = screen.getByRole("button", { name: /December 5$/ });
    expect(quiet.querySelectorAll("i")).toHaveLength(0);
    // The neighbours' days are drawn but aren't buttons.
    expect(screen.queryByRole("button", { name: /November 30/ })).toBeNull();
  });

  it("back and forward step the month; they never expand the tile", () => {
    const onStep = rs.fn();
    const expand = rs.fn();
    draw(box(1440), { onStep }, expand);
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(onStep.mock.calls).toEqual([[1], [-1]]);
    expect(expand).not.toHaveBeenCalled();
  });

  it("shows the days' titles at 3440 and today's events beside the month at 5120", () => {
    draw(box(3440));
    expect(screen.getByText("Lunch with Tomasz")).toBeTruthy();
    cleanup();
    draw(box(5120));
    // Beside it: today from now on (10:40): the standup is over.
    expect(screen.getByText(/^Today, /)).toBeTruthy();
    const beside = screen.getAllByRole("button", { name: "Design review" });
    expect(beside.length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Standup" })).toBeNull();
  });

  it("the day under the pointer takes the place beside the month, its all-day event first", () => {
    draw(box(5120));
    fireEvent.mouseEnter(screen.getByRole("button", { name: /December 16/ }));
    expect(screen.getByText("All day")).toBeTruthy();
    expect(screen.getAllByText("Ana away").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Northwind staging review" })).toBeTruthy();
  });

  it("no calendar yet: Connect your calendar under the word Month, no arrows", () => {
    draw(box(1440), { unconnected: true });
    expect(screen.getByText("Month")).toBeTruthy();
    expect(screen.getByText("Connect your calendar")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next month" })).toBeNull();
  });

  it("stops at the edge of what the calendar has read", () => {
    draw(box(1440), { month: JANUARY_2027 });
    expect(
      (screen.getByRole("button", { name: "Previous month" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});

// ── Live, through the dashboard data context ────────────────────────────────

const ME = "u-me";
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
const WIDGET: WidgetInstance = { id: "m1", type: "month", size: "2x2", x: 0, y: 0, config: {} };
const layout = (type: WidgetType): DashboardLayout => ({
  version: 2,
  pages: [{ id: "home", widgets: [{ ...WIDGET, type }] }],
});

function liveEvent(over: Partial<CalendarEventModel>): CalendarEventModel {
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  return {
    id: "e1",
    workspaceId: "ws1",
    ownerId: ME,
    sourceAccountId: null,
    externalEventId: null,
    calendarId: "c",
    title: "Standup",
    description: "",
    startsAt: noon.toISOString(),
    endsAt: new Date(noon.getTime() + 30 * 60_000).toISOString(),
    allDay: false,
    rrule: null,
    status: "confirmed",
    color: null,
    createdAt: "",
    updatedAt: "",
    deletedAt: null,
    ...over,
  };
}

function mountLive(type: WidgetType, children: ReactNode, expand = rs.fn()) {
  return render(
    <TooltipProvider>
      <AuthContext.Provider value={auth}>
        <WorkspaceContext.Provider value={workspace}>
          <DashboardDataProvider layout={layout(type)} workspaceId="ws1">
            <TileActionsProvider
              actions={{ expand, openSettings: () => {}, openModule: null, expanded: false }}
            >
              <TileBoxProvider box={box(1440)}>{children}</TileBoxProvider>
            </TileActionsProvider>
          </DashboardDataProvider>
        </WorkspaceContext.Provider>
      </AuthContext.Provider>
    </TooltipProvider>,
  );
}

describe("Month, live", () => {
  it("a placed Month tile reads the calendar and marks today's events", async () => {
    fake.state.events = [liveEvent({ id: "a" }), liveEvent({ id: "b", title: "Review" })];
    mountLive("month", <MonthWidget widget={WIDGET} size="2x2" canWrite updateConfig={() => {}} />);
    await act(async () => {});
    expect(fake.reads).toEqual(["ws1"]);
    const today = screen.getByRole("button", { name: /, 2 events$/ });
    expect(today.getAttribute("aria-current")).toBe("date");
    expect(today.querySelectorAll("i")).toHaveLength(2);
  });

  it("a click on a day expands Month on it; ⌘-click and the title open Calendar there", async () => {
    const expand = rs.fn();
    const seen = opens();
    const todayKey = localDayKey(new Date());
    fake.state.events = [liveEvent({ id: "a" })];
    mountLive(
      "month",
      <MonthWidget widget={WIDGET} size="2x2" canWrite updateConfig={() => {}} />,
      expand,
    );
    await act(async () => {});
    const today = screen.getByRole("button", { current: "date" });
    fireEvent.click(today);
    expect(expand).toHaveBeenCalledWith({ item: todayKey });
    fireEvent.click(today, { metaKey: true });
    expect(seen.seen).toContainEqual({ to: "/calendar", search: { day: todayKey } });
    const title = screen.getByRole("button", { name: /\d{4}$/ });
    fireEvent.click(title);
    expect(seen.seen.filter((o) => o.search?.day === todayKey)).toHaveLength(2);
    expect(expand).toHaveBeenCalledTimes(1);
    seen.stop();
  });

  it("the arrows move the shown month, for the tile and its box alike", async () => {
    fake.state.events = [liveEvent({ id: "a" })];
    mountLive(
      "month",
      <>
        <MonthWidget widget={WIDGET} size="2x2" canWrite updateConfig={() => {}} />
        <MonthExpanded widget={WIDGET} canWrite updateConfig={() => {}} close={() => {}} />
      </>,
    );
    await act(async () => {});
    const label = (d: Date) =>
      new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(d);
    const monthName = (d: Date) => new Intl.DateTimeFormat(undefined, { month: "long" }).format(d);
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 15);
    const fifteenth = new RegExp(`${monthName(next)} 15\\b`);
    expect(screen.getByText(label(now))).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: fifteenth })).toHaveLength(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Next month" })[0]);
    // The tile's title, and both grids (the tile's and the box's), moved on.
    expect(screen.getByText(label(next))).toBeTruthy();
    expect(screen.getAllByRole("button", { name: fifteenth })).toHaveLength(2);
  });

  it("a box opened without a day keeps the month the tile was stepped to", async () => {
    fake.state.events = [liveEvent({ id: "a" })];
    const tile = mountLive(
      "month",
      <MonthWidget widget={WIDGET} size="2x2" canWrite updateConfig={() => {}} />,
    );
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    tile.unmount();
    mountLive(
      "month",
      <>
        <MonthWidget widget={WIDGET} size="2x2" canWrite updateConfig={() => {}} />
        <MonthExpanded widget={WIDGET} canWrite updateConfig={() => {}} close={() => {}} />
      </>,
    );
    await act(async () => {});
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const label = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
    expect(screen.getByText(label.format(next))).toBeTruthy();
    // The box shows that month's 1st beside it, not today.
    expect(screen.queryByText(/^Today, /)).toBeNull();
  });

  it("without a Month tile nothing reads the calendar for it", async () => {
    mountLive("clock", <span />);
    await act(async () => {});
    expect(fake.reads).toEqual([]);
  });

  it("the expanded view opens on the clicked day and shows another on a click", async () => {
    const todayKey = localDayKey(new Date());
    fake.state.events = [liveEvent({ id: "a", title: "Standup" })];
    mountLive(
      "month",
      <MonthExpanded
        widget={WIDGET}
        canWrite
        updateConfig={() => {}}
        item={todayKey}
        close={() => {}}
      />,
    );
    await act(async () => {});
    expect(screen.getByText(/^Today, /)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Standup" })).toBeTruthy();
    expect(screen.getByText(/^New event on /)).toBeTruthy();
    const other = screen
      .getAllByRole("button", { pressed: false })
      .find((b) => /\d$/.test(b.getAttribute("aria-label") ?? ""));
    expect(other).toBeTruthy();
    fireEvent.click(other as HTMLElement);
    expect(screen.queryByText(/^Today, /)).toBeNull();
    expect(screen.getByText("Nothing on this day")).toBeTruthy();
  });

  it("a view member's box has no New event", async () => {
    mountLive(
      "month",
      <MonthExpanded widget={WIDGET} canWrite={false} updateConfig={() => {}} close={() => {}} />,
    );
    await act(async () => {});
    expect(screen.queryByText(/^New event on /)).toBeNull();
  });
});

describe("Calendar's ?day= deep link", () => {
  it("moves to the day once, then clears the param", () => {
    const goToDate = rs.fn();
    const onConsume = rs.fn();
    const { rerender } = renderHook(
      ({ day }: { day: string | null }) =>
        useCalendarDayDeepLink({ urlDay: day, onConsume, goToDate }),
      { initialProps: { day: "2026-12-16" as string | null } },
    );
    rerender({ day: "2026-12-16" });
    expect(goToDate).toHaveBeenCalledTimes(1);
    expect(localDayKey(goToDate.mock.calls[0][0] as Date)).toBe("2026-12-16");
    expect(onConsume).toHaveBeenCalledTimes(1);
    rerender({ day: null });
    rerender({ day: "bad" });
    expect(goToDate).toHaveBeenCalledTimes(1);
    expect(onConsume).toHaveBeenCalledTimes(2);
  });
});
