"use strict";
/* ── Icons (stroke paths, lucide-like) ─────────────────────────────── */
const P = {
  pen: "M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7 M18.4 2.6a2 2 0 0 1 2.8 2.8L12 14.6 8 16l1.4-4z",
  left: "M15 18l-6-6 6-6", right: "M9 18l6-6-6-6", down: "M6 9l6 6 6-6", up: "M18 15l-6-6-6 6", plus: "M12 5v14M5 12h14",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0", help: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4", repeat: "M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3",
  video: "M15 10l5-3v10l-5-3zM2 6h13v12H2z", check: "M20 6L9 17l-5-5", x: "M18 6L6 18M6 6l12 12", more: "M5 12h.01M12 12h.01M19 12h.01",
  refresh: "M21 12a9 9 0 0 1-15 6.7L3 16M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M3 21v-5h5", cloudoff: "M2 2l20 20M5.8 5.8A7 7 0 0 0 7 19h11M22 15a4.5 4.5 0 0 0-5.5-6.5M10 4.3A7 7 0 0 1 15.6 9",
  warn: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z", mail: "M3 5h18v14H3zM3 7l9 6 9-6", chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", note: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2", arrowL: "M19 12H5M12 19l-7-7 7-7", arrowR: "M5 12h14M12 5l7 7-7 7", task: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", share: "M4 12v8h16v-8M16 6l-4-4-4 4M12 2v13", list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  booking: "M8 2v4M16 2v4M3 10h18M5 4h14v18H5zM10 16l2 2 4-4", send: "M22 2L11 13M22 2l-7 20-4-9-9-4z", home: "M3 10l9-7 9 7v11h-6v-7H9v7H3z", cal: "M8 2v4M16 2v4M3 10h18M3 4h18v18H3z", inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v7H2v-7z", tasks: "M9 11l3 3L22 4M21 12v7H3V5h13", notes: "M14 2H6v20h12V8zM14 2v6h6", contacts: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
  building: "M4 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18M16 9h2a2 2 0 0 1 2 2v11M2 22h20M8 6h4M8 10h4M8 14h4M8 18h4",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z",
  gift: "M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z",
  star: "M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  globe: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20",
  pin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  tag: "M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01",
  filter: "M22 3H2l8 9.5V19l4 2v-8.5z", sort: "M3 6h18M6 12h12M10 18h4", board: "M3 3h7v18H3zM14 3h7v11h-7z", table: "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12", download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  merge: "M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21V9a9 9 0 0 0 9 9",
  archive: "M21 8v13H3V8M1 3h22v5H1zM10 12h4", trash: "M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4h6v2",
  heart: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z",
  coin: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM15 9a3 3 0 0 0-3-1c-1.7 0-3 .9-3 2s1.3 2 3 2 3 .9 3 2-1.3 2-3 2a3 3 0 0 1-3-1M12 6v2M12 16v2",
  sparkle: "M12 3v4M12 17v4M3 12h4M17 12h4",
  keyboard: "M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10",
  bug: "m8 2 1.88 1.88 M14.12 3.88 16 2 M9 7.13v-1a3 3 0 1 1 6 0v1 M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6 M12 20v-9 M6.53 9C4.6 8.8 3 7.1 3 5 M6 13H2 M3 21c0-2.1 1.7-3.9 3.8-4 M20.97 5c0 2.1-1.6 3.8-3.5 4 M22 13h-4 M17.2 17c2.1.1 3.8 1.9 3.8 4",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  inbox2: "M22 12h-6l-2 3h-4l-2-3H2",
};
const ic = (n, c = "") => `<svg class="ic ${c}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n] || P.more}"/></svg>`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ── The real top bar: mark, workspace, module tabs in the app's order, New, Search, bug, bell, account ── */
function topbar(c) {
  const mods = [["home", "Home"], ["notes", "Notes"], ["tasks", "Tasks"], ["cal", "Calendar"], ["inbox", "Email"], ["contacts", "Contacts"], ["chat", "Chat"]];
  const here = c.module || "Contacts";
  return `<header class="topbar">
    <div class="tl"><span class="mark" aria-hidden="true">m</span><button class="ws"><span class="wsi" aria-hidden="true">${esc(WS.mark)}</span>${esc(WS.name)} ${ic("down", "xs")}</button></div>
    <nav class="mtabs" aria-label="Modules">${mods.map(([i, n]) => `<button class="mtab ${n === here ? "on" : ""}" ${n === here ? 'aria-current="page"' : ""}>${ic(i)}<span>${n}</span></button>`).join("")}</nav>
    <div class="tr"><button class="ibtn" aria-label="New contact" title="New contact  ⌘N">${ic("plus")}</button><button class="ibtn" aria-label="Search" title="Search  ⌘K">${ic("search")}</button><button class="ibtn" aria-label="Report a bug" title="Report a bug">${ic("bug")}</button><button class="ibtn" aria-label="Notifications">${ic("bell")}</button><button class="ibtn">${ava(ME, "lg")}<span class="sr">Account</span></button></div>
  </header>`;
}

