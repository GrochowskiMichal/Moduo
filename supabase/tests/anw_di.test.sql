-- ANW-2 (specs/anw-v1.md decision 5, AC3): the D.I. record.
-- AC3: in an ANW workspace a member can create a D.I. (CREW-1: up to five,
-- named "<first name>'s agent" unless given a name), with a mandate per module (Watch, Pencil or Act); they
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
    = ARRAY['color', 'created_at', 'effort', 'face', 'hands_off', 'id', 'mandate', 'model', 'name',
            'playbook_note_id', 'principal_id', 'requests_from_others', 'revoked_at', 'role', 'settings',
            'sponsor_id', 'state', 'updated_at', 'workspace_id'],
    'every column of decision 5 exists, plus the crew''s identity (CREW-1)');

  -- The ops and the read: definers, search_path pinned, no PUBLIC or anon EXECUTE.
  v_bad := '';
  FOR v_verb IN SELECT unnest(ARRAY['public.anw_op_di_create(uuid,jsonb,jsonb)', 'public.anw_op_di_set_mandate(uuid,jsonb)',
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

  -- M creates theirs with the defaults; unnamed, it's "<first name>'s agent" (CREW-1).
  v := test.call('M', format('SELECT public.anw_op_di_create(%L) ->> ''name''', test.id('W')));
  PERFORM test.ok(v = 'Mike''s agent', 'create: named "<first name>''s agent"', v);
  v_m := (test.di('M')).id;
  PERFORM test.ok(v_m IS NOT NULL AND (test.di('M')).sponsor_id = test.id('M'),
    'create: one row, acting for and sponsored by its person');
  PERFORM test.ok((test.di('M')).mandate
    = '{"notes":"watch","tasks":"pencil","calendar":"pencil","contacts":"watch","chat":"watch"}'::jsonb,
    'create: the default mandate');

  -- A second one for the same person is allowed now (CREW-1, up to five), numbered; removed again here.
  v := test.call('M', format('SELECT public.anw_op_di_create(%L) ->> ''id''', test.id('W')));
  PERFORM test.ok((SELECT name FROM public.delegated_identities WHERE id = v::uuid) = 'Mike''s agent 2',
    'a second agent for the same person, numbered', v);
  PERFORM test.call('M', format('SELECT public.anw_op_di_revoke(%L)::text', v));

  -- N creates theirs with a mandate for some modules; the rest default.
  v := test.call('N', format('SELECT public.anw_op_di_create(%L, %L::jsonb) ->> ''name''',
    test.id('W'), '{"notes": "act", "chat": "pencil"}'));
  PERFORM test.ok(v = 'Nora''s agent', 'a display name with spaces still gives the first name', v);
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
  PERFORM test.ok(v = format('Mike''s agent=%s,Nora''s agent=%s', test.id('M'), test.id('N')),
    'the owner, without a D.I., sees both and whom each acts for', v);
  v := test.call('N', format(
    'SELECT string_agg(d ->> ''name'', '','') FROM jsonb_array_elements(public.anw_dis(%L)) d', test.id('W')));
  PERFORM test.ok(v = 'Nora''s agent,Mike''s agent', 'a member sees their own first', v);
  v := test.call('N', format('SELECT count(*)::text FROM public.delegated_identities WHERE workspace_id = %L', test.id('W')));
  PERFORM test.ok(v = '3', 'a member reads every row through RLS, the revoked one too', v);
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
  PERFORM test.ok(v = 'Mike''s agent:paused,Nora''s agent:active', 'others see it paused', v);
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
  PERFORM test.ok(v = 'Nora''s agent', 'a revoked D.I. leaves the list', v);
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
  PERFORM test.ok((SELECT count(*) FROM public.delegated_identities WHERE workspace_id = test.id('W')) = 4,
    'off: every row stays');
  INSERT INTO public.workspace_features (workspace_id, feature) VALUES (test.id('W'), 'anw');

  -- A person who leaves drops out of the list (the revoke cascade is ANW-14's).
  DELETE FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('N');
  v := test.call('O', format(
    'SELECT string_agg(d ->> ''name'', '','') FROM jsonb_array_elements(public.anw_dis(%L)) d', test.id('W')));
  PERFORM test.ok(v = 'Mike''s agent', 'a former member''s D.I. isn''t listed', v);
END;
$$;

-- ── ANW-14 (AC6, AC20): revocation, leaving and erasure ─────────────────────
-- Cast: A, B, C and E are members of W, each with a D.I. that holds one of
-- everything: a bound key, a live lease, a pending proposal, an open question,
-- an unclaimed wake, a runner heartbeat and a cloud trigger.

SELECT test.person(n) FROM unnest(ARRAY['A', 'B', 'C', 'E']) AS n;
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT test.id('W'), test.id(n), 'member' FROM unnest(ARRAY['A', 'B', 'C', 'E']) AS n
ON CONFLICT (workspace_id, user_id) DO NOTHING;

-- Everything a D.I. can hold, for person p (names suffixed with p).
CREATE FUNCTION test.di_holdings(p text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_di uuid;
BEGIN
  PERFORM test.call(p, format('SELECT public.anw_op_di_create(%L)::text', test.id('W')));
  v_di := (test.di(p)).id;
  INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by, di_id)
  VALUES (test.id('K' || p), test.id('W'), p || ' agent', 'mdo_k' || lower(p), md5('db-test-anw14-' || p),
          '{"tasks": "edit"}'::jsonb, test.id(p), v_di);
  INSERT INTO public.anw_leases (workspace_id, entity_type, entity_id, di_id, expires_at)
  VALUES (test.id('W'), 'task', test.id('L' || p), v_di, now() + interval '15 minutes');
  INSERT INTO public.anw_proposals (id, workspace_id, di_id, op_name, args, entity_type, bucket_id)
  VALUES (test.id('P' || p), test.id('W'), v_di, 'tasks_op_create_with', '{"p_title": "x"}'::jsonb, 'task', test.id('PB' || p));
  INSERT INTO public.anw_questions (id, workspace_id, di_id, asked_by, addressed_to, question)
  VALUES (test.id('Q' || p), test.id('W'), v_di, test.id(p), test.id('O'), 'Which one?');
  INSERT INTO public.anw_wakes (id, workspace_id, di_id, reason, messages)
  VALUES (test.id('WK' || p), test.id('W'), v_di, 'mention', '[]'::jsonb);
  INSERT INTO public.anw_runner_presence (di_id, device) VALUES (v_di, 'laptop');
  INSERT INTO public.anw_cloud_triggers (di_id, url, token_ciphertext)
  VALUES (v_di, 'https://api.anthropic.com/v1/x', 'ciphertext');
  RETURN v_di;
END;
$$;

-- What is still live of a D.I.'s holdings, as one comparable line.
CREATE FUNCTION test.live(p_di uuid, p text) RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws(' ',
    'key=' || (SELECT CASE WHEN revoked_at IS NULL THEN 'live' ELSE 'revoked' END FROM public.workspace_api_keys WHERE id = test.id('K' || p)),
    'leases=' || (SELECT count(*) FROM public.anw_leases WHERE di_id = p_di AND released_at IS NULL),
    'proposal=' || (SELECT state FROM public.anw_proposals WHERE id = test.id('P' || p)),
    'question=' || (SELECT state FROM public.anw_questions WHERE id = test.id('Q' || p)),
    'wakes=' || (SELECT count(*) FROM public.anw_wakes WHERE di_id = p_di AND done_at IS NULL),
    'presence=' || (SELECT count(*) FROM public.anw_runner_presence WHERE di_id = p_di),
    'cloud=' || (SELECT count(*) FROM public.anw_cloud_triggers WHERE di_id = p_di))
$$;

-- revoking cascades to keys, leases, proposals, questions, wakes and the cloud trigger
DO $$
DECLARE
  v_a uuid := test.di_holdings('A');
  v_b uuid := test.di_holdings('B');
  v text;
BEGIN
  PERFORM test.ok(test.live(v_a, 'A') = 'key=live leases=1 proposal=pending question=open wakes=1 presence=1 cloud=1',
    'AC6: the fixture holds one of everything', test.live(v_a, 'A'));

  -- Pausing stops the keys (mandate cap none) and the runner and cloud, and keeps everything for the resume.
  PERFORM test.call('A', format('SELECT public.anw_op_di_pause(%L)::text', v_a));
  PERFORM test.ok(public.anw__key_mandate_cap(v_a, test.id('W'), 'tasks') = 'none',
    'AC6: a paused D.I.''s keys stop', public.anw__key_mandate_cap(v_a, test.id('W'), 'tasks'));
  v := test.call('A', format('SELECT public.anw_runner_heartbeat(%L, %L)::text', v_a, 'laptop'));
  PERFORM test.ok(v LIKE '42501 %', 'AC6: a paused D.I.''s runner is refused', v);
  PERFORM test.ok(NOT public.anw__cloud_claim(v_a, ARRAY[test.id('WKA')]), 'AC6: a paused D.I. gets no cloud run');
  PERFORM test.ok(test.live(v_a, 'A') = 'key=live leases=1 proposal=pending question=open wakes=1 presence=1 cloud=1',
    'AC6: pausing keeps the key, leases, proposal, question, wake and trigger', test.live(v_a, 'A'));
  PERFORM test.call('A', format('SELECT public.anw_op_di_resume(%L)::text', v_a));
  PERFORM test.ok(public.anw__key_mandate_cap(v_a, test.id('W'), 'tasks') = 'view',
    'AC6: resuming lifts the stop', public.anw__key_mandate_cap(v_a, test.id('W'), 'tasks'));

  -- Revoking stops and cleans up everything at once.
  v := test.call('A', format('SELECT public.anw_op_di_revoke(%L) ->> ''state''', v_a));
  PERFORM test.ok(v = 'revoked', 'AC6: A revokes their D.I.', v);
  PERFORM test.ok(test.live(v_a, 'A') = 'key=revoked leases=0 proposal=cancelled question=cancelled wakes=0 presence=0 cloud=0',
    'AC6: revoking cascades to keys, leases, proposals, questions, wakes and the cloud trigger', test.live(v_a, 'A'));
  PERFORM test.ok((SELECT outcome FROM public.anw_wakes WHERE id = test.id('WKA')) = 'revoked',
    'AC6: a revoked D.I.''s wake ends as revoked');
  PERFORM test.ok(test.live(v_b, 'B') = 'key=live leases=1 proposal=pending question=open wakes=1 presence=1 cloud=1',
    'AC6: another person''s D.I. keeps everything', test.live(v_b, 'B'));

  -- The runner hears the state change (Realtime on delegated_identities).
  PERFORM test.ok(EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
                            AND schemaname = 'public' AND tablename = 'delegated_identities'),
    'AC6: delegated_identities is on Realtime, so the runner stops on pause and revoke');

  -- Clients can't call the cascade.
  PERFORM test.ok(NOT has_function_privilege('authenticated', 'public.anw__di_stop(uuid)', 'EXECUTE')
              AND NOT has_function_privilege('anon', 'public.anw__di_stop(uuid)', 'EXECUTE')
              AND has_function_privilege('service_role', 'public.anw__di_stop(uuid)', 'EXECUTE'),
    'AC6: the cascade is internal');
END;
$$;

-- member removal and account erasure revoke and erase the D.I.
DO $$
DECLARE
  v_b uuid := (test.di('B')).id;
  v_c uuid := test.di_holdings('C');
  v_e uuid := test.di_holdings('E');
  v_wake uuid;
  v jsonb;
BEGIN
  -- Removing a member revokes their D.I. with the whole cascade.
  DELETE FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('B');
  PERFORM test.ok((SELECT state FROM public.delegated_identities WHERE id = v_b) = 'revoked',
    'AC20: removing a member revokes their D.I.');
  PERFORM test.ok(test.live(v_b, 'B') = 'key=revoked leases=0 proposal=cancelled question=cancelled wakes=0 presence=0 cloud=0',
    'AC20: member removal runs the revoke cascade', test.live(v_b, 'B'));

  -- A wake of E's D.I. that C asked for: erasing C forgets who asked.
  INSERT INTO public.anw_wakes (workspace_id, di_id, reason, messages, asked_by, asked_by_di)
  VALUES (test.id('W'), v_e, 'request', '[]'::jsonb, test.id('C'), v_c) RETURNING id INTO v_wake;

  -- Account erasure (PRIV-2b's SQL step): the preview counts, the run removes.
  v := public.account_erase_workspace_data(test.id('C'), true);
  PERFORM test.ok((v ->> 'anw_dis_deleted')::int = 1 AND (v ->> 'anw_proposals_deleted')::int = 1
              AND (v ->> 'anw_questions_deleted')::int = 1 AND (v ->> 'anw_wakes_deleted')::int = 1
              AND (v ->> 'anw_leases_deleted')::int = 1 AND (v ->> 'anw_cloud_triggers_deleted')::int = 1,
    'AC20: the erasure preview counts the D.I. and what it holds', v::text);
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.delegated_identities WHERE id = v_c), 'AC20: a preview changes nothing');
  PERFORM public.account_erase_workspace_data(test.id('C'), false);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.delegated_identities WHERE principal_id = test.id('C'))
              AND NOT EXISTS (SELECT 1 FROM public.anw_proposals WHERE di_id = v_c)
              AND NOT EXISTS (SELECT 1 FROM public.anw_questions WHERE di_id = v_c)
              AND NOT EXISTS (SELECT 1 FROM public.anw_leases WHERE di_id = v_c)
              AND NOT EXISTS (SELECT 1 FROM public.anw_wakes WHERE di_id = v_c)
              AND NOT EXISTS (SELECT 1 FROM public.anw_runner_presence WHERE di_id = v_c)
              AND NOT EXISTS (SELECT 1 FROM public.anw_cloud_triggers WHERE di_id = v_c),
    'AC20: erasure removes the D.I., its proposals, questions, leases, wakes, runs and cloud trigger');
  PERFORM test.ok((SELECT asked_by IS NULL AND asked_by_di IS NULL FROM public.anw_wakes WHERE id = v_wake),
    'AC20: erasure forgets them as the asker of another D.I.''s wake');
  PERFORM test.ok(test.live(v_e, 'E') = 'key=live leases=1 proposal=pending question=open wakes=2 presence=1 cloud=1',
    'AC20: erasure is scoped to the person: E''s D.I. keeps everything', test.live(v_e, 'E'));

  -- Deleting the account itself (the auth cascade) takes the D.I. and its rows with it.
  DELETE FROM auth.users WHERE id = test.id('E');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.delegated_identities WHERE id = v_e)
              AND NOT EXISTS (SELECT 1 FROM public.anw_proposals WHERE di_id = v_e)
              AND NOT EXISTS (SELECT 1 FROM public.anw_cloud_triggers WHERE di_id = v_e),
    'AC20: deleting an account removes their D.I. and what it holds');
