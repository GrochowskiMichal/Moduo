# ⌘K and ⌘N rethink: REPLAN

## Status (re-entry point)

- **14 Dec: every call is decided** (43). On the decision page (same link, Done tab shows them all with replies):
  https://claude.ai/artifact/3w6c2kg1sbNP6HaxgX5miu. Answers live in its db, collection `answers` (doc `c<n>`).
- All as recommended except **28 b** (hint line always on, with a Settings switch). His notes that shape the spec:
  **6** the top part is shared, the surface under it is each module's own; **34** Link mode added, existing
  ways of linking stay; **28** above.
- **Settled elsewhere:** 2 (Calendar C37, C55 a), 15 (DI11 b, DI38), 17 (DI3), 41 (Chat call 33: no `#` for
  channels), 43 (direction); Snooze = H (Chat call 27, built), ⌘N in Chat = New message (Chat calls 11, 27).
- **Prototype:** https://claude.ai/artifact/RZpNKqYbSDuAHjZxxiBN2t, now the **final frames** (`prototypes/final.html`,
  35 frames with `#id`s the spec cites; `round-1b.html` stays as history).
- **Research (8 Dec):** `research/competitors-launchers.md`, `competitors-in-app.md`, `community.md`,
  `design-patterns.md`.
- **Branch:** `t/maciej/command-bar-replan`, origin/maciej merged in on 2026-12-14.
- **14 Dec: spec written:** `specs/search-and-new.md` (Draft; 45 ACs, blocks SN-1…SN-14 + Mike's SN-N1…N4).
  It raised **calls 44** (L opens Link mode) **and 45** (↵ sends a message from the bar, with Undo): Maciej picked **a on both** (14 Dec).
- **14 Dec, later:** native blocks rewritten for Rune (Mike moved Moduo Native off GPUI on 7 Dec): SN-N1…N6, incl. the bar on Rune (SN-N3) and native Polish/English dates (SN-N2); filed for Mike in Moduo.
- **14 Dec, building:** SN-1 (#1293) and SN-7 (#1295) merged; SN-7 raised **46** (bare day = due) and **47** (chat message text stays plain, dates offered): both a. SN-2 (#1299) and SN-3 (#1298, behind `search-and-new`) merged; SN-3 found the server can't filter Notes, Calendar or Contacts, so a new block **SN-15** adds that. SN-5, SN-8 and SN-13 building.
- **15 Dec, building:** SN-5 (#1305), SN-8 (#1308), SN-12 (#1304) and SN-13 (#1303) merged. SN-8 raised **48** (a project made from a template has no Undo, because deleting a project sends its tasks to their assignees' Inboxes): Maciej picked **a, Open only** (15 Dec; decision entry (5) in `docs/decisions/design-system.md`, #1309). SN-9 and SN-10 building; SN-4 and SN-6 proposed.
- **Next:** the spec is Ready → `/s2 SN-1` and `SN-7` in parallel when he says go.
  Mail's call 149 can be answered from 6, 22, 33, 34.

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


**8 Dec additions (his words in other plans):** Calendar C37 ("Search at the bottom bar is global and always will
be. We have tabs inside it that can filter modules if needed. By default it should open filtering by calendar."),
C55 a ("/ follows the app"), C27 (make ⌘K "great for all kinds of potential links"), C10 a (the Event type is the
composer), C38 ("could change" with this work); Mail 32 a ("Yes, but as an offer…"), Mail 147 a, 149 and 168 (open,
waiting on this round); TX-9a welcome copy ("Press ⌘K to find anything, or ⌘N to add anything."); Chat's final plan
(open) proposes H for "put off" everywhere and ⌘N = New message. Built since 1 Dec: LC-3 (New and Search in the top
bar), TH-6 (⌘+ ⌘− ⌘0 zoom), AO-9 (hide a tab, numbers kept).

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
- **No rebinding exists.** No stored keymap, no UI. The only related setting is Mail's "show shortcut hints". *(Stale since MV4-12b: presets exist (`lib/hotkeys/preset.ts`, Settings → Keyboard with Mail v4 on); single-key rebinding still doesn't. The spec builds on the presets.)*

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

## 3. The proposed grammar (call 2 settled; pending 3, 6, 20)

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

## 5. Decisions (round 2, 8 Dec)

The record of every decision (round 2 text, 8 Dec), with his answers in his words. Since 14 Dec the page's shorter wording lives in `decisions/sheet.js`; the options and recommendations are the same. ★ = load-bearing.

### The grammar

Two verbs and one row of numbers. Answer these first: everything else hangs on them.

#### 2. What ⌘K alone searches (changed 8 Dec, settled)

One search for the whole app, opening on the module you're in.

**Settled.** Your Calendar C37 (29 Nov): “Search at the bottom bar is global and always will be. We have tabs inside it that can filter modules if needed. By default it should open filtering by calendar.” So ⌘K, the top bar's Search and `/` (your C55 a) all open the one search on the module you're in; on Home it searches everything; ⌘1 widens. This replaces Mail 49 a's “⌘K stays app-wide”.

Evidence: Apple does the same split inside Spotlight: ⌘1–⌘4 narrow it, and typing an app's name then Tab searches inside that app ([Apple guide](https://support.apple.com/guide/mac-help/spotlight-keyboard-shortcuts-mh26783/mac)).

#### 3. One bar or two (★)

⌘K and ⌘N could open one bar in two modes (Find and New) that you switch between without losing what you typed, or two separate surfaces as today.

- **a)** **One bar, two verbs.** ⌘K opens Find, ⌘N opens New. The other verb while it's open switches and keeps your words; the same verb again closes it.
- **b)** **Two surfaces** (Search and capture) that share the module row and numbers.

**Recommendation: a.** Search, then make it if it isn't there, is a daily job, and retyping is the friction people name. Separate search and command surfaces are a known anti-pattern (Retool and Superhuman both merged theirs).

Evidence: No product pairs ⌘K/⌘N on one bar; the closest are Akiflow (one bar, Enter makes a task) and Obsidian (Enter creates when nothing matches). [In-app research §0](research/competitors-in-app.md), [design §8b](research/design-patterns.md).

Maciej: a (9 Dec).

#### 1. The Home / everything key (★, changed 8 Dec)

You asked for ⌘~ as Home. ⌘` is the Mac's own “next window” key and apps can't take it over; on European Mac keyboards the key left of 1 is § and ` sits by the left Shift; ⌘0 is now zoom (TH-6).

- **a)** **Home stays ⌘1, and ⌘1 inside the bar means everything.** Nothing renumbers; works on every keyboard.
- **b)** **⌘` as well**, in Moduo Native only, if a check shows the app receives it.

**Recommendation: a.** Same grammar, no fight with the system. Spotlight also uses ⌘1 for its first category (Applications), so “1 = the first place” is familiar. You can bind ⌘` yourself once keys can change (16). Also tell me: is the key left of your 1 § or `?

Evidence: [Feasibility notes](research/references.md).

Maciej: a (9 Dec, decision page): "Feels like home shouldn't have a number, but I'm willing to pass this. It would be great if it could work like that, because I also wanted to allow people to hide/reorder modules." → Numbers follow the modules in your order; reordering in Settings renumbers them, Home stays first.

#### 8. Numbers when a tab is hidden (★, changed 8 Dec)

Onboarding's AO-9 (built) keeps a hidden tab's ⌘ number; Chat's CH4 said numbers follow the visible tabs. They conflict.

- **a)** **A hidden tab keeps its number**, as AO-9 built it. Numbers only move when your permissions change. The bar still lists the hidden module with its number.
- **b)** **Renumber the visible tabs**: ⌘3 is always the third tab you see.

**Recommendation: a.** The loudest launcher complaint is muscle memory broken under people (Slack's ⌘K change, Launchpad's removal). Hiding a tab shouldn't move every key after it.

Evidence: [Community P4](research/community.md).

Maciej: a (9 Dec): "Okay as long as we allow people to change that in settings later." → Module keys are changeable like any other (16).

#### 9. One module order everywhere

Search's type chips run Tasks, Notes, Contacts, Events, Chat, Email; the tabs run Home, Notes, Tasks, Calendar, Email, Contacts, Chat.

- **a)** **The bar's modules and its result groups follow the tab order**, with numbers.
- **b)** **Search keeps its own order.**

**Recommendation: a.** The number you press must sit where you see it. Amends search decisions Q2 and Q14.

Maciej: a (9 Dec).

#### 20. How the modules show inside the bar (★, changed 8 Dec)

You said “we have tabs inside it that can filter modules” (C37). Round 1b proposed hiding them behind a held ⌘.

- **a)** **A module token at the start of the line**; the numbered row appears only while you hold ⌘.
- **b)** **A row of module tabs under the line, always visible**, the current one marked; holding ⌘ shows their numbers in place. Like Spotlight, typing a module's name and pressing Tab also switches to it.

**Recommendation: b.** Your words describe visible tabs, and the research backs you: Apple's HIG says people won't know which tokens exist unless they're shown, and GitHub nearly deleted its palette because nobody found its features. Numbers appear on hold without moving anything (Spotlight reveals a result's path the same way).

Evidence: [Design §1, §5](research/design-patterns.md), [community P9](research/community.md).

Maciej: b (9 Dec): module tabs always visible, numbers shown while ⌘ is held, name + Tab switches.

#### 30. Same numbers in the island and system New

The dock plan's New field shows ⌘1 Task, ⌘2 Note, ⌘3 Event; the app uses Notes 2, Tasks 3, Calendar 4.

- **a)** **One numbering everywhere**: ⌘3 Task, ⌘2 Note, ⌘4 Event in the app, the island's New and New from any app.
- **b)** **The island keeps its own 1–3.**

**Recommendation: a.** The same key must make the same thing wherever you are.

Maciej: a (9 Dec).

### Search

What ⌘K, the top bar's Search and `/` find, and what you can do with a result.

#### 10. One search, a lens per module (★, changed 8 Dec)

C37 settled that results stay in the bar. Mail and Chat also have full search pages (Mail's with dates and has:pdf, Chat's with From and In).

- **a)** **Results always come up in the bar**, with the module's own filters when you're scoped to it. Mail and Chat add a last row, “See all in Mail”, that opens their full search page on the same query and the same engine.
- **b)** **In Mail and Chat, Search goes straight to their own search page**; the bar is for everything else.

**Recommendation: a.** One place to search, the same everywhere, with nowhere for two engines to disagree. People blame the app when “jump to” and “search” give different answers (Slack, Obsidian). The full page is one row away when you need to work through many results (triage Mail, read a long Chat history).

Evidence: [Community P11, L3](research/community.md).

Maciej: a (9 Dec).

#### 11. What the bar shows before you type

Before you type, the bar can show something useful or nothing.

- **a)** **What you're on first**: with an item open or selected, its actions, then its linked items, then Recent for this module, then places.
- **b)** **Recent, then commands**, as today.

**Recommendation: a.** Linear's ⌘K is about the selection, and links are Moduo's point. With nothing selected it's Recent first, as Notion and Superhuman do: never a blank list.

Evidence: [In-app §2.2, §2.14](research/competitors-in-app.md).

Maciej: a (9 Dec).

#### 12. Commands inside the bar

Typed `/` already means “run a command” in Moduo's editors and composers.

- **a)** `/` as the first character lists commands only; commands also appear under results. Every command row shows its key and finds old names (Mail 168: “archive” finds Done).
- **b)** **Commands only mixed into results.**

**Recommendation: a.** One prefix that means the same thing everywhere in Moduo; Spotlight also uses `/` inside its bar (for filters). No theme commands (themes decided).

Evidence: [Apple guide](https://support.apple.com/guide/mac-help/spotlight-keyboard-shortcuts-mh26783/mac), [in-app §0.2](research/competitors-in-app.md).

Maciej: a (14 Dec, decision page).

#### 13. Acting on a result without opening it (★, changed 8 Dec)

Three conventions exist for “show this result's actions”.

- **a)** **Tab**, as Spotlight in macOS 27 does. ↵ opens, ⌘↵ opens in the right panel, Esc goes back.
- **b)** **→**, as Alfred and Flow Launcher do.
- **c)** **⌘K again**, as Raycast does (then the same verb can't close the bar).

**Recommendation: a.** Apple's own guide: “select a result and press Tab” for Quick Actions. → is needed for moving in the text, and ⌘K again would break “the open verb closes”. Each action shows its own key, so the bar teaches it.

Evidence: [Apple guide](https://support.apple.com/guide/mac-help/find-what-you-need-with-spotlight-mchlp1008/mac), [launchers §2](research/competitors-launchers.md).

Maciej: a (14 Dec, decision page).

#### 21. What “here” means

Search and New can read “here” differently.

- **a)** **Search here = the whole module; New here = the exact place** you're looking at (project, folder, channel, selected day), shown as a destination you can change. On a scoped Home page (H6 b) here is the page's subject for both.
- **b)** **Search here = the exact place too** (only this project).

**Recommendation: a.** Search wants breadth and New wants precision; results from where you are rank first anyway.

Maciej: a (14 Dec, decision page).

#### 26. What Search can find

Half of searching is going somewhere, not finding an item.

- **a)** **Places and filters too**: views (Tasks › Upcoming, a Mail tab), Home pages by name, Settings sections; in Calendar a typed date goes to that day; `@ana` filters to things with Ana and becomes a chip.
- **b)** **Items and commands only** (today; search decision Q10).

**Recommendation: a.** People's top Spotlight complaint is a flat list that can't tell an app from a file; places as their own group fix the “go to” job. Typed filters turn into the same chips as clicked ones (Gmail).

Evidence: [Community P2, W1](research/community.md), [in-app §2.5](research/competitors-in-app.md).

Maciej: a (14 Dec, decision page).

#### 41. What `#` means (new 8 Dec)

