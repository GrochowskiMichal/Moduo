# Dock and island: the plan

> **Status (2026-11-29): round 2 sent, about DI3 only. Maciej answered DI1 and DI2 and proposed a new DI3 (the island in the bottom bar, Search and New in the top bar); he asked to settle DI3 before the rest. Nothing is built.**
>
> - **Answered:** DI1 (a + b), DI2 (e on by default, d opt-in). Answers sit under each call.
> - **Open now:** DI3.1–DI3.7 (his bottom-bar idea, worked through). Artifact: https://claude.ai/artifact/Jg7usEtd3g8NvGJzbA8EsT ([`prototypes/round-2-bottom-bar.html`](./prototypes/round-2-bottom-bar.html), keys 1–9, V cycles states; frame 6 measures the 1024 px fit live).
> - **Waiting on DI3:** DI4, DI5. **Open but parked until DI3 lands:** DI6–DI17. DI6, DI13, DI15 and DI17 were written for the notch host, which DI2 dropped; they get reworded for the menu bar and edge rail when they come back.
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
- **Apple's rules** for Live Activities fit Moduo's quiet stance: only things with a start and an end, glanceable, one main control, update only when something changes, end at once, one rotating activity rather than many. A Mac app can't post its own Live Activity to the menu bar.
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

##### DI3.2. Search and New in the top bar: where and how?

- **a)** Two icons at the start of the right group: Search, New, then Help, bell, you (frame 2). Name and key in the tooltip, like today's bottom icons.
- **b)** Search as a wide "Search ⌘K" field on wide windows, an icon at 1024 px.

**Recommendation: a.** It fits the 1024 px minimum (frame 6) and looks the same at every width. A field needs about 160 px that only wide windows have, and a control that changes form with the window is one more thing to learn.

##### DI3.3. Quick capture's button doesn't fit. What happens to it?

#5's call 4 recommends retiring Quick capture (⌘N in "all" does its job); you haven't answered it yet. If it stays:
- **a)** It keeps its key (⌘⇧K) and loses its button.
- **b)** Help moves into your avatar menu to make room for a third icon.

**Recommendation: a.** One button per verb (Search, New), and the key stays for people who use it. Help is the first thing a new person looks for, so it keeps its own button. If you take #5's call 4 a, this call disappears.

##### DI3.4. What does the island show when nothing is live?

- **a)** The dock's tools as quiet icons, each growing in place into its live form when it runs (frame 2, "Nothing live" then "Focus running"). The bar looks about as calm as today's three icons.
- **b)** Nothing: the island appears only when something is live.

**Recommendation: a.** You picked a tool dock (DI1 b), and it needs a resting place. "A tool grows into its live state" is one rule that covers the dock and the island, and it's the same unit the menu bar and the edge rail draw (frame 8). Which tools, and their order, is DI8; the five in the prototype are placeholders.

##### DI3.5. When a mode holds the bottom bar's centre (Inbox triage, multi-select), where does the island go?

- **a)** It tucks to the right, beside the right panel toggle, in compact form: the time, the minutes to the meeting (frame 4). It returns to the centre when the mode ends.
- **b)** It hides until the mode ends.

**Recommendation: a.** It fits at 1024 px with the full six-action triage row (53 px spare). Hiding it loses the timer and the meeting countdown exactly when you're heads-down triaging.

##### DI3.6. Look: one capsule, or flat like today's timer?

- **a)** One capsule on the panels' card colour with their border (frame 7).
- **b)** Flat: no box until hovered, like today's Focus timer.

**Recommendation: a.** The island becomes a thing you can point at and name, and it's the same object that opens upward, sits in the menu bar's popover and stands on the edge rail. It uses the panels' own colour and border, so no new surface token. b is calmer, but three live things read as loose words.

##### DI3.7. Opening: one card per slot, or one list for everything?

