-- ANW-5 (specs/anw-v1.md decision 9, AC7, AC8): leases.
--
-- A D.I. writing a task or calendar event holds that item's lease for the
-- workspace's lease length (anw_workspace_state.lease_minutes, default 15),
-- renewed by each write or heartbeat. Another D.I.'s write is refused with
-- 55P03 "Held by D.I. <Person> until HH:MM UTC."; a person (or an unbound key)
-- is never refused and takes no lease. An expired lease is released on the
-- next touch, and by a reaper every minute (AC8). Release is an UPDATE of
-- released_at, never a DELETE (the history stays; realtime sees an update).
--
-- Where the lease is taken: the latest tasks_op__guard and
-- calendar_op__guard_event (spec decision 9), and row triggers on tasks and
-- calendar_events for every write path that doesn't pass a guard
-- (tasks_op_update, creates, deletes). Both are no-ops unless perm_di_id() is
-- set, i.e. the caller is a key bound to a D.I. while ANW is on.
--
-- Vocabulary (contracts/vocabularies.ts, drift-gated): ANW_LEASE_ENTITY_TYPES.
-- Re-runnable.

-- ── The workspace's lease length ────────────────────────────────────────────

-- One row per ANW workspace for workspace-wide ANW state (spec decision 27:
-- later blocks add paused_all_at and the owner/admin op). Service role only.
CREATE TABLE IF NOT EXISTS public.anw_workspace_state (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  lease_minutes integer NOT NULL DEFAULT 15 CONSTRAINT anw_workspace_state_lease_minutes_check
    CHECK (lease_minutes BETWEEN 5 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.anw_workspace_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.anw_workspace_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.anw_workspace_state TO service_role;

COMMENT ON TABLE public.anw_workspace_state IS
  'ANW workspace-wide state (spec decision 27). lease_minutes (5–120, default 15) is how long a D.I.''s lease runs (ANW-5). No client access yet.';

-- ── anw_leases ──────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.anw_leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  entity_type text NOT NULL CONSTRAINT anw_leases_entity_type_check CHECK (entity_type IN ('task','event')),
  entity_id uuid NOT NULL,
  di_id uuid NOT NULL REFERENCES public.delegated_identities(id) ON DELETE CASCADE,
  taken_at timestamptz NOT NULL DEFAULT now(),
  renewed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  released_at timestamptz
);

-- One live lease per item.
CREATE UNIQUE INDEX IF NOT EXISTS anw_leases_live
  ON public.anw_leases (entity_type, entity_id) WHERE released_at IS NULL;
-- The reaper's scan and the Board's "leases held".
CREATE INDEX IF NOT EXISTS anw_leases_live_expiry
  ON public.anw_leases (expires_at) WHERE released_at IS NULL;
CREATE INDEX IF NOT EXISTS anw_leases_workspace_live
  ON public.anw_leases (workspace_id) WHERE released_at IS NULL;
CREATE INDEX IF NOT EXISTS anw_leases_di ON public.anw_leases (di_id);

ALTER TABLE public.anw_leases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.anw_leases FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.anw_leases TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.anw_leases TO service_role;

-- A member of a workspace with ANW on reads the leases on the items they can
-- see (ANW-6 shows them on the item); nobody else. A lease names its item, so
-- it is never more visible than the item. Writes are definer only.
DROP POLICY IF EXISTS anw_leases_select ON public.anw_leases;
CREATE POLICY anw_leases_select ON public.anw_leases
  FOR SELECT TO authenticated
  USING (public.anw_workspace_enabled(workspace_id)
         AND public.perm_can_see_entity(workspace_id, entity_type, entity_id));

COMMENT ON TABLE public.anw_leases IS
  'ANW-5: a D.I.''s lease on a task or calendar event. One live row (released_at IS NULL) per item; released by UPDATE, never deleted (except by cascade).';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                 WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                   AND tablename = 'anw_leases') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.anw_leases;
  END IF;
END;
$$;

-- An app's OAuth token reaches nothing but the connector (MCPO-1,
-- 20261022230000_app_token_lockout.sql): Realtime reads through each
-- subscriber's RLS, so the published table takes the restrictive policy too.
DROP POLICY IF EXISTS app_tokens_refused ON public.anw_leases;
CREATE POLICY app_tokens_refused ON public.anw_leases AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.request_app_client_id()) IS NULL)
  WITH CHECK ((SELECT public.request_app_client_id()) IS NULL);

