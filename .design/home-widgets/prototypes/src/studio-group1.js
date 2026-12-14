/* ==========================================================================
   Group 1: the day and the work (H58 a). Inlined into widget-studio.html
   between the G1:BEGIN and G1:END markers by src/inline-group1.py.
   Shares the studio's helpers: $, esc, clamp, I, svg, ILL, S, cell, tileSize,
   check, NOTES, noteHTML, frameHTML, avatar0, homeBehind.
   ========================================================================== */

Object.assign(I, {
  play: '<path d="M6 4v16l14-8z"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  skip: '<path d="m5 4 10 8-10 8V4zM19 5v14"/>',
  video: '<path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  note: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  list: '<path d="m3 17 2 2 4-4M3 7l2 2 4-4M13 6h8M13 12h8M13 18h8"/>',
  timer: '<path d="M10 2h4M12 14l3-3"/><circle cx="12" cy="14" r="8"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  roll: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
});

/* ---------- line drawings for group 1's empty and error states (H52 a: hairline, one lighter detail) ---------- */
const ILL1 = {
  tasksDone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="20" y="10" width="44" height="52" rx="4"/><path d="M30 24h24M30 34h24M30 44h14"/></g><circle cx="66" cy="52" r="12" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="m61 52 3.5 3.5L71 49" fill="none" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  calEmpty: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="16" y="14" width="52" height="46" rx="4"/><path d="M16 26h52M30 8v10M54 8v10"/></g><g fill="none" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round"><circle cx="72" cy="50" r="7"/><path d="M72 37v3M72 60v3M59 50h3M82 50h3M63 41l2 2M79 57l2 2M63 59l2-2M79 43l2-2"/></g>',
  calConnect: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="14" y="14" width="52" height="44" rx="4"/><path d="M14 26h52M28 8v10M52 8v10M24 36h8M36 36h8M48 36h8M24 46h8M36 46h8"/></g><circle cx="70" cy="54" r="11" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="M70 49v10M65 54h10" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round"/>',
  nothingNext: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="42" cy="38" r="24"/><path d="M42 24v14l9 6"/><path d="M14 64h56"/></g><path d="m62 18 4 4 8-8" fill="none" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  noDeadlines: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M28 64V10"/><path d="M28 12c8-4 16 4 24 0s12-2 16 0v24c-4-2-8-4-16 0s-16-4-24 0"/><path d="M14 64h56"/></g><path d="M72 52h12M78 46v12" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round" opacity="0"/><circle cx="74" cy="56" r="3" fill="none" stroke="var(--il2)" stroke-width="1.25"/>',
  viewUnset: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="22" y="8" width="44" height="12" rx="4"/><rect x="18" y="24" width="52" height="12" rx="4"/><rect x="14" y="40" width="60" height="12" rx="4"/><path d="M22 60h40"/></g><circle cx="74" cy="56" r="11" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="M74 51v10M69 56h10" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round"/>',
  dayClosed: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M10 56h76M22 64h52"/><path d="M28 56a20 20 0 0 1 40 0"/></g><path d="M66 14a9 9 0 0 0 12 12 12 12 0 1 1-12-12Z" fill="none" stroke="var(--il2)" stroke-width="1.25" stroke-linejoin="round"/>',
  pickupEmpty: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="16" y="10" width="50" height="54" rx="4"/><path d="M26 24h30M26 34h30M26 44h18"/></g><path d="M60 6v22l6-5 6 5V6" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25" stroke-linejoin="round"/>',
};
const ill1 = (kind, w) => `<svg viewBox="0 0 96 72" width="${w}" height="${Math.round(w * 0.75)}" aria-hidden="true">${ILL1[kind]}</svg>`;
/* empty states: drawing centred, quiet text, no full stop (his notes on Focus's empty state, 2026-12-14) */
const zq = (kind, text, tw, th, extra) => { const col = tw < 200 || th >= 150; const w = tw < 200 ? 44 : th >= 260 ? 88 : th >= 150 ? 64 : 48; return `<div class="zero ${col ? "c" : "r"}">${ill1(kind, w)}<div><div class="zt">${text}</div>${extra || ""}</div></div>`; };

/* ---------- the shared kit ---------- */
const G1 = { w: "focus", view: "tasks", all: true };
const STEPS = [32, 48, 64, 88, 120]; /* H35 display steps, plus 32 and 48 for small tiles */
let SNAPON = true; /* H63 pictures turn this off to draw option b */
const snap = (target) => (SNAPON ? STEPS.filter((s) => s <= target).pop() || 32 : Math.max(32, Math.round(target)));
const PAD = (tw, th) => (tw < 200 || th < 160 ? 12 : 16);
const TITLE_MIN = 160; /* §11.1 rule 5: below 160 px tall the title row hides */
const LCMIN = 860; /* H55 a: from 860 px inside the tile, a left column */
const ROW1 = { one: 34, two: 54 }; /* comfortable density: one line, two lines */
const keep = (s) => `<span data-keep>${s}</span>`; /* numbers, times and button labels must never be cut */

function tile(name, tw, th, body, o = {}) {
  const pad = o.pad ?? PAD(tw, th);
  const showTitle = th >= TITLE_MIN && !o.noTitle;
  const title = showTitle ? `<div class="tt"><span class="tn">${o.icon ? svg(o.icon) : ""}${esc(name)}</span>${o.right || ""}</div>` : "";
  return `<div class="w${o.cls ? " " + o.cls : ""}" style="width:${tw}px;height:${th}px;padding:${pad}px">${title}<div class="body" style="${o.bodyStyle || ""}">${body}</div></div>`;
}
/* the room inside a tile, after padding and the title row */
function room(tw, th, o = {}) {
  const pad = o.pad ?? PAD(tw, th);
  const t = th >= TITLE_MIN && !o.noTitle ? 30 : 0;
  return { W: tw - pad * 2, H: th - pad * 2 - t, title: !!t, pad };
}
/* rule 2: the richest row that fits every item; else whole rows and a pinned "N more" */
function fitRows(n, H, hs, footH = 32, W = 999) {
  if (W < 300) hs = hs.filter(([v]) => v === 2).length ? hs.filter(([v]) => v === 2) : hs;
  for (const [v, h] of hs) if (n * h <= H) return { v, h, shown: n, more: 0 };
  const [v, h] = hs[hs.length - 1];
  let shown = Math.max(0, Math.floor((H - footH) / h));
  if (n - shown === 1 && (shown + 1) * h <= H) shown++; /* never "1 more" */
  return { v, h, shown: Math.min(n, shown), more: n - Math.min(n, shown) };
}
const foot = (inner) => `<div class="foot g1f">${inner}</div>`;
const moreTxt = (n, name) => (n ? `<span class="m">${n} more${name ? "" : ""}</span>` : `<span class="m"></span>`);
const btn = (label, ic, q) => `<span class="btn${q ? " q" : ""}">${ic ? svg(ic) : ""}${keep(esc(label))}</span>`;
const lcol = (W) => Math.round(clamp(220, W * 0.24, 340));

/* ---------- sample data: Monday 14 December, 10:40 ---------- */
const PROJ = { Northwind: 250, Operations: 150, Moduo: 300, Admin: 75, Workshops: 30, Brand: 195, Acme: 340 };
const QUEUE = [
  ["Send Northwind the revised scope", "Northwind", "14:00", "45 min"],
  ["Review the Q1 hiring plan comments", "Operations", "Today", "30 min"],
  ["Book the offsite venue", "Operations", "Today", ""],
  ["Draft the January newsletter", "Moduo", "Today", "1 h"],
  ["Pay the Stripe invoice", "Admin", "Today", "5 min"],
  ["Call Paulina about the workshop contract", "Workshops", "Tomorrow", ""],
  ["Update the brand deck with the round-two logos", "Brand", "Fri", "2 h"],
  ["Reply to the podcast invite", "Moduo", "Fri", ""],
];
const pdot = (p) => `<span class="pd" style="--h:${PROJ[p] ?? 0}"></span>`;

