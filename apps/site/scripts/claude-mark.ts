#!/usr/bin/env bun
// The site's logo while the brand masters still hold Maciej's drawing: the Claude mark, derived
// from six construction rules (three sheared squares on a pitch of 35 modules out of 58, sharp
// apexes on the centre line, the tips cut by 10 modules, one corner radius). Oudom 1.4 cuts its
// corners from the same drawing, so the site moves to it together with the font. The app, the
// emails and the native icons keep brand/masters until those are redrawn (brand/README.md).
//
//   bun apps/site/scripts/claude-mark.ts
//
// Writes, from the drawing below and the wordmark in brand/masters/lockup.svg:
//   apps/site/src/assets/brand/{mark,lockup}.svg   what lib/brand.ts draws
//   apps/site/public/{favicon.svg,favicon.ico,favicon-32x32.png,icon-192.png,icon-512.png,apple-touch-icon.png}
//   apps/site/public/press/moduo-{mark,lockup}-{paper,ink}.{svg,png} and the press kit's copies
// and prints the middle stroke in the 1000 box for lib/stroke.ts. Deterministic.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { Resvg } from "@resvg/resvg-js";

import { artworkSvg, fmt, tileSvg } from "../../../scripts/brand/compose";
import { packIco } from "../../../scripts/brand/ico";
import { type Master, parseMaster } from "../../../scripts/brand/masters";
import { CANVAS, INK, PAPER } from "../../../scripts/brand/palette";
import { TILE_RADIUS } from "../../../scripts/brand/spec";

const root = join(dirname(new URL(import.meta.url).pathname), "../../..");

// ── The drawing, in its own 1024 × 768 box ────────────────────────────────
// One bar: x 0 to 464, y 0 to 768, its top tip at the right and its foot at the left. Every bar
// of the mark is this one, 280 apart; the bar is symmetric under a half turn about its centre.
const BAR_W = 464;
const PITCH = 280;
const H = 768;
/** The bar's left side from its obtuse corner up, the 45 degree edge, the acute tip down to its
 *  right side: absolute cubics, read from the derived drawing. */
const HALF: [string, number[]][] = [
  ["M", [0, 415.594]],
  ["C", [0, 408.914, 0, 402.073, 1.321, 395.431]],
  ["C", [2.642, 388.793, 5.257, 382.479, 9.017, 376.851]],
  ["C", [12.779, 371.221, 17.617, 366.383, 22.34, 361.66]],
  ["L", [349.763, 34.237]],
  ["C", [358.251, 25.749, 366.978, 17.022, 377.224, 10.406]],
  ["C", [382.77, 6.825, 390.427, 2.787, 399.458, 0.99]],
  ["C", [402.769, 0.332, 406.137, 0, 409.513, 0]],
  ["C", [426.711, 0, 442.815, 8.608, 452.369, 22.907]],
  ["C", [457.485, 30.563, 460.044, 38.833, 461.433, 45.286]],
  ["C", [464, 57.21, 464, 69.551, 464, 81.556]],
];
const turn = (n: number[]) => n.map((v, i) => (i % 2 === 0 ? BAR_W - v : H - v));
/** The whole bar: the half, its right side down, then the half turned. */
export const BAR: [string, number[]][] = [
  ...HALF,
  ["L", turn([0, 415.594])],
  ...HALF.slice(1).map(([c, n]) => [c, turn(n)] as [string, number[]]),
];
/** The bar's highest point and its lowest, from its left side. */
export const CAP_AT = 409.513;
export const FOOT_AT = BAR_W - CAP_AT;

type Seg = [string, number[]];
const print = (segs: Seg[], f: (x: number, y: number) => [number, number]) =>
  segs
    .map(([c, n]) => {
      const out: number[] = [];
      for (let i = 0; i < n.length; i += 2) out.push(...f(n[i], n[i + 1]));
      return c + out.map(fmt).join(" ");
    })
    .join("") + "Z";
const barAt = (dx: number, f: (x: number, y: number) => [number, number]) =>
  print(BAR, (x, y) => f(x + dx, y));

