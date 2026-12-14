-- CREW-2 (specs/anw-crew.md AC4, AC5, AC10): stored names everywhere on the server.
-- AC4: every server-made text that named "D.I. <first name>" names the agent's
--      stored name: labels, refusals, lease refusals, notices, the daily
--      summary, limit lines, the offline line, chat command confirmations and
--      the runner's claim. The "D.I." channel is "Crew" (M3).
-- AC5: "addressed to my D.I." means "any of my agents"; an agent mentioning a
--      sibling counts as an instruction from their person.
-- AC10 (server part): "@<Name> pause|resume|stop" works per agent, from its
--      own person only.
--
-- Cast: O owns W (ANW on). M ("Mike Grochowski") has two agents, Kestrel and
-- Wren; N ("Nora") has Atlas. Each agent has a key (KK, KW, KA). T1 is a task
-- everyone edits. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N', 'X']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Nora' WHERE id = test.id('N');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Crew names');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'admin')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_crew_names.test.sql')
ON CONFLICT DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001');
DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id = test.id('SB');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('W'), 'bucket', test.id('SB'), 'workspace', NULL, 'edit', test.id('O'));
INSERT INTO public.tasks (id, workspace_id, owner_id, bucket_id, title, status) VALUES
  (test.id('T1'), test.id('W'), test.id('O'), test.id('SB'), 'Shared task', 'todo');

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;
-- An agent of W by its name.
CREATE FUNCTION test.agent(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.delegated_identities
   WHERE workspace_id = test.id('W') AND name = p_name AND state <> 'revoked'
$$;
-- A key call's single value, or '<sqlstate> <message>'.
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
CREATE FUNCTION test.room() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.chat_channels WHERE workspace_id = test.id('W') AND anw_room
$$;
-- A person's message in the Crew channel: its id, or the error.
CREATE FUNCTION test.say(p_who text, p_body text, p_parent uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT (public.chat_op_send(gen_random_uuid(), %L, %L, %L)).id::text$q$,
    test.room(), p_body, p_parent))
$$;
-- An agent's typed post through its key, about T1: its id, or the error.
CREATE FUNCTION test.post(p_key text, p_body text, p_act text DEFAULT 'open', p_to uuid DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format(
    $q$SELECT (public.chat_op_agent_post(%L, %L, %L, NULL, %L, 'task', %L, %L)).id::text$q$,
    test.id('W'), test.room(), p_body, p_act, test.id('T1'), p_to))
$$;
CREATE FUNCTION test.mention(p_name text) RETURNS text LANGUAGE sql AS $$
  SELECT 'moduo://di/' || test.agent(p_name)
