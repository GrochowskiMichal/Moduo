// The parity report (specs/native-visual-parity.md, NV-4): .parity/report/index.html (gitignored)
// with every scene's verdict, its numbers per region, the web and native region boxes, and three
// views of the pair: side by side, an overlay slider and pixelmatch's diff. Plus summary.md, the
// table a block's PR carries as its before/after.

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { type Box, type Budget, type Comparison, encodePng } from "./diff";

export type Verdict = "pass" | "fail" | "web missing" | "native missing";

export type SceneResult = {
  id: string;
  title: string;
  webPng: string;
  nativePng: string;
  verdict: Verdict;
  /** Why a side is missing, or what else went wrong. */
  reason?: string;
  comparison?: Comparison;
  /** Each judged region's box on the web and, where the native app has a findable id, natively. */
  boxes?: Record<string, { web: Box; native: Box | null }>;
  /** Regions the scene names that the web page didn't show (not judged). */
  unboxed?: string[];
};

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const slug = (s: string) => s.replace(/[^a-z0-9-]+/gi, "-");
const fmtBox = (b: Box | null) =>
  b ? `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}×${Math.round(b.height)}` : "–";

/** The row a summary table gives a scene. */
function row(r: SceneResult): [string, string, string, string] {
  const c = r.comparison;
  const worst = c?.worst ? c.regions.find((x) => x.name === c.worst) : undefined;
  return [
    r.id,
    c ? pct(c.overall) : "–",
    worst
      ? `${worst.name} (${pct(worst.ratio)}, window ${pct(worst.tile)}, line ${worst.run.toFixed(0)} px)`
      : "–",
    r.reason ? `${r.verdict}: ${r.reason}` : r.verdict,
  ];
}

export function summaryMarkdown(results: SceneResult[]): string {
  const lines = [
    "| Scene | Overall diff | Worst region | Verdict |",
    "| --- | --- | --- | --- |",
    ...results.map((r) => `| ${row(r).join(" | ")} |`),
  ];
  const count = (v: Verdict) => results.filter((r) => r.verdict === v).length;
  lines.push(
    "",
    `${count("pass")} pass · ${count("fail")} fail · ${count("native missing")} native missing · ${count("web missing")} web missing`,
  );
  return lines.join("\n");
}

function sceneHtml(r: SceneResult, dir: string, rel: string): string {
  const head = `<h2 id="${esc(`${rel}-${r.id}`)}">${esc(r.id)} <span class="v ${slug(r.verdict)}">${esc(r.verdict)}</span></h2>
<p class="t">${esc(r.title)}${r.reason ? ` · ${esc(r.reason)}` : ""}</p>`;
  const name = (side: string) => `${rel}/${slug(r.id)}-${side}.png`;
  const pics: string[] = [];
  const copy = (src: string, side: string) => {
    try {
      copyFileSync(src, path.join(dir, path.basename(name(side))));
      return true;
    } catch {
      return false;
    }
  };
  const hasWeb = copy(r.webPng, "web");
  const hasNative = copy(r.nativePng, "native");
  if (r.comparison)
    writeFileSync(path.join(dir, path.basename(name("diff"))), encodePng(r.comparison.diff));
  if (hasWeb || hasNative)
    pics.push(
      `<div class="pair">${hasWeb ? `<figure><figcaption>Web</figcaption><img src="${name("web")}" loading="lazy"></figure>` : ""}${hasNative ? `<figure><figcaption>Native</figcaption><img src="${name("native")}" loading="lazy"></figure>` : ""}</div>`,
    );
  if (hasWeb && hasNative)
    pics.push(
      `<figure><figcaption>Overlay: drag to wipe from native to web</figcaption><div class="overlay" style="--x:50%"><img src="${name("native")}" loading="lazy"><img class="top" src="${name("web")}" loading="lazy"></div><input type="range" min="0" max="100" value="50" oninput="this.previousElementSibling.style.setProperty('--x', this.value + '%')"></figure>`,
    );
  if (r.comparison)
    pics.push(
      `<figure><figcaption>Diff: red differs, yellow is forgiven antialiasing</figcaption><img src="${name("diff")}" loading="lazy"></figure>`,
    );
  const c = r.comparison;
  const table = c
    ? `<table><tr><th>Region</th><th>Differs</th><th>Worst window</th><th>Longest line</th><th>Web box</th><th>Native box</th><th></th></tr>
${c.regions
  .map(
    (x) =>
      `<tr><td>${x.name}</td><td>${pct(x.ratio)}</td><td>${pct(x.tile)}</td><td>${x.run.toFixed(1)} px</td><td>${fmtBox(r.boxes?.[x.name]?.web ?? null)}</td><td>${fmtBox(r.boxes?.[x.name]?.native ?? null)}</td><td class="${x.pass ? "pass" : "fail"}">${x.pass ? "pass" : "fail"}</td></tr>`,
  )
  .join("\n")}
<tr><td>whole</td><td>${pct(c.overall)}</td><td>${pct(c.tile)}</td><td></td><td></td><td></td><td></td></tr></table>
${r.unboxed?.length ? `<p class="t">Not on the web page, so not judged: ${esc(r.unboxed.join(", "))}</p>` : ""}`
    : "";
  return `<section>${head}${table}${pics.join("\n")}</section>`;
}

