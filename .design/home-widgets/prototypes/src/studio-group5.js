/* ==========================================================================
   Group 5 (H78): Upcoming, Agenda, Month and Pinned note, then the page-level
   frames (the gallery, corner resize, naming, scoping, a page's "when",
   renaming a widget). Inlined into widget-studio.html between the G5JS markers
   by src/inline-group1.py, after groups 1 to 4, whose helpers it uses (tile,
   room, fitRows, foot, moreTxt, btn, keep, ill1, zq, tRow, dayRow, pdot, mins,
   NOW, glab, avP, renderAt, frameHTML, homeBehind, check, keepCheck, noteHTML,
   inbox, G1W to G4W). Names here are all g5-prefixed or new.
   The sample day is group 1's: Monday 14 December 2026, 10:40, Warsaw.
   ========================================================================== */

const G5ICON = {
  g5chl: '<path d="m15 18-6-6 6-6"/>',
  g5chr: '<path d="m9 18 6-6-6-6"/>',
  g5pen: '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  g5trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  g5search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  g5help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .5c0 2-2.5 2-2.5 4M12 17h.01"/>',
  g5tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9Z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  g5user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  g5sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>',
  g5grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
};
const G5ILL = {
  g5noteSet: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M22 8h32l12 12v42a2 2 0 0 1-2 2H22a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z"/><path d="M54 8v12h12M30 32h26M30 42h26M30 52h14"/></g><path d="M70 6v20l6-5 6 5V6" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25" stroke-linejoin="round"/>',
  g5noteEmpty: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M26 8h32l12 12v42a2 2 0 0 1-2 2H26a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z"/><path d="M58 8v12h12"/></g><path d="M34 34v14" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round"/>',
  g5noteGone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"><path d="M22 8h32l12 12v42a2 2 0 0 1-2 2H22a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z"/></g><circle cx="70" cy="54" r="11" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="m66 50 8 8m0-8-8 8" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round"/>',
};
window.__g5keys = Object.keys(G5ICON).filter((k) => k in I).concat(Object.keys(G5ILL).filter((k) => k in ILL1)); /* must stay empty */
for (const k of Object.keys(G5ICON)) if (!(k in I)) I[k] = G5ICON[k];
for (const k of Object.keys(G5ILL)) if (!(k in ILL1)) ILL1[k] = G5ILL[k];

const G5 = { w: "upcoming", all: true };
const g5right = (scope) => (scope ? `<span class="ttr" style="display:inline-flex;align-items:center;gap:6px">${pdot(scope)}${esc(scope)}</span>` : "");
/* a renamed title row, or the title being renamed in place (H89 b) */
function g5tile(name, tw, th, body, o = {}) {
  let html = tile(o.name || name, tw, th, body, { right: o.right, noTitle: o.noTitle, bodyStyle: o.bodyStyle });
  if (o.renaming) html = html.replace(/<span class="tn">[^<]*<\/span>/, `<span class="g5pname f" style="height:24px;margin-top:-4px;font-weight:500">${esc(o.renaming)}<span class="g5caret"></span></span>`);
  return html;
}
const g5room = (tw, th, o) => room(tw, th, { noTitle: o.noTitle });

/* ---------- day groups: a header, then whole rows; "N more" pinned, never "1 more" ---------- */
const G5HD = 28;
function g5pack(groups, H, h, footH = 32) {
  const n = groups.reduce((a, g) => a + g.rows.length, 0);
  if (groups.reduce((a, g) => a + G5HD + g.rows.length * h, 0) <= H) return { parts: groups.map((g) => ({ g, n: g.rows.length })), more: 0 };
  let rem = H - footH, shown = 0;
  const parts = [];
  for (const g of groups) {
    if (rem < G5HD + h) break;
    const k = Math.min(g.rows.length, Math.floor((rem - G5HD) / h));
    parts.push({ g, n: k }); shown += k; rem -= G5HD + k * h;
    if (k < g.rows.length) break;
  }
  let more = n - shown;
  if (more === 1 && parts.length) { const last = parts[parts.length - 1]; last.n--; more = 2; if (!last.n) parts.pop(); }
  return { parts, more };
}
/* the richest row that fits every item; else the one-line row with "N more"; two lines under 300 px wide */
function g5fit(groups, H, W) {
  const hs = W < 300 ? [[2, ROW1.two]] : [[2, ROW1.two], [1, ROW1.one]];
  for (const [v, h] of hs) { const p = g5pack(groups, H, h); if (!p.more) return { ...p, v, h }; }
  const [v, h] = hs[hs.length - 1];
  return { ...g5pack(groups, H, h), v, h };
}
function g5list(groups, H, W, rowFn, o = {}) {
  const f = g5fit(groups, H, W);
  const body = f.parts.map(({ g, n }) => `<div class="col${g.late ? " g5late" : ""}" style="flex:none">${glab(g.label)}${g.rows.slice(0, n).map((x, i) => rowFn(x, f.v, f.h, g, i, W)).join("")}</div>`).join("");
  return { html: `<div class="col${o.cls ? " " + o.cls : ""}" style="${o.w ? `width:${o.w}px;flex:none` : "flex:1"}">${body}${f.more ? foot(moreTxt(f.more)) : ""}</div>`, f };
}

