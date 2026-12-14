/* ==========================================================================
   Group 2: people and promises (H58 a). Inlined into widget-studio.html
   between the G2JS markers by src/inline-group1.py, after group 1's kit,
   whose helpers it uses: tile, room, fitRows, foot, moreTxt, btn, keep, snap,
   lcol, zq, ill1, ILL1, renderAt, keepCheck, frameHTML, homeBehind.
   ========================================================================== */

Object.assign(I, {
  wait: '<path d="M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  userm: '<circle cx="10" cy="8" r="4"/><path d="M2 21a8 8 0 0 1 13.3-6M16 19h6"/>',
  calclock: '<path d="M16 14v2.2l1.6 1M16 2v4M8 2v4M3 10h5M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"/><circle cx="16" cy="16" r="6"/>',
  refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  pen: '<path d="M12 20h9M16.4 3.6a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
});

/* line drawings for group 2's empty and error states (H52 a: hairline, one lighter detail) */
Object.assign(ILL1, {
  waitNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M30 8h36M30 64h36M34 8v10c0 6 14 12 14 18s-14 12-14 18v10M62 8v10c0 6-14 12-14 18s14 12 14 18v10"/></g><path d="m66 30 4 4 8-8" fill="none" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  plateNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M12 44h72v14a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4Z"/><path d="M12 44l10-26h52l10 26M34 44a14 6 0 0 0 28 0"/></g><path d="m42 26 4 4 8-8" fill="none" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  peopleNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="34" cy="26" r="10"/><path d="M14 62a20 20 0 0 1 40 0"/><circle cx="62" cy="30" r="8"/><path d="M58 46a16 16 0 0 1 20 16"/></g><circle cx="76" cy="18" r="9" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="m72 18 3 3 5-5" fill="none" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  teamSolo: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="38" cy="26" r="11"/><path d="M16 64a22 22 0 0 1 44 0"/></g><g fill="none" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round" stroke-dasharray="3 3"><circle cx="68" cy="30" r="8"/><path d="M56 62a14 14 0 0 1 24 0"/></g>',
  caughtUp: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M18 14h48a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H34l-12 10V50h-4a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4Z"/><path d="M26 26h32M26 36h20"/></g><circle cx="72" cy="50" r="11" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="m67 50 3.5 3.5L77 47" fill="none" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  boardNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="14" y="12" width="60" height="44" rx="4"/><path d="M14 24h60M44 24v32M22 34h14M22 42h10M52 34h14"/><path d="M30 64h28"/></g><circle cx="74" cy="54" r="10" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="m70 54 3 3 5-5" fill="none" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  pinUnset: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="14" y="10" width="56" height="52" rx="4"/><circle cx="28" cy="24" r="5"/><path d="M38 22h22M38 28h14M24 40h36M24 48h28"/></g><circle cx="74" cy="56" r="11" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="M74 51v10M69 56h10" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round"/>',
});

/* ---------- people: one avatar for a person or an agent (H41 b: agents look like people) ---------- */
const HUE3 = { "Jonas Schmidt": 250, "Ana Nowak": 300, "Marta Kowalczyk": 30, "Tomasz Lewandowski": 150, "Łukasz Wiśniewski": 75, "Paulina Zielińska": 340, "Ewa Wójcik": 205, "Marek Kowalski": 110,
  "Kasia Mazur": 15, "Piotr Zieliński": 230, "Lea Novak": 275, "Ben Carter": 175, "Ola Wrona": 50, Scout: 95, Ledger: 260, Atlas: 320 };
function avP(name, px) {
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const s = px ? `width:${px}px;height:${px}px;font-size:${Math.round(px * 0.4)}px;` : "";
  return `<span class="av" style="${s}background:oklch(var(--avl) var(--avc) ${HUE3[name] ?? 0});color:var(--avfg)">${esc(ini)}</span>`;
}
const gotIt = (on) => `<span class="gi${on ? " on" : ""}" aria-label="Got it">${svg("check")}</span>`;
const kindIc = { task: "check", mail: "mail", chat: "chat", comment: "msg" };

/* a two-line row: avatar, main line, second line (time or age first, rule 6), right side */
function pRow(av, main, line2, right, v, h, o = {}) {
  const cls = `mr pr${o.hover ? " hov" : ""}${o.done ? " dn" : ""}${o.cls ? " " + o.cls : ""}`;
  if (v === 1) return `<div class="${cls}" style="height:${h}px;align-items:center">${av}<span class="tt1">${main}</span>${o.mid ? `<span class="tp">${o.mid}</span>` : ""}${right}</div>`;
  return `<div class="${cls}" style="height:${h}px;padding-top:${(h - 40) / 2}px">${av}<span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span class="tt1" style="line-height:20px">${main}</span><span class="tm">${line2}</span></span>${right}</div>`;
}
/* a list that fills the tile: richest row that fits all, else whole rows and "N more" */
function listBody(items, r, per, name, o = {}) {
  const f = fitRows(items.length, r.H - (o.reserve || 0), o.hs || [[2, ROW1.two], [1, ROW1.one]], 32, r.W);
  const rows = items.slice(0, f.shown).map((x, i) => per(x, f.v, f.h, i)).join("");
  return { f, html: `<div class="col" style="flex:1">${rows}${f.more ? foot(`<span class="m">${r.title ? "" : esc(name) + ", "}${keep(f.more + " more")}</span>`) : o.foot || ""}</div>` };
}
/* two columns for very wide tiles (Team now, Inbox's rule) */
function twoCols(items, r, per, name) {
  const colW = Math.floor((r.W - 40) / 2), h = ROW1.two, perCol = Math.max(1, Math.floor((r.H - 32) / h));
  const a = items.slice(0, perCol), b = items.slice(perCol, perCol * 2), more = items.length - a.length - b.length;
  const fits = Math.floor(r.H / h) >= Math.ceil(items.length / 2);
  const A = fits ? items.slice(0, Math.ceil(items.length / 2)) : a, B = fits ? items.slice(Math.ceil(items.length / 2)) : b;
  return `<div class="col" style="flex:1"><div style="display:flex;gap:40px"><div class="col" style="width:${colW}px">${A.map((x, i) => per(x, 2, h, i)).join("")}</div><div class="col" style="width:${colW}px">${B.map((x, i) => per(x, 2, h, i + A.length)).join("")}</div></div>${!fits && more ? foot(`<span class="m">${keep(more + " more")}</span>`) : ""}</div>`;
}

