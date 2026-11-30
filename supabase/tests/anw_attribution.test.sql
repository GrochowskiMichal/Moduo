-- ANW-3 (specs/anw-v1.md decisions 6-7, AC4): binding and attribution.
-- AC4: a connection or API key can be bound to my D.I. when it's created;
-- every change, comment and chat message through it shows as
-- "D.I. <Person>", never as the person.
--
-- Cast: O owns W (Duo, chat on, ANW on). M ("Mike Grochowski", admin) and
-- M2 ("mike Adams") share a first name; N ("Nora Ng") is a member. In WY
-- (ANW on) M is the only Mike. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'M2', 'N']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'mike Adams' WHERE id = test.id('M2');
UPDATE public.profiles SET display_name = 'Nora Ng' WHERE id = test.id('N');
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'ANW on'),
  (test.id('WY'), test.id('M'), 'One Mike');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('M2'), 'member'),
  (test.id('W'), test.id('N'), 'admin')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_attribution.test.sql'),
  (test.id('WY'), 'anw', 'anw_attribution.test.sql')
ON CONFLICT DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001');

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

CREATE FUNCTION test.di(p_who text, p_ws text DEFAULT 'W') RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.delegated_identities
   WHERE workspace_id = test.id(p_ws) AND principal_id = test.id(p_who) AND state <> 'revoked'
$$;

-- A key made through the app's RPC as p_who, kept under p_name.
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