/* The app's own bar: panel toggles at the ends; the centre holds Live capsules or a mode row (82b). */
function bottombar(c, right) {
  const l = `<div class="bb-l"><button class="btn icon ghost" aria-label="Hide the left panel" title="Hide the left panel">${ic("left")}</button></div>`;
  const r = `<div class="bb-r"><button class="btn icon ghost" aria-label="${right ? "Hide" : "Show"} the right panel" title="${right ? "Hide" : "Show"} the right panel">${ic("right")}</button></div>`;
  let m = "";
  if (c.hard === "offline") m = `<div class="live" role="group" aria-label="Live"><button class="lcap warn" aria-label="Offline, 1 change waiting">${ic("cloudoff", "xs")}<span>Offline</span></button></div>`;
  const mode = typeof bottomMode === "function" ? bottomMode(c) : "";
  if (mode) m = mode + m;
  return `<footer class="bottombar ${right ? "" : "noright"}">${l}<div class="bb-c">${m}</div>${r}</footer>`;
}


function render() {
  if (!DK.cur && !S.critic) initDeck();
  const root = document.documentElement;
  if (!S.critic && DK.none && !DK.free && !S.keys) {
    root.dataset.theme = S.theme; root.dataset.density = S.dens; root.removeAttribute("data-narrow");
    document.getElementById("app").innerHTML = noShot();
    strip(); return;
  }
  const c = ctx();
  root.dataset.theme = S.theme; root.dataset.density = S.dens;
  if (c.narrow) root.setAttribute("data-narrow", ""); else root.removeAttribute("data-narrow");
  if (S.critic) root.setAttribute("data-critic", "");
  const centre = renderCentre(c);
  const right = c.narrow && !c.forceRight ? "" : renderRight(c);
  const left = renderLeft(c);
  const ov = renderOverlays(c);
  document.getElementById("app").innerHTML = `<a class="skip" href="#centre">Skip to the list</a><div class="appbody"><div class="middle ${right ? "" : "noright"}"><main class="centre" aria-label="Contacts" id="centre">${centre}</main>${right}${left}</div>${topbar(c)}${bottombar(c, !!right)}</div>${ov}`;
  for (const [box, sc] of [["#railp", "#railp .rail"], ["#rpanel", "#rpanel .rp-body"]]) { const b = document.querySelector(box), s = document.querySelector(sc); if (b && s) b.toggleAttribute("data-overflow", s.scrollHeight > s.clientHeight + 2); }
  const rows = [...document.querySelectorAll("#centre [data-id]")];
  const keep = rows.find((n) => n.dataset.id === S.sel) || rows[0];
  rows.forEach((n) => n.setAttribute("tabindex", n === keep ? "0" : "-1"));
  if (typeof afterRender === "function") afterRender();
  markTry();
  strip();
}

/* ── Decisions: one at a time, and the picture follows the option you look at.
   Looking never writes: only the Pick button and Your words save, to the same store and in the same shape as before. ── */
