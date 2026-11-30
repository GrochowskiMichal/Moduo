// Contract tests for the parity comparer (specs/native-visual-parity.md, NV-4): engine noise
// (antialiased glyph edges) passes, a moved element fails, and every region is judged on its own.

import { describe, expect, it } from "bun:test";

import { type Box, BUDGET, compareImages, type RawImage } from "./diff";

const SCALE = 2;
const W = 400;
const H = 300;
const BG = [10, 10, 10] as const;
const FG = [236, 236, 236] as const;

function blank(): RawImage {
  const data = new Uint8Array(W * SCALE * H * SCALE * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = BG[0];
    data[i + 1] = BG[1];
    data[i + 2] = BG[2];
    data[i + 3] = 255;
  }
  return { width: W * SCALE, height: H * SCALE, data };
}

/** Blends FG over a device pixel with coverage 0..1. */
function paint(img: RawImage, x: number, y: number, coverage: number): void {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height || coverage <= 0) return;
  const c = Math.min(1, coverage);
  const i = (y * img.width + x) * 4;
  for (let k = 0; k < 3; k++) img.data[i + k] = Math.round(BG[k]! + (FG[k]! - BG[k]!) * c);
}

/** A solid control: a box in logical px, pixel-aligned (a button, a chip). */
function control(img: RawImage, x: number, y: number, w: number, h: number): void {
  for (let dy = 0; dy < h * SCALE; dy++)
    for (let dx = 0; dx < w * SCALE; dx++) paint(img, x * SCALE + dx, y * SCALE + dy, 1);
}

/**
 * Glyph-like strokes with antialiased edges, drawn at a sub-pixel offset (device px): what two
 * text engines do differently with the same word at the same place.
 */
function glyphs(img: RawImage, x: number, y: number, offset: number): void {
  const ox = x * SCALE + offset;
  const oy = y * SCALE;
  // A few letters' worth: rings (o, e) and stems (l, i), 13 px text at scale 2.
  for (let letter = 0; letter < 8; letter++) {
    const cx = ox + letter * 18 + 7;
    const cy = oy + 13;
    if (letter % 2 === 0) {
      // a ring: outer radius 7, inner 4.6
      for (let py = Math.floor(cy - 9); py <= cy + 9; py++)
        for (let px = Math.floor(cx - 9); px <= cx + 9; px++) {
          let cover = 0;
          for (let sy = 0; sy < 4; sy++)
            for (let sx = 0; sx < 4; sx++) {
              const d = Math.hypot(px + (sx + 0.5) / 4 - cx, py + (sy + 0.5) / 4 - cy);
              if (d <= 7 && d >= 4.6) cover += 1 / 16;
            }
          paint(img, px, py, cover);
        }
    } else {
      // a stem 2.6 px wide, 20 px tall
      for (let py = oy + 3; py < oy + 23; py++)
        for (let px = Math.floor(cx - 3); px <= cx + 3; px++) {
          const left = Math.max(px, cx - 1.3);
          const right = Math.min(px + 1, cx + 1.3);
          paint(img, px, py, Math.max(0, right - left));
        }
    }
  }
}

const ALL: Record<string, Box> = { all: { x: 0, y: 0, width: W, height: H } };

describe("the parity comparer", () => {
  it("identical images pass", () => {
    const a = blank();
    control(a, 40, 40, 24, 24);
    glyphs(a, 100, 40, 0);
    const b = blank();
    control(b, 40, 40, 24, 24);
    glyphs(b, 100, 40, 0);
    const r = compareImages(a, b, { regions: ALL, scale: SCALE });
    expect(r.pass).toBe(true);
    expect(r.overall).toBe(0);
    expect(r.regions.every((x) => x.pass && x.ratio === 0)).toBe(true);
  });

  it("a 1 px element shift fails", () => {
    const a = blank();
    const b = blank();
    // The same row of text on both sides, so the control is a small part of the region.
    glyphs(a, 100, 40, 0);
    glyphs(b, 100, 40, 0);
    control(a, 40, 40, 24, 24);
    control(b, 41, 40, 24, 24); // one logical pixel to the right
    const r = compareImages(a, b, { regions: ALL, scale: SCALE });
    expect(r.pass).toBe(false);
    expect(r.regions.find((x) => x.name === "all")?.pass).toBe(false);
    // The budget exists and is what judged it.
    expect(BUDGET.tile).toBeGreaterThan(0);
  });

  it("antialiased text edges pass", () => {
    const a = blank();
    const b = blank();
    for (let row = 0; row < 6; row++) {
      glyphs(a, 20, 20 + row * 30, 0);
      glyphs(b, 20, 20 + row * 30, 0.35); // the other engine places the glyphs a third of a pixel over
      glyphs(a, 200, 20 + row * 30, 0);
      glyphs(b, 200, 20 + row * 30, -0.3);
    }
    const r = compareImages(a, b, { regions: ALL, scale: SCALE });
    expect(r.pass).toBe(true);
  });

  it("regions are judged separately", () => {
    const a = blank();
    const b = blank();
    control(b, 10, 100, 48, 24); // something drawn in the rail that the other side lacks
    const regions: Record<string, Box> = {
      rail: { x: 0, y: 0, width: 120, height: H },
      centre: { x: 120, y: 0, width: W - 120, height: H },
    };
    const r = compareImages(a, b, { regions, scale: SCALE });
    const by = Object.fromEntries(r.regions.map((x) => [x.name, x]));
    expect(by.rail?.pass).toBe(false);
    expect(by.centre?.pass).toBe(true);
    expect(by.centre?.ratio).toBe(0);
    expect(r.pass).toBe(false);
    expect(r.worst).toBe("rail");
  });
});