Moduo's grammar says `#` is a tag. Slack and Discord users read it as a channel, Todoist users as a project, and Moduo has channels.

- **a)** **Tags only**, as the grammar says; channels are found by name.
- **b)** **Tags, and in Chat also channels**: in Chat's search and when writing a message, `#de` offers channels and tags together, and the chip says which.

**Recommendation: b.** The research calls `#` the most overloaded character there is; Slack habits are strong exactly where Moduo has channels. Showing the kind on the chip keeps one meaning per chip.

Evidence: [In-app §0.3](research/competitors-in-app.md).

Maciej: settled by Chat's call 33 (8 Dec): `#` is dropped before channel names, so `#` means tags only (option a).

#### 27. Reopening Search (changed 8 Dec)

Search could reopen fresh or with your last search.

- **a)** **Last search selected for two minutes**, then fresh.
- **b)** **Always fresh** (search decision Q16c).
- **c)** **Always fresh, and ↑ in the empty line brings back earlier searches**, as Spotlight does.

**Recommendation: c.** Keeps your Q16c and still saves “I closed it too soon” with one key everyone on a Mac already knows.

Evidence: [Apple guide](https://support.apple.com/guide/mac-help/spotlight-keyboard-shortcuts-mh26783/mac).

Maciej: c (14 Dec, decision page).

#### 36. The bar learns what you pick (new 8 Dec)

Raycast, LaunchBar and Spotlight rank what you chose for a query higher next time.

- **a)** **Yes, visibly and reversibly**: exact titles still come first; what you picked for “ac” rises; Settings has “Reset what the bar learned”.
- **b)** **Recency only**, no learning.

