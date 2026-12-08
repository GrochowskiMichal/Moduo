# Light CRMs: benchmark for Contacts v4

Research lane for the Contacts v4 re-plan. Fetched 2026-12-08 (night). Every claim carries the URL it came from; anything not confirmed tonight is in the "Unverified" list at the end. Quotes are verbatim and short.

Status: complete (2026-12-08). Sections 1–14 per tool, then Synthesis and Unverified at the end.

---

## 1. Attio

The "flexible data model" CRM. The closest thing to *Notion-shaped CRM done right*, and the reference point most newer tools compare themselves against.

**Object model.** People and Companies are on by default; Deals, Users and Workspaces are optional standard objects (the last two "for software businesses with product-led growth (PLG) motions"); plus custom objects. https://attio.com/help/reference/attio-101/attios-data-model/understanding-attio-data-model.md
A **list** groups records for a process; adding a record to a list creates a **list entry**, and "List attribute values live on the list entry" (so stage, owner-for-this-process etc. live on the entry, not on the person). The same record can sit in many lists, and even have several entries in one list (e.g. one per job application). Lists have table and kanban views; a Status attribute drives kanban columns, with time-in-stage and bulk-move. https://attio.com/help/reference/attio-101/attios-data-model/understanding-lists.md

**Record page.** Left detail panel ("Record Details", required) plus a "Lists" section showing each list the record is in with its first three list attributes; top-of-Overview **highlights** of up to six attribute widgets; AI **record summaries** at the top (on by default for Deals); tabs Overview, Activity, Notes, Tasks, Emails, Files plus relationship tabs (e.g. Team on Companies) that render linked records as a filterable table. Admin-configured per object, applies to everyone. https://attio.com/help/reference/managing-your-data/records/configure-record-pages.md
- Record page redesign (28 May 2026): name, key details and primary actions grouped top-left, attributes on the left, resizable sections, attribute search, comments open in a sidebar from the header, compact/standard list cards. https://attio.com/changelog/2026/record-page-redesign
- New activity timeline (29 Jun 2026): "now includes all task events: overdue, upcoming, and completed"; timeline filter by event type, remembered per object. https://attio.com/changelog/2026/new-activity-timeline

