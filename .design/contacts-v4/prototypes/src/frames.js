/* ── Frames: state, frame definitions, and each frame's centre, left, right and overlays ── */
const S = { f: 13, v: "a", hard: "", theme: "dark", dens: "comfortable", sel: null, dd: false, keys: false, critic: /[?&]critic/.test(location.search) };
const HARD = [["", "Normal"], ["empty", "Empty"], ["loading", "Loading"], ["error", "Error"], ["offline", "Offline"], ["long", "Long names"], ["narrow", "1024×700"]];

const FR = {
  1: { n: "People", calls: "K2, K5 to K7, K59", v: { a: "List with the person in the right panel", b: "List, a click opens the page", c: "Today", d: "Selecting several" },
    note: { a: "Left is navigation now. The list sits in the centre with the kit's rows (density follows the app). A click opens the person in the right panel; ⌘↩ opens the full page. Grouped by circle from Display. Personal contacts carry a lock: only Ada sees them.", b: "Same panels with no peek: a click replaces the list with the full page, and the right panel stays on whatever it showed.", c: "Today's Contacts, drawn from the code: the left panel is the list, the centre is the record, the right panel has only Notes.", d: "x selects; the bottom bar turns into the selection mode (pattern 82b) with the bulk actions." } },
  2: { n: "Person page", calls: "K8 to K15, K61", v: { a: "Timeline first", b: "Tabs", c: "Card first (today)" },
    note: { a: "Header, next step, one composer, then everything that happened with Eirik. Tom's call and an agent's summary are lines like any other, signed. The right panel holds Details; its dropdown switches to Prep, Company, Linked and Notes.", b: "The Attio and Twenty pattern: an overview of cards, with the story one tab away.", c: "Today's page: the details card first, then fixed sections that promise mail, events and payments." } },
  3: { n: "Company", calls: "K16 to K19", v: { a: "A client (Halden)", b: "A lead (Fjordline)" },
    note: { a: "The account view: owner, a Needs you card that hides when empty, people with each one's last talk, open work split into waiting on them and waiting on us, pipeline entries, hours, and one timeline for everyone.", b: "A lead has no work yet. The pipeline entry and the person carry it; the Needs you card points at the missing next step." } },
  4: { n: "Pipelines and lists", calls: "K20 to K25", v: { a: "A list with stages", b: "Deals", c: "Stage + pitch projects", d: "A plain list" },
    note: { a: "Sales is a list with stages, value and close date turned on. Halden sits twice (a website and a 2027 retainer). Kiln just moved to Won, so Moduo asks once about a client label and a project. No red: a stuck card says how long it has sat. Click a card to open the entry in the right panel.", b: "Mike's v4: a Deals record in one pipeline, with chances per stage. Lists stay plain, so Podcast guests has no stages.", c: "No pipeline record: companies move through stages, and each opportunity is a pitch project in Tasks. 50 cold leads means 50 company cards, and every opportunity means a project.", d: "A list without stages is a group: Holiday cards is private to Ada. Write to all opens Mail with the list as one recipient chip; Add stages turns it into a board." } },
  5: { n: "Needs you", calls: "K26 to K29", v: { a: "The front page", b: "Review", c: "All clear" },
    note: { a: "K26 a: Contacts opens here. Empty sections hide; late items read as plain text, never red. The same list is Home's People to reach.", b: "Review in the bottom bar: one person at a time, with why they're here, Next time and the last few things that happened.", c: "Nothing needs you. One quiet line says what comes next." } },
  6: { n: "Personal", calls: "K30 to K35, K47", v: { a: "A friend (Mara)", b: "A workspace of one", c: "A friend becomes a client" },
    note: { a: "Mara is Ada's friend, so the page leads with dates, keep in touch, Next time and the people she's linked to. No pipeline, owner or lead words. The lock says only Ada sees her.", b: "A personal workspace: no Companies or pipelines until you make one, no locks, no teammates.", c: "Ola was a friend Ada kept to herself. Adding a work label (Past client) asks once whether to share him; every earlier line about his family stays Only you." } },
  7: { n: "Add and capture", calls: "K36 to K39", v: { a: "Capture a sentence", b: "People you talk to", c: "From Mail" },
    note: { a: "⌘N in Contacts, or ⌘⇧K anywhere, opens capture on the Contact tab. The sentence becomes fields you check; the domain finds Fjordline, so the Lead label is offered.", b: "Under Needs you, To review: people you write to often but haven't added, each with the reason. Newsletters, receipts and no-reply senders never show.", c: "An unknown sender in Mail: the Person view says Not in your contacts, and Add as contact opens the same capture, filled in." } },
  8: { n: "Import and merge", calls: "K40 to K44", v: { a: "Import from Google", b: "Merge", c: "Possible duplicates" },
    note: { a: "Pick the Google labels you want; people you only emailed stay out. The preview says what's new, what merges and what looks doubled. Nothing is written back.", b: "Pick which value wins per field. Everything linked moves to the one you keep. Undo right after, or restore from Deleted for 30 days.", c: "Duplicates show only when there are some, each pair with the reason, and Not the same person." } },
  9: { n: "Sharing and privacy", calls: "K45 to K48, K62, K63, K65", v: { a: "Tom opens a shared client", b: "The share control", c: "Settings" },
    note: { a: "Tom's view of Eirik. Ada's thread shows who, when and the subject; the body stays hers until she shares it. Ada's Only you lines aren't there at all.", b: "Every contact has a share control. Work contacts start shared, personal ones start private.", c: "The defaults live in Settings, Contacts, and include what agents can read." } },
  10: { n: "Elsewhere", calls: "K49 to K52, K64", v: { a: "In Mail", b: "Calendar prep", c: "On Home" },
    note: { a: "Mail's right panel shows the Person view from Contacts (Contact ⌥1): the same card, the same next step.", b: "Before this meeting: each guest's Next time, last talk and open work, from Contacts.", c: "Home widgets from Contacts: People to reach, Pipeline, Dates, Clients." } },
  12: { n: "Both worlds", calls: "K4 d and e (K4 is under frame 13)", v: { a: "A. Day 1: a friend", b: "A. A client: all the work", c: "A. The Sales board", d: "A. 412 people: sort and select", e: "B. Day 1: before you open anyone", f: "B. A client: the list beside" },
    note: {
      a: "Candidate A, your people on the left. The left panel lists what you can open, the centre is what's open, and the right panel is what you clicked inside it (Chat's and Notes' rule). Day 1, Ada alone with 64 imported people: the left panel is her address book (Coming up, New list, then everyone A to Z), never one row. Click a name: the centre is Mara (what's coming up, your lines, what happened) and the right panel is her card. No pipeline words anywhere.",
      b: "Day 90, Fieldwork Studio, the same layout grown: Companies, Lists and Views sit above the same A to Z. Eirik's page in the centre holds all the work (next step, open work, every mail, meeting, task and note). Whatever you click there opens in the right panel; here, the task. Its back arrow returns to Eirik's card. Try a mail, the meeting, a note or a project.",
      c: "Sales opens in the centre at full width; the left panel doesn't change. A card opens its entry in the right panel, and ⌘↩ opens the company or person in the centre, with a way back to the board.",
      d: "The People header in the left panel opens everyone as a table in the centre: columns, Filter, Display and selection, with the selection mode in the bottom bar. The browsing tools live here, not in the left panel, which is what made today's left panel messy (1c).",
      e: "Candidate B, the list follows you. While you browse, the panels are K4 a's (navigation on the left, the list in the centre, a click shows the card on the right), as frame 11 draws them. On Day 1 the left panel is People and New list: the emptiness you pointed at.",
      f: "B, after ⌘↩ or a double click on Eirik: the centre is his whole workspace and the right panel shows what you click in it, as in A. The left panel swaps from navigation to the list you came from (People, last talked first), with a back arrow to the rest of Contacts, the way Notes swaps its tree for Trash. B's board and table look like A's (12c, 12d) with navigation on the left.",
    } },
  13: { n: "One screen", calls: "K4, K69 to K76", v: { a: "Ada alone: People open", b: "Ada alone: 2,014 after an import", c: "The studio: a client in the centre", d: "The studio: the People list", e: "The studio: moved to the centre", f: "K71 b: companies open to their people", g: "K69 b: a name previews on the right" },
    note: {
      a: "One screen for both, as you and Mike shaped it on 12-14 (K4 f). Ada on her own: People is open in the left panel, so her address book is right there. Click a name and the person opens in the centre, with context on the right (her card). Click the word People to open everyone as a list in the centre; the arrow shows or hides the names. Pinned keeps Mama and Tata on top. Everything here clicks: names, arrows, People, Coming up.",
      b: "Ada imported all 2,014 of her Google contacts. She clicked People: the list is in the centre with Added today on, three rows ticked for clean-up and the selection mode in the bottom bar. The left panel stays as she left it (K73 a), with Ben outlined because he's the row she's on. This is the cost of an open People section: after a big import it fills with half-named addresses until she cleans up or closes it (K70). ⌘K still finds anyone.",
      c: "Fieldwork Studio. Ada closed People once and Moduo remembers it (K70 a); Companies she keeps open (K71 a: names only). She opened Eirik from Pinned: his whole workspace is in the centre, and the task she clicked is on the right. Lists open in the centre with no arrow (K75 a).",
      d: "Ada clicked the word People: everyone as a list in the centre, with Filter, Display, columns and selection. A click on a row previews them on the right. The arrow in the right panel's top row, ⌘↩, Enter or a double click moves them to the centre (13e).",
      e: "Lars moved from the right panel to the centre (K74 a). ← People goes back to the list with its filters and scroll kept. The right panel is context again: his card, then whatever you click on his page.",
      f: "K71 b: companies open to their people. Halden is open under Companies, with Eirik, Sofie and Martin under it, so a client's people are one click away. They also stay under People, so everyone appears twice. The centre shows Halden's page.",
      g: "K69 b: a name previews on the right instead. Ada clicked Mara in the left panel: the centre keeps what it showed (Coming up) and Mara's card is on the right; the arrow or ⌘↩ moves her to the centre. One more step to every page, but the centre never changes under you.",
    } },
  11: { n: "Simple first", calls: "K67, K68, K6 c, K7, K26 d", v: { a: "First visit", b: "Day 1: friends and birthdays", c: "Add details", d: "Week 3: a first client, a first list", e: "Day 90: the same screen, grown" },
    note: { a: "Ada opens Contacts for the first time. The welcome frame every module uses, with two highlights, each a full-size crop of the screen (redrawn after your K68 note): what Contacts is for, and that any list can grow stages later (Next shows the second). Behind it, an empty People list offers Import and Add. The left panel has only People.", b: "Day 1, after importing 64 people from Google. The left panel has People and a quiet New list. Each row is a face, a name and one line: a birthday that's near, a role or a city. Coming up shows only because something is near (a reminder, and birthdays a week ahead). Mara's card shows only what's filled in; Add details offers the rest. No labels, companies, stages, owners, columns or locks.", c: "Add details lists what Mara's card doesn't have yet. Works at, Keep in touch and Linked people are the first doors into the deeper parts; nothing else on screen changes until one is used.", d: "Week 3. Ada added Eirik and typed where he works, so Halden got a page and Companies joined the left panel. New list offers stages: with them, Clients becomes a board; without them it's a group, like Holiday cards. Nothing asks who can see it, because Ada works alone.", e: "Day 90, the same screen grown. Ada's workspace is now Fieldwork Studio with three teammates, so sharing and the locks appeared. Companies, two lists with stages, two plain lists and two saved views are there because she made them. The list has columns because there's something to put in them. Coming up shows the top four of nine; See all opens the full list (frame 5)." } },
};

/* Long names: swap a few names while that state is on. */
const ORIG = { eirik: PPL.eirik.n, sofie: PPL.sofie.n, ingrid: PPL.ingrid.n, halden: CO.halden.n };
const WS0 = { ...WS };
function ctx() {
  const long = S.hard === "long";
  PPL.eirik.n = long ? "Eirik Alexander Dahl-Sørensen" : ORIG.eirik;
  PPL.sofie.n = long ? "Sofie Margrethe Lund Christiansen" : ORIG.sofie;
  PPL.ingrid.n = long ? "Ingrid Sæther-Haugland von Krogh" : ORIG.ingrid;
  CO.halden.n = long ? "Halden Arkitektur og Merkevare AS" : ORIG.halden;
  const c = { hard: S.hard, narrow: S.hard === "narrow", forceRight: true, f: S.f, v: S.v };
  if (S.f === 4) c.pipe = S.v === "b" ? "deals" : S.v === "c" ? "stage" : "lists";
  if (S.f === 6 && S.v === "b") c.solo = true;
  if (S.f === 10) c.module = S.v === "a" ? "Email" : S.v === "b" ? "Calendar" : "Home";
  if ((S.f === 1 || S.f === 12) && S.v === "d") { c.selecting = true; c.picked = ["lars", "ingrid", "ana"]; }
  const alone = (S.f === 11 && S.v !== "e") || (S.f === 12 && (S.v === "a" || S.v === "e"));
  WS.name = alone ? "Ada Lind" : WS0.name; WS.mark = alone ? "A" : WS0.mark;
  if (S.f === 13 && T13.vk !== S.vk) { t13init(S.v); T13.vk = S.vk; }
  if (S.f === 13 && T13.solo) { WS.name = "Ada Lind"; WS.mark = "A"; }
  if (S.f === 13 && T13.big && T13.centre === "people") { c.selecting = true; c.picked = IMP_PICK; c.solo13 = true; }
  if (S.f === 11) c.stage = S.v === "a" ? "new" : S.v === "d" ? "w3" : S.v === "e" ? "d90" : "d1";
  return c;
}

