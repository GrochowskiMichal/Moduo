# The shell today: top bar, bottom bar, panels, left-panel tops

Lane for [REPLAN.md](../REPLAN.md), 2026-11-29. Read from `origin/develop` 00bea2e90. `origin/maciej` (e566e71ef) differs in these files only in `sidebar-footer.tsx`, a 4-line change in `app-chrome.tsx`, and Notes' sidebar (develop dropped its Search row, decision 2026-11-26). Paths are under `apps/app/src/`.

## Top bar (`components/app/app-chrome.tsx`, a `<nav>`, grid `1fr auto 1fr`, `--bar-h` 48, 20 px sides)

| Slot | Item | Shape today | Notes |
| --- | --- | --- | --- |
| Left | Workspace switcher | Avatar, name, ▾ | Leads the bar; the Moduo mark was removed (Mike, 2026-11-26) |
| Centre | Module tabs: Home, Notes, Tasks, Calendar, Email, Contacts, Chat | Icon + label, 32 px tall; active = `--state-active` | Each follows its View permission; Chat shows by plan. ⌘1–7 follow this order, as does the capture's type keys. Email and Chat carry an unread dot |
| Right | Soundspace now-playing chip | Text chip, only while playing | |
| Right | Focus timer (`focus-session-chip.tsx`) | Text "4:12", pause on hover, short forms below `@2xs` | Only while a session runs |
| Right | Sync status (`sync-status.tsx`) | Text: "Offline", "2 waiting to sync" | Only when not in sync |
| Right | Help menu | Icon | Docs, Contact support, Report a bug, What's in Tasks |
| Right | Bell (`NotificationCenter`) | Icon + unread dot | |
| Right | Status menu | Avatar (two initials) | Status, Do not disturb, Settings |
| Above the bar | Trial banner, Min-build banner | Full-width strips | Transient |
| Invisible | Mail engine, email due sweep, update-on-launch, What's new, Focus follower, time-region prompt, notice deliveries | Render nothing or dialogs | Unaffected by any layout |

## Bottom bar (same file plus `global-bottom-bar.tsx`, `--bar-h` 48, 16 px sides on the panels' edge line)

- Left end: the left panel's toggle (ChevronsLeft/Right), under the left panel. On Home: the dashboard's page dots.
- Centre: Search, Quick capture, Create new, icon-only, name and key in the tooltip. A page can take the centre with a mode row (Triage, multi-select: up to six labelled actions, then More ▾) or hide a tool.
- Right end: the right panel's toggle. On Home: Edit / Add widget + Done. In Settings: nothing.

## Panels (`components/app/feature-panels-shell.tsx`)

- Three cards (`rounded-xl`, hairline border, `bg-card`), 8 px apart, 16 px from the window's sides, touching both bars.
- Left 20% (min 240, max 40%), centre 60% (min 30%), right 20% (min 280, max 40%). Below 900 px wide the side panels become sheets.
- Insets: `--panel-pad` 8 (fills), `--panel-inset` 16 (text). The centre's title sits on the side panels' first-row line (`--panel-title-top`).
- At 1024×700: panels get 604 px of height; with both side panels at their minimums the centre is 456 px wide.

## Existing setting

Settings → Appearance → Layout → **Module navigation** (per device, `data-tabs`): "Labels visible" or "Icons only". Its hint for Icons only says the active tab keeps its label, but `global.css` hides every label, the active one included.

## Top of each module's left panel

| Module | Header with the module's name | Top-row controls | First row | Bottom row |
| --- | --- | --- | --- | --- |
| Tasks (`features/tasks/ui/bucket-rail.tsx`) | None | None | "Inbox" NavRow (`--row-h`), then Focus, Upcoming, My tasks, a hairline with a hover ⋯ | SidebarFooter: Archived, Recently deleted |
| Notes (`features/notes/shell/notes-sidebar.tsx`) | None | None | "Favorites" or "Inbox" section header (`--row-h-sm`), Inbox with a hover + | SidebarFooter: Published, Archived, Deleted |
| Calendar (`features/calendar/ui/calendar-rail.tsx`) | None | Under the mini-month: "Calendars" eyebrow with + and ⋯ | Mini-month caption (`h-7`) | Booking links |
| Chat (`features/chat/shell/chat-sidebar.tsx`) | None | None | "Catch up" NavRow, then a hairline with a hover ⋯ | None ("New conversation" row in the list) |
| Contacts (`features/contacts/ui/contact-directory.tsx`) | None | People / Companies switch, Import, + ; then search; then Status, Tag, sort | The toolbar. Extra `p-2` puts its inset at 16, not 8 | None |
| Mail, desktop shell on develop (`features/email/ui/mail-rail.tsx`) | "Mail" title row | Sync, Settings cog, then a full-width New message button | Places | Connect account |
| Mail v4 (`t/maciej/mail-v4`, not merged) | **Removed** in the 2026-11-28 review | Cog, sync and New message removed with it (settings live in Settings; New is the bar's) | Places | SidebarFooter: Archived, Deleted, Spam |
| Settings | Modal with its own "Settings" eyebrow and close | — | — | — |
| Home | No left panel | — | — | — |

Consistency: no shell module has a header. Tasks and Chat match (row first, hairline ⋯). Notes, Calendar and Contacts start lower or higher, so their first line misses the line the centre's title and the right panel's title sit on. There is no shared header primitive; the right panel's title row (`components/app/right-panel.tsx`, one `--row-h` row: "View ▾" dropdown, a plain title, or "← item", actions on the right) is the only one.
