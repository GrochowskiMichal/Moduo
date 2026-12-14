// DS-1 — the state layer (tokens.css §5b). These pin where the tokens are
// declared, because WHERE decides whether they resolve correctly: a custom
// property that uses var() is computed on the element that declares it, so
// the layer is re-declared on every appearance scope (scoped accents, swatches)
// instead of living on :root alone. jsdom neither inherits custom properties
// nor substitutes var(), so the resolution itself is checked live in a browser
// (docs/testing/t-maciej-ds-1-state-tokens.md); here we check the structure
// and what Tailwind actually emits for the utilities.
import { promises as fs } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "@rstest/core";
import { compile } from "tailwindcss";

import {
  ACCENT_ROOT_PROPERTIES,
  contrastRatio,
  CONTROL_TRACK_ALPHA,
  type Oklch,
  oklchToRgb,
  over,
  resolveSurface,
  STATE_ALPHA,
  SURFACES,
  TINT_AMOUNT_CAP,
  TINT_PRESET_IDS,
  TINT_PRESETS,
} from "../lib/theme-model";
import {
  COMPOSED_SCOPE,
  HIGH_HAIRLINE_SELECTORS,
  readGeneratedRegion,
  themeTokensCss,
} from "../lib/theme-tokens";
import {
  blocksWithSelectors,
  type CssBlock,
  cssBlocks,
  declarations,
  selectors,
} from "./css-blocks";

const primaryMix = (alpha: number) =>
  `color-mix(in oklab, var(--primary) ${Math.round(alpha * 100)}%, transparent)`;

const read = (rel: string) => fs.readFile(path.join(process.cwd(), rel), "utf8");

const STATE_LAYER: Record<string, string> = {
  "--state-hover": "color-mix(in oklab, var(--foreground) 5%, transparent)",
  "--state-active": "color-mix(in oklab, var(--foreground) 9%, transparent)",
  "--state-active-hover": "color-mix(in oklab, var(--foreground) 14%, transparent)",
  "--state-selected": "color-mix(in oklab, var(--primary) 13%, transparent)",
  "--state-selected-ring": "color-mix(in oklab, var(--primary) 32%, transparent)",
  // Hovering a selected row or card (DS-6).
  "--state-selected-hover": "color-mix(in oklab, var(--primary) 18%, transparent)",
  // The tertiary text level (DS-6, call 38).
  "--subtle-foreground": "color-mix(in oklab, var(--muted-foreground) 86%, transparent)",
  // The tint-only vs tint + hairline switch (DS-2): on by default.
  "--state-selected-edge": "var(--state-selected-ring)",
  "--hairline": "color-mix(in oklab, var(--foreground) 10%, transparent)",
  // A tag's dot chip (MOD-97): a rest surface, 7% on dark (6% on light below).
  "--tag-chip-surface": "color-mix(in oklab, var(--foreground) 7%, transparent)",
  "--control-raised": "color-mix(in oklab, var(--foreground) 14%, var(--muted))",
  // An off control's track (themes call 16): the model's CONTROL_TRACK_ALPHA.dark.
  "--control-track": `color-mix(in oklab, var(--foreground) ${CONTROL_TRACK_ALPHA.dark * 100}%, transparent)`,
  "--scroll-thumb": "color-mix(in oklab, var(--foreground) 16%, transparent)",
  "--scroll-thumb-hover": "color-mix(in oklab, var(--foreground) 32%, transparent)",
};

// The legacy selection recipe rides the same scopes so it re-resolves too.
const LEGACY_SELECTION: Record<string, string> = {
  "--selected-bg": "color-mix(in oklab, var(--primary) 14%, var(--card))",
  "--selected-border": "var(--primary)",
};

// Zero specificity on purpose: a theme override (the light --control-raised)
// must win no matter where the two blocks sit in the file.
// Every appearance attribute opens a scope (TH-1 added surface, tint and contrast),
// so a scoped preview re-resolves the layer against its own surface and accent.
const SCOPES = [
  ":where(:root, [data-surface], [data-tint], [data-contrast], [data-theme], [data-shade], [data-accent])",
];
const LIGHT_SCOPES = [
  '[data-theme="light"]',
  '[data-theme="light"] [data-surface]',
  '[data-theme="light"] [data-tint]',
  '[data-theme="light"] [data-contrast]',
  '[data-theme="light"] [data-shade]',
  '[data-theme="light"] [data-accent]',
];

