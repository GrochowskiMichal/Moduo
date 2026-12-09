## Chat research for Moduo's final design pass (December 2026)

Scope: about 40 web searches and 12 page fetches. Where a fact comes only from a vendor page or a third-party pricing blog, I say so. Neither Slack nor Discord publishes pixel specs for its message list, and no search turned up a reliable teardown, so section 3 gives only sourced behaviour plus clearly labelled recommendations. I chose not to reuse commonly repeated pixel values I could not verify.

---

## 1. State of the art, late 2025 to 2026

**Slack.** Model: channels, side-pane threads, DMs, huddles, plus Lists and Canvases.
- **Recurring feature drops:**
  - Nov 2025: the blue Unreads pill gained a nested Summarize button once there are 10 or more unreads. Real-time recaps got a Refresh button and skip messages you already read. Cmd+F find-in-channel shows matches on the right. A "self-cleaning sidebar" hides inactive channels and suggests ones to mute. https://slack.com/blog/news/feature-drop
  - Dec 2025: "Notifications 2.0", a desktop split view that pins channels, threads or canvases side by side, a huddle mini-player docked in the window, and regrouped message hover actions with new icons and hover animations. https://slack.com/intl/en-in/blog/news/feature-drop-dec25
- **Later became To-dos (Oct 2026).** Saved messages split in two. Items with a reminder became to-dos with due dates and filters. Items without one went to Saved. A message or file can become a to-do. https://slack.com/help/articles/55757634348435-Later-is-now-To-dos
- **Slackbot as a personal agent (Jan 2026).** By Oct 2026 it acts on events without a prompt, lives in a floating mini window, and agents show up in the DM sidebar (with an opt-out). The Slack MCP server went GA in Feb 2026. https://slack.com/blog/news/feature-drop-jan26 · https://slack.com/blog/news/slack-feature-drop-october2026
- **Lists (June 2025).** Messages can be saved to a List, and list items carry their own threads. https://slack.com/intl/en-nz/blog/news/introducing-slack-lists
- **Mobile "Catch up" (Jan 2024).** A card stack of unread conversations: swipe right to mark read, swipe left to skip. https://alternativeto.net/news/2024/1/slack-launches-catch-up-feature-for-tinder-like-unread-notifications-management
- **Praised craft:**
  - Keyboard flow: Cmd+K jump, Opt+Shift+Down for next unread, Esc marks the conversation read, Shift+Esc marks everything read, Opt+click marks unread, U on a focused message marks it and everything above unread, Cmd+J jumps to the latest unread. https://slack.com/help/articles/201374536
  - Clean vs Compact message themes (Compact hides avatars). https://slack.com/help/articles/213893898

**Discord.** Model: servers, channels, replies (quoted inline), threads, forum channels, voice channels.
- **Visual refresh (2025)** with higher contrast and rounder corners. In March 2025 the desktop app gained four free themes and a UI density setting. https://gamerant.com/discord-changes-desktop-app-ui-themes-improvements/
- **Display settings are the benchmark for density control:**
  - Default (cozy) or Compact message display.
  - A "Space between message groups" slider that does not change spacing inside a group.
  - A separate chat text-size slider, independent of app zoom.
  - UI density Compact / Default / Spacious, kept separate from message density.
  - A saturation slider, "role colour as dot", and split view for threads.
  - https://discord.com/blog/making-discord-on-desktop-look-just-right-display-settings-to-ease-the-eyes
- **Forum channels** opened to all server types in Aug 2025. Voice messages gained playback speed and a remembered position (2025). Forwarding supports @silent (July 2026). https://discord.com/blog/discord-patch-notes-august-4-2025 · https://discord.com/blog/discord-patch-notes-july-7-2026
- **Threads auto-archive** after 1 h or 24 h of inactivity (longer on boosted servers). https://support.cci.drexel.edu/getting-connected/discord/discord-threads/

**Microsoft Teams.**
- Chats and channels can share one list (or stay separate), with Favorites and custom sections, plus a @mentions view. https://adoption.microsoft.com/en-us/microsoft-teams/new-chat-and-channels-experience/
- **Threaded channels (2025):** a chat-style channel with replies in a side pane and a "Followed threads" view. This is Microsoft moving from forum-style Posts toward the Slack model. New teams default to it from May 2026 (third-party report). https://mc.merill.net/message/MC1088172
- Copilot chat catch-up summaries ("main points, action items, decisions") were on the roadmap for May 2026. Shipping is unconfirmed. https://www.techrepublic.com/article/news-microsoft-teams-updates-february-2026/