/* a Tasks row: ring, title, then project and when (TASKROW below follows Tasks' list row) */
function tRow(t, v, h, o = {}) {
  const [title, proj, due, est, by] = t; /* by: an agent's proposal (H41 b), drawn dashed */
  const done = o.done, hov = o.hover, kf = o.kf;
  const ringc = `<span class="tk${done ? " on" : ""}">${done ? svg("check") : ""}</span>`;
  const when = hov
    ? `<span class="acts"><span>${svg("play")}</span><span>${svg("x")}</span></span>`
    : `<span class="tw">${keep(esc(due))}</span>`;
  if (v === 1 && by) return `<div class="mr tr prop" style="height:${h}px;align-items:center">${ringc}<span class="tt1">${esc(title)}</span><span class="tp">${esc("Proposed by " + by)}</span><span class="acts"><span>${svg("check")}</span><span>${svg("x")}</span></span></div>`;
  if (v === 1) {
    return `<div class="mr tr${done ? " dn" : ""}${hov ? " hov" : ""}${kf ? " kf" : ""}" style="height:${h}px;align-items:center">${ringc}<span class="tt1">${esc(title)}</span>${o.noProj ? "" : `<span class="tp">${pdot(proj)}${esc(proj)}</span>`}${when}</div>`;
  }
  if (by) return `<div class="mr tr prop" style="height:${h}px;padding-top:${(h - 40) / 2}px">${ringc}<span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span class="tt1" style="line-height:20px">${esc(title)}</span><span class="tm"><span class="tw0">${keep(esc(due))}</span><span>${esc("Proposed by " + by)}</span></span></span><span class="acts"><span>${svg("check")}</span><span>${svg("x")}</span></span></div>`;
  return `<div class="mr tr${done ? " dn" : ""}${hov ? " hov" : ""}${kf ? " kf" : ""}" style="height:${h}px;padding-top:${(h - 40) / 2}px">${ringc}<span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span class="tt1" style="line-height:20px">${esc(title)}</span><span class="tm"><span class="tw0">${keep(esc(due))}</span>${pdot(proj)}<span>${esc(proj)}</span>${est ? `<span class="sub">${esc(est)}</span>` : ""}</span></span>${hov ? when : ""}</div>`;
}

/* ===================== W09 Focus ===================== */
function focusW(tw, th, o = {}) {
  const one = o.size ? o.size === "1x1" : tw < 200;
  const q = o.rows || QUEUE;
  const r = room(tw, th);
  if (!q.length) {
    const z = tw >= 200 && th >= 160;
    return { html: tile("Focus", tw, th, zq("tasksDone", tw < 200 ? "All done" : "Your queue is empty", tw, th), { bodyStyle: "flex-direction:column" }), layout: "Queue empty" };
  }
  /* 1×1: the next task only */
  if (one) {
    const [title, proj, due, est] = q[0];
    const body = r.W >= 240
      ? `<div class="lc1" style="flex:1"><span class="nx"><span class="tk sm"></span>Next</span><div class="nt">${esc(title)}</div><div class="nm"><span>${keep(esc(due))}</span>${pdot(proj)}<span>${esc(proj)}</span></div><div style="margin-top:auto;display:flex;gap:8px">${btn("Start", "play")}</div></div>`
      : `<div class="col" style="flex:1"><span class="tk big"></span><div class="t1">${esc(title)}</div><div class="tm" style="margin-top:auto"><span>${keep(esc(due))}</span>${pdot(proj)}</div></div>`;
    return { html: tile("Focus", tw, th, body), layout: "The next task only (1×1)" };
  }
  /* wide: the next task large with Start on the left (H56 a) */
  if (r.W >= LCMIN) {
    const cw = lcol(r.W), LW = r.W - cw - 40;
    const [title, proj, due, est] = q[0];
    const left = `<div class="lc1" style="width:${cw}px"><span class="nx">Next</span><div class="nt">${esc(title)}</div><div class="nm">${pdot(proj)}<span>${esc(proj)}</span><span class="sub">${keep(esc(due))}</span>${est ? `<span class="sub">${esc(est)}</span>` : ""}</div><div style="margin-top:16px;display:flex;gap:8px">${btn("Start", "play")}</div><div class="cap1">${keep(q.length + " in your queue")}</div></div>`;
    const rest = q.slice(1);
    const f = fitRows(rest.length, r.H, LW >= 560 ? [[1, ROW1.one]] : [[2, ROW1.two], [1, ROW1.one]]);
    const rows = rest.slice(0, f.shown).map((t, i) => tRow(t, f.v, f.h, { done: o.doneRow === i + 1, hover: o.hoverRow === i + 1, kf: o.kfRow === i + 1 })).join("");
    const right = `<div class="col" style="width:${LW}px;flex:none">${rows}${f.more ? foot(moreTxt(f.more)) : ""}</div>`;
    return { html: tile("Focus", tw, th, left + right), layout: `Next task large on the left (${cw} px) with Start; ${f.shown} more rows on the right${f.more ? `, ${f.more} more` : ""}` };
  }
  const lay = r.W >= 420 ? [[1, ROW1.one]] : [[2, ROW1.two], [1, ROW1.one]];
  const wideEnough = r.W >= 420;
  const f = fitRows(q.length, r.H, [[2, ROW1.two], [1, ROW1.one]], 32, r.W);
  const v = wideEnough ? f.v : f.v;
  const rows = q.slice(0, f.shown).map((t, i) => tRow(t, v, f.h, { done: o.doneRow === i, hover: o.hoverRow === i, kf: o.kfRow === i, noProj: r.W < 420 && v === 1 })).join("");
  const name = r.title ? "" : "Focus, ";
  const ft = f.more ? foot(`<span class="m">${esc(name)}${f.more} more</span>`) : "";
  return { html: tile("Focus", tw, th, `<div class="col" style="flex:1">${rows}${ft}</div>`), layout: `${["", "One line", "Two lines"][v]} per task, ${f.shown} shown${f.more ? `, ${f.more} more` : ""}` };
}

/* ===================== W10 Focus timer ===================== */
const CHECK = [["Re-read Jonas's notes", 1], ["Change the March milestone to draft", 1], ["Move the review call to Thursday", 0], ["Export the PDF", 0], ["Send it", 0]];
function timerW(tw, th, o = {}) {
  const one = o.size ? o.size === "1x1" : tw < 200;
  const st = o.st || "running"; /* idle | running | paused | break | notask */
  const r = room(tw, th);
  const time = { idle: "25:00", running: "18:42", paused: "12:05", break: "04:10", notask: "25:00" }[st];
  const pct = { idle: 0, running: 25.2, paused: 51.7, break: 16.7, notask: 0 }[st];
  const word = { idle: "Ready", running: "Focus", paused: "Paused", break: "Break", notask: "Ready" }[st];
  const ctl = st === "running" ? "pause" : "play";
  const ctlL = { idle: "Start", running: "Pause", paused: "Resume", break: "Skip break", notask: "Start" }[st];
  const task = st === "break" || st === "notask" ? null : "Send Northwind the revised scope";
  const bar = `<div class="pbar"><i style="width:${pct}%"></i></div>`;
  const sess = `<span class="sess">${[1, 1, 0, 0].map((x, i) => `<i class="${x ? "on" : i === 2 && st !== "idle" && st !== "notask" ? "cur" : ""}"></i>`).join("")}</span>`;
  /* digits: the largest step that fits the width and about 45% of the height */
  const fs = (wmax, hmax) => snap(Math.min(wmax / 2.75, hmax));
  if (one) {
    const f = fs(r.W, r.H * 0.42);
    const body = `<div class="col" style="flex:1;justify-content:space-between"><span class="cap0">${keep(word)}</span><div class="dg" style="font-size:${f}px">${keep(time)}</div>${bar}<span class="ib">${svg(ctl)}</span></div>`;
    return { html: tile("Focus timer", tw, th, body), layout: `Digits at ${f} px, one control` };
  }
  if (th < 2 * 137 + 8 || r.H < 220) {
    /* 2×1: digits on the left, the task and the controls on the right */
    const dw = Math.min(r.W * 0.5, 520), f = fs(dw, r.H * 0.6);
    const right = `<div class="col" style="flex:1;justify-content:center;gap:10px;min-width:0">${task ? `<div class="t2">${esc(task)}</div>` : `<div class="t2 dim">${st === "break" ? "Break: 5 minutes" : "No task picked"}</div>`}${r.W >= 330 ? `<div style="display:flex;gap:8px;flex-wrap:nowrap">${btn(ctlL, ctl, st === "running")}${st === "running" ? `<span class="ib">${svg("skip")}</span>` : ""}</div>` : `<span class="ib">${svg(ctl)}</span>`}</div>`;
    const left = `<div class="col" style="flex:none;justify-content:center;gap:8px"><span class="cap0">${keep(word)} ${sess}</span><div class="dg" style="font-size:${f}px">${keep(time)}</div>${bar}</div>`;
    return { html: tile("Focus timer", tw, th, left + right, { bodyStyle: "gap:24px" }), layout: `Digits at ${f} px; the task and its control beside them` };
  }
  /* 2×2: digits, the task being timed and its checklist (catalogue W10) */
  const f = fs(r.W, r.H * 0.32);
  const nCheck = Math.max(0, Math.floor((r.H - f * 1.05 - 20 - 26 - 46 - 40 - 24) / 28));
  const ck = task && nCheck ? `<div class="ckl">${CHECK.slice(0, nCheck).map(([t, d]) => `<div class="ck${d ? " on" : ""}"><span class="tk sm${d ? " on" : ""}">${d ? svg("check") : ""}</span><span>${esc(t)}</span></div>`).join("")}${CHECK.length > nCheck ? `<div class="m" style="font-size:12px;color:var(--subtle)">${CHECK.length - nCheck} more steps</div>` : ""}</div>` : "";
  const body = `<div class="col" style="flex:1"><span class="cap0">${keep(word)} ${sess}</span><div class="dg" style="font-size:${f}px;margin-top:6px">${keep(time)}</div><div style="margin-top:12px">${bar}</div>${task ? `<div class="t2" style="margin-top:18px">${esc(task)}</div><div class="tm" style="margin-top:2px">${pdot("Northwind")}<span>Northwind</span><span class="sub">${keep("2 of 5 steps")}</span></div>${ck}` : `<div class="t2 dim" style="margin-top:18px">${st === "break" ? "Break: 5 minutes. The next session starts on your click." : "No task picked. Start anyway, or pick one from Focus."}</div>`}<div class="g1f foot" style="gap:8px">${btn(ctlL, ctl, st === "running")}${st === "running" || st === "break" ? btn(st === "break" ? "Start now" : "Skip", st === "break" ? "play" : "skip", true) : ""}</div></div>`;
  return { html: tile("Focus timer", tw, th, body), layout: `Digits at ${f} px; task and ${nCheck} checklist steps` };
}

