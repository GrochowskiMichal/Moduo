# Command bar design patterns: what the best launchers and palettes do

Research lane: the visual and interaction design of the best command bars, launchers and palettes, and what makes them feel fast and pleasant. Written 2026-12-08 for the Moduo Search (⌘K) / New (⌘N) bar.

**Provenance tags** used throughout:

- **[src]**: read in the product's own source code.
- **[doc]**: official docs, guidelines or the maker's own blog.
- **[3p]**: third-party review or article.
- **[recreation]**: cmdk's demo themes, which imitate Linear, Raycast and Vercel but are not their shipped values.
- **[unverified]**: widely repeated, not confirmed here.
- **[inference]**: my reading, not sourced.

Paraphrase throughout.

---

## 0. Numbers at a glance

| What | Value | Product | Tag |
|---|---|---|---|
| Palette width | `min(62% of window, 600px)` ("golden cut") | VS Code quick pick | [src] |
| List max height | 40% of window height | VS Code quick pick | [src] |
| Row height | 22px; 44px with a detail line; group separator row 30px | VS Code quick pick | [src] |
| Vertical position | Top of the window, just under the title bar, centred. Draggable; position kept as a ratio | VS Code quick pick | [src] |
| Busy indicator delay | Progress bar shows only after 800ms busy | VS Code, all quick inputs | [src] |
| Typing delay before file search | 200ms (throttled delayer) | VS Code "Go to file" provider | [src] |
| Fast/slow merge delay | 200ms race before showing fast results, to cut flicker | VS Code "Go to file" symbol picks | [src] |
| Result cap | 512 | VS Code "Go to file" provider | [src] |
| Comfortable item count | About 2,000–3,000 items without virtualization | cmdk | [doc] |
| List height animation | `height: var(--cmdk-list-height)`, 100ms ease, example min 300 / max 500px | cmdk README | [doc] |
| Demo widths and rows | 640px max width. Rows 48px (Vercel, Linear demos) or 40px (Raycast demo). Input 17–18px or 15px. Raycast demo: fixed 393px list and 40px footer | cmdk demo themes | [recreation] |
| Demo open motion | Opacity 0→1 with scale 0.96→1; a 0.96 "bounce" on page change | cmdk demo themes | [recreation] |
| Visible rows | About five commands, the last one cut off to hint at more | Superhuman | [doc] |
| Latency budget | 100ms maximum; aims below 50ms | Superhuman | [doc] via search snippet, post not read in full |
| Animation ceiling | UI motion under 300ms; a 180ms dropdown feels faster than 400ms | Emil Kowalski | [doc] |
| Screen-reader count announcement | Polite status, debounced 1400ms, two alternating regions | GOV.UK accessible-autocomplete | [src] |
| Inline arguments | Up to 3 typed argument fields in the search bar | Raycast | [doc] |
| Submenu safe area | About a 40-line component: a triangle from cursor to submenu | Linear | [doc] |
| Spotlight bar enter / exit | About 300ms elastic, width-first enter; about 120ms exit | macOS Spotlight (Tahoe) | [3p], one anonymous frame study, treat as unverified |
| Raycast window size | Not documented. Store screenshots are 2000×1250 (16:10); the "750pt wide" figure often cited is unconfirmed | Raycast | [doc] / [unverified] |

---

## 1. Anatomy

### Input

- **Placeholder.**
  - Raycast's store rules say never to leave the search bar without a placeholder [doc].
  - Raycast's placeholder changes with context and says what can be searched [doc].
  - VS Code puts a hint or example in the placeholder and the purpose in an optional title above. It warns against a title that repeats the placeholder [doc].
  - Apple's HIG says the placeholder should tell people what they can search, and can reinforce scope [doc].
  - Apple's HIG also says to start searching as soon as people type [doc].
- **Scope token or chip.**
  - **Apple HIG:** a token is a capsule people can select and edit as one item, and it filters the other terms. Apple says to pair tokens with suggestions, because people won't know which tokens exist [doc].
  - **GitHub:** the palette shows the current scope (an org or repo) at its top left. Tab narrows into the highlighted repo, Backspace widens, and ⌘Delete clears scope and text together [doc].
  - **Retool:** the palette shows context pills. Deleting a pill moves up a level; selecting an app or component moves down [doc].
  - **Spotlight (Tahoe):** typing an app or location name then Tab scopes the search to it, and `/pdf` then Return filters by kind [3p].
