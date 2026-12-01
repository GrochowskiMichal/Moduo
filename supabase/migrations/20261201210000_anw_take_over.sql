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
-- Additive and re-runnable. Builds on 20261201200000_anw_runner.sql.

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
  UPDATE public.anw_runs SET state = 'taken_over', ended_at = now(), error = NULL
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
