# ⌘K and ⌘N rethink: REPLAN

## Status (re-entry point)

- **Round:** 1b, sent 2026-12-01. Round 1 (calls 1–18, 2026-11-29) was never answered; on 2026-12-01 Maciej asked
  for an overnight pass over every angle and the sibling sessions' decisions. Calls 1–18 keep their numbers and
  carry a dated "Changed" line where a sibling decision moved them; new calls start at 19. None answered yet.
- **Load-bearing calls (★), answer these first:** 2, 3, 6, 8, 10, 22. Then 1, 4, 16, 19. The rest follow from them:
  2 → 10, 21, 26, 27 · 3 → 22, 24 · 4 → 5, 7 · 6 → 23, 24 · 16 → 18, 31.
- **No answer needed** (settled by sibling decisions, listed so the numbers stay): 15 (DI11 b + DI38), 17 (DI3).
- **Branch:** `t/maciej/command-bar-replan`, origin/maciej 42c03cba6 merged in on 2026-12-01.
- **Files:** [research/references.md](research/references.md) (other apps, feasibility),
  [research/interaction-analysis.md](research/interaction-analysis.md) (every angle: jobs, objects, states,
  timing, edge cases), prototype `prototypes/round-1b.html` (https://claude.ai/artifact/RZpNKqYbSDuAHjZxxiBN2t).
- **Next:** record his answers under each call → round 2 on what he questioned → spec with frames → blocks.

## 0. What the sibling sessions changed (2026-11-29 → 2026-12-01)

| Decision | Where | Effect here |
|---|---|---|
| **New and Search move to the top bar's right group, New first** (DI3.1–3.3); the bottom bar's centre becomes live capsules; Quick capture's button leaves, its key stays, "whichever is better … decided in the rethink" (Maciej) | dock-island, `specs/live-capsules.md` LC-3 | "One search" is now the **top bar's** Search. Call 17 is settled. Call 4 is still open. |
| **Moduo Native (GPUI)** replaces the Tauri desktop app over time; its own hotkey registry (NF-28) keeps the key table as data; the spine (palette, capture, search) is native spec 5 | `specs/native-foundation.md` (Mike, approved 2026-11-28) | The grammar and registry must work in React (web) and Rust (native) from one table (§4). Native gets real macOS menus (call 29). |
| **System-wide capture: yes, without autofill** (DI11 b); it and the island key live in Moduo Native's registry (DI38) | dock-island | Call 15 is settled; its default key is call 32. |
| The dock's New field shows **⌘1 Task, ⌘2 Note, ⌘3 Event** | dock-island REPLAN line 443 | Conflicts with the app's numbers (Notes 2, Tasks 3, Calendar 4): call 30. |
| **⌘+, ⌘−, ⌘0 are desktop zoom** (TH-6) | `specs/themes.md` | Call 1's ⌘0 option is gone. |
| No theme commands outside Settings | themes round 1 | The bar has no theme commands (call 12). |
| **Hide a tab** per person; "A hidden module's ⌘ number still opens it" (AO-9, built in PR #1086) | `specs/auth-onboarding.md` | Numbers no longer follow the visible tabs: call 8 now asks this conflict. |
| Onboarding's Getting started card teaches the capture key | auth-onboarding W51, #8 | Must read the key from the registry, whatever call 4 decides. |
| **⌘N on Home belongs to the bar** (H14 a); Home pages get names (H7 b) and **scopes** (H6 b: a project, client, person or tag) | home-widgets | Call 6's Home part is settled; scoped pages define "here" (call 21); "Go to page" joins Find (call 26). |
| W38 Shortcuts widget: buttons that run one command each | home-widgets catalogue | The registry's commands need to be runnable by id with arguments (§4). |
| No left-panel header anywhere (9 c); ⌘1–7 untouched | nav-layout, PR #1084 | Nothing to change. |
| **Mail 49 a**: "Search · Quick capture · New in every module, each about the module you're in; ⌘K stays app-wide" (2026-11-26) | email-v4 REPLAN | Calls 2 and 10 now quote it; DI3 later moved the buttons. |
| **Mail 21 a**: keyboard presets (Moduo, Superhuman/Gmail, Spark, Apple Mail) in Settings → Keyboard, "where keyboard shortcuts should be edited for all modules"; single keys "a later, app-wide settings project" | email-v4 REPLAN | Call 16 and the registry's preset layer. |
| Mail 16 b: no ⌘1–5 field keys because "command and numbers switches between modules" | email-v4 REPLAN | His own words for the grammar. |
| Mail 32 a: capture while reading *offers* "Link to: <subject>"; Tasks 93: the source is **linked by default** | email-v4, tasks-v3 | The two disagree: call 33. |
| Mail 59 b: on the web, New hides | email-v4 | Call 14. |
| Mail 64 a: no "·" in bar rows, app-wide | email-v4 | The prototype uses none. |
| **Open elsewhere, not decided here:** Notes N11 (⌘N in Notes opens the editor, no window; ⌘⇧N = capture as Note), Calendar C5 (search shows as the List view), C10 (the Event capture type *is* the composer) | notes-v2, calendar-v2 | Seams: calls 6, 7, 10 are drawn so either answer of theirs still fits. |

## 1. What exists today

**One registry, three key lists.** `apps/app/src/lib/hotkeys/registry.ts` (TS-6, decisions/toolchain.md
2026-10-20) is a typed map `id → { scope, label, keys, inInputs?, overrides? }` on TanStack Hotkeys. Scopes:
`global`, a route per module, surfaces (`task-page`, `focus`, `catchup`), `panel`, `modal`; the narrowest active
scope wins; tests fail on duplicates, undeclared shadows and chord-prefix clashes. Chords (`g` then `i`) exist
with a 1 s window. Beside it:
- `lib/shortcuts.ts` `SHORTCUTS`: hand-typed display strings ("⌘K") for the global keys, re-fired as
  `moduo:shortcut:<id>` window events. The `?` sheet (`global-shortcuts-dialog.tsx`) reads this list and a
  hand-written description list, plus a hand-written Chat list. Calendar's and Mail's sheets read the registry.
- Keys outside the registry on purpose: Lexical editor keys (Notes ⌘K link, ⌘E, ⌘⇧S; Chat composer ⌘E), element
  handlers (Tasks list j/k, ⌘A, ⌘⌫), Calendar's offer mode and booking panel ⌘C, Mindmap (hidden).
- **No rebinding exists.** No stored keymap, no UI. The only related setting is Mail's "show shortcut hints".

**Global keys today**

| Key | What it does |
|---|---|
| ⌘K | Search palette (`global-command-palette.tsx`), fires from fields too. Opens on **All**. Chips All, Tasks, Notes, Contacts, Events, Chat, Email, moved with Tab (Q14). Empty query: Recent (8, server-side, GS-8), then Navigate (Open Home…Open Chat), New note, New contact, Import contacts, Settings. Typing: Top result, groups of 3 with "Show all N", actions below (Q1–Q4). |
| ⌘⇧K | **Quick capture** (`capture-shell.tsx`, SH-1): always opens as Task → your Inbox, never asks where (call 90). While open, ⌘1–7 switch the *type* to the module with that tab number (call 90b); Home and Email have no type, so ⌘1 and ⌘5 do nothing. Esc keeps the draft. |
| ⌘N (web ⌥N) | "New in this module" (`create-events.ts`, DF-16), each page decides: Tasks opens the capture "here", Notes opens a blank note, Calendar focuses its composer, Chat starts a conversation, Contacts a new contact, Mail composes (Mail's own binding overrides), Home focuses the Quick capture widget. |
| ⌘⇧N (web ⌥⇧N) | New note from anywhere. |
| ⌘1–7 | Go to a tab: Home 1, Notes 2, Tasks 3, Calendar 4, Email 5, Contacts 6, Chat 7, counted over the modules you may use. |
| ⌘, ⌘⇧W ⌘/ ? | Settings, workspace switcher, notifications, shortcut sheet. |
| ⌥1–9 | Right-panel views (`panel.view`); Mail uses ⌥0 to toggle its panel. |

**Bottom bar centre** today (`global-bottom-bar.tsx`, design-system call 96): Search · Quick capture · New,
icon-only. Search first asks the module (Chat claims it for Chat's Search, CV-19; Notes for its own search,
2026-11-26), else opens ⌘K. LC-3 moves New and Search to the top bar.

**Module searches:** Tasks `/` filters its list in place, Mail `/` opens ⌘K on the Email chip (MR-13), Chat has a
Search view, Notes has its own search, Calendar `/` finds a task in Plan, Contacts ⌘F.

**Desktop:** the Tauri menu has one custom accelerator, ⌘Q (Quit); everything else is predefined OS items. No
zoom item yet (TH-6 adds ⌘+ ⌘− ⌘0). No system-wide hotkey. Moduo Native's NF-28 ports the registry as data.

**Decisions this rethink touches:** DF-20, DF-16, tasks-v3 calls 90, 90a, 90b, 91, 93, 96, global-search Q2,
Q4, Q10, Q14/Q15, Q16c, CV-19, Notes' search (2026-11-26), Mail 21, 32, 49, 59, the keymap rule "⌘0 never bound"
(now TH-6's zoom reset).

## 2. Diagnosis

1. **The grammar is half built, in the wrong place.** "Verb, then a number picks the module" exists only inside
   Quick capture (⌘⇧K ⌘3). ⌘K has no numbers; its chips run in a different order from the tabs. ⌘N has neither.
2. **Four create doors.** ⌘N (here), ⌘⇧K (Inbox), ⌘⇧N (note), the Home widget. One job.
3. **Search has two homes and two meanings.** ⌘K is app-wide; the Search button and `/` mean "this module" in
   Mail, Notes and Chat (Mail 49 a). The same word, two scopes, decided by which way you pressed it.
4. **⌘K only searches.** It can't act on the selection (Linear, Raycast), doesn't show an item's links (the
   spine is Moduo's point), doesn't list places (views, Home pages), and doesn't teach keys (Superhuman).
5. **Keys can't be changed,** the help sheet is partly hand-written, and the same action has different keys in
   different modules (Snooze: S in Mail, H in Tasks' Inbox and Chat's Catch up).
6. **Two runtimes are coming.** Web stays React; desktop moves to GPUI. Without one shared table the keys will
   drift between them.

## 3. The proposed grammar (pending calls 2, 3, 6)

Two verbs, one noun row, the same in both:

| Press | Find (⌘K, the top bar's Search, `/`) | Create (⌘N, the top bar's New) |
|---|---|---|
| verb alone | search **here**: the module you're in; on Home, everything | new item **here**: this module's main type, in the place you're looking at |
| verb, then ⌘2–7 | search that module | new item of that module |
| verb, then ⌘1 | search everything | a task in your Inbox (call 5) |
| the same number again | — | that module's next type (Task → Project, call 23) |
| ⌘K ↔ ⌘N while open | switches verb, keeps what you typed | |
| no verb, ⌘1–7 | go to Home / that module | |

The bar opens **at once** on the verb; a number only narrows it while it's open, so nothing waits for a second
key (unlike VS Code's ⌘K chords). Holding ⌘ for a moment shows the numbered modules, so the grammar teaches
itself (call 20).

## 4. Shortcut registry: one table for web and native (agent's choice, technical)

**One table, as data.** A language-neutral JSON table holds every command and its default keys; TypeScript and
Rust both load it (TS through generated types, Rust through `include_str!`), so the web app, the Tauri app and
Moduo Native can't drift (NF-28 already keeps its table as data). The hand list `SHORTCUTS` and the hand-written
sheet rows go; the `?` sheet, the bar's command rows, tooltips, native menus and Settings read the table.

```ts
type CommandId = string;      // stable forever: "bar.find", "bar.create", "module.go", "email.archive"
type Keystroke = string;      // platform-neutral: "Mod+Shift+K"; "G I" is a g-then-i chord
type KeySpec =
  | Keystroke
  | { key: Keystroke; only: "mac" | "other" }
  | { positional: "Mod+{n}" }; // module keys: n = the module's place among the modules you may use

type CommandDef = {
  id: CommandId;
  label: string;                // "Search", "Go to Tasks", "Snooze"
  group: "General" | "Search and New" | ModuleId; // Settings' headings
  scope: Scope;                 // global | bar | <module> | surface | panel | modal | system (native only)
  defaultKeys: KeySpec[];
  rebindable: boolean;          // false: Esc, ↵, OS menu keys, text-formatting keys inside editors
  inInputs?: boolean;
  overrides?: boolean;
  params?: { name: string; type: "module" | "itemType" | "entity" | "place" }[]; // module.go(module), new(itemType), W38
  inBar?: { keywords?: string[]; icon?: IconName }; // listed as a command row in Find
  appliesTo?: ItemType[];       // actions on an item: right-click menus, bottom-bar modes, the bar, native menus
};

// Mail 21 a: a module may offer presets that remap its own keys.
type Preset = { id: "moduo" | "superhuman" | "spark" | "apple-mail"; module: ModuleId; bindings: Record<CommandId, KeySpec[]> };

// Per person, synced: user_preferences.keymap (jsonb), mirrored to localStorage for instant start.
type KeymapPrefs = {
  version: 1;
  presets: Partial<Record<ModuleId, Preset["id"]>>;  // Mail 21 a
  bindings: Record<CommandId, KeySpec[]>;             // only what the person changed; [] = unbound
};
```

**Layers:** defaults → the module's chosen preset → the person's own changes. Nothing the person didn't touch is
stored, so new defaults reach everyone (VS Code and Zed both work this way; Zed is GPUI's home, and its keymap is
contexts plus keystrokes, which maps onto `scope` and `KeySpec`).

**For Settings (#1):** `effectiveKeymap(prefs, ctx)`, `conflictsFor(id, keys)` (today's duplicate and shadow
checks run over the effective table), `reservedKeys(platform)` (⌘Q ⌘W ⌘H ⌘M ⌘, the Edit keys, zoom ⌘+ ⌘− ⌘0,
browser-kept keys on the web), `setBinding`, `resetBinding(id | "all")`, and a source per row (default, preset,
yours). The verbs compose with module keys: rebind "Go to Tasks" to ⌘T and ⌘K ⌘T searches Tasks, ⌘N ⌘T makes a
task. Nothing per verb to edit.

- Rejected: storing the whole keymap per person (freezes old defaults).
- Rejected: per-workspace keymaps (keys belong to hands, not workspaces).
- Rejected: a function for the positional default (it can't cross into Rust); `{ positional }` is data.

## 5. Calls

★ = load-bearing. Each call records Maciej's answer underneath, in his words, once given.

### ★1. The Home / "all" key

*Changed 2026-12-01: option (b) ⌘0 is gone; TH-6 made ⌘+ ⌘− ⌘0 the desktop zoom keys.*

You asked for ⌘~ as Home and ⌘K ⌘~ as "search all". ⌘` is the macOS system key for "next window of this app" (apps
report they can't take it over), a browser keeps it, and on European ISO Mac keyboards the key left of 1 is `§`,
with `` ` `` down by the left Shift; on French layouts ⌘` types the character. ⌘~ is ⌘⇧`, the same key plus Shift.
- **a) Home stays ⌘1, and ⌘1 inside the bar means "everything".** No renumbering, every keyboard. Home is already
  the page about all modules, so "1 = all" reads naturally.
- **b) ⌘` as you asked, in Moduo Native only,** if a check shows the app receives it, with ⌘1 still working.
- **Recommendation: a.** (b) can be your own binding anyway once keys can change (call 16).
- Also: which key sits left of 1 on your keyboard, `§` or `` ` ``?

### ★2. What ⌘K alone searches

*Changed 2026-12-01: quotes Mail 49 a; the one Search is now the top bar's (DI3).*

Mail 49 a (yours, 2026-11-26): "Search · Quick capture · New in every module, each about the module you're in;
⌘K stays app-wide." Your new grammar ("⌘K then ⌘~ = search all") reads either way.
- **a) Here first, one meaning.** ⌘K, the top bar's Search and `/` all open the search on the module you're in (on
  Home, everything). ⌘1 widens to everything, another number switches module. When "here" finds nothing, one row
  offers "Search everything". Amends 49 a's "⌘K stays app-wide".
- **b) Keep 49 a.** The Search button and `/` search here; ⌘K searches everything; ⌘K then a number narrows.
- **c) Everything first everywhere** (today's ⌘K), numbers narrow.
- **Recommendation: a.** With (b) the same act, "search", means two things depending on whether you clicked or
  typed; you'd have to remember which. Most searches are about where you are, and ⌘K ⌘1 is two keys to
  everything. The risk (someone in Tasks looking for a note sees tasks first) is covered by the "Search
  everything" row and the first results arriving from every module when "here" has none.

### ★3. One bar or two

- **a) One bar, two verbs.** ⌘K opens it in Find, ⌘N in Create; pressing the other verb while it's open switches,
  and what you typed stays ("acme invoice": nothing found → ⌘N → it's the new task's title). Pressing the verb
  that's already open closes it.
- **b) Two surfaces** (search and capture, as today) that share the module row and numbers.
- **Recommendation: a.** One place to learn; search-then-create without retyping is what Linear and Raycast make
  easy, and it's where Contacts v4's "⌘K parses a sentence into a new person" idea fits (call 22).

