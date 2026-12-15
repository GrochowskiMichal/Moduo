// HW-3 — the click model's guards and the host's upkeep, beside the frozen
// contract in expanded-view.test.tsx: a drag or a swipe isn't a click, a text
// selection isn't a click, Ctrl-click opens the module like ⌘-click, the box
// closes when its widget goes away, and Home hears when it opens and closes.

import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../context/dashboard-data-context";
import type { DashboardLayout, WidgetInstance } from "../engine/types";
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
afterEach(() => {
  window.removeEventListener(ENTITY_OPEN_EVENT, onOpen);
  window.getSelection()?.removeAllRanges();
});

function Home({
  widgets,
  onExpandedChange,
}: {
  widgets: WidgetInstance[];
  onExpandedChange?: (open: boolean) => void;
}) {
  const layout: DashboardLayout = { version: 2, pages: [{ id: "p1", widgets }] };
  return (
    <TooltipProvider>
      <DashboardSources value={makeMockDashboardData({ recentNotes: loadedSource([NOTE]) })}>
        <WidgetHost
          layout={layout}
          updateConfig={() => {}}
          resize={() => {}}
          onExpandedChange={onExpandedChange}
        >
          {widgets.map((w) => (
            <WidgetFrame key={w.id} widget={w} />
          ))}
        </WidgetHost>
      </DashboardSources>
    </TooltipProvider>
  );
}

function tile(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-widget-id="n1"]');
  if (!el) throw new Error("no tile");
  return el;
}

describe("the click model's guards", () => {
  it("a press that travelled (a drag or a swipe) doesn't expand", () => {
    const { container } = render(<Home widgets={[NOTES]} />);
    fireEvent.pointerDown(tile(container), { clientX: 10, clientY: 10 });
    fireEvent.click(tile(container), { clientX: 40, clientY: 12 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a small wobble is still a click", () => {
    const { container } = render(<Home widgets={[NOTES]} />);
    fireEvent.pointerDown(tile(container), { clientX: 10, clientY: 10 });
    fireEvent.click(tile(container), { clientX: 12, clientY: 11 });
    expect(screen.getByRole("dialog", { name: "Notes" })).toBeTruthy();
  });

  it("selecting text in the tile doesn't expand", () => {
    const { container } = render(<Home widgets={[NOTES]} />);
    const range = document.createRange();
    range.selectNodeContents(tile(container));
    window.getSelection()?.addRange(range);
    fireEvent.click(tile(container));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Ctrl-click off a Mac opens the module, like ⌘-click", () => {
    const { container } = render(<Home widgets={[NOTES]} />);
    fireEvent.click(tile(container), { ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opened).toEqual([{ to: "/notes" }]);
  });
});

describe("a double-click on a tile", () => {
  it("opens the box, and its second click presses nothing in it", () => {
    const { container } = render(<Home widgets={[NOTES]} />);
    fireEvent.click(tile(container), { detail: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }), { detail: 2 });
    expect(screen.getByRole("dialog", { name: "Notes" })).toBeTruthy();
  });
});

describe("the host", () => {
  it("closes the box when its widget goes away, and tells Home both ways", () => {
    const seen: boolean[] = [];
    const record = (open: boolean) => seen.push(open);
    const { container, rerender } = render(<Home widgets={[NOTES]} onExpandedChange={record} />);
    fireEvent.click(tile(container));
    expect(screen.getByRole("dialog", { name: "Notes" })).toBeTruthy();
    expect(seen.at(-1)).toBe(true);

    rerender(<Home widgets={[]} onExpandedChange={record} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(seen.at(-1)).toBe(false);
  });

  it("Back from settings keeps the box on the same widget", () => {
    const { container } = render(<Home widgets={[NOTES]} />);
    fireEvent.click(tile(container));
    fireEvent.click(screen.getByRole("button", { name: "Widget settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Notes" })).toBeTruthy();
  });
});
