/* ── Surfaces: the pieces every frame is built from ── */
const TODAY = new Date(2026, 11, 8);
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function ago(d) {
  if (d === 0) return "Today";
  if (d === 1) return "Yesterday";
  const t = new Date(TODAY); t.setDate(t.getDate() - d);
  return d < 7 ? WD[t.getDay()] : `${MO[t.getMonth()]} ${t.getDate()}`;
}
function ava(k, c = "") {
  if (TEAM[k]) return `<span class="ava ${c}" data-label="${TEAM[k][2]}" data-i="${TEAM[k][1]}" aria-hidden="true"></span>`;
  if (PPL[k]) return `<span class="ava ${c}" data-label="${PPL[k].hue}" data-i="${PPL[k].i}" aria-hidden="true"></span>`;
  if (CO[k]) return `<span class="ava sq ${c}" data-label="${CO[k].hue}" data-i="${CO[k].n[0]}" aria-hidden="true"></span>`;
  return `<span class="ava ghost ${c}" data-i="?" aria-hidden="true"></span>`;
}
const avaI = (i, hue, c = "") => `<span class="ava ${c}" data-label="${hue}" data-i="${i}" aria-hidden="true"></span>`;
const lbl = (r) => `<span class="lbl" data-label="${(LBL[r] || ["", "gray"])[1]}">${esc(r)}</span>`;
const lbls = (k) => `<span class="lbls">${PPL[k].rel.map(lbl).join("")}</span>`;
const only = (t = "Only you") => `<span class="only">${ic("lock")}<span>${esc(t)}</span></span>`;
const isPriv = (k) => circleOf(k) === "personal";
const coName = (k) => (PPL[k].co ? CO[PPL[k].co].n : "");
const kbd = (k) => `<span class="kbd">${k}</span>`;
const NEXTIC = { task: "task", event: "cal", check: "repeat", date: "gift", none: "clock" };
function nextTxt(k, short) {
  const [kind, t, w] = PPL[k].next;
  if (kind === "none" || !t) return `<span class="muted">No next step</span>`;
  return `${ic(NEXTIC[kind], "xs")}<span>${esc(short ? t : t)}${w ? `, <span class="${/Overdue|Due now/.test(w) ? "late" : "muted"}">${esc(w.replace("Overdue ", "").replace(/^(\d+ \w+)$/, "$1 late"))}</span>` : ""}</span>`;
}
const lastTxt = (k) => (PPL[k].last[0] === "none" ? `<span class="muted">Never</span>` : esc(ago(PPL[k].last[2])));