-- ── Setup: D.I.s, chat ──────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('M', format('SELECT public.anw_op_di_create(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I. in W', v);
  v := test.as_user('N', format('SELECT public.anw_op_di_create(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: N has a D.I. in W', v);
  v := test.as_user('M', format('SELECT public.anw_op_di_create(%L)', test.id('WY')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I. in WY', v);
  v := test.as_user('M', format('SELECT public.chat_op_bootstrap(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W', v);
  v := test.as_user('M', format($q$SELECT public.chat_op_create_channel(%L, 'builds', '', false)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M makes #builds', v);
  INSERT INTO test.ids SELECT 'Q', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'builds';
END $$;

-- ── The D.I. name ───────────────────────────────────────────────────────────
DO $$
BEGIN
  PERFORM test.ok(public.anw__di_name(test.id('M'), test.id('W')) = 'D.I. Mike G.',
    'two members share a first name (any case): the D.I. name adds the last initial',
    public.anw__di_name(test.id('M'), test.id('W')));
  PERFORM test.ok(public.anw__di_name(test.id('M2'), test.id('W')) = 'D.I. mike A.',
    'the other Mike gets his own initial', public.anw__di_name(test.id('M2'), test.id('W')));
  PERFORM test.ok(public.anw__di_name(test.id('N'), test.id('W')) = 'D.I. Nora',
    'a unique first name stays alone');
  PERFORM test.ok(public.anw__di_name(test.id('M'), test.id('WY')) = 'D.I. Mike',
    'the same person is "D.I. Mike" where nobody shares the name');
  UPDATE public.profiles SET display_name = 'Mike' WHERE id = test.id('M2');
  PERFORM test.ok(public.anw__di_name(test.id('M2'), test.id('W')) = 'D.I. Mike',
    'a one-word name has no initial to add');
  UPDATE public.profiles SET display_name = 'mike Adams' WHERE id = test.id('M2');
  PERFORM test.ok(to_regprocedure('public.anw__di_name(uuid)') IS NULL,
    'the workspace-blind name is gone');
  PERFORM test.ok(
    NOT has_function_privilege('authenticated', 'public.anw__di_name(uuid,uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw__di_name(uuid,uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.perm_di_id()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.perm_di_id()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__check_binding(uuid,uuid,uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__stamp_di()', 'EXECUTE'),
    'the name, perm_di_id and the binding helpers are the service role''s');
END $$;

-- ── Binding ─────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  PERFORM test.ok(test.make_key('M', 'KD', test.di('M')) = 'ok', 'M binds a new key to his D.I.');
  PERFORM test.ok((SELECT di_id FROM public.workspace_api_keys WHERE id = test.ref('KD')) = test.di('M'),
    'the key stores its D.I.');
  PERFORM test.ok(test.make_key('M', 'KP', NULL) = 'ok', 'M makes an unbound key');
  PERFORM test.ok((SELECT di_id FROM public.workspace_api_keys WHERE id = test.ref('KP')) IS NULL,
    'an unbound key has no D.I.');
  v := test.make_key('M', 'KX', test.di('N'));
  PERFORM test.ok(v LIKE '%only as your own active D.I.%', 'a key never binds to someone else''s D.I.', v);
  v := test.make_key('M', 'KY', test.di('M', 'WY'));
  PERFORM test.ok(v LIKE '%only as your own active D.I.%', 'nor to my D.I. in another workspace', v);
  PERFORM test.as_user('N', format('SELECT public.anw_op_di_pause(%L)', test.di('N')));
  v := test.make_key('N', 'KZ', test.di('N'));
  PERFORM test.ok(v LIKE '%only as your own active D.I.%', 'nor to a paused D.I.', v);
  PERFORM test.as_user('N', format('SELECT public.anw_op_di_resume(%L)', test.di('N')));
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw';
  v := test.make_key('M', 'KO', test.di('M'));
  PERFORM test.ok(v LIKE '%only as your own active D.I.%', 'nor while ANW is off in the workspace', v);
  INSERT INTO public.workspace_features (workspace_id, feature, note)
  VALUES (test.id('W'), 'anw', 'anw_attribution.test.sql');

  PERFORM test.ok(
    to_regprocedure('public.workspace_api_keys_connect_oauth(uuid,text,jsonb,integer,boolean,uuid[],uuid)') IS NOT NULL
    AND to_regprocedure('public.workspace_api_keys_connect_oauth(uuid,text,jsonb,integer,boolean,uuid[])') IS NULL
    AND to_regprocedure('public.workspace_api_keys_create(uuid,text,jsonb,integer)') IS NULL
    AND (SELECT prosrc FROM pg_proc WHERE oid = 'public.workspace_api_keys_connect_oauth(uuid,text,jsonb,integer,boolean,uuid[],uuid)'::regprocedure)
        LIKE '%anw__check_binding(p_workspace_id, v_me, p_di_id)%',
    'the OAuth connect takes p_di_id, checks it, and the old signatures are gone');
  PERFORM test.ok(
    has_function_privilege('authenticated', 'public.workspace_api_keys_create(uuid,text,jsonb,integer,uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.workspace_api_keys_create(uuid,text,jsonb,integer,uuid)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.workspace_api_keys_connect_oauth(uuid,text,jsonb,integer,boolean,uuid[],uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.workspace_api_keys_connect_oauth(uuid,text,jsonb,integer,boolean,uuid[],uuid)', 'EXECUTE'),
    'members call both key RPCs, anon neither');
END $$;

-- ── writes through a bound key are attributed to the D.I. ───────────────────
DO $$
DECLARE
  v text;
  r record;
BEGIN
  PERFORM test.ok(test.key_val('KD', 'SELECT public.perm_di_id()::text') = test.di('M')::text
    AND test.key_val('KD', 'SELECT public.perm_actor_id()::text') = test.id('M')::text,
    'perm_di_id is the key''s D.I.; perm_actor_id stays the person');
  PERFORM test.ok(test.key_val('KP', 'SELECT coalesce(public.perm_di_id()::text, ''none'')') = 'none',
    'an unbound key has no perm_di_id');

  -- A task change.
  v := test.key_val('KD', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb)::text$q$, test.id('W'),
    jsonb_build_object('id', test.id('T1'), 'title', 'Ship it', 'bucket_id', test.id('SB'))));
  SELECT actor_type, actor_id, actor_label INTO r FROM public.module_activity
   WHERE entity_id = test.id('T1') AND op = 'tasks.create';
  PERFORM test.ok(r.actor_type = 'di' AND r.actor_id = test.di('M') AND r.actor_label = 'D.I. Mike G.',
    'writes through a bound key are attributed to the D.I.: a task change',
    v || ' / ' || coalesce(r.actor_type, '-') || ':' || coalesce(r.actor_label, '-'));
  PERFORM test.ok((SELECT owner_id FROM public.tasks WHERE id = test.id('T1')) = test.id('M'),
    'the person stays accountable: the task is owned by M');

  -- The same through an unbound key keeps "<person> · via <key>".
  v := test.key_val('KP', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb)::text$q$, test.id('W'),
    jsonb_build_object('id', test.id('T2'), 'title', 'Plain', 'bucket_id', test.id('SB'))));
  PERFORM test.ok((SELECT actor_type || ':' || actor_label FROM public.module_activity
                    WHERE entity_id = test.id('T2') AND op = 'tasks.create') = 'api_key:Mike Grochowski · via KP',
    'an unbound key keeps "<person> · via <key>"', v);

  -- A comment.
  v := test.key_val('KD', format($q$SELECT (public.comments_op_add(%L, 'task', %L, 'Looks good'))::text$q$,
    test.id('W'), test.id('T1')));
  SELECT di_id, author_label INTO r FROM public.comments WHERE entity_id = test.id('T1') AND body = 'Looks good';
  PERFORM test.ok(r.di_id = test.di('M') AND r.author_label = 'D.I. Mike G.',
    'writes through a bound key are attributed to the D.I.: a comment', v);

  -- A chat message and its activity line.
  v := test.key_val('KD', format($q$SELECT (public.chat_op_agent_post(%L, %L, 'Build is green')).id::text$q$,
    test.id('W'), test.ref('Q')));
  SELECT di_id, author_label, author_kind INTO r FROM public.chat_messages WHERE id::text = v;
  PERFORM test.ok(r.di_id = test.di('M') AND r.author_label = 'D.I. Mike G.',
    'writes through a bound key are attributed to the D.I.: a chat message', v);
  PERFORM test.ok(public.chat__sender_label((SELECT m FROM public.chat_messages m WHERE id::text = v), test.id('M'))
                  = 'D.I. Mike G.',
    'its notices name the D.I., not "Mike · via …"');

  -- Clients never set or change di_id.
  v := test.as_op('M', format($q$UPDATE public.chat_messages SET di_id = NULL WHERE channel_id = %L$q$, test.ref('Q')));
  PERFORM test.ok((SELECT count(*) FROM public.chat_messages WHERE channel_id = test.ref('Q') AND di_id = test.di('M')) = 1,
    'di_id can''t be cleared by an update', v);
  v := test.as_user('M', format($q$SELECT public.chat_op_send(gen_random_uuid(), %L, 'by hand')$q$, test.ref('Q')));
  PERFORM test.ok((SELECT di_id FROM public.chat_messages WHERE channel_id = test.ref('Q') AND body LIKE '%by hand%') IS NULL,
    'a person''s own message carries no D.I.', v);

  PERFORM test.ok(
    (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'module_activity_actor_type_check')
      LIKE '%''di''%',
    'actor_type CHECK accepts di (ACTIVITY_ACTOR_TYPES)');
END $$;

-- ── Grants and erasure ──────────────────────────────────────────────────────
DO $$
BEGIN
  PERFORM test.ok(has_column_privilege('authenticated', 'public.workspace_api_keys', 'di_id', 'SELECT'),
    'members read a key''s binding (the key list shows "Acts as D.I. …")');
  DELETE FROM auth.users WHERE id = test.id('M');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.delegated_identities WHERE principal_id = test.id('M'))
    AND NOT EXISTS (SELECT 1 FROM public.comments WHERE body = 'Looks good' AND di_id IS NOT NULL),
    'deleting an account whose D.I. posted and commented succeeds and clears di_id');
END $$;