### ★4. Retire Quick capture

*Changed 2026-12-01: LC-3 already removes its button (DI3.3); your words: "remove it or drop its button, whichever
is better … decided in the rethink session".*

- **a) Retire the ⌘⇧K key too.** ⌘N ⌘1 does its job (call 5); "New in Inbox" stays a command anyone can give a
  key in Settings.
- **b) Keep ⌘⇧K as a key with no button**, meaning "a task in my Inbox, from anywhere".
- **c) Keep it as today.**
- **Recommendation: a.** One door per job, and the verbs already cover it. It overturns: DF-20 (a), tasks-v3
  call 90's key (the Inbox default survives in call 5), Mail 49 a's three buttons and 59 b, Mail spec line 143,
  Notes' open N11 use of ⌘⇧N, and the Getting started copy (#3 reads the key from the registry either way).

### 5. What "create in everything" makes (⌘N then ⌘1, or ⌘N on an unscoped Home page)

- **a) A task in your Inbox** (Quick capture's job today), with the type chip on top so another number still
  switches.
- **b) Guess the type from the words** ("lunch with Ana fri 1pm" → event), shown on the type chip, one key to
  change it. Rules only, no AI.
- **c) A short type list** to pick from first.
- **Recommendation: a.** A known default beats a guess. Instead of guessing, the Task body can *suggest*: when
  the words contain a time and a person, a quiet "Make it an event ⌘4" appears under the line (prototype scene 10).

