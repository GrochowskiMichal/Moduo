// NV-13 contract tests (specs/native-visual-parity.md, AC10): the Board is judged by the centre
// region of two scenes: a project's board by status (Backlog folded, cards with their meta), and
// the same project with lanes by priority, opened from a saved view whose Display carries the lanes,
// so both players reach it the same way. Pure: no stack, no browser.

import { describe, expect, it } from "bun:test";

import { PARITY_FIXTURE } from "./fixture";
import { loadScenes } from "./scenes";

const file = loadScenes();
const scene = (id: string) => file.scenes.find((s) => s.id === id);

describe("board parity", () => {
  it("the project board judges the centre", () => {
    const board = scene("project-board")!;
    expect(board.layout).toBe("board");
    expect(board.regions).toContain("centre");
  });

  it("a lanes scene judges the centre of a board with lanes", () => {
    const lanes = scene("board-lanes");
    expect(lanes).toBeTruthy();
    expect(lanes!.layout).toBe("board");
    expect(lanes!.regions).toContain("centre");
    expect(lanes!.place.startsWith("view:")).toBe(true);
  });

  it("its saved view carries lanes by priority, and both players open it", () => {
    const lanes = scene("board-lanes")!;
    const name = lanes.place.slice("view:".length);
    const view = PARITY_FIXTURE.views.find((v) => v.name === name);
    expect(view?.display).toMatchObject({
      layout: "board",
      boardLanes: "priority",
    });
    expect(lanes.web.path).toContain(`{view:${name}}`);
    expect(lanes.native.steps).toContainEqual({ do: "place", view: name });
  });
});