const WALK = "walk13";
const WAITS = new Set(["K5", "K6", "K7", "K14", "K26"]); // they still describe K4 a's panels (g13's note); re-cut once K4 is settled
const UIKEY = "contacts-v4-r1-ui"; // which decision is open; never answers
const DK = { cur: null, opt: null, job: 0, list: false, free: false, none: false, view: false, tried: "", about: false };
const ALLCALLS = () => GROUPS.flatMap((g) => g.calls);
const ANS = {};
const CS = { hidden: false, store: "none", db: null, copied: false, scroll: 0, shown: null };
const cesc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
/* A saved pick counts only if it is one of the call's option letters. */
const pickOf = (cl, p) => { const a = ANS[cl.id], v = a && a.picks && a.picks[p.k]; return v && p.opts.some((o) => o.k === v) ? v : ""; };
const answered = (cl) => cl.parts.every((p) => pickOf(cl, p));
const groupName = (g) => (g.f ? `${g.f}. ${FR[g.f].n}` : g.n);
const parseSee = (s) => { const m = s.match(/^(\d+)(.*)$/); return { f: +m[1], v: m[2] }; };
const memo = (fn) => { let v; return () => (v === undefined ? (v = fn()) : v); };
const CALLS = memo(() => Object.fromEntries(ALLCALLS().map((cl) => [cl.id, cl])));
const GOF = memo(() => Object.fromEntries(GROUPS.flatMap((g) => g.calls.map((cl) => [cl.id, g]))));
const WALKG = memo(() => GROUPS.find((g) => g.id === WALK));
const DECK = memo(() => {
  const g13 = GROUPS.find((g) => g.id === "g13");
  const secs = [{ n: "Now: one screen, with Mike", items: [WALK, ...g13.calls.map((cl) => cl.id)] }];
  for (const g of GROUPS) if (g !== g13 && g.id !== WALK) secs.push({ n: g.f ? FR[g.f].n : g.n.replace(/ \(read first\)$/, ""), sub: g.sub, items: g.calls.map((cl) => cl.id) });
  return secs;
});
const ORDER = memo(() => DECK().flatMap((s) => s.items));
const secOf = (id) => DECK().find((s) => s.items.includes(id));
/* Which options each screen draws, for "Also on this screen". */
const SEEBY = memo(() => { const m = {}; for (const cl of ALLCALLS()) for (const p of cl.parts) for (const o of p.opts) if (o.see) (m[o.see] = m[o.see] || []).push(`${cl.id} ${o.k}`); return m; });

/* The picture for one option: its own drawing; else the closest drawn option of the same call; else the frame it belongs to; else none. */
function screenOf(cl, k) {
  const p = cl.parts[0];
  const o = p.opts.find((x) => x.k === k);
  if (o && o.see) return { see: o.see, own: true };
  const alt = p.opts.find((x) => x.k === p.rec && x.see) || p.opts.find((x) => x.see);
  if (alt) return { see: alt.see, via: alt.k };
  const g = GOF()[cl.id];
  if (g && g.f) return { see: `${g.f}a`, frame: true };
  return null;
}
function show(f, v) { S.f = f; S.v = v; S.sel = null; S.item = null; S.itemFor = null; S.fv = 0; S.dd = false; S.vk = (S.vk || 0) + 1; if (S.hard !== "narrow") S.hard = ""; DK.tried = ""; }
function showSee(see) { const { f, v } = parseSee(see); show(f, v); }
function saveUi() { try { localStorage.setItem(UIKEY, JSON.stringify({ cur: DK.cur })); } catch (e) { /* no storage */ } }
function initDeck() {
  let cur = WALK;
  try { const u = JSON.parse(localStorage.getItem(UIKEY) || "{}"); if (u.cur && (u.cur === WALK || CALLS()[u.cur])) cur = u.cur; } catch (e) { /* no storage */ }
  openCall(cur, null, true);
}
function openCall(id, opt, quiet) {
  DK.cur = id; DK.list = false; DK.about = false;
  if (id === WALK) DK.job = opt != null ? +opt : 0;
  else {
    // Open on the recommended option when it has a screen (a saved pick keeps its tag); else the saved pick, the recommendation, the first.
    const cl = CALLS()[id], p = cl.parts[0], recDrawn = p.opts.some((o) => o.k === p.rec && o.see);
    DK.opt = (opt && p.opts.some((o) => o.k === opt) && opt) || (recDrawn ? p.rec : pickOf(cl, p) || p.rec || p.opts[0].k);
  }
  apply(quiet);
}
function apply(quiet) {
  DK.free = false; saveUi();
  if (DK.cur === WALK) { DK.none = false; showSee(WALKG().walk[DK.job][1]); }
  else { const sc = screenOf(CALLS()[DK.cur], DK.opt); DK.none = !sc; if (sc) showSee(sc.see); else if (S.hard !== "narrow") S.hard = ""; }
  if (!quiet) render();
}
const curKey = () => `${S.f}${S.v}`;
const scode = (k) => `<span class="scode">${k}</span>`;
const scName = (k) => { const { f, v } = parseSee(k); return `${esc(FR[f].n)}, ${esc(FR[f].v[v])}`; };
const klink = (id, opt, label) => `<button class="klink" data-dopen="${id}${opt ? "|" + opt : ""}">${label || id + (opt ? " " + opt : "")}</button>`;
const linkK = (html, self) => html.replace(/\bK\d{1,2}\b/g, (m) => (CALLS()[m] && m !== self ? klink(m) : m));
const atDate = (id) => { const at = ANS[id] && ANS[id].at; if (!at) return ""; const d = new Date(at); return isNaN(d) ? "" : `, ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`; };
const saveLine = () => (CS.store === "db" ? "Saved as you go; Claude reads it directly." : CS.store === "local" ? "Saved in this browser only: use Copy answers and paste them in chat." : "");
const noShot = () => { const cl = CALLS()[DK.cur]; return `<div class="noshot"><div><b>${cl.id} has no screen</b><p>It's decided in words: read the options on the right and pick one.</p></div></div>`; };