**Recommendation: a.** Title-first plus learning is what people love about Obsidian's switcher and miss in the new Spotlight. Rows never reorder while you're choosing.

Evidence: [Community L4, P2, W2](research/community.md).

Maciej: a (14 Dec, decision page).

#### 43. AI in the bar (new 8 Dec, settled)

**Settled.** Moduo has no built-in model (direction, 21 Oct): agents work through MCP. The research backs it: Notion and Raycast users are angry that AI pushed out plain search and came with upsells. The bar is keyword search, always.

### New

What ⌘N and the top bar's New make, where it goes, and how a typed sentence becomes a thing.

#### 4. Retire Quick capture (★, changed 8 Dec)

Its button already left (DI3, built). You said “remove it or drop its button, whichever is better”. Your welcome email now says “Press ⌘K to find anything, or ⌘N to add anything.”

- **a)** **Retire ⌘⇧K too.** ⌘N on Home, or ⌘N ⌘1 anywhere, does its job; “New in Inbox” stays a command you can give a key in Settings.
- **b)** **Keep ⌘⇧K as a key** for a task in your Inbox from anywhere, with no button.
- **c)** **Keep it as today.**

**Recommendation: a.** One door per job, and your own email copy already promises it. Overturns DF-20 (a), tasks-v3 call 90's key, Mail 49 a's three buttons and the old onboarding copy; the Getting started card reads the key from the registry either way.