### ★6. What ⌘N "here" does in each module

*Changed 2026-12-01: drawn against Tasks 90 a (⌘N here), Calendar's built composer, Mail's centre composer and
Notes' open N11 (⌘N opens the editor with no window). Home is settled (H14 a).*

- **a) Always the bar.** Every type opens in the bar, in the place you're looking at. Note and Email are written
  in their own editors, so ⌘N ↵ opens a blank note or email there (one extra key); typing a title first works
  too. Calendar's Event body in the bar *is* its composer (C10's recommendation).
- **b) The module's own create for "here".** ⌘N in Notes opens the editor (N11), in Mail the composer, in
  Calendar the composer, in Chat a new conversation; the bar only for ⌘N plus a number.
- **c) Tap or hold.** Tap ⌘N: "here" at once, as (b) (Notes opens the editor, Tasks the bar on Task). Keep ⌘
  held after N for a moment: the module numbers appear, press one while holding. Like ⌘Tab. Release without a
  number does "here".
- **Recommendation: c, if it feels right in the prototype (scene 12); otherwise a.** (c) costs nothing extra for
  the most common create and keeps the grammar. The cost: in Notes and Mail, ⌘N then a number only works with ⌘
  still held; let go first and the blank note has opened, and the number then goes to that module. Feasible:
  browsers report ⌘'s key-up and GPUI reports modifier changes. The prototype waits 350 ms (a normal ⌘N is
  released sooner); only your hands can settle that number, and I tested it with timed key events, not by hand.

