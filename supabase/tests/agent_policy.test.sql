-- AO-S5 · Agent policy (specs/auth-onboarding.md AC19, AC21; REPLAN call 39a):
-- supabase/migrations/20261208120500_ao_s5_agent_policy.sql.
--
-- Cast: O owns Work (W) and has a shared project SB there. A is an admin of
-- Work, E a member with API keys allowed (a personal exception, not an
-- admin), F a plain member, X an outsider. E owns Personal (WP). K is E's
-- pasted key in Work (Tasks: Edit). E's app connection to C ("Claude")
-- starts in Personal (KP, Tasks: Edit); the test adds Work to it.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'E', 'F', 'X']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'Work'),
  (test.id('WP'), test.id('E'), 'Personal');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('A'), 'admin'),
  (test.id('W'), test.id('E'), 'member'),
  (test.id('W'), test.id('F'), 'member');
UPDATE public.workspace_members SET overrides = '{"ws.api_keys": true}'
WHERE user_id = test.id('E') AND workspace_id = test.id('W');
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001');
INSERT INTO auth.oauth_clients
  (id, registration_type, redirect_uris, grant_types, client_name, client_type, token_endpoint_auth_method)
VALUES (test.id('C'), 'dynamic', 'https://claude.ai/api/mcp/auth_callback', 'authorization_code,refresh_token',
        'Claude', 'public', 'none'),
       (test.id('D'), 'dynamic', 'https://claude.ai/api/mcp/auth_callback', 'authorization_code,refresh_token',
        'Claude', 'public', 'none');
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by) VALUES
  (test.id('K'), test.id('W'), 'Script', 'mdo_k', md5('db-test-ao-s5-k'), '{"tasks": "edit"}'::jsonb, test.id('E'));
INSERT INTO public.workspace_api_keys
  (id, workspace_id, name, scopes, created_by, oauth_client_id, oauth_client_domain, oauth_client_scheme, connection_id)
VALUES (test.id('KP'), test.id('WP'), 'Claude', '{"tasks": "edit"}'::jsonb, test.id('E'), test.id('C'),
        'claude.ai', 'https', test.id('CONN'));

CREATE FUNCTION test.policy() RETURNS text LANGUAGE sql AS $$
  SELECT agent_policy FROM public.workspaces WHERE id = test.id('W')
$$;
CREATE FUNCTION test.set_policy(p_who text, p_policy text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format($q$SELECT public.workspace_agent_policy_set(%L, %L)::text$q$, test.id('W'), p_policy))
$$;
-- A module scope as the connector's database checks resolve it for one key.
CREATE FUNCTION test.scope_of(p_key uuid, p_ws text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  PERFORM set_config('request.headers', json_build_object('x-moduo-key-id', p_key)::text, true);
  v := public.module_api_key_scope(test.id(p_ws), 'tasks', 'tasks');
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.headers', '{}', true);
  RETURN v;
END;
$$;
-- What the connector lists for a key (module_api_key_effective_scopes).
CREATE FUNCTION test.effective(p_key text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.module_api_key_effective_scopes(test.id(p_key))
$$;
-- A task written through E's pasted key, as the connector calls.
CREATE FUNCTION test.key_writes(p_task text) RETURNS text LANGUAGE sql AS $$
  SELECT test.as_key('K', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id(p_task), 'title', 'Agent task ' || p_task, 'bucket_id', test.id('SB'))))
$$;
-- A task read through E's pasted key.
CREATE FUNCTION test.key_reads() RETURNS text LANGUAGE sql AS $$
  SELECT test.as_key('K', format($q$SELECT * FROM public.tasks_search(%L, 'Agent task', 50)$q$, test.id('W')))
$$;
CREATE FUNCTION test.task(p_task text) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM public.tasks WHERE id = test.id(p_task))
$$;
CREATE FUNCTION test.rpc(p_who text, p_sql text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, p_sql)
$$;
CREATE FUNCTION test.sign_in(p_who text, p_client text DEFAULT 'C') RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_id text := 'auth-' || gen_random_uuid();
BEGIN
  INSERT INTO auth.oauth_authorizations
    (id, authorization_id, client_id, user_id, redirect_uri, scope, status, created_at, expires_at)
  VALUES (gen_random_uuid(), v_id, test.id(p_client), test.id(p_who), 'https://claude.ai/api/mcp/auth_callback', 'openid',
          'pending'::auth.oauth_authorization_status, now() - interval '1 hour', now() + interval '3 minutes');
  RETURN v_id;
