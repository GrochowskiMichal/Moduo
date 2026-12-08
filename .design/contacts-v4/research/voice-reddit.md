# Voice of users: Reddit lane (and what replaced it)

> Research lane for the Contacts v4 re-plan. Collected 2026-12-08 (overnight).
> **Headline: Reddit was unreachable from this agent tonight, at both search and fetch. Reddit threads read: 0.** The 40-thread target could not be met.
> What this file holds instead: **34 first-person sources** that the sibling lane `voice-forums.md` does not cover (it owns HN, Product Hunt, Indie Hackers, G2/Capterra/TrustRadius and the App Store). They are GitHub issues and discussions (Monica, Twenty), Discourse forums (Obsidian, Logseq, Mac Power Users, Fibery), small-business forums (UK Business Forums, BiggerPockets), vendor communities (HubSpot, HoneyBook), Lemmy, and a few first-person essays. 18 of the 34 started in 2024–2026 and 6 more have most of their activity in that window.
> Quotes are under 25 words, each linked to a page fetched tonight. WebSearch output is a model-written summary, so nothing from it is quoted; search-only material is in §7.

## 1. Method

### 1.1 What was blocked

- `WebSearch` with `allowed_domains: ["reddit.com"]` returned `API Error: 400 The following domains are not accessible to our user agent: ['reddit.com']`.
- `WebFetch` of `https://www.reddit.com/r/CRM/` returned `Claude Code is unable to fetch from www.reddit.com`.
- Plain searches that named Reddit or a subreddit returned no reddit.com URLs at all: the search backend excludes the domain. One result pointed at a third-party Reddit front-end (an r/ADHD thread). Per the brief it was **not opened** and nothing is attributed to it (§7).
- No mirrors, archive APIs, `.json` endpoints, alternative front-ends, browser panes or Chrome tooling were used to reach Reddit. Sites that republish Reddit comments (GummySearch, Discury, "best X reddit" roundups) were not opened either; their search snippets are listed in §7 only.
- Also blocked tonight: `freelancing.stackexchange.com` and `softwarerecs.stackexchange.com` ("unable to fetch"), `ask.metafilter.com` (403), `askamanager.org` (403), one HubSpot community thread (403), Pipedrive's community (redirects to a landing page).

**How to get the real Reddit voice (only Maciej can choose):** (a) authorize an agent to read reddit.com through his own signed-in browser, or (b) paste thread links or text into a session, or (c) accept this file plus `voice-forums.md` as the user-voice base for round 1.

### 1.2 Queries run against Reddit (zero reddit.com results each)

1. `reddit r/smallbusiness CRM overkill spreadsheet instead` (standard)
2. `reddit personal CRM keep in touch with friends app` (standard)
3. `personal CRM keep in touch with friends` with `allowed_domains: reddit.com` (400)
4. `CRM overkill small business spreadsheet` with `allowed_domains: reddit.com` (400)
5. `"r/CRM" what CRM do you use small team reddit` (extended)
6. `site:reddit.com personal CRM ADHD keep in touch` (standard; one front-end result, not opened)
7. `reddit "why I stopped using" CRM freelancer thread` (extended)
8. `reddit r/freelance how do you manage clients CRM Notion spreadsheet` (standard)
9. `reddit r/agency CRM recommendations small agency 2025` (standard)

### 1.3 Substitute pass

**Angles from the brief not run tonight:** Macro reviews and "Attio vs Folk" (the sibling `macro.md`, `crm-light.md` and `voice-forums.md` lanes own those tools), creators, and realtors/recruiters beyond one search each.

About 25 further searches aimed at first-person venues outside the sibling lane (Obsidian, Logseq, Mac Power Users, Lemmy, GitHub, UK Business Forums, BiggerPockets, HubSpot, Pipedrive and HoneyBook communities, Stack Exchange, Tildes, Ask a Manager, recruiter and photographer forums). Every source in §1.4 was fetched and read tonight.

**Caveats you should weigh:**
- **Skew.** The personal side is heavy on PKM and self-hosting people (Obsidian, Logseq, Lemmy, GitHub), who are more DIY- and privacy-minded than an average user. The business side is UK small business, real estate and open-source CRM users. **Agency owners, the first user, have the thinnest evidence here** (4 sources, 2 of them from 2014–2016).
- **Quote extraction.** The fetch tool reads pages through a small model; each quote was requested verbatim and some keep the poster's typos (e.g. "failiures"), but spot-check any quote before it goes into a public artifact.
- **Counts** in §3 are counts of these 34 sources, not of Reddit threads, and each source is counted once per theme.
- **S7 is the most-cited business source and the least clean.** Two repliers are disclosed vendors, and one member called the later replies "AI tripe". Its quotes match what the older UKBF threads (S8, S24) and S22 say, so the themes stand, but don't quote S7 alone as proof.

### 1.4 Source log (S-numbers are used throughout)

