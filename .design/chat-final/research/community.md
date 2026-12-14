# Team chat: community research for Moduo's final chat design pass (2024–2026)

**How to read this:**
- **No direct Reddit evidence.** Reddit blocks this agent's search, fetch and curl. The only Reddit-sourced input is Slack's own recap of its July 2025 Reddit AMA ([slack.dev](https://slack.dev/?p=5197), [AMA thread](https://www.reddit.com/user/SlackHQ/comments/1mbkx0s/hi_reddit_were_kurt_kemple_developer_relations/)).
- **Review sites were only seen as summaries.** G2, Capterra, TrustRadius and the Discord feedback board refused direct fetches (403). Their points below are paraphrased themes from search summaries, not checked review text.
- **Hacker News is the primary source.** Full comment trees of seven HN threads (about 2,800 comments) were read through the HN API. HN leans towards developers, and its biggest thread is about price.
- **One direct quote only.** My copyright rule allows one short quote per response, so everything else is paraphrased and attributed to a username plus a comment link.
- **Pre-2024 sources are marked "background".**

**Frequency** is shown as how many independent kinds of source raise a theme. There are five kinds: **H** = Hacker News, **R** = review sites, **V** = vendor's own pages, help docs or AMA, **E** = essays and press, **B** = vendor or competitor blogs. "5/5" means all five kinds raise it.

## 1. Top 15 recurring complaints

1. **Notifications: too many, and still unreliable (5/5; Slack, Teams, Mattermost, Discord).**
   - Big organisations told Slack's AMA they drown in noise and want one place for mentions, replies and DMs ([slack.dev](https://slack.dev/?p=5197)).
   - Messages are missed even with VIP and starred settings on ([theossuary](https://news.ycombinator.com/item?id=45291788)).
   - Teams alerts sometimes never arrive, or are off by default per channel ([Capterra p6](https://www.capterra.com/p/168668/Microsoft-Teams/reviews/?page=6), [p78](https://www.capterra.com/p/168668/Microsoft-Teams/reviews/?page=78)).
   - Mattermost's mobile push is unreliable ([G2](https://g2.com/products/mattermost/reviews?page=3)).
   - Discord lacks fine-grained notification control ([ironmagma](https://news.ycombinator.com/item?id=38988026)).
2. **Always-on, interruption-driven work (4/5).**
   - Microsoft's 2025 telemetry: people are interrupted about every 2 minutes and get about 153 Teams messages a day ([Microsoft WorkLab](https://microsoft.com/en-us/worklab/work-trend-index/breaking-down-infinite-workday)).
   - Basecamp likens group chat to an all-day meeting with no agenda (background; [Basecamp](https://basecamp.com/guides/group-chat-problems)).
   - Doist says chat builds "always on" habits ([Doist](https://doist.com/blog/asynchronous-communication/)).
   - Newport: Slack is a better tool for the "hyperactive hive mind" way of working, which is itself the problem (background; [calnewport.com](https://calnewport.com/unpacking-our-dialectical-relationship-with-slack/)).
3. **Context gets buried and threads are hard to follow (4/5; Slack, Google Chat, Teams).**
   - Slack threads feel bolted on, and finding threads you took part in is painful ([Wilder7977](https://news.ycombinator.com/item?id=46675782)).
   - Threads push the conversation out of sight ([squigz](https://news.ycombinator.com/item?id=45284430)).
   - Google Chat reviewers lose thread replies ([Capterra](https://www.capterra.com/p/175800/Chat/reviews/?page=2), [Gartner](https://www.gartner.com/reviews/product/google--chat)).
   - Teams shows one active thread per channel ([substack comments](https://liorn.substack.com/p/the-problem-with-slack/comments)).
   - Users disagree: Zulip topics and Discord-style inline replies are praised as the fix ([kcrwfrd_](https://news.ycombinator.com/item?id=47021066), [Zulip Capterra](https://www.capterra.com/p/197945/Zulip/reviews/?page=2)).
4. **Search can't find older messages (4/5; Slack, Teams, Google Chat, Discord, Mattermost).**
   - Older-than-a-week is assumed unsearchable ([aitchnyu](https://news.ycombinator.com/item?id=45285759), [rimbo789](https://news.ycombinator.com/item?id=47022993)).
   - Teams search is unreliable ([G2](https://g2.com/products/microsoft-teams/reviews_and_filters?page=4), [Neowin](https://www.neowin.net/amp/five-things-i-hate-about-microsoft-teams/)).
   - Discord search is weak for work use ([makeitshine](https://news.ycombinator.com/item?id=38988179)).
5. **History limits that feel like being held hostage (5/5; Slack).**
   - Slack Free shows only 90 days, and since August 2024 deletes data older than one year ([Slack help](https://slack.com/help/articles/27204752526611-Feature-limitations-on-the-free-version-of-Slack)).
   - The HN reaction centred on bait-and-switch and lost trust ([HN 40788323](https://news.ycombinator.com/item?id=40788323)).
   - A 2026 Slack rival pitched "no 90-day memory loss" ([Dock, HN](https://news.ycombinator.com/item?id=46671952)).
   - Users disagree: some don't want chat to become the archive ([jms703](https://news.ycombinator.com/item?id=46672826)).
6. **Price hikes and per-seat billing (5/5; Slack).**
   - Business+ went from $12.50 to $15 per user in 2025 ([Slack](https://slack.com/blog/news/june-2025-pricing-and-packaging-announcement)).
   - The "$195k per year" Hack Club story drew 3,406 points ([HN 45283887](https://news.ycombinator.com/item?id=45283887)).
   - A team is leaving after a 40% hike ([joshgachnang](https://news.ycombinator.com/item?id=47021497)).
   - Flat, non-per-user pricing is wanted ([zelphirkalt](https://news.ycombinator.com/item?id=45288392)).
7. **AI pushed on users, and fear of training on their data (4/5; Slack, Teams).**
   - Slack's training opt-out, which worked only by email, drew 784 points of backlash ([HN 40383978](https://news.ycombinator.com/item?id=40383978), [tylerrobinson](https://news.ycombinator.com/item?id=40384417)).
   - An MSP says Slack bundled unused AI features and raised prices about $5 per user ([Hobadee](https://news.ycombinator.com/item?id=45286022)).
   - Teams pushes Copilot even when it is disabled ([dismalpedigree](https://news.ycombinator.com/item?id=45284619)).
8. **Slow, bloated apps (3/5; Slack, Teams).**
   - Slack is called slow and memory-heavy ([CrzyLngPwd](https://news.ycombinator.com/item?id=47018573), [ltbarcly3](https://news.ycombinator.com/item?id=47018702)).
   - Slack shipped a 57 MB 404 page ([HN](https://news.ycombinator.com/item?id=44529747)).
   - Teams is resource-heavy ([G2](https://g2.com/products/microsoft-teams/reviews_and_filters?page=4), [mschuster91](https://news.ycombinator.com/item?id=39376284)).
9. **Too many channels and workspaces (3/5).**
   - Channels multiply until they confuse ([Capterra p18](https://www.capterra.com/p/135003/Slack/reviews/?page=18)).
   - Several workspaces each notify, but you must switch in to read ([Capterra p48](https://www.capterra.com/p/135003/Slack/reviews/?page=48)).
   - One user belongs to 92 Slack workspaces ([dbg31415](https://news.ycombinator.com/item?id=40814068)).
10. **Redesigns that move things around (3/5; Slack, Teams).**
    - Backlash to Slack's 2023 redesign, which also removed the workspace switcher (background; [VentureBeat](https://venturebeat.com/business/slack-lash-slack-defends-controversial-redesign-amid-sharp-criticism), [Fast Company](https://www.fastcompany.com/90974178/got-the-slack-redesign-try-these-tips)).
    - Users were "bamboozled" by Teams' merged chat and channels in 2025 ([Tech Community](https://techcommunity.microsoft.com/blog/microsoftteamsblog/introducing-the-new-microsoft-teams-chat-and-channels-experience/4275674/replies/4346627), [Office365ITPros](https://office365itpros.com/2025/03/24/auto-hide-inactive-channels-mess/)).
    - AMA users asked for the old sidebar behaviour back ([slack.dev](https://slack.dev/?p=5197)).
11. **Friction with outside people (4/5; Teams, Google Chat, Slack).**
    - Teams guest access fails across organisations, and guests can't upload images ([bibstha](https://news.ycombinator.com/item?id=49747310), [Tech Community](https://techcommunity.microsoft.com/discussions/microsoftteams/unable-to-switch-to-guest-organization/1506026/replies/1512889)).
    - Google Chat can't add external members after a space is created ([pedalpete](https://news.ycombinator.com/item?id=46672945)).
    - Slack guests need a paid plan ([Slack help](https://slack.com/help/articles/202518103-Understand-guest-roles-in-Slack)).
12. **Lock-in and poor export (3/5).**
    - Can ten years of history be migrated at all? ([nextworddev](https://news.ycombinator.com/item?id=45284337)).
    - Private messages can't be exported on Free ([HN 40788323](https://news.ycombinator.com/item?id=40788323)).
    - An "ExitPath" tool for leaving Slack drew 253 points ([HN](https://news.ycombinator.com/item?id=50547980)).
13. **A weak message composer (2/5).**
    - No syntax highlighting ([Hamuko](https://news.ycombinator.com/item?id=47018620)).
    - Rich-text entry is subtly broken ([swiftcoder](https://news.ycombinator.com/item?id=45286509)).
    - Teams is bad at writing and editing text ([rplnt](https://news.ycombinator.com/item?id=45289815)).
    - "Remind me about this" posts a public notice in the channel ([joshgachnang](https://news.ycombinator.com/item?id=47021497)).
14. **Pressure to reply, and after-hours pings, often from clients (3/5).**
    - Twist sells "no green dots" and no read receipts ([App Store](https://apps.apple.com/za/app/id1126800020?l=en-gb), [CRM.org](https://crm.org/news/twist-it-up-with-doists-team-chat-app)).
    - Agencies say always-on availability backfires ([The Digital Project Manager](https://thedigitalprojectmanager.com/project-management/always-on-availability-not-advantage/)).
15. **Calls and voice are weaker than they should be (3/5; Slack).**
    - Teams calls are rated better than Slack huddles ([nrclark](https://news.ycombinator.com/item?id=45292831)).
    - Group huddles are paywalled on Slack Free ([Slack help](https://slack.com/help/articles/27204752526611-Feature-limitations-on-the-free-version-of-Slack)).
    - Discord's voice rooms are praised ([Zapier](https://zapier.com/de/blog/slack-vs-discord/)).

## 2. Top 15 requested features or changes

1. **One inbox** for mentions, replies, DMs and invites ([AMA](https://slack.dev/?p=5197)).
2. **Catching up after time away**, e.g. separating direct mentions from group traffic ([AMA](https://slack.dev/?p=5197)). Slack has since shipped AI recaps ([Stanford IT](https://uit.stanford.edu/news/reclaim-your-time-new-slack-ai-features-arrive-march-25)).
3. **Finer notification control**: VIP, keyword, per-channel and working hours ([AMA](https://slack.dev/?p=5197), [ironmagma](https://news.ycombinator.com/item?id=38988026)).
4. **Full history at a fair price, or retention the team can set** ([Dock](https://news.ycombinator.com/item?id=46671952), [jms703](https://news.ycombinator.com/item?id=46672826)). One suggestion is short free-text retention plus unlimited "tagged" messages ([Xorlev](https://news.ycombinator.com/item?id=46672979)).
5. **Flat or team pricing** instead of per seat ([zelphirkalt](https://news.ycombinator.com/item?id=45288392), [pedalpete](https://news.ycombinator.com/item?id=46672945)).
6. **A better thread or topic model** ([Wilder7977](https://news.ycombinator.com/item?id=46675782), [Zulip G2](https://www.g2.com/products/zulip/reviews), [Simran-B](https://news.ycombinator.com/item?id=45287493)).
7. **Scheduled send**: a long-running Discord request ([Discord feedback](https://support.discord.com/hc/de/community/posts/13873673436183-Request-for-Scheduled-Messages)); Slack added it to threads in 2024 ([AlternativeTo](https://alternativeto.net/news/2024/7/slack-rolls-out-scheduled-send-feature-for-threads)).
8. **Turn a message into a task**, because tasks get buried in the flow ([Discord feedback](https://support.discord.com/hc/sv/community/posts/31936046360855-Add-a-To-Do-List-Feature-in-Group-Chats)). Linear built this as Asks and Slack-to-issue ([Linear](https://linear.app/docs/linear-asks)).
9. **Search that understands meaning, not just keywords** ([echelon](https://news.ycombinator.com/item?id=47287204), [Neowin](https://www.neowin.net/amp/five-things-i-hate-about-microsoft-teams/)).
10. **Always-open voice rooms like Discord's** ([AMA](https://slack.dev/?p=5197)).
11. **Clients can reply without adopting the tool**, e.g. by email ([G2 discussion](https://www.g2.com/discussions/32055-agiled-and-slack-the-use-of-in-house-and-client-communication), [Basecamp email replies](https://signalvnoise.com/svn3/launch-a-brand-new-way-to-work-with-clients-in-basecamp-3/), background).
12. **One view across workspaces and fast switching between them** ([Capterra p48](https://www.capterra.com/p/135003/Slack/reviews/?page=48), [theshrike79](https://news.ycombinator.com/item?id=49713632)).
13. **Durable, structured knowledge kept apart from the chat stream.**
    - PostHog closed its Slack community for a forum ([PostHog](https://posthog.com/blog/slack-closure), [HN](https://news.ycombinator.com/item?id=38987383)).
    - Discord's CEO wants more forum-style features ([TechCrunch](https://techcrunch.com/2025/05/23/discord-seeks-to-solve-a-problem-that-it-created/)).
14. **Data ownership: export, self-hosting, no training on our data** ([ExitPath](https://news.ycombinator.com/item?id=50547980), [HN 40383978](https://news.ycombinator.com/item?id=40383978)).
15. **Less presence pressure**: hide green dots and read receipts, show working hours and time zones ([Twist](https://apps.apple.com/za/app/id1126800020?l=en-gb), [Doist](https://www.todoist.com/es/inspiration/immediately-available)).

## 3. What small agencies and freelancers need

- **Hard walls between clients.**
  - An agency veteran explains why many agencies run one private Slack per client: it skips the client's security approval and avoids the "devastating" risk of showing one client another client's work.
  - The same person says Slack's pricing "never quite worked right" for agencies ([dbg31415](https://news.ycombinator.com/item?id=40814068)).
- **Clients won't install or log into anything new.**
  - Slack Connect is the reason one founder stays on a paid plan. Otherwise clients "they'd have to log in to another system or download a new client" ([memset](https://news.ycombinator.com/item?id=40814256)).
  - Talking to clients where you talk to colleagues beats email ([elAhmo](https://news.ycombinator.com/item?id=45286720)).
  - Slack only works when the other side also uses it ([Capterra](https://www.capterra.com/p/135003/Slack/reviews/?page=48)).
- **Slack Connect and guest costs, from Slack's own help pages.**
  - On Free, Slack Connect channels disconnect, outside contact drops to one-to-one DMs, and guests are deactivated ([Slack help](https://slack.com/help/articles/27204752526611-Feature-limitations-on-the-free-version-of-Slack)).
  - Guests exist only on paid plans. Multi-channel guests are billed as full members; single-channel guests are free, up to 5 per paid member ([Slack help](https://slack.com/help/articles/202518103-Understand-guest-roles-in-Slack)).
  - Shared channels normally need every organisation on a paid plan. This comes from secondary sources ([Weft](https://weft.day/guides/is-slack-connect-free/), [Marxx](https://marxx.ai/guides/how-to-use-slack-connect-with-clients)), so check it against Slack's pricing page.
- **Clients on Teams are painful.**
  - A consultant can't sign into several client Teams organisations at once (Microsoft's advice is separate private browser windows); on Slack it's one keystroke ([theshrike79](https://news.ycombinator.com/item?id=49713632)).
  - Contractors hit guest-invite dead ends and missing upload rights ([bibstha](https://news.ycombinator.com/item?id=49747310)).
- **Teams' pull is that it comes "free" with Microsoft 365**, so clients default to it ([calvinmorrison](https://news.ycombinator.com/item?id=46673362)).
- **History matters when contractors join mid-project**: bringing in third parties is painful when they need the past conversation ([friendzis](https://news.ycombinator.com/item?id=45286624)).
- **Boundaries and scope.**
  - One agency says clients messaged on Slack at all hours. It moved client communication to a project tool and reclaimed its weekends ([ReportGarden](https://reportgarden.com/post/client-communication-bell-curve-agency); vendor blog, not independent).
  - Client-portal vendors pitch structured requests as the cure for scope creep ([Moxo](https://www.moxo.com/blog/prevent-scope-creep-client-portal); marketing, unverified).
- **Freelancers on several client workspaces** want one view, not notifications from every workspace that each need a switch to read ([Capterra p48](https://www.capterra.com/p/135003/Slack/reviews/?page=48)).
- **Switching cost.** The network of client connections is the main thing keeping teams on Slack ([gtm1260](https://news.ycombinator.com/item?id=50554163), [pedalpete](https://news.ycombinator.com/item?id=46672945)).

## 4. What users would miss (switching blockers)

1. **Slack Connect's network of outside contacts.** This is the most-cited blocker ([CuriouslyC](https://news.ycombinator.com/item?id=47018439), [mbreese](https://news.ycombinator.com/item?id=47022002), [dbt00](https://news.ycombinator.com/item?id=47280999), [memset](https://news.ycombinator.com/item?id=40814256)). One dissenter has used Connect once in eight years ([gempir](https://news.ycombinator.com/item?id=47023449)).
2. **Slack's chat feel compared with Teams** — hard to describe, but missed ([dafelst](https://news.ycombinator.com/item?id=45284809), [jeremyjh](https://news.ycombinator.com/item?id=45288536), [jen20](https://news.ycombinator.com/item?id=47023100)).
3. **The API, bots and Workflows**, including for non-technical people ([gempir](https://news.ycombinator.com/item?id=47023449)).
4. **Searchable history as team memory.** One user's view is that the history *is* the product ([jcul](https://news.ycombinator.com/item?id=45294016)).
5. **Culture: custom emoji and reactions.** One team that moved to Teams says its culture suffered ([nchie](https://news.ycombinator.com/item?id=50664803); a 301-comment thread on [HN](https://news.ycombinator.com/item?id=50659640)).
6. **Mobile apps and reliable push notifications.** Alternatives are weak here ([bfelbo](https://news.ycombinator.com/item?id=45286317), [dizhn](https://news.ycombinator.com/item?id=45287248), [Mattermost G2](https://g2.com/products/mattermost/reviews?page=3), [Pumble Capterra](https://www.capterra.com/p/218055/Pumble/reviews/)).
7. **Fast workspace switching** with cmd-number ([theshrike79](https://news.ycombinator.com/item?id=49713632)).
8. **Zero cost when Teams comes with Microsoft 365** ([theshrike79](https://news.ycombinator.com/item?id=49713632)).

## 5. Opportunities for an integrated workspace

1. **Chat that turns into work.**
   - **Bet:** one gesture makes a message a task, note or event, keeping a backlink to the conversation.
   - **Evidence:** buried tasks (request 8), context loss (complaint 3), Linear's Asks, Basecamp's chat-beside-the-work model.
   - **Fit:** this is Moduo's linking spine, and Slack can't copy it without owning tasks and notes.
2. **Client rooms that need no install.**
   - **Bet:** per-client spaces with hard walls; clients join through a link or reply by email, and clients cost nothing.
   - **Evidence:** memset, dbg31415, the G2 email-reply request, Basecamp's email replies, Teams guest pain.
   - **Limit:** Slack Connect's network can't be beaten head-on. Win the clients who aren't on Slack, and treat a Slack or email bridge as a later option.
3. **Agency-shaped pricing.**
   - **Bet:** a flat or team price, free client and guest seats, full history.
   - **Evidence:** the 2025 hike, the $195k thread, the 40% hike, Slack billing guests and limiting Free history.
4. **Calm by default.**
   - **Bet:** one inbox for mentions and replies, catch-up after absence, working hours, no presence dots or read receipts unless a team opts in.
   - **Evidence:** the AMA requests, Microsoft's interruption data, Twist's positioning.
5. **Threads you can find again.**
   - **Bet:** a "conversations I'm in" list, topic titles, and replies that stay visible in the channel.
   - **Evidence:** Wilder7977, Zulip's praise, the Discord-reply requests.
6. **One search across chat, tasks, notes, mail and calendar**, with no history paywall.
   - **Evidence:** complaints 4 and 5, jcul's "history is the product".
7. **Resolve the retention split by promoting what matters.**
   - **Bet:** chat can stay light while decisions are pinned or promoted into notes that last.
   - **Evidence:** the PostHog forum move, jms703's wish not to turn chat into documentation, Xorlev's tagged-retention idea.
8. **A fast, light desktop app.**
   - **Evidence:** the bloat complaints (8). Moduo's Tauri build is a credible edge.
9. **Data trust as a feature.**
   - **Bet:** no training on customer data, easy export, AI only through MCP that users connect themselves.
   - **Evidence:** the AI-training backlash, ExitPath, the "AI forced" complaints. This matches Moduo's MCP-only AI stance.
10. **A drop-in voice room per project or client.**
    - **Evidence:** the AMA request for always-open voice rooms, Discord's voice praise, Slack's paywalled group huddles.

**What wasn't covered:**
- No Reddit content.
- No public Slack feature board exists; the AMA is the closest substitute.
- TrustRadius and the Discord feedback board were seen only in search snippets.
- Unverified figures were left out on purpose: a 41% agency-burnout statistic, Zulip's 93% claim, "275 interruptions a day", and portal ROI claims.
