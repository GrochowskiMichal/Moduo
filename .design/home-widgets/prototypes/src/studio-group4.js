/* ==========================================================================
   Group 4: extras and faces (H58 a). Inlined into widget-studio.html between
   the G4JS markers by src/inline-group1.py, after groups 1 to 3, whose helpers
   it uses (tile, room, fitRows, foot, btn, keep, snap, STEPS, zq, ill1,
   renderAt, frameHTML, homeBehind, check, keepCheck, noteHTML, pdot, PROJ,
   tRow, QUEUE, glab, avP). Names here are all g4-prefixed or new.
   The sample day is group 1's: Monday 14 December, 10:40, Warsaw.
   ========================================================================== */

/* icons and drawings: refuse to overwrite a key another group owns */
const G4ICON = {
  g4cloud: '<path d="M17.5 19H8a5 5 0 1 1 1.6-9.74A6 6 0 0 1 21 12.5 3.5 3.5 0 0 1 17.5 19Z"/>',
  g4sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  g4rain: '<path d="M17.5 15H8a5 5 0 1 1 1.6-9.74A6 6 0 0 1 21 8.5 3.5 3.5 0 0 1 17.5 15Z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
  g4moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  g4drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z"/>',
  g4cup: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>',
  g4wave: '<path d="M2 12c2.5-5 4.5-5 7 0s4.5 5 7 0 4.5-5 6 0"/>',
  g4wave2: '<path d="M2 9c2.5-4 4.5-4 7 0s4.5 4 7 0 4.5-4 6 0M2 15c2.5-4 4.5-4 7 0s4.5 4 7 0 4.5-4 6 0"/>',
  g4fire: '<path d="M12 21a6 6 0 0 0 6-6c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-3-2 2-3 4-3 7a6 6 0 0 0 6 6Z"/>',
  g4grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  g4enter: '<path d="M20 5v7a3 3 0 0 1-3 3H5M9 11l-4 4 4 4"/>',
  g4up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  g4dl: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  g4brush: '<path d="M18 3l3 3-9 9-3-3 9-9ZM9 12l-4 4a2.5 2.5 0 0 0 3 3l4-4"/>',
  g4dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
};
const G4ILL = {
  g4wxSet: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M62 50H30a12 12 0 1 1 3.8-23.4A15 15 0 0 1 62 33a8.5 8.5 0 0 1 0 17Z"/></g><circle cx="72" cy="56" r="11" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="M72 51v10M67 56h10" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round"/>',
  g4wxErr: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M62 50H30a12 12 0 1 1 3.8-23.4A15 15 0 0 1 62 33a8.5 8.5 0 0 1 0 17Z"/></g><path d="M40 58l4-4m8 4 4-4" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round"/>',
  g4cdSet: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="16" y="14" width="52" height="46" rx="4"/><path d="M16 26h52M30 8v10M54 8v10M28 38h6M40 38h6M52 38h6M28 48h6"/></g><circle cx="72" cy="56" r="11" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="M72 51v10M67 56h10" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round"/>',
  g4timeNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M14 60h68M22 60V48M34 60V40M46 60V52M58 60V44M70 60V56"/></g><circle cx="70" cy="20" r="10" fill="none" stroke="var(--il2)" stroke-width="1.25"/><path d="M70 14v6l4 2" fill="none" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round"/>',
  g4soundNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round"><path d="M16 24h44M16 38h44M16 52h44"/><circle cx="30" cy="24" r="3.5" fill="var(--tile)"/><circle cx="46" cy="38" r="3.5" fill="var(--tile)"/><circle cx="24" cy="52" r="3.5" fill="var(--tile)"/></g><path d="M68 30c3 3 3 13 0 16M74 25c5 6 5 20 0 26" fill="none" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round"/>',
  g4scNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="12" y="12" width="30" height="22" rx="4"/><rect x="48" y="12" width="30" height="22" rx="4"/><rect x="12" y="40" width="30" height="22" rx="4"/></g><rect x="48" y="40" width="30" height="22" rx="4" fill="none" stroke="var(--il2)" stroke-width="1.25" stroke-dasharray="3 3"/>',
  g4habNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="20" cy="22" r="6"/><circle cx="20" cy="42" r="6"/><path d="M34 22h40M34 42h30"/></g><path d="M14 58h12M20 52v12" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round"/>',
  g4allSet: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M20 22h40M20 34h40M20 46h26"/><circle cx="13" cy="22" r="2.5"/><circle cx="13" cy="34" r="2.5"/><circle cx="13" cy="46" r="2.5"/></g><circle cx="68" cy="52" r="12" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="m63 52 3.5 3.5L73 49" fill="none" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
};
window.__g4keys = Object.keys(G4ICON).filter((k) => k in I).concat(Object.keys(G4ILL).filter((k) => k in ILL1)); /* must stay empty */
for (const k of Object.keys(G4ICON)) if (!(k in I)) I[k] = G4ICON[k];
for (const k of Object.keys(G4ILL)) if (!(k in ILL1)) ILL1[k] = G4ILL[k];

/* ===================== face fonts (H49) and weights (H50) ===================== */
/* [key, name, family, italic, [Light, Regular, Bold], letter-spacing in em] */
const FACEF = [
  ["app", "App font", '"Geist", "Inter", system-ui, sans-serif', false, [250, 400, 700], -0.04],
  ["geist", "Geist", '"Geist", system-ui, sans-serif', false, [250, 400, 700], -0.04],
  ["fraunces", "Fraunces italic", '"Fraunces", Georgia, serif', true, [300, 400, 700], -0.02],
  ["shoulders", "Big Shoulders", '"Big Shoulders Display", "Geist", sans-serif', false, [300, 400, 700], 0],
  ["nunito", "Nunito", '"Nunito", system-ui, sans-serif', false, [300, 400, 700], -0.02],
  ["mono", "Geist Mono", '"Geist Mono", ui-monospace, monospace', false, [300, 400, 700], -0.04],
  ["bodoni", "Bodoni Moda", '"Bodoni Moda", Georgia, serif', false, [400, 500, 700], -0.02],
  ["space", "Space Grotesk", '"Space Grotesk", system-ui, sans-serif', false, [300, 400, 700], -0.03],
  ["unbounded", "Unbounded", '"Unbounded", system-ui, sans-serif', false, [250, 400, 700], -0.03],
];
const WTS = [["light", "Light"], ["regular", "Regular"], ["bold", "Bold"]];
const G4 = { w: "clock", face: {}, all: true, font: "app", wt: "light", mono: false };
function ff(o = {}) {
  const k = o.font || G4.font, wt = o.wt || G4.wt;
  const f = FACEF.find((x) => x[0] === k) || FACEF[0];
  return { key: k, fam: f[2], it: f[3], w: f[4][{ light: 0, regular: 1, bold: 2 }[wt]], ls: f[5], name: f[1] };
}
const fstyle = (f, px) => `font-family:${f.fam.replace(/"/g, "'")};font-weight:${f.w};${f.it ? "font-style:italic;" : ""}letter-spacing:${f.ls}em;font-size:${px}px`;
/* measure with the real font, tabular digits and letter-spacing, as drawn; the studio waits for the face fonts, then redraws */
const TWC = new Map();
let TWS = null;
function tW(text, f, px) {
  const k = `${f.fam}|${f.w}|${f.it}|${f.ls}|${px}|${text}|${document.fonts.status}`;
  if (TWC.has(k)) return TWC.get(k);
  if (!TWS) { TWS = document.createElement("span"); TWS.style.cssText = "position:absolute;left:-99999px;top:0;white-space:nowrap;font-variant-numeric:tabular-nums;line-height:1"; document.body.appendChild(TWS); }
  TWS.style.fontFamily = f.fam; TWS.style.fontWeight = f.w; TWS.style.fontStyle = f.it ? "italic" : "normal"; TWS.style.letterSpacing = f.ls + "em"; TWS.style.fontSize = px + "px";
  TWS.textContent = String(text);
  const w = TWS.getBoundingClientRect().width + 2;
  TWC.set(k, w);
  return w;
}
/* the largest of the five steps that fits; 0 if even 32 doesn't */
function fitBig(text, f, wmax, hmax) {
  for (const s of [...STEPS].reverse()) if (tW(text, f, s) <= wmax && s <= hmax) return SNAPON ? s : s;
  return 0;
}
const big = (text, f, px, extra = "") => `<span class="fdg" style="${fstyle(f, px)};${extra}">${keep(esc(String(text)))}</span>`;
/* row-sized numbers inside a face keep the face's font (H45) */
const fnum = (text, f, px, extra = "") => `<span class="fnum" style="font-family:${f.fam.replace(/"/g, "'")};${f.it ? "font-style:italic;" : ""}font-size:${px}px;${extra}">${keep(esc(String(text)))}</span>`;

