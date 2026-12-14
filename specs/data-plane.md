# Spec: One data plane for Supabase (sync, live updates, jobs, heartbeats)

> Status: **Draft** · Owner: mike (engineer mode) · Related: `docs/decisions/data.md` (2026-12-12 DP entry), audit `docs/local/supabase-perf-audit-2026-12-12.md` (personal, gitignored)

## Scope

Prod feels slow, but the database isn't the problem. It is 81 MB and fully cached, and it spends about 2 % of a core running SQL. **The slow part is the tail.** On 2026-12-12 the REST median was 135 ms but the busy-hour p95 was 21.4 s. Several times an hour the whole Micro instance stalls for 5–50 s:

- pg_cron can't start a backend (`job startup timeout` for 9–19 jobs at once).
- PostgREST times out waiting for a pool connection (PGRST003) and can't reload its schema cache (PGRST002).

Every feature talks to Supabase on its own, and four sources pile up on the same seconds:

1. **Client sync storms.** One client sends 56–80 REST requests in a second. The Tasks store fires 22 per-table GETs in one `Promise.all` on every focus, online, rejoin or buckets event, and chat, calendar and notes resync on the same events.
2. **The pg_cron herd.** 28 jobs, 19 of them starting at second :00, each on a fresh backend.
3. **Realtime `postgres_changes`.** Its `realtime.list_changes` takes 34 % of all SQL time. A second pipeline, Broadcast, already runs beside it.
4. **Heartbeats and polls.** About 12–15 requests a minute per idle client, including `notes_live_here` every 20 s per open note, the third-largest SQL consumer.

This spec puts all of it behind one design:

- **Conductor (client).** The client decides *when* to talk to the server in one place, the Conductor.
- **`sync_pull` (catch-up).** A catch-up is one request.
- **Lane hints (server → client).** The server tells clients *which lanes* changed over private Broadcast, with no ids and no content, and the client pulls through RLS.
- **Jobs dispatcher (scheduled work).** Scheduled work runs from one dispatcher.
- **Batched heartbeats.** Heartbeats are batched and the common case is cheap.

It follows how Macro (`~/Desktop/macro`) solves the same problems:
- "X changed" pings with re-read.
- One streamed lane sync.
- One throttled refresher.
- A leader tab.
- One indexed sweep per tick.

None of Macro's infrastructure is copied. Supabase already plays each role at our scale.

## Product behavior & UX

Nothing new is visible. Teammates' changes, chat messages, notices, the notes facepile, reminders, scheduled messages and emails behave exactly as they do now, with the same rules about who sees what. What changes is felt, not seen:

- **No more freezes.** Coming back to the app, reconnecting, or a teammate's burst of edits no longer freezes the app for seconds.
- **Faster live updates.** A teammate's change arrives within about a second; chat already arrives faster than the 530 ms Postgres Changes gave.
- **Background tabs go quiet.** A tab that is hidden stops polling. It refreshes once when you come back, and its badge (tab title, favicon dot) stays current because live notices still reach it.
- **Errors that can't fix themselves stop looping.** When the server refuses a read for good (a 4xx such as a lost share), the app stops retrying it every 20 s. It shows the existing offline/sync card (`components/app/live-capsules.tsx:353`) instead of looping silently.
- **Reminders and email keep their timing.** Reminders still fire in the minute they are due (D12-1). Emails leave within seconds instead of within the minute.

## Edge cases

- **Two tabs, one person:** one tab leads background polling and shares results with the others over BroadcastChannel. If the leader closes, another takes over within a second. If Web Locks are unavailable, every tab leads, which is today's behaviour.
- **Realtime server restart:** every client rejoins at once. Each waits 2 s plus a random 0–3 s before its catch-up, so the server isn't hit in one second.
- **Realtime drops messages while still SUBSCRIBED** (`features/chat/store/store.ts:777`): a cheap safety catch-up runs every 5 min while visible, plus after every rejoin.
- **Burst of hints** (bulk edit, import): hints are coalesced per transaction on the server, and the client pulls at most once a second per workspace.
- **Removed from a workspace:** the person stops getting that workspace's hints at their next rejoin or token refresh. Until then they only learn that "tasks changed somewhere", and every pull is RLS-gated, so no row reaches them.
- **Old builds (desktop OTA lag):** old RPCs and the Postgres Changes publication stay until DP-10 proves nothing subscribes to it any more.
- **Own edits:** TV-D5's in-flight hold still applies, so a pull that started while one of your own ops was on the wire is discarded and repeated.
- **Persistent 4xx vs transient errors:**
  - A 4xx stops retrying and shows on the sync card.
  - 408, 429, 5xx and network errors retry with exponential backoff and jitter, capped at 60 s, honouring `Retry-After`. The Supabase API doesn't expose `Retry-After` to the browser, so a 429 or 503 whose header can't be read waits 5 s.
- **Overlapping dispatcher runs:** a tick that finds the previous one still running exits at once (advisory lock).
- **A failing job step:** it is logged with its error and the other steps still run.
- **Email kick while Vault isn't configured (local stack):** the kick does nothing, as `email_outbox__kick` already does, and the minute tick stays the safety net.
- **Notes compaction while someone views:** still refused, because the viewers table stays (NR-7).

## Acceptance criteria

