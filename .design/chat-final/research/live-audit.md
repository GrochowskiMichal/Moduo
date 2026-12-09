# Live audit of Chat (2026-12-08, origin/develop 5f1cdf001, web at 1440×900, dark theme)

Seed: `e2e/tests/support/audit-seed.local.ts` (local only) — "Northwind Studio", 5 people, General / design / dev / acme-rebrand (private) / announcements, 2 DMs, 5 days of history, live sends with replies, reactions, an edit.

Setup notes
- The shared local stack was 35 migrations behind develop (everything from `20261129200000`, i.e. the RLS sets and all ANW/D.I.). The current app's message read selects `di_id`, `anw_*` columns, so **Chat shows an endless skeleton** on a stack without them. Applied on top, in order, no reset.
- `origin/maciej` does not contain Mike's ANW work yet; `develop` does.

## Findings (L = live)

L1 **Mention menu floats far above the caret.** Typing `@Pri` in the main composer: the listbox's bottom edge sits at y=523 while the editor's top is y=804 (281 px gap); it covers the stream and the New divider. **Cause:** `apps/app/src/features/spine/editor/mention-menu-plugin.tsx:174-177` flips the menu above the caret with `top = caret.top - 8 - MENU_MAX_HEIGHT (320)`, so a short menu floats ~280 px high. Fix: when flipped, anchor by `bottom = innerHeight - caret.top + 8`. Shared by every editor that uses `MentionMenuPlugin` (chat composer ×3 triggers, and others).
L2 **Sticky day label collides with content.** While scrolling, the floating day pill ("Sun") sits on top of message text (list item, sender line) with no backing; the row under it shows through. **Cause:** the sticky row is the whole `DaySeparator` (`stream/rows.tsx:65`): a transparent `pt-3.5` top padding plus a full-width hairline strip, pinned by `.chat-stream-item[data-sticky]` (`global.css:939`). Fix: pin only a backed pill (bg, border, small shadow), no hairlines and no transparent padding while stuck.
L3 **Placeholder overruns the composer's icons in narrow panels.** Catch up's right-panel composer: "Reply to Alex Rivera" runs under the @ icon instead of truncating.
L4 **Middle dots in UI copy** (against the "no ·" rule): status menu "do not disturb · today", Catch up's key bar "Reply R · Done Space · Task T · Later H · Open ⏎ · Go to conversation · More · 2 left · Esc", chain panel subtitle "Alex, Priya, Jon… · You're following · Stop".
L5 **Replies are shown twice.** A reply appears inline in the stream with a full quote of the root ("↳ Alex Rivera can you review the homepage hero…") AND the root shows "2 replies Jonas, Priya ›". Two replies to one message repeat the same quoted line twice; the stream reads noisy compared with Slack (thread hidden) or Discord (short one-line reply reference).
L6 **The reply-chain panel is too narrow** (~300 px at 1440): every message wraps to 3–4 lines; the participants line truncates ("Jon…").
L7 **Right panel opens on Details by default**, with channel settings (toggles, Archive, Delete channel in red) always on screen. Heavy for the 90% case; Slack keeps details behind a click.
L8 **Rhythm/density:** each new author block is ~40 px apart, grouped lines ~16 px apart; consecutive lines in a group look like separate paragraphs. No visual difference between "same group" and "new group" beyond the avatar. Reads airy compared with Slack (compact) and Discord (cozy).
L9 **Messages that mention me aren't highlighted** as rows (Slack/Discord tint the row); only the pill is tinted.
L10 **Day separators show only the weekday** ("Thu", "Fri") for last week; no date. Ambiguous after 7 days and in search/jumps.
L11 **Catch up's bottom key bar** replaces the app's bottom bar with a 9-item strip; busy, and "Notifications are off in this browser" sits under the header as an unrequested line.
L12 **Unread "New" divider stays after you send** in the conversation (Slack clears it on send). Minor.
L13 **Message ⋯ menu** (someone else's message): Reply R, Reply to…, Make a task T, Mark as decision ⇧D, Remind me… H, Pin P, Copy link, Mark unread, Move to… M. Missing vs Slack/Discord: Copy text, Save/bookmark, Add reaction (any emoji), Forward/share, Open in thread. The hover toolbar has three fixed quick reactions (👍 ✅ 👀), Reply, Task, ⋯, and no "add reaction" button.
L14 **New conversation dialog is a 7-field form** (type, name, link to, topic, people, private, managers-only) with helper text under each toggle. Slack's equivalent is name first, details later; DMs in Slack/Discord start from a person search, not a form.
L15 **Links are clickable but never previewed** (no unfurl card for docs, Figma, Loom, YouTube, GitHub). Expected by Slack/Discord users; also the brief's "generic embed/rich-link block" direction (2026-10-21) applies.
L16 **The emoji picker anchors correctly** (bottom 802 vs button top 806), so L1 is specific to the type-ahead menus (@ # /), likely their shared positioning.
L17 ~~Low contrast~~ **withdrawn**: measured secondary text is oklch L 0.72 (timestamps 0.72 at 86% alpha) on the dark card, which reads fine; the impression came from downscaled screenshots.
