/* ================= the test sheet (A3) ================= */
const clone = (x) => JSON.parse(JSON.stringify(x));
DATA.client = "Northwind";
DATA.hub = [
  { ic: "cal", t: "Northwind check-in", m: "Today 15:30" },
  { ic: "mail", t: "Jonas: the revised scope looks good", m: "09:12" },
  { ic: "chat", t: "#northwind: 2 new messages", m: "10:20" },
  { ic: "check", t: "Send Northwind the revised scope", m: "Today" },
];
const DEMO = clone({ focus: DATA.focus, events: DATA.events, waiting: DATA.waiting, client: DATA.client, hub: DATA.hub });
const WORST = {
  client: "Wydawnictwo Żółta Łódź i Wspólnicy",
  focus: [
    { id: 101, t: "Przygotować prezentację podsumowującą czwarty kwartał dla zarządu", p: "Wydawnictwo Żółta Łódź i Wspólnicy", c: "--t-blue", due: "12 days overdue" },
    { id: 102, t: "Zweiundzwanzigste Überarbeitung der Rahmenvereinbarung prüfen", p: "Rechtsabteilung", c: "--t-amber", due: "Today" },
    { id: 103, t: "Reply", p: "Inbox", c: "--t-green", due: "Today", done: true },
    { id: 104, t: "Ask Ola about the świąteczna kampania brief before Friday's review", p: "Marketing i komunikacja", c: "--t-plum", due: "Tomorrow" },
    { id: 105, t: "Renew", p: "Ops", c: "--t-amber", due: "In 400 days" },
    { id: 106, t: "Sprawdzić faktury", p: "Finanse", c: "--t-amber", due: "Wed 23 Dec" },
    { id: 107, t: "Draft", p: "Growth", c: "--t-green", due: "Mon" },
    { id: 108, t: "Call the printer", p: "Ops", c: "--t-amber", due: "Fri" },
    { id: 109, t: "Plan", p: "Ops", c: "--t-amber", due: "Fri" },
  ],
  events: [
    { s: 9.5, e: 9.75, t: "Standup", w: "Team" },
    { s: 11, e: 12, t: "Warsztaty strategiczne z zespołem Wydawnictwa Żółta Łódź", w: "Biuro przy ulicy Świętokrzyskiej 18, sala konferencyjna B" },
    { s: 13, e: 14, t: "Lunch", w: "" },
    { s: 15.5, e: 16.25, t: "Quarterly business review and renewal negotiation", w: "Microsoft Teams" },
    { s: 17, e: 23.98, t: "Focus", w: "Blocked" },
  ],
  waiting: [
    { who: "KW", name: "Krzysztof Wiśniewski-Szczepańczyk", t: "Podpisana umowa ramowa i aneks numer trzy", d: "128 days" },
    { who: "A", name: "A", t: "OK", d: "1 day" },
    { who: "MŻ", name: "Małgorzata Żółkiewska", t: "Final logo files in every format", d: "14 days" },
    { who: "PR", name: "Printer", t: "Quote", d: "5 days" },
  ],
  hub: [
    { ic: "cal", t: "Warsztaty strategiczne z zespołem Wydawnictwa", m: "Today 11:00" },
    { ic: "mail", t: "Krzysztof: Re: Re: Fwd: umowa ramowa, poprawki prawnika", m: "Yesterday" },
    { ic: "chat", t: "#zolta-lodz: 128 new messages", m: "10:20" },
    { ic: "check", t: "Przygotować prezentację podsumowującą kwartał", m: "12 days overdue" },
  ],
};
function setContent(k) { const src = clone(k === "worst" ? WORST : DEMO); Object.assign(DATA, src); }

