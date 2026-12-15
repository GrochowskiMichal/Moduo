import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "@rstest/core";

import { fitAllowedSizes } from "../engine/grid-engine";
import type { WidgetSize } from "../engine/types";
import { allowedSizesFor, WIDGET_CATALOG } from "../registry/catalog";
import {
  DEFAULT_FACE_WEIGHT,
  FACE_FONTS,
  FACE_KINDS,
  FACE_WEIGHTS,
  FACES,
  faceSettingsPatch,
  faceTextProps,
  isFaceKind,
  readFaceSettings,
} from "./faces";

// specs/home-widgets.md AC15: faces offer their faces, the app font plus eight
// face fonts, and three weights (Light by default); faces have no title row.
describe("faces", () => {
  it("Clock offers Numerals (the default), Dial, Day and World", () => {
    expect(FACES.clock.map((f) => f.label)).toEqual(["Numerals", "Dial", "Day", "World"]);
    expect(readFaceSettings("clock", {}).face).toBe("numerals");
  });

  it("each face kind offers its studio faces, the default first", () => {
    expect(FACES.weather.map((f) => f.key)).toEqual(["number", "sky", "chart"]);
    expect(FACES.countdown.map((f) => f.key)).toEqual(["number", "days", "ring", "since"]);
  });

  it("offers the app font and the eight face fonts of H49", () => {
    expect(FACE_FONTS.map((f) => f.name)).toEqual([
      "App font",
      "Geist",
      "Fraunces italic",
      "Big Shoulders",
      "Nunito",
      "Geist Mono",
      "Bodoni Moda",
      "Space Grotesk",
      "Unbounded",
    ]);
  });

  it("each font has Light, Regular and Bold, lightest first", () => {
    expect(FACE_WEIGHTS).toEqual(["light", "regular", "bold"]);
    for (const f of FACE_FONTS) {
      expect(f.weights.light, f.name).toBeLessThan(f.weights.regular);
      expect(f.weights.regular, f.name).toBeLessThan(f.weights.bold);
    }
    // Bodoni Moda ships from 400 (studio-group4.js FACEF).
    expect(FACE_FONTS.find((f) => f.key === "bodoni")?.weights).toEqual({
      light: 400,
      regular: 500,
      bold: 700,
    });
  });

  it("a new face is Light in the app font", () => {
    expect(DEFAULT_FACE_WEIGHT).toBe("light");
    for (const kind of FACE_KINDS) {
      expect(readFaceSettings(kind, {})).toMatchObject({ font: "app", weight: "light" });
    }
  });

  it("reads saved settings and drops ones it doesn't know", () => {
    expect(
      readFaceSettings("clock", { face: "dial", faceFont: "bodoni", faceWeight: "bold" }),
    ).toEqual({ face: "dial", font: "bodoni", weight: "bold" });
    expect(readFaceSettings("clock", { face: "sky", faceFont: "comic", faceWeight: 900 })).toEqual({
      face: "numerals",
      font: "app",
      weight: "light",
    });
  });

  it("writes a face, font and weight through one patch", () => {
    expect(faceSettingsPatch({ face: "world", font: "mono", weight: "regular" })).toEqual({
      face: "world",
      faceFont: "mono",
      faceWeight: "regular",
    });
    expect(faceSettingsPatch({ weight: "bold" })).toEqual({ faceWeight: "bold" });
  });

  it("draws in the face's font through data attributes, never inline styles", () => {
    expect(faceTextProps("fraunces", "light")).toEqual({
      "data-face-font": "fraunces",
      "data-face-weight": "light",
    });
  });

  it("tokens.css carries each font's family and the same three weights; faces.css applies them", () => {
    const styles = path.resolve(__dirname, "../../../styles");
    const tokens = readFileSync(path.join(styles, "tokens.css"), "utf8");
    const faces = readFileSync(path.join(styles, "faces.css"), "utf8");
    for (const f of FACE_FONTS) {
      expect(tokens, f.key).toContain(`--font-face-${f.key}:`);
      expect(tokens).toContain(`--face-${f.key}-light: ${f.weights.light};`);
      expect(tokens).toContain(`--face-${f.key}-regular: ${f.weights.regular};`);
      expect(tokens).toContain(`--face-${f.key}-bold: ${f.weights.bold};`);
      const block = new RegExp(`\\[data-face-font="${f.key}"\\]\\s*\\{([^}]*)\\}`).exec(faces)?.[1];
      expect(block, f.key).toBeDefined();
      for (const w of FACE_WEIGHTS)
        expect(block).toContain(`--face-w-${w}: var(--face-${f.key}-${w});`);
      expect(block).toContain(`font-family: var(--font-face-${f.key});`);
      if (f.italic) expect(block).toContain("font-style: italic;");
    }
  });

  it("faces have no title row: the catalog marks them and their bodies draw the tile", () => {
    for (const kind of FACE_KINDS) expect(isFaceKind(kind)).toBe(true);
    expect(WIDGET_CATALOG.clock.face).toBe(true);
    expect(WIDGET_CATALOG.weather.face).toBe(true);
    expect(WIDGET_CATALOG.weather.drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG.countdown.face).toBe(true);
    expect(WIDGET_CATALOG.countdown.drawsOwnTitle).toBe(true);
    expect(isFaceKind("focus")).toBe(false);
    expect(WIDGET_CATALOG.focus.face).toBeUndefined();
    expect(WIDGET_CATALOG.clock.drawsOwnTitle).toBe(true);
  });

  it("Clock offers exactly the sizes the studio drew: 1×1, 2×1 and 2×2", () => {
    expect(WIDGET_CATALOG.clock.sizes).toEqual(["1x1", "2x1", "2x2"]);
  });

  it("Countdown offers the sizes the studio drew: 1×1 and 2×1 (the default)", () => {
    expect(WIDGET_CATALOG.countdown.sizes).toEqual(["1x1", "2x1"]);
    expect(WIDGET_CATALOG.countdown.defaultSize).toBe("2x1");
  });

  it("Weather offers exactly the sizes the studio drew: 1×1 and 2×1, Number by default (HW-41)", () => {
    expect(WIDGET_CATALOG.weather.sizes).toEqual(["1x1", "2x1"]);
    expect(WIDGET_CATALOG.weather.defaultSize).toBe("2x1");
    expect(readFaceSettings("weather", {})).toEqual({
      face: "number",
      font: "app",
      weight: "light",
    });
  });

  it("a saved 2×2 or 4×2 Weather becomes 2×1 in place, its city kept (AC2)", () => {
    const tile = (id: string, size: WidgetSize, x: number) => ({
      id,
      type: "weather" as const,
      size,
      x,
      y: 0,
      config: { weatherCity: "Warsaw, Poland", weatherLat: 52.23, weatherLon: 21.01 },
    });
    const out = fitAllowedSizes(
      { version: 2, pages: [{ id: "p", widgets: [tile("a", "2x2", 0), tile("b", "4x2", 2)] }] },
      allowedSizesFor,
    );
    expect(out.pages[0]?.widgets).toMatchObject([
      { id: "a", size: "2x1", x: 0, y: 0, config: { weatherCity: "Warsaw, Poland" } },
      { id: "b", size: "2x1", x: 2, y: 0 },
    ]);
  });
});
