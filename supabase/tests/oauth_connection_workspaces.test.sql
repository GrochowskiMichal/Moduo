-- AO-S4 · One grant, several workspaces (specs/auth-onboarding.md AC20, AC24;
-- REPLAN calls 37, 38b, 41b): supabase/migrations/20261208100300_ao_s4_connection_workspaces.sql.
--
-- Cast: E owns Personal (WP) and is a member of Work (WW) and Client (WC),
-- with API keys allowed in Work; in Client E has no API keys. O owns Work and
-- Client. F is a member of Work without API keys. C is "Claude", D another
-- registration of Claude (same name and domain), H "Helper".

SELECT test.person(n) FROM unnest(ARRAY['E', 'O', 'F']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('WP'), test.id('E'), 'Personal'),
  (test.id('WW'), test.id('O'), 'Work'),
  (test.id('WC'), test.id('O'), 'Client'),
  (test.id('WL'), test.id('O'), 'Later');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('WW'), test.id('E'), 'member'),
  (test.id('WC'), test.id('E'), 'member'),
  (test.id('WW'), test.id('F'), 'member');
UPDATE public.workspace_members SET overrides = '{"ws.api_keys": true}'
WHERE user_id = test.id('E') AND workspace_id = test.id('WW');
INSERT INTO auth.oauth_clients
  (id, registration_type, redirect_uris, grant_types, client_name, client_type, token_endpoint_auth_method)
VALUES
  (test.id('C'), 'dynamic', 'https://claude.ai/api/mcp/auth_callback', 'authorization_code,refresh_token',
   'Claude', 'public', 'none'),
  (test.id('D'), 'dynamic', 'https://claude.ai/api/mcp/auth_callback', 'authorization_code,refresh_token',
   'Claude', 'public', 'none'),
  (test.id('H'), 'dynamic', 'https://h.example.net/cb', 'authorization_code,refresh_token',
   'Helper', 'public', 'none');

CREATE FUNCTION test.sign_in(p_who text, p_client text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_id text := 'auth-' || gen_random_uuid();
BEGIN
  INSERT INTO auth.oauth_authorizations
    (id, authorization_id, client_id, user_id, redirect_uri, scope, status, created_at, expires_at)
  SELECT gen_random_uuid(), v_id, c.id, test.id(p_who), split_part(c.redirect_uris, ',', 1), 'openid',
         'pending'::auth.oauth_authorization_status, now() - interval '1 hour', now() + interval '3 minutes'
  FROM auth.oauth_clients c WHERE c.id = test.id(p_client);
  RETURN v_id;
END;
$$;
-- [{workspace name, scopes}] → the Approve's p_workspaces.
CREATE FUNCTION test.pick(VARIADIC p_pairs text[]) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_agg(jsonb_build_object('workspace_id', test.id(p_pairs[i]), 'scopes', p_pairs[i + 1]::jsonb))
  FROM generate_series(1, cardinality(p_pairs), 2) i
$$;
-- The consent screen's Approve for several workspaces, as the person.
CREATE FUNCTION test.grant(p_who text, p_client text, p_ws jsonb, p_days integer DEFAULT 90,
                           p_private boolean DEFAULT false, p_replace uuid[] DEFAULT NULL) RETURNS text
LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT public.workspace_api_keys_connect_oauth_grant(%L, %L::jsonb, %s, %L, %L::uuid[])::text$q$,
    test.sign_in(p_who, p_client), p_ws, coalesce(p_days::text, 'NULL'), p_private, p_replace))
$$;
CREATE FUNCTION test.rpc(p_who text, p_sql text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, p_sql)
$$;
-- The person's live rows for an app.
CREATE FUNCTION test.rows(p_who text, p_client text) RETURNS SETOF public.workspace_api_keys LANGUAGE sql AS $$
  SELECT * FROM public.workspace_api_keys
  WHERE created_by = test.id(p_who) AND oauth_client_id = test.id(p_client) AND revoked_at IS NULL
$$;
CREATE FUNCTION test.row_in(p_who text, p_client text, p_ws text) RETURNS public.workspace_api_keys LANGUAGE sql AS $$
  SELECT * FROM test.rows(p_who, p_client) WHERE workspace_id = test.id(p_ws)
$$;
-- What the connector reaches for the person's app token (service role).
CREATE FUNCTION test.reach(p_who text, p_client text) RETURNS text[] LANGUAGE sql AS $$
  SELECT coalesce(array_agg(workspace_name ORDER BY workspace_name), '{}')
  FROM public.workspace_api_keys__app_connection(test.id(p_who), test.id(p_client))
