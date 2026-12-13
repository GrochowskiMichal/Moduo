-- ANW-15 (specs/anw-v1.md decision 21; AC21, AC22): mentions and wakes.
--
-- Cast: O owns W (Duo, chat on, ANW on). M and N are admins, each with a D.I.
-- bound to a key (KM, KN); neither has Hands-off on. X is a member without a
-- D.I. SB is a bucket everyone edits; MP is M's private bucket. Everything
-- rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N', 'X']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Maciej Mazur' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Nora Ng' WHERE id = test.id('N');
UPDATE public.profiles SET display_name = 'Xavi Xu' WHERE id = test.id('X');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'ANW on');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'admin'),
  (test.id('W'), test.id('X'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_wakes.test.sql')
ON CONFLICT DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001'),
  (test.id('MP'), test.id('W'), test.id('M'), 'Mine', false, '0002');
DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id IN (test.id('SB'), test.id('MP'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('W'), 'bucket', test.id('SB'), 'workspace', NULL, 'edit', test.id('O'));

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;

-- A key call's single value, or '<sqlstate> <message>'. p_wake sets the run's wake.
CREATE FUNCTION test.key_val(p_key text, p_sql text, p_wake uuid DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  PERFORM set_config('request.headers', (jsonb_build_object('x-moduo-key-id', test.ref(p_key))
    || CASE WHEN p_wake IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('x-moduo-wake-id', p_wake) END)::text, true);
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

-- A person's message in the D.I. channel: its id, or the error.
CREATE FUNCTION test.say(p_who text, p_body text, p_parent uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT (public.chat_op_send(gen_random_uuid(), %L, %L, %L)).id::text$q$,
    test.room(), p_body, p_parent))
$$;

-- A D.I.'s post through its key, about T1 (an OPEN unless typed): its id, or the error.
CREATE FUNCTION test.post(p_key text, p_body text, p_act text DEFAULT 'open', p_to uuid DEFAULT NULL,
                          p_parent uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format(
    $q$SELECT (public.chat_op_agent_post(%L, %L, %L, %L, %L, %L, %L, %L)).id::text$q$,
    test.id('W'), test.room(), p_body, p_parent, p_act,
    CASE WHEN p_act IS NULL THEN NULL ELSE 'task' END,
    CASE WHEN p_act IS NULL THEN NULL ELSE test.id('T1') END, p_to))
$$;

CREATE FUNCTION test.mention(p_who text) RETURNS text LANGUAGE sql AS $$
  SELECT 'moduo://di/' || test.di(p_who)
$$;

-- The same mention as an agent writes it (v1 markup, stored as moduo://di/<id>).
CREATE FUNCTION test.agent_mention(p_who text) RETURNS text LANGUAGE sql AS $$
  SELECT '<moduo:di:' || test.di(p_who) || '|D.I.>'
$$;

-- Messages waiting for a D.I. in the thread of p_root.
CREATE FUNCTION test.waiting(p_who text, p_root uuid) RETURNS integer LANGUAGE sql AS $$
  SELECT coalesce(sum(jsonb_array_length(messages)), 0)::integer FROM public.anw_wakes
   WHERE di_id = test.di(p_who) AND thread_root_id = p_root
$$;

CREATE FUNCTION test.lines(p_root uuid) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(m.body, ' | ' ORDER BY m.created_at)
    FROM public.chat_messages m
   WHERE m.parent_id = p_root AND m.author_id IS NULL AND m.api_key_id IS NULL
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
  w text;
BEGIN
  INSERT INTO public.tasks (id, workspace_id, owner_id, bucket_id, title, status) VALUES
    (test.id('T1'), test.id('W'), test.id('O'), test.id('SB'), 'Shared task', 'todo'),
    (test.id('TP'), test.id('W'), test.id('M'), test.id('MP'), 'Private task', 'todo');
  FOREACH w IN ARRAY ARRAY['M', 'N'] LOOP
    v := test.as_user(w, format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act", "tasks": "act"}'::jsonb)$q$, test.id('W')));
    PERFORM test.ok(v LIKE 'ok %', 'setup: ' || w || ' has a D.I.', v);
    v := test.value_as(w, format(
      $q$SELECT (public.workspace_api_keys_create(%L, %L, '{"tasks": "edit", "chat": "edit"}'::jsonb, NULL, %L)).id::text$q$,
      test.id('W'), 'K' || w, test.di(w)));
    PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: ' || w || ' binds K' || w || ' to the D.I.', v);
    INSERT INTO test.ids VALUES ('K' || w, v::uuid);
  END LOOP;
  v := test.as_user('M', format('SELECT public.chat_op_bootstrap(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W', v);
  PERFORM public.anw__enable_workspace(test.id('W'));
  PERFORM test.ok(test.room() IS NOT NULL, 'setup: the D.I. channel exists');
  PERFORM test.ok(NOT (SELECT bool_or(hands_off) FROM public.delegated_identities WHERE workspace_id = test.id('W')),
    'setup: no D.I. has Hands-off on');
END $$;

-- ── AC21: what wakes and what doesn't ───────────────────────────────────────
DO $$
DECLARE
  r1 uuid;
  r2 uuid;
  v text;
BEGIN
  -- An @mention of D.I. M by its person wakes it, as an instruction.
  r1 := test.say('M', 'Hey ' || test.mention('M') || ' look at this')::uuid;
  PERFORM test.ok(test.waiting('M', r1) = 1, 'mentions and addressed requests wake; INFORM and own messages don''t: an @mention wakes the D.I.');
  PERFORM test.ok((SELECT messages -> 0 ->> 'policy' FROM public.anw_wakes WHERE di_id = test.di('M') AND thread_root_id = r1) = 'instruction',
    'mentions and addressed requests wake; INFORM and own messages don''t: its person''s message is an instruction');
  -- A follow-up in the same thread coalesces into the unclaimed wake.
  v := test.say('M', test.mention('M') || ' and also this', r1);
  PERFORM test.ok((SELECT count(*) FROM public.anw_wakes WHERE di_id = test.di('M') AND thread_root_id = r1) = 1
                  AND test.waiting('M', r1) = 2,
    'mentions and addressed requests wake; INFORM and own messages don''t: wakes in one thread coalesce', v);
  -- A message that mentions no D.I. wakes nobody.
  r2 := test.say('N', 'Nothing for D.I.s here')::uuid;
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE thread_root_id = r2),
    'mentions and addressed requests wake; INFORM and own messages don''t: a plain message wakes nobody');
  -- A D.I. mention notifies nobody (no person mention, no notice).
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_messages WHERE id = r1 AND mentioned_user_ids <> '{}'),
    'mentions and addressed requests wake; INFORM and own messages don''t: a D.I. mention mentions no person');

  -- Typed messages from D.I. N, addressed to D.I. M.
  v := test.post('KN', 'Can you check T1?', 'ask', test.di('M'));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$' AND test.waiting('M', v::uuid) = 1,
    'mentions and addressed requests wake; INFORM and own messages don''t: an ASK addressed to it wakes it', v);
  PERFORM test.ok((SELECT reason FROM public.anw_wakes WHERE thread_root_id = v::uuid) = 'request',
    'mentions and addressed requests wake; INFORM and own messages don''t: as a request');
  v := test.post('KN', 'Please review', 'review', test.di('M'));
  PERFORM test.ok(test.waiting('M', v::uuid) = 1, 'mentions and addressed requests wake; INFORM and own messages don''t: REVIEW wakes', v);
  v := test.post('KN', 'Handing over', 'handoff', test.di('M'));
  PERFORM test.ok(test.waiting('M', v::uuid) = 1, 'mentions and addressed requests wake; INFORM and own messages don''t: HANDOFF wakes', v);
  v := test.post('KN', 'I propose', 'propose', test.di('M'));
  PERFORM test.ok(test.waiting('M', v::uuid) = 1, 'mentions and addressed requests wake; INFORM and own messages don''t: PROPOSE wakes', v);
  v := test.post('KN', 'FYI', 'inform', test.di('M'));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$' AND test.waiting('M', v::uuid) = 0,
    'mentions and addressed requests wake; INFORM and own messages don''t: INFORM doesn''t', v);
  v := test.post('KN', 'Agreed', 'agree', test.di('M'));
  PERFORM test.ok(test.waiting('M', v::uuid) = 0, 'mentions and addressed requests wake; INFORM and own messages don''t: AGREE doesn''t', v);
  v := test.post('KN', 'Will do', 'commit', test.di('M'));
  PERFORM test.ok(test.waiting('M', v::uuid) = 0, 'mentions and addressed requests wake; INFORM and own messages don''t: COMMIT doesn''t', v);
  -- Its own message never wakes it.
  v := test.post('KM', 'Note to self ' || test.agent_mention('M'));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$' AND test.waiting('M', v::uuid) = 0,
    'mentions and addressed requests wake; INFORM and own messages don''t: its own message doesn''t', v);
