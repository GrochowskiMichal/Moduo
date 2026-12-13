// The one shape every graphic on the site is made of: one bar of Moduo's mark, the Claude drawing
// (scripts/claude-mark.ts, in the mark's 1000-unit box). Vertical sides, 45° edges, the tips cut
// level and every corner rounded by one radius. The mark is three of these, one offset apart, and
// where two overlap the overlap cancels into a window: visible = (left ∪ right) XOR middle
// (brand brief §3).
//
// A chain is n strokes in a row. Even strokes form layer A, odd strokes layer B, and the chain
// shows A XOR B: with n strokes stacked in one place nothing is visible, and a chain at the
// mark's offset reproduces the mark's windows. Plain functions, safe at build time and in the
// browser.

const MARK_STROKE =
  "M336.875 522.2145C336.875 517.5177 336.875 512.7076 337.8038 508.0374C338.7327 503.3701 340.5713 498.9305 343.2151 494.9734C345.8602 491.0148 349.262 487.613 352.5828 484.2922L582.8021 254.0729C588.7702 248.1048 594.9064 241.9686 602.1106 237.3167C606.0102 234.7988 611.394 231.9596 617.7439 230.6961C620.072 230.2334 622.4401 230 624.8138 230C636.9062 230 648.2293 236.0525 654.947 246.1065C658.5441 251.4896 660.3434 257.3045 661.3201 261.8417C663.125 270.2258 663.125 278.903 663.125 287.3441L663.125 477.7855C663.125 482.4823 663.125 487.2924 662.1962 491.9626C661.2673 496.6299 659.4287 501.0695 656.7849 505.0266C654.1398 508.9852 650.738 512.387 647.4172 515.7078L417.1979 745.9271C411.2298 751.8952 405.0936 758.0314 397.8894 762.6833C393.9898 765.2012 388.606 768.0404 382.2561 769.3039C379.928 769.7666 377.5599 770 375.1862 770C363.0938 770 351.7707 763.9475 345.053 753.8935C341.4559 748.5104 339.6566 742.6955 338.6799 738.1583C336.875 729.7742 336.875 721.097 336.875 712.6559Z";

/** Stroke metrics in mark units. */
export const STROKE = {
  /** Left edge of the middle stroke in the mark box. */
  x0: 336.875,
  /** Width of one stroke. */
  w: 326.25,
  /** The mark's offset between strokes. At this offset a chain looks like the mark. */
  offset: 196.875,
  /** Vertical extent of the artwork. */
  top: 230,
  bottom: 770,
  /** Vertical center of every window. */
  windowY: 500,
} as const;

export const STROKE_H = STROKE.bottom - STROKE.top;

/** The stroke's top cap (its highest point), from its left edge: where a stroke's name sits. */
export const CAP_X = 287.9388;

/** The stroke's foot (its lowest point), from its left edge. */
export const FOOT_X = STROKE.w - CAP_X;

/** Offset at which two neighbors just touch (no window). */
export const TOUCH = STROKE.w / STROKE.offset;

type Seg = { cmd: string; nums: number[] };

function parse(d: string): Seg[] {
  const out: Seg[] = [];
  const re = /([MLCVHZ])([^MLCVHZ]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    const nums = (m[2].match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number);
    out.push({ cmd: m[1].toUpperCase(), nums });
  }
  return out;
}

const SEGS = parse(MARK_STROKE);
const round = (n: number) => Math.round(n * 100) / 100;

/** The stroke path with its left edge moved to x = dx (absolute commands only). */
export function strokePath(dx = 0): string {
  const shift = dx - STROKE.x0;
  return SEGS.map(({ cmd, nums }) => {
    if (cmd === "Z") return "Z";
    if (cmd === "V") return `V${round(nums[0])}`;
    if (cmd === "H") return `H${round(nums[0] + shift)}`;
    return cmd + nums.map((n, i) => round(i % 2 === 0 ? n + shift : n)).join(" ");
  }).join("");
}

/** The stroke with its left edge at x = 0: the shape a <use> places with a translate. */
export const STROKE_PATH = strokePath(0);

/** The stroke in a unit box (0–1 on both axes), for `clipPathUnits="objectBoundingBox"`: any
 *  element, a photo included, can be cut to the stroke at whatever size it is laid out. */
export const STROKE_UNIT_PATH = SEGS.map(({ cmd, nums }) => {
  const h = STROKE.bottom - STROKE.top;
  const fx = (n: number) => Math.round(((n - STROKE.x0) / STROKE.w) * 10000) / 10000;
  const fy = (n: number) => Math.round(((n - STROKE.top) / h) * 10000) / 10000;
  if (cmd === "Z") return "Z";
  if (cmd === "V") return `V${fy(nums[0])}`;
  if (cmd === "H") return `H${fx(nums[0])}`;
  return cmd + nums.map((n, i) => (i % 2 === 0 ? fx(n) : fy(n))).join(" ");
}).join("");

/** Left edges of a chain. `gaps[i]` is the separation between stroke i and i + 1, as a multiple
 *  of the mark's offset: 1 = the mark's overlap, TOUCH = just touching, 0 = stacked. */
export function chainX(gaps: number[]): number[] {
  const xs = [0];
  for (const g of gaps) xs.push(xs[xs.length - 1] + g * STROKE.offset);
  return xs;
}

export const uniformGaps = (n: number, g: number) => Array.from({ length: n - 1 }, () => g);

export function chainWidth(xs: number[]): number {
  return xs[xs.length - 1] + STROKE.w;
}

/** Center of the window between stroke k and k + 1 (null when they do not overlap). */
export function windowCenter(
  xs: number[],
  k: number,
): { x: number; y: number; open: number } | null {
  const overlap = xs[k] + STROKE.w - xs[k + 1];
  if (overlap <= 0) return null;
  return {
    x: (xs[k + 1] + xs[k] + STROKE.w) / 2,
    y: STROKE.windowY,
    open: Math.min(1, overlap / (STROKE.w - STROKE.offset)),
  };
}

/** Union path of the strokes at these left edges (one path, nonzero fill). */
export function unionPath(xs: number[]): string {
  return xs.map((x) => strokePath(x)).join("");
}

/** The A (even) and B (odd) layers of a chain. Painted A, B, then A again in Canvas black
 *  clipped by B, which leaves exactly A XOR B on the black page. */
export function chainLayers(xs: number[]): { a: string; b: string } {
  return {
    a: unionPath(xs.filter((_, i) => i % 2 === 0)),
    b: unionPath(xs.filter((_, i) => i % 2 === 1)),
  };
}

/** The mark itself, built from the rule: three strokes one offset apart. */
export const MARK_X = chainX([1, 1]);