$$;
-- A module scope as the connector resolves it for one key in one workspace.
CREATE FUNCTION test.scope_via(p_key uuid, p_ws text, p_module text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  PERFORM set_config('request.headers', json_build_object('x-moduo-key-id', p_key)::text, true);
  v := public.module_api_key_scope(test.id(p_ws), p_module, p_module);
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.headers', '{}', true);
  RETURN v;
END;
$$;
CREATE FUNCTION test.bell(p_who text, p_ws text) RETURNS integer LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT count(*)::text FROM public.notifications_list(%L, 200) WHERE op = 'api_keys.connected'$q$,
    test.id(p_ws)))::integer
$$;

-- ── One Allow, one connection across the ticked workspaces (AC20) ─────────────
CREATE TEMP TABLE first_grant AS
SELECT test.grant('E', 'C', test.pick('WP', '{"tasks": "edit", "notes": "view"}', 'WW', '{"tasks": "view"}'))::jsonb AS r;
SELECT test.ok((SELECT r ->> 'created' FROM first_grant) = 'true'
               AND jsonb_array_length((SELECT r -> 'workspaces' FROM first_grant)) = 2,
  'approving Personal and Work answers one new connection with two workspaces',
  (SELECT r::text FROM first_grant));
SELECT test.ok((SELECT count(*) FROM test.rows('E', 'C')) = 2
               AND (SELECT count(DISTINCT connection_id) FROM test.rows('E', 'C')) = 1
               AND (SELECT connection_id::text FROM test.rows('E', 'C') LIMIT 1) = (SELECT r ->> 'connection_id' FROM first_grant),
  'it is one connection: two scoped rows sharing one connection_id');
SELECT test.ok((test.row_in('E', 'C', 'WP')).scopes = '{"tasks": "edit", "notes": "view"}'::jsonb
               AND (test.row_in('E', 'C', 'WW')).scopes = '{"tasks": "view"}'::jsonb,
  'each workspace keeps its own levels');
SELECT test.ok((SELECT count(DISTINCT name) = 1 AND min(name) = 'Claude'
                       AND count(DISTINCT expires_at) = 1
                       AND min(expires_at) BETWEEN now() + interval '89 days' AND now() + interval '91 days'
                       AND bool_and(NOT include_private_chat)
                FROM test.rows('E', 'C')),
  'name, expiry (90 days) and private channels (off) are the connection''s');
SELECT test.ok(test.bell('E', 'WP') = 1 AND test.bell('E', 'WW') = 1,
  'each newly reached workspace rings its person''s bell once');

-- The connector's lookup: the two, and "not connected" for any other.
SELECT test.ok(test.reach('E', 'C') = ARRAY['Personal', 'Work'],
  'the connector reaches Personal and Work');
SELECT test.ok(NOT ('Client' = ANY (test.reach('E', 'C'))),
  'a third workspace E belongs to is not connected');
SELECT test.ok(test.scope_via((test.row_in('E', 'C', 'WP')).id, 'WP', 'tasks') = 'edit'
               AND test.scope_via((test.row_in('E', 'C', 'WW')).id, 'WW', 'tasks') = 'view'
               AND test.scope_via((test.row_in('E', 'C', 'WP')).id, 'WW', 'tasks') = 'none'
               AND test.scope_via((test.row_in('E', 'C', 'WW')).id, 'WC', 'tasks') = 'none',
  'each row acts only in its own workspace, at its own level');

-- ── Every workspace is checked; one refusal refuses the whole Allow ───────────
SELECT test.ok(test.grant('E', 'H', test.pick('WP', '{"tasks": "view"}', 'WC', '{"tasks": "view"}'))
                 = 'ERROR Your role doesn''t include API keys in Client. Ask the workspace owner.'
               AND NOT EXISTS (SELECT 1 FROM test.rows('E', 'H')),
  'a workspace without API keys refuses the whole Approve, naming it, and creates nothing');
SELECT test.ok(test.grant('F', 'H', test.pick('WP', '{"tasks": "view"}', 'WW', '{"tasks": "view"}'))
                 = 'ERROR Your role doesn''t include API keys in one of these workspaces. Ask the workspace owner.',
  'a workspace the person isn''t in is refused without its name');