/* ── Frame 1: People ── */
function peopleList(c, pre = "") {
  const hard = listHard(c, "people"); if (hard) return chead("People", c.hard === "empty" ? "" : COUNTS.people) + hard;
  const work = ["eirik", "sofie", "ana", "lars", "ingrid", "ola", "nina", "johan"], pers = ["mara", "kasia", "ben", "ruth"];
  if (!S.sel && c.v === "a") S.sel = "eirik";
  if (!S.sel && c.selecting) S.sel = "lars";
  const grp = (name, ks) => `<div class="grp"><div class="grp-h">${name} <span class="n num">${ks.length === 8 ? 371 : 41}</span></div>${ks.map((k) => personRow(k, c)).join("")}</div>`;
  return chead("People", COUNTS.people) + `<div class="cbody">${pre}${colHdr()}${grp("Work", work)}${grp("Personal", pers)}</div>`;
}
function oldLeft() {
  const rows = ["ben", "eirik", "ingrid", "kasia", "lars", "mara"].map((k) => `<button class="oldrow" ${k === "eirik" ? "data-selected" : ""}><span>${esc(PPL[k].n)}</span><span class="s">${esc(PPL[k].email || PPL[k].title)}</span></button>`);
  return `<aside class="panel lp" aria-label="Contacts"><div class="toolbar"><div class="seg"><button class="on">People 412</button><button>Companies 38</button></div><span class="grow"></span><button class="btn icon" aria-label="Import">${ic("upload", "xs")}</button><button class="btn icon" aria-label="New contact">${ic("plus", "xs")}</button></div><div class="toolbar"><div class="search">${ic("search", "xs")}<span class="t3">Search contacts</span></div></div><div class="toolbar"><button class="btn">Status ${ic("down", "xs")}</button><button class="btn">Tag ${ic("down", "xs")}</button><span class="grow"></span><button class="btn">A to Z</button></div><div class="line"><span class="sm">3 possible duplicates: review</span></div><div class="rail" style="padding-top:0"><div class="oldhdr">★ FAVORITES</div>${rows[1]}<div class="oldhdr">B</div>${rows[0]}<div class="oldhdr">E</div>${rows[1]}<div class="oldhdr">I</div>${rows[2]}<div class="oldhdr">K</div>${rows[3]}<div class="oldhdr">L</div>${rows[4]}<div class="oldhdr">M</div>${rows[5]}</div></aside>`;
}
function oldPage() {
  return `<div class="page" style="padding-top:var(--pad-x)"><div class="phead"><span class="ava xl ghost" data-i="ED"></span><div class="pname">Eirik Dahl</div><div class="psub"><span class="badge2">Halden</span><span class="badge2">Active</span><button class="btn">Edit</button><button class="btn icon">${ic("more", "xs")}</button></div></div><div class="pacts"><button class="btn">Email</button><button class="btn">${ic("cal", "xs")}Add task</button><button class="btn">Note</button><button class="btn">Link</button></div><div class="facts"><span>Last touch 2026-12-08</span></div><div class="oldsec"><b>Details</b><span>eirik@halden.no</span><span>+47 912 44 018</span><span class="s">Head of Brand</span></div>${[["Tasks", "1 open"], ["Notes", "No notes yet"], ["Emails", "Fills automatically when Email syncs"], ["Events", "No events yet"], ["Payments", "Payments land here when Finance ships"]].map(([t, s]) => `<div class="oldsec"><b>${t}</b><span class="s">${s}</span></div>`).join("")}</div>`;
}

/* ── Frame 3: Company ── */
function companyPage(k) {
  const co = CO[k];
  const lead = co.kind === "Lead";
  const ppl = Object.keys(PPL).filter((p) => PPL[p].co === k);
  let h = `<div class="crumb"><button class="back">${ic("left", "xs")}Companies</button></div><div class="page">`;
  h += `<div class="phead">${ava(k, "xl")}<div class="pname">${esc(co.n)}</div><div class="psub"><span>${esc(co.dom)}</span>${lbl(co.kind)}<span class="only">${ava(co.owner, "md")}<span>Owner: ${esc(TEAM[co.owner][0])}</span></span></div></div>`;
  h += `<div class="pacts"><button class="btn">${ic("mail", "xs")}Write</button><button class="btn">${ic("pen", "xs")}Add a line</button><button class="btn">${ic("task", "xs")}Next step</button>${lead ? "" : `<button class="btn">${ic("folder", "xs")}New project</button>`}<button class="btn icon" aria-label="More">${ic("more", "xs")}</button></div>`;
  h += lead
    ? `<div class="card2"><div class="sect-h">Needs you</div><div class="nstep">${ic("board", "xs")}<span class="grow">Fjordline booking flow redesign has no next step</span><span class="t2 sm">Qualified, 9 days</span><button class="btn">Add next step</button></div></div>`
    : `<div class="card2"><div class="sect-h">Needs you</div><div class="nstep">${ic("task", "xs")}<span class="grow">Send revised SOW</span><span class="late sm">Today</span>${ava("ada", "md")}</div><div class="nstep">${ic("clock", "xs")}<span class="grow">Waiting on them: homepage feedback</span><span class="t2 sm">since Thu</span></div></div>`;
  h += `<div class="card2"><div class="sect-h">People <span class="t3 num">${co.ppl}</span><button class="btn icon" aria-label="Add a person">${ic("plus", "xs")}</button></div>${ppl.map((p) => `<button class="trow">${ava(p)}<span class="tx"><span>${esc(PPL[p].n)}</span><span class="s">${esc(PPL[p].title)}</span></span><span class="rmeta">Last talked ${esc(ago(PPL[p].last[2]))}</span></button>`).join("")}${lead ? "" : `<button class="trow">${avaI("MK", "gray")}<span class="tx"><span>Martin Krog</span><span class="s">Finance</span></span><span class="rmeta">Last talked Oct 2</span></button>`}</div>`;
  if (!lead) h += `<div class="card2"><div class="sect-h">Open work</div><button class="trow">${ic("folder", "xs")}<span class="tx"><span>Halden website</span><span class="s">On track, next due Fri, 14 open tasks</span></span><span class="rmeta">46 h this month</span></button><button class="trow">${ic("folder", "xs")}<span class="tx"><span>Halden brand guide</span><span class="s">Wrapping up, 2 open tasks</span></span><span class="rmeta">12 h this month</span></button><div class="nstep"><span class="t2 sm">Waiting on them: 2 tasks. Waiting on us: 5 tasks. Client page: 2 people have access.</span></div></div>`;
  h += `<div class="card2"><div class="sect-h">Sales</div>${DEALS.filter((d) => d.co === k).map((d) => `<button class="trow">${ic("board", "xs")}<span class="tx"><span>${esc(d.t)}</span><span class="s">${esc(STAGES.find((s) => s[0] === d.st)[1])}, closes ${esc(d.close)}</span></span><span class="rmeta num">${eur(d.val)}</span></button>`).join("")}</div>`;
  h += `<div class="fchips">${["All", "Lines", "Mail", "Meetings", "Tasks", "Notes", "Chat"].map((n, i) => `<button class="chip" aria-pressed="${i === 0}">${n}</button>`).join("")}</div>`;
  h += lead ? timeline([["This month", [["mail", "Re: Booking flow, first thoughts", "Tom and Lars, 3 messages", "Nov 29"], ["meet", "Intro call", "Tom with Lars, via Lars Holm", "Nov 24"], ["line", "Inbound from the website form. Budget around €40k.", "Tom, a line", "Nov 21", "tom"]]]]) : timeline([["Today", [["line", "Called Eirik: they want the revised quote by Friday, and the darker green is a yes.", "Tom, via Eirik Dahl", "11:40 AM", "tom"], ["mail", "Re: Logotype files and the final colour", "You and Eirik, via Eirik Dahl", "9:12 AM"]]], ["This week", [["meet", "Halden brand review", "Today 10:15 AM, via Sofie Lund", "Today"], ["task", "Homepage feedback round", "Waiting on Halden, via Halden website", "Thu"]]]]);
  return h + `</div>`;
}
function companyDetails(k) {
  const co = CO[k];
  return `<div class="props">${prop("Website", esc(co.dom))}${prop("Labels", lbl(co.kind))}${prop("Owner", `${esc(TEAM[co.owner][0])}`)}${prop("City", esc(co.city))}${co.since ? prop("Client since", esc(co.since)) : ""}${prop("Last talked", co.kind === "Lead" ? "9 days ago" : "Today", co.kind === "Lead" ? "Tom, by email" : "Tom, a call with Eirik")}${co.kind === "Lead" ? prop("Met", "Website form", "Lead source") : prop("Hours", "58 h this month", "From Tasks, both projects")}</div>`;
}

/* ── Frame 4: pipelines and lists ── */
function board(c) {
  const v = c.v;
  if (v === "d") return plainList(c);
  if (v === "c") return stageBoard(c);
  const deals = v === "b";
  const open = DEALS.filter((d) => d.st !== "won" && d.st !== "lost");
  const sum = open.reduce((a, d) => a + d.val, 0);
  const cols = STAGES.filter((s) => s[0] !== "lost");
  const extra = deals ? `<span class="t2 sm num">${eur(sum)} open, ${eur(Math.round(open.reduce((a, d) => a + d.val * STAGES.find((s) => s[0] === d.st)[2] / 100, 0)))} weighted</span>` : `<span class="t2 sm num">${eur(sum)} open</span><button class="btn">${ic("users", "xs")}Shared</button>`;
  let h = chead(deals ? "Deals" : "Sales", "", extra);
  if (c.hard === "empty") return h + `<div class="empty-st"><h4>Sales has no entries yet</h4><span>Add a company or a person to a stage. Each entry can carry a value, a close date and a next step.</span><button class="btn secondary">${ic("plus", "xs")}Add an entry</button></div>`;
  const hard = listHard(c, "board"); if (hard) return h + hard;
  h += `<div class="board">`;
  for (const [key, name, pct] of cols) {
    const items = DEALS.filter((d) => d.st === key && (deals || d.id !== "d5"));
    const won = key === "won";
    const kilnWon = won && !deals;
    h += `<div class="bcol${won ? " closed" : ""}"><div class="bcol-h">${esc(name)} <span class="n num">${items.length + (kilnWon ? 1 : 0)}</span>${deals && !won ? `<span class="n num">${pct}%</span>` : ""}<span class="sum num">${items.length ? eur(items.reduce((a, d) => a + d.val, 0) + (kilnWon ? 9000 : 0)) : ""}</span></div>`;
    for (const d of items) h += dealCard(d, deals);
    if (kilnWon) h += dealCard({ id: "d5w", t: "Kiln seasonal packaging", co: "kiln", st: "won", val: 9000, owner: "jonas", next: ["Won just now", ""], age: 0, close: "today" }, false, true);
    h += `<button class="addcard">${ic("plus", "xs")}Add</button></div>`;
  }
  h += `<div class="bcol closed lost"><div class="bcol-h">Lost <span class="n num">3</span></div><button class="addcard">Show</button></div></div>`;
  return h;
}
function dealCard(d, deals, justWon) {
  const sel = S.sel === d.id ? " data-selected" : "";
  const nx = d.next[0] && !/^No next/.test(d.next[0]) ? `<span class="nx">${ic("task", "xs")}${esc(d.next[0])}${d.next[1] ? `, ${esc(d.next[1].replace("Overdue ", "").replace(/^(\d+ \w+)$/, "$1 late"))}` : ""}</span>` : `<span class="nx none">${ic("clock", "xs")}No next step</span>`;
  return `<button class="bcard" data-id="${d.id}"${sel}><span class="bt">${esc(d.t)}</span><span class="bm">${ava(d.co, "md")}<span>${esc(CO[d.co].n)}</span><span class="grow"></span><span class="num">${eur(d.val)}</span></span>${justWon ? `<span class="nx">${ic("check", "xs")}Won just now</span>` : nx}<span class="bm"><span>${d.age ? `${d.age} days in ${esc(STAGES.find((s) => s[0] === d.st)[1])}` : d.st === "won" ? `Won ${esc(d.close)}` : "New"}</span><span class="grow"></span>${deals ? `<span>Closes ${esc(d.close)}</span>` : ""}${ava(d.owner, "md")}</span></button>`;
}
function stageBoard(c) {
  const cols = [["Lead", ["harbour", "kiln"]], ["Talking", ["fjordline"]], ["Proposal", []], ["Client", ["halden", "nordlys"]]];
  let h = chead("Pipeline", "", `<span class="t2 sm">Companies by stage</span>`) + `<div class="board">`;
  const pitch = { harbour: ["Pitch: Harbour Bank app", "Project in Tasks, 4 tasks"], fjordline: ["Pitch: booking flow", "Project in Tasks, 2 tasks"], halden: ["Pitch: 2027 retainer", "Project in Tasks, 1 task"], kiln: ["", ""], nordlys: ["", ""] };
  for (const [name, ks] of cols) {
    h += `<div class="bcol"><div class="bcol-h">${name} <span class="n num">${ks.length}</span></div>`;
    for (const k of ks) h += `<button class="bcard"><span class="bm">${ava(k, "md")}<span class="bt" style="color:var(--foreground)">${esc(CO[k].n)}</span><span class="grow"></span>${ava(CO[k].owner, "md")}</span>${pitch[k][0] ? `<span class="nx">${ic("folder", "xs")}${esc(pitch[k][0])}</span><span class="bm"><span>${esc(pitch[k][1])}</span></span>` : `<span class="nx none">${ic("folder", "xs")}No pitch project</span>`}${k === "halden" ? `<span class="nx">${ic("folder", "xs")}Halden website, in delivery</span>` : ""}</button>`;
    h += `<button class="addcard">${ic("plus", "xs")}Add</button></div>`;
  }
  return h + `</div>`;
}
function plainList(c) {
  const ks = ["mara", "kasia", "ben", "ola", "johan", "nina"];
  let h = chead("Holiday cards", 41, `${only()}<button class="btn">${ic("mail", "xs")}Write to all</button><button class="btn">${ic("board", "xs")}Add stages</button>`);
  const hard = listHard(c, "people"); if (hard) return h + hard;
  return h + `<div class="cbody"><div class="crow chdr" aria-hidden="true"><span>Name</span><span>Labels</span><span class="c-co">Address</span><span>Last talked</span><span>Added</span></div>${ks.map((k) => `<button class="crow" data-id="${k}"${S.sel === k ? " data-selected" : ""}><span>${ava(k)}<span class="nm">${esc(PPL[k].n)}</span></span><span>${lbls(k)}</span><span class="c-co t2">${esc(PPL[k].city || "No address")}</span><span class="t2 num">${lastTxt(k)}</span><span class="t2">Nov 30</span></button>`).join("")}</div>`;
}
function entryPanel(id) {
  const d = DEALS.find((x) => x.id === id) || (id === "d5w" ? { ...DEALS[4], st: "won", age: 0, next: ["", ""] } : DEALS[2]);
  const st = STAGES.find((s) => s[0] === d.st);
  return `<div class="dtitle" style="padding:0">${esc(d.t)}</div><div class="psub" style="display:flex;gap:0.375rem;align-items:center">${ava(d.co, "md")}<span>${esc(CO[d.co].n)}</span>${lbl(CO[d.co].kind)}</div><div class="props">${prop("Stage", esc(st[1]), `${d.age} days in this stage`)}${prop("Value", eur(d.val))}${prop("Closes", esc(d.close))}${prop("Owner", esc(TEAM[d.owner][0]))}${prop("People", d.who.map((w) => esc(PPL[w].n)).join(", "))}${prop("Next step", d.next[0] ? esc(d.next[0]) : "None", d.next[1] ? esc(d.next[1]) : "")}</div><div class="sect"><div class="sect-h">Stage history</div>${timeline([["", [["entry", "Moved to Negotiation", "By Ada", "Mon"], ["entry", "Moved to Proposal", "By Ada, sent SOW v1", "Nov 26"], ["entry", "Added to Sales", "From a booking: Intro call", "Nov 12"]]]])}</div>`;
}

