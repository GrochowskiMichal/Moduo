# Field research: side docks, notch islands, floating HUDs (2026-11-29)

Research lane for [REPLAN.md](../REPLAN.md). Written by a research subagent; the lead re-checked poffle.app's homepage, `tauri-nspanel` v2.1 (mouse tracking, collection behaviour), and Moduo's locked Tauri version (2.12.4). Claims marked "unverified" were not confirmed at the source.

## 1. Poffle (poffle.app), the named inspiration

- **What:** Mac-only utility, "Your tools. At the edge.", "A little rail for the things you do all day". Each tool is a "Pofflet". v2.5.2. macOS 26+, Apple silicon. Summaries need Apple Intelligence. (https://poffle.app)
- **Where:** a vertical dark rail on the **right edge** of the screen, roughly centred; not a notch app. The promo image shows a black capsule whose corners flare into the bezel with concave fillets, the Dynamic Island's trick applied to the edge. Pin it: "Drag the rail left to pin it open. Drag again to unpin and hide it." Multiple displays, full-screen Spaces, and choosing the edge: not stated.
- **States** (from the demo's clip names, https://poffle.app/film-timeline.js): hidden → rail (icon column) → peek (a small card that slides out on its own, ~3 s) → expanded Pofflet panel. Transitions ~0.9 s. How the rail is summoned (edge hover, click, key) isn't stated; some tools have their own keys.
- **Peeks:** per source Off / Briefly (2–15 s) / While active. Meeting heads-up 1–30 min before the next timed event (skips all-day, cancelled, declined). Optional chime; trackpad haptics per gesture. Reminders peek when due. (https://poffle.app/blog/calendar-meeting-countdown-mac/)
- **Pofflets:** Agenda (read-only day, join link), meeting countdown, voice capture with local transcription, Now Playing with an artwork-coloured spectrum, clipboard history (search, paste into previous app via Accessibility, favourites), File Tray (references to files, ⌘-click multi-select, drag a group out), Reminders (action items → Apple Reminders linked back to the meeting).
- **Meetings:** offers to record when a call starts (mic and system audio), live transcript, "mark a moment"; afterwards a speaker/topic map, decisions and action items, Q&A over past meetings with citations. "Next week's meeting starts with what's still open."
- **Suggestions:** inline autocomplete at the caret in any app (local model), from meeting decisions and the last 10 minutes of screen text; a Memory view to forget things.
- **Customization:** pick and order Pofflets; peek behaviour; sounds and haptics; speech models.
- **Privacy:** all local. **Price:** $25 one-time (Black Friday $15), 2 Macs, 7-day card trial.
- **Reviews:** none independent found (no Reddit, Product Hunt or press). No public changelog.

**For Moduo:** the closest analogue. Worth taking: the edge rail that works on any display, user-ordered tools, automatic timed peeks with a per-source policy, pin-by-dragging, and the meeting loop. Not for Moduo: clipboard history, system media, local transcription and caret suggestions (fail own/connect/skip, or need a built-in model).

## 2. Notch apps

- **boring.notch** (GPL-3.0, ~11.5k stars, Swift/SwiftUI, macOS 14+, not notarized; https://github.com/TheBoredTeam/boring.notch). Hover over the notch to expand. Music with visualiser, calendar, reminders, camera mirror, charging, gestures, file Shelf with AirDrop, HUD replacements. Window: `NSPanel` at `.mainMenu + 3`, `[.fullScreenAuxiliary, .stationary, .canJoinAllSpaces, .ignoresCycle]`, non-activating, never key; 185-pt pill without a notch. Pain: opens by accident when the pointer crosses the notch toward a display placed above (issue #427).
- **NotchNook** (https://lo.cafe/notchnook): music with lyrics; next meeting with Join for Meet/Zoom/Teams/Webex; tray, clipboard, Pockets, AirDrop, converter; Pomodoro and to-dos (Pro), notes, timers, Shortcuts, Live Activities; approving Claude Code / Codex actions; WhatsApp quick reply (Nov 2026). "Always open on hover" is a setting. Live Activities "pop in with a light bounce"; a side bubble breaks off the notch and slides back. Drag files toward the top of the screen to land them in the Tray; shake while dragging to open a Pocket. Works with or without a notch and on external displays. $19 lifetime / $3 a month.
- **Alcove** (https://tryalcove.com, $12.99, macOS 15+): transitions, notifications, Live Activities, swipe gestures, HUDs, lock-screen widgets. Works without a notch (Lifehacker). "Show on all displays" setting: unverified.
- **DynamicLake** (https://www.dynamiclake.com/): notifications, drag and drop, converter, calls, AirDrop, timer, schedule, weather. Non-notch and external displays: marketing claim only.
- **MediaMate** (HUD replacement), **TopNotch** (hides the notch): snippets only.
- **Pattern:** every app that supports non-notch screens draws a synthetic pill at top centre (NotchDrop 150×28, boring.notch 185 pt).
- **Common failures:** the island covers menu-bar items under the notch; accidental hover-opens.

## 3. Floating docks, HUDs, quick entry

- **Global capture:** Things Quick Entry (⌃Space; ⌃⌥Space Autofill adds the current Safari page, Mail message or Finder file; Esc discards, ⌘Return saves; https://culturedcode.com/things/support/articles/2249437/). Sunsama Global Add Task (⌘⇧A, inline tokens, Enter returns you to the previous app). Akiflow command bar (⌘E, tokens, natural dates, offers Join first when a meeting is near, captures the clipboard). Todoist ⌥Space. Motion ⌥Space (system-wide unverified).
- **Menu-bar next thing:** Notion Calendar (next event in the title, global keys to show it and to join the next meeting), Amie (⌘⇧J joins the next call), Motion (next event or task, today popover), Sunsama and Akiflow today lists, Fantastical Mini Window (⌃⌥Space; drag off the menu bar to float, re-attach, "Keep Mini Window in Front").
- **Always-on-top HUDs:** Sunsama Focus Bar (task + timer, complete and next, draggable, ⌘⇧F toggles, ⌘⇧Space start/stop system-wide). Akiflow Focus Timer. Session Mini Player (built because crowded menu bars hid its icon). Flow mini window (all Spaces, over full-screen apps since 5.1). Raycast Notes (hotkey floating note; Esc hands focus back instead of closing).
- **Other:** Little Arc (Arc stops working 22 Dec 2026). Linear quick-create is in-app only. Spark detaches composer and threads into windows.

## 4. Apple Live Activities and the Dynamic Island (HIG)

Source: https://developer.apple.com/design/human-interface-guidelines/live-activities
- **Compact** (one activity): leading + trailing, reading as one piece of information. **Minimal** (several, up to three): one attached, others as detached circles, still showing live data. **Expanded:** the same layout, larger.
- **Qualifies:** a defined start and end (up to ~8 h); glanceable essentials; tap deep-links to the exact spot; one simple control preferred.
- **Updates:** only when content changes; never also push a notification for the same update; prefer one rotating activity over many; end immediately; animations ≤2 s, moving existing elements into place.
- **Visual:** opaque black background, concentric margins, medium-weight text; don't draw attention to the island from elsewhere.
- **Mac:** iPhone Live Activities appear in a paired Mac's menu bar and open iPhone Mirroring. ~~No public API for a Mac app to post its own.~~ **Corrected 2026-11-30:** ActivityKit now lists "macOS 27.3+ Beta" (https://developer.apple.com/documentation/ActivityKit); see §8.

## 5. Tauri v2 feasibility (macOS)

- **Stock windows aren't enough.** `alwaysOnTop` is the floating level; `visibleOnAllWorkspaces` lacks `FullScreenAuxiliary` (tauri#9557); `focus:false` / `focusable:false` still steal focus (#9065, #14102); `set_focus()` activates the whole app.
- **Transparency:** since Tauri 2.12.1 the private calls apply without the `macOSPrivateApi` flag (PR #16166, verified). Moduo locks 2.12.4. Notarized Developer ID distribution (Moduo's path) is fine; App Store unconfirmed.
- **`tauri-nspanel`** (https://github.com/ahkohd/tauri-nspanel, v2.1, crate 2.1.1, Apache-2.0, one maintainer; used by Cap, screenpipe): non-activating panels, `can_join_all_spaces`, `stationary`, `full_screen_auxiliary`, `ignores_cycle`, custom levels, an always-active tracking area sending mouse enter/exit/move to Rust. Known issue: hiding a panel over a full-screen app can jump to the desktop (#68).
- **Notch geometry:** `NSScreen.safeAreaInsets.top > 0` means a notch; its width = screen width − `auxiliaryTopLeftArea` − `auxiliaryTopRightArea`; level above `.mainMenu`; external displays get a pill.
- **Hover is the biggest trap:** WKWebView tracks the mouse only while its window is key, so CSS `:hover` does nothing in a non-key panel (tauri#11386). Use nspanel's tracking area forwarded to JS, make the panel key on enter, or poll the cursor (cua-spaces polls every 40 ms; FSL-licensed, reference only).
- **Click-through:** transparent pixels still take clicks (#6164 won't fix); size the window to the visible shape or toggle ignore-cursor-events.
- **Displays:** no Tauri event for screen changes (#8405); observe `NSApplicationDidChangeScreenParametersNotification`.
- **Drops:** whether drops reach a non-key, non-activating panel is **unverified**: spike first.
- **Cost:** each webview is its own WebContent process (anecdotally ~20–30 MB); keep the island's bundle small.
- **Web:** Document Picture-in-Picture in Chrome/Edge 116+ and Firefox 151+, not Safari, not WKWebView. Always on top, one per tab, needs a click, can't be positioned, closes with its tab.

## 6. Patterns worth stealing

1. Edge rail of user-ordered tools with a bezel fillet; works on every display (Poffle).
2. Hidden → peek → rail → expanded; peeks arrive on their own, expanding is yours (Poffle).
3. Per-source peek policy Off / Briefly / While active, and a meeting lead time (Poffle).
4. Pin by dragging inward, unpin the same way (Poffle).
5. One meeting loop: countdown → join → notes → action items → next meeting opens with what's still open (Poffle; Moduo has every piece).
6. Compact reads as one piece of information; expanded is the same layout, larger (HIG).
7. Glanceable, finite, deep-linked; one rotating activity rather than many (HIG).
8. One primary control per activity (HIG; Sunsama Focus Bar).
9. Drop on the surface to stage files; shake to open a Pocket (NotchNook; Poffle's tray).
10. A global "join next meeting" key; Join first when a meeting is near (Notion Calendar, Amie, Akiflow).
11. Quick entry with tokens and natural dates; Enter returns you to the previous app; Autofill carries the current page (Things, Sunsama, Akiflow).
12. Start docked, drag off to float, re-attach, pin on top (Fantastical Mini Window).
13. An always-on-top mini HUD as the fallback for crowded menu bars (Session, Flow).
14. Hover delay, ignore pointer paths heading to another display, never cover menu-bar items (boring.notch #427, notch bug reports).
15. On screens without a notch, a pill at top centre, or an edge rail instead (NotchDrop, boring.notch; Poffle sidesteps it).

## 7. Round 4 addendum: what menu-bar and side-dock tools offer (2026-11-29)

Searched to widen DI18; excerpts from comparison pages, not re-checked at each vendor.
- **Menu-bar calendars:** Itsycal (free, month grid, events underneath), Dato (next event in the menu bar, world clocks, join the next call or create an event with a global shortcut, full-screen alert when a meeting starts), MeetingBar (one-click join), Fantastical (menu-bar window, scheduling links, time zones), Notion Calendar (join from the menu bar, scheduling links), NotchOwl (next meeting in the notch, shows Calendly or Cal.com bookings, today's tasks next to events). Sources: https://www.notchowl.com/blog/fantastical-alternatives, https://notchy.dev/blog/best-mac-menu-bar-calendar-apps/
- **Raycast's built-ins:** Notes, Focus, Clipboard History, Snippets, Quicklinks, Calculator, Calendar, timers (https://akiflow.com/blog/best-productivity-apps-mac).
- **Akiflow's menu bar:** the current time block and ongoing tasks; users ask to scroll ongoing tasks and pick what it shows (product.akiflow.com feedback board).
- **From §2–3:** NotchNook's quick reply and its approving Claude Code actions; Sunsama's Focus Bar; Poffle's tools.

**Screened for Moduo** (own / connect / skip): Waiting on, Mentions with quick reply, Agents, Booking, Pinned and Mail follow-ups pass (REPLAN DI18.1). Clipboard, snippets, calculator, media and weather link to nothing in Moduo. World clocks for the people you meet need a contact time zone, which Moduo doesn't store (teammates have `user_preferences.time_zone`).

## 8. Round 6 addendum: the island on the edge (2026-11-30)

Read by the lead in Chrome and at the sources.
- **Poffle's demo, watched step by step** (https://poffle.app): hidden, it's a ~6 px black bar on the right edge, ~130 px tall. The rail is a black column of five tool icons with concave curves where it meets the bezel; pinning shows a rubber-band bulge while you drag. Opening a tool widens the same black shape leftwards into a large panel (agenda with a week strip, "Next up", a schedule), sliding the content in from the edge; closing slides it back out. The meeting countdown is a small black blob grown from the edge with a ring and "09:58" inside. Light, quick motion; no blur visible.
- **macOS 27.3 beta (3 Nov 2026), release expected December:** Live Activities start on the Mac itself (Music, Clock, Voice Memos, screen recording) and third-party Mac apps can post their own with ActivityKit + WidgetKit. One `ActivityConfiguration` holds a menu-bar view and the Dynamic Island regions (expanded, compact, minimal); buttons run App Intents. Every Apple silicon Mac shows them in the menu bar; the touchscreen MacBook Pro (announced 28 Oct 2026) shows them in its Dynamic Island. Sources: https://www.ithinkdiff.com/macos-27-3-live-activities-menu-bar/, https://appleinsider.com/articles/26/11/04/macos-273-brings-live-activities-to-all-supported-macs, Apple's ActivityKit page (beta label). Beta behaviour; may change.
- **iPhone Duo:** its Dynamic Island sits on the outer right edge (Apple Support, "View Live Activities in the Dynamic Island"); the iPhone 18 Pro shows up to three Live Activities at once; touch and hold expands, a swipe collapses, a tap switches. Reviewers noted the side island sits "off to the side and out of the way of content". Apple's own precedent for an island on a side edge.
- **For Moduo:** the island on the edge is Poffle's shape plus Apple's live behaviour: cells for what's live, peeks that grow out of the shape, opening in place. Mac Live Activities are a separate, Apple-drawn surface (DI29), not a replacement for the island: they live at the top of the screen and need a Swift extension.