SELECT test.ok(test.grant('E', 'H', test.pick('WP', '{"tasks": "view"}', 'WP', '{"notes": "view"}'))
                 = 'ERROR A workspace is listed twice.'
               AND test.grant('E', 'H', '[]') = 'ERROR Pick at least one workspace.'
               AND test.grant('E', 'H', '[{"scopes": {}}]') = 'ERROR Each workspace needs its workspace_id.',
  'an empty, duplicated or id-less list is refused');
SELECT test.ok(test.grant('E', 'H', test.pick('WP', '{"bogus": "view"}')) LIKE 'ERROR Unknown module%',
  'levels are checked per workspace');

-- ── 38b: the grant never grows by itself ──────────────────────────────────────
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('WL'), test.id('E'), 'member');
SELECT test.ok(test.reach('E', 'C') = ARRAY['Personal', 'Work'],
  'a workspace joined after the Allow is not reached');

-- ── A reconnect replaces the set; rows in kept workspaces are updated in place ─
CREATE TEMP TABLE before_reconnect AS
SELECT (test.row_in('E', 'C', 'WW')).id AS ww, (test.row_in('E', 'C', 'WP')).id AS wp,
       (test.row_in('E', 'C', 'WW')).connection_id AS conn;
CREATE TEMP TABLE second_grant AS
SELECT test.grant('E', 'C', test.pick('WW', '{"tasks": "edit"}'), 30, true)::jsonb AS r;
SELECT test.ok((SELECT r ->> 'created' FROM second_grant) = 'false'
               AND (test.row_in('E', 'C', 'WW')).id = (SELECT ww FROM before_reconnect)
               AND (test.row_in('E', 'C', 'WW')).connection_id = (SELECT conn FROM before_reconnect)
               AND (test.row_in('E', 'C', 'WW')).scopes = '{"tasks": "edit"}'::jsonb,
  'reapproving keeps Work''s row and connection, with the new level');
SELECT test.ok((test.row_in('E', 'C', 'WP')).id IS NULL
               AND (SELECT r -> 'removed' -> 0 ->> 'workspace_id' FROM second_grant) = test.id('WP')::text
               AND test.reach('E', 'C') = ARRAY['Work'],
  'a workspace left out of the Allow ends');
SELECT test.ok((test.row_in('E', 'C', 'WW')).expires_at BETWEEN now() + interval '29 days' AND now() + interval '31 days'
               AND (test.row_in('E', 'C', 'WW')).include_private_chat,
  'the Allow''s expiry and private channels apply');
SELECT test.ok(test.bell('E', 'WW') = 1, 'a reconnect rings nothing');

-- ── Settings → Connected apps: add a workspace, change its level (AC24) ───────
SELECT test.ok(test.rpc('E', format(
                 $q$SELECT (public.workspace_api_keys_connection_set_workspace(%L, %L, '{"notes": "edit"}'::jsonb) ->> 'added')$q$,
                 (SELECT conn FROM before_reconnect), test.id('WP'))) = 'true',
  'E adds Personal back to the connection');
SELECT test.ok((test.row_in('E', 'C', 'WP')).connection_id = (SELECT conn FROM before_reconnect)
               AND (test.row_in('E', 'C', 'WP')).scopes = '{"notes": "edit"}'::jsonb
               AND (test.row_in('E', 'C', 'WP')).expires_at = (test.row_in('E', 'C', 'WW')).expires_at
               AND (test.row_in('E', 'C', 'WP')).include_private_chat
               AND (test.row_in('E', 'C', 'WP')).name = 'Claude'
               AND test.reach('E', 'C') = ARRAY['Personal', 'Work'],
  'the added workspace takes the connection''s name, expiry and private channels, and the connector reaches it');
SELECT test.ok(test.bell('E', 'WP') = 2, 'adding a workspace rings its bell');
SELECT test.ok(test.rpc('E', format(
                 $q$SELECT (public.workspace_api_keys_connection_set_workspace(%L, %L, '{"notes": "view", "tasks": "view"}'::jsonb) ->> 'added')$q$,
                 (SELECT conn FROM before_reconnect), test.id('WP'))) = 'false'
               AND (test.row_in('E', 'C', 'WP')).scopes = '{"notes": "view", "tasks": "view"}'::jsonb
               AND (SELECT count(*) FROM test.rows('E', 'C') WHERE workspace_id = test.id('WP')) = 1,
  'setting a workspace already in the connection changes its levels in place');
