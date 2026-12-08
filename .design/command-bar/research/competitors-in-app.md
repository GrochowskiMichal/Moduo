# Competitors: in-app command bars, search and quick create

Research lane for the Moduo command bar (⌘K search/act, ⌘N new/create). Compiled 2026-12-08.

**Evidence tags** (on every non-obvious claim):
- **[P]** a primary page (official help, docs or changelog) was fetched and read.
- **[S]** an official page, read only through a search-result summary.
- **[3]** a third-party source (blog, cheat sheet, forum, review).
- **[U]** unverified: from recall, or the sources disagreed or were garbled. Check before relying on it.

All wording is paraphrased. Short example inputs are given in quotes.

---

## 0. What this means for the proposed grammar (summary)

The proposal: ⌘K or ⌘N, then ⌘1–7 picks the module, "here" first, `/` lists commands, `@person` and `#tag` filter, Tab shows actions, and create parses a sentence into pills. Each point is checked against the field below.

1. **Search and create in one surface is rare, and it is never two equal modes.** The products that come closest are Akiflow (one bar: Enter makes a task, the "New Event" row makes an event) [P], Obsidian's quick switcher (Enter creates when nothing matches, Shift+Enter forces a create) [S], Capacities (type an object type's name in the palette to create one) [S], ClickUp (type "create" in the AI Command Bar) [S] and Amie (⌘K takes a to-do typed as a sentence) [S]. Everyone else splits them: Linear (`C` or ⌘K vs `/`), Todoist (`Q` vs ⌘K), Slack (⌘N vs ⌘K/⌘G), Things (⌃Space vs Type Travel), Jira (`c` vs `/`). **I found no precedent for a ⌘K/⌘N pair that shares one bar but opens in different modes.** It is defensible, because the split keys match everyone's muscle memory, but each mode needs a visible way across to the other.
2. **`/` for commands is split by surface.** In editors and composers, `/` usually opens a command or insert menu (ClickUp [S], Craft [S], Teams compose box [S]), and among search bars the Teams command box also uses it to list commands [S]. In search bars and parsers it usually means something else: search in Linear [S], Superhuman [S] and Jira [S], files/repos in GitHub [P], a section in Todoist Quick Add [P], a calendar in Fantastical [P]. Akiflow uses `//` for a description [P]. GitHub's command prefix is `>` [P], and VS Code's is too [U]. In ⌘N, a `/` inside the sentence will be read by Todoist and Fantastical users as a target (section or calendar).
3. **`#` is the most overloaded prefix in the field.** It means project in Todoist [P] and Akiflow [P], issue/PR in GitHub [P], text channel in Discord [P] and Slack, supertag in Tana [S], and workspace symbol in VS Code [U]. **Moduo has Chat channels**, so `#` will be read as a channel by Slack and Discord users. `@` means person in GitHub, Discord, Slack, Akiflow (event guests) and Superlist. Todoist is moving labels from `@` to `%`, and `@` retires by the end of 2026 [P]. No reason is given; my guess is the clash with `@` for people. Either way it supports `@person`.
4. **Tab means "go into" in the best precedent, not "actions".** In GitHub, Tab on a highlighted repo narrows the scope to it, and Backspace widens it again [P]. Linear opens actions with ⌘K on the selection, or a right-click [S]. Superhuman shows each action's shortcut letter inside the ⌘K list [S]. GitHub's rebuilt palette (GA 1 Dec 2026) adds actions on a result (copy URL, open in a new tab, limit the search to this repo or owner) [P]; the changelog does not say which key opens them. I found no product that uses Tab for actions, so it would need a visible hint.
5. **⌘number has layout risk and prior meaning.** Superlist uses ⌘1–5 to switch app tabs [S]. Linear had to fix ⌘number for non-US layouts [S], and Basecamp's ⌘; breaks on layouts where `;` needs Shift [S]. I found no product that uses ⌘number *inside* a palette to change scope. GitHub uses a breadcrumb, Notion filter chips, Discord and GitHub prefixes, and Gmail chips. If ⌘1–7 also navigate modules outside the bar, the meaning inside it must be "scope this search", or users will expect a jump.
6. **Parsed text needs an escape hatch, and every mature parser has one.** Todoist: click the highlighted word to make it plain text [P]. Akiflow: press Esc while typing [P]. Fantastical: wrap the text in quotes [P]. TickTick: a setting decides whether the date stays in the title [S].
7. **Polish is barely covered.** Todoist is the only parser confirmed to read Polish dates (TickTick, Akiflow, Amie and Superlist publish no language list), and only when the app language is Polish, one language at a time [S/P]. Things (EN DE FR IT ES RU ZH JA) [S] and Fantastical (EN FR DE IT JA ES PT) [S] do not. chrono-node, the common JS parser, has no `pl` locale as of v2.10 [S]. Moduo would be building its own Polish layer.

