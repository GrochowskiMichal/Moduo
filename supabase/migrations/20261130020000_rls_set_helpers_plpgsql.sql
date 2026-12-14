-- RLS-2 follow-up (specs/rls-set-based.md): RLS-1's six rls__* set helpers,
-- same answers, rewritten so a one-row read stops paying for them.
--
-- Why: a read rule builds each helper's set once per statement, so a whole
-- read is cheap, but a one-row read (and every Realtime check, one per change
-- per subscriber) pays the build in full. Profiled at 10k tasks, the SQL
-- helpers cost 0.1–0.9 ms each, for two reasons:
-- - A LANGUAGE sql SECURITY DEFINER function with SET search_path is never
--   inlined, and its body is planned again on every statement. plpgsql keeps
--   its plans for the session.
-- - perm_actor_id() (itself definer + SET, so never inlined) ran once per row
--   scanned. Now it is read once per call, as is the reader's workspace list.
-- Measured on the same 10k world (no task grants, as prod has): a visible task
-- 0.50 → 0.18 ms (0.29 ms under the old per-row rule), a hidden one
-- 0.98 → 0.28 ms; whole reads 8–19 → 4–13 ms.
--
-- Each body is RLS-1's query word for word, with perm_actor_id() replaced by
-- v_me and rls__workspace_ids('tasks') by v_ws where a helper read it.
-- A NULL actor still answers no rows: v_me matches no owner, member or grant,
-- and v_ws comes back empty. rls_set_helpers.test.sql and both
-- rls_set_parity_*.test.sql files hold the answers.

DO $do$
DECLARE
  r record;
BEGIN
  -- Refuse when a helper changed since RLS-1 (a re-run finds them plpgsql).
  FOR r IN
    SELECT v.sig, v.md5, p.prosrc, l.lanname
    FROM (VALUES
      ('public.rls__workspace_ids(text)', 'a3f101e4dd9ee0c88083f6830585db42'),
      ('public.rls__member_workspace_ids()', '0a7f274c6cd78ec299179976077800d5'),
      ('public.rls__bucket_ids()', 'afdd0ebd87c252553a44a96c9c5a6f52'),
      ('public.rls__system_bucket_ids()', 'c888901c79b5952d82d5360385c05761'),
      ('public.rls__granted_task_ids()', '03b69bc1c5612fca4822e9de948f2337'),
      ('public.rls__area_ids()', '6449ae98ee8e1fc32c11638444836b58')
    ) AS v(sig, md5)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(v.sig)
    LEFT JOIN pg_language l ON l.oid = p.prolang
  LOOP
    IF r.prosrc IS NULL THEN
      RAISE EXCEPTION 'RLS helpers: % is missing (apply 20261129200000 first)', r.sig;
    END IF;
    IF r.lanname = 'sql' AND md5(r.prosrc) IS DISTINCT FROM r.md5 THEN
      RAISE EXCEPTION 'RLS helpers: % changed since RLS-1; re-derive this file from its live body', r.sig;
    END IF;
  END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION public.rls__workspace_ids(p_module text)
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
BEGIN
  RETURN QUERY
    SELECT w.id FROM public.workspaces w
    WHERE w.owner_id = v_me AND w.deleted_at IS NULL
    UNION
    SELECT m.workspace_id FROM public.workspace_members m
    WHERE m.user_id = v_me AND (p_module || '.view') = ANY (m.perms);
END
$$;

CREATE OR REPLACE FUNCTION public.rls__member_workspace_ids()
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
BEGIN
  RETURN QUERY
    SELECT w.id FROM public.workspaces w
    WHERE w.owner_id = v_me AND w.deleted_at IS NULL
    UNION
    SELECT m.workspace_id FROM public.workspace_members m
    WHERE m.user_id = v_me;
END
$$;

CREATE OR REPLACE FUNCTION public.rls__bucket_ids()
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_ws uuid[] := ARRAY(SELECT public.rls__workspace_ids('tasks'));
BEGIN
  RETURN QUERY
    SELECT b.id FROM public.buckets b
    WHERE b.workspace_id = ANY (v_ws)
      AND (b.owner_id = v_me
           OR (NOT b.is_system AND EXISTS (
                 SELECT 1 FROM public.resource_grants g
                 WHERE g.resource_type = 'bucket' AND g.resource_id = b.id
                   AND g.level IN ('view', 'edit', 'full')
                   AND ((g.subject_type = 'member' AND g.subject_id = v_me)
                        OR g.subject_type = 'workspace'))));
END
$$;

CREATE OR REPLACE FUNCTION public.rls__system_bucket_ids()
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
DECLARE
  v_ws uuid[] := ARRAY(SELECT public.rls__workspace_ids('tasks'));
BEGIN
  RETURN QUERY
    SELECT b.id FROM public.buckets b
    WHERE b.is_system AND b.workspace_id = ANY (v_ws);
END
$$;

CREATE OR REPLACE FUNCTION public.rls__granted_task_ids()
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_ws uuid[] := ARRAY(SELECT public.rls__workspace_ids('tasks'));
BEGIN
  RETURN QUERY
    SELECT t.id FROM public.resource_grants g
    JOIN public.tasks t ON t.id = g.resource_id
    WHERE g.subject_id = v_me AND g.subject_type = 'member'
      AND g.resource_type = 'task' AND g.level IN ('view', 'edit', 'full')
      AND t.workspace_id = ANY (v_ws)
    UNION
    -- Each task by its key: a join here plans as a scan of every task.
    SELECT g.resource_id FROM public.resource_grants g
    WHERE g.resource_type = 'task' AND g.subject_type = 'workspace'
      AND g.level IN ('view', 'edit', 'full')
      AND (SELECT t.workspace_id FROM public.tasks t WHERE t.id = g.resource_id) = ANY (v_ws);
END
$$;

CREATE OR REPLACE FUNCTION public.rls__area_ids()
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
BEGIN
  RETURN QUERY
    SELECT b.area_id FROM public.buckets b
    WHERE b.area_id IS NOT NULL AND b.deleted_at IS NULL
      AND b.id IN (SELECT public.rls__bucket_ids());
END
$$;

REVOKE ALL ON FUNCTION public.rls__workspace_ids(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rls__member_workspace_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rls__bucket_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rls__system_bucket_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rls__granted_task_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rls__area_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rls__workspace_ids(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rls__member_workspace_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rls__bucket_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rls__system_bucket_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rls__granted_task_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rls__area_ids() TO authenticated, service_role;