SELECT test.ok(test.rpc('E', format(
                 $q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "view"}'::jsonb)::text$q$,
                 (SELECT conn FROM before_reconnect), test.id('WC'))) LIKE 'ERROR Your role doesn''t include API keys in this workspace%',
  'a workspace where E has no API keys can''t be added');
SELECT test.ok(test.rpc('F', format(
                 $q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "view"}'::jsonb)::text$q$,
                 (SELECT conn FROM before_reconnect), test.id('WW'))) = 'ERROR Connection not found.'
               AND test.rpc('O', format(
                 $q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "view"}'::jsonb)::text$q$,
                 (SELECT conn FROM before_reconnect), test.id('WC'))) = 'ERROR Connection not found.',
  'nobody else can add to E''s connection');

-- Connection-wide settings follow every row.
SELECT test.rpc('E', format($q$SELECT public.workspace_api_keys_set_private_chat(%L, false)::text$q$,
                (test.row_in('E', 'C', 'WW')).id));
SELECT test.ok((SELECT bool_and(NOT include_private_chat) FROM test.rows('E', 'C')),
  'switching private channels off on one row switches the connection off');
SELECT test.rpc('E', format($q$SELECT public.workspace_api_keys_rename(%L, 'Claude (laptop)')$q$,
                (test.row_in('E', 'C', 'WW')).id));
SELECT test.ok((SELECT bool_and(name = 'Claude (laptop)') FROM test.rows('E', 'C')),
  'renaming one row renames the connection');
-- Switching them on reaches only workspaces where E still manages keys.
UPDATE public.workspace_members SET overrides = '{}' WHERE user_id = test.id('E') AND workspace_id = test.id('WW');
SELECT test.rpc('E', format($q$SELECT public.workspace_api_keys_set_private_chat(%L, true)::text$q$,
                (test.row_in('E', 'C', 'WP')).id));
SELECT test.ok((test.row_in('E', 'C', 'WP')).include_private_chat AND NOT (test.row_in('E', 'C', 'WW')).include_private_chat,
  'switching private channels on skips a workspace where E no longer manages keys');
UPDATE public.workspace_members SET overrides = '{"ws.api_keys": true}' WHERE user_id = test.id('E') AND workspace_id = test.id('WW');
SELECT test.rpc('E', format($q$SELECT public.workspace_api_keys_set_private_chat(%L, false)::text$q$,
                (test.row_in('E', 'C', 'WP')).id));

-- What Settings reads.
SELECT test.ok((SELECT jsonb_array_length(v::jsonb) = 1
                       AND v::jsonb -> 0 ->> 'connection_id' = (SELECT conn FROM before_reconnect)::text
                       AND jsonb_array_length(v::jsonb -> 0 -> 'workspaces') = 2
                       AND v::jsonb -> 0 -> 'workspaces' -> 0 ->> 'workspace_name' = 'Personal'
                FROM test.rpc('E', 'SELECT public.workspace_api_keys_my_connections()::text') v)
               AND test.rpc('F', 'SELECT public.workspace_api_keys_my_connections()::text') = '[]',
  'E reads one connection with its two workspaces; F reads none');
SELECT test.ok((SELECT r -> 'connection' ->> 'connection_id' = (SELECT conn FROM before_reconnect)::text
                       AND jsonb_array_length(r -> 'connection' -> 'workspaces') = 2
                FROM (SELECT test.rpc('E', format($q$SELECT public.workspace_api_keys_oauth_request(%L)::text$q$,
                                                   test.sign_in('E', 'C')))::jsonb AS r) x),
  'the consent screen''s read lists every workspace of the connection for the reconnect');

-- ── Remove one workspace, then disconnect ─────────────────────────────────────
-- Membership ends: the connector stops reaching that workspace at once.
DELETE FROM public.workspace_members WHERE workspace_id = test.id('WW') AND user_id = test.id('E');
SELECT test.ok(test.reach('E', 'C') = ARRAY['Personal'], 'a workspace E left is no longer reached');
INSERT INTO public.workspace_members (workspace_id, user_id, role, overrides)
VALUES (test.id('WW'), test.id('E'), 'member', '{"ws.api_keys": true}');
SELECT test.ok(test.rpc('F', format($q$SELECT public.workspace_api_keys_connection_remove(%L, %L)::text$q$,
                 (SELECT conn FROM before_reconnect), test.id('WW'))) = 'ERROR This connection doesn''t reach that workspace.'
               AND (test.row_in('E', 'C', 'WW')).id IS NOT NULL,
  'nobody else can remove a workspace from E''s connection');
