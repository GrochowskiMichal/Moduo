# Dock and island: the plan

> **Status (2026-12-01): round 8 answered (DI30 b, DI31 a, DI32 a, DI33 revised to on over full-screen apps by default, DI34 a as a pulsing stripe, DI35 a). DI34.2 a (the stripe, redone with spring motion and real light, page frame 6). DI36 b (the island moves on a spring with a slight bounce, a named exception to rule 53 outside Moduo's window). No calls open; the stripe's third pass awaits his look. Nothing is built; the audit recommends the desktop spike before the spec (§8). Pushed on `t/maciej/dock-island-plan`.**
>
> - **Round 7 answered** (2026-12-01): DI28.1 a ("Screen edge"); DI30 still open, leaning b (re-asked in §5g with a new recommendation).
> - **Open now:** nothing for Maciej; DI38 to DI42 answered. Waiting on Mike (native order, jot's write path). Specs: `specs/live-capsules.md` (web, Ready) and `specs/screen-edge.md` (Moduo Native, Draft, awaiting Mike), §5j. Round 9 redraws the whole edge: https://claude.ai/artifact/679r2ag8AnyyqXBr5WvESe. The stripe's waiting handle is now exactly the resting size (his correction). DI34.2 a, DI36 b (the island bounces; exception to rule 53 for the desktop island only).
> - **Round 8 answered** (2026-12-01): DI30 b, DI31 a, DI32 a (reopens DI17), DI33 (Maciej challenged it; now on over full-screen apps by default, with a Settings choice), DI34 a (as a pulsing stripe, not a dot), DI35 a (revises DI27.3); §5g. Page (round 8 and the stripe): https://claude.ai/artifact/M1idruj9B8NJFxdDEpyZCJ ([`prototypes/round-8.html`](./prototypes/round-8.html), keys 1–5).
>
> - **Answered:** DI1 (a + b), DI2 (menu bar on by default, side dock opt-in), DI3.1–DI3.7 (live capsules in the bottom bar, one each; top bar New, Search, Report a bug, bell, you; Help in your menu; the tool dock is desktop-only). DI3.3 (Quick capture) is handed to #5. Answers sit under each call.
> - **Settled as consequences:** DI4, DI12, DI13 (§5b says why).
> - **Round 3 answered** (2026-11-29): DI5 (a + c), DI6 (c, plus a when-to-show setting), DI7 a, DI8 rec, DI9 a, DI10 a, DI11 b, DI14 a, DI15 c, DI16 a, DI17 rec, DI18 (with his meeting-centred changes). Round 3 artifact: https://claude.ai/artifact/CiSCnDnc2G69W7ydodPUFD.
> - **Round 4 answered** (2026-11-30): DI6.1 (a by default, b in Settings), DI18.1 (Agents and Pinned only), DI18.2 a. He also reworked the capsules (one Agents capsule, no wrap-up, no "Back to the call"), asked for the side dock to widen in place and size to its content, and asked for a design pass against the app's own rules: §5d records it all. Round 4 artifact: https://claude.ai/artifact/BMhJPeWeNbZGRMhbW9tiaE.
> - **Round 5 answered** (2026-11-30): DI19 a, DI20 a, DI21 a. Artifact: https://claude.ai/artifact/Nze1vsDqTaUAY1zAPdQcrE ([`prototypes/round-5.html`](./prototypes/round-5.html), keys 1–7).
> - **Round 6 answered** (2026-11-30): DI22 b (cells at rest as a Settings option), DI23 a, DI24 a, DI25 a (with the layout redone), DI26 a (switching between peeks without the pause), DI27 rec, DI28 open as DI28.1, DI29 a. Artifact: https://claude.ai/artifact/GoJJfeYr3EjWE6i11N4Z8Y ([`prototypes/round-6.html`](./prototypes/round-6.html)).
> - **Round 7 sent** (2026-11-30): DI28.1 (name), DI30 (touching the edge) (§5f). Artifact: https://claude.ai/artifact/2gWJN26UvGo9DgmDFaCM1p ([`prototypes/round-7.html`](./prototypes/round-7.html), keys 1–5; ← and → step through the day in frame 2).
> - **Round 2 prototype:** https://claude.ai/artifact/Jg7usEtd3g8NvGJzbA8EsT ([`prototypes/round-2-bottom-bar.html`](./prototypes/round-2-bottom-bar.html)); its one-capsule island is superseded by DI3.6 c.
> - **Round 1 prototype:** [`prototypes/round-1.html`](./prototypes/round-1.html), https://claude.ai/artifact/AFgeut7xGcfgJGT2aecnV1 (history: its notch and top-bar frames are no longer options).
> - **Research:** [`research/field.md`](./research/field.md) (poffle.app, notch apps, floating docks and HUDs, Live Activities, Tauri feasibility). Summary in §2.
> - **Seams:** hand-over note for #1 Settings, #5 cmd+K/N, #6 Themes, #7 Nav, #8 Home widgets in the hub's shared notes folder (`dock-island-seams.md`), summarized in §7. DI3.1 touches #5 and #7 directly.
> - **Base:** branch `t/maciej/dock-island-plan`, merged with `origin/maciej` @ `26749c9cf` on 2026-11-29 (5506118dc). `origin/maciej` now carries everything on `origin/develop` (7 ahead, 0 behind), so the earlier 408-commit gap is gone.
> - **Uncommitted:** nothing.
>
> **Numbering:** calls are **DI1, DI2, …**, numbered once and never renumbered. Tasks v3 calls are cited as "Tasks 96".

## 0. The ask

Maciej, 2026-11-29: *"A side dock or dynamic island for the app. I want to use poffle.app as inspiration, but there's a lot of other apps that we can use as inspiration. This could be an amazing feature and a great opportunity to make this stand out as a productivity app. Bonus points for finding features that only moduo could offer because of its interlinked modules."*

Process: discovery → research → numbered calls (this round) → prototypes of the chosen shape → spec → build after he ratifies.

**Clarified by Maciej, 2026-11-30:** *"At the start of this session by 'side dock' I also meant the dynamic island. This should primarily be a session about that part and its features. I like how it ended up being this new dock feature in moduo and still want to iterate on it (if there are decisions left), but I want to make sure that the dynamic island thing on the side is properly taken care of and a good feature overall."* So from round 6 the side dock is designed as a dynamic island on the screen edge (§5e); the in-app Live capsules and the menu bar stay as decided.

## 1. What Moduo already has that is island-like

| Thing | Where | What it does today |
| --- | --- | --- |
| **Top bar right group** | `components/app/app-chrome.tsx` (the `@container` right group) | Already a strip of live things that appear only while live: Tasks sync state ("Offline", "2 waiting to sync"), the Soundspace now-playing chip, the Focus timer, then Help, the bell, chat notices, the status menu. |
| **Focus timer** (Tasks 96, SHELL-96) | `components/app/focus-session-chip.tsx` | Dot + clock, no box until hovered; hover shows pause/resume; click opens Focus; "Away 42m" asks a popover question. Runs on the one time engine, so a session on another device shows here ("on your other device"). Shortens below `@2xs` at the 1024 px minimum. |
| **Soundspace chip** | `features/soundspace/ui/now-playing-chip.tsx` | Moving bars + mix name, pause/play from any module. |
| **Bell, chat notices** | `components/notification-center.tsx`, `components/app/notice-deliveries.tsx` | One-off events, not live activities. |
| **Bottom bar** | `components/app/global-bottom-bar.tsx` | Search, Quick capture (⌘⇧K), Create new; page modes (82b) take over the centre; panel toggles at both ends. |
| **Capture** | `components/app/capture-shell.tsx`, capture registry | App-wide capture with types; only reachable while Moduo is in front. |
| **Agent sessions** (TV-D16) | `features/spine/agent-session.ts` | "Claude · Writing tests · step 3 of 5" as status under a task. A live activity in all but name. |
| **Next meeting** (TV-F8) | `features/tasks/ui/use-next-meeting.ts`, `features/calendar/meeting-link.ts` | Focus already reads my next meeting and its video link (Meet, Zoom, Teams). |
| **Links spine** | `features/spine/rollup.ts`, `references/` | Any item's linked items, grouped, with snippets: the context an island card would show. |
| **Desktop menu-bar icon** (TV-D12) | `apps/desktop/src-tauri/src/lib.rs` (`TrayIconBuilder`) | Moduo keeps running when its window closes; the icon's menu holds only Open and Quit. |
| **Desktop app** | `apps/desktop/src-tauri/` | Tauri 2, one window (`main`), `dragDropEnabled: false`, capabilities scoped to `main`, plugins: dialog, notification, process, updater. No second window, no global shortcut, no `tauri-nspanel`. macOS 14+, hardened runtime, notarized. |
| **Home widgets** | `features/dashboard/` | Sizes S, M, L, XL on an 8×4 grid. **#8 owns the renderers.** Ratified: no floating overlays on Home (decisions/dashboard.md 2026-07-09). |
| **Calls / huddles** | `features/chat/shell/chat-sidebar.tsx` (`huddleOf`) | A reserved seam only. Calls aren't built. |

**Takeaway.** Moduo already grew a small in-app island without naming it: the top bar's right group shows live things only while they're live. What it lacks: one place for them (each is its own chip), anything visible outside the Moduo window, the next meeting, and a way to drop things into Moduo.

## 2. Research summary

Full notes with sources: [research/field.md](./research/field.md).

- **Poffle is a rail at the right edge of the screen, not a notch app.** A black capsule whose corners flare into the bezel. It moves through four states: hidden → rail (icons) → **peek** (a small card that slides out by itself, e.g. a meeting countdown) → an expanded tool. You pin it open by dragging it inward. Each source's peek is Off, Briefly (2–15 s) or While active, and the meeting heads-up comes 1–30 minutes ahead. Tools: agenda, meeting countdown, voice capture with local transcripts, now playing, clipboard history, file tray, reminders, local meeting recording with action items, and inline suggestions in any app. Mac only, macOS 26, $25 one-time. No independent reviews found.
- **Notch apps** (boring.notch, NotchNook, Alcove, DynamicLake) converge on: hover to expand; next meeting with Join; a file shelf you reach by dragging to the top of the screen; music; a slim pill at top centre on screens without a notch. NotchNook even approves Claude Code actions from the notch. Their known failures are accidental hover-opens (pointer crossing to a display above) and covering menu-bar items.
- **Floating tools** split three ways: global quick entry (Things with Autofill of the current page, Sunsama, Akiflow, Todoist), the menu bar's "next thing" with a global "join next meeting" key (Notion Calendar, Amie, Motion, Fantastical's Mini Window, which you can drag off to float), and opt-in always-on-top focus HUDs (Sunsama Focus Bar, Session, Flow).
- **Apple's rules** for Live Activities fit Moduo's quiet stance: only things with a start and an end, glanceable, one main control, update only when something changes, end at once, one rotating activity rather than many. ~~A Mac app can't post its own Live Activity to the menu bar.~~ **Corrected 2026-11-30:** the macOS 27.3 beta (3 November 2026, release expected in December) opens ActivityKit to Mac apps: Live Activities show in the menu bar on every Apple silicon Mac and in the Dynamic Island on the touchscreen MacBook Pro (Apple's ActivityKit docs list "macOS 27.3+ Beta"). DI29 asks what to do with it. Apple's iPhone Duo puts its Dynamic Island on the outer right edge: Apple's own side island.
- **Tauri can do it, with a plugin.** Stock Tauri windows steal focus and can't draw over full-screen apps; `tauri-nspanel` (v2.1) gives a non-activating panel on every Space and over full-screen apps, with mouse tracking. Transparency works without a flag since Tauri 2.12.1 (Moduo locks 2.12.4). Two traps: the webview sees no hover while the panel isn't focused (track the mouse natively and forward it), and whether file drops reach an unfocused panel is unverified (a spike). Browsers can't draw over other apps; Document Picture-in-Picture covers only Chromium and Firefox.

What this changed in the calls: DI2 now weighs Poffle's edge rail fairly, DI16 adopts Poffle's peek policy, DI17 asks about screen sharing, and §6 names the hover and drop spikes.

## 3. Rules this plan has to respect

- **3×3 layout** (principle 48b, memory "3×3 layout is sacred"): top bar global, middle three panels, bottom bar tools and panel toggles. No edge strips or extra columns. Maciej opened this exploration himself, so every placement that touches it is a call (DI3), not assumed either way. His DI3 idea keeps 3×3 (no new strip or column) but rewrites 48b's split of the two bars: DI3.1.
- **Tasks 96:** the Focus timer's place and look in the top bar was his call. Folding it into anything is DI4.
- **No floating overlays on Home** (decisions/dashboard.md 2026-07-09).
- **Brand rule 53:** "Things arrive, they don't perform": fade + micro-blur, ≤320 ms, no bounce, sparkle or glow. An Apple-style spring morph would need an exception (DI7).
- **Quiet UI:** nothing unrequested, no duplicate counts, no "·" in UI copy. Idle = nothing shown.
- **Own / connect / skip** (2026-10-21): own what gets its value from links; skip what links to nothing. Poffle's clipboard history, system now-playing and local transcription link to nothing in Moduo, so they fail the test.
- **AI only through MCP:** no built-in model, so poffle's "suggestions as you type" and on-device summaries are out. Agents show up as agent sessions (DI8-4).
- **No new top-level routes** (AGENTS.md rule 7): a desktop island window loads its own entry file, not a route.
- **Out of scope:** mobile/tablet, light-mode tuning.

## 4. Moduo-only ideas (the bonus points)