END $$;

-- ── AC21: Hands-off is irrelevant; D.I.s wake each other ────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.post('KM', 'Over to you ' || test.agent_mention('N'));
  PERFORM test.ok(test.waiting('N', v::uuid) = 1,
    'a D.I. without Hands-off wakes and is woken by another D.I.: D.I. M wakes D.I. N, both Hands-off off', v);
  PERFORM test.ok((SELECT asked_by = test.id('M') AND asked_by_di = test.di('M') FROM public.anw_wakes WHERE thread_root_id = v::uuid),
    'a D.I. without Hands-off wakes and is woken by another D.I.: the request counts as its person''s');
  UPDATE public.delegated_identities SET hands_off = true WHERE id = test.di('N');
  v := test.post('KM', 'Again ' || test.agent_mention('N'));
  PERFORM test.ok(test.waiting('N', v::uuid) = 1,
    'a D.I. without Hands-off wakes and is woken by another D.I.: still woken with Hands-off on', v);
  UPDATE public.delegated_identities SET hands_off = false WHERE id = test.di('N');
END $$;

-- ── AC22: requests from others follow the setting ───────────────────────────
DO $$
DECLARE
  r uuid;
  v text;
BEGIN
  PERFORM test.ok((SELECT requests_from_others FROM public.delegated_identities WHERE id = test.di('M')) = 'answer',
    'requests from others follow the setting; answers use shared items only: Answer only is the default');
  r := test.say('X', test.mention('M') || ' what is T1 about?')::uuid;
  PERFORM test.ok((SELECT messages -> 0 ->> 'policy' FROM public.anw_wakes WHERE thread_root_id = r) = 'answer',
    'requests from others follow the setting; answers use shared items only: another person''s message is a request under Answer only');
  -- A D.I.'s request is its person's: N's D.I. asks M's under the same rule.
  v := test.post('KN', test.agent_mention('M') || ' status?');
  PERFORM test.ok((SELECT messages -> 0 ->> 'policy' FROM public.anw_wakes WHERE thread_root_id = v::uuid) = 'answer',
    'requests from others follow the setting; answers use shared items only: a D.I.''s request is read as its person''s', v);

  UPDATE public.delegated_identities SET requests_from_others = 'propose' WHERE id = test.di('M');
  r := test.say('X', test.mention('M') || ' rename T1?')::uuid;
  PERFORM test.ok((SELECT messages -> 0 ->> 'policy' FROM public.anw_wakes WHERE thread_root_id = r) = 'propose',
    'requests from others follow the setting; answers use shared items only: May propose');
  -- Its own person is never limited by the setting.
  r := test.say('M', test.mention('M') || ' do it')::uuid;
  PERFORM test.ok((SELECT messages -> 0 ->> 'policy' FROM public.anw_wakes WHERE thread_root_id = r) = 'instruction',
    'requests from others follow the setting; answers use shared items only: its person still instructs');

  UPDATE public.delegated_identities SET requests_from_others = 'off' WHERE id = test.di('M');
  r := test.say('X', test.mention('M') || ' hello?')::uuid;
  PERFORM test.ok(test.waiting('M', r) = 0,
    'requests from others follow the setting; answers use shared items only: Off creates no wake');
  PERFORM test.ok(test.lines(r) = 'Maciej''s agent only takes requests from Maciej',
    'requests from others follow the setting; answers use shared items only: Off says so in the thread', test.lines(r));
  UPDATE public.delegated_identities SET requests_from_others = 'answer' WHERE id = test.di('M');

  -- Shared items only: X asked; T1 is shared, TP is M's alone.
  r := test.say('X', test.mention('M') || ' tell me about my work')::uuid;
  v := (SELECT id::text FROM public.anw_wakes WHERE thread_root_id = r);
  PERFORM test.ok(public.anw__wake_shared(v::uuid, 'task', test.id('T1')),
    'requests from others follow the setting; answers use shared items only: an item both see is usable');
  PERFORM test.ok(NOT public.anw__wake_shared(v::uuid, 'task', test.id('TP')),
    'requests from others follow the setting; answers use shared items only: its person''s private item is not');
  PERFORM test.ok(
    has_function_privilege('authenticated', 'public.anw__wake_shared(uuid, text, uuid)', 'EXECUTE') = false
    AND has_function_privilege('anon', 'public.anw__wake_shared(uuid, text, uuid)', 'EXECUTE') = false,
    'requests from others follow the setting; answers use shared items only: the check is service-only');

  -- anw_wakes_pending: the D.I. reads what waits for it, only through its own key.
  v := test.key_val('KM', format($q$SELECT jsonb_array_length(public.anw_wakes_pending(%L))::text$q$, test.id('W')));
  PERFORM test.ok(v::integer >= 5, 'requests from others follow the setting; answers use shared items only: anw_wakes_pending lists its wakes', v);
  PERFORM test.ok(test.key_val('KN', format($q$SELECT public.anw_wakes_pending(%L)::text$q$, test.id('W')))
                  NOT LIKE '%' || r || '%',
    'requests from others follow the setting; answers use shared items only: another D.I. doesn''t see them');
  PERFORM test.ok(test.value_as('X', format($q$SELECT count(*)::text FROM public.anw_wakes$q$)) = '0',
    'requests from others follow the setting; answers use shared items only: other people read no wakes');
