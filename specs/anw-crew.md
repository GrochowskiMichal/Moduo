# Spec: ANW Crew (several named agents per person)

> Status: **Ready to execute** (all blocks; the UI calls M1 to M7 approved by Mike on 2026-12-13 at the recommended answers) · Owner: mike (engineer mode; product calls C1 to C25 and M1 to M7 ratified by Mike on 2026-12-13) · Related: `specs/anw-v1.md` (removed 2026-12-09, in git history at `git log --diff-filter=D -- specs/anw-v1.md`), prototype canvas [ANW Crew prototype](https://claude.ai/artifact/9es7aZXis9FPGuCfBV7d6E) frames 1, 2A, 3 and 4 (2B was the rejected alternative), `.design/brand/DECISIONS.md` #40a

## Scope

Today ANW gives each member exactly one Delegated Identity, named "D.I. <first name>". The founders run several Claude seats each (`claude1`, `claude2`, `claude3`, docs/agent-setup.md §Several Claude seats). One D.I. can't tell those seats apart, can't run them in parallel and can't give them different jobs. **Crew** lets each person have up to five agents. Each agent has a name, a face, a colour, a role line, its own permissions, and its own Claude seat, model and effort on each computer. Everything else in ANW stays the same: permissions, leases, proposals, questions, wakes, Hands-off and the D.I. channel all already work per D.I.

## Decisions ratified by Mike, 2026-12-13 ("everything as you suggested")

C1 A crew is the person's own roster (a team grouped around a goal comes later). · C2 Every agent belongs to one person and never gets more access than that person. · C3 At most 5 live agents per person per workspace. · C4 Names come from a suggested list and can be edited: unique among the workspace's live agents (case-insensitive), 2 to 24 characters. · C5 Trails read "Kestrel · Mike", with the person's name muted; the short form "Kestrel" is used where the person is already named or space is tight. · C6 Mentions are `@Kestrel`. · C9 An optional role line, up to 40 characters. · C11 An existing D.I. becomes its person's first agent, keeping its mandate and its connections, named "<first name>'s agent" and renamable. · C12 Each agent has a seat on each computer: Default Claude Code or one of the `~/.claude-account<n>` profiles, kept on the device. · C13 Model (Auto, Opus, Sonnet, Haiku) and effort (Auto, Low, Medium, High) are set per agent and passed to `claude`. · C14 Each agent runs one run at a time per thread, and agents run in parallel. · C15 Acts as becomes a picker (Me, or one of my agents) on the consent screen and in the New API key dialog. The default is the agent connected last. · C16 Each `claudeN` profile connects as a chosen agent, and each agent shows its "Connected as" list. · C17 Leases keep two of my own agents off the same task. · C21 Permission presets: Builder (Act on Tasks and Notes, Watch on Calendar, Contacts and Chat), Assistant (Pencil on Tasks and Calendar, Watch elsewhere), Observer (Watch everywhere), Custom. · C22 Other people's crews are listed read-only. · C24 Pause and Remove work per agent. Remove keeps the agent's name in history, revokes its connections and cancels its open proposals and questions. · C25 Maciej's calls (M1 to M7) go to him as a comment on the Moduo task of CREW-4, with the prototype.

## Product behavior & UX

UI frames are in the prototype canvas (https://claude.ai/artifact/9es7aZXis9FPGuCfBV7d6E). What Maciej approves there becomes the default (designer brief); the frames named below are the current proposal.

1. **Settings → Crew** (frame 1; replaces "Delegated identity", only while ANW is on).
   - **Your crew · n of 5:** a grid of agent cards. Each card shows the face, name, role, a model chip, a status dot and a line saying where it runs on this computer:
     - Running (green), when it has a run in progress.
     - Idle (grey), when a runner is online and nothing is running.
     - Offline (dim), when no runner has been online for 2 minutes and there's no cloud fallback.
     - Paused.
   - A dashed **New agent** tile shows while the person has fewer than 5 agents. At 5, the tile is gone and the header button is disabled with the hint "You have 5 agents. Remove one to add another."
   - **<Person>'s crew** rows for every other member: face, name, role, preset chip and status. Read only.
   - **Empty state** (no agents yet): one line, "Agents work for you in Moduo under their own names. Each can only do what you can.", then **Create your first agent**.
2. **New agent / Edit agent** (frame 2A, M5).
   - The left side previews the agent: face, name, role, chips, and a face strip with arrows.
   - The right side has three groups:
     - **Who it is:** Name, Role, Colour.
     - **What it may do:** Preset, and Requests from others.
     - **How it runs on this Mac:** Seat, Model, Effort. This group appears in the desktop app only; on the web it reads "Runs on a computer with Moduo's desktop app".
   - **More** folds in Hands-off, limits, the playbook, Cloud fallback and the per-module mandate (Custom).
   - A new agent opens with a suggested unused name, a random unused face, the next free colour, the Builder preset, Default seat, and Auto for model and effort. Save creates it.
   - **Role is optional.** The field is labelled "Optional" with the placeholder "What it's for, e.g. Inbox triage". When it's empty, cards, pickers, the @ menu and the hover card show no role line and no placeholder (frame 1's Wren).
   - Errors show under the field in the server's words: "Name taken in this workspace", "2 to 24 characters", "You have 5 agents".
3. **Pause / Resume / Remove** on the card menu and in the sheet's footer. Remove asks first: "Remove Kestrel? Its connections stop, its open proposals and questions are cancelled, and its history keeps the name."
4. **Connecting** (frame 3).
   - The consent screen and the New API key dialog show **Acts as** as a list: Me first, then each live agent (face, name, role and preset).
   - The default is the agent this person bound most recently (C15), or Me when they have none.
   - The hint reads "<Name> never gets more than you can do. What it changes shows as <Name> · <Person>."
   - Paused agents are listed but disabled, with "Paused".
5. **Attribution** (frame 4). Everything done through an agent's key reads "<Name> · <Person>", with the agent's face. This covers chat author rows, comments, the activity trail, the task feed, notifications, lease lines ("Kestrel is working on this · 12 min left") and waiting lines ("1 change from Kestrel waiting in D.I.").
   - The person's name is muted beside the agent's name.
   - A removed agent keeps its name, and its face falls back to the person-colour "D.I." avatar.
6. **Mentions** (frame 4, the @ menu). The composer's @ menu lists every live agent: face, name, then "<Person> · <role>". Up to 8 show; typing filters by name. A mention renders as `@Kestrel` and wakes that agent exactly as `@D.I. Mike` does today. Chat commands work per agent: `@Kestrel pause`, `@Kestrel resume` and `@Kestrel stop`, from its own person only.
7. **The runner** (desktop, C12 to C14).
   - Each agent's **Seat** is chosen per computer:
     - Default Claude Code: no environment change.
     - One profile found under `~/.claude-account<n>` with a sign-in: the runner sets `CLAUDE_CONFIG_DIR`.
   - The runner starts `claude` for that agent with that seat, `--model` when the model isn't Auto, and `--effort` when the effort isn't Auto. Watch and Take over use the same seat.
   - Agents with different seats run at the same time, so three agents on three seats work in parallel on one Mac.
   - When a seat changes, the next run starts a new Claude session instead of resuming (sessions are stored per seat).
8. **The Board** (frame 4). "At work" lists each agent with its face, "<Name> · <Person>", what it's doing and "available now". Approvals and questions waiting for me cover every agent in my crew.
9. **Copy.** "D.I." disappears from the UI (M3): "agent" and "crew" are used instead, and the channel "D.I." is renamed "Crew" (existing workspaces too, by CREW-2's migration; a workspace that already has a channel named "Crew" gets "Crew 2"). Server and connector messages use the short form: "Kestrel has Pencil for Notes; ask Mike.", "Kestrel is paused…", "Held by Kestrel until 14:32.", "Kestrel reached its hourly limit…".

## Edge cases

- **Name collision:** creating or renaming to a live agent's name in the workspace (case-insensitive) is refused: "Name taken in this workspace". A removed agent's name is free again, and its history keeps the old label.
- **Name like a person's:** allowed. The muted person name in "· Mike" tells them apart. An OAuth app can't take an agent's name (the reserved list includes stored names).
- **Sixth agent:** refused by the server ("You have 5 agents"), even through a race between two tabs (advisory lock per person).
- **Migration:** every live D.I. gets name "<first name>'s agent", no stored colour (the person's colour) and face `f1`. If that name is taken, it gets " 2", " 3" appended. Its connections, leases, proposals, wakes and runs are untouched.
- **Agent asks a sibling** (Kestrel @mentions Wren, both Mike's): it counts as an instruction from Mike, not a request from others. Limits still apply (thread turns, hourly wakes).
- **Seat folder disappears** (profile deleted): the run fails with "Kestrel's seat ~/.claude-account2 isn't on this Mac anymore. Pick another in Settings → Crew." and the card shows Offline. Nothing runs on the wrong seat.
- **Seat not signed in:** `claude` fails, and the run's failure line shows its message, as today.
- **Model not available on that seat's plan:** `claude` refuses it, and the run fails with its message. Auto is always safe.
- **ANW switched off:** the Crew section, pickers and @ entries hide. Keys bound to agents act as plain keys of their person (as today).
- **Paused agent:** its keys are refused with "Kestrel is paused", it's disabled in pickers, and it stays mentionable (the mention gets the paused reply).
- **Person leaves the workspace:** all their agents are revoked (already the case in `anw__member_removed`).
- **Old clients** (desktop builds before CREW-3): they still show the stored name, because `name` stays in every payload, and draw the person-colour avatar. Nothing breaks.

## Acceptance criteria

- **AC1** — A person can have up to 5 live agents per workspace. Creating a 6th is refused with "You have 5 agents".
- **AC2** — Each agent stores a name (2 to 24 characters, unique among the workspace's live agents, case-insensitive), a colour from the avatar hues, a face from the face set, an optional role (up to 40 characters), a model and an effort. Only its person can change them.
- **AC3** — An existing D.I. becomes its person's agent named "<first name>'s agent" (with a number appended on collision) and keeps its mandate, connections, leases, proposals and wakes.
- **AC4** — Every server-made text that named "D.I. <first name>" names the agent's stored name instead: attribution labels, refusals, lease refusals, notices, the daily summary, limit lines, the offline line, chat command confirmations and the runner's claim.
- **AC5** — "Addressed to my D.I." becomes "addressed to any of my agents" (threads, Board approvals and questions). An agent mentioning a sibling agent counts as an instruction from their person.
- **AC6** — The connector's refusals and paused or revoked messages name the agent ("Kestrel has Pencil for Notes; ask Mike.").
- **AC7** — Wherever an agent acted, the app shows its face in its colour and "<Name> · <Person>". A removed or unknown agent falls back to the person-colour "D.I." avatar with its stored label.
- **AC8** — Settings → Crew lists my agents (up to 5) with status, and other members' crews read-only. I can create, edit, pause, resume and remove an agent there, and I see each agent's connections.
- **AC9** — The consent screen and New API key dialog let me pick Me or any of my live agents. The default is my most recently bound agent, and paused agents are disabled.
- **AC10** — The chat @ menu lists live agents with face, name, person and role (up to 8). A mention wakes that agent. `@<Name> pause|resume|stop` from its person works.
- **AC11** — On the desktop app, each agent has a seat on this computer (Default, or a found `~/.claude-account<n>` profile). Its runs start `claude` with `CLAUDE_CONFIG_DIR` set for that profile, plus `--model` and `--effort` when they aren't Auto. Watch and Take over use the same seat.
- **AC12** — A missing seat folder fails the run with the message from *Edge cases* and never falls back to another seat. A changed seat starts a fresh session instead of resuming.
- **AC13** — Presets set the mandate: Builder, Assistant, Observer, or Custom (shows the per-module levels).
- **AC14** — The Board's "At work" shows each agent's face, "<Name> · <Person>", activity and "available now".

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `supabase/tests/anw_crew.test.sql` · "five agents, the sixth refused" | AC1 | A person creates five agents; the sixth fails with the message, including in two sessions racing. |
| `supabase/tests/anw_crew.test.sql` · "names unique per workspace, any case" | AC2 | "kestrel" after "Kestrel" is refused; after removing Kestrel it's allowed; 1 and 25 characters are refused. |
| `supabase/tests/anw_crew.test.sql` · "only the person edits identity" | AC2 | Another member's `anw_op_di_set_identity` fails; colour, face, model and effort outside their vocabularies fail the CHECK. |
| `supabase/tests/anw_crew.test.sql` · "migration names existing D.I.s" | AC3 | A pre-existing D.I. reads "Mike's agent" and keeps its key binding, mandate and open proposal; a second "Mike" gets " 2". |
| `supabase/functions/_shared/contracts/anw-drift-gates.test.ts` · "crew vocabularies match their CHECKs" | AC2 | DI_FACES, DI_COLORS, DI_MODELS, DI_EFFORTS and CREW_MAX match the database. |
| `supabase/tests/anw_crew_names.test.sql` · "every label uses the stored name" | AC4 | A grep over `pg_proc` finds no live function body calling `anw__di_name(principal` or building `'D.I. ' \|\|`; lease refusal, summary title and run claim return "Kestrel". |
| `supabase/tests/anw_crew_names.test.sql` · "addressed to any of my agents" | AC5 | `anw_threads_for_me` returns threads addressed to my second agent; `anw_board` approvals cover both. |
| `supabase/tests/anw_crew_names.test.sql` · "a sibling's mention is an instruction" | AC5 | A wake from Kestrel to Wren (same person) is an instruction even with Requests from others Off. |
| `supabase/functions/moduo-mcp/anw.test.ts` · "refusals name the agent" | AC6 | A Pencil refusal reads "Kestrel has Pencil for Notes; ask Mike."; a paused key's 403 names Kestrel. |
| `apps/app/src/components/ui/di-avatar.test.tsx` · "face, colour, fallback" | AC7 | An agent draws its face in its colour; an unknown id draws the person-colour "D.I." avatar. |
| `apps/app/src/features/anw/crew-label.test.ts` · "Name · Person" | AC7 | Labels read "Kestrel · Mike"; short form where the person is named; a removed agent keeps its label. |
| `apps/app/src/features/anw/settings/crew-section.test.tsx` · "roster, limit, others read-only" | AC8 | Three agents show with status; at five the New tile is gone and the button disabled; Maciej's crew has no edit controls. |
| `apps/app/src/features/anw/settings/agent-sheet.test.tsx` · "create, edit, remove" | AC8, AC13 | Save sends name, role, colour, face, preset mandate; a server refusal shows under Name; Remove asks and calls revoke. |
| `apps/app/src/features/anw/acts-as-picker.test.tsx` · "Me or any agent" | AC9 | Lists Me plus live agents, defaults to the last bound, a paused agent is disabled, the create sends its id. |
| `apps/app/src/features/chat/composer/mention-menu.test.tsx` · "agents in the @ menu" | AC10 | "kes" finds Kestrel with face and "Mike · Pricing pages"; 8 results max; the inserted ref is `moduo://di/<id>`. |
| `supabase/tests/anw_crew_names.test.sql` · "commands per agent" | AC10 | "@Kestrel pause" from Mike pauses Kestrel only; from Maciej it's a request. |
| `apps/desktop/src-tauri/src/commands/di_runner/tests.rs` · "seat, model and effort reach claude" | AC11 | `build_args` carries `--model opus --effort high` when set and none when Auto; the start command sets `CLAUDE_CONFIG_DIR` for a profile seat and leaves it unset for Default. |
| `apps/desktop/src-tauri/src/commands/claude_seats.rs` · "finds signed-in profiles only" | AC11 | Lists `~/.claude-account2` with a `.claude.json`, skips one without, never opens either file. |
| `apps/desktop/src-tauri/src/commands/di_runner/tests.rs` · "missing seat fails, no fallback" | AC12 | A seat folder that's gone fails the start with the message; no process is spawned. |
| `apps/app/src/features/anw/runner/runner.test.ts` · "a changed seat starts fresh" | AC12 | With the seat changed since the session was made, the start sends no `resumeSessionId`. |
| `apps/app/src/features/dashboard/ui/widgets/board-widget.test.tsx` · "agents at work" | AC14 | Rows show the agent face and "Kestrel · Mike", activity and "available now". |

## Assumptions & technical decisions

- **Data model: extend `delegated_identities`, no new table.** Add `name text`, `color text` (nullable: null means the person's colour, `AVATAR_HUES`), `face text NOT NULL DEFAULT 'f1'`, `role text`, `model text NOT NULL DEFAULT 'auto'`, `effort text NOT NULL DEFAULT 'auto'`. Drop `delegated_identities_one_live`. Add a unique index on `(workspace_id, lower(name)) WHERE state <> 'revoked'`, and enforce the cap of 5 inside `anw_op_di_create` under the existing per-person advisory lock. Why: every ANW table already keys on `di_id`, so a crew is just more rows. Rejected: a `crew_members` table beside the D.I. (it would duplicate the mandate, state and keys).
- **The name is stored, filled by the migration.** `anw__di_name(person, ws)` gives way to `anw__di_label(di_id)`, which returns the stored name, or the old derived name for a row without one, so a half-migrated database still reads. Every caller (about 30 latest bodies, listed in CREW-2's brief) is re-created in one migration that passes the D.I. id. The one-argument and two-argument versions are dropped at the end, so a missed caller fails loudly in `supabase/tests`. Rejected: keeping `anw__di_name(person, ws)` and returning the newest agent's name (wrong with two agents).
- **Vocabularies** (`supabase/functions/_shared/contracts/vocabularies.ts`, each with a CHECK and a drift gate): `DI_FACES = f1..f12` (twelve drawn faces), `DI_COLORS = AVATAR_HUES` (blue, green, amber, violet, teal, pink), `DI_MODELS = auto|opus|sonnet|haiku`, `DI_EFFORTS = auto|low|medium|high`, `CREW_MAX = 5`, `DI_MANDATE_PRESETS` (builder, assistant, observer; Custom is "none of these"). Presets live only in contracts and are applied by the client. The server stores the mandate, as today.
- **Identity op:** `anw_op_di_set_identity(p_di_id uuid, p_identity jsonb)`, a patch (only the keys present change; a null or blank role and a null colour clear), gated by `anw__di_for_principal`. `anw_op_di_create(p_workspace_id, p_mandate, p_identity jsonb)` takes the same identity, filling "<first name>'s agent" (numbered on collision) when no name is given. One jsonb patch instead of six arguments, like `anw_op_di_set_mandate` (CREW-1 build). `anw__di_json` and `anw_dis` add `color, face, role, model, effort`; `name` stays.
- **The client draws faces and colours from the D.I. list.** Chat rows (`diId`) and activity rows (`actorId` is the D.I. id, `features/spine/activity.ts:77`) already carry the D.I.'s id, so `useWorkspaceDis` resolves the face and colour, and no row payload changes. Rejected: denormalising face and colour into every message and activity row (rows written before a face change would show the old face).
- **Faces are our own drawn set**: twelve SVG faces as one component (`components/ui/di-face.tsx`), coloured by the `[data-label]` tokens, so there are no raw hex values. They are not copied from any product. They are tinted from the avatar hue tokens in `styles/tokens.css` §13b.
- **Seats are per device, resolved in Rust.**
  - A new `commands/claude_seats.rs` lists `$HOME/.claude-account<n>` folders that contain a `.claude.json`. It checks only that the file exists and never opens it. Keeping it out of `di_runner/` keeps the guard `no_auth_reads_the_runner_never_names_claudes_login` (`di_runner/tests.rs:312`) true.
  - The chosen seat per D.I. is kept in Rust (`di_runner/store.rs` pattern: app-data `moduo/di-runner.json`, map `seats: {di_id: "default" | "account2"}`). The webview sends only the seat id, never a path (`di_runner/mod.rs:11`'s rule).
  - The runner key's name becomes "Agent runner · <device> · <agent name>".
- **Model and effort travel in the claim.** `anw_op_wake_claim` (latest in `20261201230000_anw_take_over.sql:132`) adds `model` and `effort`. The webview passes them to `DiRunStart`, and Rust validates them against an allowlist before `build_args`. Claude Code 2.1.346's `--effort` takes low, medium, high, xhigh and max, and we expose low, medium and high. `--model` takes the aliases opus, sonnet and haiku.
- **Resume needs the same seat.** The runner keeps `{sessionId: seat}` in the device's store and drops `resumeSessionId` when the seat differs. No server change.
- **Sibling agents count as their person** in `anw__wake_before_insert`, because `asked_by` already resolves to the asking D.I.'s person (`20261201220000_anw_handsoff.sql:365`, `:388`). This is deliberate and recorded in `docs/decisions/permissions.md`.
- **Brand 40a is reversed for agents only (M1, approved 2026-12-13).** Faces and stored colours give agents their own look. The person-colour "D.I." avatar stays as the fallback for removed or unknown agents.
- **The section stays in Settings** (rule 7, M4). There is no new route.
- **Mobile, the native app and the connector's own crew tools are out of scope**, as listed under *Out of scope*.

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| CREW-1 | Crew data model and ops | Schema, vocabularies, create/identity ops, cap, migration of existing D.I.s | AC1, AC2, AC3, AC13 | — |
| CREW-2 | Stored names everywhere on the server | Every label, refusal and notice uses the stored name; "any of my agents"; siblings; connector wording; reserved OAuth names | AC4, AC5, AC6, AC10 | CREW-1 |
| CREW-3 | Agent face and "Name · Person" in the app | `DiFace`/avatar, label helper, wired into chat, comments, activity, task feed, lease and waiting lines | AC7 | CREW-2 |
| CREW-4 | Settings → Crew | Roster, other crews, create/edit sheet with presets, pause/resume/remove, connections list | AC8, AC13 | CREW-3 |
| CREW-5 | Pickers and mentions | Acts as picker (consent + New API key), @ menu with faces, mention rendering | AC9, AC10 | CREW-3 |
| CREW-6 | Runner seats, model and effort | Seat discovery, per-agent seat store, `CLAUDE_CONFIG_DIR`, `--model`/`--effort`, fresh session on seat change, seat control | AC11, AC12 | CREW-1 |
| CREW-7 | Board with crew | Board "At work" with faces and labels | AC14 | CREW-3 |

## Block briefs

### CREW-1 · Crew data model and ops

- **Goal:** `delegated_identities` holds several live agents per person (max 5), each with a stored name, colour, face, role, model and effort. The ops create and edit them, and existing D.I.s are migrated.
- **Acceptance criteria:**
  - AC1: A person can have up to 5 live agents per workspace; creating a 6th is refused with "You have 5 agents".
  - AC2: Each agent stores a name (2 to 24 characters, unique among the workspace's live agents, case-insensitive), a colour from the avatar hues, a face from the face set, an optional role (up to 40 characters), a model and an effort; only its person can change them.
  - AC3: An existing D.I. becomes "<first name>'s agent" (a number appended on collision) and keeps its mandate, connections, leases, proposals and wakes.
  - AC13 (data part): the presets live in contracts and map to mandates.
- **Tests:** `supabase/tests/anw_crew.test.sql` (five agents, the sixth refused · names unique per workspace, any case · only the person edits identity · migration names existing D.I.s) · `anw-drift-gates.test.ts` (crew vocabularies match their CHECKs).
- **Start here:**
  - `supabase/migrations/20261130200000_anw_delegated_identities.sql`: the table at :99, `one_live` at :125, create at :256 (lock at :275, the EXISTS at :277), `anw_dis` at :370.
  - `20261130210000_anw_binding_attribution.sql:26` `anw__di_name` and :59 `anw__di_json`.
  - `supabase/functions/_shared/contracts/vocabularies.ts:1242` (DI_* vocabularies) and `:2168` LABEL_COLORS. AVATAR_HUES is in `apps/app/src/components/ui/avatar.tsx:168`: move it to contracts as `DI_COLORS` and re-export.
  - `anw-drift-gates.test.ts:24`.
  - Add `anw__di_label(p_di_id)`: the stored name, else the derived old name. CREW-2 switches the callers.
  - Runtime: `apps/app/src/lib/runtime.types.anw.ts:18` (DelegatedIdentity gains color, face, role, model, effort), `runtime.web.anw.ts:48` diFromRow and :322 create; add `setDiIdentity`.
- **Decisions that apply:**
  - 2026-11-30 · "A key bound to a D.I. gets the lowest of scope, person, mandate" (`docs/decisions/permissions.md:5`).
  - 2026-11-30 · "ANW is switched on per workspace" (`permissions.md:11`).
  - The new crew entry at the top of `permissions.md` (this spec).
- **Traps:**
  - Applied migrations are history: add a new migration, never edit one.
  - A CHECK needs a matching contracts vocabulary (rule 4).
  - The settings CHECK `anw__settings_valid` lists its keys: don't put the new fields in `settings`.
  - Run the SQL on the shared local stack, re-runnable (`.claude/rules/supabase.md`).
  - Never reset the stack.
- **Not in this block:** switching the ~30 callers to stored names (CREW-2), and any UI (CREW-3, CREW-4).

### CREW-2 · Stored names everywhere on the server

- **Goal:** No server text names "D.I. <first name>" anymore: every label, refusal and notice uses the agent's stored name. "My D.I." becomes "any of my agents", and the connector words its refusals with the agent's name.
- **Acceptance criteria:**
  - AC4: Every server-made text that named "D.I. <first name>" names the stored name: attribution labels, refusals, lease refusals, notices, the daily summary, limit lines, the offline line, chat command confirmations and the runner's claim.
  - AC5: "Addressed to my D.I." means "any of my agents" (threads, Board approvals and questions); an agent mentioning a sibling counts as an instruction from their person.
  - AC6: The connector's refusals and paused or revoked messages name the agent ("Kestrel has Pencil for Notes; ask Mike.").
  - AC10 (server part): `@<Name> pause|resume|stop` works per agent.
- **Tests:** `supabase/tests/anw_crew_names.test.sql` (every label uses the stored name · addressed to any of my agents · a sibling's mention is an instruction · commands per agent) · `moduo-mcp/anw.test.ts` (refusals name the agent).
- **Start here.** Re-create these latest bodies with `anw__di_label(d.id)`:
  - `20261130210000…:59` di_json and :392 di_actor.
  - `20261201010000_anw_mandate.sql:162` anw_key_di: return `name` and `person` separately and drop the regex at :189.
  - `20261201045000_anw_leases.sql:100`.
  - `20261201130000_anw_room_post_gates.sql:427`.
  - `20261201146000_anw_calendar_proposals.sql`: :157, :427, :702, :874, :918.
  - `20261201140000_anw_wakes.sql:596`.
  - `20261201150000_anw_board.sql:77`.
  - `20261201200000_anw_runner.sql`: :453, :497.
  - `20261208120600_anw_runner_post_keeps_di.sql:77`.
  - `20261201220000_anw_handsoff.sql`: :182, :320 (:388 sibling rule, :401), :532, :624, :768, :1022.
  - `20261201230000_anw_take_over.sql:132` (the claim: also add model and effort).
  - `20261208202000_chat_cf9_calls.sql:23`.
  - `20261201070000_anw_threads_key_scope.sql:22`: `v_my_di` at :65 becomes a set.
  - `20261201105000_oauth_client_name.sql:61`: reserve the stored names.
  - Connector: `supabase/functions/anw-wake/handler.ts:56`, `moduo-mcp/registry.ts:72` (KeyDi) and :325 (toolRefusal), `server.ts:282` and :445.
  - Rename the channel "D.I." to "Crew" (`20261201020000_anw_channel.sql:253` names new ones; existing ones are renamed by this migration, adding " 2" on collision).
  - At the end, drop `anw__di_name`.
- **Decisions that apply:**
  - 2026-11-30 · "A key bound to a D.I. gets the lowest…" (`docs/decisions/permissions.md:5`).
  - The crew entry (sibling = person).
- **Traps:**
  - Re-create each function's *latest* body: diff it against `pg_get_functiondef` on the local stack.
  - Keep each function's grants.
  - `module_api_key_scope` must keep the agent-policy cap (`docs/decisions/mcp.md:30`).
  - Deploy order: the migration, then `moduo-mcp` and `anw-wake`, then the app.
- **Not in this block:** UI rendering (CREW-3), and runner flags in Rust (CREW-6).

### CREW-3 · Agent face and "Name · Person" in the app

- **Goal:** Wherever an agent acted, the app draws its face in its colour beside "<Name> · <Person>", with the old person-colour avatar as the fallback.
- **Acceptance criteria:** AC7: Wherever an agent acted, the app shows its face in its colour and "<Name> · <Person>"; a removed or unknown agent falls back to the person-colour "D.I." avatar with its stored label.
- **Tests:** `components/ui/di-avatar.test.tsx` (face, colour, fallback) · `features/anw/crew-label.test.ts` (Name · Person).
- **Read first:** prototype frame 4 (https://claude.ai/artifact/9es7aZXis9FPGuCfBV7d6E); `docs/agents/designer-brief.md`; M1 (drawn faces, initials fallback) and M2 (six avatar hues).
- **Start here:**
  - `apps/app/src/components/ui/avatar.tsx:233-283`: the `di` prop. Add `DiAvatar` with `face` and `color`; copy `TeamMark`'s stored-colour pattern at :378.
  - `styles/tokens.css:1313`: the `[data-label]` hues.
  - `features/anw/di-names.ts:14`: extend it into a `useCrew()` map from id to {name, face, color, person}.
  - Callers that today pass the person's id:
    - `features/spine/activity.ts:77-90`
    - `features/spine/ui/comments-panel.tsx:76`, :257
    - `features/chat/stream/rows.tsx:500`, :57
    - `features/chat/find/chat-search-view.tsx:221`
    - `features/tasks/ui/task-feed.tsx:495`
    - `features/chat/panel/message-in-context.tsx:114`
    - `reply-chains-view.tsx:66`
    - `catchup-view.tsx:421`
    - `features/anw/lease-line.tsx:22`
    - `item-waiting-line.tsx:109`
    - `watch-panel.tsx:232`
  - Faces: `components/ui/di-face.tsx`, twelve SVGs keyed f1 to f12.
- **Decisions that apply:**
  - Brand 40a (`.design/brand/DECISIONS.md:60`), reversed for agents only (M1).
  - Tokens only (AGENTS.md rule 3).
- **Traps:**
  - No raw hex or arbitrary Tailwind values: colour comes from `data-label`.
  - The avatar is decorative (`aria-hidden`) because the name sits beside it.
  - A fresh object per render loops effects in tests (`.claude/rules/tests-dom.md`).
- **Not in this block:** Settings (CREW-4), pickers (CREW-5), the Board (CREW-7).

### CREW-4 · Settings → Crew

- **Goal:** Settings → Crew replaces "Delegated identity". It holds the roster of my agents (create, edit, pause, resume, remove, connections) and other members' crews read-only.
- **Acceptance criteria:**
  - AC8: Settings → Crew lists my agents (up to 5) with status, and other members' crews read-only; I can create, edit, pause, resume and remove an agent there, and I see each agent's connections.
  - AC13: Presets set the mandate: Builder, Assistant, Observer, or Custom (per-module levels).
- **Tests:** `features/anw/settings/crew-section.test.tsx` (roster, limit, others read-only) · `agent-sheet.test.tsx` (create, edit, remove).
- **Read first:** prototype frames 1 and 2A (https://claude.ai/artifact/9es7aZXis9FPGuCfBV7d6E): the grid and the 2A sheet (M5), with advanced fields under "More" (M6). The designer brief.
- **Start here:**
  - `features/settings/settings-modal.tsx:69`, :114 (registration "di", relabel "Crew"), :218.
  - `features/anw/settings/di-section.tsx`:
    - :201 `mine` becomes a list.
    - :278 MandateFields: reuse it for Custom.
    - :315 CreateDi becomes the sheet.
    - :234-252: mount RunOnThisComputer, CloudFallback and HandsOffGroup per agent under More.
  - Primitives: `components/ui/sheet.tsx:43` (wide: `watch-panel.tsx:240`), `segmented-control.tsx`, `property-row.tsx`, `components/tag-picker.tsx:189` SwatchStrip (limit it to DI_COLORS).
  - Connections: `features/settings/sections/api-keys-section.tsx:389` (bound keys).
  - Names: suggest from a list in `features/anw/crew-names.ts`.
- **Decisions that apply:**
  - Rule 7: no new route.
  - The crew entry in `docs/decisions/permissions.md`.
- **Traps:**
  - The settings modal is a `grid-cols-[220px_minmax(0,1fr)]` Dialog. A sheet inside it must stack above it (Radix portals).
  - Hide the section while ANW is off (`settings-modal.tsx:218`).
  - Deep links use the id "di": keep the id and change only the label.
- **Not in this block:** the Acts as picker and the @ menu (CREW-5), and the seat control's internals (CREW-6 adds the Seat, Model and Effort fields to this sheet).

### CREW-5 · Pickers and mentions

- **Goal:** Connecting a Claude seat or making a key lets me pick Me or any of my agents, and the chat @ menu lists agents with their faces.
- **Acceptance criteria:**
  - AC9: The consent screen and New API key dialog let me pick Me or any of my live agents; the default is my most recently bound agent; paused agents are disabled.
  - AC10 (app part): The chat @ menu lists live agents with face, name, person and role (up to 8); a mention wakes that agent.
- **Tests:** `features/anw/acts-as-picker.test.tsx` (Me or any agent) · `features/chat/composer/mention-menu.test.tsx` (agents in the @ menu).
- **Read first:** prototype frames 3 and 4 (https://claude.ai/artifact/9es7aZXis9FPGuCfBV7d6E).
- **Start here:**
  - `features/anw/acts-as-field.tsx:10` becomes a list picker (`components/ui/radio-group.tsx:55` RadioGroupTile).
  - `features/anw/my-di.ts:31` (myActiveDi becomes myAgents), :75 (ActsAs becomes "me" | di id), :83.
  - `routes/pages/oauth-consent-page.tsx:354-410` (per-workspace agents), :594.
  - `features/settings/sections/api-keys-section.tsx:382`, :400, :565, :638, :885.
  - `features/chat/composer/chat-composer.tsx:528-569`.
  - `grammar.ts:91-108`: match stored names, cap 8.
  - `message-body.tsx:152`.
  - The default "last bound" is the newest key with a `di_id` in my keys list.
- **Decisions that apply:**
  - 2026-12-01 AO-S4/AO-11 consent rows (`docs/decisions/mcp.md:42`).
  - The crew entry.
- **Traps:**
  - Allow must wait for the agents read (`oauth-consent-page.tsx:357`).
  - Call `supabaseClient.rpc` as a method, never detached (2026-12-13 fix, `runtime.web.workspace.ts`).
- **Not in this block:** the server side of mentions (done in CREW-2).

### CREW-6 · Runner seats, model and effort

- **Goal:** On the desktop app, each agent runs on its own Claude seat (Default or a `~/.claude-account<n>` profile) with its model and effort, so three agents on three seats work in parallel on one Mac.
- **Acceptance criteria:**
  - AC11: Each agent has a seat on this computer (Default, or a found profile); its runs start `claude` with `CLAUDE_CONFIG_DIR` set for a profile, plus `--model` and `--effort` when not Auto; Watch and Take over use the same seat.
  - AC12: A missing seat folder fails the run with "<Name>'s seat <path> isn't on this Mac anymore. Pick another in Settings → Crew." and never falls back; a changed seat starts a fresh session.
- **Tests:**
  - `di_runner/tests.rs`: seat, model and effort reach claude · missing seat fails, no fallback.
  - `commands/claude_seats.rs` tests: finds signed-in profiles only.
  - `features/anw/runner/runner.test.ts`: a changed seat starts fresh.
- **Start here:**
  - Rust:
    - `apps/desktop/src-tauri/src/commands/di_runner/mod.rs:95` StartRequest (add seat, model, effort), :172 validate (allowlists), :212 build_args, :397 Command (`.env("CLAUDE_CONFIG_DIR")`).
    - `di_terminal.rs:103` take_over_args and :332 the env.
    - `di_runner/store.rs:11`: add `seats`.
    - New `commands/claude_seats.rs`, registered near `lib.rs:487`.
  - Webview:
    - `features/anw/runner/runner.ts:295` ports.start, :158 claim name.
    - `runtime.types.anw.ts:146` WakeClaim (model, effort), :285 DiRunStart.
    - `runtime.web.anw.ts:667` parse.
    - `runtime.tauri.di-runner.ts:37`.
    - `features/anw/settings/run-on-this-computer.tsx:32`: the Seat select plus Model and Effort fields. Key name at :95: "Agent runner · <device> · <name>".
  - Server: CREW-2 adds model and effort to the claim. If CREW-2 hasn't landed, add them in this block's migration.
- **Decisions that apply:**
  - 2026-11-30 · "The desktop app runs a person's D.I. by launching their own Claude Code" (`docs/decisions/desktop-release.md:20`).
  - The crew entry (seat per device, in Rust).
- **Traps:**
  - `di_runner/tests.rs:312` bans `.claude` and `home_dir` in `di_runner/`, so discovery lives in `claude_seats.rs`.
  - The webview never sends a path, only a seat id.
  - `bun run verify` covers no Rust: run `cargo test` from `apps/desktop/src-tauri` (`.claude/rules/desktop-rust.md`).
- **Not in this block:** the cloud fallback per seat (a cloud routine has no local seat).

### CREW-7 · Board with crew

- **Goal:** The Board widget's "At work" group shows each agent's face, "<Name> · <Person>", what it's doing and "available now".
- **Acceptance criteria:** AC14: The Board's "At work" shows each agent's face, "<Name> · <Person>", activity and "available now".
- **Tests:** `features/dashboard/ui/widgets/board-widget.test.tsx` (agents at work).
- **Read first:** prototype frame 4 (https://claude.ai/artifact/9es7aZXis9FPGuCfBV7d6E).
- **Start here:** `features/dashboard/ui/widgets/board-widget.tsx:66-105` (the Bot icon becomes `DiAvatar`), `runtime.types.anw.ts:324` (AnwBoard.dis gains face, color, person name), `20261201150000_anw_board.sql:77` (CREW-2 already returns stored names; add face and color there if it doesn't), `registry/gallery-meta.ts:54` copy.
- **Decisions that apply:** the crew entry.
- **Traps:** The Board renders on Home's first load: keep it in the lazy ANW chunk (`features/anw/lazy.tsx`).
- **Not in this block:** the top-bar face stack (M7, not built).

## Out of scope

- Teams of agents grouped around a goal (C1 b, later).
- Agents shared by the workspace.
- Uploading your own image as a face.
- A Crew page or route (rule 7, unless M4 changes it).
- Top-bar presence (M7).
- Engines other than Claude Code (models are Anthropic only).
- The cloud fallback per seat.
- The native (GPUI) app.
- Mobile.

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are filled and unambiguous.
- [x] **Every acceptance criterion has at least one test**, with its plain-English note.
- [x] **Open questions is empty.** M1 to M7 were approved by Mike on 2026-12-13.
- [x] **Data model is named and Supabase-first**: columns on `delegated_identities`, vocabularies, one identity op.
- [x] Module feature: not a new module. Spine wiring is unchanged (mentions, activity, notifications already per D.I.), and the connector changes only its wording.
- [x] **Execution blocks** are decomposed, sequenced and sized for one context each.
- [x] **Every block has a brief** of at most 3 KB that stands alone.
- [x] **Design constraints acknowledged**: tokens only, faces coloured by `data-label`, primitives from `components/ui`, rule 7.
- [x] **Manual-test surfaces**: Settings → Crew, the consent screen, the New API key dialog, the chat @ menu, the D.I. channel thread, the Board widget, and the desktop runner with two seats.

**Ready to execute.** In order: CREW-1, then CREW-2 and CREW-6 (in parallel), then CREW-3, then CREW-4, CREW-5 and CREW-7 (in parallel).

## Open questions

- [x] (none) Maciej's calls M1 to M7 were approved by Mike on 2026-12-13 ("its good approved"), each at the recommended answer, after he reviewed the prototype with the optional role. Provenance: Mike's approval of the recommended options, not Maciej's own answers. Maciej was told on MOD-861 and may still reopen any of them.

Resolved calls:

- **M1 (Face):** a) a set of drawn faces, picked with arrows; c) initials on the agent's colour as the fallback while it loads. Brand 40a is reversed for agents only.
- **M2 (Colour):** each agent picks one of the six avatar hues.
- **M3 (Words):** b) "Agents" and "Crew" only, and the "D.I." channel is renamed "Crew".
- **M4 (Where):** Settings → Crew, with no new page.
- **M5 (Layout):** frame 1's card grid and edit sheet 2A (preview left, fields right). 2B is not built.
- **M6 (Advanced fields):** Hands-off, limits, the playbook, Cloud fallback and the custom mandate fold under "More".
- **M7 (Presence):** the Board widget only, with no faces in the top bar.