/* ---------- axes and the pairwise set ---------- */
const AX = {
  surface: ["dark", "black", "light"],
  tint: ["neutral", "sand", "rust", "olive", "forest", "teal", "slate", "indigo", "plum"],
  contrast: ["standard", "high"],
  accent: ["mono", "blue", "violet", "pink", "red", "amber", "green", "teal"],
  density: ["comfortable", "compact", "dense"],
  radius: ["soft", "sharp", "round"],
  font: ["geist", "inter", "pilat", "cal", "fraunces", "serif", "mono"],
  window: ["1024×700", "1440×900", "2560×1440", "3440×1440"],
  titles: ["on", "off"],
};
const KEYS = Object.keys(AX);
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function pairwise() {
  const rnd = rng(20261208), un = new Set();
  const pk = (i, a, j, b) => `${i}:${a}|${j}:${b}`;
  KEYS.forEach((ki, i) => KEYS.forEach((kj, j) => { if (j > i) AX[ki].forEach((_, a) => AX[kj].forEach((_, b) => un.add(pk(i, a, j, b)))); }));
  const rows = [];
  const gain = (row) => { let g = 0; for (let i = 0; i < KEYS.length; i++) for (let j = i + 1; j < KEYS.length; j++) if (row[i] != null && row[j] != null && un.has(pk(i, row[i], j, row[j]))) g++; return g; };
  while (un.size) {
    let best = null, bestG = -1;
    for (let c = 0; c < 40; c++) {
      const arr = [...un], first = arr[Math.floor(rnd() * Math.min(arr.length, 60))];
      const m = first.split("|").map((p) => p.split(":").map(Number));
      const row = Array(KEYS.length).fill(null); row[m[0][0]] = m[0][1]; row[m[1][0]] = m[1][1];
      const order = KEYS.map((_, i) => i).filter((i) => row[i] == null).sort(() => rnd() - 0.5);
      for (const i of order) { let bv = 0, bg = -1; AX[KEYS[i]].forEach((_, v) => { row[i] = v; const g = gain(row); if (g > bg || (g === bg && rnd() < 0.3)) { bg = g; bv = v; } }); row[i] = bv; }
      const g = gain(row); if (g > bestG) { bestG = g; best = row.slice(); }
    }
    for (let i = 0; i < KEYS.length; i++) for (let j = i + 1; j < KEYS.length; j++) un.delete(pk(i, best[i], j, best[j]));
    rows.push(best);
  }
  return rows.map((r, n) => { const o = { n: n + 1 }; KEYS.forEach((k, i) => { o[k] = AX[k][r[i]]; }); return o; });
}
const SETUPS = [{ n: 0, surface: "dark", tint: "neutral", contrast: "standard", accent: "mono", density: "comfortable", radius: "soft", font: "geist", window: "1440×900", titles: "on" }, ...pairwise()];

/* ---------- the theme model (tokens.css on origin/maciej, TH-1…TH-7) ---------- */
const SURF = {
  black: { bg: 0, card: 0.165, pop: 0.205, line: 0.25, lineH: 0.325, muted: 0.72, mutedH: 0.8, tint: 1, bgTint: 0, panelTint: 1, fg: 0.985 },
  dark: { bg: 0.15, card: 0.2, pop: 0.24, line: 0.285, lineH: 0.36, muted: 0.73, mutedH: 0.8, tint: 1, bgTint: 0.77, panelTint: 1, fg: 0.985 },
  light: { bg: 0.965, card: 1, pop: 1, line: 0.915, lineH: 0.825, muted: 0.45, mutedH: 0.4, tint: 0.35, bgTint: 0.77, panelTint: 0, fg: 0.18 },
};
const TINT = { neutral: [0, 0], sand: [70, 0.0204], rust: [35, 0.0187], olive: [115, 0.0187], forest: [160, 0.0187], teal: [195, 0.0187], slate: [255, 0.017], indigo: [280, 0.0187], plum: [320, 0.0204] };
const ACC = {
  mono: { d: [0.95, 0, 0], l: [0.18, 0, 0] }, blue: { d: [0.7, 0.1687, 245], l: [0.53, 0.1339, 245] }, violet: { d: [0.7, 0.1767, 295], l: [0.53, 0.2, 295] },
  pink: { d: [0.7, 0.2, 350], l: [0.53, 0.2, 350] }, red: { d: [0.7032, 0.1882, 25], l: [0.53, 0.2, 25] }, amber: { d: [0.7832, 0.1654, 75], l: [0.55, 0.13, 75] },
  green: { d: [0.7053, 0.1945, 150], l: [0.53, 0.1464, 150] }, teal: { d: [0.7, 0.1191, 200], l: [0.53, 0.0904, 200] },
};
const DEN = { comfortable: { row: 36, px: 16, py: 10 }, compact: { row: 32, px: 14, py: 8 }, dense: { row: 28, px: 12, py: 6 } };
const RAD = { sharp: 0, soft: 16, round: 24 };
const FONT = {
  geist: '"Geist", "Inter", system-ui, sans-serif', inter: '"Inter", "Geist", system-ui, sans-serif', pilat: '"Pilat Extended", "Inter", system-ui, sans-serif',
  cal: '"Cal Sans", "Inter", system-ui, sans-serif', fraunces: '"Fraunces", "Source Serif 4", Georgia, serif', serif: '"Source Serif Pro", "Source Serif 4", Georgia, serif',
  mono: '"Geist Mono", ui-monospace, Menlo, monospace',
};
const okl = ([l, c, h]) => `oklch(${+l.toFixed(4)} ${+c.toFixed(4)} ${h})`;
function lin([L, C, H]) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => Math.min(1, Math.max(0, v)));
}
const lum = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const U = { radius: "follow", num: "app", content: "demo", show: "all" };