---

## 1. Matrix

### 1a. Anchor products

Columns: **Search key** / **Create key** / **Scope** (how the user picks it) / **One surface?** (search and create together) / **Selection actions** / **Sentence create** / **Recents** / **How keys are taught** / **Rebind**.

| Product | Search | Create | Scope | One surface? | Selection actions | Sentence create | Recents | Teaching | Rebind |
|---|---|---|---|---|---|---|---|---|---|
| **Linear** | `/` (issues, projects, docs, IDs) [S]; ⌘K = commands | `C` modal; `V` full screen; ⌥C template [P] | Team picker inside the composer [P]; `F` filters incl. AI filters [P] | No | Yes: ⌘K acts on the view or selection; opens near the clicked element [P] | No for issues [U]; NL *filters* yes [P] | [U] | `?` list [S]; G-chords (G I, G M) [S] | [U] (one third-party claim) |
| **GitHub** | ⌘K palette [P] (rebuilt, GA 1 Dec 2026; the docs read may predate the rebuild) [P] | Not in the palette as an object type; commands via `>` | Breadcrumb from your location; Tab narrows, Backspace widens; prefixes `#` `!` `@` `/` `>` [P] | Search + commands, no create | Yes: commands run on the current page [P] | No | Yes, recent resources [P] | `?` inside the palette [P] | Yes: open keys in Accessibility settings [P] |
| **Todoist** | ⌘K command menu [S] | `Q` Quick Add; desktop global key [P] | `#project /section` typed in the sentence [P] | No | Command menu acts on tasks [S] | Yes, richest grammar (§3) | [U] | `?` list; G T, G U chords [S] | Global Quick Add key only [P] |
| **Things 3** | Type Travel: just start typing [S] | ⌃Space Quick Entry; ⌃⌥Space with Autofill [S]; ⌘N [U] | Type Travel results carry a type glyph (task/tag/list) [S] | No | Normal shortcuts work inside Quick Entry [S] | Dates only, in the When/Deadline field; not in the title [S] | [U] | Menus | Quick Entry keys yes [S] |
| **Akiflow** | Same bar | ⌘E global, ⌘K in app [P] | Special characters in the text [P] | **Yes** (task by default, "New Event" row, Zoom, join meeting) [P] | `P` to plan selected [P] | Yes (§3) | [U] | Help section inside the bar [P] | Global key yes [P] |
| **Notion** | ⌘P, or ⌘K outside a block; ⌘F in page [P] | ⌘N new page [U] | Filters: Title only, Created by, Teamspace, In, Date; sort [P] | No (no create documented) [P] | No [P] | No | Yes, recent pages with timestamps [P] | Few hints | Command Search (desktop global) key yes [P] |
| **Obsidian** | ⌘O quick switcher [S]; ⌘P palette [U]; Omnisearch community plugin for full-text search [U] | Typing a new name in the switcher [S] | None | **Yes**: Enter creates if no match; Shift+Enter forces create [S] | Palette commands [U] | No | [U] | Hotkeys settings [U] | Yes (Hotkeys) [U] |
| **Fantastical** | Separate search [U] | Menu-bar mini window, global key [P] | `/calendar` in the sentence [P] | No | No | Yes (§3) | Suggested locations [P] | Live preview [P] | Global key [P] |
| **Superhuman** | `/` [S] | `C` compose [S] | Operators, AND/OR, quotes, `-` [S] | Search via ⌘K too | On the open email [U] | Commands accept natural language [S] | [U] | ⌘K rows show each shortcut letter; ⌘K → Shortcuts [S] | No (older article) [S] |
| **Slack** | ⌘K jump to; ⌘G search; ⌘F in conversation [S] | ⌘N compose [S] | Modifiers: `in:` `from:` `before:` `after:` `on:` `during:`, `-` to exclude [S] | No | Message actions elsewhere | No | Jump-to favours recents [U] | ⌘/ list [S] | No [S] |
| **Discord** | ⌘K quick switcher [P] | None | Prefixes `*` servers, `@` DMs, `#` text, `!` voice [P] | No | No | No | Enter on empty returns to previous channel [P] | Article only | Custom keybinds exist [U] |
| **VS Code** | ⌘P files; ⌘⇧P commands [P] | None | `?` lists modes [P]; `edt `/`term ` + space [P]; `>` `@` `:` `#` `%` [U] | One box, many modes | Commands act on the editor | No | MRU editors [P] | Keybinding shown beside each command [U] | Full: keybindings.json with `when` clauses [P] |
| **Zed** | ⌘P files; ⌘⇧P palette [S] | None | File path fragments | No | Context-scoped actions | No | [U] | Key context view [S] | keymap.json with `context` (boolean) [S] |
| **ClickUp** | AI Command Bar ⌘K (Command Center renamed) [S] | Type "create"; desktop ⌘E global new task [S] | Search scope + `/` slash menu in the editor [S] | **Partly** (create from the bar) | [U] | AI assistant [U] | [U] | [U] | Desktop key yes [S] |
| **Amie** | ⌘K quick menu [S] | Same menu | None | **Yes** for to-dos [S] | [U] | "tomorrow 3pm for 30 min", recurrence [S] | [U] | [U] | [U] |
| **Sunsama** | ⌘K command bar [S] | `A` add; `A` then `>` = subtask; ⌘⇧A global [S] | None | No | Commands on the task [S] | Not documented [U] | [U] | Shortcut shown right of each command [S] | [U] |
| **Basecamp** | ⌘J jump; ⌘/ find; ⌘; My Stuff [S] | Per tool | Typing "My" = assignments, bookmarks, drafts, activity [S] | No | No | No | Recent activity under "My" [S] | Menus | No [U] |
| **Jira** | `/` quick search; ⌘K palette [S] | `c` [S] | `/` *inside* the palette narrows to work items/spaces/boards/filters [S] | Palette has commands | [U] | No | [U] | `?` [S] | No [U] |
| **Tana** | ⌘K command line on any node or selection [S] | In the outline | `#` adds supertags to selected nodes [S] | Commands + tagging | **Yes**, the whole design [S] | No | [U] | Commands list | Record a shortcut for any command (⌘⇧K) [S] |
| **Figma** | Actions menu ⌘K (was ⌘/ and ⌘P) [S] | Via actions | Actions, AI, assets, plugins [S] | Mixed | Acts on the canvas selection [U] | No | [U] | [U] | [U] |

