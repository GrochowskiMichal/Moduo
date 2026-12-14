# Chat: where it stands (recon, 2026-12-07, origin/develop 5f1cdf001)

Condensed from the recon agent's report (read-only run). Security details left out on purpose.

## Where things live
- `specs/chat-v2.md` deleted 2026-11-26 (c2d4ad995) → `git show c2d4ad995^:specs/chat-v2.md`. `specs/BUILD_ORDER.md` and `docs/ROADMAP.md` deleted the same day ("the Moduo queue is the plan"). `docs/testing/chat-v2/*` deleted 2026-10-27 (0365de526); its ~430 manual boxes were never ticked.
- Chat UI work since October is on **develop only**. Live capsules (LC-1…4) and TH-3…TH-7 are on **origin/maciej only**. Mike's ANW (D.I.) is on develop, not maciej.
- Plans: dock-island + `specs/live-capsules.md` (maciej), command bar (`t/maciej/command-bar-replan`), home widgets (`t/maciej/home-widgets-plan`), Mail v4 (local `t/maciej/mail-v4`).
- Chat gotchas are path rules: `.claude/rules/chat-ui.md` (expires 2027-01-31), `.claude/rules/supabase-chat-sql.md`.

## Spec vs reality
Shipped: CV-0…CV-23 (CV-23 on prod 2026-10-17). Records `docs/build/chat-v2/CV-23.md` and `.design/chat-v2/REPLAN.md:3` still say CV-23 open (stale).

Not built:
- Calls/huddles (§18): only empty seams (`shell/conversation-toolbar.tsx:44,115`, `shell/chat-sidebar.tsx:116`). Calls re-plan never ran (`.design/chat-v2/calls-replan-prompt.md`).
- "Make a note" from a message (waits on a Notes op; `e2e/tests/chat-tidy.spec.ts:138` skipped). "Move to a task's comments".
- "Any emoji" on the hover toolbar: `onAnyEmoji` exists in `stream/message-actions.tsx:47,241` but nothing passes it.
- Files in chain replies (`panel/chain-item.tsx`). Statuses in the @ picker (`spine/ui/mention-picker.tsx`).
- Windows taskbar badge; desktop notification click while app focused (needs Rust).
- `plan_grant_effective_tier` (MOD-471).
- Out of scope by spec: guests, help desk, scheduled send, mobile, cross-workspace news.

Built differently:
- ⌘K uses app-wide `search_all` (GS-6); Chat's own Search view stays; filter chips / Tab-to-filter not built.
- Bottom bar: on maciej (LC-3) Search and New moved to the top bar; Chat's mode rows share the centre with Live capsules.
- PDFs as a document card (open call). Chat files absent from Settings → Storage (open call).
- Shortcut sheet lists only bound keys; some §16 rows missing.
- CV21-1…5 (agent keys) are open calls (`docs/decisions/chat.md:24–60`).

Deferred follow-ups (from build records): Catch up count rules (header/"N left" include quiet and Nothing items; `chat__reopen` keeps `later_until`; bell excerpt shows a raw date); CV-12 badge dip / second click on chain notice; CV-14 no ⇧D or full menu in the chain panel; CV-16 Undo "too late" race; CV-18 `notice__gate` up to 3× per recipient, "N held" polling, `isQuietNow` unused; CV-19 match highlights, find bar onto `Input`, DM hits named "Direct message"; CV-20 orphan emoji purge; CV-21 key-post links; CV-8 role change needs reload, "Today" separator overlapping the start block; CV-10-fix ❓ `@conversation` in notes/tasks.

