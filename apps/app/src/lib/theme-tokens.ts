// The tokens:themes generator (specs/themes.md, TH-1): writes the theme
// model (theme-model.ts) into the marked region of styles/tokens.css. Run by
// scripts/design/tokens-themes.ts (bun run tokens:themes); tokens.test.ts fails
// when the region drifts from what this returns.

import {
  ACCENT_PRESET_IDS,
  ACCENT_PRESETS,
  ACCENT_STEP_CHROMA,
  ACCENT_STEPS,
  type AccentPresetId,
  accentProperties,
  num,
  type SurfaceId,
  SURFACES,
  type ThemeMode,
  TINT_PRESET_IDS,
  TINT_PRESETS,
  TINT_ROLE_FACTORS,
  tintChroma,
  type TintPresetId,
} from "./theme-model";

export const GENERATED_START = "/* @generated tokens:themes — start (bun run tokens:themes) */";
export const GENERATED_END = "/* @generated tokens:themes — end */";

function surfaceBlock(id: SurfaceId, selectors: string[], comment: string): string {
  const S = SURFACES[id];
  return [
    `/* ${comment} */`,
    `${selectors.join(",\n")} {`,
    `  --s-bg: ${num(S.bg)};`,
    `  --s-card: ${num(S.card)};`,
    `  --s-pop: ${num(S.pop)};`,
    `  --s-well: ${num(S.well)};`,
    `  --s-fill: ${num(S.fill)};`,
    `  --s-line: ${num(S.line)};`,
    `  --s-line-high: ${num(S.lineHigh)};`,
    `  --s-muted: ${num(S.muted)};`,
    `  --s-muted-high: ${num(S.mutedHigh)};`,
    `  --s-tint: ${num(S.tintScale)};`,
    `  --s-bg-tint: ${num(S.bg === 0 ? 0 : TINT_ROLE_FACTORS.bg)};`,
    `  --s-panel-tint: ${num(S.panelTint)};`,
    `}`,
  ].join("\n");
}

function tintBlock(id: TintPresetId, selectors: string[]): string {
  const t = TINT_PRESETS[id];
  return `${selectors.join(",\n")} {\n  --tint-h: ${num(t.hue)};\n  --tint-c: ${num(tintChroma(t))};\n}`;
}

/** Legacy `data-shade` values (until TH-4 migrates them) → the tint they now render as. */
export const LEGACY_SHADE_TINT: Record<string, TintPresetId> = {
  black: "neutral",
  warm: "sand",
  cool: "slate",
  slate: "slate",
  plum: "plum",
  forest: "forest",
};

const role = (l: string, chroma: string) =>
  `oklch(${l} calc(var(--tint-c) * var(--s-tint) * ${chroma}) var(--tint-h))`;
const withContrast = (base: string, high: string) =>
  `calc(var(${base}) + var(--contrast-high) * (var(${high}) - var(${base})))`;

/** An accent's four root properties as a CSS block. */
function accentBlock(id: AccentPresetId, mode: ThemeMode): string {
  const sel = (a: string) => `[data-accent="${a}"]`;
  const selectorList =
    mode === "dark"
      ? id === "mono"
        ? [":root", sel(id)]
        : [sel(id)]
      : [
          ...(id === "mono" ? ['[data-theme="light"]'] : []),
          `[data-theme="light"]${sel(id)}`,
          `[data-theme="light"] ${sel(id)}`,
        ];
  const props = accentProperties(mode, ACCENT_PRESETS[id]);
  return `${selectorList.join(",\n")} {\n${Object.entries(props)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n")}\n}`;
}

function accentStepBlock(mode: ThemeMode, selectorList: string[]): string {
  const step = ACCENT_STEPS[mode];
  const chroma = ACCENT_STEP_CHROMA[mode];
  return [
    `${selectorList.join(",\n")} {`,
    `  --accent-hover-l: ${num(step.hover)};`,
    `  --accent-hover-c: ${num(chroma.hover)};`,
    `  --accent-active-l: ${num(step.active)};`,
    `  --accent-active-c: ${num(chroma.active)};`,
    `}`,
  ].join("\n");
}

