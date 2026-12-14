# Spec: Home widgets

> Status: **Draft** (waiting on the designer's approval of the blocks; group 5 blocks are gated on drawings, see *Execution blocks*) · Owner: maciej · Related: `.design/home-widgets/REPLAN.md` (every call H1–H79), `.design/home-widgets/round-2-catalogue.md` (W01–W60), the widget studio (`.design/home-widgets/prototypes/widget-studio.html`, published at https://claude.ai/artifact/JUxQvZorTjWVnKSYKohmCh), `docs/moduo-module-contract.md`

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

- **A saved layout from today** (version 1, sizes S/M/L/XL, old types) opens as version 2 with the same tiles in the same places:
  - S→Large, M→Extra large, L→Big, XL→Wide;
  - retired types map per the table in HW-1.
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

- **AC1** — Home offers six sizes (1×1, 2×1, 2×2, 4×2, 4×4, 8×2) on the 8×4 grid. Each widget offers exactly the sizes the studio drew for it. Cells stretch at every window.
- **AC2** — A saved layout from today opens with the same widgets in the same places, mapped to the new sizes and types. Nothing is lost, unknown kinds included.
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
| `features/dashboard/engine/layout-v2.test.ts` · "v1 opens as v2" | AC2 | A v1 layout comes back with the same positions, mapped sizes and mapped types |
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
| `scripts/ci` copy check in `features/dashboard/kit/copy.test.ts` · "no dot, no full stop" | AC14 | No "·" in any widget string; empty-state strings end without a full stop |
| `features/dashboard/faces/faces.test.ts` · "faces" | AC15 | Each face offers its fonts and weights; Light is the default; faces have no title row |
| One unit test per shaper (named in each widget brief) | AC4 | The widget's pure shaper turns module data into exactly the rows its frames show |

## Assumptions & technical decisions

Each entry gives who decided it, what, why, and the rejected alternative. Everything here is the agent's choice, deferred: confirmed for building, revisitable.

1. **React first, native later.** Built in `apps/app` (the web and desktop app). The GPUI port reaches Home at step 9 (`specs/native-foundation.md`).
   - Why: H12 a, and `apps/native` has no Home yet.
   - Rejected: building native renderers now.
2. **The re-plan's §5 data contract, cut to what the web app needs.**
   - The closed vocabularies live once in `supabase/functions/_shared/contracts/widgets.ts`, exported from `index.ts`, with `parse`/`normalize`/`is` helpers as in `vocabularies.ts`:
     - widget kinds;
     - sizes;
     - states (`ok | empty | signedOut | error | noAccess`);
     - actions (`task.complete | focus.toggle | calendar.join | habit.tick | capture.open`).
   - Each widget gets a pure shaper with a typed `WidgetSnapshot` (`{kind, size, generatedAt, staleAfter, state, payload, actions, links}`).
   - Why: it's ready for native and keeps renderers dumb.
   - Rejected: the snapshot endpoint, the App Group and native renderers. Those wait for native and stay Mike's to confirm.
3. **No Postgres CHECK for widget kinds (a recorded exception to rule 4).**
   - Kinds live only inside the versioned `dashboard_layouts.layout_data` JSONB blob, and no column holds them.
   - The sanitizer normalizes, keeping unknown kinds rather than dropping them.
   - Rejected: a JSONB CHECK, which would reject a newer client's layout written for an older schema.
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
10. **Keys in the one key table** (`commands.json`, built by SN-1), rebindable through SN-2.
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
12. **Retired types map forward:**
    - `tasks`→focus, `pomodoro`→focus-timer, `calendar`→today, `notes`→recent-notes, `email`→inbox, `chat`→catch-up;
    - `needs-attention` and `reconnect`→people-to-reach (one tile kept, the other freed);
    - `recently-linked`→activity (H71 a), `pinned`→hub (its smallest size);
    - `team`, `upcoming`, `timetracking`(→time), `clock`, `weather`, `countdown`, `quick-capture`, `habits`, `soundspace` and `board` keep their kind.
13. **Decisions this supersedes** (marked superseded in `docs/decisions/dashboard.md` by HW-1 and HW-3):
    - the original rebuild's S/M/L/XL presets (`:43`, DB-1's preset sizes);
    - DB-6/7's inline config (Weather, Countdown, Pinned and Soundspace move into settings in the expanded view);
    - DB-8's "⋯ popovers only for Clock, Pomodoro and Tasks";
    - DB-4's version-1 blob, which gains version 2.
    
    Kept: the 8×4 grid, no header, hand-rolled drag, the bottom-bar Edit and dots, the session cache.
