-- ANW-4 (specs/anw-v1.md decision 8, AC5): the mandate caps a bound key.
-- AC5: a D.I.'s effective access in each module is the lowest of its person's
-- access, its mandate and its key's scope; Watch reads only; Pencil can't
-- write directly (proposals are ANW-8); Act applies writes. A paused or
-- revoked D.I. stops its keys.
--
-- Cast: O owns W (Duo, ANW on). M is an admin (edit everywhere), V a viewer
-- (view everywhere). Each has a key with Edit on every module bound to their
-- D.I. (V can't make keys, so hers is inserted). KP is M's unbound key.
-- Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'V']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Vera Vance' WHERE id = test.id('V');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'ANW mandate');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('V'), 'viewer')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_mandate.test.sql')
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

CREATE FUNCTION test.di(p_who text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.delegated_identities
   WHERE workspace_id = test.id('W') AND principal_id = test.id(p_who) AND state <> 'revoked'
$$;

CREATE FUNCTION test.make_key(p_who text, p_name text, p_di uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  v := test.value_as(p_who, format(
    $q$SELECT (public.workspace_api_keys_create(%L, %L, '{"tasks": "edit", "notes": "edit", "calendar": "edit", "contacts": "edit", "chat": "edit", "email": "edit", "links": "edit"}'::jsonb, NULL, %L)).id::text$q$,
    test.id('W'), p_name, p_di));
  IF v ~ '^[0-9a-f-]{36}$' THEN
    INSERT INTO test.ids VALUES (p_name, v::uuid) ON CONFLICT (name) DO UPDATE SET id = EXCLUDED.id;
    RETURN 'ok';
  END IF;
  RETURN v;
END;
$$;

-- The key's effective scopes as the connector reads them (service role).
CREATE FUNCTION test.scopes(p_key text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.module_api_key_effective_scopes(test.ref(p_key))
$$;

-- The scope the write triggers see for one module under a key's call.
CREATE FUNCTION test.scope(p_key text, p_module text) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format($q$SELECT public.module_api_key_scope(%L, %L, public.perm_scope_lane(%L))$q$,
    test.id('W'), p_module, p_module))
$$;

CREATE FUNCTION test.new_task(p_key text, p_title text) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb) #>> '{task,id}'$q$,
    test.id('W'), jsonb_build_object('title', p_title, 'bucket_id', test.id('SB'))))
$$;

CREATE FUNCTION test.new_contact(p_key text, p_name text) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format($q$SELECT (public.contacts_op_create(p_workspace_id => %L, p_name => %L)).id::text$q$,
    test.id('W'), p_name))
$$;

