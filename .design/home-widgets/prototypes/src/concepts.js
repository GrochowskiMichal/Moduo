/* ================= widget concepts (overnight pass, agent's ideas) ================= */
DATA.client = "Northwind";
DATA.hub = [
  { ic: "cal", t: "Northwind check-in", m: "Today 15:30" },
  { ic: "mail", t: "Jonas: the revised scope looks good", m: "09:12" },
  { ic: "chat", t: "#northwind: 2 new messages", m: "10:20" },
  { ic: "check", t: "Send Northwind the revised scope", m: "Today" },
];
const X = {
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5V8h4M10 12h5M10 16h5"/></svg>',
  timer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M10 2.5h4"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6.5h10M10 12h10M10 17.5h10M4 6.5l1.2 1.2L7.5 5.3M4 12l1.2 1.2L7.5 10.8"/><circle cx="5.5" cy="17.5" r="1.3"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.6 4-5.3 7.5-5.3s6.3 1.7 7.5 5.3"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};
const ICON = (k) => `<span style="width:15px;height:15px;color:var(--muted);flex:none;display:grid;margin-top:2px">${I[k] || X[k]}</span>`;
const row2 = (lead, t, s, tail = "") => `<div class="row">${lead}<div class="tx"><span class="t">${esc(t)}</span><span class="s">${s}</span></div>${tail}</div>`;
const chip = (label) => `<span class="btnx" style="height:24px;padding:0 8px;font-size:12px">${esc(label)}</span>`;
const primary = (label) => `<span class="btnx" style="background:var(--fg);color:var(--bg)">${esc(label)}</span>`;
const tight = (rows) => hpx(rows) < 160;
/* H46 (b): a list shows as many rows as fit its tile, at any window. pad = inner padding, title row + gap, then what's reserved below */
const fitN = (rows, rowH, reserve = 0, hasTitle = true) => Math.max(1, Math.floor((hpx(rows) - 30 - (hasTitle ? 30 : 0) - reserve) / rowH)); /* A3: below this height the title row gives way first */
const kick = (t) => `<span class="lab" style="font-size:12px">${esc(t)}</span>`;
const sp = (t) => `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0">${esc(t)}</span>`;
const first = (t) => `<span style="flex:none">${esc(t)}</span>`; /* A3: the date or time keeps its width and comes first */
const big = (n, size = 48) => `<div class="hero num" style="font-size:${size}px;font-weight:300">${n}</div>`;
let rnd = mulberry(7);
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---------- W53 Day close ---------- */
const CLOSE = [
  { ic: "check", t: "Review the Q1 hiring plan", s: [first("Due today"), sp("Task in Operations")], a: "Tomorrow" },
  { ic: "mail", t: "Jonas Weber: invoice question", s: [first("2 days"), sp("Mail without a reply")], a: "Reply" },
  { ic: "chat", t: "Ana in #design: can you look at v3?", s: [first("14:10"), sp("Asked you in chat")], a: "Reply" },
  { ic: "cal", t: "Northwind check-in", s: [first("15:30"), sp("Meeting with no notes")], a: "Notes" },
];
function dayCloseW(cols, rows, opts = {}) {
  if (opts.closed) return `<div class="w-in">${title("Close the day")}<div class="empty" style="text-align:left;place-content:end start"><b style="font-size:15px">Day closed at 18:12</b><span>Tomorrow starts with Standup at 09:30.</span></div></div>`;
  if (rows === 1) {
    const head = tight(1) ? "" : title("Close the day");
    return `<div class="w-in">${head}<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;gap:10px;min-height:0"><div style="display:flex;align-items:baseline;gap:8px;min-width:0">${big(4, tight(1) ? 32 : 40)}<span class="lab" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">loose ends</span></div><div style="display:flex;gap:8px;align-items:center;min-width:0"><span class="lab" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">2 replies, 1 meeting, 1 task</span>${primary("Close the day")}</div></div></div>`;
  }
  const n = fitN(rows, 44, 38), list = CLOSE.slice(0, n).map((x) => row2(ICON(x.ic), x.t, x.s.join(""), chip(x.a))).join("");
  return `<div class="w-in">${title("Close the day", `${CLOSE.length} left`)}<div class="lst">${list}</div><div style="display:flex;align-items:center;gap:10px;min-width:0"><span class="lab" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Tomorrow: Standup at 09:30</span>${primary("Close the day")}</div></div>`;
}

/* ---------- W54 At risk ---------- */
const RISK = [
  { t: "Northwind website copy", p: "Northwind", due: "Thu", need: 6, free: 2.5 },
  { t: "Q1 hiring plan", p: "Operations", due: "Fri", need: 3, free: 1.5 },
  { t: "Board update", p: "Operations", due: "Fri", need: 4, free: 3 },
];
const hm2 = (h) => (h % 1 ? `${Math.floor(h)}h ${Math.round((h % 1) * 60)}m` : `${h}h`);
function riskItem(r) {
  const pct = Math.round((r.free / r.need) * 100);
  return `<div style="display:grid;gap:5px;padding:6px 0;border-top:1px solid var(--hairline);min-width:0">
    <div style="display:flex;gap:10px;align-items:baseline;min-width:0"><span class="t" style="flex:1;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.t)}</span><span class="lab num" style="flex:none">${hm2(r.need - r.free)} short</span></div>
    <div style="height:4px;border-radius:2px;background:var(--fill)"><div style="width:${pct}%;height:100%;border-radius:2px;background:var(--fg)"></div></div>
    <div class="lab num" style="display:flex;gap:10px;min-width:0;white-space:nowrap;overflow:hidden">${first(`Due ${r.due}`)}${sp(`needs ${hm2(r.need)}, ${hm2(r.free)} free before then`)}</div></div>`;
}
function atRiskW(cols, rows, list = RISK) {
  if (rows === 1) return `<div class="w-in">${tight(1) ? "" : title("At risk", list.length)}<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;min-height:0">${riskItem(list[0]).replace("border-top:1px solid var(--hairline);", "")}</div></div>`;
  const n = fitN(rows, 66, 34);
  return `<div class="w-in">${title("At risk", list.length)}<div class="lst" style="gap:2px">${list.slice(0, n).map(riskItem).join("")}</div><div style="display:flex;justify-content:flex-end">${chip("Make room in Calendar")}</div></div>`;
}

/* ---------- W55 My promises ---------- */
const PROMISES = [
  { q: "I'll send the revised scope by Friday.", s: [first("Yesterday"), sp("Mail to Jonas Weber")], a: "Add for Fri" },
  { q: "Let me check with the printer and get back to you.", s: [first("Tue"), sp("#northwind")], a: "Add task" },
  { q: "I'll review Ana's v3 tomorrow morning.", s: [first("14:10"), sp("Chat with Ana Ruiz")], a: "Add for Wed" },
];
function promisesW(cols, rows, list = PROMISES) {
  const n = fitN(rows, 56), items = list.slice(0, n).map((x) => `<div class="row">${ICON(x.s[1].includes("Mail") ? "mail" : "chat")}<div class="tx"><span class="t" style="white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.35">${esc("“" + x.q + "”")}</span><span class="s">${x.s.join("")}</span></div>${chip(x.a)}</div>`).join("");
  return `<div class="w-in">${title("You said you would", list.length)}<div class="lst">${items}</div></div>`;
}

/* ---------- W56 Pulse (every touch with a client, as a grid) ---------- */
function touches(seed, weeks, quietFrom = -1) {
  const r = mulberry(seed), out = [];
  for (let w = 0; w < weeks; w++) { const col = []; for (let d = 0; d < 7; d++) { const wk = d < 5; let v = r() < (wk ? 0.55 : 0.08) ? 1 + Math.floor(r() * (r() < 0.3 ? 4 : 2)) : 0; if (quietFrom >= 0 && w >= quietFrom) v = r() < 0.04 ? 1 : 0; col.push(Math.min(4, v)); } out.push(col); }
  return out;
}
const shade = (v) => (v === 0 ? "color-mix(in oklab, var(--fg) 7%, transparent)" : `color-mix(in oklab, var(--fg) ${[0, 26, 45, 68, 92][v]}%, transparent)`);
function pulseW(cols, rows) {
  if (cols >= 4) {
    const C = [["Northwind", 11, -1, "2 days ago"], ["Kowal Studio", 23, 21, "5 weeks quiet"], ["Lisbon Coffee Co.", 31, -1, "Today"], ["Hala Partners", 41, -1, "6 days ago"], ["Ruiz Design", 52, -1, "Yesterday"], ["Wydawnictwo Żółta Łódź", 61, 24, "2 weeks quiet"]];
    const W = 26, cell = Math.max(6, Math.min(14, Math.floor((wpx(cols) - 36 - 150 - 110 - 20) / W) - 3));
    const rowsHtml = C.slice(0, fitN(rows, 38)).map(([n, seed, q, last]) => { const wk = touches(seed, W, q).map((c) => Math.min(4, Math.round(c.reduce((a, b) => a + b, 0) / 2))); return `<div class="row" style="align-items:center;padding-top:0;min-height:calc(var(--row-h,36px) + 2px)"><span class="t" style="flex:none;width:150px">${esc(n)}</span><span style="display:flex;gap:3px;flex:1;min-width:0">${wk.map((v) => `<i style="width:${cell}px;height:${cell}px;border-radius:3px;background:${shade(v)};flex:none"></i>`).join("")}</span><span class="lab num" style="flex:none;width:110px;text-align:right;${last.includes("quiet") ? "color:var(--fg)" : ""}">${esc(last)}</span></div>`; }).join("");
    return `<div class="w-in">${title("Clients", "Last 26 weeks")}<div class="lst" style="justify-content:space-between">${rowsHtml}</div></div>`;
  }
  const W = 26, grid = touches(11, W), avail = wpx(cols) - 36, cell = Math.max(5, Math.floor(avail / W) - 3);
  const t = tight(rows);
  const sq = `<div style="display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,${cell}px);gap:3px;margin-top:auto">${grid.map((c) => c.map((v) => `<i style="width:${cell}px;height:${cell}px;border-radius:2px;background:${shade(v)}"></i>`).join("")).join("")}</div>`;
  return `<div class="w-in">${t ? "" : title(DATA.client, "Every touch, 26 weeks")}${sq}<div class="lab" style="display:flex;justify-content:space-between;font-size:11px;white-space:nowrap;gap:8px"><span>June</span><span style="overflow:hidden;text-overflow:ellipsis">Last touch 2 days ago, mail</span></div></div>`;
}

/* ---------- W57 Pick up ---------- */
const PICK = [
  { ic: "mail", t: "Re: Logo files", s: [first("40 min ago"), sp("Unsent draft to Ana Ruiz")] },
  { ic: "note", t: "Northwind kickoff notes", s: [first("18:10"), sp("Stopped at “Open questions”")] },
  { ic: "timer", t: "Review the Q1 hiring plan", s: [first("12 min left"), sp("Focus paused")] },
  { ic: "list", t: "Onboarding email", s: [first("3 of 5"), sp("Checklist")] },
];
function pickUpW(cols, rows) {
  const n = Math.min(PICK.length, fitN(rows, 44, 0, !tight(rows)));
  return `<div class="w-in">${tight(rows) ? "" : title("Pick up")}<div class="lst">${PICK.slice(0, n).map((x) => row2(ICON(x.ic), x.t, x.s.join(""))).join("")}</div></div>`;
}

/* ---------- W58 On this day ---------- */
function onThisDayW(rows = 2) {
  const L = [
    { ic: "person", t: "You first met Jonas Weber", s: [first("Intro call"), sp("Northwind")] },
    { ic: "check", t: "You started Website relaunch", s: [first("Project"), sp("62% done now")] },
    { ic: "chat", t: "Decided: the brochure in two languages", s: [first("#marketing"), sp("Ana Ruiz marked it")] },
    { ic: "list", t: "You finished 14 tasks", s: [first("Busiest day"), sp("of December 2025")] },
  ];
  return `<div class="w-in">${title("A year ago today", "1 Dec 2025")}<div class="lst">${L.slice(0, fitN(rows, 44)).map((x) => row2(ICON(x.ic), x.t, x.s.join(""))).join("")}</div></div>`;
}

/* ---------- W59 Agent output pin ---------- */
function agentPinW(cols, rows, o = { name: "Morning mail sort", ran: "Ran 06:00", n: 4, what: "need you today", items: ["Jonas Weber: invoice question", "Printer: quote for the brochures", "Ana Ruiz: logo files", "Sam Kowal: signed contract"] }) {
  const t = tight(rows);
  if (rows === 1) return `<div class="w-in">${t ? "" : title(o.name, o.ran)}<div style="flex:1;display:flex;gap:16px;align-items:flex-end;min-height:0;min-width:0"><div style="flex:none">${big(o.n, t ? 36 : 48)}<div class="lab" style="white-space:nowrap">${esc(o.what)}</div></div><div class="lst" style="justify-content:flex-end;gap:4px;min-width:0">${o.items.slice(0, t ? 2 : 3).map((x) => `<span class="lab" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fg)">${esc(x)}</span>`).join("")}</div></div></div>`;
  return `<div class="w-in">${title(o.name, o.ran)}<div style="display:flex;align-items:baseline;gap:10px">${big(o.n, hpx(rows) < 300 ? 44 : 64)}<span class="lab">${esc(o.what)}</span></div><div class="lst">${o.items.slice(0, fitN(rows, 30, 64 + 10 + 34)).map((x) => `<div class="row" style="min-height:0;padding:6px 0;border-top:1px solid var(--hairline)"><span class="t">${esc(x)}</span></div>`).join("")}</div><div style="display:flex;justify-content:flex-end">${chip("Run again")}</div></div>`;
}

