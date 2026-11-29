-- RLS-1 (specs/rls-set-based.md; decision 2026-11-29 "set-based read rules",
-- docs/decisions/permissions.md): the read rules of tasks, buckets, sections,
-- project_statuses and areas stop calling can_access and friends once per row.
-- Six definer helpers return the reader's sets (workspaces, buckets, granted
-- tasks, areas) and each policy tests membership with an uncorrelated
-- `col IN (SELECT …)`, which Postgres hashes once per statement. Visibility is
-- the same as before; write policies keep can_access.

-- Swapping a policy takes the table's ACCESS EXCLUSIVE lock: give up rather
-- than queue every Tasks read behind a long one.
SET LOCAL lock_timeout = '5s';

-- Refuse when the rules' premises no longer hold: the task rule assumes a
-- task's bucket lives in the task's workspace, and every rule is derived from
-- the function bodies below.
DO $do$
DECLARE
  v_bad bigint;
BEGIN
  SELECT count(*) INTO v_bad
  FROM public.tasks t JOIN public.buckets b ON b.id = t.bucket_id
  WHERE b.workspace_id IS DISTINCT FROM t.workspace_id;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'RLS-1: % tasks sit in a bucket of another workspace', v_bad;
  END IF;

  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.can_access(text,uuid,text,uuid)'::regprocedure)
       IS DISTINCT FROM '1d54e2ad8f3bcf1d1149437d3ff18b4f'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.perm_ceiling_rank(uuid,uuid,text)'::regprocedure)
       IS DISTINCT FROM 'e60c2348e1f679d0d64be5a905ed5cf4'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.share_direct_rank(text,uuid,uuid)'::regprocedure)
       IS DISTINCT FROM '4926bc14e0c90621fa975562ee97b558'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.areas__visible_to(uuid,uuid)'::regprocedure)
       IS DISTINCT FROM '79059b93eca93dde0c89923cfc33247c'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.projects__visible_to(uuid,uuid)'::regprocedure)
       IS DISTINCT FROM '99b7b335332689f43507b4071b033600'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.perm_user_has(uuid,uuid,text)'::regprocedure)
       IS DISTINCT FROM 'f1b289c61738c6f40a38603a139a550a'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.perm_is_owner(uuid,uuid)'::regprocedure)
       IS DISTINCT FROM '242eb600cd0de571690e62c2fa4af2ac'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.grant_level_rank(text)'::regprocedure)
       IS DISTINCT FROM '7411ed28cc0f807553dd0a2485be4930'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.perm_can_view(uuid,text)'::regprocedure)
       IS DISTINCT FROM '7b8e2a59f4514b7f3b7427fdcc3c3cb1' THEN
    RAISE EXCEPTION 'RLS-1: an access function changed since the read rules were derived; re-derive them';
  END IF;
END
$do$;

-- Workspaces where my ceiling for the module is at least view
-- (perm_ceiling_rank(ws, me, p_module) >= 2).
CREATE OR REPLACE FUNCTION public.rls__workspace_ids(p_module text)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
  SELECT w.id FROM public.workspaces w
  WHERE w.owner_id = public.perm_actor_id() AND w.deleted_at IS NULL
  UNION
  SELECT m.workspace_id FROM public.workspace_members m
  WHERE m.user_id = public.perm_actor_id() AND (p_module || '.view') = ANY (m.perms)
$$;

-- Set form of tasks_module_can_access_workspace.
CREATE OR REPLACE FUNCTION public.rls__member_workspace_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
  SELECT w.id FROM public.workspaces w
  WHERE w.owner_id = public.perm_actor_id() AND w.deleted_at IS NULL
  UNION
  SELECT m.workspace_id FROM public.workspace_members m
  WHERE m.user_id = public.perm_actor_id()
$$;

-- Set form of can_access('bucket', id, 'view').
CREATE OR REPLACE FUNCTION public.rls__bucket_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
  SELECT b.id FROM public.buckets b
  WHERE b.workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
    AND (b.owner_id = public.perm_actor_id()
         OR (NOT b.is_system AND EXISTS (
               SELECT 1 FROM public.resource_grants g
               WHERE g.resource_type = 'bucket' AND g.resource_id = b.id
                 AND g.level IN ('view', 'edit', 'full')
                 AND ((g.subject_type = 'member' AND g.subject_id = public.perm_actor_id())
                      OR g.subject_type = 'workspace'))))
$$;

