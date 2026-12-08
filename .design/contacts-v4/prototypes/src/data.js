
/* ── The world: Fieldwork Studio (the same agency as the Calendar and Mail prototypes) ── */
const TITLE = "Contacts v4 round 1";
const DBCOL = "answers1";
const LSKEY = "contacts-v4-r1-answers";
const WS = { name: "Fieldwork Studio", mark: "F" };
const ME = "ada";

// Workspace members (teammates). [name, initials, hue]
const TEAM = { ada: ["Ada Lind", "AL", "blue"], tom: ["Tom Reyes", "TR", "teal"], priya: ["Priya Shah", "PS", "violet"], jonas: ["Jonas Berg", "JB", "amber"] };

// Companies. kind: client | lead | partner | supplier | past | team
const CO = {
  halden: { n: "Halden", dom: "halden.no", kind: "Client", hue: "teal", city: "Oslo", ppl: 4, owner: "ada", proj: ["Halden brand guide", "Halden website"], since: "Mar 2025" },
  nordlys: { n: "Nordlys", dom: "nordlys.io", kind: "Client", hue: "green", city: "Bergen", ppl: 3, owner: "priya", proj: ["Nordlys app copy"], since: "Sep 2026" },
  fjordline: { n: "Fjordline Ferries", dom: "fjordline.com", kind: "Lead", hue: "blue", city: "Stavanger", ppl: 2, owner: "tom", proj: [] },
  harbour: { n: "Harbour Bank", dom: "harbourbank.no", kind: "Lead", hue: "violet", city: "Oslo", ppl: 2, owner: "ada", proj: [] },
  kiln: { n: "Kiln Coffee", dom: "kilncoffee.no", kind: "Past client", hue: "amber", city: "Oslo", ppl: 1, owner: "jonas", proj: ["Kiln packaging"], since: "2024" },
  print: { n: "Trykk & Co", dom: "trykk.no", kind: "Supplier", hue: "gray", city: "Oslo", ppl: 1, owner: "jonas", proj: [] },
  lumen: { n: "Lumen Ventures", dom: "lumen.vc", kind: "Investor", hue: "violet", city: "Stockholm", ppl: 1, owner: "ada", proj: [] },
};