/* ===================== the sky (H32 b) ===================== */
const SUN = { rise: mins("07:39"), set: mins("15:24") };
const hmTxt = (m) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, "0")}:${String((((m % 1440) + 1440) % 1440) % 60).padStart(2, "0")}`;
function band(W, H, now, rise, set, o = {}) {
  const x = (m) => (m / 1440) * W, dusk = 45;
  const r = Math.min(H / 2, 6);
  const id = "b" + Math.round(W) + "_" + Math.round(H) + "_" + now + "_" + rise;
  const labs = o.labels ? [0, 6, 12, 18].map((h) => `<text x="${x(h * 60) + (h ? 0 : 1)}" y="${H + 15}" font-size="11" fill="var(--subtle)" font-family="Geist" text-anchor="${h ? "middle" : "start"}">${String(h).padStart(2, "0")}</text>`).join("") : "";
  return `<svg class="g4band" width="${W}" height="${H + (o.labels ? 18 : 0)}" viewBox="0 0 ${W} ${H + (o.labels ? 18 : 0)}" aria-hidden="true"><defs><clipPath id="${id}"><rect width="${W}" height="${H}" rx="${r}"/></clipPath></defs><g clip-path="url(#${id})"><rect width="${W}" height="${H}" fill="var(--sky-n)"/><rect x="${x(rise - dusk)}" width="${x(dusk)}" height="${H}" fill="var(--sky-k)"/><rect x="${x(rise)}" width="${x(set - rise)}" height="${H}" fill="var(--sky-d)"/><rect x="${x(set)}" width="${x(dusk)}" height="${H}" fill="var(--sky-k)"/></g><line x1="${x(now)}" x2="${x(now)}" y1="-3" y2="${H + 3}" stroke="var(--ring)" stroke-width="2"/>${labs}</svg>`;
}

/* ===================== W44 Clock ===================== */
const ZONES = [["Warsaw", 0, "Here", mins("07:39"), mins("15:24")], ["London", -60, "1 h behind", mins("08:03"), mins("15:52")], ["New York", -360, "6 h behind", mins("07:14"), mins("16:30")], ["Tokyo", 480, "8 h ahead", mins("06:43"), mins("16:30")]];
function faceTile(name, tw, th, body, o = {}) {
  return tile(name, tw, th, body, { noTitle: true, cls: "g4f" + (o.mono || G4.mono ? " mono" : ""), bodyStyle: "flex-direction:column;gap:0" });
}
function clockW(tw, th, o = {}) {
  const face = o.face || "numerals", f = ff(o), r = room(tw, th, { noTitle: true });
  const now = o.now ?? NOW, t = hmTxt(now), [hh, mm] = t.split(":");
  const dLong = "Monday 14 December", dShort = "Mon 14 Dec";
  if (face === "numerals") {
    const capH = 22, c = [];
    const date = (w) => (tW(dLong, ff({ font: "app", wt: "regular" }), 13) <= w ? dLong : dShort);
    c.push(["line", 1, fitBig(t, f, r.W, r.H - capH)], ["stack", 1, fitBig("00", f, r.W, (r.H - capH) / 2)], ["line", 0, fitBig(t, f, r.W, r.H)], ["stack", 0, fitBig("00", f, r.W, r.H / 2)]);
    const tall = r.H >= r.W * 0.75;
    const best = c.reduce((a, b) => (b[2] > a[2] || (b[2] === a[2] && tall && b[0] === "stack" && b[1] >= a[1]) ? b : a));
    const [lay, withDate, s] = best;
    const num = lay === "stack" ? `<div style="display:grid;gap:0">${big(hh, f, s)}${big(mm, f, s)}</div>` : big(t, f, s);
    const cap = withDate ? `<span class="fcap">${keep(date(r.W))}</span>` : "";
    const body = `<div class="g4face" style="justify-content:${lay === "stack" ? "space-between" : "center"};gap:8px">${num}${cap}</div>`;
    return { html: faceTile("Clock", tw, th, body, o), layout: `Numerals, ${lay === "stack" ? "hours over minutes" : "one line"} at ${s} px${withDate ? ", with the date" : ""}` };
  }
  if (face === "dial") {
    const wide = r.W > r.H * 1.6;
    const D = Math.floor(wide ? Math.min(r.H, r.W * 0.5) : Math.min(r.W, r.H - (r.H - Math.min(r.W, r.H) >= 24 ? 24 : 0)));
    const dial = dialSvg(D, now, f);
    if (wide) {
      const big2 = r.W - D - 24 >= 120;
      const right = `<div class="g4face" style="justify-content:center;gap:4px;min-width:0">${fnum(t, f, 20, "font-weight:" + Math.max(f.w, 300))}<span class="fcap">${keep(r.W - D - 24 >= 150 ? dLong : dShort)}</span><span class="fcap s">${esc("Warsaw")}</span></div>`;
      return { html: faceTile("Clock", tw, th, `<div style="display:flex;gap:24px;align-items:center;flex:1;min-height:0">${dial}${big2 ? right : ""}</div>`, o), layout: `Dial at ${D} px${big2 ? ", the time and date beside it" : ""}` };
    }
    const lab = r.H - D >= 24 ? `<span class="fcap s" style="text-align:center">${esc(r.W >= 160 ? "Warsaw, " + dShort : "Warsaw")}</span>` : "";
    return { html: faceTile("Clock", tw, th, `<div class="g4face" style="align-items:center;justify-content:center;gap:6px">${dial}${lab}</div>`, o), layout: `Dial at ${D} px${lab ? ", the place under it" : ""}` };
  }
  if (face === "day") {
    const after = now > SUN.set, sun = after ? `Sunrise ${hmTxt(SUN.rise)}` : now < SUN.rise ? `Sunrise ${hmTxt(SUN.rise)}` : `Sunset ${hmTxt(SUN.set)}`;
    const labels = r.W >= 200 && r.H >= 120;
    const bh = r.H >= 220 ? 28 : r.H >= 130 ? 18 : 12;
    const s = fitBig(t, f, r.W, r.H - bh - (labels ? 18 : 0) - 22 - 14);
    const body = `<div class="g4face" style="justify-content:space-between;gap:10px"><div style="display:grid;gap:6px">${s ? big(t, f, s) : fnum(t, f, 24)}<span class="fcap">${keep(esc(sun))}</span></div>${band(r.W, bh, now, SUN.rise, SUN.set, { labels })}</div>`;
    return { html: faceTile("Clock", tw, th, body, o), layout: `Day: the time at ${s || 24} px over today's light, now as a line` };
  }
  /* world: up to four zones, each its own day */
  const two = r.W < 160;
  const n = Math.max(1, Math.min(o.size === "2x2" || r.H >= 230 ? 4 : r.W >= 200 ? 3 : 2, two ? Math.floor(r.H / 52) : Math.floor(r.H / 34)));
  const zs = ZONES.slice(0, n);
  const rowH = Math.floor(r.H / n);
  const tsz = rowH >= 64 ? snap(Math.min(rowH * 0.5, 64)) : 20;
  const rows = zs.map(([city, off, rel, rise, set]) => {
    const lt = now + off;
    if (two) return `<div style="display:grid;gap:2px"><span class="fcap${off ? " s" : ""}">${esc(city)}</span>${fnum(hmTxt(lt), f, 20, "font-weight:" + (off ? f.w : Math.max(f.w, 400)))}</div>`;
    const bw = Math.max(40, Math.min(r.W * 0.34, 260));
    return `<div class="g4zone" style="height:${rowH}px"><span style="display:grid;gap:2px;min-width:0"><span class="fz${off ? "" : " on"}">${esc(city)}</span>${rowH >= 52 ? `<span class="fcap s">${esc(rel)}</span>` : ""}</span>${r.W >= 260 ? band(bw, 6, ((lt % 1440) + 1440) % 1440, rise, set) : ""}${fnum(hmTxt(lt), f, tsz, "font-weight:" + (off ? f.w : Math.max(f.w, 400)) + ";text-align:right")}</div>`;
  }).join("");
  return { html: faceTile("Clock", tw, th, `<div class="g4face" style="justify-content:${two ? "space-between" : "center"}">${rows}</div>`, o), layout: `World: ${n} zones${r.W >= 260 ? ", each with its own day and night" : ""}` };
}
function dialSvg(D, now, f) {
  const R = D / 2, cx = R, cy = R, h = (now / 60) % 12, m = now % 60;
  const p = (a, rr) => [cx + rr * Math.sin(a), cy - rr * Math.cos(a)];
  let t = `<circle cx="${cx}" cy="${cy}" r="${R - 1}" fill="none" stroke="var(--line)" stroke-width="1"/>`;
  const minor = D >= 140;
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * 2 * Math.PI, hour = i % 5 === 0, q = i % 15 === 0;
    if (!hour && !minor) continue;
    const [x1, y1] = p(a, R - 5), [x2, y2] = p(a, R - 5 - (q ? D * 0.07 : hour ? D * 0.045 : D * 0.02));
    t += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${hour ? "var(--fg)" : "var(--subtle)"}" stroke-width="${q ? 2.2 : hour ? 1.6 : 1}" stroke-linecap="round" opacity="${hour ? 1 : 0.6}"/>`;
  }
  if (D >= 200) [[12, 0], [3, 0.25], [6, 0.5], [9, 0.75]].forEach(([n, k]) => { const [x, y] = p(k * 2 * Math.PI, R - D * 0.16); t += `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="${Math.round(D * 0.075)}" fill="var(--muted)" style="font-family:${f.fam.replace(/"/g, "'")};font-weight:${f.w};${f.it ? "font-style:italic" : ""}">${n}</text>`; });
  const [hx, hy] = p((h / 12) * 2 * Math.PI, R * 0.5), [mx, my] = p((m / 60) * 2 * Math.PI, R * 0.76);
  t += `<line x1="${cx}" y1="${cy}" x2="${hx}" y2="${hy}" stroke="var(--fg)" stroke-width="${Math.max(3, D * 0.026)}" stroke-linecap="round"/><line x1="${cx}" y1="${cy}" x2="${mx}" y2="${my}" stroke="var(--fg)" stroke-width="${Math.max(2, D * 0.016)}" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="${Math.max(3, D * 0.024)}" fill="var(--fg)"/><circle cx="${cx}" cy="${cy}" r="${Math.max(1.2, D * 0.009)}" fill="var(--tile)"/>`;
  return `<svg class="g4dial" width="${D}" height="${D}" viewBox="0 0 ${D} ${D}" aria-label="${hmTxt(now)}">${t}</svg>`;
}

