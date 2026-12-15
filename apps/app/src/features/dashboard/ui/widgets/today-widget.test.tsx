// HW-12 — the Home Today widget (W01, specs/home-widgets.md): one day line of
// meetings, scheduled work and what's next. Lists from 2×2 drop what's over
// (H65); a wide tile puts the next meeting on the left with its countdown and
// Join (H56 a); 8×2 is a line through the day with what's over dimmed (H64).
// Ports the now-and-next promises of CALR-21 (today-now-next): Join shows only
// with a link, opens it in a new tab, never expands the tile, and ⇧⌘J joins
// from Home.
process.env.TZ = "Europe/Warsaw";

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { DayItem } from "@/features/calendar/today";
import { formatHourLabel } from "@/features/calendar/ui/time-format";
import { HOTKEYS } from "@/lib/hotkeys/registry";

import type { WidgetSize } from "../../engine/types";
import type { TileBox } from "../../kit/fit";
import { TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { TodayBody } from "./today-widget";

afterEach(cleanup);

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m).getTime();

function item(over: Partial<DayItem> & Pick<DayItem, "entityId" | "title">): DayItem {
  return {
    key: over.entityId,
    kind: "meeting",
    entityType: "event",
    startMs: at(9, 30),
    endMs: at(9, 45),
    where: "Google Meet",
    hue: "blue",
    joinUrl: null,
    ...over,
  };
}

const STANDUP = item({
  entityId: "standup",
  title: "Standup",
  joinUrl: "https://meet.google.com/standup",
});
const SCOPE = item({
  entityId: "scope",
  title: "Revised scope for Northwind",
  kind: "block",
  entityType: "task",
  startMs: at(10),
  endMs: at(11),
  where: "Task in Northwind",
  hue: null,
});
const CHECKIN = item({
  entityId: "checkin",
  title: "Northwind check-in",
  startMs: at(11, 30),
  endMs: at(12),
  where: "Google Meet, Jonas Schmidt and Ana Nowak",
  joinUrl: "https://meet.google.com/checkin",
});
const LUNCH = item({
  entityId: "lunch",
  title: "Lunch with Tomasz",
  kind: "personal",
  startMs: at(13),
  endMs: at(14),
  where: "Bar Mleczny, Hoża 54",
  hue: "green",
});
const ANA = item({
  entityId: "ana",
  title: "1:1 with Ana",
  startMs: at(17),
  endMs: at(17, 30),
  where: "Room 2",
});
const DAY = [STANDUP, SCOPE, CHECKIN, LUNCH, ANA];

// Tiles at 1440×900 (2×2, 4×2, 8×2) and a 4×2 at 1920×1080, which splits.
const BOX: Record<string, TileBox> = {
  large: { width: 346, height: 382 },
  extraLarge: { width: 700, height: 382 },
  extraLargeWide: { width: 940, height: 472 },
  wide: { width: 1408, height: 382 },
};

function draw(
  size: WidgetSize,
  box: TileBox,
  props: { items?: DayItem[]; nowMs?: number; connected?: boolean } = {},
  expand = rs.fn(),
) {
  return render(
    <TileActionsProvider
      actions={{ expand, openSettings: () => {}, openModule: null, expanded: false }}
    >
      <TileBoxProvider box={box}>
        <TodayBody
          size={size}
          items={props.items ?? DAY}
          nowMs={props.nowMs ?? at(10, 40)}
          connected={props.connected ?? true}
        />
      </TileBoxProvider>
    </TileActionsProvider>,
  );
}

