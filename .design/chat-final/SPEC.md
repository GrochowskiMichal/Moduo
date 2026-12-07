# Chat: the final spec

> **Status:** draft, waiting on Maciej's calls 1–30 (`REPLAN.md` §7), 2026-12-08. It describes Chat as it will be after the final pass.
>
> **Markers:**
> - **Proposed (call N):** this pass's recommended answer, written as spec text. *Today* says what Chat does now. Answering "b" means applying option b, or keeping *Today* where b is "keep".
> - **Proposed (CF-n, no call):** a polish item no call covers. It stands unless Maciej objects.
> - **Decided: … (CHxx):** research pulls the other way, and the call stands.
>
> **Provenance:**
> - (CHxx) is Maciej's call from the v2 re-plan, with "his words" where he amended one.
> - **Ag** is an agent's choice deferred to him: confirmed for building, revisitable.
> - CVn-m is a builder's entry in `docs/decisions/chat.md`, also an agent's choice deferred to him. So are the untagged defaults: the panel opening on Details and the ⌥1–3 views.
>
> **Branches:** Live capsules are on `maciej` only, and D.I./ANW is on `develop` only. The spec treats both as present.
>
> **Sources:** the v2 spec (`git show c2d4ad995^:specs/chat-v2.md`), `docs/decisions/chat.md`, `research/`, `specs/anw-v1.md`, `specs/live-capsules.md` and `docs/PRODUCT_BRIEF.md`.

## Scope

Chat is the team's conversation space, on Duo and Team. It's built first for agencies and studios of 2–5, then founders and developer teams. "Complete" means a team runs a normal week without Slack, Discord or a WhatsApp group (CH1).

**Decided:** clients aren't members and never chat; no client channels (direction of 2026-10-21). **Decided:** AI only through MCP, nothing built into Chat. The bridges to a client are:
- Mail's "Discuss in chat", which brings a client's email into the team's conversation;
- the shared client page, which isn't built yet.

Chat's edge is that **the conversation knows the work**. References are live. A message becomes a task, a note or a decision, linked both ways. A channel is one click from its project or client.

Chat is the deliberate real-time exception to quiet notifications, and it keeps to the same bar (PRODUCT_BRIEF §7).

**Proposed (call 21):** the product and pricing say plainly that Chat history is never limited or deleted on any paid plan. *Today:* that's true, but nothing says it.

**Proposed (call 29):** Chat's UI copy never uses a middle dot. Spacing, commas or line breaks replace it, and every word stays. This is built on branch A, and the copy in this spec is branch A's. *Today (develop):* the dot appears in the key bar, the chain header, status lines and toasts.

## 1. Words, shape and access (CH1–CH5, CH3a, CH4a, CH32, CH37)

### Words
- The module is **Chat**. A **conversation** is a **channel** (named) or a **direct message** (2–9 people).
- No `#` before a channel name, because `#` is tags (CH3). **Proposed (call 33):** this holds everywhere, including desktop notice titles and Mail's copy ("Couldn't post to Kestrel"). Names show as typed. *Today:* notice titles read "Sender, #channel, Workspace" (CV6a-1), and Mail writes "#kestrel".
- "Pin to sidebar" pins a conversation. "Pin to conversation" pins a message.
- Picking only yourself offers "Capture a note". There are no notes-to-self conversations.
- **Names** are kept as typed, 1–80 characters, unique in the workspace ignoring case (CH3a).
- **Icons:** one glyph for every channel, plus a lock on a private one (CH32).

### Who sees Chat
- **The tab** shows with two or more members (CH4).
- **Chat is on** when the owner's plan includes it or a dated grant covers the workspace (CH25, CH67). ⌘7 opens it.
- **A paused plan (CH4a)** keeps everything readable and searchable.
  - The composer becomes "Chat is paused: this workspace's plan doesn't include it. Anna can turn it back on." The owner sees "Choose a plan".
  - Still allowed: reading, marks, Catch up, Later, reactions, levels, pins to sidebar, leaving, presence, search, widgets and read-only MCP.
- **Desktop builds older than 1.0.21** show "Update Moduo" and are read-only (CV-23).

### The layout
- **3×3, his founding rule:** conversations left, the conversation centre, context right. No rails, strips or extra columns.
- **The bottom bar:**
  - Panel toggles sit in its corners.
  - Live capsules sit in its centre.
  - Catch up and multi-select swap the centre for a mode row, with compact capsules beside it.
- **Search and New** are in the top bar (LC-3).
- **Toasts** appear just above the bottom bar's centre (LC-4).

### First open (CH37)
"General" exists with everyone in it. The welcome line "Reply to keep answers together, @ links anything in Moduo" goes after the first message.

## 2. The left panel (CH5, CH28b)

- **Order:**
  - Catch up with its count, then a hairline.
  - Pinned, shown only when something is pinned.
  - Channels, A–Z.
  - Direct messages, most recent first.
  - "+ New conversation".
- **Sections** collapse and are remembered.
- **Unread** is bold.
- **A number** appears only for what's addressed to you, in one count style.
- **A "Nothing" conversation** turns bold but never counts.
- **Presence** shows on direct-message rows.
- **Archived and Recently deleted** open from the hairline's ⋯ (CV8a-5).
- **Browse channels** is a centre surface (CV8b-1).
- **Each row** keeps an empty slot for a live huddle.

