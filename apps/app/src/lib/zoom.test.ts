// AC10 (specs/themes.md, TH-6): ⌘+/⌘−/⌘0 walk the step list, stop at the ends
// and store the level per device.
import { beforeEach, describe, expect, it } from "@rstest/core";

import {
  canZoomIn,
  canZoomOut,
  DEFAULT_ZOOM,
  getZoom,
  isZoomSupported,
  parseZoom,
  resetZoom,
  resetZoomForTest,
  startZoom,
  stepZoom,
  subscribeZoom,
  ZOOM_STEPS,
  ZOOM_STORAGE_KEY,
  zoomIn,
  zoomOut,
} from "./zoom";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

let applied: number[];
let store: ReturnType<typeof memoryStorage>;

function desktop(initial: Record<string, string> = {}, apply?: (scale: number) => Promise<void>) {
  applied = [];
  store = memoryStorage(initial);
  resetZoomForTest({
    enabled: () => true,
    storage: () => store,
    apply:
      apply ??
      (async (scale) => {
        applied.push(scale);
      }),
  });
}

describe("zoom.ts · steps, limits, persistence", () => {
  beforeEach(() => desktop());

  it("walks the spec's step list", () => {
    expect([...ZOOM_STEPS]).toEqual([67, 75, 80, 90, 100, 110, 125, 150, 175, 200]);
    expect(stepZoom(100, 1)).toBe(110);
    expect(stepZoom(100, -1)).toBe(90);
    expect(stepZoom(67, -1)).toBe(67);
    expect(stepZoom(200, 1)).toBe(200);
  });

  it("⌘+ steps up through every level and stops at 200%", async () => {
    const seen: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      await zoomIn();
      seen.push(getZoom());
    }
    expect(seen).toEqual([110, 125, 150, 175, 200, 200, 200]);
    expect(applied).toEqual([1.1, 1.25, 1.5, 1.75, 2]);
    expect(canZoomIn()).toBe(false);
  });

  it("⌘− steps down and stops at 67%", async () => {
    for (let i = 0; i < 6; i += 1) await zoomOut();
    expect(getZoom()).toBe(67);
    expect(applied).toEqual([0.9, 0.8, 0.75, 0.67]);
    expect(canZoomOut()).toBe(false);
  });

  it("⌘0 resets to 100%, and does nothing at 100%", async () => {
    await zoomIn();
    await zoomIn();
    await resetZoom();
    expect(getZoom()).toBe(100);
    expect(applied).toEqual([1.1, 1.25, 1]);
    await resetZoom();
    expect(applied).toHaveLength(3);
  });

  it("stores the level on this device, and 100% as no key at all", async () => {
    await zoomIn();
    expect(store.data.get(ZOOM_STORAGE_KEY)).toBe("110");
    await resetZoom();
    expect(store.data.has(ZOOM_STORAGE_KEY)).toBe(false);
  });

  it("restores the stored level at launch, applying it even at 100%", async () => {
    desktop({ [ZOOM_STORAGE_KEY]: "150" });
    await startZoom();
    expect(getZoom()).toBe(150);
    expect(applied).toEqual([1.5]);

    desktop();
    await startZoom();
    expect(applied).toEqual([1]);
  });

  it("reads a bad or retired stored value as 100%", () => {
    expect(parseZoom("125")).toBe(125);
    expect(parseZoom(" 90 ")).toBe(90);
    expect(parseZoom(80)).toBe(80);
    for (const bad of [null, undefined, "", "abc", "1.25", "120", 500, Number.NaN, {}]) {
      expect(parseZoom(bad)).toBe(DEFAULT_ZOOM);
    }
  });

  it("tells subscribers, once per change", async () => {
    let calls = 0;
    const off = subscribeZoom(() => {
      calls += 1;
    });
    await zoomIn();
    await zoomIn();
    await resetZoom();
    await resetZoom();
    off();
    await zoomIn();
    expect(calls).toBe(3);
  });

  it("lands quick presses in order", async () => {
    void zoomIn();
    void zoomIn();
    await zoomIn();
    expect(getZoom()).toBe(150);
    expect(applied).toEqual([1.1, 1.25, 1.5]);
  });

  it("rolls back when the webview refuses (a shell without the permission)", async () => {
    desktop({}, async () => {
      throw new Error("not allowed");
    });
    const original = console.error;
    console.error = () => {};
    try {
      await zoomIn();
    } finally {
      console.error = original;
    }
    expect(getZoom()).toBe(100);
    expect(store.data.has(ZOOM_STORAGE_KEY)).toBe(false);
  });

  it("shows 100% when the webview refuses at launch, keeping the stored level", async () => {
    desktop({ [ZOOM_STORAGE_KEY]: "150" }, async () => {
      throw new Error("not allowed");
    });
    const original = console.error;
    console.error = () => {};
    try {
      await startZoom();
    } finally {
      console.error = original;
    }
    expect(getZoom()).toBe(100);
    expect(store.data.get(ZOOM_STORAGE_KEY)).toBe("150");
  });

  it("does nothing in a browser: the browser zooms", async () => {
    applied = [];
    store = memoryStorage({ [ZOOM_STORAGE_KEY]: "150" });
    resetZoomForTest({
      enabled: () => false,
      storage: () => store,
      apply: async (scale) => {
        applied.push(scale);
      },
    });
    expect(isZoomSupported()).toBe(false);
    await startZoom();
    await zoomIn();
    await resetZoom();
    expect(getZoom()).toBe(100);
    expect(applied).toEqual([]);
    expect(store.data.get(ZOOM_STORAGE_KEY)).toBe("150");
  });
});
