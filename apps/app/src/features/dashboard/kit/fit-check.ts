// HW-2 — the fit check (AC3), ported from the widget studio's `check()` and
// `keepCheck()` (widget-studio.html). It runs in a browser over one drawn tile
// and counts what breaks the rules: text cut off by the tile's edge, text under
// 11 px, a row taller than its text, a "1 more", and a number, time or label
// (`Keep`) clipped or ellipsised. The Playwright harness
// (e2e/tests/visual/home-fit.spec.ts) runs it over every "Home fit" story.
//
// Self-contained on purpose: the harness sends its source to the page, so it
// may use nothing from outside its own body (its passes are inner functions).

export interface FitProblems {
  /** Texts that run past the tile's edge. */
  cut: number;
  /** Texts under 11 px. */
  small: number;
  /** Rows more than 16 px taller than their content (the round-1 "empty spaces"). */
  loose: number;
  /** "1 more" anywhere. */
  oneMore: number;
  /** Numbers, times and labels clipped or ellipsised. */
  keepCut: number;
}

export function fitCheck(tile: Element): FitProblems {
  const out = { cut: 0, small: 0, loose: 0, oneMore: 0, keepCut: 0 };
  const tr = tile.getBoundingClientRect();
  const hidden = (el: Element) => {
    const cs = getComputedStyle(el);
    return cs.visibility === "hidden" || cs.display === "none";
  };
  const past = (r: DOMRect, box: DOMRect) =>
    r.right - box.right > 0.5 || r.left < box.left - 0.5 || r.bottom - box.bottom > 0.5;

  // Leaf texts: cut by the tile, too small, or "1 more".
  const checkText = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || hidden(el) || el.closest(".sr-only")) return;
    const text = (el.textContent ?? "").trim();
    if (el.children.length > 0 || !text) return;
    if (r.bottom - tr.bottom > 0.5 || r.right - tr.right > 0.5) out.cut++;
    if (Number.parseFloat(getComputedStyle(el).fontSize) < 11) out.small++;
    if (/(^|,\s*)1 more$/.test(text)) out.oneMore++;
  };

  // Rows: the content's height against the row's (the row's own link, stretched
  // under the content, doesn't count).
  const checkRow = (row: Element) => {
    let top = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    for (const kid of Array.from(row.children)) {
      const b = kid.getBoundingClientRect();
      if (!b.height || getComputedStyle(kid).position === "absolute") continue;
      top = Math.min(top, b.top);
      bottom = Math.max(bottom, b.bottom);
    }
    if (bottom > top && row.getBoundingClientRect().height - (bottom - top) > 16) out.loose++;
  };

  // Keep: clipped by any ancestor that hides overflow, by the tile, or ellipsised.
  const clippedByParent = (keep: Element, r: DOMRect) => {
    for (let p = keep.parentElement; p && p !== tile; p = p.parentElement) {
      if (getComputedStyle(p).overflow !== "visible" && past(r, p.getBoundingClientRect())) {
        return true;
      }
    }
    return false;
  };
  const checkKeep = (keep: Element) => {
    if (hidden(keep)) return;
    const r = keep.getBoundingClientRect();
    const ellipsised = keep.scrollWidth > Math.ceil(r.width) + 1;
    if (clippedByParent(keep, r) || past(r, tr) || ellipsised) out.keepCut++;
  };

  for (const el of Array.from(tile.querySelectorAll("*"))) checkText(el);
  for (const row of Array.from(tile.querySelectorAll("[data-row]"))) checkRow(row);
  for (const keep of Array.from(tile.querySelectorAll("[data-keep]"))) checkKeep(keep);
  return out;
}
