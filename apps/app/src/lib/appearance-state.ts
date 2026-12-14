// The stored appearance (specs/themes.md, TH-4): its fields, defaults, the
// migration from the retired theme/shade model, the synced subset and the
// effective surface after Match system. Pure: no DOM, no storage. appearance.ts
// applies it to the page and persists it.

import {
  ACCENT_PRESET_IDS,
  type AccentPresetId,
  type ContrastLevel,
  LEGACY_SHADE_TINT,
  type LegacyShade,
  normalizeHue,
  type SurfaceId,
  type ThemeMode,
  type Tint,
  TINT_AMOUNT_CAP,
  TINT_PRESET_IDS,
  TINT_PRESETS,
  type TintPresetId,
} from "./theme-model";

export type Surface = SurfaceId;
export type TintChoice = TintPresetId | "custom";
export type Accent = AccentPresetId | "custom";
export type Contrast = ContrastLevel | "system";
export type Density = "comfortable" | "compact" | "dense";
export type Radius = "sharp" | "soft" | "round";
export type Font = "geist" | "inter" | "pilat" | "cal" | "fraunces" | "serif" | "mono";
export type Tabs = "auto" | "icons";
/** The retired light/dark choice; still written (derived) for older builds. */
export type Theme = ThemeMode;
/** The retired shade row; still written (derived) for older builds. */
export type Shade = LegacyShade;

export interface Appearance {
  /** The chosen surface; with Match system on, the one shown when the system is dark. */
  surface: Surface;
  /** Follow the system: Light by day, `surface` (or Dark, if that is Light) at night. */
  matchSystem: boolean;
  tint: TintChoice;
  /** Custom tint hue, 0–359.x. */
  tintHue: number;
  /** Custom tint amount, 0 to TINT_AMOUNT_CAP. */
  tintAmount: number;
  accent: Accent;
  /** Custom accent hue, 0–359.x. */
  accentHue: number;
  contrast: Contrast;
  density: Density;
  radius: Radius;
  font: Font;
  tabs: Tabs;
}

/**
 * Nothing stored: Dark, Neutral, Mono, contrast Match system, Match system off
 * (spec §Edge cases). The Custom hue and amount start values are the agent's
 * choice (TH-4): Slate's hue at half the cap, and Blue's hue.
 */
export const DEFAULT_APPEARANCE: Appearance = {
  surface: "dark",
  matchSystem: false,
  tint: "neutral",
  tintHue: 255,
  tintAmount: 0.3,
  // Monochrome by default — a hue is an opt-in choice (Settings → Appearance → Accent).
  accent: "mono",
  accentHue: 245,
  contrast: "system",
  density: "comfortable",
  radius: "soft",
  font: "geist",
  tabs: "auto",
};

type EnumKey = {
  [K in keyof Appearance]: Appearance[K] extends string ? K : never;
}[keyof Appearance];

/** Every valid value per choice field. The parser validates against it, and the
 * Storybook appearance toolbar (apps/storybook/.storybook/preview.tsx) builds
 * its menus from it, so a new option shows up there without a second list. */
export const APPEARANCE_OPTIONS: { [K in EnumKey]: ReadonlyArray<Appearance[K]> } = {
  surface: ["black", "dark", "light"],
  tint: [...TINT_PRESET_IDS, "custom"],
  accent: [...ACCENT_PRESET_IDS, "custom"],
  contrast: ["standard", "high", "system"],
  density: ["comfortable", "compact", "dense"],
  radius: ["sharp", "soft", "round"],
  font: ["geist", "inter", "pilat", "cal", "fraunces", "serif", "mono"],
  tabs: ["auto", "icons"],
};

/**
 * Fields that follow the user across devices (AC8). Density and tabs stay on
 * the device, as does zoom (its own key, TH-6). The pushed payload also carries
 * the derived legacy `theme` and `shade` (`pickSynced`).
 */
export const SYNCED_KEYS = [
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
] as const satisfies ReadonlyArray<keyof Appearance>;

// ─── Legacy (theme + shade) ─────────────────────────────────────────────────

const LEGACY_THEMES: ReadonlyArray<Theme> = ["dark", "light"];

/** The legacy shades a tinted choice writes back as, by the hue each now renders. */
const LEGACY_SHADE_HUES: ReadonlyArray<readonly [Shade, number]> = [
  ["forest", TINT_PRESETS.forest.hue],
  ["warm", TINT_PRESETS.sand.hue],
  ["slate", TINT_PRESETS.slate.hue],
  ["plum", TINT_PRESETS.plum.hue],
];

/** Below this amount a tint writes back as the untinted Black shade. */
const LEGACY_UNTINTED_BELOW = 0.05;

const hueDistance = (a: number, b: number) => {
  const d = Math.abs(normalizeHue(a) - normalizeHue(b));
  return Math.min(d, 360 - d);
};

/** The tint (hue and amount) a stored choice resolves to. */
export function tintOf(a: Pick<Appearance, "tint" | "tintHue" | "tintAmount">): Tint {
  return a.tint === "custom" ? { hue: a.tintHue, amount: a.tintAmount } : TINT_PRESETS[a.tint];
}

/** The retired `theme` an older build reads: Light stays light, Black and Dark are dark. */
export function legacyTheme(a: Pick<Appearance, "surface">): Theme {
  return a.surface === "light" ? "light" : "dark";
}

