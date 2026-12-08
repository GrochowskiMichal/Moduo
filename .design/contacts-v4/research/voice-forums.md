# Voice of users: forums and review sites (HN, Product Hunt, Indie Hackers, G2/Capterra/TrustRadius, App Store)

> Research lane for the Contacts v4 re-plan. Collected overnight on 2026-12-08. Reddit is covered by a sibling lane and isn't repeated here.
> Every quote in §2–§6 is verbatim from a page fetched tonight, with its link. Quotes are under 25 words. Quotes marked ✓ were checked again with a second word-for-word fetch.
> Dates: an exact date where the page showed one. Otherwise the page's "N months ago" is converted from 2026-12-08 and marked `~`. Anything before 2024 is marked **[pre-2024]**.

## 1. Method

**Tools:** WebSearch found the threads and listings; WebFetch read each page. The fetch tool returns excerpts of about 125 characters. Anything it labelled as its own paraphrase is not quoted here.

**Sources read successfully (count by site):**

| Site | Read | Detail |
| --- | --- | --- |
| Hacker News | **27 threads** (28 pages) | 23 from 2024–2026, 4 [pre-2024] builder threads (Dex 2019, Monica 2020, Nat 2022, Twenty 2023). Codes H1–H27 in Appendix B. |
| Product Hunt | **11 sources** (13 pages) | Reviews: folk, Attio, Mesh (ex-Clay), Dex, Twenty, Clay.com, Macro. Launch threads: Macro (3 pages), Lightfield, and a Clay discussion thread. Codes P1–P11. |
| App Store (US) | **10 listings** | Dex, Mesh/Clay, Covve, Cardhop, Macro, Pipedrive, Copper, HubSpot, Capsule, Attio. Codes A1–A10. |
| Indie Hackers | **0** | Blocked (HTTP 403 on all 4 posts tried). |
| G2 | **0** | Blocked (HTTP 403). |
| Capterra | **0** | Blocked (HTTP 403). |
| TrustRadius | **0** | Blocked (HTTP 403). |

**Blocked, empty or wrong product (not retried, no mirrors or caches used):**
- G2 `g2.com/products/folk/reviews`, Capterra `capterra.com/p/192563/folk/reviews/` and TrustRadius `trustradius.com/products/attio/reviews` all returned 403. I didn't cite search-engine snippets of those sites, because that would be a workaround.
- Indie Hackers returned 403 on 4 posts: "Have you paid for a personal CRM app", "I built for one user. Myself.", "Why I Built Skunk CRM" and "I built a dead-simple CRM for solo salespeople". Their search snippets are in §7.
- Product Hunt pages that held nothing usable:
  - `products/folk`: empty; the real listing is `folk-2`.
  - `products/dex-2`: a Notion-sharing tool, not the CRM.
  - `products/twenty-2` and `products/twenty`: a game and a maps app, not the CRM.
  - `products/lightfield/reviews`: no reviews yet.
  - `products/capsule-crm/reviews`: no reviews yet.
  - `products/day-ai`: 404.
- App Store UpHabit reviews: 404.
- Day.ai: no user reactions found on HN, Product Hunt or the App Store. The only reviews that surfaced were written by competitors (folk.app, lightfield.app, coffee.ai), so none are used.

**How to read the evidence:**
- **Age.** Most of the Product Hunt reviews for folk, Attio and Mesh are 2–4 years old. Cardhop, Copper and Covve App Store reviews are 2017–2023. All of these are marked.
- **Launch threads skew positive.** Launch-day comments on Product Hunt (Macro, Lightfield) are often solicited, so treat the praise there as weak signal.
- **The 2024–2026 weight sits elsewhere.** Most of it comes from HN, the Macro and Lightfield launch threads, and App Store reviews of Dex, Mesh, Attio, HubSpot and Pipedrive.

## 2. Per product

Top praises and complaints, up to three each. Where fewer than three surfaced tonight, the entry says so.

> **Bias to keep in mind:** G2, Capterra and TrustRadius were blocked. For HubSpot, Pipedrive, Capsule and Copper, and for most of Attio's complaints, the only review source is the **App Store**, which reviews the phone app. Their complaint lists therefore lean towards mobile problems, and they shouldn't be read as verdicts on the desktop or web product.