/* ===================== W01 Today and W02 Up next ===================== */
/* [start, end, title, kind (meet|block|task|event), where, calendar hue, join] */
const CALH = { work: 250, personal: 150, focus: null };
const DAY = [
  ["09:30", "09:45", "Standup", "meet", "Google Meet", "work", 1],
  ["10:00", "11:00", "Revised scope for Northwind", "block", "Focus block, 45 min left of the task", "focus", 0],
  ["11:30", "12:00", "Northwind check-in", "meet", "Google Meet, Jonas Schmidt and Ana Nowak", "work", 1],
  ["13:00", "14:00", "Lunch with Tomasz", "event", "Bar Mleczny, Hoża 54", "personal", 0],
  ["14:00", "", "Send Northwind the revised scope", "task", "Due, Northwind", "focus", 0],
  ["15:30", "16:15", "Design review: Home widgets", "meet", "Google Meet, 6 people", "work", 1],
  ["17:00", "17:30", "1:1 with Ana", "meet", "Room 2", "work", 0],
  ["18:30", "20:00", "Climbing", "event", "Bloc 8", "personal", 0],
];
const mins = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const NOW = mins("10:40");
const calBar = (k) => (k === "focus" ? `<span class="cb fc"></span>` : `<span class="cb" style="--h:${CALH[k]}"></span>`);
function dayRow(e, v, h, now, o = {}) {
  const [s, en, title, kind, where, cal, join] = e;
  const live = mins(s) <= now && (en ? mins(en) > now : false);
  const soon = kind === "meet" && mins(s) - now <= 15 && mins(s) > now;
  const ic = kind === "task" ? `<span class="tk sm"></span>` : "";
  const jb = join && (live || soon) ? btn("Join", "video", true) : "";
  const time = `<span class="ti">${keep(esc(s))}</span>`;
  const sub = live && en ? `Now, ${mins(en) - now} min left` : where;
  if (v === 1) return `<div class="mr dr${live ? " live" : ""}${o.kf ? " kf" : ""}" style="height:${h}px;align-items:center">${time}${calBar(cal)}${ic}<span class="tt1">${esc(title)}</span>${jb}</div>`;
  return `<div class="mr dr${live ? " live" : ""}${o.kf ? " kf" : ""}" style="height:${h}px;padding-top:${(h - 40) / 2}px">${time}${calBar(cal)}<span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span class="tt1" style="line-height:20px;display:flex;gap:8px;align-items:center">${ic}<span style="overflow:hidden;text-overflow:ellipsis">${esc(title)}</span></span><span class="tm">${live ? `<span class="lv">${keep(esc(sub))}</span>` : `<span>${esc(sub)}</span>`}</span></span>${jb}</div>`;
}
const dayTitleRight = (r) => `<span class="ttr">${keep("Mon 14 Dec")}</span>`;
function todayW(tw, th, o = {}) {
  const now = o.now ?? NOW;
  const r = room(tw, th);
  if (o.st === "connect") {
    return { html: tile("Today", tw, th, `<div class="zero c">${ill1("calConnect", 96)}<div><div class="zt">Connect your calendar</div><div class="zs">Meetings join your tasks on one line.</div></div>${btn("Connect a calendar")}</div>`), layout: "No calendar yet" };
  }
  const isPast = (e) => (e[1] ? mins(e[1]) : mins(e[0]) + 1) <= now;
  const list = o.showPast ? (o.events || DAY) : (o.events || DAY).filter((e) => !isPast(e));
  if (!list.length) {
    return { html: tile("Today", tw, th, zq("calEmpty", "Nothing else today", tw, th), { right: dayTitleRight(r), bodyStyle: "flex-direction:column" }), layout: "Nothing left today" };
  }
  /* 8×2: one day line from 08:00 to 21:00 */
  if (o.size === "8x2") return todayLine(tw, th, now, o);
  if (r.W >= LCMIN) {
    const cw = lcol(r.W), LW = r.W - cw - 40;
    const nx = list.find((e) => e[3] === "meet" && mins(e[0]) > now) || list[0];
    const rest = list.filter((e) => e !== nx);
    const f = fitRows(rest.length, r.H, [[2, ROW1.two], [1, ROW1.one]]);
    const inMin = mins(nx[0]) - now;
    const left = `<div class="lc1" style="width:${cw}px"><span class="nx">${keep(inMin > 0 ? `In ${inMin} min` : "Now")}</span><div class="nt">${esc(nx[2])}</div><div class="nm"><span>${keep(esc(nx[0] + " to " + nx[1]))}</span></div><div class="nm" style="margin-top:2px"><span>${esc(nx[4])}</span></div><div style="margin-top:16px;display:flex;gap:8px">${btn("Join", "video", true)}</div></div>`;
    const right = `<div class="col" style="width:${LW}px;flex:none">${rest.slice(0, f.shown).map((e) => dayRow(e, f.v, f.h, now)).join("")}${f.more ? foot(moreTxt(f.more)) : ""}</div>`;
    return { html: tile("Today", tw, th, left + right, { right: dayTitleRight(r) }), layout: `The next meeting large on the left with Join; the rest of the day on the right${f.more ? `, ${f.more} more` : ""}` };
  }
  const f = fitRows(list.length, r.H, [[2, ROW1.two], [1, ROW1.one]], 32, r.W);
  const body = `<div class="col" style="flex:1">${list.slice(0, f.shown).map((e, i) => { const h = dayRow(e, f.v, f.h, now, { kf: o.kfRow === i }); return isPast(e) ? h.replace('class="mr dr', 'class="mr dr gone') : h; }).join("")}${f.more ? foot(moreTxt(f.more)) : ""}</div>`;
  return { html: tile("Today", tw, th, body, { right: dayTitleRight(r) }), layout: `${f.v === 2 ? "Two lines" : "One line"} per item, from now on${f.more ? `, ${f.more} more` : ""}` };
}
/* the day line (8×2): hours across; one lane per kind, each thing a short bar with its label under it */
function todayLine(tw, th, now, o) {
  const r = room(tw, th);
  const cw = r.W >= 1480 ? lcol(r.W) : 0; /* the next meeting moves left only when the line keeps 1,200 px */
  const LW = r.W - (cw ? cw + 40 : 0);
  const from = 8 * 60, to = 21 * 60, span = to - from;
  const x = (m) => ((m - from) / span) * LW;
  const evs = o.events || DAY;
  const lanes = [["Meetings", evs.filter((e) => e[3] === "meet")], ["Personal", evs.filter((e) => e[3] === "event")], ["Your work", evs.filter((e) => e[3] === "block" || e[3] === "task")]].filter(([, l]) => l.length);
  const tall = r.H >= 300;
  const HEAD = 22, LANE = clamp(52, Math.floor((r.H - HEAD) / lanes.length), 112);
  const step = LW / 13 < 64 ? 2 : 1;
  const hours = Array.from({ length: 13 }, (_, i) => i).filter((i) => i % step === 0).map((i) => `<span class="hr" style="left:${x(from + i * 60)}px;height:${HEAD + lanes.length * LANE}px">${keep(String(8 + i).padStart(2, "0"))}</span>`).join("");
  let body = "";
  lanes.forEach(([name, l], li) => {
    const top = HEAD + li * LANE;
    const sorted = [...l].sort((a, b) => mins(a[0]) - mins(b[0]));
    sorted.forEach((e, i) => {
      const s = mins(e[0]), en = e[1] ? mins(e[1]) : s;
      const left = x(s), w = e[1] ? Math.max(6, x(en) - x(s) - 2) : 0;
      const next = sorted[i + 1] ? x(mins(sorted[i + 1][0])) : LW;
      const lw = Math.max(0, next - left - 10);
      const past = (e[1] ? en : s + 1) <= now;
      const live = s <= now && en > now;
      const mark = e[3] === "task" ? `<span class="dlm tk sm"></span>` : `<span class="dlb ${e[3]}" style="width:${w}px;--h:${CALH[e[5]] ?? 0}"></span>`;
      const label = lw >= 36 ? `<span class="dll" style="width:${lw}px"><b>${esc(e[2])}</b>${tall || lw >= 120 ? `<span>${keep(esc(e[0] + (e[1] ? " to " + e[1] : "")))}</span>` : ""}${LANE >= 96 && lw >= 120 ? `<span class="wh">${esc(e[4])}</span>` : ""}</span>` : "";
      body += `<div class="dli${past ? " past" : ""}${live ? " live" : ""}" style="left:${left}px;top:${top + (tall ? 18 : 0)}px">${mark}${label}</div>`;
    });
    if (tall) body += `<span class="dlane" style="top:${top}px">${esc(name)}</span>`;
  });
  const nowL = `<div class="nowl" style="left:${x(now)}px;top:${HEAD - 4}px;height:${lanes.length * LANE}px"></div>`;
  const line = `<div class="dl" style="width:${LW}px;height:${HEAD + lanes.length * LANE}px">${hours}${body}${nowL}</div>`;
  let left = "";
  if (cw) {
    const nx = evs.find((e) => e[3] === "meet" && mins(e[0]) > now);
    left = `<div class="lc1" style="width:${cw}px"><span class="nx">${keep(`In ${mins(nx[0]) - now} min`)}</span><div class="nt">${esc(nx[2])}</div><div class="nm"><span>${keep(esc(nx[0] + " to " + nx[1]))}</span></div><div class="nm" style="margin-top:2px"><span>${esc(nx[4])}</span></div><div style="margin-top:16px;display:flex;gap:8px">${btn("Join", "video", true)}</div></div>`;
  }
  return { html: tile("Today", tw, th, left + line, { right: dayTitleRight(r) }), layout: `One day line, 08:00 to 21:00, ${Math.round(LW / 13)} px an hour, ${lanes.length} lanes${cw ? "; the next meeting on the left" : ""}` };
}
function upNextW(tw, th, o = {}) {
  const one = o.size ? o.size === "1x1" : tw < 200;
  const now = o.now ?? NOW;
  const r = room(tw, th);
  const st = o.st || "event";
  if (st === "none") {
    return { html: tile("Up next", tw, th, zq("nothingNext", "Nothing else today", tw, th)), layout: "Nothing left today" };
  }
  if (st === "task") {
    const [title, proj, due] = QUEUE[0];
    if (one) return { html: tile("Up next", tw, th, `<div class="col" style="flex:1"><span class="cap0">${keep("Next task")}</span><div class="t1">${esc(title)}</div><span class="ib" style="margin-top:auto">${svg("play")}</span></div>`), layout: "No meeting left: the next task instead" };
    return { html: tile("Up next", tw, th, `<div class="col" style="flex:1;justify-content:center"><span class="cap0">${keep("No more meetings. Next task")}</span><div class="t2" style="margin-top:4px">${esc(title)}</div><div style="display:flex;gap:10px;align-items:center;margin-top:10px">${btn("Start", "play")}<span class="tm">${pdot(proj)}<span>${keep(esc(due))}</span></span></div></div>`), layout: "No meeting left: the next task instead" };
  }
  const e = st === "live" ? DAY[2] : st === "soon" ? DAY[2] : DAY[2];
  const n = st === "live" ? mins("11:42") : st === "soon" ? mins("11:22") : now;
  const inMin = mins(e[0]) - n, left = mins(e[1]) - n;
  const head = st === "live" ? `Now, ${left} min left` : `In ${inMin} min`;
  const showJoin = st === "live" || inMin <= 15;
  if (one) {
    const f = snap(Math.min(r.W / 2.75, r.H * 0.36));
    const body = `<div class="col" style="flex:1"><span class="cap0 ${st === "live" ? "lv" : ""}">${keep(head)}</span><div class="dg" style="font-size:${f}px;margin-top:2px">${keep(e[0])}</div><div class="t1 cl2" style="margin-top:6px">${esc(e[2])}</div>${showJoin ? `<span class="ib on" style="margin-top:auto">${svg("video")}</span>` : ""}</div>`;
    return { html: tile("Up next", tw, th, body), layout: `Time at ${f} px${showJoin ? ", Join" : ""}` };
  }
  const f = snap(Math.min(r.W * 0.5 / 2.75, r.H * 0.62));
  const lc = `<div class="col" style="flex:none;justify-content:center"><span class="cap0 ${st === "live" ? "lv" : ""}">${keep(head)}</span><div class="dg" style="font-size:${f}px;margin-top:4px">${keep(e[0])}</div></div>`;
  const later = r.W >= LCMIN ? DAY.filter((x) => mins(x[0]) > mins(e[0]) && x[3] !== "task").slice(0, Math.max(0, Math.floor(r.H / ROW1.one))) : [];
  const rc = `<div class="col" style="flex:1;justify-content:center;min-width:0"><div class="t2">${esc(e[2])}</div><div class="tm" style="margin-top:2px"><span>${keep(esc(e[0] + " to " + e[1]))}</span>${r.W >= 300 ? `<span class="sub">${esc("Google Meet")}</span>` : ""}</div>${showJoin ? `<div style="margin-top:10px">${btn("Join", "video", true)}</div>` : ""}</div>`;
  const tail = later.length ? `<div class="col" style="width:${Math.round(r.W * 0.34)}px;flex:none;justify-content:center;border-left:1px solid var(--line);padding-left:24px"><span class="cap0" style="margin-bottom:4px">${keep("Later")}</span>${later.map((x) => dayRow(x, 1, ROW1.one, n)).join("")}</div>` : "";
  return { html: tile("Up next", tw, th, lc + rc + tail, { bodyStyle: "gap:28px" }), layout: `Time at ${f} px, the meeting${showJoin ? " and Join" : ""}${later.length ? `; ${later.length} later meetings` : ""}` };
}

