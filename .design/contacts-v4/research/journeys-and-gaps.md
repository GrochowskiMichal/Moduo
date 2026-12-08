# Contacts v4 research: journeys, gaps, contradictions, blind spots, edge cases

> Research lane for the Contacts v4 re-plan, written 2026-12-08 (overnight). An independent read across the other lanes, not a new benchmark.
> Inputs: `current-state.md`, `macro.md`, `crm-light.md`, `crm-personal.md`, `client-work.md`, `voice-forums.md`, `voice-reddit.md`, `visual-audit.md` (all in this folder), `docs/PRODUCT_BRIEF.md`, `docs/agents/designer-brief.md`. A few claims were checked in the code on this branch; those cite the file path. Nothing was run and no database was touched.
> Sections: 1 six role journeys; 2 ranked gaps for alpha; 3 contradictions; 4 blind spots; 5 edge cases.

## How to read this file

**Citations.** File names are short: `current-state` means `current-state.md` in this folder. Section signs follow each file's own numbering. In `crm-light` the tool sections are §1 to §14 and the end part is "Synthesis 1" to "Synthesis 5". In `crm-personal` and `client-work` the end parts are S1 to S5. Trust-bug and gap codes (T1, C5, W1, S1 and so on) are the codes `current-state` §5.2 and `visual-audit` §3 use. Several files use S numbers: `current-state` S1 to S7 (structure), `visual-audit` S1 to S34 (seams), `voice-reddit` S1 to S34 (sources), and the S1 to S5 end parts above. Each citation names its file, so `voice-reddit` S7 is a source and `visual-audit` S7 is a seam. In `voice-forums` §6 and `voice-reddit` §6 the implications are numbered, so `voice-forums` §6.4 means item 4 of §6.

**Marks in the journeys.**
- **OK**: works today for this person, at most with small polish.
- **Rough**: possible today, but with friction, a wrong default, or a missing piece next to it.
- **Broken**: exists today but is wrong, misleading, or dead-ends (most of the T-rows in `current-state` §5.2).
- **Missing**: no way to do it in Moduo today.

**"Best competitor"** names one practice from a research file, never from a "?" cell or an Unverified list. Where no lane covers the step, the cell says "not in the research" and section 4 picks it up.

**Who sees what, today.** New contacts are private to the person who made them, in every workspace, and no contact or company page has a share control (`current-state` §1.5, T5). That bites any workspace with two or more members. It does not bite a one-person workspace. Each journey says which case it is.

---

## 1. Six role journeys: a normal week

### 1a. Agency owner (2 to 5 people; runs new business and accounts)

Workspace: three members. The owner makes most contacts.

| # | The job | Where in Moduo today | What breaks or is missing | Best competitor practice | Mark |
| --- | --- | --- | --- | --- | --- |
| 1 | A new inquiry arrives by email from someone we don't know. Save them. | Mail, right panel Contact view: "Not in your contacts", Add as contact (`current-state` §3.1; §1.7 Mail row). | The contact is private to whoever adds it, and nothing on the page can share it, so the partner never sees the lead (`current-state` T5). It saves name and email only; there is no "how they found us". | Attio makes people only for those the team has emailed or met, and never makes a company from a Gmail-type domain (`crm-light` §1, Capture). HoneyBook records the lead source, for example a client referral (`client-work` §1). | Rough |
| 2 | Someone books a discovery call through the booking link. | Calendar booking makes or matches a contact with origin "booking" (`current-state` §1.7 Calendar; §3.2). | The booked contact is private to the host by decision, so a partner taking the call can't open it (`current-state` §1.5). "Book again" on the contact is planned, not built (`current-state` §3.2, C67c). | Macro shows each guest's booking answers on their company record (`macro` §2). | Rough |
| 3 | Before the call, see who this is and what we've said. | Calendar event; the contact page. | Event guests aren't matched to contacts, so the contact has no "last met" or "next meeting" and the event doesn't link to them (`current-state` C4; §3.2). | Attio keeps first, last and next interaction, including calendar, on every person (`crm-light` §1, Relationship intelligence). Dex prepares a brief before meetings (`crm-personal` §2). | Missing |
| 4 | After the call, write notes and set the next step with a date. | Contact page action row: Note (a linked note), Add task (`current-state` §1.1). | Add task makes "Follow up with X" in the Inbox with no due date, so it never shows as overdue anywhere (`current-state` T2). No quick dated one-liner; a full note is too much for a sentence (`voice-reddit` §5, S27). | folk: every task lives on a record, with a due date, a reminder and overdue badges in its tables (`crm-light` §2). | Broken |
| 5 | See every open pitch and what stage it is in. | Left panel directory: Status filter with Lead, Active, Dormant, Archived (`current-state` §1.1; §2). | Status lives on each person. A company has no status at all (`current-state` §1.3, Company model). There is no board, and the labels can't be renamed (`current-state` T6). | Pipedrive: a pipeline with a per-stage idle limit that flags stale deals (`crm-light` §7). The light version: a state field on the client, shown as a board (`client-work` §15, Fibery). | Missing |
| 6 | Make sure the partner sees all our clients, or hand one lead over. | Nothing on the contact page. Settings holds the default for new contacts only (`current-state` §1.5). | No share control on a contact or company page. Existing contacts stay private (`current-state` T5; §4 MOD-374, MOD-369). | Macro's CRM belongs to the team, with an admin switch per member (`macro` §1, Permissions and email privacy). Assembly lets the whole team see and answer any client thread (`client-work` §5). | Broken |
| 7 | Win the work and start the project. | Tasks: a project with a client contact or company (`current-state` §1.7 Tasks; §3.5). | Two separate gestures in two modules. The contact page has no "start a project", and nothing moves the status. The pitch history isn't on the project. | Productive keeps the won deal as the "origin deal" of the delivery budget (`client-work` §6). Capsule and Copper hand a closed deal to a delivery project (`crm-light` §9, §10). | Rough |
| 8 | Check an account: live work, hours, who we talk to there. | Company page: People, linked work with "via" (`current-state` §1.1). | No client work or time report on a company, though a company can be a project's client (`current-state` C5). No owner, no status, no last contact per person. | Accelo's company page: account manager, status history, and last contact date for each person (`client-work` §7). | Rough |
| 9 | See which clients and leads have gone quiet. | Home widgets Needs attention and Reconnect (`current-state` §1.7 Home). | Both count any record edit as a touch: fixing a phone number "reconnects" someone, emailing them doesn't (`current-state` T1). They gate on the Tasks permission (T9). Contacts itself has no "needs you" place (W3). | Dubsado: a card that shows only what needs you, hides when empty, and flags six months without activity (`client-work` §2). | Broken |
| 10 | Email everyone at the client about a milestone. | Contact page Email button; Mail composer. | Email opens the computer's own mail app, not Moduo Mail (`current-state` W1; `visual-audit` S7). There are no groups, and Mail's group recipients run on a stand-in (`current-state` C1; §3.1). | Macro's Email button writes to the person or to the whole company team (`macro` §2). | Broken |
| 11 | Show the client progress and get an approval. | The client page per project is planned, not built (`docs/PRODUCT_BRIEF.md` §2; `current-state` §3.6). | Nothing in Contacts says which people at the client get the link. | Moxie grants portal access per contact, by magic link (`client-work` §4). Basecamp marks each item visible to the client or not, private by default (`client-work` §9). | Missing |
| 12 | Once a month, check in with past clients. | Reconnect widget; status Dormant by hand. | Same wrong signal as step 9 (T1). No cadence, no renewal date. | Dubsado suggests archiving after six months with no activity (`client-work` §2); the renewal job in `client-work` S1, row 14. | Rough |

