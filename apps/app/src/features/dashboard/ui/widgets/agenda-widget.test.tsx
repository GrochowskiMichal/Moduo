// HW-51 — the Agenda tile (W03): the week from now under its day labels,
// Today's rows, all-day events leading their day, the wide tile's next
// meeting on the left (a later day named when today is done), two columns
// from 1,700 px beside it, Join through the external-link guard and never
// expanding, the connect and empty states, and the live tile drawn through
// the data context (calendar, shared calendars, sessions) with the expanded
// view keeping what's over, dimmed.
process.env.TZ = "Europe/Warsaw";

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { agendaDays } from "@/features/calendar/agenda";
import type { CalendarEventModel, CalendarModuleBundle } from "@/features/calendar/events";
import type { DayLineDay } from "@/features/calendar/today";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetInstance } from "../../engine/types";
import type { TileBox } from "../../kit/fit";
import { TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { AgendaExpanded } from "./agenda-expanded";
import { AGENDA_NOW, agendaSample, emptyWeek } from "./agenda-sample";
import { AgendaBody, AgendaDays, AgendaWidget } from "./agenda-widget";

afterEach(cleanup);

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

// 2×2 and 4×4 at 1440×900, a 4×4 at 3440×1440 (it splits) and one at 5120×2160
// (the days in two columns beside the next meeting).
const BOX: Record<string, TileBox> = {
  large: tileBoxFor(TILE_BOXES[2], "2x2"),
  big: tileBoxFor(TILE_BOXES[2], "4x4"),
  split: { width: 1400, height: 1000 },
  twoColumns: { width: 2400, height: 1000 },
};

function draw(
  box: TileBox,
  props: { lines?: DayLineDay[]; nowMs?: number; connected?: boolean } = {},
  expand = rs.fn(),
) {
  return render(
    <TileActionsProvider
      actions={{ expand, openSettings: () => {}, openModule: null, expanded: false }}
    >
      <TileBoxProvider box={box}>
        <AgendaBody
          lines={props.lines ?? agendaSample()}
          nowMs={props.nowMs ?? AGENDA_NOW}
          connected={props.connected ?? true}
        />
      </TileBoxProvider>
    </TileActionsProvider>,
  );
}

describe("the Agenda tile", () => {
  it("starts from now, under the days' labels: today's past events drop off", () => {
    draw(BOX.big);
    const today = screen.getByText("Today").closest("div");
    expect(today?.textContent).not.toContain("Standup");
    expect(today?.textContent).toContain("Revised scope for Northwind");
    expect(screen.getByText("Tomorrow")).toBeTruthy();
  });

  it("an all-day event says All day and leads its day", () => {
    draw(BOX.big, { nowMs: at(15, 18) });
    const away = screen.getByRole("button", { name: "Ana away" }).closest("[data-row]");
    expect(away?.textContent).toContain("All day");
  });

  it("Join shows while a call is on or within 15 minutes, opens the link and never expands", () => {
    const open = rs.spyOn(window, "open").mockImplementation(() => null);
    const expand = rs.fn();
    draw(BOX.big, { nowMs: at(14, 11, 20) }, expand);
    const join = screen.getByRole("button", { name: "Join Northwind check-in" });
    expect(join.getAttribute("aria-keyshortcuts")).toBeNull();
    fireEvent.click(join);
    expect(open).toHaveBeenCalledWith(
      "https://meet.google.com/abc-defg-hij",
      "_blank",
      "noopener,noreferrer",
    );
    expect(expand).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("a wide tile puts today's next meeting on the left with its countdown", () => {
    draw(BOX.split);
    const next = screen.getByTestId("today-next");
    expect(within(next).getByText("Northwind check-in")).toBeTruthy();
    expect(within(next).getByText("In 50 min")).toBeTruthy();
  });

  it("when today is done, the left column names the next day", () => {
    draw(BOX.split, { nowMs: at(14, 21) });
    const next = screen.getByTestId("today-next");
    expect(within(next).getByText("Tomorrow")).toBeTruthy();
    expect(within(next).getByText("Standup")).toBeTruthy();
  });

  it("from 1,700 px beside the left column, the days split into two columns", () => {
    draw(BOX.twoColumns);
    const lists = screen.getAllByTestId("agenda-column");
    expect(lists.length).toBe(2);
  });

  it("asks you to connect a calendar when you have none and nothing is on", () => {
    draw(BOX.large, { lines: emptyWeek(), connected: false });
    expect(screen.getByText("Connect your calendar")).toBeTruthy();
    expect(screen.queryByText(/tasks on one line/)).toBeNull();
  });

  it("the expanded list keeps today's past events, dimmed", () => {
    const days = agendaDays(agendaSample(), AGENDA_NOW, { keepOver: true });
    render(
      <TileBoxProvider box={BOX.big}>
        <AgendaDays
          days={days}
          fit={{
            variant: { lines: 2, height: 54 },
            shown: days.map((d) => d.items.length),
            more: 0,
          }}
          nowMs={AGENDA_NOW}
          onOpen={() => {}}
          dimOver
        />
      </TileBoxProvider>,
    );
    const row = (name: string) =>
      screen.getAllByRole("button", { name })[0]?.closest("[data-row]")?.className ?? "";
    expect(row("Standup")).toContain("opacity-45");
    expect(row("Northwind check-in")).not.toContain("opacity-45");
  });

  it("is quiet when nothing is left in the week", () => {
    draw(BOX.large, { lines: emptyWeek() });
    expect(screen.getByText("Nothing in the next 7 days")).toBeTruthy();
  });
});

// ── The live tile, through the data context ─────────────────────────────────

function dayAt(days: number, h: number, m = 0): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, m).toISOString();
}

const event = (id: string, title: string, start: string, end: string): CalendarEventModel =>
  ({
    id,
    workspaceId: "w",
    ownerId: "me",
    sourceAccountId: null,
    externalEventId: null,
    calendarId: "c",
    title,
    description: "",
    startsAt: start,
    endsAt: end,
    allDay: false,
    rrule: null,
    status: "confirmed",
    color: null,
    createdAt: "",
    updatedAt: "",
    deletedAt: null,
  }) as CalendarEventModel;

const CALENDAR: CalendarModuleBundle = {
  events: [
    event("past", "Earlier yesterday", dayAt(-1, 9), dayAt(-1, 10)),
    event("tomorrow", "Workshop with Paulina", dayAt(1, 11), dayAt(1, 12)),
    event("later", "Team retro", dayAt(4, 15), dayAt(4, 16)),
  ],
  accounts: [],
  degraded: false,
  truncated: [],
};

const WIDGET: WidgetInstance = {
  id: "w-agenda",
  type: "agenda",
  size: "4x4",
  x: 0,
  y: 0,
  config: {},
};

function Live({ children }: { children: React.ReactNode }) {
  const data = makeMockDashboardData({
    calendar: loadedSource(CALENDAR),
    calendarShared: loadedSource([]),
  });
  return (
    <TooltipProvider>
      <DashboardSources value={data}>
        <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "4x4")}>{children}</TileBoxProvider>
      </DashboardSources>
    </TooltipProvider>
  );
}

