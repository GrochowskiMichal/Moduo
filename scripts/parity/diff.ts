// The parity comparer (specs/native-visual-parity.md, NV-4): one web picture against one native
// picture of the same scene, judged overall and per region (top bar, rail, centre, detail,
// bottom bar) against the calibrated budget.
//
// Pixels go through Playwright's bundled pixelmatch (playwright-core's image comparator, no new
// dependency) with antialias detection on, so the glyph-edge pixels two text engines shade
// differently are left out. What is left is judged two ways per region:
//   ratio  the share of the region's pixels that differ: how much of it is wrong;
//   tile   the worst share in any control-sized window (TILE logical px, sliding by STRIDE):
//          a moved or resized control is a dense patch, however big the region around it.
// A region passes when both are within BUDGET. The budget's numbers come from the calibration
// (`bun run parity --calibrate`) and are recorded under the spec's Assumptions and in
// docs/decisions/desktop-release.md.

import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// playwright-core comes with @playwright/test, which the e2e package declares.
const requireFromE2e = createRequire(path.join(ROOT, "e2e/package.json"));

type Comparator = (
  actual: Buffer,
  expected: Buffer,
  options?: { threshold?: number; maxDiffPixels?: number },
) => { errorMessage: string; diff?: Buffer } | null;

type PngCodec = {
  sync: {
    read(buffer: Buffer): { width: number; height: number; data: Buffer };
    write(png: { width: number; height: number; data: Uint8Array }): Buffer;
  };
};

let codec: { compare: Comparator; PNG: PngCodec } | null = null;

function playwright(): { compare: Comparator; PNG: PngCodec } {
  if (codec) return codec;
  const core = requireFromE2e("playwright-core/lib/coreBundle") as {
    utils: { getComparator(mime: string): Comparator };
  };
  const bundle = requireFromE2e("playwright-core/lib/utilsBundle") as { PNG: PngCodec };
  codec = { compare: core.utils.getComparator("image/png"), PNG: bundle.PNG };
  return codec;
}

/** Device pixels, RGBA. */
export type RawImage = { width: number; height: number; data: Uint8Array };
/** Logical pixels (the window's points). */
export type Box = { x: number; y: number; width: number; height: number };

export type Budget = {
  /** pixelmatch's per-pixel colour threshold (0..1, YIQ distance). */
  threshold: number;
  /** The most of a region that may differ (0..1). */
  ratio: number;
  /** The most of any control-sized window that may differ (0..1). */
  tile: number;
  /** That window's side (logical px). */
  window: number;
  /**
   * The longest straight line of differing pixels allowed (logical px). A moved or resized
   * control leaves its edges behind as long straight lines; glyph noise never draws one.
   */
  run: number;
  /** How far the window slides (logical px). */
  stride: number;
};

/**
 * The engine noise floor, measured by `bun run parity --calibrate` (re-measured 2026-12-01, NV-5,
 * once both apps drew the same @fontsource Geist files): the gallery's text sheet (every type
 * role) drawn by the native app (CoreText/Metal) and by Chromium (Skia) at the same places
 * differs after antialias detection by this much.
 */
export const NOISE = { ratio: 0.0026, tile: 0.0342, run: 12.5 };

/**
 * The budget: the floor plus a margin of about 1.5×. A 1 px shift of a 24 px control leaves
 * 24 px edge lines (over `run`) and fills 4.7% of the 32 px window around it; glyph noise draws
 * lines of at most 12.5 px, fills at most 3.4% of a window and 0.26% of a text-dense block.
 */
export const BUDGET: Budget = {
  threshold: 0.1,
  ratio: 0.004,
  tile: 0.05,
  window: 32,
  stride: 8,
  run: 18,
};

export type RegionResult = {
  name: string;
  box: Box;
  /** The share of the region's pixels that differ. */
  ratio: number;
  /** The worst control-sized window's share. */
  tile: number;
  /** The longest straight line of differing pixels (logical px). */
  run: number;
  pass: boolean;
};

export type Comparison = {
  pass: boolean;
  /** The share of the whole picture that differs. */
  overall: number;
  /** The worst window anywhere in the picture. */
  tile: number;
  regions: RegionResult[];
  /** The failing region that is furthest over its budget, else the one with most difference. */
  worst: string | null;
  /** Width and height differ: the pictures were padded to compare. */
  sizeMismatch: boolean;
  /** pixelmatch's picture: red where pixels differ, yellow where antialiasing was forgiven. */
  diff: RawImage;
};

export function decodePng(png: Buffer | Uint8Array): RawImage {
  const img = playwright().PNG.sync.read(Buffer.from(png));
  return { width: img.width, height: img.height, data: new Uint8Array(img.data) };
}

export function encodePng(img: RawImage): Buffer {
  return playwright().PNG.sync.write(img);
}