function theme(su) {
  const s = SURF[su.surface], [h, c] = TINT[su.tint], hc = su.contrast === "high" ? 1 : 0;
  const bg = [s.bg, c * s.tint * s.bgTint, h], card = [s.card, c * s.tint * s.panelTint, h], pop = [s.pop, c * s.tint * s.panelTint, h];
  const line = [s.line + hc * (s.lineH - s.line), c * s.tint * 1.2, h], muted = [s.muted + hc * (s.mutedH - s.muted), c * s.tint * 1.3, h];
  const fg = [s.fg, 0, 0], acc = ACC[su.accent][su.surface === "light" ? "l" : "d"], on = [su.surface === "light" ? 0.985 : 0.1, 0, 0];
  const d = DEN[su.density], tileR = U.radius === "own" ? 18 : RAD[su.radius];
  const style = [`--bg:${okl(bg)}`, `--card:${okl(card)}`, `--pop:${okl(pop)}`, `--line:${okl(line)}`, `--fg:${okl(fg)}`, `--muted:${okl(muted)}`, `--accent:${okl(acc)}`, `--on-accent:${okl(on)}`,
    `--row-h:${d.row}px`, `--pad-x:${d.px}px`, `--pad-y:${d.py}px`, `--tile-r:${tileR}px`, `--inner-r:${Math.max(0, tileR - 6)}px`, `--ui:${FONT[su.font]}`].join(";");
  const L = { card: lin(card), bg: lin(bg), fg: lin(fg), muted: lin(muted), acc: lin(acc), on: lin(on) };
  /* subtle-foreground is muted at 86% over the card: browsers blend the gamma-encoded values */
  const enc = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055), dec = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  L.subtle = L.muted.map((v, i) => dec(0.86 * enc(v) + 0.14 * enc(L.card[i])));
  const cr = { text: ratio(L.fg, L.card), muted: ratio(L.muted, L.card), subtle: ratio(L.subtle, L.card), accent: ratio(L.acc, L.card), check: ratio(L.on, L.acc), edge: ratio(L.card, L.bg) };
  return { style, cr };
}
const winWH = (w) => w.split("×").map(Number);
function setGeom(w) { const [W, H] = winWH(w); CW = (W - 32 - 7 * G) / 8; CH = (H - 128 - 3 * G) / 4; }

