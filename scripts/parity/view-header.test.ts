// NV-9 contract tests (specs/native-visual-parity.md, AC7): the view header is judged as a region
// of its own (title and count, icon buttons, view switch, + New) in every layout, and a scene with a
// centre under 576 px judges the narrow form. Pure: no stack, no browser.

import { describe, expect, it } from "bun:test";

import { NATIVE_REGION_IDS } from "./run";
import { loadScenes, REGIONS } from "./scenes";

const file = loadScenes();
const scene = (id: string) => file.scenes.find((s) => s.id === id);

describe("view header parity", () => {
  it("the header is a region, boxed natively by view-header", () => {
    expect([...REGIONS]).toContain("header");
    expect(file.regions).toContain("header");
    expect(NATIVE_REGION_IDS.header).toBe("view-header");
  });

  it("every layout's scene judges the header", () => {
    for (const id of ["inbox-list", "project-list-grouped", "project-board", "project-timeline"]) {
      expect(scene(id)?.regions).toContain("header");
    }
  });

  it("a narrow-centre scene judges the header's narrow form", () => {
    const narrow = scene("narrow-header");
    expect(narrow).toBeTruthy();
    // The smallest window layouts are designed for, with the detail pane open: the centre is
    // well under 576 px (1280 wide leaves it 678).
    expect(narrow!.window).toEqual({ width: 1024, height: file.window.height });
    expect(narrow!.detail).toBe(true);
    expect(narrow!.regions).toContain("header");
  });
});
