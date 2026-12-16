// HW-3 (AC6, AC7) — the click model, the expanded view and settings.
// A click anywhere on a tile except a control of its own opens one centred
// box; ⌘-click and the title open the module; settings live in the box, next
// to the live tile, and hide the title row and change the size.

import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";
import type { HabitRow } from "@/lib/runtime.types";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../context/dashboard-data-context";
import { resizeWidget, updateWidgetConfig } from "../engine/grid-engine";
import type { DashboardLayout, WidgetInstance, WidgetKind } from "../engine/types";
import { WidgetFrame } from "./widget-frame";
import { WidgetHost } from "./widget-host";

afterEach(cleanup);

const NOTE = {
  id: "note-1",
  title: "Kickoff notes",
  bodyText: "Agenda and owners",
  updatedAt: new Date().toISOString(),
  isArchived: false,
  publishedAt: null,
};

const NOTES: WidgetInstance = { id: "n1", type: "notes", size: "2x2", x: 0, y: 0, config: {} };

let opened: unknown[] = [];
const onOpen = (e: Event) => opened.push((e as CustomEvent).detail);
beforeEach(() => {
  opened = [];
  window.addEventListener(ENTITY_OPEN_EVENT, onOpen);
});
afterEach(() => window.removeEventListener(ENTITY_OPEN_EVENT, onOpen));

const HABIT: HabitRow = {
  id: "h1",
  workspaceId: "ws",
  name: "Stretch",
  emoji: "",
  position: "a",
  checks: [],
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
};

function Harness({ widgets, editing = false }: { widgets: WidgetInstance[]; editing?: boolean }) {
  const [layout, setLayout] = useState<DashboardLayout>({
    version: 2,
    pages: [{ id: "p1", widgets }],
  });
  return (
    <TooltipProvider>
      <DashboardSources
        value={makeMockDashboardData({
          recentNotes: loadedSource([NOTE]),
          habits: loadedSource([HABIT]),
        })}
      >
        <WidgetHost
          layout={layout}
          updateConfig={(id, patch) => setLayout((l) => updateWidgetConfig(l, id, patch))}
          resize={(id, size) =>
            setLayout((l) => ({
              ...l,
              pages: l.pages.map((p) => ({
                ...p,
                widgets: resizeWidget(p.widgets, id, size) ?? p.widgets,
              })),
            }))
          }
        >
          {layout.pages[0].widgets.map((w) => (
            <WidgetFrame key={w.id} widget={w} editing={editing} />
          ))}
        </WidgetHost>
      </DashboardSources>
    </TooltipProvider>
  );
}

