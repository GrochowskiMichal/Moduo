# Spec: Native Tasks visual parity (NV)

> Status: **Draft** · Owner: mike · Related: `specs/native-tasks.md` (behaviour, done), `specs/native-foundation.md` (primitives), `.design/tasks-polish/BRIEF.md`, `.design/top-panel-polish/DESIGN_BRIEF.md`, `.design/tasks-v3/research/visual-audit.md`, `docs/DESIGN_SYSTEM.md`, `docs/DESIGN_RULES.md`

## Scope

The native Tasks module (`apps/native`) does everything the React Tasks does, but it does not look like it: the view header, the detail pane, the board cards, the timeline and the dialogs are hand-built boxes, the top and bottom bars are partial, and nothing ever compared the two pictures (Gate B compared behaviour). This spec makes the native window look the same as the React/Tauri Tasks, surface by surface, and proves it with a screenshot diff: both apps run on one seeded workspace with a frozen clock, every scene is captured from each, and a block is done when its scenes pass the diff budget. It changes looks only; behaviour, data and the backend stay as `specs/native-tasks.md` left them.

Mike's calls (2026-11-30): the top bar shows every module tab, the unported ones opening a placeholder page; the bar controls that belong to unported features look the same and open stand-ins; the four Gate B differences close in looks only (rich editing stays with the Editor spike); each block passes on the default look (dark, comfortable, default radius) and the last block sweeps every density, radius, shade and accent.

## Product behavior & UX

- **The rule:** for every Tasks surface, the native window shows the same elements, in the same places, with the same icons, words, sizes, spacing, colours and states as the React Tasks in the Tauri app at the same window size. Where React shows nothing (an empty Blocks section, a closed fold), native shows nothing.
- **Top bar:** workspace switcher with the workspace mark and name; all module tabs (Home, Notes, Tasks, Calendar, Email, Contacts, Chat) with their icons and the unread dot; on the right the sync status, the Soundspace and Focus session chips (only while active, as in React), help, the bell with its count badge, and the avatar. A tab for a module that is not native yet opens a quiet placeholder page in the centre: the module's icon and name, "Not in the native app yet", and an "Open in Moduo" link that opens the web app on that module.
- **Bottom bar:** the panel toggles at both ends and, centred, Search, Compose and + with their tooltips and key hints. Stand-ins until Spine is native: + opens Tasks quick add, Search opens Tasks search (/), Compose opens quick add into the Inbox.
- **Help** opens the same menu as React (items that need unported features open the web app). **Bell** opens the same panel, empty ("You're all caught up") until notifications are native. **Avatar** opens the status menu with the items that work natively.
- **Description and comments** read as formatted text exactly as React shows them (headings, lists, links, code, mentions as chips); the reactions row and the @ button show as in React. Editing a description stays the Markdown source until the Editor spike.
- **Done looks the same** on the default look first; the full sweep (comfortable, compact, dense × default, sharp, round radius × the shades × the accents) runs at the end.

## Edge cases

- Text rendering differs by engine (Chromium/Skia vs CoreText/Metal): the diff tolerates antialiasing at glyph edges, never a moved or resized element.
- Relative dates ("Today", "in 3 days") follow the frozen clock in both apps, so scenes never drift with the wall clock.
- Avatars: the seeded people have no photos, so both apps show initials; a photo scene uses a bundled fixture image.
- A surface React draws with a feature native lacks (e.g. a hover card): native shows the same closed state, and the scene list marks the open state as a known exception in `e2e/parity/exceptions.json` with its reason.
- Scroll position, focus rings and hover: scenes set them explicitly (no pointer over the window unless the scene hovers something).
- The local stack is shared: the seed makes its own person and workspace and touches nothing else; it never resets the stack.

## Acceptance criteria