END;
$$;

-- The export: a person's own D.I.s and what they hold, never a cloud token.
DO $$
DECLARE
  v text;
BEGIN
  v := test.call('O', format('SELECT public.anw_export(%L)::text', test.id('W')));
  PERFORM test.ok(v::jsonb -> 'delegated_identities' = '[]'::jsonb, 'export: O has no D.I., so none', v);
  v := test.call('A', format('SELECT public.anw_export(%L)::text', test.id('W')));
  PERFORM test.ok(jsonb_array_length(v::jsonb -> 'delegated_identities') = 1
              AND (v::jsonb #>> '{delegated_identities,0,state}') = 'revoked'
              AND jsonb_array_length(v::jsonb #> '{delegated_identities,0,proposals}') = 1
              AND jsonb_array_length(v::jsonb #> '{delegated_identities,0,questions}') = 1
              AND jsonb_array_length(v::jsonb #> '{delegated_identities,0,leases}') = 1
              AND jsonb_array_length(v::jsonb #> '{delegated_identities,0,wakes}') = 1
              AND position('ciphertext' IN v) = 0,
    'export: A gets their own D.I. with its proposals, questions, leases and wakes, never the trigger token', v);
  v := test.call('X', format('SELECT public.anw_export(%L)::text', test.id('W')));
  PERFORM test.ok(v LIKE '42501 %', 'export: an outsider is refused', v);
  -- A person's own data exports whether or not ANW is on.
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw';
  v := test.call('A', format('SELECT public.anw_export(%L)::text', test.id('W')));
  PERFORM test.ok(jsonb_array_length(v::jsonb -> 'delegated_identities') = 1,
    'export: with ANW off, A still gets their own D.I.', v);
  INSERT INTO public.workspace_features (workspace_id, feature) VALUES (test.id('W'), 'anw');
END;
$$;

-- Erasure keeps the trail without their name; the export never carries a trigger's path or token.
SELECT test.person(n) FROM unnest(ARRAY['F', 'G']) AS n;
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT test.id('W'), test.id(n), 'member' FROM unnest(ARRAY['F', 'G']) AS n
ON CONFLICT (workspace_id, user_id) DO NOTHING;
DO $$
DECLARE
  v_f uuid := test.di_holdings('F');
  v_g uuid := test.di_holdings('G');
  v text;
BEGIN
  INSERT INTO public.module_activity (id, workspace_id, module, entity_type, entity_id, op, actor_type, actor_id, actor_label, payload) VALUES
    (test.id('AF1'), test.id('W'), 'tasks', 'task', test.id('T1'), 'update', 'di', v_f, 'D.I. F',
     jsonb_build_object('di_person_id', test.id('F'))),
    (test.id('AF2'), test.id('W'), 'tasks', 'task', test.id('T1'), 'update', 'user', test.id('O'), 'O',
     jsonb_build_object('di_person_id', test.id('F'), 'proposed_by_label', 'D.I. F', 'proposal_id', test.id('PF'))),
    (test.id('AF3'), test.id('W'), 'tasks', 'task', test.id('T1'), 'update', 'di', v_g, 'D.I. G · asked by F',
     jsonb_build_object('di_person_id', test.id('G'), 'asked_by', jsonb_build_object('person_id', test.id('F'), 'label', 'F')));
  PERFORM public.account_erase_workspace_data(test.id('F'), false);
  v := (SELECT string_agg(coalesce(actor_label, '-') || '|' || (payload ? 'di_person_id')::text || '|'
                          || (payload ? 'proposed_by_label')::text || '|' || (payload ? 'asked_by')::text, ' ' ORDER BY id::text = test.id('AF1')::text DESC, id::text = test.id('AF2')::text DESC)
          FROM public.module_activity WHERE id IN (test.id('AF1'), test.id('AF2'), test.id('AF3')));
  PERFORM test.ok(v = '-|false|false|false O|false|false|false D.I. G|true|false|false',
    'AC20: erasure keeps the D.I. trail without their name, as actor, proposer or asker', v);

  v := test.call('G', format('SELECT public.anw_export(%L)::text', test.id('W')));
  PERFORM test.ok((v::jsonb #>> '{delegated_identities,0,cloud_trigger,host}') = 'api.anthropic.com'
              AND position('ciphertext' IN v) = 0 AND position('/v1/x' IN v) = 0,
    'export: a saved cloud trigger shows its host only, never its path or token', v);
END;
$$;