| # | Source | Venue | Date | Segment signal |
| --- | --- | --- | --- | --- |
| S1 | [Making and maintaining notes on friends / relationships](https://forum.obsidian.md/t/making-and-maintaining-notes-on-friends-relationships/82918) | Obsidian forum | Jun 2024 | personal, forgetful |
| S2 | [A lightweight, build-it-yourself CRM for solopreneurs & consultants](https://forum.obsidian.md/t/a-lightweight-build-it-yourself-crm-for-solopreneurs/116326) | Obsidian forum | Jul 2026 | consultant, solo |
| S3 | [What's a good way to manage contacts?](https://forum.obsidian.md/t/whats-a-good-way-to-manage-contacts/5371) | Obsidian forum | 2020–2022 (older) | personal, PKM |
| S4 | [CRM system in Markdown in Obsidian](https://forum.obsidian.md/t/crm-system-in-markdown-in-obsidian/15691) | Obsidian forum | 2021–2024 | personal, tutor, solo |
| S5 | [monicahq/monica issues sorted by reactions](https://github.com/monicahq/monica/issues?q=is%3Aissue+sort%3Areactions-%2B1-desc) | GitHub | list, 2017–2025 | personal (wish list) |
| S6 | [Meerkat: a personal relationship and contact manager](https://lemmy.imagisphe.re/post/2311567) | Lemmy, Selfhosted@lemmy.world | ~Mar 2026 ("9 months ago") | personal, family |
| S7 | [CRM recommendations for small company](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/) | UK Business Forums | Oct 2025 onward (one member called later replies "AI tripe"; two repliers are disclosed vendors) | small team (1–4) |
| S8 | [Looking for a CRM](https://www.ukbusinessforums.co.uk/threads/looking-for-a-crm.405584/) | UK Business Forums | Apr 2020 (older) | small business |
| S9 | [twentyhq/twenty discussions, sorted by top](https://github.com/twentyhq/twenty/discussions?discussions_q=sort%3Atop) | GitHub | list, 2023–2026 | small team (wish list) |
| S10 | [Request For Startup: Personal CRM for Grown-up Friendships](https://ellemorrill.substack.com/p/grown-up-friendships) | Substack essay | Oct 2015 (older) | personal |
| S11 | [Which CRM do you currently use, and what's one thing you wish your CRM did better?](https://www.biggerpockets.com/posts/7339642) | BiggerPockets forum | Nov 2026 | real estate |
| S12 | [How do you track your deals pipeline? Spreadsheet? CRM?](https://www.biggerpockets.com/forums/80/topics/1290354-how-do-you-track-your-deals-pipeline-spreadsheet-crm-honest-feedback-needed) | BiggerPockets forum | Jun 2026 (no replies) | real estate |
| S13 | [CRM for Web Design Agency](https://www.webdesignerforum.co.uk/topic/82293-crm-for-web-design-agency/) | Web Designer Forum | 2015–2016 (older) | agency, freelancer |
| S14 | [What kind of CRM/Task Management do you use?](https://www.localsearchforum.com/threads/what-kind-of-crm-task-management-do-you-use.48024/) | Local Search Forum | 2014 (older) | agency |
| S15 | [monicahq/monica #6626 "Update on the project"](https://github.com/monicahq/monica/issues/6626) | GitHub | 2023–Feb 2026 | personal |
| S16 | [Obsidian People: contact notes with sync to macOS Contacts](https://forum.obsidian.md/t/obsidian-people-contact-notes-w-shortcuts-based-sync-to-macos-contacts/107142) | Obsidian forum | Oct 2025 | personal + clients |
| S17 | [A personal CRM: can't find a good solution (page 4)](https://talk.macpowerusers.com/t/a-personal-crm-cant-find-a-good-solution/10519?page=4) | Mac Power Users forum | May 2022 (older) | personal, solo |
| S18 | [I genuinely care about my friends but forgot stay in touch](https://lemmy.imagisphe.re/post/2102740) | Lemmy, ADHD@lemmy.world | ~Jan 2026 ("11 months ago") | ADHD, personal |
| S19 | [What CRMs do HoneyBook members use alongside HoneyBook?](https://community.honeybook.com/honeybook-product-talk-7/other-crm-s-4051) | HoneyBook community | Dec 2024 | creative freelancer |
| S20 | [Contacts, network and organization](https://discuss.logseq.com/t/contacts-network-and-organization/14815) | Logseq forum | 2023–2024 | networker, PKM |
| S21 | [What is the "correct" format for a contact page?](https://discuss.logseq.com/t/what-is-the-correct-format-for-a-contact-page/30970) | Logseq forum | Jan–Feb 2025 | PKM |
| S22 | [Is anyone else getting fed up with how complicated CRMs have become?](https://www.ukbusinessforums.co.uk/threads/is-anyone-else-getting-fed-up-with-how-complicated-crms-have-become.430705/) | UK Business Forums | Apr 2026 (OP is a vendor) | small business |
| S23 | [Seat-based pricing model](https://community.hubspot.com/t/seat-based-pricing-model/119123) | HubSpot community | Oct 2024–Feb 2026 | small business |
| S24 | [Simple CRM Software suggestions...?](https://www.ukbusinessforums.co.uk/threads/simple-crm-software-suggestions.369324/) | UK Business Forums | 2017 (older) | small sales team (4) |
| S25 | [Which CRM do you swear by?](https://www.biggerpockets.com/forums/80/topics/1236731-which-crm-do-you-swear-by) | BiggerPockets forum | Mar–Jul 2025 | real estate, solopreneur |
| S26 | [monicahq/monica #1687 "Merge contacts"](https://github.com/monicahq/monica/issues/1687) | GitHub | 2018–Oct 2025 | personal |
| S27 | [twentyhq/twenty #20098 "Lightweight comments / quick log entries on records"](https://github.com/twentyhq/twenty/discussions/20098) | GitHub | Apr–Nov 2026 | agency, sales team |
| S28 | [twentyhq/twenty #7429 "LinkedIn integration"](https://github.com/twentyhq/twenty/discussions/7429) | GitHub | Oct 2024–Dec 2026 | outreach, sales |
| S29 | [twentyhq/twenty #6273 "Mobile app"](https://github.com/twentyhq/twenty/discussions/6273) | GitHub | Jul 2024–Oct 2026 | field sales, small team |
| S30 | [My. Personal. CRM](https://talk.macpowerusers.com/t/my-personal-crm/37025) | Mac Power Users forum | Apr 2024 | personal, solo pro |
| S31 | [I Used Claude to Build a Personalized CRM (Then I Tried Using It)](https://thepaperlessagent.com/blog/i-used-claude-to-build-a-personalized-crm-then-i-tried-using-it) | First-person essay (site sells courses) | Aug 2026 | solo realtor |
| S32 | [A personal CRM: can't find a good solution (page 1)](https://talk.macpowerusers.com/t/a-personal-crm-cant-find-a-good-solution/10519) | Mac Power Users forum | Jan 2019 (older) | personal + professional network |
| S33 | [Where do you store all your project/client details?](https://dev.to/farez/where-do-you-store-all-your-project-client-details-16p) | DEV Community | Apr 2021 (older) | freelance developer |
| S34 | [Anytype: interesting app concept for PKM and teamwork (post 15)](https://community.fibery.io/t/anytype-interesting-app-concept-for-pkm-and-teamwork/2085/15) | Fibery community | Oct 2021 (older) | PKM, CRM-curious |

## 2. Segments

Evidence strength: **strong** = 5+ sources, **some** = 2–4, **thin** = 1, **none** = nothing found tonight.

### Agency owner (2–5 people): thin to some (S7, S13, S14, S27)
- **Jobs:** run the new-business pipeline and keep a running record of each client; connect sales to delivery.
- **Pains:** CRM and project tools live apart. The 2014–2016 agency threads pair a CRM with a separate PM tool (Highrise + Asana, Salesforce + Basecamp, Sage + Basecamp) and ask for one tool: "Any suggestions for CRM & Project Management in one?" ([S13](https://www.webdesignerforum.co.uk/topic/82293-crm-for-web-design-agency/)). In 2025, a UKBF reply notes advice threads collapse into follow-ups with "very little mention of anything tied to delivery" ([S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/)).
- **Must-haves:** quick dated one-liners on a deal, with author. "We run our agency pipeline in Twenty and quick dated one-liners on a deal are the thing we reach for most." ([S27](https://github.com/twentyhq/twenty/discussions/20098)).
- **Gap:** no first-person agency evidence on client portals, retainers or account handover. The forums lane or a call with the first agency user needs to fill this.

### Founder-led sales / small sales team (1–4 seats): strong (S7, S8, S11, S22, S23, S24, S28, S29)
- **Jobs:** never let a lead go cold; give every open contact a next step; see all email with a client in one place.
- **Pains:** setup time and unneeded features; per-seat jumps; logging overhead. "I'm trying to avoid too large a service and spending lots of time setting up features we don't need" ([S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/), craigap, Oct 2025, "1 or 2 staff, never growing beyond 4").
- **Must-haves:** "Every open contact gets a next step and a date." (S7, BizStackReview); automatic email logging (S7, oliverwilliams); shared access for all four people (S24); mobile capture for people in the field (S29).

### Freelancer / creative freelancer: some (S13, S19, S33)
- **Jobs:** keep client and project details in one place; price-sensitive.
- **Pains:** information spread across projects ("this can also get messy, especially when there's information shared across different projects", [S33](https://dev.to/farez/where-do-you-store-all-your-project-client-details-16p)); price rises in all-in-one creative CRMs ("HoneyBook's price increase is a joke.", [S19](https://community.honeybook.com/honeybook-product-talk-7/other-crm-s-4051)).
- **Must-haves:** one record per client with its projects (S33: one workbook per client, one tab per project). Out of Moduo's scope: invoicing and galleries are part of what keeps creatives in HoneyBook-style tools (S19, S13).

### Consultant / solopreneur: some (S2, S4, S25, S31)
- **Jobs:** keep-in-touch cadence with a network; track referral sources; light deals.
- **Pains:** heavy CRMs die from entry friction. "most of us don't want to build a CRM, we want to have one." ([S2](https://forum.obsidian.md/t/a-lightweight-build-it-yourself-crm-for-solopreneurs/116326)).
- **Must-haves (S2's build):** per-contact keep-in-touch cadence; referral-source tracking; organisations with status (client, past client, prospect, partner); deals with stage, value and next step; meeting notes that double as the interaction log; a weekly review of overdue contacts and quiet proposals.

### Solo / personal (friends, family, own network): strong (S1, S3, S4, S5, S6, S10, S15, S16, S17, S26, S30, S32)
- **Jobs:** remember facts about people (preferences, kids, diets, birthdays), know when you last spoke, keep a light log of conversations, keep a family's details together.
- **Pains:** sales CRMs are overkill ("There are lots of CRM tools, but these are overkill for a non-sales CRM.", [S32](https://talk.macpowerusers.com/t/a-personal-crm-cant-find-a-good-solution/10519)); tools that don't touch the phone's address book; manual entry; stalled open-source tools (S15).
- **Must-haves:** address-book sync (Monica's most-reacted issues are CardDAV/CalDAV and Google Contacts, S5); export; privacy; relationships between contacts (family tree, significant other, custom relationship types, S5).

### Networker / job-seeker: thin (S4, S20)
- **Jobs:** record who you met, where, and who introduced you. "record details such as whos reference that person was" ([S20](https://discuss.logseq.com/t/contacts-network-and-organization/14815)); "That context is what is missing from e.g. LinkedIn." ([S4](https://forum.obsidian.md/t/crm-system-in-markdown-in-obsidian/15691)).

### ADHD / forgetful: some (S1, S6, S18)
- **Jobs:** be nudged to reach out before guilt sets in; small, low-pressure touches.
- **Pains:** "I've tried reminders, calendars, notes but nothing really sticks long-term." ([S18](https://lemmy.imagisphe.re/post/2102740)); blanking during conversations ("When I'm with the person my mind sometimes just goes blank", [S1](https://forum.obsidian.md/t/making-and-maintaining-notes-on-friends-relationships/82918)).
- **Must-haves:** reminders that stay visible until handled (Meerkat's answer to "how is it different from Monica", S6), small actions over big catch-ups (S18 comments).

### Recruiter: none
Searches returned only Bullhorn and competitor marketing. No first-person evidence.

### Creator: not searched
No creator-specific query was run tonight. Closest is the creative freelancers in S19.

### Bonus: real estate (S11, S12, S25, S31)
Not a Moduo target, but a clean signal on reminders and silent failure: "alerts when an important task hasn't been completed can help prevent leads from slipping through the cracks." ([S11](https://www.biggerpockets.com/posts/7339642), Nov 2026).

## 3. Theme table

Counts are how many of the 35 sources raise the theme (source IDs listed). Quotes are verbatim, under 25 words.

| Theme | Sources (count) | Segments | Quotes |
| --- | --- | --- | --- |
| **Data entry burden** | S2, S3, S6, S7, S14, S17, S27, S31 (8; S22's opening post says the same but is a vendor's) | all | "every heavyweight CRM you try silently dies after three weeks of dutiful data entry." ([S2](https://forum.obsidian.md/t/a-lightweight-build-it-yourself-crm-for-solopreneurs/116326)) · "the CRM becoming a graveyard because logging feels like a second job" ([S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/)) |
| **Overkill / complexity** | S6, S7, S8, S13, S22, S24, S25, S32 (8) | small team, personal, freelancer | "There are lots of CRM tools, but these are overkill for a non-sales CRM." ([S32](https://talk.macpowerusers.com/t/a-personal-crm-cant-find-a-good-solution/10519)) · "I find a lot of them too complex for the needs of most businesses." ([S8](https://www.ukbusinessforums.co.uk/threads/looking-for-a-crm.405584/)) |
| **Spreadsheet / Notion / Airtable / notes app as CRM** | S2, S3, S4, S8, S10, S16, S17, S20, S21, S22, S24, S30, S33 (13; inflated by where we looked: Obsidian, Logseq and Mac Power Users forums are DIY by nature, so read it as "common", not "most common") | personal, solo, small team | "It's not as good as a real CRM solution, but it gets the job done." ([S30](https://talk.macpowerusers.com/t/my-personal-crm/37025)) · "Personally I would advise against 'building' anything inhouse more complex that a spreadsheet" ([S24](https://www.ukbusinessforums.co.uk/threads/simple-crm-software-suggestions.369324/)) |
| **Follow-up reminders / next step** | S2, S4, S6, S7, S11, S18, S25 (7) | small team, personal, ADHD, consultant | "Every open contact gets a next step and a date." ([S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/)) · "alerts when an important task hasn't been completed can help prevent leads from slipping through the cracks." ([S11](https://www.biggerpockets.com/posts/7339642)) |
| **Birthdays / keep in touch / last contact** | S1, S2, S4, S6, S10, S18, S31, S32 (8) | personal, ADHD, consultant | "Especially with kids around it feels difficult to keep up with everyone's birthdays, diets, events and whatnot" ([S6](https://lemmy.imagisphe.re/post/2311567)) · "I want to know when I last spoke with or hung out with a friend" ([S10](https://ellemorrill.substack.com/p/grown-up-friendships)) |
| **Email / calendar / address-book capture and sync** | S5, S6, S7, S8, S9, S16, S30 (7) | small team, personal | "It logs your Outlook emails on its own, and that is the part everyone forgets to do by hand." ([S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/)) · "I can't use a CRM that doesn't have bidirectional sync with my existing carddav" ([S6](https://lemmy.imagisphe.re/post/2311567)) |
| **Notes on conversations (light log)** | S1, S2, S4, S13, S20, S27, S30 (7) | all | "The interaction log is a by-product of the meeting notes you take anyway." ([S2](https://forum.obsidian.md/t/a-lightweight-build-it-yourself-crm-for-solopreneurs/116326)) · "I add interactions as a bullet point in my daily journal which avoids switching contexts." ([S4](https://forum.obsidian.md/t/crm-system-in-markdown-in-obsidian/15691)) |
| **Privacy** | S1, S6, S10, S16, S17, S25 (6) | personal, solo | "It can come of as obsessive, creepy and maybe even stalker-like." ([S1](https://forum.obsidian.md/t/making-and-maintaining-notes-on-friends-relationships/82918)) · "I do not want all of my contacts in my address book because there are personal ones, customers, clients, etc." ([S16](https://forum.obsidian.md/t/obsidian-people-contact-notes-w-shortcuts-based-sync-to-macos-contacts/107142)) |
| **Relationships between contacts (family, household, introduced by)** *(added)* | S2, S4, S5, S6, S20, S34 (6) | personal, networker, consultant | "The C in CRM for me is both parent and child." ([S4](https://forum.obsidian.md/t/crm-system-in-markdown-in-obsidian/15691)) · "being able to relate people/contacts in a CRM app to each other and defining their relationships" ([S34](https://community.fibery.io/t/anytype-interesting-app-concept-for-pkm-and-teamwork/2085/15)) |
| **Price per seat / price rises** | S7, S8, S19, S23, S24, S32 (6) | small team, freelancer | "Hubspot is now too expensive for small businesses" ([S23](https://community.hubspot.com/t/seat-based-pricing-model/119123), Feb 2026) · "Several CRMs are cheap for 2 seats and jump sharply at the tier where you unlock sequences or reporting" ([S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/)) |
| **Pipeline need** | S2, S7, S9, S25, S27, S32 (6; S32 says a pipeline is unwanted for personal use) | agency, small team, consultant | "We run our agency pipeline in Twenty and quick dated one-liners on a deal are the thing we reach for most." ([S27](https://github.com/twentyhq/twenty/discussions/20098)) · "It might not have all the bells and whistles of some of the more complex CRMs" ([S25](https://www.biggerpockets.com/forums/80/topics/1236731-which-crm-do-you-swear-by)) |
| **Dedupe / import pain** | S6, S9, S15, S26, S30, S32 (6) | personal, small team | "Manually adding contacts is a serious chore." ([S6](https://lemmy.imagisphe.re/post/2311567)) · "checking in 2025 and this basic but key feature is still missing" ([S26](https://github.com/monicahq/monica/issues/1687), on merging contacts) |
| **Data ownership / export** *(added)* | S6, S7, S15, S17, S25, S32 (6) | all | "I have been burned by software where it is easy to put in your data and hard or impossible to get out." ([S6](https://lemmy.imagisphe.re/post/2311567)) · "try exporting those records, including notes and tasks, before you pay." ([S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/)) |
| **AI features** | wanted: S1, S4 · wary or failed: S6, S31 (4) | personal, solo realtor | wanted: "I wish there was an AI plugin that auto organise things a bit." ([S1](https://forum.obsidian.md/t/making-and-maintaining-notes-on-friends-relationships/82918)) · failed: "It was not fast enough to use practically for actual work." ([S31](https://thepaperlessagent.com/blog/i-used-claude-to-build-a-personalized-crm-then-i-tried-using-it)) |
| **Team sharing / ownership** | S7, S8, S23, S24, S27 (5) | small team, agency | "Seeing all emails from all employees related to a single client" ([S8](https://www.ukbusinessforums.co.uk/threads/looking-for-a-crm.405584/)) · "Overnight 50% of my users lost the ability to update records" ([S23](https://community.hubspot.com/t/seat-based-pricing-model/119123)) |
| **Integration with project management / delivery** | S4, S7, S13, S14 (4) | agency, solo | "Any suggestions for CRM & Project Management in one?" ([S13](https://www.webdesignerforum.co.uk/topic/82293-crm-for-web-design-agency/)) · "very little mention of anything tied to delivery" ([S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/)) |
| **Stale data / graveyard** | S2, S7, S14, S26 (4; overlaps data entry) | small team, agency | "I'm not consistent at updating it like I should be." ([S14](https://www.localsearchforum.com/threads/what-kind-of-crm-task-management-do-you-use.48024/)) |
| **Mobile** | S6, S10, S29, S30 (4) | small team, personal | "Would be valuable to be able to add people and opportunities on the go." ([S29](https://github.com/twentyhq/twenty/discussions/6273)) · "Without mobile app many companies can't use this great CRM." ([S29](https://github.com/twentyhq/twenty/discussions/6273)) |
| **How we met / referral source** *(added)* | S2, S4, S20, S34 (4) | consultant, networker | "record details such as whos reference that person was" ([S20](https://discuss.logseq.com/t/contacts-network-and-organization/14815)) |
| **LinkedIn** | S4, S28, S30 (3) | sales, networker | "I tried Clay and made the mistake of linking my LinkedIn and it completely ruined any value" ([S30](https://talk.macpowerusers.com/t/my-personal-crm/37025)) · "Yes please, this would massively help with outreach type of business" ([S28](https://github.com/twentyhq/twenty/discussions/7429)) |
| **Messaging beyond email (WhatsApp)** *(added)* | S4, S9 (2) | small team, tutor | "Messages from WhatsApp are quite siloed." ([S4](https://forum.obsidian.md/t/crm-system-in-markdown-in-obsidian/15691)). "Whatsapp Business sync" is the top-voted Twenty idea (88 votes, [S9](https://github.com/twentyhq/twenty/discussions?discussions_q=sort%3Atop)) |
| **Client portal** | none (0) | n/a | No first-person evidence found tonight. |

**Wish-list signal from vote counts (S9, Twenty's top ideas tonight):** WhatsApp Business sync 88 votes · Send emails 49 · n8n/Windmill integrations 48 · Analytics and dashboard 41 · User permissions 41 · LinkedIn integration 40 · Mobile app 37 · Lead/HTML forms 31 · Quotes/invoices 30 · Sync IMAP 23 · Multiple pipelines 22 · Merge duplicates 21 · Quick log entries 16. Monica's most-reacted issues (S5) are dominated by address-book sync (CardDAV/CalDAV, Google Contacts, Nextcloud), relationships (relationship graphs, family tree, significant other, custom relationship types, suggested relationships) and merge contacts.

## 4. Why people abandon CRMs

Two different counts. **4.1 ranks pains**: what people say kills a CRM, often as advice to others or while still using the tool. **4.2 counts observed departures**: a first-person "I stopped / switched because". The departures come out roughly level, so this set does not prove which reason is the top real exit; it shows which pains people name most.

### 4.1 Most-cited pains (ranked by number of sources)

1. **Logging becomes a second job** (8 sources: S2, S3, S6, S7, S14, S17, S27, S31). "then you never log calls because it takes six clicks." ([S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/), oliverwilliams). Even an AI-built CRM was dropped for this reason: "I stopped using it anyway, and the reason has nothing to do with whether the AI was smart enough." ([S31](https://thepaperlessagent.com/blog/i-used-claude-to-build-a-personalized-crm-then-i-tried-using-it)).
2. **Too much tool for the job: built for big sales teams** (8: S6, S7, S8, S13, S22, S24, S25, S32). One Monica user left partly because the rewrite was "a fair bit more complex than I needed." ([S6](https://lemmy.imagisphe.re/post/2311567)).
3. **It doesn't reach where conversations happen** (7: S5, S6, S7, S8, S9, S16, S30): email, the phone's address book, WhatsApp. "they never connect to the actual Contacts app in your phone" ([S30](https://talk.macpowerusers.com/t/my-personal-crm/37025)).
4. **Cost, especially per-seat jumps and price rises** (6: S7, S8, S19, S23, S24, S32). "We will defintiely scale back our HubSpot account as a result." ([S23](https://community.hubspot.com/t/seat-based-pricing-model/119123), May 2025). Flat small-team pricing answers this, which is a Pricing v2 matter, not a module one.
5. **Import creates a duplicate mess on day one** (6: S6, S9, S15, S26, S30, S32). "In order to start using Monica to it's fullest potential you need the duplicates resolved." ([S26](https://github.com/monicahq/monica/issues/1687)).
6. **Fear of lock-in** (6: S6, S7, S15, S17, S25, S32). More a reason not to start than a reason to leave. "Before I commit to a new program I learn how to back it up, and how to export my data." ([S17](https://talk.macpowerusers.com/t/a-personal-crm-cant-find-a-good-solution/10519?page=4)).
7. **No mobile capture** (4: S6, S10, S29, S30). "the no mobile app is restrictive af..." ([S29](https://github.com/twentyhq/twenty/discussions/6273)).
8. **Reminders that don't reach you, or fail silently** (3: S6, S11, S18). "is it only as valuable as I am checking it often?" ([S6](https://lemmy.imagisphe.re/post/2311567)) · "Silent failiures. The worst kind of software-failiures." ([S11](https://www.biggerpockets.com/posts/7339642)).
9. **Stalled or buggy product** (2: S6, S15). "Originally I used Monica but development has stalled since quite a while" ([S6](https://lemmy.imagisphe.re/post/2311567)).
10. **Auto-import that floods the list with noise** (1: S30). The Clay + LinkedIn quote in §3.

### 4.2 Observed departures (first-person "I stopped / switched because")

| Reason given | Sources | What happened |
| --- | --- | --- |
| Price rise | S19, S23 | A photographer switched HoneyBook to Dubsado during a sale; HubSpot customers moved parts of their spend elsewhere or started looking |
| Product stalled, buggy or more complex than needed | S6, S15 | Monica users moved to Meerkat or Nametag ("a fair bit more complex than I needed", S6) |
| DIY upkeep | S3, S4 | One moved structured contact data from Obsidian to Airtable; one switched from an Obsidian build to a dedicated personal CRM after months |
| Logging too slow | S31 | A solo realtor stopped using an AI-built CRM because capture was too slow for real work |
| Sync or noise | S30 | Clay flooded by a LinkedIn connection; another tool "takes too long to synch" |
| Generic tools never stuck | S18 | Reminders, calendars and notes tried and dropped for keeping in touch |
| Reason not given | S8, S10 | Several tools tried and left (S8); lists, Excel and RelateIQ used "Off and on again" (S10) |

## 5. The wish list (asked for explicitly, done badly today)

| Wish | Who asked | Evidence |
| --- | --- | --- |
| Quick, dated one-line log entries with author, not a full note | agency, sales team | [S27](https://github.com/twentyhq/twenty/discussions/20098): today each update is "a lot of structure for a sentence"; "I have to manually enter the date, time, and user every single time." |
| A next step and date on every open contact; overdue items stay visible until acknowledged | small team, personal | [S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/), [S6](https://lemmy.imagisphe.re/post/2311567) (Meerkat keeps overdue reminders on the dashboard until acknowledged) |
| Keep-in-touch cadence per person, and "who haven't I talked to lately" | consultant, personal, ADHD | [S2](https://forum.obsidian.md/t/a-lightweight-build-it-yourself-crm-for-solopreneurs/116326), [S4](https://forum.obsidian.md/t/crm-system-in-markdown-in-obsidian/15691) ("to see who I haven't contacted recently"), [S31](https://thepaperlessagent.com/blog/i-used-claude-to-build-a-personalized-crm-then-i-tried-using-it) ("How often I intend to talk to someone.") |
| Merge duplicates | personal, small team | [S26](https://github.com/monicahq/monica/issues/1687) (open since 2018), [S9](https://github.com/twentyhq/twenty/discussions?discussions_q=sort%3Atop) (21 votes) |
| Two-way address-book sync, but only for a chosen subset of people and fields | personal + clients | [S6](https://lemmy.imagisphe.re/post/2311567), [S16](https://forum.obsidian.md/t/obsidian-people-contact-notes-w-shortcuts-based-sync-to-macos-contacts/107142) ("basically enough to identify callers, email senders, SMS senders etc. but not much more."), [S5](https://github.com/monicahq/monica/issues?q=is%3Aissue+sort%3Areactions-%2B1-desc) |
| Relationships between contacts: family, household, colleagues, "introduced by", custom types | personal, networker | [S5](https://github.com/monicahq/monica/issues?q=is%3Aissue+sort%3Areactions-%2B1-desc) (#357 relationship graphs, #193 family tree, #4689 custom relationship types), [S34](https://community.fibery.io/t/anytype-interesting-app-concept-for-pkm-and-teamwork/2085/15) |
| Tasks that reference a person, collected on that person's page | solo | [S4](https://forum.obsidian.md/t/crm-system-in-markdown-in-obsidian/15691) (Dataview query collecting open tasks that link to a contact; two-way Todoist sync wanted) |
| WhatsApp conversations next to the contact | small team | [S9](https://github.com/twentyhq/twenty/discussions?discussions_q=sort%3Atop) (88 votes), [S4](https://forum.obsidian.md/t/crm-system-in-markdown-in-obsidian/15691) |
| Import the LinkedIn profile you're looking at (not a full feed sync) | outreach, sales | [S28](https://github.com/twentyhq/twenty/discussions/7429) (Folk-style extension; one company held back because "ultimately it's against the TOS of LinkedIn.") |
| CRM and project management in one tool | agency | [S13](https://www.webdesignerforum.co.uk/topic/82293-crm-for-web-design-agency/), [S14](https://www.localsearchforum.com/threads/what-kind-of-crm-task-management-do-you-use.48024/) |
| Export that includes notes and tasks, not only names | small team, personal | [S7](https://www.ukbusinessforums.co.uk/threads/crm-recommendations-for-small-company.429943/), [S6](https://lemmy.imagisphe.re/post/2311567) (CSV and VCF export) |
| One-button date and time stamp in a contact's notes | solo | [S30](https://talk.macpowerusers.com/t/my-personal-crm/37025) |
| Mobile quick-add | field sales, personal | [S29](https://github.com/twentyhq/twenty/discussions/6273) (37 votes; a user built their own app) |
| Reminder alerts when something hasn't been done, and no silent failures | real estate | [S11](https://www.biggerpockets.com/posts/7339642) |

## 6. Implications for Moduo

1. **The contact's history should come from Moduo's links, not from typing.** The strongest signal in this set is that logging kills CRMs (§4.1). Users who stick with a system make the log a by-product of notes they already take (S2, S4). In Moduo, every Note, Mail thread, Calendar event, Task and Chat message linked to a person should show on that person's timeline automatically. That is the module's reason to exist.
2. **Add a one-line, dated, authored "log" entry on a contact or company, separate from Notes.** S27 shows an agency reaching for this above everything else, and a full Note per update is "a lot of structure for a sentence".
3. **"Next step + date" should be a Task linked to the contact, and overdue ones stay visible until done** (S7, S6, S11). Reuse Tasks; don't invent a second reminder system. Contacts with no next step should be easy to find.
4. **Keep-in-touch cadence and "last contacted" (computed from linked activity) serve both halves of the user base.** Consultants (S2), solo pros (S31), personal users (S4, S10) and ADHD users (S18) all ask for the same thing. Birthdays belong here too (S1, S6).
5. **A pipeline is optional and off the personal path.** Agencies and founders want a light deal view (S2, S7, S27); personal users call sales pipelines overkill (S32). Contacts must feel complete with no deals at all.
6. **No setup and few fields by default** (S7, from a disclosed vendor: "resist adding extra fields and automations until you actually miss them."; S22: "so simple that it needs no onboarding or training"). Custom fields can wait until someone misses them.
7. **Import has to dedupe on the way in, and merge has to exist on day one** (S26, S9, S6, S15). It's the first five minutes of the module, and it's where Monica users stalled for seven years.
8. **Sync with the phone's address book should be selective, not all-or-nothing** (S16, S6, S5, S30). People want caller ID for some contacts without dumping clients and friends into one list, and the reverse.
9. **Personal contacts are private by default inside a shared workspace.** Notes on people feel sensitive (S1: "It can come of as obsessive, creepy and maybe even stalker-like." and "So keep those notes as secure as possible."), and people keep personal and client contacts apart (S16, S32). Sharing a contact with the team should be a deliberate gesture.
10. **Relationships between contacts are a first-class need, not an extra**: family and household (S4, S6), "introduced by" and referral source (S2, S20, S34), works-at (S2). Monica's backlog shows this is what personal users ask for after sync (S5). One-gesture links between two people fit Moduo's spine.
11. **Export everything, including notes, log entries and linked tasks** (S6, S7, S17, S25). It's a trust signal before signup, not only an exit door.
12. **Messaging capture matters more than we'd guess.** WhatsApp is the top-voted idea in Twenty (S9) and shows up in a tutor's workflow (S4). For Moduo: Chat links are native; for external messengers, a "paste/forward into a contact's log" path and MCP tools are cheap first steps. A product call for Maciej, not a build item.
13. **AI should do the logging, through MCP, and must be fast and quiet.** People want AI to organise for them (S1, S4) but drop it when it's slow (S31) or floods the list (S30, auto-import from LinkedIn). That fits MCP-only: an assistant that writes log entries and next steps through Moduo's tools, nothing auto-imported without review.
14. **Agencies want sales and delivery in one place; Moduo already has both.** The client record should show open tasks and projects next to the conversation (S13, S14, S7). Evidence here is thin and old: validate with the first agency user before it drives the layout.
15. **Mobile is a real abandonment reason we won't fix in alpha** (S29, S6). Moduo is desktop-only (AGENTS.md out-of-scope), so name it as a known gap. MCP capture from a phone assistant is the cheapest bridge.

## 7. Unverified, from search snippets, or not opened

Nothing here is quoted or counted above.

- **r/ADHD thread "personal CRM contact management" (Aug 2024)**, id `1f2h5as`. It surfaced only as a third-party Reddit front-end result. Not opened. Canonical URL (not reachable tonight): `https://www.reddit.com/r/ADHD/comments/1f2h5as/`.
- **Reddit aggregators** (not opened, per the brief): [GummySearch CRM tool reviews from Reddit](https://gummysearch.com/tools/best-products/crm-tool/), [Discury "best CRM for small business reddit 2025"](https://discury.io/report/best-crm-for-small-business-reddit-2025) (the search summary said its sample is 8 posts, with complaints of complexity and cost), [The Stack Insiders "best CRM for agencies reddit"](https://www.thestackinsiders.com/blog/best-crm-for-agencies-reddit) (claims GoHighLevel is most recommended in agency subreddits; promotional).
- **BiggerPockets threads seen only in search summaries** ([828765](https://biggerpockets.com/forums/52/topics/828765-what-should-i-use-for-small-scale-crm), [620369](https://www.biggerpockets.com/forums/55/topics/620369-staying-organized-with-follow-ups-crm-software-suggestions), others). The summary paraphrased posters calling their spreadsheet a mess, forgetting follow-ups for lack of reminders, and switching tools around the third or fourth deal.
- **Pipedrive community, 2025 price rise.** The search summary reported small businesses objecting to a roughly £580 a year rise, one firm going from about £3,000 to £4,500 a year, and one removing 5 seats. The community URLs now redirect to a landing page, so none of this was verified.
- **Monica GitHub weekly digests** ([buttondown](https://buttondown.com/weekly-project-news/archive/weekly-github-report-for-monica-september-10-2025)), from the search summary only: requests for relative recurring dates (such as the third Monday of a month), for archiving reminders instead of deleting them after the event, for reminders on shared contacts to reach every sharer (today only the creator gets them), and for predicted relationships between contacts.
- **Obsidian plugins** (from the search summary): "Personal CRM" builds contact history from wikilinks in dated notes and tracks a reach-out cadence; "Relationship Radar" tracks cadence, birthdays and touchpoints; "Gmail CRM" merges Gmail and meeting history into people notes. These are close analogues of Moduo's link-derived timeline. Not verified.
- **Logseq "Advanced queries for use with CRM"** ([thread](https://discuss.logseq.com/t/advanced-queries-for-use-with-crm/14379)): per-person contact interval and last-contacted queries. Search summary only.
- **Lemmy follow-ups on Meerkat and Nametag** (providence.root.sx, campfyre, yall.theatl.social, lemmy.amethyst.name). Not opened.
- **Blocked tonight:** [MetaFilter "Recommend a personal CRM tool"](https://ask.metafilter.com/307716/Recommend-a-personal-CRM-tool) (403), [Ask a Manager on networking](https://askamanager.org/2024/11/how-do-i-network-without-being-too-transactional.html) (403), [HubSpot "Whatsapp Integration - NOT API"](https://community.hubspot.com/t5/CRM/Whatsapp-Integration-NOT-API/m-p/1154167) (403), Stack Exchange freelancing and softwarerecs (unable to fetch).
- **Not opened, possibly useful:** [Prototyping a Personal CRM: Lessons Learned](https://ellemorrill.substack.com/p/prototyping-a-personal-crm-lessons-learned-so-far) (the search summary says the author stopped logging for two weeks); ["personal life CRM breaks at 500 contacts"](https://aside-theta.vercel.app/blog/personal-life-crm-breaks-at-500-contacts) (vendor-ish blog; claims manual logging breaks first).
- **Jeff Bullas forum, ["How can I use AI to create a simple personal CRM"](https://www.jeffbullas.com/thread/how-can-i-use-ai-to-create-a-simple-personal-crm-for-contacts-and-follow-ups)** (Oct 2025): fetched, but the replies read as AI-written and the posters carry persona names, so the whole thread was dropped. It asked for a private, low-upkeep personal CRM with regular follow-ups.
- **UK Business Forums 2010–2011 threads** surfaced in search; not used (too old).
