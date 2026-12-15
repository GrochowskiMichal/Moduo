# Spec: Search and New, one bar for finding and making

> Status: **Ready** (every call answered, 44 and 45 on 14 Dec; building starts on Maciej's go) · Owner: maciej · Planned 2026-11-29 → 2026-12-14 (/s1, `t/maciej/command-bar-replan`) · Related: `.design/command-bar/REPLAN.md` (the decision record), `.design/command-bar/research/` (competitors, community, design patterns)
>
> **Design:** [Search and New, final frames](https://claude.ai/artifact/RZpNKqYbSDuAHjZxxiBN2t), source `.design/command-bar/prototypes/final.html`. `#id` is a frame in its switcher (`window.studio.states`); a UI section is built to match its frame. The frames are drawn on the real shell (New and Search in the top bar, Live capsules in the bottom bar).
>
> **Decisions:** `REPLAN.md` §5, calls 1–43, every one answered by Maciej (9 and 14 Dec, on the [decision page](https://claude.ai/artifact/3w6c2kg1sbNP6HaxgX5miu)) or settled by his words in another plan. Numbers in brackets cite a call. **(A)** marks an agent's choice: deferred to by Maciej, confirmed for building, revisitable. Calls **44–45** were raised by the drawing and **46–47** by building SN-7; Maciej answered all four on 14 Dec: a.
>
> **Builds on:** the ⌘K palette (GS-2…GS-10, DF-10), Quick capture (SH-1, TV-U14, Tasks calls 90–94), the hotkey registry (TS-6) and Mail v4's preset layer (MV4-12b). It changes them only where this spec says.

## Scope

Moduo has one bar for the two most frequent things people do: find something (⌘K) and make something (⌘N). Both verbs open the same bar at the top centre; a number picks the module (⌘3 Tasks, ⌘4 Calendar …, ⌘1 everything or your Inbox), the same number again picks that module's second type, and the other verb switches without losing what you typed. Search finds items, places and commands, and acts on a result without opening it; New turns a sentence (Polish and English) into a task, note, event, email, person, message or any other type, with a shared top part and each module's own part under it. The same bar links anything to anything. Behind it, every key in the app comes from one table that web and Moduo Native both read, and every key can be changed.

It replaces four create doors (⌘N per module, ⌘⇧K Quick capture, ⌘⇧N new note, the Home widget's field) and the palette's chips. It ships behind a `search-and-new` flag until SN-14 turns it on and removes the old surfaces. No new route, no IA change. Desktop first; the web build gets ⌥ keys (14).

## Product behavior & UX

### 0. The grammar (2, 3, 1, 8, 9, 20, 30) *(#find-hold, #find-everywhere)*

| Press | Search (⌘K, the top bar's Search, `/` in a module) | New (⌘N, the top bar's New) |
|---|---|---|
| the verb alone | this module; on Home, everything; on a Home page about a client, that client (21) | this module's main type, in the exact place you're looking at (21) |
| verb, then ⌘2–7 | that module | that module's main type |
| verb, then ⌘1 | everything | a task in your Inbox (5) |
| the same number again | — | the module's second type: Task → Project, Event → Booking link, Person → Company, Message → Channel (23) |
| the other verb while open | switches, keeps what you typed (3) | |
| the same verb again | closes | |
| no bar, ⌘1–7 | go to Home / that module (unchanged) | |

- **Numbers follow your module order** (1): Home is always 1, then the modules in the order you set (SN-13; today's order is Notes 2, Tasks 3, Calendar 4, Email 5, Contacts 6, Chat 7). A **hidden tab keeps its number** (8, AO-9) and still shows in the bar. Numbers only move when your order or permissions change.
- **Module tabs are always visible** under the line, in the same order, the current one marked (20 b). **Holding ⌘ for 350 ms** shows their numbers in place (nothing moves). Typing a module's name and pressing Tab switches to it.
- **One numbering everywhere** (30): the island's New and New from any app use the same numbers.
- The bar opens **at once on the verb**; numbers only narrow it, so nothing waits for a second key.

### 1. The bar (19, 39, 40, 28) *(every frame)*

1. **Top centre, 640 wide, its top edge fixed**; the line you type in never moves; results grow downward only, up to 480 tall (19 a). The same place and width for both verbs.
2. **No opening animation**: drawn on the next frame, highlight moves instantly; it closes with a quick fade at the motion tokens (39 a). The bar is mounted once and revealed, never rebuilt per open; keys typed before it draws go into the line (A).
3. **Anatomy, top to bottom:** the line (in New: the type token at the left and where it lands at the right) → the module tabs row → in New, the pills row → the body (results, or the module's own part) → the **hint line** (28 b).
4. **The hint line is always on** (28 b): "Hold ⌘ for numbers" at the left, then the keys for what you're doing (Find: ↵ Open, ⌘↵ Right panel, Tab Actions, ⇧↵ Make it new, esc Close; New: per type, §4). One switch, **Settings → Keyboard → "Show keyboard hints"**, on by default, hides it; the same switch covers menus and tooltips (it replaces Mail's device-only "Shortcut hints") (A).
5. **Esc** closes in one press, except inside a result's actions (back to results first) and in Link mode (back). New keeps its draft. Focus returns where it was (A).
6. A **scrim** dims the app; a click on it closes.
7. **Before you type it is never blank** (40 a, 11 a): see §2.1.

### 2. Search (⌘K)

#### 2.1 Before you type (11, 40) *(#find-here, #find-scoped-home)*
- With an item open or selected: **its actions** (from the one action list, §6, each with its key), then **what it's linked to**, then **Recent** for this module, then **Places** for this module.
- With nothing selected: Recent, then Places; on Home also three commands with "type / for all".
- On a Home page about a client: "About Acme" (that client's recent items), then places.

#### 2.2 Typing (2, 9, 10, 22, 26) *(#find-results, #find-everywhere, #find-nothing, #find-mail, #find-filter, #find-date)*
- **Scoped to a module:** that module's results, flat, best first; above them **the module's own filters** as chips (10 a): Tasks Status, Assignee, Project, Due; Notes Folder, Tags, Edited; Calendar Calendar, Date; Mail From, Has attachment, Date, Unread; Contacts Company, Tag, Status; Chat From, In, Date. Email and Chat end with **"See all in Email / Chat"**, which opens their full search page on the same query and the same engine.
- **Everywhere:** a Top result, then groups **in tab order**, three rows each, each heading with its number and "Show all N" (switches to that module) (9 a).
- **Nothing in this module:** "No matches in Notes for “invoice”", then the first three from everywhere under "Everywhere ⌘1" (2).
- **Places and filters are results** (26 a): views (Tasks › Upcoming, a Mail tab), Home pages by name, Settings sections. `@ana` and `#billing` become a filter line ("Things with **ana**, tagged **#billing**"). In Calendar a typed date is a place: "Thu in the calendar" ↵ goes to that day.
- **The last row is always "New task “…”"** (this module's main type; on Home a task) with ⌘N (22 a). ↵ on it, or ⌘N, takes your words into New; **⇧↵ anywhere makes it at once** without opening New.
- Backspace on an empty line widens to everything. Exact titles always rank first; what you picked before for these letters rises next (36 a, §2.6).

#### 2.3 Acting on a result (13) *(#find-actions)*
- ↵ opens. **⌘↵ opens it in the right panel.** **Tab** lists its actions, each with its key; ↵ runs one; Esc goes back to the results. Actions come from the one action list (§6) for that item's kind, plus "Open", "Open in the right panel", "Link to…", "Copy link".
- Tab no longer steps the type chips (they're gone; the tabs row and numbers replace them).

#### 2.4 Commands (12, 4) *(#find-commands)*
- `/` as the first character lists **commands only**, each with its key (or "No key yet"), found by old names too ("archive" finds Done, "capture" finds New in Inbox). Commands also appear under results when they match.
- Commands come from the key table (§7): every command with `inBar` is listed. "New in Inbox" is Quick capture's job as a command with no default key (4 a).
- No theme commands (themes round 1).

#### 2.5 Reopening (27) *(#find-history)*
- Search always opens fresh. **↑ in the empty line brings back earlier searches**, newest first, up to 20, per person on this computer.

#### 2.6 Learning (36)
- When you open a result after typing a query, the bar remembers that pick for those letters; next time the same letters rank it right after exact titles. Rows never reorder while you're choosing (late results go below the highlighted row). **"Reset what Search learned"** in Settings → Keyboard (Search and New group) clears it.

#### 2.7 States *(#find-loading, #find-error, #find-offline)*
- **Slow:** this computer's rows show at once; the busy line ("Still searching …") appears only after 800 ms (A).
- **Server unreachable:** "Search couldn't reach the server. Showing Recent and what's on this device." with Retry; never an empty "no results".
- **Offline:** "Offline. Showing what's on this device." Mail's on-device search still answers on the desktop.

### 3. Link mode (34) *(#link)*
- "Link to…" opens the bar in **Link mode**: the line reads "Link {item} to…", the tabs row hides, results come from everywhere; **↵ links and closes**, **⌘↵ links and stays** for the next (a check marks what's linked), Esc goes back.
- It opens from: a result's actions (Tab → Link to…), the selection's actions in Search, the right panel's "+ Link" menu's "Search everything…" row, and **L** in every module (call 44 a).
- **Each module's own ways of linking stay** (his note on 34): the right panel's + Link picker, drag and drop onto the right panel, `[[` in Notes, @mentions. They write the same links.
- The toast: "Linked {a} to {b}" with Undo.

### 4. New (⌘N)

#### 4.1 The shared top (6, 21, 24, 33, 38) *(#new-task)*
Every type has the same top part:
1. **The type token** at the left ("Task ▾"): click or hold ⌘ for the numbers; the menu lists every type with its number.
2. **The line**: your words. Placeholder per type ("Task name, then a date, @person or #tag").
3. **Where it lands** at the right (21 a): the exact place you're in (project › section, folder, calendar, account, conversation); click to change. On Home it's Inbox; on a Home page about a client it's that client's project (or "Linked to Acme").
4. **The tabs row** with the types (Inbox, Note, Task, Event, Email, Person, Message; the current module's token shows the second type when you've pressed its number twice).
5. **The pills row** (38 a): every recognised part is a pill (a date, a time, @person, #tag); **click a pill, or ⌫ right after it, and its words go back into the line** as text. Quotes keep words literal ("“Friday” photos"). Text that came from an email, a message or the clipboard is never parsed unless you accept a suggestion; that includes "Make a task" from a chat message (call 47 a): its dates are offered, not applied. When something is open or selected, a dashed **"Link to: {it}"** pill is offered; one click links it (33 b). Actions that say "from this" (Make a task from this email) always link.

**Keys (24 a, Tasks 91):** ↵ adds and closes; **⌘↵ adds and keeps the bar** for the next (project, tags and assignee carry over); ⇧↵ adds a description line; the toast has Open and Undo. **Esc keeps the draft** (with its destination) for the next ⌘N of that type.

**What @ means** is the same idea everywhere, "who this is for": a task's assignee, an event's guest, an email's or message's recipient, a project's lead.

#### 4.2 Each module's own part (6, his note) *(#new-task, #new-inbox, #new-project, #new-note, #new-event, #new-booking, #new-email, #new-person, #new-company, #new-message, #new-channel)*
Under the shared top, each type shows **what else you can add**: quiet dashed buttons, each showing the typing that sets it (so the bar teaches its grammar), and a button disappears once its part is set. Some types add a helper.

| Type | What else you can add | Helper | ↵ |
|---|---|---|---|
| **Task** (Tasks, Home) | Due `fri`, Priority, Assignee `@`, Tags `#`, Description `⇧↵`; today's capture pills (Assign, Due, Tags, Priority, More: templates, files, subtasks, paste a list) | On Home and Inbox: "Make it an event ⌘4" when the words hold a time and a person (5 a); never switches on its own | Add |
| **Project** (⌘3 twice) | Lead `@`, Due, Colour, Members | "Start from": Blank project, then templates | Add |
| **Note** (Notes) | Tags `#`, Body `⇧↵` | "Start from": Blank note, then templates | **Opens the note in Notes' editor** (6 a); typing a title first works too. **⌘↵ saves it to the destination and keeps the bar** (a quick note) |
| **Event** (Calendar) | When `thu 14`, Guests `@`, Repeat, Place or video, Notes `⇧↵`, Alert | **The day strip**: the day your words name (today if none), your events on it, the new one placed (1 hour by default), "Free" or "Overlaps {event}" in amber (C10's composer as one strip) | Add |
| **Booking link** (⌘4 twice) | Questions, Buffer | Length chips 15 min, **30 min**, 45 min, 1 hour; working hours; the link it makes | Add |
| **Email** (Mail) | To `@`, Cc | "Start from a template" (Mail's templates) while the line is empty | **Opens Mail's composer** with the recipients, subject and template filled (6 a) |
| **Person** (Contacts) | Email, Phone, Company, Tags `#` | **Duplicate guard** (25 a): "Already in Contacts" lists matches as you type; ↓ ↵ opens one instead, ↵ alone still adds | Add |
| **Company** (⌘6 twice) | Website, Tags `#` | The same guard for companies | Add |
| **Message** (Chat) | Schedule | **"To"**: a person and channel search (Chat call 11); ↓ ↵ picks, or type `@` | **Sends** with Undo in the toast (call 45 a) |
| **Channel** (⌘7 twice) | — | Private switch; "Members, topic and the rest are set in Details later" (Chat call 11) | Add |

#### 4.3 Where ⌘N goes in each module (6 a, 4 a, 7 a)
- **⌘N is always the bar**, on this module's main type, in the place you're looking at: Tasks the project and section (and Today's queue top), Notes the open folder, Calendar the selected day (the day strip starts there), Mail the account you're in, Contacts People, Chat the open conversation's people are *not* prefilled (Chat 11: New message starts from a person search).
- **Retired:** ⌘⇧K (Quick capture) and ⌘⇧N (new note). Their jobs are ⌘N on Home, ⌘N ⌘1 and ⌘N ⌘2. "New in Inbox" stays a command anyone can give a key in Settings → Keyboard. The Home Quick capture widget's field opens the bar (H14 a).
- **Search → New** (3, 22) *(#new-from-search)*: ⌘N while searching switches to New with your words; ⌘K goes back.

#### 4.4 Polish and English (37, 38) *(#new-polish)*
- Both, always, 24-hour first: jutro / tomorrow, dziś, pojutrze, pon … ndz / mon … sun and full day names in their cases (piątek, piątku, w piątek, do piątku), "o 15", 15:30, 1530, 25.12. (its next occurrence), "za 3 dni" / "in 3 days". "do"/"by" + a day sets **Due**; a bare day with no time also sets **Due**, since tasks have no day-only schedule (call 46 a); a day with a time schedules. A bare time means its next occurrence; after midnight "tomorrow" means the coming day.

#### 4.5 States *(#new-viewonly, #new-offline)*
- **View-only module:** its type shows greyed in the tabs row and token, with "View only in Calendar. Ask an owner for edit access, or press ⌘3 for a task." (A)
- **Offline:** tasks and notes queue and go out when you're back; other types say "Needs a connection".

### 5. Inside text (42) *(#find-intext)*
- In Notes, Mail's composer and Chat's composer, **with words selected the first ⌘K is the editor's link field**; a second ⌘K opens Search. With nothing selected ⌘K is Search.

### 6. One action list per kind of item (31, 13, 11)
- Every action on an item kind (task, project, note, event, email, person, company, message, channel) is defined **once**, with one name and one key, and read by: the bar's actions (§2.1, §2.3), right-click menus, bottom-bar mode rows, the ? sheet and Moduo Native's menus. Snooze is **H** everywhere (Chat call 27, built).

### 7. Keys: one table, your own keys (16, 18, 28, 14, 29)
- **One table of commands as data**, read by the web app, the desktop app and Moduo Native (REPLAN §4). The ? sheet, tooltips, the hint line, command rows, Settings and native menus all read it.
- **Settings → Keyboard** *(#keys-settings)*: the Preset (Moduo, Superhuman / Gmail, Spark, Apple Mail, as built), **"Show keyboard hints"** (on), **Find a command or a key**, then every command grouped (General, Search and New, Go to, each module), each with its keys; click a key, press new keys; **a clash shows before it saves** ("⌘⇧T already opens “New task in Tasks”. Replace it, or press other keys."); changed keys say "yours" with Reset; **Reset all keys**. **Fixed** keys are shown locked: Esc, ↵, the Mac's menu keys (⌘Q ⌘W ⌘H ⌘M ⌘,), zoom (⌘+ ⌘− ⌘0), text formatting inside editors. **Changing a module's key changes it inside the bar too**: Go to Tasks on ⌘T means ⌘K ⌘T searches Tasks and ⌘N ⌘T makes a task. Settings v2 (mini-project #1) may restyle the page; the behaviour is this spec's.
- **The ? sheet** *(#keys-sheet)*: generated from the table, your keys as they are, grouped as Settings groups them; header "Preset: Moduo, 1 key changed" and "Change in Settings → Keyboard" (18 a).
- **The web** *(#keys-web)*: New is ⌥N; the numbers inside the bar are ⌥1–7; ⌘K stays (14 a). No other ⌥ + letter keys in the bar (they type Polish letters). On a layout where ⌥N types a letter (Polish: ń), ⌥N inside the bar's line types it, and New is reached with ⇧↵ or the New row instead; ⌥1–7 always pick a module (their symbols are rare) (A). Keys are ignored while an input method is composing.
- **Keys from any app** (Moduo for Mac only, 32 b): Settings → Keyboard offers ⌃⌥N New, ⌃⌥S Search, ⌃⌥M the island with a clash check, **off until you turn them on**; Getting started offers the same.

### 8. Moduo Native and other apps (29, 32, 35) — Mike's lane
Moduo Native draws with **Rune** since 7 Dec (`docs/decisions/toolchain.md`, Mike's call) and has Tasks only so far. It gets the same bar, keys and dates as the web app, from the same table and the same test cases, so the two can't drift.
- **The same bar** (§0–§5) on Rune, Tasks first; the tabs row lists the modules native has, and a module joins it when it ports (A).
- **The same dates** (§4.4): native's own capture parser learns the same Polish and English, checked against the web's cases.
- **Menus carry the grammar** (29 a): File › New ▸ each type with its key; Edit › Search ⌘K; Go › Home ⌘1 … Chat ⌘7; each module's actions under its own menu, from the one action list.
- **Keys from any app** (32 b) as §7.
- **Spotlight** (35 a): New task, note, event and message actions and an Open action as App Intents; Moduo items indexed so ⌘Space finds them. A Raycast extension on Moduo's MCP comes after alpha.

## Edge cases

- **A hidden module** keeps its number; in the bar its tab shows dimmed with its number, and Search and New still work for it.
- **A module you can't use** (permissions) isn't in the tabs row and its number goes to the next module, as the top bar's tabs do today.
- **A module behind a flag that's off** is treated as unusable.
- **⌘1–7 on AZERTY** match by physical key (`event.code`), so ⌘3 works where 3 needs Shift.
- **⌘ held by habit** (⌘K then a long hold): numbers show after 350 ms; releasing ⌘ hides them; nothing else changes.
- **Typing before the bar draws:** the keys land in the line, in order.
- **Late results** never move the highlighted row; they go below it.
- **A query of one character** searches places and commands only (the server needs two, `searchableQuery`).
- **`/` inside a sentence** in New is text, not a command; only a leading `/` in Search is.
- **A pasted multi-line list in New (Task)** keeps today's paste-a-list behaviour.
- **A pill undone** stays undone for that draft; the same words typed again later parse again.
- **Quotes**: words in quotes never parse; the quotes are dropped from the title.
- **Duplicate guard** checks only contacts you can see; it never hints at a teammate's private contact (Contacts audit, PERM-3…8).
- **Message with no recipient:** ↵ picks the highlighted person; with nothing picked and nothing highlighted ↵ does nothing and the To list stays.
- **⌥N on the web with a Polish layout:** inside the bar's line ⌥N types ń (the key event carries a letter), so it never switches verbs mid-word; outside text fields it opens New as usual.
- **Email in the web build** where Mail needs the desktop: the Email type shows "Mail needs the desktop app" greyed (Mail 59 b).
- **Link mode on an item you can't edit:** rows you can't link are greyed with "View only"; linking writes through `links_op_create`, which re-checks.
- **Rebinding to a reserved key** is refused with the reason ("⌘W closes the window on the Mac").
- **Rebinding to a key another command holds in the same scope** shows the clash; Replace moves it (the other command becomes unbound and says "No key").
- **A rebound module key and the web:** a person's own key applies on both; ⌥ defaults apply only to keys still at their defaults.
- **Two computers:** keys and "Show keyboard hints" sync per person; ↑ history and the draft stay on this computer.
- **The keymap from a newer app version** (unknown command ids) is kept and ignored.
- **Screen readers:** the bar is a combobox with a listbox; the result count is announced after a pause; the hint line is hidden from them (keys are in each option's `aria-keyshortcuts`); tested with VoiceOver in the desktop app's WebKit.
- **Reduced motion:** the closing fade and toast fade are off.
- **Offline New of an online-only type:** the draft is kept; the type says "Needs a connection".
- **Search fails mid-type:** the error line replaces the busy line; Retry re-runs the current query.

## Acceptance criteria

**The grammar and the bar**
- **AC1** — ⌘K opens Search scoped to the module you're in (everything on Home), and ⌘N opens New on that module's main type; the same verb again closes; the other verb switches and keeps the line. *(#find-here, #new-task, #new-from-search)*
- **AC2** — With the bar open, ⌘1–7 pick a module by your module order (⌘1 = everything in Search, Inbox task in New); pressing the current module's number again in New switches to its second type and back. *(#find-everywhere, #new-project, #new-booking, #new-company, #new-channel)*
- **AC3** — The module tabs row is always visible under the line in tab order with the current one marked; holding ⌘ for 350 ms shows the numbers in place without moving anything; typing a module's name then Tab switches to it. *(#find-hold)*
- **AC4** — A hidden tab keeps its number and shows dimmed in the tabs row; a module you can't use isn't listed. *(#find-hold with Contacts hidden)*
- **AC5** — The bar sits top centre at 640 wide with a fixed top edge, appears on the next frame without an animation, and keys typed before it draws land in the line. *(every frame)*
- **AC6** — The hint line is shown by default with the keys for the current mode and type, and "Show keyboard hints" in Settings → Keyboard hides it (and the keys in menus and tooltips) on every computer of that person.
- **AC7** — Esc closes the bar in one press except inside a result's actions or Link mode (back first); focus returns to where it was; New keeps its draft and destination for the next ⌘N of that type.

**Search**
- **AC8** — Before typing, with an item selected, Search lists its actions with keys, then its linked items, then Recent, then Places; with nothing selected, Recent then Places; it is never blank. *(#find-here)*
- **AC9** — Scoped Search shows that module's filter chips; Email and Chat end with "See all in Email / Chat", which opens their search page on the same query. *(#find-results, #find-mail)*
- **AC10** — Search everywhere shows a Top result, then groups in tab order with their number and "Show all N"; nothing in a module shows "No matches in {module}" and the first results from everywhere. *(#find-everywhere, #find-nothing)*
- **AC11** — Views, Home pages and Settings sections appear as Places; `@name` and `#tag` filter and read as a line; a date typed in Calendar's Search offers going to that day. *(#find-filter, #find-date)*
- **AC12** — The last row is always "New {type} “…”"; ↵ on it or ⌘N moves the words into New; ⇧↵ makes it at once with a toast. *(#find-results, #new-from-search)*
- **AC13** — ↵ opens a result, ⌘↵ opens it in the right panel, Tab lists its actions with keys; Esc returns to the results. *(#find-actions)*
- **AC14** — A leading `/` lists only commands, each with its key or "No key yet", found by their old names too. *(#find-commands)*
- **AC15** — Search opens fresh; ↑ in an empty line fills in the previous searches, newest first. *(#find-history)*
- **AC16** — After you open a result for a query, the same letters rank it right after exact titles next time; "Reset what Search learned" clears it.
- **AC17** — When the server is slow, this computer's rows show at once and the busy line appears only after 800 ms; late results never move the highlighted row; unreachable shows the error line with Retry and keeps Recent; offline says so. *(#find-loading, #find-error, #find-offline)*
- **AC18** — On a Home page about a client, Search means that client and New files into it. *(#find-scoped-home)*

**Link**
- **AC19** — Link to… opens Link mode; ↵ links and closes with an Undo toast; ⌘↵ links and stays with a check on the linked row; the right panel's + Link, drag and drop and `[[` still link as today. *(#link)*

**New**
- **AC20** — New's top part is the same for every type: type token, line, where it lands (the exact place you're in, changeable), tabs row, pills row. *(#new-task … #new-channel)*
- **AC21** — Dates, times, @people and #tags become pills; clicking a pill or ⌫ right after it returns its words to the line; quoted words never parse; pasted text from an email, message or the clipboard isn't parsed, and "Make a task" from a chat message offers its dates instead of applying them (47 a). *(#new-task, #new-polish)*
- **AC22** — With something open or selected, New offers "Link to: {it}" as one click; it links only when taken; "from this" actions link always. *(#new-task)*
- **AC23** — ↵ adds and closes with Open and Undo (a project made from a template offers Open only, call 48 a); ⌘↵ adds and keeps the bar with project, tags and assignee carried over; ⇧↵ adds a description line. *(#new-task)*
- **AC24** — Each type shows its own "what else you can add" buttons with their typing, and a button hides once its part is set. *(#new-task, #new-project, #new-note, #new-event, #new-booking, #new-email, #new-person, #new-company, #new-message, #new-channel)*
- **AC25** — On Home (and ⌘N ⌘1) New makes a task in your Inbox; words with a time and a person offer "Make it an event ⌘4", which only switches when taken. *(#new-inbox)*
- **AC26** — Note: ↵ opens the note in Notes' editor in the destination folder (blank, titled, or from a template); ⌘↵ saves it and keeps the bar. *(#new-note)*
- **AC27** — Event: the day strip shows the named day with your events and the new one placed, and says "Overlaps {event}" when it clashes. *(#new-event)*
- **AC28** — Booking link: a length choice (30 min selected), working hours and the link it makes. *(#new-booking)*
- **AC29** — Email: ↵ opens Mail's composer with @ recipients and the subject filled; with an empty line, templates are offered. *(#new-email)*
- **AC30** — Person and Company: matches you can see show under the line as you type; ↓ ↵ opens one, ↵ alone adds. *(#new-person, #new-company)*
- **AC31** — Message: the To list searches people and channels; picking one makes a To pill; ↵ then sends, with Undo in the toast for 5 seconds (call 45 a). Channel: a name and Private. *(#new-message, #new-channel)*
- **AC32** — Polish and English dates parse in one sentence per §4.4, 24-hour first. *(#new-polish)*
- **AC33** — A view-only module's type is greyed with the reason; offline, tasks and notes queue and other types say they need a connection. *(#new-viewonly, #new-offline)*
- **AC34** — ⌘N in every module opens the bar (no module opens its own form on ⌘N); ⌘⇧K and ⌘⇧N do nothing by default; "New in Inbox" is a command with no key that can be given one.

**Text, actions, keys**
- **AC35** — With words selected in Notes, Mail's composer or Chat's composer, ⌘K opens the editor's link field and a second ⌘K opens Search. *(#find-intext)*
- **AC36** — Every item kind's actions come from one list: the bar's actions, right-click menus and bottom-bar mode rows show the same name and key for the same action.
- **AC37** — Every key the app binds comes from one table; the ? sheet lists exactly the keys that work now (preset and changes, "yours" marked), grouped as Settings groups them, with "Change in Settings → Keyboard". *(#keys-sheet)*
- **AC38** — In Settings → Keyboard any rebindable command takes new keys; a clash is shown before it saves, with Replace; reserved keys are refused with the reason; Reset and Reset all work; changes sync to the person's other computers. *(#keys-settings)*
- **AC39** — Changing a module's Go to key changes its number inside the bar for both verbs.
- **AC40** — On the web build New is ⌥N and the bar's numbers are ⌥1–7, shown that way in tooltips, the hint line and the ? sheet; inside the bar's line, ⌥N types a letter when the layout makes one (ń). *(#keys-web)*
- **AC41** — In Settings → Preferences → Top bar, modules can be reordered (Home stays first); the top bar, ⌘ numbers and the bar's tabs follow the new order.

**Native (Mike)**
- **AC42** — Moduo Native reads the same table: the same command ids and default keys as the web app, checked by a test.
- **AC43** — Native's menus list New ▸ each type, Search and Go to with their keys from the table.
- **AC44** — Keys from any app are offered in Settings → Keyboard and Getting started, off until turned on, with a clash check (Mac only).
- **AC45** — Spotlight shows Moduo's New and Open actions and finds Moduo items.
- **AC46** — Native's capture parser reads every Polish and English case of AC32 the same way the web's does, from one shared list of cases.
- **AC47** — In Moduo Native, ⌘K and ⌘N open the same bar as the web (AC1–AC17 and AC20–AC25 for the modules native has); ⌘⇧K no longer opens a separate Inbox capture.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
|---|---|---|
| `lib/keymap/table.test.ts` · "every command id is unique and every key parses" | AC37, AC42 | The one table has no duplicate ids and no unreadable keys. |
| `lib/keymap/table.test.ts` · "registry checks run over the table" | AC37 | Today's duplicate, shadow and chord-prefix checks pass on the table for Mac and Windows. |
| `lib/keymap/effective.test.ts` · "defaults, then preset, then yours" | AC38, AC39 | A person's change beats the preset, which beats the default; untouched commands follow new defaults. |
| `lib/keymap/effective.test.ts` · "positional module keys follow the module order and survive hiding" | AC2, AC4, AC39, AC41 | ⌘3 is the third module in your order; hiding doesn't renumber; rebinding Go to Tasks changes the bar's key. |
| `lib/keymap/conflicts.test.ts` · "clash, reserved, replace" | AC38 | A taken key reports its owner; ⌘W is refused with its reason; Replace unbinds the other. |
| `components/app/keyboard-sheet.test.tsx` · "the sheet lists the effective keys" | AC37 | The ? sheet shows a changed key with "yours" and no key that doesn't work. |
| `features/settings/keyboard/keyboard-section.test.tsx` · "rebind, clash, reset, hints switch" | AC6, AC38 | Recording a key, seeing a clash, resetting, and turning hints off. |
| `components/app/bar/bar.test.tsx` · "verbs open, switch, close" | AC1, AC7 | ⌘K and ⌘N open the right verb and scope, the other verb keeps the text, Esc closes and returns focus. |
| `components/app/bar/bar.test.tsx` · "numbers pick modules, again picks the second type" | AC2 | ⌘3 then ⌘3 gives Project; ⌘1 gives everything or Inbox. |
| `components/app/bar/bar.test.tsx` · "hold shows numbers after 350 ms, name+Tab switches" | AC3 | The numbers appear only on a hold; "tasks" then Tab scopes to Tasks. |
| `components/app/bar/bar.test.tsx` · "keys typed before mount land in the line" | AC5 | Fast typing after ⌘K isn't lost. |
| `components/app/bar/find-view.test.ts` · "before typing: actions, linked, recent, places" | AC8 | The empty-query sections and their order, with a selection and without. |
| `components/app/bar/find-view.test.ts` · "scoped lens, everywhere groups, nothing here" | AC9, AC10 | Filter chips per module, tab-order groups with numbers, the empty fallback. |
| `components/app/bar/find-view.test.ts` · "places, @ and # filters, calendar date" | AC11 | Places rows, the filter line, and the go-to-day row. |
| `components/app/bar/find-view.test.ts` · "last row is New, ⇧↵ makes it" | AC12 | The New row is always last and ⇧↵ creates directly. |
| `components/app/bar/find-actions.test.tsx` · "Tab lists actions with keys, Esc returns" | AC13, AC36 | A result's actions come from the action list and show their keys. |
| `components/app/bar/find-view.test.ts` · "slash lists commands with keys and old names" | AC14 | `/arch` finds Done; a command without a key says so. |
| `components/app/bar/history.test.ts` · "↑ recalls earlier searches" | AC15 | Fresh open, ↑ fills the newest, again the next. |
| `supabase/tests/search_picks.test.sql` · "picks rank after exact titles, reset clears" | AC16 | The learned term lifts a picked row for its letters, never above an exact title, and reset removes it. |
| `components/app/bar/find-states.test.tsx` · "slow, error, offline lines; no reorder under the cursor" | AC17 | Busy line after 800 ms, error with Retry, offline note, highlighted row stays put. |
| `components/app/bar/scope.test.ts` · "here per module and scoped Home page" | AC18, AC20 | Search scope and New destination for each module, Home and a client page. |
| `components/app/bar/link-mode.test.tsx` · "link, link and stay, undo" | AC19 | Links write through `links_op_create`, ⌘↵ keeps the bar, Undo removes. |
| `features/tasks/parse/capture-parser.pl.test.ts` · "Polish and English together" | AC32 | Every phrase in §4.4 gives the right day, time or due date. |
| `features/tasks/parse/capture-tokens.test.ts` · "pill undo, quotes, pasted text" | AC21 | Undone pills stay text, quotes stay literal, pasted text isn't parsed. |
| `components/app/bar/new-top.test.tsx` · "link offer, keys, draft keeps destination" | AC22, AC23, AC7 | The offer links only when taken; ↵/⌘↵/⇧↵; Esc keeps the draft with its destination. |
| `components/app/bar/new-parts.test.tsx` · "each type's adds hide when set" | AC24 | The buttons per type, and one hides once its part is parsed. |
| `components/app/bar/new-parts.test.tsx` · "Inbox task offers Make it an event" | AC25 | The suggestion appears for a time plus a person and doesn't switch by itself. |
| `features/notes/bar-type.test.tsx` · "↵ opens the editor, ⌘↵ saves" | AC26 | A note opens in the destination folder or is saved quietly. |
| `features/calendar/bar-type.test.tsx` · "day strip places the event and flags a clash" | AC27, AC28 | The strip's day and overlap text; the booking length default. |
| `features/email/bar-type.test.tsx` · "opens the composer with recipients and subject" | AC29 | The composer receives what was typed. |
| `features/contacts/bar-type.test.tsx` · "duplicate guard for people and companies" | AC30 | Matches show, ↓↵ opens one, ↵ adds anyway. |
| `features/chat/bar-type.test.tsx` · "To picker, send with undo; channel name and private" | AC31 | Picking a recipient and sending; a channel with only a name. |
| `components/app/bar/new-states.test.tsx` · "view only and offline" | AC33 | Greyed type with the reason; queued task offline. |
| `components/app/bar/create-wiring.test.tsx` · "⌘N in every module opens the bar; old keys retired" | AC34 | No module's own ⌘N form opens; ⌘⇧K and ⌘⇧N are unbound; New in Inbox runs from `/`. |
| `features/notes/editor/link-key.test.tsx` · "first ⌘K links, second opens Search" | AC35 | The editor keeps ⌘K for a selection once. |
| `lib/actions/item-actions.test.ts` · "one name and key per action per kind" | AC36 | The action list has no duplicate keys within a kind and Snooze is H. |
| `components/app/bar/web-keys.test.tsx` · "⌥N and ⌥1–7 outside Tauri" | AC40 | The web build binds and shows ⌥ keys. |
| `features/settings/sections/top-bar-group.test.tsx` · "reorder modules, Home first" | AC41 | Reordering changes tab order and numbers; Home can't move. |
| `e2e/search/bar.spec.ts` · "find, act, make, link" | AC1, AC12, AC13, AC19, AC23 | One pass through the real app: search, Tab actions, ⇧↵, Link mode, ⌘↵ in New. |
| `apps/native/crates/app/tests/keymap_table.rs` · "native table matches the shared table" | AC42 | Native's ids and default keys equal the JSON's (Mike). |
| `apps/native/crates/tasks-core/tests/it/capture_parser.rs` · "Polish and English cases from the shared list" | AC46 | Native reads the same JSON cases the web's `capture-parser.pl.test.ts` reads, with the same results. |
| `apps/native/crates/app/tests/it/bar.rs` · "verbs, numbers, Search and New on Rune" | AC47 | The bar's keys and states, run in `rune::Runtime` the way `tests/it/hotkeys.rs` runs today. |
| Manual (Mike): menus, keys from any app, Spotlight | AC43–AC45 | Checked on a Mac build. |

## Assumptions & technical decisions

1. **The table lives at `apps/app/src/lib/keymap/commands.json`** (A). One entry per command: `id`, `label`, `group`, `scope`, `defaultKeys` (`KeySpec[]`: a keystroke string, `{ key, only: "mac" | "other" }`, a chord pair, or `{ positional: "Mod+{n}" }`), `rebindable`, `inInputs?`, `overrides?`, `params?`, `inBar?` (`keywords`, `icon`), `appliesTo?`, `web?` (the web build's keys). TypeScript reads it through a generated `commands.gen.ts` (ids as a union, so a typo fails to compile); `registry.ts`'s `HOTKEYS` becomes a view of it, so `useAppHotkeys`, scopes and the three registry checks keep working unchanged. Moduo Native reads the same file with `include_str!` (Mike, SN-N1). Rejected: a Supabase table (keys must work before sign-in and offline), two hand-kept tables (they drift: native's Rune `hotkeys.rs` and `tasks-ui/src/keys.rs` copy the web's ids and keys by hand today), a new workspace package (one file doesn't earn one).
2. **Keys are stored in the synced Preferences domain** (`user_preferences.preferences.keymap`, beside the built `keyPreset`), shape `{ version: 1, bindings: Record<CommandId, KeySpec[]> }`, only what the person changed (`[]` = unbound), mirrored to localStorage by the existing store (A). No migration: `prefs_op_set` already accepts the `preferences` domain. Rejected: a new `keymap` column (REPLAN §4's first idea; it needs the op's whitelist and eight touchpoints changed for no gain), storing the whole keymap (freezes old defaults), per-workspace keys (keys belong to hands).
3. **Layers:** defaults → the preset (MV4-12b's `presets.ts`, unchanged) → the person's bindings. `effectiveKeymap`, `conflictsFor`, `reservedKeys(platform)`, `setBinding`, `resetBinding(id | "all")` live in `lib/keymap/` and replace `preset.ts`'s `KeyMap` store (the preset map becomes one layer). The preset layer stops depending on the Mail v4 flag once SN-2 ships (A).
4. **Positional module keys:** `{ positional: "Mod+{n}" }` resolves against the person's module order (`preferences.moduleOrder`, SN-13) over the modules they may use, hidden ones included (AO-9). The bar's numbers read the same resolution, so rebinding "Go to Tasks" moves the bar's key too (16 a). Rejected: a function default (can't cross into Rust).
5. **"Show keyboard hints"** is `preferences.keyHints` (synced, default true). Mail's device-only `MailBehavior.shortcutHints` reads it and its Settings → Mail row goes (A, MV4-12's "Shortcut hints → Settings → Keyboard").
6. **The bar is one component with two bodies**: `components/app/bar/` holds the shell (line, token, destination, tabs row, pills row, hint line), `find/` (today's `global-search-palette.tsx` view and `palette-search.ts` model moved in, chips replaced by the tabs row, groups reordered to tab order, Tab freed for actions) and `new/` (the capture registry's types as bodies). It stays on cmdk with `shouldFilter: false` (as today) inside the app's `CommandDialog` wrapper; it is mounted once in `app-chrome.tsx` where the palette and `CaptureShell` are today and toggled by visibility (A). Rejected: rewriting search or capture logic; two dialogs.
7. **A `bar` hotkey scope** replaces capture's `modal` claim while the bar is open; it owns ⌘1–7 (as `capture.type` does today, with `overrides`), the verbs and Tab (A). Holding ⌘ is detected from `keydown`/`keyup` of Meta/Control with a 350 ms timer, never on a chord.
8. **Digits by physical key** (`event.code` Digit1–7) (A).
9. **"Here"** is one function, `barHere(route, selection)`, returning `{ findScope, newType, destination, source }` per module; it reuses `captureHere` (Tasks), `capture-source.ts` (what's open), and adds Notes' open folder, Calendar's grid cursor day and the Home page's scope when H6 b ships (until then Home is unscoped). The Notes ⌘N bug (always Inbox root) is fixed by passing the folder (A).
10. **Search data stays federated** (`search_all` and module functions, GS-2…GS-8). Places and commands are client-side rows (from the key table, the module registry's views, Home pages and Settings sections), merged in the view model; Mail on the desktop keeps `usePaletteEngineMail`; Chat's typed filters keep `chat_search` (CF-9).
11. **Learning (36):** a new table `search_picks(user_id, workspace_id, query_key text, entity_type, entity_id, picks int, last_at)` keyed by the query's first three letters folded (diacritics off, lower case), written only through `search_op_record_pick` (SECURITY DEFINER, refuses API keys, caps 500 per person per workspace), read by a `search__picked` term cut into `search_all` after the exact-title tier the way GS-8 cut `search__frecency` (`pg_temp.recut`), and cleared by `search_op_clear_picks`. Tier 2 migration; Mike reviews. Rejected: localStorage learning (doesn't follow you), reusing frecency (it counts opens, not what a query led to).
12. **↑ history** is per person on this computer in localStorage (20 entries), like Mail v4's `recent-searches.ts`, which it replaces (A). Rejected: syncing it (search text is private and cheap to lose).
13. **The one action list** is `lib/actions/item-actions.ts`: per item kind, `{ id, label, icon, commandId, run }`, where `commandId` points into the key table for the key. The bar, context menus and bottom-bar mode rows read it; Mail's hard-coded hint ("h") reads the table. Moving each module's menus onto it is SN-11 (A).
14. **Polish parsing** extends the task parser with chrono-node custom parsers (chrono has no Polish locale): a Polish casual parser for day words and their cases, "o 15", "za N dni/tygodni", "do"/"w" prefixes, and dotted dates "25.12."; English stays chrono's. 24-hour reading is first for bare numbers ("o 3" is 15:00 only after "pm"; "1530" is 15:30). Calendar's composer (`calendar/composer/parse.ts`) calls the same date reader so the Event type and the Calendar grid agree (A). Rejected: a translation pass to English (breaks undo, which needs the original words), app-language switching (37 b).
15. **Event, Note, Contact and Message become full bar types** replacing the provisional `lineCaptureType` ones (SH-1): Event uses Calendar's composer model (`calendar/composer/*`), Note opens `openDraft(folder)`, Person/Company use `probeDuplicate` (extended to companies by name and domain), Message uses Chat's `chat.openDm` / `chat.send`. Email is a new type that calls Mail v4's `openCompose` with a prefill (desktop; greyed on the web, Mail 59 b).
16. **The flag `search-and-new`** (SF-7 flags) gates the whole bar; off, today's palette, capture and ⌘N handlers run unchanged. SN-14 turns it on, removes the old surfaces (`global-command-palette.tsx`'s container, `capture-shell.tsx`, `lib/shortcuts.ts`'s hand list, each module's `onCreateNew` form path, the Home widget's own field) and updates the welcome copy reader (onboarding's Getting started reads New's key from the table).
17. **The draft keeps its destination** (fixing today's gap: `DraftFields` has no project), per type, per person and workspace, on this computer.
18. **Performance contract:** the bar opens in under 50 ms with Recent from this computer's cache; server rows replace them in place; the busy line only after 800 ms; rows select on pointer move, not pointer enter (A).
19. **Accessibility:** combobox + listbox; result count announced after 500 ms of quiet; `aria-keyshortcuts` on rows; the tabs row is a radiogroup; focus returns via the dialog's `onCloseAutoFocus` to the element that had it (today the palette loses focus to `<body>`) (A).
20. **Notes N11's "⌘N opens the editor with no window"** is overruled by call 6 a (14 Dec, later): ⌘N is the bar, ↵ opens the editor. Calendar C10's capture pills (When, Guests, Repeat, More) are the Event type's "what else you can add".

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
|---|---|---|---|---|
| SN-1 | **One key table** | `commands.json` + generated types; `HOTKEYS` as a view; `SHORTCUTS` gone; the ? sheet generated; positional module keys | AC37 | — |
| SN-2 | **Your own keys** | Keymap layers, conflicts, reserved keys; Settings → Keyboard rows with record, clash, Reset, Reset all, Find; "Show keyboard hints"; the preset layer off the Mail flag | AC6, AC38, AC39, AC40 | SN-1 |
| SN-3 | **The bar and Search** | The bar shell (flagged), both verbs, tabs row and numbers on hold, scope "here", Search ported from the palette (tab-order groups, scoped lens, nothing-here fallback, see all), hint line, Esc and focus, ↑ history, states, web ⌥ keys | AC1, AC3, AC4, AC5, AC7, AC9, AC10, AC15, AC17, AC18, AC40 | SN-1 |
| SN-4 | **Search before and beyond typing** | Before typing (selection's actions, linked, Recent, places), places and filters as results, calendar date, `/` commands, the New row and ⇧↵ | AC8, AC11, AC12, AC14 | SN-3, SN-5 |
| SN-5 | **One action list and Tab** | `item-actions.ts` for every kind; Tab actions on a result; ⌘↵ right panel | AC13, AC36 (bar side) | SN-3 |
| SN-6 | **Link mode** | Link mode with all its entry points; L opens Link mode (44 a) | AC19 | SN-5 |
| SN-7 | **Dates in Polish and English** | chrono custom Polish parsers, 24-hour first, quotes, pasted text not parsed, pill undo; Calendar's composer uses the same reader | AC21, AC32 | — |
| SN-8 | **New: the shared top and Tasks** | New verb on the bar: token, line, destination, tabs row with second types, pills, link offer, ↵/⌘↵/⇧↵, draft with destination; Task, Project and the Inbox task with "Make it an event" | AC2, AC20, AC22, AC23, AC24 (task, project), AC25 | SN-3, SN-7 |
| SN-9 | **New: Notes and Calendar** | Note (↵ editor, ⌘↵ save, templates), Event (day strip, adds), Booking link | AC24, AC26, AC27, AC28, AC33 | SN-8 |
| SN-10 | **New: Mail, Contacts and Chat** | Email (composer prefill, templates), Person and Company (duplicate guard), Message (To picker, ↵ sends with Undo, 45 a), Channel | AC24, AC29, AC30, AC31 | SN-8 |
| SN-11 | **Menus read the action list** | Context menus and bottom-bar mode rows in Tasks, Notes, Calendar, Mail, Contacts and Chat read `item-actions.ts` names and keys | AC36 | SN-5, SN-2 |
| SN-12 | **Search learns** | `search_picks` migration and ops, `search__picked` cut into `search_all`, the pick recorded on open from the bar, Reset in Settings → Keyboard | AC16 | SN-3 |
| SN-13 | **Module order** | Reorder in Settings → Preferences → Top bar (Home first); top bar, ⌘ numbers and the bar follow | AC41, AC2 | SN-1 |
| SN-14 | **Switch on, remove the old** | Flag on; ⌘N everywhere opens the bar; ⌘⇧K and ⌘⇧N retired; "New in Inbox" command; Home widget opens the bar; ⌘K in text (42); old palette container, capture shell, module ⌘N forms and `shortcuts.ts` deleted; onboarding reads New's key | AC34, AC35 | SN-4, SN-6, SN-9, SN-10 |
| SN-15 | **Module filters on the server** | Notes (Folder, Tags, Edited), Calendar (Date) and Contacts (Company, Tag, Status) filter chips in scoped Search, backed by filter parameters on their search functions | AC9 (the rest) | SN-3 |
| SN-N1 | **Native reads the table** (Mike) | `include_str!` of `commands.json`; the shell's and Tasks' Rune bindings, display and positional module keys from it; the person's keymap | AC42 | SN-1, SN-2 |
| SN-N2 | **Native dates in Polish and English** (Mike) | Native's capture parser reads SN-7's rules; both suites read one list of cases | AC46 | SN-7 |
| SN-N3 | **The bar on Rune** (Mike) | ⌘K and ⌘N open the bar in Moduo Native: Search (Tasks, everywhere), New (task, project, Inbox), Link mode; ⌘⇧K retired | AC47 | SN-N1, SN-N2, SN-3, SN-8 |
| SN-N4 | **Native menus** (Mike) | File › New ▸ types, Edit › Search, Go › modules, module menus from the action list | AC43 | SN-N1, SN-N3, SN-5 |
| SN-N5 | **Keys from any app** (Mike) | Offered ⌃⌥N, ⌃⌥S, ⌃⌥M with a clash check, off until on; Getting started offer | AC44 | SN-N3 |
| SN-N6 | **Spotlight** (Mike) | App Intents for New and Open; item index | AC45 | SN-N3 |

## Block briefs

### SN-1 · One key table

- **Goal:** every key the app binds comes from `apps/app/src/lib/keymap/commands.json`; the registry, the ? sheet, tooltips and display strings read it. No behaviour changes.
- **Acceptance criteria:** **AC37** — Every key the app binds comes from one table; the ? sheet lists exactly the keys that work now (preset and changes, "yours" marked), grouped as Settings groups them, with "Change in Settings → Keyboard". (The "yours" marks appear once SN-2 lands; this block lists preset keys.)
- **Tests:** `lib/keymap/table.test.ts` · "every command id is unique and every key parses", "registry checks run over the table"; `components/app/keyboard-sheet.test.tsx` · "the sheet lists the effective keys".
- **Start here:** `lib/hotkeys/registry.ts:62-70` (`HotkeyDef`), `:74-340` (145 entries to move), `:347-354` (`keysFor`), checks `:375-455`; `lib/shortcuts.ts:35-170` (`SHORTCUTS`, `formatShortcut`, `moduo:shortcut:<id>` events, `chatKeyRows`); `components/app/global-shortcuts-dialog.tsx:36-156` (hand-written rows); `features/calendar/keys-sheet.ts`, `features/email/v4/keys-sheet.tsx` (already registry-read); `lib/hotkeys/live-def.ts:8-11`; `lib/hotkeys/presets.ts:77-101`.
- **Design:** frame `#keys-sheet`. Table entry shape and `KeySpec` in the spec's Assumption 1; positional module keys `{ positional: "Mod+{n}" }` resolved over the modules you may use (order support arrives in SN-13). Generate `commands.gen.ts` with a `bun` script wired into `verify`. Keep `useAppHotkeys`, scopes and the `moduo:shortcut:<id>` events working (callers don't change in this block). Add `group` for Settings' headings: General, Search and New, Go to, then each module.
- **Decisions that apply:** 2025-10-20 TS-6 "Shortcuts are one typed registry" (`docs/decisions/toolchain.md:32`); 2026-12-08 zoom rows in the sheet, outside `SHORTCUTS` (`docs/decisions/design-system.md:33-39`); CV22-7 the sheet lists bound keys only (`docs/decisions/chat.md:226`).
- **Traps:** `.claude/rules/ui-radix.md:37-38` (narrowest scope fires; `?` arrives as `shift+/`); Lexical and element-local keys stay outside the table (`registry.ts:7-10`); zoom keys only when `isZoomSupported()`.
- **Not in this block:** rebinding (SN-2), module order (SN-13), native (SN-N1).

### SN-2 · Your own keys

- **Goal:** anyone can change any rebindable key in Settings → Keyboard, see clashes before saving, reset, and hide keyboard hints; changes sync per person.
- **Acceptance criteria:** **AC6** — The hint line is shown by default and "Show keyboard hints" hides it (and keys in menus and tooltips) on every computer of that person. **AC38** — Any rebindable command takes new keys; a clash is shown before it saves, with Replace; reserved keys are refused with the reason; Reset and Reset all work; changes sync. **AC39** — Changing a module's Go to key changes its number inside the bar for both verbs. **AC40** — On the web build New is ⌥N and the bar's numbers are ⌥1–7, shown that way in tooltips, the hint line and the ? sheet (display half here; binding in SN-3).
- **Tests:** `lib/keymap/effective.test.ts` (both rows), `lib/keymap/conflicts.test.ts`, `features/settings/keyboard/keyboard-section.test.tsx`, `components/app/bar/web-keys.test.tsx` (display half).
- **Start here:** `features/settings/keyboard/keyboard-section.tsx:19-44` (preset control, "Changing single keys comes later"); `features/settings/settings-modal.tsx:80-81,106,164-165` (section hidden without Mail v4: unhide); `lib/hotkeys/preset.ts:11-38`, `presets.ts:15-72`; `lib/preferences.ts:320,347,565` (`keyPreset` in the `preferences` domain), `:848-886` (store API); `features/email/engine/behavior.ts:52-53,77,110` (Mail's device-only `shortcutHints`), `features/settings/mail/behavior-group.tsx:49`; `lib/hotkeys/use-app-hotkeys.ts:60-65` (platform), `lib/shortcuts.ts:129-141` (web display).
- **Design:** frame `#keys-settings`. Store `preferences.keymap = { version: 1, bindings }` and `preferences.keyHints` (Assumptions 2, 3, 5). Reserved keys: ⌘Q ⌘W ⌘H ⌘M ⌘, ⌘+ ⌘− ⌘0, Esc, ↵, editor formatting; web adds the browser's ⌘T ⌘W ⌘N. "Keys from any app" row is drawn but only shows in Moduo Native (SN-N3).
- **Decisions that apply:** MV4-12b presets (`specs/mail-v4.md:336`); Mail 21 a.
- **Traps:** a preset may never take the first key of a `g` chord (`presets.test.tsx`); unknown ids in stored bindings are kept and ignored.
- **Not in this block:** module order (SN-13), the bar's hint line itself (SN-3 reads `keyHints`).

### SN-3 · The bar and Search

- **Goal:** behind the `search-and-new` flag, ⌘K and ⌘N open one bar at the top centre; Search works there as the palette does today, reorganised by the grammar; New opens an empty Task body placeholder until SN-8.
- **Acceptance criteria:** **AC1** (verbs open, switch keeping text, same verb closes), **AC3** (tabs row always visible, numbers after a 350 ms ⌘ hold, name + Tab), **AC4** (hidden tab keeps its number, dimmed; unusable modules absent), **AC5** (top centre 640, fixed top edge, no animation, early keys kept), **AC7** (Esc rules, focus returns), **AC9** (scoped Search shows that module's filter chips; Email and Chat end with "See all in Email / Chat", opening their search page on the same query), **AC10** (everywhere: Top result, tab-order groups with numbers and Show all; nothing-here fallback), **AC15** (↑ history), **AC17** (slow, error, offline; no reorder under the cursor), **AC18** (Home page scope when H6 b exists), **AC40** (web: ⌥N and ⌥1–7 bound and shown; inside the line ⌥N types ń where the layout makes it).
- **Tests:** `components/app/bar/bar.test.tsx` (four rows), `find-view.test.ts` ("scoped lens…"), `history.test.ts`, `find-states.test.tsx`, `scope.test.ts`, `web-keys.test.tsx`; move today's `global-command-palette*.test.tsx` cases onto the bar.
- **Start here:** `components/app/global-command-palette.tsx:90-157` (state, opening, reset), `:384` (`openRow`); `global-search-palette.tsx:292-516` (chips, view, keyboard; Tab stepping at `:426-430` goes); `lib/palette-search.ts:28-64,158-203`; `components/app/app-chrome.tsx:666-667` (mounts), `:338-376` (module keys); `components/app/top-bar-right.tsx:26-52`; `components/app/search-events.ts:13-48` (module claims: the bar's Search no longer defers to modules; `/` in Mail, Chat, Notes opens the bar scoped); `features/email/v4/recent-searches.ts:8-25`.
- **Design:** frames `#find-here`, `#find-hold`, `#find-results`, `#find-everywhere`, `#find-nothing`, `#find-mail`, `#find-history`, `#find-loading`, `#find-error`, `#find-offline`, `#keys-web`. Assumptions 6–8, 18, 19.
- **Decisions that apply:** GS-8 recents (`docs/decisions/spine.md:5`); CV19-5 module claims (`docs/decisions/chat.md:372-376`, replaced here by C37 and call 10 a); MR-13 Mail search parse (`docs/decisions/email.md:29`).
- **Traps:** the palette never passed `onCloseAutoFocus` (focus fell to body); `announceOverlayOpen` keeps it from stacking with other overlays; Chat's typed filters must keep routing to `chat_search`.
- **Not in this block:** before-typing actions, places, `/`, the New row (SN-4), Tab actions (SN-5), New's bodies (SN-8+).

### SN-4 · Search before and beyond typing

- **Goal:** Search is useful before you type and finds places, filters, commands and the way into New.
- **Acceptance criteria:** **AC8** — Before typing, with an item selected: its actions with keys, then linked items, then Recent, then Places; with nothing selected: Recent then Places; never blank. **AC11** — Views, Home pages and Settings sections are Places; `@name` and `#tag` filter and read as a line; a date in Calendar's Search offers going to that day. **AC12** — The last row is always "New {type} “…”"; ↵ or ⌘N moves the words into New; ⇧↵ makes it at once with a toast. **AC14** — A leading `/` lists only commands with keys or "No key yet", found by old names.
- **Tests:** `components/app/bar/find-view.test.ts` · "before typing…", "places, @ and # filters, calendar date", "last row is New, ⇧↵ makes it", "slash lists commands…".
- **Start here:** `global-command-palette.tsx:448-582` (today's action groups and Mail group); `lib/module-registry.ts` (module views); `features/tasks/parse/capture-parser.ts` (date reading for the Calendar place); `features/chat/composer/grammar.ts:33,44` (prior art for "Create, linked"); `lib/keymap/commands.json` `inBar` entries.
- **Design:** frames `#find-here`, `#find-commands`, `#find-filter`, `#find-date`, `#new-from-search`. ⇧↵ creates through the same create path New uses (SN-8 adds the full body; until then ⇧↵ makes a plain task here).
- **Decisions that apply:** call 26 a amends search Q10 (places now results); call 9 a amends Q2/Q14.
- **Traps:** one-character queries search places and commands only.
- **Also in this block (from SN-3, 14 Dec):** Recent must open from this computer's cache and refresh in place (Assumption 18; SN-3 fetches it from the server on every open); the bar's search history (`moduo:bar:searches`) and Mail v4's recent searches are cleared on sign-out and account deletion; the palette's navigation and Settings actions, missing with the flag on, come back as Places and commands.
- **Not in this block:** learning (SN-12).

### SN-5 · One action list and Tab

- **Goal:** each item kind's actions are defined once with one name and key; Tab on a result shows them; ⌘↵ opens in the right panel.
- **Acceptance criteria:** **AC13** — ↵ opens a result, ⌘↵ opens it in the right panel, Tab lists its actions with keys; Esc returns. **AC36** (bar side) — The bar's actions show the same name and key as the action list.
- **Tests:** `components/app/bar/find-actions.test.tsx`; `lib/actions/item-actions.test.ts`.
- **Start here:** `features/tasks/ui/task-context-menu.tsx`, `row-facts.ts:191-207`; `features/email/keys.ts:110-127,284` (`mailPaletteActions`, unused today); `features/email/v4/selection.tsx:41-60` (hard-coded hints); `features/calendar/ui/event-menu.tsx`; `features/chat/stream/rows.tsx`; `features/notes/shell/sidebar-tree.tsx`; `components/app/bottom-bar-mode.ts:10-41`; `lib/entity-open.ts:22` (open, and the right-panel target).
- **Design:** frame `#find-actions`. Assumption 13. Snooze is H for every kind that snoozes.
- **Traps:** an action's `run` must check permission the way its module's menu does today.
- **Not in this block:** moving module menus onto the list (SN-11), Link mode (SN-6).

### SN-6 · Link mode

- **Goal:** Link to… from anywhere opens the bar in Link mode; the existing ways of linking stay.
- **Acceptance criteria:** **AC19** — Link to… opens Link mode; ↵ links and closes with Undo; ⌘↵ links and stays with a check; the right panel's + Link, drag and drop and `[[` still link as today.
- **Tests:** `components/app/bar/link-mode.test.tsx`.
- **Start here:** `lib/runtime.web.spine.ts:163-194` (`createLink`, `links_op_create`); `features/spine/ui/drop-link-toast.tsx:135` (`createLinkWithToast`); `features/spine/ui/mention-picker.tsx`, `features/contacts/ui/entity-link-picker.tsx:28`; Mail `L` `mail-page.tsx:489,772-790`; Calendar `L` `calendar/ui/event-view-rows.tsx:485-539`; Tasks `task-detail-collections.tsx:545-581`.
- **Design:** frame `#link`. **Call 44 a (Maciej, 14 Dec):** L opens Link mode in Mail, Calendar and (new) Tasks and Notes; the + Link pickers stay as clicks and gain a "Search everything…" row that opens Link mode. Today\'s per-module L pickers (Mail, Calendar) are replaced by Link mode; their + Link clicks stay.
- **Traps:** linking an item you can only view is refused server-side; grey those rows.
- **Not in this block:** —

### SN-7 · Dates in Polish and English

- **Goal:** the capture parser reads Polish and English in one sentence, 24-hour first, with pills that undo, quotes that stay literal and pasted text left alone.
- **Acceptance criteria:** **AC21** — Dates, times, @people and #tags become pills; clicking a pill or ⌫ right after it returns its words; quoted words never parse; pasted text from an email, message or the clipboard isn't parsed. **AC32** — Polish and English dates parse in one sentence: jutro/tomorrow, dziś, pojutrze, pon…ndz and full day names in their cases (piątek, piątku, w piątek, do piątku), "o 15", 15:30, 1530, 25.12. (next occurrence), "za 3 dni"/"in 3 days"; "do"/"by" + a day sets Due; a bare time is its next occurrence; after midnight "tomorrow" is the coming day.
- **Tests:** `features/tasks/parse/capture-parser.pl.test.ts`, reading its cases from `features/tasks/parse/fixtures/dates-pl-en.json` (input, reference time, expected date/time/due) so Moduo Native's parser tests read the same file (SN-N2); `features/tasks/parse/capture-tokens.test.ts` (new).
- **Start here:** `features/tasks/parse/capture-parser.ts:14,332,452` (chrono, `parseCapture`); `capture-tokens.ts:25-40,133,224,269` (kinds, `resolveTitle`, `captureDates`, `keepOnClear`); `capture/token-node.tsx:157`; `features/tasks/capture/task-capture.tsx:1465-1489` (Esc undo order); `features/calendar/composer/parse.ts:77,90,359` (English-only reader to switch over).
- **Design:** frame `#new-polish`. Assumption 14 (chrono custom parsers; no translation pass).
- **Decisions that apply:** Tasks 92 "what leaves the title" (`docs/decisions/tasks.md:3334`).
- **Traps:** "pt" and "sob" are also English fragments; match only as whole words; "o" alone is a Polish preposition, never a time without a number.
- **Not in this block:** UI beyond the parser and pill undo.

### SN-8 · New: the shared top and Tasks

- **Goal:** the New verb works on the bar for Task, Project and the Inbox task, with the shared top every later type reuses.
- **Acceptance criteria:** **AC2** (numbers pick types; same number again = second type), **AC20** (shared top: token, line, destination, tabs row, pills), **AC22** (link offer, one click; "from this" always links), **AC23** (↵ adds and closes with Open/Undo; ⌘↵ adds and keeps with project, tags and assignee carried; ⇧↵ description), **AC24** for Task and Project (adds that hide once set), **AC25** (Inbox task offers "Make it an event ⌘4", never switching by itself).
- **Tests:** `components/app/bar/new-top.test.tsx`, `new-parts.test.tsx` (task, project, inbox rows), `scope.test.ts` (destinations); keep `features/tasks/capture/task-capture.test.tsx` green.
- **Start here:** `components/app/capture-shell.tsx:113-260` (type switching, chip menu, Esc); `lib/capture-registry.ts:33-182` (types, request, digit mapping); `features/tasks/capture-type.tsx:44-52`; `features/tasks/capture/task-capture.tsx` (title editor `:1621`, pills `capture-pills.tsx:132`, `resetForMore` `:1092-1108`, destination `:1543-1580`, submit `capture-create.ts:241-302`); `capture-draft.ts:26-43` (add the destination); `source-chip.tsx:24-84` (make `offer` the default everywhere, call 33 b); `use-plan-actions.tsx:200-258` (`captureHere`).
- **Design:** frames `#new-task`, `#new-inbox`, `#new-project`. Assumptions 9, 15, 17. Project's "Start from" lists Tasks' templates.
- **Decisions that apply:** Tasks 90–94 (`docs/decisions/tasks.md:3319-3344`), with 93 changed to an offer (33 b); TV-U14 capture v3 (`:2178-2236`).
- **Traps:** a team task with no project waits for one (`task-capture.tsx:563`); `resetForMore` doesn't keep due dates.
- **Also in this block (from SN-7, 14 Dec):** clicking a pill undoes it through SN-7's `undoWords` / `undoToken`; Chat's "Make a task" seeds its text as plain words with the dates offered as a suggestion (47 a, `features/chat/capture-type.tsx`); fix three parser misreads, each with a failing case added to `fixtures/dates-pl-en.json` first: lowercase "pt", "sob", "sr" in English titles read as days, "jutro 2025" read as 20:25, and Calendar's composer keeping today for a weekday whose time has passed.
- **Not in this block:** other modules' types (SN-9, SN-10), retiring ⌘⇧K (SN-14).

### SN-9 · New: Notes and Calendar

- **Goal:** Note, Event and Booking link are full bar types.
- **Acceptance criteria:** **AC24** for Note, Event, Booking link; **AC26** (↵ opens the note in the editor in the destination folder; ⌘↵ saves and keeps the bar); **AC27** (day strip with your events, the new one placed, "Overlaps {event}"); **AC28** (booking length, 30 min default, hours, link); **AC33** (view-only greyed with reason; offline note queues, event says it needs a connection).
- **Tests:** `features/notes/bar-type.test.tsx`, `features/calendar/bar-type.test.tsx`, `components/app/bar/new-states.test.tsx`.
- **Start here:** `features/notes/capture-type.tsx`, `features/notes/shell/use-notes-shell.ts:82-138` (`openDraft` always Inbox root: pass the folder); `features/calendar/capture-type.tsx`, `features/calendar/composer/*`, `calendar-composer.tsx:62-68,211`; `features/spine/capture-command.ts:89-167` (today's provisional creates); booking links' create op in Calendar's runtime.
- **Design:** frames `#new-note`, `#new-event`, `#new-booking`, `#new-viewonly`, `#new-offline`. Calendar C10's pills are the Event's adds.
- **Decisions that apply:** NR-2 a new note is a device draft (`docs/decisions/notes.md:153`); CALR-9 composer (`docs/decisions/calendar.md:53`).
- **Traps:** a note's ⌘↵ quick save must still go through the device-draft path, then sync.
- **Not in this block:** Mail, Contacts, Chat (SN-10).

### SN-10 · New: Mail, Contacts and Chat

- **Goal:** Email, Person, Company, Message and Channel are full bar types.
- **Acceptance criteria:** **AC24** for these types; **AC29** (Email: ↵ opens Mail's composer with @ recipients and the subject; templates on an empty line); **AC30** (duplicate guard for people and companies you can see); **AC31** (Message: To picker of people and channels; ↵ sends with Undo per call 45; Channel: name and Private).
- **Tests:** `features/email/bar-type.test.tsx`, `features/contacts/bar-type.test.tsx`, `features/chat/bar-type.test.tsx`.
- **Start here:** `features/email/ui/mail-page.tsx:378` (`openCompose("new")`, add a prefill); Mail templates (`specs/mail-v4.md` MV4-4, settings kind `template`); `features/contacts/dedupe.ts:153` (`probeDuplicate`; add companies), `contact-form-dialog.tsx:135-139,267-277`; `features/chat/capture-type.tsx:146-169,369-378` (`openDm`, `send`); Chat call 11 (`.design/chat-final/SPEC.md:371-373`).
- **Design:** frames `#new-email`, `#new-person`, `#new-company`, `#new-message`, `#new-channel`. **Call 45 a (Maciej, 14 Dec):** ↵ sends; the toast's Undo deletes the message within 5 s.
- **Traps:** Email needs Mail on this computer: greyed on the web (Mail 59 b); no `#` before channel names (Chat call 33).
- **Not in this block:** —

### SN-11 · Menus read the action list

- **Goal:** right-click menus and bottom-bar mode rows in every module show the action list's names and keys.
- **Acceptance criteria:** **AC36** — Every item kind's actions come from one list: the bar's actions, right-click menus and bottom-bar mode rows show the same name and key for the same action.
- **Tests:** `lib/actions/item-actions.test.ts` (extended: each module's menu ids exist in the list).
- **Start here:** `lib/actions/item-actions.ts` (from SN-5); Tasks `features/tasks/ui/task-context-menu.tsx`, `row-facts.ts:191-207`; Mail `features/email/keys.ts:110-127`, `features/email/v4/selection.tsx:41-60`; Calendar `features/calendar/ui/event-menu.tsx`; Chat `features/chat/stream/rows.tsx`; Notes `features/notes/shell/sidebar-tree.tsx`; Contacts' row menu; `components/app/bottom-bar-mode.ts:10-41`.
- **Design:** names and order stay as each module drew them; only the source of name and key changes.
- **Traps:** don't change a menu's order or grouping without a frame.
- **Not in this block:** native menus (SN-N2).

### SN-12 · Search learns

- **Goal:** what you open after typing ranks higher for the same letters next time, after exact titles, and can be reset.
- **Acceptance criteria:** **AC16** — After you open a result for a query, the same letters rank it right after exact titles next time; "Reset what Search learned" clears it.
- **Tests:** `supabase/tests/search_picks.test.sql`.
- **Start here:** `supabase/migrations/20261029150000_search_recents.sql` (pattern: ops, cap, `search__frecency` at `:250`); `20261029090000_search_all.sql:492-514` (rank tiers); GS-8's `pg_temp.recut`.
- **Design:** Assumption 11. Tier 2 migration (Mike reviews); Supabase writes ask first (AGENTS.md 11).
- **Decisions that apply:** GS-8 (`docs/decisions/spine.md:5`), GS-3 invoker `search_all` (`:28`).
- **Traps:** every later full rewrite of `search_all` must keep both personal terms; agents (API keys) never record picks.
- **Not in this block:** —

### SN-13 · Module order

- **Goal:** people reorder modules in Settings → Preferences → Top bar; numbers follow everywhere.
- **Acceptance criteria:** **AC41** — Modules can be reordered (Home stays first); the top bar, ⌘ numbers and the bar's tabs follow. **AC2** (numbers by your order).
- **Tests:** `features/settings/sections/top-bar-group.test.tsx`; `lib/keymap/effective.test.ts` (positional row).
- **Start here:** `features/settings/sections/top-bar-group.tsx:16-40` (hide switches); `lib/preferences.ts:194-202,310` (`hiddenModules`); `components/app/app-chrome-constants.ts:14-49`; `components/app/module-tabs.tsx:5-7,92-95,186-188`; `app-chrome.tsx:338-376`.
- **Design:** `preferences.moduleOrder: ModuleId[]` (synced); unknown or missing modules append in the default order.
- **Traps:** a hidden tab keeps its place in the order (AO-9).
- **Not in this block:** native's order (SN-N1 reads it later).

### SN-14 · Switch on, remove the old

- **Goal:** the bar is the only way to search and make things; the old surfaces are gone.
- **Acceptance criteria:** **AC34** — ⌘N in every module opens the bar; ⌘⇧K and ⌘⇧N do nothing by default; "New in Inbox" is a command with no key that can be given one. **AC35** — With words selected in Notes, Mail's composer or Chat's composer, ⌘K opens the editor's link field and a second ⌘K opens Search.
- **Tests:** `components/app/bar/create-wiring.test.tsx`, `features/notes/editor/link-key.test.tsx`, `e2e/search/bar.spec.ts`.
- **Start here:** `components/app/create-events.ts:11-22` and each listener (Tasks `use-plan-actions.tsx:261`, Notes `use-notes-shell.ts:138`, Calendar `calendar-composer.tsx:211`, Chat `chat-screen.tsx:522`, Contacts `contacts-page.tsx:221`, Mail `mail-page.tsx:378`, Home `quick-capture-widget.tsx:35`); `NewNoteKeyPlugin` `note-editor.tsx:423-436`; `app-chrome.tsx:142-152` (⌘⇧N); onboarding Getting started (auth-onboarding W51).
- **Design:** delete, don't hide: the old palette container, `capture-shell.tsx`, module ⌘N forms reached only from ⌘N, `lib/shortcuts.ts`'s hand list. Calendar's `N` key and drawing on the grid keep the composer (C10).
- **Traps:** the flag stays as a kill switch for one release, then goes.
- **Not in this block:** native (SN-N1…N6, Mike).

### SN-15 · Module filters on the server

- **Goal:** every module's scoped Search has its own filter chips (call 10 a); SN-3 built Tasks, Mail and Chat, and the server can't filter the others yet.
- **Acceptance criteria:** **AC9** — Scoped Search shows that module's filter chips; Email and Chat end with "See all in Email / Chat", which opens their search page on the same query. (This block: Notes Folder, Tags, Edited; Calendar Calendar, Date; Contacts Company, Tag, Status.)
- **Tests:** `supabase/tests/search_filters.test.sql` (each filter narrows rows, never widens them past what the caller can see, and an API key gets the same filtering); `components/app/bar/find-view.test.ts` · "scoped lens" extended to the three modules.
- **Start here:** `supabase/migrations/20261029090000_search_all.sql:509-511` (`search_all` signature), `:59` (`notes__search`); `20261029130000_contacts_events_search.sql` (contacts and events sources); `supabase/functions/_shared/contracts/search.ts`; SN-3's chips in `components/app/bar/` (read its decision at the top of `docs/decisions/design-system.md`).
- **Design:** frame `#find-results` (chips above results). One optional `p_filters jsonb` on `search_all` passed down to each module's search function; unknown keys are ignored. Tier 2 migration, Mike reviews; Supabase writes ask first (AGENTS.md 11).
- **Traps:** every full rewrite of `search_all` keeps the `search__frecency` term (GS-8) and, after SN-12, `search__picked`; keep the invoker security of `search_all` (GS-3).
- **Not in this block:** learning (SN-12).

### SN-N1 · Native reads the table (Mike)

- **Goal:** Moduo Native binds and shows its keys from `apps/app/src/lib/keymap/commands.json` instead of its two hand-kept Rust tables, including the person's own keys.
- **Acceptance criteria:** **AC42** — Moduo Native reads the same table: the same command ids and default keys as the web app, checked by a test.
- **Tests:** `apps/native/crates/app/tests/keymap_table.rs` (ids and default keys equal the JSON's); keep `tests/it/hotkeys.rs` (`no_two_bindings_in_one_scope_share_a_key`, `fields_swallow_plain_keys_but_not_the_palette`, `the_narrowest_scope_wins`) green over the new source.
- **Start here (on `develop`):** `apps/native/crates/app/src/hotkeys.rs:22-78` (`Scope`, `Action`, `Binding`), `:78-190` (`BINDINGS`, chords already `mod+k` like the web), `:197-269` (`matches`, `lookup`, `global`, `display`, `shown`); `apps/native/crates/tasks-ui/src/keys.rs:24-149,581-621` (Tasks' table and scopes); `apps/native/crates/app/src/chrome/mod.rs:59` (`MODULES`, for positional ⌘1–7); `apps/native/RUNE.md` "Key routing"; `docs/decisions/toolchain.md` 2026-12-07 (Rune).
- **Design:** `include_str!` the JSON (or a build script that checks it); map the table's `scope` to native's scopes (`Global` = `AppSpec::on_key`, `Panel`, Tasks' `KeyScope`s); `Action` stays the Rust side's dispatch, keyed by command id. Positional `Mod+{n}` resolves over the modules native has, in the person's `preferences.moduleOrder` (SN-13). The person's `preferences.keymap` (SN-2) applies on top, read from the synced preferences the app already loads. The spec's Assumptions 1–4 hold.
- **Traps:** macOS keeps ⌘H ⌘M ⌘Q ⌘W ⌃⌘F for the menu bar (NF-29); a key a field types never reaches a scope (RUNE.md).
- **Not in this block:** the bar itself (SN-N3), menus (SN-N4).

### SN-N2 · Native dates in Polish and English (Mike)

- **Goal:** what you type in Moduo Native's capture parses exactly as on the web, in Polish and English.
- **Acceptance criteria:** **AC46** — Native's capture parser reads every Polish and English case of AC32 the same way the web's does, from one shared list of cases.
- **Tests:** `apps/native/crates/tasks-core/tests/it/capture_parser.rs` reading the shared cases file SN-7 writes (`apps/app/src/features/tasks/parse/fixtures/dates-pl-en.json`).
- **Start here (on `develop`):** `apps/native/crates/tasks-core/src/capture_parser/mod.rs`, `dates.rs` (native's port of the web parser); the web side after SN-7: `apps/app/src/features/tasks/parse/capture-parser.ts`, `capture-tokens.ts`.
- **Design:** spec §4.4 and Assumption 14 (24-hour first; "do"/"by" + a day sets Due; a bare day sets Due too, 46 a; quotes stay literal; pasted text isn't parsed). Port the rules, not chrono: the cases file is the contract.
- **Traps:** "pt" and "sob" are English fragments too (whole words only); "o" alone is never a time.

### SN-N3 · The bar on Rune (Mike)

- **Goal:** in Moduo Native, ⌘K and ⌘N open the same Search and New bar as the web app, for the modules native has (Tasks today).
- **Acceptance criteria:** **AC47** — In Moduo Native, ⌘K and ⌘N open the same bar as the web (AC1–AC17 and AC20–AC25 for the modules native has); ⌘⇧K no longer opens a separate Inbox capture.
- **Tests:** `apps/native/crates/app/tests/it/bar.rs` in `rune::Runtime` (verbs open and switch keeping text; ⌘3 twice = Project; hold ⌘ shows numbers; Tab actions; Esc rules; ⌘↵ add-and-next); screenshot-compare against the frames.
- **Start here (on `develop`):** `apps/native/crates/app/src/window.rs:460-472` (`Action::Palette` / `Capture` / `NewItem` → `bar()`), `apps/native/crates/app/src/panels.rs:105-114` (`BarAction`: Search, Compose, Create), `apps/native/crates/app/src/tasks/host.rs:804-826` (today: Tasks' own search field and quick add), `apps/native/crates/app/src/chrome/bar.rs:76` (`search_button`); search: `apps/native/crates/tasks-core/src/search/mod.rs` and `search_all` (`apps/native/crates/supabase/src/read_only.rs:65`); `apps/native/RUNE.md` (anchored overlays, `TextEdit` with IME, `virtual_rows`).
- **Design:** frames `#find-here` … `#new-polish` (artifact https://claude.ai/artifact/RZpNKqYbSDuAHjZxxiBN2t); spec §0–§5, built on the same contracts as the web's SN-3, SN-4, SN-5, SN-6 and SN-8. The tabs row lists the modules native has; the rest join when they port (A). One overlay, top centre, 640 wide, fixed top edge, no opening animation (19 a, 39 a). `BarAction::Compose` and the ⌘⇧K binding go (4 a).
- **Traps:** Rune runs `AppSpec::on_key` last, so the bar's own keys belong on the bar's focused element; ⌘1–7 inside the bar must beat the window's module switch.
- **Not in this block:** modules native doesn't have yet.

### SN-N4 · Native menus (Mike)

- **Goal:** Moduo Native's menu bar carries the grammar, so the keys can be learned from the menus.
- **Acceptance criteria:** **AC43** — Native's menus list New ▸ each type, Search and Go to with their keys from the table.
- **Tests:** manual on a Mac build (each menu item shows the table's key and runs the command).
- **Start here (on `develop`):** `apps/native/crates/app/src/lib.rs:121-170` (`rune::AppSpec`, `.standard_menus()`, `.menu_item(..)`), `apps/native/crates/app/src/about.rs:31` (a custom `rune::MenuItem`); the table (SN-N1); the action list `lib/actions/item-actions.ts` (SN-5) for each module's menu.
- **Design:** File › New ▸ Task ⌘N ⌘3 … in tab order; Edit › Search ⌘K; Go › Home ⌘1 … Chat ⌘7; one menu per module with its item actions (29 a).

### SN-N5 · Keys from any app (Mike)

- **Goal:** New, Search and the island can be opened from any app on the Mac, when the person turns it on.
- **Acceptance criteria:** **AC44** — Keys from any app are offered in Settings → Keyboard and Getting started, off until turned on, with a clash check (Mac only).
- **Tests:** manual on a Mac build (off by default; turning on registers ⌃⌥N, ⌃⌥S, ⌃⌥M; a key another app holds shows the clash).
- **Start here:** dock-island decisions DI11 b (system-wide capture, no autofill) and DI38 (keys live in Native's registry); `specs/screen-edge.md:65`; the Settings → Keyboard row drawn in frame `#keys-settings`.
- **Design:** the keys open the same bar (SN-N3) over the current app, on the same numbers (30 a).

### SN-N6 · Spotlight (Mike)

- **Goal:** ⌘Space can make Moduo things and find them (35 a).
- **Acceptance criteria:** **AC45** — Spotlight shows Moduo's New and Open actions and finds Moduo items.
- **Tests:** manual on a Mac build.
- **Start here:** App Intents for New task, note, event and message and an Open action; a Core Spotlight index of items the person can see, removed on sign-out.
- **Not in this block:** a Raycast extension on Moduo's MCP (after alpha).

## Out of scope

- AI in the bar (43): keyword search only; agents work through MCP.
- A Raycast extension (after alpha, 35).
- Search inside Moduo from Windows' or Linux's system search.
- Keys from any app on Windows (⌃⌥ + letter types Polish letters there; needs other keys).
- A "compact until you type" setting (40 b, maybe later).
- Settings v2's visual restyle of the Keyboard page (mini-project #1).
- Changing what each module's search page does beyond "See all" arriving on the same query.
- Home page scopes (H6 b) themselves: the bar reads them when Home ships them.

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are filled and unambiguous (calls 44 and 45 answered: both a).
- [x] **Every acceptance criterion has at least one test** in *Tests that prove them*, with its plain-English note.
- [x] **Open questions is empty**: calls 44 and 45 answered 14 Dec (both a).
- [x] **Data model is named and Supabase-first**: keys and module order in the synced Preferences domain (no migration); `search_picks` (one Tier 2 migration, SN-12).
- [x] **Spine wiring**: links (Link mode, the New offer), search, mentions (@ per type); no new notifications; MCP unchanged (the bar is UI; `links_create` already exists).
- [x] **Execution blocks** are decomposed, sequenced and context-sized.
- [x] **Every block has a brief** of at most 3 KB that stands alone.
- [x] **Design constraints acknowledged**: tokens only, shadcn-wrapped primitives (`CommandDialog`), DESIGN_RULES; no middle dot in UI copy; no new tokens.
- [x] **Manual-test surfaces**: ⌘K and ⌘N in each module, Settings → Keyboard, the ? sheet, the web build, Polish sentences.

**Ready to execute.** Order: SN-1, SN-7 (parallel), then SN-2, SN-3, SN-13; SN-5, SN-12; SN-4, SN-6, SN-8; SN-9, SN-10, SN-11, SN-15; SN-14. Native on Mike's lane: SN-N1 after SN-2, SN-N2 after SN-7, SN-N3 after SN-8, then SN-N4…N6.

## Open questions

None open. Answered 14 Dec, kept for the record: **Maciej picked a on all four.**

- [x] **46. A day with no time ("raport piątek").** (a) **It sets the due day**, as Tasks does today (tasks have no day-only schedule). (b) It schedules the task that day at a default time. Raised by SN-7.
- [x] **47. "Make a task" from a chat message.** (a) **The message's words stay plain**; any dates in them are offered as a suggestion (the rule for text from email, messages and the clipboard). (b) Keep reading its dates automatically. Raised by SN-7; built in SN-8.


- [x] **44. Which "Link to…" does L open?** (a) **L opens Link mode** in every module (Mail, Calendar, and new in Tasks and Notes); the right panel's + Link pickers, drag and drop, `[[` and @mentions stay as they are, and the pickers gain a "Search everything…" row. (b) L keeps opening each module's own picker; Link mode opens only from the bar's actions and that row. **Recommendation: a.** One key, one way, the same search everywhere; your "conventional methods" stay as clicks and gestures. *Frame #link.*
- [x] **45. Does ↵ send a message from the bar?** (a) **↵ sends**, with Undo in the toast for 5 seconds (it deletes the message); Slack's ⌘N composer works this way. (b) ↵ opens the conversation with your words in its composer; you send there. **Recommendation: a.** New message from anywhere is the job; opening Chat to press ↵ again is the extra step people complain about. *Frame #new-message.*
