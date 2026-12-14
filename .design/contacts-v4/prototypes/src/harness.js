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
  const c = ctx();
  const root = document.documentElement;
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
  strip();
}

function strip() {
  if (S.critic) return;
  const F = FR[S.f];
  document.getElementById("capCalls").innerHTML = `<b>${S.f}. ${esc(F.n)}</b>, calls ${F.calls}. <b>${S.v.toUpperCase()}</b>: ${esc(F.v[S.v])}`;
  document.getElementById("capNote").innerHTML = (F.note && F.note[S.v]) || "";
  document.getElementById("frameSeg").innerHTML = Object.keys(FR).map((k) => `<button aria-pressed="${+k === S.f}" data-f="${k}">${k} ${esc(FR[k].n)}</button>`).join("");
  document.getElementById("varSeg").innerHTML = Object.keys(F.v).map((k) => `<button aria-pressed="${k === S.v}" data-v="${k}" title="${esc(F.v[k])}">${k.toUpperCase()} ${esc(F.v[k])}</button>`).join("");
  document.getElementById("hardSeg").innerHTML = HARD.map(([k, n]) => `<button aria-pressed="${k === S.hard}" data-h="${k}">${n}</button>`).join("");
  document.getElementById("themeSeg").innerHTML = ["dark", "light"].map((k) => `<button aria-pressed="${k === S.theme}" data-t="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("");
  document.getElementById("densSeg").innerHTML = [["comfortable", "Comfortable"], ["compact", "Compact"], ["dense", "Dense"]].map(([k, n]) => `<button aria-pressed="${k === S.dens}" data-d="${k}">${n}</button>`).join("");
  callsPanel();
}

/* ── The calls panel: answers save to the artifact's own store (Claude reads them back), or to this browser ── */
const ALLCALLS = () => GROUPS.flatMap((g) => g.calls);
const ANS = {};
const CS = { open: null, hidden: false, store: "none", db: null, copied: false, scroll: 0, shown: null };
const cesc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const answered = (cl) => { const a = ANS[cl.id]; return !!a && cl.parts.every((p) => a.picks && a.picks[p.k]); };
const groupName = (g) => (g.f ? `${g.f}. ${FR[g.f].n}` : g.n);
const parseSee = (s) => { const m = s.match(/^(\d+)(.*)$/); return { f: +m[1], v: m[2] }; };

function callsPanel() {
  const el = document.getElementById("calls");
  if (!el || S.critic) return;
  const keep = el.querySelector(".calls-body");
  if (keep) CS.scroll = keep.scrollTop;
  el.hidden = CS.hidden;
  document.getElementById("callsToggle").setAttribute("aria-pressed", String(!CS.hidden));
  if (CS.hidden) return;
  const fg = GROUPS.find((g) => g.f === S.f);
  const open = CS.open || (fg ? fg.id : GROUPS[0].id);
  const all = ALLCALLS();
  const done = all.filter(answered).length;
  const saved = CS.store === "db" ? "Saved as you go; Claude reads them directly." : CS.store === "local" ? "Saved in this browser only: use Copy answers and paste them in chat." : "";
  let h = `<div class="calls-head"><div class="calls-title"><b>Calls</b><span class="t3 num">${done} of ${all.length} answered</span><span class="grow"></span><button class="cbtn" data-cact="copy">${CS.copied ? "Copied" : "Copy answers"}</button><button class="cbtn" data-cact="hide" aria-label="Hide the calls panel">Hide</button></div><p class="t3">Calls are grouped by the frame that shows them. Pick an option; <b>See</b> switches the picture to the variant that shows it. ★ = load-bearing. ${saved}</p></div><div class="calls-body">`;
  for (const g of GROUPS) {
    const isOpen = g.id === open;
    const n = g.calls.filter(answered).length;
    if (g.walk) {
      h += `<section class="cgroup${isOpen ? " open" : ""}"><button class="cg-head" data-cgroup="${g.id}" aria-expanded="${isOpen}"><span class="cg-name">${cesc(g.n)}</span><span class="t3 num">${g.walk.length} jobs</span></button>`;
      if (isOpen) h += `<p class="t3 cg-sub">${cesc(g.sub)}</p><ol class="walk">${g.walk.map(([t, see]) => { const sv = parseSee(see); const here = sv.f === S.f && sv.v === S.v; return `<li><span>${cesc(t)}</span><button class="csee${here ? " here" : ""}" data-csee="${see}" aria-label="See frame ${sv.f} variant ${sv.v.toUpperCase()}">${here ? "Showing" : "Start at"} ${sv.f}${sv.v.toUpperCase()}</button></li>`; }).join("")}</ol>`;
      h += `</section>`; continue;
    }
    h += `<section class="cgroup${isOpen ? " open" : ""}"><button class="cg-head" data-cgroup="${g.id}" aria-expanded="${isOpen}"><span class="cg-name">${g.f ? `<span class="kbd">${g.f}</span>${cesc(FR[g.f].n)}` : cesc(g.n)}</span><span class="t3 num">${g.calls.map((cl) => cl.id).join(", ")}</span><span class="cg-count num${n === g.calls.length ? " full" : ""}">${n}/${g.calls.length}</span></button>`;
    if (isOpen) {
      if (g.sub) h += `<p class="t3 cg-sub">${cesc(g.sub)}</p>`;
      for (const cl of g.calls) {
        const a = ANS[cl.id] || { picks: {}, note: "" };
        h += `<article class="call${answered(cl) ? " done" : ""}" id="call-${cl.id}"><h3>${cl.star ? "★ " : ""}${cl.id}. ${cesc(cl.t)}${cl.cut ? ` <span class="rec">${cesc(cl.cut)}</span>` : ""}</h3>`;
        for (const p of cl.parts) {
          h += `<p class="cq">${cesc(p.q)}</p><div class="copts" role="radiogroup" aria-label="${cl.id}${cl.parts.length > 1 ? " " + p.k : ""}">`;
          for (const o of p.opts) {
            const on = a.picks && a.picks[p.k] === o.k;
            const sv = o.see ? parseSee(o.see) : null;
            const here = sv && sv.f === S.f && sv.v === S.v;
            h += `<div class="copt"><button role="radio" aria-checked="${on}" class="cpick" data-cpick="${cl.id}|${p.k}|${o.k}"><span class="rdot" aria-hidden="true"></span><span><b class="ok">${o.k}</b> ${cesc(o.l)}${o.k === p.rec ? ' <span class="rec">Recommended</span>' : ""}</span></button>${sv ? `<button class="csee${here ? " here" : ""}" data-csee="${o.see}" aria-label="See frame ${sv.f} variant ${sv.v.toUpperCase()}">${here ? "Showing" : "See"} ${sv.f}${sv.v.toUpperCase()}</button>` : ""}</div>`;
          }
          h += `</div>${p.why ? `<p class="cwhy t3">Why: ${cesc(p.why)}</p>` : ""}`;
        }
        h += `<label class="cnote"><span class="t3">Your words (optional)</span><textarea rows="2" data-cnote="${cl.id}">${cesc(a.note || "")}</textarea></label></article>`;
      }
    }
    h += `</section>`;
  }
  h += `</div>`;
  el.innerHTML = h;
  const body = el.querySelector(".calls-body");
  if (body) {
    const sec = body.querySelector(".cgroup.open");
    if (CS.shown !== open && sec) body.scrollTop = Math.max(0, sec.offsetTop - body.offsetTop);
    else body.scrollTop = CS.scroll;
  }
  CS.shown = open;
}

function answersText() {
  const lines = [`${TITLE} answers`];
  for (const g of GROUPS) {
    if (!g.calls.length) continue;
    lines.push("", `[${groupName(g)}]`);
    for (const cl of g.calls) {
      const a = ANS[cl.id] || { picks: {} };
      const parts = cl.parts.map((p) => { const k = a.picks && a.picks[p.k]; const o = p.opts.find((x) => x.k === k); return (cl.parts.length > 1 ? p.k + ": " : "") + (o ? `${o.k} (${o.l})` : "—"); });
      lines.push(`${cl.id}: ${parts.join("; ")}${a.note ? " — " + a.note : ""}`);
    }
  }
  return lines.join("\n");
}

async function saveAnswer(id) {
  const a = ANS[id]; if (!a) return;
  const body = { picks: a.picks || {}, note: a.note || "", at: new Date().toISOString() };
  if (CS.db) { try { await CS.db.doc(`${DBCOL}/` + id).set(body); return; } catch (e) { CS.store = "local"; } }
  try { localStorage.setItem(LSKEY, JSON.stringify(ANS)); } catch (e) { /* no storage */ }
}

document.addEventListener("click", (ev) => {
  const t = ev.target.closest("#calls button, #callsToggle"); if (!t) return;
  ev.stopPropagation();
  if (t.id === "callsToggle") { CS.hidden = !CS.hidden; render(); return; }
  if (t.dataset.cact === "hide") { CS.hidden = true; render(); return; }
  if (t.dataset.cact === "copy") {
    const txt = answersText();
    const done = () => { CS.copied = true; callsPanel(); setTimeout(() => { CS.copied = false; callsPanel(); }, 1600); };
    try { navigator.clipboard.writeText(txt).then(done, () => fallbackCopy(txt)); } catch (e) { fallbackCopy(txt); }
    return;
  }
  if (t.dataset.cgroup) {
    const g = GROUPS.find((x) => x.id === t.dataset.cgroup);
    const fg = GROUPS.find((x) => x.f === S.f); const open = CS.open || (fg ? fg.id : GROUPS[0].id);
    if (g.id === open) { CS.open = "__none"; callsPanel(); return; }
    if (g.f) { go(g.f); return; }
    CS.open = g.id; callsPanel(); return;
  }
  if (t.dataset.csee) { const fg = GROUPS.find((x) => x.f === S.f); const cur = CS.open || (fg ? fg.id : GROUPS[0].id); const { f, v } = parseSee(t.dataset.csee); S.f = f; S.v = v; S.sel = null; S.dd = false; S.fv = 0; S.vk = (S.vk || 0) + 1; S.item = null; CS.open = cur; render(); return; }
  if (t.dataset.cpick) {
    const [id, pk, ok] = t.dataset.cpick.split("|");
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
    for (const d of snap.docs) { const b = d.data(); if (b) ANS[d.id] = { picks: { ...(b.picks || {}) }, note: typeof b.note === "string" ? b.note : "" }; }
    if (!document.activeElement || !document.activeElement.dataset || !document.activeElement.dataset.cnote) callsPanel();
  }, () => { CS.store = "local"; callsPanel(); });
})();

/* ── Interaction ──────────────────────────────────────────────────── */
function go(f, v) { CS.open = null; S.fv = 0; S.vk = (S.vk || 0) + 1; S.item = null; S.f = f; S.v = v || Object.keys(FR[f].v)[0]; S.sel = null; S.dd = false; render(); }
document.addEventListener("click", (ev) => {
  const t = ev.target.closest("button, [role=button][data-id]"); if (!t) { if (S.dd) { S.dd = false; render(); } return; }
  if (t.dataset.f) return go(+t.dataset.f);
  if (t.dataset.v) { S.v = t.dataset.v; S.sel = null; S.fv = 0; S.vk = (S.vk || 0) + 1; S.item = null; return render(); }
  if (t.dataset.h !== undefined) { S.hard = t.dataset.h; if (S.f !== 13) S.sel = null; return render(); }
  if (t.dataset.t) { S.theme = t.dataset.t; return render(); }
  if (t.dataset.d) { S.dens = t.dataset.d; return render(); }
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
  if (k === "v" || k === "V") { const ks = Object.keys(FR[S.f].v); S.v = ks[(ks.indexOf(S.v) + 1) % ks.length]; S.sel = null; S.fv = 0; S.vk = (S.vk || 0) + 1; S.item = null; render(); return; }
  if (k === "j" || k === "k" || k === "ArrowDown" || k === "ArrowUp") {
    const list = [...document.querySelectorAll("#centre [data-id]")]; if (!list.length) return;
    let i = list.findIndex((n) => n.dataset.id === S.sel); const fwd = k === "j" || k === "ArrowDown";
    i = fwd ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1);
    S.sel = list[i].dataset.id; render(); const n = document.querySelector(`#centre [data-id="${S.sel}"]`); if (n) n.focus(); ev.preventDefault(); return;
  }
  if (k === "Escape") { S.dd = false; S.keys = false; render(); return; }
});
window.addEventListener("resize", () => render());
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => render());