/* ── Frame 5: Needs you ── */
const NY = [
  ["Next steps due", [["ingrid", "Follow up on the pitch", "Harbour Bank, 2 days late", "task"], ["eirik", "Send logotype files", "Halden, due Fri", "task"]]],
  ["No next step", [["lars", "Fjordline booking flow redesign", "Qualified for 9 days, nothing planned", "board"]]],
  ["Quiet clients", [["ana", "Nordlys", "Nobody has talked to them in 23 days, no next step", "building"]]],
  ["Reach out", [["ola", "Ola Brekke", "Every 3 months, last talked Oct 5", "repeat"], ["ben", "Ben Okafor", "Every 2 months, last talked in August", "repeat"]]],
  ["Dates", [["mara", "Mara's birthday", "Mon Dec 14, in 6 days", "gift"]]],
  ["To review", [["_jakob", "jakob@harbourbank.no", "You wrote to him 6 times this month. Add as contact?", "plus"], ["_dupe", "Eirik Dahl and E. Dahl", "Possible duplicate: same phone number", "merge"], ["_siri", "Siri Moe booked Intro call", "New from your booking page, Thu", "booking"]]],
];
function needsYou(c, solo) {
  const hard = listHard(c, "needs"); if (hard) return chead("Needs you", "") + hard;
  const groups = solo ? NY.filter(([g]) => ["Reach out", "Dates"].includes(g)) : NY;
  if (!S.sel) S.sel = "ingrid";
  let h = chead("Needs you", "", `<button class="btn secondary">Review ${kbd("R")}</button>`) + `<div class="cbody">`;
  for (const [g, items] of groups) {
    h += `<div class="grp"><div class="grp-h">${esc(g)} <span class="n num">${items.length}</span></div>`;
    for (const [k, t, s, icn] of items) {
      const who = PPL[k] ? ava(k) : `<span class="ava ghost" data-i="${k === "_dupe" ? "2" : "?"}"></span>`;
      const acts = g === "To review" ? (k === "_dupe" ? `<button class="btn">Merge</button><button class="btn">Not the same</button>` : `<button class="btn">Add</button><button class="btn">Dismiss</button>`) : `<button class="btn">Write</button><button class="btn">Line</button><button class="btn">Snooze</button>`;
      h += `<div role="button" tabindex="-1" class="nyrow" data-id="${k}"${S.sel === k ? " data-selected" : ""}>${who}<span class="tx"><span>${ic(icn, "xs")} ${esc(t)}</span><span class="s">${esc(s)}</span></span><span class="acts">${acts}</span></div>`;
    }
    h += `</div>`;
  }
  return h + `</div>`;
}
function reviewCard() {
  const k = "ola";
  return chead("Review", "", `<span class="t2 sm num">3 of 9</span>`) + `<div class="cbody"><div class="rv">${personHead(k)}<div class="why">${ic("repeat", "xs")} You keep in touch with Ola every 3 months. You last talked on Oct 5, by email.</div>${nextTime(k, false)}<div class="card2"><div class="sect-h">Lately</div>${timeline([["", [["mail", "Re: Spring packaging, maybe?", "Ola to you", "Oct 5"], ["line", "Second shop opens in March, Grünerløkka.", "You, a line, Only you", "Sep 12", "ada", true]]]])}</div><div class="cmpz">${ic("pen", "xs")}<span class="grow">Add a line about Ola</span><button class="btn">${ic("lock", "xs")}Only you</button></div></div></div>`;
}

/* ── Frame 6: personal ── */
const TL_M = [
  ["This week", [["event", "Lunch at Fuglen", "With Mara, Sun 12:30 PM", "Sun"], ["line", "She's moving the studio to Grünerløkka in January.", "You, a line", "Sun", "ada"]]],
  ["November", [["chat", "Mara: photos from the zine fair", "Direct message, 8 photos", "Nov 22"], ["mail", "Re: Zoe's drawing for the card", "Mara to you", "Nov 3"]]],
];
function personalPage(k, c) {
  const p = PPL[k];
  let h = `<div class="crumb"><button class="back">${ic("left", "xs")}People</button></div><div class="page">`;
  h += personHead(k, { solo: c.solo });
  h += `<div class="pacts"><button class="btn">${ic("mail", "xs")}Write ${kbd("W")}</button><button class="btn">${ic("pen", "xs")}Add a line ${kbd("L")}</button><button class="btn">${ic("task", "xs")}Remind me ${kbd("N")}</button><button class="btn icon" aria-label="More">${ic("more", "xs")}</button></div>`;
  h += `<div class="card2"><div class="sect-h">Coming up</div><div class="nstep">${ic("gift", "xs")}<span class="grow">Birthday, turns 34</span><span class="t2 sm">Mon Dec 14, in 6 days</span></div><div class="nstep">${ic("repeat", "xs")}<span class="grow">Keep in touch every 3 weeks</span><span class="t2 sm">Talked Sun, next around Dec 27</span></div></div>`;
  h += nextTime(k, false);
  h += `<div class="card2"><div class="sect-h">Knows<button class="btn icon" aria-label="Link a person">${ic("plus", "xs")}</button></div>${KNOWS[k].map(([n, r, i, hue]) => `<button class="trow">${avaI(i, hue)}<span class="tx"><span>${esc(n)}</span><span class="s">${esc(r)}</span></span></button>`).join("")}</div>`;
  h += `<div class="cmpz">${ic("pen", "xs")}<span class="grow">Add a line about Mara</span><button class="btn">Add ${kbd("↵")}</button></div>`;
  h += timeline(TL_M);
  return h + `</div>`;
}
function soloList(c) {
  const ks = ["mara", "kasia", "ben", "ola", "ruth"];
  if (!S.sel) S.sel = "mara";
  const hard = listHard(c, "people"); if (hard) return chead("People", "") + hard;
  return chead("People", 86) + `<div class="cbody"><div class="crow chdr" aria-hidden="true"><span>Name</span><span>Labels</span><span class="c-co">Lives in</span><span>Last talked</span><span>Coming up</span></div>${ks.map((k) => `<button class="crow" data-id="${k}"${S.sel === k ? " data-selected" : ""}><span>${ava(k)}<span class="nm">${esc(PPL[k].n)}</span></span><span>${lbls(k)}</span><span class="c-co t2">${esc(PPL[k].city || "")}</span><span class="t2 num">${lastTxt(k)}</span><span class="sm">${nextTxt(k)}</span></button>`).join("")}</div>`;
}
function olaPage(c) {
  const tl = [["October", [["mail", "Re: Spring packaging, maybe?", "Ola to you", "Oct 5"]]], ["September", [["line", "Second shop opens in March. Hanne is expecting in April.", "You, a line", "Sep 12", "ada", true], ["event", "Dinner at Ola and Hanne's", "Personal calendar", "Sep 6", null, true]]]];
  return personPage("ola", { tl, from: "People", priv: true });
}

/* ── Frame 7: add and capture ── */
function captureBox() {
  const pr = (k, v, s = "") => `<div class="pr"><span class="k">${k}</span><span>${v}</span><span class="t3 xs">${s}</span></div>`;
  return `<div class="scrim"></div><div class="capture" role="dialog" aria-label="Quick capture"><div class="cap-head"><div class="seg" role="tablist" aria-label="Capture as">${[["Task", "⌘1"], ["Note", "⌘2"], ["Contact", "⌘3"], ["Event", "⌘4"]].map(([n, k]) => `<button role="tab" class="${n === "Contact" ? "on" : ""}" aria-selected="${n === "Contact"}">${n} ${kbd(k)}</button>`).join("")}</div></div><div class="cmp-line" role="textbox" aria-label="Contact">Siri Moe, Head of Marketing at Fjordline, siri.moe@fjordline.com, met at Oslo Design Week<span class="caret" aria-hidden="true"></span></div><div class="parse">${pr("Name", "Siri Moe")}${pr("Role", "Head of Marketing")}${pr("Company", `${ava("fjordline", "md")} Fjordline Ferries`, "Found from the domain")}${pr("Email", "siri.moe@fjordline.com", "Work")}${pr("Met", "Oslo Design Week", "Dec 8")}${pr("Labels", lbl("Lead"), "Fjordline is a Lead")}${pr("Seen by", `${ic("users", "xs")} ${esc(WS.name)}`, "Work contacts are shared")}</div><div class="note2">Siri booked an Intro call on Thu from your booking page. Saving links the booking to her.</div><div class="actrow" style="padding:0"><button class="btn primary">Add contact ${kbd("↵")}</button><button class="btn">Add and open ${kbd("⌘↵")}</button><span class="grow"></span><button class="btn">Cancel ${kbd("esc")}</button></div></div>`;
}
function suggestions() {
  const rows = [["JS", "gray", "Jakob Strand", "jakob@harbourbank.no", "You wrote 6 times this month and he replied to 4. Harbour Bank is a Lead.", "Lead"], ["AR", "violet", "Anne Rønning", "anne@nordlys.io", "In 3 meetings with Nordlys since November.", "Client"], ["PT", "teal", "Petter Tveit", "petter.tveit@gmail.com", "You wrote 3 times in November.", ""], ["LE", "amber", "Lise Eng", "lise@trykk.no", "Copied on 5 threads with Nina Vik.", "Supplier"]];
  let h = chead("People you talk to", "", `<span class="t2 sm">Not in Contacts yet</span>`) + `<div class="cbody">`;
  h += rows.map(([i, hue, n, e, why, l], x) => `<div role="button" tabindex="-1" class="nyrow"${x === 0 ? " data-selected" : ""}>${avaI(i, hue)}<span class="tx"><span>${esc(n)} <span class="t3">${esc(e)}</span></span><span class="s">${esc(why)}</span></span><span class="acts" style="opacity:1">${l ? lbl(l) : ""}<button class="btn">Add</button><button class="btn">Not a contact</button></span></div>`).join("");
  return h + `<div class="line" style="margin-top:var(--pad-y)"><span class="t3 xs">Never suggested: newsletters, receipts, no-reply senders, and anyone you've only received mail from. Your Mail on this computer knows 1,834 addresses for matching; they stay out of Contacts, and only you see these suggestions.</span></div></div>`;
}
function mailReader(o = {}) {
  const from = o.unknown ? ["JS", "gray", "Jakob Strand", "jakob@harbourbank.no"] : ["ED", "teal", "Eirik Dahl", "eirik@halden.no"];
  const subj = o.unknown ? "Re: App pitch, a few questions from our side" : "Re: Logotype files and the final colour";
  return `<div class="chead"><button class="back">${ic("left", "xs")}Inbox</button><span class="grow"></span><button class="btn">${ic("task", "xs")}Task</button><button class="btn">${ic("link", "xs")}Link</button><button class="btn icon">${ic("more", "xs")}</button></div><div class="mailr"><div class="ch-t">${esc(subj)}</div><div class="msg"><div class="mh">${avaI(from[0], from[1], "lg")}<span class="tx"><b>${esc(from[2])}</b> <span class="t3 xs">${esc(from[3])}</span></span><span class="grow"></span><span class="t3 xs">9:12 AM</span></div><div>${o.unknown ? "Hi Ada, Ingrid forwarded your pitch. Before we meet again, could you share how you'd phase the app work? We'd like to start with the savings flow. Best, Jakob" : "Hi Ada, the darker green works for us. Could you send the logotype files by Friday so the print shop can start? Thanks, Eirik"}</div></div></div>`;
}
function mailPersonView(k, unknown) {
  if (unknown) return `<div class="phead">${avaI("JS", "gray", "xl")}<div class="pname">Jakob Strand</div><div class="psub"><span>jakob@harbourbank.no</span></div></div><div class="card2"><div class="nstep"><span class="t2 grow">Not in your contacts. Harbour Bank is a Lead, and you've written to Jakob 6 times this month.</span></div><div class="nstep"><button class="btn primary">${ic("plus", "xs")}Add as contact</button><button class="btn">Not a contact</button></div></div><div class="sect"><div class="sect-h">Harbour Bank</div>${prop("Label", lbl("Lead"))}${prop("Sales", "Harbour Bank app pitch", "Proposal, €64,000")}${prop("Owner", "Ada Lind")}</div>`;
  return personDetails(k, { head: true }) + `<div class="sect"><div class="sect-h">Open work with Eirik <span class="t3 num">3</span></div>${timeline([["", [["task", "Send logotype files", "Due Fri", ""], ["task", "Homepage feedback round", "Waiting on Halden", ""]]]])}</div><button class="btn" style="align-self:flex-start">Open in Contacts</button>`;
}

/* ── Frame 8: import and merge ── */
function importDlg() {
  const chk = (on, t, s, n) => `<div class="chk"><span class="cb2${on ? " on" : ""}"></span><span class="grow">${esc(t)}${s ? ` <span class="t3 xs">${esc(s)}</span>` : ""}</span><span class="t2 num xs">${n}</span></div>`;
  return `<div class="scrim"></div><div class="dlg" role="dialog" aria-label="Import contacts"><div class="dlg-h">Import contacts<span class="grow"></span><button class="btn icon" aria-label="Close">${ic("x")}</button></div><div class="seg"><button class="on">Google Contacts</button><button>CSV file</button><button>vCard (Apple Contacts)</button></div><div class="t2 sm">From ada.lind@gmail.com. Pick the labels to bring in.</div><div>${chk(true, "Family", "", 12)}${chk(true, "Close friends", "", 18)}${chk(true, "Clients", "", 40)}${chk(false, "Other contacts", "people you only emailed", "1,834")}</div><div class="card2" style="margin:0"><div class="sect-h">What happens</div><div class="nstep"><span class="grow">52 new people</span><span class="t2 xs">Family and Close friends start as Only you</span></div><div class="nstep"><span class="grow">14 match people you have</span><span class="t2 xs">Merged: new phone numbers and birthdays are added, nothing is overwritten</span></div><div class="nstep"><span class="grow">4 look doubled</span><span class="t2 xs">They go to To review, not straight in</span></div></div><div class="note2">Nothing is ever written back to Google. You can undo the whole import from the toast for 10 minutes.</div><div class="actrow" style="padding:0"><button class="btn primary">Import 70 people ${kbd("↵")}</button><span class="grow"></span><button class="btn">Cancel ${kbd("esc")}</button></div></div>`;
}
function mergeDlg() {
  const r = (k, a, b, on) => `<tr><td>${k}</td><td><span class="pick${on === 0 ? " on" : ""}"><span class="rdot"></span>${a}</span></td><td><span class="pick${on === 1 ? " on" : ""}"><span class="rdot"></span>${b}</span></td></tr>`;
  return `<div class="scrim"></div><div class="dlg" role="dialog" aria-label="Merge two people"><div class="dlg-h">Merge two people<span class="grow"></span><button class="btn icon" aria-label="Close">${ic("x")}</button></div><table class="ftab"><thead><tr><th></th><th>Keep</th><th>From booking, Nov 12</th></tr></thead><tbody>${r("Name", "Eirik Dahl", "E. Dahl", 0)}${r("Email", "eirik@halden.no", "e.dahl@gmail.com, kept as a second email", 0)}${r("Phone", "+47 912 44 018", "+47 912 44 018", 0)}${r("Company", "Halden", "None", 0)}${r("Photo", "Initials", "Photo from Google", 1)}${r("Linked", "14 items", "3 items: a booking, an event, a line", 0)}</tbody></table><div class="note2">Everything linked to E. Dahl moves to Eirik Dahl, and old links point to him. Undo right after, or restore E. Dahl from Deleted for 30 days.</div><div class="actrow" style="padding:0"><button class="btn primary">Merge ${kbd("↵")}</button><span class="grow"></span><button class="btn">Cancel ${kbd("esc")}</button></div></div>`;
}
function dupes() {
  const pairs = [["ED", "teal", "Eirik Dahl", "Halden, eirik@halden.no", "ED", "gray", "E. Dahl", "From a booking, e.dahl@gmail.com", "Same phone number"], ["KL", "blue", "Kasia Lind", "kasia.lind@gmail.com", "KL", "gray", "Katarzyna Lind", "From Google import, same address", "Same email address"], ["MK", "gray", "Martin Krog", "Halden, Finance", "MK", "gray", "Martin Krogh", "halden.no, from Mail", "Similar name, same company"]];
  let h = chead("Possible duplicates", 3) + `<div class="cbody">`;
  h += pairs.map(([i1, h1, n1, s1, i2, h2, n2, s2, why], x) => `<div class="grp"><div class="grp-h">${esc(why)}</div><div role="button" tabindex="-1" class="nyrow"${x === 0 ? " data-selected" : ""}>${avaI(i1, h1)}<span class="tx"><span>${esc(n1)}</span><span class="s">${esc(s1)}</span></span><span></span></div><div role="button" tabindex="-1" class="nyrow">${avaI(i2, h2)}<span class="tx"><span>${esc(n2)}</span><span class="s">${esc(s2)}</span></span><span class="acts" style="opacity:1"><button class="btn secondary">Merge</button><button class="btn">Not the same person</button></span></div></div>`).join("");
  return h + `</div>`;
}