14. **Inbox rows read Mail's own row.** HW-18 extends `EmailInboxThreadRow` (`features/email/widget.ts`) from the desktop mail engine's `MailThreadRow` fields: snippet, message count, unread, attachment and invite flags, follow-up due, and per-account `syncState`.
    - Rejected: a task for Mike. It's app code over data the engine already has.
15. **Pulse reads day counts from the same activity rows as a company's last touch** (`features/contacts/company.ts:143`, `computeLastTouch`).
    - A new read-only SQL function returns 26 weeks of per-day touch counts per company, under the caller's RLS. Its migration is applied with the usual ask (rule 11).
    - Rejected: shaping 26 weeks of raw activity on the client.
16. **Decisions across channels.** Chat's `listDecisions(channelId)` (`lib/runtime.chat.supabase.ts:677`) is per channel. HW-32 adds a workspace-wide read, a new function over the same `decision_at` column, limited to the channels the reader can see.
    - Rejected: looping over channels from the client.
17. **Waiting on and On my plate ship from the data that exists:**
    - waiting tasks, mail "Remind me if no reply" (`followUpAt`), handoffs, @mentions and Catch up.
    
    The two new inputs (chat questions with no reply; mail that needs your reply) are later work in Chat and Mail, not here (catalogue §2).

## Execution blocks

