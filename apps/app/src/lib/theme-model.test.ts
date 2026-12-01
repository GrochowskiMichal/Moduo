import { readFileSync } from "node:fs";
import path from "node:path";

// TH-1 (specs/themes.md): the theme model — ratified surface values, the AC6
// readability sweep over every tint on Black and Dark, and presets as points on
// the model so presets and Custom can't drift.
import { describe, expect, it } from "@rstest/core";

import {
  AC6,
  ACCENT_PRESETS,
  contrastRatio,
  DARK_SURFACES,
  maxChroma,
  oklchToHex,
  oklchToRgb,
  readability,
  readabilityFailures,
  resolveAccent,
  resolveSurface,
  roleChroma,
  SURFACES,
  sweep,
  themeTokensCss,
  type Tint,
  TINT_AMOUNT_CAP,
  TINT_CHROMA_PER_AMOUNT,
  TINT_PRESET_IDS,
  TINT_PRESETS,
  TINT_ROLE_FACTORS,
  tintChroma,
  type TintRole,
} from "./theme-model";

const NEUTRAL = TINT_PRESETS.neutral;
const every = (step: number) => Array.from({ length: 360 / step }, (_, i) => i * step);

/** Accent hues as the tokens ship them today (tokens.css §2 --*-base): TH-2 regenerates these. */
const SHIPPED_ACCENTS = [
  { name: "pink", fill: { l: 0.71, c: 0.2, h: 350 } },
  { name: "violet", fill: { l: 0.66, c: 0.2, h: 295 } },
  { name: "blue", fill: { l: 0.66, c: 0.18, h: 245 } },
  { name: "green", fill: { l: 0.72, c: 0.17, h: 150 } },
  { name: "amber", fill: { l: 0.8, c: 0.16, h: 75 } },
  { name: "red", fill: { l: 0.66, c: 0.22, h: 25 } },
  { name: "teal", fill: { l: 0.72, c: 0.13, h: 200 } },
  { name: "mono", fill: { l: 0.95, c: 0, h: 0 } },
] as const;

describe("theme model (TH-1)", () => {
  it("surface ladders match the ratified values", () => {
    const hex = (id: "black" | "dark") => {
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
    expect(SURFACES.dark.muted).toBe(0.73);
    expect(SURFACES.black.muted).toBe(0.72);
  });

  it("a tint changes only hue and chroma, never lightness", () => {
    for (const id of DARK_SURFACES) {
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

  it("the sRGB gamut never clips a dark-surface tint, so the composed CSS tokens are exact", () => {
    // tokens.css composes oklch(L, tint-c × factor, h) with no gamut search;
    // that equals the model only while the clip never binds.
    for (const id of DARK_SURFACES) {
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
  });

  it("every tint preset passes with every accent the model makes", () => {
    const presets = TINT_PRESET_IDS.map((id) => TINT_PRESETS[id]);
    for (const id of DARK_SURFACES) {
      for (const contrast of ["standard", "high"] as const) {
        for (const tint of presets) {
          const s = resolveSurface(id, tint, contrast);
          for (const hue of [null, ...every(1)]) {
            const missed = readabilityFailures(readability(s, resolveAccent("dark", hue)));
            if (missed.length > 0) expect({ id, contrast, tint, hue, missed }).toEqual(null);
          }
        }
      }
    }
  });

  it("today's shipped accents stay readable on every tint preset", () => {
    // Until TH-2 regenerates the accent tokens, the app keeps the §2 --*-base
    // fills, and the only tints anyone can pick are presets (legacy shades
    // today, the tint row in TH-5). Their focus ring and "selected" step must
    // hold on every preset, surface and contrast. (A Custom teal tint at the
    // cap on Black puts today's teal accent at ΔE 0.0239: unreachable until
    // TH-5, by which time TH-2's model accents, swept above, replace it.)
    const failures: string[] = [];
    for (const id of DARK_SURFACES) {
      for (const contrast of ["standard", "high"] as const) {
        for (const tintId of TINT_PRESET_IDS) {
          const s = resolveSurface(id, TINT_PRESETS[tintId], contrast);
          for (const a of SHIPPED_ACCENTS) {
            const r = readability(s, { fill: a.fill, on: { l: 0.1, c: 0, h: 0 } });
            const where = `${id}/${contrast} ${tintId} ${a.name}`;
            if (r.ring < AC6.ring) failures.push(`${where} ring ${r.ring.toFixed(2)}`);
            if (r.selectedApart < AC6.selectedDeltaE) {
              failures.push(`${where} selected ${r.selectedApart.toFixed(4)}`);
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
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
    // Light takes no tint until TH-3.
    expect(roleChroma("light", tint, "card")).toBe(0);
  });

  it("High contrast strengthens borders and secondary text, not primary text", () => {
    for (const id of DARK_SURFACES) {
      const std = resolveSurface(id, NEUTRAL, "standard");
      const high = resolveSurface(id, NEUTRAL, "high");
      expect(high.border.l).toBeCloseTo(std.border.l + 0.075, 10);
      expect(high.mutedForeground.l).toBe(0.8);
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
    const cases: [string, "black" | "dark", Tint, "standard" | "high"][] = [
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
