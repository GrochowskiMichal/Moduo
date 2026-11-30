-- ANW-7 (specs/anw-v1.md decision 15, 21 "Quiet channel"; AC10, AC11, AC31):
-- the D.I. channel and its typed threads.
--
-- Cast: O owns W (Duo, chat on, ANW on). M and N are admins, X a member.
-- M and N have D.I.s with bound keys KM and KN. WOFF has ANW off. SB is a
-- shared project; PB is M's private one. T1 (SB) is assigned to N, T3 (SB) to
-- nobody, T4 (SB) is linked to T1, T2 (PB) only M sees. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N', 'X', 'Z']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Nora Ng' WHERE id = test.id('N');
UPDATE public.profiles SET display_name = 'Xavi Xu' WHERE id = test.id('X');
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'ANW on'),
  (test.id('WOFF'), test.id('O'), 'ANW off');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'admin'),
  (test.id('W'), test.id('X'), 'member'),
  (test.id('WOFF'), test.id('M'), 'admin')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_channel.test.sql')
ON CONFLICT DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001'),
  (test.id('PB'), test.id('W'), test.id('M'), 'Mine', false, '0002');
-- The shared project is the workspace's; the private one stays M's.
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'bucket', test.id('SB'), 'workspace', NULL, 'edit', test.id('O'))
ON CONFLICT DO NOTHING;
DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id = test.id('PB') AND subject_type = 'workspace';

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;