/* ---------- W60 People who matter ---------- */
function peopleW(rows = 2) {
  const P = [
    { who: "JW", n: "Jonas Weber", s: [first("Mail 09:12"), sp("The revised scope looks good")], k: "2 tasks" },
    { who: "AR", n: "Ana Ruiz", s: [first("Chat 14:10"), sp("Can you look at v3?")], k: "1 task" },
    { who: "SK", n: "Sam Kowal", s: [first("Thu 11:00"), sp("Meeting: contract review")], k: "" },
    { who: "MŻ", n: "Małgorzata Żółkiewska", s: [first("Mail Mon"), sp("Final logo files in every format")], k: "1 task" },
  ];
  return `<div class="w-in">${title("People who matter", 4)}<div class="lst">${P.slice(0, fitN(rows, 44)).map((p) => row2(`<span class="av" style="width:26px;height:26px;font-size:11px">${esc(p.who)}</span>`, p.n, p.s.join(""), p.k ? `<span class="lab num" style="flex:none;padding-top:2px">${esc(p.k)}</span>` : "")).join("")}</div></div>`;
}

/* ---------- faces for widgets you already have ---------- */
function rangeFaceW(cols, rows) { /* W07/W08: your usual band */
  const W = wpx(cols) - 36, t = tight(rows), H = t ? 46 : 70, days = ["Mon", "Tue", "Wed", "Thu", "Fri"], act = [3.2, 5.1, null, null, null], plan = [null, 5.1, 5.5, 4.5, 2], lo = 2, hi = 4, max = 7;
  const x = (i) => 12 + (i * (W - 24)) / 4, y = (h) => H - (h / max) * H;
  const band = `<rect x="0" y="${y(hi)}" width="${W}" height="${y(lo) - y(hi)}" rx="4" fill="var(--fill)"/>`;
  const line = (arr, dash) => { const pts = arr.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean); return `<polyline points="${pts.join(" ")}" fill="none" stroke="var(--fg)" stroke-width="1.6" ${dash ? 'stroke-dasharray="3 4" opacity=".6"' : ""}/>`; };
  const dots = act.map((v, i) => (v == null ? "" : `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="var(--fg)"/>`)).join("");
  const labels = days.map((d, i) => `<text x="${x(i)}" y="${H + 15}" font-size="11" text-anchor="middle" fill="var(--subtle)" font-family="Geist">${d}</text>`).join("");
  return `<div class="w-in">${t ? "" : title("Meetings this week", "Your usual: 2 to 4h a day")}<svg width="${W}" height="${H + 18}" viewBox="0 0 ${W} ${H + 18}" style="margin-top:auto;overflow:visible">${band}${line(plan, true)}${line(act, false)}${dots}${labels}</svg><span class="lab" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Above your usual since Tuesday</span></div>`;
}
function timeDoneFaceW(cols, rows) { /* W25 */
  const bar = (l, p) => `<div style="display:grid;grid-template-columns:44px 1fr 38px;gap:10px;align-items:center"><span class="lab">${l}</span><div style="height:6px;border-radius:3px;background:var(--fill)"><div style="width:${p}%;height:100%;border-radius:3px;background:var(--fg)"></div></div><span class="lab num" style="text-align:right;color:var(--fg)">${p}%</span></div>`;
  return `<div class="w-in">${tight(rows) ? "" : title("Website relaunch", DATA.client)}<div style="margin-top:auto;display:grid;gap:8px">${bar("Time", 60)}${bar("Done", 35)}</div><span class="lab" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Done is about a week behind the time gone</span></div>`;
}
function nextGapFaceW() { /* W07 at 1×1 */
  const t = tight(1);
  return `<div class="w-in">${t ? "" : kick("Next gap")}<div style="margin-top:auto">${big("14:00", t ? 30 : 40)}<div class="lab">50 min free</div></div>${t ? "" : `<span class="lab" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--fg)">Fits: Q1 hiring plan</span>`}</div>`;
}
function sinceFaceW(n = 23, what = "days since you spoke with Sam Kowal") { /* W46, counting up */
  const t = tight(1);
  return `<div class="w-in">${t ? "" : kick("Since")}<div style="margin-top:auto">${big(n, t ? 34 : 48)}<div class="lab" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(what)}</div></div></div>`;
}
function matrixFaceW() { /* W37 View */
  const Q = [["Now", 3, "Send Northwind the revised scope"], ["Schedule", 5, "Prepare the board update"], ["Hand off", 2, "Book flights to Lisbon"], ["Later", 4, "Plan the January offsite"]];
  return `<div class="w-in">${title("Focus by urgency", "View")}<div style="flex:1;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:8px;min-height:0">${Q.map(([q, n, t], i) => `<div style="background:${i === 0 ? "var(--active)" : "transparent"};border:1px solid var(--hairline);border-radius:var(--inner-r,12px);padding:10px 12px;display:flex;flex-direction:column;gap:4px;min-width:0"><div style="display:flex;justify-content:space-between;gap:6px"><span class="lab" style="color:var(--fg)">${q}</span><span class="lab num">${n}</span></div><span class="lab" style="margin-top:auto;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(t)}</span></div>`).join("")}</div></div>`;
}
const scW = (label, ic) => `<div class="w-in">${title("Shortcut")}<div style="flex:1;background:var(--active);border-radius:var(--inner-r,12px);display:grid;place-content:center;justify-items:center;gap:8px;text-align:center;padding:8px"><span style="width:24px;height:24px">${I[ic] || X[ic]}</span><span style="font-size:13px;font-weight:500">${esc(label)}</span></div></div>`;