END $$;

-- ── AC21: a wake past a limit waits and says when ───────────────────────────
DO $$
DECLARE
  i integer;
  r uuid;
  w public.anw_wakes;
BEGIN
  UPDATE public.delegated_identities SET settings = settings || '{"max_wakes_per_hour": 2}'::jsonb WHERE id = test.di('N');
  DELETE FROM public.anw_wakes WHERE di_id = test.di('N');
  FOR i IN 1..2 LOOP
    r := test.say('X', test.mention('N') || ' ping ' || i)::uuid;
    PERFORM test.ok((SELECT limited IS NULL FROM public.anw_wakes WHERE thread_root_id = r),
      'a wake past a limit waits and says when it will run: wake ' || i || ' is within the limit');
  END LOOP;
  r := test.say('X', test.mention('N') || ' ping 3')::uuid;
  SELECT * INTO w FROM public.anw_wakes WHERE thread_root_id = r;
  PERFORM test.ok(w.id IS NOT NULL AND w.limited = 'hour' AND w.not_before > now() + interval '59 minutes',
    'a wake past a limit waits and says when it will run: the third is stored, waiting an hour', row_to_json(w)::text);
  PERFORM test.ok(test.lines(r) LIKE 'Nora''s agent reached its hourly limit; it will pick this up at __:__%',
    'a wake past a limit waits and says when it will run: the thread says when', test.lines(r));