### 1b. Agency teammate (delivers the work, doesn't sell)

Workspace: three members. The owner made the client contacts and hasn't shared them, because nothing can.

| # | The job | Where in Moduo today | What breaks or is missing | Best competitor practice | Mark |
| --- | --- | --- | --- | --- | --- |
| 1 | Open a task on a client project and see who the client is. | Tasks task detail; the client chip comes from the spine's reference resolver (`current-state` §1.7 References). | If the owner's contact was never shared, the chip most likely reads as a private item to the teammate (inference from T5 and the resolver rule in `current-state` §1.7; confirm live). The card lacks last contact and open tasks (`current-state` C12). | Moxie lists each client person with a role: primary, invoice recipient, portal user (`client-work` §4). | Broken (confirm live) |
| 2 | Before a client call, catch up on recent mail, decisions and notes. | Contact or company page: Emails, Notes, Chat's decisions and Mentioned in (`current-state` §1.1, §1.7 Chat). | Email links are owner-only, so mail in the owner's inbox never shows to the teammate (`current-state` §7.4, Pinned facts; `docs/decisions/permissions.md`, PERM-0 entry). The Emails section still promises it fills itself (T3). | Macro's Emails tab on a record filters Team or Me (`macro` §1, What a record shows). | Rough |
| 3 | The client emails the teammate directly. Save the sender. | Mail Contact view: Add as contact (`current-state` §1.7 Mail row). | Mail matches senders against the directory it loads (`current-state` §1.7 Mail row), and that directory holds only contacts this person can see (`current-state` §1.5, T5). If the owner's copy is private, the sender most likely shows as "Not in your contacts" and Add makes a second record (inference; confirm live). Duplicates warn and never block (`current-state` §5.1 item 7), and the Contacts dialog's probe also reads only the visible directory (`apps/app/src/features/contacts/ui/contact-form-dialog.tsx:60`). | Macro: two teammates emailing the same company get one company and one contact (`macro` §1). | Broken (confirm live) |
| 4 | Turn the email into a task on the client project. | Mail: `t` links the task, the email and the contact (`current-state` §3.1; `specs/mail-v4.md` AC46). | Works when the contact is visible to the teammate. | Streak shows the deal and its stage on the thread itself (`crm-light` §11). | OK |
| 5 | Log hours and see them per client. | Tasks time tracking; the client time report on a contact page (`current-state` §1.1). | None on a company page (`current-state` C5). | Teamwork rolls billable time up per client (`client-work` §8). | Rough |
| 6 | Mark a task as waiting on the client and see it clear when they reply. | Tasks "Waiting on client"; Tasks asks the client's page to roll up waiting (`current-state` §3.5, spec AC6.4). | The roll-up on the contact page is an ask from Tasks, not confirmed built (`current-state` §3.5). | Assembly assigns tasks to the client with a fixed reminder ladder (`client-work` §5). | Rough |
| 7 | Find a client person's phone number fast. | ⌘K global search (`current-state` §1.7 Global search). | Finds only contacts this person can see. | Every tool in the research does this. | OK |
| 8 | Mention the client in a channel or a note. | `@` picker, `/contact`, Chat's "Mentioned in" on the page (`current-state` §1.7 Chat; §2). | Same visibility rule. | Macro: mentioning a company or contact links the record back (`macro` §2). | OK |
| 9 | Keep a private note about a client person ("prefers calls"). | The one-line scratch note on the contact is shared with everyone who sees it. A private-notes table exists with no UI (`current-state` C11; §1.4). | No private layer on a shared contact. | HoneyBook has notes only you can see and a section hidden from clients (`client-work` §1). | Missing |
| 10 | The teammate leaves the agency; their client contacts must stay. | Member removal. | Removal hands a leaver's private notes and buckets to the owner, but not contacts (`supabase/migrations/20261024110000_share_member_removed_bypass.sql`), so private contacts they made reach nobody. | Macro: when a mailbox stops feeding the CRM, records anyone else touched stay (`macro` §1, Merge, archive, trash). | Broken |

### 1c. Freelancer or consultant (solo, client work)

Workspace: one member, so T5 does not bite.

