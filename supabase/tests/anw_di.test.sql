-- ANW-2 (specs/anw-v1.md decision 5, AC3): the D.I. record.
-- AC3: in an ANW workspace a member can create one D.I., named
-- "D.I. <first name>", with a mandate per module (Watch, Pencil or Act); they
-- can change the mandate, pause, resume and revoke it; every member can see
-- all D.I.s and whom each acts for.
--
-- Cast: O owns W, M ("Mike Grochowski") and N ("Nora") are members of W, X
-- owns WX and is not in W. ANW is on for W only. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N', 'X']) AS n;
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = '  Nora  ' WHERE id = test.id('N');
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'ANW on'),
  (test.id('WX'), test.id('X'), 'Elsewhere');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'member'),
  (test.id('W'), test.id('N'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note)
VALUES (test.id('W'), 'anw', 'anw_di.test.sql') ON CONFLICT DO NOTHING;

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

-- The D.I. a person has in W, as the owner of the test sees it.
CREATE FUNCTION test.di(p_who text) RETURNS public.delegated_identities LANGUAGE sql AS $$
  SELECT * FROM public.delegated_identities
   WHERE workspace_id = test.id('W') AND principal_id = test.id(p_who) AND state <> 'revoked'
$$;

-- ── The table: RLS on, read-only for clients, CHECKs hold the vocabularies ──
DO $$
DECLARE
  v_bad text := '';
  v_verb text;
BEGIN
  PERFORM test.ok(
    (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.delegated_identities'::regclass),
    'delegated_identities has RLS on');
  FOREACH v_verb IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE'] LOOP
    IF has_table_privilege('authenticated', 'public.delegated_identities', v_verb)
       OR has_table_privilege('anon', 'public.delegated_identities', v_verb) THEN
      v_bad := v_bad || v_verb || ' ';
    END IF;
  END LOOP;
  PERFORM test.ok(v_bad = '', 'clients never write delegated_identities directly', v_bad);
  PERFORM test.ok(NOT has_table_privilege('anon', 'public.delegated_identities', 'SELECT'),
    'anon reads nothing');

  PERFORM test.ok(
    (SELECT array_agg(column_name::text ORDER BY column_name::text) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'delegated_identities')
    = ARRAY['created_at', 'hands_off', 'id', 'mandate', 'playbook_note_id', 'principal_id',
            'requests_from_others', 'revoked_at', 'settings', 'sponsor_id', 'state', 'updated_at',
            'workspace_id'],
    'every column of decision 5 exists now, and no stored name');

  -- The ops and the read: definers, search_path pinned, no PUBLIC or anon EXECUTE.
  v_bad := '';
  FOR v_verb IN SELECT unnest(ARRAY['public.anw_op_di_create(uuid,jsonb)', 'public.anw_op_di_set_mandate(uuid,jsonb)',
                                    'public.anw_op_di_pause(uuid)', 'public.anw_op_di_resume(uuid)',
                                    'public.anw_op_di_revoke(uuid)', 'public.anw_dis(uuid)']) LOOP
    IF NOT (SELECT p.prosecdef AND EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%')
              FROM pg_proc p WHERE p.oid = v_verb::regprocedure)
       OR has_function_privilege('anon', v_verb, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_verb, 'EXECUTE') THEN
      v_bad := v_bad || v_verb || ' ';
    END IF;
  END LOOP;
  PERFORM test.ok(v_bad = '', 'ops and read: SECURITY DEFINER, search_path pinned, signed-in only', v_bad);
END;
$$;

DO $$
DECLARE
  v text;
BEGIN
  -- Each CHECK refuses a value outside its vocabulary.
  FOREACH v IN ARRAY ARRAY[
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, state) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''asleep'')',
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, requests_from_others) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''always'')',
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, mandate) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''{"notes":"watch","tasks":"pencil","calendar":"pencil","contacts":"watch","chat":"edit"}'')',
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, mandate) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''{"notes":"watch"}'')',
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, mandate) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''{}'')',
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, settings) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''{"max_wakes_per_hour": 31}'')',
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, settings) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''{"run_timeout_minutes": "20"}'')',
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, settings) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''{"summary_at": "25:00"}'')',
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, settings) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''{"surprise": 1}'')',
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, state) VALUES (''' || test.id('W') || ''', ''' || test.id('O') || ''', ''' || test.id('O') || ''', ''revoked'')'
  ] LOOP
    PERFORM test.ok(test.as_op('O', v) LIKE '23514 %', 'a CHECK refuses: ' || left(v, 60) || '…', test.as_op('O', v));
  END LOOP;

  -- The defaults are what later blocks read.
  PERFORM test.ok(test.as_op('O', format(
    'INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id) VALUES (%L, %L, %L)',
    test.id('WX'), test.id('X'), test.id('X'))) = 'ok 1', 'a row with every default is valid');
  PERFORM test.ok(
    (SELECT state = 'active' AND requests_from_others = 'answer' AND hands_off = false
            AND mandate = '{"notes":"watch","tasks":"pencil","calendar":"pencil","contacts":"watch","chat":"watch"}'::jsonb
            AND settings ->> 'run_timeout_minutes' = '20' AND settings ->> 'max_wakes_per_hour' = '8'
            AND playbook_note_id IS NULL AND revoked_at IS NULL
       FROM public.delegated_identities WHERE workspace_id = test.id('WX') AND principal_id = test.id('X')),
    'defaults: active, answer only, hands-off off, Pencil for Tasks and Calendar, Watch for the rest');
  DELETE FROM public.delegated_identities WHERE workspace_id = test.id('WX');
