# The island: a whole-feature audit (round 8)

Written 2026-12-01, after round 7, at Maciej's request: *"Look for anything that isn't right with it: layouts, icons, shapes, animations, process, what information is seen at what stage, interactions. I want this to be done in a way that will hold up months or years from now."*

**How it was checked.**
- The code it depends on, at `origin/maciej` 8f49f9470.
- Apple's own documentation.
- Field reports from the notch apps.
- The round-7 prototype, measured in the browser.
- Every ratified call in [REPLAN.md](../REPLAN.md), re-read against the others.

Each finding is tagged with how sure it is:
- **[code]**: read in Moduo's code (path given).
- **[Apple]**: Apple's documentation.
- **[field]**: issue trackers, developer forums, other apps.
- **[unverified]**: reasoned, not tested. The desktop spike settles these.

Each finding also says who acts on it:
- **call**: Maciej decides (REPLAN §5g, DI30–DI35).
- **agent**: my fix, revisitable.
- **Mike**: the spike or the native side.

## Verdict

The idea holds: a quiet black shape on the edge that only speaks when something is live, grows in place, and links into Moduo's data. The round-7 drawing is close.

What doesn't hold yet is mostly **under** the drawing:
- **Three things in the design don't match the code they'd run on:**
  - Focus's clocks. The default Focus timer counts up and has no end, so "18 min left" and "Time's up" don't exist for most people.
  - Agent alerts.
  - Meeting selection.
- **Two promises the platform probably can't keep:**
  - "Esc closes a peek".
  - "Hidden from screen sharing".
- **One gap from round 7:** your tools can't be reached unless the island is pinned. That breaks DI6 c, and it's my mistake.
- **No written rules for what happens when things collide:**
  - two peeks at once;
  - a peek while you're typing;
  - the island shifting under your pointer;
  - full-screen apps;
  - a second display.

  These are what make an edge feature feel broken months later, so this audit writes the rules down (§9, the state model).

The biggest process risk: seven rounds of design rest on four platform behaviours nobody has tested on a real Mac. §8 of the plan runs the spike *after* the spec. This audit recommends the reverse (H1).

---

## A. The design vs the code it runs on

**A1. Focus's clock is drawn for one of Focus's three timers.** [code] · call DI35
- **What the island draws:** a ring that fills toward the end, "18m", "18 min left of 25", and at the end "Time's up / Done, next" (round 7, `round-7.html:300`, `X.focusEnd`).
- **What the engine has:** three timers, `per_task` (the default), `pomodoro` and `off` (`supabase/functions/_shared/contracts/vocabularies.ts:286`; default `per_task` in `apps/app/src/lib/focus-prefs.ts:58`). `per_task` shows the task's time so far, counting up (`apps/app/src/features/focus/engine-core.ts:935`: `bigClock: timer === "pomodoro" ? pomoLeft : timer === "per_task" ? taskSeconds : 0`).
- **What it means:**
  - For the default timer there is no end, so no ring and no "left".
  - Pomodoro has **work and break** phases (`engine-core.ts:34`). A phase can end while waiting for Resume (`phase-alert.ts`, `next.running`).
  - Focus can be paused, and has an "away" state (Keep / Discard / Count as break).
- **The DI27.3 moment:** "Time's up → Done, next" isn't what happens. A work block's end starts a break (or waits for Resume), and the engine already says so: "Focus block done. Your 5-min break has started." Done, next is about the task, not the clock, and it already exists in Focus.
- **Fix:** the cell and the row show the engine's own clock per timer, and DI27.3 is re-asked (DI35, drawn on the audit page).

