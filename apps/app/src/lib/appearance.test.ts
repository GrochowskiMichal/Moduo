import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";
import { renderHook } from "@testing-library/react";

import {
  type Appearance,
  applyAppearance,
  CUSTOM_ROOT_PROPERTIES,
  DEFAULT_APPEARANCE,
  effectiveAppearance,
  legacyShade,
  parseAppearance,
  pickSynced,
  readLocalAppearance,
  resetAppearanceForTest,
  sanitizeSynced,
  startAppearance,
  storedForm,
  SYNCED_KEYS,
  useSystemAppearance,
} from "./appearance";
import { accentProperties, num, TINT_AMOUNT_CAP, tintChroma } from "./theme-model";

// jsdom has no matchMedia: a controllable stand-in for the two queries the
// appearance watches.
type FakeQuery = {
  matches: boolean;
  listeners: Set<() => void>;
};
const queries = new Map<string, FakeQuery>();

function setSystem(media: string, matches: boolean) {
  const q = queries.get(media) ?? { matches, listeners: new Set() };
  q.matches = matches;
  queries.set(media, q);
  for (const listener of q.listeners) listener();
}

const DARK = "(prefers-color-scheme: dark)";
const MORE_CONTRAST = "(prefers-contrast: more)";

function installMatchMedia() {
  queries.clear();
  queries.set(DARK, { matches: true, listeners: new Set() });
  queries.set(MORE_CONTRAST, { matches: false, listeners: new Set() });
  window.matchMedia = ((media: string) => {
    const q = queries.get(media) ?? { matches: false, listeners: new Set() };
    queries.set(media, q);
    return {
      media,
      get matches() {
        return q.matches;
      },
      addEventListener: (_: string, l: () => void) => q.listeners.add(l),
      removeEventListener: (_: string, l: () => void) => q.listeners.delete(l),
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
}

const root = () => document.documentElement;
const attr = (name: string) => root().getAttribute(name);
const themeColor = () =>
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content;

function clearRoot() {
  for (const name of root().getAttributeNames()) root().removeAttribute(name);
  document.querySelector('meta[name="theme-color"]')?.remove();
}

beforeEach(() => {
  localStorage.clear();
  clearRoot();
  resetAppearanceForTest();
  installMatchMedia();
});

afterEach(() => {
  resetAppearanceForTest();
  // @ts-expect-error jsdom has none; leave it as we found it.
  delete window.matchMedia;
});

const store = (value: unknown) => localStorage.setItem("moduo.appearance", JSON.stringify(value));

describe("appearance", () => {
  it("defaults", () => {
    expect(readLocalAppearance()).toEqual(DEFAULT_APPEARANCE);
    expect(DEFAULT_APPEARANCE).toMatchObject({
      surface: "dark",
      tint: "neutral",
      accent: "mono",
      contrast: "system",
      matchSystem: false,
    });
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance("garbage")).toEqual(DEFAULT_APPEARANCE);

    // Nothing stored opens in Dark with Mono, Neutral and standard contrast
    // (contrast follows the system, which asks for none here).
    startAppearance();
    expect(attr("data-surface")).toBe("dark");
    expect(attr("data-theme")).toBe("dark");
    expect(attr("data-tint")).toBe("neutral");
    expect(attr("data-accent")).toBe("mono");
    expect(attr("data-contrast")).toBe("standard");
    // Dark's canvas, oklch 0.15 = #0b0b0b (AC1).
    expect(themeColor()).toBe("#0b0b0b");
  });

  it("migrates legacy values", () => {
    // AC9: old Black (and any old dark shade) opens in Dark, old Light stays Light.
    expect(parseAppearance({ theme: "dark", shade: "black" })).toMatchObject({
      surface: "dark",
      tint: "neutral",
    });
    expect(parseAppearance({ theme: "light", shade: "black" }).surface).toBe("light");
    const tints = (shade: string) => parseAppearance({ theme: "dark", shade }).tint;
    expect(tints("warm")).toBe("sand");
    expect(tints("cool")).toBe("slate");
    expect(tints("slate")).toBe("slate");
    expect(tints("plum")).toBe("plum");
    expect(tints("forest")).toBe("forest");

    // A whole old mirror: accent, radius, font, density and tabs carry over;
    // the retired textSize is dropped.
    const old = parseAppearance({
      theme: "dark",
      shade: "warm",
      accent: "blue",
      density: "dense",
      radius: "round",
      font: "inter",
      textSize: "large",
      tabs: "icons",
    });
    expect(old).toEqual({
      ...DEFAULT_APPEARANCE,
      surface: "dark",
      tint: "sand",
      accent: "blue",
      density: "dense",
      radius: "round",
      font: "inter",
      tabs: "icons",
    });
    expect("textSize" in old).toBe(false);

    // New keys win over the derived legacy ones written beside them.
    expect(
      parseAppearance({ surface: "black", theme: "dark", tint: "rust", shade: "warm" }),
    ).toMatchObject({ surface: "black", tint: "rust" });

    // Unknown or invalid values fall back per field, alone.
    const bad = parseAppearance({
      surface: "dim",
      tint: "neon",
      accent: "chartreuse",
      contrast: "max",
      matchSystem: "yes",
      tintHue: "abc",
      tintAmount: Number.NaN,
      accentHue: null,
      density: "tiny",
      radius: "round",
    });
    expect(bad).toEqual({ ...DEFAULT_APPEARANCE, radius: "round" });
    // A removed surface falls back through the legacy theme when one is there.
    expect(parseAppearance({ surface: "dim", theme: "light" }).surface).toBe("light");
    // Hues wrap and amounts clamp to the cap.
    expect(parseAppearance({ tintHue: 400, accentHue: -30, tintAmount: 5 })).toMatchObject({
      tintHue: 40,
      accentHue: 330,
      tintAmount: TINT_AMOUNT_CAP,
    });

    // An older build's cloud write (only theme/shade/accent/radius/font) keeps
    // the surface family and the preset tint.
    expect(
      sanitizeSynced({ theme: "dark", shade: "cool", accent: "red", radius: "sharp", font: "cal" }),
    ).toEqual({ surface: "dark", tint: "slate", accent: "red", radius: "sharp", font: "cal" });
  });

  it("writes the derived legacy theme and shade back", () => {
    const shade = (a: Partial<Appearance>) => legacyShade({ ...DEFAULT_APPEARANCE, ...a });
    expect(shade({ tint: "neutral" })).toBe("black");
    expect(shade({ tint: "sand" })).toBe("warm");
    expect(shade({ tint: "slate" })).toBe("slate");
    expect(shade({ tint: "plum" })).toBe("plum");
    expect(shade({ tint: "forest" })).toBe("forest");
    expect(shade({ tint: "rust" })).toBe("warm");
    expect(shade({ tint: "teal" })).toBe("forest");
    expect(shade({ tint: "indigo" })).toBe("slate");
    expect(shade({ tint: "custom", tintHue: 330, tintAmount: 0.4 })).toBe("plum");
    expect(shade({ tint: "custom", tintHue: 330, tintAmount: 0 })).toBe("black");

    const synced = pickSynced({ ...DEFAULT_APPEARANCE, surface: "black", tint: "sand" });
    expect(synced).toMatchObject({ theme: "dark", shade: "warm" });
    expect(pickSynced({ ...DEFAULT_APPEARANCE, surface: "light" }).theme).toBe("light");
    // Round trip: what this build writes reads back the same.
    const custom: Appearance = {
      ...DEFAULT_APPEARANCE,
      surface: "black",
      matchSystem: true,
      tint: "custom",
      tintHue: 12,
      tintAmount: 0.42,
      accent: "custom",
      accentHue: 133,
      contrast: "high",
    };
    expect(parseAppearance(pickSynced(custom))).toEqual(custom);
  });

  it("syncs only the follow-me keys", () => {
    const synced = pickSynced({ ...DEFAULT_APPEARANCE, density: "dense", tabs: "icons" });
    expect(Object.keys(synced).sort()).toEqual(
      [
        "surface",
        "matchSystem",
        "tint",
        "tintHue",
        "tintAmount",
        "accent",
        "accentHue",
        "contrast",
        "radius",
        "font",
        // Derived, for older builds.
        "theme",
        "shade",
      ].sort(),
    );
    expect([...SYNCED_KEYS]).not.toContain("density");
    expect([...SYNCED_KEYS]).not.toContain("tabs");
    expect(Object.keys(synced)).not.toContain("zoom");
    // A cloud blob can't set the per-device fields either.
    expect(sanitizeSynced({ density: "dense", tabs: "icons", zoom: 1.5 })).toEqual({});
  });

  it("follows the system", () => {
    // Match system on, Black chosen: Light by day, Black at night (AC3).
    store({ surface: "black", matchSystem: true, contrast: "system" });
    setSystem(DARK, false);
    startAppearance();
    expect(attr("data-surface")).toBe("light");
    expect(attr("data-theme")).toBe("light");
    expect(themeColor()).toBe("#f3f3f3");

    setSystem(DARK, true);
    expect(attr("data-surface")).toBe("black");
    expect(attr("data-theme")).toBe("dark");
    expect(themeColor()).toBe("#000000");

    // Contrast "system" follows prefers-contrast (AC7).
    setSystem(MORE_CONTRAST, true);
    expect(attr("data-contrast")).toBe("high");
    setSystem(MORE_CONTRAST, false);
    expect(attr("data-contrast")).toBe("standard");

    // A system change only re-applies: it writes nothing.
    expect(JSON.parse(localStorage.getItem("moduo.appearance") ?? "{}")).toEqual({
      surface: "black",
      matchSystem: true,
      contrast: "system",
    });

    // Light chosen with Match system on: night shows Dark.
    const a = { ...DEFAULT_APPEARANCE, surface: "light" as const, matchSystem: true };
    expect(effectiveAppearance(a, { prefersDark: true, prefersMoreContrast: false }).surface).toBe(
      "dark",
    );
    // Match system off ignores the system; a fixed contrast ignores prefers-contrast.
    const fixed = {
      ...DEFAULT_APPEARANCE,
      surface: "black" as const,
      contrast: "standard" as const,
    };
    expect(effectiveAppearance(fixed, { prefersDark: false, prefersMoreContrast: true })).toEqual({
      surface: "black",
      theme: "dark",
      contrast: "standard",
    });
  });

  it("hands React one system snapshot until the system changes", () => {
    // No startAppearance (Storybook, component tests): the snapshot must
    // still be one object, or React warns and draws again.
    const { result, rerender } = renderHook(() => useSystemAppearance());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(first).toEqual({ prefersDark: true, prefersMoreContrast: false });
  });

  it("custom hue sets root properties", () => {
    const style = () =>
      Array.from({ length: root().style.length }, (_, i) => root().style.item(i)).sort();
    const custom: Appearance = {
      ...DEFAULT_APPEARANCE,
      tint: "custom",
      tintHue: 200,
      tintAmount: 0.5,
      accent: "custom",
      accentHue: 30,
    };
    applyAppearance(custom, { prefersDark: true, prefersMoreContrast: false });
    expect(attr("data-tint")).toBe("custom");
    expect(attr("data-accent")).toBe("custom");
    // The hue and chroma properties and nothing else inline.
    expect(style()).toEqual([...CUSTOM_ROOT_PROPERTIES].sort());
    expect(root().style.getPropertyValue("--tint-h")).toBe("200");
    expect(root().style.getPropertyValue("--tint-c")).toBe(
      num(tintChroma({ hue: 200, amount: 0.5 })),
    );
    const dark = accentProperties("dark", 30);
    for (const [name, value] of Object.entries(dark)) {
      expect(root().style.getPropertyValue(name)).toBe(value);
    }

    // The accent's lightness and chroma follow the surface type.
    applyAppearance(
      { ...custom, surface: "light" },
      { prefersDark: true, prefersMoreContrast: false },
    );
    const light = accentProperties("light", 30);
    expect(root().style.getPropertyValue("--accent-l")).toBe(light["--accent-l"]);
    expect(light["--accent-l"]).not.toBe(dark["--accent-l"]);

    // Leaving Custom clears them, so the preset blocks apply again.
    applyAppearance({ ...custom, tint: "sand", accent: "blue" });
    expect(style()).toEqual([]);
  });

  it("recomputes a custom accent when Match system flips the surface type", () => {
    store({ surface: "dark", matchSystem: true, accent: "custom", accentHue: 140 });
    startAppearance();
    expect(root().style.getPropertyValue("--accent-l")).toBe(
      accentProperties("dark", 140)["--accent-l"],
    );
    setSystem(DARK, false);
    expect(attr("data-theme")).toBe("light");
    for (const [name, value] of Object.entries(accentProperties("light", 140))) {
      expect(root().style.getPropertyValue(name)).toBe(value);
    }
  });

  it("merges an older build's cloud write over the local state", () => {
    // What applyFromCloud does: the old blob sets surface and tint; the keys
    // it doesn't know (Match system, contrast, hues) and the device keys stay.
    const prev: Appearance = {
      ...DEFAULT_APPEARANCE,
      surface: "black",
      matchSystem: true,
      contrast: "high",
      accentHue: 12,
      density: "dense",
    };
    const merged = parseAppearance({
      ...storedForm(prev),
      ...sanitizeSynced({ theme: "light", shade: "cool", accent: "red" }),
    });
    expect(merged).toEqual({ ...prev, surface: "light", tint: "slate", accent: "red" });
  });

  it("pre-paint stamps the stored surface", () => {
    store({ surface: "light", tint: "plum", accent: "green", contrast: "high" });
    startAppearance();
    expect(attr("data-surface")).toBe("light");
    // Light needs data-theme too: foregrounds and color-scheme are keyed on it.
    expect(attr("data-theme")).toBe("light");
    expect(attr("data-tint")).toBe("plum");
    expect(attr("data-accent")).toBe("green");
    expect(attr("data-contrast")).toBe("high");
    expect(themeColor()).toMatch(/^#[0-9a-f]{6}$/);

    // An old-Black profile (the retired mirror) opens in Dark.
    clearRoot();
    resetAppearanceForTest();
    store({ theme: "dark", shade: "black", accent: "mono", textSize: "small" });
    startAppearance();
    expect(attr("data-surface")).toBe("dark");
    expect(themeColor()).toBe("#0b0b0b");
    // The retired attributes never reach the page (AC11).
    expect(attr("data-text-size")).toBeNull();
    expect(attr("data-shade")).toBeNull();
  });
});
