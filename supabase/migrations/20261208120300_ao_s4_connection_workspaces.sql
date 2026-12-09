-- AO-S4 (specs/auth-onboarding.md; REPLAN calls 37, 38b, 41b): one app
-- connection covers several workspaces, each with its own module levels.
--
-- A connection stays a set of workspace_api_keys rows, one per workspace, so
-- everything keyed by x-moduo-key-id (scopes capped by the person's access,
-- attribution, the D.I. binding, the 20 cap) is still per workspace. What
-- makes them one connection is `connection_id`: every live row of a person's
-- connection to one app shares it, and the connection-wide settings (name,
-- expiry, private channels) are written to all of them together.
--
--   workspace_api_keys_connect_oauth_grant  one Approve: the connection covers
--     exactly the listed workspaces ("All workspaces" is the list the consent
--     screen had, so a grant never grows by itself: 38b)
--   workspace_api_keys_connect_oauth        the one-workspace Approve, kept as
--     a wrapper so today's consent page keeps working
--   workspace_api_keys_connection_set_workspace / _remove / _disconnect and
--   workspace_api_keys_my_connections       Settings → Connected apps (AC24)
--   workspace_api_keys__app_connection      the connector's lookup: the
--     workspaces a person's app reaches; any other is "not connected"
--
-- Existing connections are migrated in place: each live row becomes a
-- connection of one workspace (connection_id = its id).
--
-- Builds on the live bodies of workspace_api_keys_connect_oauth and
-- workspace_api_keys_create (20261130210000, ANW-3),
-- workspace_api_keys_oauth_request (20261024160000, with 20261201105000's
-- cleaned app_name), workspace_api_keys_rename
-- (20261023120000) and workspace_api_keys_set_private_chat (20261017123000).
-- Re-runnable.

SET LOCAL lock_timeout = '5s';

DO $do$
BEGIN
  IF to_regprocedure('public.workspace_api_keys_connect_oauth(uuid, text, jsonb, integer, boolean, uuid[], uuid)') IS NULL
     OR to_regprocedure('public.anw__check_binding(uuid, uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'AO-S4 builds on ANW-3 (20261130210000): apply the ANW migrations first.';
  END IF;
  -- The cleaned app name (20261201105000) must stay: oauth_request below returns it.
  IF to_regprocedure('public.workspace_api_keys__oauth_client_name(text, uuid)') IS NULL THEN
    RAISE EXCEPTION 'AO-S4 builds on 20261201105000 (oauth client name): apply it first.';
  END IF;
END;
$do$;

-- ── connection_id ───────────────────────────────────────────────────────────

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'workspace_api_keys'
                   AND column_name = 'connection_id') THEN
    ALTER TABLE public.workspace_api_keys ADD COLUMN connection_id uuid;
    -- Not an edit: no trigger wakes for it.
    ALTER TABLE public.workspace_api_keys DISABLE TRIGGER USER;
    UPDATE public.workspace_api_keys SET connection_id = id;
    ALTER TABLE public.workspace_api_keys ENABLE TRIGGER USER;
  END IF;
END;
$do$;

ALTER TABLE public.workspace_api_keys ALTER COLUMN connection_id SET DEFAULT gen_random_uuid();
ALTER TABLE public.workspace_api_keys ALTER COLUMN connection_id SET NOT NULL;

COMMENT ON COLUMN public.workspace_api_keys.connection_id IS
  'AO-S4: the app connection this row belongs to, one row per workspace it reaches. A pasted key is its own.';

CREATE INDEX IF NOT EXISTS workspace_api_keys_connection_idx
  ON public.workspace_api_keys (connection_id);

-- One live row per person, app and workspace (was: per person and app).
DROP INDEX IF EXISTS public.workspace_api_keys_one_connection_idx;
CREATE UNIQUE INDEX workspace_api_keys_one_connection_idx
  ON public.workspace_api_keys (created_by, oauth_client_id, workspace_id)
  WHERE oauth_client_id IS NOT NULL AND revoked_at IS NULL;

GRANT SELECT (connection_id) ON public.workspace_api_keys TO authenticated;

-- ── The connector's lookup ──────────────────────────────────────────────────