// Mono selects at 16% on Light (themes call 32): its own block, after the light one.
const MONO_LIGHT_SCOPES = [
  '[data-theme="light"][data-accent="mono"]',
  '[data-theme="light"] [data-accent="mono"]',
  '[data-theme="light"][data-accent="mono"] [data-tint]',
  '[data-theme="light"][data-accent="mono"] [data-contrast]',
  '[data-theme="light"][data-accent="mono"] [data-shade]',
];

// The semantic surface tokens the theme model composes (tokens.css §4b).
const SURFACE_TOKENS = [
  "--background",
  "--card",
  "--popover",
  "--muted",
  "--input",
  "--accent",
  "--secondary",
  "--border",
  "--muted-foreground",
];
// The accent tokens TH-2 composes from --accent-h/-c/-l/-on.
const ACCENT_TOKENS = [
  "--primary",
  "--primary-hover",
  "--primary-active",
  "--primary-foreground",
  "--ring",
];
const SURFACE_STEPS = [
  "--s-bg",
  "--s-card",
  "--s-pop",
  "--s-well",
  "--s-fill",
  "--s-line",
  "--s-line-high",
  "--s-muted",
  "--s-muted-high",
  "--s-tint",
  "--s-bg-tint",
  "--s-panel-tint",
];

async function tokenBlocks(): Promise<CssBlock[]> {
  return cssBlocks(await read("src/styles/tokens.css"));
}

function onlyBlock(blocks: CssBlock[], list: string[], declaring?: string): CssBlock {
  // The §5b layer and the composed surface tokens (§4b) share one scope list:
  // `declaring` tells them apart.
  const found = blocksWithSelectors(blocks, list).filter(
    (b) => !declaring || declarations(b).has(declaring),
  );
  expect(found.map((b) => b.prelude)).toHaveLength(1);
  return found[0];
}