/* ===================== W45 Weather ===================== */
const WX = { c: 4, word: "Cloudy", hi: 6, lo: 1, city: "Warsaw", next: "Rain from 19:00", ic: "g4cloud", hourly: [4, 4, 5, 5, 6, 6, 5, 4, 3, 3, 2, 2, 1] };
const degT = (c, o) => `${o.fahr ? Math.round(c * 1.8 + 32) : c}°`;
function weatherW(tw, th, o = {}) {
  const face = o.face || "number", f = ff(o), r = room(tw, th, { noTitle: true }), now = o.now ?? NOW;
  if (o.st === "unset") return { html: faceTile("Weather", tw, th, zq("g4wxSet", "Pick a place", tw, th, r.W >= 160 ? `<div style="margin-top:10px">${btn("Set up", "", true)}</div>` : ""), o), layout: "Not set up yet" };
  if (o.st === "error") return { html: faceTile("Weather", tw, th, zq("g4wxErr", "Couldn't load the weather", tw, th, r.W >= 160 ? `<div style="margin-top:10px">${btn("Try again", "refresh", true)}</div>` : ""), o), layout: "Never loaded: it says so, with Try again" };
  const stale = o.st === "stale" ? `<span class="fcap s g3web">${svg("off")}${keep(r.W >= 170 ? "Offline, from 08:40" : "08:40")}</span>` : "";
  const night = now > SUN.set + 45 || now < SUN.rise - 45;
  const ic = night && WX.ic === "g4sun" ? "g4moon" : WX.ic;
  if (face === "number") {
    const wide = r.W >= 300;
    const capLines = wide ? 1 : r.H >= 150 ? 3 : r.H >= 120 ? 2 : 1;
    const s = fitBig(degT(WX.c, o), f, wide ? r.W * 0.45 : r.W - 30, r.H - capLines * 20 - 8);
    const lines = [WX.word, `High ${degT(WX.hi, o)}, low ${degT(WX.lo, o)}`, WX.city];
    if (wide) {
      const right = `<div class="col" style="justify-content:center;gap:3px;min-width:0;flex:1"><span class="g4wic">${svg(ic)}</span><span class="fz on">${esc(WX.word)}</span><span class="fcap">${keep(lines[1])}</span><span class="fcap s">${esc(r.H >= 120 ? WX.next : WX.city)}</span>${stale}</div>`;
      return { html: faceTile("Weather", tw, th, `<div style="display:flex;gap:24px;align-items:center;flex:1;min-height:0"><div class="col" style="justify-content:center;gap:6px">${big(degT(WX.c, o), f, s)}<span class="fcap">${esc(WX.city)}</span></div>${right}</div>`, o), layout: `Number at ${s} px; the sky in words beside it` };
    }
    const shown = stale ? lines.slice(0, Math.max(1, capLines - 1)) : lines.slice(0, capLines);
    return { html: faceTile("Weather", tw, th, `<div class="g4face" style="justify-content:space-between"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">${big(degT(WX.c, o), f, s)}<span class="g4wic">${svg(ic)}</span></div><div style="display:grid;gap:2px">${shown.map((l, i) => `<span class="fcap${i ? " s" : ""}">${keep(esc(l))}</span>`).join("")}${stale}</div></div>`, o), layout: `Number at ${s} px; ${shown.length} lines under it` };
  }
  if (face === "sky") {
    const top = 26, H = Math.max(40, r.H - top - (r.W >= 180 ? 16 : 0));
    const W = r.W, k = Math.min(1, Math.max(0, (now - SUN.rise) / (SUN.set - SUN.rise)));
    const cx = W / 2, rx = W / 2 - 8, ry = Math.max(16, H - 20), base = H - 6;
    const up = now >= SUN.rise && now <= SUN.set;
    const sx = cx - rx * Math.cos(Math.PI * k), sy = base - ry * Math.sin(Math.PI * k);
    const lab = r.W >= 180 ? `<div style="display:flex;justify-content:space-between" class="fcap s">${keep("Sunrise " + hmTxt(SUN.rise))}${keep("Sunset " + hmTxt(SUN.set))}</div>` : "";
    const sky = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="M${cx - rx},${base} A${rx},${ry} 0 0 1 ${cx + rx},${base} Z" fill="${up ? "var(--sky-d)" : "var(--sky-n)"}" opacity="0.7"/><path d="M${cx - rx},${base} A${rx},${ry} 0 0 1 ${cx + rx},${base}" fill="none" stroke="var(--subtle)" stroke-width="1.25" stroke-dasharray="3 4"/><line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="var(--line)"/>${up ? `<circle cx="${sx}" cy="${sy}" r="7" fill="var(--fg)"/><circle cx="${sx}" cy="${sy}" r="11" fill="none" stroke="var(--fg)" stroke-opacity="0.25"/>` : ""}</svg>`;
    const head = `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;height:${top}px">${fnum(degT(WX.c, o), f, 22, "font-weight:" + Math.max(f.w, 300))}<span class="fcap">${esc(up ? WX.word : now > SUN.set ? "After sunset" : "Before sunrise")}</span></div>`;
    return { html: faceTile("Weather", tw, th, `<div class="g4face" style="justify-content:space-between">${head}${sky}${stale || lab}</div>`, o), layout: `Sky: the sun's arc from sunrise to sunset, ${up ? "the sun where it is now" : "the sun below the horizon"}` };
  }
  /* chart: the next hours as a line */
  const n = r.W >= 200 ? 13 : 7, hr = WX.hourly.slice(0, n).map((c) => (o.fahr ? Math.round(c * 1.8 + 32) : c));
  const top = 26, labs = r.H >= 110, H = r.H - top - (labs ? 16 : 0) - (stale ? 20 : 0), W = r.W;
  const mn = Math.min(...hr) - 1, mx = Math.max(...hr) + 1;
  const px = (i) => 4 + (i / (n - 1)) * (W - 8), py = (v) => 14 + (1 - (v - mn) / (mx - mn)) * (H - 22);
  const path = hr.map((v, i) => `${i ? "L" : "M"}${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(" ");
  const ticks = (n === 13 ? [0, 4, 8, 12] : [0, 3, 6]).map((i) => `<text x="${px(i)}" y="${H + 14}" text-anchor="${i ? (i === n - 1 ? "end" : "middle") : "start"}" font-size="11" fill="var(--subtle)" font-family="Geist">${String(10 + i).padStart(2, "0")}</text>${H >= 60 ? `<text x="${px(i)}" y="${py(hr[i]) - 6}" text-anchor="${i ? (i === n - 1 ? "end" : "middle") : "start"}" font-size="11" fill="var(--muted)" font-family="Geist">${hr[i]}°</text>` : ""}`).join("");
  const svgc = `<svg width="${W}" height="${H + (labs ? 16 : 0)}" viewBox="0 0 ${W} ${H + (labs ? 16 : 0)}" aria-hidden="true"><path d="${path}" fill="none" stroke="var(--fg)" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${px(0)}" cy="${py(hr[0])}" r="3.5" fill="var(--fg)"/>${labs ? ticks : ""}</svg>`;
  const head = `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;height:${top}px">${fnum(degT(WX.c, o), f, 22, "font-weight:" + Math.max(f.w, 300))}<span class="fcap">${esc(r.W >= 180 ? `Next ${n - 1} hours` : `${n - 1} h`)}</span></div>`;
  return { html: faceTile("Weather", tw, th, `<div class="g4face" style="justify-content:space-between">${head}${svgc}${stale}</div>`, o), layout: `Chart: the next ${n - 1} hours as a line` };
}

/* ===================== W46 Countdown ===================== */
const CD = { what: "Lisbon trip", long: "Sunday 27 December", short: "Sun 27 Dec", days: 13, total: 30 };
function countW(tw, th, o = {}) {
  const face = o.face || "number", f = ff(o), r = room(tw, th, { noTitle: true });
  if (o.st === "unset") return { html: faceTile("Countdown", tw, th, zq("g4cdSet", "Count down to a date or an item", tw, th, r.W >= 160 ? `<div style="margin-top:10px">${btn("Set up", "", true)}</div>` : ""), o), layout: "Not set up yet" };
  const item = o.st === "item", today = o.st === "today", past = o.st === "past";
  const what = item ? "Northwind launch" : CD.what;
  const n = item ? 4 : today ? 0 : past ? 2 : CD.days;
  const when = item ? (r.W >= 300 ? "Friday 18 December, in Calendar" : "Fri 18 Dec") : r.W >= 300 ? CD.long : CD.short;
  const lab = `<span class="fz on" style="display:flex;gap:6px;align-items:center;min-width:0">${item ? `<span class="ni" style="margin:0">${svg("ev")}</span>` : ""}<span style="overflow:hidden;text-overflow:ellipsis">${esc(what)}</span></span>`;
  if (today || past) {
    const word = today ? "Today" : `${n} days ago`;
    const s = fitBig(today ? "Today" : "2", f, r.W, r.H - 50);
    const body = today
      ? `<div class="g4face" style="justify-content:space-between">${lab}<div style="display:grid;gap:4px">${s ? big("Today", f, s) : fnum("Today", f, 24)}<span class="fcap">${keep(esc(when))}</span></div></div>`
      : `<div class="g4face" style="justify-content:space-between">${lab}<div style="display:grid;gap:6px"><span class="fz">${keep("Passed " + (r.W >= 200 ? "2 days ago" : "Sat"))}</span>${r.W >= 200 && r.H >= 120 ? `<div style="display:flex;gap:8px">${btn("Count up", "", true)}${btn("Remove", "", true)}</div>` : ""}</div></div>`;
    return { html: faceTile("Countdown", tw, th, body, o), layout: today ? `The day itself: Today at ${s} px` : "Passed: it says so quietly, and offers Count up or Remove (H77 a)" };
  }
  if (face === "since") {
    const ps = o.sinceWhat === "past", num = ps ? "2" : "20";
    const s = fitBig(num, f, r.W, r.H - 64);
    const txt = ps ? "days since Lisbon trip" : r.W >= 300 ? "days since you last spoke with Brightline" : "days since you spoke with Brightline";
    return { html: faceTile("Countdown", tw, th, `<div class="g4face" style="justify-content:space-between"><span class="cap0">Since</span><div style="display:grid;gap:4px">${big(num, f, s)}<span class="fcap c2">${esc(txt)}</span></div></div>`, o), layout: `Since: counts up, ${s} px` };
  }
  if (face === "days") {
    const capH = 44, gw = r.W, gh = r.H - capH - 8, total = CD.total;
    let best = { p: 0 };
    for (let cols = 5; cols <= total; cols++) { const rows = Math.ceil(total / cols); const p = Math.min(gw / cols, gh / rows); if (p > best.p) best = { p, cols, rows }; }
    const p = Math.min(best.p, 26), d = Math.max(4, p * 0.62);
    let dots = "";
    for (let i = 0; i < total; i++) { const c = i % best.cols, rr = Math.floor(i / best.cols), done = i < total - n, t = i === total - n; dots += `<circle cx="${c * p + p / 2}" cy="${rr * p + p / 2}" r="${(t ? d * 0.62 : d / 2) - 0.6}" fill="${done ? "color-mix(in oklab, var(--fg) 32%, transparent)" : t ? "var(--fg)" : "none"}" stroke="${done || t ? "none" : "var(--muted)"}" stroke-width="1.2"/>`; }
    const grid = `<svg width="${best.cols * p}" height="${best.rows * p}" aria-hidden="true">${dots}</svg>`;
    return { html: faceTile("Countdown", tw, th, `<div class="g4face" style="justify-content:space-between;gap:8px">${grid}<div style="display:grid;gap:2px"><span style="display:flex;align-items:baseline;gap:6px">${fnum(n, f, 20, "font-weight:" + Math.max(f.w, 400))}<span class="fcap">days to</span></span><span class="fcap s">${esc(what)}</span></div></div>`, o), layout: `Days: one dot a day since it was set, ${best.cols} across` };
  }
  if (face === "ring") {
    const wide = r.W > r.H * 1.6;
    const D = Math.floor(wide ? r.H : Math.min(r.W, r.H - (r.H - Math.min(r.W, r.H) >= 22 ? 22 : 0)));
    const sw = Math.max(4, D * 0.05), R = D / 2 - sw / 2, C = 2 * Math.PI * R, k = (CD.total - n) / CD.total;
    const s = fitBig(String(n), f, D * 0.62, D * 0.42);
    const ring = `<div style="position:relative;width:${D}px;height:${D}px;flex:none"><svg width="${D}" height="${D}" aria-hidden="true"><circle cx="${D / 2}" cy="${D / 2}" r="${R}" fill="none" stroke="color-mix(in oklab, var(--fg) 14%, transparent)" stroke-width="${sw}"/><circle cx="${D / 2}" cy="${D / 2}" r="${R}" fill="none" stroke="var(--fg)" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${C * k} ${C}" transform="rotate(-90 ${D / 2} ${D / 2})"/></svg><div style="position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:2px">${s ? big(n, f, s) : fnum(n, f, 22)}${D >= 110 ? `<span class="fcap s">days</span>` : ""}</div></div>`;
    if (wide) return { html: faceTile("Countdown", tw, th, `<div style="display:flex;gap:20px;align-items:center;flex:1;min-height:0">${ring}<div class="col" style="gap:4px;min-width:0">${lab}<span class="fcap">${keep(esc(when))}</span></div></div>`, o), layout: `Ring at ${D} px: the time gone since it was set` };
    return { html: faceTile("Countdown", tw, th, `<div class="g4face" style="align-items:center;justify-content:center;gap:6px">${ring}${r.H - D >= 22 ? `<span class="fcap" style="max-width:100%">${esc(what)}</span>` : ""}</div>`, o), layout: `Ring at ${D} px` };
  }
  /* number (default) */
  const wide = r.W >= 300;
  if (wide) {
    const s = fitBig(String(n), f, r.W * 0.42, r.H);
    const room2 = r.W - tW(String(n), f, s) - 24, app = ff({ font: "app", wt: "regular" });
    const whenT = [(n === 1 ? "day" : "days") + ", " + when, (n === 1 ? "day" : "days") + ", " + (item ? "Fri 18 Dec" : CD.short), n === 1 ? "day" : "days"].find((x) => tW(x, app, 12) <= room2) || "days";
    return { html: faceTile("Countdown", tw, th, `<div style="display:flex;gap:24px;align-items:center;flex:1;min-height:0">${big(n, f, s)}<div class="col" style="gap:4px;min-width:0">${lab}<span class="fcap">${keep(esc(whenT))}</span></div></div>`, o), layout: `Number at ${s} px; what and when beside it` };
  }
  const s = fitBig(String(n), f, r.W, r.H - 48);
  return { html: faceTile("Countdown", tw, th, `<div class="g4face" style="justify-content:space-between">${lab}<div style="display:grid;gap:4px">${big(n, f, s)}<span class="fcap">${keep(esc(r.H >= 150 ? "days, " + CD.short : "days"))}</span></div></div>`, o), layout: `Number at ${s} px` };
}

/* ===================== W11 Time ===================== */
const TPROJ = [["Northwind", 760], ["Acme", 490], ["Moduo", 330], ["Operations", 200], ["Admin", 100]];
const TDAYS = [["Tue", 420], ["Wed", 480], ["Thu", 450], ["Fri", 420], ["Sat", 0], ["Sun", 30], ["Mon", 80]];
const hmin = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? " " + (m % 60) + "m" : ""}` : `${m}m`);
function timeW(tw, th, o = {}) {
  const r = room(tw, th), week = o.week ? "This week" : "Last 7 days";
  const days = o.week ? TDAYS.slice(6) : TDAYS, proj = o.week ? [["Northwind", 50], ["Operations", 30]] : TPROJ;
  const tot = proj.reduce((a, p) => a + p[1], 0);
  if (o.st === "none") return { html: tile("Time", tw, th, zq("g4timeNone", "Nothing tracked yet", tw, th, r.W >= 200 ? `<div class="cap2" style="margin-top:6px">Start a timer on any task</div>` : ""), { right: `<span class="ttr">${esc(week)}</span>` }), layout: "Nothing tracked" };
  const H = Math.floor(tot / 60), M = tot % 60;
  const unit = (s) => `<span class="g4u" style="font-size:${Math.max(13, Math.round(s * 0.3))}px">h${M ? ` ${M}m` : ""}</span>`;
  const fitT = (w, h) => { for (const s of [...STEPS].reverse()) { const uw = tW(M ? `h ${M}m` : "h", ff({ font: "app", wt: "regular" }), Math.max(13, Math.round(s * 0.3))); if (tW(String(H), ff({ font: "app", wt: "light" }), s) + uw + 12 <= w && s <= h) return s; } return 32; };
  const total = (s) => `<div class="g4tot"><span class="dg" style="font-size:${s}px">${keep(String(H))}</span>${keep(unit(s))}</div>`;
  const running = o.running ? `<div class="mr" style="height:34px;align-items:center"><span class="lv cap0" style="flex:none">${keep("0:42")}</span><span class="tt1">Send Northwind the revised scope</span></div>` : "";
  const bar = (w) => `<div class="g4pbar" style="width:${w}px">${proj.map((p) => `<i style="flex:${p[1]};--h:${PROJ[p[0]] ?? 0}"></i>`).join("")}</div>`;
  const prow = (p) => `<div class="mr" style="height:30px;align-items:center;gap:10px">${pdot(p[0])}<span class="tt1">${esc(p[0])}</span><span class="tw">${keep(hmin(p[1]))}</span></div>`;
  if (tw < 200) {
    const s = fitT(r.W, r.H - 22 - 24);
    return { html: tile("Time", tw, th, `<div class="col" style="flex:1;justify-content:space-between"><span class="cap0">${keep(week)}</span>${total(s)}</div>`, { right: "" }), layout: `The total at ${s} px` };
  }
  if (r.H < 200) {
    /* 2×1: the total on the left, the projects as rows on the right (or a bar when narrow) */
    const lw = Math.min(r.W * 0.42, 300);
    const s = fitT(r.W >= 330 ? lw : r.W, r.W >= 330 ? r.H - 22 : r.H - 22 - 26);
    const left = `<div class="col" style="flex:none;justify-content:center;gap:6px">${total(s)}<span class="cap2">${keep(week)}</span></div>`;
    if (r.W < 330) return { html: tile("Time", tw, th, `<div class="col" style="flex:1;justify-content:space-between">${total(s)}<div style="display:grid;gap:8px">${bar(r.W)}<span class="cap2" style="display:flex;gap:6px;align-items:center">${pdot(proj[0][0])}${esc(proj[0][0])} ${keep(hmin(proj[0][1]))}</span></div></div>`, { right: "" }), layout: `The total at ${s} px, the projects as one bar` };
    const f = fitRows(proj.length, r.H, [[1, 30]], 24);
    const right = `<div class="col" style="flex:1;justify-content:center;min-width:0">${proj.slice(0, f.shown).map(prow).join("")}${f.more ? `<div class="g3more">${f.more} more projects</div>` : ""}</div>`;
    return { html: tile("Time", tw, th, left + right, { bodyStyle: "gap:28px" }), layout: `The total at ${s} px; ${f.shown} projects beside it` };
  }
  /* 2×2 and up: the total, the days as bars, then the projects */
  const s = fitT(r.W, Math.min(88, r.H * 0.26));
  const bh = Math.min(90, Math.max(46, r.H * 0.22)), mx = Math.max(...days.map((d) => d[1]), 60);
  const dbars = `<div class="g4days" style="height:${bh + 18}px">${days.map((d, i) => `<span><i style="height:${Math.max(d[1] ? 3 : 0, (d[1] / mx) * bh)}px" class="${i === days.length - 1 ? "on" : ""}${d[1] ? "" : " z"}"></i><b>${esc(d[0])}</b></span>`).join("")}</div>`;
  const left = r.H - s - 18 - bh - 18 - 32;
  const f = fitRows(proj.length, left, [[1, 30]], 24);
  return { html: tile("Time", tw, th, `<div class="col" style="flex:1">${running}${total(s)}<div style="margin-top:16px">${dbars}</div><div class="col" style="margin-top:12px">${proj.slice(0, f.shown).map(prow).join("")}${f.more ? `<div class="g3more">${f.more} more projects</div>` : ""}</div></div>`, { right: `<span class="ttr">${esc(week)}</span>` }), layout: `The total at ${s} px, ${days.length} days as bars, ${f.shown} projects` };
}

/* ===================== W12 Soundspace ===================== */
const MIX = { name: "Rainy study", sounds: [["Rain on window", 62, "g4drop"], ["Café murmur", 36, "g4cup"], ["Fireplace", 28, "g4fire"], ["Brown noise", 20, "g4wave"], ["Alpha 10 Hz", 14, "g4wave2"]] };
function sndRow(x, W, view) {
  const sl = W >= 280 ? Math.min(220, W * 0.42) : 0;
  return `<div class="mr g4snd" style="height:34px;align-items:center;gap:10px"><span class="ni">${svg(x[2])}</span><span class="tt1">${esc(x[0])}</span>${sl ? `<span class="g4sl${view ? " ro" : ""}" style="width:${sl}px"><i style="width:${x[1]}%"></i>${view ? "" : `<b style="left:${x[1]}%"></b>`}</span>` : `<span class="tw">${keep(x[1] + "%")}</span>`}</div>`;
}
function soundW(tw, th, o = {}) {
  const r = room(tw, th), view = o.st === "view", playing = o.st !== "paused" && o.st !== "view";
  if (o.st === "none") return { html: tile("Soundspace", tw, th, zq("g4soundNone", "Nothing in the mix yet", tw, th, r.W >= 200 ? `<div style="display:flex;gap:8px;margin-top:10px;justify-content:center">${btn("Rainy study", "", true)}${btn("Add a sound", "plus", true)}</div>` : "")), layout: "Nothing in the mix yet: two ways in" };
  const head = `<div class="g4sh"><span class="ib g4pp${playing ? " on" : ""}">${svg(playing ? "pause" : "play")}</span><span style="display:grid;min-width:0;flex:1"><span class="g4mx">${esc(MIX.name)}</span><span class="cap2" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${keep(view ? "View only" : playing ? (r.W >= 260 ? "Playing, stops at 12:10" : "Playing") : "Paused")}</span></span></div>`;
  const f = fitRows(MIX.sounds.length, r.H - 48 - (r.H >= 260 && !view ? 36 : 0), [[1, 34]], 24);
  const rows = MIX.sounds.slice(0, f.shown).map((x) => sndRow(x, r.W, view)).join("");
  const add = r.H >= 260 && !view ? `<div class="xadd" style="margin:0 -8px">${svg("plus")}<span>Add a sound</span></div>` : "";
  const left = r.H - 48 - 6 - f.shown * 34 - (add ? 36 : 0);
  const mixes = !f.more && left >= 76 && r.W >= 240 ? `<div class="col" style="margin-top:auto;gap:8px">${glab("Mixes")}<div style="display:flex;gap:8px;flex-wrap:wrap">${["Rainy study", "Cabin night", "City at 2am"].map((m, i) => `<span class="g4mxc${i ? "" : " on"}">${esc(m)}</span>`).join("")}</div></div>` : "";
  return { html: tile("Soundspace", tw, th, `<div class="col" style="flex:1">${head}<div class="col" style="margin-top:6px">${rows}${f.more ? `<div class="g3more">${f.more} more sounds</div>` : ""}</div>${add}${mixes}</div>`), layout: `${playing ? "Playing" : view ? "View only" : "Paused"}; ${f.shown} of ${MIX.sounds.length} sounds${r.W >= 280 ? " with their level" : ", level as a number"}` };
}

/* ===================== W31 Quick capture ===================== */
function captureW(tw, th, o = {}) {
  const r = room(tw, th, { noTitle: true }), st = o.st || "";
  const where = st === "scope" ? "Northwind" : "Inbox";
  if (tw < 200) {
    const view = st === "view";
    return { html: tile("Quick capture", tw, th, `<div class="g4cap1${view ? " ro" : ""}"><span class="g4cplus">${svg("plus")}</span><span class="g4cl">${esc(view ? "View only" : "Capture")}</span>${r.H >= 110 && !view ? `<span class="cap2">${keep("To " + where)}</span>` : ""}</div>`, { noTitle: true }), layout: "A button: it opens the capture bar (H14)" };
  }
  const txt = st === "typing" ? "Call Paulina about the workshop contract tomorrow" : "";
  const ph = st === "view" ? "View only" : "Capture a task";
  const line = st === "added" ? `<span class="g4ok">${svg("check")}${keep("Added to Inbox")}</span><span class="g4undo">Undo</span>` : st === "offline" ? `<span class="g3web cap2">${svg("off")}${keep("Offline, it syncs later")}</span>` : st === "view" ? `<span class="cap2">You can look, not add</span>` : `<span class="cap2" style="display:flex;align-items:center;gap:6px">${st === "scope" ? avP("Northwind") : ""}${keep("To " + where)}</span>`;
  const send = st === "view" ? "" : `<span class="g4kb">${r.W >= 300 ? `<span class="g4k">${svg("g4enter")}</span>` : ""}<span class="ib${txt ? " on" : ""}">${svg("g4up")}</span></span>`;
  const body = `<div class="g4fld${st === "view" ? " ro" : ""}${txt ? " on" : ""}"><span class="${txt ? "g4tx" : "g4ph"}">${esc(txt || ph)}</span><div class="g4fb">${line}<span style="flex:1"></span>${send}</div></div>`;
  return { html: tile("Quick capture", tw, th, body, { noTitle: true }), layout: { typing: "Typing: Enter adds it", added: "Just added, with Undo", offline: "Offline: it keeps it and syncs later", scope: "On Northwind's page: it adds there (H6 b)", view: "View only" }[st] || "The field; Enter adds to Inbox" };
}

/* ===================== W38 Shortcuts ===================== */
const SC = [["timer", "Focus on the revised scope"], ["plus", "New Northwind task"], ["building", "Northwind"], ["link", "Booking link"], ["list", "Invoices to send"], ["note", "Q1 hiring plan"], ["hash", "#northwind"], ["globe", "moduo.app"]];
function shortcutsW(tw, th, o = {}) {
  const r = room(tw, th, { noTitle: true }), items = o.rows || SC;
  if (!items.length) return { html: tile("Shortcuts", tw, th, zq("g4scNone", "No shortcuts yet", tw, th, r.W >= 200 ? `<div style="margin-top:10px">${btn("Add one", "plus", true)}</div>` : ""), { noTitle: true }), layout: "None yet" };
  const [cw, ch] = sz(o.size || "2x2");
  const max = cw * ch === 1 ? 1 : cw * ch === 2 ? 4 : 8;
  const n = Math.min(max, items.length);
  /* the grid follows the tile's shape: as square cells as the count allows */
  let best = { s: -1 };
  for (let cols = 1; cols <= n; cols++) { const rows = Math.ceil(n / cols); if (rows * cols - n >= cols) continue; const w = (r.W - (cols - 1) * 8) / cols, h = (r.H - (rows - 1) * 8) / rows; const sc = Math.min(w, h * 1.8) - (rows * cols - n) * 4; if (h >= 40 && sc > best.s) best = { s: sc, cols, rows, w, h }; }
  if (best.s < 0) { const cols = 2, rows = Math.ceil(n / 2); best = { cols, rows, w: (r.W - 8) / 2, h: (r.H - (rows - 1) * 8) / rows }; }
  const one = n === 1;
  const cell = (x, i) => { const tall = best.h >= 84 && best.w < 260, bare = !tall && !one && best.w < 130; return `<span class="g4sc${o.hover === i ? " hov" : ""}${tall || one ? " v" : ""}" style="height:${Math.floor(best.h)}px">${bare ? "" : `<span class="g4si">${svg(x[0])}</span>`}<span class="g4sn${one ? " big" : ""}">${esc(x[1])}</span></span>`; };
  return { html: tile("Shortcuts", tw, th, `<div class="g4scg" style="grid-template-columns:repeat(${best.cols},minmax(0,1fr))">${items.slice(0, n).map(cell).join("")}</div>`, { noTitle: true }), layout: `${n} ${n === 1 ? "button" : "buttons"}, ${best.cols} across` };
}

/* ===================== W47 Habits (redraw only) ===================== */
const HAB = [["Stretch", 9, [1, 1, 1, 1, 1, 1, 1]], ["Read 20 pages", 12, [1, 1, 1, 1, 1, 1, 0]], ["Drink 2 litres of water", 4, [0, 0, 1, 1, 1, 1, 0]], ["Walk 8,000 steps", 5, [0, 1, 1, 1, 1, 1, 0]], ["No phone after 22:00", 0, [1, 0, 1, 0, 0, 1, 0]], ["Journal", 2, [0, 0, 0, 0, 1, 1, 0]]];
const DAYS7 = ["T", "W", "T", "F", "S", "S", "M"];
function habRow(x, W, view) {
  const [name, streak, wk] = x, done = wk[6];
  const dots = W >= 320 ? `<span class="g4hd">${wk.slice(0, 6).map((d) => `<i class="${d ? "on" : ""}"></i>`).join("")}</span>` : "";
  return `<div class="mr g4hab${done ? " dn2" : ""}" style="height:34px;align-items:center;gap:10px"><span class="tk${done ? " on" : ""}${view ? " ro" : ""}">${done ? svg("check") : ""}</span><span class="tt1">${esc(name)}</span>${dots}<span class="tw" style="min-width:${W >= 320 ? 56 : 24}px">${keep(streak ? (W >= 320 ? `${streak} days` : String(streak)) : "")}</span></div>`;
}
function habitsW(tw, th, o = {}) {
  const r = room(tw, th), items = o.rows || HAB, view = o.st === "view";
  if (!items.length) return { html: tile("Habits", tw, th, zq("g4habNone", "No habits yet", tw, th, r.W >= 200 ? `<div style="margin-top:10px">${btn("Add a habit", "plus", true)}</div>` : "")), layout: "None yet" };
  const addH = r.H >= 240 && !view ? 36 : 0;
  const f = fitRows(items.length, r.H - addH, [[1, 34]], 24);
  const head = r.W >= 320 && r.title ? `<span class="ttr g4dh">${DAYS7.slice(0, 6).map((d) => `<i>${d}</i>`).join("")}<b>Streak</b></span>` : "";
  return { html: tile("Habits", tw, th, `<div class="col" style="flex:1">${items.slice(0, f.shown).map((x) => habRow(x, r.W, view)).join("")}${f.more ? `<div class="g3more">${f.more} more</div>` : ""}${addH ? `<div class="xadd" style="margin:0 -8px">${svg("plus")}<span>Add a habit</span></div>` : ""}</div>`, { right: head || (view ? `<span class="ttr">View only</span>` : "") }), layout: `${f.shown} habits${r.W >= 320 ? ", the last six days and the streak" : ", the streak as a number"}${f.more ? `, ${f.more} more` : ""}` };
}

/* ===================== W51 Getting started ===================== */
const GS = [["Capture a task", 1, ""], ["Connect a calendar", 1, ""], ["Get the Mac app for Mail", 0, "Download"], ["Invite your team", 0, "Invite"], ["Make it yours", 0, "Customise"]];
function gsRow(x, next, W) {
  const [t, d, a] = x;
  return `<div class="mr g4gs${d ? " dn" : ""}" style="height:34px;align-items:center;gap:10px"><span class="tk${d ? " on" : ""}">${d ? svg("check") : ""}</span><span class="tt1">${esc(t)}</span>${d ? "" : next && W >= 260 ? btn(a, "", false).replace('class="btn"', 'class="btn sm"') : `<span class="ni">${svg("chev")}</span>`}</div>`;
}
function startW(tw, th, o = {}) {
  const r = room(tw, th), items = o.rows || GS;
  const done = items.filter((x) => x[1]).length;
  if (done === items.length) return { html: tile("Getting started", tw, th, zq("g4allSet", "You're all set", tw, th, r.W >= 200 ? `<div class="cap2" style="margin-top:6px">This leaves Home on its own</div>` : "")), layout: "Every step done: it leaves Home" };
  const prog = `<div class="g4gp"><span class="pbar" style="max-width:none"><i style="width:${(done / items.length) * 100}%"></i></span><span class="tw">${keep(`${done} of ${items.length}`)}</span></div>`;
  const todo = items.map((x, i) => [x, i]).filter(([x]) => !x[1]);
  const all = r.H >= 220;
  const list = all ? items.map((x, i) => [x, i]) : todo;
  const f = fitRows(list.length, r.H - 30, [[1, 34]], 24);
  const firstTodo = todo[0][1];
  return { html: tile("Getting started", tw, th, `<div class="col" style="flex:1">${prog}<div class="col" style="margin-top:4px">${list.slice(0, f.shown).map(([x, i]) => gsRow(x, i === firstTodo, r.W)).join("")}${f.more ? `<div class="g3more">${f.more} more ${f.more === 1 ? "step" : "steps"}</div>` : ""}</div></div>`, { right: `<span class="ttr" style="display:inline-flex">${svg("x")}</span>` }), layout: `${done} of ${items.length} done; ${all ? "every step" : "the steps left"}, the next with its button` };
}

/* ===================== the five new faces (H48) ===================== */
/* W08 Week ahead, usual range: meeting hours a day against your usual band */
function weekFaceW(tw, th) {
  const r = room(tw, th), days = ["Mon", "Tue", "Wed", "Thu", "Fri"], act = [2, null, null, null, null], plan = [2, 3.5, 5, 2.5, 1], lo = 2, hi = 4, max = 6;
  const W = r.W, H = Math.max(36, r.H - 18 - 22 - 6);
  const x = (i) => 10 + (i * (W - 20)) / 4, y = (h) => 4 + (H - 8) - (h / max) * (H - 8);
  const svgc = `<svg width="${W}" height="${H + 16}" viewBox="0 0 ${W} ${H + 16}" aria-hidden="true"><rect x="0" y="${y(hi)}" width="${W}" height="${y(lo) - y(hi)}" rx="4" fill="color-mix(in oklab, var(--fg) 9%, transparent)"/><polyline points="${plan.map((v, i) => `${x(i)},${y(v)}`).join(" ")}" fill="none" stroke="var(--muted)" stroke-width="1.6" stroke-dasharray="3 4"/>${plan.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="${i === 2 ? 4 : 3}" fill="${act[i] != null ? "var(--fg)" : "var(--tile)"}" stroke="${i === 2 ? "var(--fg)" : "var(--muted)"}" stroke-width="1.5"/>`).join("")}${days.map((d, i) => `<text x="${x(i)}" y="${H + 14}" font-size="11" text-anchor="middle" fill="${i === 0 ? "var(--fg)" : "var(--subtle)"}" font-family="Geist">${d}</text>`).join("")}</svg>`;
  return { html: tile("Week ahead", tw, th, `<div class="col" style="flex:1;justify-content:space-between">${r.title ? "" : `<span class="cap0">Meetings this week</span>`}${svgc}<span class="cap2" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.W >= 300 ? "Wednesday runs above your usual 2 to 4 hours" : "Wed above your usual")}</span></div>`, { right: `<span class="ttr">${esc("Meetings")}</span>` }), layout: "Usual range: the band is your usual, dots are each day's meetings" };
}
/* W25 Project progress: the default (open against done, next due) and the time-against-done face */
const PRG = { name: "Website relaunch", client: "Northwind", done: 7, total: 20, time: 57, next: "Send Northwind the revised scope", due: "14:00" };
function progressW(tw, th, o = {}) {
  const r = room(tw, th), open = PRG.total - PRG.done, pct = Math.round((PRG.done / PRG.total) * 100);
  const right = `<span class="ttr" style="display:inline-flex;align-items:center;gap:6px">${pdot("Northwind")}${esc(PRG.client)}</span>`;
  if (o.face === "timedone") {
    const bar = (l, p, dim) => `<div class="g4tdr"><span class="cap2" style="color:var(--muted)">${l}</span><span class="pbar" style="max-width:none;height:6px"><i style="width:${p}%;${dim ? "background:color-mix(in oklab, var(--fg) 38%, transparent)" : ""}"></i></span><span class="tw" style="color:var(--fg)">${keep(p + "%")}</span></div>`;
    return { html: tile(PRG.name, tw, th, `<div class="col" style="flex:1;justify-content:space-between">${r.title ? "" : `<span class="fz on">${esc(PRG.name)}</span>`}<div style="display:grid;gap:10px">${bar("Time", PRG.time, true)}${bar("Done", pct)}</div><span class="cap2" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.W >= 300 ? "Done runs about two weeks behind the time gone" : "Done is behind the time")}</span></div>`, { right, icon: "folder" }), layout: "Time against done: the share of time gone over the share of work done" };
  }
  if (tw < 200) {
    const s = fitBig(String(open), ff({ font: "app", wt: "light" }), r.W - 6, r.H - (r.title ? 24 : 44)) || 32;
    return { html: tile(PRG.name, tw, th, `<div class="col" style="flex:1;justify-content:space-between">${r.title ? "" : `<span class="fz on" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(PRG.name)}</span>`}<div style="display:grid;gap:4px"><span class="dg" style="font-size:${s}px">${keep(String(open))}</span><span class="cap2">${keep(`open, ${PRG.done} done`)}</span></div></div>`), layout: `Open tasks at ${s} px` };
  }
  const head = `<div style="display:grid;gap:8px"><div style="display:flex;align-items:baseline;gap:8px"><span class="dg" style="font-size:32px">${keep(String(open))}</span><span class="cap2">${keep(`open, ${PRG.done} of ${PRG.total} done`)}</span></div><span class="pbar" style="max-width:none"><i style="width:${pct}%"></i></span></div>`;
  const nx = r.H >= 200 ? QUEUE.filter((t) => t[1] === "Northwind").concat([["Staging review notes", "Northwind", "Wed", ""], ["Launch checklist", "Northwind", "Fri", ""]]) : [];
  const f = fitRows(nx.length, r.H - 64 - 28, [[1, 34]], 24);
  const nextLine = r.H < 200 ? `<div class="tm" style="margin-top:auto"><span class="ni">${svg("flag")}</span><span style="overflow:hidden;text-overflow:ellipsis">${esc(PRG.next)}</span><span class="tw0">${keep(PRG.due)}</span></div>` : `<div class="col" style="margin-top:14px">${glab("Next due")}${nx.slice(0, f.shown).map((t) => tRow(t, 1, 34, { noProj: true })).join("")}</div>`;
  return { html: tile(PRG.name, tw, th, `<div class="col" style="flex:1">${r.title ? "" : `<span class="fz on" style="margin-bottom:6px">${esc(PRG.name)}</span>`}${head}${nextLine}</div>`, { right, icon: "folder" }), layout: "Open against done, then what's due next" };
}
/* W07 Day load, next gap (1×1) */
function gapFaceW(tw, th) {
  const r = room(tw, th), s = fitBig("11:00", ff({ font: "app", wt: "light" }), r.W - 6, r.H - 22 - 22 - 12 - (r.H >= 150 ? 22 : 0)) || 32;
  return { html: tile("Day load", tw, th, `<div class="col" style="flex:1;justify-content:space-between"><span class="cap0">Next gap</span><div style="display:grid;gap:4px"><span class="dg" style="font-size:${s}px">${keep("11:00")}</span><span class="cap2">${keep("30 min free")}</span></div>${r.H >= 150 ? `<span class="fcap" style="color:var(--fg)">${esc("Fits: Review the Q1 hiring plan comments")}</span>` : ""}</div>`), layout: `Next gap at ${s} px${r.H >= 150 ? ", and a task that fits it" : ""}` };
}
/* W37 View, by urgency: four boxes from the same saved list */
const URG = [["Now", "Send Northwind the revised scope", "Pay the Stripe invoice", 3], ["Schedule", "Update the brand deck with the round-two logos", "Draft the January newsletter", 5], ["Hand off", "Book the offsite venue", "Reply to the podcast invite", 2], ["Later", "Plan the January offsite", "Tidy the Drive folders", 4]];
function urgencyW(tw, th) {
  const r = room(tw, th), bh = (r.H - 8) / 2, lines = Math.max(1, Math.min(2, Math.floor((bh - 20 - 30) / 22)));
  const box = (q, i) => `<div class="g4q${i === 0 ? " on" : ""}"><div class="g4qh"><span>${esc(q[0])}</span><span class="tw" style="min-width:0">${keep(String(q[3]))}</span></div>${[q[1], q[2]].slice(0, lines).map((t) => `<span class="g4qt">${esc(t)}</span>`).join("")}</div>`;
  return { html: tile("My open tasks", tw, th, `<div class="g4qg">${URG.map(box).join("")}</div>`, { icon: "list", right: `<span class="ttr">By urgency</span>` }), layout: `Four boxes, ${lines} ${lines === 1 ? "task" : "tasks"} each` };
}

