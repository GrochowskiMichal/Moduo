// HW-18 — Inbox's fit, ported from the studio's `fit()` (widget-studio.html,
// REPLAN §12). Rows keep their height and stack from the top. When every part
// fits whole it shows at the richest row that fits; otherwise Unread shows
// first, the other two get up to two rows each (three rather than "1 more"),
// or they become buttons on the bottom line, which is pinned to the tile's
// bottom edge (H54 a). Never "1 more". The kit's `fitRows` fits one list; this
// fits three named parts with buttons, so it lives here. Pure, so it is
// unit-tested (inbox-fit.test.ts).

import type { WidgetDensity } from "../../widget-density";

export const INBOX_LABEL_H = 28;
export const INBOX_PART_MORE_H = 24;
export const INBOX_FOOT_H = 32;
export const INBOX_PART_GAP = 8;

export type InboxRowLayout = "stack" | "line";

/** Row heights per layout: stacked [one, two, three lines], wide [one, two lines]. */
export type InboxRowHeights = { stack: readonly number[]; line: readonly number[] };

/**
 * The studio's ROWH (comfortable, compact). Dense isn't drawn: the kit's dense
 * step (28, 44), with 60 for three stacked lines (agent's choice, deferred).
 */
const ROW_HEIGHTS: Record<WidgetDensity, InboxRowHeights> = {
  comfortable: { stack: [32, 50, 70], line: [34, 54] },
  compact: { stack: [28, 44, 62], line: [30, 48] },
  dense: { stack: [28, 44, 60], line: [28, 44] },
};

export function inboxRowHeights(density: WidgetDensity): InboxRowHeights {
  return ROW_HEIGHTS[density];
}

export type InboxFitPart = {
  key: "unread" | "back" | "wait";
  /** The part's true count. */
  total: number;
  /** How many rows the tile has to draw (the count may be more). */
  rows: number;
};

export type InboxPartFit = {
  key: InboxFitPart["key"];
  shown: number;
  /** What the part's own "N more" (or the bottom line's, `moreInFoot`) counts. */
  more: number;
  moreInFoot?: boolean;
};

export type InboxFit = {
  /** Lines per row (1, 2 or 3). */
  lines: number;
  /** The rows' fixed height, px. */
  height: number;
  /** Each part under its name ("Unread 12"). */
  labels: boolean;
  parts: InboxPartFit[];
  /** Parts drawn as buttons on the bottom line, in order. */
  links: InboxFitPart["key"][];
};

export type InboxFitOptions = {
  noLabels?: boolean;
  forceLabels?: boolean;
  /** The title row is hidden: the parts are named. */
  titleHidden?: boolean;
  /** From 1100 px wide a row may fold to one line. */
  oneLineOK?: boolean;
  /** No snippets: rows drop their snippet line. */
  noSnippets?: boolean;
};

type Plan = InboxPartFit & { part: InboxFitPart };

const avail = (p: InboxFitPart) => Math.min(p.rows, p.total);
const more = (p: InboxFitPart, shown: number) => p.total - shown;

function variantsFor(layout: InboxRowLayout, o: InboxFitOptions): number[] {
  if (o.noSnippets) return layout === "line" ? [1] : [2, 1];
  if (layout === "line") return o.oneLineOK ? [2, 1] : [2];
  return [3, 2, 1];
}

/** Every part shows every row it has, at the richest variant that fits; else null. */
function fitWhole(
  live: InboxFitPart[],
  height: number,
  hs: readonly number[],
  variants: number[],
  labels: boolean,
): InboxFit | null {
  for (const v of variants) {
    const h = hs[v - 1]!;
    const need =
      live.reduce(
        (t, p) =>
          t +
          (labels ? INBOX_LABEL_H : 0) +
          avail(p) * h +
          (more(p, avail(p)) > 0 ? INBOX_PART_MORE_H : 0),
        0,
      ) +
      (live.length - 1) * INBOX_PART_GAP;
    if (need > height) continue;
    // Rows it doesn't have count as more; never "1 more" (one row fewer then).
    const parts = live.map((p) => {
      let shown = avail(p);
      if (more(p, shown) === 1) shown -= 1;
      return { key: p.key, shown, more: more(p, shown) };
    });
    return { lines: v, height: h, labels, parts, links: [] };
  }
  return null;
}