Order follows H15 a: the kit first, then widgets group by group. Home works after every block. **G5** marks blocks gated on group 5, the studio drawings he asked for on 2026-12-14 (H78): Upcoming, Agenda, Month and Pinned note. The agent adds the page-level pieces drawn so far only as small mock-ups: the gallery and resize at true size, naming and scoping a page, a page's "when", and rename or hide a title. A G5 block starts only once its frames are settled.

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| HW-1 | Six sizes and layout v2 | Size table, layout v2 with v1 read, type mapping, today's bodies at new sizes | AC1, AC2 | — |
| HW-2 | The widget kit | Fit rules, display tokens, states, illustrations, focus ring, fit test harness | AC3, AC5, AC13, AC14 | HW-1 |
| HW-3 | Expanded view and settings | Click model, the centred box, settings (rename, hide title, size) | AC6, AC7 | HW-2 |
| HW-4 | Keyboard | Home keys in the key table, focus ring on tiles and rows | AC11 | HW-3 |
| HW-5 | Gallery and resize | Gallery in the box, corner resize, agents gate | AC8, AC12 | HW-3, G5 |
| HW-6 | Pages: name, scope, when | Page names, scoped pages, "when" rules, dots show the rule | AC9 | HW-3, G5 |
| HW-10 | Focus | W09 at 1×1, 2×1, 2×2, 4×2 | AC3–AC5 | HW-3 |
| HW-11 | Focus timer | W10 at 1×1, 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-12 | Today | W01 at 2×2, 4×2, 8×2 | AC3–AC5 | HW-3 |
| HW-13 | Up next | W02 at 1×1, 2×1 | AC3–AC5 | HW-3 |
| HW-14 | Deadlines | W05 at 1×1, 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-15 | View | W37 at 2×1–4×4, with the "by urgency" face | AC3–AC5 | HW-3 |
| HW-16 | Close the day | W53 at 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-17 | Pick up | W57 at 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-18 | Inbox | W49 at 4×2, 4×4, Mail's row | AC3–AC5 | HW-3 |
| HW-20 | Waiting on | W14 at 2×1, 2×2, 4×2 | AC3–AC5 | HW-3 |
| HW-21 | On my plate | W15 at 2×1, 2×2, 4×2 | AC3–AC5 | HW-3 |
| HW-22 | People to reach | W21 at 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-23 | Team now | W28 at 2×2, 4×2, 4×4 | AC3–AC5 | HW-3 |
| HW-24 | Board | W52 at 2×2, 4×2 | AC3–AC5, AC12 | HW-3 |
| HW-25 | Catch up | W50 at 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-26 | Agent output pin | W59 at 2×1, 2×2 | AC3–AC5, AC12 | HW-3 |
| HW-30 | Hub | W19 at 1×1–4×4 (Pinned item is its smallest) | AC3–AC5 | HW-3 |
| HW-31 | Portfolio | W20 at 2×2, 4×2, 4×4, 8×2 | AC3–AC5 | HW-3 |
| HW-32 | Decisions | W16 at 2×1, 2×2, 4×2, workspace-wide read | AC3–AC5 | HW-3 |
| HW-33 | Meeting | W17 at 2×1, 2×2, 4×2 | AC3–AC5 | HW-3 |
| HW-34 | Pulse | W56 at 2×1; Portfolio's Pulse face at 4×2; day-count read | AC3–AC5 | HW-31 |
| HW-35 | Activity | W35 at 2×2, 4×4, with Recently linked folded in | AC3–AC5 | HW-3 |
| HW-36 | Recent notes | W33 at 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-40 | Faces and Clock | Face system (fonts, weights, picker), Clock's four faces at 1×1, 2×1, 2×2 | AC3–AC5, AC15 | HW-3 |
| HW-41 | Weather | W45 faces at 1×1, 2×1, as a data source | AC3–AC5, AC15 | HW-40 |
| HW-42 | Countdown | W46 faces at 1×1, 2×1, to a date or an item | AC3–AC5, AC15 | HW-40 |
| HW-43 | Time | W11 at 1×1, 2×1, 2×2, last 7 days | AC3–AC5 | HW-3 |
| HW-44 | Soundspace and Habits | W12 and W47 redrawn at 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-45 | Quick capture | W31 at 1×1 (button), 2×1 (field), into the page's scope | AC3–AC5 | HW-3 |
| HW-46 | Shortcuts | W38 at 1×1, 2×1, 2×2, commands by id | AC3–AC5 | HW-3 |
| HW-47 | Getting started | W51 at 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-48 | Project progress | W25 at 1×1, 2×1, 2×2 | AC3–AC5 | HW-3 |
| HW-50 | Upcoming | W48 at 2×2, 4×2, 4×4 | AC3–AC5 | HW-3, G5 |
| HW-51 | Agenda | W03 at 2×2, 4×4 | AC3–AC5 | HW-3, G5 |
| HW-52 | Month | W04 at 2×2 | AC3–AC5 | HW-3, G5 |
| HW-53 | Pinned note | W32 at 2×2, 4×4 | AC3–AC5 | HW-3, G5 |
| HW-60 | Starter pages | Six role pages, first Home with Getting started, team swap | AC10 | HW-6, HW-47, every widget a page uses |
| HW-61 | Tidy up | Old bodies, stale catalog code, superseded decisions, full fit run | AC1–AC15 | every block above |

## Every widget block (read this first in any HW-1x to HW-5x block)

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

### HW-1 · Six sizes and layout v2

- **Goal:**
  - Home's grid offers the six sizes.
  - The layout is version 2 (spans, page name, scope, when, optional stack).
  - Today's saved layouts open unchanged, mapped forward.
  - Today's widget bodies render at the mapped sizes, so Home keeps working.
- **Acceptance criteria:**
  - AC1: six sizes (1×1, 2×1, 2×2, 4×2, 4×4, 8×2) on the 8×4 grid; each widget offers exactly its drawn sizes; cells stretch.
  - AC2: a saved layout from today opens with the same widgets in the same places, mapped; nothing lost, unknown kinds included.