/* ===================== W48 Upcoming (Tasks) ===================== */
/* Earlier, Today, Tomorrow, the days of the week by name, then Later (as shipped, upcoming-widget.tsx) */
const UPG = [
  { k: "earlier", label: "Earlier", late: true, rows: [["Invoice Łukasz Wiśniewski for October", "Admin", "2 days late", ""]] },
  { k: "today", label: "Today", rows: [["Send Northwind the revised scope", "Northwind", "14:00", "45 min"], ["Review the Q1 hiring plan comments", "Operations", "", "30 min"], ["Draft the January newsletter", "Moduo", "", "1 h"], ["Pay the Stripe invoice", "Admin", "", "5 min"]] },
  { k: "tomorrow", label: "Tomorrow", rows: [["Call Paulina about the workshop contract", "Workshops", "10:00", ""], ["Book the offsite venue", "Operations", "", ""]] },
  { k: "wed", label: "Wed 16 Dec", rows: [["Write up the staging review notes", "Northwind", "", "30 min"]] },
  { k: "thu", label: "Thu 17 Dec", rows: [["Prepare the Acme launch checklist", "Acme", "09:00", "1 h"], ["Reply to the podcast invite", "Moduo", "", ""]] },
  { k: "fri", label: "Fri 18 Dec", rows: [["Update the brand deck with the round-two logos", "Brand", "", "2 h"], ["Hand over the brand files", "Northwind", "16:00", ""]] },
  { k: "later", label: "Later", rows: [["Plan the January offsite", "Operations", "4 Jan", ""], ["Send Northwind the phase two estimate", "Northwind", "8 Jan", ""], ["Tidy the Drive folders", "Admin", "15 Jan", ""]] },
];
function upcomingW(tw, th, o = {}) {
  const r = g5room(tw, th, o);
  let groups = UPG.map((g) => ({ ...g, rows: g.rows.filter((x) => !o.scope || x[1] === o.scope) })).filter((g) => g.rows.length);
  if (o.from === "tomorrow") groups = groups.filter((g) => g.k !== "earlier" && g.k !== "today");
  if (o.st === "empty") groups = [];
  const T = (body, lay) => ({ html: g5tile("Upcoming", tw, th, body, { ...o, right: g5right(o.scope) }), layout: lay });
  if (!groups.length) return T(zq("tasksDone", "Nothing due in the next days", tw, th), "Nothing due in the next days");
  const row = (x, v, h, g, i, w) => tRow(x, v, h, { done: o.st === "done" && g.k === "today" && i === 0, hover: o.st === "hover" && g.k === "today" && i === 1, noProj: !!o.scope || (v === 1 && w < 460) });
  if (r.W >= LCMIN && o.wide === "list") {
    /* H80 b: the next timed task on the left, the rest as one list */
    const nx = UPG[1].rows[0], cw = lcol(r.W);
    const left = `<div class="lc1" style="width:${cw}px"><span class="nx">${keep("Next, at " + nx[2])}</span><div class="nt">${esc(nx[0])}</div><div class="nm">${pdot(nx[1])}<span>${esc(nx[1])}</span><span class="sub">${esc(nx[3])}</span></div><div style="margin-top:16px">${btn("Start", "play")}</div></div>`;
    const rest = groups.map((g) => (g.k === "today" ? { ...g, rows: g.rows.slice(1) } : g));
    const L = g5list(rest, r.H, r.W - cw - 40, row, { w: r.W - cw - 40 });
    return T(left + L.html, "One list, the next timed task large on the left");
  }
  if (r.W >= LCMIN) {
    /* H80 a: a column per day from 860 px inside; what doesn't get a column stacks in the last */
    const order = [["earlier", "today"], ["tomorrow"], ["wed"], ["thu"], ["fri"], ["later"]].map((ks) => groups.filter((g) => ks.includes(g.k))).filter((c) => c.length);
    const nc = Math.min(order.length, Math.max(2, Math.floor((r.W + 24) / 264)));
    const cols = order.slice(0, nc - 1).concat([order.slice(nc - 1).flat()]);
    const cw = Math.floor((r.W - 24 * (nc - 1)) / nc);
    let more = 0;
    const html = `<div class="g5cols">${cols.map((c) => { const L = g5list(c, r.H, cw, row, { w: cw }); more += L.f.more; return L.html; }).join("")}</div>`;
    return T(html, `${nc} columns, a day each${nc < order.length ? "; the later days stack in the last" : ""}`);
  }
  const L = g5list(groups, r.H, r.W, row);
  return T(L.html, `${L.f.v === 2 ? "Two lines" : "One line"} per task, grouped by day${L.f.more ? `, ${L.f.more} more` : ""}`);
}

