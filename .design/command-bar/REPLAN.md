# ⌘K and ⌘N rethink: REPLAN

## Status (re-entry point)

- **Round:** 1, discovery and research done 2026-11-29. Round-1 calls 1–18 sent to Maciej, none answered yet.
- **Branch:** `t/maciej/command-bar-replan`, cut from `origin/maciej` (e566e71ef). The inventory below was read on
  `develop` 00bea2e90; every shortcut file is identical on both refs (checked: hotkeys, shortcuts, bottom bar,
  capture shell, palette, capture registry, palette search, keys sheets; `app-chrome.tsx` and `lib.rs` differ only
  in the top-bar logo and Tauri integration commands).
- **Next:** record his answers under each call → round 2 with an Artifact prototype (the bar in Find and Create,
  every scope, empty and typing states, full 3×3 shell with the bottom bar) → spec → build blocks.
- **Mini-project seams:** #2 dock wants two system-wide keys reserved (call 15), #1 Settings edits shortcuts (data shape in §4), #7 nav layout owns tab order and so the
  numbers (call 8), #8 Home is the Home/all key's target (call 1, 5).
- **Research:** [research/references.md](research/references.md). No prototype yet.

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
| ⌘1–7 | Go to the Nth **visible** tab: Home 1, Notes 2, Tasks 3, Calendar 4, Email 5, Contacts 6, Chat 7. Positional, so numbers shift when a module is hidden by permissions. |
| ⌘, ⌘⇧W ⌘/ ? | Settings, workspace switcher, notifications, shortcut sheet. |
| ⌥1–9 | Right-panel views (`panel.view`); Mail uses ⌥0 to toggle its panel. |