/* ===================== W14 Waiting on ===================== */
/* [kind, who, what, where, age in days] — oldest first (the approved expanded-widgets drawing) */
const WAITON = [
  ["mail", "Łukasz Wiśniewski", "Invoice 2026-114", "Mail, sent by you", 8],
  ["mail", "Jonas Schmidt", "Re: Scope for phase 2", "Mail, sent by you", 5],
  ["task", "Ana Nowak", "Homepage illustrations", "Handed off, Website relaunch", 3],
  ["task", "Paulina Zielińska", "Signed workshop contract", "Waiting on, Workshops", 2],
  ["chat", "Tomasz Lewandowski", "Can you check the venue deposit?", "Your question, #berlin-workshop", 1],
  ["chat", "Marta Kowalczyk", "Which week works for the offsite?", "Your question, direct message", 0],
];
const ageTxt = (d) => (d === 0 ? "4 hours" : d === 1 ? "1 day" : `${d} days`);
function waitOnRow(x, v, h, o = {}) {
  const [kind, who, what, where, age] = x;
  const right = o.hover
    ? `<span style="display:flex;gap:6px;align-items:center;flex:none">${btn("Nudge", "", true).replace('class="btn', 'class="btn sm')}${gotIt()}</span>`
    : v === 1 ? `<span class="tw">${keep(ageTxt(age))}</span>${gotIt(o.done)}` : gotIt(o.done);
  return pRow(avP(who), esc(what), `<span class="tw0">${keep(ageTxt(age))}</span><span>${esc(who)}</span><span class="sub" style="overflow:hidden;text-overflow:ellipsis">${esc(where)}</span>`, right, v, h, { hover: o.hover, done: o.done, mid: v === 1 && o.wide ? `<span class="ni" style="margin:0">${svg(kindIc[kind])}</span>${esc(who)}` : "" });
}
function waitingW(tw, th, o = {}) {
  const items = o.rows || WAITON;
  const r = room(tw, th);
  if (!items.length) return { html: tile("Waiting on", tw, th, zq("waitNone", "Nobody owes you anything", tw, th), { bodyStyle: "flex-direction:column" }), layout: "Nothing waiting" };
  const per = (x, v, h, i) => waitOnRow(x, v, h, { hover: o.hoverRow === i, done: o.doneRow === i, wide: r.W >= 560 });
  const webFoot = o.web ? foot(`<span class="m" style="display:inline-flex;gap:6px;align-items:center">${svg("mail")}Mail you're waiting on shows in Moduo for Mac</span>`) : "";
  /* wide: the key number on the left (§11.1 rule 3, widened); Waiting on has no next thing to lift */
  if (r.W >= LCMIN) {
    const cw = lcol(r.W), LW = r.W - cw - 40;
    const f = snap(clamp(64, Math.min(r.H * 0.3, cw * 0.56), 132));
    const old = items[0];
    /* as Inbox's counts column: the number large and light, its word under it */
    const left = `<div class="cc" style="width:${cw}px"><div class="big" style="font-size:${f}px">${keep(String(items.length))}</div><div class="cap">${keep("waiting on others")}</div><div class="cap1">${keep(`Oldest ${ageTxt(old[4])}, ${old[1]}`)}</div></div>`;
    const lb = listBody(items, { ...r, W: LW }, (x, v, h, i) => waitOnRow(x, LW >= 560 ? 1 : v, LW >= 560 ? ROW1.one : h, { hover: o.hoverRow === i, done: o.doneRow === i, wide: LW >= 560 }), "Waiting on", { hs: LW >= 560 ? [[1, ROW1.one]] : undefined, foot: webFoot });
    return { html: tile("Waiting on", tw, th, left + `<div style="width:${LW}px;flex:none;display:flex">${lb.html}</div>`, { bodyStyle: "gap:40px" }), layout: `The count on the left; ${lb.f.shown} rows on the right${lb.f.more ? `, ${lb.f.more} more` : ""}` };
  }
  const lb = listBody(items, r, per, "Waiting on", { foot: webFoot, reserve: o.web ? 32 : 0 });
  return { html: tile("Waiting on", tw, th, lb.html), layout: `${lb.f.v === 2 ? "Two lines" : "One line"} per item, oldest first${lb.f.more ? `, ${lb.f.more} more` : ""}` };
}

/* ===================== W15 On my plate ===================== */
/* [kind, who, what, why, age] — oldest first; an item leaves when you answer it (the line with Activity) */
const PLATE = [
  ["mail", "Jonas Schmidt", "Re: Revised scope, two small notes", "Needs your reply", "2 days", "Reply"],
  ["task", "Ana Nowak", "Review the homepage copy", "Handed to you, Website relaunch", "1 day", "Open"],
  ["chat", "Marta Kowalczyk", "Can you look at v3 of the logo?", "Mentioned you, #design", "3 hours", "Reply"],
  ["comment", "Tomasz Lewandowski", "Q1 hiring plan", "Commented on your task", "2 hours", "Reply"],
  ["task", "Paulina Zielińska", "Approve the workshop agenda", "Assigned to you, Workshops", "1 hour", "Open"],
  ["chat", "Kasia Mazur", "Are we still on for Friday?", "Sent you a message", "20 min", "Reply"],
];
function plateRow(x, v, h, o = {}) {
  const [kind, who, what, why, age, act] = x;
  const right = o.hover ? `<span style="display:flex;gap:6px;flex:none">${btn(act, "", true).replace('class="btn', 'class="btn sm')}</span>` : v === 1 ? `<span class="tw">${keep(age)}</span>` : `<span class="tw" style="line-height:20px">${keep(age)}</span>`;
  return pRow(avP(who), esc(what), `<span class="ni" style="margin:0;width:14px">${svg(kindIc[kind])}</span><span>${esc(who)}</span><span class="sub" style="overflow:hidden;text-overflow:ellipsis">${esc(why)}</span>`, right, v, h, { hover: o.hover, mid: v === 1 && o.wide ? esc(who) : "" });
}
function plateW(tw, th, o = {}) {
  const items = o.noChat ? PLATE.filter((x) => x[0] !== "chat") : o.rows || PLATE;
  const r = room(tw, th);
  if (!items.length) return { html: tile("On my plate", tw, th, zq("plateNone", "Nothing waiting on you", tw, th), { bodyStyle: "flex-direction:column" }), layout: "Nothing waiting on you" };
  const webFoot = o.web ? foot(`<span class="m" style="display:inline-flex;gap:6px;align-items:center">${svg("mail")}Mail that needs your reply shows in Moduo for Mac</span>`) : "";
  /* wide: the oldest thing large on the left with its one action (H56 a) */
  if (r.W >= LCMIN) {
    const cw = lcol(r.W), LW = r.W - cw - 40;
    const [kind, who, what, why, age, act] = items[0];
    const left = `<div class="lc1" style="width:${cw}px"><span class="nx">${svg(kindIc[kind])}${keep(age)}</span><div class="nt">${esc(what)}</div><div class="nm">${avP(who)}<span>${esc(who)}</span><span class="sub">${esc(why)}</span></div><div style="margin-top:16px;display:flex;gap:8px">${btn(act, kind === "mail" || kind === "chat" || kind === "comment" ? "reply" : "")}</div></div>`;
    const wideRow = LW >= 560;
    const lb = listBody(items.slice(1), { ...r, W: LW }, (x, v, h, i) => plateRow(x, wideRow ? 1 : v, wideRow ? ROW1.one : h, { hover: o.hoverRow === i + 1, wide: wideRow }), "On my plate", { hs: wideRow ? [[1, ROW1.one]] : undefined, foot: webFoot });
    return { html: tile("On my plate", tw, th, left + `<div style="width:${LW}px;flex:none;display:flex">${lb.html}</div>`, { bodyStyle: "gap:40px" }), layout: `The oldest on the left with ${act}; ${lb.f.shown} more on the right` };
  }
  const chatFoot = o.noChat ? foot(`<span class="m" style="display:inline-flex;gap:6px;align-items:center">${svg("chat")}Chat waiting for you is in Catch up</span>`) : "";
  const lb = listBody(items, r, (x, v, h, i) => plateRow(x, v, h, { hover: o.hoverRow === i, wide: r.W >= 560 }), "On my plate", { foot: webFoot || chatFoot, reserve: o.web || o.noChat ? 32 : 0 });
  return { html: tile("On my plate", tw, th, lb.html), layout: `${lb.f.v === 2 ? "Two lines" : "One line"} per item, oldest first${lb.f.more ? `, ${lb.f.more} more` : ""}` };
}