-- The rows a person's app token reaches: their live, unexpired connection to
-- the app, in workspaces they are still a member of. A workspace not listed
-- here is "not connected" to the connector, whatever the reason (never
-- granted, removed, membership ended, no such workspace). AO-S5 adds the
-- workspace's agent policy to this filter.
CREATE OR REPLACE FUNCTION public.workspace_api_keys__app_connection(p_person uuid, p_client_id uuid)
RETURNS TABLE (
  id uuid,
  workspace_id uuid,
  workspace_name text,
  name text,
  scopes jsonb,
  created_by uuid,
  revoked_at timestamptz,
  expires_at timestamptz,
  last_used_at timestamptz,
  connection_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT k.id, k.workspace_id, w.name, k.name, k.scopes, k.created_by, k.revoked_at,
         k.expires_at, k.last_used_at, k.connection_id
    FROM public.workspace_api_keys k
    JOIN public.workspaces w ON w.id = k.workspace_id AND w.deleted_at IS NULL
   WHERE k.created_by = p_person
     AND k.oauth_client_id = p_client_id
     AND k.revoked_at IS NULL
     AND (k.expires_at IS NULL OR k.expires_at > now())
     AND EXISTS (SELECT 1 FROM public.workspace_members m
                  WHERE m.workspace_id = k.workspace_id AND m.user_id = p_person)
   ORDER BY w.name, k.workspace_id
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys__app_connection(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys__app_connection(uuid, uuid) TO service_role;

-- ── One Approve, several workspaces ─────────────────────────────────────────

-- p_workspaces: [{ "workspace_id": uuid, "scopes": {module: none|view|edit},
-- "di_id": uuid? }, …], each workspace once. The connection then covers
-- exactly these: listed ones are added or updated, the connection's others
-- end. Every check runs per workspace (API keys allowed there, levels within
-- the person's own access, the D.I. binding, the 20 cap); one refusal refuses
-- the whole Approve. Expiry and private channels are the connection's, so
-- every row gets them (and an Approve renews the expiry from today).
CREATE OR REPLACE FUNCTION public.workspace_api_keys_connect_oauth_grant(
  p_authorization_id text,
  p_workspaces jsonb,
  p_expires_in_days integer DEFAULT 90,
  p_include_private_chat boolean DEFAULT false,
  p_replace_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_client_id uuid;
  v_redirect text;
  v_client_name text;
  v_domain text;
  v_scheme text;
  v_app_name text;
  v_entry jsonb;
  v_ws uuid[] := '{}';
  v_scopes jsonb[] := '{}';
  v_dis uuid[] := '{}';
  v_text text;
  v_one boolean;
  v_i integer;
  v_wsid uuid;
  v_wsname text;
  v_lock uuid;
  v_conn uuid;
  v_name text;
  v_had boolean;
  v_expires timestamptz;
  v_row public.workspace_api_keys;
  v_replaced uuid[] := '{}';
  v_removed jsonb := '[]'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_updated integer := 0;
  v_moved uuid;
  v_added boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in to connect an app.' USING ERRCODE = '42501';
  END IF;
  -- The sign-in being approved (MCPO-3/4): the person's own, not expired or
  -- denied; it may already read approved for a returning app, whose redirect
  -- the consent page holds until this succeeds. The app and the domain the
  -- person returns to come from it, never from the browser.
  SELECT a.client_id, a.redirect_uri, c.client_name INTO v_client_id, v_redirect, v_client_name
    FROM auth.oauth_authorizations a
    JOIN auth.oauth_clients c ON c.id = a.client_id AND c.deleted_at IS NULL
    WHERE a.authorization_id = p_authorization_id
      AND a.user_id = v_me
      AND a.status IN ('pending', 'approved')
      AND a.expires_at > now();
  IF v_client_id IS NULL THEN
    RAISE EXCEPTION 'This sign-in link has expired. Go back to the app and connect again.'
      USING ERRCODE = 'P0002';
  END IF;

  IF p_workspaces IS NULL OR jsonb_typeof(p_workspaces) <> 'array' OR jsonb_array_length(p_workspaces) = 0 THEN
    RAISE EXCEPTION 'Pick at least one workspace.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_workspaces) > 50 THEN
    RAISE EXCEPTION 'A connection can reach at most 50 workspaces.' USING ERRCODE = '22023';
  END IF;
  v_one := jsonb_array_length(p_workspaces) = 1;
  FOR v_entry IN SELECT e.value FROM jsonb_array_elements(p_workspaces) e LOOP
    v_text := CASE WHEN jsonb_typeof(v_entry) = 'object' THEN v_entry ->> 'workspace_id' END;
    IF v_text IS NULL OR v_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Each workspace needs its workspace_id.' USING ERRCODE = '22023';
    END IF;
    v_wsid := v_text::uuid;
    IF v_wsid = ANY (v_ws) THEN
      RAISE EXCEPTION 'A workspace is listed twice.' USING ERRCODE = '22023';
    END IF;
    IF NOT public.workspace_api_keys_can_manage(v_wsid) THEN
      IF v_one THEN
        RAISE EXCEPTION 'Your role doesn''t include API keys here. Ask the workspace owner.'
          USING ERRCODE = '42501';
      END IF;
      -- Named only where the person is a member; anywhere else reads the same.
      SELECT w.name INTO v_wsname FROM public.workspaces w
        WHERE w.id = v_wsid AND EXISTS (SELECT 1 FROM public.workspace_members m
                                         WHERE m.workspace_id = w.id AND m.user_id = v_me);
      RAISE EXCEPTION 'Your role doesn''t include API keys in %. Ask the workspace owner.',
        coalesce(v_wsname, 'one of these workspaces') USING ERRCODE = '42501';
    END IF;
    v_text := nullif(v_entry ->> 'di_id', '');
    IF v_text IS NOT NULL AND v_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'A connection can act only as your own active D.I.' USING ERRCODE = '42501';
    END IF;
    v_ws := v_ws || v_wsid;
    v_scopes := v_scopes || (v_entry -> 'scopes');
    v_dis := v_dis || v_text::uuid;
  END LOOP;

  IF p_expires_in_days IS NOT NULL AND (p_expires_in_days < 1 OR p_expires_in_days > 730) THEN
    RAISE EXCEPTION 'A connection can last 1–730 days, or never expire.' USING ERRCODE = '22023';
  END IF;
  IF p_include_private_chat IS NULL THEN
    RAISE EXCEPTION 'Say whether to include private channels.' USING ERRCODE = '22023';
  END IF;
  FOR v_i IN 1 .. cardinality(v_ws) LOOP
    -- The person gives the app at most their own access in each workspace.
    PERFORM public.workspace_api_keys__check_scopes(v_ws[v_i], v_me, '{}'::jsonb, v_scopes[v_i], true);
    -- ANW-3: a connection may act as its person's own live D.I. there, nothing else.
    PERFORM public.anw__check_binding(v_ws[v_i], v_me, v_dis[v_i]);
  END LOOP;

  v_domain := public.workspace_api_keys__oauth_redirect_host(v_redirect);
  -- The scheme too: `someapp://claude.ai/cb` returns to a local program, not claude.ai.
  v_scheme := nullif(lower(substring(btrim(v_redirect) FROM '^([a-zA-Z][a-zA-Z0-9+.-]*):')), '');
  v_app_name := public.workspace_api_keys__oauth_app_name(v_client_name, v_domain);

  -- Approve clicked twice, or in two tabs: one connection. The apps whose
  -- connections this Approve may replace are locked too, all in client-id
  -- order, so a Settings change on one of them can't slip a row past the
  -- replace and two Approves can't cross.
  FOR v_lock IN
    SELECT DISTINCT c FROM (
      SELECT v_client_id AS c
      UNION
      SELECT k.oauth_client_id FROM public.workspace_api_keys k
       WHERE k.id = ANY (coalesce(p_replace_ids, '{}')) AND k.created_by = v_me AND k.oauth_client_id IS NOT NULL
    ) x ORDER BY c
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('workspace_api_keys_connect_oauth:' || v_me || ':' || v_lock, 0));
  END LOOP;

  PERFORM 1 FROM public.workspace_api_keys k
    WHERE k.created_by = v_me AND k.oauth_client_id = v_client_id AND k.revoked_at IS NULL
    FOR UPDATE;
  SELECT k.connection_id, k.name INTO v_conn, v_name FROM public.workspace_api_keys k
    WHERE k.created_by = v_me AND k.oauth_client_id = v_client_id AND k.revoked_at IS NULL
    ORDER BY k.created_at, k.id LIMIT 1;
  v_had := v_conn IS NOT NULL;

  -- MCPO-5 follow-up: the person chose to replace their other connections to
  -- this app (same name, scheme and domain, another registration). A chosen
  -- row ends its whole connection; an id that isn't one is skipped. Before
  -- the cap counts, so a replaced connection frees its places.
  IF p_replace_ids IS NOT NULL AND cardinality(p_replace_ids) > 0 THEN
    WITH chosen AS (
      SELECT k.connection_id FROM public.workspace_api_keys k
       WHERE k.id = ANY (p_replace_ids)
         AND public.workspace_api_keys__same_oauth_app(k, v_me, v_client_id, v_app_name, v_scheme, v_domain)
    ), ended AS (
      UPDATE public.workspace_api_keys k SET revoked_at = now()
        WHERE k.connection_id IN (SELECT c.connection_id FROM chosen c)
          AND k.created_by = v_me AND k.revoked_at IS NULL
        RETURNING k.id
    )
    SELECT coalesce(array_agg(e.id ORDER BY e.id), '{}') INTO v_replaced FROM ended e;
  END IF;

  -- The connection's workspaces not in this Approve end.
  WITH ended AS (
    UPDATE public.workspace_api_keys k SET revoked_at = now()
      WHERE k.created_by = v_me AND k.oauth_client_id = v_client_id AND k.revoked_at IS NULL
        AND NOT (k.workspace_id = ANY (v_ws))
      RETURNING k.id, k.workspace_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'workspace_id', e.workspace_id)
                            ORDER BY e.workspace_id), '[]'::jsonb)
    INTO v_removed FROM ended e;

  -- The workspace locks, taken in id order and after every row lock above (a
  -- Settings change holds its connection's rows before its workspace's lock),
  -- keep two writers from both passing a cap.
  FOR v_lock IN SELECT u FROM unnest(v_ws) u ORDER BY u LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('workspace_api_keys_cap:' || v_lock, 0));
  END LOOP;

  -- The 20 cap counts keys and connections alike, per workspace; this
  -- connection's own row there doesn't count against itself.
  FOR v_i IN 1 .. cardinality(v_ws) LOOP
    IF (SELECT count(*) FROM public.workspace_api_keys k
        WHERE k.workspace_id = v_ws[v_i] AND k.revoked_at IS NULL
          AND (k.expires_at IS NULL OR k.expires_at > now())
          AND (k.created_by IS DISTINCT FROM v_me OR k.oauth_client_id IS DISTINCT FROM v_client_id)) >= 20 THEN
      IF v_one THEN
        RAISE EXCEPTION 'This workspace has 20 keys and connections. Disconnect or revoke one in Settings → API keys first.'
          USING ERRCODE = '54000';
      END IF;
      SELECT w.name INTO v_wsname FROM public.workspaces w WHERE w.id = v_ws[v_i];
      RAISE EXCEPTION '% has 20 keys and connections. Disconnect or revoke one in Settings → API keys first.',
        v_wsname USING ERRCODE = '54000';
    END IF;
  END LOOP;

  v_expires := CASE WHEN p_expires_in_days IS NULL THEN NULL
                    ELSE now() + make_interval(days => p_expires_in_days) END;
  v_conn := coalesce(v_conn, gen_random_uuid());
  v_name := coalesce(v_name, v_app_name);

  FOR v_i IN 1 .. cardinality(v_ws) LOOP
    -- A reconnect: the same row, with the access just approved. Its name
    -- stays (the person may have renamed the connection).
    UPDATE public.workspace_api_keys k
      SET scopes = v_scopes[v_i],
          expires_at = v_expires,
          include_private_chat = p_include_private_chat,
          oauth_client_domain = v_domain,
          oauth_client_scheme = v_scheme,
          di_id = v_dis[v_i],
          connection_id = v_conn
      WHERE k.created_by = v_me AND k.oauth_client_id = v_client_id
        AND k.workspace_id = v_ws[v_i] AND k.revoked_at IS NULL
      RETURNING * INTO v_row;
    v_added := NOT FOUND;
    IF v_added THEN
      INSERT INTO public.workspace_api_keys
        (workspace_id, name, scopes, created_by, expires_at, include_private_chat,
         oauth_client_id, oauth_client_domain, oauth_client_scheme, di_id, connection_id)
      VALUES (v_ws[v_i], v_name, v_scopes[v_i], v_me, v_expires, p_include_private_chat,
              v_client_id, v_domain, v_scheme, v_dis[v_i], v_conn)
      RETURNING * INTO v_row;
    ELSE
      v_updated := v_updated + 1;
    END IF;
    v_out := v_out || jsonb_build_object(
      'id', v_row.id, 'workspace_id', v_row.workspace_id, 'scopes', v_row.scopes,
      'di_id', v_row.di_id, 'added', v_added);
  END LOOP;

  -- Moving a one-workspace connection to another workspace, as before AO-S4.
  IF v_updated = 0 AND jsonb_array_length(v_removed) > 0 THEN
    v_moved := (v_removed -> 0 ->> 'workspace_id')::uuid;
  END IF;

  -- Each workspace the app newly reaches tells its person, in that workspace's
  -- bell and nobody else's (perm_can_see_entity's api_key branch): "Claude
  -- connected to Moduo · View: Tasks". No notice_deliveries row, so no push.
  INSERT INTO public.module_activity
    (workspace_id, module, entity_type, entity_id, op, actor_type, actor_id, actor_label, payload)
  SELECT k.workspace_id, 'api_keys', 'api_key', k.id, 'api_keys.connected', 'api_key', k.id, k.name,
         jsonb_build_object(
           'notify_user_ids', jsonb_build_array(v_me::text),
           'app_name', k.name,
           'client_domain', v_domain,
           'client_scheme', v_scheme,
           'scopes', k.scopes,
           'include_private_chat', k.include_private_chat,
           'expires_at', k.expires_at,
           'connection_id', v_conn,
           'moved_from', v_moved,
           'replaced', to_jsonb(v_replaced))
    FROM public.workspace_api_keys k
    JOIN jsonb_array_elements(v_out) o ON (o.value ->> 'id')::uuid = k.id
   WHERE (o.value ->> 'added')::boolean;

  RETURN jsonb_build_object(
    'connection_id', v_conn,
    'name', v_name,
    'expires_at', v_expires,
    'include_private_chat', p_include_private_chat,
    'created', NOT v_had,
    'workspaces', v_out,
    'removed', v_removed,
    'moved_from', v_moved,
    'replaced', to_jsonb(v_replaced)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys_connect_oauth_grant(text, jsonb, integer, boolean, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_connect_oauth_grant(text, jsonb, integer, boolean, uuid[]) TO authenticated, service_role;

-- ── The one-workspace Approve (today's consent page) ────────────────────────

-- Unchanged answer: an Approve for one workspace makes the connection cover
-- that workspace alone (a reconnect there updates it in place, another
-- workspace moves it), exactly as before AO-S4.
CREATE OR REPLACE FUNCTION public.workspace_api_keys_connect_oauth(p_workspace_id uuid, p_authorization_id text, p_scopes jsonb DEFAULT '{"tasks": "view"}'::jsonb, p_expires_in_days integer DEFAULT 90, p_include_private_chat boolean DEFAULT false, p_replace_ids uuid[] DEFAULT NULL::uuid[], p_di_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, workspace_id uuid, name text, scopes jsonb, expires_at timestamp with time zone, include_private_chat boolean, created boolean, moved_from uuid, replaced uuid[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_res jsonb;
  v_ws jsonb;
BEGIN
  v_res := public.workspace_api_keys_connect_oauth_grant(
    p_authorization_id,
    jsonb_build_array(jsonb_build_object('workspace_id', p_workspace_id, 'scopes', p_scopes, 'di_id', p_di_id)),
    p_expires_in_days, p_include_private_chat, p_replace_ids);
  v_ws := v_res -> 'workspaces' -> 0;
  RETURN QUERY SELECT (v_ws ->> 'id')::uuid, (v_ws ->> 'workspace_id')::uuid, v_res ->> 'name',
                      v_ws -> 'scopes', (v_res ->> 'expires_at')::timestamptz,
                      (v_res ->> 'include_private_chat')::boolean, (v_ws ->> 'added')::boolean,
                      (v_res ->> 'moved_from')::uuid,
                      ARRAY(SELECT jsonb_array_elements_text(v_res -> 'replaced')::uuid);
END;
$function$;
REVOKE ALL ON FUNCTION public.workspace_api_keys_connect_oauth(uuid, text, jsonb, integer, boolean, uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_connect_oauth(uuid, text, jsonb, integer, boolean, uuid[], uuid) TO authenticated, service_role;

-- ── The consent screen's read ───────────────────────────────────────────────

-- As 20261024160000, with the connection's every workspace (`connection.
-- workspaces`, for the reconnect pre-fill) and the person's other
-- connections to the app listed once each, with the workspaces they reach.
-- The single-workspace fields stay, read from the connection's newest row.
CREATE OR REPLACE FUNCTION public.workspace_api_keys_oauth_request(p_authorization_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_client_id uuid;
  v_redirect text;
  v_client_name text;
  v_domain text;
  v_scheme text;
  v_app_name text;
  v_conn public.workspace_api_keys;
  v_conn_ws jsonb;
  v_full jsonb;
  v_others jsonb;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in to connect an app.' USING ERRCODE = '42501';
  END IF;
  SELECT a.client_id, a.redirect_uri, c.client_name INTO v_client_id, v_redirect, v_client_name
    FROM auth.oauth_authorizations a
    JOIN auth.oauth_clients c ON c.id = a.client_id AND c.deleted_at IS NULL
    WHERE a.authorization_id = p_authorization_id
      AND a.user_id = v_me
      AND a.status IN ('pending', 'approved')
      AND a.expires_at > now();
  IF v_client_id IS NULL THEN
    RAISE EXCEPTION 'This sign-in link has expired. Go back to the app and connect again.'
      USING ERRCODE = 'P0002';
  END IF;

  -- As connect stores it (20261023200000): NULL, not '', when unreadable.
  v_scheme := nullif(lower(substring(btrim(v_redirect) FROM '^([a-zA-Z][a-zA-Z0-9+.-]*):')), '');
  -- The same host connect stores as oauth_client_domain.
  v_domain := public.workspace_api_keys__oauth_redirect_host(v_redirect);
  v_app_name := public.workspace_api_keys__oauth_app_name(v_client_name, v_domain);

  SELECT * INTO v_conn FROM public.workspace_api_keys k
    WHERE k.created_by = v_me AND k.oauth_client_id = v_client_id AND k.revoked_at IS NULL
    ORDER BY k.created_at DESC, k.id LIMIT 1;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', k.id, 'workspace_id', k.workspace_id, 'scopes', k.scopes, 'di_id', k.di_id)
           ORDER BY k.created_at, k.id), '[]'::jsonb)
    INTO v_conn_ws
    FROM public.workspace_api_keys k
    WHERE k.created_by = v_me AND k.oauth_client_id = v_client_id AND k.revoked_at IS NULL;

  SELECT coalesce(jsonb_agg(w.id ORDER BY w.id), '[]'::jsonb) INTO v_full
    FROM public.workspaces w
    WHERE w.deleted_at IS NULL
      AND (w.owner_id = v_me OR EXISTS (
            SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = w.id AND m.user_id = v_me))
      AND public.workspace_api_keys_can_manage(w.id)
      AND (SELECT count(*) FROM public.workspace_api_keys k
           WHERE k.workspace_id = w.id AND k.revoked_at IS NULL
             AND (k.expires_at IS NULL OR k.expires_at > now())
             AND (k.created_by IS DISTINCT FROM v_me OR k.oauth_client_id IS DISTINCT FROM v_client_id)) >= 20;

  -- MCPO-5 follow-up: the person's other live connections to the same app,
  -- newest use first, once each: `id` and `workspace_id` are its most
  -- recently used row (replacing that id ends the whole connection),
  -- `workspace_ids` every workspace it reaches. recently_used: used in the
  -- last two minutes (the connector stamps last_used_at at most once a
  -- minute), so it may be the one in use now.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id,
           'workspace_id', o.workspace_id,
           'workspace_ids', o.workspace_ids,
           'connection_id', o.connection_id,
           'name', o.name,
           'created_at', o.created_at,
           'last_used_at', o.last_used_at,
           'recently_used', coalesce(o.last_used_at > now() - interval '2 minutes', false)
         ) ORDER BY o.last_used_at DESC NULLS LAST, o.created_at DESC, o.id), '[]'::jsonb)
    INTO v_others
    FROM (
      SELECT d.* FROM (
        SELECT DISTINCT ON (k.connection_id)
               k.id, k.workspace_id, k.connection_id, k.name,
               agg.created_at, agg.last_used_at, agg.workspace_ids
          FROM public.workspace_api_keys k
          CROSS JOIN LATERAL (
            SELECT min(s.created_at) AS created_at, max(s.last_used_at) AS last_used_at,
                   jsonb_agg(s.workspace_id ORDER BY s.workspace_id) AS workspace_ids
              FROM public.workspace_api_keys s
             WHERE s.connection_id = k.connection_id AND s.created_by = k.created_by AND s.revoked_at IS NULL
          ) agg
         WHERE public.workspace_api_keys__same_oauth_app(k, v_me, v_client_id, v_app_name, v_scheme, v_domain)
         ORDER BY k.connection_id, k.last_used_at DESC NULLS LAST, k.created_at DESC, k.id
      ) d
      ORDER BY d.last_used_at DESC NULLS LAST, d.created_at DESC, d.id
      LIMIT 10
    ) o;

  RETURN jsonb_build_object(
    'client_id', v_client_id,
    'app_name', public.workspace_api_keys__oauth_client_name(v_client_name, v_me),
    'client_domain', v_domain,
    'client_scheme', v_scheme,
    'connection', CASE WHEN v_conn.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_conn.id,
      'connection_id', v_conn.connection_id,
      'workspace_id', v_conn.workspace_id,
      'name', v_conn.name,
      'scopes', v_conn.scopes,
      'expires_at', v_conn.expires_at,
      'include_private_chat', v_conn.include_private_chat,
      'workspaces', v_conn_ws
    ) END,
    'full_workspace_ids', v_full,
    'others', v_others
  );
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys_oauth_request(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_oauth_request(text) TO authenticated;

-- ── Connection-wide settings ────────────────────────────────────────────────

-- The name is the connection's: renaming one row renames them all.
CREATE OR REPLACE FUNCTION public.workspace_api_keys_rename(p_key_id uuid, p_name text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  k public.workspace_api_keys;
  v_name text := btrim(coalesce(p_name, ''));
BEGIN
  -- A connection's rows are locked after its person+app lock, as an Approve
  -- and a Settings change take them.
  SELECT * INTO k FROM public.workspace_api_keys WHERE workspace_api_keys.id = p_key_id;
  IF k.oauth_client_id IS NOT NULL AND k.created_by = auth.uid() THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('workspace_api_keys_connect_oauth:' || k.created_by || ':' || k.oauth_client_id, 0));
  END IF;
  SELECT * INTO k FROM public.workspace_api_keys WHERE workspace_api_keys.id = p_key_id FOR UPDATE;
  IF k.id IS NULL OR NOT public.workspace_api_keys_can_manage(k.workspace_id) THEN
    RAISE EXCEPTION 'API key not found.' USING ERRCODE = 'P0002';
  END IF;
  IF k.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'This key was revoked — create a new one instead.';
  END IF;
  -- The name is the trail's "Alex · via <name>": only Alex renames it.
  IF k.created_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the person who created this key can rename it.' USING ERRCODE = '42501';
  END IF;
  IF v_name = '' OR length(v_name) > 80 THEN
    RAISE EXCEPTION 'Key name must be 1–80 characters.' USING ERRCODE = '22023';
  END IF;
  -- AO-S4: the name is the connection's, so every live row of it takes it,
  -- also where the person no longer manages keys: it only labels their own
  -- agent's work (a pasted key is its own row).
  UPDATE public.workspace_api_keys
     SET name = v_name
   WHERE (workspace_api_keys.id = k.id
          OR (k.oauth_client_id IS NOT NULL AND workspace_api_keys.connection_id = k.connection_id
              AND workspace_api_keys.created_by = k.created_by AND workspace_api_keys.revoked_at IS NULL))
     AND workspace_api_keys.name IS DISTINCT FROM v_name;
  RETURN v_name;
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys_rename(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_rename(uuid, text) TO authenticated;

-- Private channels are the connection's (call 41b): their person switches
-- them for every workspace it reaches. Someone else who manages keys in one
-- workspace may still switch that workspace's row off.
CREATE OR REPLACE FUNCTION public.workspace_api_keys_set_private_chat(p_key_id uuid, p_on boolean)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  k public.workspace_api_keys;
BEGIN
  IF p_on IS NULL THEN
    RAISE EXCEPTION 'Say whether to include private channels.' USING ERRCODE = '22023';
  END IF;
  -- A connection's rows are locked after its person+app lock, as an Approve
  -- and a Settings change take them.
  SELECT * INTO k FROM public.workspace_api_keys WHERE id = p_key_id;
  IF k.oauth_client_id IS NOT NULL AND k.created_by IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('workspace_api_keys_connect_oauth:' || k.created_by || ':' || k.oauth_client_id, 0));
  END IF;
  SELECT * INTO k FROM public.workspace_api_keys WHERE id = p_key_id FOR UPDATE;
  IF k.id IS NULL OR NOT public.workspace_api_keys_can_manage(k.workspace_id) THEN
    RAISE EXCEPTION 'API key not found.' USING ERRCODE = 'P0002';
  END IF;
  IF k.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'This key was revoked — create a new one instead.';
  END IF;
  IF k.expires_at IS NOT NULL AND k.expires_at <= now() THEN
    RAISE EXCEPTION 'This key has expired — create a new one instead.';
  END IF;
  -- Its private channels are its creator's: only they open them to the key.
  IF p_on AND NOT k.include_private_chat AND k.created_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the person who created this key can let it read their private channels.'
      USING ERRCODE = '42501';
  END IF;
  UPDATE public.workspace_api_keys
     SET include_private_chat = p_on
   WHERE (id = k.id
          OR (k.oauth_client_id IS NOT NULL AND k.created_by = auth.uid()
              AND connection_id = k.connection_id AND created_by = k.created_by AND revoked_at IS NULL
              -- Off reaches every workspace; on only where the person still
              -- manages keys, as a call on that row would require.
              AND (NOT p_on OR public.workspace_api_keys_can_manage(workspace_id))))
     AND include_private_chat IS DISTINCT FROM p_on;
  RETURN p_on;
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys_set_private_chat(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_set_private_chat(uuid, boolean) TO authenticated;

-- ── Settings → Connected apps (AC24) ────────────────────────────────────────

-- The caller's own live connection, locked; NULL when it isn't one. It takes
-- the person+app lock before the rows, in the Approve's order, so a Settings
-- change and an Approve for the same app queue instead of deadlocking, and
-- neither misses a row the other adds.
CREATE OR REPLACE FUNCTION public.workspace_api_keys__my_connection(p_connection_id uuid)
RETURNS public.workspace_api_keys
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.workspace_api_keys;
  v_client uuid;
BEGIN
  SELECT k.oauth_client_id INTO v_client FROM public.workspace_api_keys k
    WHERE k.connection_id = p_connection_id AND k.created_by = auth.uid()
      AND k.oauth_client_id IS NOT NULL
    LIMIT 1;
  IF v_client IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('workspace_api_keys_connect_oauth:' || auth.uid() || ':' || v_client, 0));
  PERFORM 1 FROM public.workspace_api_keys k
    WHERE k.connection_id = p_connection_id AND k.created_by = auth.uid() AND k.revoked_at IS NULL
      AND k.oauth_client_id IS NOT NULL
    FOR UPDATE;
  SELECT * INTO v_row FROM public.workspace_api_keys k
    WHERE k.connection_id = p_connection_id AND k.created_by = auth.uid() AND k.revoked_at IS NULL
      AND k.oauth_client_id IS NOT NULL
    ORDER BY k.created_at, k.id LIMIT 1;
  IF v_row.id IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys__my_connection(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys__my_connection(uuid) TO service_role;

-- Add one of the caller's workspaces to their connection, or change the
-- levels it has there. The workspace gets the connection's name, expiry and
-- private-channel setting; its levels stay within the person's own access.
-- p_di_id binds the row to the person's D.I. there; on a level change NULL
-- keeps the row's binding.
CREATE OR REPLACE FUNCTION public.workspace_api_keys_connection_set_workspace(
  p_connection_id uuid,
  p_workspace_id uuid,
  p_scopes jsonb,
  p_di_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_conn public.workspace_api_keys;
  v_row public.workspace_api_keys;
  v_added boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in to change a connection.' USING ERRCODE = '42501';
  END IF;
  v_conn := public.workspace_api_keys__my_connection(p_connection_id);
  IF v_conn.id IS NULL THEN
    RAISE EXCEPTION 'Connection not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_conn.expires_at IS NOT NULL AND v_conn.expires_at <= now() THEN
    RAISE EXCEPTION 'This connection has expired. Connect again from the app.' USING ERRCODE = '22023';
  END IF;
  IF p_workspace_id IS NULL OR NOT public.workspace_api_keys_can_manage(p_workspace_id) THEN
    RAISE EXCEPTION 'Your role doesn''t include API keys in this workspace. Ask the workspace owner.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('workspace_api_keys_cap:' || p_workspace_id, 0));

  SELECT * INTO v_row FROM public.workspace_api_keys k
    WHERE k.connection_id = p_connection_id AND k.created_by = v_me
      AND k.workspace_id = p_workspace_id AND k.revoked_at IS NULL;
  v_added := v_row.id IS NULL;

  PERFORM public.workspace_api_keys__check_scopes(p_workspace_id, v_me, '{}'::jsonb, p_scopes, true);
  PERFORM public.anw__check_binding(p_workspace_id, v_me, p_di_id);

  IF NOT v_added THEN
    UPDATE public.workspace_api_keys k
       SET scopes = p_scopes, di_id = coalesce(p_di_id, k.di_id)
     WHERE k.id = v_row.id
     RETURNING * INTO v_row;
    RETURN jsonb_build_object('id', v_row.id, 'workspace_id', v_row.workspace_id,
                              'scopes', v_row.scopes, 'di_id', v_row.di_id, 'added', false);
  END IF;

  IF (SELECT count(*) FROM public.workspace_api_keys k
      WHERE k.workspace_id = p_workspace_id AND k.revoked_at IS NULL
        AND (k.expires_at IS NULL OR k.expires_at > now())) >= 20 THEN
    RAISE EXCEPTION 'This workspace has 20 keys and connections. Disconnect or revoke one in Settings → API keys first.'
      USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.workspace_api_keys
    (workspace_id, name, scopes, created_by, expires_at, include_private_chat,
     oauth_client_id, oauth_client_domain, oauth_client_scheme, di_id, connection_id)
  VALUES (p_workspace_id, v_conn.name, p_scopes, v_me, v_conn.expires_at, v_conn.include_private_chat,
          v_conn.oauth_client_id, v_conn.oauth_client_domain, v_conn.oauth_client_scheme, p_di_id,
          p_connection_id)
  RETURNING * INTO v_row;

  INSERT INTO public.module_activity
    (workspace_id, module, entity_type, entity_id, op, actor_type, actor_id, actor_label, payload)
  VALUES (
    p_workspace_id, 'api_keys', 'api_key', v_row.id, 'api_keys.connected', 'api_key', v_row.id, v_row.name,
    jsonb_build_object(
      'notify_user_ids', jsonb_build_array(v_me::text),
      'app_name', v_row.name,
      'client_domain', v_row.oauth_client_domain,
      'client_scheme', v_row.oauth_client_scheme,
      'scopes', v_row.scopes,
      'include_private_chat', v_row.include_private_chat,
      'expires_at', v_row.expires_at,
      'connection_id', p_connection_id,
      'moved_from', NULL,
      'replaced', '[]'::jsonb
    )
  );

  RETURN jsonb_build_object('id', v_row.id, 'workspace_id', v_row.workspace_id,
                            'scopes', v_row.scopes, 'di_id', v_row.di_id, 'added', true);
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys_connection_set_workspace(uuid, uuid, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_connection_set_workspace(uuid, uuid, jsonb, uuid) TO authenticated, service_role;

-- Take one workspace off the caller's connection. It only ends the caller's
-- own access, so it needs no API-keys permission there. `remaining` 0 means
-- the connection has ended (the app should then also drop its sign-in grant).
CREATE OR REPLACE FUNCTION public.workspace_api_keys_connection_remove(p_connection_id uuid, p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_id uuid;
  v_left integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in to change a connection.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.workspace_api_keys__my_connection(p_connection_id);
  UPDATE public.workspace_api_keys k SET revoked_at = now()
   WHERE k.connection_id = p_connection_id AND k.created_by = v_me AND k.oauth_client_id IS NOT NULL
     AND k.workspace_id = p_workspace_id AND k.revoked_at IS NULL
   RETURNING k.id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'This connection doesn''t reach that workspace.' USING ERRCODE = 'P0002';
  END IF;
  SELECT count(*) INTO v_left FROM public.workspace_api_keys k
   WHERE k.connection_id = p_connection_id AND k.created_by = v_me AND k.revoked_at IS NULL;
  RETURN jsonb_build_object('id', v_id, 'workspace_id', p_workspace_id, 'remaining', v_left);
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys_connection_remove(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_connection_remove(uuid, uuid) TO authenticated, service_role;

-- End the caller's whole connection, in every workspace; answers how many
-- workspaces it reached (0: nothing to end).
CREATE OR REPLACE FUNCTION public.workspace_api_keys_disconnect(p_connection_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to change a connection.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.workspace_api_keys__my_connection(p_connection_id);
  UPDATE public.workspace_api_keys k SET revoked_at = now()
   WHERE k.connection_id = p_connection_id AND k.created_by = auth.uid()
     AND k.oauth_client_id IS NOT NULL AND k.revoked_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys_disconnect(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_disconnect(uuid) TO authenticated, service_role;

-- The caller's connections, each with the workspaces it reaches (expired ones
-- too, so Settings can say so), in workspaces they are still a member of.
-- RLS shows a person their rows only where they manage keys; this is theirs
-- wherever they are.
CREATE OR REPLACE FUNCTION public.workspace_api_keys_my_connections()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(c.conn ORDER BY c.last_used_at DESC NULLS LAST, c.created_at DESC), '[]'::jsonb)
    FROM (
      SELECT k.connection_id,
             min(k.created_at) AS created_at,
             max(k.last_used_at) AS last_used_at,
             jsonb_build_object(
               'connection_id', k.connection_id,
               'name', min(k.name),
               'client_id', min(k.oauth_client_id::text),
               'client_domain', min(k.oauth_client_domain),
               'client_scheme', min(k.oauth_client_scheme),
               'expires_at', min(k.expires_at),
               'include_private_chat', bool_and(k.include_private_chat),
               'created_at', min(k.created_at),
               'last_used_at', max(k.last_used_at),
               'workspaces', jsonb_agg(jsonb_build_object(
                 'key_id', k.id,
                 'workspace_id', k.workspace_id,
                 'workspace_name', w.name,
                 'scopes', k.scopes,
                 'include_private_chat', k.include_private_chat,
                 'di_id', k.di_id,
                 'created_at', k.created_at,
                 'last_used_at', k.last_used_at) ORDER BY w.name, k.workspace_id)
             ) AS conn
        FROM public.workspace_api_keys k
        JOIN public.workspaces w ON w.id = k.workspace_id AND w.deleted_at IS NULL
       WHERE k.created_by = auth.uid()
         AND k.oauth_client_id IS NOT NULL
         AND k.revoked_at IS NULL
         AND EXISTS (SELECT 1 FROM public.workspace_members m
                      WHERE m.workspace_id = k.workspace_id AND m.user_id = auth.uid())
       GROUP BY k.connection_id
    ) c
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys_my_connections() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_my_connections() TO authenticated;
