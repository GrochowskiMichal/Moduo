-- DP-4 · the jobs dispatcher (specs/data-plane.md AC7, decision 9).
-- One pg_cron job, jobs-tick, CALLs private.jobs__dispatch() every minute; the
-- dispatcher runs the steps in private.job_steps whose minute it is, each in its
-- own exception block, and records each step's last outcome on its row.
--
-- The harness is one transaction, so the dispatcher runs here with
-- p_commit => false (no COMMIT between steps) and p_only (just the named steps,
-- so the shared stack's other work stays out of it). The COMMIT path itself
-- (pg_cron's top-level CALL, and the nested CALL of chat__send_scheduled_run) is
-- pinned by shape below and checked live by hand (the PR's Test this).

-- ── Shape: one cron job, the steps it replaced, grants ─────────────────────
SELECT test.ok((SELECT count(*) FROM cron.job
                WHERE jobname = 'jobs-tick' AND schedule = '* * * * *'
                  AND command = 'CALL private.jobs__dispatch()') = 1,
  'one pg_cron job, jobs-tick, CALLs the dispatcher alone every minute');

SELECT test.ok(NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname IN ('tasks-reminders', 'chat-blank-deleted', 'chat-fire-later', 'email-outbox-worker', 'anw-leases-reap', 'anw-cloud-wake', 'anw-handsoff-wake', 'chat-send-scheduled', 'email-outbox-health', 'chat-waiting-emails', 'user-statuses-expire', 'focus-release-stale-holds', 'anw-questions-due', 'calendar-server-sync', 'tasks-roll-over', 'tasks-session-mirror', 'tasks-team-check-backs', 'slot-offers-expire', 'chat-purge-deleted', 'chat-purge-scheduled', 'email-trial-ending')),
  'every job moved into the dispatcher is unscheduled',
  (SELECT string_agg(jobname, ', ') FROM cron.job WHERE jobname IN ('tasks-reminders', 'chat-blank-deleted', 'chat-fire-later', 'email-outbox-worker', 'anw-leases-reap', 'anw-cloud-wake', 'anw-handsoff-wake', 'chat-send-scheduled', 'email-outbox-health', 'chat-waiting-emails', 'user-statuses-expire', 'focus-release-stale-holds', 'anw-questions-due', 'calendar-server-sync', 'tasks-roll-over', 'tasks-session-mirror', 'tasks-team-check-backs', 'slot-offers-expire', 'chat-purge-deleted', 'chat-purge-scheduled', 'email-trial-ending')));

SELECT test.ok((SELECT count(*) FROM cron.job
                WHERE jobname IN ('email-outbox-purge', 'notice-deliveries-purge', 'user-clients-purge',
                                  'purge-deleted')) = 4,
  'the daily purges stay cron jobs of their own');

CREATE TEMP TABLE dp4_expected (name text, period_min integer, offset_min integer, fn text, timeout_s integer) ON COMMIT DROP;
INSERT INTO dp4_expected VALUES
  ('tasks-reminders',           1,    0,    'public.tasks__fire_reminders(',          50),
  ('chat-blank-deleted',        1,    0,    'public.chat__blank_deleted(',            50),
  ('chat-fire-later',           1,    0,    'public.chat__fire_later(',               50),
  ('email-outbox-worker',       1,    0,    'public.email_outbox__tick(',             50),
  ('anw-leases-reap',           1,    0,    'public.anw__leases_reap(',               50),
  ('anw-cloud-wake',            1,    0,    'public.anw__cloud_tick(',                50),
  ('anw-handsoff-wake',         1,    0,    'public.anw__schedule_wakes(',            50),
  ('chat-send-scheduled',       1,    0,    'public.chat__send_scheduled_run(',       50),
  ('email-outbox-health',       5,    NULL, 'public.email_outbox__health(',           50),
  ('chat-waiting-emails',       5,    NULL, 'public.chat__queue_waiting_emails(',     50),
  ('user-statuses-expire',      5,    NULL, 'public.user_statuses__expire(',          50),
  ('focus-release-stale-holds', 5,    NULL, 'public.focus_runs__release_stale(',      50),
  ('anw-questions-due',         5,    NULL, 'public.anw__questions_due(',             50),
  ('calendar-server-sync',      5,    NULL, 'public.calendar_sync__kick(',            50),
  ('tasks-roll-over',           15,   NULL, 'public.tasks__roll_over(',               120),
  ('tasks-session-mirror',      15,   NULL, 'public.tasks__session_mirror_refresh(',  60),
  ('tasks-team-check-backs',    15,   NULL, 'public.tasks__team_check_backs(',        50),
  ('slot-offers-expire',        15,   NULL, 'public.slot_offers_expire(',             50),
  ('chat-purge-deleted',        60,   17,   'public.chat__purge_deleted(',            50),
  ('chat-purge-scheduled',      60,   29,   'public.chat__purge_scheduled(',          50),
  ('email-trial-ending',        60,   41,   'public.email__trial_ending_sweep(',      50);

SELECT test.ok((SELECT count(*) FROM dp4_expected e JOIN private.job_steps s USING (name)
                WHERE s.period_min = e.period_min
                  AND (e.offset_min IS NULL OR s.offset_min = e.offset_min)
                  AND strpos(s.sql, e.fn) > 0
                  AND s.timeout_s = e.timeout_s) = 21,
  'each moved job is a step with its cadence, its minute, its call and its old time limit',
  (SELECT string_agg(e.name, ', ') FROM dp4_expected e LEFT JOIN private.job_steps s USING (name)
   WHERE s.name IS NULL OR s.period_min <> e.period_min
      OR (e.offset_min IS NOT NULL AND s.offset_min <> e.offset_min)
      OR strpos(s.sql, e.fn) = 0 OR s.timeout_s IS DISTINCT FROM e.timeout_s));

SELECT test.ok(strpos((SELECT sql FROM private.job_steps WHERE name = 'tasks-reminders'),
                      'public.notice_deliveries__kick()') > 0,
  'the reminder step still kicks the push sender after it');

SELECT test.ok((SELECT name FROM private.job_steps ORDER BY position, name LIMIT 1) = 'tasks-reminders',
  'reminders run first in every tick (D12-1: they fire in their minute)');

SELECT test.ok(EXISTS (SELECT 1 FROM pg_proc
                       WHERE oid = 'private.jobs__dispatch(timestamptz, boolean, text[])'::regprocedure
                         AND prokind = 'p' AND NOT prosecdef AND proconfig IS NULL),
  'the dispatcher is a procedure with no SET clause and no SECURITY DEFINER (both forbid COMMIT)');

SELECT test.ok(strpos(pg_get_functiondef('private.jobs__dispatch(timestamptz, boolean, text[])'::regprocedure),
                      'CALL public.chat__send_scheduled_run(') > 0,
  'the scheduled-send step is a static nested CALL (a dynamic EXECUTE ''CALL …'' could not commit)');

SELECT test.ok(strpos(pg_get_functiondef('private.jobs__dispatch(timestamptz, boolean, text[])'::regprocedure),
                      'transaction_timeout') > 0,
  'under pg_cron each step''s limit bounds its transaction (statement_timeout can''t, inside a CALL)');

SELECT test.ok(strpos(pg_get_functiondef('private.jobs__try_lock()'::regprocedure), 'pg_try_advisory_lock(') > 0,
  'single flight: a session advisory lock, held across the COMMITs between steps');

SELECT test.ok(NOT has_function_privilege('authenticated', 'private.jobs__dispatch(timestamptz, boolean, text[])', 'EXECUTE')
           AND NOT has_function_privilege('anon', 'private.jobs__dispatch(timestamptz, boolean, text[])', 'EXECUTE')
           AND NOT has_function_privilege('authenticated', 'private.jobs__try_lock()', 'EXECUTE')
           AND NOT has_table_privilege('authenticated', 'private.job_steps', 'SELECT')
           AND NOT has_table_privilege('anon', 'private.job_steps', 'SELECT')
           AND NOT has_table_privilege('authenticated', 'private.job_steps', 'UPDATE'),
  'grants: the dispatcher, its lock and its steps are server-only');

-- ── Steps run on their minute only; a failing step doesn't stop the others ──
CREATE TEMP TABLE dp4_ran (name text NOT NULL, lock_timeout text) ON COMMIT DROP;

INSERT INTO private.job_steps (name, sql, period_min, offset_min, timeout_s, position) VALUES
  ('dp4-fail',    $s$SELECT 1 / 0$s$,                                                                       1,  0, 50, -10),
  ('dp4-every',   $s$INSERT INTO pg_temp.dp4_ran VALUES ('dp4-every', current_setting('lock_timeout'))$s$,  1,  0,  7, -9),
  ('dp4-five',    $s$INSERT INTO pg_temp.dp4_ran VALUES ('dp4-five', current_setting('lock_timeout'))$s$,   5,  2, 50, -8),
  ('dp4-fifteen', $s$INSERT INTO pg_temp.dp4_ran VALUES ('dp4-fifteen', current_setting('lock_timeout'))$s$, 15, 7, 50, -7),
  ('dp4-hourly',  $s$INSERT INTO pg_temp.dp4_ran VALUES ('dp4-hourly', current_setting('lock_timeout'))$s$, 60,  8, 50, -6);

CREATE TEMP TABLE dp4_before ON COMMIT DROP AS SELECT current_setting('lock_timeout') AS lock_timeout;

CALL private.jobs__dispatch('2026-12-14 10:07:30+00', false,
  ARRAY['dp4-fail', 'dp4-every', 'dp4-five', 'dp4-fifteen', 'dp4-hourly']);

SELECT test.ok((SELECT string_agg(name, ',' ORDER BY name) FROM dp4_ran) = 'dp4-every,dp4-fifteen,dp4-five',
  'at :07 the every-minute step, the 5-minute step at offset 2 and the 15-minute step at offset 7 run; the hourly one at :08 waits',
  (SELECT string_agg(name, ',' ORDER BY name) FROM dp4_ran));

SELECT test.ok((SELECT last_ok IS FALSE AND last_error LIKE '%division by zero%'
                       AND last_started_at IS NOT NULL AND last_finished_at IS NOT NULL
                FROM private.job_steps WHERE name = 'dp4-fail'),
  'a raising step is recorded as failed, with its error, and the steps after it still ran');

SELECT test.ok((SELECT bool_and(last_ok IS TRUE AND last_error IS NULL AND last_started_at IS NOT NULL
                                AND last_finished_at >= last_started_at)
                FROM private.job_steps WHERE name IN ('dp4-every', 'dp4-five', 'dp4-fifteen')),
  'a step that ran records its outcome on its own row');

SELECT test.ok((SELECT last_started_at IS NULL FROM private.job_steps WHERE name = 'dp4-hourly'),
  'a step that wasn''t due is left untouched');

SELECT test.ok((SELECT lock_timeout FROM dp4_ran WHERE name = 'dp4-every') = '7s',
  'a step runs under its own time limit (lock waits bounded by timeout_s)',
  (SELECT lock_timeout FROM dp4_ran WHERE name = 'dp4-every'));

SELECT test.ok(current_setting('lock_timeout') = (SELECT lock_timeout FROM dp4_before),
  'the caller''s own limit is back after the tick');

SELECT test.ok(NOT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted),
  'the tick lets go of its lock when it ends');

TRUNCATE dp4_ran;
CALL private.jobs__dispatch('2026-12-14 10:08:00+00', false,
  ARRAY['dp4-fail', 'dp4-every', 'dp4-five', 'dp4-fifteen', 'dp4-hourly']);
SELECT test.ok((SELECT string_agg(name, ',' ORDER BY name) FROM dp4_ran) = 'dp4-every,dp4-hourly',
  'at :08 only the every-minute step and the hourly step at :08 run',
  (SELECT string_agg(name, ',' ORDER BY name) FROM dp4_ran));

TRUNCATE dp4_ran;
CALL private.jobs__dispatch('2026-12-14 11:22:00+00', false,
  ARRAY['dp4-fail', 'dp4-every', 'dp4-five', 'dp4-fifteen', 'dp4-hourly']);
SELECT test.ok((SELECT string_agg(name, ',' ORDER BY name) FROM dp4_ran) = 'dp4-every,dp4-fifteen,dp4-five',
  'at :22 (offset 2 of 5, offset 7 of 15) the 5- and 15-minute steps run again',
  (SELECT string_agg(name, ',' ORDER BY name) FROM dp4_ran));

-- ── Due reminders fire in the tick of their minute (D12-1) ─────────────────
SELECT test.person('O');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Dispatch Labs');
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001'),
  (test.id('IO'), test.id('W'), test.id('O'), 'Inbox', true, 'a0');
-- The sender reads the whole database and the local stack is shared: set
-- everyone else's reminders and pushes aside, inside this rolled-back run.
UPDATE public.task_reminders SET suspended_at = now()
WHERE workspace_id <> test.id('W') AND fired_at IS NULL AND suspended_at IS NULL;
UPDATE public.notice_deliveries SET push_attempts = 5
WHERE workspace_id IS DISTINCT FROM test.id('W') AND pushed_at IS NULL;

DO $$
DECLARE
  r text;
BEGIN
  r := test.as_user('O', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
         jsonb_build_object('id', test.id('Call Anna'), 'title', 'Call Anna', 'bucket_id', test.id('SB'))));
  PERFORM test.ok(r LIKE 'ok%', 'O creates a task', r);
  r := test.as_user('O', format($q$SELECT * FROM public.tasks_op_reminder_add(%L, %L, 'at', %L)$q$,
         test.id('W'), test.id('Call Anna'), now() - interval '1 minute'));
  PERFORM test.ok(r = 'ok 1', 'and a reminder that is due now', r);
