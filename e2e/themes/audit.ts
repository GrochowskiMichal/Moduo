// The AC14 readability audit (specs/themes.md, TH-7), run in the page after a
// shot. It looks for the two failures a theme can hide:
//   - invisible text: a visible text run whose colour, composited over the
//     backgrounds behind it, measures under INVISIBLE_RATIO against them;
//   - a hard-coded surface: a large box filled near-white on a dark surface or
//     near-black on Light, which a component bypassing the tokens draws.
// Colours are read through a 1×1 canvas, so any CSS colour (oklch, color-mix)
// resolves the way the browser paints it. Translucent backgrounds and element
// opacity are composited up the tree. A one-colour gradient (`.cal-chip`'s
// label tint) composites like a colour; a real gradient or a url() stops the
// walk and the text is reported as skipped (we can't know what it sits on).
// Under an open modal only the topmost modal's text is measured.
//
// It's a net for gross failures, not AC6's 4.5:1 sweep (theme-model.test.ts
// owns that): 3:1 is where text reads as missing rather than faint, and only
// that fails the spec. Text between 3:1 and 4.5:1 is reported as "faint", with
// its measured ratio, for a human to judge (disabled hints, selected rows).

export const INVISIBLE_RATIO = 3;
export const FAINT_RATIO = 4.5;
/** A box this big (px²) counts as a surface, not a dot, a swatch or a thumb. */
export const SURFACE_AREA = 24_000;

export type TextFinding = {
  kind: "text";
  level: "invisible" | "faint";
  text: string;
  ratio: number;
  fg: string;
  bg: string;
  path: string;
};
export type SurfaceFinding = { kind: "surface"; fill: string; area: number; path: string };
export type Finding = TextFinding | SurfaceFinding;

