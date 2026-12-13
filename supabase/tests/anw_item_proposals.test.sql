-- ANW-9 (specs/anw-v1.md AC12): an item's pending proposals, for its line.
--
-- Cast: O owns W9 (Duo, chat on, ANW on). M is an admin whose D.I. has Pencil
-- for Tasks, bound to key KM9. X is a member who can't see the private project
-- PB9. T1 is in the shared project SB9, T2 in PB9. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O9', 'M9', 'X9']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O9');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M9');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W9'), test.id('O9'), 'ANW-9');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W9'), test.id('M9'), 'admin'),
  (test.id('W9'), test.id('X9'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W9'), 'anw', 'anw_item_proposals.test.sql')
ON CONFLICT DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB9'), test.id('W9'), test.id('O9'), 'Shared', false, '0001'),
  (test.id('PB9'), test.id('W9'), test.id('O9'), 'Private', false, '0002');
DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id IN (test.id('SB9'), test.id('PB9'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('W9'), 'bucket', test.id('SB9'), 'workspace', NULL, 'view', test.id('O9')),
  (test.id('W9'), 'bucket', test.id('SB9'), 'member', test.id('M9'), 'edit', test.id('O9')),
  (test.id('W9'), 'bucket', test.id('PB9'), 'member', test.id('M9'), 'edit', test.id('O9'));

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);

CREATE FUNCTION test.propose9(p_task uuid, p_title text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
  ws uuid := test.id('W9');
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  PERFORM set_config('request.headers',
    json_build_object('x-moduo-key-id', (SELECT id FROM test.ids WHERE name = 'KM9'))::text, true);
  SET LOCAL ROLE service_role;
  v := (public.anw_op_propose(ws, 'tasks_op_update_with',
          jsonb_build_object('p_task_id', p_task, 'p_patch', jsonb_build_object('title', p_title)),
          'A clearer title')) ->> 'id';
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

CREATE FUNCTION test.lines9(p_who text, p_task uuid) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT public.anw_item_proposals(%L, 'task', %L)::text$q$, test.id('W9'), p_task))
$$;

DO $$
DECLARE
  v text;
  p1 uuid;
  p2 uuid;
  j jsonb;
  m public.chat_messages;
BEGIN
  v := test.as_user('M9', format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act", "tasks": "pencil"}'::jsonb)$q$, test.id('W9')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I. with Pencil for Tasks', v);
  v := test.value_as('M9', format(
    $q$SELECT (public.workspace_api_keys_create(%L, 'KM9', '{"tasks": "edit", "chat": "edit"}'::jsonb, NULL, %L)).id::text$q$,
    test.id('W9'), (SELECT id FROM public.delegated_identities WHERE workspace_id = test.id('W9') AND principal_id = test.id('M9'))));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: M binds KM9 to the D.I.', v);
  INSERT INTO test.ids VALUES ('KM9', v::uuid);
  v := test.as_user('M9', format('SELECT public.chat_op_bootstrap(%L)', test.id('W9')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W9', v);
  PERFORM public.anw__enable_workspace(test.id('W9'));
  INSERT INTO public.tasks (id, workspace_id, owner_id, bucket_id, title, status) VALUES
    (test.id('T1-9'), test.id('W9'), test.id('O9'), test.id('SB9'), 'Shared task', 'todo'),
    (test.id('T2-9'), test.id('W9'), test.id('O9'), test.id('PB9'), 'Private task', 'todo');

  -- Nothing proposed: an empty list.
  PERFORM test.ok(test.lines9('M9', test.id('T1-9')) = '[]', 'the item shows a line: none before a proposal');

  v := test.propose9(test.id('T1-9'), 'Clearer');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'the item shows a line: the D.I. proposes', v);
  p1 := v::uuid;
  SELECT * INTO m FROM public.chat_messages WHERE id = (SELECT message_id FROM public.anw_proposals WHERE id = p1);

  j := test.lines9('X9', test.id('T1-9'))::jsonb;
  PERFORM test.ok(jsonb_array_length(j) = 1
      AND j -> 0 ->> 'id' = p1::text
      AND j -> 0 ->> 'message_id' = m.id::text
      AND j -> 0 ->> 'channel_id' = m.channel_id::text
      AND j -> 0 ->> 'di_name' = 'Mike''s agent',
    'the item shows a line: whoever sees the item reads the pending proposal and its message', j::text);

  -- Hidden item: X can't see T2; one answer for hidden and missing.
  v := test.propose9(test.id('T2-9'), 'Private clearer');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'the item shows a line: a proposal on the private task', v);
  p2 := v::uuid;
  PERFORM test.ok(test.lines9('X9', test.id('T2-9')) = '[]', 'the item shows a line: hidden from who can''t see the item');
  PERFORM test.ok(jsonb_array_length(test.lines9('M9', test.id('T2-9'))::jsonb) = 1, 'the item shows a line: shown to who can');
  PERFORM test.ok(test.lines9('M9', test.id('nothing-9')) = '[]', 'the item shows a line: a missing item reads empty');
  PERFORM test.ok(test.lines9('M9', NULL) = '[]', 'the item shows a line: no item reads empty');

  -- Decided: the line goes.
  v := test.as_user('M9', format(
    $q$SELECT (public.chat_op_send(gen_random_uuid(), %L, 'reject', %L)).id$q$, m.channel_id, m.id));
  PERFORM test.ok(v LIKE 'ok %', 'the item shows a line: M rejects by reply', v);
  PERFORM test.ok((SELECT state FROM public.anw_proposals WHERE id = p1) = 'rejected', 'the item shows a line: rejected');
  PERFORM test.ok(test.lines9('M9', test.id('T1-9')) = '[]', 'the item shows a line: gone once decided');

  -- Off: the same refusal as every anw_* read.
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W9') AND feature = 'anw';
  v := test.lines9('M9', test.id('T2-9'));
  PERFORM test.ok(v LIKE '%Not available in this workspace.%', 'the item shows a line: refused when ANW is off', v);

  -- Grants: a client calls it; anon doesn't.
  PERFORM test.ok(has_function_privilege('authenticated', 'public.anw_item_proposals(uuid, text, uuid)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.anw_item_proposals(uuid, text, uuid)', 'EXECUTE'),
    'the item shows a line: authenticated may call it, anon may not');
END $$;