/* Left panel: navigation. cur = the selected item. */
function leftNav(c, cur) {
  if (c.hard === "loading") return `<aside class="panel lp" aria-label="Contacts"><div class="rail"><div class="sec">${[55, 40, 48].map((w) => `<div class="rrow"><span class="skel-t" style="width:${w}%"></span></div>`).join("")}</div></div></aside>`;
  const row = (id, icon, name, meta, extra = "") => `<button class="rrow" ${cur === id ? 'data-selected aria-current="page"' : ""}>${ic(icon)}<span class="nm">${esc(name)}</span>${extra}${meta !== "" ? `<span class="meta num">${meta}</span>` : ""}</button>`;
  const empty = c.hard === "empty";
  let h = `<div class="sec">${row("needs", "inbox2", "Needs you", empty ? "" : c.solo ? 3 : 9)}${row("people", "contacts", "People", empty ? "" : c.solo ? 86 : COUNTS.people)}${c.solo || empty ? "" : row("companies", "building", "Companies", COUNTS.companies)}</div>`;
  if (!empty && !c.solo) {
    if (c.pipe === "deals") h += `<div class="sec"><div class="sec-h">Sales</div>${row("sales", "coin", "Deals", 6)}</div><div class="sec"><div class="sec-h">Lists</div>${row("holiday", "list", "Holiday cards", 41, ` <span class="lk">${ic("lock", "xs")}</span>`)}${row("newsletter", "list", "Newsletter friends", 63)}${row("podcast", "list", "Podcast guests", 14)}</div>`;
    else if (c.pipe === "stage") h += `<div class="sec"><div class="sec-h">Sales</div>${row("sales", "board", "Pipeline", 7)}</div><div class="sec"><div class="sec-h">Lists</div>${row("holiday", "list", "Holiday cards", 41, ` <span class="lk">${ic("lock", "xs")}</span>`)}${row("newsletter", "list", "Newsletter friends", 63)}</div>`;
    else h += `<div class="sec"><div class="sec-h">Pipelines</div>${row("sales", "board", "Sales", 6)}${row("podcast", "board", "Podcast guests", 14)}</div><div class="sec"><div class="sec-h">Lists</div>${row("holiday", "list", "Holiday cards", 41, ` <span class="lk">${ic("lock", "xs")}</span>`)}${row("newsletter", "list", "Newsletter friends", 63)}${row("haldenteam", "list", "Halden team", 4)}</div>`;
    h += `<div class="sec"><div class="sec-h">Views</div>${row("v-clients", "filter", "Clients", 11)}${row("v-friends", "filter", "Close friends", 9)}${row("v-nonext", "filter", "Leads with no next step", 3)}</div>`;
  }
  if (!empty && c.solo) h += `<div class="sec"><div class="sec-h">Lists</div>${row("closefriends", "list", "Close friends", 9)}${row("holiday", "list", "Holiday cards", 41)}${row("family", "list", "Family", 12)}</div>`;
  return `<aside class="panel lp" aria-label="Contacts" id="railp"><div class="rail">${h}</div><div class="sfoot"><button class="btn">${ic("upload", "xs")}Import</button><button class="btn">${ic("trash", "xs")}Deleted</button></div></aside>`;
}

/* Right panel with the title dropdown and the "← item" stack. */
const PVIEWS = ["Details", "Prep", "Company", "Linked", "Notes"];
function rp(title, body, o = {}) {
  const views = o.views || PVIEWS;
  const dd = S.dd ? `<div class="dd" role="menu">${views.map((n, i) => `<button role="menuitem" data-view="${n}">${n}<span class="kbd">⌥${i + 1}</span></button>`).join("")}</div>` : "";
  const back = o.back ? `<button class="back"${o.backItem ? ` data-item="${o.backItem}"` : ""}>${ic("left", "xs")}${esc(o.back)}</button>` : "";
  return `<aside class="panel rp" aria-label="${esc(title)}" id="rpanel"><div class="rp-title">${back}<button class="rp-sw" id="rpsw" aria-haspopup="menu" aria-expanded="${S.dd}">${esc(title)}${ic("down", "xs")}</button><span class="grow"></span>${o.open ? `<button class="btn icon" aria-label="Open in the centre" title="Open in the centre  ⌘↩"${o.openTo ? ` data-n13="${o.openTo}" data-from13="${o.from13 || ""}"` : ""}>${ic("arrowR", "xs")}</button>` : ""}<button class="btn icon" aria-label="More">${ic("more", "xs")}</button></div>${dd}<div class="rp-body">${body}</div></aside>`;
}

/* The collection header (kit CollectionHeader + FilterBar + DisplayMenu). */
function chead(title, count, extra = "") {
  return `<div class="chead"><span class="ch-t">${esc(title)}</span>${count !== "" ? `<span class="t3 num sm">${count}</span>` : ""}<span class="grow"></span>${extra}<button class="btn">${ic("filter")}Filter</button><button class="btn">${ic("sort")}Display</button></div>`;
}

