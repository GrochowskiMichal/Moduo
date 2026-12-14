# Contacts v4: the rebuild plan

> **Status (2026-12-14): round 1 is half answered, and K4 is drawn a third time as frame 13, One screen (your and Mike's idea). Phase 1 (design, with Maciej). No product code, no migrations.**
> - **Open the prototype:** https://claude.ai/artifact/HPJjFVC2tv2xA9Z5AMrfqK (artifact `84af81cd-7c3f-444c-a08c-0af55eafd6d2`, private to you; answers save to its `answers1` collection, which only you can write). Since 2026-12-14 it shows one decision at a time on the right: click an option and its screen comes up, with a line saying what to click and an outline on it; Pick saves the option you're looking at. All decisions lists every call; View holds the states, light and dark, density and every screen to browse. Press ? for keys.
> - **76 calls, K1 to K76**, 28 marked ★. Answer the ★ ones first; the rest follow from them. Every call is also written out in §8 with its evidence.
> - **Your morning note (2026-12-08), before answering:** Contacts, like all of Moduo, must feel "clean, simple and easy to use for first visitors", "clean and simple until someone actually needs all of the more advanced stuff"; someone who keeps contacts and birthdays shouldn't meet pipelines and views. Answered with **frame 11, Simple first** (the same screen on Day 1, in Week 3 and on Day 90; the prototype now opens on it), **§4.0**, new calls **K67★** (how the deeper parts appear) and **K68** (Contacts' welcome), and changed recommendations: **K6 c** (rows before columns), **K26 d** (open on People with Coming up on top), plus wording in K1, K4, K7 and K20. Frames 1 to 10 still draw everything at once.
> - **Your first answers (2026-12-08 evening, recorded in §8.2):** K1 b, K2 b, K3 a (you were unsure: some people keep work and personal in separate workspaces, freelancers blend them; you followed the recommendation, so it's the agent's choice, confirmed for building and revisitable), K67 a, K68 a (the welcome looked too small: redrawn larger, 11a). **K4 stopped you:** you liked today's page, where a client's whole workspace is in the centre and its tasks, mails and notes open on the right, but its left panel was messy and boxed in pipelines, lists and views; the cleaner split leaves Day 1's left panel one row long. Answered with **frame 12, Both worlds** (key B; the prototype opens on it) and **§4.2**: candidate A, "your people on the left", is the new K4 d (recommended); B, "the list follows you", is K4 e. **Next: your K4 answer only.** K5, K6, K7, K14 and K26 still describe K4 a's panels; they get re-cut to match your answer before you go on.
> - **Your and Mike's note (2026-12-14), before answering K4:** one screen has to work for both someone with a few close contacts and a studio doing CRM work, "no two surfaces". You like a contact in the centre with context on the right, and for CRM work a list in the centre with a preview on the right, with a way to move the previewed contact to the centre. Your idea: People and Companies as expandable sections in the left panel whose name opens the list in the centre even when collapsed. Drawn as **frame 13, One screen** (7 variants, press O): it is K4 f (recommended), Notes' tree rule applied to People and Companies (a click on the word opens the list, the arrow shows the names). Its details are **K69 to K76**, and a **Walkthrough** (the first card in the decision panel: six jobs, two sides, one rule) is how you and Mike decide it. **Next: the walkthrough with Mike, then K4 and K69 to K76.** K5, K6, K7, K14 and K26 still get re-cut after K4.
> - **Research** is in `research/` (9 lanes, all committed): Macro, light CRMs, personal CRMs, client-work tools, user voice from forums and reviews, user voice where Reddit was meant to be, the code audit, the visual audit, and the journeys and gaps audit. Reddit itself was unreachable from every tool tonight (§3).
> - Branch `t/maciej/contacts-replan` (from `origin/maciej` @ f7fa8a4fd), worktree `.claude/worktrees/contacts-replan`.
> - Your ask (2026-12-08): revamp Contacts into something closer to a real CRM built on Moduo's modules, serving client work and personal contacts, informed by competitors (Macro first), user research and a gap analysis including visual coherence. "I want this pass to be the last one before we release an alpha version."
> - **Since the first draft:** a ninth lane (`research/journeys-and-gaps.md`) walked six people through a normal week. It corrected one technical decision: mail stays on each person's computer, so linking happens there, and K10 now carries the option that keeps the brief's promise word for word. It added K62 to K66; its 25 gaps, 17 lane disagreements and 44 edge cases are mapped in §8.1 and §8.3. Its member-removal finding was read from code, not run.
> - Absorbs Mike's unratified **Contacts v4 direction (2026-10-16)**: each element is a call here (coverage table, §8.1), so your answer is the record.
> - **Re-entry point for a fresh session:** this status block, then §8 (the calls) and §9 (what happens next).

## 0. How to read this

| § | What it covers |
| --- | --- |
| §1 | Diagnosis: what Contacts is today, what's strong, what's broken |
| §2 | The benchmark in one table |
| §3 | What people want and why they quit |
| §4 | The proposed shape of Contacts v4 |
| §5 | What only Moduo can do |
| §6 | Technical decisions the agent takes (never asked), and agent's choices you can overturn |
| §7 | For Mike, and the seams with other modules |
| §8 | The calls (K1 to K76), the coverage tables, and the edge cases (§8.3) |
| §9 | What happens next |

**Who decides:** you decide product (features, UX, UI, copy, keys, feel). Mike owns systems. Choices the agent made are marked "agent's choice" and stay revisitable.

**Evidence tags.** Every call says what its evidence is: **user voice** (people's own words on forums, reviews, GitHub), **vendor docs** (what competitors ship), **code audit** (what Moduo does today), **internal seam** (what another module's plan expects), or **judgment** (mine, with no outside proof). Where evidence is thin, the call says so. The thinnest areas: agencies (4 first-person sources, 2 of them from 2014 to 2016), client portals (none), and Macro's CRM (no user has reviewed it anywhere reachable).

## 1. Diagnosis

### 1.1 What Contacts is today

A two-pane address book with a long record page. The left panel holds the whole list (People or Companies, search, filters, letter headers). The centre shows one contact as a single column: header, action row, details card, five always-shown linked sections, client work, activity. The right panel has one view (Notes) and nothing to switch to. Full inventory: `research/current-state.md` §1.

### 1.2 Why it fell behind (root cause)

Contacts was specified in June 2026 **for the spine, not for a person**: "the spine's proof of concept", about 90% roll-up, almost no depth of its own. Its one big moment, a page that fills itself, depends on other modules making links. They mostly don't: Mail doesn't link a contact as it syncs, Calendar guests aren't matched, and payments will never come. So a contact is usually a page of empty promises.

Every later round bolted depth onto that record one field at a time, without ever deciding **what a person is to you** or **who can see them**: custom fields arrived, status became optional, the right panel was removed and a Notes view put back, sharing went private by default with no share control. Meanwhile the audience moved under it: solo operator (June), small agency first (October 21), and now friends and family too (your 12-08 ask). An optional sales status on a spine-first record can't serve "my clients", "my partner's clients" and "my sister" at once.

### 1.3 What's strong (keep all of it)

1. **The write layer:** every change is one checked operation with activity and a real Undo.
2. **The record shape:** labelled multi-value emails, phones, addresses, links and dates; custom fields; avatars. iOS-grade.
3. **The linking machinery:** typed links, suggestions that never apply themselves, drag to link, `@` and `/contact`, the company roll-up with "via".
4. **Search and deep links:** on the global search with access checks and typo tolerance.
5. **Tested helpers:** vCard export, CSV import with a dedupe preview, paste-to-parse, the duplicate finder. 18 unit test files, 6 end-to-end specs.
6. **The quiet tone:** no red, no "log activity" button, duplicates warn but never block.

### 1.4 What's broken, by kind

| Kind | The worst of it | Audit refs |
| --- | --- | --- |
| **Structure** | The left panel is the list, so there is no navigation. The record is one long column with a page-wide Edit mode. The right panel has one view. No idea of relationship, client or circle. | S1 to S7 |
| **Trust bugs** | Editing a phone number counts as "talking"; emailing doesn't. Follow-ups have no date, so they never surface. Empty sections promise mail that won't link and payments that won't come. The duplicates banner can't merge. New contacts are private with no way to share, so two partners can't see each other's clients. Agents make everyone a Lead. Birthdays "drive reminders" that don't exist. | T1 to T10 |
| **Missing** | Lists and groups (tables exist, no screen), merge that moves links, the by-address read Mail needs, calendar guest matching, hours on the company, relationship and keep-in-touch, vCard and Google import, bulk actions, private notes (table exists, no screen). | C1 to C12 |
| **Visual seams** | None of the Tasks v3 kit: hand-rolled two-line rows that ignore density, own letter headers, own activity trail, grey initials instead of photos, "·" in copy, ISO dates, no bottom-bar mode, no SidebarFooter. | V1 to V6; `research/visual-audit.md` S1 to S22 |
| **No way in** | Email opens the operating system's mail app. No module keys. "Who needs me" lives only on Home. ⌘N and ⌘⇧K open two different forms. Contacts offers no view to other modules, so Mail built its own. | W1 to W6 |

### 1.5 Mike's 2026-10-16 direction

Mike's unratified v4 direction (lenses per workspace, relationship labels, warmth, add in a sentence, Deals with one pipeline, Groups as lists with stages, peek, Review mode, keys, pinned facts) already aimed at the right gap: what a person is to you. The research agrees with most of it. Where it disagrees: lenses per workspace (can't serve an agency member's friends), a Contacts-only ⌘K (⌘K is the app's search), Deals next to Groups-with-stages (two ideas for one job). Every element maps to a call in §8.1.

## 2. The benchmark

Full tables: `research/macro.md`, `crm-light.md` (13-column matrix), `crm-personal.md`, `client-work.md`.

| Product | What it is | Take | Avoid |
| --- | --- | --- | --- |
| **Macro** (closest competitor) | All-in-one with an email-built CRM, team only. Mail you send to outside domains creates people and companies; pipelines are full databases with stages, revenue and formulas; 18 MCP CRM tools. | Contacts made from mail you *sent*, never from mail you received; personal domains never make companies; a Projects column that ties a deal to project work; merge with link redirects. | No personal side at all, no phone field, merge can't be undone, pipelines are Notion-style databases. No user has reviewed its CRM; its users' loudest question is per-person permissions. |
| **Attio** | Flexible CRM for small teams; free for 3. | Stage lives on list membership (one person, many lists); auto-create only people you've emailed or met; connection strength and "strongest teammate". | Learning curve ("isn't a plug-and-play solution"). |
| **folk** | Light, people-first CRM. | Per-group fields; a duplicates view that exists only when needed; every task lives on a record. | Deals behind higher tiers. |
| **Twenty** | Open-source CRM. | Three sharing levels for captured mail: metadata, subject, everything. Its users' top idea is WhatsApp sync; "quick log entries" is on the list. | Permissions complaints. |
| **Pipedrive, HubSpot** | Sales-floor CRMs. | Days in stage and a stage changelog. | Rotting cards in red, seat traps, "way too complicated for a small business". |
| **Dex, Mesh, Monica** | Personal CRMs. | Rhythm per group, due = last real talk + rhythm, remind once, relationships that link both ways ("Monica is Ross's sister"), opt-in tracking. | Morning digests, priority tiers, slow sync. Half the category shows signs of closing or pivoting. |
| **Moxie, HoneyBook, Dubsado, Plutio** | Client tools for freelancers and small studios. | Client = a status of the company; a self-hiding "needs you" card; event-driven status moves; one client workspace page. | Metering clients, password portals, weeks of setup. Most skip a deal object. |
| **Apple and Google Contacts** | The address book everyone already has. | Google's split between people you chose and "Other contacts" you only emailed; dates and relations on the card. | Relations are plain text, not links. |

**The light-CRM floor in December 2026** (what a 2 to 5 person team now takes for granted, `crm-light.md` §2), against Moduo today and v4 as proposed:

| Floor item | Moduo today | v4 (calls) |
| --- | --- | --- |
| People, companies, a stage board | People and companies; no board | Lists with stages (K20) |
| Mail and calendar captured onto the record | Not automatic | Exact-address links, made by Mail on each person's computer (K10); last talked (K9) |
| Tasks on records with dates | A dateless follow-up | Next step with a date (K12) |
| Send from the record | Opens the OS mail app | Moduo's composer (§6.2) |
| Duplicate prevention and merge | Warns, can't merge | Merge with undo (K42, K43) |
| Saved views with filters | None | Tasks' views and Display menu (§6.2) |
| An MCP server | 10 tools | The full set (K53) |
| Mobile app | Out of scope | Out of scope; MCP from a phone assistant is the bridge |
| Free or cheap for 2 to 3 people | Pricing v2 | Everything in Contacts on every plan (K66) |

