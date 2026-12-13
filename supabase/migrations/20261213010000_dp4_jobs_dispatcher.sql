-- DP-4 (specs/data-plane.md AC7, AC8; decisions 9 and 10): one dispatcher for
-- the scheduled work, and an event kick for the email outbox.
--
-- 1. private.job_steps holds each piece of scheduled work as a step: its SQL,
--    its period (1, 5, 15 or 60 minutes), its minute offset in the period, its
--    time limit, its order in the tick and its last outcome (no table per run).
-- 2. One pg_cron job, jobs-tick, CALLs private.jobs__dispatch() every minute.
--    The dispatcher takes a session advisory lock (a tick that finds the last
--    one still running exits), runs the steps whose minute it is, each in its
--    own exception block, and COMMITs between steps, so a failing step is
--    recorded on its row and the rest still run. Reminders go first (D12-1).
-- 3. The 21 cron jobs it replaces are unscheduled by name here. The daily
--    purges and stripe-sync-worker (the Stripe Sync integration's) stay as
--    they are; the old functions stay callable.
-- 4. email_outbox gets a statement-level AFTER INSERT trigger that kicks the
--    worker at most once per 5 s (private.kick_state), replacing the per-row
--    trigger; the email-outbox-worker step stays the net.
--
-- Transaction control: a procedure can COMMIT only with no SET clause, no
-- SECURITY DEFINER and only when CALLed on its own (pg_cron's command is the
-- single statement CALL private.jobs__dispatch()). A dynamic EXECUTE 'CALL …'
-- runs atomically, so chat__send_scheduled_run (which commits per message) is
-- a static nested CALL, run outside an exception block and last in the tick;
-- the dispatcher stamps its start first, so if it raises the next tick records
-- it as not finished. Inside a caller's transaction (p_commit => false: tests,
-- a hand run in psql's BEGIN) it runs chat__send_scheduled instead, as one.
--
-- Time limits: statement_timeout is armed once per top-level statement, so a
-- SET inside the CALL never bounds a step (checked on the local stack, PG 17).
-- transaction_timeout is armed per transaction, so under pg_cron each step's
-- old limit (timeout_s) is set as the transaction_timeout of the transaction it
-- runs in: a step past it ends the session, which frees the advisory lock, and
-- the next tick marks it "did not finish" (the old per-job statement_timeout
-- cancelled only that job; now the rest of that tick waits for the next
-- minute). It is also the step's lock_timeout. The dispatcher's own bookkeeping
-- waits at most 2 s for a row lock (a SQL test or a hand edit holding a step).
--
-- Re-runnable on the local stack.

SET LOCAL lock_timeout = '5s';

-- ── 1. The steps ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS private.job_steps (
  name text PRIMARY KEY CHECK (name ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  sql text NOT NULL CHECK (char_length(sql) BETWEEN 1 AND 2000),
  period_min integer NOT NULL CHECK (period_min BETWEEN 1 AND 60 AND 60 % period_min = 0),
  offset_min integer NOT NULL DEFAULT 0,
  timeout_s integer NOT NULL DEFAULT 50 CHECK (timeout_s BETWEEN 1 AND 600),
  position integer NOT NULL DEFAULT 100,
  enabled boolean NOT NULL DEFAULT true,
  last_started_at timestamptz,
  last_finished_at timestamptz,
  last_ok boolean,
  last_error text CHECK (last_error IS NULL OR char_length(last_error) <= 1000),
  last_ms integer,
  runs bigint NOT NULL DEFAULT 0,
  failures bigint NOT NULL DEFAULT 0,
  CONSTRAINT job_steps_offset_in_period CHECK (offset_min >= 0 AND offset_min < period_min)
);

COMMENT ON TABLE private.job_steps IS
  'DP-4: the scheduled work private.jobs__dispatch() runs from the one pg_cron job jobs-tick. A step runs in minute m of the hour (UTC) when (m - offset_min) % period_min = 0; last_* hold its latest outcome.';

ALTER TABLE private.job_steps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.job_steps FROM PUBLIC, anon, authenticated;

-- The 5- and 15-minute offsets are DP-0's; the hourly steps keep their minute.
INSERT INTO private.job_steps (name, sql, period_min, offset_min, timeout_s, position) VALUES
  ('tasks-reminders'           , $step$SELECT public.tasks__fire_reminders(now(), 500); SELECT public.notice_deliveries__kick()$step$, 1, 0, 50, 10),
  ('chat-blank-deleted'        , $step$SELECT public.chat__blank_deleted(5000)$step$, 1, 0, 50, 20),
  ('chat-fire-later'           , $step$SELECT public.chat__fire_later(now())$step$, 1, 0, 50, 20),
  ('email-outbox-worker'       , $step$SELECT public.email_outbox__tick()$step$, 1, 0, 50, 20),
  ('anw-leases-reap'           , $step$SELECT public.anw__leases_reap()$step$, 1, 0, 50, 20),
  ('anw-cloud-wake'            , $step$SELECT public.anw__cloud_tick()$step$, 1, 0, 50, 20),
  ('anw-handsoff-wake'         , $step$SELECT public.anw__schedule_wakes()$step$, 1, 0, 50, 20),
  ('anw-questions-due'         , $step$SELECT public.anw__questions_due(now(), 500)$step$, 5, 0, 50, 30),
  ('email-outbox-health'       , $step$SELECT public.email_outbox__health()$step$, 5, 1, 50, 30),
  ('calendar-server-sync'      , $step$SELECT public.calendar_sync__kick()$step$, 5, 1, 50, 30),
  ('chat-waiting-emails'       , $step$SELECT public.chat__queue_waiting_emails(now())$step$, 5, 2, 50, 30),
  ('user-statuses-expire'      , $step$SELECT public.user_statuses__expire(now())$step$, 5, 3, 50, 30),
  ('focus-release-stale-holds' , $step$SELECT public.focus_runs__release_stale(now())$step$, 5, 4, 50, 30),
  ('tasks-roll-over'           , $step$SELECT count(*) FROM public.tasks__roll_over(NULL, now(), 2000, interval '60 seconds')$step$, 15, 0, 120, 40),
  ('slot-offers-expire'        , $step$SELECT public.slot_offers_expire()$step$, 15, 7, 50, 40),
  ('tasks-session-mirror'      , $step$SELECT public.tasks__session_mirror_refresh(1000)$step$, 15, 8, 60, 40),
  ('tasks-team-check-backs'    , $step$SELECT public.tasks__team_check_backs(now(), 500)$step$, 15, 9, 50, 40),
  ('chat-purge-deleted'        , $step$SELECT public.chat__purge_deleted(25)$step$, 60, 17, 50, 50),
  ('chat-purge-scheduled'      , $step$SELECT public.chat__purge_scheduled(1000)$step$, 60, 29, 50, 50),
  ('email-trial-ending'        , $step$SELECT public.email__trial_ending_sweep(now())$step$, 60, 41, 50, 50),
  ('chat-send-scheduled'       , $step$CALL public.chat__send_scheduled_run(40)$step$, 1, 0, 50, 90)
ON CONFLICT (name) DO UPDATE
  SET sql = EXCLUDED.sql, period_min = EXCLUDED.period_min, offset_min = EXCLUDED.offset_min,
      timeout_s = EXCLUDED.timeout_s, position = EXCLUDED.position;

-- ── 2. Single flight ────────────────────────────────────────────────────────

-- A session lock: it holds across the COMMITs between steps, and pg_cron's
-- session ends with the run, so a tick that raised can't keep it.
CREATE OR REPLACE FUNCTION private.jobs__try_lock()
RETURNS boolean
LANGUAGE sql
VOLATILE
SET search_path = ''
AS $$
  SELECT pg_catalog.pg_try_advisory_lock(pg_catalog.hashtextextended('private.jobs__dispatch', 0))
$$;

CREATE OR REPLACE FUNCTION private.jobs__unlock()
RETURNS boolean
LANGUAGE sql
VOLATILE
SET search_path = ''
AS $$
  SELECT pg_catalog.pg_advisory_unlock(pg_catalog.hashtextextended('private.jobs__dispatch', 0))
$$;

-- ── 3. The dispatcher ───────────────────────────────────────────────────────

-- No SET clause and no SECURITY DEFINER (either forbids COMMIT): every name is
-- qualified. p_now picks the minute (tests); p_commit => false runs without
-- COMMIT inside a caller's transaction; p_only runs just the named steps.
CREATE OR REPLACE PROCEDURE private.jobs__dispatch(
  p_now timestamptz DEFAULT NULL,
  p_commit boolean DEFAULT true,
  p_only text[] DEFAULT NULL
)
LANGUAGE plpgsql
AS $procedure$
DECLARE
  v_minute integer := pg_catalog.date_part('minute', coalesce(p_now, pg_catalog.now()) AT TIME ZONE 'UTC')::integer;
  v_lock_timeout text := pg_catalog.current_setting('lock_timeout');
  -- NULL on a server without it (before PG 17): then lock_timeout alone.
  v_tx_timeout text := pg_catalog.current_setting('transaction_timeout', true);
  v_tries integer := 0;
  v_names text[];
  v_name text;
  v_sql text;
  v_timeout integer;
  v_started timestamptz;
  v_err text;
BEGIN
  -- Under pg_cron a held lock means the last tick still runs: exit at once.
  -- Inside a caller's transaction (tests on the shared stack) wait up to 3 s
  -- for the live tick to finish first.
  WHILE NOT private.jobs__try_lock() LOOP
    v_tries := v_tries + 1;
    IF p_commit OR v_tries > 30 THEN
      RETURN;
    END IF;
    PERFORM pg_catalog.pg_sleep(0.1);
  END LOOP;

  PERFORM pg_catalog.set_config('lock_timeout', '2s', NOT p_commit);

  -- A step that started and never finished raised outside an exception block
  -- (the nested CALL) and took the last tick down with it: say so on its row.
  UPDATE private.job_steps s
     SET last_ok = false, last_error = 'did not finish (the tick ended while it ran)',
         last_finished_at = pg_catalog.clock_timestamp(), failures = s.failures + 1
   WHERE s.last_started_at IS NOT NULL
     AND (s.last_finished_at IS NULL OR s.last_finished_at < s.last_started_at)
     AND (p_only IS NULL OR s.name = ANY (p_only));

  SELECT pg_catalog.array_agg(s.name ORDER BY s.position, s.name) INTO v_names
    FROM private.job_steps s
   WHERE s.enabled
     AND (v_minute - s.offset_min) % s.period_min = 0
     AND (p_only IS NULL OR s.name = ANY (p_only));

  IF p_commit THEN
    COMMIT;
  END IF;

  FOREACH v_name IN ARRAY coalesce(v_names, '{}'::text[]) LOOP
    SELECT s.sql, s.timeout_s INTO v_sql, v_timeout FROM private.job_steps s WHERE s.name = v_name;
    CONTINUE WHEN NOT FOUND;
    v_started := pg_catalog.clock_timestamp();
    v_err := NULL;
    UPDATE private.job_steps SET last_started_at = v_started WHERE name = v_name;
    IF p_commit THEN
      IF v_tx_timeout IS NOT NULL THEN
        PERFORM pg_catalog.set_config('transaction_timeout', v_timeout::text || 's', false);
      END IF;
      COMMIT;
    END IF;

    PERFORM pg_catalog.set_config('lock_timeout', v_timeout::text || 's', NOT p_commit);
    IF v_sql = 'CALL public.chat__send_scheduled_run(40)' AND p_commit THEN
      -- Commits message by message; must be a static CALL outside any
      -- exception block. Runs last (position), after the others committed.
      CALL public.chat__send_scheduled_run(40);
    ELSE
      BEGIN
        IF v_sql = 'CALL public.chat__send_scheduled_run(40)' THEN
          PERFORM public.chat__send_scheduled(pg_catalog.now(), 500);
        ELSIF v_sql ~* '^\s*CALL\s' THEN
          RAISE EXCEPTION 'jobs__dispatch: % is a CALL the dispatcher has no static branch for', v_name;
        ELSE
          EXECUTE v_sql;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        v_err := pg_catalog.left(SQLSTATE || ' ' || SQLERRM, 1000);
      END;
    END IF;
    PERFORM pg_catalog.set_config('lock_timeout', '2s', NOT p_commit);
    IF p_commit AND v_tx_timeout IS NOT NULL THEN
      PERFORM pg_catalog.set_config('transaction_timeout', v_tx_timeout, false);
    END IF;

    UPDATE private.job_steps s
       SET last_finished_at = pg_catalog.clock_timestamp(),
           last_ok = (v_err IS NULL),
           last_error = v_err,
           last_ms = least(pg_catalog.date_part('epoch', pg_catalog.clock_timestamp() - v_started) * 1000, 2147483647)::integer,
           runs = s.runs + 1,
           failures = s.failures + (v_err IS NOT NULL)::integer
     WHERE s.name = v_name;
    IF p_commit THEN
      COMMIT;
    END IF;
  END LOOP;

  PERFORM pg_catalog.set_config('lock_timeout', v_lock_timeout, NOT p_commit);
  PERFORM private.jobs__unlock();
END;
$procedure$;

COMMENT ON PROCEDURE private.jobs__dispatch(timestamptz, boolean, text[]) IS
  'DP-4: runs the private.job_steps due this minute, one exception block and one COMMIT per step, under a session advisory lock. pg_cron''s jobs-tick CALLs it alone every minute.';

-- ── 4. Grants, by name ──────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION private.jobs__try_lock() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.jobs__try_lock() TO service_role;
REVOKE ALL ON FUNCTION private.jobs__unlock() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.jobs__unlock() TO service_role;
REVOKE ALL ON PROCEDURE private.jobs__dispatch(timestamptz, boolean, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON PROCEDURE private.jobs__dispatch(timestamptz, boolean, text[]) TO service_role;

-- ── 5. The email outbox kick ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS private.kick_state (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  email_kicked_at timestamptz
);

COMMENT ON TABLE private.kick_state IS
  'DP-4: one row; when the email worker was last kicked by an insert (at most once per 5 s).';

ALTER TABLE private.kick_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.kick_state FROM PUBLIC, anon, authenticated;
INSERT INTO private.kick_state (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- Definer: the Edge Functions insert as the service role, and the kick reads
-- Vault and the private state.
CREATE OR REPLACE FUNCTION private.email_outbox__kick_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM new_rows n WHERE n.status = 'queued' AND n.send_after <= now()) THEN
    RETURN NULL;
  END IF;
  -- Claim the 5 s window without waiting: a transaction holding the row is
  -- kicking already, and its kick (sent after it commits) or the minute tick
  -- picks these rows up.
  PERFORM 1 FROM private.kick_state k
   WHERE k.id AND (k.email_kicked_at IS NULL OR k.email_kicked_at <= clock_timestamp() - interval '5 seconds')
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  UPDATE private.kick_state SET email_kicked_at = clock_timestamp() WHERE id;
  BEGIN
    PERFORM public.email_outbox__kick();
  EXCEPTION WHEN OTHERS THEN
    -- Never fail the write that queued the email: the minute tick sends it.
    RAISE WARNING 'email_outbox__kick failed: %', SQLERRM;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.email_outbox__kick_after_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS email_outbox_kick_worker ON public.email_outbox;
DROP TRIGGER IF EXISTS email_outbox_kick ON public.email_outbox;
CREATE TRIGGER email_outbox_kick
  AFTER INSERT ON public.email_outbox
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION private.email_outbox__kick_after_insert();

-- ── 6. One cron job ─────────────────────────────────────────────────────────

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT j.jobid FROM cron.job j
     WHERE j.jobname IN (
    'tasks-reminders',
    'chat-blank-deleted',
    'chat-fire-later',
    'email-outbox-worker',
    'anw-leases-reap',
    'anw-cloud-wake',
    'anw-handsoff-wake',
    'chat-send-scheduled',
    'email-outbox-health',
    'chat-waiting-emails',
    'user-statuses-expire',
    'focus-release-stale-holds',
    'anw-questions-due',
    'calendar-server-sync',
    'tasks-roll-over',
    'tasks-session-mirror',
    'tasks-team-check-backs',
    'slot-offers-expire',
    'chat-purge-deleted',
    'chat-purge-scheduled',
    'email-trial-ending',
    'jobs-tick')
  LOOP
    PERFORM cron.unschedule(r.jobid);
  END LOOP;
END
$$;

-- One statement: a procedure commits only when CALLed on its own.
SELECT cron.schedule('jobs-tick', '* * * * *', $cron$CALL private.jobs__dispatch()$cron$);

-- ── 7. Assertions ───────────────────────────────────────────────────────────

DO $$
BEGIN
  IF (SELECT count(*) FROM cron.job WHERE jobname = 'jobs-tick') <> 1
     OR EXISTS (SELECT 1 FROM cron.job WHERE jobname IN (SELECT name FROM private.job_steps))
     OR (SELECT count(*) FROM private.job_steps WHERE name IN (
          SELECT jobname FROM (VALUES ('tasks-reminders'), ('chat-blank-deleted'), ('chat-fire-later'), ('email-outbox-worker'), ('anw-leases-reap'), ('anw-cloud-wake'), ('anw-handsoff-wake'), ('chat-send-scheduled'), ('email-outbox-health'), ('chat-waiting-emails'), ('user-statuses-expire'), ('focus-release-stale-holds'), ('anw-questions-due'), ('calendar-server-sync'), ('tasks-roll-over'), ('tasks-session-mirror'), ('tasks-team-check-backs'), ('slot-offers-expire'), ('chat-purge-deleted'), ('chat-purge-scheduled'), ('email-trial-ending')) v(jobname))) <> 21
     OR has_function_privilege('authenticated', 'private.jobs__dispatch(timestamptz, boolean, text[])', 'EXECUTE')
     OR has_table_privilege('authenticated', 'private.job_steps', 'SELECT')
     OR has_table_privilege('authenticated', 'private.kick_state', 'SELECT')
     -- An old job under another name would run its step twice.
     OR EXISTS (SELECT 1 FROM cron.job j, private.job_steps s
                WHERE j.jobname <> 'jobs-tick'
                  AND strpos(j.command, substring(s.sql FROM 'public\.[a-z_]+\(')) > 0) THEN
    RAISE EXCEPTION 'DP-4: the dispatcher, its steps or their grants are not as intended.';
  END IF;
END
$$;