/* A person row: Name, Labels, Company, Last talked, Next step. */
function personRow(k, c) {
  const p = PPL[k];
  const sel = S.sel === k ? " data-selected" : "";
  const cb = c && c.selecting ? `<span class="chk"><span class="cb2${(c.picked || []).includes(k) ? " on" : ""}"></span></span>` : "";
  return `<button class="crow" data-id="${k}"${sel}><span>${cb}${ava(k)}<span class="nm">${esc(p.n)}</span>${isPriv(k) && !(c && c.solo) ? `<span class="lk t3">${ic("lock", "xs")}</span>` : ""}</span><span>${lbls(k)}</span><span class="c-co t2">${esc(coName(k))}</span><span class="t2 num">${lastTxt(k)}</span><span class="sm">${nextTxt(k)}</span></button>`;
}
const colHdr = () => `<div class="crow chdr" aria-hidden="true"><span>Name</span><span>Labels</span><span class="c-co">Company</span><span>Last talked</span><span>Next step</span></div>`;

function listHard(c, what) {
  if (c.hard === "loading") return `<div class="cbody">${[70, 52, 64, 48, 58, 66, 44].map((w) => `<div class="crow"><span><span class="skel-t" style="width:${w}%"></span></span><span><span class="skel-t" style="width:60%"></span></span><span class="c-co"><span class="skel-t" style="width:50%"></span></span><span><span class="skel-t" style="width:40%"></span></span><span><span class="skel-t" style="width:70%"></span></span></div>`).join("")}</div>`;
  if (c.hard === "error") return `<div class="empty-st"><h4>Contacts didn't load</h4><span>Moduo couldn't reach the server. Nothing you added is lost.</span><button class="btn secondary">${ic("refresh", "xs")}Try again</button></div>`;
  if (c.hard === "empty") return `<div class="empty-st"><h4>${what === "people" ? "Nobody here yet" : "Nothing needs you"}</h4><span>${what === "people" ? "Bring your people in from Google, a phone export or a spreadsheet. Moduo also suggests the people you already write to." : "When someone has a next step due, a reach-out or a date coming up, they show here."}</span>${what === "people" ? `<div class="actrow" style="justify-content:center"><button class="btn primary">${ic("upload", "xs")}Import contacts</button><button class="btn secondary">Add a contact ${kbd("⌘N")}</button></div>` : ""}</div>`;
  return "";
}

/* Timeline items: [kind, title, sub, when, who] where kind is mail | meet | task | note | chat | entry | file | line | agent | call | event */
const TLIC = { mail: "mail", meet: "video", task: "task", note: "note", chat: "chat", entry: "board", file: "folder", call: "phone", event: "cal", date: "gift" };
function tlItem(it, o = {}) {
  const [kind, t, sub, when, who, priv] = it;
  const di = o.items ? ` data-item="${kind}:${esc(t)}"${S.item === `${kind}:${t}` ? " data-selected" : ""}` : "";
  if (kind === "line" || kind === "agent") {
    const a = who ? ava(who, "md") : "";
    return `<button class="tli line"${di}>${a}<span class="tx"><span>${esc(t)}</span><span class="s">${esc(sub)}${priv ? ` ${only()}` : ""}</span></span><span class="w">${esc(when)}</span></button>`;
  }
  return `<button class="tli${o.withheld ? " withheld" : ""}"${di}>${ic(TLIC[kind] || "note")}<span class="tx"><span>${esc(t)}</span><span class="s">${esc(sub)}${priv ? ` ${only()}` : ""}</span></span><span class="w">${esc(when)}</span></button>`;
}
function timeline(groups, o = {}) {
  return `<div class="tline">${groups.map(([g, items]) => `<div class="grp"><div class="grp-h">${esc(g)}</div>${items.map((it) => tlItem(it, o)).join("")}</div>`).join("")}</div>`;
}
const TL_E = [
  ["Today", [
    ["line", "Called Eirik: they want the revised quote by Friday, and the darker green is a yes.", "Tom, a line", "11:40 AM", "tom"],
    ["mail", "Re: Logotype files and the final colour", "You and Eirik, 4 messages", "9:12 AM"],
    ["agent", "Summary of the Dec 3 call: scope agreed, homepage first, launch in March.", "Ada via Claude, a line", "8:30 AM", "ada"],
  ]],
  ["This week", [
    ["task", "Send logotype files", "Next step, due Fri, you", "Mon"],
    ["meet", "Halden kickoff", "With Sofie and Tom. Note: Kickoff notes", "Mon"],
    ["entry", "Halden website moved to Negotiation", "Sales, by you, €52,000", "Mon"],
    ["chat", "Tom in #halden: Eirik wants the darker green", "3 replies", "Mon"],
  ]],
  ["November", [
    ["note", "Call notes: website scope", "Your note, 6 lines", "Nov 26"],
    ["file", "Halden_brand_guide_v3.pdf", "Attached to Halden brand guide", "Nov 21"],
    ["mail", "Invoice 2026-114", "Eirik to you", "Nov 18"],
  ]],
];