/* ── Frame 9: sharing ── */
const TL_TOM = [
  ["Today", [
    ["line", "Called Eirik: they want the revised quote by Friday, and the darker green is a yes.", "You, a line", "11:40 AM", "tom"],
    ["mail", "Re: Logotype files and the final colour", "Ada and Eirik, 4 messages. Only the subject is shared", "9:12 AM"],
  ]],
  ["This week", [["task", "Send logotype files", "Next step, due Fri, Ada", "Mon"], ["meet", "Halden kickoff", "With Sofie, Ada and you", "Mon"], ["chat", "You in #halden: Eirik wants the darker green", "3 replies", "Mon"]]],
];
function shareAnch() {
  return `<div class="anch" style="top:8.5rem;left:calc(var(--width-sidebar) + 14rem)" role="dialog" aria-label="Who can see Eirik"><b>Who can see Eirik</b><div class="optc on"><span class="rdot"></span><span class="tx"><span>${esc(WS.name)}</span><span class="t2 xs">Everyone in the workspace. Work contacts start here.</span></span></div><div class="optc"><span class="rdot"></span><span class="tx"><span>Only you</span><span class="t2 xs">Teammates don't see him in lists, search or on shared work.</span></span></div><div class="note2">Lines and notes you mark Only you stay yours either way. Mail shows teammates who, when and the subject; you share a thread's body from Mail.</div></div>`;
}
function settingsDlg() {
  return `<div class="scrim"></div><div class="setdlg" role="dialog" aria-label="Settings"><nav class="set-nav">${["Account", "Appearance", "Time & region", "Notifications", "Calendar", "Mail", "Contacts", "Integrations", "Keyboard"].map((n) => `<button class="${n === "Contacts" ? "on" : ""}">${n}</button>`).join("")}</nav><div class="set-b"><div class="set-h">Contacts<span class="grow"></span><button class="btn icon" aria-label="Close">${ic("x")}</button></div><div class="sect"><div class="sect-h">Who sees new contacts</div>${prop("Work contacts", `${esc(WS.name)}`, "Client, Lead, Partner, Supplier, Investor, and anyone with a company")}${prop("Personal contacts", "Only you", "Friend, Family")}${prop("Mail with a shared contact", "Who, when and the subject", "The body only when you share the thread")}</div><div class="sect"><div class="sect-h">Labels</div>${prop("Work", ["Client", "Lead", "Partner", "Supplier", "Investor"].map(lbl).join(" "))}${prop("Personal", ["Friend", "Family"].map(lbl).join(" "))}</div><div class="sect"><div class="sect-h">Agents (MCP)</div>${prop("Can read", "Work contacts you can see", "Personal contacts are off. Turn them on per connector.")}${prop("Changes", "Signed and undoable", "Shown on the timeline as “via Claude”")}</div></div></div>`;
}

/* ── Frame 10: elsewhere ── */
function calPrep() {
  const g = (k) => `<div class="card2" style="margin:0"><div class="nstep">${ava(k)}<span class="grow"><b>${esc(PPL[k].n)}</b> <span class="t2 xs">${esc(PPL[k].title)}</span></span><span class="t3 xs">Last talked ${esc(ago(PPL[k].last[2]))}</span></div>${(NEXTT[k] || []).map((t) => `<div class="nt" style="padding:0 var(--pad-x-sm)"><span class="tick"></span><span>${esc(t)}</span></div>`).join("")}<div class="nstep"><span class="t2 xs">Open work: ${k === "sofie" ? "2 tasks, 1 waiting on her" : "3 tasks, next due Fri"}. Your latest thread: ${k === "sofie" ? "Brand guide print run, Mon" : "Re: Logotype files, today"}</span></div></div>`;
  return `<div class="sect"><div class="sect-h">Before this meeting</div><div style="display:flex;flex-direction:column;gap:var(--pad-y-sm)">${g("sofie")}${g("eirik")}</div></div>`;
}
function calEvent() {
  return `<div class="chead"><button class="back">${ic("left", "xs")}Week</button></div><div class="page"><div class="dtitle">Halden brand review</div><div class="dsub">Today 10:15 to 11:15 AM, Halden office, Oslo</div><div class="facts"><span>${ava("sofie", "md")}<b>Sofie Lund</b></span><span>${ava("eirik", "md")}<b>Eirik Dahl</b></span><span>${ava("tom", "md")}<b>Tom Reyes</b></span><span>${ava("ada", "md")}<b>You</b></span></div><div class="oldsec"><b>Agenda</b><span class="s">Brand guide v3, print vendor, signage colours</span></div></div>`;
}
function homeWidgets() {
  const ptr = [["ingrid", "Follow up on the pitch", "2 days late"], ["ola", "Reach out, every 3 months", "Due now"], ["ana", "Nordlys has gone quiet", "23 days"], ["ben", "Reach out, every 2 months", "2 months late"]];
  const stg = [["Lead", 2, 33000], ["Qualified", 1, 38000], ["Proposal", 1, 64000], ["Negotiation", 1, 52000]];
  const mx = 64000;
  return `<div class="chead"><span class="ch-t">Home</span></div><div class="wgrid"><div class="wid"><div class="wh">${ic("contacts", "xs")}People to reach<span class="grow"></span><span class="t3 num xs">4</span></div>${ptr.map(([k, t, w]) => `<button class="trow">${ava(k)}<span class="tx"><span>${esc(PPL[k].n)}</span><span class="s">${esc(t)}</span></span><span class="rmeta">${esc(w)}</span></button>`).join("")}</div><div class="wid"><div class="wh">${ic("board", "xs")}Sales<span class="grow"></span><span class="t3 num xs">${eur(187000)} open</span></div>${stg.map(([n, ct, v]) => `<div class="stg"><span>${n} <span class="t3 num">${ct}</span></span><span class="bar"><i style="width:${Math.round((v / mx) * 100)}%"></i></span><span class="num">${eur(v)}</span></div>`).join("")}</div><div class="wid"><div class="wh">${ic("gift", "xs")}Dates</div>${[["mara", "Birthday", "Mon Dec 14"], ["kasia", "Birthday", "Sat Jan 9"], ["ben", "Birthday", "Mar 3"]].map(([k, t, w]) => `<button class="trow">${ava(k)}<span class="tx"><span>${esc(PPL[k].n)}</span><span class="s">${t}</span></span><span class="rmeta">${w}</span></button>`).join("")}</div><div class="wid"><div class="wh">${ic("building", "xs")}Clients</div>${[["halden", "Today", "Thu 2:00 PM", "16 open"], ["nordlys", "23 days ago", "None", "4 open"]].map(([k, l, m, t]) => `<button class="trow">${ava(k)}<span class="tx"><span>${esc(CO[k].n)}</span><span class="s">Last talked ${l}. Next meeting ${m}</span></span><span class="rmeta">${t}</span></button>`).join("")}</div></div>`;
}