/**
 * The retired `shade` an older build reads: the legacy shade whose tint is
 * nearest by hue (Rust → Warm, Teal → Forest, Indigo → Slate…), Black when
 * untinted. A Custom tint falls back to its nearest preset this way.
 */
export function legacyShade(a: Pick<Appearance, "tint" | "tintHue" | "tintAmount">): Shade {
  const tint = tintOf(a);
  if (tint.amount < LEGACY_UNTINTED_BELOW) return "black";
  let best: Shade = "black";
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [shade, hue] of LEGACY_SHADE_HUES) {
    const d = hueDistance(tint.hue, hue);
    if (d < bestDistance) {
      best = shade;
      bestDistance = d;
    }
  }
  return best;
}

// ─── Reading stored values ──────────────────────────────────────────────────

const oneOf = <T extends string>(value: unknown, options: ReadonlyArray<T>): T | undefined =>
  typeof value === "string" && (options as ReadonlyArray<string>).includes(value)
    ? (value as T)
    : undefined;

const finite = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const hue = (value: unknown) => {
  const n = finite(value);
  return n === undefined ? undefined : normalizeHue(n);
};

const amount = (value: unknown) => {
  const n = finite(value);
  return n === undefined ? undefined : Math.min(Math.max(n, 0), TINT_AMOUNT_CAP);
};

/**
 * The valid synced fields in a stored blob (local mirror or cloud jsonb).
 * Missing or invalid fields are left out. A blob without a valid `surface` or
 * `tint` — one an older build wrote — is migrated from its `theme` and `shade`
 * (AC9): old Black and old dark open in Dark, old Light stays Light; Warm →
 * Sand, Cool and Slate → Slate, Plum and Forest stay.
 */
export function sanitizeSynced(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Partial<Appearance> = {};
  const set = <K extends keyof Appearance>(key: K, value: Appearance[K] | undefined) => {
    if (value !== undefined) out[key] = value;
  };

  const surface = oneOf(raw.surface, APPEARANCE_OPTIONS.surface);
  const theme = oneOf(raw.theme, LEGACY_THEMES);
  set("surface", surface ?? (theme === undefined ? undefined : theme));

  const tint = oneOf(raw.tint, APPEARANCE_OPTIONS.tint);
  const shade = oneOf(raw.shade, Object.keys(LEGACY_SHADE_TINT) as Shade[]);
  set("tint", tint ?? (shade === undefined ? undefined : LEGACY_SHADE_TINT[shade]));

  set("matchSystem", typeof raw.matchSystem === "boolean" ? raw.matchSystem : undefined);
  set("tintHue", hue(raw.tintHue));
  set("tintAmount", amount(raw.tintAmount));
  set("accent", oneOf(raw.accent, APPEARANCE_OPTIONS.accent));
  set("accentHue", hue(raw.accentHue));
  set("contrast", oneOf(raw.contrast, APPEARANCE_OPTIONS.contrast));
  set("radius", oneOf(raw.radius, APPEARANCE_OPTIONS.radius));
  // Honour the retired two-font model if an older client stored it.
  set(
    "font",
    oneOf(raw.font, APPEARANCE_OPTIONS.font) ??
      oneOf(raw.fontBody, APPEARANCE_OPTIONS.font) ??
      oneOf(raw.fontDisplay, APPEARANCE_OPTIONS.font),
  );
  return out;
}

/** A full, valid Appearance from anything: each unknown or invalid field falls
 * back to its default alone; legacy theme/shade blobs migrate. Used for the
 * localStorage mirror and Storybook's toolbar. */
export function parseAppearance(raw: unknown): Appearance {
  const candidate = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    ...DEFAULT_APPEARANCE,
    ...(sanitizeSynced(candidate) as Partial<Appearance>),
    density: oneOf(candidate.density, APPEARANCE_OPTIONS.density) ?? DEFAULT_APPEARANCE.density,
    tabs: oneOf(candidate.tabs, APPEARANCE_OPTIONS.tabs) ?? DEFAULT_APPEARANCE.tabs,
  };
}

/** The appearance as stored: every field plus the derived legacy `theme` and `shade`. */
export function storedForm(a: Appearance): Record<string, unknown> {
  return { ...a, theme: legacyTheme(a), shade: legacyShade(a) };
}

/**
 * The syncable subset pushed to the cloud: the follow-me keys plus the derived
 * legacy `theme` and `shade`, so an older build still reads something sensible.
 */
export function pickSynced(a: Appearance): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of SYNCED_KEYS) out[key] = a[key];
  out.theme = legacyTheme(a);
  out.shade = legacyShade(a);
  return out;
}

// ─── Effective appearance ───────────────────────────────────────────────────

/** What the system asks for right now. */
export interface SystemAppearance {
  prefersDark: boolean;
  prefersMoreContrast: boolean;
}

/** What the page shows: the surface after Match system, the contrast after "system". */
export interface EffectiveAppearance {
  surface: Surface;
  theme: Theme;
  contrast: ContrastLevel;
}

export function effectiveAppearance(a: Appearance, system: SystemAppearance): EffectiveAppearance {
  const surface: Surface = !a.matchSystem
    ? a.surface
    : !system.prefersDark
      ? "light"
      : a.surface === "light"
        ? "dark"
        : a.surface;
  const contrast: ContrastLevel =
    a.contrast === "system" ? (system.prefersMoreContrast ? "high" : "standard") : a.contrast;
  return { surface, theme: surface === "light" ? "light" : "dark", contrast };
}