// ── In the 1000 box: as wide as the old artwork (140 to 860), centred on 500 ──
const K = 720 / 1024;
const box = (x: number, y: number): [number, number] => [140 + K * x, 500 - (K * H) / 2 + K * y];
/** Three bars one pitch apart; where two overlap the even-odd fill opens the window. */
const markD = [0, 1, 2].map((i) => barAt(i * PITCH, box)).join("");

const svg = (viewBox: string, paths: string[], fill = "currentColor") =>
  [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">`,
    ...paths.map(
      (d) => `  <path fill="${fill}" fill-rule="evenodd" clip-rule="evenodd" d="${d}"/>`,
    ),
    "</svg>",
    "",
  ].join("\n");

const mark: Master = parseMaster("mark.svg", svg("0 0 1000 1000", [markD]));

// ── The lockup: Maciej's wordmark and spacing, the mark redrawn in the old mark's place ──
const old = parseMaster("lockup.svg", readFileSync(join(root, "brand/masters/lockup.svg"), "utf8"));
function bounds(d: string): [number, number, number, number] {
  if (/[a-z]/.test(d.replace(/e-?\d/gi, ""))) throw new Error("lockup mark: relative commands");
  const xs: number[] = [];
  const ys: number[] = [];
  // Absolute M/L/C/H/V only: walk the commands so H and V take one number.
  for (const m of d.matchAll(/([MLCHVZ])([^MLCHVZ]*)/g)) {
    const n = (m[2].match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
    if (m[1] === "H") xs.push(...n);
    else if (m[1] === "V") ys.push(...n);
    else {
      for (let i = 0; i < n.length; i += 2) {
        xs.push(n[i]);
        ys.push(n[i + 1]);
      }
    }
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const [ox0, oy0, , oy1] = bounds(old.paths[0].d);
const kl = (oy1 - oy0) / H;
const lockMark = [0, 1, 2]
  .map((i) => barAt(i * PITCH, (x, y) => [ox0 + kl * x, oy0 + kl * y]))
  .join("");
const vb = old.viewBox.map(fmt).join(" ");
const lockup: Master = parseMaster("lockup.svg", svg(vb, [lockMark, old.paths[1].d]));

// ── Files ─────────────────────────────────────────────────────────────────
const written: string[] = [];
function write(rel: string, data: string | Uint8Array) {
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, data);
  written.push(rel);
}
const png = (s: string, width: number) =>
  new Resvg(s, { fitTo: { mode: "width", value: width }, font: { loadSystemFonts: false } })
    .render()
    .asPng();

write("apps/site/src/assets/brand/mark.svg", artworkSvg(mark, "currentColor"));
write("apps/site/src/assets/brand/lockup.svg", artworkSvg(lockup, "currentColor"));

const tile = (radius = TILE_RADIUS) => tileSvg({ mark, background: CANVAS, fill: PAPER, radius });
const tab = tile();
write("apps/site/public/favicon.svg", tab);
write(
  "apps/site/public/favicon.ico",
  packIco([16, 32, 48].map((size) => ({ size, png: png(tab, size) }))),
);
write("apps/site/public/favicon-32x32.png", png(tab, 32));
write("apps/site/public/icon-192.png", png(tab, 192));
write("apps/site/public/icon-512.png", png(tab, 512));
write("apps/site/public/apple-touch-icon.png", png(tile(0), 180));

for (const [m, base, w] of [
  [mark, "mark", 128],
  [lockup, "lockup", 320],
] as const) {
  for (const [tone, fill] of [
    ["paper", PAPER],
    ["ink", INK],
  ] as const) {
    const s = artworkSvg(m, fill);
    write(`apps/site/public/press/moduo-${base}-${tone}.svg`, s);
    write(`apps/site/public/press/moduo-${base}-${tone}.png`, png(s, w * 3));
  }
}

// The middle bar, left side at its place in the 1000 box, for lib/stroke.ts.
console.log(`MARK_STROKE = "${barAt(PITCH, box)}"`);
console.log(
  JSON.stringify({
    x0: 140 + K * PITCH,
    w: K * BAR_W,
    offset: K * PITCH,
    top: box(0, 0)[1],
    bottom: box(0, H)[1],
    capX: K * CAP_AT,
    footX: K * FOOT_AT,
  }),
);
console.log(`claude-mark wrote ${written.length} files`);
