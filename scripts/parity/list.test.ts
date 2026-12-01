// NV-10 contract tests (specs/native-visual-parity.md, AC8): the List is judged by the centre
// region of three scenes: the Inbox (its note, sources, no project cell), a project grouped by
// section with PAR-1 selected (every row cell, the completed line), and My tasks grouped by status
// with In progress folded. Pure: no stack, no browser.

import { describe, expect, it } from "bun:test";

import { loadScenes } from "./scenes";

const file = loadScenes();
const scene = (id: string) => file.scenes.find((s) => s.id === id);

describe("list parity", () => {
  it("each list scene judges the centre", () => {
    for (const id of [
      "inbox-list",
      "project-list-grouped",
      "my-tasks-folded",
    ]) {
      expect(scene(id)?.layout).toBe("list");
      expect(scene(id)?.regions).toContain("centre");
    }
  });

  it("both players fold My tasks' In progress group", () => {
    const folded = scene("my-tasks-folded")!;
    expect(folded.web.steps).toContainEqual({
      do: "fold",
      group: "In progress",
    });
    expect(folded.native.steps).toContainEqual({
      do: "fold",
      group: "In progress",
    });
  });

  it("the project scene selects PAR-1, so its row shows every cell", () => {
    const grouped = scene("project-list-grouped")!;
    expect(grouped.task).toBe("PAR-1");
    expect(grouped.native.steps).toContainEqual({
      do: "select",
      task: "PAR-1",
    });
  });
});
