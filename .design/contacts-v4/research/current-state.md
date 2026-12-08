# Contacts v4 research: current state and early-decisions audit

> Research lane, 2026-12-08 overnight. Read-only pass over the code on `t/maciej/contacts-replan` (from `origin/maciej` @ f7fa8a4fd). Paths are repo-relative unless prefixed. Line numbers cite this commit. App code is under `apps/app/src/` (shortened to `src/` below).
> Sections: §1 inventory · §2 shared pieces · §3 seams · §4 open board items · §5 strong / broken · §6 root cause · §7 decisions audit.

**In one paragraph.** Contacts today is a two-pane address book with a long record page: a People/Companies list in the left panel, a single-column contact or company page in the centre, and a right panel with one view (Notes). The data layer is solid and well tested (intent ops, typed multi-value fields, custom fields, soft delete with real undo, DB-kept company link, per-contact access checks, search). The product layer is thin and partly dishonest: the record's "great moment" (a page that fills itself) depends on links Mail and Calendar don't make on their own, two "last touch" definitions disagree, the duplicate banner and the share/group/merge features lead nowhere, and the module adopts almost none of the Tasks v3 kit. Other modules already lean on Contacts for more than it serves (Mail's Contact panel, groups as recipients, Calendar's "last met / next meeting", Chat's and Tasks' "client's hub", Home's "People to reach" and Portfolio).

## 1. Inventory

### 1.1 Route, page and panels

| Piece | Where | What it is |
| --- | --- | --- |
| Route | `/contacts`, search params `type`, `id`, `action` (`src/features/contacts/search.ts:6–21`) | The app's first search-param route. `/crm` redirects here (decision 2026-06-26 (e)). |
| Page | `src/routes/pages/contacts-page.tsx` (883 lines) | Composes `FeaturePanelsShell` (left list, centre record, right panel) inside one `DndContext` for drag-to-link (`:789–798`). Owns every write handler, three dialogs and the company-delete confirm. |
| Left panel | `src/features/contacts/ui/contact-directory.tsx` (693 lines) | **The list itself, not navigation.** Segmented People N / Companies N (`:451–460`), Import and + buttons, search, status filter, tag filter, A–Z/Recent sort toggle (`:589–591`), "★ Favorites" group, A–Z letter headers, duplicate banner (`:600–612`), loading skeleton, error + Retry, empty and no-results states. Arrow/Enter/`/` keys (`:346–380`). Rows are draggable when you can edit. No saved filters or views. Not virtualized (renders up to the 10,000-row read cap, `src/lib/paged-select.ts:54`). |
| Centre, nothing selected | `contacts-page.tsx:746–753` | `EmptyState` "Your contacts live here … every linked email, task, note and payment rolls up onto them." No landing view (no "needs you", no recent). |
| Centre, contact | `src/features/contacts/ui/contact-hub.tsx` (414 lines) + `contact-hub-parts.tsx`, `contact-hub-editors.tsx`, `contact-hub-edit-form.tsx`, `contact-details-card.tsx`, `contact-hub-model.ts` | One column: header (avatar, name, company chip, status pill, tags, favourite, Edit, ⋯ with Start a conversation / Share as vCard / Delete), action row (Email = `mailto:`, Add task, Note, Link, `:286–337`), last-touch line (`:340`), details card (read) or edit form (Edit/Save/Cancel), link suggestions, linked People, linked sections, client work + time (`ClientTimeReport`, `:394–401`), activity trail (6, "Show all"). |
| Centre, company | `src/features/contacts/ui/company-hub.tsx` (361 lines) | Same anatomy: header, Add task / Link, last touch (company + its people), details, People (N) with "+ Add person", linked sections with "via" provenance, activity. **No client work/time report** (that component takes a `contactId` only, `src/features/tasks/ui/client-time-report.tsx:25–40`). |
| Linked sections | `src/features/contacts/ui/linked-sections.tsx` | Fixed sections Tasks · Notes · Emails · Events · Payments, always shown, with promise copy when empty (`:20–41`); Chat's "Mentioned in" and decisions close the list (`:15`, via `src/features/chat/mentioned-in.tsx`). |
| Right panel | `src/features/contacts/panel-views.ts:8–10`; `contacts-page.tsx:759–782` | One registered view, **Notes** (linked notes + New linked note, from Notes NO-7b). `onChange={() => {}}`: nothing to switch to. Hidden when nothing is selected (`hideRight={!right}`). |
| Bottom bar | none module-specific | Contacts sets no bottom-bar mode (no multi-select, no bulk actions). Modes are used only by Tasks, Mail and Chat (`useBottomBarMode` callers). |

### 1.2 Dialogs

| Dialog | Where | Notes |
| --- | --- | --- |
| New contact | `ui/contact-form-dialog.tsx` (405 lines) | Create-only modal: name, emails/phones (paste fills several), title, company find-or-create, status (optional), duplicate warning with "Open instead", domain→company hint, Add another (⌘↩). Opened by +, ⌘N on `/contacts`, the palette's "New contact". |
| New company | `ui/company-form-dialog.tsx` | Name, website, domains. |
| Import | `ui/contact-import-dialog.tsx` (342 lines) + `import.ts` (492) | **CSV only** (`accept=".csv,text/csv"`, `:212`): map columns, dedupe preview (create / merge / skip), one `contacts_op_import` call. No vCard or Google/Apple import, no bulk export (vCard export is one contact at a time, `contacts-page.tsx:303–306`). |
| Delete company | inline in `contacts-page.tsx:841–880` | Confirm naming "N people work here"; no undo. Contact delete has a real Undo (`:608–636`, `contacts_op_restore`). |

### 1.3 Hooks and model files

| File | Role |
| --- | --- |
| `hooks/use-contacts-directory.ts` | `runtime.contacts.list` → people, companies, field defs, truncation. |
| `hooks/use-contact-hub.ts` | Links + activity (30) + registry labels + per-module enrichment → `buildContactRollup`. Re-read on every write (`reload`), no optimistic list. |
| `hooks/use-company-hub.ts` | Company roll-up: union of members' links with "via". |
| `hooks/use-contact-suggestions.ts` | Spine `links_suggest`, accept writes through `contacts.link(origin:'suggest')`. |
| `hooks/use-directory-tags.ts`, `hooks/enrich-hub-rows.ts` | Tags for filters; one batched read per linked module (email skipped as "desktop-only", `:8–10`, now stale). |
| `model.ts` | `Contact` (name, email/emails, phone/phones, addresses, urls, dates, title, companyId, status, custom, isFavorite, notesInline, avatarUrl), `Company` (name, domains, website, custom, notesInline), `ContactFieldDef`. |
| Pure helpers (all unit-tested) | `rollup.ts` (last touch, open tasks), `company.ts`, `status.ts`, `dedupe.ts`, `import.ts`, `parse-contact.ts`, `vcard.ts`, `letter-index.ts`, `directory-query.ts`, `field-defs.ts`, `dates.ts` (birthday countdown), `followup.ts`, `needs-attention.ts`, `reconnect.ts`, `suggest-link.ts`. |
| Runtime port | `src/lib/runtime.types.contacts.ts` (19 methods), `src/lib/runtime.web.contacts.ts` (503 lines). Desktop reuses the web runtime (`docs/data-layers.md:30`). |
| Module manifest | `src/features/contacts/ops-manifest.ts` (own `contacts` permission key since PERM-1). |
| Capture type | `src/features/contacts/capture-type.tsx`: a "provisional" one-line capture (name only) via `lineCaptureType`; the comment says Contacts replaces it "when the module is rebuilt". |
| Snippet projectors | `src/features/contacts/projectors.ts`: label + glyph only. |

### 1.4 Data model (Supabase)

| Table | Created | Notes |
| --- | --- | --- |
| `contacts` | `20260626120000_contacts_module.sql`; v2 shape in `20260628140000_contacts_v2.sql` | Labelled JSONB `emails/phones/addresses/urls`, `dates`, flat `email`/`phone` derived from the primary, `custom` JSONB (GIN), `is_favorite`, `status` (free string, `''` = none), `notes_inline`, `company_id`, `origin` (`manual`/`booking`, `20261006210000_perm_sharing.sql:298–301`), soft delete. |
| `companies` | same | `domains[]`, `website`, `custom`, `notes_inline`. |
| `contact_field_defs` | v2 | Workspace-wide custom field definitions; types from `@contracts` `CONTACT_FIELD_TYPES`. |
| `contact_groups`, `contact_group_members` | `20261006210000_perm_sharing.sql:377–389` | **Exist, unused by the app and MCP.** Groups carry grants; a contact inherits access from a group (`:200–209`). |
| `contact_private_notes` | same, `:390–395` | Per-person private note on a contact. **No UI**; only `contact_merge` and account erasure write or delete it. |

**RPCs.** `contacts_op_create / _update / _set_status / _set_details / _set_favorite / _link / _unlink / _delete / _restore / _import / _add_field_def / _delete_field_def`; `companies_op_create / _update / _set_details / _delete`; guards `contacts_op__guard`, `__guard_contact` (per-contact edit check since MOD-572, `20261024132000`), `__guard_company`; company-link sync triggers (`20261020142000`); search `contacts__search`, `companies__search` (GS-5, `20261029130000`); and four unwired functions from PERM: `contact_group_create`, `contact_group_add`, `contact_merge_candidates`, `contact_merge` (`20261006210000_perm_sharing.sql:1329–1408`). `contact_merge` soft-deletes the dropped contact and copies its scratch note into a private note; it does not move links, activity or tags.

### 1.5 Permissions lane

- Own lane since PERM-1: role keys `contacts.view/create/edit/delete` (`docs/decisions/permissions.md`, PERM-1/2 entry). The page reads `modulePermissions.contacts` (`contacts-page.tsx:107`); its header comment still says "rides the Tasks permission lane" (`:7–8`, stale).
- Per-item sharing: read policy `can_access('contact', id, 'view')` (`20261006210000_perm_sharing.sql:755–760`); companies likewise.
- **New contacts default to private** in every workspace (`workspace_share_defaults.contacts DEFAULT 'private'`, `20261006210000_perm_sharing.sql:47`; decision "New contacts, including ones a booking creates, are private"). The default is changeable in Settings (`src/features/sharing/share-defaults-panel.tsx:55–56`), but **there is no share control on a contact or company page**: `ShareMenu` is used by Tasks, Calendar and Notes only. `docs/decisions/permissions.md:92` lists "the contact group/merge bar" as hidden until finished.
- Home's two Contacts widgets still gate on the **Tasks** lane (`src/features/dashboard/registry/catalog.ts:99,109`).

### 1.6 MCP (`supabase/functions/moduo-mcp/modules/contacts.ts`, `links.ts`, `search.ts`)

| Tool | Does |
| --- | --- |
| `contacts_list` | People + companies, up to 500 each, filtered to what the key's person can see. No "truncated" flag. |
| `contacts_get` | A contact or company with its live links. |
| `contacts_search` | Text search over people and companies (GS-5 functions). |
| `contacts_create` | Name, email, phone, title, company, status. **Defaults status to "lead"** (`:253`) while the app and the op default to none. |
| `contacts_update` | Scalars only (name, email, phone, title, note, company). |
| `contacts_set_status`, `contacts_link`, `contacts_unlink`, `contacts_delete`, `contacts_import` | As named. |
| Spine tools | `links_search_entities`, `links_list`, `links_suggest`, `links_create`, `links_set_kind`, `links_delete`, `comments_list`, `comments_add`; `search`. |

Not exposed: company create/update/delete, multi-value fields (emails, phones, addresses, dates), custom fields and field defs, favourites, restore, groups, merge, Needs attention / Reconnect reads, tags on contacts (generic tag tools aside).

### 1.7 Other integrations

| Area | State | Evidence |
| --- | --- | --- |
| Home widgets | Two: **Needs attention** (overdue follow-up, no touch > 14 d, stale lead > 30 d) and **Reconnect** (quiet > 30 d, top 6). Both compute "last touch" from `updated_at`, i.e. the last record edit. | `src/lib/runtime.web.contacts.ts:470–502`; `src/features/contacts/needs-attention.ts:8–11`; widgets in `src/features/dashboard/ui/widgets/` |
| Global search (⌘K) | Contacts and companies are on the search contract with access checks and typo tolerance; results open `/contacts?type&id`. | `20261029130000_contacts_events_search.sql:1–20`; `src/components/app/global-search-palette.tsx:76–77`; `src/lib/entity-open.ts:118` |
| Command palette | "Open Contacts", "New contact", "Import contacts" (round-trip through `?action=`). | `src/components/app/global-command-palette.tsx:436–470` |
| Quick capture (⌘⇧K) | **Yes, a Contact type exists** but it is the provisional one-line "name only" capture; `/contact` in a note or capture also creates by name. | `capture-type.tsx`; `src/features/spine/capture-command.ts:155`; `src/features/notes/editor/plugins/slash-menu-plugin.tsx:348` |
| Capture "From:" chip | An open contact rides along on any capture (Tasks call 93). | `contacts-page.tsx:156–165` |
| References (RF-1) | The **spine** defines the contact/company resolver: chip = avatar + name (company = icon); card = "role · company" and email. Contacts itself defines none of it, and the card lacks the "last contact, open tasks" Tasks ❓55 asked for. **A deleted contact never shows "Deleted":** the access check filters deleted rows, so it comes back empty and reads "Private item", even to its owner (`resolvers.ts:6–12, 71–84`). | `src/features/spine/references/resolvers.ts:273–300, 384–385`; `src/lib/runtime.web.previews.ts:183–227` |
| Chat | "Start a conversation" in the contact and company ⋯ menus; decisions and "Mentioned in" lines on both hubs. `ClientTimeReport` has empty Chat slots (`chat` prop not passed from `contact-hub.tsx:394–401`). | `contact-hub.tsx:267–271`; `company-hub.tsx:208–210`; `linked-sections.tsx:15` |
| Tasks | Projects carry `client_contact_id` or `client_company_id` (MOD-155); a contact that is a project's client shows its work and time. Follow-up = an ordinary task in Inbox titled "Follow up with X", **no due date**, linked `follow-up`. | `followup.ts`; `contacts-page.tsx:405–427` |
| Mail | Mail loads the whole directory and matches senders in memory; its own Contact panel and "Add as contact" live in Mail (`src/features/email/panels/contact-view.tsx`, `src/features/email/reader/who-card.tsx`), creating by name + email only. | `src/features/email/hooks/use-mail-page-wiring.tsx:197–215, 470–480` |
| Calendar | Bookings make or match a contact (`origin='booking'`). Event guests are not matched to contacts. | `20261006210000_perm_sharing.sql:307–312`; `CP/.design/calendar-v2/REPLAN.md:583` |
| Notifications | No contact-specific notifications. Comments on a contact notify participants only, because a contact has no owner for that rule (`20260714120000_comments_notify_owner_participants.sql:13`). Birthdays have a countdown on the card but no reminder, although `model.ts:78` says the label "drives reminders". | `20261013110000_notifications_v3.sql:775` (notice visibility); `src/features/contacts/dates.ts` |
| Activity | Every op writes `module_activity` (module `contacts`); the page shows the contact's own 30 newest. | `use-contact-hub.ts:57–65` |
| Offline | None: nothing kept on the device, no offline writes. | `docs/data-layers.md:179, 229` |
| Keys | Hotkey scope for `/contacts` is `global`; no `contacts.*` keys registered. Directory ↑↓ ↩ `/` only. | `src/lib/hotkeys/registry.ts:17,37` |
| Tests | 18 unit test files in `src/features/contacts/`; e2e `e2e/contacts/{deeplink,followup,hub,import,link}.spec.ts`, `e2e/tests/visual/contacts.spec.ts`, themes anchor pages; SQL `supabase/tests/contacts_guard_access.test.sql`, `contacts_company_link.test.sql`; MCP `moduo-mcp/modules/contacts.test.ts`. | |

## 2. Shared app pieces Contacts adopts or doesn't

| Shared piece (where it lives) | Adopted? | Evidence |
| --- | --- | --- |
| 3×3 layout: left = navigation, centre = main surface, right = context, bottom bar | **Partly.** Uses `FeaturePanelsShell`, but the **left panel is the list** and the centre is the record. There is no navigation (no views, sections, saved filters, Needs you). | `contacts-page.tsx:638–666, 784–798` |
| Kit `Row` (`src/components/ui/row.tsx`) | **Not.** Hand-rolled `DirectoryRow`, two lines, fixed `px-2 py-1.5`, ignores `--row-h`. | `contact-directory.tsx:90–140` |
| `Card` / `ItemCard` | Not. Details card is its own grouped block. | `contact-details-card.tsx` |
| `GroupHeader` | Not. Own `LetterHeader`, and "★ Favorites" as a letter. | `contact-directory.tsx:190–195, 665` |
| `MetaCount` | Not. Counts are baked into labels ("People 42", "People (3)"). | `contact-directory.tsx:457–458`; `company-hub.tsx:305` |
| `PropertyRow` | Not. | grep: no import in `features/contacts` |
| `NavRow` | Not (no navigation). | |
| `Toolbar` | **Yes**, directory top rows. | `contact-directory.tsx:450, 511` |
| `FilterBar` / `DisplayMenu` | Not. Status and tag filters are separate dropdowns; sort is an icon toggle. | `contact-directory.tsx:511–595` |
| `Chip` | Not. Status uses `Badge` + dot; tags use the older `TagChip`. | `contact-status-badge.tsx`; `contact-directory.tsx:20, 558` |
| `EmptyState` | **Yes** (directory, centre). | `contact-directory.tsx:638–660`; `contacts-page.tsx:748` |
| `Feed` | Not. Own `ActivityTrail`. | `ui/activity-trail.tsx` |
| `DateField` | Not on the card (dates edited in the edit form's own inputs). | `contact-hub-editors.tsx` |
| `Avatar` | **Yes.** | |
| `DetailTitle`, `Eyebrow` | Yes (DF-18 standard). | |
| Right-panel registry, title dropdown, "← item" stack (SH-1) | **Partly.** Registered with one view (Notes); `onChange` is a no-op; panel hidden with no selection. The stack works only because `RightPanel` provides it. No Contacts view is offered to other modules (Mail built its own Contact view). | `panel-views.ts`; `contacts-page.tsx:762–782`; `src/components/app/right-panel.tsx:1–13` |
| Quick capture registry (⌘⇧K) | **Partly.** Provisional line type, name only. ⌘N on `/contacts` opens the old modal instead. | `capture-type.tsx`; `contacts-page.tsx:219–227` |
| References (RF-1) | **Partly, owned by the spine, not Contacts.** | §1.7 |
| `@ # /` grammar | Partly: contacts are `@`/`/contact` targets and link chips; no `#` use. | `slash-menu-plugin.tsx:348` |
| Bottom-bar mode (82b) | Not. No selection, no bulk. | `bottom-bar-mode.ts` callers |
| Key map conventions | Not. No module keys, no `?` sheet entry. | `hotkeys/registry.ts` |
| Notification table | Not. No contact rows. | |
| Time & region | Indirect only (via `ClientTimeReport`); birthday countdown uses local dates. | `client-time-report.tsx:44–45` |
| State rules: loading / empty / filtered-to-nothing | **Yes** in the directory; the hub has loading, error + retry. | `contact-directory.tsx:614–660`; `linked-sections.tsx` |
| State: offline | Not. | `docs/data-layers.md:179` |
| State: read-only | **Yes.** `canEdit` hides writes, drag and suggestions. | `contacts-page.tsx:108, 648–663` |
| State: very large | **Partly.** Truncation notice at 10,000 / 5,000 rows, but no virtualization, and Home widgets read every contact without a cap. | `contacts-page.tsx:792`; `runtime.web.contacts.ts:470–490` |
| Density | Not. Rows ignore `--row-h`. | `contact-directory.tsx:113` |
| Agent-session status pattern | Not applicable today (no agent actions surface on the page beyond activity names). | |
| Undo toast | **Yes** (delete contact, remove company). | `contacts-page.tsx:557, 617` |

## 3. What other modules already expect from Contacts (the seams)

Path prefixes: **CR** = this worktree; **CP** = `.claude/worktrees/calendar-plan`; **MB** = `.claude/worktrees/modest-borg-b850ec` (Home widgets); **EN** = `.claude/worktrees/elegant-newton-abe061` (holds `specs/chat-v2.md` and `specs/tasks-v3.md`, which commit c2d4ad995 removed from this branch). Notes v2 was read from `origin/t/maciej/notes-replan`.

### 3.1 Mail v4 (the most concrete consumer)

| Where | What it says | What it asks of Contacts |
| --- | --- | --- |
| `specs/mail-v4.md:119` | "Views, in order: **Contact ⌥1** (opens first), Today ⌥2, Task ⌥3, Details ⌥4, Note ⌥5" | Contact is Mail's **default** right-panel view (call 3a). |
| `specs/mail-v4.md:120` | "name, role and company, address; "Open work with Ana" with its count; Next meeting; Recent mail; Company ("Client" or "Your team"); Open in Contacts. Unknown sender: "Not in your contacts", Add as contact…" | A person card, an "Add as contact" flow, and "Open in Contacts". |
| `specs/mail-v4.md:513` (MV4-5) | "Contacts should answer by address: `{ company, companyKind, companySize, openCount, openWork (top 5), nextMeeting }`." | **A lookup-by-email read.** Mail already reads role, company, open-task count and next meeting itself, from the directory and links (`whoFor`, `contactDetailFor`). What Contacts doesn't answer: company kind ("Client" / "Your team", today guessed from a shared domain), an unknown sender's company and size, and the full open-work count. The fixture (`v4ContactWorld`) stands in for those. |
| `specs/mail-v4.md:214` | "Contact offers Add as contact only for a person." | Person vs automated sender is Mail's call; Contacts needs a one-gesture create from an address. |
| `specs/mail-v4.md:93`, `:509` | "A Contacts group as a recipient shows its name and count ("Fjordline team (3)")"; "Contacts has no groups (or tag-group) API for Mail; the composer takes `composeGroups` (`{ id, name, members: { name, email }[] }`)" | **Groups as recipients** (call 16b), with a fixed shape. |
| `.design/email-v4/REPLAN.md:343` (call 16) | "contact groups as recipients (from Contacts' tags)" | Assumes groups = tags. Conflicts with the `contact_groups` tables PERM-6b already created (§4). |
| `specs/mail-v4.md:333` (decision 21) | "Contacts' company, open work, next meeting and tag groups" | The full list of reads Mail depends on. |
| `specs/mail-v4.md:130`, `:550`, `:569` | "l (Link to…): tasks, projects, notes, contacts, events"; contact as a drop target; web Mail lists threads linked to contacts | Contacts stays a link target and its hub shows mail. |
| `specs/mail-v4.md:593` (call 164) | "display name matches a contact's while the address is on another domain (`lookalike`…)" | The mail engine reads contact names + addresses. |
| `specs/mail-v4.md:395` | "it doesn't become a help desk or a CRM." | Mail's own depth line; the CRM depth sits in Contacts. |

### 3.2 Calendar v2 (`CP/.design/calendar-v2/REPLAN.md`, a live file; line numbers as read at 2026-12-08 night)

| Where | What it says | Ask |
| --- | --- | --- |
| `:245` | "**Contacts (when rebuilt):** "last and next meeting with Anna", from guests matched to contacts (C7)." | A "last met / next meeting" line on the contact. |
| `:353`, `:595–598` (C7 ✅) | "Attendees … gain matching to contacts by email"; "a guest who is a contact links the event to that contact"; status (`:585`): "Not built: … guests linked to contacts." | Contacts must be matchable by email; events link to contacts. |
| `:898` (★C26 ✅a) | "for each guest who is a contact: last met, next meeting, the latest email thread with them" | Feeds the "Before this meeting" section. |
| `:1253` | "**Contacts, Home and Mail** all want "last and next meeting with this person": one read in the Calendar spec serves all four." | Calendar owns that read. Mail `:513` wants it from Contacts by address. **Settle who serves it.** |
| `:158` (built) | "a contact made or matched per booking" | Booking already writes contacts. |
| `:1507–1512` (C67c) | "**Book again** on a past booking and on the contact it made." | A "Book again" action on the contact. |
| `:787` (C18 ✅) | "**birthdays** from your contacts (Contacts already stores dates)" | Calendar reads `contacts.dates`. |
| `:684–688` (C12) | "Remind me ▸ **At my next meeting with…** a person"; other cue triggers "(opening … a contact …) wait for those modules' rebuilds" | A cue when a contact opens. |
| `:1504` (C66), `:1536` (C70b) | saved views "narrowed to a project or a company"; "hours in meetings and sessions per client" on "a project's or company's page" | Company as a scope; hours on the company page. |

### 3.3 Chat v2 (`CR/.design/chat-v2/REPLAN.md`, `EN/specs/chat-v2.md`)

| Where | What it says | Ask |
| --- | --- | --- |
| REPLAN `:322` (★CH2 ✅B), `:232` | "link a channel to a **project**, a **client** (company or contact) or a **team**"; a linked channel is an `entity_links` row | A client's channel hangs off the contact/company. |
| REPLAN `:328` | ""Start a conversation for Acme rebrand" in a project's ⋯ and on a client's hub" | A "Start a conversation" action on the hub. |
| REPLAN `:450` (CH11), `:476` (CH13) | "the client's hub get[s] a line "Conversation: Acme · 3 new""; decisions show "on the project's overview or the client's hub" | The hub accepts rows from other modules. |
| spec `:85`, `:455` (CV-14) | "a row Chat adds to the hub's Linked itself"; "`chat_decisions_for_item` for the client's hub" | Built on the Chat side; the hub must render it. |
| spec `:355` | "A decision from a direct message shows on the mentioned contact to the conversation's readers only" | Per-reader rows on the contact page. |
| REPLAN `:488` (CH14) | "`@` finds people first, then things: teams, projects, tasks, notes, contacts…" | Contacts in the shared `@` picker. |

### 3.4 Home widgets (`MB/.design/home-widgets/`)

| Where | What it says | Ask |
| --- | --- | --- |
| `REPLAN.md:238` (★H6 ✅b), `:240` | scoped pages for "one project, one client (contact or company), one person, or one tag"; "A "Client: Acme" page shows Acme's tasks, the next Acme meeting, recent mail from Acme people…" | A client scope keyed on a contact or company. |
| `REPLAN.md:315` (H11 ok); catalogue `:66` (W21) | "Needs attention + Reconnect … merge into "People to reach"" | One merged people list (today two widgets). |
| catalogue `:65` (W20 Portfolio, wave 1) | "Every client … in one row each: last touch, next meeting, open and overdue tasks, unread." | Needs a "who is a client" signal. |
| catalogue `:67` (W22, wave 2) | "Contacts by status (your renamable statuses: Lead, Proposal, Active…)" | **Depends on status**, which Mike's v4 direction removes. |
| catalogue `:68–69` (W23, W24) | "contacts with a time zone"; "Birthdays, anniversaries and renewals from contact fields." | A time-zone field; dates. |
| `REPLAN.md:1013` (W60, H48 unanswered) | "People who matter … Contacts, Mail, Chat, Tasks" | Chosen people; waits on Portfolio. |

### 3.5 Tasks v3 (`CR/.design/tasks-v3/REPLAN.md`, `EN/specs/tasks-v3.md`)

| Where | What it says | Ask |
| --- | --- | --- |
| spec `:36`, `:365` | "client link (a person or a company, never both: MOD-155)"; `client_contact_id` / `client_company_id` | Tasks projects already point at a contact or company as the client. |
| spec `:113`, `:289` | "a person assigns; a team routes; a project files; a contact … links"; "`@Anna` (contact) stays as a chip" | Members assign, contacts only link. Keep the split. |
| REPLAN `:1496` (❓55) | "| Contact | avatar · name | avatar, name, role · company, last contact, open tasks |" | **The chip and card Contacts must supply** (RF-1). |
| spec `:269` (AC6.4), `:343` | "Waiting on client shows and the client's hub rolls up tasks, waiting and time"; "her email arriving clears it" | Hub shows waiting + hours. |
| REPLAN `:2172` (❓75 ✅), `:2224` | the report opens "from a client's hub in Contacts"; "done for Anna, with hours" | A report entry on the hub. |
| REPLAN `:1262–1274` (❓50) | "Contacts with statuses, which work as a pipeline"; "follow-ups that resurface when someone goes quiet"; "The pipeline itself belongs to a future Contacts re-plan" | Explicitly hands pipeline + resurfacing follow-ups to this re-plan. |
| REPLAN `:2580`, `:2591` (❓93) | "Capturing while … [a] contact is open adds a removable "From: …" chip"; "Create task from this" in a contact | Built (`useCaptureSource`, contacts-page.tsx:156–165). |
| REPLAN `:2024` (❓72) | "Contacts: Notes." | Today's only panel view. |

### 3.6 Others

| Where | What it says | Ask |
| --- | --- | --- |
| `specs/native-foundation.md:23` | "| 9 | Contacts, Home | |" | Native row 9 has an empty "Delivers" cell: nothing specced. |
| `specs/native-tasks.md:1149` | "Links from a task to … contacts, and their reference previews (with each module)" | Deferred; needs the contact preview. |
| `docs/PRODUCT_BRIEF.md:35` | "A client is not a workspace member: the planned answer is a shared client page per project, reached by a link" | The outward client page is **per project**; the inward "client's hub" other modules write to is the contact/company page. Two different things. |
| `docs/PRODUCT_BRIEF.md:56`, `:100` | "rolls up every linked email … with zero manual logging … Mail does not yet link itself to a contact as it syncs" | The brief admits the mail roll-up isn't automatic. |
| Notes v2 REPLAN `:565` (N21, unanswered) | "keep the Notes view on a contact or company, with "New linked note"" | Notes view stays a panel view. |
| Notes v2 REPLAN `:410–413` (★N5) | "`@` lists people first … then things … contacts, companies"; "The old `/contact`, `/company` names keep working for a while" | Shared `@` grammar. |
| `docs/decisions/permissions.md:92` | "**Hidden until finished:** … the contact group/merge bar (no group list; merge doesn't move links)." | See §4. |

### 3.7 Conflicts between the seams

1. **Groups.** Mail call 16 says groups come "from Contacts' tags"; `mail-v4.md:509` says no group API exists; PERM-6b's `contact_groups` tables and functions already exist in the database, unused (§1.4). One answer is needed.
2. **"Last and next meeting".** Calendar `:1253` owns it; Mail `:513` wants it in the Contacts by-address read. Contacts should compose Calendar's read, not compute its own.
3. **Status.** Home W22 and Tasks ❓50 lean on renamable statuses as a light pipeline; Mike's v4 direction removes status for relationship + warmth.
4. **Client.** Tasks has `client_contact_id` / `client_company_id` on projects; Chat links channels to a company or contact; Home scopes to a client. Contacts has no "this is a client" flag of its own: client-ness is derived from those links (or a status/relationship). v4 must name one source.

## 4. Open board items touching Contacts, checked against the code

| Item | What it asks | In the code today |
| --- | --- | --- |
| **MOD-190** (PERM-6b) | Contact groups list, share screen, safe merge, re-enable the share bar | **Open, hidden.** Tables and four functions exist (`20261006210000_perm_sharing.sql:377–408, 1329–1408`); no app or MCP caller (only `src/lib/min-build.ts` allow-lists them); `docs/decisions/permissions.md:92` "Hidden until finished". |
| **MOD-357** | A spec for contact groups | **Open.** No spec mentions contact groups (`specs/` has none; `specs/permissions.md` was removed in c2d4ad995). Mail's call 16 meanwhile assumes groups come "from Contacts' tags". |
| **MOD-363** | Merge must move links and activity | **Open.** `contact_merge` copies the dropped contact's scratch note into a private note and soft-deletes it (`:1382–1406`); links, activity, tags, registry entry and group memberships stay on the dead row. |
| **MOD-369** | Contact groups list and share screen | **Open.** No group UI anywhere; no `ShareMenu` on contact or company pages. |
| **MOD-374** | Re-enable the share bar | **Open.** Combined with the private default (§1.5), a single contact can't be shared from the app. |
| **MOD-45** | No offline writes for Contacts | **Confirmed.** No contacts collection in `src/lib/sync/`; `docs/data-layers.md:179` "nothing is kept on the device". |
| **MOD-227** | Contacts metadata as local collections (paused) | **Confirmed not started.** Every read is a live Supabase call (`runtime.web.contacts.ts`). |

## 5. What's strong, and what's broken or missing

### 5.1 Genuinely strong (keep)

1. **The write layer.** Every change is one intent op: permission guard, write, `entities` registry upsert, attributed activity, in one transaction. Per-contact edit checks (MOD-572), company-link sync in the database for every writer (2026-10-20), soft delete with a real Undo (`contacts_op_restore`).
2. **The record shape.** Labelled multi-value emails/phones/addresses/urls with a derived primary, labelled dates, workspace custom fields (text, number, url, select…), favourites, avatar. This is iOS-grade and covers the "phone contacts" use.
3. **Linking machinery.** Spine links with kinds, suggestions that never apply themselves, drag-to-link with duplicate and self-drop guards, `@`/`/contact`, the company union with "via" provenance, tombstones for deleted items.
4. **Search and deep links.** Contacts and companies are on the global search contract with access checks and typo tolerance; `/contacts?type&id` deep links, back/forward, stale-id cleanup (`contacts-page.tsx:232–244`).
5. **Pure, tested helpers.** vCard, CSV import with dedupe preview, paste-to-parse, letter index, duplicate finder, roll-up and company union: 18 unit test files, 6 e2e specs, 2 SQL tests.
6. **Cross-module hooks already plugged in.** Capture "From:" chip; Chat's Start a conversation, decisions and Mentioned-in; Tasks' client work and time report; Notes panel view; booking makes a contact.
7. **Quiet tone.** No red, no "log activity" button, warn-never-block duplicates, suggestions never auto-applied. These match the design rules and the users' complaints about CRMs (§5.2 below is about gaps, not tone).

### 5.2 Broken or missing, by kind

**Structure**

| # | Problem | Evidence |
| --- | --- | --- |
| S1 | The left panel is the list, so there is no navigation: no views, saved filters, "Needs you", groups or relationship circles. The 3×3 rule puts navigation left and the main surface centre. | `contacts-page.tsx:638–666`; BRIEF promised saved filters (`.design/contacts/BRIEF.md:56`), never built. |
| S2 | People and Companies are two separate lists behind a toggle; no "All", no table, no board. | `contact-directory.tsx:451–460` |
| S3 | The record is one long column (header, actions, last touch, details, suggestions, people, five fixed sections, client work, activity) with a separate Edit mode. | `contact-hub.tsx:170–414` |
| S4 | The right panel has one view and nothing to switch to; it disappears with no selection. | `panel-views.ts:8–10`; `contacts-page.tsx:780, 796` |
| S5 | Two definitions of "last touch": the page uses activity + link dates (`rollup.ts`), Home's widgets use the row's `updated_at` (`runtime.web.contacts.ts:492–494`; `needs-attention.ts:8–11`). | |
| S6 | No concept of what a person is to you (relationship), of a client, or of a circle. "Client" exists only as a Tasks project field (`client_contact_id` / `client_company_id`). | §3.7 conflict 4 |
| S7 | Favourites are one flag on the shared row, so a teammate's star is everyone's star. | `contacts.is_favorite` (v2 decision (e), `docs/decisions/contacts.md:30`) |

**Trust bugs (silently wrong, or promises not kept)**

| # | Problem | Evidence |
| --- | --- | --- |
| T1 | Reconnect and Needs attention treat a record edit as a touch. Fixing a phone number "reconnects" someone; emailing them doesn't. | `runtime.web.contacts.ts:492–494`; `needs-attention.ts:8–11` |
| T2 | "Add task" makes "Follow up with X" with no due date, so it never shows as overdue in Needs attention (which needs a due date). | `followup.ts`; `contacts-page.tsx:405–427`; `runtime.web.contacts.ts:93` |
| T3 | Empty-section copy promises what isn't built or planned: Emails "Fills automatically when Email syncs" (Mail doesn't auto-link, `docs/PRODUCT_BRIEF.md:56`); Payments "land here when Finance ships" (Finance is out, `docs/agents/designer-brief.md:60`). The centre empty state repeats "payment". | `linked-sections.tsx:24–41`; `contacts-page.tsx:751` |
| T4 | "N possible duplicates — review" opens the first contact; there is no merge, so the banner never goes away. | `contact-directory.tsx:600–612` |
| T5 | New contacts are private to their creator in every workspace, and no contact page has a share control. In a two-person agency, each partner's client contacts are invisible to the other, with no way to share one. | `perm_sharing.sql:47`; `ShareMenu` callers (Tasks, Calendar, Notes only) |
| T6 | Statuses are "renamable in settings" in comments, the manifest and Home's W22, but there is no rename UI and no way to type a new label: the pill offers No status, the four defaults, and the contact's current label if it came from import or an agent. | `status.ts:1–6`; `contact-hub-parts.tsx:74–83`; MB catalogue `:67` |
| T7 | An agent's `contacts_create` makes every person a **Lead**; the app makes them "No status". | `moduo-mcp/modules/contacts.ts:253` vs `status.ts:23` |
| T8 | Birthdays "drive reminders" per the model, but nothing reminds. | `model.ts:78`; `dates.ts` |
| T9 | Home's Contacts widgets gate on the Tasks lane, not Contacts. | `dashboard/registry/catalog.ts:99,109` |
| T10 | Widget reads fetch every contact without a cap or truncation notice; MCP `contacts_list` stops at 500 without saying so. | `runtime.web.contacts.ts:470–490`; `moduo-mcp/modules/contacts.ts:97–121` |
| T11 | A deleted contact referenced in a task, note or message reads "Private item", never "Deleted contact", even to the person who deleted it, so the RF-1 Deleted state never appears for contacts. | `src/features/spine/references/resolvers.ts:10–12, 71–84` |

**Capability gaps**

| # | Gap | Who needs it |
| --- | --- | --- |
| C1 | No groups / lists (DB exists, no UI, no API). | Mail call 16 (recipients), PERM-6b sharing, Mike's v4 Groups |
| C2 | No merge that moves links, activity and tags. | Import, booking duplicates, T4 |
| C3 | No "by address" read for Mail. Mail loads the whole directory and derives role, company, open tasks and next meeting itself; company kind (Client / Your team), company size and the full open-work count have no source (a fixture stands in). | `specs/mail-v4.md:513`; `use-mail-page-wiring.tsx:197–215` |
| C4 | Calendar guests aren't matched to contacts; no "last met / next meeting" on a contact. | CP REPLAN `:243, :583` |
| C5 | Company page has no client work/time report, though a company can be a project's client (MOD-155). | `client-time-report.tsx:25–40` |
| C6 | No relationship, keep-in-touch cadence, warmth, "also knows", or pipeline/deal. | Maciej's 12-08 ask; Mike v4; Tasks ❓50 |
| C7 | Import is CSV only; no vCard/Google/Apple import; no bulk export; no bulk select or bulk edit. | personal use; agency migration |
| C8 | Capture is name-only; no "add in a sentence", no "Add as contact" with email from other modules except Mail's own. | `capture-type.tsx` |
| C9 | MCP lacks company writes, multi-value fields, custom fields, favourites, restore, groups, merge and the attention reads. | §1.6 |
| C10 | No offline, no local collection. | MOD-45, MOD-227 |
| C11 | Private notes (`contact_private_notes`) exist in the DB with no UI. | §1.4 |
| C12 | Reference card lacks "last contact, open tasks". | Tasks ❓55 |

**Visual seams**

| # | Seam | Evidence |
| --- | --- | --- |
| V1 | None of the Tasks v3 row/list kit: hand-rolled two-line rows with fixed padding (no density), own letter headers, own activity trail, `Badge` status, separate filter dropdowns. | §2 |
| V2 | "Add task" uses a calendar-plus icon. | `contact-hub.tsx:304–306` |
| V3 | Edit mode swaps the card for a form with Save/Cancel, unlike Tasks' in-place editing. | `contact-hub.tsx:226–240, 346–361` |
| V4 | Counts baked into labels ("People 42", "People (3)") instead of `MetaCount`. | `contact-directory.tsx:457`; `company-hub.tsx:305` |
| V5 | "★ Favorites" is drawn as a letter header with a glyph. | `contact-directory.tsx:665` |
| V6 | Five fixed sections always render, so a new contact is a page of empty promises. | `linked-sections.tsx` |

**No way in (discoverability)**

| # | Problem | Evidence |
| --- | --- | --- |
| W1 | "Email" opens the OS mail app (`mailto:`), not Moduo's composer. | `contact-hub.tsx:289–293` |
| W2 | No module keys and no `?` entries; the directory knows ↑↓ ↩ `/` only. | `hotkeys/registry.ts:37` |
| W3 | Needs attention and Reconnect live only on Home; the module has no "who needs me" surface. | catalog `:92–110` |
| W4 | ⌘N on `/contacts` opens the old modal; ⌘⇧K's Contact type is a different, thinner flow. Two entries, two behaviours. | `contacts-page.tsx:216–227`; `capture-type.tsx` |
| W5 | Sharing, groups and merge are hidden; status renaming has no entry point. | §4, T6 |
| W6 | Contacts offers no right-panel view to other modules, so Mail rebuilt its own Contact view. | `src/features/email/panels/contact-view.tsx` |

## 6. Root cause

**Who it was specified for.** The June 2026 brief specified Contacts for the **spine**, not for a person: "the spine's proof-of-concept", "~90% roll-up", "almost no native depth of its own", for a solo operator replacing a spreadsheet CRM (`.design/contacts/BRIEF.md:3, 14`). Its one great moment, a page that fills itself, depends on other modules producing links. They mostly don't: Mail doesn't link on sync (`docs/PRODUCT_BRIEF.md:56`), Calendar guests aren't matched, payments will never come. So the hub is usually a page of empty promises (T3, V6).

**Which reversals share one shape.** Each later round bolted native depth onto a record that was designed to need none, one field at a time, without a model of *what a person is to you* or *who can see them*:

| Started as | Then | Then |
| --- | --- | --- |
| No custom fields at alpha (DESIGN_BRIEF §13) | v2 adds custom fields + defs | v3 adds single-select |
| Right context strip (DESIGN_BRIEF §6) | v2 removes the right panel ("everything on the card") | NO-7b puts a Notes view back; 3×3 now requires switchable views |
| Status Lead/Active/Dormant/Archived, renamable | v2 makes status optional | Mike's v4 removes status; Home W22 and Tasks ❓50 still build on it; rename never built |
| "No pipeline, ever" | Tasks ❓50 hands the pipeline to this re-plan | Mike's v4 adds Deals; Maciej asks for "closer to a real CRM" |
| Rides the Tasks permission lane | PERM-1 own lane; PERM-2b private by default | Share/group UI never built; widgets still on the Tasks lane |
| Company FK + link written by the page | FX-9 client dual-write | 2026-10-20 database triggers |
| Follow-up = an ordinary task | Needs attention depends on its due date | The button never asks for one |

The audience moved under it too: solo operator (June) → small agency first (2026-10-21) → also friends and personal contacts (Maciej, 2026-12-08). A spine-first record with an optional sales status can't serve "my clients", "my partner's clients" and "my sister" at once. That is the gap Mike's lenses and relationships tried to fill.

## 7. Early-decisions audit

Who: **M** = Maciej, with a record that he ratified that item · **A·DoR** = agent-drafted, accepted when the spec passed its readiness gate (2026-06-25), no per-item record of his call · **A·fb** = agent research shaped by his testing feedback, no per-item record · **A** = agent, build-time · **K** = Mike's grill rounds (2026-10-16) · **K·UX** = the same-day competitive UX pass in Mike's session. Verdicts are this lane's recommendation, for Maciej's call.

### 7.1 v1 brief and spec (June 2026; agent-drafted brief and spec, accepted at DoR 2026-06-25)

| Decision | Who | Verdict | Why |
| --- | --- | --- | --- |
| Depth ceiling "Folk-lite" | A·DoR | **Adjust** | His 12-08 ask is "closer to a real CRM" for client work *and* personal contacts. Raise the ceiling to "light CRM for 2–5 people", still no enterprise. |
| No pipelines / deal stages / kanban | A·DoR | **Open ★** | Tasks ❓50 and Mike's Deals both push the other way; needs one call (deals vs groups-with-stages vs project-as-deal). |
| No forecasting, quota, scoring, custom objects, workflows | A·DoR | Keep | Still the enterprise trap; competitors' "overkill" complaint. |
| No marketing automation, sequences, web forms, internet enrichment | A·DoR | Keep | Own/connect/skip: connect via MCP, don't build. |
| Status field, renamable labels | A·DoR | **Open** | Never renamable in practice (T6); Mike removes it; Home W22 depends on it. |
| Auto roll-up, no "log activity" | A·DoR | **Keep, adjust** | Core value, but only real if Mail and Calendar link on their own (C3, C4). Mike's "Log adds a linked note" is a fair middle. |
| Follow-up = one ordinary linked task | A·DoR | **Keep, adjust** | Keep the task; ask for a "when" so it surfaces (T2). |
| CSV import as the adoption gate | A·DoR | Keep, extend | Add vCard and Google/Apple for the personal use (C7). |
| Tags + saved filters | A·DoR | Adjust | Tags stay; saved filters became "views" in Tasks; build those. |
| Suggest links, never auto-link | A·DoR | Keep | Matches "connections are the product; easy to remove". |
| Person↔company = link canonical + FK | A | Keep | Now enforced in the database, one company per person (2026-10-20). |
| Long notes live in Notes, linked | A·DoR | Keep | Notes v2 N21 keeps the Notes view on a contact. |
| No graph view | A·DoR | Keep | Product brief non-goal. |
| Contacts rides the Tasks permission lane | A | Already reversed | PERM-1 gave it its own lane; finish the widget gating (T9). |
| Right "context strip" (suggestions, tags, quick actions) | A·DoR | Reversed in v2 | Superseded by the 3×3 rule's switchable right panel. |
| Needs attention thresholds 14 d / 30 d | A | Adjust | Fine as defaults, but the signal is wrong (T1). |

### 7.2 v2 redesign (2026-06-28; agent research + designer testing feedback)

| Decision | Who | Verdict | Why |
| --- | --- | --- | --- |
| One calm iOS-style card, no right-panel dependency | A·fb | **Adjust** | The 3×3 rule (48b) and "right panel switches views" now apply; the card can live in the right panel as a peek or in the centre. |
| Typed multi-value fields with labels and a primary | A·fb | Keep | Strong, and what Mail's matching needs. |
| Progressive disclosure ("add field") | A·fb | Keep | |
| Workspace-wide custom fields (no EAV) | A·fb | Keep | Revisit per-group fields only if Groups land. |
| Status optional | A·fb | Keep if status survives | |
| Favourites as a flag on the row | A·fb | **Reverse** | Shared across members (S7); favourites are personal. |
| Action row repointed at Moduo verbs | A·fb | Keep, fix | "Email" must open Moduo's composer (W1). |
| Relationships (introduced-by, reports-to) as contact links | A·fb | Open | Deferred by v3 (a); returns as Mike's "also knows". |
| vCard share, A–Z letter index, favourites | A·fb | Keep | The phone-contacts use. |
| "Haven't talked in N" + Reconnect widget | A·fb | Keep, fix | Merge into Home's "People to reach" (H11), with a real last-touch signal. |
| Skip pipelines / forecasting / Notion-style DB | A·fb | Open with 7.1 | |

### 7.3 v3 fix pack (2026-07-02; every item ratified by Maciej)

| Decision | Who | Verdict | Why |
| --- | --- | --- | --- |
| (a) Person↔person = a plain People section; typed relations later | M | Adjust | "Also knows" / introduced-by is a cheap win for networkers. |
| (b) Single-select custom fields only | M | Keep | Multi-select later. |
| (c) Keep and upgrade the entry modal | M | **Adjust** | The app-wide ⌘⇧K capture with a type registry now exists; the Contact type body should absorb the modal (W4). |
| (d) Tags in the card header | M | Keep | |
| (e) A–Z default, Recent toggle | M | Keep, move | Into a `DisplayMenu` like Tasks. |
| Fixed linked sections always shown | M | **Adjust** | Drop Payments; show only what can fill; honest empty copy (T3). |
| Calm card: status in subtitle, share + delete in ⋯ | A (build pass, no named decider) | Keep | |
| Drag-to-link from the directory | M (FX-9 in the ratified fix pack) | Keep | |
| Edit as a mode toggle | A | Adjust | Tasks edits in place (V3). |

### 7.4 Mike's Contacts v4 direction (2026-10-16, unratified), element by element

| Element | Who | Verdict | Why |
| --- | --- | --- | --- |
| **Lenses per workspace** (Companies, Deals, Keep in touch) with presets Personal / Network / Business | K | **Open ★** | Good for "as small as a phone, as full as a light CRM". But per-workspace can't serve an agency member's personal circle inside a shared workspace; "off" must hide, not delete (customization rule). |
| **Relationship as the classifier** (multi-value; Friend, Family, … Client, Lead …; circles Personal / Work / Network) | K | **Keep, adjust** | Answers S6 and serves both audiences; the list and the word "circle" need Maciej's vocabulary pass. |
| Manual status removed | K | **Open** | Depends on the pipeline call; Home W22 and Tasks ❓50 would need renegotiating. |
| **Warmth** (Recent / Quiet / Silent) derived from the last real touch | K | **Keep** | Needs one honest last-touch signal first (T1, S5). |
| Workspace members are Teammates automatically | K | **Open** | Members aren't contacts today; Tasks says "a person assigns, a contact links". |
| **Relationship suggestions with a visible reason**, one tap | K | Keep | Same rule as link suggestions. |
| **Add in a sentence** (parse name, email, phone, links, handles, how met, relationship) | K | **Keep, move** | As the Contact body of the shared ⌘⇧K capture, not a Contacts-only box. |
| **Privacy:** Personal circle defaults to only-you with a lock (2+ members); solo hides the lock | K | **Adjust ★** | Today *every* contact is private by default with no share control (T5). One call should set Work vs Personal defaults and bring back sharing. |
| **Views per object:** Table, Board (by relationship, circle, company, warmth), A–Z list with favourites; shared or private saved views | K | **Adjust** | Reuse Tasks' views and `DisplayMenu`; "Table" risks the Notion-database non-goal, so keep it a list with columns. |
| **Keep in touch** cadence (by relationship or per person), quiet check-ins in Needs you and Home | K | Keep | Dex's hero feature; defaults are a call. |
| **Also knows** (introduced-by, same company, met together; a list) | K | Keep | |
| **Deals** object + one pipeline per workspace (stages editable, Won/Lost fixed, no automation) | K | **Open ★** | vs Groups-with-stages vs a Tasks project as the deal. Must not duplicate Tasks projects. |
| Winning suggests "make them a Client" + "start a project" | K | Keep | Suggest, never auto. |
| **Needs you** adapts (overdue follow-ups, check-ins, birthdays, silent clients; deal rules) | K | Keep | Same list as Home's "People to reach" (H11); one source. |
| Company page as the account view (people, deals, projects, hours, linked work with "via") | K | Keep | Fix C5 (company client time report). |
| CSV / vCard import with merge preview | K | Keep | vCard import isn't built yet. |
| Not in v4: multiple pipelines, sequences, forms, scoring, enrichment, invoices, graph | K | Keep | |
| **Peek** on row click, ⌘↩ for the page, ↑↓ walks people | K·UX | **Keep, map** | In 3×3 terms: list in the centre, record in the right panel (Tasks' pattern), full page on ⌘↩. |
| **⌘K palette** that finds anyone or parses a sentence | K·UX | **Reverse** | ⌘K is the app's global search; sentence parsing belongs to ⌘⇧K capture. |
| **Review mode** (card at a time, keyed actions) | K·UX | Keep, map | Reuse the bottom-bar mode pattern (Mail's triage, 82b). |
| **Groups** as Attio-style lists (a person in several, each with stage + note; "Add stages" makes a board) | K·UX | **Open ★** | Overlaps Deals, PERM-6b's shared groups, and Mail's groups as recipients. One concept, one name. |
| Keyboard: j k ↩ esc · t l e d x · g+letter · 1 2 3 · ? | K·UX | Adjust | Fit Tasks' keymap conventions; check collisions with app keys. |
| **Pinned facts** (4–6 per record, incl. "knows them best") | K·UX | Adjust | Pinning is cheap; "knows them best" needs per-member mail/meeting signals, and mail refs are owner-only (a privacy call). |
| Bulk select (relationship, group, tag, export, merge) | K·UX | Keep | Via the bottom-bar mode; merge needs C2. |
| Hover cards | K·UX | Keep | They are RF-1 reference cards; add last touch + open work (C12). |
| Timeline filters | K·UX | Keep | Via the kit's `Feed`. |