CREATE FUNCTION test.new_event(p_key text, p_title text) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format($q$SELECT (public.calendar_op_event_create(p_workspace_id => %L, p_title => %L,
    p_starts_at => '2030-03-05 09:00+00', p_ends_at => '2030-03-05 10:00+00')).id::text$q$, test.id('W'), p_title))
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('M', format($q$SELECT public.anw_op_di_create(%L,
    '{"tasks": "act", "calendar": "pencil", "notes": "act", "contacts": "watch", "chat": "act"}'::jsonb)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I. (Act Tasks, Pencil Calendar, Watch Contacts)', v);
  v := test.as_user('V', format($q$SELECT public.anw_op_di_create(%L,
    '{"tasks": "act", "calendar": "act", "notes": "act", "contacts": "act", "chat": "act"}'::jsonb)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: V has a D.I. with Act everywhere', v);
  PERFORM test.ok(test.make_key('M', 'KM', test.di('M')) = 'ok', 'setup: M binds KM to his D.I.');
  PERFORM test.ok(test.make_key('M', 'KP', NULL) = 'ok', 'setup: M has an unbound key KP');
  INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by, di_id) VALUES
    (test.id('KV'), test.id('W'), 'V agent', 'mdo_kv', md5('db-test-anw4-kv'),
     '{"tasks": "edit", "notes": "edit", "calendar": "edit", "contacts": "edit", "chat": "edit", "email": "edit", "links": "edit"}'::jsonb,
     test.id('V'), test.di('V'));
  INSERT INTO test.ids VALUES ('KV', test.id('KV'));
END $$;

-- ── effective scope is the lowest of role, mandate and key ──────────────────
DO $$
DECLARE
  s jsonb;
BEGIN
  s := test.scopes('KM');
  PERFORM test.ok(s ->> 'tasks' = 'edit', 'Act on Tasks keeps the key''s Edit', s::text);
  PERFORM test.ok(s ->> 'calendar' = 'view', 'Pencil on Calendar reads only (writes go to proposals)', s::text);
  PERFORM test.ok(s ->> 'contacts' = 'view', 'Watch on Contacts reads only', s::text);
  PERFORM test.ok(s ->> 'chat' = 'edit' AND s ->> 'notes' = 'edit', 'Act on Chat and Notes keeps Edit', s::text);
  PERFORM test.ok(s ->> 'email' = 'view', 'Email has no mandate and stays read-only for a D.I.', s::text);
  PERFORM test.ok(s ->> 'links' = 'view', 'Links follow the lowest mandate (here Watch)', s::text);

  s := test.scopes('KP');
  PERFORM test.ok(s ->> 'calendar' = 'edit' AND s ->> 'notes' = 'edit' AND s ->> 'links' = 'edit',
    'an unbound key is capped by its person only', s::text);

  s := test.scopes('KV');
  PERFORM test.ok(s ->> 'tasks' = 'view' AND s ->> 'notes' = 'view' AND s ->> 'calendar' = 'view',
    'Act never lifts a D.I. above its person (a viewer reads only)', s::text);
  PERFORM test.ok(s ->> 'links' = 'view', 'links stay within the person too', s::text);

  -- The key's own scope is the third cap.
  PERFORM test.value_as('M', format($q$SELECT public.workspace_api_keys_set_scopes(%L, '{"tasks": "view"}'::jsonb)$q$,
    test.ref('KM')));
  s := test.scopes('KM');
  PERFORM test.ok(s ->> 'tasks' = 'view', 'Act with a View key reads only', s::text);
  PERFORM test.value_as('M', format($q$SELECT public.workspace_api_keys_set_scopes(%L, '{"tasks": "edit"}'::jsonb)$q$,
    test.ref('KM')));
  PERFORM test.ok(test.scopes('KM') ->> 'tasks' = 'edit', 'and Edit again once widened');
END $$;

-- ── The write triggers see the same cap ─────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  PERFORM test.ok(test.scope('KM', 'tasks') = 'edit', 'module_api_key_scope: Act on Tasks is Edit', test.scope('KM', 'tasks'));
  PERFORM test.ok(test.scope('KM', 'calendar') = 'view', 'module_api_key_scope: Pencil on Calendar is View',
    test.scope('KM', 'calendar'));
  PERFORM test.ok(test.scope('KM', 'contacts') = 'view', 'module_api_key_scope: Watch on Contacts is View',
    test.scope('KM', 'contacts'));
  PERFORM test.ok(test.scope('KP', 'contacts') = 'edit', 'an unbound key''s write scope is unchanged',
    test.scope('KP', 'contacts'));

  v := test.new_task('KM', 'Act writes');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'Act applies writes: the D.I. creates a task', v);
  v := test.new_contact('KM', 'Watch Writes');
  PERFORM test.ok(v !~ '^[0-9a-f-]{36}$' AND NOT EXISTS (
      SELECT 1 FROM public.contacts WHERE workspace_id = test.id('W') AND name = 'Watch Writes'),
    'Watch reads only: a contact write is refused', v);
  v := test.new_event('KM', 'Pencil writes');
  PERFORM test.ok(v !~ '^[0-9a-f-]{36}$' AND NOT EXISTS (
      SELECT 1 FROM public.calendar_events WHERE workspace_id = test.id('W') AND title = 'Pencil writes'),
    'Pencil can''t write directly: a calendar write is refused', v);
  v := test.new_contact('KP', 'Unbound Writes');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'the person''s unbound key still writes contacts', v);
  v := test.new_task('KV', 'Viewer writes');
  PERFORM test.ok(v !~ '^[0-9a-f-]{36}$', 'Act under a viewer still can''t write', v);
END $$;

-- ── Paused and revoked D.I.s stop their keys ────────────────────────────────
DO $$
DECLARE
  v text;
  s jsonb;
BEGIN
  v := test.as_user('M', format('SELECT public.anw_op_di_pause(%L)', test.di('M')));
  PERFORM test.ok(v LIKE 'ok %', 'M pauses his D.I.', v);
  s := test.scopes('KM');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM jsonb_each_text(s) e WHERE e.value <> 'none'),
    'a paused D.I.''s key has no access anywhere', s::text);
  PERFORM test.ok(test.scope('KM', 'tasks') = 'none', 'and the write triggers see none');
  v := test.new_task('KM', 'Paused writes');
  PERFORM test.ok(v !~ '^[0-9a-f-]{36}$', 'a paused D.I. can''t write', v);
  PERFORM test.ok(test.scopes('KP') ->> 'tasks' = 'edit', 'M''s unbound key is untouched');

  v := test.as_user('M', format('SELECT public.anw_op_di_resume(%L)', test.di('M')));
  PERFORM test.ok(test.scopes('KM') ->> 'tasks' = 'edit', 'resuming gives the key its mandate back', v);

  -- ANW off: the binding is dormant (perm_di_id), so the mandate stops capping,
  -- but a paused D.I. still stops its keys.
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw';
  PERFORM test.ok(test.scopes('KM') ->> 'contacts' = 'edit', 'with ANW off a bound key acts as its person');
  UPDATE public.delegated_identities SET state = 'paused' WHERE id = test.di('M');
  PERFORM test.ok(test.scopes('KM') ->> 'tasks' = 'none', 'a paused D.I. stops its keys even with ANW off');
  UPDATE public.delegated_identities SET state = 'active' WHERE id = test.di('M');
  INSERT INTO public.workspace_features (workspace_id, feature, note)
    VALUES (test.id('W'), 'anw', 'anw_mandate.test.sql');

  v := test.as_user('M', format('SELECT public.anw_op_di_revoke(%L)', test.di('M')));
  PERFORM test.ok(v LIKE 'ok %', 'M revokes his D.I.', v);
  s := test.scopes('KM');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM jsonb_each_text(s) e WHERE e.value <> 'none'),
    'a revoked D.I.''s key has no access anywhere', s::text);
  v := test.new_task('KM', 'Revoked writes');
  PERFORM test.ok(v !~ '^[0-9a-f-]{36}$', 'a revoked D.I. can''t write', v);
END $$;

-- ── anw_key_di: what the connector loads into KeyContext.di ─────────────────
DO $$
DECLARE
  d jsonb;
BEGIN
  d := public.anw_key_di(test.ref('KV'));
  PERFORM test.ok(d ->> 'id' = test.di('V')::text AND d ->> 'name' = 'Vera''s agent' AND d ->> 'person' = 'Vera'
                  AND d ->> 'state' = 'active' AND d -> 'mandate' ->> 'tasks' = 'act',
    'a bound key''s D.I.: id, name, person, state and mandate', d::text);
  d := public.anw_key_di(test.ref('KM'));
  PERFORM test.ok(d ->> 'state' = 'revoked' AND d ->> 'name' = 'Mike''s agent',
    'a revoked D.I. is still named, so the connector can refuse it by name', d::text);
  PERFORM test.ok(public.anw_key_di(test.ref('KP')) IS NULL, 'an unbound key has none');
  PERFORM test.ok(
    NOT has_function_privilege('authenticated', 'public.anw_key_di(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw_key_di(uuid)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.anw_key_di(uuid)', 'EXECUTE'),
    'anw_key_di is the service role''s');
END $$;