/** Up to two rows each, three rather than "1 more". */
const cap = (p: InboxFitPart) => (avail(p) <= 3 ? avail(p) : 2);

/** The height a part takes: its rows and its "N more" line. */
const partCost = (p: InboxFitPart, shown: number, h: number) =>
  shown * h + (p.total > shown ? INBOX_PART_MORE_H : 0);

/** How many rows a part under the first shows in `room` px (its label and gap paid); null: none. */
function nextPartRows(p: InboxFitPart, room: number, h: number): number | null {
  if (avail(p) === p.total && p.total <= Math.floor(room / h)) return p.total;
  let k = Math.min(avail(p), Math.floor((room - INBOX_PART_MORE_H) / h));
  if (p.total - k === 1) k--;
  return k < 1 ? null : k;
}

/** The first part shows everything over the buttons: spend what's left on the next parts' rows. */
function spendOnNext(
  plan: Plan[],
  links: InboxFitPart[],
  left: number,
  h: number,
  labels: boolean,
): void {
  let lab = labels ? 0 : INBOX_LABEL_H;
  while (links.length) {
    const p = links[0]!;
    const foot = links.length === 1 ? INBOX_FOOT_H : 0;
    const cost = INBOX_PART_GAP + INBOX_LABEL_H + lab;
    const n = nextPartRows(p, left + foot - cost, h);
    if (n === null) return;
    plan.push({ key: p.key, shown: n, more: p.total - n, part: p });
    links.shift();
    left += foot - cost - partCost(p, n, h);
    lab = 0;
  }
}

/** The first part over the bottom line's buttons; spare room goes to the next parts' rows. */
function fitWithButtons(
  plan: Plan[],
  links: InboxFitPart[],
  height: number,
  h: number,
  lines: number,
  labels: boolean,
): InboxFit {
  const first = plan[0]!;
  const room = height - (labels ? INBOX_LABEL_H : 0) - INBOX_FOOT_H;
  let n1 = Math.max(1, Math.min(avail(first.part), Math.floor(room / h)));
  // Never "1 more" next to the buttons: one row fewer instead.
  if (first.part.total - n1 === 1) n1 = n1 > 1 ? n1 - 1 : 0;
  first.shown = n1;
  first.more = first.part.total - n1;
  first.moreInFoot = true;
  if (first.more) return done(plan, links, lines, h, labels);
  spendOnNext(plan, links, room - n1 * h, h, labels);
  if (plan.length === 1) return done(plan, links, lines, h, labels);
  first.moreInFoot = false;
  return done(plan, links, lines, h, true);
}

function done(
  plan: Plan[],
  links: InboxFitPart[],
  lines: number,
  height: number,
  labels: boolean,
): InboxFit {
  return {
    lines,
    height,
    labels,
    parts: plan.map(({ part: _part, ...p }) =>
      p.moreInFoot ? p : { key: p.key, shown: p.shown, more: p.more },
    ),
    links: links.map((p) => p.key),
  };
}

/** The other parts at up to two rows each, when the first keeps five (or all) rows beside them. */
function placeOthers(
  first: InboxFitPart,
  others: readonly InboxFitPart[],
  room: number,
  h: number,
): Plan[] | null {
  if (others.length === 0) return [];
  const cost = others.reduce(
    (t, p) => t + INBOX_PART_GAP + INBOX_LABEL_H + partCost(p, cap(p), h),
    0,
  );
  if (room - cost < Math.min(avail(first), 5) * h + INBOX_PART_MORE_H) return null;
  return others.map((p) => ({ key: p.key, shown: cap(p), more: p.total - cap(p), part: p }));
}