/* ===================== W05 Deadlines ===================== */
/* [days left, title, project] */
const DL = [[3, "Acme launch", "Acme"], [4, "Northwind revised scope", "Northwind"], [6, "January newsletter", "Moduo"], [9, "Workshop contract signed", "Workshops"], [14, "Q1 hiring plan", "Operations"], [21, "Brand deck, version two", "Brand"]];
const DLOVER = [[-2, "Invoice to Łukasz Wiśniewski", "Admin"], ...DL];
const daysTxt = (d) => (d < 0 ? `${-d} ${d === -1 ? "day" : "days"} late` : d === 0 ? "Today" : d === 1 ? "Tomorrow" : `${d} days`);
function dlRow(d, v, h) {
  const late = d[0] < 0;
  const when = `<span class="dd${late ? " late" : ""}">${late ? svg("alert") : ""}${keep(daysTxt(d[0]))}</span>`;
  if (v === 1) return `<div class="mr" style="height:${h}px;align-items:center">${when}<span class="tt1">${esc(d[1])}</span><span class="tp">${pdot(d[2])}${esc(d[2])}</span></div>`;
  return `<div class="mr" style="height:${h}px;padding-top:${(h - 40) / 2}px">${when}<span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span class="tt1" style="line-height:20px">${esc(d[1])}</span><span class="tm">${pdot(d[2])}<span>${esc(d[2])}</span></span></span></div>`;
}
function deadlinesW(tw, th, o = {}) {
  const one = o.size ? o.size === "1x1" : tw < 200;
  const rows = o.rows || DL;
  const r = room(tw, th);
  if (!rows.length) return { html: tile("Deadlines", tw, th, zq("noDeadlines", tw < 200 ? "None due" : "Nothing due in the next month", tw, th), { bodyStyle: "flex-direction:column" }), layout: "No deadlines" };
  const first = rows[0], late = first[0] < 0;
  const bigN = (wmax, hmax) => {
    const f = snap(Math.min(wmax / (String(Math.abs(first[0])).length * 0.62), hmax));
    return `<div class="dg${late ? " late" : ""}" style="font-size:${f}px">${keep(String(Math.abs(first[0])))}</div>`;
  };
  const unit = late ? (first[0] === -1 ? "day late" : "days late") : first[0] === 1 ? "day" : "days";
  if (one) {
    const body = `<div class="col" style="flex:1">${bigN(r.W, r.H * 0.42)}<span class="cap0" style="margin-top:4px">${late ? svg("alert") : ""}${keep(unit)}</span><div class="t1 cl2" style="margin-top:auto">${esc(first[1])}</div></div>`;
    return { html: tile("Deadlines", tw, th, body), layout: "The nearest deadline as a big number (1×1)" };
  }
  if (r.W >= LCMIN || (th < 2 * 137 && r.W >= 360)) {
    const cw = r.W >= LCMIN ? lcol(r.W) : Math.round(r.W * 0.36);
    const LW = r.W - cw - 32;
    const left = `<div class="lc1" style="width:${cw}px">${bigN(cw, r.H * 0.5)}<span class="cap0" style="margin-top:6px">${late ? svg("alert") : ""}${keep(unit)}</span><div class="t2" style="margin-top:auto">${esc(first[1])}</div><div class="tm">${pdot(first[2])}<span>${esc(first[2])}</span></div></div>`;
    const rest = rows.slice(1);
    const f = fitRows(rest.length, r.H, [[2, ROW1.two], [1, ROW1.one]]);
    const right = `<div class="col" style="width:${LW}px;flex:none">${rest.slice(0, f.shown).map((d) => dlRow(d, f.v, f.h)).join("")}${f.more ? foot(moreTxt(f.more)) : ""}</div>`;
    return { html: tile("Deadlines", tw, th, left + right, { bodyStyle: "gap:32px" }), layout: `The nearest as a big number on the left; ${f.shown} more on the right${f.more ? `, ${f.more} more` : ""}` };
  }
  const f = fitRows(rows.length, r.H, [[2, ROW1.two], [1, ROW1.one]], 32, r.W);
  return { html: tile("Deadlines", tw, th, `<div class="col" style="flex:1">${rows.slice(0, f.shown).map((d) => dlRow(d, f.v, f.h)).join("")}${f.more ? foot(moreTxt(f.more)) : ""}</div>`), layout: `${f.v === 2 ? "Two lines" : "One line"} per deadline${f.more ? `, ${f.more} more` : ""}` };
}

