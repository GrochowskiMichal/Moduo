# Contacts v4 research: visual and UX audit

> Research lane for the Contacts v4 re-plan (2026-12-08). Read-only audit of Contacts against Tasks v3 (the UI north star), Chat v2 and Mail v4. Worktree `t/maciej/contacts-replan` @ origin/maciej f7fa8a4fd. Paths are relative to `apps/app/src/` unless they start with `.design/`, `docs/` or `apps/`.
>
> Sizes below come **from class names**, not from measuring a render, unless a line says "measured". `.design/foundation/CONTROL_SIZING.md` doesn't exist in this worktree, so the control-sizing contract used here is DESIGN_RULES R1 (one rung = height + 14 px text + 14 px icon) and the density ladder in `styles/tokens.css` §7 (lines 819–905).

## Contents

1. The yardstick: the north-star kit and rules
2. Contacts today, surface by surface
3. The seam table
4. Live look
5. How the latest prototypes draw the shell
6. What this means for v4 (short)

---

## 1. The yardstick

**The rules Contacts is held to.** `docs/agents/designer-brief.md` (3×3 layout, the right panel switches views, quiet UI, no middle dot "·" in UI copy, no red as decoration, no rotated text, no AI colour, pink isn't the accent, density as a setting), `docs/DESIGN_RULES.md` R1–R13, and Tasks v3 principles 38–46a, 48a, 48b (`.design/tasks-v3/REPLAN.md:1165-1290`).

**The kit** (`docs/DESIGN_SYSTEM.md:379-407`, `components/ui/kit.ts`): Row, ItemCard, GroupHeader, MetaCount · PropertyRow/PropertyValue, CollectionHeader · NavRow/NavSectionHeader, Toolbar grammar, FilterBar, DisplayMenu · Chip/PickerPill · EmptyState, FeedItem/FeedCard/FeedComposer · DateField · PersonAvatar · SELECTED_ROW, FLOATING_SURFACE, DROP_TARGET/DRAG_SOURCE. DESIGN_SYSTEM.md:405-407 says "other modules adopt the kit when each is rebuilt". This rebuild is that moment for Contacts.

**How density works** (tokens.css:819-905, 1095): the type scale is fixed in rem. Density swaps row heights (`--row-h` 36/32/28, `--row-h-sm` 28/26/24), control heights (`--ctrl-h` 32/30/26, `--ctrl-h-sm` 26/24/22, `--ctrl-h-xs` 24/22/20), the `--pad-*` steps and the icon ladder (`--icon-sm` 14/14/12.5, `--icon` 16/15/14). So a surface follows density only if it sizes with these tokens. Spacing utilities (`p-6`, `gap-5`, `py-1.5`) never change with density (R7).

**Kit adoption by module** (files in `features/<module>/` importing each primitive, stories and tests excluded; grep on 2026-12-08):

| Primitive | Tasks | Mail | Chat | Notes | Contacts |
| --- | --- | --- | --- | --- | --- |
| Row | 1 | 0 (own row) | 0 | 0 | **0** |
| NavRow | 17 | 3 | 1 | 1 | **0** |
| GroupHeader | 2 | 0 | 1 | 0 | **0** |
| PropertyRow | 6 | 0 | 1 | 1 | **0** |
| CollectionHeader | 5 | 0 | 0 | 1 | **0** |
| Feed | 1 | 0 | 2 | 0 | **0** |
| Chip | 6 | 3 | 2 | 0 | **0** |
| MetaCount | 5 | 0 | 0 | 1 | **0** |
| DateField | 9 | 2 | 0 | 1 | **0** |
| FilterBar / DisplayMenu | 1 / 1 | 0 / 1 | 1 / 1 | 0 / 0 | **0 / 0** |
| PersonAvatar | yes | yes | yes | yes | **no** |
| EmptyState | 14 | 5 | 2 | 0 | 1 (+1 on the page) |
| DetailTitle | 3 | 0 | 0 | 0 | 2 |
| Toolbar | 4 | 1 | 1 | 0 | 1 |
| Eyebrow (old section label) | 2 | 5 | 0 | 2 | 5 |

Contacts uses the older half of the system (Toolbar, SegmentedControl, IconButton, EmptyState, DetailTitle, Eyebrow, Badge, shadcn Dialog/Select) and none of the DS-6 north-star kit. Even the dashboard's Contacts widgets use PersonAvatar; the Contacts module itself doesn't.

---

## 2. Contacts today, surface by surface

The module is one page adapter (`routes/pages/contacts-page.tsx`, 883 lines) plus `features/contacts/ui/*` (4,140 lines). Layout: **left** = the whole directory (search, filters, A–Z list), **centre** = the selected contact or company as a centred page, **right** = one "Notes" view, hidden when nothing is selected.

### 2.1 Left panel: the directory (`features/contacts/ui/contact-directory.tsx`)

| Part | What it is | Lines |
| --- | --- | --- |
| Top row | `Toolbar` at `h-(--row-h)`: SegmentedControl "People 42 / Companies 7" (counts inside the labels), then ghost IconButtons Import and + | 450-493, 456-457 |
| Search | A full bordered `Input` with a hand-placed Search icon; `/` and ⌘F focus it | 495-508, 349-352, 379-382 |
| Filters | Second `Toolbar`: ghost Buttons "Status" and "Tag" opening radio DropdownMenus, a sort IconButton (A–Z ⇄ recent) | 511-598 |
| Duplicates banner | Hand-rolled button, `bg-muted … hover:bg-accent`, "3 possible duplicates — review" (em dash) | 600-612 |
| Group headers | `Eyebrow` (11 px uppercase), sticky, `bg-card`; letters and "★ Favorites" | 190-196, 665 |
| Row | Hand-rolled `div` + `button`: `gap-2.5 rounded-md px-2 py-1.5`; 24 px Avatar (fixed `size-6`), name `text-sm` 13 px, second line `text-xs` 12 px (title · company or email); hover-reveal star; status dot 8 px at the end | 107-161 |
| Selection | `SELECTED_ROW` (tint + edge hairline): correct per R5. Hovering a selected row has no `state-selected-hover` step. Keyboard highlight = `bg-state-active` | 117 |
| Favourite star | `text-warning` (amber) when on; `text-muted-foreground/40` when off (a one-off fade) | 149-156 |
| Loading | Hand-rolled pulse bars, `bg-muted` (not `Skeleton`) | 627-635 |
| Error | Hand-rolled bordered box, "Couldn't load contacts." in `text-destructive`, an underlined text "Retry" | 614-626 |
| Empty | `EmptyState` (inline in the panel): "No people yet" / "No results" | 636-657 |
| Keyboard | ↑↓ move a highlight, Enter opens, `/` and ⌘F search | 346-383 |
| Drag | Rows drag onto the centre hub to link; the source row goes `opacity-50` | 119, 168-188 |

**Estimated from classes:** a two-line row is about 46 px tall (6 + 18.5 + 16 + 6) at every density; a one-line row is 36 px. Only the 14 px icons follow density. The Row primitive (36/32/28) and Mail's rows (two lines on Comfortable, one line on Compact and Dense, avatar sized per density: `features/email/v4/mail-list-row.tsx:389-422`) both change with density.

### 2.2 Centre: the contact page (`contact-hub.tsx`)

| Part | What it is | Lines |
| --- | --- | --- |
| Frame | `pane-scroll`, then `mx-auto max-w-2xl p-6 gap-5`: a centred 672 px column, 24 px padding, 20 px gaps (none of it density-bound) | 169-170 |
| Header | 40 px Avatar (fixed, grey initials), `DetailTitle size="page"` = **24 px regular**; a 13 px sub-line (title · Building2 + company link · status pill); a tag row | 172-221 |
| Header actions | Star (`text-warning` when on), Pencil = Edit, ⋯ (Start a conversation, Share as vCard…, Delete) | 222-283, 247 |
| Edit mode | The whole page flips to a form; Cancel / Done in the header. The title becomes a bare Input with an inline `style={{ height: "auto" }}` | 178-186, 224-239, 346-359 |
| Action row | Secondary Buttons: **Email** (a `mailto:` link, not Moduo Mail), Add task, + Note, Link | 287-339 |
| Last touch | One 13 px muted line, "Last touch 3 days ago" style | 342 |
| Details card | iOS-style grouped card, `rounded-lg border border-border bg-card divide-y`: icon at `/70`, a 64 px label in 12 px, value in 13 px, copy button reveals on hover (space reserved, R6-correct) | `contact-details-card.tsx:90-130, 191` |
| Suggested link | The spine's `LinkSuggestionStrip` | 365-372 |
| People | `Eyebrow` "PEOPLE", hand-rolled rows (`px-2 py-1.5`, `hover:bg-accent/60`, the old opaque hover) | `contact-hub-parts.tsx:136-167` |
| Linked work | Five fixed sections, always shown, even empty: Tasks, Notes, Emails, Events, **Payments** ("Invoices and payments land here when Finance ships."). Header = `Eyebrow` + a `Badge` count; rows = the spine's `EntityHubRow` | `linked-sections.tsx:21-42, 159-196` |
| Client time | Tasks' `ClientTimeReport` when the contact is a project's client | 393-400 |
| Activity | `ActivityTrail`: `Eyebrow` "ACTIVITY", 13 px lines, time in `text-2xs` tertiary, capped at 6 with "Show all (N)" | `activity-trail.tsx:36-61` |
| Linked item click | `ENTITY_OPEN_EVENT` → navigates to that item's module (`lib/entity-open.ts:1-18`). Nothing opens in Contacts' own right panel | `contacts-page.tsx:83-88` |

### 2.3 Centre: the company page (`company-hub.tsx`)

The same anatomy as the contact page, with its own copy of `DetailsGroup` (63-88, duplicating `contact-details-card.tsx:90-130`). Differences: no Star, no Email button; "People (3)" as an Eyebrow with the count in brackets (305); member rows hand-rolled with `hover:bg-accent/60` (315); "Add person" ghost button; linked work is read-only (`canEdit={false}`, 347). Delete is a hard delete behind a confirm dialog (`contacts-page.tsx:850-878`), while a contact delete is soft with Undo.

### 2.4 Centre: nothing selected

`EmptyState` "Your contacts live here … every linked email, task, note and payment rolls up onto them" (`contacts-page.tsx:747-753`). It names payments, which Moduo no longer plans (designer brief: finance is out).

### 2.5 Right panel

One registered view, "Notes" (`features/contacts/panel-views.ts:8-10`), rendered with `activeId="notes"` and `onChange={() => {}}` (`contacts-page.tsx:762-782`). No `items` stack, so "← item" never happens here. The panel is hidden while nothing is selected (`hideRight={!right}`, 796), so the bottom bar's right toggle has nothing to show.

### 2.6 Create and import

- **New contact** is a shadcn `Dialog` form (`contact-form-dialog.tsx:196-404`): "Paste a signature to autofill" text toggle, Name, a duplicate hint (`bg-muted` box, 269), Email + Phone side by side, Company picker, Title, Status Select, and three footer buttons (Cancel · + Add another · Add contact). ⌘N on /contacts opens this dialog (`contacts-page.tsx:219-227`).
- **The global capture** also has a provisional one-line "Contact" type (`features/contacts/capture-type.tsx:1-17`). So a contact has two creation UIs, and neither looks like Tasks' capture (frame `tasks-3-2.jpg`: type chip · destination chip, title, description, picker pills, "Create more ⌘↵", "Create ↵").
- **New company**: the same Dialog shape, `max-w-md` (`company-form-dialog.tsx:74`).
- **Import** (`contact-import-dialog.tsx`): drop zone (`border-dashed … bg-muted/40 hover:bg-accent/60`, drag-over `border-primary bg-accent`: 197-201), column mapping with Selects, a preview with coloured Badges (green "new", blue "merge", **red "skipped"**: 66-74, 267-275). The finish toast joins counts with " · " (`contacts-page.tsx:813`).

### 2.7 Read-only, loading, error

- **Read-only** (`canEdit` false): header actions, the action row (except Email), suggestions and status editing disappear; Email stays. Same rule as Tasks.
- **Unavailable**: the same centred block Tasks uses (`contacts-page.tsx:248-265` = `tasks-page.tsx:101-118`). Not a seam.
- **Loading / error inside the page**: hand-rolled pulse bars and a bordered error box with an outline "Retry" Button (`linked-sections.tsx:67-94`), while the directory's Retry is an underlined text button (`contact-directory.tsx:618-624`). Two error looks inside one module.

### 2.8 Bottom bar, keyboard, themes

- **Bottom bar:** Contacts never sets a mode (no `useBottomBarModeOwner` in `features/contacts`). Tasks (Inbox triage, multi-select), Mail (selection, Set aside) and Chat (stream, Catch up) all do. Contacts has no multi-select at all.
- **Keyboard:** list ↑↓/Enter and search keys only. No `j/k`, no key to open the right panel views (⌥1–9 works through RightPanel but there's one view), no key for Edit, Star or Add task; ⌘N opens the dialog.
- **Light/dark:** everything is on tokens, so both themes work. The weak spots are the opaque old tokens (`bg-muted`, `bg-accent`, `border-border`) that DESIGN_RULES's state layer replaced: on dark, `border-border` is 1.15:1 (`components/ui/item-card.tsx:14-15` names it "a rumour on dark").
- **Stories:** `ContactHub` (Populated, EmptyRollup, Loading, PermissionDenied, Tombstone), `CompanyHub` (Populated, Empty), `ContactImportDialog` (Mapping, DedupePreview). **No story for the directory, either form dialog, or any density.** Only the dashboard widgets have density stories outside the kit.

---
## 3. The seam table

Severity: **3** = a person notices at once, **2** = noticeable side by side, **1** = polish. "North star" cites the surface Contacts should match. Sorted by severity, then by how much of the screen it touches.

| # | Surface | What Contacts does | What the north star does | Sev | Contacts file:line |
| --- | --- | --- | --- | --- | --- |
| S1 | Layout (48b) | The left panel holds a full list tool: a People/Companies switch, a bordered search box, Status and Tag filters, a sort toggle and two-line rows; the centre is one record, with no header | Two shapes exist. Tasks and Mail: left = places (NavRow + counts), centre = the list under a header, right = details (`tasks-plan-layout.tsx:100-116`, `mail-left-panel.tsx:1-12`). Notes and Chat: items on the left as quiet tree rows or one-line NavRows, one record in the centre (`notes-sidebar.tsx`, `notes-shell.tsx`; `chat-sidebar.tsx:137-190`). Contacts is closest to Notes and Chat, but neither of them puts search, filters and sort in the left panel | 3 | `contacts-page.tsx:638-666, 790-797`; `contact-directory.tsx:446-690` |
| S2 | Right panel | One view ("Notes"), `onChange={() => {}}`, no "← item" stack; hidden while nothing is selected | Several hand-picked views switched from the title-row "Details ▾" (⌥1–9), linked items open as "← item" (`components/app/right-panel.tsx:1-13`). Mail v4 already has a **Contact view** for a sender: open work, next meeting, recent mail, company (`features/email/v4/panel-contact.tsx:1-5`); Chat has a person card (`features/chat/panel/person-card.tsx:1-6`) | 3 | `contacts-page.tsx:762-782, 796`; `panel-views.ts:8-10` |
| S3 | Linked item click | A linked task, note, email or event **leaves Contacts** for its module (`ENTITY_OPEN_EVENT`, `lib/entity-open.ts:1-18`) | Tasks opens references in its own right panel as "← item"; the task detail view is hosted by Tasks, Calendar, Notes and Email (`task-detail-panel.tsx:1-3`) | 3 | `contacts-page.tsx:83-88, 701` |
| S4 | Avatars (43, MOD-96) | Raw `Avatar` + a local `initials()`: grey initials on `bg-muted`, no per-person colour; fixed 24 px / 40 px | `PersonAvatar`: photo, else two initials on a stable hue keyed on the id; used by Tasks, Mail, Chat, Notes and even the dashboard's Contacts widgets (`components/ui/avatar.tsx:241-280`) | 3 | `contact-directory.tsx:63-68, 128-133`; `contact-hub.tsx:173-176`; `company-hub.tsx:140-146, 317-320`; `contact-hub-parts.tsx:155-158` |
| S5 | Editing a record | A page-wide **Edit mode** (Pencil → form → Cancel / Done); the title turns into an Input | Every property edits in place: `PropertyValue` opens its picker, no mode (`components/ui/property-row.tsx:22-27, 72-77`; `task-detail-properties.tsx:167-201`) | 3 | `contact-hub.tsx:130, 178-186, 222-256, 346-359`; `company-hub.tsx:108, 148-158, 176-224` |
| S6 | Stale copy | Payments section always shown: "Invoices and payments land here when Finance ships."; the empty centre promises payments; the last-touch line counts "unpaid" | Finance is out (designer brief, product direction 2026-10-21). Tasks shows collections that exist, with a count and "+" | 3 | `linked-sections.tsx:36-41`; `contacts-page.tsx:751`; `rollup.ts:211` |
| S7 | Email button | **Email** is a `mailto:` link: it opens the computer's mail app, not Moduo Mail | Mail v4 composes inside Moduo. No module outside Mail opens that composer yet (grep 2026-12-08), so "Email this person in Moduo" is a cross-module piece to design, not a primitive to adopt | 3 | `contact-hub.tsx:289-301` |
| S8 | Creating | ⌘N on /contacts opens a shadcn **Dialog form** (labels over boxes, three footer buttons). The global capture has a second, one-line "Contact" type | The capture shell: type chip · destination chip, title line, description, picker pills, "Create more ⌘↵", "Create ↵" (frame `apps/app/public/welcome/tasks-3-2.jpg`) | 3 | `contacts-page.tsx:219-227`; `contact-form-dialog.tsx:196-404`; `capture-type.tsx:1-17` |
| S9 | List row | Hand-rolled; two lines at every density (about 46 px), name 13 px (`text-sm`), 24 px avatar, status dot and star at the end | `Row`: `--row-h` 36/32/28, title 15 px body (`text-md`), fixed right columns, selected-hover step (`components/ui/row.tsx:47-63`). Mail's row drops to one line on Compact and Dense and sizes its avatar per density (`mail-list-row.tsx:389-422`) | 2 | `contact-directory.tsx:107-161` |
| S10 | Page header and width | 24 px regular title (`DetailTitle size="page"`), 40 px avatar; a 672 px centred column with its own 24 px padding, so the title sits about 36 px down, off the side panels' first-row line (R7 `--panel-title-top`) | Tasks' full page: a centre header "← Board · Project", "3 of 18" with ↑ ↓, a hairline, then the details at up to 1120 px, properties in their own column (`task-full-page.tsx:1-8, 70`). Detail titles are 18 px semibold (`detail-title.tsx:32`) | 2 | `contact-hub.tsx:169-190`; `company-hub.tsx:136-158`; `components/app/feature-panels-shell.tsx:208-214` |
| S11 | Details block | An iOS grouped card: `border-border` box with dividers, icons at `/70`, 64 px label column in 12 px | `PropertyRow`: label column 96 px (76 in a narrow panel), 13 px label, one `--ctrl-h-sm` row each, no box (`property-row.tsx:28-56`) | 2 | `contact-details-card.tsx:90-130, 188-196`; `company-hub.tsx:63-88, 280-302` |
| S12 | Section headers | `Eyebrow` (11 px UPPERCASE) + a `Badge` count ("TASKS 3"), or "People (3)" in brackets | `CollectionHeader`: 13 px medium, sentence case, the count in the tertiary level, "+" flush right (`collection-header.tsx:5-18`). Mail's panel: 12 px medium, sentence case (`features/email/v4/panel-kit.tsx:39-48`) | 2 | `linked-sections.tsx:161-168`; `contact-hub-parts.tsx:146`; `company-hub.tsx:305`; `activity-trail.tsx:38` |
| S13 | Middle dot in UI copy | Every directory row's second line ("Head of Product · Acme Corp"), the last-touch line ("… 3 days ago · 1 open task"), the import toast ("4 added · 2 merged") | No "·" in UI copy (designer brief; memory "quiet UI, no middle dot") | 2 | `directory-query.ts:98`; `rollup.ts:212`; `contacts-page.tsx:813` |
| S14 | Date grammar (41) | "3 days ago", then "on 2026-10-03" (an ISO date) after 30 days | Today · Tomorrow · Mon · Oct 16 · Oct 16, 2027 · 3:00 PM | 2 | `rollup.ts:138-158` |
| S15 | Date inputs | Native `<input type="date">` for dates and date custom fields | `DateField` is the only date UI (`docs/DESIGN_SYSTEM.md:347`) | 2 | `contact-hub-editors.tsx:100-106`; `contact-hub-edit-form.tsx:174-182` |
| S16 | Search | A bordered `Input` always on screen in the left panel | A ghost Search icon in the centre toolbar, `/` (`plan-view-header.tsx:15-25`) | 2 | `contact-directory.tsx:495-508` |
| S17 | Filter and sort | Two ghost dropdowns (Status, Tag) and a sort toggle icon | `FilterBar` (+ Filter, conditions as sentences, "23 of 76 · Clear") and `DisplayMenu` (group, order, row properties) (`filter-bar.tsx:39-54`, `display-menu.tsx:14-28`) | 2 | `contact-directory.tsx:511-598` |
| S18 | Status control | A text trigger "Set status ▾" at a one-off `/70` with an `opacity-60` chevron | `PickerPill`: unset = the field's name, muted, on the hairline; set = the value on the active fill (`chip.tsx:195-200`) | 2 | `contact-hub-parts.tsx:97-110` |
| S19 | Hover and box tokens | Old opaque recipes: `hover:bg-accent/60`, `bg-muted` boxes, `border-border` cards (1.15:1 on dark) | The state layer: `bg-state-hover`, `border-hairline` / `ring-hairline` (DESIGN_RULES "State layer") | 2 | `contact-hub-parts.tsx:153`; `company-hub.tsx:281, 315`; `contact-directory.tsx:607, 615`; `contact-form-dialog.tsx:269`; `contact-import-dialog.tsx:198-200`; `linked-sections.tsx:85` |
| S20 | Activity | Own `ActivityTrail`: 13 px lines, no avatars, "Show all (N)". No comments on a contact | `FeedItem` (16 px avatar, 12 px line, actor medium, time tertiary) and Tasks' Activity with All / Comments (`feed.tsx:7-20`; frame `tasks-1-1.jpg`) | 2 | `activity-trail.tsx:15-63` |
| S21 | Bottom bar | Never sets a mode; no multi-select, so no bulk tag, status, merge or delete | Tasks, Mail and Chat set modes for triage and selection (`components/app/bottom-bar-mode.ts:1-6`) | 2 | (absent in `features/contacts`) |
| S22 | Left-panel footer | None. A deleted contact can only come back through the Undo toast; a company delete is permanent | `SidebarFooter` with Archived / Recently deleted in Tasks, Notes and Mail (`components/app/sidebar-footer.tsx:1-10`) | 2 | `contact-directory.tsx` (absent); `contacts-page.tsx:500-511, 850-878` |
| S23 | Left panel top row | SegmentedControl "People 42 / Companies 7" with counts inside the labels, plus Import and + | Places as NavRows with the count in its own trailing slot (call 45, one count language; `nav-row.tsx:37-50`) | 2 | `contact-directory.tsx:450-493` |
| S24 | Group headers | Sticky `Eyebrow` letters and "★ Favorites" (a glyph in text) | `GroupHeader`: 13 px medium, sentence case, count, `--row-h-sm` (`group-header.tsx:6-23`). Letters are fixed chrome, so Eyebrow is allowed by R12; the look still differs | 2 | `contact-directory.tsx:190-196, 665` |
| S25 | Favourite star | Amber (`text-warning`) when on | Amber only for a real warning: Mail's pinned mark is neutral and `text-warning` marks a failed send (`features/email/v4/mail-list-row.tsx:274-278`); accent budget, call 46 | 1 | `contact-directory.tsx:149-156`; `contact-hub.tsx:247` |
| S26 | Import preview | Badges coloured green "new", blue "merge", red "Skipped" | Neutral counts (call 45); red only for an error that needs action. "Skipped" may keep red; "new" and "merge" colour-code plain counts | 1 | `contact-import-dialog.tsx:66-74, 267-275` |
| S27 | One-off fades (R11) | `/40` star, `/70` icons and "Set status", `opacity-60` chevron | Three readable levels + one decorative (call 38) | 1 | `contact-directory.tsx:153`; `contact-details-card.tsx:103`; `company-hub.tsx:78`; `contact-hub-parts.tsx:106-108` |
| S28 | Drag visuals | Hand-rolled drop ring `ring-primary/60`, source `opacity-50` | `DROP_TARGET` / `DRAG_SOURCE` (`components/ui/drag-visuals.tsx`) | 1 | `hub-drop-zone.tsx:30-38`; `contact-directory.tsx:119` |
| S29 | Loading and error | Hand-rolled pulse bars; two Retry looks (underlined text vs outline Button) | `Skeleton`; Mail's list states (`features/email/v4/mail-list-states.tsx`) | 1 | `contact-directory.tsx:614-635`; `linked-sections.tsx:67-94` |
| S30 | Selected row hover | `SELECTED_ROW` is right, but hovering a selected row doesn't step up | `hover:bg-state-selected-hover` on a selected Row (`row.tsx:58`) | 1 | `contact-directory.tsx:117` |
| S31 | Inline style | `style={{ height: "auto" }}` on the title Input (AGENTS rule 3: no inline-style design properties) | `DetailTitle asChild` on the control (`detail-title.tsx:23-24`) | 1 | `contact-hub.tsx:184`; `company-hub.tsx:154` |
| S32 | Casing (R8) | Custom-field types listed lowercase ("text", "number", "url", "select"); channel labels default to "email", "phone" | Sentence case everywhere | 1 | `contact-hub-editors.tsx:132, 185-189`; `contact-details-card.tsx:62` |
| S33 | Duplicated parts | Two copies of `DetailsGroup`, two copies of the people row, one `initials()` the other modules don't use | One kit piece each | 1 | `company-hub.tsx:63-88` vs `contact-details-card.tsx:90-130`; `contact-hub-parts.tsx:149-163` vs `company-hub.tsx:311-326` |
| S34 | Stories | No story for the directory, either form dialog, or any density | Every kit piece has a `Densities` story (`docs/DESIGN_SYSTEM.md:382-386`) | 1 | `features/contacts/ui/*.stories.tsx` |

**Already on the kit (fair credit):** `Toolbar` with `gap`, `SegmentedControl`, `IconButton` (tooltips, 24 px targets), `EmptyState`, `DetailTitle`, `SELECTED_ROW`, the R6 reveal-on-hover that reserves space (copy buttons), tokens only (no raw hex), the shared `EntityTagRow`, the spine's `EntityHubRow` and `LinkSuggestionStrip`, the same "unavailable" block as Tasks, URL-held selection with back and forward.

**One judgement call, not a defect:** R5 lists "contact" among selected list items (tint). If v4 keeps people in the left panel the way Chat keeps DMs there, the open one becomes a destination (neutral `bg-state-active`, like Chat's open DM). If the list moves to the centre, the tint stays.

---
## 4. Live look

**What exists.** The lab runner that produced Mail v4's baseline (`.lab/20261123-1218-mail-v4-baseline-mail`, `.design/email-v4/REPLAN.md:68-70`) was removed on 2026-11-26 with the `product-lab` and `product-jury` skills (`docs/agents/tooling.md:19`). There is no `lab` script in `package.json`, and no `.lab` folder in this worktree or the main checkout. So no lab run of the Contacts screen was possible.

**What I did instead.** Storybook only, nothing that touches the shared Supabase stack: `bun install --frozen-lockfile` in this worktree (gitignored `node_modules`, `git status` still shows only this research folder), Storybook on port 6016, screenshots through the browser pane, then I stopped the server I started. The listeners on 8081 and 3000 (Docker) were left alone. There is no story for the directory, the create dialogs or a full Contacts screen, so the left panel and the 3×3 composition could not be captured.

**Screenshots** (in `/private/tmp/claude-501/s/845037027874/scratchpad/contacts-shots/`, local only):

| File | What |
| --- | --- |
| `01-contact-page-dark-comfortable.jpg` | ContactHub Populated, dark, comfortable |
| `02-contact-page-dark-dense.jpg` | The same at Dense: nearly identical |
| `03-contact-page-light.jpg` | The same on the Light surface |
| `04-company-page-dark.jpg` | CompanyHub Populated: "PEOPLE (1)", the Payments promise "when Finance ships" |
| `05-import-preview-dark.jpg` | Import preview: green / blue / grey / red badges |
| `06-tasks-detail-panel-north-star.jpg` | Tasks' detail panel, for comparison: PropertyRows, CollectionHeaders, Activity with All / Comments |

**Measured in the ContactHub story (computed styles, 2026-12-08):**

| What | Comfortable | Compact | Dense |
| --- | --- | --- | --- |
| Page title | 24 px / 400 | 24 px / 400 | 24 px / 400 |
| Header avatar | 40 px | 40 px | 40 px |
| Action buttons (Email, Add task) and icon buttons | 26 px | 24 px | 22 px |
| A linked-work row | 34 px | 32 px | 32 px (a `min-h-8` floor stops it) |
| One details group (one email) | 43 px | — | — |

So the controls follow density (they are kit Buttons); the rows, avatars and page rhythm don't. Side by side at Dense (`02`) the page is almost the same as at Comfortable (`01`), while Tasks' panel tightens row by row. What the screenshots add to §3: the Payments row really shows ("Invoice #1043 — $4,200", `01`), a deleted task stays listed in grey ("Deleted task"), the details card's 64 px label column leaves the email floating far from its "work" label, and the Light surface keeps the same grey initials with no hue.

---

## 5. How the latest prototypes draw the shell

Two approved prototypes draw the real shell: Mail v4's final (`.design/email-v4/prototypes/final.html`, 1,597 lines) and Calendar v2's round 2b (`.claude/worktrees/calendar-plan/.design/calendar-v2/prototypes/round-2b.html` in the main checkout, 1,710 lines). **Copy Calendar round 2b's skeleton** for Contacts round 1: it is the newer pattern (CSS sectioned by surface, a frame table, the calls panel with its store). Take Mail's row and list-header CSS where Contacts needs a list. Below, `M:` = Mail final, `C:` = Calendar round 2b.

**Watch out in Mail's file:** M:93-232 and M:346-371 are an older shell (bordered columns, a 2 px `.row.sel::before` selection bar). The block from M:573 ("The real Moduo shell") overrides them, including `.row.sel::before { display: none }` at M:628. Copy only from M:573 on, or the retired selection bar comes back.

### 5.1 Tokens

- Both copy tokens.css **by name** into `:root`: palette, surfaces, state layer, density, radius, type, motion. C:15-120 is the fuller set (`--state-selected` / `-edge` / `-hover` C:62-65, density blocks C:79-93, light theme C:42-56, reduced motion C:112, label fill C:119). M:13-61 is older and leaner; M:573-578 adds the shell tokens it lacked (`--panel-pad`, `--panel-inset`, `--panel-gap`, `--radius-xl`, `--state-selected-edge`, `--state-selected-hover`).
- `<html data-theme="dark" data-density="comfortable" data-accent="mono">` (C:2). Theme and density are switched by setting `root.dataset.theme` / `.density` in `render()` (C:1497-1499), so every token-driven size follows.
- `--panel-title-top: calc(var(--panel-pad) + (var(--row-h) - 1.75rem) / 2)` (M:579) lines the centre's title up with the side panels' first row.

### 5.2 The 3×3 shell

| Piece | How it's drawn | Lines |
| --- | --- | --- |
| Grid | Top bar, a `.middle` grid `var(--width-sidebar) minmax(0,1fr) var(--width-rail)` with `gap: var(--panel-gap)`, then the bottom bar on the same three columns. `.noright` drops the third column; under 1200 px the right panel hides | C:184-218; M:580-585 |
| Panel cards | Three cards: `background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-xl)` (the real `feature-panels-shell.tsx` recipe) | C:202, 204, 497-498; M:586 |
| Top bar | `1fr auto 1fr`: mark + workspace switcher left, module tabs centred (`.mtab.on` = `--state-active`, `aria-current`), New and Search icons + help + avatar right. Contacts' tab is already in the list | C:185-200, 954-960; M:587-602 |
| Bottom bar | Same three columns. Left: "hide the left panel" ghost icon; right: "hide the right panel"; centre: Live capsules, or a **mode row** (`.moderow`: a count, then actions with keys) while a selection or drafts are on. Icon-only ghost buttons, names and keys in tooltips | C:205-218, 499-502, 1454-1462; M:646-653 |
| Left panel | `.rail` padded `--panel-pad`, sections with a quiet `.sec-h` (12 px medium, muted, sentence case, `+` and `⋯` on the right) and `.rrow` rows (`min-height: var(--row-h)`, 13 px, `.meta` count in subtle at the right, hover actions fade in). C's "Workspace members" draws **people as one-line rows with an avatar and a meta word** ("Busy") | C:220-245, 970-992 |
| Left footer | `.sfoot`: Archived / Deleted as icon + label buttons that fold to icons when narrow; the current one `aria-current="page"` on `--state-active` | M:606-615 |
| Centre header | One row `calc(var(--row-h) + 2 * var(--panel-pad))` tall: `h2` 18 px semibold, then tabs or toolbar; padding `--panel-pad` / `--panel-inset` | M:617-621; C:246-254 (`toolbar(c)`) |
| List rows | `.row` grid (avatar · who · slot / subject / snippet / flags); hover `--state-hover`; **selected = `--state-selected` + `inset 0 0 0 1px var(--state-selected-edge)`**; a picked row uses the hairline instead; Compact and Dense drop the row padding to one line | M:626-636 (copy these, not the older M:346-371, whose `.row.sel::before` bar M:628 switches off); C:370-377 (`.lrow`), 514 (`.rrow[data-selected]`) |
| Right panel title row | `.rp-title` one row tall; `#rpsw` is the view name + ▾ (`aria-haspopup="menu"`); its `.dd` menu lists the module's views with a check on the open one and the ⌥ key on the right. A pushed item shows a back arrow (`.back`) before the title | C:380-392, 1410-1431 (render), 1675 (toggle); M:617, 640-642 |
| Right panel body | `.rp-body` padded `0 var(--panel-pad)`, groups with `.grp-h` (12 px medium, muted) | C:386, 391-392; M:643-644 (`.pbody`, `.prow`) |
| Quick capture | Tabs Task ⌘1 · Note ⌘2 · **Contact ⌘3** · Event ⌘4 over one capture line: the shape a Contacts capture body would sit in | C:1115, 1474 |

### 5.3 Frames, variants and states

- **Frame table:** `FR = { 1: { n, calls, v: { a: "…", b: "…" }, note: { a, b } }, … }` (C:810-835). Each frame names the calls it serves.
- **State:** `S = { f, v, hard, theme, dens, sel, dd, pop, keys, critic }` (C:838). `render()` (C:1495-1517) rebuilds the whole app from `S`: topbar, rail, centre, right panel, bottom bar, overlays.
- **The strip** above the app (`.strip`, C:139-156, HTML C:698-715): a caption naming frame · calls · variant, then segmented rows for Frame, Variant, a hard State (empty, loading, error, offline), Theme (dark/light) and Density (three steps), filled by `strip()` (C:1518-1529).
- **Keys** (C:1682-1695): `1`–`9` = frame (`go(+k)`), `V` cycles the frame's variants, `j`/`k` (and arrows) move the selection, `?` opens a keys sheet, `Esc` clears; F6 cycles focus across panels. Keys are ignored inside inputs and with modifiers.
- **Critic mode** `?critic` hides the strip and calls panel (C:621, 838) and `window.studio = { states, set(id) }` (C:1697-1708) exposes every frame × variant plus the hard states to a screenshot harness. Mail's final does the same through `critic` (M:497, 1445).
- Mail's final also keeps its own state in `localStorage` (`mailv4final`, M:1445, 1471) and a full keyboard-live inbox (M:1315, 1555-1597). Its `.calls` CSS (M:301-302) is left over; the final draws answers only.

### 5.4 The calls panel (answers read and written)

- An `<aside class="calls">` beside the app (C:617-660 CSS, C:717 HTML), toggled by `#callsToggle` (C:703).
- **Model** (C:1531-1544): `GROUPS = [{ id, f, calls: [{ id: "C78", t, parts: [{ k, q, opts: [{ k, l, see: "1f" }], rec, why }] }] }]`. `see` jumps the picture to a frame and variant ("1f" = frame 1, F). Helpers `YES()` and `AB()` (C:1534-1535) build the common option sets.
- **Render** `callsPanel()` (C:1552-1598): "n of N answered", Copy answers, groups that open per frame, each call with radio options (the recommended one marked), the why, and a note box.
- **Store** (C:1613-1618, 1650-1663): answers live in `ANS[id] = { picks, note }`. On load it reads `localStorage["cal-2b2-answers"]`, then tries `await window.claude.use("db")`; if that works it subscribes to `db.collection("answers2").onSnapshot(...)` and saves each answer with `db.doc("answers2/" + id).set(body)`. Without the artifact store it falls back to localStorage and says "use Copy answers and paste them in chat" (C:1562). Notes save on `change` (C:1650-1651).
- For Contacts: rename the localStorage key and the collection (`contacts-r1-answers`, `answers1`) so nothing collides with Calendar's.

---
## 6. What this means for v4 (inputs for the calls, not decisions)

- **S1 is the first call.** Either the Tasks and Mail shape (left = places such as All people, Companies, Favorites, saved views, with Recently deleted in the footer; centre = a list with a real header and columns; the record in the right panel or as a full page like Tasks' call 32), or the Notes and Chat shape (people as quiet one-line rows on the left, the record in the centre, search and filters moved out of the panel). The seam table holds either way for rows, avatars, properties and headers.
- **Build on the kit, not around it:** Row, PersonAvatar, PropertyRow / PropertyValue (no Edit mode), CollectionHeader, FeedItem, FilterBar, DisplayMenu, DateField, PickerPill, SidebarFooter, a bottom-bar mode for multi-select. Every S-row with severity 2 or 1 closes by adopting one of these.
- **One person view across modules.** Mail v4's Contact view and Chat's person card already show a person in a right panel. Contacts v4 can own that view and let Mail, Chat and Calendar host it, as Tasks' detail view is hosted by four modules.
- **One way to create a contact:** the capture shell's Contact type (round 2b already draws it at ⌘3), with the dialog retired.
- **Copy fixes with no call needed** (rules already decided): no Finance or "unpaid", no middle dots, call 41's date grammar, sentence case, no inline style.
- **Prototype:** copy round 2b's skeleton (§5), draw every frame at three densities and on Light, and draw the hard states (empty directory, loading, error, read-only, a long name, 2,000 contacts).
