// HW-50: rows under their group's label (a day, a list), fitted as the
// studio's `g5pack` / `g5fit` do: the richest row that fits every item, else
// whole rows of the last variant under each label, a group starting only with
// its label and one row, and a pinned "N more", never "1 more".

import { describe, expect, it } from "@rstest/core";

import { fitGroups, GROUP_LABEL_H } from "./fit-groups";

const ONE = { lines: 1, height: 34 };
const TWO = { lines: 2, height: 54 };
const HEAD = GROUP_LABEL_H;

describe("fitGroups", () => {
  it("labels a group 28 px tall", () => {
    expect(GROUP_LABEL_H).toBe(28);
  });

  it("takes two-line rows when every group fits that way", () => {
    // 2 labels + 3 rows: 2 × 28 + 3 × 54 = 218
    expect(fitGroups([1, 2], 218, [TWO, ONE])).toEqual({ variant: TWO, shown: [1, 2], more: 0 });
  });

  it("falls back to one-line rows when two lines don't fit them all", () => {
    // 2 × 28 + 3 × 34 = 158 fits; two lines (218) doesn't
    expect(fitGroups([1, 2], 200, [TWO, ONE])).toEqual({ variant: ONE, shown: [1, 2], more: 0 });
  });

  it("stops at the first group it can't finish, with N more pinned below", () => {
    // room for rows: 200 − 32 = 168. Group 1: 28 + 34 = 62 (106 left). Group 2:
    // (106 − 28) / 34 = 2 of 4 shown, so it stops there.
    expect(fitGroups([1, 4, 3], 200, [TWO, ONE])).toEqual({
      variant: ONE,
      shown: [1, 2, 0],
      more: 5,
    });
  });

  it("starts a group only with its label and one row", () => {
    // 168 for rows: group 1 takes 28 + 3 × 34 = 130, 38 left < 28 + 34
    expect(fitGroups([3, 2], 200, [ONE])).toEqual({ variant: ONE, shown: [3, 0], more: 2 });
  });

  it("never leaves 1 more: one row fewer, and a label left with no row goes", () => {
    // 168 for rows: group 1 (2 rows) 96, 72 left: group 2 gets 1 row of its 1
    // → all but group 3's single row shown = 1 more, so group 2's row goes too.
    expect(fitGroups([2, 1, 1], 200, [ONE])).toEqual({ variant: ONE, shown: [2, 0, 0], more: 2 });
    for (let a = 0; a <= 6; a++) {
      for (let b = 0; b <= 6; b++) {
        for (let h = 0; h <= 480; h += 7) {
          const sizes = [a, b, 2];
          const fit = fitGroups(sizes, h, [TWO, ONE]);
          expect(fit.more).not.toBe(1);
          const shown = fit.shown.reduce((s, n) => s + n, 0);
          expect(shown + fit.more).toBe(fit.more === 0 && shown === 0 ? shown : a + b + 2);
          const used =
            fit.shown.reduce((s, n) => s + (n > 0 ? HEAD + n * fit.variant.height : 0), 0) +
            (fit.more ? 32 : 0);
          expect(used).toBeLessThanOrEqual(Math.max(h, 0));
          // A group is drawn only with at least one row, and only after a full one.
          fit.shown.forEach((n, i) => {
            if (n > 0 && i > 0) expect(fit.shown[i - 1]).toBe(sizes[i - 1]);
          });
        }
      }
    }
  });

  it("shows nothing (shown all 0, more 0) when not even one row fits", () => {
    expect(fitGroups([1], 40, [ONE])).toEqual({ variant: ONE, shown: [0], more: 0 });
    expect(fitGroups([3], 50, [ONE])).toEqual({ variant: ONE, shown: [0], more: 0 });
  });

  it("skips empty groups and keeps their place in `shown`", () => {
    expect(fitGroups([0, 1], 62, [ONE])).toEqual({ variant: ONE, shown: [0, 1], more: 0 });
  });
});
