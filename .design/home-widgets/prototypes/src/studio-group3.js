/* ==========================================================================
   Group 3: projects, clients, meetings (H58 a). Inlined into widget-studio.html
   between the G3JS markers by src/inline-group1.py, after groups 1 and 2,
   whose helpers it uses (tile, room, fitRows, foot, btn, keep, snap, lcol, zq,
   ill1, renderAt, frameHTML, homeBehind, check, keepCheck, noteHTML, tRow,
   dayRow, pRow, listBody, avP, glab). Names here are all g3-prefixed or new.
   ========================================================================== */

Object.assign(I, {
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
  building: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3"/>',
  quote: '<path d="M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6"/>',
  ev: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  sparkle: '<path d="M4 20 20 4"/>',
});

/* line drawings for group 3's empty states (H52 a: hairline, one lighter detail) */
Object.assign(ILL1, {
  hubPick: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="12" y="10" width="60" height="50" rx="4"/><path d="M12 22h60M24 32h16M24 40h24M24 48h12M54 32h10M54 40h10"/></g><circle cx="74" cy="56" r="11" fill="var(--tile)" stroke="var(--il2)" stroke-width="1.25"/><path d="M74 51v10M69 56h10" stroke="var(--il2)" stroke-width="1.5" stroke-linecap="round"/>',
  clientsNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22h66M12 36h66M12 50h66"/><circle cx="18" cy="22" r="3"/><circle cx="18" cy="36" r="3"/><circle cx="18" cy="50" r="3"/></g><path d="M28 22h20" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round" stroke-dasharray="3 3"/>',
  decNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M18 14h48a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H34l-12 10V50h-4a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4Z"/><path d="M28 30h12v8c0 3-2 5-5 6"/></g><path d="M46 30h12v8c0 3-2 5-5 6" fill="none" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>',
  meetNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="14" y="14" width="56" height="46" rx="4"/><path d="M14 26h56M28 8v10M56 8v10"/></g><path d="M30 42h24" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round"/>',
  feedNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M28 18h44M28 32h36M28 46h40"/><circle cx="18" cy="18" r="2.5"/><circle cx="18" cy="32" r="2.5"/><circle cx="18" cy="46" r="2.5"/></g><path d="M28 60h18" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round" stroke-dasharray="3 3"/>',
  linkNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="10" y="22" width="26" height="28" rx="3"/><rect x="60" y="22" width="26" height="28" rx="3"/></g><path d="M38 36h20" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round" stroke-dasharray="3 3"/>',
  notesNone: '<g fill="none" stroke="var(--il)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M24 8h34l14 14v42a2 2 0 0 1-2 2H24a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z"/><path d="M58 8v14h14M32 34h28M32 42h20"/></g><path d="M32 50h12" stroke="var(--il2)" stroke-width="1.25" stroke-linecap="round"/>',
});

/* ===================== shared data: one client, Northwind ===================== */
Object.assign(HUE3, { Northwind: 230, "Zielińska Studio": 40, Acme: 160, "Kowalski & Co": 280, Lumen: 95, Brightline: 200, "Hart & Risley": 320, "Orchard Books": 125, "Kasia Mazur": 15, "Piotr Zieliński": 180 });
const G3MEET = { title: "Northwind check-in", s: "11:30", e: "12:00", where: "Google Meet", people: ["Jonas Schmidt", "Ana Nowak"] };
const G3TASKS = [
  ["Send Northwind the revised scope", "Northwind", "14:00", ""],
  ["Chase the November invoice", "Northwind", "2 days late", ""],
  ["Book the phase 2 workshop", "Northwind", "Fri", ""],
  ["Update the brand deck for Jonas", "Northwind", "22 Dec", ""],
];
/* [kind, text, when, who] — newest first */
const G3LATEST = [
  ["chat", "Jonas: Signed and sent. Thursday works.", "10:31", "Jonas Schmidt"],
  ["note", "Phase 2 risks", "Yesterday", ""],
  ["mail", "Re: Scope for phase 2", "Thu", "Jonas Schmidt"],
  ["file", "northwind-scope-v3.pdf", "Mon", ""],
  ["mail", "Invoice 2026-109 paid", "7 Dec", "Tomasz Lewandowski"],
];
const g3ic = { mail: "mail", chat: "chat", note: "note", file: "file", task: "check", event: "ev", contact: "user", client: "building", project: "folder" };

/* a quiet one-line row: an icon, the text, the time (Notes' and Mail's rows) */
function icRow(ic, text, when, h, o = {}) {
  return `<div class="mr${o.dim ? " g3dim" : ""}" style="height:${h}px;align-items:center"><span class="ni">${svg(ic)}</span><span class="tt1">${text}</span>${when ? `<span class="tw">${keep(esc(when))}</span>` : ""}</div>`;
}
const latestRow = (x, h) => icRow(g3ic[x[0]], esc(x[1]), x[2], h);
const hubHead = () => `<span class="ttr g3avs">${["Jonas Schmidt", "Tomasz Lewandowski", "Ana Nowak"].map((n) => avP(n)).join("")}</span>`;
/* the next meeting as one line: time first, then the title, Join when it's near */
const meetLine = (h, join) => `<div class="mr" style="height:${h}px;align-items:center"><span class="ni">${svg("ev")}</span><span class="tw0" style="font-size:13px;color:var(--muted)">${keep("Today " + G3MEET.s)}</span><span class="tt1">${esc(G3MEET.title)}</span>${join ? btn("Join", "video", true) : ""}</div>`;
/* a block: a small label, then rows that fit; returns html */
function g3block(label, items, per, H, o = {}) {
  const h = o.h || ROW1.one;
  const room = H - 28;
  let n = Math.max(0, Math.floor(room / h));
  if (n < items.length && n >= 1) { n = Math.max(1, Math.floor((room - 24) / h)); }
  const shown = items.slice(0, n), more = items.length - shown.length;
  return `<div class="col g3blk" style="min-width:0;${o.w ? `width:${o.w}px;flex:none` : o.fixed ? `height:${H}px;flex:none` : "flex:1"}">${glab(label + (o.count != null ? "" : ""))}${shown.map((x, i) => per(x, h, i)).join("")}${more > 0 ? `<div class="g3more">${keep(more + " more")}</div>` : ""}</div>`;
}

/* blocks stacked in one column share its height: rows go one at a time to the block showing fewest,
   each block costs its label (28), its rows, and a "N more" line (24) when it can't show all */
function g3stack(blocks, H, gap = 6) {
  const h = ROW1.one, n = blocks.map(() => 0);
  const cost = () => blocks.reduce((t, b, i) => t + 28 + n[i] * h + (n[i] < b.items.length ? 24 : 0), 0) + gap * (blocks.length - 1);
  for (;;) {
    const order = blocks.map((b, i) => i).filter((i) => n[i] < blocks[i].items.length).sort((x, y) => n[x] - n[y]);
    let grew = false;
    for (const i of order) { n[i]++; if (cost() <= H) { grew = true; break; } n[i]--; }
    if (!grew) break;
  }
  return `<div class="col" style="flex:1;min-height:0;gap:${gap}px">${blocks.map((b, i) => { const more = b.items.length - n[i]; return `<div class="col g3blk" style="flex:none">${glab(b.label)}${b.items.slice(0, n[i]).map((x) => b.per(x, h)).join("")}${more > 0 ? `<div class="g3more">${keep(more + " more")}</div>` : ""}</div>`; }).join("")}</div>`;
}