**Bottom bar centre** (`global-bottom-bar.tsx`, design-system call 96): Search · Quick capture · New, icon-only.
Search first asks the module (Chat claims it for Chat's Search, CV-19), else opens ⌘K.

**Module searches:** Tasks `/` filters its list in place, Mail `/` opens ⌘K on the Email chip (MR-13), Chat has a
Search view, Calendar `/` finds a task in Plan, Contacts ⌘F.

**Desktop (Tauri):** the macOS menu has one custom accelerator, ⌘Q (Quit, with a confirm); everything else is
predefined OS items (⌘H, ⌘M, ⌘W, Edit ⌘Z ⌘X ⌘C ⌘V ⌘A, fullscreen). No zoom item. No system-wide hotkey: Moduo
can't be reached from another app by a key.

**Decisions this rethink touches (by number):** DF-20 (⌘⇧K added as the write sibling of ⌘K, ⌘N untouched),
tasks-v3 calls 90, 90a, 90b (⌘⇧K files to Inbox; one capture for every module; ⌘1–7 switch type), DF-16
(per-module ⌘N), design-system call 96 (bottom bar), global-search Q2 (group order), Q4 (actions below results),
Q10 (no query language: "chips do the filtering"), Q14/Q15 (chips, Tab), CV-19 (Chat claims the bottom-bar
Search), the keymap collision rule "⌘0 never bound" (`.design/tasks-v3/research/keymap.md`, listed with the
browser keys ⌘W ⌘Q ⌘H ⌘M, no reason given beyond not fighting the browser).

## 2. Diagnosis

1. **The grammar is already half built, in the wrong place.** "Verb, then a number picks the module" exists only
   inside Quick capture (⌘⇧K ⌘3). ⌘K has no number; it uses Tab chips in a different order from the tabs. ⌘N
   has neither.
2. **Three create doors.** ⌘N (here), ⌘⇧K (Inbox), ⌘⇧N (note), plus the Home widget. Same job, four keys.
3. **Search has two homes.** ⌘K is global, but Chat, Mail, Tasks and Calendar each have a search of their own,
   and the bottom bar's one Search button means different things per module.
4. **⌘K is search only.** It can't act on what you have selected (Linear, Raycast), doesn't show an item's
   linked items, and doesn't teach keys (Superhuman).
5. **Keys can't be changed,** and the help sheet partly lies by hand: two lists must be kept in step.

## 3. The proposed grammar (pending calls)

Two verbs, one noun row, the same in both:

| Press | Find (⌘K) | Create (⌘N) |
|---|---|---|
| verb alone | search **here** (the module you're in; on Home: everything) | new item **here** (this module's type) |
| verb, then ⌘2–7 | search that module | new item of that module |
| verb, then the Home/all key | search everything | quick capture: Task → Inbox (call 5) |
| ⌘K ↔ ⌘N while open | switches verb, keeps what you typed | |
| no verb, ⌘2–7 / Home key | go to that module / Home | |

The bar opens **at once** on the verb; the number only narrows it while it's open, so nothing waits for a
second key (unlike VS Code's ⌘K chords). The scope row shows each module's number, so the grammar is visible.

## 4. Shortcut registry: the shape Settings (#1) edits (agent's choice, technical)

One registry stays the single source: the hand list `SHORTCUTS` and the hand-written sheet rows go; the `?`
sheet, the bar's command rows and Settings all read the registry.

```ts
type CommandId = string;            // stable forever: "bar.find", "bar.create", "module.go:tasks", "email.archive"
type KeySpec =                       // TanStack format, platform-neutral ("Mod+Shift+K")
  | Hotkey | { key: Hotkey; only: "mac" | "other" } | readonly [Hotkey, Hotkey];   // last = g-then-i chord

type CommandDef = {
  id: CommandId;
  label: string;                     // "Search", "Go to Tasks"
  group: "General" | "Bar" | ModuleId; // Settings' section headings
  scope: HotkeyScope;                // where it fires (global, a module, panel, modal, bar)
  defaultKeys: KeySpec[] | ((ctx: { visibleModules: ModuleId[] }) => KeySpec[]); // module.go:* is positional
  rebindable: boolean;               // false: Esc, ↵, OS menu keys, in-editor text keys
  inInputs?: boolean;
  overrides?: boolean;
  inBar?: { keywords?: string[]; icon?: IconName }; // listed as a command row in ⌘K
};

// Per person, synced: user_preferences.keymap (jsonb), mirrored to localStorage for instant boot.
type KeymapOverrides = {
  version: 1;
  bindings: Record<CommandId, KeySpec[]>; // only what the person changed; [] = unbound; absent = default
};
```

What Settings gets as functions: `effectiveKeymap(overrides, ctx)`, `conflictsFor(id, keys)` (reuses
`findDuplicateBindings` and `findUndeclaredShadows` over the effective map), `reservedKeys(platform)` (⌘Q ⌘W ⌘H
⌘M ⌘, Edit keys, browser-kept keys on web), `setBinding`, `resetBinding(id | "all")`, and a per-row `source`
(default / yours). The verbs compose with module keys automatically: rebinding `module.go:tasks` to ⌘T makes
⌘K ⌘T search Tasks and ⌘N ⌘T create a task, so there is nothing per-verb to edit.

- Why overrides only: new defaults reach everyone who didn't change that key (VS Code's model).
- Rejected: storing the whole keymap per person, which freezes old defaults and makes migrations painful.
- Rejected: per-workspace keymaps; keys belong to the person's hands, not the workspace.

## 5. Round-1 calls

★ marks the load-bearing ones. Each records Maciej's answer underneath, in his words, once given.

### ★1. The Home / "all" key

You asked for ⌘~ as Home and ⌘K ⌘~ as "search all". The catch: ⌘` is the macOS system key for "next window of
this app" (apps report they can't take it over), a browser keeps it, and on European ISO Mac keyboards the key
left of 1 is `§`, with `` ` `` down by the left Shift; on French layouts ⌘` just types the character. ⌘~ is ⌘⇧`,
the same key plus Shift.
- **a) Keep Home on ⌘1, and ⌘1 inside the bar means "all".** No renumbering, works on every keyboard. Home is
  already the "all modules" page, so "1 = all" reads naturally. Modules stay ⌘2–7.
- **b) Home on ⌘0, modules move to ⌘1–6.** Modules start at 1; ⌘0 is free in the desktop app (no zoom menu) and
  usually overridable on the web (browser "actual size"). Overturns the "⌘0 never bound" keymap rule; every
  module's number changes once.
- **c) ⌘` as you asked,** desktop only, if a spike shows Tauri receives it; still needs (a) or (b) as the default
  for the web and ISO keyboards. Can be added later as your own binding either way (call 16).
- **Recommendation: a.** Same grammar, zero breakage, no system fight. Also tell me: which key sits left of 1 on
  your keyboard, `§` or `` ` ``?