| # | The job | Where in Moduo today | What breaks or is missing | Best competitor practice | Mark |
| --- | --- | --- | --- | --- | --- |
| 1 | Bring existing clients in from a spreadsheet or Google Contacts. | Contacts Import: CSV with column mapping and a create, merge or skip preview (`current-state` §1.2). | CSV only. No vCard, Google or Apple import (`current-state` C7). | Dex imports Google, Outlook and Apple contacts and keeps them in sync (`crm-personal` §2). folk merges exact matches on import (`crm-light` §2). | Rough |
| 2 | A lead emails. Save them in one gesture. | Mail: Add as contact. Elsewhere: ⌘N opens a modal and ⌘⇧K a name-only line (`current-state` W4, C8). | Two creation flows that behave differently. | Cardhop adds a contact from one typed sentence (`crm-personal` §7). | Rough |
| 3 | Track three to six open proposals. | Status Lead on the person. | No board, no value, no next step per proposal. | Moxie: an opportunity hangs off a client, including an existing one (`client-work` §4). A solo consultant's own build tracks stage, value and next step (`voice-reddit` §2, Consultant). | Missing |
| 4 | Get nudged if a proposal goes a week without a reply. | Add task (no date). Mail has its own "Remind me if no reply" on a sent email (`specs/mail-v4.md`, Built list). | The follow-up has no date (T2), and Contacts doesn't know about Mail's reminder. | Dex reminds once when due, then stays quietly overdue (`crm-personal` §2). | Broken |
| 5 | A client books a meeting. | Booking makes or matches the contact (`current-state` §1.7). | A booking from a second address makes a second contact (matching is by email). | Macro shows booking answers on the record (`macro` §2). | OK |
| 6 | Do the work and see hours per client. | Client time report on a contact page. | Missing when the project's client is a company (`current-state` C5). | Teamwork per-client totals (`client-work` §8). | Rough |
| 7 | Weekly review: who is quiet, which proposals stalled. | Home Reconnect and Needs attention. | Wrong signal (T1). | The Obsidian Personal CRM plugin flags silence that is long for your actual rhythm, not just a set cadence (`crm-personal` §13). | Broken |
| 8 | Ask their own assistant "who should I follow up with this week?". | MCP connector, contacts tools (`current-state` §1.6). | No attention or reconnect reads. `contacts_list` stops at 500 without saying so (T10). An assistant-made contact defaults to Lead (T7). | Close lets the person pick read, read-write or full access per connection, and exposes task and lead search tools (`crm-light` §12). | Rough |
| 9 | Share a scope note with the client for approval. | Client page planned, not built. | Missing. | Basecamp's 2016 no-login approval from an email link (`client-work` §9); Accelo's signoffs (`client-work` §7). | Missing |
| 10 | After a project, ask a past client for a referral. | Reconnect; status Dormant by hand. | No "past client" state, no prompt at project end. | Dubsado's six-month archive suggestion (`client-work` §2). | Rough |

### 1d. Founder doing founder-led sales (30 to 80 leads, a few customers)

Workspace: one or two members. Leads are mostly the founder's own.