/* ===================== W19 Hub (and Pinned item, its smallest form) ===================== */
function hubW(tw, th, o = {}) {
  const r = room(tw, th);
  const name = o.name || "Northwind";
  if (o.st === "pick") return { html: tile("Hub", tw, th, `<div class="zero ${tw < 200 || th >= 150 ? "c" : "r"}">${ill1("hubPick", tw < 200 ? 44 : th >= 260 ? 88 : 48)}<div><div class="zt">${tw < 200 ? "Pick what it's about" : "Pick a client, project or person"}</div></div>${tw >= 200 ? btn("Pick") : ""}</div>`), layout: "Nothing picked yet" };
  const web = !!o.web;
  const latest = web ? G3LATEST.filter((x) => x[0] !== "mail") : o.quiet ? G3LATEST.slice(3, 4) : G3LATEST;
  const tasks = o.quiet ? G3TASKS.slice(2, 3) : G3TASKS;
  const late = tasks.filter((t) => /late/.test(t[2])).length;
  const webFoot = web ? foot(`<span class="m g3web">${svg("mail")}Northwind's mail shows in Moduo for Mac</span>`) : "";
  /* 1×1 and 2×1: Pinned item, the Hub's smallest form (H16) */
  if (o.size === "1x1" || o.size === "2x1") {
    const r = room(tw, th, { noTitle: true });
    if (o.shipped) return { html: tile(name, tw, th, `<div class="col" style="flex:1;align-items:center;justify-content:center;gap:8px">${o.ring ? `<span class="tk big"></span>` : avP(name, 32)}<span class="t2" style="text-align:center">${esc(name)}</span></div>`, { noTitle: true }), layout: "As shipped: the name and its picture" };
    if (o.pinTask) {
      const [title, proj, due] = G3TASKS[0];
      const one = o.size === "1x1";
      const body = `<div class="col" style="flex:1"><span class="tk big"></span><div class="${one ? "t1" : "t2"}">${esc(title)}</div><div class="tm" style="margin-top:auto"><span>${keep(esc(due))}</span>${pdot(proj)}${r.W >= 200 ? `<span>${esc(proj)}</span>` : ""}</div></div>`;
      return { html: tile(title, tw, th, body, { noTitle: true }), layout: "A pinned task: its ring, title and when" };
    }
    if (o.size === "1x1") {
      const big = r.W >= 240;
      const body = `<div class="col" style="flex:1"><div class="g3cl">${avP(name, big ? 28 : 0)}<span class="n">${esc(name)}</span></div><span class="cap0" style="margin-top:${big ? 14 : 10}px">${keep(o.quiet ? "No meeting booked" : "Next meeting")}</span><div class="t1 cl2" style="margin-top:2px">${o.quiet ? esc(`${tasks.length} open task`) : esc(G3MEET.title)}</div><div class="tm" style="margin-top:auto">${o.quiet ? `<span>${keep("Last touch Mon")}</span>` : `<span>${keep("Today " + G3MEET.s)}</span>`}</div></div>`;
      return { html: tile(name, tw, th, body, { noTitle: true }), layout: "The client and its next meeting" };
    }
    /* 2×1: the client with its people, the next meeting, then open tasks */
    const rows = [];
    if (!o.quiet) rows.push((h) => meetLine(h, false));
    for (const t of tasks) rows.push((h, v) => tRow(t, 1, h, { noProj: true }));
    const head = `<div class="g3cl" style="height:24px;flex:none">${avP(name)}<span class="n">${esc(name)}</span><span class="sub">${keep(`${tasks.length} open${late ? `, ${late} late` : ""}`)}</span>${r.W >= 300 ? hubHead().replace("ttr ", "") : ""}</div>`;
    const avail = r.H - 24 - 4;
    let n = Math.max(0, Math.floor(avail / ROW1.one));
    const more = rows.length - n;
    if (more > 0) n = Math.max(0, Math.floor((avail - 32) / ROW1.one));
    const body = `<div class="col" style="flex:1">${head}<div style="height:4px"></div>${rows.slice(0, n).map((f) => f(ROW1.one)).join("")}${rows.length > n ? foot(`<span class="m">${keep(rows.length - n + " more")}</span>`) : ""}</div>`;
    return { html: tile(name, tw, th, body, { noTitle: true }), layout: `The client, then ${Math.min(n, rows.length)} of its next things` };
  }
  /* wide: the next meeting large on the left with Join (H56 a), then open tasks and latest as columns */
  if (r.W >= LCMIN) {
    const cw = lcol(r.W), RW = r.W - cw - 40;
    const left = o.quiet
      ? `<div class="lc1" style="width:${cw}px"><span class="nx">No meeting booked</span><div class="nt">${esc("Last touch on Monday")}</div><div class="nm"><span>${esc("northwind-scope-v3.pdf")}</span></div><div style="margin-top:16px;display:flex;gap:8px">${btn("Book a meeting", "ev", true)}</div></div>`
      : `<div class="lc1" style="width:${cw}px"><span class="nx">${keep("Next meeting, in 50 min")}</span><div class="nt">${esc(G3MEET.title)}</div><div class="nm"><span>${keep(G3MEET.s + " to " + G3MEET.e)}</span><span class="sub">${esc(G3MEET.where)}</span></div><div class="nm g3avs" style="margin-top:10px">${G3MEET.people.map((p) => avP(p)).join("")}<span>${esc("Jonas Schmidt and Ana Nowak")}</span></div><div style="margin-top:16px;display:flex;gap:8px">${btn("Join", "video", true)}</div></div>`;
    const colW = Math.floor((RW - 32) / 2);
    const H = r.H - (web ? 32 : 0);
    const t = g3block(`Open tasks${late ? `, ${late} late` : ""}`, tasks, (x, h) => tRow(x, 1, h, { noProj: true }), H, { w: colW });
    const l = g3block("Latest", latest, latestRow, H, { w: colW });
    return { html: tile(name, tw, th, left + `<div class="col" style="width:${RW}px;flex:none"><div style="display:flex;gap:32px;flex:1;min-height:0">${t}${l}</div>${webFoot}</div>`, { right: hubHead(), bodyStyle: "gap:40px" }), layout: "The next meeting large on the left with Join; open tasks and latest as two columns" };
  }
  /* 2×2 and narrow 4×2, 4×4: the next meeting as a line, then the blocks */
  const H = r.H - ROW1.one - 8 - (web ? 32 : 0);
  const two = r.W >= 420;
  let blocks;
  if (two) {
    const colW = Math.floor((r.W - 24) / 2);
    blocks = `<div style="display:flex;gap:24px;flex:1;min-height:0">${g3block(`Open tasks${late ? `, ${late} late` : ""}`, tasks, (x, h) => tRow(x, 1, h, { noProj: true }), H, { w: colW })}${g3block("Latest", latest, latestRow, H, { w: colW })}</div>`;
  } else {
    blocks = g3stack([{ label: `Open tasks${late ? `, ${late} late` : ""}`, items: tasks, per: (x, h) => tRow(x, 1, h, { noProj: true }) }, { label: "Latest", items: latest, per: latestRow }], H);
  }
  const top = `<div style="margin-bottom:8px">${o.quiet ? `<div class="mr g3dim" style="height:${ROW1.one}px;align-items:center"><span class="ni">${svg("ev")}</span><span class="tt1">No meeting booked</span>${btn("Book", "", true)}</div>` : meetLine(ROW1.one, false)}</div>`;
  return { html: tile(name, tw, th, `<div class="col" style="flex:1;min-height:0">${top}${blocks}${webFoot}</div>`, { right: r.W >= 300 ? hubHead() : "" }), layout: `The next meeting as a line; open tasks and latest ${two ? "side by side" : "stacked"}` };
}

/* ===================== W20 Portfolio ===================== */
/* [name, state, state shape, last touch, next meeting, open, late, unread] */
const PORT = [
  ["Northwind", "Waiting on you", "half", "Today 10:31", "Today 11:30", 4, 1, 2],
  ["Zielińska Studio", "Waiting on you", "half", "2 days ago", "Fri 09:30", 3, 2, 1],
  ["Acme", "On track", "full", "Yesterday", "Mon 14:00", 6, 0, 0],
  ["Kowalski & Co", "New", "ring", "3 days ago", "Tue 11:00", 0, 0, 0],
  ["Lumen", "On track", "full", "Mon", "None booked", 2, 0, 0],
  ["Brightline", "Quiet for 3 weeks", "dash", "24 Nov", "None booked", 1, 0, 0],
  ["Hart & Risley", "On track", "full", "Fri", "Thu 16:00", 5, 0, 0],
  ["Orchard Books", "Quiet for 5 weeks", "dash", "9 Nov", "None booked", 0, 0, 0],
];
const PORTP = [
  ["Website relaunch", "Waiting on you", "half", "Today 09:58", "Fri 10:00", 9, 1, 3],
  ["Workshops", "On track", "full", "Yesterday", "Today 15:30", 5, 0, 1],
  ["Q1 hiring", "On track", "full", "Mon", "Wed 13:00", 3, 0, 0],
  ["Brand refresh", "Quiet for 2 weeks", "dash", "1 Dec", "None booked", 4, 0, 0],
  ["January newsletter", "New", "ring", "Today 08:12", "None booked", 2, 0, 0],
];
/* state as a shape and a word, never colour alone */
const stShape = (k) => `<svg class="g3st" viewBox="0 0 12 12" aria-hidden="true">${k === "full" ? '<circle cx="6" cy="6" r="4.5" fill="currentColor"/>' : k === "half" ? '<circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" stroke-width="1.25"/><path d="M6 1.5a4.5 4.5 0 0 1 0 9Z" fill="currentColor"/>' : k === "ring" ? '<circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" stroke-width="1.25"/>' : '<circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" stroke-width="1.25" stroke-dasharray="2 2"/>'}</svg>`;
const openTxt = (open, late) => (open ? `${open} open${late ? `, ${late} late` : ""}` : "No open tasks");
const unreadTxt = (u) => (u ? `${u} unread` : "");
/* which columns fit: the name and state always; then next meeting, tasks, last touch, unread */
function portCols(W) {
  const cols = [["next", "Next meeting", 130], ["open", "Tasks", 130], ["touch", "Last touch", 110], ["unread", "Unread", 80]];
  let left = W - 220 - 150, out = [];
  for (const c of cols) { if (left >= c[2] + 24) { out.push(c); left -= c[2] + 24; } }
  return out;
}
const CSTATUS = { Northwind: "Client", "Zielińska Studio": "Client", Acme: "Client", "Kowalski & Co": "Lead", Lumen: "Client", Brightline: "Client", "Hart & Risley": "Client", "Orchard Books": "Past client" };
function portRow(x, v, h, cols, o = {}) {
  let [name, st, shape, touch, next, open, late, unread] = x;
  if (o.status) { st = CSTATUS[name] || "Client"; shape = st === "Lead" ? "ring" : st === "Past client" ? "dash" : "full"; }
  const hov = o.hover ? " hov" : "";
  const av = o.proj ? `<span class="ni">${svg("folder")}</span>` : avP(name);
  if (v === 2) return pRow(av, `${esc(name)}`, `<span class="g3sw">${stShape(shape)}${keep(esc(st))}</span>${o.narrow ? "" : `<span class="sub">${esc(next === "None booked" ? openTxt(open, late) : "Next " + next)}</span>`}`, unread ? `<span class="tw" style="line-height:20px">${keep(unreadTxt(unread))}</span>` : "", 2, h, { hover: o.hover });
  const cell = (c) => {
    const val = c[0] === "next" ? next : c[0] === "open" ? openTxt(open, late) : c[0] === "touch" ? touch : unreadTxt(unread);
    const dim = (c[0] === "next" && next === "None booked") || (c[0] === "open" && !open);
    return `<span class="g3c${dim ? " dim" : ""}" style="width:${c[2]}px">${keep(esc(val))}</span>`;
  };
  return `<div class="mr pr${hov}" style="height:${h}px;align-items:center">${av}<span class="tt1" style="flex:1 1 0">${esc(name)}</span><span class="g3sw" style="width:150px;flex:none">${stShape(shape)}${keep(esc(st))}</span>${cols.map(cell).join("")}</div>`;
}
function portfolioW(tw, th, o = {}) {
  const rows = o.proj ? PORTP : o.status ? [...PORT].sort((a, b) => a[0].localeCompare(b[0])) : o.rows || PORT;
  const name = o.proj ? "Projects" : "Clients";
  const r = room(tw, th);
  if (!rows.length) return { html: tile(name, tw, th, zq("clientsNone", "No clients yet", tw, th, tw >= 200 && th >= 260 ? `<div style="margin-top:12px">${btn("Add a client", "plus", true)}</div>` : ""), { bodyStyle: "flex-direction:column" }), layout: "No clients yet" };
  const web = o.web;
  const webFoot = web ? foot(`<span class="m g3web">${svg("mail")}Last touch counts mail in Moduo for Mac</span>`) : "";
  if (r.W >= 560) {
    const cols = portCols(r.W);
    const headRow = `<div class="g3th" style="height:28px">${o.proj ? "" : `<span style="width:22px;flex:none"></span>`}<span style="flex:1 1 0">${keep(o.proj ? "Project" : "Client")}</span><span style="width:150px;flex:none">${keep("State")}</span>${cols.map((c) => `<span class="g3c" style="width:${c[2]}px">${keep(c[1])}</span>`).join("")}</div>`;
    const lb = listBody(rows, { ...r, H: r.H - 28 }, (x, v, h, i) => portRow(x, 1, ROW1.one, cols, { hover: o.hoverRow === i, proj: o.proj, status: o.status }), name, { hs: [[1, ROW1.one]], reserve: web ? 32 : 0 });
    return { html: tile(name, tw, th, `<div class="col" style="flex:1">${headRow}${lb.html}${webFoot}</div>`), layout: `A table: ${2 + cols.length} columns, ${lb.f.shown} rows${lb.f.more ? `, ${lb.f.more} more` : ""}` };
  }
  const lb = listBody(rows, r, (x, v, h, i) => portRow(x, v, h, [], { hover: o.hoverRow === i, proj: o.proj, narrow: r.W < 300 }), name, { hs: [[2, ROW1.two]], reserve: web ? 32 : 0 });
  return { html: tile(name, tw, th, `<div class="col" style="flex:1">${lb.html}${webFoot}</div>`), layout: `Two lines per ${o.proj ? "project" : "client"}: its state, then its next meeting${lb.f.more ? `, ${lb.f.more} more` : ""}` };
}