describe("the live Agenda", () => {
  it("draws the week's events from the calendar source, nothing from before today", () => {
    render(
      <Live>
        <AgendaWidget widget={WIDGET} size="4x4" canWrite updateConfig={() => {}} />
      </Live>,
    );
    expect(screen.getByText("Workshop with Paulina")).toBeTruthy();
    expect(screen.getByText("Team retro")).toBeTruthy();
    expect(screen.getByText("Tomorrow")).toBeTruthy();
    expect(screen.queryByText("Earlier yesterday")).toBeNull();
    expect(screen.queryByText("Couldn't load this widget")).toBeNull();
  });

  it("with the default data, it waits quietly instead of failing", () => {
    render(
      <TooltipProvider>
        <DashboardSources value={makeMockDashboardData()}>
          <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "2x2")}>
            <AgendaWidget widget={WIDGET} size="2x2" canWrite updateConfig={() => {}} />
          </TileBoxProvider>
        </DashboardSources>
      </TooltipProvider>,
    );
    expect(screen.queryByText("Couldn't load this widget")).toBeNull();
  });

  it("the expanded view lists the week, every event on two lines", () => {
    render(
      <Live>
        <AgendaExpanded widget={WIDGET} canWrite updateConfig={() => {}} close={() => {}} />
      </Live>,
    );
    expect(screen.getByText("Workshop with Paulina")).toBeTruthy();
    expect(screen.getByText("Team retro")).toBeTruthy();
  });
});
