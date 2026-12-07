# Spec: Screen edge and the menu-bar dock (Moduo Native)

> Status: **Draft, awaiting Mike** (slot in the native order, the spike's go) · Owner: maciej (product), mike (native) · Related: `.design/dock-island/REPLAN.md` (calls DI1 to DI38), `.design/dock-island/research/audit.md` (findings and the state model, §9), prototypes `round-9.html` (the whole edge), `round-8.html` frame 6 (the needs-you stripe), `round-7.html` (rows and open views); `specs/native-foundation.md`, `specs/native-tasks.md`; `specs/live-capsules.md` (Live in the web app, the shared content model)

## Scope

A quiet black shape on the edge of the Mac's screen that shows what's live (the next meeting, Focus, agents) when you want it and speaks up only when something needs you; and a menu-bar item with Moduo's tools. Both work while Moduo isn't in front. They are built in Moduo Native (GPUI, `apps/native`; DI38), not in today's Tauri app, so they're built once. They read meetings, Focus runs and agent sessions from the server, so they don't wait for those modules to be ported. Until cutover they exist only while Moduo Native runs, signed in.

The edge is called **Screen edge** in Settings and Help (DI28.1); "the island" is this plan's working name.

**Not Ready yet.** The design is complete, but how it is built depends on what the pinned GPUI kit can do over other apps (a non-activating panel, every Space and full-screen app, hover without focus, one-path drawing). SE-1 is a spike that settles it; the later blocks are listed and briefed after it. Mike slots this spec into the native order.

## Product behavior & UX

**At rest** (DI6 c, DI22 b; round 9): a black handle on the screen edge, 5 × 48 pt, its outer corners round (2.5) and the corners joined to the screen edge concave and half that size (the notch rule, DI36/round 8). Settings can keep the live cells out at rest ("Show live cells at rest") or pin the rail with your tools. It shows only while Moduo isn't in front (DI6.1 a; "Always" in Settings).

**Touching the edge** (DI30 b): pressing the pointer against the last 2 pt of the edge, or resting on the handle, for 300 ms brings out the **rail**: your live cells, a hairline, then your tools. Pointing at a cell shows its **row** at once; moving to another cell switches the row at once; leaving folds everything back after 400 ms. Nothing counts while a mouse button is held (window tiling, text selection, scrollbars), except a file drag once drops exist.

**Cells** (round 8 frame 2; DI23 a, DI35 a, DI21 a): 44 × 52, an icon and a 13 pt value in full white, in the fixed order Offline, Meeting, Focus, Agents, Soundspace:
- **Meeting:** a calendar icon and the minutes to go before it starts; a people icon and the minutes left during. The ring fills toward the moment.
- **Focus:** per task, the time so far (no ring); pomodoro, the block's minutes left with a ring, a cup in a break; paused, a pause glyph; timer off, the icon alone.
- **Agents:** the most urgent state's count: a dot for needs you, a cross for failed, a tick for ready, nothing for working. Needs-you dots are amber.
- **Offline** in the warning colour with changes waiting; **Soundspace** a still note (when Soundspace exists in Moduo Native).

**Rows** (round 7, DI25 a): 52 tall, 140 to 260 wide: a title, one line, at most one control. Only Join is filled. **Open views** (a click on a cell or row): the row grows into the thing's view beside its cell, as tall as its content (at most 60 % of the screen, then it scrolls). Esc, a click elsewhere or the cell again closes it. A row or view within 14 pt of the rail's end meets it flush, so the shape stays one piece.

**Peeks: the edge speaking by itself** (DI16 a, as amended):
- **The meeting heads-up:** from 5 minutes before (Settings: 1 to 30), the meeting's row grows out of the handle with Join. Point at it and move away and it's seen: it folds back. At the start it grows again briefly ("Starting now", Join).
- **When an agent needs you** (DI37; Settings: Stripe, Row, Notification only):
  - **Stripe** (default): the needs-you stripe in the handle. The handle swells to 8 × 60 and two white glints fill from its centre, fading before they're full. Then a 2 × 15 pt amber mark springs out from the centre and the handle settles back to exactly 5 × 48.
  - **At a natural break** (you switch apps, wake or unlock the Mac, or come back after 2 minutes away; at most once every 5 minutes), the mark stretches to half the pill, turns white and springs back.
  - **Touching while the mark is lit** opens the agents row by itself. The mark goes dark; the cell keeps its dot.
  - **Row:** a brief row with the agent's words, folding into the mark. **Notification only:** the Mac notification, and the edge stays quiet.
  - **The island owns the moment** (DI31 a): when it peeks or lights the stripe, Moduo Native sends no Mac notification for it.
- **Focus and Soundspace** don't peek by default; Settings can turn Focus's on.
- A peek that just grew ignores clicks for 400 ms. Peeks wait while a view is open or you're typing in it. Nothing moves under your pointer: changes apply when it leaves.

**Moduo-only moments** (DI27, DI35 a):
- **Join** opens the meeting's link.
- **The meeting's view** shows its note as the agenda, the people, linked tasks and the last email. During the meeting, **jot** a line into the note with the time; the view takes the keyboard, and Esc gives it back to the app you were in.
- **An agent's row** opens its task.
- **Focus's view:** Pause or Resume, and "Done, next" from your queue.

**Tools** (DI18, DI18.1, DI18.2): Meeting, Focus, Today's tasks, Today's events, Notes, New, Agents and Pinned, picked and ordered in Settings. They live in the rail (under the cells) and in the menu-bar dock's popover.

**Settings: one Desktop section** (DI42; drawn on `round-9.html`, "Settings: Desktop"). It sits in the App group, before Advanced, and holds every choice, all per Mac. Rows dim while the switch above them is off.
- **Menu bar:** Show Moduo in the menu bar (on); Show what's live in the title (on).
- **Screen edge:**
  - Screen edge (off until you turn it on, DI13);
  - Show it: only while Moduo isn't in front, or always;
  - At rest: handle, live cells or pinned;
  - Edge: right or left (with a note that the Dock or Stage Manager forces the other side);
  - Display: the one you're working on, or a named display;
  - Over full-screen apps: show, only the meeting, or hide.
- **When it speaks up:**
  - Meeting heads-up: while active, briefly or off, and how early (1 to 30 minutes, default 5);
  - When an agent needs you: stripe, row or notification only;
  - Focus: off, briefly or while active (default off);
  - Soundspace: off or briefly (default off).
- **Privacy:**
  - During meetings on your calendar: hide names (default), hide the edge, or show everything;
  - Hide from screen sharing (on, noting some tools may still show it);
  - Quiet during Do not disturb (on, with Allow when the permission is missing).
- **Tools:** the eight tools in the menu bar and on the edge, each with a switch, dragged to reorder.
- **Open the screen edge:** its system-wide shortcut, set in Keyboard shortcuts (#5's registry).

In Moduo Native this section ships first as a small settings window with only this section. Its choices are stored per device (`preferences.json`, native-foundation assumption 10). It moves into native Settings (spec 4) unchanged. In the web app the section is a single line pointing to Moduo Native. **Tools available in v1** (DI40): Meeting, Events, Agents, Focus (read-only until NT-41) and Pinned. Today's tasks comes with native Tasks reads; Notes and New after native capture and the editor. **"Open"** (DI41) goes to Moduo Native when the module is ported there, otherwise to the web app in your browser. **Until cutover** (DI39), a Mac notification from today's app may show beside the stripe; that's accepted.

**The menu-bar dock** (DI2, on by default): Moduo's menu-bar item shows the first live thing as its title, and a click opens a popover of your tools, with the live things on top.

**Placement and the system:**
- **Where it sits** (DI15 c, audit B4 and B5):
  - the right edge of the display your front window is on (Settings: edge and display), and only on an outer edge;
  - never on a mirrored display;
  - it takes the other side when the Dock or Stage Manager is on its edge;
  - drag it along the edge to move it; each display remembers its spot.
- **Full-screen apps** (DI33, revised by Maciej): on by default, the same as anywhere else. Settings: show, only the meeting, or hide.
- **During a calendar meeting** (DI32 a): it goes private.
  - The meeting's own row and jot stay.
  - Other things don't peek, and they show what they are without names.
  - Right-click → Hide until the meeting ends.
  - It's also excluded from screen capture if macOS honours that.
- **Do not disturb:** no peeks or glints; the still mark stays.
- **Right-click** (audit B7): Pin or Unpin, Hide until tomorrow, Move to the other edge, Settings.

**Motion** (DI36 b; round 9 values table):
- **The shape:** one black shape, drawn as one path. Every change of its size and place runs on one spring (response 0.42 s, damping 0.72, a slight bounce), and stays interruptible.
- **Content:** fades in over 180 ms and out over 100 ms, never bouncing.
- **Reduce motion:** shape changes are instant, and the stripe never glints.
- **Colour:** `--island-black` (#000, unthemed, DI24 a); text on it uses the dark tokens; the needs-you mark is `--warning` on every theme (Maciej, round 8).

**The state model** is the audit's §9 table (`.design/dock-island/research/audit.md`), plus DI37's auto-row on touch; every transition becomes a test.

## Edge cases

- **Nothing live:** touch shows only your tools.
- **Signed out of Moduo Native:** no edge; the menu-bar item offers Sign in.
- **Offline:** cells keep the last known state with times recomputed from timestamps; the Offline cell shows.
- **A live thing ends while its view is open:** the view, and any unsent jot, stay until you close it.
- **Two peeks at once:** both rows grow, in the fixed order.
- **A display is plugged or unplugged, or the Dock moves:** the edge is re-placed on an outer edge.
- **The edge between two displays:** never used.
- **Moduo Native or today's desktop app comes to the front:** the edge hides at once. It shows again 400 ms after neither is in front, so Cmd-Tab doesn't flicker it.
- **A permission is declined** (Do not disturb status): that rule is off, and Settings says so.
- **A long title** truncates; a time or count never does.
- **Many agents:** the view scrolls at 60 % of the screen's height.
- **The pointer rests where a peek grows:** the click guard stops an accidental Join.

## Acceptance criteria

- **AC1** — With Moduo Native running and not in front, a 5 × 48 handle sits on the outer right edge of the front window's display, with notch corners; it hides at once when Moduo Native or today's app comes forward and returns 400 ms after.
- **AC2** — Touching the edge (2 pt for 300 ms, or the handle) shows the live cells then the tools; pointing at a cell shows its row at once; leaving folds after 400 ms; nothing triggers while a mouse button is held.
- **AC3** — Cells show the values and marks in Product behavior for every state of Meeting, Focus, Agents and Offline.
- **AC4** — A click opens a thing's view beside its cell, as tall as its content (scrolling past 60 % of the screen); Esc, a click elsewhere or the cell again closes it and hands the keyboard back.
- **AC5** — The meeting heads-up grows at the lead time, folds when seen, and grows briefly at the start; a new peek ignores clicks for 400 ms.
- **AC6** — When an agent starts needing you, the Settings choice decides the signal (Stripe by default with the round-8 frame-6 sequence; Row; Notification only). Touching while the mark is lit opens the agents row. With the stripe or a row, Moduo Native sends no Mac notification for it.
- **AC7** — The shape is one connected black shape at every moment of every transition, with no seams or gaps, at the display's refresh rate; it moves on the spring and fades never bounce; Reduce motion makes shape changes instant.
- **AC8** — Placement: outer edges only, never on a mirrored display, the other side when the Dock or Stage Manager is there, draggable along the edge, remembered per display.
- **AC9** — Full-screen apps follow the Settings choice (show by default); during a calendar meeting the edge is private as described; during Do not disturb nothing grows by itself.
- **AC10** — Join opens the link; jot appends a timed line to the meeting's note; an agent's row opens its task; Focus's view pauses and resumes and does Done, next.
- **AC11** — The tools open their views from the rail and from the menu-bar dock, in the order picked in Settings.
- **AC12** — The menu-bar item shows the first live thing and opens the tools popover; it's on by default.
- **AC13** — Right-click offers Pin or Unpin, Hide until tomorrow, Move to the other edge, Settings; pinning and moving also work by dragging.
- **AC14** — The Desktop settings hold every choice listed under Settings, with the defaults given there; each change takes effect at once and is kept per Mac.

## Tests that prove them

Written when the blocks are briefed (after SE-1). Each row of the audit's state model (§9) becomes a `#[gpui::test]`; the pure rules (meeting choice, cell words, peek timing, placement) become plain `cargo test` vectors ported from `specs/live-capsules.md`'s TypeScript tests. AC7 is proved by a frame-capture check in the spike and a manual review on a 120 Hz display.

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `apps/native/spikes/edge/FINDINGS.md` · SE-1 exit criteria | AC1, AC2, AC7, AC8, AC9 (feasibility) | Each platform behaviour the edge needs works on a real Mac, or its fallback is chosen. |

## Assumptions & technical decisions

1. **Moduo Native (GPUI), DI38.** · Built once; one-path drawing at the display's refresh rate · Rejected: the Tauri webview panel. Entry: `docs/decisions/desktop-release.md` (2026-12-01).
2. **The edge reads the server, not the modules:**
   - meetings from the calendar module's read, picked by `specs/live-capsules.md`'s meeting rule, ported;
   - Focus from `focus_runs`, with the clock computed from timestamps as `engine-core.ts` does;
   - agents from `tasks_agent_sessions`.

   It polls every 15 s, and on wake and on display change, until NT-7's realtime client can carry these channels. · It doesn't wait for Calendar (#6) or Focus (#10) · Rejected: waiting for those ports.
3. **Pure rules in a GPUI-free crate** (`moduo-edge-core`), the shape and windows in a GPUI crate. · The native rule "data crates carry no GPUI".
4. **Island sizes, timings and `--island-black` become tokens in `tokens.css`,** exported through NF-3's `tokens.json`. · The boundary test forbids design literals outside `moduo-tokens`. The web prototypes' values are the source (round 9 values table, round 8 frame 6).
5. **Focus actions need the native Focus engine** (NT-40, NT-41). Until then the Focus cell and view are read-only, so Pause, Resume and Done, next come with NT-41. · A device that doesn't own the run can't safely move its clock.
6. **Jot needs a way to append to a note as the signed-in person.** Today the append that builds the note update runs inside the MCP function (`supabase/functions/moduo-mcp/modules/notes.ts`), for API keys. Mike chooses between a small server function for people, or `yrs` in Moduo Native (the editor spike, native spec 3). · Open for Mike.
7. **Capture exclusion is best effort.** `sharingType = .none` is reportedly ignored by ScreenCaptureKit on macOS 15+ (contested); DI32's privacy rule holds either way.
8. **No backend change** beyond item 6's possible function.

## Execution blocks

Only SE-1 is briefed. The rest are named so the order and dependencies are visible; their briefs are written after SE-1, from its findings.

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| SE-1 | Spike: the edge on a real Mac | findings, chosen fallbacks, decision entries, a go or stop | AC1, AC2, AC7, AC8, AC9 (feasibility) | NF-1 |
| SE-2 | Edge core: live things from the server | meeting, Focus, agents, offline as cells and rows; polling | AC3 | SE-1, NF-25 |
| SE-3 | The shape: one path, springs, handle, stripe | the renderer, the motion engine, the needs-you stripe | AC6 (stripe), AC7 | SE-1, NF-4, NF-5 |
| SE-4 | Rail, rows, open views, the state model | touch, point, open, close, snapping, every §9 transition | AC2, AC4 | SE-2, SE-3 |
| SE-5 | Peeks and the agent moment | meeting heads-up, seen, agent settings, auto-row, notification ownership | AC5, AC6 | SE-4 |
| SE-6 | Placement and the system | displays, Dock, full screen, mirrored, Do not disturb, private meetings, front-app hiding | AC1, AC8, AC9 | SE-4 |
| SE-7 | Tools | the eight tools' views, in the rail | AC11 | SE-4 (and each tool's data) |
| SE-8 | Menu-bar dock | the status item, its title, the tools popover | AC12 | SE-2, SE-7 |
| SE-9 | Pinned, right-click, the Desktop settings | pin, move, hide; the Desktop section as its own small window | AC13, AC14 | SE-6 |
| SE-10 | Focus actions | Pause, Resume, Done, next from the edge | AC10 (Focus) | SE-4, NT-41 |
| SE-11 | Join and jot | Join, the meeting's view, jot into its note | AC10 (meeting) | SE-4, assumption 6 |

## Block briefs

### SE-1 · Spike: the edge on a real Mac

- **Goal:** know whether the pinned GPUI kit can host the edge on a real Mac, and pick a fallback for what it can't. Output: a throwaway binary in `apps/native/spikes/edge/` (not released) and its `FINDINGS.md`.
- **Exit criteria, each with its fallback:**
  1. **Over every app, never taking focus:** shows over full-screen Safari and Keynote on every Space; typing in TextEdit continues while it animates. Fallback: make GPUI's NSWindow a non-activating NSPanel (`canJoinAllSpaces`, `fullScreenAuxiliary`) via `objc2`.
  2. **Hover without focus** while another app is key. Fallback: `NSTrackingArea` `activeAlways`, or a global mouse monitor.
  3. **One shape:** round 9's rail, row, notch corners and flush snap as one path, sprung at 120 Hz with no seams; frame times and a mid-move capture. Fallback: `CAShapeLayer`.
  4. **Clicks beside the shape reach the app beneath,** no flicker: resize per frame, or a fixed window ignoring clicks outside the shape.
  5. **Capture exclusion** (`sharingType = .none`) with Zoom, Meet in Chrome, Teams, macOS screenshots and recording, QuickTime; macOS 26 and 27. Fallback: DI32 only.
  6. **Do not disturb** via `INFocusStatusCenter`: the prompt, what `isFocused` reports, mirroring. Fallback: no rule.
  7. **The environment:** full screen per display, mirroring, the Dock's edge, Stage Manager, outer edges, the front window's display.
  8. **Front app:** activation of Moduo Native or `com.moduo.desktop` hides it; 400 ms after, it returns.
  9. **Drops** from Finder on the unfocused window. Fallback: none (DI27.5 later).
  10. **Menu-bar item** with a title and a GPUI popover under it. Fallback: `objc2` item plus a GPUI pop-up.
- **Done when:**
  - FINDINGS.md answers 1 to 10 with evidence (screenshots or frame captures, API names, macOS versions);
  - a `docs/decisions/desktop-release.md` entry records each locked choice;
  - Mike gives a go or stop;
  - this spec's SE-2 to SE-11 briefs are written from the findings (a short `/s1` pass).
- **Start here:** `.claude/rules/native-rust.md`; the kit's pinned sources (`~/.cargo/registry/src/*/gpui-kit-0.11.0`, `gpui-pre-0.3.14`); `apps/native/crates/app`; the shape and motion to reproduce: `.design/dock-island/prototypes/round-9.html` (engine and values) and `round-8.html` frame 6.
- **Decisions that apply:** desktop-release 2026-12-01 (the edge in Moduo Native) and 2026-11-28 (Moduo Native); toolchain 2026-11-28 (GPUI pinned exactly).
- **Traps:**
  - run cargo from inside `apps/native`;
  - only `crates/ui` names the kit; the spike takes GPUI from `moduo_ui::gpui`;
  - never bump the kit inside this block;
  - `target/` grows to 4–8 GB; delete it after.
- **Not in this block:** anything shipped; data; Settings.

## Out of scope

Drops on the edge (DI27.5, after the drop test); replies to agents from the edge; wrap-up, waiting-on, mentions and booking tools (dropped); Mac Live Activities (DI29 a); Windows and Linux; the web app's Live (`specs/live-capsules.md`).

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are filled and unambiguous.
- [ ] **Every acceptance criterion has at least one test.** Only SE-1's feasibility checks for now; the rest are written with the briefs after SE-1.
- [ ] **Open questions is empty.** It isn't (below).
- [x] **Data model is named:** server reads of existing tables; no migration, except assumption 6's possible function.
- [x] For a **module feature**: not a module; desktop shell.
- [ ] **Execution blocks** are decomposed and sequenced; only SE-1 is context-sized and briefed.
- [ ] **Every block has a brief.** Only SE-1.
- [x] **Design constraints acknowledged:** island values become tokens; the kit stays behind `moduo-ui`.
- [x] **Manual-test surfaces identified:** a real Mac with an external display and a ProMotion screen; full-screen apps; a screen share.

**Not ready to execute beyond SE-1.**

## Open questions

- [ ] **Mike:** where this spec sits in the native order, and whether SE-1 can start now. It needs only NF-1.
- [ ] **Mike:** how jot appends to a note as a person: a server function, or `yrs` in Moduo Native (assumption 6).
- [x] **Maciej, DI39 (answered 2026-12-01, as recommended):** until cutover, today's desktop app and web push may still send a Mac notification beside the stripe; accepted, since only the founders run both.
- [x] **Maciej, DI40 (answered, as recommended):** which tools ship first:
  - Meeting, Events, Agents, Focus (read-only until NT-41) and Pinned in v1, from server reads;
  - Today's tasks once native Tasks reads exist (NT-6);
  - Notes and New after native capture and the editor.
- [x] **Maciej, DI41 (answered, as recommended):** "open" goes to Moduo Native when the module is ported there, otherwise to the web app in the browser.
- [x] **Maciej, DI42 (answered):** *"Try to do your best in terms of structure and available settings in the app's settings screen; I'll work on it later anyway."* So a full **Desktop** section ships with the edge (Product behavior, "Settings: one Desktop section"), built so the settings rework can take it as it is.