/* ===================== W21 People to reach ===================== */
/* [name, reason (first, rule 6), reason icon, company, about] — Needs attention and Reconnect, merged (H11) */
const REACH = [
  ["Paulina Zielińska", "Follow-up due today", "calclock", "Zielińska Studio", "The workshop contract"],
  ["Ewa Wójcik", "Lead quiet for 3 weeks", "userm", "Brightline", "Proposal sent 21 November"],
  ["Jonas Schmidt", "Last talked 6 weeks ago", "clock", "Northwind", "Phase 2 kickoff"],
  ["Marek Kowalski", "Follow-up due Friday", "calclock", "Kowalski & Co", "Logo files"],
  ["Tomasz Lewandowski", "Last talked 2 months ago", "clock", "Lumen", "Coffee in Warsaw"],
];
function reachRow(x, v, h, o = {}) {
  const [name, why, ic, co] = x;
  const right = o.hover ? `<span style="display:flex;gap:6px;flex:none">${btn("Write", "", true).replace('class="btn', 'class="btn sm')}${btn("Later", "", true).replace('class="btn', 'class="btn sm')}</span>` : v === 1 ? `<span class="tw rs">${svg(ic)}${keep(esc(why))}</span>` : "";
  return pRow(avP(name), esc(name), `<span class="tw0 rs">${svg(ic)}${keep(esc(why))}</span><span class="sub" style="overflow:hidden;text-overflow:ellipsis">${esc(co)}</span>`, right, v, h, { hover: o.hover, mid: v === 1 && o.wide ? esc(co) : "" });
}
function reachW(tw, th, o = {}) {
  const items = o.rows || REACH;
  const r = room(tw, th);
  if (!items.length) return { html: tile("People to reach", tw, th, zq("peopleNone", "You're in touch with everyone", tw, th), { bodyStyle: "flex-direction:column" }), layout: "Nobody to reach" };
  if (r.W >= LCMIN) {
    const cw = lcol(r.W), LW = r.W - cw - 40;
    const [name, why, ic, co, about] = items[0];
    const left = `<div class="lc1" style="width:${cw}px"><span class="nx">${svg(ic)}${keep(esc(why))}</span><div style="display:flex;gap:12px;align-items:center;margin-top:12px">${avP(name, 40)}<div style="min-width:0"><div class="nt" style="margin:0;font-size:20px">${esc(name)}</div><div class="nm" style="margin-top:2px">${esc(co)}</div></div></div><div class="nm" style="margin-top:12px">${esc(about)}</div><div style="margin-top:16px;display:flex;gap:8px">${btn("Write", "pen")}</div></div>`;
    const wideRow = LW >= 560;
    const lb = listBody(items.slice(1), { ...r, W: LW }, (x, v, h, i) => reachRow(x, wideRow ? 1 : v, wideRow ? ROW1.one : h, { hover: o.hoverRow === i + 1, wide: wideRow }), "People to reach", { hs: wideRow ? [[1, ROW1.one]] : undefined });
    return { html: tile("People to reach", tw, th, left + `<div style="width:${LW}px;flex:none;display:flex">${lb.html}</div>`, { bodyStyle: "gap:40px" }), layout: `The first person on the left with Write; ${lb.f.shown} more on the right` };
  }
  const lb = listBody(items, r, (x, v, h, i) => reachRow(x, v, h, { hover: o.hoverRow === i, wide: r.W >= 560 }), "People to reach");
  return { html: tile("People to reach", tw, th, lb.html), layout: `${lb.f.v === 2 ? "Two lines" : "One line"} per person, the reason first${lb.f.more ? `, ${lb.f.more} more` : ""}` };
}