END;
$$;
-- MCPO-5's replace under Off, undone afterwards: a new registration of Claude
-- (D) replaces E's connection, restating (or raising) Work. Answers the
-- Approve's error, or the levels D's new row in Work holds.
CREATE FUNCTION test.replace_probe(p_work_scopes jsonb, p_replace boolean DEFAULT true) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_auth text := test.sign_in('E', 'D');
  v_ws jsonb := jsonb_build_array(
    jsonb_build_object('workspace_id', test.id('WP'), 'scopes', '{"tasks": "edit"}'::jsonb),
    jsonb_build_object('workspace_id', test.id('W'), 'scopes', p_work_scopes));
  v_replace uuid[] := CASE WHEN p_replace THEN ARRAY[test.id('KP')] END;
  v text;
BEGIN
  BEGIN
    v := test.rpc('E', format($q$SELECT public.workspace_api_keys_connect_oauth_grant(%L, %L::jsonb, 90, false, %L::uuid[])::text$q$,
           v_auth, v_ws, v_replace));
    IF v NOT LIKE 'ERROR%' THEN
      SELECT coalesce((SELECT k.scopes::text FROM public.workspace_api_keys k
                        WHERE k.created_by = test.id('E') AND k.oauth_client_id = test.id('D')
                          AND k.workspace_id = test.id('W') AND k.revoked_at IS NULL), 'no row in Work')
        INTO v;
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = v;
  EXCEPTION WHEN SQLSTATE 'P0099' THEN
    v := SQLERRM;
  END;
  RETURN v;
END;
$$;

-- ── The column ────────────────────────────────────────────────────────────────
SELECT test.ok(test.policy() = 'allowed', 'a workspace allows agents by default');
SELECT test.ok(test.as_op('O', format($q$UPDATE public.workspaces SET agent_policy = 'sometimes' WHERE id = %L$q$, test.id('W')))
                 LIKE '23514 %workspaces_agent_policy_check%',
  'the CHECK refuses a word outside allowed, view_only and off');

-- ── Allowed: up to what each person can do ────────────────────────────────────
SELECT test.ok(test.key_writes('T1') = 'ok 1' AND test.task('T1'), 'Allowed: the pasted key writes a task');
SELECT test.ok(test.scope_of(test.id('K'), 'W') = 'edit' AND test.effective('K') = '{"tasks": "edit"}',
  'Allowed: the key keeps Tasks: Edit');

-- ── Who may change it (AC21) ──────────────────────────────────────────────────
SELECT test.ok(test.set_policy('F', 'off') = 'ERROR Only owners and admins can change agents in this workspace.',
  'a plain member can''t change it');
SELECT test.ok(test.set_policy('E', 'off') = 'ERROR Only owners and admins can change agents in this workspace.',
  'a member allowed API keys (not an admin) can''t change it');
SELECT test.ok(test.set_policy('X', 'off') = 'ERROR Only owners and admins can change agents in this workspace.',
  'an outsider can''t change it');
SELECT test.ok(test.as_key('K', format($q$SELECT public.workspace_agent_policy_set(%L, 'allowed')$q$, test.id('W')))
                 LIKE '42501 Only owners and admins%',
  'an API key can''t change it');
SELECT test.ok(test.policy() = 'allowed', 'nothing changed');
SELECT test.ok(test.as_user('F', format($q$UPDATE public.workspaces SET agent_policy = 'off' WHERE id = %L$q$, test.id('W'))) = 'ok 0'
               AND test.policy() = 'allowed',
  'a member can''t write the column directly either');
SELECT test.ok(test.set_policy('A', 'sometimes') = 'ERROR Agents can be allowed, view_only or off.',
  'an unknown policy is refused');

-- ── View only caps every key at View, and keeps its levels ────────────────────
SELECT test.ok(test.set_policy('A', 'view_only')::jsonb = jsonb_build_object(
                 'workspace_id', test.id('W'), 'agent_policy', 'view_only', 'previous', 'allowed'),
  'an admin sets View only, and the answer says what it was');
SELECT test.ok(test.scope_of(test.id('K'), 'W') = 'view' AND test.effective('K') = '{"tasks": "view"}',
  'View only: the key resolves at View');
SELECT test.ok(test.key_reads() = 'ok 1', 'View only: the key still reads');
SELECT test.ok(test.key_writes('T2') = 'P0001 You don''t have edit access to Tasks in this workspace.' AND NOT test.task('T2'),
  'View only: the key''s write is refused');
SELECT test.ok((SELECT scopes FROM public.workspace_api_keys WHERE id = test.id('K')) = '{"tasks": "edit"}',
  'View only doesn''t rewrite the key''s own levels');

