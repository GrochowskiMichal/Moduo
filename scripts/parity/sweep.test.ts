// NV-19 contract tests: the look sweep (specs/native-visual-parity.md, AC15).
// `bun run parity --sweep` plays every scene in each look of scenes.json's "looks", so the list
// itself is the sweep: every density × radius at the default shade and accent, then every shade
// and every accent on the default density and radius (the axes tasks-list.spec.ts sweeps).
// Pure: no stack, no browser.

import { describe, expect, it } from "bun:test";

import { APPEARANCE_OPTIONS } from "../../apps/app/src/lib/appearance";
import { LEGACY_SHADE_TINT } from "../../apps/app/src/lib/theme-model";
import { appearanceOf, loadScenes } from "./scenes";

// The native port still draws the retired theme + shade look (themes TH-4 moved the
// app to surface + tint; e2e/parity/web.ts pins web's surface to match), so the
// sweep's vocabulary is the legacy one. Custom accents need a hue: no look names one.
const SHADES = Object.keys(LEGACY_SHADE_TINT);
const ACCENTS = APPEARANCE_OPTIONS.accent.filter((a) => a !== "custom");
const KNOWN: Record<string, readonly string[]> = {
  theme: ["dark", "light"],
  shade: SHADES,
  accent: ACCENTS,
  density: APPEARANCE_OPTIONS.density,
  radius: APPEARANCE_OPTIONS.radius,
};

const file = loadScenes();
const looks = Object.values(file.looks).map(appearanceOf);
const DEFAULT = appearanceOf(file.looks.default!);

describe("parity look sweep", () => {
  it("the default look is the app's default appearance", () => {
    expect(DEFAULT).toEqual({
      theme: "dark",
      shade: "black",
      accent: "mono",
      density: "comfortable",
      radius: "soft",
    });
  });

  it("covers every density × radius at the default shade and accent", () => {
    for (const density of APPEARANCE_OPTIONS.density)
      for (const radius of APPEARANCE_OPTIONS.radius)
        expect(looks).toContainEqual({ ...DEFAULT, density, radius });
  });

  it("covers every shade and every accent at the default density and radius", () => {
    for (const shade of SHADES) expect(looks).toContainEqual({ ...DEFAULT, shade });
    for (const accent of ACCENTS) expect(looks).toContainEqual({ ...DEFAULT, accent });
  });

  it("names only values the app knows, and no look twice", () => {
    for (const look of looks)
      for (const [key, value] of Object.entries(look)) expect(KNOWN[key]).toContain(value);
    const keys = looks.map((l) => JSON.stringify(l));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("a look without a shade or accent reads as black and mono; default radius as soft", () => {
    expect(appearanceOf({ theme: "dark", density: "dense", radius: "default" })).toEqual({
      theme: "dark",
      shade: "black",
      accent: "mono",
      density: "dense",
      radius: "soft",
    });
    expect(
      appearanceOf({
        theme: "dark",
        density: "compact",
        radius: "round",
        shade: "plum",
        accent: "teal",
      }),
    ).toEqual({
      theme: "dark",
      shade: "plum",
      accent: "teal",
      density: "compact",
      radius: "round",
    });
  });
});