- **a)** Each slot opens its own card upward from where it sits (frame 3): the Focus card, the meeting card with its linked note, task and thread. Esc or a click outside closes it.
- **b)** Any click opens one list of everything live (round 1's capsule list).

**Recommendation: a.** The click lands on the thing you meant, and each card has room for the links that make it Moduo's. On Home the card sits over the grid only while open, like the bell's panel, so Home's no-floating-overlays rule (about controls that stay over widgets) doesn't apply (frame 5). Hover or click is DI6, after this.

**Found while drawing (not a call yet):** on Home, the Up next and Focus widgets can show the same thing as the island. It's worth a rule later ("a slot rests while its widget is on screen") or nothing at all; I'll bring it back with DI8.

### DI4. What happens to the Focus timer (Tasks 96)?

**Waits on DI3** (Maciej, 2026-11-29). If DI3.1 is a, the Focus timer becomes the island's Focus slot in the bottom bar, and the original options below no longer apply as written.


- **a)** It becomes the capsule's first item, with the same look (dot, clock, hover pause). With only Focus running, the capsule looks exactly like today's timer; it gains siblings when something else is live.
- **b)** The Focus timer stays its own chip, exactly as Tasks 96 drew it; the capsule sits to its left for everything else.

**Recommendation: a.** Tasks 96's look survives untouched in the common case, and one capsule fits the 1024 px minimum better than three chips.

### DI5. At rest, how many live things show?

**Waits on DI3** (Maciej, 2026-11-29). With the island in the bottom bar there is room for several side by side (frame 2, "Four live"), so this comes back as "how many before the rest fold into +N, and in what order".

- **a)** One, the most urgent (like iOS's minimal state).
- **b)** Up to two, one on each side (like the Dynamic Island's two halves; frame 3 "Live").
- **c)** All of them, as icons.

**Recommendation: b**, with a fixed order: a call, then a meeting starting within 10 minutes, then Focus, then an agent that needs you (agent sessions' existing "needs you" state), then Soundspace. Nothing live means nothing shown: the desktop island hides and the capsule is absent.

### DI6. Does it open on hover or on click?

- **a)** Hover opens after a short delay, moving away closes, a click pins it open.
- **b)** Click only.
- **c)** Hover at the notch, click in the top bar.

**Recommendation: c.** The top bar is dense with tooltips and menus, so hover-open there would flicker; at the notch nothing else lives, and the notch apps people like are hover-first. A key (owned by #5) opens either.

### DI7. Motion: keep brand rule 53?

The Dynamic Island's feel comes from a springy grow. Rule 53 says fade + micro-blur, ≤320 ms, no bounce.
- **a)** Keep rule 53: the island grows with a plain ease-out and a fade, no overshoot.
- **b)** An exception for the island only: a soft spring with a slight overshoot.

**Recommendation: a.** "Things arrive, they don't perform" is what makes Moduo read calm; the shape change is the moment, the bounce isn't needed.

### DI8. Which Moduo-only things go in v1?

From §4 (pick any):
1. Next meeting with its context. 2. Focus with its context. 3. The shelf that files. 4. Agents at work. 5. Meeting follow-through. 6. Replies to what you're waiting on. 7. A call in progress. 9. Capture from anywhere (DI11).

**Recommendation: v1 = 1, 2, 3, 4. Next = 5, 6. 7 when Calls ships.** 1–4 run on data that exists today; 5 and 6 need new rules worth their own round. Outside the first users: 1 and 2 are for everyone; 4 mostly for developers.

### DI9. Tiles from Home in the island? (seam with #8)

- **a)** No tiles. The island holds live things, the shelf and capture.
- **b)** An optional "Today" pane in the open island, made of small widgets you pick (agenda, today's tasks, weather), drawn by #8's renderers at a new compact size.

**Recommendation: a for v1, b later.** Tiles turn the island into a second Home and dilute "what's happening now". I've asked #8 to consider a compact size so b stays cheap.

### DI10. Notifications: does the island show one-off events?

- **a)** Only ongoing or time-bound things. Mentions, new mail and bookings stay in the bell and OS notifications.
- **b)** Also brief peeks for one-off events, like an iPhone banner coming out of the island.