## 3. What people want, and why they quit

Sources: `research/voice-forums.md` (27 HN threads, 11 Product Hunt sources, 10 App Store listings), `voice-reddit.md` (34 first-person sources from GitHub, Discourse forums, small-business forums, Lemmy), `crm-personal.md` §15 (701 HN comments). Counts are distinct sources, not people.

**About Reddit.** Reddit was unreachable tonight from every tool: web search returns an error for the domain, the page fetcher is refused, and the app's built-in browser blocks the site. No mirrors or workarounds were used. Firecrawl is available as a plugin you can add (it needs your own Firecrawl account); if you add it, a Reddit pass can be folded into round 2. Until then the user voice rests on about 80 non-Reddit sources.

### 3.1 The loudest themes

| Theme | Sources | In their words |
| --- | --- | --- |
| Too complex, built for sales teams | 13 + 8 | "They need a CRM. Not a Platform-that-is-also-a-CRM." |
| Privacy (friends' data, teammates seeing private things) | 12 + 6 | "I'm unwilling to give information about my relationship with friends and family" |
| Keep-in-touch rhythm and "how long has it been" | 10 + 8 | "Friends, best friends, and family have different cadences" |
| Logging is a second job | 9 + 8 | "the CRM becoming a graveyard because logging feels like a second job" |
| Capture from mail, calendar, messages | 9 + 7 | "It logs your Outlook emails on its own, and that is the part everyone forgets" |
| Import, dedupe and sync failures | 9 + 6 | "it nuked my phone's contacts" |
| A next step and a date on every open contact | 7 | "Every open contact gets a next step and a date." |
| Relationships between people (family, introduced by) | 6 + 11 | "The C in CRM for me is both parent and child." |
| Export and lock-in | 6 + 6 | "easy to put in your data and hard or impossible to get out" |
| The stigma of a "CRM for friends" | 4 | "it feels cold, cynical and controlling" |

### 3.2 Why people quit

1. Logging becomes a second job (8 sources).
2. Too much tool for the job (8).
3. It doesn't reach where conversations happen: mail, the phone's address book, WhatsApp (7).
4. Per-seat jumps and price rises (6).
5. Import makes a duplicate mess on day one (6).
6. Fear of lock-in (6), more a reason not to start.
7. No mobile capture (4). Out of scope for Moduo at alpha; name it as a known gap.

### 3.3 What the segments need

| Segment | Evidence | The core job |
| --- | --- | --- |
| Agency owner, 2 to 5 | Thin (4) | Pipeline plus a running record of each client, tied to delivery. "CRM & Project Management in one?" |
| Founder-led sales | Strong (8) | Never let a lead go cold; every open contact has a next step. |
| Freelancer, consultant | Some (7) | Rhythm with a network, lead source, light deals, meeting notes as the log. |
| Personal (friends, family) | Strong (12 + 701 HN comments) | Dates, how long it's been, what you talked about, no typing; family links. |
| ADHD, forgetful | Some (3) | Reminders that stay visible until handled; small touches. |

**The one loop that serves both halves:** the record fills itself from Moduo's links, it knows when you last really talked, it shows what comes next (a task with a date, a date, a rhythm), and nothing nags.

## 4. The proposed shape of Contacts v4

**In one sentence:** an address book that fills itself from your mail, meetings, tasks, notes and chats; knows when you last talked; tells you who needs you; runs a light pipeline when you need one; and keeps friends private. It starts as a plain address book, and each CRM part appears the first time it's used (K67).

### 4.0 Simple first (added 2026-12-08, frame 11)

One Contacts, no modes. Day 1 is a clean address book; the CRM parts appear on the thing you used them on, and stay. Three rules:

1. **Show what's filled, offer what isn't.** Empty fields and sections stay hidden; Add details offers the rest (11c).
2. **A part appears when it has something in it,** and stays once you've used it.
3. **CRM words come with use.** Stage, pipeline, lead and client appear only after someone makes a list with stages or types those words.

| You do this | This appears |
| --- | --- |
| Open Contacts the first time | The welcome frame: what Contacts is for, and that any list can grow stages (K68, 11a) |
| Import or add people | People: a face and a name, A to Z (the left panel with K4 d, 12a; the centre with K4 a, 11b) |
| Something is near (a reminder, a next step, a reach-out, a birthday a week ahead) | Coming up: the left panel's top row with K4 d (12a), above the list with K4 a (11b) (K26 d) |
| Type where someone works | The company gets a page; Companies joins the left panel (11d) |
| Make a list | Lists joins the left panel; New list offers stages (11d) |
| Give a list stages | The list shows as a board; each person on it shows their stage (K20 a) |
| Turn on keep in touch for someone | Their reach-outs join Coming up (K30) |
| A teammate joins | Sharing, the locks and Only you (K65) |
| Save a view | Views in the left panel (K7) |
| Rows have companies, labels, talks or next steps | The list's columns (K6 c, 11e) |

The doors to the deeper parts are always there but quiet: a New list row in the left panel, Add to list and Add details on a person, and the top bar's search. Rejected: a CRM switch in Settings (people miss it, and a friend who becomes a client breaks it), a question on the first visit (it goes stale), a separate Clients module (one person in two places, and a new route).

### 4.1 The things

| Thing | What it is | Calls |
| --- | --- | --- |
| **Person** | Name, photo, fields, labels, company, dates, Knows links, Next time, keep-in-touch rhythm. | K2, K13, K30 to K34 |
| **Company** | The account: labels (Client, Lead, Supplier…), owner, people, open work, hours, pipeline entries. | K16 to K19 |
| **Label** | What they are to you. Work: Client, Lead, Partner, Supplier, Investor. Personal: Friend, Family. Several per person. Replaces status. | K2, K3 |
| **List** | A named set of people or companies. Private or shared. Used as Mail recipients. Can add stages, and then value and close date: that's a pipeline. | K20 to K25 |
| **Timeline** | Everything linked to them, newest first, with a one-line composer. | K8 to K11 |
| **Next step** | A task in Tasks with a date, linked to them. | K12 |
| **Needs you** | Next steps due, reach-outs, quiet clients, dates, to review. Also Home's People to reach. | K26 to K29 |

### 4.2 The layout (3×3, redrawn 2026-12-14, frame 13)

**One screen for both (K4 f, recommended).** Your and Mike's idea, drawn as frame 13. The rule stays the one Chat and Notes use: the left panel lists what you can open, the centre is what's open, the right panel is context for it. What changes is that People and Companies work like pages in the Notes tree: **a click on the word opens the list in the centre; the arrow beside it shows or hides the names underneath**, whether or not the list is open.

- **Left:** Coming up, Pinned (people and companies, K72), then People and Companies, each with its arrow (People open, Companies closed, until you change them; Moduo remembers per person, K70), then Lists and Views as you make them, which open in the centre and have no arrow (K75). A click on a name opens that person in the centre (K69 a). SidebarFooter: Import, Deleted.
- **Centre:** a person's or company's page with all the work, or a list: People, Companies, Coming up, a board, a saved view, each with Filter, Display, columns and selection at full width.
- **Right:** context for the centre. With a person in the centre: their card, then whatever you click on their page (a task, mail, meeting, note, project), with "← Eirik Dahl" back to the card. With a list in the centre: a preview of the row you clicked. **Moving it to the centre** (K74): the arrow in the right panel's top row, ⌘↩, Enter or a double click; "← People" above their page goes back to the list with its filters, scroll and row.
- **Bottom and top bar:** as before (selection mode, Review mode, Search ⌘K, New ⌘N).

**How it serves both.** On your own with 64 people (13a), People stays open: the left panel is your address book, a name opens the person, and you never meet a table unless you click the word People. A studio (13c) closes People once, keeps Pinned and Companies, and works from the list, the Sales board and its clients' pages. Same screen, same rules, no mode.

**Its costs.** Right after a big import, the open People section is long and noisy (13b) until you clean up or close it; search finds anyone. When a list is open, its rows can show twice (in the left panel and in the centre); the row you're on is outlined in both (K73). Companies holding their people (K71 b, 13f) would put a client's people one click away but show everyone twice.

**How to decide it:** the Walkthrough, the first card in the prototype's decision panel (and §8.2): six jobs, on your own and as the studio, each scored on clicks, on whether anything moved that you didn't move, on whether back returns you, on what's on screen that the person doesn't need, and once at 1024×700. Pick by one rule: someone on their own never meets a table unless they click People, a studio never leaves Contacts to work a client, and nothing moves unless you moved it.

#### Earlier candidates (frame 12, 2026-12-08)

**The rule (K4 d): the left panel lists what you can open, the centre is what's open, the right panel is what you clicked inside it.** Chat and Notes already work this way: conversations and pages sit in the left panel. People are places you visit, like conversations, so they sit there too.

- **Left:** Coming up (only when something is near), then Companies, Lists and Views as you make them (K67), then **everyone, A to Z**: a face, a name, a gift when a birthday is near, a lock when only you see them. The People header opens everyone as a table. SidebarFooter: Import, and Deleted once something is deleted. No filters, sort, status menus or banners here: that's what made today's left panel messy (1c).
- **Centre:** whatever you opened. A person's or company's page with all the work (next step, open work, sales, every mail, meeting, task, note and line), or a list, a board, a saved view or the People table, each with Filter, Display, columns and selection at full width.
- **Right:** what you clicked. On a person's page it starts as their card (Details; the dropdown switches to Prep, Company, Linked, Notes) and becomes the task, mail, meeting, note, project or sales entry you click, with "← Eirik Dahl" back to the card. On a board or table, it's the entry or person you clicked; ⌘↩ opens them in the centre. The same Person view appears in Mail, Calendar, Chat and Tasks (K49).
- **Bottom bar:** panel toggles at the ends; selection mode for bulk actions; Review mode (K27).
- **Top bar:** Search ⌘K finds people like everything else; New ⌘N opens capture with the Contact type (K36).

**The moments that decide it** (frame 12 draws each):

| Moment | A: your people on the left (K4 d) | B: the list follows you (K4 e) | K4 a (1a, 11b) | Today (1c) |
| --- | --- | --- | --- | --- |
| Day 1, 64 friends | Left: Coming up, New list, the 64 people. Centre: Mara. Right: her card (12a) | Left: People and New list until you open someone (12e) | Same as B | Left: the list with filters and toggles |
| A client work session | Eirik's page in the centre; his task, mail, meeting and note open on the right (12b) | Same, with the list you came from in the left panel (12f) | A click peeks him in the right panel; ⌘↩ gives the same page and free right panel, but the list is gone while you're in it | Centre page, but the right panel only has Notes |
| The Sales board | Full centre; a card opens its entry on the right (12c) | Same, navigation on the left | Same | No board |
| 412 people, sort and select | The People header opens the table in the centre (12d) | Same, navigation on the left | Same | Sort and filter crowd the left panel |
| 1024×700 | All three panels fit | Same | Same | Same |

B's cost: the left panel changes under you, and on Day 1 it's one row until you open someone. K4 a's cost: the workspace is a second step (⌘↩) and the list is gone while you're in it, and Day 1's left panel is one row. A's costs: a big workspace has a long left panel (sections fold; search finds anyone); people show twice when the People table is open (rows on the left, the table in the centre); and the table, with bulk select, merge and export, opens from the People section header, which no other module uses as a destination (round 2 can give it an ordinary All people row instead).

### 4.3 Six people, one week each

1. **Ada (agency owner)** opens Contacts on Coming up, the top row of her left panel (K26 d, K4 d): Fjordline's proposal has no next step, Halden went quiet 23 days ago. She writes to Eirik from his page (Moduo's composer), adds a line "Sent quote v2", sets a next step for Friday. The thread links itself.
2. **Tom (teammate)** opens Eirik from a task: he sees that Ada wrote on Dec 3 (subject only), the open work, and Next time: "ask about the Bergen office". He adds a line after his call.
3. **A freelancer** runs a "Leads" list with four stages and a "Past clients" list with a rhythm of every 3 months.
4. **A founder** pastes 60 leads from a CSV into a Sales list; merge preview catches 4 duplicates; Review mode walks the 12 with no next step.
5. **A solo person** imports from Google, picks "Family" and "Close friends", sets a rhythm on Close friends, and sees Mara's birthday a week ahead. Nothing about pipelines ever shows.
6. **Ola (friend, then client):** adding the Client label asks to share him with the workspace; the notes about his kids stay "Only you".

### 4.4 Not in v4

