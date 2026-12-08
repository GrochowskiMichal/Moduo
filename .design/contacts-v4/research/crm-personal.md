# Research lane: personal CRMs and relationship tools

> Lane for the Contacts v4 re-plan. Benchmark for Moduo Contacts serving solo users and people managing friends, family and their network.
> Compiled 2026-12-08 (overnight). Every factual claim carries a URL fetched tonight; anything not verifiable is in §Unverified at the end.
> Quotes are verbatim and short. Prices are as shown on the vendor page tonight (USD unless noted).

## How to read this file

- **Verified** means the page was fetched tonight and, for quotes, the exact phrase was found in the raw page text (curl + string match), not just in a summarizer's rendering. The few exceptions are listed under Unverified.
- Vendor comparison pages (Mesh about Dex, Dex about Mesh) are marked as vendor claims.
- Dormant tools get three lines: their status is itself the finding (see §Vendor-level abandonment).

---

## 1. Mesh (formerly Clay)

**Status.** Clay renamed itself Mesh on 2026-03-26; clay.earth now 301-redirects to me.sh (fetched tonight). The rename post calls it "more than a name change" and the product a "personal AI-friendly CRM". Reason given: "sometimes namespaces get crowded" (Clay.com is an unrelated sales-data company). https://me.sh/stories/mesh.md
- Ownership: Mesh's own comparison page says it is "backed by Automattic" (vendor claim, page "Updated December 2026"). https://me.sh/compare/best-personal-crm.md

**Who it's for / core loop.** Pulls people from email, calendar, LinkedIn, X, Facebook, iMessage and more into auto-built cards, then resurfaces them in a Home feed and a Reconnect queue. Homepage pitch: brings together everyone you've ever met, automatically organized and searchable; also sells Mesh for Teams ("who knows whom"). https://me.sh/
- Capture is automatic-first: the App Store listing says cards are built from email, calendar, address book, LinkedIn, Twitter and iMessage, plus business-card scanning, duplicate merging and contact cleanup. https://apps.apple.com/us/app/mesh-contacts-crm/id1463073824

**Record anatomy.** The About card holds LinkedIn bio/work/education, social links, recent social updates and inferred interests; notes live on a Timeline tab; **Related People = people you @-mention in notes**; cards summarize how long you've known each other and how much you interact, with first/most recent interaction. There is no dedicated how-we-met, family or birthday field described on the About-card page. https://library.me.sh/knowledge-base/about-cards/

**Keep-in-touch.** Reconnect cadences: Weekly, Monthly, Quarterly, Yearly, Automatic, Disable. Mesh "doesn't just count from when you created the reminder" but from your last real interaction (calls, events, emails, messages). **Cadences can be set on a whole group**: Mesh then suggests a handful of that group's people each day, skipping anyone you already talked to; it prefers "more frequent Reconnects over less frequent ones" and Disabled wins. Keyboard: H sets a cadence; on iOS you swipe cards in a "Review" stack. https://library.me.sh/knowledge-base/reconnect/
- Birthdays, life updates and job changes arrive as a filterable feed; free tier includes "Reconnect, Reminders, and Birthday notifications" and "unlimited life updates: job changes, location changes, news mentions". https://me.sh/pricing

**AI / MCP.** Nexus is the in-app AI; the comparison page lists an MCP server, and the App Store release notes (v2026.8, "4d ago") note "Claude has its own row in Integrations". https://me.sh/compare/best-personal-crm.md · https://apps.apple.com/us/app/mesh-contacts-crm/id1463073824

**Privacy posture.** "Mesh does not own your data, nor do we sell it to others or use it for advertising"; "do not use your data to train our models"; email access is "email headers only" (recipients and subjects, no bodies); calendar read-only; deleted data "may be kept in backups for up to 90 days". https://library.me.sh/security-and-privacy
- **Conflict:** the App Store privacy label lists contact info (name, email) as data linked to you and under "Developer’s Advertising or Marketing", next to the no-advertising promise above. Likely the account holder's own email for Mesh marketing, but the label does not say so. https://apps.apple.com/us/app/mesh-contacts-crm/id1463073824

**Pricing / platforms.** Personal: "Free with credit card", up to 1000 contacts, includes Search and Groups, Reconnect, Reminders and Birthday notifications. Pro $10/mo annual or $20 monthly (unlimited contacts, CSV import). Team $40/seat/mo annual, up to 4 members. https://me.sh/pricing · iPhone, Android, Mac, Windows, Vision Pro, web. https://me.sh/
- App Store: 4.4 from 770 ratings; recent reviews complain of missing notes, stability and duplicate handling. https://apps.apple.com/us/app/mesh-contacts-crm/id1463073824

**Takeaway for Moduo.** Mesh is the closest analogue to Moduo's "links" model: Related People come from @-mentions in notes, and keep-in-touch is a **group-level cadence that drips a few people a day**, not 200 individual timers.

---

## 2. Dex

**Who it's for.** A "personal CRM" sold mostly to professional networkers: its guides target coaches, founders, investors, recruiters, real-estate agents, job seekers and students. https://getdex.com/guides/ · Homepage: built for people, not sales pipelines; consolidates 15+ sources; timeline; pre-meeting briefs; job-change updates; MCP server and REST API. https://getdex.com