describe("tokens.css state layer (DS-1)", () => {
  it("state layer defined for every theme scope", async () => {
    const scope = onlyBlock(await tokenBlocks(), SCOPES, "--state-hover");
    expect(scope.parents).toEqual([]);
    const decls = declarations(scope);
    for (const [token, value] of Object.entries({ ...STATE_LAYER, ...LEGACY_SELECTION })) {
      expect({ token, value: decls.get(token) }).toEqual({ token, value });
    }
  });

  it("declares each derived token in that scope block only, so nothing pins it to :root", async () => {
    const blocks = await tokenBlocks();
    const scope = onlyBlock(blocks, SCOPES, "--state-hover");
    const light = onlyBlock(blocks, LIGHT_SCOPES);
    const high = onlyBlock(blocks, HIGH_HAIRLINE_SELECTORS);
    const monoLight = onlyBlock(blocks, MONO_LIGHT_SCOPES);
    const derived = [...Object.keys(STATE_LAYER), ...Object.keys(LEGACY_SELECTION)];
    const strays = blocks
      .filter((b) => b !== scope && b !== light && b !== high && b !== monoLight)
      .flatMap((b) =>
        derived.filter((t) => declarations(b).has(t)).map((t) => `${t} in "${b.prelude}"`),
      );
    expect(strays).toEqual([]);
  });

  it("lifts the raised plate on light (the white card plus a shadow), steps the tag chip down and selects at 18%", async () => {
    const blocks = await tokenBlocks();
    const light = declarations(onlyBlock(blocks, LIGHT_SCOPES));
    expect([...light]).toEqual([
      ["--control-raised", "var(--card)"],
      [
        "--control-track",
        `color-mix(in oklab, var(--foreground) ${CONTROL_TRACK_ALPHA.light * 100}%, transparent)`,
      ],
      ["--tag-chip-surface", "color-mix(in oklab, var(--foreground) 6%, transparent)"],
      // TH-3: "selected" is 18% on Light (13% on dark) and its hover 24%:
      // the model's STATE_ALPHA, which the readability sweep measures.
      ["--state-selected", primaryMix(STATE_ALPHA.selectedLight)],
      ["--state-selected-hover", primaryMix(STATE_ALPHA.selectedHoverLight)],
    ]);
    // Mono on Light selects at 16% (themes call 32); its hover stays the 24% above.
    expect([...declarations(onlyBlock(blocks, MONO_LIGHT_SCOPES))]).toEqual([
      ["--state-selected", primaryMix(STATE_ALPHA.selectedLightMono)],
    ]);
    const layer = declarations(onlyBlock(blocks, SCOPES, "--state-hover"));
    expect(layer.get("--state-selected")).toBe(primaryMix(STATE_ALPHA.selectedDark));
    expect(layer.get("--state-selected-hover")).toBe(primaryMix(STATE_ALPHA.selectedHoverDark));
    // A selected mail row (§7) takes the same 18% on Light.
    const mail = blocks.filter(
      (b) => b.prelude === '[data-theme="light"]' && declarations(b).has("--mail-row-bg-selected"),
    );
    expect(mail.map((b) => declarations(b).get("--mail-row-bg-selected"))).toEqual([
      "color-mix(in oklab, var(--primary) 18%, var(--background))",
    ]);
    const monoMail = blocks.filter(
      (b) =>
        b.prelude === '[data-theme="light"][data-accent="mono"]' &&
        declarations(b).has("--mail-row-bg-selected"),
    );
    expect(monoMail.map((b) => declarations(b).get("--mail-row-bg-selected"))).toEqual([
      `color-mix(in oklab, var(--primary) ${STATE_ALPHA.selectedLightMono * 100}%, var(--background))`,
    ]);

    const darkShadows = onlyShadowBlock(blocks, ":root");
    expect(darkShadows.get("--shadow-control-raised")).toBe("0 0 0 0 transparent");
    const lightShadows = onlyShadowBlock(blocks, '[data-theme="light"]');
    expect(lightShadows.get("--shadow-control-raised")).toBe("var(--shadow-sm)");
  });

  it("strengthens the hairline on High contrast, in the High page and every scope inside it", async () => {
    const high = declarations(onlyBlock(await tokenBlocks(), HIGH_HAIRLINE_SELECTORS));
    expect([...high]).toEqual([
      ["--hairline", "color-mix(in oklab, var(--foreground) 16%, transparent)"],
    ]);
    expect(HIGH_HAIRLINE_SELECTORS).toEqual([
      '[data-contrast="high"]',
      '[data-contrast="high"] [data-surface]',
      '[data-contrast="high"] [data-tint]',
      '[data-contrast="high"] [data-theme]',
      '[data-contrast="high"] [data-shade]',
      '[data-contrast="high"] [data-accent]',
    ]);
  });

  it("maps the utilities through @theme inline", async () => {
    const theme = (await tokenBlocks()).filter((b) => b.prelude === "@theme inline");
    expect(theme).toHaveLength(1);
    const decls = declarations(theme[0]);
    expect(
      Object.fromEntries([...decls].filter(([k]) => /state|hairline|raised|tag-chip/.test(k))),
    ).toEqual({
      "--color-tag-chip-surface": "var(--tag-chip-surface)",
      "--color-state-hover": "var(--state-hover)",
      "--color-state-active": "var(--state-active)",
      "--color-state-active-hover": "var(--state-active-hover)",
      "--color-state-selected": "var(--state-selected)",
      "--color-state-selected-hover": "var(--state-selected-hover)",
      "--ring-color-state-selected": "var(--state-selected-ring)",
      "--ring-color-state-selected-edge": "var(--state-selected-edge)",
      "--color-hairline": "var(--hairline)",
      "--color-control-raised": "var(--control-raised)",
      "--shadow-control-raised": "var(--shadow-control-raised)",
    });
  });

  it("emits utilities that read the tokens on the element (scoped accents included)", async () => {
    const tokens = await read("src/styles/tokens.css");
    const compiler = await compile(`@tailwind utilities;\n${tokens}`, { base: process.cwd() });
    const css = compiler.build([
      "bg-state-hover",
      "bg-state-active",
      "bg-state-active-hover",
      "bg-state-selected",
      "ring-state-selected",
      "ring-state-selected-edge",
      "border-hairline",
      "bg-control-raised",
      "shadow-control-raised",
      "bg-tag-chip-surface",
    ]);
    const utility = (name: string) => {
      const block = cssBlocks(css).find((b) => b.prelude === `.${name}`);
      expect({ name, found: Boolean(block) }).toEqual({ name, found: true });
      return declarations(block as CssBlock);
    };
    expect(utility("bg-state-hover").get("background-color")).toBe("var(--state-hover)");
    expect(utility("bg-state-active").get("background-color")).toBe("var(--state-active)");
    expect(utility("bg-state-active-hover").get("background-color")).toBe(
      "var(--state-active-hover)",
    );
    expect(utility("bg-state-selected").get("background-color")).toBe("var(--state-selected)");
    expect(utility("ring-state-selected-edge").get("--tw-ring-color")).toBe(
      "var(--state-selected-edge)",
    );
    // The ring namespace wins over --color-*: the selected ring is the 32% mix.
    expect(utility("ring-state-selected").get("--tw-ring-color")).toBe(
      "var(--state-selected-ring)",
    );
    expect(utility("border-hairline").get("border-color")).toBe("var(--hairline)");
    expect(utility("bg-control-raised").get("background-color")).toBe("var(--control-raised)");
    expect(utility("bg-tag-chip-surface").get("background-color")).toBe("var(--tag-chip-surface)");
    expect(utility("shadow-control-raised").get("--tw-shadow")).toBe(
      "var(--shadow-control-raised)",
    );
  });

  it("keeps preWorkspace()'s scoped accent a data-accent wrapper, which the scope block covers", async () => {
    // The [data-accent] scope above is what makes the derived tokens follow the
    // mono wrapper. If the wrapper stops being a data-accent element, they
    // silently fall back to the person's own accent on auth/onboarding/book.
    const routeTree = await read("src/app/router/route-tree.tsx");
    expect(routeTree).toMatch(/function preWorkspace[\s\S]*?<div data-accent="mono"/);

    // TH-2 (AC13): a Custom accent is four root properties set inline on
    // <html>. The Mono wrapper re-declares all four, on dark and on Light, and
    // the accent tokens are composed from them only in the zero-specificity
    // scope block, which re-resolves on the wrapper. So a custom accent on the
    // page root never reaches sign-in, setup or the public pages.
    const blocks = await tokenBlocks();
    const mono = blocks.filter(
      (b) =>
        selectors(b).some((s) => s.endsWith('[data-accent="mono"]')) &&
        declarations(b).has("--accent-h"),
    );
    expect(mono.map((b) => selectors(b))).toEqual([
      [":root", '[data-accent="mono"]'],
      [
        '[data-theme="light"]',
        '[data-theme="light"][data-accent="mono"]',
        '[data-theme="light"] [data-accent="mono"]',
      ],
    ]);
    for (const block of mono) {
      expect([...declarations(block).keys()]).toEqual([...ACCENT_ROOT_PROPERTIES]);
    }
    const composed = onlyBlock(blocks, SCOPES, "--primary");
    expect([...declarations(composed).keys()]).toEqual(ACCENT_TOKENS);
    for (const token of ACCENT_TOKENS) {
      expect({
        token,
        composed: /var\(--accent-h\)\)$/.test(declarations(composed).get(token) ?? ""),
      }).toEqual({
        token,
        composed: token === "--primary-foreground" ? false : true,
      });
    }
    const strays = blocks
      .filter((b) => b !== composed && b.prelude !== "@theme inline")
      .flatMap((b) =>
        ACCENT_TOKENS.filter((t) => declarations(b).has(t)).map((t) => `${t} in "${b.prelude}"`),
      );
    expect(strays).toEqual([]);
    // Custom has no block: it reads the inline properties.
    expect(blocks.some((b) => b.prelude.includes('[data-accent="custom"]'))).toBe(false);
  });
});