function tile(container: HTMLElement, id: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-widget-id="${id}"]`);
  if (!el) throw new Error(`no tile ${id}`);
  return el;
}

describe("click model", () => {
  it("a click on the tile opens one expanded box with Open in <module> and close", () => {
    const { container } = render(<Harness widgets={[NOTES]} />);
    fireEvent.click(tile(container, "n1"));
    const box = screen.getByRole("dialog", { name: "Notes" });
    expect(within(box).getByRole("button", { name: /Open in Notes/ })).toBeTruthy();
    expect(within(box).getByRole("button", { name: "Close" })).toBeTruthy();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("a control inside the tile does its own thing and never expands", async () => {
    // Quick capture's button (a narrow tile, HW-45) is the tile's own control.
    const capture: WidgetInstance = {
      id: "q1",
      type: "quick-capture",
      size: "1x1",
      x: 0,
      y: 0,
      config: {},
    };
    render(<Harness widgets={[capture]} />);
    fireEvent.click(await screen.findByRole("button", { name: /Capture a task/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a row expands on that row, and ⌘-click on it opens the item (H26 a, HW-36)", async () => {
    render(<Harness widgets={[NOTES]} />);
    const row = await screen.findByRole("button", { name: /Kickoff notes/ });
    fireEvent.click(row, { metaKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opened).toEqual([{ type: "note", id: "note-1" }]);
    fireEvent.click(row);
    expect(screen.getByRole("dialog", { name: "Notes" })).toBeTruthy();
  });

  it("Recent notes expands on the clicked note, highlighted; a click in the box opens it (HW-36)", async () => {
    const recent: WidgetInstance = { ...NOTES, id: "rn1", type: "recent-notes" };
    render(<Harness widgets={[recent]} />);
    fireEvent.click(await screen.findByRole("button", { name: /Kickoff notes/ }));
    const box = screen.getByRole("dialog", { name: "Recent notes" });
    const inBox = await within(box).findByRole("button", { name: /Kickoff notes/ });
    expect(inBox.closest("[data-row]")?.className).toContain("bg-state-active");
    fireEvent.click(inBox);
    expect(opened).toEqual([{ type: "note", id: "note-1" }]);
  });

  it("⌘-click and the title open the module, not the box", () => {
    const { container } = render(<Harness widgets={[NOTES]} />);
    fireEvent.click(tile(container, "n1"), { metaKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opened).toEqual([{ to: "/notes" }, { to: "/notes" }]);
  });

  it("Open in <module> leaves Home and closes the box", () => {
    const { container } = render(<Harness widgets={[NOTES]} />);
    fireEvent.click(tile(container, "n1"));
    fireEvent.click(screen.getByRole("button", { name: /Open in Notes/ }));
    expect(opened).toEqual([{ to: "/notes" }]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("edit mode never expands (a press there moves the tile)", () => {
    const { container } = render(<Harness widgets={[NOTES]} editing />);
    fireEvent.click(tile(container, "n1"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a kind this client doesn't know never expands", () => {
    const future = { ...NOTES, id: "f1", type: "stocks-ticker" as WidgetKind };
    const { container } = render(<Harness widgets={[future]} />);
    fireEvent.click(tile(container, "f1"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("settings", () => {
  it("live in the box: the gear swaps to settings with the live tile, back returns", () => {
    const { container } = render(<Harness widgets={[NOTES]} />);
    fireEvent.click(tile(container, "n1"));
    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }));
    const box = screen.getByRole("dialog", { name: "Notes settings" });
    expect(box.querySelector("[data-live-tile]")).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Notes" })).toBeTruthy();
  });

  it("the tile's ⋯ opens them straight away", () => {
    render(<Harness widgets={[NOTES]} />);
    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }));
    expect(screen.getByRole("dialog", { name: "Notes settings" })).toBeTruthy();
  });

  it("hide the title row on the tile", () => {
    const { container } = render(<Harness widgets={[NOTES]} />);
    expect(tile(container, "n1").querySelector("[data-frame-title]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }));
    fireEvent.click(screen.getByRole("radio", { name: "Hide" }));
    expect(tile(container, "n1").querySelector("[data-frame-title]")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Show" }));
    expect(tile(container, "n1").querySelector("[data-frame-title]")).toBeTruthy();
  });

  it("pick the size from the widget's own sizes", () => {
    const { container } = render(<Harness widgets={[NOTES]} />);
    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }));
    const sizes = screen.getByRole("radiogroup", { name: "Size" });
    expect(within(sizes).getAllByRole("radio")).toHaveLength(3);
    fireEvent.click(within(sizes).getByRole("radio", { name: /4×2/ }));
    expect(tile(container, "n1").dataset.size).toBe("4x2");
  });

  // HW-7 (H17 b, H89 a): the Name field, first in settings; the tile follows as you type.
  it("rename: the title row, the tile's label and the box take the name; blank goes back", async () => {
    const { container } = render(<Harness widgets={[NOTES]} />);
    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }));
    const box = screen.getByRole("dialog", { name: "Notes settings" });
    // The field is its own chunk (first-load budget).
    const field = await within(box).findByRole("textbox", { name: "Name" });
    expect(field.getAttribute("placeholder")).toBe("Notes");
    // Name comes first, before Title row (g5settings).
    const titleRow = within(box).getByRole("radiogroup", { name: "Title row" });
    expect(field.compareDocumentPosition(titleRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(box).getByText("Shown in the title row. Clear it to use Notes.")).toBeTruthy();

    fireEvent.change(field, { target: { value: "Kickoff board" } });
    const onGrid = tile(container, "n1");
    expect(onGrid.querySelector("[data-frame-title]")?.textContent).toBe("Kickoff board");
    expect(onGrid.getAttribute("aria-label")).toBe("Kickoff board, Notes");
    // The live tile beside the form changes as you type.
    expect(box.querySelector("[data-live-tile] [data-frame-title]")?.textContent).toBe(
      "Kickoff board",
    );
    // Settings keep the kind's name (g5settings); the content view takes the new one.
    expect(screen.getByRole("dialog", { name: "Notes settings" })).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Kickoff board" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }));
    const again = await screen.findByRole("textbox", { name: "Name" });
    expect((again as HTMLInputElement).value).toBe("Kickoff board");
    fireEvent.change(again, { target: { value: "   " } });
    expect(onGrid.querySelector("[data-frame-title]")?.textContent).toBe("Notes");
    fireEvent.change(again, { target: { value: "" } });
    expect(onGrid.querySelector("[data-frame-title]")?.textContent).toBe("Notes");
    expect(onGrid.getAttribute("aria-label")).toBe("Notes");
  });

  it("rename: a face has no title row, so no Name field (H75 a)", async () => {
    const clock: WidgetInstance = { id: "c1", type: "clock", size: "2x2", x: 0, y: 0, config: {} };
    render(<Harness widgets={[clock]} />);
    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }));
    const box = screen.getByRole("dialog", { name: "Clock settings" });
    await waitFor(() => expect(within(box).getByRole("radiogroup", { name: "Size" })).toBeTruthy());
    expect(within(box).queryByRole("textbox", { name: "Name" })).toBeNull();
  });

  it("a titleless widget offers no Title row switch, and keeps its Name and sizes (HW-45)", async () => {
    const capture: WidgetInstance = {
      id: "q1",
      type: "quick-capture",
      size: "2x1",
      x: 0,
      y: 0,
      config: {},
    };
    render(<Harness widgets={[capture]} />);
    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }));
    const box = screen.getByRole("dialog", { name: "Quick capture settings" });
    await waitFor(() => expect(within(box).getByRole("radiogroup", { name: "Size" })).toBeTruthy());
    expect(within(box).queryByRole("radiogroup", { name: "Title row" })).toBeNull();
    expect(await within(box).findByRole("textbox", { name: "Name" })).toBeTruthy();
  });

  it("rename: a widget that draws its own title shows the name too", async () => {
    const today: WidgetInstance = {
      id: "t1",
      type: "today",
      size: "2x2",
      x: 0,
      y: 0,
      config: { name: "My day" },
    };
    render(
      <TooltipProvider>
        <DashboardSources value={makeMockDashboardData({})}>
          <WidgetFrame
            widget={today}
            preview={{
              outer: { width: 342, height: 322 },
              inner: { width: 340, height: 320 },
            }}
          />
        </DashboardSources>
      </TooltipProvider>,
    );
    await waitFor(() =>
      expect(document.querySelector("[data-tile-title]")?.textContent).toContain("My day"),
    );
    expect(document.querySelector("[data-tile-title]")?.textContent).not.toContain("Today");
  });

  it("an unset widget shows one Set up, which opens its settings", async () => {
    // HW-41: Weather's body loads in its own chunk, at 1×1 or 2×1.
    const weather: WidgetInstance = {
      id: "w1",
      type: "weather",
      size: "2x1",
      x: 0,
      y: 0,
      config: {},
    };
    render(<Harness widgets={[weather]} />);
    const setUp = await screen.findAllByRole("button", { name: "Set up" });
    expect(setUp).toHaveLength(1);
    fireEvent.click(setUp[0]);
    expect(screen.getByRole("dialog", { name: "Weather settings" })).toBeTruthy();
  });
});

describe("a field that owns Esc (HW-44)", () => {
  it("Esc in the habit name field cancels the name and keeps the box open", async () => {
    const HABITS: WidgetInstance = { id: "h", type: "habits", size: "2x2", x: 0, y: 0, config: {} };
    const { container } = render(<Harness widgets={[HABITS]} />);
    await screen.findByText("Stretch");
    fireEvent.click(tile(container, "h"));
    const box = screen.getByRole("dialog", { name: "Habits" });
    fireEvent.click(await within(box).findByRole("button", { name: "Add a habit" }));
    const field = within(box).getByRole("textbox", { name: "Name a habit" });
    fireEvent.keyDown(field, { key: "Escape", code: "Escape" });
    expect(screen.getByRole("dialog", { name: "Habits" })).toBeTruthy();
    expect(within(box).queryByRole("textbox", { name: "Name a habit" })).toBeNull();
  });
});