**Google Chat.**
- Gemini summaries in the Home view: hover a conversation and click Summarize. They extended to DMs and already-read conversations in Feb 2025. https://9to5google.com/2025/02/28/google-chat-markdown-summaries/
- Markdown formats live as you type instead of after send (2025).
- Huddles (rolled out to scheduled-release domains Jan 2025). Voice messages with transcripts. https://www.neowin.net/news/google-chat-adds-huddles-for-quick-audio-conversations-similar-to-teams-and-slack/
- Scheduled send up to 120 days ahead, managed from a Drafts shortcut, late 2025 (secondary source). https://www.dragapp.com/blog/google-chat-guide/
- "Ask Gemini" in the sidebar, opened with Cmd+G (Aug 2026). https://workspaceupdates.googleblog.com/2026/08/ask-gemini-in-chat.html

**Zulip.** Model: every channel message carries a topic, like an email subject. https://zulip.com/help/introduction-to-topics
- **Inbox view (Shift+I):** every conversation with unreads, filterable to followed or unmuted topics. https://zulip.com/help/inbox
- Recent conversations view.
- **Resolve topic:** a checkmark prepended to the topic name, with an undo. https://zulip.com/help/resolve-a-topic
- Moving messages between topics.
- Muting or following individual topics.
- **Known weakness:** it only works if the whole team buys in. https://lesswrong.com/posts/R8fADFuJeYo7QxTtH

**Mattermost (v11, 2025–26).** Threads and channels pop out into their own windows. An opt-in setting to auto-follow threads on channel-wide mentions. Managed sidebar categories. https://mattermost.com/blog/mattermost-v11-2-is-now-available/ · https://docs.mattermost.com/product-overview/mattermost-v11-changelog

**Twist (Doist).** Feature set as of the 2021 redesign; I found no recent news.
- Model: channels, then threads (each with a title), then comments.
- The Inbox shows only threads you are in, and you mark a thread Done.
- Deliberately no online dots and no typing indicators: "if you see that a teammate is online, you expect an immediate response."
- When you post, you choose whom to notify.
- https://techcrunch.com/2021/10/12/doist-redesigns-twist-the-slack-alternative-focused-on-async-work/ · https://medium.com/ten-timezones/designing-twist-the-challenge-of-making-teamwork-less-stressful-bdd5b440a223

**Basecamp / Campfire.**
- Each project has its own chat, and can add a client-facing room beside a private internal one. https://basecamp.com/features
- Pings (DMs) and the "Hey!" menu, which collects your notifications in one place.
- **Boosts:** a reaction of up to 12 characters that sends no notification (only the poster sees it in a report). Direct replies quote the original line. https://updates.37signals.com/post/new-in-basecamp-direct-replies-boosts-on-campfires-and-pings
- **ONCE Campfire:** MIT-licensed and free since Aug 2025. Rooms, DMs, saved searches in the sidebar, a bot HTTP API, and a PWA. https://once.com/campfire

**Linear (in-app discussions).**
- **Resolve threads.** You can resolve with a specific reply, which highlights it as the answer. Resolved threads get an AI summary. A new reply reopens a resolved thread. https://linear.app/docs/comment-on-issues
- Discussion summaries on busy issues (Oct 2025). https://linear.app/changelog/2025-10-02-issue-discussion-summaries
- Pulse, a daily or weekly digest in the inbox with audio playback. https://linear.app/docs/pulse
- **Asks:** turns a Slack message into an issue, then posts status back to the synced thread. https://linear.app/docs/linear-asks-slack
- An automatic Slack channel per project (May 2026). https://linear.app/changelog/2026-05-21-project-slack-channels

**Missive.**
- Team chat lives inside email threads.
- Internal comments and @mentions on any conversation, visible only to the team.
- Assignment, and roles that separate members from observers.
- Rooms per team, and drafts co-written in real time.
- https://missiveapp.com/features

**ClickUp Chat** is the closest "chat in a work hub" competitor. Any message becomes a task in one click, with AI pulling context from the thread. SyncUps are calls that post an AI summary and create action items. Source is vendor material. https://clickup.com/features/chat · https://clickup.com/features/sync-up