/* ── Frame 11: simple first. Ada alone on Day 1 (imported from Google: no companies, labels or lists), then her studio on Day 90 ── */
Object.assign(TLIC, { imp: "upload", added: "plus" });
const D1 = {
  anna: { n: "Anna Berg", i: "AB", hue: "violet", hint: "Neighbour", title: "Neighbour", phone: "+47 924 18 330" },
  ben: { n: "Ben Okafor", i: "BO", hue: "teal", hint: "London", phone: "+44 7700 900 412", email: "ben.okafor@hey.com", city: "London", bday: "Mar 3, 1990" },
  solberg: { n: "Dr. Solberg", i: "DS", hue: "gray", hint: "Dentist", title: "Dentist", phone: "+47 22 56 10 40" },
  eirik: { n: "Eirik Dahl", i: "ED", hue: "teal", hint: "Halden", title: "Head of Brand", co: "Halden", phone: "+47 912 44 018", email: "eirik@halden.no", long: "Eirik Alexander Dahl-Sørensen" },
  erik: { n: "Erik Quist", i: "EQ", hue: "blue", hint: "Oslo", phone: "+47 917 66 201", city: "Oslo" },
  kasia: { n: "Kasia Lind", i: "KL", hue: "blue", hint: "Kraków", phone: "+48 601 220 118", email: "kasia.lind@gmail.com", city: "Kraków", bday: "Jan 9, 1994", long: "Katarzyna Lind-Wiśniewska" },
  mama: { n: "Mama", i: "M", hue: "amber", hint: "Birthday Sat Dec 12", soon: true, phone: "+48 602 114 905", city: "Kraków", bday: "Dec 12, 1961", up: ["gift", "Turns 65", "Sat Dec 12, in 4 days"] },
  mara: { n: "Mara Quist", i: "MQ", hue: "green", hint: "Birthday Mon Dec 14", soon: true, title: "Illustrator", phone: "+47 930 11 274", email: "mara@quist.studio", city: "Oslo", bday: "Dec 14, 1992", up: ["gift", "Turns 34", "Mon Dec 14, in 6 days"], long: "Mara Elisabeth Quist-Haugland" },
  ola: { n: "Ola Brekke", i: "OB", hue: "amber", hint: "Oslo", phone: "+47 455 77 120", city: "Oslo" },
  ruth: { n: "Ruth Tan", i: "RT", hue: "amber", hint: "Podcast host", title: "Podcast host", web: "ruthtan.fm" },
  sam: { n: "Sam Carter", i: "SC", hue: "violet", hint: "Book club", title: "Book club", phone: "+47 988 02 117" },
  tata: { n: "Tata", i: "T", hue: "blue", hint: "Kraków", phone: "+48 603 778 210", city: "Kraków", bday: "Jun 2, 1958" },
  tove: { n: "Tove Lie", i: "TL", hue: "green", hint: "Climbing, Thursdays", phone: "+47 951 30 662" },
};
const L1 = {
  mara: [["line", "Lunch on Sunday: she's moving the studio to Grünerløkka in January.", "You, a line", "Today", "ada"], ["imp", "Imported from Google Contacts", "With 63 others", "Today"]],
  ben: [["task", "Send Ben the photos", "Your reminder, Thu", "Thu"], ["imp", "Imported from Google Contacts", "With 63 others", "Today"]],
  eirik: [["line", "Met at the Halden pitch. He prefers calls to email.", "You, a line", "Mon", "ada"], ["added", "Added by you", "From his email signature", "Mon"]],
};
const d1n = (k) => (S.hard === "long" && D1[k].long ? D1[k].long : D1[k].n);
function srow(k) {
  const p = D1[k];
  return `<button class="srow" data-id="${k}"${S.sel === k ? " data-selected" : ""}>${avaI(p.i, p.hue)}<span class="nm">${esc(d1n(k))}</span><span class="hint">${p.soon ? ic("gift", "xs") : ""}${esc(p.hint)}</span></button>`;
}
/* Coming up: shown only when something is near. rows = [who, icon, title, sub, kind]. */
function comingUp(rows, o = {}) {
  const who = (k) => (o.d1 ? avaI(D1[k].i, D1[k].hue) : ava(k));
  const acts = (kind) => (kind === "task" ? `<button class="btn">Done</button><button class="btn">Snooze</button>` : `<button class="btn">Write</button><button class="btn">Snooze</button>`);
  return `<div class="cup"><div class="grp-h">Coming up${o.total ? ` <span class="n num">${o.total}</span>` : ""}</div>${rows.map(([k, icn, t, s, kind]) => `<div role="button" tabindex="-1" class="nyrow" data-id="cu:${k}"${S.sel === "cu:" + k ? " data-selected" : ""}>${who(k)}<span class="tx"><span>${ic(icn, "xs")} ${esc(t)}</span><span class="s">${esc(s)}</span></span><span class="acts">${acts(kind)}</span></div>`).join("")}${o.total ? `<button class="seeall">See all ${o.total}${ic("arrowR", "xs")}</button>` : ""}</div>`;
}
function dayOne(c) {
  const count = c.stage === "w3" ? 65 : 64;
  const hard = listHard(c, "people"); if (hard) return chead("People", c.hard === "empty" ? "" : count) + hard;
  if (c.stage === "new") return chead("People", "") + listHard({ hard: "empty" }, "people");
  if (!S.sel) S.sel = c.stage === "w3" ? "eirik" : "mara";
  const ks = Object.keys(D1).filter((k) => k !== "eirik" || c.stage === "w3").sort((a, b) => D1[a].n.localeCompare(D1[b].n));
  const groups = {};
  for (const k of ks) (groups[D1[k].n[0]] = groups[D1[k].n[0]] || []).push(k);
  const cu = comingUp([["ben", "clock", "Send Ben the photos", "Your reminder, Thu", "task"], ["mama", "gift", "Mama's birthday", "Sat Dec 12, in 4 days. She turns 65", "bday"], ["mara", "gift", "Mara's birthday", "Mon Dec 14, in 6 days. She turns 34", "bday"]], { d1: true });
  return chead("People", count) + `<div class="cbody">${cu}${Object.entries(groups).map(([L, g]) => `<div class="grp"><div class="grp-h">${L}</div>${g.map(srow).join("")}</div>`).join("")}</div>`;
}
function dayNinety(c) {
  if (!S.sel) S.sel = "eirik";
  const cu = comingUp([["ingrid", "task", "Follow up on the pitch", "Harbour Bank, 2 days late", "task"], ["eirik", "task", "Send logotype files", "Halden, due Fri", "task"], ["ola", "repeat", "Reach out to Ola", "Every 3 months, last talked Oct 5", "reach"], ["mara", "gift", "Mara's birthday", "Mon Dec 14, in 6 days", "bday"]], { total: 9 });
  return peopleList(c, cu);
}
function simpleNav(c) {
  if (c.hard === "loading") return leftNav(c, "people");
  const st = c.stage, empty = c.hard === "empty" || st === "new";
  const row = (icon, name, meta, o = {}) => `<button class="rrow${o.add ? " addrow" : ""}" ${o.sel ? 'data-selected aria-current="page"' : ""}>${ic(icon)}<span class="nm">${esc(name)}</span>${o.lock ? ` <span class="lk">${ic("lock", "xs")}</span>` : ""}${meta !== "" ? `<span class="meta num">${meta}</span>` : ""}</button>`;
  let h;
  if (st === "d90" && !empty) h = `<div class="sec">${row("contacts", "People", COUNTS.people, { sel: true })}${row("building", "Companies", COUNTS.companies)}</div><div class="sec"><div class="sec-h">Lists<span class="grow"></span><button class="btn icon secadd" aria-label="New list">${ic("plus", "xs")}</button></div>${row("board", "Sales", 6)}${row("board", "Podcast guests", 14)}${row("list", "Holiday cards", 41, { lock: true })}${row("list", "Newsletter friends", 63)}</div><div class="sec"><div class="sec-h">Views</div>${row("filter", "Leads with no next step", 3)}${row("filter", "Close friends", 9)}</div>`;
  else h = `<div class="sec">${row("contacts", "People", empty ? "" : st === "w3" ? 65 : 64, { sel: true })}${st === "w3" && !empty ? row("building", "Companies", 1) : ""}${empty ? "" : row("plus", "New list", "", { add: true })}</div>`;
  return `<aside class="panel lp" aria-label="Contacts" id="railp"><div class="rail">${h}</div><div class="sfoot"><button class="btn">${ic("upload", "xs")}Import</button>${st === "d90" ? `<button class="btn">${ic("trash", "xs")}Deleted</button>` : ""}</div></aside>`;
}
function simpleCard(k, o = {}) {
  const p = D1[k];
  const sub = p.title ? `<span>${esc(p.title)}${p.co ? ` at <button class="lnkc">${esc(p.co)}</button>` : ""}</span>` : "";
  let h = `<div class="phead">${avaI(p.i, p.hue, "xl")}<div class="pname">${esc(d1n(k))}</div><div class="psub">${sub}</div></div>`;
  h += `<div class="pacts"><button class="btn">${ic("mail", "xs")}Write ${kbd("W")}</button><button class="btn">${ic("pen", "xs")}Add a line ${kbd("L")}</button><button class="btn">${ic("clock", "xs")}Remind me ${kbd("N")}</button></div>`;
  if (p.up) h += `<div class="card2"><div class="nstep">${ic(p.up[0], "xs")}<span class="grow">${esc(p.up[1])}</span><span class="t2 sm">${esc(p.up[2])}</span></div></div>`;
  h += `<div class="props">${p.phone ? prop("Phone", esc(p.phone), "Mobile") : ""}${p.email ? prop("Email", esc(p.email)) : ""}${p.bday ? prop("Birthday", esc(p.bday)) : ""}${p.city ? prop("Lives in", esc(p.city)) : ""}${p.web ? prop("Website", esc(p.web)) : ""}${p.co ? prop("Works at", esc(p.co), "Halden has its own page now") : ""}</div>`;
  h += `<div class="addwrap"><button class="btn addd" aria-haspopup="menu" aria-expanded="${!!o.menu}">${ic("plus", "xs")}Add details</button>${o.menu ? addMenu(k) : ""}</div>`;
  const first = d1n(k).split(" ")[0];
  h += `<div class="sect"><div class="sect-h">Lines</div><div class="cmpz">${ic("pen", "xs")}<span class="grow">Add a line about ${esc(first)}</span><button class="btn">Add ${kbd("↵")}</button></div>${timeline([["", L1[k] || [["imp", "Imported from Google Contacts", "With 63 others", "Today"]]]])}</div>`;
  return h;
}
function addMenu(k) {
  const it = (icn, t, s = "") => `<button class="ami" role="menuitem">${ic(icn, "xs")}<span class="grow">${esc(t)}</span>${s ? `<span class="s">${esc(s)}</span>` : ""}</button>`;
  return `<div class="amenu" role="menu" aria-label="Add details"><div class="sec-h">About ${esc(d1n(k).split(" ")[0])}</div>${it("building", "Works at", "Their company gets a page")}${it("pin", "Address")}${it("globe", "Website or social")}${it("heart", "How you met")}${it("gift", "Another date", "Anniversary, name day")}<div class="sec-h">Staying close</div>${it("repeat", "Keep in touch", "A nudge after a while")}${it("users", "Linked people", "Partner, kids, introductions")}${it("note", "Next time", "Things to bring up")}<div class="msep2"></div>${it("plus", "Your own field", "Sizes, allergies, gift ideas")}</div>`;
}
function newListDlg() {
  return `<div class="scrim"></div><div class="dlg sm" role="dialog" aria-label="New list"><div class="dlg-h">New list<span class="grow"></span><button class="btn icon" aria-label="Close">${ic("x")}</button></div><div class="fld" role="textbox" aria-label="Name">Clients<span class="caret" aria-hidden="true"></span></div><div class="chk"><span class="cb2 on"></span><span class="grow">Track stages, like a sales pipeline</span></div><div class="stgs">${["Lead", "Talking", "Proposal", "Won", "Lost"].map((n) => `<span class="lbl plain">${n}</span>`).join("")}<button class="btn icon" aria-label="Add a stage">${ic("plus", "xs")}</button></div><div class="note2 ind">Rename, reorder or add stages any time. The list shows as a board.</div><div class="chk"><span class="cb2"></span><span class="grow">Track value and close date <span class="t3 xs">An amount and a date on each entry</span></span></div><div class="note2">Without stages, a list is a group of people, like Holiday cards or Book club. Stages can be added later.</div><div class="actrow" style="padding:0"><button class="btn primary">Create list ${kbd("↵")}</button><span class="grow"></span><button class="btn">Cancel ${kbd("esc")}</button></div></div>`;
}
const FV = [
  { t: "Everyone you know, in one place", d: "Phone numbers, birthdays and the things you want to remember. Moduo reminds you before a birthday." },
  { t: "Lists that grow with you", d: "Make a list for anything: book club, holiday cards, clients. When you need it, give a list stages and it works like a sales pipeline." },
];
function firstVisit() {
  const i = S.fv || 0, h = FV[i];
  if (!h) return "";
  /* A crop of the real screen at full size, bleeding off the edges the way the app's recorded clips do. */
  const lr = (i2, hue, n, o = {}) => `<div class="rrow prow"${o.sel ? " data-selected" : ""}>${avaI(i2, hue, "md")}<span class="nm">${n}</span>${o.gift ? `<span class="lk">${ic("gift", "xs")}</span>` : ""}</div>`;
  const nav = (icn, n, m, o = {}) => `<div class="rrow"${o.sel ? " data-selected" : ""}>${ic(icn)}<span class="nm">${n}</span>${m !== "" ? `<span class="meta num">${m}</span>` : ""}</div>`;
  const shot = i === 0
    ? `<div class="fvs-l">${nav("cal", "Coming up", 3)}<div class="sec-h">People <span class="num">64</span></div>${lr("BO", "teal", "Ben Okafor")}${lr("KL", "blue", "Kasia Lind")}${lr("M", "amber", "Mama", { gift: true })}${lr("MQ", "green", "Mara Quist", { sel: true, gift: true })}${lr("OB", "amber", "Ola Brekke")}${lr("T", "blue", "Tata")}</div><div class="fvs-c"><div class="phead">${avaI("MQ", "green", "xl")}<div class="pname">Mara Quist</div><div class="psub"><span>Illustrator</span></div></div><div class="card2"><div class="nstep">${ic("gift", "xs")}<span class="grow">Turns 34</span><span class="t2 sm">Mon Dec 14, in 6 days</span></div></div><div class="tli line">${avaI("AL", "blue", "md")}<span class="tx"><span>Lunch on Sunday: she's moving the studio to Grünerløkka in January.</span><span class="s">You, a line</span></span><span class="w">Today</span></div></div>`
    : `<div class="fvs-l">${nav("cal", "Coming up", 3)}<div class="sec-h">Lists</div>${nav("list", "Book club", 8)}${nav("list", "Holiday cards", 41)}${nav("board", "Clients", 5, { sel: true })}<div class="sec-h">People <span class="num">68</span></div>${lr("AB", "violet", "Anna Berg")}${lr("BO", "teal", "Ben Okafor")}</div><div class="fvs-c"><div class="fvs-h">Clients</div><div class="fvb">${[["Lead", ["Fjordline Ferries", "Kiln Coffee"]], ["Talking", ["Harbour Bank"]], ["Proposal", []], ["Won", ["Halden"]]].map(([n, cs]) => `<div class="bcol"><div class="bcol-h">${n} <span class="n num">${cs.length}</span></div>${cs.map((x) => `<div class="bcard"><span class="bt">${x}</span></div>`).join("")}</div>`).join("")}</div></div>`;
  const media = `<div class="fvshot">${shot}</div>`;
  return `<div class="scrim"></div><div class="fv" role="dialog" aria-label="${esc(h.t)}"><div class="fv-media">${media}</div><div class="fv-body"><div class="fv-text"><div class="fv-t">${esc(h.t)}</div><div class="fv-d">${esc(h.d)}</div></div><div class="fv-row"><span class="dots" aria-label="Highlight ${i + 1} of 2">${FV.map((_, x) => `<i class="${x === i ? "on" : ""}"></i>`).join("")}</span><span class="grow"></span><button class="btn outline" data-fv="2">Skip</button><button class="btn primary" data-fv="${i === 0 ? 1 : 2}">${i === 0 ? "Next" : "Done"}</button></div></div></div>`;
}
/* The Add details menu floats under its button, or beside the right panel when there's no room below (it never covers the card). */
function afterRender() {
  const m = document.querySelector(".amenu"), b = document.querySelector(".addd"), app = document.getElementById("app"), rpn = document.getElementById("rpanel");
  if (!m || !b || !app) return;
  const r = b.getBoundingClientRect(), a = app.getBoundingClientRect(), h = m.offsetHeight, w = m.offsetWidth;
  const room = a.bottom - 48;
  if (r.bottom + 4 + h <= room) { m.style.top = `${r.bottom + 4}px`; m.style.left = `${Math.min(r.left, a.right - w - 8)}px`; return; }
  const p = rpn ? rpn.getBoundingClientRect() : r;
  m.style.top = `${Math.max(a.top + 8, Math.min(r.top - 8, room - h))}px`;
  m.style.left = `${p.left - w - 8}px`;
}
document.addEventListener("click", (ev) => { const t = ev.target.closest("[data-fv]"); if (!t) return; ev.stopPropagation(); S.fv = +t.dataset.fv; render(); }, true);

/* ── Frame 12: both worlds. Two candidate splits of the same three panels, run through the moments that tell them apart ──
   A: your people on the left (the left lists what you can open, the centre is what's open, the right is what you clicked in it).
   B: the list follows you (K4 a while browsing; opening someone's page swaps the left panel to the list you came from). */
