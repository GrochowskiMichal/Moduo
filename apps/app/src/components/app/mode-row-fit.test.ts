import { describe, expect, it } from "@rstest/core";

import { modeRowFit, type ModeRowSizes } from "./mode-row-fit";

// Roughly the Tasks bulk row at the default density: six actions with keys,
// "More", "4 selected, Esc clears" after a 8 px margin, 4 px gaps, 1 px hairlines.
const tasksBulk: ModeRowSizes = {
  actions: [108, 84, 92, 76, 70, 92, 66, 80],
  more: 62,
  separator: 1,
  gap: 4,
  note: 8 + 132,
};

/** The row's width with `count` actions inline (what the rule must keep under the room). */
function rowWidth(sizes: ModeRowSizes, count: number): number {
  const inline = sizes.actions.slice(0, count).reduce<number>((a, w) => a + (w ?? 0), 0);
  const hidden = sizes.actions.length - count > 0;
  const items = count + Math.max(count - 1, 0) + (hidden ? 1 : 0) + (sizes.note > 0 ? 1 : 0);
  return (
    inline +
    Math.max(count - 1, 0) * sizes.separator +
    (hidden ? sizes.more : 0) +
    sizes.note +
    Math.max(items - 1, 0) * sizes.gap
  );
}

describe("modeRowFit", () => {
  it("shows the cap when there's room (six, the rest under More)", () => {
    expect(modeRowFit(tasksBulk, 2000)).toBe(6);
  });

  it("moves the last actions under More when the centre is short (the 1024 px case)", () => {
    const full = rowWidth(tasksBulk, 6);
    // Room for five, not six: one more goes under More, and the row fits.
    const room = full - 50;
    const count = modeRowFit(tasksBulk, room);
    expect(count).toBe(5);
    expect(rowWidth(tasksBulk, count)).toBeLessThanOrEqual(room);
  });

  it("reserves More's width the moment anything overflows", () => {
    // Four actions, no More at all when they fit…
    const four: ModeRowSizes = { ...tasksBulk, actions: [100, 100, 100, 100], note: 0 };
    const allFit = 400 + 3 + 3 * 2 * 4;
    expect(modeRowFit(four, allFit)).toBe(4);
    // …one pixel short, and the fourth leaves; More (62) must fit beside the three.
    expect(modeRowFit(four, allFit - 1)).toBe(3);
    expect(rowWidth(four, 3)).toBeLessThanOrEqual(allFit - 1);
  });

  it("keeps at least one action inline however short the room", () => {
    expect(modeRowFit(tasksBulk, 10)).toBe(1);
  });

  it("never shows more than there are, nor past the cap", () => {
    expect(modeRowFit({ ...tasksBulk, actions: [80, 80] }, 2000)).toBe(2);
    expect(modeRowFit(tasksBulk, 2000, 3)).toBe(3);
    expect(modeRowFit({ ...tasksBulk, actions: [] }, 2000)).toBe(0);
  });

  it("treats a width it hasn't measured yet as fitting, so it renders and gets measured", () => {
    const unmeasured: ModeRowSizes = { ...tasksBulk, actions: [108, undefined, 92] };
    expect(modeRowFit(unmeasured, 400)).toBe(3);
  });
});
