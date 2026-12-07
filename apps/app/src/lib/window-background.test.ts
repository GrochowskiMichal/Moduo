// AC12 desktop (TH-6): the window starts on Dark's canvas and takes the stored
// canvas from the theme-color meta.
import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "@rstest/core";

import { canvasHex, DEFAULT_APPEARANCE, effectiveAppearance } from "./appearance";
import { readCanvasHex } from "./window-background";

const TAURI_CONF = path.resolve(__dirname, "../../../desktop/src-tauri/tauri.conf.json");

afterEach(() => {
  document.head.querySelector('meta[name="theme-color"]')?.remove();
});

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
});