**Proposed (call 12):**
- Hovering a row offers Mark read, Mute and Leave (Close for a direct message).
- A collapsed section still shows its unread rows and the open conversation.
- "Browse channels" is a quiet row under Channels.

*Today:* no row actions, collapsing hides everything, and Browse channels sits in the ⋯. Option b is only the collapsed-section fix.

## 3. The conversation (CH27–CH29g)

### Toolbar and stream
- **The toolbar** holds the glyph, the name, the linked item's live chip, the people count, Search and ⋯, plus an empty slot for "Start a huddle". An announcement channel says so under its name.
- **The stream:**
  - Opens at the bottom and follows new messages there. It never pulls you down while you read history.
  - The edges fade (CH29; his words: "the straight cuts are not great").
  - **Decided:** day labels are centred and read Today, Yesterday, the weekday, "Oct 9", "Oct 9, 2025", never "2 hours ago" (CH29c).
- **Jumping to a message:**
  - A deep link, search hit, notice or pin scrolls to it and highlights it, even when it's already loaded.
  - An older message loads with a window around it and the bar "Viewing messages from Oct 2", "Jump to present".
- **"New" and the read mark:**
  - A "New" pill on a hairline marks the read mark.
  - Scrolled up, a floating "N new ↓" chip appears.
  - **Decided:** no unread tint and no coloured line (CH29d).
  - The read mark is the last message seen on screen. It only moves forward and survives a fast close.
- **Proposed (call 3):** no divider for messages that arrive while you're at the bottom, and the divider clears when you send. *Today:* the divider is fixed at open and splits the author's group until you leave.
- **Proposed (call 4):** while scrolling, the stuck day label is a small backed pill (card fill, hairline border). *Today (develop):* a strip that lets text show through. Option b: no stuck label.

### The message row
- **Layout:** a 32 px round avatar (28 or 24 by density), a heavier name, a small grey time. **Decided:** 15 px body text at every density (CH29a).
- **Rhythm and shape:** 24/20/16 px before a new person, 6 px within one (CH29f). One left edge; flat rows; a see-through hover fill.
- **Mentions:** a grey mark for others, one solid accent for `@you`. **Decided:** no row tint for mentions (CH28).
- **Text:** links underlined and monochrome; emoji-only messages large; "(edited)"; a deleted message vanishes, or reads "Deleted message" when it has replies.
- **Proposed (call 1), a ratification:** one person's rows group while each message comes within 5 minutes of the last. A new day, an event line, a reply, or a message with replies starts a new group. *Today:* the build already uses 5 minutes, but no call ever set it, and replies don't always break the group. Option b is 10 minutes. Option c: never break.
- **Proposed (call 2):** a grouped row's hover time reads "10:30", with no AM/PM, right-aligned in the gutter. Hovering it shows the full date and time. Built on branch A. *Today (develop):* "10:30 AM" runs into the text. Option b lets AM/PM hang into the margin.
- **Proposed (call 5):** new messages fade up over 120 ms, and yours fade from grey on confirm. Neither happens under reduced motion. *Today:* they appear instantly, and yours snap from grey.
- **Proposed (CF-1, no call):** a tint on the row being edited; a bar beside `>` quotes; spaces and indents kept; `www.` addresses linked. *Today:* none of these.
- **Loading files** keep their size, and a sent picture never flickers.

### Hover toolbar and ⋯ (CH29b)
- **The hover toolbar:** three quick reactions, any emoji (☺), Reply, Task and ⋯. It shows on one row at a time, the top message included. Reply before Task is his deferral.
- **The ⋯ menu:** Edit, Delete, Pin to conversation, Mark as decision, Reply to…, Move to…, Make a task, Make a note, Remind me, Copy link, Mark unread.
- **Right-click** opens the same menu with six reactions on top. In the edit box and on links, it opens the browser's menu instead.
- **Proposed (call 10):** ⋯ adds Copy text and "Forward to…".
  - Forward posts a quoted card of the message (author, time, text) in another conversation, with a link back that opens only for readers of the source.
  - If someone in the target can't read the source, Move's audience warning shows first (Ag, inside call 10).
  - *Today:* Copy link only, and v2 listed forwarding as out of scope. Option b is Copy text only.

### Edit, delete and sending
- **Edit:** ↑ in an empty composer edits your last message. Naming someone new in an edit notifies only them (CH75).
- **Delete:**
  - The message hides at once, with a "Deleted" toast and Undo for 8 s. No confirm.
  - Then the text, mentions, reactions and pin are blanked, and the files start the trash clock.
  - An undone delete keeps its notice.
- **Sending:**
  - A message shows within 50 ms.
  - Offline, it reads "Waiting to send" and goes out in order when you're back. It never turns into "Not sent" on reconnect.
  - Only a server refusal shows "Not sent", with the reason, Retry and Delete.
  - Reactions, edits, deletes and pins while offline say "Offline".
- **Density (CH27):** one layout, tightened by the app's density setting. No chat-only compact toggle.

## 4. The composer (CH14, CH15, CH29g, CH66)

- **One row that grows** (his words: "discord's approach is bad"). It holds `+`, the text, `@`, emoji and Send. Past one line, the tools drop below.
  - The placeholder sits on the caret line.
  - Send lights for a files-only message.
- **Typing:**
  - Formatting buttons appear only on a selection.
  - Markdown shortcuts work as you type, and pasting stays clean.
  - ⏎ sends, never during IME composition. ⇧⏎ makes a new line.