/* ===================== W28 Team now ===================== */
/* [name, Chat's now line, Tasks' load line] — team-widget.tsx; commas instead of middle dots */
const TEAM = [
  ["Ana Nowak", "Focusing until 11:30", "Focus 4, about 3 h, 2 in progress"],
  ["Kasia Mazur", "In a meeting until 12:00", "Focus 2, about 1 h 30 min, 1 waiting"],
  ["Marta Kowalczyk", "Active", "3 in progress, 2 due this week"],
  ["Piotr Zieliński", "Active", "Focus 5, about 4 h, 4 due this week"],
  ["Lea Novak", "Out until Wednesday", "1 waiting"],
  ["Ben Carter", "Away", "Nothing lined up"],
  ["Ola Wrona", "Active", "Focus 1, about 20 min"],
  ["Tomasz Lewandowski", "Away", "2 in progress"],
];
function teamRow(x, v, h, o = {}) {
  const [name, now, load] = x;
  const right = o.hover ? `<span class="acts" style="color:var(--muted)"><span>${svg("chev")}</span></span>` : "";
  const nowS = `<span class="nowt${/^Focusing|meeting/.test(now) ? " busy" : /^Away|^Out/.test(now) ? " away" : ""}">${keep(esc(now))}</span>`;
  if (v === 1) return pRow(avP(name), esc(name), "", `<span class="tw" style="min-width:0;flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis">${esc(load)}</span>${right}`, 1, h, { hover: o.hover, mid: nowS });
  return pRow(avP(name), `${esc(name)}`, `${nowS}<span class="sub" style="overflow:hidden;text-overflow:ellipsis">${esc(load)}</span>`, right, 2, h, { hover: o.hover });
}
function teamW(tw, th, o = {}) {
  const items = o.agents ? [...TEAM.slice(0, 3), ["Scout", "Working on Plan next week", "An agent"], ["Ledger", "Working on Invoice Acme", "An agent"], ...TEAM.slice(3)] : o.rows || TEAM;
  const r = room(tw, th);
  const name = o.team ? "Design team" : "Team now";
  if (o.solo) return { html: tile("Team now", tw, th, zq("teamSolo", "Just you here for now", tw, th, `<div style="margin-top:12px">${btn("Invite someone", "plus", true)}</div>`), { bodyStyle: "flex-direction:column" }), layout: "Just you in the workspace" };
  const per = (x, v, h, i) => teamRow(x, v, h, { hover: o.hoverRow === i });
  if (r.W >= 1700) return { html: tile(name, tw, th, twoCols(items, r, per, name), { icon: o.team ? "users" : "" }), layout: "Two columns, everyone" };
  const lb = listBody(items, r, per, name, { hs: r.W >= 560 ? [[2, ROW1.two], [1, ROW1.one]] : [[2, ROW1.two]] });
  return { html: tile(name, tw, th, lb.html, { icon: o.team ? "users" : "" }), layout: `${lb.f.v === 2 ? "Two lines" : "One line"} per person${lb.f.more ? `, ${lb.f.more} more` : ""}` };
}

/* ===================== W52 Board (agents) ===================== */
/* what waits for you: [kind, agent, what, detail, age, action] */
const BOARDW = [
  ["approval", "Scout", "Move “Draft the January newsletter” to Thursday", "A change to approve", "12 min", "Review"],
  ["question", "Ledger", "Which rate for the Acme invoice: 2025's or 2026's?", "A question for you", "35 min", "Reply"],
  ["approval", "Scout", "New task: Chase the Northwind invoice", "A new task to approve", "1 hour", "Review"],
];
/* what agents hold, as Mike's Board lists it (H68 b) */
const BOARDH = [["Scout", "Plan next week"], ["Ledger", "Invoice Acme, launch phase one"]];
/* at work: [agent, what it's doing (its leases, folded in), available now] */
const BOARDA = [
  ["Scout", "Working on Plan next week", 0],
  ["Ledger", "Working on Invoice Acme, launch phase one", 0],
  ["Atlas", "Available now", 1],
];
function boardWaitRow(x, v, h, o = {}) {
  const [kind, agent, what, detail, age, act] = x;
  const right = o.hover ? btn(act, "", true).replace('class="btn', 'class="btn sm') : v === 1 ? `<span class="tw">${keep(age)}</span>` : `<span class="tw" style="line-height:20px">${keep(age)}</span>`;
  return pRow(avP(agent), esc(what), `<span>${esc(agent)}</span><span class="sub">${esc(detail)}</span>`, right, v, h, { hover: o.hover });
}
function boardAtRow(x, v, h) {
  const [agent, doing, avail] = x;
  return pRow(avP(agent), esc(agent), "", `<span class="tw${avail ? "" : ""}" style="max-width:60%;overflow:hidden;text-overflow:ellipsis;text-align:right">${esc(doing)}</span>`, 1, h);
}
const glab = (t) => `<div class="glab">${keep(esc(t))}</div>`;
function boardW(tw, th, o = {}) {
  const wait = o.wait || BOARDW, at = o.at || BOARDA;
  const r = room(tw, th);
  if (!wait.length && !at.length) return { html: tile("Board", tw, th, zq("boardNone", "Nothing from agents right now", tw, th), { bodyStyle: "flex-direction:column" }), layout: "Nothing from agents" };
  /* wide: what waits for you on the left, who's at work on the right */
  if (r.W >= LCMIN) {
    const LW = Math.round((r.W - 40) * 0.58), RW = r.W - 40 - LW;
    const lb = listBody(wait, { ...r, W: LW, H: r.H - 28 }, (x, v, h, i) => boardWaitRow(x, v, h, { hover: o.hoverRow === i }), "Board");
    const atRows = o.split ? BOARDA.map((x) => boardAtRow([x[0], x[2] ? "Available now" : "At work", x[2]], 1, ROW1.one)).join("") + glab("Held") + BOARDH.map((x) => pRow(avP(x[0]), esc(x[1]), "", `<span class="tw">${esc(x[0])}</span>`, 1, ROW1.one)).join("") : at.map((x) => boardAtRow(x, 1, ROW1.one)).join("");
    const L = `<div class="col" style="width:${LW}px;flex:none">${glab("Waiting for you")}${wait.length ? lb.html : `<div class="t2 dim" style="margin-top:4px">Nothing waiting for you</div>`}</div>`;
    const R = `<div class="col" style="width:${RW}px;flex:none">${glab("At work")}${atRows}</div>`;
    return { html: tile("Board", tw, th, L + R, { bodyStyle: "gap:40px" }), layout: "What waits for you on the left, who's at work on the right" };
  }
  /* narrow: what waits for you first; at work below if it fits, else one line of names */
  const atH = 28 + at.length * ROW1.one;
  const roomForAt = r.H - atH - 28;
  const f = fitRows(wait.length, roomForAt, [[2, ROW1.two], [1, ROW1.one]], 0, r.W);
  if (wait.length && f.shown === wait.length) {
    const w = wait.map((x, i) => boardWaitRow(x, f.v, f.h, { hover: o.hoverRow === i })).join("");
    return { html: tile("Board", tw, th, `<div class="col" style="flex:1">${glab("Waiting for you")}${w}<div style="margin-top:12px">${glab("At work")}${at.map((x) => boardAtRow(x, 1, ROW1.one)).join("")}</div></div>`), layout: "What waits for you, then who's at work" };
  }
  const names = at.map((x) => x[0]);
  const atLine = foot(`<span class="m">${keep(esc(names.length === 1 ? names[0] : names.slice(0, -1).join(", ") + " and " + names[names.length - 1]) + " at work")}</span>`);
  const lb = listBody(wait, { ...r, H: r.H - 28 - 32 }, (x, v, h, i) => boardWaitRow(x, v, h, { hover: o.hoverRow === i }), "Board");
  return { html: tile("Board", tw, th, `<div class="col" style="flex:1">${wait.length ? glab("Waiting for you") : ""}<div class="col" style="flex:none">${lb.html}</div>${atLine}</div>`), layout: "What waits for you; who's at work in one line" };
}