### 1b. Other products (compact)

| Product | Facts |
|---|---|
| Height | Shut down 24 Sept 2025 (announced March 2025) [3]. Historical only. |
| Asana | Tab+Q quick add [S]; Tab+/ search [3]; ⌘/ lists shortcuts [S]. No ⌘K palette found. |
| Capacities | Palette (⌘K or ⌘P; the docs disagree): type an object type's name + Enter to create a blank object of that type; ⌘U new object [S, conflicting]. |
| Reflect | ⌘K opens a combined search and command overlay [S, garbled snippet]. |
| Craft | Quick Entry ⌃Space from any app, rebindable; ⌘K makes a link, not a palette [S]. |
| Mem | ⌘/ opens a shortcut reference panel; no ⌘K bar found [S]. |
| Apple Notes | Quick Note from a hot corner (bottom-right by default) or a key + Q; the modifier was dropped from the snippet (Globe/fn by recall) [S/U]. |
| TickTick | Smart date recognition from typed or spoken text; a setting removes the date from the title; can be turned off [S]. The symbol grammar (`#` `^` `!` `~`) is unverified; no published language list [U]. |
| OmniFocus | Date fields accept "next friday" and short weekday names [3]. 4.9 adds an optional on-device Apple Intelligence fallback when the built-in date parser fails [3]. |
| Superlist | NL dates anywhere a title is edited; "tod"/"tom"; "end of week"; ⌘N new task; ⌘1–5 switch main tabs [S]. |
| Motion | ⌘K is search only; ⌥Space creates a task (rebindable); details set in separate steps; AI chat on ⌘/ [S]. |
| Notion Calendar | ⌘K command menu; type "Shortcuts" or press `?` for the list [S]. NL create not found. Cron was renamed Notion Calendar in 2024 [U]. |
| Google Calendar | Web Quick Add was removed in a redesign (2017 by recall) [3/U]; the API `quickAdd` still exists [S]. |
| Gmail | Search chips under the search box (From, Has attachment, dates…), stackable; From takes several senders [S]. |
| Spark | NL search ("from Amazon last month"), plus `has:` operator suggestions [S]. |
| Shortwave | AI search from a description plus Gmail-style filters [S]. |
| Missive | ⌘E or ⌘K command bar; every button is reachable from it [S]. |
| Front | ⌘K is a quick switcher (sections, tags, teammates); search is ⌘⇧F; `?` lists shortcuts; shortcut presets [S]. |
| HEY | No ⌘J jump menu found; a "Previously Seen" jump exists [S]. [U] |
| MS Teams | Command box at the top: search, quick actions, apps; `/` lists commands (built-ins desktop only); `/goto` [S]. Compose-box slash commands added in 2024 [S]. |
| monday.com | Ctrl+B quick search (boards, dashboards, docs, workspaces); Search Everything has no key [S/3]. |
| Arc | ⌘T command bar: tabs, history, actions, Spaces; ⌘L edits the current URL [S/3]. Dia, Cursor, Loop and Outlook were not researched [U]. |

