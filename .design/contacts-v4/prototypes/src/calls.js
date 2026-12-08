/* ── Contacts v4, round 1 calls. One source: the prototype's calls panel and REPLAN §8 are both built from this file. ──
   Each call stands alone. "why" names the evidence type: user voice, vendor docs, code audit, internal seam, or judgment. */
const GROUPS = [
  { id: "shape", n: "The shape (read first)", sub: "Three calls that set everything else. They have no frame of their own; frames 1, 2 and 4 show their consequences, and frame 11 shows how the depth appears.", calls: [
    { id: "K1", star: true, t: "How deep Contacts goes for alpha", cut: "Alpha", parts: [{ k: "q", q: "What is Contacts at alpha?",
      opts: [
        { k: "a", l: "Folk-lite: an address book that fills itself from the rest of Moduo (the June 2026 ceiling)" },
        { k: "b", l: "A light CRM for teams of 2 to 5, plus a personal address book with memory: people and companies, pipelines, next steps, keep in touch, merge, import, sharing. No sequences, forecasting, scoring, enrichment, custom objects, automations or invoices" },
        { k: "c", l: "A full sales CRM: add email sequences, forecasting, lead scoring and automations" },
      ], rec: "b",
      why: "Evidence: your 12-08 ask, Tasks call 50 (the pipeline belongs to this re-plan), vendor docs, user voice. Every light CRM now has people, companies, a stage board, auto-captured mail and meetings, tasks on records, merge and an MCP server (crm-light §2). “Too complex” is the loudest complaint in the user voice (13 sources), so stop before sequences and forecasting. Raises the June ceiling you set. How the depth shows is K67: everyone starts with an address book (frame 11)." }] },
    { id: "K2", star: true, t: "What a person is to you: relationship labels instead of status", cut: "Alpha", parts: [{ k: "q", q: "How does a contact say who they are to you?",
      opts: [
        { k: "a", l: "Keep the status field (Lead, Active, Dormant, Archived), renamable in Settings", see: "1c" },
        { k: "b", l: "Relationship labels, several per person: Client, Lead, Partner, Supplier, Investor, Friend, Family, plus your own. Where a sale stands lives in a pipeline, not on the person", see: "1a" },
        { k: "c", l: "Both: relationship labels and a status" },
      ], rec: "b",
      why: "Evidence: code audit, personal-CRM user voice, judgment. Status mixes who someone is with where a sale is, was never renamable in practice (audit T6) and reads as sales talk on a friend (“Customers, seriously?”). One person can be a client and a friend (Ola). Consequence: Home's planned “Contacts by status” widget (W22) becomes “by relationship” or “by stage”. Mike's v4 direction proposed labels." }] },
    { id: "K3", t: "Two circles: Work and Personal", cut: "Alpha", parts: [{ k: "q", q: "Do labels fall into circles that set defaults?",
      opts: [
        { k: "a", l: "Two fixed circles. Work: Client, Lead, Partner, Supplier, Investor. Personal: Friend, Family. The circle sets who can see the contact and which words the record uses; your own labels pick a circle" },
        { k: "b", l: "No circles; each label carries its own settings" },
        { k: "c", l: "Three circles, as in Mike's v4: Personal, Work, Network" },
      ], rec: "a",
      why: "Evidence: user voice. Two is the line people draw themselves (“personal ones, customers, clients”, S16). A “Network” circle blurs the privacy line, which is the biggest trust risk for personal users." }] },
  ] },

  { id: "g11", f: 11, sub: "Simple first: the same screen on Day 1 and on Day 90. Frames 1 to 10 still draw everything at once (and K26 a's Needs you in the left panel); this frame draws the recommended way it appears, with K4 a's panels (12a draws Day 1 with K4 d's). Contacts starts as an address book, and each deeper part appears the first time it's used. Added on 12-08 after your note that Contacts must stay clean and simple until someone needs more.", calls: [
    { id: "K67", star: true, t: "How the deeper parts appear", cut: "Alpha", parts: [{ k: "q", q: "How does someone who keeps friends and birthdays never meet the CRM, while a studio still gets all of it?",
      opts: [
        { k: "a", l: "As you use them. Contacts starts with People only. Companies appear when someone has a workplace, Lists when you make one, a board when a list gets stages, Coming up when something is near, sharing when a teammate joins, saved views when you save one. Each stays once it's there. Words like stage, pipeline and lead appear only with use", see: "11b" },
        { k: "b", l: "A switch: Settings, Contacts, “Use Contacts for clients” turns the CRM parts on for the whole workspace" },
        { k: "c", l: "A question on the first visit (“What will you use Contacts for?”) sets which parts show; changeable in Settings" },
        { k: "d", l: "Everything shows from the start, as the rest of round 1 draws it", see: "1a" },
      ], rec: "a",
      why: "Evidence: your 12-08 morning note (“clean and simple until someone actually needs all of the more advanced stuff”), user voice (“too complex” is the loudest complaint, 13 sources; folk's reviews praise that it doesn't overwhelm), the product brief (progressive disclosure against empty configurable surfaces), judgment. A switch hides parts people never find and splits users into two products; a first-visit question goes stale when a friend becomes a client (6c). K7 already settled this for the left panel; K67 makes it the rule for the whole module. Consequences: K4's left panel starts with People only, K6 c (rows before columns), K26 d (Coming up above People), K20 a is how a pipeline appears, K68 (the welcome)." }] },
    { id: "K68", t: "Contacts' first visit", cut: "Alpha", parts: [{ k: "q", q: "What does the one-time welcome say?",
      opts: [
        { k: "a", l: "Two highlights in the welcome frame every module uses: what Contacts is for (people, birthdays, things to remember), and that any list can grow stages when you need them", see: "11a" },
        { k: "b", l: "One highlight: what Contacts is for. People find stages by using lists" },
        { k: "c", l: "No welcome for Contacts" },
      ], rec: "a",
      why: "Evidence: the first-visit pattern (one frame per module, at most three highlights, once per person), judgment: the second highlight is the one place a personal user learns the CRM exists without having to meet it." }] },
  ] },

  { id: "g12", f: 12, sub: "Both worlds: two ways to split the same three panels, each run through Day 1 with friends, a client work session, the Sales board and 412 people to sort and select. Drawn on 12-08 after your K4 note. Candidate A (12a to 12d) is recommended; B (12e, 12f) draws only where it differs, and today's page is 1c. Answer K4 first: K5, K6, K7, K14 and K26 still describe K4 a's panels and get re-cut to match your answer.", calls: [
    { id: "K4", star: true, t: "Where the list and the record live", cut: "Alpha", parts: [{ k: "q", q: "How do the three panels split, so a studio can work a whole client from one screen and someone with friends and birthdays still sees a simple address book?",
      opts: [
        { k: "a", l: "Left: navigation (People first; Companies, lists and saved views once you have them, K67). Centre: the list. A click opens the person in the right panel; ⌘↩ or a double click opens the full page (Tasks' pattern)", see: "1a" },
        { k: "b", l: "Same panels, but a click opens the full page; no right-panel peek", see: "1b" },
        { k: "c", l: "Today: the left panel is the list, the centre is the record", see: "1c" },
        { k: "d", l: "Your people on the left. The left panel lists what you can open: Coming up, then companies, lists and views as you make them, then everyone A to Z. The centre is what's open: a person's or company's page with all the work, or a list, board or table with its filters and columns. The right panel is what you clicked inside it: the person's card, then any task, mail, meeting, note or project you click on their page", see: "12a" },
        { k: "e", l: "The list follows you. a's panels while you browse; opening someone's full page puts their workspace in the centre and swaps the left panel to the list you came from, with a way back", see: "12e" },
      ], rec: "d",
      why: "Evidence: your 12-08 note on K4 (a client's whole workspace in the centre with its things on the right, a clean way to browse, a left panel that isn't one row on Day 1), Chat's and Notes' panels (the left lists what you open), Tasks v3 (call 32), judgment. d keeps the power of today's page (c) and moves the browsing tools that made it messy (filters, sort, the status and tag menus, the duplicates banner) out of the left panel into the centre, where a board or a table gets the full width. The left panel keeps only names and places, so someone with friends and birthdays sees their address book there. e keeps browsing just as clean, but the left panel changes under you and is one row on Day 1 until you open someone. a gets the same workspace only after ⌘↩ (a second step, and the list is gone while you're in it), b replaces the list on every click, and both leave Day 1's left panel one row long. Consequences: Coming up is the left panel's top row (K26), a person's page is the centre (K8), and the right panel's views (Details, Notes, Linked, Prep) gain whatever you click." }] },
  ] },

  { id: "g1", f: 1, sub: "The directory, drawn with K4 a's panels (navigation on the left, the list in the centre). K4 itself is under frame 12.", calls: [
    { id: "K5", t: "People and companies: one list or two", cut: "Alpha", parts: [{ k: "q", q: "How are people and companies listed?",
      opts: [
        { k: "a", l: "Separate People and Companies in the left panel, each with its own columns" },
        { k: "b", l: "One mixed list with a type filter" },
        { k: "c", l: "Today's People and Companies toggle above one list" },
      ], rec: "a",
      why: "Evidence: vendor docs, judgment. Companies need their own columns (people, open work, owner); Attio, folk and Macro keep them apart." }] },
    { id: "K6", t: "The list's default columns", cut: "Alpha", parts: [{ k: "q", q: "What does a person row show by default?",
      opts: [
        { k: "a", l: "Name, labels, company, last talked, next step. Everything else from Display", see: "1a" },
        { k: "b", l: "Address-book columns: name, company, email, phone" },
        { k: "c", l: "A's columns only once the list has something to put in them. Before that, a row is a face, a name and one quiet line (a birthday that's near, a role or a city), A to Z under letters", see: "11b" },
      ], rec: "c",
      why: "Evidence: user voice. “Every open contact gets a next step and a date” (S7); “who haven't I talked to lately” is the most-asked personal question. Changed on 12-08 after your simple-first note (K67): an empty Next step column beside 64 friends reads as homework, and Apple Contacts' list shows only names. A studio gets a's table (11e) because by then every column has something in it." }] },
    { id: "K7", t: "Sections appear when you use them", cut: "Alpha", parts: [{ k: "q", q: "How does Contacts suit both an agency and a person keeping track of friends?",
      opts: [
        { k: "a", l: "Companies, lists and saved views show in the left panel once you have one; on Day 1 it's People and a quiet New list. Customize sidebar can still hide or pin anything", see: "11b" },
        { k: "b", l: "Mike's presets, picked per workspace at setup: Personal, Network, Business" },
        { k: "c", l: "Everything always shown" },
      ], rec: "a",
      why: "Evidence: user voice, code audit. A preset per workspace can't serve an agency member's own friends in the same workspace. “Resist adding extra fields and automations until you actually miss them” (S7). Reverses Mike's v4 lenses. K67 extends the rule from the left panel to the whole module (frame 11)." }] },
    { id: "K59", t: "How “last talked” reads", cut: "Alpha", parts: [{ k: "q", q: "Do rows say how warm a relationship is?",
      opts: [
        { k: "a", l: "A plain date in the app's date grammar (“3 weeks ago”, “Nov 12”). No warmth words", see: "1a" },
        { k: "b", l: "Mike's warmth words: Recent, Quiet, Silent" },
      ], rec: "a",
      why: "Evidence: personal-CRM lane (Monica's founder: the tool shouldn't decide how important someone is), your one-date-grammar principle. A word like “Silent” judges; a date doesn't." }] },
  ] },

  { id: "g2", f: 2, sub: "The person's full page. Eirik Dahl, CTO at Halden, a client.", calls: [
    { id: "K8", star: true, t: "The record's main column", cut: "Alpha", parts: [{ k: "q", q: "What fills the centre of a person's page?",
      opts: [
        { k: "a", l: "Timeline first: header, next step, a one-line composer, then everything that happened with them, newest first. Fields live in the right panel's Details view", see: "2a" },
        { k: "b", l: "Tabs: Overview, Activity, Notes, Work (Attio, Twenty)", see: "2b" },
        { k: "c", l: "Card first: the details card on top, linked sections below (today)", see: "2c" },
      ], rec: "a",
      why: "Evidence: user voice. The do-it-yourself CRM people actually keep is notes with @mentions and backlinks (5 sources); Macro's most concrete praise is “the email, doc, and follow up tasks in one view”. Tabs hide the story; fields are read rarely." }] },
    { id: "K9", star: true, t: "What counts as talking to someone", cut: "Alpha", parts: [{ k: "q", q: "What moves “last talked”?",
      opts: [
        { k: "a", l: "You or a teammate wrote to them, they wrote back, a meeting with them happened, or someone added a line. Newsletters, receipts, unanswered inbound mail and record edits never count. The page shows “You” and “Team” separately" },
        { k: "b", l: "Any mail either way, any meeting, any edit" },
        { k: "c", l: "Only what someone adds by hand" },
      ], rec: "a",
      why: "Evidence: code audit, vendor docs. Today an edit counts as a touch and an email doesn't (audit T1), and the page and Home disagree (S5). Dex counts talk in either direction; Attio counts mail and meetings. The Team side comes from the shared lines in K10 a; with K10 b it counts only meetings, lines and chat, because a teammate's mail stays on their computer." }] },
    { id: "K10", star: true, t: "Mail and meetings link themselves", cut: "Alpha", parts: [{ k: "q", q: "When does mail or an event join a contact's timeline without you doing anything?",
      opts: [
        { k: "a", l: "Mail on your computer links any conversation with a contact's exact address as it syncs, and Moduo keeps one small line per conversation (who, when, the subject, never the body) so last talked and your teammates know you talked. Meetings with a contact link the same way. You can remove any link; anything less certain stays a suggestion", see: "2a" },
        { k: "b", l: "The links stay on your computer: the page shows that mail only to you, teammates see nothing of it, and the web app shows only conversations you linked by hand. Keeps the brief's promise word for word" },
        { k: "c", l: "Never: everything stays a suggestion (the June rule, “suggest links, never auto-link”)" },
        { k: "d", l: "Always, and unknown addresses become contacts too (Macro, Attio)" },
      ], rec: "a",
      why: "Evidence: product brief, code audit, user voice. Mail lives on each person's computer and the cloud keeps a reference only to conversations someone acts on (brief, Email row), so linking can only happen in the desktop app, for your own accounts, while it runs; a teammate who uses only the web adds no mail. Option a bends that promise: Moduo would keep a line, with no body, for every conversation with a contact. Without it the page doesn't fill itself for teammates, and logging by hand is the top reason CRMs die (8 sources). Today Mail doesn't link on sync and Calendar guests aren't matched (audit C3, C4). Changes the June rule for exact matches only." }] },
    { id: "K11", star: true, t: "One composer for lines, notes and discussion", cut: "Alpha", parts: [{ k: "q", q: "How do you jot down “Called Eirik, quote by Friday”?",
      opts: [
        { k: "a", l: "One composer on the timeline: write a line and it's dated and signed. @mention a teammate and it notifies them. Any line can become a task or open as a full note", see: "2a" },
        { k: "b", l: "Two things: a Log for your record and Comments for discussion (Macro's Discussion tab)" },
        { k: "c", l: "Each log adds a linked note (Mike's v4)" },
      ], rec: "a",
      why: "Evidence: user voice. “Quick dated one-liners on a deal are the thing we reach for most” (S27, an agency); a note per update is “a lot of structure for a sentence”." }] },
    { id: "K12", star: true, t: "Next step", cut: "Alpha", parts: [{ k: "q", q: "What is a contact's next step?",
      opts: [
        { k: "a", l: "A task in Tasks linked to them, with a date. It sits on top of the record; “Add next step” always asks when. A client or open pipeline entry with no next step shows in Needs you" },
        { k: "b", l: "A free-text “next step” field on the record" },
      ], rec: "a",
      why: "Evidence: code audit, user voice, vendor docs. Today's “Follow up with X” has no date, so it never surfaces (audit T2). folk: every task lives on a record." }] },
    { id: "K13", t: "“Next time”: things to raise when you next talk", cut: "Alpha, small", parts: [{ k: "q", q: "Should each person carry a short list of things to bring up?",
      opts: [
        { k: "a", l: "Yes. It shows in the Prep view and in Calendar's “Before this meeting”; tick lines off as you raise them", see: "2a" },
        { k: "b", l: "No; use the timeline composer" },
      ], rec: "a",
      why: "Evidence: user voice, vendor docs. Remembering what you talked about and what to raise next is the third personal job (18 sources) and meeting prep is the ninth. Cheap, and it feeds Calendar's C26 prep." }] },
    { id: "K14", t: "Right panel views on a person", cut: "Alpha", parts: [{ k: "q", q: "Which views does the right panel's title dropdown switch between?",
      opts: [
        { k: "a", l: "Details (fields), Prep (next meeting, open work, Next time), Company, Linked (by kind), Notes", see: "2a" },
        { k: "b", l: "Details and Notes only" },
      ], rec: "a",
      why: "Evidence: 3×3 rule (the right panel switches views), Notes v2 N21 keeps the Notes view, Calendar C26." }] },
    { id: "K15", t: "Payments and the always-shown sections", cut: "Alpha", parts: [{ k: "q", q: "What happens to the fixed Tasks, Notes, Emails, Events, Payments sections?",
      opts: [
        { k: "a", l: "Remove Payments and every “payment” and “unpaid” word (Finance is out). The timeline shows only what exists; a new contact says plainly what will fill it" },
        { k: "b", l: "Keep the sections, drop only Payments" },
      ], rec: "a",
      why: "Evidence: code audit (T3, V6): a new contact is a page of empty promises, including payments that will never come. Reverses the v3 fix pack's always-shown sections." }] },
    { id: "K61", t: "Pinned facts in the header", cut: "Alpha", parts: [{ k: "q", q: "Can you pin a few facts to a person's header?",
      opts: [
        { k: "a", l: "No pinning at alpha. The header always shows labels, role and company, last talked and next step; everything else is in Details", see: "2a" },
        { k: "b", l: "Pin up to six fields to the header, including “knows them best” (Mike's v4, Attio's highlights)" },
      ], rec: "a",
      why: "Judgment. A fixed header keeps every record readable the same way; “knows them best” needs per-member mail counts, which K46 keeps private." }] },
  ] },

  { id: "g3", f: 3, sub: "The company page as the account view. Halden, a client; Fjordline, a lead.", calls: [
    { id: "K16", star: true, t: "Client is a label on the company", cut: "Alpha", parts: [{ k: "q", q: "What makes someone a client?",
      opts: [
        { k: "a", l: "The Client label on a company (or on a person with no company). Moduo suggests it when a Tasks project names them as the client, and suggests Past client after 6 months with no open work", see: "3a" },
        { k: "b", l: "Nothing to set: anyone a Tasks project names as client is a client" },
        { k: "c", l: "A separate Client record type" },
      ], rec: "a",
      why: "Evidence: vendor docs, internal seams. Tasks, Chat and Home each assume “a client” but Contacts has no flag (audit §3.7 conflict 4). Moxie, Accelo and Teamwork hang people off the organisation with a status; HoneyBook moves it on events. Here the moves are suggestions, never automatic." }] },
    { id: "K17", t: "What the company page shows", cut: "Alpha", parts: [{ k: "q", q: "Which blocks make the account view?",
      opts: [
        { k: "a", l: "Header with labels and owner; a Needs you card that hides when empty; people with role and each one's last talk; open work (projects, waiting on them vs on us); pipeline entries; hours; one timeline for everyone with “via”", see: "3a" },
        { k: "b", l: "Today's company page plus the missing hours report" },
      ], rec: "a",
      why: "Evidence: vendor docs (Moxie client workspace, Accelo company view, Dubsado's self-hiding card), code audit C5 (no hours on the company today)." }] },
    { id: "K18", t: "An owner per company", cut: "Alpha", parts: [{ k: "q", q: "Does a company have an owner?",
      opts: [
        { k: "a", l: "Yes, one teammate, shown in the header and used by “Your accounts” in Needs you. Work contacts without a company can have one too" },
        { k: "b", l: "No owner" },
      ], rec: "a",
      why: "Evidence: client-work lane S1 job 13 (who owns the account). Agency evidence is thin (4 sources), so this is judgment more than proof." }] },
    { id: "K19", t: "A person who changes company", cut: "Alpha", parts: [{ k: "q", q: "How many companies can a person have?",
      opts: [
        { k: "a", l: "One current company plus “Previously at”. No company is fine" },
        { k: "b", l: "Several at once, each with a role (Accelo's affiliations)" },
      ], rec: "a",
      why: "Evidence: code audit (the database keeps one company per person since 2026-10-20), judgment. Job changes are common; working for two companies at once is rare for the first user." }] },
  ] },

  { id: "g4", f: 4, sub: "Pipelines and lists. The same four cases run through every option: Halden with two open opportunities, 50 cold leads, a personal user, no second kind of project, no drift into a database.", calls: [
    { id: "K20", star: true, t: "How Contacts tracks a sale (and any other step-by-step process)", cut: "Alpha", parts: [{ k: "q", q: "Which shape?",
      opts: [
        { k: "a", l: "Lists that can have stages. One idea for groups and pipelines: any list can add stages and turn on value and close date. An entry is a person or company, optionally named, so a company can sit in a list twice", see: "4a" },
        { k: "b", l: "Deals: a deal record in one Sales pipeline, plus plain lists for groups (Mike's v4)", see: "4b" },
        { k: "c", l: "No pipeline record: a stage on the company plus a pitch project in Tasks that becomes the delivery project", see: "4c" },
        { k: "d", l: "No pipeline at alpha; connect an outside CRM" },
      ], rec: "a",
      why: "Evidence: vendor docs, internal seams, judgment; the lanes disagree. Client tools for agencies skip deals (Plutio, Teamwork, Basecamp; Moxie: “You do not need an opportunity… for every engagement”), which points to c. Every light CRM has a stage board, and Attio and folk keep the stage on list membership, which points to a. Cases: two Halden opportunities: a, b and c all work. 50 cold leads without 50 projects: a and b work, c doesn't. Personal user never sees it: all work. No second kind of project: a and b work, c doesn't. No drift into a database: b and c are safe; a is safe only if lists keep a fixed set of fields. a also covers podcast guests, fundraising, hiring and Mail recipients with one word. Its weak spot: the word “deal” never appears. Agency evidence is thin (4 sources). With K67 a, this is also how a pipeline appears: a list that grew stages, so nobody meets one they didn't make." }] },
    { id: "K21", star: true, t: "The word for a named set of people", cut: "Alpha", parts: [{ k: "q", q: "What do we call it?",
      opts: [
        { k: "a", l: "Lists", see: "4d" },
        { k: "b", l: "Groups (the database's and Mail call 16's word)" },
        { k: "c", l: "Segments" },
      ], rec: "a",
      why: "Evidence: internal seams. “Group” already means “Group by” in every Display menu and sits next to Teams. Mail call 16 said recipient groups come from Contacts' tags; this changes it: Mail's To field takes Lists." }] },
    { id: "K22", t: "Tags once Lists exist", cut: "Alpha", parts: [{ k: "q", q: "What happens to tags on contacts?",
      opts: [
        { k: "a", l: "Tags stay as the app-wide labels you filter by; Lists are the sets you send to, share and give stages" },
        { k: "b", l: "Contacts drop tags; Lists only" },
        { k: "c", l: "A list is a tag with its own page (one thing)" },
      ], rec: "a",
      why: "Evidence: code audit, judgment. Tags are shared with Tasks and Notes and people already filter by them; tags can't carry sharing or a recipient list." }] },
    { id: "K23", t: "More than one pipeline", cut: "Alpha", parts: [{ k: "q", q: "How many lists with stages can a workspace have?",
      opts: [
        { k: "a", l: "As many as you like: Sales, Podcast guests, Hiring" },
        { k: "b", l: "One Sales pipeline per workspace at alpha (Mike's v4)" },
      ], rec: "a",
      why: "Evidence: user voice (multiple pipelines, 22 votes in Twenty), judgment: with K20 a, any list can have stages anyway." }] },
    { id: "K24", t: "Winning and losing", cut: "Alpha", parts: [{ k: "q", q: "What happens when an entry reaches Won?",
      opts: [
        { k: "a", l: "Moduo asks once: “Make Halden a client?” and “Start a project for this?”, carrying the entry's notes, files and people into the project. Lost asks for a short reason", see: "4a" },
        { k: "b", l: "Both happen automatically" },
        { k: "c", l: "Nothing; you do both yourself" },
      ], rec: "a",
      why: "Evidence: vendor docs (Capsule and Copper hand a won sale to a delivery project), Mike's v4, the suggest-never-auto rule." }] },
    { id: "K25", t: "Entries that sit too long", cut: "Alpha", parts: [{ k: "q", q: "How does a stuck entry show?",
      opts: [
        { k: "a", l: "A quiet “12 days in Proposal” on the card; an entry with no next step joins Needs you. No colour", see: "4a" },
        { k: "b", l: "The card turns red after a set number of days per stage (Pipedrive's “rotting”)" },
      ], rec: "a",
      why: "Evidence: your design rules (no red as decoration); Needs you already carries the nudge." }] },
  ] },

  { id: "g5", f: 5, sub: "Needs you: the full list of what's due. K26 a makes it the front page; K26 d puts its top items above People as Coming up. Home's People to reach shows the same list.", calls: [
    { id: "K26", star: true, t: "Where Contacts opens", cut: "Alpha", parts: [{ k: "q", q: "What do you see when you open Contacts?",
      opts: [
        { k: "a", l: "Needs you: next steps due, reach out, quiet clients, dates this week, to review (new people, duplicates, suggested labels). Empty sections hide; the same list feeds Home's People to reach", see: "5a" },
        { k: "b", l: "People; Needs you is one item in the left panel" },
        { k: "c", l: "No Needs you in the module; Home only (today)" },
        { k: "d", l: "People, with Coming up on top: what's due soon (reminders and next steps, reach-outs, birthdays a week ahead as K31 says), shown only when there's something. See all opens the full list (frame 5, called Coming up too). After the first visit, Contacts reopens where you left off", see: "11b" },
      ], rec: "d",
      why: "Evidence: code audit (W3: the module has no “who needs me” surface), vendor docs (Dubsado's card hides when there's nothing), Home H11 already merges the two widgets into People to reach. Changed on 12-08 after your simple-first note: a front page of follow-ups suits Ada's studio but puts off someone who keeps birthdays; d gives both the same opening screen (K67). See 11e for the studio's version. With K4 d, Coming up is the left panel's top row instead (12a), it opens in the centre, and Contacts reopens on whoever you had open." }] },
    { id: "K27", t: "Review one card at a time", cut: "Alpha", parts: [{ k: "q", q: "Is there a way to go through Needs you quickly?",
      opts: [
        { k: "a", l: "Review in the bottom bar: one person at a time with keyed actions (Write, Add a line, Snooze, Stop tracking, Next)", see: "5b" },
        { k: "b", l: "No; act from the list" },
      ], rec: "a",
      why: "Evidence: Mike's v4 Review mode, Mail's triage pattern (82b), the Obsidian plugin's one-at-a-time triage of untracked people." }] },
    { id: "K28", t: "When a client counts as quiet", cut: "Alpha", parts: [{ k: "q", q: "When does a client show under Quiet clients?",
      opts: [
        { k: "a", l: "21 days without anyone talking to them, and no next step" },
        { k: "b", l: "14 days without talking (today's Needs attention)" },
        { k: "c", l: "You set it per client" },
      ], rec: "a",
      why: "Judgment. Two weeks of quiet is normal mid-project; a next step means someone has it in hand. Editable later if it proves wrong. “Anyone” means anyone whose talk Moduo can see: with K10 b, a teammate's mail doesn't count." }] },
    { id: "K29", t: "What Needs you never does", cut: "Alpha", parts: [{ k: "q", q: "How loud is it?",
      opts: [
        { k: "a", l: "No red, no count on the module tab, no streaks. A late reach-out stays quietly in the list until you act or snooze", see: "5a" },
        { k: "b", l: "Late items turn red and count on the tab" },
      ], rec: "a",
      why: "Evidence: user voice (guilt and noise make people quit: “f it, who cares”; “No streaks, no guilt”), your quiet-notifications rule." }] },
  ] },

  { id: "g6", f: 6, sub: "Friends and family. Mara (a friend), a solo workspace, and Ola: a friend who became a client.", calls: [
    { id: "K30", star: true, t: "Keep in touch", cut: "Alpha", parts: [{ k: "q", q: "How does the reach-out rhythm work?",
      opts: [
        { k: "a", l: "Off until you set it on a person or a list (“Close friends: every 3 weeks”). Due = last real talk + rhythm; talking early resets it. It shows in Needs you, never as a push", see: "6a" },
        { k: "b", l: "On by default per label (Friends every 6 weeks, Family every 4)" },
        { k: "c", l: "Per person only, no lists" },
      ], rec: "a",
      why: "Evidence: user voice (10 sources praise cadences), vendor docs (Mesh rhythms per group, Dex resets on contact). Opting in avoids nudges about people you barely know (“Wish HB to <person I've never talked to>”)." }] },
    { id: "K31", star: true, t: "Birthdays and other dates", cut: "Alpha", parts: [{ k: "q", q: "How do dates remind you?",
      opts: [
        { k: "a", l: "Birthdays and any dated field (anniversary, a child's birthday) show in Needs you a week ahead and on Calendar. A notification only if you ask for it on that person", see: "6a" },
        { k: "b", l: "A notification on the day for every birthday" },
      ], rec: "a",
      why: "Evidence: user voice: “never forget a birthday” is the top personal job (19 sources). Today a birthday shows a countdown but nothing reminds (audit T8)." }] },
    { id: "K32", star: true, t: "People linked to people", cut: "Alpha", parts: [{ k: "q", q: "How do you record Mara's partner and daughter?",
      opts: [
        { k: "a", l: "“Knows” links between two people with a label (partner, child, parent, sibling, friend, colleague, introduced by, reports to), shown on both. The other person can be a name only", see: "6a" },
        { k: "b", l: "Plain text, as in Apple and Google Contacts" },
        { k: "c", l: "Later" },
      ], rec: "a",
      why: "Evidence: user voice. The one wish of a Google Contacts convert: relations “hyperlinked with other contacts instead of being just text fields”. Relationships are Monica's most-asked feature after sync. Moduo's links do this natively." }] },
    { id: "K33", t: "A personal record's words and order", cut: "Alpha", parts: [{ k: "q", q: "Does a friend's page look like a client's?",
      opts: [
        { k: "a", l: "No. Personal records never show pipeline, owner, account or lead words; Dates, Keep in touch, Next time, Knows and Notes come first", see: "6a" },
        { k: "b", l: "One page layout for everyone" },
      ], rec: "a",
      why: "Evidence: user voice: a sales-style CRM for friends feels “cold, cynical and controlling” (4 sources on the stigma)." }] },
    { id: "K34", t: "How you met", cut: "Alpha, small", parts: [{ k: "q", q: "Is there a place for where and through whom you met?",
      opts: [
        { k: "a", l: "An optional Met field: where, when, through whom (the “through” links a person). For work contacts it doubles as the lead source" },
        { k: "b", l: "No field; write it as a line" },
      ], rec: "a",
      why: "Evidence: user voice (networkers and consultants, 4 sources; “record details such as whos reference that person was”), client-work lane (lead source)." }] },
    { id: "K35", t: "A workspace of one", cut: "Alpha", parts: [{ k: "q", q: "What changes when you're alone in the workspace?",
      opts: [
        { k: "a", l: "No lock, no sharing words, nothing about teammates or owners", see: "6b" },
        { k: "b", l: "The same page as in a team" },
      ], rec: "a",
      why: "Evidence: Mike's v4, quiet UI rule." }] },
  ] },

  { id: "g7", f: 7, sub: "Adding people: one capture, suggestions from the people you already talk to, Mail's Add as contact.", calls: [
    { id: "K36", star: true, t: "One way to add a contact", cut: "Alpha", parts: [{ k: "q", q: "What happens on ⌘N in Contacts, or ⌘⇧K anywhere?",
      opts: [
        { k: "a", l: "Capture's Contact type reads a sentence (“Eirik Dahl, CTO at Halden, eirik@halden.no, met at Oslo Design Week”) into fields you check before saving. The old New contact dialog goes, and so does the Contacts-only ⌘K palette in Mike's v4 (⌘K stays the app's search)", see: "7a" },
        { k: "b", l: "Keep the dialog and upgrade it (the v3 fix pack's choice)" },
      ], rec: "a",
      why: "Evidence: code audit (W4: two ways in, two behaviours), user voice (Cardhop's “smart parsing” praised; entry must take seconds). Reverses the v3 fix pack's call (c), which you ratified." }] },
    { id: "K37", star: true, t: "People you've only emailed", cut: "Alpha", parts: [{ k: "q", q: "Who becomes a contact on their own?",
      opts: [
        { k: "a", l: "Nobody. Your Mail and Calendar know everyone you exchange mail or meetings with (for matching and autocomplete), but they stay out of Contacts until you add them. “People you talk to” suggests the ones you write to often, with the reason. Only you see your suggestions", see: "7b" },
        { k: "b", l: "Everyone you write to becomes a contact (Macro, Attio)" },
        { k: "c", l: "Only people you add by hand; no suggestions" },
      ], rec: "a",
      why: "Evidence: vendor docs (Google's “Other contacts” split), user voice (auto-import that floods the list made people quit; auto-capture can drag doctors and family into a work workspace). The suggestions come from your own mail on your computer, so each teammate sees their own." }] },
    { id: "K38", t: "Bookings and unknown guests", cut: "Alpha", parts: [{ k: "q", q: "What happens when someone new books you?",
      opts: [
        { k: "a", l: "Keep today's behaviour (a booking makes or matches a contact), and a new one lands in To review so you can label or dismiss it" },
        { k: "b", l: "A booking only suggests a contact" },
      ], rec: "a",
      why: "Evidence: code audit (bookings already create contacts), client-work lane (the inquiry is the first touch)." }] },
    { id: "K39", t: "Companies from email domains", cut: "Alpha", parts: [{ k: "q", q: "When does adding a person add a company?",
      opts: [
        { k: "a", l: "A work address offers the company (found, or made from the domain); gmail-type addresses never make companies", see: "7a" },
        { k: "b", l: "Always make one from the domain" },
      ], rec: "a",
      why: "Evidence: vendor docs (Attio and Macro skip personal domains), code audit (today's domain hint)." }] },
  ] },

  { id: "g8", f: 8, sub: "Import, merge and duplicates: the first five minutes of the module.", calls: [
    { id: "K40", star: true, t: "Import at alpha", cut: "Alpha", parts: [{ k: "q", q: "Where can people come from?",
      opts: [
        { k: "a", l: "CSV, vCard (Apple Contacts exports it) and Google Contacts (pick which labels), each with a merge preview. Nothing ever writes back to your phone or Google", see: "8a" },
        { k: "b", l: "CSV only (today)" },
        { k: "c", l: "Ongoing two-way sync with Google and iCloud" },
      ], rec: "a",
      why: "Evidence: user voice: import, dedupe and sync failures draw the angriest reviews (9 sources: “nuked my phone's contacts”, “scrambled my existing list of more than 8,000 contacts”)." }] },
    { id: "K41", t: "Keeping in sync with your phone's address book", cut: "Later", parts: [{ k: "q", q: "After alpha, does Contacts stay in sync with Google or iCloud?",
      opts: [
        { k: "a", l: "Later: one-way from Google for chosen labels; writing back is a separate opt-in" },
        { k: "b", l: "Never; import only" },
        { k: "c", l: "At alpha" },
      ], rec: "a",
      why: "Evidence: user voice (selective sync is wanted: “enough to identify callers… but not much more”). Apple contact notes need a permission Apple grants, so iCloud is the harder half." }] },
    { id: "K42", star: true, t: "Merge", cut: "Alpha", parts: [{ k: "q", q: "How do two Eiriks become one?",
      opts: [
        { k: "a", l: "Merge: pick which value wins per field; everything linked moves to the one you keep and old links point to it. Undo right away, and restore from Deleted for 30 days", see: "8b" },
        { k: "b", l: "Macro's merge: final, no undo" },
      ], rec: "a",
      why: "Evidence: code audit (T4: the duplicates banner leads nowhere; MOD-363), user voice (Monica's merge request open since 2018: “this basic but key feature is still missing”)." }] },
    { id: "K43", t: "Where duplicates show up", cut: "Alpha", parts: [{ k: "q", q: "How are possible duplicates offered?",
      opts: [
        { k: "a", l: "In Needs you, under To review, only when there are some; each pair says why it was flagged, with Merge and “Not the same person”", see: "8c" },
        { k: "b", l: "A banner above the list (today)" },
      ], rec: "a",
      why: "Evidence: vendor docs (folk's duplicates view exists only when needed and offers “Don't merge”), code audit T4." }] },
    { id: "K44", t: "Export", cut: "Alpha", parts: [{ k: "q", q: "What can you take out?",
      opts: [
        { k: "a", l: "Everything, from Settings or any selection: CSV and vCard with notes, lines and the titles of linked tasks" },
        { k: "b", l: "One vCard at a time (today)" },
      ], rec: "a",
      why: "Evidence: user voice: export is a trust signal before people start (6 sources: “try exporting those records, including notes and tasks, before you pay”)." }] },
  ] },

  { id: "g9", f: 9, sub: "Who sees what. Ada and Tom run Fieldwork Studio; Eirik is a shared client; Mara is Ada's friend.", calls: [
    { id: "K45", star: true, t: "Who sees a new contact", cut: "Alpha", parts: [{ k: "q", q: "What is the default?",
      opts: [
        { k: "a", l: "Work contacts are shared with the workspace; personal contacts (Friend, Family) are yours alone. Every contact has a Share control", see: "9b" },
        { k: "b", l: "Everything private until you share it (today), with a Share control added" },
        { k: "c", l: "Everything shared with the workspace" },
      ], rec: "a",
      why: "Evidence: code audit, user voice. Today every new contact is private and no page can share it (audit T5), so two partners can't see each other's clients. Teammates seeing your friends is the biggest trust risk for personal users; permission questions dominated Macro's launch." }] },
    { id: "K46", star: true, t: "What a teammate sees of my mail with a shared client", cut: "Alpha", parts: [{ k: "q", q: "Tom opens Eirik. What of Ada's mail with Eirik does he see?",
      opts: [
        { k: "a", l: "That a thread exists: who, when and the subject. The body only if Ada shares the thread", see: "9a" },
        { k: "b", l: "Nothing (today: mail links are visible only to their owner)" },
        { k: "c", l: "Everything" },
      ], rec: "a",
      why: "Evidence: user voice (“Seeing all emails from all employees related to a single client”, S8, against privacy, 12 sources), vendor docs (Twenty's three levels: metadata, subject, everything). Mail v4 decides how a thread is shared; this only sets what the contact page shows. Needs K10 a: a mail link is visible only to its owner (PERM-0), so the who, when and subject come from the shared line, not the link (Mike-side)." }] },
    { id: "K47", star: true, t: "Private notes on a shared contact", cut: "Alpha", parts: [{ k: "q", q: "Ola, your friend, becomes a client. What happens to your notes about his kids?",
      opts: [
        { k: "a", l: "Any contact can hold lines and notes marked Only you next to shared ones. When a Friend gets a work label, Moduo asks to share the contact and keeps every earlier note private", see: "6c" },
        { k: "b", l: "A contact is either all shared or all private" },
      ], rec: "a",
      why: "Evidence: personal-CRM lane (“work notes shared, personal notes private”), code audit (a private-notes table already exists with no screen, C11)." }] },
    { id: "K48", t: "Sharing with specific people", cut: "Later", parts: [{ k: "q", q: "Can you share one contact with Tom only?",
      opts: [
        { k: "a", l: "Later. At alpha: the workspace, or only you" },
        { k: "b", l: "At alpha, with a people picker" },
      ], rec: "a",
      why: "Judgment: two levels cover the first user; a people picker adds a second sharing model next to Lists." }] },
    { id: "K62", t: "When a teammate leaves", cut: "Alpha", parts: [{ k: "q", q: "Tom leaves Fieldwork Studio. What happens to the contacts he made?",
      opts: [
        { k: "a", l: "Shared contacts stay. Work contacts he kept to himself pass to the owner, still private, to share or delete. His personal contacts (Friend, Family) and his Only you lines leave with him and are never handed over" },
        { k: "b", l: "Everything he made passes to the owner, as his notes and buckets do today" },
        { k: "c", l: "Everything only he could see leaves with him; before removing him, the owner is told how many work contacts that is" },
      ], rec: "a",
      why: "Evidence: code audit (read from the code, not run): removing a member hands their private notes and buckets to the owner but not their contacts, so contacts only they could see reach nobody. Client relationships belong to the business; friends and Only you lines never do (K45, K47)." }] },
    { id: "K63", star: true, t: "Where friends live if you work in a team", cut: "Alpha", parts: [{ k: "q", q: "Ada works in Fieldwork Studio. Where does she keep Mara, her friend?",
      opts: [
        { k: "a", l: "In the same workspace, Only you (the lock), as drawn", see: "6a" },
        { k: "b", l: "In a personal workspace of her own; Fieldwork Studio holds work contacts only. A friend who is also a client is two records", see: "6b" },
        { k: "c", l: "Either: the first time she adds a Friend in a team workspace, Contacts offers a personal workspace once" },
      ], rec: "a",
      why: "Evidence: judgment, code audit (contacts and links belong to one workspace; two workspaces never share a record). No research lane weighed this (audit blind spot 4). a keeps one place and one record per person but asks people to trust the lock; b makes the privacy line a wall, but splits a friend who is also a client (audit journey 1f) and needs a second workspace." }] },
    { id: "K65", t: "When the first teammate joins", cut: "Alpha", parts: [{ k: "q", q: "Ada has used Moduo alone for months and invites Tom. What does he see?",
      opts: [
        { k: "a", l: "The invite says it before it's sent: “Tom will see your 140 work contacts. Your 86 personal contacts stay yours”, with Review to change any" },
        { k: "b", l: "Nothing until Ada shares, contact by contact or in bulk" },
        { k: "c", l: "Every work contact, with no word about it" },
      ], rec: "a",
      why: "Evidence: judgment, Mike's v4 (no lock while solo). With K45 a, work contacts already belong to the workspace, so the second member sees them at once; saying so at the invite keeps it from being a surprise." }] },
  ] },

  { id: "g10", f: 10, sub: "Contacts outside Contacts: one person card in every module, Calendar prep, Home.", calls: [
    { id: "K49", star: true, t: "One person card for every module", cut: "Alpha", parts: [{ k: "q", q: "Who builds the person card Mail, Calendar, Chat and Tasks show?",
      opts: [
        { k: "a", l: "Contacts ships one Person view; Mail (Contact ⌥1), Calendar (a guest), Chat (a direct message) and Tasks (a client) show it in their right panel. Mail's own Contact view retires", see: "10a" },
        { k: "b", l: "Each module keeps its own" },
      ], rec: "a",
      why: "Evidence: code audit (W6: Contacts offers no view, so Mail built its own), Mail v4 (Contact is Mail's default view)." }] },
    { id: "K50", t: "Meeting prep", cut: "Alpha", parts: [{ k: "q", q: "What does Calendar's “Before this meeting” take from Contacts?",
      opts: [
        { k: "a", l: "For each guest who is a contact: Next time, last talked, open work, and your latest thread with them", see: "10b" },
        { k: "b", l: "Last talked only" },
      ], rec: "a",
      why: "Evidence: internal seam (Calendar C26 asks for last met, next meeting and the latest thread), K13." }] },
    { id: "K51", t: "Home widgets from Contacts", cut: "Alpha", parts: [{ k: "q", q: "Which widgets does Contacts ship?",
      opts: [
        { k: "a", l: "People to reach (the merged Needs attention and Reconnect), Pipeline, Dates, Clients (Home's Portfolio)", see: "10c" },
        { k: "b", l: "People to reach only" },
      ], rec: "a",
      why: "Evidence: internal seams (Home H11, W20, W24)." }] },
    { id: "K52", t: "The hover card for @mentions", cut: "Alpha", parts: [{ k: "q", q: "What does hovering @Eirik show anywhere?",
      opts: [
        { k: "a", l: "Photo, name, role and company, last talked, open tasks" },
        { k: "b", l: "Today's card: role, company, email" },
      ], rec: "a",
      why: "Evidence: internal seam (Tasks call 55 asked for this card)." }] },
    { id: "K64", t: "Mail's own people lists", cut: "Alpha", parts: [{ k: "q", q: "Mail keeps its own lists of people (Priority, Screener decisions, blocked senders). How do they meet Contacts?",
      opts: [
        { k: "a", l: "Mail keeps them. A person's page shows “Priority in Mail” or “Blocked in Mail” and lets you switch it there: one list, Mail's" },
        { k: "b", l: "Priority becomes a Contacts list that Mail reads" },
        { k: "c", l: "Separate, as today: nothing on the person" },
      ], rec: "a",
      why: "Evidence: internal seam (Mail v4 keeps these lists in its settings, call 12, and they hold senders who aren't contacts), audit blind spot 5. Two lists of who matters would drift; moving Mail's list into Contacts reopens a ratified Mail spec." }] },
  ] },

  { id: "rest", n: "Agents, alerts, keys, pictures", sub: "Cross-cutting calls with no frame of their own.", calls: [
    { id: "K53", t: "What agents can do in Contacts (MCP)", cut: "Alpha", parts: [{ k: "q", q: "Which tools does the connector offer?",
      opts: [
        { k: "a", l: "The full set: companies, fields, lists and stages, lines, next steps, merge with a preview, find by email, Needs you, export" },
        { k: "b", l: "Today's 10 tools, fixed (agents stop making everyone a Lead)" },
      ], rec: "a",
      why: "Evidence: vendor docs (MCP is now on every light CRM's free plan; the AI-native CRMs ship schema, history, merge and analyse-before-write tools), code audit (§1.6 gaps, T7)." }] },
    { id: "K54", t: "Agent changes", cut: "Alpha", parts: [{ k: "q", q: "When an agent edits a contact, what happens?",
      opts: [
        { k: "a", l: "It lands at once, signed “via Claude” (or the agent's name) on the timeline, and can be undone" },
        { k: "b", l: "It waits as a suggestion until someone approves it" },
      ], rec: "a",
      why: "Evidence: user voice (2026 builders label agent writes and are undecided about approval steps), judgment: approvals for every write make agents useless for logging, the job people want them for." }] },
    { id: "K55", star: true, t: "Notifications from Contacts", cut: "Alpha", parts: [{ k: "q", q: "What can notify you?",
      opts: [
        { k: "a", l: "Only: someone @mentions you on a contact; a teammate moves a pipeline entry you own; a date you asked to be told about. Reach-outs and next steps stay in Needs you" },
        { k: "b", l: "Those, plus a morning summary of reach-outs and dates" },
        { k: "c", l: "None at all" },
      ], rec: "a",
      why: "Evidence: user voice (notification noise made people unsubscribe: “unsolicited task reminders and summaries”), your quiet-notifications rule." }] },
    { id: "K56", t: "Keys", cut: "Alpha", parts: [{ k: "q", q: "Which keys does Contacts claim? (Press ? in the prototype to see the sheet.)",
      opts: [
        { k: "a", l: "The prototype's set: j k move, ↩ open, ⌘↩ full page, w write (opens Mail's composer), l add a line, n next step, L add to a list, x select, ⌘⇧M merge. Checked again in your full shortcut pass" },
        { k: "b", l: "Arrows and Enter only until the shortcut pass" },
      ], rec: "a",
      why: "Evidence: code audit (W2: no module keys today), user voice (speed is a cheap win against slow incumbents). Keyboard demand itself is thin (2 sources)." }] },
    { id: "K57", t: "Logos, photos and enrichment", cut: "Alpha", parts: [{ k: "q", q: "Where do pictures and extra facts come from?",
      opts: [
        { k: "a", l: "Company logos from the company's own website, photos from an import or an upload. No enrichment from data brokers" },
        { k: "b", l: "Initials only" },
        { k: "c", l: "Paid enrichment (job titles, company size) from a provider" },
      ], rec: "a",
      why: "Evidence: user voice (little demand from small and personal users, open anger at scraping; a would-be user walked away over ads on contact data), your avatar rule (photos first, initials as fallback)." }] },
    { id: "K58", t: "The module's name", cut: "Alpha", parts: [{ k: "q", q: "What is the module called?",
      opts: [
        { k: "a", l: "Contacts" },
        { k: "b", l: "People (collides with workspace members)" },
        { k: "c", l: "CRM (reads as a sales tool to personal users)" },
      ], rec: "a",
      why: "Evidence: user voice (“CRM seems designed principally as a sales tool”), judgment." }] },
    { id: "K60", t: "Teammates as contacts", cut: "Alpha", parts: [{ k: "q", q: "Are workspace members contacts?",
      opts: [
        { k: "a", l: "No. Members show as themselves (owner, “Team” in last talked, Knows links), never in the People list. Mail's “Your team” comes from the workspace's own domain" },
        { k: "b", l: "Yes, as Mike's v4 proposed: every member is a Teammate contact automatically" },
      ], rec: "a",
      why: "Evidence: internal seam (Tasks: “a person assigns, a contact links”), judgment: two records for one teammate would drift apart." }] },
    { id: "K66", t: "Contacts and the plans", cut: "Alpha", parts: [{ k: "q", q: "Which parts of Contacts depend on the plan?",
      opts: [
        { k: "a", l: "None. Everything in Contacts is on every plan, Free included; sharing words appear only once a second person joins" },
        { k: "b", l: "Pipelines (Lists with stages) and Google import on paid plans only" },
      ], rec: "a",
      why: "Evidence: product brief §5 (“you pay for the people you have”; Free is a real tier). Pricing is yours; this only keeps Contacts out of the plan table unless you want it there." }] },
  ] },
];
