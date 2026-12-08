-- Chat final, call 10: "Forward to…" asks chat_forward_audience first
-- (supabase/migrations/20261208203000_chat_forward.sql). It counts the people
-- in the target who couldn't read the source (Move's warning, CH55), only for
-- someone who can read the message and post in the target; a message that
-- doesn't exist and one you can't read get the same answer.
--
-- Cast: O owns workspace W (Duo). A, B, C are members; V is a viewer. Q is a
-- public channel; F is private with A and B; P is private with A, B and C.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'B', 'C', 'V']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Forwards');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('A'), 'member'),
  (test.id('W'), test.id('B'), 'member'),
  (test.id('W'), test.id('C'), 'member'),
  (test.id('W'), test.id('V'), 'viewer')
ON CONFLICT (workspace_id, user_id) DO NOTHING;

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;
CREATE FUNCTION test.fwd(p_who text, p_msg text, p_conv text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format($q$SELECT public.chat_forward_audience(%L::uuid, %L::uuid)::text$q$,
    test.id('msg:' || p_msg), test.ref(p_conv)))
$$;

DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('A', format($q$SELECT public.chat_op_bootstrap(%L)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: General exists', v);
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'questions', '', false, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: A makes the public channel Q', v);
  INSERT INTO test.ids SELECT 'Q', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'questions';
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'founders', '', true, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: A makes the private channel F with B', v);
  INSERT INTO test.ids SELECT 'F', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'founders';
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'pod', '', true, ARRAY[%L, %L]::uuid[])$q$,
    test.id('W'), test.id('B'), test.id('C')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: A makes the private channel P with B and C', v);
  INSERT INTO test.ids SELECT 'P', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'pod';
  v := test.as_user('A', format($q$SELECT id FROM public.chat_op_send(%L::uuid, %L::uuid, 'the plan', NULL::uuid)$q$,
    test.id('msg:f1'), test.ref('F')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: A posts f1 in F', v);
  v := test.as_user('A', format($q$SELECT id FROM public.chat_op_send(%L::uuid, %L::uuid, 'hello all', NULL::uuid)$q$,
    test.id('msg:q1'), test.ref('Q')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: A posts q1 in Q', v);
END;
$$;

DO $$
DECLARE
  v text;
BEGIN
  -- F (A, B) into P (A, B, C): C couldn't read it.
  v := test.fwd('A', 'f1', 'P');
  PERFORM test.ok(v = '1', 'a private message into a wider private channel: one new reader', v);
  -- Into the public channel: everyone in the workspace who reads chat and isn't in F.
  v := test.fwd('B', 'f1', 'Q');
  PERFORM test.ok(v ~ '^[1-9]', 'a private message into a public channel counts the new readers', v);
  -- A public message into a private channel: nobody new.
  v := test.fwd('A', 'q1', 'F');
  PERFORM test.ok(v = '0', 'a public message reaches nobody new', v);
  -- C can't read F: the same answer as a message that doesn't exist.
  v := test.fwd('C', 'f1', 'P');
  PERFORM test.ok(v = 'ERROR That message no longer exists.', 'a message you can''t read answers as missing', v);
  v := test.fwd('A', 'nothing', 'P');
  PERFORM test.ok(v = 'ERROR That message no longer exists.', 'a message that doesn''t exist answers the same', v);
  -- C can't read F as a target either.
  v := test.fwd('C', 'q1', 'F');
  PERFORM test.ok(v = 'ERROR That conversation no longer exists.', 'a target you can''t read answers as missing', v);
  -- A viewer reads Q but can't post anywhere.
  v := test.fwd('V', 'q1', 'Q');
  PERFORM test.ok(v = 'ERROR You can''t post in that conversation.', 'a viewer can''t forward', v);
END;
$$;

-- Another workspace's conversation, even one A is in, answers as missing; an
-- archived target can't be posted in; nobody signed out can call it.
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W2'), test.id('O'), 'Elsewhere');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES (test.id('W2'), test.id('A'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('A', format($q$SELECT public.chat_op_bootstrap(%L)$q$, test.id('W2')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: General exists in W2', v);
  INSERT INTO test.ids SELECT 'G2', id FROM public.chat_channels WHERE workspace_id = test.id('W2') AND is_default;
  v := test.fwd('A', 'f1', 'G2');
  PERFORM test.ok(v = 'ERROR That conversation no longer exists.', 'another workspace''s conversation answers as missing', v);
  UPDATE public.chat_channels SET archived_at = now() WHERE id = test.ref('P');
  v := test.fwd('A', 'f1', 'P');
  PERFORM test.ok(v = 'ERROR You can''t post in that conversation.', 'an archived target can''t be posted in', v);
  PERFORM test.ok(
    NOT has_function_privilege('anon', 'public.chat_forward_audience(uuid, uuid)', 'EXECUTE'),
    'anon can''t call it', '');
  PERFORM test.ok(
    has_function_privilege('authenticated', 'public.chat_forward_audience(uuid, uuid)', 'EXECUTE'),
    'a signed-in person can', '');
END;
$$;