Maciej: a (14 Dec, decision page).

#### 5. What New makes when you're not in a module

⌘N on an unscoped Home page, or ⌘N ⌘1 anywhere.

- **a)** **A task in your Inbox**, with the type chip on top; if the words hold a time and a person, a quiet “Make it an event ⌘4” appears.
- **b)** **Guess the type from the words.**
- **c)** **A list of types to pick from first.**

**Recommendation: a.** A known default beats a guess, and your tasks-v3 90b chose “one way per job” (typed words don't switch the type). The suggestion never acts on its own.

Maciej: a (14 Dec, decision page).

#### 6. ⌘N in each module (★, changed 8 Dec)

Today ⌘N means something different per module (Calendar's composer, Mail's composer, Chat's new conversation). Notes' open N11 proposes the editor with no bar.

- **a)** **Always the bar, on this module's type**, in the place you're looking at. Note and Email are written in their own editors, so ⌘N ↵ opens a blank one there (one extra key); typing a title first works too. Calendar's Event body in the bar is its composer (your C10 a).
- **b)** **Each module keeps its own ⌘N**; the bar is only for ⌘N plus a number.
- **c)** **Tap or hold.** Tap ⌘N: here at once (Notes opens the editor). Keep ⌘ held a moment: the numbers show; pick one while holding.

