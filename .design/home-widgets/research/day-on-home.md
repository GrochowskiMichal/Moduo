# A1: A day on Home

Analysis A1 from REPLAN §9.4, run 2026-12-08. It's the agent's work: no user research behind it yet; A4 (Maciej's own diary) is the check on it.

**Method.**
- Three people from Moduo's first target groups, walked through a working day, hour by hour.
- At each moment:
  - What they open Home for.
  - Which widget answers it (W numbers from `round-2-catalogue.md`).
  - At which depth: **T** tile, **E** expanded view, **M** module (H20).
  - Where nothing answers, or the answer sits one depth too deep.
- Then a check of the other onboarding roles (founder, developer, creator, personal; AO's role values), the gaps found, and what that means for the starter pages (H8 b).

Wave 1 widgets are **bold**. Everything assumes the decided model: tiles never scroll (H4 b), a click expands (H21 b, H26 a), and scoped pages exist (H6 b).

## 1. Ola: runs a six-person design agency, eight active clients

| Time | What she needs | Widget, depth | Fits? |
| --- | --- | --- | --- |
| 8:40 | Before coffee: how bad is today? | **W01 Today** T, then **W15 On my plate** T | Yes. W01's day line plus W15's count of what waits on her answers it in one look. |
| 8:45 | Which client needs her this week? | **W20 Portfolio** T, row click → E | Yes. Shape and text show who's overdue or gone quiet. |
| 9:00 | The team: who's overloaded, who's free? | W28 Team now T → E, reassign by quick edit | Yes: the assignee is a one-control edit (H23 a). |
| 9:30 | Before the Acme call | **W17 Meeting** (before state) T → E | Yes. This is the moment W17 exists for. |
| 10:00 | In the call: note, a new task | **W17** (during) T: Join, the note, Add task | Mostly. Add task by title is in E (H23 a). The note itself is writing, so it opens Notes (M). |
| 11:00 | After: the recap and tasks out of the notes | **W17** (after) T → M (Notes) | Yes. Writing stays in modules. |
| 11:15 | Switch to Acme for an hour | Acme's scoped page: **W19 Hub**, **W16 Decisions**, **W14 Waiting on** | Yes. A swipe or a page name (H7 b). **Gap G1:** she has 8 client pages and finds them one swipe at a time. |
| 13:30 | A client asks "what did we agree on the logo?" | **W16 Decisions** on Acme's page T | Yes. |
| 14:00 | Replies owed: two mails, three chats | **W15** T → E → M (Mail, Chat) | **Friction G2:** answering is the most common action from W15 and W14, and each answer leaves Home. |
| 17:30 | Close the day | **W06 Slipped**, W42 Done, tomorrow's first meeting | **Gap G3:** no widget shows tomorrow in the evening; Today keeps showing a finished day. |
| Fri 16:00 | The week: done, slipped, time per client | W43 Weekly review (later), W11 Time | Later. Until then a "Friday" page (H36 b) with W42, W06 and W11 does the job. |

## 2. Tomek: freelance product designer, four clients, books calls through Moduo

| Time | What he needs | Widget, depth | Fits? |
| --- | --- | --- | --- |
| 9:00 | What's due, what's first | **W05 Deadlines** T (the nearest as a big number), W09 Focus T | Yes. |
| 9:10 | Start working on the first thing | W10 Focus timer T, started from W09's row | Yes. One step. |
| 11:00 | A new booking came in | W18 Bookings T (wave 2) | Wave 2. Until then he learns it from the bell. |
| 12:00 | Who hasn't paid / which invoices to send | **W37 View** "Invoices to send" (a Tasks view) | Partly. Moduo has no Finance (not planned), so it's a list of tasks he keeps himself. Noted, not a gap to fill. |
| 15:00 | Client B waits for his reply on a proposal | **W14 Waiting on** shows *their* side; **W15** shows his | Yes. |
| 15:30 | How many hours did client A get this week? | W11 Time, on client A's page, by its projects | Yes, if Time follows the page's scope (H6 b). Check in round 3. |
| 18:00 | Done for today; tomorrow's first call? | | **G3** again. |

## 3. Kasia: second-year student, a thesis, a study group

| Time | What she needs | Widget, depth | Fits? |
| --- | --- | --- | --- |
| 8:00 | Classes today, rooms | **W01 Today** T (classes are recurring events) | Yes. |
| 10:00 | Between classes: what's due this week, per course | **W05 Deadlines** T; per course on that course's page | Yes. |
| 13:00 | Study block | W10 Focus timer T, Soundspace W12 T | Yes. |
| 13:05 | The thesis reading list | **W37 View** "Thesis reading" T → E | Yes. |
| 16:00 | The study group asked something | W50 Catch up T → M (Chat) | Yes; replying leaves Home (G2). |
| 20:00 | Exams: how long left? | W46 Countdown (a face, H28) | Yes. |
| 22:00 | Tomorrow's first class? | | **G3.** |

## 4. The other onboarding roles, briefly

- **Founder:** W16 Decisions, W15, W20 Portfolio set to projects, W28 Team now and W52 Board (agents, where ANW is on). Answered by wave 1, except the agents' Board, which awaits H41.
- **Developer:** W09 Focus, W10 timer, W37 View ("My open bugs"), W50 Catch up and W13 My status. **Gap G4:** code work (pull requests, builds) lives outside Moduo. W40 Link card is the only bridge. That's a connect-not-own question (2026-10-21 direction), not a widget to invent now.
- **Creator:** W05 Deadlines (publish dates), W03 Agenda, W32 Pinned note (ideas), W31 Quick capture and W37 View ("Drafts"). W22 Pipeline fits sponsors (wave 2).
- **Personal:** W38 Shortcuts, W46 Countdown, W45 Weather, W44 Clock, W03 Agenda and W41 Picture (later). Habits stays parked (redraw only).

## 5. What the walk-through found

| # | Finding | What it suggests | Whose call |
| --- | --- | --- | --- |
| G1 | People with many scoped pages (an agency with 8 clients) find a page one swipe at a time. | Page names on demand (H7 b) help, but a jump is needed: "Go to page…" in ⌘K (the command bar's call 26 already lists Home pages as places in Search) and number keys in H37. A row in **W20 Portfolio** opens that client's page, not only its Hub. | Agent's proposal, revisitable; ⌘K side is #5's |
| G2 | The most frequent action from W15 and W14 is *replying*, and every reply leaves Home. | Evidence for the one-line chat reply that H23 left as "say if you want it". H23 (a) stands; revisit only if your diary (A4) shows the same. | Maciej, after A4 |
| G3 | In the evening every persona wants tomorrow, and Today keeps showing a finished day. | **W01 Today turns to tomorrow** after your last event or the end of your working hours, with a quiet "Tomorrow" label; one step back to today. This is the widget-level half of H36. | Agent's proposal, revisitable (round 3 draws it) |
| G4 | Developers' main work isn't in Moduo. | Nothing now; W40 Link card covers a pinned PR or dashboard. | Not now |
| G5 | Time follows a scoped page only if W11 reads the page's scope. | Round 3 checks every wave-1 widget against "what does this show on a client page?" | Agent's check |
| G6 | The first look lands top-left. Every persona's first question is time-critical (today, the next meeting). | Starter pages put the time-critical widget top-left. Round 3 adds it as a layout guideline in the gallery's "suggested spot". | Agent's proposal |
| G7 | "What changed since I last looked" comes up at 8:40 and after every meeting. | A quiet mark on rows that are new since you last saw that widget. It's a row state in the kit, not a digest line. Rows lose it once seen. | Kit call in step 3 |

Nothing found needs a new widget beyond the catalogue. The gaps are about **time** (G3, G7), **moving between pages** (G1) and **replying** (G2).

## 6. Starter pages (feeds H8 b)

Each fits 8×4 with at least two cells free (DF-15). Sizes are checked against each widget's size list in the catalogue. Coordinates are (column, row) from the top-left; sizes are columns × rows. Pages marked with a "when" use H36 (b) if it passes; without it they're ordinary pages.

**Client work (agency or freelancer): "Today"**

| Widget | Size | At |
| --- | --- | --- |
| **W01 Today** | 4×2 | (0,0) |
| **W15 On my plate** | 2×2 | (4,0) |
| **W17 Meeting** | 2×2 | (6,0) |
| **W20 Portfolio** | 4×2 | (0,2) |
| **W14 Waiting on** | 2×2 | (4,2) |
| **W05 Deadlines** | 2×1 | (6,2) |
| free | 2×1 | (6,3) |

**Client work: one page per client** (made from Portfolio or "Add page", scoped):

| Widget | Size | At |
| --- | --- | --- |
| **W19 Hub** | 4×4 | (0,0) |
| **W17 Meeting** | 2×2 | (4,0) |
| **W16 Decisions** | 2×2 | (6,0) |
| **W14 Waiting on** | 2×2 | (4,2) |
| **W05 Deadlines** | 2×1 | (6,2) |
| free | 2×1 | (6,3) |

**Client work: "Friday"** (when: Friday from 15:00): W42 Done 2×2, W06 Slipped 2×2, W11 Time 2×2 by client, W08 Week ahead 4×2 (later; until then W03 Agenda 2×2). The rest is free for the person to fill.

**Founder:** W16 Decisions 4×2, W15 On my plate 2×2, W17 Meeting 2×1 (2×1 free below it); W20 Portfolio (projects) 4×2, W28 Team now 2×2, W52 Board 2×2 where ANW is on (else W14 Waiting on).

**Developer:** W09 Focus 4×2, W10 Focus timer 2×1, W13 My status 2×1, W02 Up next 2×1; W37 View 4×2, W50 Catch up 2×2, W38 Shortcuts 2×1. Four cells free.

**Creator:** W32 Pinned note 4×4 (ideas), W05 Deadlines 2×2, W03 Agenda 2×2, W37 View 2×2 ("Drafts"), W31 Quick capture 2×1, 2×1 free.

**Student:** W01 Today 4×2, W05 Deadlines 2×2, W10 Focus timer 2×2; W37 View 2×2, W32 Pinned note 2×2, W50 Catch up 2×1, W46 Countdown 1×1, W45 Weather 1×1. Four cells free. Plus one scoped page per course, offered after the first course project exists.

**Personal:** W09 Focus 4×2 (a personal list), W38 Shortcuts 2×2, W44 Clock 2×2 (if H34 a; else 2×1); W03 Agenda 2×2, W46 Countdown 2×1, W45 Weather 2×1, W31 Quick capture 2×1, W42 Done 2×1. Four cells free.

A first Home also carries W51 Getting started (onboarding's call 17 a) in the free cells until it's dismissed. Round 3 draws each starter page as a frame.
