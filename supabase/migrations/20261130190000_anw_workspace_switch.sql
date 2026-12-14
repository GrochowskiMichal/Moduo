-- ANW-1 (specs/anw-v1.md decisions 1-4): the per-workspace ANW switch.
--
-- One row in workspace_features turns ANW on for a workspace; no row means
-- off. Only the service role reads or writes the table (the operator command
-- scripts/anw/enable.ts, the connector). Every ANW server function calls
-- anw__guard(ws) first; the app reads anw_workspace_enabled(ws), which answers
-- only a member of the workspace or the service role. Turning ANW off deletes
-- the switch row only, so every other ANW row stays for when it comes back on.

CREATE TABLE IF NOT EXISTS public.workspace_features (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  feature text NOT NULL CONSTRAINT workspace_features_feature_check CHECK (feature IN ('anw')),
  enabled_at timestamptz NOT NULL DEFAULT now(),
  note text,
  PRIMARY KEY (workspace_id, feature)
);

COMMENT ON TABLE public.workspace_features IS
  'Per-workspace feature switches flipped by an operator (ANW-1): a row means the feature is on. feature is WORKSPACE_FEATURES in contracts. Service role only.';

ALTER TABLE public.workspace_features ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_features FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_features TO service_role;

-- The switch itself: a row and a live workspace. Internal; callers check
-- membership or the key first.
CREATE OR REPLACE FUNCTION public.anw__workspace_enabled(p_workspace_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN EXISTS (
    SELECT 1
      FROM public.workspace_features f
      JOIN public.workspaces w ON w.id = f.workspace_id
     WHERE f.workspace_id = p_workspace_id
       AND f.feature = 'anw'
       AND w.deleted_at IS NULL
  );
END;
$function$;

COMMENT ON FUNCTION public.anw__workspace_enabled(uuid) IS
  'ANW is on for this workspace (a workspace_features row, workspace not deleted). Internal: the service role only.';

REVOKE ALL ON FUNCTION public.anw__workspace_enabled(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__workspace_enabled(uuid) TO service_role;

-- Every ANW server function calls this first.
CREATE OR REPLACE FUNCTION public.anw__guard(p_workspace_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.anw__workspace_enabled(p_workspace_id) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
END;
$function$;

COMMENT ON FUNCTION public.anw__guard(uuid) IS
  'Refuses with "Not available in this workspace." (42501) unless ANW is on for the workspace. Every anw_* function calls it first. The service role only.';

REVOKE ALL ON FUNCTION public.anw__guard(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__guard(uuid) TO service_role;

-- What the app reads (the connector reads the table with the service role).
CREATE OR REPLACE FUNCTION public.anw_workspace_enabled(p_workspace_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := auth.uid();
BEGIN
  IF (nullif(coalesce(current_setting('request.jwt.claims', true), ''), '')::jsonb ->> 'role') IS DISTINCT FROM 'service_role'
     AND (v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me)) THEN
    RETURN false;
  END IF;
  RETURN public.anw__workspace_enabled(p_workspace_id);
END;
$function$;

COMMENT ON FUNCTION public.anw_workspace_enabled(uuid) IS
  'ANW is on for this workspace (ANW-1). Answers only for a member of the workspace (owner or workspace_members row) or the service role; false for anyone else.';

REVOKE ALL ON FUNCTION public.anw_workspace_enabled(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_workspace_enabled(uuid) TO authenticated, service_role;