-- A key call's single value, or '<sqlstate> <message>'.
CREATE FUNCTION test.key_val(p_key text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  PERFORM set_config('request.headers', json_build_object('x-moduo-key-id', test.ref(p_key))::text, true);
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

CREATE FUNCTION test.make_key(p_who text, p_name text, p_di uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  v := test.value_as(p_who, format(
    $q$SELECT (public.workspace_api_keys_create(%L, %L, '{"tasks": "edit", "chat": "edit", "links": "edit"}'::jsonb, NULL, %L)).id::text$q$,
    test.id('W'), p_name, p_di));
  IF v ~ '^[0-9a-f-]{36}$' THEN
    INSERT INTO test.ids VALUES (p_name, v::uuid) ON CONFLICT (name) DO UPDATE SET id = EXCLUDED.id;
    RETURN 'ok';
  END IF;
  RETURN v;
END;
$$;

-- A D.I. post through its key: the new message's id, or the error.
CREATE FUNCTION test.post(p_key text, p_channel uuid, p_body text, p_parent uuid DEFAULT NULL,
                          p_act text DEFAULT NULL, p_type text DEFAULT NULL, p_id uuid DEFAULT NULL,
                          p_addressed uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format(
    $q$SELECT (public.chat_op_agent_post(%L, %L, %L, %L, %L, %L, %L, %L)).id::text$q$,
    test.id('W'), p_channel, p_body, p_parent, p_act, p_type, p_id, p_addressed))
$$;

CREATE FUNCTION test.room() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.chat_channels WHERE workspace_id = test.id('W') AND anw_room
$$;

-- Where the session rule (RLS), the per-person rule and the set-based rule
-- disagree about the D.I. channel, for each person of the cast.
CREATE FUNCTION test.room_rule_mismatches() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(u, ' ' ORDER BY u)
    FROM unnest(ARRAY['O', 'M', 'N', 'X', 'Z']) AS u
   CROSS JOIN LATERAL (
     SELECT test.value_as(u, format('SELECT public.chat_can_read_channel(%L)::text', test.room())) AS session,
            public.chat__can_read_channel_as(test.room(), test.id(u))::text AS given,
            (test.room() IN (SELECT public.chat__readable_channel_ids(test.id('W'), test.id(u))))::text AS listed) r
   WHERE r.session IS DISTINCT FROM r.given OR r.given IS DISTINCT FROM r.listed
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('M', format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act", "tasks": "act"}'::jsonb)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I.', v);
  v := test.as_user('N', format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act", "tasks": "act"}'::jsonb)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: N has a D.I.', v);
  PERFORM test.ok(test.make_key('M', 'KM', test.di('M')) = 'ok', 'setup: M''s D.I. key');
  PERFORM test.ok(test.make_key('N', 'KN', test.di('N')) = 'ok', 'setup: N''s D.I. key');
  v := test.as_user('M', format('SELECT public.chat_op_bootstrap(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W', v);
  INSERT INTO test.ids SELECT 'G', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND is_default;

  INSERT INTO public.tasks (id, workspace_id, owner_id, bucket_id, title, assignee_id) VALUES
    (test.id('T1'), test.id('W'), test.id('O'), test.id('SB'), 'Assigned to N', test.id('N')),
    (test.id('T3'), test.id('W'), test.id('O'), test.id('SB'), 'Nobody''s', NULL),
    (test.id('T4'), test.id('W'), test.id('O'), test.id('SB'), 'Linked to T1', NULL),
    (test.id('T2'), test.id('W'), test.id('M'), test.id('PB'), 'Private to M', NULL);
  v := test.as_user('O', format($q$SELECT public.links_op_create(%L, 'task', %L, 'task', %L)$q$,
    test.id('W'), test.id('T4'), test.id('T1')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: T4 links to T1', v);
  PERFORM test.ok(test.value_as('N', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$,
      test.id('W'), test.id('T3'))) = 'true'
    AND test.value_as('N', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$,
      test.id('W'), test.id('T2'))) = 'false'
    AND test.value_as('M', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$,
      test.id('W'), test.id('T2'))) = 'true',
    'setup: N sees the shared project''s tasks but not M''s private one');
END $$;

-- ── AC10: enabling creates the D.I. channel with every member ───────────────
DO $$
DECLARE
  v text;
  r record;
BEGIN
  PERFORM test.ok(test.room() IS NULL, 'enabling creates the D.I. channel with every member: none before the hook');
  PERFORM public.anw__enable_workspace(test.id('W'));
  SELECT * INTO r FROM public.chat_channels WHERE id = test.room();
  PERFORM test.ok(r.id IS NOT NULL AND r.name = 'D.I.' AND r.kind = 'channel' AND NOT r.is_private
                  AND r.archived_at IS NULL AND r.deleted_at IS NULL,
    'enabling creates the D.I. channel with every member: a public channel named "D.I."', r.name);
  PERFORM test.ok((SELECT array_agg(user_id ORDER BY user_id) FROM public.chat_members
                    WHERE channel_id = test.room() AND left_at IS NULL)
                  = (SELECT array_agg(u ORDER BY u) FROM unnest(ARRAY[test.id('O'), test.id('M'), test.id('N'), test.id('X')]) u),
    'enabling creates the D.I. channel with every member: owner and every member are in it');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_members
                               WHERE channel_id = test.room() AND notify_level <> 'mentions'),
    'every member starts on the quiet default (mentions)');

  -- Re-running keeps one channel, and brings back nobody who left.
  UPDATE public.chat_members SET left_at = now() WHERE channel_id = test.room() AND user_id = test.id('X');
  PERFORM public.anw__enable_workspace(test.id('W'));
  PERFORM test.ok((SELECT count(*) FROM public.chat_channels WHERE workspace_id = test.id('W') AND anw_room) = 1,
    'enabling again keeps one D.I. channel per workspace');
  PERFORM test.ok((SELECT left_at FROM public.chat_members WHERE channel_id = test.room() AND user_id = test.id('X')) IS NOT NULL,
    'enabling again doesn''t bring back someone who left');
  UPDATE public.chat_members SET left_at = NULL WHERE channel_id = test.room() AND user_id = test.id('X');

  -- A new member joins it.
  INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('W'), test.id('Z'), 'member');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_members WHERE channel_id = test.room() AND user_id = test.id('Z')),
    'enabling creates the D.I. channel with every member: a new member joins it');

  -- Off: no channel, no hook.
  BEGIN
    PERFORM public.anw__enable_workspace(test.id('WOFF'));
    v := 'ran';
  EXCEPTION WHEN OTHERS THEN
    v := SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM test.ok(v LIKE '42501%Not available in this workspace.%'
                  AND NOT EXISTS (SELECT 1 FROM public.chat_channels WHERE workspace_id = test.id('WOFF') AND anw_room),
    'the hook refuses a workspace with ANW off', v);
  PERFORM test.ok(
    NOT has_function_privilege('authenticated', 'public.anw__enable_workspace(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw__enable_workspace(uuid)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.anw__enable_workspace(uuid)', 'EXECUTE'),
    'the hook is the service role''s');
  PERFORM test.ok(
    to_regprocedure('public.chat_op_agent_post(uuid,uuid,text,uuid)') IS NULL
    AND NOT has_function_privilege('authenticated', 'public.chat_op_agent_post(uuid,uuid,text,uuid,text,text,uuid,uuid)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.chat_op_agent_post(uuid,uuid,text,uuid,text,text,uuid,uuid)', 'EXECUTE'),
    'chat_op_agent_post has one signature, the service role''s');
