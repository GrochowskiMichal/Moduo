# The bar: every angle

Round 1b, 2026-12-01. The question: Moduo has **one Search and one New**, but seven places and about twenty
kinds of thing to find or make. This will be the most frequent interaction in the app, so it has to feel right
every time. This file works through the jobs, the objects, the timing, the states and the edge cases, and ends
with the principles the calls in REPLAN §5 rest on. Facts about other apps are in
[references.md](references.md).

## 1. The jobs, by how often they happen

Estimated for one person on an agency team, from the module plans and the apps in the research.

| # | Job | How often | What "pleasant" means | Verb |
|---|---|---|---|---|
| J1 | **Go to a known thing** ("the Acme proposal note", "Ana", "#design channel") | dozens a day | 2–4 letters, ↵, there. The right thing is first. | Find |
| J2 | **Go to a place** (Tasks › Upcoming, a Mail tab, the Acme Home page, Settings › Keyboard) | many a day | Same as J1; places aren't second-class | Find |
| J3 | **Throw a thought somewhere safe** ("call the printer") | several a day | One chord from anywhere, type, ↵, gone; never lost, never asks where | Create |
| J4 | **Make a specific thing with details** ("lunch with Ana fri 1pm", "invoice Acme by Friday #billing") | several a day | Type it as a sentence; the details are understood and shown before ↵ | Create |
| J5 | **Act on what I'm on** (snooze this, link this to Acme, move these three) | many a day, mostly by module keys | The bar is the fallback when you don't know the key, and it shows the key | Find (actions) |
| J6 | **Find by what's inside** ("what did Ana say about pricing") | a few a day | Results with the matching words; work through them in the module | Find → module view |
| J7 | **Run a command** (Connect a calendar, Invite, Join the meeting) | a few a week | Type the verb, ↵ | Find (`/`) |
| J8 | **Search, then make it if it isn't there** ("is there a task for the Acme invoice? no → make one") | daily | No retyping | Find → Create |

J1–J3 are the ones that must never feel slow. J5 and J7 are where the bar teaches the keyboard. J8 is why one
bar beats two.

## 2. What can be found and made

From the module plans (Mail v4, Calendar v2, Notes v2, Chat v2, Tasks v3, Contacts) and the search contract
(`search_all` federates `<module>__search`).

| # | Module | Found by Find | Main type made (number once) | Other types (number again, call 23) | Parsed from the line | Where "here" files it |
|---|---|---|---|---|---|---|
| 1 | Home | everything; Home pages by name (H7 b) | — (⌘N on Home = Task → Inbox, call 5; on a scoped page, into its scope) | — | — | the page's scope (H6 b) |
| 2 | Notes | notes (title and body), templates | **Note** (opens the editor on ↵) | — (folders/templates per N9) | title | the open folder or parent note |
| 3 | Tasks | tasks, projects, sections, saved views | **Task** | Project | dates, `@person`, `#tag`, project, repeat, priority (Tasks 33, 92) | the project/section/view you're in (TV-U14) |
| 4 | Calendar | events, booking links | **Event** (the composer, C10) | Booking link | day words, times, `with`/`@`, `at Place`, `on zoom`, `#calendar`, `focus` (calendar.md 2026-10-28) | the selected day/slot |
| 5 | Email | threads, messages, drafts, attachments (`has:`), saved searches | **Email** (opens the composer on ↵) | — | To and subject | the account you're in |
| 6 | Contacts | people, companies | **Person** | Company | name, email, phone (Contacts v4 "add in a sentence") | the open group or company |
| 7 | Chat | conversations, messages, decisions | **Message** (must pick a conversation, CH65) | Channel | `@person` or `#channel` first | the open conversation |

Things Find also lists that aren't items: **places** (views, tabs, Home pages, Settings sections), **commands**
(`/`), **people as filters** (`@ana`), **tags as filters** (`#acme`).