/* ===================== the registry ===================== */
const FACES = {
  clock: [["numerals", "Numerals"], ["dial", "Dial"], ["day", "Day"], ["world", "World"]],
  weather: [["number", "Number"], ["sky", "Sky"], ["chart", "Chart"]],
  countdown: [["number", "Number"], ["days", "Days"], ["ring", "Ring"], ["since", "Since (new)"]],
};
const G4W = [
  { id: "clock", name: "Clock", cat: "W44", sizes: ["1x1", "2x1", "2x2"], render: clockW, mod: "Home", face: true, about: "Four faces: Numerals (the default), Dial, Day and World. A face is chosen in the expanded view, with the tile live beside it (H24 a). Faces use the app font by default, or one of the eight face fonts, in Light, Regular or Bold (H49, H50). The time takes the largest of the five steps that fits; the second hand is off by default and never moves under reduced motion (H31 b).",
    states: [["after", "Evening: Day after sunset", "2x1", { face: "day", now: mins("17:10") }], ["mono", "Monochrome: the sky's hues drop (H32 b)", "2x2", { face: "world", mono: true }], ["bold", "Bold, Unbounded: the widest digits", "1x1", { face: "numerals", font: "unbounded", wt: "bold" }], ["bodoni", "Bodoni Moda, Light", "2x2", { face: "numerals", font: "bodoni", wt: "light" }]] },
  { id: "weather", name: "Weather", cat: "W45", sizes: ["1x1", "2x1"], render: weatherW, mod: "Home", face: true, about: "Three faces: Number (the default), Sky and Chart. Weather is a data source like the others now, so it keeps its last value instead of reloading on every visit. Icons are drawn, never emoji. °C or °F is a setting.",
    states: [["stale", "Offline: the last value, and since when", "2x1", { st: "stale" }], ["stale11", "Offline (1×1)", "1x1", { st: "stale" }], ["error", "Never loaded: Try again", "2x1", { st: "error" }], ["unset", "Not set up yet", "2x1", { st: "unset" }], ["unset11", "Not set up yet (1×1)", "1x1", { st: "unset" }], ["fahr", "In °F", "2x1", { fahr: true }], ["dusk", "Sky at dusk", "2x1", { face: "sky", now: mins("15:10") }], ["night", "Sky at night", "2x1", { face: "sky", now: mins("20:10") }], ["mono", "Sky, monochrome", "2x1", { face: "sky", mono: true }]] },
  { id: "countdown", name: "Countdown", cat: "W46", sizes: ["1x1", "2x1"], render: countW, mod: "Home", face: true, about: "Four faces: Number (the default), Days, Ring, and the new Since face, which counts up. It counts down to a date or to an item: an event, a project's due date, a booking. Copy has no emoji; reaching the day says Today.",
    states: [["item", "To an item: an event in Calendar", "2x1", { st: "item" }], ["item11", "To an item (1×1)", "1x1", { st: "item" }], ["today", "The day itself", "1x1", { st: "today" }], ["past", "Passed: H77 a", "2x1", { st: "past" }], ["past11", "Passed (1×1)", "1x1", { st: "past" }], ["unset", "Not set up yet", "2x1", { st: "unset" }]] },
  { id: "time", name: "Time", cat: "W11", sizes: ["1x1", "2x1", "2x2"], render: timeW, mod: "Tasks", about: "Time tracked over the last 7 days (H76 a), by project. 1×1 is the total, scaling with the tile (H2 c). From 2×2 the days show as bars, today strong. A running timer shows at the top.",
    states: [["running", "A timer running", "2x2", { running: true }], ["week", "This week instead, on a Monday morning (H76 b)", "2x2", { week: true }], ["none", "Nothing tracked yet", "2x1", { st: "none" }]] },
  { id: "sound", name: "Soundspace", cat: "W12", sizes: ["2x1", "2x2"], render: soundW, mod: "Soundspace", about: "The ambient mixer, a Home extra (H3 c). Play or pause and the mix at the top, then one row per sound with its level, on the shared row and tokens. It respects view-only. Playing is drawn still: no motion until the motion pass (H62 b).",
    states: [["paused", "Paused", "2x2", { st: "paused" }], ["view", "View only: levels shown, nothing to drag", "2x2", { st: "view" }], ["none", "Nothing in the mix yet", "2x2", { st: "none" }], ["none21", "Nothing in the mix yet (2×1)", "2x1", { st: "none" }]] },
  { id: "capture", name: "Quick capture", cat: "W31", sizes: ["1x1", "2x1"], render: captureW, mod: "Tasks", about: "Type into the Inbox. 1×1 is a button that opens the capture bar; 2×1 is the field. It gives up ⌘N (H14). On a scoped page it adds to that scope (H6 b).",
    states: [["typing", "Typing", "2x1", { st: "typing" }], ["added", "Just added", "2x1", { st: "added" }], ["offline", "Offline", "2x1", { st: "offline" }], ["scope", "On Northwind's page", "2x1", { st: "scope" }], ["view", "View only", "2x1", { st: "view" }], ["view11", "View only (1×1)", "1x1", { st: "view" }]] },
  { id: "shortcuts", name: "Shortcuts", cat: "W38", sizes: ["1x1", "2x1", "2x2"], render: shortcutsW, mod: "Home", about: "Buttons that each do one thing: open an item or a page, start Focus on a task, a new task in a project, a booking link, any web link. 1×1 is one big button, 2×1 up to four, 2×2 up to eight. The grid follows the tile's shape.",
    states: [["hover", "Hover on a button", "2x2", { hover: 1 }], ["few", "Three buttons in a 2×2", "2x2", { rows: SC.slice(0, 3) }], ["empty", "None yet", "2x1", { rows: [] }]] },
  { id: "habits", name: "Habits", cat: "W47", sizes: ["2x1", "2x2"], render: habitsW, mod: "Home", about: "Redraw only: Habits is parked as a module. One click on the ring ticks today. Drawn marks replace the emoji. From 320 px wide the last six days show beside the streak. N more opens every habit in the expanded view. It respects view-only.",
    states: [["view", "View only", "2x2", { st: "view" }], ["empty", "No habits yet", "2x2", { rows: [] }]] },
  { id: "start", name: "Getting started", cat: "W51", sizes: ["2x1", "2x2"], render: startW, mod: "Home", about: "First run only (onboarding call 17 a): five steps that tick themselves, each opening its setup. The next step has its button. It leaves Home when every step is done, or with the × for good.",
    states: [["first", "The very start: nothing done", "2x2", { rows: GS.map((x) => [x[0], 0, x[2] || "Start"]) }], ["done", "Every step done", "2x2", { rows: GS.map((x) => [x[0], 1, ""]) }]] },
  { id: "progress", name: "Project progress", cat: "W25", sizes: ["1x1", "2x1", "2x2"], render: progressW, mod: "Tasks", about: "Open against done, and what's due next. Its new face, time against done, is in the states: the share of the project's time gone over the share of its work done.",
    states: [["td21", "Face: time against done", "2x1", { face: "timedone" }], ["td22", "Face: time against done (2×2)", "2x2", { face: "timedone" }]] },
  { id: "urgency", name: "View: by urgency", cat: "W37 face", sizes: ["2x2", "4x2"], render: urgencyW, mod: "Tasks", about: "A face of View (drawn in group 1): the same saved list, sorted into four boxes by urgency. Each box opens its part of the list.", states: [] },
  { id: "week", name: "Week ahead: usual range", cat: "W08 face", sizes: ["2x1"], render: weekFaceW, mod: "Calendar", about: "A face of Week ahead, which comes later with Calendar v2: each day's meeting hours against your usual band. Only the face is drawn; the widget's own form comes with it.", states: [] },
  { id: "gap", name: "Day load: next gap", cat: "W07 face", sizes: ["1x1"], render: gapFaceW, mod: "Calendar", about: "A face of Day load (wave 2): the next free gap today, how long it is, and a task that fits it. Only the face is drawn; Day load's own form comes in wave 2.", states: [] },
];

