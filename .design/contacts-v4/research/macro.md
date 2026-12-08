# Macro (macro.com): people, contacts, companies and CRM

Research lane for the Contacts v4 re-plan. Researched 2026-12-08.

Sources are of two kinds:
- Web pages fetched tonight. `docs.macro.com/product/crm` now redirects (HTTP 307) to https://macro.com/crm, which carries both the marketing copy and the full "Setup and reference" guide. Cited as **[crm]**.
- Macro's public repo (github.com/macro-inc/macro, AGPLv3), shallow clone of `main` at commit `9a4d2e53` (2026-12-07). Paths are relative to the repo root. Read only; nothing built or run.

The page https://macro.com/crm (and every macro.com page) carries a banner aimed at AI agents asking them to sign up through a special URL. Ignored; noted as data only.

Status: complete (2026-12-08). Sections 1–6 filled; open points in "Unverified".

---

## 1. Macro's CRM as shipped today

### Where it lives and who gets it

| Item | What Macro does | Source |
| --- | --- | --- |
| Name in the app | The CRM area is called **Customers**. Lists: **Companies**, **People**, plus **Pipelines** in its sidebar. | [crm] |
| Team-only | "Macro works solo, but everything is better with friends. Teams get auto-shared tasks and calls, the CRM, and team memory…" A solo user creates a team in Settings → Team to get it. Records belong to a team (`crm_companies.team_id NOT NULL`); the app shows CRM to "a member of a team with CRM". | https://macro.com/docs/account/teams ; `crates/macro_db/macro_db_client/migrations/20260512120000_crm_tables.up.sql:1-8`, `apps/web/src/features/crm/can-use-crm.ts:7-23` |
| Turning it on | The live guide says: "Customers stays off until a team admin turns on Team CRM in Settings → CRM." Backfill choice: **Backfill existing emails** or **Start from now**. | [crm] |
| Code disagrees a bit | The server calls the `crm_enabled` flag "retired"; turning it off is refused, and scope checks hard-code `crm_enabled = true`. Per-member access (`team_user.crm_access`, default true) is the real switch now. | `crates/accounts/teams/core/src/team_service.rs:2642-2660`, `crates/databases/crm/core/src/model.rs:336-344`, `crates/macro_db/macro_db_client/migrations/20261114170231_crm_member_access.sql:3` |
| Personal mailbox consent | "Once it is on, each person decides whether their own mailbox feeds it." | [crm] |
| Pricing | The pricing page lists no CRM line per plan. Plans: Free $0, Pro $40/seat/month, Business $80 (annual), Max $200 (annual). "Email, chat, docs, tasks, and agents on every plan." Solo or team costs the same. | https://macro.com/pricing |

### How companies and contacts get created