/* Outline what to click until the first click in the app. */
function markTry() {
  if (S.critic) return;
  const k = curKey(), t = TRY[k];
  if (!t || !t.hl || DK.tried === k) return;
  document.querySelectorAll(t.hl).forEach((n) => n.setAttribute("data-try", ""));
}

function strip() {
  if (S.critic) return;
  document.getElementById("capNow").innerHTML = capText();
  const hs = HARD.find(([k]) => k === S.hard);
  document.getElementById("stateChip").innerHTML = S.hard && !(DK.none && !DK.free) ? `<button class="schip" data-h="" aria-label="${esc(hs[1])} is on. Back to normal">${esc(hs[1])}${ic("x", "xs")}</button>` : "";
  vmenu();
  callsPanel();
}
function capText() {
  const k = curKey();
  if (DK.free) return `Browsing ${scode(k)} ${scName(k)} <button class="cbtn" data-dact="back">Back to ${DK.cur === WALK ? "the walkthrough" : DK.cur}</button>`;
  if (DK.cur === WALK) return `<b>Walkthrough, job ${DK.job + 1}</b> ${scode(k)} ${scName(k)}`;
  const cl = CALLS()[DK.cur];
  if (DK.none) return `<b>${cl.id}</b> has no screen`;
  const sc = screenOf(cl, DK.opt);
  if (sc.own) return `<b>${cl.id} ${DK.opt}</b> on screen ${scode(k)} ${scName(k)}`;
  if (sc.via) return `<b>${cl.id} ${DK.opt}</b> isn't drawn. On screen: <b>${cl.id} ${sc.via}</b> ${scode(k)}`;
  return `<b>${cl.id}</b> isn't drawn. On screen: the frame it belongs to ${scode(k)} ${esc(FR[S.f].n)}`;
}

function vmenu() {
  const m = document.getElementById("vmenu");
  document.getElementById("viewBtn").setAttribute("aria-expanded", String(DK.view));
  m.hidden = !DK.view;
  if (!DK.view) return;
  const seg = (items, cur, attr) => `<div class="pseg">${items.map(([k, n]) => `<button aria-pressed="${k === cur}" data-${attr}="${k}">${n}</button>`).join("")}</div>`;
  const by = SEEBY();
  m.innerHTML = `<div class="vm-sec"><div class="vm-h">Check a state</div>${seg(HARD, S.hard, "h")}</div>`
    + `<div class="vm-sec vm-two"><div><div class="vm-h">Theme</div>${seg([["dark", "Dark"], ["light", "Light"]], S.theme, "t")}</div><div><div class="vm-h">Density</div>${seg([["comfortable", "Comfortable"], ["compact", "Compact"], ["dense", "Dense"]], S.dens, "d")}</div></div>`
    + `<div class="vm-sec"><div class="vm-h">All screens <span class="t3">to browse; the decision on the right stays open</span></div><div class="vm-frames">${Object.keys(FR).map((f) => `<div class="vm-f"><span class="vm-fn">${f}. ${esc(FR[f].n)}</span><span class="pseg">${Object.keys(FR[f].v).map((v) => { const k = f + v, on = curKey() === k && (DK.free || !DK.none); return `<button aria-pressed="${on}" data-browse="${k}" title="${esc(FR[f].v[v])}${by[k] ? ". Draws " + by[k].join(", ") : ""}">${k}</button>`; }).join("")}</span></div>`).join("")}</div></div>`;
}