Email sequences and bulk sending, forecasting, lead scoring, enrichment from data brokers, custom objects, automations, web forms, invoices and payments, a graph view, a mobile app, two-way phone sync (later, K41), sharing with specific people (later, K48), several companies per person (later, K19 b).

## 5. What only Moduo can do

Every competitor either owns mail and bolts on a CRM (Macro, Streak), or owns a CRM and syncs mail in (Attio, folk). Moduo owns mail, calendar, tasks, notes and chat and links them. That makes five things native:

1. **The record fills itself without a model.** Exact-address mail and meeting links (K10; Mail makes them on each person's computer, because mail never leaves it), task links, note @mentions and chat links make the timeline. "Last talked" is computed, not typed (K9). The AI-native CRMs spend their effort on exactly this capture.
2. **Sales hands over to delivery in one place.** A won entry starts a Tasks project carrying its notes, files and people (K24); the company page shows open work, waiting on them vs on us, and hours (K17). "CRM and project management in one" is the agency ask.
3. **Meeting prep writes itself.** Calendar's "Before this meeting" shows each guest's Next time, last talk, open work and your latest thread with them (K50).
4. **One person card everywhere.** Mail, Calendar, Chat and Tasks show the same Person view (K49).
5. **Agents get a complete CRM over MCP**, not a chat box: lines, next steps, lists, merge, Needs you, export (K53), with every agent write signed and undoable (K54).

## 6. Technical decisions (agent's, never asked)

Each: what, why, and the alternative turned down. Mike may revisit any of them.

### 6.1 Data and systems

| Decision | Why | Turned down |
| --- | --- | --- |
| Labels are a workspace vocabulary (default set plus your own, each with a circle) stored on people and companies as a list of ids. | Several per person; renaming a label renames it everywhere. | A free-text status string (today), which can't carry a circle. |
| Lists build on the existing `contact_groups` tables: add optional stages, an entry table (person or company, optional name, stage, value, close date, owner), and the existing grants for sharing. | Reuses PERM-6b's sharing work; one concept for groups and pipelines. | A separate deals table next to groups (two ideas for one job). |
| "Last talked" is computed in the database from the shared conversation lines (next row), meetings, lines and chat, per member and per team, refreshed on writes. | One definition for the page, Home and Needs you (fixes T1 and S5). | `updated_at` (today's widgets). |
| **Capture happens where the data lives.** Mail's engine on your computer matches each conversation's addresses against the contacts you can see as it syncs, and links exact matches for your own accounts. Calendar events sync in the cloud and are matched there. Both links stay owner-only, as today (PERM-0). What teammates and "last talked" see comes from a separate **shared conversation line**: one row per conversation or meeting with a contact (who, when, the kind, and the subject if K46 a), never a body. Links carry origin `auto`, so a removed one never comes back. K10 decides whether the shared line exists at all. | Mail never leaves the device (brief, Email row and §11); email and calendar refs are owner-only since PERM-0; the shared line is the smallest thing that lets a teammate see that you talked. A web-only member adds no mail. | Uploading a ref for every matched conversation and opening refs to teammates (breaks the brief's promise and PERM-0); matching in the browser against the whole directory (today). |
| A by-address read serves Mail and Calendar: `{company, companyKind, openWork, nextMeeting, lastTalked}`. Calendar's "last and next meeting" read stays Calendar's; Contacts composes it. | Settles the audit's seam conflict 2. | Contacts computing its own meeting reads. |
| "People you talk to" is built on your computer by Mail from your own mail, plus your calendar guests, and is shown only to you. | Google's "Other contacts" split (K37); mail stays on the device. | Auto-creating contacts; a workspace-wide address index. |
| Merge moves links, activity, list entries, labels and private notes to the kept record, rewrites the entity registry so old links resolve, and keeps the merged copy in Deleted for 30 days. | MOD-363; undo (K42). | Today's soft delete that leaves links behind. |
| "Only you" lines and notes use the existing private-notes table, extended to timeline lines. | It already exists (C11). | Per-line access rules on shared rows. |
| Default sharing follows the circle (K45) through the existing share-defaults setting, per circle instead of per module. | Reuses PERM-2b. | A second permission system. |
| Next steps are ordinary Tasks tasks with a `next-step` link kind. | One reminder system (Tasks). | A next-step field on the contact. |
| Contacts stays online-only at alpha; a read-only device cache comes with the native port. | MOD-45 and MOD-227 are paused; the native port changes the storage story anyway. | Building offline writes now. |
| Company logos are fetched by our own server from the company's website and cached; nothing leaves for an enrichment provider. | Privacy (K57). | A third-party logo service called from the browser. |
| The duplicate check compares only contacts you can see; it never tells you a teammate holds a private copy. A shared copy that matches one of yours offers a merge. | No leak through dedupe (audit edge case 10); PERM-3 to 8 already decided the merge offer. | A workspace-wide check that hints at private contacts. |
| Erasure: emptying a contact from Deleted erases its details, lines and labels everywhere; mentions and links read "Deleted contact". | A third party can ask to be forgotten (audit edge case 43). | Keeping a tombstone with the name. |
| Performance: the list is virtualized; Needs you and Home's widgets read small aggregates, never every contact; a page with hundreds of links pages its timeline. The budget is the brief's 200 ms to open or switch. | Today the widgets read everything and the list isn't virtualized (audit T10). | Loading the whole directory, as today. |

### 6.2 Agent's choices you can overturn

These come from the agent's own earlier calls (marked "A" in the audit) or are plain fixes. They're decided for building; say so if you disagree.

| Choice | Why | Turned down |
| --- | --- | --- |
| **Favourites are personal**, one star per member. | Today a teammate's star is everyone's star (S7). | A shared flag on the row. |
| **Fields edit in place**, like Tasks. No page-wide Edit mode. | One interaction language (principle 39). | The Edit, Save, Cancel mode (V3). |
| **Email opens Moduo's composer**, never the operating system's mail app. | W1. | `mailto:` |
| **Rows, headers, chips, empty states, feeds and dates use the Tasks v3 kit**, so density, photos and the date grammar follow the app. | Visual audit S1 to S22. | Hand-rolled pieces. |
| **Saved views work like Tasks' views** (filters plus Display, private or shared). | Same pattern everywhere. | Contacts-only saved filters. |
| **Bulk actions** (add to list, set label, share, export, merge, delete) use the bottom-bar selection mode. | Pattern 82b. | A toolbar above the list. |
| **"Contacts by status" on Home becomes "by label" or "pipeline by stage"** if K2 b is chosen. | Follows K2. | |
| **Deleted** holds contacts and companies for 30 days with their links, restorable from the SidebarFooter; a deleted contact's references read "Deleted contact" to its owner. | Today Undo lives only in the toast and a company delete can't be undone (audit gap 23). | Undo in the toast only. |
| **Any email, phone or field can be Only you**, like a line; a "Gift ideas" field on a friend is Only you by default. | A friend who is also a client keeps their personal address and gift ideas to you (audit journey 1f). | Workspace-wide custom fields (today). |
| **Time zone comes from Lives in** and shows as their local time. | No extra field to fill. | A separate time-zone field. |
| **Two workspaces never share a record at alpha**: a friend in your personal workspace and the agency's is two records. | Links and contacts belong to one workspace. | Linking records across workspaces. |

## 7. For Mike, and the seams

### 7.1 What other modules get from Contacts v4

| Module | Gets | Calls | Replaces |
| --- | --- | --- | --- |
| Mail v4 | The Person view (its default Contact ⌥1); the by-address read; Lists as recipients ("Halden team (3)"); "Add as contact" through capture; exact-address links made by its own engine on sync, plus the shared conversation line; Priority and blocked shown on the person. | K49, K21, K36, K10, K46, K64 | Mail's own Contact view; the fixture `v4ContactWorld`; Mail call 16's "groups from tags" |
| Calendar v2 | Guests matched by address (C7); Next time, last talked and open work for "Before this meeting" (C26); dates for birthdays (C18); "Book again" on a contact (C67c). | K10, K13, K50 | |
| Chat v2 | The Person view in a direct message; a client's channel hangs off the company; decisions and "Mentioned in" on the timeline. | K49, K8 | |
| Tasks v3 | Next step = a task with a `next-step` link; the client label (K16) next to `client_contact_id` / `client_company_id`; the hover card (Tasks call 55); "Start a project" from a won entry. | K12, K16, K52, K24 | The dateless follow-up |
| Home | People to reach (merged), Pipeline, Dates, Clients (Portfolio), gated on the Contacts permission (fixes T9). | K51 | Needs attention and Reconnect |
| Client page (planned, per project) | Contacts shows the project's client page on the company and the people with access; the page itself belongs to Projects. | none in round 1 | |
| Native port (step 9) | The spec this plan becomes; the React app stays the reference. | | |

### 7.2 Conflicts between modules, settled here

1. **Groups:** Mail call 16 says "from tags", the database plans `contact_groups`. Settled by K21 and K22: Lists, built on `contact_groups`; tags stay labels.
2. **Last and next meeting:** Calendar owns the read; Contacts composes it into the by-address read (§6.1).
3. **Status:** Home W22 and Tasks call 50 lean on statuses; K2 replaces them with labels plus list stages.
4. **Client:** Tasks, Chat and Home each assume one; K16 makes it a label on the company, suggested from Tasks projects.

### 7.3 Mike-side items (to file as tasks once the calls land)

- The data model in §6.1 (labels, lists with stages and entries, last-talked computation, merge with registry rewrite, private lines, circle-based share defaults).
- The shared conversation line (if K10 a): written by Mail's engine on each computer and by Calendar sync, one row per conversation or meeting with a contact; readable per K46. `email_refs` and `calendar_events` stay owner-only.
- Exact-address linking inside Mail's engine (desktop, for the person's own accounts) and in Calendar sync.
- Member removal per K62 (today the removal hands over notes and buckets, not contacts; read from code, not run).
- A restore for deleted companies (today's company delete drops its links with no restore).
- MCP tools for K53, and signing agent writes (K54).
- Google Contacts import (OAuth scope for contacts read-only).
- Apple contact notes need the `com.apple.developer.contacts.notes` entitlement before any iCloud sync (K41, later).
- Home's contact widgets gate on the Tasks permission today (T9); move them to Contacts.
- `contacts_create` over MCP defaults to Lead (T7); drop the default.

## 8. The calls

How to answer: in the prototype's decision panel (it saves as you go), or reply in chat with "K20 a, K21 a…" and any words of your own. Calls are numbered once and never renumbered; your answers get recorded under each call in your words.

### 8.1 Coverage: every open question maps to a call

**Mike's 2026-10-16 direction, element by element**

| Element | Call | Recommendation in short |
| --- | --- | --- |
| Lenses per workspace (Personal, Network, Business presets) | K7, K67 | Reverse: sections appear when used |
| Relationship as the classifier, circles | K2, K3 | Keep, with two circles not three |
| Manual status removed | K2 | Keep |
| Warmth (Recent, Quiet, Silent) | K59, K9 | Adjust: a plain date, with an honest definition |
| Members are Teammates automatically | K60 | Reverse |
| Relationship suggestions with a visible reason | K16, K26 | Keep (Client and Past client suggestions; To review) |
| Add in a sentence | K36 | Keep, moved into ⌘⇧K capture |
| Personal circle only-you, with a lock; solo hides it | K45, K35, K47 | Keep, and bring back sharing |
| Views per object (table, board, A to Z) | K6, §6.2 | Adjust: Tasks' views and Display menu |
| Keep in touch rhythm | K30 | Keep, opt-in |
| Also knows | K32 | Keep, as Knows links |
| Deals and one pipeline | K20, K23 | Adjust: lists with stages, several allowed |
| Winning suggests Client and a project | K24 | Keep |
| Needs you adapts | K26 to K29 | Keep, as the front page |
| Company page as the account view | K17 | Keep, with hours |
| CSV import with merge preview (vCard is export only today) | K40 | Keep, add vCard and Google |
| Not in v4 (sequences, forms, scoring, enrichment, invoices, graph) | K1, K57 | Keep |
| Peek on click, ⌘↩ for the page | K4 | Keep |
| Contacts-only ⌘K palette | K36 | Reverse: ⌘K stays the app's search |
| Review mode | K27 | Keep, in the bottom bar |
| Groups as Attio-style lists with stages | K20, K21 | Keep the idea, named Lists |
| Keys | K56 | Adjust to the app's conventions |
| Pinned facts, "knows them best" | K61 | Not at alpha |
| Bulk select | §6.2 | Keep, bottom-bar selection |
| Hover cards | K52 | Keep, with last talked and open tasks |
| Timeline filters | K8 | Keep, via the kit's Feed |

**Your earlier calls that v4 would change** (from `research/current-state.md` §7; only these need your word, the agent's own earlier choices are in §6.2)

| Your call (date) | v4 call | Change |
| --- | --- | --- |
| Depth ceiling "Folk-lite" (June) | K1 | Raise to a light CRM for 2 to 5 plus a personal address book |
| No pipelines, deal stages or kanban (June) | K20 | Lists with stages |
| Status field with renamable labels (June) | K2 | Relationship labels |
| Suggest links, never auto-link (June) | K10 | Exact-address mail and meetings link themselves |
| Mail stays on your device; the cloud keeps a reference only to conversations you act on (product brief, Email row) | K10 | Option a keeps one small shared line per conversation with a contact (who, when, subject, no body); option b keeps the promise word for word |
| Follow-up = one ordinary linked task (June) | K12 | Kept, but it asks for a date |
| CSV import as the adoption gate (June) | K40 | Add vCard and Google |
| Tags plus saved filters (June) | K22, §6.2 | Tags stay; saved filters become Tasks-style views |
| Person to person as a plain People section (v3 a) | K32 | Labelled Knows links |
| Keep and upgrade the entry modal (v3 c) | K36 | Capture's Contact type replaces it |
| Fixed linked sections always shown (v3) | K15 | Remove Payments; show only what exists |
| Calm card, status in the subtitle (v3) | K8 | Timeline first; the card moves to Details |
| Right context strip (June), then no right panel (v2) | K14 | Switchable right panel views |

**Seam conflicts** (`research/current-state.md` §3.7): groups (K21, K22), last and next meeting (§6.1), status (K2), client (K16).

**The journeys and gaps audit** (`research/journeys-and-gaps.md` §2, a ninth lane written after the first draft): each of its 25 alpha gaps maps to a call or to the agent's choices.

| # | Gap (audit severity) | Answered by |
| --- | --- | --- |
| 1 | A contact can't be shared; a leaver's private contacts reach nobody (blocks) | K45, K62, K65 |
| 2 | The page doesn't fill itself (blocks) | K10, K9, §6.1 capture row |
| 3 | "Last touch" is wrong twice; Home's widgets gate on Tasks (blocks) | K9, K59, K51, §7.3 |
| 4 | No merge (blocks) | K42, K43 |
| 5 | A follow-up has no date (blocks) | K12 |
| 6 | Copy promises what won't ship; middle dots; ISO dates (blocks, cheap) | K15, §6.2 kit and date grammar |
| 7 | Layout breaks the 3×3 rule (blocks) | K4 |
| 8 | One right-panel view; linked items leave Contacts (blocks) | K14, K49 |
| 9 | No client concept | K16, K2 |
| 10 | No pipeline or stage view | K20, K23 |
| 11 | No personal layer on a shared contact | K47, §6.2 (personal favourites, Only you fields) |
| 12 | Page-wide Edit mode | §6.2 edit in place |
| 13 | No kit, no density | §6.2 kit |
| 14 | Two ways to create a contact | K36 |
| 15 | Email opens the computer's mail app | §6.2 composer |
| 16 | The company page is thinner than the person's | K17, K18 |
| 17 | No groups or lists | K20, K21, K22 |
| 18 | Status can't be renamed; agents make everyone a Lead; sales words on friends | K2, K33, §7.3 |
| 19 | No birthday or date reminders | K31 |
| 20 | No keep-in-touch; Reconnect fills with imported strangers | K30 |
| 21 | CSV-only import, no bulk export | K40, K44 |
| 22 | No typed relations between people | K32 |
| 23 | No multi-select, no Recently deleted | §6.2 bulk actions and Deleted |
| 24 | MCP and scale gaps | K53, K54, §6.1 performance row |
| 25 | Polish and power use | K56, §6.2 |

**Where the research lanes disagree** (audit §3B), and the call that settles each:

| # | Question | Settled by |
| --- | --- | --- |
| B1 | What carries the sales stage | K20 |
| B2 | What status is for | K2 |
| B3 | Whether the client is the company or the person | K16 |
| B4 | One company per person or several | K19 |
| B5 | Whether mail and calendar create contacts | K10 links existing contacts; K37 never creates |
| B6 | Keep in touch per person or per circle | K30 |
| B7 | How loud overdue is | K29, K25, K55 (no red) |
| B8 | The record's shape | K8, K4 |
| B9 | How to log a conversation | K11 |
| B10 | Scores and "knows them best" | K61, K59 |
| B11 | Address book sync | K41 |
| B12 | Enrichment | K57 |
| B13 | Teammates' mail on a client | K46, K10 |
| B14 | Whether the client page is the agency feature | §7.1: the client page belongs to Projects; no first-person evidence either way |
| B15 | Custom fields | K7, K61 |
| B16 | Agent writes: suggested or applied | K54 |
| B17 | The word "circle" means three things | K3; the word stays internal and never appears in the app |

**Corrections the audit made** (audit §3A): `research/macro.md` §6 is wrong about Moduo on five facts (vCard import, birthday reminders, a merge flow, workspace-wide records, two companies per person); `current-state.md` and this plan follow the code. The research's assumption that Moduo holds everyone's mail in the cloud was wrong too: mail stays on each person's computer, which reshaped K10, K9, K28, K37 and K46 and the capture row in §6.1.

### 8.2 The calls, by frame

_76 calls, 28 marked ★ (load-bearing). Generated from `prototypes/src/calls.js`; answers are recorded below each call in your words._

#### The shape (read first)

_Three calls that set everything else. They have no frame of their own; frames 1, 2 and 4 show their consequences, and frame 11 shows how the depth appears._

##### ★ K1. How deep Contacts goes for alpha (Alpha)

What is Contacts at alpha?

- **a** Folk-lite: an address book that fills itself from the rest of Moduo (the June 2026 ceiling)
- **b** A light CRM for teams of 2 to 5, plus a personal address book with memory: people and companies, pipelines, next steps, keep in touch, merge, import, sharing. No sequences, forecasting, scoring, enrichment, custom objects, automations or invoices **(recommended)**
- **c** A full sales CRM: add email sequences, forecasting, lead scoring and automations

Why: Evidence: your 12-08 ask, Tasks call 50 (the pipeline belongs to this re-plan), vendor docs, user voice. Every light CRM now has people, companies, a stage board, auto-captured mail and meetings, tasks on records, merge and an MCP server (crm-light §2). “Too complex” is the loudest complaint in the user voice (13 sources), so stop before sequences and forecasting. Raises the June ceiling you set. How the depth shows is K67: everyone starts with an address book (frame 11).

**Answer:** **b** (Maciej, 2026-12-08).

##### ★ K2. What a person is to you: relationship labels instead of status (Alpha)

How does a contact say who they are to you?

- **a** Keep the status field (Lead, Active, Dormant, Archived), renamable in Settings (frame 1C)
- **b** Relationship labels, several per person: Client, Lead, Partner, Supplier, Investor, Friend, Family, plus your own. Where a sale stands lives in a pipeline, not on the person **(recommended)** (frame 1A)
- **c** Both: relationship labels and a status

Why: Evidence: code audit, personal-CRM user voice, judgment. Status mixes who someone is with where a sale is, was never renamable in practice (audit T6) and reads as sales talk on a friend (“Customers, seriously?”). One person can be a client and a friend (Ola). Consequence: Home's planned “Contacts by status” widget (W22) becomes “by relationship” or “by stage”. Mike's v4 direction proposed labels.

**Answer:** **b** (Maciej, 2026-12-08).

##### K3. Two circles: Work and Personal (Alpha)

Do labels fall into circles that set defaults?

- **a** Two fixed circles. Work: Client, Lead, Partner, Supplier, Investor. Personal: Friend, Family. The circle sets who can see the contact and which words the record uses; your own labels pick a circle **(recommended)**
- **b** No circles; each label carries its own settings
- **c** Three circles, as in Mike's v4: Personal, Work, Network

Why: Evidence: user voice. Two is the line people draw themselves (“personal ones, customers, clients”, S16). A “Network” circle blurs the privacy line, which is the biggest trust risk for personal users.

**Answer:** **a** (Maciej, 2026-12-08). Your note: “Not sure about this. I expect some people using different workspaces for work and personal stuff, but on the other hand some freelancers could blend the two. I could probably also blend the two. Happy to follow your recommendation here.” Recorded as the agent's recommendation, confirmed for building and revisitable. A circle shows only once a label in it is used, so a work-only workspace never sees Personal; in a workspace of one, the circle sets the record's words, not who sees it.

#### Frame 11: Simple first

_Simple first: the same screen on Day 1 and on Day 90. Frames 1 to 10 still draw everything at once (and K26 a's Needs you in the left panel); this frame draws the recommended way it appears, with K4 a's panels (12a draws Day 1 with K4 d's). Contacts starts as an address book, and each deeper part appears the first time it's used. Added on 12-08 after your note that Contacts must stay clean and simple until someone needs more._

##### ★ K67. How the deeper parts appear (Alpha)

How does someone who keeps friends and birthdays never meet the CRM, while a studio still gets all of it?

- **a** As you use them. Contacts starts with People only. Companies appear when someone has a workplace, Lists when you make one, a board when a list gets stages, Coming up when something is near, sharing when a teammate joins, saved views when you save one. Each stays once it's there. Words like stage, pipeline and lead appear only with use **(recommended)** (frame 11B)
- **b** A switch: Settings, Contacts, “Use Contacts for clients” turns the CRM parts on for the whole workspace
- **c** A question on the first visit (“What will you use Contacts for?”) sets which parts show; changeable in Settings
- **d** Everything shows from the start, as the rest of round 1 draws it (frame 1A)

Why: Evidence: your 12-08 morning note (“clean and simple until someone actually needs all of the more advanced stuff”), user voice (“too complex” is the loudest complaint, 13 sources; folk's reviews praise that it doesn't overwhelm), the product brief (progressive disclosure against empty configurable surfaces), judgment. A switch hides parts people never find and splits users into two products; a first-visit question goes stale when a friend becomes a client (6c). K7 already settled this for the left panel; K67 makes it the rule for the whole module. Consequences: K4's left panel starts with People only, K6 c (rows before columns), K26 d (Coming up above People), K20 a is how a pipeline appears, K68 (the welcome).

**Answer:** **a** (Maciej, 2026-12-08).

##### K68. Contacts' first visit (Alpha)

What does the one-time welcome say?

- **a** Two highlights in the welcome frame every module uses: what Contacts is for (people, birthdays, things to remember), and that any list can grow stages when you need them **(recommended)** (frame 11A)
- **b** One highlight: what Contacts is for. People find stages by using lists
- **c** No welcome for Contacts

Why: Evidence: the first-visit pattern (one frame per module, at most three highlights, once per person), judgment: the second highlight is the one place a personal user learns the CRM exists without having to meet it.

**Answer:** **a** (Maciej, 2026-12-08). Your note: “Sounds good, doesn't look that good. The image is very small compared to what other cards like this show. Could be much more pretty. I expect this to be animated in the future, no need now.” Redrawn on 12-08 (11a): each highlight is now a full-size crop of the real screen that fills the box and bleeds off its edges, the way the app's recorded clips do, at the shared size, so no other module changes. Animation stays for later.

#### Frame 13: One screen

_One screen for both, drawn on 12-14 after your and Mike's note. Do the walkthrough below with Mike first, then answer K4 (f is recommended) and K69 to K76, which settle how it behaves. Frame 12 keeps the two earlier candidates (d and e). K5, K6, K7, K14 and K26 still describe K4 a's panels and get re-cut once K4 is settled._

##### ★ K4. Where the list and the record live (Alpha)

How do the three panels split, so a studio can work a whole client from one screen and someone with friends and birthdays still sees a simple address book?

- **a** Left: navigation (People first; Companies, lists and saved views once you have them, K67). Centre: the list. A click opens the person in the right panel; ⌘↩ or a double click opens the full page (Tasks' pattern) (frame 1A)
- **b** Same panels, but a click opens the full page; no right-panel peek (frame 1B)
- **c** Today: the left panel is the list, the centre is the record (frame 1C)
- **d** Your people on the left. The left panel lists what you can open: Coming up, then companies, lists and views as you make them, then everyone A to Z. The centre is what's open: a person's or company's page with all the work, or a list, board or table with its filters and columns. The right panel is what you clicked inside it: the person's card, then any task, mail, meeting, note or project you click on their page (frame 12A)
- **e** The list follows you. a's panels while you browse; opening someone's full page puts their workspace in the centre and swaps the left panel to the list you came from, with a way back (frame 12E)
- **f** One screen for both (you and Mike, 12-14). d's panels, with People and Companies working like pages in Notes: click the word to open that list in the centre (filters, columns, selection; a click on a row previews it on the right), and use its arrow to show or hide the names underneath, even while the list is open. A name opens that person in the centre with their context on the right. Lists and views open in the centre. Whatever is previewed on the right moves to the centre with one step, and back returns you to the list as you left it **(recommended)** (frame 13A)

Why: Evidence: your and Mike's 12-14 note (one screen that works for both; a contact in the centre with context on the right for personal use; a list in the centre with a preview on the right for CRM work; a way to move the contact from the right panel to the centre; People and Companies as expandable sections whose name opens the list even when collapsed), your 12-08 note on K4, the Notes tree (a click opens a page, its arrow shows the pages under it), Tasks' sidebar (it remembers which groups you closed), Chat. f is d with two changes: Companies works like People, and both can close, so a studio's left panel stays short while a person on their own keeps their address book in view. Its cost: right after a big import the open People section is long and noisy until you clean up or close it (13b). It beats e because nothing in the left panel changes under you, and a and b because the person's workspace is one click away and Day 1's left panel is the address book. K69 to K76 settle the details. Consequences: Coming up is the left panel's top row (K26), a person's page is the centre (K8), and the right panel's views (Details, Notes, Linked, Prep) gain whatever you click.

**Answer:** _open._ Your note (12-08): “This is where the problems start. I liked that we could click on a contact to see all of the work related to them in the center panel, then see task details, mails, notes and everything else in the right panel. It meant that if we needed to take care of a lot of stuff related to a single client, we wouldn't really have to leave this page. That's the power I saw in contacts - if a user wants it, they could do everything from this page. This approach caused the left panel to be messy and it limited what we could do with displaying pipelines, lists and views. The alternative, on the other hand, is much cleaner and easier to browse contacts with, but the left panel for someone that just wants to handle their contacts here is way too empty. Those users would only see the "people" tab on the left panel, and we would have less space to do cool stuff with the right panel. This is a crucial step so I'm not answering any more questions before we solve that. How can we figure out the best of both worlds here? Giving advanced users a simple way to manage their CRM, basic users or freelancers to manage their contacts, and keep moduo rules with how the panels are displayed?” Drawn as frame 12, Both worlds: candidate A is option d (recommended), B is option e. Then your and Mike's note (12-14), still before answering: “Before I answer, I have a couple of thoughts. I've been talking with mike about this and we want to make it nice and simple for both occasional users that just want to have their close contacts and their data here, as well as more advanced, CRM-like features. No two surfaces, one has to work for both. The problem that I have is that I like when the side panel is offering us context, and the middle panel is a contact. This would mean that the left side would have to be the list of contacts and companies. That works nice for smaller amounts of contacts and for more personal use. For CRM stuff, we'd need to turn the middle panel into a contact list, then the right panel for preview. Maybe we need an ability to move the contact from the right panel to the middle screen. The idea that I had for this is to make people and companies expandable lists on the left, but clicking on the list name itself opens it in the middle panel even if collapsed. What ideas should we go through here? How to decide what is the best approach for both these use cases?” Drawn as frame 13, One screen: your idea is option f (recommended), with its details as K69 to K76 and a walkthrough to decide it.

##### ★ K69. A name in the left panel (Alpha)

What does a click on a person's name in the left panel do?

- **a** Opens them in the centre: their page with all the work, their card on the right **(recommended)** (frame 13A)
- **b** Previews them on the right; the centre keeps what it showed, and the arrow or ⌘↩ moves them to the centre (frame 13G)

Why: Evidence: your 12-14 note (the contact in the centre, context on the right), Notes and Chat (a click in the left panel opens it in the centre). b saves the centre but adds a step to every page, and the left panel then means two things: the word People opens, a name previews.

**Answer:** _open._

##### K70. People open or closed (Alpha)

Is the People section open or closed when you start, and what happens as it grows?

- **a** Open for everyone. Close it once and Moduo remembers, per person, like the groups in Tasks' sidebar **(recommended)** (frame 13A)
- **b** Open until about 200 people, then closed by itself (you can still open it)
- **c** Closed for everyone; the list in the centre is how you browse

Why: Evidence: Tasks' sidebar (collapse is remembered per group), your note (a personal user wants their contacts in view). b decides for you and changes the left panel the day you import, the 2,014 case in 13b. c is K4 a's left panel again: nearly empty on Day 1.

**Answer:** _open._

##### K71. What Companies holds (Alpha)

What's under Companies when it's open?

- **a** Company names only. A company's page lists its people **(recommended)** (frame 13C)
- **b** Each company opens to show its people (frame 13F)

Why: Evidence: judgment, Notes' nesting. b puts a client's people one click away but shows everyone twice (under People and under their company), and the left panel gets three levels deep. The company page already lists its people.

**Answer:** _open._

##### K72. Pinned (Alpha)

Can you pin people and companies to the top of the left panel?

- **a** Yes: one Pinned section under Coming up, for people and companies together **(recommended)** (frame 13C)
- **b** No pinning; the People and Companies sections are enough

Why: Evidence: today's Contacts has Favorites, Notes has Favorites, Tasks has Pinned. With People closed, Pinned is what keeps a studio's left panel useful: the two clients you're on this month.

**Answer:** _open._

##### K73. The left panel while a list is open (Alpha)

When the People list is open in the centre, what happens to the names in the left panel?

- **a** Nothing moves. The row you're on is outlined in both places **(recommended)** (frame 13B)
- **b** People closes itself while its list is in the centre, and opens again when you leave

Why: Evidence: your rule that nothing moves unless you moved it (12-08 note on e), Notes. b saves space but changes the left panel under you.

**Answer:** _open._

##### ★ K74. From the right panel to the centre (Alpha)

How does someone previewed on the right move to the centre, and how do you get back?

- **a** The arrow in the right panel's top row, ⌘↩, Enter or a double click on the row. ← People (or the list's name) above their page returns to the list with its filters, scroll and the row you were on **(recommended)** (frame 13E)
- **b** Only the arrow and ⌘↩; Enter and double click do nothing

Why: Evidence: your 12-14 note (move the contact from the right panel to the centre), Tasks (⌘↩ and a double click open a task's full page), Mail v4. Enter is the fastest way through a list from the keyboard.

**Answer:** _open._

##### K75. Lists, pipelines and views in the left panel (Alpha)

Do lists, pipelines and saved views expand like People?

- **a** No: they open in the centre and have no arrow. Only People and Companies expand **(recommended)** (frame 13C)
- **b** Yes: each one's arrow shows its members underneath

Why: Evidence: judgment. A board or a filtered table is the point of a list; its members under it would repeat the centre and make the left panel long again, the mess your 12-08 note described.

**Answer:** _open._

##### K76. Where Contacts opens (Alpha)

What's in the centre when you come back to Contacts?

- **a** Whatever you had open last. On your first visit after an import: Coming up if something is near, otherwise the People list **(recommended)**
- **b** Always Coming up
- **c** Always the People list

Why: Evidence: Notes and Chat reopen where you were, K26 (Coming up), K68 (the welcome). b and c are simpler to explain but throw away where you were.

**Answer:** _open._

#### Walkthrough: one screen, two kinds of user

_Do this with Mike before you answer K4, each of you playing one side. For every job, count the clicks (⌘K counts as one), note anything that moved when you didn't move it, check that back takes you where you were, and note what's on screen that this person doesn't need. Then do one job again with 1024×700 on. Pick by one rule: someone on their own never meets a table unless they click People, a studio never leaves Contacts to work a client, and nothing moves unless you moved it._

1. On your own, 64 people: find Kasia and call her. Start at 13A.
2. On your own: see this week's birthdays and add a line to Mama's page. Start at 13A.
3. On your own, right after importing 2,014 from Google: clear out the half-named addresses. Does the open People section help, or would you close it? Start at 13B.
4. The studio: a morning on Halden. Open Eirik from Pinned, work through his task, mail and project on the right, then Halden's page. Did you ever need to leave? Start at 13C.
5. The studio: move five deals on Sales and give each a next step. Does the left panel still help here? Start at 13C.
6. The studio, before a 2 PM call with Lars: find him in the People list, read his card on the right, move him to the centre, then go back. Is the list as you left it? Start at 13D.

#### Frame 12: Both worlds

_The two candidates drawn on 12-08 after your K4 note: A (12a to 12d) is K4 d, B (12e, 12f) is K4 e. K4 itself is under frame 13, where your and Mike's idea is option f._

#### Frame 1: People

_The directory, drawn with K4 a's panels (navigation on the left, the list in the centre). K4 itself is under frame 13._

##### K5. People and companies: one list or two (Alpha)

How are people and companies listed?

- **a** Separate People and Companies in the left panel, each with its own columns **(recommended)**
- **b** One mixed list with a type filter
- **c** Today's People and Companies toggle above one list

Why: Evidence: vendor docs, judgment. Companies need their own columns (people, open work, owner); Attio, folk and Macro keep them apart.

**Answer:** _waiting_

##### K6. The list's default columns (Alpha)

What does a person row show by default?

- **a** Name, labels, company, last talked, next step. Everything else from Display (frame 1A)
- **b** Address-book columns: name, company, email, phone
- **c** A's columns only once the list has something to put in them. Before that, a row is a face, a name and one quiet line (a birthday that's near, a role or a city), A to Z under letters **(recommended)** (frame 11B)

Why: Evidence: user voice. “Every open contact gets a next step and a date” (S7); “who haven't I talked to lately” is the most-asked personal question. Changed on 12-08 after your simple-first note (K67): an empty Next step column beside 64 friends reads as homework, and Apple Contacts' list shows only names. A studio gets a's table (11e) because by then every column has something in it.

**Answer:** _waiting_

##### K7. Sections appear when you use them (Alpha)

How does Contacts suit both an agency and a person keeping track of friends?

- **a** Companies, lists and saved views show in the left panel once you have one; on Day 1 it's People and a quiet New list. Customize sidebar can still hide or pin anything **(recommended)** (frame 11B)
- **b** Mike's presets, picked per workspace at setup: Personal, Network, Business
- **c** Everything always shown

Why: Evidence: user voice, code audit. A preset per workspace can't serve an agency member's own friends in the same workspace. “Resist adding extra fields and automations until you actually miss them” (S7). Reverses Mike's v4 lenses. K67 extends the rule from the left panel to the whole module (frame 11).

**Answer:** _waiting_

##### K59. How “last talked” reads (Alpha)

Do rows say how warm a relationship is?

- **a** A plain date in the app's date grammar (“3 weeks ago”, “Nov 12”). No warmth words **(recommended)** (frame 1A)
- **b** Mike's warmth words: Recent, Quiet, Silent

Why: Evidence: personal-CRM lane (Monica's founder: the tool shouldn't decide how important someone is), your one-date-grammar principle. A word like “Silent” judges; a date doesn't.

**Answer:** _waiting_

#### Frame 2: Person page

_The person's full page. Eirik Dahl, CTO at Halden, a client._

##### ★ K8. The record's main column (Alpha)

What fills the centre of a person's page?

- **a** Timeline first: header, next step, a one-line composer, then everything that happened with them, newest first. Fields live in the right panel's Details view **(recommended)** (frame 2A)
- **b** Tabs: Overview, Activity, Notes, Work (Attio, Twenty) (frame 2B)
- **c** Card first: the details card on top, linked sections below (today) (frame 2C)

Why: Evidence: user voice. The do-it-yourself CRM people actually keep is notes with @mentions and backlinks (5 sources); Macro's most concrete praise is “the email, doc, and follow up tasks in one view”. Tabs hide the story; fields are read rarely.

**Answer:** _waiting_

##### ★ K9. What counts as talking to someone (Alpha)

What moves “last talked”?

- **a** You or a teammate wrote to them, they wrote back, a meeting with them happened, or someone added a line. Newsletters, receipts, unanswered inbound mail and record edits never count. The page shows “You” and “Team” separately **(recommended)**
- **b** Any mail either way, any meeting, any edit
- **c** Only what someone adds by hand

Why: Evidence: code audit, vendor docs. Today an edit counts as a touch and an email doesn't (audit T1), and the page and Home disagree (S5). Dex counts talk in either direction; Attio counts mail and meetings. The Team side comes from the shared lines in K10 a; with K10 b it counts only meetings, lines and chat, because a teammate's mail stays on their computer.

**Answer:** _waiting_

##### ★ K10. Mail and meetings link themselves (Alpha)

When does mail or an event join a contact's timeline without you doing anything?

- **a** Mail on your computer links any conversation with a contact's exact address as it syncs, and Moduo keeps one small line per conversation (who, when, the subject, never the body) so last talked and your teammates know you talked. Meetings with a contact link the same way. You can remove any link; anything less certain stays a suggestion **(recommended)** (frame 2A)
- **b** The links stay on your computer: the page shows that mail only to you, teammates see nothing of it, and the web app shows only conversations you linked by hand. Keeps the brief's promise word for word
- **c** Never: everything stays a suggestion (the June rule, “suggest links, never auto-link”)
- **d** Always, and unknown addresses become contacts too (Macro, Attio)

Why: Evidence: product brief, code audit, user voice. Mail lives on each person's computer and the cloud keeps a reference only to conversations someone acts on (brief, Email row), so linking can only happen in the desktop app, for your own accounts, while it runs; a teammate who uses only the web adds no mail. Option a bends that promise: Moduo would keep a line, with no body, for every conversation with a contact. Without it the page doesn't fill itself for teammates, and logging by hand is the top reason CRMs die (8 sources). Today Mail doesn't link on sync and Calendar guests aren't matched (audit C3, C4). Changes the June rule for exact matches only.

**Answer:** _waiting_

##### ★ K11. One composer for lines, notes and discussion (Alpha)

How do you jot down “Called Eirik, quote by Friday”?

- **a** One composer on the timeline: write a line and it's dated and signed. @mention a teammate and it notifies them. Any line can become a task or open as a full note **(recommended)** (frame 2A)
- **b** Two things: a Log for your record and Comments for discussion (Macro's Discussion tab)
- **c** Each log adds a linked note (Mike's v4)

Why: Evidence: user voice. “Quick dated one-liners on a deal are the thing we reach for most” (S27, an agency); a note per update is “a lot of structure for a sentence”.

**Answer:** _waiting_

##### ★ K12. Next step (Alpha)

What is a contact's next step?

- **a** A task in Tasks linked to them, with a date. It sits on top of the record; “Add next step” always asks when. A client or open pipeline entry with no next step shows in Needs you **(recommended)**
- **b** A free-text “next step” field on the record

Why: Evidence: code audit, user voice, vendor docs. Today's “Follow up with X” has no date, so it never surfaces (audit T2). folk: every task lives on a record.

**Answer:** _waiting_

##### K13. “Next time”: things to raise when you next talk (Alpha, small)

Should each person carry a short list of things to bring up?

- **a** Yes. It shows in the Prep view and in Calendar's “Before this meeting”; tick lines off as you raise them **(recommended)** (frame 2A)
- **b** No; use the timeline composer

Why: Evidence: user voice, vendor docs. Remembering what you talked about and what to raise next is the third personal job (18 sources) and meeting prep is the ninth. Cheap, and it feeds Calendar's C26 prep.

**Answer:** _waiting_

##### K14. Right panel views on a person (Alpha)

Which views does the right panel's title dropdown switch between?

- **a** Details (fields), Prep (next meeting, open work, Next time), Company, Linked (by kind), Notes **(recommended)** (frame 2A)
- **b** Details and Notes only

Why: Evidence: 3×3 rule (the right panel switches views), Notes v2 N21 keeps the Notes view, Calendar C26.

**Answer:** _waiting_

##### K15. Payments and the always-shown sections (Alpha)

What happens to the fixed Tasks, Notes, Emails, Events, Payments sections?

- **a** Remove Payments and every “payment” and “unpaid” word (Finance is out). The timeline shows only what exists; a new contact says plainly what will fill it **(recommended)**
- **b** Keep the sections, drop only Payments

Why: Evidence: code audit (T3, V6): a new contact is a page of empty promises, including payments that will never come. Reverses the v3 fix pack's always-shown sections.

**Answer:** _waiting_

##### K61. Pinned facts in the header (Alpha)

Can you pin a few facts to a person's header?

- **a** No pinning at alpha. The header always shows labels, role and company, last talked and next step; everything else is in Details **(recommended)** (frame 2A)
- **b** Pin up to six fields to the header, including “knows them best” (Mike's v4, Attio's highlights)

Why: Judgment. A fixed header keeps every record readable the same way; “knows them best” needs per-member mail counts, which K46 keeps private.

**Answer:** _waiting_

#### Frame 3: Company

_The company page as the account view. Halden, a client; Fjordline, a lead._

##### ★ K16. Client is a label on the company (Alpha)

What makes someone a client?

- **a** The Client label on a company (or on a person with no company). Moduo suggests it when a Tasks project names them as the client, and suggests Past client after 6 months with no open work **(recommended)** (frame 3A)
- **b** Nothing to set: anyone a Tasks project names as client is a client
- **c** A separate Client record type

Why: Evidence: vendor docs, internal seams. Tasks, Chat and Home each assume “a client” but Contacts has no flag (audit §3.7 conflict 4). Moxie, Accelo and Teamwork hang people off the organisation with a status; HoneyBook moves it on events. Here the moves are suggestions, never automatic.

**Answer:** _waiting_

##### K17. What the company page shows (Alpha)

Which blocks make the account view?

- **a** Header with labels and owner; a Needs you card that hides when empty; people with role and each one's last talk; open work (projects, waiting on them vs on us); pipeline entries; hours; one timeline for everyone with “via” **(recommended)** (frame 3A)
- **b** Today's company page plus the missing hours report

Why: Evidence: vendor docs (Moxie client workspace, Accelo company view, Dubsado's self-hiding card), code audit C5 (no hours on the company today).

**Answer:** _waiting_

##### K18. An owner per company (Alpha)

Does a company have an owner?

- **a** Yes, one teammate, shown in the header and used by “Your accounts” in Needs you. Work contacts without a company can have one too **(recommended)**
- **b** No owner

Why: Evidence: client-work lane S1 job 13 (who owns the account). Agency evidence is thin (4 sources), so this is judgment more than proof.

**Answer:** _waiting_

##### K19. A person who changes company (Alpha)

How many companies can a person have?

- **a** One current company plus “Previously at”. No company is fine **(recommended)**
- **b** Several at once, each with a role (Accelo's affiliations)

Why: Evidence: code audit (the database keeps one company per person since 2026-10-20), judgment. Job changes are common; working for two companies at once is rare for the first user.

**Answer:** _waiting_

#### Frame 4: Pipelines and lists

_Pipelines and lists. The same four cases run through every option: Halden with two open opportunities, 50 cold leads, a personal user, no second kind of project, no drift into a database._

##### ★ K20. How Contacts tracks a sale (and any other step-by-step process) (Alpha)

Which shape?

- **a** Lists that can have stages. One idea for groups and pipelines: any list can add stages and turn on value and close date. An entry is a person or company, optionally named, so a company can sit in a list twice **(recommended)** (frame 4A)
- **b** Deals: a deal record in one Sales pipeline, plus plain lists for groups (Mike's v4) (frame 4B)
- **c** No pipeline record: a stage on the company plus a pitch project in Tasks that becomes the delivery project (frame 4C)
- **d** No pipeline at alpha; connect an outside CRM

Why: Evidence: vendor docs, internal seams, judgment; the lanes disagree. Client tools for agencies skip deals (Plutio, Teamwork, Basecamp; Moxie: “You do not need an opportunity… for every engagement”), which points to c. Every light CRM has a stage board, and Attio and folk keep the stage on list membership, which points to a. Cases: two Halden opportunities: a, b and c all work. 50 cold leads without 50 projects: a and b work, c doesn't. Personal user never sees it: all work. No second kind of project: a and b work, c doesn't. No drift into a database: b and c are safe; a is safe only if lists keep a fixed set of fields. a also covers podcast guests, fundraising, hiring and Mail recipients with one word. Its weak spot: the word “deal” never appears. Agency evidence is thin (4 sources). With K67 a, this is also how a pipeline appears: a list that grew stages, so nobody meets one they didn't make.

**Answer:** _waiting_

##### ★ K21. The word for a named set of people (Alpha)

What do we call it?

- **a** Lists **(recommended)** (frame 4D)
- **b** Groups (the database's and Mail call 16's word)
- **c** Segments

Why: Evidence: internal seams. “Group” already means “Group by” in every Display menu and sits next to Teams. Mail call 16 said recipient groups come from Contacts' tags; this changes it: Mail's To field takes Lists.

**Answer:** _waiting_

##### K22. Tags once Lists exist (Alpha)

What happens to tags on contacts?

- **a** Tags stay as the app-wide labels you filter by; Lists are the sets you send to, share and give stages **(recommended)**
- **b** Contacts drop tags; Lists only
- **c** A list is a tag with its own page (one thing)

Why: Evidence: code audit, judgment. Tags are shared with Tasks and Notes and people already filter by them; tags can't carry sharing or a recipient list.

**Answer:** _waiting_

##### K23. More than one pipeline (Alpha)

How many lists with stages can a workspace have?

- **a** As many as you like: Sales, Podcast guests, Hiring **(recommended)**
- **b** One Sales pipeline per workspace at alpha (Mike's v4)

Why: Evidence: user voice (multiple pipelines, 22 votes in Twenty), judgment: with K20 a, any list can have stages anyway.

**Answer:** _waiting_

##### K24. Winning and losing (Alpha)

What happens when an entry reaches Won?

- **a** Moduo asks once: “Make Halden a client?” and “Start a project for this?”, carrying the entry's notes, files and people into the project. Lost asks for a short reason **(recommended)** (frame 4A)
- **b** Both happen automatically
- **c** Nothing; you do both yourself

Why: Evidence: vendor docs (Capsule and Copper hand a won sale to a delivery project), Mike's v4, the suggest-never-auto rule.

**Answer:** _waiting_

##### K25. Entries that sit too long (Alpha)

How does a stuck entry show?

- **a** A quiet “12 days in Proposal” on the card; an entry with no next step joins Needs you. No colour **(recommended)** (frame 4A)
- **b** The card turns red after a set number of days per stage (Pipedrive's “rotting”)

Why: Evidence: your design rules (no red as decoration); Needs you already carries the nudge.

**Answer:** _waiting_

#### Frame 5: Needs you

_Needs you: the full list of what's due. K26 a makes it the front page; K26 d puts its top items above People as Coming up. Home's People to reach shows the same list._

##### ★ K26. Where Contacts opens (Alpha)

What do you see when you open Contacts?

- **a** Needs you: next steps due, reach out, quiet clients, dates this week, to review (new people, duplicates, suggested labels). Empty sections hide; the same list feeds Home's People to reach (frame 5A)
- **b** People; Needs you is one item in the left panel
- **c** No Needs you in the module; Home only (today)
- **d** People, with Coming up on top: what's due soon (reminders and next steps, reach-outs, birthdays a week ahead as K31 says), shown only when there's something. See all opens the full list (frame 5, called Coming up too). After the first visit, Contacts reopens where you left off **(recommended)** (frame 11B)

Why: Evidence: code audit (W3: the module has no “who needs me” surface), vendor docs (Dubsado's card hides when there's nothing), Home H11 already merges the two widgets into People to reach. Changed on 12-08 after your simple-first note: a front page of follow-ups suits Ada's studio but puts off someone who keeps birthdays; d gives both the same opening screen (K67). See 11e for the studio's version. With K4 d, Coming up is the left panel's top row instead (12a), it opens in the centre, and Contacts reopens on whoever you had open.

**Answer:** _waiting_

##### K27. Review one card at a time (Alpha)

Is there a way to go through Needs you quickly?

- **a** Review in the bottom bar: one person at a time with keyed actions (Write, Add a line, Snooze, Stop tracking, Next) **(recommended)** (frame 5B)
- **b** No; act from the list

Why: Evidence: Mike's v4 Review mode, Mail's triage pattern (82b), the Obsidian plugin's one-at-a-time triage of untracked people.

**Answer:** _waiting_

##### K28. When a client counts as quiet (Alpha)

When does a client show under Quiet clients?

- **a** 21 days without anyone talking to them, and no next step **(recommended)**
- **b** 14 days without talking (today's Needs attention)
- **c** You set it per client

Why: Judgment. Two weeks of quiet is normal mid-project; a next step means someone has it in hand. Editable later if it proves wrong. “Anyone” means anyone whose talk Moduo can see: with K10 b, a teammate's mail doesn't count.

**Answer:** _waiting_

##### K29. What Needs you never does (Alpha)

How loud is it?

- **a** No red, no count on the module tab, no streaks. A late reach-out stays quietly in the list until you act or snooze **(recommended)** (frame 5A)
- **b** Late items turn red and count on the tab

Why: Evidence: user voice (guilt and noise make people quit: “f it, who cares”; “No streaks, no guilt”), your quiet-notifications rule.

**Answer:** _waiting_

#### Frame 6: Personal

_Friends and family. Mara (a friend), a solo workspace, and Ola: a friend who became a client._

##### ★ K30. Keep in touch (Alpha)

How does the reach-out rhythm work?

- **a** Off until you set it on a person or a list (“Close friends: every 3 weeks”). Due = last real talk + rhythm; talking early resets it. It shows in Needs you, never as a push **(recommended)** (frame 6A)
- **b** On by default per label (Friends every 6 weeks, Family every 4)
- **c** Per person only, no lists

Why: Evidence: user voice (10 sources praise cadences), vendor docs (Mesh rhythms per group, Dex resets on contact). Opting in avoids nudges about people you barely know (“Wish HB to <person I've never talked to>”).

**Answer:** _waiting_

##### ★ K31. Birthdays and other dates (Alpha)

How do dates remind you?

- **a** Birthdays and any dated field (anniversary, a child's birthday) show in Needs you a week ahead and on Calendar. A notification only if you ask for it on that person **(recommended)** (frame 6A)
- **b** A notification on the day for every birthday

Why: Evidence: user voice: “never forget a birthday” is the top personal job (19 sources). Today a birthday shows a countdown but nothing reminds (audit T8).

**Answer:** _waiting_

##### ★ K32. People linked to people (Alpha)

How do you record Mara's partner and daughter?

- **a** “Knows” links between two people with a label (partner, child, parent, sibling, friend, colleague, introduced by, reports to), shown on both. The other person can be a name only **(recommended)** (frame 6A)
- **b** Plain text, as in Apple and Google Contacts
- **c** Later

Why: Evidence: user voice. The one wish of a Google Contacts convert: relations “hyperlinked with other contacts instead of being just text fields”. Relationships are Monica's most-asked feature after sync. Moduo's links do this natively.

**Answer:** _waiting_

##### K33. A personal record's words and order (Alpha)

Does a friend's page look like a client's?

- **a** No. Personal records never show pipeline, owner, account or lead words; Dates, Keep in touch, Next time, Knows and Notes come first **(recommended)** (frame 6A)
- **b** One page layout for everyone

Why: Evidence: user voice: a sales-style CRM for friends feels “cold, cynical and controlling” (4 sources on the stigma).

**Answer:** _waiting_

##### K34. How you met (Alpha, small)

Is there a place for where and through whom you met?

- **a** An optional Met field: where, when, through whom (the “through” links a person). For work contacts it doubles as the lead source **(recommended)**
- **b** No field; write it as a line

Why: Evidence: user voice (networkers and consultants, 4 sources; “record details such as whos reference that person was”), client-work lane (lead source).

**Answer:** _waiting_

##### K35. A workspace of one (Alpha)

What changes when you're alone in the workspace?

- **a** No lock, no sharing words, nothing about teammates or owners **(recommended)** (frame 6B)
- **b** The same page as in a team

Why: Evidence: Mike's v4, quiet UI rule.

**Answer:** _waiting_

#### Frame 7: Add and capture

_Adding people: one capture, suggestions from the people you already talk to, Mail's Add as contact._

##### ★ K36. One way to add a contact (Alpha)

What happens on ⌘N in Contacts, or ⌘⇧K anywhere?

- **a** Capture's Contact type reads a sentence (“Eirik Dahl, CTO at Halden, eirik@halden.no, met at Oslo Design Week”) into fields you check before saving. The old New contact dialog goes, and so does the Contacts-only ⌘K palette in Mike's v4 (⌘K stays the app's search) **(recommended)** (frame 7A)
- **b** Keep the dialog and upgrade it (the v3 fix pack's choice)

Why: Evidence: code audit (W4: two ways in, two behaviours), user voice (Cardhop's “smart parsing” praised; entry must take seconds). Reverses the v3 fix pack's call (c), which you ratified.

**Answer:** _waiting_

##### ★ K37. People you've only emailed (Alpha)

Who becomes a contact on their own?

- **a** Nobody. Your Mail and Calendar know everyone you exchange mail or meetings with (for matching and autocomplete), but they stay out of Contacts until you add them. “People you talk to” suggests the ones you write to often, with the reason. Only you see your suggestions **(recommended)** (frame 7B)
- **b** Everyone you write to becomes a contact (Macro, Attio)
- **c** Only people you add by hand; no suggestions

Why: Evidence: vendor docs (Google's “Other contacts” split), user voice (auto-import that floods the list made people quit; auto-capture can drag doctors and family into a work workspace). The suggestions come from your own mail on your computer, so each teammate sees their own.

**Answer:** _waiting_

##### K38. Bookings and unknown guests (Alpha)

What happens when someone new books you?

- **a** Keep today's behaviour (a booking makes or matches a contact), and a new one lands in To review so you can label or dismiss it **(recommended)**
- **b** A booking only suggests a contact

Why: Evidence: code audit (bookings already create contacts), client-work lane (the inquiry is the first touch).

**Answer:** _waiting_

##### K39. Companies from email domains (Alpha)

When does adding a person add a company?

- **a** A work address offers the company (found, or made from the domain); gmail-type addresses never make companies **(recommended)** (frame 7A)
- **b** Always make one from the domain

Why: Evidence: vendor docs (Attio and Macro skip personal domains), code audit (today's domain hint).

**Answer:** _waiting_

#### Frame 8: Import and merge

_Import, merge and duplicates: the first five minutes of the module._

##### ★ K40. Import at alpha (Alpha)

Where can people come from?

- **a** CSV, vCard (Apple Contacts exports it) and Google Contacts (pick which labels), each with a merge preview. Nothing ever writes back to your phone or Google **(recommended)** (frame 8A)
- **b** CSV only (today)
- **c** Ongoing two-way sync with Google and iCloud

Why: Evidence: user voice: import, dedupe and sync failures draw the angriest reviews (9 sources: “nuked my phone's contacts”, “scrambled my existing list of more than 8,000 contacts”).

**Answer:** _waiting_

##### K41. Keeping in sync with your phone's address book (Later)

After alpha, does Contacts stay in sync with Google or iCloud?

- **a** Later: one-way from Google for chosen labels; writing back is a separate opt-in **(recommended)**
- **b** Never; import only
- **c** At alpha

Why: Evidence: user voice (selective sync is wanted: “enough to identify callers… but not much more”). Apple contact notes need a permission Apple grants, so iCloud is the harder half.

**Answer:** _waiting_

##### ★ K42. Merge (Alpha)

How do two Eiriks become one?

- **a** Merge: pick which value wins per field; everything linked moves to the one you keep and old links point to it. Undo right away, and restore from Deleted for 30 days **(recommended)** (frame 8B)
- **b** Macro's merge: final, no undo

Why: Evidence: code audit (T4: the duplicates banner leads nowhere; MOD-363), user voice (Monica's merge request open since 2018: “this basic but key feature is still missing”).

**Answer:** _waiting_

##### K43. Where duplicates show up (Alpha)

How are possible duplicates offered?

- **a** In Needs you, under To review, only when there are some; each pair says why it was flagged, with Merge and “Not the same person” **(recommended)** (frame 8C)
- **b** A banner above the list (today)

Why: Evidence: vendor docs (folk's duplicates view exists only when needed and offers “Don't merge”), code audit T4.

**Answer:** _waiting_

##### K44. Export (Alpha)

What can you take out?

- **a** Everything, from Settings or any selection: CSV and vCard with notes, lines and the titles of linked tasks **(recommended)**
- **b** One vCard at a time (today)

Why: Evidence: user voice: export is a trust signal before people start (6 sources: “try exporting those records, including notes and tasks, before you pay”).

**Answer:** _waiting_

#### Frame 9: Sharing and privacy

_Who sees what. Ada and Tom run Fieldwork Studio; Eirik is a shared client; Mara is Ada's friend._

##### ★ K45. Who sees a new contact (Alpha)

What is the default?

- **a** Work contacts are shared with the workspace; personal contacts (Friend, Family) are yours alone. Every contact has a Share control **(recommended)** (frame 9B)
- **b** Everything private until you share it (today), with a Share control added
- **c** Everything shared with the workspace

Why: Evidence: code audit, user voice. Today every new contact is private and no page can share it (audit T5), so two partners can't see each other's clients. Teammates seeing your friends is the biggest trust risk for personal users; permission questions dominated Macro's launch.

**Answer:** _waiting_

##### ★ K46. What a teammate sees of my mail with a shared client (Alpha)

Tom opens Eirik. What of Ada's mail with Eirik does he see?

- **a** That a thread exists: who, when and the subject. The body only if Ada shares the thread **(recommended)** (frame 9A)
- **b** Nothing (today: mail links are visible only to their owner)
- **c** Everything

Why: Evidence: user voice (“Seeing all emails from all employees related to a single client”, S8, against privacy, 12 sources), vendor docs (Twenty's three levels: metadata, subject, everything). Mail v4 decides how a thread is shared; this only sets what the contact page shows. Needs K10 a: a mail link is visible only to its owner (PERM-0), so the who, when and subject come from the shared line, not the link (Mike-side).

**Answer:** _waiting_

##### ★ K47. Private notes on a shared contact (Alpha)

Ola, your friend, becomes a client. What happens to your notes about his kids?

- **a** Any contact can hold lines and notes marked Only you next to shared ones. When a Friend gets a work label, Moduo asks to share the contact and keeps every earlier note private **(recommended)** (frame 6C)
- **b** A contact is either all shared or all private

Why: Evidence: personal-CRM lane (“work notes shared, personal notes private”), code audit (a private-notes table already exists with no screen, C11).

**Answer:** _waiting_

##### K48. Sharing with specific people (Later)

Can you share one contact with Tom only?

- **a** Later. At alpha: the workspace, or only you **(recommended)**
- **b** At alpha, with a people picker

Why: Judgment: two levels cover the first user; a people picker adds a second sharing model next to Lists.

**Answer:** _waiting_

##### K62. When a teammate leaves (Alpha)

Tom leaves Fieldwork Studio. What happens to the contacts he made?

- **a** Shared contacts stay. Work contacts he kept to himself pass to the owner, still private, to share or delete. His personal contacts (Friend, Family) and his Only you lines leave with him and are never handed over **(recommended)**
- **b** Everything he made passes to the owner, as his notes and buckets do today
- **c** Everything only he could see leaves with him; before removing him, the owner is told how many work contacts that is

Why: Evidence: code audit (read from the code, not run): removing a member hands their private notes and buckets to the owner but not their contacts, so contacts only they could see reach nobody. Client relationships belong to the business; friends and Only you lines never do (K45, K47).

**Answer:** _waiting_

##### ★ K63. Where friends live if you work in a team (Alpha)

Ada works in Fieldwork Studio. Where does she keep Mara, her friend?

- **a** In the same workspace, Only you (the lock), as drawn **(recommended)** (frame 6A)
- **b** In a personal workspace of her own; Fieldwork Studio holds work contacts only. A friend who is also a client is two records (frame 6B)
- **c** Either: the first time she adds a Friend in a team workspace, Contacts offers a personal workspace once

Why: Evidence: judgment, code audit (contacts and links belong to one workspace; two workspaces never share a record). No research lane weighed this (audit blind spot 4). a keeps one place and one record per person but asks people to trust the lock; b makes the privacy line a wall, but splits a friend who is also a client (audit journey 1f) and needs a second workspace.

**Answer:** _waiting_

##### K65. When the first teammate joins (Alpha)

Ada has used Moduo alone for months and invites Tom. What does he see?

- **a** The invite says it before it's sent: “Tom will see your 140 work contacts. Your 86 personal contacts stay yours”, with Review to change any **(recommended)**
- **b** Nothing until Ada shares, contact by contact or in bulk
- **c** Every work contact, with no word about it

Why: Evidence: judgment, Mike's v4 (no lock while solo). With K45 a, work contacts already belong to the workspace, so the second member sees them at once; saying so at the invite keeps it from being a surprise.

**Answer:** _waiting_

#### Frame 10: Elsewhere in Moduo

_Contacts outside Contacts: one person card in every module, Calendar prep, Home._

##### ★ K49. One person card for every module (Alpha)

Who builds the person card Mail, Calendar, Chat and Tasks show?

- **a** Contacts ships one Person view; Mail (Contact ⌥1), Calendar (a guest), Chat (a direct message) and Tasks (a client) show it in their right panel. Mail's own Contact view retires **(recommended)** (frame 10A)
- **b** Each module keeps its own

Why: Evidence: code audit (W6: Contacts offers no view, so Mail built its own), Mail v4 (Contact is Mail's default view).

**Answer:** _waiting_

##### K50. Meeting prep (Alpha)

What does Calendar's “Before this meeting” take from Contacts?

- **a** For each guest who is a contact: Next time, last talked, open work, and your latest thread with them **(recommended)** (frame 10B)
- **b** Last talked only

Why: Evidence: internal seam (Calendar C26 asks for last met, next meeting and the latest thread), K13.

**Answer:** _waiting_

##### K51. Home widgets from Contacts (Alpha)

Which widgets does Contacts ship?

- **a** People to reach (the merged Needs attention and Reconnect), Pipeline, Dates, Clients (Home's Portfolio) **(recommended)** (frame 10C)
- **b** People to reach only

Why: Evidence: internal seams (Home H11, W20, W24).

**Answer:** _waiting_

##### K52. The hover card for @mentions (Alpha)

What does hovering @Eirik show anywhere?

- **a** Photo, name, role and company, last talked, open tasks **(recommended)**
- **b** Today's card: role, company, email

Why: Evidence: internal seam (Tasks call 55 asked for this card).

**Answer:** _waiting_

##### K64. Mail's own people lists (Alpha)

Mail keeps its own lists of people (Priority, Screener decisions, blocked senders). How do they meet Contacts?

- **a** Mail keeps them. A person's page shows “Priority in Mail” or “Blocked in Mail” and lets you switch it there: one list, Mail's **(recommended)**
- **b** Priority becomes a Contacts list that Mail reads
- **c** Separate, as today: nothing on the person

Why: Evidence: internal seam (Mail v4 keeps these lists in its settings, call 12, and they hold senders who aren't contacts), audit blind spot 5. Two lists of who matters would drift; moving Mail's list into Contacts reopens a ratified Mail spec.

**Answer:** _waiting_

#### Agents, alerts, keys, pictures

_Cross-cutting calls with no frame of their own._

##### K53. What agents can do in Contacts (MCP) (Alpha)

Which tools does the connector offer?

- **a** The full set: companies, fields, lists and stages, lines, next steps, merge with a preview, find by email, Needs you, export **(recommended)**
- **b** Today's 10 tools, fixed (agents stop making everyone a Lead)

Why: Evidence: vendor docs (MCP is now on every light CRM's free plan; the AI-native CRMs ship schema, history, merge and analyse-before-write tools), code audit (§1.6 gaps, T7).

**Answer:** _waiting_

##### K54. Agent changes (Alpha)

When an agent edits a contact, what happens?

- **a** It lands at once, signed “via Claude” (or the agent's name) on the timeline, and can be undone **(recommended)**
- **b** It waits as a suggestion until someone approves it

Why: Evidence: user voice (2026 builders label agent writes and are undecided about approval steps), judgment: approvals for every write make agents useless for logging, the job people want them for.

**Answer:** _waiting_

##### ★ K55. Notifications from Contacts (Alpha)

What can notify you?

- **a** Only: someone @mentions you on a contact; a teammate moves a pipeline entry you own; a date you asked to be told about. Reach-outs and next steps stay in Needs you **(recommended)**
- **b** Those, plus a morning summary of reach-outs and dates
- **c** None at all

Why: Evidence: user voice (notification noise made people unsubscribe: “unsolicited task reminders and summaries”), your quiet-notifications rule.

**Answer:** _waiting_

##### K56. Keys (Alpha)

Which keys does Contacts claim? (Press ? in the prototype to see the sheet.)

- **a** The prototype's set: j k move, ↩ open, ⌘↩ full page, w write (opens Mail's composer), l add a line, n next step, L add to a list, x select, ⌘⇧M merge. Checked again in your full shortcut pass **(recommended)**
- **b** Arrows and Enter only until the shortcut pass

Why: Evidence: code audit (W2: no module keys today), user voice (speed is a cheap win against slow incumbents). Keyboard demand itself is thin (2 sources).

**Answer:** _waiting_

##### K57. Logos, photos and enrichment (Alpha)

Where do pictures and extra facts come from?

- **a** Company logos from the company's own website, photos from an import or an upload. No enrichment from data brokers **(recommended)**
- **b** Initials only
- **c** Paid enrichment (job titles, company size) from a provider

Why: Evidence: user voice (little demand from small and personal users, open anger at scraping; a would-be user walked away over ads on contact data), your avatar rule (photos first, initials as fallback).

**Answer:** _waiting_

##### K58. The module's name (Alpha)

What is the module called?

- **a** Contacts **(recommended)**
- **b** People (collides with workspace members)
- **c** CRM (reads as a sales tool to personal users)

Why: Evidence: user voice (“CRM seems designed principally as a sales tool”), judgment.

**Answer:** _waiting_

##### K60. Teammates as contacts (Alpha)

Are workspace members contacts?

- **a** No. Members show as themselves (owner, “Team” in last talked, Knows links), never in the People list. Mail's “Your team” comes from the workspace's own domain **(recommended)**
- **b** Yes, as Mike's v4 proposed: every member is a Teammate contact automatically

Why: Evidence: internal seam (Tasks: “a person assigns, a contact links”), judgment: two records for one teammate would drift apart.

**Answer:** _waiting_

##### K66. Contacts and the plans (Alpha)

Which parts of Contacts depend on the plan?

- **a** None. Everything in Contacts is on every plan, Free included; sharing words appear only once a second person joins **(recommended)**
- **b** Pipelines (Lists with stages) and Google import on paid plans only

Why: Evidence: product brief §5 (“you pay for the people you have”; Free is a real tier). Pricing is yours; this only keeps Contacts out of the plan table unless you want it there.

**Answer:** _waiting_

### 8.3 Edge cases and how the plan answers them

From the audit's §5. Each line names the call that answers it, an agent's choice (§6), or says it's open for round 2. "Read from code, not run" marks what the audit inferred without a live check.

**People and companies**

1. **A person at two companies** (a board seat, a contractor for two clients): K19 a, one current company plus "Previously at"; a second company is a plain link, not a second employer.
2. **A contact moves to another company:** K19 a. The old company keeps them under Previously at, with the work linked while they were there (agent's choice: the works-at link becomes a past link instead of being deleted).
3. **A company with two open opportunities:** K20 a, two named entries (frame 4A has Halden twice).
4. **An existing client starts a new pitch:** K16 and K20. The company stays Client; the pitch is an entry in Sales.
5. **Personal email domains never imply a company:** K39; agent's choice: Mail and Contacts share one free-mail list.
6. **A company with several domains, or a team on Gmail:** K39; agent's choice: a company can hold several domains, and a person outside them is linked by hand once.

**Teams and sharing**

7. **A teammate leaves:** K62. Their mail never showed to others, so the page has nothing to explain.
8. **A removed teammate rejoins:** agent's choice: shared contacts are still there; what left with them doesn't come back.
9. **A workspace grows from one person to two:** K65.
10. **Two teammates each hold a private copy of one client:** K45 a makes work contacts shared, so new copies get rare. Agent's choice: the duplicate check compares only contacts you can see and never reveals a private one; once a copy is shared, the shared one offers a merge (PERM-3 to 8). That Mail's sender match reads only visible contacts is read from code, not run.
11. **A shared client whose mail sits in one inbox:** K46 and K10. Last talked's Team side says "Ada, 2 days ago" from the shared line, without the mail.
12. **A teammate who only uses the web app:** K10. They add no mail; their meetings, lines and chat still count.
13. **Favourites:** §6.2, one star per person.
14. **A role without Contacts access opens a task with a client:** open for round 2 with Mike; the access rule already holds in the database (the module permission applies), the question is only what the chip shows.
15. **A viewer who wants to keep friends:** follows the role (viewers create nothing); K63 b would give them their own workspace.

**Duplicates, merge, delete**

16. **Merge after both copies gathered links:** K42 a and §6.1. Everything moves; old links point to the kept record; Undo, then Deleted for 30 days.
17. **Two birthdays, two companies:** K42 a, pick per field (frame 8B); the losing email stays as a second email.
18. **Two different people with the same name:** K43, "Not the same person", remembered.
19. **A deleted contact still linked everywhere:** §6.2 Deleted. Its references read "Deleted contact" to its owner, restorable for 30 days.
20. **A deleted company:** §6.2 Deleted, restorable with its links (Mike-side: today's company delete has no restore, §7.3).
21. **A deleted contact that is a project's client:** not checked in code; open for round 2. Proposed: the project shows "Deleted contact" until restored or changed.

**Import and capture**

22. **Importing 2,000 phone contacts:** K40 a (pick labels), K30 (keep in touch is opt-in, so nobody imported gets nudged), §6.1 performance row.
23. **Re-importing an updated CSV:** K40 a. Matches gain missing values; nothing is overwritten (frame 8A).
24. **A contact with no email:** agent's choice: matched by phone or name; Mail and booking simply can't match them.
25. **A work and a personal address on one person:** §6.2, any email, phone or field can be Only you.
26. **A booking from an unknown person:** K38.
27. **An automated sender or vendor:** K37 never suggests them; agent's choice: Calendar and booking follow Mail's rule.
28. **An agent creates 50 contacts:** K53 (find by email before writing), K54 (signed, undoable), §7.3 (no Lead default, no silent 500 cap).

**Personal and client at once**

29. **A friend becomes a client:** frame 6C. Labels add, never replace; earlier lines stay Only you; sharing asks once (K45, K47).
30. **A client stays a friend:** K2 (Past client and Friend together); keep in touch carries on if it was on (K30).
31. **The same friend in two workspaces:** K63; agent's choice: two records, no link at alpha.
32. **Work talk hides a quiet friendship:** open for round 2. Under K30 a, any talk counts, so a friend who is also a client isn't nudged while you work together.
33. **A household:** K32, Knows links (partner, child); no household record at alpha.
34. **A contact who is also a member:** K60.
35. **A client who later joins the workspace:** K60. The contact stays and the member is separate; round 2 draws the link between them.

**Dates, reminders, quiet**

36. **Birthdays with no year, 29 February, someone who died:** K31; agent's choice: no year shows no age, 29 February reminds on the 28th in other years, and Stop reminders keeps the history.
37. **A relationship that ended:** Stop reminders on the person (K30, K31); history stays.
38. **A contact in another time zone:** §6.2, derived from Lives in and shown as their local time (frame 2A).
39. **An old contact:** K2. No archived state; everyone stays in @, search and Mail.

**Client page, Mail, scale**

40. **A client person leaves the client company:** open; belongs to the client page (Projects). Proposed: access follows the company link.
41. **A lookalike sender:** Mail v4 call 164 owns it; Contacts matches exact addresses only.
42. **300 emails and 40 open tasks:** K8; agent's choice: the timeline pages, and Open work shows five with "Show all 40", as Mail does.
43. **A person asks to be forgotten:** §6.1 erasure row.
44. **Offline:** §6.1. Contacts needs a connection at alpha and says so (frame 2A, Offline).

## 9. What happens next

1. **Your pass on round 1.** K1, K2, K3, K67 and K68 are answered. Next: the walkthrough with Mike in frame 13, then K4 and K69 to K76 (they set the panels every other frame uses). Then the agent re-cuts the calls that assume K4 a's panels (K5, K6, K7, K14, K26), and you go on with the other ★ calls, in the prototype (https://claude.ai/artifact/HPJjFVC2tv2xA9Z5AMrfqK) or in chat. Words of your own beat letters. K67 a stands, so round 2 redraws frames 1 to 10 from Day 1 up, in the panels K4 picks.
2. **Round 2** draws what your answers open: the chosen pipeline shape in full (board, entry page, win flow), the timeline composer's states, the Person view inside Mail and Calendar at real size, import of 2,000 contacts, merge edge cases, the keys sheet, and empty and error copy. A critic pass runs on every frame before it reaches you.
3. **The spec:** `specs/contacts-v4.md` with blocks for Mike's data work (§7.3) and the UI blocks, each citing a frame.
4. **Reddit:** if you add Firecrawl, a Reddit reading pass joins round 2 and §3 gets updated with what it finds.
5. **Open edge cases for round 2** (§8.3): what a no-Contacts role sees on a task's client (14), a deleted contact who is a project's client (21), work talk hiding a quiet friendship (32), a client who joins the workspace (35), client-page access when a person leaves the client (40).
6. **To review on Day 1 (open in frames 11 to 13):** with K26 d there's no Needs you in the left panel and Coming up has no See all until it's long, so import duplicates (8a) and people you talk to (7b, 8c) need a home before there's anything due. Round 2 draws it, likely as a quiet row in Coming up.
7. **Live checks the audit couldn't run:** a teammate opening a task whose client is the owner's private contact, a sender match against a teammate's private copy (audit journey 1b steps 1, 3, 6; edge cases 10, 21). They change nothing in round 1, because K45 a removes the private-by-default case.