END $$;

-- ── AC22: May act, attributed to the asker ──────────────────────────────────
DO $$
DECLARE
  r uuid;
  wk uuid;
  v text;
  a public.module_activity;
  seen uuid[];
BEGIN
  UPDATE public.delegated_identities SET requests_from_others = 'act' WHERE id = test.di('M');
  v := test.post('KN', test.agent_mention('M') || ' please rename T1');
  wk := (SELECT id FROM public.anw_wakes WHERE thread_root_id = v::uuid);
  PERFORM test.ok((SELECT messages -> 0 ->> 'policy' FROM public.anw_wakes WHERE id = wk) = 'act',
    'May act lets others'' requests change things, attributed to the asker: the request is under May act', v);
  v := test.key_val('KM', format($q$SELECT (public.tasks_op_update(%L, %L, '{"title": "Renamed by D.I."}'::jsonb)) IS NOT NULL$q$,
    test.id('W'), test.id('T1')), wk);
  SELECT * INTO a FROM public.module_activity
   WHERE entity_id = test.id('T1') AND actor_type = 'di' ORDER BY created_at DESC LIMIT 1;
  PERFORM test.ok((SELECT title FROM public.tasks WHERE id = test.id('T1')) = 'Renamed by D.I.',
    'May act lets others'' requests change things, attributed to the asker: the D.I. changes the task', v);
  PERFORM test.ok(a.actor_label = 'Maciej''s agent · asked by Nora''s agent'
                  AND a.payload -> 'asked_by' ->> 'person_id' = test.id('N')::text,
    'May act lets others'' requests change things, attributed to the asker: the trail names who asked', row_to_json(a)::text);
  -- Without the run's wake the label is the D.I.'s alone (the new row: rows of
  -- one transaction share created_at).
  SELECT array_agg(id) INTO seen FROM public.module_activity WHERE entity_id = test.id('T1') AND actor_type = 'di';
  v := test.key_val('KM', format($q$SELECT (public.tasks_op_update(%L, %L, '{"title": "Plain"}'::jsonb)) IS NOT NULL$q$,
    test.id('W'), test.id('T1')));
  SELECT * INTO a FROM public.module_activity
   WHERE entity_id = test.id('T1') AND actor_type = 'di' AND id <> ALL (seen) LIMIT 1;
  PERFORM test.ok(a.actor_label = 'Maciej''s agent',
    'May act lets others'' requests change things, attributed to the asker: no wake, no asker', a.actor_label || ' ' || v);
END $$;

-- ── AC22: the connector's per-item reads narrow to what the askers see ──────
DO $$
DECLARE
  r uuid;
  wk uuid;
  own uuid;
  v text;