-- ── Internal: the refusal ───────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw__lease_refuse(p_lease public.anw_leases)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_name text;
BEGIN
  SELECT public.anw__di_name(d.principal_id, d.workspace_id) INTO v_name
    FROM public.delegated_identities d WHERE d.id = p_lease.di_id;
  RAISE EXCEPTION 'Held by % until % UTC.', coalesce(v_name, 'another D.I.'),
      to_char(p_lease.expires_at AT TIME ZONE 'UTC', 'HH24:MI')
    USING ERRCODE = '55P03',
          DETAIL = json_build_object('di_id', p_lease.di_id, 'expires_at', p_lease.expires_at)::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__lease_refuse(public.anw_leases) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__lease_refuse(public.anw_leases) TO service_role;

-- ── anw__lease_touch ────────────────────────────────────────────────────────

-- Take or renew the calling D.I.'s lease on an item; NULL (and nothing done)
-- when the caller isn't a D.I. Under a row lock it releases an expired lease,
-- refuses one another D.I. holds, or takes/extends it to the lease length.
CREATE OR REPLACE FUNCTION public.anw__lease_touch(p_workspace_id uuid, p_entity_type text, p_entity_id uuid)
 RETURNS public.anw_leases
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di uuid := public.perm_di_id();
  v_minutes integer;
  v_live boolean;
  l public.anw_leases;
BEGIN
  IF v_di IS NULL OR p_entity_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT s.lease_minutes INTO v_minutes FROM public.anw_workspace_state s WHERE s.workspace_id = p_workspace_id;
  v_minutes := coalesce(v_minutes, 15);

  FOR i IN 1..2 LOOP
    SELECT * INTO l FROM public.anw_leases
     WHERE entity_type = p_entity_type AND entity_id = p_entity_id AND released_at IS NULL
     FOR UPDATE;
    v_live := FOUND;
    IF v_live AND l.expires_at <= now() THEN
      UPDATE public.anw_leases SET released_at = now() WHERE id = l.id;
      v_live := false;
    END IF;
    IF v_live THEN
      IF l.di_id <> v_di THEN
        PERFORM public.anw__lease_refuse(l);
      END IF;
      UPDATE public.anw_leases
         SET expires_at = now() + make_interval(mins => v_minutes), renewed_at = now()
       WHERE id = l.id
      RETURNING * INTO l;
      RETURN l;
    END IF;
    INSERT INTO public.anw_leases (workspace_id, entity_type, entity_id, di_id, expires_at)
    VALUES (p_workspace_id, p_entity_type, p_entity_id, v_di, now() + make_interval(mins => v_minutes))
    ON CONFLICT (entity_type, entity_id) WHERE released_at IS NULL DO NOTHING
    RETURNING * INTO l;
    IF FOUND THEN
      RETURN l;
    END IF;
    -- Lost the race to a concurrent taker: read its lease again (once).
  END LOOP;
  RAISE EXCEPTION 'This item is busy. Try again.' USING ERRCODE = '55P03';
END;
$function$;

COMMENT ON FUNCTION public.anw__lease_touch(uuid, text, uuid) IS
  'ANW-5 (decision 9): take or renew the calling D.I.''s lease on a task or event; refuses another D.I.''s live lease (55P03 "Held by D.I. <Person> until HH:MM UTC."). A no-op unless perm_di_id() is set. The service role only.';