/* ===================== W03 Agenda (Calendar) ===================== */
/* events only (no tasks); [start, end, title, kind, where, calendar, join] as group 1's day */
const AGD = [
  { k: "today", label: "Today", now: true, rows: DAY.filter((e) => e[3] !== "task") },
  { k: "tue", label: "Tomorrow", rows: [["09:30", "09:45", "Standup", "meet", "Google Meet", "work", 1], ["11:00", "12:30", "Workshop contract with Paulina", "meet", "Café Relaks, Puławska 48", "work", 0], ["16:00", "17:00", "Dentist", "event", "Mokotowska 12", "personal", 0]] },
  { k: "wed", label: "Wed 16 Dec", rows: [["All day", "", "Ana away", "allday", "Out of office", "work", 0], ["09:30", "09:45", "Standup", "meet", "Google Meet", "work", 1], ["10:00", "11:00", "Northwind staging review", "meet", "Google Meet, Jonas Schmidt", "work", 1]] },
  { k: "thu", label: "Thu 17 Dec", rows: [["09:00", "13:00", "Acme launch", "event", "Acme office, Prosta 20", "work", 0], ["19:00", "22:00", "Dinner at Ola's", "event", "Żoliborz", "personal", 0]] },
  { k: "fri", label: "Fri 18 Dec", rows: [["09:30", "09:45", "Standup", "meet", "Google Meet", "work", 1], ["15:00", "16:00", "Team retro", "meet", "Room 2", "work", 0]] },
];
const g5past = (e, now) => e[0] !== "All day" && (e[1] ? mins(e[1]) : mins(e[0]) + 1) <= now;
function agendaGroups(o) {
  const now = o.now ?? NOW;
  const nw = (e) => /Northwind/.test(e[2]) || (/Jonas/.test(e[4]) && e[2] !== "Standup");
  return AGD.map((g) => ({ ...g, rows: g.rows.filter((e) => !(g.now && g5past(e, now)) && (!o.scope || nw(e))) })).filter((g) => g.rows.length);
}
function agendaW(tw, th, o = {}) {
  const r = g5room(tw, th, o), now = o.now ?? NOW;
  const T = (body, lay) => ({ html: g5tile("Agenda", tw, th, body, { ...o, right: g5right(o.scope) }), layout: lay });
  if (o.st === "connect") return T(`<div class="zero c">${ill1("calConnect", r.H >= 200 ? 88 : 56)}<div><div class="zt">Connect your calendar</div></div>${btn("Connect a calendar")}</div>`, "No calendar yet");
  const groups = o.st === "empty" ? [] : agendaGroups(o);
  if (!groups.length) return T(zq("calEmpty", "Nothing in the next 7 days", tw, th), "Nothing in the next 7 days");
  const row = (e, v, h, g) => dayRow(e, v, h, g.now ? now : -1);
  if (r.W >= LCMIN) {
    /* H56 a: the next meeting large on the left with Join */
    const nx = groups[0].rows.find((e) => e[3] === "meet" && mins(e[0]) > now) || groups[0].rows[0];
    const inMin = mins(nx[0]) - now, cw = lcol(r.W), LW = r.W - cw - 40;
    const left = `<div class="lc1 g5lc" style="width:${cw}px"><span class="nx">${keep(inMin > 0 ? `In ${inMin} min` : "Now")}</span><div class="nt">${esc(nx[2])}</div><div class="nm"><span>${keep(esc(nx[0] + " to " + nx[1]))}</span></div><div class="nm" style="margin-top:2px"><span>${esc(nx[4])}</span></div>${nx[6] ? `<div style="margin-top:16px">${btn("Join", "video", true)}</div>` : ""}</div>`;
    const rest = groups.map((g, i) => (i ? g : { ...g, rows: g.rows.filter((e) => e !== nx) })).filter((g) => g.rows.length);
    if (LW >= 1700) {
      /* two columns from 1,700 px: days split between them, whole */
      const half = Math.ceil(rest.length / 2), cw2 = Math.floor((LW - 40) / 2);
      const a = g5list(rest.slice(0, half), r.H, cw2, row, { w: cw2 }), b = g5list(rest.slice(half), r.H, cw2, row, { w: cw2 });
      return T(left + `<div class="g5cols" style="gap:40px">${a.html}${b.html}</div>`, "The next meeting on the left; the days in two columns");
    }
    const L = g5list(rest, r.H, LW, row, { w: LW });
    return T(left + L.html, `The next meeting on the left with Join; the days on the right${L.f.more ? `, ${L.f.more} more` : ""}`);
  }
  const L = g5list(groups, r.H, r.W, row);
  return T(L.html, `${L.f.v === 2 ? "Two lines" : "One line"} per event, from now, by day${L.f.more ? `, ${L.f.more} more` : ""}`);
}

