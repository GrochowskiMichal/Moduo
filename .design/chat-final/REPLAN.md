# Chat — the final pass (re-plan, 2026-12-08)

> **Built and shipped (2026-12-08):** every block except the Calls re-plan (call 20) is built on `t/maciej/chat-final` (A, B, C, D fix batches; CF-1…CF-12; Forward, Copy text, link previews, scheduled send, Make a note, search filters, Details and Channel settings, New message and New channel, sidebar row actions, Catch up bar, keys). **On prod:** `20261208200000_chat_final_fixes` and `20261208201000`…`206000` (cf6 counts, cf9 calls, forward, link previews, scheduled send, make a note), each rehearsed on a fresh prod snapshot with read-only checks first; Edge Function `chat-link-preview`. **Not yet:** the app (PR into `maciej`, then `develop`, then Mike's `deploy-prod` and a desktop release); `email-worker` redeploy for the "#"-free waiting email (deploy from a branch that has TX-8/TX-9a). Version note: batch C moved from 20261208120000 to 20261208200000 on prod (develop's waitlist migration owns 120000).
>
> **Decided 2026-12-08:** Maciej answered **all 34 calls as recommended** (calls 17, 18, 19 = not now). `SPEC.md` is now the final Chat spec; its markers read "Decided (call N)". Next: land FX-A/B/D into `maciej`, ship FX-C as a small release train, build CF-1…CF-12, then the Calls re-plan (call 20).
>
> **Status (re-entry):** Overnight audit done 2026-12-08: live walk of every Chat surface on a seeded 5-person workspace, two code-level bug hunts (UI; data and server), market and community research, a recon of what changed around Chat since v2 shipped, and an extraction of every call you already made (`research/ratified-calls.md`). Three fix batches built on branches (A: UI, B: client data, C: server and speed; nothing on prod, nothing merged). **Waiting on you:** calls 1–34 below. When they're answered, `SPEC.md` becomes the final Chat spec and the blocks in §5 get built in order (Calls is its own re-plan).
>
> **See the calls:** `prototypes/round-6.html` draws calls 1–14 with the recommended variant first. Serve the folder (`python3 -m http.server` in `.design/chat-final/prototypes`) and open `round-6.html?frame=N&v=key`; keys 1–9 switch frames, V cycles variants.
>
> Files: `research/live-audit.md` (what I saw), `research/bugs-ui.md`, `research/bugs-data.md`, `research/market-and-patterns.md`, `research/community.md`, `research/state-recon.md`, `research/ratified-calls.md`, `SPEC.md` (the consolidated spec with this pass's proposals marked).

## 1. The short version

Chat's model is right and mostly yours: Slack-calm rows, replies in the stream with "N replies" and Wrap up, Catch up as one list of what's addressed to you, decisions, linked channels, quiet notifications. What makes it feel worse than Slack or Discord isn't the model. It's about forty craft defects and a handful of missing everyday tools:

- **Things that look broken** (all verified, most already fixed on branch A): the `@`/`#`/`/` menu floating ~280 px above the caret; the hover time overlapping text on grouped rows; the sticky day label with text showing through it; the reply panel dropping files, reactions and Retry and never scrolling to the newest reply; the placeholder running under icons; Send staying grey for a picture-only message; the toolbar showing on the wrong row; jumping to a message that's already loaded doing nothing; a "New" divider appearing above messages that arrive while you watch.
- **Things that quietly lose or hide data** (branch B and C): a long message can go blank on your screen when someone reacts to it; the New pill sits above an already-read message on a new device; messages queued offline turn into "Not sent" when you reconnect; drafts and read marks are lost if you close the tab within a second; Catch up's Done can't clear an item whose last message was deleted; unread counts read every message ever posted on every refresh.
- **Missing everyday tools** that Slack and Discord users reach for: link previews, any-emoji reactions (you approved this, it was never wired), copy text, forward, scheduled send, search filters, sidebar row actions, a quick DM start, and calls (you want huddles; nothing is built).

Nothing here asks you to undo a decision. Where research disagrees with a call you made (row tint for mentions, Slack-style threads, 14 px text), your call stands and I say so in §6.

## 2. How Chat stands today

- **Shipped:** CV-0…CV-23 (Oct 16–17). Since then: Chat moved onto the shared sync kernel, keys moved to the hotkey registry, Catch up Done is bound to what you saw, and Mike added the D.I. channel and typed agent messages (develop only).
- **Around it (your other agents' work):**
  - **Live capsules (maciej):** Search and New moved to the top bar; the bottom bar's centre now holds capsules, and Chat's Catch up row and selection row share it; toasts (Chat's "Deleted, Undo" and "Sent to…, Undo") sit above the bar's centre. No conflict, but Chat's mode rows need a look once LC lands on develop.
  - **Themes (TH-3…7, maciej):** Dark default, Light in scope. The Switch's off-track is nearly invisible, which hits Chat's channel settings directly.
  - **Mail v4 (your branch):** "Discuss in chat" (⇧D in Mail) posts through Chat's send with an email-thread card, and three shared shell files change (`bottom-bar-mode.ts`, `feature-panels-shell.tsx`, `right-panel.tsx`). Chat's Catch up mode row, selection row and right panel all use them, so Chat needs a regression pass when Mail v4 lands. The bottom-bar rule Mail adopts is Chat's own (mode only for queues and selections), so the direction agrees.
  - **Command bar plan (unanswered):** ⌘N "new here", search scope, ⌘7 for Chat, Snooze key H (Chat) vs S (Mail). Call 27 below picks Chat's side so the two plans line up.
  - **Native:** Chat is 8th in the port order; nothing here blocks it.
- **Not built from the v2 spec:** huddles (only empty slots), "Make a note" from a message, files in chain replies, statuses in the `@` picker, any-emoji on hover, search filter chips, the Windows badge, a click on a desktop notice while the app is in front.
- **Process gaps:** the ~430 manual test boxes from v2 were never ticked; there's no error boundary around Chat (MOD-408), no accessibility run (MOD-291), and browser push isn't switched on in production (MOD-102, your secrets step).
- **Setup trap found tonight:** the shared local stack was 35 migrations behind develop, which leaves Chat on an endless skeleton. Applied on top (no reset).

## 3. Bugs (verified), and where each stands

IDs: L = seen live, U = UI hunt, D = data hunt. Full detail with file:line in `research/`.

| # | What you'd notice | Batch |
|---|---|---|
| L1/U7 | `@`, `#`, `/` menu floats far above the caret | A |
| U2 | Hover time on grouped rows overlaps the text (12-hour clocks) | A (call 2) |
| L2/U16 | Stuck day label shows text through and above it | A (call 4) |
| U4 | Reply panel: no files, dead reactions, dead Retry/Delete | A |
| U5 | Reply panel never scrolls to the newest reply | A |
| L3/U14 | Composer placeholder misaligned; runs under icons in narrow panels | A |
| U15 | Send grey for a files-only message | A |
| U10 | ⋯ → Reply leaves focus on the ⋯ button | A |
| U13 | Toolbar on the wrong row, or two toolbars | A |
| U1 | Jumping to a loaded message (search, notices, pins) does nothing | A |
| U12 | Right-click blocks spellcheck in the edit box and "Copy link" on links | A |
| L4 | Middle dots in Chat's UI copy (against your rule) | A |
| — | Any-emoji on hover approved (CH29b) but never wired | A |
| D1 | Long message goes blank after a reaction or reply arrives live | B |
| D2 | New pill above an already-read message on a new device or after sign-out | B |
| D3 | Offline-queued messages turn into "Not sent" on reconnect | B |
| D4 | Two tabs bring back old drafts | B |
| D5 | Draft and read mark lost if you close within ~1 s | B |
| D6 | Memory grows while Chat is closed (desktop left open for days) | B |
| D7 | Badge flickers as your own read mark echoes back | B |
| D8 | A conversation that failed to open offline stays empty after reconnect | B |
| D9 | Catch up Done can't clear an item whose last message was deleted | C |
| D10 | Mention in a channel you're not in: Catch up lists it, the counts say 0 | C |
| D11 | A message put off with Later is still emailed as waiting | C |
| D12 | Undo delete within 8 s loses the push | C |
| D13 | D.I. room counts ignore its quiet rule | C |
| D15–19 | Unread counts, people list, Catch up open, first sync read far too much (speed) | C |
| U3 | Messages with files jump in height when they open; sent pictures flicker | CF-1 |
| U6 | "New" divider above messages arriving while you watch | call 3 |
| U8 | Keyboard can't reach the reaction row in the ⋯ menu | CF-3 |
| U9 | Toolbar hidden for the top message (under the day label and fade) | CF-1 |
| U11 | An open ⋯ menu re-opens after scrolling away and back | CF-3 |
| U17 | Reply quotes pop in late for older originals | CF-2 |
| U18 | Pasting a copied web image pastes nothing | CF-1 |
| U19/U20 | Sent message snaps from grey; rare reorder on confirm | CF-1 |
| L11 | "Notifications are off in this browser" line under Catch up's header | call 9 |

## 4. What research says (short)

Market (`research/market-and-patterns.md`) and community (`research/community.md`) agree on a small set of things people judge chat by:

1. **Calm unread handling**: open at the first unread, a clear "New", Esc to mark read, a jump-to-unread pill. Moduo has most of it; the gaps are the live-arrival divider and Esc/next-unread keys.
2. **Tight grouping and a quiet hover toolbar**: Discord users revolted when grouping broke. Moduo's rhythm (24/6 px) is right; the hover time and toolbar placement are the visible defects.
3. **One inbox of what's yours**: Moduo's Catch up is already this, ahead of Slack's.
4. **Message → work**: one gesture to a task, note or event with a live backlink. Moduo has Task and Decision; Note waits on a Notes op (call 22).
5. **Link previews, any-emoji reactions, copy, forward, scheduled send, search filters**: expected basics. Moduo lacks all six.
6. **History that doesn't disappear** (Slack Free's 90-day view and 1-year deletion is the top grievance); **no AI forced on you, no training on your data**; **fast and light apps**. Moduo is already on the right side of all three; say so in the product.
7. **Huddles**: Slack's daily-use feature; Discord's voice rooms are the most praised thing it has.
8. **Agencies**: hard walls between clients and clients who won't install anything. Your direction (clients never chat; a shared client page) answers this differently, and I'm not re-proposing client channels. Mail v4's "Discuss in chat" is the right bridge: the client's email thread becomes something the team talks about in Chat.

## 5. Blocks (in build order once calls are answered)

- **FX-A UI fixes** (built, `t/maciej/chat-fixes-a`), **FX-B client data fixes** (built, `t/maciej/chat-fixes-b`): land into `maciej` after your screenshot check. **FX-C server fixes and speed** (built, `t/maciej/chat-fixes-c`): ships as a small release train with a rehearsal, only with your go-ahead (call 30).
- **CF-1 Rhythm and motion:** grouping window (call 1), hover time (2), live-arrival divider (3), sticky label (4), arrival motion (5), file placeholders that keep their size (U3), editing-row tint, a visible quote bar, kept spaces and indents, `www.` links, pasted web images.
- **CF-2 Replies:** one quote per run of replies to the same message (call 6), a wider chain panel with grouped replies and the full message menu (call 7), quotes for older originals.
- **CF-3 Reactions and the message menu:** add-reaction chip after reactions, a "frequently used" row in the picker, reacting by keyboard, Copy text, Forward to a conversation (call 10).
- **CF-4 Right panel:** Details shows About, Linked to, People, Pinned, Decisions; channel settings move to a "Channel settings" dialog (call 8).
- **CF-5 Starting conversations and the sidebar:** "New message" starts from a person search; "New channel" asks only for a name (call 11); sidebar row actions and collapsed sections that keep unread rows (call 12).
- **CF-6 Catch up polish:** a shorter key bar (call 9), the count rules deferred since CV-11.
- **CF-7 Link previews** (call 13).
- **CF-8 Scheduled send** (call 14).
- **CF-9 Search filters** (call 15).
- **CF-10 Keys:** Esc marks read and jumps to now, next unread conversation, edit-last on ↑ already exists (call 16).
- **CF-11 Make a note from a message** (call 22).
- **CF-12 Hardening:** error boundary, accessibility run and fixes, D.I. room counts on the client, the Windows badge and focused-click on desktop (call 23), regression pass with Live capsules and Mail v4's shell.
- **CALLS re-plan** (call 20): huddles v1, separately planned and built.

## 6. Decided earlier, unchanged on purpose

Research pulls the other way on these; your calls stand: replies in the stream with "N replies" (CH12, CH30d) rather than Slack threads; no tint on rows that mention you (CH28); 15 px text at every density (CH29a); day labels as Today, Yesterday, weekday, date (CH29c); the New pill centred on a hairline (CH29d); presence only inside Chat, green for reachable (CH9, CH28a); no read receipts (CH1); clients don't chat (direction 2026-10-21); AI only through MCP.

## 7. Calls for you

Each has my recommendation first. Answer by number; "all as recommended" is fine.

### Feel

**1. How long do messages from the same person stay grouped?** No call ever set this; the code already uses 5 minutes. *Rec: ratify 5 minutes*, and a new group always starts at a new day, after an event line, or with a reply. (a) 5 min (b) 10 min (c) never break while the same person keeps writing.

**2. The time on grouped rows (shown on hover).** In the narrow gutter "10:30 AM" can't fit. *Rec (a): "10:30" without AM/PM in the gutter* (Slack does this), full date and time on hover of the time. (b) keep AM/PM and let it hang left into the margin.

**3. The "New" divider for messages that arrive while you're watching.** Today a divider appears above the first message that arrives after you opened a read conversation, and stays until you leave; it also splits the author's group. *Rec (a): no divider for messages that land while you're at the bottom, and the divider clears when you send.* (b) keep as is (the spec's "never moves while open").

**4. The stuck day label while scrolling.** Built on branch A as a small backed pill (same centred text, card fill, hairline border) instead of the hairline strip that let text show through. *Rec: keep it.* (b) no sticky label at all.

**5. A little motion.** New messages appear instantly today and your own snap from grey to white. *Rec: a 120 ms fade-up for new messages and a fade from grey on confirm*, off under reduced motion. (b) none.

### Replies

**6. Several replies to one message in a row repeat the same quote line.** *Rec (a): show the quote on the first reply of a run only; later replies in the same run show a small "↳" link.* (b) keep a quote on every reply. Model unchanged (CH30d).

**7. The reply chain panel is ~300 px wide, so every message wraps 3–4 times.** *Rec (a): the right panel opens wider for a chain (about 420 px) and remembers a width you drag.* (b) open chains in the centre over the stream (like Discord's split view). Also in this block: replies by the same person group in the panel, and the panel gets the full ⋯ menu (⇧D, Remind, Move).

### Panels, starting, sidebar

**8. The right panel opens on Details, with channel settings (switches, Archive, Delete in red) always visible.** It's an agent default you skimmed. *Rec (a): Details keeps About, Linked to, People, Pinned, Decisions and "Your notifications"; channel settings move to a "Channel settings…" dialog for managers.* (b) open the panel on Reply chains instead. (c) keep as is.

**9. Catch up's key bar** has nine items ("Reply R, Done Space, Task T, Later H, Open ⏎, Go to conversation, More, 2 left, Esc"). *Rec (a): Reply, Done, Later, Open, More, and "2 left"; Task and Go to conversation move into More*; drop the "Notifications are off in this browser" line (the bell handles asking). (b) keep all.

**10. The message menu.** Missing: Copy text, Forward, any emoji. (v2 listed forwarding as out of scope; this reverses that.) *Rec (a): add Copy text and "Forward to…" (sends a quoted card of the message to another conversation, with a link back); any-emoji is already wired on branch A.* (b) Copy text only.

**11. Starting a conversation** is one seven-field form. *Rec (a): two entries. "New message" opens a person search (pick one or more people, you're in the DM). "New channel" asks only for a name and Private; topic, link, people and announcement live in Details afterwards.* In Chat, ⌘N means "New message" (call 27). (b) keep the form, collapse the optional fields.

**12. The sidebar.** *Rec (a): hover actions on rows (Mark read, Mute, Leave or Close DM); a collapsed section still shows unread rows and the open one; "Browse channels" as a quiet row under Channels instead of a hidden ⋯.* (b) only the collapsed-section fix.

### Gaps

**13. Previews of outside links** (deferred in CH26a, never discussed). *Rec (a): one compact card under the message for the first link (title, site, image), richer cards for Figma, Loom, YouTube, GitHub and Google Docs, video plays in place; the sender can remove the preview; no preview in a DM if the sender turned previews off.* Costs a small server fetcher (Mike). (b) not now.

**14. Scheduled send** (CH71 said later). Agencies write to clients and teammates across hours and time zones. *Rec (a): "Send later" on the send button (Tomorrow 9:00, Monday 9:00, Pick); scheduled messages show in the conversation as yours, grey, until they go.* (b) not now.

**15. Search filters.** Chat's Search already has a filter bar (From, In, Has a file, one date). *Rec (a): add a date range and typed `from:` `in:` `has:file` in the box, and bring the same filters to ⌘K's Messages results.* (b) leave as is.

**16. Keys people expect.** ⌥⇧↓ / ⌥⇧↑ (next or previous unread conversation) and ↑ to edit already work. *Rec (a): add Esc to mark the conversation read and jump to the newest, and ⌥-click on a message to mark unread from there.* (b) only Esc.

**17. Voice messages and clips.** *Rec (b): not now* (costly; huddles first). (a) yes.

**18. GIFs.** *Rec (b): not now* (custom emoji already carries team culture). (a) a GIF search in the `+` menu.

**19. Polls.** *Rec (b): not now*, reactions cover quick votes. (a) a simple poll card.

**20. Huddles.** You want them (CH76–78); nothing is built; MEET-0a…10 sit in Backlog. *Rec (a): run the Calls re-plan right after FX-A/B/C land, scoped to huddles v1 (audio and screen share, from a channel or DM, team only, vendor-hosted), replace MEET-0a…10 with its blocks.* (b) after the other Chat blocks.

**21. History.** *Rec (a): say it plainly in the product and pricing: Chat history is never limited or deleted on any paid plan*, because that's the most common reason people leave Slack's free plan. (b) say nothing.

**22. "Make a note" from a message** waits on a Notes operation. *Rec (a): build that small Notes operation inside this pass*, so message → task / note / decision is complete. (b) keep waiting on the Notes plan.

### Smaller calls left open from v2

**23. Desktop notices.** *Rec (a): clicking a notice while Moduo is in front opens the message, and Windows shows the unread badge on the taskbar* (needs a little Rust, Mike). (b) not now.

**24. "Reply privately" in announcement channels** goes to a DM with the channel's managers; your CH50 said "to the author". *Rec (a): to the author, as you said.* (b) keep managers.

**25. PDFs** show as a card, not a rendered first page (CV9-1). *Rec (a): card with a first-page thumbnail.* (b) card only.

**26. Chat files in Settings → Storage** (CV9-2). *Rec (a): yes, listed with the conversation's name.* (b) no.

**27. Keys shared with the command bar plan.** *Rec: Chat's "Later" stays H in Catch up and Mail's Snooze adopts H too (one key for "put off" everywhere); ⌘N in Chat means "new message"; Chat stays ⌘7.* (b) Chat moves to S.

**28. D.I. posts look different from your CH18 rule** ("Alex · via Claude", Alex's avatar, no badge) because Mike shows them as "D.I. Alex" with a D.I. avatar. *Rec (a): keep both: a key acting for you uses CH18's look; a D.I. is its own agent identity and keeps Mike's look.* (b) make D.I. follow CH18.

**29. Middle dots.** Branch A replaces "·" in Chat's UI with spacing or commas, keeping every word. *Rec: keep.* (b) revert.

**30. Shipping the fixes.** *Rec (a): A and B (app only) land into `maciej` after your look; C (database) goes out as a small release train with a rehearsal on a fresh prod copy, then the next web and desktop release.* (b) hold everything until the CF blocks are built.

### Found while writing the spec

**31. ⇧D means two things.** In Mail v4 it's "Discuss in chat"; in Chat it's "Mark as decision". *Rec (a): Chat keeps ⇧D; Mail's Discuss in chat moves to ⇧C* (one key, one meaning across the app). (b) Chat's decision moves.

> *Resolved (2026-12-08):* Mail v4 follows calls 27, 31, 32 and 33 (merged into `maciej`, #1168, #1170): Discuss in chat is ⇧C, Mail's Schedule moved to ⇧M (Maciej: "whatever you recommend"), Snooze is H, no `#` before channel names.

**32. An email posted to a channel shows its subject and sender** to teammates who can't open the email, while the spine's rule is "Private item" with no title. *Rec (a): posting an email to a channel shares its subject and sender with that channel (you chose to share it); the body stays private unless opened by someone with access.* (b) follow the spine rule.

**33. `#` before channel names** in Mail's copy ("Couldn't post to #kestrel") and in desktop notice titles, against CH3. *Rec: drop `#` everywhere; names as typed.*

**34. Three small agent choices still open from v2.** *Rec, all (a):* the toolbar's Search opens a find bar in the conversation (CV19-1); an archived project's chip stays visible, dimmed with "Archived" (CV13-4); `@conversation` in a note or task writes a reference link, so the conversation lists it under "Mentioned in" (CV10-fix-2).

### For Mike (not your calls)
- A D.I.'s default Chat mandate is Watch (read-only), yet D.I.s post threads, answers and daily summaries in the D.I. channel; worth checking which writes skip the mandate.
- D.I. messages are hidden per reader by item, while Chat's read rule is per conversation; counts, search and reply counts may disagree (unverified).
- D.I. runner posts have no key id, so the server and app disagree on whether they're "yours" (D14; badge flicker).
- Catch up widget sizes: S and M in CV22-3, Medium and Large in the Home plan.