$$;
-- The same mention as an agent writes it (v1 markup, stored as moduo://di/<id>).
CREATE FUNCTION test.agent_mention(p_name text) RETURNS text LANGUAGE sql AS $$
  SELECT '<moduo:di:' || test.agent(p_name) || '|' || p_name || '>'
$$;
-- Moduo's own lines in a thread, oldest first.
CREATE FUNCTION test.lines(p_root uuid) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(m.body, ' | ' ORDER BY m.created_at, m.id)
    FROM public.chat_messages m
   WHERE m.parent_id = p_root AND m.author_id IS NULL AND m.api_key_id IS NULL
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
  a record;
BEGIN
  FOR a IN SELECT * FROM (VALUES ('M', 'Kestrel', 'KK'), ('M', 'Wren', 'KW'), ('N', 'Atlas', 'KA')) x(who, name, k) LOOP
    v := test.as_user(a.who, format(
      $q$SELECT public.anw_op_di_create(%L, '{"chat": "act", "tasks": "act"}'::jsonb, %L::jsonb)$q$,
      test.id('W'), jsonb_build_object('name', a.name)));
    PERFORM test.ok(v LIKE 'ok %', 'setup: ' || a.who || ' has ' || a.name, v);
    v := test.value_as(a.who, format(
      $q$SELECT (public.workspace_api_keys_create(%L, %L, '{"tasks": "edit", "chat": "edit"}'::jsonb, NULL, %L)).id::text$q$,
      test.id('W'), a.k, test.agent(a.name)));
    PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: ' || a.k || ' is bound to ' || a.name, v);
    INSERT INTO test.ids VALUES (a.k, v::uuid);
  END LOOP;
  v := test.as_user('M', format('SELECT public.chat_op_bootstrap(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W', v);
  PERFORM public.anw__enable_workspace(test.id('W'));
  PERFORM test.ok(test.room() IS NOT NULL, 'setup: the Crew channel exists');
END $$;

-- ── AC4: every label uses the stored name ──────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  -- No live function derives a name from the person any more.
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'anw__di_name'),
    'every label uses the stored name: anw__di_name is dropped');
  v := (SELECT string_agg(p.oid::regprocedure::text, ', ') FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname IN ('public', 'private') AND p.prosrc ~ 'anw__di_name\(');
  PERFORM test.ok(v IS NULL, 'every label uses the stored name: no function body calls anw__di_name(', v);
  v := (SELECT string_agg(p.oid::regprocedure::text, ', ') FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname IN ('public', 'private') AND p.prosrc ~ $re$'D\.I\. '\s*\|\|$re$);
  PERFORM test.ok(v IS NULL, 'every label uses the stored name: no function body builds ''D.I. '' || a name', v);
  PERFORM test.ok(
    NOT has_function_privilege('authenticated', 'public.anw__di_label(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw__di_label(uuid)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.anw__di_label(uuid)', 'EXECUTE'),
    'every label uses the stored name: the label stays service-only');

  -- The label is the stored name; a row from before crews reads "<first name>'s agent".
  PERFORM test.ok(public.anw__di_label(test.agent('Kestrel')) = 'Kestrel',
    'every label uses the stored name: anw__di_label is the stored name');
  INSERT INTO public.delegated_identities (id, workspace_id, principal_id, sponsor_id, state, revoked_at)
  VALUES (test.id('OLD'), test.id('W'), test.id('N'), test.id('N'), 'revoked', now());
  PERFORM test.ok(public.anw__di_label(test.id('OLD')) = 'Nora''s agent',
    'every label uses the stored name: an unnamed old row reads "<first name>''s agent"',
    public.anw__di_label(test.id('OLD')));

  -- The connector's read: the name and the person apart, no prefix to strip.
  v := public.anw_key_di(test.ref('KK'))::text;
  PERFORM test.ok(v::jsonb @> '{"name": "Kestrel", "person": "Mike", "state": "active"}',
    'every label uses the stored name: anw_key_di answers the name and the person apart', v);

  -- Mentions in notices, and the Board.
  PERFORM test.ok(public.chat__notice_ref(test.id('W'), 'di', test.agent('Wren'), test.id('N')) = '@Wren',
    'every label uses the stored name: a mention in a notice reads "@Wren"',
    public.chat__notice_ref(test.id('W'), 'di', test.agent('Wren'), test.id('N')));
  v := test.value_as('N', format('SELECT public.anw_board(%L)::text', test.id('W')));
  PERFORM test.ok(
    (SELECT array_agg(d ->> 'name' ORDER BY d ->> 'name') FROM jsonb_array_elements(v::jsonb -> 'dis') d)
      = ARRAY['Atlas', 'Kestrel', 'Wren'],
    'every label uses the stored name: the Board names every agent', v);
END $$;

-- ── AC4: a lease refusal and the trail name the agent (siblings too) ───────
DO $$
DECLARE
  v text;
  l public.anw_leases;
  a public.module_activity;