describe("the Today widget", () => {
  it("a list drops what's over and starts from now", () => {
    draw("2x2", BOX.large);
    expect(screen.queryByText("Standup")).toBeNull();
    expect(screen.getByText("Revised scope for Northwind")).toBeTruthy();
    expect(screen.getByText("Northwind check-in")).toBeTruthy();
  });

  it("names the thing in progress with the minutes it has left", () => {
    draw("2x2", BOX.large);
    expect(screen.getByText("Now, 20 min left")).toBeTruthy();
  });

  it("Join shows on a meeting that's on or starts within 15 minutes, and only with a link", () => {
    draw("2x2", BOX.large, { nowMs: at(11, 20) });
    expect(screen.getByRole("button", { name: "Join Northwind check-in" })).toBeTruthy();
    cleanup();
    draw("2x2", BOX.large, { nowMs: at(11) });
    expect(screen.queryByRole("button", { name: /^Join/ })).toBeNull();
    cleanup();
    // In the 1:1 now, but it has no link.
    draw("2x2", BOX.large, { nowMs: at(17, 10) });
    expect(screen.queryByRole("button", { name: /^Join/ })).toBeNull();
  });

  it("Join opens the meeting's link in a new tab and never expands the tile", () => {
    const open = rs.spyOn(window, "open").mockImplementation(() => null);
    const expand = rs.fn();
    draw("2x2", BOX.large, { nowMs: at(11, 40) }, expand);
    fireEvent.click(screen.getByRole("button", { name: "Join Northwind check-in" }));
    expect(open).toHaveBeenCalledWith(
      "https://meet.google.com/checkin",
      "_blank",
      "noopener,noreferrer",
    );
    expect(expand).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("a click on a row expands the tile on that row", () => {
    const expand = rs.fn();
    draw("2x2", BOX.large, {}, expand);
    fireEvent.click(screen.getByRole("button", { name: "Northwind check-in" }));
    expect(expand).toHaveBeenCalledWith({ item: "checkin" });
  });

  it("a wide tile puts the next meeting on the left with its countdown and Join", () => {
    draw("4x2", BOX.extraLargeWide);
    const left = screen.getByTestId("today-next");
    expect(left.textContent).toContain("In 50 min");
    expect(left.textContent).toContain("Northwind check-in");
    expect(screen.getByRole("button", { name: "Join Northwind check-in" })).toBeTruthy();
  });

  it("a 4×2 too narrow to split stays a list", () => {
    draw("4x2", BOX.extraLarge);
    expect(screen.queryByTestId("today-next")).toBeNull();
    expect(screen.getByText("Northwind check-in")).toBeTruthy();
  });

  it("8×2 is a line through the day: hours across, what's over kept and dimmed", () => {
    draw("8x2", BOX.wide);
    expect(screen.getByTestId("today-line")).toBeTruthy();
    expect(screen.getByText(formatHourLabel(8))).toBeTruthy();
    const standup = screen.getByText("Standup").closest("[data-line-item]");
    expect(standup?.getAttribute("data-past")).toBe("true");
    const ana = screen.getByText("1:1 with Ana").closest("[data-line-item]");
    expect(ana?.getAttribute("data-past")).toBe("false");
  });

  it("with everything over: nothing else today, quietly", () => {
    draw("2x2", BOX.large, { nowMs: at(20, 30) });
    expect(screen.getByText("Nothing else today")).toBeTruthy();
    cleanup();
    draw("8x2", BOX.wide, { nowMs: at(20, 30) });
    expect(screen.getByText("Nothing else today")).toBeTruthy();
  });

  it("with no calendar connected and nothing planned: connect one", () => {
    draw("4x2", BOX.extraLarge, { items: [], connected: false });
    expect(screen.getByText("Connect your calendar")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect a calendar" })).toBeTruthy();
  });

  it("with no calendar connected but work planned: the work shows", () => {
    draw("2x2", BOX.large, { items: [SCOPE], connected: false });
    expect(screen.getByText("Revised scope for Northwind")).toBeTruthy();
    expect(screen.queryByText("Connect your calendar")).toBeNull();
  });

  it("⇧⌘J joins from Home too", () => {
    const def = (HOTKEYS as Record<string, { scope: string; keys: readonly unknown[] }>)[
      "home.join"
    ];
    expect(def?.scope).toBe("home");
    expect(def?.keys).toContain("Mod+Shift+J");
  });
});
