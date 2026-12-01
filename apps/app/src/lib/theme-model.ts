// The theme model (specs/themes.md, TH-1): one set of pure functions behind
// every surface, tint and accent. Lightness is fixed by the surface; a tint is
// a hue plus an amount, an accent a hue. So any choice keeps its contrast, and
// the readability sweep in theme-model.test.ts proves it for every combination.
//
// Used by the token generator (scripts/design/tokens-themes.ts → the generated
// region of styles/tokens.css), by the tests, and later by appearance.ts for
// Custom values (TH-4). The maths is ported from the ratified prototype
// (.design/themes/prototypes/round-2.html: surface(), accent()) and
// .design/themes/research/ladder-check.ts.
//
// Colour science: OKLCH ↔ linear sRGB (Björn Ottosson's matrices), WCAG 2
// relative luminance for contrast, OKLab Euclidean distance for ΔE, and
// alpha compositing in gamma-encoded sRGB, as browsers paint translucent fills.

export type Rgb = readonly [number, number, number];
export type ThemeMode = "dark" | "light";
export type SurfaceId = "black" | "dark" | "light";
export type ContrastLevel = "standard" | "high";

export interface Oklch {
  l: number;
  c: number;
  h: number;
}

// ─── Colour maths ───────────────────────────────────────────────────────────

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Linear sRGB channels of an OKLCH colour (may fall outside 0–1 when out of gamut). */
function oklchToLinear({ l, c, h }: Oklch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l3 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m3 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s3 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ];
}

/** Gamma-encoded sRGB (0–1, clipped) of an OKLCH colour. */
export function oklchToRgb(color: Oklch): Rgb {
  const [r, g, b] = oklchToLinear(color).map((v) => clamp01(toGamma(v)));
  return [r, g, b];
}

