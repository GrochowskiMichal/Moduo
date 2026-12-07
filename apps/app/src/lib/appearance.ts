// Appearance settings (specs/themes.md, TH-4): surface, Match system, tint,
// accent, contrast, density, radius, font and tabs. Two-layer persistence: a
// localStorage mirror (read synchronously by main.tsx for a flash-free first
// paint, and the offline cache) plus Supabase `user_preferences` for
// cross-device sync. Surface, Match system, tint, accent, contrast, radius and
// font follow the user; density and tabs stay on the device (zoom too, in its
// own key, TH-6). The reconcile/LWW engine lives in prefs-sync.ts; the stored
// values and their migration from the retired theme/shade model live in
// appearance-state.ts.
//
// What is stored is not always what is shown: with Match system on, the
// system's light/dark picks Light or the chosen dark surface, and contrast
// "system" follows prefers-contrast. `effectiveAppearance` resolves that, and
// the system watcher below re-applies it live without writing anything.

import { useCallback, useSyncExternalStore } from "react";

import {
  type Appearance,
  DEFAULT_APPEARANCE,
  type EffectiveAppearance,
  effectiveAppearance,
  parseAppearance,
  pickSynced,
  sanitizeSynced,
  storedForm,
  SYNCED_KEYS,
  type SystemAppearance,
  tintOf,
} from "./appearance-state";
import { ensureFontLoaded } from "./picker-fonts";
import { useDomainSync } from "./prefs-sync";
import {
  ACCENT_ROOT_PROPERTIES,
  accentProperties,
  num,
  oklchToHex,
  resolveSurface,
  tintChroma,
} from "./theme-model";

export * from "./appearance-state";

const LOCAL_STORAGE_KEY = "moduo.appearance";

const SYNCED_KEY_SET: ReadonlySet<string> = new Set(SYNCED_KEYS);

/** Every root property a Custom tint or accent may set inline on `<html>`. */
export const CUSTOM_ROOT_PROPERTIES = ["--tint-h", "--tint-c", ...ACCENT_ROOT_PROPERTIES] as const;

/** Attributes the retired model stamped on `<html>`; cleared so the CSS legacy bridge can't compete. */
const RETIRED_ATTRIBUTES = ["data-shade", "data-text-size"] as const;

// ─── System preferences ─────────────────────────────────────────────────────

const DARK_QUERY = "(prefers-color-scheme: dark)";
const MORE_CONTRAST_QUERY = "(prefers-contrast: more)";

function query(q: string): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  try {
    return window.matchMedia(q);
  } catch {
    return null;
  }
}

/** The system's light/dark and contrast right now (dark and standard when unknown). */
export function readSystemAppearance(): SystemAppearance {
  return {
    prefersDark: query(DARK_QUERY)?.matches ?? true,
    prefersMoreContrast: query(MORE_CONTRAST_QUERY)?.matches ?? false,
  };
}

// ─── Applying to the page ───────────────────────────────────────────────────

/** The `<html>` attributes an appearance stamps, for an effective surface and contrast. */
export function appearanceAttributes(
  appearance: Appearance,
  effective: EffectiveAppearance,
): Record<string, string> {
  return {
    "data-surface": effective.surface,
    // Derived: foregrounds, status colours and color-scheme are keyed on it.
    "data-theme": effective.theme,
    "data-tint": appearance.tint,
    "data-accent": appearance.accent,
    "data-contrast": effective.contrast,
    "data-density": appearance.density,
    "data-radius": appearance.radius,
    "data-font": appearance.font,
    "data-tabs": appearance.tabs,
  };
}

/**
 * The inline root properties a Custom tint or accent needs (CSS can't search
 * the sRGB gamut); empty for presets. The accent's depend on the effective
 * surface type, so they are recomputed whenever it flips.
 */
export function customRootProperties(
  appearance: Appearance,
  effective: EffectiveAppearance,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (appearance.tint === "custom") {
    out["--tint-h"] = num(appearance.tintHue);
    out["--tint-c"] = num(tintChroma(tintOf(appearance)));
  }
  if (appearance.accent === "custom") {
    Object.assign(out, accentProperties(effective.theme, appearance.accentHue));
  }
  return out;
}

/** The canvas colour of an effective appearance: the `theme-color` meta and the desktop window. */
export function canvasHex(appearance: Appearance, effective: EffectiveAppearance): string {
  return oklchToHex(
    resolveSurface(effective.surface, tintOf(appearance), effective.contrast).background,
  );
}

function setThemeColor(hex: string): void {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = hex;
}

/** The appearance last applied to the page; a system change re-applies it. */
let applied: Appearance | null = null;