- **Accessory dropdown.**
  - **Raycast:** `List.Dropdown` sits at the right end of the search bar and opens with ⌘P. It needs a tooltip, and `storeValue` remembers the choice between sessions [doc].
  - **Notion:** search offers filters (Title only, Created by, Teamspace, In, Date) and five sort orders [doc]; their exact placement is [unverified].
- **Loading.**
  - **Raycast:** `isLoading` draws a thin bar under the search bar, without replacing the list [doc].
  - **VS Code:** a progress bar sits under the input and appears only after 800ms [src].

### Result rows

- **Raycast `List.Item`** [doc]:
  - **Fields:** icon, title, subtitle, keywords (hidden match terms) and accessories.
  - **Accessories:** text, relative dates such as "1d", coloured tags and icons, each with an optional tooltip.
  - **Detail pane:** when it is open, Raycast drops the accessories and moves that information into the pane.
  - **Subtitle:** adds context such as the app or service. It is not a description and is left out when it repeats the title.
- **VS Code rows** [doc] [src]:
  - Label, a dimmer inline description and an optional detail line (the 44px row).
  - Icons only when they help tell items apart.
  - Optional per-row buttons.
- **Superhuman** [doc]:
  - Every command shows its shortcut and its own icon.
  - When a command matched through an alias, the row reads as the title followed by the matched alias.
- **Notion** [doc]:
  - Before typing, recent pages are listed with when you visited them.
  - Results can carry labels such as "Most viewed".
- **Linear** [doc]:
  - Commands are grouped by function.
  - Groups are reordered by the current view, for example cycle commands first on the cycles view.

### Section headers

- **VS Code:** use separators only when the list has several clear groups [doc].
- **cmdk:** empty groups stay in the DOM but hidden, and separators render only while the query is empty [doc].
- **Raycast:** with `keepSectionOrder`, sections keep their order instead of being re-sorted by score [doc].
- **Retool:** the single best match goes in a "Top result" section above all categories, so a strong match is never buried by its category [doc].

### Footer / action bar

Raycast's 2022 redesign added an action bar along the bottom of the window [doc]:

- **Left side:** the current navigation title and any toast.
- **Right side:** the actions for the selected item, each with its key.
- **Why:** the ⌘K action panel had hidden behind a small button that new users missed.
- **Keys:** Enter runs the first action and ⌘Enter the second. In forms, ⌘Enter is primary and ⌘⇧Enter secondary [doc].

### Detail / preview pane

- **Raycast:** `isShowingDetail` splits the view. The right side holds markdown plus metadata labels, links, tag lists and separators [doc].
- **Spotlight:** Space opens Quick Look on the selected result [doc]. Clipboard mode shows a preview column on the left [3p].
- **Notion:** no preview pane is documented.

### Empty, loading and error states

- **Before typing:**
  - Notion shows recent pages [doc].
  - Superhuman ranks commands by a default score before you type; a command with a default score of 0 stays hidden [doc].
  - Apple's HIG suggests recent searches before search begins [doc].
- **No results:**
  - Raycast's `EmptyView` takes a title, description, icon and actions [doc].
  - Raycast never shows the empty view while loading with an empty query. Its rules say to show a loading indicator rather than flash an empty list [doc].
  - VS Code can put a "no results" pick in the list, so the picker is never completely empty [src].
- **Errors and progress:**
  - Raycast toasts come in three styles: Animated (in progress), Success and Failure.
  - Toasts can carry primary and secondary actions with keys, such as Undo or Copy error.
  - If the window is closed, a toast falls back to a HUD [doc].

---

## 2. Placement and size

- **Top-centre and fixed width is the norm.**
  - VS Code anchors at the title-bar offset, centres the palette, and sizes it to 62% of the window capped at 600px. The list may use up to 40% of window height [src].
  - Alfred's default position is top centre. A grid lets people move it, and it can open on the default screen, the mouse's screen or the active screen [doc].
  - Superhuman centres its palette and makes it cover a large part of the app, like an alert layer [doc].
