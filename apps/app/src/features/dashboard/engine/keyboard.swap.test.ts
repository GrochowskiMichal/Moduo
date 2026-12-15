import { describe, expect, test } from "@rstest/core";

import { moveTile } from "./keyboard";
import type { WidgetInstance } from "./types";

const w = (id: string, size: string, x: number, y: number) =>
  ({ id, type: "clock", size, x, y, config: {} }) as unknown as WidgetInstance;

const at = (widgets: WidgetInstance[] | null) =>
  Object.fromEntries((widgets ?? []).map((x) => [x.id, [x.x, x.y]]));

describe("moveTile swaps with a tile of the same span beside it", () => {
  // a a b b
  // a a b b
  // c c
  // c c
  const page = [w("a", "2x2", 0, 0), w("b", "2x2", 2, 0), w("c", "2x2", 0, 2)];

  test("left: b and a trade places, c stays put", () => {
    expect(at(moveTile(page, "b", "left"))).toEqual({ a: [2, 0], b: [0, 0], c: [0, 2] });
  });

  test("down: a and c trade places", () => {
    expect(at(moveTile(page, "a", "down"))).toEqual({ a: [0, 2], b: [2, 0], c: [0, 0] });
  });

  test("a wider tile beside a narrower one of the same height", () => {
    // a a a a b b
    // a a a a b b
    const wide = [w("a", "4x2", 0, 0), w("b", "2x2", 4, 0)];
    expect(at(moveTile(wide, "b", "left"))).toEqual({ a: [2, 0], b: [0, 0] });
  });
});
