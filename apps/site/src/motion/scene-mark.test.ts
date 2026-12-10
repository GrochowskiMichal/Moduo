// Where the scene's mark starts: the app's mark on the hero's screen leans with the laptop, and
// the scene's canvas has to land on its pixels, then stand up as it grows.
import { describe, expect, it } from "@rstest/core";

import { STROKE, STROKE_H } from "../lib/stroke";
import { leanAt, MARK_CORNERS, type Pt, standing, UPRIGHT } from "./scene-mark";

const MARK_W = 2 * STROKE.offset + STROKE.w;
/** A corner of the upright frame (u, v in 0–1) through a canvas matrix (dpr 1). */
const through = (m: readonly number[], x: number, y: number): Pt => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

describe("standing", () => {
  it("is the mark's own frame when the mark stands upright", () => {
    const k = 0.04;
    const [tl, tr, bl] = MARK_CORNERS.map(([x, y]): Pt => [100 + x * k, 50 + y * k]);
    const stood = standing(tl, tr, bl)!;
    expect(stood.rect.x).toBeCloseTo(tl[0], 6);
    expect(stood.rect.y).toBeCloseTo(tl[1], 6);
    expect(stood.rect.w).toBeCloseTo(MARK_W * k, 6);
    expect(stood.rect.h).toBeCloseTo(STROKE_H * k, 6);
    stood.lean.forEach((v, i) => expect(v).toBeCloseTo(UPRIGHT[i], 6));
  });

  it("lays the upright frame back onto a leaning mark's corners", () => {
    // The hero's screen at 1440×900: narrower than upright, its top edge running downhill.
    const tl: Pt = [153.42, 435.24];
    const tr: Pt = [176.02, 436.24];
    const bl: Pt = [153.72, 454.33];
    const { rect, lean } = standing(tl, tr, bl)!;
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const m = leanAt(lean, 0, cx, cy, 1);
    const at = (u: number, v: number) => through(m, rect.x + u * rect.w, rect.y + v * rect.h);
    expect(at(0, 0)[0]).toBeCloseTo(tl[0], 6);
    expect(at(0, 0)[1]).toBeCloseTo(tl[1], 6);
    expect(at(1, 0)[0]).toBeCloseTo(tr[0], 6);
    expect(at(1, 0)[1]).toBeCloseTo(tr[1], 6);
    expect(at(0, 1)[0]).toBeCloseTo(bl[0], 6);
    expect(at(0, 1)[1]).toBeCloseTo(bl[1], 6);
    // The frame keeps the mark's proportions and the leaning side's height.
    expect(rect.w / rect.h).toBeCloseTo(MARK_W / STROKE_H, 6);
    expect(rect.h).toBeCloseTo(Math.hypot(bl[0] - tl[0], bl[1] - tl[1]), 6);
  });

  it("has nothing to stand when the mark is not laid out", () => {
    expect(standing([0, 0], [0, 0], [0, 0])).toBeNull();
  });
});

describe("leanAt", () => {
  const lean = standing([153.42, 435.24], [176.02, 436.24], [153.72, 454.33])!.lean;

  it("stands the mark up before it has grown, and keeps it there", () => {
    for (const t of [0.5, 0.8, 1]) {
      const m = leanAt(lean, t, 300, 200, 2);
      [2, 0, 0, 2, 0, 0].forEach((v, i) => expect(m[i]).toBeCloseTo(v, 6));
    }
  });

  it("turns about the mark's center", () => {
    const m = leanAt(lean, 0.2, 300, 200, 1);
    const c = through(m, 300, 200);
    expect(c[0]).toBeCloseTo(300, 6);
    expect(c[1]).toBeCloseTo(200, 6);
  });

  it("leaves an upright mark alone", () => {
    const m = leanAt(UPRIGHT, 0, 300, 200, 2);
    [2, 0, 0, 2, 0, 0].forEach((v, i) => expect(m[i]).toBeCloseTo(v, 6));
  });
});