/* ===================== W37 View ===================== */
const NOTESF = [
  ["Reading list, week 6", "Hart and Risley, then the two follow-up papers on word gaps. Start with the 2019 replication.", "2 days ago"],
  ["Chapter 2 outline", "Three parts: what the gap claim says, how it was measured, what the replications found.", "Yesterday"],
  ["Interview with Dr Nowak", "She thinks the effect is real but smaller. Ask about the Polish sample next time.", "Thu"],
  ["Methods notes", "Coding scheme v3. Two raters, Cohen's kappa 0.81 on the pilot set.", "Wed"],
  ["Quotes to check", "Page numbers missing for four quotes in chapter 1. The library copy is back on Monday.", "Mon"],
  ["Ideas for the discussion", "Maybe frame it around measurement rather than outcomes. Ask Ana.", "1 Dec"],
];
const CHATF = [
  ["Jonas Schmidt", "Signed and sent. Thursday works for the review call.", "10:31"],
  ["Ana Nowak", "I'll bring the agenda draft. Anything to add before Friday?", "10:12"],
  ["Jonas Schmidt", "One more thing: can the March milestone say draft?", "09:58"],
  ["Marta Kowalczyk", "Logo files are in the shared folder now, all four directions.", "Yesterday"],
  ["Ana Nowak", "Agenda for January is in the doc. Comments welcome.", "Yesterday"],
  ["Tomasz Lewandowski", "Coffee Tuesday? I'm in town until Thursday.", "Mon"],
];
const INVOICES = [["Invoice Northwind for November", "Northwind", "Today", ""], ["Invoice Acme, launch phase one", "Acme", "Tomorrow", ""], ["Send the workshop deposit invoice", "Workshops", "Wed", ""], ["Credit note for the October overcharge", "Admin", "Fri", ""], ["Invoice Northwind for December", "Northwind", "31 Dec", ""]];
const VIEWS = {
  tasks: { name: "Invoices to send", icon: "list", rows: INVOICES },
  notes: { name: "Thesis reading", icon: "note", rows: NOTESF },
  chat: { name: "#northwind", icon: "hash", rows: CHATF },
};
function noteRow(n, v, h) {
  if (v === 1) return `<div class="mr" style="height:${h}px;align-items:center"><span class="ni">${svg("note")}</span><span class="tt1" style="flex:none;max-width:45%">${esc(n[0])}</span><span class="snip" style="flex:1">${esc(n[1])}</span><span class="tw">${keep(esc(n[2]))}</span></div>`;
  return `<div class="mr" style="height:${h}px;padding-top:${(h - 40) / 2}px"><span class="ni">${svg("note")}</span><span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span class="tt1" style="line-height:20px">${esc(n[0])}</span><span class="snip" style="line-height:20px">${esc(n[1])}</span></span><span class="tw">${keep(esc(n[2]))}</span></div>`;
}
const HUE2 = { "Jonas Schmidt": 250, "Ana Nowak": 300, "Marta Kowalczyk": 30, "Tomasz Lewandowski": 150 };
function chatRow(m, v, h) {
  const ini = m[0].split(" ").map((x) => x[0]).join("");
  const av = `<span class="av" style="background:oklch(var(--avl) var(--avc) ${HUE2[m[0]] ?? 0});color:var(--avfg)">${ini}</span>`;
  if (v === 1) return `<div class="mr" style="height:${h}px;align-items:center">${av}<span class="who" style="width:150px;flex:none"><span class="n">${esc(m[0])}</span></span><span class="snip" style="flex:1;color:var(--muted)">${esc(m[1])}</span><span class="tw">${keep(esc(m[2]))}</span></div>`;
  return `<div class="mr" style="height:${h}px;padding-top:${(h - 40) / 2}px">${av}<span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span style="display:flex;gap:8px;line-height:20px;min-width:0"><span class="who" style="flex:1;min-width:0"><span class="n">${esc(m[0])}</span></span><span class="tw">${keep(esc(m[2]))}</span></span><span class="snip" style="line-height:20px;color:var(--muted)">${esc(m[1])}</span></span></div>`;
}
function viewW(tw, th, o = {}) {
  const src = o.src || G1.view;
  const r = room(tw, th);
  if (src === "unset") return { html: tile("View", tw, th, `<div class="zero ${th >= 260 ? "c" : ""}" style="${th >= 260 ? "" : "margin:auto 0"}">${ill1("viewUnset", th >= 260 ? 96 : 60)}<div><div class="zt">Pick a saved list</div>${th >= 260 ? `<div class="zs">Any view, folder or channel, from any module.</div>` : ""}</div>${btn("Set up")}</div>`, { icon: "list" }), layout: "Not set up yet: Set up opens its settings (H19, H24 a)" };
  const V = VIEWS[src];
  const rows = o.empty ? [] : V.rows;
  if (!rows.length) return { html: tile(V.name, tw, th, zq("tasksDone", "Nothing in this view", tw, th), { icon: V.icon, bodyStyle: "flex-direction:column" }), layout: "The view is empty" };
  const lay = r.W >= 560 ? [[2, ROW1.two], [1, ROW1.one]] : [[2, ROW1.two], [1, ROW1.one]];
  const per = src === "tasks" ? (t, v, h) => tRow(t, v, h) : src === "notes" ? noteRow : chatRow;
  /* ultrawide: two columns, newest first down the left, as Inbox */
  if (r.W >= 1700) {
    const colW = Math.floor((r.W - 40) / 2), h = ROW1.two;
    const perCol = Math.floor(r.H / h);
    const a = rows.slice(0, perCol), b = rows.slice(perCol, perCol * 2);
    const more = rows.length - a.length - b.length;
    return { html: tile(V.name, tw, th, `<div class="col" style="flex:1"><div style="display:flex;gap:40px"><div class="col" style="width:${colW}px">${a.map((x) => per(x, 2, h)).join("")}</div><div class="col" style="width:${colW}px">${b.map((x) => per(x, 2, h)).join("")}</div></div>${more ? foot(moreTxt(more)) : ""}</div>`, { icon: V.icon }), layout: `Two columns of ${colW} px` };
  }
  const f = fitRows(rows.length, r.H, lay, 32, r.W);
  return { html: tile(V.name, tw, th, `<div class="col" style="flex:1">${rows.slice(0, f.shown).map((x) => per(x, f.v, f.h)).join("")}${f.more ? foot(`<span class="m">${r.title ? "" : esc(V.name) + ", "}${f.more} more</span>`) : ""}</div>`, { icon: V.icon }), layout: `${f.v === 2 ? "Two lines" : "One line"} per item, drawn with the module's own row${f.more ? `, ${f.more} more` : ""}` };
}