const B_DAY1 = () => S.f === 12 && (S.v === "a" || S.v === "e");
const B_PEOPLE = ["ana", "ben", "eirik", "ingrid", "johan", "kasia", "lars", "mara", "nina", "ola", "ruth", "sofie"];
/* A person row in the left panel: a face and a name, a gift when a birthday is near, a lock when only you see them. */
function lrow(k, d1) {
  const p = d1 ? D1[k] : PPL[k];
  const name = d1 ? d1n(k) : p.n;
  const mark = d1 ? (p.soon ? `<span class="lk">${ic("gift", "xs")}</span>` : "") : (k === "mara" ? `<span class="lk">${ic("gift", "xs")}</span>` : isPriv(k) ? `<span class="lk">${ic("lock", "xs")}</span>` : "");
  return `<button class="rrow prow" data-id="${k}"${S.sel === k ? ' data-selected aria-current="page"' : ""}>${d1 ? avaI(p.i, p.hue, "md") : ava(k, "md")}<span class="nm">${esc(name)}</span>${mark}</button>`;
}
function bRow(icon, name, meta, o = {}) {
  return `<button class="rrow${o.add ? " addrow" : ""}"${o.sel ? ' data-selected aria-current="page"' : ""}>${ic(icon)}<span class="nm">${esc(name)}</span>${o.lock ? ` <span class="lk">${ic("lock", "xs")}</span>` : ""}${meta !== "" ? `<span class="meta num">${meta}</span>` : ""}</button>`;
}
/* Candidate A's left panel: Coming up and the places you made (each appears with use, K67), then everyone, A to Z. */
function bothLeftA(c, cur) {
  if (c.hard === "loading") return leftNav(c, "people");
  const d1 = B_DAY1(), empty = c.hard === "empty";
  let h = "";
  if (empty) h = `<div class="sec">${bRow("contacts", "People", "", { sel: true })}</div>`;
  else if (d1) h = `<div class="sec">${bRow("cal", "Coming up", 3, { sel: cur === "coming" })}${bRow("plus", "New list", "", { add: true })}</div><div class="sec"><div class="sec-h"><button class="sech-b">People <span class="num">64</span></button><span class="grow"></span><button class="btn icon secadd" aria-label="New contact">${ic("plus", "xs")}</button></div>${Object.keys(D1).filter((k) => k !== "eirik").sort((a, b) => D1[a].n.localeCompare(D1[b].n)).map((k) => lrow(k, true)).join("")}</div>`;
  else h = `<div class="sec">${bRow("cal", "Coming up", 9, { sel: cur === "coming" })}${bRow("building", "Companies", COUNTS.companies, { sel: cur === "companies" })}</div><div class="sec"><div class="sec-h">Lists<span class="grow"></span><button class="btn icon secadd" aria-label="New list">${ic("plus", "xs")}</button></div>${bRow("board", "Sales", 6, { sel: cur === "sales" })}${bRow("board", "Podcast guests", 14)}${bRow("list", "Holiday cards", 41, { lock: true })}${bRow("list", "Newsletter friends", 63)}</div><div class="sec"><div class="sec-h">Views</div>${bRow("filter", "Leads with no next step", 3)}${bRow("filter", "Close friends", 9)}</div><div class="sec"><div class="sec-h"><button class="sech-b${cur === "all" ? " on" : ""}"${cur === "all" ? ' aria-current="page"' : ""}>People <span class="num">${COUNTS.people}</span></button><span class="grow"></span><button class="btn icon secadd" aria-label="New contact">${ic("plus", "xs")}</button></div>${B_PEOPLE.map((k) => lrow(k, false)).join("")}</div>`;
  return `<aside class="panel lp" aria-label="Contacts" id="railp"><div class="rail">${h}</div><div class="sfoot"><button class="btn">${ic("upload", "xs")}Import</button>${d1 ? "" : `<button class="btn">${ic("trash", "xs")}Deleted</button>`}</div></aside>`;
}
/* Candidate B with a page open: the left panel swaps to the list you came from, with a way back (like Notes' Trash view). */
function bothLeftB(c) {
  if (c.hard === "loading" || c.hard === "empty") return bothLeftA(c, "");
  const ks = ["eirik", "sofie", "ingrid", "nina", "lars", "johan", "ana", "ola"];
  return `<aside class="panel lp" aria-label="People" id="railp"><div class="rail"><div class="sec"><button class="rrow lback">${ic("left", "xs")}<span class="nm">Contacts</span></button></div><div class="sec"><div class="sec-h">People, last talked first<span class="grow"></span><span class="num">${COUNTS.people}</span></div>${ks.map((k) => lrow(k, false)).join("")}</div></div></aside>`;
}
/* A friend's page on Day 1: what's coming up, your lines, what happened. The card (fields) is in the right panel. */
function friendPage(k) {
  const p = D1[k], first = d1n(k).split(" ")[0];
  let h = `<div class="page" style="padding-top:var(--pad-x)"><div class="phead">${avaI(p.i, p.hue, "xl")}<div class="pname">${esc(d1n(k))}</div><div class="psub">${p.title ? `<span>${esc(p.title)}</span>` : p.city ? `<span>${esc(p.city)}</span>` : ""}</div></div>`;
  h += `<div class="pacts"><button class="btn">${ic("mail", "xs")}Write ${kbd("W")}</button><button class="btn">${ic("pen", "xs")}Add a line ${kbd("L")}</button><button class="btn">${ic("clock", "xs")}Remind me ${kbd("N")}</button><button class="btn">${ic("phone", "xs")}Call</button></div>`;
  if (p.up) h += `<div class="card2"><div class="sect-h">Coming up</div><div class="nstep">${ic(p.up[0], "xs")}<span class="grow">${esc(p.up[1])}</span><span class="t2 sm">${esc(p.up[2])}</span><button class="btn">${ic("clock", "xs")}Remind me</button></div></div>`;
  h += `<div class="cmpz">${ic("pen", "xs")}<span class="grow">Add a line about ${esc(first)}</span><button class="btn">Add ${kbd("↵")}</button></div>`;
  h += timeline([["", L1[k] || [["imp", "Imported from Google Contacts", "With 63 others", "Today"]]]]);
  return h + `</div>`;
}
/* The card in the right panel: only what's filled, and Add details for the rest. */
function friendCard(k) {
  const p = D1[k];
  return `<div class="props">${p.phone ? prop("Phone", esc(p.phone), "Mobile") : ""}${p.email ? prop("Email", esc(p.email)) : ""}${p.bday ? prop("Birthday", esc(p.bday)) : ""}${p.city ? prop("Lives in", esc(p.city)) : ""}${p.web ? prop("Website", esc(p.web)) : ""}${p.co ? prop("Works at", esc(p.co)) : ""}</div><div class="addwrap"><button class="btn addd">${ic("plus", "xs")}Add details</button></div>`;
}
/* A client's open work, on their page. Each row opens in the right panel. */
function openWork() {
  const r = (it, icn, t, s, m) => `<button class="trow" data-item="${it}"${S.item === it ? " data-selected" : ""}>${ic(icn, "xs")}<span class="tx"><span>${esc(t)}</span><span class="s">${esc(s)}</span></span><span class="rmeta">${esc(m)}</span></button>`;
  return `<div class="card2"><div class="sect-h">Open work with Eirik</div>${r("proj:Halden website", "folder", "Halden website", "3 tasks with Eirik, next due Fri", "On track")}${r("proj:Halden brand guide", "folder", "Halden brand guide", "Wrapping up, 1 task waiting on Eirik", "Waiting on him")}${r("entry:Halden website", "board", "Sales: Halden website", "Negotiation, €52,000, closes Dec 12", "Sales")}</div>`;
}
const TL_OTHER = (k) => [["Lately", [["mail", `Last thread with ${PPL[k].n.split(" ")[0]}`, PPL[k].last[1], ago(PPL[k].last[2])], ["line", "Prefers mornings for calls.", "You, a line", "Oct 2", "ada"]]]];
function bothPage(k) {
  if (!PPL[k]) k = "eirik";
  const tl = k === "eirik" ? TL_E : k === "mara" ? TL_M : TL_OTHER(k);
  const it = "task:Send logotype files";
  return personPage(k, { nocrumb: true, extra: k === "eirik" ? openWork() : "", tl, items: true }).replace('<div class="nstep"><span class="tick"', `<div class="nstep" role="button" tabindex="-1" data-item="${it}"${S.item === it && S.itemFor === k ? " data-selected" : ""}><span class="tick"`);
}
/* What you clicked inside the page, in the right panel. Its back arrow returns to the person's card. */
const DEF_ITEM = "task:Send logotype files";
function curItem(k) { if (S.itemFor && S.itemFor !== k) return "none"; return S.item || "none"; }
function itemPanel(it, k) {
  const [kind, ...rest] = it.split(":"), t = rest.join(":");
  const back = { back: PPL[k].n, backItem: "none", views: PVIEWS };
  const chk = (on, x) => `<div class="nt"><span class="tick${on ? " on" : ""}" aria-hidden="true"></span><span${on ? ' class="t3"' : ""}>${esc(x)}</span></div>`;
  if (kind === "task") return rp("Task", `<div class="dtitle" style="padding:0"><span class="tick" aria-hidden="true"></span> ${esc(t)}</div><div class="props">${prop("Project", "Halden website")}${prop("Due", "Fri Dec 11")}${prop("Assignee", `${ava("ada", "md")} Ada Lind`)}${prop("With", `${ava("eirik", "md")} Eirik Dahl`, "Halden")}</div><div class="sect"><div class="sect-h">Subtasks <span class="t3 num">1 of 3</span></div>${chk(true, "Export SVG and PNG")}${chk(false, "Darker green variant")}${chk(false, "Upload to the shared folder")}</div><div class="sect"><div class="sect-h">Description</div><div class="sm" style="padding:0 var(--pad-x-sm)">Eirik needs them for the print shop by Friday. The darker green is a yes (Tom's call today).</div></div><div class="sect"><div class="sect-h">Activity</div>${timeline([["", [["line", "Moved to Friday after the call", "Tom", "11:42 AM", "tom"], ["task", "Created from Eirik's mail", "You", "Mon"]]]])}</div>`, back);
  if (kind === "mail") return rp("Mail", `<div class="dtitle" style="padding:0">${esc(t)}</div><div class="t2 xs">You and Eirik, 4 messages</div><div class="msg2"><div class="mh">${ava("eirik", "md")}<b class="sm">Eirik Dahl</b><span class="grow"></span><span class="t3 xs">9:12 AM</span></div><div class="sm">Hi Ada, the darker green works for us. Could you send the logotype files by Friday so the print shop can start? Thanks, Eirik</div></div><div class="msg2 dim"><div class="mh">${ava("ada", "md")}<b class="sm">You</b><span class="grow"></span><span class="t3 xs">Mon</span></div><div class="sm t2">Two greens attached, the lighter one is the one from the guide…</div></div><div class="actrow" style="padding:0"><button class="btn">${ic("send", "xs")}Reply ${kbd("R")}</button><button class="btn">${ic("task", "xs")}Task</button><span class="grow"></span><button class="btn">Open in Mail</button></div>`, back);
  if (kind === "meet") return rp("Meeting", `<div class="dtitle" style="padding:0">${esc(t)}</div><div class="props">${prop("When", "Mon 11:00 to 11:45 AM")}${prop("Guests", "Sofie Lund, Tom Reyes, you")}${prop("Note", "Kickoff notes")}</div><div class="sect"><div class="sect-h">Kickoff notes</div>${["Homepage first, launch in March", "Eirik signs off the colours", "Weekly check-in, Thursdays"].map((x) => `<div class="nt"><span class="tick" aria-hidden="true"></span><span>${x}</span></div>`).join("")}</div>`, back);
  if (kind === "note") return rp("Note", `<div class="dtitle" style="padding:0">${esc(t)}</div><div class="t2 xs">Your note, Nov 26, linked to Eirik and Halden website</div><div class="sm" style="display:flex;flex-direction:column;gap:0.375rem">${["Scope: homepage, case studies, contact page.", "They host on their own servers; we hand over files.", "Eirik owns copy sign-off, Sofie owns imagery.", "Budget agreed at €52,000."].map((x) => `<span>${x}</span>`).join("")}</div><button class="btn" style="align-self:flex-start">Open in Notes</button>`, back);
  if (kind === "proj") return rp("Project", `<div class="dtitle" style="padding:0">${ic("folder", "xs")} ${esc(t)}</div><div class="props">${prop("Status", t === "Halden website" ? "On track" : "Wrapping up")}${prop("Owner", "Ada Lind")}${prop("Hours", t === "Halden website" ? "46 h this month" : "12 h this month")}</div><div class="sect"><div class="sect-h">Tasks with Eirik</div>${timeline([["", t === "Halden website" ? [["task", "Send logotype files", "Due Fri, you", ""], ["task", "Homepage feedback round", "Waiting on Halden", ""], ["task", "Signage colours", "Next week, Priya", ""]] : [["task", "Approve the print proof", "Waiting on Eirik", ""]]]])}</div><button class="btn" style="align-self:flex-start">Open in Tasks</button>`, back);
  if (kind === "entry") return rp("Entry", entryPanel("d3"), { ...back, views: ["Entry", "Linked", "Notes"] });
  const kindName = { line: "Line", agent: "Line", chat: "Chat", file: "File" }[kind] || "Item";
  return rp(kindName, `<div class="dtitle" style="padding:0">${esc(t)}</div><div class="t2 sm">Opened from Eirik's page. ${kind === "chat" ? "The thread opens here, with a reply box." : kind === "file" ? "A preview, where it's attached, and Download." : "Who wrote it, when, and who can see it."}</div>`, back);
}
function bothCentre(c) {
  const v = c.v;
  if (v === "e") return dayOne({ ...c, stage: "d1" });
  if (c.hard === "empty") return chead("People", "") + listHard({ hard: "empty" }, "people");
  if (v === "a") {
    const hard = listHard(c, "people"); if (hard) return hard;
    if (!S.sel) S.sel = "mara";
    return friendPage(D1[S.sel] ? S.sel : "mara");
  }
  if (v === "b" || v === "f") {
    const hard = listHard(c, "people"); if (hard && c.hard !== "offline") return hard;
    if (!S.sel) S.sel = "eirik";
    if (S.item == null && S.sel === "eirik") { S.item = DEF_ITEM; S.itemFor = "eirik"; }
    return bothPage(S.sel);
  }
  if (v === "c") { if (!S.sel) S.sel = "d3"; return board({ ...c, v: "a" }); }
  if (v === "d") { if (!S.sel) S.sel = "lars"; return peopleList({ ...c, v: "x" }); }
  return "";
}
function bothRight(c) {
  const v = c.v;
  if (c.hard === "empty" || c.hard === "error" || c.hard === "loading") return "";
  if (v === "a" || v === "e") { const k0 = (S.sel || "").replace("cu:", ""), k = D1[k0] ? k0 : "mara"; return rp("Details", (v === "e" ? simpleCard(k) : friendCard(k)), { open: v === "e", views: ["Details", "Notes"] }); }
  if (v === "b" || v === "f") { const k = PPL[S.sel] ? S.sel : "eirik"; const it = curItem(k); if (it !== "none") return itemPanel(it, k); return rp("Details", personDetails(k, {})); }
  if (v === "c") return rp("Entry", entryPanel(S.sel || "d3"), { open: true, views: ["Entry", "Linked", "Notes"] });
  if (v === "d") { const k = PPL[S.sel] ? S.sel : "lars"; return rp("Details", personDetails(k, { head: true }), { open: true }); }
  return "";
}
document.addEventListener("click", (ev) => { const t = ev.target.closest("[data-item]"); if (!t || (S.f !== 12 && S.f !== 13)) return; ev.stopPropagation(); S.item = t.dataset.item; S.itemFor = S.f === 13 ? T13.centre.slice(7) : PPL[S.sel] ? S.sel : "eirik"; S.dd = false; render(); }, true);

/* ── Frame 13: one screen for both (Maciej and Mike, 12-14). People and Companies are rows that open their list in the
   centre, and their arrow shows the names underneath: Notes' tree rule (a click opens, the arrow expands). ── */
