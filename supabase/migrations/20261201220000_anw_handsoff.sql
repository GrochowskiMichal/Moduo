-- ANW-19 (specs/anw-v1.md decision 27; AC27–AC30): hands-off mode.
--
-- * Settings: anw_op_di_set_hands_off (creates the playbook note, decision 27),
--   anw_op_di_set_settings (the range CHECK on delegated_identities.settings
--   validates), anw_op_set_lease_minutes and anw_op_pause_all (owners and
--   admins), anw_workspace_state_get (any member reads lease and pause-all).
-- * Wakes: anw__schedule_wakes(), every minute, inserts `schedule` wakes for
--   hands-off D.I.s whose last schedule wake is older than schedule_minutes,
--   only with a runner present or a cloud trigger, and only when
--   anw__changed_since finds something new; plus one `summary` wake a day at
--   summary_at in the person's time zone.
-- * Limits, on wake insert (anw__wake_before_insert, from 20261201140000's
--   body): pause-all and a stopped thread refuse the wake; sessions per day and
--   thread turns store it with outcome 'limited' (not delivered); the thread
--   limit asks both people "Keep going?" once (anw_questions). The hourly limit
--   stays ANW-15's (the wake waits for the hour).
-- * Chat: a person's reply whose first word is "stop" stops the thread for
--   every D.I. (chat_messages.anw_stopped_at on the root). "@D.I. <Person>
--   pause|resume|stop" from that D.I.'s own person pauses, resumes or stops
--   it; from anyone else it is an ordinary mention.
-- * anw_op_wake_claim (from 20261201200000's body) also returns the playbook
--   and hands_off, for the session's first message.
-- Re-runnable.

SET LOCAL lock_timeout = '5s';

-- ── Columns ──────────────────────────────────────────────────────────────────

ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS anw_stopped_at timestamptz;
ALTER TABLE public.anw_workspace_state
  ADD COLUMN IF NOT EXISTS paused_all_at timestamptz,
  ADD COLUMN IF NOT EXISTS paused_all_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL;

-- ANW_WAKE_LIMITS (supabase/functions/_shared/contracts/vocabularies.ts).
ALTER TABLE public.anw_wakes DROP CONSTRAINT IF EXISTS anw_wakes_limited_check;
ALTER TABLE public.anw_wakes ADD CONSTRAINT anw_wakes_limited_check
  CHECK (limited IS NULL OR limited IN ('hour', 'day', 'thread'));

CREATE INDEX IF NOT EXISTS delegated_identities_hands_off
  ON public.delegated_identities (workspace_id) WHERE hands_off AND state = 'active';
CREATE INDEX IF NOT EXISTS anw_wakes_di_reason_created
  ON public.anw_wakes (di_id, reason, created_at DESC);
CREATE INDEX IF NOT EXISTS anw_runs_di_started ON public.anw_runs (di_id, started_at DESC);

-- ── Helpers ──────────────────────────────────────────────────────────────────

-- The first word of a message, lower-cased, punctuation stripped, D.I.
-- mentions removed (as anw__reply_decide matches the approve words).
CREATE OR REPLACE FUNCTION public.anw__command_word(p_body text)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  SET search_path = 'public'
AS $$
  SELECT regexp_replace(lower(coalesce(substring(btrim(
           regexp_replace(regexp_replace(coalesce(p_body, ''),
             '\[[^]]*\]\(moduo://di/[0-9A-Fa-f-]+\)', ' ', 'g'),
             'moduo://di/[0-9A-Fa-f-]+', ' ', 'g'))
         FROM '^[^[:space:]]+'), '')), '[[:punct:]]', '', 'g')
$$;
REVOKE ALL ON FUNCTION public.anw__command_word(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__command_word(text) TO service_role;

-- Did anything change for this D.I.'s person since p_since? One statement of
-- indexed EXISTS probes, each stopping at its first hit; the D.I.'s own
-- messages, activity and schedule wakes never count (no self-wake loop).
CREATE OR REPLACE FUNCTION public.anw__changed_since(p_di_id uuid, p_since timestamptz)
  RETURNS boolean
  LANGUAGE sql
  STABLE SECURITY DEFINER
  SET search_path = 'public'
AS $$
  SELECT coalesce((
    SELECT EXISTS (SELECT 1 FROM public.anw_wakes w
                    WHERE w.di_id = d.id AND w.created_at > p_since
                      AND w.reason NOT IN ('schedule', 'summary'))
        OR EXISTS (SELECT 1 FROM public.chat_messages m
                    WHERE m.channel_id IN (SELECT public.chat__readable_channel_ids(d.workspace_id, d.principal_id))
                      AND m.created_at > p_since AND m.deleted_at IS NULL
                      AND m.di_id IS DISTINCT FROM d.id)
        OR EXISTS (SELECT 1 FROM public.module_activity a
                    WHERE a.workspace_id = d.workspace_id AND a.created_at > p_since
                      AND NOT (a.actor_type = 'di' AND a.actor_id = d.id)
                      AND public.anw__person_sees(d.workspace_id, d.principal_id, a.entity_type, a.entity_id))
        OR EXISTS (SELECT 1 FROM public.tasks t
                    WHERE t.workspace_id = d.workspace_id AND t.due_on IS NOT NULL
                      AND t.due_on > (p_since AT TIME ZONE 'UTC')::date
                      AND t.due_on <= (now() AT TIME ZONE 'UTC')::date
                      AND t.assignee_id = d.principal_id AND t.deleted_at IS NULL)
      FROM public.delegated_identities d WHERE d.id = p_di_id), false)
$$;
REVOKE ALL ON FUNCTION public.anw__changed_since(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__changed_since(uuid, timestamptz) TO service_role;

-- Workspace-wide pause, read by the wake insert and the scheduler.
CREATE OR REPLACE FUNCTION public.anw__paused_all(p_workspace_id uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE SECURITY DEFINER
  SET search_path = 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.anw_workspace_state s
                  WHERE s.workspace_id = p_workspace_id AND s.paused_all_at IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION public.anw__paused_all(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__paused_all(uuid) TO service_role;

-- A member who may change workspace-wide ANW state: an owner or admin.
CREATE OR REPLACE FUNCTION public.anw__require_admin(p_workspace_id uuid)
  RETURNS uuid
  LANGUAGE plpgsql
  STABLE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
BEGIN
  -- Who first, then the switch: a non-admin doesn't learn whether ANW is on.
  IF v_me IS NULL OR public.module_api_key_id() IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM public.workspace_members m
                     WHERE m.workspace_id = p_workspace_id AND m.user_id = v_me
                       AND m.role IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'Only workspace owners and admins can change this.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(p_workspace_id);
  RETURN v_me;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__require_admin(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__require_admin(uuid) TO service_role;

-- The playbook's starting text. The note is created empty (a doc needs the
-- editor's state); until the person writes in it, a run reads this.
CREATE OR REPLACE FUNCTION public.anw__playbook_template(p_name text)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  SET search_path = 'public'
AS $$
  SELECT '# Playbook · ' || p_name || E'\n\n'
      || 'What ' || p_name || E' does on its own when hands-off is on.\n\n'
      || E'## Every wake\n- Read the D.I. channel and the Board.\n- Pick up what is new and within the mandate; start a discussion with another D.I. when it needs them.\n\n'
      || E'## Never\n- Send email or change anything outside this workspace: propose it.\n\n'
      || E'## Daily summary\n- Post "Since yesterday" in the D.I. channel: what changed, what waits for me.\n'
$$;
REVOKE ALL ON FUNCTION public.anw__playbook_template(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__playbook_template(text) TO service_role;

-- ── Settings ops ─────────────────────────────────────────────────────────────

-- Change my D.I.'s limits: the keys named change, the others stay; the
-- table's CHECK rejects an unknown key or an out-of-range value (22023 here).
CREATE OR REPLACE FUNCTION public.anw_op_di_set_settings(p_di_id uuid, p_settings jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql
  VOLATILE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di public.delegated_identities := public.anw__di_for_principal(p_di_id);
  v_next jsonb;
BEGIN
  PERFORM public.anw__guard(v_di.workspace_id);
  IF p_settings IS NULL OR jsonb_typeof(p_settings) <> 'object' OR p_settings ? 'paused_by_chat_at' THEN
    RAISE EXCEPTION 'Settings must be an object of limits.' USING ERRCODE = '22023';
  END IF;
  v_next := v_di.settings || p_settings;
  IF NOT public.anw__settings_valid(v_next) THEN
    RAISE EXCEPTION 'A limit is out of range.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.delegated_identities SET settings = v_next, updated_at = now()
   WHERE id = v_di.id RETURNING * INTO v_di;
  RETURN public.anw__di_json(v_di) || jsonb_build_object('settings', v_di.settings, 'hands_off', v_di.hands_off,
                                                          'playbook_note_id', v_di.playbook_note_id);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_di_set_settings(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_set_settings(uuid, jsonb) TO authenticated, service_role;

-- Turn hands-off on or off. On, the first time: the playbook note, in the
-- person's private space (created by them through notes_op_create).
CREATE OR REPLACE FUNCTION public.anw_op_di_set_hands_off(p_di_id uuid, p_on boolean)
  RETURNS jsonb
  LANGUAGE plpgsql
  VOLATILE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di public.delegated_identities := public.anw__di_for_principal(p_di_id);
  v_note uuid := v_di.playbook_note_id;
  v_name text;
BEGIN
  PERFORM public.anw__guard(v_di.workspace_id);
  IF p_on IS NULL THEN
    RAISE EXCEPTION 'Say on or off.' USING ERRCODE = '22023';
  END IF;
  IF p_on AND (v_note IS NULL OR NOT EXISTS (SELECT 1 FROM public.notes n WHERE n.id = v_note AND n.deleted_at IS NULL)) THEN
    v_name := public.anw__di_name(v_di.principal_id, v_di.workspace_id);
    v_note := (public.notes_op_create(v_di.workspace_id, NULL, NULL, 'Playbook · ' || v_name, '', NULL)).id;
  END IF;
  UPDATE public.delegated_identities
     SET hands_off = p_on, playbook_note_id = v_note, updated_at = now()
   WHERE id = v_di.id RETURNING * INTO v_di;
  RETURN public.anw__di_json(v_di) || jsonb_build_object('settings', v_di.settings, 'hands_off', v_di.hands_off,
                                                          'playbook_note_id', v_di.playbook_note_id);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_di_set_hands_off(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_set_hands_off(uuid, boolean) TO authenticated, service_role;

-- My D.I.'s hands-off state and limits, for Settings (only its person).
CREATE OR REPLACE FUNCTION public.anw_di_hands_off(p_di_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_di public.delegated_identities;
BEGIN
  IF public.module_api_key_id() IS NOT NULL THEN
    RAISE EXCEPTION 'Only the person a D.I. acts for reads this, in Moduo.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_di FROM public.delegated_identities d
   WHERE d.id = p_di_id AND d.principal_id = v_me AND v_me IS NOT NULL AND d.state <> 'revoked';
  IF v_di.id IS NULL THEN
    RAISE EXCEPTION 'D.I. not found.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.anw__guard(v_di.workspace_id);
  RETURN jsonb_build_object('hands_off', v_di.hands_off, 'settings', v_di.settings - 'paused_by_chat_at',
                            'playbook_note_id', v_di.playbook_note_id);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_di_hands_off(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_di_hands_off(uuid) TO authenticated, service_role;

-- Any member reads the workspace's lease length and pause-all state.
CREATE OR REPLACE FUNCTION public.anw_workspace_state_get(p_workspace_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
  s public.anw_workspace_state;
BEGIN
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(p_workspace_id);
  SELECT * INTO s FROM public.anw_workspace_state WHERE workspace_id = p_workspace_id;
  RETURN jsonb_build_object(
    'lease_minutes', coalesce(s.lease_minutes, 15),
    'paused_all_at', s.paused_all_at,
    'can_admin', EXISTS (SELECT 1 FROM public.workspace_members m
                          WHERE m.workspace_id = p_workspace_id AND m.user_id = v_me
                            AND m.role IN ('owner', 'admin')));
END;
$$;
REVOKE ALL ON FUNCTION public.anw_workspace_state_get(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_workspace_state_get(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.anw_op_set_lease_minutes(p_workspace_id uuid, p_minutes integer)
  RETURNS jsonb
  LANGUAGE plpgsql
  VOLATILE SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  PERFORM public.anw__require_admin(p_workspace_id);
  PERFORM public.anw__guard(p_workspace_id);
  IF p_minutes IS NULL OR p_minutes NOT BETWEEN 5 AND 120 THEN
    RAISE EXCEPTION 'The lease runs 5 to 120 minutes.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.anw_workspace_state (workspace_id, lease_minutes) VALUES (p_workspace_id, p_minutes)
  ON CONFLICT (workspace_id) DO UPDATE SET lease_minutes = EXCLUDED.lease_minutes, updated_at = now();
  RETURN public.anw_workspace_state_get(p_workspace_id);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_set_lease_minutes(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_set_lease_minutes(uuid, integer) TO authenticated, service_role;

-- "Pause all D.I.s": every D.I. of the workspace stops at once (running runs
-- stopped, waiting wakes closed) and takes no new wake until unpaused.
CREATE OR REPLACE FUNCTION public.anw_op_pause_all(p_workspace_id uuid, p_paused boolean)
  RETURNS jsonb
  LANGUAGE plpgsql
  VOLATILE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_me uuid := public.anw__require_admin(p_workspace_id);
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF p_paused IS NULL THEN
    RAISE EXCEPTION 'Say paused or not.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.anw_workspace_state (workspace_id, paused_all_at, paused_all_by)
  VALUES (p_workspace_id, CASE WHEN p_paused THEN now() END, CASE WHEN p_paused THEN v_me END)
  ON CONFLICT (workspace_id) DO UPDATE
    SET paused_all_at = CASE WHEN p_paused THEN coalesce(anw_workspace_state.paused_all_at, now()) END,
        paused_all_by = CASE WHEN p_paused THEN coalesce(anw_workspace_state.paused_all_by, v_me) END,
        updated_at = now();
  IF p_paused THEN
    UPDATE public.anw_runs SET state = 'stopped', ended_at = now(), error = 'All D.I.s were paused.'
     WHERE workspace_id = p_workspace_id AND state = 'running';
    UPDATE public.anw_wakes SET done_at = now(), outcome = 'paused', updated_at = now()
     WHERE workspace_id = p_workspace_id AND done_at IS NULL;
  END IF;
  RETURN public.anw_workspace_state_get(p_workspace_id);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_pause_all(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_pause_all(uuid, boolean) TO authenticated, service_role;

-- ── Wake insert: pause, stop and the day and thread limits ───────────────────

CREATE OR REPLACE FUNCTION public.anw__wake_before_insert()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di public.delegated_identities;
  v_msg public.chat_messages;
  v_asker_di public.delegated_identities;
  v_person uuid;
  v_policy text;
  v_name text;
  v_open public.anw_wakes;
  v_max integer;
  v_count integer;
  v_free timestamptz;
  v_line text;
  v_tz text;
  v_since timestamptz;
  v_to uuid;
BEGIN
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = NEW.di_id;
  IF v_di.id IS NULL OR v_di.state <> 'active' OR v_di.workspace_id <> NEW.workspace_id THEN
    RETURN NULL;
  END IF;
  -- ANW-19: "Pause all D.I.s", a thread a person stopped, and the chat
  -- command itself ("@D.I. <Person> pause|resume|stop") wake nothing.
  IF public.anw__paused_all(NEW.workspace_id) THEN
    RETURN NULL;
  END IF;
  IF NEW.thread_root_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.chat_messages m WHERE m.id = NEW.thread_root_id AND m.anw_stopped_at IS NOT NULL) THEN
    RETURN NULL;
  END IF;
  IF NEW.message_id IS NOT NULL
     AND coalesce(current_setting('anw.command_message', true), '') = NEW.message_id::text THEN
    RETURN NULL;
  END IF;

  -- Who asked: given, or the message's author (a D.I.'s message is its person's).
  IF NEW.asked_by IS NULL AND NEW.asked_by_di IS NULL AND NEW.message_id IS NOT NULL THEN
    SELECT * INTO v_msg FROM public.chat_messages WHERE id = NEW.message_id;
    NEW.asked_by_di := v_msg.di_id;
    NEW.asked_by := CASE WHEN v_msg.di_id IS NOT NULL
                         THEN (SELECT principal_id FROM public.delegated_identities WHERE id = v_msg.di_id)
                         ELSE v_msg.author_id END;
  END IF;
  -- A D.I. is never woken by its own message.
  IF NEW.asked_by_di IS NOT NULL AND NEW.asked_by_di = NEW.di_id THEN
    RETURN NULL;
  END IF;
  -- Its own schedule and summary (ANW-19) are its person's, but such a run
  -- reads what anyone wrote (the D.I. channel, the Board, items, comments):
  -- fail closed. Below, the wake holds one entry marked others = 'workspace'
  -- under Requests from others (Off reads as Answer only): reads narrow to
  -- what every other member sees (anw__wake_askers), no mail
  -- (anw_run_narrowed), and below May act no writes but chat.
  IF NEW.reason IN ('schedule', 'summary') AND NEW.asked_by IS NULL AND NEW.asked_by_di IS NULL THEN
    NEW.asked_by := v_di.principal_id;
  END IF;
  -- An asker whose account is gone (an erasure's own cascade) is no one.
  IF NEW.asked_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.asked_by) THEN
    NEW.asked_by := NULL;
    NEW.asked_by_di := NULL;
  END IF;
  v_person := NEW.asked_by;

  IF v_person IS NOT NULL AND v_person = v_di.principal_id THEN
    v_policy := 'instruction';
  ELSIF NEW.reason IN ('feedback', 'answer', 'schedule', 'summary') THEN
    -- Replies to what the D.I. itself asked or proposed: read and answer.
    v_policy := CASE WHEN v_di.requests_from_others IN ('propose', 'act')
                     THEN v_di.requests_from_others ELSE 'answer' END;
  ELSE
    v_policy := v_di.requests_from_others;
  END IF;

  IF v_policy = 'off' THEN
    v_name := coalesce(nullif(split_part(btrim(
                (SELECT display_name FROM public.profiles WHERE id = v_di.principal_id)), ' ', 1), ''), 'its person');
    v_line := public.anw__di_name(v_di.principal_id, v_di.workspace_id) || ' only takes requests from ' || v_name;
    -- Once per thread: a busy thread doesn't repeat it.
    IF NOT EXISTS (SELECT 1 FROM public.chat_messages m
                    WHERE m.parent_id = NEW.thread_root_id AND m.author_id IS NULL
                      AND m.api_key_id IS NULL AND m.body = v_line) THEN
      PERFORM public.anw__thread_line(NEW.thread_root_id, v_line);
    END IF;
    RETURN NULL;
  END IF;

  IF NEW.reason IN ('schedule', 'summary') AND v_person = v_di.principal_id AND NEW.asked_by_di IS NULL THEN
    NEW.messages := jsonb_build_array(jsonb_build_object(
      'message_id', NULL, 'reason', NEW.reason, 'asked_by', NULL, 'asked_by_di', NULL,
      'others', 'workspace',
      'policy', CASE WHEN v_di.requests_from_others IN ('propose', 'act') THEN v_di.requests_from_others
                     ELSE 'answer' END,
      'at', now()));
  ELSE
    NEW.messages := jsonb_build_array(jsonb_build_object(
      'message_id', NEW.message_id, 'reason', NEW.reason, 'asked_by', NEW.asked_by,
      'asked_by_di', NEW.asked_by_di, 'policy', v_policy, 'at', now()));
  END IF;


  -- Coalesce into the thread's unclaimed wake.
  IF NEW.thread_root_id IS NOT NULL THEN
    SELECT * INTO v_open FROM public.anw_wakes
     WHERE di_id = NEW.di_id AND thread_root_id = NEW.thread_root_id
       AND claimed_at IS NULL AND done_at IS NULL
     FOR UPDATE;
    IF v_open.id IS NOT NULL THEN
      UPDATE public.anw_wakes
         SET messages = messages || NEW.messages,
             message_id = coalesce(NEW.message_id, message_id),
             updated_at = now()
       WHERE id = v_open.id;
      RETURN NULL;
    END IF;
  END IF;

  -- ANW-19: sessions per day. Over it, the wake is stored, limited, not delivered.
  v_max := coalesce((v_di.settings ->> 'max_sessions_per_day')::integer, 100);
  -- A cloud run writes no anw_runs row: its claimed wakes count instead.
  SELECT count(*) INTO v_count FROM (
    SELECT 1 FROM public.anw_runs r
     WHERE r.di_id = NEW.di_id AND r.started_at > now() - interval '1 day'
    UNION ALL
    SELECT 1 FROM public.anw_wakes cw
     WHERE cw.di_id = NEW.di_id AND cw.claimed_by_runner = 'cloud' AND cw.claimed_at > now() - interval '1 day'
    LIMIT v_max) x;
  IF v_count >= v_max THEN
    NEW.limited := 'day';
    NEW.outcome := 'limited';
    NEW.done_at := now();
    RETURN NEW;
  END IF;

  -- ANW-19: turns in one thread, counted since the last "Keep going?" yes.
  IF NEW.thread_root_id IS NOT NULL THEN
    v_max := coalesce((v_di.settings ->> 'max_thread_turns')::integer, 20);
    SELECT max(q.answered_at) INTO v_since FROM public.anw_questions q
      JOIN public.chat_messages qm ON qm.id = q.message_id
     WHERE q.di_id = v_di.id AND qm.parent_id = NEW.thread_root_id
       AND q.question = 'Keep going?' AND q.answer_option = 1;
    SELECT count(*) INTO v_count FROM (
      SELECT 1 FROM public.anw_runs r
       WHERE r.di_id = NEW.di_id AND r.thread_root_id = NEW.thread_root_id
         AND r.started_at > coalesce(v_since, '-infinity'::timestamptz)
      UNION ALL
      SELECT 1 FROM public.anw_wakes cw
       WHERE cw.di_id = NEW.di_id AND cw.thread_root_id = NEW.thread_root_id AND cw.claimed_by_runner = 'cloud'
         AND cw.claimed_at > coalesce(v_since, '-infinity'::timestamptz)
      LIMIT v_max) x;
    IF v_count >= v_max THEN
      NEW.limited := 'thread';
      NEW.outcome := 'limited';
      NEW.done_at := now();
      -- Ask both people once: the D.I.'s person and whoever asked.
      IF NOT EXISTS (SELECT 1 FROM public.anw_questions q
                       JOIN public.chat_messages qm ON qm.id = q.message_id
                      WHERE q.di_id = v_di.id AND qm.parent_id = NEW.thread_root_id
                        AND q.question = 'Keep going?' AND q.state = 'open') THEN
        v_name := public.anw__di_name(v_di.principal_id, v_di.workspace_id);
        PERFORM public.anw__thread_line(NEW.thread_root_id,
          v_name || ' reached ' || v_max || ' turns in this thread. Keep going? Reply yes or no.');
        FOREACH v_to IN ARRAY ARRAY(SELECT DISTINCT u FROM unnest(ARRAY[v_di.principal_id, v_person]) u
                                      WHERE u IS NOT NULL
                                        AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u)) LOOP
          INSERT INTO public.anw_questions
            (workspace_id, di_id, asked_by, addressed_to, question, options, message_id)
          VALUES (v_di.workspace_id, v_di.id, v_di.principal_id, v_to, 'Keep going?',
                  '["Yes", "No"]'::jsonb,
                  (SELECT m.id FROM public.chat_messages m
                    WHERE m.parent_id = NEW.thread_root_id AND m.author_id IS NULL AND m.api_key_id IS NULL
                    ORDER BY m.created_at DESC, m.id DESC LIMIT 1));
        END LOOP;
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  -- Every wake counts toward the D.I.'s hourly limit; past it, it waits.
  v_max := coalesce((v_di.settings ->> 'max_wakes_per_hour')::integer, 8);
  SELECT count(*), min(created_at) + interval '1 hour'
    INTO v_count, v_free
    FROM (SELECT created_at FROM public.anw_wakes
           WHERE di_id = NEW.di_id AND created_at > now() - interval '1 hour'
             AND limited IS DISTINCT FROM 'day' AND limited IS DISTINCT FROM 'thread'
           ORDER BY created_at DESC LIMIT v_max) w;
  IF v_count >= v_max THEN
    NEW.not_before := greatest(v_free, now());
    NEW.limited := 'hour';
    -- In its person's time zone when they set one (Time & region), else UTC.
    v_tz := (SELECT p.time_zone FROM public.user_preferences p WHERE p.user_id = v_di.principal_id);
    IF v_tz IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = v_tz) THEN
      v_tz := NULL;
    END IF;
    PERFORM public.anw__thread_line(NEW.thread_root_id,
      public.anw__di_name(v_di.principal_id, v_di.workspace_id)
      || ' reached its hourly limit; it will pick this up at '
      || to_char(NEW.not_before AT TIME ZONE coalesce(v_tz, 'UTC'), 'HH24:MI')
      || CASE WHEN v_tz IS NULL THEN ' UTC' ELSE '' END);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__wake_before_insert() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__wake_before_insert() TO service_role;

-- ── Chat: "stop" in a thread, and pause/resume/stop to a D.I. ────────────────

CREATE OR REPLACE FUNCTION public.anw__chat_command()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_word text := public.anw__command_word(NEW.body);
  v_root uuid := coalesce(NEW.parent_id, NEW.id);
  v_bypass text;
  v_name text;
  v_stopped integer;
  d public.delegated_identities;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR v_word NOT IN ('stop', 'pause', 'resume')
     OR NOT public.anw__workspace_enabled(NEW.workspace_id) THEN
    RETURN NULL;
  END IF;

  -- "@D.I. <Person> pause|resume|stop" from that D.I.'s own person.
  IF strpos(NEW.body, 'moduo://di/') > 0 THEN
    FOR d IN
      SELECT di.* FROM public.chat__body_refs(NEW.body) b
        JOIN public.delegated_identities di
          ON di.id = b.ref_id AND di.workspace_id = NEW.workspace_id AND di.state <> 'revoked'
       WHERE b.ref_type = 'di' AND di.principal_id = NEW.author_id
    LOOP
      PERFORM set_config('anw.command_message', NEW.id::text, true);
      v_name := public.anw__di_name(d.principal_id, d.workspace_id);
      IF v_word = 'pause' THEN
        UPDATE public.delegated_identities
           SET state = 'paused', updated_at = now(),
               settings = settings || jsonb_build_object('paused_by_chat_at', now())
         WHERE id = d.id;
        PERFORM public.anw__thread_line(v_root, v_name || ' is paused. Write "resume" to it to start again.');
      ELSIF v_word = 'resume' THEN
        UPDATE public.delegated_identities
           SET state = 'active', updated_at = now(), settings = settings - 'paused_by_chat_at'
         WHERE id = d.id;
        PERFORM public.anw__thread_line(v_root, v_name || ' is back on.');
      ELSE
        UPDATE public.anw_runs SET state = 'stopped', ended_at = now(), error = 'Stopped by its person.'
         WHERE di_id = d.id AND state = 'running';
        UPDATE public.anw_wakes SET done_at = now(), outcome = 'stopped', updated_at = now()
         WHERE di_id = d.id AND done_at IS NULL AND claimed_at IS NOT NULL;
        PERFORM public.anw__thread_line(v_root, v_name || ' stopped its running session.');
      END IF;
    END LOOP;
    RETURN NULL;
  END IF;

  -- A person's reply "stop" ends a D.I. thread for every D.I.
  IF v_word = 'stop' AND NEW.parent_id IS NOT NULL
     AND (EXISTS (SELECT 1 FROM public.anw_wakes w WHERE w.thread_root_id = v_root)
          OR EXISTS (SELECT 1 FROM public.chat_messages m
                      WHERE (m.id = v_root OR m.parent_id = v_root) AND m.di_id IS NOT NULL)) THEN
    v_bypass := current_setting('share.bypass', true);
    PERFORM set_config('share.bypass', '1', true);
    UPDATE public.chat_messages SET anw_stopped_at = now()
     WHERE id = v_root AND anw_stopped_at IS NULL;
    -- Read before the PERFORM below resets FOUND: a second "stop" says nothing.
    GET DIAGNOSTICS v_stopped = ROW_COUNT;
    PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
    IF v_stopped > 0 THEN
      UPDATE public.anw_runs SET state = 'stopped', ended_at = now(), error = 'The thread was stopped.'
       WHERE thread_root_id = v_root AND state = 'running';
      UPDATE public.anw_wakes SET done_at = now(), outcome = 'stopped', updated_at = now()
       WHERE thread_root_id = v_root AND done_at IS NULL;
      PERFORM public.anw__thread_line(v_root, 'Stopped. No D.I. will continue this thread.');
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__chat_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__chat_command() TO service_role;
-- Named to fire before anw_message_wakes and anw_reply_decide (AFTER triggers run in name order).
DROP TRIGGER IF EXISTS anw_0_chat_command ON public.chat_messages;
CREATE TRIGGER anw_0_chat_command AFTER INSERT ON public.chat_messages
  FOR EACH ROW
  -- Only what the person wrote in the app: a key (a connection, a D.I. session) never commands.
  WHEN (NEW.kind = 'message' AND NEW.author_id IS NOT NULL AND NEW.di_id IS NULL AND NEW.api_key_id IS NULL
        AND NEW.body ~* '\m(stop|pause|resume)\M')
  EXECUTE FUNCTION public.anw__chat_command();

-- ── "Keep going?": answered by a Reply in the thread ────────────────────────

-- The thread turn limit asks each person with a server line in the thread
-- (one anw_questions row per person, decision 27). A person's reply in that
-- thread whose first word is yes/ok/approve/tak (or "1") or no/reject/nie (or
-- "2") answers their open "Keep going?" (as anw__reply_decide's words); the
-- other person's closes with it. Anything else is an ordinary message.
CREATE OR REPLACE FUNCTION public.anw__keep_going_reply()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_word text := public.anw__command_word(NEW.body);
  v_pick smallint;
  v_q public.anw_questions;
  v_di public.delegated_identities;
  v_name text;
BEGIN
  v_pick := CASE WHEN v_word IN ('yes', 'ok', 'okay', 'approve', 'tak', '1') THEN 1
                 WHEN v_word IN ('no', 'reject', 'nie', '2') THEN 2 END;
  IF v_pick IS NULL OR NEW.deleted_at IS NOT NULL OR NOT public.anw__workspace_enabled(NEW.workspace_id) THEN
    RETURN NULL;
  END IF;
  -- Every open "Keep going?" of the thread, locked in id order first: two
  -- people answering at once wait for each other instead of deadlocking.
  PERFORM 1 FROM public.anw_questions q
    JOIN public.chat_messages qm ON qm.id = q.message_id
   WHERE qm.parent_id = NEW.parent_id AND qm.author_id IS NULL
     AND q.question = 'Keep going?' AND q.state = 'open'
   ORDER BY q.id
     FOR UPDATE OF q;
  FOR v_q IN
    SELECT q.* FROM public.anw_questions q
      JOIN public.chat_messages qm ON qm.id = q.message_id
     WHERE qm.parent_id = NEW.parent_id AND qm.author_id IS NULL
       AND q.question = 'Keep going?' AND q.state = 'open' AND q.addressed_to = NEW.author_id
     ORDER BY q.created_at, q.id
  LOOP
    -- The other person's question closes first, so this answer's wake isn't
    -- asked again.
    UPDATE public.anw_questions q SET state = 'cancelled', updated_at = clock_timestamp()
     WHERE q.di_id = v_q.di_id AND q.state = 'open' AND q.id <> v_q.id AND q.question = 'Keep going?'
       AND q.message_id IN (SELECT m.id FROM public.chat_messages m
                             WHERE m.parent_id = NEW.parent_id AND m.author_id IS NULL);
    -- Answered: anw__question_answer_wake wakes the D.I. on a yes.
    UPDATE public.anw_questions
       SET state = 'answered', answer_option = v_pick, answer = v_q.options ->> (v_pick - 1),
           answered_by = NEW.author_id, answered_at = clock_timestamp(), updated_at = clock_timestamp()
     WHERE id = v_q.id;
    SELECT * INTO v_di FROM public.delegated_identities WHERE id = v_q.di_id;
    v_name := public.anw__di_name(v_di.principal_id, v_di.workspace_id);
    PERFORM public.anw__thread_line(NEW.parent_id,
      CASE WHEN v_pick = 1 THEN v_name || ' keeps going.' ELSE v_name || ' stops here.' END);
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__keep_going_reply() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__keep_going_reply() TO service_role;
-- Named to fire before anw_message_wakes (a "yes @D.I." reply is let through first).
DROP TRIGGER IF EXISTS anw_0_keep_going ON public.chat_messages;
CREATE TRIGGER anw_0_keep_going AFTER INSERT ON public.chat_messages
  FOR EACH ROW
  WHEN (NEW.parent_id IS NOT NULL AND NEW.kind = 'message' AND NEW.author_id IS NOT NULL
        AND NEW.di_id IS NULL AND NEW.api_key_id IS NULL AND NEW.author_kind = 'user'
        AND NEW.body ~* '\m(yes|ok|okay|approve|tak|no|reject|nie|1|2)\M')
  EXECUTE FUNCTION public.anw__keep_going_reply();

-- 20261201140000's body: the wake goes to the question's thread (a "Keep
-- going?" line is a reply in it), and a "Keep going?" no wakes nothing.
CREATE OR REPLACE FUNCTION public.anw__question_answer_wake()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_msg public.chat_messages;
BEGIN
  SELECT * INTO v_msg FROM public.chat_messages WHERE id = NEW.message_id;
  IF v_msg.parent_id IS NOT NULL AND v_msg.author_id IS NULL AND NEW.question = 'Keep going?'
     AND NEW.answer_option IS DISTINCT FROM 1 THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.anw_wakes (workspace_id, di_id, reason, thread_root_id, message_id, asked_by)
  VALUES (NEW.workspace_id, NEW.di_id, 'answer', coalesce(v_msg.parent_id, NEW.message_id),
          NEW.message_id, NEW.answered_by);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__question_answer_wake() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__question_answer_wake() TO service_role;

-- ── Schedule and summary runs narrow (fail closed) ──────────────────────────

-- 20261201140000's body; a wake entry marked others = 'workspace' (its own
-- schedule or summary) counts every other member of the workspace as an
-- asker, so the run reads only what all of them see.
CREATE OR REPLACE FUNCTION public.anw__wake_askers(p_wake_id uuid)
  RETURNS uuid[]
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  RETURN coalesce((
    SELECT array_agg(DISTINCT x.a) FROM (
      SELECT (e ->> 'asked_by')::uuid AS a
        FROM public.anw_wakes w
        JOIN public.delegated_identities d ON d.id = w.di_id
       CROSS JOIN LATERAL jsonb_array_elements(w.messages) e
       WHERE w.id = p_wake_id
         AND coalesce(e ->> 'policy', '') <> 'instruction'
         AND coalesce(e ->> 'asked_by', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         AND (e ->> 'asked_by')::uuid <> d.principal_id
      UNION
      SELECT u.id
        FROM public.anw_wakes w
        JOIN public.delegated_identities d ON d.id = w.di_id
       CROSS JOIN LATERAL (SELECT wm.user_id AS id FROM public.workspace_members wm WHERE wm.workspace_id = w.workspace_id
                           UNION SELECT ws.owner_id FROM public.workspaces ws WHERE ws.id = w.workspace_id) u
       WHERE w.id = p_wake_id AND u.id IS NOT NULL AND u.id <> d.principal_id
         AND w.messages @> '[{"others": "workspace"}]'::jsonb
    ) x), '{}'::uuid[]);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__wake_askers(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__wake_askers(uuid) TO service_role;

-- 20261201140500's body: also narrowed (no mail) whenever the run holds any
-- rule other than its person's instruction, even with no other member (a
-- schedule run in a workspace of one, an asker erased since).
CREATE OR REPLACE FUNCTION public.anw_run_narrowed(p_workspace_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  RETURN cardinality(public.anw__run_askers()) > 0 OR public.anw__run_policy() IS NOT NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw_run_narrowed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_run_narrowed(uuid) TO service_role;

-- 20261201140000's body: an act under its own schedule is no one's request.
CREATE OR REPLACE FUNCTION public.anw__wake_asked_by(p_di_id uuid)
  RETURNS TABLE(o_asked_by uuid, o_asked_by_di uuid, o_label text)
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_wake uuid;
  e jsonb;
BEGIN
  BEGIN
    v_wake := nullif(coalesce(current_setting('request.headers', true), '{}')::jsonb ->> 'x-moduo-wake-id', '')::uuid;
  EXCEPTION WHEN OTHERS THEN
    RETURN;
  END;
  IF v_wake IS NULL THEN
    RETURN;
  END IF;
  SELECT m INTO e
    FROM public.anw_wakes w, jsonb_array_elements(w.messages) m
   WHERE w.id = v_wake AND w.di_id = p_di_id AND m ->> 'policy' = 'act'
     -- ANW-19: its own schedule under May act is no one's request.
     AND m ->> 'others' IS NULL
   ORDER BY (m ->> 'at') DESC
   LIMIT 1;
  IF e IS NULL THEN
    RETURN;
  END IF;
  o_asked_by := nullif(e ->> 'asked_by', '')::uuid;
  o_asked_by_di := nullif(e ->> 'asked_by_di', '')::uuid;
  o_label := CASE
    WHEN o_asked_by_di IS NOT NULL THEN
      (SELECT public.anw__di_name(d.principal_id, d.workspace_id) FROM public.delegated_identities d WHERE d.id = o_asked_by_di)
    ELSE (SELECT nullif(btrim(p.display_name), '') FROM public.profiles p WHERE p.id = o_asked_by) END;
  o_label := coalesce(o_label, 'someone');
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__wake_asked_by(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__wake_asked_by(uuid) TO service_role;

-- ── chat_op_agent_post: a D.I. replies in the summary thread ────────────────

-- The live body (20261201020000, gated by 20261201130000); only the "needs a
-- type" rule changes: in Moduo's own summary thread (no item, so no type) a
-- D.I. replies untyped.
CREATE OR REPLACE FUNCTION public.chat_op_agent_post(p_workspace_id uuid, p_channel_id uuid, p_body text, p_parent_id uuid DEFAULT NULL::uuid, p_act text DEFAULT NULL::text, p_topic_type text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_addressed_di uuid DEFAULT NULL::uuid)
 RETURNS chat_messages
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- p_parent_id: the message this answers (its chain's root reads as before).
  v_key uuid := public.module_api_key_id();
  v_actor record;
  v_label text;
  v_channel public.chat_channels;
  v_channel_id uuid := p_channel_id;
  v_quoted public.chat_messages;
  v_root public.chat_messages;
  v_root_id uuid;
  v_msg public.chat_messages;
  v_body text := coalesce(p_body, '');
  v_stored text;
  v_people uuid[];
  v_teams uuid[];
  v_everyone boolean;
  -- ANW-7: a typed message, and the D.I. the key is bound to.
  v_act text := nullif(lower(btrim(coalesce(p_act, ''))), '');
  v_typed boolean := p_act IS NOT NULL OR p_topic_type IS NOT NULL OR p_topic_id IS NOT NULL
                     OR p_addressed_di IS NOT NULL;
  v_di uuid := public.perm_di_id();
  v_topic_type text := p_topic_type;
  v_topic_id uuid := p_topic_id;
BEGIN
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'Only an API key can post as an app.' USING ERRCODE = '42501';
  END IF;
  -- An active D.I. posts in the D.I. channel whatever its Chat mandate (its
  -- person's Chat access and the key's scope still apply): the cap reads this
  -- transaction-local mark (anw__key_mandate_cap), cleared after the insert.
  IF v_di IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.chat_channels c
        WHERE c.anw_room
          AND c.id = coalesce(p_channel_id,
                              (SELECT q.channel_id FROM public.chat_messages q WHERE q.id = p_parent_id))) THEN
    PERFORM set_config('anw.room_post', v_di::text, true);
  END IF;
  v_actor := public.chat__key_actor('edit');
  IF p_workspace_id IS DISTINCT FROM v_actor.workspace_id THEN
    RAISE EXCEPTION 'This API key belongs to another workspace.' USING ERRCODE = '42501';
  END IF;

  -- A reply may name only what it answers; the conversation is that message's.
  IF p_parent_id IS NOT NULL THEN
    SELECT * INTO v_quoted FROM public.chat_messages
     WHERE id = p_parent_id AND workspace_id = v_actor.workspace_id;
    IF v_quoted.id IS NULL OR v_quoted.deleted_at IS NOT NULL
       OR (v_channel_id IS NOT NULL AND v_quoted.channel_id <> v_channel_id)
       OR NOT public.chat__key_reads_channel(v_quoted.channel_id, v_actor.creator, v_actor.private_ok) THEN
      RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
    END IF;
    v_channel_id := v_quoted.channel_id;
  END IF;

  SELECT * INTO v_channel FROM public.chat_channels
   WHERE id = v_channel_id AND workspace_id = v_actor.workspace_id;
  -- The channel gates every post through a key passes (chat__agent_post_gate).
  PERFORM public.chat__agent_post_gate(v_channel.id, v_actor.creator, v_actor.private_ok);

  -- ANW-7: the D.I. channel and typed messages are ANW's; with ANW off the
  -- channel is hidden and takes no posts.
  IF (v_typed OR v_channel.anw_room) AND NOT public.anw__workspace_enabled(v_channel.workspace_id) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  IF v_typed AND NOT v_channel.anw_room THEN
    RAISE EXCEPTION 'Typed messages go only in the D.I. channel.' USING ERRCODE = '22023';
  END IF;
  IF v_typed AND v_di IS NULL THEN
    RAISE EXCEPTION 'Only a D.I. posts typed messages.' USING ERRCODE = '42501';
  END IF;
  -- In the D.I. channel a D.I. writes only typed messages, each thread about one item.
  IF v_channel.anw_room AND v_di IS NOT NULL THEN
    IF v_quoted.id IS NULL AND (p_topic_type IS NULL OR p_topic_id IS NULL) THEN
      RAISE EXCEPTION 'A D.I. thread is about one item: give the item''s type and id.' USING ERRCODE = '22023';
    END IF;
    -- ANW-19: an untyped reply in the day's "Since yesterday" thread, which
    -- Moduo opened (no author, no key, no item), is the one exception.
    IF v_act IS NULL
       AND NOT (v_quoted.id IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.chat_messages r
          WHERE r.id = coalesce(v_quoted.parent_id, v_quoted.id) AND r.parent_id IS NULL
            AND r.author_id IS NULL AND r.api_key_id IS NULL AND r.topic_id IS NULL)) THEN
      RAISE EXCEPTION 'A D.I. message here needs a type (OPEN, ASK, ANSWER, INFORM, PROPOSE, OBJECT, AGREE, COMMIT, REVIEW or HANDOFF).'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_act IS NOT NULL
     AND v_act NOT IN ('open', 'ask', 'answer', 'inform', 'propose', 'object', 'agree', 'commit', 'review', 'handoff') THEN
    RAISE EXCEPTION 'Unknown message type "%".', p_act USING ERRCODE = '22023';
  END IF;
  IF (p_topic_type IS NULL) <> (p_topic_id IS NULL) THEN
    RAISE EXCEPTION 'A D.I. thread is about one item: give the item''s type and id.' USING ERRCODE = '22023';
  END IF;
  IF p_topic_type IS NOT NULL AND p_topic_type NOT IN ('task', 'event', 'note', 'bucket') THEN
    RAISE EXCEPTION 'A D.I. thread is about a task, event, note or project.' USING ERRCODE = '22023';
  END IF;
  IF p_addressed_di IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.delegated_identities d
        WHERE d.id = p_addressed_di AND d.workspace_id = v_channel.workspace_id AND d.state = 'active') THEN
    RAISE EXCEPTION 'Address a message to a live D.I. of this workspace.' USING ERRCODE = '22023';
  END IF;

  -- A person's send's rules, on what's typed and on what's stored: apps write
  -- v1's markup (<@USER_ID>, **bold**), the stored form is v2's.
  PERFORM public.chat__check_body(v_body);
  v_stored := public.chat__v1_to_v2(v_body);
  PERFORM public.chat__check_body(v_stored);

  -- A reply joins the chain of what it answers (as chat_op_send does): the
  -- quoted message and its root locked in id order, then read again.
  IF v_quoted.id IS NOT NULL THEN
    IF v_quoted.kind <> 'message' THEN
      RAISE EXCEPTION 'Only a message can be replied to.' USING ERRCODE = '22023';
    END IF;
    v_root_id := coalesce(v_quoted.parent_id, v_quoted.id);
    PERFORM 1 FROM public.chat_messages
     WHERE id IN (v_quoted.id, v_root_id)
     ORDER BY id FOR UPDATE;
    SELECT * INTO v_quoted FROM public.chat_messages WHERE id = p_parent_id;
    SELECT * INTO v_root FROM public.chat_messages WHERE id = coalesce(v_quoted.parent_id, v_quoted.id);
    IF v_quoted.channel_id <> v_channel.id OR v_quoted.deleted_at IS NOT NULL
       OR v_root.id IS NULL OR v_root.channel_id <> v_channel.id THEN
      RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
    END IF;
    IF v_root.id <> v_root_id OR v_root.parent_id IS NOT NULL THEN
      RAISE EXCEPTION 'That conversation just changed. Try again.' USING ERRCODE = '40001';
    END IF;
  END IF;

  -- ANW-7: a typed reply is about its thread's item; a root names its own.
  IF v_act IS NOT NULL THEN
    IF v_root.topic_id IS NOT NULL THEN
      IF p_topic_id IS NOT NULL
         AND (p_topic_id <> v_root.topic_id OR p_topic_type <> v_root.topic_type) THEN
        RAISE EXCEPTION 'A D.I. thread stays about one item.' USING ERRCODE = '22023';
      END IF;
      v_topic_type := v_root.topic_type;
      v_topic_id := v_root.topic_id;
    ELSIF v_topic_id IS NULL THEN
      RAISE EXCEPTION 'A D.I. thread is about one item: give the item''s type and id.' USING ERRCODE = '22023';
    END IF;
    -- Never a thread about an item its person can't see (one answer for
    -- missing and hidden).
    IF NOT public.perm_can_see_entity(v_channel.workspace_id, v_topic_type, v_topic_id) THEN
      RAISE EXCEPTION 'That item isn''t there.' USING ERRCODE = 'P0002';
    END IF;
  ELSE
    v_topic_type := NULL;
    v_topic_id := NULL;
  END IF;

  -- Who it mentions, as a person's send reads it: @channel only if the creator may.
  SELECT mt.people, mt.teams, mt.everyone INTO v_people, v_teams, v_everyone
    FROM public.chat__read_mentions(v_channel, v_stored, v_actor.creator) mt;

  SELECT k.name INTO v_label FROM public.workspace_api_keys k WHERE k.id = v_key;

  INSERT INTO public.chat_messages
    (workspace_id, channel_id, parent_id, reply_to_id, author_id, author_kind, author_label, api_key_id,
     body, format_version, mentioned_user_ids, mentioned_team_ids, mentions_everyone,
     di_act, topic_type, topic_id, addressed_di)
  VALUES
    (v_channel.workspace_id, v_channel.id, v_root.id, v_quoted.id, v_actor.creator, 'api_key',
     left(coalesce(nullif(btrim(v_label), ''), 'An app'), 80), v_key,
     v_stored, 2, v_people, v_teams, v_everyone,
     v_act, v_topic_type, v_topic_id, p_addressed_di)
  RETURNING * INTO v_msg;

  IF v_root.id IS NOT NULL THEN
    UPDATE public.chat_messages
       SET reply_count = reply_count + 1,
           last_reply_at = v_msg.created_at,
           reply_user_ids = (
             SELECT coalesce(array_agg(u), '{}') FROM (
               SELECT u FROM unnest(array[v_actor.creator] || array_remove(reply_user_ids, v_actor.creator))
                        WITH ORDINALITY t(u, o)
                ORDER BY o LIMIT 5) s)
     WHERE id = v_root.id
    RETURNING * INTO v_root;
    PERFORM public.chat__reopen_chain(v_root, v_actor.creator, v_msg.created_at);
  END IF;
  UPDATE public.chat_channels SET last_message_at = v_msg.created_at
   WHERE id = v_channel.id AND (last_message_at IS NULL OR last_message_at < v_msg.created_at);

  -- Its references show "Mentioned in" (CV-10), as its creator may see them.
  PERFORM public.chat__link_mentions(v_msg, v_actor.creator);
  -- Catch up, the bell and devices (CV-5). The creator's read mark stays: a
  -- post through a key is new to them too.
  PERFORM public.chat__fan_out(v_msg, v_channel, v_actor.creator);
  PERFORM set_config('anw.room_post', '', true);
  RETURN v_msg;
END;
$function$;
REVOKE ALL ON FUNCTION public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid) TO service_role;

-- ── The scheduler ────────────────────────────────────────────────────────────

-- Opens the day's "Since yesterday" thread for a D.I. in the D.I. channel,
-- posted by Moduo; NULL when there is no channel or chat refuses the post
-- (the scheduler goes on with the next D.I.).
CREATE OR REPLACE FUNCTION public.anw__summary_thread(p_di public.delegated_identities)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_channel uuid;
  v_id uuid;
  v_person text;
  v_bypass text;
  v_claims text;
  v_sub text;
BEGIN
  SELECT c.id INTO v_channel FROM public.chat_channels c
   WHERE c.workspace_id = p_di.workspace_id AND c.anw_room AND c.deleted_at IS NULL;
  IF v_channel IS NULL THEN
    RETURN NULL;
  END IF;
  v_person := coalesce(nullif(split_part(btrim(
                (SELECT display_name FROM public.profiles WHERE id = p_di.principal_id)), ' ', 1), ''), 'its person');
  v_bypass := current_setting('share.bypass', true);
  v_claims := current_setting('request.jwt.claims', true);
  v_sub := current_setting('request.jwt.claim.sub', true);
  PERFORM set_config('share.bypass', '1', true);
  -- Posted by Moduo for the D.I.'s person, who answers for it: chat's guard
  -- checks their right to post here (the cron has no caller of its own).
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_di.principal_id, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_di.principal_id::text, true);
  BEGIN
    INSERT INTO public.chat_messages
      (workspace_id, channel_id, author_id, author_kind, author_label, body, format_version, created_at)
    VALUES
      (p_di.workspace_id, v_channel, NULL, 'api_key', 'Moduo',
       'Since yesterday · ' || public.anw__di_name(p_di.principal_id, p_di.workspace_id)
         || ': what changed and what waits for ' || v_person || '.', 2, clock_timestamp())
    RETURNING id INTO v_id;
    UPDATE public.chat_channels SET last_message_at = clock_timestamp() WHERE id = v_channel;
  EXCEPTION WHEN OTHERS THEN
    v_id := NULL;
  END;
  PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__summary_thread(public.delegated_identities) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__summary_thread(public.delegated_identities) TO service_role;


CREATE OR REPLACE FUNCTION public.anw__schedule_wakes(p_now timestamptz DEFAULT now())
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  d public.delegated_identities;
  v_tz text;
  v_local timestamp;
  v_last timestamptz;
  v_since timestamptz;
  v_n integer := 0;
  v_wake public.anw_wakes;
  v_root uuid;
BEGIN
  FOR d IN
    SELECT di.* FROM public.delegated_identities di
     WHERE di.hands_off AND di.state = 'active'
       AND public.anw__workspace_enabled(di.workspace_id)
       AND NOT public.anw__paused_all(di.workspace_id)
       AND (EXISTS (SELECT 1 FROM public.anw_runner_presence pr
                     WHERE pr.di_id = di.id AND pr.last_seen_at > p_now - interval '2 minutes')
            OR EXISTS (SELECT 1 FROM public.anw_cloud_triggers t WHERE t.di_id = di.id))
  LOOP
    -- One "Since yesterday" summary a day, at summary_at in the person's zone.
    v_tz := (SELECT p.time_zone FROM public.user_preferences p WHERE p.user_id = d.principal_id);
    IF v_tz IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = v_tz) THEN
      v_tz := 'UTC';
    END IF;
    v_local := p_now AT TIME ZONE v_tz;
    IF v_local::time >= coalesce(d.settings ->> 'summary_at', '08:00')::time
       AND NOT EXISTS (SELECT 1 FROM public.anw_wakes w
                        WHERE w.di_id = d.id AND w.reason = 'summary'
                          AND w.created_at >= (v_local::date::timestamp AT TIME ZONE v_tz)) THEN
      INSERT INTO public.anw_wakes (workspace_id, di_id, reason) VALUES (d.workspace_id, d.id, 'summary')
      RETURNING * INTO v_wake;
      -- The summary has its own thread, opened by Moduo (a D.I. starts no
      -- thread in the D.I. channel without an item): the run, desktop or
      -- cloud, answers in it.
      IF v_wake.id IS NOT NULL AND v_wake.done_at IS NULL THEN
        v_root := public.anw__summary_thread(d);
        IF v_root IS NOT NULL THEN
          UPDATE public.anw_wakes SET thread_root_id = v_root, message_id = v_root, updated_at = now()
           WHERE id = v_wake.id;
        END IF;
      END IF;
      v_n := v_n + 1;
    END IF;

    -- Schedule wakes need a runner on a computer: the cloud fallback answers
    -- threads and gets no playbook.
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.anw_runner_presence pr
                               WHERE pr.di_id = d.id AND pr.last_seen_at > p_now - interval '2 minutes');

    -- A schedule wake when the interval passed, none waits, and something changed.
    SELECT max(w.created_at) INTO v_last FROM public.anw_wakes w
     WHERE w.di_id = d.id AND w.reason = 'schedule';
    CONTINUE WHEN v_last IS NOT NULL
              AND v_last > p_now - make_interval(mins => coalesce((d.settings ->> 'schedule_minutes')::int, 15));
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.anw_wakes w
                           WHERE w.di_id = d.id AND w.reason = 'schedule' AND w.done_at IS NULL);
    SELECT max(r.started_at) INTO v_since FROM public.anw_runs r WHERE r.di_id = d.id;
    v_since := coalesce(greatest(v_since, v_last), v_last, p_now - interval '1 day');
    CONTINUE WHEN NOT public.anw__changed_since(d.id, v_since);
    INSERT INTO public.anw_wakes (workspace_id, di_id, reason) VALUES (d.workspace_id, d.id, 'schedule');
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__schedule_wakes(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__schedule_wakes(timestamptz) TO service_role;

SELECT cron.schedule('anw-handsoff-wake', '* * * * *', $job$SELECT public.anw__schedule_wakes()$job$);

-- ── Claim: the playbook and hands-off travel with the wake ───────────────────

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
