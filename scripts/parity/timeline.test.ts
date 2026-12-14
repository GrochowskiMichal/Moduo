// NV-14 contract tests (specs/native-visual-parity.md, AC11): the Timeline is judged by the
// centre region of a project's timeline, opened the same way by both players. Pure.

import { describe, expect, it } from "bun:test";

import { loadScenes } from "./scenes";

const scene = (id: string) => loadScenes().scenes.find((s) => s.id === id);

describe("timeline parity", () => {
  it("the project timeline judges the centre and the header", () => {
    const tl = scene("project-timeline")!;
    expect(tl.layout).toBe("timeline");
    expect(tl.regions).toContain("centre");
    expect(tl.regions).toContain("header");
  });

  it("both players open the project, then the Timeline", () => {
    const tl = scene("project-timeline")!;
    expect(tl.native.steps).toContainEqual({ do: "layout", layout: "timeline" });
    expect(tl.web.steps).toContainEqual({ do: "layout", layout: "timeline" });
  });
});