/* Header of a person (page or panel). */
function personHead(k, o = {}) {
  const p = PPL[k];
  const co = p.co ? `${p.title ? esc(p.title) + " at " : ""}<button class="lnkc">${esc(CO[p.co].n)}</button>` : esc(p.title || "");
  const share = o.solo ? "" : (o.priv || isPriv(k)) ? only() : `<span class="only">${ic("users")}<span>${esc(WS.name)}</span></span>`;
  return `<div class="phead">${ava(k, "xl")}<div class="pname">${esc(p.n)}</div><div class="psub">${co ? `<span>${co}</span>` : ""}${lbls(k)}${share}</div></div>`;
}
function personActs(k, o = {}) {
  const pers = isPriv(k);
  return `<div class="pacts"><button class="btn">${ic("mail", "xs")}Write ${kbd("W")}</button><button class="btn">${ic("pen", "xs")}Add a line ${kbd("L")}</button><button class="btn">${ic("task", "xs")}Next step ${kbd("N")}</button>${pers ? "" : `<button class="btn">${ic("cal", "xs")}Meet</button>`}${o.more === false ? "" : `<button class="btn icon" aria-label="More">${ic("more", "xs")}</button>`}</div>`;
}
function nextCard(k) {
  const [kind, t, w] = PPL[k].next;
  if (kind === "none" || !t) return `<div class="card2"><div class="nstep"><span class="t2">No next step.</span><span class="grow"></span><button class="btn">${ic("plus", "xs")}Add next step ${kbd("N")}</button></div></div>`;
  const lead = kind === "task" ? `<span class="tick" aria-hidden="true"></span>` : ic(NEXTIC[kind], "xs");
  return `<div class="card2"><div class="sect-h">Next step</div><div class="nstep">${lead}<span class="grow">${esc(t)}</span><span class="${/Overdue|Due now/.test(w) ? "late" : "t2"} sm">${esc(w)}</span>${kind === "task" ? ava("ada", "md") : ""}</div></div>`;
}
function nextTime(k, inPanel) {
  const n = NEXTT[k]; if (!n) return "";
  return `<div class="${inPanel ? "sect" : "card2"}"><div class="sect-h">Next time${inPanel ? "" : `<button class="btn icon" aria-label="Add">${ic("plus", "xs")}</button>`}</div>${n.map((t) => `<div class="nt"${inPanel ? "" : ' style="padding:0.125rem var(--pad-x-sm)"'}><span class="tick" aria-hidden="true"></span><span>${esc(t)}</span></div>`).join("")}</div>`;
}
const prop = (k, v, s = "") => `<div class="prop"><span class="k">${esc(k)}</span><span class="v"><span>${v}</span>${s ? `<span class="s">${s}</span>` : ""}</span></div>`;
function personDetails(k, o = {}) {
  const p = PPL[k];
  let h = "";
  if (o.head) h += personHead(k, o) + personActs(k, { more: true }) + nextCard(k);
  if (o.head && NEXTT[k]) h += nextTime(k, true);
  h += `<div class="props">`;
  h += prop("Last talked", `${esc(ago(p.last[2]))}`, o.solo || o.priv || isPriv(k) ? esc(p.last[1]) : `You: ${esc(ago(p.last[2]))}. Team: ${k === "eirik" ? "today, Tom (a call)" : "Mon, Tom"}`);
  if (p.email) h += prop("Email", esc(p.email), p.co ? "Work" : "Personal");
  if (p.phone) h += prop("Phone", esc(p.phone), "Mobile");
  if (p.city) h += prop("Lives in", esc(p.city), p.city === "Kraków" ? "11:40 AM there, same as you" : p.city === "London" ? "10:40 AM there, an hour behind" : "");
  if (p.bday) h += prop("Birthday", esc(p.bday), k === "mara" ? "Mon, in 6 days" : "");
  if (p.met) h += prop("Met", esc(p.met));
  if (KNOWS[k]) h += prop("Knows", KNOWS[k].map((x) => esc(x[0])).join(", "), `${KNOWS[k].length} ${KNOWS[k].length === 1 ? "person" : "people"}`);
  if (!isPriv(k) && !o.solo) h += prop("Lists", k === "eirik" ? "Sales: Halden website, Halden retainer" : k === "ingrid" ? "Sales: Harbour Bank app pitch" : "Newsletter friends");
  if (isPriv(k) && !o.solo) h += prop("Lists", "Holiday cards", "Only you");
  h += `</div>`;
  if (o.recent) h += `<div class="sect"><div class="sect-h">Recent</div>${timeline([["", TL_E[0][1].slice(0, 3)]])}</div><button class="btn" style="align-self:flex-start">Open the full page ${kbd("⌘↩")}</button>`;
  return h;
}

