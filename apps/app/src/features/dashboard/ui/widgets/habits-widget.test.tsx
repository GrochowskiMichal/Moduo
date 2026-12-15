// HW-44 — the live Habits tile, drawn through the data context: habits in
// their order with today's tick and the streak, the quiet empty state with
// "Add a habit", a first failure, a reader's view; and the add field, where
// Esc cancels (HW-4) and Enter or leaving the field saves.
import { afterEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { todayStr } from "@/features/tasks/helpers";
import type { HabitRow } from "@/lib/runtime.types";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetSource } from "../../context/use-source";
import type { WidgetInstance, WidgetSize } from "../../engine/types";
import type { HabitView } from "../../habits";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { type HabitsActions, HabitsView } from "./habits-parts";
import { resetHabitsStoreForTests } from "./habits-store";
import { HabitsWidget } from "./habits-widget";

afterEach(() => {
  cleanup();
  resetHabitsStoreForTests();
});

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return todayStr(d);
};

function row(p: Partial<HabitRow> & { id: string; position: string }): HabitRow {
  return {
    id: p.id,
    workspaceId: "ws",
    name: p.name ?? p.id,
    emoji: p.emoji ?? "",
    position: p.position,
    checks: p.checks ?? [],
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
  };
}

const WIDGET: WidgetInstance = { id: "w-hab", type: "habits", size: "2x2", x: 0, y: 0, config: {} };

function Live({
  rows = [],
  source,
  size = "2x2",
  canWrite = true,
}: {
  rows?: HabitRow[];
  source?: WidgetSource<HabitRow[]>;
  size?: WidgetSize;
  canWrite?: boolean;
}) {
  return (
    <DashboardSources value={makeMockDashboardData({ habits: source ?? loadedSource(rows) })}>
      <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
        <HabitsWidget
          widget={{ ...WIDGET, size }}
          size={size}
          canWrite={canWrite}
          updateConfig={() => {}}
        />
      </TileBoxProvider>
    </DashboardSources>
  );
}

describe("the live Habits tile", () => {
  it("says there are no habits yet, quietly, with Add a habit", () => {
    render(<Live />);
    expect(screen.getByText("No habits yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a habit" })).toBeTruthy();
  });

  it("lists habits in order with today's tick and the streak, no emoji", () => {
    render(
      <Live
        rows={[
          row({ id: "b", name: "Read 20 pages", position: "b", emoji: "📚", checks: [daysAgo(1)] }),
          row({
            id: "a",
            name: "Stretch",
            position: "a",
            checks: [daysAgo(0), daysAgo(1), daysAgo(2)],
          }),
        ]}
      />,
    );
    const names = screen.getAllByText(/Stretch|Read 20 pages/).map((el) => el.textContent);
    expect(names).toEqual(["Stretch", "Read 20 pages"]);
    const tick = screen.getByRole("button", { name: "Untick Stretch for today" });
    expect(tick.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Tick Read 20 pages for today" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    // Narrow, the streak is the number alone; the row says it in full.
    expect(
      screen.getByRole("button", { name: "Stretch, done today, 3 days in a row" }),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain("📚");
  });

  it("shows the error state on a first failure", () => {
    render(
      <Live
        source={{
          data: [],
          loading: false,
          error: true,
          updatedAt: null,
          reload: () => Promise.resolve(),
        }}
      />,
    );
    expect(screen.getByText("Couldn't load your habits")).toBeTruthy();
  });

  it("a reader sees the habits but can't tick or add", () => {
    render(<Live canWrite={false} rows={[row({ id: "a", name: "Stretch", position: "a" })]} />);
    expect(screen.getByText("Stretch")).toBeTruthy();
    expect(screen.getByText("View only")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Tick Stretch/ })).toBeNull();
    expect(screen.queryByText("Add a habit")).toBeNull();
  });
});

describe("the add field", () => {
  const habit: HabitView = {
    id: "a",
    name: "Stretch",
    done: false,
    streak: 0,
    recent: [false, false, false, false, false, false],
    weeks: Array.from({ length: 28 }, () => false),
  };

  function View({ actions }: { actions: HabitsActions }) {
    return (
      <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "2x2")}>
        <HabitsView habits={[habit]} letters={[]} canWrite actions={actions} />
      </TileBoxProvider>
    );
  }

  function setup() {
    const added: string[] = [];
    const ticked: string[] = [];
    const actions: HabitsActions = {
      tick: (id) => ticked.push(id),
      add: (name) => {
        added.push(name);
        return Promise.resolve(true);
      },
    };
    render(<View actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a habit" }));
    const field = screen.getByRole("textbox", { name: "Name a habit" });
    return { added, ticked, field };
  }

  it("Esc cancels: nothing is saved, even as the field loses focus", async () => {
    const { added, field } = setup();
    fireEvent.change(field, { target: { value: "Journal" } });
    fireEvent.keyDown(field, { key: "Escape" });
    fireEvent.blur(field);
    await act(async () => {});
    expect(added).toEqual([]);
    expect(screen.queryByRole("textbox", { name: "Name a habit" })).toBeNull();
  });

  it("Enter saves the name", async () => {
    const { added, field } = setup();
    fireEvent.change(field, { target: { value: "Journal" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await act(async () => {});
    expect(added).toEqual(["Journal"]);
  });

  it("leaving the field saves it too", async () => {
    const { added, field } = setup();
    fireEvent.change(field, { target: { value: "Walk" } });
    fireEvent.blur(field);
    await act(async () => {});
    expect(added).toEqual(["Walk"]);
  });

  it("the ring ticks today in one click", () => {
    const { ticked } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Tick Stretch for today" }));
    expect(ticked).toEqual(["a"]);
  });
});