-- No key or connection gains Edit while View only holds (AC19, server side).
SELECT test.ok(test.rpc('E', format($q$SELECT id::text FROM public.workspace_api_keys_create(%L, 'New', '{"tasks": "edit"}'::jsonb)$q$, test.id('W')))
                 = 'ERROR The owner allows View only in Work.',
  'View only: a new key asking for Edit is refused, naming the workspace');
SELECT test.ok(test.rpc('E', format($q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "edit"}'::jsonb)::text$q$,
                 test.id('CONN'), test.id('W'))) = 'ERROR The owner allows View only in Work.',
  'View only: adding Work to a connection at Edit is refused');
SELECT test.ok(test.rpc('E', format($q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "view"}'::jsonb) ->> 'added'$q$,
                 test.id('CONN'), test.id('W'))) = 'true',
  'View only: adding Work at View works');
CREATE TEMP TABLE kc AS
SELECT id FROM public.workspace_api_keys
WHERE connection_id = test.id('CONN') AND workspace_id = test.id('W') AND revoked_at IS NULL;
SELECT test.ok((SELECT count(*) FROM kc) = 1, 'the connection now has a row in Work');

-- ── The owner's list (K6) ─────────────────────────────────────────────────────
CREATE TEMP TABLE listed AS
SELECT test.rpc('O', format($q$SELECT public.workspace_agent_connections(%L)::text$q$, test.id('W')))::jsonb AS r;
SELECT test.ok(jsonb_array_length((SELECT r FROM listed)) = 1
               AND (SELECT r -> 0 ->> 'key_id' FROM listed) = (SELECT id::text FROM kc)
               AND (SELECT r -> 0 ->> 'connection_id' FROM listed) = test.id('CONN')::text
               AND (SELECT r -> 0 -> 'connected_by' FROM listed) = jsonb_build_object('id', test.id('E'), 'name', 'E')
               AND (SELECT r -> 0 ->> 'client_domain' FROM listed) = 'claude.ai'
               AND (SELECT r -> 0 -> 'scopes' FROM listed) = '{"tasks": "view"}'
               AND (SELECT r -> 0 -> 'effective' FROM listed) = '{"tasks": "view"}',
  'the owner lists Work''s connection with who connected it and its level; the pasted key isn''t listed',
  (SELECT r::text FROM listed));
SELECT test.ok(jsonb_array_length(test.rpc('A', format($q$SELECT public.workspace_agent_connections(%L)::text$q$, test.id('W')))::jsonb) = 1,
  'an admin lists it too');
SELECT test.ok(test.rpc('E', format($q$SELECT public.workspace_agent_connections(%L)::text$q$, test.id('W')))
                 = 'ERROR Only owners and admins can see the agents connected to this workspace.'
               AND test.rpc('X', format($q$SELECT public.workspace_agent_connections(%L)::text$q$, test.id('W')))
                 = 'ERROR Only owners and admins can see the agents connected to this workspace.',
  'a member or an outsider can''t list them');

-- ── Off pauses every key and connection here; nothing is deleted ──────────────
SELECT test.ok(test.set_policy('O', 'off')::jsonb ->> 'agent_policy' = 'off', 'the owner turns agents off');
SELECT test.ok(test.scope_of(test.id('K'), 'W') = 'none' AND test.effective('K') = '{"tasks": "none"}',
  'Off: the pasted key resolves at none');
SELECT test.ok(test.scope_of((SELECT id FROM kc), 'W') = 'none',
  'Off: the connection''s row in Work resolves at none');
SELECT test.ok(test.scope_of(test.id('KP'), 'WP') = 'edit',
  'Off in Work leaves the same connection''s Personal row as it was');
SELECT test.ok(test.key_writes('T3') LIKE 'P0001 You don''t have%access to Tasks in this workspace.' AND NOT test.task('T3'),
  'Off: the key''s write is refused', test.key_writes('T3'));
SELECT test.ok(test.key_reads() = 'ok 0', 'Off: the key reads nothing', test.key_reads());
SELECT test.ok((SELECT count(*) FROM public.workspace_api_keys
                 WHERE id IN (test.id('K'), (SELECT id FROM kc)) AND revoked_at IS NULL) = 2,
  'Off revokes nothing');
SELECT test.ok((SELECT array_agg(workspace_name ORDER BY workspace_name)
                  FROM public.workspace_api_keys__app_connection(test.id('E'), test.id('C'))) = ARRAY['Personal', 'Work'],
  'Off: the connector''s lookup still reaches Work, so it answers "paused", not "sign in again"');