**Recommendation: a.** The research is clear that power users want the same key to do the same thing every time; (a) is the only option where ⌘N always opens the same bar. (c) saves one key but makes the result depend on how long you hold; feel it in the prototype (scene 12) before choosing it.

Evidence: [Community L2, P4](research/community.md).

Maciej: a (14 Dec, decision page): "a, but the surface below the unified and repeatable top part (with different things we can add) should probably be different for each module." → The top part (line, type, pills, where it lands) is the same everywhere; what sits under it is each module's own. Drawn per module in the spec frames.

#### 7. Retire ⌘⇧N “new note”

⌘N ⌘2 makes a note from anywhere.

- **a)** **Retire it.**
- **b)** **Keep it** for the most common non-task create.

**Recommendation: a.** It's ⌘N ⌘2 with a different key, and browsers keep ⌘⇧N anyway. You can bind it back in Settings.

Maciej: a (14 Dec, decision page).

#### 22. From search to New in one key (★)

You searched for something that isn't there.

- **a)** **The last row is always “New task ‘…’”** (the module's main type). ↵ on it, or ⌘N, takes your words into New; `⇧↵` makes it at once without opening New.
- **b)** **Only when nothing matches.**
- **c)** **Never**; use ⌘N.

**Recommendation: a.** Search first, then make, also stops duplicates. Obsidian's ⇧↵ (“create even if something similar exists”) is the most-loved version of this.

Evidence: [In-app §2.1](research/competitors-in-app.md).

Maciej: a (14 Dec, decision page).

#### 23. Several kinds of thing in one module

Tasks has tasks and projects, Contacts people and companies, Chat messages and channels, Calendar events and booking links.

- **a)** **The module's number picks its main type; pressing it again gives the second**: Task → Project, Person → Company, Message → Channel, Event → Booking link.
- **b)** Other types through `/project` and similar.
- **c)** **Only main types in the bar**; others from their module.

**Recommendation: a.** One rule, nothing to remember, and it respects 90b (typing doesn't switch types). Linear's in-composer team picker is the nearest precedent.

Maciej: a (14 Dec, decision page).

#### 24. Enter in New

Tasks 91 decided ↵ creates and ⌘↵ creates more.

- **a)** **91 everywhere**: ↵ adds and closes, ⌘↵ adds and keeps the bar for the next one (project and tags carry over), ⇧↵ adds a description line; the toast's Open opens it.
- **b)** **⌘↵ adds and opens**; “keep going” becomes a toggle.

**Recommendation: a.** Already decided for Tasks and in code; Linear carries the same fields over on “create more”.

Maciej: a (14 Dec, decision page).

#### 25. Duplicate guard

Making a person, company, project or channel that already exists.

- **a)** **Existing matches show under the line** for people, companies, projects and channels; ↓ ↵ opens one instead. Never for tasks, events, notes, messages.
- **b)** **Never.**
- **c)** **For every type.**

**Recommendation: a.** Contacts duplicates are a classic CRM mess; repeated tasks are normal.

Maciej: a (14 Dec, decision page).

#### 33. Linking what you make to what's open (changed 8 Dec)