- **Tests:**
  - `engine/grid-engine.test.ts` "six sizes";
  - `engine/layout-v2.test.ts` "v1 opens as v2" and "unknown kinds survive".
- **Start here:**
  - `features/dashboard/engine/types.ts:15-26` (`WidgetSize`, `SIZE_SPANS`, `WIDGET_SIZES`) and `:86-90` (layout version);
  - `engine/grid-engine.ts:40` `spanOf`, `:254` `resizeWidget`, `:355` `sanitizeWidget`, `:414` `sanitizeLayout`, `:437` `fitAllowedSizes`;
  - `registry/catalog.ts:20-220` (sizes per type);
  - `engine/default-layout.ts:14`;
  - `ui/widget-frame.tsx:89-111` (the size picker stays until HW-3).
- **Mapping:**
  - S (2×2)→Large, M (4×2)→Extra large, L (4×4)→Big, XL (8×2)→Wide.
  - Old types: `tasks`→`focus`, `pomodoro`→`focus-timer`, `calendar`→`today`, `notes`→`recent-notes`, `email`→`inbox`, `chat`→`catch-up`.
  - `needs-attention` and `reconnect`→`people-to-reach`: keep the first, free the second's cells.
  - `recently-linked`→`activity`, `pinned`→`hub` (config carries over), `timetracking`→`time`.
  - All other kinds stay.
- **Decisions that apply:**
  - `docs/decisions/dashboard.md:31` (DB-4, the blob) and `:40` (DB-1, the pure engine). Mark the preset-size part superseded and add a new entry for v2.
  - Kinds, sizes and states go into `supabase/functions/_shared/contracts/widgets.ts`. There's no CHECK, by design; record the exception.
- **Traps:**
  - A load never writes to the cloud (DF-12); v2 is written on the first real save.
  - The sanitizer must keep unknown kinds.
  - The engine copies `config` one level deep.
  - Compare freshness in ms.
- **Not in this block:** new bodies (HW-10 onwards), the corner resize (HW-5), pages' scope and when (HW-6).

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
  - the harness in `e2e/tests/visual/home-fit.spec.ts`, which runs the DOM check over every story the visual project lists. Port `check()` from `widget-studio.html:1106`.
- **Start here:**
  - The studio's kit: `prototypes/src/studio-group1.js:46-108` (`PAD`, `TITLE_MIN=160`, `LCMIN=860`, `fitRows`), `studio-group4.js:66-100` (`tW`, `fitBig`), `widget-studio.html:908` (`fit`).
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
- **Not in this block:** the expanded view (HW-3), faces (HW-40).

### HW-3 · Expanded view and settings

- **Goal:** every widget opens into one centred box over a dimmed Home, and settings live there.
- **Acceptance criteria:**
  - AC6: a click anywhere on a tile except a one-step control opens the expanded view (one centred box of about 960×640 over a dimmed Home: full list, one-step actions, quick edits, settings beside the live tile). ⌘-click and the title open the module.
  - AC7: in settings you can rename the widget, hide its title row and pick its size; an unset widget shows one "Set up".
- **Tests:** `ui/expanded-view.test.tsx` "click model".
- **Start here:**
  - The frames: `prototypes/src/studio-group1.js:467` `expanded1` (the shared header, list, settings column) and `.design/home-widgets/prototypes/expanded-widgets.html` (approved H20–H25).
  - Inbox's expanded frame in the studio at 1440×900 and 1024×700.
  - Code: `ui/widget-frame.tsx:51-88` (header link, ⋯, edit cluster), `ui/widget-body.tsx:55-65` (gates), `registry/config-forms.tsx:226-231` (popover forms to retire), `context/widget-actions-context.tsx` (`updateConfig`).
