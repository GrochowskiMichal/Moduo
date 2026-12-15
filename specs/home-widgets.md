# Spec: Home widgets

> Status: **Draft** (waiting on the designer's approval of the blocks; HW-0 draws group 5 and HW-D1…D7 are Mike's data reads, see *Execution blocks*) · Owner: maciej · Related: `.design/home-widgets/REPLAN.md` (every call H1–H79), `.design/home-widgets/round-2-catalogue.md` (W01–W60), the widget studio (`.design/home-widgets/prototypes/widget-studio.html`, published at https://claude.ai/artifact/JUxQvZorTjWVnKSYKohmCh), `docs/moduo-module-contract.md`

## Scope

This rebuilds Home's widgets as the re-plan settled them. Every widget the studio drew is built to its drawing, at every size it has and in all seven windows (1024×700 to 5120×1440). Home gets the pieces that make it a place you run your day from:

- six sizes on the 8×4 grid;
- one expanded view per widget;
- a gallery in the same box;
- resize by dragging a corner;
- pages with names, a scope and a "when";
- the six starter pages;
- full keyboard use.

**Who it's for:** everyone who opens Moduo, since Home is `/`.

**Why now:** every call in the re-plan is answered (H1–H79). The studio's groups 1–4 and Inbox are settled.

**Not covered here:** this spec doesn't restate the designs. The REPLAN, the catalogue and the studio are the design; each block brief names the frames it builds. Native Home is out (H12 a: design with native in mind, build only Home in the web app).

**Rollout:** no other people use the app yet. Each block replaces today's Home directly, with no flag (H79). So Home must work after every block.

## Product behavior & UX

The design lives in the studio and the REPLAN. This section names the rules every block shares. Each block's brief points at its own frames.

**The grid and sizes (H1 c, H43, H44)**
- The grid is 8×4 and never scrolls. Cells stretch to the window.
- Tiles use `--radius-xl`; boxes inside them use `--radius-md`.
- Six sizes: Small 1×1, Medium 2×1, Large 2×2, Extra large 4×2, Big 4×4, Wide 8×2. Each widget offers only the sizes it was drawn at.

**Fitting (§11.1, H55 a, H63 a, P1–P5)**
- A widget picks its layout from its size in pixels, not cells. Bigger shows more: first more items, then more about each item.
- Rows keep their height and stack from the top. "N more" and a widget's buttons are pinned to the bottom edge. Never "1 more": show the row instead, or drop one more.
- Below 160 px tall the title row hides and the "more" line carries the name ("Focus, 7 more").
- From 860 px inside the tile, a list splits:
  - widgets with a next thing put it large on the left with its one action (H56 a);
  - the others put their key number there.
- From 1700 px inside, rows go to two columns.
- A small tile wider than about 1.7× its height lays out side by side (rule 8).
- Text never scales with the window. Only big numbers do, snapping to 32, 48, 64, 88 or 120 px (H63 a).
- Nothing under 11 px.
- In a second line, the date or time comes first and keeps its width.
- Only names are strong in a row (H53 a).
- Task titles are 15 px, as in Tasks (H67 a).
- Row numbers follow the app font (H45, R45). Faces and big numbers keep their own font.
- No middle dot anywhere. No digest lines. "Updated" shows only when data is stale (P4).
- Meaning never rests on colour alone; everything works in monochrome (P2).
- Every row is a link. Hit targets are at least 28 px (P3).

**States, designed once (catalogue §3 fixes 1–4, H52 a, H57 a)**
- The states are loading, empty, error, offline or stale, no access, not connected, and Moduo on the web.
- Empty and error states are centred and quiet, with no full stop. They use a line illustration drawn from the app's greys (H52 a) and the module's own words.
- No motion anywhere (H62 b).

**Three depths (H5 → H20 a, H21 b, H22–H27)**
1. **Tile.** Any click on a tile expands it, except a one-step control (check a task, Join, Start, tick a habit). ⌘-click and the title go to the module.
2. **Expanded.** One centred box of about 960×640 over a dimmed Home. It holds the full list, the one-step actions and quick edits, and the widget's settings beside its live tile. There is no item detail. Every widget expands (H25 a).
3. **Module.** "Open in <module>" leaves Home.

A checked task stays in place, struck through, until you leave the view (H27 a).

**Settings (H17 b, H24 a, catalogue fix 4)**
- Settings live only in the expanded view. A tile's ⋯ opens them there.
- An unset widget shows one "Set up" button.
- Settings hold: rename the widget, hide its title row, its sizes (the keyboard path for H60 a), and the widget's own options.

**Edit mode**
- Long-press or Edit in the bottom bar, as today.
- Drag to move. Drag the corner to resize, snapping to the widget's sizes with the size shown (H60 a).
- The gallery opens in the same centred box (H59 a). It's grouped by module, then "Across modules", then "Extras" (H18, H29), with live previews. Click or drag to place.

**Pages**
- Names on demand (H7 b).
- A page can have a scope: a project, client, person or tag (H6 b). Scoped widgets follow it, and Quick capture captures into it.
- A page can have a "when" (H36 b): weekday mornings, evenings, focusing, in a meeting. Home opens on the matching page and never switches while you're looking. The active rule shows on the page dots.

**First run (H8, H61 a, W51)**
- Onboarding's role picks one of six starter pages.
- Getting started takes the top-right 2×2 on the first Home.
- "A team" swaps Team now into the bottom right.

**Keyboard (H37 b, H14 a)**
- Every tile, row and control is reachable by keys, and focus shows a ring (drawn in group 1).
- ⌘N stays with the capture bar.

**Agents (H41 b)**
- Board and Agent output pin are offered only while agents are on for the workspace.
- While agents are off, nothing about agents shows on Home.

## Edge cases

- **A saved layout from today** (version 1, sizes S/M/L/XL) opens as version 2 with the same tiles in the same places: S→Large, M→Extra large, L→Big, XL→Wide. Old kinds keep working until the block that replaces each one lands.
- **A kind is replaced by its widget block** (for example `pomodoro`→Focus timer): saved tiles become the new kind at the nearest offered size that fits in place, the cells it frees stay empty, and if no offered size fits there it moves to the first page with room. Two tiles merging into one kind (Needs attention and Reconnect) keep the first and free the second.
- **A newer client saved a widget kind an older client doesn't know.** The older client keeps it in the layout and draws a quiet "Update Moduo to see this widget". It never drops it (last write wins would erase it).
- **A widget's saved size it no longer offers** snaps to its nearest offered size that fits; if none fits, it moves to the next page with room.
- **A source fails.** The widget keeps its last good value and shows "Updated <time>". With no value at all it shows the error state with Retry, never the cheerful empty state.
- **View-only access** to the module: one-step controls are hidden, and rows still open.
- **No access to the module:** the no-access state.
- **Moduo on the web** for desktop-only data (Inbox, mail parts of Waiting on and On my plate, Pick up's drafts): the web state ("Mail lives on your Mac.", Open Moduo for Mac).
- **Agents switched off** while Board or Agent output pin is placed: the tile disappears from Home but stays in the saved layout, and comes back if agents come back.
- **A scoped page whose scope is deleted or you lost access to:** the page shows a quiet line "This client is gone" with Change scope. Widgets fall back to unscoped.
- **Two "when" rules match:** the first page in order wins. An open Home never switches.
- **A countdown that passed:** says so quietly ("Passed 2 days ago") with Count up or Remove; never flips on its own (H77 a).
- **A checked task** stays struck through until the view is left (H27 a). Undo is in the toast.
- **Window resize mid-view:** layouts re-pick with no animation (H62 b).
- **Fonts not loaded yet** for a face: the face draws in the app font, then swaps once the face font loads. The fit is re-measured after the font loads.
- **Reduced motion, high contrast, monochrome theme:** nothing depends on motion or colour alone.

## Acceptance criteria

- **AC1** — Home offers six sizes (1×1, 2×1, 2×2, 4×2, 4×4, 8×2) on the 8×4 grid, and cells stretch at every window. Once a widget's block lands, it offers exactly the sizes the studio drew for it.
- **AC2** — After every block, a saved layout opens with every widget kept, unknown kinds included: in the same place, or, for a replaced kind, as its successor at the nearest offered size that fits (moved to the first page with room only when none fits).
- **AC3** — Every widget, at every size it offers, in all seven windows, both densities and with title rows on and off, passes the fit check:
  - nothing is cut off;
  - no text is under 11 px;
  - no row is taller than its text;
  - no "1 more";
  - no number, time or button label is clipped.
- **AC4** — Each widget matches its studio frames: layout per size, rows, wide split, states and wording. Its screenshot compare at 1440×900 shows no unexplained difference.
- **AC5** — Every widget has its states (loading, empty, error, stale, no access, not connected or web where it applies), centred and quiet, with a line illustration and no full stop.
- **AC6** — A click anywhere on a tile except a one-step control opens its expanded view: one centred box over a dimmed Home, with the full list, the one-step actions, quick edits and settings beside the live tile. ⌘-click and the title open the module.
- **AC7** — Settings live in the expanded view. You can rename a widget, hide its title row and pick its size there. An unset widget shows one "Set up".
- **AC8** — In edit mode, dragging a corner resizes the widget, snapping to its offered sizes with the size shown. The gallery opens in the same box, grouped by module, "Across modules" and "Extras", with live previews. A widget is placed by click or drag.
- **AC9** — A page can be named, scoped to a project, client, person or tag, and given a "when". Scoped widgets show only that scope. Home opens on the matching page and never switches while open.
- **AC10** — A new person's first Home is the starter page for their onboarding role, with Getting started at the top right. "A team" swaps in Team now.
- **AC11** — Every tile, row and control can be reached and used from the keyboard, with a visible focus ring. The keys live in the one key table and can be rebound.
- **AC12** — Board and Agent output pin appear in the gallery and on Home only while agents are on for the workspace.
- **AC13** — A failed source keeps its last value with "Updated <time>". A first failure shows the error state with Retry.
- **AC14** — No middle dot, no emoji, no digest line and no motion on Home. Big numbers snap to the five steps.
- **AC15** — Faces (Clock, Weather, Countdown) offer their faces, the app font plus eight face fonts, and three weights (Light by default). Faces have no title row (H75 a).

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `features/dashboard/engine/grid-engine.test.ts` · "six sizes" | AC1 | Each size has the right span, and placement, push and compaction work for 1×1 and 8×2 |
| `features/dashboard/engine/layout-v2.test.ts` · "v1 opens as v2" | AC2 | A v1 layout comes back with the same kinds, positions and mapped sizes |
| `features/dashboard/engine/layout-v2.test.ts` · "replace a kind" | AC2 | A replaced kind becomes its successor at the nearest fitting size, or moves to a page with room |
| `features/dashboard/engine/layout-v2.test.ts` · "unknown kinds survive" | AC2 | A kind this client doesn't know is kept through load and save |
| `features/dashboard/kit/fit.test.ts` · "fit rules" | AC3, AC14 | Rows fit by height, never "1 more", the title hides below 160 px, splits at 860 and 1700, numbers snap to five steps |
| `e2e/tests/visual/home-fit.spec.ts` · "<widget> fits everywhere" | AC3 | Every widget story at every size × 7 windows × density × title row passes the studio's DOM check |
| `e2e/tests/visual/home-widgets.spec.ts` · "<widget> matches its frame" | AC4 | Screenshot of each widget story at 1440×900 against its baseline |
| `features/dashboard/kit/states.test.tsx` · "states" | AC5, AC13 | Each state renders centred with its illustration and no full stop; an error with a last value shows "Updated" |
| `features/dashboard/ui/expanded-view.test.tsx` · "click model" | AC6, AC7 | Tile click expands; a one-step control doesn't; ⌘-click and title navigate; settings rename and hide the title |
| `e2e/tests/home-edit.spec.ts` · "resize and gallery" | AC8 | Corner drag snaps to offered sizes; the gallery places a widget by click and by drag |
| `features/dashboard/engine/pages.test.ts` · "scope and when" | AC9 | A scoped page filters its sources; the "when" picks the opening page and never switches an open Home |
| `features/dashboard/engine/starter-pages.test.ts` · "six roles" | AC10 | Each onboarding role seeds its page, which fills 32 cells; "a team" swaps in Team now |
| `e2e/tests/home-keys.spec.ts` · "keyboard" | AC11 | Arrows move between tiles, Enter expands, Space runs the one-step control, Esc closes, the ring shows |
| `features/dashboard/registry/catalog.test.ts` · "agents gate" | AC12 | Board and Agent output pin are absent from the gallery and Home while agents are off |
| `features/dashboard/kit/copy.test.ts` · "no dot, no full stop" | AC14 | No "·" in any widget string; empty-state strings end without a full stop |
| `features/dashboard/faces/faces.test.ts` · "faces" | AC15 | Each face offers its fonts and weights; Light is the default; faces have no title row |
| One unit test per shaper (named in each widget brief) | AC4 | The widget's pure shaper turns module data into exactly the rows its frames show |

## Assumptions & technical decisions

Each entry gives who decided it, what, why, and the rejected alternative. Everything here is the agent's choice, deferred: confirmed for building, revisitable.

1. **React first, native later.** Built in `apps/app` (the web and desktop app). The GPUI port reaches Home at step 9 (`specs/native-foundation.md`).
   - Why: H12 a, and `apps/native` has no Home yet.
   - Rejected: building native renderers now.
2. **The re-plan's §5 data contract, cut to what the web app needs.**
   - Each widget gets a pure shaper with a typed `WidgetSnapshot` (`{kind, size, generatedAt, staleAfter, state, payload, actions, links}`).
   - Widget kinds, sizes, states (`ok | empty | signedOut | error | noAccess`) and actions (`task.complete | focus.toggle | calendar.join | habit.tick | capture.open`) are one const array each in `features/dashboard/engine/types.ts`, where kinds and sizes already live.
   - Why: it's ready for native and keeps renderers dumb.
   - Rejected: the snapshot endpoint, the App Group and native renderers. Those wait for native and stay Mike's to confirm.
3. **The widget vocabularies stay in the app, not in `_shared/contracts`.**
   - They exist only inside the client's own `dashboard_layouts.layout_data` blob, which no server code reads. `.claude/rules/contracts.md` keeps opaque client prefs as open strings outside the contracts folder, so rule 4 (contracts plus a CHECK) doesn't apply.
   - If native or a server ever reads them, they move to contracts with Mike.
   - The sanitizer keeps unknown kinds rather than dropping them.
   - Rejected: a contracts vocabulary with a JSONB CHECK, which would reject a newer client's layout and break the contracts rule.
4. **Layout version 2 in the same blob and table.**
   - The layout gains:
     - spans for the six sizes;
     - `page.name`, `page.scope` (`{kind: project|client|person|tag, id}`) and `page.when` (a rule);
     - an optional `stack` field, unused (H9 later).
   - Version 1 converts on read; the first save writes version 2.
   - No migration: `dashboard_layouts` has no migration of its own in this repo (`.claude/rules/dashboard.md`).
   - Rejected: per-page rows, which would mean a new table and a sync change for no product gain.
5. **Data through the Home data context only** (`useDashboardSource`, presence-gated, `sessionResources`).
   - New sources are added to `context/dashboard-data-context.tsx`.
   - Weather becomes a source too, so it keeps its last value.
   - When `specs/data-plane.md` lands, sources follow its Conductor. Nothing here blocks on it.
   - Rejected: module hooks, which have side effects and are forbidden by `.claude/rules/dashboard.md`.
6. **Big numbers measured in the DOM, sized by tokens.**
   - New tokens `--text-display-32/48/64/88/120`, used as classes.
   - A `useFitBig` hook picks the largest step that fits by measuring a hidden span with tabular digits, as the studio does (`studio-group4.js:66-100`).
   - Rejected: canvas `measureText`, which ran 1–3 px short on tabular digits in the studio; inline pixel sizes, which the tokens lint blocks.
7. **Face fonts bundled and loaded lazily.**
   - The eight face fonts come from `@fontsource`/`@fontsource-variable` packages, all OFL: Geist, Geist Mono, Fraunces, Big Shoulders Display, Nunito, Bodoni Moda, Space Grotesk, Unbounded.
   - Each is imported dynamically when a face first uses it.
   - Rejected: Google's CDN, which breaks desktop offline and is a privacy leak.
8. **Clock day bands use bundled zone coordinates.**
   - Clock's Day and World faces need sunrise and sunset per zone. A small solar function uses the coordinates in the tz database's `zone1970.tab`, bundled as JSON.
   - Weather asks open-meteo for daily sunrise and sunset.
   - Rejected: a geocoding call per clock.
9. **The fit check ported from the studio** as a Playwright test on Storybook stories (`e2e/tests/visual/`, the visual project).
   - Each widget ships a story per size with fixture data.
   - The kit's pure rules (`fitRows`, `fitBig` steps, `snap`, the thresholds 160, 860 and 1700, rule 8) live in `features/dashboard/kit/fit.ts` with unit tests.
   - Rejected: snapshot-only checks, which can't see clipping.
10. **Keys in the one key table** (`lib/keymap/commands.json`, built by SN-1), rebindable through SN-2. The command-bar project owns key choices (REPLAN §13.4); these are proposed defaults for it to confirm.
    - Home's defaults:
      - arrows move between tiles;
      - Enter expands;
      - Space runs a tile's one-step control;
      - ⌘↵ opens in the module;
      - Esc closes;
      - E toggles edit mode;
      - [ and ] turn pages (← → stay).
    - Rejected: hard-coded handlers.
11. **The expanded view is one component** (`ui/expanded-view.tsx`) with a slot per widget, built on the dialog primitive (Radix, already wrapped).
    - Rejected: a route per widget, which would break no-new-routes (rule 7).
12. **Old kinds are replaced one block at a time**, each by the block that builds its successor, never earlier:
    - `tasks`→focus (HW-10), `pomodoro`→focus-timer (HW-11), `calendar`→today (HW-12), `notes`→recent-notes (HW-36), `email`→inbox (HW-18), `chat`→catch-up (HW-25), `timetracking`→time (HW-43);
    - `needs-attention` and `reconnect`→people-to-reach (HW-22; the first kept, the second's cells freed);
    - `recently-linked`→activity (HW-35, H71 a), `pinned`→hub (HW-30, its smallest size);
    - `team`, `upcoming`, `clock`, `weather`, `countdown`, `quick-capture`, `habits`, `soundspace` and `board` keep their kind.
    - Why: Home must work after every block (H79).
    - Rejected: mapping every kind in HW-1, which would show bodies that don't exist yet.
13. **Decisions this supersedes** (marked superseded in `docs/decisions/dashboard.md` by HW-1 and HW-3):
    - the original rebuild's S/M/L/XL presets (`:43`, DB-1's preset sizes);
    - DB-6/7's inline config (Weather, Countdown, Pinned and Soundspace move into settings in the expanded view);
    - DB-8's "⋯ popovers only for Clock, Pomodoro and Tasks";
    - DB-4's version-1 blob, which gains version 2.
    
    Kept: the 8×4 grid, no header, hand-rolled drag, the bottom-bar Edit and dots, the session cache.
14. **Inbox rows read Mail's own row.** HW-18 extends `EmailInboxThreadRow` (`features/email/widget.ts`) from the desktop mail engine's `MailThreadRow` fields: snippet, message count, unread, attachment and invite flags, follow-up due, and per-account `syncState`. REPLAN §12.2 filed this for Mike; it's app code over fields the engine already has, so the agent proposes building it in HW-18, with Mike's review on the PR.
15. **Seven reads don't exist yet; each is a block for Mike (HW-D1…D7)**, and the widget waits on it:
    - D1, decisions across the channels the reader can see (today `listDecisions(channelId)`, `lib/runtime.chat.supabase.ts:677`, is per channel; this touches chat privacy);
    - D2, a client's touches per day over 26 weeks (the same activity rows as `computeLastTouch`, `features/contacts/company.ts:143`);
    - D3, an agent's latest result (`lib/runtime.types.anw.ts` has runs and a progress line, no result);
    - D4, unread per client (chat and mail) for Portfolio;
    - D5, the last mail and chat with a meeting's people;
    - D6, "left off" items: a note mid-edit and an unsent draft;
    - D7, a Notes folder (or saved list) read for View (`lib/runtime.types.notes.ts` has `recent` only).
    - Why: data shapes and server reads are Mike's (systems), and the briefs can't name a source that doesn't exist.
    - Rejected: shaping from raw tables on the client.
16. **Derived on the client from data Home already loads:** Close the day's "tasks to roll" (open tasks whose scheduled time has passed, the same rule as the MCP `tasks_drift`), On my plate's chat part (the reader's `chat_catchup` rows, `lib/runtime.web.catchup-live.ts`), Countdown to a booking (`lib/runtime.types.calendar.ts:209`), Getting started's steps (tasks, calendar accounts, workspace members).
17. **Waiting on and On my plate ship from the data that exists:**
    - waiting tasks, mail "Remind me if no reply" (`followUpAt`), handoffs, @mentions and Catch up.
    
    The two new inputs (chat questions with no reply; mail that needs your reply) are later work in Chat and Mail, not here (catalogue §2).

## Execution blocks

Order follows H15 a: the kit first, then widgets group by group. Home works after every block.

- **HW-0 draws group 5** in the studio. He asked for Upcoming, Agenda, Month and Pinned note (H78). The agent adds, as its own proposal, the page-level pieces drawn so far only as small mock-ups or not at all: the gallery and resize at true size, naming and scoping a page, a page's "when", and renaming a widget. Blocks that build those wait on HW-0.
- **HW-D1…D7 are Mike's** (assumption 15): each adds one read a widget needs. They're specced by Mike in engineer mode before they start.

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| HW-0 | Group 5 drawings | Studio frames for Upcoming, Agenda, Month, Pinned note, gallery, resize, page name, scope, when, rename | — | — |
| HW-1 | Six sizes and layout v2 | Size table, layout v2 with v1 read, old kinds kept | AC1, AC2 | — |
| HW-2 | The widget kit | Fit rules, display tokens, states, illustrations, focus ring, fit test harness | AC3, AC5, AC13, AC14 | HW-1 |
| HW-3 | Expanded view and settings | Click model, the centred box, settings (hide title, size) | AC6, AC7 | HW-2 |
| HW-4 | Keyboard | Home keys in the key table, focus ring on tiles and rows | AC11 | HW-3 |
| HW-5 | Gallery and resize | Gallery in the box, corner resize, agents gate | AC8, AC12 | HW-3, HW-0 |
| HW-6 | Pages: name, scope, when | Page names, scoped pages, "when" rules, dots show the rule | AC9 | HW-3, HW-0 |
| HW-7 | Rename a widget | Name field in settings, the title row shows it | AC7 | HW-3, HW-0 |
| HW-D1 | Decisions read (Mike) | Decisions across the channels the reader can see | AC4 | — |
| HW-D2 | Pulse read (Mike) | Touches per day over 26 weeks per client | AC4 | — |
| HW-D3 | Agent result read (Mike) | An agent's latest result | AC4 | — |
| HW-D4 | Unread per client (Mike) | Chat and mail unread per client | AC4 | — |
| HW-D5 | Meeting history read (Mike) | Last mail and chat with a meeting's people | AC4 | — |
| HW-D6 | Left-off read (Mike) | A note mid-edit, an unsent draft | AC4 | — |
| HW-D7 | Notes list read (Mike) | A Notes folder or saved list for View | AC4 | — |
| HW-10 | Focus | W09 at 1×1, 2×1, 2×2, 4×2 | AC1–AC5 | HW-3 |
| HW-11 | Focus timer | W10 at 1×1, 2×1, 2×2 | AC1–AC5 | HW-3 |
| HW-12 | Today | W01 at 2×2, 4×2, 8×2 | AC1–AC5 | HW-3 |
| HW-13 | Up next | W02 at 1×1, 2×1 | AC1–AC5 | HW-3 |
| HW-14 | Deadlines | W05 at 1×1, 2×1, 2×2 | AC1–AC5 | HW-3 |
| HW-15 | View | W37 at 2×1–4×4 with Tasks and Chat sources and the "by urgency" face | AC1–AC5 | HW-3 |
| HW-15b | View: Notes source | The Notes folder source | AC4 | HW-15, HW-D7 |
| HW-16 | Close the day | W53 at 2×1, 2×2 | AC1–AC5 | HW-3 |
| HW-17 | Pick up | W57 at 2×1, 2×2 | AC1–AC5 | HW-3, HW-D6 |
| HW-18 | Inbox | W49 at 4×2, 4×4, Mail's row | AC1–AC5 | HW-3 |
| HW-20 | Waiting on | W14 at 2×1, 2×2, 4×2 | AC1–AC5 | HW-3 |
| HW-21 | On my plate | W15 at 2×1, 2×2, 4×2 | AC1–AC5 | HW-3 |
| HW-22 | People to reach | W21 at 2×1, 2×2 | AC1–AC5 | HW-3 |
| HW-23 | Team now | W28 at 2×2, 4×2, 4×4 | AC1–AC5 | HW-3 |
| HW-24 | Board | W52 at 2×2, 4×2 | AC1–AC5, AC12 | HW-3 |
| HW-25 | Catch up | W50 at 2×1, 2×2 | AC1–AC5 | HW-3 |
| HW-26 | Agent output pin | W59 at 2×1, 2×2 | AC1–AC5, AC12 | HW-3, HW-D3 |
| HW-30 | Hub | W19 at 1×1–4×4 (Pinned item is its smallest) | AC1–AC5 | HW-3 |
| HW-31 | Portfolio | W20 at 2×2, 4×2, 4×4, 8×2 | AC1–AC5 | HW-3, HW-D4 |
| HW-32 | Decisions | W16 at 2×1, 2×2, 4×2 | AC1–AC5 | HW-3, HW-D1 |
| HW-33 | Meeting | W17 at 2×1, 2×2, 4×2 | AC1–AC5 | HW-3, HW-D5 |
| HW-34 | Pulse | W56 at 2×1; Portfolio's Pulse face at 4×2 | AC1–AC5 | HW-31, HW-D2 |
| HW-35 | Activity | W35 at 2×2, 4×4, with Recently linked folded in | AC1–AC5 | HW-3 |
| HW-36 | Recent notes | W33 at 2×1, 2×2 | AC1–AC5 | HW-3 |
| HW-40 | Faces and Clock | Face system (fonts, weights, picker), Clock's four faces at 1×1, 2×1, 2×2 | AC1–AC5, AC15 | HW-3 |
| HW-41 | Weather | W45 faces at 1×1, 2×1, as a data source | AC1–AC5, AC15 | HW-40 |
| HW-42 | Countdown | W46 faces at 1×1, 2×1, to a date or an item | AC1–AC5, AC15 | HW-40 |
| HW-43 | Time | W11 at 1×1, 2×1, 2×2, last 7 days | AC1–AC5 | HW-3 |
| HW-44 | Soundspace and Habits | W12 and W47 redrawn at 2×1, 2×2 | AC1–AC5 | HW-3 |
| HW-45 | Quick capture | W31 at 1×1 (button), 2×1 (field), into the page's scope | AC1–AC5 | HW-3 |
| HW-46 | Shortcuts | W38 at 1×1, 2×1, 2×2, commands by id | AC1–AC5 | HW-3, SN-5 |
| HW-47 | Getting started | W51 at 2×1, 2×2 | AC1–AC5 | HW-3 |
| HW-48 | Project progress | W25 at 1×1, 2×1, 2×2 | AC1–AC5 | HW-3 |
| HW-50 | Upcoming | W48 at 2×2, 4×2, 4×4 | AC1–AC5 | HW-3, HW-0 |
| HW-51 | Agenda | W03 at 2×2, 4×4 | AC1–AC5 | HW-3, HW-0 |
| HW-52 | Month | W04 at 2×2 | AC1–AC5 | HW-3, HW-0 |
| HW-53 | Pinned note | W32 at 2×2, 4×4 | AC1–AC5 | HW-3, HW-0 |
| HW-60 | Starter pages | Six role pages, first Home with Getting started, team swap | AC10 | HW-6, HW-10, HW-11, HW-12, HW-14, HW-15, HW-17, HW-18, HW-20, HW-23, HW-31, HW-32, HW-36, HW-40, HW-41, HW-42, HW-45, HW-46, HW-47 |
| HW-61 | Tidy up | Old bodies, stale catalog code, superseded decisions, full fit run | AC1–AC15 | HW-4, HW-5, HW-7, HW-13, HW-15b, HW-16, HW-21, HW-22, HW-24, HW-25, HW-26, HW-30, HW-33, HW-34, HW-35, HW-43, HW-44, HW-48, HW-50, HW-51, HW-52, HW-53, HW-60 |

## Every widget block (read this first in any HW-1x to HW-5x block)

- **Paths.** Code paths are under `apps/app/src/` unless they start with `e2e/`, `specs/`, `supabase/` or `.design/`. `studio-groupN.js` means `.design/home-widgets/prototypes/src/studio-groupN.js`; functions named "in the studio page" live in `.design/home-widgets/prototypes/widget-studio.html` (search by name; line numbers move when groups are inlined).
- **The ACs every widget block carries:**
  - AC1: it offers exactly the sizes the studio drew for it.
  - AC2: saved tiles of the kind it replaces become this widget at the nearest offered size that fits in place (freed cells stay empty; no fit moves it to the first page with room); `engine/default-layout.ts` uses the new kind.
  - AC3: at every size, in all seven windows, both densities, title rows on and off: nothing cut off, nothing under 11 px, no row taller than its text, no "1 more", no clipped number, time or label.
  - AC4: it matches its studio frames (layout per size, rows, wide split, states, wording); the 1440×900 screenshot compare shows no unexplained difference.
  - AC5: its states are centred and quiet, with a line illustration and no full stop.
- **Build to the frames.** Open the studio (https://claude.ai/artifact/JUxQvZorTjWVnKSYKohmCh, or `.design/home-widgets/prototypes/widget-studio.html` locally). Find the widget in its group's picker, at every size, in all seven windows, every state, Dark, Black and Light, and its expanded view. The render function named in the brief is the source of truth for layout and wording. Never change a drawn layout without a call; raise it as ❓ instead.
- **Shape of the code.** Each widget has:
  - a pure shaper, `features/<module>/home/<widget>.ts` or the module's existing `home.ts`, with a unit test;
  - a body, `features/dashboard/ui/widgets/<kind>-widget.tsx`, that picks its layout from `useTileBox()` (pixel size) through the kit;
  - an expanded slot, `ui/widgets/<kind>-expanded.tsx`;
  - its settings in the expanded view;
  - a catalog entry with its sizes;
  - one Storybook story per size and state, with fixture data.
- **Kit only.** Use `features/dashboard/kit` for rows, "N more", splits, big numbers, states and illustrations. Add to the kit rather than hand-build.
- **Data through `useDashboardSource`.** Add a source to `context/dashboard-data-context.tsx` (presence-gated, with a unique `name`). A write calls `requestDashboardDataRefresh()`. Never use a module hook (`.claude/rules/dashboard.md`).
- **Copy.** No "·", no emoji, no full stop on empty states. Quiet by default. The module's own words for states.
- **Done means:**
  - the shaper test passes;
  - the widget's rows in `e2e/tests/visual/home-fit.spec.ts` pass at every size × 7 windows × density × title row;
  - a screenshot compare at 1440×900 against the frame, with each difference explained or fixed;
  - the old body for this kind is deleted;
  - `bun run verify` passes.

## Block briefs

### HW-0 · Group 5 drawings

- **Goal:** the studio draws what the spec still needs, the way groups 1–4 were drawn: every size in all seven windows, the states and the expanded view, with questions at the end numbered on from H79. Then the designer settles them.
- **What:**
  - **His ask (H78):** Upcoming (W48: 2×2, 4×2, 4×4), Agenda (W03: 2×2, 4×4), Month (W04: 2×2), Pinned note (W32: 2×2, 4×4).
  - **The agent's addition** (designs owed, REPLAN §9.3, so the page-level blocks can cite frames): the gallery and corner resize at true size (H59 a, H60 a); naming a page (H7 b); scoping a page (H6 b); a page's "when" and the dots showing it (H36 b); renaming a widget (H17 b).
- **Acceptance criteria:** every frame passes the studio's checks; the designer has answered the group's questions; REPLAN §6 records them.
- **Tests:** the studio's own `check` over every new frame.
- **Start here:** `.design/home-widgets/prototypes/src/studio-group4.js` (the latest group: picker, matrix, questions), `src/inline-group1.py` (inlines `studio-groupN` into `widget-studio.html`), REPLAN §14–§17 (how each group was run).
- **Traps:** publish to the same artifact (slug in REPLAN's status block); picks save to the db `notes`; no motion; nothing under 11 px.
- **Not in this block:** any app code.

### HW-1 · Six sizes and layout v2

- **Goal:**
  - Home's grid offers the six sizes.
  - The layout is version 2 (spans, page name, scope, when, optional stack).
  - Today's saved layouts open unchanged: same kinds, same places, mapped sizes.
  - Today's widget bodies keep rendering, so Home keeps working. No kind is replaced here; each widget block replaces its own.
- **Acceptance criteria:**
  - AC1: six sizes (1×1, 2×1, 2×2, 4×2, 4×4, 8×2) on the 8×4 grid; cells stretch. Old kinds keep the sizes they have.
  - AC2: a saved layout from today opens with the same widgets in the same places; nothing lost, unknown kinds included. The "replace a kind" helper exists and is tested, ready for the widget blocks.
- **Tests:**
  - `engine/grid-engine.test.ts` "six sizes";
  - `engine/layout-v2.test.ts` "v1 opens as v2", "unknown kinds survive" and "replace a kind".
- **Start here:**
  - `features/dashboard/engine/types.ts:15-26` (`WidgetSize`, `SIZE_SPANS`, `WIDGET_SIZES`) and `:86-90` (layout version);
  - `engine/grid-engine.ts:40` `spanOf`, `:254` `resizeWidget`, `:355` `sanitizeWidget`, `:414` `sanitizeLayout`, `:437` `fitAllowedSizes`;
  - `registry/catalog.ts:20-220` (sizes per type);
  - `engine/default-layout.ts:14`;
  - `ui/widget-frame.tsx:89-111` (the size picker stays until HW-3).
- **Mapping:** S (2×2)→Large, M (4×2)→Extra large, L (4×4)→Big, XL (8×2)→Wide. Kinds stay as they are.
- **Release trap (found in the HW-1 build):** a build from before HW-1 reads a v2 layout as empty (its sanitizer knows only S/M/L/XL), and its next edit saves that empty Home over the person's layout. The release that ships HW-1 raises `app_settings.min_build` to that release's build, with a desktop release alongside, so older builds go read-only (`lib/min-build.ts`). Raise it before the web deploy; min_build locks only the desktop app, and a running app reads it only at boot, so ask dogfooders to restart the desktop app and reload open web tabs. The new client already refuses an old build's v1 device cache when the cloud row is v2 (`resolveLoad`).
- **Build:** a `replaceKind(layout, from, to, offeredSizes)` helper in `engine/grid-engine.ts`: nearest offered size that fits in place, freed cells empty, else the first page with room. Kinds merging into one: each page keeps as many tiles as its most-placed merged kind had (one of each → one tile), the first in reading order.
- **Decisions that apply:**
  - `docs/decisions/dashboard.md:31` (DB-4, the blob) and `:40` (DB-1, the pure engine). Mark the preset-size part superseded and add a new entry for v2.
  - Kinds, sizes, states and actions are const arrays in `engine/types.ts`, not `_shared/contracts` (opaque client prefs, `.claude/rules/contracts.md`).
- **Traps:**
  - A load never writes to the cloud (DF-12); v2 is written on the first real save.
  - The sanitizer must keep unknown kinds.
  - The engine copies `config` one level deep.
  - Compare freshness in ms.
- **Not in this block:** new bodies and kind replacement (HW-10 onwards), the corner resize (HW-5), pages' scope and when (HW-6).

### HW-2 · The widget kit

- **Goal:** `features/dashboard/kit/` holds everything widgets share, so no widget hand-builds a row, "more" line, split, big number or state.
- **Acceptance criteria:**
  - AC3: the fit check passes (nothing cut off, nothing under 11 px, no row taller than its text, no "1 more", no clipped number, time or label).
  - AC5: states centred and quiet, line illustration, no full stop.
  - AC13: a failed source keeps its last value with "Updated <time>"; a first failure shows the error with Retry.
  - AC14: no "·", emoji, digest or motion; big numbers snap to five steps.
- **Tests:**
  - `kit/fit.test.ts` "fit rules";
  - `kit/states.test.tsx` "states";
  - `kit/copy.test.ts` "no dot, no full stop";
  - the harness in `e2e/tests/visual/home-fit.spec.ts`, which runs the DOM check over every story the visual project lists. Port `check()` from the studio page.
- **Start here:**
  - The studio's kit: `.design/home-widgets/prototypes/src/studio-group1.js:46-108` (`PAD`, `TITLE_MIN=160`, `LCMIN=860`, `fitRows`), `studio-group4.js:66-100` (`tW`, `fitBig`), and `fit()` in the studio page.
  - Today: `ui/widgets/widget-primitives.tsx` (`WidgetRow:89`, `WidgetMore:149`, `WidgetEmpty:36`, `WidgetLoading:28`), `hooks/use-rows-that-fit.ts:12`, `widget-density.ts:36`, `ui/widget-frame.tsx`.
  - Tokens: `styles/tokens.css:1125-1136` (text scale); radius tokens at `:1013-1038`.
- **Build:**
  - `useTileBox` gives the pixel size.
  - `fitRows`, `layoutFor(box)` (title row, split at 860, two columns at 1700, side by side past 1.7:1), `useFitBig` (DOM measure, tabular digits, five steps), `<TileRows>`, `<MoreLine>` (pinned bottom, never "1 more").
  - `<WidgetState kind>` with three line illustrations from greys only: empty, error, not connected.
  - `<Stale>`.
  - Focus-ring styles.
  - Tokens `--text-display-32/48/64/88/120`, with matching classes.
  - Port Focus's frame as the kit's proof story.
- **Decisions that apply:** spec assumptions 6 and 9. Add a decision entry "Home widget kit" in `docs/decisions/dashboard.md`.
- **Traps:**
  - Tokens only: no arbitrary Tailwind values or inline font sizes (rule 3). Thresholds are TS constants for layout, not styles.
  - `sessionResources` is memory only.
  - The visual project is not part of `bun run verify`; run it with `bunx playwright test --project=visual`.
  - The fit test's seven tile boxes come from the real grid (8×4, `--panel-gap`, the app chrome at each window), measured once in the app, not from the studio's formula.
- **Not in this block:** the expanded view (HW-3), faces (HW-40).

### HW-3 · Expanded view and settings

- **Goal:** every widget opens into one centred box over a dimmed Home, and settings live there.
- **Acceptance criteria:**
  - AC6: a click anywhere on a tile except a one-step control opens the expanded view (one centred box of about 960×640 over a dimmed Home: full list, one-step actions, quick edits, settings beside the live tile). ⌘-click and the title open the module.
  - AC7 (part): in settings you can hide its title row and pick its size; an unset widget shows one "Set up". Renaming is HW-7.
- **Tests:** `ui/expanded-view.test.tsx` "click model".
- **Start here:**
  - The frames: `prototypes/src/studio-group1.js:467` `expanded1` (the shared header, list, settings column) and `.design/home-widgets/prototypes/expanded-widgets.html` (approved H20–H25).
  - Inbox's expanded frame in the studio at 1440×900 and 1024×700.
  - Code: `ui/widget-frame.tsx:51-88` (header link, ⋯, edit cluster), `ui/widget-body.tsx:55-65` (gates), `registry/config-forms.tsx:226-231` (popover forms to retire), `context/widget-actions-context.tsx` (`updateConfig`).
- **Build:**
  - `ui/expanded-view.tsx` on the wrapped dialog primitive: a header with the title, Open in <module> and close; a slot for the widget's full content; a settings column with the live tile at true size.
  - The click model in `widget-frame`: one-step controls stop propagation; ⌘-click and the title navigate via `widget-nav.ts`.
  - Settings: Title row on or off, Size, then the widget's own options. Leave room at the top for Name (HW-7).
  - Move today's ⋯ popovers and inline editors into settings.
  - Widgets without a slot yet show their tile large, until their block lands.
- **Decisions that apply:** `docs/decisions/dashboard.md:19` (DB-8) and `:22` (DB-6/7) are superseded in part: mark them and add the new entry.
- **Traps:**
  - `updateConfig`, never `commitWidgets`.
  - The box must fit at 1024×700.
  - No motion (H62 b): no grow animation.
  - Off-screen pages are `inert`.
- **Not in this block:** keys (HW-4), per-widget slots (each widget block).

### HW-4 · Keyboard

- **Goal:** Home can be used fully from the keyboard (H37 b). Its keys live in the one key table and can be rebound.
- **Acceptance criteria:** AC11: every tile, row and control is reachable and usable by keys, with a visible focus ring; the keys live in the one key table and can be rebound.
- **Tests:** `e2e/tests/home-keys.spec.ts` "keyboard".
- **Start here:**
  - `lib/keymap/commands.json` (SN-1's table; search `dashboard` for the page keys) and `lib/hotkeys/registry.ts`;
  - Settings → Keyboard (SN-2);
  - the focus ring frames: studio group 1, `inb-ring-tile` and `inb-ring-row`;
  - `ui/grid-canvas.tsx:90` (grid), `ui/dashboard-pager.tsx`.
- **Build:**
  - A roving focus over tiles in reading order:
    - arrows move between tiles; Tab enters a tile's rows;
    - Enter expands; Space runs the tile's one-step control;
    - ⌘↵ opens the module; Esc closes or leaves;
    - E toggles edit mode;
    - in edit mode, arrows move the focused tile and ⇧arrows resize it through its sizes.
  - Page keys stay.
  - ⌘N stays with the capture bar (H14 a).
- **Decisions that apply:** spec assumption 10; `specs/search-and-new.md` (one key table, rebinding). The command-bar project owns key choices: the PR asks it to confirm these defaults.
- **Traps:** don't steal keys while a text field has focus; off-screen pages are `inert`.
- **Not in this block:** the gallery's keys (HW-5).

### HW-5 · Gallery and resize

- **Goal:** in edit mode, the gallery opens in the expanded view's box, and a tile resizes by its corner.
- **Waits on HW-0** (the gallery and resize at true size). Until then, today's gallery stays.
- **Acceptance criteria:**
  - AC8: dragging a corner resizes, snapping to the widget's offered sizes with the size shown. The gallery opens in the same box, grouped by module, "Across modules" and "Extras", with live previews; click or drag places a widget.
  - AC12: Board and Agent output pin appear only while agents are on.
- **Tests:** `e2e/tests/home-edit.spec.ts` "resize and gallery"; `registry/catalog.test.ts` "agents gate".
- **Start here:**
  - `ui/gallery-dialog.tsx:57` (today's gallery);
  - `registry/gallery-meta.ts`, `registry/catalog.ts:261-276` (`isAvailable`, `galleryTypes`);
  - `hooks/use-grid-drag.ts:40-42` (long-press, drag);
  - `engine/grid-engine.ts:191` `resolveDrag`, `:254` `resizeWidget`;
  - `.claude/rules/ui-drag.md`;
  - the H59 a and H60 a mock-ups (studio page, the decision section);
  - HW-0's frames.
- **Decisions that apply:** `docs/decisions/dashboard.md:19` (DB-8: the gallery opens from the bottom bar, which stays the trigger); `:34` (DB-3, hand-rolled drag).
- **Traps:**
  - A resize that can't fit is rejected, never wrapped (DB-1).
  - Live previews use fixture data, not live sources.
  - The default fills the grid, so adding a widget usually makes a page.
- **Not in this block:** pages (HW-6).

### HW-6 · Pages: name, scope, when

- **Goal:** a page can be named, scoped to a project, client, person or tag, and given a "when" that picks the page Home opens on.
- **Waits on HW-0** (naming, scoping and the "when" at true size).
- **Acceptance criteria:** AC9: a page can be named, scoped and given a "when"; scoped widgets show only that scope; Home opens on the matching page and never switches while open.
- **Tests:** `engine/pages.test.ts` "scope and when".
- **Start here:**
  - `engine/types.ts:79-84` (`DashboardPage.name` stored, unused);
  - `hooks/use-dashboard-layout.ts:22` (per-device active page);
  - `components/app/bar/scope.ts:94-97` (the H6 b note: "here" on a scoped page);
  - `edit-mode-events.ts:9-47` and `components/app/app-chrome.tsx:602-608` (dots in the bottom bar);
  - REPLAN H6, H7, H36 (`.design/home-widgets/REPLAN.md:455,522,984`).
- **Build:**
  - A name on demand.
  - A scope picker (search over projects, clients, people and tags).
  - A "when" rule (weekday mornings, evenings, focusing, in a meeting).
  - The dots show the active rule.
  - Sources take the page's scope as a filter.
  - Quick capture and the bar's "here" read the scope.
- **Traps:** a "when" never switches an open Home; first match wins; a deleted scope shows "This client is gone" with Change scope.
- **Not in this block:** starter pages (HW-60).

### HW-7 · Rename a widget

- **Goal:** a widget can be renamed in its settings (H17 b), as HW-0 draws it. The title row and the "more" line show the new name.
- **Acceptance criteria:** AC7 (part): in settings you can rename the widget.
- **Tests:** `ui/expanded-view.test.tsx` "rename".
- **Start here:** HW-0's rename frames; the settings column from HW-3 (`ui/expanded-view.tsx`); `context/widget-actions-context.tsx` (`updateConfig`).
- **Traps:** an empty name falls back to the widget's own name; the name is config, saved through `updateConfig`.

### HW-D1 · Decisions read (Mike)

- **Goal:** a read listing decisions (`decision_at`) across every channel the reader can read, newest first, optionally limited to channels linked to one client. Today `listDecisions(channelId)` (`lib/runtime.chat.supabase.ts:677`) is per channel.
- **Acceptance criteria:** AC4 (feeds HW-32): the widget's rows come from it; a channel the reader isn't in never shows.
- **Owner:** Mike, engineer mode. He specs the shape, the migration and the privacy test; Supabase writes ask first (rule 11).

### HW-D2 · Pulse read (Mike)

- **Goal:** per-day touch counts over the last 26 weeks for one client, or for every client the reader can see (Portfolio's face), from the same activity rows as `computeLastTouch` (`features/contacts/company.ts:143`).
- **Acceptance criteria:** AC4 (feeds HW-34).
- **Owner:** Mike, engineer mode; under the caller's RLS.

### HW-D3 · Agent result read (Mike)

- **Goal:** one agent's latest finished result (text, when it ran, whether it failed), for Agent output pin. `lib/runtime.types.anw.ts` has runs and a progress line, not a result.
- **Acceptance criteria:** AC4 (feeds HW-26).
- **Owner:** Mike, engineer mode; follows `specs/anw-crew.md` (agents are named, per person).

### HW-D4 · Unread per client (Mike)

- **Goal:** for each client the reader can see, the count of unread chat in its linked channels and unread mail from its people (mail on desktop only).
- **Acceptance criteria:** AC4 (feeds HW-31).
- **Owner:** Mike, engineer mode.

### HW-D5 · Meeting history read (Mike)

- **Goal:** for a meeting's people, the last mail thread and the last chat message with them, for Meeting's "before" phase (mail on desktop only).
- **Acceptance criteria:** AC4 (feeds HW-33).
- **Owner:** Mike, engineer mode.

### HW-D6 · Left-off read (Mike)

- **Goal:** where the reader left off: a note edited and left mid-way, and an unsent mail or chat draft. A paused Focus run and half-done checklists already exist.
- **Acceptance criteria:** AC4 (feeds HW-17).
- **Owner:** Mike, engineer mode; defines "mid-way".

### HW-D7 · Notes list read (Mike)

- **Goal:** a read for a Notes folder or saved list, so View can show it. `lib/runtime.types.notes.ts` has `recent` only.
- **Acceptance criteria:** AC4 (feeds HW-15b).
- **Owner:** Mike, engineer mode; follows the Notes v2 plan (`.design/notes-v2/REPLAN.md`).

### HW-10 · Focus

- **Read first:** the spec's *Every widget block*.
- **Goal:** W09 Focus at 1×1, 2×1, 2×2 and 4×2: the queue's next tasks, check off with Undo, struck through until you leave (H27 a). From 860 px, the next task sits large on the left with Start.
- **Acceptance criteria:**
  - AC3: fit everywhere.
  - AC4: matches `focusW` frames.
  - AC5: states (busy, quiet, queue empty, checked row, hover, long titles, offline).
- **Tests:** `features/tasks/home.test.ts` "focus rows"; Focus rows in `home-fit.spec.ts`.
- **Start here:**
  - `prototypes/src/studio-group1.js:109` `focusW`, `:467` `expanded1`;
  - code: `features/tasks/home.ts:39` `focusOrOpen`, `:78` `subtasksToFinish`; `ui/widgets/tasks-widget.tsx` (old body); `context/dashboard-data-context.tsx:243-286` (tasks, queue).
- **Traps:** task titles stay 15 px (H67 a); Start drives the shared Focus run.
- **Not in this block:** Focus timer (HW-11).

### HW-11 · Focus timer

- **Read first:** *Every widget block*.
- **Goal:** W10 at 1×1, 2×1 and 2×2. It's idle, running, paused, on a break, or has no task picked; 2×2 adds the timed task and its checklist. It drives the shared Focus run.
- **Acceptance criteria:** AC3, AC4 (`timerW` frames), AC5.
- **Tests:** `features/focus/timer.test.ts` "widget view"; its rows in `home-fit.spec.ts`.
- **Start here:** `studio-group1.js:148` `timerW`; `features/focus/timer.ts:82` `useFocusTimer`; `ui/widgets/pomodoro-widget.tsx:16-18` (reads the timer today, the allowed exception); `registry/config-forms.tsx:105-115` (focus lengths, which move into settings and stay app-wide prefs, labelled so).
- **Traps:** the time is the widget, with no left column; a 1×1 time uses the display steps.

### HW-12 · Today

- **Read first:** *Every widget block*.
- **Goal:** W01 at 2×2, 4×2 and 8×2: one day line of meetings, scheduled task blocks and what's next.
  - 8×2 is a line through the day (H64).
  - Today drops what's over (H65).
  - Wide tiles show the next event large with Join and its countdown.
- **Acceptance criteria:** AC3, AC4 (`todayW`), AC5 (busy, quiet, nothing scheduled, in a meeting now, calendar not connected).
- **Tests:** `features/calendar/today.test.ts` "day line"; `ui/widgets/today-now-next` tests; fit rows.
- **Start here:** `studio-group1.js:210` `todayW`; `features/calendar/today.ts:45` `shapeToday`; `ui/widgets/calendar-today-widget.tsx`; `docs/decisions/calendar.md:39` (now and next).
- **Traps:** "now" must not go stale (re-shape on the minute, no animation); Join is a one-step control.

### HW-13 · Up next

- **Read first:** *Every widget block*.
- **Goal:** W02 at 1×1 and 2×1: the next event with a countdown and Join; with no event left, the next task; nothing left; in a meeting now.
- **Acceptance criteria:** AC3, AC4 (`upNextW`), AC5.
- **Tests:** `features/calendar/up-next.test.ts` "next thing"; fit rows.
- **Start here:** `studio-group1.js:276` `upNextW`; `features/calendar/today.ts:45` (reuse its events); `features/tasks/home.ts:39` (next task).
- **Traps:** the countdown uses the display steps at 1×1.

### HW-14 · Deadlines

- **Read first:** *Every widget block*.
- **Goal:** W05 at 1×1, 2×1 and 2×2: the next due dates across projects as days left. 1×1 is the nearest one as a big number. Overdue is factual, never a red wall.
- **Acceptance criteria:** AC3, AC4 (`deadlinesW`), AC5.
- **Tests:** `features/tasks/home.test.ts` "deadlines"; fit rows.
- **Start here:** `studio-group1.js:318` `deadlinesW`; tasks and projects in the data context (`dashboard-data-context.tsx:243-286`); `features/tasks/home.ts:306` `upcomingForHome` (pattern).
- **Traps:** P2: overdue isn't shown by colour alone.

### HW-15 · View

- **Read first:** *Every widget block*.
- **Goal:** W37 at 2×1, 2×2, 4×2 and 4×4: any saved list drawn with its module's own row. This block ships the Tasks view or filter and the Chat channel sources; the Notes folder source is HW-15b. Unset shows "Set up", which opens settings. The "by urgency" face (group 4, `urgencyW`) is drawn at 2×2 and 4×2.
- **Acceptance criteria:** AC3, AC4 (`viewW`, `urgencyW`), AC5.
- **Tests:** `features/dashboard/view-source.test.ts` "tasks and chat sources"; fit rows per source.
- **Start here:** `studio-group1.js:380` `viewW`; `studio-group4.js:429` `urgencyW`; `features/tasks/ui/use-saved-views.tsx`; Chat channels via `lib/runtime.chat.supabase.ts:605` `listChannels`.
- **Traps:** each source gets its own data-context source (presence-gated by the widget's config); Mail labels and Contacts statuses are out.

### HW-15b · View: Notes source

- **Read first:** *Every widget block*.
- **Goal:** View's Notes folder source, drawn with Notes' row, using the read HW-D7 adds.
- **Acceptance criteria:** AC4: matches `viewW`'s Notes frames.
- **Tests:** `features/dashboard/view-source.test.ts` "notes source"; fit rows.
- **Start here:** `studio-group1.js:380` `viewW` (Notes source); HW-D7's read; `ui/widgets/notes-widget.tsx` (row).

### HW-16 · Close the day

- **Read first:** *Every widget block*.
- **Goal:** W53 at 2×1 and 2×2: what's still open across modules at day's end (tasks to roll, replies owed, meetings with no notes), each with its one step. The button says what it does (H66). The closed state has no "Tomorrow starts with…".
- **Acceptance criteria:** AC3, AC4 (`closeW`), AC5.
- **Tests:** `features/dashboard/close-day.test.ts` "open items"; fit rows.
- **Start here:**
  - `studio-group1.js:423` `closeW`;
  - tasks to roll: derived from tasks in the data context (`context/dashboard-data-context.tsx:243-286`): open, scheduled time passed (the MCP `tasks_drift` rule);
  - replies: Catch up's shaper `features/chat/catchup/widget.ts:34`, mail `followUpAt` (`lib/runtime.types.email.ts:94`);
  - meetings: `features/calendar/today.ts:45`.
- **Traps:** a composite shaper reads only existing sources; on the web, mail parts are left out quietly.

### HW-17 · Pick up

- **Read first:** *Every widget block*.
- **Goal:** W57 at 2×1 and 2×2: where you left off (an unsent draft, a note mid-edit, a paused Focus run, a half-done checklist), or nothing to pick up.
- **Acceptance criteria:** AC3, AC4 (`pickW`), AC5.
- **Tests:** `features/dashboard/pick-up.test.ts` "left off"; fit rows.
- **Start here:**
  - `studio-group1.js:434` `pickW`;
  - a paused run: `features/focus/timer.ts:82` `useFocusTimer` (the allowed exception, as the Focus timer widget);
  - checklists: `features/tasks/home.ts:78`;
  - a note mid-edit and an unsent draft: the read HW-D6 adds.
- **Traps:** desktop-only parts are absent on the web without a hole.

### HW-18 · Inbox

- **Read first:** *Every widget block*.
- **Goal:** W49 at 4×2 and 4×4 as settled (REPLAN §12, H51–H55).
  - A row is Mail's row; only names are strong.
  - Back today and Waiting for a reply sit pinned at the bottom edge on narrow tiles (H54 a).
  - From 860 px there's a left column with the big unread count; from 1700 px, two columns.
  - Mail's own words for every state; Light, Black and the focus ring as drawn.
- **Acceptance criteria:** AC3, AC4 (Inbox round 2 frames), AC5.
- **Tests:** `features/email/widget.test.ts` "inbox rows"; fit rows (Mail busy, quiet, inbox zero).
- **Start here:**
  - `inbox()` and `fit()` in the studio page;
  - `features/email/widget.ts:70` `shapeEmailInbox` (extend `EmailInboxThreadRow` with snippet, messageCount, unread, attachment and invite flags, follow-up due, and each account's syncState, from `MailThreadRow`);
  - `features/email/v4/mail-list-row.tsx`, `system-lines.tsx`, `mail-states.tsx`;
  - `ui/widgets/email-inbox-widget.tsx` (old body reads the store directly; move it onto a data-context source).
- **Traps:** the mail engine is desktop-only; on the web, show "Mail lives on your Mac."; counts are true counts, never the cut list. REPLAN §12.2 filed the row fields for Mike: ask him to review the PR.

### HW-20 · Waiting on

- **Read first:** *Every widget block*.
- **Goal:** W14 at 2×1, 2×2 and 4×2: where the ball is in someone else's court. It reads waiting tasks, handoffs and mail "Remind me if no reply". A row shows who, what, age, and a one-step Got it. Wide tiles put the key number on the left.
- **Acceptance criteria:** AC3, AC4 (`waitingW`), AC5.
- **Tests:** `features/tasks/home.test.ts` "waiting on"; fit rows.
- **Start here:** `studio-group2.js:80` `waitingW`, `:335` `expanded2`; waiting entries in `dashboard-data-context.tsx:243-286`; mail `followUpAt` (`lib/runtime.types.email.ts:94-95`); `.design/home-widgets/prototypes/expanded-widgets.html`.
- **Traps:** mail parts are desktop-only; the second line puts the age first.

### HW-21 · On my plate

- **Read first:** *Every widget block*.
- **Goal:** W15 at 2×1, 2×2 and 4×2: what waits on you. It reads tasks assigned or handed to you, @mentions and chat waiting for you (it keeps chat even next to Catch up, H70). Wide tiles show the oldest item large with Reply.
- **Acceptance criteria:** AC3, AC4 (`plateW`), AC5.
- **Tests:** `features/dashboard/on-my-plate.test.ts`; fit rows.
- **Start here:** `studio-group2.js:115` `plateW`; handoffs in `features/tasks/model.ts`; `features/chat/catchup/widget.ts:34`; the reader's `chat_catchup` rows (`lib/runtime.web.catchup-live.ts`).
- **Traps:** an item stays until answered (§13.3).

### HW-22 · People to reach

- **Read first:** *Every widget block*.
- **Goal:** W21 at 2×1 and 2×2: Needs attention and Reconnect merged into one list. A row shows the person, the reason first, then the company. Hover shows Write and Later.
- **Acceptance criteria:** AC3, AC4 (`reachW`), AC5.
- **Tests:** `features/contacts/reach.test.ts` "merged list"; fit rows.
- **Start here:** `studio-group2.js:148` `reachW`; `lib/runtime.types.contacts.ts:137-139` (`needsAttention`, `reconnect`); `features/contacts/reconnect.ts`; old bodies `needs-attention-widget.tsx` and `reconnect-widget.tsx` (both deleted).
- **Traps:** the "N days ago" wording lives in the shaper, not the widget.

### HW-23 · Team now

- **Read first:** *Every widget block*.
- **Goal:** W28 at 2×2, 4×2 and 4×4: each person with Chat's now line and Tasks' load line (commas, no dots). A row opens that person's tasks. Two columns from 1700 px. It's people only; agents stay on Board (H69).
- **Acceptance criteria:** AC3, AC4 (`teamW`), AC5.
- **Tests:** `features/tasks/home.test.ts` "team load"; `features/chat/home/now-line.test.ts`; fit rows.
- **Start here:** `studio-group2.js:183` `teamW`; `features/tasks/home.ts:202` `teamLoad`, `:287` `loadLine`; `features/dashboard/team-now.ts`; `features/chat/home/now-line.tsx`.
- **Traps:** rows fit with "N more", never scroll.

### HW-24 · Board

- **Read first:** *Every widget block*.
- **Goal:** W52 at 2×2 and 4×2: agents drawn as people (face, no AI colour or badge), what waits for you on the left, who's at work on the right. What an agent holds sits in its row (H68). A proposal is drawn dashed.
- **Acceptance criteria:** AC3, AC4 (`boardW`), AC5, AC12.
- **Tests:** `ui/widgets/board-widget.test.tsx` (extend); fit rows.
- **Start here:** `studio-group2.js:219` `boardW`; `ui/widgets/board-widget.tsx` (CREW-7's faces and "Name · Person", `specs/anw-crew.md` AC14); `features/anw/lazy.tsx`; `registry/catalog.ts:200-207`.
- **Traps:** keep it in the lazy ANW chunk; agent colours are the person-chosen face colours from Crew, never an AI colour.

### HW-25 · Catch up

- **Read first:** *Every widget block*.
- **Goal:** W50 at 2×1 and 2×2: chat waiting for you. A row shows who in bold, why it's yours, and the time. All caught up is a quiet line with no author.
- **Acceptance criteria:** AC3, AC4 (`catchW`), AC5.
- **Tests:** `features/chat/catchup/widget.test.ts`; fit rows.
- **Start here:** `studio-group2.js:265` `catchW`; `features/chat/catchup/widget.ts:34` `shapeCatchupWidget`; old body `ui/widgets/catchup-widget.tsx:13-16` reads the chat store (move it to a data-context source).
- **Traps:** `docs/decisions/chat.md:190` (CV-22).

### HW-26 · Agent output pin

- **Read first:** *Every widget block*.
- **Goal:** W59 at 2×1 and 2×2: one agent's latest result, refreshed when it runs. Its states are running now, last run failed, and not set up.
- **Acceptance criteria:** AC3, AC4 (`pinW`), AC5, AC12.
- **Tests:** `features/anw/pin.test.ts`; fit rows.
- **Start here:** `studio-group2.js:290` `pinW`; the read HW-D3 adds; the Board source in `dashboard-data-context.tsx` (`anw.board`) for the agent's face and name.
- **Traps:** lazy ANW chunk; offered only while agents are on.

### HW-30 · Hub

- **Read first:** *Every widget block*.
- **Goal:** W19 at 1×1, 2×1, 2×2, 4×2 and 4×4: the heart of a scoped page.
  - It shows the client as the title with its people, then Next meeting, Open tasks and Latest.
  - 1×1 and 2×1 are Pinned item, showing the thing and its one next fact (H73).
  - It also covers the states nothing picked yet, a quiet client, and Moduo on the web.
- **Acceptance criteria:** AC3, AC4 (`hubW`), AC5.
- **Tests:** `features/dashboard/hub.test.ts`; fit rows.
- **Start here:** `studio-group3.js:83` `hubW`, `:484` `expanded3`; `features/contacts/company.ts:58,143` (rollup, last touch); spine links (`spine.recentLinks`); old body `ui/widgets/pinned-widget.tsx` (config carries over from HW-1's mapping).
- **Traps:** a deleted item shows a deleted state, never its old name.

### HW-31 · Portfolio

- **Read first:** *Every widget block*.
- **Goal:** W20 at 2×2, 4×2, 4×4 and 8×2: every client (or project, a setting) in one row. A row shows last touch, next meeting, open and overdue tasks, and unread. It says how each client is doing, not its Contacts status (H74). Columns appear as width allows.
- **Acceptance criteria:** AC3, AC4 (`portfolioW`), AC5.
- **Tests:** `features/contacts/portfolio.test.ts`; fit rows.
- **Start here:** `studio-group3.js:189` `portfolioW`; `features/contacts/company.ts:58,143` (rollup, last touch); tasks by `clientContactId` (`features/tasks/model.ts:231`); next meeting from `calendar.listModule` (`lib/runtime.types.calendar.ts:43`) matched to the client's people; unread from HW-D4.
- **Traps:** state is words and shape, never colour alone; seam with Contacts v4 (K4 "One screen"): read through the company rollup only.

### HW-32 · Decisions

- **Read first:** *Every widget block*.
- **Goal:** W16 at 2×1, 2×2 and 4×2: decisions marked in chat, newest first. A row shows the message's words, then when, who and where. It's scoped on a client page. Wide tiles show the newest large on the left.
- **Acceptance criteria:** AC3, AC4 (`decisionsW`), AC5.
- **Tests:** `features/chat/decisions.test.ts`; fit rows.
- **Start here:** `studio-group3.js:223` `decisionsW`; the read HW-D1 adds; `features/chat/model.ts:166-168` (`decisionAt`, `decisionBy`).
- **Traps:** a scoped page filters by the client's linked channels.

### HW-33 · Meeting

- **Read first:** *Every widget block*.
- **Goal:** W17 at 2×1, 2×2 and 4×2: one widget that changes with the meeting.
  - **Before**, from 30 minutes: who's coming, the last mail and chat with them, open tasks, linked notes.
  - **During:** Join, the note, Add task.
  - **After**, up to 2 hours: Write the recap, Turn notes into tasks.
  - **Nothing near:** shows the next meeting quietly (H72).
- **Acceptance criteria:** AC3, AC4 (`meetingW`), AC5.
- **Tests:** `features/calendar/meeting.test.ts` "phases"; fit rows.
- **Start here:** `studio-group3.js:253` `meetingW`; `features/calendar/today.ts:45`; spine links for notes and tasks; Contacts for people; the history read HW-D5 adds.
- **Traps:** the mail part is desktop-only; phase changes re-shape on the minute.

### HW-34 · Pulse

- **Read first:** *Every widget block*.
- **Goal:** W56 at 2×1: one client's touches as a day grid over 26 weeks, filled squares by count. It's also Portfolio's Pulse face at 4×2: one strip per client.
- **Acceptance criteria:** AC3, AC4 (`pulseW`), AC5.
- **Tests:** `features/contacts/pulse.test.ts`; fit rows.
- **Start here:** `studio-group3.js:321` `pulseW`; the read HW-D2 adds.
- **Traps:** a new client shows its short history honestly; never colour alone.

### HW-35 · Activity

- **Read first:** *Every widget block*.
- **Goal:** W35 at 2×2 and 4×4: what happened in the scope. A row shows the unread dot, the sentence and the time ago. Recently linked folds in as link rows (H71 a). "N more" opens notifications.
- **Acceptance criteria:** AC3, AC4 (`activityW`, `linkedW`), AC5.
- **Tests:** `features/dashboard/activity.test.ts`; fit rows.
- **Start here:** `studio-group3.js:393` `activityW`, `:431` `linkedW`; `ui/widgets/activity-feed-widget.tsx`, `recently-linked-widget.tsx` (deleted); `spine.listNotifications`, `spine.recentLinks`.
- **Traps:** empty states lose their full stops and hints (§14.5).

### HW-36 · Recent notes

- **Read first:** *Every widget block*.
- **Goal:** W33 at 2×1 and 2×2: the note's title (with a globe if published), its first line, and when touched, fitted by height.
- **Acceptance criteria:** AC3, AC4 (`rnotesW`), AC5.
- **Tests:** `features/notes/home.test.ts`; fit rows.
- **Start here:** `studio-group3.js:454` `rnotesW`; `ui/widgets/notes-widget.tsx:32`; `notesV2.recent`.
- **Traps:** the empty state has no hard-coded shortcut.

### HW-40 · Faces and Clock

- **Read first:** *Every widget block*.
- **Goal:** the face system plus Clock (W44) at 1×1, 2×1 and 2×2.
  - The face system: a face picker, the app font plus eight face fonts, three weights with Light the default (H50 b), and no title row (H75 a).
  - Clock's four faces: Numerals (the default), Dial, Day and World. The second hand is a setting, off by default (H31 b).
- **Acceptance criteria:** AC3, AC4 (`clockW`), AC5, AC15.
- **Tests:** `features/dashboard/faces/faces.test.ts`; `features/dashboard/faces/solar.test.ts` "day bands"; fit rows per face × font × weight.
- **Start here:** `studio-group4.js` (`FACEF` font list and weight triplets, `fstyle`, `:66-100` measuring, `:101` `clockW`, `:468` `expanded4`); `ui/widgets/clock-widget.tsx:61`; `registry/config-forms.tsx` (timezones).
- **Build:**
  - Bundle the fonts (spec assumption 7) and load each lazily.
  - Re-measure after `document.fonts` loads.
  - Bundle `zone1970.tab` coordinates for the day bands (assumption 8).
  - Sky hue tokens per shade, dropped in monochrome (H32 b).
- **Traps:** Bodoni's content box overflows its line, so give its glyph box a fixed 1em height; check every face at Bold.

### HW-41 · Weather

- **Read first:** *Every widget block*.
- **Goal:** W45 at 1×1 and 2×1 with three faces (Number, Sky, Chart). It becomes a data source and keeps its last value. It gets a °C/°F setting, and its states are unset, error, stale and Fahrenheit.
- **Acceptance criteria:** AC3, AC4 (`weatherW`), AC5, AC15.
- **Tests:** `features/dashboard/weather.test.ts` (extend); fit rows.
- **Start here:** `studio-group4.js:171` `weatherW`; `features/dashboard/weather.ts:5-6`; `ui/widgets/weather-widget.tsx:106-137` (config and refetch; move to `useSource` with `sessionResources`).
- **Traps:** open-meteo has no key; ask for daily sunrise and sunset; no emoji icons.

### HW-42 · Countdown

- **Read first:** *Every widget block*.
- **Goal:** W46 at 1×1 and 2×1 with four faces (Number, Days, Ring, Since). It counts to a date or to an item (event, due date, booking). Passed says so quietly, with Count up or Remove (H77 a).
- **Acceptance criteria:** AC3, AC4 (`countW`), AC5, AC15.
- **Tests:** `features/dashboard/countdown.test.ts` (extend); fit rows.
- **Start here:** `studio-group4.js:215` `countW`; `features/dashboard/countdown.ts`; `ui/widgets/countdown-widget.tsx`; items from events (`calendar.listModule`), task due dates (tasks in the data context) and bookings (`lib/runtime.types.calendar.ts:209`).
- **Traps:** no "🎉"; redraw at most once a minute (once a second only with seconds shown).

### HW-43 · Time

- **Read first:** *Every widget block*.
- **Goal:** W11 at 1×1, 2×1 and 2×2: time tracked over the last 7 days by project (H76 a).
- **Acceptance criteria:** AC3, AC4 (`timeW`), AC5.
- **Tests:** `features/tasks/home.test.ts` "week time"; fit rows.
- **Start here:** `studio-group4.js:272` `timeW`; `features/tasks/home.ts:118` `weekTime`; `features/tasks/model.ts:431` `TimeReportQuery` (`from`, `to`); `ui/widgets/timetracking-widget.tsx:50`.
- **Traps:** the big number snaps to the steps.

### HW-44 · Soundspace and Habits

- **Read first:** *Every widget block*.
- **Goal:** W12 Soundspace at 2×1 and 2×2 (play or pause, the mixes footer) and W47 Habits at 2×1 and 2×2 (one click ticks), both redrawn on the kit and tokens and respecting view-only.
- **Acceptance criteria:** AC3, AC4 (`soundW`, `habitsW`), AC5.
- **Tests:** `features/dashboard/habits.test.ts` (extend); `features/soundspace` widget test; fit rows.
- **Start here:** `studio-group4.js:313` `soundW`, `:366` `habitsW`; `features/soundspace/ui/soundspace-widget-lazy.tsx`; `ui/widgets/habits-widget.tsx`; `features/dashboard/habits.ts`.
- **Traps:** Habits' tick must not lose writes to its own re-seed (the DB-5 incident); hard-coded sizes and colours go.

### HW-45 · Quick capture

- **Read first:** *Every widget block*.
- **Goal:** W31 at 1×1 (a button that opens the capture bar) and 2×1 (a field). It captures into the page's scope.
- **Acceptance criteria:** AC3, AC4 (`captureW`), AC5.
- **Tests:** `ui/widgets/quick-capture-widget.test.tsx` "no double task"; fit rows.
- **Start here:** `studio-group4.js:326` `captureW`; `ui/widgets/quick-capture-widget.tsx`; the capture bar (`specs/search-and-new.md`).
- **Traps:** a double Enter must not make two tasks (the DB-5 incident); ⌘N belongs to the bar.

### HW-46 · Shortcuts

- **Read first:** *Every widget block*.
- **Goal:** W38 at 1×1, 2×1 and 2×2: buttons that each do one thing, run as commands by id with arguments. Small cells are bare.
- **Acceptance criteria:** AC3, AC4 (`shortcutsW`), AC5.
- **Tests:** `features/dashboard/shortcuts.test.ts` "runs by id"; fit rows.
- **Start here:** `studio-group4.js:343` `shortcutsW`; `lib/keymap/commands.json` (SN-1) and the action list SN-5 builds (`specs/search-and-new.md`), which runs a command by id with arguments; `.design/command-bar/REPLAN.md:37`.
- **Traps:** an unknown command id shows a quiet broken state, never throws.

### HW-47 · Getting started

- **Read first:** *Every widget block*.
- **Goal:** W51 at 2×1 and 2×2, first run only: about five setup steps that tick themselves. It leaves when they're done or dismissed.
- **Acceptance criteria:** AC3, AC4 (`startW`), AC5.
- **Tests:** `features/dashboard/getting-started.test.ts`; fit rows.
- **Start here:** `studio-group4.js:381` `startW` (the five steps); `features/onboarding/flow.ts`, `copy.ts`; facts from tasks in the data context, calendar accounts (`lib/runtime.types.calendar.ts`) and workspace members.
- **Traps:** steps read real facts (a task captured, a calendar connected), never a stored checkbox alone.

### HW-48 · Project progress

- **Read first:** *Every widget block*.
- **Goal:** W25 at 1×1, 2×1 and 2×2: open against done, and what's due next. It covers the timedone state.
- **Acceptance criteria:** AC3, AC4 (`progressW`), AC5.
- **Tests:** `features/tasks/home.test.ts` "progress"; fit rows.
- **Start here:** `studio-group4.js:405` `progressW`; tasks and projects in the data context.

### HW-50 · Upcoming

- **Read first:** *Every widget block*.
- **Waits on HW-0** (Upcoming's frames).
- **Goal:** W48 at 2×2, 4×2 and 4×4: scheduled and due tasks for the next days, grouped by day, with copy and labels unified.
- **Acceptance criteria:** AC3, AC4 (group 5 frames), AC5.
- **Tests:** `features/tasks/home.test.ts` "upcoming"; fit rows.
- **Start here:** `features/tasks/home.ts:306` `upcomingForHome`, `:327` `fitUpcoming`; `ui/widgets/upcoming-widget.tsx`; `e2e/tests/home-widgets.spec.ts:115`.

### HW-51 · Agenda

- **Read first:** *Every widget block*. **Waits on HW-0** (Agenda's frames).
- **Goal:** W03 at 2×2 and 4×4: the next days as a list.
- **Acceptance criteria:** AC3, AC4, AC5.
- **Tests:** `features/calendar/agenda.test.ts`; fit rows.
- **Start here:** `features/calendar/today.ts:45` (extend to days); `calendar.listModule` in the data context.

### HW-52 · Month

- **Read first:** *Every widget block*. **Waits on HW-0** (Month's frames).
- **Goal:** W04 at 2×2: a month with busy days marked by shape; a day opens Calendar there.
- **Acceptance criteria:** AC3, AC4, AC5.
- **Tests:** `features/calendar/month.test.ts`; fit rows.
- **Start here:** `calendar.listModule` in the data context; `widget-nav.ts:24` `openModuleRoute`.

### HW-53 · Pinned note

- **Read first:** *Every widget block*. **Waits on HW-0** (Pinned note's frames).
- **Goal:** W32 at 2×2 and 4×4: a note's content with tickable checklists.
- **Acceptance criteria:** AC3, AC4, AC5.
- **Tests:** `features/notes/pinned.test.ts`; fit rows.
- **Start here:** Notes' read and checklist write through `getRuntime()`; `ui/widgets/notes-widget.tsx`.
- **Traps:** a checklist tick is a one-step control; view-only hides it.

### HW-60 · Starter pages

- **Goal:** a new person's first Home is the page for their onboarding role. Getting started sits at the top right on the first Home; "a team" swaps Team now into the bottom right (H61 a).
- **Acceptance criteria:** AC10: a new person's first Home is their role's starter page with Getting started at the top right; "a team" swaps in Team now.
- **Tests:** `engine/starter-pages.test.ts` "six roles".
- **Start here:**
  - `HOME` and `ROLES` in the studio page (each role's tiles and sizes, as drawn);
  - `engine/default-layout.ts:14`;
  - `features/onboarding/copy.ts:97` and `flow.ts` (roles);
  - `.claude/rules/dashboard.md` (the default fills the grid);
  - MOD-173 (DF-15).
- **Traps:** a layout seeded for one person never overwrites a saved one; each page fills 32 cells.
- **Not in this block:** nothing else; every widget a role page uses is a dependency, so the pages ship as drawn.

### HW-61 · Tidy up

- **Goal:** nothing of the old Home is left.
- **Acceptance criteria:** AC1–AC15 hold on a full run.
- **Tests:** the whole `home-fit.spec.ts` and `home-widgets.spec.ts` visual run; `bun run verify`.
- **Start here:**
  - `registry/catalog.ts:223` (`SHIPPED_WIDGET_TYPES`, stale "ComingSoon" comments);
  - `registry/config-forms.tsx`, `widget-density.ts` (the old row budget);
  - any old body still present;
  - `docs/decisions/dashboard.md` (statuses);
  - `.claude/rules/dashboard.md` (update for the kit and expanded view).
- **Traps:** stage explicit paths.

## Seams with other projects

- **Mike:** HW-D1…D7 (assumption 15); Inbox's row fields in HW-18 (REPLAN §12.2 filed them for him; the agent proposes doing them in app code, his review on the PR); the §5 snapshot contract and native renderers, later (H12 a).
- **Command bar (#5):** Home's default keys (HW-4) and Shortcuts running commands by id (HW-46 waits on SN-5).
- **Contacts v4:** Portfolio and Hub read the company rollup only, so K4's "One screen" can change Contacts freely.
- **ANW Crew:** Board and Agent output pin draw agents with Crew's faces (CREW-7, built).
- **Data plane:** new Home sources follow the Conductor once `specs/data-plane.md` lands.
- **Onboarding:** the six roles and Getting started's steps (HW-47, HW-60).

## Out of scope

- **Native Home, the snapshot endpoint, the App Group and native renderers** (H12 a). The dock reusing Small and Medium (H13 a) comes with native.
- **Wave 2 widgets not drawn:** W06 Slipped, W07 Day load (its "next gap" face was drawn, `gapFaceW`, and waits with it), W08 Week ahead (its "usual range" face, `weekFaceW`, waits with it), W13 My status, W18 Bookings, W22 Pipeline, W23 Clocks for people, W26 Files, W29 Up for grabs, W40 Link card, W42 Done.
- **The rest of the catalogue:**
  - Later: W24 Dates, W27 Client page, W30 Huddles, W34 Daily note, W41 Picture, W43 Weekly review.
  - Parked: W54 At risk and W58 On this day.
  - Waiting on agents work: W55 My promises.
  - Waiting on Portfolio and Inbox: W60 People who matter.
- **View sources beyond Tasks, Notes and Chat** (Mail labels, Contacts statuses).
- **The two new inputs** for Waiting on (chat questions with no reply) and On my plate (mail that needs your reply).
- **Stacks** (H9), **Display mode** (H40), **usage counts** (H42 a), **per-widget colour** (H17, waits for themes), **a backdrop** (H39 a), **motion** (H62 b).
- **Mobile and tablet layouts** (desktop only, min 1024×700).

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are filled; the design itself is the studio and the REPLAN, cited per block.
- [x] **Every acceptance criterion has at least one test**, with its plain-English note.
- [x] **Open questions is empty.** What isn't drawn yet is block HW-0; the reads that don't exist yet are blocks HW-D1…D7 for Mike.
- [x] **Data model is named and Supabase-first:**
  - layout v2 in the existing `dashboard_layouts` blob (no migration);
  - widget vocabularies stay in the app as opaque client prefs (assumption 3);
  - new server reads are HW-D1…D7, specced by Mike.
- [x] **Module feature:** Home is the widget surface itself. Spine reads (links, activity, notifications) are named per block; no MCP tools change.
- [x] **Execution blocks** are decomposed, sequenced and context-sized.
- [x] **Every block has a brief** of at most 3 KB. Widget briefs send the reader to *Every widget block*.
- [x] **Design constraints:** tokens only (new display and sky tokens in `tokens.css`), shadcn-wrapped primitives (the dialog for the expanded view), DESIGN_RULES R1–R10.
- [x] **Manual-test surfaces:** Home at 1440×900 and 1024×700; each widget's expanded view; edit mode (drag, resize, gallery); a scoped page; a first-run account.

**Ready to execute,** once the designer approves the blocks: HW-0 to HW-4, and HW-10 to HW-16, HW-18, HW-20 to HW-25, HW-30, HW-35, HW-36 and HW-40 to HW-48 (HW-46 also waits on SN-5).

**Not ready yet:**
- HW-D1…D7: Mike specs each first.
- Waiting on HW-0's frames: HW-5, HW-6, HW-7 and HW-50…53.
- Waiting on a Mike read: HW-15b, HW-17, HW-26, HW-31, HW-32, HW-33 and HW-34.
- HW-60 and HW-61 come last.

## Open questions

- [x] (none)
