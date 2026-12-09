import { readFileSync } from "node:fs";
import path from "node:path";

// TH-1, TH-2 and TH-3 (specs/themes.md): the theme model — ratified surface
// values, the AC6 readability sweep over every tint and accent on Black, Dark
// and Light, and presets as points on the model so presets and Custom can't
// drift.
import { describe, expect, it } from "@rstest/core";

import { cssBlocks, declarations, selectors } from "../styles/css-blocks";
import {
  AC6,
  ACCENT_PRESET_IDS,
  ACCENT_PRESETS,
  ACCENT_ROOT_PROPERTIES,
  ACCENT_STEP_CHROMA,
  ACCENT_STEPS,
  accentLightness,
  accentProperties,
  contrastRatio,
  DARK_SURFACES,
  deltaE,
  inGamut,
  maxChroma,
  oklchToHex,
  oklchToRgb,
  over,
  readability,
  readabilityFailures,
  resolveAccent,
  type ResolvedSurface,
  resolveSurface,
  roleChroma,
  selectedAlpha,
  STATE_ALPHA,
  stepChromaFactor,
  type SurfaceId,
  SURFACES,
  sweep,
  type Tint,
  TINT_AMOUNT_CAP,
  TINT_CHROMA_PER_AMOUNT,
  TINT_PRESET_IDS,
  TINT_PRESETS,
  TINT_ROLE_FACTORS,
  tintChroma,
  type TintRole,
} from "./theme-model";
import { themeTokensCss } from "./theme-tokens";

const NEUTRAL = TINT_PRESETS.neutral;

/** Where an accent preset's root properties are declared, per surface type. */
function accentSelectors(id: string, mode: "dark" | "light"): string[] {
  if (mode === "dark") {
    return id === "mono" ? [":root", '[data-accent="mono"]'] : [`[data-accent="${id}"]`];
  }
  const pair = [
    `[data-theme="light"][data-accent="${id}"]`,
    `[data-theme="light"] [data-accent="${id}"]`,
  ];
  return id === "mono" ? ['[data-theme="light"]', ...pair] : pair;
}
const every = (step: number) => Array.from({ length: 360 / step }, (_, i) => i * step);
const ALL_SURFACES: SurfaceId[] = ["black", "dark", "light"];