### 7. Retire ⌘⇧N "new note"

*Changed 2026-12-01: Notes' open N11 proposes ⌘⇧N = capture set to Note.*

- **a) Retire it;** ⌘N ⌘2 replaces it and works the same everywhere.
- **b) Keep it** for the most common non-task create.
- **Recommendation: a.** Seam: Notes N11 then drops its ⌘⇧N line.

### ★8. Numbers when a tab is hidden

*Changed 2026-12-01: was "follow the tabs or fixed". AO-9 (spec and PR #1086) keeps a hidden tab's number;
#3's seam note and Chat CH4 say numbers follow the visible tabs. They conflict.*

- **a) A hidden tab keeps its number** (AO-9 as built): numbers count the modules you may use, so they only move
  when your permissions change. The bar shows a hidden module with its number.
- **b) Renumber the visible tabs** (CH4): ⌘3 is always the third tab you see.
- **Recommendation: a.** Muscle memory survives hiding a tab; the numbers on screen (bar, tooltips) tell the truth
  either way.

### 9. One module order everywhere

The search chips run Tasks, Notes, Contacts, Events, Chat, Email (Q2, Q14); the tabs run Home, Notes, Tasks,
Calendar, Email, Contacts, Chat.
- **a) The bar's modules and result groups follow the tab order,** with numbers.
- **b) Keep search's own order.**
- **Recommendation: a.** The number you press must sit where you see it. Amends Q2 and Q14.

