# What Maciej already decided for Chat (extracted 2026-12-08)

Sources: `.design/chat-v2/REPLAN.md` §8, `git show c2d4ad995^:specs/chat-v2.md`, `docs/decisions/chat.md`, `.design/chat-v2/proposals.md`, prototypes `round-1…5.html`.
Tags: **[M]** his words/amendment · **[Y]** approved alone · **[B]** approved in a batch, not discussed · **[Ag]** agent's choice deferred to him · **[Open]** still ❓.

## Rows, density, time
- [Y] CH27 one layout, avatar + name once per group; app density tightens it, no chat-only compact toggle.
- [M] CH29 "A · Slack calm" base (rejected Moduo hybrid, Discord depth): 15 px text, names by weight, one left edge, flat rows, see-through hover fill. Stream fades top and bottom ("the straight cuts are not great").
- [B] CH29a 15 px text at every density; CH29f 24/20/16 px before a new person, **6 px within a group**.
- [M] round-3 notes: media equal space above/below, chips on the baseline, cards have room, hover time centred on the first line.
- [M] CH28/CH28a only two accents in the stream: the `@you` mark and the New pill. **No row tint for mentions.**
- [Y] CH32 one channel glyph + lock for private.
- Grouping window (minutes): **never decided**.
- [B] CH29c past-date grammar Today · Yesterday · Mon · Oct 9 · Oct 9, 2025; never "2 hours ago". [M] centred date separators.
- [M] CH29d New = pill centred on a hairline, no unread tint; floating "N new" chip when scrolled up.

## Replies, Wrap up, decisions
- [M] CH12 rejected Slack threads ("half of the conversation is in a thread…") and Discord thread sections.
- [M] CH30d one Reply: reply posts at the bottom with a one-line muted quote (click jumps); root shows "N replies ›" → chain in the right panel; Wrap up by hand removes replies from the stream and shows the settling reply; "Reply chains" panel view. Auto-folding retired.
- [M] CH30 tidy up by moving messages; [B] CH30c who may move; CH55 audience warning.
- [M] CH13 Mark as decision ("That's great"), not a log/workflow. [B] CH52–54 decisions on items, reopen on new reply, "Which reply settled it?".

## Catch up, notifications, presence
- [Y] CH8 one list of what's addressed to you, grouped by conversation; a mode with the bottom-bar keys (Reply R, Done Space, Task T, Later H, Open ⏎, More, "N left · Esc"). No separate saved list; Later snoozes back into Catch up.
- [Y] CH6 only what's addressed to you pings, only when Moduo isn't in front; DMs don't go to the bell.
- [M] CH7 levels Every message / Mentions and replies (default) / Nothing; Focus holds everything; quiet hours off by default; "a DM doesn't break through Focus".
- [B] CH33 text in notices + switch, CH34 one soft sound off by default, CH39, CH41, CH43 email after 1 h away on by default, CH44, CH46 pause a workspace, CH74, CH75.
- [Y] CH9 presence only inside Chat, "Show me as online" switch, typing stays. [M] CH28a green = reachable; outline away, bar DND, target Focusing. [B] CH28b, CH47, CH48.
- Read receipts: "no read receipts" approved with CH1's single yes [Y], never debated.

## Sidebar, panel, new conversation, composer
- [Y] CH5 Catch up · hairline · Pinned · Channels A–Z · DMs most recent · + New conversation; unread = weight; numbers only for what's addressed to you.
- [Y] CH3 no `#`; Pin to sidebar; [B] CH3a names as typed.
- Right panel opening on Details with ⌥1–3 Details/Reply chains/Files: **[Ag]** (spec default). Files not in Details: [Ag] CV9-6 (bends CH17).
- New conversation form (round-5 frame 3): **[Ag]**, he only skimmed round 5.
- [Y] CH14 `@` people then things, `#` tags, `/` commands, `:` emoji. [Y] CH15 shared editor, WYSIWYG + Markdown, formatting only on selection. [M] CH29g one row that grows, `+` is the one way in ("discord's approach is bad").

## Reactions, files, pins, misc
- [M] CH16 configurable quick reactions + custom workspace emoji; [B] CH16a personal quick row; [M]/[Ag] CH29b hover = three quick reactions, then **any emoji** · Reply · Task · ⋯ ("Happy with reactions").
- Link previews of outside links: **deferred to Later** (CH26a [B]), never discussed.
- [Y] CH17 paste/drop/attach, images and PDFs preview inline. [Open] CV9-1 PDF card, CV9-2 Storage.
- [Y] CH3 Pin to conversation / Pin to sidebar. [B] CH51 Remind me.
- Scheduled send: later (CH71 [B]).
- [M] CH28d custom saved statuses. [B] CH45, CH42.
- [Y] CH3 DMs 2–9 people; [Y] CH18 keys never read DMs; "Alex · via Claude".
- [B] CH23a announcement channels; CH50 react or "Reply privately" (build sends it to managers, CV8a-3 [Ag], differs).
- [Y] CH2 (B) linked channels; rejected one-conversation-per-project, Zulip topics, comments as chat.
- Calls: [B] CH76–78 huddles in a Calls re-plan; "What about voice chat, like slack's huddle? We want that." Nothing built.

## His words on feel
"I like how discord and slack look" · v1: "nothing worth saving" · round 2: "messy… hard to scan quickly", "links in text are not centered vertically", "chips and cards need a bit of love", hover time "too tight" · round 3: "looks cleaner now… Much easier to look at" · composer: ChatGPT/Claude Code style growth.

## Prototype frames
`round-N.html?frame=N&v=key` (serve over http). Replies/Wrap up: cite **round-4 frame 4** (round 5 has no Wrap up). Round 5 = the agent defaults he skimmed: Catch up, Search, New, Details, Message menu, Sending, States, Home, Alerts/keys.