/* ===================== W50 Catch up ===================== */
/* [who, why (Catch up's own words), when, quiet] — Chat's catchup/widget.ts; quiet lines are listed, never counted */
const CATCH = [
  ["Marta Kowalczyk", "mentioned you, design", "10:31"],
  ["Ana Nowak", "sent you a message", "10:12"],
  ["Jonas Schmidt", "replied in your chain, northwind", "09:58"],
  ["Tomasz Lewandowski", "added you to offsite", "09:40", 1],
  ["Kasia Mazur", "mentioned your team, launch", "Yesterday"],
  ["Ana Nowak", "you asked to be reminded", "Yesterday"],
];
const SNIP = { "Marta Kowalczyk": "Can you look at v3? The wordmark is tighter now.", "Ana Nowak": "Agenda for Friday is in the doc, comments welcome.", "Jonas Schmidt": "One more thing: can the March milestone say draft?", "Kasia Mazur": "Launch checklist is ready for a last look.", "Tomasz Lewandowski": "" };
function catchRow(x, v, h, o = {}) {
  const [who, why, at, quiet] = x;
  const acts = `<span class="acts"><span>${svg("reply")}</span><span>${svg("clock")}</span><span>${svg("check")}</span></span>`;
  const right = o.hover ? acts : v === 1 ? `<span class="tw">${keep(esc(at))}</span>` : "";
  const main = `<span class="cw${quiet ? " q" : ""}"><b>${esc(who)}</b> ${esc(why)}</span>`;
  /* two lines: the time first (rule 6), then what they said */
  return pRow(avP(who), main, `<span class="tw0">${keep(esc(at))}</span><span class="sub" style="overflow:hidden;text-overflow:ellipsis">${esc(quiet ? "" : SNIP[who] || "")}</span>`, right, v, h, { hover: o.hover });
}
function catchW(tw, th, o = {}) {
  const items = o.rows || CATCH;
  const r = room(tw, th);
  if (o.st === "offline") return { html: tile("Catch up", tw, th, zq("caughtUp", "Can't reach Chat right now", tw, th, `<div class="zs">Showing what was here at 10:31</div>`), { bodyStyle: "flex-direction:column" }), layout: "Offline: says so, in Chat's words" };
  if (!items.length) return { html: tile("Catch up", tw, th, zq("caughtUp", "All caught up", tw, th), { bodyStyle: "flex-direction:column" }), layout: "All caught up" };
  const count = items.filter((x) => !x[3]).length;
  /* wide: the count on the left, as Inbox */
  if (r.W >= LCMIN) {
    const cw = lcol(r.W), LW = r.W - cw - 40;
    const f = snap(clamp(64, Math.min(r.H * 0.3, cw * 0.56), 132));
    const left = `<div class="cc" style="width:${cw}px"><div class="big" style="font-size:${f}px">${keep(String(count))}</div><div class="cap">${keep("waiting for you")}</div></div>`;
    const lb = listBody(items, { ...r, W: LW }, (x, v, h, i) => catchRow(x, v, h, { hover: o.hoverRow === i }), "Catch up");
    return { html: tile("Catch up", tw, th, left + `<div style="width:${LW}px;flex:none;display:flex">${lb.html}</div>`, { bodyStyle: "gap:40px" }), layout: `The count on the left, as Inbox; ${lb.f.shown} rows` };
  }
  const lb = listBody(items, r, (x, v, h, i) => catchRow(x, v, h, { hover: o.hoverRow === i }), "Catch up");
  return { html: tile("Catch up", tw, th, lb.html), layout: `${lb.f.v === 2 ? "Two lines" : "One line"} per item, newest first${lb.f.more ? `, ${lb.f.more} more` : ""}` };
}

/* ===================== W59 Agent output pin ===================== */
const PIN = {
  agent: "Ledger", job: "Unpaid invoices", when: "Today, 08:00",
  head: "2 invoices unpaid past 30 days",
  lines: [["Northwind, November", "4,200 EUR, 34 days"], ["Acme, phase one deposit", "1,800 EUR, 31 days"]],
  tail: "A reminder for each is drafted in Mail, not sent.",
};
function pinW(tw, th, o = {}) {
  const r = room(tw, th);
  if (o.st === "unset") return { html: tile("Agent output", tw, th, `<div class="zero ${th >= 260 ? "c" : "r"}">${ill1("pinUnset", th >= 260 ? 88 : 48)}<div><div class="zt">Pin one agent's latest result</div>${th >= 260 ? `<div class="zs">It refreshes each time the agent runs.</div>` : ""}</div>${btn("Set up")}</div>`), layout: "Not set up yet: Set up opens its settings" };
  const short = th < 160;
  const head = `<div class="pinh">${avP(PIN.agent)}<span class="n">${esc(PIN.agent)}</span><span class="sub">${esc(PIN.job)}</span><span class="tw" style="margin-left:auto">${keep(o.st === "running" ? "Running since 10:38" : o.st === "failed" ? "Stopped at 08:00" : PIN.when)}</span></div>`;
  if (o.st === "failed") {
    const body = `<div class="col" style="flex:1">${head}<div class="t2" style="margin-top:${short ? 8 : 14}px">${esc("Ledger couldn't open Mail, so this morning's run stopped.")}</div>${short ? "" : `<div class="tm" style="margin-top:4px"><span>${esc("The last result is from Friday, 08:00.")}</span></div>`}<div class="g1f foot" style="margin-top:auto">${btn("Run again", "refresh", true)}${short ? "" : btn("Open in Chat", "", true)}</div></div>`;
    return { html: tile(PIN.agent, tw, th, body, { noTitle: true }), layout: "The last run failed: says why, in words" };
  }
  const dim = o.st === "running" ? ' style="opacity:.5"' : "";
  const lines = PIN.lines.map(([a, b]) => `<div class="pl"><span class="a">${esc(a)}</span><span class="b">${keep(esc(b))}</span></div>`).join("");
  const nLines = short ? 0 : Math.max(0, Math.min(PIN.lines.length, Math.floor((r.H + 30 - 26 - 14 - 24 - 10 - 40) / 30)));
  const showTail = !short && r.H + 30 - 26 - 14 - 24 - 10 - 40 - nLines * 30 >= 40;
  const body = `<div class="col" style="flex:1">${head}<div${dim} class="col"><div class="t2" style="margin-top:${short ? 8 : 14}px">${esc(PIN.head)}</div>${short ? `<div class="tm"><span>${esc(PIN.lines.map((x) => x[0]).join(", "))}</span></div>` : `<div style="margin-top:10px">${PIN.lines.slice(0, nLines).map(([a, b]) => `<div class="pl"><span class="a">${esc(a)}</span><span class="b">${keep(esc(b))}</span></div>`).join("")}</div>${showTail ? `<div class="tm" style="margin-top:6px;white-space:normal"><span>${esc(PIN.tail)}</span></div>` : ""}`}</div>${short ? "" : `<div class="g1f foot" style="margin-top:auto">${btn("Run again", "refresh", true)}${r.W >= 330 ? btn("Open in Chat", "", true) : ""}</div>`}</div>`;
  void lines;
  return { html: tile(PIN.agent, tw, th, body, { noTitle: true }), layout: short ? "The result's first line and where it's from" : `The result: its heading and ${nLines} lines` };
}