/* ===================== W16 Decisions ===================== */
/* [decision, who, where, when] — newest first, in the message's own words */
const DECS = [
  ["Phase 2 starts on 12 January, not the 5th", "Jonas Schmidt", "#northwind", "Today 10:31"],
  ["Workshops are billed in two parts, half up front", "Ana Nowak", "#workshops", "Yesterday"],
  ["Logo direction 3, with the tighter wordmark", "Marta Kowalczyk", "#design", "Fri"],
  ["Q1 hiring: one designer, no developer yet", "Kasia Mazur", "Direct message", "Thu"],
  ["The newsletter moves to Thursdays", "Ana Nowak", "#moduo", "8 Dec"],
  ["Northwind gets the scope as a PDF, not a doc", "Jonas Schmidt", "#northwind", "2 Dec"],
];
function decRow(x, v, h, o = {}) {
  const [d, who, where, when] = x;
  const right = o.hover ? `<span class="acts"><span>${svg("ext")}</span></span>` : v === 1 ? `<span class="tw">${keep(esc(when))}</span>` : "";
  /* narrow: the decision gets both lines, whole, and the time sits on the right (who is the avatar) */
  if (v === 2 && o.narrow) return `<div class="mr pr${o.hover ? " hov" : ""}" style="height:${h}px;padding-top:${(h - 40) / 2}px">${avP(who)}<span class="g3c2">${esc(d)}</span>${o.hover ? right : `<span class="tw" style="line-height:20px">${keep(esc(when.replace("Today ", "")))}</span>`}</div>`;
  return pRow(avP(who), esc(d), `<span class="tw0">${keep(esc(when))}</span><span>${esc(who)}</span><span class="sub" style="overflow:hidden;text-overflow:ellipsis">${esc(where)}</span>`, right, v, h, { hover: o.hover, mid: v === 1 && o.wide ? esc(where) : "" });
}
function decisionsW(tw, th, o = {}) {
  const items = o.rows || DECS;
  const name = o.scoped ? "Northwind decisions" : "Decisions";
  const r = room(tw, th);
  if (!items.length) return { html: tile(name, tw, th, zq("decNone", "No decisions marked yet", tw, th), { bodyStyle: "flex-direction:column" }), layout: "None yet" };
  /* wide: the newest decision large on the left, to read (H56 a: a next thing, here one to read) */
  if (r.W >= LCMIN) {
    const cw = lcol(r.W), LW = r.W - cw - 40;
    const [d, who, where, when] = items[0];
    const left = `<div class="lc1" style="width:${cw}px"><span class="nx">${svg("quote")}${keep("Latest, " + when)}</span><div class="nt">${esc(d)}</div><div class="nm">${avP(who)}<span>${esc(who)}</span><span class="sub">${esc(where)}</span></div><div style="margin-top:16px;display:flex;gap:8px">${btn("Open in Chat", "", true)}</div></div>`;
    const wide = LW >= 560;
    const lb = listBody(items.slice(1), { ...r, W: LW }, (x, v, h, i) => decRow(x, wide ? 1 : v, wide ? ROW1.one : h, { hover: o.hoverRow === i + 1, wide }), name, { hs: wide ? [[1, ROW1.one]] : undefined });
    return { html: tile(name, tw, th, left + `<div style="width:${LW}px;flex:none;display:flex">${lb.html}</div>`, { bodyStyle: "gap:40px" }), layout: `The newest decision large on the left; ${lb.f.shown} more on the right` };
  }
  const lb = listBody(items, r, (x, v, h, i) => decRow(x, v, h, { hover: o.hoverRow === i, wide: r.W >= 560, narrow: r.W < 380 }), name);
  return { html: tile(name, tw, th, lb.html), layout: `${lb.f.v === 2 ? "Two lines" : "One line"} per decision, newest first${lb.f.more ? `, ${lb.f.more} more` : ""}` };
}

