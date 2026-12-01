-- AO-S5 (specs/auth-onboarding.md AC19, AC21; REPLAN call 39a): each
-- workspace has an agent policy, set by its owners and admins and checked on
-- every connector call.
--
--   allowed    (the default) agents work up to what each person can do
--   view_only  every key and connection in the workspace is capped at View
--   off        every key and connection in the workspace is paused
--
-- The policy caps; it never rewrites a key's own levels, so turning agents
-- back on (or from View only back to Allowed) restores every connection as
-- it was (K6: "They come back when you allow agents again").
--
--   workspaces.agent_policy                 the column + CHECK (@contracts AGENT_POLICIES)
--   module_api_key_effective_scopes         what the connector lists: + the policy cap
--   module_api_key_scope                    what every read and write check resolves: + the policy cap
--   workspace_api_keys__check_scopes        a new key, an Approve or a level change can't
--                                           ask for more than the policy allows
--   workspace_agent_policy_set              owners and admins set it
--   workspace_agent_connections             owners and admins list the workspace's connections
--   workspace_agent_connection_remove       owners and admins end one connection's access here
--
-- The policy applies to pasted API keys as well as app connections: both are
-- agents acting in the workspace through the connector.
--
-- Builds on the live bodies of module_api_key_effective_scopes and
-- module_api_key_scope (20261201010000, ANW-4) and
-- workspace_api_keys__check_scopes (20261008120000), and on AO-S4
-- (20261201150000). Re-runnable.

SET LOCAL lock_timeout = '5s';

DO $do$
BEGIN
  IF to_regprocedure('public.workspace_api_keys__app_connection(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'AO-S5 builds on AO-S4 (20261201150000): apply it first.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc
                  WHERE oid = 'public.module_api_key_scope(uuid, text, text)'::regprocedure
                    AND prosrc LIKE '%anw__key_mandate_cap%') THEN
    RAISE EXCEPTION 'AO-S5 builds on ANW-4''s module_api_key_scope (20261201010000): apply it first.';
  END IF;
END;
$do$;

-- ── The column ──────────────────────────────────────────────────────────────

ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS agent_policy text NOT NULL DEFAULT 'allowed';
ALTER TABLE public.workspaces DROP CONSTRAINT IF EXISTS workspaces_agent_policy_check;
ALTER TABLE public.workspaces
  ADD CONSTRAINT workspaces_agent_policy_check CHECK (agent_policy IN ('allowed','view_only','off'));

COMMENT ON COLUMN public.workspaces.agent_policy IS
  'AO-S5: allowed (agents up to each person''s access), view_only (every key capped at View) or off (every key paused). Set by owners and admins through workspace_agent_policy_set; members read it (the consent screen).';

-- ── The caps ────────────────────────────────────────────────────────────────