SELECT test.ok(test.rpc('E', format($q$SELECT (public.workspace_api_keys_connection_remove(%L, %L) ->> 'remaining')$q$,
                 (SELECT conn FROM before_reconnect), test.id('WW'))) = '1'
               AND (test.row_in('E', 'C', 'WW')).id IS NULL
               AND test.reach('E', 'C') = ARRAY['Personal'],
  'E removes Work; Personal stays');
SELECT test.ok(test.rpc('E', format($q$SELECT public.workspace_api_keys_disconnect(%L)::text$q$,
                 (SELECT conn FROM before_reconnect))) = '1'
               AND NOT EXISTS (SELECT 1 FROM test.rows('E', 'C'))
               AND test.reach('E', 'C') = '{}',
  'disconnecting ends the connection everywhere');
SELECT test.ok(test.rpc('E', format(
                 $q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "view"}'::jsonb)::text$q$,
                 (SELECT conn FROM before_reconnect), test.id('WP'))) = 'ERROR Connection not found.',
  'an ended connection takes no workspace');

-- ── Expiry ends every workspace; adding to an expired connection is refused ───
SELECT test.grant('E', 'C', test.pick('WP', '{"tasks": "view"}', 'WW', '{"tasks": "view"}'));
UPDATE public.workspace_api_keys SET created_at = now() - interval '2 days', expires_at = now() - interval '1 minute'
WHERE created_by = test.id('E') AND oauth_client_id = test.id('C') AND revoked_at IS NULL;
SELECT test.ok(test.reach('E', 'C') = '{}', 'an expired connection reaches nothing (the app signs in again)');
SELECT test.ok(test.rpc('E', format(
                 $q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "view"}'::jsonb)::text$q$,
                 (test.row_in('E', 'C', 'WP')).connection_id, test.id('WL'))) LIKE 'ERROR This connection has expired%',
  'an expired connection takes no new workspace');

-- ── Replacing another Claude registration ends its whole connection ───────────
SELECT test.grant('E', 'D', test.pick('WP', '{"tasks": "view"}', 'WW', '{"tasks": "view"}'));
CREATE TEMP TABLE replace_grant AS
SELECT test.grant('E', 'C', test.pick('WP', '{"tasks": "view"}'), 90, false,
                  ARRAY[(test.row_in('E', 'D', 'WP')).id])::jsonb AS r;
SELECT test.ok(jsonb_array_length((SELECT r -> 'replaced' FROM replace_grant)) = 2
               AND NOT EXISTS (SELECT 1 FROM test.rows('E', 'D')),
  'replacing one row of another Claude connection ends it in both workspaces');

-- ── The 20 cap, per workspace ─────────────────────────────────────────────────
-- Work is full; Claude's own row there doesn't count against itself.
SELECT test.grant('E', 'C', test.pick('WP', '{"tasks": "view"}', 'WW', '{"tasks": "view"}'));
SELECT test.grant('E', 'H', test.pick('WP', '{"tasks": "view"}'));
INSERT INTO public.workspace_api_keys (workspace_id, name, key_prefix, key_hash, scopes, created_by)
SELECT test.id('WW'), 'Key ' || n, 'moduo_sk_' || n, md5('ao-s4-cap-' || n), '{"tasks": "view"}', test.id('O')
FROM generate_series(1, 20 - (SELECT count(*) FROM public.workspace_api_keys
                              WHERE workspace_id = test.id('WW') AND revoked_at IS NULL
                                AND (expires_at IS NULL OR expires_at > now()))::int) AS n;
SELECT test.ok(test.grant('E', 'C', test.pick('WP', '{"tasks": "edit"}', 'WW', '{"tasks": "edit"}')) LIKE '{%'
               AND (test.row_in('E', 'C', 'WW')).scopes = '{"tasks": "edit"}'::jsonb,
  'at 20, a connection already in the workspace still updates there');
SELECT test.ok(test.grant('E', 'H', test.pick('WP', '{"tasks": "view"}', 'WW', '{"tasks": "view"}'))
                 = 'ERROR Work has 20 keys and connections. Disconnect or revoke one in Settings → API keys first.'
               AND (SELECT count(*) FROM test.rows('E', 'H')) = 1
               AND (test.row_in('E', 'H', 'WP')).scopes = '{"tasks": "view"}'::jsonb,
  'at 20, reaching the full workspace is refused, naming it, and changes nothing');