- **Anchored variant.** In 2019 Linear began opening the menu next to the control that invoked it, working like a dropdown but keeping search and keys [doc]. VS Code also has anchored quick picks (380px wide, list capped at 200px) [src]. This fits per-field pickers, not the global bar.
- **Spotlight is in flux.**
  - Tahoe (26) users report a fixed size and position [3p].
  - Apple's current guide (macOS 27) says Spotlight can be dragged and resized and reopens where you left it [doc].
  - I found no source confirming the widely described compact bar that grows into results; treat it as observed, not documented.
  - Spotlight's category buttons (Apps, Files, Actions, Clipboard) appear only after you move the pointer; ⌘1–⌘4 reach them from the keyboard [3p].
- **Compact, then grow.**
  - Raycast's compact mode shows only the search bar while the query is empty. It expands when you type or open the action panel, and collapses again when it loses focus [doc].
  - Raycast 2.0 keeps the web view at the expanded size even while compact, so content is ready the moment the window grows [doc].
- **Grow vs fixed height.**
  - cmdk's Raycast demo uses a fixed 393px list. The Vercel and Linear demos animate list height to the content with min/max caps [recreation].
  - VS Code's list is capped at 40% of window height [src]; that it shrinks to fit fewer rows is [inference].
  - In every case the top edge stays put and the list grows downward [inference from all three].
- **Multi-monitor and full-screen apps** matter only for system launchers (Alfred uses a non-activating panel [doc]). Moduo's bar is in-window, so it follows the app window [inference].

---

## 3. Motion and latency

### Motion

- **No open animation for a keyboard surface used all day.**
  - Rauno Freiberg: command menus are opened hundreds of times a day, so a fade-and-scale entrance becomes a burden. macOS context menus appear instantly and only fade on close; ⌘Tab's switcher never animates [doc].
  - In his own tool, animated list changes felt sluggish within days; removing them made it feel faster [doc].
  - Emil Kowalski cites Raycast as having no open animation, which he calls the best experience, and says not to animate keyboard-triggered actions [doc].
- **If something moves, keep it short.** Under 300ms; a 180ms dropdown feels faster than a 400ms one [doc]. cmdk's demos use 100ms height transitions and a 0.96→1 scale [doc] [recreation].
- **Selection highlight is instant.** cmdk's demo rows set `transition-property: none` and transition the background only on `:active` press [recreation].
- **Spotlight (Tahoe)** is the counterexample: an elastic glass morph of about 300ms [3p, unverified], opened once per task.

### Latency and perceived speed

- **Budget.** Superhuman's speed post treats 100ms as the ceiling and aims for under 50ms [doc, seen via search snippet].
- **Pre-warm.** Raycast 2.0 keeps the launcher window ordered front but invisible (alpha 0), with WebKit occlusion detection off, so showing it is just a reveal. It syncs rendering with presentation so the window never flashes stale or empty content [doc].
- **Instant local results, slower remote ones appended.**
  - VS Code's fast/slow picks show local picks at once and merge slower results in when they arrive.
  - An optional 200ms race shows everything in one paint if the slow results win.
  - The active item is preserved across the merge (VS Code issue 102480) [src].
- **Debounce the expensive part only.** VS Code waits 200ms of quiet before a file search [src]; that cheaper in-memory matching runs per key is [inference]. Raycast's `throttle` exists for the same reason [doc].
- **Delay the spinner.** VS Code's progress bar waits 800ms, so fast searches never show one [src]. Raycast keeps the old list visible under a loading bar [doc].
- **Never blank the list.** Show an empty state only after the data is in [doc].

### "Nothing moves under the cursor"

How the best products keep rows still while the person aims:

1. **Select on pointer move, not pointer enter.** cmdk's source selects rows on `pointermove` (its README still says "pointer enter"). A resting cursor therefore cannot steal the selection when results re-render or scroll under it [src]. `disablePointerSelection` turns pointer selection off entirely [src].
2. **Keep the active item across async updates** (VS Code) [src].
3. **Append, don't reshuffle above.** Slow results go after the fast ones (VS Code) [src].
4. **Fixed top edge.** Grow down only (Raycast compact, VS Code) [inference].
5. **Scroll minimally.** cmdk uses `scrollIntoView({block: 'nearest'})`, and when the first item of a group is selected it brings the group header into view too [src]. `scroll-padding` keeps the selected row away from the edges [doc].
6. **Submenu safe triangle.** Linear's diagonal safe area keeps a submenu open while the pointer cuts across it [doc].
7. **Mouse-only chrome appears on pointer movement.** Spotlight's category buttons appear only after the pointer moves [3p]. Holding ⌘ shows a highlighted result's path [3p]; whether the list reflows is [unverified].
8. **No hover affordances in a keyboard tool.** Raycast 2.0 avoids web-style pointer cursors and hover highlights [doc].

