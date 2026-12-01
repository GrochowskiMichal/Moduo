-- Security: a lease never tells a D.I. about an item its person can't see.
--
-- 20261201045000_anw_leases.sql refused on another D.I.'s live lease ("Held by
-- D.I. <Person> until HH:MM UTC.") before anything checked that the caller can
-- see the item, in two places:
--   * anw__lease_mine (anw_op_lease_heartbeat, anw_op_lease_release), and
--   * tasks_op__guard, which takes the lease before its callers' own
--     "Task not found" visibility check.
-- So a D.I. could probe an item id it can't see and learn that it exists and
-- which D.I. holds it. Now an item the caller's person can't see answers
-- exactly as an unheld one: heartbeat P0002, release false, a task op
-- "Task not found in this workspace.". The calling D.I.'s own lease on an item
-- it lost sight of can still be released (it names nothing new).
--
-- Unchanged and already safe: anw_my_leases filters on can_access;
-- calendar_op__guard_event reads only the actor's own events before the touch;
-- the row trigger anw__lease_on_write runs on the write itself, after each op's
-- own visibility check. Bodies from 20261201045000 (the latest). Re-runnable.

-- ── anw__lease_mine: visibility before the refusal ──────────────────────────
CREATE OR REPLACE FUNCTION public.anw__lease_mine(p_workspace_id uuid, p_entity_type text, p_entity_id uuid)
 RETURNS public.anw_leases
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di uuid := public.perm_di_id();
  v_visible boolean;
  l public.anw_leases;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_di IS NULL THEN
    RAISE EXCEPTION 'Only a D.I. holds leases.' USING ERRCODE = '42501';
  END IF;
  IF p_entity_type IS NULL OR p_entity_type NOT IN ('task', 'event') THEN
    RAISE EXCEPTION 'A lease is on a task or an event.' USING ERRCODE = '22023';
  END IF;
  -- Visibility first: an item the person can't see answers as unheld.
  v_visible := p_entity_id IS NOT NULL
    AND public.can_access(p_entity_type, p_entity_id, 'view', public.perm_actor_id());
  SELECT * INTO l FROM public.anw_leases
   WHERE workspace_id = p_workspace_id AND entity_type = p_entity_type AND entity_id = p_entity_id
     AND released_at IS NULL
     AND (v_visible OR di_id = v_di)
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF l.expires_at <= now() THEN
    UPDATE public.anw_leases SET released_at = now() WHERE id = l.id;
    RETURN NULL;
  END IF;
  IF l.di_id <> v_di THEN
    PERFORM public.anw__lease_refuse(l);
  END IF;
  RETURN l;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__lease_mine(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__lease_mine(uuid, text, uuid) TO service_role;

-- ── tasks_op__guard: no lease (nor refusal) on a task the caller can't see ──
-- Its callers answer "Task not found in this workspace." for such a task right
-- after the guard; skipping the touch lets them. Checked only for a D.I.
-- (anw__lease_touch is a no-op otherwise), so a person's ops pay nothing.
CREATE OR REPLACE FUNCTION public.tasks_op__guard(p_workspace_id uuid, p_task_id uuid)
RETURNS public.tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t public.tasks;
BEGIN
  IF public.tasks_module_permission(p_workspace_id) NOT IN ('edit', 'admin') THEN
    RAISE EXCEPTION 'You don''t have edit access to Tasks in this workspace.';
  END IF;
  SELECT * INTO t FROM public.tasks
    WHERE id = p_task_id AND workspace_id = p_workspace_id AND deleted_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found in this workspace.';
  END IF;
  -- ANW-5: a D.I. takes the task's lease (refused while another D.I. holds it),
  -- only on a task its person can see.
  IF public.perm_di_id() IS NOT NULL
     AND public.can_access('task', t.id, 'view', public.perm_actor_id()) THEN
    PERFORM public.anw__lease_touch(p_workspace_id, 'task', t.id);
  END IF;
  RETURN t;
END;
$$;

REVOKE ALL ON FUNCTION public.tasks_op__guard(uuid, uuid) FROM PUBLIC, anon, authenticated;