/* ===================== an agent's proposal, dashed where the work is (H41 b) ===================== */
function proposalFig(W) {
  const t = tileSize(W, (WINS.find((x) => x[0] === W) || [W, 900])[1], 2, 2);
  const q = [QUEUE[0], QUEUE[1], ["Chase the Northwind invoice", "Admin", "Today", "", "Scout"], ...QUEUE.slice(2)];
  return focusW(t.w, t.h, { rows: q });
}

/* ===================== the registry ===================== */
const G2 = { w: "waiting", all: true };
const G2W = [
  { id: "waiting", name: "Waiting on", cat: "W14", sizes: ["2x1", "2x2", "4x2"], render: waitingW, mod: "Tasks", about: "Where the ball is in someone else's court: tasks you handed off or marked waiting, mail you asked to be reminded about, and questions you asked in chat with no reply. Oldest first, each with its age. Got it is one step; Nudge (on hover) opens the thread. From 860 px inside, the count sits on the left (§11.1 rule 3).",
    states: [["got", "Got it: the row strikes through and stays until you leave Home (as H27 a)", "2x2", { doneRow: 1 }], ["hover", "Hover on a row: Nudge and Got it", "2x2", { hoverRow: 0 }], ["web", "Moduo on the web: mail lives on your Mac (K10)", "2x2", { web: true, rows: WAITON.filter((x) => x[0] !== "mail") }], ["empty", "Nothing waiting", "2x2", { rows: [] }], ["empty21", "Nothing waiting (2×1)", "2x1", { rows: [] }]] },
  { id: "plate", name: "On my plate", cat: "W15", sizes: ["2x1", "2x2", "4x2"], render: plateW, mod: "Tasks", about: "What waits on you: tasks handed or assigned to you, mentions and messages, comments on your tasks, and mail that needs your reply. An item stays only until you answer it; Activity is what happened. From 860 px inside, the oldest sits on the left with its one action (H56 a).",
    states: [["hover", "Hover on a row: its one action", "2x2", { hoverRow: 1 }], ["quiet", "A quiet day: two things", "2x2", { rows: PLATE.slice(3, 5) }], ["web", "Moduo on the web: mail lives on your Mac (K10)", "2x2", { web: true, rows: PLATE.filter((x) => x[0] !== "mail") }], ["empty", "Nothing waiting on you", "2x2", { rows: [] }], ["empty21", "Nothing waiting on you (2×1)", "2x1", { rows: [] }]] },
  { id: "reach", name: "People to reach", cat: "W21", sizes: ["2x1", "2x2"], render: reachW, mod: "Contacts", about: "Needs attention and Reconnect, merged (H11): a follow-up that's due, a lead gone quiet, someone you haven't talked to in a while. The reason comes first, never in red. Write opens a new mail to them; Later hides them for a week.",
    states: [["hover", "Hover on a row: Write and Later", "2x2", { hoverRow: 1 }], ["empty", "Nobody to reach", "2x2", { rows: [] }], ["empty21", "Nobody to reach (2×1)", "2x1", { rows: [] }]] },
  { id: "team", name: "Team now", cat: "W28", sizes: ["2x2", "4x2", "4x4"], render: teamW, mod: "Tasks", about: "Each person with Chat's now line and Tasks' load: their Focus and its time, what's in progress, waiting and due this week. Ownership, never surveillance. A row opens that person's tasks. It can show one team. Very wide tiles go to two columns.",
    states: [["hover", "Hover on a row: it opens their tasks", "2x2", { hoverRow: 0 }], ["team", "One team picked: its name is the title", "4x2", { team: true, rows: TEAM.slice(0, 4) }], ["solo", "Just you in the workspace", "2x2", { solo: true }]] },
  { id: "board", name: "Board", cat: "W52", sizes: ["2x2", "4x2"], render: boardW, mod: "Chat", about: "Agents in this workspace, drawn like people (H41 b): what waits for you (changes to approve, questions) and who's at work. What an agent holds is folded into its row. Offered only when agents are on for the workspace; while they're off, it isn't in the gallery and nothing about agents shows on Home.",
    states: [["hover", "Hover on a row: Review", "2x2", { hoverRow: 0 }], ["question", "Only a question waiting", "2x2", { wait: [BOARDW[1]] }], ["none", "Nothing from agents", "2x2", { wait: [], at: [] }]] },
  { id: "catch", name: "Catch up", cat: "W50", sizes: ["2x1", "2x2"], render: catchW, mod: "Chat", about: "Chat that's waiting for you, in Catch up's own words, newest first. A quiet line (someone added you to a channel) is listed but never counted. From 860 px inside, the count sits on the left, as Inbox's does.",
    states: [["hover", "Hover on a row: Reply, Later, Done, as in Catch up", "2x2", { hoverRow: 0 }], ["offline", "Offline", "2x2", { st: "offline" }], ["empty", "All caught up", "2x2", { rows: [] }], ["empty21", "All caught up (2×1)", "2x1", { rows: [] }]] },
  { id: "pin", name: "Agent output pin", cat: "W59", sizes: ["2x1", "2x2"], render: pinW, mod: "Chat", about: "One agent's latest result, refreshed each time it runs. The agent's name is the title, drawn as a person. Run again starts it now; Open in Chat goes to its channel.",
    states: [["running", "Running now: the last result stays, dimmed", "2x2", { st: "running" }], ["failed", "The last run failed", "2x2", { st: "failed" }], ["failed21", "The last run failed (2×1)", "2x1", { st: "failed" }], ["unset", "Not set up yet", "2x2", { st: "unset" }]] },
];