Mail 32 a, your words: “Yes, but as an offer. Better to make the user click once than automatically link something unrelated.” Tasks 93 (an agent's choice) links by default.

- **a)** **Linked by default**, with an ×.
- **b)** **Offered as one click**: a quiet “Link to: Brief for the relaunch” under the line; it links only if you take it. Actions that say “from this” (Make a task from this email) always link.

**Recommendation: b.** Your Mail 32 a, applied everywhere; Tasks 93 was an agent's choice, so yours wins. Explicit “from this” actions stay linked because you asked for the link.

Maciej: b (14 Dec, decision page).

#### 34. Linking anything through the bar (★, new 8 Dec)

Your Calendar C27 note: “Maybe we should work on the cmd+k popup to make it great for all kinds of potential links, not force something unique here?” Today Mail (`L`), Calendar (`L`), Tasks and Notes each have their own link picker.

- **a)** **One picker for every link**: Link to… anywhere (each module's `L`, a result's Tab actions, a drop on the right panel) opens the bar in a Link mode titled “Link Reply to Anna to…”; search anything, ↵ links, ⌘↵ links and stays for the next.
- **b)** **Keep each module's picker.**

**Recommendation: a.** Connections are the product; one way to make one, the same search, the same keys. No product does this well, which makes it Moduo's own.

Evidence: Prototype scene 15.

Maciej: a (14 Dec, decision page): "A works well, but I still want to keep the conventional methods of linking." → Link mode is added; each module's existing ways of linking stay as they are.

#### 37. Polish and English dates together (new 8 Dec)

No product checked parses Polish and English in the same sentence. Todoist reads Polish only when the whole app is set to Polish; Things, Fantastical and chrono-node have no Polish.

- **a)** **Both, always, 24-hour first**: jutro/tomorrow, pt/fri, “w piątek”, “do piątku”, “o 15”, 1530, 25.12. (next one), “za 3 dni”; a bare time means its next occurrence; after midnight “tomorrow” means the coming day.
- **b)** **Follow the app language** (Todoist).
- **c)** **English only for alpha.**

**Recommendation: a.** It's what your first users type, it's a real edge over every competitor, and the parse is shown before ↵ (38) so a wrong guess costs one key.

Evidence: [In-app §3.8](research/competitors-in-app.md), [community P7](research/community.md).

Maciej: a (14 Dec, decision page).

#### 38. Undoing a parse, and text from elsewhere (new 8 Dec)

Parsers eat title words (“electric bill is due tomorrow” became “electric bill is”).

- **a)** **Every recognised part is a pill you can undo** (click it, or ⌫ right after it, and the words come back as text); quotes keep words literal; text that came from an email, message or the clipboard is never parsed unless you accept a suggestion.
- **b)** **Parse everything, edit fields afterwards.**

**Recommendation: a.** Todoist's click-to-unparse, Fantastical's quotes and Akiflow's Esc are the escapes users rely on; parsing pasted Slack text was a top Todoist complaint.

Evidence: [Community P7](research/community.md).

Maciej: a (14 Dec, decision page).

### How it feels

Where the bar sits, how it opens, what it shows before you type, how it teaches.

#### 19. Where the bar opens (★)

New and Search now sit at the top right (DI3).

- **a)** **Top centre**, 640 wide, its top edge fixed so the line you type in never moves; the same place and width for Search and New.
- **b)** **Dropping from the top bar's buttons.**
- **c)** **The middle of the window.**

**Recommendation: a.** The norm (VS Code caps at 600, cmdk at 640); the list grows downward only. The buttons are one way in; the keys are the main one.

Evidence: [Design §0, §2](research/design-patterns.md).

Maciej: a (14 Dec, decision page).

#### 39. How it opens (new 8 Dec)

The 1b prototype faded and scaled in over 110 ms.

- **a)** **No opening animation**: it's there on the next frame, already drawn; the highlight moves instantly; it closes with a quick fade.
- **b)** **A short fade and scale** (under 120 ms).

**Recommendation: a.** Designers who build these (Rauno Freiberg, Emil Kowalski) found any entrance animation on a surface opened hundreds of times a day feels slow within days; Raycast has none and keeps its window ready. Speed is the first thing users judge.

Evidence: [Design §3](research/design-patterns.md), [community L1, L2, P1](research/community.md).