/* ===================== W04 Month (Calendar) ===================== */
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/* events per day in December 2026 */
const MBUSY = { 1: 1, 2: 2, 3: 1, 4: 3, 7: 2, 8: 1, 9: 2, 10: 1, 11: 2, 14: 6, 15: 3, 16: 3, 17: 2, 18: 2, 21: 1, 22: 2, 23: 1, 28: 1, 30: 1 };
const MTIT = {
  14: [["Standup", "work"], ["Northwind check-in", "work"], ["Lunch with Tomasz", "personal"], ["Design review", "work"], ["1:1 with Ana", "work"], ["Climbing", "personal"]],
  15: [["Standup", "work"], ["Workshop with Paulina", "work"], ["Dentist", "personal"]],
  16: [["Ana away", "work"], ["Standup", "work"], ["Staging review", "work"]],
  17: [["Acme launch", "work"], ["Dinner at Ola's", "personal"]],
  18: [["Standup", "work"], ["Team retro", "work"]],
  4: [["Standup", "work"], ["Acme brief", "work"], ["Theatre", "personal"]],
  2: [["Standup", "work"], ["Brand review", "work"]], 9: [["Standup", "work"], ["Northwind kickoff", "work"]], 11: [["Christmas party", "work"], ["Hair", "personal"]],
  7: [["Standup", "work"], ["Podcast", "work"]], 22: [["Standup", "work"], ["Gifts", "personal"]],
};
const mTitles = (d) => MTIT[d] || Array.from({ length: MBUSY[d] || 0 }, () => ["Standup", "work"]);
function monthGrid(W, H, o = {}) {
  const y = o.y ?? 2026, m = o.m ?? 11, today = o.today ?? 14;
  const first = new Date(y, m, 1).getDay(), off = (first + 6) % 7, days = new Date(y, m + 1, 0).getDate();
  const prevDays = new Date(y, m, 0).getDate();
  const weeks = Math.ceil((off + days) / 7);
  const cw = W / 7, ch = (H - 20) / weeks;
  const titles = cw >= 96 && ch >= 64;
  const busy = o.busy || (m === 11 && y === 2026 ? MBUSY : {});
  const wdN = cw >= 60 ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["M", "T", "W", "T", "F", "S", "S"];
  let cells = "";
  for (let i = 0; i < weeks * 7; i++) {
    const d = i - off + 1, out = d < 1 || d > days, num = d < 1 ? prevDays + d : d > days ? d - days : d;
    const n = out ? 0 : busy[d] || 0, past = !out && today && d < today;
    const cls = ["g5mc", out ? "out" : "", past ? "past" : "", !out && d === today ? "today" : "", o.hover === d && !out ? "hov" : "", titles ? "tl" : "", o.shade && n ? "s" + Math.min(3, Math.ceil(n / 2)) : ""].filter(Boolean).join(" ");
    let inner = `<span class="g5mn">${keep(num)}</span>`;
    if (titles && n) {
      const k = Math.max(0, Math.floor((ch - 28) / 18)), ts = busy === MBUSY ? mTitles(d) : Array.from({ length: n }, () => ["Standup", "work"]);
      const show = ts.length > k ? Math.max(0, k - 1) : ts.length;
      inner += ts.slice(0, show).map(([t, c]) => `<span class="g5ch${past ? " m" : ""}"><i style="--h:${CALH[c]}"></i>${esc(t)}</span>`).join("") + (ts.length > show ? `<span class="g5ch m">${keep(ts.length - show + " more")}</span>` : "");
    } else if (!o.shade && n) inner += `<span class="g5md">${"<i></i>".repeat(Math.min(3, n))}</span>`;
    cells += `<div class="${cls}">${inner}</div>`;
  }
  return { html: `<div class="g5mo${cw >= 60 ? " big" : ""}" style="width:${Math.floor(W)}px;height:${Math.floor(H)}px;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:20px repeat(${weeks},minmax(0,1fr))">${wdN.map((x) => `<span class="g5wd">${x}</span>`).join("")}${cells}</div>`, weeks, titles };
}
function monthW(tw, th, o = {}) {
  const r = g5room(tw, th, o);
  const y = o.y ?? 2026, m = o.m ?? 11;
  const arw = `<span class="g5arw"><span>${svg("g5chl")}</span><span>${svg("g5chr")}</span></span>`;
  const T = (body, lay) => ({ html: g5tile(MONTHS[m] + " " + y, tw, th, body, { ...o, name: o.name || MONTHS[m] + " " + y, right: arw, bodyStyle: "gap:28px" }), layout: lay });
  if (o.st === "connect") return { html: g5tile("Month", tw, th, `<div class="zero c">${ill1("calConnect", r.H >= 200 ? 88 : 56)}<div><div class="zt">Connect your calendar</div></div>${btn("Connect a calendar")}</div>`, o), layout: "No calendar yet" };
  if (r.W > r.H * 1.7) {
    /* side by side: the month, and the day under the pointer (today by default) */
    const MW = Math.min(Math.round(r.W * 0.6), Math.round(r.H * 1.9));
    const g = monthGrid(MW, r.H, o);
    const ev = DAY.filter((e) => e[3] !== "task" && !g5past(e, NOW));
    const LW = r.W - MW - 40;
    const L = g5list([{ k: "today", label: "Today, Mon 14 Dec", rows: ev, now: true }], r.H, LW, (e, v, h) => dayRow(e, v, h, NOW), { w: LW });
    return T(g.html + L.html, `The month${g.titles ? " with titles" : ""}, today's events beside it`);
  }
  const g = monthGrid(r.W, r.H, o);
  return T(g.html, `${g.weeks} weeks; ${g.titles ? "titles in the days" : o.shade ? "busy days shaded" : "up to three dots a day"}`);
}