/** Runs in the page; self-contained (no closures over Node values). */
export function auditInPage(args: {
  mode: "dark" | "light";
  invisibleRatio: number;
  faintRatio: number;
  surfaceArea: number;
}): { findings: Finding[]; skipped: string[]; measured: number } {
  type Rgba = [number, number, number, number];
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const cache = new Map<string, Rgba>();
  const rgba = (css: string): Rgba => {
    const hit = cache.get(css);
    if (hit) return hit;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "rgba(0,0,0,0)";
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    const out: Rgba = [d[0]!, d[1]!, d[2]!, d[3]! / 255];
    cache.set(css, out);
    return out;
  };
  const over = (top: Rgba, bottom: Rgba): Rgba => {
    const a = top[3];
    return [
      top[0] * a + bottom[0] * (1 - a),
      top[1] * a + bottom[1] * (1 - a),
      top[2] * a + bottom[2] * (1 - a),
      1,
    ];
  };
  const lum = ([r, g, b]: Rgba) => {
    const lin = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const ratio = (a: Rgba, b: Rgba) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };
  const hex = ([r, g, b]: Rgba) =>
    `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
  const path = (el: Element) => {
    const parts: string[] = [];
    let n: Element | null = el;
    for (let i = 0; n && i < 4; i++, n = n.parentElement) {
      const slot = n.getAttribute("data-slot");
      const label = n.getAttribute("aria-label");
      parts.unshift(
        n.tagName.toLowerCase() +
          (slot ? `[data-slot=${slot}]` : "") +
          (label ? `[aria-label="${label.slice(0, 24)}"]` : ""),
      );
    }
    return parts.join(" > ");
  };
  const canvasRgba = rgba(getComputedStyle(document.body).backgroundColor);
  const root: Rgba =
    canvasRgba[3] > 0
      ? canvasRgba
      : rgba(getComputedStyle(document.documentElement).backgroundColor);

  /**
   * A background image that is one flat colour: `linear-gradient(X, X)` with
   * equal stops, the way `.cal-chip` paints its label tint over its fill
   * (global.css). Anything else (a real gradient, a url()) is null.
   */
  const flatImage = (image: string): Rgba | null => {
    const m = image.match(/^linear-gradient\((.*)\)$/);
    if (!m) return null;
    const stops: string[] = [];
    let depth = 0;
    let start = 0;
    const body = m[1]!;
    for (let i = 0; i < body.length; i++) {
      if (body[i] === "(") depth++;
      else if (body[i] === ")") depth--;
      else if (body[i] === "," && depth === 0) {
        stops.push(body.slice(start, i).trim());
        start = i + 1;
      }
    }
    stops.push(body.slice(start).trim());
    if (stops.length < 2 || stops.some((s) => s !== stops[0])) return null;
    return rgba(stops[0]!);
  };

  /** The colour behind `el`, composited from the nearest opaque ancestor; null if a real image is in the way. */
  const behind = (el: Element): Rgba | null => {
    const layers: Rgba[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      // The image paints over the element's own background colour.
      if (cs.backgroundImage && cs.backgroundImage !== "none") {
        const flat = flatImage(cs.backgroundImage);
        if (!flat) return null;
        if (flat[3] > 0) layers.push(flat);
        if (flat[3] >= 0.999) break;
      }
      const c = rgba(cs.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 0.999) break;
    }
    let out = root;
    for (let i = layers.length - 1; i >= 0; i--) out = over(layers[i]!, out);
    return out;
  };
  const opacityOf = (el: Element) => {
    let o = 1;
    for (let n: Element | null = el; n; n = n.parentElement)
      o *= Number(getComputedStyle(n).opacity);
    return o;
  };
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none";
  };

  const findings: Finding[] = [];
  const skipped: string[] = [];
  // Under an open modal only the modal is on top: text behind its overlay is not what you read.
  // The last shown match is the topmost (an alert over Settings is portalled after it).
  const modals = Array.from(
    document.querySelectorAll(
      '[data-slot="dialog-content"], [data-slot="alert-dialog-content"], [data-slot="sheet-content"], [aria-modal="true"]',
    ),
  ).filter((m) => m.getClientRects().length > 0);
  const modal = modals[modals.length - 1] ?? null;
  let measured = 0;
  const seen = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim() ?? "";
    const el = node.parentElement;
    if (!text || !el || seen.has(el)) continue;
    seen.add(el);
    if (!shown(el)) continue;
    if (modal && !modal.contains(el)) continue;
    // aria-hidden text is still on screen (hour gutters, counts, initials): measured.
    // Disabled controls are the decorative level, below the readable ones.
    if (el.closest(".sr-only, [disabled], [aria-disabled='true']")) continue;
    const cs = getComputedStyle(el);
    if (cs.clip === "rect(0px, 0px, 0px, 0px)" || cs.clipPath === "inset(50%)") continue;
    const bg = behind(el);
    if (!bg) {
      skipped.push(`${text.slice(0, 30)} (an image behind it) at ${path(el)}`);
      continue;
    }
    const fgRaw = rgba(cs.color);
    const alpha = fgRaw[3] * opacityOf(el);
    if (alpha < 0.05) continue; // deliberately transparent (an input's measuring copy)
    const fg = over([fgRaw[0], fgRaw[1], fgRaw[2], alpha], bg);
    measured++;
    const r = ratio(fg, bg);
    if (r < args.faintRatio) {
      findings.push({
        kind: "text",
        level: r < args.invisibleRatio ? "invisible" : "faint",
        text: text.slice(0, 40),
        ratio: Math.round(r * 100) / 100,
        fg: hex(fg),
        bg: hex(bg),
        path: path(el),
      });
    }
  }

  for (const el of Array.from(document.body.querySelectorAll("*"))) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    const area = r.width * r.height;
    if (area < args.surfaceArea) continue;
    const c = rgba(getComputedStyle(el).backgroundColor);
    if (c[3] < 0.9) continue;
    const l = lum(c);
    const wrong = args.mode === "dark" ? l > 0.6 : l < 0.03;
    if (wrong)
      findings.push({ kind: "surface", fill: hex(c), area: Math.round(area), path: path(el) });
  }
  return { findings, skipped, measured };
}