/* ===================== W17 Meeting: before, during, after ===================== */
/* prep, before: [kind, text, meta] — the last mail and chat with them, open tasks with them, linked notes */
const MPREP = [
  ["chat", "Signed and sent. Thursday works.", "Jonas, 10:31"],
  ["mail", "Re: Scope for phase 2", "Jonas, Thu"],
  ["task", "Send Northwind the revised scope", "Yours, 14:00"],
  ["task", "Homepage illustrations", "Ana's, Wed"],
  ["note", "Phase 2 risks", "Linked, yesterday"],
];
const MAFTER = [["note", "Northwind check-in, 14 Dec", "3 action points"], ["task", "Send the updated timeline to Jonas", "From the note"], ["task", "Ask Ana for the illustration dates", "From the note"]];
/* narrow tiles keep only the time of the meta: "Jonas, 10:31" becomes "10:31" */
const prepRow = (x, h, narrow) => `<div class="mr" style="height:${h}px;align-items:center"><span class="ni">${svg(g3ic[x[0]])}</span><span class="tt1">${esc(x[1])}</span><span class="tw">${keep(esc(narrow ? x[2].replace(/^[^,]*, /, "") : x[2]))}</span></div>`;
function meetingW(tw, th, o = {}) {
  const st = o.st || "before";
  const r = room(tw, th);
  const web = o.web;
  if (st === "none") {
    /* H72 a: the next meeting, quietly; prep arrives 30 minutes before */
    const body = `<div class="col" style="flex:1;justify-content:center;${o.size === "2x1" ? "" : "align-items:center;text-align:center"}"><span class="cap0">${keep("Next meeting, tomorrow 10:00")}</span><div class="t2" style="margin-top:4px">${esc("Acme kickoff")}</div><div class="tm" style="margin-top:2px"><span>${esc("Prep shows here 30 minutes before")}</span></div></div>`;
    return { html: tile("Meeting", tw, th, body, { noTitle: o.size === "2x1" }), layout: "Nothing near: the next meeting, quietly (H72)" };
  }
  if (st === "soon") return { html: tile("Meeting", tw, th, zq("meetNone", "No meeting in the next 30 minutes", tw, th), { bodyStyle: "flex-direction:column", noTitle: o.size === "2x1" }), layout: "Nothing near: an empty state (H72 b)" };
  if (st === "empty") return { html: tile("Meeting", tw, th, zq("meetNone", "No meetings coming up", tw, th), { bodyStyle: "flex-direction:column" }), layout: "No meetings at all" };
  const head = st === "before" ? "In 25 min" : st === "during" ? "Now, 18 min left" : "Ended 20 min ago";
  const acts = st === "before" ? [btn("Open the note", "note", true)] : st === "during" ? [btn("Join", "video"), btn("Note", "note", true), btn("Add task", "plus", true)] : [btn("Write the recap", "pen"), btn("Turn notes into tasks", "check", true)];
  const people = `<span class="g3avs" style="display:inline-flex">${G3MEET.people.map((p) => avP(p)).join("")}</span><span>${esc("Jonas Schmidt and Ana Nowak")}</span>`;
  const items = st === "after" ? MAFTER : (web ? MPREP.filter((x) => x[0] !== "mail") : MPREP);
  const label = st === "after" ? "From the meeting" : st === "during" ? "For this meeting" : "Before you join";
  const webFoot = web && st !== "after" ? foot(`<span class="m g3web">${svg("mail")}Mail with them shows in Moduo for Mac</span>`) : "";
  /* 2×1: the meeting and its one step */
  if (o.size === "2x1") {
    const r = room(tw, th, { noTitle: true });
    const short = r.H < 120;
    const body = `<div class="col" style="flex:1"><span class="cap0${st === "during" ? " lv" : ""}">${keep(head)}</span><div class="t2" style="margin-top:2px;-webkit-line-clamp:1">${esc(G3MEET.title)}</div>${short ? "" : `<div class="nm" style="margin-top:4px">${people}</div>`}${r.H >= 150 && st !== "after" ? `<div style="margin-top:8px">${prepRow(items[0], ROW1.one, r.W < 380)}</div>` : ""}<div style="margin-top:auto;display:flex;gap:8px">${acts.slice(0, r.W >= 360 ? 2 : 1).join("")}</div></div>`;
    return { html: tile("Meeting", tw, th, body, { noTitle: true }), layout: `${st[0].toUpperCase() + st.slice(1)}: the meeting and its step` };
  }
  /* wide: the meeting large on the left with its step (H56 a), prep on the right */
  if (r.W >= LCMIN) {
    const cw = lcol(r.W), LW = r.W - cw - 40;
    const left = `<div class="lc1" style="width:${cw}px"><span class="nx${st === "during" ? " lv" : ""}">${keep(head)}</span><div class="nt">${esc(G3MEET.title)}</div><div class="nm"><span>${keep(G3MEET.s + " to " + G3MEET.e)}</span><span class="sub">${esc(G3MEET.where)}</span></div><div class="nm" style="margin-top:10px">${people}</div><div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap">${acts.join("")}</div></div>`;
    const right = `<div class="col" style="width:${LW}px;flex:none">${g3block(label, items, prepRow, r.H - (webFoot ? 32 : 0))}${webFoot}</div>`;
    return { html: tile("Meeting", tw, th, left + right, { bodyStyle: "gap:40px" }), layout: `${st[0].toUpperCase() + st.slice(1)}: the meeting large on the left; ${label.toLowerCase()} on the right` };
  }
  /* 2×2 and narrow 4×2: the meeting at the top, its prep, the steps pinned to the bottom */
  const headH = 26 + 21 * (r.W < 300 ? 2 : 1) + 24;
  const footH = 44 + (webFoot ? 32 : 0);
  const blk = g3block(label, items, (x, h) => prepRow(x, h, r.W < 380), r.H - headH - footH - 8);
  const body = `<div class="col" style="flex:1;min-height:0"><span class="cap0${st === "during" ? " lv" : ""}">${keep(head)}</span><div class="t2" style="margin-top:2px">${esc(G3MEET.title)}</div><div class="nm" style="margin-top:4px"><span>${keep(G3MEET.s + " to " + G3MEET.e)}</span>${r.W >= 360 ? people : ""}</div><div style="height:8px"></div>${blk}${webFoot}<div class="g1f foot" style="margin-top:auto">${acts.slice(0, r.W >= 380 ? 3 : r.W >= 300 ? 2 : 1).join("")}</div></div>`;
  return { html: tile("Meeting", tw, th, body), layout: `${st[0].toUpperCase() + st.slice(1)}: the meeting, ${label.toLowerCase()}, its steps at the bottom` };
}

/* ===================== W56 Pulse ===================== */
/* touches per day over 26 weeks, made up but steady per client */
function g3touches(seed, quiet, weeks = 26) {
  const out = [];
  let s = seed * 9301 + 49297;
  for (let w = 0; w < weeks; w++) for (let d = 0; d < 7; d++) {
    s = (s * 9301 + 49297) % 233280;
    const r = s / 233280;
    const weekend = d >= 5;
    const fade = quiet && w > weeks - 4 ? 0 : 1;
    const base = weekend ? 0.08 : quiet ? 0.35 : 0.62;
    out.push(fade * (r < base ? (r < base * 0.25 ? 3 : r < base * 0.55 ? 2 : 1) : 0));
  }
  return out;
}
/* one strip: columns are weeks, rows are days; the level shows as fill, the empty days as outlines */
function pulseGrid(vals, weeks, cw, gap, rows = 7, ch = cw) {
  let s = "";
  const rx = Math.min(2, Math.min(cw, ch) / 4);
  for (let w = 0; w < weeks; w++) for (let d = 0; d < rows; d++) {
    const v = vals[w * rows + d] ?? 0;
    const x = w * (cw + gap), y = d * (ch + gap);
    s += v ? `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="${rx}" class="pv${v}"/>` : `<rect x="${x + 0.5}" y="${y + 0.5}" width="${cw - 1}" height="${ch - 1}" rx="${rx}" class="p0"/>`;
  }
  const W = weeks * (cw + gap) - gap, H = rows * (ch + gap) - gap;
  return `<svg class="g3pg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="Touches over ${weeks} weeks">${s}</svg>`;
}
/* the face: one strip per client, one cell per week */
function weekly(vals, weeks = 26) { const out = []; for (let w = 0; w < weeks; w++) { let t = 0; for (let d = 0; d < 7; d++) t += vals[w * 7 + d] || 0; out.push(t === 0 ? 0 : t < 4 ? 1 : t < 8 ? 2 : 3); } return out; }
function pulseW(tw, th, o = {}) {
  const r = room(tw, th);
  if (o.size === "4x2") {
    /* Portfolio's face: one strip per client, one cell per week, the strip as wide as the row allows */
    const items = PORT;
    const nameW = Math.min(180, Math.max(110, Math.round(r.W * 0.2)));
    const gap = 3, timeW = 90;
    const stripW = r.W - nameW - timeW - 32;
    let cw = Math.max(6, Math.floor((stripW + gap) / 26) - gap);
    /* past 18 px a cell the strip shows more weeks instead of fatter cells, up to a year */
    const wk = cw > 18 ? Math.min(52, Math.floor((stripW + gap) / (18 + gap))) : 26;
    if (wk > 26) cw = Math.floor((stripW + gap) / wk) - gap;
    const ch = Math.min(cw, 14);
    const span = wk >= 52 ? "last 12 months" : `last ${wk} weeks`;
    const lb = listBody(items, { ...r, H: r.H - 22 }, (x, v, h, i) => {
      const vals = weekly(g3touches(i + 3, /Quiet/.test(x[1]), wk), wk);
      return `<div class="mr" style="height:${h}px;align-items:center;gap:16px"><span class="tt1" style="flex:none;width:${nameW}px">${esc(x[0])}</span>${pulseGrid(vals, wk, cw, gap, 1, ch)}<span class="tw" style="margin-left:auto">${keep(esc(x[3]))}</span></div>`;
    }, "Pulse", { hs: [[1, Math.max(ROW1.one, ch + 14)]] });
    const sw = wk * (cw + gap) - gap;
    const axis = `<div class="g3ax" style="padding-left:${nameW + 24}px;height:22px"><span style="display:flex;justify-content:space-between;width:${sw}px">${keep(wk >= 52 ? "A year ago" : wk + " weeks ago")}${keep("This week")}</span></div>`;
    return { html: tile("Clients, " + span, tw, th, `<div class="col" style="flex:1">${lb.html}${axis}</div>`), layout: `Portfolio's Pulse face: one strip per client, a ${cw} px cell per week, ${lb.f.shown} clients` };
  }
  const quiet = o.quiet, fresh = o.fresh;
  Object.assign(r, room(tw, th, { noTitle: true }));
  /* the cell size comes from the height (seven days); the weeks fill the width, 26 at least, a year at most */
  const wideLeft = r.W >= LCMIN;
  const gridW = wideLeft ? r.W - lcol(r.W) - 40 : r.W;
  const gridH = r.H - (wideLeft ? 0 : 26 + 22) - 4;
  const gap = 2;
  let cell = Math.max(4, Math.min(20, Math.floor((gridH + gap) / 7) - gap));
  let weeks = Math.max(26, Math.min(52, Math.floor((gridW + gap) / (cell + gap))));
  if (weeks * (cell + gap) - gap > gridW) cell = Math.max(4, Math.floor((gridW + gap) / weeks) - gap);
  let vals = g3touches(1, quiet, weeks);
  if (fresh) vals = vals.map((v, i) => (i < (weeks - 5) * 7 ? 0 : v));
  const label = fresh ? "First touch 5 weeks ago" : quiet ? "Last touch 24 Nov" : "Last touch today";
  const span = weeks >= 52 ? "Last 12 months" : `Last ${weeks} weeks`;
  const grid = pulseGrid(vals, weeks, cell, gap);
  const name = o.name || "Northwind";
  if (wideLeft) {
    const cw = lcol(r.W);
    const left = `<div class="lc1" style="width:${cw}px;justify-content:center"><div class="g3cl">${avP(name)}<span class="n">${esc(name)}</span></div><div class="nm" style="margin-top:8px"><span>${keep(label)}</span></div><div class="cap1" style="margin-top:4px">${keep(span + ", by day")}</div></div>`;
    return { html: tile(name, tw, th, left + `<div class="col" style="flex:1;justify-content:center;align-items:center;min-width:0">${grid}</div>`, { noTitle: true, bodyStyle: "gap:40px" }), layout: `The client on the left; ${weeks} weeks by day at ${cell} px a cell` };
  }
  const head = `<div class="g3cl" style="height:26px;flex:none">${avP(name)}<span class="n">${esc(name)}</span><span class="sub" style="margin-left:auto">${keep(span)}</span></div>`;
  return { html: tile(name, tw, th, `<div class="col" style="flex:1;min-height:0">${head}<div style="flex:1;display:flex;align-items:center;justify-content:center;min-height:0">${grid}</div><div class="tm" style="height:22px;flex:none"><span>${keep(label)}</span></div></div>`, { noTitle: true }), layout: `${weeks} weeks by day at ${cell} px a cell` };
}