---

## 2. Catalogue of reusable patterns

Each pattern names who does it best and why, then what it means for Moduo.

### 2.1 Search-then-create row
**Best: Obsidian quick switcher** [S]. With no match, Enter creates a note with the typed name. Shift+Enter creates even when similar notes exist, so a fuzzy match never blocks a new item.
**Runner-up: Akiflow** [P]. Enter alone files the text as a task. Other create types ("New Event", "Zoom") appear as suggestion rows. **Capacities** [S] lets you type a type name ("Meeting") to create that type.
**For Moduo:** in ⌘K, the last row (or a fixed footer row) should read "Create '<query>' as <type in scope>", with ⇧↵ as the forced-create key. That is the bridge from ⌘K to ⌘N.

### 2.2 Contextual palette for the selection
**Best: Linear** [P]. ⌘K with issues selected lists only the actions that apply to them. The same menu also opens anchored to a clicked property (assignee, priority), so the mouse and keyboard paths match.
**Also: GitHub** [P] (commands run on the current PR or issue) and **Tana** [S] (the command line acts on a node or a multi-selection, and `#` tags every selected node at once).
**For Moduo:** a header row naming the selection ("3 tasks selected") with actions first, then search below. Reusing one menu for the row actions and for ⌘K is Linear's strongest consistency move.