- **Drafts** are kept per conversation and per chain. They survive a fast close, and a second tab never restores an older one.
- **`+` is the one way in for what isn't text:** upload, link an item, or create a linked task, note or event.
  - Every connection lands as the same chip, whether it comes from `@`, `/task`, `/note`, `/event`, `+`, a pasted Moduo link, or a drop.
- **The grammar:**
  - `@` finds people first, then things (and D.I.s in ANW workspaces).
  - `#` is tags.
  - `/` runs commands: task, note, event, today, tomorrow, date, remind.
  - `:` opens emoji, custom first.
  - The menu opens at the caret.
  - `MOD-142` becomes a live chip as you type, and Esc keeps it as text (CH66).
- **Everyone mentions:**
  - `@channel` needs "Mention everyone".
  - `@Team` notifies each member once (CH7).
- **Limits:** 8,000 characters and 10 files per message.

**Proposed (call 14):** Send gets "Send later": Tomorrow 9:00, Monday 9:00, or "Pick a time".
- A scheduled message shows as yours, greyed, with its time, until it goes.
- Its ⋯ offers Send now, Edit and Cancel (Ag, inside call 14).

*Today:* no scheduling (CH71 said later).

## 5. Replies, chains and tidying up (CH30c, CH30d, CH53–CH55)

**Decided:** replies stay in the stream with "N replies", not Slack threads (CH12, CH30d; his words: "half of the conversation is in a thread…").

### Replies
- **One Reply action.** "Replying to Sofia" and an excerpt sit above the box until you send.
- **The reply** posts at the bottom in time order, with one muted quote line that jumps to the original. A reply to a reply joins the same chain.
- **Quotes** of older originals arrive with the reply.
- **Proposed (call 6):** in a run of replies to one message, only the first shows the quote. Later ones show a small "↳" link. *Today:* every reply repeats it.

### The chain panel
- **The root** shows "4 replies ›" and opens the chain in the right panel.
- **The panel** opens at the newest reply and stays there. It holds the root, the replies with their files, reactions, Retry and Delete, a text-only reply box (CV9-6, Ag) and "Stop following".
- **Proposed (call 7):**
  - A chain opens the panel wider (about 420 px), and it remembers a width you drag.
  - Replies from one person group.
  - The panel gets the full ⋯ menu, including ⇧D, Remind me and Move to….
  - *Today:* about 300 px wide, so lines wrap 3–4 times, with no grouping and a short menu (CV14-7).
  - Option b opens chains in the centre, over the stream.

### Wrap up and Reply chains
- **Wrap up is by hand,** from the chain header or the root's ⋯. Reference: round-4, frame 4.
  - It asks "Which reply settled it?" and offers "Also mark as decision", ticked in a linked channel (CH53).
  - The replies leave the stream. The root shows "Wrapped up by Sofia" and the settling reply.
  - Undo lasts 8 s, and the chain has Reopen. A new reply reopens it visibly (CH54).
  - Who may: the root's author, managers and admins; in a direct message, anyone who can post (CV12-3).
- **Reply chains (⌥2)** lists open chains by newest activity with "1 new", and wrapped ones below.
- **Nothing folds automatically.**

### Tidying up
- **Reply to…** attaches a stray message to an earlier chain.
- **Move to… (CH30c, CH55):**
  - You can move your own messages anywhere.
  - Managers and admins move others' messages, only to the same or a narrower audience.
  - New readers trigger a warning first: "2 people who aren't in Founders will see this".
  - Event lines appear in both conversations. Undo is offered, and nothing pings.
- **Multi-select** (⇧↑↓, ⌘-click, ⌘A) brings the mode row: Move M, Task T, Delete ⌫ (only for your own messages) and More, with "4 selected" and Esc.

**Proposed (call 22):** Make a note, from ⋯ and the mode row.
- It creates a note in your Notes Inbox quoting the messages, their authors and times, titled with the conversation and date (N19).
- The small Notes operation it needs is built in this pass.

*Today:* hidden until Notes has that operation (CV16-9).

## 6. Reactions and emoji (CH16, CH16a, CH16b, CH49, CH60)

- **Your quick row:** six reactions, 👍 ✅ 👀 🙏 ❤️ 😄 by default, set in Settings → Chat.
- **On hover:** the first three, then any emoji, which opens the picker with custom emoji first. His words: "Happy with reactions".
- **Task and note comments** use the same row and picker.
- **Rules:**
  - Reactions never notify, and viewers can react.
  - Up to 20 kinds per message.
  - A live reaction or reply never blanks a message.
- **Custom emoji:**
  - Any member may add them unless a role switch restricts it.
  - PNG, GIF or WebP, up to 256 KB.
  - Animated ones show their still frame until hover, and stay still under reduced motion.
- **Proposed (CF-3, no call):** an add-reaction chip after a message's reactions; a "Frequently used" row in the picker; the ⋯ menu's reaction row reachable by keyboard. *Today:* reactions are added only from hover or ⋯, with no frequent row.

## 7. Files and links (CH17, CH26a)