const T13 = { vk: -1, centre: "", from: "", open: {}, nameClick: "centre", solo: false, big: false, compPeople: false };
function t13init(v) {
  const solo = v === "a" || v === "b" || v === "g";
  Object.assign(T13, { solo, big: v === "b", compPeople: v === "f", nameClick: v === "g" ? "right" : "centre", from: v === "e" ? "people" : "",
    open: { people: solo, companies: v === "c" || v === "f", "co:halden": v === "f" } });
  T13.centre = { a: "person:mara", b: "people", c: "person:eirik", d: "people", e: "person:lars", f: "co:halden", g: "coming" }[v];
  S.sel = { a: "mara", b: "ben", c: "eirik", d: "lars", e: "lars", f: null, g: "mara" }[v];
  S.item = null; S.itemFor = null;
}
const PINS = () => (T13.solo ? [["person:mama", avaI("M", "amber", "md"), "Mama"], ["person:tata", avaI("T", "blue", "md"), "Tata"]] : [["co:halden", ava("halden", "md"), "Halden"], ["person:eirik", ava("eirik", "md"), "Eirik Dahl"]]);
const CO_ORDER = ["fjordline", "halden", "harbour", "kiln", "lumen", "nordlys", "print"];
const CO_PPL = { halden: [["person:eirik", "eirik"], ["person:sofie", "sofie"], ["", "MK"]], nordlys: [["person:ana", "ana"]], fjordline: [["person:lars", "lars"]], harbour: [["person:ingrid", "ingrid"]] };
function t13person(k) { return T13.solo ? D1[k] : PPL[k]; }
/* One tree row: an optional arrow, then the row itself (two sibling buttons, never nested). */
function tr(key, lead, name, meta, o = {}) {
  const cur = T13.centre === key;
  const pk = key.startsWith("person:") ? key.slice(7) : "";
  const mirror = !cur && pk && S.sel === pk && !T13.centre.startsWith("person:");
  const chev = o.tog ? `<button class="tchev" data-tog="${o.tog}" aria-label="${T13.open[o.tog] ? "Hide" : "Show"} ${esc(name)}" aria-expanded="${!!T13.open[o.tog]}">${ic(T13.open[o.tog] ? "down" : "right", "xs")}</button>` : `<span class="tchev" aria-hidden="true"></span>`;
  return `<div class="tr${o.kid ? " kid" : ""}${o.kid2 ? " kid2" : ""}${cur ? " cur" : ""}${mirror ? " mirror" : ""}${o.add ? " addrow" : ""}">${chev}<button class="tmain"${key ? ` data-n13="${key}"` : ""}${cur ? ' aria-current="page"' : ""}>${lead}<span class="nm">${esc(name)}</span>${o.mark || ""}${meta !== "" ? `<span class="meta num">${meta}</span>` : ""}</button></div>`;
}
function treeLeft(c) {
  if (c.hard === "loading") return leftNav(c, "people");
  const solo = T13.solo, empty = c.hard === "empty";
  if (empty) return `<aside class="panel lp" aria-label="Contacts" id="railp"><div class="rail"><div class="sec">${tr("people", ic("contacts"), "People", "")}</div></div><div class="sfoot"><button class="btn">${ic("upload", "xs")}Import</button></div></aside>`;
  const gift = `<span class="lk">${ic("gift", "xs")}</span>`, lock = `<span class="lk">${ic("lock", "xs")}</span>`;
  let h = `<div class="sec">${tr("coming", ic("cal"), "Coming up", solo ? 3 : 9)}</div>`;
  h += `<div class="sec"><div class="sec-h">Pinned</div>${PINS().map(([k, a, n]) => tr(k, a, n, "")).join("")}</div>`;
  let main = tr("people", ic("contacts"), "People", solo ? (T13.big ? "2,014" : 64) : COUNTS.people, { tog: "people" });
  if (T13.open.people && T13.big) main += IMP.map(([k, i, n]) => tr(`person:${k}`, D1[k] ? avaI(D1[k].i, D1[k].hue, "md") : avaI(i, "gray", "md"), n, "", { kid: true })).join("") + `<div class="tmore t3">2,005 more</div>`;
  else if (T13.open.people) {
    const ks = solo ? Object.keys(D1).filter((k) => k !== "eirik").sort((a, b) => D1[a].n.localeCompare(D1[b].n)) : B_PEOPLE;
    main += ks.map((k) => { const p = t13person(k); return tr(`person:${k}`, solo ? avaI(p.i, p.hue, "md") : ava(k, "md"), solo ? d1n(k) : p.n, "", { kid: true, mark: solo ? (p.soon ? gift : "") : k === "mara" ? gift : isPriv(k) ? lock : "" }); }).join("");
  }
  if (!solo) {
    main += tr("companies", ic("building"), "Companies", COUNTS.companies, { tog: "companies" });
    if (T13.open.companies) for (const k of CO_ORDER) {
      const kids = T13.compPeople && CO_PPL[k];
      main += tr(`co:${k}`, ava(k, "md"), CO[k].n, "", { kid: true, tog: kids ? `co:${k}` : "" });
      if (kids && T13.open[`co:${k}`]) main += CO_PPL[k].map(([key, p]) => (PPL[p] ? tr(key, ava(p, "md"), PPL[p].n, "", { kid2: true }) : tr("", avaI(p, "gray", "md"), "Martin Krog", "", { kid2: true }))).join("");
    }
  }
  h += `<div class="sec">${main}${solo ? tr("", ic("plus"), "New list", "", { add: true }) : ""}</div>`;
  if (!solo) h += `<div class="sec"><div class="sec-h">Lists<span class="grow"></span><button class="btn icon secadd" aria-label="New list">${ic("plus", "xs")}</button></div>${tr("list:sales", ic("board"), "Sales", 6)}${tr("", ic("board"), "Podcast guests", 14)}${tr("list:holiday", ic("list"), "Holiday cards", 41, { mark: lock })}${tr("", ic("list"), "Newsletter friends", 63)}</div><div class="sec"><div class="sec-h">Views</div>${tr("", ic("filter"), "Leads with no next step", 3)}${tr("", ic("filter"), "Close friends", 9)}</div>`;
  return `<aside class="panel lp" aria-label="Contacts" id="railp"><div class="rail">${h}</div><div class="sfoot"><button class="btn">${ic("upload", "xs")}Import</button>${solo ? "" : `<button class="btn">${ic("trash", "xs")}Deleted</button>`}</div></aside>`;
}
/* ← back to the list you moved them from (K74). */
const crumb13 = () => (T13.from ? `<div class="crumb"><button class="back" data-n13="${T13.from}">${ic("left", "xs")}${T13.from === "people" ? "People" : T13.from === "companies" ? "Companies" : T13.from === "coming" ? "Coming up" : T13.from === "list:sales" ? "Sales" : "Holiday cards"}</button></div>` : "");
/* 2,014 people after importing everything from Google: the clean-up list. */
const IMP = [["_i1", "AN", "a.nilsen@gmail.com", "", "Other contacts"], ["anna", "AB", "Anna Berg", "anna.berg@gmail.com", "My contacts"], ["_i3", "AS", "Arne Strand", "arne@strand-bygg.no", "Other contacts"], ["_i4", "AT", "Astrid Tveit", "", "Other contacts"], ["_i5", "BB", "b.bakke@outlook.com", "", "Other contacts"], ["ben", "BO", "Ben Okafor", "ben.okafor@hey.com", "My contacts"], ["_i7", "BH", "Berit Hansen", "berit.h@online.no", "Other contacts"], ["_i8", "BS", "booking@studio-ljus.no", "", "Other contacts"], ["_i9", "CL", "Camilla Lunde", "camilla@lunde.no", "Other contacts"]];
const IMP_PICK = ["_i1", "_i5", "_i8"];
function importList(c) {
  const hard = listHard(c, "people"); if (hard) return chead("People", "") + hard;
  if (!S.sel || !impRow(S.sel)) S.sel = "ben";
  return chead("People", "2,014", `<button class="chip" aria-pressed="true">Added today <span class="t3 num">1,950</span></button>`) + `<div class="cbody"><div class="crow chdr imp" aria-hidden="true"><span>Name</span><span>Email</span><span class="c-co">From Google</span><span>Last talked</span><span>Added</span></div>${IMP.map(([k, i, n, e, from]) => `<button class="crow imp" data-id="${k}"${S.sel === k ? " data-selected" : ""}><span><span class="chk"><span class="cb2${IMP_PICK.includes(k) ? " on" : ""}"></span></span>${D1[k] ? avaI(D1[k].i, D1[k].hue) : avaI(i, "gray")}<span class="nm">${esc(n)}</span></span><span class="t2">${esc(e || (n.includes("@") ? "" : "No email"))}</span><span class="c-co t2">${esc(from)}</span><span class="t2">${from === "My contacts" ? "Mon" : "Never"}</span><span class="t2">Today</span></button>`).join("")}</div>`;
}
/* Someone the import brought in with little more than an address. */
const impRow = (k) => IMP.find((x) => x[0] === k);
function impPage(k) {
  const r = impRow(k);
  return `<div class="page" style="padding-top:var(--pad-x)"><div class="phead">${avaI(r[1], "gray", "xl")}<div class="pname">${esc(r[2])}</div><div class="psub"><span>${esc(r[3] || (r[2].includes("@") ? "Only an email address" : "No email"))}</span></div></div><div class="pacts"><button class="btn">${ic("mail", "xs")}Write ${kbd("W")}</button><button class="btn">${ic("pen", "xs")}Add a line ${kbd("L")}</button><button class="btn">Keep</button><button class="btn">Delete</button></div>${timeline([["", [["imp", "Imported from Google Contacts", r[4] === "Other contacts" ? "From Other contacts: people you emailed, not people you saved" : "With 2,013 others", "Today"]]]])}</div>`;
}
const impCard = (k) => { const r = impRow(k); return `<div class="props">${prop("From", "Google, " + esc(r[4]), r[4] === "Other contacts" ? "People you emailed, not people you saved" : "")}${prop("Last talked", r[4] === "My contacts" ? "Mon" : "Never in Moduo", r[4] === "My contacts" ? "" : "Your Gmail has 1 thread, 2023")}</div>`; };
function soloList13(c) {
  const hard = listHard(c, "people"); if (hard) return chead("People", c.hard === "empty" ? "" : 64) + hard;
  const ks = Object.keys(D1).filter((k) => k !== "eirik").sort((a, b) => D1[a].n.localeCompare(D1[b].n));
  if (!S.sel || !D1[S.sel]) S.sel = ks[0];
  const groups = {};
  for (const k of ks) (groups[D1[k].n[0]] = groups[D1[k].n[0]] || []).push(k);
  return chead("People", 64) + `<div class="cbody">${Object.entries(groups).map(([L, g]) => `<div class="grp"><div class="grp-h">${L}</div>${g.map(srow).join("")}</div>`).join("")}</div>`;
}
function companiesTable(c) {
  const hard = listHard(c, "people"); if (hard) return chead("Companies", "") + hard;
  if (!S.sel || !CO[S.sel]) S.sel = "halden";
  return chead("Companies", COUNTS.companies) + `<div class="cbody"><div class="crow chdr" aria-hidden="true"><span>Name</span><span>Labels</span><span class="c-co">People</span><span>Last talked</span><span>Owner</span></div>${CO_ORDER.map((k) => `<button class="crow" data-id="${k}"${S.sel === k ? " data-selected" : ""}><span>${ava(k)}<span class="nm">${esc(CO[k].n)}</span></span><span>${lbl(CO[k].kind)}</span><span class="c-co t2 num">${CO[k].ppl}</span><span class="t2">${k === "halden" ? "Today" : k === "nordlys" ? "Nov 15" : "Nov 29"}</span><span class="t2">${esc(TEAM[CO[k].owner][0])}</span></button>`).join("")}</div>`;
}
function comingList13(c) {
  const hard = listHard(c, "needs"); if (hard) return chead("Coming up", "") + hard;
  if (T13.solo) { if (!S.sel) S.sel = "cu:mara"; return chead("Coming up", 3) + `<div class="cbody">${comingUp([["ben", "clock", "Send Ben the photos", "Your reminder, Thu", "task"], ["mama", "gift", "Mama's birthday", "Sat Dec 12, in 4 days. She turns 65", "bday"], ["mara", "gift", "Mara's birthday", "Mon Dec 14, in 6 days. She turns 34", "bday"]], { d1: true }).replace('<div class="grp-h">Coming up</div>', "")}</div>`; }
  if (!S.sel) S.sel = "cu:ingrid";
  return chead("Coming up", 9) + `<div class="cbody">${comingUp([["ingrid", "task", "Follow up on the pitch", "Harbour Bank, 2 days late", "task"], ["eirik", "task", "Send logotype files", "Halden, due Fri", "task"], ["lars", "board", "Fjordline booking flow has no next step", "Qualified for 9 days", "task"], ["ana", "building", "Nordlys has gone quiet", "Nobody has talked to them in 23 days", "reach"], ["ola", "repeat", "Reach out to Ola", "Every 3 months, last talked Oct 5", "reach"], ["ben", "repeat", "Reach out to Ben", "Every 2 months, last talked in August", "reach"], ["mara", "gift", "Mara's birthday", "Mon Dec 14, in 6 days", "bday"]]).replace('<div class="grp-h">Coming up</div>', "")}</div>`;
}
function t13Centre(c) {
  const cen = T13.centre;
  if (c.hard === "empty") return chead("People", "") + listHard({ hard: "empty" }, "people");
  if (cen.startsWith("person:")) {
    const k = cen.slice(7);
    const hard = listHard(c, "people"); if (hard && c.hard !== "offline") return hard;
    if (T13.solo && impRow(k) && !D1[k]) return crumb13() + impPage(k);
    if (T13.solo) return crumb13() + friendPage(D1[k] ? k : "mara");
    if (k === "eirik" && S.item == null) { S.item = DEF_ITEM; S.itemFor = "eirik"; }
    return crumb13() + bothPage(PPL[k] ? k : "eirik");
  }
  if (cen.startsWith("co:")) { const pg = companyPage(cen.slice(3)); return T13.from ? pg.replace(/^<div class="crumb">.*?<\/div>/, crumb13()) : pg.replace('<button class="back">', '<button class="back" data-n13="companies">'); }
  if (cen === "people") { if (T13.big) return importList(c); if (T13.solo) return soloList13(c); if (!S.sel || !PPL[S.sel]) S.sel = "eirik"; return peopleList({ ...c, v: "x" }); }
  if (cen === "companies") return companiesTable(c);
  if (cen === "coming") return comingList13(c);
  if (cen === "list:sales") { if (!S.sel || !DEALS.find((d) => d.id === S.sel)) S.sel = "d3"; return board({ ...c, v: "a" }); }
  if (cen === "list:holiday") { if (!S.sel || !PPL[S.sel]) S.sel = "mara"; return plainList(c); }
  return "";
}
/* The right panel: context for what's in the centre, or a preview of the row you clicked with the way to move it to the centre. */
function t13Right(c) {
  if (c.hard === "empty" || c.hard === "error" || c.hard === "loading") return "";
  const cen = T13.centre, sel = (S.sel || "").replace("cu:", "");
  const promote = (to) => ({ open: true, openTo: to, from13: cen });
  const preview = () => {
    if (T13.solo && D1[sel]) return rp("Details", simpleCard(sel), { ...promote(`person:${sel}`), views: ["Details", "Notes"] });
    if (T13.solo && sel.startsWith("_i")) { const r = impRow(sel); return rp("Details", `<div class="phead">${avaI(r[1], "gray", "xl")}<div class="pname">${esc(r[2])}</div><div class="psub"><span>${esc(r[3] || "Only an email address")}</span></div></div>${impCard(sel)}`, { ...promote(`person:${sel}`), views: ["Details", "Notes"] }); }
    if (PPL[sel]) return rp("Details", personDetails(sel, { head: true }), promote(`person:${sel}`));
    if (CO[sel]) return rp("Details", companyDetails(sel), { ...promote(`co:${sel}`), views: ["Details", "People", "Linked", "Notes"] });
    const d = DEALS.find((x) => x.id === sel); if (d) return rp("Entry", entryPanel(sel), { ...promote(`co:${d.co}`), views: ["Entry", "Linked", "Notes"] });
    return "";
  };
  if (cen.startsWith("person:")) {
    const k = cen.slice(7);
    if (T13.solo && impRow(k) && !D1[k]) return rp("Details", impCard(k), { views: ["Details", "Notes"] });
    if (T13.solo) return rp("Details", friendCard(D1[k] ? k : "mara"), { views: ["Details", "Notes"] });
    const p = PPL[k] ? k : "eirik"; const it = curItem(p);
    return it !== "none" ? itemPanel(it, p) : rp("Details", personDetails(p, {}));
  }
  if (cen.startsWith("co:")) return rp("Details", companyDetails(cen.slice(3)), { views: ["Details", "People", "Linked", "Notes"] });
  return preview();
}
function go13(to, from) {
  /* Back to a list: the person you moved out of it stays the selected row. */
  const was = T13.centre.startsWith("person:") ? T13.centre.slice(7) : T13.centre.startsWith("co:") ? T13.centre.slice(3) : null;
  T13.centre = to; T13.from = from || ""; S.item = null; S.itemFor = null; S.dd = false;
  if (to.startsWith("person:")) S.sel = to.slice(7);
  else if (to.startsWith("co:")) S.sel = null;
  else S.sel = was && (to === "coming" ? `cu:${was}` : was);
  render();
}
document.addEventListener("click", (ev) => {
  if (S.f !== 13) return;
  const tog = ev.target.closest("[data-tog]");
  if (tog) { ev.stopPropagation(); T13.open[tog.dataset.tog] = !T13.open[tog.dataset.tog]; render(); return; }
  const n = ev.target.closest("[data-n13]"); if (!n) return;
  ev.stopPropagation();
  const to = n.dataset.n13;
  if (n.dataset.from13 !== undefined) return go13(to, n.dataset.from13);
  /* K69 b: a name in the left panel previews on the right; the centre keeps what it showed. */
  if (T13.nameClick === "right" && to.startsWith("person:") && n.closest("#railp")) { S.sel = to.slice(7); S.dd = false; render(); return; }
  go13(to, "");
}, true);
/* K74: ⌘↩, Enter or a double click moves the selected row from the right panel to the centre. */
function promote13() {
  if (S.f !== 13 || T13.centre.startsWith("person:") || T13.centre.startsWith("co:")) return false;
  const b = document.querySelector("#rpanel [data-from13]"); if (!b) return false;
  go13(b.dataset.n13, b.dataset.from13); return true;
}
/* A double click on a row: the first click re-renders the row, so the browser never sends dblclick. Two clicks on the same centre row within 400 ms count as one. */
let last13 = { id: "", at: 0 };
document.addEventListener("click", (ev) => {
  if (S.f !== 13) return;
  const row = ev.target.closest && ev.target.closest("[data-id]"); const id = row && row.dataset.id;
  if (!id || !document.querySelector(`#centre [data-id="${CSS.escape(id)}"]`)) { last13 = { id: "", at: 0 }; return; }
  const now = Date.now();
  if (last13.id === id && now - last13.at < 400) { last13 = { id: "", at: 0 }; promote13(); return; }
  last13 = { id, at: now };
}, true);
document.addEventListener("keydown", (ev) => { const t = ev.target; if (ev.key === "Enter" && S.f === 13 && (t === document.body || (t.closest && t.closest("#centre") && !t.matches("input, textarea"))) && promote13()) ev.preventDefault(); });

