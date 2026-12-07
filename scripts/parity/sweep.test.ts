// NV-19 contract tests: the look sweep (specs/native-visual-parity.md, AC15).
// `bun run parity --sweep` plays every scene in each look of scenes.json's "looks", so the list
// itself is the sweep: every density × radius at the default shade and accent, then every shade
// and every accent on the default density and radius (the axes tasks-list.spec.ts sweeps).
// Pure: no stack, no browser.

import { describe, expect, it } from "bun:test";

import { APPEARANCE_OPTIONS } from "../../apps/app/src/lib/appearance";
import { appearanceOf, loadScenes } from "./scenes";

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
    for (const shade of APPEARANCE_OPTIONS.shade)
      expect(looks).toContainEqual({ ...DEFAULT, shade });
    for (const accent of APPEARANCE_OPTIONS.accent)
      expect(looks).toContainEqual({ ...DEFAULT, accent });
  });

  it("names only values the app knows, and no look twice", () => {
    for (const look of looks)
      for (const [key, value] of Object.entries(look))
        expect(
          APPEARANCE_OPTIONS[key as keyof typeof APPEARANCE_OPTIONS],
        ).toContain(value);
    const keys = looks.map((l) => JSON.stringify(l));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("a look without a shade or accent reads as black and mono; default radius as soft", () => {
    expect(
      appearanceOf({ theme: "dark", density: "dense", radius: "default" }),
    ).toEqual({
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