### ★10. One search, a lens per module

*Changed 2026-12-01: Mail 49 a, Notes (2026-11-26) and Chat CV-19 give each module its own search; Calendar C5
(open) shows search as the List view.*

- **a) The bar is every search; a module adds its lens.** In a module, Find shows that module's results with its
  own filters (Mail's dates and `has:pdf`, Mail 22 a; Chat's people and channels; Calendar's dates). "Show all
  in Mail" (⌘↵) puts the search into the module's centre list as a results view, where its keys work (triage
  Mail results, Calendar's List view, Chat's Search view, Notes' results). `/` opens Find here in every module.
- **b) Search in a module jumps straight to its own search view** (Notes and Chat today, Mail's spec); the bar is
  for everything else.
- **c) Results only in the bar;** no module results views.
- **Recommendation: a.** One place, instant, the same everywhere; the module's own view is one key away when you
  need to work through many results. One sub-question: Tasks' `/` filters the list in place today. Under (a) it
  opens Find; filtering by words moves into Tasks' Filter (F). Say if you'd rather Tasks keep `/`.

### 11. What the bar shows before you type

- **a) What you're on first:** with an item open or selected, its actions (Done, Snooze, Link, Copy link…), then
  its linked items, then Recent for the scope, then places, then commands.
- **b) Recent, then commands** (today).
- **Recommendation: a.** Linear's ⌘K is about the selection; Moduo's links are its point. With nothing selected
  it's Recent first, as today.