describe("tokens.css theme model (TH-1)", () => {
  it("generated theme blocks match the model", async () => {
    // The drift guard: bun run tokens:themes writes this region from
    // lib/theme-model.ts; a hand edit or a model change without a re-run fails.
    const region = readGeneratedRegion(await read("src/styles/tokens.css"));
    expect(region).toBe(themeTokensCss());
  });

  it("composes the surface tokens in one zero-specificity scope block and nowhere else", async () => {
    // A theme block that still set --card would outrank the :where() block and
    // freeze that surface; the composed block is the only place they live.
    const blocks = await tokenBlocks();
    const composed = onlyBlock(blocks, [COMPOSED_SCOPE], "--card");
    expect(COMPOSED_SCOPE).toBe(SCOPES[0]);
    const decls = declarations(composed);
    expect([...decls.keys()]).toEqual(SURFACE_TOKENS);
    for (const token of SURFACE_TOKENS) {
      expect({
        token,
        composed: /^oklch\(.*var\(--tint-h\)\)$/.test(decls.get(token) ?? ""),
      }).toEqual({ token, composed: true });
    }
    const strays = blocks
      .filter((b) => b !== composed && b.prelude !== "@theme inline")
      .flatMap((b) =>
        SURFACE_TOKENS.filter((t) => declarations(b).has(t)).map((t) => `${t} in "${b.prelude}"`),
      );
    expect(strays).toEqual([]);
  });

  it("gives every surface scope the full set of lightness steps", async () => {
    const blocks = (await tokenBlocks()).filter((b) => declarations(b).has("--s-card"));
    expect(blocks.map((b) => selectors(b))).toEqual([
      [":root"],
      ["[data-shade]", '[data-theme="dark"]'],
      ['[data-theme="light"]'],
      ['[data-surface="black"]'],
      ['[data-surface="dark"]'],
      ['[data-surface="light"]'],
    ]);
    for (const b of blocks) expect([...declarations(b).keys()]).toEqual(SURFACE_STEPS);
  });

  it("offers every tint preset as a data-tint scope after the legacy shades", async () => {
    const blocks = (await tokenBlocks()).filter((b) => declarations(b).has("--tint-h"));
    const tintSelectors = blocks.flatMap((b) => selectors(b));
    for (const id of TINT_PRESET_IDS) expect(tintSelectors).toContain(`[data-tint="${id}"]`);
    // Same specificity everywhere, so order decides: a page carrying both a
    // legacy data-shade and a data-tint follows the data-tint.
    const lastLegacy = Math.max(
      ...blocks.map((b, i) => (b.prelude.includes("data-shade") ? i : -1)),
    );
    const firstTint = blocks.findIndex((b) => b.prelude.includes("data-tint"));
    expect(lastLegacy).toBeLessThan(firstTint);
    expect(tintSelectors).not.toContain('[data-tint="custom"]');
  });

  it("keeps data-theme for color-scheme and the foregrounds", async () => {
    const blocks = await tokenBlocks();
    const dark = blocks.find(
      (b) => b.prelude.startsWith(":root,") && declarations(b).has("--foreground"),
    );
    const light = blocks.find(
      (b) => b.prelude === '[data-theme="light"]' && declarations(b).has("--foreground"),
    );
    expect(dark && selectors(dark)).toEqual([":root", '[data-theme="dark"]']);
    expect(light).toBeDefined();
  });
});