/** Rows for the first part in `room`, never "1 more": the last row instead of the line, or one fewer. */
function firstRows(first: InboxFitPart, room: number, h: number): { n: number; spare: number } {
  const have = avail(first);
  let n = Math.max(1, Math.min(have, Math.floor((room - INBOX_PART_MORE_H) / h)));
  let spare = room - partCost(first, n, h);
  if (first.total - n !== 1) return { n, spare };
  if (have > n && spare + INBOX_PART_MORE_H >= h) {
    n++;
    spare -= h - INBOX_PART_MORE_H;
  } else if (n > 1) {
    n--;
    spare += h;
  }
  return { n, spare };
}

/** A part under the first that would say "1 more" shows its last row instead, or one fewer. */
function noOneMore(plan: Plan[], spare: number, h: number): void {
  for (const p of plan) {
    if (p.more !== 1) continue;
    if (avail(p.part) > p.shown && spare + INBOX_PART_MORE_H >= h) {
      p.shown++;
      p.more = 0;
      spare -= h - INBOX_PART_MORE_H;
    } else {
      p.shown--;
      p.more = 2;
    }
  }
}

/** Not everything fits: the first part first; the others get up to two rows, else become buttons. */
function fitSome(
  live: readonly InboxFitPart[],
  height: number,
  layout: InboxRowLayout,
  hs: readonly number[],
  o: InboxFitOptions,
  labels: boolean,
): InboxFit {
  const lines = layout === "line" && (o.oneLineOK || o.noSnippets) ? 1 : 2;
  const h = hs[lines - 1]!;
  const [first, ...others] = live as [InboxFitPart, ...InboxFitPart[]];
  const room = height - (labels ? INBOX_LABEL_H : 0);
  const placed = placeOthers(first, others, room, h);
  const plan: Plan[] = [{ key: first.key, shown: 0, more: 0, part: first }, ...(placed ?? [])];
  const labels2 = !o.noLabels && (!!o.titleHidden || !!o.forceLabels || plan.length > 1);
  if (placed === null) return fitWithButtons(plan, [...others], height, h, lines, labels2);
  const left = room - sumCost(placed, h);
  const { n, spare } = firstRows(first, left, h);
  noOneMore(plan.slice(1), spare, h);
  plan[0]!.shown = n;
  plan[0]!.more = first.total - n;
  return done(plan, [], lines, h, labels2);
}

const sumCost = (placed: readonly Plan[], h: number) =>
  placed.reduce((t, p) => t + INBOX_PART_GAP + INBOX_LABEL_H + partCost(p.part, p.shown, h), 0);

/**
 * Fit Inbox's parts (Unread first) into `height` px of list. `layout`: stacked
 * rows under 560 px wide, wide rows from 560.
 */
export function fitInbox(
  parts: readonly InboxFitPart[],
  height: number,
  layout: InboxRowLayout,
  heights: InboxRowHeights,
  o: InboxFitOptions = {},
): InboxFit {
  const live = parts.filter((p) => p.total > 0 && avail(p) > 0);
  const hs = heights[layout];
  if (live.length === 0) return { lines: 2, height: hs[1]!, labels: false, parts: [], links: [] };
  const labels = !o.noLabels && (!!o.forceLabels || live.length > 1 || !!o.titleHidden);
  return (
    fitWhole(live, height, hs, variantsFor(layout, o), labels) ??
    fitSome(live, height, layout, hs, o, labels)
  );
}

/**
 * The widest tiles (a list of 1700 px or more): Unread in two columns, newest
 * first down the left, like a newspaper. Each column is as tall as `height`.
 */
export function fitInboxColumns(
  total: number,
  rows: number,
  height: number,
  rowHeight: number,
): { perColumn: number; shown: number; more: number } {
  const have = Math.min(total, rows);
  const fitsAll = have === total && total <= 2 * Math.floor(height / rowHeight);
  if (fitsAll) {
    const perColumn = Math.ceil(total / 2);
    return { perColumn, shown: total, more: 0 };
  }
  let perColumn = Math.max(0, Math.floor((height - INBOX_PART_MORE_H) / rowHeight));
  let shown = Math.min(have, perColumn * 2);
  if (total - shown === 1) {
    perColumn = Math.max(0, perColumn - 1);
    shown = Math.min(have, perColumn * 2);
  }
  return { perColumn, shown, more: total - shown };
}