END;
$$;

-- ── one D.I. per person, mandate, pause, resume, revoke ─────────────────────
DO $$
DECLARE
  v text;
  v_m uuid;
  v_n uuid;
BEGIN
  -- Off: refused, in the gate's words.
  PERFORM test.ok(test.call('X', format('SELECT public.anw_op_di_create(%L)::text', test.id('WX')))
                  = '42501 Not available in this workspace.',
    'off: create refuses with "Not available in this workspace."');
  PERFORM test.ok(test.call('X', format('SELECT public.anw_dis(%L)::text', test.id('WX')))
                  = '42501 Not available in this workspace.', 'off: the read refuses too');

  -- A non-member of an ANW workspace can't create or read there.
  PERFORM test.ok(test.call('X', format('SELECT public.anw_op_di_create(%L)::text', test.id('W'))) LIKE '42501 %',
    'a non-member can''t create a D.I. in W');
  PERFORM test.ok(test.call('X', format('SELECT public.anw_dis(%L)::text', test.id('W'))) LIKE '42501 %',
    'a non-member can''t list W''s D.I.s');

  -- M creates theirs with the defaults; the name is derived.
  v := test.call('M', format('SELECT public.anw_op_di_create(%L) ->> ''name''', test.id('W')));
  PERFORM test.ok(v = 'D.I. Mike', 'create: named "D.I. <first name>"', v);
  v_m := (test.di('M')).id;
  PERFORM test.ok(v_m IS NOT NULL AND (test.di('M')).sponsor_id = test.id('M'),
    'create: one row, acting for and sponsored by its person');
  PERFORM test.ok((test.di('M')).mandate
    = '{"notes":"watch","tasks":"pencil","calendar":"pencil","contacts":"watch","chat":"watch"}'::jsonb,
    'create: the default mandate');

  -- A second one for the same person is refused.
  v := test.call('M', format('SELECT public.anw_op_di_create(%L)::text', test.id('W')));
  PERFORM test.ok(v = '23505 You already have a D.I. in this workspace.', 'one D.I. per person', v);

  -- N creates theirs with a mandate for some modules; the rest default.
  v := test.call('N', format('SELECT public.anw_op_di_create(%L, %L::jsonb) ->> ''name''',
    test.id('W'), '{"notes": "act", "chat": "pencil"}'));
  PERFORM test.ok(v = 'D.I. Nora', 'a display name with spaces still gives the first name', v);
  v_n := (test.di('N')).id;
  PERFORM test.ok((test.di('N')).mandate
    = '{"notes":"act","tasks":"pencil","calendar":"pencil","contacts":"watch","chat":"pencil"}'::jsonb,
    'create: the given modules, the rest default');
  PERFORM test.ok(test.call('O', format('SELECT public.anw_op_di_create(%L, %L::jsonb)::text',
    test.id('W'), '{"notes": "edit"}')) LIKE '22023 %', 'create: a level outside watch|pencil|act is refused');
  PERFORM test.ok(test.call('O', format('SELECT public.anw_op_di_create(%L, %L::jsonb)::text',
    test.id('W'), '{"mail": "act"}')) LIKE '22023 %', 'create: a module outside the five is refused');
  PERFORM test.ok(test.di('O') IS NULL OR (test.di('O')).id IS NULL, 'a refused create writes nothing');

  -- Every member sees every D.I. and whom each acts for, theirs first.
  v := test.call('O', format(
    'SELECT string_agg((d ->> ''name'') || ''='' || (d ->> ''principal_id''), '','') FROM jsonb_array_elements(public.anw_dis(%L)) d',
    test.id('W')));
  PERFORM test.ok(v = format('D.I. Mike=%s,D.I. Nora=%s', test.id('M'), test.id('N')),
    'the owner, without a D.I., sees both and whom each acts for', v);
  v := test.call('N', format(
    'SELECT string_agg(d ->> ''name'', '','') FROM jsonb_array_elements(public.anw_dis(%L)) d', test.id('W')));
  PERFORM test.ok(v = 'D.I. Nora,D.I. Mike', 'a member sees their own first', v);
  v := test.call('N', format('SELECT count(*)::text FROM public.delegated_identities WHERE workspace_id = %L', test.id('W')));
  PERFORM test.ok(v = '2', 'a member reads both rows through RLS', v);
  v := test.call('X', format('SELECT count(*)::text FROM public.delegated_identities WHERE workspace_id = %L', test.id('W')));
  PERFORM test.ok(v = '0', 'a non-member reads no row', v);

  -- Mandate: only its person changes it; named modules change, the rest stay.
  v := test.call('N', format('SELECT public.anw_op_di_set_mandate(%L, %L::jsonb)::text', v_m, '{"tasks": "act"}'));
  PERFORM test.ok(v = '42501 Only the person a D.I. acts for can change it.', 'another member can''t change my mandate', v);
  v := test.call('O', format('SELECT public.anw_op_di_set_mandate(%L, %L::jsonb)::text', v_m, '{"tasks": "act"}'));
  PERFORM test.ok(v = '42501 Only the person a D.I. acts for can change it.', 'nor can the owner', v);
  v := test.call('X', format('SELECT public.anw_op_di_set_mandate(%L, %L::jsonb)::text', v_m, '{"tasks": "act"}'));
  PERFORM test.ok(v = 'P0002 D.I. not found.', 'a non-member learns nothing', v);
  v := test.call('M', format('SELECT public.anw_op_di_set_mandate(%L, %L::jsonb) ->> ''mandate''', v_m,
    '{"tasks": "act", "contacts": "pencil"}'));
  PERFORM test.ok((test.di('M')).mandate
    = '{"notes":"watch","tasks":"act","calendar":"pencil","contacts":"pencil","chat":"watch"}'::jsonb,
    'set mandate: the named modules change, the others stay', v);
  v := test.call('M', format('SELECT public.anw_op_di_set_mandate(%L, %L::jsonb)::text', v_m, '{"tasks": "admin"}'));
  PERFORM test.ok(v LIKE '22023 %' AND (test.di('M')).mandate ->> 'tasks' = 'act',
    'set mandate: an unknown level is refused and changes nothing', v);

  -- Pause and resume.
  v := test.call('N', format('SELECT public.anw_op_di_pause(%L)::text', v_m));
  PERFORM test.ok(v LIKE '42501 %' AND (test.di('M')).state = 'active', 'another member can''t pause mine', v);
  v := test.call('M', format('SELECT public.anw_op_di_pause(%L) ->> ''state''', v_m));
  PERFORM test.ok(v = 'paused' AND (test.di('M')).state = 'paused', 'pause', v);
  v := test.call('M', format('SELECT public.anw_op_di_pause(%L) ->> ''state''', v_m));
  PERFORM test.ok(v = 'paused', 'pausing a paused D.I. keeps it paused', v);
  v := test.call('M', format('SELECT public.anw_op_di_set_mandate(%L, %L::jsonb) ->> ''state''', v_m, '{"notes": "act"}'));
  PERFORM test.ok(v = 'paused' AND (test.di('M')).mandate ->> 'notes' = 'act', 'a paused D.I.''s mandate can change', v);
  v := test.call('O', format(
    'SELECT string_agg((d ->> ''name'') || '':'' || (d ->> ''state''), '','') FROM jsonb_array_elements(public.anw_dis(%L)) d',
    test.id('W')));
  PERFORM test.ok(v = 'D.I. Mike:paused,D.I. Nora:active', 'others see it paused', v);
  v := test.call('M', format('SELECT public.anw_op_di_resume(%L) ->> ''state''', v_m));
  PERFORM test.ok(v = 'active' AND (test.di('M')).state = 'active', 'resume', v);

  -- Revoke: the row stays with its stamp, it leaves the list, and a new one can be made.
  v := test.call('N', format('SELECT public.anw_op_di_revoke(%L)::text', v_m));
  PERFORM test.ok(v LIKE '42501 %', 'another member can''t revoke mine', v);
  v := test.call('M', format('SELECT public.anw_op_di_revoke(%L) ->> ''state''', v_m));
  PERFORM test.ok(v = 'revoked', 'revoke', v);
  PERFORM test.ok(
    (SELECT state = 'revoked' AND revoked_at IS NOT NULL FROM public.delegated_identities WHERE id = v_m),
    'a revoked D.I. keeps its row, stamped');
  FOREACH v IN ARRAY ARRAY['pause', 'resume', 'revoke'] LOOP
    PERFORM test.ok(test.call('M', format('SELECT public.anw_op_di_%s(%L)::text', v, v_m)) = '55000 This D.I. is revoked.',
      'a revoked D.I. can''t ' || v);
  END LOOP;
  PERFORM test.ok(test.call('M', format('SELECT public.anw_op_di_set_mandate(%L, %L::jsonb)::text', v_m, '{"notes": "watch"}'))
    = '55000 This D.I. is revoked.', 'a revoked D.I.''s mandate can''t change');
  v := test.call('O', format(
    'SELECT string_agg(d ->> ''name'', '','') FROM jsonb_array_elements(public.anw_dis(%L)) d', test.id('W')));
  PERFORM test.ok(v = 'D.I. Nora', 'a revoked D.I. leaves the list', v);
  v := test.call('M', format('SELECT public.anw_op_di_create(%L) ->> ''state''', test.id('W')));
  PERFORM test.ok(v = 'active' AND (test.di('M')).id <> v_m, 'after revoking, its person may create a new one', v);

  -- A key acting for M (the connector) reads the list but never changes M's D.I.
  INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by)
  VALUES (test.id('KM'), test.id('W'), 'M agent', 'mdo_km', md5('db-test-km'), '{"tasks": "edit"}'::jsonb, test.id('M'));
  v := test.as_key('KM', format('SELECT public.anw_op_di_set_mandate(%L, %L::jsonb)', (test.di('M')).id, '{"tasks": "act"}'));
  PERFORM test.ok(v LIKE '42501 %' AND (test.di('M')).mandate ->> 'tasks' = 'pencil',
    'a key can''t change its person''s mandate', v);
  v := test.as_key('KM', format('SELECT public.anw_op_di_pause(%L)', (test.di('M')).id));
  PERFORM test.ok(v LIKE '42501 %' AND (test.di('M')).state = 'active', 'a key can''t pause or resume its person''s D.I.', v);
  v := test.as_key('KM', format('SELECT public.anw_op_di_create(%L)', test.id('W')));
  PERFORM test.ok(v LIKE '42501 %', 'a key can''t create a D.I.', v);
  v := test.as_key('KM', format('SELECT public.anw_dis(%L)', test.id('W')));
  PERFORM test.ok(v = 'ok 1', 'a key reads the list', v);

  -- ANW off: the ops refuse, the rows stay, and RLS hides them.
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw';
  PERFORM test.ok(test.call('N', format('SELECT public.anw_op_di_pause(%L)::text', v_n))
    = '42501 Not available in this workspace.', 'off: lifecycle ops refuse');
  PERFORM test.ok(test.call('N', format('SELECT count(*)::text FROM public.delegated_identities WHERE workspace_id = %L', test.id('W')))
    = '0', 'off: members read no row');
  PERFORM test.ok((SELECT count(*) FROM public.delegated_identities WHERE workspace_id = test.id('W')) = 3,
    'off: every row stays');
  INSERT INTO public.workspace_features (workspace_id, feature) VALUES (test.id('W'), 'anw');

  -- A person who leaves drops out of the list (the revoke cascade is ANW-14's).
  DELETE FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('N');
  v := test.call('O', format(
    'SELECT string_agg(d ->> ''name'', '','') FROM jsonb_array_elements(public.anw_dis(%L)) d', test.id('W')));
  PERFORM test.ok(v = 'D.I. Mike', 'a former member''s D.I. isn''t listed', v);
END;
$$;