/* ===================== W35 Activity ===================== */
/* [unread, who, verb, what, where, ago, day] — Activity's own sentence, its time on the right */
const ACT = [
  [1, "Jonas Schmidt", "commented on", "Send Northwind the revised scope", "Northwind", "5 min", "Today"],
  [1, "Ana Nowak", "completed", "Homepage illustrations", "Website relaunch", "22 min", "Today"],
  [1, "Marta Kowalczyk", "mentioned you in", "#design", "Chat", "1 h", "Today"],
  [0, "Scout", "moved", "Draft the January newsletter to Thursday", "Moduo", "2 h", "Today"],
  [0, "Tomasz Lewandowski", "added you to", "#berlin-workshop", "Chat", "3 h", "Today"],
  [0, "Paulina Zielińska", "shared", "Workshop agenda v2", "Workshops", "Yesterday", "Yesterday"],
  [0, "Kasia Mazur", "assigned you", "Approve the workshop agenda", "Workshops", "Yesterday", "Yesterday"],
  [0, "Jonas Schmidt", "linked", "Phase 2 risks to Northwind", "Northwind", "Yesterday", "Yesterday"],
  [0, "Ana Nowak", "edited", "Q1 hiring plan", "Operations", "Fri", "Earlier"],
  [0, "Ledger", "drafted", "a reminder for invoice 2026-114", "Admin", "Fri", "Earlier"],
  [0, "Marta Kowalczyk", "uploaded", "logo-v3-directions.pdf", "Brand", "Thu", "Earlier"],
  [0, "Łukasz Wiśniewski", "replied to", "Invoice 2026-114", "Mail", "Thu", "Earlier"],
  [0, "Ewa Wójcik", "booked", "Intro call, Brightline", "Calendar", "Wed", "Earlier"],
  [0, "Piotr Zieliński", "completed", "Set up the staging site", "Website relaunch", "Wed", "Earlier"],
];
function actRow(x, v, h, o = {}) {
  const [un, who, verb, what, where, ago] = x;
  const dot = `<span class="g3dot${un ? " on" : ""}"></span>`;
  const sent = `<b>${esc(who)}</b> ${esc(verb)} ${esc(what)}`;
  if (v === 1) return `<div class="mr g3act${un ? " un" : ""}${o.hover ? " hov" : ""}" style="height:${h}px;align-items:center">${dot}<span class="tt1 cw">${sent}</span>${o.wide ? `<span class="tp">${esc(where)}</span>` : ""}<span class="tw">${keep(esc(ago))}</span></div>`;
  return `<div class="mr g3act${un ? " un" : ""}${o.hover ? " hov" : ""}" style="height:${h}px;padding-top:${(h - 40) / 2}px">${dot}<span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span class="tt1 cw" style="line-height:20px">${sent}</span><span class="tm"><span class="tw0">${keep(esc(ago))}</span><span class="sub">${esc(where)}</span></span></span></div>`;
}
function activityW(tw, th, o = {}) {
  const items = o.rows || ACT;
  const name = o.scoped ? "Northwind activity" : "Activity";
  const r = room(tw, th);
  if (!items.length) return { html: tile(name, tw, th, zq("feedNone", "Nothing has happened yet", tw, th), { bodyStyle: "flex-direction:column" }), layout: "Nothing yet" };
  const wide = r.W >= 560;
  /* rows keep their height and stack; a day label starts each day when there's room for all of a day */
  /* count only the day labels the shown rows need; two lines when that still shows three or all */
  const fitN = (h) => { let best = 0; for (let n = 1; n <= items.length; n++) { const days = new Set(items.slice(0, n).map((x) => x[6])).size; if (n * h + days * 28 + (n < items.length ? 32 : 0) <= r.H) best = n; } return best; };
  const n2 = wide ? 0 : fitN(ROW1.two), n1 = fitN(ROW1.one);
  const f = n2 >= Math.min(3, items.length) ? { v: 2, h: ROW1.two, shown: n2 } : { v: 1, h: ROW1.one, shown: n1 };
  let html = "", day = "";
  const shown = items.slice(0, f.shown);
  for (let i = 0; i < shown.length; i++) {
    const x = shown[i];
    if (x[6] !== day) { day = x[6]; html += glab(day); }
    html += actRow(x, f.v, f.h, { hover: o.hoverRow === i, wide });
  }
  const more = items.length - shown.length;
  return { html: tile(name, tw, th, `<div class="col" style="flex:1">${html}${more ? foot(`<span class="m">${r.title ? "" : esc(name) + ", "}${keep(more + " more")}</span>`) : ""}</div>`), layout: `${f.v === 2 ? "Two lines" : "One line"} per item under its day, ${f.shown} shown${more ? `, ${more} more` : ""}` };
}

/* ===================== W36 Recently linked ===================== */
/* [from kind, from, to kind, to, link kind, when] */
const LINKS = [
  ["mail", "Re: Scope for phase 2", "task", "Send Northwind the revised scope", "From mail", "10:12"],
  ["task", "Send Northwind the revised scope", "note", "Phase 2 risks", "Related", "Yesterday"],
  ["contact", "Jonas Schmidt", "client", "Northwind", "Works at", "Yesterday"],
  ["note", "Workshop agenda v2", "event", "Berlin workshop", "Related", "Fri"],
  ["chat", "#design, logo v3", "task", "Logo final files", "From chat", "Thu"],
  ["task", "Approve the workshop agenda", "note", "Workshop agenda v2", "Related", "Wed"],
];
const linkEnd = (k, t, del) => `<span class="g3le${del ? " del" : ""}"><span class="ni">${svg(g3ic[k])}</span><span class="g3lt">${esc(del ? "Deleted task" : t)}</span></span>`;
function linkRow(x, v, h, o = {}) {
  const [fk, f, tk, t, kind, when] = x;
  if (v === 1) return `<div class="mr g3lr" style="height:${h}px;align-items:center">${linkEnd(fk, f)}<span class="g3arr">${svg("arrow")}</span>${linkEnd(tk, t, o.del)}<span class="tp" style="margin-left:auto">${esc(kind)}</span></div>`;
  return `<div class="mr g3lr" style="height:${h}px;padding-top:${(h - 40) / 2}px;flex-direction:column;gap:0;align-items:stretch"><span style="display:flex;gap:8px;line-height:20px;min-width:0">${linkEnd(fk, f)}<span class="tw" style="min-width:0;margin-left:auto">${keep(esc(when))}</span></span><span style="display:flex;gap:6px;line-height:20px;min-width:0;align-items:center"><span class="g3arr">${svg("arrow")}</span>${linkEnd(tk, t, o.del)}<span class="tp" style="margin-left:auto">${esc(kind)}</span></span></div>`;
}
function linkedW(tw, th, o = {}) {
  const items = o.rows || LINKS;
  const r = room(tw, th);
  if (!items.length) return { html: tile("Recently linked", tw, th, zq("linkNone", "Nothing linked yet", tw, th), { bodyStyle: "flex-direction:column" }), layout: "Nothing yet" };
  const lb = listBody(items, r, (x, v, h, i) => linkRow(x, v, h, { del: o.delRow === i }), "Recently linked", { hs: r.W >= 560 ? [[1, ROW1.one]] : [[2, ROW1.two]] });
  return { html: tile("Recently linked", tw, th, lb.html), layout: `${lb.f.v === 2 ? "Two lines" : "One line"} per link, newest first${lb.f.more ? `, ${lb.f.more} more` : ""}` };
}