/* the expanded view: settings for a face widget, the list for the rest (H22 a, H24 a) */
function expanded4(w, W, H) {
  const bw = Math.min(1040, W - 64), bh = Math.min(660, H - 60);
  const x = Math.round((W - bw) / 2), y = Math.round((H - bh) / 2);
  const head = (t) => `<div class="xh"><span class="xt">${esc(t)}</span><span class="sp"></span>${w.mod !== "Home" ? `<span class="xq">Open in ${esc(w.mod)}${svg("ext")}</span>` : ""}<span class="xi">${svg("x")}</span></div>`;
  let body = "", title = w.name;
  if (w.face) {
    const fc = G4.face[w.id] || FACES[w.id][0][0];
    const s = w.id === "clock" ? "2x2" : "2x1";
    const { b, t } = renderAt(w, s, 1440, 900, { face: fc });
    const thumbs = FACES[w.id].map(([k, l]) => { const tb = renderAt(w, "1x1", 1024, 700, { face: k }); return `<div class="g4th${k === fc ? " on" : ""}"><div class="g4tz">${tb.b.html}</div><span>${esc(l)}</span></div>`; }).join("");
    const fonts = FACEF.map((f) => `<span class="g4fo${f[0] === G4.font ? " on" : ""}" style="font-family:${f[2].replace(/"/g, "'")};${f[3] ? "font-style:italic;" : ""}font-weight:${f[4][1]}">${esc(f[0] === "app" ? "App font" : f[1])}</span>`).join("");
    const extra = w.id === "clock"
      ? `${glab("Places")}${ZONES.map((z) => `<div class="mr" style="height:34px;align-items:center"><span class="ni">${svg("g4grip")}</span><span class="tt1">${esc(z[0])}</span><span class="tw">${keep(esc(z[2]))}</span></div>`).join("")}<div class="g4tg"><span>Second hand</span><span class="g4sw"></span></div>`
      : w.id === "weather"
        ? `${glab("Place")}<div class="g4in">Warsaw</div><div class="g4tg"><span>Units</span><span class="g4seg"><b class="on">°C</b><b>°F</b></span></div>`
        : `${glab("Counts down to")}<div class="g4seg" style="margin-bottom:10px"><b class="on">A date</b><b>An item</b></div><div class="g4in">Lisbon trip</div><div class="g4in" style="margin-top:8px">Sunday 27 December</div>`;
    body = `<div style="display:grid;grid-template-columns:${t.w}px 1fr;gap:40px;align-items:start"><div class="col" style="gap:10px"><span class="cap0">On your Home</span>${b.html}<span class="cap2">${esc(b.layout)}</span></div><div class="col" style="min-width:0">${glab("Face")}<div class="g4ths">${thumbs}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-top:8px"><div class="col">${glab("Font")}<div class="g4fos">${fonts}</div><div style="margin-top:12px">${glab("Weight")}<div class="g4seg">${WTS.map(([k, l]) => `<b class="${k === G4.wt ? "on" : ""}">${l}</b>`).join("")}</div></div></div><div class="col">${extra}</div></div></div></div>`;
  } else if (w.id === "time") {
    const cols = TDAYS.map((d) => d[0]);
    const share = [[180, 120, 150, 140, 0, 30, 40], [120, 140, 90, 90, 0, 0, 50], [60, 90, 120, 60, 0, 0, 0], [40, 60, 30, 70, 0, 0, 0], [20, 30, 20, 30, 0, 0, 0]];
    body = `<div class="g3th" style="height:28px"><span style="flex:1 1 0">Project</span>${cols.map((c) => `<span class="g3c" style="width:64px;text-align:right">${keep(c)}</span>`).join("")}<span class="g3c" style="width:80px;text-align:right">Total</span></div>${TPROJ.map((p, i) => `<div class="mr" style="height:34px;align-items:center">${pdot(p[0])}<span class="tt1">${esc(p[0])}</span>${share[i].map((m) => `<span class="g3c${m ? "" : " dim"}" style="width:64px;text-align:right">${keep(m ? hmin(m) : "0")}</span>`).join("")}<span class="g3c" style="width:80px;text-align:right;color:var(--fg)">${keep(hmin(p[1]))}</span></div>`).join("")}<div class="mr" style="height:34px;align-items:center;margin-top:6px;box-shadow:0 -1px 0 var(--line)"><span class="tt1" style="color:var(--muted)">Every project</span>${TDAYS.map((d) => `<span class="g3c" style="width:64px;text-align:right">${keep(d[1] ? hmin(d[1]) : "0")}</span>`).join("")}<span class="g3c" style="width:80px;text-align:right;color:var(--fg)">${keep("31h 20m")}</span></div>`;
    title = "Time, last 7 days";
  } else if (w.id === "sound") {
    body = `<div style="display:grid;grid-template-columns:260px 1fr;gap:40px"><div class="col"><span class="cap0">Mixes</span>${["Rainy study", "Cabin night", "City at 2am"].map((m, i) => `<div class="mr${i ? "" : " hov"}" style="height:34px;align-items:center"><span class="tt1">${esc(m)}</span>${i ? "" : `<span class="tw">${keep("Playing")}</span>`}</div>`).join("")}<div style="margin-top:16px">${glab("Timer")}<div class="g4seg"><b>Off</b><b>25 min</b><b class="on">90 min</b><b>Until 18:00</b></div></div></div><div class="col"><div class="g4sh" style="margin-bottom:6px"><span class="ib g4pp on">${svg("pause")}</span><span class="g4mx">Rainy study</span></div>${MIX.sounds.map((x) => sndRow(x, 640, false)).join("")}<div class="xadd" style="margin:0 -8px">${svg("plus")}<span>Add a sound</span></div></div></div>`;
  } else if (w.id === "shortcuts") {
    const what = ["Starts Focus on this task", "New task in Northwind", "Opens Northwind's page", "Opens your booking page", "Opens a Tasks view", "Opens a note", "Opens a Chat channel", "Opens moduo.app/docs"];
    body = SC.map((s, i) => `<div class="mr" style="height:40px;align-items:center"><span class="ni">${svg("g4grip")}</span><span class="g4si" style="width:28px;height:28px">${svg(s[0])}</span><span class="tt1">${esc(s[1])}</span><span class="tw" style="min-width:200px">${esc(what[i])}</span><span class="ni">${svg("x")}</span></div>`).join("") + `<div class="xadd">${svg("plus")}<span>Add a shortcut</span></div>`;
    title = "Edit shortcuts";
  } else if (w.id === "habits") {
    const wk = (seed) => Array.from({ length: 28 }, (_, i) => ((i * 7 + seed * 13) % 10 > 2 ? 1 : 0));
    body = `<div class="g3th" style="height:28px"><span style="flex:1 1 0">Habit</span><span class="g3c" style="width:${28 * 14}px">Last four weeks</span><span class="g3c" style="width:80px;text-align:right">Streak</span></div>${HAB.map((h, i) => `<div class="mr" style="height:34px;align-items:center"><span class="tk${h[2][6] ? " on" : ""}">${h[2][6] ? svg("check") : ""}</span><span class="tt1">${esc(h[0])}</span><span class="g4hd big" style="width:${28 * 14}px">${wk(i).map((d, j) => `<i class="${d ? "on" : ""}${j % 7 === 6 ? " wk" : ""}"></i>`).join("")}</span><span class="tw" style="min-width:80px">${keep(h[1] ? h[1] + " days" : "None")}</span></div>`).join("")}<div class="xadd">${svg("plus")}<span>Add a habit</span></div>`;
  } else if (w.id === "progress") {
    body = QUEUE.filter((t) => t[1] === "Northwind").concat([["Staging review notes", "Northwind", "Wed", ""], ["Launch checklist", "Northwind", "Fri", ""], ["Hand over the brand files", "Northwind", "Tomorrow", ""]]).map((t) => tRow(t, 2, ROW1.two, { noProj: true })).join("");
    title = "Website relaunch";
  } else return "";
  return `<div class="win" style="width:${W}px;height:${H}px">${homeBehind(W, H)}<div class="scrim"></div><div class="xbox" style="left:${x}px;top:${y}px;width:${bw}px;height:${bh}px">${head(title)}<div class="xb">${body}</div></div></div>`;
}

