// HW-2: rows in two columns (from 1700 px inside) keep the same fit rules.

import { describe, expect, it } from "@rstest/core";

import { fitRows } from "./fit";

const ONE = { lines: 1, height: 34 };

describe("fitRows in columns", () => {
  it("fits every item when each column holds its half", () => {
    // 7 rows in two columns: 4 tall = 136 px
    expect(fitRows(7, 136, [ONE], { columns: 2 })).toEqual({ variant: ONE, shown: 7, more: 0 });
  });

  it("fills whole columns beside the more line, and never leaves 1 more", () => {
    // (150 − 32) / 34 = 3 a column → 6 of 20, 14 more
    expect(fitRows(20, 150, [ONE], { columns: 2 })).toEqual({ variant: ONE, shown: 6, more: 14 });
    for (let n = 0; n <= 30; n++) {
      for (let h = 0; h <= 400; h += 9) {
        const fit = fitRows(n, h, [ONE], { columns: 2 });
        expect(fit.more).not.toBe(1);
        if (fit.shown > 0) {
          const used = Math.ceil(fit.shown / 2) * 34 + (fit.more ? 32 : 0);
          expect(used).toBeLessThanOrEqual(h);
        }
      }
    }
  });
});