/* ===================== W33 Recent notes ===================== */
/* [title, first line, touched, published] — Notes' row (notes-widget.tsx) */
const RNOTES = [
  ["Phase 2 risks", "Timeline slips if the copy isn't in by 8 January. Jonas owns the copy.", "Yesterday", 0],
  ["Workshop agenda v2", "Day one: research readout. Day two: three directions, then a vote.", "Fri", 1],
  ["Northwind kickoff notes", "They want the site live before the trade fair in March.", "Thu", 0],
  ["Brand deck outline", "Start with the problem, then the three logo directions.", "Wed", 0],
  ["Q1 hiring plan", "One designer first. Post the role in the first week of January.", "Mon", 0],
  ["Reading list, week 6", "Hart and Risley, then the two follow-up papers on word gaps.", "2 Dec", 0],
];
function rnoteRow(n, v, h, o = {}) {
  const pub = n[3] ? `<span class="ni g3pub" aria-label="Published">${svg("globe")}</span>` : "";
  if (v === 1) return `<div class="mr${o.hover ? " hov" : ""}" style="height:${h}px;align-items:center"><span class="ni">${svg("note")}</span><span class="tt1" style="flex:0 1 auto;max-width:45%">${esc(n[0])}</span>${pub}<span class="snip" style="flex:1">${esc(n[1])}</span><span class="tw">${keep(esc(n[2]))}</span></div>`;
  return `<div class="mr${o.hover ? " hov" : ""}" style="height:${h}px;padding-top:${(h - 40) / 2}px"><span class="ni">${svg("note")}</span><span style="flex:1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0"><span style="display:flex;gap:4px;align-items:center;min-width:0;line-height:20px"><span class="tt1" style="flex:0 1 auto">${esc(n[0])}</span>${pub}</span><span class="snip" style="line-height:20px">${esc(n[1])}</span></span><span class="tw">${keep(esc(n[2]))}</span></div>`;
}
function rnotesW(tw, th, o = {}) {
  const items = o.rows || RNOTES;
  const r = room(tw, th);
  if (!items.length) return { html: tile("Recent notes", tw, th, zq("notesNone", "No notes yet", tw, th), { bodyStyle: "flex-direction:column" }), layout: "Nothing yet" };
  const lb = listBody(items, r, (x, v, h, i) => rnoteRow(x, v, h, { hover: o.hoverRow === i }), "Recent notes");
  return { html: tile("Recent notes", tw, th, lb.html), layout: `${lb.f.v === 2 ? "Two lines" : "One line"} per note, last touched first${lb.f.more ? `, ${lb.f.more} more` : ""}` };
}

/* ===================== the registry ===================== */
const G3 = { w: "hub", all: true };
const G3W = [
  { id: "hub", name: "Hub", cat: "W19", sizes: ["1x1", "2x1", "2x2", "4x2", "4x4"], render: hubW, mod: "Contacts", about: "The heart of a client's page, from the approved drawing: the client and its people, the next meeting, open tasks and the latest across modules. At 1×1 and 2×1 it's Pinned item, the Hub's smallest form (H16): it can hold a client or any single item. From 860 px inside, the next meeting sits large on the left with Join (H56 a).",
    states: [["task11", "A pinned task (1×1)", "1x1", { pinTask: true }], ["task21", "A pinned task (2×1)", "2x1", { pinTask: true }], ["quiet", "A quiet client: no meeting booked", "4x2", { quiet: true }], ["web", "Moduo on the web: mail lives on your Mac (K10)", "2x2", { web: true }], ["pick", "Nothing picked yet", "2x2", { st: "pick" }], ["pick11", "Nothing picked yet (1×1)", "1x1", { st: "pick" }]] },
  { id: "portfolio", name: "Portfolio", cat: "W20", sizes: ["2x2", "4x2", "4x4", "8x2"], render: portfolioW, mod: "Contacts", about: "Every client in one row: its state as a shape and a word (never colour alone), the next meeting, open and late tasks, the last touch and unread. Waiting on you comes first. Columns appear as the width allows. A row opens that client's page. A setting shows projects instead.",
    states: [["proj", "Projects instead of clients (the setting)", "4x2", { proj: true }], ["hover", "Hover on a row: it opens the client's page", "4x2", { hoverRow: 0 }], ["web", "Moduo on the web", "4x2", { web: true }], ["empty", "No clients yet", "2x2", { rows: [] }]] },
  { id: "decisions", name: "Decisions", cat: "W16", sizes: ["2x1", "2x2", "4x2"], render: decisionsW, mod: "Chat", about: "Messages marked as decisions in Chat, newest first, in the message's own words, with who, where and when. On a client's page it shows that client's. From 860 px inside, the newest sits large on the left to read.",
    states: [["hover", "Hover on a row: open it in Chat", "2x2", { hoverRow: 0 }], ["scoped", "On Northwind's page", "2x2", { scoped: true, rows: DECS.filter((x) => x[2] === "#northwind") }], ["empty", "None yet", "2x2", { rows: [] }]] },
  { id: "meeting", name: "Meeting", cat: "W17", sizes: ["2x1", "2x2", "4x2"], render: meetingW, mod: "Calendar", about: "One widget that changes with the meeting. Before (from 30 minutes): who's in it, the last mail and chat with them, open tasks with them, linked notes. During: Join, the note, Add task. After (up to 2 hours): write the recap, turn notes into tasks, then it leaves. Sizes are drawn before; the states show during, after and the rest.",
    states: [["during22", "During", "2x2", { st: "during" }], ["after22", "After", "2x2", { st: "after" }], ["during21", "During (2×1)", "2x1", { st: "during" }], ["after21", "After (2×1)", "2x1", { st: "after" }], ["during42", "During (4×2)", "4x2", { st: "during" }], ["none", "Nothing near: the next meeting, quietly (H72 a)", "2x2", { st: "none" }], ["none21", "Nothing near (2×1)", "2x1", { st: "none" }], ["empty", "No meetings at all", "2x2", { st: "empty" }], ["web", "Moduo on the web", "2x2", { web: true }]] },
  { id: "pulse", name: "Pulse", cat: "W56", sizes: ["2x1", "4x2"], render: pulseW, mod: "Contacts", about: "Every touch with one client (mail, chat, meetings, tasks) as a grid of days over 26 weeks: more touches, more fill, and an outline for a day with none, so it never relies on colour. At 4×2 it's Portfolio's face: one strip per client, a cell per week.",
    states: [["quiet", "A quiet client", "2x1", { quiet: true, name: "Brightline" }], ["fresh", "A new client: five weeks of history", "2x1", { fresh: true, name: "Kowalski & Co" }]] },
  { id: "activity", name: "Activity", cat: "W35", sizes: ["2x2", "4x4"], render: activityW, mod: "Chat", about: "What happened, in Activity's own sentences: who did what to which item, under its day, newest first. Unread lines carry a dot and stay strong. On a client's page it shows that client's.",
    states: [["hover", "Hover on a row: it opens the item", "2x2", { hoverRow: 0 }], ["scoped", "On Northwind's page", "2x2", { scoped: true, rows: ACT.filter((x) => x[4] === "Northwind") }], ["empty", "Nothing yet", "2x2", { rows: [] }]] },
  { id: "linked", name: "Recently linked", cat: "W36", sizes: ["2x1", "2x2"], render: linkedW, mod: "Tasks", about: "New links between items, newest first: from, to, and the kind of link. A deleted end says so. Folded into Activity by H71 a: kept here only as the drawing that was decided against.",
    states: [["del", "A deleted end", "2x2", { delRow: 1 }], ["empty", "Nothing linked yet", "2x2", { rows: [] }]] },
  { id: "rnotes", name: "Recent notes", cat: "W33", sizes: ["2x1", "2x2"], render: rnotesW, mod: "Notes", about: "Recently touched notes with their first line, as Notes lists them. A globe marks a published note.",
    states: [["hover", "Hover on a row", "2x2", { hoverRow: 0 }], ["empty", "No notes yet", "2x2", { rows: [] }], ["empty21", "No notes yet (2×1)", "2x1", { rows: [] }]] },
];

