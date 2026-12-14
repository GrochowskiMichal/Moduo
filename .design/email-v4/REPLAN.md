# Mail v4: the rethink

> **Status (2026-11-28): final prototype in design review with Maciej, step by step (review 1: real Moduo shell; calls 63 to 65 open). Building in code since 2026-11-28 on `t/maciej/mail-v4`, step by step behind the `moduo:mail:v4` switch; spec draft `specs/mail-v4.md`.** Critic rounds: 7.5 (bar 8.0 not met). Phase 1 (design, with Maciej). No product code, no migrations.
> - Branch `t/maciej/email-plan` (from `origin/maciej` @ e566e71ef). Research: [`research/`](./research/) (Spark, Superhuman and others, Mail as built). Round-1 prototype: [`prototypes/round-1.html`](./prototypes/round-1.html), published at https://claude.ai/artifact/57jvvKBZKYGE1fwQA5V5VJ.
> - **Answered 2026-11-26:** all 51 (his words under each call, §8; 47–51 = the bottom bar in every module, §8 J). 16 b, 24 a, 29 a, 36 a after the explanations; checks settled 2026-11-27: 5 ok, 17 b, 21 a, 30 b. **Answered 2026-11-27:** 52–62 (§8, Round 2a: every surface state by state, the key map, and the calls it opens). Prototype: `prototypes/round-2a.html`, published at https://claude.ai/artifact/F1YoYXLo4nemRhraqsaeEp.
> - **Baseline scored (2026-11-23):** Mail as built today scores **6.7** in the blind jury (Usability 6 · Craft 7 · Speed 7 · Platform 7 · Character 7; no caps, no hard fails), or 6.6 on the prototype scale, against round 1's 7.1. Holes and how they map to calls: §1.5.
> - **Final prototype:** `prototypes/final.html`, published at https://claude.ai/artifact/MXLu8cvtcMtALmJEm8WruS (scores in §8, Final prototype).
- **Next:** Maciej picks: turn it into the spec → `specs/mail-v4.md` → Ready.
> - **Re-entry point for a fresh session:** this status block, then §8.

## 0. How to read this

| § | What it covers |
| --- | --- |
| §1 | Diagnosis: what Mail is today, what's strong, what's missing |
| §2 | The benchmark in one table (full tables in `research/`) |
| §3 | The proposed shape of Mail v4 |
| §4 | What only Moduo can do: the links |
| §5 | Technical decisions the agent takes (never asked) |
| §6 | For Mike: changes that need his systems, raised as calls in product terms |
| §7 | Cross-module asks (Calendar and others) |
| §8 | The calls, by round |
| §9 | What happens next |

**Who decides:** Maciej decides product (features, UX, UI, copy, keys, feel). Mike owns systems; his Mail rebuild (MR-0…16), Mail v3 (MV-0…12) and "Mail, improved" (MI-0…7) are the foundation, all landed in v1.8.0. Agent's choices are marked as such.

**Collision classes on each call:** (a) builds on what exists · (b) new · (c) re-decides an earlier product answer (named).

---

## 1. Diagnosis

### 1.1 Root cause

Mail was specified three times in a month by the systems side (MR on 2026-11-03, MV on 11-06, MI on 11-08), each round answering "what does the engine need the screens to show?". The engine is now genuinely strong. But the product questions a Spark user asks first (*can I write a proper email? can I set it aside? can I send it tomorrow at 9? can my teammate see it?*) were answered as quick yes/no lines inside engine specs (X8, X9, X13, X27, X28), mostly "no" for engine reasons. Every gap below has that shape: **a mail-client feature decided as an engine side effect.**

The second shape: Mail was laid out before Tasks v3 set the app's rules, so it doesn't use the bottom-bar mode (82b), its right panel has three fixed views where the app wants a switchable registry, and its link features are a reader chip row rather than the spine.

### 1.2 What's genuinely strong (keep)

- **The engine:** local SQLite store per user, 100k-thread virtualized list, push, an ops outbox with undo snapshots, a send outbox, on-demand bodies, drafts synced to the server, server search escalation. This is the Superhuman speed foundation (Superhuman's 100 ms bar only works from a local copy; Moduo already has one).
- **The triage loop:** j/k with the reader following, `e` Done advancing to the next thread already open and read, undo that brings it back selected, Send & Done (⌘⇧↵), `w` remind-if-no-reply, typed snooze. On par with Superhuman.
- **Trust:** trackers stripped before images load, remote images blocked by default, secrets in the keychain, one-click RFC 8058 unsubscribe, "Why is this here?" explaining the classifier.
- **Spine pieces:** `t` convert to task with contact and thread links, `l` link, `n` private note, drag onto a task or a calendar day, invite RSVP card, Contact panel with the person's tasks, notes, meetings, mail and files. Spark has none of this.

### 1.3 What's missing or broken, by kind

| Kind | Items | Source |
| --- | --- | --- |
| **Spark parity, felt on day one** | Rich-text compose with inline images · templates (whole emails with blanks) · several signatures with a switcher · Set Aside · print / PDF · per-account notification modes · shortcut presets | research/spark.md gap map 1–7 |
| **Spark parity, felt weekly** | Send later · group by sender anywhere · a full-width reading layout · natural dates in search ("last month") · auto Cc/Bcc · contact groups · Recently seen | gap map 8–15 |
| **Structure** | No bottom-bar mode; right panel has 3 fixed views; four visible columns at 1440 px (rail, list, reader, panel); custom tabs capped at 3 | code-inventory.md |
| **Trust bugs** | A failed list read is swallowed and shows "Inbox is clear" · saved searches can't be removed and appear only after a reload · an agent's snooze (MCP) never reaches the Mac · folder create/rename/delete was answered yes (C19–C23) but never built | code-inventory.md §6 |
| **Capability gaps (links)** | No scheduling from a thread (offer times, booking link) · no share-to-chat · Quick capture from Mail has no "From" chip · links are a chip row, not a panel view · link chips don't update live | code-inventory.md §5 |
| **Teams** | Nothing: a teammate can't see, discuss or take over an email. The first user is a 2–5 person agency. | spark.md §11 |
| **Structural** | Mail lives only on the Mac: nothing fires while the app is closed, no phone, no web reading | spark.md "Structural gaps" |

**Whose call the old cuts were:** X8 (read receipts), X9 (send later), X13 (sharing), X14 (out-of-office), X27 (pop-out) and X28 (print) are labelled "designer" inside Mike's rebuild spec, but only the July send-later cut is clearly Maciej's. Each one reopened here is a call, so his answer now is the record.

**Spark's price has changed:** Spark moved to Free / Plus / Pro in November 2026, and Gatekeeper, templates, group by domain and the Home Screen are now paid. The plan matches the full feature set anyway.

### 1.4 What Mail must adopt from Tasks v3

The 3×3 layout with the bottom bar (48b) · the bottom-bar mode row with keys plus More (82b) · the right-panel view registry with its title dropdown and "← item" stack (SH-1) · References (RF-1): Mail defines the email chip, card, hover preview, "Private email" and "Deleted email" · capture with a type registry (⌘⇧K) · the three text levels, one interaction language, one date grammar, avatars (38–46a) · density applies to everything (44) · the state rules.

---

### 1.5 Live baseline (2026-11-23)

Lab run `.lab/20261123-1218-mail-v4-baseline-mail` (local only): the Mail screen plus its 9 journeys, WebKit, dark, three blind generalist critics. Uncalibrated estimate.

- **Score 6.7.** Usability 6 (two critics) / 7 (one); Craft, Speed and Character 7 in all three; Platform 7 (two) / 6 (one). Gates: accessibility 10, states 10 (34 of 34), reliability 8.5, performance 7.4, system 9.9, platform 7 (web stand-in cap). On the prototype formula (no Speed) it is 6.6; round 1's prototype is 7.1. The 2026-11-07 7.0 predates "Mail, improved" and used a different journey set, so the two aren't comparable.
- **The idea as the critics read it** (all three, nearly word for word): a keyboard-first triage desk where Done is the verb, everything undoes, and each email sits beside today's calendar and tasks. That matches §3's idea; what's missing is the depth behind it.
- **Praised by all three:** Done → next with an Undo toast across 50 presses (keys equal the shortest path); the "Why this is in Notifications" rule ladder; bulk select with one undo; designed offline, outbox, first-sync, failed and web states; 32 ms p95 key-to-paint.

Confirmed holes (raised by at least two critics, each citation checked), with the call or state that answers them:

| # | Hole | Sev | Answered by |
|---|---|---|---|
| B1 | The inline reply opens below the fold: Send and the `;;` snippet picker are off screen | 3 | Call 53 (Send row sticks to the reader while you write; 50 a keeps it in the composer, not the bar) |
| B2 | Reply from the keyboard needs a click: the cursor doesn't land in the body | 3 | Round 2a keys; a build fix regardless of answers |
| B3 | Dense density squeezes subjects to one character | 3 | Call 43 (a real Dense row layout) |
| B4 | 180 ms of motion after every keyboard action; `transition: all` on 14 elements | 2 | Agent's choice: no motion on keyboard triage (§5) |
| B5 | The Undo toast stays after Undo, and covers the panel toggle | 2 | Round 2a toast states |
| B6 | Accessible names run together ("Personal417 unread") | 2 | Build fix |
| B7 | A failed send shows only at the top of Drafts, in a different style from the other banners | 2 | Round 2a error states |
| B8 | Selected-row actions sit on top of the preview text | 2 | Call 54 (hover icons replace the date, never over the text; 2 b keeps the toolbar on the email) |
| B9 | Faint hovers; two focus-ring styles; the skip link covers the workspace switcher | 1 | Build fix (house tokens) |
| B10 | "Add as contact" offered for a bot sender; "Link… 1" chip truncated | 1 | Call 28 (link line replaces chips); round 2a panel |

Single-critic candidates, verified on screen: the first-run provider buttons overlap their own text and the rail shows counts with no account connected (states/email/firstrun.png); the rail's Inbox 99+ disagrees with the tab's 417 (call 5); the keys sheet leaves out Send & Done; F6 stops on an empty reader; the `+1 •` overflow tab; "Create event from this email" still offered with three selected.

## 2. The benchmark in one table

Full inventories: [research/spark.md](./research/spark.md), [research/superhuman-and-others.md](./research/superhuman-and-others.md). Moduo status from [research/code-inventory.md](./research/code-inventory.md).

| Area | Spark | Superhuman | Moduo today | Call |
| --- | --- | --- | --- | --- |
| Layout | Split or full reader | List, then full-width thread | Split, always | 1 |
| Inbox model | Smart Inbox (sections or cards), Simple list | Split Inbox (tabs from searches) | Tabs, ≤3 custom | 5, 6 |
| Triage verbs | Done, Snooze, Set Aside, Pin, Priority | Done, Remind, Star | Done, Snooze, Pin, Remind | 8, 9 |
| Compose | Rich text, inline images, tables, templates, signatures | Snippets, send later, remind | Markdown, snippets, one signature per alias | 13–16 |
| Send later | Yes (server) | Yes (server) | Cut (X9) | 17 ★ |
| Print / PDF | Yes | Yes | Cut (X28) | 18 |
| Keys | Presets (Spark, Gmail, Superhuman, Apple Mail, Custom) | Fixed, taught by ⌘K | Fixed, close to Superhuman | 21 |
| Notifications | All / Smart / Priority / None per account | Important only | Global badge, Personal toggle | 19 |
| Calendar | Invite RSVP, event from email | Calendar panel, share availability, instant event | Invite RSVP, create event | 30, 31 ★ |
| Teams | Share thread, private comments, shared drafts, shared links | Team comments | None | 34–36 ★ |
| Links to work | Send to Todoist and friends | None ("does nothing with the work email creates") | Task, link, note, contact panel | 26–33 ★ |
| Agents | Spark CLI, +AI | AI built in | MCP metadata only | 38 |
| Where it lives | Mac, iOS, web; server-side | Mac, iOS, web; server-side | Mac only, nothing on a server | 39 ★ |

---

## 3. The proposed shape of Mail v4

**Idea, one sentence:** *Spark's inbox at Superhuman's speed, where every email can become, or join, the work it's about.*

- **Layout (calls 1–4):** Split (list and conversation side by side) and Full (the conversation alone) are both the person's choice; the default leans Full. The right panel is a switchable view, Contact first. The email keeps its own toolbar (2 b). The bottom bar follows one rule in every module (47 a–51 b): Search · Quick capture · New, changing only for a mode (several selected, or Set aside's page); Send stays in the composer.
- **Inbox (5–7):** Tabs open first; your own saved searches become tabs (up to 6, each removable with ×); any sender or domain can group to one row. Sections, Cards and Simple list are Display choices; empty tabs hide.
- **Verbs (8–12):** Done, Snooze, Set aside (`⇧S`), Pin, Remind if no reply, Task. Set aside is Spark's dateless shelf, and its page is a batch-reply page (HEY's Focus & Reply).
- **Compose (13–18):** rich text on the editor Moduo already uses, inline images, templates with blanks, one signature per address, print. Send later from this Mac (sends when Moduo runs; says if it was late).
- **Links (26–33):** an email and its task stay connected; scheduling inside the email through a booking link or Schedule (no Offer times in Mail); invite RSVP with your day beside it; a Details view shows everything an email touches; Quick capture offers the email as a link.
- **Team (34–36):** Discuss in chat posts an email card to a channel; no shared conversations in v4.
- **Agents (38):** MCP gets real triage the computer honours, opt-in body read, and drafts. Never send.
- **Where mail lives (39):** on the person's computer, Mac and Windows; no server copy planned.