What no single-purpose island can do, because Moduo holds the meeting, the person, the task, the note and the thread, and the links between them. Tag: **✓ data exists** / **◐ data exists, new rule or UI** / **✗ waits on another build**.

1. **The next meeting, with its context.** ✓/◐. Countdown before it starts (peek), Join, and under it what the links know: the meeting's note (or "Start notes", which creates a note linked to the event and its attendees), open tasks linked to the attendees, the last email thread with them. Poffle shows a countdown; only Moduo can show "you still owe Anna the revised quote". Attendee → contact matching needs checking (◐).
2. **Focus with its context.** ✓. The running task, the clock, Pause and "Done, next" (the Focus queue), and the task's linked thread, note and links one click away, without opening the Tasks module.
3. **A shelf that files.** ✓ data (attachments AT-1, links), ◐ desktop drop (a spike). Drop a file, a link or text on the island; it asks where it goes and suggests: the task in focus, the next meeting's note, the people in view, recent items, or @-search. Poffle's file tray only holds files; Moduo's files them into the work.
4. **Agents at work.** ✓. "Claude, writing tests, step 3 of 5" from agent sessions; a click opens the task. Moduo's MCP-only AI shows up as status, not chat.
5. **Meeting follow-through.** ◐. When a meeting ends, the island offers "Wrap up": the note, and its action lines as tasks linked to the event and the people. The next occurrence of a repeating meeting opens with what's still open from last time. Poffle does a local version of this; Moduo's version is shared and linked.
6. **Replies to what you're waiting on.** ◐. A task in Waiting is linked to Anna; Anna's email or chat message arrives; the island peeks "Anna replied: Send revised quote is waiting on her".
7. **A call in progress.** ✗ waits on Calls. Mute, leave, the channel; "Make a task" links to the channel.
8. **A booking just landed.** ✓, but it's a one-off event, so it belongs to notifications (DI10).
9. **Capture from anywhere, with what you're looking at.** ◐ (needs a global shortcut, and macOS Automation permission for the browser tab). The captured item carries the tab's link, and suggestions link it to the contact or project that link belongs to.

## 5. The calls (round 1)

Ordered from the tightest constraint outward: what it's for, where it lives, then what goes in it. Calls about who it serves (DI1, DI8, DI11) say whether people outside the first users (small agencies) would want it (48a); the rest are about how it behaves for everyone.

### DI1. What is it for?

"Side dock" and "island" are different products: a dock holds tools you reach for; an island shows what's happening now.
- **a)** **Live status:** time-bound things (focus, next meeting, an agent, Soundspace, later a call) at a glance, with one-click controls. The island.
- **b)** **A tool dock:** a rail of tools always one move away (poffle: agenda, voice capture, clipboard, file tray, now playing).
- **c)** **A drop and capture target:** anything dropped or typed gets filed into Moduo.
- **d)** **a + c in one surface**, and b's tools only where they link into Moduo (agenda as the next meeting, capture, the shelf). No clipboard history or system media.

**Recommendation: d.** Live status and filing are where links make the value; clipboard and media fail own/connect/skip. Outside the first users: freelancers and students want exactly this too.

**Maciej, 2026-11-29: "a and b."** Live status plus a tool dock. Which tools are in the dock is DI8 (later); the shelf and capture come back there only as candidate tools, not as a purpose of their own. Own/connect/skip still screens each tool.

### DI2. Where does it live?

See frames 2–6.
- **a)** **In the top bar** (frame 2): an in-app capsule. Web and desktop.
- **b)** **At the notch** (frame 3): a desktop island at the top centre of the screen, over every app. On a Mac without a notch, or an external display, it hangs from the menu bar as a slim pill.
- **c)** **A floating mini window** (frame 4) you place yourself, always on top.
- **d)** **A screen-edge rail** (frame 5), poffle's model.
- **e)** **The menu bar** (frame 6): the existing Moduo menu-bar icon shows the clock or next meeting, and a popover on click.

**Recommendation: a + b, one content model drawn by two hosts.** a for everyone (it replaces the chips that already sit there); b as the desktop stand-out. Build a first, then b.

Why b over Poffle's rail (d), since you named Poffle: Moduo's island holds one or two live things and a drop target, which fits the top centre, where every Mac user already glances and where people already drag files (notch apps taught them). Poffle's rail earns its height by holding many tools (clipboard, recorder, media) that Moduo skips. The rail's real strengths are that it works the same on every display and needs no notch geometry; b gets most of that with a slim pill on screens without a notch. Both are the same kind of native panel, so "top centre or screen edge" can become a position setting later if dogfooding asks for it. Rejected: c (covers content, looks like every timer app); e alone is ordinary, though it stays the cheap fallback if b proves unreliable over full-screen apps (§6).

**Maciej, 2026-11-29: "d and e. d is a user setting if they want it, e is active by default. Both should have their configs in settings, both can be active at the same time."** So on the desktop: the menu bar is on by default; the edge rail is opt-in; both have their own settings and can run together. No notch island. The in-app place is DI3, below. My recommendation (a + b) is overruled; the notch-specific parts of §6, DI6, DI13, DI15 and DI17 are stale and get reworded when those calls come back.

### DI3. Inside the window, where does it sit? (the 3×3 question)

- **a)** In the top bar's right group, replacing the separate Soundspace and Focus chips with one capsule (frame 2). Stays inside 3×3.
- **b)** Keep every chip as today; only add a next-meeting chip. No capsule.
- **c)** An edge strip inside the window (frame 7). A fourth column: breaks 3×3.
- **d)** An island floating over the centre panel, under the module tabs. Covers the content you're working on; Home's ratified no-floating-overlays rule shows the same objection on one page.

**Recommendation: a.** The top bar is the global row, and live things are global. Frame 7 is drawn only because you opened this exploration; I don't recommend it.

**Maciej, 2026-11-29, a new option:** *"What if we moved search and create new to the right side of the top panel, and used the empty space at the bottom for this? The icons take less space and the bottom panel would give us much more room for creativity. It would also keep the top bar much cleaner for daily use and navigation."* He asked to settle this before DI4 onwards. Worked through in round 2 below.

#### Round 2: the island in the bottom bar (DI3.1–DI3.7)

Prototype: https://claude.ai/artifact/Jg7usEtd3g8NvGJzbA8EsT (frame numbers below). Measured in frame 6, at the 1024 px minimum with all seven tabs labelled and Geist loaded: the top bar's right column is **181 px**; Search, New, Help, bell and you need **176** (5 spare). A third icon needs 212 (over by 31). An "Offline" chip in the top bar needs 254 (over by 73). With the Inbox triage row on, the bottom bar has **53 px** spare beside the compact island.

What it touches, so nothing is overturned by accident:
- **Principle 48b** (2026-10-10): "the top bar is global, the bottom bar holds the viewed module's tools". The idea changes it to "the top bar is where you go and what you start; the bottom bar is what's going on."
- **Tasks 96:** moves the Focus timer out of the top bar, and Search, New out of the bottom bar's centre.
- **Wording that says "the bottom bar's Search":** Notes 2026-11-26 (no Search row in the sidebar) and Chat CV19-5. Both keep working; only the button's place changes.
- **#5 ⌘K/⌘N plan:** its call 17 ("the bottom bar's centre after this") and call 4 (retire Quick capture) are about exactly these buttons. #5 still owns what the buttons open and their keys.
- **#7 nav layout:** in the side-rail layout there's no top bar, so Search and New need a place in the rail; the island stays in the bottom bar in both layouts (answers #7's call 5 with its option c).

##### DI3.1. The split: going and starting at the top, what's happening at the bottom?

- **a)** Your idea (frame 2). Top bar: workspace, modules, Search, New, Help, bell, you. It never changes shape. Bottom bar: the island in the centre, the view's modes (triage, multi-select), the panel toggles at the ends.
- **b)** The one alternative (frame 9): Search and New stay in the bottom bar's centre and the island sits beside them. 48b stands, and #5's plan is untouched.

**Recommendation: a.** The top bar stops changing shape, the island gets the bar's width instead of 72 px, and live status at the bottom of a window is a place people already read (a code editor's status bar, a music app's player, a voice app's "connected" panel). Modes already sit there, and they are also "what's going on now", so the bottom bar's meaning gets clearer, not muddier. The honest cost: Search and New act on the module you're in, so two module-aware buttons sit in the global row. #5's bar shows its scope when it opens, which keeps that clear. b keeps today's rules but gives up the clean split you described.

**Maciej, 2026-11-29: a.** Principle 48b now reads: the top bar is where you go and what you start; the bottom bar is what's going on (live things, the view's modes, the panel toggles).

##### DI3.2. Search and New in the top bar: where and how?

- **a)** Two icons at the start of the right group: Search, New, then Help, bell, you (frame 2). Name and key in the tooltip, like today's bottom icons.
- **b)** Search as a wide "Search ⌘K" field on wide windows, an icon at 1024 px.

**Recommendation: a.** It fits the 1024 px minimum (frame 6) and looks the same at every width. A field needs about 160 px that only wide windows have, and a control that changes form with the window is one more thing to learn.

**Maciej, 2026-11-29: a, reordered and with Help replaced:** *"+ should be first, search second, help should be moved under the profile menu and replaced with a bug reporter, then notifications."* So the right group reads **New, Search, Report a bug, bell, you** (same five buttons, so the 1024 px fit holds: frame 4 of round 3). Help becomes a submenu in your menu above Settings. Agent's choice, revisitable: the submenu keeps Docs, Keyboard shortcuts, What's in Tasks and Contact support; Report a bug leaves Help because it has its own button, which opens today's form directly. Rejected: a Help row that opens the old dropdown (two clicks for the same thing).

##### DI3.3. Quick capture's button doesn't fit. What happens to it?

#5's call 4 recommends retiring Quick capture (⌘N in "all" does its job); you haven't answered it yet. If it stays:
- **a)** It keeps its key (⌘⇧K) and loses its button.
- **b)** Help moves into your avatar menu to make room for a third icon.

**Recommendation: a.** One button per verb (Search, New), and the key stays for people who use it. Help is the first thing a new person looks for, so it keeps its own button. If you take #5's call 4 a, this call disappears.

**Maciej, 2026-11-29:** *"quick capture makes no sense with the changes to cmd+k and cmd+n that I have in mind. I think we can remove it or lose its button, whichever is better. That will probably be decided in the rethink session for those."* Handed to #5 (their call 4). Either way it has no button.

##### DI3.4. What does the island show when nothing is live?

- **a)** The dock's tools as quiet icons, each growing in place into its live form when it runs (frame 2, "Nothing live" then "Focus running"). The bar looks about as calm as today's three icons.
- **b)** Nothing: the island appears only when something is live.

**Recommendation: a.** You picked a tool dock (DI1 b), and it needs a resting place. "A tool grows into its live state" is one rule that covers the dock and the island, and it's the same unit the menu bar and the edge rail draw (frame 8). Which tools, and their order, is DI8; the five in the prototype are placeholders.

**Maciej, 2026-11-29: b in the app.** *"The dock was supposed to be a way to interact with important stuff when Moduo is minimized, like notes, agenda, focus mode tasks and so on."* So the bottom bar's centre is empty until something is live, and DI1's tool dock lives on the desktop (menu bar and side dock), not in the app. Which tools: DI18.

##### DI3.5. When a mode holds the bottom bar's centre (Inbox triage, multi-select), where does the island go?

- **a)** It tucks to the right, beside the right panel toggle, in compact form: the time, the minutes to the meeting (frame 4). It returns to the centre when the mode ends.
- **b)** It hides until the mode ends.

**Recommendation: a.** It fits at 1024 px with the full six-action triage row (53 px spare). Hiding it loses the timer and the meeting countdown exactly when you're heads-down triaging.

**Maciej, 2026-11-29: a.**

##### DI3.6. Look: one capsule, or flat like today's timer?

- **a)** One capsule on the panels' card colour with their border (frame 7).
- **b)** Flat: no box until hovered, like today's Focus timer.

**Recommendation: a.** The island becomes a thing you can point at and name, and it's the same object that opens upward, sits in the menu bar's popover and stands on the edge rail. It uses the panels' own colour and border, so no new surface token. b is calmer, but three live things read as loose words.

**Maciej, 2026-11-29, a new option c:** *"Each thing with its own beautiful and clean capsule. I think it would help quickly identifying how many things we have running at the same time at a glance."* Each live thing is its own capsule (the panels' card colour and border, fully rounded, 32 px tall), 6 px apart. Drawn in round 3, frame 1.

##### DI3.7. Opening: one card per slot, or one list for everything?

- **a)** Each slot opens its own card upward from where it sits (frame 3): the Focus card, the meeting card with its linked note, task and thread. Esc or a click outside closes it.
- **b)** Any click opens one list of everything live (round 1's capsule list).

**Recommendation: a.** The click lands on the thing you meant, and each card has room for the links that make it Moduo's. On Home the card sits over the grid only while open, like the bell's panel, so Home's no-floating-overlays rule (about controls that stay over widgets) doesn't apply (frame 5). Hover or click is DI6, after this.

**Maciej, 2026-11-29: a.**

**Found while drawing (not a call yet):** on Home, the Up next and Focus widgets can show the same thing as the island. It's worth a rule later ("a slot rests while its widget is on screen") or nothing at all; I'll bring it back with DI8.

## 5b. Round 3 (after DI3): the rest, reworded

DI3 is settled: live things are **capsules** in the bottom bar's centre (one each), and the **dock** is a desktop thing for when Moduo is minimized, in the menu bar (on by default) and as a side dock on the screen's edge (opt-in). Prototype: https://claude.ai/artifact/CiSCnDnc2G69W7ydodPUFD ([`prototypes/round-3.html`](./prototypes/round-3.html), keys 1–7). Calls keep their round-1 numbers; round-1 wording is in git history (3812ee612). Settled ones say so and why.

### DI4. What happens to the Focus timer (Tasks 96)?

**Settled by DI3.1 and DI3.6** (consequence, noted by the agent): the timer becomes the Focus capsule in the bottom bar, keeping its look (dot, clock, pause on hover, click opens its card; "Open Focus" in the card). The task's name sits beside the clock, since the bottom bar has room. Tasks 96's top-bar placement is replaced.

### DI5. How many capsules show, and in what order?

Round 3, frame 1 ("Six live") and frame 4 (1024 px).
- **a)** Up to four, then a "+2" capsule that opens a list of the rest. A fixed order that never reshuffles while you look: sync trouble, a call, a meeting within 10 minutes, Focus, an agent that needs you, an agent working, Soundspace.
- **b)** Up to three, same order.
- **c)** All of them, each shrinking to its compact form when they don't fit.