- **AC1:** the email settings mirror reads once per window focus however many screens hold it.
  - Its read policy evaluates `auth.uid()` once per statement.
  - A client subscribes to `chat_catchup` once.
  - Status changes arrive only from people who share a workspace with you, and cause at most one `chat_now` re-read per 2 s.
  - supabase-js never retries a PostgREST request by itself (auth token refresh keeps its own retry).
  - No minute starts more than two of the 5- and 15-minute cron jobs (six 5-minute jobs can't all have their own offset; today :00 starts all ten).
- **AC2:** catch-ups are coalesced.
  - Catch-ups of one module start at least 2 s apart: a burst of focus, visibility, online and realtime rejoin causes one catch-up plus at most one trailing one (and the rejoin's own, after its wait), never one per event. A return alone (focus and visibility) causes exactly one.
  - A rejoin's catch-up starts 2–5 s later (jittered).
  - A hidden tab refreshes once when it becomes visible, not per event.
- **AC3:** one client never has more than 4 REST requests in flight. Writes (`*_op_*` RPCs and non-GET table writes) go before queued reads.
- **AC4:** a read refused with a 4xx is not retried automatically and shows on the sync card. Transient failures retry with exponential backoff, jitter, a 60 s cap and `Retry-After`.
- **AC5:** only one tab per person polls. A hidden tab doesn't poll. Every tab still shows current poll results. Nothing polls or catches up without a signed-in session (on 2026-12-13 about 4,000 requests a day reached the API with the anon key: `chat_now`, `anw_workspace_enabled`, `focus_runs` and others, each answered empty by RLS).
- **AC6:** a Tasks catch-up is **one** request (`sync_pull`) returning exactly the rows and tombstones the per-table reads return, for every person, with paging per lane and the first-load phases kept.
- **AC7:** scheduled work runs from one pg_cron job per minute.
  - Each step runs only on its minute and never overlaps itself.
  - A failing step doesn't stop the others.
  - Reminders still fire in the minute they're due.
  - The 5- and 15-minute steps are spread over different minutes.
- **AC8:** a queued email leaves within about 10 s of being queued. If that kick fails, the minute tick sends it.
- **AC9:** the leader tab's one `client_tick` request a minute replaces `user_op_client_seen`, `chat_now`, `focus_claims`, `anw_workspace_enabled` and the held-notices count. Which device rings and the away emails behave as before.
- **AC10:** the notes facepile and live pulls behave as NR-7 says.
  - A tab sends **one** heartbeat every 20 s for all its open notes.
  - A heartbeat that changes nothing writes only `seen_at` and tells nobody.
  - Compaction still refuses while someone views.
- **AC11:** a teammate's change shows up within 1 s locally, and the prod p95 is measured in DP-10.
  - Live messages carry lane names only, never ids or row content.
  - Clients can't send on these topics.
  - A person removed from a workspace can't join its topic.
- **AC12:** who sees what doesn't change: the RLS matrix stays green, and `sync_pull` and the per-table reads agree.
- **AC13:** after DP-8 no app code subscribes to `postgres_changes`. After DP-10 the `supabase_realtime` publication is empty and `realtime.list_changes` is no longer among prod's top statements.
- **AC14:** schema hygiene.
  - No trigger function lives in an exposed schema.
  - The 7 leading-prefix indexes are gone (DB-PERF-1 rule).
  - Every FK the audit found uncovered has an index.
  - App roles end idle-in-transaction sessions after 60 s.
- **AC15:** prod targets after DP-0..DP-9, measured with the probes in the appendix.
  - Busy-hour REST p95 < 800 ms.
  - No second with more than 10 REST requests from one client.
  - 0 cron `job startup timeout` and 0 PGRST003 per day.
  - Total SQL time per day down ≥ 40 % against the 2026-12-12 baseline.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `apps/app/src/features/email/settings/mirror.test.ts` · "four holders, one read per focus" | AC1 | four screens holding the mirror cause one read when the window gets focus |
| `supabase/tests/email_settings_items_rls.test.sql` | AC1, AC12 | a person reads only their own settings rows; the policy text uses `(select auth.uid())` |
| `apps/app/src/lib/runtime.web.catchup-live.test.ts` · "one subscription, many listeners" | AC1 | chat and the badge counts share one `chat_catchup` subscription |
| `apps/app/src/lib/statuses/live.test.ts` · "filtered and debounced" | AC1 | the statuses channel filters to co-members and re-reads at most once per 2 s |
| `apps/app/src/lib/runtime.web.client.test.ts` · "no automatic retries" | AC1, AC4 | the client is created with retries off |
| `supabase/tests/cron_schedule_offsets.test.sql` | AC1, AC7 | no minute starts more than two 5- or 15-minute jobs (or dispatcher steps) |
| `apps/app/src/lib/sync/conductor/lifecycle.test.ts` | AC2 | one listener per window event however many sources register |
| `apps/app/src/lib/sync/conductor/scheduler.test.ts` | AC2 | a burst of reasons within 2 s runs once (plus one trailing run); rejoin waits 2–5 s; a hidden tab runs once when shown |
| `apps/app/src/lib/sync/conductor/limiter.test.ts` | AC3 | never more than 4 requests in flight; ops jump the read queue |
| `apps/app/src/lib/sync/conductor/retry.test.ts` | AC4 | 4xx isn't retried; 429/5xx/network back off with jitter, honour Retry-After, cap at 60 s |
| `apps/app/src/lib/sync/store.test.ts` · "persistent refusal stops the loop" | AC4 | a 403 on a delta read stops retrying and sets `syncError` |
| `e2e/tests/sync-burst.spec.ts` | AC2, AC3 | a return sends one Tasks catch-up; focus + online + rejoin in one second sends Tasks catch-ups at least 2 s apart (at most 3); never more than 4 requests at once |
| `apps/app/src/lib/sync/conductor/leader.test.ts` | AC5 | three tabs elect one leader; closing it hands over; results reach every tab; no Web Locks → every tab leads |
| `e2e/tests/leader-tab.spec.ts` | AC5 | with two tabs open, only one sends polls; hiding it moves nothing until shown |
| `apps/app/src/lib/sync/conductor/leader.test.ts` · "no session, no polls" | AC5 | signed out (or before sign-in completes), no source runs and no request leaves |
| `supabase/tests/sync_pull.test.sql` | AC6, AC12 | per lane, `sync_pull` returns exactly what the per-table selects return, for owner, member, viewer and outsider; paging and tombstones |
| `supabase/tests/sync_pull_perf.test.sql` | AC6 | a 10k-task world catches up in one call within the 8 s statement timeout, well below it |
| `apps/app/src/lib/sync/store.test.ts` · "delta is one sync_pull" | AC6 | a catch-up makes one runtime call and lands every lane as before |
| `supabase/tests/jobs_dispatch.test.sql` | AC7 | steps run on their minute only; a raising step is recorded and the rest run; a held lock skips the tick; due reminders fire |
| `supabase/tests/email_outbox_kick.test.sql` | AC8 | an insert kicks once per transaction, with no throttle across transactions; no Vault → no call; the tick still drains |
| `supabase/tests/client_tick.test.sql` | AC9 | the tick returns what the five separate calls return, and records the client as seen |
| `apps/app/src/lib/notices/tick.test.ts` | AC9 | one request a minute from the leader feeds notices, statuses, focus, ANW and the held count |
| `supabase/tests/notes_live_batch.test.sql` | AC10 | many notes in one beat; a refused note returns null and is forgotten; an unchanged beat tells nobody; compaction still refuses |
| `apps/app/src/lib/runtime.web.notes-live.test.ts` · "one beat for all notes" | AC10 | three open notes → one RPC per 20 s |
| `supabase/tests/realtime_hints.test.sql` | AC11, AC12 | one message per topic per transaction, lane names only; non-members can't join; nobody can insert |
| `scripts/local/data-plane-hints-probe.ts` | AC11 | on the local Realtime server: a change reaches another session's client and its pull lands within 1 s |
| `apps/app/src/lib/sync/conductor/hints.test.ts` | AC11 | 20 hints in a burst → at most 2 pulls, only of the named lanes |
| `bun run db:matrix --check` and `bun run db:test` | AC12 | visibility unchanged across the suite |
| `scripts/ci/no-postgres-changes.test.ts` | AC13 | `postgres_changes` appears nowhere in `apps/app/src` (after DP-8) |
| `supabase/tests/schema_hygiene.test.sql` | AC14 | no trigger-returning function in `public`; the FK indexes exist; prefix indexes gone; role timeouts set |
| `apps/app/src/lib/migration-lint.test.ts` · "trigger functions live in private" | AC14 | a new migration can't create a trigger function in `public` |
| DP-10 measurement (appendix probes, recorded in *Results*) | AC13, AC15 | prod numbers against the baseline |

## Assumptions & technical decisions

1. **The Conductor is the only way a synced or polled module talks to the server on its own initiative** (`apps/app/src/lib/sync/conductor/`). It is built on the existing kernel (Track C, `data.md:63`), not beside it.
   - Its rules: leading throttle plus one trailing run, a hidden-tab dirty bit, a 2 s + 0–3 s rejoin jitter, one retry policy, and one leader tab for background work.
   - *Rejected:* TanStack Query refetch options (the app doesn't use it, and TS-2 keeps the kernel); per-module fixes (they would drift again, as TasksLink/CalendarLink did).
2. **The limiter sits in the client's fetch wrapper** (`lib/runtime.web.client.ts:30`). It covers `/rest/v1/`, allows 4 requests in flight, and lets ops (`/rpc/*_op_*`, non-GET table writes) go first. Every caller, old and new, is covered with no per-call opt-in.
3. **Retries.** `createClient(..., { db: { retry: false } })` (supabase-js 2.120 has the option); the Conductor's policy is the only retry.
4. **`sync_pull` is an invoker RPC (`SECURITY INVOKER`, `STABLE`), so RLS still decides.**
   - Input: per-lane `since`/`after` cursors computed by the kernel (`deltaSince` with its lookback, `kernel/delta.ts:71`).
   - Output: each lane's rows (same columns as `SYNC_SOURCES`, `runtime.web.tasks.ts:267`), its tombstones, and whether more remain.
   - The kernel keeps every landing and cursor rule. The server only runs the reads in one transaction.
   - *Rejected:* a `SECURITY DEFINER` pull with its own visibility (a second copy of RLS); streaming NDJSON like Macro (PostgREST can't stream, and one bounded JSON per round is enough at our size).
5. **Lane hints, not rows, not ids.** Visibility in Tasks and Chat is per resource (shares, private channels), so even ids on a workspace topic would reveal private activity. A hint says only `{lanes:[…]}` on a private topic.
   - Topics: `ws:<workspace>` (membership checked at join) and `u:<user>` (own only). Clients can't insert on either.
   - The client pulls the named lanes through RLS. This is NR-7's rule (content-free, client pulls) applied to all lanes.
   - Server side: per-statement triggers collect `(topic, lane)` into `private.hint_pending`, and a deferred constraint trigger sends **one** message per topic per transaction at commit. This is NR-7's `note_live_pending` pattern (`20261016120000_notes_live_channel.sql:148-208`).
   - *Rejected:* `realtime.broadcast_changes` with rows (it leaks across shares); per-user recipient resolution (it costs what Postgres Changes costs now); keeping Postgres Changes (34 % of SQL time, p95 530 ms in CV-0 S3-1).
6. **Join-time auth is acceptable for hints.** NR-7 rejected per-note topics because policies are checked only at join, so a removed viewer keeps hearing *content-bearing or forgeable* messages. Hints carry neither, so a removed member hears only "tasks changed" until their next rejoin or token refresh.
7. **Notes-live keeps NR-7's shape** (per-person topic, server-stamped viewers, the `note_live_viewers` table that compaction and the pending sender depend on).
   - It only becomes cheaper: one batched `notes_live_here_many(note_ids, session)` per tab per 20 s, and a fast path that only updates `seen_at` when nothing changed.
   - *Rejected:* Realtime Presence on per-note topics (NR-7's forgery and revocation findings, and compaction needs the table).
8. **`client_tick` composes the existing RPCs** server-side (each keeps its own auth check). The 60 s cadence stays, because `user_clients.last_seen_at` drives which device rings (3-minute window) and away emails (1-hour window).
9. **One dispatcher: `CALL private.jobs__dispatch()` every minute, configured by `private.job_steps`.**
   - Each step has a name, SQL, period, minute offset, timeout and last outcome.
   - Single-flight through `pg_try_advisory_lock`.
   - Each step runs in its own exception block, with a COMMIT between steps. `chat__send_scheduled_run` already runs under `CALL`, so this has a precedent.
   - Daily purges stay separate jobs. `stripe-sync-worker` belongs to the Stripe Sync integration (not in our migrations), so we don't touch it.
   - *Rejected:* an Edge Function scheduler (a new moving part with no gain); event-driven everything (reminders and roll-over are time-based; D12-1 keeps the minute job).
10. **The email outbox gets an event kick.** An AFTER INSERT statement trigger calls `email_outbox__kick()` once per transaction, for rows due now. The tick stays as the net.
    - *Rejected (2026-12-13, DP-4 review):* at most once per 5 s through a one-row `private.kick_state`. An email from another transaction inside the window missed a worker run that had already drained the queue and waited for the tick (up to a minute), breaking AC8. A kick that finds a run going costs little: the worker exits when nothing is due.
11. **Hygiene follows DB-PERF-1** (`data.md:21`): drop only leading-prefix duplicates after a reader check, never an index that is the only one covering an FK, and never because an index is "unused".
    - Trigger functions move to the non-exposed `private` schema. `ALTER FUNCTION … SET SCHEMA` keeps triggers bound by OID, and `private` already exists and isn't in `[api] schemas` (`supabase/config.toml:13`).
12. **Migrations ship before the client that needs them.** The release's `supabase` job runs before `web` (`docs/release.md:27`); prod writes happen only through `/release`, with a person's approval (rule 11).
    - Old RPCs and the publication stay for old desktop builds until DP-10.
13. **Compute size is out of this spec.** Moving up one tier as a stopgap is the founders' cost call.

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| DP-0 | Stop the duplicates | email mirror shared + policy initplan; one chat_catchup subscription; statuses filtered and debounced; supabase-js retries off; 5/15-min cron jobs spread | AC1 | — |
| DP-1 | Conductor core | lifecycle source, scheduler, REST limiter, retry policy; Tasks, Calendar and Chat moved onto it | AC2, AC3, AC4 | DP-0 |
| DP-2 | Leader tab and polls | leader election + result sharing; every poll registered with the Conductor; hidden and follower tabs don't poll | AC5 | DP-1 |
| DP-3 | sync_pull | invoker RPC with lanes; Tasks store catch-up and first load through it; parity and perf tests | AC6, AC12 | DP-1 |
| DP-4 | Jobs dispatcher | `private.job_steps` + `jobs__dispatch`; one cron job; email outbox kick | AC7, AC8 | DP-0 |
| DP-5 | client_tick and notes-live batching | `client_tick` RPC + leader wiring; `notes_live_here_many` with fast path | AC9, AC10 | DP-2 |
| DP-6 | Lane hints: server and Tasks | private topics + policies; hint_pending + deferred sender; Tasks-family triggers; client hint bus → sync_pull; Tasks off postgres_changes | AC11, AC12 | DP-1, DP-3 |
| DP-7 | Lane hints: Chat and notices | chat and notice lanes; chat realtime and notice-deliveries off postgres_changes | AC11, AC12 | DP-6 |
| DP-8 | Lane hints: the rest | calendar, focus, statuses, ANW, emoji, access lanes; last postgres_changes code removed | AC11, AC13 | DP-7 |
| DP-9 | Schema hygiene | trigger functions → private; prefix indexes; FK indexes; idle-in-transaction timeout; lint rule | AC14 | DP-4 |
| DP-10 | Retire Postgres Changes and measure | publication emptied after old builds age out; prod probes; *Results* written | AC13, AC15 | DP-5, DP-8, DP-9 |

## Block briefs

### DP-0 · Stop the duplicates

- **Goal:** the five duplications the audit found are gone without any architecture change, and the 5/15-minute cron jobs are spread over different minutes.
- **Acceptance criteria:** **AC1:**
  - The email settings mirror reads once per window focus however many screens hold it.
  - Its read policy evaluates `auth.uid()` once per statement.
  - A client subscribes to `chat_catchup` once.
  - Status changes arrive only from people who share a workspace with you, with at most one `chat_now` re-read per 2 s.
  - supabase-js never retries by itself.
  - No minute starts more than two of the 5- and 15-minute cron jobs (six 5-minute jobs can't all have their own offset; today :00 starts all ten).
- **Tests:** `features/email/settings/mirror.test.ts`, `supabase/tests/email_settings_items_rls.test.sql`, `lib/runtime.web.catchup-live.test.ts`, `lib/statuses/live.test.ts`, `lib/runtime.web.client.test.ts`, `supabase/tests/cron_schedule_offsets.test.sql`.
- **Start here:**
  - **Mirror:** `apps/app/src/features/email/settings/mirror.ts:172` (start, focus listener at :190). Its 4 starters are `features/email/engine/mail-engine-provider.tsx:153`, `features/email/hooks/use-mail-page-wiring.tsx:180`, `features/settings/mail/mail-section.tsx:52` and `features/settings/mail/v4/section-v4.tsx:76`. Make the mirror refcounted per user, with one listener.
  - **Policy:** `email_settings_items_select_own` (the only advisor RLS warning). A new migration `ALTER POLICY`s it to `(select auth.uid())` and restates grants.
  - **Catchup:** `components/app/notice-deliveries.tsx:341` and the catchup binding in `features/chat/realtime.ts:177`. Move them to one refcounted feed in `lib/runtime.web.catchup-live.ts` (lib may not import features).
  - **Statuses:** `lib/statuses/live.ts:19-21` gets the filter `user_id=in.(co-members)`, staying unfiltered above 100 ids. Debounce the re-read in `lib/statuses/store.ts:111-124`.
  - **Retries:** `lib/runtime.web.client.ts:25-30` gets `db: { retry: false }`.
  - **Cron:** a migration moves each job with `cron.alter_job` (keeps its command; `cron.schedule` from a role that doesn't own a job adds a second one, since pg_cron keys jobs by name and owner).
    - 5-min jobs (email-outbox-health, chat-waiting-emails, user-statuses-expire, focus-release-stale-holds, anw-questions-due, calendar-server-sync) take offsets 0–4, so at most two share a minute.
    - 15-min jobs (tasks-roll-over, tasks-session-mirror, tasks-team-check-backs, slot-offers-expire) each share a minute with one 5-minute job at most (offsets 0–4 already fill every minute).
- **Decisions:**
  - DB-PERF-1 (`docs/decisions/data.md:21`)
  - TV-D5 (`tasks.md:3796`)
  - D12-1 (`tasks.md:1987`)
- **Traps:**
  - List open-PR migrations before picking a stamp.
  - Redefine from prod's live body (`.claude/rules/supabase-sql.md`).
  - Never touch `stripe-sync-worker`; it isn't ours.
  - Realtime filters take one column.
  - Apply locally with `psql …54322 -1 -f`; never reset the shared stack.
- **Not in this block:** the Conductor (DP-1), merging cron jobs (DP-4).

### DP-1 · Conductor core

- **Goal:** `apps/app/src/lib/sync/conductor/` exists and is the single place deciding when Tasks, Calendar and Chat catch up, with one lifecycle source, one scheduler, a 4-slot REST limiter and one retry policy.
- **Acceptance criteria:**
  - **AC2:** a module's catch-ups start at least 2 s apart, so a burst of focus, visibility, online and rejoin never reads once per event; a rejoin's catch-up starts 2–5 s later; a hidden tab refreshes once when shown.
  - **AC3:** never more than 4 REST requests in flight, and ops go first.
  - **AC4:** a 4xx isn't retried and shows on the sync card; transient errors back off with jitter, a 60 s cap and `Retry-After`.
- **Tests:** `conductor/lifecycle.test.ts`, `scheduler.test.ts`, `limiter.test.ts`, `retry.test.ts`, `lib/sync/store.test.ts` ("persistent refusal stops the loop"), `e2e/tests/sync-burst.spec.ts`.
- **Start here:**
  - **Listeners to replace:** `features/tasks/realtime.ts:153-157,176-178`, `lib/runtime.web.calendar.ts:225-229` and `features/chat/store/store.ts:632-637`. TasksLink and CalendarLink are near-copies.
  - **Throttle and queue:** `lib/sync/store.ts:800-844` (`throttleMs` at :360, `requestSync` at :1486/:1508).
  - **Retry:** `store.ts:902-927,1683`; `Backoff` at `kernel/outbox.ts:211` (add jitter).
  - **Limiter:** wrap `readOnlyFetch` at `lib/runtime.web.client.ts:30`.
  - **Sync card:** `components/app/live-capsules.tsx:353`.
  - **Pattern to follow:** leading throttle with one trailing run, a dirty bit while hidden, rejoin jitter (Macro's `visible-refresh.ts`, described in *Assumptions* 1).
- **Decisions:**
  - Track C (`data.md:63`)
  - TS-2 order subscribe → seed → delta → flush (`data.md:56`)
  - TV-D5 refetch rules and in-flight hold (`tasks.md:3796`)
  - `lint:boundaries` (`data.md:73`)
- **Traps:**
  - A null session is not a sign-out (`kernel/registry.ts:11-15`).
  - Realtime may drop changes while SUBSCRIBED, so keep chat's gap-fill until DP-2 owns it.
  - The limiter must never hold a write behind reads.
  - Keep the TV-D5 "discard a read that raced an own op" rule.
- **Not in this block:** other polls and the leader tab (DP-2), `sync_pull` (DP-3), hints (DP-6).

### DP-2 · Leader tab and polls

- **Goal:** one tab per person runs background polls and shares the results; every remaining poll is registered with the Conductor; hidden and follower tabs send nothing on a timer.
- **Acceptance criteria:** **AC5:** only one tab per person polls; a hidden tab doesn't poll; every tab still shows current poll results; nothing polls or catches up without a signed-in session (the leader runs only with one, and a sign-out stops every source).
- **Tests:** `conductor/leader.test.ts`, `e2e/tests/leader-tab.spec.ts`.
- **Start here:**
  - **Leader:** `navigator.locks` (precedent `lib/uploads/queue.ts`) plus a BroadcastChannel (precedent `lib/notices/chat-prefs.ts`). Without Web Locks every tab leads.
  - **Polls to register:**
    - client seen: `components/app/notice-deliveries.tsx:174-189`
    - held count: `lib/notices/held.ts:36`
    - statuses: `lib/statuses/store.ts:111-124`
    - focus claims: `features/focus/claims.ts:141`
    - focus run poll: `features/focus/run.ts:56-61,872-874`
    - ANW: `features/anw/use-anw.ts:58`
    - notes list: `features/notes/hooks/use-notes-module.ts:157-165`
    - flags: `lib/flags.ts:177`
    - email mirror focus: `features/email/settings/mirror.ts:190`
    - attachment re-sign: `features/attachments/hooks/use-attachments.ts:216`
    - home layout: `features/dashboard/hooks/use-dashboard-layout.ts:77`
    - chat gap-fill: `features/chat/store/store.ts:198-205` becomes the Conductor's 5-minute safety catch-up.
  - The ~35 focus, visibility and online listeners found by recon go through the lifecycle source.
- **Decisions:**
  - Track C (`data.md:63`)
  - C2-21 and CV6b-6: one device rings (`chat.md:1495`, `:778`)
- **Traps:**
  - The app badge (`lib/notices/app-badge.ts`) must stay live in hidden tabs; it follows realtime, not polls.
  - The desktop has one webview per window, and Web Locks are per origin.
  - Per-tab state (notes-live sessions, upload claims) is not leader work.
- **Not in this block:** `client_tick` merging the polls (DP-5).

### DP-3 · sync_pull

- **Goal:** a Tasks catch-up or first-load phase is one invoker RPC returning every lane, with RLS deciding as before.
- **Acceptance criteria:**
  - **AC6:** a Tasks catch-up is one request returning exactly the rows and tombstones the per-table reads return, for every person, with paging per lane and the first-load phases kept.
  - **AC12:** visibility unchanged.
- **Tests:** `supabase/tests/sync_pull.test.sql` (parity per lane for owner, member, viewer and outsider), `supabase/tests/sync_pull_perf.test.sql` (10k tasks), `lib/sync/store.test.ts` ("delta is one sync_pull").
- **Start here:**
  - **Lanes and selects:** `SYNC_SOURCES` at `apps/app/src/lib/runtime.web.tasks.ts:267-433`.
  - **Delta read:** `runtime.web.tasks.ts:555-590`; tombstones at `:630-650`.
  - **Paging:** `lib/paged-select.ts:22-71` (`PGRST_MAX_ROWS`, `READ_CAPS`).
  - **Store:** `lib/sync/store.ts:252-284` (tables and phases), `:1001` and `:1032` (first load), `:1069-1090` (`readChanges`), `DELTA_ROUNDS` at `:312`.
  - **Cursors:** `kernel/delta.ts:71` (`deltaSince`); the server is passed the cursors and computes none.
  - **RLS helpers:** the `rls__*` sets (`specs/rls-set-based.md`).
- **Decisions:**
  - TS-2 (`data.md:56`)
  - Track C (`data.md:63`)
  - runtime guardrails: no missing-function fallbacks (`data.md:73`); ship the migration first (`docs/release.md:27`)
- **Traps:**
  - Use `SECURITY INVOKER` and `STABLE`, granted to authenticated.
  - Keep the whole-read lanes whole.
  - Cap rows per lane and per call under the 8 s `authenticated` statement timeout.
  - Timestamps stay text (`kernel/stamps.ts:4`).
  - Regenerate types with `bun run db:types:local`.
- **Not in this block:** chat lanes, and hint-driven pulls (DP-6).

### DP-4 · Jobs dispatcher

- **Goal:** one pg_cron job, `jobs-tick`, calls `private.jobs__dispatch()` every minute and runs the due steps from `private.job_steps`; an email insert kicks the worker within seconds.
- **Acceptance criteria:**
  - **AC7:** each step runs on its minute only and never overlaps; a failing step doesn't stop the others; reminders fire in their minute; 5- and 15-minute steps sit on different minutes.
  - **AC8:** a queued email leaves within about 10 s, and the tick catches a failed kick.
- **Tests:** `supabase/tests/jobs_dispatch.test.sql`, `supabase/tests/email_outbox_kick.test.sql`, `supabase/tests/cron_schedule_offsets.test.sql` (updated).
- **Start here:**
  - **Steps to move in** (jobs listed in *Scheduling* below). Find each job's current schedule line with `rg -n "cron.schedule" supabase/migrations`. For example, tasks-reminders is at `20261013110000_notifications_v3.sql:1065` and chat-send-scheduled at `20261208205000_chat_scheduled_send.sql:771`.
  - **Due indexes that already exist:** `task_reminders_due`, `chat_scheduled_messages_due_idx`, `email_outbox_queued_idx`, `anw_questions_due`, `slot_offers_open_idx`, `chat_catchup_later_idx`, `user_statuses_clear_at_idx`, `anw_leases_live_expiry`.
  - **Kick:** `email_outbox__kick()` (pg_net, Vault-guarded).
  - **Precedent for transaction control under `CALL`:** `chat_scheduled_send.sql:774`.
- **Scheduling:**
  - Every minute: tasks-reminders (+ `notice_deliveries__kick`), chat-blank-deleted, chat-fire-later, email-outbox-worker, anw-leases-reap, anw-cloud-wake, anw-handsoff-wake, chat-send-scheduled.
  - Every 5 minutes: email-outbox-health, chat-waiting-emails, user-statuses-expire, focus-release-stale-holds, anw-questions-due, calendar-server-sync.
  - Every 15 minutes: tasks-roll-over (120 s timeout), tasks-session-mirror (60 s), tasks-team-check-backs, slot-offers-expire.
  - Hourly: chat-purge-deleted, chat-purge-scheduled, email-trial-ending.
  - The daily purges and `stripe-sync-worker` stay as they are.
  - Each moved job is unscheduled by name in the same migration.
- **Decisions:**
  - D12-1: one minute job for reminders (`tasks.md:1987`)
  - booking-live-availability (`calendar.md:5`)
  - TX-3: secrets only in Vault (`product.md:30`)
- **Traps:**
  - A migration is one transaction.
  - pg_cron runs as postgres.
  - Keep each step's statement timeout.
  - The local stack must never call deployed functions.
  - Test the nested `CALL` + COMMIT path.
  - Record outcomes in `job_steps` without growing a table per run.
- **Not in this block:** removing the old functions; they stay callable.

### DP-5 · client_tick and notes-live batching

- **Goal:** the leader tab sends one `client_tick` a minute instead of five polls, and each tab sends one notes heartbeat per 20 s for all its open notes, cheaply when nothing changed.
- **Acceptance criteria:**
  - **AC9:** one request a minute replaces client_seen, chat_now, focus_claims, anw_workspace_enabled and the held count; which device rings and the away emails are unchanged.
  - **AC10:** the facepile and live pulls behave as NR-7 says; one beat per tab per 20 s; an unchanged beat writes only `seen_at` and tells nobody; compaction still refuses while someone views.
- **Tests:** `supabase/tests/client_tick.test.sql`, `lib/notices/tick.test.ts`, `supabase/tests/notes_live_batch.test.sql`, `lib/runtime.web.notes-live.test.ts`.
- **Start here:**
  - `user_op_client_seen` (prod body: upsert plus a keep-20 delete; run that delete only on insert).
  - `notes_live_here` (`20261016120000_notes_live_channel.sql:~90-135`; viewers are computed twice per beat today).
  - The client beat: `lib/runtime.web.notes-live.ts:28,101-133`.
  - Tick consumers registered in DP-2.
  - Old RPCs stay for old builds.
- **Decisions:**
  - NR-7 (`notes.md:144`)
  - C2-21 and CV6b-6 (`chat.md:1495`, `:778`)
  - *Assumptions* 7–8
- **Traps:**
  - `notes_live_here` returns NULL on refusal, never an error (an error would undo the forgetting).
  - Keep at most 5 tabs per person per note.
  - Grants by name.
  - Rebuild from prod bodies.
- **Not in this block:** removing the old RPCs (after DP-10).

### DP-6 · Lane hints: server and Tasks

- **Goal:**
  - Private topics `ws:<id>` and `u:<id>` exist, and Tasks-family writes send one lane-only message per topic per transaction.
  - The client's hint bus marks lanes dirty and pulls them with `sync_pull`.
  - Tasks no longer uses `postgres_changes`.
- **Acceptance criteria:**
  - **AC11:** a teammate's change shows within 1 s locally; messages carry lane names only; clients can't send; a removed member can't join.
  - **AC12:** visibility unchanged.
- **Tests:** `supabase/tests/realtime_hints.test.sql`, `scripts/local/data-plane-hints-probe.ts`, `lib/sync/conductor/hints.test.ts`.
- **Start here:**
  - **Pattern to copy:** `20261016120000_notes_live_channel.sql:148-208` (pending table plus a deferred constraint trigger that sends at commit, owned by postgres, checked at :239-248).
  - **Existing policies:** `chat_privacy_rules.sql:99-100`, `notes_live_channel.sql:223`.
  - **Tasks channels to remove:** `features/tasks/realtime.ts:101-150` (bindings in `features/tasks/live.ts:64-79`).
  - **Probe precedent:** `scripts/local/notes-realtime-probe.ts`.
- **Shape:**
  - Statement-level triggers, one per event (transition tables allow one event per trigger), insert `('ws:'||workspace_id, lane)` into `private.hint_pending`.
  - At commit the sender does `realtime.send({lanes}, 'changed', topic, true)` and deletes the pending rows.
  - Read policy: `u:` is own only; `ws:` requires workspace membership. No insert policy.
- **Decisions:**
  - NR-7 (`notes.md:144`)
  - TV-D5 (`tasks.md:3796`)
  - CV-0 S3-1 (`chat.md:1254`)
  - RLS-1..4 (`permissions.md:17`)
  - *Assumptions* 5–6
- **Traps:**
  - Policies are checked only at join; write them as `(select realtime.topic())`.
  - `SUBSCRIBED` doesn't mean live (`.claude/rules/supabase-tests.md:19`).
  - Keep the publication: old builds still use it.
- **Not in this block:** chat and notices (DP-7).

### DP-7 · Lane hints: Chat and notices

- **Goal:** chat (messages, channels, emoji on `ws:`; members and catchup on `u:`) and `notice_deliveries` (on `u:`) arrive as lane hints followed by pulls. Chat's realtime and the app-wide notice channels stop using `postgres_changes`.
- **Acceptance criteria:**
  - **AC11** as in DP-6, plus chat delivery locally within S3-1's 500 ms bar.
  - **AC12:** visibility unchanged.
- **Tests:** `realtime_hints.test.sql` (chat and notice lanes), the hints probe (a chat message reaches another member, and a non-member of a private channel learns nothing beyond the lane name), and the chat store tests.
- **Start here:**
  - `features/chat/realtime.ts:100-206`
  - the chat store delta and gap-fill (`features/chat/store/store.ts:198-205,885-938`)
  - `components/app/notice-deliveries.tsx:301,341`
  - the DP-0 catchup feed
  - typing and presence stay as they are (`chat/store/typing.ts:78`, `presence.ts:117`)
- **Decisions:**
  - CV-0 S3-1/S3-2 (`chat.md:1254-1263`): rows move to Broadcast from the database, and the merge is transport-agnostic.
  - C2-21 and CV6b-6
  - `.claude/rules/supabase-chat-sql.md` (`chat__readable_channel_ids`)
- **Traps:**
  - The OS notification (desktop) and the toast need the notice row, so pull it on hint.
  - The badge must update in hidden tabs.
- **Not in this block:** the rest (DP-8).

### DP-8 · Lane hints: the rest

- **Goal:** calendar_events, focus_runs, user_statuses (sent to each of the person's workspaces), the ANW tables, delegated_identities and access_changes arrive as hints. No `postgres_changes` remains in app code.
- **Acceptance criteria:**
  - **AC11** as in DP-6.
  - **AC13** (code half): no app code subscribes to `postgres_changes`.
- **Tests:** `realtime_hints.test.sql` (these lanes), `scripts/ci/no-postgres-changes.test.ts`.
- **Start here:**
  - `lib/runtime.web.calendar.ts:207`
  - `features/focus/run-realtime.ts:19`
  - `lib/statuses/live.ts:19`
  - `lib/runtime.web.anw.ts:402,503` (check whether these are postgres_changes or broadcast)
  - `features/tasks/realtime.ts:136` (access feed)
  - `chat/emoji/store.ts:50`
- **Decisions:**
  - booking-live-availability (`calendar.md:5`)
  - *Assumptions* 5
- **Traps:**
  - A channel naming an unpublished table kills the whole channel; that stops mattering once nothing uses postgres_changes, but mixed states will occur during the move.
- **Not in this block:** emptying the publication (DP-10).

### DP-9 · Schema hygiene

- **Goal:**
  - Trigger functions live in the non-exposed `private` schema, so PostgREST's schema cache shrinks and reloads faster.
  - The 7 leading-prefix indexes are dropped.
  - The uncovered FKs get indexes.
  - App roles end idle-in-transaction sessions after 60 s.
  - A lint rule keeps new trigger functions out of `public`.
- **Acceptance criteria:** **AC14:** no trigger function in an exposed schema; the 7 prefix indexes are gone (DB-PERF-1 rule); every uncovered FK is indexed; the role timeout is set.
- **Tests:** `supabase/tests/schema_hygiene.test.sql`, `apps/app/src/lib/migration-lint.test.ts` (new rule).
- **Start here:**
  - **Prefix indexes:**
    - `idx_workspace_members_workspace_id`
    - `buckets_workspace_id_idx`
    - `tasks_workspace_id_idx`
    - `tag_links_workspace_id_idx`
    - `task_relations_workspace_id_idx`
    - `chat_messages_workspace_id_idx`
    - `resource_grants_resource_idx`
  - **Uncovered FKs:**
    - notes (workspace_id, parent_id)
    - note_updates, note_favorites and note_bodies (workspace_id, note_id)
    - search_recents.workspace_id
    - slot_offers.workspace_id
    - anw_questions (workspace_id, asked_by, answered_by)
    - anw_wakes (message_id, thread_root_id)
    - anw_runs (progress_message_id, thread_root_id)
    - anw_workspace_state.paused_all_by
  - **Trigger functions:** 159 in `public` on prod (`prorettype = 'trigger'`); move with `ALTER FUNCTION … SET SCHEMA private` after asserting no SQL body calls them by name.
  - The migration lint lives at `apps/app/src/lib/migration-lint.test.ts`.
- **Decisions:**
  - DB-PERF-1 (`data.md:21`)
  - *Assumptions* 11
- **Traps:**
  - No CONCURRENTLY (one transaction); use `lock_timeout`.
  - Check every reader before dropping an index.
  - Never drop the only index covering an FK.
  - A later `CREATE OR REPLACE FUNCTION public.<moved>` would make a second copy, which is what the lint rule prevents.
  - `private` must stay out of `[api] schemas`.
- **Not in this block:** the legacy dual-write triggers on tasks (follow-up).

### DP-10 · Retire Postgres Changes and measure

- **Goal:** once no shipped client subscribes to Postgres Changes, the `supabase_realtime` publication is emptied. Prod is measured against the 2026-12-12 baseline, and *Results* plus the decision are updated.
- **Acceptance criteria:**
  - **AC13:** the publication is empty and `list_changes` is gone from the top statements.
  - **AC15:** busy-hour REST p95 < 800 ms; no second with more than 10 REST requests from one client; 0 cron startup timeouts and 0 PGRST003 per day; SQL time per day down ≥ 40 %.
- **Tests:** the appendix probes, run through the Supabase MCP (read-only) and recorded in *Results*.
- **Start here:**
  - The precondition is that `realtime.subscription` has no rows for 7 days (old desktop builds updated).
  - Then a migration does `ALTER PUBLICATION supabase_realtime DROP TABLE …` for every table.
  - Old RPCs (`notes_live_here`, `user_op_client_seen`) can go in the same release.
- **Decisions:** the 2026-12-12 DP entry (`data.md`, top).
- **Traps:**
  - Prod writes only through `/release` with approval (rule 11).
  - Never MCP `apply_migration`.
  - Measure at comparable traffic hours.
- **Not in this block:** a compute change (the founders' call).

## Out of scope

- **Compute size.** Moving up one tier is the founders' cost decision.
- **Contracting the legacy dual-write triggers on tasks** (`tasks_queue_legacy`, `tasks_time_legacy*`, `tasks__session_legacy`). They need proof that no shipped client or MCP path writes the legacy columns; that is a follow-up spec.
- **Moving Notes documents or Chat windows into synced collections** (Track C rejected it).
- **Pruning "unused" indexes** (DB-PERF-1 forbids it).
- **Macro's infrastructure** (Kafka, SQS, DynamoDB, a gateway).
- **UI changes** beyond the existing sync card showing a persistent refusal.

## Appendix: measurement probes (baseline 2026-12-12)

Run read-only through the Supabase MCP. The baseline was taken from 14:00 to 20:30 UTC.

| Measure | Baseline |
|---|---|
| REST p50 | 135 ms |
| REST p95 | 21.4 s |
| Seconds/day with ≥ 20 REST requests from one user | 275 |
| Seconds/day with ≥ 40 REST requests from one user | 117 |
| SQL time since 2026-10-22, by role (s) | supabase_admin 34,453; authenticated 28,926; postgres 18,678; service_role 6,478 |
| `realtime.list_changes` | 30,300 s |
| cron runs/day | about 15 k |
| `job startup timeout` waves on 2026-12-12 | 5 |

- **Edge p95** (logs, `edge_logs`): `quantile(0.95)(toFloat64OrZero(log_attributes['response.origin_time']))` over `request.path like '/rest/v1/%'`.
- **Storms:** count of seconds per `request.sb.auth_user` with ≥ 20 and ≥ 40 REST requests.
- **SQL time by role:** `pg_stat_statements` grouped by `rolname` (baseline above).
- **Top statements:** `pg_stat_statements` ordered by `total_exec_time` (baseline: `realtime.list_changes` 30,300 s).
- **Cron:** `cron.job_run_details` failures by `return_message` over 24 h, plus runs per day (baseline above).
- **PostgREST errors:** `postgrest_logs` messages with PGRST002 and PGRST003.

## Results

(Filled by DP-10.)

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are all filled and unambiguous.
- [x] **Every acceptance criterion has at least one test** in *Tests that prove them*, with its plain-English note.
- [x] **Open questions is empty.** Technical unknowns are researched and recorded under *Assumptions & technical decisions*.
- [x] **Data model is named and Supabase-first.**
  - New: `private.job_steps`, `private.hint_pending`.
  - New RPCs: `sync_pull`, `client_tick`, `notes_live_here_many`.
  - New realtime.messages policies for `ws:`/`u:` topics, and a cron re-plan.
  - None of it holds user content, so there is no delete-account change; `hint_pending` is transient.
- [x] For a **module feature**: n/a. This is infrastructure; no spine, MCP or widget changes.
- [x] **Execution blocks** are decomposed, sequenced, and each is context-sized and self-contained.
- [x] **Every block has a brief** of at most 3 KB that stands alone.
- [x] **Design constraints acknowledged:** no UI beyond the existing sync card.
- [x] **Manual-test surfaces identified:**
  - two tabs (leader), focus/online bursts (network panel)
  - a teammate edit in a second browser
  - a chat message between two accounts
  - the notes facepile
  - a reminder firing
  - an invite email

## Open questions

- [ ] (none)