- **AC1** — One command (`bun run parity`) seeds the parity workspace, captures every scene from the web app and the native app at 1280×840, diffs them, and writes a report with side-by-side, overlay and diff images and a pass or fail per scene.
- **AC2** — Captures are repeatable: two runs of the same commit give the same verdicts (frozen clock, fixed data, no animation, fixed window size and scale).
- **AC3** — The diff budget is calibrated, written down and enforced: a scene passes when its pixel difference after antialiasing tolerance is within the budget, overall and per region (top bar, rail, centre, detail, bottom bar).
- **AC4** — Every primitive React Tasks uses has a native counterpart that matches it (tag chips with "+n", tag dot, breadcrumb, status, priority and energy glyphs, assignee avatar, toolbar separator).
- **AC5** — Top bar and bottom bar scenes pass; module tabs open their placeholder; the stand-ins open what this spec says.
- **AC6** — Rail scenes pass (places with counts, Views, areas, projects with dots, New project row, Archived and Recently deleted footer).
- **AC7** — View header scenes pass for every place and layout (title and count, icon buttons, view switch, + New, the narrow form).
- **AC8** — List scenes pass (rows with every cell, selection, done, nested, group headers, folds, Show more, column header).
- **AC9** — Detail pane scenes pass (header, breadcrumb, handle, title with complete toggle, properties with icons, tags, "+N" fields, description, subtasks, relations only when present, feed and composer).
- **AC10** — Board scenes pass (columns, lanes, cards with meta, folded column, empty column).
- **AC11** — Timeline scenes pass (toolbar, header tiers, today, rows, bars, no-date panel).
- **AC12** — Focus, Upcoming and Inbox scenes pass.
- **AC13** — Menu, picker, popover and dialog scenes pass (row menu, filter, display, status/assignee/date pickers, templates, import, time report, confirms, welcome).
- **AC14** — Full page, empty, loading and error scenes pass.
- **AC15** — The full sweep passes on every density × radius × shade × accent, and the result is recorded in `docs/decisions/desktop-release.md`.
- **AC16** — Behaviour does not regress: `bun run native:check` stays green after every block.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `scripts/parity/diff.test.ts` · "identical images pass", "a 1 px element shift fails", "antialiased text edges pass", "regions are judged separately" | AC1, AC3 | The comparer passes engine noise and fails real layout changes. |
| `scripts/parity/scenes.test.ts` · "every scene has a web and a native recipe", "every scene names its regions" | AC1 | No scene can be captured on one side only. |
| `scripts/parity/seed.test.ts` · "the seed is idempotent", "it touches only its own person" | AC1, AC2 | Re-seeding gives the same rows and leaves other people's data alone. |
| `e2e/parity/capture.spec.ts` (Playwright project `parity`) | AC1, AC2 | The web app is signed in to the parity workspace, the clock frozen, and each scene saved as a PNG. |
| `apps/native/crates/app/tests/parity_scene.rs` · "a scene drives the app to its state", "the frozen clock reaches every view", "the snapshot is written after the frame settles" | AC1, AC2 | The native side reaches the same state and writes the picture itself. |
| `bun run parity --twice` | AC2 | Two runs give the same verdicts. |
| `bun run parity --scene <id>` per block, report in the PR | AC5–AC14 | The block's scenes pass the budget. |
| `apps/native/crates/gallery/tests/parity.rs` (+ `e2e/tests/visual/native-parity.spec.ts`) extended with the new primitives | AC4 | New primitives match their React counterparts box for box. |
| `bun run parity --sweep` | AC15 | Every look combination passes. |
| `bun run native:check` | AC16 | Behaviour tests stay green. |

## Assumptions & technical decisions