/* ---------- pages ---------- */
const NOW_EVENING = T0 + 8 * 3600e3;
function setGeom(W, H) { CW = (W - 32 - 7 * G) / 8; CH = (H - 128 - 3 * G) / 4; }
function chrome(W, H, tiles, page = 0) {
  const top = `<div class="bar top"><div class="ws"><i></i>Ringdove</div><div class="tabs">${["Home", "Tasks", "Calendar", "Notes", "Mail", "Chat", "Contacts"].map((t, i) => `<span class="tab${i ? "" : " on"}">${t}</span>`).join("")}</div><div class="rgt"><span class="ib">${I.plus}</span><span class="ib">${I.search}</span><span class="ib">${I.bell}</span><span class="me"></span></div></div>`;
  const bot = `<div class="bar bot"><div class="pdots">${[0, 1, 2].map((i) => `<span${i === page ? ' class="on"' : ""}></span>`).join("")}</div><div></div><span class="edit">Edit</span></div>`;
  return `<div class="win d-p" style="width:${W}px;height:${H}px">${top}${tiles}${bot}</div>`;
}
const ON = (c, r, w, h, html, name) => at(c, r, w, h, html, `data-w="${name}"`);
function clientPage() {
  setGeom(1440, 900);
  const scoped = [PROMISES[0], PROMISES[1], { q: "I'll share the staging link after the check-in.", s: [first("Mon"), sp("Mail to Jonas Weber")], a: "Add task" }];
  return chrome(1440, 900, [
    ON(0, 0, 4, 2, hubW(4, 2), "Hub"),
    ON(4, 0, 2, 2, promisesW(2, 2, scoped), "My promises"),
    ON(6, 0, 2, 1, pulseW(2, 1), "Pulse"),
    ON(6, 1, 2, 1, timeDoneFaceW(2, 1), "Project progress, time vs done face"),
    ON(0, 2, 2, 2, waitingW(2, 2), "Waiting on"),
    ON(2, 2, 2, 2, atRiskW(2, 2, RISK.slice(0, 1).concat([{ t: "Staging review notes", p: "Northwind", due: "Fri", need: 2, free: 1 }])), "At risk"),
    ON(4, 2, 1, 1, sinceFaceW(9, "days since you met Northwind"), "Countdown, since face"),
    ON(5, 2, 1, 1, faceWidget("countdown", "ring", 1, 1), "Countdown"),
    ON(6, 2, 2, 1, agentPinW(2, 1, { name: "Northwind digest", ran: "Ran Mon 08:00", n: 3, what: "changes this week", items: ["Scope v2 approved by Jonas", "Launch moved to 18 Dec", "2 new files in Drive"] }), "Agent output pin"),
    ON(4, 3, 2, 1, pickUpW(2, 1), "Pick up"),
    ON(6, 3, 1, 1, shortcutW(), "Shortcut"),
    ON(7, 3, 1, 1, scW("Northwind in Mail", "mail"), "Shortcut"),
  ].join(""), 1);
}
function eveningPage() {
  setGeom(1440, 900);
  NOW_AT.t = NOW_EVENING;
  const html = chrome(1440, 900, [
    ON(0, 0, 2, 2, dayCloseW(2, 2), "Close the day"),
    ON(2, 0, 2, 2, pickUpW(2, 2), "Pick up"),
    ON(4, 0, 2, 2, onThisDayW(), "On this day"),
    ON(6, 0, 2, 2, faceWidget("clock", "numerals", 2, 2), "Clock"),
    ON(0, 2, 4, 2, pulseW(4, 2), "Pulse, Portfolio face"),
    ON(4, 2, 2, 1, rangeFaceW(2, 1), "Week ahead, usual range face"),
    ON(6, 2, 2, 1, faceWidget("weather", "number", 2, 1), "Weather"),
    ON(4, 3, 2, 1, agentPinW(2, 1), "Agent output pin"),
    ON(6, 3, 1, 1, faceWidget("countdown", "ring", 1, 1), "Countdown"),
    ON(7, 3, 1, 1, sinceFaceW(), "Countdown, since face"),
  ].join(""), 2);
  NOW_AT.t = T0;
  return html;
}