---

## 4. Navigation model

- **Stack navigation.**
  - Raycast pushes views onto a stack and Esc pops back [doc].
  - On the root view, Esc first clears the text and closes only when the field is already empty. Backspace in an empty field goes back [doc].
  - cmdk's nested-pages example pops a page on Esc, or on Backspace with an empty query [doc]. Its Vercel demo shows the page stack as breadcrumb badges above the input [recreation].
  - Raycast puts the navigation title in the footer's left side. It sets none on the root, keeps nested titles short, and doesn't change them repeatedly [doc].
  - A Raycast setting returns to root search after a period of inactivity [doc].
- **Multi-step.** VS Code shows step progress in the title ("1/3") and warns that quick picks are not for long wizards [doc].
- **Action panel.**
  - Raycast's ⌘K opens a searchable action panel for the selected row [doc].
  - A submenu replaces the panel's contents, can filter, and can load lazily on open.
  - An action that opens a submenu ends in an ellipsis, and its children don't repeat the parent's name [doc].
  - Apple's menu guidance agrees: an ellipsis means "more input needed", and unavailable items are dimmed, not hidden [doc].
- **Scope shown and cleared.**
  - GitHub: scope at the top left, Backspace widens one level, ⌘Delete clears scope and text [doc].
  - Retool: delete pills to go up [doc].
  - Apple HIG: default to the broader scope and let people narrow it [doc].
- **Modes by prefix.**
  - GitHub documents prefixes: `>` commands, `#` issues and PRs, `!` projects, `@` users, orgs and repos, `/` files, `?` help [doc]. The docs still say "public preview"; a December 2026 report says a rebuilt palette went GA [3p], so the prefix list may describe the old one.
  - Superhuman argues for one palette for everything [doc]. Retool rejected a VS Code-style split between search and commands as extra mental overhead [doc].
- **History.** Up arrow in Spotlight recalls earlier searches [doc].

### What Tab does, side by side

| Product | Tab means | Tag |
|---|---|---|
| Spotlight, macOS 27 guide | Quick Actions for the selected result | [doc] |
| Spotlight, Tahoe | After an app or place name: scope the search to it. Inside an action: move between parameter fields | [3p] |
| Spotlight, Tahoe, site name | Hand the query to Safari (reviewers disliked it) | [3p] |
| GitHub | Narrow scope into the highlighted repo | [doc] |
| Raycast | Typing an alias then Space focuses the first argument; arrows move between arguments | [doc] |
| Raycast 2.0 | Quick AI answer from root search | [doc] |
| APG combobox | Leaves the widget; the popup is not in the Tab order | [doc] |

Tab is overloaded across the field. If Moduo's Tab means "actions on this result", scoping needs another gesture: typing the module name then Space, or ⌘-number [inference].

---

## 5. Teaching

- **Keys on every row.** Superhuman puts each command's shortcut in the row, so the palette teaches the shortcut [doc]. Linear notes that right-click menus show shortcuts and are a discovery path [doc].
- **The footer teaches the action key.** Raycast's action bar exists partly to make ⌘K discoverable [doc].
- **Aliases teach vocabulary.**
  - Raycast shows a command's alias as a tag next to its name. An exact alias match ranks first, then alias prefixes [doc].
  - Superhuman shows "Title (matched alias)" to nudge people toward the preferred word [doc].
  - Spotlight's quick keys: an "Add quick keys" button sits in results and suggestions appear after one use [doc]; a reset lives in System Settings [3p].
- **Progressive disclosure.**
  - Spotlight hides category buttons until the pointer moves; ⌘1–⌘4 jump straight in [3p]. Holding ⌘ reveals a result's path [3p].
  - Alfred shows number shortcuts at the right of rows and lets people hide them [doc]. The exact key (⌘1–⌘9) and the default of 9 rows are [unverified].
