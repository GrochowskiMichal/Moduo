-- ANW-12 (specs/anw-v1.md AC18): anw_board, the Board widget's read.
--
-- Cast: O owns WB (Duo, ANW on). M is an admin with an active D.I.; P is a
-- member with a paused D.I.; X is a member who can't see the private project
-- PBB. TS is a task in the shared project SBB, TP one in PBB. Proposals,
-- questions, leases and messages are written straight in. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['OB', 'MB', 'PB', 'XB']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('OB');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('MB');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('WB'), test.id('OB'), 'ANW-12');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('WOFF'), test.id('OB'), 'ANW off');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('WB'), test.id('MB'), 'admin'),
  (test.id('WB'), test.id('PB'), 'member'),
  (test.id('WB'), test.id('XB'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('WB'), 'anw', 'anw_board.test.sql')
ON CONFLICT DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SBB'), test.id('WB'), test.id('OB'), 'Shared', false, '0001'),
  (test.id('PBB'), test.id('WB'), test.id('OB'), 'Private', false, '0002');
DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id IN (test.id('SBB'), test.id('PBB'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('WB'), 'bucket', test.id('SBB'), 'workspace', NULL, 'view', test.id('OB')),
  (test.id('WB'), 'bucket', test.id('SBB'), 'member', test.id('MB'), 'edit', test.id('OB')),
  (test.id('WB'), 'bucket', test.id('PBB'), 'member', test.id('MB'), 'edit', test.id('OB'));
INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title) VALUES
  (test.id('TS'), test.id('WB'), test.id('SBB'), test.id('OB'), 'Shared task'),
  (test.id('TP'), test.id('WB'), test.id('PBB'), test.id('OB'), 'Private task');

CREATE FUNCTION test.board(p_who text, p_ws text DEFAULT 'WB') RETURNS jsonb LANGUAGE sql AS $$
  SELECT CASE WHEN v LIKE '{%' THEN v::jsonb ELSE to_jsonb(v) END
    FROM (SELECT test.value_as(p_who, format($q$SELECT public.anw_board(%L)::text$q$, test.id(p_ws))) AS v) s
$$;

DO $$
DECLARE
  v text;
  j jsonb;
  dm uuid;
  dp uuid;
  room uuid;
  ms uuid;
  mp uuid;
  mq uuid;
  mq2 uuid;
BEGIN
  v := test.as_user('MB', format($q$SELECT public.anw_op_di_create(%L)$q$, test.id('WB')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I.', v);
  v := test.as_user('PB', format($q$SELECT public.anw_op_di_create(%L)$q$, test.id('WB')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: P has a D.I.', v);
  dm := (SELECT id FROM public.delegated_identities WHERE workspace_id = test.id('WB') AND principal_id = test.id('MB'));
  dp := (SELECT id FROM public.delegated_identities WHERE workspace_id = test.id('WB') AND principal_id = test.id('PB'));
  v := test.as_user('PB', format($q$SELECT public.anw_op_di_pause(%L)$q$, dp));
  PERFORM test.ok(v LIKE 'ok %', 'setup: P''s D.I. is paused', v);

  -- Empty: one D.I. at work, nothing else.
  j := test.board('MB');
  PERFORM test.ok(jsonb_typeof(j) = 'object', 'M reads the board', j::text);
  PERFORM test.ok(jsonb_array_length(j -> 'dis') = 1 AND j -> 'dis' -> 0 ->> 'id' = dm::text,
    'only the active D.I. is at work', j::text);
  PERFORM test.ok(j -> 'dis' -> 0 ->> 'name' = 'Mike''s agent', 'the D.I. carries its name', j::text);
  PERFORM test.ok((j -> 'dis' -> 0 ->> 'available_now')::boolean IS FALSE,
    'without runner presence nobody is available now', j::text);
  PERFORM test.ok(jsonb_array_length(j -> 'leases') = 0 AND jsonb_array_length(j -> 'approvals') = 0
    AND jsonb_array_length(j -> 'questions') = 0, 'nothing waiting yet', j::text);

  -- Rows: a channel with three messages, a proposal on each task, questions, leases.
  room := gen_random_uuid();
  INSERT INTO public.chat_channels (id, workspace_id, kind, name, created_by)
    VALUES (room, test.id('WB'), 'channel', 'board-test', test.id('OB'));
  INSERT INTO public.chat_messages (id, workspace_id, channel_id, author_id, body) VALUES
    (gen_random_uuid(), test.id('WB'), room, test.id('MB'), 'proposal on the shared task'),
    (gen_random_uuid(), test.id('WB'), room, test.id('MB'), 'proposal on the private task'),
    (gen_random_uuid(), test.id('WB'), room, test.id('MB'), 'question to X'),
    (gen_random_uuid(), test.id('WB'), room, test.id('MB'), 'question to X, private task');
  SELECT id INTO ms FROM public.chat_messages WHERE channel_id = room AND body = 'proposal on the shared task';
  SELECT id INTO mp FROM public.chat_messages WHERE channel_id = room AND body = 'proposal on the private task';
  SELECT id INTO mq FROM public.chat_messages WHERE channel_id = room AND body = 'question to X';
  SELECT id INTO mq2 FROM public.chat_messages WHERE channel_id = room AND body = 'question to X, private task';
  INSERT INTO public.anw_proposals (workspace_id, di_id, op_name, args, entity_type, entity_id, message_id) VALUES
    (test.id('WB'), dm, 'tasks_op_update_with', '{}'::jsonb, 'task', test.id('TS'), ms),
    (test.id('WB'), dm, 'tasks_op_update_with', '{}'::jsonb, 'task', test.id('TP'), mp);
  INSERT INTO public.anw_proposals (workspace_id, di_id, op_name, args, entity_type, entity_id, message_id, state) VALUES
    (test.id('WB'), dm, 'tasks_op_update_with', '{}'::jsonb, 'task', test.id('TS'), ms, 'rejected');
  INSERT INTO public.anw_questions (workspace_id, di_id, asked_by, addressed_to, entity_type, entity_id, question, message_id) VALUES
    (test.id('WB'), dm, test.id('MB'), test.id('XB'), NULL, NULL, 'Which day works?', mq),
    (test.id('WB'), dm, test.id('MB'), test.id('XB'), 'task', test.id('TP'), 'About the private task?', mq2);
  INSERT INTO public.anw_leases (workspace_id, entity_type, entity_id, di_id, expires_at) VALUES
    (test.id('WB'), 'task', test.id('TS'), dm, now() + interval '5 minutes'),
    (test.id('WB'), 'task', test.id('TP'), dm, now() + interval '5 minutes');

  j := test.board('MB');
  PERFORM test.ok(jsonb_array_length(j -> 'approvals') = 2,
    'M sees both pending approvals of their own D.I.', j::text);
  PERFORM test.ok(j -> 'approvals' @> jsonb_build_array(jsonb_build_object(
      'entity_id', test.id('TS'), 'title', 'Shared task', 'message_id', ms, 'channel_id', room, 'di_name', 'Mike''s agent')),
    'an approval carries its item, title, message and channel', j::text);
  PERFORM test.ok(jsonb_array_length(j -> 'leases') = 2, 'M sees both leases', j::text);
  PERFORM test.ok(jsonb_array_length(j -> 'questions') = 0, 'questions to X are not M''s', j::text);

  j := test.board('XB');
  PERFORM test.ok(jsonb_array_length(j -> 'approvals') = 0,
    'X sees no approvals: they are M''s D.I.''s', j::text);
  PERFORM test.ok(jsonb_array_length(j -> 'questions') = 1
    AND j -> 'questions' -> 0 ->> 'message_id' = mq::text
    AND j -> 'questions' -> 0 ->> 'channel_id' = room::text,
    'X sees the question addressed to them, not the one about an item they can''t see', j::text);
  PERFORM test.ok(jsonb_array_length(j -> 'leases') = 1
    AND j -> 'leases' -> 0 ->> 'entity_id' = test.id('TS')::text
    AND j -> 'leases' -> 0 ->> 'title' = 'Shared task'
    AND j -> 'leases' -> 0 ->> 'di_name' = 'Mike''s agent',
    'X sees only the lease on the item they can see', j::text);

  -- A deleted message drops its row.
  UPDATE public.chat_messages SET deleted_at = now() WHERE id = mp;
  j := test.board('MB');
  PERFORM test.ok(jsonb_array_length(j -> 'approvals') = 1
    AND j -> 'approvals' -> 0 ->> 'entity_id' = test.id('TS')::text,
    'an approval whose message is deleted leaves the board', j::text);

  -- A proposed new task carries its title from the proposal.
  INSERT INTO public.anw_proposals (workspace_id, di_id, op_name, args, entity_type, entity_id, bucket_id, message_id) VALUES
    (test.id('WB'), dm, 'tasks_op_create_with', '{"p_task": {"title": "Brand new"}}'::jsonb, 'task', NULL, test.id('SBB'), ms);
  j := test.board('MB');
  PERFORM test.ok(j -> 'approvals' @> '[{"title": "Brand new", "entity_id": null}]'::jsonb,
    'a new-task approval carries the proposed title', j::text);

  -- Runner presence (ANW-16's table, stood in here): available now within 2 minutes.
  -- ANW-16 may already have the table on this stack (rows roll back); else stand it in.
  IF to_regclass('public.anw_runner_presence') IS NULL THEN
    CREATE TABLE public.anw_runner_presence (di_id uuid, device text, last_seen_at timestamptz);
  END IF;
  EXECUTE 'INSERT INTO public.anw_runner_presence (di_id, device, last_seen_at) VALUES ($1, ''board-test'', now())'
    USING dm;
  j := test.board('MB');
  PERFORM test.ok((j -> 'dis' -> 0 ->> 'available_now')::boolean,
    'a D.I. with a runner seen in the last 2 minutes is available now', j::text);
  EXECUTE 'UPDATE public.anw_runner_presence SET last_seen_at = now() - interval ''3 minutes'' WHERE di_id = $1'
    USING dm;
  j := test.board('MB');
  PERFORM test.ok(NOT (j -> 'dis' -> 0 ->> 'available_now')::boolean,
    'a runner silent for 3 minutes is not', j::text);

  -- A D.I. whose person left the workspace is not at work; an outsider is refused.
  v := test.as_user('PB', format($q$SELECT public.anw_op_di_resume(%L)$q$, dp));
  DELETE FROM public.workspace_members WHERE workspace_id = test.id('WB') AND user_id = test.id('PB');
  j := test.board('MB');
  PERFORM test.ok(jsonb_array_length(j -> 'dis') = 1 AND j -> 'dis' -> 0 ->> 'id' = dm::text,
    'a departed person''s D.I. is not listed', j::text);
  v := test.board('PB')::text;
  PERFORM test.ok(v NOT LIKE '{%', 'a non-member is refused', v);

  -- An answered question leaves.
  UPDATE public.anw_questions SET state = 'cancelled' WHERE message_id = mq;
  j := test.board('XB');
  PERFORM test.ok(jsonb_array_length(j -> 'questions') = 0, 'a closed question leaves the board', j::text);

  -- Refusals.
  v := test.board('MB', 'WOFF')::text;
  PERFORM test.ok(v LIKE '%42501%' OR v LIKE '%P0001%' OR v NOT LIKE '{%', 'refused where ANW is off', v);
  v := test.try('anon', format($q$SELECT public.anw_board(%L)$q$, test.id('WB')));
  PERFORM test.ok(v NOT LIKE 'ok %', 'refused for anon', v);
END;
$$;

-- Grants: the read for signed-in people and the connector, helpers service-only.
SELECT test.ok(has_function_privilege('authenticated', 'public.anw_board(uuid)', 'EXECUTE'), 'authenticated may call anw_board');
SELECT test.ok(NOT has_function_privilege('anon', 'public.anw_board(uuid)', 'EXECUTE'), 'anon may not call anw_board');
SELECT test.ok(NOT has_function_privilege('authenticated', 'public.anw__di_available(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.anw__di_available(uuid)', 'EXECUTE'), 'anw__di_available is service-only');
SELECT test.ok(NOT has_function_privilege('authenticated', 'public.anw__item_title(text, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.anw__item_title(text, uuid)', 'EXECUTE'), 'anw__item_title is service-only');
