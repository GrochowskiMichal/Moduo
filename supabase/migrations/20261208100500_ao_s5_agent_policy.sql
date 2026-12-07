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
--   module_api_key_scope                    what every read and write check resolves: + the
--                                           policy cap, patched into the live body
--   workspace_api_keys__agent_policy_guard  no key or connection gains more than the
--                                           policy allows (a trigger: every write path)
--   workspace_agent_policy_set              owners and admins set it
--   workspace_agent_connections             owners and admins list the workspace's connections
--   workspace_agent_connection_remove       owners and admins end one connection's access here
--
-- The policy applies to pasted API keys as well as app connections: both are
-- agents acting in the workspace through the connector.
--
-- Builds on the live bodies of module_api_key_effective_scopes and
-- module_api_key_scope (20261201010000, ANW-4), and on AO-S4
-- (20261208100300). Re-runnable.

SET LOCAL lock_timeout = '5s';

DO $do$
BEGIN
  IF to_regprocedure('public.workspace_api_keys__app_connection(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'AO-S5 builds on AO-S4 (20261208100300): apply it first.';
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

-- module_api_key_scope is patched in place, not re-cut: other blocks re-cut
-- it too (ANW-15 adds a cap for runs on someone else's request), so AO-S5
-- adds its two steps to whatever body is live and keeps every cap already
-- there. Off returns none straight after the key lookup (nothing below can
-- lift it, the D.I. channel's lifted Chat mandate included); View only caps
-- the final level. The earlier returns in the body only ever lower a level
-- (ANW-4's mandate cap, ANW-15's 'view'), so they stay within View only.
-- A body without the anchors is refused, not patched blind.
DO $do$
DECLARE
  v_def  text := pg_get_functiondef('public.module_api_key_scope(uuid, text, text)'::regprocedure);
  v_decl text := E'  v_cap       text;\nBEGIN';
  v_key  text := E'  IF v_key_scope IS NULL OR v_creator IS NULL THEN\n    RETURN ''none'';\n  END IF;\n';
  v_end  text := E'  RETURN v_level;\nEND;';
  v_n    integer;
BEGIN
  IF position('AO-S5: the workspace''s agent policy' IN v_def) > 0 THEN
    RETURN;  -- already patched (a re-run)
  END IF;
  FOREACH v_n IN ARRAY ARRAY[
      (length(v_def) - length(replace(v_def, v_decl, ''))) / length(v_decl),
      (length(v_def) - length(replace(v_def, v_key, ''))) / length(v_key),
      (length(v_def) - length(replace(v_def, v_end, ''))) / length(v_end)] LOOP
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'AO-S5: module_api_key_scope''s live body changed shape; add the agent-policy cap by hand.';
    END IF;
  END LOOP;
  IF v_def ~* 'RETURN\s+''edit''' THEN
    RAISE EXCEPTION 'AO-S5: module_api_key_scope returns Edit early; add the agent-policy cap by hand.';
  END IF;
  v_def := replace(v_def, v_decl, E'  v_cap       text;\n  v_policy    text;\nBEGIN');
  v_def := replace(v_def, v_key, v_key ||
    E'  -- AO-S5: the workspace''s agent policy is the last cap. Off pauses every\n' ||
    E'  -- key here: nothing below can lift it.\n' ||
    E'  v_policy := public.workspace_agent_policy__cap(\n' ||
    E'    (SELECT w.agent_policy FROM public.workspaces w WHERE w.id = p_workspace_id));\n' ||
    E'  IF v_policy = ''none'' THEN\n' ||
    E'    RETURN ''none'';\n' ||
    E'  END IF;\n');
  v_def := replace(v_def, v_end,
    E'  -- AO-S5: View only caps every key here at View.\n' ||
    E'  IF public.perm_rank(v_policy) < public.perm_rank(v_level) THEN\n' ||
    E'    RETURN v_policy;\n' ||
    E'  END IF;\n' || v_end);
  EXECUTE v_def;
END;
$do$;
REVOKE ALL ON FUNCTION public.module_api_key_scope(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.module_api_key_scope(uuid, text, text) TO service_role;

-- ── Asking for more than the policy allows ──────────────────────────────────

-- AC19, server side: while a workspace's agents are Off no key or connection
-- there may gain access, and under View only none may gain Edit. Each row is
-- measured against its own levels before the write, so every path is covered
-- (a new key, an Approve, a workspace added in Settings, a level raised) and a
-- reconnect that restates a paused workspace's levels keeps it, paused (the
-- Approve ends any workspace it leaves out). A reconnect through a new
-- registration of the app (MCPO-5's replace) inserts a new row after ending
-- the old one in the same transaction: that new row is measured against the
-- person's connection row it replaced in the workspace, never against any
-- other key. Lowering and revoking stay open.
CREATE OR REPLACE FUNCTION public.workspace_api_keys__agent_policy_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_policy text;
  v_wsname text;
  v_scope  record;
  v_level  text;
  v_was    text;
BEGIN
  IF NEW.revoked_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT w.agent_policy, w.name INTO v_policy, v_wsname
    FROM public.workspaces w WHERE w.id = NEW.workspace_id;
  IF v_policy IS NULL OR v_policy = 'allowed' THEN
    RETURN NEW;
  END IF;
  FOR v_scope IN SELECT key, value FROM jsonb_each_text(coalesce(NEW.scopes, '{}'::jsonb)) LOOP
    v_level := CASE lower(coalesce(v_scope.value, 'none')) WHEN 'edit' THEN 'edit' WHEN 'view' THEN 'view' ELSE 'none' END;
    IF TG_OP = 'UPDATE' AND OLD.revoked_at IS NULL THEN
      v_was := CASE lower(coalesce(OLD.scopes ->> v_scope.key, 'none'))
                 WHEN 'edit' THEN 'edit' WHEN 'view' THEN 'view' ELSE 'none' END;
    ELSIF TG_OP = 'INSERT' AND NEW.oauth_client_id IS NOT NULL THEN
      -- The person's connection row here that this same transaction ended
      -- (the Approve's replace), if any.
      SELECT CASE max(CASE lower(coalesce(k.scopes ->> v_scope.key, 'none'))
                        WHEN 'edit' THEN 2 WHEN 'view' THEN 1 ELSE 0 END)
               WHEN 2 THEN 'edit' WHEN 1 THEN 'view' ELSE 'none' END
        INTO v_was
        FROM public.workspace_api_keys k
       WHERE k.created_by = NEW.created_by AND k.workspace_id = NEW.workspace_id
         AND k.oauth_client_id IS NOT NULL AND k.oauth_client_id <> NEW.oauth_client_id
         AND k.revoked_at = now();
      v_was := coalesce(v_was, 'none');
    ELSE
      v_was := 'none';
    END IF;
    CONTINUE WHEN public.perm_rank(v_level) <= public.perm_rank(v_was);
    IF v_policy = 'view_only' THEN
      CONTINUE WHEN v_level <> 'edit';
      RAISE EXCEPTION 'The owner allows View only in %.', coalesce(v_wsname, 'this workspace')
        USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION 'The owner has turned agents off in %.', coalesce(v_wsname, 'this workspace')
      USING ERRCODE = '42501';
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_api_keys__agent_policy_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys__agent_policy_guard() TO service_role;

DROP TRIGGER IF EXISTS workspace_api_keys_agent_policy ON public.workspace_api_keys;
CREATE TRIGGER workspace_api_keys_agent_policy
  BEFORE INSERT OR UPDATE OF scopes, revoked_at ON public.workspace_api_keys
  FOR EACH ROW EXECUTE FUNCTION public.workspace_api_keys__agent_policy_guard();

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
   WHERE w.id = p_workspace_id FOR NO KEY UPDATE;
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
   WHERE k.id = p_key_id AND k.workspace_id = p_workspace_id AND k.oauth_client_id IS NOT NULL
     AND k.revoked_at IS NULL;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'That connection isn''t in this workspace.' USING ERRCODE = 'P0002';
  END IF;
  -- The connection's person+app lock, as AO-S4's Approve and Settings take
  -- it, so a Remove and a reconnect of the same connection don't cross; then
  -- the row again, under it.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'workspace_api_keys_connect_oauth:' || v_row.created_by || ':' || v_row.oauth_client_id, 0));
  UPDATE public.workspace_api_keys SET revoked_at = now()
   WHERE id = p_key_id AND revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That connection isn''t in this workspace.' USING ERRCODE = 'P0002';
  END IF;
  SELECT count(*) INTO v_remaining FROM public.workspace_api_keys k
   WHERE k.connection_id = v_row.connection_id AND k.created_by = v_row.created_by AND k.revoked_at IS NULL;
  RETURN jsonb_build_object('id', v_row.id, 'workspace_id', p_workspace_id,
                            'connection_id', v_row.connection_id, 'remaining', v_remaining);
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_agent_connection_remove(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_agent_connection_remove(uuid, uuid) TO authenticated, service_role;
