// HW-18 — Inbox's fit (the studio's `fit()`, widget-studio.html): rows keep
// their height and stack from the top; Unread shows first, the other two parts
// get up to two rows (three rather than "1 more") or become buttons on the
// pinned bottom line; never "1 more"; counts are true counts.

import { describe, expect, it } from "@rstest/core";

import {
  fitInbox,
  fitInboxColumns,
  INBOX_LABEL_H,
  INBOX_PART_MORE_H,
  type InboxFitPart,
  inboxRowHeights,
} from "./inbox-fit";

const heights = inboxRowHeights("comfortable");
const part = (key: InboxFitPart["key"], total: number, rows = total): InboxFitPart => ({
  key,
  total,
  rows,
});

describe("Inbox's row heights", () => {
  it("are the studio's: stacked 32, 50, 70 and wide 34, 54 (comfortable)", () => {
    expect(heights.stack).toEqual([32, 50, 70]);
    expect(heights.line).toEqual([34, 54]);
    expect(inboxRowHeights("compact")).toEqual({ stack: [28, 44, 62], line: [30, 48] });
  });

  it("every row is a hit target (28 px or taller)", () => {
    for (const d of ["comfortable", "compact", "dense"] as const) {
      const h = inboxRowHeights(d);
      for (const v of [...h.stack, ...h.line]) expect(v).toBeGreaterThanOrEqual(28);
    }
  });
});

describe("fitInbox", () => {
  it("shows everything at the richest rows that fit, with the parts named", () => {
    const fit = fitInbox(
      [part("unread", 3), part("back", 1), part("wait", 1)],
      400,
      "stack",
      heights,
    );
    expect(fit.lines).toBe(2);
    expect(fit.height).toBe(50);
    expect(fit.labels).toBe(true);
    expect(fit.links).toEqual([]);
    expect(fit.parts.map((p) => [p.key, p.shown, p.more])).toEqual([
      ["unread", 3, 0],
      ["back", 1, 0],
      ["wait", 1, 0],
    ]);
  });

  it("a busy narrow tile keeps Unread and pins the other two as buttons to the bottom", () => {
    const fit = fitInbox(
      [part("unread", 10), part("back", 2), part("wait", 3)],
      220,
      "stack",
      heights,
    );
    expect(fit.lines).toBe(2);
    expect(fit.labels).toBe(false);
    expect(fit.links).toEqual(["back", "wait"]);
    expect(fit.parts).toEqual([{ key: "unread", shown: 3, more: 7, moreInFoot: true }]);
  });

  it("never says 1 more next to the buttons: one row fewer instead", () => {
    const fit = fitInbox(
      [part("unread", 4), part("back", 2), part("wait", 2)],
      190,
      "stack",
      heights,
    );
    expect(fit.links).toEqual(["back", "wait"]);
    expect(fit.parts[0]).toMatchObject({ key: "unread", shown: 2, more: 2 });
  });

  it("a part shows three rows rather than two and 1 more", () => {
    const fit = fitInbox([part("unread", 8), part("back", 3)], 600, "line", heights);
    expect(fit.links).toEqual([]);
    expect(fit.labels).toBe(true);
    expect(fit.parts.map((p) => [p.key, p.shown, p.more])).toEqual([
      ["unread", 6, 2],
      ["back", 3, 0],
    ]);
  });

  it("counts what it can't show: rows it doesn't have count as more", () => {
    const fit = fitInbox([part("unread", 40, 10)], 2000, "line", heights, { noLabels: true });
    expect(fit.parts[0]).toMatchObject({ shown: 10, more: 30 });
  });

  it("never draws 1 more anywhere", () => {
    for (let h = 120; h <= 900; h += 7) {
      for (const layout of ["stack", "line"] as const) {
        for (const unread of [1, 2, 3, 4, 5, 6, 9, 12]) {
          const fit = fitInbox(
            [part("unread", unread), part("back", 2), part("wait", 3)],
            h,
            layout,
            heights,
          );
          for (const p of fit.parts) expect(p.more).not.toBe(1);
        }
      }
    }
  });

  it("never takes more height than it has", () => {
    for (let h = 160; h <= 900; h += 11) {
      for (const layout of ["stack", "line"] as const) {
        const fit = fitInbox(
          [part("unread", 9), part("back", 2), part("wait", 3)],
          h,
          layout,
          heights,
        );
        const used =
          fit.parts.reduce(
            (t, p, i) =>
              t +
              (fit.labels ? INBOX_LABEL_H : 0) +
              p.shown * fit.height +
              (p.more && !p.moreInFoot ? INBOX_PART_MORE_H : 0) +
              (i > 0 ? 8 : 0),
            0,
          ) + (fit.links.length || fit.parts.some((p) => p.moreInFoot) ? 32 : 0);
        expect(used).toBeLessThanOrEqual(h);
      }
    }
  });

  it("with nothing to show it shows nothing", () => {
    const fit = fitInbox(
      [part("unread", 0), part("back", 0), part("wait", 0)],
      300,
      "line",
      heights,
    );
    expect(fit.parts).toEqual([]);
    expect(fit.links).toEqual([]);
  });

  it("names the parts when the title row is hidden, even with one", () => {
    const fit = fitInbox([part("unread", 2)], 300, "line", heights, { titleHidden: true });
    expect(fit.labels).toBe(true);
  });
});

describe("fitInboxColumns", () => {
  it("splits what fits into two columns, newest first down the left", () => {
    expect(fitInboxColumns(6, 6, 400, 54)).toEqual({ perColumn: 3, shown: 6, more: 0 });
  });

  it("fills both columns and counts the rest", () => {
    // (300 - 24) / 54 = 5 rows a column, 10 shown of 30.
    expect(fitInboxColumns(30, 30, 300, 54)).toEqual({ perColumn: 5, shown: 10, more: 20 });
  });

  it("never says 1 more", () => {
    const fit = fitInboxColumns(11, 11, 300, 54);
    expect(fit.more).not.toBe(1);
  });
});
