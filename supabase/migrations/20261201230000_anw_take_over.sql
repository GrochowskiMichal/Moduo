-- ANW-17 (specs/anw-v1.md decision 25, AC25): Watch and Take over.
--
-- * anw_op_run_line: the run's progress message, so the thread can show
--   Watch on that line. Only the D.I.'s person, only while it runs, and only
--   for the device named (the computer running it).
-- * anw_op_run_take_over: ends the caller's running run on this device as
--   taken_over and returns what an interactive `claude --resume` needs: the
--   session, the wake (the connector header) and whether it may read the
--   project folder. The runner sees the state change and kills the headless
--   process; its finish then only closes the wakes (anw_op_run_finish).
-- * While the taken-over session's terminal is open, its thread takes no new
--   headless run: a wake there waits (two processes resuming one session
--   would write it twice). `anw_op_run_terminal_closed` ends the hold; so do a
--   restart of the app on that computer (anw_op_runner_reset) and the computer
--   going quiet (no heartbeat for 2 minutes). anw_op_wake_claim (as of
--   20261201220000_anw_handsoff.sql) and anw_op_runner_reset (as of
--   20261201200000_anw_runner.sql) are restated with only that change.
-- Additive and re-runnable. Builds on 20261201200000_anw_runner.sql and
-- 20261201220000_anw_handsoff.sql.

-- The taken-over session's terminal is open on the runner's computer.
ALTER TABLE public.anw_runs ADD COLUMN IF NOT EXISTS terminal_open boolean NOT NULL DEFAULT false;

-- Holds the run's thread: taken over, its terminal open, and that computer
-- still heard from in the last 2 minutes.
CREATE OR REPLACE FUNCTION public.anw__run_held(p_run public.anw_runs)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
  SELECT p_run.state = 'taken_over' AND p_run.terminal_open
     AND EXISTS (SELECT 1 FROM public.anw_runner_presence pr
                  WHERE pr.di_id = p_run.di_id AND pr.device = p_run.runner_device
                    AND pr.last_seen_at > now() - interval '2 minutes')
$$;
REVOKE ALL ON FUNCTION public.anw__run_held(public.anw_runs) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__run_held(public.anw_runs) TO service_role;

-- The run's progress message id; NULL when it isn't running on that device
-- or has no progress line yet.
CREATE OR REPLACE FUNCTION public.anw_op_run_line(p_run_id uuid, p_device text)
  RETURNS uuid
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_device text := public.anw__runner_device(p_device);
  v_line uuid;
  v_ws uuid;
BEGIN
  SELECT r.progress_message_id, r.workspace_id INTO v_line, v_ws
    FROM public.anw_runs r
    JOIN public.delegated_identities d ON d.id = r.di_id
   WHERE r.id = p_run_id AND d.principal_id = auth.uid() AND auth.uid() IS NOT NULL
     AND r.state = 'running' AND r.runner_device = v_device;
  IF v_ws IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM public.anw__guard(v_ws);
  RETURN v_line;
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_run_line(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_run_line(uuid, text) TO authenticated, service_role;

-- Take over: the caller's running run, on this device, with a session to
-- resume. Refuses another device's run (Watch is offered only where it runs)
-- and a run that hasn't started its session yet.
CREATE OR REPLACE FUNCTION public.anw_op_run_take_over(p_run_id uuid, p_device text)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_device text := public.anw__runner_device(p_device);
  v_run public.anw_runs := public.anw__runner_run(p_run_id);
BEGIN
  PERFORM public.anw__guard(v_run.workspace_id);
  IF v_run.runner_device <> v_device THEN
    RAISE EXCEPTION 'This run is on another computer.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.anw__runner_live(v_run) THEN
    RAISE EXCEPTION 'This run has already ended.' USING ERRCODE = '55000';
  END IF;
  IF v_run.session_id IS NULL THEN
    RAISE EXCEPTION 'The session hasn''t started yet. Try again in a moment.' USING ERRCODE = '55000';
  END IF;
  UPDATE public.anw_runs SET state = 'taken_over', ended_at = now(), error = NULL, terminal_open = true
   WHERE id = v_run.id;
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'taken_over', updated_at = now()
   WHERE id = ANY (v_run.wake_ids) AND done_at IS NULL;
  RETURN jsonb_build_object(
    'session_id', v_run.session_id,
    'wake_id', v_run.wake_ids[1],
    'di_id', v_run.di_id,
    'use_project_folder', v_run.used_project_folder);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_run_take_over(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_run_take_over(uuid, text) TO authenticated, service_role;


-- The taken-over session's terminal closed (the panel closed, or the session
-- ended): its thread takes wakes again, and a follow-up resumes the session.
CREATE OR REPLACE FUNCTION public.anw_op_run_terminal_closed(p_run_id uuid, p_device text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_device text := public.anw__runner_device(p_device);
  v_run public.anw_runs := public.anw__runner_run(p_run_id);
BEGIN
  PERFORM public.anw__guard(v_run.workspace_id);
  UPDATE public.anw_runs SET terminal_open = false
   WHERE id = v_run.id AND runner_device = v_device AND terminal_open;
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_run_terminal_closed(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_run_terminal_closed(uuid, text) TO authenticated, service_role;

-- ── Restated with only the terminal's hold added: anw_op_wake_claim from
-- 20261201220000_anw_handsoff.sql (its latest body), anw_op_runner_reset from
-- 20261201200000_anw_runner.sql ──────────────────────────────────────────────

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
                      WHERE r.di_id = w.di_id
                        AND r.thread_root_id IS NOT DISTINCT FROM w.thread_root_id
                        AND (r.state = 'running' OR public.anw__run_held(r)))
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
    'hands_off', v_di.hands_off,
    'playbook_note_id', v_di.playbook_note_id,
    'playbook', coalesce((SELECT left(nullif(btrim(b.body_md), ''), 20000) FROM public.note_bodies b
                            JOIN public.notes n ON n.id = b.note_id AND n.deleted_at IS NULL
                           WHERE b.note_id = v_di.playbook_note_id),
                         CASE WHEN v_di.hands_off THEN public.anw__playbook_template(v_name) END),
    'timeout_minutes', least(greatest(coalesce((v_di.settings ->> 'run_timeout_minutes')::int, 20), 1), 120));
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_wake_claim(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_wake_claim(uuid, text) TO authenticated, service_role;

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
  -- A taken-over session's terminal didn't survive the restart either.
  UPDATE public.anw_runs SET terminal_open = false
   WHERE di_id = p_di_id AND runner_device = v_device AND terminal_open;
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