/* ---------- galleries ---------- */
const GALLERY = [
  ["W53 Close the day", 2, 1, () => dayCloseW(2, 1)], ["W53 Close the day", 2, 2, () => dayCloseW(2, 2)], ["W53 Close the day, closed", 2, 1, () => dayCloseW(2, 1, { closed: true })],
  ["W54 At risk", 2, 1, () => atRiskW(2, 1)], ["W54 At risk", 2, 2, () => atRiskW(2, 2)],
  ["W55 My promises", 2, 2, () => promisesW(2, 2)],
  ["W56 Pulse", 2, 1, () => pulseW(2, 1)], ["W56 Pulse, Portfolio face", 4, 2, () => pulseW(4, 2)],
  ["W57 Pick up", 2, 1, () => pickUpW(2, 1)], ["W57 Pick up", 2, 2, () => pickUpW(2, 2)],
  ["W58 On this day", 2, 2, () => onThisDayW()],
  ["W59 Agent output pin", 2, 1, () => agentPinW(2, 1)], ["W59 Agent output pin", 2, 2, () => agentPinW(2, 2)],
  ["W60 People who matter", 2, 2, () => peopleW()],
];
const FACES = [
  ["W08 Week ahead, usual range", 2, 1, () => rangeFaceW(2, 1)], ["W25 Project progress, time vs done", 2, 1, () => timeDoneFaceW(2, 1)],
  ["W07 Day load, next gap", 1, 1, () => nextGapFaceW()], ["W46 Countdown, since", 1, 1, () => sinceFaceW()], ["W37 View, by urgency", 2, 2, () => matrixFaceW()],
];
const SMALL = [
  ["W53", 2, 1, () => dayCloseW(2, 1)], ["W54", 2, 1, () => atRiskW(2, 1)], ["W56", 2, 1, () => pulseW(2, 1)], ["W57", 2, 1, () => pickUpW(2, 1)], ["W59", 2, 1, () => agentPinW(2, 1)],
  ["W08 face", 2, 1, () => rangeFaceW(2, 1)], ["W25 face", 2, 1, () => timeDoneFaceW(2, 1)], ["W07 face", 1, 1, () => nextGapFaceW()], ["W46 face", 1, 1, () => sinceFaceW()],
  ["W53", 2, 2, () => dayCloseW(2, 2)], ["W54", 2, 2, () => atRiskW(2, 2)], ["W55", 2, 2, () => promisesW(2, 2)], ["W57", 2, 2, () => pickUpW(2, 2)], ["W58", 2, 2, () => onThisDayW(2)],
  ["W59", 2, 2, () => agentPinW(2, 2)], ["W60", 2, 2, () => peopleW(2)], ["W37 face", 2, 2, () => matrixFaceW()], ["W56 face", 4, 2, () => pulseW(4, 2)],
];
function galleryHtml(list, W, H) {
  setGeom(W, H);
  let x = 16, y = 16, rowH = 0, out = "";
  const maxW = 1440;
  list.forEach(([name, c, r, fn]) => {
    const tw = wpx(c), th = hpx(r);
    if (x + tw > maxW - 16) { x = 16; y += rowH + 34; rowH = 0; }
    out += atXY(x, y, c, r, fn()).replace('class="tile"', `class="tile" data-w="${name} ${c}×${r}"`) + `<span class="facelab" style="left:${x}px;top:${y + th + 6}px"><b>${esc(name)}</b> ${c}×${r}</span>`;
    x += tw + 12; rowH = Math.max(rowH, th);
  });
  return `<div class="win d-p" style="width:${maxW}px;height:${y + rowH + 40}px">${out}</div>`;
}