describe("theme model (TH-1)", () => {
  it("surface ladders match the ratified values", () => {
    const hex = (id: SurfaceId) => {
      const s = resolveSurface(id, NEUTRAL);
      return {
        canvas: oklchToHex(s.background),
        panels: oklchToHex(s.card),
        menus: oklchToHex(s.popover),
        wells: oklchToHex(s.well),
        borders: oklchToHex(s.border),
        hover: oklchToHex(s.fill),
        text: oklchToHex(s.foreground),
      };
    };
    // AC1: Dark, the default.
    expect(hex("dark")).toEqual({
      canvas: "#0b0b0b",
      panels: "#161616",
      menus: "#1f1f1f",
      wells: "#1f1f1f",
      borders: "#2a2a2a",
      hover: "#2a2a2a",
      text: "#fafafa",
    });
    // AC2 (dark half): Black is a pure canvas with #0e0e0e panels.
    expect(hex("black")).toEqual({
      canvas: "#000000",
      panels: "#0e0e0e",
      menus: "#171717",
      wells: "#171717",
      borders: "#222222",
      hover: "#222222",
      text: "#fafafa",
    });
    // AC2 (Light, TH-3; REPLAN 10a, the prototype's "Light 1"): a #f3f3f3
    // canvas, white panels and menus, wells at 0.975, #e3e3e3 borders, text at
    // 0.18. The hover fill equals the border, as on the dark ladders.
    expect(hex("light")).toEqual({
      canvas: "#f3f3f3",
      panels: "#ffffff",
      menus: "#ffffff",
      wells: "#f7f7f7",
      borders: "#e3e3e3",
      hover: "#e3e3e3",
      text: "#121212",
    });
    expect(SURFACES.light.well).toBe(0.975);
    expect(SURFACES.light.fg).toBe(0.18);
    expect(SURFACES.dark.muted).toBe(0.73);
    expect(SURFACES.black.muted).toBe(0.72);
    expect(SURFACES.light.muted).toBe(0.45);
  });

  it("a tint changes only hue and chroma, never lightness", () => {
    for (const id of ALL_SURFACES) {
      const plain = resolveSurface(id, NEUTRAL);
      for (const hue of every(30)) {
        const tinted = resolveSurface(id, { hue, amount: TINT_AMOUNT_CAP });
        for (const role of ["background", "card", "popover", "well", "fill", "border"] as const) {
          expect(tinted[role].l).toBe(plain[role].l);
        }
        expect(tinted.mutedForeground.l).toBe(plain.mutedForeground.l);
      }
    }
  });

  it("the Black canvas stays pure black under any tint", () => {
    for (const hue of every(15)) {
      const s = resolveSurface("black", { hue, amount: TINT_AMOUNT_CAP });
      expect(oklchToHex(s.background)).toBe("#000000");
    }
  });

  it("caps the tint amount", () => {
    expect(TINT_AMOUNT_CAP).toBe(0.6);
    expect(tintChroma({ hue: 200, amount: 1 })).toBeCloseTo(TINT_CHROMA_PER_AMOUNT * 0.6, 10);
    expect(tintChroma({ hue: 200, amount: -1 })).toBe(0);
    for (const t of Object.values(TINT_PRESETS)) expect(t.amount).toBeLessThanOrEqual(0.6);
  });

  it("the sRGB gamut never clips a tint, so the composed CSS tokens are exact", () => {
    // tokens.css composes oklch(L, tint-c × factor, h) with no gamut search;
    // that equals the model only while the clip never binds. On Light the
    // panels and menus take no tint (their chroma is 0), so their white is exact.
    for (const id of ALL_SURFACES) {
      const S = SURFACES[id];
      const steps: [number, TintRole][] = [
        [S.bg, "bg"],
        [S.card, "card"],
        [S.pop, "pop"],
        [S.well, "well"],
        [S.fill, "fill"],
        [S.line, "line"],
        [S.lineHigh, "line"],
        [S.muted, "muted"],
        [S.mutedHigh, "muted"],
      ];
      for (const hue of every(1)) {
        for (const [l, role] of steps) {
          const c = roleChroma(id, { hue, amount: TINT_AMOUNT_CAP }, role);
          if (c > 0)
            expect({ id, role, hue, fits: c <= maxChroma(l, hue) }).toEqual({
              id,
              role,
              hue,
              fits: true,
            });
        }
      }
    }
  });

  it("every combination passes the readability rules (AC6, dark surfaces)", () => {
    // Black and Dark × tint hue every 5° × amounts up to the cap × accent hue
    // every 5° plus Mono × Standard and High, on canvas, panels, menus and wells.
    const result = sweep({
      surfaces: DARK_SURFACES,
      tintHues: every(5),
      tintAmounts: [0, 0.2, 0.4, TINT_AMOUNT_CAP],
      accentHues: [null, ...every(5)],
      contrasts: ["standard", "high"],
    });
    expect(result.cases).toBe(2 * 72 * 4 * 73 * 2);
    expect(result.failures).toEqual([]);
    expect(result.worst.secondary).toBeGreaterThanOrEqual(AC6.text);
    expect(result.worst.tertiary).toBeGreaterThanOrEqual(AC6.text);
    expect(result.worst.button).toBeGreaterThanOrEqual(AC6.button);
    expect(result.worst.ring).toBeGreaterThanOrEqual(AC6.ring);
    expect(result.worst.selectedApart).toBeGreaterThanOrEqual(AC6.selectedDeltaE);
    // Themes call 16: an off Switch's track and its thumb (WCAG 1.4.11).
    expect(result.worst.track).toBeGreaterThanOrEqual(AC6.track);
    expect(result.worst.thumb).toBeGreaterThanOrEqual(AC6.track);
  });

  it("every combination passes the readability rules (AC6, Light)", () => {
    // TH-3: Light × tint hue every 5° × amounts up to the cap × accent hue
    // every 5° plus Mono × Standard and High, with "selected" at 18%.
    const result = sweep({
      surfaces: ["light"],
      tintHues: every(5),
      tintAmounts: [0, 0.2, 0.4, TINT_AMOUNT_CAP],
      accentHues: [null, ...every(5)],
      contrasts: ["standard", "high"],
    });
    expect(result.cases).toBe(72 * 4 * 73 * 2);
    expect(result.failures).toEqual([]);
    expect(result.worst.secondary).toBeGreaterThanOrEqual(AC6.text);
    expect(result.worst.tertiary).toBeGreaterThanOrEqual(AC6.text);
    expect(result.worst.button).toBeGreaterThanOrEqual(AC6.button);
    expect(result.worst.ring).toBeGreaterThanOrEqual(AC6.ring);
    expect(result.worst.selectedApart).toBeGreaterThanOrEqual(AC6.selectedDeltaE);
    // Themes call 16: an off Switch's track and its thumb (WCAG 1.4.11).
    expect(result.worst.track).toBeGreaterThanOrEqual(AC6.track);
    expect(result.worst.thumb).toBeGreaterThanOrEqual(AC6.track);
  });

  it("every tint preset passes with every accent the model makes", () => {
    const presets = TINT_PRESET_IDS.map((id) => TINT_PRESETS[id]);
    for (const id of ALL_SURFACES) {
      for (const contrast of ["standard", "high"] as const) {
        for (const tint of presets) {
          const s = resolveSurface(id, tint, contrast);
          for (const hue of [null, ...every(1)]) {
            const missed = readabilityFailures(
              readability(s, resolveAccent(SURFACES[id].mode, hue)),
            );
            if (missed.length > 0) expect({ id, contrast, tint, hue, missed }).toEqual(null);
          }
        }
      }
    }
  });

  it("presets are points on the model", () => {
    // A preset is a (hue, amount) pair and nothing else: it resolves exactly as
    // Custom with the same values.
    expect(TINT_PRESET_IDS).toEqual([
      "neutral",
      "sand",
      "rust",
      "olive",
      "forest",
      "teal",
      "slate",
      "indigo",
      "plum",
    ]);
    expect(Object.fromEntries(TINT_PRESET_IDS.map((id) => [id, TINT_PRESETS[id].hue]))).toEqual({
      neutral: 0,
      sand: 70,
      rust: 35,
      olive: 115,
      forest: 160,
      teal: 195,
      slate: 255,
      indigo: 280,
      plum: 320,
    });
    // Each preset's generated block carries exactly the model's hue and chroma,
    // the values a Custom tint at the same (hue, amount) would set inline.
    const css = themeTokensCss();
    for (const id of TINT_PRESET_IDS) {
      const block = new RegExp(
        `\\[data-tint="${id}"\\] \\{\\s*--tint-h: ([\\d.]+);\\s*--tint-c: ([\\d.]+);`,
      ).exec(css);
      expect({ id, hue: Number(block?.[1]), chroma: Number(block?.[2]) }).toEqual({
        id,
        hue: TINT_PRESETS[id].hue,
        chroma: Number(tintChroma(TINT_PRESETS[id]).toFixed(4)),
      });
    }
    // TH-2: each accent preset's generated block, dark and Light, carries
    // exactly the root properties a Custom accent at the same hue would set.
    const blocks = cssBlocks(css);
    for (const id of ACCENT_PRESET_IDS) {
      for (const mode of ["dark", "light"] as const) {
        const want = accentSelectors(id, mode);
        const found = blocks.filter((b) => selectors(b).join("|") === want.join("|"));
        expect({ id, mode, blocks: found.length }).toEqual({ id, mode, blocks: 1 });
        expect({ id, mode, props: Object.fromEntries(declarations(found[0])) }).toEqual({
          id,
          mode,
          props: accentProperties(mode, ACCENT_PRESETS[id]),
        });
      }
    }
    expect(ACCENT_PRESETS).toEqual({
      mono: null,
      blue: 245,
      violet: 295,
      pink: 350,
      red: 25,
      amber: 75,
      green: 150,
      teal: 200,
    });
  });

  it("a role's chroma is the tint's chroma times its factor", () => {
    const tint = TINT_PRESETS.teal;
    expect(roleChroma("dark", tint, "card")).toBeCloseTo(tintChroma(tint), 10);
    expect(roleChroma("dark", tint, "muted")).toBeCloseTo(
      tintChroma(tint) * TINT_ROLE_FACTORS.muted,
      10,
    );
    expect(roleChroma("dark", tint, "bg")).toBeCloseTo(tintChroma(tint) * TINT_ROLE_FACTORS.bg, 10);
    expect(roleChroma("black", tint, "bg")).toBe(0);
  });

  it("on Light a tint shows at about a third of its dark strength, never on panels and menus", () => {
    // Spec §Tints (TH-3): panels and menus stay white; the tint shows in the
    // canvas, wells, fills, borders and secondary text.
    expect(SURFACES.light.tintScale).toBe(0.35);
    for (const role of ["bg", "well", "fill", "line", "muted"] as const) {
      for (const id of TINT_PRESET_IDS) {
        const t = TINT_PRESETS[id];
        expect(roleChroma("light", t, role)).toBeCloseTo(
          roleChroma("dark", t, role) * SURFACES.light.tintScale,
          10,
        );
      }
    }
    for (const hue of every(15)) {
      const s: ResolvedSurface = resolveSurface("light", { hue, amount: TINT_AMOUNT_CAP });
      expect(roleChroma("light", { hue, amount: TINT_AMOUNT_CAP }, "card")).toBe(0);
      expect(roleChroma("light", { hue, amount: TINT_AMOUNT_CAP }, "pop")).toBe(0);
      expect({ hue, panels: oklchToHex(s.card), menus: oklchToHex(s.popover) }).toEqual({
        hue,
        panels: "#ffffff",
        menus: "#ffffff",
      });
      expect(s.background.c).toBeGreaterThan(0);
    }
  });

  it("High contrast strengthens borders and secondary text, not primary text", () => {
    for (const id of ALL_SURFACES) {
      const std = resolveSurface(id, NEUTRAL, "standard");
      const high = resolveSurface(id, NEUTRAL, "high");
      // +0.075 lightness on dark, −0.09 on Light; secondary text 0.80 / 0.40.
      const light = SURFACES[id].mode === "light";
      expect(high.border.l).toBeCloseTo(std.border.l + (light ? -0.09 : 0.075), 10);
      expect(high.mutedForeground.l).toBe(light ? 0.4 : 0.8);
      expect(high.foreground).toEqual(std.foreground);
      expect(high.card).toEqual(std.card);
      const card = oklchToRgb(high.card);
      expect(contrastRatio(oklchToRgb(high.mutedForeground), card)).toBeGreaterThan(
        contrastRatio(oklchToRgb(std.mutedForeground), card),
      );
    }
  });
  it("Chromium computes the model's colours from the composed tokens", () => {
    // golden.json is what Chromium computes for each token from tokens.css
    // (scripts/native/tokens-golden.ts). The composed CSS must paint exactly the
    // model's colour, legacy bridge included, within one 8-bit step.
    const golden = JSON.parse(
      readFileSync(path.join(process.cwd(), "../native/crates/tokens/tests/golden.json"), "utf8"),
    ) as { tokens: Record<string, Record<string, { color?: number[] }>> };
    const cases: [string, SurfaceId, Tint, "standard" | "high"][] = [
      ["light", "light", TINT_PRESETS.neutral, "standard"], // legacy data-theme="light"
      ["light-violet", "light", TINT_PRESETS.neutral, "standard"],
      ["surface-light-plum-high", "light", TINT_PRESETS.plum, "high"],
      ["dark", "black", TINT_PRESETS.neutral, "standard"], // legacy data-shade="black"
      ["dark-warm-violet", "black", TINT_PRESETS.sand, "standard"], // legacy "warm"
      ["surface-dark", "dark", TINT_PRESETS.neutral, "standard"],
      ["surface-black-sand", "black", TINT_PRESETS.sand, "standard"],
      ["surface-dark-teal-high", "dark", TINT_PRESETS.teal, "high"],
    ];
    const roles = {
      background: "background",
      card: "card",
      popover: "popover",
      muted: "well",
      input: "well",
      accent: "fill",
      secondary: "fill",
      border: "border",
      "muted-foreground": "mutedForeground",
    } as const;
    // TH-2: the composed accent tokens paint the model's accent too.
    const accentCases: [string, "dark" | "light", number | null][] = [
      ["dark", "dark", null],
      ["light", "light", null],
      ["dark-warm-violet", "dark", ACCENT_PRESETS.violet],
      ["light-violet", "light", ACCENT_PRESETS.violet],
    ];
    for (const [appearance, mode, hue] of accentCases) {
      const a = resolveAccent(mode, hue);
      const want = {
        primary: a.fill,
        ring: a.fill,
        "primary-foreground": a.on,
        "primary-hover": a.hover,
        "primary-active": a.active,
      };
      for (const [token, color] of Object.entries(want)) {
        const got = golden.tokens[appearance]?.[token]?.color;
        const rgb = oklchToRgb(color);
        const off = got ? Math.max(...rgb.map((c, i) => Math.abs(c - got[i]))) * 255 : Infinity;
        expect({ appearance, token, within: off <= 1 }).toEqual({
          appearance,
          token,
          within: true,
        });
      }
    }
    for (const [appearance, surfaceId, tint, contrast] of cases) {
      const model = resolveSurface(surfaceId, tint, contrast);
      for (const [token, role] of Object.entries(roles)) {
        const got = golden.tokens[appearance]?.[token]?.color;
        const want = oklchToRgb(model[role]);
        const off = got ? Math.max(...want.map((c, i) => Math.abs(c - got[i]))) * 255 : Infinity;
        expect({ appearance, token, within: off <= 1 }).toEqual({
          appearance,
          token,
          within: true,
        });
      }
    }
  });
});