## Changes since 2026-10-17 (34 commits on features/chat)
- Platform/store: shared sync kernel; sign-out keeps waiting sends; TanStack Hotkeys registry (TS-6); lost-answer sends deleted server-side; edits queued behind sends; flag-hidden modules vanish (SF-8); OTA bundles wait while a draft is unsent.
- Catch up Done / Mark all read bound to what the person saw (19e2ca417).
- **D.I./ANW (develop, Mike):** a "D.I." channel per ANW workspace (`chat_channels.anw_room`, hidden while ANW is off), typed messages `di_act` (ASK, ANSWER, INFORM, PROPOSE, OBJECT, AGREE, COMMIT, REVIEW, HANDOFF, OPEN) with a tag in `stream/rows.tsx`, question/approval cards (`features/anw/*`), `moduo://di/<id>` mentions, "D.I. <Person>" attribution, quiet by default, folds wrapped threads. Changes chat's assumptions: agent traffic, new message kinds, a non-person mention.
- **Live capsules (maciej):** top bar right group = New, Search, Report a bug, bell, you; bottom-bar centre holds capsules (Offline, Meeting, Focus, Agents, Soundspace); toasts sit above the bar's centre (affects chat Undo toasts). Replies/wrap-up/mention capsules dropped from v1; a call capsule waits for Calls.
- **Themes (TH-1/2 develop, TH-3…7 maciej):** Dark default, Black/Dark/Light surfaces, tints, accents, contrast, desktop zoom. Open: Switch off-track nearly invisible (hits chat channel settings). Light mode now in scope.
- **Nav layout (#1084):** Slack-like rail dropped; no left-panel header row. No chat effect.
- **Command bar plan (unanswered):** ⌘N "new here", module search scope, ⌘1–3 vs tab numbers (Chat ⌘7), Snooze key H (Chat) vs S (Mail), `/` meaning, retiring Quick capture, Message→Channel pair.
- **Home widgets plan:** Catch up widget stays; Waiting on / For me / Client hub would read chat; "perhaps a one-line chat reply" in widgets.
- **Mail v4:** "Discuss in chat" (⇧D) posts through chat `send` with an `email_thread` reference card; bottom-bar rule adopts Chat's model; shared shell (`bottom-bar-mode.ts`, `feature-panels-shell.tsx`, `right-panel.tsx`) changes need a chat regression check when it lands.
- **Native:** Chat is 8th in the native port order; no chat spec.
- **Calls:** huddles first (audio + screen share from channel/DM), vendor LiveKit/Daily class, guest links later; nothing built.
- **Direction 2026-10-21:** first user = small agencies; clients aren't members and never chat (shared client page instead). Brief: chat "compete with Slack on features; the edge is that the conversation knows the work"; Duo and Team only; chat is the "deliberate real-time exception" to quiet notifications.

## Open decisions touching chat
Calls re-plan (before beta?); CV21-1…5; CV-9 PDF card and Storage; CV-10-fix `@conversation`; command-bar calls 2, 3, 6, 8, 10, 22; Switch track contrast; Live capsules ❓s; Home H4/H7; Notes "Make a note" (N19).

## Dogfood board rows (2026-12-01 audit) about chat
MEET-0a…10 (MOD-176…187: Calls re-plan decision) · MOD-471 grant tier · MOD-415 downgrade check · MOD-291 axe on Chat · MOD-408 error boundary on the Chat route · MOD-52 "showing N of M" in Chat · MOD-585 (security, low) · MOD-243 cut Postgres Changes load (chat_catchup bound twice) · MOD-244 Broadcast from DB · MOD-226 in-memory collections (paused) · MOD-37 notifications plan · MOD-102/318/332/396 browser push (VAPID) · MOD-350 alert dismissal · MOD-338 keyed MCP round trip · MOD-45 offline state · MOD-490 min_build · MOD-380 (security, low) · MOD-394 toasts. ANW rows landing in chat pending v1.9.2: MOD-757, 758, 760, 764, 768.

## Inventory (`apps/app/src/features/chat`, ~37k lines with tests)
root (model, mappers, realtime, chains, decisions, linking, search, export…) ~5.7k · `store/` 5.9k (`store.ts` 2,457) · `shell/` 4.3k (`chat-screen.tsx` 1,970) · `markup-v2/` 4.0k · `stream/` 2.9k (`message-stream.tsx` 1,088) · `composer/` 2.7k (`chat-composer.tsx` 894) · `files/` 2.3k · `catchup/` 2.1k · `panel/` 2.1k · `emoji/` 1.6k · `dialogs/` 1.3k · `find/` 1.2k. Runtime `lib/runtime.chat.supabase.ts` (969). Server: 37 chat migrations (~21k lines), 28 SQL test files, MCP `modules/chat.ts`, 15 e2e specs.