**Recommendation: a.** Four fit the 1024 px window with room to spare (measured, 285 px free), and four is about what you can count at a glance, which is why you wanted separate capsules. A fixed order means a capsule never jumps when another one starts.

**Maciej, 2026-11-29: "a combination of a and c, not sure how many are possible."** Worked out in round 4, frame 1, measured live: every capsule shows in full while they fit; when they don't, the lowest in the order shrink to compact form (an icon and a number) one at a time; only if that overflows do the last fold into +N. A full capsule is about 140–190 px and a compact one about 32–60 px, so at **1024 px** about five fit in full (or about fifteen compact), at **1280** about six or seven, at **1440** about seven or eight. Nine at once at 1024 shows three full and six compact. Agent's choice, revisitable: the order is sync trouble, meeting soon, meeting in progress, Focus, agent that needs you, a reply, a wrap-up, agents working, Soundspace (urgent and time-bound first, ambient last); rejected: most recent first (capsules would jump).

### DI6. The side dock at rest: visible, hidden, or your choice?

The in-app capsules open on click (DI3.7) and the menu bar opens on click (as every menu-bar item does). The side dock is the open question.
- **a)** Hidden to a thin handle at the screen edge; touching the edge slides the rail out; clicking an icon opens its panel.
- **b)** Always visible as a slim rail; clicking an icon opens its panel.
- **c)** Yours, as in Poffle: drag the rail inward to pin it visible, drag it again to hide it to the handle. Starts hidden.

**Recommendation: c.** Pinned suits a big screen, hidden suits a laptop, and dragging is how Poffle (your reference) does it. Panels open on click, never on hover, because a panel you type into must not open by accident (the notch apps' top complaint).

**Maciej, 2026-11-29: c, changeable in Settings, plus a second setting:** the side dock shows only while Moduo isn't in front, or always. Both settings live in Settings. The default for the second is **DI6.1** (round 4).

### DI7. Motion: keep brand rule 53?

Unchanged from round 1. A capsule appearing, a card rising and the side dock sliding out are the moments.
- **a)** Keep rule 53: fade with a short grow, ≤320 ms, no bounce.
- **b)** An exception for these: a soft spring with a slight overshoot.

**Recommendation: a.** "Things arrive, they don't perform."

**Maciej, 2026-11-29: a**, and he asked what the rule is. Brand decision 53 (`.design/brand/DECISIONS.md`, `BRAND_BRIEF.md` §10): *"Things arrive, they don't perform."* In practice: an element appears by fading in with a slight blur clearing (the app's fade + micro-blur signature) and, for popovers, growing from 96 % of its size at its origin; panels slide in from 8 px. Durations come from the motion tokens (100–280 ms, never over 320 ms) on the app's drift-in ease-out curve. No bounce, overshoot, sparkle or glow. With "reduce motion" on, things just appear. The one exception is the logo's reveal. For the dock: a capsule fades in where it will sit, a card grows up from its capsule, the side dock slides out 8 px while fading.

**Correction, 2026-11-30:** the blur part was wrong for the app. Brand decision 53 says "fade + micro-blur", but the app's own motion rule (DESIGN_RULES R6, Tasks v3 call 81) says **no blur** in the app: fade, plus a grow from 96 % for popovers or an 8 px slide for panels, on `--motion-fast/base/slow` (100/180/280 ms) and `--ease-out`. The dock follows R6. Blur stays a brand-surface thing.

### DI8. Which live things get a capsule in v1?

1. Focus, with its task's linked thread and note in the card.
2. The next meeting, from 10 minutes before until it ends, with Join and its linked note, the attendees' open tasks and the last thread in the card.
3. Agents at work ("Claude, step 3 of 5"), and "needs you".
4. Soundspace, while playing.
5. Sync trouble ("Offline, 2 waiting"), which leaves the top bar (DI3).
6. Replies to what you're waiting on ("Anna replied"), for a while after it arrives.
7. Meeting follow-through: after a meeting ends, "Wrap up" (its note, action lines as linked tasks) for a while.
8. A call in progress (when Calls ships).

**Recommendation: v1 = 1–5, next = 6 and 7, 8 with Calls.** 1–5 run on data and engines that exist today; 6 and 7 need new rules worth their own round.

**Maciej, 2026-11-29: rec OK** (v1 = Focus, the meeting, agents, Soundspace, sync trouble; next = replies, wrap-up; a call when Calls ships), and he asked what each does. Drawn in round 4, frame 2; in words:

| Capsule | Shows at rest | Appears / goes | Click opens | Main action |
| --- | --- | --- | --- | --- |
| **Focus** (v1) | Green dot, the clock, the task's name | While a Focus session runs or is paused | The task, its time so far, the linked thread and note | Pause, Done and next task, Open Focus |
| **Meeting soon** (v1) | "Anna in 8 min", Join | From 10 min before a timed event with a video link or attendees | Its note (the agenda), the attendees' open tasks, the last thread | Join |
| **Meeting now** (v1) | "Anna, 12 min in" | From the start to the end of the event | The note with its action lines, linked tasks | Back to the call (re-opens the video link), add an action line |
| **Agent needs you** (v1) | "Claude needs you" | When an agent session's status is "needs you" | What it's waiting on, its task | Open the task |
| **Agent working** (v1) | "Claude, step 3 of 5" | While an agent session reports progress | Its step, how long, its task | Open the task |
| **Soundspace** (v1) | Moving bars, the mix name | While a mix plays | The mix, how long | Pause, next mix, Open Soundspace |
| **Sync trouble** (v1) | "Offline, 2 waiting", in the warning colour | While offline or changes are waiting | What's waiting and that it's safe | Try now |
| **A reply** (next) | "Anna replied" | For a while after someone you're waiting on writes (email or chat) | The message and the waiting task | Open the thread, mark the task done, dismiss |
| **Wrap up** (next) | "Wrap up Standup" | For a while after a meeting with a note ends | The note's action lines | Make them tasks (linked to the event and people), open the note, dismiss |
| **Call** (with Calls) | The channel, time in call | During a call | Who's in it | Mute, leave |

**Revised by Maciej, 2026-11-30** (round 4 review), in his words:
- *"Multiple pills for agents is too much, I think one will be enough with the number of agents running and opening it could show a list with more details. In my workflow I'd fill the whole thing up with agents in a moment."* → **one Agents capsule** with a count; its card lists every session (DI21 asks what the capsule says).
- *"Creating tasks after a meeting is a weird scenario: we can't detect them automatically, and if you create tasks then they're created, no confirmation or anything is needed afterwards."* → **Wrap up is dropped**, and so are "action lines" in the meeting card and the Meeting tool's after state.
- *"I don't understand what 'back to the call' does."* → it re-opened the event's video link. In a browser that opens a second Meet tab instead of bringing the first one forward, so it was useless: **dropped**. The in-progress card leads with the meeting's note; "Join link" stays as a plain row for when you closed the call by mistake.
- **A reply** is dropped too. Agent's choice, following your DI18.1 answer (no value in Waiting on or Mentions): it was the same idea as a capsule. The bell keeps replies. Rejected: keeping it for "next". May be reconsidered.

So the capsules are now five kinds, one each at most: **Offline, Meeting (soon, then in progress), Focus, Agents, Soundspace**, plus a call when Calls ship. Round 5, frames 1 and 2:

| Capsule | At rest | Card title and meta | Card rows |
| --- | --- | --- | --- |
| **Offline** | Cloud icon, "Offline" (warning colour) | Offline; "2 changes are saved on this device and send when you're back." | Try now |
| **Meeting, soon** | "Standup in 8 min" | Standup; 10:00 to 10:30, in 8 min | Join, its note, linked tasks (count), people |
| **Meeting, in progress** | "Standup 12 min left" | Standup; ends 10:30 | Its note (or "Start a note for Standup", already linked), linked tasks, Join link |
| **Focus** | Clock, "18:42 Write the Q4 brief" | The task; 18:42 left of 25 min, a thin progress line | Pause, Done and next (names the next task), Open in Focus |
| **Agents** | "2 need you" (DI21) | No title; grouped list: Needs you, Failed, Ready for review, Working | One row per session: task, agent and its note; opens the task; the arrow opens the agent's own link |
| **Soundspace** | Moving bars, mix name | The mix; Soundspace | Pause, Next mix |

**DI5 re-measured** with these five at 1024 px: the bottom bar's centre has 880 px between the panel toggles (the bar is `1fr auto 1fr`, so capsules may run under the side panels); all five use 704 px, so **all five show in full with 176 px spare**. While a mode holds the centre, they show compact (icon plus number). The shrink-then-fold rule stays for a narrow window or a call added later.

### DI18. Which tools are in the desktop dock in v1? (new)

The dock is for when Moduo is minimized (your DI3.4 answer). The same tools in the menu bar's popover and the side dock (frames 5 and 6). The live capsules sit at the top of the popover too.
1. Agenda: today's events, Join on the next one.
2. Focus: the running task, Pause, Done and next, the queue.
3. Today: today's tasks; tick them off.
4. Notes: a quick scratch note, then your pinned and recent notes.
5. New: a task or note, through #5's ⌘N bar.
6. Shelf: drop files or links on it, then file them into a task, note or contact (needs the drop spike, §6).
7. Inbox: triage what came in (hold for later: it needs the bottom bar's mode keys).

Also: are the tools fixed, or do you pick and order them?
- **a)** You pick and order them in Settings, like Poffle's Pofflets.
- **b)** A fixed set.

**Recommendation: tools 1–5 in v1, 6 after the spike, 7 not in the dock; and a.** 1–4 are exactly what you named (notes, agenda, Focus tasks), 5 makes the dock a place to start things, not just look. Picking and ordering is the customization you keep asking for, and the defaults stay 1–5.

**Maciej, 2026-11-29:** *"I think a meeting agenda should be a note linked to a meeting. This means that we should just get stuff linked to an upcoming meeting or one in progress, or just after. Focus queue works. Today's tasks and today's events (calendar day) works as two separate things. Notes rec ok. New ok. Shelf in the future, or after the file drop test. Analyze similar tools and figure out what else we could add."*
So v1 tools: **Meeting** (the meeting about to start, in progress or just ended, with what's linked to it: its note as the agenda, tasks, people, the last thread; Join, or Make tasks after), **Focus** (queue), **Tasks** (today's), **Events** (today's calendar day), **Notes**, **New**. Shelf after the drop spike. More ideas: DI18.1. Picking and ordering was not answered: DI18.2.

### DI9. Dock tools drawn by Home's widgets?

#8 settled two compact sizes that draw outside the Home grid (Small 1×1, Medium 2×1). Round 3, frame 7.
- **a)** Yes, for tools that are mostly for looking (Agenda as Up next, Focus, Today); the dock draws its own panels for tools you type into (Notes' scratch, New).
- **b)** The dock draws all its own tools.

**Recommendation: a.** One renderer per thing, so a fix or a new option on Home reaches the dock too. Typing tools aren't widgets, so they stay the dock's own.

**Maciej, 2026-11-29: a.**

### DI10. One-off events (mentions, new mail, bookings): capsules or peeks?

- **a)** No: only ongoing or time-bound things get a capsule or a peek. One-offs stay in the bell and OS notifications.
- **b)** Yes, as brief peeks.

**Recommendation: a**, with DI8's "Anna replied" as the one exception if you take it (it's tied to something you're waiting on).

**Maciej, 2026-11-29: a.**

### DI11. Capture from anywhere (desktop)?

A system-wide key opens #5's New bar over whatever app you're in. Optional autofill takes the front browser tab's link and selected text along and suggests the contact or project that link belongs to.
- **a)** Yes, with autofill (macOS asks for Automation permission the first time).
- **b)** Yes, without autofill.
- **c)** Not now.

**Recommendation: a, autofill off until you turn it on.** Every task tool in the research has one, and the link suggestion is Moduo-only. #5 owns the key.

**Maciej, 2026-11-29: b**, without autofill.

### DI12. Does the dock keep running when the Moduo window is closed?

**Settled by DI2 and DI3.4** (consequence): yes. The dock exists for when Moduo isn't in front, and Moduo already stays in the menu bar when its window closes (TV-D12).

### DI13. On by default?

**Settled by DI2:** the menu bar is on and the side dock is off by default. In the app, capsules show whenever something is live; Settings can turn each kind off (#1).

### DI14. What are they called?

Three things need names in Settings and Help: the capsules row in the app, the menu-bar dock, the side dock.
- **a)** "Live" for the capsules ("Show in Live: Focus, meetings, agents"), "Menu bar" and "Side dock" for the desktop.
- **b)** "Island" for the capsules, "Menu bar" and "Side dock".
- **c)** One name for everything ("Dock").

