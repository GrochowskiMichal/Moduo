// HW-2 · "fit rules" (AC3, AC14): the kit's pure rules, ported from the widget
// studio (studio-group1.js `PAD`, `TITLE_MIN`, `LCMIN`, `fitRows`;
// studio-group4.js `fitBig`). Rows fit by height and never leave "1 more", the
// title row hides below 160 px, a list splits at 860 px and goes to two
// columns at 1700 px inside, and big numbers snap to five steps.

import { describe, expect, it } from "@rstest/core";

import {
  DISPLAY_STEPS,
  fitRows,
  layoutFor,
  MORE_LINE_H,
  moreLabel,
  pickDisplayStep,
  rowHeights,
  snapDisplay,
  SPLIT_MIN,
  tilePadding,
  TITLE_MIN,
  TITLE_ROW_H,
  TWO_COLUMNS_MIN,
} from "./fit";

const ONE = { lines: 1, height: 34 };
const TWO = { lines: 2, height: 54 };

describe("fit rules", () => {
  describe("fitRows: rows keep their height and fit by height", () => {
    it("shows every item in the richest variant that fits them all", () => {
      expect(fitRows(3, 200, [TWO, ONE])).toEqual({ variant: TWO, shown: 3, more: 0 });
    });

    it("falls back to the next variant when the richest doesn't fit everything", () => {
      // 4 × 54 = 216 > 200, 4 × 34 = 136 ≤ 200
      expect(fitRows(4, 200, [TWO, ONE])).toEqual({ variant: ONE, shown: 4, more: 0 });
    });

    it("leaves room for the pinned more line when the items don't all fit", () => {
      // (200 − 32) / 34 = 4.9 → 4 rows, 6 more
      const fit = fitRows(10, 200, [TWO, ONE]);
      expect(fit).toEqual({ variant: ONE, shown: 4, more: 6 });
      expect(fit.shown * fit.variant.height + MORE_LINE_H).toBeLessThanOrEqual(200);
    });

    it("never 1 more: shows the row when it fits instead of the line", () => {
      // 5 rows: (180 − 32) / 34 = 4 → would be "1 more"; 5 × 34 = 170 fits
      expect(fitRows(5, 180, [ONE])).toEqual({ variant: ONE, shown: 5, more: 0 });
    });

    it("never 1 more: drops one more row when the last one doesn't fit", () => {
      // 3 rows in 100 px: 2 fit beside the more line, 3 × 34 = 102 doesn't fit → 1 row, 2 more
      expect(fitRows(3, 100, [ONE])).toEqual({ variant: ONE, shown: 1, more: 2 });
    });

    it("never 1 more, even when not one row fits: then nothing, and the widget picks another layout", () => {
      expect(fitRows(1, 20, [ONE])).toEqual({ variant: ONE, shown: 0, more: 0 });
      // 5 rows in 40 px: no row fits beside the more line → not a lone "5 more"
      expect(fitRows(5, 40, [ONE])).toEqual({ variant: ONE, shown: 0, more: 0 });
    });

    it("never returns 1 more for any count or height", () => {
      for (let n = 0; n <= 20; n++) {
        for (let h = 0; h <= 600; h += 7) {
          const fit = fitRows(n, h, [TWO, ONE]);
          expect(fit.more).not.toBe(1);
          // Every item is a row or counted in "more", unless not even one row fits.
          if (fit.shown + fit.more !== n) expect(fit).toMatchObject({ shown: 0, more: 0 });
          // A lone "N more" with no rows is never drawn.
          if (fit.shown === 0) expect(fit.more).toBe(0);
          expect(fit.shown).toBeGreaterThanOrEqual(0);
          const used = fit.shown * fit.variant.height + (fit.more ? MORE_LINE_H : 0);
          if (fit.shown > 0) expect(used).toBeLessThanOrEqual(h);
        }
      }
    });

    it("takes a custom height for the more line (a foot with buttons)", () => {
      expect(fitRows(10, 200, [ONE], { moreHeight: 40 }).shown).toBe(4);
      expect(fitRows(10, 210, [ONE], { moreHeight: 40 }).shown).toBe(5);
    });
  });

  describe("row heights per density", () => {
    it("are fixed per density and tighten as density does", () => {
      const c = rowHeights("comfortable");
      const m = rowHeights("compact");
      const d = rowHeights("dense");
      expect(c).toEqual({ one: 34, two: 54 });
      expect(m).toEqual({ one: 30, two: 48 });
      expect(d.one).toBeLessThanOrEqual(m.one);
      expect(d.two).toBeLessThanOrEqual(m.two);
    });
  });

  describe("layoutFor: a tile's layout from its size in pixels", () => {
    it("pads 12 px on a small tile and 16 px otherwise", () => {
      expect(tilePadding({ width: 190, height: 300 })).toBe(12);
      expect(tilePadding({ width: 400, height: 150 })).toBe(12);
      expect(tilePadding({ width: 400, height: 300 })).toBe(16);
    });

    it("hides the title row below 160 px tall", () => {
      expect(TITLE_MIN).toBe(160);
      expect(layoutFor({ width: 400, height: 159 }).title).toBe(false);
      expect(layoutFor({ width: 400, height: 160 }).title).toBe(true);
    });

    it("hides the title row when the widget's settings turn it off", () => {
      expect(layoutFor({ width: 400, height: 400 }, { titleHidden: true }).title).toBe(false);
    });

    it("measures the room inside, after padding and the title row", () => {
      const l = layoutFor({ width: 400, height: 300 });
      expect(l.inner).toEqual({ width: 400 - 32, height: 300 - 32 - TITLE_ROW_H });
      const noTitle = layoutFor({ width: 400, height: 150 });
      expect(noTitle.inner).toEqual({ width: 400 - 24, height: 150 - 24 });
    });

    it("splits from 860 px inside: a left column of 220 to 340 px", () => {
      expect(SPLIT_MIN).toBe(860);
      const below = layoutFor({ width: 859 + 32, height: 400 });
      expect(below.split).toBe(false);
      expect(below.leftWidth).toBe(0);
      const at = layoutFor({ width: 860 + 32, height: 400 });
      expect(at.split).toBe(true);
      expect(at.leftWidth).toBe(220);
      const wide = layoutFor({ width: 2400, height: 400 });
      expect(wide.leftWidth).toBe(340);
      expect(wide.rightWidth).toBe(wide.inner.width - wide.leftWidth - wide.gutter);
    });

    it("goes to two columns from 1700 px inside", () => {
      expect(TWO_COLUMNS_MIN).toBe(1700);
      expect(layoutFor({ width: 1699 + 32, height: 400 }).columns).toBe(1);
      expect(layoutFor({ width: 1700 + 32, height: 400 }).columns).toBe(2);
    });

    it("lays a small tile out side by side past 1.7 : 1, but never a split one", () => {
      expect(layoutFor({ width: 340, height: 190 }).sideBySide).toBe(true);
      expect(layoutFor({ width: 300, height: 190 }).sideBySide).toBe(false);
      expect(layoutFor({ width: 2400, height: 400 }).sideBySide).toBe(false);
    });
  });

  describe("moreLabel", () => {
    it("says how many more, and carries the name when the title row is hidden", () => {
      expect(moreLabel(7)).toBe("7 more");
      expect(moreLabel(7, "Focus")).toBe("Focus, 7 more");
    });

    it("names what it counts when given a unit (HW-47)", () => {
      expect(moreLabel(3, undefined, "steps")).toBe("3 more steps");
      expect(moreLabel(3, "Getting started", "steps")).toBe("Getting started, 3 more steps");
      expect(moreLabel(1, undefined, "steps")).toBeNull();
    });

    it("never says 1 more (nor 0)", () => {
      expect(moreLabel(1)).toBeNull();
      expect(moreLabel(0, "Focus")).toBeNull();
    });
  });

  describe("big numbers snap to five steps", () => {
    it("has exactly the five display steps", () => {
      expect([...DISPLAY_STEPS]).toEqual([32, 48, 64, 88, 120]);
    });

    it("snaps a target size down to a step, never under 32", () => {
      expect(snapDisplay(200)).toBe(120);
      expect(snapDisplay(100)).toBe(88);
      expect(snapDisplay(64)).toBe(64);
      expect(snapDisplay(50)).toBe(48);
      expect(snapDisplay(10)).toBe(32);
    });

    it("picks the largest step whose measured width and height fit", () => {
      // A number twice as wide as its size: 120 → 240, 88 → 176, 64 → 128 …
      const measure = (step: number) => step * 2;
      expect(pickDisplayStep(measure, 200, 200)).toBe(88);
      expect(pickDisplayStep(measure, 1000, 70)).toBe(64);
      expect(pickDisplayStep(measure, 1000, 1000)).toBe(120);
    });

    it("picks nothing when even 32 doesn't fit", () => {
      expect(pickDisplayStep((step) => step * 2, 40, 200)).toBeNull();
    });
  });
});