/* the font specimen: the tightest cell (1×1 in 1024×700) in every face font and weight */
function specimen4(w) {
  const fc = G4.face[w.id] || FACES[w.id][0][0];
  let html = `<h2 style="margin-top:8px">${esc(w.name)}: every face font and weight</h2><p class="muted">The ${esc(FACES[w.id].find((x) => x[0] === fc)[1])} face at 1×1 in the smallest window (1024×700), the tightest cell. Each fits its number by measuring the real font.</p><div class="g4spec">`;
  for (const f of FACEF) for (const [k, l] of WTS) {
    const { t, b } = renderAt(w, "1x1", 1024, 700, { face: fc, font: f[0], wt: k });
    html += frameHTML(`g4-${w.id}-font-${f[0]}-${k}`, `${f[0] === "app" ? "App font" : f[1]}, ${l}`, t.w, t.h, b);
  }
  return html + "</div>";
}

function drawG4() {
  const host = $("#g4"); if (!host) return;
  const w = G4W.find((x) => x.id === G4.w);
  const wins = G4.all ? WINS : WINS.filter(([W]) => [1024, 1440, 2560, 5120].includes(W));
  const fc = w.face ? G4.face[w.id] || FACES[w.id][0][0] : null;
  const fo = w.face ? { face: fc } : {};
  let html = `<div class="card"><h3>${esc(w.name)} <span class="k">${w.cat}</span></h3><p class="muted" style="font-size:14px">${esc(w.about)}</p><p class="subtle">Sizes: ${w.sizes.map((s) => s.replace("x", "×")).join(", ")}. Every size at ${wins.length === WINS.length ? "all seven windows" : "four of the seven windows"}, at 100%.${w.face ? ` Face: ${esc(FACES[w.id].find((x) => x[0] === fc)[1])}, font: ${esc(ff().key === "app" ? "the app font" : ff().name)}, ${esc(G4.wt)}.` : ""}</p></div>`;
  for (const s of w.sizes) {
    html += `<h2 style="margin-top:8px">${esc(w.name)}${w.face ? ", " + esc(FACES[w.id].find((x) => x[0] === fc)[1]) : ""} at ${s.replace("x", "×")}</h2>`;
    for (const [W, H] of wins) {
      const { t, b } = renderAt(w, s, W, H, fo);
      html += frameHTML(`g4-${w.id}-${fc ? fc + "-" : ""}${s}-${W}`, `${W}×${H} window`, t.w, t.h, b);
    }
  }
  if (w.states.length) {
    html += `<h2 style="margin-top:8px">${esc(w.name)}: states</h2><p class="muted">At the size named, in a 1440×900 window.</p>`;
    for (const [id, head, s, o] of w.states) {
      const { t, b } = renderAt(w, s, 1440, 900, o);
      html += frameHTML(`g4-${w.id}-st-${id}`, `${head} (${s.replace("x", "×")})`, t.w, t.h, b);
    }
  }
  const xv = expanded4(w, 1440, 900);
  if (xv) html += `<h2 style="margin-top:8px">${esc(w.name)}: expanded</h2><p class="muted">${w.face ? "The face settings: the tile live at its true size beside the face, font and weight (H24 a). " : ""}One box over a dimmed Home, as Inbox (H22 a). 1440×900 window.</p><div class="frame" data-frame="g4-${w.id}-x" data-nocheck="1"><div class="scroller">${xv}</div>${noteHTML("g4-" + w.id + "-x")}</div>`;
  else if (["capture", "start", "urgency", "week", "gap"].includes(w.id)) html += `<p class="muted">${esc(w.id === "capture" ? "No expanded view: it is an input." : w.id === "start" ? "No expanded view: each step opens its own setup." : "Its expanded view is its host widget's.")}</p>`;
  if (w.face) html += specimen4(w);
  host.innerHTML = html;
  $("#g4pick").innerHTML = G4W.map((x) => `<button type="button" aria-pressed="${x.id === G4.w}" data-g4="${x.id}">${esc(x.name)}</button>`).join("");
  const fp = $("#g4face"); if (fp) { fp.parentElement.hidden = !w.face; fp.innerHTML = w.face ? FACES[w.id].map(([k, l]) => `<button type="button" aria-pressed="${k === fc}" data-g4face="${k}">${esc(l)}</button>`).join("") : ""; }
  const fo2 = $("#g4font"); if (fo2) fo2.innerHTML = FACEF.map((f) => `<button type="button" aria-pressed="${f[0] === G4.font}" data-g4font="${f[0]}">${esc(f[0] === "app" ? "App font" : f[1])}</button>`).join("");
  const wt = $("#g4wt"); if (wt) wt.innerHTML = WTS.map(([k, l]) => `<button type="button" aria-pressed="${k === G4.wt}" data-g4wt="${k}">${l}</button>`).join("");
  for (const x of document.querySelectorAll("[data-g4fo]")) x.parentElement.hidden = !w.face;
}
function checkG4() {
  let bad = 0, n = 0, keepBad = 0, qbad = 0;
  for (const f of document.querySelectorAll("#g4q [data-qfig]")) { const c = check(f); const k = keepCheck(f); if (c && (c.cut || c.small || c.loose || k)) { qbad++; f.style.outline = "2px solid var(--bad, red)"; } }
  for (const f of document.querySelectorAll("#g4 [data-frame]")) {
    const c = check(f); if (!c) continue; n++;
    const k = keepCheck(f); keepBad += k;
    const z = f.querySelector(".fdg") && [...f.querySelectorAll(".fdg")].some((d) => !parseFloat(d.style.fontSize)) ? 1 : 0;
    if (c.cut || c.small || c.loose || k || z) bad++;
    const el = f.querySelector("[data-checks]");
    if (el) el.innerHTML = `<span class="${c.cut ? "bad" : "ok"}">${c.cut ? c.cut + " texts cut off" : "Nothing cut off"}</span><span class="${k ? "bad" : "ok"}">${k ? k + " numbers, times or labels cut" : "Numbers, times and labels whole"}</span><span class="${c.small ? "bad" : "ok"}">${c.small ? c.small + " texts under 11 px" : "No text under 11 px"}</span><span class="${c.loose ? "bad" : "ok"}">${c.loose ? c.loose + " rows taller than their text" : "No row taller than its text"}</span>${z ? `<span class="bad">A number didn't fit even at 32 px</span>` : ""}`;
  }
  return { n, bad, keepBad, qbad, keys: window.__g4keys.length };
}
window.__g4all = () => {
  const keepW = G4.w, keepAll = G4.all, keepF = { ...G4.face }, out = [];
  G4.all = true;
  for (const w of G4W) for (const fc of w.face ? FACES[w.id].map((x) => x[0]) : [null]) {
    G4.w = w.id; if (fc) G4.face[w.id] = fc; drawG4();
    const r = checkG4();
    const bads = [...document.querySelectorAll("#g4 [data-frame]")].filter((f) => f.querySelector(".checks .bad")).map((f) => f.dataset.frame);
    out.push({ w: w.id + (fc ? ":" + fc : ""), ...r, bads });
  }
  G4.w = keepW; G4.all = keepAll; G4.face = keepF; drawG4(); checkG4();
  return out;
};
/* every face, every size, in the smallest, the middle and the widest window, in every font and weight: failures only */
window.__g4fit = () => {
  const box = document.createElement("div"); box.style.cssText = "position:absolute;left:-99999px;top:0"; document.body.appendChild(box);
  const bad = []; let n = 0;
  for (const w of G4W.filter((x) => x.face)) for (const [fc] of FACES[w.id]) for (const s of w.sizes) for (const [W, H] of WINS.filter(([W]) => [1024, 1440, 5120].includes(W))) for (const f of FACEF) for (const [k] of WTS) {
    const { t, b } = renderAt(w, s, W, H, { face: fc, font: f[0], wt: k });
    box.innerHTML = `<div class="frame"><div class="scroller">${b.html}</div></div>`;
    const fr = box.firstChild, c = check(fr), kc = keepCheck(fr), z = [...fr.querySelectorAll(".fdg")].some((d) => !parseFloat(d.style.fontSize));
    n++;
    if (c.cut || c.small || kc || z) bad.push(`${w.id}:${fc} ${s} ${W} ${f[0]} ${k}${c.cut ? " cut" + c.cut : ""}${c.small ? " small" + c.small : ""}${kc ? " keep" + kc : ""}${z ? " nofit" : ""}`);
  }
  box.remove();
  return { n, bad };
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-g4]"); if (b) { G4.w = b.dataset.g4; drawG4(); checkG4(); return; }
  const fc = e.target.closest("[data-g4face]"); if (fc) { G4.face[G4.w] = fc.dataset.g4face; drawG4(); checkG4(); return; }
  const fo = e.target.closest("[data-g4font]"); if (fo) { G4.font = fo.dataset.g4font; drawG4(); checkG4(); return; }
  const wt = e.target.closest("[data-g4wt]"); if (wt) { G4.wt = wt.dataset.g4wt; drawG4(); checkG4(); return; }
  const m = e.target.closest("[data-g4mono]"); if (m) { G4.mono = m.dataset.g4mono === "1"; for (const x of document.querySelectorAll("[data-g4mono]")) x.setAttribute("aria-pressed", String(x === m)); drawG4(); checkG4(); return; }
  const a = e.target.closest("[data-g4all]"); if (a) { G4.all = a.dataset.g4all === "1"; for (const x of document.querySelectorAll("[data-g4all]")) x.setAttribute("aria-pressed", String(x === a)); drawG4(); checkG4(); }
});
/* the face fonts load lazily: wait for each family and weight, then measure again */
window.__g4fonts = Promise.all(FACEF.flatMap((f) => f[4].map((wt) => document.fonts.load(`${f[3] ? "italic " : ""}${wt} 48px ${f[2]}`, "0123456789:°")))).then(() => document.fonts.ready).then(() => {
  window.__g4loaded = FACEF.filter((f) => f[0] !== "app").map((f) => [f[1], document.fonts.check(`${f[3] ? "italic " : ""}${f[4][0]} 48px ${f[2].split(",")[0]}`)]);
  TWC.clear();
  if (typeof draw === "function") draw();
});