**Other apps:**
- **Pumble:** a free plan with unlimited users and unlimited history (10 GB), with paid tiers sold mainly on price. https://pumble.com/pricing
- **Element X:** threads, plus Spaces from Mar 2026. https://element.io/blog/tag/element-app/
- **Rocket.Chat 7.x:** filter rooms by Mentions, Favorites or Discussions. https://de.rocket.chat/blog/product-roundup-whats-new-in-rocket-chat-7-10
- **AI-native newcomers (2026, low-authority sources):** Ando ($20M) gives agents their own identities and inboxes, and Block's open-source Buzz does something similar. https://kingy.ai/news/ando-ai-native-slack-alternative/
- **Dead or not relevant:**
  - Threads.com was acquired by Shopify in June 2024 and shut down. https://techcrunch.com/2024/06/07/shopify-acquires-threads-no-not-that-one
  - Height closed in Sept 2025. https://alternativeto.net/news/2025/3/height-project-management-tool-to-shut-down-by-september-2025/
  - Campsite (posts, chat and calls) wound down in Feb 2025. https://hn.jakechampion.name/reader/https://www.campsite.com/blog/campsite-winding-down
  - Chatwoot is a customer-support inbox, not team chat.
  - I did not research Quill or Ryver successors.

---

## 2. Interaction design best practices

**Grouping.**
- Show the avatar and name once per run of messages from the same author. Break the run on a time gap.
- MUI's chat kit uses 5 minutes as the default when time-based splitting is on, and says grouping should break on both author and time. https://mui.com/x/react-chat/display/message-appearance/
- Discord's window is not documented. A user report says it changed from "an 8-minute gap" to "8 minutes after the group's first message", and users complained it cut groups at arbitrary points. https://support.discord.com/hc/it/community/posts/12799818806551-Undo-the-recent-change-to-message-grouping
- Also break the run on day boundaries, replies, and system events.
- Discord users protested when names repeated on every line and when compact mode lost its separators between groups. Both are evidence that tight grouping is what people value. https://support.discord.com/hc/ko/community/posts/360056675452

**Timestamps and dates.**
- Show the full time on the first line of a group. On grouped lines, show it only on hover in the gutter. This is the observed Slack and Discord pattern; no source documents it.
- Put day separators at day boundaries. Show times in the viewer's time zone. https://mui.com/x/react-chat/display/date-divider/ · https://uxcel.com/lessons/chat--messaging-best-practices-001

**Unread handling.**
- Draw a "New" divider at the first unread message.
- Show a floating pill ("↑ 5 unread") when unreads are above the viewport. https://getstream.io/chat/docs/sdk/react/ui/components/message-list-ui/
- Open a conversation at the first unread, not at the bottom.
- Esc marks the conversation read and jumps to the present. Opt+click marks a message unread. https://slack.com/help/articles/201374536
- Zulip's pointer docs describe returning you to the same message you left, or forward to the first unread, unmuted message. https://zulipaaa.readthedocs.io/en/latest/subsystems/pointer/
- A user pain point in Discord: "Mark as read" does not scroll you to the present. https://support.discord.com/hc/es/community/posts/360040853031

**Scroll anchoring.** Keep the viewport still when older history loads above. If the user has scrolled up, show a "New messages" pill instead of yanking them down. https://www.techinterview.org/post/3233475318/frontend-system-design-slack-message-thread-ui/

**Optimistic sends.** Show the message immediately in a "sending" state, then swap in the server's copy. On failure, keep the message in place, marked failed, with Retry. Never let a failed message vanish. Use an idempotency key so a retry cannot create a duplicate. https://getstream.io/chat/docs/sdk/react/state/writing-messages/whats-optimistic-and-what-isnt/

**Edit and delete.** Show actions in a hover toolbar, with More holding the rest. Slack's Dec 2025 drop regrouped this menu and added hover animations, which shows how much attention the toolbar gets. Up-arrow in an empty composer edits your last message; this is established Slack behaviour, though I did not fetch a source for it.

