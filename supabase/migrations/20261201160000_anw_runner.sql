-- ANW-16 (specs/anw-v1.md decisions 22–24; AC23, AC24): the desktop runner.
--
-- * anw_runs: one row per Claude Code run of a D.I. At most one running run per
--   (D.I., thread): a wake on a busy thread stays unclaimed until the run ends,
--   then resumes the thread's session (`session_id` from the stream's init).
-- * anw_runner_presence: a heartbeat every 30 s per (D.I., device) while "Run on
--   this computer" is on. The same shape as ANW-18's (20261201170000), which
--   reads it; whichever lands first creates it.
-- * anw_op_wake_claim: the person's runner claims the D.I.'s oldest due wake
--   (FOR UPDATE SKIP LOCKED: one claim however many devices race), opens the
--   run and posts "D.I. <Person> is on it" in the thread.
-- * anw_op_run_progress / _session / _finish: the progress line, edited in
--   place; the session id; the reply or the failure, which closes the wakes.
-- Only the D.I.'s own person calls these; the session itself works through the
-- connector with the runner key. Moduo never stores anything of Claude's login.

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
  CONSTRAINT anw_runs_state_check CHECK (state IN ('running', 'done', 'failed', 'stopped', 'taken_over')),
  CONSTRAINT anw_runs_source_check CHECK (source IN ('desktop', 'cloud')),
  CONSTRAINT anw_runs_device_check CHECK (char_length(runner_device) BETWEEN 1 AND 120),
  CONSTRAINT anw_runs_session_check CHECK (session_id IS NULL OR session_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  CONSTRAINT anw_runs_ended_check CHECK ((state = 'running') = (ended_at IS NULL)),
  CONSTRAINT anw_runs_error_check CHECK (error IS NULL OR char_length(error) <= 500)
);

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

-- ── anw_runner_presence ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.anw_runner_presence (
  di_id uuid NOT NULL REFERENCES public.delegated_identities (id) ON DELETE CASCADE,
  device text NOT NULL CHECK (char_length(device) BETWEEN 1 AND 200),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (di_id, device)
);

ALTER TABLE public.anw_runner_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.anw_runner_presence FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.anw_runner_presence TO authenticated;
GRANT ALL ON TABLE public.anw_runner_presence TO service_role;
DROP POLICY IF EXISTS anw_runner_presence_select ON public.anw_runner_presence;
CREATE POLICY anw_runner_presence_select ON public.anw_runner_presence FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.delegated_identities d
                  WHERE d.id = anw_runner_presence.di_id AND d.principal_id = (SELECT auth.uid())));

-- ── Helpers ─────────────────────────────────────────────────────────────────

-- The caller's own live D.I., in an ANW workspace; refuses otherwise (one
-- answer for someone else's and missing).
CREATE OR REPLACE FUNCTION public.anw__runner_di(p_di_id uuid)
  RETURNS public.delegated_identities
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di public.delegated_identities;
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
  RETURN v_di;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__runner_di(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__runner_di(uuid) TO service_role;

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

-- ── anw_op_runner_heartbeat ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw_op_runner_heartbeat(p_di_id uuid, p_device text, p_online boolean)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_device text := public.anw__runner_device(p_device);
  v_di public.delegated_identities;
BEGIN
  IF NOT coalesce(p_online, false) THEN
    DELETE FROM public.anw_runner_presence pr
     USING public.delegated_identities d
     WHERE pr.di_id = p_di_id AND pr.device = v_device
       AND d.id = pr.di_id AND d.principal_id = auth.uid();
    RETURN;
  END IF;
  v_di := public.anw__runner_di(p_di_id);
  INSERT INTO public.anw_runner_presence (di_id, device, last_seen_at)
  VALUES (v_di.id, v_device, now())
  ON CONFLICT (di_id, device) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at;
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_runner_heartbeat(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_runner_heartbeat(uuid, text, boolean) TO authenticated, service_role;

-- ── anw_op_wake_claim ───────────────────────────────────────────────────────

-- The D.I.'s oldest due wake on a thread with no running run, claimed for this
-- device; NULL when nothing waits. Returns what the runner needs to start or
-- resume: the run, the wake, the thread's last session, the timeout.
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
BEGIN
  v_di := public.anw__runner_di(p_di_id);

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

  IF v_wake.thread_root_id IS NOT NULL THEN
    SELECT r.session_id INTO v_session FROM public.anw_runs r
     WHERE r.di_id = v_di.id AND r.thread_root_id = v_wake.thread_root_id AND r.session_id IS NOT NULL
     ORDER BY r.started_at DESC, r.id DESC LIMIT 1;
  END IF;

  INSERT INTO public.anw_runs (workspace_id, di_id, wake_ids, thread_root_id, runner_device, source, state)
  VALUES (v_di.workspace_id, v_di.id, ARRAY[v_wake.id], v_wake.thread_root_id, v_device, 'desktop', 'running')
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
    'timeout_minutes', coalesce((v_di.settings ->> 'run_timeout_minutes')::int, 20));
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_wake_claim(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_wake_claim(uuid, text) TO authenticated, service_role;

-- ── The run's progress, session and end ─────────────────────────────────────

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
  IF v_run.state <> 'running' THEN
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
CREATE OR REPLACE FUNCTION public.anw_op_run_session(p_run_id uuid, p_session_id text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_run public.anw_runs := public.anw__runner_run(p_run_id);
BEGIN
  IF p_session_id IS NULL OR p_session_id !~ '^[A-Za-z0-9_-]{1,100}$' THEN
    RAISE EXCEPTION 'That isn''t a session id.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.anw_runs SET session_id = p_session_id WHERE id = v_run.id;
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_run_session(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_run_session(uuid, text) TO authenticated, service_role;

-- Ends a running run as done or failed: posts the reply (when the D.I. didn't
-- answer through chat itself) or "<D.I.> couldn't finish: <reason>", and closes
-- its wakes. A run already ended (stopped, taken over) only closes its wakes.
-- Returns the run's final state.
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
  IF p_state IS NULL OR p_state NOT IN ('done', 'failed') THEN
    RAISE EXCEPTION 'A run finishes as done or failed.' USING ERRCODE = '22023';
  END IF;
  IF v_run.state = 'running' THEN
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
  END IF;
  UPDATE public.anw_wakes SET done_at = now(), outcome = v_run.state, updated_at = now()
   WHERE id = ANY (v_run.wake_ids) AND done_at IS NULL;
  RETURN v_run.state;
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_run_finish(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_run_finish(uuid, text, text, text) TO authenticated, service_role;