const accentColor = (l: string, c: string) => `oklch(${l} ${c} var(--accent-h))`;

/** Every attribute that opens an appearance scope (the composed tokens and §5b re-resolve on it). */
export const APPEARANCE_SCOPE_ATTRIBUTES = [
  "data-surface",
  "data-tint",
  "data-contrast",
  "data-theme",
  "data-shade",
  "data-accent",
] as const;

export const COMPOSED_SCOPE = `:where(:root, ${APPEARANCE_SCOPE_ATTRIBUTES.map((a) => `[${a}]`).join(", ")})`;

/**
 * Where the High-contrast hairline (tokens.css §5b) is declared: the high page
 * and every scope inside it, which would otherwise re-declare §5b's 10%. A
 * nested data-contrast scope is left out, so a Standard preview inside a High
 * page keeps 10%.
 */
export const HIGH_HAIRLINE_SELECTORS = [
  '[data-contrast="high"]',
  ...APPEARANCE_SCOPE_ATTRIBUTES.filter((a) => a !== "data-contrast").map(
    (a) => `[data-contrast="high"] [${a}]`,
  ),
];

/**
 * The generated region of tokens.css: surface ladders, tint presets, contrast,
 * accent presets and the composed semantic and accent tokens.
 *
 * Order carries the legacy bridge: every block here has the same specificity,
 * so a later one wins. The legacy `data-shade` / `data-theme` forms come first
 * and the new `data-surface` / `data-tint` forms after, so an element with
 * both follows the new one. (No `:not()`: the native token export reads only
 * plain attribute tests.)
 */