/* ===================== W32 Pinned note (Notes) ===================== */
/* blocks: [kind, text, done]; measured with the real font at the column's width, cut at whole lines */
const PN = {
  title: "Northwind relaunch: kickoff", folder: "Northwind", edited: "Edited 10:02",
  blocks: [
    ["p", "Jonas wants the new site live before the spring campaign. Ana owns the copy; we own design and build, and the shop moves over in March."],
    ["h", "Decisions"],
    ["li", "Keep the current domain and redirect the old blog posts"],
    ["li", "Launch in two phases: marketing pages first, the shop in March"],
    ["li", "Check in every Monday at 11:30"],
    ["h", "This week"],
    ["todo", "Send Northwind the revised scope", 0],
    ["todo", "Collect the brand files from Ana", 1],
    ["todo", "Book the staging review for Wednesday", 1],
    ["todo", "Draft the sitemap with the redirects", 0],
    ["h", "Open questions"],
    ["p", "Who signs off the German copy? Jonas thinks their Berlin office will want a say, which could add a week to every page. Ask on Wednesday."],
    ["p", "The photography budget isn't agreed. We proposed two half days in January; they asked whether stock photos would do for phase one."],
    ["h", "Links"],
    ["li", "The staging site, shared in Chat on Friday"],
    ["li", "Last year's brand guidelines, in Drive"],
  ],
};
const PNLIST = { title: "Launch checklist", folder: "Acme", edited: "Edited yesterday", blocks: [["todo", "Final copy from the client", 1], ["todo", "Swap in the real product photos", 1], ["todo", "Check every form sends", 1], ["todo", "Redirects from the old site", 0], ["todo", "Analytics with consent", 0], ["todo", "Test on a slow phone", 0], ["todo", "Press kit page", 1], ["todo", "Tell the newsletter list", 0], ["todo", "Book the launch-day call", 0]] };
function pnBlock(b, o = {}) {
  const [k, t, done] = b, gap = o.first ? "" : k === "h" ? " gap" : " gap s";
  const clamp = o.lines ? ` g5clamp" style="-webkit-line-clamp:${o.lines}` : "";
  if (k === "h") return `<div class="g5nb h${gap}">${esc(t)}</div>`;
  if (k === "li") return `<div class="g5nb g5li${gap}${clamp}"><i></i><span>${esc(t)}</span></div>`;
  if (k === "todo") {
    const on = done || (o.ticked && t === o.ticked);
    return `<div class="g5nb g5todo${on ? " on" : ""}${o.ro ? " ro" : ""}${gap}"><span class="tk sm${on ? " on" : ""}">${on ? svg("check") : ""}</span><span>${esc(t)}</span></div>`;
  }
  const typing = o.typing && o.typing === t;
  return `<div class="g5nb${gap}${clamp}">${esc(t)}${typing ? '<span class="g5caret"></span>' : ""}</div>`;
}
let G5MEAS = null;
const G5MC = new Map();
function pnH(html, w) {
  const key = w + "|" + html + "|" + document.fonts.status;
  if (G5MC.has(key)) return G5MC.get(key);
  if (!G5MEAS) { G5MEAS = document.createElement("div"); G5MEAS.className = "w g5meas"; document.body.appendChild(G5MEAS); }
  G5MEAS.style.width = w + "px";
  G5MEAS.innerHTML = html;
  const h = G5MEAS.firstElementChild.getBoundingClientRect().height;
  G5MC.set(key, h);
  return h;
}
/* fill columns top to bottom; a paragraph in the last column is cut at whole lines (two at least); a heading never ends a column */
function pnFlow(blocks, ncol, colW, H, o) {
  const LH = 21, FOOT = 28;
  const run = (footH) => {
    const cols = Array.from({ length: ncol }, () => []);
    let c = 0, rem = H - (ncol === 1 ? footH : 0), i = 0, cut = false;
    while (i < blocks.length && c < ncol) {
      const last = c === ncol - 1;
      if (last && ncol > 1 && cols[c].length === 0) rem = H - footH;
      const first = cols[c].length === 0;
      const html = pnBlock(blocks[i], { ...o, first });
      const h = pnH(html, colW);
      const nextH = i + 1 < blocks.length ? LH + 10 : 0;
      if (h <= rem && !(blocks[i][0] === "h" && h + nextH > rem)) { cols[c].push(html); rem -= h; i++; continue; }
      if (last && blocks[i][0] === "p") {
        const pad = first ? 0 : 4, lines = Math.floor((rem - pad) / LH);
        if (lines >= 2) { cols[c].push(pnBlock(blocks[i], { ...o, first, lines })); cut = true; i++; }
      }
      c++; rem = H;
      if (c < ncol && c === ncol - 1) rem = H - footH;
    }
    return { cols, done: i >= blocks.length && !cut, cut };
  };
  const all = run(0);
  if (all.done) return { ...all, more: false };
  return { ...run(FOOT), more: true };
}
function pinnedW(tw, th, o = {}) {
  const note = o.note || PN;
  const r = g5room(tw, th, o);
  const right = o.st === "view" ? `<span class="ttr">View only</span>` : `<span class="ttr" style="display:inline-flex;align-items:center;gap:6px">${pdot(note.folder)}${esc(note.folder)}</span>`;
  const T = (body, lay, name) => ({ html: g5tile(name || note.title, tw, th, body, { ...o, name: o.name || name || note.title, right }), layout: lay });
  if (o.st === "unset") return { html: g5tile("Pinned note", tw, th, zq("g5noteSet", "Pin a note to keep it here", tw, th, `<div style="margin-top:12px">${btn("Choose a note")}</div>`), o), layout: "Not set up yet" };
  if (o.st === "gone") return { html: g5tile("Pinned note", tw, th, zq("g5noteGone", "The note was deleted", tw, th, `<div style="margin-top:12px">${btn("Choose another", null, true)}</div>`), o), layout: "The pinned note was deleted" };
  if (o.st === "empty") return T(zq("g5noteEmpty", "This note is empty", tw, th), "The note has nothing in it yet");
  const ncol = Math.min(4, Math.max(1, Math.ceil((r.W + 40) / 760)));
  const colW = Math.floor((r.W - 40 * (ncol - 1)) / ncol);
  const f = pnFlow(note.blocks, ncol, colW, r.H, { ticked: o.st === "ticked" ? "Send Northwind the revised scope" : null, ro: o.st === "view", typing: o.st === "typing" ? note.blocks[0][1] : null });
  const cols = f.cols.map((c) => `<div class="g5ncol" style="width:${colW}px">${c.join("")}</div>`).join("");
  const body = `<div class="col" style="flex:1;min-width:0"><div style="display:flex;gap:40px;min-height:0">${cols}</div>${f.more ? `<div class="g5cont">${keep("Continues in the note")}</div>` : ""}</div>`;
  return T(body, `${ncol > 1 ? ncol + " columns at " + colW + " px" : "One column"}${f.cut ? ", the last paragraph cut at a whole line" : ""}${f.more ? ", then Continues" : ", the whole note"}`);
}