export function applyAppearance(
  appearance: Appearance,
  system: SystemAppearance = currentSystem(),
): void {
  if (typeof document === "undefined") return;
  applied = appearance;
  const root = document.documentElement;
  const effective = effectiveAppearance(appearance, system);
  for (const [name, value] of Object.entries(appearanceAttributes(appearance, effective))) {
    root.setAttribute(name, value);
  }
  for (const name of RETIRED_ATTRIBUTES) root.removeAttribute(name);
  // Inline properties outrank every preset block: clear them when leaving Custom.
  const custom = customRootProperties(appearance, effective);
  for (const name of CUSTOM_ROOT_PROPERTIES) {
    if (name in custom) root.style.setProperty(name, custom[name] as string);
    else root.style.removeProperty(name);
  }
  setThemeColor(canvasHex(appearance, effective));
  ensureFontLoaded(appearance.font);
}

// ─── Following the system ───────────────────────────────────────────────────

let system: SystemAppearance | null = null;
let watching: (() => void) | null = null;
const systemListeners = new Set<() => void>();

const sameSystem = (a: SystemAppearance, b: SystemAppearance) =>
  a.prefersDark === b.prefersDark && a.prefersMoreContrast === b.prefersMoreContrast;

/** The system snapshot; read once and kept, so useSyncExternalStore sees a stable object. */
function currentSystem(): SystemAppearance {
  if (!system) system = readSystemAppearance();
  return system;
}

/**
 * Listen to prefers-color-scheme and prefers-contrast once per page. A change
 * re-applies the last applied appearance (Match system, contrast "system")
 * and tells subscribers; it never writes the mirror or pushes to the cloud.
 */
function watchSystem(): void {
  if (watching) return;
  const now = readSystemAppearance();
  if (!system || !sameSystem(system, now)) system = now;
  const lists = [query(DARK_QUERY), query(MORE_CONTRAST_QUERY)].filter(
    (l): l is MediaQueryList => l !== null && typeof l.addEventListener === "function",
  );
  const onChange = () => {
    const next = readSystemAppearance();
    if (system && sameSystem(system, next)) return;
    system = next;
    if (applied) applyAppearance(applied, next);
    for (const listener of systemListeners) listener();
  };
  for (const list of lists) list.addEventListener("change", onChange);
  watching = () => {
    for (const list of lists) list.removeEventListener("change", onChange);
  };
}

function subscribeSystem(listener: () => void): () => void {
  watchSystem();
  systemListeners.add(listener);
  return () => {
    systemListeners.delete(listener);
  };
}

/** The system's light/dark and contrast, live. */
export function useSystemAppearance(): SystemAppearance {
  return useSyncExternalStore(subscribeSystem, currentSystem, currentSystem);
}

/**
 * The synchronous pre-paint (main.tsx, before React mounts): stamp the stored
 * appearance on `<html>` and start following the system, so the first frame
 * already shows the stored surface (AC12, web).
 */
export function startAppearance(): void {
  watchSystem();
  current = readLocalAppearance();
  applyAppearance(current);
}

/** Test-only: forget the watcher, the system snapshot and the applied appearance. */
export function resetAppearanceForTest(): void {
  watching?.();
  watching = null;
  system = null;
  applied = null;
  systemListeners.clear();
  current = null;
  storeListeners.clear();
  held = null;
  heldFor = null;
}

// ─── Persistence ────────────────────────────────────────────────────────────

export function readLocalAppearance(): Appearance {
  if (typeof localStorage === "undefined") return { ...DEFAULT_APPEARANCE };
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    return parseAppearance(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

function syncsField(patch: Partial<Appearance>): boolean {
  return Object.keys(patch).some((key) => SYNCED_KEY_SET.has(key));
}

function writeLocalMirror(appearance: Appearance): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(storedForm(appearance)));
  } catch {
    /* quota exceeded or storage disabled — non-fatal */
  }
}

// ─── The shared store ───────────────────────────────────────────────────────

/**
 * The stored appearance, one copy for the page: Settings, the Toaster and any
 * other `useAppearance()` caller read the same snapshot, so a pick in Settings
 * reaches them all at once. Read lazily (tests set localStorage first) or by
 * `startAppearance()`.
 */
let current: Appearance | null = null;
const storeListeners = new Set<() => void>();

function currentAppearance(): Appearance {
  if (!current) current = readLocalAppearance();
  return current;
}

function subscribeStore(listener: () => void): () => void {
  storeListeners.add(listener);
  return () => {
    storeListeners.delete(listener);
  };
}