/* the expanded view for a group-2 widget: one box over a dimmed Home (H22 a) */
function expanded2(w, W, H) {
  const bw = Math.min(960, W - 64), bh = Math.min(640, H - 60);
  const x = Math.round((W - bw) / 2), y = Math.round((H - bh) / 2);
  const head = (t) => `<div class="xh"><span class="xt">${esc(t)}</span><span class="sp"></span><span class="xi">${svg("gear")}</span><span class="xq">Open in ${esc(w.mod)}${svg("ext")}</span><span class="xi">${svg("x")}</span></div>`;
  const h2 = ROW1.two;
  let body = "";
  if (w.id === "waiting") body = WAITON.map((r, i) => waitOnRow(r, 2, h2, { hover: i === 0 })).join("");
  if (w.id === "plate") body = PLATE.map((r, i) => plateRow(r, 2, h2, { hover: i === 0 })).join("");
  if (w.id === "reach") body = REACH.map((r, i) => reachRow(r, 2, h2, { hover: i === 0 })).join("");
  if (w.id === "team") body = TEAM.map((r) => teamRow(r, 2, h2)).join("");
  if (w.id === "board") body = glab("Waiting for you") + BOARDW.map((r) => boardWaitRow(r, 2, h2)).join("") + `<div style="margin-top:16px">${glab("At work")}</div>` + BOARDA.map((r) => boardAtRow(r, 1, ROW1.one)).join("");
  if (w.id === "catch") body = CATCH.map((r) => catchRow(r, 2, h2)).join("");
  if (w.id === "pin") body = `<div class="pinh">${avP(PIN.agent)}<span class="n">${esc(PIN.agent)}</span><span class="sub">${esc(PIN.job)}, every morning at 08:00</span><span class="tw" style="margin-left:auto">${keep(PIN.when)}</span></div><div class="t2" style="margin-top:16px;font-size:17px">${esc(PIN.head)}</div><div style="margin-top:10px;max-width:560px">${PIN.lines.map(([a, b]) => `<div class="pl"><span class="a">${esc(a)}</span><span class="b">${keep(esc(b))}</span></div>`).join("")}</div><div class="tm" style="margin-top:8px"><span>${esc(PIN.tail)}</span></div><div style="display:flex;gap:8px;margin-top:20px">${btn("Run again", "refresh", true)}${btn("Open in Chat", "", true)}</div><div class="glab" style="margin-top:28px">Earlier runs</div>${[["Friday, 08:00", "1 invoice unpaid past 30 days"], ["Thursday, 08:00", "Nothing unpaid past 30 days"]].map(([a, b]) => `<div class="pl"><span class="a">${esc(b)}</span><span class="b">${keep(esc(a))}</span></div>`).join("")}`;
  const title = w.id === "pin" ? PIN.agent : w.name;
  return `<div class="win" style="width:${W}px;height:${H}px">${homeBehind(W, H)}<div class="scrim"></div><div class="xbox" style="left:${x}px;top:${y}px;width:${bw}px;height:${bh}px">${head(title)}<div class="xb">${body}</div></div></div>`;
}

function drawG2() {
  const host = $("#g2"); if (!host) return;
  const w = G2W.find((x) => x.id === G2.w);
  const wins = G2.all ? WINS : WINS.filter(([W]) => [1024, 1440, 2560, 5120].includes(W));
  let html = `<div class="card"><h3>${esc(w.name)} <span class="k">${w.cat}</span></h3><p class="muted" style="font-size:14px">${esc(w.about)}</p><p class="subtle">Sizes: ${w.sizes.map((s) => s.replace("x", "×")).join(", ")}. Every size at ${wins.length === WINS.length ? "all seven windows" : "four of the seven windows"}, at 100%.</p></div>`;
  for (const s of w.sizes) {
    html += `<h2 style="margin-top:8px">${esc(w.name)} at ${s.replace("x", "×")}</h2>`;
    for (const [W, H] of wins) {
      const { t, b } = renderAt(w, s, W, H);
      html += frameHTML(`g2-${w.id}-${s}-${W}`, `${W}×${H} window`, t.w, t.h, b);
    }
  }
  html += `<h2 style="margin-top:8px">${esc(w.name)}: states</h2><p class="muted">At the size named, in a 1440×900 window.</p>`;
  for (const [id, head, s, o] of w.states) {
    const { t, b } = renderAt(w, s, 1440, 900, o);
    html += frameHTML(`g2-${w.id}-st-${id}`, `${head} (${s.replace("x", "×")})`, t.w, t.h, b);
  }
  if (w.id === "board") {
    const b = proposalFig(1440);
    html += `<h2 style="margin-top:8px">An agent's proposal, where the work is (H41 b)</h2><p class="muted">Scout proposes a new task. It shows dashed in Focus, the widget that shows tasks, as Calendar draws proposals. Accept or dismiss it on hover, or in Board.</p>`;
    html += frameHTML("g2-board-prop", "Focus with Scout's proposed task (2×2)", tileSize(1440, 900, 2, 2).w, tileSize(1440, 900, 2, 2).h, { html: b.html, layout: "A proposed task, dashed, in its place in the queue" });
  }
  html += `<h2 style="margin-top:8px">${esc(w.name)}: expanded</h2><p class="muted">One box over a dimmed Home, as Inbox (H22 a, H23 a). 1440×900 window.</p>`;
  html += `<div class="frame" data-frame="g2-${w.id}-x" data-nocheck="1"><div class="scroller">${expanded2(w, 1440, 900)}</div>${noteHTML("g2-" + w.id + "-x")}</div>`;
  host.innerHTML = html;
  $("#g2pick").innerHTML = G2W.map((x) => `<button type="button" aria-pressed="${x.id === G2.w}" data-g2="${x.id}">${esc(x.name)}</button>`).join("");
}
function checkG2() {
  let bad = 0, n = 0, keepBad = 0;
  for (const f of document.querySelectorAll("#g2 [data-frame], #g2q [data-frame]")) {
    const c = check(f); if (!c) continue; n++;
    const k = keepCheck(f); keepBad += k;
    if (c.cut || c.small || c.loose || k) bad++;
    const el = f.querySelector("[data-checks]");
    if (el) el.innerHTML = `<span class="${c.cut ? "bad" : "ok"}">${c.cut ? c.cut + " texts cut off" : "Nothing cut off"}</span><span class="${k ? "bad" : "ok"}">${k ? k + " numbers, times or labels cut" : "Numbers, times and labels whole"}</span><span class="${c.small ? "bad" : "ok"}">${c.small ? c.small + " texts under 11 px" : "No text under 11 px"}</span><span class="${c.loose ? "bad" : "ok"}">${c.loose ? c.loose + " rows taller than their text" : "No row taller than its text"}</span>`;
  }
  return { n, bad, keepBad };
}
window.__g2all = () => {
  const keepW = G2.w, keepAll = G2.all, out = [];
  G2.all = true;
  for (const w of G2W) {
    G2.w = w.id; drawG2();
    const r = checkG2();
    const bads = [...document.querySelectorAll("#g2 [data-frame]")].filter((f) => f.querySelector(".checks .bad")).map((f) => f.dataset.frame);
    out.push({ w: w.id, ...r, bads });
  }
  G2.w = keepW; G2.all = keepAll; drawG2(); checkG2();
  return out;
};
window.__rev2 = (wid, wins, scale) => {
  let o = document.getElementById("rev");
  if (!o) { o = document.createElement("div"); o.id = "rev"; o.style.cssText = "position:fixed;inset:0;z-index:99;background:#050505;overflow:auto;padding:12px"; document.body.appendChild(o); }
  G2.w = wid; drawG2();
  const frames = [...document.querySelectorAll("#g2 [data-frame]")].filter((f) => (wins === "st" ? /-st-|-x$|-prop$/.test(f.dataset.frame) : wins.some((W) => f.dataset.frame.endsWith("-" + W))));
  o.innerHTML = `<div class="scroller" style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;transform-origin:0 0;border:0">${frames.map((f) => `<div><div style="font:11px monospace;color:#888">${f.dataset.frame}</div>${f.querySelector(".scroller").innerHTML}</div>`).join("")}</div>`;
  const inner = o.firstChild; const s = scale || Math.min(1, (innerWidth - 30) / inner.scrollWidth); inner.style.transform = `scale(${s})`;
  return frames.length + " frames at " + s.toFixed(2);
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-g2]"); if (b) { G2.w = b.dataset.g2; drawG2(); checkG2(); return; }
  const a = e.target.closest("[data-g2all]"); if (a) { G2.all = a.dataset.g2all === "1"; for (const x of document.querySelectorAll("[data-g2all]")) x.setAttribute("aria-pressed", String(x === a)); drawG2(); checkG2(); }
});