function callsPanel() {
  const el = document.getElementById("calls");
  if (!el || S.critic || !DK.cur) return;
  const old = el.querySelector(".dk-body");
  if (old) CS.scroll = old.scrollTop;
  el.hidden = CS.hidden;
  document.getElementById("callsToggle").setAttribute("aria-pressed", String(!CS.hidden));
  if (CS.hidden) return;
  const all = ALLCALLS(), done = all.filter(answered).length;
  const back = DK.cur === WALK ? "the walkthrough" : DK.cur;
  let h = `<div class="dk-head"><button class="cbtn" data-dact="list" aria-pressed="${DK.list}">${DK.list ? `${ic("left", "xs")} Back to ${back}` : "All decisions"}</button><span class="t3 num">${done} of ${all.length} answered</span><span class="grow"></span><button class="cbtn" data-cact="copy">${CS.copied ? "Copied" : "Copy answers"}</button></div>`;
  h += DK.list ? listView() : DK.cur === WALK ? walkCard() : callCard(CALLS()[DK.cur]);
  el.innerHTML = h;
  const body = el.querySelector(".dk-body");
  const key = DK.list ? "list" : DK.cur;
  if (body) {
    if (CS.shown === key) body.scrollTop = CS.scroll;
    else if (DK.list) { const cur = body.querySelector('[aria-current="true"]'); body.scrollTop = cur ? Math.max(0, cur.offsetTop - body.offsetTop - 120) : 0; }
    else body.scrollTop = 0;
  }
  CS.shown = key;
}