/**
 * A slider drag previews without pushing, then pushes once on release. A cloud
 * value that lands mid-drag (this device's own echo, another device) must not
 * snap the thumb back (themes call 31): while a preview is unpushed, the
 * previewed keys sit on top of what the cloud says. The release push then wins
 * as the newest change. The hold lapses after HOLD_MS without a tick, in case
 * a release push never comes.
 */
let held: { patch: Partial<Appearance>; at: number } | null = null;
/** Whose cloud value was applied last: a hold never carries over to another person. */
let heldFor: string | null = null;
export const PREVIEW_HOLD_MS = 10_000;

function heldPatch(): Partial<Appearance> {
  if (!held || Date.now() - held.at > PREVIEW_HOLD_MS) return {};
  return held.patch;
}

/** Apply to the page, write the mirror and tell every reader. */
function commit(next: Appearance): void {
  applyAppearance(next);
  writeLocalMirror(next);
  current = next;
  for (const listener of storeListeners) listener();
}

// ─── The hook ───────────────────────────────────────────────────────────────

export interface UseAppearance {
  /** What is stored (and synced). */
  appearance: Appearance;
  /** What is shown: the surface and contrast after Match system and contrast "system". */
  effective: EffectiveAppearance;
  setSurface: (value: Appearance["surface"]) => void;
  setMatchSystem: (value: boolean) => void;
  setTint: (value: Appearance["tint"]) => void;
  setTintHue: (value: number) => void;
  setTintAmount: (value: number) => void;
  setAccent: (value: Appearance["accent"]) => void;
  setAccentHue: (value: number) => void;
  setContrast: (value: Appearance["contrast"]) => void;
  setDensity: (value: Appearance["density"]) => void;
  setRadius: (value: Appearance["radius"]) => void;
  setFont: (value: Appearance["font"]) => void;
  setTabs: (value: Appearance["tabs"]) => void;
  setAppearance: (patch: Partial<Appearance>) => void;
  /**
   * Apply and store without pushing to the cloud: a slider calls it on every
   * drag tick and `setAppearance` once on release, so a drag is one push.
   */
  previewAppearance: (patch: Partial<Appearance>) => void;
  reset: () => void;
}

export function useAppearance(): UseAppearance {
  const appearance = useSyncExternalStore(subscribeStore, currentAppearance, currentAppearance);
  const systemNow = useSystemAppearance();

  // Merge a cloud-won synced subset over the stored appearance, preserving the
  // per-device fields (density/tabs).
  const applyFromCloud = useCallback((value: Record<string, unknown>, userId?: string) => {
    // Another person signed in: a drag held for the last one doesn't apply.
    if (userId !== undefined && userId !== heldFor) {
      if (heldFor !== null) held = null;
      heldFor = userId;
    }
    commit(parseAppearance({ ...storedForm(currentAppearance()), ...value, ...heldPatch() }));
  }, []);

  const { pushLocalChange } = useDomainSync({
    domain: "appearance",
    getLocalSyncable: () => pickSynced(currentAppearance()),
    defaults: pickSynced(DEFAULT_APPEARANCE),
    sanitizeCloud: sanitizeSynced,
    apply: applyFromCloud,
  });

  const update = useCallback(
    (patch: Partial<Appearance>, push = true) => {
      // Through the parser, so a bad hue or amount from a slider is clamped once, here.
      const next = parseAppearance({ ...storedForm(currentAppearance()), ...patch });
      commit(next);
      if (!push) {
        if (syncsField(patch)) held = { patch: { ...heldPatch(), ...patch }, at: Date.now() };
        return;
      }
      // Push only when a syncable field changed; per-device fields stay local.
      if (!syncsField(patch)) return;
      // The cloud gets every synced value now, the previewed ones included.
      held = null;
      pushLocalChange(pickSynced(next));
    },
    [pushLocalChange],
  );

  return {
    appearance,
    effective: effectiveAppearance(appearance, systemNow),
    setSurface: (value) => update({ surface: value }),
    setMatchSystem: (value) => update({ matchSystem: value }),
    setTint: (value) => update({ tint: value }),
    setTintHue: (value) => update({ tintHue: value }),
    setTintAmount: (value) => update({ tintAmount: value }),
    setAccent: (value) => update({ accent: value }),
    setAccentHue: (value) => update({ accentHue: value }),
    setContrast: (value) => update({ contrast: value }),
    setDensity: (value) => update({ density: value }),
    setRadius: (value) => update({ radius: value }),
    setFont: (value) => update({ font: value }),
    setTabs: (value) => update({ tabs: value }),
    setAppearance: (patch) => update(patch),
    previewAppearance: (patch) => update(patch, false),
    reset: () => update(DEFAULT_APPEARANCE),
  };
}