### 12. Commands inside the bar

*Changed 2026-12-01: themes decided no theme commands outside Settings.*

- **a) Typing `/` first lists commands only,** matching `@ # /` where `/` runs commands (Tasks 33, Chat CH14,
  Notes N5, Mail `/book`); commands still appear under results without it (Q4). Every command row shows its key.
- **b) Commands only mixed into results** (today).
- **Recommendation: a.** One prefix that already means "command" everywhere. Amends Q10.

### 13. Acting on a result without opening it

- **a) Tab opens the highlighted result's actions** (open in the panel, open full page, copy link, link to
  what's open, Done, Snooze…); Esc goes back. Modules move to numbers, so Tab is free (Q14's chip-hopping goes).
- **b) No result actions;** ↵ opens.
- **Recommendation: a.** Raycast's action panel; "link this to what I'm looking at" becomes two keys.

### 14. The web build's keys

*Changed 2026-12-01: Mail 59 b hides New on the web. Inside the bar ⌥1–7 are free (the panel's ⌥ keys sleep
behind it).*

- **a) Desktop first:** the web gets the grammar where the browser allows it: ⌥N for New (as today), ⌥1–7 for
  modules inside the bar, clicks elsewhere. I settle the exact keys after a one-minute test in Chrome and Safari.
- **b) Full parity on the web** with a second key set.
- **Recommendation: a.**

### 15. Capture from outside Moduo — no answer needed

Settled by DI11 b (yes, without autofill) and DI38 (built in Moduo Native). It opens the same Create bar. The
key is call 32.

### ★16. Which keys people can change

*Changed 2026-12-01: Mail 21 a chose presets only, with single keys "a later, app-wide settings project"; the
hub lists Settings v2 "(+ editable shortcuts)".*

- **a) Presets plus any single key,** app-wide, in Settings → Keyboard. Not changeable: Esc, ↵, the macOS menu
  keys, zoom, and text-formatting keys inside editors. Verbs and module keys included; the grammar follows.
- **b) Presets only** (Mail 21 a as is).
- **c) Single keys only,** no presets.
- **Recommendation: a.** It's the app-wide project 21 a deferred to, and editable shortcuts are already in
  Settings v2's brief.

### 17. The bottom bar's centre — no answer needed

Settled by DI3: New and Search sit in the top bar's right group, New first; the bottom bar's centre is live
capsules.

### 18. Shortcut sheet (`?`)

- **a) The `?` sheet lists your keys as they are** (preset and changes included), grouped as Settings groups them,
  with "Change in Settings → Keyboard" (Mail 21 a).
- **b) Unchanged.**
- **Recommendation: a.** One source; it only lists keys that are bound (CV22-7).

### ★19. Where the bar opens

- **a) Top centre of the window,** its top edge fixed so the input never moves as results grow or shrink; the same
  place and width for Find and Create.
- **b) Dropping from the top bar's New and Search** buttons on the right.
- **c) The middle of the window,** like a dialog.
- **Recommendation: a.** Eyes go to the centre; a fixed top edge means the line you type in never jumps; the
  buttons are one way in, the keys are the main one (prototype switch “Where it opens”).

