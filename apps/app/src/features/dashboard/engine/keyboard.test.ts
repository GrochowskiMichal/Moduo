// HW-4 (AC11) — the geometry behind Home's keys: where an arrow goes, and
// edit mode's moves and resizes, which always do something visible or nothing.

import { describe, expect, it } from "@rstest/core";

import { inReadingOrder, moveTile, neighbourTile, stepSize } from "./keyboard";
import type { WidgetInstance, WidgetSize } from "./types";

const w = (id: string, size: WidgetSize, x: number, y: number): WidgetInstance => ({
  id,
  type: "clock",
  size,
  x,
  y,
  config: {},
});

// a a b b c c c c
// a a b b c c c c
// d d d d e e f f
// d d d d e e f f
const PAGE = [
  w("c", "4x2", 4, 0),
  w("a", "2x2", 0, 0),
  w("e", "2x2", 4, 2),
  w("b", "2x2", 2, 0),
  w("d", "4x2", 0, 2),
  w("f", "2x2", 6, 2),
];

const at = (widgets: WidgetInstance[] | null, id: string) => {
  const found = widgets?.find((x) => x.id === id);
  return found ? { x: found.x, y: found.y, size: found.size } : null;
};

describe("Home's keys (HW-4)", () => {
  it("orders tiles top to bottom, then left to right", () => {
    expect(inReadingOrder(PAGE).map((x) => x.id)).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("moves to the nearest tile that shares the rows or columns", () => {
    expect(neighbourTile(PAGE, "a", "right")).toBe("b");
    expect(neighbourTile(PAGE, "b", "right")).toBe("c");
    expect(neighbourTile(PAGE, "b", "left")).toBe("a");
    expect(neighbourTile(PAGE, "a", "down")).toBe("d");
    expect(neighbourTile(PAGE, "b", "down")).toBe("d");
    // c spans e and f below it: the one lined up with its left edge.
    expect(neighbourTile(PAGE, "c", "down")).toBe("e");
    expect(neighbourTile(PAGE, "f", "up")).toBe("c");
    expect(neighbourTile(PAGE, "e", "left")).toBe("d");
  });

  it("stops at the page's edge", () => {
    expect(neighbourTile(PAGE, "a", "left")).toBeNull();
    expect(neighbourTile(PAGE, "c", "right")).toBeNull();
    expect(neighbourTile(PAGE, "a", "up")).toBeNull();
    expect(neighbourTile(PAGE, "d", "down")).toBeNull();
    expect(neighbourTile(PAGE, "missing", "down")).toBeNull();
  });

  it("goes past a gap to a tile that isn't lined up when nothing else is there", () => {
    const sparse = [w("a", "2x1", 0, 0), w("b", "2x1", 6, 3)];
    expect(neighbourTile(sparse, "a", "right")).toBe("b");
    expect(neighbourTile(sparse, "a", "down")).toBe("b");
    expect(neighbourTile(sparse, "b", "up")).toBe("a");
  });

  it("swaps a tile with its neighbour, as a drag would", () => {
    const next = moveTile(PAGE, "a", "right");
    expect(at(next, "a")).toEqual({ x: 2, y: 0, size: "2x2" });
    expect(at(next, "b")).toEqual({ x: 0, y: 0, size: "2x2" });

    const down = moveTile([w("a", "2x2", 0, 0), w("b", "2x2", 0, 2)], "a", "down");
    expect(at(down, "a")).toEqual({ x: 0, y: 2, size: "2x2" });
    expect(at(down, "b")).toEqual({ x: 0, y: 0, size: "2x2" });
  });

  it("does nothing where the tile can't go, or where gravity would put it back", () => {
    expect(moveTile(PAGE, "a", "left")).toBeNull();
    expect(moveTile(PAGE, "a", "up")).toBeNull();
    // Alone on its row with room to the right: gravity pulls it back to the left.
    expect(moveTile([w("a", "2x2", 0, 0)], "a", "right")).toBeNull();
    expect(moveTile(PAGE, "missing", "right")).toBeNull();
  });

  it("steps through the widget's own sizes, skipping one with no room", () => {
    const alone = [w("a", "2x2", 0, 0)];
    const sizes: WidgetSize[] = ["2x2", "4x2", "4x4"];
    expect(at(stepSize(alone, "a", sizes, 1), "a")?.size).toBe("4x2");
    expect(at(stepSize([w("a", "4x2", 0, 0)], "a", sizes, -1), "a")?.size).toBe("2x2");
    // Already the biggest (or the smallest) it may be.
    expect(stepSize([w("a", "4x4", 0, 0)], "a", sizes, 1)).toBeNull();
    expect(stepSize(alone, "a", sizes, -1)).toBeNull();
    // A full page has no room for 4×2 or 4×4 beside the others.
    const full = [w("a", "2x2", 0, 0), ...PAGE.filter((x) => x.id !== "a")];
    expect(stepSize(full, "a", sizes, 1)).toBeNull();
  });
});