**Recommendation: a**, with two time-bound exceptions: the meeting countdown, and DI8-6's "Anna replied" if you pick it. The urgency ladder is the notifications design's (2026-10-21), not the island's.

### DI11. Capture from anywhere (desktop)?

A key that works while Moduo is in the background opens capture at the top centre of the screen. Optional autofill: it takes the front browser tab's link and selected text along (Things' "Quick Entry with Autofill"), and suggests links to the contact or project that link belongs to.
- **a)** Yes, with autofill (macOS asks for Automation permission the first time you use it).
- **b)** Yes, without autofill.
- **c)** Not now.

**Recommendation: a, autofill off until you turn it on.** Every task tool in the research has a global quick entry, and the link suggestion is Moduo-only. Outside the first users: students and developers want it as much. #5 owns the key.

### DI12. When the Moduo window is closed, does the desktop island keep running?

Moduo already stays in the menu bar when its window closes (TV-D12).
- **a)** Yes: closing the window doesn't stop it.
- **b)** Only while the window is open.

**Recommendation: a.** The island is most useful exactly when Moduo isn't in front.

### DI13. On by default?

- **a)** On for everyone, showing only when something is live.
- **b)** Off, offered once at a natural moment (the first Focus session, or the first meeting with a video link).
- **c)** In-app capsule on (it replaces chips that are already there); desktop island offered once, as in b.

**Recommendation: c.** Something drawn over other apps should be invited, not imposed.

### DI14. What's it called?

One name per concept, app-wide; it shows in Settings and Help.
- **a)** Island
- **b)** Now
- **c)** Dock
- **d)** Live

**Recommendation: a, Island.** It describes the shape and people know it from the iPhone. "Now" collides with Focus's Now card, "Dock" with the macOS Dock, and "Live" reads like streaming.

### DI15. With more than one display, where does the desktop island show?

- **a)** On the screen you're working on (the one with the pointer or the front window), following you.
- **b)** On the main display only.
- **c)** Your choice in Settings, default a.

**Recommendation: c.** Notch apps that pin to one screen get "lost" on external-display setups; following you is the better default, and some people want it fixed.

### DI16. Peeks: when does it show something without being asked?

A peek is the island opening a little on its own (the meeting countdown, "Anna replied"). Poffle lets you set each source to Off, Briefly or While active.
- **a)** Poffle's model: per source (meeting, Focus, agents, replies) Off, Briefly (a few seconds) or While active, plus how early the meeting heads-up comes (default 5 minutes). All in Settings.
- **b)** One fixed rule: only the meeting heads-up peeks, 5 minutes before; nothing else ever opens by itself.
- **c)** No peeks: it only changes its at-rest content, never opens by itself.

**Recommendation: a, with quiet defaults:** meeting While active from 5 minutes before, agents Briefly only when one needs you, everything else Off. Peeks never show while Do not disturb is on (the status menu already has it). It's the customization pattern you already value, and the defaults keep it calm.

### DI17. Hide it while you share your screen?

An island over other apps shows client names, meeting titles and agent work. On a call where you share your screen, that's visible to the client.
- **a)** Hide the desktop island from screen sharing and recordings automatically (macOS lets a window opt out of capture; how reliably current macOS screen-sharing tools honour that is a spike item).
- **b)** Keep it visible; offer a Settings switch.
- **c)** Hide it entirely while a call is on.

**Recommendation: a.** Moduo's first users are agencies who share screens with clients all day; leaking another client's name is the kind of mistake that loses trust. If the spike shows macOS doesn't honour it, fall back to c.

## 6. Technical decisions I'm taking (agent's choices, for Mike)

Each: decision · why · rejected. Confirmed for building only after the calls land.

> **Stale after DI2 (2026-11-29):** the notch host is gone. The same `tauri-nspanel` panel still carries the **edge rail** (non-activating, every Space, over full-screen apps, mouse tracking for hover), so most of this holds; the notch geometry, "level above the menu bar" and the top-centre pill don't. The **menu bar** host is the existing tray icon with a title (the first live slot) and a popover window anchored under it. "The top-bar capsule" below now reads "the bottom-bar island" if DI3.1 is a. Rewritten after DI3.