END $$;

-- ── AC10: typed messages bound to one item; wrap folds ─────────────────────
DO $$
DECLARE
  v text;
  r record;
BEGIN
  v := test.post('KM', test.room(), 'Who takes T1?', NULL, 'open', 'task', test.id('T1'));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'typed messages bound to one item; wrap folds: an OPEN about a task posts', v);
  IF v ~ '^[0-9a-f-]{36}$' THEN INSERT INTO test.ids VALUES ('R1', v::uuid); END IF;
  SELECT * INTO r FROM public.chat_messages WHERE id = test.ref('R1');
  PERFORM test.ok(r.di_act = 'open' AND r.topic_type = 'task' AND r.topic_id = test.id('T1') AND r.di_id = test.di('M'),
    'the root stores its type, its item and its D.I.');

  v := test.post('KN', NULL, 'I will', test.ref('R1'), 'commit');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'a typed reply posts in the thread', v);
  IF v ~ '^[0-9a-f-]{36}$' THEN INSERT INTO test.ids VALUES ('R1a', v::uuid); END IF;
  SELECT * INTO r FROM public.chat_messages WHERE id = test.ref('R1a');
  PERFORM test.ok(r.di_act = 'commit' AND r.topic_type = 'task' AND r.topic_id = test.id('T1') AND r.parent_id = test.ref('R1'),
    'a reply is bound to its thread''s item');

  v := test.post('KN', NULL, 'Other item', test.ref('R1'), 'inform', 'task', test.id('T3'));
  PERFORM test.ok(v LIKE '22023%one item%', 'a reply can''t move its thread to another item', v);
  v := test.post('KM', test.room(), 'No item', NULL, 'open');
  PERFORM test.ok(v LIKE '22023%about one item%', 'a thread root needs an item', v);
  v := test.post('KM', test.room(), 'Plain words');
  PERFORM test.ok(v LIKE '22023%about one item%', 'a D.I.''s plain root in the D.I. channel needs a type and an item too', v);
  v := test.post('KM', test.room(), 'Shouting', NULL, 'shout', 'task', test.id('T1'));
  PERFORM test.ok(v LIKE '22023%type%', 'types are checked', v);
  v := test.post('KM', test.room(), 'Odd item', NULL, 'open', 'contact', test.id('T1'));
  PERFORM test.ok(v LIKE '22023%', 'item types are checked', v);
  v := test.post('KN', test.room(), 'Secret', NULL, 'open', 'task', test.id('T2'));
  PERFORM test.ok(v LIKE 'P0002%', 'a D.I. can''t open a thread on an item its person can''t see', v);
  v := test.post('KM', test.ref('G'), 'Typed elsewhere', NULL, 'open', 'task', test.id('T1'));
  PERFORM test.ok(v LIKE '22023%D.I. channel%', 'typed messages live only in the D.I. channel', v);
  v := test.post('KM', test.room(), 'Asking N', NULL, 'ask', 'task', test.id('T3'), gen_random_uuid());
  PERFORM test.ok(v LIKE '22023%D.I.%', 'a message is addressed only to a live D.I. of the workspace', v);
  v := test.as_user('M', format($q$SELECT (public.chat_op_send(gen_random_uuid(), %L, 'by hand')).id$q$, test.room()));
  PERFORM test.ok(v LIKE 'ok %', 'people post plain messages in the D.I. channel', v);
  -- Past the grants too (as an op would write it): the row trigger refuses.
  v := test.as_op('M', format(
    $q$INSERT INTO public.chat_messages (workspace_id, channel_id, author_id, author_kind, body, format_version, di_act, topic_type, topic_id)
       VALUES (%L, %L, %L, 'user', 'forged', 2, 'open', 'task', %L)$q$,
    test.id('W'), test.room(), test.id('M'), test.id('T1')));
  PERFORM test.ok(v LIKE '%Only a D.I. posts typed messages.%', 'a person can''t write a typed message by hand', v);

  -- Wrap up folds the thread: the root is wrapped, its replies leave the stream.
  v := test.as_user('N', format('SELECT public.chat_op_wrap_up(%L, %L)', test.ref('R1'), test.ref('R1a')));
  PERFORM test.ok(v LIKE 'ok %', 'typed messages bound to one item; wrap folds: a person wraps the thread', v);
  PERFORM test.ok((SELECT wrapped_at IS NOT NULL AND settled_id = test.ref('R1a') FROM public.chat_messages WHERE id = test.ref('R1')),
    'the wrapped root carries the fold');
  v := test.key_val('KN', format('SELECT count(*)::text FROM public.anw_threads_for_me(%L) WHERE root_id = %L',
    test.id('W'), test.ref('R1')));
  PERFORM test.ok(v = '0', 'a wrapped thread is no longer open', v);