REVOKE ALL ON FUNCTION public.anw__lease_touch(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__lease_touch(uuid, text, uuid) TO service_role;

-- ── The guards (latest bodies: 20260612150000 and 20261006180000) ───────────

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
  -- ANW-5: a D.I. takes the task's lease (refused while another D.I. holds it).
  PERFORM public.anw__lease_touch(p_workspace_id, 'task', t.id);
  RETURN t;
END;
$$;

REVOKE ALL ON FUNCTION public.tasks_op__guard(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.calendar_op__guard_event(
  p_workspace_id uuid,
  p_event_id uuid,
  p_native_only boolean DEFAULT true
)
RETURNS public.calendar_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e public.calendar_events;
BEGIN
  PERFORM public.calendar_op__guard(p_workspace_id);
  SELECT * INTO e FROM public.calendar_events
    WHERE id = p_event_id AND workspace_id = p_workspace_id AND deleted_at IS NULL
      AND owner_id = public.perm_actor_id()   -- PERM-0: someone else's event reads as absent
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found in this workspace.';
  END IF;
  -- External (mirrored) events are structurally read-only in v1: no edit op
  -- accepts them, so no outward write path exists (DESIGN_BRIEF §8).
  IF p_native_only AND e.source_account_id IS NOT NULL THEN
    RAISE EXCEPTION 'This event is managed in its source calendar and is read-only here.';
  END IF;
  -- ANW-5: a D.I. takes the event's lease (refused while another D.I. holds it).
  PERFORM public.anw__lease_touch(p_workspace_id, 'event', e.id);
  RETURN e;
END;
$$;

REVOKE ALL ON FUNCTION public.calendar_op__guard_event(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;

-- ── Every other write path: row triggers ────────────────────────────────────

-- A D.I.'s create, update or delete of a task or event touches its lease, so
-- ops that don't pass a guard (tasks_op_update, creates, deletes) hold it too.
-- Definer: perm_di_id() is service-role only.
CREATE OR REPLACE FUNCTION public.anw__lease_on_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- A system write under share.bypass (subtasks orphaned by a parent's delete,
  -- hand-offs) isn't the D.I. writing that row.
  IF public.perm_di_id() IS NULL
     OR coalesce(current_setting('share.bypass', true), '') = '1' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  -- Purging a trashed row takes no lease on a row about to vanish, but is
  -- still refused while another D.I. holds it.
  IF TG_OP = 'DELETE' AND OLD.deleted_at IS NOT NULL THEN
    PERFORM public.anw__lease_refuse(l) FROM public.anw_leases l
      WHERE l.entity_type = TG_ARGV[0] AND l.entity_id = OLD.id AND l.released_at IS NULL
        AND l.expires_at > now() AND l.di_id <> public.perm_di_id();
    UPDATE public.anw_leases SET released_at = now()
      WHERE entity_type = TG_ARGV[0] AND entity_id = OLD.id AND released_at IS NULL;
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE' THEN
    PERFORM public.anw__lease_touch(OLD.workspace_id, TG_ARGV[0], OLD.id);
    RETURN OLD;
  END IF;
  PERFORM public.anw__lease_touch(NEW.workspace_id, TG_ARGV[0], NEW.id);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__lease_on_write() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__lease_on_write() TO service_role;

DROP TRIGGER IF EXISTS anw_lease_on_write ON public.tasks;
CREATE TRIGGER anw_lease_on_write BEFORE UPDATE OR DELETE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.anw__lease_on_write('task');
DROP TRIGGER IF EXISTS anw_lease_on_create ON public.tasks;
CREATE TRIGGER anw_lease_on_create AFTER INSERT ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.anw__lease_on_write('task');

DROP TRIGGER IF EXISTS anw_lease_on_write ON public.calendar_events;
CREATE TRIGGER anw_lease_on_write BEFORE UPDATE OR DELETE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.anw__lease_on_write('event');
DROP TRIGGER IF EXISTS anw_lease_on_create ON public.calendar_events;
CREATE TRIGGER anw_lease_on_create AFTER INSERT ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.anw__lease_on_write('event');

-- ── Ops: heartbeat and release (the connector's, as the D.I.'s key) ─────────

-- The calling D.I.'s live lease on an item, refusing a non-D.I. caller.
CREATE OR REPLACE FUNCTION public.anw__lease_mine(p_workspace_id uuid, p_entity_type text, p_entity_id uuid)
 RETURNS public.anw_leases
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di uuid := public.perm_di_id();
  l public.anw_leases;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_di IS NULL THEN
    RAISE EXCEPTION 'Only a D.I. holds leases.' USING ERRCODE = '42501';
  END IF;
  IF p_entity_type IS NULL OR p_entity_type NOT IN ('task', 'event') THEN
    RAISE EXCEPTION 'A lease is on a task or an event.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO l FROM public.anw_leases
   WHERE workspace_id = p_workspace_id AND entity_type = p_entity_type AND entity_id = p_entity_id
     AND released_at IS NULL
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

-- Whether the calling key may still write the item: its mandate-capped key
-- scope on the item's module, and the person's own edit access (a task) or
-- ownership of a native event. A heartbeat needs it, so a D.I. whose access
-- was lowered can't keep holding other D.I.s back.
CREATE OR REPLACE FUNCTION public.anw__lease_can_write(p_workspace_id uuid, p_entity_type text, p_entity_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_module text := CASE p_entity_type WHEN 'task' THEN 'tasks' ELSE 'calendar' END;
BEGIN
  IF coalesce(public.module_api_key_scope(p_workspace_id, v_module, public.perm_scope_lane(v_module)), 'none')
     NOT IN ('edit', 'admin') THEN
    RETURN false;
  END IF;
  IF p_entity_type = 'task' THEN
    RETURN EXISTS (SELECT 1 FROM public.tasks t
                    WHERE t.id = p_entity_id AND t.workspace_id = p_workspace_id AND t.deleted_at IS NULL)
       AND public.can_access('task', p_entity_id, 'edit', public.perm_actor_id());
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.calendar_events e
                  WHERE e.id = p_entity_id AND e.workspace_id = p_workspace_id AND e.deleted_at IS NULL
                    AND e.owner_id = public.perm_actor_id() AND e.source_account_id IS NULL);
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__lease_can_write(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__lease_can_write(uuid, text, uuid) TO service_role;

-- Renew the calling D.I.'s lease to the full lease length.
CREATE OR REPLACE FUNCTION public.anw_op_lease_heartbeat(p_workspace_id uuid, p_entity_type text, p_entity_id uuid)
 RETURNS public.anw_leases
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  l public.anw_leases;
  v_minutes integer;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  l := public.anw__lease_mine(p_workspace_id, p_entity_type, p_entity_id);
  IF l.id IS NULL THEN
    RAISE EXCEPTION 'You don''t hold this item''s lease. Writing to it takes the lease.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.anw__lease_can_write(p_workspace_id, p_entity_type, p_entity_id) THEN
    RAISE EXCEPTION 'You can''t write to this item, so you can''t keep its lease. Release it.' USING ERRCODE = '42501';
  END IF;
  SELECT s.lease_minutes INTO v_minutes FROM public.anw_workspace_state s WHERE s.workspace_id = p_workspace_id;
  UPDATE public.anw_leases
     SET expires_at = now() + make_interval(mins => coalesce(v_minutes, 15)), renewed_at = now()
   WHERE id = l.id
  RETURNING * INTO l;
  RETURN l;
END;
$function$;

COMMENT ON FUNCTION public.anw_op_lease_heartbeat(uuid, text, uuid) IS
  'ANW-5: renew the calling D.I.''s lease on a task or event to the workspace''s lease length. Refuses a lease another D.I. holds (55P03) and an item it holds no lease on. The connector (service role, D.I.-bound key) only.';

REVOKE ALL ON FUNCTION public.anw_op_lease_heartbeat(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_op_lease_heartbeat(uuid, text, uuid) TO service_role;

-- Release the calling D.I.'s lease: true when one was released, false when it
-- held none. An UPDATE, never a DELETE.
CREATE OR REPLACE FUNCTION public.anw_op_lease_release(p_workspace_id uuid, p_entity_type text, p_entity_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  l public.anw_leases;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  l := public.anw__lease_mine(p_workspace_id, p_entity_type, p_entity_id);
  IF l.id IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.anw_leases SET released_at = now() WHERE id = l.id;
  RETURN true;
END;
$function$;

COMMENT ON FUNCTION public.anw_op_lease_release(uuid, text, uuid) IS
  'ANW-5: release the calling D.I.''s lease on a task or event (UPDATE released_at). false when it held none; refuses a lease another D.I. holds (55P03). The connector only.';

REVOKE ALL ON FUNCTION public.anw_op_lease_release(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_op_lease_release(uuid, text, uuid) TO service_role;

-- The calling D.I.'s live leases in the workspace (the connector's list).
CREATE OR REPLACE FUNCTION public.anw_my_leases(p_workspace_id uuid)
 RETURNS SETOF public.anw_leases
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di uuid := public.perm_di_id();
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_di IS NULL THEN
    RAISE EXCEPTION 'Only a D.I. holds leases.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT * FROM public.anw_leases
     WHERE workspace_id = p_workspace_id AND di_id = v_di
       AND released_at IS NULL AND expires_at > now()
       AND public.can_access(entity_type, entity_id, 'view', public.perm_actor_id())
     ORDER BY expires_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw_my_leases(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_my_leases(uuid) TO service_role;

-- ── The reaper (AC8): every minute ──────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw__leases_reap()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  n integer;
BEGIN
  UPDATE public.anw_leases SET released_at = now()
   WHERE released_at IS NULL AND expires_at <= now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$function$;

COMMENT ON FUNCTION public.anw__leases_reap() IS
  'ANW-5 (AC8): release every expired live lease. Cron anw-leases-reap, every minute.';

REVOKE ALL ON FUNCTION public.anw__leases_reap() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__leases_reap() TO service_role;

SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'anw-leases-reap';
SELECT cron.schedule('anw-leases-reap', '* * * * *', $job$SELECT public.anw__leases_reap()$job$);