/** Compares the web picture (the reference) with the native one. */
export function compareImages(
  web: RawImage,
  native: RawImage,
  opts: { regions: Record<string, Box>; scale: number; budget?: Budget },
): Comparison {
  const budget = opts.budget ?? BUDGET;
  const width = Math.max(web.width, native.width);
  const height = Math.max(web.height, native.height);
  const sizeMismatch = web.width !== native.width || web.height !== native.height;
  const { compare } = playwright();
  // pixelmatch(expected = web, actual = native); a zero allowance hands back its diff picture.
  const result = compare(encodePng(native), encodePng(web), {
    threshold: budget.threshold,
    maxDiffPixels: 0,
  });
  const diff: RawImage = result?.diff
    ? decodePng(result.diff)
    : { width, height, data: greyOf(web, width, height) };
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; p < mask.length; i += 4, p++) {
    // pixelmatch paints a differing pixel pure red; forgiven antialiasing is yellow, the rest grey.
    if (diff.data[i] === 255 && diff.data[i + 1] === 0 && diff.data[i + 2] === 0) mask[p] = 1;
  }
  const sum = integral(mask, width, height);
  const scale = opts.scale;
  const whole: Box = { x: 0, y: 0, width: width / scale, height: height / scale };
  const overallStats = judge(sum, mask, width, height, whole, scale, budget);
  const regions = Object.entries(opts.regions).map(([name, box]) => {
    const s = judge(sum, mask, width, height, box, scale, budget);
    return {
      name,
      box,
      ratio: s.ratio,
      tile: s.tile,
      run: s.run,
      pass: s.ratio <= budget.ratio && s.tile <= budget.tile && s.run <= budget.run,
    };
  });
  const failing = regions.filter((r) => !r.pass);
  const over = (r: RegionResult) =>
    Math.max(r.ratio / budget.ratio, r.tile / budget.tile, r.run / budget.run);
  const worstOf = (list: RegionResult[], key: (r: RegionResult) => number) =>
    list.reduce<RegionResult | null>((w, r) => (!w || key(r) > key(w) ? r : w), null);
  const worst =
    (failing.length
      ? worstOf(failing, over)
      : worstOf(
          regions.filter((r) => r.ratio > 0),
          (r) => r.ratio,
        )
    )?.name ?? null;
  return {
    pass: !sizeMismatch && failing.length === 0,
    overall: overallStats.ratio,
    tile: overallStats.tile,
    regions,
    worst,
    sizeMismatch,
    diff,
  };
}

/** The web picture in grey: pixelmatch's diff of two identical pictures (it returns none). */
function greyOf(img: RawImage, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      const o = (y * width + x) * 4;
      const luma = 0.299 * img.data[i]! + 0.587 * img.data[i + 1]! + 0.114 * img.data[i + 2]!;
      const v = Math.round(255 + (luma - 255) * 0.1);
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 255;
    }
  return out;
}

/** A summed-area table of the mask, (width+1)×(height+1). */
function integral(mask: Uint8Array, width: number, height: number): Float64Array {
  const w = width + 1;
  const sum = new Float64Array(w * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += mask[y * width + x]!;
      sum[(y + 1) * w + x + 1] = sum[y * w + x + 1]! + row;
    }
  }
  return sum;
}

function count(sum: Float64Array, width: number, x0: number, y0: number, x1: number, y1: number) {
  const w = width + 1;
  return sum[y1 * w + x1]! - sum[y0 * w + x1]! - sum[y1 * w + x0]! + sum[y0 * w + x0]!;
}

/** A box's share of differing pixels, and its worst control-sized window. */
function judge(
  sum: Float64Array,
  mask: Uint8Array,
  width: number,
  height: number,
  box: Box,
  scale: number,
  budget: Budget,
) {
  const x0 = clamp(Math.round(box.x * scale), 0, width);
  const y0 = clamp(Math.round(box.y * scale), 0, height);
  const x1 = clamp(Math.round((box.x + box.width) * scale), 0, width);
  const y1 = clamp(Math.round((box.y + box.height) * scale), 0, height);
  const area = (x1 - x0) * (y1 - y0);
  if (area <= 0) return { ratio: 0, tile: 0, run: 0 };
  const ratio = count(sum, width, x0, y0, x1, y1) / area;
  const t = budget.window * scale;
  const step = budget.stride * scale;
  const tw = Math.min(t, x1 - x0);
  const th = Math.min(t, y1 - y0);
  let tile = 0;
  if (ratio > 0) {
    for (let y = y0; ; y += step) {
      const ty = Math.min(y, y1 - th);
      for (let x = x0; ; x += step) {
        const tx = Math.min(x, x1 - tw);
        tile = Math.max(tile, count(sum, width, tx, ty, tx + tw, ty + th) / (tw * th));
        if (tx + tw >= x1) break;
      }
      if (ty + th >= y1) break;
    }
  }
  return { ratio, tile, run: ratio > 0 ? longestRun(mask, width, x0, y0, x1, y1) / scale : 0 };
}

/** The longest horizontal or vertical line of set pixels inside the box (device px). */
function longestRun(
  mask: Uint8Array,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  let best = 0;
  const down = new Uint32Array(x1 - x0);
  for (let y = y0; y < y1; y++) {
    let across = 0;
    for (let x = x0; x < x1; x++) {
      if (mask[y * width + x]) {
        across += 1;
        down[x - x0] = down[x - x0]! + 1;
        best = Math.max(best, across, down[x - x0]!);
      } else {
        across = 0;
        down[x - x0] = 0;
      }
    }
  }
  return best;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