/* ===================== the registry ===================== */
const G5W = [
  { id: "upcoming", name: "Upcoming", cat: "W48", sizes: ["2x2", "4x2", "4x4"], render: upcomingW, mod: "Tasks", scope: true,
    about: "Scheduled and due tasks for the next days, grouped by day: Earlier, Today, Tomorrow, the weekdays by name, then Later, as shipped. Each row is Tasks' row; one click on the ring checks a task off, and it stays struck through until you leave (H27 a). From 860 px inside it lays the days out as columns (H80). It follows a page's scope.",
    states: [["hover", "Hover on a row: Start and Unschedule", "2x2", { st: "hover" }], ["done", "Just checked off: struck through until you leave Home (H27 a)", "2x2", { st: "done" }], ["scope", "On Northwind's page (H6 b)", "2x2", { scope: "Northwind" }], ["empty", "Nothing due in the next days", "2x2", { st: "empty" }], ["tomorrow", "From tomorrow (H81 b)", "2x2", { from: "tomorrow" }], ["list", "Wide, one list with the next task on the left (H80 b)", "4x2", { wide: "list" }, 1920]] },
  { id: "agenda", name: "Agenda", cat: "W03", sizes: ["2x2", "4x4"], render: agendaW, mod: "Calendar", scope: true,
    about: "The next seven days of events, from now, by day. Each row is Today's row: time, calendar mark, title, and Join when a call is on or within 15 minutes. From 860 px inside, the next meeting goes on the left (H56 a); from 1,700 px the days take two columns. All-day events lead their day. It follows a page's scope.",
    states: [["live", "A meeting on now: Join", "2x2", { now: mins("11:42") }], ["scope", "On Northwind's page (H6 b)", "2x2", { scope: "Northwind" }], ["connect", "No calendar connected yet", "2x2", { st: "connect" }], ["empty", "Nothing in the next 7 days", "2x2", { st: "empty" }], ["renamed", "Renamed Client calls (H17 b)", "2x2", { name: "Client calls" }]] },
  { id: "month", name: "Month", cat: "W04", sizes: ["2x2"], render: monthW, mod: "Calendar",
    about: "This month, Monday first, today filled. Busy days carry up to three dots (H82). The title row is the month, with back and forward. A click on a day expands Month with that day's events beside it (H21 b); the title and ⌘-click open Calendar there. Where the days are big enough, their events show as titles. Side by side when the tile is wider than 1.7 times its height.",
    states: [["hover", "Hover on Wednesday", "2x2", { hover: 16 }], ["six", "A six-week month: May 2027", "2x2", { y: 2027, m: 4, today: 0, busy: { 3: 1, 4: 2, 6: 1, 10: 2, 12: 3, 13: 1, 17: 1, 19: 2, 20: 1, 24: 2, 27: 1, 31: 1 } }], ["next", "Moved on to January", "2x2", { y: 2027, m: 0, today: 0, busy: { 4: 1, 5: 2, 8: 1, 11: 2, 12: 1, 15: 1, 18: 1 } }], ["shade", "Busy days shaded instead (H82 b)", "2x2", { shade: true }], ["connect", "No calendar connected yet", "2x2", { st: "connect" }]] },
  { id: "pinned", name: "Pinned note", cat: "W32", sizes: ["2x2", "4x4"], render: pinnedW, mod: "Notes",
    about: "One note's content, set at the note's own sizes and measured with the real font. Tiles never scroll (H4 b): it shows whole blocks, cuts the last paragraph at a whole line and says Continues in the note at the bottom. Checklists tick from the tile, one step (H26 a); typing happens in the expanded view (H83). Wide tiles set the note in columns no wider than 720 px.",
    states: [["ticked", "Just ticked from the tile", "2x2", { st: "ticked" }], ["checklist", "A note that is a checklist", "2x2", { note: PNLIST }], ["view", "View only: the rings can't be ticked", "2x2", { st: "view" }], ["empty", "The note is empty", "2x2", { st: "empty" }], ["unset", "Not set up yet", "2x2", { st: "unset" }], ["gone", "The note was deleted", "2x2", { st: "gone" }]] },
];