END;
$$;

CALL private.jobs__dispatch(now(), false, ARRAY['tasks-reminders']);

SELECT test.ok((SELECT count(*) FROM public.task_reminders
                WHERE task_id = test.id('Call Anna') AND fired_at IS NOT NULL) = 1,
  'the tick fires the due reminder through the tasks-reminders step');
SELECT test.ok((SELECT last_ok AND last_started_at >= now() FROM private.job_steps WHERE name = 'tasks-reminders'),
  'and the step records success, in this run',
  (SELECT last_error FROM private.job_steps WHERE name = 'tasks-reminders'));

-- ── The scheduled-send step without COMMIT ──────────────────────────────────
-- Under pg_cron it is a nested CALL that commits message by message; in a
-- transaction that can't commit (this harness) it must still run, as one.
CALL private.jobs__dispatch(now(), false, ARRAY['chat-send-scheduled']);
SELECT test.ok((SELECT last_ok AND last_started_at >= now() FROM private.job_steps WHERE name = 'chat-send-scheduled'),
  'inside a caller''s transaction the scheduled-send step still runs and succeeds',
  (SELECT last_error FROM private.job_steps WHERE name = 'chat-send-scheduled'));

-- ── A step that never finished is marked on the next tick ─────────────────
-- (The nested CALL runs outside an exception block: if it raises, or its
-- transaction_timeout ends the session, the tick ends with its start stamped.)
UPDATE private.job_steps
   SET last_started_at = now() - interval '2 minutes', last_finished_at = now() - interval '3 minutes',
       last_ok = true, last_error = NULL, failures = 0
 WHERE name = 'dp4-hourly';
