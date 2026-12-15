// HW-2 — the fit check (AC3), ported from the widget studio's `check()` and
// `keepCheck()` (widget-studio.html). It runs in a browser over one drawn tile
// and counts what breaks the rules: text cut off by the tile's edge, text under
// 11 px, a row taller than its text, a "1 more", a number, time or label
// (`Keep`) clipped or ellipsised, and a body with nothing in it (a layout
// where not even one row fit, left with only its title and "Updated" line). The Playwright harness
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
  /** 1 when the body draws nothing besides the title row and the stale line (loading is quiet on purpose). */
  blank: number;
}

export function fitCheck(tile: Element): FitProblems {
  const out = { cut: 0, small: 0, loose: 0, oneMore: 0, keepCut: 0, blank: 0 };
  const tr = tile.getBoundingClientRect();
  const hidden = (el: Element) => {
    const cs = getComputedStyle(el);
    return cs.visibility === "hidden" || cs.display === "none";
  };
  const past = (r: DOMRect, box: DOMRect) =>
    r.right - box.right > 0.5 || r.left < box.left - 0.5 || r.bottom - box.bottom > 0.5;

  // The box text must stay in: the tile's padding box (inside [data-tile]'s
  // padding when the tile draws one), so text spilling into the padding counts.
  const contentBox = () => {
    const inner = tile.querySelector("[data-tile]");
    if (!inner) return tr;
    const cs = getComputedStyle(inner);
    const r = inner.getBoundingClientRect();
    const px = (v: string) => Number.parseFloat(v) || 0;
    return new DOMRect(
      r.left + px(cs.paddingLeft),
      r.top + px(cs.paddingTop),
      r.width - px(cs.paddingLeft) - px(cs.paddingRight),
      r.height - px(cs.paddingTop) - px(cs.paddingBottom),
    );
  };
  const cb = contentBox();
  const outside = (r: DOMRect, box: DOMRect) => past(r, box) || r.top < box.top - 0.5;

  // Texts (every element holding a text node, so a label beside an icon
  // counts too): out of the content box, too small, or "1 more".
  const checkText = (el: Element, text: string) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || hidden(el) || el.closest(".sr-only")) return;
    if (outside(r, cb)) out.cut++;
    if (Number.parseFloat(getComputedStyle(el).fontSize) < 11) out.small++;
    if (/(^|,\s*)1 more$/.test(text)) out.oneMore++;
  };
  const texts = () => {
    const found = new Map<Element, string>();
    const walker = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      const parent = n.parentElement;
      if (text && parent) found.set(parent, `${found.get(parent) ?? ""} ${text}`.trim());
    }
    return found;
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
    const r = keep.getBoundingClientRect();
    if (hidden(keep) || !r.width || !r.height) return;
    const ellipsised = keep.scrollWidth > Math.ceil(r.width) + 1;
    if (clippedByParent(keep, r) || past(r, tr) || ellipsised) out.keepCut++;
  };

  // Content: a visible text or drawing outside the title row and stale line.
  const isContent = (el: Element) => {
    if (el.closest('[aria-busy="true"]')) return true;
    if (el.closest("[data-tile-title], [data-stale], .sr-only")) return false;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || hidden(el)) return false;
    const text = el.children.length === 0 && (el.textContent ?? "").trim() !== "";
    return text || el.tagName.toLowerCase() === "svg";
  };

  const all = Array.from(tile.querySelectorAll("*"));
  for (const [el, text] of texts()) checkText(el, text);
  if (!all.some(isContent)) out.blank = 1;
  for (const row of Array.from(tile.querySelectorAll("[data-row]"))) checkRow(row);
  for (const keep of Array.from(tile.querySelectorAll("[data-keep]"))) checkKeep(keep);
  return out;
}