function homeHtml(w) {
  const [W, H] = winWH(w);
  const top = `<div class="bar top"><div class="ws"><i></i>Ringdove</div><div class="tabs">${["Home", "Tasks", "Calendar", "Notes", "Mail", "Chat", "Contacts"].map((t, i) => `<span class="tab${i ? "" : " on"}">${t}</span>`).join("")}</div><div class="rgt"><span class="ib">${I.plus}</span><span class="ib">${I.search}</span><span class="ib">${I.bell}</span><span class="me"></span></div></div>`;
  const bot = `<div class="bar bot"><div class="pdots"><span class="on"></span><span></span><span></span></div><div></div><span class="edit">Edit</span></div>`;
  const tiles = [
    at(0, 0, 4, 2, todayW(4, 2), 'data-w="Today 4×2" data-kind="list"'),
    at(4, 0, 2, 2, focusW(2, 2), 'data-w="Focus 2×2" data-kind="list"'),
    at(6, 0, 2, 2, faceWidget("clock", "numerals", 2, 2), 'data-w="Clock 2×2"'),
    at(0, 2, 4, 2, hubW(4, 2), 'data-w="Hub 4×2" data-kind="list"'),
    at(4, 2, 2, 2, waitingW(2, 2), 'data-w="Waiting on 2×2" data-kind="list"'),
    at(6, 2, 2, 1, faceWidget("weather", "number", 2, 1), 'data-w="Weather 2×1"'),
    at(6, 3, 1, 1, faceWidget("countdown", "ring", 1, 1), 'data-w="Countdown 1×1"'),
    at(7, 3, 1, 1, shortcutW(), 'data-w="Shortcut 1×1"'),
  ].join("");
  return `<div class="win d-p" style="width:${W}px;height:${H}px">${top}${tiles}${bot}</div>`;
}
function surfWrap(su, inner) {
  const t = theme(su);
  return { html: `<div class="surf" data-surface="${su.surface}" data-mono="off" data-titles="${su.titles}" data-numfont="${U.num === "geist" ? "geist" : "app"}" style="${t.style}">${inner}</div>`, cr: t.cr };
}

/* ---------- checks ---------- */
function checkTile(tile) {
  const tr = tile.getBoundingClientRect(), res = { clip: 0, small: 0, trunc: 0, rows: 0, dead: false };
  if (!tr.width) return res;
  const tol = tr.width / parseFloat(tile.style.width); /* 1 real px, whatever the thumbnail scale */
  let maxB = tr.top;
  tile.querySelectorAll(".w-in *").forEach((el) => {
    const inSvg = el.closest("svg");
    if (inSvg && el.tagName.toLowerCase() === "text") { if (parseFloat(el.getAttribute("font-size") || "12") < 11) res.small++; return; }
    if (inSvg && el.tagName.toLowerCase() !== "svg") return;
    const leaf = el.tagName.toLowerCase() === "svg" || el.children.length === 0 || el.classList.contains("hero");
    if (!leaf) return;
    const r = el.getBoundingClientRect(); if (r.width < 0.5 || r.height < 0.5) return;
    if (r.bottom > tr.bottom + tol || r.right > tr.right + tol) res.clip++;
    maxB = Math.max(maxB, Math.min(r.bottom, tr.bottom));
    if (el.tagName.toLowerCase() !== "svg" && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 11) res.small++;
  });
  tile.querySelectorAll(".t").forEach((t) => { if (!t.getBoundingClientRect().width) return; res.rows++; if (t.scrollWidth > t.clientWidth + 1) res.trunc++; });
  if (tile.dataset.kind === "list" && (tr.bottom - maxB) / tr.height > 0.3) res.dead = true;
  tile.classList.toggle("flag-clip", res.clip > 0);
  tile.classList.toggle("flag-small", res.small > 0);
  return res;
}
function checkScope(root) {
  const out = [];
  root.querySelectorAll(".tile[data-w]").forEach((t) => out.push({ w: t.dataset.w, ...checkTile(t) }));
  return out;
}

/* ---------- render ---------- */
const crIssues = (cr) => {
  const o = [];
  if (cr.text < 4.5) o.push(`text ${cr.text.toFixed(1)}:1`);
  if (cr.muted < 4.5) o.push(`secondary text ${cr.muted.toFixed(1)}:1`);
  if (cr.subtle < 4.5) o.push(`third text level ${cr.subtle.toFixed(1)}:1`);
  if (cr.accent < 3) o.push(`accent on card ${cr.accent.toFixed(1)}:1`);
  if (cr.check < 3) o.push(`tick on accent ${cr.check.toFixed(1)}:1`);
  return o;
};
const capOf = (su) => `<b>#${su.n}</b> ${su.window} <b>${su.surface}</b> ${su.tint} ${su.contrast === "high" ? "high contrast" : ""} accent ${su.accent} <b>${su.density}</b> ${su.radius} corners <b>${su.font}</b> titles ${su.titles}`;
let RESULTS = [];
function fitStage(st, sc, w) { const [W] = winWH(w); const s = st.clientWidth / W, h = sc.firstElementChild ? sc.firstElementChild.offsetHeight : 0; sc.style.transform = `scale(${s})`; sc.style.width = `${W}px`; st.style.height = `${h * s}px`; }