### ★2. What ⌘K alone searches

- **a) Here first.** ⌘K opens scoped to the module you're in (on Home: everything); a number switches, the
  Home/all key widens. When "here" finds nothing, one row offers "Search everything". Matches your "⌘K ⌘~ =
  all", which implies ⌘K alone isn't all.
- **b) Everything first** (today), a number narrows.
- **Recommendation: a.** Most searches are about the module you're in, and it lets the bar replace the module
  searches (call 10). Risk: someone in Tasks looking for a note sees tasks first; the "Search everything" row and
  ⌘1 cover it.

### ★3. One bar or two

- **a) One bar, two verbs.** ⌘K opens it in Find, ⌘N in Create; pressing the other verb while it's open switches,
  and what you typed stays ("acme invoice": nothing found → ⌘N → it becomes the new task's title). The scope row
  is shared.
- **b) Two surfaces** (search palette and capture, as today) that share the scope row and numbers.
- **Recommendation: a.** One place to learn, and search-then-create without retyping is the step Linear and
  Raycast make easy.

### ★4. Retire Quick capture

- **a) Retire ⌘⇧K and the bottom-bar button.** ⌘N ⌘1 (or ⌘N on Home) does its job (call 5). The bottom bar keeps
  Search and New.
- **b) Retire the button, keep ⌘⇧K as a quiet alias** of "create in all" (removable in Settings).
- **c) Keep both** as today.
- **Recommendation: a.** Overturns DF-20 (a), call 90's "⌘⇧K always files to Inbox" key (the Inbox default
  survives as call 5) and design-system call 96's three buttons. One door per job.

### 5. What "create in all" makes (⌘N then the Home/all key, or ⌘N on Home)

- **a) A task in your Inbox** (Quick capture's job today), with the type chip on top so ⌘2–7 still switch.
- **b) Guess the type from the words** ("lunch with Ana fri 1pm" → event, a line starting with a name →
  message), with the guess shown on the type chip and one key to change it. No AI: rules only.
- **c) A short type list** to pick from first.
- **Recommendation: a** now; (b) only after dogfooding shows people mis-file. A wrong guess is worse than a known
  default.

### ★6. What ⌘N "here" does in each module

- **a) Always the bar in Create, on this module's type.** Types that are written inline (task, event, contact,
  message) are created in the bar; types that need their own editor (note, email) open that editor directly,
  whether you pressed ⌘N in Notes or ⌘N ⌘2 from Tasks. So ⌘N ⌘2 always gives the same new note.
- **b) Keep each module's own ⌘N** (today: Calendar's composer, Chat's new conversation…), and use the bar only
  for ⌘N plus a number.
- **Recommendation: a.** One behaviour per type wherever you start. Changes Calendar (⌘N opens the bar's event
  body instead of focusing the Calendar composer) and Home (no more focusing the widget). Email gets a create
  type for the first time (opens compose).

### 7. Retire ⌘⇧N "new note"

- **a) Retire it;** ⌘N ⌘2 replaces it (frees ⌘⇧N, which browsers keep anyway).
- **b) Keep it** as a shortcut for the most common create.
- **Recommendation: a.** It's the grammar's ⌘N ⌘2 with a different key; Settings can bind it back.

### ★8. Numbers follow the tabs, or each module keeps its own

- **a) Follow the visible tabs** (today): ⌘3 is the third tab you see. Hiding or reordering tabs (#7's nav layout)
  moves numbers.
- **b) Fixed per module:** Tasks is always ⌘3, with gaps when a module is hidden.
- **Recommendation: a,** like browser tabs and Arc, and the scope row always shows the current numbers. Pinning a
  module to a key of your own is a Settings rebind (call 16). Seam: #7 decides tab order; the numbers follow it.

### 9. One module order everywhere

The search chips run Tasks, Notes, Contacts, Events, Chat, Email (Q2, Q14); the tabs run Home, Notes, Tasks,
Calendar, Email, Contacts, Chat.
- **a) The bar's scope row and result groups follow the tab order,** with numbers.
- **b) Keep search's own order.**
- **Recommendation: a.** The number you press must sit where you see it. Amends Q2 and Q14.

### ★10. Module searches and the bottom bar's Search