/* ===================== W53 Close the day and W57 Pick up ===================== */
/* [icon, title, first, then, action] */
const CLOSE = [
  ["task", "Review the Q1 hiring plan comments", "Due today", "Task in Operations", "Tomorrow"],
  ["mail", "Jonas Schmidt: invoice question", "2 days", "No reply yet", "Reply"],
  ["chat", "Ana in #design: can you look at v3?", "14:10", "Asked you in chat", "Reply"],
  ["cal", "Northwind check-in", "11:30", "Meeting with no notes", "Add notes"],
  ["task", "Pay the Stripe invoice", "Due today", "Task in Admin", "Tomorrow"],
];
const PICK = [
  ["mail", "Re: Logo files, round two", "40 min ago", "Unsent draft to Marta Kowalczyk"],
  ["note", "Northwind kickoff notes", "18:10", "Stopped at “Open questions”"],
  ["timer", "Send Northwind the revised scope", "12 min left", "Focus paused"],
  ["list", "Onboarding email", "3 of 5", "Checklist"],
];
function twoRow(x, v, h, act, o = {}) {
  const [ic, title, first, then] = x;
  const icon = `<span class="ni">${svg(ic === "task" ? "check" : ic)}</span>`;
  const a = act ? `<span class="btn q sm">${keep(esc(act))}</span>` : "";
  if (v === 1) return `<div class="mr${o.hover ? " hov" : ""}" style="height:${h}px;align-items:center">${icon}<span class="tt1">${esc(title)}</span>${a}</div>`;
  return `<div class="mr${o.hover ? " hov" : ""}" style="height:${h}px;padding-top:${(h - 40) / 2}px">${icon}<span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span class="tt1" style="line-height:20px">${esc(title)}</span><span class="tm"><span style="flex:none">${keep(esc(first))}</span><span class="sub" style="overflow:hidden;text-overflow:ellipsis">${esc(then)}</span></span></span>${a}</div>`;
}
function closeW(tw, th, o = {}) {
  const st = o.st || "open";
  const r = room(tw, th);
  if (st === "closed") return { html: tile("Close the day", tw, th, zq("dayClosed", keep("Day closed at 18:12"), tw, th), { bodyStyle: "flex-direction:column" }), layout: "Closed: nothing else (H57 a's reasoning)" };
  if (st === "clear") return { html: tile("Close the day", tw, th, `<div class="col" style="flex:1">${zq("dayClosed", "Nothing left open", tw, th - 56)}${foot(`<span class="m"></span>${btn("Close the day", "moon")}`)}</div>`), layout: "Everything handled; one button left" };
  const items = CLOSE;
  const f = fitRows(items.length, r.H - 36, [[2, ROW1.two], [1, ROW1.one]], 0, r.W);
  const shown = Math.min(f.shown, items.length);
  const ft = foot(`<span class="m">${shown < items.length ? `${items.length - shown} more` : ""}</span>${btn(!o.oneLabel && r.W >= 300 ? "Roll the rest to tomorrow" : "Close the day", "roll")}`);
  return { html: tile("Close the day", tw, th, `<div class="col" style="flex:1">${items.slice(0, shown).map((x, i) => twoRow(x, f.v, f.h, r.W >= 300 ? x[4] : "", { hover: o.hoverRow === i })).join("")}${ft}</div>`), layout: `${shown} open things with their one step; the button rolls the rest` };
}
function pickW(tw, th, o = {}) {
  const r = room(tw, th);
  if (o.st === "none") return { html: tile("Pick up", tw, th, zq("pickupEmpty", "Nothing half-done", tw, th), { bodyStyle: "flex-direction:column" }), layout: "Nothing to pick up" };
  const f = fitRows(PICK.length, r.H, [[2, ROW1.two], [1, ROW1.one]], 32, r.W);
  return { html: tile("Pick up", tw, th, `<div class="col" style="flex:1">${PICK.slice(0, f.shown).map((x, i) => twoRow(x, f.v, f.h, "", { hover: o.hoverRow === i })).join("")}${f.more ? foot(`<span class="m">${r.title ? "" : "Pick up, "}${f.more} more</span>`) : ""}</div>`), layout: `${f.v === 2 ? "Two lines" : "One line"} per thing${f.more ? `, ${f.more} more` : ""}` };
}

/* ===================== the registry ===================== */
const G1W = [
  { id: "focus", name: "Focus", cat: "W09", sizes: ["1x1", "2x1", "2x2", "4x2"], render: focusW, about: "The queue's next tasks. One click on the ring checks one off; it stays struck through until you leave Home (H27 a). 1×1 is the next task only. From 860 px inside, the next task sits large on the left with Start (H56 a).",
    states: [["checked", "A task checked off: struck through, in place, until you leave Home (H27 a)", "2x2", { doneRow: 0 }], ["hover", "Hover on a row: the date gives way to Focus on this and Remove, as in Focus's Up next", "4x2", { hoverRow: 1 }], ["quiet", "A quiet day: two tasks", "2x2", { rows: QUEUE.slice(0, 2) }], ["empty", "The queue is empty", "2x2", { rows: [] }], ["empty11", "The queue is empty (1×1)", "1x1", { rows: [] }], ["long", "Long titles", "2x1", { rows: QUEUE.map((t) => [t[0] + ", and the follow-up from last week's call", t[1], t[2], t[3]]) }]] },
  { id: "timer", name: "Focus timer", cat: "W10", sizes: ["1x1", "2x1", "2x2"], render: timerW, about: "Pomodoro, renamed. It drives the same Focus run as the Focus page. The time is the widget, so there's no left column; the digits take the largest type step that fits. At 2×2 it also shows the task being timed and its checklist.",
    states: [["idle", "Ready, before the first session", "2x2", { st: "idle" }], ["paused", "Paused", "2x1", { st: "paused" }], ["break", "On a break", "2x2", { st: "break" }], ["notask", "No task picked", "2x1", { st: "notask" }], ["paused11", "Paused (1×1)", "1x1", { st: "paused" }]] },
  { id: "today", name: "Today", cat: "W01", sizes: ["2x2", "4x2", "8x2"], render: todayW, about: "One day line: meetings, task blocks and tasks due at a time, from now on. Join shows on a meeting that's on or starts within 15 minutes. 8×2 draws the day across, meetings above and your work below. From 860 px inside, the next meeting sits on the left with Join (H56 a).",
    states: [["live", "In a meeting now", "2x2", { now: mins("11:42") }], ["quiet", "A quiet day", "4x2", { events: DAY.filter((e, i) => i === 2 || i === 7) }], ["done", "Nothing else today", "2x2", { now: mins("20:30") }], ["connect", "No calendar connected", "4x2", { st: "connect" }]] },
  { id: "upnext", name: "Up next", cat: "W02", sizes: ["1x1", "2x1"], render: upNextW, about: "The next meeting, its start and a countdown; Join from 15 minutes before. With no meeting left today, the next task with Start. It's also the dock's compact widget (H13).",
    states: [["soon", "Starts in 8 minutes: Join", "2x1", { st: "soon" }], ["live", "In the meeting", "1x1", { st: "live" }], ["task", "No meeting left: the next task", "2x1", { st: "task" }], ["task11", "No meeting left (1×1)", "1x1", { st: "task" }], ["none", "Nothing left today", "2x1", { st: "none" }]] },
  { id: "deadlines", name: "Deadlines", cat: "W05", sizes: ["1x1", "2x1", "2x2"], render: deadlinesW, about: "The next due dates across projects, as days left. 1×1 is the nearest as a big number. A late one says so in words and with an icon, never a red wall (P2).",
    states: [["late", "One deadline passed", "2x2", { rows: DLOVER }], ["late11", "One deadline passed (1×1)", "1x1", { rows: DLOVER }], ["none", "Nothing due", "2x1", { rows: [] }]] },
  { id: "view", name: "View", cat: "W37", sizes: ["2x1", "2x2", "4x2", "4x4"], render: viewW, about: "Any saved list from any module, drawn with that module's own row. The title row takes the view's name. Drawn: a Tasks view, a Notes folder and a Chat channel (switch below). Owed: a Mail label and a Contacts status.",
    states: [["unset", "Not set up yet", "2x2", { src: "unset" }], ["unset21", "Not set up yet (2×1)", "2x1", { src: "unset" }], ["empty", "The view is empty", "2x2", { empty: true }]] },
  { id: "close", name: "Close the day", cat: "W53", sizes: ["2x1", "2x2"], render: closeW, about: "What's still open at the end of the day, each with its one step. The button rolls whatever's left to tomorrow. Closed, it says when and nothing else.",
    states: [["hover", "Hover on a row", "2x2", { hoverRow: 0 }], ["clear", "Everything handled", "2x2", { st: "clear" }], ["closed", "Day closed", "2x2", { st: "closed" }], ["closed21", "Day closed (2×1)", "2x1", { st: "closed" }]] },
  { id: "pick", name: "Pick up", cat: "W57", sizes: ["2x1", "2x2"], render: pickW, about: "Where you left off: an unsent draft, a note mid-edit, a paused Focus run, a half-done checklist. A click takes you back to the exact spot.",
    states: [["none", "Nothing to pick up", "2x2", { st: "none" }]] },
];
const sz = (s) => s.split("x").map(Number);
function renderAt(w, s, W, H, o = {}) {
  const [cw, ch] = sz(s), t = tileSize(W, H, cw, ch);
  return { t, b: w.render(t.w, t.h, { size: s, ...o }) };
}

