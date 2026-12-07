#!/usr/bin/env bun
// `bun scripts/themes/contact-sheet.ts` — the TH-7 review grid (specs/themes.md,
// AC14): the anchor-page pictures `scripts/agent/e2e.sh --project=themes`
// left in .themes/, laid out pages × surfaces, one sheet per contrast, saved as
// .design/themes/screenshots/th-7-grid-<contrast>.jpg. It reads report.json
// (one per look) too and marks a cell with failing findings (red) or faint text
// (amber); a page or look without a report from this run shows as missing.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { chromium } from "@playwright/test";

const ROOT = path.resolve(import.meta.dir, "../..");
const SHOTS = path.join(ROOT, ".themes");
const OUT = path.join(ROOT, ".design/themes/screenshots");
const PAGES = [
  "home",
  "tasks",
  "notes",
  "calendar",
  "email",
  "contacts",
  "chat",
  "settings",
  "settings-access",
  "settings-billing",
];
const SURFACES = ["black", "dark", "light"];
const CONTRASTS = ["standard", "high"];
const CELL = 560;

type Cell = { failing: unknown[]; faint: unknown[]; skipped: unknown[] };
/** Each look's own report (the spec writes .themes/<look>/report.json); null when the look never ran. */
function lookReport(look: string): Record<string, Cell> | null {
  const file = path.join(SHOTS, look, "report.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, Cell>) : null;
}

function sheet(contrast: string): string {
  const reports = Object.fromEntries(SURFACES.map((s) => [s, lookReport(`${s}-${contrast}`)]));
  const head = SURFACES.map(
    (s) =>
      `<th>${s}${reports[s] ? "" : ' <span class="stale">no report: not from this run</span>'}</th>`,
  ).join("");
  const rows = PAGES.map((p) => {
    const cells = SURFACES.map((s) => {
      const file = path.join(SHOTS, `${s}-${contrast}`, `${p}.png`);
      const cell = reports[s]?.[p];
      const n = cell?.failing.length ?? 0;
      const faint = cell?.faint.length ?? 0;
      const flag =
        (n ? `<span class="flag">${n} failing</span>` : "") +
        (faint ? `<span class="flag faint">${faint} faint (3–4.5:1)</span>` : "") +
        (cell?.skipped.length
          ? `<span class="flag skipped">${cell.skipped.length} unmeasured: check by eye</span>`
          : "");
      return existsSync(file) && cell
        ? `<td><img src="file://${file}">${flag}</td>`
        : `<td class="missing">missing</td>`;
    }).join("");
    return `<tr><th class="row">${p}</th>${cells}</tr>`;
  }).join("");
  return `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:16px;background:#777;font:600 15px system-ui;color:#fff}
    h1{font-size:18px;margin:0 0 12px}
    table{border-collapse:separate;border-spacing:8px}
    th{text-transform:capitalize;text-align:left}
    th.row{writing-mode:vertical-rl;transform:rotate(180deg);text-align:center}
    td{position:relative;padding:0;vertical-align:top}
    img{display:block;width:${CELL}px;border-radius:4px}
    .flag{position:absolute;top:6px;right:6px;background:#c0392b;padding:2px 6px;border-radius:4px;font-size:12px}
    .flag.faint{top:auto;bottom:6px;background:#8a6d00}
    .flag.skipped{top:auto;right:auto;left:6px;bottom:6px;background:#555}
    .stale{background:#c0392b;padding:2px 6px;border-radius:4px;font-size:12px;text-transform:none}
    .missing{width:${CELL}px;height:${Math.round((CELL * 900) / 1440)}px;background:#444;text-align:center}
  </style><h1>Moduo anchor pages, ${contrast} contrast (TH-7)</h1>
  <table><tr><th></th>${head}</tr>${rows}</table>`;
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 1000 } });
for (const contrast of CONTRASTS) {
  // A file page, so the file:// pictures load.
  const html = path.join(SHOTS, `sheet-${contrast}.html`);
  writeFileSync(html, sheet(contrast));
  await page.goto(`file://${html}`, { waitUntil: "load" });
  const out = path.join(OUT, `th-7-grid-${contrast}.jpg`);
  await page.screenshot({ path: out, fullPage: true, type: "jpeg", quality: 72 });
  console.log(out);
}
await browser.close();