END $$;

-- ── AC11: a D.I. lists only threads about items its person can see and is connected to
DO $$
DECLARE
  v text;
  v_ids text;
BEGIN
  -- A second, open thread on T1 (assigned to N).
  v := test.post('KM', test.room(), 'T1 again', NULL, 'open', 'task', test.id('T1'));
  INSERT INTO test.ids VALUES ('A1', v::uuid);
  -- T3: nobody's, N not connected.
  v := test.post('KM', test.room(), 'T3 alone', NULL, 'inform', 'task', test.id('T3'));
  INSERT INTO test.ids VALUES ('A3', v::uuid);
  -- T4: linked to T1, one hop.
  v := test.post('KM', test.room(), 'T4 linked', NULL, 'open', 'task', test.id('T4'));
  INSERT INTO test.ids VALUES ('A4', v::uuid);
  -- T3 again, mentioning N.
  v := test.post('KM', test.room(), 'T3 for <@' || test.id('N') || '>', NULL, 'ask', 'task', test.id('T3'), test.di('N'));
  INSERT INTO test.ids VALUES ('A5', v::uuid);
  -- T2: N can't see it, even when named.
  v := test.post('KM', test.room(), 'T2 for <@' || test.id('N') || '>', NULL, 'open', 'task', test.id('T2'));
  INSERT INTO test.ids VALUES ('A2', v::uuid);
  PERFORM test.ok((SELECT count(*) FROM test.ids WHERE name IN ('A1', 'A2', 'A3', 'A4', 'A5')) = 5,
    'setup: five open threads');
  -- T3 once more, addressed to M's D.I. without naming M (M isn't connected to T3).
  v := test.post('KN', test.room(), 'T3, over to you', NULL, 'handoff', 'task', test.id('T3'), test.di('M'));
  INSERT INTO test.ids VALUES ('A6', v::uuid);

  v_ids := test.key_val('KN', format(
    $q$SELECT string_agg(root_id::text, ',' ORDER BY root_id) FROM public.anw_threads_for_me(%L)$q$, test.id('W')));
  PERFORM test.ok(v_ids LIKE '%' || test.ref('A1') || '%',
    'a D.I. lists only threads about items its person can see and is connected to: assigned', v_ids);
  PERFORM test.ok(v_ids LIKE '%' || test.ref('A4') || '%', 'linked one hop away is connected', v_ids);
  PERFORM test.ok(v_ids LIKE '%' || test.ref('A5') || '%', 'mentioned is connected', v_ids);
  PERFORM test.ok(v_ids NOT LIKE '%' || test.ref('A3') || '%', 'an item N isn''t connected to stays out', v_ids);
  PERFORM test.ok(v_ids NOT LIKE '%' || test.ref('A2') || '%', 'an item N can''t see never comes back, even when N is named', v_ids);

  -- Project member: M's private project is M's; M's D.I. gets T2's thread.
  v_ids := test.key_val('KM', format(
    $q$SELECT string_agg(root_id::text, ',' ORDER BY root_id) FROM public.anw_threads_for_me(%L)$q$, test.id('W')));
  PERFORM test.ok(v_ids LIKE '%' || test.ref('A2') || '%' AND v_ids NOT LIKE '%' || test.ref('A1') || '%',
    'project member is connected; another person''s assignment is not', v_ids);
  PERFORM test.ok(v_ids LIKE '%' || test.ref('A6') || '%', 'a thread addressed to my D.I. is listed', v_ids);
  PERFORM test.ok(v_ids NOT LIKE '%' || test.ref('A3') || '%', 'one on the same item that isn''t stays out', v_ids);

  -- The row says what it is about.
  v := test.key_val('KN', format(
    $q$SELECT di_act || '|' || topic_type || '|' || topic_id || '|' || coalesce(topic_label, '-') || '|' || addressed_to_me
         FROM public.anw_threads_for_me(%L) WHERE root_id = %L$q$, test.id('W'), test.ref('A5')));
  PERFORM test.ok(v = 'ask|task|' || test.id('T3') || '|Nobody''s|true', 'a thread row carries its type, item and whether it asks my D.I.', v);

  -- Through a key the list is chat text: it needs Chat: View, and names an
  -- item only of a type the key may see (security fix, anw-threads-scope).
  v := test.value_as('N', format(
    $q$SELECT (public.workspace_api_keys_create(%L, 'KN no chat', '{"tasks": "edit"}'::jsonb, NULL, NULL)).id::text$q$, test.id('W')));
  INSERT INTO test.ids VALUES ('KN0', v::uuid);
  v := test.value_as('N', format(
    $q$SELECT (public.workspace_api_keys_create(%L, 'KN chat only', '{"chat": "view"}'::jsonb, NULL, NULL)).id::text$q$, test.id('W')));
  INSERT INTO test.ids VALUES ('KNC', v::uuid);
  v := test.key_val('KN0', format('SELECT count(*)::text FROM public.anw_threads_for_me(%L)', test.id('W')));
  PERFORM test.ok(v LIKE '42501%Chat: View%', 'a key without Chat: View reads no threads', v);
  v := test.key_val('KNC', format(
    $q$SELECT coalesce(topic_type, '-') || '|' || coalesce(topic_id::text, '-') || '|' || coalesce(topic_label, '-') || '|' || body
         FROM public.anw_threads_for_me(%L) WHERE root_id = %L$q$, test.id('W'), test.ref('A5')));
  PERFORM test.ok(v LIKE '-|-|-|T3 for %', 'a key with Chat: View but Tasks: None reads the thread without its item', v);
  v := test.key_val('KN', format(
    $q$SELECT topic_label FROM public.anw_threads_for_me(%L) WHERE root_id = %L$q$, test.id('W'), test.ref('A5')));
  PERFORM test.ok(v = 'Nobody''s', 'a key with Tasks: View still reads the item''s title', v);

  -- A person reads their own list; ANW off answers nothing.
  v := test.value_as('N', format('SELECT count(*)::text FROM public.anw_threads_for_me(%L)', test.id('W')));
  PERFORM test.ok(v = '3', 'the person reads the same list in the app', v);
  PERFORM test.ok(test.room() IN (SELECT public.chat__readable_channel_ids(test.id('W'), test.id('N'))),
    'with ANW on the D.I. channel is readable');
  v := test.value_as('N', format('SELECT (count(*) > 0)::text FROM public.chat_messages WHERE channel_id = %L', test.room()));
  PERFORM test.ok(v = 'true', 'with ANW on its messages read through RLS', v);
  PERFORM test.ok(test.room_rule_mismatches() IS NULL, 'parity: the three read rules agree on the D.I. channel (on)',
    test.room_rule_mismatches());
  v := test.value_as('X', format('SELECT count(*)::text FROM public.anw_threads_for_me(%L)', test.id('WOFF')));
  PERFORM test.ok(v LIKE '%Not a member of this workspace.%', 'a non-member learns nothing, not even that ANW is off', v);
  INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES (test.id('WOFF'), 'anw', 'anw_channel.test.sql');
  v := test.value_as('X', format('SELECT count(*)::text FROM public.anw_threads_for_me(%L)', test.id('WOFF')));
  PERFORM test.ok(v LIKE '%Not a member of this workspace.%', 'a non-member gets nothing', v);
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('WOFF') AND feature = 'anw';
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw';
  v := test.value_as('N', format('SELECT count(*)::text FROM public.anw_threads_for_me(%L)', test.id('W')));
  PERFORM test.ok(v LIKE '%Not available in this workspace.%', 'with ANW off the list refuses', v);
  v := test.post('KM', test.room(), 'Off', NULL, 'open', 'task', test.id('T1'));
  PERFORM test.ok(v NOT LIKE '________-%', 'with ANW off a D.I. posts no typed message', v);
  -- The channel is hidden while off: no reads list it, nobody posts in it.
  PERFORM test.ok(test.room() NOT IN (SELECT public.chat__readable_channel_ids(test.id('W'), test.id('N'))),
    'with ANW off the D.I. channel is in no one''s readable set');
  v := test.value_as('N', format('SELECT count(*)::text FROM public.chat_messages WHERE channel_id = %L', test.room()));
  PERFORM test.ok(v = '0', 'with ANW off its messages don''t read through RLS', v);
  v := test.value_as('O', format('SELECT count(*)::text FROM public.chat_channels WHERE id = %L', test.room()));
  PERFORM test.ok(v = '0', 'nor the channel itself, for the owner either', v);
  PERFORM test.ok(test.room_rule_mismatches() IS NULL, 'parity: the three read rules agree on the D.I. channel (off)',
    test.room_rule_mismatches());
  v := test.key_val('KN', format($q$SELECT count(*)::text FROM public.chat_agent_conversations(%L) WHERE id = %L$q$,
    test.id('W'), test.room()));
  PERFORM test.ok(v = '0', 'with ANW off a key doesn''t list it', v);
  v := test.as_user('N', format($q$SELECT (public.chat_op_send(gen_random_uuid(), %L, 'still here?')).id$q$, test.room()));
  PERFORM test.ok(v NOT LIKE 'ok%' AND v LIKE '42501%', 'with ANW off a person can''t post there', v);
  INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES (test.id('W'), 'anw', 'anw_channel.test.sql');