// People. rel = relationships (multi). warm = recent | quiet | silent (derived from the last real touch).
// last = the last real touch; next = the next step (a task, an event or a check-in).
const PPL = {
  eirik: { n: "Eirik Dahl", i: "ED", hue: "teal", title: "Head of Brand", co: "halden", rel: ["Client"], email: "eirik@halden.no", phone: "+47 912 44 018", last: ["mail", "Emailed today", 0], next: ["task", "Send logotype files", "Fri"], warm: "recent", tags: ["Decision maker"], fav: true, city: "Oslo", tz: "Oslo" },
  sofie: { n: "Sofie Lund", i: "SL", hue: "violet", title: "Marketing Manager", co: "halden", rel: ["Client"], email: "sofie@halden.no", phone: "+47 977 10 553", last: ["meet", "Met yesterday", 1], next: ["event", "Halden brand review", "Today 10:15 AM"], warm: "recent", tags: [], city: "Oslo" },
  ana: { n: "Ana Moreno", i: "AM", hue: "green", title: "Product Lead", co: "nordlys", rel: ["Client"], email: "ana@nordlys.io", phone: "", last: ["mail", "Emailed 23 days ago", 23], next: ["none", "No next step", ""], warm: "quiet", tags: [], city: "Bergen" },
  lars: { n: "Lars Holm", i: "LH", hue: "blue", title: "COO", co: "fjordline", rel: ["Lead"], email: "lars.holm@fjordline.com", phone: "+47 400 12 909", last: ["mail", "Emailed 9 days ago", 9], next: ["none", "No next step", ""], warm: "quiet", tags: ["Inbound"], city: "Stavanger" },
  ingrid: { n: "Ingrid Sæther", i: "IS", hue: "amber", title: "Digital Director", co: "harbour", rel: ["Lead"], email: "ingrid.saether@harbourbank.no", phone: "", last: ["meet", "Met 3 weeks ago", 21], next: ["task", "Follow up on the pitch", "Overdue 2 days"], warm: "quiet", tags: ["Referral"], city: "Oslo", via: "mara" },
  ola: { n: "Ola Brekke", i: "OB", hue: "amber", title: "Founder", co: "kiln", rel: ["Past client", "Friend"], email: "ola@kilncoffee.no", phone: "+47 455 77 120", last: ["mail", "Emailed 2 months ago", 64], next: ["check", "Check in, every 3 months", "Due now"], warm: "silent", tags: [], city: "Oslo" },
  nina: { n: "Nina Vik", i: "NV", hue: "gray", title: "Print Manager", co: "print", rel: ["Supplier"], email: "nina@trykk.no", phone: "+47 22 33 44 55", last: ["mail", "Emailed last week", 6], next: ["none", "", ""], warm: "recent", tags: [], city: "Oslo" },
  johan: { n: "Johan Ek", i: "JE", hue: "violet", title: "Partner", co: "lumen", rel: ["Investor"], email: "johan@lumen.vc", phone: "", last: ["meet", "Met in October", 47], next: ["check", "Check in, every 3 months", "In 6 weeks"], warm: "quiet", tags: [], city: "Stockholm" },
  mara: { n: "Mara Quist", i: "MQ", hue: "green", title: "Illustrator", co: "", rel: ["Friend"], email: "mara@quist.studio", phone: "+47 930 11 274", last: ["meet", "Lunch on Sunday", 2], next: ["date", "Birthday", "Dec 14"], warm: "recent", tags: [], city: "Oslo", bday: "Dec 14", met: "Design school, 2014", priv: false },
  kasia: { n: "Kasia Lind", i: "KL", hue: "blue", title: "", co: "", rel: ["Family"], email: "kasia.lind@gmail.com", phone: "+48 601 220 118", last: ["call", "Called on Friday", 4], next: ["date", "Birthday", "Jan 9"], warm: "recent", tags: [], city: "Kraków", bday: "Jan 9", priv: true, note: "Sister" },
  ben: { n: "Ben Okafor", i: "BO", hue: "teal", title: "Designer", co: "", rel: ["Friend"], email: "ben.okafor@hey.com", phone: "", last: ["mail", "Emailed in August", 120], next: ["check", "Check in, every 2 months", "Overdue 2 months"], warm: "silent", tags: [], city: "London", bday: "Mar 3", met: "Config 2023", priv: true },
  ruth: { n: "Ruth Tan", i: "RT", hue: "amber", title: "Podcast host", co: "", rel: ["Inspiration"], email: "", phone: "", link: "ruthtan.fm", last: ["none", "Saved 3 weeks ago", 21], next: ["none", "", ""], warm: "silent", tags: ["Podcast idea"], city: "" },
};

// Deals: one pipeline per workspace. stage keys and default chances.
const STAGES = [["lead", "Lead", 10], ["qual", "Qualified", 30], ["prop", "Proposal", 60], ["nego", "Negotiation", 80], ["won", "Won", 100], ["lost", "Lost", 0]];
const DEALS = [
  { id: "d1", t: "Fjordline booking flow redesign", co: "fjordline", who: ["lars"], st: "qual", val: 38000, close: "Jan 30", owner: "tom", next: ["No next step", ""], age: 9 },
  { id: "d2", t: "Harbour Bank app pitch", co: "harbour", who: ["ingrid"], st: "prop", val: 64000, close: "Dec 20", owner: "ada", next: ["Follow up on the pitch", "Overdue 2 days"], age: 18, stuck: true },
  { id: "d3", t: "Halden website", co: "halden", who: ["eirik", "sofie"], st: "nego", val: 52000, close: "Dec 12", owner: "ada", next: ["Send revised SOW", "Today"], age: 6 },
  { id: "d4", t: "Halden retainer, 2027", co: "halden", who: ["eirik"], st: "lead", val: 24000, close: "Feb 15", owner: "ada", next: ["Draft retainer options", "Mon"], age: 2 },
  { id: "d5", t: "Kiln seasonal packaging", co: "kiln", who: ["ola"], st: "lead", val: 9000, close: "Mar 1", owner: "jonas", next: ["Check in with Ola", "Due now"], age: 30 },
  { id: "d6", t: "Halden brand guide", co: "halden", who: ["eirik"], st: "won", val: 41000, close: "Oct 2", owner: "ada", next: ["Started project Halden brand guide", ""], age: 0 },
];
const eur = (n) => "€" + n.toLocaleString("en-US");