BEGIN
  v := test.key_val('KK', format($q$SELECT (public.tasks_op_update(%L, %L, '{"title": "By Kestrel"}'::jsonb))::text$q$,
    test.id('W'), test.id('T1')));
  PERFORM test.ok((SELECT title FROM public.tasks WHERE id = test.id('T1')) = 'By Kestrel',
    'every label uses the stored name: Kestrel writes T1', v);
  SELECT * INTO a FROM public.module_activity
   WHERE entity_id = test.id('T1') AND actor_type = 'di' ORDER BY created_at DESC LIMIT 1;
  PERFORM test.ok(a.actor_label = 'Kestrel', 'every label uses the stored name: the trail reads "Kestrel"',
    row_to_json(a)::text);
  SELECT * INTO l FROM public.anw_leases
   WHERE entity_id = test.id('T1') AND released_at IS NULL AND expires_at > now();
  PERFORM test.ok(l.di_id = test.agent('Kestrel'), 'every label uses the stored name: Kestrel holds T1''s lease');
  -- Its sibling is kept off the same task (C17), told by name.
  v := test.key_val('KW', format($q$SELECT (public.tasks_op_update(%L, %L, '{"title": "By Wren"}'::jsonb)) IS NOT NULL$q$,
    test.id('W'), test.id('T1')));
  PERFORM test.ok(v = '55P03 Held by Kestrel until ' || to_char(l.expires_at AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC.',
    'every label uses the stored name: the lease refusal names Kestrel, even to its sibling', v);
END $$;

-- ── AC4: the daily summary, the run's claim, limit and off lines ───────────
DO $$
DECLARE
  v text;
  r uuid;
  c jsonb;
  d public.delegated_identities;
  i integer;
BEGIN
  SELECT * INTO d FROM public.delegated_identities WHERE id = test.agent('Kestrel');
  r := public.anw__summary_thread(d);
  PERFORM test.ok((SELECT body FROM public.chat_messages WHERE id = r) = 'Since yesterday · Kestrel: what changed and what waits for Mike.',
    'every label uses the stored name: the summary title names Kestrel', (SELECT body FROM public.chat_messages WHERE id = r));

  -- The runner's claim, with the agent's model and effort for its run.
  v := test.value_as('M', format($q$SELECT public.anw_op_di_set_identity(%L, '{"model": "opus", "effort": "high"}'::jsonb)::text$q$,
    test.agent('Kestrel')));
  PERFORM test.as_op('M', format('SELECT public.anw_runner_heartbeat(%L, %L)', test.agent('Kestrel'), 'Mac'));
  r := test.say('M', 'Hey ' || test.mention('Kestrel') || ' look at this')::uuid;
  c := test.value_as('M', format('SELECT public.anw_op_wake_claim(%L, %L)::text', test.agent('Kestrel'), 'Mac'))::jsonb;
  PERFORM test.ok(c ->> 'di_name' = 'Kestrel' AND c ->> 'model' = 'opus' AND c ->> 'effort' = 'high',
    'every label uses the stored name: the claim answers the name, model and effort', c::text);
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_messages
                           WHERE parent_id = r AND author_label = 'Kestrel' AND body = 'Kestrel is on it'),
    'every label uses the stored name: the run claims the thread as "Kestrel is on it"',
    (SELECT string_agg(author_label || ': ' || body, ' | ') FROM public.chat_messages WHERE parent_id = r));

  -- Requests from others Off: the line names the agent and its person.
  UPDATE public.delegated_identities SET requests_from_others = 'off' WHERE id = test.agent('Atlas');
  r := test.say('M', test.mention('Atlas') || ' hello?')::uuid;
  PERFORM test.ok(test.lines(r) = 'Atlas only takes requests from Nora',
    'every label uses the stored name: the Off line names Atlas', test.lines(r));
  UPDATE public.delegated_identities SET requests_from_others = 'answer' WHERE id = test.agent('Atlas');

  -- Past the hourly limit the line names it.
  UPDATE public.delegated_identities SET settings = settings || '{"max_wakes_per_hour": 1}'::jsonb WHERE id = test.agent('Atlas');
  FOR i IN 1..2 LOOP
    r := test.say('M', test.mention('Atlas') || ' ping ' || i)::uuid;
  END LOOP;
  PERFORM test.ok(test.lines(r) LIKE 'Atlas reached its hourly limit; it will pick this up at __:__%',
    'every label uses the stored name: the hourly limit line names Atlas', test.lines(r));
  UPDATE public.delegated_identities SET settings = settings - 'max_wakes_per_hour' WHERE id = test.agent('Atlas');
END $$;

-- ── M3: the "D.I." channel is "Crew" ────────────────────────────────────────
DO $$
DECLARE
  v integer;
