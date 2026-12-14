-- ANW-16 (specs/anw-v1.md decisions 22–24; AC23, AC24): the desktop runner.
--
-- * anw_runs: one row per Claude Code run of a D.I. At most one running run per
--   (D.I., thread): a wake on a busy thread stays unclaimed until the run ends,
--   then resumes the thread's session (`session_id` from the stream's init).
-- * Presence and the 30-second heartbeat are ANW-18's (anw_runner_presence,
--   anw_runner_heartbeat in 20261201170000), reused as they are.
-- * anw_op_wake_claim: the person's runner claims the D.I.'s oldest due wake
--   (FOR UPDATE SKIP LOCKED: one claim however many devices race), opens the
--   run and posts "D.I. <Person> is on it" in the thread. It says whether every
--   message came from the D.I.'s own person (`from_principal`): only then may
--   the session read the person's project folder.
-- * anw_op_run_progress / _session / _finish: the progress line, edited in
--   place; the session id; the reply or the failure, which closes the wakes.
--   Each re-checks the switch and that the D.I. is active: a run of a paused
--   or revoked D.I. ends as stopped and posts nothing more.
-- * Pausing or revoking a D.I., or switching ANW off, moves its running runs
--   to stopped (triggers); the runner sees it and kills the process.
-- Each client op checks the caller owns the D.I. (or the run) first, then
-- anw__guard, so a stranger learns nothing about the switch. Only the D.I.'s
-- own person calls these; the session itself works through the connector with
-- the runner key. Moduo never stores anything of Claude's login.
--
-- First applied (local stack only) as 20261201160000 with its own presence
-- table and heartbeat; those functions are dropped here.

DROP FUNCTION IF EXISTS public.anw_op_runner_heartbeat(uuid, text, boolean);
DROP FUNCTION IF EXISTS public.anw_op_run_session(uuid, text);
DROP FUNCTION IF EXISTS public.anw__runner_di(uuid);

-- ── anw_runs ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.anw_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  di_id uuid NOT NULL REFERENCES public.delegated_identities (id) ON DELETE CASCADE,
  wake_ids uuid[] NOT NULL DEFAULT '{}',
  thread_root_id uuid REFERENCES public.chat_messages (id) ON DELETE SET NULL,
  runner_device text NOT NULL,
  -- ANW_RUN_SOURCES (supabase/functions/_shared/contracts/vocabularies.ts).
  source text NOT NULL DEFAULT 'desktop',
  session_id text,
  progress_message_id uuid REFERENCES public.chat_messages (id) ON DELETE SET NULL,
  -- ANW_RUN_STATES.
  state text NOT NULL DEFAULT 'running',
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  error text,
  -- The run's session may read the person's project folder (decided at claim).
  used_project_folder boolean NOT NULL DEFAULT false,
  CONSTRAINT anw_runs_state_check CHECK (state IN ('running', 'done', 'failed', 'stopped', 'taken_over')),
  CONSTRAINT anw_runs_source_check CHECK (source IN ('desktop', 'cloud')),
  CONSTRAINT anw_runs_device_check CHECK (char_length(runner_device) BETWEEN 1 AND 120),
  CONSTRAINT anw_runs_session_check CHECK (session_id IS NULL OR session_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  CONSTRAINT anw_runs_ended_check CHECK ((state = 'running') = (ended_at IS NULL)),
  CONSTRAINT anw_runs_error_check CHECK (error IS NULL OR char_length(error) <= 500)
);

-- First applied without it on the local stack.
ALTER TABLE public.anw_runs ADD COLUMN IF NOT EXISTS used_project_folder boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS anw_runs_one_running
  ON public.anw_runs (di_id, thread_root_id) WHERE state = 'running';
CREATE INDEX IF NOT EXISTS anw_runs_di_thread ON public.anw_runs (di_id, thread_root_id, started_at DESC);
CREATE INDEX IF NOT EXISTS anw_runs_workspace ON public.anw_runs (workspace_id);

ALTER TABLE public.anw_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.anw_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.anw_runs TO authenticated;
GRANT ALL ON TABLE public.anw_runs TO service_role;
-- A person reads their own D.I.'s runs (the runner watches for `stopped`).
DROP POLICY IF EXISTS anw_runs_select ON public.anw_runs;
CREATE POLICY anw_runs_select ON public.anw_runs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.delegated_identities d
                  WHERE d.id = anw_runs.di_id AND d.principal_id = (SELECT auth.uid())));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                 WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                   AND tablename = 'anw_runs') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.anw_runs;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                 WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                   AND tablename = 'anw_wakes') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.anw_wakes;
  END IF;