**Recommendation: a.** It isn't one island any more but separate capsules, and "Live" says what qualifies. "Side dock" is your own word and avoids a bare "Dock", which is the macOS Dock. c blurs the in-app and desktop surfaces, which now do different jobs.

**Maciej, 2026-11-29: a.** "Live" (the capsules), "Menu bar" and "Side dock".

### DI15. Where does the side dock sit?

- **a)** The right edge of the screen you're working on, following you.
- **b)** The right edge of the main display only.
- **c)** Settings: which edge (left or right) and which screen (follow me, or a fixed one); default right edge, follow me.

**Recommendation: c.** People with a display above or beside their laptop need control, and following you is the better default.

**Maciej, 2026-11-29: c.**

### DI16. Peeks: when does something show without being asked?

A peek: a capsule appearing in the app, the menu bar's title changing, a card sliding out of the side dock.
- **a)** Per source (meeting, Focus, agents, replies) Off, Briefly or While active, plus how early the meeting heads-up comes. In Settings.
- **b)** Only the meeting heads-up, 5 minutes before.
- **c)** No peeks: the side dock never opens by itself.

**Recommendation: a, with quiet defaults:** the meeting While active from 5 minutes before, agents Briefly only when one needs you, everything else Off, and nothing while Do not disturb is on. In-app capsules aren't peeks; they're simply there while live.

**Maciej, 2026-11-29: a**, with the quiet defaults.

### DI17. Hide the desktop dock while you share your screen?

The side dock and the menu-bar popover sit over other apps and show client names.
- **a)** Hide them from screen sharing and recordings automatically (macOS lets a window opt out; how well current sharing tools honour it is a spike item).
- **b)** Keep them visible, with a Settings switch.
- **c)** Hide the side dock entirely while a call is on.

**Recommendation: a, falling back to c** if the spike shows macOS doesn't honour it. Agencies share screens with clients all day.

**Maciej, 2026-11-29: rec OK** (a, falling back to c).

## 5c. Round 4 (three calls)

Prototype: https://claude.ai/artifact/BMhJPeWeNbZGRMhbW9tiaE ([`prototypes/round-4.html`](./prototypes/round-4.html), keys 1–5).

### DI6.1. The side dock's default: only while Moduo isn't in front, or always?

- **a)** Only while Moduo isn't in front (round 4, frame 4). With Moduo in front, the bottom bar's capsules already show what's live.
- **b)** Always.

**Recommendation: a.** It's the job you gave the dock ("when Moduo is minimized"), and it avoids showing the same things twice. Always stays one switch away.

**Maciej, 2026-11-30: a by default, b as a choice in Settings.**

### DI18.1. Which more tools are worth adding? (from similar apps)

Screened by own / connect / skip (frame 5). Pick any:
1. **Waiting on.** Tasks waiting on a person, with "replied" marked when they've written. Moduo-only.
2. **Mentions with a quick reply.** Chat messages addressed to you; reply without opening Moduo (NotchNook has a quick reply for WhatsApp).
3. **Agents.** Every agent session, with the ones that need you first (NotchNook approves Claude Code actions from the notch).
4. **Booking.** Copy your booking link or offer a few times, and see what just got booked (Notion Calendar and Fantastical put scheduling links in the menu bar).
5. **Pinned.** Notes, projects and contacts you pin, one click away (Raycast's quicklinks).
6. **Mail follow-ups due.** Emails you marked to follow up today.

Skipped: clipboard history, snippets, calculator, system media, weather (link to nothing in Moduo). Not yet possible: clocks for the people you meet (Dato's world clocks), since contacts have no time zone in Moduo; teammates do.

**Recommendation: 1, 2 and 3 in the first wave after v1; 4 next; 5 and 6 only if dogfooding asks.** 1–3 are where Moduo's links do something no single-purpose dock can, and they're the things you'd otherwise open Moduo for. Booking is useful for agencies but already one click from Calendar.

**Maciej, 2026-11-30: 3 and 5** (*"I like agents and pinned and don't see value in the other ones"*). So the dock's tools are the v1 six plus **Agents** and **Pinned**. Pinned reuses the pins Moduo already keeps: Notes' favourites, Contacts' favourite flag and the Tasks sidebar's Pinned (projects and views). No new pin model. Waiting on, Mentions, Booking and Mail follow-ups are out.

### DI18.2. Do you pick and order the dock's tools?

- **a)** Yes, in Settings, like Poffle's tools; the defaults are the v1 six.
- **b)** A fixed set.

**Recommendation: a.** With more tools coming (DI18.1) and a menu-bar popover that holds about five tabs, picking is what keeps it tidy, and it's the customization you keep asking for.

**Maciej, 2026-11-30: a.** The popover's tab row holds all eight at 320 px (round 5, frame 5); you hide or reorder them in Settings.

## 5d. Round 5: your round-4 review, answered, and three calls

Prototype: https://claude.ai/artifact/Nze1vsDqTaUAY1zAPdQcrE ([`prototypes/round-5.html`](./prototypes/round-5.html), keys 1–7). Everything is redrawn on the app's tokens (Dark surface, the new default; soft radius; comfortable density).

**Your questions, answered**
- **"New task or note is too ambiguous: what decides?"** You do, and you can see it. The New field shows a type chip at its left ("Task ▾"): click it or press ⌘1 Task, ⌘2 Note, ⌘3 Event. Nothing guesses from your words. Which type it starts on is #5's call 5 (recommended: Task, filed to your Inbox), so the dock follows that rather than asking it again. Frame 5, "Type menu open".
- **"What does opening agents really open, and how does it know?"** Moduo only sees agents that report on a Moduo task. An agent connected with a Moduo API key (the MCP connector) calls `tasks_session_status` with a task, a state (Working, Needs you, Ready, Failed), a short note, an optional "step 3 of 5" and links. Moduo keeps one line per task per key (`agent_sessions`), private to you unless you share agent work. A row in the Agents card opens **that task** in Moduo's right panel, where the agent's line, its earlier lines, links and hand-back summary are. If the agent posted a link to its own session or a PR, the row's arrow opens it. An agent that never reports, or isn't connected to Moduo, doesn't show: if you want every Claude Code session to appear, its instructions must tell it to report (a seam for the MCP connector, §7). Frame 3.
- **"Do we use all caps anywhere else?"** Yes, once, on purpose: the **Eyebrow**, 11 px small caps for fixed section labels (Settings groups, notification groups, menu group labels; about 60 places). DESIGN_RULES R12 keeps it to fixed chrome. Round 4 misused it as a card title. The dock now uses none: titles are sentence case, group labels are plain small text.
- **Pills:** the app has them in one place, tag chips (`rounded-full`, per R2's role map: avatars, pills, status dots). Controls and cards never are. The capsules are now radius-md tiles on the 32 px control rung, like every other bar button.
- **"Is the bottom bar's centre a good place for toasts?"** The centre column, yes; inside the bar, no. DI19.
- **Side dock:** it now widens in place to the tool's content and grows to its height; a peek is a separate small card on hover; nothing opens beside it. The menu-bar dock keeps one width (so its tabs don't jump) and its height follows the tool. Frames 5 and 6.

**What the design pass changed** (frame 7): three radii by role instead of fifteen (radius-md for capsules, cards and panel rows, radius-sm for rows in a card, radius-xl for the two dock windows; concentric 16 − 8 and 8 − 4), the one floating-surface recipe for every card (popover fill, hairline, 4 px inside, menu rows), one line per capsule with the detail moved into its card, a dot only where something needs you, spacing on the 4 px grid and the panel frame (8 / 16), sentence case throughout, no blur (DI7 correction).

### DI19. Where do toasts go?

Today they sit bottom-right (sonner), over the right panel's foot and its toggle. Frame 4 tries each with the bar busy and with a mode holding the centre, where most Undo toasts fire (Mail triage, multi-select).
- **a)** Just above the bottom bar's centre, floating over the content; two stack upward, the newest nearest the bar.
- **b)** Inside the bar's centre: the capsules shrink to compact while a toast shows (it fits at 1024 px, even beside a mode).
- **c)** Stay bottom-right.

Plus a rule either way: **a moment is a toast, anything that lasts is a capsule** (an upload, an export, a call become capsules until they finish).

**Recommendation: a.** Your eye already goes to the centre for what's happening, and nothing in the bar moves. b makes every capsule shrink and grow after every archive or move, which is the motion noise rule 53 and R6 avoid; c puts confirmations far from where you're looking and over the right panel.

**Maciej, 2026-11-30: a.** Toasts sit just above the bottom bar's centre, with the moment-vs-capsule rule.

### DI20. What does a capsule look like?

Both on the 32 px control rung with radius-md, icon 14, text 13. Frame 1, "Look".
- **a)** A filled tile: the app's secondary-button fill (`--state-active`), one step brighter on hover or while its card is open.
- **b)** Ghost, like today's top-bar chips: no fill until hovered, muted text.

**Recommendation: a.** You asked to see how many things are running at a glance; separate tiles count at a glance, ghost text runs together into one line. It's the fill every secondary button already has, so no new look.

**Maciej, 2026-11-30: a.**

### DI21. What does the Agents capsule say?

- **a)** Only the most urgent state, with its count: "2 need you", else "1 failed", else "1 ready", else "4 working". A dot shows when any need you.
- **b)** The total and the urgent part: "6 agents, 2 need you".

**Recommendation: a.** It's quieter and says the one thing worth looking up for; the card has the totals. What counts: your own sessions on open tasks that are working, need you, are ready or failed. Ready and Failed drop out once you open them or the task closes.

**Maciej, 2026-11-30: a.**

## 5e. Round 6: the side dock as a dynamic island

Prototype: https://claude.ai/artifact/GoJJfeYr3EjWE6i11N4Z8Y ([`prototypes/round-6.html`](./prototypes/round-6.html), keys 1–6; frame 1 steps through a morning with ← and →). Drawn over another app on a Mac desktop, not over Moduo, because it shows only while Moduo isn't in front (DI6.1 a).

**What changed from round 5.** The side dock was a column of tool icons that widened; nothing live showed on it at rest. Now it's **the island**: one shape fused into the screen edge that shows what's live as cells, grows by itself into a peek when something needs you, opens in place when you click, and keeps your tools under the cells when pinned. Your earlier answers still hold: hidden or pinned by dragging (DI6 c), shown only while Moduo isn't in front by default (DI6.1), your edge and screen (DI15), peeks per source with quiet defaults (DI16), hidden from screen sharing (DI17), the eight tools you pick and order (DI18, DI18.1, DI18.2), R6 motion (DI7).

**Studied again (Poffle's demo, 2026-11-30):** hidden, it's a ~6 px black bar on the edge; the rail is a black column with concave curves where it meets the bezel; a tool opens by the same black shape widening leftwards (one shape, not a second panel); the meeting countdown is a small black blob with a ring and the time. Apple's iPhone Duo puts its Dynamic Island on the outer right edge, and the iPhone 18 Pro shows up to three activities at once. Notes in [research/field.md](./research/field.md) §8.

**The states** (frame 1):
1. **Nothing live:** a thin handle on the edge (5 × 48 px).
2. **Live:** one cell per live thing (44 × 52: an icon, a number; a ring for things with a start and an end; a dot when something needs you), in the app's fixed order: Offline, Meeting, Focus, Agents, Soundspace.
3. **Peek:** the island grows out by itself into a look and one control (DI16 decides when): a meeting soon, a meeting starting, Focus time's up, an agent that needs you.
4. **Open:** a click on a cell widens the island in place to that thing's view (the meeting with its note, Focus with its links, every agent). Esc or a click elsewhere closes it.
5. **Pinned:** your tools sit under the cells; a tool opens the same way.

**How DI16's peek settings work now that there are cells.** Cells aren't peeks: they show whenever something is live (if DI22 is a). A peek is the island growing out by itself. Per source: **Off**, no peek, the cell just changes (a ring fills, a dot appears; corrected 2026-12-01: rings fill toward the moment everywhere); **Briefly**, it grows for a few seconds and shrinks back; **While active**, it grows and stays open until the moment passes or you press Esc. Your quiet defaults stay: the meeting While active from 5 minutes before until it starts, agents Briefly only when one needs you, Focus and Soundspace Off, nothing during Do not disturb. Frame 1 follows them, except "Time's up", which is drawn with Focus peeks turned on.

**Moduo-only moments** (frame 1, tags DI27.n): the meeting heads-up knows its agenda is the note linked to the event, and who's coming; during the meeting you jot lines into that note from the island; when Focus ends, Done moves you to the next task in your Focus queue; an agent that reports Needs you peeks and opens its task; after the drop test, a file dropped on the island goes to what's live (the task in focus, the meeting's note).

### DI22. While something is live, does the hidden island show it?

Frame 2, "DI22".
- **a)** Yes: the handle becomes the live cells, so the island is never just a handle while something is live. Pinned only adds the tools.
- **b)** No: it stays a handle; live things show only when they peek.

**Recommendation: a.** Showing what's live at a glance is what makes it an island and not a hidden dock; with b, a running Focus or a working agent would be invisible until you touch the edge. Cells take 52 px of the edge only while something is live.