END $$;

-- ── AC31: the D.I. channel notifies only what is addressed to me ───────────
DO $$
DECLARE
  v text;
BEGIN
  -- N joins A3's thread by hand; in General the same reply would reach N.
  v := test.as_user('N', format($q$SELECT (public.chat_op_send(gen_random_uuid(), %L, 'watching', %L)).id$q$,
    test.room(), test.ref('A3')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: N replies in a D.I. thread', v);
  v := test.post('KM', NULL, 'Still on it', test.ref('A3'), 'inform');
  INSERT INTO test.ids VALUES ('Q1', v::uuid);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_catchup WHERE user_id = test.id('N') AND message_id = test.ref('Q1')),
    'the D.I. channel notifies only what is addressed to me: a reply in a thread I''m in is quiet');
  v := test.post('KM', test.room(), 'Everyone <!channel>', NULL, 'inform', 'task', test.id('T3'));
  INSERT INTO test.ids VALUES ('Q2', v::uuid);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_catchup WHERE message_id = test.ref('Q2')),
    'an @channel there is quiet', v);
  v := test.post('KM', NULL, 'Over to you <@' || test.id('N') || '>', test.ref('A3'), 'handoff', NULL, NULL, test.di('N'));
  INSERT INTO test.ids VALUES ('Q3', v::uuid);
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_catchup WHERE user_id = test.id('N') AND message_id = test.ref('Q3') AND reason = 'mention'),
    'a mention of me notifies', v);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_catchup WHERE user_id <> test.id('N') AND message_id = test.ref('Q3')),
    'and only me', v);

  -- Someone who chose "all" for the channel keeps it.
  UPDATE public.chat_members SET notify_level = 'all' WHERE channel_id = test.room() AND user_id = test.id('X');
  v := test.post('KN', test.room(), 'Loud for X', NULL, 'inform', 'task', test.id('T3'));
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_catchup WHERE user_id = test.id('X') AND message_id::text = v),
    'a member who turned on every message gets them', v);

  -- Control: a normal channel still notifies the thread's people.
  -- (N's D.I. posts here: M's key has spent its ten posts in ten seconds.)
  v := test.key_val('KN', format($q$SELECT (public.chat_op_agent_post(%L, %L, 'Plain root')).id::text$q$, test.id('W'), test.ref('G')));
  INSERT INTO test.ids VALUES ('GR', v::uuid);
  PERFORM test.as_user('M', format($q$SELECT public.chat_op_send(gen_random_uuid(), %L, 'me too', %L)$q$, test.ref('G'), test.ref('GR')));
  v := test.key_val('KN', format($q$SELECT (public.chat_op_agent_post(%L, NULL, 'Reply', %L)).id::text$q$, test.id('W'), test.ref('GR')));
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_catchup WHERE user_id = test.id('M') AND message_id::text = v AND reason = 'reply'),
    'outside the D.I. channel a thread reply still reaches its people', v);