**Capture.** Email + calendar sync with three workspace-wide modes: All contacts / **Selective (default): "only for contacts your team has emailed"** or met (inbound-only senders don't get records, which filters spam and newsletters) / None. Companies auto-created per non-public domain; public providers (Gmail, Outlook.com) never create or link companies. Internal emails and events hidden by default. Admin **record suppression** by address/domain (Pro+) is separate from a user **blocklist** that hides communications. Email bodies private by default; Attio "defaults to sharing metadata (timestamps and participants) and subject lines". Send from Attio via Gmail or Microsoft 365, including mass sends personalised "using variables based on your Attio data"; sync is Gmail/Microsoft 365 only, no IMAP/SMTP. https://attio.com/help/reference/email-calendar/email-and-calendar-syncing.md

**Relationship intelligence.** System attributes: First / Last / Next interaction, First/Last email, First/Last/Next calendar interaction, **Connection strength** ("weighting the recency and frequency of the communication": ten emails last month beat ten emails a year ago) and **Strongest connection** ("The member of your workspace who has the strongest connection with a record"). https://attio.com/help/reference/attio-101/productivity/communications-intelligence.md

**AI + MCP.** Hosted MCP server, "Available on all plans", OAuth, respects workspace permissions. Read: records, notes, emails, meetings (emails/meetings read-only). Write: records, attributes, custom objects, views (filters/sorts/kanban), notes, tasks, lists and list entries. In-app assistant "Ask Attio" is separate and credit-metered. https://attio.com/help/reference/attio-ai/attio-mcp.md

**Pricing (fetched tonight, EUR).** Free €0 up to 3 seats, 50,000 records, 3 objects, 1 connected mailbox, 200 sends/month, workflows, up to 3 reports, 200 Ask Attio credits; no sequences (Pro+), private lists paid-only. Plus €35/mo annual (€45 monthly) incl. 1 seat, extra seats €31/€39, max 10 seats. Pro €85/€110 incl. 1 seat, extra seats €74/€93. Ultra €850/mo incl. 5 seats. https://attio.com/pricing
- Comparison table: "Access permissions" = Free "Everyone can view and edit", Plus "Workspace-wide", Pro "+ Team or person"; private lists Plus+; Teams (up to 10) Pro only; Reports 3 / 15 / 100; people enrichment on all plans, company enrichment deepens per tier; "Mobile apps" on all plans. https://attio.com/pricing
- Mobile app Activity tab (29 Apr 2026): "The full history of a record is now in your pocket". https://attio.com/changelog/2026/mobile-activity-feed

**Dedupe.** Prompts to merge when it detects duplicates "using domain for companies and email address for people"; at creation/import it prompts to update the existing record instead; merging combines list entries, notes, files, tasks, comments, call recordings, meetings and emails. https://attio.com/help/reference/managing-your-data/records/merge-and-delete-records.md

**Praise / complaints.** TechRadar (1 Jun 2026): "a breath of fresh air in a market dominated by rigid, legacy databases", but "Steep learning curve", it isn't a "plug-and-play" solution, and limited integrations. https://www.techradar.com/pro/software-services/attio-crm-review
- G2, Capterra and IndieHackers returned 403 tonight (not used).

**Take for Moduo.** The list-entry idea (process data on the membership, not on the person) is the cleanest answer to *one person, several pipelines*. Selective auto-create and public-domain rules are the right default capture policy. Highlights + left details + tabs + timeline is now the house style of modern CRMs.

---

## 2. Folk

A relationship CRM for small teams, strongest on capture (LinkedIn/WhatsApp/Gmail) and outreach. The closest product to what a 2–5 person agency would pick today.

**Object model.** People + companies live in **groups**. A group is "a database made up of contacts (people & companies)", and a contact "can belong to zero, one or more groups". Custom fields are per group: "proper to the group and are not shared across groups", so the same person can have a different stage/value in each group. https://developer.folk.app/core-concepts/groups.md
- **Deals are just a custom object type inside a group**: "There are no deal-specific endpoints"; "Deals" is a suggested name (could be Opportunities, Projects); linked people/companies "must already be in the group, or they are ignored"; stage is a plain `Status` custom field. https://developer.folk.app/core-concepts/deals.md
- Pipeline views are created per group; columns come from a **single select** field chosen as "Group by" (if none exists, a "Status" field is created and everything starts in "No status"); pipelines can model hiring, sales, deal flow, fundraising. https://intercom.help/folk-app/en/articles/6044821-create-custom-pipeline-views
- User view of deals: added as a column from a people/company table; one deal can link to several people and/or companies, and one contact can have several deals; deal template = Status, Deal value, Deal owner, Closed at; deal profiles have notes and tasks with @mentions; pipeline column header can show a sum of deal value; Zapier/Make can't create deals. https://help.folk.app/en/articles/9552366-track-deals

**Capture.** folkX Chrome extension under "Capture"; dedicated pages for LinkedIn, Gmail, Outlook and WhatsApp. https://www.folk.app/
- Mobile app "Contacts by folk" (16 Jul 2026), business-card scanner (31 Jul 2026), talk-to-text in the mobile app (25 Aug 2026). https://www.folk.app/changelog
- Dex (a competitor) calls folkX "genuinely one of the best browser extensions in the CRM category". https://getdex.com/blog/folk-crm-review/

**Dedupe.** Three tiers: exact matches auto-merged on import (name + email/phone/social URL); near-matches go to a "Duplicates" view (only shown when there are any) with the reason flagged, "merge all" or "Don't merge"; manual merge of 2+ contacts; star the primary value when several. https://intercom.help/folk-app/en/articles/5007403-manage-duplicates

**Follow-ups.** "Draft Follow-Up with AI" is a manual button on the contact/deal; it reads notes, past emails and pipeline stage; send now or schedule. No automatic trigger described. https://www.folk.app/articles/sales-follow-ups-folk-ai-crm
- Tasks shipped 6 Aug 2026; command panel and quick-add tasks 12 Nov 2026; Records page ("all of your people and companies") 3 Dec 2026. https://www.folk.app/changelog
- Tasks: "Every task lives on a contact, company or deal"; multiple assignees (only people with access to the record); **Public or Private** (private = assignees only); recurring weekday/week/2 weeks/month/quarter/year, next one auto-created on completion; due notification in-app + email, 8:00 in workspace timezone if no time; Tasks page grouped Overdue / Today / Upcoming / Done; overdue and due-today badges in table and pipeline views. No keep-in-touch cadence described. https://help.folk.app/en/articles/15869200-tasks

**AI + MCP (the 2026 story).** folk MCP launched 9 Jul 2026; interactions exposed to AI 1 Sep; bulk actions in MCP 20 Oct; enrichment via API/MCP 29 Oct; "Ask your CRM how it's going" = **dashboards built through MCP** 1 Dec 2026. https://www.folk.app/changelog
- "The CRM for the agent era" (6 Nov 2026): MCP "built to work at the speed of agents" plus a "relationship graph" linking people, companies and deals, fed by email, LinkedIn, calendars, calls, WhatsApp. https://www.folk.app/changelog/crm-for-agents

**Pricing (annual, per user/month).** No free plan; 14-day trial ("No credit card needed"). Standard $24: unlimited contacts, pipelines, groups and views, 1 synced mailbox/member, 2,000 bulk messages/member/month, 500 enrichments, AI fields, Follow-up + Research Assistants, MCP; no sequences, no Zapier, no REST API. Premium $48: sequences, 5 mailboxes, API + Zapier/Make. Enterprise from $80 (group-level permissions). https://www.folk.app/pricing
- Not a real conflict: Dex (updated 7 Jul 2026) says "Standard has no deals"; tonight's pricing page lists Pipelines on Standard. In folk a pipeline can be a kanban of *contacts* by a status field, while Deals are a separate object, so a *pipeline without a deal object* is possible. Whether the Deals object is on Standard tonight is unconfirmed. https://getdex.com/blog/folk-crm-review/

**Praise / complaints.** Trustpilot: "Highly intuitive user interface, easy workflows, excellent enrichment features" (3 Apr 2026) vs support/onboarding complaints: "there is zero communication from Folk about how to adopt our data" (22 May 2026). https://ie.trustpilot.com/review/folk.app
- G2 and Capterra blocked tonight.

**Take for Moduo.** folk proves a small-team CRM can be *contacts + groups + per-group fields + kanban by a select field* and still feel like a CRM. Its weakness (deals are second-class, fields don't travel across groups) is where Moduo's spine can do better. Its 2026 bet is MCP-first, the same bet Moduo makes.

---

## 3. Twenty

Open-source (AGPL) Attio-style CRM; ships fast (2.52.0 on 27 Oct 2026). Useful as a reference because its docs spell out mechanics the closed tools hide.

**Object model.** People, Companies, Opportunities plus unlimited custom objects; many-to-many relations via junction objects (2.45.0, 5 Oct 2026). https://twenty.com/releases · https://twenty.com/pricing

**Record page.** Built from **tabs** (like "tabs in a browser") and **widgets**: Fields group, single Field, Related records (as table, kanban, etc.), Emails, Calendar, Timeline, Tasks, Notes, Files, and a static Note shared across all record pages. Configurable per object type; related-record widgets editable inline unless "Allow editing" is turned off. https://docs.twenty.com/user-guide/layout/capabilities/record-pages.md
- Recent: related records shown two relationships away (2.28.0); related records as table/kanban/calendar/grouped table (2.26.0); Call recordings widget on person/company/opportunity (2.49.0); emails and meetings linkable to a deal by hand (2.51.0); "An email sent from a record is now linked to that record" (2.52.0). https://twenty.com/releases

**Capture (clear rules worth copying).** Email auto-creation: **Sent and Received / Sent / None**. By default "internal emails (where all participants share your domain) are not synced to protect privacy" unless an admin turns on Sync Internal Emails. Calendar auto-creation creates contacts for meeting participants not in the CRM, or links only existing contacts when off. Visibility shared with the workspace: email **Metadata / Subject and metadata / Everything**; calendar **Everything / Metadata**. https://docs.twenty.com/user-guide/calendar-emails/overview.md
- Google, Microsoft 365 or any IMAP/SMTP; pick synced folders; block senders/domains; "You can send emails directly from Twenty." https://docs.twenty.com/getting-started/core-concepts/calendar-and-email.md

**AI.** 2.0.0 (21 Apr 2026) added agents in workflows (write emails, enrich records) and MCP ("expose your workspace to any MCP-compatible client"); AI-built dashboards (2.20.0); agents get their own pages (2.46.0); Microsoft Teams call transcripts (2.51.0). https://twenty.com/releases

**Pricing (annual, per user/month).** Pro $9 ("A custom agentic CRM for one team"; Admin/Member roles only); Organization $39 (custom roles "down to fields and rows", row-level permissions, SSO, audit logs); Enterprise from $50k/yr. 30-day cloud trial; "Self-hosting the open source core is free." All tiers: unlimited custom objects, workflows + AI agents, Google/Microsoft sync, REST/GraphQL, webhooks, MCP. https://twenty.com/pricing

**Praise / complaints.** Marmelab benchmark (Jan 2026; author makes the competing Atomic CRM and says it is "not neutral"): Twenty scored 9/10, codebase "clean and well-documented", but the "contaminating license" (AGPL) and bland list UI, no tags, no charts at the time. https://marmelab.com/blog/2026/01/09/open-source-crm-benchmark-2026.html

**Take for Moduo.** Twenty's record page = tabs of widgets, where related records can render as table, kanban or calendar. That is the same idea as Moduo's roll-ups, but configurable. Its three-step auto-create and three-step visibility settings are the clearest public spec of capture rules.

---

## 4. Day.ai (AI-native)

No longer pitched as a CRM on its homepage: a "context graph and agent control plane" for go-to-market teams, tagline "scale your company brain". Its graph ("Customer Memory") is built from "automatically permissioned ingestion" of email, calendar, meetings and Slack. Named **agents** with roles (e.g. pipeline analyst, meeting prep, renewal radar) run on events, schedules or request: inbox triage, stale-deal nudges, morning briefings; each agent "reports to" a person; audit trail; nothing goes out without approval. https://day.ai/

**Pricing = per agent, not per seat:** "No per-seat fees, no usage-based pricing." Free $0 (Gmail + Calendar ingestion, meeting recording clips, search/share/create contacts, 0 skill slots); Turbo $24/agent/mo (tasks, email drafts, lists and relationships, 2 skill slots); **Professional $60 (pipeline and opportunity management, custom properties and views, sequences, 5 skills)**; Executive $200; Super $800 (annual only). Colleagues join free once one Professional agent exists. https://day.ai/pricing
- So in Day.ai, pipelines/opportunities are a paid upgrade on top of a free "memory" of contacts and meetings.

**MCP.** Listed in Claude's connector directory: "an AI-Native CRM that transforms emails, chats and meetings into richly-structured CRM data". Tools include read_crm_schema, read_object_history, search_related_objects, create_or_update_person_organization, create_or_update_opportunity, create_or_update_pipeline_stage, **analyze_before_create_or_update**, create_custom_property, create_email_draft, send_email, create_page, create_view, create_chart, create_action, send_notification. https://claude.com/connectors/day-ai

**Reviews.** MakerStack (31 Aug 2026, 8.3/10): "There is no empty record sitting there waiting for a rep to fill it in"; weaknesses: "Integration depth and historical reporting are still thin", light outbound sequencing, skill slots capped. Best for founder-led teams on Google Workspace. https://makerstack.co/reviews/day-ai-review/

---

## 5. Lightfield (AI-native)

Tome's pivot (founders Keith Peiris, Henri Liriani) into an AI-native CRM for founder-led sales; not schema-less: ingested data populates preconfigured schemas that teams can customise, and when a field is added it **re-analyses up to two years of history to backfill it**; suggested record updates need human approval (Contrary, 14 Nov 2025; paraphrase). Quote: "We're not selling you CRM bookkeeping." https://research.contrary.com/report/lightfield

**Product tonight.** "CRM engineered for the future"; it "updates itself from every customer interaction"; "A record that updates itself"; captures email, calendar, Slack, LinkedIn; custom objects and relationships; a "temporal context graph" keeping history of how data changes; agents build target lists from signals, draft outbound for review, run sequences, review deals against a qualification framework and recommend next step, answer pipeline/churn/forecast questions. Records readable/writable via **API, MCP and CLI**; two-way sync with Salesforce/HubSpot. https://lightfield.com/

**Pricing (moved upmarket).** Per workspace, annual: Pro $999/mo (5 "capture seats" = meeting recording and transcription, unlimited viewer seats, up to 250,000 records, workflows, sequences, dashboards, workspace credits for agent work); Growth $2,999/mo; Enterprise custom ("Permissions by object and record", SSO). The pricing page shows no free tier; the homepage links a free trial and a demo request. https://lightfield.com/pricing · https://lightfield.com/
- Alphr (5 Oct 2026): "may be too much for small teams and startups with limited budgets"; Alphr gives a start price of $89 per user per month, but tonight's pricing page shows no per-user tier, only $999/mo per workspace for Pro, labelled "For small customer-facing teams". The two sources conflict; the pricing page is newer. https://www.alphr.com/how-does-lightfield-ai-measure-up-as-a-crm/

---

## 6. Clarify (AI-native)

"the Full-Stack AI CRM for fast-moving GTM teams" (meta description): syncs email and calendar, records calls (summaries + suggested next steps, updates deals), native enrichment waterfall; **custom fields created by naming them**: AI picks the type, writes its instructions and autofills it; "Rep" agent briefs meetings, tracks deals, drafts follow-ups, captures tasks. https://www.clarify.ai/

**Pricing.** "Unlimited seats on every plan." Free $0: 1k credits/mo, 20k records, 3 objects, 1 campaign, AI agent, deal + meeting intelligence, call recorder, waterfall enrichment. Starter $40/mo annual ($50 monthly) for 5k credits, 250k records, custom objects (2). Growth from $1,000/mo. "Meeting recording is never credit-gated"; a meeting summary costs 30 credits; AI pauses at zero credits. https://www.clarify.ai/pricing

**MCP.** Claude connector "Query your CRM. Create records. Ask anything."; tools include get-schema, get-records, create-records, update-records, **merge-records**, query-data, add-comment, find-leads, import-leads, lists, campaigns, custom objects, fields, and agents (create-or-update-agent). https://claude.com/connectors/clarify

**Take for Moduo (trio).** The AI-native trio converges on: capture everything automatically, keep the record *self-updating*, put a human approval step before AI writes, and price agents/credits rather than seats. All three expose MCP servers whose tool lists are a ready-made checklist (schema read, related-object search, object history, analyse-before-write, merge, comment, views/charts). Moduo can get most of the value without a built-in model by (a) capturing interactions itself (Mail, Calendar, Chat are already Moduo modules), (b) exposing equivalent MCP tools, and (c) giving AI-written changes a visible "suggested" state the user approves.

---

## 7. Pipedrive

The deal-first classic: everything is organised around a visual pipeline of deals; people and organisations hang off deals.

**Deal record.** Detail view = sidebar + History. Sidebar **Summary** always on top: deal score, value and products, revenue metrics, label, **probability**, **expected close date**, contact person, organisation; admins reorder it ("Changes made to the summary section apply to all users"); field search bar; sections can be hidden/reordered. A **deal progress bar** shows the current stage and "the number of days it took to complete each stage". History tabs filter notes, activities, emails, files, documents, invoices, plus a **Changelog** of stage/value/label/contact/close-date/field changes. Hover cards on person, org and owner names. https://support.pipedrive.com/en/article/deal-detail-view.md

**Rotting.** Per stage, toggle "Rotting in" N days; the pipeline "will visually notify you of any deals that you haven't updated for longer than the defined rotting period". Timer resets on done activities, notes, files, email send/receive. https://support.pipedrive.com/en/article/the-rotting-feature.md

**Pricing (EUR, annual, per seat; page served in Polish tonight).** Lite €14 (leads, pipeline, calendar, AI reporting, 500+ integrations, Nova meeting intelligence); Growth €39 (**full email sync with open/click tracking, automations and sequences**, forecast reporting, scheduling, contact timeline); Premium €59 (LeadBooster, lead scoring + enrichment, AI email tools, e-signatures); Ultimate €79. Free 14-day trial, no free plan; Lite imports from spreadsheets or another CRM; group and individual permissions at Premium. https://www.pipedrive.com/pricing (the `/en/pricing` URL returned 403)

**Praise / complaints.** Trustpilot 4.4/5 (3,475 reviews): onboarding staff praised; complaints are billing and support: "The customer service is faceless and chatbots." (11 Nov 2026). https://www.trustpilot.com/review/pipedrive.com

**Take for Moduo.** Rotting (a stage-specific idle threshold shown as a red card) and the stage progress bar with days-per-stage are the cheapest, most-loved deal affordances. Pipedrive puts email sync and tracking behind the second tier.

---

## 8. HubSpot (Free + Starter)

**Free (tonight).** "You can add up to 2 users to your free account."; "You can add 1,000 contacts, and your free access has no time limit."; 1,000 records cap on other standard objects; Gmail/Outlook connect; 3 email templates and 3 snippets; one HubSpot-branded meetings link; 10 dashboards. **Starter**: from $7/seat/mo for new customers paying annually upfront ($10 month-to-month; normally $20); up to 15 pipelines across object types; 50 sales workflows; 10,000 templates; 1,000 meeting links; 30 dashboards; calling minutes; Agent Builder. https://www.hubspot.com/pricing/crm
- Note: the free CRM is far tighter than its old reputation (2 users, 1,000 contacts). The page is JS-rendered; figures read twice tonight via the fetch tool (same URL), not byte-checked.

**Record layout.** Header with up to five "Displayed properties", activity buttons, Actions menu; centre tabs **Overview / Activities / Revenue / Intelligence** (Overview has an AI "Summary" and a "Health" section; Activities = engagement timeline); right sidebar with "About this [object]" card, **Associations** previews of linked records, Attachments. "Summarize" action uses Breeze Assistant. https://knowledge.hubspot.com/records/understand-the-default-record-layout

**Praise / complaints.** Trustpilot 1.4/5 (~1,200 reviews): "Month-to-month billing does not mean month-to-month cancellation." (13 Nov 2026); "Just to upgrade one person they force you to upgrade your entire team!" (12 Nov 2026); "this is way to complicated for a small business." (13 Nov 2026). https://www.trustpilot.com/review/hubspot.com

**Take for Moduo.** HubSpot is the *what small teams flee from* reference: tier jumps, seat-forced upgrades, complexity. Its record layout (properties header, Overview/Activities tabs, associations sidebar) is the template everyone copies.

---

## 9. Capsule

Simple, long-lived SMB CRM; contacts + opportunities (sales pipelines) + **projects** (delivery boards), which maps well onto an agency.

**Pricing (per user/month, annual; monthly in brackets).** **Free for up to 2 users: 250 contacts, 5 custom fields, 1 sales pipeline**, no AI or automations. Starter $18 ($22) "Ideal for teams of 1-5": 30,000 contacts, email templates, shared mailbox, "AI Pipeline Generator", custom activity types. Growth $36 ($40): 5 pipelines, 5 project boards, "Workflow Automations", "Email Sync (Outlook & Gmail)", team access controls, "AI Connectors", "AI Enrichment & Summaries". Advanced $54 ($60): 50 pipelines/boards. Ultimate $72 ($75). Growth's "AI Connectors" = ChatGPT or Claude "through our official connectors or Custom MCP"; contacts and opportunities import "from a spreadsheet". https://capsulecrm.com/pricing/

**Projects + task templates.** Projects are for delivery after a sale ("Track tasks, deadlines, and project updates against your contact records"); tasks link to "deals, projects, and contacts"; task templates are "structured task lists for repeatable work" (e.g. onboarding). https://capsulecrm.com/features/tracks
- Projects docs cover boards with stages, adding contacts to a project, a responsible person, "Linking Projects to Opportunities", storing emails on projects, "Tasks and Tracks". https://capsulecrm.com/support/projects-and-events/

**Praise / complaints.** Trustpilot 4.5/5 (69): "I love how simple it was to set up, link my email and connect my Xero accounts." (30 Nov 2026); "I can't bulk update records, for example changing one field for all at once." (12 Oct 2026). https://www.trustpilot.com/review/capsulecrm.com

**Take for Moduo.** Capsule's sale → project hand-off, with the same contacts linked to both, is exactly an agency's lifecycle. Moduo already has Tasks projects; a deal that "becomes" (links to) a Tasks project is the natural equivalent.

---

## 10. Copper

Google-Workspace-native CRM, now explicitly positioned for "relationship-focused service businesses" (agencies, consultancies).

**Product.** "The CRM that helps you be there for your clients, every step of the way"; runs inside Gmail and Google Calendar; captures contact details and logs emails and meetings automatically; drag-and-drop pipelines with automatic emails/reminders on stage change; "AI-powered flags and alerts" for slipping deals; closed deals become projects for delivery and onboarding. https://www.copper.com/

**Pricing (per seat; annual/monthly).** Basic $23/$29 (2,500 contacts; pipelines, task automation, project management, contact enrichment); Professional $59/$69 (15,000 contacts; workflow automation, bulk email, reporting, integrations); Business $99/$134 (unlimited; email series, custom reports). "Start free, no credit card required" (trial). Feature list also names a Chrome extension, LinkedIn ("Add contacts from LinkedIn to Copper in 1-click"), a mobile app, "Team permissions" ("Restrict access to records and reports") and data import/export, with no tier stated. https://www.copper.com/pricing
- Chrome Web Store listing hit a Google consent wall tonight (not used).

**Praise / complaints.** Trustpilot 4.2/5 (337): "If you're looking for a CRM that just works, Copper is it." (17 Apr 2026) vs billing: "Copper still charged us for an additional full year" (11 May 2026). https://www.trustpilot.com/review/copper.com

**Take for Moduo.** Copper validates the *CRM that lives where the email and calendar already are* model and the deal → project hand-off for service businesses. Moduo owns Mail and Calendar, so it can go further than an extension can.

---

## 11. Streak

CRM inside Gmail: "Streak lives in your inbox."

**Model.** Pipelines of **boxes** (deals); emails filed into boxes; each email tagged with its pipeline and stage, visible from the inbox; Contacts and Organizations tabs in the Gmail sidebar; email activity logged automatically across the team; thread splitter; "magic columns" such as "Last interaction" and "Days in stage"; "AI data entry keeps deals up to date"; MCP to Claude/ChatGPT (search deals, create tasks, update records, analyse pipelines, build reports); mobile app. https://www.streak.com/

**Pricing (per user).** Pro $49 annual / $59 monthly ("a full CRM in Gmail, with unlimited pipelines and records", mail merge, 20 AI credits); Pro+ $69/$89 (reports, automations, 150 AI credits; 14-day trial); Enterprise $129/$159. **"The free plan does not include CRM pipelines"**: free is email tools only (tracking, snippets, 50 mail-merge sends/day). https://www.streak.com/pricing

**Praise / complaints.** Trustpilot 2.5/5 from 13 reviews, none in the last 12 months; older complaints about tracking accuracy ("Tracking views are incorrect and fake", May 2025) and removal of the free CRM. https://www.trustpilot.com/review/streak.com

**Take for Moduo.** Streak's best idea for Moduo Mail: show a thread's CRM context (which deal, which stage) right on the thread in the inbox, and let one thread be filed to a deal with one gesture.

---

## 12. Close (brief)

Calling-and-email-first sales CRM for small inside-sales teams. **Solo $9/mo annual ($19 monthly), "1 user only"**, up to 10,000 leads, built-in calling, email/SMS, dashboards, AI credits, MCP; Essentials $35/$49 ("Unlimited users & leads", open tracking, team reporting); Growth $99/$109 (workflows/sequences, bulk email, power dialer, AI "Auto Updates"); Scale $139/$149. 14-day trial. https://www.close.com/pricing
- **MCP on every plan**, server `https://mcp.close.com/mcp`, OAuth, sees only what the user can see; the user picks an access level per connection: **Read / Read & write ("leads, tasks, notes and deals") / Full access (plus "deletes")**. Example tools: find_leads, find_opportunities, activity_search, aggregate_objects, create_task, create_note, update_opportunity, create_draft_email, fetch_meeting_transcript. https://close.com/mcp

**Take for Moduo.** Close's per-connection access level (read / read-write / full incl. deletes) is a good pattern for Moduo's MCP connector settings.

---

## 13. Notion CRM templates (brief)

Notion sells CRM as templates on linked databases: "Notion's linked databases keep everything connected"; boards, timelines, calendars; "No more SaaS sprawl!". The CRM page says nothing about email sync, Notion Mail, automations or meeting notes linked to deals. https://www.notion.com/use-case/crm
- Notion's own "Sales CRM" template: 4.85 from 900+ ratings; one reviewer complained the video showed features that "dosn't exist on the template". https://www.notion.com/templates/sales-crm

**Take for Moduo.** Notion is the *build-your-own CRM* baseline and Moduo's product brief rules out Notion-style databases. The gap Notion leaves (no automatic email/calendar capture onto the record) is exactly what Moduo's spine can fill.

---

## 14. ClickUp CRM (brief)

clickup.com/features/crm and help.clickup.com both returned 403 tonight; nothing verified. Search snippets suggest ClickUp models CRM as lists of tasks with custom fields (Email field, dropdown stage). See Unverified.

**Take for Moduo.** The *CRM = tasks with fields* approach is what Moduo should *not* do: contacts and deals must be first-class records, with tasks as follow-ups linked to them.

---

## Adjacent: Dex keep-in-touch (personal CRM, for the reconnect widget)

Not on the tool list, but the cleanest public spec of a keep-in-touch cadence (relevant to Moduo's personal contacts and "reconnect" widget). Frequency set per contact, by drag on a Keep-in-Touch page, by shortcut, or in bulk on a group/view. Next reminder = last interaction + frequency (no interaction: today + frequency); sent and received messages count the same; mark done (hover check or `E`) restarts from today; snooze to a date; one email (morning of) + push, **no repeat nagging**; overdue shown in red on an Upcoming tab; reminders don't create calendar events. https://getdex.com/docs/workflows/keep-in-touch

---

# Synthesis

## 1. Feature matrix

Legend: ✓ = confirmed tonight on the cited page · ◐ = partial / paid tier only / limited · ✗ = confirmed absent · ? = not verified tonight (do not read as absent). Sources are the URLs in each tool's section above. ClickUp is left out (403 on every page).

| Capability | Attio | Folk | Twenty | Pipedrive | HubSpot F/S | Capsule | Copper | Streak | Day.ai | Lightfield | Clarify | Close | Notion |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| People + companies | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ◐ DIY |
| Deals / opportunities object | ✓ opt-in | ✓ custom-object type | ✓ | ✓ core | ✓ | ✓ | ✓ | ✓ boxes | ◐ Professional+ | ✓ | ✓ | ✓ | ◐ template |
| Custom objects | ✓ (3 on Free) | ✓ | ✓ unlimited | ? | ? | ? | ? | ? | ◐ custom properties | ✓ | ✓ (3 Free / 5 Starter) | ? | ✓ databases |
| Stage per membership without a deal (list entry / per-group field) | ✓ list entries | ✓ group fields | ◐ junction objects | ? | ? | ? | ? | ? | ? | ? | ? | ? | ◐ DIY |
| Kanban pipeline view | ✓ | ✓ | ✓ | ✓ | ? | ◐ project boards | ✓ | ✓ | ◐ views Professional+ | ? | ? | ? | ✓ boards |
| Saved views with filters | ✓ views (filters, sorts) | ✓ groups & views | ◐ views | ? | ? | ? | ? | ? | ◐ Professional+ | ? | ◐ lists | ? | ✓ |
| Private vs shared lists/views | ✓ private lists paid | ◐ group perms Enterprise | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| Email + calendar sync to record timeline | ✓ | ✓ | ✓ | ◐ Growth+ | ✓ connect | ◐ Growth+ | ✓ | ✓ Gmail | ✓ | ✓ | ✓ | ✓ | ? |
| Auto-create contacts with stated rules | ✓ 3 modes | ? | ✓ 3 modes | ? | ? | ? | ◐ | ? | ✓ | ✓ | ◐ | ? | ? |
| Browser extension / LinkedIn capture | ? | ✓ folkX | ? | ? | ? | ? | ✓ Chrome ext. + LinkedIn 1-click | ✓ in Gmail | ? | ◐ LinkedIn | ◐ LinkedIn Starter | ? | ? |
| Business card / mobile capture | ◐ mobile app | ✓ card scanner | ? | ? | ? | ? | ? | ◐ mobile app | ? | ? | ? | ? | ? |
| Dedupe / merge | ✓ prompt on create | ✓ 3-tier | ? | ? | ? | ? | ? | ? | ◐ analyse-before-write tool | ? | ✓ merge tool | ? | ? |
| CSV / spreadsheet import | ? | ✓ file import | ? | ✓ spreadsheets | ? | ✓ spreadsheet | ✓ data import | ? | ? | ✓ CSV (Contrary) | ◐ import-leads tool | ? | ? |
| Enrichment | ✓ | ✓ credits | ◐ via agents | ◐ Premium | ? | ◐ Growth | ✓ | ? | ? | ◐ Growth | ✓ waterfall | ? | ? |
| Relationship strength / last interaction | ✓ strength + strongest teammate | ? | ? | ◐ last update (rotting) | ? | ? | ? | ✓ Last interaction column | ? | ? | ? | ? | ? |
| Deal value · probability · rotting · stage time | ◐ time in stage | ◐ value, status, closed at | ? | ✓ all four | ? | ? | ◐ AI slipping flags | ◐ Days in stage | ? | ◐ AI deal review | ◐ AI stage updates | ? | ◐ DIY |
| Tasks / follow-ups linked to records | ✓ | ✓ recurring, private | ✓ | ✓ activities | ? | ✓ | ✓ | ◐ via MCP | ✓ Turbo+ | ? | ✓ AI-captured | ✓ | ? |
| Keep-in-touch cadence | ? | ◐ recurring tasks | ? | ? | ? | ◐ recurring reminders | ? | ? | ? | ? | ? | ? | ? |
| Send email from record + templates | ✓ | ✓ | ✓ | ✓ Growth | ✓ 3 templates Free | ✓ Starter | ✓ | ✓ | ✓ drafts + send | ✓ | ✓ | ✓ | ? |
| Bulk send / sequences | ✓ mass send; sequences Pro | ✓ bulk Standard; sequences Premium | ? | ✓ Growth | ◐ marketing email 2,000/mo Free | ? | ◐ Pro / Business | ✓ mail merge | ◐ Professional+ | ✓ | ✓ campaigns | ◐ Growth | ? |
| Email open tracking | ? | ? | ? | ✓ Growth | ? | ? | ? | ✓ | ? | ? | ? | ✓ Essentials | ? |
| Owners / assignment | ? | ✓ deal owner, task assignees | ? | ✓ deal owner | ? | ? | ? | ? | ◐ agent reports to a person | ? | ? | ? | ? |
| Permissions / private records | ◐ team/person Pro | ◐ private tasks; group perms Ent. | ◐ row-level Org | ◐ Premium | ? | ◐ Growth | ◐ team permissions | ◐ per pipeline | ? | ◐ Enterprise | ◐ Growth | ◐ Scale | ? |
| Comments / @mentions on records | ✓ | ✓ in deal notes | ? | ? | ? | ? | ? | ? | ? | ? | ✓ via MCP | ? | ? |
| Reporting / dashboards | ✓ 3/15/100 | ✓ incl. via MCP | ✓ AI-built | ✓ | ✓ 10 Free | ◐ Growth | ◐ Pro | ◐ Pro+ | ◐ thin | ✓ | ? | ✓ | ? |
| Automations / workflows | ✓ | ◐ credits; Zapier Premium | ✓ | ✓ Growth | ◐ Starter 50 | ◐ Growth | ✓ | ◐ Pro+ | ✓ agents | ✓ | ✓ | ◐ Growth | ? |
| MCP server | ✓ all plans | ✓ all plans | ✓ | ? | ? | ◐ Growth (connectors + custom MCP) | ? | ✓ | ✓ | ✓ | ✓ | ✓ all plans | ? |
| In-app AI (summaries / agents) | ✓ | ✓ | ✓ | ✓ | ✓ Breeze | ◐ Growth | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ◐ |
| Mobile app | ✓ | ✓ (Jul 2026) | ? | ? | ? | ? | ✓ | ✓ | ? | ? | ? | ? | ? |
| Free tier | ✓ 3 seats | ✗ trial | ◐ self-host only | ✗ 14-day trial | ✓ 2 users / 1,000 contacts | ✓ 2 users / 250 contacts | ✗ trial | ◐ email tools only | ✓ capture only | ✗ trial | ✓ | ✗ trial | ? |
| Entry paid price (per seat/mo, annual) | €35/workspace +€31/seat | $24 | $9 | €14 | $7 promo ($20 list) | $18 | $23 | $49 | $24/agent | $999/workspace | $40/workspace, unlimited seats | $9 Solo (1 user) | ? |

## 2. The light-CRM floor (December 2026)

Split by how much of the matrix confirms it. "?" cells are unverified, not absent, so the second group is probably more common than it looks.

**Confirmed on most tools (9+ of 13 columns, counting paid tiers):**
1. **People + companies + a deal-like thing with stages.** Stages can be a plain status field (folk) or a deal object (everyone else).
2. **Email and calendar captured onto the record**, with a timeline that also shows notes, tasks and meetings. Activity is no longer logged by hand.
3. **Send from the record** with templates.
4. **Tasks that live on a record** (9 of 13 confirmed, Streak partial), with due dates and reminders. A follow-up is a task.
5. **Some reporting / dashboards** and **some automation**, often on the second tier.
6. **In-app AI or an MCP server.** MCP is confirmed on 8 of 13 and on every plan at Attio, folk and Close. In 2026 MCP is table stakes, not a differentiator.

**Confirmed on several, likely expected (4–8 of 13):**
7. A **kanban pipeline** (7 confirmed) plus **saved filtered views** (3 confirmed, 3 partial).
8. **Bulk/merge sending** or sequences, usually a paid tier.
9. **Enrichment** and **CSV import**.
10. A **free or cheap entry for 2–3 people**: Attio Free (3 seats), HubSpot Free (2 users), Capsule Free (2 users), Clarify Free (unlimited seats).

**Confirmed on only a few, but worth matching:** duplicate prevention and merge (Attio, folk, Clarify), mobile app (Attio, folk, Copper, Streak), relationship strength / last interaction (Attio, Streak), per-stage rotting (Pipedrive).

## 3. Overkill (what small teams push back on)

From reviews fetched tonight (thin evidence: G2/Capterra/Reddit were blocked or not found):
- **Complexity and setup burden.** HubSpot: "this is way to complicated for a small business." (Trustpilot). Attio: "Steep learning curve"; "the blank-slate setup requires some upfront brainpower" (TechRadar).
- **Tier and seat traps.** HubSpot: "Just to upgrade one person they force you to upgrade your entire team!"; month-to-month billing that can't be cancelled month-to-month (Trustpilot).
- **Price aimed at sales orgs.** Lightfield (now $999/mo per workspace on its pricing page; Alphr cited $89 per user in October): "may be too much for small teams and startups with limited budgets" (Alphr).
- **Sales-floor machinery** that only shows up in higher tiers and in sales-team tools: power/predictive dialers, live call coaching (Close Growth/Scale), lead scoring and routing, e-signatures, sandbox accounts (Pipedrive Premium/Ultimate), forecasting. *Inference from pricing pages, not from reviews:* none of this is in the light-CRM floor above, and none is something an agency of 2–5 would ask for.
- What they *do* ask for is small and practical: bulk edit (Capsule review: "I can't bulk update records"), working tracking (Streak reviews), human support during import (folk reviews).

## 4. Ten interaction patterns worth stealing

1. **Process data lives on the membership, not the person** (list entry with its own stage/fields; one person in many lists). Attio: https://attio.com/help/reference/attio-101/attios-data-model/understanding-lists.md
2. **Selective auto-create**: only people you have emailed or met; no companies from Gmail/Outlook domains; internal mail hidden. Attio: https://attio.com/help/reference/email-calendar/email-and-calendar-syncing.md
3. **Three-step sharing of captured mail**: Metadata / Subject and metadata / Everything (and Everything / Metadata for events). Twenty: https://docs.twenty.com/user-guide/calendar-emails/overview.md
4. **Connection strength + "strongest connection" teammate** computed from recency and frequency, plus first/last/next interaction fields. Attio: https://attio.com/help/reference/attio-101/productivity/communications-intelligence.md
5. **Rotting**: per-stage idle threshold turns the card red; any real activity resets it. Pipedrive: https://support.pipedrive.com/en/article/the-rotting-feature.md
6. **Stage progress bar with days spent per stage** plus a changelog of stage/value changes. Pipedrive: https://support.pipedrive.com/en/article/deal-detail-view.md
7. **A Duplicates view that exists only when there are duplicates**, shows why each group was flagged, and offers "Don't merge". Folk: https://intercom.help/folk-app/en/articles/5007403-manage-duplicates
8. **Every task lives on a record; recurring tasks spawn the next one on completion; Public/Private per task.** Folk: https://help.folk.app/en/articles/15869200-tasks
9. **Up to six pinned highlights atop the record** plus a short AI summary, with the full detail panel beside them. Attio: https://attio.com/help/reference/managing-your-data/records/configure-record-pages.md
10. **CRM context on the email thread itself** (which deal, which stage, file the thread with one action). Streak: https://www.streak.com/

Runners-up: keep-in-touch from last interaction, where done (`E`) restarts the clock, there is one reminder and no nagging, and overdue shows in red (Dex, off the tool list but the cleanest spec for the reconnect widget: https://getdex.com/docs/workflows/keep-in-touch); record page as tabs of widgets, where related records render as table/kanban/calendar (Twenty, https://docs.twenty.com/user-guide/layout/capabilities/record-pages.md); MCP access level chosen per connection, Read / Read & write / Full (Close, https://close.com/mcp); deal → delivery project hand-off with the same contacts (Capsule, https://capsulecrm.com/support/projects-and-events/; Copper, https://www.copper.com/).

## 5. What is genuinely new in 2026, and what it means for MCP-only Moduo

**New:**
- **MCP everywhere, including free tiers** (Attio "Available on all plans"; folk on Standard; Close on Solo). Vendors now ship MCP features in their changelogs: folk built "Dashboards directly through MCP" (1 Dec 2026) and bulk actions via MCP (20 Oct 2026). https://www.folk.app/changelog
- **AI-native, self-updating records.** Day.ai, Lightfield and Clarify build the CRM from captured email, calendar, meetings and Slack: "There is no empty record sitting there waiting for a rep to fill it in" (MakerStack on Day.ai). Lightfield backfills a new field across two years of history, and suggested updates need approval (Contrary). Clarify creates a field from just a name and the AI fills it in.
- **Agents as named teammates** with roles, schedules and an audit trail, each one reporting to a human (Day.ai), and **pricing per agent or per credit instead of per seat** (Day.ai "No per-seat fees"; Clarify "Unlimited seats on every plan").
- **Agent-safety tools in MCP surfaces**: Day.ai's `analyze_before_create_or_update`, `read_object_history`, `read_crm_schema`; Clarify's `merge-records`, `get-schema`; Close's per-connection access levels.

**Implications for Moduo (MCP-only, no built-in model):**
1. **Capture is Moduo's moat, not AI.** The AI-native CRMs spend their effort ingesting email, calendar and meetings. Moduo already owns Mail, Calendar, Chat, Tasks and Notes, so the spine can make records fill themselves with no model at all. Auto-linking with Attio/Twenty-style rules is the core work.
2. **Compute the signals deterministically**: last, next and first interaction, connection strength (recency × frequency), strongest teammate, days in stage, rotting and keep-in-touch due. None of these needs a model, and they are what the AI-native tools present as "intelligence".
3. **The MCP surface should match the AI-native tool lists**: read schema, search related records, read a record's history/timeline, propose-then-write (an *analyse before write* or dedupe check), merge, comment, create views/dashboards, draft (not send) email. An external agent then does what Day.ai's built-in agents do.
4. **Give agent writes a visible "suggested" state** (approve or reject on the record), the way Lightfield and Day.ai do. This is the trust layer, and an MCP-only product needs it most, because the writer is always someone else's model.
5. **Don't price or build around seats of sales reps.** The small-team expectation is now free for 2–3 people and cheap above that (Attio Free, Clarify unlimited seats).

---

## Unverified / not reachable tonight

- **Blocked (403 or consent wall), not used:** G2, Capterra, IndieHackers (Attio/folk reviews); `pipedrive.com/en/pricing` (the `/pricing` URL worked, in Polish); clickup.com/features/crm and help.clickup.com (all ClickUp claims unverified); Chrome Web Store (Copper extension).
- **Folk:** whether the Deals object is on the Standard plan (Dex says no as of Jul 2026; pricing lists "Pipelines"). No keep-in-touch cadence found; the reminders article 404'd. WhatsApp capture is only named on the homepage.
- **Attio:** Chrome extension; sequences detail; any keep-in-touch feature. The connection-strength level names ("No Connection" to "Very Strong") appeared only in a search snippet.
- **Twenty:** side panel / peek; company auto-create and personal-domain rules; mobile app; timeline structure since 2024 (release 0.20.0).
- **Pipedrive:** visibility-group detail (the pricing page only says permissions at Premium), mobile app, LinkedIn capture, monthly prices; the pricing page was served in Polish, and its plan features were read through the fetch tool's English paraphrase; stage vs deal probability rules (search snippet only).
- **HubSpot:** number of deal pipelines on Free; whether Starter has sequences; Breeze features on Free; email tracking on Free.
- **Capsule:** "Tracks" by that name (the features page now says "task templates"); whether project boards are kanban (search snippet only).
- **Copper:** contact auto-create rules; which tier includes the extension, LinkedIn, tracking and permissions (the pricing page lists them without tiers).
- **Day.ai:** full MCP tool list (listing shows 24 of 25) and which plans include MCP.
- **Lightfield:** the MCP connectors to Notion, Linear and Granola, table/kanban views, mobile app and an earlier ~$36 price all came from search snippets only. Tonight's pricing page shows $999/mo per workspace and no free tier (the homepage links a free trial).
- **Clarify:** official MCP docs (endpoint `api.clarify.ai/mcp` came from a directory only); the full tool list (24 of 26 visible).
- **Notion:** any Notion Mail ↔ CRM behaviour; nothing found.
- **Close:** object model detail (leads as companies with contacts) not checked tonight.
- **Reddit / Hacker News:** no small-team CRM threads found by search.
- **Quote checks:** a script pulled every double-quoted string in this file and searched for it in raw downloads of all 65 cited URLs (after normalising curly quotes, HTML entities and markdown). Quotes that failed were corrected or unquoted. Strings that remain unchecked: the **Trustpilot** quotes (Pipedrive, HubSpot, Capsule, Copper, Streak, folk; Trustpilot blocks raw downloads) and the **HubSpot pricing** sentences (JS-rendered page). Both are as relayed by the fetch tool. Words in *italics* are this file's own phrasing, not quotes.