function renderSheet() {
  setContent(U.content);
  const parts = SETUPS.map((su) => { setGeom(su.window); S.titles = su.titles; const { html, cr } = surfWrap(su, homeHtml(su.window)); su.cr = cr; return `<div class="card" role="button" tabindex="0" data-n="${su.n}"><div class="thumb"><div class="scaler">${html}</div></div><div class="cap">${capOf(su)}</div><div class="badges"></div></div>`; });
  $("#sheet").innerHTML = parts.join("");
  S.titles = "on";
}
function fitThumbs() {
  document.querySelectorAll("#sheet .card").forEach((c) => {
    const su = SETUPS[+c.dataset.n], [W, H] = winWH(su.window), th = c.querySelector(".thumb"), sc = th.querySelector(".scaler"), s = th.clientWidth / W;
    sc.style.width = `${W}px`; sc.style.transform = `scale(${s})`; th.style.height = `${H * s}px`;
  });
}
function runChecks() {
  RESULTS = SETUPS.map((su) => {
    const card = document.querySelector(`#sheet .card[data-n="${su.n}"]`), tiles = checkScope(card), crI = crIssues(su.cr);
    const clip = tiles.filter((t) => t.clip), small = tiles.filter((t) => t.small), dead = tiles.filter((t) => t.dead), trunc = tiles.reduce((a, t) => a + t.trunc, 0), rows = tiles.reduce((a, t) => a + t.rows, 0);
    const b = [];
    clip.forEach((t) => b.push(`<span class="bdg clip">${t.w} cut off</span>`));
    small.forEach((t) => b.push(`<span class="bdg small">${t.w} under 11 px</span>`));
    crI.forEach((x) => b.push(`<span class="bdg clip">${x}</span>`));
    dead.forEach((t) => b.push(`<span class="bdg">${t.w} empty space</span>`));
    if (rows) b.push(`<span class="bdg">${trunc} of ${rows} titles truncated</span>`);
    if (!clip.length && !small.length && !crI.length) b.unshift('<span class="bdg ok">nothing cut off or too small</span>');
    card.querySelector(".badges").innerHTML = b.join("");
    const bad = clip.length || small.length || crI.length;
    card.hidden = U.show === "flagged" && !bad;
    return { su, tiles, crI, bad };
  });
  renderSummary();
}
function renderSummary() {
  const n = RESULTS.length, byW = {}, byAxis = {};
  RESULTS.forEach((r) => {
    r.tiles.forEach((t) => { const o = (byW[t.w] = byW[t.w] || { clip: 0, small: 0, dead: 0, trunc: 0, rows: 0 }); if (t.clip) o.clip++; if (t.small) o.small++; if (t.dead) o.dead++; o.trunc += t.trunc; o.rows += t.rows; });
    KEYS.forEach((k) => { const key = `${k}=${r.su[k]}`, o = (byAxis[key] = byAxis[key] || { n: 0, clip: 0 }); o.n++; if (r.tiles.some((t) => t.clip)) o.clip++; });
  });
  const clipped = RESULTS.filter((r) => r.tiles.some((t) => t.clip)).length, crBad = RESULTS.filter((r) => r.crI.length).length;
  const wRows = Object.entries(byW).sort((a, b) => b[1].clip - a[1].clip).map(([w, o]) => `<tr><td>${w}</td><td class="n">${o.clip}</td><td class="n">${o.small}</td><td class="n">${o.dead}</td><td class="n">${o.rows ? Math.round((100 * o.trunc) / o.rows) + "%" : ""}</td></tr>`).join("");
  const aRows = Object.entries(byAxis).filter(([, o]) => o.clip).sort((a, b) => b[1].clip / b[1].n - a[1].clip / a[1].n).slice(0, 14).map(([k, o]) => `<tr><td>${k.replace("=", ": ")}</td><td class="n">${o.clip} of ${o.n}</td></tr>`).join("");
  const crRows = RESULTS.filter((r) => r.crI.length).map((r) => `<tr><td>#${r.su.n} ${r.su.surface} ${r.su.tint} ${r.su.accent}${r.su.contrast === "high" ? " high" : ""}</td><td>${r.crI.join(", ")}</td></tr>`).join("");
  $("#summary").innerHTML = `<div class="note"><h3>Overall</h3><p><b>${n}</b> setups (the default first, then ${n - 1} that cover every pair of settings). <b>${clipped}</b> have at least one widget whose content is cut off. <b>${crBad}</b> have a contrast problem.</p><p>Content: ${U.content === "worst" ? "worst case (long Polish and German names, 128-day waits, an event that runs to midnight)" : "the demo data"}. Corners: ${U.radius === "own" ? "Paper's own 18 px" : "follow the radius setting"}. Big numbers: ${U.num === "geist" ? "always Geist" : "follow the app font"}.</p></div>
  <div class="note"><h3>By widget</h3><table><thead><tr><th>Widget</th><th>Cut off</th><th>Under 11 px</th><th>Empty space</th><th>Titles truncated</th></tr></thead><tbody>${wRows}</tbody></table></div>
  <div class="note"><h3>Settings that break most often</h3><table><thead><tr><th>Setting</th><th>Setups with a cut-off widget</th></tr></thead><tbody>${aRows || "<tr><td>None</td><td></td></tr>"}</tbody></table></div>
  <div class="note"><h3>Contrast</h3>${crRows ? `<table><tbody>${crRows}</tbody></table>` : "<p>Every setup passes: text 4.5:1, the accent and the tick 3:1.</p>"}</div>`;
}
function inspect(n) {
  const su = SETUPS[n];
  setContent(U.content); setGeom(su.window); S.titles = su.titles;
  const { html } = surfWrap(su, homeHtml(su.window));
  S.titles = "on";
  $("#scInsp").innerHTML = html; $("#inspCap").innerHTML = capOf(su);
  fitStage($("#stInsp"), $("#scInsp"), su.window);
  requestAnimationFrame(() => {
    const t = checkScope($("#scInsp")).filter((x) => x.clip || x.small || x.dead);
    $("#inspList").innerHTML = t.length ? t.map((x) => `<b>${x.w}</b>: ${[x.clip ? `${x.clip} element${x.clip > 1 ? "s" : ""} cut off` : "", x.small ? `${x.small} text${x.small > 1 ? "s" : ""} under 11 px` : "", x.dead ? "more than 30% empty" : ""].filter(Boolean).join(", ")}`).join("<br>") : "Nothing flagged.";
  });
}