/* A person's full page in the centre. */
function personPage(k, o = {}) {
  const p = PPL[k];
  const pers = o.priv || isPriv(k);
  let h = (o.nocrumb ? "" : `<div class="crumb"><button class="back">${ic("left", "xs")}${esc(o.from || "People")}</button><span class="grow"></span><button class="btn icon" aria-label="Previous person">${ic("up", "xs")}</button><button class="btn icon" aria-label="Next person">${ic("down", "xs")}</button></div>`) + `<div class="page"${o.nocrumb ? ' style="padding-top:var(--pad-x)"' : ""}>`;
  h += personHead(k, o) + personActs(k);
  h += `<div class="facts"><span>Last talked <b>${esc(ago(p.last[2]))}</b>${pers || o.solo ? "" : `, team <b>${k === "eirik" ? "today" : "Mon"}</b>`}</span>${pers ? (p.bday ? `<span>${ic("gift", "xs")}Birthday <b>${esc(p.bday)}</b>, in 6 days</span><span>${ic("repeat", "xs")}Keep in touch <b>every 3 weeks</b></span>` : "") : `<span>${ic("cal", "xs")}Next meeting <b>Thu 2:00 PM</b></span><span>${ic("board", "xs")}Sales <b>2 open</b>, €76,000</span>`}</div>`;
  h += nextCard(k);
  if (o.extra) h += o.extra;
  if (o.withNext) h += nextTime(k, false);
  const offline = o.hard === "offline";
  h += `<div class="cmpz">${ic("pen", "xs")}<span class="grow">${offline ? "You're offline. Adding a line needs a connection; what you type stays here." : `Add a line about ${esc(p.n.split(" ")[0])}. @ to mention a teammate`}</span>${pers || o.solo ? "" : `<button class="btn">${ic("lock", "xs")}Only you</button>`}<button class="btn" ${offline ? "disabled" : ""}>Add ${kbd("↵")}</button></div>`;
  h += `<div class="fchips">${[["All", ""], ["Lines", 7], ["Mail", 12], ["Meetings", 4], ["Tasks", 6], ["Notes", 3], ["Chat", 5]].map(([n, ct], i) => `<button class="chip" aria-pressed="${i === 0}">${n}${ct !== "" ? ` <span class="t3 num">${ct}</span>` : ""}</button>`).join("")}</div>`;
  h += timeline(o.tl || TL_E, o);
  return h + `</div>`;
}