- **Judge by whole-window pictures of both real apps on one seeded workspace**, not Storybook stories: the person compares the apps, and the shell (bars, panels) is half of the gap. Rejected: Storybook-vs-headless views (fast, but misses the shell and needs a second fixture format).
- **Native pixels come from the app itself:** a dev-only cargo feature `parity` on `moduo-app` turns on `moduo-ui/test-support`, and `MODUO_SNAPSHOT=<dir>` makes the app call `Window::render_to_image()` (gpui-pre 0.3.14 `src/window.rs:3256`, Metal readback) once the scene settles, then quit. Rejected: `screencapture -l` (needs Screen Recording permission, includes the titlebar and shadow).
- **Scenes are data:** `e2e/parity/scenes.json` lists each scene's id, place, layout, selected task (by handle), open surface, hover target, look and regions. The web side plays it with Playwright; the native side reads it through `MODUO_SCENE=<id>` and dispatches the app's own actions. One list, two players.
- **Frozen clock:** native gets `MODUO_NOW=<RFC3339>` and `MODUO_TZ`, read once into the `Clock` every view takes (all `Clock::system` call sites go through one `clock()` function); web uses `page.clock.setFixedTime` and `timezoneId`. Fixed now: 2026-10-09T13:00Z, Europe/Warsaw (the time `tasks-detail.spec.ts` already uses).
- **Seed:** `scripts/parity/seed.ts` makes parity@moduo.local / a "Parity" workspace through psql as the database owner, modelled on `scripts/perf/seed-tasks-10k.ts`; local stack only, idempotent, `--force` reseeds. Data: 3 areas, 6 projects with colours, 2 saved views, ~80 tasks covering every row cell (tags, assignees, dates, priority, energy, subtasks, attachments, comments, blocked, waiting, repeat, agent session, done), one task with a rich description and a comment thread.
- **Diff:** Playwright's bundled pixelmatch via a Bun script (`scripts/parity/diff.ts`), no new dependency. Per-pixel threshold and antialias detection on; budget calibrated in NV-4 against the engine noise floor and recorded; regions from `scenes.json`. Report: `.parity/report/index.html` (gitignored).
- **Budget (calibrated in NV-4 2026-11-30, re-measured in NV-5 2026-12-01):** antialiasing forgiven (pixelmatch threshold 0.1), then per region at most 0.4% of pixels differ, at most 5% of any 32 px window, and no straight line of differing pixels longer than 18 px. The engine noise floor (the gallery's text sheet, native against Chromium) is 0.26% / 3.42% / 12.5 px; a 1 px shift of a 24 px control draws 24 px lines and fails. Both apps draw the same Geist files: native bundles TTFs unpacked from the web app's own @fontsource woff2 (`bun run native:fonts`, `scripts/native/export-fonts.ts`; a test fails when the web font version moves without a re-export), so "as shipped" equals the engine floor. Native Geist Mono is the latin file only (GPUI takes one file per face), so Polish letters in code fall back to the system font. `bun run parity --calibrate` re-measures; `docs/decisions/desktop-release.md` has the entry.
- **Window:** 1280×840 logical at scale 2 on both sides; native's titlebar is outside the captured content view, so both pictures start at the top bar.
- **Primitives first, surfaces second:** a surface block rebuilds its surface with the `moduo-ui` primitive that matches React's (`components/ui/*` → `crates/ui/src/primitives/*`); a missing primitive goes to `moduo-ui` once (NV-5), never ad hoc in `tasks-ui`.
- **Tokens only** (AGENTS rule 3): a value React has that native lacks becomes a token in `apps/app/src/styles/tokens.css` and flows through `bun run native:tokens`; never a literal in Rust.
- **Placeholder page** for unported modules is not a new route (AGENTS rule 7): it is the centre content of the existing module tab, and each module's own spec replaces it.

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| NV-1 | Parity seed and scene list | `scripts/parity/seed.ts`, `e2e/parity/scenes.json`, their tests | AC1, AC2 | — |
| NV-2 | Web capture | Playwright `parity` project playing the scenes | AC1, AC2 | NV-1 |
| NV-3 | Native capture | frozen clock, `MODUO_SCENE` player, `MODUO_SNAPSHOT` hook | AC1, AC2 | NV-1 |
| NV-4 | Diff, report, budget | `bun run parity`, calibrated budget, first full report | AC1, AC2, AC3 | NV-2, NV-3 |
| NV-5 | Missing primitives | tag chips and +n, tag dot, breadcrumb, glyphs, assignee avatar, toolbar separator | AC4 | NV-4 |
| NV-6 | Top bar and module placeholders | switcher, all tabs, right cluster, placeholder page | AC5 | NV-5 |
| NV-7 | Bottom bar and panel frame | bar buttons and stand-ins, panel frames and gutters | AC5 | NV-5 |
| NV-8 | Rail | places, Views, areas, projects, footer | AC6 | NV-7 |
| NV-9 | View header | title, icon buttons, view switch, + New, narrow form | AC7 | NV-5 |
| NV-10 | List | rows, cells, group and column headers, folds | AC8 | NV-9 |
| NV-11 | Detail: header and properties | Details header, breadcrumb, title, property rows, tags, +N | AC9 | NV-5, NT-56 merged |
| NV-12 | Detail: body and feed | description, subtasks, relations, feed, composer | AC9 | NV-11 |
| NV-13 | Board | columns, lanes, cards, folded and empty columns | AC10 | NV-10 |
| NV-14 | Timeline | toolbar, header, rows, bars, no-date panel | AC11 | NV-10 |
| NV-15 | Focus, Upcoming, Inbox | the three places | AC12 | NV-10 |
| NV-16 | Menus, pickers, popovers | row menu, filter, display, pickers | AC13 | NV-10, NV-11 |
| NV-17 | Dialogs and sheets | templates, import, time report, confirms, welcome | AC13 | NV-16 |
| NV-18 | Full page and states | full page, empty, loading, error | AC14 | NV-12 |
| NV-20 | Parity close-out | fractional text placement and wrap, full-page count and panel, All without Inbox, lane drift, inline project field, loading scene, list header | AC5–AC14 | NV-6 … NV-18 |
| NV-19 | Look sweep | all densities × radii × shades × accents; decision entry | AC15 | NV-6 … NV-18, NV-20 |

AC16 belongs to every block.

## Block briefs

### NV-1 · Parity seed and scene list

- **Goal:** A parity person and workspace on the local stack with data that exercises every Tasks surface, and one scene list both capture sides read.
- **Acceptance criteria:** AC1 (its part), AC2 (its part) — the seed is idempotent and touches only its own rows; every scene has a web and a native recipe and named regions.
- **Tests:** `scripts/parity/seed.test.ts` · "the seed is idempotent", "it touches only its own person"; `scripts/parity/scenes.test.ts` · "every scene has a web and a native recipe", "every scene names its regions".
- **Start here:** `scripts/perf/seed-tasks-10k.ts` (psql as owner, idempotent, `--force`), `scripts/agent/look.ts` (agent@ seed), `e2e/tests/support/local-stack.ts:41-81` (password via `extensions.crypt`), `supabase/seed.sql`.
- **Scenes (first cut):** inbox-list; project-list-grouped with a selected task and the detail pane; my-tasks with a folded group; project-board; project-timeline; focus; upcoming; inbox-triage; detail-rich (description, subtasks, comments); rail with views, areas and archived; row-menu; filter-menu; display-menu; status-picker; date-picker; new-project dialog; template dialog; time-report; full-page; empty-project; module-placeholder (Notes); quick-add. Regions: topbar, rail, centre, detail, bottombar.
- **Decisions that apply:** this spec's *Assumptions* (fixed now 2026-10-09T13:00Z Europe/Warsaw; seed design).
- **Traps:** AGENTS rule 13 (shared stack: own person only, never reset); rule 11 (SQL on the local stack only; the seed refuses a cloud URL, as `scripts/agent/e2e.sh:54-57` does). Dates are stored relative to the fixed now, not today.
- **Not in this block:** capturing (NV-2, NV-3).

### NV-2 · Web capture

- **Goal:** A Playwright `parity` project signs in as the parity person, freezes the clock, plays each scene and saves `.parity/web/<scene>.png` at 1280×840, scale 2, dark.
- **Acceptance criteria:** AC1, AC2 (their web part).
- **Tests:** `e2e/parity/capture.spec.ts` captures every scene; two runs give identical PNGs for a static scene.
- **Start here:** `e2e/playwright.config.ts:76-85` (visual project shape), `e2e/tests/clips/welcome-clips.spec.ts:36-152` (real app, seeded person, screenshot), `e2e/tests/support/local-stack.ts:199-218` (`signInPage`), `e2e/tests/visual/tasks-detail.spec.ts` (`page.clock.setFixedTime`, `timezoneId`), `apps/app/src/lib/preferences.ts` (look via `moduo.preferences`), `scripts/agent/e2e.sh:184-189` (pass `--project=parity`).
- **Decisions that apply:** this spec's *Assumptions* (window, clock, scenes as data).
- **Traps:** `animations: "disabled"` and reduced motion; hide the caret; wait for the Tasks store to settle (no skeleton) before the shot; the dev server is per worktree port.
- **Not in this block:** diffing (NV-4).

### NV-3 · Native capture

- **Goal:** `MODUO_SCENE=<id> MODUO_SNAPSHOT=<dir> MODUO_NOW=… MODUO_TZ=… MODUO_AGENT_LOGIN=parity` starts the app signed in, plays the scene with the app's own actions, waits until the frame settles, writes `<dir>/<scene>.png` from `render_to_image` and quits.
- **Acceptance criteria:** AC1, AC2 (their native part).
- **Tests:** `apps/native/crates/app/tests/parity_scene.rs` · "a scene drives the app to its state", "the frozen clock reaches every view", "the snapshot is written after the frame settles".
- **Start here:** `crates/app/src/agent_login.rs:6-33` (add `parity`), `crates/app/src/perf.rs:18-60` (`on_next_frame` as a settle signal), `crates/tasks-ui/src/words.rs:17-33` (`Clock`; route every `Clock::system` call — `tasks_open.rs`, `tasks_board.rs`, `tasks_timeline.rs`, `tasks_project.rs`, `tasks_focus.rs` — through one `clock()`), `crates/app/src/window.rs:26-53` (1280×840), `prefs.rs:203-215` (look), gpui-pre 0.3.14 `src/window.rs:3256` `render_to_image`, gpui-kit 0.11.0 `tests/rendering.rs:55-101`.
- **Decisions that apply:** native-rust rule (only `crates/ui` names gpui_kit: the snapshot helper lives in `moduo-ui`, behind `test-support`); this spec's *Assumptions*.
- **Traps:** the feature `parity` must not reach release builds; `render_to_image` is macOS-only; the scene must wait for the sync to fill the device copy (use the store's settled flag, not a sleep).
- **Not in this block:** diffing (NV-4).

### NV-4 · Diff, report, budget

- **Goal:** `bun run parity [--scene id] [--twice] [--sweep]` seeds, captures both sides, diffs per scene and region, writes `.parity/report/index.html` (side by side, overlay slider, diff) and exits non-zero on a fail. The budget is calibrated and recorded.
- **Acceptance criteria:** AC1, AC2, AC3.
- **Tests:** `scripts/parity/diff.test.ts` · "identical images pass", "a 1 px element shift fails", "antialiased text edges pass", "regions are judged separately"; `bun run parity --twice` gives the same verdicts.
- **Start here:** Playwright's bundled pixelmatch (`playwright-core`; no new dependency), `e2e/tests/visual/native-parity.spec.ts` and `apps/native/crates/gallery/tests/parity.rs` (NF-32 box measures: add their element box report to the scene report where findable ids exist), `scripts/agent/e2e.sh` (lock, local-only guard).
- **Calibration:** capture a text-only gallery page against its Storybook story to find the engine noise floor; budget = floor plus a margin that still fails a 1 px shift of a 24 px control. Record it under *Assumptions* and in `docs/decisions/desktop-release.md`.
- **Output:** the first full report (expected to fail almost every scene); attach its summary to the PR as the baseline the next blocks burn down.
- **Not in this block:** fixing any surface.

### NV-5 · Missing primitives

- **Goal:** `moduo-ui` has every primitive React Tasks draws: TagChip, TagAddButton and TagChipList with the quiet "+n" (`apps/app/src/components/tag-chip.tsx:47,137,184`), a tag dot, Breadcrumb with ChevronRight separators, StatusIcon, PriorityIcon, EnergyIcon (`level-icons`), AssigneeAvatar, ToolbarSeparator; each in the gallery.
- **Acceptance criteria:** AC4.
- **Tests:** gallery parity (`apps/native/crates/gallery/tests/parity.rs` and `e2e/tests/visual/native-parity.spec.ts`) extended with each new primitive at three densities; box heights and widths match.
- **Start here:** `crates/ui/src/primitives/chip.rs:127-199` (Chip with ×), `nav_row.rs:134` (NavRowDot), `avatar.rs:427-481` (+N pattern), `crates/ui/src/icon.rs:44`, `scripts/native/export-icons.ts:23` (add icons React Tasks imports), React `apps/app/src/components/ui/toolbar.tsx:182`, `features/tasks/ui/task-detail-header.tsx:159-175`.
- **Traps:** GPUI has no letter-spacing (`crates/ui/src/text.rs:7-9`): eyebrow tracking needs a decision recorded here if it shows in a diff; every value through tokens.
- **Not in this block:** using them in Tasks surfaces.

### NV-6 · Top bar and module placeholders

- **Goal:** The top bar matches React's `app-chrome.tsx:521-606`: workspace switcher with mark and name (`workspace-switcher.tsx:161-174`), all module tabs (`ModuleTab` :94-126) with unread dot, and the right cluster in React's order: sync status, Soundspace and Focus chips (only while active), help, bell with count badge (`notification-center.tsx:317-334`), avatar (`status-menu.tsx:240-253`). Unported tabs open the placeholder page ("Not in the native app yet" · Open in Moduo).
- **Acceptance criteria:** AC5 (top bar part).
- **Tests:** `bun run parity --scene inbox-list` topbar region passes; `--scene module-placeholder` passes; `crates/app/tests/chrome.rs` · "every module tab shows", "an unported tab opens its placeholder", "Open in Moduo opens the web app on that module".
- **Start here:** `crates/app/src/chrome.rs:320` (tab), `:442-530` (render), `.design/top-panel-polish/DESIGN_BRIEF.md:170-225`.
- **Decisions that apply:** Mike 2026-11-30 (this spec's *Scope*): all tabs with placeholders; bell empty panel; help items needing unported features open the web app.
- **Traps:** AGENTS rule 7: no new route; the placeholder is the module's centre content.
- **Not in this block:** the bottom bar (NV-7).

### NV-7 · Bottom bar and panel frame

- **Goal:** Bottom bar per `app-chrome.tsx:613-688` and `global-bottom-bar.tsx:145-173` (panel toggles; Search, Compose, + with tooltips and key hints) and panel frames per `feature-panels-shell.tsx:105-117` (rounded-xl, border, bg-card, `--panel-pad`, `--panel-inset`, `--panel-title-top`, outer `px-4`).
- **Acceptance criteria:** AC5 (bottom bar part): + opens Tasks quick add, Search opens Tasks search, Compose opens quick add into the Inbox.
- **Tests:** `--scene inbox-list` bottombar region and panel edges pass; `crates/app/tests/panels.rs` · "the bottom bar buttons open their stand-ins".
- **Start here:** `crates/app/src/panels.rs`, `crates/ui/src/primitives` Panels, React `components/app/feature-panels-shell.tsx`.
- **Not in this block:** the rail content (NV-8).

### NV-8 · Rail

- **Goal:** The rail matches `features/tasks/ui/bucket-rail.tsx`: places with counts (:517-580), hairline and ⋯ (:749), Pinned, Views (:603-620), loose projects, areas with counts (:647), project dots (:1215, :1291), "+ New project" row (:893-906), footer with Archived and Recently deleted (:719-735, `sidebar-footer.tsx:73-97`). Templates and Import move to where React puts them.
- **Acceptance criteria:** AC6.
- **Tests:** `--scene project-list-grouped` and `--scene rail-full` rail region pass; existing rail tests stay green.
- **Start here:** `crates/tasks-ui/src/rail.rs`, `rail_view.rs`, `crates/ui/src/primitives/nav_row.rs`; React `components/ui/nav-row.tsx:143,355,545,617`.
- **Traps:** saved views render as `ViewRow`s, not buttons; New project is a quiet row, not a button.

### NV-9 · View header

- **Goal:** The view header matches `plan-view-header.tsx`: title `text-lg` and count (:86-112), Search, Filter, Display icon buttons, ToolbarSeparator, the icon `SegmentedControl` view switch (List, Columns3, ChartGantt, :192-209), the only primary "+ New" (:139); icon-only Filter and Display under 576 px.
- **Acceptance criteria:** AC7.
- **Tests:** header region of `inbox-list`, `project-list-grouped`, `project-board`, `project-timeline` passes; a narrow-centre scene passes.
- **Start here:** `crates/tasks-ui/src/list_header.rs:39-58,118`, `crates/ui/src/primitives/segmented.rs:83,112`, Toolbar, FilterBar, DisplayMenu; `app/src/tasks_places.rs` (the Board and Timeline bar; the export menu moves where React has it).

### NV-10 · List

- **Goal:** Rows, cells, group headers and the column header match `task-row.tsx:307-620`, `task-row-cells.tsx` (StatusGlyph :62, HandleCell :172-196, DateCell :307), `RowColumns` :476-600, `task-list-parts.tsx:78-182`, `task-list-header.tsx:97`; selection uses `SELECTED_ROW`; done rows at 50%; nested indent guide.
- **Acceptance criteria:** AC8.
- **Tests:** centre region of `inbox-list`, `project-list-grouped`, `my-tasks-folded` passes; `cargo bench` list scroll step stays within 10% of NT-58's 4.65 ms.
- **Start here:** `crates/tasks-ui/src/row.rs:22-30`, `list_groups.rs`, `facts.rs`; NV-5's tag chips, glyphs, avatar.
- **Traps:** rows are plain elements from facts (native-rust rule: no entity per row); keep NT-58's single row menu.

### NV-11 · Detail: header and properties

- **Goal:** The detail pane top matches React: "Details ▾" header (`right-panel.tsx:215-300`), breadcrumb row with handle, queue button, Maximize2 and ⋯ (`task-detail-header.tsx:156-228`), title with CompleteToggle (`task-detail-panel.tsx:238-244`, `detail-title.tsx:26-33`), PropertyRows with icons (`task-detail-properties.tsx:166-248`), tag chips (:572-588), "+N more fields" (`add-property-line.tsx:98-123`). NT-56's Tracked row sits where React's Time field is.
- **Acceptance criteria:** AC9 (top part).
- **Tests:** detail region of `project-list-grouped` passes down to the description.
- **Start here:** `crates/tasks-ui/src/detail.rs:245,398-692` (PropertyRow `.icon()` unused; crumbs use "›"; tags joined with " · " at :667), `app/src/tasks_places.rs` DetailHost ("Save as template…" moves into ⋯ as in React).
- **Traps:** `tasks_frame.rs` is at 31.99 KB: no growth there.

### NV-12 · Detail: body and feed

- **Goal:** Description reads formatted with its fold (`task-description.tsx:94-153`); Subtasks with CollectionHeader and count (`task-detail-collections.tsx:116-159`); Waiting, Blocked by, Blocks, Linked show only when present, as in React; feed with All·Comments, CommentCards, reactions row and composer "Leave a comment…" with @ and send (`task-feed.tsx:311-336`, `spine/ui/comments-panel.tsx:231,335`).
- **Acceptance criteria:** AC9 (body part).
- **Tests:** `--scene detail-rich` passes; `crates/tasks-ui/tests` description render test "a Markdown description renders headings, lists, links and code as React does".
- **Decisions that apply:** Mike 2026-11-30: looks only; editing stays Markdown source until the Editor spike.
- **Not in this block:** rich text editing, mention search.

### NV-13 · Board

- **Goal:** Columns, lanes, cards and headers match `task-board-view.tsx:1042,1195-1370`, `board-parts.tsx:87-206`, `task-card.tsx:157-468` (handle, description preview, TagChipList max 3, AssigneeAvatar), `item-card.tsx:51-95`, `--board-card-w`.
- **Acceptance criteria:** AC10.
- **Tests:** `--scene project-board` and a lanes scene pass; board bench within 10% of NT-58.
- **Start here:** `crates/tasks-ui/src/board.rs:426-620` (hand-built headers), `:499-502` (ItemCard without meta).

### NV-14 · Timeline

- **Goal:** Toolbar (`timeline-toolbar.tsx:33-82`), header tiers and today pill (`timeline-header.tsx:102-207`), grid (`timeline-canvas-parts.tsx:20-45`), rows and bars (`timeline-row.tsx:208-513`), frame (`task-timeline-view.tsx:734-880`) match.
- **Acceptance criteria:** AC11.
- **Tests:** `--scene project-timeline` passes; timeline bench within 10% of Gate B.
- **Start here:** `crates/tasks-ui/src/timeline_view.rs:44-94`, `timeline_track.rs`.

### NV-15 · Focus, Upcoming, Inbox

- **Goal:** Focus (`focus-view.tsx:140`, `focus-now-card.tsx:126-330`, `focus-up-next.tsx:39`, `focus-empty-state.tsx:45`), Upcoming and Inbox (list configs via `use-plan-scope.tsx:233-237`; Inbox dialogs `inbox-view.tsx:593-793`) match.
- **Acceptance criteria:** AC12.
- **Tests:** `--scene focus`, `upcoming`, `inbox-triage` pass.
- **Start here:** `crates/tasks-ui/src/focus_view.rs`, `focus_hand_off.rs`, `list_inbox.rs`, `app/src/tasks_focus.rs`.

### NV-16 · Menus, pickers, popovers

- **Goal:** Row and selection menus (`task-context-menu.tsx:104`, `selection-menu.tsx`), filter and display menus, and the status, assignee, priority, date and tag pickers match `dropdown-menu.tsx:11-14`, `context-menu.tsx:12-15`, `popover.tsx:37-54` and the floating surface recipe.
- **Acceptance criteria:** AC13 (menus part).
- **Tests:** `--scene row-menu`, `filter-menu`, `display-menu`, `status-picker`, `date-picker` pass.
- **Start here:** `crates/tasks-ui/src/row_menu.rs`, `pickers.rs`, `crates/ui/src/primitives/menu.rs`, `context_menu.rs` (NT-58 split).

### NV-17 · Dialogs and sheets

- **Goal:** New project, templates, import, time report, archive and delete confirms, welcome dialog match `dialog.tsx:62-68` and their React bodies.
- **Acceptance criteria:** AC13 (dialogs part).
- **Tests:** `--scene new-project`, `template-dialog`, `time-report` and an import scene pass.
- **Start here:** `crates/tasks-ui/src/template_dialogs.rs`, `import_preview.rs`, `time_view.rs`, `project_confirms.rs`, `app/src/tasks_welcome.rs`.
- **Traps:** NT-56 opened the time report as a dialog because the native Sheet is 384 px; React's is a 672 px sheet: widen Sheet via a token and use it.

### NV-18 · Full page and states

- **Goal:** The full-page task (`task-detail-panel.tsx:366-390`), empty states, skeletons and error states match.
- **Acceptance criteria:** AC14.
- **Tests:** `--scene full-page`, `empty-project` and a loading scene pass.
- **Start here:** `crates/tasks-ui/src/full_page.rs`, `states.rs`.

### NV-20 · Parity close-out

- **Goal:** Every scene's own regions pass before the look sweep: the leftovers the surface blocks reported.
- **Acceptance criteria:** AC5–AC14 (the regions each scene names).
- **Scope:** (1) text placement: GPUI rounds line widths and positions to whole pixels where Chromium keeps fractions; a `moduo-ui` text path places lines at exact fractional positions (like `text::Label` does for width), used by the shared text roles; (2) wrapping uses the same width measure as `Label`, so a word breaks where Chromium breaks it; (3) full page "1 of N" counts every top-level task of the project (folded and done too) and shows the project panel on the right, as the web does; (4) All leaves out Inbox tasks like the web (rule in `tasks-core` selectors); (5) board lane cards apply NV-13's drift fix; (6) the inline new-project field draws its ring outside the box with display-medium text like React's `NameInput`; (7) a `hold` scene step (web: delay the Tasks reads; native: `MODUO_SCENE` holds before data lands) and a `loading` scene whose skeleton matches; (8) the list header's 1 px.
- **Tests:** a selector test for All without Inbox; a full-page count test; `bun run parity` (full) with every scene's own regions inside the budget, table in the PR.
- **Start here:** `crates/ui/src/text.rs`, `crates/tasks-core/src/selectors*`, `crates/tasks-ui/src/full_page.rs`, `board*.rs`, `states.rs`, `scripts/parity/scenes.ts`, both players.
- **Traps:** never ceil a text width in the layout pass; measure once, place many. A fix that helps one scene and moves the calibration floor belongs in the primitive, then re-run `--calibrate`.

### NV-19 · Look sweep

- **Goal:** Every scene passes on comfortable, compact and dense × default, sharp and round radius × each shade and accent; the result and the budget are recorded.
- **Acceptance criteria:** AC15.
- **Tests:** `bun run parity --sweep` exits 0; dated entry in `docs/decisions/desktop-release.md`.
- **Start here:** `apps/app/src/styles/tokens.css:563-638,707-730`, `e2e/tests/visual/tasks-list.spec.ts` (the sweep axes), `crates/app/src/prefs.rs` (native look).
- **Traps:** a failure that appears only in one combination is a token gap: fix it in the token or the resolver, never per surface.

## Out of scope

- Behaviour changes, new features, backend changes.
- Rich text editing, inline capture tokens, mention search (Editor spike); the four Gate B differences beyond their looks.
- Porting other modules: their tabs open a placeholder.
- Light mode tuning, mobile and tablet (AGENTS *Out of scope*).
- Screenshot tests in CI: the harness runs locally (it needs the local stack and Metal).

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are all filled and unambiguous (Mike's four calls, 2026-11-30).
- [x] **Every acceptance criterion has at least one test** in *Tests that prove them*.
- [x] **Open questions is empty.**
- [x] **Data model is named and Supabase-first:** no schema change; a local seed only.
- [x] **Module feature items:** spine wiring, MCP tools and widgets are unchanged (looks only).
- [x] **Execution blocks** are decomposed, sequenced, and each is context-sized and self-contained.
- [x] **Every block has a brief** of at most 3 KB that stands alone.
- [x] **Design constraints acknowledged:** tokens only, primitives only through `moduo-ui`, React's components as the reference.
- [x] **Manual-test surfaces identified:** `bun run parity --scene <id>` report plus `bun run native:dev` beside the Tauri app.

Ready to execute.

## Open questions

- [x] (none)