/* ---------- check: what is cut off or under 11 px (same rules as the test sheet) ---------- */
function check(root) {
  const flags = [];
  root.querySelectorAll(".tile[data-w]").forEach((tile) => {
    const tr = tile.getBoundingClientRect(), tol = tr.width / parseFloat(tile.style.width);
    let clip = 0, small = 0;
    tile.querySelectorAll(".w-in *").forEach((el) => {
      if (el.closest("svg")) { if (el.tagName.toLowerCase() === "text" && parseFloat(el.getAttribute("font-size")) < 11) small++; if (el.tagName.toLowerCase() !== "svg") return; }
      const leaf = el.tagName.toLowerCase() === "svg" || el.children.length === 0 || el.classList.contains("hero");
      if (!leaf) return;
      const r = el.getBoundingClientRect(); if (r.width < 0.5 || r.height < 0.5) return;
      if (r.bottom > tr.bottom + tol || r.right > tr.right + tol) clip++;
      if (el.tagName.toLowerCase() !== "svg" && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 11) small++;
    });
    tile.classList.toggle("flag-clip", clip > 0); tile.classList.toggle("flag-small", small > 0);
    if (clip || small) flags.push(`<b>${esc(tile.dataset.w)}</b>: ${[clip ? "cut off" : "", small ? "text under 11 px" : ""].filter(Boolean).join(", ")}`);
  });
  return flags;
}