/* ── Dispatch ── */
function renderLeft(c) {
  const f = S.f, v = S.v;
  if (f === 10) {
    if (v === "a") return `<aside class="panel lp" aria-label="Mail"><div class="rail"><div class="sec">${[["inbox", "Inbox", 12], ["send", "Sent", ""], ["note", "Drafts", 2]].map(([i, n, m], x) => `<button class="rrow" ${x === 0 ? "data-selected" : ""}>${ic(i)}<span class="nm">${n}</span><span class="meta num">${m}</span></button>`).join("")}</div></div></aside>`;
    if (v === "b") return `<aside class="panel lp" aria-label="Calendars"><div class="rail"><div class="sec"><div class="sec-h">Calendars</div>${[["Ada Lind", "blue"], ["Clients (Google)", "teal"], ["Birthdays from Contacts", "green"]].map(([n, h]) => `<button class="rrow"><span class="dot" data-label="${h}"></span><span class="nm">${n}</span></button>`).join("")}</div></div></aside>`;
    return `<aside class="panel lp" aria-label="Home"><div class="rail"><div class="sec">${["Today", "This week"].map((n, x) => `<button class="rrow" ${x === 0 ? "data-selected" : ""}>${ic("home")}<span class="nm">${n}</span></button>`).join("")}</div></div></aside>`;
  }
  if (f === 11) return simpleNav(c);
  if (f === 13) return treeLeft(c);
  if (f === 12) return v === "e" ? simpleNav({ ...c, stage: "d1" }) : v === "f" ? bothLeftB(c) : bothLeftA(c, v === "c" ? "sales" : v === "d" ? "all" : "");
  if (f === 1 && v === "c") return oldLeft();
  const cur = f === 1 ? "people" : f === 2 ? "people" : f === 3 ? "companies" : f === 4 ? (v === "d" ? "holiday" : "sales") : f === 5 ? "needs" : f === 6 ? "people" : f === 7 ? (v === "b" ? "needs" : "people") : f === 8 ? (v === "c" ? "needs" : "people") : "people";
  return leftNav(c, cur);
}
function renderCentre(c) {
  const f = S.f, v = S.v;
  switch (f) {
    case 1: if (v === "c") return oldPage(); return peopleList(c);
    case 2: {
      if (v === "c") return oldPage();
      if (v === "b") return `<div class="crumb"><button class="back">${ic("left", "xs")}People</button></div><div class="page">${personHead("eirik")}${personActs("eirik")}<div class="tabs">${["Overview", "Activity", "Notes", "Work"].map((n, i) => `<button class="${i === 0 ? "on" : ""}">${n}</button>`).join("")}</div><div class="ovgrid">${nextCard("eirik").replace('class="card2"', 'class="card2" style="margin:0"')}<div class="card2"><div class="sect-h">Last talked</div><div class="nstep"><span>Today, Tom (a call). You: today, email</span></div></div><div class="card2"><div class="sect-h">Open work</div><div class="nstep"><span>3 tasks in Halden website</span></div></div><div class="card2"><div class="sect-h">Sales</div><div class="nstep"><span>Halden website, Negotiation, €52,000</span></div></div></div><div class="note2" style="padding:0 var(--pad-x)">The story (12 emails, 4 meetings, 7 lines) is one tab away, in Activity.</div></div>`;
      const hard = listHard(c, "people"); if (hard && c.hard !== "empty") return hard;
      return personPage("eirik", { hard: c.hard, withNext: true });
    }
    case 3: return companyPage(v === "b" ? "fjordline" : "halden");
    case 4: return board(c);
    case 5: if (v === "b") return reviewCard(); if (v === "c") return chead("Needs you", "") + `<div class="empty-st"><h4>Nobody needs you right now</h4><span>Next: Mara's birthday on Mon Dec 14.</span></div>`; return needsYou(c);
    case 6: if (v === "b") return soloList(c); if (v === "c") return olaPage(c); return personalPage("mara", c);
    case 7: if (v === "b") return suggestions(); if (v === "c") return mailReader({ unknown: true }); return peopleList(c);
    case 8: if (v === "c") return dupes(); return peopleList(c);
    case 9: if (v === "a") return personPage("eirik", { tl: TL_TOM }); return personPage("eirik", { hard: c.hard });
    case 10: if (v === "a") return mailReader(); if (v === "b") return calEvent(); return homeWidgets();
    case 11: if (v === "e") return dayNinety(c); return dayOne(c);
    case 12: return bothCentre(c);
    case 13: return t13Centre(c);
  }
  return "";
}
function renderRight(c) {
  const f = S.f, v = S.v;
  if (f === 1) { if (v === "b") return ""; if (v === "c") return rp("Notes", `<div class="empty-st"><span>Notes linked to Eirik show here.</span><button class="btn">New linked note</button></div>`, { views: ["Notes"] }); if (c.hard === "empty" || c.hard === "error") return ""; const k = PPL[S.sel] ? S.sel : "eirik"; return rp("Details", personDetails(k, { head: true, recent: k === "eirik" }), { open: true }); }
  if (f === 2) { if (v === "c") return ""; return rp("Details", personDetails("eirik", {})); }
  if (f === 3) return rp("Details", companyDetails(v === "b" ? "fjordline" : "halden"), { views: ["Details", "People", "Linked", "Notes"] });
  if (f === 4) { if (v === "c") return rp("Details", companyDetails("harbour") + `<div class="sect"><div class="sect-h">Pitch project</div>${timeline([["", [["task", "Draft app concept", "Due Thu, Ada", ""], ["task", "Follow up on the pitch", "2 days late", ""]]]])}</div>`, { views: ["Details", "Linked"] }); if (v === "d") return rp("Details", personDetails(PPL[S.sel] ? S.sel : "mara", { head: true }), { open: true }); if (!S.sel || c.hard) return ""; return rp(v === "b" ? "Deal" : "Entry", entryPanel(S.sel), { views: ["Entry", "Linked", "Notes"] }); }
  if (f === 5) { if (v === "c" || c.hard === "empty" || c.hard === "error") return ""; if (v === "b") return rp("Prep", personDetails("ola", {})); const k = PPL[S.sel] ? S.sel : "ingrid"; return rp("Details", personDetails(k, { head: true }), { open: true }); }
  if (f === 6) { if (v === "b") return rp("Details", personDetails(PPL[S.sel] ? S.sel : "mara", { head: true, solo: true }), { open: true }); return rp("Details", personDetails(v === "c" ? "ola" : "mara", { priv: v === "c" })); }
  if (f === 7) { if (v === "c") return rp("Contact", mailPersonView(null, true), { views: ["Contact", "Today", "Task", "Details", "Note"] }); if (v === "b") return rp("Details", `<div class="phead">${avaI("JS", "gray", "xl")}<div class="pname">Jakob Strand</div><div class="psub"><span>Harbour Bank</span></div></div><div class="sect"><div class="sect-h">Why he's suggested</div>${timeline([["", [["mail", "Re: App pitch, a few questions", "Jakob to you, you replied", "Today"], ["mail", "Savings flow, first numbers", "You to Jakob and Ingrid", "Dec 2"], ["mail", "Meeting notes, Harbour Bank", "You to Jakob", "Nov 27"]]]])}</div>`); return rp("Details", personDetails("eirik", { head: true }), { open: true }); }
  if (f === 8) return rp("Details", personDetails("eirik", { head: true }), { open: true });
  if (f === 9) { if (v === "a") return rp("Details", personDetails("eirik", {}).replace("You: Today. Team: today, Tom (a call)", "You: today, a call. Team: today, Ada")); return rp("Details", personDetails("eirik", {})); }
  if (f === 10) { if (v === "a") return rp("Contact", mailPersonView("eirik"), { views: ["Contact", "Today", "Task", "Details", "Note"] }); if (v === "b") return rp("Prep", calPrep(), { views: ["Details", "Prep", "Notes"] }); return ""; }
  if (f === 11) {
    if (c.stage === "new" || c.hard === "empty" || c.hard === "error") return "";
    const k = (S.sel || "").replace("cu:", "");
    if (v === "e") { const p = PPL[k] ? k : "eirik"; return rp("Details", personDetails(p, { head: true, recent: p === "eirik" }), { open: true }); }
    const p = D1[k] ? k : v === "d" ? "eirik" : "mara";
    return rp("Details", simpleCard(p, { menu: v === "c" }), { open: true, views: ["Details", "Notes"] });
  }
  if (f === 12) return bothRight(c);
  if (f === 13) return t13Right(c);
  return "";
}
function renderOverlays(c) {
  let h = "";
  if (S.f === 4 && S.v === "a" && !c.hard) h += `<div class="toast" role="status">${ic("check", "xs")}<span>Kiln seasonal packaging won.</span><button class="btn">Make Kiln a client</button><button class="btn">Start a project</button><button class="btn">Not now</button></div>`;
  if (S.f === 6 && S.v === "c") h += `<div class="scrim"></div><div class="dlg sm" role="alertdialog" aria-label="Share Ola with the workspace?"><div class="dlg-h">Share Ola with ${esc(WS.name)}?</div><div class="t2">You added Past client to Ola, who was only yours. Work contacts are shared, so Tom, Priya and Jonas can see him and his work.</div><div class="note2">Your 6 earlier lines and notes about Ola stay Only you.</div><div class="actrow" style="padding:0"><button class="btn primary">Share Ola ${kbd("↵")}</button><button class="btn">Keep him only mine</button></div></div>`;
  if (S.f === 7 && S.v === "a") h += captureBox();
  if (S.f === 8 && S.v === "a") h += importDlg();
  if (S.f === 8 && S.v === "b") h += mergeDlg();
  if (S.f === 9 && S.v === "b") h += shareAnch();
  if (S.f === 9 && S.v === "c") h += settingsDlg();
  const calm = c.hard !== "loading" && c.hard !== "error";
  if (S.f === 11 && S.v === "a" && calm) h += firstVisit();
  if (S.f === 11 && S.v === "d" && calm && c.hard !== "empty") h += newListDlg();
  if (S.keys) h += `<div class="keys" role="dialog" aria-label="Keyboard shortcuts"><div style="display:flex;align-items:center"><b>Contacts keys</b><span class="grow"></span><button class="btn icon" aria-label="Close" id="keysclose">${ic("x")}</button></div><div class="kg">${[["Next or previous", "J K"], ["Open in the panel", "↵"], ["Open the full page", "⌘↵"], ["Write (Mail's composer)", "W"], ["Add a line", "L"], ["Next step", "N"], ["Add to a list", "⇧L"], ["Select", "X"], ["Merge the selected", "⇧⌘M"], ["Review Needs you", "R"], ["Panel views", "⌥1 to ⌥5"], ["New contact", "⌘N"], ["Quick capture", "⇧⌘K"], ["Search", "⌘K"], ["Undo", "⌘Z"], ["This sheet", "?"]].map(([n, k]) => `<div class="kr"><span>${n}</span><span class="kbd">${k}</span></div>`).join("")}</div></div>`;
  return h;
}
function bottomMode(c) {
  if (S.f === 5 && S.v === "b") return `<div class="moderow" role="toolbar" aria-label="Review"><span class="num"><b>3</b> of 9</span><span class="msep"></span><button class="btn">Write ${kbd("W")}</button><button class="btn">Add a line ${kbd("L")}</button><button class="btn">Snooze ${kbd("S")}</button><button class="btn">Stop tracking</button><button class="btn primary">Next ${kbd("J")}</button><button class="btn">Done ${kbd("esc")}</button></div>`;
  if (c.solo13) return `<div class="moderow" role="toolbar" aria-label="Selection"><span class="num"><b>3</b> selected</span><span class="msep"></span><button class="btn">Add to list ${kbd("⇧L")}</button><button class="btn">Label</button><button class="btn">Merge</button><button class="btn">Delete</button><button class="btn">Clear ${kbd("esc")}</button></div>`;
  if (c.selecting) return `<div class="moderow" role="toolbar" aria-label="Selection"><span class="num"><b>3</b> selected</span><span class="msep"></span><button class="btn">Add to list ${kbd("⇧L")}</button><button class="btn">Label</button><button class="btn">Share</button><button class="btn">Export</button><button class="btn">Merge</button><button class="btn">Delete</button><button class="btn">Clear ${kbd("esc")}</button></div>`;
  return "";
}