/* the expanded view: one box over a dimmed Home (H22 a) */
function expanded3(w, W, H) {
  const bw = Math.min(1040, W - 64), bh = Math.min(660, H - 60);
  const x = Math.round((W - bw) / 2), y = Math.round((H - bh) / 2);
  const tabs = (list, on) => `<span class="g3tabs">${list.map((t) => `<span class="${t === on ? "on" : ""}">${esc(t)}</span>`).join("")}</span>`;
  const head = (t, extra = "") => `<div class="xh"><span class="xt">${esc(t)}</span>${extra}<span class="sp"></span><span class="xi">${svg("gear")}</span><span class="xq">Open in ${esc(w.mod)}${svg("ext")}</span><span class="xi">${svg("x")}</span></div>`;
  const h1 = ROW1.one, h2 = ROW1.two;
  let body = "", title = w.name, extra = "";
  if (w.id === "hub") {
    title = "Northwind"; extra = tabs(["Overview", "Tasks", "Mail", "Chat", "Notes", "Files"], "Overview");
    body = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:32px"><div class="col" style="gap:20px;min-width:0"><div class="g3box"><span class="cap0">${keep("Next meeting, in 50 min")}</span><div class="t2" style="margin-top:4px">${esc(G3MEET.title)}</div><div class="nm" style="margin-top:4px"><span>${keep("Today " + G3MEET.s + " to " + G3MEET.e)}</span><span class="sub">${esc(G3MEET.where)}</span></div><div style="display:flex;gap:8px;align-items:center;margin-top:10px"><span class="g3avs" style="display:inline-flex">${G3MEET.people.map((p) => avP(p)).join("")}</span><span style="flex:1"></span>${btn("Join", "video", true)}</div></div><div class="col">${glab("Open tasks, 1 late")}${G3TASKS.map((t) => tRow(t, 1, h1, { noProj: true })).join("")}</div></div><div class="col" style="gap:20px;min-width:0"><div class="col">${glab("Latest")}${G3LATEST.map((x) => latestRow(x, h1)).join("")}</div><div class="col">${glab("Decisions")}${DECS.filter((d) => d[2] === "#northwind").map((d) => icRow("quote", esc(d[0]), d[3].replace("Today ", ""), h1)).join("")}</div></div></div>`;
  }
  if (w.id === "portfolio") {
    const cols = [["next", "Next meeting", 130], ["open", "Tasks", 130], ["touch", "Last touch", 110], ["unread", "Unread", 80]];
    body = `<div class="g3th" style="height:28px"><span style="width:22px;flex:none"></span><span style="flex:1 1 0">${keep("Client")} ${svg("chev")}</span><span style="width:150px;flex:none">${keep("State")}</span>${cols.map((c) => `<span class="g3c" style="width:${c[2]}px">${keep(c[1])}</span>`).join("")}</div>${PORT.map((r, i) => portRow(r, 1, h1, cols, { hover: i === 0 })).join("")}<div class="xadd">${svg("plus")}<span>Add a client</span></div>`;
  }
  if (w.id === "decisions") body = DECS.map((r, i) => decRow(r, 2, h2, { hover: i === 0 })).join("");
  if (w.id === "meeting") {
    title = G3MEET.title;
    body = `<div style="display:grid;grid-template-columns:300px 1fr;gap:40px"><div class="col"><span class="cap0">${keep("In 25 min")}</span><div class="nm" style="margin-top:6px"><span>${keep("Today " + G3MEET.s + " to " + G3MEET.e)}</span><span class="sub">${esc(G3MEET.where)}</span></div>${glab("People")}${G3MEET.people.map((p) => `<div class="mr" style="height:${h1}px;align-items:center">${avP(p)}<span class="tt1">${esc(p)}</span><span class="tw">${keep(p === "Jonas Schmidt" ? "Northwind" : "Your team")}</span></div>`).join("")}<div style="display:flex;gap:8px;margin-top:16px">${btn("Join", "video")}${btn("Open the note", "note", true)}</div></div><div class="col">${glab("The last mail and chat with them")}${MPREP.filter((x) => x[0] === "mail" || x[0] === "chat").map((x) => prepRow(x, h1)).join("")}${glab("Open tasks with them")}${MPREP.filter((x) => x[0] === "task").map((x) => prepRow(x, h1)).join("")}${glab("Linked notes")}${MPREP.filter((x) => x[0] === "note").map((x) => prepRow(x, h1)).join("")}</div></div>`;
  }
  if (w.id === "pulse") {
    /* every client, a year of weeks, the strip as wide as the box allows */
    const sw = bw - 48 - 170 - 90 - 32, gap = 3, wk = 52, cw = Math.floor((sw + gap) / wk) - gap;
    const strip = wk * (cw + gap) - gap;
    body = `<div class="col">${PORT.map((p, i) => `<div class="mr" style="height:44px;align-items:center;gap:16px"><span class="tt1" style="flex:none;width:170px">${esc(p[0])}</span>${pulseGrid(weekly(g3touches(i + 3, /Quiet/.test(p[1]), wk), wk), wk, cw, gap, 1, 16)}<span class="tw" style="margin-left:auto">${keep(esc(p[3]))}</span></div>`).join("")}<div class="g3ax" style="padding-left:186px;height:28px"><span style="display:flex;justify-content:space-between;width:${strip}px">${keep("December 2025")}${keep("This week")}</span></div></div>`;
    title = "Pulse, last 12 months";
  }
  if (w.id === "activity") { let day = ""; body = ACT.map((r) => { let s = ""; if (r[6] !== day) { day = r[6]; s += glab(day); } return s + actRow(r, 1, h1, { wide: true }); }).join(""); }
  if (w.id === "linked") body = LINKS.map((r) => linkRow(r, 1, h1)).join("");
  if (w.id === "rnotes") body = RNOTES.map((r) => rnoteRow(r, 2, h2)).join("");
  return `<div class="win" style="width:${W}px;height:${H}px">${homeBehind(W, H)}<div class="scrim"></div><div class="xbox" style="left:${x}px;top:${y}px;width:${bw}px;height:${bh}px">${head(title, extra)}<div class="xb">${body}</div></div></div>`;
}

function drawG3() {
  const host = $("#g3"); if (!host) return;
  const w = G3W.find((x) => x.id === G3.w);
  const wins = G3.all ? WINS : WINS.filter(([W]) => [1024, 1440, 2560, 5120].includes(W));
  let html = `<div class="card"><h3>${esc(w.name)} <span class="k">${w.cat}</span></h3><p class="muted" style="font-size:14px">${esc(w.about)}</p><p class="subtle">Sizes: ${w.sizes.map((s) => s.replace("x", "×")).join(", ")}. Every size at ${wins.length === WINS.length ? "all seven windows" : "four of the seven windows"}, at 100%.</p></div>`;
  for (const s of w.sizes) {
    const lab = w.id === "hub" && (s === "1x1" || s === "2x1") ? " (Pinned item, its smallest form)" : w.id === "pulse" && s === "4x2" ? " (Portfolio's Pulse face)" : "";
    html += `<h2 style="margin-top:8px">${esc(w.name)} at ${s.replace("x", "×")}${esc(lab)}</h2>`;
    for (const [W, H] of wins) {
      const { t, b } = renderAt(w, s, W, H);
      html += frameHTML(`g3-${w.id}-${s}-${W}`, `${W}×${H} window`, t.w, t.h, b);
    }
  }
  html += `<h2 style="margin-top:8px">${esc(w.name)}: states</h2><p class="muted">At the size named, in a 1440×900 window.</p>`;
  for (const [id, head, s, o] of w.states) {
    const { t, b } = renderAt(w, s, 1440, 900, o);
    html += frameHTML(`g3-${w.id}-st-${id}`, `${head} (${s.replace("x", "×")})`, t.w, t.h, b);
  }
  html += `<h2 style="margin-top:8px">${esc(w.name)}: expanded</h2><p class="muted">One box over a dimmed Home, as Inbox (H22 a, H23 a). 1440×900 window.</p>`;
  html += `<div class="frame" data-frame="g3-${w.id}-x" data-nocheck="1"><div class="scroller">${expanded3(w, 1440, 900)}</div>${noteHTML("g3-" + w.id + "-x")}</div>`;
  host.innerHTML = html;
  $("#g3pick").innerHTML = G3W.map((x) => `<button type="button" aria-pressed="${x.id === G3.w}" data-g3="${x.id}">${esc(x.name)}</button>`).join("");
}
function checkG3() {
  let bad = 0, n = 0, keepBad = 0;
  /* the question figures: counted, flagged by an outline when one fails */
  let qbad = 0;
  for (const f of document.querySelectorAll("#g3q [data-qfig]")) { const c = check(f); const k = keepCheck(f); if (c && (c.cut || c.small || c.loose || k)) { qbad++; f.style.outline = "2px solid var(--bad, red)"; } }
  for (const f of document.querySelectorAll("#g3 [data-frame]")) {
    const c = check(f); if (!c) continue; n++;
    const k = keepCheck(f); keepBad += k;
    if (c.cut || c.small || c.loose || k) bad++;
    const el = f.querySelector("[data-checks]");
    if (el) el.innerHTML = `<span class="${c.cut ? "bad" : "ok"}">${c.cut ? c.cut + " texts cut off" : "Nothing cut off"}</span><span class="${k ? "bad" : "ok"}">${k ? k + " numbers, times or labels cut" : "Numbers, times and labels whole"}</span><span class="${c.small ? "bad" : "ok"}">${c.small ? c.small + " texts under 11 px" : "No text under 11 px"}</span><span class="${c.loose ? "bad" : "ok"}">${c.loose ? c.loose + " rows taller than their text" : "No row taller than its text"}</span>`;
  }
  return { n, bad, keepBad, qbad };
}
window.__g3all = () => {
  const keepW = G3.w, keepAll = G3.all, out = [];
  G3.all = true;
  for (const w of G3W) {
    G3.w = w.id; drawG3();
    const r = checkG3();
    const bads = [...document.querySelectorAll("#g3 [data-frame]")].filter((f) => f.querySelector(".checks .bad")).map((f) => f.dataset.frame);
    out.push({ w: w.id, ...r, bads });
  }
  G3.w = keepW; G3.all = keepAll; drawG3(); checkG3();
  return out;
};
/* a review overlay for any group: frames whose id matches, scaled to fit; "st" picks states, expanded views and figures */
window.__rev = (group, wid, wins, scale) => {
  const G = { 2: [G2, drawG2, "#g2"], 3: [G3, drawG3, "#g3"], 4: typeof G4 === "undefined" ? null : [G4, drawG4, "#g4"] }[group];
  G[0].w = wid; G[1]();
  const frames = [...document.querySelectorAll(G[2] + " [data-frame]")].filter((f) => (wins === "st" ? /-st-|-x$|-prop$/.test(f.dataset.frame) : wins.some((W) => f.dataset.frame.endsWith("-" + W))));
  let o = document.getElementById("rev");
  if (!o) { o = document.createElement("div"); o.id = "rev"; document.body.appendChild(o); }
  o.style.cssText = "position:fixed;inset:0;z-index:99;background:var(--bg,#050505);overflow:auto;padding:12px";
  o.innerHTML = `<div class="g3rev" style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;transform-origin:0 0">${frames.map((f) => `<div><div style="font:11px monospace;color:#888">${f.dataset.frame}</div><div class="scroller" style="border:0">${f.querySelector(".scroller").innerHTML}</div></div>`).join("")}</div>`;
  const inner = o.firstChild; const s = scale || Math.min(1, (innerWidth - 30) / inner.scrollWidth); inner.style.transform = `scale(${s})`;
  o.scrollTop = 0;
  return frames.length + " frames at " + s.toFixed(2);
};
window.__unrev = () => { const o = document.getElementById("rev"); if (o) o.remove(); };
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-g3]"); if (b) { G3.w = b.dataset.g3; drawG3(); checkG3(); return; }
  const a = e.target.closest("[data-g3all]"); if (a) { G3.all = a.dataset.g3all === "1"; for (const x of document.querySelectorAll("[data-g3all]")) x.setAttribute("aria-pressed", String(x === a)); drawG3(); checkG3(); }
});