**Maciej, 2026-11-30: b, "but could be the user's decision in settings".** So by default the hidden island stays a handle and live things show only when they peek or when you touch the edge; "Show live cells" is an option in Settings (#1).

### DI23. Several live things at once?

Frame 2, "DI23".
- **a)** A stack, one cell each, in the fixed order (as the bottom bar does, DI3.6 c). Five at most, 276 px tall.
- **b)** One cell (the first in the order) and a dot for each of the others; point at it to see them (the iPhone's way).

**Recommendation: a.** You chose one capsule per live thing in the app so you can count them at a glance; the edge has the height for it, which the iPhone's island doesn't.

**Maciej, 2026-11-30: a.**

### DI24. How does it look over other apps?

Frame 3 (try it over a light app, a dark app and a black desktop).
- **a)** Black, curving into the screen edge like the bezel, the way Poffle and Apple's islands do. Text and controls use the app's dark colours. It needs one new value, `--island-black`, which is not themed (a seam with #6).
- **b)** The app's panel colour with a hairline and a shadow, as in round 5.

**Recommendation: a.** Black reads as part of the screen, not as a window floating over your work, and it's what makes the grow-and-shrink read as one object. It's the same shape language as the app (radius 16 away from the edge), just a fill that matches the bezel. Over a black desktop it nearly disappears, which is right for something that should be quiet until it's live.

**Maciej, 2026-11-30: a.** `--island-black` goes to #6.

### DI25. A peek: grows out of the island, or a separate card?

Frame 4, "DI25 peek". In round 4 you said a peek *can* be a separate surface on hover; this asks which you'd rather have now that the dock is an island.
- **a)** It grows out of the island: the black shape widens to hold the peek, then shrinks back.
- **b)** The island stays as it is and the peek floats beside it as the app's floating card.

**Recommendation: a.** The island changing shape is the dynamic-island idea itself; a card beside it is a notification with extra steps. Opening already widens in place (your round-4 rule), so peeks behaving the same way keeps one motion for everything.

**Maciej, 2026-11-30: a, visually**, *"but the layout inside the card matters a lot. I need to know how it would look like with one thing, two things and 5 things. Currently, the card is way too large for its content."* Round 7 (§5f) redraws the peek as rows the height of a cell.

### DI26. What does pointing at a cell do?

Frame 4, "DI26 hover". Opening always takes a click.
- **a)** After a 300 ms pause it shows that cell's peek (look and one control); it goes 400 ms after you leave. A pointer crossing on its way to another screen does nothing.
- **b)** Nothing; everything takes a click.

**Recommendation: a.** Glancing is the point, and a peek holds nothing you type into, so an accidental one costs nothing (the reason DI6 kept panels on click). Hover never takes your keyboard.

**Maciej, 2026-11-30: a**, *"but switching between peeks should be quicker while one is already open. 300ms between different peeks will feel slow."* So the 300 ms pause applies only to the first peek; while one is open, moving to another switches at once (the row's content crossfades over 100 ms).

### DI27. Which Moduo-only moments are in v1?

Frame 1. Pick any:
1. **The meeting heads-up with its context:** Join, and the agenda as the note linked to the event, with who's coming. Open shows the open tasks with them and the last email.
2. **Jot into the meeting's note** during the meeting: a line plus Return lands in the note with the time.
3. **Time's up → Done, next** from your Focus queue, or 10 more minutes. It peeks only if you turn Focus peeks on (Off by default, DI16); otherwise the ring empties and Done, next is in the cell's open view.
4. **An agent needs you:** a brief peek; Open the task brings Moduo forward on it.
5. **Drop a file on the island** and add it to what's live (the task in focus, the meeting's note, or something else). Needs the drop test (§6).

**Recommendation: 1–4 in v1, 5 after the drop test.** 1–4 use data that exists today (event links and notes, `notes_append`-style appends, the Focus queue, `agent_sessions`); 5 depends on whether macOS delivers drops to a panel that isn't focused. Your dropped ideas stay out (wrap-up, replies, Waiting on, Mentions, Booking). Replying to an agent from the island is not offered in v1.

**Maciej, 2026-11-30: rec** (1–4 in v1, 5 after the drop test).

### DI28. Rename "Side dock" to "Island"?

DI14 named it "Side dock". It now leads with what's live.
- **a)** "Island" in Settings and Help ("Show the island: only while Moduo isn't in front").
- **b)** Keep "Side dock".

**Recommendation: a.** It's what you call it, and it says what it does now. "Live" (the capsules) and "Menu bar" stay.

**Maciej, 2026-11-30:** *"Tempted to choose a, but it's not really an island. It's more like a notch, but I don't like that word. If we can't find anything better, island is okay."* Names: DI28.1 (§5f).

### DI29. The Mac's own Live Activities (new since DI2)

Frame 5. The macOS 27.3 beta lets any Mac app post Live Activities: in the menu bar on every Apple silicon Mac, and in the Dynamic Island on the touchscreen MacBook Pro. When you said no to a notch island (DI2), a Mac app couldn't do this; now Apple draws it. It needs a small Swift widget extension inside the Moduo app (the island and the menu bar are web code), and 27.3 isn't out yet.
- **a)** Not planned.
- **b)** Later, opt-in: after the island ships and 27.3 is out, the meeting and Focus can also show as system Live Activities, off by default.
- **c)** Instead of our menu-bar dock's live title on Macs that have it.

**Recommendation: b.** On a touchscreen MacBook Pro it's the most native place there is, but by default it would say the same thing as our menu bar right next to it, and it's a second UI stack (Swift) for Mike to keep. Off by default, after the island, once the API is final.

**Maciej, 2026-11-30: a.** Not planned.

**My choices for the island** (agent's, revisitable; frame 6): cells 44 × 52 and tools 44 × 32 (concentric radii 16, 12, 8); grows from its middle so the cell stays under your pointer; starts in the middle of the edge, drag it along the edge to move it, each screen remembers its spot, never covers the menu bar; width and height animate on 280 ms ease-out and the content fades in over 180 ms, no spring or blur, instant with reduce motion; no sound or haptics in v1; a click on something you type into (jot, Notes, New) takes the keyboard and Esc hands it back to the app you were in (as Raycast Notes does); no shortcuts of its own (#5 owns keys). Pinned covers 52 px of the edge over the island's height only, which is why it starts hidden.

## 5f. Round 7: the peek's layout, a name, and touching the edge

Prototype: https://claude.ai/artifact/2gWJN26UvGo9DgmDFaCM1p ([`prototypes/round-7.html`](./prototypes/round-7.html), keys 1–5). Frame 1 answers your DI25 note (one, two and five live things); frame 2 is the day again at every default; frame 3 lets you touch, point and click; frame 4 is the name.

**The peek's layout, redone** (your DI25 note: *"the card is way too large for its content"*). Round 6's peek was a card about 300 × 150 with a heading, a line, a context line and a button row. Now:
- **A peek is one row, exactly as tall as its cell (52 px):** a title, one short line, and at most one control, right next to the cell. It's as wide as its words, 140 to 260 px. Example: *Design review / In 5 min* and Join.
- **Context moves into the open view.** The agenda, the people, the linked tasks and the last email show only when you click.
- **Each peek widens only its own row.** Two peeking rows side by side grow as one block and share a width, so their controls line up. Rows that aren't side by side each grow on their own, joined to the rail with the same 12 px curve as the bezel.
- **Touching the edge widens every row**, so with five live things you get five rows, 276 px tall, in one glance.
- **An open view (a click) sits beside its row**, only as tall as its rows (about 140 to 190 px). The rail stays narrow above and below. If the view is taller than the rail (one live thing), the rail grows with it and the two read as one block.
- **With DI22 b at rest it's a handle**, and a peek grows out of it as just that one row. With "Show live cells" on, the cells stay and the row grows beside its cell.

**DI26 as you amended it:** the first peek waits 300 ms; while one is open, pointing at another cell moves the same peek to that row at once (100 ms) and its words crossfade. Frame 3, "Rest: Cells".

### DI28.1. What do we call it?

You said it's more like a notch than an island, and you don't like "notch". Frame 4 shows how each reads in Settings.
- **a) Screen edge.** Named for where it is, like its sibling "Menu bar": Settings lists *Menu bar* and *Screen edge* as a pair, and Help says "Moduo on your screen edge". It's a place, not a brand word, and needs no explaining.
- **b) Ledge.** A narrow shelf sticking out of a wall: attached, holding things, the notch's shape without the word. A small open-source notch app is also called Ledge.
- **c) Glance.** Says what it's for; says nothing about the tools you pin.
- **d) Island.** Your fallback.

**Recommendation: a.** Its sibling is already named for its place, and a plain place name can't be misread. If you want it to have a name you'd say out loud, b.

**Maciej, 2026-12-01: a.** It's **Screen edge** in Settings and Help ("Moduo on your screen edge"), listed under Menu bar. In this plan "the island" stays the working name for the shape.

### DI30. What does touching the edge show (at rest, with the default handle)?

Frame 3 with "Rest: Handle".
- **a)** Every live thing at once, as rows with their words and controls (frame 1, "You touch the edge").
- **b)** Just the cells; then you point at one to see its row.

**Recommendation: a.** With the handle as the default, touching the edge is how you check what's live, so one move should answer it; b makes you point twice. With "Show live cells" on, you already see the cells, so pointing at one shows its row (DI26).

**Maciej, 2026-12-01: still thinking**, leaning b: *"I'd go with b if you wouldn't give me any recommendation. I think the cells should be self-explanatory with their content enough to get all you need for a quick glance. The full window popping out is a lot for a quick glance and goes against the 'quiet' philosophy behind a lot of decisions that I make."* Re-asked in §5g with a new recommendation (b).

**My choices in round 7** (agent's, revisitable; frame 5): rows are 52 px with 12 px left padding and 12 px between words and control; icon-only buttons for Pause and Try now, with a label on hover; text buttons for Join, Open, Note and Done, next; a run of peeking rows shares one width; the edge's touch zone is 10 px wide and only over the island's band, so scrollbars elsewhere on the edge still work; a wing that reaches the rail's end squares that corner, so the shape stays one piece.

## 5g. Round 8: the audit, and six calls

You asked for a deep look for anything that isn't right, so it holds up for years. The full audit is [research/audit.md](./research/audit.md). Each finding is tagged by how sure it is (read in the code, Apple's docs, field reports, or unverified) and by who acts on it. The audit page (https://claude.ai/artifact/M1idruj9B8NJFxdDEpyZCJ, keys 1–4) draws the cells that DI30 b depends on and the Focus states (DI35).

**What it found, in short.** The idea and the round-7 drawing hold. What doesn't hold is underneath:
- **Focus's clock (A1).** Your default Focus timer counts up and has no end, and pomodoro has breaks. "18 min left" and "Time's up" fit only one case.
- **Double alerts (A2).** Agents and Focus already send OS notifications, so a peek on top would be the same moment twice.
- **Meetings (A3).** Today's next-meeting rule skips meetings you're invited to and meetings in progress.
- **Esc (B1).** A peek that grew by itself never has the keyboard, so Esc can't close it.
- **Screen sharing (B2).** Hiding from screen sharing may no longer work on macOS 15+.
- **Tools (A5).** Round 7 lost your tools unless the island is pinned. That breaks DI6 c, and it's my mistake.
- **Collisions.** Missing rules for two displays, the Dock on the same edge, full-screen apps, and peeks colliding with typing.
- **Process (H1).** The plan writes the spec before testing four platform behaviours; the audit recommends the spike first.

### DI30. What does touching the edge show? (re-asked)

Your note: the cells should speak for themselves, and rows popping out for a glance go against the quiet you keep choosing. Round 7 also hid your tools unless pinned (audit A5). Audit page, "Cells".
- **a)** Every live thing at once, as rows with their words and controls.
- **b)** The rail: your live cells, then your tools (as DI6 c first described it). Pointing at a cell shows its row at once, with no second wait. Leaving folds it all back after 400 ms.

**Recommendation: b** (changed from a). Your reason is the right one: a touch is a glance, and a glance should be the smallest thing that answers it. b also brings your tools back when the island is hidden. It only works if each cell reads on its own, so b comes with the cell fixes: the value at 13 px in full white, not 11 px grey; a calendar before a meeting and people once it's on; Agents per DI21; Focus per DI35. Rejected: a, the loud version, which also left tools out.

**Maciej, 2026-12-01: b.** Touching the edge shows the rail (live cells, then tools); rows show at once on pointing. The cell fixes come with it (audit page, frame 2).

### DI31. One moment, one signal: does the OS notification still fire when the island peeks?

Today, an agent that needs you, is ready or failed already sends an OS notification on the desktop, and a Focus block's end already chimes and notifies (audit A2). As drawn, an agent needing you would show a banner at the top right and grow the island on the side.
- **a)** The island replaces it. For each source whose peek is on (DI16), while the island is on and Moduo isn't in front, the peek is the signal and the OS notification is skipped. Sources with peeks Off keep today's notification. With Moduo in front, the in-app toast stays as today. The Focus chime stays, because it's a sound, not a second picture.
- **b)** Both fire.
- **c)** The OS notification stays; the island never grows by itself, it only shows when touched.

**Recommendation: a.** The peek setting becomes the one place you choose how each thing reaches you, and the island is the quieter channel: no banner over your work, nothing piling up in Notification Center. Rejected: b (twice for every moment), c (drops the peeks you chose in DI16).

**Maciej, 2026-12-01: a.**

### DI32. Screen sharing (reopens DI17)

DI17 a hides the island from screen sharing; its fallback (c) hides the island during calls. On macOS 15 and later, the "don't share this window" flag reportedly no longer works with the newer capture system (audit B2; contested, the spike tests Zoom, Meet, Teams and the macOS picker). Falling back to "hide during calls" would also hide the jot field you picked for meetings (DI27.2).
- **a)** During a meeting on your calendar, the island goes private. The meeting's own row and jot stay. Other things don't grow by themselves, and their cells and rows show what they are without names ("An agent needs you", "Focus 18m") until the meeting ends. Right-click → "Hide until the meeting ends" for a share you know is coming. If the spike finds the window flag works, that's on top.
- **b)** Hide the island for the whole meeting (DI17's fallback); no jotting from the island.
- **c)** Trust the window flag (DI17 a only) and accept that some sharing tools show the island.

