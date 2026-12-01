# Spec: Set-based read rules for Tasks (RLS)

> Status: **Draft** · Owner: mike (engineer mode) · Related: `docs/decisions/permissions.md` (2026-11-29 entry), `docs/decisions/data.md:21` (DB-PERF-1)

## Scope

Every Tasks read the app makes runs a per-row `SECURITY DEFINER` plpgsql check (`can_access`, `projects__visible`, `perm_can_see_entity`, `comments__item_seen`, `perm_can_view`). On prod (2026-11-29, as Mike, workspace `e129d91a…`, 732 tasks) the store's whole-table task read takes **426 ms and 8,224 buffer hits with RLS, against 22 ms and 728 without**. The cost is linear in rows: 0.6 ms a row, so about 3 s at 5k tasks. The same checks run on the 21 tables the sync store reads at boot and on every refocus, on the `syncIds` access check, and once per Realtime change per subscriber.

This spec swaps the SELECT policies of the Tasks family for **set-based rules**. A few small sets ("workspaces where I have Tasks", "projects I can open", "tasks shared to me", "system inboxes") are computed **once per statement** by uncorrelated `IN (SELECT …)` subplans that Postgres hashes. Each row then costs a few hash probes. Who sees what does not change, and a property test proves the new rules agree with `can_access` on random worlds before any policy swaps.

The read-only prototype on prod returned the same 732 of 882 tasks as `can_access` (0 differ either way) in **32 ms**. This is the follow-up `permissions.md:29` (2026-10-10) named: "a set-based visibility check is the follow-up if workspaces grow".

## Product behavior & UX

Nothing visible changes except speed. A person sees exactly the tasks, projects, areas, sections, statuses, comments, tags, completions, dependencies, sessions, reminders, waiting marks and time entries they saw before. Where it shows:

- First open of Tasks on a fresh device, and the open-tasks phase of the store's first read, arrive faster.
- Coming back to the window (the store's delta read, at most every 5 s) answers faster, and the 10-minute access check (`syncIds`) is cheap.
- Teammates' changes arrive through Realtime with less delay, because the Realtime poller runs these same rules once per change and subscriber.

## Edge cases

- **Owner of the workspace:** sees everything in it (ceiling 4), as now.
- **Member whose role lost `tasks.view`:** sees no task, project, section, status or child row of that workspace, even with a direct grant (the ceiling caps it), as now.
- **Outsider holding a grant:** a grant to someone outside the workspace (or a `workspace` grant seen from outside) shows nothing, as now.
- **System Inbox:** only its owner sees it through the bucket. A task the actor made that is handed, unfiled, to someone else's Inbox stays visible to its creator (TV-D13 20a), unless `creator_unknown`.
- **Directly shared task in a private project:** the person sees that task and its children, not the project.
- **Trashed rows:** `can_access` doesn't hide trashed tasks or projects, so the new rules don't either. Callers filter `deleted_at`, as now.
- **Grants whose `workspace_id` differs from their item's workspace:** prod has 12 such rows on 2026-11-29 (1 bucket, 11 notes). The sets read the item's own workspace, never `resource_grants.workspace_id`, so these rows mean the same as before.
- **A task whose project lives in another workspace:** the write rules forbid this (`tasks__rls_bucket_here`, `tasks__rls_move_ok`) and prod has 0 such rows. A preflight in the migration refuses to apply if any exist.
- **Anonymous caller:** every set is empty, so nothing is visible, and the policies stay `TO authenticated`.
- **API keys and the MCP:** they read as `service_role` (bypasses RLS) and filter with `can_access` themselves. Nothing changes for them.

## Acceptance criteria

- **AC1:** For every person and every row of a rewritten table, the new read rule answers the same as the rule it replaces. This holds on random worlds that cover owners, admins, editors, viewers, members without `tasks.view`, outsiders, member and workspace grants at every level, system inboxes, handed tasks, `creator_unknown`, trashed rows, and multiple workspaces.
- **AC2:** A member reading all 10,000 tasks of a workspace through RLS gets them at p95 ≤ 80 ms on the local stack. Before this change it took roughly 6 s.
- **AC3:** At 10k tasks, the store's other delta tables (completions, relations, tag links, comments, sections, statuses, sessions, reminders, waiting, time entries) each read whole at p95 ≤ 60 ms as a member.
- **AC4:** A single-row read, the shape Realtime and a point lookup use, costs no more than 2 ms for a task or a task's child row as a member at 10k tasks.
- **AC5:** The RLS matrix (`bun run db:test`), the policy mutants (`bun run db:mutants`) and `access_check.test.sql` stay green. Every mutant of a new policy is still caught.
- **AC6:** On prod after apply, the store's whole task read for Mike's workspace measures ≤ 60 ms (from 426 ms). The `pg_stat_statements` means for the store's table reads drop by at least 5×, measured 7 days after apply against the 2026-11-29 baseline in this spec.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `supabase/tests/rls_set_parity_tasks.test.sql` · "round N, P: visible tasks equal can_access" | AC1 | random worlds; for each person, the task ids RLS lets them read equal the tasks where `can_access('task')` or `can_access('bucket')` is true |
| same file · "projects, areas, sections, statuses agree" | AC1 | the same comparison for buckets, areas, sections and project statuses against their old helper calls |
| `supabase/tests/rls_set_parity_task_children.test.sql` · "children agree" | AC1 | completions, relations (both ends), sessions, reminders, waiting and time entries match their old per-row rules |
| `supabase/tests/rls_set_parity_entities.test.sql` · "tag links, comments, attachments, entities, links, activity agree" | AC1 | the polymorphic tables match `perm_can_see_entity` / `comments__item_seen` for task and project items and keep the old answer for every other type |
| `supabase/tests/rls_set_helpers.test.sql` · "helpers answer only the caller" | AC1, AC5 | each `rls__*` helper returns only the caller's own sets, is empty for anon, and has the grants the lint expects (`has_function_privilege`) |
| `supabase/tests/tasks_rls_read_perf.test.sql` · "10k tasks: p95 ≤ 80 ms" | AC2 | a member reads all 10k tasks through RLS 20 times, and p95 stays within budget |
| same file · "child tables p95 ≤ 60 ms" | AC3 | each delta table, read whole as the member, stays within budget |
| same file · "single row ≤ 2 ms" | AC4 | 200 point reads of random tasks and child rows average ≤ 2 ms |
| `bun run db:test` + `bun run db:mutants` (CI job `db-test`) | AC5 | the existing matrix and mutants still pass, and the mutants of the new policies fail the matrix |
| Manual: prod `EXPLAIN ANALYZE` as Mike + `pg_stat_statements` diff, written into this spec's *Results* | AC6 | the real database got faster by the promised margin |

## Assumptions & technical decisions

1. **The shape is an uncorrelated `col IN (SELECT public.rls__x())` per set.** The rejected alternatives:
   - `= ANY((SELECT array_fn()))`: a param array is scanned linearly per row, not hashed.
   - One "all visible task ids" function: O(all my tasks) on every point read and Realtime check.
   - Correlated `EXISTS` against a definer helper: still a per-row definer hop.

   Postgres plans an uncorrelated SETOF subplan as a hashed SubPlan, built once per execution, and the prototype showed it (`hashed SubPlan 4..7`).
2. **The sets are made of containers and grants, never of leaf rows.** The helpers:
   - `rls__workspace_ids(p_module)`: workspaces where my ceiling ≥ view. That is the owner of a live workspace, or a member whose perms hold `<module>.view`; it is the set form of `perm_can_view` / `perm_ceiling_rank ≥ 2`.
   - `rls__member_workspace_ids()`: the set form of `tasks_module_can_access_workspace`.
   - `rls__bucket_ids()`: the set form of `can_access('bucket', id, 'view')`. The bucket is in `rls__workspace_ids('tasks')`, and either I own it, or it is not a system bucket and holds a view-or-better grant to me or to the workspace.
   - `rls__system_bucket_ids()`: system buckets in `rls__workspace_ids('tasks')`.
   - `rls__granted_task_ids()`: tasks in `rls__workspace_ids('tasks')` holding a view-or-better grant to me or to the workspace. The sets are joined to the item's own row, so foreign workspace grants never enter them.
   - `rls__area_ids()`: area ids of live buckets in `rls__bucket_ids()`.

   All six are `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''`, with `ROWS 50`. They read the person from `public.perm_actor_id()` inside and take no person argument (`.claude/rules/supabase-access.md`, "a function an RLS policy calls…"). They are granted to `authenticated` explicitly, because policies call them: this is the `internal-helper-grants` exception.
3. **The task rule is a rewrite of `can_access`, derived and checked.** With B = `bucket_id ∈ rls__bucket_ids()`, C = `workspace_id ∈ rls__workspace_ids('tasks')`, D = `id ∈ rls__granted_task_ids()` and H = (`owner_id = (SELECT auth.uid())` ∧ ¬`coalesce(creator_unknown,false)` ∧ `bucket_id ∈ rls__system_bucket_ids()`):
   - The old rule was `can_access(task) ∨ can_access(bucket)`, which is C∧(D∨B∨H) ∨ B.
   - That equals **B ∨ (C ∧ (D ∨ H))**, given that a task's bucket is in the task's workspace.
   - The prototype on prod agreed on all 882 tasks for Mike.
4. **Child tables reach their task through `EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = <fk>)`, which runs under the reader's tasks RLS.** This copies `task_queue_read`. The lookup is by primary key, and the task rule's subplans are uncorrelated, so they are built once per statement.
   - Per row this costs about 10 µs, against about 500 µs for `can_access`.
   - The only difference from `can_access('task')` is the cross-workspace case that AC1's precondition and the preflight exclude.
   - Where the old rule also checked the workspace (`comments__item_visible_to` checks `t.workspace_id = row.workspace_id`), the EXISTS keeps that condition.
5. **The polymorphic tables get a fast path for `task`/`task_project`/`bucket` items and keep the old call for every other type:** `(type IN ('task','task_project') AND EXISTS(task)) OR (type = 'bucket' AND id IN rls__bucket_ids()) OR (type NOT IN (…) AND perm_can_see_entity(…))`. Notes, contacts, calendar and chat items stay per-row until their own set-based spec.
6. **`(SELECT auth.uid())` in policies, `perm_actor_id()` only inside definer helpers.** An invoker policy that calls `perm_actor_id` fails on prod with 42501 (`supabase-access.md`). Under RLS the two are equal: API keys use `service_role`, which bypasses RLS.
7. **The parity test compares against the per-row functions, not against old policy text.** It calls `can_access(…, person)` (and the other 4-argument or `_to` forms) as the reference for each row, and the new policy through `test.as_user`. The old functions stay in place, because RPCs, triggers and write policies still use them. The template is `supabase/tests/notes_visible_ids.test.sql`.
8. **The migration preflight refuses to apply when a task's bucket is in another workspace** (`RAISE EXCEPTION` with the count). Its `DO` guard checks that `can_access`'s body still matches the one this rule was derived from, by comparing an md5 of `prosrc` (`supabase-sql.md`, re-cut from the latest live body). Each block writes one migration and swaps policies as `DROP POLICY` + `CREATE POLICY … TO authenticated` with the full text, re-asserting table grants in the same file.
9. **Only SELECT policies change.** UPDATE, DELETE and INSERT policies keep `can_access`. Bulk writes touch few rows compared with reads. Set-based write rules (rank ≥ edit) are a follow-up.
10. **No client change.** `syncIdsOf` (`apps/app/src/lib/runtime.web.tasks.ts:591`) and the store's reads keep their queries, and they speed up because RLS does.

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| RLS-1 | Set helpers + tasks and projects read rules | the six `rls__*` helpers; new `tasks_read`, `buckets_read`, `sections_read`, `project_statuses_read`, `areas_read`; preflight; helper and parity tests; the 10k perf test for tasks | AC1, AC2, AC4, AC5 | — |
| RLS-2 | Task child tables | new read rules for task_completions, task_relations, task_sessions, task_reminders, task_waiting, task_time_entries; parity and perf tests for children | AC1, AC3, AC4, AC5 | RLS-1 |
| RLS-3 | Polymorphic tables, task and project fast path | new read rules for tag_links, comments, attachments, entities, entity_links, module_activity; parity test | AC1, AC3, AC5 | RLS-1 |
| RLS-4 | Prod apply and measurement | apply RLS-1..3 to prod with Mike's OK, measure, write *Results* and close the decision | AC6 | RLS-1, RLS-2, RLS-3 |

## Block briefs

### RLS-1 · Set helpers + tasks and projects read rules

- **Goal:** six `rls__*` set helpers exist, and `tasks_read`, `buckets_read`, `sections_read`, `project_statuses_read` and `areas_read` use them. A member reads 10k tasks in ≤ 80 ms with exactly the visibility `can_access` gave.
- **Acceptance criteria:**
  - **AC1:** for every person and every row, the new rule answers as the old one did, on random worlds that cover owners, admins, editors, viewers, members without `tasks.view`, outsiders, member and workspace grants at every level, system inboxes, handed tasks, `creator_unknown`, trashed rows and multiple workspaces.
  - **AC2:** reading 10k tasks through RLS as a member takes p95 ≤ 80 ms locally.
  - **AC4:** a single task row costs ≤ 2 ms.
  - **AC5:** `db:test`, `db:mutants` and `access_check.test.sql` stay green.
- **Tests:** `rls_set_helpers.test.sql`, `rls_set_parity_tasks.test.sql` (tasks, buckets, areas, sections, statuses), `tasks_rls_read_perf.test.sql` (tasks rows + single row).
- **Start here:**
  - Current rules: `20261024120000_tasks_buckets_rls_edit.sql:96` (tasks), `:121` (buckets), `20261010180000_areas_projects_sections.sql:211` (areas), `:242` (sections), `20261010170000_project_statuses.sql:113`.
  - `can_access`: `20261029100000_calendar_focus_time.sql:24` (task branch :86-117).
  - Set precedent: `20261028230000_notes_search.sql:86`.
  - Templates: `supabase/tests/notes_visible_ids.test.sql` (parity), `tasks_search_perf.test.sql` (perf), `_setup.sql:51-133` (`test.as_user`).
- **Rules** (B, C, D and H as in *Assumptions* 3):
  - tasks: `B ∨ (C ∧ (D ∨ H))`.
  - buckets: `id ∈ bucket_ids ∨ (owner_id = uid ∧ ws ∈ workspace_ids('tasks'))`.
  - sections: `ws('tasks') ∧ project_id ∈ bucket_ids`.
  - project_statuses: `ws('tasks') ∧ (project_id IS NULL ∨ project_id ∈ bucket_ids)`.
  - areas: `ws('tasks') ∧ (shared ∨ created_by = uid ∨ (deleted_at IS NOT NULL ∧ deleted_by = uid) ∨ id ∈ area_ids)`.
- **Decisions:** 2026-11-29 set-based read rules (`docs/decisions/permissions.md`, top entry); DB-PERF-1 (`data.md:21`); TV-SEC1 (`tasks.md:752`); PERM-3…8 (`permissions.md:71`).
- **Traps** (`.claude/rules/supabase-access.md`, `supabase-sql.md`):
  - Policy subqueries run under the reader's RLS, so the sets live in definer helpers.
  - Use `(SELECT auth.uid())`; `perm_actor_id()` in an invoker policy fails with 42501.
  - Re-state table grants with each policy change, and grant the helpers to authenticated (`migration-lint.test.ts:228`).
  - Catalog text spells `uid()` locally and `auth.uid()` on prod.
  - List migrations in open PRs before picking a stamp.
  - Apply with `psql …54322 -1 -f`, and never reset the shared stack.
  - Give the new policies mutants (`scripts/db/policy-mutants.ts`).
- **Not in this block:** child tables (RLS-2), polymorphic tables (RLS-3), applying to prod (RLS-4), write policies.

### RLS-2 · Task child tables

- **Goal:** the read rules of task_completions, task_relations, task_sessions, task_reminders, task_waiting and task_time_entries reach their task through `EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = <fk>)` under the reader's tasks RLS, with no per-row definer call.
- **Acceptance criteria:**
  - **AC1:** same visibility as before for every person and row, on random worlds.
  - **AC3:** each table read whole at 10k tasks has p95 ≤ 60 ms as a member.
  - **AC4:** a single child row costs ≤ 2 ms.
  - **AC5:** `db:test` and `db:mutants` stay green.
- **Tests:** `rls_set_parity_task_children.test.sql`; the child rows of `tasks_rls_read_perf.test.sql`.
- **Start here:**
  - The current rules: `20261010161000_tasks_recurrence_server.sql:593` (completions), `20261010141712_tighten_write_checks.sql:435` (relations), `20261011110000_task_sessions_access.sql:95` (sessions), `:105` (reminders), `20261010181000_task_sessions_reminders_waiting.sql:135` (waiting), `20261022121000_rls_initplan.sql:95` (time entries).
  - The precedent: `task_queue_read` (EXISTS on tasks).
- **Rules:** keep each table's other conditions, written in set form:
  - `perm_can_view(ws,'tasks')` → `workspace_id IN (SELECT rls__workspace_ids('tasks'))`.
  - `user_id = (SELECT auth.uid())` stays.
  - relations need both ends' EXISTS.
- **Decisions that apply:** as RLS-1; D11a-6 access check, `docs/decisions/tasks.md:2355`.
- **Traps:**
  - An EXISTS that lacks `t.id = fk` turns into an all-tasks scan.
  - Check the plan shows `Index Scan using tasks_pkey` plus `hashed SubPlan`.
  - The rest as RLS-1.
- **Not in this block:** agent_sessions (its own `agent_sessions__shown_to` rule; follow-up), task_queue (already EXISTS), polymorphic tables.

### RLS-3 · Polymorphic tables, task and project fast path

- **Goal:** tag_links, comments, attachments, entities, entity_links and module_activity answer task, task_project and bucket items without a per-row definer call, and keep `perm_can_see_entity` / `comments__item_seen` for every other type.
- **Acceptance criteria:**
  - **AC1:** same visibility for every person and row, every item type included.
  - **AC3:** tag_links and comments at 10k tasks read whole in p95 ≤ 60 ms as a member.
  - **AC5:** `db:test` and `db:mutants` stay green.
- **Tests:** `rls_set_parity_entities.test.sql`; the tag_links and comments rows of the perf test.
- **Start here:** `20261010141712_tighten_write_checks.sql:411` (tag_links), `20261013100000_comment_reactions_edits.sql:135` (comments; `comments__item_visible_to` at :69 checks the item's workspace), `20261017115000_chat_v2_files.sql:69` (attachments), `20261006180000_perm0_privacy.sql:359` (entities), `20261028150000_calendar_private_masking.sql:199` (entity_links), `20261006210000_perm_sharing.sql:716` (module_activity).
- **Rule shape:**
  - `(type IN ('task','task_project') AND EXISTS(task, same ws where the old rule checked it))`
  - `OR (type = 'bucket' AND id IN rls__bucket_ids() [AND same ws for comments])`
  - `OR (type NOT IN ('task','task_project','bucket') AND <old call>)`
  - `tasks_module_can_access_workspace(ws)` → `workspace_id IN (SELECT rls__member_workspace_ids())`.
- **Decisions that apply:** as RLS-1; 2026-10-08 "definer functions check the item", `permissions.md`.
- **Traps:**
  - Attachments take `can_access(entity_type, …)` with a chat_message branch: keep that branch word for word.
  - entity_links checks both ends, and only for chat and event types.
- **Not in this block:** set-based notes, contacts, calendar or chat (a later spec).

### RLS-4 · Prod apply and measurement

- **Goal:** RLS-1..3's migrations are on prod and measured against this spec's baseline.
- **Acceptance criteria:**
  - **AC6:** the whole task read for Mike's workspace is ≤ 60 ms (from 426 ms).
  - The store's table-read means in `pg_stat_statements` drop ≥ 5× after 7 days.
- **Tests:** the manual EXPLAIN as Mike and the `pg_stat_statements` diff, written to *Results* below.
- **Start here:**
  - `docs/release.md` (migrations are manual; `/release` waits for them).
  - Supabase writes ask Mike first (AGENTS rule 11).
  - Run `pg_stat_statements_reset()` only with his OK, or diff against the numbers in *Baseline*.
- **Traps:**
  - Run the preflight read-only first: the count of tasks whose bucket is in another workspace must be 0.
  - Apply in a transaction with `SET LOCAL lock_timeout = '5s'`.
  - Watch the Realtime and Postgres logs for 42501 for an hour.
- **Not in this block:** write policies, Realtime Broadcast migration, compute size.

## Baseline (prod, 2026-11-29, `pg_stat_statements` since 2026-10-22)

| Read (authenticated) | calls | mean ms | max ms |
| --- | --- | --- | --- |
| sections delta | 5,753 | 84.2 | 4,025 |
| tag_links delta | 5,128 | 75.8 | 5,676 |
| project_statuses delta | 5,801 | 71.4 | 5,836 |
| comments delta | 5,127 | 71.1 | 5,477 |
| task_completions delta | 5,800 | 69.0 | 4,691 |
| buckets whole | 5,865 | 63.4 | 3,890 |
| task_relations delta | 5,127 | 54.7 | 5,427 |
| task_sessions delta | 5,127 | 51.8 | 6,901 |
| tasks whole (open) | 5,781 | 62.2 | 2,379 |
| attachments delta | 5,127 | 43.9 | 3,944 |
| EXPLAIN ANALYZE, all 732 tasks as Mike | — | 426 | — |

## Results

(RLS-4 fills this.)

## Out of scope

- Write policies (UPDATE, DELETE, INSERT) and definer RPCs that call `can_access` per row (`share_visible_ids`, `notes_list_meta`, `chat_conversations_for_item`).
- Notes, contacts, calendar and chat read rules.
- agent_sessions and task_views.
- Moving Realtime from `postgres_changes` to Broadcast, one bundled sync RPC, compute size, presence heartbeats: these are separate findings from the 2026-11-29 audit.

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are filled and unambiguous.
- [x] **Every acceptance criterion has at least one test**, with its plain-English note.
- [x] **Open questions is empty.** Technical unknowns are resolved under *Assumptions* (prod prototype: parity on 882 tasks, 426 → 32 ms).
- [x] **Data model is named and Supabase-first.** No new tables: six helper functions and policy swaps, one migration per block.
- [x] Module feature: n/a. No spine wiring, MCP tools or widget change; the MCP reads as `service_role`.
- [x] **Execution blocks** are decomposed, sequenced and context-sized.
- [x] **Every block has a brief** of at most 3 KB that stands alone.
- [x] Design constraints: n/a (no UI).
- [x] **Manual-test surfaces:** open Tasks on a fresh browser profile as a member of a shared workspace and as the owner; the same tasks, projects, comments and tags show; refocus the window and nothing disappears.

**Ready to execute.**

## Open questions

- [ ] (none)