/* the expanded view for a group-1 widget: one box over a dimmed Home (H22 a) */
function expanded1(w, W, H) {
  const bw = Math.min(960, W - 64), bh = Math.min(640, H - 60);
  const x = Math.round((W - bw) / 2), y = Math.round((H - bh) / 2);
  const head = (t, extra = "") => `<div class="xh"><span class="xt">${esc(t)}</span>${extra}<span class="sp"></span><span class="xi">${svg("gear")}</span><span class="xq">Open in ${esc(w.mod)}${svg("ext")}</span><span class="xi">${svg("x")}</span></div>`;
  let body = "";
  const h2 = ROW1.two;
  if (w.id === "focus") body = QUEUE.map((t, i) => tRow(t, 2, h2, { done: i === 0 })).join("") + `<div class="xadd">${svg("plus")}<span>Add a task to your queue</span></div>`;
  if (w.id === "today") body = DAY.map((e) => dayRow(e, 2, h2, NOW)).join("");
  if (w.id === "deadlines") body = DLOVER.map((d) => dlRow(d, 2, h2)).join("");
  if (w.id === "view") body = VIEWS[G1.view].rows.map((x) => (G1.view === "tasks" ? tRow(x, 2, h2) : G1.view === "notes" ? noteRow(x, 2, h2) : chatRow(x, 2, h2))).join("");
  if (w.id === "close") body = CLOSE.map((x) => twoRow(x, 2, h2, x[4])).join("") + `<div style="margin-top:16px">${btn("Roll the rest to tomorrow", "roll")}</div>`;
  if (w.id === "pick") body = PICK.map((x) => twoRow(x, 2, h2, "")).join("");
  if (w.id === "upnext") body = DAY.filter((e) => mins(e[0]) > NOW).map((e) => dayRow(e, 2, h2, NOW)).join("");
  if (w.id === "timer") body = `<div style="display:flex;gap:48px;padding-top:12px"><div class="col" style="flex:none"><span class="cap0">${keep("Focus")} <span class="sess"><i class="on"></i><i class="on"></i><i class="cur"></i><i></i></span></span><div class="dg" style="font-size:120px;margin-top:6px">${keep("18:42")}</div><div style="margin-top:14px;width:300px"><div class="pbar"><i style="width:25%"></i></div></div><div style="display:flex;gap:8px;margin-top:20px">${btn("Pause", "pause")}${btn("Skip", "skip", true)}</div></div><div class="col" style="flex:1;min-width:0"><div class="t2">Send Northwind the revised scope</div><div class="tm" style="margin-top:2px">${pdot("Northwind")}<span>Northwind</span><span class="sub">2 of 5 steps</span></div><div class="ckl" style="margin-top:14px">${CHECK.map(([t, d]) => `<div class="ck${d ? " on" : ""}"><span class="tk sm${d ? " on" : ""}">${d ? svg("check") : ""}</span><span>${esc(t)}</span></div>`).join("")}</div><div class="xform" style="grid-template-columns:1fr;margin-top:24px"><div><div class="fl">Lengths (app-wide, from Focus settings)</div><div class="row">25 min focus, 5 min break, a long break every 4</div></div></div></div></div>`;
  const title = w.id === "view" ? VIEWS[G1.view].name : w.name;
  return `<div class="win" style="width:${W}px;height:${H}px">${homeBehind(W, H)}<div class="scrim"></div><div class="xbox" style="left:${x}px;top:${y}px;width:${bw}px;height:${bh}px">${head(title)}<div class="xb">${body}</div></div></div>`;
}
G1W.forEach((w) => (w.mod = { focus: "Tasks", timer: "Focus", today: "Calendar", upnext: "Calendar", deadlines: "Tasks", view: "Tasks", close: "Tasks", pick: "Tasks" }[w.id]));

/* the must-not-cut check: a number, time or button label wider than its box, or outside the tile */
function keepCheck(frame) {
  const t = frame.querySelector(".w"); if (!t) return 0;
  const tr = t.getBoundingClientRect(); let n = 0;
  for (const k of t.querySelectorAll("[data-keep]")) {
    const r = k.getBoundingClientRect();
    let p = k.parentElement, clip = false;
    while (p && p !== t) { const pr = p.getBoundingClientRect(); const cs = getComputedStyle(p); if (cs.overflow !== "visible" && (r.right - pr.right > 0.5 || r.left < pr.left - 0.5 || r.bottom - pr.bottom > 0.5)) { clip = true; break; } p = p.parentElement; }
    if (clip || r.right - tr.right > 0.5 || r.bottom - tr.bottom > 0.5 || k.scrollWidth > Math.ceil(r.width) + 1) { n++; k.classList.add("kcut"); }
  }
  return n;
}

function drawG1() {
  const host = $("#g1"); if (!host) return;
  const w = G1W.find((x) => x.id === G1.w);
  const wins = G1.all ? WINS : WINS.filter(([W]) => [1024, 1440, 2560, 5120].includes(W));
  let html = `<div class="card"><h3>${esc(w.name)} <span class="k">${w.cat}</span></h3><p class="muted" style="font-size:14px">${esc(w.about)}</p><p class="subtle">Sizes: ${w.sizes.map((s) => s.replace("x", "×")).join(", ")}. Every size at ${wins.length === WINS.length ? "all seven windows" : "four of the seven windows"}, at 100%.</p></div>`;
  for (const s of w.sizes) {
    html += `<h2 style="margin-top:8px">${esc(w.name)} at ${s.replace("x", "×")}</h2>`;
    for (const [W, H] of wins) {
      const { t, b } = renderAt(w, s, W, H);
      html += frameHTML(`g1-${w.id}${w.id === "view" ? "-" + G1.view : ""}-${s}-${W}`, `${W}×${H} window`, t.w, t.h, b);
    }
  }
  html += `<h2 style="margin-top:8px">${esc(w.name)}: states</h2><p class="muted">At the size named, in a 1440×900 window.</p>`;
  for (const [id, head, s, o] of w.states) {
    const { t, b } = renderAt(w, s, 1440, 900, o);
    html += frameHTML(`g1-${w.id}-st-${id}`, `${head} (${s.replace("x", "×")})`, t.w, t.h, b);
  }
  html += `<h2 style="margin-top:8px">${esc(w.name)}: expanded</h2><p class="muted">One box over a dimmed Home, as Inbox (H22 a, H23 a). 1440×900 window.</p>`;
  html += `<div class="frame" data-frame="g1-${w.id}-x" data-nocheck="1"><div class="scroller">${expanded1(w, 1440, 900)}</div>${noteHTML("g1-" + w.id + "-x")}</div>`;
  host.innerHTML = html;
  $("#g1pick").innerHTML = G1W.map((x) => `<button type="button" aria-pressed="${x.id === G1.w}" data-g1="${x.id}">${esc(x.name)}</button>`).join("");
  $("#g1view").hidden = G1.w !== "view";
}
function checkG1() {
  let bad = 0, n = 0, keepBad = 0;
  for (const f of document.querySelectorAll("#g1 [data-frame], #inb2 [data-frame]")) {
    const c = check(f); if (!c) continue; n++;
    const k = keepCheck(f); keepBad += k;
    if (c.cut || c.small || c.loose || k) bad++;
    const el = f.querySelector("[data-checks]");
    if (el) el.innerHTML = `<span class="${c.cut ? "bad" : "ok"}">${c.cut ? c.cut + " texts cut off" : "Nothing cut off"}</span><span class="${k ? "bad" : "ok"}">${k ? k + " numbers, times or labels cut" : "Numbers, times and labels whole"}</span><span class="${c.small ? "bad" : "ok"}">${c.small ? c.small + " texts under 11 px" : "No text under 11 px"}</span><span class="${c.loose ? "bad" : "ok"}">${c.loose ? c.loose + " rows taller than their text" : "No row taller than its text"}</span>`;
  }
  return { n, bad, keepBad };
}
/* every widget, every size, every window, off-screen: the whole matrix (window.__g1all()) */
window.__g1all = () => {
  const keepW = G1.w, keepAll = G1.all, keepV = G1.view, out = [];
  G1.all = true;
  for (const w of G1W) for (const v of w.id === "view" ? ["tasks", "notes", "chat"] : [null]) {
    G1.w = w.id; if (v) G1.view = v; drawG1();
    const r = checkG1();
    const bads = [...document.querySelectorAll("#g1 [data-frame]")].filter((f) => f.querySelector(".checks .bad")).map((f) => f.dataset.frame);
    out.push({ w: w.id + (v ? "-" + v : ""), ...r, bads });
  }
  G1.w = keepW; G1.all = keepAll; G1.view = keepV; drawG1(); checkG1();
  return out;
};