The prototype's frame 1 shows this shape; the other frames show each call's variants.

---

## 4. What only Moduo can do: the links

| Moment | Today | v4 proposal | Call |
| --- | --- | --- | --- |
| An email asks you to do something | `t` makes a task; the link is then a chip | The email and the task stay one piece of work: replies show on the task, completing the task offers Done, and the email's row shows the task's state | 26 ★ |
| An email asks to meet | Invite card or "Create event" | A booking link from the composer; RSVP with your day beside the invite; "Schedule" from any email | 30, 31 ★ |
| An email is about a client project | Link it by hand | Linking to a project files future replies from that conversation too; the project shows its emails | 27 |
| You want to know who this is | Contact panel | Contact view, richer: the contact, their company, open work, recent mail, next meeting | 3 |
| You want to see what an email touches | A chip row | Links view in the right panel: tasks, events, notes, chat posts, the project | 3, 28 |
| You want to note something | Private note | Note from email: a Moduo note linked both ways, or the private note | 29 |
| You want a teammate's eyes | Nothing | Share with team (comments) or Discuss in chat | 34, 35 ★ |
| You capture a thought while reading | Quick capture with no source | Quick capture carries "From: <email>" and links on save | 32 |

---

## 5. Technical decisions the agent takes (never asked)

Each with the rejected alternative. Product-visible effects are raised as calls instead.