BEGIN
  PERFORM test.ok((SELECT name FROM public.chat_channels WHERE id = test.room()) = 'Crew',
    'the D.I. channel is Crew: a new one is named "Crew"');
  -- Existing channels: W2's had no clash, W3 already has a channel named "Crew".
  INSERT INTO public.workspaces (id, owner_id, name) VALUES
    (test.id('W2'), test.id('O'), 'Old room'),
    (test.id('W3'), test.id('O'), 'Old room, Crew taken');
  INSERT INTO public.chat_channels (id, workspace_id, kind, name, created_by, anw_room) VALUES
    (test.id('R2'), test.id('W2'), 'channel', 'D.I.', test.id('O'), true),
    (test.id('R3'), test.id('W3'), 'channel', 'D.I. 2', test.id('O'), true),
    (test.id('C3'), test.id('W3'), 'channel', 'crew', test.id('O'), false);
  INSERT INTO public.entities (workspace_id, entity_type, entity_id, label) VALUES
    (test.id('W2'), 'chat_channel', test.id('R2'), 'D.I.')
  ON CONFLICT DO NOTHING;
  v := public.anw__crew_rename_rooms();
  PERFORM test.ok(v >= 2, 'the D.I. channel is Crew: the rename reports the channels it renamed', v::text);
  PERFORM test.ok((SELECT name FROM public.chat_channels WHERE id = test.id('R2')) = 'Crew',
    'the D.I. channel is Crew: an existing one is renamed "Crew"');
  PERFORM test.ok((SELECT name FROM public.chat_channels WHERE id = test.id('R3')) = 'Crew 2',
    'the D.I. channel is Crew: "Crew 2" when a channel already has the name, in any case');
  PERFORM test.ok((SELECT label FROM public.entities WHERE entity_type = 'chat_channel' AND entity_id = test.id('R2')) = 'Crew',
    'the D.I. channel is Crew: search finds it by its new name');
  PERFORM test.ok(public.anw__crew_rename_rooms() = 0, 'the D.I. channel is Crew: the rename is re-runnable');
  PERFORM test.ok(
    NOT has_function_privilege('authenticated', 'public.anw__crew_rename_rooms()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw__crew_rename_rooms()', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.anw__crew_rename_rooms()', 'EXECUTE'),
    'the D.I. channel is Crew: the rename is service-only');
  -- People still can't rename it.
  PERFORM test.ok(test.as_op('O', format('UPDATE public.chat_channels SET name = %L WHERE id = %L', 'Bots', test.id('R2')))
                  LIKE '22023 %can''t be renamed%',
    'the D.I. channel is Crew: nobody renames it by hand');
END $$;

-- ── AC4: an OAuth app can't take an agent's name ───────────────────────────
DO $$
BEGIN
  PERFORM test.ok(public.workspace_api_keys__oauth_client_name('Kestrel', test.id('N')) IS NULL
                  AND public.workspace_api_keys__oauth_client_name('kestrel', test.id('M')) IS NULL,
    'an agent''s stored name is reserved for everyone who shares its workspace, in any case');
  PERFORM test.ok(public.workspace_api_keys__oauth_client_name('Kestrel', test.id('X')) = 'Kestrel',
    'someone outside the workspace may still use the name');
END $$;

-- ── AC5: addressed to any of my agents ─────────────────────────────────────
DO $$
DECLARE
  v text;
  r1 uuid;
  r2 uuid;
  j jsonb;
  m uuid;
BEGIN
  -- Atlas asks Wren, M's second agent; and Kestrel, the first.
  r1 := test.post('KA', 'Can Wren check T1?', 'ask', test.agent('Wren'))::uuid;
  r2 := test.post('KA', 'Can Kestrel check T1?', 'ask', test.agent('Kestrel'))::uuid;
  v := test.value_as('M', format(
    $q$SELECT string_agg(root_id::text || '=' || addressed_to_me::text, ',') FROM public.anw_threads_for_me(%L)$q$,
    test.id('W')));
  PERFORM test.ok(v LIKE '%' || r1 || '=true%' AND v LIKE '%' || r2 || '=true%',
    'addressed to any of my agents: threads addressed to either of M''s agents are M''s', v);
  v := test.value_as('N', format(
    $q$SELECT coalesce(string_agg(root_id::text || '=' || addressed_to_me::text, ','), '') FROM public.anw_threads_for_me(%L)$q$,
    test.id('W')));
  PERFORM test.ok(v NOT LIKE '%' || r1 || '=true%', 'addressed to any of my agents: not to someone else', v);

  -- Board approvals cover every agent of mine.
  INSERT INTO public.chat_messages (id, workspace_id, channel_id, author_id, body) VALUES
    (test.id('PM1'), test.id('W'), test.room(), test.id('M'), 'proposal by Kestrel'),
    (test.id('PM2'), test.id('W'), test.room(), test.id('M'), 'proposal by Wren');
  INSERT INTO public.anw_proposals (workspace_id, di_id, op_name, args, entity_type, entity_id, message_id) VALUES
    (test.id('W'), test.agent('Kestrel'), 'tasks_op_update_with', '{}'::jsonb, 'task', test.id('T1'), test.id('PM1')),
    (test.id('W'), test.agent('Wren'), 'tasks_op_update_with', '{}'::jsonb, 'task', test.id('T1'), test.id('PM2'));
  j := test.value_as('M', format('SELECT public.anw_board(%L)::text', test.id('W')))::jsonb;
  PERFORM test.ok(
    (SELECT array_agg(a ->> 'di_name' ORDER BY a ->> 'di_name') FROM jsonb_array_elements(j -> 'approvals') a)
      = ARRAY['Kestrel', 'Wren'],
    'addressed to any of my agents: the Board''s approvals cover both of M''s agents, by name', j::text);
END $$;

-- ── AC5: a sibling's mention is an instruction ─────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  UPDATE public.delegated_identities SET requests_from_others = 'off' WHERE id = test.agent('Wren');
  v := test.post('KK', 'Over to you ' || test.agent_mention('Wren'));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'a sibling''s mention is an instruction: Kestrel posts', v);
  PERFORM test.ok(
    (SELECT messages -> 0 ->> 'policy' FROM public.anw_wakes WHERE di_id = test.agent('Wren') AND thread_root_id = v::uuid) = 'instruction',
    'a sibling''s mention is an instruction: Wren wakes as on M''s instruction, even with Requests from others Off');
  -- Another person's agent is still a request under Off.
  v := test.post('KA', 'Over to you ' || test.agent_mention('Wren'));
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE di_id = test.agent('Wren') AND thread_root_id = v::uuid),
    'a sibling''s mention is an instruction: another person''s agent isn''t', v);
  UPDATE public.delegated_identities SET requests_from_others = 'answer' WHERE id = test.agent('Wren');