export function rgbToHex(rgb: Rgb): string {
  return `#${rgb
    .map((c) =>
      Math.round(clamp01(c) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export function hexToRgb(hex: string): Rgb {
  const s = hex.replace("#", "");
  return [0, 2, 4].map((i) => Number.parseInt(s.slice(i, i + 2), 16) / 255) as unknown as Rgb;
}

export const oklchToHex = (color: Oklch) => rgbToHex(oklchToRgb(color));

/** True when the colour is inside the sRGB gamut (a hair of tolerance for float error). */
export function inGamut(color: Oklch): boolean {
  return oklchToLinear(color).every((v) => v >= -0.0005 && v <= 1.0005);
}

/** The most chroma sRGB can show at this lightness and hue (bisection, as the prototype). */
export function maxChroma(l: number, h: number): number {
  let lo = 0;
  let hi = 0.4;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut({ l, c: mid, h })) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** OKLab coordinates of an sRGB colour. */
export function rgbToOklab(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363288012 * g + 0.0514969 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function deltaE(a: Rgb, b: Rgb): number {
  const x = rgbToOklab(a);
  const y = rgbToOklab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG 2 contrast ratio. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `fg` at `alpha` painted over an opaque `bg` (sRGB compositing, as browsers do). */
export function over(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return fg.map((c, i) => c * alpha + bg[i] * (1 - alpha)) as unknown as Rgb;
}

// ─── Surfaces ───────────────────────────────────────────────────────────────

/** A surface ladder: the OKLCH lightness of each role. Tints never change these. */
export interface SurfaceLadder {
  mode: ThemeMode;
  /** Canvas (`--background`). */
  bg: number;
  /** Panels, raised rows (`--card`). */
  card: number;
  /** Menus, dropdowns (`--popover`). */
  pop: number;
  /** Input wells (`--muted`, `--input`). */
  well: number;
  /** Hover and secondary fills (`--accent`, `--secondary`); doesn't move with contrast. */
  fill: number;
  /** Borders (`--border`), standard and High contrast. */
  line: number;
  lineHigh: number;
  /** Primary text. */
  fg: number;
  /** Secondary text (`--muted-foreground`), standard and High contrast. */
  muted: number;
  mutedHigh: number;
  /** How strongly a tint shows on this surface (1 on dark; Light is weaker). */
  tintScale: number;
  /** Placeholder values until its block ships (Light until TH-3). */
  stub?: true;
}

/**
 * The ratified ladders (REPLAN calls 1a, 1, 10a; spec §Surfaces).
 * Black = the prototype's "black-1" (pure canvas, #0e0e0e panels);
 * Dark = "dark" (#0b0b0b canvas, #161616 panels, the brand's Reading black).
 * High contrast: borders +0.075, secondary text 0.80 on dark.
 * Light is a STUB holding today's light values (neutral-50 canvas, white
 * panels, neutral-200 borders, neutral-600 secondary text) until TH-3 derives
 * its ladder; it takes no tint yet, as today.
 */
export const SURFACES: Record<SurfaceId, SurfaceLadder> = {
  black: {
    mode: "dark",
    bg: 0,
    card: 0.165,
    pop: 0.205,
    well: 0.205,
    fill: 0.25,
    line: 0.25,
    lineHigh: 0.325,
    fg: 0.985,
    muted: 0.72,
    mutedHigh: 0.8,
    tintScale: 1,
  },
  dark: {
    mode: "dark",
    bg: 0.15,
    card: 0.2,
    pop: 0.24,
    well: 0.24,
    fill: 0.285,
    line: 0.285,
    lineHigh: 0.36,
    fg: 0.985,
    muted: 0.73,
    mutedHigh: 0.8,
    tintScale: 1,
  },
  light: {
    mode: "light",
    bg: 0.985,
    card: 1,
    pop: 1,
    well: 0.965,
    fill: 0.965,
    line: 0.92,
    lineHigh: 0.83,
    fg: 0.1,
    muted: 0.45,
    mutedHigh: 0.4,
    tintScale: 0,
    stub: true,
  },
};

export const DARK_SURFACES = ["black", "dark"] as const satisfies readonly SurfaceId[];

// ─── Tints ──────────────────────────────────────────────────────────────────

/** Chroma per unit of tint amount on a dark surface (the prototype's TINT_CMAX.dark). */
export const TINT_CHROMA_PER_AMOUNT = 0.034;

/**
 * The highest tint amount (0–1 scale; the Custom slider runs 0 to this).
 * The prototype capped at 0.7. Swept at 1° steps of tint and accent hue on
 * Black and Dark (2026-11-29), a same-hue accent's "selected" row falls under
 * the ΔE threshold in 0.93% of combinations at 0.7 and 0.10% at 0.65 (teal on
 * teal, on Black); 0.6 passes every one (worst ΔE 0.0249). Sand and Plum sit
 * at the cap. The AC6 sweep in theme-model.test.ts runs at this cap.
 */
export const TINT_AMOUNT_CAP = 0.6;

/** How much tint chroma each role takes, relative to the panel. */
export const TINT_ROLE_FACTORS = {
  bg: 0.77,
  card: 1,
  pop: 1,
  well: 1.05,
  fill: 1.2,
  line: 1.2,
  muted: 1.3,
} as const;

export type TintRole = keyof typeof TINT_ROLE_FACTORS;

export interface Tint {
  /** Hue in degrees, 0–359. */
  hue: number;
  /** 0 (none) to TINT_AMOUNT_CAP. */
  amount: number;
}

export type TintPresetId =
  "neutral" | "sand" | "rust" | "olive" | "forest" | "teal" | "slate" | "indigo" | "plum";

/** The tint row (REPLAN 13 follow-up): Neutral then eight hues about every 40°. */
export const TINT_PRESETS: Record<TintPresetId, Tint> = {
  neutral: { hue: 0, amount: 0 },
  sand: { hue: 70, amount: 0.6 },
  rust: { hue: 35, amount: 0.55 },
  olive: { hue: 115, amount: 0.55 },
  forest: { hue: 160, amount: 0.55 },
  teal: { hue: 195, amount: 0.55 },
  slate: { hue: 255, amount: 0.5 },
  indigo: { hue: 280, amount: 0.55 },
  plum: { hue: 320, amount: 0.6 },
};

export const TINT_PRESET_IDS = Object.keys(TINT_PRESETS) as TintPresetId[];

/** Normalise a hue to 0–359.x. */
export const normalizeHue = (h: number) => ((h % 360) + 360) % 360;

/** The tint's chroma on a dark surface's panel: the `--tint-c` token. */
export function tintChroma(tint: Tint): number {
  const amount = Math.min(Math.max(tint.amount, 0), TINT_AMOUNT_CAP);
  return TINT_CHROMA_PER_AMOUNT * amount;
}

// ─── Resolving a surface ────────────────────────────────────────────────────

export interface ResolvedSurface {
  mode: ThemeMode;
  background: Oklch;
  card: Oklch;
  popover: Oklch;
  well: Oklch;
  fill: Oklch;
  border: Oklch;
  foreground: Oklch;
  mutedForeground: Oklch;
}

/** The chroma a role gets: tint × surface scale × role factor (none on a black canvas). */
export function roleChroma(surface: SurfaceId, tint: Tint, role: TintRole): number {
  const ladder = SURFACES[surface];
  if (role === "bg" && ladder.bg === 0) return 0;
  return tintChroma(tint) * ladder.tintScale * TINT_ROLE_FACTORS[role];
}

/**
 * Every surface colour for a surface × tint × contrast.
 * Chroma is clipped to the sRGB gamut at the role's lightness, as the
 * prototype did; for every dark surface the clip never binds up to the cap
 * (asserted in the tests), so the composed CSS tokens are exact.
 */
export function resolveSurface(
  surface: SurfaceId,
  tint: Tint,
  contrast: ContrastLevel = "standard",
): ResolvedSurface {
  const S = SURFACES[surface];
  const h = normalizeHue(tint.hue);
  const high = contrast === "high";
  const role = (l: number, r: TintRole): Oklch => ({
    l,
    c: Math.min(roleChroma(surface, tint, r), maxChroma(l, h)),
    h,
  });
  return {
    mode: S.mode,
    background: role(S.bg, "bg"),
    card: role(S.card, "card"),
    popover: role(S.pop, "pop"),
    well: role(S.well, "well"),
    fill: role(S.fill, "fill"),
    border: role(high ? S.lineHigh : S.line, "line"),
    foreground: { l: S.fg, c: 0, h: 0 },
    mutedForeground: role(high ? S.mutedHigh : S.muted, "muted"),
  };
}

// ─── Accents ────────────────────────────────────────────────────────────────

export type AccentPresetId =
  "mono" | "blue" | "violet" | "pink" | "red" | "amber" | "green" | "teal";

/** Accent hues (REPLAN 9a); Mono has none. Custom takes any hue on the same model. */
export const ACCENT_PRESETS: Record<AccentPresetId, number | null> = {
  mono: null,
  blue: 245,
  violet: 295,
  pink: 350,
  red: 25,
  amber: 75,
  green: 150,
  teal: 200,
};

/** The accent row in order (spec §Accents); Custom follows it. */
export const ACCENT_PRESET_IDS = Object.keys(ACCENT_PRESETS) as AccentPresetId[];

export interface ResolvedAccent {
  /** The button fill, the focus ring and the selection tint (`--primary`, `--ring`). */
  fill: Oklch;
  /** Button text on the fill (`--primary-foreground`). */
  on: Oklch;
  /** `--primary-hover`: a step towards the text colour. */
  hover: Oklch;
  /** `--primary-active`: a step away from it. */
  active: Oklch;
}

const ON_DARK: Oklch = { l: 0.1, c: 0, h: 0 };
const ON_LIGHT: Oklch = { l: 0.985, c: 0, h: 0 };

/** The accent chroma cap (REPLAN, "capped at 0.20"). */
export const ACCENT_CHROMA_CAP = 0.2;

/** The accent lightness for a hue: 0.70 on dark, lifted towards 0.80 around yellow; 0.53 on Light. */
export function accentLightness(mode: ThemeMode, hue: number): number {
  if (mode === "light") return 0.53;
  const dh = ((((hue - 90 + 540) % 360) + 360) % 360) - 180;
  const x = dh / 35;
  return 0.7 + 0.1 * Math.exp(-x * x);
}

/**
 * The accent's chroma: as vivid as sRGB shows at its lightness, capped at 0.20,
 * floored to the 4 decimals tokens.css carries so the token stays in gamut.
 */
function accentChroma(l: number, h: number): number {
  return Math.floor(Math.min(ACCENT_CHROMA_CAP, maxChroma(l, h)) * 1e4) / 1e4;
}

/**
 * Hover and pressed steps, per surface type. Hover moves towards the text
 * colour and pressed away from it, as the hand-made tokens did on dark
 * (+0.05 / −0.06); on Light the direction flips. Chroma is scaled by one
 * factor per step and surface type — the most every hue allows at the moved
 * lightness — so a Custom accent's hover, composed in CSS from its root
 * properties, stays in gamut without a search (agent's choice, TH-2: only the
 * native app reads these two; the web app uses the state layer).
 */
export const ACCENT_STEPS = {
  dark: { hover: 0.05, active: -0.06 },
  light: { hover: -0.05, active: 0.06 },
} as const satisfies Record<ThemeMode, { hover: number; active: number }>;

/**
 * The chroma factor a step allows: the lowest, over every hue (0.25° apart),
 * of the gamut's room at the moved lightness over the accent's chroma, floored
 * to 3 decimals. theme-model.test.ts recomputes ACCENT_STEP_CHROMA with this,
 * so the constants below can't drift; they are written out so importing the
 * model (TH-4's pre-paint) doesn't pay for the search.
 */
export function stepChromaFactor(mode: ThemeMode, dl: number): number {
  let k = 1;
  for (let h = 0; h < 360; h += 0.25) {
    const l = accentLightness(mode, h);
    const c = accentChroma(l, h);
    if (c > 0) k = Math.min(k, maxChroma(l + dl, h) / c);
  }
  return Math.floor(k * 1000) / 1000;
}

/** The chroma factor of each step: `stepChromaFactor(mode, ACCENT_STEPS[mode][step])`. */
export const ACCENT_STEP_CHROMA: Record<ThemeMode, { hover: number; active: number }> = {
  dark: { hover: 0.775, active: 0.914 },
  light: { hover: 0.906, active: 1 },
};

/** An accent's fill, button text, hover and pressed colours for a surface type. */
export function resolveAccent(mode: ThemeMode, hue: number | null): ResolvedAccent {
  const fill: Oklch =
    hue === null
      ? { l: mode === "dark" ? 0.95 : 0.18, c: 0, h: 0 }
      : (() => {
          const h = normalizeHue(hue);
          const l = accentLightness(mode, h);
          return { l, c: accentChroma(l, h), h };
        })();
  const fillRgb = oklchToRgb(fill);
  const darkText = contrastRatio(oklchToRgb(ON_DARK), fillRgb);
  const whiteText = contrastRatio(oklchToRgb(ON_LIGHT), fillRgb);
  const step = (kind: "hover" | "active"): Oklch => ({
    l: fill.l + ACCENT_STEPS[mode][kind],
    c: fill.c * ACCENT_STEP_CHROMA[mode][kind],
    h: fill.h,
  });
  return {
    fill,
    on: darkText >= whiteText ? ON_DARK : ON_LIGHT,
    hover: step("hover"),
    active: step("active"),
  };
}

/** The root properties a Custom accent sets (spec §Assumptions); presets set the same four. */
export const ACCENT_ROOT_PROPERTIES = [
  "--accent-h",
  "--accent-c",
  "--accent-l",
  "--accent-on",
] as const;

export type AccentRootProperty = (typeof ACCENT_ROOT_PROPERTIES)[number];

/**
 * The four root properties for an accent hue on a surface type, as tokens.css
 * reads them: `--primary`, `--ring`, the hover and pressed steps and the button
 * text are composed from these. TH-4's `applyAppearance` sets them on `<html>`
 * for `data-accent="custom"` (CSS can't search the sRGB gamut), and must set
 * them again when the surface type flips (dark ↔ Light), since lightness and
 * chroma depend on it, and must REMOVE them when leaving Custom: inline
 * properties on <html> outrank every preset block. A preview that shows
 * another surface type than its page (TH-5 swatches) sets these four inline
 * too: the Light preset blocks' descendant forms also reach a dark scope
 * nested in a Light page. The preset blocks in tokens.css carry exactly these
 * values for their hues.
 */
export function accentProperties(
  mode: ThemeMode,
  hue: number | null,
): Record<AccentRootProperty, string> {
  const { fill, on } = resolveAccent(mode, hue);
  return {
    "--accent-h": num(fill.h),
    "--accent-c": num(fill.c),
    "--accent-l": num(fill.l),
    "--accent-on": num(on.l),
  };
}

// ─── Readability (AC6) ──────────────────────────────────────────────────────

/** The §5b state layer: hover 5%, pressed 9%, selected 13% (18% on Light, TH-3). */
export const STATE_ALPHA = { hover: 0.05, pressed: 0.09, selectedDark: 0.13, selectedLight: 0.18 };
/** The tertiary text level: secondary text at 86% (`--subtle-foreground`). */
export const TERTIARY_ALPHA = 0.86;

export const AC6 = {
  text: 4.5,
  button: 4.5,
  ring: 3,
  selectedDeltaE: 0.024,
} as const;

export interface Readability {
  /** Lowest secondary-text contrast over canvas, panels, menus and wells. */
  secondary: number;
  /** Lowest tertiary-text contrast over the same four. */
  tertiary: number;
  /** Button text on the accent fill. */
  button: number;
  /**
   * The focus ring (the accent at full strength, as every component draws it
   * since TH-2: Maciej's call, 2026-11-29; components/focus-ring.test.ts
   * keeps a faded ring out) against the panel.
   */
  ring: number;
  /** Smallest OKLab distance between "selected" and "hover" or "pressed". */
  selectedApart: number;
}

export function readability(surface: ResolvedSurface, accent: ResolvedAccent): Readability {
  const fg = oklchToRgb(surface.foreground);
  const muted = oklchToRgb(surface.mutedForeground);
  const fill = oklchToRgb(accent.fill);
  const selected = surface.mode === "light" ? STATE_ALPHA.selectedLight : STATE_ALPHA.selectedDark;
  const grounds = [surface.background, surface.card, surface.popover, surface.well].map(oklchToRgb);
  let secondary = Infinity;
  let tertiary = Infinity;
  let selectedApart = Infinity;
  for (const ground of grounds) {
    secondary = Math.min(secondary, contrastRatio(muted, ground));
    tertiary = Math.min(tertiary, contrastRatio(over(muted, TERTIARY_ALPHA, ground), ground));
    const sel = over(fill, selected, ground);
    selectedApart = Math.min(
      selectedApart,
      deltaE(sel, over(fg, STATE_ALPHA.hover, ground)),
      deltaE(sel, over(fg, STATE_ALPHA.pressed, ground)),
    );
  }
  return {
    secondary,
    tertiary,
    button: contrastRatio(oklchToRgb(accent.on), fill),
    ring: contrastRatio(fill, oklchToRgb(surface.card)),
    selectedApart,
  };
}

/** The AC6 thresholds a readability result misses (empty when it passes). */
export function readabilityFailures(r: Readability): string[] {
  const out: string[] = [];
  if (r.secondary < AC6.text) out.push(`secondary ${r.secondary.toFixed(2)}`);
  if (r.tertiary < AC6.text) out.push(`tertiary ${r.tertiary.toFixed(2)}`);
  if (r.button < AC6.button) out.push(`button ${r.button.toFixed(2)}`);
  if (r.ring < AC6.ring) out.push(`ring ${r.ring.toFixed(2)}`);
  if (r.selectedApart < AC6.selectedDeltaE) out.push(`selected ΔE ${r.selectedApart.toFixed(4)}`);
  return out;
}

export interface SweepOptions {
  surfaces: readonly SurfaceId[];
  tintHues: readonly number[];
  tintAmounts: readonly number[];
  accentHues: readonly (number | null)[];
  contrasts: readonly ContrastLevel[];
}

export interface SweepResult {
  cases: number;
  failures: string[];
  worst: Readability;
}

/** Every surface × contrast × tint hue × amount the options name, resolved. */
function sweepSurfaces(o: SweepOptions) {
  return o.surfaces.flatMap((surfaceId) =>
    o.contrasts.flatMap((contrast) =>
      o.tintHues.flatMap((hue) =>
        o.tintAmounts.map((amount) => ({
          label: `${surfaceId}/${contrast} tint ${hue}°×${amount}`,
          surface: resolveSurface(surfaceId, { hue, amount }, contrast),
        })),
      ),
    ),
  );
}

/** Every combination of the options, with each failure named. */
export function sweep(o: SweepOptions): SweepResult {
  const failures: string[] = [];
  const worst: Readability = {
    secondary: Infinity,
    tertiary: Infinity,
    button: Infinity,
    ring: Infinity,
    selectedApart: Infinity,
  };
  const keys = Object.keys(worst) as (keyof Readability)[];
  const accents = {
    dark: o.accentHues.map((h) => [h, resolveAccent("dark", h)] as const),
    light: o.accentHues.map((h) => [h, resolveAccent("light", h)] as const),
  };
  let cases = 0;
  for (const { label, surface } of sweepSurfaces(o)) {
    for (const [accentHue, accent] of accents[surface.mode]) {
      cases++;
      const r = readability(surface, accent);
      for (const k of keys) worst[k] = Math.min(worst[k], r[k]);
      const missed = readabilityFailures(r);
      if (missed.length > 0) {
        failures.push(`${label} accent ${accentHue ?? "mono"}: ${missed.join(", ")}`);
      }
    }
  }
  return { cases, failures, worst };
}

// ─── Token generation (bun run tokens:themes) ───────────────────────────────

export const GENERATED_START = "/* @generated tokens:themes — start (bun run tokens:themes) */";
export const GENERATED_END = "/* @generated tokens:themes — end */";

const num = (x: number) => {
  const s = x.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  return s === "-0" ? "0" : s;
};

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
      "Light: a stub holding today's light values until TH-3; it takes no tint yet.",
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
  --card: ${role("var(--s-card)", num(f.card))};
  --popover: ${role("var(--s-pop)", num(f.pop))};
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