### Attio
_Product Hunt 5.0 from 52 reviews ([P2](https://www.producthunt.com/products/attio/reviews)). App Store 3.5 from 30 ratings ([A10](https://apps.apple.com/us/app/attio/id1511545395?see-all=reviews))._

- **Praise**
  1. "it's the first CRM product I've used to be just good software" (georgespencer, 2024-06-12, [HN](https://news.ycombinator.com/item?id=40648082))
  2. "We love how polished the design is and how flexible it is, without the heavy setup of the big CRMs." (Markus Palm, ~2026-12, [PH](https://www.producthunt.com/products/attio/reviews))
  3. "Attio is the first one that didn't feel like a chore to open every day." (Ovesh Dhanga, ~2026-09, [PH](https://www.producthunt.com/products/attio/reviews)). Also "handy shortcuts" (Ian A, ~2023).
- **Complaints**
  1. Of the 10 visible App Store reviews, 4 are about iPad and 2 more about the mobile app in general:
     - "mobile app is seriously buggy and lacking basic design patterns." (xxyjoel, Jul 14, year not shown, [A10](https://apps.apple.com/us/app/attio/id1511545395?see-all=reviews))
     - "The app is terrible on the iPad, which is a main form of note taking and CRM tasking in our company." (2025-12-29)
  2. Wrong fit for solo founders: "Attio and most CRM are built for teams with sales pipeline, not a solo founder trying to find PMF." ✓ (trcf23, ~2026-04, [HN](https://news.ycombinator.com/item?id=47380295))
  3. Data goes stale: "Getting notified when a contact changes roles or a company raises would save a manual check-in." (Ovesh Dhanga, ~2026-09, [PH](https://www.producthunt.com/products/attio/reviews))

### folk
_Product Hunt 4.8 from 81 reviews ([P1](https://www.producthunt.com/products/folk-2/reviews)). G2 and Capterra blocked. No folk-specific HN discussion found for 2024–2026: [H5](https://news.ycombinator.com/item?id=45345880) only mentions it in passing ("These are the new kids in the block, no?")._

- **Praise**
  1. "it's an incredibly thoughtful CRM that (and I can't stress this enough) doesn't become a chore" (Jack O'Regan Kenny, ~2023) [pre-2024]
  2. "it doesn't overwhelm you with unnecessary features" (Faisal Karkoh, ~2025)
  3. "Better and faster than HubSpot on everything for solo individuals like me" (Matteo Luigiodaro, ~2024)
- **Complaints**
  1. "there's no auto "last modification date" and "create date" fields." (Matteo Luigiodaro, ~2024; Melvin raised the same point)
  2. "the only integration I feel it may be missing is WhatsApp" (~2023) [pre-2024]
  3. No third complaint was visible.

### Twenty (open source)
_Product Hunt 4.6 from 11 reviews ([P9](https://www.producthunt.com/products/twenty-crm/reviews)). Three of the visible reviewers are linked to Upstream, a company built on Twenty._

- **Praise**
  1. "It was extremely easy to set up, the customization is very promising" (sseagull, 2024-06, [HN](https://news.ycombinator.com/item?id=40648082))
  2. "empowering builders to tailor their CRM rather than bending to vendor lock-in." (Dana H, ~2025, [PH](https://www.producthunt.com/products/twenty-crm/reviews))
  3. "Twenty has been the first CRM I don't feel like I'm constantly fighting against to make my company fit in there." (Louis Lecat, ~2026-06, Upstream-linked)
- **Complaints**
  1. "Everyone has the same access to all the data!" (samanator, 2024-06, [HN](https://news.ycombinator.com/item?id=40648082))
  2. "Their platform is incomplete and their customer support takes DAYS to respond." (Meysam Azad, ~2025, [PH](https://www.producthunt.com/products/twenty-crm/reviews))
  3. Self-hosting and licensing:
     - "the learning curve of self-hosting" and "lack of offline mode." (Dana H, ~2025)
     - "And, this is an open core project as well." (kosolam, 2025-11-09, [HN](https://news.ycombinator.com/item?id=45856248))

### Mesh (formerly Clay, clay.earth, the personal CRM)
_Product Hunt 4.2 from 29 reviews ([P3](https://www.producthunt.com/products/clay/reviews)). App Store 4.4 from 770 ratings ([A2](https://apps.apple.com/us/app/1463073824?see-all=reviews&platform=iphone))._

- **Praise**
  1. "It's basically your address book but on steroids." (kstrauser, 2025-06-12, [HN](https://news.ycombinator.com/item?id=44260409))
  2. "Reconnect cadence is flexible and very useful" (Olivia, ~2024, [PH](https://www.producthunt.com/products/clay/reviews))
  3. "The UI is clean, and the features feel intuitive and well-thought-out." (Iroshan De zilva, ~2025)
- **Complaints**
  1. Duplicates and merging:
     - "UI is brutal, duplicates will drive you insane" (Seth Campbell, ~2024)
     - "U.S. country codes create duplicate contacts" (2024-03-03, [A2](https://apps.apple.com/us/app/1463073824?see-all=reviews&platform=iphone))
     - "The missing killer feature, and it's a big one, is merge recommendations." (~2023)
  2. Data loss:
     - "All of my work was gone." (2024-10-03, A2)
     - "iMessage import failed and cannot be redone." (2024-03-23, A2)
  3. Privacy:
     - "it asked for access to everything including my personal Gmail which felt really intrusive" (Tejasvi Ravi, ~2025, P3)
     - "I asked them to take down a copy of my former LinkedIn profile that they scraped while I still had one." (pavel_lishin, 2025-06-12, [HN](https://news.ycombinator.com/item?id=44260409))
- **Also**
  - Team sharing: "I wish there were a little more flexibility around sharing notes about each contact with my team" (Max Porterkhamsy, ~2024).
  - Overkill: "Honestly, it's the sort of thing 95% of whose value I can get by setting up a spreadsheet" (pavel_lishin, 2025-06-12).

### Clay.com (a different product: sales enrichment)
_Product Hunt 4.8 from 40 reviews ([P11](https://www.producthunt.com/products/clay-6/reviews))._

- **Praise:** "The enrichment quality is strong, and the waterfall approach is probably the biggest advantage." (Ovesh Dhanga, ~2026-08). Only one recent praise is relevant to contacts.
- **Complaints**
  1. "The UI can feel complicated, especially when you're starting out." (Ovesh Dhanga, ~2026-08)
  2. "I'd also like clearer visibility into credit usage before running larger workflows." (same review)
  3. "I always have very little control over how much would it cost" (Manish Choudhary, ~2024, [PH thread](https://www.producthunt.com/p/clay-6/has-anyone-tried-clay-for-managing-relationships-and-networking))

### Dex (personal CRM)
_App Store 4.4 from 270 ratings ([A1](https://apps.apple.com/us/app/dex-rolodex-and-personal-crm/id1472132715?see-all=reviews)). Product Hunt 5.0 from 5 reviews, 3 visible, all ~2023 ([P4](https://www.producthunt.com/products/dex))._

- **Praise**
  1. "it automatically tracks every time I message people on WhatsApp or LinkedIn" (Emee Ess, 2025-01-30, A1)
  2. "it's fun to check off all my birthday and Keep In Touch reminders every day." (same review)
  3. "I no longer have to worry that a contact might 'slip through the cracks'" (pete mackintosh, ~2023, P4) [pre-2024]
- **Complaints**
  1. Slow:
     - "I've tried Dex[1] for about a year+ but found it slow." ✓ (Brajeshwar, 2024-10-21, [HN](https://news.ycombinator.com/item?id=41885689))
     - "it's so slow." (2023-11-23, A1)
  2. Sync breaks:
     - "I couldn't sync with LinkedIn either in the app or the website" (2024-11-08, A1)
     - "the mobile app is required to set up some of the sync integrations" (2025-03-01, A1)
  3. Bloat and price:
     - "they then add auxiliary features that are worthless and complicate things" (2023-02-04)
     - "For $13 a month, it's my most expensive app" (2023-11-23)
     - "Their work seems to have slowed and stalled" ✓ (Brajeshwar, 2024-10-21)

### Monica (open-source personal CRM)
- **Praise:** "this little piece of software made all the difference re keeping up with people." (tomgs, [HN 2020](https://news.ycombinator.com/item?id=25270001)) [pre-2024]. No other clear praise was found.
- **Complaints**
  1. Entry friction: "it was too slow to add information, too much friction." (mszcz, 2020) [pre-2024]
  2. Sync:
     - "I also tried Monica,[2] but she do not know how to keep things in sync." ✓ (Brajeshwar, 2024-10-21, [HN](https://news.ycombinator.com/item?id=41885689))
     - "not being able to sync (two-way) with something as basic as Google Contacts is a dealbreaker imo." (scrollaway, 2020)
  3. It narrows to birthdays, and self-hosting decays:
     - "it ended up being more of a gift and birthdays-focused notes app for me" ✓ (tensorfloww, 2024-10-21)
     - "I was never able to successfully upgrade it" (zwayhowder, 2020)

### HubSpot
_App Store 4.7 from 16K ratings ([A8](https://apps.apple.com/us/app/hubspot/id1107711722?see-all=reviews))._

- **Praise**
  1. "everything just works and fits in well together." (carlsborg, 2024-04-05, [HN](https://news.ycombinator.com/item?id=39944285))
  2. "The CRM is easy to use, you can sync it with your email account" (2020-07-06, A8) [pre-2024]
  3. "Their free to pay for more features model helps me to scale my business as I grow." (2021-08-05) [pre-2024]
- **Complaints**
  1. Seat minimum: "they only do a 5 user minium at the next tier and I cannot justify paying for three unused user licences." (Dicey84, 2024-04-07, [HN](https://news.ycombinator.com/item?id=39944285))
  2. Billing: "HubSpot continued to charge me for three months after my initial request to cancel." (2024-07-08, A8)
  3. Mobile gaps and noise [pre-2024]:
     - "every platform I use has full functionality from my phone except for HubSpot." (2022-06-13)
     - "the app will send me a notification every 2 seconds that the email was opened" (2018)

### Pipedrive
_App Store 3.8 from 679 ratings ([A6](https://apps.apple.com/us/app/crm-pipedrive/id921456160?see-all=reviews))._

- **Praise**
  1. "The thing I like about it the most is the simplicity of using it." (Jan 4, year not shown)
  2. "it has completely organized my business." (2023-08-17) [pre-2024]
  3. "PipeDrive in general is beyond user friendly." (2018) [pre-2024]
- **Complaints**
  1. "simultaneously lightweight and no-frills whilst impossibly slow and antiquated." (georgespencer, 2024-06-12, [HN](https://news.ycombinator.com/item?id=40662606))
  2. "Even if you deactivate a user under settings, you’re still billed for that seat." (May 12, year not shown, A6)
  3. Not listening:
     - "They completely ignore any and all complaints and request by the user community." (2024-01-26)
     - "Pipedrive refused to issue a refund." (2025-09-15)

### Capsule
_App Store 4.5 from 45 ratings ([A9](https://apps.apple.com/us/app/capsule-crm/id660292932?see-all=reviews)). Product Hunt has no reviews._

- **Praise** [pre-2024]
  1. "Capsule has all the info you need to track everything you need without being overly complex!" (2018)
  2. "Very simple and easy to use, yet really nice functionality and customization features." (2022)
  3. "I still love it as much as when we started with it." (2019)
- **Complaints**
  1. "I tried to unsubscribe from all there unsolicited task reminders and summaries it is sending me." (2025-03-29)
  2. "This is such a great app, but there needs to be push notifications for tasks." (2024-09-23)
  3. On tablets: "the UI was clearly not configured for this." (2019) [pre-2024]

### Copper [all pre-2024]
_App Store 4.7 from 446 ratings ([A7](https://apps.apple.com/us/app/copper-crm/id941438829?see-all=reviews))._

- **Praise**
  1. "the clearest and easiest to use CRM I have ever seen." (2017)
  2. "makes it really easy to add contact" from email (2018)
  3. "seamless integration with G Suite" (2018)
- **Complaints**
  1. "We have to purchase upgrade for entire team." (2018)
  2. The contact-capture feature is "unreliable" (2019).
  3. Google Contacts sync needs "a third-party synchronization software." (2018)

### Covve [all pre-2024]
_App Store 4.5 from 627 ratings ([A3](https://apps.apple.com/us/app/covve-crm-manage-your-contacts/id958935377?see-all=reviews))._

- **Praise**
  1. "makes staying in touch a realistic habit" (2022)
  2. "Covve is now a critical component of my daily routine" (2021)
  3. No third praise was visible.
- **Complaints**
  1. "every time that the app syncs with my contacts it will create triplicates (or even 4-5 duplicates) of half the contacts." (2023)
  2. "it completely scrambled my existing list of more than 8,000 contacts, wiping out all labels" (2023)
  3. "the app takes so long to open - literally nearly 15 seconds" (2019)

### Cardhop
_App Store 4.4 from 1.1K ratings ([A4](https://apps.apple.com/us/app/cardhop-contacts/id1448744070?see-all=reviews)). Mostly [pre-2024]._

- **Praise**
  1. "used the natural language parser to add birthdays to contacts and fell in love" (2019)
  2. "CardHop is an excellent app for those wanting to stay in touch with friends and family" (2020)
  3. "miles ahead of the stock contacts app" (2020)
- **Complaints**
  1. "I don’t need to see (the same) animated cake for every birthday notification" (Sep, year not shown)
  2. "I have to tap and hold on each contact, choose group then select that group." (2019)
  3. "if you have multiple numbers (home, work, mobile), it gets awkward." (2019)

### Lightfield (AI-native CRM, Product Hunt launch 2026-03-18)
_Product Hunt shows no rating and one review ([P8](https://www.producthunt.com/products/lightfield)). These are launch-thread comments with no date shown on the page, and they skew positive._

- **Praise**
  1. "I have been absolutely blown away by Lightfield, and it is now one of my core tools." (Zack Fediay)
  2. "Lightfield automatically captures a complete picture of what our prospects and leads are looking for." (Tyler Postle, review)
- **The pain it is bought for**
  - "Every CRM I've tried has the same failure mode: it's only as good as what people remember to put into it" (Joao Seabra)
  - "a field based crm cannot see what was promised." (Rabnoor Singh)
- **Complaints and doubts**
  1. "Your calendar doesn't work at all for scheduling a demo." (Stan Barrett)
  2. "Can you collaborate with other members of the team?" (Harry Zhang)
  3. "Does it replace tools like HubSpot or Klaviyo?" (Bart van de Kooij)

### Macro
See §5.

### Day.ai, UpHabit
- **Day.ai:** no user voice found on the allowed sources (see §1).
- **UpHabit:** the reviews page returned 404, so it isn't covered.

## 3. Cross-cutting themes

The count is the number of **distinct sources** (thread, listing or review page) where the theme appears. The source codes are in Appendix B. Themes from the brief come first, then extra themes the evidence surfaced.

- **†** marks a source where the theme comes only from the founder's or author's own post, with no independent user comment on it. The **users** figure in each row leaves those out.
- **App Store sources (A1–A10) review phone apps**, which inflates the mobile row and any theme that leans on them.

| # | Theme | Count | Sources | Representative quote |
| --- | --- | --- | --- | --- |
| 1 | **Data entry burden** | 9 (users 8) | H1, H12, H14, H15, H16, H24†, P1, P2, P8 | "data entry was too hard/complicated." ✓ (rodolphoarruda, [H12](https://news.ycombinator.com/item?id=20699923)) [pre-2024]. "Every CRM I've tried has the same failure mode: it's only as good as what people remember to put into it" ([P8](https://www.producthunt.com/products/lightfield)) |
| 2 | Stale data | 2 | P2, H2 | "Getting notified when a contact changes roles or a company raises would save a manual check-in." ([P2](https://www.producthunt.com/products/attio/reviews)). Contrary view: "People don't change their identities often enough for me to want to automate synchronization across the various apps." ([H2](https://news.ycombinator.com/item?id=41885689)) |
| 3 | **Complexity / overkill** | 13 (users 12) | H3, H7, H11, H13, H15, H20†, H25, P1, P2, P11, A1, A2, A9 | "They need a CRM. Not a Platform-that-is-also-a-CRM." ([H3](https://news.ycombinator.com/item?id=40648082)) |
| 4 | Per-seat pricing | 5 | H3, H25, H27, A6, A7 | "Would love a product like this that offered pricing on a concurrent user basis or similar." ([H3](https://news.ycombinator.com/item?id=40648082)). Separately, 3 sources (H16, A1, P3) say personal CRMs cost too much: "I can't see ever paying $144/yr to remember to text my mom." ([H16](https://news.ycombinator.com/item?id=30836418)) [pre-2024] |
| 5 | **Auto-capture from email/calendar/messages** | 9 (users 8) | H12, H15, H16, H24†, P3, P8, A1, A7, A8 | "Automation is definitely an area I've thought a lot about -- it's the most common feature request by far." ✓ (Dex founder, [H12](https://news.ycombinator.com/item?id=20699923)) [pre-2024]. 2025: "it automatically tracks every time I message people on WhatsApp or LinkedIn" ([A1](https://apps.apple.com/us/app/dex-rolodex-and-personal-crm/id1472132715?see-all=reviews)) |
| 6 | Enrichment accuracy | 4 (2 on accuracy itself) | P11, P3, H11, P2 | "The enrichment quality is strong" (P11) vs "what's really delivered is not, guess this is the case due to the limitation on all the data sources" (P3, ~2024). Small and personal users barely ask for enrichment, and the one strong HN reaction is about scraping (H11). |
| 7 | **Privacy** | 12 (users 11) | H2, H6, H10, H11, H12, H14, H16, H17†, P3, P6, A2, A3 | "I’m unwilling to give information about my relationship with friends and family to an entity that I do not own and host." ✓ ([H6](https://news.ycombinator.com/item?id=44087892)) |
| 8 | AI wanted vs distrusted | 9 (users 7) | Wanted: P8, P6, A5, P3, H24†, H23†. Distrusted: P3, H10, H22, H4, P6 | Wanted: "Asked it to pull up last week's client thread and got the email, doc, and follow up tasks in one view." ([P6](https://www.producthunt.com/p/macro-workspace/macro-7?page=2)). Distrusted: "Ambiguous AI features: maybe I'm not the target audience for this" ([P3](https://www.producthunt.com/products/clay/reviews)) |
| 9 | Keyboard / speed | keyboard 2, speed 9 | Keyboard: P2, H15. Speed: H2, H3, H15, P1, P3, P5, A1, A3, A10 | "Hotkeys would also be really nice at some point as you develop the app." ([H15](https://news.ycombinator.com/item?id=39755927)). Speed: "impossibly slow and antiquated" ([H3](https://news.ycombinator.com/item?id=40662606)) |
| 10 | Mobile | 6 (5 are App Store reviews of phone apps) | A1, A6, A8, A9, A10, P3 | "The web version of this application is outstanding." / "However, the mobile app is lacking." ([A10](https://apps.apple.com/us/app/attio/id1511545395?see-all=reviews)) |
| 11 | Integrations with project tools | 1 (4 for "all in one place") | P6 (H1, A5, A8 for one place) | "pulls my chaotic slack, gmail, and notion stuff into one place without me copy-pasting between tabs" ([P6](https://www.producthunt.com/p/macro-workspace/macro-7?page=2)). No source asks for a CRM↔task-tool integration by name. |
| 12 | Team sharing / permissions | 4 | H3, P3, P6, P8 | "Everyone has the same access to all the data!" ([H3](https://news.ycombinator.com/item?id=40648082)) |
| 13 | **Import / dedupe / sync** | 9 | H2, H12, H14, P3, A1, A2, A3, A4, A7 | "I tried Marissa Mayer's Sunshine contacts and it nuked my phone's contacts." ✓ ([H2](https://news.ycombinator.com/item?id=41885689)) |
| 14 | Relationship intelligence | 5 | H12, H16, P2, P3, P8 | "I'm looking for an easy way to see who I haven't contacted for a while" ([H16](https://news.ycombinator.com/item?id=30836418)) [pre-2024]. "a field based crm cannot see what was promised." ([P8](https://www.producthunt.com/products/lightfield)) |
| 15 | Custom objects vs simplicity | 6 | H3, H13, H15, P1, P2, P9 | "If you don't ship with a programming layer you're DOA." vs "Any user being able to alter the data model is just a fundamental design flaw." (both [H3](https://news.ycombinator.com/item?id=40648082)) |
| 16 | Open source / self-hosting | 8 user voices (+7 founder pitches) | Users: H2, H3, H6, H13, H14, H19, P6, P9. Founders: H4, H8, H17, H20, H21, H22, H23 | "Open source is a smart trust move for a workspace that wants to hold email, docs, tasks, calls, and CRM" ([P6](https://www.producthunt.com/p/macro-workspace/macro-7?page=2)). But: "Dependencies break, packages are abandoned, or the whole project gets abandoned." ([H14](https://news.ycombinator.com/item?id=25270001)) [pre-2024] |
| 17 | _Extra:_ **keep-in-touch cadence / reminders** | 10 (users 9) | H1, H6, H12, H16, H18†, P3, P4, A1, A3, A4 | "Friends, best friends, and family have different cadences that this will generate tickets to remind you to message them." (founder, [H6](https://news.ycombinator.com/item?id=44087892)) |
| 18 | _Extra:_ stigma of "CRM for friends" | 4 | H6, H12, H14, H16 | "If you're emailing me because your CRM told you to do so, you're not my friend." ([H6](https://news.ycombinator.com/item?id=44087892)). "CRM seems designed principally as a sales tool and I don't want to sell or be sold to." ([H14](https://news.ycombinator.com/item?id=25270001)) |
| 19 | _Extra:_ **notes + @mentions + backlinks as the DIY CRM** | 5 | H1, H2, H4, H9, H14 | "with inline tagging for example "@john doe" it creates a note for John Doe," / "view the backlinks when we interacted." ✓ (mikebos, [H1](https://news.ycombinator.com/item?id=41518100)) |
| 20 | _Extra:_ the spreadsheet is the real competitor | 6 (users 5) | H1, H2, H4†, H6, H7, H11 | "99% have their pipeline, companies, contacts in excel, or something else that doesn't scale." (founder, [H4](https://news.ycombinator.com/item?id=50609708)) |
| 21 | _Extra:_ vendor longevity / data ownership | 6 | H2, H6, H11, H13, H14, A2 | "makes it feel like a weekend project that could be turned off any second." ([H6](https://news.ycombinator.com/item?id=44087892)) |
| 22 | _Extra:_ notification noise | 3 | A4, A8, A9 | "I tried to unsubscribe from all there unsolicited task reminders and summaries it is sending me." ([A9](https://apps.apple.com/us/app/capsule-crm/id660292932?see-all=reviews)) |

**Reading the counts:**
- Counting user voices only, the loudest themes are complexity (12), privacy (11), then cadence and import/dedupe (9 each), then data entry and auto-capture (8 each).
- Keyboard, project-tool integrations and stale data each have only one or two sources. Treat them as unproven, not as absent needs.

## 4. What builders learned

The founders' own words, from the launch and Show HN threads.

- **Dex** (Launch HN, 2019-08-14, [H12](https://news.ycombinator.com/item?id=20699923)) [pre-2024]
  - Users asked for automation above everything else: "it's the most common feature request by far." ✓
  - The founder conceded the onboarding problem: "we know that our onboarding experience isn't perfect".
  - A user asked: "Let me use the app before dumping all my data into it."
  - The founder justified the paid model: "Since data is meant to be private and never shared, we're following a subscription model."
  - An enterprise CRM veteran in the thread: "CRM data entry should always be incremental/progressive, very granular," ✓
  - Five years later Dex is called slow and stalled (H2, 2024).
- **Nat.app** (Show HN, 2022-03-29, [H16](https://news.ycombinator.com/item?id=30836418)) [pre-2024]
  - The founder's diagnosis: "The main reason for this in my opinion is that the personal CRM business is a bad business." Also: "only very few people are willing to pay and put in the effort (aka. reaching back out to people)".
  - On capture: "we are able to capture 80% of their social interactions with Google's APIs."
  - Users pushed back on trust: "Can you tell me more why should I believe you to give you access to my inbox?" The founder answered: "you'll obviously have to trust us."
  - The founder on the personal/work split: "The line between business and personal is very thin in my opionion."
- **Twenty** (Launch HN, 2023-07-19, [H13](https://news.ycombinator.com/item?id=36791434)) [pre-2024]
  - Their bet: "we focused on providing a great user experience on the basics, instead of spreading ourselves thin".
  - They learned the buyer is not the user: "Since the CRM buyer is often the Head of Sales, we'll have to be smart to sell them the more restrictive path!"
  - Commenters pulled in two directions. For more power: "focus on power and ease of customization". Against: "It's probably too customizable."
  - A solo consultant asked: "Make a local install please I'm begging you."
  - By 2024 the complaint was permissions (H3). By 2025 it was "open core" (H19).
- **Okapi** (Launch HN, 2024-03-19, [H15](https://news.ycombinator.com/item?id=39755927))
  - Their bet: "keeping the flexibility of SObjects, and then tacking on modern UX".
  - Their honest constraints: "There are no mandatory built-in objects, and no enrichments/automations/etc that you can't disable." / "we do initial setup on behalf of our customers." / "we neither offer self-service onboarding nor a free tier."
  - Users asked for something simpler and cheaper: "Those small teams/companies basically want a simple Hubspot, not salesforce".
- **Monica users** (HN, 2020, [H14](https://news.ycombinator.com/item?id=25270001)) [pre-2024]
  - Why they stopped:
    - "it was too slow to add information, too much friction."
    - "As I grew older I used it less and less and ended up retiring it."
    - Self-hosted upgrades failed.
  - What lasted: plain notes ("my PRM is an iOS Notes folder called People") and habits. "The way to keep in touch with people is to consistently keep in touch and write down their information."
- **BetterFriend** (Show HN, 2025-05-25, [H6](https://news.ycombinator.com/item?id=44087892))
  - Cadence tiers per relationship ("Friends, best friends, and family have different cadences").
  - A user with a small network: "For me, I only track about 45 people and my system works just fine."
  - Privacy and self-hosting were the blockers (zvr, not_your_mentat).
- **Newer builders, 2026** (AI and plain files)
  - **Hermit** ([H4](https://news.ycombinator.com/item?id=50609708), ~2026-11) keeps data "in Markdown files in git" with MCP access. A commenter asked: "how does Hermit handle two agents editing the same deal file?"
  - **CRM-CLI** ([H23](https://news.ycombinator.com/item?id=47292114), ~2026-03): "The summary field on contacts acts as a living dossier that Claude maintains."
  - **Relaticle** ([H22](https://news.ycombinator.com/item?id=50600315), ~2026-11) shows a plan with "one approve button" in-app. Over MCP "the writes just land right away". Every MCP change "gets labelled as being made by an mcp agent". The founder is still "undecided whether or not I want to have an approval step for mcp writes."
  - **customermates** ([H20](https://news.ycombinator.com/item?id=47573305), ~2026-04): "keep the CRM as a simple system of record, while integrations, automation tools... and AI agents handle the customization".
  - **An iPhone-Contacts personal CRM** ([H9](https://news.ycombinator.com/item?id=49142119), ~2026-08) stores interactions "»very raw« in the notes field". Its founder asked whether people prefer "extending native apps over adopting entirely new tools."
  - **Pump Up** ([H26](https://news.ycombinator.com/item?id=50733032), ~2026-12): "We built our own custom CRM on our tables, forms, integrations, and agents". The page says this replaced Attio but gives no reason.
  - Pattern: 2026 builders treat the CRM as a thin record that agents write to. The open questions they raise are approval of agent writes and concurrent edits.
- **Indie Hackers:** blocked. The search snippets about builder lessons are in §7 and not relied on.

## 5. Macro

These are the highlights. The full list of every reaction found tonight (Show HN, the Product Hunt launch thread's 3 pages, Product Hunt reviews and the App Store) is in the table at the end of this section.

**Footprint**
- Show HN, ~2026-07 ([H8](https://news.ycombinator.com/item?id=48546561)): 8 points, 1 comment.
- Product Hunt launch, 2026-07-02: #5 of the day, 1K followers ([P7](https://www.producthunt.com/products/macro-workspace)).
- Product Hunt reviews: 4.5 from 4 ([P5](https://www.producthunt.com/products/macro-workspace/reviews)). **All four are about PDF work**, including the one from ~2026-07. None reviews the workspace's email, chat or CRM.
- App Store: 4.4 from 16 ratings ([A5](https://apps.apple.com/us/app/macro-app/id6743133649)). The listing describes email, messaging, notes, tasks, PDF, diagrams, files and code, and **doesn't mention CRM**.

**CRM specifically: no public user verdict on Macro's CRM was found on these sources.**
- The founder's Show HN said: "We're currently working on CRM, Pull Requests / GH integration" ([H8](https://news.ycombinator.com/item?id=48546561)).
- The only CRM remark in the launch thread is a wish, not a review, from a solo user: "To date I haven't found a reasonable CRM (to the point that even hubspot suggested attio as I'm a sole user, not a team." ✓ (Fred Schechter, [P6](https://www.producthunt.com/p/macro-workspace/macro-7))
- What Macro's CRM does today belongs to the competitor lane, not this one.

**Praise**
- Cross-item retrieval: "Asked it to pull up last week's client thread and got the email, doc, and follow up tasks in one view." (Ekin Boyacıoğlu, [P6 p2](https://www.producthunt.com/p/macro-workspace/macro-7?page=2))
- One place:
  - "pulls my chaotic slack, gmail, and notion stuff into one place without me copy-pasting between tabs" (İrfan, P6 p2)
  - "finally an app that actually unifies my inbox and tasks without feeling clunky" (Sabri Erkılınç, [P6 p3](https://www.producthunt.com/p/macro-workspace/macro-7?page=3))
- Speed, said of PDF work: "interface feels genuinely fast too, not the usual laggy web-wrapper feel." (Omri Ben-Shoham, ~2026-07, [P5](https://www.producthunt.com/products/macro-workspace/reviews))
- Open source as trust: "Open source is a smart trust move for a workspace that wants to hold email, docs, tasks, calls, and CRM" (Jordan Culver, P6 p2)
- Real team use: "We use it for a team in centralizes tasks chat docs email and everything into one app" (Wakatheorkaa, App Store, Oct, year not shown)
- The AI: "Problems (but the ai is sooo good)" (review title, 2025-09-25, App Store)
- One HN user: "As a daily power user, I approve this message!" (Desync, H8)

**Skepticism about all-in-ones**
- "the super-app graveyard is real." (Mustafa Arian, P6)
- "replacing 17 tools with one app is the pitch every all-in-one workspace makes." (Omri Ben-Shoham, P6)
- "The adoption challenge is that most teams will not move their whole stack at once." (Jordan Culver, P6 p2)
- "does that mean I have to move out of Notion and rebuild everything?" (Irene Chan, P6 p3)
- "more context is not always the same as useful context." (Tobias PF, P6)

**Permissions: the biggest question cluster, at least 6 commenters**
- "How do you make sure team memory does not show private or restricted information to the wrong person?" (Kamalpreet Singh)
- "is there a way to exclude certain conversations or docs from being searchable by the rest of the team?" (Naciye Engi)
- "can memory be scoped per person/team so private DMs don't surface in a shared query?" (Hung Tran)
- "the hard part is team memory respecting permissions at retrieval time." (Dipankar Sarkar)
- The maker in reply: "As I'm writing this, I'm realizing how important permissions is for building team-level memory." (Jacob Beckerman)

**Platform gaps the maker confirmed**
- "For now it's browser-only on desktop."
- "Email, it connects to your Google Workspace / Gmail accounts." / "We've had requests for IMAP and Outlook which is on our roadmap."
- Users asked for Linux twice (P5).
- Multiple accounts: "the multi-account thing is the real test for me too." (Omri Ben-Shoham)

**App Store complaints**
- "The original UI was amazing, but this new update is so clunky and weird it's hard to look at" (2025-09-21)
- "right now I can't send a message." (2025-09-25)

**Takeaway**
- Users praise Macro for one thing: one search and one view across email, docs, chats and tasks.
- They worry about two things: per-person permission scoping, and whether a team can move in gradually.
- On its CRM there is no public user verdict. The founder called it in progress around 2026-07, and the product listing names CRM as a feature.

**Every Macro reaction found tonight**

All Product Hunt thread comments date from ~2026-07 (the launch was 2026-07-02). M = a maker reply.

| Who | Where | Topic | Verbatim (excerpt) |
| --- | --- | --- | --- |
| Desync | [H8](https://news.ycombinator.com/item?id=48546561) | praise | "As a daily power user, I approve this message!" |
| Shine Quek | [P6 p1](https://www.producthunt.com/p/macro-workspace/macro-7) | memory | "The 'shared memory' angle is clever — most tools treat memory as siloed." |
| Cohexa | P6 p1 | memory | "a background refresh and a live agent write can land on the same memory object." |
| Vikram | P6 p1 | open source, desktop | "Huge shoutout for going open source with this." / "Is there a native desktop app with global shortcuts for quick capture." |
| Jacob Beckerman (M) | P6 p1 | desktop | "For now it's browser-only on desktop - would this be a top priority for you?" ✓ |
| Dipankar Sarkar | P6 p1 | permissions | "the hard part is team memory respecting permissions at retrieval time." / "Inheriting the launching user's permissions is a sane default." |
| Jacob Beckerman (M) | P6 p1 | permissions | "This works pretty well and hasn't let to any embarrassments yet." |
| Zehra | P6 p1 | memory | "How does the team-level memory actually work across all those different tools." |
| Jacob Beckerman (M) | P6 p1 | architecture | "One of the biggest benefits of having all your workspace in one database." |
| Tobias PF | P6 p1 | memory quality | "more context is not always the same as useful context." |
| Felix Li | P6 p1 | permissions | "Can teams choose which channels, docs, or calls get added to agent memory." |
| Jacob Beckerman (M) | P6 p1 | permissions | "As I'm writing this, I'm realizing how important permissions is for building team-level memory." ✓ |
| Mustafa Arian | P6 p1 | skepticism, permissions | "the super-app graveyard is real." ✓ / "is the memory a permission-scoped graph or a flat corpus?" |
| Omri Ben-Shoham | P6 p1 | skepticism, email | "replacing 17 tools with one app is the pitch every all-in-one workspace makes" ✓ / "the multi-account thing is the real test for me too" ✓ |
| Jacob Beckerman (M) | P6 p1 | positioning | "Macro is the only tool that doesn't make you choose." |
| Fred Schechter | P6 p1 | email, CRM | "I have multiple email addresses in superhuman and still can't get them all in." / "To date I haven't found a reasonable CRM" ✓ |
| Kamalpreet Singh | P6 p1 | permissions | "How do you make sure team memory does not show private or restricted information to the wrong person?" ✓ |
| Huriye Özkur | [P6 p2](https://www.producthunt.com/p/macro-workspace/macro-7?page=2) | memory | "How does the team-level memory actually work across different tools like email and code" |
| Jacob Beckerman (M) | P6 p2 | email | "Email, it connects to your Google Workspace / Gmail accounts." / "We've had requests for IMAP and Outlook which is on our roadmap." ✓ |
| İrfan | P6 p2 | one place | "pulls my chaotic slack, gmail, and notion stuff into one place without me copy-pasting between tabs" ✓ |
| Matthieu Poitrimolt | P6 p2 | one place | "seeing it all pulled into one calm place is a relief." |
| Jordan Culver | P6 p2 | open source, adoption | "Open source is a smart trust move for a workspace that wants to hold email, docs, tasks, calls, and CRM" ✓ / "The adoption challenge is that most teams will not move their whole stack at once." ✓ |
| Danny Heng | P6 p2 | memory | "Does the memory span everything (docs, calls, CRM) from day one, or is there a lookback window" |
| Hiranur Kucak | P6 p2 | memory | "the team memory feature is the real deal" |
| Esra Kalkmazo | P6 p2 | search | "being able to query your whole workspace instead of digging through tabs" |
| Naciye Engi | P6 p2 | permissions | "is there a way to exclude certain conversations or docs from being searchable by the rest of the team?" ✓ |
| Berke Özpişkin | P6 p2 | memory | "is it really seamless or do you have to manually tag what gets stored?" |
| Ekin Boyacıoğlu | P6 p2 | cross-item view | "Asked it to pull up last week's client thread and got the email, doc, and follow up tasks in one view." ✓ |
| Ertuğrul Gökbulak | [P6 p3](https://www.producthunt.com/p/macro-workspace/macro-7?page=3) | team changes | "how does team-level memory actually work when people leave or join a workspace, does it retain or wipe their context" |
| Irene Chan | P6 p3 | adoption | "does that mean I have to move out of Notion and rebuild everything?" |
| Sabri Erkılınç | P6 p3 | one place | "finally an app that actually unifies my inbox and tasks without feeling clunky" |
| Hung Tran | P6 p3 | permissions, open source | "can memory be scoped per person/team so private DMs don't surface in a shared query?" / "The open-source angle is a nice touch too." |
| Jason murphy | P6 p3 | memory | "How do you keep them from cross-pollinating signals?" |
| Matthieu Poitrimolt | P6 p3 | one place | "The constant hopping between apps is one of those small daily drains you stop noticing" |
| Omri Ben-Shoham (review, ~2026-07, PDF) | [P5](https://www.producthunt.com/products/macro-workspace/reviews) | PDF, speed, Linux | "the AI-powered highlighting that cross-references other pages actually saves real time" / "Linux support would help" / "ran into a save hiccup once on a big multi-page PDF" |
| thibauld (review, ~2023, PDF) [pre-2024] | P5 | PDF, Linux | "Love the in-document embedded context to save people from having to relentlessly navigate back and forth" / "Looking forward for a Linux version :)" |
| Savanna Lim (review, ~2023, PDF) [pre-2024] | P5 | PDF | "mostly because I hate Adobe Acrobat" |
| Abhishek Sharma (review, ~2023, PDF) [pre-2024] | P5 | PDF | "Macro is really great for pdf editing specially pdf research papers." |
| Uel Sam (Sep 29, year not shown) | [A5](https://apps.apple.com/us/app/macro-app/id6743133649) | support, convenience | "I was very pleasantly surprised by how easily I could send feedback to the Macro team" / "so much more convenient than anything else I've used" |
| Watersbun (2025-09-25) | A5 | AI, bug | "it's an amazing app that's very thought out, the answers I get are flawless with my school." / "right now I can't send a message." |
| SkiBoarderGuy (2025-09-21) | A5 | redesign | "The original UI was amazing, but this new update is so clunky and weird it's hard to look at" |
| Wakatheorkaa (Oct, year not shown) | A5 | one place | "We use it for a team in centralizes tasks chat docs email and everything into one app" |

## 6. Implications for Moduo

Each bullet ties a call to evidence above. The product calls are Maciej's; these are inputs, not decisions.

1. **Contacts should fill themselves from Moduo's own Mail, Calendar and Chat, not from forms.**
   - Data entry burden and auto-capture (8 user sources each) are the top functional asks. The best-known failure line is "only as good as what people remember to put into it" (P8). Dex's founder called automation "the most common feature request by far" (H12).
   - Moduo already holds the mail and the calendar, so it can capture without the extra inbox permission that put users off Mesh (P3) and Nat (H16).
2. **Make entry incremental: a contact starts as a name or an email address, and fields appear as they are needed.**
   - "CRM data entry should always be incremental/progressive, very granular" (H12)
   - "too slow to add information, too much friction" (H14)
   - Cardhop's natural-language add is praised in 2 of its 10 visible reviews (A4): "Love the smart parsing when I enter a new contact."
3. **The person page should be a backlinks timeline: every email, event, task, note and chat that mentions them, gathered by links.**
   - This is the DIY CRM people already build, in 5 sources:
     - "@john doe" notes with backlinks, and Obsidian (H1)
     - "I use my note app for casual personal crm." (H2)
     - Obsidian and markdown files (H4)
     - raw notes in the iPhone Contacts notes field (H9)
     - an iOS Notes folder called People (H14)
   - The single most concrete praise for Macro is "the email, doc, and follow up tasks in one view" (P6). Moduo's one-gesture links are this, natively.
4. **Merge suggestions, undo and non-destructive import are table stakes.**
   - Import, dedupe and sync failures appear in 9 sources, and they are the angriest reviews: Covve "scrambled my existing list of more than 8,000 contacts" (A3), Mesh "All of my work was gone." (A2), Sunshine "nuked my phone's contacts" (H2).
   - Never write back to phone or Google contacts by default.
5. **Keep a fixed, simple core: person, company, links, a few fields. No custom objects.**
   - Complexity is the most-cited theme (12 user sources).
   - "They need a CRM. Not a Platform-that-is-also-a-CRM." (H3)
   - "built for teams with sales pipeline, not a solo founder" (H7)
   - folk and Attio are praised for "doesn't overwhelm" and "without the heavy setup" (P1, P2).
   - The pressure for custom objects comes from sales-org buyers (H3, H13), not Moduo's first user. This fits the brief's "no Notion-style databases".
6. **Add keep-in-touch cadences for the personal side, with relationship tiers. Make them quiet and private.**
   - Cadence is praised in 9 user sources (Dex, Mesh, Covve, Cardhop, BetterFriend).
   - Tiers: "Friends, best friends, and family have different cadences" (H6).
   - The same users hate noise: Cardhop's "animated cake" (A4), HubSpot's "notification every 2 seconds" (A8), Capsule's "unsolicited task reminders and summaries" (A9).
   - Nothing should ever auto-message anyone: "If you're emailing me because your CRM told you to do so, you're not my friend." (H6)
7. **Don't call the personal side a "CRM".**
   - "CRM seems designed principally as a sales tool and I don't want to sell or be sold to." (H14)
   - The stigma appears in 4 sources.
   - Copy for friends and family should read like an address book with memory ("address book but on steroids", H11), not a pipeline.
8. **Treat privacy between teammates as a first-class model: shared contact, private notes.**
   - Privacy is the second-largest theme (11 user sources).
   - Users want to share contact notes with the team (P3), and they object when "Everyone has the same access to all the data!" (H3).
   - Macro's launch was dominated by "can memory be scoped per person/team" questions (P6). For a 2–5 person agency that also stores friends and family, private-by-default personal notes on a shared contact looks like the call the evidence points to.
9. **AI via MCP: let agents log and summarise, but label agent writes and make them reviewable and undoable. Keep AI chrome out of the UI.**
   - Users want the output: "got the email, doc, and follow up tasks in one view" (P6).
   - They distrust opaque AI: "Ambiguous AI features" (P3), "I start to get upset stomach thinking this could be used against me" (H10).
   - Builders are converging on labelling MCP writes in the activity log (H22) and worry about concurrent agent edits (H4).
10. **No third-party enrichment or scraping at alpha.**
    - Little demand from small and personal users (4 sources, only 2 about accuracy), and visible backlash against scraping: "a copy of my former LinkedIn profile that they scraped" (H11).
    - A low-risk substitute for "role changed" alerts (P2) would be updating title and company from the person's own email signature. That's an agent idea, unproven by these sources.
11. **Speed and keyboard are a cheap differentiator against named incumbents.**
    - Pipedrive is "impossibly slow and antiquated" (H3). A year-long Dex user "found it slow" (H2). On Mesh, "the Mac app search can be a bit slow at times." (P3). Attio's mobile app is "Slow and hard to use" (A10).
    - Attio's "handy shortcuts" (P2) are praised, and Macro is called "genuinely fast", though that was said about PDF work (P5). Keyboard demand itself is thin (2 sources), so speed is the stronger case.
12. **Pricing: per-seat pain is real for teams of 2–5.** This is a pricing call for Maciej.
    - "a 5 user minium at the next tier and I cannot justify paying for three unused user licences." (H25)
    - Pipedrive "still billed for that seat" after deactivating a user (A6).
    - The evidence argues against any seat minimum that makes a small agency pay for empty seats. Personal-CRM buyers balk at about $12–13 a month (H16, A1).
13. **Make leaving easy and visible: vCard/CSV export, account deletion, MCP read access.**
    - Vendor longevity and data ownership appear in 6 sources: Highrise discontinued (H13), Dex "slowed and stalled" (H2), Clay sold to Automattic (H11), "weekend project that could be turned off any second" (H6).
    - Mesh was criticised for lacking self-serve account deletion (A2, 2022).
14. **Plan for teams to adopt one module at a time.**
    - "most teams will not move their whole stack at once" (P6).
    - Contacts must be useful before Mail is connected, with import from Google Contacts, CSV and other CRMs, because the spreadsheet is the real incumbent (5 user sources).
15. **No public user verdict on Macro's CRM yet.**
    - Its founder called the CRM in progress around 2026-07 (H8). What it does today is for the competitor lane.
    - Macro's users most praise the cross-module "client thread" view (P6), and their most frequent question is permission scoping (P6). Moduo can aim to be strong on both.
    - Mobile complaints are common against incumbents (6 sources, 5 of them App Store reviews of phone apps). Mobile is out of scope for Moduo now, so treat it as a stated limitation, not a differentiator.

## 7. Unverified

These are not relied on in §2–§6.

- **Indie Hackers** (403 on every post). These search-result snippets were not fetched:
  - A web-app personal CRM founder reached about $500 MRR with high churn, and said a friend's iPhone personal CRM got as much traffic just from being in the App Store.
  - The Skunk CRM founder said "most users have a pretty simple setup" with no complex pipelines.
  - A solo-CRM builder (Dealpad / closerkit) said the challenge is follow-up consistency, not tracking.
  - A commenter called manual data entry the worst part of Monica.
  - A design agency uses a Google Sheets template because CRMs are "too overwrought" for freelancers.
- **bensyverson's "all CRMs are bad, so just make your own…"** ([H7](https://news.ycombinator.com/item?id=47380295)): the first fetch returned it, but the check fetch showed a different comment by the same user. Dropped.
- **Lightfield:** a search summary quoted "4.8 (81 reviews)", but that is folk's figure, and the Lightfield reviews page shows none. Also unverified: a $47M Series A, "5,000 companies" (a maker forum post the fetch tool paraphrased), and a "Day 1" pre-brief quote from a search snippet.
- **Dex on Product Hunt:** "speed and bugs" comes from Product Hunt's AI summary, not a review.
- **UpHabit:** the review quotes in search snippets (e.g. "CRM for my life") weren't fetched; the page returned 404.
- **Millow (HN 2018):** "most consumers don't know what CRM means" is a search snippet only.
- **georgespencer's praise of Attio's email/calendar integration** ([H3](https://news.ycombinator.com/item?id=40662606)): the fetch tool paraphrased it, so only his "impossibly slow" line on Pipedrive and "just good software" line are quoted.
- **98codes' reading of Twenty's terms** (H3) is disputed in the thread itself.
- **Day.ai:** competitor-written reviews (folk.app, lightfield.app, coffee.ai) and empty aggregator pages; no user voice.
- **Approximate dates:** all `~` dates are conversions from "N months ago", off by up to a month. App Store reviews shown without a year (e.g. "Jul 14", "Oct 22") are undated.
- **Launch-comment independence:** Product Hunt launch threads for Macro and Lightfield may contain solicited comments. This can't be checked from the page.
- **G2, Capterra and TrustRadius:** their review themes were not obtained. Any claim about "what G2 reviewers say" would be unverified.

---

## Appendix A. Quote ledger (working log)

Format: `date | product | "quote" | user | themes | URL`. Fetched tonight. ✓ = checked again word for word.

### HN

- 2024-09-12 | Obsidian (DIY) | "Yet it's not "automated" enough to actually call people once in a while" ✓ | ablx000 | reminders, data entry | https://news.ycombinator.com/item?id=41518100
- 2024-09-12 | Amplenote (DIY) | "with inline tagging for example "@john doe" it creates a note for John Doe," ✓ | mikebos | notes+backlinks | https://news.ycombinator.com/item?id=41518100
- 2024-09-12 | Amplenote (DIY) | "on the John Doe note page I can add details and view the backlinks when we interacted." ✓ | mikebos | notes+backlinks | same
- 2024-09-12 | Google Keep + contacts | "I like not having to fuss with a billion different tools and different sync accounts for everything." | eternityforest | one place | same
- 2024-09-12 | Monica | "looks okay, but I do not like it that much." | ablx000 | monica | same
- 2024-10-21 | Google Contacts | "It is not possible to make folders or containers of groups of contacts (other than tagging them)." | AStonesThrow | groups | https://news.ycombinator.com/item?id=41885689
- 2024-10-21 | Sunshine | "I tried Marissa Mayer's Sunshine contacts and it nuked my phone's contacts." ✓ | tensorfloww | import | same
- 2024-10-21 | Clay | "Doesn't get all the duplicates but gets close enough, and they offer carddav for 2-way sync to phone." ✓ | tensorfloww | dedupe | same
- 2024-10-21 | Monica | "it ended up being more of a gift and birthdays-focused notes app for me" ✓ | tensorfloww | personal | same
- 2024-10-21 | Clay | "I use Clay (https://clay.earth/) but haven't used it much as I found the search was lacking" ✓ | RyanHaraki | speed/search | same
- 2024-10-21 | Android/Google | "The moment your contact information is given to someone using Android, it will be synced up with Google" | newscracker | privacy | same
- 2024-10-21 | iOS Contacts | "I absolutely HATE that the Contacts app in ios feels like a one-day hobby project." ✓ | yochem | native | same
- 2024-10-21 | Dex | "I've tried Dex[1] for about a year+ but found it slow." ✓ | Brajeshwar | speed | same
- 2024-10-21 | Dex | "Their work seems to have slowed and stalled" ✓ | Brajeshwar | vendor longevity | same
- 2024-10-21 | Monica | "I also tried Monica,[2] but she do not know how to keep things in sync." ✓ | Brajeshwar | sync | same
- 2024-10-21 | spreadsheet | "People don't change their identities often enough for me to want to automate synchronization across the various apps." | GianFabien | stale data (contrary) | same
- 2024-10-21 | CardDAV | "It would be ideal if the sync process could use some group/tag and operate on a subset of all data." | zvr | sync, privacy | same
- 2024-10-21 | note app | "I use my note app for casual personal crm." | keizo | notes | same
- 2024-06-12 | Attio | "it's the first CRM product I've used to be just good software" | georgespencer | quality | https://news.ycombinator.com/item?id=40648082
- 2024-06-12 | Pipedrive | "simultaneously lightweight and no-frills whilst impossibly slow and antiquated." | georgespencer | speed | https://news.ycombinator.com/item?id=40662606
- 2024-06-12 | CRM general | "They need a CRM. Not a Platform-that-is-also-a-CRM." | harel | complexity | https://news.ycombinator.com/item?id=40648082
- 2024-06-12 | CRM general | "The trouble that you've probably felt is CRM are sold to sales exec" | tiffanyh | buyer≠user | same
- 2024-06-12 | Twenty | "It was extremely easy to set up, the customization is very promising" | sseagull | setup | same
- 2024-06-12 | Twenty | "Everyone has the same access to all the data!" | samanator | permissions | same
- 2024-06-12 | pricing | "Would love a product like this that offered pricing on a concurrent user basis or similar." | Closi | per-seat | same
- 2024-06-12 | CRM general | "Any user being able to alter the data model is just a fundamental design flaw." | trollied | custom objects | same
- 2024-06-12 | CRM general | "If you don't ship with a programming layer you're DOA." | rtpg | custom objects | same
- 2024-06-12 | CRM general | "The only thing more bullshit than 99% of CRM implementations is not having one when you start to outgrow Excel." | forgetfreeman | complexity | same
- 2025-05-25 | BetterFriend | "Friends, best friends, and family have different cadences that this will generate tickets to remind you to message them." ✓ | lttree (founder) | cadence | https://news.ycombinator.com/item?id=44087892
- 2025-05-25 | BetterFriend | "I’m unwilling to give information about my relationship with friends and family to an entity that I do not own and host." ✓ | not_your_mentat | privacy, self-hosting | same
- 2025-05-28 | BetterFriend | "providing personal info to an anonymous external website is a blocking point." ✓ | zvr | privacy | same
- 2025-05-25 | personal CRM | "If you're emailing me because your CRM told you to do so, you're not my friend." ✓ | thm | stigma | same
- 2025-05-25 | personal CRM | "I need a reminder to call my mom, doesn't mean I don't care about her." | whatevermom | reminders | same
- 2025-05-25 | personal CRM | "This kind of tool can be a be useful crutch / prosthetic memory." | philsnow | reminders | same
- 2025-05-25 | BetterFriend | "makes it feel like a weekend project that could be turned off any second." ✓ | ctxc | vendor longevity | same
- 2025-05-25 | DIY | "For me, I only track about 45 people and my system works just fine." | JennyWeston | spreadsheet | same
- 2025-06-12 | Clay | "I asked them to take down a copy of my former LinkedIn profile that they scraped while I still had one." | pavel_lishin | privacy, enrichment | https://news.ycombinator.com/item?id=44260409
- 2025-06-12 | Clay | "It's basically your address book but on steroids." | kstrauser | praise | same
- 2025-06-12 | Clay | "Honestly, it's the sort of thing 95% of whose value I can get by setting up a spreadsheet" | pavel_lishin | overkill | same
- 2025-06-12 | Clay | "its value is lower than the negative value of dealing with Automattic, and I've deleted my account now." | kstrauser | vendor longevity | same
- ~2026-04 | Attio / CRMs | "Attio and most CRM are built for teams with sales pipeline," / "not a solo founder trying to find PMF." ✓ | trcf23 | solo fit | https://news.ycombinator.com/item?id=47380295
- ~2026-04 | CRMs | "My 2 cents (saas solofounder with 6000 users): very important not to overengineer everything." ✓ | trcf23 | complexity | same
- ~2026-08 | iPhone Contacts CRM | "I built a personal CRM that stores everything in the native iPhone Contacts app instead of another database." | poolie (founder) | native | https://news.ycombinator.com/item?id=49142119
- ~2026-08 | agentic CRM | "I start to get upset stomach thinking this could be used against me" | xtiansimon | AI distrust | https://news.ycombinator.com/item?id=49141847
- ~2026-11 | Hermit | "99% have their pipeline, companies, contacts in excel, or something else that doesn't scale." | gijsbos (founder) | spreadsheet | https://news.ycombinator.com/item?id=50609708
- ~2026-11 | Obsidian CRM | "Works like a charm for a solopreneur like me." | dSebastien | notes | same
- ~2026-11 | Hermit | "how does Hermit handle two agents editing the same deal file?" | nazar-harmix | AI agents | same
- ~2026-07 | Macro | "As a daily power user, I approve this message!" | Desync | macro | https://news.ycombinator.com/item?id=48546561
- ~2026-07 | Macro | "We're currently working on CRM, Pull Requests / GH integration" | jbecke (founder) | macro | same
- 2019-08-14 | Dex | "Automation is definitely an area I've thought a lot about -- it's the most common feature request by far." ✓ | ksun (founder) | auto-capture | https://news.ycombinator.com/item?id=20699923
- 2019-08-14 | CRM general | "CRM data entry should always be incremental/progressive, very granular," ✓ | rodolphoarruda | data entry | same
- 2019-08-15 | Dex | "Let me use the app before dumping all my data into it." | gexla | onboarding, privacy | same
- 2019-08-15 | Dex | "I'd be much more excited about this product if it used zero-knowledge encryption for my data." | _ah | privacy | same
- 2023-07-19 | Twenty | "we focused on providing a great user experience on the basics, instead of spreading ourselves thin" | founder | builder | https://news.ycombinator.com/item?id=36791434
- 2023-07-20 | Twenty | "Make a local install please I'm begging you." | casablancatoast | self-hosting | same
- 2023-07-20 | Twenty | "It's probably too customizable." | mfrye0 | complexity | same
- 2023-07-19 | Twenty | "2 competitors which I think are getting things right on the UI front are Attio and Folk." | iFelix (founder) | competitors | same
- 2020-12 | Monica | "it was too slow to add information, too much friction." | mszcz | data entry | https://news.ycombinator.com/item?id=25270001
- 2020-12 | Monica | "As I grew older I used it less and less and ended up retiring it." | luckyshot | abandonment | same
- 2020-12 | CRM | "CRM seems designed principally as a sales tool and I don't want to sell or be sold to." | musicale | stigma | same
- 2020-12 | self-host | "Dependencies break, packages are abandoned, or the whole project gets abandoned." | submeta | longevity | same
- 2022-03-29 | Nat | "The main reason for this in my opinion is that the personal CRM business is a bad business." | nathanganser (founder) | builder | https://news.ycombinator.com/item?id=30836418
- 2022-03-29 | Nat | "I can't see ever paying $144/yr to remember to text my mom." | kstrauser | price | same
- 2022-03-29 | Nat | "Can you tell me more why should I believe you to give you access to my inbox?" | mlejva | privacy | same
- 2024-03-19 | Okapi | "There are no mandatory built-in objects, and no enrichments/automations/etc that you can't disable." | ucarion (founder) | simplicity | https://news.ycombinator.com/item?id=39755927
- 2024-03-19 | Okapi | "Those small teams/companies basically want a simple Hubspot, not salesforce" | npace12 | simplicity | same
- 2024-03-19 | Okapi | "Hotkeys would also be really nice at some point as you develop the app." | ensignavenger | keyboard | same
- 2024-04-07 | HubSpot | "they only do a 5 user minium at the next tier and I cannot justify paying for three unused user licences." | Dicey84 | per-seat | https://news.ycombinator.com/item?id=39944285
- 2025-10-07 | CRM | "I've closed 6-figure deals and still hate updating the CRM." | vedranXYZ | data entry | https://news.ycombinator.com/item?id=45508474
- 2025-11-09 | Twenty | "And, this is an open core project as well." | kosolam | open source | https://news.ycombinator.com/item?id=45856248
- ~2026-11 | Relaticle | "I'm still undecided whether or not I want to have an approval step for mcp writes." | manukminasyan (founder) | AI writes | https://news.ycombinator.com/item?id=50600315
- ~2026-03 | CRM-CLI | "The summary field on contacts acts as a living dossier that Claude maintains." | jdanielnd (founder) | AI | https://news.ycombinator.com/item?id=47292114

### Product Hunt

- ~2023 | folk | "it's an incredibly thoughtful CRM that (and I can't stress this enough) doesn't become a chore" | Jack O'Regan Kenny | data entry | https://www.producthunt.com/products/folk-2/reviews
- ~2023 | folk | "the only integration I feel it may be missing is WhatsApp" | Jack O'Regan Kenny | channels | same
- ~2025 | folk | "it doesn't overwhelm you with unnecessary features" | Faisal Karkoh | simplicity | same
- ~2024 | folk | "there's no auto "last modification date" and "create date" fields." | Matteo Luigiodaro | metadata | same
- ~2024 | folk | "Better and faster than HubSpot on everything for solo individuals like me" | Matteo Luigiodaro | solo fit | same
- ~2026-12 | Attio | "We love how polished the design is and how flexible it is, without the heavy setup of the big CRMs." | Markus Palm | setup | https://www.producthunt.com/products/attio/reviews
- ~2026-09 | Attio | "Attio is the first one that didn't feel like a chore to open every day." | Ovesh Dhanga | data entry | same
- ~2026-09 | Attio | "Getting notified when a contact changes roles or a company raises would save a manual check-in." | Ovesh Dhanga | stale data | same
- ~2023 | Attio | "The team are loving the thoughtful UX, handy shortcuts, and flexibility." | Ian A | keyboard | same
- ~2025 | Mesh | "it asked for access to everything including my personal Gmail which felt really intrusive" | Tejasvi Ravi | privacy | https://www.producthunt.com/products/clay/reviews
- ~2025 | Mesh | "it took almost 20 hours to sync the information" | Tejasvi Ravi | import | same
- ~2024 | Mesh | "UI is brutal, duplicates will drive you insane" | Seth Campbell | dedupe | same
- ~2024 | Mesh | "a much needed, brilliant feature of using AI to intelligently keep you building deeper relationships" | Seth Campbell | AI wanted | same
- ~2023 | Mesh | "The missing killer feature, and it's a big one, is merge recommendations." | Philippe Gauvin | dedupe | same
- ~2024 | Mesh | "Ambiguous AI features: maybe I'm not the target audience for this" | Olivia | AI distrust | same
- ~2024 | Mesh | "Reconnect cadence is flexible and very useful" | Olivia | cadence | same
- ~2024 | Mesh | "I wish there were a little more flexibility around sharing notes about each contact with my team" | Max Porterkhamsy | team sharing | same
- ~2024 | Mesh | "the high price and the absence of an Android app gave me some pause." | Dario Morgante | price, mobile | same
- ~2025 | Mesh | "the Mac app search can be a bit slow at times." | Iroshan De zilva | speed | same
- ~2023 | Dex | "I no longer have to worry that a contact might 'slip through the cracks'" | pete mackintosh | cadence | https://www.producthunt.com/products/dex
- ~2026-06 | Twenty | "Twenty has been the first CRM I don't feel like I'm constantly fighting against to make my company fit in there." | Louis Lecat (Upstream-linked) | custom | https://www.producthunt.com/products/twenty-crm/reviews
- ~2025 | Twenty | "Their platform is incomplete and their customer support takes DAYS to respond." | Meysam Azad | quality | same
- ~2025 | Twenty | "the learning curve of self-hosting" / "lack of offline mode." | Dana H | self-hosting | same
- ~2026-08 | Clay.com | "The enrichment quality is strong, and the waterfall approach is probably the biggest advantage." | Ovesh Dhanga | enrichment | https://www.producthunt.com/products/clay-6/reviews
- ~2026-08 | Clay.com | "I'd also like clearer visibility into credit usage before running larger workflows." | Ovesh Dhanga | price | same
- ~2024 | Clay.com | "I always have very little control over how much would it cost" | Manish Choudhary | price | https://www.producthunt.com/p/clay-6/has-anyone-tried-clay-for-managing-relationships-and-networking
- date not shown (launch 2026-03-18) | Lightfield | "Every CRM I've tried has the same failure mode: it's only as good as what people remember to put into it" | Joao Seabra | data entry | https://www.producthunt.com/products/lightfield
- date not shown (launch 2026-03-18) | Lightfield | "a field based crm cannot see what was promised." | Rabnoor Singh | relationship intelligence | same
- date not shown (launch 2026-03-18) | Lightfield | "I always struggled to force sales people to keep up and fill out CRM data properly." | Matteo Avalle | data entry | same
- date not shown (launch 2026-03-18) | Lightfield | "Can you collaborate with other members of the team?" | Harry Zhang | team | same
- date not shown (launch 2026-03-18) | Lightfield | "Lightfield automatically captures a complete picture of what our prospects and leads are looking for." | Tyler Postle (review) | auto-capture | same
- ~2026-07 | Macro | "the super-app graveyard is real." | Mustafa Arian | all-in-one skepticism | https://www.producthunt.com/p/macro-workspace/macro-7
- ~2026-07 | Macro | "replacing 17 tools with one app is the pitch every all-in-one workspace makes." | Omri Ben-Shoham | all-in-one skepticism | same
- ~2026-07 | Macro | "To date I haven't found a reasonable CRM." | Fred Schechter | CRM gap | same
- ~2026-07 | Macro | "How do you make sure team memory does not show private or restricted information to the wrong person?" | Kamalpreet Singh | permissions | same
- ~2026-07 | Macro | "As I'm writing this, I'm realizing how important permissions is for building team-level memory." | Jacob Beckerman (maker) | permissions | same
- ~2026-07 | Macro | "For now it's browser-only on desktop." | Jacob Beckerman (maker) | platform | same
- ~2026-07 | Macro | "Asked it to pull up last week's client thread and got the email, doc, and follow up tasks in one view." | Ekin Boyacıoğlu | cross-item view | https://www.producthunt.com/p/macro-workspace/macro-7?page=2
- ~2026-07 | Macro | "pulls my chaotic slack, gmail, and notion stuff into one place without me copy-pasting between tabs" | İrfan | one place | same
- ~2026-07 | Macro | "The adoption challenge is that most teams will not move their whole stack at once." | Jordan Culver | adoption | same
- ~2026-07 | Macro | "is there a way to exclude certain conversations or docs from being searchable by the rest of the team?" | Naciye Engi | permissions | same
- ~2026-07 | Macro | "We've had requests for IMAP and Outlook which is on our roadmap." | Jacob Beckerman (maker) | email | same
- ~2026-07 | Macro | "can memory be scoped per person/team so private DMs don't surface in a shared query?" | Hung Tran | permissions | https://www.producthunt.com/p/macro-workspace/macro-7?page=3
- ~2026-07 | Macro | "does that mean I have to move out of Notion and rebuild everything?" | Irene Chan | adoption | same
- ~2026-07 | Macro | "interface feels genuinely fast too, not the usual laggy web-wrapper feel." | Omri Ben-Shoham | speed | https://www.producthunt.com/products/macro-workspace

### App Store

- 2023-11-23 | Dex | "it's so slow." / "For $13 a month, it's my most expensive app" | Glad_e | speed, price | https://apps.apple.com/us/app/dex-rolodex-and-personal-crm/id1472132715?see-all=reviews
- 2024-11-08 | Dex | "I couldn't sync with LinkedIn either in the app or the website" | RCPeterson | sync | same
- 2025-01-30 | Dex | "it automatically tracks every time I message people on WhatsApp or LinkedIn" | Emee Ess | auto-capture | same
- 2025-01-30 | Dex | "it's fun to check off all my birthday and Keep In Touch reminders every day." | Emee Ess | cadence | same
- 2025-03-01 | Dex | "the mobile app is required to set up some of the sync integrations" | Steveofmaine | mobile | same
- 2023-02-04 | Dex | "they then add auxiliary features that are worthless and complicate things" | AC _ 1776 | complexity | same
- 2024-10-03 | Mesh | "All of my work was gone." | (title: Great idea, poor execution) | data loss | https://apps.apple.com/us/app/1463073824?see-all=reviews&platform=iphone
- 2024-03-03 | Mesh | "U.S. country codes create duplicate contacts" | (title: Needs to focus on core product) | dedupe | same
- 2024-03-23 | Mesh | "Clay is super buggy and unfocused on its core promise of a personal CRM." | (title: Terrible) | focus | same
- 2024-03-23 | Mesh | "iMessage import failed and cannot be redone." | (title: Terrible) | import | same
- 2022-07-02 | Mesh | "it DOESNT HAVE A WAY TO DELETE YOUR ACCOUNT in any automated form as required by CCPA & GDPR." | (title: Pretty but useless...) | privacy | same
- 2023-03-24 | Covve | "every time that the app syncs with my contacts it will create triplicates (or even 4-5 duplicates) of half the contacts." | Jesse Mulatto | dedupe | https://apps.apple.com/us/app/covve-crm-manage-your-contacts/id958935377?see-all=reviews
- 2023-03-25 | Covve | "it completely scrambled my existing list of more than 8,000 contacts, wiping out all labels" | Juniorraz | import | same
- 2022-06-16 | Covve | "makes staying in touch a realistic habit" | noisychair | cadence | same
- 2019-04-05 | Cardhop | "used the natural language parser to add birthdays to contacts and fell in love" | iBanks | fast entry | https://apps.apple.com/us/app/cardhop-contacts/id1448744070?see-all=reviews
- Sep (no year) | Cardhop | "I don’t need to see (the same) animated cake for every birthday notification" | Toasted Angle | notification noise | same
- 2020-06-02 | Cardhop | "CardHop is an excellent app for those wanting to stay in touch with friends and family" | gatorjan | personal | same
- 2025-09-21 | Macro | "The original UI was amazing, but this new update is so clunky and weird it's hard to look at" | SkiBoarderGuy | macro | https://apps.apple.com/us/app/macro-app/id6743133649
- Oct (no year) | Macro | "We use it for a team in centralizes tasks chat docs email and everything into one app" | Wakatheorkaa | one place | same
- May 12 (no year) | Pipedrive | "Even if you deactivate a user under settings, you’re still billed for that seat." | Shell grabber 76 | per-seat | https://apps.apple.com/us/app/crm-pipedrive/id921456160?see-all=reviews
- 2024-01-26 | Pipedrive | "They completely ignore any and all complaints and request by the user community." | Frank Filippelli | vendor | same
- 2024-07-08 | HubSpot | "HubSpot continued to charge me for three months after my initial request to cancel." | 10000000t | billing | https://apps.apple.com/us/app/hubspot/id1107711722?see-all=reviews
- 2018-07-16 | HubSpot | "the app will send me a notification every 2 seconds that the email was opened" | SommerNorris | notification noise | same
- 2025-03-29 | Capsule | "I tried to unsubscribe from all there unsolicited task reminders and summaries it is sending me." | uinazi | notification noise | https://apps.apple.com/us/app/capsule-crm/id660292932?see-all=reviews
- 2024-09-23 | Capsule | "This is such a great app, but there needs to be push notifications for tasks." | Remindersyncmissingguy | notifications | same
- 2018 | Copper | "We have to purchase upgrade for entire team." | prestonstrue | per-seat | https://apps.apple.com/us/app/copper-crm/id941438829?see-all=reviews
- 2025-12-29 | Attio | "The app is terrible on the iPad, which is a main form of note taking and CRM tasking in our company." | Jon Gatored | mobile | https://apps.apple.com/us/app/attio/id1511545395?see-all=reviews
- Jul 14 (no year) | Attio | "mobile app is seriously buggy and lacking basic design patterns." | xxyjoel | mobile | same
- Jan 26 (no year) | Attio | "Slow and hard to use. Don’t understand it." | Number7250 | speed | same

## Appendix B. Source codes

**Hacker News**

| Code | Thread | Date |
| --- | --- | --- |
| H1 | [Ask HN: Personal CRM (41518100)](https://news.ycombinator.com/item?id=41518100) | 2024-09-12 |
| H2 | [Ask HN: In 2024 what's the best way to manage contacts? (41885689)](https://news.ycombinator.com/item?id=41885689) | 2024-10-21 |
| H3 | [Twenty, a modern CRM alternative to Salesforce (40648082)](https://news.ycombinator.com/item?id=40648082), incl. [comment 40662606](https://news.ycombinator.com/item?id=40662606) | 2024-06-12 |
| H4 | [Show HN: Hermit CRM (50609708)](https://news.ycombinator.com/item?id=50609708) | ~2026-11 |
| H5 | [Ask HN: What type of CRM re u using? (45345880)](https://news.ycombinator.com/item?id=45345880) | 2025-09-23 |
| H6 | [Show HN: BetterFriend (44087892)](https://news.ycombinator.com/item?id=44087892) | 2025-05-25 |
| H7 | [Marketing for Founders, CRM sub-thread (47380295)](https://news.ycombinator.com/item?id=47380295) | ~2026-04 |
| H8 | [Show HN: Macro (48546561)](https://news.ycombinator.com/item?id=48546561) | ~2026-07 |
| H9 | [Show HN: personal CRM inside Apple's Contacts app (49142119)](https://news.ycombinator.com/item?id=49142119) | ~2026-08 |
| H10 | [CRM: An open-source, agentic-first CRM (49141847)](https://news.ycombinator.com/item?id=49141847) | ~2026-08 |
| H11 | [Clay Is Joining Automattic (44260409)](https://news.ycombinator.com/item?id=44260409) | 2025-06-12 |
| H12 | [Launch HN: Dex (20699923)](https://news.ycombinator.com/item?id=20699923) | 2019-08-14 [pre-2024] |
| H13 | [Launch HN: Twenty.com (36791434)](https://news.ycombinator.com/item?id=36791434) | 2023-07-19 [pre-2024] |
| H14 | [Monica: Personal CRM (25270001)](https://news.ycombinator.com/item?id=25270001) | 2020-12-01 [pre-2024] |
| H15 | [Launch HN: Okapi (39755927)](https://news.ycombinator.com/item?id=39755927) | 2024-03-19 |
| H16 | [Show HN: Nat.app (30836418)](https://news.ycombinator.com/item?id=30836418) | 2022-03-29 [pre-2024] |
| H17 | [Show HN: Nametag (46599958)](https://news.ycombinator.com/item?id=46599958) | ~2026-02 |
| H18 | [Show HN: A way to stay in touch with people (41639339)](https://news.ycombinator.com/item?id=41639339) | 2024-09-24 |
| H19 | [Ask HN: CRM/ERP (45856248)](https://news.ycombinator.com/item?id=45856248) | 2025-11-08 |
| H20 | [Show HN: customermates (47573305)](https://news.ycombinator.com/item?id=47573305) | ~2026-04 |
| H21 | [Show HN: Django-CRM (47216153)](https://news.ycombinator.com/item?id=47216153) | ~2026-03 |
| H22 | [Show HN: Relaticle (50600315)](https://news.ycombinator.com/item?id=50600315) | ~2026-11 |
| H23 | [Show HN: CRM-CLI (47292114)](https://news.ycombinator.com/item?id=47292114) | ~2026-03 |
| H24 | [The CRM personality mismatch (45508474)](https://news.ycombinator.com/item?id=45508474) | 2025-10-07 |
| H25 | [Ask HN: Alternatives to HubSpot (39944285)](https://news.ycombinator.com/item?id=39944285) | 2024-04-05 |
| H26 | [Show HN: Pump Up (50733032)](https://news.ycombinator.com/item?id=50733032) | ~2026-12 |
| H27 | [Per Seat Pricing Sucks (42532353)](https://news.ycombinator.com/item?id=42532353) | 2024-12-28 (general SaaS, not CRM-specific) |

**Product Hunt**

| Code | Page |
| --- | --- |
| P1 | [folk reviews](https://www.producthunt.com/products/folk-2/reviews) |
| P2 | [Attio reviews](https://www.producthunt.com/products/attio/reviews) |
| P3 | [Mesh (ex-Clay) reviews](https://www.producthunt.com/products/clay/reviews) |
| P4 | [Dex](https://www.producthunt.com/products/dex) |
| P5 | [Macro reviews](https://www.producthunt.com/products/macro-workspace/reviews) |
| P6 | Macro launch thread: [p1](https://www.producthunt.com/p/macro-workspace/macro-7), [p2](https://www.producthunt.com/p/macro-workspace/macro-7?page=2), [p3](https://www.producthunt.com/p/macro-workspace/macro-7?page=3) |
| P7 | [Macro product page](https://www.producthunt.com/products/macro-workspace) |
| P8 | [Lightfield product page and launch comments](https://www.producthunt.com/products/lightfield) |
| P9 | [Twenty reviews](https://www.producthunt.com/products/twenty-crm/reviews) |
| P10 | [Clay discussion thread](https://www.producthunt.com/p/clay-6/has-anyone-tried-clay-for-managing-relationships-and-networking) |
| P11 | [Clay.com reviews](https://www.producthunt.com/products/clay-6/reviews) |

**App Store (US)**

| Code | Listing |
| --- | --- |
| A1 | [Dex](https://apps.apple.com/us/app/dex-rolodex-and-personal-crm/id1472132715?see-all=reviews) |
| A2 | [Mesh](https://apps.apple.com/us/app/1463073824?see-all=reviews&platform=iphone) |
| A3 | [Covve](https://apps.apple.com/us/app/covve-crm-manage-your-contacts/id958935377?see-all=reviews) |
| A4 | [Cardhop](https://apps.apple.com/us/app/cardhop-contacts/id1448744070?see-all=reviews) |
| A5 | [Macro](https://apps.apple.com/us/app/macro-app/id6743133649) |
| A6 | [Pipedrive](https://apps.apple.com/us/app/crm-pipedrive/id921456160?see-all=reviews) |
| A7 | [Copper](https://apps.apple.com/us/app/copper-crm/id941438829?see-all=reviews) |
| A8 | [HubSpot](https://apps.apple.com/us/app/hubspot/id1107711722?see-all=reviews) |
| A9 | [Capsule](https://apps.apple.com/us/app/capsule-crm/id660292932?see-all=reviews) |
| A10 | [Attio](https://apps.apple.com/us/app/attio/id1511545395?see-all=reviews) |