/* ---------- sizes strip ---------- */
const SIZE_SET = [
  ["Focus", 1, 1, () => focusW(1, 1)], ["Focus", 2, 1, () => focusW(2, 1)], ["Focus", 2, 2, () => focusW(2, 2)], ["Focus", 4, 2, () => focusW(4, 2)],
  ["Today", 4, 2, () => todayW(4, 2)], ["Hub", 4, 2, () => hubW(4, 2)], ["Waiting on", 2, 2, () => waitingW(2, 2)], ["Waiting on, empty", 2, 2, () => waitingW(2, 2, { empty: true })],
  ["Clock numerals", 1, 1, () => faceWidget("clock", "numerals", 1, 1)], ["Clock numerals", 2, 2, () => faceWidget("clock", "numerals", 2, 2)], ["Clock dial", 1, 1, () => faceWidget("clock", "dial", 1, 1)], ["Clock dial", 2, 2, () => faceWidget("clock", "dial", 2, 2)],
  ["Clock world", 2, 1, () => faceWidget("clock", "world", 2, 1)], ["Clock day", 2, 1, () => faceWidget("clock", "day", 2, 1)],
  ["Weather number", 1, 1, () => faceWidget("weather", "number", 1, 1)], ["Weather number", 2, 1, () => faceWidget("weather", "number", 2, 1)], ["Weather hours", 2, 1, () => faceWidget("weather", "chart", 2, 1)], ["Weather sky", 2, 1, () => faceWidget("weather", "sky", 2, 1)],
  ["Countdown number", 1, 1, () => faceWidget("countdown", "number", 1, 1)], ["Countdown ring", 1, 1, () => faceWidget("countdown", "ring", 1, 1)], ["Countdown days", 1, 1, () => faceWidget("countdown", "dots", 1, 1)], ["Shortcut", 1, 1, () => shortcutW()],
];
function sizesHtml(w) {
  const [W] = winWH(w); setGeom(w);
  let x = 16, y = 16, rowH = 0, out = "";
  SIZE_SET.forEach(([name, c, r, fn]) => {
    const tw = wpx(c), thh = hpx(r);
    if (x + tw > W - 16) { x = 16; y += rowH + 34; rowH = 0; }
    out += atXY(x, y, c, r, fn()).replace('class="tile"', `class="tile" data-w="${name} ${c}×${r}"`) + `<span class="facelab" style="left:${x}px;top:${y + thh + 6}px"><b>${name}</b> ${c}×${r}</span>`;
    x += tw + 8; rowH = Math.max(rowH, thh);
  });
  return `<div class="win d-p" style="width:${W}px;height:${y + rowH + 40}px">${out}</div>`;
}
function renderSizes() {
  setContent(U.content);
  const base = SETUPS[0];
  $("#sizes").innerHTML = AX.window.map((w, i) => `<h3 class="kv" style="margin:14px 0 6px"><b>${w}</b>: a cell is ${Math.round((winWH(w)[0] - 88) / 8)}×${Math.round((winWH(w)[1] - 152) / 4)} px</h3><div class="stage" id="stS${i}"><div class="scaler" id="scS${i}">${surfWrap({ ...base, window: w }, sizesHtml(w)).html}</div></div><div class="kv" id="sumS${i}"></div>`).join("");
  AX.window.forEach((w, i) => fitStage($("#stS" + i), $("#scS" + i), w));
  requestAnimationFrame(() => AX.window.forEach((w, i) => {
    const t = checkScope($("#scS" + i)).filter((x) => x.clip || x.small);
    $("#sumS" + i).innerHTML = t.length ? `Flagged: ${t.map((x) => `<b>${x.w}</b> (${[x.clip ? "cut off" : "", x.small ? "under 11 px" : ""].filter(Boolean).join(", ")})`).join(", ")}.` : "Nothing cut off or too small.";
  }));
}