**Record anatomy.** Only Name is required. Fields: job/LinkedIn data via "Enhance", location + address (map placement; "addresses take priority over the location value"), photo, a **Priority** field (Top/High/Medium/Low/None), a timeline mixing notes, calendar events, emails and reminders, custom fields (Text, Category, Date), groups and tags, **bi-directional Related Contacts**, and a cited "From the web" research summary. Views include Map, Group Map, Priority Map and "Universe View". There is no dedicated birthday field on this page (use a Date custom field + yearly reminder). https://getdex.com/docs/workflows/manage-your-contacts

**Capture.** Manual (press C), LinkedIn sync via browser extension, Google/Outlook/Apple contacts (two-way sync), CSV, WhatsApp, iMessage, Instagram, phone calls, Granola, card scanner, CC/BCC an email into Dex, Zapier/API. https://getdex.com/docs/workflows/manage-your-contacts

**Keep-in-touch.** Frequency per contact, in bulk, or from a Keep-in-Touch page; due date = last interaction + frequency (either direction counts); Dex "reminds you once, when the keep-in-touch is due, and doesn't send it again on a schedule"; snooze to a date; mark done (E key or swipe); Upcoming tab shows overdue first, in red. https://getdex.com/docs/workflows/keep-in-touch
- Birthdays: "There is no longer a separate birthday notification setting." They appear on Home and in a daily digest that "gathers keep-in-touch suggestions, birthdays, events, and reminders into one morning email" (8:30am) and a Sunday weekly digest ("Upcoming reminders and birthdays for the week ahead"). Home "builds itself from your connected accounts". Job changes: "A title change update does not change the contact." https://getdex.com/docs/workflows/stay-informed

**Privacy.** "We never sell your data to third parties"; AES256 at rest; US hosting with "SOC 2 and ISO 27001 certified providers" (providers, not Dex itself). No statement on AI training or email-body access on that page. https://getdex.com/security/

**Pricing.** No free plan; 7-day card-required trial. Premium $12/mo annual ($20 monthly, 2,500 LinkedIn connections); Professional $20/mo annual ($34 monthly; Outlook, multiple inboxes, API/Zapier, voice mode); Team $40/user. https://getdex.com/pricing/ · Web, iOS, Android, macOS, Windows, Chrome extension. https://getdex.com

**Takeaway.** Dex is a networker's CRM wearing personal-CRM clothes (priority tiers, mail merge, research credits). The one-email morning digest and the remind-once, stay-quietly-overdue rule are the transferable bits.

---

## 3. Monica (incl. v3)

**Who it's for.** The original friends-and-family CRM. Homepage: "Private by design. Open source. Self-hostable." and "No ads, no data resale, no awkward “engagement” notifications." Relationships are written as sentences ("Monica is Ross's sister"); lists such as "Gift ideas"; reminders for birthdays, calls and promises; life-event timeline; vaults; a panel marked New, "Use Monica with your AI assistant": "You choose which vaults it can read." https://www.monicahq.com/
- GitHub: repo description "Personal CRM and backend for your agents"; 26.0k stars. README: "Monica is a single user application"; "**Vaults** keep separate parts of your life apart, such as family, friends and work"; "**Life events** are written once and appear both in the journal and in the history of every person"; "A JSON API and an MCP server"; "Users are not and never will be tracked." https://github.com/monicahq/monica · https://raw.githubusercontent.com/monicahq/monica/main/README.md

**Founder's diagnosis (2026-08-30).** He started with a professional CRM, but "The software was made for salespeople" and he did not want a money-making tool "when all I wanted was to remember things". The current product is "no longer the personal CRM I would build today": features accreted without a unified design; relationships were just an attribute of a contact. He also does not "want Monica to decide how important someone is to you". https://monicahq.com/en/blog/we-are-rebuilding-monica

**v3.** "In development", "Coming before the end of 2026". People stay central but link to pets, companies, homes, vehicles and projects; custom sections and fields at the foundation; community templates; phone-first web app, then real native iOS/Android apps. Principles: "No advertising. No sale of personal data. No model trained on your contacts." Export everything, including custom structures. https://monicahq.com/en/v3/

**Pricing.** Self-host "Free forever"; cloud "$90 per year". https://www.monicahq.com/ · Fully manual logging (no email/LinkedIn sync) per Mesh's comparison (vendor claim). https://me.sh/compare/best-personal-crm.md

**Takeaway.** Monica proves the friends-and-family job exists without any sales framing, and its rebuild lands exactly where Moduo already is: relationships and links to other things as first-class, flexible fields on good defaults.

---

## 4. Covve

Pivoted: the homepage now sells lead capture and business-card scanning ("capture leads", CRM sync, event badges, voice capture, AI enrichment, "2M+" users), with no keep-in-touch or reminder features mentioned; ISO 27001; data "encrypted in transit and at rest". https://covve.com/
Status = moved from personal CRM to sales lead capture; useful only as a scanning benchmark.

## 5. UpHabit

Closed, per a competitor: "UpHabit shut down on 9 April 2026 after more than eight years"; apps "still run, but they're no longer maintained"; users told to export from Settings. https://www.contactsplus.com/uphabit-alternative/ (competitor page, interested party)
Tonight uphabit.com returned HTTP 503 with Retry-After 86400, and its US App Store listing (id1335632832) returned 404. Not confirmed by the company itself.

## 6. "Kin": name collision