// Lists (one concept: a named set of people or companies; optional stages; usable as a mail group and for sharing).
const LISTS = [
  { id: "l1", n: "Podcast guests", of: "people", count: 14, stages: ["To ask", "Asked", "Booked", "Recorded"], shared: true },
  { id: "l2", n: "Fundraising", of: "companies", count: 9, stages: ["Researching", "Intro asked", "Meeting", "Passed"], shared: false, priv: true },
  { id: "l3", n: "Holiday cards", of: "people", count: 41, stages: null, shared: false, priv: true },
  { id: "l4", n: "Newsletter friends", of: "people", count: 63, stages: null, shared: true },
];

// The timeline of a person: everything linked, newest first. kind: mail | meet | task | note | chat | deal | file | call | edit
const TL_EIRIK = [
  ["Today", [
    ["mail", "Re: Logotype files and the final colour", "You and Eirik, 4 messages", "9:12 AM", "Email"],
    ["task", "Send logotype files", "Due Fri, assigned to you", "", "Task"],
  ]],
  ["This week", [
    ["meet", "Halden kickoff", "Mon 11:00 AM, with Sofie and Tom. Note: Kickoff notes", "Mon", "Meeting"],
    ["deal", "Halden website moved to Negotiation", "By you, €52,000", "Mon", "Deal"],
    ["chat", "Tom in #halden: \"Eirik wants the darker green\"", "Reply in the thread", "Mon", "Chat"],
  ]],
  ["November", [
    ["note", "Call notes: website scope", "Your note, 6 lines", "Nov 26", "Note"],
    ["file", "Halden_brand_guide_v3.pdf", "Attached to Halden brand guide", "Nov 21", "File"],
    ["mail", "Invoice 2026-114", "Eirik to you", "Nov 18", "Email"],
  ]],
];

// Labels: what someone is to you. circle: work | personal. hue drives the chip dot.
const LBL = { Client: ["work", "teal"], "Past client": ["work", "gray"], Lead: ["work", "blue"], Partner: ["work", "violet"], Supplier: ["work", "gray"], Investor: ["work", "violet"], Friend: ["personal", "green"], Family: ["personal", "amber"], Inspiration: ["personal", "gray"] };
const circleOf = (k) => (PPL[k].rel.some((r) => LBL[r] && LBL[r][0] === "work") ? "work" : "personal");
// "Knows" links between people (shown on both). [a, label on a's page, b, label on b's page]
const KNOWS = { mara: [["Erik Quist", "Partner", "EQ", "blue"], ["Zoe Quist", "Daughter, 6", "ZQ", "amber"], ["Ingrid Sæther", "Introduced you", "IS", "amber", "ingrid"]], ingrid: [["Mara Quist", "Introduced you", "MQ", "green", "mara"]], ola: [["Hanne Brekke", "Partner", "HB", "violet"], ["Kiln Coffee", "Founder", "KC", "amber"]], eirik: [["Sofie Lund", "Colleague", "SL", "violet", "sofie"]] };
// "Next time": things to raise when you next talk.
const NEXTT = { eirik: ["Ask about the Bergen office opening", "Darker green for the signage?"], mara: ["Ask how Zoe's school play went", "Give back the Tove Jansson book"], ola: ["Ask how the second shop is doing"], sofie: ["Confirm the print vendor for the brand guide"], ingrid: ["Bring the app case study"] };
// Contacts in the sample workspace (counts for the nav).
const COUNTS = { people: 412, companies: 38 };