/* ===================== the expanded views (H22 a: one box over a dimmed Home) ===================== */
function expanded5(w, W, H, o = {}) {
  const bw = Math.min(1040, W - 64), bh = Math.min(660, H - 60);
  const x = Math.round((W - bw) / 2), y = Math.round((H - bh) / 2);
  const head = (t, extra = "") => `<div class="xh"><span class="xt">${esc(t)}</span>${extra}<span class="sp"></span><span class="xi">${svg("gear")}</span><span class="xq">Open in ${esc(w.mod)}${svg("ext")}</span><span class="xi">${svg("x")}</span></div>`;
  let body = "", title = w.name, extra = "";
  if (w.id === "upcoming") {
    body = UPG.map((g) => `<div class="col${g.late ? " g5late" : ""}" style="flex:none">${glab(g.label)}${g.rows.map((x, i) => tRow(x, 2, ROW1.two, { done: g.k === "today" && i === 0 })).join("")}</div>`).join("");
    extra = `<span class="xseg"><span class="on">Next 7 days</span><span>Next 14 days</span></span>`;
  } else if (w.id === "agenda") {
    body = agendaGroups({}).map((g) => `<div class="col" style="flex:none">${glab(g.label)}${g.rows.map((e) => dayRow(e, 2, ROW1.two, g.now ? NOW : -1)).join("")}</div>`).join("");
  } else if (w.id === "month") {
    /* a click on Wednesday 16: the month large, that day beside it */
    const g = monthGrid(600, bh - 52 - 26, { hover: 16 });
    const wed = AGD[2];
    body = `<div style="display:flex;gap:40px;flex:1;min-height:0">${g.html}<div class="col" style="flex:1;min-width:0">${glab("Wednesday 16 December")}${wed.rows.map((e) => dayRow(e, 2, ROW1.two, -1)).join("")}<div class="xadd" style="margin:0 -8px">${svg("plus")}<span>New event on Wednesday</span></div></div></div>`;
    title = "December 2026";
    extra = `<span class="g5arw" style="margin-top:0"><span>${svg("g5chl")}</span><span>${svg("g5chr")}</span></span>`;
  } else if (w.id === "pinned") {
    const blocks = o.typing ? PN.blocks : PN.blocks;
    body = `<div class="g5xn"><div class="g5nt">${esc(PN.title)}</div><div class="tm" style="margin-bottom:14px">${pdot("Northwind")}<span>Northwind</span><span class="sub">Edited 10:02</span></div>${blocks.map((b, i) => pnBlock(b, { first: i === 0, typing: o.typing ? PN.blocks[0][1] : null })).join("")}</div>`;
    title = PN.title;
  }
  return `<div class="win g5win g5x" style="width:${W}px;height:${H}px">${homeBehind(W, H)}<div class="g5scrim"></div><div class="xbox" style="left:${x}px;top:${y}px;width:${bw}px;height:${bh}px">${head(title, extra)}<div class="xb">${body}</div></div></div>`;
}