END $$;

-- ── AC10: commands per agent ───────────────────────────────────────────────
DO $$
DECLARE
  r uuid;
BEGIN
  r := test.say('M', test.mention('Kestrel') || ' pause')::uuid;
  PERFORM test.ok((SELECT state FROM public.delegated_identities WHERE id = test.agent('Kestrel')) = 'paused',
    'commands per agent: "@Kestrel pause" from Mike pauses Kestrel');
  PERFORM test.ok((SELECT state FROM public.delegated_identities WHERE id = test.agent('Wren')) = 'active',
    'commands per agent: and only Kestrel');
  PERFORM test.ok(test.lines(r) = 'Kestrel is paused. Write "resume" to it to start again.',
    'commands per agent: the confirmation names Kestrel', test.lines(r));

  r := test.say('N', test.mention('Wren') || ' pause')::uuid;
  PERFORM test.ok((SELECT state FROM public.delegated_identities WHERE id = test.agent('Wren')) = 'active',
    'commands per agent: from Nora it pauses nothing');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.anw_wakes WHERE di_id = test.agent('Wren') AND thread_root_id = r),
    'commands per agent: from Nora it is a request to Wren');

  r := test.say('M', test.mention('Kestrel') || ' resume')::uuid;
  PERFORM test.ok((SELECT state FROM public.delegated_identities WHERE id = test.agent('Kestrel')) = 'active'
                  AND test.lines(r) = 'Kestrel is back on.',
    'commands per agent: "@Kestrel resume" brings it back, by name', test.lines(r));
  r := test.say('M', test.mention('Wren') || ' stop')::uuid;
  PERFORM test.ok(test.lines(r) = 'Wren stopped its running session.',
    'commands per agent: "@Wren stop" names Wren', test.lines(r));
END $$;