/* Inbox's leftovers: the three surfaces and the keyboard focus ring */
function drawInbox2() {
  const host = $("#inb2"); if (!host) return;
  const t = tileSize(1440, 900, 4, 2);
  const surf = [["dark", "Dark (the default)"], ["black", "Black"], ["light", "Light"]];
  let html = surf.map(([k, l]) => `<div class="frame" data-frame="inb-surf-${k}"><div class="fhead"><h3>${l}</h3><span class="k">${t.w}×${t.h} px, 100%</span></div><div class="scroller" data-surf="${k}">${inbox(t.w, t.h, { content: "busy" }).html}</div><div class="checks" data-checks></div>${noteHTML("inb-surf-" + k)}</div>`).join("");
  const ring = inbox(t.w, t.h, { content: "busy" }).html.replace('class="w"', 'class="w kfw"');
  const rowRing = inbox(t.w, t.h, { content: "busy" }).html.replace('class="mr u"', 'class="mr u kf"');
  html += `<div class="frame" data-frame="inb-ring-tile"><div class="fhead"><h3>Keyboard focus on the tile (Tab moves between widgets)</h3><span class="k">${t.w}×${t.h} px, 100%</span></div><div class="scroller" style="padding:24px">${ring}</div><div class="checks" data-checks></div>${noteHTML("inb-ring-tile")}</div>`;
  html += `<div class="frame" data-frame="inb-ring-row"><div class="fhead"><h3>Keyboard focus on a row (arrow keys inside; Enter expands, ⌘Enter opens Mail)</h3><span class="k">${t.w}×${t.h} px, 100%</span></div><div class="scroller">${rowRing}</div><div class="checks" data-checks></div>${noteHTML("inb-ring-row")}</div>`;
  const f = tileSize(1440, 900, 2, 2);
  html += `<div class="frame" data-frame="g1-ring-focus"><div class="fhead"><h3>The same ring on Focus and Today rows</h3><span class="k">${f.w}×${f.h} px each</span></div><div class="scroller" style="display:flex;gap:16px">${focusW(f.w, f.h, { kfRow: 1 }).html}${todayW(f.w, f.h, { kfRow: 0 }).html}</div><div class="checks" data-checks></div>${noteHTML("g1-ring-focus")}</div>`;
  host.innerHTML = html;
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-g1]"); if (b) { G1.w = b.dataset.g1; drawG1(); checkG1(); return; }
  const v = e.target.closest("[data-g1v]"); if (v) { G1.view = v.dataset.g1v; for (const x of document.querySelectorAll("[data-g1v]")) x.setAttribute("aria-pressed", String(x === v)); drawG1(); checkG1(); return; }
  const a = e.target.closest("[data-g1all]"); if (a) { G1.all = a.dataset.g1all === "1"; for (const x of document.querySelectorAll("[data-g1all]")) x.setAttribute("aria-pressed", String(x === a)); drawG1(); checkG1(); return; }
  const s = e.target.closest("[data-surfb]"); if (s) { document.documentElement.dataset.surf = s.dataset.surfb; for (const x of document.querySelectorAll("[data-surfb]")) x.setAttribute("aria-pressed", String(x === s)); draw(); }
});

/* review aid for the agent: every frame of a widget at the given windows, side by side (window.__rev("focus", [1024, 1440])) */
window.__rev = (wid, wins, src, scale) => {
  let o = document.getElementById("rev");
  if (!o) { o = document.createElement("div"); o.id = "rev"; o.style.cssText = "position:fixed;inset:0;z-index:99;background:#050505;overflow:auto;padding:12px"; document.body.appendChild(o); }
  G1.w = wid; if (src) G1.view = src; drawG1();
  const frames = [...document.querySelectorAll("#g1 [data-frame]")].filter((f) => (wins === "st" ? /-st-|-x$/.test(f.dataset.frame) : wins.some((W) => f.dataset.frame.endsWith("-" + W))));
  o.innerHTML = `<div class="scroller" style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;transform-origin:0 0;border:0">${frames.map((f) => `<div><div style="font:11px monospace;color:#888">${f.dataset.frame}</div>${f.querySelector(".scroller").innerHTML}</div>`).join("")}</div>`;
  const inner = o.firstChild; const s = scale || Math.min(1, (innerWidth - 30) / inner.scrollWidth); inner.style.transform = `scale(${s})`;
  return frames.length + " frames at " + s.toFixed(2);
};
window.__unrev = () => document.getElementById("rev")?.remove();


/* ===================== group-1 questions (H63 onward), each drawn ===================== */
const G1Q = [
  { id: "H63", t: "Big numbers move in steps, Inbox's too",
    why: "The timer's digits, Deadlines' days and Up next's time are drawn from five sizes: 32, 48, 64, 88 and 120 px. A bigger window moves a number up a whole step or leaves it alone, so two windows often show the same size. Inbox's unread count still scales freely with the tile, so today it's the one exception.",
    opts: [["a", "Steps for every widget, Inbox included", "Five sizes across Home. Numbers line up from tile to tile, and Inbox's count moves to the same steps.", "steps"],
           ["b", "Free, as Inbox does now", "Every number fills its tile. Each window gets its own size, so neighbouring tiles rarely match.", "free"]] },
  { id: "H64", t: "Today at 8×2 is a line through the day",
    why: "The full-width Today shows 08:00 to 21:00 as one line, with meetings, personal things and your own work in their own lanes and a line at now. The other choice keeps it a list like the smaller sizes, with the next meeting on the left.",
    opts: [["a", "A line through the day", "The day's shape at a glance: where the gaps are and how much is left.", "line"],
           ["b", "The list, with the next meeting on the left", "The same as 4×2, only wider. More words per item, no sense of time.", "list"]] },
  { id: "H65", t: "Today drops what's over",
    why: "From the 2×2 down, Today lists only what's still ahead. Morning things disappear as the day goes on, so the next one is always at the top. The 8×2 line keeps them, dimmed, because the line is the whole day.",
    opts: [["a", "Drop what's over", "The list always starts with what's next. Drawn at 15:10.", "hide"],
           ["b", "Keep it, dimmed", "The list is the whole day, with what's over in grey above. Drawn at 15:10; the next thing sits lower.", "dim"]] },
  { id: "H66", t: "Close the day's button says what it does",
    why: "The button rolls every task still open to tomorrow and marks the day closed. Where it fits, it says that; on narrow tiles it falls back to the widget's name.",
    opts: [["a", "\"Roll the rest to tomorrow\" where it fits", "Clear about what happens to your tasks. Narrow tiles say Close the day.", "says"],
           ["b", "\"Close the day\" everywhere", "One label at every size, the same as the widget's name. What happens to the tasks is only in the list above it.", "one"]] },
  { id: "H67", t: "Task titles keep Tasks' 15 px",
    why: "Every row copies its module's row (H55 a). Tasks' rows have 15 px titles and Mail's have 14 px, so Focus and Inbox side by side differ by a pixel.",
    opts: [["a", "15 px, as in Tasks", "A task looks the same on Home and in Tasks.", "15"],
           ["b", "14 px, as in Mail", "Every list on Home has the same title size. Tasks and Home differ by a pixel.", "14"]] },
];
const G1QDONE = { H63: "a", H64: "a", H65: "a", H66: "a", H67: "a" }; /* his chat answer, 2026-12-14: "Yes, all a" */
function g1Fig(w, s, W, o, cap) {
  const H = (WINS.find((x) => x[0] === W) || [W, 900])[1];
  const { b } = renderAt(G1W.find((x) => x.id === w), s, W, H, o);
  return `<figure style="display:grid;gap:6px;margin:0">${b.html}<figcaption class="cap2">${esc(cap || `${s.replace("x", "×")} in a ${W}×${H} window`)}</figcaption></figure>`;
}
function g1QVis(q, key) {
  const row = (x) => `<div class="vis" style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start">${x}</div>`;
  if (q.id === "H63") {
    SNAPON = key === "steps";
    const h = row([1280, 1440, 1920].map((W) => g1Fig("deadlines", "1x1", W, { rows: DL })).join("") + [1440, 1920].map((W) => g1Fig("timer", "2x1", W)).join(""));
    SNAPON = true;
    return h;
  }
  if (q.id === "H64") return row(g1Fig("today", "8x2", 1440, key === "line" ? {} : { size: "list8" }));
  if (q.id === "H65") return row(g1Fig("today", "2x2", 1440, { now: mins("15:10"), showPast: key === "dim" }, "2×2 in a 1440×900 window, at 15:10"));
  if (q.id === "H66") return row(g1Fig("close", "2x1", 1024, { oneLabel: key === "one" }) + g1Fig("close", "2x2", 1440, { oneLabel: key === "one" }));
  if (q.id === "H67") return `<div class="${key === "14" ? "t14" : ""}">${row(g1Fig("focus", "4x2", 1440))}</div>`;
  return "";
}
function drawG1Q() {
  const host = $("#g1q"); if (!host) return;
  host.innerHTML = G1Q.map((q) => {
    const pick = G1QDONE[q.id] || (NOTES["call-" + q.id] && NOTES["call-" + q.id].pick);
    const rec = q.opts[0][0];
    return `<div class="dq" id="q-${q.id}"><span class="num">${q.id}</span><h3>${esc(q.t)}</h3>${G1QDONE[q.id] ? `<span class="k">Answered ${G1QDONE[q.id]}, 2026-12-14</span>` : ""}<p class="why">${esc(q.why)}</p><div class="opts">${q.opts.map((o) => `<div class="opt${o[0] === rec ? " rec" : ""}"><div class="ol"><b>${o[0]}. ${esc(o[1])}</b>${o[0] === rec ? '<span class="tag">Recommended</span>' : ""}</div><p>${esc(o[2])}</p>${g1QVis(q, o[3])}</div>`).join("")}</div><div class="pick">${q.opts.map((o) => `<button type="button" data-pick="call-${q.id}:${o[0]}" aria-pressed="${pick === o[0]}">${o[0]}</button>`).join("")}</div>${noteHTML("call-" + q.id, "Anything to add?")}</div>`;
  }).join("");
}
