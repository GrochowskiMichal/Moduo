-- RLS-2 (specs/rls-set-based.md; decision 2026-11-29 "set-based read rules",
-- docs/decisions/permissions.md): the read rules of task_completions,
-- task_relations, task_sessions, task_reminders, task_waiting and
-- task_time_entries stop calling can_access once per row. Each reaches its task
-- through `EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = <fk>)`, which runs
-- under the reader's tasks_read (RLS-1, set-based), as task_queue_read does.
-- Write rules keep can_access.
--
-- Why it answers as before:
-- - can_access('task', id, 'view') and tasks__visible(id) (its perm_actor_id
--   form; equal under RLS, where API keys never reach) are C AND (D OR B OR H)
--   in RLS-1's terms. tasks_read is B OR (C AND (D OR H)). The two differ only
--   on B AND NOT C: a task whose bucket I can open in a workspace other than
--   the task's. The preflight refuses when such a task exists, so the EXISTS
--   equals the old call row for row. A missing task answers false both ways.
-- - perm_can_view(workspace_id, 'tasks') is
--   `workspace_id IN (SELECT rls__workspace_ids('tasks'))` (RLS-1, point 2),
--   still read from the child row's own workspace_id, as before. A child filed
--   under another workspace than its task keeps both terms, so it needs no
--   refusal.
-- - `user_id = (SELECT auth.uid())` stays word for word.
-- - A relation needs both ends: one EXISTS reads both ids and wants two
--   visible rows (`HAVING count(*) = 2`), exact because CHECK
--   task_relations_not_self keeps the ends apart. One reference to tasks
--   builds tasks_read's hashed sets once per statement; two EXISTS built them
--   twice and put a point read at about 2 ms.
-- The new text calls no function whose body this file depends on beyond
-- rls__workspace_ids and tasks_read, which RLS-1 guards and its parity test
-- holds; so no md5 guard here. The preflight checks the premises the rules
-- lean on instead: tasks_read is RLS-1's set rule and tasks' only permissive
-- read rule (the EXISTS inherits whatever it says), a relation's ends differ,
-- and no task sits in a bucket of another workspace.
-- rls_set_parity_task_children.test.sql checks every row against the old
-- functions. The bucket-in-workspace premise is checked here, at apply
-- time; a later system write (share.bypass, no actor) could break it for one
-- task, and then that task's children would show to whoever can open its
-- bucket, exactly as tasks_read already shows the task itself.
-- Each fk inside an EXISTS is table-qualified: a bare name would
-- bind to tasks first if tasks ever had a column of that name.

-- Swapping a policy takes the table's ACCESS EXCLUSIVE lock: give up rather
-- than queue every Tasks read behind a long one.
SET LOCAL lock_timeout = '5s';

DO $do$
DECLARE
  v_bad bigint;
  v_tasks_read text;
BEGIN
  SELECT qual INTO v_tasks_read FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'tasks' AND policyname = 'tasks_read' AND cmd = 'SELECT';
  IF v_tasks_read IS NULL OR v_tasks_read !~ 'rls__bucket_ids\(' OR v_tasks_read ~ 'can_access\(' THEN
    RAISE EXCEPTION 'RLS-2: tasks_read is not RLS-1''s set rule (apply 20261129200000 first)';
  END IF;
  IF (SELECT count(*) FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'tasks' AND permissive = 'PERMISSIVE'
         AND cmd IN ('SELECT', 'ALL')) <> 1 THEN
    RAISE EXCEPTION 'RLS-2: tasks has a permissive read rule besides tasks_read; re-derive the child rules';
  END IF;
  -- The EXISTS inherits restrictive rules too: today only app_tokens_refused.
  IF (SELECT coalesce(array_agg(policyname::text ORDER BY policyname), '{}') FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'tasks' AND permissive = 'RESTRICTIVE')
     IS DISTINCT FROM ARRAY['app_tokens_refused'] THEN
    RAISE EXCEPTION 'RLS-2: tasks'' restrictive rules changed; re-derive the child rules';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.task_relations'::regclass AND conname = 'task_relations_not_self'
                    AND contype = 'c' AND convalidated) THEN
    RAISE EXCEPTION 'RLS-2: CHECK task_relations_not_self is gone; the relations rule counts two distinct ends';
  END IF;

  SELECT count(*) INTO v_bad
  FROM public.tasks t JOIN public.buckets b ON b.id = t.bucket_id
  WHERE b.workspace_id IS DISTINCT FROM t.workspace_id;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'RLS-2: % tasks sit in a bucket of another workspace', v_bad;
  END IF;
END
$do$;

DROP POLICY IF EXISTS task_completions_read ON public.task_completions;
CREATE POLICY task_completions_read ON public.task_completions FOR SELECT TO authenticated USING (
  workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
  AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_completions.task_id)
);

DROP POLICY IF EXISTS task_relations_read ON public.task_relations;
CREATE POLICY task_relations_read ON public.task_relations FOR SELECT TO authenticated USING (
  workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
  AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id IN (task_relations.blocker_task_id, task_relations.blocked_task_id) HAVING count(*) = 2)
);

DROP POLICY IF EXISTS task_sessions_read ON public.task_sessions;
CREATE POLICY task_sessions_read ON public.task_sessions FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_sessions.task_id)
);

DROP POLICY IF EXISTS task_reminders_read ON public.task_reminders;
CREATE POLICY task_reminders_read ON public.task_reminders FOR SELECT TO authenticated USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_reminders.task_id)
);

DROP POLICY IF EXISTS task_waiting_read ON public.task_waiting;
CREATE POLICY task_waiting_read ON public.task_waiting FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_waiting.task_id)
);

DROP POLICY IF EXISTS task_time_entries_read_own ON public.task_time_entries;
CREATE POLICY task_time_entries_read_own ON public.task_time_entries FOR SELECT TO authenticated USING (
  user_id = (SELECT auth.uid())
  AND workspace_id IN (SELECT public.rls__workspace_ids('tasks'))
  AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_time_entries.task_id)
);

-- Grants as prod holds them, minus what no rule uses: anon loses everything,
-- and authenticated loses UPDATE, TRUNCATE, REFERENCES and TRIGGER on
-- task_relations (no UPDATE policy, so RLS already refused every update;
-- TRUNCATE skips RLS). Clients only insert and delete relations.
REVOKE ALL ON public.task_completions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.task_completions TO authenticated;
GRANT ALL ON public.task_completions TO service_role;
REVOKE ALL ON public.task_relations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.task_relations TO authenticated;
GRANT ALL ON public.task_relations TO service_role;
REVOKE ALL ON public.task_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.task_sessions TO authenticated;
GRANT ALL ON public.task_sessions TO service_role;
REVOKE ALL ON public.task_reminders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.task_reminders TO authenticated;
GRANT ALL ON public.task_reminders TO service_role;
REVOKE ALL ON public.task_waiting FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.task_waiting TO authenticated;
GRANT ALL ON public.task_waiting TO service_role;
REVOKE ALL ON public.task_time_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.task_time_entries TO authenticated;
GRANT ALL ON public.task_time_entries TO service_role;