- **Build:**
  - `ui/expanded-view.tsx` on the wrapped dialog primitive: a header with the title, Open in <module> and close; a slot for the widget's full content; a settings column with the live tile at true size.
  - The click model in `widget-frame`: one-step controls stop propagation; ⌘-click and the title navigate via `widget-nav.ts`.
  - Settings: Name (rename, H17 b), Title row on or off, Size, then the widget's own options.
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
  - `apps/app/src/lib/hotkeys/commands.json` (SN-1's table; Home's ← → page keys are at `:751-767` of the pre-SN copy: search `dashboard`);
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
- **Decisions that apply:** spec assumption 10; `specs/search-and-new.md` (one key table, rebinding).
- **Traps:** don't steal keys while a text field has focus; off-screen pages are `inert`.
- **Not in this block:** the gallery's keys (HW-5).

### HW-5 · Gallery and resize (G5)

- **Goal:** in edit mode, the gallery opens in the expanded view's box, and a tile resizes by its corner.
- **Gated:** starts when group 5's gallery and resize frames are settled. Until then, today's gallery stays.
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
  - the H59 a and H60 a mock-ups in `widget-studio.html:1286-1298`;
  - group 5's frames once drawn.
- **Decisions that apply:** `docs/decisions/dashboard.md:19` (DB-8: the gallery opens from the bottom bar, which stays the trigger); `:34` (DB-3, hand-rolled drag).
- **Traps:**
  - A resize that can't fit is rejected, never wrapped (DB-1).
  - Live previews use fixture data, not live sources.
  - The default fills the grid, so adding a widget usually makes a page.
- **Not in this block:** pages (HW-6).

### HW-6 · Pages: name, scope, when (G5)