/* ---------- render ---------- */
const V = { surf: "dark", titles: "on" };
function fitStage(st, sc) { const win = sc.querySelector(".win"); if (!win) return; const W = parseFloat(win.style.width), s = Math.min(1, st.clientWidth / W); sc.style.width = `${W}px`; sc.style.transform = `scale(${s})`; st.style.height = `${win.offsetHeight * s}px`; }
const STAGES = [["scClient", clientPage], ["scEvening", eveningPage], ["scGallery", () => galleryHtml(GALLERY, 1440, 900)], ["scFaces", () => galleryHtml(FACES, 1440, 900)], ["scSmall", () => galleryHtml(SMALL, 1024, 700)]];
function render() {
  STAGES.forEach(([id, fn]) => { $("#" + id).innerHTML = `<div class="surf" data-surface="${V.surf}" data-mono="off" data-titles="${V.titles}">${fn()}</div>`; });
  setGeom(1440, 900);
  fitAll();
  requestAnimationFrame(() => {
    const f = check($("#scSmall"));
    $("#smallFlags").innerHTML = f.length ? `Flagged at 1024×700: ${f.join("; ")}.` : "At 1024×700 nothing is cut off and no text is under 11 px.";
    const g = check($("#scGallery")).concat(check($("#scFaces")), check($("#scClient")), check($("#scEvening")));
    document.querySelectorAll("#scClient .tile, #scEvening .tile").forEach((t) => t.classList.remove("flag-clip", "flag-small")); /* outlines only in the galleries */
    $("#bigFlags").innerHTML = g.length ? `Flagged at 1440×900: ${g.join("; ")}. Waiting on is today's widget: its 9 px initials are the test sheet's finding 5.` : "At 1440×900 nothing in the pages or galleries is cut off and no text is under 11 px.";
  });
}
const fitAll = () => STAGES.forEach(([id]) => fitStage($("#" + id).parentElement, $("#" + id)));
function seg(id, key, opts) {
  const el = $("#" + id);
  el.innerHTML = opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${V[key] === v}">${l}</button>`).join("");
  el.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; V[key] = b.dataset.v; el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)); render(); });
}
seg("segSurf", "surf", [["dark", "Dark"], ["black", "Black"], ["light", "Light"]]);
seg("segTitles", "titles", [["on", "On"], ["off", "Off"]]);
document.fonts.ready.then(render);
window.addEventListener("resize", fitAll);
