# Nav layout: an alternative side rail, and the left panel's header

## Status (re-entry point)

- **Phase:** design, round 1 sent 2026-11-29. Nothing built; read-only until Maciej ratifies.
- **Branch:** `t/maciej/nav-layout` off `origin/maciej` (e566e71ef). The code was read on `origin/develop` 00bea2e90; the shell differs between the two only in small ways (see [research/current-shell.md](./research/current-shell.md)).
- **Prototype:** round 1, [Nav layout round 1](https://claude.ai/artifact/5y3cNN3CRhyunaFidfGzrd) (both layouts, 1024×700 and 1600×900, header variants). Source: [prototypes/round-1.html](./prototypes/round-1.html).
- **Open:** calls 1–11, all of round 1. ★ = load-bearing: 1, 2, 3, 9.
- **Next:** record his answers under each call, then round 2 (only what his answers open), then the spec (`specs/nav-layout.md`) and blocks.
- **Mini-project:** #7 of the hub "Moduo mini-projects". Seams: #5 command bar (⌘1–7, keyboard grammar), #1 Settings v2 (where the switch lives), #2 dock / island (may take top-bar items), #6 themes (rail surface tokens).

## The ask, in his words

> "I want to explore if adding an alternative main navigation layout to the app makes sense. The current one is something I really like and care about, but I can imagine that it could be a bit less intuitive for some people. I don't want to replace the current one, but consider adding an alternative one that would be changed in settings. The one I'm considering is basically taking the top bar and placing it as a thin line to the left of the left panel, kinda looking like slack's nav - workspace at the top, modules below it, user at the bottom. Not sure what would happen to the current bottom bar and whether maintaining something like that makes sense."

> "Alongside that, I want to make a decision about the top part of the left panel on all modules - I want to figure out whether it needs the module name with potential additional module controls or not. Some apps have the heading there, some don't. I'm happy to go with the cleaner option, but with most modules looking similar I think it could help with quick identification and give us a bit of space if we need any controls on the right side of the module name."

## What's at stake

- **Principle 48b** (`.design/tasks-v3/REPLAN.md`, 2026-10-10, his words): "Moduo's symmetry and the '3 vertical, 3 horizontal' layout is something I really care about… top bar is the global stuff, middle area is the module and context, bottom area are tools related to the viewed module… it's the love for this layout that made me work on Moduo."
- **Call 72 A, rejected** (round 2b): a right-edge icon strip for switching panel views, because "this breaks it". A side rail is the same kind of thing on the left, so this plan treats it as an exception he is choosing to explore, not as a reversal of 48b. The default stays 48b's layout.

### What the rail layout breaks, and what it keeps

| | Top bar (today) | Side rail |
| --- | --- | --- |
| Rows | Top bar, panels, bottom bar: 3 | Panels, bottom bar: 2 |
| Columns | Left, centre, right: 3 | Rail, left, centre, right: 4 (the rail is flat, on the background, so it reads as chrome, not a 4th panel) |
| Symmetry | Both axes | Lost on both: a column on the left with nothing on the right, and no row on top to mirror the bottom bar |
| "Top = global" | Global items in one row | Global items at the rail's foot (call 5) |
| "Bottom = the module's tools" | Kept | Kept unchanged (call 3) |
| Toggles under their panels | Yes | Yes, if the rail runs full height (call 3) |
| Height for panels at 1024×700 | 604 px | 636 px (+32, +5%); the window's 16 px top edge returns |
| Centre width at 1024, side panels at their minimums (240, 280) | 456 px | 404 px with a labelled rail (64), 416 with an icon-only rail (52): −11% / −9% |
| Home | Full-bleed under the top bar | Full-bleed right of the rail; page dots and Edit stay in the bottom bar |

The rail trades about 48 px of width for 32 px of height. At 1024 that makes a centre about 404 px wide with both side panels open; Tasks' Display menu, Calendar's week and Mail's reader will feel it first.

### What it costs to keep two layouts

- **Per module: nothing**, provided modules never know which layout is on. The panels (`FeaturePanelsShell`), the bottom bar and its modes, and every module's left/centre/right are identical in both. A lint boundary keeps `features/**` from reading the layout setting.
- **Per chrome item: two presentations.** Today that's 8 items (workspace switcher, module tabs, Soundspace chip, Focus timer, sync status, Help, bell, status menu). Each gets a `bar` and a `rail` form and opens its menu downward or to the right. Every future chrome item (and anything #2's dock/island adds) pays this twice.
- **QA and docs: twice for the chrome.** Two Storybook stories and two 1024×700 screenshots per chrome change; onboarding and Help screenshots in the default layout only.
- **How it's built:** one shell with slots, not a fork. `AppChrome` lists its chrome items once, as slots (workspace, modules, status items, help, bell, account). Two arrangements place them: `TopBar` (today's row) and `SideRail` (a column). The grid around the panels switches between `rows: bar / panels / bar` and `columns: rail / panels` with the bottom bar beside the rail. Popovers take their side from the arrangement. ⌘1–7, ⌘⇧W and every shortcut are untouched (#5 owns the registry). Three blocks: (1) the slot refactor, with no visible change; (2) the rail arrangement and the setting; (3) the left-panel header primitive and its adoption (calls 9–11; independent of the rail).

## Round 1 calls

### Part A: the side rail

**1 ★ · Should Moduo offer a second layout at all?**
- What the rail fixes: modules in a list people know from Slack, Teams and Outlook; workspaces visible as a tile at the top; 32 px more height. What it doesn't fix: what's unusual about Moduo today is mostly the bottom bar (Search, Capture and New at the bottom, panel toggles in its corners), and that bar stays the same in both layouts. Labelled top tabs are already as discoverable as a labelled rail ([research](./research/competitors.md), point 4).
- **a.** Yes: build the rail as a per-device choice, default stays the top bar, with the cost ceiling above (modules never branch).
- **b.** Not now: keep one layout. Spend the effort on what people find unclear today, once we know what that is (first-run hints for the bottom bar, labels on its centre buttons as a setting).
- **c.** Park it until dogfood or alpha users ask, and decide the header (Part B) on its own now.
- *Recommend a, if your "less intuitive for some people" is about where modules are; b if it's about the bottom bar.* The rail costs little per module but forever per chrome item, so it earns its place only when the thing it fixes is the thing people stumble on. **Question back to you:** what do you picture "some people" finding unintuitive today?

**2 ★ · In the rail layout, what happens to the top bar?**
- **a.** It goes. Everything in it moves to the rail (call 5); the panels start 16 px from the window's top edge.
- **b.** A slim top bar stays for the global items (Focus timer, Help, bell, avatar); the rail holds the workspace and modules only. This is Slack's and Teams' shape, but they keep the bar for search, which Moduo keeps in the bottom bar, so ours would be a near-empty row.
- *Recommend a:* the reason to switch is one place for navigation and the height back; b keeps three rows but adds a fourth column, the worst of both. Prototype: the "Top bar in rail layout" switch.

**3 ★ · In the rail layout, where does the bottom bar sit?**
- **a.** The rail runs full height; the bottom bar starts at the rail's edge. The left toggle stays under the left panel, the centre tools stay under the centre, and the avatar at the rail's foot sits on the bottom bar's line.
- **b.** The bottom bar runs the full width under the rail. The left toggle ends up under the rail, not under its panel.
- **c.** Fold the bottom bar's centre (Search, Capture, New) into the rail like Slack's Create button, and keep only the toggles and modes at the bottom.
- *Recommend a:* the bottom bar is the module's tools (48b), so it stays exactly as it is in both layouts, which is also what keeps the per-module cost at zero. c splits the module's tools across two places. Prototype: "Bottom bar" switch in the rail frame.

**4 · How do modules look in the rail?**
- **a.** Icon with a small label under it (Slack, Teams), rail 64 px.
- **b.** Icon only, name and key in the tooltip (Discord), rail 52 px.
- **c.** Follow the existing Module navigation setting: "Labels visible" gives a, "Icons only" gives b.
- *Recommend c,* defaulting to labels: labels are what makes navigation discoverable, and the setting already exists per device. Text never rotates; labels sit under the icon, horizontal.

**5 · In the rail layout, where does each top-bar item go?** (with call 2 a)
- Top of the rail: the workspace switcher as a square tile with the workspace's initial; its menu opens to the right. Then the modules, unread dots as today.
- Foot of the rail, bottom to top: avatar (status menu), bell, Help. Above them, only while active: Focus timer (a timer icon with the time under it, "4:12", pause on hover), Soundspace (its icon, the track in a popover), sync status (a cloud icon, "2 waiting to sync" in its tooltip).
- Trial and min-build banners: a full-width strip above everything, as today.
- **a.** As listed. **b.** Move the Focus timer and Soundspace into the bottom bar's centre while they run. **c.** Hand Focus and Soundspace to mini-project #2's dock / island, in both layouts.
- *Recommend a for now,* and revisit if #2 lands a dock that takes them in both layouts. b breaks "bottom = the module's tools": a Focus session runs across modules. Prototype: "Focus running" switch.

**6 · What is the rail made of?**
- **a.** Flat on the window's background, like both bars: chrome, not a panel.
- **b.** A fourth card, like the panels.
- *Recommend a:* a card would turn the middle row into four panels. The rail uses existing tokens only (`--background`, `--state-active`, `--state-hover`); #6's second dark theme re-tints it with the bars.

**7 · Where does the switch live, and what's it called?**
- Today: Appearance → Layout → **Module navigation**, per device: "Labels visible" / "Icons only".
- **a.** Extend that row into **Navigation**, two choices side by side: Position (Top bar / Side rail) and Labels (Shown / Icons only), each with a small picture of the layout.
- **b.** A separate "Layout" row with Top bar / Side rail, leaving Module navigation as it is.
- *Recommend a:* one row for one concept, per device like today. Settings v2 (#1) owns where the row ends up. While there: the "Icons only" hint is wrong today (it says the active tab keeps its label; it doesn't).

**8 · Does anyone get asked which layout they want?**
- **a.** No. The top bar is the default; the rail is in Settings only.
- **b.** Offer it once in onboarding (#3's flow).
- **c.** Mention it in Help → "Change the layout".
- *Recommend a,* with c later if people ask: quiet by default, and onboarding already asks enough.

### Part B: the left panel's header

**9 ★ · Should the left panel open with a header row?**
- Today no module has one (desktop Mail did; its "Mail" title row went in the Mail v4 review on 2026-11-28, together with the cog it held). The right panel already opens with a title row ("Details ▾"), and the centre's title sits on that same line. Notes, Calendar and Contacts start off that line today; Tasks and Chat are on it.
- **a.** Yes, in every module, in both layouts: the module's name in one `--row-h` row, aligned with the right panel's title row and the centre's title, so the middle row reads "Tasks | Inbox | Details ▾".
- **b.** Only in the rail layout. With an icon-only rail the module's name is written nowhere; with the top bar, the active tab names it 48 px above.
- **c.** None. Modules open on content (Linear, Notion, Tasks today).
- *Recommend a.* It names the module where your eye is, which matters most when Tasks, Chat and Notes all open on a similar list; it puts all three panels' first lines on one line, so Notes, Calendar and Contacts line up; and it's one shape in both layouts, so modules don't branch. The cost: one row (36 px at comfortable, 28 at dense) above every list, and in the top-bar layout the name appears twice, which is the kind of duplicate you dropped from Mail. If that duplicate bothers you in the prototype, b is the fallback. Prototype: the "Left-panel header" switch.

**10 · What may sit on the header's right?** (with 9 a or b)
- The rule I'd hold: only controls for the left panel's own list (add a place to it, filter it), at most two, icon-only. Never the module's tools (those are the bottom bar's, 48b), never a cog (settings live in Settings), never a second New.
- What that gives each module:

| Module | Header right |
| --- | --- |
| Tasks | + New project (today a row at the end of Projects) |
| Notes | + New folder |
| Calendar | + Add a calendar, ⋯ Calendar options (today on the "Calendars" eyebrow under the mini-month) |
| Chat | + New conversation (today a row at the list's end) |
| Contacts | Import, + New contact (today on the People / Companies toolbar) |
| Mail v4 | Nothing |

- **a.** Name and up to two controls, as in the table. **b.** The name alone; controls stay where they are. **c.** The controls only show while you hover the panel.
- *Recommend b first:* most modules have little that belongs there, and moving controls is churn with no clear gain; the header's value is naming and alignment. The table is there so you can see what a would mean. Prototype: "Name + controls".

**11 · Does the name do anything?**
- **a.** Nothing: a plain title.
- **b.** It opens a menu, like the right panel's "Details ▾": that module's places (Archived, Deleted) or its Settings section.
- **c.** It's a module switcher (Notion's tabs-in-the-sidebar idea), which would be a third navigation layout.
- *Recommend a:* the right panel's title is a dropdown because it switches views; the left panel has nothing like that to switch, and a menu would hide what SidebarFooter already shows.

## Decisions

None yet.

## Agent's choices (deferred or never drawn; revisitable)

- Rail widths 64 (labels) and 52 (icons), items 40 px tall; the rail's top tile aligns with the panels' top edge. Why: matches the 32 px control rung plus label. Rejected: Slack's 70+ px rail, too wide for 1024.
- In the rail layout, panels sit 16 px from the window's top, the window-edge rule (decision 2026-10-16). Rejected: touching the top edge.
- Header type: `font-display text-base font-medium`, as the right panel's single-view title. Rejected: an eyebrow, which reads as a section label, not a title.