**Threads vs topics vs replies: the trade-offs.**
- **Slack side-pane threads** keep channels readable but hide conversations.
  - The "Also send to channel" checkbox is widely criticised: it produces duplicate entries, and a reply that was not echoed cannot be recovered into the channel. https://medium.com/@brad.robertson/slack-threading-failure-threadfail-977859586d5a
  - Slack's own design history shows it explored threads living only in the sidebar, then added the echo option. https://medium.com/slack-design/threads-in-slack-a-long-design-journey-1c9b1af652c9
- **Zulip topics** make every conversation addressable, mutable and resolvable, but the topic-naming tax at send time puts off casual teams.
- **Discord replies** (a quoted reply that stays inline) keep the flow linear and cost nothing. Discord's threads auto-archive.
- **The market is converging:** Teams added side-pane threads, and Basecamp added quoted direct replies. The emerging best practice is inline quoted replies for quick back-and-forth, plus an optional side thread with a follow state for longer discussions. Linear and Zulip add resolve as the decision marker.

**Notification ladder.**
- Slack's rebuild cut four conflicting preference models down to three per-channel options: All new posts, Mentions (default, chosen by "the vast majority"), and Mute.
- It separates what appears in Activity from what gets pushed.
- Mobile push can mirror desktop or be overridden.
- Settings engagement rose 5x, and notification issues had been a top-three driver of support tickets.
- https://slack.engineering/how-slack-rebuilt-notifications/
- The famous decision flowchart adds Do Not Disturb (which the sender can override) and a prompt to set notification hours on your first weekend notification. https://www.courier.com/blog/slack-notifications-flowchart-strategy

**Quiet and async patterns.**
- Twist: no presence or typing indicators, and the author picks who is notified.
- Basecamp: Boosts never notify.
- Zulip: mute and follow per topic.

**Catch-up and digests.**
- Slack: the Unreads view plus AI recaps (only messages you have not read).
- Slack mobile: the Catch up card stack.
- Google Chat: summarise from the conversation list.
- Linear: Pulse arrives in the inbox by 7:00 local time.
- The pattern: one inbox of the things you are part of, plus an optional daily digest, with AI summary as a button on that view, never a separate surface.

---

## 3. What makes Slack and Discord feel good

**Published values:** there are none. Neither company publishes message-list pixel specs. Slack's help centre says text size follows app zoom. Discord's settings pages describe sliders without units. Community Discord themes (for example Comfy-Themes, discord-plus) expose their own variables, not Discord's defaults.

**Sourced levers behind the feel:**
- **Density as a setting, on several separate axes** (Discord): message display, gap between groups, chat text size, UI density, zoom and saturation. Slack offers only Clean vs Compact.
- **Gap between groups is not gap inside a group** (Discord). That one distinction is most of the "cozy" rhythm.
- **Keyboard completeness** (Slack): jump, next unread, mark read and unread, edit last, jump to the latest unread, all without the mouse.
- **Hover toolbar craft** (Slack Dec 2025): regrouped actions, new icons, hover animation, and a "copy message text" action.
- **Live Markdown in the composer** (Google Chat 2025). Slack's composer has an "Aa" toggle for the formatting bar, Cmd+U underline (2025–26), and Shift+Enter for a new line. https://slack.com/blog/designing-and-formatting-messages-in-slack
- **Speed** (Discord): rebuilt list virtualisation ("FastestList") and about 30 ms shaved off channel switches. https://discord.com/blog/supercharging-discord-mobile-our-journey-to-a-faster-app

**Recommended starting spec for Moduo.** These values are my recommendation, not taken from any source. Tune them on screen and route every one through tokens.
- Body text 14 px with a 20 px line height on the default density, and a 13/18 dense setting for Linear-level compactness.
- Avatar 28–32 px on the first line of a group; grouped lines indent to the text column.
- Gap between groups about 12–16 px; inside a group 2 px.
- Group window 5 minutes, also broken by day, reply or system event.
- Hover background on the subtle-surface token.
- Hover toolbar floats top-right with 4–5 actions and fades in over about 100 ms.
- The composer shows one line at rest and grows to about 40% of the viewport. It holds the attach / format / emoji / mention row and Send.

---

## 4. Market gaps and opportunities for a chat inside a work hub

1. **History limits and per-seat pricing hurt small teams.**
   - Slack Free shows only the last 90 days, and since 26 Aug 2024 deletes messages and files older than one year on a rolling basis. Upgrading does not restore them. Canvases and Lists follow the same rule. https://slack.com/help/articles/29414264463635
   - Business+ went from $12.50 to $15 per user in 2025 when AI was bundled in (pricing blogs, not Slack). https://www.rock.so/blog/slack-pricing
   - Pumble competes almost entirely on unlimited free history.
   - Opportunity: never paywall history.