const STYLE = `
:root { color-scheme: dark; font: 14px/1.5 system-ui, sans-serif; background: Canvas; color: CanvasText; }
body { margin: 24px; max-width: 1400px; }
table { border-collapse: collapse; margin: 8px 0 16px; }
td, th { border-bottom: 1px solid GrayText; padding: 4px 10px; text-align: left; font-variant-numeric: tabular-nums; }
.v { font-size: 13px; padding: 1px 8px; border: 1px solid GrayText; border-radius: 9px; }
.pass { color: SeaGreen; } .fail, .v.fail { color: Tomato; } .v.web-missing, .v.native-missing { color: Orange; }
.t { color: GrayText; margin: 0 0 8px; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
figure { margin: 8px 0; } figcaption { color: GrayText; font-size: 12px; }
img { width: 100%; display: block; border: 1px solid GrayText; }
.overlay { position: relative; } .overlay .top { position: absolute; inset: 0; clip-path: inset(0 calc(100% - var(--x)) 0 0); }
input[type=range] { width: 100%; }
section { border-top: 1px solid GrayText; padding-top: 8px; margin-top: 24px; }`;

/** Writes the report for every pass; returns its index and the summary of the last pass. */
export function writeReport(
  dir: string,
  passes: Array<{ label: string; results: SceneResult[]; reseeded?: boolean }>,
  opts: { budget: Budget; unstable: string[] },
): { index: string; summary: string } {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const b = opts.budget;
  const parts = passes.map((p) => {
    const rel = slug(p.label);
    const imgDir = path.join(dir, rel);
    mkdirSync(imgDir, { recursive: true });
    const rows = p.results
      .map((r) => {
        const [id, overall, worst, verdict] = row(r);
        return `<tr><td><a href="#${esc(`${rel}-${id}`)}">${esc(id)}</a></td><td>${overall}</td><td>${esc(worst)}</td><td class="${slug(r.verdict)}">${esc(verdict)}</td></tr>`;
      })
      .join("\n");
    const warn = p.reseeded
      ? `<p class="fail">Another checkout reseeded the workspace with a different fixture during this pass: run again.</p>`
      : "";
    return `<h1>Pass ${esc(p.label)}</h1>${warn}
<table><tr><th>Scene</th><th>Overall diff</th><th>Worst region</th><th>Verdict</th></tr>${rows}</table>
${p.results.map((r) => sceneHtml(r, imgDir, rel)).join("\n")}`;
  });
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Moduo parity report</title><style>${STYLE}</style></head><body>
<p class="t">Budget per region: differs ≤ ${pct(b.ratio)} · worst ${b.window} px window ≤ ${pct(b.tile)} · longest line ≤ ${b.run} px · pixelmatch threshold ${b.threshold}, antialiasing forgiven.</p>
${opts.unstable.length ? `<p class="fail">Verdicts changed between runs: ${esc(opts.unstable.join("; "))}</p>` : ""}
${parts.join("\n")}</body></html>`;
  const index = path.join(dir, "index.html");
  writeFileSync(index, html);
  const summary = summaryMarkdown(passes.at(-1)?.results ?? []);
  writeFileSync(path.join(dir, "summary.md"), summary + "\n");
  return { index, summary };
}