### 2.3 Prefix scopes
**Best: GitHub** [P]. A small, documented set: `>` commands, `#` issues/PRs, `!` projects, `@` people/repos, `/` files. `?` inside the palette lists them. **Discord** [P] uses `* @ # !` for four object types.
**Weakness:** prefixes are invisible until learned, and each product gives `#` a different meaning (§0.3).
**For Moduo:** if prefixes stay, show them as a hint row on an empty query (GitHub's `?`), and turn a typed prefix into a removable chip.

### 2.4 Breadcrumb scope with Tab to narrow and Backspace to widen
**Best: GitHub** [P]. The palette opens scoped to where you are (here-first), shown as a path at the top left. Tab on a highlighted repo narrows into it. Backspace on the scope widens it. ⌘Backspace clears everything.
**For Moduo:** this is the closest precedent for "here first" plus ⌘number. A module chip at the left of the input, with ⌘number or Tab to change it and Backspace on an empty input to widen to Everything, would match GitHub. Note that GitHub spends Tab on *scope*, not on actions.

### 2.5 Filter chips under search
**Best: Gmail** [S]. Chips under the box (From, Has attachment, date) stack, and From opens a picker that takes several senders. They replace operators users never learned. **Notion** [P] gives full-page filters: Title only, Created by, Teamspace, In, Date, plus sort.
**For Moduo:** `@person` and `#tag`, once typed, should turn into chips of the same kind, so typed and clicked filters end in the same state.

### 2.6 Operators for experts
**Slack** [S] (`in:` `from:` `before:` `after:` `on:` `during:`, `-` to exclude, stackable) and **Superhuman** [S] (quotes, AND/OR, `-`). Spark [S] and Shortwave [S] also accept plain language for the same thing.
**For Moduo:** take Slack's vocabulary if operators are added; it is the one most users already know.

### 2.7 Natural-language filter (AI)
**Linear AI filters** [P]: press `F`, describe the set ("open bugs with SLAs"), the matching filters are applied, and requests can be chained. Linear itself warns that results can be unpredictable and suggests rephrasing.
**Notion** [P]: "Search all sources with AI" sits under the search box and covers connected apps (Slack, Teams, Google Drive, Jira) and the web.
**For Moduo:** turn the AI result into editable chips, not an opaque result list, so a wrong guess can be fixed in one click. Linear applies real filters, which shows the AI step is reversible.

### 2.8 Pill preview of parsed text
**Best: Todoist Quick Add** [P]. Recognised tokens are highlighted in the input, and a click on a highlight turns it back into plain text. **Akiflow** [P]: Esc while typing cancels recognition of the last token. **Fantastical** [P]: a live preview of the event that you can drag to another slot, and the details update.
**For Moduo:** highlight in place, plus pills that mirror the fields below the input. One click or Esc un-parses. Quotes force literal text, as in Fantastical.

### 2.9 "Create more" toggle
**Best: Linear** [P]. With the toggle on, saving opens a fresh composer, and fields such as labels and project carry over. There is also ⌘⇧Enter to save and start a new one, and ⌘⌥Enter to save and open [P, 2021 changelog].
**For Moduo:** carry over the module, project and tags; clear the title and date.

### 2.10 Choosing what to create
Four models:
- **Module or team picker inside the composer:** Linear's team picker [P].
- **A keyword in the sentence:** Fantastical turns an event into a task when the sentence starts with "task", "todo" or "reminder" or with √, or with a toggle [P].
- **A suggestion row:** Akiflow [P].
- **A type name typed in the palette:** Capacities [S], ClickUp "create" [S].

**For Moduo:** ⌘N with ⌘number to pick the module is Linear's picker made faster. Add Fantastical's keyword route as a fallback ("event …", "note …"), so a typed sentence never leaves the user stuck in the wrong type.

### 2.11 Teaching keys in rows
**Best: Superhuman** [S]. Each ⌘K row shows its direct shortcut on the right, and the design intent is that ⌘K is only needed until you learn the letter. **Sunsama** [S] and VS Code [U] do the same. **Notion Calendar** [S] and Superhuman let you type "Shortcuts" to get the full list. GitHub [P], Linear [S], Jira [S] and Front [S] open the list with `?`.
**For Moduo:** right-aligned key hints on every row, plus `?` on an empty query.

### 2.12 Nested pages in the palette
**VS Code** [P]: typing `edt ` or `term ` + space switches the box into a sub-list; `?` lists the modes. **Linear** [P] opens a property sub-menu at the clicked element. **GitHub** [P] narrows into a repo with Tab.
**For Moduo:** "Move to…" or "Assign…" should push a sub-page, with Backspace on an empty input to pop it. That is the same gesture as widening scope (2.4), so one rule covers both.

### 2.13 Global capture key separate from the in-app palette
Akiflow (⌘E global, ⌘K in app) [P], Things (⌃Space) [S], Craft (⌃Space) [S], Sunsama (⌘⇧A) [S], ClickUp desktop (⌘E) [S], Motion (⌥Space) [S], Todoist desktop (configurable) [P], Notion Command Search (configurable) [P]. Akiflow, Things, Craft, Motion, Todoist and Notion document the global key as rebindable [P/S]; for Sunsama and ClickUp I did not confirm it.
**For Moduo (desktop-first):** a global ⌘N-like capture is expected. Make it rebindable from the first release.

### 2.14 Recents on an empty query
Notion lists recent pages with timestamps [P]. GitHub ranks by context and recent use [P]. Basecamp's typed "My" shows assignments, bookmarks, drafts and recent activity [S]. Discord: Enter on an empty switcher returns to the previous channel [P]. VS Code keeps an MRU list [P].
**For Moduo:** an empty ⌘K shows recents scoped to "here". Enter on an empty query going "back" is a cheap Discord-style win.

### 2.15 Rebinding
Full models: VS Code keybindings.json with `when` clauses [P], Zed keymap.json with a `context` key and a key-context debug view [S], Tana recording a shortcut onto any command [S]. Palette-open key only: GitHub [P]. None: Slack [S], Superhuman (older article) [S].
**For Moduo:** if ⌘1–7 might clash with other layouts or apps, a Zed-style context ("in bar" vs "in shell") is the clean model, even with no UI at first.

---

## 3. Natural-language grammars and how they fail

### 3.1 Todoist Quick Add [P unless marked]
- **Open:** `Q` on web; a configurable global key in the desktop app (not on web or mobile).
- **Tokens:** `#Project`, then `/Section` after it; `%label` (`@label` still works but retires by the end of 2026); `p1`–`p3` (p4 is the default); `!` reminder ("!14:00", "!30 min before"); `+Name` assignee (shared projects only, and the project must be set with `#` first); `{march 30}` deadline in braces; the date or time in plain words. Third-party guides add quoted names with spaces (`#"Client Acme"`) and no spaces in labels [3].
- **Un-parse:** click the highlighted word to make it plain text. Smart date recognition can be turned off entirely.
- **Language:** date recognition follows the app's language, one language at a time; an unsupported language falls back to English [S]. Czech and Turkish are not supported. **Polish is supported**: the Polish help page lists "dziś", "jutro", "jutro o 16:00", "pt 19:00", "za 5 dni", "za 3 tygodnie", "koniec miesiąca", "połowa stycznia", "rano" (09:00), "wieczór" (19:00), "ten weekend".
- **Failure modes:** words that are dates inside titles ("monthly" gets parsed; Todoist's own example) [P]. Order dependency (`+assignee` needs `#project` first) [P]. A mixed-language sentence probably fails, because only one language is active (inference). Times need a colon ("13:00"; "1300" is not read in the time field). Symbols change over time (the `@` → `%` migration).

### 3.2 Fantastical [P unless marked]
- **Grammar:** a spoken-style sentence ("Haircut tomorrow at Quick Cuts 10am alert 30 minutes"). `at` = location, `with` = invitee (contact lookup), `alert` + duration, `every Tuesday`, `Tuesdays and Thursdays`, `until`, `from … to`, `/w` = calendar by prefix, `!` at the end raises a task's priority.
- **Type choice:** an event by default; a task with a toggle, or when the sentence starts with "task", "todo" or "reminder", or with √ (⌥V).
- **Escape:** quotes keep text literal.
- **Preview:** a live event preview that you can drag to another time; the details follow.
- **Engine:** a machine-learning model with rules on top [S, Flexibits blog].
- **Languages:** the App Store lists English, French, German, Italian, Japanese, Spanish and Portuguese [S]. **No Polish.**
- **Failure modes:** a title word that is a day ("Wacky Wednesday") needs quotes [P]. My inference: `at` is ambiguous (place vs time: "at 5"), and `with` only resolves to known contacts.

### 3.3 Things 3 [S]
- **Where:** natural language works in the **When** field (and in Deadline on Mac and on keyboard iPads), not in the title. A third-party post notes that Things has no Todoist-style title parser [3].
- **Examples:** relative and compound phrases ("17 days from July 9"), with abbreviations allowed.
- **Languages:** English, German, French, Italian, Spanish, Russian, Chinese, Japanese; the parser follows the device's Language & Region settings. **No Polish.**
- **Lesson:** a dedicated date field with a parser avoids false positives in titles entirely, at the cost of an extra step. Type Travel (start typing a list or tag name anywhere, with results marked by type glyphs) is Things' "jump" surface, and it has no key at all.

### 3.4 Akiflow [P]
- **Characters:** `>` time slot, `=` duration, `#` project, `*` tags, `<` deadline, `!` priority, `|` calendar (locks a task, or moves an event), `@` event guests, `//` description. The character must touch its value, with no space.
- **Dates:** "6/6", "June 6", weekdays, "Tomorrow", "Every Week".
- **Type:** Enter makes a task; the "New Event" row makes an event; "Zoom" makes a meeting.
- **Escape:** Esc removes recognition ("Today" stays as text).
- **Languages:** not documented [U].
- **Failure modes:** a dense symbol set (nine operators) is hard to remember. `*` for tags differs from everyone else. `6/6` style dates are ambiguous between DD/MM and MM/DD outside the US [U, inference].

### 3.5 Linear AI filters [P]
- **Input:** press `F` (or the Filter button) and describe the set; it works on any field the filter menu has. Requests can be chained to narrow.
- **Failure:** the changelog itself says results can be unpredictable and tells users to rephrase. Languages are not documented.
- **Lesson:** an LLM that *writes structured filters* (visible, editable) degrades better than an LLM that returns results.

### 3.6 Others
- **Amie** [S]: "Call mom tomorrow 3pm for 30 min" (date, time, duration), "every weekday at 9am".
- **Superlist** [S]: NL wherever a title is edited, with "tod"/"tom" shorthands, "end of week" and "before next week".
- **OmniFocus** [3]: field-level parsing, plus an optional on-device LLM fallback (4.9) when the rule parser fails. That is a useful hybrid: rules first, model second.
- **TickTick** [S]: date recognition plus a setting to strip the date from the title.

### 3.7 Common failure modes to design against
1. **False positives in titles:** "Review May report", "Friday standup notes", "Monthly retainer". Mitigation: highlight plus click or Esc to un-parse (Todoist, Akiflow); quotes (Fantastical); a setting (TickTick).
2. **Order and dependency rules:** Todoist's `+` needs `#` first. Prefer order-free parsing.
3. **Ambiguous prepositions:** "at" (place vs time), "with" (person vs project). Fantastical resolves `with` against contacts only.
4. **Numeric date order:** DD.MM (Poland) vs MM/DD (US). Akiflow's "6/6" sidesteps it; "3/4" does not.
5. **One language at a time** (Todoist): bilingual teams type mixed sentences.
6. **Symbol drift:** Todoist's `@` → `%` move shows the cost of changing a symbol later (the reason is not stated; inference).

### 3.8 Polish-specific notes (inference unless tagged)
- **Coverage:** Todoist parses Polish [P]. Things [S], Fantastical [S] and chrono-node v2.10 [S] do not. TickTick and Akiflow publish nothing [U]. Moduo will need its own Polish rules, and Todoist's Polish table (§3.1) is a ready test list.
- **Inflection:** the same day appears as "piątek", "w piątek", "do piątku", "od piątku", "we wtorek" (note "we" before w-). Months take the genitive in dates ("5 maja", not "5 maj"). A parser matching only the base form will miss most real input.
- **Prepositions carry meaning:** "do" = deadline (Akiflow's `<`), "od" = start, "o 15" = time, "za 3 dni" = relative, "w" = on a day. These map cleanly to fields, which favours a preposition-aware Polish grammar over symbols.
- **Abbreviations collide:** "pt" (piątek), "śr", "czw"; "maj" (May) is also a word; "pon" (Monday). Todoist accepts "pt 19:00" [P].
- **Time words:** "rano" and "wieczór" map to fixed hours in Todoist (09:00, 19:00) [P]. Pick and show defaults.
- **24-hour time and DD.MM.YYYY dates** are the norm; "1300" fails in Todoist [P].
- **Mixed sentences:** "call z Kasią jutro o 10" mixes languages. Supporting EN and PL *together* (not by app language, as Todoist does) would beat every competitor checked.
- **Keyboard:** on Polish Pro (macOS), Option plus a letter types diacritics (ą ę ś ć ż ź ó ł ń). So ⌥-letter shortcuts *inside a text input* would block typing Polish. ⌘number and ⌃-chords are safe. (Inference from the layout, not tested.)

---

## 4. Corrections to the brief's assumptions

- **Height** shut down in September 2025 [3]. Treat it as historical.
- **Superhuman "Get Me To":** no source found. The documented items are ⌘K Command, `/` search and the shortcut letters shown in rows [S]. [U]
- **Basecamp:** the documented jump key is ⌘J (projects, teams, HQ), with ⌘/ for Find and ⌘; for My Stuff [S]. Nothing ties a "Hey!" menu to a key. [U]
- **HEY:** no ⌘J jump menu found [S]. [U]
- **Figma:** the current documented key for the Actions menu is ⌘K; ⌘/ and ⌘P are the older keys [S].
- **ClickUp:** the Command Center is now called the AI Command Bar; ⌘K in app, ⌘J on some desktop versions [S].
- **Todoist:** labels use `%` now; `@` retires by the end of 2026 [P].
- **Notion:** search is ⌘P (⌘K only outside a block); no create-from-search is documented [P].
- **Motion:** ⌘K is search only; create is ⌥Space and is not a sentence parser [S].
- **Google Calendar:** web Quick Add (sentence create) was removed in a redesign [3]; the 2017 date is from recall [U].
- **Microsoft Teams:** the command box with `/` still exists (built-in commands are desktop only) [S].

---

## Sources

- Linear: https://linear.app/docs/creating-issues · https://linear.app/changelog/2021-03-10-new-issue-creation-ui · https://linear.app/changelog/2019-10-07-contextual-command-menu · https://linear.app/changelog/2023-06-01-ai-filters · https://linear.app/docs/select-issues · https://linear.app/enablement/guides/navigating-linear · https://linear.app/docs/filters · https://linear.app/changelog/2019-06-20-international-keyboard-shortcut-improvements · https://linear.theuxshop.com/keyboard-shortcuts/ (third-party)
- GitHub: https://docs.github.com/en/get-started/accessibility/github-command-palette · https://github.blog/changelog/2021-10-27-command-palette-beta · https://blog.github.com/changelog/2026-12-01-a-rebuilt-command-palette-is-now-generally-available/
- Jira: https://support.atlassian.com/jira-software-cloud/docs/what-is-the-command-palette · https://support.atlassian.com/jira-software-cloud/docs/use-keyboard-shortcuts/
- ClickUp: https://help.clickup.com/hc/en-us/articles/6533695640343-Command-Center · https://help.clickup.com/hc/en-us/articles/14952556494359-Desktop-Command-Center · https://help.clickup.com/hc/en-us/articles/6308960837911-Use-Slash-Commands
- Asana: https://help.asana.com/s/article/keyboard-shortcuts · https://asana.com/resources/time-saving-features
- Height: https://alternativeto.net/news/2025/3/height-project-management-tool-to-shut-down-by-september-2025
- Notion: https://www.notion.com/help/search · https://www.notion.com/help/enterprise-search · https://www.notion.com/help/notion-calendar-keyboard-shortcuts
- Obsidian: https://obsidian.md/help/plugins/quick-switcher
- Tana: https://tana.inc/docs/command-line · https://tana.inc/docs/supertags · https://outliner.tana.inc/help/organizing-workspace · https://tana.inc/docs/command-nodes
- Capacities: https://docs.capacities.io/tutorials/creating-new-objects · https://docs.capacities.io/reference/shortcuts
- Reflect: https://reflect.academy/keyboard-shortcuts · Craft: https://support.craft.do/en/introduction/quick-entry · Mem: https://help.mem.ai/features/keyboard-shortcuts
- Apple Notes: https://support.apple.com/guide/notes/apdf028f7034
- Things: https://culturedcode.com/things/support/articles/2249437/ · https://culturedcode.com/things/support/articles/9780167/ · https://culturedcode.com/things/support/articles/2785159/ · https://culturedcode.com/things/blog/2017/07/things-3-1-repeating-to-dos-date-parsing · https://www.macstories.net/reviews/things-3-6-reimagines-external-keyboard-control-on-ipad/
- Todoist: https://www.todoist.com/help/articles/use-task-quick-add-in-todoist-va4Lhpzz · https://www.todoist.com/pl/help/articles/introduction-to-dates-and-time-q7VobO · https://www.todoist.com/help/todoist/get-started/change-languages-in-todoist-EJZMow · https://todoist.com/help/articles/205989121 · https://www.todoist.com/help/articles/navigate-faster-with-the-command-menu-and-your-keyboard-w3u8oBlmL · https://www.usecarly.com/blog/how-to-use-natural-language-in-todoist/ (third-party)
- TickTick: https://help.ticktick.com/articles/7055782422935240704 · https://blog.ticktick.com/2016/04/12/ticktick-270-a-new-breakthrough-with-city/
- OmniFocus: https://tidbits.com/watchlist/omnifocus-4-9/ · https://discourse.omnigroup.com/t/are-we-all-just-pretending-natural-language-input-is-not-a-thing/38472
- Superlist: https://help.superlist.com/en/articles/169741-natural-language-processing · https://help.superlist.com/en/articles/10059-keyboard-shortcuts · https://alternativeto.net/news/2024/6/superlist-1-8-enhances-natural-language-processing-and-markdown-text-styling
- Akiflow: https://product.akiflow.com/en/help/articles/6483573-command-bar · https://product.akiflow.com/articles/5284502-your-inbox
- Sunsama: https://help.sunsama.com/docs/command-palette · https://help.sunsama.com/docs/keyboard-shortcuts · https://help.sunsama.com/docs/global-add-task-keyboard-shortcut
- Motion: https://www.usemotion.com/help/getting-started/navigation-basics/sidebar-navigation-guide/keyboard-and-accessibility · https://www.usemotion.com/help/getting-started/quickstart.md
- Fantastical: https://flexibits.com/fantastical/help/adding-events-and-tasks · https://flexibits.com/blog/?p=3927 · https://apps.apple.com/us/app/id975937182 · https://thesweetsetup.com/natural-language-guide-for-fantastical/ (third-party) · https://www.macstories.net/news/fantastical-1-2-adds-international-languages-to-event-parsing-engine/
- Amie: https://amie.so/documentation/getting-started/quick-start · https://amie.so/documentation/features/tasks
- Google Calendar: https://www.howtogeek.com/338596/google-calendar-got-rid-of-its-best-feature-in-the-new-design/ · Gmail: https://support.google.com/mail/answer/6593 · https://workspaceupdates.googleblog.com/2020/02/gmail-search-chips-ga.html
- Superhuman: https://help.superhuman.com/article/478-superhuman-command (now 404; search summary only) · https://help.superhuman.com/hc/en-us/articles/43658258433299-Desktop-Shortcuts · https://help.superhuman.com/hc/en-us/articles/40183187164051-Search
- Spark: https://sparkmailapp.com/help/manage-your-inbox/use-smart-search · Shortwave: https://www.shortwave.com/docs/guides/ai-assistant
- Missive: https://missiveapp.com/docs/advanced-features/command-bar · Front: https://help.front.com/en/articles/2189 · HEY: https://updates.37signals.com/post/new-in-hey-power-through-new
- Slack: https://slack.com/help/articles/202528808-Search-in-Slack · https://slack.com/help/articles/201374536-Slack-keyboard-shortcuts
- Discord: https://support.discord.com/hc/en-us/articles/115000070311-Quick-Switcher
- Microsoft Teams: https://support.microsoft.com/office/use-commands-in-microsoft-teams-88f61508-284d-417f-a53d-9e082164050b · https://mc.merill.net/message/MC785024
- Arc: https://resources.arc.net/hc/en-us/articles/20595231349911-Keyboard-Shortcuts · https://browserinc.notion.site/Command-Bar-T-Actions-e18b0069b1db45a99db1fc07d9ba4c41
- VS Code: https://code.visualstudio.com/docs/getstarted/userinterface · https://code.visualstudio.com/docs/editing/editingevolved · https://code.visualstudio.com/docs/editing/getting-started/tips-and-tricks
- Zed: https://zed.dev/docs/key-bindings · https://zed.dev/docs/finding-navigating
- Figma: https://help.figma.com/hc/en-us/articles/23570416033943-Use-quick-actions · https://forum.figma.com/t/new-quick-actions-menu/1788
- Basecamp: https://m.signalvnoise.com/new-in-basecamp-3-jump-menu/ · https://signalvnoise.com/svn3/new-in-basecamp-the-my-stuff-menu/
- monday.com: https://support.monday.com/hc/en-us/articles/115005339905-monday-com-Shortcuts · https://support.monday.com/hc/en-us/articles/115005334069-Search-Everything
- chrono-node: https://unpkg.com/chrono-node@2.10.0/README.md