export function themeTokensCss(): string {
  const f = TINT_ROLE_FACTORS;
  const legacyShades = (tint: TintPresetId) =>
    Object.entries(LEGACY_SHADE_TINT)
      .filter(([, t]) => t === tint)
      .map(([shade]) => `[data-shade="${shade}"]`);

  const parts = [
    GENERATED_START,
    `/* Generated from apps/app/src/lib/theme-model.ts by scripts/design/tokens-themes.ts
   (bun run tokens:themes). Edit the model and re-run; tokens.test.ts fails when
   this region drifts from the model.

   A surface sets lightness steps (--s-*); a tint sets a hue and a chroma
   (--tint-h, --tint-c); contrast sets --contrast-high (0 or 1). The semantic
   surface tokens at the end compose them, so lightness never depends on the
   tint and every choice keeps its contrast (theme-model.test.ts sweeps it). */`,
    surfaceBlock(
      "dark",
      [":root"],
      "Dark, the default with nothing set: canvas #0b0b0b, panels #161616 (the brand's Reading black).",
    ),
    surfaceBlock(
      "black",
      ["[data-shade]", '[data-theme="dark"]'],
      "Legacy bridge until TH-4 stamps data-surface: a dark page or wrapper that still carries data-shade / data-theme renders as Black.",
    ),
    surfaceBlock(
      "light",
      ['[data-theme="light"]'],
      "Legacy bridge: a light page or wrapper renders as Light.",
    ),
    surfaceBlock("black", ['[data-surface="black"]'], "Black: pure canvas, panels #0e0e0e."),
    surfaceBlock("dark", ['[data-surface="dark"]'], "Dark: canvas #0b0b0b, panels #161616."),
    surfaceBlock(
      "light",
      ['[data-surface="light"]'],
      "Light: canvas #f3f3f3, white panels and menus, borders #e3e3e3; a tint shows at about a third of its dark strength, never on panels and menus.",
    ),
    `/* Tints: a hue and a chroma. Neutral is the default. The legacy data-shade
   values map onto their preset until TH-4 migrates them. data-tint="custom"
   has no block: it reads --tint-h and --tint-c set inline on its element
   (appearance.ts sets them on <html>, TH-4). */`,
    tintBlock("neutral", [":root", ...legacyShades("neutral")]),
    ...TINT_PRESET_IDS.filter((id) => id !== "neutral" && legacyShades(id).length > 0).map((id) =>
      tintBlock(id, legacyShades(id)),
    ),
    ...TINT_PRESET_IDS.map((id) => tintBlock(id, [`[data-tint="${id}"]`])),
    `/* Contrast. High strengthens borders and secondary text here, and hairlines
   in §5b. */
:root,
[data-contrast="standard"] {
  --contrast-high: 0;
}

[data-contrast="high"] {
  --contrast-high: 1;
}`,
    `/* Accents (TH-2): a hue; lightness comes from the surface type and chroma
   is the most the screen shows there (capped at 0.20). Each preset sets four
   root properties (--accent-h, --accent-c, --accent-l, --accent-on, the
   button text's lightness) for dark surfaces and again for Light, whose
   blocks carry two attributes so they win over the dark ones. Mono is
   near-white on dark and near-black on Light, and is the default with nothing
   set. data-accent="custom" has no block: it reads the four properties set
   inline on its element (appearance.ts sets them on <html>, TH-4); the Mono
   wrapper of the pre-workspace screens re-declares all four, so a custom
   accent never reaches them. */`,
    ...ACCENT_PRESET_IDS.map((id) => accentBlock(id, "dark")),
    ...ACCENT_PRESET_IDS.map((id) => accentBlock(id, "light")),
    `/* Hover and pressed steps per surface type: lightness moves towards the
   text colour on hover and away from it when pressed; chroma scales by the
   factor every hue allows there, so a Custom accent's steps stay in gamut. */`,
    accentStepBlock("dark", [":root", '[data-theme="dark"]']),
    accentStepBlock("light", ['[data-theme="light"]']),
    `/* The composed surface tokens, re-declared on every appearance scope (like
   §5b) so a scoped preview (a swatch with its own data-surface or data-tint)
   re-resolves against its own steps. Zero specificity: nothing else in this
   file sets these; the blocks above set only raw steps. */
${COMPOSED_SCOPE} {
  --background: ${role("var(--s-bg)", `var(--s-bg-tint)`)};
  --card: ${role("var(--s-card)", `var(--s-panel-tint) * ${num(f.card)}`)};
  --popover: ${role("var(--s-pop)", `var(--s-panel-tint) * ${num(f.pop)}`)};
  --muted: ${role("var(--s-well)", num(f.well))};
  --input: ${role("var(--s-well)", num(f.well))};
  --accent: ${role("var(--s-fill)", num(f.fill))};
  --secondary: ${role("var(--s-fill)", num(f.fill))};
  --border: ${role(withContrast("--s-line", "--s-line-high"), num(f.line))};
  --muted-foreground: ${role(withContrast("--s-muted", "--s-muted-high"), num(f.muted))};
}`,
    `/* The composed accent tokens, on the same scopes, so a scoped accent (the
   Mono wrapper of the pre-workspace screens, an accent swatch) re-resolves
   against its own root properties. The web app reads --primary-hover and
   --primary-active nowhere (the state layer does hover); the native app does. */
${COMPOSED_SCOPE} {
  --primary: ${accentColor("var(--accent-l)", "var(--accent-c)")};
  --primary-hover: ${accentColor("calc(var(--accent-l) + var(--accent-hover-l))", "calc(var(--accent-c) * var(--accent-hover-c))")};
  --primary-active: ${accentColor("calc(var(--accent-l) + var(--accent-active-l))", "calc(var(--accent-c) * var(--accent-active-c))")};
  --primary-foreground: oklch(var(--accent-on) 0 0);
  --ring: ${accentColor("var(--accent-l)", "var(--accent-c)")};
}`,
    GENERATED_END,
  ];
  return parts.join("\n\n");
}

/** Replace the generated region of a tokens.css source with `region`. */
export function spliceGeneratedRegion(source: string, region: string): string {
  const start = source.indexOf(GENERATED_START);
  const end = source.indexOf(GENERATED_END);
  if (start === -1 || end === -1 || end < start) {
    throw new Error("tokens.css has no tokens:themes region (its start and end markers).");
  }
  return source.slice(0, start) + region + source.slice(end + GENERATED_END.length);
}

/** The generated region currently in a tokens.css source. */
export function readGeneratedRegion(source: string): string | null {
  const start = source.indexOf(GENERATED_START);
  const end = source.indexOf(GENERATED_END);
  if (start === -1 || end === -1 || end < start) return null;
  return source.slice(start, end + GENERATED_END.length);
}
