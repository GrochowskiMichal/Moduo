// NV-19 contract tests: the look sweep (specs/native-visual-parity.md, AC15).
// `bun run parity --sweep` plays every scene in each look of scenes.json's "looks", so the list
// itself is the sweep: every density × radius at the default shade and accent, then every shade
// and every accent on the default density and radius (the axes tasks-list.spec.ts sweeps).
// The looks keep the native app's legacy words (theme, shade); `appearanceOf` turns each into the
// web's TH-4 appearance (surface, tint), which is what these tests check against the app.
// Pure: no stack, no browser.

import { describe, expect, it } from "bun:test";

import { APPEARANCE_OPTIONS } from "../../apps/app/src/lib/appearance";
import { LEGACY_SHADE_TINT, type LegacyShade } from "../../apps/app/src/lib/theme-model";
import { appearanceOf, loadScenes } from "./scenes";

const file = loadScenes();
const rawLooks = Object.values(file.looks);
const looks = rawLooks.map(appearanceOf);
const DEFAULT = appearanceOf(file.looks.default!);

describe("parity look sweep", () => {
  it("the default look is the app's default appearance on the Black surface", () => {
    expect(DEFAULT).toEqual({
      surface: "black",
      matchSystem: false,
      tint: "neutral",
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

  it("covers every legacy shade and every preset accent at the default density and radius", () => {
    for (const shade of Object.keys(LEGACY_SHADE_TINT) as LegacyShade[])
      expect(looks).toContainEqual({ ...DEFAULT, tint: LEGACY_SHADE_TINT[shade] });
    for (const accent of APPEARANCE_OPTIONS.accent.filter((a) => a !== "custom"))
      expect(looks).toContainEqual({ ...DEFAULT, accent });
  });

  it("names only values the app knows, and no look twice", () => {
    for (const look of looks) {
      expect(APPEARANCE_OPTIONS.surface).toContain(look.surface);
      expect(APPEARANCE_OPTIONS.tint).toContain(look.tint);
      expect(APPEARANCE_OPTIONS.accent).toContain(look.accent);
      expect(APPEARANCE_OPTIONS.density).toContain(look.density);
      expect(APPEARANCE_OPTIONS.radius).toContain(look.radius);
    }
    // Two legacy shades (cool, slate) now share one tint, so looks are told apart as written.
    const keys = rawLooks.map((l) => JSON.stringify(l));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("a look without a shade or accent reads as neutral and mono; default radius as soft", () => {
    expect(appearanceOf({ theme: "dark", density: "dense", radius: "default" })).toEqual({
      surface: "black",
      matchSystem: false,
      tint: "neutral",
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
      surface: "black",
      matchSystem: false,
      tint: "plum",
      accent: "teal",
      density: "compact",
      radius: "round",
    });
  });
});
