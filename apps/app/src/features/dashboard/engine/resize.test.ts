// HW-5 (AC8, H60 a, H85 a) — resizing a tile in place: the corner, ⇧arrows and
// the Size picker all grow or shrink a tile from its top-left, snapping to the
// sizes it offers; a size that runs into a neighbour or off the grid is "No
// room" and nothing changes. Nothing you didn't touch ever moves.

import { describe, expect, it } from "@rstest/core";

import { stepSize } from "./keyboard";
import { placeNewAt, resizeInPlace, snapSize } from "./resize";
import type { WidgetInstance, WidgetSize } from "./types";

const w = (id: string, size: WidgetSize, x: number, y: number): WidgetInstance => ({
  id,
  type: "notes",
  size,
  x,
  y,
  config: {},
});

const at = (widgets: WidgetInstance[] | null, id: string) =>
  widgets?.find((x) => x.id === id) ?? null;

// a a . . b b c c
// a a . . b b c c
// . . . . . . . .
// . . . . . . . .
const PAGE = [w("a", "2x2", 0, 0), w("b", "2x2", 4, 0), w("c", "2x2", 6, 0)];

describe("resize in place (AC8, H85 a)", () => {
  it("grows from the top-left into free cells, and nothing else moves", () => {
    const next = resizeInPlace(PAGE, "a", "4x2");
    expect(at(next, "a")).toMatchObject({ size: "4x2", x: 0, y: 0 });
    expect(at(next, "b")).toMatchObject({ size: "2x2", x: 4, y: 0 });
    expect(at(next, "c")).toMatchObject({ size: "2x2", x: 6, y: 0 });
    expect(at(resizeInPlace(PAGE, "a", "4x4"), "a")).toMatchObject({ size: "4x4", x: 0, y: 0 });
  });

  it("is no room when the new size runs into a neighbour or off the grid", () => {
    // b at 4×2 would cover c.
    expect(resizeInPlace(PAGE, "b", "4x2")).toBeNull();
    // c at 4×2 would run off the right edge.
    expect(resizeInPlace(PAGE, "c", "4x2")).toBeNull();
    // a at 8×2 would cover b and c.
    expect(resizeInPlace(PAGE, "a", "8x2")).toBeNull();
  });

  it("shrinks in place and leaves the freed cells empty", () => {
    const page = [w("a", "4x4", 0, 0), w("b", "2x2", 4, 2)];
    const next = resizeInPlace(page, "a", "2x2");
    expect(at(next, "a")).toMatchObject({ size: "2x2", x: 0, y: 0 });
    expect(at(next, "b")).toMatchObject({ x: 4, y: 2 });
  });

  it("never changes its input, and an unknown id is no room", () => {
    const before = structuredClone(PAGE);
    resizeInPlace(PAGE, "a", "4x4");
    expect(PAGE).toEqual(before);
    expect(resizeInPlace(PAGE, "nope", "4x2")).toBeNull();
    expect(at(resizeInPlace(PAGE, "a", "2x2"), "a")?.size).toBe("2x2");
  });

  it("⇧arrows step through the same rule as the corner (parity)", () => {
    const sizes: WidgetSize[] = ["2x2", "4x2", "4x4"];
    // b can't take 4×2 or 4×4 beside c: the keys find no room either.
    expect(stepSize(PAGE, "b", sizes, 1)).toBeNull();
    // a grows to 4×2 and the others stay put.
    const next = stepSize(PAGE, "a", sizes, 1);
    expect(at(next, "a")?.size).toBe("4x2");
    expect(at(next, "b")).toMatchObject({ x: 4, y: 0 });
  });
});

describe("snap to the offered sizes (AC8, H60 a)", () => {
  const sizes: WidgetSize[] = ["2x2", "4x2", "4x4"];

  it("picks the offered size nearest the corner's reach, in cells", () => {
    expect(snapSize(sizes, 2, 2)).toBe("2x2");
    expect(snapSize(sizes, 3.3, 2.1)).toBe("4x2");
    expect(snapSize(sizes, 4.2, 3.6)).toBe("4x4");
    // Past the biggest it stays the biggest; under the smallest, the smallest.
    expect(snapSize(sizes, 9, 9)).toBe("4x4");
    expect(snapSize(sizes, 0.2, 0.2)).toBe("2x2");
  });

  it("only ever offers the widget's own sizes", () => {
    expect(snapSize(["2x2"], 8, 2)).toBe("2x2");
    expect(snapSize(["2x1", "4x2"], 2.2, 1.1)).toBe("2x1");
    expect(snapSize(["2x2", "8x2"], 7, 2)).toBe("8x2");
  });

  it("a tie goes to the smaller size", () => {
    expect(snapSize(sizes, 3, 2)).toBe("2x2");
  });
});

describe("place a new widget at a cell (gallery drag, AC8)", () => {
  const add = { id: "n", type: "clock" as const, size: "2x2" as const, config: {} };

  it("lands at the cell when it's free", () => {
    const next = placeNewAt(PAGE, add, { x: 2, y: 2 });
    expect(at(next, "n")).toMatchObject({ size: "2x2", x: 2, y: 2 });
    expect(next).toHaveLength(4);
  });

  it("makes room the way a moved tile does, and is null when the page has none", () => {
    const next = placeNewAt(PAGE, add, { x: 0, y: 0 });
    expect(next).not.toBeNull();
    expect(at(next, "n")).toBeTruthy();
    const full = [w("a", "8x2", 0, 0), w("b", "8x2", 0, 2)];
    expect(placeNewAt(full, add, { x: 0, y: 0 })).toBeNull();
  });
});