END;
$$;

-- App tokens (an OAuth app's, 20261022230000_app_token_lockout.sql) read
-- neither: Realtime reads through each subscriber's RLS, so both published
-- tables take the restrictive policy.
DROP POLICY IF EXISTS app_tokens_refused ON public.anw_runs;
CREATE POLICY app_tokens_refused ON public.anw_runs AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.request_app_client_id()) IS NULL)
  WITH CHECK ((SELECT public.request_app_client_id()) IS NULL);
DROP POLICY IF EXISTS app_tokens_refused ON public.anw_wakes;
CREATE POLICY app_tokens_refused ON public.anw_wakes AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.request_app_client_id()) IS NULL)
  WITH CHECK ((SELECT public.request_app_client_id()) IS NULL);

-- ── Helpers ─────────────────────────────────────────────────────────────────

-- A runner device name: printable, 1–120 characters.
CREATE OR REPLACE FUNCTION public.anw__runner_device(p_device text)
  RETURNS text
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path = 'public'
AS $$
DECLARE
  v text := btrim(coalesce(p_device, ''));
BEGIN
  IF char_length(v) NOT BETWEEN 1 AND 120 OR v ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'A runner device is named in 1 to 120 printable characters.' USING ERRCODE = '22023';
  END IF;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__runner_device(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__runner_device(text) TO service_role;

-- A message in the run's thread, authored by the D.I. (its person, labelled
-- "D.I. <Person>", carrying di_id as a D.I.'s own message does).
CREATE OR REPLACE FUNCTION public.anw__runner_post(p_run public.anw_runs, p_text text)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_root public.chat_messages;
  v_di public.delegated_identities;
  v_bypass text;
  v_id uuid;
BEGIN
  SELECT * INTO v_root FROM public.chat_messages WHERE id = p_run.thread_root_id;
  IF v_root.id IS NULL OR nullif(btrim(coalesce(p_text, '')), '') IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = p_run.di_id;
  v_bypass := current_setting('share.bypass', true);
  PERFORM set_config('share.bypass', '1', true);
  INSERT INTO public.chat_messages
    (workspace_id, channel_id, parent_id, author_id, author_kind, author_label, di_id, body, format_version, created_at)
  VALUES
    (v_root.workspace_id, v_root.channel_id, v_root.id, v_di.principal_id, 'api_key',
     left(public.anw__di_name(v_di.principal_id, v_di.workspace_id), 80), v_di.id,
     left(p_text, 20000), 2, clock_timestamp())
  RETURNING id INTO v_id;
  UPDATE public.chat_messages
     SET reply_count = reply_count + 1, last_reply_at = clock_timestamp()
   WHERE id = v_root.id;
  PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__runner_post(public.anw_runs, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__runner_post(public.anw_runs, text) TO service_role;

-- The caller's running run; refuses for anyone else's and missing alike.
CREATE OR REPLACE FUNCTION public.anw__runner_run(p_run_id uuid)
  RETURNS public.anw_runs
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_run public.anw_runs;
BEGIN
  SELECT r.* INTO v_run FROM public.anw_runs r
    JOIN public.delegated_identities d ON d.id = r.di_id
   WHERE r.id = p_run_id AND d.principal_id = auth.uid() AND auth.uid() IS NOT NULL
   FOR UPDATE OF r;
  IF v_run.id IS NULL THEN
    RAISE EXCEPTION 'That run isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_run;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__runner_run(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__runner_run(uuid) TO service_role;

-- ── anw_op_wake_claim ───────────────────────────────────────────────────────

-- Ends the D.I.'s running runs nobody will finish: past their timeout plus a
-- grace of 5 minutes, or on a device whose heartbeat stopped 2 minutes ago
-- (the app quit, crashed or reloaded). Their threads take wakes again.
CREATE OR REPLACE FUNCTION public.anw__runner_expire(p_di public.delegated_identities)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_timeout int := least(greatest(coalesce((p_di.settings ->> 'run_timeout_minutes')::int, 20), 1), 120);
  v_wakes uuid[];
BEGIN
  WITH ended AS (
    UPDATE public.anw_runs r
       SET state = 'failed', ended_at = now(), error = 'The computer running it stopped answering.'
     WHERE r.di_id = p_di.id AND r.state = 'running'
       AND (r.started_at < now() - make_interval(mins => v_timeout + 5)
            OR NOT EXISTS (SELECT 1 FROM public.anw_runner_presence pr
                            WHERE pr.di_id = r.di_id AND pr.device = r.runner_device
                              AND pr.last_seen_at > now() - interval '2 minutes'))
    RETURNING r.wake_ids)
  SELECT coalesce(array_agg(w), '{}') INTO v_wakes FROM ended, unnest(ended.wake_ids) AS w;
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'failed', updated_at = now()
   WHERE id = ANY (v_wakes) AND done_at IS NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__runner_expire(public.delegated_identities) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__runner_expire(public.delegated_identities) TO service_role;

-- May this wake's session read the person's project folder (AC24)? Only when
-- every message of the wake is the person's own instruction and nobody but
-- the person (and this D.I. itself) wrote in its thread. No messages: no.
CREATE OR REPLACE FUNCTION public.anw__runner_folder_ok(p_di public.delegated_identities, p_wake public.anw_wakes)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
  SELECT jsonb_array_length(p_wake.messages) > 0
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_wake.messages) e
                      WHERE e ->> 'policy' IS DISTINCT FROM 'instruction')
     AND NOT EXISTS (SELECT 1 FROM public.chat_messages m
                      WHERE p_wake.thread_root_id IS NOT NULL
                        AND (m.id = p_wake.thread_root_id OR m.parent_id = p_wake.thread_root_id)
                        AND (m.author_id IS DISTINCT FROM p_di.principal_id
                             OR (m.di_id IS NOT NULL AND m.di_id <> p_di.id)))