**Recommendation: a.** It keeps the jot, and the only names on screen are the meeting's own, which everyone in it already knows. Sharing one window instead of the whole screen never shows the island at all. Rejected: b (loses DI27.2), c (a client could see another client's name in an agent's row).

**Maciej, 2026-12-01: a.** DI17 now reads: private during calendar meetings, plus the window flag if the spike finds it works.

### DI33. Over full-screen apps and presentations

The panel is built to show over full-screen apps. Without a rule, that means a handle on the edge of a full-screen film and rows over a slide on the projector (audit B6).
- **a)** Over a full-screen app: no handle and no cells; only the meeting heads-up and its start grow, and only on your main display (the one with the menu bar). On a mirrored display: never.
- **b)** Nothing at all over full-screen apps.
- **c)** Same as over any other app.

**Recommendation: a.** Full screen is where you lose track of time, and the meeting is the one thing worth breaking in for. Everything else waits until you leave full screen. Keeping peeks off the projector's display is what makes it safe to present. Rejected: b (you'd miss the meeting during a full-screen call or film), c (noise over the one thing you chose to fill the screen with). Detecting full screen and mirroring is a spike item.

**Maciej, 2026-12-01: challenged it.** *"Why shouldn't we allow this interaction on full screen? I keep almost all apps on full screen and it would be important for me to access this edge to access Moduo's primary features and information without switching to it. This should be on by default and switchable in Settings, I think. Prove me wrong."*

**Agent's answer: you're right, and a was wrong.** a was designed around a film or a slide deck, but for someone who keeps everything full screen it switches the island off most of the day, which defeats it. The arguments for a don't survive:
- **A film:** the handle is 5 px of black at the edge, usually on a black letterbox. Nothing grows unless something is live and its peek is on.
- **A game:** games that capture the pointer never reach the edge.
- **The real risk is presenting:** rows growing on the screen the audience sees. Hiding in full screen was a blunt fix for it; a narrower one keeps the island:
  - never on a mirrored display;
  - peeks grow only on the display your front window is on (B4);
  - nothing grows by itself while Do not disturb is on (macOS can turn that on by itself while mirroring or sharing the display; reading it is the spike's B3);
  - right-click: Hide until tomorrow.
- **Residual risk:** presenting on a second display that isn't mirrored, if the slides window is your front window there. A spike check with Keynote, PowerPoint and Google Slides in Chrome.

**So DI33 is now:** over full-screen apps the island works as everywhere else, **on by default**. Settings: "Over full-screen apps: show (default) / only the meeting / hide". The safeguards above apply in every mode. Agent's revision of the call at Maciej's prompt; confirmed by his own words, revisitable.

### DI34. The handle when something needs you

With DI22 b the handle looks the same whether nothing is live or an agent has needed you for an hour. A Brief peek lasts seconds, so a missed one stays invisible until you touch the edge (audit C1).
- **a)** While an agent needs you or failed, the handle carries a small dot (the same dot the cells use). Nothing else ever shows on the handle.
- **b)** No: the handle never changes; the peek and (with DI31 b or c) the notification are the only signals.

**Recommendation: a.** It's the quietest signal that lasts: one 4 px dot, only for "needs you", gone when you open it. With DI31 a the island is the only channel for those moments, so it shouldn't forget them after a few seconds. Rejected: b (a missed peek is lost).

**Maciej, 2026-12-01: a, with a better mark:** *"I can imagine a pulsing stripe in the middle of the handle, quiet but noticeable at a glance… a thin stripe with a pulsing gradient animation (from the stripe's centre to its ends, repeating quietly). Touching it would open the cells, which should carry information about what needs your attention, so after touching the pulse would stop."* Adopted in place of the dot; how long it pulses is DI34.1 (§5h).

### DI35. Focus on the island (revises DI27.3)

Focus has three timers (audit A1): **per task** (your default; the task's time so far, counting up, no end), **pomodoro** (work and break blocks, each with an end; a block can wait for Resume) and **off** (no clock). It can also be paused. Round 6 and 7 drew only a pomodoro work block, and the "Time's up → Done, next" moment (DI27.3) doesn't exist: a block's end starts a break (or waits for Resume), and Focus already chimes and says so. Audit page, "Cells", Focus.
- **a)** The cell shows Focus's own clock:
  - per task: the timer icon and the time so far, no ring;
  - pomodoro: the ring fills through the block, with minutes left; a break shows a cup;
  - paused: a pause glyph;
  - off: the icon alone.

  The row's one control is Pause or Resume. "Done, next" lives in Focus's open view. A block's end grows the island only if you turn Focus peeks on (DI16 has them Off), and DI31 decides the notification.
- **b)** As a, plus the island grows at every pomodoro block's end with "Start break" or "Skip".

**Recommendation: a.** The island must show the clock Focus shows, and Focus already marks a block's end with its chime; b would add a moment every 25 minutes, which is the opposite of quiet. Rejected: b. This changes DI27.3, which you ratified: "Done, next" moves from a peek into the open view.

**Maciej, 2026-12-01: a.** DI27.3 now reads: the Focus cell shows Focus's own clock; Done, next lives in the open view.

**My fixes in round 8** (agent's choices, revisitable; each one is in the audit with its reason):
- **Touch:** pressing against the last 2 px of an outer edge, or resting on the handle, for 300 ms. Never while a mouse button is held (window tiling, text selection, scrollbars), except a file drag after the drop test.
- **Seen:** pointing at a peek that grew by itself and then leaving marks it seen, so it folds back and doesn't return for that moment. This replaces "until Esc" (B1).
- **The meeting heads-up:** it grows at your lead time, folds back once seen, and grows again Briefly at the start with Join. It never stays out for minutes unasked (C3).
- **A new peek ignores clicks for 400 ms.**
- **Nothing moves under your pointer;** changes apply when it leaves.
- **A thing that ends while open stays open,** and so does your unsent jot.
- **Peeks wait** while a view is open or a field has the keyboard.
- **Switching apps:** the island shows 400 ms after Moduo leaves the front and hides at once when it comes back.
- **No motion at rest:** Soundspace is a still icon; rings step once a minute.
- **One filled button per peek column** (Join only); open views stop at 60 % of the screen and scroll; titles truncate, times never.
- **A right-click menu:** Pin or Unpin, Hide until tomorrow, Move to the other edge, Settings.
- **Placement:** outer edges only, and never on a mirrored display. "Follow me" means the display of your front window. The island takes the other side if your Dock or Stage Manager is on its edge.
- **The meeting rule** (A3): timed, not declined or cancelled, not all-day, not a task's block, with people or a video link. Invitations count; in progress counts.
- **Agents:** the cell shows DI21's most urgent state and count. The icon matches the one the app's task rows use for agent sessions.
- **One wording source:** each provider writes its words once for all five surfaces (capsule, menu-bar title, cell, row, open view).
- **VoiceOver:** labels on every cell; spoken peeks only for needs-you and a meeting start. Increase contrast adds a hairline.
- **The state model** in the audit (§9) becomes the spec's backbone; one test per row.
- **Flag:** the island ships behind a flag, on for you and Mike, until a week of dogfooding.

## 5h. Round 9: the needs-you stripe

Your DI34 idea replaces the dot. **Adopted:**
- **The mark:** a thin stripe in the middle of the handle (2 × 28 px inside the 5 × 48 handle, the foreground colour on black). Its light runs from the stripe's centre to its ends.
- **When it shows:** only while an agent needs you or failed.
- **Touching it:** opens the rail, where that agent's cell carries the dot, the count and its row. Then it stops pulsing.
- **Reduce motion:** a still stripe, never a pulse.

Audit page, frame 5, plays both versions below.

### DI34.1. How long does the stripe pulse?

- **a)** It pulses until you touch it (your version).
- **b)** It pulses three times (about 5 s) when something starts needing you, then stays lit, still, until you touch it. It pulses again only when something new needs you.

**Recommendation: b.** A lit stripe on a black handle reads at a glance as well as a pulsing one; what the pulse adds is catching your eye at the start. Your eye's edge is built to notice motion, so a stripe that keeps pulsing for the hour an agent waits keeps tugging at you the whole time you're working. With DI33 now on over full-screen apps, that includes the edge of a full-screen film or call. b keeps your mark and your touch-to-stop, and ends the motion once it has done its job. Rejected: a (motion at the edge of your vision for as long as the thing waits). You offered to make the animation: frame 5 is my placeholder with the timings to beat (1.6 s per pulse, ease-out).

**After touching** (both options): the stripe goes dark. The cell's dot carries "needs you" until you open it. If something else starts needing you later, the stripe comes back.

### The stripe, designed (DI34.2)

**Maciej, 2026-12-01**, instead of answering DI34.1: *"What would be the perfect version of this stripe? … Maybe pulsing 3 times as white and then becoming orange or slightly changing colour, so it's not moving and distracting you, but when you look at it it's easy to notice that it needs your attention? I'm afraid that a lit gradient would be too easy to ignore if you didn't notice the pulse. I want to try and imagine what Apple would do here, and what a one-of-a-kind startup could come up with, and look for the middle ground. What should be the default size of the edge, the size of the stripe, the look of it, and details of the animation? Should the edge get very slightly bigger when it's pulsing … then reduce its size back to normal for its static part after 3 pulses?"*

Four takes, playable side by side over a light app, a dark app and a full-screen film (page, frame 5):
- **What Apple would likely do:** no light show. The handle swells once and settles, and a short amber mark fades in, like the Mac's microphone dot. The calmest, and the easiest to miss.
- **What a bold startup would do:** one amber segment per thing that needs you, swept by light every 6 s for as long as they wait. Informative and distinctive, but it never stops moving.
- **Your first version:** white pulses until touched.
- **The mix (recommended):**

| Property | Value | Why |
| --- | --- | --- |
| Handle at rest | 5 × 48 pt, unchanged | Thin enough to forget, big enough to find. |
| Handle while it pulses | 8 × 60 pt, grows and shrinks on 280 ms ease-out | Your idea: room for the light, and the shape says something changed. |
| Handle while it waits | 6 × 52 pt, one step bigger than at rest (not back to normal) | The shape keeps saying it without colour: colour-blind people, grayscale, a glance. |
| Stripe | 2 × 40 pt while pulsing (3 pt of black either side); 2 × 28 pt while waiting, ends soft over 6 pt | A line, not a glow (brand rule 53 bans glow). |
| The light | White, born at the centre, runs to both ends and fades: 900 ms ease-out, then 500 ms dark; three times (4.2 s) | Motion catches the eye; white is the most visible light on black. |
| The hand-off | Amber fades in during the third pulse, so the last pulse leaves the colour behind | One gesture, not two effects. |
| Colour while waiting | Amber, still: the app's attention colour (`--warning`), not your accent | Your point: a white mark is easy to ignore; colour stays noticeable without moving. Status colours never come from the accent (themes spec), so it means the same on every theme. No new token. |
| At a natural break | One pulse when you switch apps, wake or unlock the Mac, or come back after 2 min away; at most once every 5 min; never on a timer | Interruptions cost least between tasks (Iqbal and Bailey's work on breakpoints). This is the part nobody else does: it speaks when you're between things. |
| Touching it | The stripe fades over 180 ms as the handle grows into the rail; the agent's cell carries an amber dot | The light hands over to the cell that explains it. |
| After you've seen it | Dark until something new needs you | Seen is seen (audit B1); the cell's dot stays until you open the agent. |
| Do not disturb | No pulses; the still mark stays | A still mark interrupts nothing. |
| Reduce motion | No pulses: the handle steps to 6 × 52 and the amber fades in | Fades are allowed under Reduce motion; movement isn't. |
| Sound | None | No sound in v1. |

Agent's choice that comes with it: every "needs you" dot on the island (cells included) is amber, so amber means "needs you" everywhere on the edge. The Mac's own microphone dot is also orange, but it sits in the menu bar and is a dot, so the two shouldn't be confused; the spike checks that on a real screen.

### DI34.2. Which stripe? (replaces DI34.1)

- **a)** The mix above.
- **b)** Apple's: one swell, a short amber mark, no pulses.
- **c)** The bold one: a segment per thing, a sweep every 6 s while they wait.
- **d)** Your first version: white pulses until touched.

