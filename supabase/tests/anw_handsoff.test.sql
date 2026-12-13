-- ANW-19 (specs/anw-v1.md decision 27; AC27–AC30): hands-off mode.
--
-- Cast: O owns W (Duo, chat on, ANW on). M and N are admins with D.I.s; X is a
-- member without one. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N', 'X']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Maciej Mazur' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Nora Ng' WHERE id = test.id('N');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'ANW on');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'admin'),
  (test.id('W'), test.id('X'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_handsoff.test.sql')
ON CONFLICT DO NOTHING;

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;
-- A key call's single value, or '<sqlstate> <message>' (as anw_wakes.test.sql).
CREATE FUNCTION test.key_val(p_key text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  PERFORM set_config('request.headers', jsonb_build_object('x-moduo-key-id', test.ref(p_key))::text, true);
  SET LOCAL ROLE service_role;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.headers', '{}', true);
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.headers', '{}', true);
  RETURN SQLSTATE || ' ' || SQLERRM;
END;
$$;
CREATE FUNCTION test.di(p_who text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.delegated_identities
   WHERE workspace_id = test.id('W') AND principal_id = test.id(p_who) AND state <> 'revoked'
$$;
CREATE FUNCTION test.room() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.chat_channels WHERE workspace_id = test.id('W') AND anw_room
$$;
CREATE FUNCTION test.say(p_who text, p_body text, p_parent uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT (public.chat_op_send(gen_random_uuid(), %L, %L, %L)).id::text$q$,
    test.room(), p_body, p_parent))
$$;
CREATE FUNCTION test.mention(p_who text) RETURNS text LANGUAGE sql AS $$
  SELECT 'moduo://di/' || test.di(p_who)
$$;
CREATE FUNCTION test.wakes(p_who text, p_reason text) RETURNS integer LANGUAGE sql AS $$
  SELECT count(*)::integer FROM public.anw_wakes WHERE di_id = test.di(p_who) AND reason = p_reason
$$;
-- A finished run for a D.I. on a thread (a "turn" / "session").
CREATE FUNCTION test.run(p_who text, p_root uuid, p_state text DEFAULT 'done') RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.anw_runs (workspace_id, di_id, thread_root_id, runner_device, state, ended_at)
  VALUES (test.id('W'), test.di(p_who), p_root, 'test', p_state,
          CASE WHEN p_state = 'running' THEN NULL ELSE now() END)
$$;
CREATE FUNCTION test.present(p_who text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.anw_runner_presence (di_id, device, last_seen_at) VALUES (test.di(p_who), 'test', now())
  ON CONFLICT DO NOTHING
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
  w text;
BEGIN
  INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
    (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001');
  DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id = test.id('SB');
  INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
    (test.id('W'), 'bucket', test.id('SB'), 'workspace', NULL, 'edit', test.id('O'));
  INSERT INTO public.tasks (id, workspace_id, owner_id, bucket_id, title, status) VALUES
    (test.id('T1'), test.id('W'), test.id('O'), test.id('SB'), 'Shared task', 'todo');
  FOREACH w IN ARRAY ARRAY['M', 'N'] LOOP
    v := test.as_user(w, format($q$SELECT public.anw_op_di_create(%L)$q$, test.id('W')));
    PERFORM test.ok(v LIKE 'ok %', 'setup: ' || w || ' has a D.I.', v);
    v := test.value_as(w, format(
      $q$SELECT (public.workspace_api_keys_create(%L, %L, '{"tasks": "edit", "chat": "edit"}'::jsonb, NULL, %L)).id::text$q$,
      test.id('W'), 'K' || w, test.di(w)));
    INSERT INTO test.ids VALUES ('K' || w, v::uuid);
  END LOOP;
  v := test.as_user('M', format('SELECT public.chat_op_bootstrap(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W', v);
  PERFORM public.anw__enable_workspace(test.id('W'));
  PERFORM test.ok(test.room() IS NOT NULL, 'setup: the D.I. channel exists');
END $$;

-- ── AC27: hands-off schedules self-wakes ────────────────────────────────────
DO $$
DECLARE
  v text;
  r uuid;
BEGIN
  v := test.as_user('M', format('SELECT public.anw_op_di_set_hands_off(%L, true)', test.di('M')));
  PERFORM test.ok(v LIKE 'ok %', 'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: M turns hands-off on', v);
  PERFORM test.ok((SELECT hands_off AND playbook_note_id IS NOT NULL FROM public.delegated_identities WHERE id = test.di('M')),
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: the playbook note is created');
  PERFORM test.ok((SELECT n.created_by = test.id('M') AND n.title LIKE 'Playbook%' FROM public.notes n
                    JOIN public.delegated_identities d ON d.playbook_note_id = n.id WHERE d.id = test.di('M')),
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: the playbook is M''s own note');
  v := test.as_user('N', format('SELECT public.anw_op_di_set_hands_off(%L, true)', test.di('M')));
  PERFORM test.ok(v NOT LIKE 'ok %', 'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: only its person turns it on', v);

  -- No runner and no cloud trigger: no schedule wake, even with news.
  PERFORM test.say('N', 'Something new');
  PERFORM public.anw__schedule_wakes();
  PERFORM test.ok(test.wakes('M', 'schedule') = 0,
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: no runner, no wake');
  PERFORM test.present('M');
  PERFORM public.anw__schedule_wakes();
  PERFORM test.ok(test.wakes('M', 'schedule') = 1,
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: a runner and news wake it');
  PERFORM test.ok((SELECT asked_by FROM public.anw_wakes WHERE di_id = test.di('M') AND reason = 'schedule') = test.id('M'),
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: its schedule is its person''s');
  -- Fail closed: the run reads others' words, so it narrows as for a request
  -- from every other member, under Requests from others.
  PERFORM test.ok((SELECT w.messages @> '[{"others": "workspace", "policy": "answer"}]'::jsonb
                      AND public.anw__wake_askers(w.id) @> ARRAY[test.id('N'), test.id('O'), test.id('X')]
                      AND NOT public.anw__wake_askers(w.id) @> ARRAY[test.id('M')]
                     FROM public.anw_wakes w WHERE w.di_id = test.di('M') AND w.reason = 'schedule'),
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: a schedule run narrows to every other member');
  -- Within the interval: no second one.
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'done' WHERE di_id = test.di('M') AND reason = 'schedule';
  PERFORM public.anw__schedule_wakes();
  PERFORM test.ok(test.wakes('M', 'schedule') = 1,
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: not again inside 15 minutes');
  -- N's D.I. isn't hands-off: never scheduled.
  PERFORM test.present('N');
  PERFORM public.anw__schedule_wakes();
  PERFORM test.ok(test.wakes('N', 'schedule') = 0,
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: hands-off off schedules nothing');
  -- D.I.s wake each other: M's D.I. mentions N's D.I.
  r := test.say('M', 'ping');
  -- M's D.I. posts through its bound key, mentioning N's D.I.
  v := test.key_val('KM', format(
    $q$SELECT (public.chat_op_agent_post(%L, %L, %L, NULL, 'open', 'task', %L, NULL)).id::text$q$,
    test.id('W'), test.room(), 'Could you check <moduo:di:' || test.di('N') || '|D.I.>', test.id('T1')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: D.I. M posts', v);
  PERFORM test.ok(test.wakes('N', 'mention') = 1,
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: a D.I. wakes another D.I.');
  -- External effects: v1 has no email tool; Act never covers sending.
  PERFORM test.ok(to_regprocedure('public.anw_op_send_email(uuid, text)') IS NULL
                  AND NOT public.anw__mandate_valid('{"email": "act"}'::jsonb),
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: no external tool, no external mandate');
END $$;

-- ── AC27: a scheduled wake is skipped when nothing changed ──────────────────
DO $$
BEGIN
  PERFORM test.ok(NOT public.anw__changed_since(test.di('M'), now() + interval '1 second'),
    'a scheduled wake is skipped when nothing changed: nothing after now');
  PERFORM test.ok(public.anw__changed_since(test.di('M'), now() - interval '1 minute'),
    'a scheduled wake is skipped when nothing changed: N''s message counts');
  -- Interval passed, but the last run is newer than every change: no wake.
  UPDATE public.anw_wakes SET created_at = now() - interval '1 hour' WHERE di_id = test.di('M') AND reason = 'schedule';
  INSERT INTO public.anw_runs (workspace_id, di_id, runner_device, state, ended_at, started_at)
  VALUES (test.id('W'), test.di('M'), 'test', 'done', now() + interval '1 second', now() + interval '1 second');
  PERFORM public.anw__schedule_wakes(now() + interval '2 seconds');
  PERFORM test.ok(test.wakes('M', 'schedule') = 1,
    'a scheduled wake is skipped when nothing changed: no news since the last run, no wake');
  DELETE FROM public.anw_runs WHERE di_id = test.di('M');
  -- The D.I.'s own message never counts as news.
  PERFORM test.ok(NOT EXISTS (
      SELECT 1 FROM public.chat_messages m WHERE m.di_id = test.di('M') AND m.created_at > now())
    AND position('m.di_id IS DISTINCT FROM d.id' IN pg_get_functiondef('public.anw__changed_since(uuid, timestamptz)'::regprocedure)) > 0,
    'a scheduled wake is skipped when nothing changed: its own messages don''t count');
END $$;

-- ── AC29: one daily summary per hands-off D.I. ──────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('M', format($q$SELECT public.anw_op_di_set_settings(%L, '{"summary_at": "00:00"}'::jsonb)$q$, test.di('M')));
  PERFORM test.ok(v LIKE 'ok %', 'one daily summary per hands-off D.I.: summary time is settable', v);
  PERFORM public.anw__schedule_wakes();
  PERFORM public.anw__schedule_wakes();
  PERFORM test.ok(test.wakes('M', 'summary') = 1, 'one daily summary per hands-off D.I.: one a day, not one a tick');
  PERFORM test.ok(test.wakes('N', 'summary') = 0, 'one daily summary per hands-off D.I.: none for a D.I. without hands-off');
  v := test.as_user('M', format($q$SELECT public.anw_op_di_set_settings(%L, '{"summary_at": "23:59"}'::jsonb)$q$, test.di('M')));
  DELETE FROM public.anw_wakes WHERE di_id = test.di('M') AND reason = 'summary';
  PERFORM public.anw__schedule_wakes((current_date::timestamp + time '12:00') AT TIME ZONE 'UTC');
  PERFORM test.ok(test.wakes('M', 'summary') = 0, 'one daily summary per hands-off D.I.: not before its time');
END $$;

-- ── AC28: limits, stop, pause all ───────────────────────────────────────────
DO $$
DECLARE
  v text;
  r uuid;
BEGIN
  -- Every limit is range-checked by the op (and the table's CHECK).
  v := test.as_user('M', format($q$SELECT public.anw_op_di_set_settings(%L, '{"max_wakes_per_hour": 31}'::jsonb)$q$, test.di('M')));
  PERFORM test.ok(v LIKE '%22023%' OR v LIKE '%range%', 'per-hour, per-day and per-thread limits; stop; pause all: out of range refused', v);
  v := test.as_user('M', format($q$SELECT public.anw_op_di_set_settings(%L, '{"max_sessions_per_day": 1, "max_thread_turns": 2}'::jsonb)$q$, test.di('M')));
  PERFORM test.ok(v LIKE 'ok %', 'per-hour, per-day and per-thread limits; stop; pause all: limits are editable', v);

  -- Thread turns: 2 runs on a thread, the next wake is limited and asks "Keep going?".
  UPDATE public.delegated_identities SET settings = settings || '{"max_sessions_per_day": 300}'::jsonb WHERE id = test.di('M');
  r := test.say('N', 'thread for turns')::uuid;
  PERFORM test.run('M', r);
  PERFORM test.run('M', r);
  PERFORM test.say('N', 'go on ' || test.mention('M'), r);
  PERFORM test.ok((SELECT limited = 'thread' AND outcome = 'limited' AND done_at IS NOT NULL FROM public.anw_wakes
                    WHERE di_id = test.di('M') AND thread_root_id = r),
    'per-hour, per-day and per-thread limits; stop; pause all: the thread turn limit stores the wake as limited');
  PERFORM test.ok((SELECT count(DISTINCT addressed_to) FROM public.anw_questions WHERE di_id = test.di('M') AND question = 'Keep going?') = 2,
    'per-hour, per-day and per-thread limits; stop; pause all: both people are asked "Keep going?"');

  -- Sessions per day.
  UPDATE public.delegated_identities SET settings = settings || '{"max_sessions_per_day": 2, "max_thread_turns": 20}'::jsonb WHERE id = test.di('M');
  r := test.say('N', 'Day limit ' || test.mention('M'))::uuid;
  PERFORM test.ok((SELECT limited = 'day' AND outcome = 'limited' FROM public.anw_wakes
                    WHERE di_id = test.di('M') AND thread_root_id = r),
    'per-hour, per-day and per-thread limits; stop; pause all: the daily session limit stores the wake as limited');
  DELETE FROM public.anw_runs WHERE di_id = test.di('M');
  UPDATE public.delegated_identities SET settings = settings || '{"max_sessions_per_day": 100}'::jsonb WHERE id = test.di('M');

  -- Per hour (ANW-15's rule, still on insert).
  PERFORM test.ok(position('max_wakes_per_hour' IN pg_get_functiondef('private.anw__wake_before_insert()'::regprocedure)) > 0,
    'per-hour, per-day and per-thread limits; stop; pause all: the hourly limit is checked on insert');

  -- "stop" by a person ends a thread for every D.I.
  r := test.say('N', 'stop thread ' || test.mention('M'))::uuid;
  PERFORM test.run('M', r, 'running');
  PERFORM test.say('N', 'Stop.', r);
  PERFORM test.ok((SELECT anw_stopped_at IS NOT NULL FROM public.chat_messages WHERE id = r),
    'per-hour, per-day and per-thread limits; stop; pause all: a reply "stop" stops the thread');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_runs WHERE thread_root_id = r AND state = 'running'),
    'per-hour, per-day and per-thread limits; stop; pause all: its running run stops');
  PERFORM test.say('N', 'again ' || test.mention('M') || ' ' || test.mention('N'), r);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE thread_root_id = r AND done_at IS NULL),
    'per-hour, per-day and per-thread limits; stop; pause all: no D.I. wakes in a stopped thread');

  -- Pause all: owners and admins only.
  v := test.as_user('X', format('SELECT public.anw_op_pause_all(%L, true)', test.id('W')));
  PERFORM test.ok(v LIKE '%42501%' OR v LIKE '%owners and admins%', 'per-hour, per-day and per-thread limits; stop; pause all: a member can''t pause all', v);
  r := test.say('N', 'before pause ' || test.mention('M'))::uuid;
  v := test.as_user('M', format('SELECT public.anw_op_pause_all(%L, true)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'per-hour, per-day and per-thread limits; stop; pause all: an admin pauses all', v);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE workspace_id = test.id('W') AND done_at IS NULL),
    'per-hour, per-day and per-thread limits; stop; pause all: waiting wakes end');
  PERFORM test.say('N', 'during pause ' || test.mention('M'));
  PERFORM public.anw__schedule_wakes();
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE workspace_id = test.id('W') AND done_at IS NULL),
    'per-hour, per-day and per-thread limits; stop; pause all: nothing wakes while paused');
  v := test.as_user('O', format('SELECT public.anw_op_pause_all(%L, false)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'per-hour, per-day and per-thread limits; stop; pause all: the owner unpauses', v);
  -- Lease length: owners and admins, 5–120.
  v := test.as_user('M', format('SELECT public.anw_op_set_lease_minutes(%L, 30)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %' AND (SELECT lease_minutes FROM public.anw_workspace_state WHERE workspace_id = test.id('W')) = 30,
    'per-hour, per-day and per-thread limits; stop; pause all: the lease length is settable', v);
  v := test.as_user('X', format('SELECT public.anw_op_set_lease_minutes(%L, 30)', test.id('W')));
  PERFORM test.ok(v NOT LIKE 'ok %', 'per-hour, per-day and per-thread limits; stop; pause all: not by a member', v);
  v := test.as_user('M', format('SELECT public.anw_op_set_lease_minutes(%L, 4)', test.id('W')));
  PERFORM test.ok(v NOT LIKE 'ok %', 'per-hour, per-day and per-thread limits; stop; pause all: not out of range', v);
END $$;

-- ── AC30: pause, resume and stop by chat, only from the D.I.'s person ───────
DO $$
DECLARE
  r uuid;
BEGIN
  -- From anyone else, "pause" is an ordinary request: a wake, no pause.
  r := test.say('N', test.mention('M') || ' pause')::uuid;
  PERFORM test.ok((SELECT state FROM public.delegated_identities WHERE id = test.di('M')) = 'active',
    'pause, resume and stop by chat, only from the D.I.''s person: not from someone else');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.anw_wakes WHERE thread_root_id = r AND di_id = test.di('M')),
    'pause, resume and stop by chat, only from the D.I.''s person: someone else''s "pause" is a request');

  r := test.say('M', test.mention('M') || ' pause')::uuid;
  PERFORM test.ok((SELECT state = 'paused' AND settings ? 'paused_by_chat_at' FROM public.delegated_identities WHERE id = test.di('M')),
    'pause, resume and stop by chat, only from the D.I.''s person: its person pauses it (Settings reads the same state)');
  PERFORM test.ok((SELECT count(*) FROM public.chat_messages WHERE parent_id = r AND author_id IS NULL AND body LIKE '%paused%') = 1,
    'pause, resume and stop by chat, only from the D.I.''s person: it confirms in the thread');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE thread_root_id = r),
    'pause, resume and stop by chat, only from the D.I.''s person: the command wakes nothing');
  PERFORM public.anw__schedule_wakes();
  PERFORM test.say('N', 'while paused ' || test.mention('M'));
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE di_id = test.di('M') AND done_at IS NULL AND created_at = now() AND reason IN ('schedule', 'mention')
                               AND thread_root_id IS DISTINCT FROM (SELECT id FROM public.chat_messages WHERE body = test.mention('M') || ' pause' AND author_id = test.id('N'))),
    'pause, resume and stop by chat, only from the D.I.''s person: paused, no scheduled or mention wakes');

  r := test.say('M', test.mention('M') || ' resume')::uuid;
  PERFORM test.ok((SELECT state = 'active' AND NOT settings ? 'paused_by_chat_at' FROM public.delegated_identities WHERE id = test.di('M')),
    'pause, resume and stop by chat, only from the D.I.''s person: resume');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE thread_root_id = r),
    'pause, resume and stop by chat, only from the D.I.''s person: resume wakes nothing');

  PERFORM test.run('M', NULL::uuid, 'running');
  r := test.say('M', test.mention('M') || ' stop')::uuid;
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_runs WHERE di_id = test.di('M') AND state = 'running'),
    'pause, resume and stop by chat, only from the D.I.''s person: stop ends the running session now');
  PERFORM test.ok((SELECT state FROM public.delegated_identities WHERE id = test.di('M')) = 'active',
    'pause, resume and stop by chat, only from the D.I.''s person: stop doesn''t pause');
END $$;

-- ── "Keep going?" is answered by a Reply ────────────────────────────────────
DO $$
DECLARE
  r uuid;
  v_n integer;
BEGIN
  -- Out of chat's send limit: the earlier blocks' messages are a minute old.
  PERFORM set_config('share.bypass', '1', true);
  UPDATE public.chat_messages SET created_at = created_at - interval '2 minutes' WHERE workspace_id = test.id('W');
  PERFORM set_config('share.bypass', '', true);
  UPDATE public.delegated_identities SET settings = settings || '{"max_thread_turns": 2, "max_wakes_per_hour": 30}'::jsonb,
         state = 'active' WHERE id = test.di('M');
  r := test.say('N', 'keep going thread')::uuid;
  PERFORM test.run('M', r);
  PERFORM test.run('M', r);
  PERFORM test.say('N', 'more ' || test.mention('M'), r);
  PERFORM test.ok((SELECT count(*) FROM public.anw_questions q JOIN public.chat_messages qm ON qm.id = q.message_id
                    WHERE qm.parent_id = r AND q.question = 'Keep going?' AND q.state = 'open') = 2,
    '"Keep going?" is answerable by Reply: both people are asked in the thread');
  -- Someone not asked, and words that aren't an answer, change nothing.
  PERFORM test.say('X', 'yes', r);
  PERFORM test.say('N', 'hmm, not sure', r);
  PERFORM test.ok((SELECT count(*) FROM public.anw_questions q JOIN public.chat_messages qm ON qm.id = q.message_id
                    WHERE qm.parent_id = r AND q.state = 'open') = 2,
    '"Keep going?" is answerable by Reply: only an asked person''s yes or no answers');
  -- N's "Yes." answers; M's closes; M's D.I. wakes in the thread, not limited.
  PERFORM test.say('N', 'Yes.', r);
  PERFORM test.ok((SELECT state = 'answered' AND answer_option = 1 FROM public.anw_questions q
                    JOIN public.chat_messages qm ON qm.id = q.message_id
                   WHERE qm.parent_id = r AND q.addressed_to = test.id('N')),
    '"Keep going?" is answerable by Reply: N''s yes answers N''s question');
  PERFORM test.ok((SELECT state = 'cancelled' FROM public.anw_questions q
                    JOIN public.chat_messages qm ON qm.id = q.message_id
                   WHERE qm.parent_id = r AND q.addressed_to = test.id('M')),
    '"Keep going?" is answerable by Reply: the other person''s question closes');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.anw_wakes w WHERE w.di_id = test.di('M') AND w.thread_root_id = r
                            AND w.reason = 'answer' AND w.done_at IS NULL AND w.limited IS DISTINCT FROM 'thread'),
    '"Keep going?" is answerable by Reply: a yes wakes the D.I. in the thread again');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.parent_id = r AND m.author_id IS NULL
                            AND m.body LIKE '%keeps going%'),
    '"Keep going?" is answerable by Reply: the thread says so');

  -- A no: nothing wakes and nothing asks again.
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'done' WHERE thread_root_id = r AND done_at IS NULL;
  r := test.say('N', 'stop-here thread')::uuid;
  PERFORM test.run('M', r);
  PERFORM test.run('M', r);
  PERFORM test.say('N', 'again ' || test.mention('M'), r);
  PERFORM test.say('M', 'no', r);
  SELECT count(*) INTO v_n FROM public.anw_wakes w WHERE w.thread_root_id = r AND w.done_at IS NULL;
  PERFORM test.ok(v_n = 0, '"Keep going?" is answerable by Reply: a no wakes nothing');
  PERFORM test.ok((SELECT count(*) FROM public.anw_questions q JOIN public.chat_messages qm ON qm.id = q.message_id
                    WHERE qm.parent_id = r AND q.state = 'open') = 0,
    '"Keep going?" is answerable by Reply: a no closes both and asks nothing again');
  UPDATE public.delegated_identities SET settings = settings || '{"max_thread_turns": 20, "max_wakes_per_hour": 8}'::jsonb
   WHERE id = test.di('M');
END $$;

-- ── Schedule and summary runs narrow, fail closed ──────────────────────────
-- A key call of D.I. M naming one wake (x-moduo-wake-id), as a run makes it.
CREATE FUNCTION test.run_val(p_wake uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  PERFORM set_config('request.headers', jsonb_build_object('x-moduo-key-id', test.ref('KM'),
                                                           'x-moduo-wake-id', p_wake)::text, true);
  SET LOCAL ROLE service_role;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.headers', '{}', true);
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.headers', '{}', true);
  RETURN SQLSTATE || ' ' || SQLERRM;
END;
$$;

DO $$
DECLARE
  v_wake public.anw_wakes;
  v text;
BEGIN
  -- M's own task in M's own project: no one else sees it.
  INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
    (test.id('MB'), test.id('W'), test.id('M'), 'Mine', false, '0002');
  DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id = test.id('MB');
  INSERT INTO public.tasks (id, workspace_id, owner_id, bucket_id, title, status) VALUES
    (test.id('TM'), test.id('W'), test.id('M'), test.id('MB'), 'Only mine', 'todo');
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'done' WHERE di_id = test.di('M') AND done_at IS NULL;

  -- Even with nothing from anyone else in it, a summary narrows.
  INSERT INTO public.anw_wakes (workspace_id, di_id, reason) VALUES (test.id('W'), test.di('M'), 'summary')
  RETURNING * INTO v_wake;
  PERFORM test.ok(v_wake.messages @> '[{"others": "workspace", "policy": "answer"}]'::jsonb,
    'schedule and summary runs narrow, fail closed: Answer only while Requests from others is Answer only');
  v := test.run_val(v_wake.id, format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TM')));
  PERFORM test.ok(v = 'false', 'schedule and summary runs narrow, fail closed: it can''t read an item only its person sees', v);
  v := test.run_val(v_wake.id, format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('T1')));
  PERFORM test.ok(v = 'true', 'schedule and summary runs narrow, fail closed: it reads what everyone sees (the summary stays useful)', v);
  v := test.run_val(v_wake.id, format($q$SELECT public.anw_run_narrowed(%L)::text$q$, test.id('W')));
  PERFORM test.ok(v = 'true', 'schedule and summary runs narrow, fail closed: no mail', v);
  v := test.run_val(v_wake.id, format($q$SELECT public.module_api_key_scope(%L, 'tasks', 'tasks')$q$, test.id('W')));
  PERFORM test.ok(v IS DISTINCT FROM 'edit', 'schedule and summary runs narrow, fail closed: below May act it changes nothing itself', v);
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'done' WHERE id = v_wake.id;

  -- Under May act (and an Act mandate) it may change things, as itself: no "asked by".
  UPDATE public.delegated_identities SET requests_from_others = 'act',
         mandate = mandate || '{"tasks": "act"}'::jsonb WHERE id = test.di('M');
  INSERT INTO public.anw_wakes (workspace_id, di_id, reason) VALUES (test.id('W'), test.di('M'), 'schedule')
  RETURNING * INTO v_wake;
  v := test.run_val(v_wake.id, format($q$SELECT public.module_api_key_scope(%L, 'tasks', 'tasks')$q$, test.id('W')));
  PERFORM test.ok(v = 'edit', 'schedule and summary runs narrow, fail closed: May act keeps the mandate', v);
  v := test.run_val(v_wake.id, format($q$SELECT count(*)::text FROM public.anw__wake_asked_by(%L)$q$, test.di('M')));
  PERFORM test.ok(v = '0', 'schedule and summary runs narrow, fail closed: May act attributes to the D.I., asked by no one', v);
  v := test.run_val(v_wake.id, format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TM')));
  PERFORM test.ok(v = 'false', 'schedule and summary runs narrow, fail closed: May act still reads only what everyone sees', v);
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'done' WHERE id = v_wake.id;
  UPDATE public.delegated_identities SET requests_from_others = 'answer',
         mandate = mandate || '{"tasks": "pencil"}'::jsonb WHERE id = test.di('M');

  -- A request from someone else keeps its own askers (unchanged).
  PERFORM test.ok(public.anw__wake_askers((SELECT id FROM public.anw_wakes WHERE di_id = test.di('M') AND reason = 'mention'
                                            AND messages @> jsonb_build_array(jsonb_build_object('asked_by', test.id('N')))
                                          ORDER BY created_at LIMIT 1)) = ARRAY[test.id('N')],
    'schedule and summary runs narrow, fail closed: a request still narrows to its asker only');
END $$;

-- ── The summary thread, "stop" twice, cloud only ────────────────────────────
DO $$
DECLARE
  v_wake public.anw_wakes;
  r uuid;
  v text;
BEGIN
  PERFORM set_config('share.bypass', '1', true);
  UPDATE public.chat_messages SET created_at = created_at - interval '2 minutes' WHERE workspace_id = test.id('W');
  PERFORM set_config('share.bypass', '', true);
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'done' WHERE di_id = test.di('M') AND done_at IS NULL;
  DELETE FROM public.anw_wakes WHERE di_id = test.di('M') AND reason = 'summary';
  UPDATE public.delegated_identities SET settings = settings || '{"summary_at": "00:00"}'::jsonb WHERE id = test.di('M');
  PERFORM public.anw__schedule_wakes();
  SELECT * INTO v_wake FROM public.anw_wakes WHERE di_id = test.di('M') AND reason = 'summary';
  PERFORM test.ok(v_wake.thread_root_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.chat_messages m WHERE m.id = v_wake.thread_root_id AND m.channel_id = test.room()
         AND m.author_id IS NULL AND m.body LIKE 'Since yesterday%'),
    'one daily summary per hands-off D.I.: Moduo opens its thread in the D.I. channel');
  v := test.key_val('KM', format($q$SELECT (public.chat_op_agent_post(%L, %L, %L, %L, NULL, NULL, NULL, NULL)).id::text$q$,
    test.id('W'), test.room(), 'Since yesterday: two tasks moved.', v_wake.thread_root_id));
  -- (untyped: a typed message is about an item)
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'one daily summary per hands-off D.I.: the D.I. posts it in that thread', v);
  v := test.key_val('KM', format($q$SELECT (public.chat_op_agent_post(%L, %L, 'no item', NULL, 'inform', NULL, NULL, NULL)).id::text$q$,
    test.id('W'), test.room()));
  PERFORM test.ok(v LIKE '22023%', 'one daily summary per hands-off D.I.: a D.I. still starts no thread without an item', v);
  r := test.say('N', 'a person''s thread with no item')::uuid;
  v := test.key_val('KM', format($q$SELECT (public.chat_op_agent_post(%L, NULL, 'reply', %L, NULL, NULL, NULL, NULL)).id::text$q$,
    test.id('W'), r));
  PERFORM test.ok(v LIKE '22023%', 'one daily summary per hands-off D.I.: only Moduo''s summary thread is the exception', v);

  -- A second "stop" in a stopped thread says nothing again.
  r := test.say('N', 'stop twice ' || test.mention('M'))::uuid;
  PERFORM test.say('N', 'stop', r);
  PERFORM test.say('N', 'stop', r);
  PERFORM test.ok((SELECT count(*) FROM public.chat_messages WHERE parent_id = r AND author_id IS NULL AND body LIKE 'Stopped.%') = 1,
    'per-hour, per-day and per-thread limits; stop; pause all: a second "stop" doesn''t repeat the line');

  -- Cloud only (no runner on a computer): the summary yes, schedule wakes no.
  DELETE FROM public.anw_runner_presence WHERE di_id = test.di('M');
  INSERT INTO public.anw_cloud_triggers (di_id, url, token_ciphertext)
  VALUES (test.di('M'), 'https://api.anthropic.com/v1/claude_code/routines/t/fire', 'x')
  ON CONFLICT DO NOTHING;
  UPDATE public.anw_wakes SET created_at = now() - interval '1 hour' WHERE di_id = test.di('M') AND reason = 'schedule';
  PERFORM test.say('N', 'news for the cloud');
  PERFORM public.anw__schedule_wakes();
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE di_id = test.di('M') AND reason = 'schedule' AND done_at IS NULL),
    'hands-off schedules self-wakes; D.I.s wake each other; external stays proposal: no schedule wake without a runner on a computer');
END $$;

-- ── Settings reads ──────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.value_as('M', format('SELECT public.anw_di_hands_off(%L)::text', test.di('M')));
  PERFORM test.ok(v LIKE '%max_thread_turns%' AND v LIKE '%hands_off%',
    'settings reads: its person reads the limits', v);
  v := test.as_user('N', format('SELECT public.anw_di_hands_off(%L)', test.di('M')));
  PERFORM test.ok(v NOT LIKE 'ok %', 'settings reads: no one else does', v);
  v := test.value_as('X', format('SELECT public.anw_workspace_state_get(%L)::text', test.id('W')));
  PERFORM test.ok(v LIKE '%"can_admin": false%', 'settings reads: a member reads lease and pause state', v);
  v := test.value_as('M', format('SELECT public.anw_workspace_state_get(%L)::text', test.id('W')));
  PERFORM test.ok(v LIKE '%"can_admin": true%', 'settings reads: an admin may change them', v);
END $$;

-- ── Grants ──────────────────────────────────────────────────────────────────
DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.anw__schedule_wakes(timestamptz)', 'public.anw__changed_since(uuid, timestamptz)',
                           'private.anw__chat_command()', 'public.anw__paused_all(uuid)', 'public.anw__require_admin(uuid)',
                           'public.anw__command_word(text)', 'private.anw__keep_going_reply()',
                           'private.anw__question_answer_wake()', 'public.anw__wake_askers(uuid)',
                           'public.anw__wake_asked_by(uuid)', 'public.anw_run_narrowed(uuid)'] LOOP
    PERFORM test.ok(NOT has_function_privilege('authenticated', f, 'EXECUTE')
                    AND NOT has_function_privilege('anon', f, 'EXECUTE'), 'grants: ' || f || ' is internal');
  END LOOP;
  PERFORM test.ok(EXISTS (SELECT 1 FROM private.job_steps WHERE name = 'anw-handsoff-wake' AND period_min = 1),
    'grants: the scheduler runs every minute');
END $$;