- **a) The bar is the search.** The bottom bar's Search always opens ⌘K here; Mail's `/` already does. Chat's
  Search view stays as the full-page "See all in Chat" reached from the bar, and Chat stops claiming the button
  (CV-19). `/` keeps its in-place list filter where a module has one (Tasks, Contacts, Calendar's Plan).
- **b) Keep module searches as they are.**
- **Recommendation: a.** "One search: the bottom bar's" becomes literally true, and the filter-the-list `/` stays
  because filtering what you see isn't searching.

### 11. What the bar shows before you type

- **a) What you're on first:** with an item open or selected, its actions (Done, Snooze, Link, Copy link…), then
  its linked items, then Recent for the scope, then commands.
- **b) Recent, then commands** (today).
- **Recommendation: a.** Linear's ⌘K is about the selection; Moduo's links are its point, so they belong up top.
  With nothing selected it is the same as today.

### 12. Commands inside the bar

- **a) Typing `/` first lists commands only,** matching the app's `@ # /` grammar where `/` runs commands;
  commands still appear under results without it (Q4). Every command row shows its key, so the bar teaches the
  keyboard (Superhuman).
- **b) Commands only mixed into results** (today).
- **Recommendation: a.** Amends Q10's "no query language" by one prefix that already means "command" everywhere
  else in Moduo.

### 13. Acting on a result without opening it

- **a) Tab opens the highlighted result's actions** (open in the panel, open full page, copy link, link to what's
  open, mark done…), Esc goes back. Scope moves to numbers, so Tab is free (Q14's chip-hopping retires).
- **b) No result actions;** ↵ opens, nothing else.
- **Recommendation: a.** It's Raycast's action panel, and "link this to what I'm looking at" is a two-key job.

### 14. The web build's keys

Browsers keep ⌘N (new window) and likely ⌘1–9 (tabs); ⌥1–9 are taken by the right panel.
- **a) Desktop first:** the web gets the grammar where the browser lets it (⌥N for create, as today) and clicks on
  the scope row elsewhere. I settle the exact web stand-ins after a one-minute manual test in Chrome and Safari.
- **b) Full keyboard parity on the web** with a second set of keys.
- **Recommendation: a.** Moduo is desktop-first; a second key set doubles what people have to learn.

### 15. Capture from outside Moduo (later)

Things' best feature is a system-wide key (⌃Space) that opens capture over any app. Moduo can't do that today.
- **a) Plan it as a later desktop block:** a system-wide key opens the bar in Create over whatever you're in.
- **b) Not planned.**
- **Recommendation: a,** as a separate block after the bar ships. It's the part of "quick capture" ⌘N can't
  replace.
  #2 (dock/island) asks for the same system-wide key plus one for its island; both go in the registry as
  rebindable, system-scoped entries (`scope: "system"`), with defaults set when that block is planned.

### 16. Which keys people can change

- **a) Every command in the registry,** except Esc, ↵, the OS menu keys (⌘Q ⌘W ⌘H ⌘M ⌘, Edit keys) and the
  text-formatting keys inside editors. Verbs and module keys included; the grammar follows the change.
- **b) Only global and bar keys.**
- **c) Everything, editor keys too.**
- **Recommendation: a.** Covers what people actually rebind; editor keys collide with text conventions and would
  need a second system. Settings (#1) draws the editor.

### 17. The bottom bar's centre after this

- **a) Search and New,** two icon-only buttons (name and key in the tooltip), opening the bar in Find or Create here.
- **b) One button** that opens the bar.
- **Recommendation: a.** Keeps call 96's one-button-per-verb pattern; only the middle button goes (call 4).

### 18. Shortcut sheet (`?`)

- **a) The `?` sheet lists your effective keys** (including your changes), grouped as Settings groups them, with
  a link "Change keys" into Settings.
- **b) Unchanged.**
- **Recommendation: a.** One source, no drift (CV22-7: list only keys that are bound).

## 6. Agent's choices (technical, revisitable)

- **Registry model:** §4. Overrides in `user_preferences.keymap`, mirrored to localStorage. Rejected: a new table.
- **"Bar" is a hotkey scope** (`bar`, parent `global`) holding the scope keys and verb switching, replacing the
  capture's `modal` digit claim. Rejected: timed chords, which would delay every ⌘K.
- **Find and Create share one component** with two bodies: results (today's palette logic) and the capture
  registry's type bodies (today's capture shell). Rejected: rewriting either body.
