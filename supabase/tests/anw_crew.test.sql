-- CREW-1 (specs/anw-crew.md AC1, AC2, AC3): a person's crew of agents.
-- AC1: a person can have up to 5 live agents per workspace; a 6th is refused
--      with "You have 5 agents".
-- AC2: each agent stores a name (2 to 24 characters, unique among the
--      workspace's live agents, any case), a colour from the avatar hues, a face
--      from the face set, an optional role (up to 40 characters), a model and an
--      effort; only its person can change them.
-- AC3: an existing D.I. becomes "<first name>'s agent" (a number on collision)
--      and keeps its mandate, connections and open work.
--
-- Cast: O owns W (ANW on). M ("Mike Grochowski"), M2 ("Mike Smith") and N
-- ("Nora") are members. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'M2', 'N']) AS n;
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Mike Smith' WHERE id = test.id('M2');
UPDATE public.profiles SET display_name = 'Nora' WHERE id = test.id('N');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Crew');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'member'),
  (test.id('W'), test.id('M2'), 'member'),
  (test.id('W'), test.id('N'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note)
VALUES (test.id('W'), 'anw', 'anw_crew.test.sql') ON CONFLICT DO NOTHING;

-- A value a statement returns as the signed-in person, or '<sqlstate> <message>'.
CREATE FUNCTION test.call(p_who text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
  v_state text;
  v_msg text;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', test.id(p_who), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    EXECUTE p_sql INTO v;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    v := v_state || ' ' || v_msg;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  RETURN v;
END;
$$;

-- Create an agent in W as a person, with an identity patch; answers the json or the error.
CREATE FUNCTION test.make(p_who text, p_identity text DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT test.call(p_who, format('SELECT public.anw_op_di_create(%L, NULL, %L::jsonb)::text',
                                 test.id('W'), p_identity))
$$;

-- The live agents a person has in W, by name.
CREATE FUNCTION test.names(p_who text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(name, ',' ORDER BY name), '')
    FROM public.delegated_identities
   WHERE workspace_id = test.id('W') AND principal_id = test.id(p_who) AND state <> 'revoked'
$$;

-- ── Structure: columns, CHECKs, grants ───────────────────────────────────────
DO $$
DECLARE
  v text;
  v_bad text := '';
BEGIN
  PERFORM test.ok(
    (SELECT array_agg(column_name::text ORDER BY column_name::text) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'delegated_identities'
        AND column_name IN ('name', 'color', 'face', 'role', 'model', 'effort'))
    = ARRAY['color', 'effort', 'face', 'model', 'name', 'role'],
    'the agent''s identity columns exist');
  PERFORM test.ok(to_regclass('public.delegated_identities_one_live') IS NULL,
    'the one-per-person index is gone');
  PERFORM test.ok(
    (SELECT column_default FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'delegated_identities' AND column_name = 'face') LIKE '''f1''%'
    AND (SELECT column_default FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'delegated_identities' AND column_name = 'model') LIKE '''auto''%'
    AND (SELECT column_default FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'delegated_identities' AND column_name = 'effort') LIKE '''auto''%',
    'defaults: face f1, model auto, effort auto');

  -- Each CHECK refuses a value outside its vocabulary or length (on a probe row).
  INSERT INTO public.delegated_identities (id, workspace_id, principal_id, sponsor_id, name)
  VALUES (test.id('PROBE'), test.id('W'), test.id('O'), test.id('O'), 'Probe');
  FOREACH v IN ARRAY ARRAY[
    'color = ''red''', 'face = ''f13''', 'model = ''gpt-4''', 'effort = ''max''',
    'role = ''' || repeat('r', 41) || '''', 'name = ''K''', 'name = ''' || repeat('n', 25) || ''''
  ] LOOP
    PERFORM test.ok(
      test.as_op('O', format('UPDATE public.delegated_identities SET %s WHERE id = %L', v, test.id('PROBE'))) LIKE '23514 %',
      'a CHECK refuses ' || left(v, 40),
      test.as_op('O', format('UPDATE public.delegated_identities SET %s WHERE id = %L', v, test.id('PROBE'))));
  END LOOP;
  PERFORM test.ok(
    test.as_op('O', format('UPDATE public.delegated_identities SET color = ''amber'', face = ''f12'', model = ''haiku'', effort = ''medium'', role = %L WHERE id = %L',
                           repeat('r', 40), test.id('PROBE'))) = 'ok 1',
    'every edge value inside the vocabularies passes');
  DELETE FROM public.delegated_identities WHERE id = test.id('PROBE');

  -- The new op is a signed-in definer; the helpers are service-only.
  FOREACH v IN ARRAY ARRAY['public.anw_op_di_create(uuid,jsonb,jsonb)', 'public.anw_op_di_set_identity(uuid,jsonb)'] LOOP
    IF to_regprocedure(v) IS NULL
       OR NOT (SELECT p.prosecdef AND EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%')
                 FROM pg_proc p WHERE p.oid = to_regprocedure(v))
       OR has_function_privilege('anon', v, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v, 'EXECUTE') THEN
      v_bad := v_bad || v || ' ';
    END IF;
  END LOOP;
  PERFORM test.ok(v_bad = '', 'create and set_identity: SECURITY DEFINER, search_path pinned, signed-in only', v_bad);
  PERFORM test.ok(to_regprocedure('public.anw_op_di_create(uuid,jsonb)') IS NULL,
    'the old two-argument create is dropped, not overloaded');
  v_bad := '';
  FOREACH v IN ARRAY ARRAY['public.anw__di_label(uuid)', 'public.anw__di_default_name(uuid,uuid)', 'public.anw__crew_backfill()'] LOOP
    IF to_regprocedure(v) IS NULL
       OR has_function_privilege('authenticated', v, 'EXECUTE') OR has_function_privilege('anon', v, 'EXECUTE')
       OR NOT has_function_privilege('service_role', v, 'EXECUTE') THEN
      v_bad := v_bad || v || ' ';
    END IF;
  END LOOP;
  PERFORM test.ok(v_bad = '', 'label, default name and backfill helpers: service role only', v_bad);
  PERFORM test.ok(
    (SELECT prosrc LIKE '%pg_advisory_xact_lock%' FROM pg_proc WHERE oid = to_regprocedure('public.anw_op_di_create(uuid,jsonb,jsonb)')),
    'create counts under the per-person lock, so two tabs can''t race past five');
END;
$$;

-- ── AC3: default names and the migration of existing D.I.s ─────────────────
DO $$
DECLARE
  v text;
  v_n uuid := gen_random_uuid();
BEGIN
  -- No live D.I. anywhere is left without a name by the migration.
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.delegated_identities WHERE name IS NULL AND state <> 'revoked'),
    'the migration named every live D.I.');

  -- A D.I. from before crews (no name), with a bound key and a mandate.
  INSERT INTO public.delegated_identities (id, workspace_id, principal_id, sponsor_id, mandate)
  VALUES (v_n, test.id('W'), test.id('N'), test.id('N'),
          '{"notes":"act","tasks":"pencil","calendar":"pencil","contacts":"watch","chat":"watch"}'::jsonb);
  INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by, di_id)
  VALUES (test.id('KN'), test.id('W'), 'N agent', 'mdo_kn', md5('db-test-kn'), '{"tasks": "edit"}'::jsonb, test.id('N'), v_n);
  PERFORM test.ok(public.anw__di_label(v_n) = 'Nora''s agent', 'an unnamed row reads "<first name>''s agent" (CREW-2)',
    public.anw__di_label(v_n));
  PERFORM public.anw__crew_backfill();
  PERFORM test.ok((SELECT name FROM public.delegated_identities WHERE id = v_n) = 'Nora''s agent',
    'the backfill names it "<first name>''s agent"', (SELECT name FROM public.delegated_identities WHERE id = v_n));
  PERFORM test.ok(public.anw__di_label(v_n) = 'Nora''s agent', 'the label is the stored name');
  PERFORM test.ok(
    (SELECT di_id FROM public.workspace_api_keys WHERE id = test.id('KN')) = v_n
    AND (SELECT mandate ->> 'notes' FROM public.delegated_identities WHERE id = v_n) = 'act',
    'it keeps its bound key and its mandate');

  -- Created without a name: "<first name>'s agent", numbered on collision across people.
  v := test.make('M');
  PERFORM test.ok(v::jsonb ->> 'name' = 'Mike''s agent', 'create without a name: "<first name>''s agent"', v);
  v := test.make('M2');
  PERFORM test.ok(v::jsonb ->> 'name' = 'Mike''s agent 2', 'a second Mike gets a number', v);
  v := test.make('M');
  PERFORM test.ok(v::jsonb ->> 'name' = 'Mike''s agent 3', 'and the next free number after that', v);
  PERFORM test.ok(public.anw__di_default_name(test.id('M'), test.id('W')) = 'Mike''s agent 4',
    'the default name helper answers the next free one');
END;
$$;

-- ── AC1: five live agents, the sixth refused ───────────────────────────────
DO $$
DECLARE
  v text;
  v_id uuid;
BEGIN
  -- M has two from above; three more reach five.
  PERFORM test.make('M', '{"name": "Kestrel"}');
  PERFORM test.make('M', '{"name": "Wren"}');
  v := test.make('M', '{"name": "Juno"}');
  PERFORM test.ok(v::jsonb ->> 'name' = 'Juno', 'the fifth is created', v);
  PERFORM test.ok((SELECT count(*) FROM public.delegated_identities
                    WHERE workspace_id = test.id('W') AND principal_id = test.id('M') AND state <> 'revoked') = 5,
    'M has five live agents');
  v := test.make('M', '{"name": "Pip"}');
  PERFORM test.ok(v LIKE '% You have 5 agents%', 'a sixth is refused with "You have 5 agents"', v);
  PERFORM test.ok(test.names('M') NOT LIKE '%Pip%', 'the refused create wrote nothing');

  -- A revoked agent no longer counts.
  v_id := (SELECT id FROM public.delegated_identities WHERE workspace_id = test.id('W') AND name = 'Juno');
  PERFORM test.call('M', format('SELECT public.anw_op_di_revoke(%L)::text', v_id));
  v := test.make('M', '{"name": "Pip"}');
  PERFORM test.ok(v::jsonb ->> 'name' = 'Pip', 'after removing one, a new one fits', v);

  -- Five is per person: N still creates.
  v := test.make('N', '{"name": "Atlas"}');
  PERFORM test.ok(v::jsonb ->> 'name' = 'Atlas', 'the limit is per person', v);
END;
$$;

-- ── AC2: names, identity fields, who may change them ───────────────────────
DO $$
DECLARE
  v text;
  v_k uuid := (SELECT id FROM public.delegated_identities WHERE workspace_id = test.id('W') AND name = 'Kestrel');
BEGIN
  -- Unique in the workspace, any case, across people; trimmed.
  v := test.make('N', '{"name": "kestrel"}');
  PERFORM test.ok(v LIKE '% Name taken in this workspace%', 'a name taken in any case is refused', v);
  v := test.make('N', '{"name": "K"}');
  PERFORM test.ok(v LIKE '22023 %2 to 24 characters%', 'a 1-character name is refused', v);
  v := test.make('N', format('{"name": "%s"}', repeat('n', 25)));
  PERFORM test.ok(v LIKE '22023 %2 to 24 characters%', 'a 25-character name is refused', v);
  v := test.make('N', '{"name": "  Moss  "}');
  PERFORM test.ok(v::jsonb ->> 'name' = 'Moss', 'a name is trimmed', v);

  -- Removing frees the name.
  v := test.call('M', format('SELECT public.anw_op_di_revoke(%L)::text', v_k));
  v := test.make('N', '{"name": "kestrel"}');
  PERFORM test.ok(v::jsonb ->> 'name' = 'kestrel', 'a removed agent''s name is free again', v);
  v_k := (SELECT id FROM public.delegated_identities WHERE workspace_id = test.id('W') AND name = 'Wren');

  -- Its person sets every identity field; the read carries them.
  v := test.call('M', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k,
    '{"name": "Wren", "role": "Inbox triage", "color": "amber", "face": "f3", "model": "opus", "effort": "high"}'));
  PERFORM test.ok(v::jsonb @> '{"name": "Wren", "role": "Inbox triage", "color": "amber", "face": "f3", "model": "opus", "effort": "high"}',
    'set_identity changes every field and answers them', v);
  v := test.call('O', format(
    'SELECT d::text FROM jsonb_array_elements(public.anw_dis(%L)) d WHERE d ->> ''name'' = ''Wren''', test.id('W')));
  PERFORM test.ok(v::jsonb @> '{"role": "Inbox triage", "color": "amber", "face": "f3", "model": "opus", "effort": "high"}',
    'every member reads the identity in the list', v);

  -- A patch changes only what it names; a null role clears it; a null colour goes back to the person's.
  v := test.call('M', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k, '{"role": null, "color": null}'));
  PERFORM test.ok(v::jsonb ->> 'role' IS NULL AND v::jsonb ->> 'color' IS NULL AND v::jsonb ->> 'face' = 'f3'
                  AND v::jsonb ->> 'name' = 'Wren', 'a patch clears the role and colour and keeps the rest', v);
  v := test.call('M', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k, '{"role": "  "}'));
  PERFORM test.ok(v::jsonb ->> 'role' IS NULL, 'a blank role is no role', v);

  -- Bad values, in words; renaming onto a taken name.
  v := test.call('M', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k, '{"color": "red"}'));
  PERFORM test.ok(v LIKE '22023 %', 'a colour outside the hues is refused', v);
  v := test.call('M', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k, '{"model": "gpt-4"}'));
  PERFORM test.ok(v LIKE '22023 %', 'an unknown model is refused', v);
  v := test.call('M', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k,
    format('{"role": "%s"}', repeat('r', 41))));
  PERFORM test.ok(v LIKE '22023 %40 characters%', 'a role over 40 characters is refused', v);
  v := test.call('M', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k, '{"name": "ATLAS"}'));
  PERFORM test.ok(v LIKE '% Name taken in this workspace%', 'renaming onto a taken name is refused', v);
  v := test.call('M', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k, '{"name": "wren"}'));
  PERFORM test.ok(v::jsonb ->> 'name' = 'wren', 'an agent may change the case of its own name', v);

  -- Only its person, in the app.
  v := test.call('N', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k, '{"name": "Mine"}'));
  PERFORM test.ok(v = '42501 Only the person a D.I. acts for can change it.', 'another member can''t change it', v);
  v := test.call('O', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)::text', v_k, '{"name": "Mine"}'));
  PERFORM test.ok(v = '42501 Only the person a D.I. acts for can change it.', 'nor can the owner', v);
  INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by)
  VALUES (test.id('KM'), test.id('W'), 'M agent', 'mdo_kmc', md5('db-test-kmc'), '{"tasks": "edit"}'::jsonb, test.id('M'));
  v := test.as_key('KM', format('SELECT public.anw_op_di_set_identity(%L, %L::jsonb)', v_k, '{"name": "Rogue"}'));
  PERFORM test.ok(v LIKE '42501 %', 'a key can''t change its person''s agent', v);
  PERFORM test.ok((SELECT name FROM public.delegated_identities WHERE id = v_k) = 'wren', 'refused edits changed nothing');

  -- Identity at create time.
  v := test.make('N', '{"name": "Echo", "role": "Calendar", "color": "teal", "face": "f7", "model": "sonnet", "effort": "low"}');
  PERFORM test.ok(v::jsonb @> '{"name": "Echo", "role": "Calendar", "color": "teal", "face": "f7", "model": "sonnet", "effort": "low"}',
    'create takes the identity too', v);
  v := test.make('N', '{"face": "f99"}');
  PERFORM test.ok(v LIKE '22023 %', 'create refuses a face outside the set', v);
END;
$$;