SELECT test.ok(test.rpc('E', format(
                 $q$SELECT public.workspace_api_keys_connection_set_workspace(%L, %L, '{"tasks": "view"}'::jsonb)::text$q$,
                 (test.row_in('E', 'H', 'WP')).connection_id, test.id('WW'))) LIKE 'ERROR This workspace has 20 keys%',
  'adding a workspace that is full is refused');
SELECT test.ok(test.rpc('F', format($q$SELECT public.workspace_api_keys_disconnect(%L)::text$q$,
                 (test.row_in('E', 'C', 'WP')).connection_id)) = '0'
               AND (SELECT count(*) FROM test.rows('E', 'C')) = 2,
  'nobody else can disconnect E''s connection');
-- The name is the connection's: it follows into a workspace where E no longer manages keys.
UPDATE public.workspace_members SET overrides = '{}' WHERE user_id = test.id('E') AND workspace_id = test.id('WW');
SELECT test.rpc('E', format($q$SELECT public.workspace_api_keys_rename(%L, 'Claude (desk)')$q$,
                (test.row_in('E', 'C', 'WP')).id));
SELECT test.ok((SELECT bool_and(name = 'Claude (desk)') FROM test.rows('E', 'C'))
               AND EXISTS (SELECT 1 FROM jsonb_array_elements(
                             test.rpc('E', 'SELECT public.workspace_api_keys_my_connections()::text')::jsonb) c
                           WHERE c ->> 'connection_id' = (test.row_in('E', 'C', 'WP')).connection_id::text
                             AND c ->> 'name' = 'Claude (desk)'),
  'a rename keeps one name across the connection, also where E no longer manages keys');
UPDATE public.workspace_members SET overrides = '{"ws.api_keys": true}' WHERE user_id = test.id('E') AND workspace_id = test.id('WW');
DELETE FROM public.workspace_api_keys WHERE workspace_id = test.id('WW') AND name LIKE 'Key %'
  AND created_by = test.id('O') AND key_hash IS NOT NULL;

-- ── The one-workspace Approve keeps its old behaviour ─────────────────────────
SELECT test.grant('E', 'H', test.pick('WP', '{"tasks": "view"}', 'WW', '{"tasks": "view"}'));
SELECT test.ok(test.rpc('E', format(
                 $q$SELECT row(created, moved_from IS NULL)::text
                    FROM public.workspace_api_keys_connect_oauth(%L, %L, '{"notes": "view"}'::jsonb)$q$,
                 test.id('WP'), test.sign_in('E', 'H'))) = '(f,t)'
               AND (SELECT count(*) FROM test.rows('E', 'H')) = 1
               AND (test.row_in('E', 'H', 'WP')).scopes = '{"notes": "view"}'::jsonb,
  'today''s one-workspace Approve narrows a connection to that workspace, updating its row in place');
SELECT test.ok(test.rpc('E', format(
                 $q$SELECT row(created, moved_from)::text
                    FROM public.workspace_api_keys_connect_oauth(%L, %L, '{"tasks": "view"}'::jsonb)$q$,
                 test.id('WW'), test.sign_in('E', 'H'))) = format('(t,%s)', test.id('WP'))
               AND test.reach('E', 'H') = ARRAY['Work'],
  'and moves it to another workspace as before');

-- ── Access ───────────────────────────────────────────────────────────────────
SELECT test.ok(
  NOT has_function_privilege('authenticated', 'public.workspace_api_keys__app_connection(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.workspace_api_keys__app_connection(uuid,uuid)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.workspace_api_keys__app_connection(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.workspace_api_keys__my_connection(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.workspace_api_keys__my_connection(uuid)', 'EXECUTE'),
  'the connector''s lookup and the internal helper are the service role''s only');
SELECT test.ok(
  (SELECT bool_and(has_function_privilege('authenticated', f, 'EXECUTE') AND NOT has_function_privilege('anon', f, 'EXECUTE'))
   FROM unnest(ARRAY[
     'public.workspace_api_keys_connect_oauth_grant(text,jsonb,integer,boolean,uuid[])',
     'public.workspace_api_keys_connection_set_workspace(uuid,uuid,jsonb,uuid)',
     'public.workspace_api_keys_connection_remove(uuid,uuid)',
     'public.workspace_api_keys_disconnect(uuid)',
     'public.workspace_api_keys_my_connections()']) f),
  'members call the connection RPCs, anon none');
SELECT test.ok(has_column_privilege('authenticated', 'public.workspace_api_keys', 'connection_id', 'SELECT'),
  'the app reads connection_id');