1. **Rich text uses Lexical**, the editor Notes already runs (`docs/` stack: "Lexical for rich text"). Outgoing mail is HTML with a plain-text alternative generated from the same tree. Rejected: a contentEditable composer (the designer overruled exactly this once: memory "don't silently deviate").
2. **Templates and signatures are `email_settings_items` kinds** (MR-7's owner-only table; new kinds `template`, more than one `signature` per account), so they sync across devices like snippets. Rejected: local-only storage (Spark's top complaint is settings that don't sync).
3. **Print uses the webview's print of a print-only render** of the conversation (headers, bodies, attachment list), which gives Save as PDF for free on macOS. Rejected: a PDF library in Rust.
4. **Set aside is a local thread state** like pinned (engine store, synced to IMAP as a keyword where the server allows, e.g. `$SetAside`), so Spark-style shelving costs no new folder. Rejected: a server folder (it would hide the email from the inbox in other clients, which is snooze's job).
5. **Sections in the Smart Inbox are a grouping of the existing classifier output** (people / notifications / newsletters plus pinned and seen). No new classifier. Rejected: a second classifier for "Priority".
6. **The bottom-bar mode reuses Tasks' `useBottomBarMode`** contract (82b); the reader keeps only the subject, chips and per-message actions.
7. **The right panel moves to the app's view registry** (SH-1) with Mail's hand-picked views; the 1180 px strip goes (the panel follows its toggle and the app's narrow-window rule).
8. **A failed list read shows an error state** with Retry and keeps the last rows on screen (state rule "partial"). This is a trust fix, built without a call.
9. **Saved searches** get remove/rename and live updates. Folder create, rename and delete (C19–C23, answered yes, never built) get built. Trust fixes, no call.
10. **Keyboard triage plays no motion.** Done, j/k, Undo and every other key-triggered move swap in the next frame; motion stays for pointer drags and panels opening. Transitions name their properties at the motion tokens (baseline B4). Rejected: a shorter animation (still paid 50 times a session).
11. **Everything new that Mail v4 keeps on the Mac goes into the account-deletion erase.** Since Mike's MOD-555 (#825, 2026-11-22), deleting the account erases the Mac's mail store and its keychain secrets. v4's new local state (Set aside, the send-later queue, drafts in their own window) must live in that store or be added to the erase, so that call 39's "Mail stays on the Mac" still holds when someone leaves. This follows the same rule as Mike's 2026-11-22 reliability pass: a failed read never shows as empty, which matches item 8.

## 6. For Mike: changes that need his systems

These are raised to Maciej as numbered calls in product terms (17, 34, 38, 39, 40) with cost; whatever is chosen is also noted for Mike in the spec's assumptions and the PR description.

| Need | Product effect | Cost (agent's estimate) | Call |
| --- | --- | --- | --- |
| ~~A small cloud scheduler for outgoing mail~~ (not needed: 17 b sends from the Mac) | Send later and reminders fire when the Mac is asleep | M–L: a server holds a ready-to-send copy until its time; an SMTP/Graph send from an Edge Function; credentials or a send token leave the Mac | 17 |
| ~~A cloud copy of shared conversations~~ (dropped by 34 c) | Teammates read and comment on a shared email | M: one table plus storage for the shared bodies; per-conversation, opt-in; RLS by workspace | 34 |
| An agent-ops queue the Mac drains | An agent's snooze, Done, label and draft actually happen | S–M: a queue table written by MCP, applied by the engine on next sync | 38 |
| Prefetch the next and previous bodies | Opening the next email is always instant | S: engine reads ahead around the selection | 40 |
| Mail on Windows (39: “Also Windows of course”) | Mail's engine runs where the desktop app runs, not only on macOS | Mike's to size: the engine is Rust, so mostly packaging and keychain | 39 |
| Publish the Google sign-in screen out of Testing | Google mail accounts stop asking to reconnect every 7 days | XS, a console setting, no code (found in Mike's PR #837 for Calendar; it hits Mail's Google accounts the same way; #836 makes Mail show Reconnect when it happens) | none |

---

## 7. Cross-module asks

### To Calendar (the session on `t/maciej/calendar-plan`)

Mail owns how these look and behave inside Mail; Calendar owns the event model and its own screens.

1. **Invite RSVP:** an API to accept / maybe / decline an iTIP invite into the right calendar, return the event id, and report conflicts with the person's day (for the "your day" strip beside the invite). Today `R/invite.rs` parses iTIP and "Add to Moduo calendar" writes an event; the RSVP reply goes by mail.
2. **Offer times** (dropped for Mail by call 30 b, confirmed 2026-11-27; Calendar keeps its own offers): a read of the person's free slots for a date range with working hours and buffers applied (MCP already has `calendar_offer_times` / `calendar_release_offer`), and a "hold" concept so offered slots show as tentative until booked or released.
3. **Booking links:** list the person's booking links with a short URL each, so the composer can insert one; and a booking made from a link Mail sent should link the event to that email.
4. **Event from an email:** create an event with the email's participants as guests, the subject as title, and a spine link event ↔ email.
5. **The Today view:** Mail's right panel shows Calendar's day (events, focus blocks, free gaps). Mail needs the component or a read of the day, and Calendar decides how a day looks.
6. **Booking emails** (TX-5/TX-6, sent by Moduo itself): when they arrive in Mail, they should open the booking's event, not read like ordinary mail.

### What Calendar asks of Mail (read from `origin/t/maciej/calendar-plan` §9, 2026-11-21)

| Calendar's ask | Mail's answer |
| --- | --- |
| 1. The invite card answers the same invitation Calendar shows, through the event's provider, and shows a reply already given in Calendar (C7) | Yes: call 31's bar uses Calendar's RSVP state and writes through it |
| 2. A button in Mail's reply opens Calendar's offer with the thread's people and takes back the inserted text and link (C28) | **No** (Maciej's 30 b, confirmed 2026-11-27): Mail has a booking link (`/book`) and Schedule; offering specific times stays in Calendar. **Reversed 2026-12-09 by Calendar C93 a (Maciej):** /book → Offer times… switches Mail's right panel to Calendar's offer view, ↵ inserts the times and link at the cursor, holds stay Calendar's (specs/mail-v4.md §4). Calendar's plan line "Email's call 30 hosts the same offer in Mail's right panel" no longer holds: Mail has no Schedule view |
| 3. A follow-up draft from a past meeting, with the guests, the thread and the meeting note linked (C27) | Yes: Mail's composer accepts "new message from event" (to = guests, links = event, note, thread) |
| 4. A booking or offer made from a thread becomes an event the thread shows as a reference | Yes: call 26/28's Links view and the link line under the subject |

**One difference to settle:** Calendar wants booking emails to read as ordinary mail; my ask 6 below wants them to open their event. Proposed middle: ordinary mail, plus the event as the first item in the link line. Not a conflict worth a message yet; I'll raise it in round 2 if Maciej's answers to 30–31 make it matter.

9. **The bottom bar (C2b):** settled for every module by Mail's 47 a and 49 a (Maciej, 2026-11-26). Calendar's Today goes in its own toolbar, not the bar's centre, so C2b's Search · Today · New becomes Search · Quick capture · New; the bar changes only for Calendar's multi-select.
10. **Panel view keys (Mail's 56 a, 2026-11-27):** ⌥1 is always the view a module's right panel opens with, then the switcher's order. Calendar binds ⌥3 to Plan today; with Detail · Plan, Calendar's keys would be ⌥1 Detail · ⌥2 Plan (Calendar decides its own order; only the rule is shared).

### To Tasks

7. Email ↔ task as one piece of work (call 26): the task shows "New reply" when its email gets one; completing the task offers **Also mark the email as Done** (Maciej's wording, 58). A task assigned from an email (36 a) reports its completion back to the email ("Tomasz finished this"). Needs a reply signal on the task row (the Waiting state, 53a, may already carry it).

### To Contacts and Chat

8. The Contact view (call 3) reads the contact's company, open work and next meeting. Chat: "Discuss in chat" (call 35) posts an email reference card into a channel; the chat composer already accepts `email_thread` references. Dropping an email on a channel opens that same sheet, never posts by itself (61 a). Chat's ⌥1 Details already fits 56 a.

### To Settings (app-wide)

9. **Keyboard presets (21 a):** Settings → Keyboard holds every module's keys and the presets (Moduo · Superhuman/Gmail · Spark · Apple Mail); the app has no remapping layer yet, so this is new app-wide work. Every module's `?` sheet links there.

---

## 8. The calls

Answer by number ("10. ok … 14. drop it"), or in the prototype: since 2026-11-26 each frame lists its own calls beside it, with “see” on each option and a Copy answers button (Frame 0 holds the 8 calls with nothing to draw). Each call has the question, options, my recommendation and why. ★ = load-bearing. Frame pointers refer to [`prototypes/round-1.html`](./prototypes/round-1.html) (keys 1–9 pick a frame, V cycles variants, T switches light/dark, D cycles density).

### Round 1 (2026-11-21): the shape

#### A · Layout

**1 ★ · Where the conversation opens** · (c, re-decides MV §1's fixed three panes)
- **a. Split:** the centre holds the list and the open conversation side by side; the right panel is context. This is today, minus the reader toolbar.
- **b. Full:** the centre shows the list; Enter opens the conversation full width in the centre; Esc goes back. Superhuman's model.
- **c. In the right panel:** the centre is the list; the conversation opens in the right panel like a task's detail. Tasks' model, but it leaves no room for context.
- **d. Split by default, Full one key away** (Spark has this as a setting; we make it a key, `⇧Enter` or a Display choice).
- *Recommend d.* Split keeps triage fast (j/k with the reader following); Full is what you want for a long email or a newsletter. Anyone outside the target group (a freelancer on a 13" laptop) benefits most from Full.
- Frame 1, variants a–c.
- **Maciej (2026-11-26):** “I think the split view and full view should both be options for the users to choose. Not sure which one should be the default, leaning more towards full as it keeps the standard 3x3 grid structure. The panel option makes no sense to me in this form.” → Split and Full are both a person's choice, c is dropped; the default is open, leaning Full.

**2 ★ · The bottom bar carries the conversation's actions** · (b, adopts 82b)
- When a conversation is open, the bar's centre shows its most-used actions with keys: **Done `e` · Snooze `s` · Set aside `⇧S` · Reply `r` · Task `t` · More ▾** (exact list in round 2). Multi-select shows its own row; the composer shows **Send `⌘↵` · Send later · Template · Attach**.
- The reader loses its toolbar; the subject, links and per-message Reply/Forward stay in the reader.
- **a.** Yes, the bar · **b.** Keep the reader toolbar (today) · **c.** Both.
- *Recommend a:* one place for actions app-wide, more room for the email, and the keys are always in view, which teaches them.
- Frame 3, variants a–c.
- **Maciej (2026-11-26, answers sheet):** b. → Recorded, and reopened by his bottom-bar question the same day: calls 47–51 settle the bar's rule for every module first. Settled the same day (47 a): b stands. Hanging off it: 18's Print (in the email's ⋯ under b), the composer's buttons (50), and where 10's keys are shown.

**3 ★ · The right panel's views, and which one opens first**
- Hand-picked views, keys as today plus one: **Today** `⌥1` (your day from Calendar) · **Contact** `⌥2` (the sender: contact, company, open work, recent mail, next meeting; today's view, richer) · **Task** `⌥3` (opens after `t`, or when you open a linked task, with "← email") · **Links** `⌥4` (everything this email touches; its name is call 45) · **Schedule** (Calendar's offer, hosted here when you offer times; call 30).
- Default: **a.** Contact · **b.** Today (today's default) · **c.** remember the last one.
- *Recommend a, Contact:* when you read an email, who it's from and what you're doing with them is the context you use; your day is one key away. Superhuman's sidebar is the sender for the same reason.
- Frame 4, variants Contact / Links / Today / Schedule.
- **Maciej (2026-11-26, answers sheet):** a. → Contact opens first. Today is what people see now (since 1.8.0), so this is a visible change.

**4 · The rail**
- Order: **Inbox** (unified) · **Set aside** · **Snoozed** · **Follow-ups** · **Drafts** · **Sent** · then **Accounts** (each with its folders, collapsed) · **Saved searches** · **More** (Archive, Trash, Spam, Subscriptions, Attachments, Recently seen, New senders).
- Today's rail lists every place flat. Spark's sidebar puts the triage verbs' places first and folders in a collapsible tree.
- **a.** This order · **b.** Keep today's flat list · **c.** You reorder (drag) and hide rows.
- *Recommend a, with c later:* the places you work in first, the archive-like places folded. Customising the rail is a known want (customization is a product value) but adds a settings surface; round 2 can add it.
- Frame 1 (rail).
- **Maciej (2026-11-26, answers sheet):** a.

#### B · The inbox

**5 ★ · How the inbox is organised** · (c, re-decides MR B7 "tabs")
- *Already shipped in 1.8.0:* each tab can say why a conversation landed there, and your rules act on new mail. v4 keeps both whichever layout wins; splits (call 6) are saved searches, rules still move mail.
- **a. Tabs** (today): Personal · up to 3 custom · Notifications · Newsletters, one at a time.
- **b. Sections** (Spark's Focused list): one scrolling list with **Pinned · People · Notifications · Newsletters (one row per sender) · Seen**, each section with a header, a count and its own "Done all" (`⇧E` on the header).
- **c. Cards** (Spark's Unread cards): each section is a card showing its top 3 with "Show all".
- **d. b by default, a as a Display choice** (Layout: Sections · Tabs · Simple list).
- *Recommend d.* Sections show everything at once, so nothing waits in a tab you forgot (Spark's Focused list; tell me if you use Spark's cards or Simple list instead); tabs stay for people who want one queue at a time (Superhuman users); Simple list for those who want neither.
- Frame 2, variants a–c.
- **Maciej (2026-11-26):** “Tabs look the best. What is requested most by the community? Can we squeeze more views to make it more customizable for the users? What makes most sense?” → Answered in the prototype: no published ranking exists, but Spark brought back Classic inboxes on request and Superhuman and Shortwave lead with custom split tabs, so the pattern is choice. Proposal awaiting his OK: Tabs open first; Sections, Cards and Simple list (now drawn as Frame 2 d) are Display choices; splits (call 6) become tabs and empty tabs hide.
- **Maciej (2026-11-26, answers sheet):** a, with the note above. → Tabs open first. The proposal in the prototype (Sections, Cards and Simple list as Display choices; splits become tabs; empty tabs hide) still waits for his OK.
- **Maciej (2026-11-27, check):** ok. → Tabs open first; Display → Layout offers Sections, Cards and Simple list; splits (6) become tabs; empty tabs hide.

**6 · Splits: any saved search can become a section or tab** · (c, re-decides MR B8 "up to 3")
- "Save as split" on any search (`from:@acme.com`, `to:me is:unread`); a split becomes a section (or tab) in the inbox with its own count. Up to 6, then "+N".
- **a.** Yes, up to 6 · **b.** Keep 3 custom tabs defined in Settings.
- *Recommend a:* the agency user wants one split per client; Settings-only creation is too far from the moment you notice the pattern.
- **Maciej (2026-11-26, answers sheet):** a, “Yes, but we should add an "x" icon to remove them quickly without confirmation.” → Splits, up to 6, and each split tab has an × that removes it at once without asking (agent's choice: an Undo in the toast, like every other removal).

**7 · Group by sender anywhere**
- Any sender (or whole domain) can be grouped to one row, like the Newsletters section does today ("Group mail from Linear"). From the ⋯ menu or the Person view.
- **a.** Yes, sender and domain · **b.** Sender only · **c.** No.
- *Recommend a:* notification-heavy senders (GitHub, Stripe, Linear) are the noise agencies drown in. Spark charges for domain grouping.
- **Maciej (2026-11-26, answers sheet):** a.

#### C · The verbs

**8 ★ · Set aside: Spark's dateless shelf** · (b)
- Set aside parks an email out of the inbox without a date and without calling it done ("I'll reply to this today"). It's one of Spark's three triage verbs.
- **a.** Yes, its own place in the rail · **b.** No; use Pin.
- *Recommend a.* Pin keeps it in the inbox (noise) and Snooze needs a time (friction). This is the verb Spark users miss on day one.
- Frame 7.
- **Maciej (2026-11-26, answers sheet):** a.

**9 · Set aside's page is a batch-reply page** · (b)
- Opening Set aside shows every set-aside email stacked, each with its reply box open, so you answer them in one pass (HEY's Focus & Reply). `⌘↵` sends and moves to the next.
- HEY keeps these apart: Set Aside holds reference you keep handy, Reply Later is the batch. This option merges them, because a dateless shelf mostly holds replies you owe.
- **a.** Batch-reply page · **b.** Ordinary list · **c.** Both, as two places (HEY's split).
- *Recommend a:* it turns the shelf into a routine ("answer time"), and nobody else combines Spark's shelf with HEY's batch. If a looks too heavy, b with a "Reply to all of these" mode.
- Frame 7, variants a–b.
- **Maciej (2026-11-26, answers sheet):** a.

**10 · Keys for the verbs**
- *Since v1.8.1 (2026-11-26 check):* the public site now lists Mail's keys (moduo.app/shortcuts: j/k, Enter, r, e "Archive", t, s, m, p, #, /). It has no `a`, so either choice stays consistent with it, but whatever is picked here (and in 21, 42) means updating that page in the same build.
- Proposed: `e` Done · `s` Snooze · `a` Set aside · `p` Pin · `w` Remind if no reply · `t` Task · `r` Reply · `⇧R` Reply all (today `a`) · `f` Forward · `⇧A` open Set aside.
- Collision: today `a` is Reply all (Gmail and Superhuman use `a` too). Spark uses `G` for Set aside, which collides with Moduo's `g` chords.
- **a.** This map (`a` = Set aside, `⇧R` = Reply all) · **b.** Keep `a` = Reply all and give Set aside `⇧S`.
- *Recommend b:* `a` for Reply all is muscle memory from Gmail and Superhuman for many people, while `⇧S` reads as "set aside" next to `s` snooze. (Presets in call 21 can remap.)
- **Maciej (2026-11-26, answers sheet):** b. → `a` stays Reply all; Set aside is `⇧S`.

**11 · Done shows where it went, and Recently seen**
- After Done, "Recently seen" (last 20 opened) in the rail's More lets you find what you just cleared; a Display toggle "Show done in the inbox" greys them in place until you leave (Spark).
- **a.** Both · **b.** Recently seen only · **c.** Neither (Undo and Archive cover it).
- *Recommend b:* cheap, and it covers "where did that go"; showing done mail inline fights inbox zero.
- **Maciej (2026-11-26, answers sheet):** b.

**12 · Priority** · (a, extends MR X2 "Priority people")
- Spark marks a sender **or a single conversation** as priority (floats to the top, priority notifications). Moduo has Priority people only.
- **a.** Add per-conversation priority (`i`) · **b.** Keep people only.
- *Recommend b:* Pin already floats a conversation; two "float this" verbs is one too many.
- **Maciej (2026-11-26, answers sheet):** b.

#### D · Writing

**13 ★ · Rich-text compose with inline images** · (b)
- Toolbar on selection (bold, italic, link, lists, quote, headings), markdown shortcuts kept, pasted or dropped images inline (resizable), tables later.
- **a.** Yes · **b.** Markdown only (today).
- *Recommend a:* it's the first gap a Spark user hits, and replies with a screenshot are everyday mail. Built on the editor Notes uses.
- **Maciej (2026-11-26, answers sheet):** a.

**14 · Templates: whole emails with blanks** · (b)
- A template is subject + recipients + body + attachments, with blanks (`{first name}`, `{date}`, and fill-ins you type) and a picker (`⌘⇧T`). Snippets (`;;`) stay for short pieces.
- **a.** Yes, both · **b.** Snippets only.
- *Recommend a:* agencies send the same proposal, invoice-chase and onboarding emails weekly.
- **Maciej (2026-11-26, answers sheet):** a.

**15 · Several signatures, switched in the composer** · (a, extends one-per-alias)
- Any number of signatures, a default per account and alias, ← → to switch in the composer, "none" for one email.
- **a.** Yes · **b.** One per alias (today).
- *Recommend a.*
- **Maciej (2026-11-26, answers sheet):** b, “Tempting to go with multiple, but I don't want to overcomplicate this from the start. If there's no market need for that feature I think we can keep one per address.” → One signature per address, as today. Revisit only if people ask for it.

**16 · Composer extras from Spark**
- Auto Cc/Bcc per account (a CRM's BCC address), contact groups as recipients (from Contacts' tags), `⌘1–⌘5` jumps to From/To/Cc/Subject/Body, "Send again" on a sent email.
- **a.** All four · **b.** Pick some.
- *Recommend a:* each is small and each has a user who depends on it.
- **Maciej (2026-11-26, answers sheet):** other, “All sound good but I need an explanation on what it means and how it would look like.” → Open: explained and drawn in the prototype (Compose → Extras).
- **Maciej (2026-11-26, after the explanation):** b, “command and numbers switches between modules - it would conflict with existing shortcuts”. → Auto Cc/Bcc per account, groups as recipients and Send again; no ⌘1–⌘5 field keys. Agent's reading, revisitable: he objected only to the keys, so the other three stay.

**17 ★ · Send later** · (c, re-decides MR X9 "no")
- **a.** No (today).
- **b.** On this Mac: the email waits in the Outbox and sends at its time if Moduo is running; if the Mac was asleep, it sends the moment Moduo wakes and says it was late.
- **c.** Always on time: a Moduo server holds the email and sends it at its time even if your Mac is off. Needs Mike (§6): a copy of that one email and a send permission leave the Mac.
- **d.** b now, c later as Mike's call.
- *Recommend d:* Spark users schedule weekly; b is honest and costs nothing on the server; c is the real thing and is a systems decision. Reminders ("Remind if no reply", snooze returns) have the same limit today; c would fix them too.
- Frame 3 variant c (the composer's Send later).
- **Maciej (2026-11-26, answers sheet):** a. → No Send later. Checked once in the prototype, because a also drops b, which sends from the person's own computer and needs no server. Until he confirms, §6's scheduler row is dropped.
- **Maciej (2026-11-27, check):** b. → Send later on this Mac: the email waits in the Outbox and sends at its time while Moduo runs; if the Mac was off or asleep it sends when Moduo next opens and says it was late. No server (§6's scheduler row stays dropped).

**18 · Print and Save as PDF** · (c, re-decides MR X28 "no")
- `⌘P` prints the conversation (or one message); the macOS dialog gives Save as PDF.
- **a.** Yes · **b.** No.
- *Recommend a:* invoices, contracts and tickets get printed; it's small.
- **Maciej (2026-11-26, answers sheet):** a. → With 2 b, Print sits in the email's ⋯ menu.

#### E · Notifications and keys

**19 · Notifications per account** · (a, extends MR A2/A3)
- Each account: **All · People** (the Personal/People section only; default) **· Priority people · None**, and the Dock badge follows the same choice.
- **a.** Yes · **b.** Keep the global setting.
- *Recommend a:* a work account and a personal account rarely want the same noise. Quiet stays the default.
- **Maciej (2026-11-26, answers sheet):** a.

**20 · A quiet check-in summary** · (b)
- When you open Mail after a while (or at times you set, like 9:00, 13:00, 17:00), the inbox opens with one line: "Since 9:00: 4 from people, 12 notifications, 2 follow-ups due" with a key to start. No pop-up, no separate home screen.
- **a.** Yes, the line plus optional check-in times · **b.** The line only · **c.** No.
- *Recommend b:* today's "came back while you were away" line already does half of this; check-in times are a habit feature for round 2 if wanted. Spark's Home Screen is paid and separate; we keep it a line.
- **Maciej (2026-11-26, answers sheet):** b.
- **Maciej (2026-11-28, reviewing the final prototype):** “I'm not sure if I like the "since 8:30" part, I'd ignore it when using the app and it makes it messier. The app is supposed to be quiet and simple unless someone wants to make it more complex to personalize it for themselves.” → **c, no line.** Agent's reading, revisitable: today's built "came back while you were away" line goes with it.

**21 · Keyboard presets** · (b)
- Settings → Keyboard: **Moduo** (default) · **Superhuman / Gmail** · **Spark** · **Apple Mail**, each remapping the Mail keys only.
- **a.** Presets · **b.** Presets plus rebinding any action · **c.** One fixed map.
- *Recommend a:* the people switching to Moduo come with muscle memory from one of these four; full rebinding is an app-wide settings project, not a Mail one.
- **Maciej (2026-11-26, answers sheet):** a, “a, but it should be changed in settings. It's where keyboard shortcuts should be edited for all modules. The keyboard shortcut sheet should have a link to that place in settings.” → Presets, chosen in Settings → Keyboard, the one place where every module's keys are changed; the shortcut sheet links there. Open: presets only, or also changing any single key (asked in the prototype).
- **Maciej (2026-11-27, check):** a. → Presets only; changing single keys is a later, app-wide settings project.

**22 · Search understands plain dates and file types**
- ⌘K mail search adds "last week", "this month", "since Monday", `has:pdf`, `has:image`, `larger:5mb`. Today it takes exact dates only.
- **a.** Yes · **b.** No.
- *Recommend a:* Spark's search works like this and it's what people type.
- **Maciej (2026-11-26, answers sheet):** a.

**23 · The Screener's default** · (a, MR X1 "off by default")
- New senders wait in "New senders" until you allow them (HEY, Spark's Gatekeeper). Today it's off by default, a Settings toggle.
- **a.** Keep off, and offer it once at first run ("Screen new senders?") · **b.** On for new accounts · **c.** Keep off, no offer.
- *Recommend a:* screening is loved by people with public addresses and annoying for everyone else; one honest offer lets each choose.
- **Maciej (2026-11-26, answers sheet):** a.

**24 · A draft in its own window** · (c, re-decides MR X27 "no")
- `⌘⇧D` pops the draft you're writing into its own small window so you keep triaging, and brings it back (Superhuman's pop-out). Opening a conversation in its own window too.
- **a.** Draft only · **b.** Draft and conversation · **c.** No (today).
- *Recommend a:* long replies get written between other things; a separate conversation window adds little next to Full (call 1).
- **Maciej (2026-11-26, answers sheet):** other, “I need a better explanation on what you mean, I don't understand” → Open: explained and drawn in the prototype (Compose → Popped out).
- **Maciej (2026-11-26, after the explanation):** a. → ⌘⇧D pops the draft into its own window and puts it back; conversations don't get their own window.

**25 · Out-of-office reply** · (c, re-decides MR X14 "no")
- Set an automatic reply with dates from Settings → Mail, through the provider (Gmail and Microsoft have it; plain IMAP accounts don't).
- **a.** Yes, where the provider supports it · **b.** No; use the provider's website.
- *Recommend b:* it's a once-a-year setting, the provider's page does it, and half the accounts can't.
- **Maciej (2026-11-26, answers sheet):** b.

#### F · Moduo's links

**26 ★ · An email and its task stay one piece of work** · (b, extends EM-8 convert)
- After `t`: the email's row shows the task's state (a small check, "Task · due Fri"); a new reply on that email shows "New reply" on the task and in the inbox; completing the task offers "Also mark the email as Done"; opening either shows the other in the right panel ("← email" / "← task").
- **a.** Yes · **b.** Keep them separate after creating (today: a link chip only).
- *Recommend a:* this is the single thing Spark and Superhuman can't do, and the connective-tissue spine's best demo. People outside the agency case (students, freelancers) use email-as-task the most.
- Frame 5 variant a.
- **Maciej (2026-11-26, answers sheet):** a.

**27 · Link an email to a project** · (b)
- From the Links view or `l`, link a conversation to a project; replies to that conversation stay linked; the project's page lists its emails (a project view, owned by Tasks). For agencies, "client mail" per project.
- **a.** Yes · **b.** Link to tasks and contacts only (today).
- *Recommend a:* agencies think in clients and projects, not inboxes.
- **Maciej (2026-11-26, answers sheet):** a.

**28 · The Links view replaces the chip row** · (a)
- Today an email's links are chips under the subject. v4 keeps one short line under the subject ("Task · Hero photos · 2 more") and puts the full list, with add and remove, in the right panel's Links view.
- **a.** Line + Links view · **b.** Chips only (today) · **c.** Links view only.
- *Recommend a:* chips grow until they push the email down; one line plus a view scales.
- Frame 4 variant Links.
- **Maciej (2026-11-26, answers sheet):** a. → With 45 a, the view is called Details.

**29 · Note from an email**
- `n` today makes a *private note* on the email. v4: `n` creates a **Moduo note** linked both ways (title = subject, quoting the selected text), and the private note becomes "Add a note to this email" inside the Links view.
- **a.** Yes · **b.** Keep the private note only.
- *Recommend a:* meeting prep and client briefs start from an email; a private sticky note is a smaller job.
- **Maciej (2026-11-26, answers sheet):** “I don't know, tell me more” → Open: explained in the prototype.
- **Maciej (2026-11-26, after the explanation):** a. → `n` makes a Moduo note linked both ways (subject as title, selected text quoted); the private sticky note becomes "Add a note to this email" in the Details view (45 a).

**30 ★ · Scheduling from an email** · (b; Calendar owns the event model, §7)
- **Offer times:** in the composer, "Offer times" (`⌘⇧O`) opens Schedule in the right panel: your week, drag to pick slots; it inserts them as a short list plus a booking link limited to those slots, and holds them as tentative until booked or released.
- **Booking link:** insert one of your booking links (`/book` in the composer).
- **Schedule:** from any email, "Schedule" makes an event with its people as guests, linked to the email.
- **a.** All three · **b.** Booking link and Schedule only.
- *Recommend a:* "when are you free?" is the most common email that turns into work, and Moduo has the calendar right there. Superhuman's version is its most loved feature.
- Frame 5 variant c.
- **Maciej (2026-11-26, answers sheet):** b, “Selected b only because I'm concerned about this part of "offer times": Isn't "offer times" going to add a step to the process that is hard to resolve automatically? Scheduling and booking link resolve this instantly and an event can be added. If I offer times and the other person just replies "march 2 works", do I manually add that into the calendar then?” → Booking link and Schedule; Offer times leaves the composer and the Schedule view leaves call 3's list. His question is answered in the prototype (an offer books itself only when the other person clicks a time; a reply in words leaves you to book it), with one check: does that change b? §7 ask 2 is parked meanwhile.
- **Maciej (2026-11-27, check, after the explanation):** b stands. → Booking link and Schedule in Mail; no Offer times and no "Book" button on replies. Offering times stays in Calendar (copy and paste). §7 ask 2 is dropped for Mail.

**31 ★ · Invites: answer with your day beside it** · (a, extends the invite card)
- An invite shows a bar: **Accept `y`… · Maybe · Decline** (keys in round 2), and the right panel switches to Today on that date with the invite drawn as a ghost among your events, conflicts marked.
- **a.** Yes · **b.** Keep today's card.
- *Recommend a:* you can't answer an invite without seeing your day. Gmail and Apple Mail do the bar; nobody puts the day beside it.
- Frame 5 variant b.
- **Maciej (2026-11-26, answers sheet):** a.

**32 · Quick capture from Mail knows its source** · (a)
- ⌘⇧K while reading an email pre-fills "From: <subject>" and links the new task, note or event to the email.
- **a.** Yes · **b.** No.
- *Recommend a:* the capture source type already exists and nothing in Mail uses it.
- **Maciej (2026-11-26, answers sheet):** a, “Yes, but as an offer. Better to make the user click once than automatically link something unrelated.” → Quick capture shows the email as a one-click suggestion (“Link to: <subject>”), not a link made for you.

**33 · Drag an email anywhere** · (a, extends drag to a task or day)
- Drag an email onto a project, a note, a chat channel or a contact to link it there (today: tasks and calendar days).
- **a.** Yes · **b.** Keep today's targets.
- *Recommend a:* one gesture for every link, which is the spine's rule ("link by default, easy to remove").
- **Maciej (2026-11-26, answers sheet):** a.

#### G · Teams (the first user is a 2–5 person agency)

**34 ★ · Share a conversation with the team** · (c, re-decides MR X13 "later")
- "Share with team" on one conversation (opt-in, per conversation): teammates see it in Moduo (desktop and web) with its messages, can comment under it (Moduo comments, with @mentions), and new replies keep it up to date. Unsharing removes it. Nothing else of your mail leaves the Mac.
- **a.** Yes · **b.** Later (today's answer) · **c.** Only "Discuss in chat" (call 35).
- *Recommend a:* an agency's client emails are team work; Spark Teams and Missive are built around this. It needs a cloud copy of the shared conversations only (Mike, §6, cost M). People outside agencies (solo) never see it.
- Frame 6 variant a.
- **Maciej (2026-11-26, answers sheet):** c. → No shared conversations; Discuss in chat only. §6's cloud-copy row is dropped.

**35 · Discuss in chat** · (b)
- From an email, "Discuss in chat" posts an email card (subject, sender, excerpt, link) into a channel or DM, with your message. Teammates without access see the card and the excerpt you chose.
- **a.** Yes · **b.** No.
- *Recommend a:* the cheap half of sharing; works without call 34.
- Frame 6 variant b.
- **Maciej (2026-11-26, answers sheet):** a. → The only team-sharing path in v4 (with 34 c).

**36 · Hand an email to a teammate**
- "Assign" makes a task for a teammate from the email (call 26's link included) and, if the conversation is shared (34), they can reply from their own account with the history in view.
- **a.** Yes · **b.** No.
- *Recommend a:* delegation is the agency's daily move; through Tasks it costs no new concept.
- **Maciej (2026-11-26, answers sheet):** other, “How would that work?” → Open: explained in its smaller form (with 34 c the teammate gets a task and an excerpt, never the email itself).
- **Maciej (2026-11-26, after the explanation):** a. → Assign makes a task for the teammate with a note, a due date and the excerpt you choose; they reply from their own account; the email shows when the task is done. No shared email (34 c).

**37 · Shared inboxes (hello@, support@)**
- A team inbox several people work from, with assignment and "who's replying" (Front, Missive).
- **a.** In v4 · **b.** Its own plan later.
- *Recommend b:* it's a different product (a help desk); v4 makes personal mail team-aware first.
- **Maciej (2026-11-26, answers sheet):** b.

#### H · Agents and where Mail lives

**38 ★ · What agents can do with your mail (MCP)** · (c, re-decides Q-E6 "metadata only")
- Today an agent can list, search, link and snooze, but its snooze never reaches the Mac.
- **a.** Agents' triage really happens (Done, snooze, label, pin, link) through a queue the Mac applies; reading a body is opt-in per account; agents can write **drafts** that wait in your Drafts; agents **never send**.
- **b.** Keep metadata only and remove the snooze tools that don't work.
- *Recommend a:* "AI only through MCP" means MCP has to be good; drafts-never-send keeps you in control. Needs Mike (§6, cost S–M).
- **Maciej (2026-11-26, answers sheet):** a.

**39 ★ · Mail stays on the Mac** · (c, re-opens "the inbox never leaves the machine")
- Spark and Superhuman run on servers, which gives them phones, web and on-time sending. Moduo keeps your mail on the Mac only.
- **a.** Keep it Mac-only for v4; sharing (34) and send later (17c) are the only, opt-in exceptions.
- **b.** Plan a server copy so Mail works on the web and, later, the phone. Needs Mike: a large change.
- *Recommend a:* privacy is the top reason people leave Spark, and it's Moduo's edge; revisit with mobile, which is its own plan.
- **Maciej (2026-11-26, answers sheet):** a, “No plans for a server copy for now, and probably not in years. Also Windows of course.” → Mail stays on the person's computer: Mac and Windows. “On the Mac” wording becomes “on your computer” everywhere. With 17 a and 34 c, no mail content leaves the computer; only links (as today) and 38's agent queue touch the server.

**40 · Instant next email (for Mike)** · (b)
- The engine reads the next and previous emails' bodies ahead of time, so opening the next email never shows "downloading". Cost S.
- **a.** Yes · **b.** No.
- *Recommend a.*
- **Maciej (2026-11-26, answers sheet):** a.

#### I · Vocabulary and principles

**41 · One name for an email exchange**
- Chat already uses "thread" for replies. Mail today mixes "thread" and "conversation".
- **a.** "Conversation" in the list and reader; a link chip says "Email" with the subject. · **b.** "Thread".
- *Recommend a:* no collision with Chat, and "email" is what people call it.
- **Maciej (2026-11-26, answers sheet):** a.

**42 · "Done" vs "Archive"**
- *Since v1.8.1:* the new public shortcuts page calls `e` "Archive". With a (the verb is Done) the page should say "Done"; noted for the build.
- The verb is **Done** everywhere; the place it goes is **Archive** (where you find done mail).
- **a.** Keep both words in those roles (today) · **b.** Call the place "Done".
- *Recommend a:* Archive matches the server folder people see in other clients.
- **Maciej (2026-11-26, answers sheet):** a.

**43 · Densities reach Linear level**
- Comfortable (two lines), Compact (one 32 px line), and a new **Dense** (one 28 px line, smaller avatars, no snippet).
- **a.** Add Dense · **b.** Keep two densities.
- *Recommend a:* the densest setting should reach Linear and Notion (customization rule). Frame 9.
- **Maciej (2026-11-26, answers sheet):** a.

**44 · Light theme gets the same care as dark**
- Every frame in this plan ships in light and dark (T in the prototype). Light-mode tuning was out of scope in AGENTS.md; Mail's reading surface is where light matters most (email bodies are designed light).
- **a.** In scope for Mail v4 · **b.** Out, as today.
- *Recommend a:* most HTML email is designed on white, and readers often read in light.
- **Maciej (2026-11-26, answers sheet):** a.

---

**45 · One name for the "what this email touches" view**
- *Since v1.8.1:* Chat already ships ⌥1 as **Details** (⌥1 Details · ⌥2 reply chains · ⌥3 files, listed on the public shortcuts page). That strengthens a, and the ⌥-digit pattern for panel views matches call 3.
- Calendar's plan calls its version **Details** (everything linked to an event). Mail's frames call it Links.
- **a.** Details, app-wide · **b.** Links.
- *Recommend a:* one name per concept across modules, and "Links" collides with the `l` Link verb.
- **Maciej (2026-11-26, answers sheet):** a. → Details, app-wide: the Links view is renamed in round 2's frames.

**46 · What the right panel does in a narrow window** · (c, re-decides MI's "folds to a 40 px strip below 1180 px")
- The critics found the reader squeezed to a sliver at 1024 px with the panel open. Calendar's 30 Oct review stopped its panels folding at all.
- **a.** Below 1200 px the panel hides; its bottom-bar toggle brings it back over the reader · **b.** Keep the icon strip (today) · **c.** Never hide; the list narrows instead.
- *Recommend a:* no edge strips (the 3×3 rule) and the reader keeps its width. It should be one app-wide rule; I'll match whatever you pick for Calendar. The prototype draws a.
- **Maciej (2026-11-26, answers sheet):** a.

#### J · The bottom bar, in every module (added 2026-11-26, after his answers)

His words: *“It made sense with specific places in tasks … because none of the options on the bottom bar (search, new, qc) made sense then. I can't even find the situation in which that bottom bar changed now. We should be consistent with this, and need to talk in-depth about what it means for all modules.”*

**What the app does today** (read from `apps/app/src/components/app/bottom-bar-mode.ts` and its users on `origin/maciej`; not checked live). The bar is the left panel's toggle, a centre, and the right panel's toggle. The centre holds **Search · Quick capture · New** (Search opens the module's own search in Chat and Notes, ⌘K elsewhere). A *mode* swaps the centre for its own actions with keys, then More ▾, and Esc ends it (Tasks 82b, one mode at a time). Every place it happens:

| Where | How you get there | The row |
| --- | --- | --- |
| Tasks · Inbox triage | Tasks → Inbox, click one task that has no parent | Accept 1 · Decline 2 · Duplicate 3 · Snooze H |
| Tasks · several selected | Any Tasks list, ⇧-click or ⌘-click a second task | Complete Space · Focus Q · Assign @ · Tag # · Date D · Delete ⌫ · More ▾ · “4 selected · Esc” |
| Chat · messages picked | Select messages in a conversation | Move M · Task T · Delete ⌫ · “2 selected · Esc” |
| Chat · Catch up | Chat → Catch up, while anything is left | Reply R · Done Space · Task T · Later H · Open ⏎ · More ▾ · “5 left · Esc” |
| Home | Always | The panel toggles' places hold the page dots and Edit |
| Mail on the web | Always | Quick capture and New hidden (no compose on the web) |

Calendar's plan (its call C2b, open) proposes a tool of its own in the centre: Search · Today · New.

**The pattern under what he liked:** every mode today has verbs that exist *only in that moment* (Accept/Decline/Duplicate only in the Inbox; Later and Done only in Catch up; acting on several at once only in a selection). An open task, note or message never changes the bar: its actions stay on it. Mail's 2a broke that, because Done, Snooze and Reply work on any email anywhere. The prototype's Bottom bar → “Every module” draws every row above and what Mail would add.

**47 ★ · When the bar's centre changes, in every module** · (a, writes down 82b's rule)
- **a.** Only for a mode: several items selected, or a place with its own triage verbs (Tasks' Inbox, Chat's Catch up, Mail's Set aside). An open item keeps its actions on itself.
- **b.** Also whenever one item is open (an email, a task, a note): its actions move to the bar.
- **c.** Never: the bar never changes; a selection gets a floating row.
- *Recommend a:* it's what Tasks and Chat already do, it matches his 2 b, and Search, Capture and New stay where you expect them.
- **Maciej (2026-11-26):** a. → The rule for every module: the bar's centre changes only for a mode (several selected, or a place with its own triage verbs). An open item keeps its actions on itself.

**48 · Mail's modes** · (b)
- **a.** Several conversations selected, and Set aside's answer-in-one-pass page.
- **b.** Also the Inbox with one email selected, like Tasks' Inbox.
- **c.** Only several selected.
- *Recommend a:* Done, Snooze and Reply work on any email anywhere, so they belong on the email; Set aside's Send & next and Skip exist only on that page.
- **Maciej (2026-11-26):** a. → Mail has two modes: several conversations selected, and Set aside's page. An open or selected email never changes the bar; 2 b stands.

**49 · The bar's normal centre** · (c for Calendar's C2b)
- **a.** The same three everywhere, each about this module: Search searches it, New makes its item; ⌘K stays app-wide.
- **b.** The three plus up to two of the module's own tools (Calendar's Today).
- **c.** Each module picks its own.
- *Recommend a:* one bar you never re-learn; a module's own tools go in its toolbar. Today Search falls back to ⌘K in modules without their own search; a would give each module one.
- **Maciej (2026-11-26):** a. → Search · Quick capture · New in every module, each about the module you're in; ⌘K stays app-wide. Calendar's Today goes in its own toolbar (§7 item 9). Modules without their own search get one.

**50 · Where Send lives while you write** · (b)
- **a.** In the composer, like Chat; the bar keeps its tools.
- **b.** In the bar (round 1's Writing frame).
- *Recommend a:* under 47 a writing isn't a mode, and Chat's composer already works this way.
- **Maciej (2026-11-26):** a. → Send, Schedule and the rest live in the composer; the bar keeps its tools while you write.

**51 · Finding a mode** · (c, changes how Tasks' Inbox and Chat's Catch up open)
- **a.** A queue (Tasks' Inbox, Chat's Catch up, Mail's Set aside) opens with its first item selected, so its row is already there.
- **b.** The row appears once you select something (today).
- *Recommend a:* a mode you have to stumble into isn't a tool. Selecting several stays deliberate and needs no hint.
- **Maciej (2026-11-26):** b. → Queues keep today's behaviour: the row appears once you select something. Tasks' Inbox and Chat's Catch up don't change; Set aside works the same way.

### Round 2a (2026-11-27): every surface, state by state

Round 1 settled the shape (1–51). Round 2a lays every surface against every state and marks who settles each cell: **a call he answered** (number), **agent's choice** (what a careful designer does by default, deferred to him, revisitable; drawn so he can overrule it), or **needs a call** (52 onward, below). The prototype `prototypes/round-2a.html` draws every row; its state switcher holds every column.

**Two baseline fixes that round 1's answers overturned** (§1.5 updated):
- **B1** (Send off screen) assumed the composer's buttons move to the bar; 50 a keeps them in the composer. Answer: call 53.
- **B8** (row actions over the preview text) assumed the actions move to the bar; 2 b keeps them on the email. Answer: call 54.

#### The matrix

Cells: number = settled by that call · **A** = agent's choice (one line why, in the prototype's caption) · **52+** = a new call · — = the state can't happen there.

| Surface | Default | Empty / first run | Loading | Error | Offline | Dense | Long content | Overlays |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Rail** | 4 a (Inbox · Set aside · Snoozed · Follow-ups · Drafts · Sent · Accounts · Saved searches · More); Outbox appears while it holds mail (A) | First run: only "Connect an account" (A, round 1 critics) | Counts as skeletons, places usable (A) | Per-account "Couldn't sync · Retry" under the account (A) | Accounts dimmed with "Offline" (A) | 43 a (rows 28 px) | Six splits + many folders: folders fold, splits show "+N" (6 a) | Account menu (A) |
| **List: Tabs** | 5 ok: Personal · splits · Notifications · Newsletters; × on splits (6 a); empty tabs hide; 20 b check-in line on return | "{Tab} is clear" once (A); first sync shows progress, not "clear" (A) | Skeleton rows (A) | **A: new** "Couldn't load this list · Retry" (today a failed read looks like "clear") | Cached rows + "Offline · showing what's on this computer" (A) | 43 a Dense (28 px, no snippet) | 300+ conversations, 120-character subjects, 40-person threads (A) | Hover actions **54**; right-click menu (A); Group by sender 7 a |
| **List: Sections · Cards · Simple list** | 5 ok, one frame each | Same as Tabs (A) | Same (A) | Same (A) | Same (A) | Dense applies to Sections and Simple list; Cards keep 3 rows (A) | Sections fold past 50 (A) | — |
| **Reader** | Split or Full **52**; toolbar on the email (2 b: Done · Snooze · Set aside · Reply · Task · ⋯ with Print ⌘P 18 a; Schedule ⇧C 30 b; Discuss in chat ⇧D 35 a); summary line under the subject (28 a, "Task · Hero photos · 2 more") | Nothing open: a quiet "Nothing open · j/k to move" (A) | Body pending: header now, body skeleton (A); 40 a reads ahead | "Couldn't download this email · Retry" (A) | Body not on this computer yet: "Comes in when you're online" (A) | — | 30-message thread: older messages folded to "12 earlier" (A); huge newsletter scrolls inside (A) | Invite bar 31 a (states below); tracker and unsubscribe bars (kept); "Why here?" sheet (kept) |
| **Composer (inline)** | Send, Send later and the snippet picker always on screen **53**; `/book` inserts a booking link (30 b, A); 13 a rich text; 16 b Bcc chip + groups; one signature per address (15 b); `;;` snippets; ⌘; templates 14 a | — | Attachments uploading with progress (A) | Failed send: one banner style across Mail, on the draft and in Outbox (A, closes B7) | Send goes to Outbox: "Sends when you're back online" (A) | — | Long reply: Send stays in view (53) | Send later picker 17 b; template picker; snippet picker kept in view (closes B1's second half) |
| **Popped-out draft** | 24 a: its own small window, Put back ⌘⇧D | — | — | Same failed-send banner (A) | Same Outbox line (A) | — | Scrolls inside its window (A) | Closing the window keeps the draft in Drafts (A) |
| **Send later and Outbox** | 17 b: picker (Tonight 18:00 · Tomorrow 9:00 · Monday 9:00 · Pick a time); scheduled emails wait in Outbox as "Sends Mon 9:00" **55** | Outbox hidden when empty (A) | — | Scheduled send failed: same banner, "Retry now" (A) | Scheduled time passes offline: sends when back, marked late (17 b) | — | — | "Sent 40 min late · your computer was asleep" note on the sent email and in Sent (17 b, A for wording); quitting with mail due **55** |
| **Set aside page** | 9 a: each email with its reply open; ⌘↵ Send & next; bar row after a selection (48 a, 51 b) | "Nothing set aside" (A) | Skeleton cards (A) | Per-card failed send (A) | Replies queue in Outbox (A) | Cards shrink to the first 3 lines (A) | 25 emails: one card at a time scrolls (A) | — |
| **Right panel** | 3 a: Contact first · Today · Task · Details (45 a) · keys **56**; Note view after `n` **57** | Contact for an unknown sender: "Add as contact", never for a bot (A, closes B10) | Skeleton (kept from round 1) | "Couldn't load · Retry" (A) | Contact and Today show what's on this computer (A) | — | Contact with 40 open tasks: top 5 + "Show all" (A) | 46 a: below 1200 px hidden, the bar toggle brings it back over the reader |
| **Task and handoff** | 26 a: row shows "Task · due Fri"; new reply flags the task; completing offers "Also mark the email as Done". 36 a Assign → **58** | — | — | Task couldn't be created: toast with Retry (A) | Task queued until online (A) | — | — | Assign sheet: teammate, note, due date, excerpt (36 a) |
| **Search** | Mail's own search (`/`, and the bar's Search in Mail, 49 a); 22 a plain dates and file types; Save as split (6 a) | "No results · try 'last month' or has:pdf" (A) | Results stream in (A) | — | Searches what's on this computer, says so (A) | — | 2,000 results: grouped by month (A) | Operator suggestions (A) |
| **Bottom bar** | 49 a: Search · Quick capture · New; Quick capture offers "Link to: <subject>" (32 a) | First run: the same three; New opens Connect (A, keeps 47 a and 49 a) | — | — | — | — | — | Several selected (48 a, 47 a row); Set aside after a selection (48 a); **web 59** |
| **Toasts and notices** | One toast at a time above the bar, clear of the panel toggles; it leaves after Undo (A, closes B5) | — | — | Failed action: "Couldn't move 3 · Retry" (A) | — | — | — | — |
| **Settings → Mail** | Accounts and aliases · per-account notifications (19 a) · signatures (15 b) · auto Cc/Bcc (16 b) · Screener (23 a) · templates (14 a) and snippets · rules · priority people · blocked senders · grouped senders (7 a) · history depth and storage · default mail app (Mac and Windows) · agents reading bodies (38 a) · Display layout (5 ok) and density (43 a) | No accounts: Connect | — | Account needs reconnecting (A) | — | — | — | Out-of-office: link to the provider (25 b) |
| **Settings → Keyboard** | 21 a: presets Moduo · Superhuman/Gmail · Spark · Apple Mail, for every module's keys; the shortcut sheet links here | — | — | — | — | — | — | Shortcut sheet (?) with "Change in Settings" (21 a) |
| **First run** | Connect an account (Gmail · Microsoft · iCloud · Other); Screener offer once (23 a); first sync progress (A) | — | First sync: "Bringing in the last 90 days · 2,140 of 6,800" (A) | Sign-in failed: provider's reason + Try again (A) | "Connect when you're online" (A) | — | — | — |
| **Invites** | 31 a: Accept `y` · Maybe `⇧Y` · Decline `⇧N`, Today on that date beside it (A for keys) | No calendar connected: "Connect a calendar to answer here" (A) | — | Answer couldn't be sent · Retry (A) | Answer queued until online (A) | — | A recurring invite asks "This one or all" (A) | Already answered, updated, cancelled and past invites each read differently (A) |
| **Other places** | Snoozed, Follow-ups (with the due reminder), Drafts, Sent (Send again 16 b), Trash, Spam, folders, Subscriptions, Attachments (Space previews), New senders (`y`/`b` only there, A), Recently seen (11 b): each a list in the same row style (A) | Each has its own empty line (A) | Same as the list (A) | Same as the list (A) | Same as the list (A) | Same as the list | Load more history and backfill progress at the end of an account's list (A) | Move and Labels dialogs (`m`) (A) |
| **Group by sender** | 7 a: one row per grouped sender or domain with a count; opening it lists theirs; Done all; Ungroup in ⋯; the grouped list in Settings → Mail (A) | — | — | — | — | — | 300 from one sender: one row (A) | — |
| **Several selected** | 48 a: the bar row is the actions; the reader shows only who and how many, no second set of buttons (A) | — | — | Failed action toast (A) | — | — | 200 selected: "200 selected" (A) | — |
| **Sheets** | Discuss in chat (35 a): channel or person, your message, an excerpt you pick (empty until you pick) · Assign (36 a) · Undo send countdown in the toast, also after Send & next and from the popped-out window (A) | — | — | Post failed · Retry (A) | Queued until online (A) | — | — | — |
| **Drag** | 33 a: a drag preview with a count, targets light up, "Linked to Hero photos · Undo" (A); dropping on a chat channel **61** | — | — | — | — | — | — | — |
| **Notifications** | 19 a per account; a click opens that conversation in Mail; Windows uses the taskbar badge (A) | — | — | — | — | — | — | — |
| **Agents** | **60** (what an agent's drafts and triage look like) | — | — | — | — | — | — | Settings → Mail: "Agents can read email bodies" per account, off (38 a) |
| **Accounts** | Several accounts: a small account mark on rows; the From picker; a reply goes from the address the email was sent to, with that address's signature (A) | — | — | — | — | — | — | — |
| **Windows** | 39 a: same layout; keys shown as Ctrl (A); the popped-out draft is an ordinary window (A); window buttons on the right (A) | | | | | | | |

**Keys** (checked 2026-11-27 against the app's registry, `lib/hotkeys/registry.ts`, and every module's own keys; agent's choices unless a call is named):

| Key | Does | Note |
| --- | --- | --- |
| j/k · ↵ · Esc | Move · open · back (Full, 52) | today |
| e · ⇧E | Done · not done | today; 42 a |
| s · ⇧S | Snooze · Set aside | 10 b; ⇧S is Tasks' status menu, a different module, so no clash |
| p · w · t · l | Pin · Remind if no reply · Task · Link | today |
| n | Note (29 a; opens per 57) | was the private note |
| @ | Assign to a teammate (36 a) | the same key Tasks uses to assign; `a` stays Reply all (10 b) |
| r · a · f | Reply · Reply all · Forward | today |
| c · ⌘N | New email | today |
| ⌘↵ · ⌘⇧↵ | Send · Send & Done; on Set aside's page ⌘↵ is Send & next (9 a) | today |
| ⌘⇧D | Pop the draft out / put it back (24 a) | free everywhere |
| ⌘⇧L | Send later (17 b) | free everywhere |
| `;;` · ⌘; | Snippet · template picker (14 a) | **not ⌘⇧T:** the Notes editor uses it for "make a task", and the composer is built on that editor (13 a) |
| ⌥1–⌥5 · ⌥0 | Panel views (56; ⌥5 Note) · show or hide the panel | today's ⌥ pattern; Mail's ⌥ keys move onto the panel's own binding (build note: both bind them today) |
| y · ⇧Y · ⇧N | Invite: Accept · Maybe · Decline (31 a) | `y`/`b` allow and block only in New senders |
| ⇧C · ⇧D · ⌘P | Schedule (30 b) · Discuss in chat (35 a) · Print (18 a) | free in Mail |
| g h · g r | Go to Set aside · Recently seen | next to today's `g` chords |
| [ ] | Previous / next tab, or section in Sections and Cards | today for tabs |
| Esc | Clears, in order: selection → composer → panel → back out of Full | four jobs, one order |
| / | Mail's search (also the bar's Search, 49 a) | today |
| ? | Mail's keys, with "Change in Settings → Keyboard" (21 a) | today Mail's own sheet; the app sheet has no Mail section yet |
| ⌘1–⌘7 | Switch module | why 16's field keys were dropped |

Today's other Mail keys stay as they are (m u x o z # ⌫ ⇧J ⇧K ⌘A F6, the `g` chords). Snooze is `s` here but H in Tasks' Inbox and Chat's Catch up: noted for the presets (21 a). Build notes: the app's copy still says "this Mac" in a few places; it becomes "your computer" (39 a). `l`'s label adds projects (27 a).

On Windows every ⌘ reads Ctrl (the registry already maps it). The desktop app has no clashes; the browser ones (Ctrl+⇧D, Ctrl+L and others) only matter on the web, where Mail can't write anyway (59). Presets (21 a) need a remapping layer the app doesn't have yet; it's new work, app-wide, and goes to the build plan.

#### The calls round 2a opens (52 onward)

**52 ★ · Which layout a new person starts in** · (settles 1's default)
- Both layouts exist (1). **a.** Full first: the list fills the centre, Enter opens the conversation, Esc goes back; Split is a Display choice. **b.** Split first, Full a Display choice. **c.** Ask once on first run.
- *Recommend a:* you leaned Full; it keeps the 3×3 grid with the right panel open at 1440 px, and in Full j/k inside an open email moves to the next one, so triage stays one key per email.
- **Maciej (2026-11-27):** a. → Full first; Split is a Display choice.

**53 · Where Send sits while you reply** · (closes B1)
- Today the reply opens below the thread and Send ends up off screen. **a.** The reply opens under the last message and the page scrolls to it; its Send row sticks to the bottom of the reader while you write. **b.** The reply docks at the bottom of the reader at a fixed height; the thread scrolls above it. **c.** The reply takes the whole reader, the message you answer quoted above it.
- *Recommend a:* you write in reading order, under what you answer, and Send, Send later and the snippet picker never leave the screen.
- **Maciej (2026-11-27):** a. → The reply opens under the last message; its Send row sticks to the bottom of the reader.

**54 · Actions on a list row** · (closes B8)
- With 2 b the email keeps its toolbar; the list still needs mouse actions. **a.** On hover the row's date swaps for four icons at its right end (Done · Snooze · Set aside · Task), never over the subject or preview. **b.** No row icons: keys, the open email's toolbar and the right-click menu. **c.** A column of icons that's always visible.
- *Recommend a:* Spark and Gmail work this way, the text is never covered, and it costs no width.
- **Maciej (2026-11-27):** a. → Hover swaps the date for Done · Snooze · Set aside · Task.

**55 · Scheduled mail when you quit** · (follows 17 b)
- Scheduled emails wait in Outbox as "Sends Mon 9:00". **a.** Quitting Moduo with an email due in the next 24 hours asks once: "1 email is scheduled for 9:00 tomorrow. It sends when you next open Moduo." Quit · Keep open. **b.** No question; the late note after sending is enough. **c.** a, plus a scheduled count on Outbox in the rail.
- *Recommend a:* the only way 17 b can surprise you is quitting the night before, and one question at quit time prevents it.
- **Maciej (2026-11-27):** a. → Quitting with an email due in the next 24 hours asks once: Quit · Keep open.

**56 · Keys for the right panel's views** · (follows 3 a and 45 a)
- Chat ships ⌥1 Details · ⌥2 reply chains · ⌥3 files. Mail today: ⌥1 Today. **a.** ⌥1 is always the view a module opens with: Mail ⌥1 Contact · ⌥2 Today · ⌥3 Task · ⌥4 Details · ⌥5 Note (Chat and Calendar already fit; with no task, ⌥3 offers "Make a task"). **b.** Details is ⌥1 in every module: Mail ⌥1 Details · ⌥2 Contact · ⌥3 Today · ⌥4 Task · ⌥5 Note (Calendar's ⌥3 Plan and Chat's order would move too). **c.** Keep Mail's today (⌥1 Today).
- *Recommend a:* ⌥1 always gets you back to where the panel started, and the order matches the switcher's list.
- **Maciej (2026-11-27):** a. → ⌥1 is always the view a module opens with; Mail ⌥1 Contact · ⌥2 Today · ⌥3 Task · ⌥4 Details · ⌥5 Note.

**57 · Where a note made from an email opens** · (follows 29 a)
- **a.** In the right panel as a Note view with "← email", like a task after `t`. **b.** In Notes (you leave Mail). **c.** Quietly, with a toast "Note made · Open".
- *Recommend a:* you keep the email beside the note you're writing, and it matches `t`.
- **Maciej (2026-11-27):** a. → The note opens in the right panel beside the email.

**58 · When a teammate finishes a task you assigned from an email** · (follows 36 a; agent's choice a, answer only to change it)
- **a.** The email shows "Tomasz finished this" with one-click Done, like 26's "Also mark the email as Done". **b.** The email is Done automatically. **c.** Nothing on the email; you see it in Tasks.
- *Recommend a:* you still decide what leaves your inbox, and it reads the same as your own tasks (26 a). 36 a already implies it, so a is drawn as decided.
- **Maciej (2026-11-27):** a, “better language is needed here. Maybe "Also mark the email as Done"?” → The email says "Tomasz finished this" with **Also mark the email as Done**. The same words replace "Also Done the email" when you complete your own task (26 a).

**59 · The bottom bar in Mail on the web** · (follows 49 a)
- Mail lives on your computer (39). On the web, Mail today lists only the conversations linked to your work (subject, sender, the task or note they belong to) and hides Quick capture and New. **a.** Keep the three tools: Search searches those linked conversations, Quick capture works as anywhere, New explains that writing happens on your computer. **b.** Search and Quick capture; New hides. **c.** No tools (today).
- *Recommend b:* both really work on the web, and a button that only explains itself is noise. New is the one honest exception to 49 a.
- **Maciej (2026-11-27):** b. → On the web: Search and Quick capture; New hides.

**60 ★ · What an agent's work looks like in Mail** · (follows 38 a)
- Agents can Done, snooze, label, pin and link (applied by your computer, even if it was off when they asked) and write drafts, never send. **a.** A quiet line at the top of the inbox, "Claude did 12 things since 9:00 · Review · Undo all", and an "Agent draft" mark on drafts they wrote. **b.** Every agent action waits for your OK in a review list. **c.** No line; each email's history says who did what.
- *Recommend a:* you see it happened and can take it back in one click, without approving each step.
- **Maciej (2026-11-27):** a. → "Claude did 12 things since 9:00 · Review · Undo all" at the top of the inbox; an "Agent draft" mark on drafts agents wrote.

**61 · Dropping an email on a chat channel** · (33 a meets 35 a)
- **a.** The drop opens the Discuss in chat sheet, so you choose the message and the excerpt before anything is posted. **b.** The drop only links the email to the channel; nothing is posted.
- *Recommend a:* a teammate never sees an excerpt you didn't pick, and it's the same sheet as `⇧D`.
- **Maciej (2026-11-27):** a. → The drop opens the Discuss in chat sheet; nothing posts until you send it.

**62 · Saved searches and tabs** · (4 a meets 5 ok and 6 a)
- The rail you approved has a Saved searches section; splits turn saved searches into tabs. **a.** One thing: every saved search is a tab (up to 6); the rail section goes. **b.** Two things: saved searches live in the rail, and "Make a tab" promotes one (up to 6 tabs).
- *Recommend b:* a search you run weekly isn't a queue you triage, and six tabs fill fast.
- **Maciej (2026-11-27):** b, “Whether someone uses tabs or not should be a display setting. I don't use tabs at all, I use the simplest view and see all of my mail on one list.” → Saved searches live in the rail; "Make a tab" promotes one (up to 6) and only shows when the layout is Tabs. Tabs are one of the four Display layouts (5 ok), not something everyone has; in Simple list all mail is one list and the rail's saved searches are how you narrow it.

### Round 2b (2026-11-27): what round 2a's answers open

Read against every answer in 52–62: **no new product questions.** What follows from them is decided here (agent's choices, revisitable) and drawn in `prototypes/round-2a.html`:

- **Simple list, the layout Maciej uses (62 b):** every conversation in one list by date, people, notifications and newsletters alike; nothing grouped unless you group a sender yourself (7 a). Its narrowing is the rail: Inbox, the places, and saved searches. "Make a tab" isn't offered here; it shows only in the Tabs layout.
- **Display → Layout** is the one switch between Tabs, Sections, Cards and Simple list, remembered per person; Tabs is what a new person sees (5), and the switch sits in the list header's Display menu as well as Settings → Mail.
- **58's wording** ("Also mark the email as Done") is used everywhere that offer appears: your own task (26 a), a teammate's (36 a), and the Task view.
- **Full first (52 a) with hover icons (54 a) and Dense (43 a):** at 28 px the four icons still fit in place of the date; in Full, j/k inside an open conversation moves to the next one, and Esc returns to the list with the row you left selected.
- **Quitting with mail due (55 a) on Windows:** closing the last window counts as quitting and asks the same question.
- **Agents' line (60 a):** appears only when an agent did something since you last looked; Review opens the list of actions with Undo on each; it doesn't show in Simple list's count or the Dock badge.
- **Cross-module:** §7 records what this asks of Calendar (Mail has no Schedule view or offer; the ⌥1 rule), Tasks (the wording, assigned-task completion), Chat (drops open the sheet) and Settings (keyboard presets, app-wide).

**Round 3, reconcile (2026-11-27, from the morning's fetch):** `maciej` has two Mail commits since this plan's base (Mail Today on the person's own clock; failed prefs reads no longer look empty), neither touching a call. Calendar's plan (`origin/t/maciej/calendar-plan` @ 41ad9a4ac) still expects Mail to host its offer and a Schedule view, and a Today button in the bar; §7 now answers both (30 b, 49 a) and adds the ⌥1 rule (56 a). Nothing on `develop` changes Mail. Re-check both right before the spec.

**Next:** one final prototype that draws only the answers, through the blind-critic loop (bar 8.0), then the spec.

### Round 1 prototype: blind critics

Three fresh critics per round (the jury is "partly checked, not calibrated", so scores are estimates), prototype grading (0.375 Usability + 0.3125 Craft + 0.1875 Platform + 0.125 Character; speed isn't judged on a prototype). Dossiers are local (`.lab/`, gitignored).

| Round | Overall | Usability · Craft · Platform · Character | Gates (a11y · states · layout · system · pointer) | Severity 3 confirmed |
| --- | --- | --- | --- | --- |
| r1 | 6.75 | 6 · 7 · 7 · 8 | 8.5 · 10 · 10 · 9 · 10 | Person panel didn't follow the open email (3/3); reader collapsed at 1024 px (3/3); bulk summary named the wrong people (2/3); first run showed connected accounts (3/3, sev 2–3) |
| r2 | 7.13 | 7 · 7 · 7 · 8 | 8.5 · 10 · 10 · 9.2 · 10 | Right panel rows and collapsed messages not reachable by Tab (1 run sev 3, 1 run sev 2) |
| r3 | 7.13 | 7 · 7 · 7 · 8 (all three runs identical) | 8.5 · 10 · 10 · 8.7 · 10 | none |

All three critics read the idea the same way: *"mail as a keyboard-first triage desk inside the work: every email shows its task, project, person and calendar, and you finish an email by turning it into linked work."* That matches the intended idea (§3).

Fixed after r1: the Person panel follows the focused email (a multi-select shows the selected people, loading shows a skeleton); the right panel folds away below 1200 px so the reader keeps its width; the bulk summary and a check mark show the real selection; first run shows only "Connect an account"; compact rows keep the subject and shrink chips to icons; a skip link plus one tab stop per group puts the list two Tabs away; Inbox clear shows once; Send later opens beside its button and isn't styled as primary; the invite ghost sits beside the clashing event; "Done all" names its section; one hour format.

After r2: keyboard reaches panel rows and collapsed messages; first run's bar offers only Connect; Schedule has a legend; selection labels match; stronger hover; full long subject; panel data matches Today. After r3 (polish, no re-score): message avatars round again (a CSS clash), compose header on separate rows, format toolbar clear of the selection, Busy hatched and Offered outlined, account counts clear with the inbox, focus ring outside filled buttons, Today titled by its date when it shows another day.

**Bar not met (8.0) after three rounds, as expected for a shape prototype:** it is a set of variants, not one finished module. What holds the score at 7: polish items (identity colours not yet tokens, one light-mode contrast pair) and what a prototype can't show (undo, journeys). The final prototype gets its own critic loop before the spec.

### Design review 1 of the final prototype (2026-11-28)

Maciej, after the critic rounds: the prototype “is not using the correct moduo components and surfaces”, and he wants the fixes shown step by step. His points, and what changed (step 1):

| His point | Change |
| --- | --- |
| The bottom bar's middle never shows labels or shortcuts for Search, Quick capture, New | Icon-only buttons; name and key only in the tooltip, as `global-bottom-bar.tsx` draws them. Mode rows keep label and key |
| The three panels read as one box | Three separate cards (16 px radius, hairline border, 8 px gaps), as `feature-panels-shell.tsx` |
| Three search icons; only the bottom bar's global one should exist | One search, the bar's (49 a) |
| The top bar isn't close (not part of this task) | Matched to the real top bar anyway, so the frame reads right |
| "7 conversations · 3 unread" isn't needed; counts are in the left panel. Avoid the middle dot (·), common on slop pages | Header count removed; no "·" anywhere in Mail's copy |
| Archive, deleted and similar should use the bottom row Tasks and Notes have; he never discussed Subscriptions and Attachments as left-panel items | Archived, Deleted and Spam in the left panel's bottom row (`SidebarFooter`), Recently seen as its icon-only item; Subscriptions and Attachments leave the left panel (call 63) |
| What does the cog do? Settings belong in the global Settings screen | Cog, sync icon and the "Mail" title row removed; New message button removed (New is the bar's); Connect account moves to Settings → Mail |
| The selected email's stripe on the left is odd; reuse other modules' active states | Tasks' list-row selection (tint plus hairline, rounded); left-panel places use the neutral active fill; no stripes |
| "Since 8:30" adds mess; quiet by default | Removed (call 20 → c) |

Also found: Tasks' own bottom-bar mode row separates its actions with "·" today; Mail's rows use spacing instead.

**63 · Where Subscriptions and Attachments live** · (c, re-decides 4 a's More list)
- Both exist in Mail today (since 1.8.0). **Subscriptions** lists every newsletter and notification sender, with one-click Unsubscribe and how often each writes. **Attachments** lists every file you've received, newest first, with Space to preview and a jump to its email.
- **a.** No left-panel rows: Subscriptions opens from the Newsletters tab's menu ("Manage subscriptions"), and Attachments becomes a search filter (the bar's Search, "Files" chip, `has:attachment`). **b.** Both in the left panel's bottom row as icon-only items. **c.** Drop both.
- *Recommend a:* each is used now and then, from the place you'd think of it (a newsletter, a search for a file), and the left panel stays places you work in.
- **Maciej (2026-11-28): a.**

**64 · The middle dot in the bottom bar's rows, app-wide**
- The shared bottom bar puts "·" between the actions of every module's row today (Tasks' Inbox, Tasks' selection, Chat's rows). **a.** Drop it everywhere: actions separated by spacing. **b.** Drop it in Mail only.
- *Recommend a:* one bar, one look; it's a one-line change in the shared component.
- **Maciej (2026-11-28): a.**

**65 · What Send & next does to the email on Set aside's page** (9 a)
- **a.** The email you answered is Done (goes to Archive), like Send & Done. **b.** It stays in the inbox, no longer set aside. **c.** It stays set aside until you clear it.
- *Recommend a:* answering it was the reason it was set aside; b and c leave work you've finished in a queue.
- **Maciej (2026-11-28): a.** He also asked for the whole build in one go (MV4-2 to MV4-13) before he reviews: "Go through everything and then I'll modify afterwards. I'm not sure what to look at yet and it's hard to catch relevant mistakes on an unfinished product."

### Final prototype: blind critics (2026-11-28)

`prototypes/final.html` draws only the answers (1–62 and round 2b), 64 states, with Prototype · Why · Score tabs. Three fresh generalist critics per round; prototype grading (0.375 Usability + 0.3125 Craft + 0.1875 Platform + 0.125 Character). Dossiers local (`.lab/`).

| Round | Overall | Usability · Craft · Platform · Character | Gates (a11y · states · reliability · layout · system · pointer) | Severity 3 confirmed |
| --- | --- | --- | --- | --- |
| r1 | 7.13 | 7 · 7 · 7 · 8 (Usability 6–7, stable) | 10 · 10 · 10 · 10 · 8.9 · 10 (a11y was 2.5 before a pre-round fix) | Counts disagree across sidebar, header and tabs (3/3) |
| r2 | 7.50 | 8 · 7 · 7 · 8 (Platform 7–8, Character 7–8) | 10 · 10 · 10 · 10 · 9.1 · 10 | none |
| r3 | 7.50 | 8 · 7 · 7 · 8 (Usability 7–8, Platform 7–8) | 10 · 10 · 10 · 10 · 10 · 10 (no token drift) | none |

All three read the idea the same way: *an inbox where every email sits beside the work it belongs to (task, meeting, person), cleared with one-key verbs, with Set aside's answer-in-one-pass page as the signature.*

**Bar not met (8.0) after three rounds; stopped as the studio rule says.** Craft and Platform sit at 7. What holds Craft: row states that look alike (account mark, cursor, selection, hover) and small count and copy slips. Platform is capped by what a prototype can't show (native menus, window chrome, real key journeys). After r3 (polish, no re-score): the account mark moved to an avatar ring, one unread marker, named hover actions with a distinct Task glyph, cursor ≠ selection ≠ hover, counts that say what they count, the active Set aside card marked, offline and error copy and banners aligned, the keys sheet regrouped, and the scheduled-send condition stated where you pick the time.

After r2: key caps in every hint sentence; loading skeletons match real rows and counts; overlapping events side by side in Today; first-run providers as real buttons; identity colours on the exact house tokens; Set aside drafts read as drafts; no paging in a new email; one primary action when a send fails; account mark moved off the unread spot; offline banner with its time; grouped keys sheet.

After r1: one count everywhere; the error state names the failed account and keeps the mail that loaded; no skeleton in the error; toast clear of the list; composer hint fits; identity colours on house label tokens; newest-first in every layout; first-run without placeholder tiles; undo listed and offered after every triage verb; size-limit failure offers a link instead of Retry; stronger hover; one account mark; clickable search suggestions; dimmed sender HTML in dark mode.

## 9. What happens next

1. Maciej answers round 1 (by number).
2. Round 2a: every surface, state by state (list, reader, composer, panel views, rail, search, settings), the bottom-bar rows in detail, keys, with the baseline's holes (§1.5) folded in. A gap audit by a separate agent.
3. Round 2b: what 2a opens. Round 3: reconcile with anything in flight.
4. Final prototype through /product-studio's critic loop (bar 8.0) → "Turn into spec" → `/s1` grills only the gaps → `specs/mail-v4.md`, Ready.
5. Build phase after Maciej's go: one orchestrated run on one task branch, one PR into `maciej`.
