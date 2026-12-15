# Command-centre references

Research pass for the Home page as a place to run the day from: tiles with a glance and one-step actions, a centred expanded view, pages that follow the day.
Written 2026-12-08.

**Provenance**

- **Seen:** I opened the page this session and it said this. The URL is given.
- **Seen (third-party):** the official page failed, so a third-party guide stands in. Weaker than Seen.
- **Known:** prior knowledge or a search-result summary only. The page was not opened. Treat as weaker.

Pages that failed to load are listed at the end. Quotes are kept out on purpose: the fetch tool paraphrases, so wording below is mine.

---

## 1. Home Assistant (tile card, more-info dialog, sections view, Mushroom)

Closest precedent to tile → expanded view.

- **Seen** ([tile card](https://www.home-assistant.io/dashboards/tile/)): the tile shows icon, name and state. Tapping the **icon** does the one-step thing (toggle); tapping the **card** opens the more-info dialog for that one entity. A circle behind the icon signals that the icon is tappable. Extra one-step controls ("features") can sit at the bottom of the tile or inline next to the name.
- **Seen** ([sections view](https://www.home-assistant.io/dashboards/sections/)): cards sit in sections on a grid. Cards keep their size; a wider section just fits more per row. Smaller screens show fewer sections side by side. A new view starts with one empty section and an Add card button. Optional "dense" placement fills gaps at the cost of manual order.
- **Seen** ([conditional card](https://www.home-assistant.io/dashboards/conditional/)): a card or section can show only for certain users, screen widths, entity states, or a time window (after/before a time, on chosen weekdays). All conditions must hold.
- **Seen** ([2026.2 release](https://www.home-assistant.io/blog/2026/02/04/release-20262/)): a generated Home dashboard is now the default for new installs; long-time users who never customised get a prompt to switch, and the old layout stays as a template. A "For You" section surfaces newly found devices. Quick search opens with Cmd/Ctrl+K, filters by category, and old single-key shortcuts open it with a filter preselected.
- **Seen** ([Mushroom repo](https://github.com/piitaya/lovelace-mushroom)): a calm card set configured from the UI with no YAML, light and dark themes, explicitly not aimed at deep customisation. The page says nothing about tap actions or more-info. **Known:** the more-info dialog was redesigned in 2023.3 and users still complain about extra clicks and a muddled layout (forum threads, search summary only).

**What carries over to Moduo:** the icon-acts / card-opens split is exactly the tile contract we want, and time-plus-weekday conditions are a working, plain model for H36.

## 2. Android widgets (Material 3 / Material You)

- **Seen** ([widget overview](https://developer.android.com/design/ui/mobile/guides/widgets)): start by choosing one primary use case per widget. Widgets either let you act on content directly or open the full app.
- **Seen** ([sizing](https://developer.android.com/design/ui/mobile/guides/widgets/sizing), [quality guidelines](https://developer.android.com/docs/quality-guidelines/widget-quality)): design breakpoints, not one fixed size. As a widget grows, rearrange to show more content; do not scale text and icons up linearly (WL-4). If a bigger size only adds blank space, cap it (WL-4.1). Widgets must fill their grid cell edge to edge; misalignment is a main reason people remove them.
- **Seen** ([quality guidelines](https://developer.android.com/docs/quality-guidelines/widget-quality)): empty and zero states must still fill a large widget without sparse areas; before sign-in, the widget must show its use case or a call to action (WT-1). Stale content, or content that does not update after you act from the widget, is "low quality" (WT-3). Errors and loading show on the widget itself (WS-3).
- **Seen** ([layouts](https://developer.android.com/design/ui/mobile/guides/widgets/layouts), [style](https://developer.android.com/design/ui/mobile/guides/widgets/style)): canonical layouts include a checklist (clear tap targets to mark done) and an action list (on/off state as instant feedback). Toolbars drop less-used buttons as they shrink. Colour comes from the device theme and wallpaper; light and dark are both required.
- **Seen** ([adapt across form factors](https://developer.android.com/design/ui/mobile/guides/widgets/adapt)): in cars, widgets do not scroll, so put the most valuable, personal content first and offer a version that fits one surface. **Known:** Pixel's "At a Glance" (date, weather, next event, boarding pass) was not opened this session.

**What carries over to Moduo:** the no-scroll car rule and WL-4/WT-1 map one to one onto a never-scrolling 8×4 grid: reflow by size, cap pointless growth, and design every empty state at every size.

## 3. Fantastical

- **Seen** ([Mac widgets and extensions](https://flexibits.com/fantastical/help/widgets-and-extensions)): 17 widgets in four sizes. Up Next shows only your next item with detail; Event List grows with size; a one-button "Action" widget adds an event or task or searches. Each widget is set up per instance (appearance, calendar set, weather).
- **Seen** ([iOS widgets](https://flexibits.com/fantastical-ios/help/widgets)): Up Next comes in inline, circular and rectangular lock-screen sizes as well as home-screen sizes. Each widget picks its own calendar set. The page does not describe completing tasks or joining from a widget.
- **Seen** ([settings](https://flexibits.com/fantastical/help/settings)): the menu bar can show the upcoming item, the time left on the current one, and an icon when a call is about to start. A global shortcut opens the Mini Window from any app. Calendar Sets can turn on automatically at set times of day or on arriving at or leaving a place. "Time to leave" alerts.
- **Known** (search summary, pages not opened): the Mini Window is a menu-bar list of upcoming events with an input field, detachable and pinnable in front. Openings is availability-based scheduling; no guide found.

**What carries over to Moduo:** "time left on the current thing" plus "what's next" is the core now/next glance, and Calendar Sets that switch by time are a direct precedent for H36.

## 4. Sunsama

- **Seen** ([planning and shutdown](https://www.sunsama.com/features/daily-planning-and-shutdown)): the morning ritual is a short guided sequence: look back at yesterday, choose today, decide what waits, finalise, optionally share.
- **Seen** ([daily planning help](https://help.sunsama.com/docs/daily-planning)): one key (P) starts planning. First run asks you to connect tools, describe your work and set a theme per weekday. A newer agent drafts the plan; you review, undo single actions, then start the day.
- **Seen** ([shutdown changelog](https://roadmap.sunsama.com/changelog/daily-shutdown)): you pick a wrap-up time while planning; at that time a notification offers the shutdown (review, reflect, stop). Only offered to people who plan in the morning.
- **Seen** ([focus bar](https://help.sunsama.com/docs/focus-bar)): F focuses a task, Space starts its timer, a small floating bar shows the task with play, pause and check. Checking it off moves focus to the next task automatically. A global shortcut starts or stops the timer from anywhere; there is also a menu-bar version.
- The opened pages do not cover workload warnings or what happens to unfinished tasks. **Known:** it warns when planned time exceeds the day and rolls unfinished tasks forward.

**What carries over to Moduo:** the day has a start and an end, and Home can host both; "check, then focus jumps to next" is a strong one-step action for a focus or timer tile.

## 5. Amie and Notion Calendar (now/next)

- **Seen** ([Notion Calendar settings](https://www.notion.com/help/notion-calendar-settings)): the desktop menu bar lists upcoming events with quick actions to join the call or email participants. You choose how many days it covers, whether to include all-day events or events with no people or no link, and how far ahead the next event is previewed.
- **Seen** ([getting started](https://www.notion.com/help/guides/getting-started-with-notion-calendar)): a countdown appears in the menu bar before an event. N jumps to the next event, T to today, ? lists every shortcut.
- **Seen** ([amie.so](https://amie.so)): the home page now leads with an overlay at the notch (floating on Macs without one), AI that builds and reshuffles the day, and todos from other tools gathered in one place. It does not show a now/next surface or keyboard story.

**What carries over to Moduo:** the "next meeting" glance needs a countdown and a join button that appears only near start time, with filters so all-day and solo events don't crowd it out. Amie: doesn't fit as a reference for now, because the opened page is about AI recording, not a daily surface.

## 6. Raycast

- **Seen** ([action panel](https://manual.raycast.com/action-panel)): Cmd+K opens every action for the selected item; the first action runs on Enter; each action shows its shortcut on the right; actions are searchable; destructive ones are red.
- **Seen** ([aliases and hotkeys](https://manual.raycast.com/command-aliases-and-hotkeys)): any command can get a short typed alias, a global hotkey, or both; the recorder warns about conflicts; one settings list shows them all.
- **Seen** ([menu bar commands API](https://developers.raycast.com/api-reference/menu-bar-commands)): menu-bar items show key data in a short title, refresh in the background on an interval, group items in titled sections, and take per-item shortcuts while open.
- **Seen** ([manual index](https://manual.raycast.com/)): keyboard is the whole model; the root search bar is the front door.

**What carries over to Moduo:** for H37, one Cmd+K-style action list per focused tile (primary action on Enter, shortcuts shown inline) beats inventing many hidden single keys.

## 7. Arc (Spaces)

- **Seen (third-party)** ([allthings.how guide](https://allthings.how/how-to-use-spaces-in-arc-browser/)): a Space is a named context (work, personal, a project) with its own pinned tabs, its own colour and texture theme, its own icon, and optionally its own profile.
- **Seen (third-party)**: switching is fast and manual: Ctrl+number, two-finger swipe in the sidebar, Cmd+Option+arrow for next or previous, or typing the Space name in the command bar.
- **Known**: Arc never switches Space on its own by time; switching is always the person's move.

**What carries over to Moduo:** a Home page can carry an identity (name, icon, tint) and a number key, which makes "pages that follow the day" legible even when the user overrides the automatic pick.

## 8. Apple StandBy and iOS Focus pages

- **Seen** ([StandBy, Apple guide](https://support.apple.com/guide/iphone/use-standby-iph878d77632/ios)): starts when the phone is charging, on its side and locked. Three views (widgets, photos, clock) by swiping sideways, styles by swiping up and down. It remembers the preferred view per MagSafe charging spot. On the widget face, Smart Rotate changes widgets through the day. In low light it dims and goes red. Notifications can hide details until tapped.
- **Seen** ([Set up a Focus, Apple guide](https://support.apple.com/guide/iphone/set-up-a-focus-iphd6288a67f/ios)): a Focus can switch to a chosen Lock Screen and chosen Home Screen pages, can dim the Lock Screen, and can turn on by time, place or opening an app. Focus filters narrow what apps show (one mail account, one calendar).
- **Known**: Focus Home Screen pages hide the other pages while the Focus is on, and people report pages "disappearing" as a result (support-forum threads in search results).

**What carries over to Moduo:** H40 should be its own mode with few faces and a night variant that dims hard; H36 should pick a page and filter content by schedule, but must make the active page and why it was picked obvious, or pages seem to vanish.

## 9. Microsoft Outlook My Day and the Windows widgets board

- **Seen** ([My Day](https://support.microsoft.com/en-us/office/use-my-day-with-to-do-in-new-outlook-6de6ee52-751b-4405-b389-850572b15306)): one button opens a side pane from anywhere in Outlook with Calendar and To Do tabs. Calendar shows agenda or day view and has Join for online meetings. To Do lets you add, star, complete and reorder. Drag a task onto the calendar to block time. My Day clears at midnight; tasks stay in their lists.
- **Seen** ([Windows widgets](https://support.microsoft.com/en-us/help/5005227)): Win+W opens the board. Widgets come in small, medium and large; you drag by the header to rearrange and customise per widget. The news feed ("Discover") is a separate dashboard you can switch off.
- **Known** (search summary): an unpinned widget may come back when the system thinks it is relevant; the board is widely seen as news-heavy.

**What carries over to Moduo:** a daily list that empties itself at midnight is a clean "all clear" model; the Windows board is the warning: once a feed shares the surface, it stops feeling like your desk.

## 10. ClickUp, Asana, monday.com personal home pages

- **Seen** ([ClickUp My Tasks](https://help.clickup.com/hc/en-us/articles/31007956275863-My-Tasks)): a free canvas where you add, reorder, resize and remove cards, plus fixed sub-pages ("Assigned to me", "Today & Overdue") whose cards cannot be moved or removed.
- **Seen** ([ClickUp My Work card](https://help.clickup.com/hc/en-us/articles/18947060934423)): to-dos sit in Today, Overdue, Next and Unscheduled. Hover shows one-step actions (done, date, priority, assign, reorder); a + on each group creates an item with that group's date prefilled. **Seen** ([features page](https://clickup.com/features/home)): the home also carries Comments, Mentions, Reminders, Delegated, LineUp and Agenda (with join links), which is a lot of tabs for one page.
- **Seen** ([Asana help](https://help.asana.com/s/article/how-to-customize-your-home-page), [Asana Home](https://asana.com/features/project-management/home)): Customize adds, removes, reorders and resizes widgets; priorities show upcoming, overdue and completed; private notepad; minimal or colourful backgrounds. **Known** (forum, dated): only a few predefined widgets and little layout control.
- **Seen** ([monday My Work](https://support.monday.com/hc/en-us/articles/360019300579)): every item assigned to you across boards, grouped into Past dates, Today, This week, Next week, Later, Without a date, each with a count. You can edit in place or open the item card without leaving. The page itself admits people get overwhelmed and adds search and "hide done" to cope; it caps at 50 boards or 1,000 items and hides items untouched for four months.

**What carries over to Moduo:** date buckets with counts and in-place edits are the right skeleton for the expanded view; the noise comes from aggregating everything assigned to you, so Moduo's tiles should show a chosen slice, not "all my work".

## 11. Retried pages (failed last time)

- **Nothing OS:** still unavailable (see failed list). **Known** (search summary): Nothing OS 5.0 keeps the dot-matrix look but uses it less, where it adds character without hurting reading; widget colour follows the wallpaper over a monochrome base. Carries over: a display face can be the one place a characterful type treatment lives.
- **Braun clocks:** **Seen** ([braun-clocks.com](https://www.braun-clocks.com/)): the home page loads now but is a shop; it only repeats "less but better", clarity and longevity, with no detail on faces. **Known** (retailer listings): BC02/BC03 trace to Dietrich Lubs; plain dial, contrasting hands, one yellow second hand as the only accent. Carries over: one accent mark on an otherwise monochrome face.
- **Flexibits widgets:** the old URL still 404s; the help pages in section 3 replace it.

---

## Synthesis: strongest patterns

Each pattern says what it informs; the calls themselves are the designer's.

1. **The control acts, the surface opens.** On a tile, one small target does the one-step thing (toggle, check, join, start); the rest of the tile opens detail. Home Assistant's icon vs card tap, Android's checklist layout, ClickUp's hover actions, Sunsama's check-then-next. *Informs: the expanded view, H37.*

2. **Now/next is a countdown plus one just-in-time action.** Time left on the current item, the next item, and a Join that appears only near start. Filters keep all-day and solo events out. Notion Calendar, Fantastical menu bar, Outlook My Day. *Informs: the expanded view (calendar), H40 (a now/next face).*

3. **Context picks the page by plain rules, and the person can override.** Home Assistant shows cards by time window, weekday, user and screen width; Fantastical switches calendar sets by time or place; iOS Focus switches Home Screen pages and filters content on a schedule; StandBy remembers a view per charger. All are opt-in, rule-based and visible. Arc shows the override side: named, coloured contexts switched by number key. iOS's "vanishing pages" complaints show the cost of hiding which rule fired. *Informs: H36, H37.*

4. **Bigger tiles show more, not larger.** Rearrange content at size breakpoints, cap sizes that only add empty space, keep tiles flush to the grid. Android WL-4/WL-4.1, Home Assistant sections (cards keep size, wide sections fit more). *Informs: H43, tile sizing, the expanded view.*

5. **One command surface, shortcuts shown where you are.** Cmd+K lists every action for the focused thing, Enter runs the first, each action shows its key; single keys only for the few verbs used daily (next event, today, focus, timer). Raycast, Home Assistant quick search, Notion Calendar, Sunsama. *Informs: H37.*

6. **The day has a start and an end.** A short guided start (yesterday, today, what waits), a wrap-up offered at a chosen time, and a list that clears itself overnight. Sunsama planning and shutdown, Outlook My Day's midnight reset. *Informs: H36 (morning and evening pages), empty / "all clear" states.*

7. **Lists in date buckets with counts.** Overdue, Today, Next, Unscheduled (or This week / Later), each with a count and a + that prefills the date; edit in place. ClickUp My Work, monday My Work. *Informs: the expanded view (ledger rows), the tile glance (counts).*

8. **Display mode is a separate, calmer surface.** Triggered by a clear state, a few faces you swipe between, a remembered choice per place, a hard-dimmed night variant, no scrolling, most valuable thing first. StandBy, Android car widgets. *Informs: H40.*

9. **A backdrop is part of a context's identity.** Arc gives each Space a colour and texture; Asana offers minimal or colourful backgrounds; Android and Home Assistant take colour from the system theme and per-user theme. None of them let the backdrop compete with content. *Informs: H39 (and H36 if a page carries its own tint).*

10. **Empty, first run and starter content are designed, not left blank.** Empty states fill the tile at every size; before data exists the tile shows its use case or one call to action; a generated default page beats a blank canvas; first run asks about your work. Android WT-1, Home Assistant's generated Home and "For You", Sunsama's setup questions. Evidence for **starter pages by role** is thin: Home Assistant generates one default for everyone, and ClickUp pairs a free canvas with fixed, locked pages; nobody here ships per-role templates. *Informs: empty / "all clear", first run, starter pages by role.*

**Watch-out (noise):** home pages get noisy when they aggregate everything (monday's own overwhelm note and item caps, ClickUp's six tabs) or mix in a feed (Windows Discover). The calm references show a chosen slice and nothing they did not ask for.

---

## Pages that failed to load

- https://www.nothing.tech/pages/nothing-os (404 behind a region prompt, UK and US stores)
- https://nothing.tech/pages/widgets (404)
- https://nothing.community/d/61774-nothing-os-evolution (loaded but the content did not render)
- https://flexibits.com/fantastical/widgets (404 again; help pages used instead)
- https://manual.raycast.com/menu-bar-commands (404; developer API page used instead)
- https://resources.arc.net/hc/en-us/articles/19228064149143 (403, then 404)
- https://resources.arc.net/hc/en-us/articles/20595231349911-Keyboard-Shortcuts (404)
- First pass of the Apple StandBy and Focus guides returned only navigation; the article bodies were read on a second, offset fetch.
- ClickUp and monday help pages returned 403 to the plain fetch and were read through a second fetch tool.
