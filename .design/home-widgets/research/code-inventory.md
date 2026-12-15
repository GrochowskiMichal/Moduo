# Home today: code inventory

Read-only inventory, 2026-11-29, at `origin/develop` 00bea2e90. Note that `origin/maciej` is 408 commits behind develop, so some of these files differ there. `D` = `apps/app/src/features/dashboard`.

## Grid and sizes

- **The grid.** A fixed 8×4 grid that never scrolls (`D/engine/types.ts:11-12`).
  - It's CSS `grid-cols-8 grid-rows-4 gap-(--panel-gap)` (8 px) inside a `p-4` page (`D/ui/grid-canvas.tsx:90`, `dashboard-page.tsx:158`).
  - Cells are `1fr`, so they stretch with the window. There are no breakpoints and the column count never changes.
- **The four sizes.** No other spans exist (`types.ts:18-23`).

  | Size | Span | Note |
  | --- | --- | --- |
  | S | 2×2 | |
  | M | 4×2 | |
  | L | 4×4 | |
  | XL | 8×2 | Only Calendar offers it |

- **Cell sizes,** computed from the shell: 48 px top and bottom bars, `p-4` page padding, 8 px gaps. One cell = ((W − 88) / 8) × ((H − 152) / 4).

  | Window | One cell | Small (2×2) |
  | --- | --- | --- |
  | 1024×700 | 117×137 | 242×282 |
  | 1280×840 | 149×172 | 306×352 |
  | 1440×900 | 169×187 | 346×382 |
  | 2560×1440 | 309×322 | 626×652 |

  - The deleted spec's "226×128 at the minimum window" doesn't match the current shell.
  - Aspect stays within about 0.85–1.0; absolute size varies by about 2.6×.
- **The engine** (`D/engine/grid-engine.ts`). Pure, immutable and fuzz-tested.
  - Placement is first-fit.
  - Compaction runs up, then left.
  - A displaced widget moves to the nearest free slot (greedy).
  - A drop that can't fit is rejected and snaps back; it never wraps.
  - `fitAllowedSizes` shrinks a size a type no longer offers.
- **Drag.** Hand-rolled pointer events: 6 px slop, a 450 ms long-press enters edit mode, and the preview equals the commit.
- **Resize.** A size segmented control in a popover, in edit mode (`D/ui/widget-frame.tsx:89-111`). There is no drag handle.
- **Density** (`D/widget-density.ts`).
  - S is compact, M and XL are standard, L is expanded.
  - The row budget is 3, 5 or 9, plus 0, 1 or 3 for the comfortable, compact or dense app setting.
  - `use-rows-that-fit` (it measures the real height) is used only by Upcoming.
  - Lists scroll vertically inside widgets.

## The 20 widget types