Maciej: a (14 Dec, decision page).

#### 40. Compact until you type? (new 8 Dec)

Raycast and Windows' Command Palette can open as just the input and grow once you type.

- **a)** **Open with content**: the module tabs, then what you're on and Recent (11).
- **b)** **Open as just the line and tabs**; results appear when you type or press ↓.

**Recommendation: a.** Recent and the selection's actions are most of the value before typing, and the bar is never blank (design rule 16). (b) is quieter; it could be a Settings choice later.

Maciej: a (14 Dec, decision page).

#### 28. Teaching the keys (changed 8 Dec)

Tab for actions has no precedent in in-app palettes, and people don't find features they can't see (GitHub nearly removed its palette for low use).

- **a)** **No hint line**; keys only on rows and in tooltips.
- **b)** **A hint line always**, like Raycast's action bar.
- **c)** **A quiet hint line until you've used each key a few times**, then it goes; Settings → Keyboard keeps it on (Mail's “show shortcut hints”, made app-wide).

**Recommendation: c.** Quiet by default for you, but the first weeks teach Tab, ⌘↵ and ⌘N. Spotlight teaches quick keys the same way (suggested after one use).

Evidence: [Community L6, P9](research/community.md).

Maciej: b (14 Dec, decision page): "Always works for me, I don't think I want to manage the \"until learned\" version. Should have a setting in options if someone wants to turn it off, visible by default." → Hint line always on; Settings → Keyboard has a switch to hide it.

#### 17. Where the New and Search buttons live (settled)

**Settled.** DI3 (built, LC-3): the top bar's right group, New first, then Search.

### Keys and your own setup

Changing keys, presets, the shortcut sheet, one action list, the web.

#### 16. Which keys people can change (★, changed 8 Dec)

Mail 21 a chose presets, with single keys “a later, app-wide settings project”. Settings v2's brief includes editable shortcuts.

- **a)** **Presets plus any single key**, app-wide, in Settings → Keyboard, with conflicts shown. Fixed: Esc, ↵, the Mac's menu keys, zoom, text formatting inside editors. Changing a module's key changes it inside the bar too.
- **b)** **Presets only.**
- **c)** **Single keys only.**

**Recommendation: a.** Rebinding is a top request from keyboard people (and Spotlight users ask Apple for exactly this); presets bring Superhuman, Spark and Apple Mail habits along.

Evidence: [Community W1, W5](research/community.md).

Maciej: a (14 Dec, decision page).

#### 42. ⌘K inside text (new 8 Dec)

In Notes, Mail's composer and Chat's composer, ⌘K with words selected adds a link, as everywhere on the Mac.

- **a)** **With words selected, the first ⌘K adds a link; a second ⌘K opens Search** (Superhuman's fix). With nothing selected, ⌘K is Search.
- **b)** **⌘K is always Search**; links move to another key.

**Recommendation: a.** Keeps a habit every writer has, without losing Search.

Maciej: a (14 Dec, decision page).

#### 31. One action list per kind of item

The same action has different keys in different modules: Snooze is S in Mail, H in Tasks' Inbox and Chat's Catch up.

- **a)** **Each action is defined once per kind of item**, one name, one key, used by right-click menus, mode rows, the bar and native menus. Snooze becomes **H**.
- **b)** **Keep per-module lists.**

**Recommendation: a.** Superhuman, Mail's keyboard benchmark, uses H (“Remind me”); Chat's final plan proposes the same. Mail's Moduo preset would move from S to H, and its Superhuman preset would use H too.

Maciej: Snooze = H settled by Chat's call 27 (8 Dec, built in Mail #1168). One action list per kind of item: a (14 Dec).

#### 18. The `?` shortcut sheet

Today it's partly hand-written.

- **a)** **It lists your keys as they are** (preset and changes), grouped as Settings groups them, with “Change in Settings → Keyboard”.
- **b)** **Unchanged.**

**Recommendation: a.** One source, never wrong; your Mail 21 a asked for the link.

Maciej: a (14 Dec, decision page).

#### 14. The web build's keys (changed 8 Dec)

Browsers keep ⌘N; ⌘1–⌘9 are probably theirs too. Mail 59 b hides New on the web.

- **a)** **Desktop first**: the web gets ⌥N for New and ⌥1–7 inside the bar, clicks elsewhere. I settle the exact keys after a one-minute test in Chrome and Safari.
- **b)** **Full keyboard parity on the web** with a second set.