CREATE OR REPLACE FUNCTION public.rls__system_bucket_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
  SELECT b.id FROM public.buckets b
  WHERE b.is_system AND b.workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
$$;

-- Tasks holding a view-or-better grant to me or to the workspace, checked
-- against the task's own workspace. Two branches, so neither reads every
-- tenant's task grants: mine come through resource_grants_subject_idx (every
-- assigned task holds an assignee grant), workspace grants through the small
-- partial index below.
CREATE INDEX IF NOT EXISTS resource_grants_task_workspace_idx
  ON public.resource_grants (resource_id)
  WHERE resource_type = 'task' AND subject_type = 'workspace';

CREATE OR REPLACE FUNCTION public.rls__granted_task_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
  SELECT t.id FROM public.resource_grants g
  JOIN public.tasks t ON t.id = g.resource_id
  WHERE g.subject_id = public.perm_actor_id() AND g.subject_type = 'member'
    AND g.resource_type = 'task' AND g.level IN ('view', 'edit', 'full')
    AND t.workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
  UNION
  -- Each task by its key: a join here plans as a scan of every task.
  SELECT g.resource_id FROM public.resource_grants g
  WHERE g.resource_type = 'task' AND g.subject_type = 'workspace'
    AND g.level IN ('view', 'edit', 'full')
    AND (SELECT t.workspace_id FROM public.tasks t WHERE t.id = g.resource_id)
        IN (SELECT public.rls__workspace_ids('tasks'))
$$;

CREATE OR REPLACE FUNCTION public.rls__area_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' ROWS 50
AS $$
  SELECT b.area_id FROM public.buckets b
  WHERE b.area_id IS NOT NULL AND b.deleted_at IS NULL
    AND b.id IN (SELECT public.rls__bucket_ids())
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

-- Old rule: can_access('task', id) OR can_access('bucket', bucket_id). Its set
-- form is B OR (C AND (D OR H)), given a task's bucket is in its workspace:
-- B the bucket is one I can open, C the workspace is one I can read Tasks in,
-- D the task is shared with me, H I made it and handed it, unfiled, to
-- someone's system Inbox (TV-D13 20a).
DROP POLICY IF EXISTS tasks_read ON public.tasks;
CREATE POLICY tasks_read ON public.tasks FOR SELECT TO authenticated USING (
  bucket_id IN (SELECT public.rls__bucket_ids())
  OR (workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
      AND (id IN (SELECT public.rls__granted_task_ids())
           OR (owner_id = (SELECT auth.uid()) AND NOT coalesce(creator_unknown, false)
               AND bucket_id IN (SELECT public.rls__system_bucket_ids()))))
);

DROP POLICY IF EXISTS buckets_read ON public.buckets;
CREATE POLICY buckets_read ON public.buckets FOR SELECT TO authenticated USING (
  id IN (SELECT public.rls__bucket_ids())
  OR (owner_id = (SELECT auth.uid()) AND workspace_id IN (SELECT public.rls__workspace_ids('tasks')))
);

DROP POLICY IF EXISTS sections_read ON public.sections;
CREATE POLICY sections_read ON public.sections FOR SELECT TO authenticated USING (
  workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
  AND project_id IN (SELECT public.rls__bucket_ids())
);

DROP POLICY IF EXISTS project_statuses_read ON public.project_statuses;
CREATE POLICY project_statuses_read ON public.project_statuses FOR SELECT TO authenticated USING (
  workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
  AND (project_id IS NULL OR project_id IN (SELECT public.rls__bucket_ids()))
);

DROP POLICY IF EXISTS areas_read ON public.areas;
CREATE POLICY areas_read ON public.areas FOR SELECT TO authenticated USING (
  workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
  AND (shared OR created_by = (SELECT auth.uid())
       OR (deleted_at IS NOT NULL AND deleted_by = (SELECT auth.uid()))
       OR id IN (SELECT public.rls__area_ids()))
);

REVOKE ALL ON public.tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;
GRANT ALL ON public.tasks TO service_role;
REVOKE ALL ON public.buckets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.buckets TO authenticated;
GRANT ALL ON public.buckets TO service_role;
REVOKE ALL ON public.sections FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.sections TO authenticated;
GRANT ALL ON public.sections TO service_role;
REVOKE ALL ON public.project_statuses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.project_statuses TO authenticated;
GRANT ALL ON public.project_statuses TO service_role;
REVOKE ALL ON public.areas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.areas TO authenticated;
GRANT ALL ON public.areas TO service_role;
