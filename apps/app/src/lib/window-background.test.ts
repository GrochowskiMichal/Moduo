// AC12 desktop (TH-6): the window starts on Dark's canvas and takes the stored
// canvas from the theme-color meta.
import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "@rstest/core";

import { canvasHex, DEFAULT_APPEARANCE, effectiveAppearance } from "./appearance";
import {
  readCanvasHex,
  resetWindowBackgroundForTest,
  startWindowBackground,
} from "./window-background";

const TAURI_CONF = path.resolve(__dirname, "../../../desktop/src-tauri/tauri.conf.json");

afterEach(() => {
  resetWindowBackgroundForTest();
  document.head.querySelector('meta[name="theme-color"]')?.remove();
});

function setCanvas(hex: string): HTMLMetaElement {
  let meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = hex;
  return meta;
}

/** MutationObserver callbacks run as microtasks. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A native set that waits until the test lets it land. */
function deferredSetter() {
  const calls: string[] = [];
  const pending: Array<() => void> = [];
  const set = (hex: string) =>
    new Promise<void>((resolve) => {
      calls.push(hex);
      pending.push(resolve);
    });
  const landNext = () => pending.shift()?.();
  return { calls, set, landNext };
}

describe("window background", () => {
  it("tauri.conf.json starts the window on the default (Dark) canvas", () => {
    const conf = JSON.parse(readFileSync(TAURI_CONF, "utf8")) as {
      app: { windows: { backgroundColor?: string }[] };
    };
    const effective = effectiveAppearance(DEFAULT_APPEARANCE, {
      prefersDark: true,
      prefersMoreContrast: false,
    });
    expect(effective.surface).toBe("dark");
    expect(conf.app.windows[0]?.backgroundColor).toBe(canvasHex(DEFAULT_APPEARANCE, effective));
  });

  it("reads the canvas from the theme-color meta", () => {
    expect(readCanvasHex()).toBeNull();
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = "#F5F5F4";
    document.head.appendChild(meta);
    expect(readCanvasHex()).toBe("#f5f5f4");
    meta.content = "red; something";
    expect(readCanvasHex()).toBeNull();
  });

  it("sets the first canvas at once, then only the newest after a burst (themes call 31)", async () => {
    const native = deferredSetter();
    resetWindowBackgroundForTest({ enabled: () => true, set: native.set });
    setCanvas("#111111");
    const first = startWindowBackground();
    expect(native.calls).toEqual(["#111111"]);

    // A drag through surfaces: three canvases while the first set is in flight.
    for (const hex of ["#222222", "#333333", "#444444"]) {
      setCanvas(hex);
      await flush();
    }
    expect(native.calls).toEqual(["#111111"]);

    native.landNext();
    await flush();
    expect(native.calls).toEqual(["#111111", "#444444"]);
    native.landNext();
    await first;
    await flush();
    expect(native.calls).toEqual(["#111111", "#444444"]);

    // Back to a colour already set: nothing to do.
    setCanvas("#444444");
    await flush();
    expect(native.calls).toHaveLength(2);
  });

  it("keeps going to a newer canvas when a set fails, and retries on the next change", async () => {
    const calls: string[] = [];
    let fail = true;
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      resetWindowBackgroundForTest({
        enabled: () => true,
        set: async (hex) => {
          calls.push(hex);
          if (fail) throw new Error("no permission");
        },
      });
      setCanvas("#aaaaaa");
      await startWindowBackground();
      expect(calls).toEqual(["#aaaaaa"]);
      expect(errors).toHaveLength(1);

      fail = false;
      setCanvas("#bbbbbb");
      await flush();
      expect(calls).toEqual(["#aaaaaa", "#bbbbbb"]);
    } finally {
      console.error = original;
    }
  });
});