-- The level a workspace's policy lets any key keep. Unknown or no workspace
-- reads as none.
CREATE OR REPLACE FUNCTION public.workspace_agent_policy__cap(p_policy text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE p_policy WHEN 'allowed' THEN 'edit' WHEN 'view_only' THEN 'view' ELSE 'none' END
$$;
REVOKE ALL ON FUNCTION public.workspace_agent_policy__cap(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_agent_policy__cap(text) TO service_role;

-- ANW-4's body (20261201010000) plus the workspace's agent policy, applied
-- last so nothing above it (the D.I. channel's lifted Chat mandate included)
-- can lift it.
CREATE OR REPLACE FUNCTION public.module_api_key_effective_scopes(p_key_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  k        public.workspace_api_keys;
  v_out    jsonb := '{}'::jsonb;
  v_scope  record;
  v_member text;
  v_level  text;
  v_cap    text;
  v_policy text;
BEGIN
  SELECT * INTO k FROM public.workspace_api_keys
    WHERE id = p_key_id AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > now());
  IF k.id IS NULL THEN
    RETURN v_out;
  END IF;
  -- AO-S5: the workspace's agent policy is the fourth cap.
  v_policy := public.workspace_agent_policy__cap(
    (SELECT w.agent_policy FROM public.workspaces w WHERE w.id = k.workspace_id));
  FOR v_scope IN SELECT key, lower(coalesce(value, 'none')) AS value FROM jsonb_each_text(coalesce(k.scopes, '{}'::jsonb)) LOOP
    v_member := public.module_member_permission(k.workspace_id, k.created_by, public.perm_scope_lane(v_scope.key));
    v_level := CASE
        WHEN v_scope.value NOT IN ('view', 'edit') THEN 'none'
        WHEN public.perm_rank(v_member) >= public.perm_rank(v_scope.value) THEN v_scope.value
        WHEN v_member = 'view' THEN 'view'
        ELSE 'none'
      END;
    -- ANW-4: the D.I.'s mandate is the third cap.
    v_cap := public.anw__key_mandate_cap(k.di_id, k.workspace_id, v_scope.key);
    IF public.perm_rank(v_cap) < public.perm_rank(v_level) THEN
      v_level := v_cap;
    END IF;
    IF public.perm_rank(v_policy) < public.perm_rank(v_level) THEN
      v_level := v_policy;
    END IF;
    v_out := v_out || jsonb_build_object(v_scope.key, v_level);
  END LOOP;
  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION public.module_api_key_effective_scopes(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.module_api_key_effective_scopes(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.module_api_key_scope(p_workspace_id uuid, p_scope_key text, p_lane text)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_key_scope text;
  v_creator   uuid;
  v_di_id     uuid;
  v_member    text;
  v_level     text;
  v_cap       text;
  v_policy    text;
BEGIN
  SELECT CASE lower(coalesce(k.scopes ->> p_scope_key, 'none'))
           WHEN 'edit' THEN 'edit'
           WHEN 'view' THEN 'view'
           ELSE 'none'
         END,
         k.created_by,
         k.di_id,
         public.workspace_agent_policy__cap(w.agent_policy)
    INTO v_key_scope, v_creator, v_di_id, v_policy
    FROM public.workspace_api_keys k
    LEFT JOIN public.workspaces w ON w.id = k.workspace_id
   WHERE k.id = public.module_api_key_id()
     AND k.workspace_id = p_workspace_id
     AND k.revoked_at IS NULL
     AND (k.expires_at IS NULL OR k.expires_at > now());

  IF v_key_scope IS NULL OR v_creator IS NULL THEN
    RETURN 'none';
  END IF;
  -- AO-S5: Off pauses every key here (the fourth cap, checked first: nothing
  -- below can lift it).
  IF v_policy = 'none' THEN
    RETURN 'none';
  END IF;

  v_member := public.module_member_permission(p_workspace_id, v_creator, p_lane);
  IF public.perm_rank(v_member) < public.perm_rank(v_key_scope) THEN
    v_level := CASE WHEN v_member = 'view' THEN 'view' ELSE 'none' END;
  ELSE
    v_level := v_key_scope;
  END IF;
  -- ANW-4: the D.I.'s mandate is the third cap.
  v_cap := public.anw__key_mandate_cap(v_di_id, p_workspace_id, p_scope_key);
  IF public.perm_rank(v_cap) < public.perm_rank(v_level) THEN
    v_level := v_cap;
  END IF;
  -- AO-S5: View only caps every key here at View.
  IF public.perm_rank(v_policy) < public.perm_rank(v_level) THEN
    v_level := v_policy;
  END IF;
  RETURN v_level;
END;
$function$;
REVOKE ALL ON FUNCTION public.module_api_key_scope(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.module_api_key_scope(uuid, text, text) TO service_role;

-- ── Asking for more than the policy allows ──────────────────────────────────

-- 20261008120000's body plus the policy (AC19, server side): in a workspace
-- whose agents are Off nothing may gain access (a new key, an Approve, a
-- connection added or widened there), and under View only nothing may gain
-- Edit. Lowering access and revoking stay open, so a paused key can still be
-- narrowed or ended.
CREATE OR REPLACE FUNCTION public.workspace_api_keys__check_scopes(
  p_workspace_id uuid,
  p_creator uuid,
  p_current jsonb,
  p_next jsonb,
  p_can_widen boolean
)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_scope record;
  v_level text;
  v_was text;
  v_cap text;
  v_label text;
  v_policy text;
  v_wsname text;
BEGIN
  IF p_next IS NULL OR jsonb_typeof(p_next) <> 'object' THEN
    RAISE EXCEPTION 'Scopes must be a module → level object.';
  END IF;
  FOR v_scope IN SELECT key, value FROM jsonb_each(p_next) LOOP
    IF v_scope.key NOT IN ('tasks','notes','calendar','email','contacts','chat','links') THEN
      RAISE EXCEPTION 'Unknown module in key scopes: %.', v_scope.key;
    END IF;
    IF jsonb_typeof(v_scope.value) <> 'string'
       OR (v_scope.value #>> '{}') NOT IN ('none','view','edit') THEN
      RAISE EXCEPTION 'Key scope for % must be none, view or edit.', v_scope.key;
    END IF;
  END LOOP;

  SELECT w.agent_policy, w.name INTO v_policy, v_wsname
    FROM public.workspaces w WHERE w.id = p_workspace_id;

  FOR v_scope IN SELECT key, value #>> '{}' AS level FROM jsonb_each(p_next) LOOP
    v_level := v_scope.level;
    v_was := CASE lower(coalesce(p_current ->> v_scope.key, 'none'))
               WHEN 'edit' THEN 'edit' WHEN 'view' THEN 'view' ELSE 'none' END;
    CONTINUE WHEN public.perm_rank(v_level) <= public.perm_rank(v_was);

    IF NOT coalesce(p_can_widen, false) THEN
      RAISE EXCEPTION 'Only the person who created this key can give it more access. You can still lower its access or revoke it.'
        USING ERRCODE = '42501';
    END IF;
    -- AO-S5: the workspace's agent policy (K5's lines, naming the workspace).
    IF v_policy IS DISTINCT FROM 'allowed' AND v_policy IS DISTINCT FROM 'view_only' THEN
      RAISE EXCEPTION 'The owner has turned agents off in %.', coalesce(v_wsname, 'this workspace')
        USING ERRCODE = '42501';
    END IF;
    IF v_policy = 'view_only' AND v_level = 'edit' THEN
      RAISE EXCEPTION 'The owner allows View only in %.', coalesce(v_wsname, 'this workspace')
        USING ERRCODE = '42501';
    END IF;
    v_cap := public.module_api_key_cap(p_workspace_id, p_creator, v_scope.key);
    IF public.perm_rank(v_level) > public.perm_rank(v_cap) THEN
      v_label := CASE v_scope.key
        WHEN 'tasks' THEN 'Tasks' WHEN 'notes' THEN 'Notes' WHEN 'calendar' THEN 'Calendar'
        WHEN 'email' THEN 'Email' WHEN 'contacts' THEN 'Contacts' WHEN 'chat' THEN 'Chat'
        ELSE 'Links' END;
      IF v_cap = 'none' THEN
        RAISE EXCEPTION 'You can''t give this key access to %: you don''t have it yourself.', v_label
          USING ERRCODE = '42501';
      END IF;
      RAISE EXCEPTION 'You can''t let this key edit %: you can only view % yourself.', v_label, v_label
        USING ERRCODE = '42501';
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys__check_scopes(uuid, uuid, jsonb, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys__check_scopes(uuid, uuid, jsonb, jsonb, boolean) TO service_role;

-- ── Owners and admins ───────────────────────────────────────────────────────

-- Who controls agents in a workspace (K6): its owner, and members whose role
-- is the built-in Admin (workspace_members.role, PERM-1's coarse tier: a
-- custom role or a personal exception never makes someone an admin). The
-- signed-in person only: an API key or an app never reaches these.
CREATE OR REPLACE FUNCTION public.workspace_agent_policy__can_set(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id AND w.deleted_at IS NULL)
     AND (public.perm_is_owner(p_workspace_id, auth.uid())
          OR EXISTS (SELECT 1 FROM public.workspace_members m
                      WHERE m.workspace_id = p_workspace_id AND m.user_id = auth.uid()
                        AND m.role IN ('owner', 'admin')))
$$;
REVOKE ALL ON FUNCTION public.workspace_agent_policy__can_set(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_agent_policy__can_set(uuid) TO service_role;

-- Set the policy. Answers {workspace_id, agent_policy, previous}.
CREATE OR REPLACE FUNCTION public.workspace_agent_policy_set(p_workspace_id uuid, p_policy text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_previous text;
BEGIN
  IF NOT public.workspace_agent_policy__can_set(p_workspace_id) THEN
    RAISE EXCEPTION 'Only owners and admins can change agents in this workspace.' USING ERRCODE = '42501';
  END IF;
  IF p_policy IS NULL OR p_policy NOT IN ('allowed','view_only','off') THEN
    RAISE EXCEPTION 'Agents can be allowed, view_only or off.' USING ERRCODE = '22023';
  END IF;
  SELECT w.agent_policy INTO v_previous FROM public.workspaces w
   WHERE w.id = p_workspace_id FOR UPDATE;
  IF v_previous IS DISTINCT FROM p_policy THEN
    UPDATE public.workspaces SET agent_policy = p_policy WHERE id = p_workspace_id;
  END IF;
  RETURN jsonb_build_object('workspace_id', p_workspace_id, 'agent_policy', p_policy, 'previous', v_previous);
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_agent_policy_set(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_agent_policy_set(uuid, text) TO authenticated, service_role;

-- K6's "Connected now": the workspace's live app connections, whoever made
-- them, newest first. `scopes` are the levels the person gave; `effective`
-- what the connector uses now (capped by the person's own access, their D.I.
-- and the policy). Expired connections and those of people no longer in the
-- workspace aren't connected, so they aren't listed. Pasted keys stay in
-- Settings → API keys.
CREATE OR REPLACE FUNCTION public.workspace_agent_connections(p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.workspace_agent_policy__can_set(p_workspace_id) THEN
    RAISE EXCEPTION 'Only owners and admins can see the agents connected to this workspace.' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'key_id', k.id,
             'connection_id', k.connection_id,
             'name', k.name,
             'client_domain', k.oauth_client_domain,
             'client_scheme', k.oauth_client_scheme,
             'connected_by', jsonb_build_object('id', k.created_by, 'name', nullif(btrim(p.display_name), '')),
             'scopes', k.scopes,
             'effective', public.module_api_key_effective_scopes(k.id),
             'created_at', k.created_at,
             'last_used_at', k.last_used_at,
             'expires_at', k.expires_at
           ) ORDER BY k.created_at DESC, k.id), '[]'::jsonb)
      FROM public.workspace_api_keys k
      LEFT JOIN public.profiles p ON p.id = k.created_by
     WHERE k.workspace_id = p_workspace_id
       AND k.oauth_client_id IS NOT NULL
       AND k.revoked_at IS NULL
       AND (k.expires_at IS NULL OR k.expires_at > now())
       AND (public.perm_is_owner(p_workspace_id, k.created_by)
            OR EXISTS (SELECT 1 FROM public.workspace_members m
                        WHERE m.workspace_id = p_workspace_id AND m.user_id = k.created_by))
  );
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_agent_connections(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_agent_connections(uuid) TO authenticated, service_role;

-- K6's Remove: ends one connection's access to this workspace only (its
-- other workspaces are their owners' to decide). Answers {id, workspace_id,
-- connection_id, remaining}: the connection's live rows left elsewhere.
CREATE OR REPLACE FUNCTION public.workspace_agent_connection_remove(p_workspace_id uuid, p_key_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.workspace_api_keys;
  v_remaining integer;
BEGIN
  IF NOT public.workspace_agent_policy__can_set(p_workspace_id) THEN
    RAISE EXCEPTION 'Only owners and admins can remove agents from this workspace.' USING ERRCODE = '42501';
  END IF;
  SELECT k.* INTO v_row FROM public.workspace_api_keys k
   WHERE k.id = p_key_id AND k.workspace_id = p_workspace_id AND k.oauth_client_id IS NOT NULL;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'That connection isn''t in this workspace.' USING ERRCODE = 'P0002';
  END IF;
  -- The connection's person+app lock, as AO-S4's Approve and Settings take
  -- it, so a Remove and a reconnect of the same connection don't cross.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'workspace_api_keys_connect_oauth:' || v_row.created_by || ':' || v_row.oauth_client_id, 0));
  UPDATE public.workspace_api_keys SET revoked_at = now()
   WHERE id = p_key_id AND revoked_at IS NULL;
  SELECT count(*) INTO v_remaining FROM public.workspace_api_keys k
   WHERE k.connection_id = v_row.connection_id AND k.created_by = v_row.created_by AND k.revoked_at IS NULL;
  RETURN jsonb_build_object('id', v_row.id, 'workspace_id', p_workspace_id,
                            'connection_id', v_row.connection_id, 'remaining', v_remaining);
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_agent_connection_remove(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_agent_connection_remove(uuid, uuid) TO authenticated, service_role;