**What makes this hard:** twenty kinds of thing, seven places, two verbs, one bar. The grammar solves the
"which place" part with numbers; call 23 solves "which kind inside a place" with the same number again; the
line itself (parsed) solves the details. Nothing asks a question before you can type.

## 3. Timing: where pleasant comes from

| Moment | Budget | How |
|---|---|---|
| Key to bar on screen | ≤ 50 ms, one frame of fade | Mounted once, hidden, not rebuilt per open; Recent from this device's cache |
| Keys typed before it draws | never lost | A key buffer from keydown to input focus |
| First results | local at once, server ≤ 300 ms | Tasks store and recents match locally; `search_all` merges in place (150 ms debounce, as today) |
| Results arriving late | never move the highlighted row | Merge below the highlight, or keep the row and add above only before you've moved |
| Switching verb or module | same frame | No new dialog: the body swaps, the input and its text stay |
| ↵ on Create | the bar is gone in one frame; the item shows where it belongs | Optimistic create; the toast above the bottom bar says "Task added to Inbox" with Open and Undo (DI19 placement, DF-5's 8 s undo) |
| Esc | one frame | Focus back where it was; the draft kept |

Never slower than the person: if a person types "acm↵" in 200 ms, ↵ must open the first *local* match that
existed at that moment, not wait for the server and open something else.

## 4. The shape of the bar (what the prototype draws)

- **Where:** top centre, top edge fixed at the same height for both verbs (call 19). Width 640 px; results fill
  downward to at most 60% of the window, then scroll. At the 1024×700 minimum that's about 9 rows.
- **The line:** module token on the left ("Tasks", call 20), then the text. In Create the token is the type
  ("Task ▾") and a destination chip sits at the end of the line ("Acme website › In progress").
- **Under the line, Find:** what you're on (actions, links) → Recent → places → commands (call 11); typing:
  Top result → groups in tab order, 3 each with "Show all N" → the "New task '…'" row (call 22).
- **Under the line, Create:** the parsed parts as pills (due Fri, @Ana, #billing), removable with ⌫ on an empty
  line or a click; the duplicate guard for people, companies, projects and channels (call 25); a quiet
  suggestion when the words fit another type better (call 5).
- **Holding ⌘:** the numbered modules appear as a row under the line; let go and they hide (calls 6c, 20).
- **No footer, no counts, no "·"** (quiet UI, Mail 64 a). Keys appear on rows at the right in the subtle tone,
  in tooltips, and while ⌘ is held.
- **Surfaces:** `--popover` on a light scrim, `--border` hairline, radius-xl, rows at `--row-h` with the state
  layer for the highlight (`--state-selected` tint + edge). Works on Black, Dark and Light (TH).

## 5. Every state

| State | Find | Create |
|---|---|---|
| Empty line, nothing selected | Recent for the scope; places; commands | the type's body, the destination, a blinking caret |
| Empty line, item selected or open | its actions first, its links, then Recent | the type's body, **linked to the open item** (chip with ×, call 33) |
| Several selected | "3 tasks" token; their shared actions | the new item linked to the open item, not to all three |
| Typing | results, "New … '…'" last | parsed pills appear as words are recognised |
| No results here | "No matches in Tasks"; first results from everywhere under "Everywhere" | — |
| No results anywhere | "No matches for '…'" and the New row | — |
| Slow server | local results now; a 1 px progress line after 300 ms (Q22) | — |
| Offline | "Showing what's on this device" once (Q21) | Task works (queued); other types: "Needs a connection" on the type chip |
| View-only module | Find works | the type greyed on the chip, "View only in Calendar"; ↵ does nothing |
| Module hidden from the top bar | searchable, keeps its number (AO-9) | creatable |
| Chat locked by plan | the Chat number shows a lock; Find says "Chat is part of Duo and Team" | same |
| Web build | Email finds only pulled-in threads (Q17); ⌥ for numbers in the bar (call 14) | New for Email hidden (Mail 59 b) |
| Long text | the line grows to 3 lines, then scrolls; results stay below | same; ⇧↵ adds a description line |
| A paste of many lines | — | Task: one per line, counted on the ↵ row ("Add 7 tasks"); other types: first line is the title |
| Create fails | — | the bar stays open with the text, one line says why; nothing is lost |
| Another modal open (Settings, an expanded Home widget) | the bar opens above it; Esc closes only the bar | same |
| Two windows | each window has its own bar and draft | |

## 6. Edge cases worth deciding once

1. **⌘K in a text editor with words selected** adds a link (Notes, Mail composer, Chat composer). Everywhere
   else on the Mac ⌘K means link in that situation. Otherwise it's Find. (Agent's choice.)
2. **⌘N while writing** (Chat composer, a note): opens Create; the half-written text stays where it was.
3. **⌘number while the bar is closed** always navigates; while it's open it always scopes. No exceptions.
4. **The verb that's open, pressed again, closes; the other verb switches.** One rule for both.
5. **Backspace on an empty line** removes the token: in Find that widens to everything; in Create it does
   nothing (a type is always chosen).
6. **↵ with nothing highlighted** in Find opens the Top result; ↵ on an empty line does nothing.
7. **Digits as text:** without ⌘, digits are typed ("Q3 report"). Only ⌘+digit (⌥ on the web) scopes.
8. **AZERTY and other layouts:** digits match by physical key, so ⌘3 works where 3 needs Shift.
9. **IME composition** (Polish, Japanese): no key acts while a composition is open.
10. **A deleted or archived result:** archived shows with "Archived" (Q8); deleted never (Q7).
11. **A result you can't open** (a private event): never matched (Q23).
12. **Workspace switch while open:** the bar closes; the draft belongs to that person in that workspace (TV-U14).
13. **Focus return:** to the element that had it; if it's gone (the row was archived), to the list.
14. **Screen readers:** a combobox with a listbox; the module change is announced ("Searching Tasks"); the
    count is announced once results settle.
15. **Reduced motion:** no scale, a 1-frame fade only.
16. **Zoom at 200%:** the bar keeps 640 css px, capped at the window minus margins.

## 7. What can go wrong (and how the design guards it)

| Risk | Guard |
|---|---|
| "Here" surprises someone who wanted everything | "Search everything" row; first results from every module when here is empty; ⌘1 always widens |
| Muscle memory for ⌘⇧K | Keep "New in Inbox" as a command anyone can bind; the toast for a week after the change: "Quick capture is now ⌘N ⌘1" (one line, once) — only if call 4 a |
| The hold-⌘ threshold feels laggy or twitchy | Tune in the prototype; ~150 ms; tapping is never delayed |
| Results jump while typing | Merge rules in §3 |
| A type's body (Event composer, Task capture) is much taller than another's | Width fixed; height grows downward only; the line never moves |
| Two runtimes drift | One table (§4); the native port reads it |
| Too many types per module make "number again" a long cycle | No module has more than two in the bar (§2); others stay in their module |

## 8. Principles the calls rest on

1. **One meaning per key.** ⌘K is always Find, ⌘N always Create, ⌘number always a place: navigate when the bar
   is closed, scope when it's open.
2. **Here first, everything one key away.**
3. **The line never moves.** Fixed top edge, nothing reorders under the cursor, keys typed early are kept.
4. **Type a sentence, see what was understood.** Parsed parts become pills before ↵, and each is removable.
5. **Never lose words.** Esc keeps drafts; switching verb or type keeps the line; a failed create keeps it.
6. **Quiet until asked.** No hint lines, counts or "·"; keys show on rows and when ⌘ is held.
7. **Teach by showing keys.** Every command row and tooltip carries its key, so the bar is the tutor.
8. **Link by default.** What you make from something is connected to it, with an × to undo.
9. **One table for every surface and runtime.** The bar, the sheet, menus, Settings, web and native.