SELECT test.ok(test.rpc('E', format($q$SELECT id::text FROM public.workspace_api_keys_create(%L, 'New', '{"tasks": "view"}'::jsonb)$q$, test.id('W')))
                 = 'ERROR The owner has turned agents off in Work.',
  'Off: a new key is refused');
SELECT test.ok(test.rpc('E', format($q$SELECT public.workspace_api_keys_connect_oauth_grant(%L, %L::jsonb)::text$q$,
                 test.sign_in('E'), jsonb_build_array(
                   jsonb_build_object('workspace_id', test.id('WP'), 'scopes', '{"tasks": "edit"}'::jsonb),
                   jsonb_build_object('workspace_id', test.id('W'), 'scopes', '{"tasks": "edit"}'::jsonb))))
                 = 'ERROR The owner has turned agents off in Work.'
               AND (SELECT scopes FROM public.workspace_api_keys WHERE id = (SELECT id FROM kc)) = '{"tasks": "view"}',
  'Off: an Approve asking for more in Work is refused, naming it, and changes nothing');
-- A reconnect restates the paused workspace at what it holds, so it stays paused, not ended.
CREATE TEMP TABLE reconnect AS
SELECT test.rpc('E', format($q$SELECT public.workspace_api_keys_connect_oauth_grant(%L, %L::jsonb)::text$q$,
         test.sign_in('E'), jsonb_build_array(
           jsonb_build_object('workspace_id', test.id('WP'), 'scopes', '{"tasks": "edit"}'::jsonb),
           jsonb_build_object('workspace_id', test.id('W'), 'scopes', '{"tasks": "view"}'::jsonb)))) AS r;
SELECT test.ok((SELECT r FROM reconnect) NOT LIKE 'ERROR%'
               AND (SELECT revoked_at IS NULL AND scopes = '{"tasks": "view"}' FROM public.workspace_api_keys WHERE id = (SELECT id FROM kc)),
  'Off: a reconnect that restates Work at its level keeps Work''s row (paused, not ended)', (SELECT r FROM reconnect));
SELECT test.ok(test.rpc('E', format($q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "view"}'::jsonb) ->> 'added'$q$,
                 test.id('CONN'), test.id('W'))) = 'false'
               AND test.rpc('E', format($q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "edit"}'::jsonb)::text$q$,
                 test.id('CONN'), test.id('W'))) = 'ERROR The owner has turned agents off in Work.',
  'Off: Settings keeps the paused connection''s level, and can''t raise it');
SELECT test.ok(test.replace_probe('{"tasks": "view"}') = '{"tasks": "view"}',
  'Off: a reconnect through a new registration (MCPO-5 replace) restating Work keeps Work, paused',
  test.replace_probe('{"tasks": "view"}'));
SELECT test.ok(test.replace_probe('{"tasks": "edit"}') = 'ERROR The owner has turned agents off in Work.',
  'Off: the same reconnect asking for more in Work is refused');
SELECT test.ok(test.replace_probe('{"tasks": "view"}', false) = 'ERROR The owner has turned agents off in Work.',
  'Off: a new registration that replaces nothing can''t restate Work: only the replaced connection''s levels count');
SELECT test.ok(test.as_op('O', format($q$UPDATE public.workspace_api_keys SET scopes = '{"tasks": "edit"}' WHERE id = %L$q$, (SELECT id FROM kc)))
                 = '42501 The owner has turned agents off in Work.',
  'Off: no write path raises a row''s level (the guard is on the table)');
CREATE TEMP TABLE lowered AS
SELECT test.rpc('E', format($q$SELECT public.workspace_api_keys_set_scopes(%L, '{"tasks": "none"}'::jsonb)::text$q$, test.id('K'))) AS r;
SELECT test.ok((SELECT r FROM lowered) NOT LIKE 'ERROR%'
               AND (SELECT scopes FROM public.workspace_api_keys WHERE id = test.id('K')) = '{"tasks": "none"}',
  'Off: a paused key can still be lowered', (SELECT r FROM lowered));

-- ── Allowed again: everything comes back as it was ────────────────────────────
SELECT test.ok(test.set_policy('A', 'allowed')::jsonb ->> 'previous' = 'off', 'an admin allows agents again');
UPDATE public.workspace_api_keys SET scopes = '{"tasks": "edit"}' WHERE id = test.id('K');
SELECT test.ok(test.scope_of(test.id('K'), 'W') = 'edit' AND test.key_writes('T4') = 'ok 1' AND test.task('T4'),
  'Allowed again: the key writes as before');
SELECT test.ok(test.scope_of((SELECT id FROM kc), 'W') = 'view',
  'Allowed again: the connection is back at the level it was given');

