-- ANW-17 (specs/anw-v1.md decision 25; AC25): Watch and Take over.
--
-- Cast: O owns W (Duo, chat on, ANW on). M and N are admins with a D.I. each.
-- Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Maciej Mazur' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Nora Ng' WHERE id = test.id('N');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'ANW on');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'admin')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_take_over.test.sql')
ON CONFLICT DO NOTHING;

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
CREATE FUNCTION test.claim(p_who text, p_device text DEFAULT 'Mac') RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format('SELECT public.anw_op_wake_claim(%L, %L)::text', test.di('M'), p_device))
$$;
-- The thread's replies, oldest first, as "label: body".
CREATE FUNCTION test.replies(p_root uuid) RETURNS text[] LANGUAGE sql AS $$
  SELECT coalesce(array_agg(author_label || ': ' || body ORDER BY created_at, id), '{}')
    FROM public.chat_messages WHERE parent_id = p_root AND deleted_at IS NULL
$$;

DO $$
DECLARE
  v text;
  w text;
BEGIN
  FOREACH w IN ARRAY ARRAY['M', 'N'] LOOP
    v := test.as_user(w, format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act"}'::jsonb)$q$, test.id('W')));
    PERFORM test.ok(v LIKE 'ok %', 'setup: ' || w || ' has a D.I.', v);
  END LOOP;
  v := test.as_user('M', format('SELECT public.chat_op_bootstrap(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W', v);
  PERFORM public.anw__enable_workspace(test.id('W'));
  PERFORM test.ok(test.room() IS NOT NULL, 'setup: the D.I. channel exists');
  -- The runner's devices are online (stale runs on silent devices expire).
  PERFORM test.as_op('M', format('SELECT public.anw_runner_heartbeat(%L, %L)', test.di('M'), 'Mac'));
  PERFORM test.as_op('M', format('SELECT public.anw_runner_heartbeat(%L, %L)', test.di('M'), 'Laptop'));
END $$;

-- ── Watch finds the run line; Take over ends the run for an interactive resume ─
DO $$
DECLARE
  r1 uuid;
  c jsonb;
  run1 uuid;
  v text;
  line uuid;
BEGIN
  r1 := test.say('M', 'Hey moduo://di/' || test.di('M') || ' look at this')::uuid;
  c := test.claim('M')::jsonb;
  run1 := (c ->> 'run_id')::uuid;

  v := test.value_as('M', format('SELECT coalesce(public.anw_op_run_line(%L, %L)::text, ''none'')', run1, 'Mac'));
  PERFORM test.ok(v = 'none', 'line: no progress line yet', v);
  PERFORM test.value_as('M', format('SELECT public.anw_op_run_progress(%L, %L)::text', run1, 'Reading tasks'));
  line := (SELECT progress_message_id FROM public.anw_runs WHERE id = run1);
  v := test.value_as('M', format('SELECT public.anw_op_run_line(%L, %L)::text', run1, 'Mac'));
  PERFORM test.ok(line IS NOT NULL AND v = line::text, 'line: the run line on the device running it', v);
  v := test.value_as('M', format('SELECT coalesce(public.anw_op_run_line(%L, %L)::text, ''none'')', run1, 'Laptop'));
  PERFORM test.ok(v = 'none', 'line: no Watch on another computer', v);
  v := test.value_as('N', format('SELECT coalesce(public.anw_op_run_line(%L, %L)::text, ''none'')', run1, 'Mac'));
  PERFORM test.ok(v = 'none', 'line: nobody else sees the run line', v);

  -- Take over: not before the session exists, not from another device or person.
  v := test.value_as('M', format('SELECT public.anw_op_run_take_over(%L, %L)::text', run1, 'Mac'));
  PERFORM test.ok(v LIKE 'ERROR%hasn''t started%', 'take over: waits for the session', v);
  PERFORM test.value_as('M', format('SELECT public.anw_op_run_session(%L, %L)::text', run1, 'sess-17'));
  v := test.value_as('M', format('SELECT public.anw_op_run_take_over(%L, %L)::text', run1, 'Laptop'));
  PERFORM test.ok(v LIKE 'ERROR%another computer%', 'take over: refused on another computer', v);
  v := test.value_as('N', format('SELECT public.anw_op_run_take_over(%L, %L)::text', run1, 'Mac'));
  PERFORM test.ok(v LIKE 'ERROR%isn''t there%', 'take over: refused for someone else', v);

  v := test.value_as('M', format('SELECT public.anw_op_run_take_over(%L, %L)::text', run1, 'Mac'));
  PERFORM test.ok(v::jsonb ->> 'session_id' = 'sess-17' AND (v::jsonb ->> 'wake_id')::uuid = (c ->> 'wake_id')::uuid
                  AND v::jsonb ->> 'use_project_folder' IS NOT NULL,
    'take over: returns the session to resume', v);
  PERFORM test.ok((SELECT state = 'taken_over' AND ended_at IS NOT NULL FROM public.anw_runs WHERE id = run1),
    'take over: the run ends as taken_over');
  PERFORM test.ok((SELECT outcome = 'taken_over' AND done_at IS NOT NULL FROM public.anw_wakes WHERE id = (c ->> 'wake_id')::uuid),
    'take over: its wake is done');
  v := test.value_as('M', format('SELECT public.anw_op_run_finish(%L, %L, %L, NULL)', run1, 'failed', 'killed'));
  PERFORM test.ok(v = 'taken_over', 'take over: the killed headless run''s finish keeps taken_over', v);
  v := test.value_as('M', format('SELECT public.anw_op_run_take_over(%L, %L)::text', run1, 'Mac'));
  PERFORM test.ok(v LIKE 'ERROR%already ended%', 'take over: only once', v);
  v := test.value_as('M', format('SELECT coalesce(public.anw_op_run_line(%L, %L)::text, ''none'')', run1, 'Mac'));
  PERFORM test.ok(v = 'none', 'line: gone once the run ends', v);

  -- The terminal holds the thread: a follow-up waits while it's open.
  PERFORM test.say('M', 'And moduo://di/' || test.di('M') || ' one more thing', r1);
  PERFORM test.ok((SELECT terminal_open FROM public.anw_runs WHERE id = run1), 'hold: the terminal is open');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.anw_wakes WHERE di_id = test.di('M') AND thread_root_id = r1
                            AND claimed_at IS NULL AND done_at IS NULL), 'hold: the follow-up woke the D.I.');
  v := coalesce(test.claim('M'), 'none');
  PERFORM test.ok(v = 'none', 'hold: no headless run on the thread while its terminal is open', v);
  v := test.value_as('N', format('SELECT public.anw_op_run_terminal_closed(%L, %L)::text', run1, 'Mac'));
  PERFORM test.ok(v LIKE 'ERROR%isn''t there%', 'hold: nobody else ends it', v);
  v := test.value_as('M', format('SELECT public.anw_op_run_terminal_closed(%L, %L)::text', run1, 'Laptop'));
  PERFORM test.ok((SELECT terminal_open FROM public.anw_runs WHERE id = run1), 'hold: another computer doesn''t end it', v);
  v := test.value_as('M', format('SELECT public.anw_op_run_terminal_closed(%L, %L)::text', run1, 'Mac'));
  PERFORM test.ok(NOT (SELECT terminal_open FROM public.anw_runs WHERE id = run1), 'hold: closing the terminal ends it', v);
  c := test.claim('M')::jsonb;
  PERFORM test.ok(c ->> 'resume_session_id' = 'sess-17',
    'hold: then the follow-up resumes the taken-over session', c::text);

  PERFORM test.ok(NOT has_function_privilege('anon', 'public.anw_op_run_take_over(uuid, text)', 'EXECUTE')
                  AND has_function_privilege('authenticated', 'public.anw_op_run_take_over(uuid, text)', 'EXECUTE')
                  AND NOT has_function_privilege('anon', 'public.anw_op_run_line(uuid, text)', 'EXECUTE')
                  AND NOT has_function_privilege('anon', 'public.anw_op_run_terminal_closed(uuid, text)', 'EXECUTE')
                  AND NOT has_function_privilege('authenticated', 'public.anw__run_held(public.anw_runs)', 'EXECUTE')
                  AND has_function_privilege('service_role', 'public.anw__run_held(public.anw_runs)', 'EXECUTE'),
    'grants: signed-in only');