| # | The job | Where in Moduo today | What breaks or is missing | Best competitor practice | Mark |
| --- | --- | --- | --- | --- | --- |
| 1 | Load the lead list from a spreadsheet. | CSV import with dedupe preview (`current-state` §1.2). | Fine at this size. | folk auto-merges exact matches (`crm-light` §2). | OK |
| 2 | See the funnel by stage. | Status filter only. | No pipeline or board (`current-state` C6). | Attio: a list with a status attribute drives a board, with time in stage (`crm-light` §1). | Missing |
| 3 | Make sure every open lead has a next step and a date; find the ones with none. | Add task. | No date (T2). No filter for "no next step". | folk tasks with overdue badges in the pipeline views (`crm-light` §2). Macro users name a missing next activity per deal as their biggest gap (`macro` §5, issue #10991). | Broken |
| 4 | Outreach sent from Moduo Mail attaches itself to the lead. | Mail: link by hand with `l` or drag (`specs/mail-v4.md` §8 right panel and drag). | Mail doesn't link itself to a contact as it syncs (`docs/PRODUCT_BRIEF.md` §4). | Macro creates or updates the contact when you send mail from the primary account (`macro` §1). | Missing |
| 5 | Spot leads going cold. | Needs attention: "stale lead" after 30 days. | Counts record edits, not contact (T1). | Pipedrive's per-stage idle limit, reset by any real activity (`crm-light` §7). | Broken |
| 6 | Prepare for a demo: last thread, notes, who else is at the company. | Contact and company pages. | No last or next meeting (C4). The company page's people list works. | Attio's interaction fields (`crm-light` §1). | Rough |
| 7 | One deal involves two people at the same company. | Company page People; status per person. | No deal to hold both; each person carries their own status. | folk deals link to several people and companies (`crm-light` §2). | Rough |
| 8 | Win: mark them a customer and start onboarding. | Status by hand; project in Tasks. | No suggestion, no link from the win to the project. | Plutio invites the client automatically when a proposal is approved (`client-work` §10). | Rough |
| 9 | Lose: record why, and revisit in six months. | Status Archived. | No outcome, no reason, no revisit date. | Macro deals carry an outcome: open, won, lost or declined (`macro` §1, Pipelines). | Missing |
| 10 | Move ten leads to "contacted" at once. | None. | No multi-select and no bottom-bar mode (`visual-audit` S21; `current-state` C7). | Attio bulk-moves list entries between stages (`crm-light` §1). | Missing |
| 11 | Ask their assistant for a pipeline summary. | MCP contacts tools. | No status counts, no deal reads, silent 500 cap (T10; `current-state` §1.6). | folk builds dashboards through its MCP server (`crm-light` §2). | Rough |

### 1e. Solo personal user (friends, family, birthdays; never sells)

Workspace: one member.

| # | The job | Where in Moduo today | What breaks or is missing | Best competitor practice | Mark |
| --- | --- | --- | --- | --- | --- |
| 1 | Bring in 500 to 2,000 phone contacts. | CSV import (`current-state` §1.2). | Phones and iCloud export vCard; there is no vCard import (C7; the dialog accepts `.csv` only, `contact-import-dialog.tsx:212`). The list isn't virtualized up to its 10,000-row cap (`current-state` §1.1). | Dex imports Google, Outlook and Apple contacts (`crm-personal` §2). Google keeps people you chose apart from people you only interacted with (`crm-personal` §12). | Rough |
| 2 | Clean up duplicates after the import. | Directory banner "N possible duplicates". | The banner opens the first contact; there is no merge, so it never goes away (T4, C2). | folk: a Duplicates view that exists only when there are duplicates, says why, and offers "Don't merge" (`crm-light` §2; Synthesis 4, pattern 7). | Broken |
| 3 | Add a birthday, a partner's name, the kids. | Labelled dates with a birthday countdown; a plain People section for person-to-person (`current-state` §1.3; §7.3 (a)). | No typed relation: a partner or child is a plain link, or text. | Monica writes relationships as sentences that link both ways (`crm-personal` §3; S3, pattern 7). | Rough |
| 4 | Be reminded of birthdays. | Countdown on the card only. | Nothing reminds (T8). Calendar plans to show birthdays (`current-state` §3.2, C18). | Google Contacts reminds on the day, or 2, 7 or 14 days before (`crm-personal` §12). | Missing |
| 5 | Know who I haven't talked to, with a gentle nudge. | Home Reconnect. | Reconnect uses the record's edit time and includes people never touched, top six after 30 days (`apps/app/src/lib/runtime.web.contacts.ts:483-501`; `reconnect.ts`). A fresh import fills it a month later with people never met. | The Obsidian plugin tracks nobody until you opt them in (`crm-personal` §13; S2, Defaults). | Broken |
| 6 | After dinner, write down what we talked about. | Note on the contact, or `@` the person in a note. Making a link counts as a touch (`apps/app/src/features/contacts/rollup.ts`, computeLastTouch). | Works. | Capacities: `@`-link the person from the daily note and their page gathers it (`crm-personal` §13). | OK |
| 7 | Keep gift ideas and things to ask next time. | Custom fields or a linked note. | No "next time" place on the person. | A plain-Markdown CRM keeps an "Agenda" on the person next to a dated log (`crm-personal` §13; S3, pattern 10). | Rough |
| 8 | See a household together. | No household. A company would be the workaround. | Missing. | Moxie's client can be a business or a household, with several contacts (`client-work` §4). | Missing |
| 9 | The page should not read like sales software. | Contact page: status pill with Lead, "Last touch", the Payments section, Needs attention (`current-state` T3, T6; `visual-audit` S6). | Sales words and finance promises on a friend's page. | The vocabulary `crm-personal` S2 recommends: People, Keep in touch, Last talked, Dates; no lead or pipeline words on a personal record. | Rough |
| 10 | Call or message someone. | Details card shows the phone with a copy button; Email is mailto (W1). | Desktop-only, so calls happen elsewhere anyway. | Cardhop pairs each person with quick actions (`crm-personal` §7). | Rough |
| 11 | Take everything out, any time. | vCard export one contact at a time; the whole-workspace export (`current-state` C7; `docs/PRODUCT_BRIEF.md` §5). | No bulk vCard or CSV export from Contacts. | Monica v3 promises export of everything, custom structures included (`crm-personal` §3). | Rough |

### 1f. Someone whose client is also a friend

Workspace: an agency of three. Sam is a friend and the main contact at a client company.

| # | The job | Where in Moduo today | What breaks or is missing | Best competitor practice | Mark |
| --- | --- | --- | --- | --- | --- |
| 1 | One record for Sam that is both friend and client. | One contact; status Active; tags. | Nothing says what Sam is to you (`current-state` S6). | Capacities gives a person several labels such as Family, Friends, Colleague (`crm-personal` §13). Accelo gives a person without a company a "Personal" affiliation (`client-work` §7). | Rough |
| 2 | Work notes visible to the team; personal notes only to me. | The scratch note is shared with everyone who sees Sam. `contact_private_notes` exists with no UI (`current-state` C11; §1.4). | Missing. | Closest shipped practice: HoneyBook notes only you can see (`client-work` §1). The lanes argue for it: shared contact, private notes (`voice-forums` §6.8; `crm-personal` S4, risk 1). | Missing |
| 3 | Mail from Sam's personal address stays out of the agency's view. | Email links are owner-only, so a linked personal thread shows only to me (`current-state` §7.4). | The personal address itself sits on the shared record as one of Sam's emails, visible to all who see Sam. | Macro lets you exclude one thread from the CRM (`macro` §1, Permissions and email privacy). | Rough |
| 4 | Remember Sam's birthday and the contract renewal. | Dates on the card. | No reminders (T8); no renewal date concept. | Google Contacts date reminders (`crm-personal` §12). | Missing |
| 5 | Keep in touch as a friend while we work together every week. | Reconnect. | Any link counts as a touch (`rollup.ts`), so weekly work mail hides that the friendship has gone quiet. | Not in the research. | Missing |
| 6 | Sam's company is the client; Sam is the person. | Sam works at Acme; the project's client is Acme (`current-state` §3.5, MOD-155). | Works. | Accelo links people to companies as affiliations (`client-work` §7). | OK |
| 7 | The work ends; Sam stays a friend. | Status by hand: Dormant or Archived. | Archiving dims a friend. No status history. | Accelo keeps a company's status history (`client-work` §7). | Rough |
| 8 | Sam is also in my personal workspace. | Two unrelated records; links and contacts belong to one workspace (`entity_links.workspace_id`, read in `supabase/migrations/20261020142000_contacts_company_link_sync.sql`). | No way to say they are the same person. | Not in the research. | Missing |
| 9 | The partner sees Sam as a client, not my gift ideas or Sam's kids. | Custom fields are workspace-wide (`current-state` §1.4, `contact_field_defs`). | A "Gift ideas" field shows to everyone who sees Sam. | Monica keeps family, friends and work in separate vaults (`crm-personal` §3). | Missing |

### Journeys at a glance

| Journey | OK | Rough | Broken | Missing |
| --- | --- | --- | --- | --- |
| 1a Agency owner | 0 | 5 | 4 | 3 |
| 1b Agency teammate | 3 | 3 | 3 | 1 |
| 1c Freelancer | 1 | 5 | 2 | 2 |
| 1d Founder | 1 | 4 | 2 | 4 |
| 1e Personal | 1 | 6 | 2 | 2 |
| 1f Client and friend | 1 | 3 | 0 | 5 |

The agency owner, the first user (`docs/PRODUCT_BRIEF.md` §2), has no step that simply works.

---

## 2. Ranked gap list for alpha (top 25)

**Severity.** *Blocks alpha*: breaks the module's one great moment (click a contact, see everything linked, no logging, `docs/PRODUCT_BRIEF.md` §6), breaks the first user's core loop (an agency of 2 to 5, §2), makes a promise the product doesn't keep, or breaks a standing design rule (3×3 layout, the right panel switches views: `docs/agents/designer-brief.md`). The brief's weakest-leg trap (§11) is why these block. *Hurts*: a real gap that people will work around. *Nice*: polish.

Journeys: a owner, b teammate, c freelancer, d founder, e personal, f client and friend.

| # | Gap | Journeys | Severity | Evidence |
| --- | --- | --- | --- | --- |
| 1 | **A contact can't be shared.** New contacts are private everywhere and no page has a share control, so partners can't see each other's clients. When a member is removed, their private notes and buckets go to the owner as an archive, but their contacts don't, so their private contacts are left with nobody who can open them. | a, b, d (two people), f | Blocks alpha | `current-state` §1.5, T5, §4 (MOD-369, MOD-374); `supabase/migrations/20261024110000_share_member_removed_bypass.sql` |
| 2 | **The page doesn't fill itself.** Mail doesn't link to a contact as it syncs, and Calendar guests aren't matched, so the roll-up is mostly empty sections. | all | Blocks alpha | `docs/PRODUCT_BRIEF.md` §4; `current-state` §6, C3, C4 |
| 3 | **"Last touch" is wrong twice.** Home's widgets use the record's edit time. The page uses the time a link was made, so an old email linked today reads "today". Home's widgets also gate on the Tasks lane. | a, c, d, e, f | Blocks alpha | `current-state` T1, S5, T9; `apps/app/src/features/contacts/rollup.ts` (computeLastTouch) |
| 4 | **No merge.** The duplicate banner opens the first contact and never clears. The database merge moves no links, activity or tags. Import, bookings and two teammates all make duplicates. | b, c, e | Blocks alpha | `current-state` T4, C2, §1.4, §4 MOD-363; `voice-forums` §6.4; `voice-reddit` §6.7 |
| 5 | **A follow-up has no date**, so it never surfaces as overdue and "every open lead has a next step" can't be seen. | a, c, d | Blocks alpha | `current-state` T2; `voice-reddit` §5 (S7); `macro` §5 (#10991) |
| 6 | **Copy promises what won't ship**: the Payments section and "when Finance ships", Emails "fills automatically", "payment" in the empty state, "unpaid" in the last-touch line. Also middle dots in UI copy and ISO dates after 30 days. | all | Blocks alpha (cheap) | `current-state` T3; `visual-audit` S6, S13, S14 |
| 7 | **Layout breaks the 3×3 rule.** The left panel is the list (search, filters, sort, two-line rows), not navigation; the centre has no header. | all | Blocks alpha | `visual-audit` S1, §6; `current-state` S1 |
| 8 | **The right panel has one view and linked items leave Contacts.** A linked task or email opens in its own module. Contacts offers no person view to other modules, so Mail built its own, and Mail has no by-address read. | a, b | Blocks alpha | `visual-audit` S2, S3; `current-state` S4, W6, C3 |
| 9 | **No "client" concept.** Status is on the person; a company has none. Client-ness comes only from Tasks projects. Home's Portfolio and Mail's "Client or Your team" need one source. | a, b, d, f | Hurts | `current-state` S6, §3.7 (conflict 4), §3.4; `client-work` S5 |
| 10 | **No pipeline or stage view** for open pitches and leads. An open call with three competing shapes (section 3, B1). | a, c, d | Hurts | `current-state` C6, §7.1; `crm-light` Synthesis 2; `client-work` S3 |
| 11 | **No personal layer on a shared contact**: favourites are one flag for everyone, private notes have no UI, custom fields are workspace-wide, and there is no comment UI on the page. | a, b, f | Hurts | `current-state` S7, C11, §1.4; `visual-audit` S20; no comment UI under `apps/app/src/features/contacts/ui` (searched) |
| 12 | **Editing is a page-wide mode** (Edit, then Cancel or Done) instead of editing each property in place. | all | Hurts | `visual-audit` S5; `current-state` V3 |
| 13 | **No kit, no density**: hand-rolled two-line rows that stay about 46 px at every density, grey initials instead of PersonAvatar, an iOS-style details box, Eyebrow headers with Badge counts. | all | Hurts | `visual-audit` §1 (adoption table), S4, S9, S11, S12, §4 (measured) |
| 14 | **Two ways to create a contact**, neither the shared capture shell: ⌘N opens a dialog, ⌘⇧K a name-only line. | all | Hurts | `visual-audit` S8; `current-state` W4, C8 |
| 15 | **Email opens the computer's mail app** (mailto), not Moduo Mail. | a, c, e | Hurts | `visual-audit` S7; `current-state` W1 |
| 16 | **The company page is thinner than the contact page**: no time report, owner, status or per-person last contact; duplicated parts. | a, b, d | Hurts | `current-state` C5; `client-work` S2; `visual-audit` §2.3, S33 |
| 17 | **No groups or lists**, and three designs compete: Mail assumes groups are tags, the database has unused `contact_groups`, Mike's direction has Attio-style groups. | a, d, e | Hurts | `current-state` C1, §3.7 (conflict 1), §4 (MOD-190, MOD-357) |
| 18 | **Status can't be renamed**, an assistant makes everyone a Lead, and sales words sit on personal people. | c, d, e, f | Hurts | `current-state` T6, T7; `crm-personal` S2 |
| 19 | **No birthday or date reminders**, though the model says dates drive reminders. | e, f | Hurts | `current-state` T8; `crm-personal` S1 (row 1) |
| 20 | **No keep-in-touch cadence and no opt-in to tracking**; Reconnect fills with imported strangers. | c, e, f | Hurts | `current-state` C6; `crm-personal` S2, S3; `apps/app/src/lib/runtime.web.contacts.ts:483-501` |
| 21 | **Import is CSV only and there is no bulk export.** | c, e | Hurts | `current-state` C7; `voice-reddit` §6.11; `voice-forums` §6.13 |
| 22 | **No typed relations between people** (partner, child, introduced by). | c, e, f | Hurts | `current-state` §7.3 (a); `crm-personal` S1 (row 5); `voice-reddit` §6.10 |
| 23 | **No multi-select or bulk actions, no Recently deleted.** A deleted contact reads "Private item" in references; a company delete drops every link with no undo. | a, d, e | Hurts | `visual-audit` S21, S22; `current-state` T11, §1.2; `supabase/migrations/20260702160000_companies_delete.sql` |
| 24 | **MCP and scale gaps**: no company writes, multi-value fields, groups, merge or attention reads; silent 500 cap; widgets read every contact; the list isn't virtualized. Every module must ship its MCP tools. | c, d, all | Hurts | `current-state` C9, T10, §1.1, §1.6; `docs/agents/designer-brief.md` (product direction) |
| 25 | **Polish and power use**: no module keys or `?` entries, amber favourite star, one-off fades, sentence case, no stories for the directory or dialogs, no offline. | all | Nice | `visual-audit` S25 to S34; `current-state` W2, C10 |

---

## 3. Contradictions

### 3A. A research lane against the code or the product (one side is wrong)

| # | What the lane says | What the code or product says | Which is right |
| --- | --- | --- | --- |
| A1 | `macro` §6 (Moduo column) says Moduo imports vCard. | The import dialog accepts CSV only (`contact-import-dialog.tsx:212`); `current-state` §1.2 and C7 agree. | The code. |
| A2 | `macro` §6 says Moduo has "dates with birthday reminders". | Nothing reminds (`current-state` T8). | `current-state`. |
| A3 | `macro` §6 says Moduo has a merge flow. | `contact_merge` exists in the database but no app or MCP caller uses it, and it moves no links (`current-state` §1.4, §4 MOD-190, MOD-363). | `current-state`. |
| A4 | `macro` §6 says records are workspace-scoped with an owner, and that overdue follow-ups surface in Needs attention. | Records are private by default with no share control (`current-state` §1.5, T5), and follow-ups have no date, so none is ever overdue (T2). | `current-state`. |
| A5 | `macro` §6 (and its "Beat" list) says the data model lets a person work at two companies. | A second works-at link moves the person and removes the first link; one company per contact is enforced in the database (`supabase/migrations/20261020142000_contacts_company_link_sync.sql`; `supabase/tests/contacts_company_link.test.sql:73`). | The code. `current-state` §7.1 also says one company per person. |
| A6 | `visual-audit` §2.3 calls a company delete a hard delete. | The migration soft-deletes the company but drops every link and clears every member's company, and there is no restore op (`supabase/migrations/20260702160000_companies_delete.sql`). | For the person using it, the effect is the same: it can't be undone (`current-state` §1.2). |
| A7 | `crm-personal` S4 (risk 1) assumes contacts are visible workspace-wide, and says it did not check. | Today the opposite holds: private by default, nothing shareable (`current-state` §1.5). | `current-state`. The risk is inverted: too closed for the agency, not too open for friends. |
| A8 | `voice-forums` §6.1 and `crm-light` Synthesis 5 (implication 1) say Moduo already holds the mail, so it can capture like Macro or Attio. | Mail lives on each person's computer; the cloud keeps a reference only to threads someone acts on, and the web shows only linked threads (`docs/PRODUCT_BRIEF.md` §6; `specs/mail-v4.md` MV4-13). Email links are owner-only (`current-state` §7.4). | The product. Capture can only run in each member's desktop app, for their own accounts, and what it links stays theirs. |
| A9 | `visual-audit` S20 says there are no comments on a contact; `macro` §6 says the record has only a scratch note; `current-state` §1.7 describes comment notifications on a contact. | Comments exist through the spine and MCP (`current-state` §1.6, `comments_add`), and the roll-up counts them as touches (`rollup.ts`), but no comment UI exists under `features/contacts/ui` (searched). | Each is partly right: comments exist, the page has no way to read or write them. |

### 3B. Lanes that point in different directions (stated neutrally)

| # | Question | One side | Other side(s) |
| --- | --- | --- | --- |
| B1 | What carries the sales stage? | A deal object with one pipeline: Mike's v4 direction (`current-state` §7.4); most light CRMs have a deal-like thing with stages (`crm-light` Synthesis 2, item 1). | A status on the client plus a normal project in a "pitch" state, no deal at alpha (`client-work` S3, S5). Or a stage on a list membership, so one person can sit in several processes (`crm-light` Synthesis 4, pattern 1). Or a won deal becomes a Tasks project (`macro` §6, Beat). `voice-reddit` §6.5: optional and off the personal path. `current-state` §7.1 marks it open. |
| B2 | What is status for? | A client lifecycle on the header (Lead, Active, Paused, Past) with history (`client-work` S2, item 1). | Removed in favour of relationship and warmth (Mike's v4, `current-state` §7.4). Off for personal people (`crm-personal` S2). Home W22 and Tasks call 50 lean on it (`current-state` §3.4, §3.5). |
| B3 | Where does "client" live? | On the company: the organisation is the client (`client-work` S5, item 1; Teamwork renamed companies to clients, `client-work` §8). | On the person: SuiteDash moves one contact from lead to prospect to client (`client-work` §11). Today's model has status on the person only (`current-state` §1.3). |
| B4 | One company per person, or several? | Several, each an affiliation with its own role (`client-work` S2, item 3, from Accelo; `macro` §6, Beat). | One, now enforced in the database; keep it (`current-state` §7.1). |
| B5 | Should mail and calendar create contacts? | Fill automatically from Mail, Calendar and Chat (`voice-forums` §6.1; `crm-light` Synthesis 5, implication 1; `voice-reddit` §6.1). | Suggest, never create silently (`macro` §6, Beat; `current-state` §5.1, item 7). Keep auto-found people in a private "other people" pool until promoted (`crm-personal` S4, risk 2; S3, pattern 9). Nothing auto-imported without review (`voice-reddit` §6.13). Note: the lanes agree that activity should link itself to *existing* contacts; they disagree only on *creating* new ones. |
| B6 | Keep-in-touch: per person or per circle? | Per person, set in bulk when needed (`voice-reddit` §6.4; `crm-light`, Adjacent: Dex). | Per circle, dripping a few people a day, and nobody tracked until opted in (`crm-personal` S2, Defaults; S3, pattern 1). |
| B7 | How loud is overdue? | Stays visible until done (`voice-reddit` §6.3); overdue in red (`crm-light`, Adjacent: Dex); a stale card turns red (`crm-light` Synthesis 4, pattern 5, Pipedrive). | Remind once, then stay quietly overdue; no red, no guilt (`crm-personal` S2; `docs/PRODUCT_BRIEF.md` §7; `docs/agents/designer-brief.md`, no red as decoration). |
| B8 | What shape is the record? | Tabs with up to six pinned highlights, the house style (`crm-light` §1 Attio, §8 HubSpot; Synthesis 4, pattern 9). | One page with sections and no tabs (`client-work` §4 Moxie; S2). Or a peek in the right panel with the list in the centre and a full page on demand (`current-state` §7.4, Peek row). `visual-audit` §6 offers two layout shapes without leaning. |
| B9 | How do people log a conversation? | A one-line, dated, authored log entry, separate from Notes (`voice-reddit` §6.2). | No "log activity" at all; everything rolls up from links (`current-state` §7.1; `docs/PRODUCT_BRIEF.md` §4). Or a discussion thread per record (`macro` §6, Discussion row; `client-work` S4, pattern 7). |
| B10 | Scores and "who knows them best"? | Connection strength and strongest teammate, computed without a model (`crm-light` Synthesis 4, pattern 4; Synthesis 5, implication 2); Mike's "knows them best" (`current-state` §7.4). | No scores; the app shouldn't decide how important someone is (`crm-personal` S2). `current-state` §7.4 adds that "knows them best" needs per-member mail signals, which are owner-only. |
| B11 | Address book sync? | Selective two-way sync for a chosen subset (`voice-reddit` §6.8). | Never write back to phone or Google contacts by default (`voice-forums` §6.4). `crm-personal` (technical note) adds that Apple's notes field needs a special entitlement. |
| B12 | Enrichment? | Logo and description from the company's own site: cheap, no paid provider (`macro` §6, Match). | No third-party enrichment or scraping at alpha (`voice-forums` §6.10); none for personal people (`crm-personal` S4, risk 4). |
| B13 | Teammates' mail on a client record? | A Team or Me filter on the record's emails (`macro` §6, Match); people want every employee's mail with a client in one place (`voice-reddit` §3, Team sharing, S8). | Email links are owner-only today (`current-state` §7.4). `macro` §6 itself also says to start with "my mail stays mine unless I link it" (Skip list). |
| B14 | Is the client page the agency feature? | Yes, the core of client work (`client-work` S5, item 4; S1, row 9). | No first-person evidence for portals at all (`voice-reddit` §3, Client portal row: zero sources; §2, Agency owner: gap). |
| B15 | Custom fields? | Few fields; add them when someone misses them (`voice-reddit` §6.6); a fixed simple core (`voice-forums` §6.5). | Fields per group (`crm-light` §2 folk) and pinned highlights (`crm-light` §1). Workspace custom fields already exist and work (`current-state` §5.1, item 2). |
| B16 | Assistant writes? | A visible "suggested" state the person approves (`crm-light` Synthesis 5, implication 4). | Labelled, reviewable and undoable, but applied (`voice-forums` §6.9); today they land at once, shown as the person "via" the connection (`docs/PRODUCT_BRIEF.md` §6). |
| B17 | The word "circle". | Personal tiers that set a cadence (`crm-personal` S2). | Mike's Personal, Work and Network circles (`current-state` §7.4). SuiteDash's access groups per company (`client-work` §11). One word, three meanings; the designer brief asks for one name per concept. |

---

## 4. What the research doesn't cover, or covers thinly

| # | Blind spot | How much it matters |
| --- | --- | --- |
| 1 | **Mail lives on the device.** No lane designs capture around it: links come from each member's running desktop app, for their own accounts, and stay owner-only. A web-only teammate contributes no mail at all (section 3, A8). | High. It decides what "the page fills itself" can mean for an agency. |
| 2 | **The first user's own voice.** Agency-owner evidence is 4 sources, 2 of them from 2014 to 2016; client portals have zero first-person sources (`voice-reddit` §2, §3). | High. The agency drives the layout. `voice-reddit` §6.14 already says to validate with a real agency. |
| 3 | **How client-page access maps to contacts.** The client page is per project; which contacts get a link, and what happens when one leaves their company, isn't specified anywhere (`current-state` §3.6). | High for the agency. |
| 4 | **A separate personal workspace as the privacy answer.** No lane weighs "keep friends in your own workspace" against "private people inside the agency workspace", or the cost: two records for a friend who is a client (journey 1f, step 8). The Free plan is one person, one workspace (`docs/PRODUCT_BRIEF.md` §5). | High. It changes the privacy model. |
| 5 | **Mail's own people lists.** Mail v4 keeps Screener decisions, Priority people and blocked senders in Mail settings (`specs/mail-v4.md` §Settings and notifications; `.design/email-v4/REPLAN.md` call 12). Each is a "who matters" list that overlaps Contacts. No lane mentions them. | Medium to high. Two lists of important people will drift. |
| 6 | **Calendar events are owner-only too** (PERM-0), so "last met" also differs per viewer. Mentioned only in passing (`current-state` §7.4). | Medium. |
| 7 | **Reddit: zero threads read** (`voice-reddit` header). G2, Capterra, TrustRadius and Indie Hackers were blocked (`voice-forums` §1). | Medium. HN, forums and app stores fill much of it, with a technical and DIY skew. |
| 8 | **No live look at the real screen.** No story exists for the directory, the dialogs or a full Contacts screen; nothing was tried with 2,000 contacts (`visual-audit` §4). | Medium. The 3×3 composition hasn't been seen live. |
| 9 | **Plans.** Which Contacts features sit on Free, Pro, Duo and Team (sharing only matters from two members; `docs/PRODUCT_BRIEF.md` §5). | Medium. |
| 10 | **Migration of today's data.** What happens to existing statuses, favourites, tags and custom fields if the model changes (status removed, favourites per person). | Medium. |
| 11 | **Performance.** The budget is about 200 ms to open or switch views at scale (`docs/PRODUCT_BRIEF.md` §8). Nothing measures 10,000 contacts, a page with 300 links, or the widgets' read-everything queries (`current-state` T10). | Medium. |
| 12 | **Names and locales.** Name order, non-Latin scripts, A to Z with diacritics, phone formats. The one data point is Mesh making duplicates from country codes (`voice-forums` §2, Mesh). | Medium. |
| 13 | **Data about people who never agreed**, including children, under EU law. One source raises it (`crm-personal` S4, risk 5). | Medium. Privacy policy and erasure copy. |
| 14 | **Real usage.** How many contacts today's dogfood users hold, how many use statuses, tags or custom fields. No lane has data. | Medium. |
| 15 | **Teams as a sharing unit.** Teams route tasks and Chat links channels to a team (`current-state` §3.3, §3.5); no lane asks whether a team can see a set of contacts. | Low to medium. |
| 16 | **Accessibility** of the new surfaces (focus order, screen readers). `visual-audit` doesn't cover it. | Low to medium. |
| 17 | **The reliability of `macro` §6's Moduo column.** It is wrong on several facts (section 3, A1 to A5), and its Match, Beat and Skip lists lean on them. | Low if `current-state` is read alongside; worth a note in the REPLAN. |
| 18 | **Offline and mobile.** Both are known and out of scope for alpha (`current-state` C10; `voice-reddit` §6.15); MCP from a phone assistant is the stated bridge. | Low for alpha. |

---

## 5. Edge cases a plan must answer

Each case says what happens today, where known, and the question the plan must answer. Unverified behaviour is asked, not asserted.

**People and companies**
1. **A person at two companies** (a board member, a contractor for two clients). Today one company per contact: a second works-at link replaces the first (`supabase/tests/contacts_company_link.test.sql:73`); a plain "references" link to another company leaves the company alone (same file, line 109). Is the second company a real affiliation, and does the person show on both company pages?
2. **A contact leaves their company for another.** Setting the new company removes the old works-at link, and the company page builds its people and "via" work from current works-at links (`apps/app/src/features/contacts/hooks/use-company-hub.ts`). So the old company loses the person and their history. Should the old company keep past people and their linked work?
3. **A company with two open opportunities** (a new site and a retainer). Status sits on each person and a company has none (`current-state` §1.3). Where does each opportunity live, and how does the company page show two at once?
4. **An existing client starts a new pitch.** Is the company a client and a lead at once? Status per company, or stage per opportunity?
5. **Personal email domains** (gmail.com and the like) must never imply a company. Mail keeps a free-mail list (`apps/app/src/features/email/v4/grouped-senders.ts:89`); the Contacts domain hint matches existing companies' domains (`contact-form-dialog.tsx:144`). One shared list?
6. **A company with several domains, or a person whose address isn't on their company's domain** (an agency that runs on Gmail). How do matching and the hint behave?

**Teams and sharing**
7. **A teammate leaves the workspace.** Their private contacts reach nobody (gap 1). Mail and events they linked were never visible to the others, because calendar and email refs are owner-only (`docs/decisions/permissions.md`, PERM-0 entry of 2026-10-06; `current-state` §7.4, Pinned facts row), so a shared page never showed that history. Who inherits the contacts, and should the page say some history was only ever theirs?
8. **A removed teammate rejoins later.** Do their old contacts come back to them?
9. **A workspace grows from one person to two.** Everything the solo user made stays private. Does Moduo offer to share work contacts at the moment of invite and keep personal ones private? (Mike's direction hides the lock while solo, `current-state` §7.4.)
10. **Two teammates each hold a private copy of the same client.** Mail's sender match and the duplicate check most likely see only contacts the person can view (`current-state` §1.5, §1.7 Mail row, T5; `contact-form-dialog.tsx:60`; confirm live). How are copies across owners found without revealing a private contact, and who owns the merged one?
11. **A shared client whose mail sits in one member's inbox.** Email links are owner-only, so the page and "last touch" differ by viewer. Should the page say "Ana last wrote to them two days ago" without showing the mail?
12. **A teammate who only uses the web app.** Mail lives on the desktop (`docs/PRODUCT_BRIEF.md` §6). What counts as their last touch?
13. **A favourite.** Today one flag on the shared row, so one star is everyone's (`current-state` S7). Per person?
14. **A teammate whose role lacks Contacts access** opens a task linked to a client. What does the client chip show?
15. **A viewer (read-only role) who wants to keep their own friends.** Viewers are view-only (`docs/decisions/permissions.md`, PERM entry of 2026-10-06). Can a viewer keep personal contacts at all?

**Duplicates, merge, delete**
16. **Merge after both copies gathered links**: tasks, project client links, chat channel links, group memberships, private notes, tags. Today the database merge keeps none of it except copying the scratch note into a private note (`current-state` §1.4, §4 MOD-363). What moves, what wins on conflict, do old references open the survivor, and can a merge be undone? (Macro: the kept record's value wins and a merge can't be undone, `macro` §1.)
17. **Merge conflicts on single values**: two birthdays, two companies, two statuses.
18. **Two different people with the same name.** The name match puts them in the duplicate banner with no "not the same person" (`apps/app/src/features/contacts/dedupe.ts`; T4). Dismiss and remember, as folk does (`crm-light` §2)?
19. **A deleted contact still linked everywhere.** Delete drops its links and Undo brings them back (`supabase/migrations/20260628120000_contacts_delete.sql`, `20260710120000_df5_restore_ops.sql`). Inline references read "Private item", even to the person who deleted it (T11), and Undo lives only in the toast (`visual-audit` S22). A "Deleted contact" state? A Recently deleted place? For how long?
20. **A deleted company**: links dropped, members' company cleared, no restore (`supabase/migrations/20260702160000_companies_delete.sql`). What happens to projects with that company as client, and to chat channels linked to it?
21. **A contact who is a Tasks project's client is deleted.** What does the project show? (Not checked; ask.)

**Import and capture**
22. **Importing 2,000 phone contacts.** CSV only; the list isn't virtualized up to 10,000; a month later they all become eligible and can fill all six Reconnect slots, because people never touched count and the edit time is the signal (`runtime.web.contacts.ts:483-501`). vCard and Google import? Import as "not tracked"? Split people you chose from people you only imported (`crm-personal` §12)?
23. **Re-importing an updated CSV.** Today each row is create, merge or skip (`current-state` §1.2). What overwrites what?
24. **A contact with no email** (phone only, a friend's child). Dedupe falls back to the name; Mail and booking can't match them. What identifies them?
25. **A contact with a work and a personal address.** Mail matches either, and the personal address is visible to everyone who sees the record. Per-address visibility?
26. **A booking from an unknown person.** It makes or matches a contact private to the host (`current-state` §1.5, §1.7). What about spam bookings, a known person booking from a second address, and who on the team sees it?
27. **An automated sender or a vendor.** Mail offers Add as contact only for a person (`specs/mail-v4.md`, Unknown or automated sender). Do Calendar and booking follow the same rule? Macro drops a curated vendor list (`macro` §1).
28. **An assistant creates 50 contacts through MCP.** Each defaults to Lead (T7), a personal user's friends included; `contacts_list` stops at 500 silently (T10); writes land at once, shown "via" the connection (`docs/PRODUCT_BRIEF.md` §6). Default status, a duplicate check before write, a review state?

**Personal and client at once**
29. **A friend becomes a client.** What becomes visible to the team at that moment? Personal fields and notes must stay private; does the relationship gain "Client" or replace "Friend"?
30. **A client stays a friend after the work ends.** Status history? When does Reconnect start counting the friendship?
31. **The same friend in a personal workspace and the agency workspace.** Two unrelated records today. Allowed, linked, or warned about?
32. **Work touches hide a quiet friendship.** Any link counts as a touch (`rollup.ts`). Should keep-in-touch for a friend ignore work mail?
33. **A family or household.** Shared address, children without email, a partner who is also a contact. A group, a company, or relations?
34. **A contact who is also a workspace member** (a partner, a contractor). Members aren't contacts; Mail guesses "Your team" from a shared domain (`current-state` §3.1). One person or two in `@`, search and Mail?
35. **A client person who later joins the workspace** (a freelancer the agency hires). Does the contact become the member, or stay separate?

**Dates, reminders, quiet**
36. **Birthdays with no year, on 29 February, or for someone who has died.** Kinu lets you pause anyone (`crm-personal` §6). Mute without deleting?
37. **A relationship that ended** (a divorce, a falling-out). Stop every nudge but keep the history?
38. **A contact in another time zone.** Home asks for a time-zone field (`current-state` §3.4, W23); Google uses the address (`crm-personal` §12). Field or derived?
39. **An archived or dormant contact.** Still in `@`, search, Reconnect and Mail group recipients?

**Client page, Mail, scale**
40. **A client person leaves the client company.** They should lose client-page access. Tie access to the affiliation, as Moxie ties it to a contact (`client-work` §4)?
41. **A lookalike sender**: the display name matches a contact on another domain (`specs/mail-v4.md` call 164; `current-state` §3.1). What if two contacts share that name?
42. **A contact with 300 linked emails and 40 open tasks.** Mail shows the top five and "Show all 40" (`specs/mail-v4.md`, edge cases). What caps does each section of the contact page use?
43. **A person asks to be forgotten** (they are a third party, never a user). Does deleting their contact remove mentions, activity labels and links? (`crm-personal` S4, risk 5.)
44. **Offline**: opening a contact with no connection (`current-state` §4 MOD-45). Does alpha say "needs a connection" plainly?