- **Goal:** a page can be named, scoped to a project, client, person or tag, and given a "when" that picks the page Home opens on.
- **Gated:** starts when group 5's frames for naming, scoping and the "when" are settled.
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
- **Goal:** W37 at 2×1, 2×2, 4×2 and 4×4: any saved list drawn with its module's own row. Sources are a Tasks view or filter, a Notes folder or a Chat channel. Unset shows "Set up", which opens settings. The "by urgency" face (group 4, `urgencyW`) is drawn at 2×2 and 4×2.
- **Acceptance criteria:** AC3, AC4 (`viewW`, `urgencyW`), AC5.
- **Tests:** `features/dashboard/view-source.test.ts` "three sources"; fit rows per source.
- **Start here:** `studio-group1.js:380` `viewW`; `studio-group4.js:429` `urgencyW`; `features/tasks/ui/use-saved-views.tsx`; Notes folders and Chat channels through the runtime (`getRuntime()`).
- **Traps:** each source gets its own data-context source (presence-gated by the widget's config); Mail labels and Contacts statuses are out.

### HW-16 · Close the day

- **Read first:** *Every widget block*.
- **Goal:** W53 at 2×1 and 2×2: what's still open across modules at day's end (tasks to roll, replies owed, meetings with no notes), each with its one step. The button says what it does (H66). The closed state has no "Tomorrow starts with…".
- **Acceptance criteria:** AC3, AC4 (`closeW`), AC5.
- **Tests:** `features/dashboard/close-day.test.ts` "open items"; fit rows.
- **Start here:**
  - `studio-group1.js:423` `closeW`;
  - drift: `features/tasks/helpers.ts` (drift) and MCP `tasks_drift`;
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
  - focus runs: `features/focus/engine.ts:907`;
  - notes: recent notes source (`notesV2.recent`);
  - checklists: `features/tasks/home.ts:78`;
  - mail drafts: the desktop mail engine (on desktop only).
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
  - `widget-studio.html:993` `inbox`, `:908` `fit`;
  - `features/email/widget.ts:70` `shapeEmailInbox` (extend `EmailInboxThreadRow` with snippet, messageCount, unread, attachment and invite flags, follow-up due, and each account's syncState, from `MailThreadRow`);
  - `features/email/v4/mail-list-row.tsx`, `system-lines.tsx`, `mail-states.tsx`;
  - `ui/widgets/email-inbox-widget.tsx` (old body reads the store directly; move it onto a data-context source).
- **Traps:** the mail engine is desktop-only; on the web, show "Mail lives on your Mac."; counts are true counts, never the cut list.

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
- **Start here:** `studio-group2.js:115` `plateW`; handoffs in `features/tasks/model.ts`; `features/chat/catchup/widget.ts:34`; the chat "addressed to me" read.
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
- **Start here:** `studio-group2.js:290` `pinW`; `lib/runtime.types.anw.ts:252-260,367` (runs, progress line); the Board source in `dashboard-data-context.tsx` (`anw.board`).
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
- **Start here:** `studio-group3.js:189` `portfolioW`; `features/contacts/company.ts` (rollup); tasks in the data context.
- **Traps:** state is words and shape, never colour alone; seam with Contacts v4 (K4 "One screen"): read through the company rollup only.

### HW-32 · Decisions

- **Read first:** *Every widget block*.
- **Goal:** W16 at 2×1, 2×2 and 4×2: decisions marked in chat, newest first. A row shows the message's words, then when, who and where. It's scoped on a client page. Wide tiles show the newest large on the left.
- **Acceptance criteria:** AC3, AC4 (`decisionsW`), AC5.
- **Tests:** `features/chat/decisions.test.ts`; a migration test for the workspace-wide read; fit rows.
- **Start here:** `studio-group3.js:223` `decisionsW`; `lib/runtime.chat.supabase.ts:677` `listDecisions(channelId)`; `features/chat/model.ts:166-168` (`decisionAt`, `decisionBy`).
- **Build:** a read-only SQL function listing decisions across the channels the caller can read (security invoker, RLS), plus its migration. Ask before applying (rule 11).
- **Traps:** never widen what a reader can see; test with a channel the reader isn't in.

### HW-33 · Meeting

- **Read first:** *Every widget block*.
- **Goal:** W17 at 2×1, 2×2 and 4×2: one widget that changes with the meeting.
  - **Before**, from 30 minutes: who's coming, the last mail and chat with them, open tasks, linked notes.
  - **During:** Join, the note, Add task.
  - **After**, up to 2 hours: Write the recap, Turn notes into tasks.
  - **Nothing near:** shows the next meeting quietly (H72).
- **Acceptance criteria:** AC3, AC4 (`meetingW`), AC5.
- **Tests:** `features/calendar/meeting.test.ts` "phases"; fit rows.
- **Start here:** `studio-group3.js:253` `meetingW`; `features/calendar/today.ts:45`; spine links for notes and tasks; Contacts for people.
- **Traps:** the mail part is desktop-only; phase changes re-shape on the minute.

### HW-34 · Pulse

- **Read first:** *Every widget block*.
- **Goal:** W56 at 2×1: one client's touches as a day grid over 26 weeks, filled squares by count. It's also Portfolio's Pulse face at 4×2: one strip per client.
- **Acceptance criteria:** AC3, AC4 (`pulseW`), AC5.
- **Tests:** `features/contacts/pulse.test.ts`; a migration test; fit rows.
- **Start here:** `studio-group3.js:321` `pulseW`; `features/contacts/company.ts:143` `computeLastTouch` (the same activity rows).
- **Build:** a read-only SQL function returning per-day counts for the last 26 weeks per company, under the caller's RLS. Ask before applying (rule 11).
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
- **Start here:** `studio-group4.js:215` `countW`; `features/dashboard/countdown.ts`; `ui/widgets/countdown-widget.tsx`.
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
- **Start here:** `studio-group4.js:343` `shortcutsW`; `apps/app/src/lib/hotkeys/commands.json` and its generated types (SN-1); `.design/command-bar/REPLAN.md:37` (commands by id).
- **Traps:** an unknown command id shows a quiet broken state, never throws.

### HW-47 · Getting started

- **Read first:** *Every widget block*.
- **Goal:** W51 at 2×1 and 2×2, first run only: about five setup steps that tick themselves. It leaves when they're done or dismissed.
- **Acceptance criteria:** AC3, AC4 (`startW`), AC5.
- **Tests:** `features/dashboard/getting-started.test.ts`; fit rows.
- **Start here:** `studio-group4.js:381` `startW`; `features/onboarding/flow.ts`, `copy.ts`.
- **Traps:** steps read real facts (a task captured, a calendar connected), never a stored checkbox alone.

### HW-48 · Project progress

- **Read first:** *Every widget block*.
- **Goal:** W25 at 1×1, 2×1 and 2×2: open against done, and what's due next. It covers the timedone state.
- **Acceptance criteria:** AC3, AC4 (`progressW`), AC5.
- **Tests:** `features/tasks/home.test.ts` "progress"; fit rows.
- **Start here:** `studio-group4.js:405` `progressW`; tasks and projects in the data context.

### HW-50 · Upcoming (G5)

- **Read first:** *Every widget block*.
- **Gated:** starts when group 5's Upcoming frames are settled.
- **Goal:** W48 at 2×2, 4×2 and 4×4: scheduled and due tasks for the next days, grouped by day, with copy and labels unified.
- **Acceptance criteria:** AC3, AC4 (group 5 frames), AC5.
- **Tests:** `features/tasks/home.test.ts` "upcoming"; fit rows.
- **Start here:** `features/tasks/home.ts:306` `upcomingForHome`, `:327` `fitUpcoming`; `ui/widgets/upcoming-widget.tsx`; `e2e/tests/home-widgets.spec.ts:115`.

### HW-51 · Agenda (G5)

- **Read first:** *Every widget block*. **Gated** on group 5's Agenda frames.
- **Goal:** W03 at 2×2 and 4×4: the next days as a list.
- **Acceptance criteria:** AC3, AC4, AC5.
- **Tests:** `features/calendar/agenda.test.ts`; fit rows.
- **Start here:** `features/calendar/today.ts:45` (extend to days); `calendar.listModule` in the data context.

### HW-52 · Month (G5)

- **Read first:** *Every widget block*. **Gated** on group 5's Month frames.
- **Goal:** W04 at 2×2: a month with busy days marked by shape; a day opens Calendar there.
- **Acceptance criteria:** AC3, AC4, AC5.
- **Tests:** `features/calendar/month.test.ts`; fit rows.
- **Start here:** `calendar.listModule` in the data context; `widget-nav.ts:24` `openModuleRoute`.

### HW-53 · Pinned note (G5)

- **Read first:** *Every widget block*. **Gated** on group 5's Pinned note frames.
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
  - `widget-studio.html:1210-1218` (`HOME` and `ROLES`: each role's tiles and sizes, as drawn);
  - `engine/default-layout.ts:14`;
  - `features/onboarding/copy.ts:97` and `flow.ts` (roles);
  - `.claude/rules/dashboard.md` (the default fills the grid);
  - MOD-173 (DF-15).
- **Traps:** a layout seeded for one person never overwrites a saved one; each page fills 32 cells.
- **Not in this block:** pages a role uses whose widgets aren't built yet fall back to the nearest built widget, listed in the PR.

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
- [x] **Open questions is empty.** The undrawn pieces are gated blocks (G5), not open questions.
- [x] **Data model is named and Supabase-first:**
  - layout v2 in the existing `dashboard_layouts` blob (no migration);
  - two new read-only SQL functions, for Decisions (HW-32) and Pulse (HW-34);
  - the no-CHECK exception recorded.
- [x] **Module feature:** Home is the widget surface itself. Spine reads (links, activity, notifications) are named per block; no MCP tools change.
- [x] **Execution blocks** are decomposed, sequenced and context-sized.
- [x] **Every block has a brief** of at most 3 KB. Widget briefs send the reader to *Every widget block*.
- [x] **Design constraints:** tokens only (new display and sky tokens in `tokens.css`), shadcn-wrapped primitives (the dialog for the expanded view), DESIGN_RULES R1–R10.
- [x] **Manual-test surfaces:** Home at 1440×900 and 1024×700; each widget's expanded view; edit mode (drag, resize, gallery); a scoped page; a first-run account.

**Ready to execute** for HW-1 to HW-4, HW-10 to HW-48 and HW-61, once the designer approves the blocks. HW-5, HW-6 and HW-50 to HW-53 wait on group 5; HW-60 waits on HW-6 and its pages' widgets.

## Open questions

- [x] (none)
