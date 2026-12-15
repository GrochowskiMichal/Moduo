# Home widgets: round 2 catalogue

Written 2026-11-29 for call H10 ("we need even more… let's ideate"). The 20 shipped widgets are audited in §3.

**Reading guide.**
- IDs (W01…) are stable. Answer by ID.
- Sizes use spans from H1(c): 1×1 Small, 2×1 Medium, 2×2 Large, 4×2 Extra large, 4×4 Big, 8×2 Wide.
- **Scope** = it follows a scoped page (H6b).
- ◆ = has a native core (H3c), so it's a native candidate later (H12).
- **Wave:**
  - **1** = proposed first wave;
  - **H11** = already approved in the H11 table;
  - **2** = next;
  - **Later** = waits on something named.
- Every idea passes the own/connect/skip test (2026-10-21): it reads Moduo data, often across modules. Ideas that only mirror another app (stocks, news, RSS, music control) were left out.

## 1. The catalogue, by the job someone opens Home for

### A. Plan the day

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W01 | **Today** | One day line: meetings, scheduled task blocks and what's next in Focus. Join and check off from the tile. Grows from Calendar's Today (H10.1). | Calendar, Tasks, Focus | 2×2, 4×2, 8×2 | yes | ◆ | **1** |
| W02 | Up next | The next event with a countdown and Join. With no event left today, the next task instead. | Calendar, Tasks | 1×1, 2×1 | yes | ◆ | H11 |
| W03 | Agenda | The next days as a list. | Calendar | 2×2, 4×4 | yes | ◆ | H11 |
| W04 | Month | A month with busy days marked; a day opens Calendar there. | Calendar | 2×2 | no | ◆ | H11 |
| W05 | **Deadlines** | The next due dates across projects, as days left. At 1×1 it's the nearest one as a big number ("3 days, Acme launch"). | Tasks, projects | 1×1, 2×1, 2×2 | yes | ◆ | **1** |
| W06 | Slipped | Open tasks whose scheduled time has passed, oldest first, factual and never a red wall (the connector's "drift" list). One step each: Today, Later, Done. | Tasks | 2×1, 2×2 | yes | ◆ | 2 |
| W07 | Day load | "3h 20m planned, 2h free before 18:00" as one quiet bar; "Plan today" opens the Tasks queue. | Tasks, Calendar | 1×1, 2×1 | no | ◆ | 2 |
| W48 | Upcoming | Scheduled and due tasks for the next days, grouped by day. | Tasks | 2×2, 4×2, 4×4 | yes | ◆ | existing |
| W08 | Week ahead | Per day: meeting hours, task estimates and free time as a load bar (H10.6). | Calendar, Tasks | 2×2, 4×2 | yes | | Later: Calendar v2 time-blocking |

### B. Do the work

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W09 | Focus (what's next) | Today's "Tasks" widget: the queue's next tasks, check off with Undo. 1×1 = the next task only. | Tasks | 1×1, 2×1, 2×2, 4×2 | yes | ◆ | H11 |
| W10 | Focus timer | Today's Pomodoro, renamed; drives the shared Focus run. At 2×2 it also shows the task being timed and its checklist. | Focus, Tasks | 1×1, 2×1, 2×2 | no | ◆ | H11 |
| W11 | Time | Time tracked this week, by project. | Tasks | 1×1, 2×1, 2×2 | yes | ◆ | existing |
| W12 | Soundspace | The ambient mixer (a Home extra, H3c). | Soundspace | 2×1, 2×2 | no | | existing |
| W13 | My status | Your chat status (focusing, in a meeting, away) set in one step, and when the next meeting will interrupt you. | Chat, Calendar, Focus | 1×1, 2×1 | no | ◆ | 2 |

### C. Keep promises

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W14 | **Waiting on** | Where the ball is in someone else's court: tasks marked waiting, mail with "Remind me if no reply" set, and (new) questions you asked in chat with no reply. Each shows its age. Done is one step; Nudge opens the thread. | Tasks, Mail, Chat | 2×1, 2×2, 4×2 | yes | ◆ | **1** |
| W15 | **On my plate** | The mirror of W14: what waits on *you*. Tasks assigned or handed to you, @mentions, chat waiting for you (Catch up), and (new) mail that needs your reply. **The line with Activity:** an item stays here only until you answer it; Activity is what happened. | Tasks, Chat, Mail, comments | 2×1, 2×2, 4×2 | yes | ◆ | **1** |
| W49 | Inbox | Unread mail, snoozed mail due today and follow-ups due, per account (desktop mail engine). | Mail | 4×2, 4×4 | no | | existing |
| W50 | Catch up | Chat that's waiting for you, from Chat's Catch up. | Chat | 2×1, 2×2 | yes | | existing |
| W16 | **Decisions** | Messages marked as decisions in chat, newest first, with where and when. "What did we decide about Acme?" on a client page. | Chat (later Notes) | 2×1, 2×2, 4×2 | yes | | **1** |

### D. Meetings

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W17 | **Meeting** | One widget that changes with the meeting (absorbs H10.2 Meeting prep). **Before** (from 30 minutes): who's in it, linked notes, open tasks with those people, the last mail and chat with them. **During:** Join, the meeting note, Add task. **After** (up to 2 hours): write the recap, turn notes into tasks; it leaves when done. | Calendar, Contacts, Notes, Tasks, Mail, Chat | 2×1, 2×2, 4×2 | yes | ◆ | **1** |
| W18 | Bookings | New and upcoming bookings from your booking links, plus Copy link. | Calendar booking | 1×1, 2×1, 2×2 | no | ◆ | 2 |

### E. Clients and people

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W19 | **Hub** | The heart of a scoped page (H10.4, grown from Pinned item): for one client, project, person or tag. It shows the next meeting, open and overdue tasks, the last mail, recent notes, unread chat and files. On an unscoped page you pick what it's about. | everything, via links | 2×2, 4×2, 4×4 | yes (it *is* the scope) | | **1** |
| W20 | **Portfolio** | Every client (or every project, a setting) in one row each: last touch, next meeting, open and overdue tasks, unread. State shows as shape and text, never colour alone. It's the agency owner's "how are all my clients". Each row opens that client's page or hub. | Contacts, projects, everything | 2×2, 4×2, 4×4, 8×2 | no | | **1** |
| W21 | People to reach | Needs attention and Reconnect merged into one list. | Contacts | 2×1, 2×2 | yes | ◆ | H11 |
| W22 | Pipeline | Contacts by status (your renamable statuses: Lead, Proposal, Active…): a count per status and who moved recently. It's the light CRM's glance. | Contacts | 2×1, 2×2, 4×2 | no | ◆ | 2 |
| W23 | Clocks for people | Local time for the people you work with (members, and contacts with a time zone), with "in working hours" shown by shape. It grows from Clock. | Contacts, members | 1×1, 2×1, 2×2 | yes | ◆ | 2 |
| W24 | Dates | Birthdays, anniversaries and renewals from contact fields. | Contacts | 2×1, 2×2 | yes | ◆ | Later: contact date fields |

### F. Projects

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W25 | Project progress | Open vs done, and the next due date. | Tasks | 1×1, 2×1, 2×2 | yes | ◆ | H11 |
| W26 | Files | Recent attachments and linked Drive files in the scope (Files is a project view, 2026-10-21). | Spine attachments | 2×1, 2×2 | yes | | 2 |
| W27 | Client page | What the client saw, approved or commented on, on the shared client page. | Client page | 2×1, 2×2 | yes | | Later: client page |

### G. Team (Duo and Team plans)

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W28 | Team now | Today's Team widget: load per member plus Chat's now line. | Tasks, Chat | 2×2, 4×2, 4×4 | yes | | existing |
| W29 | Up for grabs | Tasks routed to your teams with no owner yet. Take is one step. | Tasks | 2×1, 2×2 | yes | ◆ | 2 |
| W30 | Huddles | Live huddles, with Join. | Chat calls | 1×1, 2×1 | yes | ◆ | Later: huddles |

### H. Capture and knowledge

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W31 | Quick capture | Type into the Inbox (a Home extra). Natively it's a button. | Tasks | 1×1 button, 2×1 field | yes (captures into the scope) | ◆ | existing |
| W32 | Pinned note | Shows a note's content; its checklists can be ticked. | Notes | 2×2, 4×4 | yes | ◆ | H11 |
| W33 | Recent notes | Recently edited notes. | Notes | 2×1, 2×2 | yes | | existing |
| W34 | Daily note | Today's note, made on first open, with its first lines. | Notes | 2×1, 2×2 | no | ◆ | Later: Notes v2 |
| W35 | Activity | What happened in the scope. | Spine | 2×2, 4×4 | yes | | existing |
| W36 | Recently linked | New links between items. | Spine | 2×1, 2×2 | yes | | folded into W35 (H71 a, 2026-12-14) |

### I. Make it yours (the customization engine)

These two let people fit Home to their own workflow without Moduo building every list.

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W37 | **View** | Any saved list from any module, drawn with that module's own row: a Tasks view or filter, a Notes folder, a Mail folder or label, a chat channel or DM, a Contacts status. "Thesis reading", "Acme channel", "Invoices to send". Native widgets have the same pattern (a configurable list). | any module | 2×1, 2×2, 4×2, 4×4 | yes | ◆ | **1** |
| W38 | **Shortcuts** | Buttons that each do one thing: open an item or a page, start Focus on a task, new task in a project, open a booking link, any web link. 1×1 = one big button; 2×1 = up to 4; 2×2 = up to 8. | any | 1×1, 2×1, 2×2 | yes | ◆ | **1** |
| W51 | Getting started | First run only (#3 onboarding, its call 17a): about five setup steps that tick themselves (capture a task, connect a calendar, get the Mac app for Mail, invite your team, make it yours). Each step opens its setup. It removes itself when every step is done or when dismissed for good. | onboarding state | 2×1, 2×2 | no | | 1 (first run) |
| W39 | Pinned item | Today's Pinned item. It grows into the Hub (W19); a plain single-item pin stays as Hub's smallest form. | spine | 1×1, 2×1 | no | ◆ | H11 |
| W40 | Link card | A rich preview of an outside link (Figma, Loom, Miro); click opens it. This is the 2026-10-21 "embed instead of whiteboard" idea, on Home. | none (link preview) | 2×1, 2×2 | yes | | 2 |
| W41 | Picture | One image from your attachments. A purely personal touch. | attachments | 1×1 to 4×4 | no | | Later |

### J. Look back

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W42 | Done | What you finished today or this week, quietly. | Tasks | 1×1, 2×1, 2×2 | yes | ◆ | 2 |
| W43 | Weekly review | On your review day: done, time by project, what slipped, next week's load, and "Start review". | Tasks, Calendar | 2×2, 4×2 | no | | Later: a review flow |

### K. Personal and ambient

| ID | Widget | What it does | Reads | Sizes | Scope | ◆ | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W44 | Clock | Time zones. | none | 1×1, 2×1 | no | ◆ | existing |
| W45 | Weather | Local weather. | open-meteo | 1×1, 2×1 | no | ◆ | existing |
| W46 | Countdown | Counts down to a date, **or to an item**: an event, a project's due date, a booking. | Calendar, Tasks | 1×1, 2×1 | yes | ◆ | existing, grows |
| W47 | Habits | Tick habits. Parked as a module since 2026-10-21, so it gets the redraw only. | Habits | 2×1, 2×2 | no | ◆ | existing |

W48–W50 were added after W47 so no ID moves; they sit under their jobs above.

## 2. The proposed first wave, and why

**New in wave 1 (10):**
- W01 Today
- W05 Deadlines
- W14 Waiting on
- W15 On my plate
- W16 Decisions
- W17 Meeting
- W19 Hub
- W20 Portfolio
- W37 View
- W38 Shortcuts

**Plus** the H11 rows already approved: Up next, Agenda, Month, Project progress, Pinned note, People to reach and Focus timer. **Plus** the 20 shipped widgets redrawn (§3).

**Why these ten:**
- **They answer the questions Home exists for**, across modules:
  - What's today (W01, W05)?
  - What do I owe, and what's owed to me (W14, W15)?
  - What did we decide (W16)?
  - What's this meeting about (W17)?
  - How is this client, and how are all my clients (W19, W20)?
- **W37 View and W38 Shortcuts are the customization engine.** Every workflow we didn't foresee is a saved view or a button away. This is the "make the space theirs" answer; widget count alone can't be.
- **Persona check:**
  - An agency gets W19, W20, W16, W14 and Team.
  - A freelancer gets W19, W05, W17 and Time (Pipeline and Bookings in wave 2).
  - A student gets a page per course (H6b) with W37, W05, Focus timer and Pinned note.
  - A founder gets W16, W15 and W20.
  - Personal life gets W38, Countdown, Weather and Habits.
- **Most of wave 1 reads data that exists today:**
  - waiting tasks;
  - mail "Remind me if no reply";
  - chat waiting for you (Catch up);
  - chat decisions;
  - handoffs;
  - scheduled-time drift;
  - links;
  - statuses.
- **Two inputs are new**, each a small rule in its module:
  - W14's "questions you asked in chat with no reply";
  - W15's "mail that needs your reply".
  Without them, W14 and W15 still work from the rest. These were checked by a search of the app code, not by running it.

**Wave 2 (10):** W06 Slipped, W07 Day load, W13 My status, W18 Bookings, W22 Pipeline, W23 Clocks for people, W26 Files, W29 Up for grabs, W40 Link card and W42 Done.

## 3. The 20 shipped widgets: audit and what happens to each (H19)

This comes from a read-only code audit on 2026-11-29 (`origin/maciej` 26749c9cf). `W/` = `apps/app/src/features/dashboard/ui/widgets/`. Every widget is redrawn at each size it supports in round 3. This table covers what's wrong today and where each widget goes.

**The finding behind most rows:** sizes mostly change a row count while the layout stretches. The row budget follows width, not height: a 2×2 and a 4×2 are the same height but get 3 and 5 rows. Only Time and Soundspace really change layout by size, and only Upcoming measures its real height.

| Widget today | What's wrong (code audit) | What happens |
| --- | --- | --- |
| Tasks | The title "Tasks" sits over "Focus 7", and the count repeats what the list shows. Rows are hand-built instead of using the shared row. | Becomes **W09 Focus (what's next)**: 1×1 = the next task only; 2×1, 2×2, 4×2. No repeated count. |
| Upcoming | Middle dots in the times ("3:00 PM · 45m"). Its day headers are styled differently from every other widget's section labels. | **W48**: 2×2, 4×2, 4×4. Copy and labels unified. |
| Time | Middle dot in the summary. Its big number changes size between S and M. | Stays as **W11**: 1×1 = the week's total, scaling (H2c); 2×1, 2×2. |
| Team | Rows can't be clicked. The whole list scrolls with no limit. The load line joins parts with middle dots. It reads Chat presence on its own. | Becomes **W28 Team now**: a row opens that person's tasks; it fits rows with "N more" (H4); 2×2, 4×2, 4×4. |
| Quick capture | Ignores size (M is a stretched S). Middle dots in the hint and in the sync toast. | **W31**: 1×1 = a button that opens the capture bar; 2×1 = the field. Gives up ⌘N (H14). Captures into the page's scope (H6b). |
| Today (Calendar) | XL is the same 5 rows stretched. Events beyond the budget drop with no "N more". There's no "not connected" or error state. Its loading looks unlike every other widget. Its "now" can go stale. | Becomes **W01 Today** (the day line). Its 1×1 and 2×1 form is **W02 Up next**. |
| Notes | 2×1 and 2×2 add a snippet line but keep the same row budget, so rows get cut. Its empty state hardcodes a shortcut. | **W33 Recent notes**: 2×1, 2×2, fitted by height. The shortcut comes from the keys registry (#5). |
| Inbox (Mail) | It reads the mail store directly, which the dashboard rule forbids. Section counts show the cut list, so they understate. No "N more". A count repeats the per-account counts. | **W49**: 4×2, 4×4. Moves onto the shared data sources. Counts are true. Each section gets "N more". Mail follow-ups also feed W14. |
| Catch up (Chat) | It reads the chat store directly. "N more" sits inside the scroll area. The section label repeats the title. Middle dots in rows. | **W50**: 2×1, 2×2 (Chat's own glance). Chat addressed to you also feeds W15. |
| Needs attention | A near-copy of Reconnect. | Merged with Reconnect into **W21 People to reach** (H11). |
| Reconnect | A near-copy of Needs attention. Its "N days ago" text lives in the widget, not the shaper. Its empty copy is in a different voice. | Merged into **W21**. |
| Recently linked | "N more" goes nowhere. Two names, an arrow and a tag in one row truncate badly at small sizes. | **W36**: 2×1, 2×2, two-line rows. Candidate to fold into Activity (W35) later. |
| Activity | "N more" goes nowhere. | **W35**: follows the page scope. "N more" opens notifications. |
| Pinned item | Ignores size. A deleted item still shows its old name. The tag shows a raw type id. It edits through a pencil while most widgets use ⋯. | **W39**: becomes the Hub's smallest form (1×1, 2×1). Shows the live name, a deleted state, and a readable type. |
| Pomodoro | Reads the workspace store directly. Its idle caption repeats the title. The progress bar uses raw sizes. Its ⋯ form silently edits Focus lengths for the whole app. | Becomes **W10 Focus timer**: 1×1, 2×1, 2×2 (2×2 adds the timed task and its checklist). Lengths link to Focus settings and say they're app-wide. |
| Habits | "N more" goes nowhere, so habits past the budget can't be seen or ticked. It ignores view-only access. Emoji icons with a "•" fallback. Raw input. | **W47**, redraw only (Habits is parked). "N more" opens the habit list in the ⋯ popover. It respects view-only. |
| Clock | 2×1 can show a scrollbar. | **W44**: 1×1 time; 2×1 adds zones, fitted. The time scales with the tile (H2c). Seed for W23. |
| Weather | It refetches ("Loading…") on every return to Home, because its data lives in the widget. Celsius only. Emoji icons. Setup has no cancel. | **W45**: weather becomes a data source like the others, so it keeps its last value. A °C/°F setting. Drawn icons. |
| Countdown | Setup has no cancel. Middle dot in the units. "🎉 Done". Redraws 4 times a second. | **W46**: 1×1, 2×1. It can count down to an item (event, due date, booking) as well as a date. |
| Soundspace | Hardcoded sizes and colours instead of tokens. 40 px rows unlike the rest. Sliders and remove ignore view-only. Middle dot in "Mix · 3". The list scrolls. | **W12** (a Home extra, H3c): 2×1, 2×2. Moves onto tokens and the shared row; respects view-only. |

**Three sizes differ from the H11 table you approved** (confirm or strike in H19):
- **Today (W01)** adds 2×2. H11 had 4×2 and 8×2.
- **Focus timer (W10)** adds 2×2, with the timed task and its checklist. H11 had 1×1 and 2×1.
- **Recently linked (W36)** is 2×1 and 2×2. H11 had 2×2 and 4×4, shared with Activity.

**Fixes that apply to every widget (built once, in the widget kit):**
1. **States designed once:** loading, empty, error, offline or stale, no access, not connected. Today no widget reads its source's error flag, so a failed load shows the cheerful empty message ("Enjoy the calm"). Only Catch up and Weather have an error state.
2. **Rows fit by height, and each size is a real layout** (P1), not a bigger row count.
3. **Every "N more" leads somewhere.** Activity, Recently linked and Habits are dead ends today; Today, Inbox and Team have none.
4. **One settings pattern:**
   - Settings always open from ⋯.
   - An unset widget shows one "Set up" button that opens the same popover.
   - Every setup has a cancel.
   - Agent's choice: rejected the inline pencil, because it's a second way to do the same thing.
5. **One voice in the copy:**
   - no middle dots (8 places) or em dashes;
   - no title repeated inside the widget (Tasks, Pomodoro, Catch up);
   - empty states written in one voice;
   - shortcuts read from the keys registry.
6. **Data only through the dashboard's sources.** Inbox, Catch up, Pomodoro, Team's presence line and Weather move off their own stores. That's the same step as the widget contracts (§5 of the REPLAN).
7. **Design-system parts only:** no raw inputs, no emoji as icons, no hardcoded sizes.
8. **Dead code:** the "coming soon" comments and the unused `SHIPPED_WIDGET_TYPES` go.

## 4. Shipped since the audit (2026-12-08)

| Widget | Where it comes from | What happens |
| --- | --- | --- |
| **W52 Board** (agents) | Mike's ANW-12, built 2026-12-01 (`W/board-widget.tsx`, `specs/anw-v1.md`). It lists D.I.s at work (marking those available now), leases held, and the approvals and questions waiting for you. It's offered only in workspaces with ANW switched on. | Pending call H41 (REPLAN §9). Recommended: it gets the same round-3 design pass as the other shipped widgets, listed under "Across modules", with agents' rows drawn like people's rows (no AI colour or badge). Agents' proposals show dashed inside the widgets that already show that kind of item. |

## 5. Concepts from the overnight pass (2026-12-08, agent's ideas, not in the catalogue yet)

Drawn in `prototypes/widget-concepts.html`. Whether any of them joins the catalogue is H48. Sources and how well they were checked are in `research/widget-ideas-scouting.md`.

| # | Widget | What it does | Reads | Sizes | Came from |
| --- | --- | --- | --- | --- | --- |
| W53 | Close the day | What's still open across modules at the end of the day (tasks to roll, replies owed, meetings with no notes), each with its one-step action; "Close the day" rolls the rest. | Tasks, Mail, Chat, Calendar, Notes | 2×1, 2×2 | Sunsama shutdown, Akiflow rituals (search excerpts) |
| W54 | At risk | Tasks due soon whose estimate doesn't fit the free calendar time before the due date. | Tasks, Calendar | 2×1, 2×2 | Motion (known, not checked) |
| W55 | My promises | Promises you made in sent mail and chat, offered as tasks with the date filled in. | Mail, Chat, Tasks, an agent | 2×2 | Gmail and Superhuman nudges (known, not checked) |
| W56 | Pulse | Every touch with a client as a day grid over 26 weeks; at 4×2 a Portfolio face with one strip per client. | Contacts, Mail, Chat, Calendar, Tasks | 2×1, 4×2 | contribution grids in habit apps (search excerpts) |
| W57 | Pick up | Where you left off: unsent draft, note mid-edit, paused Focus run, half-done checklist. | Mail, Notes, Focus timer, Tasks | 2×1, 2×2 | agent's idea |
| W58 | On this day | A year ago today, across modules. | all | 2×2 | Day One (page read) |
| W59 | Agent output pin | One agent's latest result, refreshed when it runs. | agents (ANW) | 2×1, 2×2 | TerminalWidget (search excerpts) |
| W60 | People who matter | Chosen people's latest mail or chat in one list, with their open tasks. | Contacts, Mail, Chat, Tasks | 2×2 | Spark priority widget (search excerpts) |

**New faces:** usual range for W08 Week ahead; time vs done for W25 Project progress; next gap for W07 Day load at 1×1; since (counting up) for W46 Countdown; by urgency for W37 View.