BEGIN
  INSERT INTO public.notes (id, workspace_id, created_by, title) VALUES
    (test.id('NP'), test.id('W'), test.id('M'), 'M''s private note');
  DELETE FROM public.resource_grants WHERE resource_type = 'note' AND resource_id = test.id('NP');
  -- X asks D.I. M: the run carries that wake.
  r := test.say('X', test.mention('M') || ' what am I missing?')::uuid;
  wk := (SELECT id FROM public.anw_wakes WHERE thread_root_id = r);
  v := test.key_val('KM', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TP')));
  PERFORM test.ok(v = 'true', 'requests from others follow the setting; answers use shared items only: without a wake the D.I. reads its person''s private task', v);
  v := test.key_val('KM', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TP')), wk);
  PERFORM test.ok(v = 'false', 'requests from others follow the setting; answers use shared items only: for X''s request it doesn''t (perm_can_see_entity)', v);
  v := test.key_val('KM', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('T1')), wk);
  PERFORM test.ok(v = 'true', 'requests from others follow the setting; answers use shared items only: a shared task still reads', v);
  v := test.key_val('KM', format($q$SELECT (%L = ANY (public.share_visible_ids(%L, 'task')))::text || ' ' || (%L = ANY (public.share_visible_ids(%L, 'task')))::text$q$,
    test.id('TP'), test.id('W'), test.id('T1'), test.id('W')), wk);
  PERFORM test.ok(v = 'false true', 'requests from others follow the setting; answers use shared items only: the list reads leave the private task out (share_visible_ids)', v);
  v := test.key_val('KM', format($q$SELECT (%L = ANY (public.notes__visible_ids(%L, %L)))::text$q$, test.id('NP'), test.id('W'), test.id('M')));
  PERFORM test.ok(v = 'true', 'requests from others follow the setting; answers use shared items only: without a wake its person''s note is listed', v);
  v := test.key_val('KM', format($q$SELECT (%L = ANY (public.notes__visible_ids(%L, %L)))::text$q$, test.id('NP'), test.id('W'), test.id('M')), wk);
  PERFORM test.ok(v = 'false', 'requests from others follow the setting; answers use shared items only: for X''s request it isn''t (notes__visible_ids)', v);
  -- The other D.I.'s key can't borrow M's wake, and an instruction narrows nothing.
  v := test.key_val('KN', format($q$SELECT cardinality(public.anw__run_askers())::text$q$), wk);
  PERFORM test.ok(v = '0', 'requests from others follow the setting; answers use shared items only: another D.I.''s run can''t use the wake', v);
  own := test.say('M', test.mention('M') || ' check my private task')::uuid;
  v := test.key_val('KM', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TP')),
    (SELECT id FROM public.anw_wakes WHERE thread_root_id = own));
  PERFORM test.ok(v = 'true', 'requests from others follow the setting; answers use shared items only: its person''s own instruction reads everything they can', v);
  -- Once X's wake is claimed, naming another wake in the header can't drop X's
  -- narrowing, and a finished wake named in the header still counts.
  UPDATE public.anw_wakes SET claimed_at = now(), claimed_by_runner = 'test-runner' WHERE id = wk;
  v := test.key_val('KM', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TP')),
    (SELECT id FROM public.anw_wakes WHERE thread_root_id = own));
  PERFORM test.ok(v = 'false', 'requests from others follow the setting; answers use shared items only: a header naming its own wake still keeps a claimed request''s narrowing', v);
  UPDATE public.anw_wakes SET claimed_at = NULL, claimed_by_runner = NULL WHERE id = wk;
  UPDATE public.anw_wakes SET done_at = now() WHERE id = wk;
  v := test.key_val('KM', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TP')), wk);
  PERFORM test.ok(v = 'false', 'requests from others follow the setting; answers use shared items only: a finished wake named in the header still narrows (fail closed)', v);
  UPDATE public.anw_wakes SET done_at = NULL WHERE id = wk;
  UPDATE public.anw_wakes SET claimed_at = NULL, claimed_by_runner = NULL WHERE id = wk;
  -- A signed-in person is never narrowed, even with the header set.
  PERFORM set_config('request.headers', jsonb_build_object('x-moduo-wake-id', wk)::text, true);
  v := test.value_as('M', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TP')));
  PERFORM set_config('request.headers', '{}', true);
  PERFORM test.ok(v = 'true', 'requests from others follow the setting; answers use shared items only: a person in the app is never narrowed', v);
  PERFORM test.ok(
    NOT has_function_privilege('authenticated', 'public.anw__run_askers()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw__run_askers()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__run_wakes()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__run_policy()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw_run_narrowed(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__wake_askers_see(uuid, text, uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__person_sees(uuid, uuid, text, uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__wake_askers(uuid)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.perm_can_see_entity(uuid, text, uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.share_visible_ids(uuid, text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.notes__visible_ids(uuid, uuid)', 'EXECUTE'),
    'requests from others follow the setting; answers use shared items only: helpers are service-only, share_visible_ids too');
END $$;

-- ── AC22: the person sets Requests from others ──────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('M', format($q$SELECT public.anw_op_di_set_requests(%L, 'act')$q$, test.di('M')));
  PERFORM test.ok(v LIKE 'ok %' AND (SELECT requests_from_others FROM public.delegated_identities WHERE id = test.di('M')) = 'act',
    'requests from others follow the setting; answers use shared items only: its person sets May act', v);
  v := test.value_as('M', format($q$SELECT public.anw_op_di_set_requests(%L, 'off') ->> 'requests_from_others'$q$, test.di('M')));
  PERFORM test.ok(v = 'off', 'requests from others follow the setting; answers use shared items only: the op answers the D.I.', v);
  v := test.as_user('M', format($q$SELECT public.anw_op_di_set_requests(%L, 'everything')$q$, test.di('M')));
  PERFORM test.ok(v LIKE '%22023%', 'requests from others follow the setting; answers use shared items only: a value outside the list is refused', v);
  v := test.as_user('N', format($q$SELECT public.anw_op_di_set_requests(%L, 'act')$q$, test.di('M')));
  PERFORM test.ok(v LIKE '%42501%', 'requests from others follow the setting; answers use shared items only: only its person sets it', v);
  v := test.key_val('KM', format($q$SELECT public.anw_op_di_set_requests(%L, 'act')::text$q$, test.di('M')));
  PERFORM test.ok(v LIKE '42501%', 'requests from others follow the setting; answers use shared items only: never through a key', v);
  PERFORM test.ok((SELECT requests_from_others FROM public.delegated_identities WHERE id = test.di('M')) = 'off',
    'requests from others follow the setting; answers use shared items only: refusals change nothing');
  UPDATE public.delegated_identities SET requests_from_others = 'answer' WHERE id = test.di('M');
  PERFORM test.ok(NOT has_function_privilege('anon', 'public.anw_op_di_set_requests(uuid, text)', 'EXECUTE')
                  AND has_function_privilege('authenticated', 'public.anw_op_di_set_requests(uuid, text)', 'EXECUTE'),
    'requests from others follow the setting; answers use shared items only: the op is for signed-in people');
END $$;

-- Keep chat's sending limit out of the way of the blocks below.
CREATE FUNCTION test.cool_down() RETURNS void LANGUAGE sql AS $$
  ALTER TABLE public.chat_messages DISABLE TRIGGER USER;
  UPDATE public.chat_messages SET created_at = created_at - interval '1 hour' WHERE workspace_id = test.id('W');
  ALTER TABLE public.chat_messages ENABLE TRIGGER USER;
$$;

-- ── AC22: calendar, chat and mail narrow too; a claimed wake narrows unnamed ─
DO $$
DECLARE
  r uuid;
  wk uuid;
  v text;
  priv uuid;
BEGIN
  PERFORM test.cool_down();
  INSERT INTO public.calendars (id, workspace_id, owner_id, name, kind) VALUES
    (test.id('MC'), test.id('W'), test.id('M'), 'Mine', 'custom');
  DELETE FROM public.resource_grants WHERE resource_type = 'calendar' AND resource_id = test.id('MC');
  UPDATE public.workspace_api_keys SET scopes = scopes || '{"calendar": "view"}'::jsonb WHERE id = test.ref('KM');
  INSERT INTO public.calendar_events (id, workspace_id, owner_id, calendar_ref, title, start_time, end_time, is_private)
  VALUES (test.id('EP'), test.id('W'), test.id('M'), test.id('MC'), 'Doctor', now() + interval '1 day',
          now() + interval '1 day 1 hour', true);
  r := test.say('X', test.mention('M') || ' when is Maciej free?')::uuid;
  wk := (SELECT id FROM public.anw_wakes WHERE thread_root_id = r);
  v := test.key_val('KM', format($q$SELECT count(*)::text FROM public.calendar_events_visible(%L, now(), now() + interval '2 days') e WHERE e.id = %L$q$,
    test.id('W'), test.id('EP')));
  PERFORM test.ok(v = '1', 'requests from others follow the setting; answers use shared items only: without a wake the D.I. lists its person''s private event', v);
  v := test.key_val('KM', format($q$SELECT count(*)::text FROM public.calendar_events_visible(%L, now(), now() + interval '2 days') e WHERE e.id = %L$q$,
    test.id('W'), test.id('EP')), wk);
  PERFORM test.ok(v = '0', 'requests from others follow the setting; answers use shared items only: for X''s request it doesn''t (calendar_events_visible)', v);

  -- A private channel of M and N: X can't read it.
  v := test.as_user('M', format($q$SELECT public.chat_op_create_channel(%L, 'm-and-n', '', true, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('N')));
  priv := (SELECT id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'm-and-n');
  PERFORM test.ok(priv IS NOT NULL, 'requests from others follow the setting; answers use shared items only: setup: M and N''s private channel', v);
  v := test.key_val('KM', format($q$SELECT public.chat__key_reads_channel(%L, %L, true)::text$q$, priv, test.id('M')));
  PERFORM test.ok(v = 'true', 'requests from others follow the setting; answers use shared items only: without a wake the D.I. reads its person''s private channel', v);
  v := test.key_val('KM', format($q$SELECT public.chat__key_reads_channel(%L, %L, true)::text$q$, priv, test.id('M')), wk);
  PERFORM test.ok(v = 'false', 'requests from others follow the setting; answers use shared items only: for X''s request it doesn''t (chat__key_reads_channel)', v);
  v := test.key_val('KM', format($q$SELECT (%L IN (SELECT public.chat__key_channel_ids(%L, %L, true)))::text$q$, priv, test.id('W'), test.id('M')), wk);
  PERFORM test.ok(v = 'false', 'requests from others follow the setting; answers use shared items only: nor lists it (chat__key_channel_ids)', v);

  -- Mail is its person's alone: the connector asks whether the run is for others.
  v := test.key_val('KM', format($q$SELECT public.anw_run_narrowed(%L)::text$q$, test.id('W')), wk);
  PERFORM test.ok(v = 'true', 'requests from others follow the setting; answers use shared items only: a run for X is narrowed (the connector refuses mail)', v);
  v := test.key_val('KM', format($q$SELECT public.anw_run_narrowed(%L)::text$q$, test.id('W')));
  PERFORM test.ok(v = 'false', 'requests from others follow the setting; answers use shared items only: a call outside any run isn''t', v);

  -- A runner's claimed wake narrows a call that names no wake (fail closed).
  UPDATE public.anw_wakes SET claimed_by_runner = 'test', claimed_at = now() WHERE id = wk;
  v := test.key_val('KM', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TP')));
  PERFORM test.ok(v = 'false', 'requests from others follow the setting; answers use shared items only: a claimed wake narrows calls that name none', v);
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'done' WHERE id = wk;
  v := test.key_val('KM', format($q$SELECT public.perm_can_see_entity(%L, 'task', %L)::text$q$, test.id('W'), test.id('TP')));
  PERFORM test.ok(v = 'true', 'requests from others follow the setting; answers use shared items only: a finished wake narrows nothing', v);
END $$;

-- ── AC22: below May act, a run for others changes nothing itself ───────────
DO $$
DECLARE
  r uuid;
  wk uuid;
  v text;
BEGIN
  PERFORM test.cool_down();
  UPDATE public.delegated_identities SET requests_from_others = 'answer' WHERE id = test.di('M');
  r := test.say('X', test.mention('M') || ' rename T1 please')::uuid;
  wk := (SELECT id FROM public.anw_wakes WHERE thread_root_id = r);
  v := test.key_val('KM', format($q$SELECT (public.tasks_op_update(%L, %L, '{"title": "Changed for X"}'::jsonb)) IS NOT NULL$q$,
    test.id('W'), test.id('T1')), wk);
  PERFORM test.ok((SELECT title FROM public.tasks WHERE id = test.id('T1')) <> 'Changed for X',
    'requests from others follow the setting; answers use shared items only: Answer only: a write for X is refused', v);
  v := test.key_val('KM', format($q$SELECT public.module_api_key_scope(%L, 'tasks', 'tasks') || ' ' || public.module_api_key_scope(%L, 'chat', 'chat')$q$,
    test.id('W'), test.id('W')), wk);
  PERFORM test.ok(v = 'view edit', 'requests from others follow the setting; answers use shared items only: it still replies in chat', v);
  v := test.key_val('KM', format($q$SELECT (public.chat_op_agent_post(%L, NULL, 'Only Maciej can change that.', %L, 'answer', 'task', %L)).id::text$q$,
    test.id('W'), r, test.id('T1')), wk);
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'requests from others follow the setting; answers use shared items only: and the reply posts', v);

  UPDATE public.delegated_identities SET requests_from_others = 'propose' WHERE id = test.di('M');
  r := test.say('X', test.mention('M') || ' rename T1 to something')::uuid;
  wk := (SELECT id FROM public.anw_wakes WHERE thread_root_id = r);
  v := test.key_val('KM', format($q$SELECT public.module_api_key_scope(%L, 'tasks', 'tasks')$q$, test.id('W')), wk);
  PERFORM test.ok(v = 'view', 'requests from others follow the setting; answers use shared items only: May propose: it proposes, doesn''t write', v);
  v := test.key_val('KM', format($q$SELECT public.module_api_key_scope(%L, 'tasks', 'tasks')$q$, test.id('W')));
  PERFORM test.ok(v = 'edit', 'requests from others follow the setting; answers use shared items only: outside the run its mandate holds', v);
  UPDATE public.delegated_identities SET requests_from_others = 'answer' WHERE id = test.di('M');
END $$;

-- ── AC21: feedback and a question's answer wake the D.I. ────────────────────
DO $$
DECLARE
  v text;
  p uuid;
  q uuid;
  w public.anw_wakes;
BEGIN
  PERFORM test.cool_down();
  v := test.key_val('KM', format($q$SELECT (public.anw_op_propose(%L, 'tasks_op_update_with', %L::jsonb, 'Clearer')) ->> 'id'$q$,
    test.id('W'), jsonb_build_object('p_task_id', test.id('T1'), 'p_patch', jsonb_build_object('title', 'Clearer title'))));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'mentions and addressed requests wake; INFORM and own messages don''t: setup: D.I. M proposes', v);
  p := v::uuid;
  v := test.as_user('N', format($q$SELECT (public.chat_op_send(gen_random_uuid(), %L, %L, %L)).id$q$,
    test.room(), 'Could it say why?', (SELECT message_id FROM public.anw_proposals WHERE id = p)));
  SELECT * INTO w FROM public.anw_wakes
   WHERE di_id = test.di('M') AND thread_root_id = (SELECT message_id FROM public.anw_proposals WHERE id = p);
  PERFORM test.ok(w.id IS NOT NULL AND w.messages @> jsonb_build_array(jsonb_build_object('reason', 'feedback', 'asked_by', test.id('N'))),
    'mentions and addressed requests wake; INFORM and own messages don''t: feedback on its proposal wakes it', coalesce(row_to_json(w)::text, v));

  v := test.key_val('KM', format($q$SELECT public.anw_op_ask(%L, 'Monday or Friday?', %L) ->> 'id'$q$, test.id('W'), test.id('N')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'mentions and addressed requests wake; INFORM and own messages don''t: setup: D.I. M asks N', v);
  q := v::uuid;
  v := test.value_as('N', format($q$SELECT (public.chat_op_send(gen_random_uuid(), %L, %L, %L)).id::text$q$,
    (SELECT m.channel_id FROM public.chat_messages m WHERE m.id = (SELECT message_id FROM public.anw_questions WHERE id = q)),
    'Friday', (SELECT message_id FROM public.anw_questions WHERE id = q)));
  SELECT * INTO w FROM public.anw_wakes
   WHERE di_id = test.di('M') AND thread_root_id = (SELECT message_id FROM public.anw_questions WHERE id = q);
  PERFORM test.ok((SELECT state FROM public.anw_questions WHERE id = q) = 'answered'
                  AND w.messages @> jsonb_build_array(jsonb_build_object('reason', 'answer', 'asked_by', test.id('N'))),
    'mentions and addressed requests wake; INFORM and own messages don''t: the answer to its question wakes it', coalesce(row_to_json(w)::text, v));
END $$;

-- ── AC21: only where its person reads; well-formed mentions only ───────────
DO $$
DECLARE
  priv uuid;
  v text;
BEGIN
  PERFORM test.cool_down();
  -- N and X talk privately and mention D.I. M: M can't read it, so no wake.
  v := test.as_user('N', format($q$SELECT public.chat_op_create_channel(%L, 'n-and-x', '', true, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('X')));
  priv := (SELECT id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'n-and-x');
  PERFORM test.ok(priv IS NOT NULL, 'mentions and addressed requests wake; INFORM and own messages don''t: setup: N and X''s private channel', v);
  v := test.value_as('N', format($q$SELECT (public.chat_op_send(gen_random_uuid(), %L, %L)).id::text$q$,
    priv, 'Ask ' || test.mention('M')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$' AND NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE thread_root_id = v::uuid),
    'mentions and addressed requests wake; INFORM and own messages don''t: a conversation its person can''t read wakes nothing', v);
  -- A malformed id after moduo://di/ is text, not an error.
  v := test.say('N', 'see moduo://di/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$',
    'mentions and addressed requests wake; INFORM and own messages don''t: a malformed reference still sends', v);
END $$;

-- ── AC22: chat__activity names the asker too; erasure forgets askers ────────
DO $$
DECLARE
  r uuid;
  wk uuid;
  v text;
  a public.module_activity;
BEGIN
  PERFORM test.cool_down();
  UPDATE public.delegated_identities SET requests_from_others = 'act' WHERE id = test.di('M');
  v := test.post('KN', test.agent_mention('M') || ' tell X');
  wk := (SELECT id FROM public.anw_wakes WHERE thread_root_id = v::uuid);
  v := test.key_val('KM', format(
    $q$SELECT public.chat__activity(c, m, %L::uuid, 'chat.message', NULL, ARRAY[%L]::uuid[])::text
         FROM public.chat_channels c JOIN public.chat_messages m ON m.channel_id = c.id
        WHERE m.id = %L$q$, test.id('M'), test.id('X'), v), wk);
  SELECT * INTO a FROM public.module_activity WHERE id::text = v;
  PERFORM test.ok(a.actor_label = 'Maciej''s agent · asked by Nora''s agent'
                  AND a.payload -> 'asked_by' ->> 'di_id' = test.di('N')::text,
    'May act lets others'' requests change things, attributed to the asker: chat__activity names who asked, as module_activity_log does',
    coalesce(row_to_json(a)::text, v));
  UPDATE public.delegated_identities SET requests_from_others = 'answer' WHERE id = test.di('M');

  -- A D.I. mention reads as its name in notices and excerpts.
  PERFORM test.ok(public.chat__notice_ref(test.id('W'), 'di', test.di('M'), test.id('N')) = '@Maciej''s agent',
    'mentions and addressed requests wake; INFORM and own messages don''t: a notice names a D.I. mention');

  -- X asked earlier: erasing X's account clears X from every wake.
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.anw_wakes
                           WHERE asked_by = test.id('X')
                              OR messages @> jsonb_build_array(jsonb_build_object('asked_by', test.id('X')))),
    'requests from others follow the setting; answers use shared items only: wakes name X before erasure');
  DELETE FROM auth.users WHERE id = test.id('X');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_wakes
                               WHERE asked_by = test.id('X')
                                  OR messages::text LIKE '%' || test.id('X')::text || '%'),
    'requests from others follow the setting; answers use shared items only: account erasure clears the asker from wakes');
END $$;