### 20. How the module shows inside the bar

- **a) A module token at the start of the line** ("Tasks"), Backspace on an empty line removes it and searches
  everything; the numbered module row appears only while you hold ⌘.
- **b) A row of numbered modules always under the line** (today's chips, renumbered).
- **Recommendation: a.** Quiet by default, and holding ⌘ teaches the numbers when you need them (scene 2). They
  float over the results, so nothing under them moves, and a quick ⌘K never shows them.

### 21. What "here" means

- **a) Find here = the module; Create here = the exact place** you're looking at (the project, folder, channel,
  selected day), shown as the destination chip you can change (TV-U14). On a scoped Home page (H6 b), here = the
  page's scope for both: Find searches everything about Acme, Create files into Acme.
- **b) Find here = the exact place too** (search only this project).
- **Recommendation: a.** Search wants breadth, create wants precision; results from the place you're in rank first.

### ★22. From search to create in one key

- **a) While you type in Find, the last row is always "New task 'acme invoice'"** (the scope's main type); ↵ on it,
  or ⌘N, makes it. In Contacts it's "New person 'Ana Kowalska ana@x.com'", parsed.
- **b) Only when nothing matches.**
- **c) Never;** use ⌘N.
- **Recommendation: a.** Search first, then create, is the pleasant order: it also stops duplicates. Linear does
  this; it's where Contacts v4's sentence-to-person lives.

### 23. Several kinds of thing in one module

- **a) The module's number picks its main type; pressing it again cycles its other types.** Tasks: Task →
  Project. Contacts: Person → Company. Chat: Message → Channel. Calendar: Event → Booking link. Notes: Note.
  Mail: Email. The type chip lists them.
- **b) Other types through `/` in Create** ("/project", "/company").
- **c) Only main types in the bar;** others from their module.
- **Recommendation: a.** One rule, no words to remember; module plans confirm their lists.

### 24. Enter in Create

- **a) Tasks 91 everywhere:** ↵ creates and closes, ⌘↵ creates and keeps the bar open for the next, ⇧↵ adds a
  description line; the toast's Open opens what you made. Note and Email open their editor on ↵.
- **b) ⌘↵ creates and opens it;** "keep open" becomes a toggle.
- **Recommendation: a.** It's decided for Tasks and in code; one meaning app-wide.

### 25. Duplicate guard in Create

- **a) For people, companies, projects and channels, existing matches show under the line** as you type; ↵ on one
  opens it instead. Never for tasks, events, notes or messages (repeats are normal there).
- **b) Never.**
- **c) For every type.**
- **Recommendation: a.**

### 26. What Find can find

- **a) Places and filters too:** views (Tasks › Upcoming, a Mail tab), Home pages by name (H7 b), Settings
  sections; `@ana` filters to things with Ana, `#acme` to things tagged acme, per the `@ # /` grammar (amends Q10).
- **b) Items and commands only** (today, Q10).
- **Recommendation: a.** Half of "search" is going somewhere, not finding an item.

### 27. Reopening Find

- **a) Find reopens with your last search selected for two minutes,** so typing replaces it and → keeps it; after
  that it opens fresh. Create always keeps its draft until made (today).
- **b) Always fresh** (Q16c).
- **Recommendation: a.** "I closed it too soon" is the most common search mistake; Spotlight and Raycast keep the
  last query.

### 28. Key hints in the bar

- **a) No hint line;** keys show in rows, tooltips and while ⌘ is held. Mail's "Show shortcut hints" becomes
  app-wide and adds a quiet hint line to the bar for people who want it.
- **b) A hint line by default** (Raycast's action bar).
- **Recommendation: a.** Quiet by default (your rule); teaching comes from holding ⌘.

### 29. Moduo Native's menu bar

- **a) The macOS menus carry the grammar:** File › New ▸ (each type with its key), Edit › Find… ⌘K, Go › Home ⌘1 …
  Chat ⌘7, and each module's actions under its own menu, so macOS Help → search finds every command.
- **b) Minimal menus** (today's Tauri: Quit, Edit, Window).
- **Recommendation: a.** Mac users look for commands in menus; the table generates them (Mike's shell).

### 30. Same numbers in the island and system capture

The dock's New field shows ⌘1 Task, ⌘2 Note, ⌘3 Event; the app uses Notes 2, Tasks 3, Calendar 4.
- **a) One numbering everywhere:** ⌘3 Task, ⌘2 Note, ⌘4 Event in the app, the island's New and system capture.
- **b) The island keeps its own 1–3.**
- **Recommendation: a.** The same key must make the same thing wherever you are.