describe("accent model (TH-2)", () => {
  const hues = every(1);

  it("an accent is a hue: one lightness per surface type and the most vivid in-gamut chroma", () => {
    for (const h of hues) {
      for (const mode of ["dark", "light"] as const) {
        const { fill } = resolveAccent(mode, h);
        expect(fill.l).toBe(accentLightness(mode, h));
        expect(fill.h).toBe(h);
        expect(inGamut(fill)).toBe(true);
        expect(fill.c).toBeLessThanOrEqual(0.2);
        // As vivid as the screen shows: at the 0.20 cap or within a hair of the gamut edge.
        const room = Math.min(0.2, maxChroma(fill.l, h)) - fill.c;
        expect({ mode, h, room: room < 0.0002 }).toEqual({ mode, h, room: true });
      }
    }
    // Dark surfaces sit at 0.70, rising to 0.80 around yellow; Light sits at 0.53.
    expect(accentLightness("dark", 245)).toBeCloseTo(0.7, 3);
    expect(accentLightness("dark", 90)).toBeCloseTo(0.8, 10);
    expect(accentLightness("light", 90)).toBe(0.53);
    // Mono stays near-white on dark and near-black on Light.
    expect(resolveAccent("dark", null).fill).toEqual({ l: 0.95, c: 0, h: 0 });
    expect(resolveAccent("light", null).fill).toEqual({ l: 0.18, c: 0, h: 0 });
  });

  it("button text is dark or white, whichever reads better", () => {
    const dark = { l: 0.1, c: 0, h: 0 };
    const white = { l: 0.985, c: 0, h: 0 };
    for (const h of [null, ...hues]) {
      for (const mode of ["dark", "light"] as const) {
        const a = resolveAccent(mode, h);
        const fill = oklchToRgb(a.fill);
        const best =
          contrastRatio(oklchToRgb(dark), fill) >= contrastRatio(oklchToRgb(white), fill)
            ? dark
            : white;
        expect({ mode, h, on: a.on }).toEqual({ mode, h, on: best });
      }
    }
  });

  it("selects Mono at 16% on Light and every other accent at its mode's strength (call 32)", () => {
    expect(selectedAlpha("light", resolveAccent("light", null))).toBe(0.16);
    expect(selectedAlpha("dark", resolveAccent("dark", null))).toBe(STATE_ALPHA.selectedDark);
    for (const h of every(5)) {
      expect(selectedAlpha("light", resolveAccent("light", h))).toBe(STATE_ALPHA.selectedLight);
    }
    // 16% keeps Mono's selected row apart from hover and pressed on every Light ground.
    for (const contrast of ["standard", "high"] as const) {
      for (const amount of [0, 0.2, 0.4, TINT_AMOUNT_CAP]) {
        const s = resolveSurface("light", { hue: 40, amount }, contrast);
        const r = readability(s, resolveAccent("light", null));
        expect({ contrast, amount, apart: r.selectedApart >= AC6.selectedDeltaE }).toEqual({
          contrast,
          amount,
          apart: true,
        });
      }
    }
  });

  it("hovering a selected item stays apart from selected on every surface", () => {
    // §5b steps a selected row up on hover: 13 → 18% on dark, 18 → 24% on
    // Light (TH-3), each at least the ΔE that keeps "selected" apart.
    for (const id of ALL_SURFACES) {
      const light = SURFACES[id].mode === "light";
      const hov = light ? STATE_ALPHA.selectedHoverLight : STATE_ALPHA.selectedHoverDark;
      // Mono on Light selects at 16% (call 32): each accent at its own strength.
      const accents = [null, ...every(5)].map((h) => {
        const a = resolveAccent(SURFACES[id].mode, h);
        return { f: oklchToRgb(a.fill), sel: selectedAlpha(SURFACES[id].mode, a) };
      });
      let worst = Infinity;
      for (const hue of every(5)) {
        for (const amount of [0, 0.2, 0.4, TINT_AMOUNT_CAP]) {
          const s = resolveSurface(id, { hue, amount });
          for (const g of [s.background, s.card, s.popover, s.well].map(oklchToRgb)) {
            for (const { f, sel } of accents)
              worst = Math.min(worst, deltaE(over(f, sel, g), over(f, hov, g)));
          }
        }
      }
      expect({ id, apart: worst >= AC6.selectedDeltaE }).toEqual({ id, apart: true });
    }
  });

  it("every accent hue reads on Light: button text and the focus ring (AC6)", () => {
    // At 1° steps on the plain surface; the Light sweep above covers tints.
    for (const contrast of ["standard", "high"] as const) {
      const s = resolveSurface("light", NEUTRAL, contrast);
      for (const h of [null, ...hues]) {
        const r = readability(s, resolveAccent("light", h));
        expect({ h, button: r.button >= AC6.button, ring: r.ring >= AC6.ring }).toEqual({
          h,
          button: true,
          ring: true,
        });
      }
    }
  });

  it("hover lifts towards the text colour and pressed sinks away from it, in gamut for every hue", () => {
    for (const mode of ["dark", "light"] as const) {
      const toward = mode === "dark" ? 1 : -1;
      for (const h of [null, ...every(0.5)]) {
        const a = resolveAccent(mode, h);
        expect(Math.sign(a.hover.l - a.fill.l)).toBe(toward);
        expect(Math.sign(a.active.l - a.fill.l)).toBe(-toward);
        expect(a.hover.h).toBe(a.fill.h);
        expect(a.active.h).toBe(a.fill.h);
        expect({ mode, h, hover: inGamut(a.hover), active: inGamut(a.active) }).toEqual({
          mode,
          h,
          hover: true,
          active: true,
        });
      }
    }
  });

  it("the hover and pressed chroma factors are the ones the model's search finds", () => {
    for (const mode of ["dark", "light"] as const) {
      expect({
        mode,
        hover: stepChromaFactor(mode, ACCENT_STEPS[mode].hover),
        active: stepChromaFactor(mode, ACCENT_STEPS[mode].active),
      }).toEqual({ mode, ...ACCENT_STEP_CHROMA[mode] });
    }
  });

  it("a Custom accent is four root properties that compose to the model's colour", () => {
    expect(ACCENT_ROOT_PROPERTIES).toEqual([
      "--accent-h",
      "--accent-c",
      "--accent-l",
      "--accent-on",
    ]);
    for (const mode of ["dark", "light"] as const) {
      for (const h of [null, ...hues]) {
        const props = accentProperties(mode, h);
        expect(Object.keys(props)).toEqual([...ACCENT_ROOT_PROPERTIES]);
        const a = resolveAccent(mode, h);
        const composed = {
          l: Number(props["--accent-l"]),
          c: Number(props["--accent-c"]),
          h: Number(props["--accent-h"]),
        };
        const off = Math.max(
          ...oklchToRgb(composed).map((c, i) => Math.abs(c - oklchToRgb(a.fill)[i])),
        );
        expect({ mode, h, off: off * 255 <= 0.5 }).toEqual({ mode, h, off: true });
        expect(Number(props["--accent-on"])).toBe(a.on.l);
      }
    }
    // A hue outside 0–359 wraps.
    expect(accentProperties("dark", 365)).toEqual(accentProperties("dark", 5));
  });
});