**Recommendation: a.** It keeps both of your instincts: white pulses to catch the eye, then a colour change so it stops moving but still stands out. It adds the one thing the others lack: a single pulse at the moments you're most likely to look up, so a missed start isn't lost and nothing moves while you work. Rejected: b (easy to miss if you weren't looking, your worry), c (never stops moving), d (moves for as long as the agent waits).

**Brand rule 53 note.** The rule is "things arrive, they don't perform", and DI7 a keeps it for the island. A pulse performs. Choosing a, c or d makes the stripe a named exception to rule 53, the only one besides the logo's reveal. Choosing a ratifies that exception, limited to the needs-you stripe.

**Maciej, 2026-12-01: a, the mix**, with two asks: *"The animation has to be smooth and inspired by how the Dynamic Island moves and resizes… the current version jumps weirdly"* and *"make sure that the gradient and stripe animation are the best you can do, this one looked a bit cheap."* That ratifies the stripe as the one named exception to brand rule 53 (with the logo's reveal).

**Redone** (page frame 6, "In motion"; real size and 3×, slow motion, three backgrounds):
- **Why it jumped:** each state replaced the element instead of moving it. Now the island is one black shape whose width, height and corners run on one spring with velocity. Growing, settling and opening are one continuous object, and a change mid-move carries on from where it is, as the Dynamic Island does.
- **Why it looked cheap:** it was a gradient being stretched. Now the stripe is light drawn per pixel:
  - it ignites at the centre with an 80 ms flash;
  - it splits into two soft Gaussian beads that run to the ends in 1.1 s, spreading from 1.8 to 5.4 pt as they go, and fade;
  - the stripe is a faint fibre the light adds onto, and the hottest point burns toward white;
  - the three pulses get softer, like a heartbeat settling;
  - the third turns warm, and amber pools behind its beads from the centre out, so the last pulse becomes the mark;
  - the stripe is rounded across its width and tapers over 6 pt at each end.
- **Opening:** the same shape keeps growing into the rail. The cells fade in (180 ms, 96 % to 100 % scale) once the shape is 72 % open, and fade out first (100 ms) when it closes.

### DI36. How does the island move?

The stripe's new motion is a spring. It's worth one rule for the whole island (rows, open views, the handle), so everything on the edge moves the same way.
- **a)** One spring with **no bounce** (response 0.42 s, critically damped) for every change of the island's shape. Content inside keeps R6's fades (180 ms in, 100 ms out). This replaces R6's fixed 280 ms ease-out curve for the shape only.
- **b)** The same spring with **Apple's slight bounce** (damping 0.72); toggle it on frame 6. That would be a second exception to rule 53.
- **c)** Keep R6 as it is: a fixed 280 ms ease-out, which can't continue smoothly when it's interrupted.

**Recommendation: a.** It moves like the Dynamic Island in the part that matters, one continuous object that never restarts, and keeps rule 53's "no bounce". Its visible motion finishes in about 300 ms, about R6's length, and only the invisible tail is longer. Rejected: b (an overshoot on something you glance at all day), c (what made the stripe jump).

**Maciej, 2026-12-01: b.** *"Considering how much this is going to look like Apple's notch or island, and that it's going to be outside of Moduo's surface, I think it makes sense to make an exception to the no-bounce rule. The bounce looks great."*
- **The rule now:** every change of the island's shape runs on one spring (response 0.42 s, damping 0.72).
- **Scope:** a named exception to brand rule 53 and R6, limited to the desktop island. Inside Moduo's window, R6 stands unchanged.
- **Fades** (cells, rows' words, the pill's visibility) never bounce.

**The stripe, third pass** (his notes, same day):
- *"The first pulses split into 2 bright parts. I imagined it being more like this: the stripe fills up from the centre, then fades away as fully filled."*
- *"The stripe is an incorrect size for my eyes. I imagined it perfectly filling the available space with an equal gap to the edges of the black space, and being rounded (sort of like the home indicator on iOS)."*

Now:
- **The pill:** always the black shape minus 2 pt on every side, fully rounded. That's 4 × 56 pt while it pulses and 2 × 48 pt while it waits, following the shape as it springs.
- **A pulse:** the pill fills from its centre to both ends (0.62 s, ease-out), holds full (0.14 s), then fades away whole (0.5 s), then 0.18 s dark.
- **The track:** a 12 % white empty pill shows while it pulses, so the fill has somewhere to go.
- **The three pulses:** white, white, then amber, which stays.
- **At a natural break:** one white fill over the amber, fading back to amber.

Page frame 6. If it still isn't right, Maciej will tune it in a Figma prototype and hand over the values.

**Fourth pass** (Maciej, same day: *"It's much closer. It should be quicker, and it should start fading away quicker (maybe even before it fully finishes the filling animation); it just feels too much 'in your face' now. The stripe can also have no gap to the edge of the screen, it's 'black' in a way anyway. It can also be a tiny bit smaller inside the black area."*). Now:
- **The pill:** flush with the screen edge, with 4 pt of black above, below and on its inner side. That makes it 4 × 52 pt while it pulses and 2 × 44 pt while it waits.
- **A pulse:** it fills from the centre in 0.42 s at 90 % white. It starts fading at 0.26 s, before it's full, and is gone by 0.64 s. A new pulse every 0.84 s.
- **All three pulses:** about 2.3 s; the handle settles at 2.55 s.

It reads as a quick glint rather than a flash.

**Fifth pass** (Maciej, same day: *"Closer again. The orange one should get smaller (like 1/3 of its length), or maybe never get full size (which would be 2 white pulses and one short orange). It should also have rounded corners where it touches the edge of the screen (like the Mac or iPhone notch)."*). Now:
- **The amber mark:** it never reaches full size. After the two white glints, a short amber mark grows from the centre to a third of the pill's length and stays: about 15 × 2 pt while waiting.
- **The track:** the faint empty pill shows only while the glints run.
- **At a natural break:** a white glint runs the full length over the mark, then fades.
- **Notch corners:** the black shape meets the screen edge with concave curves at every size, as the Mac's notch does. They're sized to the shape at 0.75 × its width: 3.75 pt on the handle, 4.5 pt while waiting, 6 pt while pulsing, 12 pt on the open rail.

**Sixth pass** (Maciej, same day):
- *"The faint empty pill abruptly disappears when amber appears. It should fade away with the second pulse. I don't even know if we need it at all."* Now it fades in with the first glint and out with the second (0.4 s), gone before the amber. The "Empty pill" switch on frame 6 turns it off to compare.
- *"The corners are now incorrect… the rounded corners that are connected to the edge are smaller than the other pair. I actually much prefer the Mac ones."* Now the pair joined to the screen edge is concave and half the outer pair's radius, at least 1.5 pt. If this is still off, he'll give the Mac notch's exact dimensions.
- *"The time between the amber stripe appearing and the edge going back to its original size should be shorter."* The handle now settles 0.28 s after the amber springs out (was 0.73 s).
- *"The animation on switching apps looks cheap… maybe the amber stripe could get slightly longer (from 1/3 to 1/2) and turn white, then go back to its resting state."* Done:
  - the mark springs to half the pill and turns white (0.2 s);
  - it holds briefly, then springs back to a third and turns amber (0.36 s);
  - the handle swells and settles with it.

  The mark's length now always runs on the bouncy spring.

**Mike's suggestion: amber only with the Mono accent, the user's accent otherwise.** Maciej's first thought: amber is good enough and easy to control. **Agent's view: keep amber on every theme and accent.**
- **The themes spec already rules it out:** "Status colours never come from the accent, so meaning is unaffected." The accent is for selection and focus; "needs you" is a status.
- **Some accents would say the wrong thing:** a red accent reads as "failed", green as "done", blue as "info". Amber means "look at this" on every theme.
- **The island isn't themed (DI24 a):** its black is fixed so it reads as part of the screen. Its one signal shouldn't change with the app's settings either.
- **What the accent gets:** personalization belongs to what you choose and select. If it's wanted on the island later, the place is the cells' selected state, not the alert.

Not a call unless Maciej wants one. Recorded as agent's recommendation, his first instinct matching.

**Maciej, 2026-12-01: keep amber.**

**Seventh pass, the stripe's final candidate** (his notes: *"You removed the pulse and not the faint background of it. Also, the black area is too large with the amber stripe. Keeping it simpler is probably better, so you can remove the faint pill completely… the stripe should stay the same size, but the padding should get smaller (making the black edge surface smaller)."*):
- **The glints are back.** The sixth pass had lost their colour, a bug.
- **The faint empty pill is gone.**
- **While it waits, the black hugs the mark:** a 4 × 19 pt shape around a 2 × 15 pt amber mark, with 2 pt of black above, below and inside, flush with the screen edge. It settles in the same motion as the mark springing out.
- **Two states that were missing:**
  - another agent needing you while one waits: the mark springs back into the centre and the whole sequence runs again;
  - answered elsewhere: the mark springs back in and the black returns to the 5 × 48 handle, with no glint.

**Superseded the same day.** Maciej: *"I don't understand why the amber one is now smaller than a resting one. It should be the exact same size, with the only difference being the amber stripe inside. Having something that needs you a smaller target than something that doesn't makes no sense to me."* Now:
- **Waiting is exactly the resting handle:** 5 × 48 pt with the same corners. The 2 × 15 pt amber mark sits inside, 3 pt from the black's inner side and flush with the screen edge.
- **No size cue in either direction.** Both the 6 × 52 and the 4 × 19 versions are rejected.
- **The swell only carries the motion:** it grows to 8 × 60 for the glints and the app-switch beat, then returns to 5 × 48.

The rating and "frozen" below were withdrawn. The stripe is re-checked as part of round 9.

~~Agent's rating: 8.5 / 10, ready to freeze as the design.~~ Maciej: *"I like it now… we could be done with this animation."*

What works:
- **One meaning.** Amber means "needs you" on every theme.
- **It only moves twice:** when something starts needing you, and at a natural break. Otherwise it's still.
- **Every change is one continuous object** on the spring, including interruptions.
- **The beat at a natural break is the mark itself,** so nothing new appears.
- **Reduce motion has a complete version.**
- **The resting state is the smallest the edge has ever been:** a black nub around an amber line.

What keeps it from 10, all settled on a real Mac, not in a browser:
1. **Legibility on a big screen.** Whether a 2 × 15 pt amber line is noticeable at a glance on a 27-inch display, next to the Mac's own orange microphone dot.
2. **The bounce in a native panel.** An overshooting resize means the panel window has to be sized for the overshoot, or ignore clicks on transparent pixels (§6 spike item 3). It also has to be checked at 120 Hz.
3. **The convex-to-concave corners at 1.5 pt** may vanish on a non-Retina display; fine if they do.
4. **The jump from the pulsing shape (8 × 60) to the resting nub (4 × 19).** It reads as collapsing into the mark in the browser. Watch in dogfooding that it doesn't feel like pumping.

The spike tunes the numbers, not the design. **Frozen: the values table on page frame 6 is the spec's source for the stripe.**

## 5i. Round 9: the whole edge, redrawn

Prototype: https://claude.ai/artifact/679r2ag8AnyyqXBr5WvESe ([`prototypes/round-9.html`](./prototypes/round-9.html)). It has a playable day (← and →), and you can use it yourself: press against the right edge or rest on the handle, point at cells, click rows, Esc to close.

Maciej, 2026-12-01: *"With that in mind, redraw. This time it should be perfect."* Everything on the edge now runs on the round-8 rules:
- **One black shape.** The rail, its rows and its open views are persistent pieces placed by one spring engine (DI36 b). Growing from the handle into the rail, pointing from row to row, a row growing into its view, and folding back are all continuous and interruptible. Nothing is ever swapped. When something starts or ends, the cells glide to their new places.
- **Notch corners everywhere.** Where the black meets the screen edge, the corners are concave and half the outer ones:
  - 1.5 on the handle;
  - 8 on the rail and where a row joins it.

  **This changes an approved look:** the rail's edge curves were 12 pt in rounds 6 and 7; under the notch rule they are 8. A row or view within 14 pt of the rail's end meets it flush, and that corner of the rail goes square, so the shape stays one piece.
- **The handle:** 5 × 48 at rest and while waiting; the amber mark is the only difference (his correction).
- **Touch (DI30 b):** shows the live cells, then the tools. Rows show at once on pointing and switch at once, and everything folds 400 ms after you leave.
- **"Show live cells at rest" (DI22's Settings option):** cells stay out and tools come with a touch.
- **Pinned:** both stay out.
- **The cells** are round 8's: 13 pt values; a calendar before a meeting and people during it; Focus counting up (DI35 a); Agents by DI21 with the amber dot.
- **Rows** are round 7's (52 tall, a title, one line, one control; only Join is filled). **Open views** are round 7's with the DI35 changes.

**Checked in Chrome at real speed** (not the preview pane, which slows timers):
- every step of the day;
- touching by hover, pointing between rows, leaving and folding;
- opening, Esc mid-move;
- a meeting heads-up seen and folded;
- both agent moments and the app-switch beat;
- light, dark and full-screen film backgrounds;
- no console errors.

Fixed on the way:
- rows measured before the typeface loaded, which truncated titles;
- a hairline seam between the rail and a row.

**Not verified:** Reduce motion in the round-9 engine, any screen other than this Mac's Retina display, and anything native (the spike).

### DI37. When an agent starts needing you, what shows?

Three ratified answers meet here:
- DI16 gives agents a brief peek by default.
- DI34.2's glints catch your eye when something starts needing you.
- DI31 a skips the Mac notification only for sources whose peek is on.

Taken as written, one moment gets a row and then the glints. With agents' peek Off, it gets the stripe plus a Mac notification. The page's "Agent moment" switch shows both.
- **a)** **Stripe only.** Agents' peek is Off by default. The glints and the amber mark are the island's signal, and because the island owns the moment, the Mac notification is skipped. That rewords DI31 to "a peek or the stripe". Turn agents' peek to Briefly and the row comes back, folding into the mark.
- **b)** **As ratified:** a brief row with the agent's words, then it folds into the handle and the glints run.

**Recommendation: a.** The stripe is the quiet catch you designed; a row first and glints after says the same thing twice, and the words are one touch away. **This reopens DI16's default for agents and DI31's wording.**

**Maciej, 2026-12-01: a by default, with a choice:** *"Stripe only by default, but can be changed to full row or notification only in Settings. If agents need us and only the stripe is displayed, we should automatically open the agents row on touch. Makes sense or does it break something?"*

So:
- **Settings, "When an agent needs you":**
  - **Stripe** (default): the glints and the mark; no Mac notification.
  - **Row:** a brief row with the agent's words, which folds into the mark.
  - **Notification only:** the Mac notification, and the edge stays quiet.

  This replaces DI16's Off / Briefly / While active for agents, and DI31 now reads "the island owns a moment when it peeks or lights the stripe".