### 31. One action list per kind of item

- **a) Each action (Done, Snooze, Link, Move…) is defined once per kind of item, with one name and one key,** and
  right-click menus, the bottom bar's mode rows, the bar and native menus all read it. Where modules disagree one
  wins; the first case is Snooze: **H** (Tasks' Inbox, Chat's Catch up, Superhuman) or **S** (Mail today).
- **b) Keep per-module lists.**
- **Recommendation: a, with H for Snooze.** Superhuman, Mail's keyboard benchmark, uses H too; Mail's Moduo preset moves from S to H.

### 32. Keys from outside Moduo (Moduo Native)

A system-wide key wins over whatever app is in front, so it must avoid keys other apps and popular tools use.
Checked: Rectangle (the common window tool) takes ⌃⌥ with U I J K D F G E T C and the arrows; Things uses ⌃Space
and ⌃⌥Space; OmniFocus ⌃⌥Space; Raycast, Alfred and ChatGPT often hold ⌥Space; macOS uses ⌃Space to switch input
languages.
- **a) ⌃⌥N New from anywhere, ⌃⌥S Search from anywhere, ⌃⌥M the island** (letters none of those use).
- **b) ⌃Space for New,** like Things (clashes with Things itself and with switching input languages).
- **c) ⌥Space for New** (clashes with Raycast, Alfred, ChatGPT on many Macs).
- **Recommendation: a.** N stays "new"; S reads as search where K would clash with Rectangle. All three can be
  changed in Settings.

### 33. Linking what you made to what's open

Mail 32 a *offers* "Link to: <subject>" as one click; Tasks 93 *links by default*.
- **a) Linked by default,** shown as a chip with ×.
- **b) Offered as one click,** never automatic.
- **Recommendation: a.** "Connections are the product. Link by default and make the link easy to remove" (designer
  brief). Overturns Mail 32 a.

## 6. Agent's choices (technical or small mechanics, revisitable; shown in the prototype)

- **Registry:** §4. Rejected: a new table in Supabase, separate TS and Rust tables.
- **A `bar` hotkey scope** holds module and verb keys while the bar is open (replacing capture's `modal` claim).
  Rejected: timed chords, which delay every ⌘K.
- **Find and Create are one component with two bodies:** today's palette results and the capture registry's
  type bodies. Rejected: rewriting either.
- **Digits match by physical key** (`event.code`), so ⌘3 works on AZERTY, where 3 needs Shift.
- **Nothing moves under you:** the input's top edge is fixed; results that arrive later never reorder the row
  you're on; keys typed before the bar draws are kept.
- **Opens in under 50 ms** with Recent from this device's cache; server results replace them in place.
- **⌘K inside an editor with text selected adds a link** (Notes, Mail composer, Chat composer), as everywhere
  else on the Mac; otherwise it's Find.
- **Esc** closes the bar, keeps Create's draft, and puts focus back where it was.
- **View-only modules** show in Create greyed, with "View only in Calendar"; Find still works.
- **Offline:** Find searches this device ("Showing what's on this device", Q21); Create works for types that
  queue offline (tasks), and says "Needs a connection" for the rest.

## 7. Seams

- **#1 Settings:** Settings → Keyboard edits §4 (presets, single keys, conflicts, reset); "Show shortcut hints"
  app-wide (call 28).
- **#2 Dock/island:** calls 30 and 32; the island's New is the Create bar.
- **#3 Onboarding:** Getting started reads the New key from the registry.
- **#6 Themes:** zoom keys reserved; no theme commands.
- **#8 Home:** scoped pages define "here" (call 21); "Go to page" in Find (call 26); W38 runs commands by id.
- **Mike (native):** the shared table, menus (call 29), system keys (call 32), modifier-hold detection (call 6c).
- **Notes N11, Calendar C5/C10, Mail 21/32/49/59:** listed in §0.

## 8. Prototype

`prototypes/round-1b.html`, published at https://claude.ai/artifact/RZpNKqYbSDuAHjZxxiBN2t. Fourteen scenes (each
names its calls) and switches for calls 6, 19, 20, 22 and 28, the three surfaces, offline, view-only Calendar and a
hidden Contacts tab. Keys work in it; ⌃ stands for ⌘ where the browser keeps ⌘.