END $$;

-- ── The D.I. channel stays: no rename, archive, delete or going private ─────
DO $$
DECLARE
  v text;
  v_name text := (SELECT name FROM public.chat_channels WHERE id = test.room());
BEGIN
  PERFORM test.ok(public.chat__is_manager((SELECT c FROM public.chat_channels c WHERE c.id = test.room()), test.id('O')),
    'setup: the owner manages the D.I. channel');
  v := test.as_user('O', format($q$SELECT public.chat_op_update_channel(%L, 'Bots')$q$, test.room()));
  PERFORM test.ok(v LIKE '%The D.I. channel can''t be renamed%', 'the owner can''t rename the D.I. channel', v);
  v := test.as_user('O', format('SELECT public.chat_op_archive_channel(%L)', test.room()));
  PERFORM test.ok(v LIKE '%The D.I. channel can''t be archived%', 'the owner can''t archive the D.I. channel', v);
  v := test.as_user('M', format('SELECT public.chat_op_delete_channel(%L)', test.room()));
  PERFORM test.ok(v LIKE '%The D.I. channel can''t be deleted%', 'an admin can''t delete the D.I. channel', v);
  v := test.as_user('O', format('SELECT public.chat_op_make_private(%L)', test.room()));
  PERFORM test.ok(v LIKE '%The D.I. channel stays public%', 'nor make it private', v);
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_channels WHERE id = test.room() AND name = v_name
                            AND archived_at IS NULL AND deleted_at IS NULL AND NOT is_private AND anw_room),
    'the D.I. channel is unchanged');
  -- Its topic is a manager's, as anywhere.
  v := test.as_user('O', format($q$SELECT public.chat_op_update_channel(%L, NULL, 'Where D.I.s talk')$q$, test.room()));
  PERFORM test.ok(v LIKE 'ok %', 'its topic can change', v);
  -- Not even a direct write un-marks it.
  BEGIN
    UPDATE public.chat_channels SET anw_room = false WHERE id = test.room();
    PERFORM test.ok(false, 'the D.I. mark can''t be taken off');
  EXCEPTION WHEN OTHERS THEN
    PERFORM test.ok(SQLERRM LIKE '%The D.I. channel%', 'the D.I. mark can''t be taken off', SQLERRM);
  END;