-- ── Remove one connection from Work (K6) ──────────────────────────────────────
SELECT test.ok(test.rpc('E', format($q$SELECT public.workspace_agent_connection_remove(%L, %L)::text$q$, test.id('W'), (SELECT id FROM kc)))
                 = 'ERROR Only owners and admins can remove agents from this workspace.'
               AND test.rpc('F', format($q$SELECT public.workspace_agent_connection_remove(%L, %L)::text$q$, test.id('W'), (SELECT id FROM kc)))
                 = 'ERROR Only owners and admins can remove agents from this workspace.',
  'a member can''t remove a connection');
SELECT test.ok(test.rpc('A', format($q$SELECT public.workspace_agent_connection_remove(%L, %L)::text$q$, test.id('W'), test.id('K')))
                 = 'ERROR That connection isn''t in this workspace.'
               AND test.rpc('A', format($q$SELECT public.workspace_agent_connection_remove(%L, %L)::text$q$, test.id('W'), test.id('KP')))
                 = 'ERROR That connection isn''t in this workspace.',
  'Remove takes only a connection in this workspace (not a pasted key, not another workspace''s row)');
CREATE TEMP TABLE removed AS
SELECT test.rpc('A', format($q$SELECT public.workspace_agent_connection_remove(%L, %L)::text$q$, test.id('W'), (SELECT id FROM kc)))::jsonb AS r;
SELECT test.ok((SELECT r ->> 'remaining' FROM removed) = '1'
               AND (SELECT r ->> 'connection_id' FROM removed) = test.id('CONN')::text,
  'an admin removes it; one workspace of the connection remains', (SELECT r::text FROM removed));
SELECT test.ok((SELECT revoked_at IS NOT NULL FROM public.workspace_api_keys WHERE id = (SELECT id FROM kc))
               AND (SELECT revoked_at IS NULL FROM public.workspace_api_keys WHERE id = test.id('KP'))
               AND (SELECT array_agg(workspace_name) FROM public.workspace_api_keys__app_connection(test.id('E'), test.id('C')))
                   = ARRAY['Personal'],
  'only Work''s row ends: the connector reaches Personal alone');
SELECT test.ok(jsonb_array_length(test.rpc('O', format($q$SELECT public.workspace_agent_connections(%L)::text$q$, test.id('W')))::jsonb) = 0,
  'the list is empty again');

SELECT test.ok(test.rpc('A', format($q$SELECT public.workspace_agent_connection_remove(%L, %L)::text$q$, test.id('W'), (SELECT id FROM kc)))
                 = 'ERROR That connection isn''t in this workspace.',
  'removing it again answers that it isn''t there');

-- ── module_api_key_scope is patched, not replaced ─────────────────────────────
SELECT test.ok(position('AO-S5: the workspace''s agent policy' IN pg_get_functiondef('public.module_api_key_scope(uuid, text, text)'::regprocedure)) > 0
               AND position('ANW-4: the D.I.''s mandate is the third cap' IN pg_get_functiondef('public.module_api_key_scope(uuid, text, text)'::regprocedure)) > 0,
  'the live module_api_key_scope keeps ANW-4''s mandate cap and has the policy cap');

-- ── Grants ────────────────────────────────────────────────────────────────────
SELECT test.ok(NOT has_function_privilege('anon', 'public.workspace_agent_policy_set(uuid, text)', 'EXECUTE')
               AND NOT has_function_privilege('anon', 'public.workspace_agent_connections(uuid)', 'EXECUTE')
               AND NOT has_function_privilege('anon', 'public.workspace_agent_connection_remove(uuid, uuid)', 'EXECUTE')
               AND has_function_privilege('authenticated', 'public.workspace_agent_policy_set(uuid, text)', 'EXECUTE'),
  'signed-in people call the three controls; anon none');
SELECT test.ok(NOT has_function_privilege('authenticated', 'public.workspace_agent_policy__can_set(uuid)', 'EXECUTE')
               AND NOT has_function_privilege('authenticated', 'public.workspace_agent_policy__cap(text)', 'EXECUTE')
               AND NOT has_function_privilege('authenticated', 'public.module_api_key_scope(uuid, text, text)', 'EXECUTE')
               AND NOT has_function_privilege('authenticated', 'public.module_api_key_effective_scopes(uuid)', 'EXECUTE')
               AND NOT has_function_privilege('authenticated', 'private.workspace_api_keys__agent_policy_guard()', 'EXECUTE')
               AND has_function_privilege('service_role', 'public.workspace_agent_policy__can_set(uuid)', 'EXECUTE'),
  'the helpers and resolvers stay off client roles');