- **One content model, many hosts.** Modules register "live activity" providers (id, priority, at-rest view, open view, actions); the top-bar capsule and the desktop island both draw from it. · Avoids two diverging islands. · Rejected: each host built bespoke.
- **Desktop island = a second Tauri webview turned into a native panel with `tauri-nspanel` v2.1** (non-activating, transparent, joins every Space and full-screen apps, level above the menu bar, shown with `panel.show()` and never `set_focus()`, sized to its visible shape so it never swallows clicks or covers menu-bar items). It loads a small entry file of the same app (not a route). · Same React components and tokens as the app; stock Tauri windows steal focus and can't draw over full-screen apps (tauri#9557, #9065, #14102). · Rejected: a native SwiftUI island (a second UI stack to keep in sync with the design system).
- **Hover comes from native mouse tracking**, forwarded to the webview, because WKWebView sees no hover while the panel isn't key (tauri#11386). A short open delay and ignoring pointer paths heading to another display guard against accidental opens (boring.notch #427). · Rejected: making the panel key on every hover (steals typing focus from the app you're in).
- **Screen changes** (plugging a display, notch vs no notch) are observed natively and re-place the panel. · Tauri has no event for it (#8405).
- **Talking between the two windows** through Tauri events, with the main window's engines (the Focus time engine, Soundspace) as the source of truth. · Engines already live in the main webview. · Rejected: a second copy of each engine in the island window.
- **Drops on the island** through the webview's own HTML drop events (the island window keeps `dragDropEnabled: false`, like `main`). · That's how the main window already receives files, and it carries text and links too. · Rejected: Tauri's native drop handler (paths only). **Unverified:** whether drops reach an unfocused, non-activating panel; the spike tests both paths first.
- **Capabilities** get a second window label for the island, with only what it needs. · Least privilege. · Rejected: widening `default.json` to every window.
- **Web:** the in-app capsule only. · Browsers can't draw over other apps; Document Picture-in-Picture works only in Chromium and is a later option. · Rejected: a web pop-out in v1.

Feasibility details and the spike list are in research/field.md.

## 7. Seams with the other mini-projects

- **#8 Home widgets:** they answered: Small 1×1 and Medium 2×1 are the compact sizes, and the dock may reuse their renderers (their H1 c, H13 a). Home keeps page dots and Edit in the bottom bar's corners; the island takes the centre between them (frame 5).
- **#5 cmd+K / cmd+N:** reserve two rebindable entries: open the island, and system-wide quick capture (DI11). **New (DI3.1–DI3.3):** if Maciej takes the split, the Search and New buttons move to the top bar's right side; #5's call 17 then reads "the top bar's Search and New", and Quick capture has no room for a button (their call 4).
- **#1 Settings:** two desktop hosts with their own settings (menu bar on by default, edge rail opt-in, both can run at once), plus which live things show, peeks (DI16) and hiding from screen sharing (DI17). No cog inside the island.
- **#6 Themes:** the in-app island uses `--card` and `--border`, no new tokens. The edge rail and menu-bar popover sit over other apps; whether they follow the Moduo theme or stay dark is a later question.
- **#7 Nav layout:** if DI3.1 is a, the live chips leave the top bar for the bottom bar's island in both layouts (their call 5, option c), and Search and New need a place in the side rail (their call 3 c already sketches a Create button there).

## 8. What happens next

1. Maciej answers DI3.1–DI3.7.
2. Round 3: DI4 and DI5 reworded for the bottom bar, DI6–DI17 reworded for the menu bar and edge rail, and DI8 (which tools) with the tool list drawn in the island, the menu bar and the rail.
3. Then prototypes of the chosen shape with every state (idle, live, open, dropping, capture, offline, the 1024 px minimum, an external display), on the real shell.
3. A short spike on the desktop host (second window over full-screen apps, hover without focus, drops) before the spec commits to it.
4. Spec and blocks.
