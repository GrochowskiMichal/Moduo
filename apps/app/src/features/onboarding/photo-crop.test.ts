import { describe, expect, it } from "@rstest/core";

import {
  baseScale,
  clampOffset,
  clampZoom,
  cropRect,
  MAX_PHOTO_BYTES,
  MAX_ZOOM,
  mayBePhoto,
  MIN_ZOOM,
  offsetAfterZoom,
} from "./photo-crop";

const BOX = { width: 392, height: 240 };
const RING = 184;

describe("mayBePhoto", () => {
  it("takes the photo types and HEIC, up to 10 MB", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic"]) {
      expect(mayBePhoto({ type, name: "a", size: 1000 })).toBe(true);
    }
    expect(mayBePhoto({ type: "image/jpeg", name: "a.jpg", size: MAX_PHOTO_BYTES })).toBe(true);
  });

  it("refuses other files, empty files and anything over 10 MB", () => {
    expect(mayBePhoto({ type: "application/pdf", name: "a.pdf", size: 1000 })).toBe(false);
    expect(mayBePhoto({ type: "image/svg+xml", name: "a.svg", size: 1000 })).toBe(false);
    expect(mayBePhoto({ type: "image/jpeg", name: "a.jpg", size: 0 })).toBe(false);
    expect(mayBePhoto({ type: "image/jpeg", name: "a.jpg", size: 12 * 1024 * 1024 })).toBe(false);
  });

  it("falls back to the extension when the browser gives no type (HEIC)", () => {
    expect(mayBePhoto({ type: "", name: "IMG_0001.HEIC", size: 1000 })).toBe(true);
    expect(mayBePhoto({ type: "", name: "notes.txt", size: 1000 })).toBe(false);
  });
});

describe("crop geometry", () => {
  const landscape = { width: 1600, height: 1200 };

  it("covers the box at zoom 1", () => {
    const s = baseScale(landscape, BOX);
    expect(landscape.width * s).toBeGreaterThanOrEqual(BOX.width);
    expect(landscape.height * s).toBeGreaterThanOrEqual(BOX.height);
  });

  it("never lets the circle leave the photo", () => {
    const s = baseScale(landscape, BOX);
    const far = clampOffset({ x: 10_000, y: -10_000 }, landscape, s, RING);
    expect(far.x).toBe((landscape.width * s - RING) / 2);
    expect(far.y).toBe(-(landscape.height * s - RING) / 2);
    const rect = cropRect(landscape, s, far, RING);
    expect(rect.x).toBeCloseTo(0);
    expect(rect.y + rect.size).toBeCloseTo(landscape.height);
  });

  it("crops the centre square under a centred circle", () => {
    const s = baseScale(landscape, BOX);
    const rect = cropRect(landscape, s, { x: 0, y: 0 }, RING);
    expect(rect.x + rect.size / 2).toBeCloseTo(800);
    expect(rect.y + rect.size / 2).toBeCloseTo(600);
    expect(rect.size).toBeCloseTo(RING / s);
  });

  it("keeps the point under the circle in place when zooming", () => {
    const s1 = baseScale(landscape, BOX);
    const s2 = s1 * 2;
    const start = { x: 30, y: -20 };
    const before = cropRect(landscape, s1, start, RING);
    const after = cropRect(landscape, s2, offsetAfterZoom(start, landscape, s1, s2, RING), RING);
    expect(after.x + after.size / 2).toBeCloseTo(before.x + before.size / 2);
    expect(after.y + after.size / 2).toBeCloseTo(before.y + before.size / 2);
  });

  it("clamps zoom to the slider's range", () => {
    expect(clampZoom(0)).toBe(MIN_ZOOM);
    expect(clampZoom(9)).toBe(MAX_ZOOM);
    expect(clampZoom(1.5)).toBe(1.5);
  });
});