**Recommendation: a.** Moduo is desktop-first; a second key set is more to learn. No ⌥ + letter shortcuts while typing (they type Polish letters).

Maciej: a (14 Dec, decision page).

### Moduo Native and other apps

The Mac app's menus, keys that work from any app, Spotlight and Raycast.

#### 29. Moduo Native's menu bar

A Mac app is expected to list its commands in menus.

- **a)** **The menus carry the grammar**: File › New ▸ each type with its key; Edit › Search ⌘K; Go › Home ⌘1 … Chat ⌘7; each module's actions under its own menu. The Help menu's search then finds every command.
- **b)** **Minimal menus**, as today.

**Recommendation: a.** Never the only path: the bar is an accelerator, and menus are how Mac people discover keys. Mike's shell; one key table feeds both.

Maciej: a (14 Dec, decision page).

#### 32. Keys that work from any app (changed 8 Dec)

Settled: New from any app exists, without autofill (DI11 b), in Moduo Native (DI38). Taken elsewhere: ⌘Space, ⌥Space, ⌃Space (input languages), ⌃⌥Space (Things, OmniFocus), ⌃⌥K and ⌃⌥I (Rectangle).

- **a)** **On from the start**: ⌃⌥N New, ⌃⌥S Search, ⌃⌥M the island; Moduo warns if another app already holds one.
- **b)** **Offered, not on**: Getting started and Settings offer the same three keys with a conflict check; off until you accept.
- **c)** **⌃Space or ⌥Space for New**.

**Recommendation: b.** A key that works from any app takes it away from every other app, so people should choose it; launchers that grabbed common keys drew conflicts. Mac only: on Windows ⌃⌥+letter types Polish letters, so Windows will need other keys.

Evidence: [Launchers §8](research/competitors-launchers.md), [community P8](research/community.md).

Maciej: b (14 Dec, decision page).

#### 35. Spotlight and Raycast (new 8 Dec)

Spotlight now runs other apps' actions inline (App Intents) and searches inside them; every serious Raycast productivity extension ships search, create and quick add.

- **a)** **Feed them**: Moduo Native gives Spotlight New task, note, event and message actions, an Open action, and indexes your items so ⌘Space finds Moduo things; a Raycast extension on Moduo's MCP comes after alpha.
- **b)** **Spotlight only.**
- **c)** **Neither**: Moduo's own keys only.

**Recommendation: a.** People already live in ⌘Space and Raycast; meeting them there brings Moduo to them (the “Goodbye Raycast” thread's real value was acting on Linear and Notion without opening them). Built with Mike's native port; nothing for web alpha.

Evidence: [Launchers §1, §2, §11](research/competitors-launchers.md).

Maciej: a (14 Dec, decision page).

#### 15. New from any app (settled)

**Settled.** DI11 b (yes, without autofill) and DI38 (built in Moduo Native). Its keys are call 32.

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
- **Esc** closes the bar in one press (Mail v4 chose the same for its search), except inside a result's actions, where it
  goes back to the results first; New keeps its draft; focus goes back where it was.
- **View-only modules** show in Create greyed, with "View only in Calendar"; Find still works.
- **Speed contract (from the design research):** the bar is mounted once and revealed (no rebuild per open); keys
  typed before it draws go into the line; rows select on pointer move, not pointer enter; the highlighted row never
  moves when late results arrive (they go below it); the busy line shows only after 800 ms; exact titles rank first.
- **No ⌥ + letter keys anywhere in the bar** (they type Polish letters); keys are ignored while an input method is
  composing.
- **Screen readers:** combobox and listbox, a result count announced after a pause, tested with VoiceOver in the
  desktop app's WebKit (known bugs there), focus returned on close.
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

`prototypes/round-1b.html`, published at https://claude.ai/artifact/RZpNKqYbSDuAHjZxxiBN2t (updated 8 Dec). Decision page:
https://claude.ai/artifact/3w6c2kg1sbNP6HaxgX5miu. Seventeen scenes (each
names its calls) and switches for calls 6, 19, 20, 22 and 28, the three surfaces, offline, view-only Calendar and a
hidden Contacts tab. Keys work in it; ⌃ stands for ⌘ where the browser keeps ⌘.
