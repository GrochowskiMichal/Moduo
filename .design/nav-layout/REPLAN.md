# The left panel's header (the side rail was dropped)

## Status (re-entry point)

- **Phase:** decided 2026-11-30 (9 c, 12 a). Call 12 built as one fast-lane fix (109397dad): Notes' first section header and Calendar's month caption take a full `--row-h`; Contacts drops its `p-2` and its toolbar takes a full `--row-h`. Measured on the real components (temporary harness, deleted) at comfortable, compact and dense: every first row centres on the centre title's line (27 / 25 / 23 px from the card's top).
- **Scope now:** the top of the left panel in every module, and nothing else. The alternative side-rail layout was dropped in round 1 (call 1). Its research stays below as history.
- **Branch:** `t/maciej/nav-layout` off `origin/maciej` (e566e71ef). The left-panel code hasn't changed on `origin/maciej` since (checked 2026-11-29, 26749c9cf).
- **Prototype:** round 2, [Left panel header](https://claude.ai/artifact/VqFegGAtoMbbQB1QgNAzGB) (no header against a header, six modules, 1024×700 and 1600×900). Source: [prototypes/round-2-header.html](./prototypes/round-2-header.html). Round 1 (both layouts): [Nav layout round 1](https://claude.ai/artifact/5y3cNN3CRhyunaFidfGzrd).
- **Open:** nothing. Calls 10 and 11 closed with 9 c.
- **Next:** push `t/maciej/nav-layout` and open its PR into `maciej` (blocked 2026-11-30: a hook rewrites network git commands, so auto mode can't run them). Then #7 is done.
- **Mini-project:** #7 of the hub "Moduo mini-projects". Seams: #2 dock / island (the top bar and bottom bar change under DI3; the header must not repeat their buttons).

## The ask, in his words

> "Alongside that, I want to make a decision about the top part of the left panel on all modules - I want to figure out whether it needs the module name with potential additional module controls or not. Some apps have the heading there, some don't. I'm happy to go with the cleaner option, but with most modules looking similar I think it could help with quick identification and give us a bit of space if we need any controls on the right side of the module name."

The first ask (an alternative nav layout, a Slack-style side rail) is closed: see Decisions, call 1.

## What changed since round 1

- **No rail.** Round 1's case for a header leaned on the rail: one shape in both layouts, and an icon-only rail that writes the module's name nowhere. Both reasons are gone, so call 9 is re-argued below.
- **The bars are changing (#2, DI3, decided).** The top bar's right side becomes New (+), Search, Report a bug, bell and you; Help moves into the avatar menu. The bottom bar's centre holds live capsules (Focus, the next meeting, Soundspace, sync trouble); the panel toggles stay at its ends. So New and Search sit in the top bar of every module, 48 px above the left panel.
- **Mail's title row.** Desktop Mail had a "Mail" title row. In the Mail v4 review (2026-11-28) Maciej asked what its cog did; the cog, the sync icon and the title row went together as the fix for that. He didn't rule on a module title as such.

## The left panel's top today

From [research/current-shell.md](./research/current-shell.md). No module opens with a header.

| Module | First row | On the shared first line? |
| --- | --- | --- |
| Tasks | "Inbox" row | Yes |
| Chat | "Catch up" row | Yes |
| Mail v4 | "Inbox" row (Places) | Yes |
| Notes | "Favorites" or "Inbox" section label, a short 30 px row | About 3 px high |
| Calendar | The mini-month's caption ("November 2026 ‹ ›"), 28 px | About 4 px high |
| Contacts | The People / Companies switch, inside an extra 8 px of padding | About 4 px low (8 at the 28 px row height), and its inset is 16, not 8 |

"The shared first line" is the line the centre's title and the right panel's "Details ▾" sit on.

## Round 2 calls

**9 ★ · Should the left panel open with a header row?** (re-argued without the rail)
- **a.** Yes, in every module: the module's name in one row at the top of the left panel, on the shared first line, so the middle reads "Tasks | Inbox | Details ▾".
- ~~**b.** Only in the rail layout.~~ Closed with call 1.
- **c.** No header. Instead, put Notes, Calendar and Contacts on the shared first line (call 12), so all three panels still start on one line.
- *Recommend c, the cleaner option.*
  - **Naming.** The highlighted tab names the module 48 px above, with its label.
  - **Line.** Tasks, Chat and Mail already sit on the shared first line without a header, and call 12 brings the other three onto it.
  - **Controls.** There's little for a header to hold now. DI3 put New and Search in the top bar, and list-level adds sit next to their sections (Notes' hover + on Inbox, Calendar's + on "Calendars", Tasks' "New project" row). A "+" in the header would also sit right under the top bar's New.
  - **Research.** Apps that switch modules with labelled top tabs (Linear, Notion, Gmail, Apple Mail) open the sidebar on content. Rail apps (Slack, Teams) need a header because their rail is mostly icons.
- **What would make a right.** If, in the prototype, you keep checking the top bar to know where you are. Four modules open on an inbox-like row: Tasks' Inbox, Notes' Inbox, Chat's Catch up and Mail's Inbox, and Tasks and Mail both title the centre "Inbox". The header also makes the three panels symmetric: each opens on a title.
- **Cost of a.** One row of the left panel in every module: at 1024×700 and 36 px rows, Tasks' list goes from 552 to 516 px, one row fewer. The name also repeats the highlighted tab just above.
- **With "Icons only" tabs** (Appearance → Layout → Module navigation), the name shows only in the tab's tooltip under c. That's the trade the person chose. A header that appears only in that mode would change every module's layout with a setting, so I'd not do it.
- Prototype: two frames, the same module with no header (c) and with a header (a).
- **Maciej (2026-11-30): c.** "9c". Who: Maciej. What: no header row; the left panel opens on its content. Why: the highlighted tab already names the module, and call 12 gives every module the shared first line. Rejected: a, a name header in every module (one list row less everywhere, repeats the tab).

**10 · If a: what may sit on the header's right?** *Closed with 9 c.*
- The rule I'd hold: only controls for the left panel's own list, at most two, icon-only. Never the module's tools (bottom bar), never Search or New (top bar, DI3), never a cog (settings live in Settings).
- What that gives each module, with icons that differ from the top bar's +:

| Module | Header right | Where it is today |
| --- | --- | --- |
| Tasks | New project (folder-plus) | A row at the end of Projects |
| Notes | New folder (folder-plus) | Hover + on sections |
| Calendar | Add a calendar, Calendar options (⋯) | On the "Calendars" label under the mini-month |
| Chat | New conversation (message-square-plus) | A row at the list's end |
| Contacts | Import, New contact | The People / Companies toolbar |
| Mail v4 | Nothing | — |

- **a.** Name and up to two controls, as in the table.
- **b.** The name alone; controls stay where they are.
- **c.** The controls show only while you hover the panel.
- *Recommend b:* most modules have little that belongs there, and moving controls is churn with no clear gain. Prototype: "Name + controls".

**11 · If a: does the name do anything?** *Closed with 9 c.*
- **a.** Nothing: a plain title.
- **b.** It opens a menu, like the right panel's "Details ▾", with that module's places (Archived, Deleted) or its Settings section.
- *Recommend a:* the right panel's title is a dropdown because it switches views; the left panel has nothing to switch, and a menu would hide what SidebarFooter already shows.

**12 · Line up every module's first row** (needed under c; under a, only the Contacts fix still applies)
- **Notes:** the first section label ("Favorites" or "Inbox") gets a full row's height, so its text sits on the shared first line. Later section labels keep their short height.
- **Calendar:** the mini-month's caption ("November 2026 ‹ ›") gets a full row's height, so the month name sits on the line.
- **Contacts:** drop the extra 8 px of padding, so the People / Companies switch sits on the line and the panel's inset is 8 like every other module's.
- **a.** Yes, all three, as one small fix.
- **b.** Leave them.
- *Recommend a:* it's the part of "quick identification" the cleaner option still needs: every module's panels start on one line. Prototype: "First rows: As today / Lined up" in the no-header frame, with the line drawn across.
- **Maciej (2026-11-30): a.** "12 yes". Who: Maciej. What: Notes' first section label and Calendar's month caption get a full row's height; Contacts drops its extra padding. Why: every module's three panels start on one line. Rejected: b, leave the offsets.

## Decisions

**9 · Header row at the top of the left panel?** **Maciej (2026-11-30): no (c).** See call 9 above.

**12 · Line up every module's first row?** **Maciej (2026-11-30): yes (a).** See call 12 above.

**1 · Offer a second layout (a side rail)?** **Maciej (2026-11-29): no; drop it.**
> "after seeing the layout I instantly wanted to drop it. the bottom bar will serve as home for the dock, and this layout looks weird with the bottom bar which is necessary. let's focus on left-panel header only here and forget about the alternative layout."
- Who: Maciej. What: one layout, today's top bar. Why: the rail looks wrong next to the bottom bar, and the bottom bar stays as the dock's home. Rejected: the rail as a per-device choice (1 a).
- Calls 2–8 (top bar in the rail layout, bottom bar beside the rail, rail labels, where each top-bar item goes, rail surface, the setting, onboarding) closed with it.

## Agent's choices (deferred or never drawn; revisitable)

- Header type, if 9 is a: `font-display text-base font-medium`, like the right panel's single-view title. Rejected: an eyebrow, which reads as a section label, not a title.
- The round-2 prototype draws the bars as DI3 decided them (top-right New, Search, Report a bug, bell, you; live capsules in the bottom bar's centre), with a switch back to today's bars. Why: the header will ship under those bars. Rejected: today's bars only.

## Found while reading (not this plan's to fix)

- Appearance → Layout → Module navigation: the "Icons only" hint says the active tab keeps its label, but `global.css` hides every label. For #1 Settings v2.
- The bottom bar's mode row separates actions with "·" (known from the Mail v4 review).

## History: the side rail (round 1, dropped)

Round 1 (2026-11-29) drew a Slack-style rail next to today's top bar on the real shell: [Nav layout round 1](https://claude.ai/artifact/5y3cNN3CRhyunaFidfGzrd), source [prototypes/round-1.html](./prototypes/round-1.html). Research: [research/competitors.md](./research/competitors.md).

What it found, kept for whoever asks again:
- **Space at 1024×700.** The rail traded width for height. Panels grew from 604 to 636 px tall. The centre shrank from 456 to 404 px wide with a labelled rail, or to 416 with an icon-only rail, with both side panels at their minimums.
- **Cost.** It was nothing per module, as long as modules never read the layout setting. It was two presentations per chrome item, and that cost recurs for every new item.
- **What it didn't fix.** It left the bottom bar, the most unusual part of the shell, unchanged. A labelled top bar is already as discoverable as a labelled rail.
- **Principle 48b.** The rail broke the 3×3 symmetry Maciej built Moduo around (`.design/tasks-v3/REPLAN.md`, principle 48b; call 72 A rejected an edge strip for the same reason).