/* ===================== group-2 questions (H68 onward), each drawn ===================== */
const G2Q = [
  { id: "H68", t: "On Board, what an agent holds sits in its row",
    why: "Mike's Board lists agents at work and, separately, the tasks and events they hold. Drawn as people (H41 b), each agent's row can say what it's working on, so the second list goes. An agent that holds two things says both in its row.",
    opts: [["a", "Fold it into the agent's row", "\"Scout: Working on Plan next week\". One list of who's at work and on what.", "fold"],
           ["b", "Keep a Held list, as built", "At work and Held as two lists. The same agents appear twice.", "split"]] },
  { id: "H69", t: "Team now is people; agents stay on Board",
    why: "Agents are drawn like people (H41 b), so they could sit in Team now next to everyone else. They'd show what they're working on instead of a load line. Board already shows them, and what they need from you.",
    opts: [["a", "People only", "Team now is your colleagues. Agents are on Board, offered only where agents are on.", "people"],
           ["b", "Agents too", "Everyone working in the workspace in one list. Agents appear on Board as well.", "agents"]] },
  { id: "H70", t: "On my plate keeps chat, even next to Catch up",
    why: "On my plate gathers everything waiting on you, chat included. Catch up is chat only. With both on one page, a mention shows twice.",
    opts: [["a", "Keep it: each widget is whole on its own", "What a widget shows never depends on its neighbours, so it reads the same on every page.", "keep"],
           ["b", "Leave chat to Catch up when both are on the page", "No repeats. On my plate says where its chat went, and changes when you move Catch up away.", "leave"]] },
];
const G2QDONE = { H68: "a", H69: "a", H70: "a" };
const G2AHEAD = [
  "Board's sizes are 2×2 and 4×2, Mike's M and L. Rejected: a 2×1, too small for two groups.",
  "Waiting on's one step keeps the approved word, Got it. Nudge shows on hover and opens the thread.",
  "On wide tiles, On my plate and People to reach lift their first item with its one action (Reply, Write). Waiting on and Catch up have no next thing, so their count sits on the left, as Inbox's does.",
  "Team now has no left column; very wide tiles go to two columns.",
  "Agent output pin takes the agent's name as its title, drawn as a person. Running keeps the last result, dimmed. A failed run says why, in words.",
  "An agent's proposal is a dashed row in the widget that shows that item, with Proposed by and accept or dismiss on the row (H41 b). Drawn on Focus; Today and the others follow.",
  "On the web, Waiting on and On my plate leave mail out and say so in one quiet line at the bottom (mail is on your Mac, K10).",
  "Catch up's second line starts with the time (rule 6). Its words are Chat's own.",
];
function g2Fig(w, s, W, o, cap) {
  const H = (WINS.find((x) => x[0] === W) || [W, 900])[1];
  const { b } = renderAt(G2W.find((x) => x.id === w), s, W, H, o);
  return `<figure style="display:grid;gap:6px;margin:0">${b.html}<figcaption class="cap2">${esc(cap || `${s.replace("x", "×")} in a ${W}×${H} window`)}</figcaption></figure>`;
}
function g2QVis(q, key) {
  const row = (x) => `<div class="vis" style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start">${x}</div>`;
  if (q.id === "H68") return row(g2Fig("board", "4x2", 1920, key === "split" ? { split: true } : {}));
  if (q.id === "H69") return row(g2Fig("team", "2x2", 1920, key === "agents" ? { agents: true } : {}));
  if (q.id === "H70") return row(g2Fig("plate", "2x2", 1440, key === "leave" ? { noChat: true } : {}) + g2Fig("catch", "2x2", 1440));
  return "";
}
function drawG2Q() {
  const host = $("#g2q"); if (!host) return;
  host.innerHTML = G2Q.map((q) => {
    const pick = G2QDONE[q.id] || (NOTES["call-" + q.id] && NOTES["call-" + q.id].pick);
    const rec = q.opts[0][0];
    return `<div class="dq" id="q-${q.id}"><span class="num">${q.id}</span><h3>${esc(q.t)}</h3>${G2QDONE[q.id] ? `<span class="k">Answered ${G2QDONE[q.id]}, 2026-12-14</span>` : ""}<p class="why">${esc(q.why)}</p><div class="opts">${q.opts.map((o) => `<div class="opt${o[0] === rec ? " rec" : ""}"><div class="ol"><b>${o[0]}. ${esc(o[1])}</b>${o[0] === rec ? '<span class="tag">Recommended</span>' : ""}</div><p>${esc(o[2])}</p>${g2QVis(q, o[3])}</div>`).join("")}</div><div class="pick">${q.opts.map((o) => `<button type="button" data-pick="call-${q.id}:${o[0]}" aria-pressed="${pick === o[0]}">${o[0]}</button>`).join("")}</div>${noteHTML("call-" + q.id, "Anything to add?")}</div>`;
  }).join("");
  const a = $("#g2ahead");
  if (a) a.innerHTML = `<h3>Going ahead (my choices)</h3><p class="subtle">Recorded in the plan (§15) with why and what I rejected. Leave a note if one is wrong.</p><ul>${G2AHEAD.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${noteHTML("call-ahead2", "Anything here you'd change?")}`;
}