$$;
REVOKE ALL ON FUNCTION public.anw__runner_folder_ok(public.delegated_identities, public.anw_wakes) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__runner_folder_ok(public.delegated_identities, public.anw_wakes) TO service_role;

-- The D.I.'s oldest due wake on a thread with no running run, claimed for this
-- device; NULL when nothing waits. Returns what the runner needs to start or
-- resume: the run, the wake, the thread's last session, the timeout, and
-- whether the project folder may be read (`from_principal`). A session is
-- resumed only from a run with the same folder answer: a session that read
-- the folder never carries it into someone else's request.
CREATE OR REPLACE FUNCTION public.anw_op_wake_claim(p_di_id uuid, p_device text)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_device text := public.anw__runner_device(p_device);
  v_di public.delegated_identities;
  v_wake public.anw_wakes;
  v_run public.anw_runs;
  v_session text;
  v_name text;
  v_folder boolean;
BEGIN
  SELECT * INTO v_di FROM public.delegated_identities d
   WHERE d.id = p_di_id AND d.principal_id = auth.uid() AND auth.uid() IS NOT NULL;
  IF v_di.id IS NULL THEN
    RAISE EXCEPTION 'That D.I. isn''t yours.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(v_di.workspace_id);
  IF v_di.state <> 'active' THEN
    RAISE EXCEPTION 'This D.I. is %.', v_di.state USING ERRCODE = '55000';
  END IF;

  PERFORM public.anw__runner_expire(v_di);

  SELECT w.* INTO v_wake FROM public.anw_wakes w
   WHERE w.di_id = v_di.id AND w.claimed_at IS NULL AND w.done_at IS NULL
     AND w.not_before <= now()
     AND NOT EXISTS (SELECT 1 FROM public.anw_runs r
                      WHERE r.di_id = w.di_id AND r.state = 'running'
                        AND r.thread_root_id IS NOT DISTINCT FROM w.thread_root_id)
   ORDER BY w.created_at, w.id
   LIMIT 1
   FOR UPDATE SKIP LOCKED;
  IF v_wake.id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.anw_wakes
     SET claimed_by_runner = 'desktop:' || v_device, claimed_at = now(), updated_at = now()
   WHERE id = v_wake.id;

  v_folder := coalesce(public.anw__runner_folder_ok(v_di, v_wake), false);

  IF v_wake.thread_root_id IS NOT NULL THEN
    SELECT r.session_id INTO v_session FROM public.anw_runs r
     WHERE r.di_id = v_di.id AND r.thread_root_id = v_wake.thread_root_id AND r.session_id IS NOT NULL
       AND r.used_project_folder = v_folder
     ORDER BY r.started_at DESC, r.id DESC LIMIT 1;
  END IF;

  INSERT INTO public.anw_runs
    (workspace_id, di_id, wake_ids, thread_root_id, runner_device, source, state, used_project_folder)
  VALUES
    (v_di.workspace_id, v_di.id, ARRAY[v_wake.id], v_wake.thread_root_id, v_device, 'desktop', 'running', v_folder)
  RETURNING * INTO v_run;

  v_name := public.anw__di_name(v_di.principal_id, v_di.workspace_id);
  PERFORM public.anw__runner_post(v_run, v_name || ' is on it');

  RETURN jsonb_build_object(
    'run_id', v_run.id,
    'wake_id', v_wake.id,
    'workspace_id', v_di.workspace_id,
    'di_id', v_di.id,
    'di_name', v_name,
    'reason', v_wake.reason,
    'thread_root_id', v_wake.thread_root_id,
    'message_id', v_wake.message_id,
    'messages', v_wake.messages,
    'resume_session_id', v_session,
    'from_principal', v_folder,
    'timeout_minutes', least(greatest(coalesce((v_di.settings ->> 'run_timeout_minutes')::int, 20), 1), 120));
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_wake_claim(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_wake_claim(uuid, text) TO authenticated, service_role;

-- The app started on this device: runs it left running here (a quit, a
-- crash, a reload) end as failed, so their threads take wakes again.
CREATE OR REPLACE FUNCTION public.anw_op_runner_reset(p_di_id uuid, p_device text)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_device text := public.anw__runner_device(p_device);
  v_ws uuid;
  v_wakes uuid[];
  v_count integer;
BEGIN
  SELECT workspace_id INTO v_ws FROM public.delegated_identities
   WHERE id = p_di_id AND principal_id = auth.uid() AND auth.uid() IS NOT NULL;
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'That D.I. isn''t yours.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(v_ws);
  WITH ended AS (
    UPDATE public.anw_runs
       SET state = 'failed', ended_at = now(), error = 'Moduo restarted on the computer running it.'
     WHERE di_id = p_di_id AND runner_device = v_device AND state = 'running'
    RETURNING wake_ids)
  SELECT count(*), coalesce((SELECT array_agg(w) FROM ended e2, unnest(e2.wake_ids) w), '{}')
    INTO v_count, v_wakes FROM ended;
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'failed', updated_at = now()
   WHERE id = ANY (v_wakes) AND done_at IS NULL;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_runner_reset(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_runner_reset(uuid, text) TO authenticated, service_role;

-- ── The run's progress, session and end ─────────────────────────────────────

-- Ends a running run as stopped when its D.I. is no longer active (a pause or
-- a revoke the triggers below didn't reach yet). True while it may go on.
CREATE OR REPLACE FUNCTION public.anw__runner_live(p_run public.anw_runs)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_state text;
BEGIN
  SELECT d.state INTO v_state FROM public.delegated_identities d WHERE d.id = p_run.di_id;
  IF p_run.state <> 'running' THEN
    RETURN false;
  END IF;
  IF v_state IS DISTINCT FROM 'active' THEN
    UPDATE public.anw_runs
       SET state = 'stopped', ended_at = now(), error = 'The D.I. is ' || coalesce(v_state, 'gone') || '.'
     WHERE id = p_run.id AND state = 'running';
    RETURN false;
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__runner_live(public.anw_runs) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__runner_live(public.anw_runs) TO service_role;

-- Edits the run's one progress line in place (posts it the first time).
-- False once the run isn't running (stopped: the runner kills the process).
CREATE OR REPLACE FUNCTION public.anw_op_run_progress(p_run_id uuid, p_text text)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_run public.anw_runs := public.anw__runner_run(p_run_id);
  v_text text := left(btrim(coalesce(p_text, '')), 300);
  v_bypass text;
BEGIN
  PERFORM public.anw__guard(v_run.workspace_id);
  IF NOT public.anw__runner_live(v_run) THEN
    RETURN false;
  END IF;
  IF v_text = '' THEN
    RETURN true;
  END IF;
  IF v_run.progress_message_id IS NULL THEN
    UPDATE public.anw_runs SET progress_message_id = public.anw__runner_post(v_run, v_text)
     WHERE id = v_run.id;
  ELSE
    v_bypass := current_setting('share.bypass', true);
    PERFORM set_config('share.bypass', '1', true);
    UPDATE public.chat_messages SET body = v_text, edited_at = clock_timestamp()
     WHERE id = v_run.progress_message_id;
    PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_run_progress(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_run_progress(uuid, text) TO authenticated, service_role;

-- Records the session id from the stream's init event (follow-ups resume it).
-- False once the run isn't running, as progress.
CREATE OR REPLACE FUNCTION public.anw_op_run_session(p_run_id uuid, p_session_id text)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_run public.anw_runs := public.anw__runner_run(p_run_id);
BEGIN
  PERFORM public.anw__guard(v_run.workspace_id);
  IF p_session_id IS NULL OR p_session_id !~ '^[A-Za-z0-9_-]{1,100}$' THEN
    RAISE EXCEPTION 'That isn''t a session id.' USING ERRCODE = '22023';
  END IF;
  -- Kept even on a stopped run: Take over (ANW-17) resumes it.
  UPDATE public.anw_runs SET session_id = p_session_id WHERE id = v_run.id;
  RETURN public.anw__runner_live(v_run);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_run_session(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_run_session(uuid, text) TO authenticated, service_role;

-- Ends a running run as done or failed: posts the reply (when the D.I. didn't
-- answer through chat itself) or "<D.I.> couldn't finish: <reason>", and closes
-- its wakes. A run already ended (stopped, taken over), or whose D.I. is no
-- longer active, only closes its wakes. Returns the run's final state.
CREATE OR REPLACE FUNCTION public.anw_op_run_finish(p_run_id uuid, p_state text, p_reply text, p_error text)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_run public.anw_runs := public.anw__runner_run(p_run_id);
  v_error text := nullif(left(btrim(coalesce(p_error, '')), 500), '');
  v_name text;
BEGIN
  PERFORM public.anw__guard(v_run.workspace_id);
  IF p_state IS NULL OR p_state NOT IN ('done', 'failed') THEN
    RAISE EXCEPTION 'A run finishes as done or failed.' USING ERRCODE = '22023';
  END IF;
  IF public.anw__runner_live(v_run) THEN
    UPDATE public.anw_runs
       SET state = p_state, ended_at = now(), error = CASE WHEN p_state = 'failed' THEN v_error END
     WHERE id = v_run.id
     RETURNING * INTO v_run;
    IF p_state = 'done' THEN
      PERFORM public.anw__runner_post(v_run, p_reply);
    ELSE
      SELECT public.anw__di_name(d.principal_id, d.workspace_id) INTO v_name
        FROM public.delegated_identities d WHERE d.id = v_run.di_id;
      PERFORM public.anw__runner_post(v_run,
        v_name || CASE WHEN v_run.session_id IS NULL THEN ' couldn''t start: ' ELSE ' couldn''t finish: ' END
               || coalesce(v_error, 'unknown error'));
    END IF;
  ELSE
    SELECT * INTO v_run FROM public.anw_runs WHERE id = v_run.id;
  END IF;
  UPDATE public.anw_wakes SET done_at = now(), outcome = v_run.state, updated_at = now()
   WHERE id = ANY (v_run.wake_ids) AND done_at IS NULL;
  RETURN v_run.state;
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_run_finish(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_run_finish(uuid, text, text, text) TO authenticated, service_role;

-- ── Pause, revoke and the switch stop running runs ──────────────────────────

-- Revoked: ANW-14's cascade (anw__di_stop, 20261201190000) also stops the
-- D.I.'s running runs. Its body as cut there, plus that one step.
CREATE OR REPLACE FUNCTION public.anw__di_stop(p_di_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  VOLATILE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di public.delegated_identities;
  v_name text;
  r record;
BEGIN
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = p_di_id;
  IF v_di.id IS NULL THEN
    RETURN;
  END IF;
  v_name := public.anw__di_name(v_di.principal_id, v_di.workspace_id);

  -- Every bound key stops for good.
  UPDATE public.workspace_api_keys SET revoked_at = now()
   WHERE di_id = v_di.id AND revoked_at IS NULL;

  -- Its leases end now.
  UPDATE public.anw_leases SET released_at = now()
   WHERE di_id = v_di.id AND released_at IS NULL;

  -- Its pending proposals are cancelled, and their approval messages say so.
  FOR r IN
    UPDATE public.anw_proposals
       SET state = 'cancelled', decided_at = now(), updated_at = now(),
           error = v_name || ' was revoked, so nothing was applied.'
     WHERE di_id = v_di.id AND state = 'pending'
    RETURNING message_id
  LOOP
    PERFORM public.anw__mark_message(r.message_id, 'cancelled');
  END LOOP;

  -- Its open questions are cancelled; their cards re-read.
  FOR r IN
    UPDATE public.anw_questions SET state = 'cancelled', updated_at = now()
     WHERE di_id = v_di.id AND state = 'open'
    RETURNING message_id
  LOOP
    PERFORM public.anw__question_touch(r.message_id);
  END LOOP;

  -- Its running runs stop; the runner hears it and kills the process (ANW-16).
  UPDATE public.anw_runs SET state = 'stopped', ended_at = now(), error = v_name || ' was revoked.'
   WHERE di_id = v_di.id AND state = 'running';

  -- Its waiting and running wakes end; no runner or cloud takes them.
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'revoked', updated_at = now()
   WHERE di_id = v_di.id AND done_at IS NULL;

  -- The runner is gone and the cloud fallback with it (the token too).
  DELETE FROM public.anw_runner_presence WHERE di_id = v_di.id;
  DELETE FROM public.anw_cloud_triggers WHERE di_id = v_di.id;
END;
$$;

COMMENT ON FUNCTION public.anw__di_stop(uuid) IS
  'ANW-14 (AC6): a revoked D.I. stops at once: bound keys revoked, leases released, pending proposals and open questions cancelled, wakes ended (outcome revoked), runner presence and cloud trigger deleted. Internal: the revoke trigger only.';

REVOKE ALL ON FUNCTION public.anw__di_stop(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_stop(uuid) TO service_role;

-- Paused: its running runs end as stopped, and their wakes close (the runner
-- sees the run change and kills the process).
CREATE OR REPLACE FUNCTION public.anw__runs_stop_on_di()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_wakes uuid[];
BEGIN
  WITH stopped AS (
    UPDATE public.anw_runs
       SET state = 'stopped', ended_at = now(), error = 'The D.I. is ' || NEW.state || '.'
     WHERE di_id = NEW.id AND state = 'running'
    RETURNING wake_ids)
  SELECT coalesce(array_agg(w), '{}') INTO v_wakes FROM stopped, unnest(stopped.wake_ids) AS w;
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'stopped', updated_at = now()
   WHERE id = ANY (v_wakes) AND done_at IS NULL;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__runs_stop_on_di() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS anw_runs_stop_on_di ON public.delegated_identities;
CREATE TRIGGER anw_runs_stop_on_di
  AFTER UPDATE OF state ON public.delegated_identities
  FOR EACH ROW
  WHEN (NEW.state = 'paused' AND OLD.state IS DISTINCT FROM 'paused')
  EXECUTE FUNCTION public.anw__runs_stop_on_di();

-- ANW switched off for a workspace: every running run in it ends as stopped.
CREATE OR REPLACE FUNCTION public.anw__runs_stop_on_switch_off()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_wakes uuid[];
BEGIN
  IF OLD.feature <> 'anw' THEN
    RETURN NULL;
  END IF;
  WITH stopped AS (
    UPDATE public.anw_runs
       SET state = 'stopped', ended_at = now(), error = 'ANW is off in this workspace.'
     WHERE workspace_id = OLD.workspace_id AND state = 'running'
    RETURNING wake_ids)
  SELECT coalesce(array_agg(w), '{}') INTO v_wakes FROM stopped, unnest(stopped.wake_ids) AS w;
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'stopped', updated_at = now()
   WHERE id = ANY (v_wakes) AND done_at IS NULL;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__runs_stop_on_switch_off() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS anw_runs_stop_on_switch_off ON public.workspace_features;
CREATE TRIGGER anw_runs_stop_on_switch_off
  AFTER DELETE ON public.workspace_features
  FOR EACH ROW
  EXECUTE FUNCTION public.anw__runs_stop_on_switch_off();
