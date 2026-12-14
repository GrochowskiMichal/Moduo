# Spec: Live capsules and the bar swap

> Status: **Built** (2026-12-01: LC-1 #1099, LC-2 #1105, LC-3 #1103, LC-4 #1101, all merged into `maciej`; open questions in each PR) · Owner: maciej · Related: `.design/dock-island/REPLAN.md` (calls DI3 to DI21, DI35), prototypes `.design/dock-island/prototypes/round-3.html` (bars) and `round-5.html` (capsules and cards, frames 1 to 4), `specs/screen-edge.md` (the desktop half, Moduo Native)

## Scope

The things that are live (the next meeting, Focus, agents, Soundspace, sync trouble) move out of the top bar's right group into **Live**: one capsule per live thing in the bottom bar's centre, each opening its own card. The top bar's right group becomes New, Search, Report a bug, the bell and you, and Help moves into your menu. Toasts move to just above the bottom bar's centre. This is the in-app half of mini-project #2 (dock and island), in the React app, so the web app and today's desktop app both get it. The desktop half (the screen edge and the menu-bar dock) is `specs/screen-edge.md`, in Moduo Native. Why now: the calls are ratified (DI3, DI5, DI8, DI19 to DI21, DI35), and Live is the content model the screen edge reuses.

## Product behavior & UX

**Live (the bottom bar's centre)** (DI3.1, DI3.4, DI3.6 c, DI5, DI8, DI20 a, DI21 a; round 5, frames 1 and 2):
- One capsule per live thing, at most one per kind, in a fixed order: **Offline, Meeting, Focus, Agents, Soundspace**. Nothing live: the centre is empty (no placeholder).
- A capsule is a filled tile: the secondary-button fill (`--state-active`), one step brighter on hover or while its card is open (`--state-active-hover`); radius-md; the 32 px control rung; icon 14, text 13; one line. Sentence case, no "·".
- What each says:
  - **Offline:** a cloud-off icon and "Offline", in the warning colour, while changes wait or the app is offline.
  - **Meeting:** from 10 minutes before a meeting starts, "<title> in 8 min"; from its start to its end, "<title> 12 min left". A calendar icon before it starts, a people icon while it's on. What counts as a meeting is below.
  - **Focus:** the Focus engine's own clock (DI35 a): per task (the default) the task's time so far, counting up; pomodoro the time left in the block, with a cup icon during a break; paused, a pause glyph; timer off, no clock. Then the task's name.
  - **Agents:** only the most urgent state with its count (DI21 a): "2 need you", else "1 failed", else "1 ready", else "4 working". An amber dot while any need you. Counts: your own sessions on open tasks; Ready and Failed drop out once opened or when the task closes.
  - **Soundspace:** today's chip (moving bars, the mix's name).
- **A meeting** is a timed event on your calendar (your own or one you're invited to): not all-day, not cancelled, not declined by you, not focus time or a hold, and with other people or a meeting link. Back to back: the one in progress until it ends, then the next. Overlapping: the one that started last.
- **Each capsule opens its own card**, upward from it (DI3.7; round 5, frames 1 to 3). One floating-surface recipe: popover fill, hairline, 4 px inside, menu rows.
  - **Offline:** "Offline"; "2 changes are saved on this device and send when you're back."; Try now.
  - **Meeting, soon:** the title; "10:00 to 10:30, in 8 min"; Join (when there's a link), its note (the agenda), linked tasks (count; one opens that task, more open the event, call 7 b, 2026-12-07), the people.
  - **Meeting, on:** the title; "ends 10:30"; its note (or "Start a note for <title>", created linked to the event and its people), linked tasks, Join link.
  - **Focus:** the task; the clock line (a thin progress line for a pomodoro block); Pause or Resume, "Done, next: <next task>", Open in Focus.
  - **Agents:** grouped Needs you, Failed, Ready, Working; one row per session (task, agent, its note); a row opens the task in the right panel; the arrow opens the agent's own link when it posted one.
  - **Soundspace:** the mix; Pause, Next mix.
- **A mode holds the centre** (Inbox triage, multi-select; DI3.5): the capsules tuck to the right of the mode row in compact form (icon plus number or clock, no words) and still open their cards.
- **Narrow windows:** at 1024 px all five fit (measured 704 px of 880). Narrower than that, words shorten first (titles truncate), then capsules fold into compact form from the right. Beside a mode, the capsules keep their width and the mode row yields: when the centre is too short for its six actions, the last ones join More ▾, at least one stays, and they come back as the window widens (call 3 b, 2026-12-08; at 1024 px the Tasks bulk row keeps four).
- **Home** keeps its page dots (left) and Edit (right) in the bottom bar's corners; the capsules sit between them; an open card covers the grid only while it's open.

**The top bar's right group** (DI3.1 to DI3.3; round 3): in order **New (+), Search, Report a bug, the bell, you**.
- New and Search open what they open today (#5 owns their targets and keys). They leave the bottom bar.
- Report a bug opens today's bug report form directly.
- Help leaves the top bar and becomes a submenu of your status menu, above Settings, with the same items as today's Help menu.
- The Soundspace chip, the Focus timer and the sync status leave the top bar (they're capsules now).
- Quick capture's button leaves the bottom bar; its key keeps working (whether Quick capture survives is #5's call).

**Toasts** (DI19 a): just above the bottom bar's centre, floating over the content; two stack upward, 6 px apart, the newest nearest the bar (a third pushes the oldest out of sight). On a page without the bar they sit 16 px from the window's bottom. While More ▾ or a Live card is open (both open into this spot), toasts step under it. The rule: a moment is a toast; anything that lasts is a capsule. (Calls 11 b to 14, 2026-12-07.)

## Edge cases

- **Nothing live:** the centre is empty; the bar looks like today minus Search, New and Quick capture.
- **A meeting without a link:** no Join; the capsule and card otherwise the same.
- **A meeting you declined, a cancelled one, an all-day event, focus time, a hold:** never a capsule.
- **Two overlapping meetings:** the one that started last; the other shows when it becomes the next.
- **A meeting ends while its card is open:** the card stays until closed, then the capsule goes.
- **Focus on another device:** the capsule shows it ("on your other device", as the chip does today); Pause works the way the chip's does today.
- **Agents with no access to Tasks, or none reporting:** no Agents capsule.
- **Offline with nothing waiting:** "Offline"; Try now still there.
- **Calendar unreadable (no access, offline):** no Meeting capsule, nothing else breaks.
- **A mode and five capsules at 1024 px:** compact capsules fit beside the mode row; the row never squeezes its buttons, it moves its last actions under More ▾ (`modeRowFit`).
- **Reduce motion:** capsules and cards appear without movement (R6).

## Acceptance criteria

- **AC1** — While things are live, the bottom bar's centre shows one capsule per live thing, in the order Offline, Meeting, Focus, Agents, Soundspace; with nothing live it's empty.
- **AC2** — Each capsule's words, icon and dot follow Product behavior (the Focus clock per timer mode, the Agents count per the most urgent state, the meeting's before and during words).
- **AC3** — A meeting is chosen by the rule in Product behavior, including invitations, in-progress, back-to-back and overlapping meetings, and excluding declined, cancelled, all-day, focus time and holds.
- **AC4** — Clicking a capsule opens its card upward with the rows listed for it; the actions in each card do what they say.
- **AC5** — While a mode holds the centre, capsules show compact beside it and still open their cards.
- **AC6** — The top bar's right group is New, Search, Report a bug, the bell, you; Help is a submenu of your menu above Settings; the Soundspace chip, Focus timer and sync status are gone from the top bar.
- **AC7** — Search, New and Quick capture's buttons are gone from the bottom bar; their keys still work.
- **AC8** — Toasts appear just above the bottom bar's centre, the newest nearest the bar.
- **AC9** — Everything uses the app's tokens and primitives, sentence case, no "·".

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `apps/app/src/features/live/live-model.test.ts` · "orders capsules and leaves the centre empty" | AC1 | The capsule list follows the fixed order and is empty with nothing live. |
| `apps/app/src/features/live/live-words.test.ts` · "focus clock per timer mode" | AC2 | Per task counts up, pomodoro counts down with a cup in breaks, paused shows the glyph, off shows no clock. |
| `apps/app/src/features/live/live-words.test.ts` · "agents say the most urgent state" | AC2 | "2 need you" beats "1 failed" beats "1 ready" beats "4 working"; the dot only while some need you. |
| `apps/app/src/features/live/live-meeting.test.ts` · "picks the meeting that counts" | AC3 | Invitations and in-progress count; declined, cancelled, all-day, focus time, holds and solo events without a link don't; back to back and overlapping pick right. |
| `apps/app/src/features/live/live-meeting.test.ts` · "words before and during" | AC2, AC3 | "in 8 min" from 10 minutes before, "12 min left" during, gone at the end. |
| `apps/app/src/components/app/live-capsules.test.tsx` · "a capsule opens its card" | AC4 | Clicking each capsule opens its card upward with its rows; Escape closes it. |
| `apps/app/src/components/app/live-capsules.test.tsx` · "compact beside a mode" | AC5 | With a mode active, capsules render compact next to the mode row and still open. |
| `apps/app/src/components/app/mode-row-fit.test.ts` · "modeRowFit" | AC5 | The most actions that fit, at most six and at least one; More's width is reserved once anything overflows; an unmeasured width counts as fitting. |
| `apps/app/src/components/app/global-bottom-bar.test.tsx` · "a mode too long for the centre" | AC5 | A short centre moves the last actions under More, in order, and a wider one brings them back; the side slots and Live count against the room; a focused action that leaves hands focus to More; an unmeasured bar keeps six. |
| `apps/app/src/components/app/app-chrome.test.tsx` · "right group order" | AC6 | The top bar's right group renders New, Search, Report a bug, bell, you, and no live chips. |
| `apps/app/src/components/app/status-menu.test.tsx` · "Help is a submenu above Settings" | AC6 | Your menu has Help above Settings with today's Help items. |
| `apps/app/src/components/app/global-bottom-bar.test.tsx` · "no search, new or capture buttons" | AC7 | The bar has no Search, New or Quick capture buttons; their keys still fire. |
| `apps/app/src/components/ui/sonner.test.tsx` · "toasts sit above the bar's centre" | AC8 | The toaster is bottom-centre, offset by the bar's height plus 8. |
| `bun run verify` (tokens, lint, size) · existing gates | AC9 | No raw values, primitives only, copy rules. |
| Storybook `Live/Capsules` · every kind, compact, cards | AC1, AC2, AC4, AC5 | A visual reference for the designer's review. |

## Assumptions & technical decisions

1. **One content model, `features/live/`:** a pure `liveCapsules(inputs, now)` returns the ordered capsules with their words; the React bar renders it. Moduo Native's edge (`specs/screen-edge.md`) ports the same model and its test vectors to Rust. · Words written once per kind · Rejected: each chip keeps its own logic (the screen edge would drift).
2. **The meeting rule is a new pure function, `liveMeeting(events, me, now)`,** beside Focus's `nextMeeting()` (`features/tasks/focus-screen.ts:260`), which keeps serving Focus's divider unchanged. Events come from `runtime.calendar.listModule` for −1 day to +1 day, re-read every 5 minutes and looked at each minute (the `use-next-meeting.ts` pattern). Mirrored Google invitations are expected to carry the mirroring person as `ownerId`, so "your calendar" is `ownerId === me` (LC-2 checks this on a Google-synced calendar first; if invitations carry the organizer instead, it matches on `attendees[].self`); declined is an `attendees[].self` entry with status `declined`; focus time and holds are `kind` "focus" and "hold". · Matches DI8 and audit A3 · Rejected: changing `nextMeeting()` (it serves a different job).
3. **Agents come from what the Agents card already reads** (`tasks_agent_sessions` through `runtime.web.agents.ts`, refreshed the way the Agents card refreshes today; LC-2 confirms whether Tasks realtime already delivers session changes and polls every 30 s if not). · No new read · Rejected: a new RPC.
4. **Focus reads the engine** (`features/focus/engine.ts`, `engine-core.ts:935` for the clock per timer mode); the capsule replaces `focus-session-chip.tsx`'s top-bar placement and reuses its controls and "other device" logic. · DI4, DI35 a · Rejected: a second clock.
5. **Soundspace and Offline move as they are** (`now-playing-chip.tsx`, `sync-status.tsx`), restyled as capsules. · DI3.1.
6. **Cards use the existing Popover primitive** with the menu-row recipe (round 5, frame 7). · R2 roles, no new primitive.
7. **Toasts:** `components/ui/sonner.tsx:22` becomes `bottom-center` with an offset of the bar's height (`--bar-h`) plus 8; `lib/undo-toast.tsx` is unchanged. · DI19 a.
8. **No backend change:** no migration, function or table.

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| LC-1 | Live: the bar centre, Offline, Focus, Soundspace | the content model, the capsule row, three capsules and cards, compact beside a mode; the three chips leave the top bar | AC1, AC2, AC4, AC5, AC9 | — |
| LC-2 | Meeting and Agents capsules | the meeting rule, the Meeting and Agents capsules and cards | AC2, AC3, AC4 | LC-1 |
| LC-3 | Top bar: New, Search, Report a bug; Help in your menu | the right group swap, Help submenu, bottom bar buttons removed | AC6, AC7, AC9 | LC-1 |
| LC-4 | Toasts above the bar's centre | the toaster moved | AC8 | — |

## Block briefs

### LC-1 · Live: the bar centre, Offline, Focus, Soundspace

- **Goal:** the bottom bar's centre shows Live: one filled capsule per live thing in the order Offline, Meeting, Focus, Agents, Soundspace (this block ships Offline, Focus and Soundspace), each opening its card upward; compact beside a mode. The three top-bar chips move here.
- **Acceptance criteria:** AC1, AC2 (Focus, Offline, Soundspace parts), AC4 (their cards), AC5, AC9, as in the spec.
- **Tests:** `features/live/live-model.test.ts` "orders capsules and leaves the centre empty"; `features/live/live-words.test.ts` "focus clock per timer mode"; `components/app/live-capsules.test.tsx` "a capsule opens its card", "compact beside a mode"; Storybook `Live/Capsules`.
- **Start here:** the bar `apps/app/src/components/app/global-bottom-bar.tsx:135` (mode takes the centre); top-bar chips `components/app/app-chrome.tsx:574-581` (`TasksSyncStatus`, `SoundspaceNowPlayingChip`, `FocusSessionChip`); chips `components/app/focus-session-chip.tsx`, `features/soundspace/ui/now-playing-chip.tsx`, `components/app/sync-status.tsx`; Focus clock `features/focus/engine-core.ts:935`. Capsule words and cards: `.design/dock-island/REPLAN.md` §DI8 table ("Revised by Maciej" and the round-5 table) and round-5 frames 1 to 3.
- **Decisions that apply:** dock-island DI3.6 c, DI20 a, DI35 a (REPLAN.md); R6 motion, R2 role radii (`docs/DESIGN_RULES.md`).
- **Traps:** tokens only (`lint:tokens`); `app-chrome.tsx` is 28 KB, so new UI goes in `components/app/live-capsules.tsx`, not into it; keep the Focus chip's "other device" and away-prompt behaviour.
- **Not in this block:** Meeting and Agents (LC-2), the top bar's New/Search/Report a bug (LC-3), toasts (LC-4).

### LC-2 · Meeting and Agents capsules

- **Goal:** Meeting and Agents capsules and their cards, with the meeting rule as a pure, tested function the screen edge will port.
- **Acceptance criteria:** AC2 (Meeting, Agents), AC3, AC4 (their cards), as in the spec.
- **Tests:** `features/live/live-meeting.test.ts` "picks the meeting that counts", "words before and during"; `features/live/live-words.test.ts` "agents say the most urgent state"; `live-capsules.test.tsx` cases for both cards.
- **Start here:** `features/tasks/use-next-meeting.ts` (read pattern), `features/tasks/focus-screen.ts:260` (`nextMeeting`, don't change it), `features/calendar/events.ts:14` (`kind`, `attendees[].self`/`status`, `conferenceUrl`), `features/calendar/meeting-link.ts:24`; agents `lib/runtime.web.agents.ts:122`, `features/spine/agent-session.ts:107`.
- **Decisions that apply:** DI8 (as revised), DI21 a, audit A3 (`.design/dock-island/research/audit.md`).
- **Traps:** recurring events expand per occurrence (`expandEventOccurrences`); a calendar read that fails means no capsule, never an error.
- **Not in this block:** the screen edge (Moduo Native).

### LC-3 · Top bar: New, Search, Report a bug; Help in your menu

- **Goal:** the top bar's right group reads New, Search, Report a bug, the bell, you; Help is a submenu of your menu above Settings; the bottom bar loses Search, New and Quick capture's buttons (keys unchanged).
- **Acceptance criteria:** AC6, AC7, AC9.
- **Tests:** `app-chrome.test.tsx` "right group order"; `status-menu.test.tsx` "Help is a submenu above Settings"; `global-bottom-bar.test.tsx` "no search, new or capture buttons".
- **Start here:** `components/app/app-chrome.tsx:564` (right group), `components/app/help-menu.tsx` (items to reuse), `components/app/status-menu.tsx:413` (Settings), `components/app/bug-report-dialog.tsx`, `components/app/global-bottom-bar.tsx:1` (Search/Plus buttons), `create-events.ts`, `search-events.ts`.
- **Decisions that apply:** DI3.1 to DI3.3; #5 command-bar owns what Search and New open and their keys.
- **Traps:** measured fit at 1024 px is 5 px spare: no extra padding; keep `aria-label`s; the desktop Help menu test (`help-menu.desktop.test.tsx`).
- **Not in this block:** Quick capture's fate (#5).

### LC-4 · Toasts above the bar's centre

- **Goal:** toasts appear just above the bottom bar's centre; two stack upward, the newest nearest the bar.
- **Acceptance criteria:** AC8.
- **Tests:** `components/ui/sonner.test.tsx` "toasts sit above the bar's centre".
- **Start here:** `components/ui/sonner.tsx:22`; `lib/undo-toast.tsx` (unchanged).
- **Decisions that apply:** DI19 a.
- **Traps:** Mail's one-undo-toast rule is unchanged; check a mode row and a toast together at 1024 px.
- **Not in this block:** anything else.

## Out of scope

Settings for which kinds show in Live (#1 Settings); replies, wrap-up and calls as capsules (dropped or later, DI8); the screen edge and the menu-bar dock (`specs/screen-edge.md`); Moduo Native's own bottom bar (ported with the native shell).

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are all filled and unambiguous.
- [x] **Every acceptance criterion has at least one test** in *Tests that prove them*, with its plain-English note.
- [x] **Open questions is empty.**
- [x] **Data model is named and Supabase-first:** no change; reads existing calendar, agent and Focus data.
- [x] For a **module feature**: not a module; shell work.
- [x] **Execution blocks** are decomposed, sequenced, and each is context-sized and self-contained.
- [x] **Every block has a brief** of at most 3 KB that stands alone.
- [x] **Design constraints acknowledged:** tokens only, primitives, R2, R6, sentence case, no "·".
- [x] **Manual-test surfaces identified:** the bottom bar with 0, 1, 3 and 5 live things; a mode plus capsules at 1024 px; each card; the top bar and your menu; a toast with a mode row.

**Ready to execute.**

## Open questions

- [ ] (none)