2. **Message to task.** ClickUp sells one-click conversion, Slack now has message to to-do, and Linear Asks syncs status back into the thread. Moduo's spine can do this natively, keeping a live backlink both ways.
3. **Decisions.** Linear and Zulip mark a resolution and summarise it. No mainstream chat app has a channel-level decisions log; it is an open slot that the spine fits naturally.
4. **Client and guest channels.**
   - Slack Connect and guest billing is confusing: single-channel guests are free within limits, while multi-channel guests bill like members. https://clearfeed.ai/blogs/slack-for-client-communication-guide
   - Basecamp's pattern (a client room beside a private internal room in the same project) suits agencies of 2–15 people.
5. **Async-first.** Twist's Inbox and Done, the absence of presence pressure, and Linear Pulse digests show steady demand for calm chat. Most AI catch-up features are locked to top tiers: Slack recaps need Business+, and Gemini summaries need the Business Standard plan or higher.
6. **AI.** Every incumbent now ships summaries, recaps and drafting, and Slack exposes chat over MCP. For Moduo, whose brief keeps AI MCP-only, the gap is a well-structured MCP surface (threads, decisions, links) that the user's own assistant can summarise. A built-in AI button is not required to compete.

---

## Ranked: 15 features and patterns Moduo's chat should have

1. **Link any message to a task, note or event, and create a task from a message, with a live backlink both ways.** This is the spine moat and the one thing Slack cannot do natively.
2. **Unlimited history on every plan.** It is the sharpest pain point in Slack Free (90-day view, deletion after a year) and cheap to promise on Supabase.
3. **One quiet Inbox / Activity view** (mentions, replies to you, followed threads) with a Done state. Twist, Zulip, Slack and Linear all converge on this as the single place to catch up.
4. **"New" divider plus a jump-to-unread pill, opening at the first unread, with Esc to mark read.** This is the core of the "feels good" unread model.
5. **Tight grouping:** avatar and name once per run, a 5-minute window, time on hover. It is the main source of calm density and the most-protested change when Discord broke it.
6. **Inline quoted replies plus optional side threads with follow and unfollow.** This combines Discord and Basecamp ease with Slack and Teams depth, and avoids the "also send to channel" trap.
7. **Resolve or mark-as-decision on a thread, feeding a per-channel decisions list.** Linear and Zulip prove the pattern, and no chat app owns a decisions log.
8. **Client rooms beside internal rooms per project or client.** Basecamp's agency pattern, without Slack Connect's billing confusion.
9. **A three-step notification ladder (All / Mentions / Mute), per-thread follow, and quiet hours.** Slack's research shows this simple model wins, and it matches the brief's quiet notifications.
10. **Hover toolbar** (react, reply, link to item, save, more) plus a full keyboard map (Cmd+K, next unread, up-arrow to edit, Opt+click to mark unread). This is where Linear-level craft shows.
11. **Optimistic send with sending and failed states, Retry, and an idempotency key.** It makes chat feel instant and never loses a message.
12. **Density controls with group spacing separate from in-group spacing and text size.** Discord's model, and it matches the existing memory note that density is a customisation axis.
13. **Saved items and reminders on a message (save, remind me later).** Slack's Oct 2026 To-dos split shows people want both; in Moduo, a reminder can simply be a linked task.
14. **Scheduled send and persistent drafts per conversation.** Async teams across time zones expect it, and Google Chat and Slack both have it.
15. **A rich MCP surface for chat:** read threads, resolve, create a linked task, and fetch unread since time T. It delivers recaps and drafting through the user's own assistant, keeping the brief's MCP-only AI rule instead of a built-in summarise button.

Lower priority (named in the brief, but not decisive for 2–15 person agencies): huddles, clips and voice messages (every incumbent has them, they are costly to build, and Moduo already has meeting work); custom emoji; GIFs.

**Note on gaps:** I found no published Slack or Discord pixel specs, no Slack grouping threshold, and no current Twist news. Teams' May 2026 chat catch-up summaries and the Ando and Buzz details are unconfirmed. Everything in the "recommended starting spec" is my proposal, not a measured value.