- **Getting files in:** paste, drop or attach, up to 10 per message.
- **What draws inline:** PNG, JPEG, GIF and WebP, under a size cap. Other files are chips.
- **Pasting** an image copied from the web pastes the image.
- **Access** follows the message. Deleting the message starts the files' trash clock.
- **Files (⌥3)** is its own view, not a section of Details (CV9-6, Ag).
- **Proposed (call 25):** a PDF card shows a first-page thumbnail. *Today:* a plain document card (CV9-1, Ag).
- **Proposed (call 26):** Chat's files are listed in Settings → Storage, with the conversation's name. *Today:* missing there (CV9-2, Ag).
- **Proposed (call 13):** link previews.
  - One compact card for the first outside link: title, site and image.
  - Richer cards for Figma, Loom, YouTube, GitHub and Google Docs, and video plays in place.
  - The sender can remove a preview. A direct message shows none if the sender turned previews off.
  - It needs a small server fetcher (Mike).
  - *Today:* links are underlined text only (deferred in CH26a).

## 8. Chat knows the work (CH2, CH10, CH11, CH13, CH52, CH56, CH57, CH65)

### Linked channels
- **What a channel links to:** at most one project, client (company or contact) or team.
- **Ways in:**
  - "Link to…" in Details.
  - "Start a conversation for X" from a project's ⋯ or a client's hub. It's private with X's people when X is private (CH56).
  - Linking a team asks once, "Add the team's 4 people?" (CH57).
- **What links show:**
  - The toolbar shows the item's live chip.
  - Capture from the channel files into the linked project.
  - **Proposed (call 34):** an archived project's chip stays visible, dimmed, with "Archived". *Today:* it reads "Website, archived" in the tombstone look, app-wide (CV13-4, an open agent's choice).

### The item side
- **Overview and hub:** the project's overview and the client's hub show "Conversation: Acme, 3 new".
- **Linked section:** a mentioned item's Linked section shows "Mentioned in Acme, Oct 12", once per conversation and only to its readers.
- **No buttons on items:** items have no "Discuss in chat" button, because talk about an item lives on the item. Mail's email card is the one exception (see Seams).

### A message becomes a task
`T`, ⋯ → Make a task, or `/task` opens the capture as a Task: the message's words as the title draft, a removable "From: Sofia's message in Acme" chip, the linked project (or Inbox) as destination. The message then shows "Became a task" with the task's live state.

### Decisions (CH13, his words: "That's great"; CH52)
⇧D or ⋯ → Mark as decision adds a quiet line under the message, lists it in Details' Decisions, and shows it on the items it's linked to or mentions, to the conversation's readers: "Decided with Mike, Oct 12" or "Decided in Acme" (CV14-6). Not a log, not a workflow.