/* ===================== group-3 questions (H71 onward), each drawn ===================== */
/* H71 a: link events join Activity's sentences */
const ACTL = [...ACT.slice(0, 2), [0, "Ana Nowak", "linked", "the scope mail to Send Northwind the revised scope", "Northwind", "40 min", "Today"], ...ACT.slice(2)];
const G3Q = [
  { id: "H71", t: "Recently linked folds into Activity",
    why: "Activity already says when someone links two things (\"Jonas linked Phase 2 risks to Northwind\"). Recently linked lists the same events in its own shape, from and to. With both on a page, a link shows twice.",
    opts: [["a", "Fold it into Activity", "Links are Activity sentences like any other. Recently linked leaves the catalogue; one fewer widget to choose from.", "fold"],
           ["b", "Keep both", "Recently linked stays for people who care about links, shown from and to with the kind. Activity leaves links out when both are on the page.", "keep"]] },
  { id: "H72", t: "Meeting, when nothing is near, shows the next one quietly",
    why: "Meeting fills from 30 minutes before to 2 hours after. Most of the day nothing is near. It can show the next meeting in small type, or say there's nothing yet.",
    opts: [["a", "The next meeting, quietly", "\"Next meeting, tomorrow 10:00\", its title, and a line saying prep shows here 30 minutes before.", "next"],
           ["b", "An empty state", "Centred and quiet: no meeting in the next 30 minutes. Nothing else until one is near.", "soon"]] },
  { id: "H73", t: "Hub's smallest form shows the thing and its one next fact",
    why: "At 1×1 and 2×1 the Hub is Pinned item (H16). As shipped, a pinned item is its picture and name, centred. With a little more, the tile can be worth looking at: a client with its next meeting, a task with its ring and when.",
    opts: [["a", "The thing and its one next fact", "A client shows its next meeting; at 2×1 also its open tasks. A pinned task is its ring, title and when.", "fact"],
           ["b", "Name and picture, as shipped", "A shortcut: one click opens it. Nothing to read.", "shipped"]] },
  { id: "H74", t: "Portfolio says how each client is doing, not its Contacts status",
    why: "Portfolio needs one word per client. It can work it out (Waiting on you, On track, Quiet for 3 weeks, New) or show the status set in Contacts (Client, Lead, Past client). Contacts v4 may change those statuses (K4 is open).",
    opts: [["a", "Worked out from what's happening", "Waiting on you first, then the rest. The word changes on its own as mail, tasks and meetings move.", "derived"],
           ["b", "The Contacts status", "What you set by hand in Contacts. Sorted by name, since a status doesn't say what needs you.", "status"]] },
];
const G3QDONE = { H71: "a", H72: "a", H73: "a", H74: "a" };
const G3AHEAD = [
  "Hub, from 860 px inside: the next meeting sits large on the left with Join (H56 a), open tasks and latest as two columns. Narrower, the meeting is one line above the two blocks. Rejected: three equal columns, as the first drawing had them; the meeting is the next thing, so it leads.",
  "Hub's blocks share the height fairly: rows go one at a time to the block showing fewest, and each block that can't show all says how many more.",
  "Portfolio: Waiting on you comes first. The state is a shape and a word, never colour alone. Columns appear as the width allows, in this order: next meeting, tasks, last touch, unread. A setting shows projects instead of clients.",
  "Decisions, on narrow tiles: the sentence gets both lines, whole, and the time sits on the right; who said it is the picture. Rejected: one cut line plus who and where, since a decision cut in half says nothing.",
  "Meeting: before from 30 minutes, during while it runs, after for 2 hours. On narrow tiles the prep lines keep only their time.",
  "Pulse: cell size comes from the height (seven days); the weeks fill the width, 26 at least, a year at most. Empty days are outlines. At 4×2 it's Portfolio's face, one strip per client; past 18 px a cell the strip shows more weeks instead of fatter cells.",
  "Activity: a day label only for days it shows; two lines a row when that still shows three items, else one.",
  "Recently linked: from on the first line, then the arrow, to and the kind of link on the second. A deleted end says so in italics.",
  "Recent notes: Notes' own row, title and first line, with a small globe for a published note.",
  "On the web, Hub, Portfolio and Meeting leave mail out and say so in one quiet line (K10).",
  "Clients have their own picture colours from the people palette; none is pink.",
];
function g3Fig(w, s, W, o, cap) {
  const H = (WINS.find((x) => x[0] === W) || [W, 900])[1];
  const { b } = renderAt(G3W.find((x) => x.id === w), s, W, H, o);
  return `<figure data-qfig="g3q-${w}-${s}" style="display:grid;gap:6px;margin:0">${b.html}<figcaption class="cap2">${esc(cap || `${s.replace("x", "×")} in a ${W}×${H} window`)}</figcaption></figure>`;
}
function g3QVis(q, key) {
  const row = (x) => `<div class="vis" style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start">${x}</div>`;
  if (q.id === "H71") return row(key === "fold" ? g3Fig("activity", "2x2", 1440, { rows: ACTL }, "Activity, with a link in it") : g3Fig("activity", "2x2", 1440, { rows: ACT.filter((x) => x[2] !== "linked") }, "Activity, links left out") + g3Fig("linked", "2x2", 1440, {}, "Recently linked"));
  if (q.id === "H72") return row(g3Fig("meeting", "2x2", 1440, { st: key === "next" ? "none" : "soon" }) + g3Fig("meeting", "2x1", 1440, { st: key === "next" ? "none" : "soon" }));
  if (q.id === "H73") { const o = key === "shipped" ? { shipped: true } : {}; return row(g3Fig("hub", "1x1", 1440, o) + g3Fig("hub", "2x1", 1440, o) + g3Fig("hub", "1x1", 1440, key === "shipped" ? { shipped: true, ring: true, name: "Send Northwind the revised scope" } : { pinTask: true }, "A pinned task, 1×1")); }
  if (q.id === "H74") return row(g3Fig("portfolio", "4x2", 1920, key === "status" ? { status: true } : {}));
  return "";
}
function drawG3Q() {
  const host = $("#g3q"); if (!host) return;
  host.innerHTML = G3Q.map((q) => {
    const pick = G3QDONE[q.id] || (NOTES["call-" + q.id] && NOTES["call-" + q.id].pick);
    const rec = q.opts[0][0];
    return `<div class="dq" id="q-${q.id}"><span class="num">${q.id}</span><h3>${esc(q.t)}</h3>${G3QDONE[q.id] ? `<span class="k">Answered ${G3QDONE[q.id]}, 2026-12-14</span>` : ""}<p class="why">${esc(q.why)}</p><div class="opts">${q.opts.map((o) => `<div class="opt${o[0] === rec ? " rec" : ""}"><div class="ol"><b>${o[0]}. ${esc(o[1])}</b>${o[0] === rec ? '<span class="tag">Recommended</span>' : ""}</div><p>${esc(o[2])}</p>${g3QVis(q, o[3])}</div>`).join("")}</div><div class="pick">${q.opts.map((o) => `<button type="button" data-pick="call-${q.id}:${o[0]}" aria-pressed="${pick === o[0]}">${o[0]}</button>`).join("")}</div>${noteHTML("call-" + q.id, "Anything to add?")}</div>`;
  }).join("");
  const a = $("#g3ahead");
  if (a) a.innerHTML = `<h3>Going ahead (my choices)</h3><p class="subtle">Recorded in the plan (§16) with why and what I rejected. Leave a note if one is wrong.</p><ul>${G3AHEAD.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${noteHTML("call-ahead3", "Anything here you'd change?")}`;
}