const browseHead = (base) => `<p><b>Browsing</b> ${scode(curKey())} ${scName(curKey())}. <button class="klink" data-dact="back">Back to ${base}</button></p>`;
function shownBox(see, head) {
  const { f, v } = parseSee(see);
  const t = TRY[see];
  let h = `<div class="dk-shown">${head}`;
  h += t ? `<p class="dk-try"><b>${t.lead}:</b> ${esc(t.t)}</p>` : `<p class="dk-try"><b>A picture</b> to read.</p>`;
  return h;
}
function aboutBox(see, self) {
  const { f, v } = parseSee(see);
  let h = "";
  const also = (SEEBY()[see] || []).filter((x) => x !== self);
  if (also.length) h += `<p class="t3">Also on this screen: ${also.map((x) => { const [id, o] = x.split(" "); return klink(id, o); }).join(" ")}</p>`;
  const sib = Object.keys(FR[f].v).filter((x) => x !== v);
  const note = FR[f].note && FR[f].note[v] ? `<p>${FR[f].note[v]}</p>` : "";
  const more = sib.length ? `<div class="dk-sib"><span>Other screens in frame ${f}, to browse:</span>${sib.map((x) => `<button class="klink" data-browse="${f}${x}">${f}${x}</button> ${esc(FR[f].v[x])}`).join("<br>")}</div>` : "";
  if (note || more) h += `<details class="dk-about"${DK.about ? " open" : ""}><summary>About this screen</summary>${note}${more}</details>`;
  return h + `</div>`;
}
function callCard(cl) {
  const sec = secOf(cl.id), a = ANS[cl.id] || { picks: {}, note: "" };
  let h = `<div class="dk-body"><div class="dk-sec t3">${esc(sec.n)}, ${sec.items.indexOf(cl.id) + 1} of ${sec.items.length}</div><h2 class="dk-t">${cl.star ? "★ " : ""}${cl.id}. ${cesc(cl.t)}</h2>`;
  if (WAITS.has(cl.id)) h += `<p class="dk-wait">Waits for ${klink("K4")}: it still describes K4 a's panels and gets redrawn once K4 is settled.</p>`;
  for (const p of cl.parts) {
    const pick = pickOf(cl, p);
    h += `<p class="dk-q">${cesc(p.q)}</p><div class="dk-opts">`;
    for (const o of p.opts) {
      const on = DK.opt === o.k;
      h += `<button class="dopt" data-dview="${o.k}" aria-pressed="${on}"><span class="dk-k">${o.k}</span><span class="dk-l">${cesc(o.l)}<span class="dk-tags">${o.k === p.rec ? '<span class="rec">Recommended</span>' : ""}${pick === o.k ? `<span class="rec mine">Your pick${atDate(cl.id)}</span>` : ""}${o.see ? "" : '<span class="t3">Not drawn</span>'}</span></span></button>`;
      if (!on) continue;
      const sc = screenOf(cl, o.k);
      if (DK.free) { h += shownBox(curKey(), browseHead(sc ? sc.see : cl.id)) + aboutBox(curKey(), ""); continue; }
      if (!sc) { h += `<div class="dk-shown"><p class="dk-try"><b>No screen:</b> this one is decided in words.</p></div>`; continue; }
      const head = sc.own ? `<p><b>On screen</b> ${scode(sc.see)} ${scName(sc.see)}</p>` : sc.via ? `<p><b>${o.k} isn't drawn.</b> On screen to compare: ${sc.via} ${scode(sc.see)} ${scName(sc.see)}</p>` : `<p><b>Not drawn.</b> On screen: the frame it belongs to ${scode(sc.see)} ${scName(sc.see)}</p>`;
      h += shownBox(sc.see, head) + aboutBox(sc.see, `${cl.id} ${sc.own ? o.k : sc.via || ""}`);
    }
    h += `</div><div class="dk-act">${pick === DK.opt ? `<span class="dk-picked">${ic("check", "xs")}${DK.opt} is your pick</span>` : `<button class="pbtn" data-dpick="${cl.id}|${p.k}|${DK.opt}">Pick ${DK.opt}</button>`}<span class="t3">${saveLine()}</span></div>`;
    h += `<label class="cnote"><span class="t3">Your words (optional)</span><textarea rows="2" data-cnote="${cl.id}">${cesc(a.note || "")}</textarea></label>`;
    if (p.why) h += `<p class="cwhy t3">Why: ${linkK(cesc(p.why), cl.id)}</p>`;
  }
  return h + `</div>` + foot(cl.id);
}
function walkCard() {
  const g = WALKG(), sec = secOf(WALK);
  let h = `<div class="dk-body"><div class="dk-sec t3">${esc(sec.n)}, 1 of ${sec.items.length}</div><h2 class="dk-t">${cesc(g.n)}</h2><p class="dk-q">${cesc(g.sub)}</p><div class="dk-opts">`;
  g.walk.forEach(([t, see], i) => {
    const on = DK.job === i;
    h += `<button class="dopt" data-djob="${i}" aria-pressed="${on}"><span class="dk-k">${i + 1}</span><span class="dk-l">${cesc(t)}</span></button>`;
    if (on) h += DK.free ? shownBox(curKey(), browseHead(see)) + aboutBox(curKey(), "") : shownBox(see, `<p><b>Starts at</b> ${scode(see)} ${scName(see)}</p>`) + aboutBox(see, "");
  });
  const narrow = S.hard === "narrow";
  h += `</div><div class="dk-act"><button class="cbtn" data-h="${narrow ? "" : "narrow"}" aria-pressed="${narrow}">1024×700 ${narrow ? "on" : "off"}</button><span class="t3">For the job you do again in a small window.</span></div><p class="t3">Nothing to pick here. Next: ${klink("K4")} and ${klink("K69")} to K76.</p></div>`;
  return h + foot(WALK);
}
function listView() {
  let h = `<div class="dk-body dk-list">`;
  for (const s of DECK()) {
    const calls = s.items.filter((id) => id !== WALK).map((id) => CALLS()[id]);
    h += `<h3 class="dk-lh"><span>${esc(s.n)}</span><span class="t3 num">${calls.filter(answered).length}/${calls.length}</span></h3>${s.sub ? `<p class="dk-lsub t3">${cesc(s.sub)}</p>` : ""}`;
    for (const id of s.items) {
      if (id === WALK) { h += `<button class="dk-li" data-dopen="${WALK}" aria-current="${DK.cur === WALK}"><span class="dk-dot walk" aria-hidden="true"></span><span class="dk-id"></span><span class="dk-lt">Walkthrough with Mike, ${WALKG().walk.length} jobs</span></button>`; continue; }
      const cl = CALLS()[id], done = answered(cl), pk = done ? pickOf(cl, cl.parts[0]) : "";
      h += `<button class="dk-li${done ? " done" : ""}" data-dopen="${id}" aria-current="${DK.cur === id}"><span class="dk-dot" aria-hidden="true"></span><span class="dk-id num">${id}</span><span class="dk-lt">${cl.star ? "★ " : ""}${cesc(cl.t)}</span><span class="t3 dk-lm">${done ? `${pk}<span class="sr">, answered</span>` : WAITS.has(id) ? "waits for K4" : ""}</span></button>`;
    }
  }
  return h + `</div>`;
}
function foot(id) {
  const o = ORDER(), i = o.indexOf(id), pv = o[i - 1], nx = o[i + 1];
  const nm = (x) => (x === WALK ? "Walkthrough" : x);
  const nextOpen = o.slice(i + 1).find((x) => x !== WALK && !answered(CALLS()[x]));
  return `<div class="dk-foot">${pv ? `<button class="cbtn" data-dopen="${pv}">${ic("left", "xs")}${nm(pv)}</button>` : ""}<span class="grow"></span>${nextOpen && nextOpen !== nx ? `<button class="cbtn" data-dopen="${nextOpen}">Next unanswered: ${nextOpen}</button>` : ""}${nx ? `<button class="cbtn" data-dopen="${nx}">${nm(nx)}${ic("right", "xs")}</button>` : ""}</div>`;
}