**A2. The same moment would alert two or three times.** [code] · call DI31
- **Focus:** a phase end already plays the chime and, when Moduo is in the background, shows an in-app toast and an OS notification (`apps/app/src/features/focus/phase-alert.ts`, `alertPhaseEnd`).
- **Agents:** three states already notify the person who started the agent: `AGENT_LOUD_STATES = ["needs_you", "ready", "failed"]` (`vocabularies.ts:431`). On the desktop they arrive as OS notifications through `components/app/notice-deliveries.tsx`.
- **The island:** it peeks for "needs you" (DI16, DI27.4). As drawn, an agent needing you would ring a notification banner at the top right **and** grow the island on the side, for the same event.
- **Missing rule:** one moment, one signal. That's DI31.
- **Smaller mismatch:** the island treats only "needs you" as worth a peek, but the server treats Ready and Failed as loud too. DI31 settles both at once.

**A3. "The next meeting" isn't defined for the island, and today's version would miss meetings.** [code] · agent (with one unverified check)
- **Today's rule:** the only next-meeting rule is Focus's divider (`apps/app/src/features/tasks/focus-screen.ts:260–278`). It keeps only events **you own** (`e.ownerId !== me` is skipped), never one in progress (`occ.startMs <= nowMs` is skipped), and any timed event counts, a solo block included.
- **For the island it must be:**
  - A **meeting** is a timed event you haven't declined: not all-day, not cancelled, not a task's time block, and either with other people or with a video link (DI8 said this; the code doesn't).
  - Events you're **invited to** count, not only your own. Whether synced invites carry `ownerId = me` is **[unverified]**: the spec checks it on a real Google-synced calendar.
  - **In progress** counts (the meeting row and the jot need it).
  - **Back to back:** the one in progress stays until it ends, then the next one takes the cell at once.
  - **Overlapping:** the one that started last (it's the one you most likely moved to).
- **Fix:** a new `islandMeeting()` rule beside `nextMeeting()`, not a change to Focus's divider.

**A4. The Agents cell says the wrong number.** [code: prototype] · agent
- **The mismatch:** round 7 draws a terminal icon, "3" and a dot (`round-7.html:301`). DI21 a says the capsule shows the **most urgent state with its count**: "2 need you", else "1 failed", else "1 ready", else "4 working". "3" with a dot reads as "3 need you".
- **Fix:** the cell follows DI21: the count of the most urgent state, and a glyph for that state (a dot for needs you, a cross for failed, a tick for ready, nothing for working).

**A5. Round 7 lost your tools.** [code: prototype] · call DI30 (folded in)
- **What's drawn:** tools only when pinned (`round-7.html:398`, `if (st.pinned)`). Touching the edge shows live rows only, so with nothing live, touching the edge shows nothing at all.
- **What DI6 c says:** "Hidden to a thin handle… touching the edge slides the rail out; clicking an icon opens its panel."
- **Consequence:** hidden is the default, so most people could never reach Today's tasks, Notes or New from the island.
- **Fix:** DI30 b, where touching the edge brings out the rail, cells first, then your tools. That is DI6 c again. My mistake in round 7.

**A6. Nothing defines what each surface's words are.** [code: content model, §6] · agent
- One live thing now has five ways to show:
  - the in-app capsule ("Standup in 8 min");
  - the menu-bar title;
  - the cell (a glyph and at most four characters);
  - the row (a title and one line);
  - the open view.
- §6's provider model lists "at-rest view, open view". It needs all five, written once per provider so the words never drift between surfaces. The spec lists them per provider (the cell lexicon on the audit page is the first half).

## B. The platform: promises it may not keep

**B1. Esc can't reach a peek that grew by itself.** [Apple] · agent
- **Why:** a peek grows without taking the keyboard (round-6 rule: hover never takes your keyboard), so Moduo's panel never sees Esc. Watching keys system-wide needs Accessibility access: *"Key-related events may only be monitored if accessibility is enabled or if your application is trusted for accessibility access"* (Apple, `NSEvent.addGlobalMonitorForEvents`). Asking for that permission to close a peek is out of proportion.
- **Affected:** DI16 "While active… until the moment passes or you press Esc", DI26 and the round-7 rules.
- **Fix: "seen" by pointer.**
  - Point at a peek that grew by itself, then move away, and it counts as seen: it folds back and doesn't grow again for that moment.
  - Esc still closes anything you clicked into, since that has the keyboard.
  - A right-click menu on the island covers the rest (B7).

**B2. "Hidden from screen sharing" may no longer work.** [field, contested] · call DI32
- **The claim:** on macOS 15 and later, ScreenCaptureKit captures the whole composited screen and ignores a window's "don't share me" flag (`NSWindow.sharingType = .none`).
  - Electron's issue tracker reports `setContentProtection` no longer hides windows from ScreenCaptureKit capture and cites Apple's developer forums (electron/electron#48258, Sept 2025).
  - A developer-forum thread asks whether that's expected.
  - Other reports say some apps still ship on the flag and it works with some sharing tools.
- **So:** contested, not settled. The spike tests it with Zoom, Meet in Chrome, Teams and the macOS screen-share picker.
- **Why it's a call either way:** DI17's fallback was "hide the island while a call is on". That would also hide the jot field during the meeting (DI27.2), which you picked. One of the two has to give: DI32. It reopens DI17.
- **Partly safe either way:** sharing a single window, not the whole screen, never captures the island.

**B3. "Nothing during Do not disturb" has a cost nobody has checked.** [Apple, partly unverified] · Mike
- **How it works:** macOS exposes Focus as `INFocusStatusCenter` (macOS 12+).
- **[unverified]:**
  - It needs your permission (a system prompt).
  - It reports only *whether* a Focus that shares its status is on, not which.
- **The spike checks it.** If it's as described, the island asks for it in context the first time you turn the island on, and Settings says plainly when it can't tell.

**B4. The edge between two displays isn't an edge.** [reasoned from macOS behaviour] · agent
- **Why:** the pointer only stops at a screen's *outer* edges. If your laptop sits left of a monitor, the laptop's right edge is a doorway: the pointer passes straight through, so "touching the edge" is impossible there, and every crossing brushes the island. This is the notch apps' top complaint, sideways (boring.notch's hover issues).
- **Fix:**
  - The island only lives on outer edges.
  - "Follow me" (DI15 c) means the display your front window is on. If that display's chosen edge is a doorway, the island uses the nearest outer edge of the same side.
  - It moves only when nothing is open or peeking.
  - It never shows on a mirrored display.

**B5. The Mac's own Dock can sit on the same edge.** [macOS behaviour] · agent
- **The conflict:** if your Dock is on the right with auto-hide, touching the right edge already reveals the Dock, and the two would fight.
- **Fix:** Moduo reads the Dock's side. If the Dock is on the island's edge, the island takes the other side by default, and Settings says why ("Your Dock is on the right"). Stage Manager's strip on the left gets the same treatment.

**B6. Full-screen apps and presenting.** [code: §6 nspanel joins full-screen Spaces] · call DI33
- **What's planned:** the panel is planned to show over full-screen apps (that's why `tauri-nspanel` was chosen).
- **What that means:**
  - A handle on the edge of a full-screen film.
  - Rows growing over a Keynote slide on the projector.
  - A meeting peek over a full-screen call.
- **Notch apps:** they ship a "hide in full screen" setting and still get bugs for it (boring.notch#803).
- **Missing rule:** DI33.

**B6, answered 2026-12-01.** Maciej keeps almost every app full screen. Hiding the island there would switch it off most of his day. So it works over full-screen apps by default, with a Settings choice: show, only the meeting, or hide. Presenting is guarded narrowly instead:
- never on a mirrored display;
- peeks only on the display of your front window;
- nothing grows by itself during Do not disturb;
- Hide until tomorrow.

The residual risk, presenting on an unmirrored second display, is a spike check.

**B7. Dragging is the only way to pin, unpin and move it.** [reasoned] · agent
- **Why it matters:** DI6 c pins by dragging inward and DI15 moves it along the edge. Both are drags on the same small black shape, with nothing to discover them by and no way to do them without a precise drag.
- **Fix:** a right-click menu on the island: Pin or Unpin, Hide until tomorrow, Move to the other edge, Settings. Dragging stays; the menu is the way you find it and the way you can do it without a drag.

## C. What you see at each stage

Read as Maciej would meet it during a day, with DI22 b (a handle at rest) and DI30 b (touch shows cells).

**C1. Handle.**
- **When nothing is live:** right. It's quiet, it says where to touch, and it's 5 px of black.
- **When something needs you:** nothing says so. An agent's Brief peek lasts a few seconds. If you were looking elsewhere, the handle looks exactly the same as when nothing is live, and that "needs you" stays invisible until you happen to touch the edge.
- **Options:**
  - Lean on the OS notification (A2, DI31).
  - Give the handle a dot while something needs you (DI34).

**C2. Touch (under DI30 b): the rail.** This is now the glance, so **the cells have to carry the answer**. Measured in round 7, they don't yet:
- **Too small and dim:** the cell's value is 11 px muted grey, the smallest and dimmest text on the island, though it's the thing you came for. Apple: *"Use small text sparingly and make sure key information is legible at a glance"*, and for its small presentations *"display updated information rather than just a logo… the Timer app's… displays the remaining time instead of a static icon"* (Apple HIG, Live Activities). Fix: 13 px, full foreground, medium weight.
- **Meeting soon looks like meeting in progress:** both are a calendar icon, a ring and "5m". Fix: a calendar icon before it starts (the number is minutes to go), a people icon once it's on (minutes left).
- **Focus:** A1.
- **Agents:** A4.
- **Rings:** they fill toward the moment everywhere (round 7). §5e says "a ring empties", which is wrong; fixed in the plan. One meaning: the ring is how much of this stretch has passed.

**C3. Peek (a row).**
- **Right:** one row, the height of its cell, a title, one line and one control (round 7).
- **Wrong:**
  - **Three button looks in one column.** With five rows out, the controls mix a filled white Join, an outlined Open and bare icon buttons. Fix: only time-critical Join is filled; everything else is a quiet button; icon-only buttons keep a label on hover.
  - **"While active" for five minutes is the loudest thing in the feature.** A row stays out from 5 minutes before the meeting until it starts, then peeks again at the start. Your words on DI30 ("the full window popping out is a lot for a quick glance… goes against the quiet philosophy") apply here more than anywhere. Fix within DI16's defaults: the heads-up grows at 5 minutes before, and once seen (B1) it folds back to its cell or the handle. At the start it grows again Briefly with Join. It never stays out uninvited for minutes.

**C4. Open view.** Right as drawn (beside its row, as tall as its rows), with limits:
- **No height cap.** You said you'd fill the Agents list "in a moment". Fix: an open view stops at 60 % of the screen's height and scrolls inside. Agents are grouped Needs you, Failed, Ready, Working.
- **Long titles:** the title truncates with an ellipsis; the time or count never does.

**C5. Pinned.** Right (DI6 c).

## D. Interaction rules that were missing

These are mine (agent's choices, revisitable). They're what makes an edge feature trustworthy after a year of use.

1. **Touching means pressing against the edge.**
   - What counts: the pointer at the last 2 px of an outer edge for 300 ms, or the pointer on the handle itself. This replaces round 7's 10 px zone, because the macOS overlay scrollbar's thumb lives inside that 10 px.
   - Nothing counts while a mouse button is held. That covers dragging a window to tile it, selecting text and dragging a scrollbar. The one exception is a file drag, once the drop test passes (DI27.5).
2. **A peek that just grew ignores clicks for 400 ms.** Otherwise a click meant for the scrollbar or the app beneath lands on Join. Browsers guard their permission prompts the same way.
3. **Nothing moves under your pointer.**
   - While the pointer is over the island, cells don't reorder, appear or disappear. The changes apply when you leave (the same rule as a browser's tab strip when you close tabs).
   - The island grows from its middle only while you're not on it.
4. **A thing that ends while it's open stays open.** If the meeting ends while you're mid-jot, the view and your unsent line stay until you close them, then the cell goes.
5. **Peeks queue while a view is open or you're typing.**
   - While you have a view open, or the jot or New field has the keyboard, nothing else grows.
   - Waiting peeks show when you close it. The meeting's start is the exception, as a dot on its cell.
   - Two peeks arriving together both grow, as rows in the fixed order.
6. **Switching apps doesn't flicker it.**
   - DI6.1 a hides the island while Moduo is in front.
   - It hides at once when Moduo comes forward, and shows again 400 ms after Moduo leaves. Cmd-Tabbing past Moduo doesn't flash it.
7. **No continuous motion at the edge** (one exception since round 9: the needs-you stripe on the handle pulses, DI34.1).
   - Soundspace's cell is a still icon, not moving bars.
   - Rings step once a minute.
   - Your peripheral vision is built to catch motion, and the island must not use that against you.
8. **Timings in one place:**

   | Timing | Value |
   | --- | --- |
   | Touch | 300 ms |
   | Leave | 400 ms |
   | Row switch once out | at once, 100 ms crossfade (your DI26 note) |
   | Click guard | 400 ms |
   | Show after Moduo leaves | 400 ms |
   | Width and height | 280 ms |
   | Words | 180 ms |

   Reduce motion: everything just changes. All of them get tuned on the real panel (H1).

## E. Shape, type, icons, motion

- **The black fill and the bezel curve.** Right on a MacBook and on black-bezel monitors.
  - On a monitor with a silver bezel it reads as a black tab rather than part of the frame, which is still clean, and Poffle looks the same.
  - Over a black desktop it disappears, as intended.
  - With Increase contrast on, it gets a 1 px hairline so it doesn't merge into dark apps.
- **Radii.** Concentric 16, 12, 8 and squared corners where a wing meets the rail's end: consistent.
- **Icons.**
  - **The Agents terminal icon** says "code", but agents also research, write and file things. The app already draws agent rows with lucide icons in `features/tasks/ui/task-agent-session.tsx`. The spec uses whatever the app uses for agent sessions there, so the island and the task row agree. [code]
  - **Meeting:** a calendar before it starts, people once it's on (C2).
  - **Focus:** a timer glyph for the clock, a cup for a break, a pause glyph when paused (A1).
- **Motion.** R6 is right for this: size on 280 ms ease-out, words fade 180 ms, no spring or blur. What was missing is D7, no motion at rest.

## F. Accessibility and keyboard

- **Keyboard reach:** the island has no keys of its own (#5 owns keys). Its keyboard way in is #5's system-wide "open the island" entry, which we asked for in round 2 and #5 hasn't confirmed. **Seam, still open.** Without it the island is pointer-only.
- **VoiceOver:** every cell has a spoken label (round 7 has them: "Design review in 5 minutes"). A peek that grows by itself is announced only for needs-you and a meeting starting, politely, so VoiceOver users get the same quiet defaults.
- **Dragging:** B7's menu is the non-drag way.
- **Reduce motion:** handled (D8).

## G. Consistency with ratified calls

- **DI9 a vs DI24 a.** The look-at tools were going to reuse #8's Small and Medium widgets, which are drawn on `--card` with their own padding. On a black island they'd sit as grey cards inside black. Either #8 adds an "on island" surface (transparent, dark tokens), or those tools draw their own rows. Seam for #8, raised in the shared note. [reasoned]
- **The menu bar and the island showing the same meeting.** With DI22 b, the island at rest shows nothing, so the menu bar's title is the only resting signal. No duplicate at rest; only during a peek, and that's the moment it should show. Checked, fine.
- **DI17 vs DI27.2.** B2.
- **DI16 vs B1.** "Until Esc" becomes "until seen".
- **DI27.3 vs A1.** DI35.

## H. Process and durability

> **2026-12-01:** the edge moved to Moduo Native (DI38). H1's spike list now lives in `specs/screen-edge.md` SE-1, rewritten for GPUI; the Tauri-specific findings (I1, I2's webview timers, §6's nspanel) are history.

**H1. Spike before spec.** The design depends on four untested behaviours:
1. A panel that shows over every app and full-screen Spaces without taking focus.
2. Hover without focus.
3. A window that resizes in step with a 280 ms animation (or click-through on transparent pixels instead).
4. Hiding from capture.

Two more depend on permissions (Do not disturb, drops on an unfocused panel). §8 writes the spec, then runs the spike. Recommend the reverse:
- A one-week native spike that draws the real rail and rows with fake data on Maciej's Mac.
- It settles the six behaviours.
- It tunes D8's timings with a real pointer.

The spec is then written against what's true. If the spike can't wait, the spec carries a written fallback for each assumption. Agent's recommendation; Mike owns the spike.

**H2. A state model as the spec's backbone.** Most findings above are undefined transitions. §9 below is the island's state model. The spec copies it, and the tests are written from it (one test per row).

**H3. Behind a flag first.** The island ships in the desktop build behind a switch, on for Maciej and Mike, until a week of dogfooding passes. Desktop-only features can't be fixed by a redeploy (each fix is a desktop release), so the cost of a bad default is higher than in the web app.

**H4. What will age.**
- **Apple:** if Apple brings its Dynamic Island to every Mac, DI29 a ("not planned") is worth one look again. Not before.
- **New live things** (Calls) slot in as providers with all five words (A6). The fixed order and the five-cell height (276 px) leave room for a sixth.
- **Windows:** if the desktop app ever ships on Windows, Windows can reserve screen space for an edge bar (unlike macOS), so pinned would behave differently there. v1 on Windows is the in-app Live capsules only. The island and the menu-bar dock are Mac-only.

## I. Checked and fine

- **Closing the window:** it hides it and doesn't quit, so the engines the island reads keep running (`apps/desktop/src-tauri/src/lib.rs:416–425`, `prevent_close` then `hide`). [code]
- **Focus time:** Focus works from timestamps, never counted ticks, and its timers keep running while the window is hidden (`engine-core.ts` header, `phase-alert.ts`: `backgroundThrottling: "disabled"`). Sleep and wake can't make the island's clocks drift. [code]
- **Apple's Live Activity rules:** they support the direction:
  - glanceable;
  - one main control;
  - height only as tall as the content;
  - the small form shows a live value, not a logo;
  - alert only for what needs attention.

  [Apple]
- **R6 motion, black fill, row layout, fixed order:** consistent with the ratified calls.

## 9. The state model

States: **Off** (Settings) · **Away** (Moduo is in front, DI6.1 a) · **Handle** · **Rail** (touched, or pinned) · **Row** (a peek: grown by itself, or pointed at) · **Open** (a click; the keyboard only if it's a field). Modifiers: **Full screen** (DI33), **In a meeting** (DI32), **Do not disturb**.

| From | When | To |
| --- | --- | --- |
| Off | You turn it on in Settings | Handle (or Rail if pinned) |
| Any | Moduo comes to the front | Away, at once |
| Away | Moduo leaves the front | the state it had, after 400 ms |
| Handle | Pointer presses the edge or rests on the handle, 300 ms | Rail |
| Handle | A live thing's peek fires (DI16, allowed by DI31–DI33) | Row (just that row) |
| Rail | Pointer on a cell | Row for that cell, at once |
| Row | Pointer moves to another cell | that cell's Row, at once, words crossfade |
| Rail or Row | Pointer leaves for 400 ms | Handle (or Rail if pinned) |
| Row grown by itself | You point at it and leave | folds back; marked seen for that moment |
| Row grown by itself | Briefly ends, or the moment passes | folds back |
| Rail or Row | Click a cell, row or tool | Open beside it |
| Open | Click outside, Esc (it has the keyboard), or click its cell again | the state before, keyboard back to your app |
| Open | Its live thing ends | stays Open until you close it (D4) |
| Open, or a field has the keyboard | Another peek fires | waits; shows on close (D5) |
| Any | Pointer on the island and something is added or removed | applied when the pointer leaves (D3) |
| Any | Display added or removed, Dock moved | re-placed on an outer edge (B4, B5) |
| Any | A mouse button is held (no file) | no touch, no peek grows |
| Handle or Rail | You drag inward or outward, or use the right-click menu | pinned or unpinned (DI6 c, B7) |