/* ===================== group-4 questions (H75 onward), each drawn ===================== */
const G4Q = [
  { id: "H75", t: "Faces have no title row",
    why: "Every other widget names itself in its title row. On Clock, Weather and Countdown the face is the widget: a clock doesn't need the word Clock over it, and the title row costs the number a step at most sizes.",
    opts: [["a", "No title row on faces", "The date, the place or what it counts to says what it is. Other widgets keep their title rows.", "none"],
           ["b", "Title row like every widget", "The name sits on top when the tile is 160 px tall or more, as everywhere else.", "title"]] },
  { id: "H76", t: "Time counts the last 7 days",
    why: "Time ships as this week, from Monday. On Monday morning it's nearly empty, and it fills up as the week goes, so for a day or two it says very little. Your timesheet in Tasks keeps calendar weeks either way.",
    opts: [["a", "The last 7 days", "Always a full week to look at; the expanded view and Tasks keep calendar weeks for invoicing.", "seven"],
           ["b", "This week, as shipped", "Matches a timesheet week. Monday morning shows the hour or so since you started.", "week"]] },
  { id: "H77", t: "A countdown that has passed says so, quietly",
    why: "As shipped, a reached countdown says Done with a party emoji and stays that way. Something has to happen the day after.",
    opts: [["a", "It says it passed, with Count up or Remove", "\"Passed 2 days ago\". You choose: count up from it with the Since face, or take it off Home.", "past"],
           ["b", "It flips to counting up on its own", "The day after, it shows the Since face: \"2 days since Lisbon trip\".", "since"]] },
];
const G4QDONE = { H75: "a", H76: "a", H77: "a" };
const G4AHEAD = [
  "Faces fit their number by measuring the real font at each of the five steps, and take the largest that fits. Unbounded and Bodoni Moda at Bold run widest; in the smallest 1×1 Clock's numerals go hours over minutes to stay large.",
  "Bodoni Moda ships from 400, so its Light is 400, Regular 500, Bold 700. Every other face font has a true Light.",
  "Clock: Numerals is the default face. Hours over minutes when that's the bigger number, one line when it isn't. The date sits under it when there's room.",
  "Clock, Dial: ticks for every minute from 140 px, numerals 12, 3, 6 and 9 from 200 px, in the face's font. No accent colour; the hands are the text colour.",
  "Clock, World: the zone's time, its place and how far ahead or behind, with a small band of its day and night. Here is strong; the rest are quiet. Up to four zones (H34 a).",
  "The sky's hues (H32 b) are quiet blues for day and night and a warm grey for dusk. In monochrome they become greys. None is pink.",
  "Weather: Number is the default face. The icon is drawn. Offline it keeps the last value and says from when; never loaded, it says so with Try again.",
  "Countdown: Number is the default face. Days draws one dot a day since you set it, today larger. Ring is the share of time gone. Since counts up.",
  "Time: 1×1 is the total only. 2×1 puts the projects beside it; narrow, they become one bar. From 2×2 the days show as bars, today strong.",
  "Soundspace: play or pause and the mix at the top, one row per sound with its level. Below 280 px wide the level is a number. The binaural beat's name loses its middle dot: Alpha 10 Hz.",
  "Quick capture, 2×1: a field with To Inbox at the bottom and the send arrow; Enter adds. Just added says so with Undo.",
  "Shortcuts: quiet boxes, icon and label, the grid as square as the count allows. A single button shows its label larger.",
  "Habits: the ring ticks today; the last six days are dots, then the streak. Narrow, the streak is a number.",
  "Getting started: a progress bar with 2 of 5, then the steps left; the next one has its button. At 2×2 all five show, the done ones struck through.",
];
function g4Fig(w, s, W, o, cap) {
  const H = (WINS.find((x) => x[0] === W) || [W, 900])[1];
  const { b } = renderAt(G4W.find((x) => x.id === w), s, W, H, o);
  return `<figure data-qfig="g4q-${w}-${s}" style="display:grid;gap:6px;margin:0">${b.html}<figcaption class="cap2">${esc(cap || `${s.replace("x", "×")} in a ${W}×${H} window`)}</figcaption></figure>`;
}
function titledFace(w, s, W, o) {
  /* option b of H75: the same face with a title row; the room shrinks by the row */
  const H = (WINS.find((x) => x[0] === W) || [W, 900])[1], [cw, ch] = sz(s), t = tileSize(W, H, cw, ch);
  const wd = G4W.find((x) => x.id === w);
  const inner = wd.render(t.w, t.h - (t.h >= TITLE_MIN ? 30 : 0), { size: s, ...o });
  const html = inner.html.replace(/^<div class="w([^"]*)" style="width:(\d+)px;height:(\d+)px;padding:(\d+)px">/, (m, c, ww, hh, p) => `<div class="w${c}" style="width:${ww}px;height:${t.h}px;padding:${p}px">${t.h >= TITLE_MIN ? `<div class="tt"><span class="tn">${esc(wd.name)}</span></div>` : ""}`);
  return `<figure data-qfig="g4q-${w}-${s}-t" style="display:grid;gap:6px;margin:0">${html}<figcaption class="cap2">${esc(`${s.replace("x", "×")} in a ${W}×${H} window, with its title row`)}</figcaption></figure>`;
}
function g4QVis(q, key) {
  const row = (x) => `<div class="vis" style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start">${x}</div>`;
  if (q.id === "H75") return row(key === "none" ? g4Fig("clock", "2x2", 1440, { face: "numerals" }) + g4Fig("weather", "2x1", 1440, {}) + g4Fig("countdown", "1x1", 1440, {}) : titledFace("clock", "2x2", 1440, { face: "numerals" }) + titledFace("weather", "2x1", 1440, {}) + titledFace("countdown", "1x1", 1440, {}));
  if (q.id === "H76") return row(g4Fig("time", "2x2", 1440, key === "week" ? { week: true } : {}) + g4Fig("time", "1x1", 1440, key === "week" ? { week: true } : {}));
  if (q.id === "H77") return row(key === "past" ? g4Fig("countdown", "2x1", 1440, { st: "past" }) + g4Fig("countdown", "1x1", 1440, { st: "past" }) : g4Fig("countdown", "2x1", 1440, { face: "since", sinceWhat: "past" }) + g4Fig("countdown", "1x1", 1440, { face: "since", sinceWhat: "past" }));
  return "";
}
function drawG4Q() {
  const host = $("#g4q"); if (!host) return;
  host.innerHTML = G4Q.map((q) => {
    const pick = G4QDONE[q.id] || (NOTES["call-" + q.id] && NOTES["call-" + q.id].pick);
    const rec = q.opts[0][0];
    return `<div class="dq" id="q-${q.id}"><span class="num">${q.id}</span><h3>${esc(q.t)}</h3>${G4QDONE[q.id] ? `<span class="k">Answered ${G4QDONE[q.id]}, 2026-12-14</span>` : ""}<p class="why">${esc(q.why)}</p><div class="opts">${q.opts.map((o) => `<div class="opt${o[0] === rec ? " rec" : ""}"><div class="ol"><b>${o[0]}. ${esc(o[1])}</b>${o[0] === rec ? '<span class="tag">Recommended</span>' : ""}</div><p>${esc(o[2])}</p>${g4QVis(q, o[3])}</div>`).join("")}</div><div class="pick">${q.opts.map((o) => `<button type="button" data-pick="call-${q.id}:${o[0]}" aria-pressed="${pick === o[0]}">${o[0]}</button>`).join("")}</div>${noteHTML("call-" + q.id, "Anything to add?")}</div>`;
  }).join("");
  const a = $("#g4ahead");
  if (a) a.innerHTML = `<h3>Going ahead (my choices)</h3><p class="subtle">Recorded in the plan (§17) with why and what I rejected. Leave a note if one is wrong.</p><ul>${G4AHEAD.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${noteHTML("call-ahead4", "Anything here you'd change?")}`;
}
window.__g4 = { G4, G4W, FACES, FACEF };