| id | label | sizes (default) | acts from the tile | owner |
| --- | --- | --- | --- | --- |
| tasks | Tasks (Focus, else Open) | S M L (M) | check off with Undo, open | Tasks |
| upcoming | Upcoming | S M L (M) | open; "+n more" opens Upcoming | Tasks |
| timetracking | Time | S M L (S) | open task | Tasks |
| team | Team (load per member, plus Chat's now line) | S M L (M) | read only | Tasks + Chat |
| quick-capture | Quick capture | S M (S) | type and submit to Inbox; ⌘N focuses | Tasks |
| calendar | Today (now and next, chips) | S M XL (M) | join meeting, move to today, open | Calendar |
| notes | Notes (recent 12) | S M L (M) | open | Notes |
| email | Inbox (unread, snoozed due today, awaiting follow-up) | M L (M) | open (desktop engine data) | Mail |
| chat | Catch up | S M (M) | open Catch up | Chat |
| needs-attention | Needs attention | S M (S) | open contact | Contacts |
| reconnect | Reconnect | S M (S) | open contact | Contacts |
| recently-linked | Recently linked | S M (S) | open endpoint | Spine |
| activity | Activity (notifications) | S M L (M) | open | Spine |
| pinned | Pinned item (any entity via @ picker) | S M (S) | pick, open | Spine |
| pomodoro | Pomodoro (the shared Focus timer) | S | start, pause, stop | Focus |
| habits | Habits | S M L (M) | tick, add, remove | Home |
| clock | Clock (time zones) | S M (S) | none | Home |
| weather | Weather (open-meteo) | S M (S) | city search inline | Home |
| countdown | Countdown | S | set target inline | Home |
| soundspace | Soundspace | S M L (M) | play, pause, mix, timer | Soundspace |

- **Gates.** A permission lane (`tasks` or `notes`), or `isAvailable(caps)`, which only email uses. There is no category field.
- **Config.**
  - A popover for clock, pomodoro, tasks (projects) and team (team).
  - Inline setup for weather, countdown, pinned and soundspace.
- **Data shapes.** These pure shapers exist and are the seed of the data contracts:
  - `shapeEmailInbox` (`features/email/widget.ts`)
  - `shapeRecentNotes` (`notes/recent.ts`)
  - `shapeCatchupWidget` (`chat/catchup/widget.ts`)
  - `focusOrOpen`, `weekTime`, `teamLoad`, `upcomingForHome` (`tasks/home.ts`)
  - `shapeToday`, `now-next` (`calendar/today.ts`)
  - the habits, countdown and weather helpers in `D/`
- **Reads.** `D/context/dashboard-data-context.tsx` holds one context per source.
  - A source is read only while a widget that needs it is on the layout.
  - Tasks data comes from the shared workspace store; the rest come from runtime reads.
  - Every source keeps its last good value for the session (2026-11-25).
  - Catch up, Pomodoro, Email and Soundspace read their own module stores, against `.claude/rules/dashboard.md`.

## Persistence

- **The layout blob.** One JSONB blob per person and workspace in `dashboard_layouts` (`layout_key='home'`, column `layout_data`).
  - It's preference-class data: last write wins, with a 1 s debounced upsert.
  - It's cached on the device (localStorage on web, redb on desktop).
  - The table predates the migrations; no `CREATE TABLE` exists in `supabase/migrations`.
- **Habits.** `habits` has its own table, owner-only.
- **Contracts.** `_shared/contracts/` has no widget contract.
- **Default layout.** Tasks L, Calendar M, Quick capture S and Clock S fill all 32 cells, so adding any widget hits "This page is full". DF-15 (first-run composition) is still open.

## Pages, edit mode, chrome

- **Home's shape.** Home is full-bleed, with no side panels.
  - The bottom bar's left slot holds the page dots; in edit mode it adds + page and delete page.
  - The right slot holds Edit (a pencil), or Add widget and Done in edit mode.
  - All of this lives in `app-chrome.tsx` and is wired by window events.
- **Pages.**
  - ←/→, a sideways swipe or the dots change page.
  - The active page is remembered per device.
  - Pages have an optional `name` that the UI never shows.
- **Gallery.** A dialog with a card per type: icon, description, size control and Add. There are no previews and no drag-out.
- **Widget frame.**
  - A title row whose label opens the module.
  - A `⋯` config button on hover.
  - In edit mode, a cluster with config, resize and remove.
  - An error boundary ("Couldn't load this widget.") and a platform gate ("Available on the desktop app.").

## Native

- **Tauri tray.** It offers only Open and Quit. There is no WidgetKit, app extension or menu-bar content.
- **The native app.** `apps/native` (GPUI, Rust; approved by Mike 2026-11-28) has crates for contracts, sync-kernel, tasks-core and tasks-store, and an immutable `Arc<Snapshot>` store API. Home is step 9 of its port roadmap (`specs/native-foundation.md:23`).
- **iOS.** There is no iOS app.

## Specs and history

- **Deleted specs.** All Home specs were removed from `specs/` on 2026-11-26. They can be read from history:
  - `git show 2b6eeef9c^:specs/dashboard-rebuild.md` (DB-1…DB-8, complete)
  - `git show c2d4ad995^:specs/tasks-v3.md` §18 (TV-H1)
  - `chat-v2.md` CV-22
- **Decisions.** `docs/decisions/dashboard.md` (2026-07-08 → 2026-11-25) and the path rule `.claude/rules/dashboard.md`.
- **`.design/dashboard/BRIEF.md`** is the pre-rebuild brief (June 2026): finance tile, masonry reflow, a fluid column count. The 8×4 rebuild superseded it, so it's history.

## Drift and dead code

- **Stale comments.**
  - "16 types" (there are 20).
  - "ComingSoonWidget" (gone).
  - `dashboard_layouts.pages` (the column is `layout_data`).
  - A write-on-read comment in `use-dashboard-layout.ts:176` that `layout-repo.ts:156` contradicts.
- **Unused export.** `SHIPPED_WIDGET_TYPES` has no consumer.
- **Not built from the old spec.**
  - Gallery previews and drag-out.
  - The reject shake.
  - The empty-page "Add widgets" affordance.
  - A 1024×700 minimum window: `tauri.conf.json` sets no minWidth.