END $$;

-- ── A restart of the app, or a silent computer, ends the hold ───────────────
DO $$
DECLARE
  r2 uuid;
  c jsonb;
  run2 uuid;
  v text;
BEGIN
  r2 := test.say('M', 'Hi moduo://di/' || test.di('M') || ' second thread')::uuid;
  c := test.claim('M')::jsonb;
  run2 := (c ->> 'run_id')::uuid;
  PERFORM test.ok(run2 IS NOT NULL, 'restart: a second run', c::text);
  PERFORM test.value_as('M', format('SELECT public.anw_op_run_session(%L, %L)::text', run2, 'sess-18'));
  PERFORM test.value_as('M', format('SELECT public.anw_op_run_take_over(%L, %L)::text', run2, 'Mac'));
  PERFORM test.say('M', 'Then moduo://di/' || test.di('M') || ' also', r2);
  PERFORM test.ok(coalesce(test.claim('M'), 'none') = 'none', 'restart: held while the terminal is open');
  -- The computer goes quiet: the hold lapses.
  UPDATE public.anw_runner_presence SET last_seen_at = now() - interval '3 minutes'
   WHERE di_id = test.di('M') AND device = 'Mac';
  PERFORM test.ok(NOT public.anw__run_held((SELECT r FROM public.anw_runs r WHERE id = run2)),
    'silence: a quiet computer holds nothing');
  PERFORM test.as_op('M', format('SELECT public.anw_runner_heartbeat(%L, %L)', test.di('M'), 'Mac'));
  v := test.value_as('M', format('SELECT public.anw_op_runner_reset(%L, %L)::text', test.di('M'), 'Mac'));
  PERFORM test.ok(NOT (SELECT terminal_open FROM public.anw_runs WHERE id = run2), 'restart: the app starting ends the hold', v);
  c := test.claim('M')::jsonb;
  PERFORM test.ok(c ->> 'resume_session_id' = 'sess-18', 'restart: the follow-up runs', c::text);
END $$;