END $$;

-- ── The D.I. channel is outside the Chat mandate (Watch posts there only) ───
DO $$
DECLARE
  v text;
BEGIN
  UPDATE public.delegated_identities SET mandate = mandate || '{"chat": "watch"}'::jsonb WHERE id = test.di('N');
  v := test.post('KN', test.room(), 'Watching, but this is ours', NULL, 'inform', 'task', test.id('T3'));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'a D.I. on Chat Watch posts a typed message in the D.I. channel', v);
  v := test.key_val('KN', format($q$SELECT (public.chat_op_agent_post(%L, %L, 'In General')).id::text$q$, test.id('W'), test.ref('G')));
  PERFORM test.ok(v LIKE '42501%', 'but not in another channel: there the mandate applies', v);
  PERFORM test.ok(coalesce(current_setting('anw.room_post', true), '') = '', 'the exemption ends with the post');
  -- Its person's own Chat access still holds: a viewer's D.I. can't post there.
  UPDATE public.workspace_members SET role = 'viewer' WHERE workspace_id = test.id('W') AND user_id = test.id('N');
  v := test.post('KN', test.room(), 'As a viewer', NULL, 'inform', 'task', test.id('T3'));
  PERFORM test.ok(v NOT LIKE '________-%', 'the person''s own Chat access still caps it', v);
  UPDATE public.workspace_members SET role = 'admin' WHERE workspace_id = test.id('W') AND user_id = test.id('N');
  UPDATE public.delegated_identities SET mandate = mandate || '{"chat": "act"}'::jsonb WHERE id = test.di('N');
END $$;

-- ── Erasure: an account whose D.I. posted, then the workspace, delete ───────
DO $$
DECLARE
  v text;
BEGIN
  BEGIN
    DELETE FROM auth.users WHERE id = test.id('M');
    v := 'ok';
  EXCEPTION WHEN OTHERS THEN
    v := SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM test.ok(v = 'ok', 'an account whose D.I. wrote typed messages deletes', v);
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_messages WHERE id = test.ref('R1') AND di_act = 'open' AND di_id IS NULL),
    'its typed messages stay, without the D.I.');
  BEGIN
    DELETE FROM public.workspaces WHERE id = test.id('W');
    v := 'ok';
  EXCEPTION WHEN OTHERS THEN
    v := SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM test.ok(v = 'ok' AND NOT EXISTS (SELECT 1 FROM public.chat_channels WHERE workspace_id = test.id('W')),
    'the workspace deletes, its D.I. channel with it', v);
END $$;
