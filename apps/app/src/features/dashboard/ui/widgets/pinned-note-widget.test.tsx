// HW-53 — the live Pinned note tile, drawn through the data context: nothing
// picked, a pick not read yet, a deleted note, an empty one, a note with its
// checklist (the first open item is the tile's one step, a tick goes through
// Notes' write and shows at once), view only and archived (no controls), and
// a link that is only ever opened as http(s).
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { type PinnedNote, type PinnedNotesRead, pinNotePatch } from "@/features/notes/pinned";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetInstance, WidgetSize } from "../../engine/types";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { PINNED_CHECKLIST, PINNED_EDGES, PINNED_KICKOFF } from "./pinned-note-sample";
import { PinnedNoteWidget } from "./pinned-note-widget";

const tickPinnedCheck = rs.fn(() => Promise.resolve("done"));
rs.mock("@/features/notes/pinned-io", () => ({ tickPinnedCheck }));
rs.mock("@/lib/runtime", () => ({ getRuntime: () => ({}) }));

beforeEach(() => {
  tickPinnedCheck.mockClear();
});
afterEach(cleanup);

const read = (note: PinnedNote): PinnedNotesRead => ({
  notes: { [note.id]: { state: "ok", note } },
  covered: [note.id],
});

function Live({
  config,
  source,
  canWrite = true,
  size = "2x2",
}: {
  config: Record<string, unknown>;
  source?: PinnedNotesRead;
  canWrite?: boolean;
  size?: WidgetSize;
}) {
  const widget: WidgetInstance = { id: "w-pin", type: "pinned-note", size, x: 0, y: 0, config };
  const data = makeMockDashboardData(source ? { pinnedNotes: loadedSource(source) } : {});
  return (
    <DashboardSources value={data}>
      <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
        <PinnedNoteWidget widget={widget} size={size} canWrite={canWrite} updateConfig={() => {}} />
      </TileBoxProvider>
    </DashboardSources>
  );
}

const pick = (note: PinnedNote) => pinNotePatch(note.id, note.title);

describe("the live Pinned note", () => {
  it("with nothing picked, asks for a note", () => {
    render(<Live config={{}} />);
    expect(screen.getByText("Pin a note to keep it here")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose a note" })).toBeTruthy();
  });

  it("a pick the source hasn't read yet is loading, never another note", () => {
    render(<Live config={pinNotePatch("n-new", "New")} source={read(PINNED_KICKOFF)} />);
    expect(screen.queryByText(PINNED_KICKOFF.title)).toBeNull();
    expect(screen.queryByText("The note was deleted")).toBeNull();
  });

  it("a deleted note says so, with Choose another", () => {
    const source: PinnedNotesRead = { notes: { gone: { state: "gone" } }, covered: ["gone"] };
    render(<Live config={pinNotePatch("gone", "Old")} source={source} />);
    expect(screen.getByText("The note was deleted")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose another" })).toBeTruthy();
    expect(screen.queryByText("Old")).toBeNull();
  });

  it("a note it couldn't read is this tile's error, with Try again", () => {
    const source: PinnedNotesRead = { notes: { bad: { state: "error" } }, covered: ["bad"] };
    render(<Live config={pinNotePatch("bad", "Bad")} source={source} />);
    expect(screen.getByText("Couldn't load the note")).toBeTruthy();
  });

  it("an empty note says so", () => {
    const empty = { ...PINNED_KICKOFF, blocks: [] };
    render(<Live config={pick(empty)} source={read(empty)} />);
    expect(screen.getByText("This note is empty")).toBeTruthy();
  });

  it("shows the note: its title, its page, its blocks", () => {
    render(<Live config={pick(PINNED_KICKOFF)} source={read(PINNED_KICKOFF)} size="4x4" />);
    expect(screen.getByText("Northwind relaunch: kickoff")).toBeTruthy();
    expect(screen.getByText("Northwind")).toBeTruthy();
    expect(screen.getAllByText("Decisions").length).toBeGreaterThan(0);
  });

  it("its checklist ticks in one step; the first open item is the tile's one step", async () => {
    render(<Live config={pick(PINNED_CHECKLIST)} source={read(PINNED_CHECKLIST)} size="4x4" />);
    const rings = screen.getAllByRole("checkbox");
    expect(rings.length).toBe(9);
    const steps = rings.filter((r) => r.hasAttribute("data-one-step"));
    expect(steps.length).toBe(1);
    const first = steps[0] as HTMLElement;
    expect(first.getAttribute("aria-label")).toBe("Redirects from the old site");
    expect(first.getAttribute("aria-checked")).toBe("false");
    await act(async () => {
      fireEvent.click(first);
    });
    expect(tickPinnedCheck).toHaveBeenCalledWith({}, "ws-mock", "note-launch", {
      index: 3,
      text: "Redirects from the old site",
      checked: true,
    });
    expect(
      screen
        .getByRole("checkbox", { name: "Redirects from the old site" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("view only draws the rings but never as controls, and says so", () => {
    render(
      <Live
        config={pick(PINNED_CHECKLIST)}
        source={read(PINNED_CHECKLIST)}
        canWrite={false}
        size="4x4"
      />,
    );
    expect(screen.queryAllByRole("checkbox")).toEqual([]);
    expect(screen.getByText("View only")).toBeTruthy();
  });

  it("an archived note reads, never ticks", () => {
    const archived = { ...PINNED_CHECKLIST, archived: true };
    render(<Live config={pick(archived)} source={read(archived)} size="4x4" />);
    expect(screen.queryAllByRole("checkbox")).toEqual([]);
    expect(screen.getByText("Archived")).toBeTruthy();
  });

  it("an http link is a link; any other scheme stays text", () => {
    render(<Live config={pick(PINNED_EDGES)} source={read(PINNED_EDGES)} size="4x4" />);
    const link = screen.getByRole("link", { name: "the shared folder" });
    expect(link.getAttribute("href")).toBe("https://example.com/brief");
    expect(screen.queryByRole("link", { name: "a mail link" })).toBeNull();
    expect(link.parentElement?.textContent).toContain("a mail link");
    // A task line is drawn, never ticked from here.
    expect(screen.queryByRole("checkbox", { name: "Send the revised scope (a task)" })).toBeNull();
  });
});