The brief's "Kin" is ambiguous; the intended product is unknown. Candidates found tonight: **Kinu** (friends-and-family CRM, below); **Kin** at mykin.ai, a personal-AI journal/coach that "remembers what matters to you", not a contacts tool (https://mykin.ai/); "Kin: Client CRM & Follow Up", a solo-pro sales CRM (seen in search only).

**Kinu** (launched on the App Store July 2026, made in Slovenia): private CRM for friends and family; birthdays, notes, gentle nudges; "There are no feeds, no followers and no streaks"; "No streaks, no guilt, and you can pause anyone at any time." Data stays on the device unless you turn on backup/sync; synced data encrypted on device first. Free for 10 people; Plus $6.99/mo or $69.99/yr; lifetime $149.99. iPhone, Android, web. https://kinu.care/

## 7. Cardhop (Flexibits)

Contacts app over your existing address books: "People. Relationships. Actions." Natural-language bar: "Type what you want and Cardhop will figure it out" (add, edit, search). Business-card scan, birthday and anniversary reminders, timestamped notes, a relationship chart, Fantastical scheduling with a contact or group, widgets/Focus filters. Privacy: "Your contacts are stored on your device and are not sent anywhere else." Free to start; Flexibits Premium shared with Fantastical; Family plan up to 5 people. Mac, iPhone, iPad, Vision Pro. https://flexibits.com/cardhop
**Takeaway.** The parse-a-sentence add bar is the best-known quick-add pattern on Mac, and it works on top of the system address book instead of replacing it.

## 8. Garden: Stay in Touch

Dormant: last version 1.1.8 on 06/04/2020; per-contact reminder frequency (daily to quarterly) and notes; free; 3.9 from 50 ratings; developer Meaning Labs. https://apps.apple.com/us/app/id1230466454

## 9. Nat (nat.app)

Looks dormant: homepage shows "© 2022" and 2021–2022 dated screenshots; pitch is for consultants, owners and freelancers who value relationships "above everything else"; AI sorts contacts by who needs attention, Gmail/Calendar import, meeting-note emails, Stripe/Segment data. https://nat.app/
Status unconfirmed beyond the stale page.

## 10. Mogul – Thoughtful Networking

Dormant: last version 2.96 on 01/29/2024; follow-up reminders, interactions log, custom groups and fields, "Keep in touch goals", timezone settings; release notes mention end-to-end encryption with an encryption password; Pro $9.99/mo, $99.99/yr, student $49.99; 3.8 from 24 ratings. https://apps.apple.com/us/app/id1367307210

## 11. Apple Contacts (iOS 18 → iOS 26)

Not a CRM, but it is where most personal contacts already live, and it sets the privacy expectations Moduo will be judged against.

