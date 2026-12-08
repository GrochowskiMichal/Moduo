// The diff budget's calibration (specs/native-visual-parity.md, NV-4): the gallery's text sheet
// (apps/native/crates/gallery/src/text_sheet.rs) drawn by the native app and by Chromium, the
// same lines in the same type roles at the same places, on the same canvas. Layout is identical
// by construction, so what differs is the two engines' text rendering: the noise floor. A
// budget must sit above it and still fail a 1 px shift of a 24 px control (diff.test.ts).
//
//   bun run parity --calibrate     prints the floor and writes .parity/calibration/

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { type Box, BUDGET, compareImages, type Comparison, decodePng, encodePng } from "./diff";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, ".parity/calibration");
const requireFromE2e = createRequire(path.join(ROOT, "e2e/package.json"));

/** The twin of text_sheet.rs: words, roles and geometry. */
const SAMPLES = [
  "Redesign the pricing page",
  "Oct 7 · late  Tomorrow  Mon 14",
  "Inbox  Focus  Upcoming  My tasks 25",
];
/** Each native TextRole as the web app sets it (crates/ui/src/text.rs names the classes). */
const ROLES: Array<[string, string]> = [
  [
    "body",
    "font-family: var(--font-body); font-size: var(--text-base); font-weight: var(--font-weight-regular); line-height: var(--leading-normal);",
  ],
  [
    "chrome",
    "font-family: var(--font-display); font-size: var(--text-base); font-weight: var(--font-weight-medium); line-height: var(--leading-normal);",
  ],
  [
    "mono",
    "font-family: var(--font-mono); font-size: var(--text-sm); font-weight: var(--font-weight-regular); line-height: var(--leading-normal);",
  ],
  [
    "heading",
    "font-family: var(--font-display); font-size: var(--text-2xl); font-weight: var(--font-weight-semibold); line-height: var(--leading-snug);",
  ],
];
const LEFT = 40;
const TOP = 40;
const STEP = 48;
const WINDOW = { width: 1280, height: 840, scale: 2 };

type Face = [family: string, weight: number, file: string];

const requireFromApp = createRequire(path.join(ROOT, "apps/app/package.json"));
/** The faces the web app loads (apps/app/src/global.css), under the names the tokens use. */
const WEB_FACES: Face[] = [
  ["Geist", 400, "@fontsource/geist-sans/files/geist-sans-latin-400-normal.woff2"],
  ["Geist", 500, "@fontsource/geist-sans/files/geist-sans-latin-500-normal.woff2"],
  ["Geist", 600, "@fontsource/geist-sans/files/geist-sans-latin-600-normal.woff2"],
  ["Geist Mono", 400, "@fontsource/geist-mono/files/geist-mono-latin-400-normal.woff2"],
].map(([family, weight, file]) => [family, weight, requireFromApp.resolve(file as string)] as Face);
/** The faces the native app bundles (crates/ui/src/fonts.rs): the same files on both sides. */
const NATIVE_FACES: Face[] = [
  ["Geist", 400, "Geist-Regular.ttf"],
  ["Geist", 500, "Geist-Medium.ttf"],
  ["Geist", 600, "Geist-SemiBold.ttf"],
  ["Geist Mono", 400, "GeistMono-Regular.ttf"],
].map(
  ([family, weight, file]) =>
    [family, weight, path.join(ROOT, "apps/native/assets/fonts", file as string)] as Face,
);

function sheetHtml(fonts: Face[]): string {
  const faces = fonts
    .map(([family, weight, file]) => {
      const data = readFileSync(file).toString("base64");
      const format = file.endsWith(".woff2") ? "woff2" : "truetype";
      return `@font-face { font-family: "${family}"; font-weight: ${weight}; font-style: normal; src: url(data:font/${format};base64,${data}) format("${format}"); }`;
    })
    .join("\n");
  const tokens = readFileSync(path.join(ROOT, "apps/app/src/styles/tokens.css"), "utf8");
  let n = 0;
  const lines = ROLES.flatMap(([role, css]) =>
    SAMPLES.map(
      (words) =>
        `<div data-role="${role}" style="position:absolute; left:${LEFT}px; top:${TOP + n++ * STEP}px; white-space:pre; ${css}">${words}</div>`,
    ),
  ).join("\n");
  return `<!doctype html><html><head><style>${tokens}</style><style>${faces}
html, body { margin: 0; height: 100%; background: var(--background); color: var(--foreground);
  -webkit-font-smoothing: antialiased; }</style></head><body>${lines}</body></html>`;
}

async function webSheet(fonts: Face[]): Promise<Buffer> {
  const { chromium } = requireFromE2e("playwright-core") as typeof import("playwright-core");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: WINDOW.width, height: WINDOW.height },
      deviceScaleFactor: WINDOW.scale,
      colorScheme: "dark",
      reducedMotion: "reduce",
    });
    await page.setContent(sheetHtml(fonts));
    await page.evaluate(() => document.fonts.ready);
    return await page.screenshot({ animations: "disabled", scale: "device" });
  } finally {
    await browser.close();
  }
}

function nativeSheet(binary: string): Buffer {
  const out = path.join(OUT, "native.png");
  const run = Bun.spawnSync([binary], {
    env: { ...process.env, MODUO_TEXT_SHEET: out },
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (run.exitCode !== 0)
    throw new Error(`the gallery's text sheet failed (exit ${run.exitCode}):\n${run.stderr}`);
  return readFileSync(out);
}

export type Calibration = {
  /** The engines alone: Chromium drawing the native app's own Geist files. The noise floor. */
  engines: Comparison;
  /** As the apps ship: Chromium with the web app's Geist files (@fontsource) against native. */
  shipped: Comparison;
};

/** Captures the native sheet and the two web sheets and diffs them over the lines' band. */
export async function calibrate(galleryBinary: string): Promise<Calibration> {
  mkdirSync(OUT, { recursive: true });
  const native = decodePng(nativeSheet(galleryBinary));
  const count = ROLES.length * SAMPLES.length;
  const regions: Record<string, Box> = {
    lines: { x: 0, y: TOP - 8, width: WINDOW.width / 2, height: count * STEP },
  };
  const one = async (name: string, fonts: Face[]) => {
    const web = await webSheet(fonts);
    writeFileSync(path.join(OUT, `web-${name}.png`), web);
    const r = compareImages(decodePng(web), native, { regions, scale: WINDOW.scale });
    writeFileSync(path.join(OUT, `diff-${name}.png`), encodePng(r.diff));
    return r;
  };
  return { engines: await one("engines", NATIVE_FACES), shipped: await one("shipped", WEB_FACES) };
}

export function describeCalibration(c: Calibration): string {
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
  const line = (label: string, r: Comparison) => {
    const x = r.regions[0]!;
    return `${label}: ratio ${pct(x.ratio)} · worst window ${pct(x.tile)} · longest line ${x.run.toFixed(1)} px`;
  };
  return [
    line("engine noise (same Geist files)", c.engines),
    line("as shipped (web @fontsource Geist vs native TTF)", c.shipped),
    `budget: ratio ${pct(BUDGET.ratio)} · window ${pct(BUDGET.tile)} · line ${BUDGET.run} px`,
    `pictures: ${path.relative(ROOT, OUT)}/`,
  ].join("\n");
}

if (import.meta.main) {
  const binary = process.argv[2] ?? path.join(ROOT, "apps/native/target/debug/moduo-gallery");
  console.log(describeCalibration(await calibrate(binary)));
}