### References and the Message capture
- A message reads author and first words; a conversation, glyph and name. Anything you can't read is "Private item", never a title.
- **Proposed (call 34):** a conversation picked with `@` in a note or task writes a reference link, so the conversation lists that note or task under "Mentioned in". *Today:* it stays a chip with no link (CV10fix-2, an open agent's choice).
- **Proposed (call 32):** an email posted to a channel shares its subject and sender with that channel, because the poster chose to share it. The body stays private, readable only by people with access to the email. *Today:* that's how Mail's card works, against the spine rule above. Option b applies the "Private item" rule to email cards too.
- The capture's Message type (CH65) has no default destination; its "Sent to Acme" toast offers Open and Undo.

## 9. Catch up (CH8, CH38–CH41, CH51, CH73)

- **One list of what's addressed to you,** grouped by conversation ("newest first" is a Display option). It holds:
  - direct messages, `@you` and `@Team`;
  - replies in your chains or to your messages;
  - announcements;
  - "Every message" conversations, one line each ("Acme, 12 new");
  - due reminders;
  - quiet "added" and "removed" lines.
- **The selected item** opens on the right, in context.
- **Done** clears an item, and so does reading it. Done applies to what you saw, and works even when the last message was deleted.
- **The bell and Catch up are one state** (CH38).
- **Later:**
  - Offers In 1 hour, This evening (before 18:00), Tomorrow 9:00, and Pick a time (CV11-3).
  - Remind me and `/remind` share these choices (CH51).
  - Anything put off with Later is never emailed as waiting.
- **Counts agree with the list,** mentions in public channels you're not in included.
- **"N held until Focus ends"** sits above the list (CV18-6).
- **Empty state:** "You're caught up. Nothing is waiting for you."

**Proposed (call 9):**
- The mode row is Reply R, Done Space, Later H, Open ⏎ and More, then "2 left" and Esc.
- Task, "Go to conversation" and "Done all in this conversation" move into More.
- The "Notifications are off in this browser" line goes; the bell asks instead.

*Today:* six actions and More: Reply, Done, Task, Later, Open, Go to conversation, More (CV11-4), plus that line.

**Proposed (CF-6, no call):**
- The header count and "N left" count only items that can ping.
- Reopening clears Later.
- The bell's excerpt shows a formatted date.

*Today:* quiet and "Nothing" items count, Later survives a reopen, and the bell shows a raw date.

## 10. Presence, statuses and Focus (CH9, CH28a–CH28d, CH42, CH45, CH47, CH48, CH70)

**Decided:** presence only inside Chat (plus Home's Team widget); green means reachable (CH9, CH28a); no read receipts (CH1).

- **Shapes:**
  - green: reachable;
  - outline: away after 10 minutes, with no "since" (CH48);
  - thick bar: do not disturb;
  - target: Focusing;
  - nothing: offline.
- **Shape order:** do not disturb beats in a call, then Focusing, then reachable or away (CV17-2).
- **"Show me as online"** is on by default.
- **Focusing:**
  - "Until 3:00 PM" shows only with a Pomodoro or an estimate (CH42).
  - The task's title shows only with "Show what I'm focusing on", and only to people who can see the task (CH47).
  - Focus holds pings, then sends one summary: "3 messages while you focused".
  - Pausing Focus counts as ending it (CV18-2).
- **Statuses (CH28d, CH45):**
  - An emoji, a short text, a "clear after" time, and optional do not disturb.
  - Presets: In a meeting, Out sick, On vacation, Commuting, plus your saved ones. One status covers all your workspaces.
  - It shows on the person card, in Details, in the direct message's header, and on a line above the box: "Jana is on vacation until Oct 20. She won't be notified; your message waits in her Catch up."
  - It isn't in the shared `@` and assign pickers yet, and no block of this pass adds it.
- **Quiet hours:** the line reads "Sofia's quiet hours, back 9:00", on the reader's clock. A do-not-disturb line wins (CV18-8, accepted as built 2026-10-16).

## 11. Notifications (CH6, CH7, CH33, CH34, CH39–CH46, CH73–CH75)

Chat writes into the app's one pipeline.
- **When a device notice goes out:** only when Moduo isn't in front of you (another app, module or workspace counts).
  - It can come from any workspace, and names it.
  - One device rings: your most recently active one.
  - A burst updates one notice ("Sofia, 3 messages"), and a click lands on the message.
- **"Show message text"** hides text from notices and emails (CH33).
- **Sound:** one soft sound, off by default (CH34).
- **The web** asks for permission once, as a toast. Browser push isn't switched on in production yet (MOD-102, Maciej's secrets step).
- **Counts:**
  - A conversation's number is its unread messages addressed to you.
  - The tab, switcher and dock count open Catch up items.

| Event | Who hears | Device notice | Bell | Catch up and count | Email after 1 h | Silenced by |
| --- | --- | --- | --- | --- | --- | --- |
| Direct message | The others in it | One per burst | No | Yes | Yes | Its switch, Nothing, pause, quiet hours, DND; Focus holds |
| `@you`, `@Team` | You, if you can read it | Yes | Yes | Yes | Yes | Its switch, pause, quiet hours, DND; Focus holds; Nothing = Catch up only (CH40) |
| `@channel` | Members not on Nothing | Yes | Yes | Yes | No | As `@you` |
| Reply in your chain or to you | Those people | Per chain | Yes | One item per chain | No | As `@you`, plus Stop following |
| Announcement | Every member | Once | Yes | Yes | No | Its switch, Nothing, pause; never breaks quiet hours, DND or Focus (CH41) |
| "Every message" conversation | Members on that level | One per burst | No | One line (CH73) | No | The level, pause, quiet hours, DND, Focus |
| Mention added by an edit | The newly named only (CH75) | Yes | Yes | Yes | No | As `@you` |
| D.I. channel | You: mentions, questions to you, approvals for you | Yes | Yes | Yes | As `@you` | As `@you`; everything else there is silent |
| Reply to your key's post | You, if that key's switch is on (CV21-1) | Yes | Yes | Yes | No | The switch; your own key's replies never reach you (CV21-5) |
| Later or Remind me due | You | Once | No | Back on top | No | Clearing it |
| Focus ends with held pings | You | One summary | No | Already there | No | — |
| Added to or removed from a channel | You | No | No | A quiet line | No | — |
| Reactions, plain edits, deletes, pins, decisions, wrap-ups, moves, renames | Nobody | No | No | No | No | In Details' History |

- **The email (CH43, CH74)** is on by default: an unread DM or mention over an hour old, after an hour with no Moduo open, at most once per conversation per hour. Never for what arrived during quiet hours, do not disturb, a vacation or a pause.
- **Pausing a workspace (CH46)** from its switcher row stops its notices and emails; its bell and Catch up keep filling. **Do not disturb** drops pings rather than holding them (CV18-1).
- **Proposed (call 23):** clicking a desktop notice while Moduo is in front opens the message, and Windows shows a taskbar badge. This needs a little Rust (Mike). *Today:* neither.

## 12. Channels and permissions (CH23a, CH36, CH50, CH58–CH62)

### Starting a conversation
**Proposed (call 11):**
- "New message" opens a person search: pick one or more people.
- "New channel" asks only for a name and Private. Everything else is set in Details later.

*Today:* one seven-field form (Ag; he only skimmed round 5). Option b collapses its optional fields.

### Details
**Proposed (call 8):** Details (⌥1) holds:
- About, Linked to, People with presence and status, Pinned and Decisions;
- "Your notifications" (Every message, Mentions and replies, or Nothing), with Pin to sidebar and Leave;
- "Channel settings…", for managers and admins, which opens a dialog holding rename, managers, the announcement switch, Make private, Archive, Delete and History.

That placement is Ag, inside call 8. *Today:* every switch and a red Delete are always visible. Option b opens the panel on Reply chains. Option c keeps it as is.

### Rules
- **Announcement channels (CH23a):**
  - Only managers post, replies included.
  - Others see "Only managers post here", with Reply privately.
  - A post pings everyone once.
- **Proposed (call 24):** Reply privately opens a direct message with the post's author, with the post's link in the draft (CH50). *Today:* it goes to the channel's managers (CV8a-3, Ag).
- **Private channels** are invisible to outsiders; managers add people (CH58); leavers rejoin only when added; removal writes a quiet Catch up line (CH61). Making a channel private is one way, with one confirm (CH59).
- **Delete** keeps a channel in Recently deleted for 30 days, with Restore; General can't be deleted (CH62). **Archive** is read-only and searchable.
- **Former members (CH36)** keep their name with a "former member" label; their DM reads "Jana left the workspace".
- **The last manager** can't step down; if they leave, the channel passes to the owner, else the earliest member.

### Who may do what
Admin means the owner or "Manage any channel". The role switches are "Delete others' messages", "Mention everyone", "Create public/private channels" and "Add custom emoji".

| Action | Admin | Manager | Member | Viewer |
| --- | --- | --- | --- | --- |
| Read, join public channels, react, receive DMs | ✓ | ✓ | ✓ | ✓ |
| Post, reply, start a DM, edit and delete own | ✓ | ✓ | ✓ (not in announcement channels) | — |
| Delete others' messages | with the switch | — | — | — |
| Pin, decisions, topic, link, add people to a public channel | ✓ | ✓ | ✓ | — |
| Wrap up any chain; move others' messages | ✓ | ✓ | own only | — |
| Rename, archive, delete, make private, announcement switch, people and managers | ✓ | ✓ | leave only | leave only |

A key acts as its creator and never more. No key reads a direct message (CH18).

## 13. Search (CH63)

- **⌘K is the app-wide search** (GS-6). Conversations and messages sit among every module's results, with "See all in Chat". ⌘J is retired.
- **The top bar's Search** opens Chat's Search while Chat is open (CV19-5; it moved from the bottom bar with LC-3).
- **Chat's Search** is a centre surface:
  - People first, by name.
  - Then messages, newest first, with snippets.
  - Polish works without diacritics, and only what you can read appears.
  - A failure says "Search isn't available".
- **A conversation's own Search** is a find bar ("n of m", ↑↓, Esc). Its "See all" opens Chat's Search scoped to that conversation. **Proposed (call 34):** keep this as built. *Today:* the same, as an open agent's choice (CV19-1).

Chat's Search already has a filter bar: From, In, Has a file and one date (CV19-6).

**Proposed (call 15):** three additions:
- a date range;
- typed `from:`, `in:` and `has:file` in the box;
- the same filters on ⌘K's Messages results.

*Today:* one date only, no typed filters, and ⌘K has no Chat filters. Option b leaves it as is.

## 14. Agents, keys and D.I.s (CH18, ANW)

### Keys acting for a person (CH18)
- **How a post looks:** "Alex Rivera via Claude", with Alex's avatar and no bot badge.
- **What a key reads:**
  - Public channels.
  - Private channels only with the key's "Include private channels I'm in", while its creator is a member. Only the creator turns that on; any key manager turns it off (CV21-2).
  - Never a direct message.
- **Tools:**
  - list, read, search;
  - post, reply, react;
  - what's addressed to me (never DMs);
  - mark a decision, wrap up, create a channel.
- **Limits:**
  - 30 posts a minute.
  - `@channel` only if the creator may.
  - In an announcement channel, refused unless the creator manages it (CV21-3).
  - Private channels created only with the switch on (CV21-4).
- **Replies to a key's posts** reach the creator through a per-key switch in Settings → Preferences → Chat, on by default (CV21-1). Your own key's replies never notify you (CV21-5).
- **CV21-1…5** were accepted as built on 2026-10-16.

### D.I.s (ANW workspaces, off by default)
- **Who they are:** each member may have one Delegated Identity, "D.I. <first name>". Its posts read "D.I. Mike", with a round "D.I." avatar.
- **The D.I. channel:** enabling ANW creates one normal channel, **D.I.**, with every member in it.
- **Typed messages:**
  - The types: Open, Ask, Answer, Inform, Propose, Object, Agree, Commit, Review, Handoff.
  - Each shows a small tag.
  - Threads are reply chains, and Wrap up folds them.
- **Questions and proposals** `@mention` the person addressed; a proposal shows the item, the reason and before → after. They're answered only by Reply, and the first word decides (approve, yes, ok, tak; reject, no, nie; a number or option label); anything else is feedback. The message then shows the outcome ("Answered: Option 2 by Maciej").
- **Item visibility:** a message about an item a reader can't see is left out of that reader's stream.
- **Quiet by default:** only mentions, questions and approvals for you notify and count. Wrapped threads show folded ("Show unfolded" off).
- **Commands:** "@D.I. Mike pause", "resume" and "stop" work only from its person. The owner has "Pause all D.I.s" in the channel's ⋯.
- **Status lines:** "D.I. Maciej is on it" while working; a daily "Since yesterday" from a hands-off D.I. "Huddle" stays reserved for Calls.

**Proposed (call 28):** both looks stay. A key acting for you uses CH18's look. A D.I. keeps "D.I. Alex" and its avatar. *Today:* the same, built without a call. Option b makes D.I.s follow CH18.

## 15. Settings

- **Settings → Chat:** quick reactions, custom emoji, "Show me as online", "Show what I'm focusing on".
- **Settings → Notifications:**
  - the switches (direct messages, mentions and replies, announcements, Every message, each key's replies);
  - "Show message text", Sound, "Email when away", the browser's permission;
  - quiet hours, off by default.
- **Your avatar:** status, saved statuses, do not disturb.
- **The switcher:** pause a workspace.
- **Roles:** Chat's switches. "Start calls" stays hidden.

## 16. Keyboard

| Where | Key | Action |
| --- | --- | --- |
| Anywhere in Chat | ⌥↑ ⌥↓ | Previous or next conversation |
| | ⌥⇧↑ ⌥⇧↓ | Previous or next unread conversation (built) |
| | ⌥1 ⌥2 ⌥3 | Details, Reply chains, Files |
| | ⌘7, ⌘K | Chat; app-wide search |
| | ⌘N | **Proposed (call 27):** "New message". *Today:* New conversation |
| | Esc | Closes a menu, the edit or reply quote, a selection or a panel item (back), or leaves Catch up; it never closes the panel itself (CV8a-5). Then **Proposed (call 16):** marks the conversation read and jumps to the newest message. *Today:* focuses the newest message |
| Composer | ⏎, ⇧⏎, ↑ (empty) | Send, new line, edit your last message |
| A message (↑↓) | R, E, +, P, T, ⇧D, H, ⌘⌫, ⏎ | Reply, edit, react, pin, task, decision, remind, delete, open the chain |
| | ⇧↑↓, ⌘-click, ⌘A | Select several |
| | ⌥-click | **Proposed (call 16):** mark unread from here. *Today:* ⋯ only |
| Catch up | R, Space, T, H, ⏎ | Reply, Done, task, Later, open |

⌥⇧↑/↓ and ↑-to-edit already work. **Call 16** adds only Esc-marks-read and ⌥-click.

**Proposed (call 27):** "put off" is H everywhere. Mail's Snooze moves from S to H, and Chat stays ⌘7. *Today:* S in Mail. Option b moves Chat to S.

## 17. States

| State | What you see |
| --- | --- |
| Loading | Skeleton rows; a failed load says so and offers Retry, never an endless skeleton |
| Offline | "You're offline, reading from this device"; sends wait |
| Not in a public channel | "You're not in this channel" and Join |
| Archived, paused, viewer, old build | As §1 and §12 |
| Chat crashes | **Proposed (CF-12, no call):** "Chat couldn't load" with Reload, and the rest of the app keeps working. *Today:* the page fails |

## Seams with other modules

### Tasks
- A message becomes a task, with links both ways and "Became a task".
- A mentioned task's Linked section gets "Mentioned in".
- A project's overview shows its conversation and the channel's decisions.
- Task comments use Chat's reactions.

### Notes
- `/note` and `+` create a linked note.
- Make a note waits on a Notes operation that **call 22** builds here.
- Talk about a note lives on the note.

### Mail v4
- "Discuss in chat" (Mail's call 35, Maciej's) posts an email card with your message through Chat's send. The card holds the subject, the sender, the excerpt you chose and a link. What teammates see is set by **call 32** (§8).
- **Proposed (call 31):** ⇧D stays Mark as decision, and Mail's Discuss in chat moves to ⇧C: one key, one meaning across the app. *Today:* ⇧D is Discuss in chat in Mail and Mark as decision in Chat. Option b moves Chat's decision key instead.
- Dropping an email on a channel opens the same sheet, and nothing posts by itself.
- Mail adopts Chat's bottom-bar rule. It changes the shared bar and panel shell, so Chat needs a regression pass when it lands (CF-12).

### Calendar
- `/event` creates a linked event (CH14).
- Quiet hours hold every module's notices.
- "In a meeting" is a manual status preset.

### Contacts
- A channel links to a company or contact.
- The client's hub shows the conversation and its decisions, and offers "Start a conversation for Acme".
- The client never joins.

### Home widgets
- **Catch up** is Chat's widget (CV22-3).
- **The Team widget** carries Chat's "now" line.
- **Home's plan proposes** (not Chat calls): Waiting on (questions you asked with no reply), For me, a client hub with unread chat, and perhaps a one-line reply.

### The command bar
- ⌘7 is Chat.
- ⌘K is app-wide, and Chat claims the top bar's Search.
- ⌘N "new here" means "New message", and "put off" is H (**call 27**).
- The bar's own call 8 settles whether ⌘7 stays fixed when a tab is hidden.

### Live capsules
- Chat's mode rows share the bar's centre with compact capsules.
- Chat's toasts sit above the bar's centre.
- No reply, wrap-up or mention capsules (DI8). A call capsule waits for Calls.
- A regression look is due once LC reaches develop (CF-12).

### D.I./ANW
- §14. Chat lends the channel, chains, Wrap up, mentions, the per-channel notice preference and the device copy. It adds no new channel kind.

### Native
- Chat is 8th in the port order. Nothing here blocks it.

### Calls
- Huddles are wanted (CH76–CH78; his words: "What about voice chat, like slack's huddle? We want that."). Nothing is built yet.
- Chat leaves five seams:
  - a toolbar slot;
  - a sidebar slot;
  - event lines ("Huddle with Mike and Anna, 24 min");
  - an "In a call" presence shape;
  - a notification kind.
- **Proposed (call 20):** the Calls re-plan runs right after FX-A/B/C land, scoped to huddles v1: audio and screen share, from a channel or a direct message, team only, on a hosted vendor. It replaces MEET-0a…10. *Today:* it never ran. Option b runs it after the other Chat blocks.

## Edge cases

Only the cases the sections above don't already state.
- **Retries:** a resent message keeps its id, so it never duplicates. A long disconnect fills every gap before the window shows.
- **A new device:** "New" never sits above a message you've already read.
- **Speed:** 10,000 messages open warm in 100 ms or less.
- **Moving:** a moved root takes its whole chain.
- **Two clients:** the desktop in front plus a browser behind means no notice at all.
- **Mention rights:** `@channel` without the role switch posts as plain text, and the composer says so.
- **Plan lapse:** a lapsed plan turns waiting sends into "Not sent" with Retry.
- **Long-running desktop:** a desktop left open for days with Chat closed doesn't grow in memory.

## Acceptance criteria

Ids are stable. AC2 (the hackathon) and AC13 (the v1 conversion) are retired to History.

- **AC1. Trust:**
  - Sends wait offline and survive a reconnect. Opening marks read only what was seen, and "New" never jumps.
  - Nothing is lost at a page boundary. Every jump lands on its message.
  - Counts match Catch up, and drafts and read marks survive a fast close.
  - Viewers see a line. Search failures say so. Delete has Undo.
  - 10,000 messages stay fast.
- **AC3. A duo:** pings in any workspace, one email after an hour, a decision on the client's hub.
- **AC4. A developer team:** live `MOD-142` chips, "Alex via CI key", every §16 key, Polish search.
- **AC5. A PM:** a linked channel from a project, Wrap up with a decision, announcements, Move with Undo.
- **AC6. An agency:** one linked channel per client, invisible private channels, client email through Mail's card, per-workspace pause.
- **AC7. Notifications:** 1 §11's table holds row by row; 2 the bell and Catch up are one state; 3 one device rings; 4 sound off by default; 5 "Show message text" hides text.
- **AC8. Replies:** 1 quote and "N replies ›"; 2 the panel opens at the newest reply, with files; 3 Wrap up, Undo, Reopen; 4 Reply chains; 5 Reply to… and Move to…; 6 no auto-folding.
- **AC9. The work:** 1 linking and the team offer; 2 "Mentioned in"; 3 "Private item", never a title; 4 Make a task with "Became a task"; 5 decisions on items; 6 the Message capture.
- **AC10. Channels:** 1 §12's table holds for owner, admin, manager, member, viewer, outsider and key; 2 announcement channels; 3 Recently deleted; 4 the last-manager rule; 5 the paused plan.
- **AC11. Presence:** 1 the five shapes and their order; 2 "Show me as online"; 3 Focusing opt-ins; 4 statuses with "clear after"; 5 the quiet-hours line on the reader's clock.
- **AC12. Platform:** instant writes with a one-write rollback; nobody sees what they can't read; the export carries files.
- **AC14. The look:** the north-star stream; lint guards pass; reduced motion respected; screen reader and keyboard reach, checked by an accessibility run (CF-12); no middle dot in UI copy (call 29).
- **AC15. Module contract:** MCP tools, both widgets, References, ⌘K.
- **AC16. The D.I. channel:** tags, Reply-only answers, hidden items stay hidden, quiet counts; with ANW off, no channel.
- **AC17. This pass:** every **Proposed** item holds as written once its call is answered.

## Out of scope

| Item | Why |
| --- | --- |
| Voice messages and clips: **Proposed (call 17): not now** | Costly; huddles come first |
| GIF search: **Proposed (call 18): not now** | Custom emoji carries team culture |
| Polls: **Proposed (call 19): not now** | Reactions cover quick votes |
| Clients in chat, guests, shared channels between companies | Clients never chat (2026-10-21); guests are one app-wide model (CH19) |
| Slack threads, "Also send to channel", auto-folding | CH12, CH30d; folding may return as a setting |
| Read receipts, "Seen by N" | CH1 |
| Mobile | Desktop and web first; the hourly email is the phone channel |
| AI inside Chat, webhooks, workflow builders | AI only through MCP; agents arrive as keys and D.I.s |
| Help desk | Parked (CH24) |
| News across workspaces | CH69: later, if it proves useful |
| Canvases, lists, custom fields, an app directory | Depth ceiling: Slack for 2–5, no further (CH1) |
| End-to-end encryption | Would break search and references; not needed by first users |
| "Move to a task's comments" | Waits on Tasks accepting it |

## Appendix: History

- **v1** (2026-10-06) was built without grilling. His verdict: "nothing worth saving".
- **The v2 re-plan** (2026-10-13/14): calls CH1–CH78, prototype rounds 1–5. Round 5 is the agent defaults he skimmed.
- **The v2 build:**
  - CV-0 (spikes) to CV-22 were released 2026-10-16. The hackathon cut was CV-0…12, and the v1 conversion ran once.
  - Choices are in `docs/decisions/chat.md`, and records in `docs/build/chat-v2/`.
- **CV-23 contract cleanup** (2026-10-17):
  - v1's old forms were dropped, and sends are idempotent on the app's own id.
  - `min_build` became 1.0.21, so older desktop builds are read-only with "Update Moduo".
  - Chat's plan check answers only members.
  - Nothing else visible changed.
- **Accepted as built 2026-10-16** ("agreed with calls"): CV18-8 and CV21-1…5.
- **Since then:** the shared sync kernel and hotkey registry; sign-out keeps waiting sends; Done bound to what you saw; D.I. (Mike, develop); Live capsules and themes with Light in scope (maciej); ⌘K app-wide. The v2 spec and checklists were deleted 2026-11-26, with about 430 manual boxes never ticked.
- **This pass:** FX-A (UI), FX-B (client data) and FX-C (server and speed) are built on branches; CF-1…12 follow the calls; Calls has its own re-plan (call 20).
- **Proposed (call 30):** A and B land into `maciej` after his look. C goes out as a small release train, rehearsed on a fresh prod copy, then the next web and desktop release. Option b holds everything until the CF blocks are built.
- **The v2 spec's** tests, assumptions, blocks and Definition-of-Ready gate stay in `git show c2d4ad995^:specs/chat-v2.md`.
