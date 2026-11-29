# Spec: Mail v4: Spark's inbox at Superhuman's speed, joined to the work

> Status: **Draft** · Owner: maciej · Draft from /product-studio, 2026-11-28 · Related briefs: `.design/email/BRIEF.md`, `.design/email/DESIGN_BRIEF.md`
>
> **Design:** [Mail v4, final prototype](https://claude.ai/artifact/MXLu8cvtcMtALmJEm8WruS), source `.design/email-v4/prototypes/final.html`. Blind critics scored it **7.5** after three rounds (bar 8.0 not met; Usability 8, Craft 7, Platform 7, Character 8; every gate 10, no token drift). Design review 1 (2026-11-28) then put it on the real Moduo shell. Mail as built scores 6.7 under the same jury.
>
> **Decisions:** `.design/email-v4/REPLAN.md` §8, calls 1–63 with Maciej's answers. Later answers win (17 b, 20 c, 30 b, 34 c, 62 b). Numbers in brackets cite a call; **(A)** marks an agent's choice from round 2a/2b, deferred to by Maciej, confirmed for building, revisitable.
>
> **Builds on:** [mail-rebuild.md](./mail-rebuild.md) (MR-0…16: engine, store, outboxes), [mail-v3.md](./mail-v3.md) (MV-0…12), [mail-improve.md](./mail-improve.md) (MI-0…7), all shipped in v1.8.0. Mike's engine is the foundation; this spec changes it only where §Assumptions says so.
>
> **Frames:** `#id` is a state in final.html's switcher (`window.studio.states`); a UI section is built to match it. `2a:id` is a round-2a.html state the final switcher doesn't list (same frame code, kept in final.html's `V` table); take its content, and the shell follows §0.

## Scope

Mail v4 rebuilds the Mail screens around Maciej's answers: Full reading by default, four inbox layouts, Set aside with its answer-in-one-pass page, rich-text compose with templates, Send later from your computer, a switchable right panel (Contact first), an email and its task kept as one piece of work, Assign and Discuss in chat for a small team, agents that really triage, and Mail on the real 3×3 shell with the app-wide bottom bar. It closes all ten baseline holes (B1–B10, REPLAN §1.5) and the trust bugs (a failed list read looking like "clear", saved searches you can't remove, folder create/rename/delete never built).

It ships behind a `mail-v4` switch inside `/email` so today's Mail keeps working until every block is done; the last block turns it on and deletes the old screens. No new route, no IA change. Mail stays on your computer, Mac and Windows (39 a): no mail content goes to a server; only links (as today) and the agents' request queue (38 a) touch it.

## Product behavior & UX

The concept card (final.html, Why tab):

```
Idea:         Spark's inbox at Superhuman's speed, where every email can become, or join, the work it's about.
Core loop:    j/k down the list, ↵ to read, e to Done and the next email is open; r to reply with Send in view; t, ⇧S or s when it isn't done yet.
Signature:    The email and its work stay one piece: the line under the subject, the sender's open work beside it, and "Also mark the email as Done" when the task is finished, by you or a teammate.
Motion verb:  None on triage. The next email is already there; only menus and the toast fade.
100th use:    Simple list, Dense, the left panel's saved searches to narrow, and Set aside once a day to answer everything in one pass.
```

Visuals, copy and every state are in the frames; this section states the rules a picture can't. Where a frame's copy uses "·" or the Why tab still lists the check-in line or the rail's More, §0 wins.

### 0. Shell and copy rules (must follow; design review 1)

1. **Three separate panel cards** (left, centre, right) with the gaps and radius `FeaturePanelsShell` draws; never one box. *(#default)*
2. **Bottom bar, normal centre: icon-only** Search, Quick capture, New email; name and key only in the tooltip, as `global-bottom-bar.tsx` draws them. Mode rows keep label and key. *(#default, #selected)*
3. **One search: the bar's** (and `/`). No search icon in the list header or the left panel. *(#search)*
4. **No module cog, sync icon, "Mail" title row or New message button** in the left panel. Settings live in Settings → Mail (Connect account included); New is the bar's.
5. **Left panel bottom row is `SidebarFooter`:** Archived, Deleted, Spam (icon-only), and Recently seen (icon-only, at the right). The footer says "Archived"; everywhere else the verb is Done and the place is Archive (42 a). *(#default, #recent)*
6. **Selection uses Tasks' list-row look:** `--state-selected` tint plus the `--state-selected-edge` hairline, rounded. Left-panel places use the neutral `--state-active` fill with `aria-current`. No stripes or edge bars anywhere. Hover, keyboard cursor and selection look different from each other. *(#default, #hover)*
7. **No count line in the list header.** Counts live in the left panel and on tabs, and every count agrees (unread conversations).
8. **Copy:** no middle dot (·) anywhere in Mail's UI copy (use a comma, a colon or two sentences); "conversation", never "thread" (41 a); "on your computer", never "this Mac" (39 a); quiet by default: no catch-up or check-in line, and today's "came back while you were away" line goes (20 c).
9. **No motion on keyboard triage:** Done, j/k, Undo and every key-triggered move swap in the next frame; menus, sheets and the toast fade at the motion tokens; transitions name their properties (REPLAN §5.10, B4).
10. **Light and dark both get full care** (44 a), an exception to AGENTS.md's "light-mode tuning out of scope". Tokens only, no new tokens (Why tab).

### 1. Left panel (4 a, 62 b) *(#default, #first-run, #loading, #error, #offline, #long, 2a:inbox-acct, 2a:inbox-savedb)*

- **Places, in order:** Inbox (all accounts), New senders (only while the Screener is on), Set aside, Snoozed, Follow-ups (an amber dot when one is due), Drafts, Sent, Outbox (only while it holds mail; "1 failed" in amber when one failed) (A).
- **Accounts:** an eyebrow, then each account with its label-colour dot and unread count; its folders fold under a chevron. The account menu: address and "Google, synced 1 min ago", Sync now, Notifications (its mode), Signature, Account settings, "Remove from this computer…".
- **Saved searches:** an eyebrow, then each search; one already shown as a tab carries a tab mark. Its menu: Make a tab ("2 of 6 used", offered only while the inbox shows Tabs), Rename, Delete search. Removing and renaming update at once (REPLAN §5.9). Past six, "5 more".
- **States:** loading shows counts as skeletons with places usable; a failing account shows "Couldn't sync" under it and "last known 7" for its count; offline accounts read "Offline"; first run lists the places without counts and no Accounts or Saved searches.

### 2. The list (5, 6 a, 7 a, 43 a, 52 a, 54 a, 62 b) *(#default, #hover, #split, #sections, #cards, #simple, #grouped, #selected, #dense, #long, #empty, #loading, #error, #offline, #first-sync)*

- **Display** (the list header's only button besides the tabs), labelled as `#settings-mail` draws it: Layout = **Full** (default) or Split; Inbox = **Tabs** (a new person's) or Sections, Cards, Simple list; Density = Comfortable, Compact, Dense. Remembered per person; the same three in Settings → Mail → Display. (Round 2b called the inbox choice "Layout"; the drawing wins.)
- **Tabs:** Personal, your tabs (made from saved searches, up to 6), Notifications, Newsletters. Empty tabs hide. A tab made from a search has an × that removes it at once, with Undo in the toast (6 a, A). "+" makes a tab from a saved search. `[` `]` move between tabs.
- **Sections:** People, Notifications, Newsletters, then "Seen today" folded ("3 read and left in the inbox, folded"). Each header has its count and "Done all ⇧E". Past 50 a section folds ("Show 305 more in People") (A).
- **Cards:** People, Notifications, Newsletters as cards with their top 3, "Show all 7" and "Done all ⇧E". Dense keeps 3 rows per card (A).
- **Simple list:** every conversation newest first, nothing grouped except senders you grouped; no "Make a tab" (62 b, 2b); the left panel's places and saved searches are how you narrow it.
- **Row:** avatar with initials (an account ring only when there are two or more accounts), one unread marker, name and message count, the date slot, subject, snippet, and flags ("Task due Fri", "New reply", "Assigned to Tomasz", "PDF", the invite's time, "Agent draft", "4 grouped"). Screen readers hear the parts with commas ("Ana Ruiz, unread, 4 messages, …").
- **Hover** (54 a): the date swaps for Done, Snooze, Set aside, Task (Task has its own glyph); icons never cover the subject or snippet; tooltips read "Done (e)". They fit at Dense too.
- **Full** (52 a): Enter opens the conversation in place of the list; Esc returns with the row you left selected. **Split:** list and conversation side by side; the reader follows j/k.
- **Grouped sender** (7 a): one row per grouped sender or domain with "4 grouped"; opening it lists theirs with Back, "Done all ⇧E" and ⋯ (Ungroup, Group the whole domain, Grouped senders in Settings → Mail). 300 from one sender stay one row. *(2a:inbox-groupopen)*
- **Several selected** (48 a): x, ⇧-click or ⌘-click. Picked avatars turn into a check. The bar's mode row: "3 selected", Done e, Snooze s, Set aside ⇧S, Make tasks t, Move m, More ▾, Clear Esc. The right panel shows who: "3 conversations from 3 people" and "The bar's actions apply to all three. Esc clears." At 200: "200 conversations from 61 people" and "Most from GitHub (48), Stripe (31) and Linear (22)." The reader shows no second set of buttons. *(2a:inbox-multi200)*
- **Densities:** Comfortable two lines; Compact one 32 px line (MI); Dense one 28 px line, smaller avatar, no snippet, a fixed date slot (43 a, B3).
- **Clear:** "Personal is clear" and "Nothing waits for you here. 3 set aside, 2 snoozed.", the next snooze return and follow-up due, and key hints (g h Set aside, ] Next tab, c New email); the right panel shows Today. Shown once, quietly (A).
- **Loading:** skeleton rows shaped like real rows; tab counts as skeletons. **First sync:** "Bringing in the last 90 days: 2,140 of 6,800" with rows arriving; never "clear" (A).
- **Couldn't load** (REPLAN §5.8): a line "Northwind Studio's mail couldn't load. Its server didn't answer." with Retry; the rows that loaded stay, then "6 conversations from Northwind Studio aren't shown until it loads." A failed read never looks like a clear inbox.
- **Offline:** cached rows and the line "Offline since 10:42. Done, Snooze and sends are saved and go out when you're back. 2 waiting."
- **Long:** 300+ conversations, 120-character subjects, "Dana Whitfield, Alexandra Konstantinidou-Whitfield +38", tab overflow "+1".

### 3. The reader (2 b, 18 a, 28 a, 31 a, 40 a, 58 a) *(#reader, #reader-more, #reader-long, #newsletter, #invite, #finished, #split, 2a:reader-nothing, 2a:reader-loading, 2a:reader-error, 2a:reader-offline, 2a:reader-why, 2a:invite-nocal, 2a:invite-error, 2a:invite-offline, 2a:invite-recurring, 2a:invite-answered, 2a:invite-updated, 2a:invite-cancelled, 2a:invite-past)*

- **Toolbar on the email** (2 b): Back ("Inbox", Esc; Full only), then Done e, Snooze s, Set aside ⇧S, Reply r, Task t, ⋯; at the right "1 of 7" with previous and next. In Full, j/k inside an open conversation move to the next one (52 a).
- **⋯ menu:** Pin p, Remind if no reply w, Link to… l, Note n, Schedule ⇧C; Discuss in chat ⇧D, Assign to a teammate @; Reply all a, Forward f, Move to… m, Group mail from {sender}, Print or Save as PDF ⌘P. Today's Mute, Spam, Mark unread and Delete stay at its end (A, not drawn).
- **Under the subject:** one summary line ("Task: Hero photos, and 2 more") that opens Details (⌥4); no chip row (28 a, B10).
- **Conversation:** a 30-message conversation reads "30 messages from 7 people", folds older ones to "26 earlier", and shows collapsed rows as name, first line of substance and date; each open message has Reply, Forward and ⋯.
- **Newsletter:** "2 trackers blocked. Images load through Moduo. Details"; "Field Notes, weekly. You opened 2 of the last 10." with Unsubscribe; in dark mode the sender's HTML is dimmed with "Show original colours".
- **Why here?** stays (MI): "Why is this in Notifications?" under the subject opens its sheet with the reasons, "Move to Personal" and "Edit the rule".
- **Nothing open** (Split): "Nothing open" with j k move, ↵ open. **Body pending:** headers now, body skeleton. **Couldn't download:** "Couldn't download this email. Google's server timed out." Retry. **Not on this computer:** "This email's text isn't on this computer yet. It comes in when you're online." with the snippet.
- **Read ahead** (40 a): the next and previous bodies are fetched ahead, so j never shows a loading body.
- **A teammate finished** (58 a): "Tomasz finished this at 14:20: “Answer Dana's two questions”" with **Also mark the email as Done** (e) and Open task.
- **Invites** (31 a): a bar under the subject with the date, time, place and people ("Google Meet with Priya Raman and 3 others"), the clash ("overlaps Harbour Bank review") and Accept y, Maybe ⇧Y, Decline ⇧N. The right panel switches to Today on that date, titled by it ("Thu 27 Nov"), the invite dashed and "Not answered", the clashing event marked "overlaps the invite". Variants: no calendar ("Connect a calendar to answer here", the panel stays Contact); answer failed ("Your answer couldn't be sent to Priya. Google said: try again later." Retry); offline ("Accepted. Sends to Priya when you're back online"); recurring ("Accept which?" Only Thu 27 Nov ↵, Every Thursday); answered ("Accepted", Change); updated ("Priya moved it one hour later", "Was accepted" plus the buttons); cancelled ("Priya cancelled this event", Remove from calendar); past ("This was last week", no buttons). Answers go through Calendar's RSVP and show a reply already given there.

### 4. Composer (13 a, 14 a, 15 b, 16 b, 30 b, 53 a) *(#reply, #send-later, #templates, #snippets, #book, #new-email, #send-failed, #undo-send, 2a:composer-long, 2a:composer-uploading, 2a:composer-offline, 2a:composer-from)*

- **r** opens the reply under the last message with the cursor in the body (B2); the reader scrolls to it. Its **Send row sticks to the bottom of the reader** while you write (53 a): Send ⌘↵ (primary), Send & Done ⌘⇧↵, Send later ⌘⇧L, Template ⌘;, and the pop-out button.
- **Fields:** From (picker: each address with "sent to this", "alias" or the account name, and "The signature follows the address."), To, Cc, Bcc when used, Subject on a new email, and the saved status. A reply goes from the address the email was sent to, with that address's one signature (15 b, A).
- **Rich text** (13 a) on the Notes editor: a toolbar on selection (bold, italic, link, lists, quote, headings), markdown shortcuts kept, pasted or dropped images inline and resizable. Tables later.
- **Templates** (14 a), ⌘;: a picker ("Type to filter templates"), each listed with its blanks or files ("3 blanks", "+2 files"); a template fills subject, recipients, body and attachments, and its blanks ({first name}, {date}, fill-ins) are highlighted until filled; Tab moves to the next blank (A, not drawn).
- **Snippets** (`;;`) stay: the offer shows under the caret from a partial name; ↵ inserts.
- **/book** (30 b): inserts one of your booking links as a block ("moduo.app/b/northwind/rebrand, 1 hour, next 2 weeks"); with several links it asks which (A, not drawn). No Offer times in Mail.
- **New email** (c, ⌘N, or the bar's New): opens in the centre titled "New email" with Back. A Contacts group as a recipient shows its name and count ("Fjordline team (3)") and its people; an account's automatic Bcc shows as a chip "log@crm.example, added by this account" (16 b).
- **Uploading:** progress per file and "Sends when the upload finishes".
- **Failed send** (B7): one banner style on the draft, in Outbox and in the popped-out window. Size limit: "Couldn't send. The attachment is over Google's 25 MB limit." with Share as a link (primary) and Remove attachment; the status reads "In Outbox, not sent". Other failures: "Couldn't send. Google didn't answer." with Retry.
- **Offline:** "Offline. Send puts it in the Outbox; it sends when you're back online."
- **Undo send:** the toast "Sending to Ana Ruiz in 4 s" with a countdown and Undo ⌘Z, also after Send & next and from the popped-out window.

### 5. Popped-out draft (24 a) *(#popped, #windows-draft, 2a:composer-poppedfail)*

⌘⇧D (or the pop-out button) moves the draft into its own small window titled "Draft: Re: {subject}" so you keep triaging; "Put back ⌘⇧D" returns it to its conversation. The window has Send, Send later and Template, no Send & Done; "Closing keeps it in Drafts". Conversations never get their own window.

### 6. Send later and Outbox (17 b, 55 a) *(#send-later, #outbox, #quit, #sent-late, 2a:outbox-failed)*

- **Send later** (⌘⇧L) opens beside its button: Tonight 18:00, Tomorrow 9:00, Monday 9:00, Pick a time…, and states the condition: "Sends while Moduo is open on this computer. If it's closed or asleep then, it sends when Moduo next opens and says it was late."
- **Outbox:** each scheduled email as a row "To Ana Ruiz" with "Sends Mon 1 Dec, 9:00"; opened, its toolbar has Send now ⌘↵ and Change time ⌘⇧L. A scheduled send that failed: "Couldn't send at 9:00. Google asked you to sign in again." with Retry now.
- **Quitting** (⌘Q, or closing the last window on Windows) with an email due in the next 24 hours asks once: "Quit Moduo?", "1 email is scheduled for 9:00 tomorrow. It sends when you next open Moduo.", the due emails, then Quit and Keep open (↵, the default).
- **Late:** the sent email and its Sent row say "Sent 40 min late: your computer was asleep at 9:00. It went at 9:40."

### 7. Set aside (8 a, 9 a, 10 b, 48 a, 51 b) *(#set-aside, #set-aside-row, 2a:aside-empty, 2a:aside-loading, 2a:aside-error, 2a:aside-offline, 2a:aside-dense, 2a:aside-long)*

- ⇧S anywhere (row hover, toolbar, the selection row) takes an email out of the inbox with no date and without calling it done. g h opens Set aside.
- **The page:** "Set aside" with the hint "⌘↵ Send & next"; each email a card with its sender, subject, "set aside Mon", the message, and its reply box open ("Reply…", or the saved draft marked "Draft"). The active card is marked.
- **Selecting a card** (click or j) turns on the bar's mode (51 b: never before): Send & next ⌘↵ (primary), Skip j, Done e, Snooze s, More ▾, "1 of 3", Leave Esc. Send & next sends that reply (with the undo-send toast), marks the email Done so it goes to Archive (65 a), and moves to the next card.
- **States:** "Nothing set aside" with "⇧S on any email puts it here, to answer them all in one pass."; skeleton cards; a card's own failed-send banner; offline "In Outbox. It sends when you're back online."; Dense cards show the first 3 lines; 25 emails read "1 of 25" and scroll one card at a time.

### 8. Right panel (3 a, 45 a, 46 a, 56 a, 57 a) *(#contact, #switcher, #today, #task, #details, #note, #unknown, #narrow, 2a:panel-notask, 2a:panel-bot, 2a:panel-loading, 2a:panel-error, 2a:panel-offline, 2a:panel-long, 2a:panel-taskfail, 2a:panel-taskoffline, 2a:panel-narrowopen)*

- The app's `RightPanel` with its title-row dropdown. Views, in order: **Contact ⌥1** (opens first), Today ⌥2, Task ⌥3, Details ⌥4, Note ⌥5 ("after n"); then "Hide the panel ⌥0". It follows the focused email.
- **Contact:** name, role and company, address; "Open work with Ana" with its count; Next meeting; Recent mail; Company ("Client" or "Your team"); Open in Contacts. Unknown sender: "Not in your contacts", Add as contact, Same company, Mail with them. Automated sender: "Automated sender", "Mail from automated senders isn't offered as a contact.", their recent mail, Group mail from {sender}, Unsubscribe or block (B10). 40 open tasks: the top 5 and "Show all 40". Couldn't load: "Couldn't load Ana's details", "Contacts didn't answer. The email is fine.", Retry. Offline: "Offline, showing what's on this computer".
- **Today:** your day from Calendar, titled by its date with "4 events, 2 h free"; overlapping events side by side.
- **Task:** the task's title, Status, Due, Assignee, Project; "From email" with "New reply" and the excerpt; "When you complete this task: Also mark the email as Done"; Open in Tasks. No task yet: "No task for this email", "Make one and it stays connected: a new reply flags it, finishing it offers Done.", Make a task t. Made offline: "Made offline. It goes to Tasks when you're back online." Failed: the toast "Task couldn't be created. Tasks didn't answer." with Retry.
- **Details** (45 a): Task, Project ("12 emails"), People, Event, Note, Chat, "Your note on this email" (the private note, "Only you see this. Press n to make a real note in Notes instead."), History when an agent acted, and "Link to… l".
- **Note** (29 a, 57 a): after n, a Moduo note opens here with "← email": the subject as title, "Linked to this email, in Notes → Fjordline", the selected text quoted, then your writing; Open in Notes.
- **Narrow window** (46 a): below 1200 px the panel hides; the bar's right toggle brings it back over the reader; widening restores your setting.

### 9. Links to the work (26 a, 27 a, 30 b, 32 a, 33 a, 35 a, 36 a, 58 a, 61 a) *(#task, #details, #finished, #assign, #chat, #drag, #drop-channel, 2a:bar-capture, 2a:drag-linked, 2a:sheets-postfail)*

- **t:** a task linked to the email and its contact opens in the Task view; the row shows "Task due Fri"; a new reply shows "New reply" on the task and the row; completing the task offers **Also mark the email as Done**, the same words for your own task and a teammate's.
- **l (Link to…):** tasks, projects, notes, contacts, events. Linking a conversation to a project keeps its later replies linked; the project lists its emails (a Tasks view).
- **Schedule (⇧C):** makes an event with the email's people as guests and the subject as title, linked to the email.
- **Assign (@):** the sheet "Assign to a teammate": teammate and due date, a note, and the excerpt you choose ("Tomasz gets …"); "Tomasz gets a task with this note and excerpt. The email stays on your computer: he writes to Dana from his own mail. You'll see here when he's done."; Cancel, Assign ⌘↵. The row shows "Assigned to Tomasz".
- **Discuss in chat (⇧D):** the sheet: channel or person, the email card with its excerpt ("No excerpt yet. Select text in the email to add one."), "Teammates see the subject, the sender and the excerpt you pick. The email stays on your computer.", your message, Cancel, Post ⌘↵. Failed: "Couldn't post to #kestrel. Your message is kept." Retry.
- **Drag:** the preview carries a count ("Spring campaign: hero photos… and 1 more"); the right panel shows "Drop to link" targets (task, project, note, chat, contact) lit on hover; a drop links and toasts "Linked 2 emails to Hero photos" with Undo. A drop on a chat channel opens the Discuss in chat sheet; nothing posts until Post.
- **Quick capture (⌘⇧K):** offers the email as a chip "Link to: {subject}", noted "The email is offered, not linked, until you click it".

### 10. Search (6 a, 22 a, 49 a) *(#search, #search-empty, 2a:search-suggest, 2a:search-loading, 2a:search-offline, 2a:search-long)*

`/` or the bar's Search opens Mail's own search in the list header (the query, "Save as search", Close Esc); results fill the list. "4 results from all accounts on this computer". Suggestions as you type: last week (17–23 Nov), last month, has:pdf, has:image, has:attachment, larger:5mb, in:set-aside, in:snoozed, in:sent, recent searches; plain dates show their range. No results: "No results for “harbor crops”" and "Try one of these:" with alternatives. Streaming: "Searching… 2 so far". Offline: "Offline. Searching what's on this computer. Mail older than 90 days on Home isn't here yet." 2,000 results: "2,000 results, newest first", grouped by month, "Narrow with a date". Save as search adds it to the left panel. ⌘K keeps its app-wide Email group.

### 11. Bottom bar, modes and toasts (47 a, 48 a, 49 a, 50 a, 51 b, 59 b) *(#default, #selected, #set-aside-row, #web, #undo-send, 2a:bar-toast, 2a:bar-toasterr)*

- **Normal:** Search /, Quick capture ⌘⇧K, New email c, icon-only. Reading or writing never changes it; Send stays in the composer. First run: the same three; New opens Connect (A).
- **Modes, only two:** several selected, and Set aside after a selection. Esc ends a mode.
- **Toasts:** one at a time, above the bar's centre, never over the panel toggles; it leaves after Undo (B5). Every triage verb shows one with Undo ⌘Z ("Done, in Archive"). Errors: "Couldn't move 3 conversations. Google didn't answer." with Retry.

### 12. Other places (11 b, 16 b, 23 a, 63) *(#snoozed, #drafts, #sent, #new-senders, #recent, #subscriptions, #attachments, 2a:places-follow, 2a:places-empty, 2a:places-backfill, 2a:places-move)*

Each place is a list in the same row style: Snoozed ("Back tomorrow 9:00"), Follow-ups ("No reply, due today", "Remind Thu"), Drafts ("To Sam Oduya", "Agent draft"), Sent ("Send again opens a copy as a new draft"), New senders (Allow y, Block b, only here), Recently seen (g r: the last 20 you opened, "What you opened lately, wherever it went", "Done at 10:51, in Archive"), and Archive, Deleted and Spam from the footer. Each has its own empty line ("Nothing snoozed", "s on an email hides it until the time you pick."). An account's archive ends with "Mail before Sep 2023 isn't on this computer", "Bringing in 2021–2023: 4,120 of 9,800" and Load more history. Move (m) filters folders and offers "New folder “inv”"; folders can be created, renamed and deleted. Subscriptions and Attachments are drawn as places but leave the left panel (63 a): Subscriptions opens from the Newsletters tab's menu ("Manage subscriptions"), Attachments is search's "Files" filter (`has:attachment`) and lists files the way today's Attachments page does.

### 13. Agents (38 a, 60 a) *(#agents, 2a:agents-history)*

Only when an agent did something since you last looked, a line tops the inbox: "Claude did 12 things since 9:00: 7 Done, 3 snoozed, 2 linked, 1 draft" with Review and Undo all. Review lists each action with its own Undo (A). Drafts an agent wrote carry "Agent draft"; agents never send. Details shows the history ("Claude pinned it"). The line counts in neither Simple list's count nor the Dock badge. Agent actions show the agent's name in neutral; no AI colour or badge.

### 14. Settings and keys (19 a, 21 a, 25 b) *(#settings-mail, #settings-keys, #keys-sheet, 2a:settings-reconnect, 2a:settings-noacct)*

- **Settings → Mail:** Accounts and aliases (Manage; "Needs reconnecting. Google signed Moduo out on 24 Nov." with Reconnect; Connect another account); Display (Layout, Inbox, Density); Notifications per account (All, People, Priority people, None; the Dock badge follows); Writing (Signatures "One per address", Auto Cc / Bcc, Templates and snippets, Booking link from Calendar); Sorting (Screener, Rules, Priority people, Grouped senders, Blocked senders); On this computer (History kept: 90 days, 1 year, 2 years, All, with its size; Default mail app; Agents can read email bodies, per account, off); Out of office ("Set it with your provider", "Moduo doesn't send automatic replies", Open Gmail settings). No accounts: "No accounts on this computer" and Connect an account.
- **Settings → Keyboard:** Preset (Moduo, Superhuman / Gmail, Spark, Apple Mail), "Applies to every module's keys.", Mail's keys, "Changing single keys comes later, for the whole app."
- **`?` sheet:** "Mail's keys", "Preset: Moduo", grouped (Triage, Reply, Write, Make work, Move and find, Go to, Panel, App), "Change in Settings → Keyboard".

### 15. First run, web, Windows, notifications (23 a, 39 a, 59 b) *(#first-run, #first-sync, #web, #windows, #windows-draft, 2a:first-error, 2a:first-offline)*

- **First run:** "Bring your email into Moduo", "Your mail stays on your computer. Moduo links it to your tasks, calendar and contacts.", Gmail, Microsoft, iCloud and Other (IMAP) as real buttons, and the Screener offered once: "Screen new senders: mail from people you haven't written to waits until you allow it". Sign-in failed quotes the provider and offers Try again; offline: "Connect when you're online."; the right panel shows Today.
- **Web:** the left panel "Linked conversations"; the list "Your mail lives on your computer. Here: the conversations linked to your tasks, notes and contacts." with each row's link flag; the right panel Task; the bar Search and Quick capture only.
- **Windows:** the same layout; keys read Ctrl, Alt, Shift; window buttons at the right; the popped-out draft is an ordinary window; closing the last window counts as quitting (§6); the taskbar badge follows the notification setting.
- **Notifications** (no frame): per account; a click opens that conversation in Mail.

### 16. Keyboard map (Round 2a table as amended)

| Key | Does | | Key | Does |
| --- | --- | --- | --- | --- |
| j / k, ↵ | Next / previous, open (in Full, j/k move inside an open email) | | ⌘↵, ⌘⇧↵ | Send, Send & Done (on Set aside's page ⌘↵ is Send & next) |
| e, ⇧E | Done, not done | | ⌘⇧L | Send later |
| s, ⇧S | Snooze, Set aside | | ⌘⇧D | Pop the draft out / put it back |
| p, w | Pin, Remind if no reply | | `;;`, ⌘; | Snippet, template picker (not ⌘⇧T: the Notes editor's "make a task") |
| t, n, l | Task, Note, Link to… | | `/book` | Booking link (in the composer) |
| @ | Assign to a teammate | | ⇧C, ⇧D, ⌘P | Schedule, Discuss in chat, Print |
| r, a, f | Reply, Reply all, Forward | | y, ⇧Y, ⇧N | Invite: Accept, Maybe, Decline (y and b are Allow and Block only in New senders) |
| c, ⌘N | New email | | ⌥1…⌥5, ⌥0 | Contact, Today, Task, Details, Note; show or hide the panel |
| x | Select | | g h, g r | Go to Set aside, Recently seen (beside today's g chords) |
| [ ] | Previous / next tab (or section) | | / | Mail's search |
| z, ⌘Z | Undo | | ? | Mail's keys |

**Esc clears, in this order:** selection, then the composer, then the panel shown over the reader, then out of Full. Today's other keys stay (m, u, x, o, #, ⌫, ⇧J, ⇧K, ⌘A, F6, the g chords). ⌘1–⌘7 stay module switching. On Windows ⌘ reads Ctrl. Mail's ⌥ keys move onto the panel's own binding (both bind them today). The public shortcuts page changes with this build (e reads "Done").

## Edge cases

- **One account:** no account ring on rows.
- **A failed list read:** the error line and the rows that loaded; never "clear" (REPLAN §5.8).
- **First sync:** progress line, rows as they arrive; never "clear".
- **Every tab empty except one:** empty tabs hide; the last tab never hides (A, not drawn).
- **Removing a tab with ×:** no confirmation; Undo in the toast restores it in place.
- **Seventh tab:** Make a tab is disabled with "6 of 6 used" (A, not drawn).
- **Undo after the email moved place or tab:** the place opens and the conversation is selected (MI).
- **Done in Full on the last email:** back to the list, which shows its clear state (A, not drawn).
- **Set aside on an email already snoozed:** it leaves Snoozed; one place at a time (A, not drawn).
- **Send & next on the last Set aside card:** the email is Done (65 a), the mode ends (A) and the page shows "Nothing set aside".
- **Scheduled time passes while the computer sleeps:** sends on wake or next open, with the late note.
- **Quit with mail due more than 24 h away:** no question.
- **Quit with a draft popped out:** the draft is saved to Drafts; the window closes with the app (A, not drawn).
- **Two popped-out drafts:** each its own window (A).
- **Template with an unfilled blank at Send:** the blank stays highlighted and Send asks "Send with 1 blank unfilled?" (A, not drawn).
- **/book with no booking link:** the offer reads "No booking link yet" with Open Calendar (A, not drawn).
- **Group recipient with a member without an address:** the member is left out and named under the field (A, not drawn).
- **Recurring invite:** asks "Accept which?" before answering.
- **Invite with no calendar connected:** no buttons; Connect a calendar.
- **Dropping on a chat channel:** always the sheet; nothing posts by itself (61 a).
- **Discuss in chat with no excerpt:** the card posts subject and sender only (A).
- **Assigning to someone without Mail:** works; they get a task, never the email (36 a).
- **Teammate finishes the task after you archived the email:** the line shows when you open it; no Done offer (A, not drawn).
- **Agent action on a conversation you since moved:** your move wins; the agent's line counts what applied (A, not drawn).
- **Agent asked while your computer was off:** applied on next open, listed under "since {time}" (60 a).
- **Unknown or automated sender:** Contact offers Add as contact only for a person.
- **Contact with 40 open tasks:** top 5 and Show all.
- **Window under 1200 px with the panel open:** it hides; the toggle shows it over the reader; resizing up restores.
- **200 selected:** the bar acts on all; the panel summarises senders.
- **Offline:** triage, sends and answers queue with one line saying so; search covers what's on this computer.
- **Dense at 28 px:** hover icons still fit in the date slot; subjects never shrink to a character.
- **Long subject, 40-person conversation:** names truncate with "+38"; the subject wraps fully in the reader.
- **Reduced motion:** no fades (A).

## Acceptance criteria

Every UI criterion includes: a side-by-side screenshot matches the cited `#frame` (light and dark) on the fixture engine; for a `2a:` frame, the content matches and the shell follows §0.

- **AC1** — Mail sits in three separate panel cards with the bar under them; no single box. *(#default)*
- **AC2** — The bar's normal centre is three icon-only buttons with name and key in tooltips; there is no other search icon in Mail. *(#default, #search)*
- **AC3** — The left panel has no cog, sync icon, title row or New button; its bottom row is `SidebarFooter` with Archived, Deleted, Spam and Recently seen. *(#default)*
- **AC4** — Places, accounts and saved searches appear in the §1 order; Outbox and New senders appear only when they apply. *(#default, #outbox, #new-senders)*
- **AC5** — Selected rows use `--state-selected` with the edge hairline; places use `--state-active`; no stripe exists in Mail. *(#default)*
- **AC6** — Every count (Inbox, accounts, tabs) agrees, and the list header shows none. *(#default)*
- **AC7** — No Mail UI string contains "·", "thread" or "this Mac"; no check-in or "away" line exists. *(grep + #default)*
- **AC8** — Left panel loading, failing account, offline and first-run states render as drawn. *(#loading, #error, #offline, #first-run)*
- **AC9** — Saved searches can be renamed and deleted from their menu, and update at once; Make a tab shows only while the inbox shows Tabs. *(2a:inbox-savedb)*
- **AC10** — Display switches Layout (Full, Split), Inbox (Tabs, Sections, Cards, Simple list) and Density, remembers them per person, and a new person gets Full, Tabs, Comfortable. *(#default, #settings-mail)*
- **AC11** — Tabs show Personal, your tabs, Notifications, Newsletters; empty tabs hide; × removes a tab at once with Undo. *(#default, #long)*
- **AC12** — Sections, Cards and Simple list render as drawn, with "Done all ⇧E" and folding past 50. *(#sections, #cards, #simple)*
- **AC13** — Hover swaps the date for Done, Snooze, Set aside, Task, never over text, at every density. *(#hover, #dense)*
- **AC14** — Hover, keyboard cursor and selection are visibly different. *(#hover, #default)*
- **AC15** — A grouped sender is one row; opening it lists theirs with Done all and Ungroup. *(#grouped)*
- **AC16** — Selecting two or more shows the bar's mode row and the panel's summary; Esc clears. *(#selected)*
- **AC17** — Dense rows are 28 px, one line, no snippet, with the subject readable. *(#dense)*
- **AC18** — Clear, loading, first-sync, couldn't-load, offline and long states render as drawn; a failed read never shows "clear". *(#empty, #loading, #first-sync, #error, #offline, #long)*
- **AC19** — In Full, ↵ opens, Esc returns to the same row, and j/k inside move to the next email; Split keeps both. *(#default, #reader, #split)*
- **AC20** — The reader toolbar and ⋯ menu hold the §3 actions with their keys. *(#reader, #reader-more)*
- **AC21** — One summary line under the subject opens Details; no chip row. *(#reader)*
- **AC22** — A 30-message conversation folds to "26 earlier"; a newsletter shows tracker and unsubscribe lines and the dimmed/original toggle. *(#reader-long, #newsletter)*
- **AC23** — Body pending, couldn't download, not on this computer and nothing open render as drawn. *(2a:reader-loading, 2a:reader-error, 2a:reader-offline, 2a:reader-nothing)*
- **AC24** — j to the next email never shows a loading body on the fixture with read-ahead on. *(#default)*
- **AC25** — A teammate's finished task shows its line with Also mark the email as Done (e). *(#finished)*
- **AC26** — An invite shows its bar with y, ⇧Y, ⇧N and Today on that date with the ghost and clash; each of the eight invite variants renders as drawn. *(#invite, 2a:invite-nocal, 2a:invite-error, 2a:invite-offline, 2a:invite-recurring, 2a:invite-answered, 2a:invite-updated, 2a:invite-cancelled, 2a:invite-past)*
- **AC27** — r opens the reply with the cursor in the body, and the Send row stays visible while writing a long reply. *(#reply, 2a:composer-long)*
- **AC28** — Rich text, inline images and markdown shortcuts work; the sent email has HTML and a plain-text part. *(#reply)*
- **AC29** — ⌘; opens templates; a template fills all its parts and highlights its blanks. *(#templates)*
- **AC30** — `;;` offers snippets from a partial name; `/book` inserts a booking link. *(#snippets, #book)*
- **AC31** — A new email shows a group as recipient and the account's auto Bcc chip; Send again opens a copy. *(#new-email, #sent)*
- **AC32** — The From picker lists addresses and the signature follows the chosen one. *(2a:composer-from)*
- **AC33** — A size-limit failure offers Share as a link and Remove attachment; other failures Retry; the same banner shows on the draft, Outbox and the popped-out window. *(#send-failed, 2a:outbox-failed, 2a:composer-poppedfail)*
- **AC34** — Uploading and offline composer states render as drawn; the undo-send toast counts down. *(2a:composer-uploading, 2a:composer-offline, #undo-send)*
- **AC35** — ⌘⇧D pops the draft into its own window and back; closing it keeps the draft in Drafts. *(#popped)*
- **AC36** — Send later offers four choices and states its condition; the email waits in Outbox with its time. *(#send-later, #outbox)*
- **AC37** — A send due while the computer slept goes on wake or next open and shows the late note. *(#sent-late)*
- **AC38** — Quitting with mail due within 24 hours asks once, Keep open is the default. *(#quit)*
- **AC39** — ⇧S moves an email to Set aside without a date; g h opens the page with replies open. *(#set-aside)*
- **AC40** — Selecting a card shows the Set aside mode row; ⌘↵ sends and moves to the next card. *(#set-aside-row)*
- **AC41** — Set aside's empty, loading, failed, offline, dense and 25-email states render as drawn. *(2a:aside-empty, 2a:aside-loading, 2a:aside-error, 2a:aside-offline, 2a:aside-dense, 2a:aside-long)*
- **AC42** — The right panel opens on Contact; ⌥1–⌥5 switch views and ⌥0 hides it; the dropdown lists them in that order. *(#contact, #switcher)*
- **AC43** — Contact, Today, Task, Details and Note render as drawn, including unknown and automated senders. *(#contact, #today, #task, #details, #note, #unknown, 2a:panel-bot)*
- **AC44** — The panel's loading, error, offline, 40-task, no-task, task-failed and task-offline states render as drawn. *(2a:panel-loading, 2a:panel-error, 2a:panel-offline, 2a:panel-long, 2a:panel-notask, 2a:panel-taskfail, 2a:panel-taskoffline)*
- **AC45** — Below 1200 px the panel hides and its toggle shows it over the reader. *(#narrow, 2a:panel-narrowopen)*
- **AC46** — t links task, email and contact; a new reply flags both; completing the task offers Also mark the email as Done. *(#task)*
- **AC47** — l links to projects too, and later replies stay linked. *(#details)*
- **AC48** — ⇧C makes an event with the email's people, linked to the email. *(#reader-more)*
- **AC49** — @ opens the Assign sheet; Assign makes the teammate's task with note, due date and excerpt. *(#assign)*
- **AC50** — ⇧D opens Discuss in chat; nothing posts without Post; a failed post keeps the message. *(#chat, 2a:sheets-postfail)*
- **AC51** — Dragging shows a counted preview and drop targets; a drop links with Undo; a drop on a channel opens the chat sheet. *(#drag, #drop-channel)*
- **AC52** — Quick capture offers the email as a chip and links only when clicked. *(2a:bar-capture)*
- **AC53** — n makes a Notes note linked both ways and opens it in the panel. *(#note)*
- **AC54** — / and the bar's Search open Mail's search with suggestions, plain dates and file filters. *(#search, 2a:search-suggest)*
- **AC55** — Search's empty, streaming, offline and 2,000-result states render as drawn; Save as search adds to the left panel. *(#search-empty, 2a:search-loading, 2a:search-offline, 2a:search-long)*
- **AC56** — The bar changes only for the two modes; reading and writing never change it. *(#default, #reply)*
- **AC57** — One toast at a time, above the bar's centre, gone after Undo; every triage verb offers Undo. *(2a:bar-toast)*
- **AC58** — Snoozed, Follow-ups, Drafts, Sent, New senders and Recently seen render as drawn with their empty lines. *(#snoozed, #drafts, #sent, #new-senders, #recent, 2a:places-empty)*
- **AC59** — Folders can be created, renamed and deleted; Move filters and offers a new folder. *(2a:places-move)*
- **AC60** — Backfill progress and Load more history end an account's list. *(2a:places-backfill)*
- **AC61** — An agent's actions show one line with Review and Undo all; agent drafts are marked; agents can't send. *(#agents)*
- **AC62** — Settings → Mail holds every §14 section and works with no accounts and with a reconnect. *(#settings-mail, 2a:settings-reconnect, 2a:settings-noacct)*
- **AC63** — Settings → Keyboard switches presets for every module; the ? sheet links there. *(#settings-keys, #keys-sheet)*
- **AC64** — Notifications follow each account's mode; the badge follows it.
- **AC65** — First run shows the four providers, the Screener offer and its error and offline states. *(#first-run, 2a:first-error, 2a:first-offline)*
- **AC66** — On the web, Mail lists linked conversations and the bar has Search and Quick capture only. *(#web)*
- **AC67** — On Windows, Mail runs with Ctrl keys, the window's own buttons and the quit question on closing the last window. *(#windows, #windows-draft)*
- **AC68** — Every key in §16 works and appears in the ? sheet; Esc clears in the stated order.
- **AC69** — Keyboard triage plays no motion (lab motion p99 on key actions is 0 ms of animation).
- **AC70** — Tabs, places and rows carry spoken names with commas ("Personal, 2 unread"), never run together (B6). *(#default)*
- **AC71** — Gates: no serious axe rule on any lab state; token conformance Tight (no raw values, no drift); `bun run verify` green.
- **AC72** — With the `mail-v4` switch off, today's Mail works unchanged until cutover.
- **AC73** — One focus ring everywhere (house `--ring`), hover on the house state tokens, and the skip link never covers the workspace switcher (B9). *(#hover)*

**Baseline holes:** B1 → AC27, B2 → AC27, B3 → AC17, B4 → AC69, B5 → AC57, B6 → AC70, B7 → AC33, B8 → AC13, B9 → AC73, B10 → AC21, AC43.

## Tests that prove them

Left for `/s1`, which owns them (handoff step 1). Every AC above needs a row; the screenshot comparisons run in the lab (`e2e/lab/mail-lab.ts`) on the fixture engine.

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| (to be written by `/s1`) | AC1–AC73 | |

## Assumptions & technical decisions

1. **Build on Mike's engine.** MR's store, ops outbox, send outbox, classifier, rules and fixture stay; v4 adds port methods only where listed here. Each new port method gets a fixture implementation first (`features/email/testing/`), so every block is reviewable before the engine side lands; the real engine is a parallel Mike lane. Rejected: waiting on the engine before building screens.
2. **A `mail-v4` switch inside `/email`:** `localStorage["moduo:mail:v4"] = "1"` renders the new page in place of `MailPage`, beside today's `moduo:mail:engine` switch (`engine/behavior.ts`). Off by default until MV4-14 flips it and deletes the old screens. Rejected: a new route (AGENTS rule 7) and a build-time flag (can't be toggled per device for review).
3. **Review in the browser on the fixture engine:** `bun run dev:web` with `moduo:mail:engine = "fixture"`, `moduo:mail:v4 = "1"` and a `moduo:mail:fixture-scenario` per state. The fixture gains the v4 scenarios (one per `#frame`). **Desktop-only pieces** (the popped-out window, quit on ⌘Q, Dock and taskbar badges, notifications, default mail app, Windows chrome) are reviewed in `bun run dev:desktop` on the fixture; in the browser they get an in-page stand-in where cheap (the quit dialog through a scenario).
4. **Shell:** Mail moves onto `FeaturePanelsShell` and `SidebarFooter`, which it doesn't use today. It already uses `RightPanel` (`panels/side-panel.tsx`; v4 adds the five views and `usePanelStack` for "← email") and `useHideBottomBarTools` (the web view); it adds `useBottomBarModeOwner` for its two modes and claims the bar's Search with `onSearchRequest`.
5. **Below 1200 px the right panel hides (46 a).** `FeaturePanelsShell` only knows a 900 px sheet mode today (`BP_NARROW`); add a right-panel overlay rule at 1200 px that Mail opts into, ready to become the app-wide default with Calendar. Rejected: MI's 1180 px strip (no edge strips).
6. **Rich text on the Notes editor (Lexical), REPLAN §5.1.** Outgoing mail is HTML with a plain-text part from the same tree; inline images go as inline attachments. `MailDraftDoc` already has `html`; verify in code that the engine's send builds inline image parts (Mike if not). Rejected: a contentEditable composer.
7. **Templates are a new `email_settings_items` kind `template`**, so they sync like snippets: contract in `vocabularies.ts` plus the CHECK migration (Tier 2). Signatures stay one per address on the alias item (15 b). **Grouped senders** are a new kind `grouped_sender` in the same migration. **Auto Cc/Bcc** lives on the account's settings; verify in code whether the alias payload is open (no migration) or needs a field.
8. **Set aside is a local conversation state** like pinned: new op kinds `set_aside` / `unset_aside` in `MAIL_OP_KINDS` and `mail-local.json`, synced as an IMAP keyword where the server allows (REPLAN §5.4). Local store only, no Supabase migration. Needs Mike.
9. **Send later uses the send outbox:** `queue_send_at` and `notBeforeMs` exist for the undo window; verify in code that a chosen time survives quitting, that a past-due item sends on start, and that the sent message records "late by". The quit question needs a Tauri close hook and a "scheduled in the next 24 h" read. Needs Mike.
10. **Read ahead (40 a):** `PrefetchQueue` already orders opened, visible, newest; verify in code that the next and previous of the selection are first. Needs Mike if not.
11. **Densities and Display** extend Mail's behavior prefs (`MAIL_DENSITIES` gains `dense`; new `layout` (full, split) and `inbox` (tabs, sections, cards, simple) fields) in `user_preferences.email.behavior`, an open prefs blob: no migration. Verify in code.
12. **Group by sender** extends the newsletter grouping (`views/newsletter-groups.ts`) to any sender or domain. Verify in code whether grouping is computed in the store (Mike) or the UI.
13. **Search** adds plain dates and `has:` / `larger:` / `in:` to `search/query.ts`; verify in code that the engine's search filters attachment type and size (Mike if not). Mail's own search replaces MR-13's "`/` opens ⌘K" on Email; ⌘K keeps its Email group.
14. **Folder create, rename, delete** (C19–C23, answered yes, never built) and saved-search rename/remove are trust fixes, no call. Needs Mike for the server ops.
15. **The agents' request queue (38 a)** is Mike's (REPLAN §6, S–M): a Supabase table written by the MCP tools, applied by the engine on next sync, with Undo; drafts allowed, sending never; reading bodies opt-in per account. Tier 2. The agents line (60 a) builds on the fixture first.
16. **Mail on Windows (39 a)** is Mike's to size: the engine is Rust, so mostly packaging and keychain.
17. **Google sign-in out of Testing** (REPLAN §6): a console step for Mike; until then Google accounts ask to reconnect every 7 days and Mail shows Reconnect.
18. **Everything new kept on the computer** (Set aside, scheduled sends, popped-out drafts) lives in the mail store or joins the account-deletion erase (REPLAN §5.11, MOD-555).
19. **Keyboard presets (21 a)** need an app-wide remapping layer over `lib/hotkeys/registry.ts` that doesn't exist yet; presets only, no single-key changes.
20. **Popped-out draft:** a second Tauri window on the same engine, opened on `/email` with a draft parameter (no new route). Verify in code that drafts save from either window without a conflict.
21. **Cross-module, built against their current APIs** (verify each): Calendar's Today and RSVP state (C7), its booking-link list for `/book`, event creation with guests; Tasks' "New reply" signal, "Also mark the email as Done" on completion, assign and the report-back; Contacts' company, open work, next meeting and tag groups; Chat's `email_thread` reference card; Quick capture's source as an offer (`lib/capture-source`; verify it doesn't auto-link); Notes' editor inside the right panel.
22. **Agent's readings, revisitable:** 20 c removes today's "away" line too; 16 b keeps Bcc, groups and Send again and drops only the ⌘1–⌘5 field keys; × on a tab removes without asking but with Undo.
23. **Desktop-first:** Mail's engine stays desktop-only; the web keeps the linked-conversations page.

## Execution blocks

Ordered as Maciej's review steps: he reviews each block in the running app (`bun run dev:web`, fixture engine, `mail-v4` on) before the next starts. Each block: tests first, build, `bun run verify`, the `validator` subagent, then a side-by-side screenshot of every cited frame in light and dark. **Read first** for every block: §0, the block's frames (listed under the table), `docs/gotchas/email.md`, `docs/agents/designer-brief.md`.

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| MV4-1 | **Frame and left panel** (UI-only) | The `mail-v4` switch; the v4 page on `FeaturePanelsShell`; left panel places, accounts, saved searches, `SidebarFooter`; the bar's icon-only centre and Search claim; the fixture's v4 scenarios (one per `#frame`, Set aside included). | AC1–AC9, AC72, AC73 | — |
| MV4-2 | **The list** (UI; engine reads for grouping and Set aside on the Mike lane) | Rows, selection, hover, cursor, hover actions, tabs with ×, Display (Tabs, Sections, Cards, Simple list; Full/Split; Comfortable, Compact, Dense), grouped senders, several selected with the mode row, empty, loading, first sync, error, offline, long. | AC10–AC18, AC70 | 1 |
| MV4-3 | **The reader** (UI; read-ahead and RSVP need Mike and Calendar) | Toolbar on the email, ⋯ menu, Full first and Split, j/k inside, summary line, long conversations, newsletter lines, Why here, body states, teammate finished, invites with all eight variants. | AC19–AC26 | 2 |
| MV4-4 | **The composer** (Mike for HTML/inline images; Tier 2 migration for `template` and `grouped_sender`) | Sticky Send row, cursor in body, rich text on the Notes editor, templates (⌘;), snippets, `/book`, From picker, auto Bcc, groups, Send again, failed send, uploading, offline, undo send, pop-out (⌘⇧D). | AC27–AC35 | 3 |
| MV4-5 | **Right panel views** (UI plus cross-module reads) | Contact (with unknown and automated), Today, Task, Details, Note, the switcher and ⌥ keys, every panel state, the 1200 px rule; t, l, n, ⇧C wired to the views. | AC42–AC48, AC53 | 3 |
| MV4-6 | **Set aside and the modes** (Mike: `set_aside` op) | ⇧S everywhere, g h, the page with open replies, Send & next, the Set aside mode row, its states; the two modes and toasts. | AC39–AC41, AC56, AC57 | 4, 5 |
| MV4-7 | **Send later and Outbox** (Mike: scheduled send, late flag, quit hook) | The picker, Outbox rows and toolbar, failed scheduled send, late note, the quit question. | AC36–AC38 | 4 |
| MV4-8 | **Search** (Mike only if the engine lacks type/size filters) | Mail's own search, suggestions, plain dates, filters, every search state, Save as search. | AC54, AC55 | 2 |
| MV4-9 | **Places** (Mike: folder ops) | Snoozed, Follow-ups, Drafts, Sent, New senders, Recently seen, Archive/Deleted/Spam, empty lines, backfill, Move with folder create/rename/delete; Subscriptions and Attachments per call 63. | AC58–AC60 | 2 |
| MV4-10 | **Sheets and drag** (UI plus Tasks and Chat) | Assign (@), Discuss in chat (⇧D), drag with drop targets, drop on a channel, Quick capture's offer. | AC49–AC52 | 5 |
| MV4-11 | **Agents line** (Mike: the request queue, Tier 2) | The line with Review and Undo all, agent draft marks, history in Details, the per-account body setting. | AC61 | 2, 5 |
| MV4-12 | **Settings and keyboard presets** (app-wide layer; may split in two) | Settings → Mail rebuilt (§14), per-account notifications and badge, Settings → Keyboard with presets for every module, the ? sheet. | AC62–AC64, AC68 | 4, 9 |
| MV4-13 | **First run, web and Windows** (Mike: Windows engine) | First run and its states, the web page with its bar, Windows layout, keys and quit. | AC65–AC67 | 7, 12 |
| MV4-14 | **Cutover and close** | Switch on by default, old screens deleted, lab states and journeys, motion and axe pass, B1–B10 check, docs (`docs/decisions/email.md`, `docs/gotchas/email.md`, the public shortcuts page), then `/product-studio criticise email` against 7.5. | AC69, AC71 | all |

**Per block, "done when":** every AC it covers passes; `bun run verify` and the validator are clean (no BLOCKER/MAJOR); each cited frame's screenshot sits beside the build's, light and dark, with any difference listed and either fixed or raised as a call (never changed quietly); Maciej has reviewed it in the browser.

**Per block, frames to read first, then files likely touched:**
- **MV4-1:** #default, #first-run, #loading, #error, #offline, #long, #recent, 2a:inbox-acct, 2a:inbox-savedb. `routes/pages/email-page.tsx`, `features/email/engine/behavior.ts`, a new `features/email/v4/` page, `ui/mail-rail*.tsx`, `testing/fake-engine.ts`, `components/app/{feature-panels-shell,global-bottom-bar,sidebar-footer}.tsx`.
- **MV4-2:** #default, #hover, #split, #sections, #cards, #simple, #grouped, #selected, #dense, #long, #empty, #loading, #first-sync, #error, #offline, 2a:inbox-groupopen, 2a:inbox-multi200. `ui/mail-row*.tsx`, `ui/mail-tabs.tsx`, `ui/mail-states.tsx`, `shell/*`, `views/newsletter-groups.ts`, `engine/behavior.ts`.
- **MV4-3:** #reader, #reader-more, #reader-long, #newsletter, #invite, #finished, #split, 2a:reader-nothing, 2a:reader-loading, 2a:reader-error, 2a:reader-offline, 2a:reader-why, the eight 2a:invite frames. `reader/*` (toolbar, more menu, message stack, invite card, why-here), `panels/today-panel.tsx`.
- **MV4-4:** #reply, #send-later (picker only), #templates, #snippets, #book, #new-email, #send-failed, #undo-send, #popped, #sent, 2a:composer-long, 2a:composer-uploading, 2a:composer-offline, 2a:composer-from, 2a:composer-poppedfail. `compose/*`, `features/notes/editor/*` (reuse), `@contracts` vocabularies plus a migration, `apps/desktop/src-tauri/src/mail/send/` (Mike).
- **MV4-5:** #contact, #switcher, #today, #task, #details, #note, #unknown, #narrow and §8's 2a:panel frames. `panels/*`, `panel-views.ts`, `components/app/right-panel.tsx`.
- **MV4-6:** #set-aside, #set-aside-row, #selected, the six 2a:aside frames, 2a:bar-toast, 2a:bar-toasterr. `@contracts/mail` op kinds, `mail-local.json`, the engine store (Mike), a Set aside page, `components/app/bottom-bar-mode.ts`.
- **MV4-7:** #send-later, #outbox, #quit, #sent-late, 2a:outbox-failed. `compose/outbox-view.tsx`, `apps/desktop/src-tauri/src/mail/send/` and the app's close hook (Mike).
- **MV4-8:** #search, #search-empty, 2a:search-suggest, 2a:search-loading, 2a:search-offline, 2a:search-long. `search/*`, `components/app/search-events.ts`.
- **MV4-9:** #snoozed, #drafts, #sent, #new-senders, #recent, #subscriptions, #attachments, 2a:places-follow, 2a:places-empty, 2a:places-backfill, 2a:places-move. `ui/mail-places.tsx`, `ui/mail-move-dialog.tsx`, `views/*`.
- **MV4-10:** #assign, #chat, #drag, #drop-channel, 2a:sheets-postfail, 2a:drag-linked, 2a:bar-capture. `commands/spine.ts`, sheets in `features/email/v4/`, Chat and Tasks entry points.
- **MV4-11:** #agents, 2a:agents-history. MCP tools and a migration (Mike), the engine's drain, the agents line.
- **MV4-12:** #settings-mail, #settings-keys, #keys-sheet, 2a:settings-reconnect, 2a:settings-noacct. `features/settings/*`, `lib/hotkeys/*`, `ui/mail-legend-dialog.tsx`.
- **MV4-13:** #first-run, #first-sync, #web, #windows, #windows-draft, 2a:first-error, 2a:first-offline. `ui/email-web-view.tsx`, `ui/email-connect-dialog.tsx`, desktop packaging (Mike).
- **MV4-14:** every frame above, for the lab and the side-by-side pass.

**Lab:** `e2e/lab/mail-lab.ts` gains every `#frame` id above as a state on the fixture engine, the windows 1024×700 and 1440×900, and journeys `mail4-triage` (j, ↵, e, Undo in Full), `mail4-reply` (r, write, ⌘↵ with Send in view), `mail4-set-aside` (⇧S three, g h, Send & next twice) and `mail4-send-later` (⌘⇧L, Outbox, Send now), so the build is measured against the prototype's 7.5.

## Out of scope

- A server copy of mail; mail on the web beyond linked conversations; a phone app (39 a).
- Shared conversations and comments on emails (34 c); shared inboxes (37 b, its own plan later).
- Offer times and a Schedule view in Mail (30 b; offering stays in Calendar).
- Out-of-office replies (25 b; the provider's page).
- Per-conversation priority (12 b); several signatures per address (15 b); ⌘1–⌘5 field keys (16 b).
- A check-in or catch-up line, check-in times (20 c); "show done in the inbox" (11 b).
- A conversation in its own window (24 a, drafts only).
- Changing single keys (21 a, presets only); right-panel strips or rails (46 a).
- Send later that fires while the computer is off (17 b, no server).
- New top-level routes or IA changes; mobile layouts.
- Depth ceiling: Mail matches Spark's feature set at Superhuman's speed and links to the work; it doesn't become a help desk or a CRM.

---

## Definition-of-Ready gate

> **/s2 must not start a block until this is all true.**

- [ ] **Scope, Product behavior, Edge cases, Acceptance criteria** are all filled and unambiguous.
- [ ] **Every acceptance criterion has at least one test** in *Tests that prove them*, with its plain-English note.
- [ ] **Open questions is empty**: every product question is answered, every technical unknown is researched and recorded under *Assumptions & technical decisions*.
- [ ] **Data model is named and Supabase-first** (or a deliberate exception is recorded): mail stays in the local store; new Supabase pieces are the `template` and `grouped_sender` kinds and the agents' request queue.
- [ ] For a **module feature**: spine wiring (links, attach, drag, @, notifications, activity, tags), MCP tools (38 a's triage and drafts) and the dashboard widget are enumerated per `docs/moduo-module-contract.md`.
- [ ] **Execution blocks** are decomposed, sequenced, and each is context-sized and self-contained.
- [ ] **Design constraints acknowledged**: tokens only, shadcn-wrapped primitives, `docs/DESIGN_RULES.md` R1–R10, §0.
- [ ] **Manual-test surfaces identified** for the PR body's "Test this": the browser on the fixture per block, the desktop app for the desktop-only pieces.

When all boxes are checked, state: **"Ready to execute."**

## Open questions

Calls 63 to 65 were answered on 2026-11-28 (REPLAN §8), all **a**: Subscriptions opens from the Newsletters tab's menu ("Manage subscriptions") and Attachments is the search's "Files" filter (`has:attachment`), with no left-panel rows; the shared bottom bar drops "·" between mode actions for every module; Send & next marks the answered email Done (Archive), like Send & Done.

## Engine and server lane (Mike)

What the real engine or server must do for a block's fixture-first UI; each port addition is optional, and the UI degrades quietly without it.

- **MV4-2, `MailListPage.unavailable?: { accountId: string; count: number }[]`** (`lib/runtime.types.mail-engine.ts`): on a list read, the accounts whose part of the list couldn't be read (a failed sync, a store that couldn't load) and how many conversations each would add, last known. The list keeps the rows that loaded and says "6 conversations from Northwind Studio aren't shown until it loads." Without it the list shows the couldn't-load line (from the account's `syncState: "error"`) and the rows it has, no count.
- **MV4-2, `MailAccount.firstSyncCounts?: { done: number; total: number } | null`**: during the first sync, messages brought in so far of how many, for "Bringing in the last 90 days: 2,140 of 6,800". Without it the line has no numbers and the bar follows `backfillProgress`.
- **MV4-2, grouped senders** (Assumption 7): grouping is computed in the UI from loaded rows (`views/newsletter-groups.ts`, `foldGroupedSenders`); which senders and domains are grouped is kept on the device (`v4/grouped-senders.ts`, `moduo:mail:grouped-senders`) until the `grouped_sender` settings item kind lands (contract in `vocabularies.ts` plus the CHECK migration, Tier 2). Then the store reads and writes it there.
- **MV4-2, a saved search shown as a tab**: stored as `tab: true` in the `saved_search` item's open value (no migration). A tab's rows are `engine.search` over the Inbox (`in:inbox`, not snoozed), up to 500; the engine's lists and counts don't know these tabs.
- **MV4-2, Display** (Assumption 11): `layout` (full, split), `inbox` (tabs, sections, cards, simple) and `density: "dense"` live in `user_preferences.email.behavior` (open blob, no migration). Nothing for the engine.
- **MV4-2, Set aside**: the `email.set-aside` key (⇧S), the row's hover action and the bar's mode action are wired to that one intent; MV4-6 makes it work (below).
- **MV4-3, `MailEngine.readAhead?(threadIds: string[]): Promise<void>`** (40 a, AC24): the open email's next and previous; their bodies download right after the opened one's and before the visible rows' (a priority between `Opened` and `Visible` in `mail/bodies` `PrefetchQueue`). The same call re-queues a body whose download failed (the reader's Retry). Without it the reader still reads the neighbours ahead (a per-engine cache), so j shows them at once when their bodies are already here.
- **MV4-3, `MailMessage.bodyError?: string | null`**: a failed body download in the server's words ("Google's server timed out."), cleared when it lands. The reader says "Couldn't download this email. {bodyError}" with Retry. Without it a body that never comes stays on its skeleton.
- **MV4-3, `MailMessage.imagesProxied?: boolean`**: the message's remote images load through a Moduo image proxy, so the sender can't see the open. The engine must hand back the message with its image URLs already rewritten to the proxy: the reader loads images on this flag, so a bare `true` over sender URLs would load them straight from the sender. With it a newsletter reads "2 trackers blocked. Images load through Moduo." Without it (today's engine) the reader keeps today's tracker bar inside the message (Load images, Always) and never claims the proxy.
- **MV4-3, invites:** `MailInviteInfo` gains optional `recurrence` (the rule in words, "Every Thursday from 27 Nov"), `attendees` (people besides the organizer), `previousStartMs` (an update moved it) and `answeredAtMs` (when you answered, here or in Calendar, which `myStatus` must reflect). `rsvp(threadId, messageId, answer, opts?: { scope?: "one" | "all" })`: "Only Thu 27 Nov" answers that occurrence (iTIP `RECURRENCE-ID`), "Every Thursday" the series. A failed send rejects with the provider's words ("Google said: try again later."); offline it queues and resolves.
- **MV4-3, Calendar (no RSVP API in `features/calendar` yet, so answers go through the mail engine):** whether a calendar that can answer invites is connected (else "Connect a calendar to answer here"), the events on the invite's day (the clash and the right panel's Today on that date), and removing a cancelled invite's event ("Remove from calendar" is wired to a named no-op, `removeFromCalendar` in `v4/use-v4-reader.tsx`). The `v4` fixture stands in for all three (`v4Calendar`, the `inviteNoCal` scenario).
- **MV4-3, Tasks:** who finished the email's task and when (58 a), for "Tomasz finished this at 14:20" and "Also mark the email as Done"; the summary line's task, assignee and link count. The fixture's `v4Extras` stands in; outside it the summary line reads the spine's links.

- **MV4-4, inline images (`MailOutAttachment.contentId?: string`, `lib/runtime.types.mail-compose.ts`):** a pasted or dropped image is staged like any attachment and carries `contentId`; the draft's HTML names it `<img src="cid:{contentId}">`. The engine must send such attachments as inline parts (`Content-ID: <{contentId}>`, `Content-Disposition: inline`) inside `multipart/related` around the HTML (`mail/send/mime.rs` has no inline or cid handling today; it already sends `alternative_plain_html`, and the composer fills both `html` and `text` from one Lexical tree). Until it does, the image goes out as an ordinary attachment and the HTML's `cid:` reference shows broken in the recipient's client.
- **MV4-4, `MailComposeEngine.scheduleSend?(input: { draftId: string; sendAtMs: number }): Promise<MailSendHandle>`** (17 b): queues the draft in the send outbox with `not_before = sendAtMs`, state "scheduled", sent by this computer while Moduo is open; `undoSend(outboxId)` hands it back before then. MV4-7 builds on it (Outbox rows, Change time, the late note, the quit question). Without it the composer shows no Send later and ⌘⇧L does nothing.
- **MV4-4, `MailComposeEngine.shareAttachmentLink?(input: { accountId: string; id: string; filename: string }): Promise<{ url: string }>`** (B7): uploads a staged attachment (the one over the provider's limit) and answers a link to it; the composer removes the file and adds "{filename}: {url}" to the body. Needs a storage home (AT-1's bucket or a mail one) and erasure. Without it the size banner offers only Remove attachment.
- **MV4-4, `MailComposeEngine.stageAttachmentProgress?(bytes: Uint8Array, onProgress: (loaded: number) => void): Promise<string>`** (2a:composer-uploading): `stageAttachment` with progress, for the per-file bar ("18 of 42 MB") and "Sends when the upload finishes". Without it a file shows once staged, without a bar.
- **MV4-4, settings kinds `template` and `grouped_sender`** (contract in `vocabularies.ts`; migration `20261128190000_email_settings_template_grouped_sender.sql`, only the kind CHECK widens): a template's value is `{ name, subject?, to?: string[], cc?: string[], body, files?: { filename, size }[] }` with `{blanks}` in subject and body. A template's files can't ride in the item (values cap at 64 KB): they need a store (engine staging or Supabase storage) and an id the composer can attach; today the composer adds them as named stand-ins (`template-file:{templateId}:{filename}`), which only the fixture can send. Settings → Mail → Templates (an editor) is not built. The draft's HTML marks a template's blanks with `<span data-moduo-blank="filled|open">` so they come back when the draft reopens; the sent HTML carries the mark (no style), and an open blank sent anyway goes out as its words ("blank: status"). The engine may strip `data-moduo-blank` when it builds the MIME. Grouped senders move from the device (`v4/grouped-senders.ts`) to `grouped_sender` items once the migration is live.
- **MV4-4, automatic Bcc:** `autoBcc: string[]` on the alias settings item (an open value, no migration), added to a new email or a forward (not a reply, as #reply draws it), shown as "added by this account" and removable per email; a saved draft keeps its Bcc as saved. Settings → Mail → Writing → Auto Cc / Bcc (where you set it) is not built; the v4 fixture's Northwind alias carries `log@crm.example`.
- **MV4-4, Contacts groups:** Contacts has no groups (or tag-group) API for Mail; the composer takes `composeGroups` (`{ id, name, members: { name, email }[] }`) and the v4 fixture stands in with "Fjordline team (3)". A member without an address is left out and named under the field.
- **MV4-4, `/book`:** Calendar has no list of every booking link for Mail; the real runtime offers the first open one (`calendar.firstOpenBookingLink` + `calendar.bookingLink`), the fixture two. Several links ask which (A, not drawn).
- **MV4-4, popped-out draft (desktop):** a second Tauri window on the same engine, opened on `/email` with a draft parameter, mounting `V4PoppedDraftContent` with the composer in `popped` mode (`v4/popped-draft.tsx`). The browser has an in-page stand-in window. Both windows must save the same draft without a conflict (Assumption 20).
- **MV4-5, `MailEngine.threadNote?(threadId: string): Promise<string | null>` and `MailEngine.setThreadNote?(threadId: string, text: string): Promise<void>`** (45 a, Details' "Your note on this email"): a private note kept with the conversation in the mail store on this computer, never synced or sent; blank text clears it. It joins the account-deletion erase (Assumption 18). The fake engine keeps it in memory, seeded from the v4 world (`v4:t1` "Ana prefers a call before 11:00."). Without the methods Details leaves the section out.
- **MV4-5, Contacts for the Contact view:** Contacts has no read for Mail of a person's company kind ("Client" or "Your team"), an unknown sender's company with its size ("Fjordline Ferries, 4 people"), or the full count of open work behind the top five ("Show all 40"). Today the real runtime reads the who-card's facts (`whoFor`: role, company, open-task count, next meeting) and the side panel's (`contactDetailFor`: the open tasks and meetings linked to the contact). "Your team" is a guess from the address sharing a domain with one of your accounts; an unknown sender gets no company. Contacts should answer by address: `{ company, companyKind, companySize, openCount, openWork (top 5), nextMeeting }`. The v4 fixture stands in (`v4ContactWorld` in `testing/v4-fixture.ts`), with Dana's forty tasks under the `panelLong` scenario. The who-card's and detail's reads swallow link errors today, so "Couldn't load Ana's details" shows only when the read itself rejects (the `panelError` scenario stands in).
- **MV4-5, the note `n` makes:** the note is created through `notesV2.create` (titled with the subject) and its first document seeded once with `notesV2.seedDoc` (the title line, then the selected text as a quote), then linked to the email's ref. It lands at the root of Notes, so the Note view says "in Notes → Inbox". The frame's "Notes → Fjordline" needs Notes to file a note made from an email under the page of the email's project (or the person's company): a Notes rule with Mike's ref, not Mail's. Today's Mail's `n` used to fail on the read-only legacy `notes.create`; it now goes through the same `notesV2` path.
- **MV4-5, Tasks:** "New reply" on the email's task (when a reply comes after the task was made), who assigned it and the task made offline ("Made offline. It goes to Tasks when you're back online.") have no Tasks signal for Mail; the v4 fixture stands in (`v4Extras` and the `taskOffline` scenario). The Task view's check sets a real task to the state asked for (`completeTask(taskId, done)` over `TaskCommands.toggleDone`, read through `taskCategoryOf`, so a task in any Done-category status shows checked and is never reopened by mistake), and with "Also mark the email as Done" on, Mail's Done follows. Details' project email count ("12 emails"), an event's time, the chat line and History aren't in the email's links for Mail yet (`factsFromLinks` leaves them out); the v4 fixture draws them. History waits for the agents' queue (MV4-11).
- **MV4-5, `n` quoting an HTML email:** the quote is the text you had selected in the reader, read from the page's selection. An HTML body renders in a sandboxed iframe without `allow-same-origin` (`reader/message-card.tsx`), so the page can't see a selection made there: today only a text body's selection is quoted, and an HTML one makes the note without a quote. Closing it needs the reader's iframe reporter to post its selection to the page (no scripts run in the body, so this is the reader's own frame code), not a looser sandbox.
- **MV4-5, ⇧C (AC48):** Schedule asks first (a proposed call): a Google calendar emails an event's guests the moment it's created, so ⇧C opens a step under the reader's toolbar (`v4/schedule-confirm.tsx`) listing everyone on the conversation but you, the newest message's people checked, the rest unchecked, addresses outside your accounts' own domains marked "outside" and, past ten, "+N more". Create and invite (↵) makes the event through Calendar's `createEvent` with only the checked guests as `attendees`; Create without guests makes it with none; Esc makes nothing. With any outside guest the email's text stays out of the event's description (the subject and the link back to the email stay). Calendar has no new-event form Mail can open prefilled (its composer lives in the Calendar page, `features/calendar/ui/calendar-composer.tsx`); if Calendar gains one, ⇧C should open it instead.
- **MV4-6, Set aside (Assumption 8), `MailEngine.setAside?(input: { threadIds: string[]; on: boolean }): Promise<MailApplyOpResult>`** (`lib/runtime.types.mail-engine.ts`): `on` takes conversations out of the Inbox (and Snoozed) with no date and without calling them done; `on: false` puts them back in the Inbox. Applied locally in the same call; its op ids undo through `undoOp` like `applyOp`'s. One place at a time: Done, Delete, Spam, Move and Snooze take a conversation out of Set aside, and Set aside clears a snooze. A set-aside conversation counts toward no Inbox number. With it come **`MailView` `{ kind: "set_aside" }`** (listed newest first; view key `set_aside`, emitted in `threads_changed`) and **`MailThreadRow.setAsideAtMs?: number | null`** (when, for "set aside Mon"; null when not set aside). The engine should land these as the op kinds `set_aside` / `unset_aside` in `MAIL_OP_KINDS`, `mail-local.json` and the Rust `OpKind` in one change (the TS-only `MailAsideOp` type in the port stands in until then; the contract wasn't touched because `contracts.rs` pins the enum to the JSON and `cargo test` would fail), kept in the store and synced as an IMAP keyword where the server allows (REPLAN §5.4), and joined to the account-deletion erase (Assumption 18). Without `setAside` Mail shows no Set aside place, hover action, bar action or `g h`, and ⇧S does nothing. The fake engine has it in the `v4` world only (`testing/fake-engine-aside.ts`).
- **MV4-6, a reply waiting in the Outbox on a Set aside card**: the card reads "In Outbox. It sends when you're back online." from the row's existing `outboxState`, which the engine must set on the conversation while its send waits (it is set only by the fixture today, `offline` beside `v4`).
- **MV4-6, a saved draft per conversation**: each Set aside card's closed box shows the newest saved draft whose `threadId` is the card's (`MailComposeEngine.listDrafts()`), and a failed one's banner from its `doc.lastError` with Retry (`queueSend` again). Opening a draft in the v4 composer no longer saves it (the editor's settling update is no change), so a failed draft keeps its reason until it's edited or retried; the Rust store's "a save clears the failed reason" rule is unchanged.
- **MV4-6, failed triage in v4**: today's failed-actions bar isn't drawn in v4; a failed op shows one toast, "Couldn't move 3 conversations. Google didn't answer." with Retry (`retryOp`), named by the first conversation's account. Nothing new for the engine; `MailOpRecord.lastError` should keep the provider's words.

- **MV4-7, the Outbox reads the compose port** (`listOutbox`, `getDraft` for each item's body, and `listDrafts` for the drafts whose send failed): a failed send goes back to Drafts with its reason (`fail_send`), and the composer and the left panel call it "In Outbox, not sent" / "1 failed", so it is listed there too. Rows are `outbox:<outbox id>` or `outbox-draft:<draft id>`, never conversations: the triage keys, hover actions, picking and dragging leave them alone. The engine's own `listThreads({ kind: "outbox" })` rows (the reply's conversation id) aren't read in v4. The left panel's count and "1 failed" come from the same list; the engine should emit `counts`/`threads_changed` when a scheduled send goes, fails or is moved, so the place re-reads (v4 also re-reads at the next send time and after every compose change).
- **MV4-7, `MailOutboxItem.scheduledForMs?: number | null`** (`lib/runtime.types.mail-compose.ts`): the time picked with Send later, set by `scheduleSend` and kept while retries rewrite `not_before_ms`, for "Sends Mon 1 Dec, 9:00" and the late note. Null for a plain send (the undo window, waiting offline).
- **MV4-7, `MailDraftDoc.scheduledForMs?: number | null`**: when a scheduled send fails back to Drafts (`fail_send`), the draft keeps the time it was due, for "Couldn't send at 9:00. Google asked you to sign in again." (a refused sign-in reads that way; `invalid_grant`, `535` and "sign in" in the reason are read as one). A save or a new send clears it.
- **MV4-7, Send now, Change time, Retry now, Edit** compose from today's port, no new method: Send now is `undoSend` then `queueSend` (with the undo window and its toast; Undo puts a scheduled email back at its time with `scheduleSend`); Change time is `undoSend` then `scheduleSend`; Retry now saves the failed draft without its reason, then `queueSend`; Edit is `undoSend` and opens the draft. So **`undo_send` must take a scheduled row at any time before it goes** (today it matches `state = 'pending'`; a scheduled send is pending with a future `not_before_ms`, so this holds if scheduling uses that state), and must keep working for a row waiting offline. Without `scheduleSend` the Outbox has no Change time.
- **MV4-7, the scheduled send itself** (17 b, Assumption 9): `scheduleSend` must survive quitting (the outbox row is in the store) and a row whose time passed while Moduo was closed, asleep or offline sends on the next start or wake, then records it on the sent message and its conversation: **`MailMessage.sentLate?` and `MailThreadRow.sentLate?: { scheduledForMs, sentAtMs, why: "asleep" | "closed" | "offline" }`** (`lib/runtime.types.mail-engine.ts`) when it went more than two minutes late. The reader says "Sent 40 min late: your computer was asleep at 9:00. It went at 9:40." and the Sent row carries "Sent 40 min late". The `sentLate` fixture scenario stands in on `v4:se1`. Without the field, nothing says it was late.
- **MV4-7, the quit question (AC38, AC67):** Rust owns both quit gestures today (`apps/desktop/src-tauri/src/lib.rs`: the custom Quit menu item for ⌘Q and the tray's Quit go through `quit_gate`, after `quit_reminder_notice` and the confirm-before-quit dialog; closing a window raises `WindowEvent::CloseRequested`). Mike adds Mail to that gate: when the send store holds a scheduled row due within 24 hours (the store can answer it itself: `not_before_ms <= now + 24 h`, scheduled), the gate keeps the app open and emits an event to the main window (for example `mail://quit-requested`); the page answers with `useV4QuitGuard().request()` from `v4/use-v4-outbox.tsx`, which shows the question (`v4/quit-dialog.tsx`: "Quit Moduo?", the line, the due emails, Quit and Keep open ↵) and on Quit invokes the app's exit. One question per quit: when Mail asks, the reminder notice and the confirm dialog don't ask as well. On Windows, closing the last window counts as quitting and asks the same; when keep-in-menu-bar only hides the window, nothing asks. Nothing in the web app hooks quitting; the `quit` fixture scenario opens the question on load for review.
- **MV4-7, Send later's confirmation:** after the picker, a toast says when it goes ("Sends Mon 1 Dec, 9:00") with Undo, which takes it back (`undoSend`) and reopens the draft. Nothing new for the engine.

- **MV4-8, the v4 query fields (`MailSearchQuery`, `lib/runtime.types.mail-engine.ts`):** `fileKinds?: ("pdf" | "image")[]` (`has:pdf`, `has:image`: a message with a file of each kind, by MIME type or extension), `largerThanBytes?: number | null` (`larger:5mb`: a message with a file bigger than that) and `place?: "snoozed" | "set_aside" | null` (`in:snoozed`, `in:set-aside`). The parser (`search/v4-query.ts`, Mail-only; ⌘K's `query.ts` is untouched) sets `hasAttachment` beside the file fields, so an engine that ignores them returns a wider set, never a narrower one. The Rust `SearchQuery` is `serde(default)` without `deny_unknown_fields`, so it ignores the new fields today: the UI therefore offers `has:pdf`, `has:image` and `larger:` only when **`MailEngine.searchFilters?: { fileKinds?: boolean; largerThan?: boolean }`** says the engine filters on them (absent, the tokens stay plain words), and `in:set-aside` only with `setAside`. `in:snoozed` and `in:set-aside` are also kept to rows whose `snoozedUntilMs` / `setAsideAtMs` say so, whatever the engine returns. Plain dates ("last week", "last month", today, yesterday, this week, this month, this year, last year) map to the existing `afterMs` / `beforeMs` on the person's clock and week start: nothing new for the engine.
- **MV4-8, `MailEngine.searchStream?(input: MailSearchInput, onRows: (rows: MailThreadRow[], done: boolean) => void): () => void`** (2a:search-loading): `search` that reports its matches as it finds them: every match so far, newest first, then `done: true`; the return value cancels. Mail asks for up to 2,001 (it lists 2,000 and says "More than 2,000" past them) and groups past 100 by month. Without it Mail waits for `search` and says "Searching…". Today's `search` cuts at `limit` in store order; Mail sorts what comes back, so the engine should return the newest matches when it cuts.
- **MV4-8, offline search:** "Mail older than 90 days on Home isn't here yet." is read from `MailAccount.historyDepth` (threeMonths 90 days, sixMonths 6 months, twelveMonths 12 months; `everything` says nothing). If the engine knows a floor that differs from the depth (a backfill still walking), it should say so (for example `historyFloorMs`), and the line will use it. Nothing else new.
- **MV4-8, the Files filter (call 63 a):** a query of file filters only lists files: Mail searches the conversations (`hasAttachment` plus the kinds and size), then reads up to 200 of them with `getThread` and lists their attachments newest first ("86 files"). A store query answering attachment rows directly (thread, message, filename, MIME, size, sender, date) would avoid the 200 reads and the cap. Space previews with `attachmentFile(threadId, attachmentId)`'s `dataUrl` (the fixture has none, so the preview shows name, kind and size only).
- **MV4-8, recent searches (privacy; per person since MV4-9):** kept on the device in `localStorage["moduo:mail:recent-searches:<userId>"]` (the last 8, as typed), one key per signed-in person (`v4/person-key.ts`), as are the grouped senders (`moduo:mail:grouped-senders:<userId>`), "seen today" (`moduo:mail:seen-today:<userId>`) and Recently seen (`moduo:mail:recently-seen:<userId>`, MV4-9). The next person to sign in on the same computer sees none of them; with no one signed in nothing is read or written; the old key everyone shared is dropped on first read, never moved into anyone's. Still per device, and still **not cleared on account deletion or account removal**; they should join the account-deletion erase (Assumption 18, MOD-555).
- **MV4-8, Save as search:** writes a `saved_search` settings item named from the query (today's path, `savedSearchValue`); in fixture mode it stays in memory as a lab search. Nothing new for the server.

- **MV4-9, `MailThreadRow.to?: { name: string; email: string }[]`** (`lib/runtime.types.mail-engine.ts`): who the newest message you wrote in the conversation goes to (its To, names as the store knows them), for "To Marco Bellini" in Sent, Drafts and Follow-ups. Without it those rows name the senders, so a conversation only you wrote reads your own name.
- **MV4-9, `MailThreadRow.mailboxRole?: MailMailboxRole | null` and `MailThreadRow.doneAtMs?: number | null`**: where the conversation sits now and when it was last marked Done (on any device), for Recently seen's "Done at 10:51, in Archive" and "In Inbox". Without them the row has no place chip (Snoozed and Set aside still read from `snoozedUntilMs` and `setAsideAtMs`).
- **MV4-9, `MailEngine.rowsFor?(threadIds: string[]): Promise<MailThreadRow[]>`**: rows for up to 20 conversations wherever they are (any role, Deleted and Spam included), with `mailboxRole` and `doneAtMs`; ids it no longer has are left out; reading them must not count as opening them (no read-ahead, no read flag). Without it Recently seen reads one `getThread` each. Which conversations you opened is kept in the UI per person on the device (`moduo:mail:recently-seen:<userId>`, the last 20), not in the engine; it joins the account-deletion erase with the other device stores.
- **MV4-9, Follow-ups lists every armed reminder**: the `followups` view must list each conversation with `followUpAtMs` set, due first (2a:places-follow draws "Remind Thu" beside "No reply, due today"); today's store lists only the due ones. The left panel's count and amber dot still count only the due ones (`ui/rail-counts.ts`).
- **MV4-9, folders (Mike: folder ops), `createFolder?(input: { accountId: string; name: string }): Promise<MailMailbox>`, `renameFolder?(input: { mailboxId: string; name: string }): Promise<void>`, `deleteFolder?(input: { mailboxId: string }): Promise<{ moved: number }>`**: make, rename and delete a folder you made (role `custom`) in the account, on the server too (IMAP CREATE / RENAME / DELETE; Gmail labels), and say so in `threads_changed` so the left panel re-reads its folders. A nested folder's `path` uses `/` ("Invoices/2026", shown "Invoices / 2026"); rename keeps its parent. Delete moves the folder's conversations to the account's Archive first and only then deletes the folder, so no mail is lost (the page asks first and says so: "Its 4 conversations move to Archive in Northwind Studio. Nothing is deleted."). Move's "New folder “inv”" calls `createFolder`, then `applyOp({ kind: "move", args: { mailboxId } })` with the new id. Without them Move lists the folders that exist and a folder has no menu.
- **MV4-9, history at the end of Archive (2a:places-backfill), `MailAccount.historyFloorMs?: number | null` and `MailAccount.backfillCounts?: { done: number; total: number; fromMs: number } | null`**: where the mail on this computer begins ("Mail before Sep 2023 isn't on this computer"; without it the line reads the floor from `historyDepth`, and says nothing for `everything`), and while `backfill` runs, messages brought in of how many back to `fromMs` ("Bringing in 2021–2023: 4,120 of 9,800"; without it "Bringing in older mail" over `backfillProgress`). The `sync_status` event carries only state and progress, so the counts should ride on it too (or the engine should emit a fresh account). Load more history calls `backfill(accountId)` again while one runs: each call must reach one step further back (or be a no-op), never restart.
- **MV4-9, Subscriptions (call 63 a)**: read from `listThreads({ view: { kind: "unified", role: "all" }, tab: { kind: "newsletters" } })` so "opened 2 of 10" counts every newsletter, not just the Inbox's; the store must filter a tab on the `all` role. How often a sender writes is read from the gaps between their emails (Daily, Weekly, Monthly, "Now and then"); a sender who writes per payment (Stripe) reads by its gaps, since nothing says so. Unsubscribe is today's (`unsubscribePlan`, `unsubscribe`).
- **MV4-9, New senders' Allow and Block on the row** run today's decision (`decideFromReader`: a `screener_decision` or `blocked_sender` settings item, then `releaseNewSenders`). Nothing new for the engine.

- **MV4-10, Assign (@, AC49), `MailSpinePort.assignTask?(taskId: string, assigneeId: string): Promise<void>`** (`commands/spine.ts`, real side in `ui/mail-page-wiring.ts` over Tasks' `tasks_op_assign`): Assign makes the task through the spine (`assign`: create in your Tasks Inbox with the email's subject as the title, then assign, then a `spawned-from` link to the email's ref), so a refusal rolls the task back. The task's description is your note, the excerpt you picked as a quote and the link back; never the email's text. Without `assignTask` the sheet says it couldn't assign and nothing is made. The link is made before the hand-over. Assign's Undo deletes the task (you made it, so Tasks keeps it in your sight, `handedOutOfSight`); the teammate has had the assignment notice by then, so Tasks should retract or quiet that notice when the task is deleted within the toast's seconds. **Tasks:** say which emails have a task assigned to a teammate (for the row's "Assigned to Tomasz" after a reload; today the mark lives for the session, `v4/assigned-marks.ts`) and the report-back already listed under MV4-3. Someone without Mail gets the task like anyone (36 a); the Assign sheet lists the workspace's active members but you, with no pronoun known ("they write to Dana from their own mail"); a pronoun from the profile would let the line read as the spec quotes it for Tomasz.
- **MV4-10, the bare ref**: Assign, Discuss in chat, a drop and Quick capture's offer upsert the email's ref with an empty snippet (`spine.refFor`, `link(…, { bare: true })`). `email_refs` are owner-only since PERM-0, so a teammate never reads a ref (its snippet included); `email_op_ref_upsert` keeps an existing snippet when it gets an empty one, so a ref made earlier by `t` keeps its own. Nothing new needed for privacy.
- **MV4-10, Discuss in chat (⇧D, AC50)**: posts through Chat's `send` (a client-minted id, reused on Retry so a retry can't post twice; `openDm` for a person). The body is your message, then per email a line "Email from Ana Ruiz: {subject}" and its `moduo://email_thread/<ref>` reference, the first followed by the excerpt as a quote; with no excerpt, the line and the reference alone. The line is there because the ref is yours alone (PERM-0): a teammate's Chat shows the reference as a private item, so the subject and sender travel as words. **Chat:** draw such a post as the email card the sheet shows (sender, time, subject, the quoted excerpt), from a shared projection of the ref that holds the subject and sender only (never the snippet), so teammates without Mail see the card too. The channel a sheet opens on is the one linked to the email's project or client (`ChatChannel.link`); none, and you pick.
- **MV4-10, drag (AC51)**: a drop links each dragged email to the target through the spine (`link`, bare refs) with one Undo for all. The real panel's targets are what the open email already links to (task, project, note, contact), the sender's first open task and contact, and the channel linked to that project or client. **Tasks/Notes/Contacts:** nothing new; a "recent targets" read (the task, project or note you linked mail to last) would make the panel useful on an email with no links yet.
- **MV4-10, Quick capture's offer (AC52)**: `CaptureSource.offer?: boolean` (`lib/capture-source.ts`): the capture shows "Link to: {subject}" and "The email is offered, not linked, until you click it", and links on create only after the click (`features/tasks/capture/source-chip.tsx`). Mail v4 sets it for the focused email; today's sources (notes, events, contacts) stay linked by default. Nothing for the engine.