- **Touching while the mark is lit opens the agents row by itself,** beside its cell, as if you had pointed at it. The stripe goes dark (seen), and the cell keeps its amber dot until you open the agent.

**Agent's check: it breaks nothing.**
- **It's the one exception to DI30 b's quiet touch.** It happens only when the stripe has asked for your attention, so the touch answers the question the edge itself raised.
- **It's one-shot.** The next touch is normal, because the mark went dark when you saw it.
- **It's the same in Row mode,** after the row folds into the mark.
- **Pointing at another cell still switches rows at once** (DI26), and leaving folds everything.
- **#5's "open the island" key should behave the same way:** open with the agents row out while the mark is lit.

Two refinements, agent's choices:
- **No handle, no stripe.** With "Show live cells at rest" or Pinned there's no handle, so there's no stripe. The amber dot on the always-visible agents cell is the mark, with no glints, since the cell is already in view.
- **Notification only** never lights the edge, so there's nothing to auto-open.

Drawn in round 9 (the "When an agent needs you" switch; the 11:15 step).

## 5j. Where it's built (DI38) and the specs

While writing the spec, the recon found that **Mike approved a native rebuild of the desktop app on 2026-11-28**: Moduo Native, GPUI, `apps/native`, `specs/native-foundation.md`. §6's plan (a Tauri webview panel with `tauri-nspanel`) predates noticing it. My miss.

### DI38. Where is the screen edge built?

- **a)** In Moduo Native. It's built once; it reads meetings, Focus runs and agents from the server; it's drawn as one vector shape. Until cutover it exists only while Moduo Native runs, with its own sign-in.
- **b)** In today's desktop app. Sooner for anyone on it, but thrown away at cutover.

**Recommendation: a.** **Maciej, 2026-12-01: a.** Decision entry: `docs/decisions/desktop-release.md` (2026-12-01).

**What it splits into:**
- **`specs/live-capsules.md` (web, Ready):** the in-app Live capsules (DI3, DI5, DI8, DI20, DI21), the top-bar swap (DI3.1 to DI3.3) and toasts (DI19). The web app and today's desktop app share it.
- **`specs/screen-edge.md` (Moduo Native, Draft, awaiting Mike):** the screen edge and the menu-bar dock. It carries the full product behaviour, the acceptance criteria and the state model. Only the spike (SE-1) is briefed; the later blocks are briefed after it, because they depend on what the pinned GPUI kit can do. Its open questions are listed there; most are Mike's.

**Superseded by DI38:** §6's Tauri items (the nspanel window, webview hover, the Tauri capability, inter-window events); the audit's spike list (H1) moves to SE-1 in Rust; DI9 (Home's widgets drawing the dock's tools), because the native edge can't use React widgets.

### DI39 to DI42: the native move's product calls

**Maciej, 2026-12-01: DI39, DI40 and DI41 as recommended.**
- **DI39:** until cutover, a Mac notification from today's app may show beside the stripe.
- **DI40:** the v1 tools are Meeting, Events, Agents, Focus (read-only until native Focus) and Pinned. Today's tasks comes with native Tasks reads; Notes and New after native capture and the editor.
- **DI41:** "open" goes to Moduo Native when the module is there, otherwise to the web app.

**DI42:** *"Try to do your best in terms of structure and available settings in the app's settings screen; I'll work on it later anyway. The better the result is today the easier it will be to work on the settings rework."*
- **Where:** a full **Desktop** section in the App group, before Advanced.
- **Groups:** Menu bar, Screen edge, When it speaks up, Privacy, Tools, and the shortcut. It's drawn on `round-9.html` ("Settings: Desktop") and listed in `specs/screen-edge.md`.
- **In Moduo Native:** it ships as a small settings window holding only this section, stored per Mac, and moves into native Settings unchanged.
- **Seam:** handed to #1 for the settings rework.

## 6. Technical decisions I'm taking (agent's choices, for Mike)

Each: decision · why · rejected. Confirmed for building only after the calls land.

> **Updated after DI2 and DI3 (2026-11-29):** no notch. One content model ("live activity" providers plus dock tools) feeds three hosts: the in-app capsules in the bottom bar (plain React in the main window), the menu-bar dock (the existing tray icon's title shows the first live thing; its popover is a small `tauri-nspanel` window anchored under the icon) and the side dock (an nspanel at the screen edge). The panel, hover-tracking, screen-change, inter-window and capability choices below now apply to those two desktop windows; notch geometry and "level above the menu bar" are dropped.

- **One content model, many hosts.** Modules register "live activity" providers (id, priority, at-rest view, open view, actions); the top-bar capsule and the desktop island both draw from it. · Avoids two diverging islands. · Rejected: each host built bespoke.
- **Desktop island = a second Tauri webview turned into a native panel with `tauri-nspanel` v2.1** (non-activating, transparent, joins every Space and full-screen apps, level above the menu bar, shown with `panel.show()` and never `set_focus()`, sized to its visible shape so it never swallows clicks or covers menu-bar items). It loads a small entry file of the same app (not a route). · Same React components and tokens as the app; stock Tauri windows steal focus and can't draw over full-screen apps (tauri#9557, #9065, #14102). · Rejected: a native SwiftUI island (a second UI stack to keep in sync with the design system).
- **Hover comes from native mouse tracking**, forwarded to the webview, because WKWebView sees no hover while the panel isn't key (tauri#11386). A short open delay and ignoring pointer paths heading to another display guard against accidental opens (boring.notch #427). · Rejected: making the panel key on every hover (steals typing focus from the app you're in).
- **Screen changes** (plugging a display, notch vs no notch) are observed natively and re-place the panel. · Tauri has no event for it (#8405).
- **Talking between the two windows** through Tauri events, with the main window's engines (the Focus time engine, Soundspace) as the source of truth. · Engines already live in the main webview. · Rejected: a second copy of each engine in the island window.
- **Drops on the island** through the webview's own HTML drop events (the island window keeps `dragDropEnabled: false`, like `main`). · That's how the main window already receives files, and it carries text and links too. · Rejected: Tauri's native drop handler (paths only). **Unverified:** whether drops reach an unfocused, non-activating panel; the spike tests both paths first.
- **Capabilities** get a second window label for the island, with only what it needs. · Least privilege. · Rejected: widening `default.json` to every window.
- **Web:** the in-app capsule only. · Browsers can't draw over other apps; Document Picture-in-Picture works only in Chromium and is a later option. · Rejected: a web pop-out in v1.

- **The side dock resizes its own window** when a tool opens (widen in place, height to content, capped at the screen), animated by the webview while the native window resizes once per open, so nothing outside the visible dock catches clicks. · Your "widen in place, hug the content" (2026-11-30). · Rejected: a fixed-size transparent window (it would swallow clicks on the app behind it). The desktop spike tests a resize without flicker.
- **Toasts** move with one change to `components/ui/sonner.tsx` (position bottom-center, offset by `--bar-h` plus 8) if DI19 is a. The undo helper (`lib/undo-toast.tsx`) is unchanged.

- **The island is the side dock's nspanel, redrawn** (round 6). The window is sized to the island's current shape plus its two 12 px fillets, so transparent pixels never catch clicks; it resizes once per change (cells, peek, open) while the webview animates width and height. A peek that grows by itself must not take focus (the panel shows without becoming key); a click on something you type into makes it key, and Esc returns focus to the app that had it. · Round 6 calls, R6. · Rejected: a full-height transparent strip (swallows clicks on the app's scrollbar). The spike adds: a resize that follows a 280 ms animation without flicker.
- **The island's fill** is one new value, `--island-black` (#000, not themed), if DI24 is a. Everything on it uses the existing dark tokens. · It matches the bezel on every theme. · Rejected: `--card` (reads as a floating window).
- **Mac Live Activities (DI29), if b:** a WidgetKit extension target inside the Tauri bundle (ActivityKit starts, updates and ends the activity; App Intents for Join, Pause, Done), fed by the main window's engines through a small native bridge, with `NSSupportsLiveActivities` in Info.plist; macOS 27.3 or later only. · Apple draws it. · Not before the island ships and 27.3 is final. For Mike: a second, Swift UI stack and an extension signing step in the release.

- **Round 8 (audit) adds, for Mike:**
  - **Spike before spec (H1).** A one-week native spike that draws the real rail and rows with fake data, on Maciej's Mac. It settles:
    1. a non-activating panel over every app and full-screen Spaces;
    2. hover without focus;
    3. a resize in step with a 280 ms animation, or instead click-through on fully transparent pixels, which would allow one fixed-size window;
    4. hiding from capture (Zoom, Meet in Chrome, Teams, the macOS picker, QuickTime) on macOS 15, 26 and 27;
    5. drops on an unfocused panel;
    6. reading Do not disturb with `INFocusStatusCenter`: its permission prompt and what it reports (unverified);
    7. detecting full screen, mirroring, the Dock's side and outer display edges.

    It also tunes the timings with a real pointer. · Seven rounds rest on these. · Rejected: spec first (it would bake in guesses).
  - **No global key monitoring.** · `NSEvent.addGlobalMonitorForEvents` for keys needs Accessibility trust (Apple). · Esc works only once the panel has the keyboard. Pointer "seen" is used instead.
  - **The notification rule (DI31)** lives in one place that both `notice-deliveries.tsx` and `phase-alert.ts` ask ("does the island own this moment?"), so a third source can't forget it.
  - **The island's meeting rule** is its own function beside `nextMeeting()` (`focus-screen.ts:260`), which keeps serving Focus's divider unchanged. · Check whether Google-synced invitations carry `ownerId = me`.
  - **The desktop build ships it behind a flag** until a week of dogfooding. · A desktop fix needs a desktop release.

Feasibility details and the spike list are in research/field.md; the audit's evidence is in research/audit.md.

## 7. Seams with the other mini-projects

- **#5 cmd+K / cmd+N:** the Search and New buttons move to the top bar's right side, New first (DI3.1, DI3.2). Quick capture's fate is theirs (DI3.3). Still asked: rebindable system-wide entries to open the dock and to open the New bar from anywhere (DI11). The dock's New tool opens their bar.
- **#7 nav layout:** live things leave the top bar for the bottom bar's capsules in both layouts (their call 5 c). The top bar's right group is now New, Search, Report a bug, bell, you; in the side-rail layout New and Search need a place in the rail.
- **#1 Settings:** Live (which kinds show), Menu bar dock and Side dock (on/off, tools and their order, edge and screen), peeks (DI16), screen sharing (DI17). Help moves into the status menu as a submenu above Settings.
- **#8 Home widgets:** the dock's look-at tools may be their Small and Medium widgets (DI9). Home keeps page dots and Edit in the bottom bar's corners; capsules sit between them.
- **#6 Themes:** capsules use the state layer (`--state-active`, `--state-active-hover`), cards `--popover` and `--hairline`, docks `--card`; no new tokens. Drawn on Dark.
- **#5 again:** the dock's New uses their type chip; which type it starts on is their call 5.
- **Mail v4 and every module with Undo:** if DI19 is a, toasts move to just above the bottom bar's centre; Mail's one-toast-per-triage rule is unchanged.
- **MCP connector:** agents show only if they call `tasks_session_status`. Worth a line in the connector's instructions telling agents to report status on the task they work on.
- **Round 8 (audit):**
  - **#1 Settings:** the entry is named **Screen edge** (DI28.1 a), under Menu bar. The island's right-click menu (Pin or Unpin, Hide until tomorrow, Move to the other edge, Settings) mirrors Settings, and Settings says why when the Dock forces the other side. If DI31 is a, each source's peek setting also decides whether its OS notification fires; Settings should say so in one line.
  - **#5:** the system-wide "open the island" entry asked for in round 2 is still unconfirmed, and it's the island's only keyboard way in.
  - **#8:** DI9's widget reuse needs an "on island" surface (transparent on black, dark tokens), or those tools draw their own rows.
  - **#6:** `--island-black` is unchanged; Increase contrast adds a hairline on the island.
- **Round 7:** #1 Settings gets "Show live cells at rest" (off by default, DI22) under the island's entry, and the entry's name from DI28.1 (recommended "Screen edge", beside "Menu bar"). #6: `--island-black` is decided (DI24 a). Mac Live Activities are not planned (DI29 a).
- **Round 6 (the island):** #1 Settings: rename "Side dock" to "Island" if DI28 is a; its options are unchanged (show only while Moduo isn't in front or always, hidden or pinned, edge and screen, tools and order, peeks per source, hide from screen sharing). #6 Themes: one new, unthemed value `--island-black` if DI24 is a. MCP connector: the "Needs you" peek makes reporting matter more.

## 8. What happens next

1. Web: build `specs/live-capsules.md` (LC-1 first). Native: Mike slots `specs/screen-edge.md` into the native order and answers its open questions; SE-1 (the spike) runs first.
2. **Recommended (audit H1):** the desktop spike runs before the spec, on Maciej's Mac, and settles the platform behaviours listed in §6 (round 8). Mike's call whether it can wait; if not, the spec carries a written fallback for each.
3. Spec (`specs/dock-island.md` from the template), every UI section citing a round-5 or round-6 frame, with blocks: the bar swap (top bar New, Search, Report a bug; Help into your menu), Live capsules and their cards, toast placement (DI19 a), the desktop spike (panel windows over full-screen apps, hover without focus, resizing in step with an animation, drops), the menu-bar dock, the island (handle, rows, peeks, open views, pinned tools, the Settings option for cells), then its Moduo-only moments (DI27 1–4; 5 after the drop test). The audit's state model (research/audit.md §9) is the spec's backbone.
4. Build after the spec is Ready.