describe("tokens.css Light (TH-3)", () => {
  /** An `oklch(l c h)` literal, or a var() to one on :root, from the token sheet. */
  async function lightColors(): Promise<Map<string, Oklch>> {
    const blocks = await tokenBlocks();
    const root = new Map(
      blocks.filter((b) => b.prelude === ":root").flatMap((b) => [...declarations(b)]),
    );
    const light = blocks.find(
      (b) => b.prelude === '[data-theme="light"]' && declarations(b).has("--foreground"),
    );
    const decls = declarations(light as CssBlock);
    const parse = (value: string | undefined): Oklch | null => {
      if (!value) return null;
      const ref = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
      if (ref) return parse(decls.get(ref) ?? root.get(ref));
      const m = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);
      return m ? { l: Number(m[1]), c: Number(m[2]), h: Number(m[3]) } : null;
    };
    const out = new Map<string, Oklch>();
    for (const key of decls.keys()) {
      const color = parse(decls.get(key));
      if (color) out.set(key, color);
    }
    return out;
  }

  it("draws Light text at the model's lightness", async () => {
    const colors = await lightColors();
    for (const token of [
      "--foreground",
      "--card-foreground",
      "--popover-foreground",
      "--accent-foreground",
      "--secondary-foreground",
    ]) {
      expect({ token, l: colors.get(token)?.l }).toEqual({ token, l: SURFACES.light.fg });
    }
  });

  it("status colours read as text on Light, and their fills take white text (AC14)", async () => {
    // On the canvas, panels, menus, wells and hover fill of every tint (5°
    // steps, amounts up to the cap), both contrasts, and on the colour's own
    // 10% wash over the first four: 4.5:1. As a fill: 4.5:1 with
    // its -foreground on top.
    const colors = await lightColors();
    const surfaces = (["standard", "high"] as const).flatMap((contrast) =>
      Array.from({ length: 72 }, (_, i) => i * 5).flatMap((hue) =>
        [0, 0.2, 0.4, TINT_AMOUNT_CAP].map((amount) =>
          resolveSurface("light", { hue, amount }, contrast),
        ),
      ),
    );
    const grounds = surfaces.flatMap((s) =>
      [s.background, s.card, s.popover, s.well].map(oklchToRgb),
    );
    // The hover fill (--accent): a status word on a hovered menu row.
    const fills = surfaces.map((s) => oklchToRgb(s.fill));
    const text = [
      "--success",
      "--warning",
      "--danger",
      "--info",
      "--destructive",
      "--link",
      "--code-keyword",
      "--code-string",
      "--code-number",
    ];
    for (const token of text) {
      const color = colors.get(token);
      expect({ token, found: Boolean(color) }).toEqual({ token, found: true });
      const rgb = oklchToRgb(color as Oklch);
      const worst = Math.min(
        ...grounds.flatMap((g) => [contrastRatio(rgb, g), contrastRatio(rgb, over(rgb, 0.1, g))]),
        ...fills.map((g) => contrastRatio(rgb, g)),
      );
      expect({ token, readable: worst >= 4.5 }).toEqual({ token, readable: true });
    }
    for (const status of ["success", "warning", "danger", "info", "destructive"]) {
      const fill = oklchToRgb(colors.get(`--${status}`) as Oklch);
      const on = oklchToRgb(colors.get(`--${status}-foreground`) as Oklch);
      expect({ status, button: contrastRatio(on, fill) >= 4.5 }).toEqual({ status, button: true });
    }
    // Presence is a dot: 3:1 on the plain canvas and panels.
    const presence = oklchToRgb(colors.get("--presence-reachable") as Oklch);
    const plain = resolveSurface("light", TINT_PRESETS.neutral);
    for (const g of [plain.background, plain.card]) {
      expect(contrastRatio(presence, oklchToRgb(g))).toBeGreaterThanOrEqual(3);
    }
  });

  it("status text keeps 4.5:1 on its own 5–15% wash on every surface (themes call 18)", async () => {
    // A banner, a destructive menu row on focus or a ghost delete button on
    // hover sets a status word on that status's wash. --warning-text and
    // --danger-text are those words; the fills stay --warning and --danger.
    const blocks = await tokenBlocks();
    const root = new Map(
      blocks.filter((b) => b.prelude.startsWith(":root")).flatMap((b) => [...declarations(b)]),
    );
    const parseIn = (decls: Map<string, string>) => {
      const parse = (value: string | undefined): Oklch | null => {
        if (!value) return null;
        const ref = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
        if (ref) return parse(decls.get(ref) ?? root.get(ref));
        const m = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);
        return m ? { l: Number(m[1]), c: Number(m[2]), h: Number(m[3]) } : null;
      };
      return parse;
    };
    const light = await lightColors();
    const dark = parseIn(root);
    const cases = [
      { mode: "dark", ids: ["black", "dark"] as const, color: (t: string) => dark(root.get(t)) },
      { mode: "light", ids: ["light"] as const, color: (t: string) => light.get(t) ?? null },
    ];
    for (const { mode, ids, color } of cases) {
      const grounds = ids.flatMap((id) =>
        (["standard", "high"] as const).flatMap((contrast) =>
          Array.from({ length: 72 }, (_, i) => i * 5).flatMap((hue) =>
            [0, 0.2, 0.4, TINT_AMOUNT_CAP].flatMap((amount) => {
              const s = resolveSurface(id, { hue, amount }, contrast);
              return [s.background, s.card, s.popover, s.well].map(oklchToRgb);
            }),
          ),
        ),
      );
      for (const status of ["warning", "danger"]) {
        const text = color(`--${status}-text`);
        const wash = color(`--${status}`);
        expect({ mode, status, found: Boolean(text && wash) }).toEqual({
          mode,
          status,
          found: true,
        });
        const t = oklchToRgb(text as Oklch);
        const w = oklchToRgb(wash as Oklch);
        const worst = Math.min(
          ...grounds.flatMap((g) =>
            [0, 0.05, 0.1, 0.15].map((alpha) => contrastRatio(t, over(w, alpha, g))),
          ),
        );
        expect({ mode, status, worst: Number(worst.toFixed(2)), ok: worst >= 4.5 }).toMatchObject({
          mode,
          status,
          ok: true,
        });
      }
    }
  });
});

/** The shadow block (§11) for a theme: the one declaring --shadow-xs. */
function onlyShadowBlock(blocks: CssBlock[], firstSelector: string): Map<string, string> {
  const found = blocks.filter(
    (b) => b.prelude.startsWith(firstSelector) && declarations(b).has("--shadow-xs"),
  );
  expect(found.map((b) => b.prelude)).toHaveLength(1);
  return declarations(found[0]);
}