- **Help mode.** GitHub's `?` prefix lists modes and keys in-place [doc].
- **Key notation (Apple HIG)** [doc]:
  - **Order:** list modifiers as Control, Option, Shift, Command.
  - **Which modifiers:** prefer ⌘; use ⇧ as a companion; use ⌥ sparingly; avoid ⌃, which the system uses.
  - **New shortcuts:** don't add a modifier to an existing shortcut for an unrelated command.
  - **Layouts:** be careful with extra modifiers on keys that differ across keyboards.
- **Hide only the truly irrelevant.** Superhuman hides commands only when they are fully irrelevant in context and otherwise boosts or demotes them [doc]. Apple dims unavailable items so people still learn they exist [doc].

---

## 6. Accessibility

- **Semantics (WAI-ARIA APG combobox)** [doc]:
  - The input has role `combobox` with `aria-expanded`, `aria-controls` pointing at the popup, and `aria-activedescendant` naming the highlighted option.
  - The popup is a `listbox` of `option`s.
  - DOM focus stays in the input.
  - Esc closes. Editing keys are not captured.
  - Home/End may move the caret.
- **cmdk's choices** [src]:
  - `combobox` with `aria-autocomplete="list"`, plus a `listbox`.
  - Groups are `role="group"` labelled by their heading, and the visible heading is `aria-hidden`.
  - `aria-expanded` is always true.
  - Home and End jump to the first and last item, instead of the APG's optional caret move.
  - Ctrl+N/J/P/K move as in vim and Emacs.
  - Keys are ignored during IME composition (`isComposing` or keyCode 229).
- **Announce counts, not every keystroke.**
  - VS Code renders a visually hidden "{0} Results" count for screen readers [src].
  - GOV.UK debounces its result-count status by 1400ms and alternates two polite live regions so repeats are re-announced [src].
- **Focus return.**
  - The APG modal-dialog pattern returns focus to the element that opened the dialog, or to a sensible substitute if it's gone. Esc closes [doc].
  - Superhuman: the same shortcut toggles the palette and puts focus back [doc].
- **Rebuilds happen.** GitHub reportedly rebuilt its palette from scratch to remove screen-reader and keyboard-only barriers before GA [3p].
- **Reduced motion and high contrast** (standards guidance, not product evidence):
  - Under `prefers-reduced-motion`, drop scale and height tweens.
  - Under `forced-colors`, the selected row needs a system highlight colour or border, not just a faint tint.
  - The APG example uses thicker borders rather than transparency for focus, and sets `forced-color-adjust: auto` with `currentColor` on icons [doc].

---

## 7. Create flows inside a palette