- **Limited contact access (iOS 18+).** People can grant an app limited or full access; with limited access "they can expand or restrict the list of contacts your app has access to later in the Settings app", and apps can add people one at a time via a ContactAccessButton or picker. Apps that had full access before iOS 18 keep it. https://developer.apple.com/documentation/contacts/accessing-the-contact-store.md
- **The Notes field is gated.** Reading or writing a contact's note needs the `com.apple.developer.contacts.notes` entitlement, which "requires permission from Apple". Same page. _(Matters for any Moduo ↔ Apple Contacts sync on macOS: notes would not round-trip without it.)_
- **Contact posters and avatars (iOS 26).** You set your own poster and can set preferred posters for others; "Contact posters are exchanged only via iMessage, not SMS or RCS"; TidBITS calls setting them "a fussy, inconsistent process" most people will do only for close family and friends (2025-11-17). https://tidbits.com/2025/11/17/how-to-set-contact-avatars-and-posters-on-the-iphone/
- **NameDrop shares a minimal card.** "NameDrop shares only your name, the phone number or email address you choose, and Contact Poster information"; it "doesn't share other information in your Contact Card, like your home address or birthday". https://support.apple.com/guide/personal-safety/ips97e16d3b1/web
- No keep-in-touch, cadence or interaction log in Apple Contacts itself (none found on the pages above). iOS 26-specific Contacts app changes could not be confirmed tonight (Apple's iOS 26 feature PDF would not render): see Unverified.

**Takeaway.** Apple's model is **you choose which people an app sees, and you choose what of your own card you hand out**. Personal users now expect per-person sharing control by default.

## 12. Google Contacts

- **Auto-capture.** "People you've interacted with in Google services are automatically saved to "Other contacts."" You can switch this off ("Save contact info when you interact with people") or change Gmail's "Create contacts for auto-complete" setting. https://support.google.com/contacts/answer/7345608
- **Significant dates.** Birthday, anniversary or custom date; "When you interact with your contact across Google, related significant dates can appear." The contact can also put their birthday on their own Google profile and make it visible. https://support.google.com/contacts/answer/12732221
- **Reminders.** Since 2023, notifications "can now be set for all saved dates", on the day, 2 days, 7 days or 2 weeks before; labels Birthday, Anniversary, Custom. https://9to5google.com/2023/11/22/google-contacts-reminder-notifications/
- **Everyday use (user voice, 2026-11-25).** A reviewer uses the address to see a contact's local time: it "works particularly well for contacts who live in another time zone"; the Notes field holds "gift ideas"; birthday reminders mean "I don't have to rely on Facebook to remember the birthdays". https://www.androidauthority.com/best-google-contacts-features-3734383/

**Takeaway.** Google splits **people you chose (Contacts)** from **people you merely interacted with (Other contacts)**. Moduo's mail auto-capture needs the same split, or a personal user's list fills with every receipt sender.

## 13. Build-your-own: Notion, Obsidian, Tana, Capacities

These matter more than their size suggests: they are what Moduo's target user (a notes-and-tasks person) already does, and they show **links between notes and people** as the capture mechanism.

**Notion.** The Personal CRM template category lists "255 Templates"; the category promise is "Never forget a birthday or the last conversation you had again." https://www.notion.com/templates/category/personal-crm
- A representative template (2sync, 2026-03-23, updated 2026-10-07) uses **circles as cadences**: Heart (~5, weekly), Trust (~15, monthly), Encounter (~50, quarterly), Network (150+, yearly). Fields: groups synced with Google Contacts labels, "How we met?", Memories, Gift ideas, next-birthday and age formula; views by circle, birthday timeline by month, "Wedding" list. Its diagnosis: "the friction of maintaining the system kills it. Good intentions do not survive bad tools." and "Remove the manual labor and the system sustains itself." Advice: "Ten contacts is enough to see the system working." https://2sync.com/blog/notion-personal-crm

**Obsidian.** The "Personal CRM" community plugin (~2k downloads, v1.7.1) derives last-contact from `[[links]]` to a person in dated notes, so you never log interactions by hand. Tiers are cadences (Inner circle 14 days → Dormant 365, editable). "Only people with a tier get tracked, so nothing nags you until you opt them in." A **Reach out** queue shows each person's note "so there's something concrete to say". **Drifting** compares current silence with your actual rhythm, because "A cadence you assigned can be wrong." Triage walks untracked people one at a time, most-mentioned first, with number keys for tier. https://community.obsidian.md/plugins/personal-crm
- Forum DIY (2021, replies to 2024): a `Contact Frequency::` field on person notes plus a Dataview over daily notes that link to them; author: it "took me a while to understand how FLATTEN was working". https://forum.obsidian.md/t/relationship-and-contact-management-with-dataview-when-was-the-last-time-i-called-thought-about-my-friend/27413
- Plain-Markdown practitioner (Simon Späti, 2026-11-05): People note = Name, Origin (where we met), Agenda ("latest follow-up or questions i want to ask"), dated Log, References; no reminder system; notes "naturally resurface when needed" through links and search. https://www.ssp.sh/brain/personal-crm/

**Tana.** Personal-use page: "Run a lightweight personal CRM for friends, family, mentors, and networking." and "Auto-link related notes, tasks, and people so your brain does not have to." https://outliner.tana.inc/personal

**Capacities.** One Person object per individual, "the hub for that person": conversations, shared projects, meetings, things to raise next time, a gift idea, "what they eat when they come for dinner". Capture by @-linking the person from the daily note; it shows on their page under Backlinks, "ready for the next birthday." Multi-label category (Family, Friends, Colleague…); tasks can take a person as Context. No birthday/last-contacted field by default. https://docs.capacities.io/reference/use-cases/network-of-people

**Takeaway.** In every notes-first tool the winning loop is **write about the person where you already write, @-link them, and let the person page gather it**. Moduo already has this spine (links, roll-ups); the gap is turning those mentions into "last contact" and a gentle reach-out queue.

## 14. Folk (for personal networks)

Folk sells itself to teams; its own personal-CRM roundup (updated 2026-12-08) lists "Best for personal relationships: Monica" while also claiming folk is "a powerful, customizable address book". https://www.folk.app/articles/personal-crm
Pricing: no free plan; 14-day trial; Standard $24/user/mo, Premium $48, Enterprise from $80 (annual); "Full history of interactions" is a Premium feature (Standard's cap is listed in the page summary but not confirmed in the raw page). https://www.folk.app/pricing
**Takeaway.** Folk claims both: its roundup says "If you're looking for a personal CRM, folk is the top choice" yet names Monica "Best for personal relationships". Its pipelines, enrichment and per-seat pricing are the team-CRM genre; for friends it only offers notes, reminders and lists.

---

## 15. User voice (primary sources)

Reddit refused automated fetches tonight (the fetch tool reported it cannot fetch from reddit.com); The Atlantic's 2019 personal-CRM feature also refused. User voice below comes from Hacker News threads (via the public HN Algolia API, comments read verbatim), Lemmy, App Store reviews and practitioners' posts.

### Why people stop (or never start)
- **Friction of manual entry.** "it was too slow to add information, too much friction." (2020) https://news.ycombinator.com/item?id=25274032 · "the friction of yet another specialized tool kept me from actively maintaining it, which of course makes it entirely worthless." (2020) https://news.ycombinator.com/item?id=25275163 · "Tried using this, but I never stuck to it." (2018) https://news.ycombinator.com/item?id=18319916 · "Every CRM I've looked into seems to revolve around a lot of manual work." (2019) https://news.ycombinator.com/item?id=20700317
- **It feels cold.** "it feels cold, cynical and controlling. It's not who I am." (2019) https://news.ycombinator.com/item?id=21850441 · "CRM seems designed principally as a sales tool and I don't want to sell" (2020) https://news.ycombinator.com/item?id=25273182 · A non-native speaker, on "CRM" for friends' children and grandmothers: "Customers, seriously?" (2019) https://news.ycombinator.com/item?id=21852589
- **Burnout from the ritual.** "I get burnt out and go 'f it, who cares'." (2020) https://news.ycombinator.com/item?id=25273339
- **The built-in address book is "enough".** Most people already have contacts with notes and dates; a new tool must beat that and be trusted with "(potentially very sensitive) personal data" and still exist later. (2024) https://news.ycombinator.com/item?id=40489700 · "I put birthdays, other important dates, and short notes in a contact in Contacts.app." (2019) https://news.ycombinator.com/item?id=19666985
- **Bulk hygiene missing.** After importing "600 contacts" you "can't even bulk remove /edit contacts". (2019) https://news.ycombinator.com/item?id=21852095
- **Vendor instability.** Lemmy self-hosters on Monica's rewrite: won't depend on software "abandoned by the devs"; the "on-and-off-again development cycle is getting old". https://lemmy.world/post/54835841 (post 2026-11-25; comments checked verbatim via the Lemmy API). Another commenter built Nametag because Monica "was stalled" and "I wanted something simpler."
- **Sync and speed.** Dex App Store review: "Syncing across devices takes a few minutes." https://apps.apple.com/us/app/dex-rolodex-and-personal-crm/id1472132715 (same listing: 4.4 from 270 ratings; its privacy label, like Mesh's, lists contact info under "Developer’s Advertising or Marketing").

### What they actually do with it
- **Kids', partners' names and life details.** "I will forget my friend's birthdays, their kids names, their wife's names, things they've talked about recently" (2020) https://news.ycombinator.com/item?id=25273372 · "using it mostly just to keep track of the names of everyone's jobs, SO, and kids." (2019) https://news.ycombinator.com/item?id=21851683 · "Your friends only tell you the name of their kids once." (2019) https://news.ycombinator.com/item?id=21851601 · Parents of a child's classmates: "remember all parents and kids names of the people I meet through my own 2 kids" (2018) https://news.ycombinator.com/item?id=18320093
- **Birthdays (often replacing Facebook).** "Facebook reminding me of their birthdays is a godsend." (2020) https://news.ycombinator.com/item?id=25273676 · "I used to use Facebook as essentially a CRM, especially for birthdays." (2019) https://news.ycombinator.com/item?id=21852358 · Google Contacts reviewer: "I don't have to rely on Facebook to remember the birthdays" (2026) https://www.androidauthority.com/best-google-contacts-features-3734383/
- **Staying close across distance.** Monica "helped me maintain relationships with people who are very important to me" after a move overseas. (2020) https://news.ycombinator.com/item?id=25273592
- **Reaching out on a rhythm.** Dex launch: "I wanted to be aware of "how long it had been"" (2019) https://news.ycombinator.com/item?id=20699923 · A Reminders list called "Maintain relationships" with "Buy a birthday card for my niece", "Call Mom on her wedding anniversary", "Text Joe" (2022) https://news.ycombinator.com/item?id=30860376
- **Caring, not faking.** "It's because I care enough to work around my own failings for them." (2020) https://news.ycombinator.com/item?id=25273291 · "I actually think it's more genuine to care enough to write down to call somebody" (2020) https://news.ycombinator.com/item?id=25274756
- **Relevance, not spam.** On LinkedIn-style nudges: "Wish HB to the <person I've never talked before>" (2024) https://news.ycombinator.com/item?id=40497651

### Privacy fears
- Policy that allows using "my data (my contacts network) to run targeted advertising" lost a would-be user at Dex's launch: "Will it be resold later?" (2019) https://news.ycombinator.com/item?id=20700576
- Storing data on friends' children: "how legal is this here in Europe? To store detailed personal data on people and even their children without written consent" (2019) https://news.ycombinator.com/item?id=21852002
- 2025–26 builders lead with local-first and agents: Radius, whose maker disliked tools that "force me to store my friends' and colleagues' private data on a third-party server" and promises "0% Cloud Storage" https://news.ycombinator.com/item?id=46042184 · a CRM inside Apple's Contacts app "instead of another database" (2026-08) https://news.ycombinator.com/item?id=49142119 · Mob, an MCP-first CRM because Monica's UI "felt overly laborious compared to just speaking what I wanted to record" (2026-08) https://news.ycombinator.com/item?id=49151055

### What makes the ones that stick, stick
- **It lives where contacts already are.** After giving up on a dedicated tool: "I've started just using Google Contacts for this. It syncs and integrates with all my devices" (2020) https://news.ycombinator.com/item?id=25275163 · "I put birthdays, other important dates, and short notes in a contact in Contacts.app." (2019) https://news.ycombinator.com/item?id=19666985 · An iOS Notes folder called People: "I've been using this system for a few years and it works well." (2020) https://news.ycombinator.com/item?id=25273560
- **Entry takes seconds, and the rest is automatic.** 2sync: "The personal CRMs that survive long-term share two traits: Simple structure so entering data takes seconds, not minutes" plus automation for the parts you would skip. https://2sync.com/blog/notion-personal-crm · A Monica quitter moved to "markdown files edited in Sublime and synced over Dropbox. Quick, no maintenance overhead." (2020) https://news.ycombinator.com/item?id=25274032
- **A small, real reason.** Distance (Monica after moving overseas, 25273592 above); "I pay for Monica, and use it heavily for managing personal relationships" (2019) https://news.ycombinator.com/item?id=19650838; a Lemmy user has used Monica "for the better part of a decade" (2026-11-27) https://lemmy.world/post/54835841
- **Cadences that fit different people.** Dex five-star review: "the ability to set cadences for follow up to different people" and easy import from phone, LinkedIn and Facebook. https://apps.apple.com/us/app/dex-rolodex-and-personal-crm/id1472132715
- **Linked, not just typed.** The Google Contacts convert's one wish: "that the relations could be hyperlinked with other contacts instead of being just text fields." (2020) https://news.ycombinator.com/item?id=25275163

### Vendor-level abandonment (the category's own track record)
Of the 10 named products checked tonight, 5 show signs of closure, dormancy or a pivot, on different strengths of evidence: UpHabit (closure reported by a competitor; its site returned 503 tonight), Garden (last iOS release 2020), Mogul (last iOS release January 2024), Nat (homepage frozen at © 2022; status unknown), Covve (homepage now sells lead capture). Monica is mid-rewrite (v3 "In development"). The survivors (Mesh, Dex) did it by **automatic capture + going professional**. Sources: sections 4–10 above.

---

# Synthesis

## S1. The personal-contacts job, in the user's words, ranked by evidence

**Method.** Each row counts distinct sources fetched tonight. **V** = vendor or template sources (17 checked: Mesh, Dex, Monica, Kinu, Cardhop, Garden, Mogul, Nat, Google Contacts, Apple Contacts, Notion (category + 2sync template), Obsidian plugin, Obsidian forum DIY, ssp.sh, Tana, Capacities, folk). **U** = distinct user-voice items (HN comments, Lemmy, App Store reviews, the Android Authority reviewer). U was found by keyword search over 701 HN comments from 14 threads (HN item IDs 25270001, 20699923, 21850155, 40489623, 33764301, 19650368, 28566508, 24897812, 30836418, 18318547, 46042182, 49151030, 49142119, 50378421, read through the public HN Algolia items API), so it skews technical and depends on the search terms; a few U items are makers describing their users (20699923, 20700447, 19659114, 49151055), which does not change the order. Treat the ranking as directional, not as a survey.

| # | Job (user's words) | V | U | Total | Evidence (V · U) |
|---|---|---|---|---|---|
| 1 | Birthdays and other dates ("I will forget my friend's birthdays") | 10 | 9 | **19** | Mesh, Dex, Monica, Kinu, Cardhop, Google, Notion, Obsidian plugin, Tana, Capacities · HN 25273372, 25273676, 21852358, 19666985, 25273291, 30860376, 25275163, 19659114, AA reviewer |
| 2 | Know "how long it had been" and get a nudge to reach out | 10 | 8 | **18** | Mesh, Dex, Monica, Kinu, Garden, Mogul, Nat, Notion, Obsidian plugin, Obsidian forum · HN 20699923, 25273592, 30860376, 40490660, 25275176, 25274559, 20700581, 20702194 |
| 3 | Remember "things they've talked about recently", and what to raise next time | 12 | 6 | **18** | Mesh, Dex, Monica, Kinu, Cardhop, Garden, Mogul, Nat, Google, Capacities, ssp.sh, Obsidian plugin · HN 25273372, 20700317, 19659114, 24898823, 24902218, 24901626 |
| 4 | Don't make me type it: "as much automation as possible" (sync phone/email/calendar, auto-log contact) | 7 | 10 | **17** | Mesh, Dex, Nat, Google, Obsidian plugin, Notion/2sync, Cardhop · HN 18319473, 18320116, 20700317, 20700581, 20702194, 20700447 (Dex founder: "the most common feature request by far"), 25274032, 25275163, 18319916, 49151055 |
| 5 | Partners' and "kids names", who belongs to whom | 4 | 7 | **11** | Monica, Cardhop, Dex, Mesh · HN 25273372, 21851683, 21851601, 18320093, 21850860, 21850511, 25273458 |
| 6 | Treat circles differently (family, close friends, wider network) | 7 | 1 | **8** | Mesh, Dex, Monica, Mogul, Notion, Obsidian plugin, Capacities · HN 40497651 |
| 7 | Gift ideas ("The gift idea you'll want back in December") | 4 | 4 | **8** | Monica, Notion, Capacities, Kinu · HN 25273458, 25273557, 25273560, 25275163 |
| 8 | One clean list: dedupe, bulk edit, stay in sync | 4 | 4 | **8** | Mesh, Dex, Google, Cardhop · HN 21852095, 20700317; Mesh and Dex App Store reviews |
| 9 | Prep before seeing someone ("remembering to read them before meetings") | 4 | 3 | **7** | Dex, Nat, Capacities, Obsidian plugin · HN 24898823, 24902218, 24901626 |
| 10 | Where they live now, their local time, life changes | 4 | 1 | **5** | Mesh, Dex, Google, Mogul · AA reviewer |
| 11 | What they like (food, interests) | 3 | 1 | **4** | Mesh, Monica ("Pets, kids, jobs, food preferences"), Capacities · HN 25273560 |
| 12 | How / where we met | 2 | 1 | **3** | Notion/2sync ("How we met?"), ssp.sh ("Origin") · HN 20708314 (built the list by walking family, jobs, schools and trips, "adding people I met through them") |

**Readings.**
- The top four are one loop: **dates + rhythm + notes + no typing**. Everything else is detail on the record.
- **Row 5 is the gap, and the gap is linking.** Apple and Google address books already store related names as text (HN 25273557, 25275163); the complaint is that those relations are not "hyperlinked with other contacts". Only Monica (sentences, family trees), Dex (bi-directional Related Contacts) and Mesh (@-mention relations) link people to people. Moduo's links can do this natively: person ↔ person with a relation label, so a friend's child or partner is a real record you can open.
- **"How we met" is a template staple with little user voice** (one HN item in these threads). It earns a light optional field, not prime space.
- **No-mobile check.** Rows 1–3, 5–12 work on desktop and web (they are read, review and write-up jobs). Row 4 half-survives: email, calendar, chat and notes capture are desktop strengths, and even message capture can run on a Mac (Mesh's iMessage integration is set up on Mac, needs Full Disk and Contacts access, and "won't import any of the content of your messages", https://library.me.sh/knowledge-base/imessage/). What needs a phone in the tools reviewed is **in-person capture**: card scanning (Mesh, Dex, Cardhop), a quick line right after meeting someone, call logs. The desktop-honest substitutes are a natural-language quick-add (Cardhop) and MCP from a phone AI client (Mesh, Dex, Monica and Mob all ship MCP; Mob's maker wanted "just speaking what I wanted to record").

## S2. What an all-in-one work app can serve well without feeling like "a sales tool for my friends"

**Serve well (Moduo already has the spine):** rows 1, 2, 3, 5, 7, 9 and most of 4 (email, calendar, notes, chat as automatic interaction sources), via links and roll-ups. Rows 6, 8, 10 need only small additions (circles, merge, local time).

**Tone and vocabulary** (evidence: "it feels cold, cynical and controlling", "Customers, seriously?", folk's own roundup naming Monica best for personal relationships, Monica's founder on a tool "made for salespeople"):
- Say **People**, **Keep in touch / Reach out**, **Last talked**, **Notes**, **Dates**, **Circles**. Never lead, deal, pipeline, stage, owner, account or follow-up sequence on a personal record.
- **Status** (Moduo's optional field) should be off for personal people. Company is optional, never required.
- No scores and no "importance". Monica's founder: "I also don't want Monica to decide how important someone is to you." Dex's Top/High/Medium/Low Priority field is the opposite of this.

**Defaults:**
- **Nobody is tracked until you opt them in** (Obsidian plugin; Kinu's pause). Imported or auto-captured people never land in Reconnect by default (the LinkedIn "Wish HB to the <person I've never talked before>" failure).
- **Quiet:** remind once, then stay quietly overdue (Dex); one morning digest that bundles birthdays and reach-outs (Dex); "No streaks, no guilt" (Kinu); "no awkward “engagement” notifications" (Monica). This matches Moduo's quiet-notifications brief.
- **Cadence by circle, not by person** (Mesh group cadences; 2sync's Heart/Trust/Encounter/Network): set it once for "Close friends", and the queue drips a few a day.
- **The reach-out queue shows your notes** so "there's something concrete to say" (Obsidian plugin).

## S3. The best 10 patterns to steal

1. **Group cadence that drips a few people a day and skips anyone you just talked to:** Mesh Reconnect. https://library.me.sh/knowledge-base/reconnect/
2. **Due = last real interaction + cadence; reaching out early resets the clock:** Mesh, and Dex (last interaction "in either direction"). https://getdex.com/docs/workflows/keep-in-touch
3. **Remind once, then stay quietly overdue; one morning digest that bundles birthdays, reach-outs and reminders:** Dex. https://getdex.com/docs/workflows/stay-informed
4. **Opt-in tracking plus a one-at-a-time triage of untracked people, most-mentioned first:** Obsidian Personal CRM. https://community.obsidian.md/plugins/personal-crm
5. **"Drifting": flag silence that is long against your actual rhythm, not just the set cadence:** Obsidian Personal CRM. https://community.obsidian.md/plugins/personal-crm
6. **Interactions derived from links: an @-mention of a person in a dated note counts as contact; the person page gathers backlinks "ready for the next birthday":** Obsidian Personal CRM, Capacities, and Mesh's Related People from @-mentions. https://docs.capacities.io/reference/use-cases/network-of-people · https://library.me.sh/knowledge-base/about-cards/
7. **Relationships as readable sentences ("Monica is Ross's sister") that link both ways:** Monica, and Dex's bi-directional Related Contacts. https://www.monicahq.com/ · https://getdex.com/docs/workflows/manage-your-contacts
8. **Natural-language quick add/edit/search: "Type what you want and Cardhop will figure it out":** Cardhop. https://flexibits.com/cardhop
9. **Split the people you chose from the people you merely emailed:** Google's "Other contacts". https://support.google.com/contacts/answer/7345608
10. **An "Agenda" on the person ("latest follow-up or questions i want to ask") alongside a dated log:** ssp.sh plain-Markdown CRM, the same idea as Capacities' "anything you need to raise with them next time". https://www.ssp.sh/brain/personal-crm/

_Runners-up:_ the person's local time from their address (Google, via https://www.androidauthority.com/best-google-contacts-features-3734383/); "A vault for every circle. Family, friends, work." with AI scoped per vault (Monica, https://www.monicahq.com/); the relationship summary "how long you've known each other and how much you interact" (Mesh about cards); a pause button on anyone (Kinu, https://kinu.care/).

## S4. Risks: what would make a personal user distrust Moduo

1. **Teammates seeing personal people (the big one).** If Contacts are visible workspace-wide by default (likely for an agency workspace; this lane did not check Moduo's current sharing rules), a solo user who later invites a collaborator, or an agency member who keeps friends in the same app, exposes them. A friend's kids' names, a partner's health or a gift idea visible to coworkers would be a breach of trust. The comparables separate by default: Monica has "A vault for every circle. Family, friends, work." and lets AI read only chosen vaults (https://www.monicahq.com/); Kinu keeps data on-device unless you opt into sync (https://kinu.care/); Apple lets people choose exactly which contacts an app sees (https://developer.apple.com/documentation/contacts/accessing-the-contact-store.md). **Implication:** personal people (and notes on them) must be private-to-me by default, with sharing an explicit act, not a workspace default. This includes a person who is both a client and a friend: work notes shared, personal notes private.
2. **Auto-capture dragging private life into work.** Email and calendar capture into a shared workspace could add doctors, family and receipt senders. Use Google's split: auto-captured people stay in a private "Other people" pool until promoted (https://support.google.com/contacts/answer/7345608).
3. **AI over personal data.** To a personal user, an MCP connector can look like an AI reading their friends' lives. The comparables publish a hard line: "No model trained on your contacts" (Monica v3, https://monicahq.com/en/v3/); "do not use your data to train our models" (Mesh, https://library.me.sh/security-and-privacy). Moduo should scope MCP tools per space and say plainly what a connector can read.
4. **Ads, enrichment and data brokers.** At Dex's launch a user walked away over a policy allowing "my data (my contacts network) to run targeted advertising" (https://news.ycombinator.com/item?id=20700576); another warned that an enrichment vendor "is known to sell customers data" (https://news.ycombinator.com/item?id=18319614). Both Mesh's and Dex's App Store labels list contact info under "Developer’s Advertising or Marketing". Moduo should do no third-party enrichment of personal people and keep its store labels clean.
5. **Storing data about third parties, including children.** "how legal is this here in Europe? To store detailed personal data on people and even their children without written consent" (https://news.ycombinator.com/item?id=21852002). Needs a clear privacy-policy line and full export/delete for personal records.
6. **Sales genre leaking in.** Status pills, pipelines, required Company fields, priority tiers or "lead" copy on a friend's page read as "Customers, seriously?" (https://news.ycombinator.com/item?id=21852589).
7. **Guilt mechanics.** Red overdue counts, streaks and repeated pushes cause the "f it, who cares" burnout (https://news.ycombinator.com/item?id=25273339). Kinu's "No streaks, no guilt" is the positioning to match.
8. **Longevity and lock-in.** Five of the ten named products show signs of closure, dormancy or a pivot (§15, evidence of varying strength), and self-hosters distrust software "abandoned by the devs" (https://lemmy.world/post/54835841). Visible vCard/CSV export of everything, custom fields included, is part of the trust offer (Monica v3 promises exactly this).

## Technical note for Mike (not a product call)

On macOS, reading or writing an Apple contact's **Notes** field requires the `com.apple.developer.contacts.notes` entitlement, which "requires permission from Apple". Any two-way Apple Contacts sync would otherwise drop notes. iOS 18+ users may also grant only limited contact access. https://developer.apple.com/documentation/contacts/accessing-the-contact-store.md

For a Mac-first desktop app, iMessage metadata capture is possible: Mesh does it on Mac with Full Disk and Contacts access and imports no message content. https://library.me.sh/knowledge-base/imessage/

---

## Unverified (seen in search results or summaries only; not confirmed on a fetched page tonight)

- Dex caps keep-in-touch notifications at 5 per day (search snippet; not on the fetched keep-in-touch page).
- Dex roadmap item asking for custom intervals (every two weeks, two months): title seen in search, page not opened.
- Dex has a "how we met" field (third-party summaries only).
- Mesh acquired by Automattic in June 2025 (search summary). Verified only: Mesh's own page says "backed by Automattic".
- Mesh "SOC 2 Type II" (vendor comparison page); its privacy page says only "SOC 2 certified".
- Monica v1 registrations close in fall 2026 and the Chandler beta will be disabled (search summary and Lemmy rendering of maintainers' GitHub issue #7962, not opened).
- Nat Magic plan $370/year (third-party listing via search).
- Mogul "end-to-end encryption" as a current feature (Zapier via search). Verified only: 2021 release notes mention "End to end encryption users".
- Garden's 2018 TechCrunch details (AWS hosting, possible ads).
- UpHabit closure on 2026-04-09: from a competitor's page; uphabit.com gave HTTP 503 and its US App Store listing 404 tonight; no statement from UpHabit itself found.
- "Kin": the intended product is unknown (Kinu, mykin.ai, and a solo-pro "Kin: Client CRM" all exist).
- iOS 26 Contacts app changes beyond posters: Apple's iOS 26 feature PDF was fetched but could not be rendered or read.
- iOS 18 press reaction to limited contact access (TechCrunch, 9to5Mac): seen in search, not opened.
- Every.to "A Friendly Reminder" and Charlie Taylor Notion templates: search summaries only.
- Folk Standard's "last 30 interactions per contact" cap (page summary only; not in the raw page).
- **Refused tonight:** reddit.com and theatlantic.com (2019 personal-CRM feature): the fetch tool could not retrieve either. Not worked around.
