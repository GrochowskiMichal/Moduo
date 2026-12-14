// Scoped previews for the appearance swatches (specs/themes.md §Edge cases:
// a swatch renders its own value without changing the app). Each swatch is an
// appearance scope of its own: data attributes re-resolve the composed tokens
// (tokens.css §4b), and the root properties a value needs are set inline on
// the swatch, never on <html>.

import type { CSSProperties } from "react";

import {
  type Appearance,
  customRootProperties,
  type EffectiveAppearance,
  type Surface,
  tintOf,
} from "../../../lib/appearance";
import {
  ACCENT_PRESETS,
  accentProperties,
  num,
  type ThemeMode,
  tintChroma,
} from "../../../lib/theme-model";

/** Inline custom properties as a React style object. */
export function propertiesStyle(properties: Record<string, string>): CSSProperties {
  return properties as CSSProperties;
}

export const themeOfSurface = (surface: Surface): ThemeMode =>
  surface === "light" ? "light" : "dark";

/**
 * A whole-appearance preview on another surface (the Surface swatches). Both
 * `data-surface` and `data-theme` are set: foregrounds, status colours and
 * colour-scheme are keyed on `data-theme`, and a dark preview inside a Light
 * page would otherwise take Light's descendant forms (TH-1, TH-2, TH-3 traps).
 * The four accent properties are set inline for every accent, preset or
 * Custom, for the same reason: `[data-theme="light"] [data-accent=x]` reaches
 * a nested dark scope and would paint Light's accent on it.
 */
export function surfacePreview(
  appearance: Appearance,
  effective: EffectiveAppearance,
  surface: Surface,
): { attributes: Record<string, string>; style: CSSProperties } {
  const theme = themeOfSurface(surface);
  const hue =
    appearance.accent === "custom" ? appearance.accentHue : ACCENT_PRESETS[appearance.accent];
  const properties: Record<string, string> = { ...accentProperties(theme, hue) };
  if (appearance.tint === "custom") {
    properties["--tint-h"] = num(appearance.tintHue);
    properties["--tint-c"] = num(tintChroma(tintOf(appearance)));
  }
  return {
    attributes: {
      "data-surface": surface,
      "data-theme": theme,
      "data-tint": appearance.tint,
      "data-accent": appearance.accent,
      "data-contrast": effective.contrast,
    },
    style: propertiesStyle(properties),
  };
}

/**
 * The inline properties a Custom tint or accent swatch needs on the surface
 * shown now (presets need none: their `data-tint` / `data-accent` block does it).
 */
export function customSwatchStyle(
  appearance: Appearance,
  effective: EffectiveAppearance,
  axis: "tint" | "accent",
): CSSProperties {
  const custom = customRootProperties(
    { ...appearance, tint: "custom", accent: "custom" },
    effective,
  );
  const keys =
    axis === "tint"
      ? ["--tint-h", "--tint-c"]
      : ["--accent-h", "--accent-c", "--accent-l", "--accent-on"];
  return propertiesStyle(Object.fromEntries(keys.map((key) => [key, custom[key] as string])));
}
