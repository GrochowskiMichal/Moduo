// Where the home scene's mark starts (motion/interlock.ts grows it from there). In order: the
// hero's monument (First light, Dusk), the app's own mark on the hero's screen (Hero.astro: the
// workspace switcher of the frame that is up), or the header's lockup.
//
// The app's mark leans with the laptop's screen, so the scene starts on a leaning mark and
// stands it up as it lifts off the glass. Three corners of the artwork are read where the
// browser has put them (the screen is set in perspective), which gives the upright frame the
// camera starts from and the lean that lays an upright mark back onto the screen.
import { STROKE, STROKE_H } from "../lib/stroke";

export type Rect = { x: number; y: number; w: number; h: number };
export type Pt = readonly [number, number];
/** The linear part of an affine, as a canvas takes it: x' = a·x + c·y, y' = b·x + d·y. */
export type Lean = readonly [a: number, b: number, c: number, d: number];
export type MarkFrom = "monument" | "app" | "header" | "none";
export type MarkStart = {
  /** The mark's upright frame on the stage at p = 0, in px. */
  rect: Rect;
  /** How far it drops first, to clear the header's bar. */
  drop: number;
  /** The header bar's height when the mark is the header's, else 0. */
  bar: number;
  lean: Lean;
};

const OFF = STROKE.offset;
const MARK_W = 2 * OFF + STROKE.w;
/** The mark's left edge in its 1000 box. */
const MARK_X0 = STROKE.x0 - OFF;
export const UPRIGHT: Lean = [1, 0, 0, 1];
/** The share of the mark's growth over which it stands up. */
const LIFT = 0.5;

/** Three corners of the mark's artwork in its 1000 box: top left, top right, bottom left. */
export const MARK_CORNERS: readonly Pt[] = [
  [MARK_X0, STROKE.top],
  [MARK_X0 + MARK_W, STROKE.top],
  [MARK_X0, STROKE.bottom],
];

/** From where those three corners stand: the upright frame about the same center, as tall as
 *  the leaning mark's side, and the lean. Null when the mark has no size (it is not laid out). */
export function standing(tl: Pt, tr: Pt, bl: Pt): { rect: Rect; lean: Lean } | null {
  const ux = [tr[0] - tl[0], tr[1] - tl[1]];
  const uy = [bl[0] - tl[0], bl[1] - tl[1]];
  const h = Math.hypot(uy[0], uy[1]);
  if (!(h > 0.5) || !(Math.hypot(ux[0], ux[1]) > 0.5)) return null;
  const w = (MARK_W / STROKE_H) * h;
  const cx = tl[0] + (ux[0] + uy[0]) / 2;
  const cy = tl[1] + (ux[1] + uy[1]) / 2;
  return {
    rect: { x: cx - w / 2, y: cy - h / 2, w, h },
    lean: [ux[0] / w, ux[1] / w, uy[0] / h, uy[1] / h],
  };
}

/** The lean as the mark grows (t: 0 on the screen → 1 grown): a canvas matrix about the mark's
 *  center (cx, cy), in device pixels. Upright from LIFT on. */
export function leanAt(lean: Lean, t: number, cx: number, cy: number, dpr: number) {
  const u = Math.min(1, Math.max(0, t / LIFT));
  const e = lean === UPRIGHT ? 1 : u * u * (3 - 2 * u);
  const a = lean[0] + (1 - lean[0]) * e;
  const b = lean[1] * (1 - e);
  const c = lean[2] * (1 - e);
  const d = lean[3] + (1 - lean[3]) * e;
  return [
    a * dpr,
    b * dpr,
    c * dpr,
    d * dpr,
    (cx - a * cx - c * cy) * dpr,
    (cy - b * cx - d * cy) * dpr,
  ] as const;
}

const SVG = "http://www.w3.org/2000/svg";

/** Where the browser has put the artwork's three corners: a dot at each, in the mark's own
 *  units, read back in client px (so whatever transforms stand between are the browser's). */
function corners(svg: SVGSVGElement): Pt[] {
  let dots = [...svg.querySelectorAll<SVGRectElement>("[data-corner]")];
  if (!dots.length)
    dots = MARK_CORNERS.map(([x, y]) => {
      const dot = document.createElementNS(SVG, "rect");
      dot.setAttribute("data-corner", "");
      dot.setAttribute("x", String(x));
      dot.setAttribute("y", String(y));
      dot.setAttribute("width", "0.01");
      dot.setAttribute("height", "0.01");
      dot.setAttribute("fill", "none");
      svg.append(dot);
      return dot;
    });
  return dots.map((dot) => {
    const r = dot.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  });
}

export function markSource(heroEl: HTMLElement) {
  const monument = heroEl.querySelector<HTMLElement>("[data-light-mark]");
  // Every frame on the screen carries the mark, and a frame coming up or going back is a touch
  // off its place (Hero.astro's switch): the mark is read from the frame that shows most.
  const shots = [...heroEl.querySelectorAll<HTMLElement>("[data-hx-shot]")];
  const appMark = () => {
    let best: HTMLElement | undefined;
    let most = -1;
    for (const shot of shots) {
      const a = Number(getComputedStyle(shot).opacity);
      if (a > most) [best, most] = [shot, a];
    }
    return best?.querySelector<SVGSVGElement>(".ap__mark") ?? null;
  };
  const lockup = document.querySelector<HTMLElement>(".hdr__brand .lockup--typed");
  const brandMark = lockup?.querySelector<SVGSVGElement>("svg.lockup__mark") ?? null;
  const from: MarkFrom = monument
    ? "monument"
    : appMark()
      ? "app"
      : lockup && brandMark
        ? "header"
        : "none";

  return {
    from,
    /** Measured against the hero's top less the scroll its lead takes (a hero taller than the
     *  screen is scrolled to its foot first), which is the stage's top when the scene starts:
     *  so it reads the same wherever the page stands. */
    at(stage: HTMLElement, margin: number, lead: number): MarkStart {
      const s = stage.getBoundingClientRect();
      const h = heroEl.getBoundingClientRect();
      if (monument) {
        const m = monument.getBoundingClientRect();
        return {
          rect: { x: m.left - s.left, y: m.top - h.top, w: m.width, h: m.height },
          drop: 0,
          bar: 0,
          lean: UPRIGHT,
        };
      }
      const svg = from === "app" ? appMark() : null;
      if (svg) {
        const [tl, tr, bl] = corners(svg).map(([x, y]): Pt => [x - s.left, y - h.top - lead]);
        const stood = standing(tl, tr, bl);
        if (stood) return { ...stood, drop: 0, bar: 0 };
      }
      if (from === "header" && lockup && brandMark) {
        // The header is fixed over the stage's top and may be stepping aside: the mark's place
        // is measured against the header, and found in its viewBox, which crops the artwork.
        const l = lockup.getBoundingClientRect();
        const bar = lockup.closest(".hdr")?.getBoundingClientRect() ?? s;
        const vb = brandMark.viewBox.baseVal;
        const k = l.height / vb.height;
        const y = l.top - bar.top + (STROKE.top - vb.y) * k;
        return {
          rect: { x: l.left - s.left + (MARK_X0 - vb.x) * k, y, w: MARK_W * k, h: STROKE_H * k },
          drop: Math.max(0, bar.height - y),
          bar: bar.height,
          lean: UPRIGHT,
        };
      }
      return {
        rect: { x: margin, y: 20, w: MARK_W * 0.044, h: STROKE_H * 0.044 },
        drop: 44,
        bar: 0,
        lean: UPRIGHT,
      };
    },
  };
}