CALL private.jobs__dispatch('2026-12-14 10:09:00+00', false, ARRAY['dp4-hourly']);
SELECT test.ok((SELECT last_ok IS FALSE AND last_error LIKE 'did not finish%' AND failures = 1
                       AND last_finished_at >= now()
                FROM private.job_steps WHERE name = 'dp4-hourly'),
  'a step whose start is newer than its finish is recorded as failed ("did not finish") by the next tick',
  (SELECT last_ok || ' ' || coalesce(last_error, '-') || ' ' || failures FROM private.job_steps WHERE name = 'dp4-hourly'));

-- ── A tick that finds the lock held exits at once ─────────────────────────
-- Another session holding the advisory lock can't be staged in one
-- transaction, so the lock answers "held" for the rest of this rolled-back run.
CREATE OR REPLACE FUNCTION private.jobs__try_lock() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
TRUNCATE dp4_ran;
UPDATE private.job_steps SET last_started_at = NULL, last_finished_at = NULL, last_ok = NULL, last_error = NULL
WHERE name LIKE 'dp4-%';
CALL private.jobs__dispatch('2026-12-14 10:07:00+00', false,
  ARRAY['dp4-fail', 'dp4-every', 'dp4-five', 'dp4-fifteen', 'dp4-hourly']);
SELECT test.ok(NOT EXISTS (SELECT 1 FROM dp4_ran)
           AND NOT EXISTS (SELECT 1 FROM private.job_steps WHERE name LIKE 'dp4-%' AND last_started_at IS NOT NULL),
  'a tick that finds the previous one still running runs nothing (no step overlaps itself)');