There are two families: **one line with parsed tokens** (Todoist, Fantastical, Spotlight actions, Raycast arguments) and **forms** (Raycast Form, Linear's issue modal). The best products pick by field count. A few fields stay in one line, and anything structured or long gets a form [inference].

- **Todoist Quick Add** [doc]:
  - **Symbols:** `#` project, `/` section (after a project), `%` label (`@` is being retired by end of 2026), `p1`–`p3` priority, `!` reminder, `+` assignee, `{}` deadline.
  - **Dates:** plain-language dates are recognised and highlighted inline.
  - **Undoing a parse:** clicking a highlighted word turns it back into plain text.
  - **Turning it off:** a setting disables date recognition.
- **Fantastical** [doc]:
  - **Destination:** `/w` or `/work` picks the calendar; the documented example puts it at the end of the sentence.
  - **Other cues:** "with" adds invitees, "at" a location, "alert 30 minutes" an alert. A sentence starting with "todo" or "task" makes a task, and trailing `!!!` sets priority.
  - **Literal text:** quotes keep words unparsed.
  - **Preview:** the event preview can be dragged and the details update.
  - The live-highlighting behaviour is [unverified] from docs.
- **Spotlight actions (Tahoe)** [3p]:
  - Fields such as recipient, subject and reminder text appear inside Spotlight.
  - Tab moves between fields and Return submits.
- **Raycast arguments** [doc]: up to three fields inline in the search bar, with arrows between them and Enter to run.
- **Raycast forms** [doc]:
  - **Validation:** validate on blur, clear the error as soon as the person edits, show a red border with the message at the right, and block submit while errors stand.
  - **Defaults:** `storeValue` remembers the last value, which works as destination memory.
  - **Drafts:** `enableDrafts` keeps unfinished input.
- **Linear** [doc]:
  - Esc on a new issue offers to save a draft. A local draft reopens next time.
  - `linear.new` URL parameters pre-fill team, status, assignee, labels and more.
  - The team chip, property chips with keys, ⌘Enter and "create more" are [unverified] from docs.
- **Create from search.**
  - VS Code's guidelines: when picking from a list, offer a way to create a new item [doc].
  - Retool keeps the palette open after a selection, so a second Enter completes the action. Repeated work stays in the bar [doc].
- **Destination pickers.** The patterns are:
  - A token typed inline: Fantastical `/cal`, Todoist `#project /section`.
  - A remembered dropdown: Raycast `storeValue`.
  - Apple's guidance to default to the broader scope and let people narrow it [doc].
- **Confirmation and undo.** A success toast with an Undo action, in the bar's own footer, beats a confirm dialog (Raycast toast actions) [doc].

---

## 8a. 30 details worth copying

1. **Select rows on pointer move, never on pointer enter**, so a resting cursor can't hijack the keyboard selection. *cmdk*
2. **Keep the active row when late results arrive.** *VS Code*
3. **Append slow results below fast ones; race 200ms to paint once.** *VS Code*
4. **Show the busy bar only after 800ms; keep old results visible meanwhile.** *VS Code, Raycast*
5. **No open animation; instant row highlight.** *Raycast (per Kowalski), cmdk demos*
6. **Pre-warm the window so opening is just a reveal.** *Raycast 2.0*
7. **Compact until the first key, then grow downward from a fixed top edge.** *Raycast compact mode*
8. **Esc ladder: clear the query, then pop a level, then close.** Backspace on an empty input pops or removes the token. *Raycast, cmdk*
9. **Show scope as a token at the input start.** Backspace widens it; ⌘Delete clears everything. *GitHub, Retool*
10. **Footer: context on the left, actions with keys on the right.** *Raycast action bar*
11. **Enter runs the primary action and ⌘Enter the secondary; one key opens the full, filterable action list.** *Raycast*
12. **An ellipsis on actions that need more input; children don't repeat the parent's name.** *Raycast, Apple HIG*
13. **The shortcut sits in the row, so using the palette teaches it.** *Superhuman*
14. **Aliases appear as a tag; exact aliases rank first; the matched alias shows in the title.** *Raycast, Superhuman*
15. **Suggest a quick key after the first use of an action.** *Spotlight (Tahoe)*
16. **Before typing, show a ranked default list (recents or default score), not a blank.** *Notion, Superhuman*
17. **Context boosts or demotes; it hides only the fully irrelevant.** *Superhuman*
18. **A "Top result" section above categories.** *Retool*
19. **Cut the last visible row in half to signal there's more.** *Superhuman*
20. **Mouse-only chrome appears only after the pointer moves.** *Spotlight category buttons*
21. **Holding a modifier reveals secondary info in place.** *Spotlight, hold ⌘ for the path* (no-reflow is my recommendation)
22. **↑ in the empty input recalls earlier queries.** *Spotlight*
23. **Click a parsed token to make it plain text; quotes force literal text.** *Todoist, Fantastical*
24. **Destination as an inline token, remembered between uses.** *Fantastical `/cal`, Raycast `storeValue`*
25. **Validate on blur, clear the error on edit, block submit while errors stand.** *Raycast forms*
26. **Dismissing a half-written create keeps a draft.** *Linear, Raycast drafts*
27. **Feedback toast lives in the bar's footer, with Undo or Copy error; a HUD fallback once closed.** *Raycast*
28. **A screen-reader-only result count, debounced.** *VS Code, GOV.UK*
29. **Ignore keybindings during IME composition.** *cmdk*
30. **The same shortcut toggles the bar and returns focus to where it was.** *Superhuman*

## 8b. Anti-patterns to avoid

1. **Fade and scale on every open of a high-frequency surface.** It feels sluggish within days. *Rauno's bookmark tool; Kowalski*
2. **Flashing an empty state before the data loads.** *Raycast store guidelines flag it*
3. **The highlighted item jumping when slow results arrive.** *VS Code issue 102480, since fixed*
4. **A spinner on every keystroke.** *VS Code avoids it with the 800ms delay*
5. **Separate surfaces for search and commands** (⌘P vs ⌘⇧P). *Rejected by Retool and Superhuman; VS Code-style*
6. **Hiding the action menu behind a small button.** *Raycast before the action bar*
7. **Wizard-length flows inside a quick pick.** *VS Code guidelines*
8. **Tab that throws the query out to another app.** *Spotlight (Tahoe) site search, criticised by Six Colors*
9. **Submenus that collapse on a diagonal pointer path.** *Linear before its safe triangle*
10. **Stealing a key that already means something in an editor.** Superhuman's fix: the first ⌘K makes a link, the second opens the palette. *Superhuman*

---

## Implications for Moduo (all [inference])

- **Tab.** Tab is the most contested key in this field. Moduo has chosen Tab for actions on a result, so:
  - The module scope must come from ⌘-number or from typing the module name then Space.
  - In create mode, Tab should not also mean "next pill field" unless it is explicitly a field context, as in Spotlight's action parameters.
- **Hold ⌘ for numbered modules** has good precedent: Spotlight's ⌘1–4 and hold-⌘ path reveal, and Alfred's row numbers. Show the numbers as an overlay on the module token row. Don't shift the results.
- **Polish layouts.** ⌥ plus a letter types diacritics (ą, ę, ś, ż) on Polish keyboards. Keep the bar's own keys on ⌘ and ⇧ as the HIG advises, and never bind bare ⌥-letters while the input has focus. Honour IME composition as cmdk does.
- **Nothing moves under the cursor** is met by:
  - selecting rows on pointer move;
  - a fixed top edge with the list growing down;
  - local results first, server results appended and the active row kept;
  - a busy bar only after about 800ms;
  - no open animation and an instant highlight.
- **Create mode** fits Todoist and Fantastical:
  - Pills highlight in place and a click turns one back into plain text.
  - The destination chip is a token at the end of the input that Backspace can reach, remembered per module.
  - Esc keeps a draft.
  - The success toast in the footer offers Undo.
- **Footer.** Copy Raycast's footer split: the module and context on the left, then "Open ↵" and "Actions ⇥" in key form on the right, separated by spacing only (no middle dot).
- **Size.** For an in-window bar, a cap near 600–640px wide with a list near 40% of window height is the well-trodden range. At Moduo's minimum 1024×700 window, that is about 600px by 280px.

---

## Coverage gaps

What this lane did not verify, so nobody assumes it was examined:

- **Arc command bar.** Only secondary reviews were found. They say ⌘T opens it as a new tab and ⌘L opens it for the current tab, and that searches can open in a Little Arc window [3p]. No layout numbers.
- **Slack ⌘K.** Only the shortcut was confirmed: jump to a conversation [doc]. Ranking, row design and unread handling were not verified.
- **Zed.** Its docs confirm only that the command palette (⌘⇧P) reaches every action and is where people look up forgotten bindings [doc]. Recent-command ordering and binding display are undocumented.
- **Linear's contextual header.** The only evidence is cmdk's Linear demo: a 24px badge naming the selected issue above the input [recreation]. Linear's own docs don't describe it, and nested pages in Linear's ⌘K are [unverified].
- **Raycast Grid and Detail.** Not read beyond the List, Action Panel, Form, Toast and Navigation pages.
- **Raycast window size and Spotlight's compact-to-grow behaviour.** Both are undocumented (see sections 0 and 2).

---

## Sources

- Superhuman, *How to build a remarkable command palette*: https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/
- Superhuman, *Why Superhuman is built for speed: the 100ms rule* (seen via search snippet): https://blog.superhuman.com/superhuman-is-built-for-speed/
- VS Code UX guidelines, Quick Picks: https://code.visualstudio.com/api/ux-guidelines/quick-picks
- VS Code source, quick input controller (width, height, position): https://github.com/microsoft/vscode/blob/main/src/vs/platform/quickinput/browser/quickInputController.ts
- VS Code source, quick input list (row heights): https://github.com/microsoft/vscode/blob/main/src/vs/platform/quickinput/browser/quickInputList.ts
- VS Code source, quick input (800ms busy delay): https://github.com/microsoft/vscode/blob/main/src/vs/platform/quickinput/browser/quickInput.ts
- VS Code source, picker fast/slow picks: https://github.com/microsoft/vscode/blob/main/src/vs/platform/quickinput/browser/pickerQuickAccess.ts
- VS Code source, anything quick access (200ms, 512): https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts
- cmdk README: https://github.com/pacocoursey/cmdk
- cmdk source: https://github.com/pacocoursey/cmdk/blob/main/cmdk/src/index.tsx
- cmdk demo themes: https://github.com/pacocoursey/cmdk/tree/main/website/styles/cmdk
- Raycast API, List: https://developers.raycast.com/api-reference/user-interface/list
- Raycast API, Action Panel: https://developers.raycast.com/api-reference/user-interface/action-panel
- Raycast API, Navigation: https://developers.raycast.com/api-reference/user-interface/navigation
- Raycast API, Form: https://developers.raycast.com/api-reference/user-interface/form
- Raycast API, Toast: https://developers.raycast.com/api-reference/feedback/toast
- Raycast, Prepare an extension for the Store: https://developers.raycast.com/basics/prepare-an-extension-for-store
- Raycast manual, Search Bar: https://manual.raycast.com/search-bar
- Raycast manual, New in v2: https://manual.raycast.com/new-in-v2
- Raycast blog, *A fresh look and feel*: https://www.raycast.com/blog/a-fresh-look-and-feel
- Raycast blog, *The New Raycast*: https://www.raycast.com/blog/the-new-raycast
- Raycast blog, *A technical deep dive into the new Raycast*: https://www.raycast.com/blog/a-technical-deep-dive-into-the-new-raycast
- GitHub Docs, GitHub Command Palette: https://docs.github.com/en/get-started/accessibility/github-command-palette
- AlphaSignal, GitHub rebuilds its command palette (Dec 2026): https://alphasignal.ai/news/github-rebuilds-its-command-palette-and-ships-it-to-every-account
- Retool, *Designing the command palette*: https://retool.com/blog/designing-the-command-palette
- Linear, *Invisible details*: https://linear.app/now/invisible-details
- Linear changelog, contextual command menu (2019): https://linear.app/changelog/2019-10-07-contextual-command-menu
- Linear changelog, new command menu (2019): https://linear.app/changelog/2019-12-18-new-command-menu
- Linear docs, Creating issues: https://linear.app/docs/creating-issues
- Apple Support, Search with Spotlight on Mac: https://support.apple.com/guide/mac-help/search-with-spotlight-mchlp1008/mac
- Apple Support, Take actions and shortcuts in Spotlight: https://support.apple.com/guide/mac-help/mchl4953dfeb
- MacRumors, *Do more with Spotlight in macOS Tahoe*: https://www.macrumors.com/how-to/do-more-with-spotlight-in-macos-tahoe/
- Six Colors, macOS 26 Tahoe review: https://sixcolors.com/post/2025/09/macos-26-tahoe-review-power-under-glass/
- 9to5Mac, macOS 26 Spotlight actions: https://9to5mac.com/2025/06/10/macos-26-spotlight-gets-actions-clipboard-manager-custom-shortcuts/
- Spotlight Liquid Glass frame study (anonymous, unverified): https://eager-hollow-dyyf.here.now/
- Apple HIG, Search fields: https://developer.apple.com/design/human-interface-guidelines/search-fields
- Apple HIG, Keyboards: https://developer.apple.com/design/human-interface-guidelines/keyboards
- Apple HIG, Menus: https://developer.apple.com/design/human-interface-guidelines/menus
- Alfred, Appearance options: https://www.alfredapp.com/help/appearance/
- Notion Help, Search: https://www.notion.com/help/search
- Zed docs, Command Palette: https://zed.dev/docs/command-palette
- Todoist Help, Task Quick Add: https://www.todoist.com/help/articles/use-task-quick-add-in-todoist-va4Lhpzz
- Fantastical Help, Adding events and tasks: https://flexibits.com/fantastical/help/adding-events-and-tasks
- WAI-ARIA APG, Combobox pattern: https://www.w3.org/WAI/ARIA/apg/patterns/combobox/
- WAI-ARIA APG, Combobox autocomplete list example: https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-autocomplete-list/
- WAI-ARIA APG, Modal dialog pattern: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
- GOV.UK accessible-autocomplete, status source: https://github.com/alphagov/accessible-autocomplete/blob/main/src/status.js
- Rauno Freiberg, *Invisible details of interaction design*: https://rauno.me/craft/interaction-design
- Emil Kowalski, *You don't need animations*: https://emilkowal.ski/ui/you-dont-need-animations