function answersText() {
  const lines = [`${TITLE} answers`];
  for (const g of GROUPS) {
    if (!g.calls.length) continue;
    lines.push("", `[${groupName(g)}]`);
    for (const cl of g.calls) {
      const a = ANS[cl.id] || { picks: {} };
      const parts = cl.parts.map((p) => { const k = pickOf(cl, p); const o = p.opts.find((x) => x.k === k); return (cl.parts.length > 1 ? p.k + ": " : "") + (o ? `${o.k} (${o.l})` : "—"); });
      lines.push(`${cl.id}: ${parts.join("; ")}${a.note ? " — " + a.note : ""}`);
    }
  }
  return lines.join("\n");
}

async function saveAnswer(id) {
  const a = ANS[id]; if (!a) return;
  const body = { picks: a.picks || {}, note: a.note || "", at: new Date().toISOString() };
  a.at = body.at;
  if (CS.db) { try { await CS.db.doc(`${DBCOL}/` + id).set(body); return; } catch (e) { CS.store = "local"; } }
  try { localStorage.setItem(LSKEY, JSON.stringify(ANS)); } catch (e) { /* no storage */ }
}

/* A click in the app counts as trying the screen: the outline goes. Registered before the frames' own capture listeners. */
document.addEventListener("click", (ev) => {
  if (ev.target.closest && ev.target.closest("#app") && TRY[curKey()]) { DK.tried = curKey(); document.querySelectorAll("#app [data-try]").forEach((n) => n.removeAttribute("data-try")); }
}, true);
document.addEventListener("toggle", (ev) => { if (ev.target.classList && ev.target.classList.contains("dk-about")) DK.about = ev.target.open; }, true);

/* The strip, the View menu and the decision panel. */
document.addEventListener("click", (ev) => {
  const inside = ev.target.closest && ev.target.closest("#vmenu, #viewBtn");
  if (DK.view && !inside) { DK.view = false; vmenu(); }
  const t = ev.target.closest && ev.target.closest("#calls button, #strip button"); if (!t) return;
  ev.stopPropagation();
  const d = t.dataset;
  if (t.id === "callsToggle") { CS.hidden = !CS.hidden; render(); return; }
  if (t.id === "viewBtn") { DK.view = !DK.view; vmenu(); return; }
  if (d.h !== undefined) { S.hard = d.h; if (S.f !== 13) S.sel = null; render(); return; }
  if (d.t) { S.theme = d.t; render(); return; }
  if (d.d) { S.dens = d.d; render(); return; }
  if (d.browse) { showSee(d.browse); DK.free = true; render(); return; }
  if (d.dact === "back") { apply(); return; }
  if (d.dact === "list") { DK.list = !DK.list; callsPanel(); return; }
  if (d.cact === "copy") {
    const txt = answersText();
    const done = () => { CS.copied = true; callsPanel(); setTimeout(() => { CS.copied = false; callsPanel(); }, 1600); };
    try { navigator.clipboard.writeText(txt).then(done, () => fallbackCopy(txt)); } catch (e) { fallbackCopy(txt); }
    return;
  }
  if (d.dopen) { const [id, o] = d.dopen.split("|"); openCall(id, o || null); return; }
  if (d.dview) { const p = CALLS()[DK.cur].parts[0]; if (!p.opts.some((o) => o.k === d.dview)) return; DK.opt = d.dview; DK.about = false; apply(); return; }
  if (d.djob !== undefined) { DK.job = +d.djob; DK.about = false; apply(); return; }
  if (d.dpick) {
    const [id, pk, ok] = d.dpick.split("|");
    const a = (ANS[id] = ANS[id] || { picks: {}, note: "" });
    a.picks = { ...a.picks, [pk]: ok };
    callsPanel(); saveAnswer(id);
  }
}, true);
function fallbackCopy(txt) {
  const ta = document.createElement("textarea"); ta.value = txt; ta.className = "copybox"; document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); CS.copied = ok; } catch (e) { /* leave it selected */ }
  if (ok) ta.remove(); else setTimeout(() => ta.remove(), 4000);
  callsPanel();
}
document.addEventListener("input", (ev) => { const id = ev.target.dataset && ev.target.dataset.cnote; if (!id) return; const a = (ANS[id] = ANS[id] || { picks: {}, note: "" }); a.note = ev.target.value; });
document.addEventListener("change", (ev) => { const id = ev.target.dataset && ev.target.dataset.cnote; if (id) saveAnswer(id); });