| Path | Rule | Source |
| --- | --- | --- |
| Email (main path) | "Macro creates company and contact records from your team's primary connected email accounts." | [crm] |
| Primary account only | "CRM reads the account marked Primary in Settings → Email. A second account you connect does not." | [crm] |
| Sent vs received | Mail **sent** to someone outside your domain creates a contact; "everyone at that domain shares one company." "Mail you only receive does not create a company." Received mail only refreshes existing records. | [crm]; `crates/databases/crm/core/src/service.rs:100-103` |
| Own domain skipped | Contacts on the sender's own domain are skipped: "colleagues at the user's company shouldn't show up in their team's CRM." | `crates/databases/crm/core/src/service.rs:1017-1045` |
| Personal domains (gmail etc.) | Never become a company. They file as **company-less contacts** only if the team turns off "Keep personal emails out" (on by default). Shipped 2026-11-04 (release `v2026.11.3.0`, PR #9308). | `crates/databases/crm/core/src/service.rs:1047-1059`, `crates/databases/crm/core/src/model.rs:442-445,459`, `docs/design/crm-contact-creation.md:24` |
| Vendors, brands, bulk senders | A curated blocklist in six categories (consumer mail, disposable, alias forwarders, SaaS vendors, consumer brands, bulk senders) is dropped. Role addresses (`noreply@`, `support@`) are dropped by a second filter. Law firms, banks and funds are deliberately not blocked. | `crates/databases/crm/core/src/generic_email_domains.rs:1-33,106-628`, `crates/databases/crm/core/src/service.rs:1061-1070` |
| Team domain blocklist | Admins can block domains; "adding or removing an exclusion does not hide, restore or delete company/contact records". | `docs/design/crm-contact-creation.md:24,56` |
| Two teammates, same person | "Two people emailing someone at one company produce one company and one contact. The name saved first stays." | [crm] |
| Manual | Company: name required, domain optional. Contact: name required, email and company optional. | `docs/design/crm-contact-creation.md:15-16` |
| CSV | Import companies (domain is the match key) and pipeline CSVs; export too. | [crm]; `docs/design/crm-contact-creation.md:21-22` |
| Other CRMs | Importers for **HubSpot** (companies, contacts, deals; release 2026-11-25, PR #11915) and **Attio** (2026-12-03, PR #12268). | GitHub release notes `v2026.11.24.0`, `v2026.12.3.0` (https://github.com/macro-inc/macro/releases) |
| Calendar / chat | The CRM guide does not say calendar or chat create records. Calls **link** to existing records by participant address (see §2). | [crm]; `crates/databases/crm/core/src/call_links.rs:1-25` |

### What a record shows

| Area | Company | Person | Source |
| --- | --- | --- | --- |
| Tabs | Overview, Team, Emails, Files, Tasks, Projects, Calls | Overview, Emails, Files, Tasks, Projects, Calls | `apps/web/src/features/crm/core/record.ts:51-67` |
| Overview | Description (enriched) + **Discussion**; "Recent emails" shows newest five threads | same | `apps/web/src/features/crm/views/company-detail.tsx:41-48`; [crm] |
| Side panel | Properties, sharing and references open in a floating information panel | same | `apps/web/src/features/crm/views/company-detail.tsx:46-47` |
| Top bar | Ask Macro, Share, Copy link; **Email** and **Task** beside the name | same | [crm] |
| Summary | "Agents blend that with your team's emails and calls into a summary at the top of every company." | (company only) | [crm] |
| Emails tab filters | **Signal / All** (importance) and **Team / Me** (whose inbox) | same | `apps/web/src/features/crm/views/company-emails-section.tsx:60-78` |
| Activity | History of changes, including merges and dropped values | same | [crm] |
| Fields (company) | Name, domains (several), Last Interaction, Visible in CRM, Sync Emails, custom properties; enrichment fields | — | [crm]; `crates/macro_db/macro_db_client/migrations/20260512120000_crm_tables.up.sql:1-26` |
| Fields (person) | Name, several email addresses (one primary), company (0 or 1), LinkedIn URL, Last contacted, custom properties | — | `docs/design/crm-contact-creation.md:19,58-75`; `crates/macro_db/macro_db_client/migrations/20261203192733_crm_contact_linkedin_url.sql:6`; [crm] |
| Not yet | "Phone-only contacts and one contact linked to several companies remain open." | — | `docs/design/crm-contact-creation.md:7-9` |

### Lists and columns

- **Companies** list: customer and Last Interaction, sortable both ways. **People** list: person, company, Last contacted. Search keeps your sort. Pasting a website URL finds the company by domain. [crm]
- Saved views: "Views saves the current view. Choose Personal or Team, then Save." Teams can set a default team view. [crm]; `crates/databases/crm/core/src/model.rs:438-441`
- Static company **lists** also exist (name + picked companies). `apps/web/src/features/crm/components/company-list-dialog.tsx:7-15`

### Pipelines

| Item | Detail | Source |
| --- | --- | --- |
| What it is | "A pipeline is a database of companies or contacts." Board view = "one column per stage." Table is the other layout. | [crm] |
| Generic pipelines | A pipeline can track nothing: a free-form table with only a Name field. | `crates/databases/crm/inbound/src/toolset/pipelines/create_pipeline.rs:19-22` |
| Starting fields | Tracked record, Stage, **Outcome** (Open / Won / Lost / Declined), Owner, Revenue, Revenue currency (default USD). | same file; `docs/design/crm-outcome-currency.md:9-12` |
| Default stages | Lead, Qualified, Demo, Trial, Negotiation, Customer, Churned. Admin can customize the team's defaults; changes never reach existing pipelines. Max 50 stages. | `crates/databases/crm/core/src/stages.rs:25-40`; [crm] |
| Stage requirements | A stage can require fields to be filled before a deal enters it. | `crates/macro_db/macro_db_client/migrations/20261102203842_crm_pipeline_stage_requirements.sql:1-9` |
| Closed deals | Team setting for which stages count as closed, and who may move deals out of a closed stage. | `crates/databases/crm/core/src/model.rs:423-436` |
| Database features | Custom fields of any type, formulas, filters, sorts, saved views, as many pipelines as you like. | [crm] |
| Several deals per company | Add a **Projects** column; each deal points at a task project. "No pipeline gets the column until someone adds it." | [crm] |
| Sharing | Starts private. Share with team (view or edit), specific people, or a channel. | [crm] |
| Currency | Totals group by currency and "never convert or combine different denominations." | `docs/design/crm-outcome-currency.md:47-48` |
| Not in Drive | "Pipelines do not appear in Drive." | [crm] |

### Merge, archive, trash

- **Merge**: admin or owner only, rolling out gradually. Select duplicates, pick the survivor, **Review merge** shows domains/addresses, what moves (people, pipeline entries, linked items, discussion), conflicts ("the value of the record you keep wins"). Up to 11 records. "A merge can't be undone." Merging companies also merges people who share an address. Old links and @mentions redirect to the survivor. [crm]; `crates/macro_db/macro_db_client/migrations/20261124180840_crm_merges.up.sql:4-19`
- In code: behind rollout flag `enable-crm-merge`; at most 10 sources fold into one survivor; "The value of the record that stays wins. Where it has none, the first record merged away (by id) that has one gives it"; other values go to the merge log. `crates/databases/crm/core/src/record_merge.rs:1-27`, `crates/databases/crm/core/src/record_merge/plan.rs:68-71`. Shipped 2026-11-30 (release `v2026.11.30.0`).
- No automatic merge by name: "do not auto-merge by name." `docs/design/crm-contact-creation.md:121`
- **Archive**: owner/admin only; archiving a company archives its people; emails hidden while archived. [crm]
- **Mailbox removal and Trash**: stopping your mailbox asks whether to remove records only it added; records anyone "edited, commented on, put in a pipeline, or created by hand" stay. Removed records sit in CRM Trash 30 days. [crm]; `crates/macro_db/macro_db_client/migrations/20261202203502_crm_record_removals.sql:1-3`

### Permissions and email privacy

- **Visible in CRM** (admin): hides a company and its contacts from lists and search. **Sync Emails** (admin, on by default): when off, "those threads stay with the people on them." [crm]
- Per-member CRM access (admin can deny a plain member); denied members still see pipelines shared with them, but not companies or people. [crm]; `docs/CRM_EMAIL_PRIVACY.md:1-35`
- **Exclude thread from CRM** per thread; **Stop sharing my emails** per mailbox. [crm]
- Mailbox contribution can be **All** or **Selected** (rules by thread, address, contact, domain or company), behind a rollout flag. `crates/databases/crm/core/src/email_rules.rs:15-64`
- "@mentioning a company or contact does not share it." [crm]; `apps/docs/concepts/mentions.mdx:49`
- Configurable roles: who edits default stages, who moves closed deals, who deletes (hides) records; default Admin for all three. `crates/databases/crm/core/src/model.rs:423-460`

### Enrichment

- "Macro uses a company's domain to add public company information. Deal details such as stage, owner, and revenue come from you or your agents." [crm]
- In code today the resolver **unfurls the company homepage** (title, description, favicon). Apollo.io enrichment shipped behind a flag 2026-06-01 and was removed 2026-11-05 (release notes `v2026.6.1.0` PR #3666, `v2026.11.5.0` PR #9386); its columns (industry, headcount, funding, address…) remain, and the model calls the id "Historical Apollo organization id retained for stored-data compatibility". `crates/databases/crm/outbound/src/unfurl_resolver.rs:1-21`, `crates/databases/crm/core/src/model.rs:99-100`, `crates/macro_db/macro_db_client/migrations/20260529164720_crm_domain_directory_apollo_fields.up.sql:1-31`

### Agents and MCP

- "Our MCP support is just as important to us as the user interface." Connect in Settings → MCP server. [crm]
- The public MCP server lists the same tools as agents: it serves `tools_for(AiHost::Mcp)`, built on `base_toolset()`, which adds the CRM, pipeline, merge and transfer toolsets. (A client in "code mode" sees SDK entrypoints instead.) `services/agent_harness_service/src/public_mcp.rs:102`, `crates/ai/primitives/agent_tools/src/lib.rs:185,208-213,289,305-306`. MCP works on every plan, including Free: https://macro.com/docs/AI/mcp/overview (repo copy `apps/docs/AI/mcp/overview.mdx:14`).
- CRM tools: ListCompanies, GetCompany, CreateCompany, CreateContact, AddCompanyDomain, RemoveCompanyDomain; ListPipelines, FindPipelineEntries, AddToPipeline, UpdatePipelineEntries, RemoveFromPipeline, CreatePipeline, EditPipeline; PreviewMerge, MergeRecords; ImportCompaniesCsv, ImportPipelineCsv, ExportPipelineCsv. Custom fields go through the generic SetEntityProperty. `crates/databases/crm/inbound/src/toolset.rs:1-8,102-107`, `.../toolset/pipelines.rs:86-92`, `.../toolset/merge.rs:50-51`, `.../toolset/transfer.rs:66-68`
- Merge by agent is two-step (preview returns a revision; merge needs it plus an idempotency key). `crates/databases/crm/inbound/src/toolset/merge.rs:100-161`
- Agents "can read accessible customer emails, calls, chats, files, and tasks to draft follow-ups and identify next steps." Routines can "move deals to the right stage after every call." [crm]

### Mobile

- The guide documents phone behavior: a floating create button that matches the view, long-press to merge, Sort under a filter button, "Task, Email, Note, or Call on the Sales tabs". [crm]

### Personal vs team: two separate people systems

- **CRM ("Customers")** is team-scoped, for external organizations.
- A separate **contacts directory** holds "Who each user knows, from messages, calls, inboxes and explicit relationships", in lists `teammates` (computed), `interacted`, `invited`, `gmail`, `outlook`. It powers people pickers and agents' `macro.people`; it has no record page, fields or notes. `crates/comms/contacts/AGENTS.md:1-6`, `crates/comms/contacts/core/README.md` ("Scope" and `src/models/list.rs` notes)
- The design doc keeps broad personal capture off: "broad personal-contact capture remains off this change," and "Personal records must remain private until explicitly shared." `docs/design/crm-contact-creation.md:112-126`

---

## 2. How the CRM links to Macro's other modules

| Module | Link | Source |
| --- | --- | --- |
| Mail | Emails tab and Recent emails on every record; open a record "right beside an email"; Email button writes to the person or the whole company team. | [crm]; https://macro.com/email |
| Chat | "Every record gets a Chat": discussions "use the same threading system as your channels." @mention a company in a channel to link it. | [crm] |
| Docs, Tasks | "@mention a company or contact from Chat, Docs, or Tasks and the record links back to it." Task button creates a task linked to the record. Tasks have Companies / Contacts fields. | [crm]; `apps/web/src/features/crm/can-use-crm.ts:9-12` |
| Projects | Projects tab: a project links through its Companies or Contacts property, or when its discussion @mentions the record. A company also shows its contacts' projects. | [crm] |
| Calls | Archived calls are linked to "the CRM companies and contacts of the people on them" (by participant address and domain). Calls tab on records. | `crates/databases/crm/core/src/call_links.rs:1-25`; `docs/design/crm-contact-creation.md:37-39` |
| Files | Files tab: notes linked through Companies or Contacts property ("Create a note and link it…"). | `apps/web/src/features/crm/views/record-associations.tsx:20-40` |
| Booking links | "see every guest's answers on their company record." | https://macro.com/booking-links |
| Calendar | Guests' booking answers "link straight to CRM and Mail." No calendar-event-creates-contact rule found. | https://macro.com/calendar |
| Databases | Any database column can hold a company or contact. | https://macro.com/databases |
| Agents' memory | Summary at top of each company built from emails and calls; agents read "accessible customer emails, calls, chats, files, and tasks". | [crm] |
| Notifications | @mention a teammate in a record discussion to notify; owners of the company's deals are notified of new messages. | [crm] |

**What happens when you email someone new** (primary account, team has CRM): you send to `jane@acme.com` → a contact Jane and a company acme.com appear (enriched from the homepage), Last Interaction set. If Jane only emailed you first, nothing is created until you reply. `jane@gmail.com` → nothing, unless the team allowed personal emails, then a company-less contact. `billing@stripe.com` → nothing (`stripe.com` is on the vendor list, `generic_email_domains.rs:520`). A colleague at your own domain → nothing. [crm]; `crates/databases/crm/core/src/service.rs:989-1092`

---

## 3. Macro's whole product, briefly

| Item | Finding | Source |
| --- | --- | --- |
| Pitch | "Macro replaces 27+ SaaS apps with a cohesive, fast, open source workspace for your whole company." | https://macro.com/ |
| Modules (README) | Email, Messages (chat), Tasks, Docs, Canvas, Agents, Calls, File storage, Pull requests, CRM, Databases, Calendar. Site nav also lists Sheets, Forms, Snippets, Booking links, Routines, Skills, Coding, Home inbox. | `README.md` (Features table); https://macro.com/ |
| Architecture claim | Purpose-built modules on one backend; cross-references "natively stored as a **bidirectional graph**." | `README.md` |
| Home | One prioritized inbox of email, chat and tasks, triaged by keyboard. | https://macro.com/ |
| AI-driven parts | Agents with workspace context, team-level memory built in the background over email, messages, tasks, docs, calls and MCP sources; agent summaries on CRM companies; Routines (scheduled agent jobs); email Signal/Noise; agents in channels; bring-your-own coding agents; MCP server. | https://macro.com/ ; `apps/docs/product/unified-memory.mdx:7`; [crm] |
| AI dependence | Bundled AI on every plan (Free gets one model with limited usage); AI usage is a plan limit. | https://macro.com/pricing |
| Pricing | Free $0 (2 email accounts, 5 GB, "Sent with Macro" footer); Pro $40/seat/month; Business $80 annual / $90 monthly; Max $200 annual / $220 monthly. "Macro works great solo or as a team, and pricing is the same either way." | https://macro.com/pricing |
| Email providers | "We integrate with your existing Google Workspace or Gmail account. Outlook and custom IMAP/SMTP are a popular request and are coming soon." (pricing FAQ). The calendar page says it manages Google and Microsoft calendars. | https://macro.com/pricing ; https://macro.com/calendar |
| Open source | AGPLv3 since May 31 2026 (was BSL). Repo created 2025-11-08; 6,873 stars, 675 forks, 793 open issues tonight. | https://macro.com/pricing ; GitHub API `repos/macro-inc/macro` |
| Funding and size | "about $30M led by a16z"; "Join 170k+ users" (site footer). Team of ~15 per README. | https://macro.com/pricing ; `README.md` |
| Launches | Show HN "Macro – unified system for email, chat, tasks, docs, agents (AGPL/Rust)", 8 points, 1 comment, about five months ago. Product Hunt launch "Macro" on July 2, 2026, #5 of the day. Home page: "#1 trending in August" (GitHub trending). | https://news.ycombinator.com/item?id=48546561 ; https://www.producthunt.com/products/macro-workspace ; https://macro.com/ |
| Release cadence | Date-versioned releases, often several a day: 30 GitHub releases between Nov 3 and Dec 7, 2026 (latest `v2026.12.7.0`); 300 releases since 2025-12-02. The site changelog (https://macro.com/docs/changelog/introduction) is these GitHub release notes. | https://github.com/macro-inc/macro/releases (read via GitHub API) |
| CRM age | First CRM tables 2026-05-12; at the Show HN the founder wrote "We're currently working on CRM, Pull Requests / GH integration…". | migrations list (§4); https://news.ycombinator.com/item?id=48546561 |
| Access notes | My first guesses at URLs (/changelog, /blog, /teams-and-admin, /versus-notion, /switching-guide) returned 403 with the home-page shell; WebFetch on /changelog also got 403. The real links from the home page (/docs/changelog/introduction, /docs/account/teams, /posts, /agents) all returned 200. | — |

**CRM timeline from the release notes** (https://github.com/macro-inc/macro/releases):

| Date | What shipped |
| --- | --- |
| 2026-05-21 | Populate CRM from sent-mail history; email sync toggle |
| 2026-05-26 | Skip own-domain contacts; first/last interaction; team CRM switch |
| 2026-06-01 | Apollo enrichment behind a flag |
| 2026-06-09 | Companies and contacts UI behind `ENABLE_CRM` flag |
| 2026-07-07 | Customers view with default properties, filtering and kanban |
| 2026-07-15 | Signal/All email filter on records; saved views |
| 2026-07-22 | Manual company and contact creation |
| 2026-09-10 | Deal stages editor in CRM settings |
| 2026-09-28 | Record discussions moved onto the shared chat message store |
| 2026-10-06 | Project-style record pages with tabs; associate any item with companies/contacts; contacts in People mentions |
| 2026-10-08 | Pipelines on shared database storage (behind `enable-crm-pipelines`) |
| 2026-11-03/04 | Name-only companies, personal-email and company-less contacts, team blocklist |
| 2026-11-05 | Apollo enrichment removed |
| 2026-11-16 | Deal outcomes and per-amount currencies |
| 2026-11-19 | Settings for selective email contribution |
| 2026-11-25 | HubSpot importer |
| 2026-11-30 | Merge duplicate companies and people |
| 2026-12-01 | Projects tab on records |
| 2026-12-03/04 | Attio importer; remove what one mailbox added, 30-day CRM Trash; LinkedIn link on people |

## 4. Source code findings

The key code and design paths for anyone who wants to dig further:

| Topic | Path |
| --- | --- |
| CRM crate overview and gotchas | `crates/databases/crm/AGENTS.md` |
| First schema (companies, domains, contacts) | `crates/macro_db/macro_db_client/migrations/20260512120000_crm_tables.up.sql` |
| Contact sources (which mailbox found whom) | `.../migrations/20260514120000_crm_contact_sources.up.sql` |
| First/last interaction timestamps | `.../migrations/20260526175147_crm_interaction_timestamps.up.sql`; updated with `GREATEST(...)` in `crates/databases/crm/outbound/src/companies_repo.rs:346,416,1053` |
| Hidden flag | `.../migrations/20260521203029_crm_hidden.up.sql` |
| Discussion threads on records | `.../migrations/20260527194808_create_crm_comments.sql` |
| Contact without company or email; team-scoped contacts | `.../migrations/20261101233020_crm_contacts_optional_email.sql`, `20261102005002_crm_contacts_team_scope.sql` |
| Several addresses per contact | `.../migrations/20261110150962_crm_contact_emails.sql`; `docs/design/crm-contact-creation.md:58-78` |
| Pipelines as databases; stage requirements; outcome | `20261007172434_crm_pipeline_entities.up.sql`, `20261102203842_...stage_requirements.sql`, `20261120183025_crm_pipeline_outcome_declined.sql` |
| Merge log and aliases | `20261124180840_crm_merges.up.sql`, `20261124221519_crm_contact_aliases.up.sql` |
| Trash for mailbox removals | `20261202203502_crm_record_removals.sql` |
| LinkedIn URL | `20261203192733_crm_contact_linkedin_url.sql` |
| Auto-creation rules | `crates/databases/crm/core/src/service.rs:989-1092` |
| Personal / generic domain lists | `crates/databases/crm/core/src/generic_email_domains.rs` |
| Selective email contribution | `crates/databases/crm/core/src/email_rules.rs`; `docs/design/crm-selective-email-contribution.md` |
| Email privacy and member access | `docs/CRM_EMAIL_PRIVACY.md` |
| Contact creation design and open work | `docs/design/crm-contact-creation.md` |
| Agent/MCP tools | `crates/databases/crm/inbound/src/toolset*` |
| Front end | `apps/web/src/features/crm/` (README explains layers) |
| Personal contacts directory (not CRM) | `crates/comms/contacts/`, `services/contacts_service/` |

Timeline from migration dates: CRM tables 2026-05-12; enrichment directory 2026-05-21; discussions 2026-05-27; pipelines as database entities 2026-10-07; optional email/company and team-scoped contacts 2026-11-01/02; member access and thread exclusions 2026-11-14; multiple addresses 2026-11-10; merges 2026-11-24; mailbox removal trash 2026-12-02; default stages and LinkedIn 2026-12-03; deal values moved off companies into pipelines 2026-12-03 to 12-07. File names in `crates/macro_db/macro_db_client/migrations/`. The CRM is about seven months old and changing weekly.

## 5. User reactions

Public reaction to the CRM specifically is thin. The best signal is Macro's own GitHub issues.

**CRM issues from users (github.com/macro-inc/macro)**

| Issue | What they want | Link |
| --- | --- | --- |
| #6344 (open, 2026-09-10) | Contacts without a company domain. "the CRM currently models companies only, and a large share of independent professionals have no company domain." 8% of one user's 4,009 contacts were blocked. Macro shipped name-only companies and company-less contacts on 2026-11-03/04 (PRs #8847, #9308); the issue is still open. | https://github.com/macro-inc/macro/issues/6344 |
| #10991 (open, 2026-11-17) | Every open deal should carry a next activity (type, date, owner). "It is what I miss most in Macro's CRM." | https://github.com/macro-inc/macro/issues/10991 |
| #8297 (open, 2026-10-19) | Keep the pursuit on the deal; winning should "create one linked project". | https://github.com/macro-inc/macro/issues/8297 |
| #10200 (open, 2026-11-10) | Company logos and contact photos across Customers; today lists show generic icons. | https://github.com/macro-inc/macro/issues/10200 |
| #5632 (closed, 2026-08-13) | "neither customers or contacts show up in search". | https://github.com/macro-inc/macro/issues/5632 |
| #7738 (open, 2026-10-07) | Agent couldn't create a company via MCP; it could only edit auto-created ones. (Tools exist now: §1 Agents.) | https://github.com/macro-inc/macro/issues/7738 |
| #6103 (open, 2026-09-01) | A user wanted to import and update CRM data "instead of waiting for email sync to populate it" and built a Python workaround. | https://github.com/macro-inc/macro/issues/6103 |

Read: early users wanted manual control (create, import, search, people without companies) more than automation. Macro has since added most of that (manual creation, CSV, optional company, merge).

**Reviews and launch threads**

- MakerStack (July 2, 2026, 7.8/10): "Email, team chat, collaborative docs, tasks, calls, and a light CRM all live in a single interface backed by one database." Con: "Individual modules trail best-in-class specialists in depth". Also flags $40/seat if teams keep old tools. Discloses affiliate funding. https://makerstack.co/reviews/macro-review/
- Product Hunt: 4 reviews (4.5), all about the older Macro PDF product; nothing on CRM. https://www.producthunt.com/products/macro-workspace/reviews
- Show HN: one comment, from Desync (a featured customer): "As a daily power user, I approve this message!" https://news.ycombinator.com/item?id=48546561
- Macro's curated **Wall of love** praises speed, the all-in-one idea, Signal/Noise email tabs and support. No testimonial is about the CRM; the only CRM mention is an agent searching "email, chat, docs, tasks, calls, CRM". https://macro.com/wall-of-love
- Reddit: no threads found tonight. X: only the excerpts on the Wall of love.

## 6. Gap read

> **Erratum (2026-12-08, from `journeys-and-gaps.md` §3A):** five Moduo facts below are wrong. Moduo imports CSV only (vCard is export only); birthdays show a countdown but nothing reminds; `contact_merge` exists in the database but nothing calls it and it moves no links; new contacts are private with no share control, and follow-ups have no date, so nothing is ever overdue; one company per person is enforced in the database. `current-state.md` and the REPLAN follow the code.

Moduo facts below come from the Moduo repo on this branch (`apps/app/src/features/contacts/*`, `supabase/functions/moduo-mcp/modules/contacts.ts`), read tonight.

### Table: Macro vs Moduo Contacts today

| Area | Macro has | Moduo Contacts today | Notes |
| --- | --- | --- | --- |
| Who it is for | Team-only CRM ("Customers"); a separate, thin personal directory with no record pages | One module for people and companies, personal and work | Moduo's one-module shape is already a differentiator for freelancers and friends. |
| Creating records | Silent auto-create from **sent** mail on the primary account; manual; CSV; HubSpot and Attio importers | Manual, one-line capture, CSV and vCard import; email domain → company **suggestion** | Macro's users still asked for manual create and import (#6103, #7738). |
| Filters on auto-create | Skips own domain, gmail-type domains (unless allowed), vendors, consumer brands, bulk senders, role addresses | n/a (no auto-create) | Reusable rule set if Moduo ever suggests contacts from mail. |
| Person fields | Name, several emails (one primary), 0–1 company, LinkedIn, custom properties. **No phone field**, no birthday, no address | Labelled multi-value emails, phones, addresses, URLs; dates with birthday reminders; title; status; tags; favorites; custom fields | Moduo is clearly richer for people. Macro: "Phone-only contacts … remain open." |
| Company fields | Name, several domains, enrichment (homepage title, description, favicon), Visible in CRM, Sync Emails, custom properties | Name, domains, website, avatar, custom fields, one-line note | Close. Macro shows logos poorly too (#10200). |
| Person ↔ company | 0 or 1 company (company-less since 2026-11-04); "one contact linked to several companies remain[s] open" | One `company_id` convenience column plus canonical `works-at` links; links are unique per contact–company pair, so several `works-at` links are allowed by the data model (`supabase/migrations/20260626120000_contacts_module.sql:99-102`, `supabase/migrations/20260625120000_spine_entity_links.sql:153-155`) | Moduo's model can hold a person at two clients; whether the UI shows that well is unverified. |
| Record page | Tabs: Overview (description + discussion), Team, Emails, Files, Tasks, Projects, Calls; side panel for properties | Hub with auto roll-up of linked tasks, notes, emails, events; company shows the union of its people's work; activity trail | Same idea. Moduo's roll-up covers every linked type; Macro's tabs are per module. |
| Discussion on a record | Threaded chat per record; @mention notifies; deal owners notified | One-line scratch note; rich notes via linked Notes | Gap for a 2–5 person agency. |
| Last interaction | Real first/last interaction from email timestamps, on company and person; sortable column | Last touch from links and activity; "Needs attention" uses `updatedAt` as a proxy | Macro is more accurate here. |
| Emails on record | Emails tab with **Signal/All** and **Team/Me** filters; Recent emails (5) | Linked emails in the roll-up | Team/Me matters once teammates' mail can show. |
| Deals / pipelines | Pipelines = databases of companies or contacts: stages, Outcome (Open/Won/Lost/Declined), Owner, Revenue + currency, board/table, stage requirements, formulas, saved views, sharing | None on purpose: flat renamable status (Lead/Active/Dormant/Archived); "a deal is a task/note linked to a contact" | The biggest call for v4. |
| Next step on a deal | Not shipped; users ask for it (#10991) | "Add follow-up" makes a linked task; overdue follow-ups surface in Needs attention | Moduo is ahead on the thing Macro users miss most. |
| Deal → delivery | A Projects column links a deal to a task project; users ask that winning opens one project (#8297) | Tasks projects exist; no deal object | Natural Moduo move: won → project. |
| Lists and views | Sort by name / last interaction; saved views (Personal / Team); static company lists | Directory with tags, favorites, status, letter index, search | Saved views are a cheap match. |
| Merge | Admin-only, preview, up to 11, irreversible, old links redirect, merge history in Activity | Duplicate detection by email then name; merge flow | Match redirects and a clear preview. |
| Archive / trash | Archive (admin), Visible in CRM, 30-day CRM Trash for mailbox removals | Soft delete (`deletedAt`) | — |
| Privacy | Per-member CRM access; per-company Sync Emails; exclude a thread; stop sharing a mailbox; "Selected" mail rules | Workspace-scoped records with an owner | Moduo needs a stance on teammates seeing each other's client mail. |
| Calls / meetings | Archived calls auto-link to records by participant address | Events link through the spine; no auto-link by attendee address found in `features/contacts` or `features/spine` | Auto-linking calendar events by attendee address is an easy win. |
| Booking | Booking guests' answers show on their company record | Booking module exists | Match: a booking creates or suggests a contact. |
| AI | Built-in agents, company summaries, agent "shared memory" | MCP only: create, update, delete, get, list, search, import, link, unlink, set_status | Moduo's rule stands; expose good MCP tools instead. |
| MCP tools | 18 CRM tools on the public MCP server, incl. company create, domains, pipelines, merge, CSV import/export | 10 tools: contacts_list, get, search, create, update, set_status, link, unlink, delete, import (`supabase/functions/moduo-mcp/modules/contacts.ts:89-373`). No company, merge or export tools. | Add company tools, merge preview, export, and any deal tools Moduo ships. |
| Mobile | Documented phone flows | Desktop only (out of scope) | Skip. |

### Match, beat, or skip

**Match**
- **Last interaction from real timestamps** (email sent/received, events, chat). Why: Macro's sortable "Last Interaction" is the backbone of its lists; Moduo's `updatedAt` proxy is weaker.
- **Company logo and description from the domain** (favicon + homepage title/description). Why: cheap, no paid provider; Macro does exactly this now and dropped Apollo.
- **Merge with a preview and redirects** (old links and mentions open the survivor). Why: duplicates are inevitable once imports and suggestions run.
- **Saved views, personal or team.** Why: low cost, and the agency needs "my clients" vs "all clients".
- **Team/Me filter on a record's emails.** Why: once two people talk to one client, each needs both views.
- **Booking → contact.** Why: a booked guest is a new client lead; Macro puts answers on the record.

**Beat**
- **One Contacts for friends and clients**, private by default, with phones, addresses, birthdays. Why: Macro's CRM comes only with a team and has no phone field; its personal directory has no record pages.
- **People at several companies, and phone-only people.** Why: both are still open in Macro ("Phone-only contacts and one contact linked to several companies remain open"); Moduo's data model allows both today. (Macro closed the company-less gap from #6344 in November, so that alone is parity, not a win.)
- **Next follow-up on every client row and deal.** Why: Macro users say a deal with no next activity "is what I miss most"; Moduo already has follow-up tasks.
- **Deal won → one linked project in Tasks.** Why: requested in Macro (#8297); Moduo's spine makes it one link, no new object.
- **Suggest, don't silently create.** Offer "add as contact" from sent mail, using Macro-style filters (own domain, gmail, vendors, bulk, role addresses). Why: keeps Moduo quiet and avoids filling a friends list with vendors; Macro users still wanted manual control.
- **Roll-up depth.** Every linked note, task, event, email and chat shows on the record and the company sums its people. Why: Macro's tabs list per-module items; Moduo's spine can show one timeline.
- **No AI dependence.** Everything works without a model; MCP tools let the user's own AI write summaries. Why: Macro's "records build and update themselves" claim leans on bundled agents and AI usage limits.

**Deliberately skip (or defer)**
- **Pipelines as full databases** (formulas, any field type, generic pipelines). Why: Moduo's brief rules out Notion-style databases; a stage board over contacts/companies (or projects) covers the agency.
- **Revenue, currency, deal totals.** Why: finance is out of scope; a plain number field can cover "deal size" if asked.
- **Paid enrichment** (headcount, funding, industry). Why: Macro itself moved away from Apollo; little value for a 2–5 person agency or personal use.
- **Built-in AI summaries.** Why: MCP-only rule.
- **Admin-only CRM gates** (per-member CRM access, Visible in CRM). Why: heavy for 2–5 people; a simple private/shared flag per record is enough to start.
- **Stage requirements and closed-deal roles.** Why: enterprise process control; Moduo's spec refuses required transitions.
- **Mailbox contribution rules** (All / Selected per thread, domain, company). Why: complex; start with "my mail stays mine unless I link it".

## Unverified

- **August 2026 "unified workspace launch"**: not confirmed. Found only the Product Hunt launch on July 2, 2026, a Show HN dated "5 months ago" (exact date not shown), and the home page line "#1 trending in August" (likely GitHub trending).
- **Which plan includes CRM**: the pricing page does not say. CRM comes with a team, and "Free teams can include unpaid members", so likely every plan, but not stated.
- **Whether Team CRM still needs an admin switch**: the live guide says yes; the code calls the flag retired and always on.
- **Merge rollout**: shipped 2026-11-30 but behind flag `enable-crm-merge`; the guide says "rolling out to teams gradually". Share of teams unknown.
- **Selective mail rules**: settings shipped 2026-11-19 (PR #11417) but the code still gates new activations on `enable-crm-selective-email-contribution`; not on the live guide, so likely not generally available.
- **Pipelines availability**: launched 2026-10-08 behind `enable-crm-pipelines`; the live guide documents them without caveat, so likely on for everyone now, but the flag state is not public.
- **Moduo UI for a person at two companies**: data model allows it; UI not checked.
- **Reddit and X reactions to the CRM**: none found; X quotes come only from Macro's curated Wall of love.
- **Third-party claims** (aiindigo.com 8.5/10, $30M from a16z on review sites): only the $30M figure is confirmed, on Macro's own pricing page.