/* ---------- controls ---------- */
function seg2(id, key, opts) {
  const el = $("#" + id);
  el.innerHTML = opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${U[key] === v}">${l}</button>`).join("");
  el.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; U[key] = b.dataset.v; el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)); key === "show" ? runChecks() : all(); });
}
seg2("segRadius", "radius", [["follow", "Follow the setting"], ["own", "Paper's own 18 px"]]);
seg2("segNum", "num", [["app", "Follow the app font"], ["geist", "Always Geist"]]);
seg2("segContent", "content", [["demo", "Demo"], ["worst", "Worst case"]]);
seg2("segShow", "show", [["all", "All setups"], ["flagged", "Only flagged"]]);
$("#sheet").addEventListener("click", (e) => { const c = e.target.closest(".card"); if (!c) return; inspect(+c.dataset.n); $("#stInsp").scrollIntoView({ behavior: "smooth", block: "center" }); });

const FAMS = ["Geist", "Geist Mono", "Fraunces", "Inter", "Source Serif 4", "Cal Sans"];
const fontsReady = Promise.all(FAMS.flatMap((f) => [document.fonts.load(`400 16px "${f}"`), document.fonts.load(`200 64px "${f}"`)])).catch(() => {}).then(() => document.fonts.ready);
function all() {
  renderSheet(); fitThumbs(); renderSizes(); inspect(0);
  requestAnimationFrame(() => requestAnimationFrame(runChecks));
}
fontsReady.then(all);
window.addEventListener("resize", () => { fitThumbs(); AX.window.forEach((w, i) => fitStage($("#stS" + i), $("#scS" + i), w)); const c = $("#scInsp .win"); if (c) fitStage($("#stInsp"), $("#scInsp"), `${parseInt(c.style.width, 10)}×${parseInt(c.style.height, 10)}`); });
window.__sheet = { SETUPS, get RESULTS() { return RESULTS; }, U, all };