/* ===================== the widget picker and its matrix ===================== */
function drawG5() {
  const host = $("#g5"); if (!host) return;
  const w = G5W.find((x) => x.id === G5.w);
  const wins = G5.all ? WINS : WINS.filter(([W]) => [1024, 1440, 2560, 5120].includes(W));
  let html = `<div class="card"><h3>${esc(w.name)} <span class="k">${w.cat}</span></h3><p class="muted" style="font-size:14px">${esc(w.about)}</p><p class="subtle">Sizes: ${w.sizes.map((s) => s.replace("x", "×")).join(", ")}. Every size at ${wins.length === WINS.length ? "all seven windows" : "four of the seven windows"}, at 100%.</p></div>`;
  for (const s of w.sizes) {
    html += `<h2 style="margin-top:8px">${esc(w.name)} at ${s.replace("x", "×")}</h2>`;
    for (const [W, H] of wins) {
      const { t, b } = renderAt(w, s, W, H);
      html += frameHTML(`g5-${w.id}-${s}-${W}`, `${W}×${H} window`, t.w, t.h, b);
    }
  }
  html += `<h2 style="margin-top:8px">${esc(w.name)}: states</h2><p class="muted">At the size named, in a 1440×900 window.</p>`;
  for (const [id, head, s, o, SW] of w.states) {
    const [W, H] = WINS.find((x) => x[0] === (SW || 1440));
    const { t, b } = renderAt(w, s, W, H, o);
    html += frameHTML(`g5-${w.id}-st-${id}`, `${head} (${s.replace("x", "×")}${SW ? `, ${W}×${H} window` : ""})`, t.w, t.h, b);
  }
  html += `<h2 style="margin-top:8px">${esc(w.name)}: expanded</h2><p class="muted">${w.id === "month" ? "A click on Wednesday: the month large, the day beside it (H21 b). " : w.id === "pinned" ? "The whole note at reading width; you type here (H83 a). " : ""}One box over a dimmed Home (H22 a). 1440×900 window.</p><div class="frame" data-frame="g5-${w.id}-x" data-nocheck="1"><div class="scroller">${expanded5(w, 1440, 900)}</div>${noteHTML("g5-" + w.id + "-x")}</div>`;
  host.innerHTML = html;
  $("#g5pick").innerHTML = G5W.map((x) => `<button type="button" aria-pressed="${x.id === G5.w}" data-g5="${x.id}">${esc(x.name)}</button>`).join("");
}
function g5checkline(el, c, k, extra = "") {
  if (el) el.innerHTML = `<span class="${c.cut ? "bad" : "ok"}">${c.cut ? c.cut + " texts cut off" : "Nothing cut off"}</span><span class="${k ? "bad" : "ok"}">${k ? k + " numbers, times or labels cut" : "Numbers, times and labels whole"}</span><span class="${c.small ? "bad" : "ok"}">${c.small ? c.small + " texts under 11 px" : "No text under 11 px"}</span><span class="${c.loose ? "bad" : "ok"}">${c.loose ? c.loose + " rows taller than their text" : "No row taller than its text"}</span>${extra}`;
}
/* a whole window: every tile through the studio's check, plus the chrome (bars, boxes, labels) */
function g5checkWin(root) {
  const win = root.querySelector(".g5win"); if (!win) return null;
  const wr = win.getBoundingClientRect();
  let cut = 0, small = 0, loose = 0, keepBad = 0, out = 0;
  for (const t of win.querySelectorAll(".w")) {
    const shim = { querySelector: (s) => (s === ".w" ? t : null), dataset: {} };
    const c = check(shim); cut += c.cut; small += c.small; loose += c.loose; keepBad += keepCheck(shim);
    /* a tile must sit wholly inside its box and the window */
    const r = t.getBoundingClientRect(), box = t.closest(".xb") || win, br = box.getBoundingClientRect();
    if (r.right - br.right > 0.5 || r.bottom - br.bottom > 0.5 || r.left < br.left - 0.5 || r.top < br.top - 0.5) { out++; t.classList.add("flag-out"); }
  }
  for (const el of win.querySelectorAll("*")) {
    if (el.closest(".w") || el.children.length || !el.textContent.trim()) continue;
    const r = el.getBoundingClientRect(); if (!r.width) continue;
    if (parseFloat(getComputedStyle(el).fontSize) < 11) small++;
    const cs = getComputedStyle(el);
    const clipped = el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== "ellipsis" && cs.overflow !== "visible";
    if (clipped || r.right - wr.right > 0.5 || r.bottom - wr.bottom > 0.5 || r.left < wr.left - 0.5) { cut++; el.classList.add("kcut"); }
  }
  return { cut, small, loose, keepBad, out };
}
function checkG5() {
  let bad = 0, n = 0, keepBad = 0, qbad = 0, pbad = 0, pn = 0;
  for (const f of document.querySelectorAll("#g5q [data-qfig]")) {
    const p = g5checkWin(f);
    if (p) { if (p.cut || p.small || p.loose || p.keepBad || p.out) { qbad++; f.style.outline = "2px solid var(--warn)"; } continue; }
    const c = check(f), k = keepCheck(f);
    if (c && (c.cut || c.small || c.loose || k)) { qbad++; f.style.outline = "2px solid var(--warn)"; }
  }
  for (const f of document.querySelectorAll("#g5 [data-frame]")) {
    const c = check(f); if (!c) continue; n++;
    const k = keepCheck(f); keepBad += k;
    if (c.cut || c.small || c.loose || k) bad++;
    g5checkline(f.querySelector("[data-checks]"), c, k);
  }
  for (const f of document.querySelectorAll("#g5p [data-frame]")) {
    const p = g5checkWin(f); if (!p) continue; pn++;
    if (p.cut || p.small || p.loose || p.keepBad || p.out) pbad++;
    g5checkline(f.querySelector("[data-checks]"), p, p.keepBad, `<span class="${p.out ? "bad" : "ok"}">${p.out ? p.out + " tiles outside their box" : "Every tile inside its box"}</span>`);
  }
  return { n, bad, keepBad, qbad, pn, pbad, keys: window.__g5keys.length };
}
window.__g5all = () => {
  const keepW = G5.w, keepAll = G5.all, out = [];
  G5.all = true;
  for (const w of G5W) {
    G5.w = w.id; drawG5();
    const r = checkG5();
    const bads = [...document.querySelectorAll("#g5 [data-frame]")].filter((f) => f.querySelector(".checks .bad")).map((f) => f.dataset.frame);
    out.push({ w: w.id, ...r, bads });
  }
  G5.w = keepW; G5.all = keepAll; drawG5(); checkG5();
  const pages = [...document.querySelectorAll("#g5p [data-frame]")].filter((f) => f.querySelector(".checks .bad")).map((f) => f.dataset.frame);
  const qs = [...document.querySelectorAll("#g5q [data-qfig]")].filter((f) => f.style.outline).map((f) => f.dataset.qfig);
  return { widgets: out, pages, qs };
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-g5]"); if (b) { G5.w = b.dataset.g5; drawG5(); checkG5(); return; }
  const a = e.target.closest("[data-g5all]"); if (a) { G5.all = a.dataset.g5all === "1"; for (const x of document.querySelectorAll("[data-g5all]")) x.setAttribute("aria-pressed", String(x === a)); drawG5(); checkG5(); }
});

/* STUB */ function drawG5P() {} function drawG5Q() {}
