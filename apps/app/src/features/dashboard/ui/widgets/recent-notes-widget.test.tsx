// HW-36 — the live Recent notes tile, drawn through the data context: Notes'
// recent rows last touched first with their first line and globe, archived
// ones left out, the quiet empty state, a first failure, and ⌘-click opening
// the note in Notes.
import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { RecentNoteRow } from "@/features/notes/home";
import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetSource } from "../../context/use-source";
import type { WidgetInstance, WidgetSize } from "../../engine/types";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { RecentNotesWidget } from "./recent-notes-widget";

afterEach(cleanup);

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

function row(p: Partial<RecentNoteRow> & { id: string }): RecentNoteRow {
  return {
    id: p.id,
    title: p.title ?? p.id,
    bodyText: p.bodyText ?? "",
    updatedAt: p.updatedAt ?? hoursAgo(30),
    isArchived: p.isArchived ?? false,
    publishedAt: p.publishedAt ?? null,
  };
}

const WIDGET: WidgetInstance = {
  id: "w-notes",
  type: "recent-notes",
  size: "2x2",
  x: 0,
  y: 0,
  config: {},
};

function Live({
  rows = [],
  source,
  size = "2x2",
}: {
  rows?: RecentNoteRow[];
  source?: WidgetSource<RecentNoteRow[]>;
  size?: WidgetSize;
}) {
  return (
    <DashboardSources value={makeMockDashboardData({ recentNotes: source ?? loadedSource(rows) })}>
      <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
        <RecentNotesWidget
          widget={{ ...WIDGET, size }}
          size={size}
          canWrite
          updateConfig={() => {}}
        />
      </TileBoxProvider>
    </DashboardSources>
  );
}

describe("the live Recent notes tile", () => {
  it("says there are no notes yet, quietly, with no shortcut", () => {
    render(<Live />);
    expect(screen.getByText("No notes yet")).toBeTruthy();
    expect(screen.queryByText(/⌘/)).toBeNull();
  });

  it("lists notes last touched first, with their first line and a globe when published", () => {
    render(
      <Live
        rows={[
          row({ id: "a", title: "Brand deck outline", updatedAt: hoursAgo(80) }),
          row({
            id: "b",
            title: "Phase 2 risks",
            bodyText: "Phase 2 risks\nTimeline slips if the copy is late.",
            updatedAt: hoursAgo(30),
            publishedAt: hoursAgo(40),
          }),
          row({ id: "c", title: "Archived plan", isArchived: true }),
        ]}
      />,
    );
    const titles = screen
      .getAllByText(/Brand deck outline|Phase 2 risks/)
      .map((el) => el.textContent);
    expect(titles).toEqual(["Phase 2 risks", "Brand deck outline"]);
    expect(screen.getByText("Timeline slips if the copy is late.")).toBeTruthy();
    expect(screen.getAllByRole("img", { name: "Published" })).toHaveLength(1);
    expect(screen.queryByText("Archived plan")).toBeNull();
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
    expect(screen.getByText("Couldn't load your notes")).toBeTruthy();
  });

  it("opens the note in Notes on ⌘-click", () => {
    const opened: unknown[] = [];
    const onOpen = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(ENTITY_OPEN_EVENT, onOpen);
    try {
      render(<Live size="2x1" rows={[row({ id: "n1", title: "Phase 2 risks" })]} />);
      const button = screen.getByRole("button", { name: /Phase 2 risks/ });
      fireEvent.click(button, { metaKey: true });
      expect(opened).toEqual([{ type: "note", id: "n1" }]);
    } finally {
      window.removeEventListener(ENTITY_OPEN_EVENT, onOpen);
    }
  });
});