(async function loadAnswers() {
  try { const raw = localStorage.getItem(LSKEY); if (raw) Object.assign(ANS, JSON.parse(raw)); CS.store = "local"; } catch (e) { CS.store = "local"; }
  const use = window.claude && window.claude.use;
  if (!use) { setTimeout(callsPanel, 0); return; } // after the rest of the page has loaded (S is defined in frames.js)
  let db = null; try { db = await window.claude.use("db"); } catch (e) { db = null; }
  if (!db) { callsPanel(); return; }
  CS.db = db; CS.store = "db";
  db.collection(DBCOL).onSnapshot((snap) => {
    for (const d of snap.docs) { const b = d.data(); if (b) ANS[d.id] = { picks: { ...(b.picks || {}) }, note: typeof b.note === "string" ? b.note : "", at: typeof b.at === "string" ? b.at : "" }; }
    if (!document.activeElement || !document.activeElement.dataset || !document.activeElement.dataset.cnote) callsPanel();
  }, () => { CS.store = "local"; callsPanel(); });
})();

/* ── Interaction ──────────────────────────────────────────────────── */
/* Keys still jump between frames: that is browsing, and the decision on the right stays open. */
function go(f, v) { show(f, v || Object.keys(FR[f].v)[0]); DK.free = true; render(); }
document.addEventListener("click", (ev) => {
  const t = ev.target.closest("button, [role=button][data-id]"); if (!t) { if (S.dd) { S.dd = false; render(); } return; }
  if (t.id === "rpsw") { S.dd = !S.dd; return render(); }
  if (t.id === "keysclose") { S.keys = false; return render(); }
  if (t.dataset.view) { S.dd = false; return render(); }
  if (t.dataset.id) { S.sel = t.dataset.id; const keep = t.dataset.id; render(); const n = document.querySelector(`#centre [data-id="${keep}"]`); if (n) n.focus(); }
});
document.addEventListener("keydown", (ev) => {
  if (ev.target.matches && ev.target.matches("input, textarea")) return;
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const k = ev.key;
  if (/^[1-9]$/.test(k)) { if (FR[+k]) go(+k); ev.preventDefault(); return; }
  if (k === "0" && FR[10]) { go(10); ev.preventDefault(); return; }
  if ((k === "d" || k === "D") && FR[11]) { go(11); ev.preventDefault(); return; }
  if ((k === "b" || k === "B") && FR[12]) { go(12); ev.preventDefault(); return; }
  if ((k === "o" || k === "O") && FR[13]) { go(13); ev.preventDefault(); return; }
  if (k === "?") { S.keys = !S.keys; render(); return; }
  if (k === "v" || k === "V") { const ks = Object.keys(FR[S.f].v); go(S.f, ks[(ks.indexOf(S.v) + 1) % ks.length]); return; }
  if (k === "j" || k === "k" || k === "ArrowDown" || k === "ArrowUp") {
    const list = [...document.querySelectorAll("#centre [data-id]")]; if (!list.length) return;
    let i = list.findIndex((n) => n.dataset.id === S.sel); const fwd = k === "j" || k === "ArrowDown";
    i = fwd ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1);
    S.sel = list[i].dataset.id; render(); const n = document.querySelector(`#centre [data-id="${S.sel}"]`); if (n) n.focus(); ev.preventDefault(); return;
  }
  if (k === "Escape") { S.dd = false; S.keys = false; DK.view = false; render(); return; }
});
window.addEventListener("resize", () => render());
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => render());
