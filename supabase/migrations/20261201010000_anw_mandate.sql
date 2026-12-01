-- ANW-4 (specs/anw-v1.md decision 8, AC5): the mandate caps a bound key.
--
-- A key bound to a D.I. (workspace_api_keys.di_id, ANW-3) gets, per module,
-- the lowest of its own scope, its person's access and its D.I.'s mandate:
-- act → edit, pencil → view, watch → view. Pencil writes become proposals in
-- the connector (ANW-8); until then, and for any other caller, they're refused.
--
-- Modules without a mandate: Email reads only (external effects are never in
-- a D.I.'s hands, decision 26), Links (the spine: links and comments across
-- modules) follow the D.I.'s lowest mandate level.
--
-- A paused or revoked D.I. stops its keys: every module is 'none', also while
-- ANW is off. While ANW is off the binding is otherwise dormant (perm_di_id),
-- so the mandate doesn't cap and the key acts as its person.
--
-- Both cap points move together: module_api_key_effective_scopes (what the
-- connector lists) and module_api_key_scope (what every write trigger and
-- read gate sees). Redefined from their latest bodies,
-- 20261010090000_api_key_expiry_in_sql.sql. Re-runnable.

-- ── anw__key_mandate_cap ────────────────────────────────────────────────────

-- The most a key bound to p_di_id may have in one scope module: 'edit' (no
-- cap), 'view' or 'none'.
CREATE OR REPLACE FUNCTION public.anw__key_mandate_cap(p_di_id uuid, p_workspace_id uuid, p_scope_key text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_state   text;
  v_mandate jsonb;
  v_level   text;
BEGIN
  IF p_di_id IS NULL THEN
    RETURN 'edit';
  END IF;
  SELECT d.state, d.mandate INTO v_state, v_mandate
    FROM public.delegated_identities d WHERE d.id = p_di_id;
  IF v_state IS DISTINCT FROM 'active' THEN
    RETURN 'none';
  END IF;
  IF NOT public.anw__workspace_enabled(p_workspace_id) THEN
    RETURN 'edit';
  END IF;
  v_level := CASE p_scope_key
    WHEN 'email' THEN 'watch'
    WHEN 'links' THEN (
      SELECT CASE min(CASE e.value WHEN 'act' THEN 2 WHEN 'pencil' THEN 1 ELSE 0 END)
               WHEN 2 THEN 'act' WHEN 1 THEN 'pencil' ELSE 'watch' END
        FROM jsonb_each_text(v_mandate) e)
    ELSE v_mandate ->> p_scope_key
  END;
  RETURN CASE v_level WHEN 'act' THEN 'edit' ELSE 'view' END;
END;
$function$;

COMMENT ON FUNCTION public.anw__key_mandate_cap(uuid, uuid, text) IS
  'ANW-4: the most a key bound to this D.I. may have in a scope module (edit = no cap). Paused/revoked → none; ANW off → no cap.';

REVOKE ALL ON FUNCTION public.anw__key_mandate_cap(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__key_mandate_cap(uuid, uuid, text) TO service_role;

-- ── module_api_key_effective_scopes ─────────────────────────────────────────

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
BEGIN
  SELECT * INTO k FROM public.workspace_api_keys
    WHERE id = p_key_id AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > now());
  IF k.id IS NULL THEN
    RETURN v_out;
  END IF;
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
    v_out := v_out || jsonb_build_object(v_scope.key, v_level);
  END LOOP;
  RETURN v_out;
END;
$function$;

-- ── module_api_key_scope ────────────────────────────────────────────────────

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
BEGIN
  SELECT CASE lower(coalesce(k.scopes ->> p_scope_key, 'none'))
           WHEN 'edit' THEN 'edit'
           WHEN 'view' THEN 'view'
           ELSE 'none'
         END,
         k.created_by,
         k.di_id
    INTO v_key_scope, v_creator, v_di_id
    FROM public.workspace_api_keys k
   WHERE k.id = public.module_api_key_id()
     AND k.workspace_id = p_workspace_id
     AND k.revoked_at IS NULL
     AND (k.expires_at IS NULL OR k.expires_at > now());

  IF v_key_scope IS NULL OR v_creator IS NULL THEN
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
    RETURN v_cap;
  END IF;
  RETURN v_level;
END;
$function$;

-- ── anw_key_di ──────────────────────────────────────────────────────────────

-- The D.I. a key is bound to, for the connector's KeyContext.di: id, name
-- ("D.I. <first name>"), person (the name without "D.I. "), state and
-- mandate; NULL for an unbound or unknown key. A paused or revoked D.I. is
-- still answered, so the connector can refuse its keys by name. Refused
-- like every anw_* function while ANW is off in the key's workspace.
CREATE OR REPLACE FUNCTION public.anw_key_di(p_key_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ws   uuid;
  v_di   public.delegated_identities;
  v_name text;
BEGIN
  SELECT k.workspace_id INTO v_ws FROM public.workspace_api_keys k WHERE k.id = p_key_id;
  IF v_ws IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM public.anw__guard(v_ws);
  SELECT d.* INTO v_di
    FROM public.workspace_api_keys k
    JOIN public.delegated_identities d ON d.id = k.di_id AND d.workspace_id = k.workspace_id
   WHERE k.id = p_key_id;
  IF v_di.id IS NULL THEN
    RETURN NULL;
  END IF;
  v_name := public.anw__di_name(v_di.principal_id, v_di.workspace_id);
  RETURN jsonb_build_object(
    'id', v_di.id,
    'name', v_name,
    'person', regexp_replace(v_name, '^D\.I\. ', ''),
    'state', v_di.state,
    'mandate', v_di.mandate);
END;
$function$;

COMMENT ON FUNCTION public.anw_key_di(uuid) IS
  'ANW-4: the D.I. this key is bound to (id, name, person, state, mandate), or NULL. The MCP connector loads it into KeyContext.di. Service role only.';

REVOKE ALL ON FUNCTION public.anw_key_di(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_key_di(uuid) TO service_role;
