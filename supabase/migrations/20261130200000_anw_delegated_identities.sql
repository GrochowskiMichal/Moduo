-- ANW-2 (specs/anw-v1.md decision 5, AC3): the D.I. record.
--
-- A member of an ANW workspace may have one live Delegated Identity. Its name
-- is never stored: "D.I. " + its person's first name, derived on read. Every
-- member reads every live D.I. (anw_dis, and the table through RLS while ANW is
-- on); only its person writes theirs, through the anw_op_di_* ops. Clients get
-- no write grants. Every column later blocks need is created here with its
-- default (requests_from_others, hands_off, settings, playbook_note_id), so
-- they add none.
--
-- Vocabularies (contracts/vocabularies.ts, drift-gated): DI_STATES,
-- DI_MANDATE_LEVELS, DI_REQUEST_POLICIES; the mandate's modules are
-- PERMISSION_MODULES. Re-runnable.

-- ── Pure validators the CHECKs call (keep client EXECUTE: they read only their argument)

-- The mandate: an object with exactly the five permission modules, each
-- watch, pencil or act.
CREATE OR REPLACE FUNCTION public.anw__mandate_valid(p_mandate jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- CASE, not AND: jsonb_object_keys raises on a non-object. Never NULL (a
  -- CHECK passes on NULL).
  SELECT CASE WHEN jsonb_typeof(p_mandate) IS DISTINCT FROM 'object' THEN false
    ELSE coalesce((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_mandate) AS k)
                    = ARRAY['calendar', 'chat', 'contacts', 'notes', 'tasks'], false)
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_each(p_mandate) e
        WHERE jsonb_typeof(e.value) <> 'string'
           OR (e.value #>> '{}') NOT IN ('watch', 'pencil', 'act')
     )
  END
$function$;

COMMENT ON FUNCTION public.anw__mandate_valid(jsonb) IS
  'ANW-2: a D.I. mandate is {notes, tasks, calendar, contacts, chat} → watch|pencil|act (PERMISSION_MODULES × DI_MANDATE_LEVELS). Pure; called by the delegated_identities CHECK.';

-- An integer setting within its range, or absent.
CREATE OR REPLACE FUNCTION public.anw__setting_in_range(p_settings jsonb, p_key text, p_min int, p_max int)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN NOT (p_settings ? p_key) THEN true
    WHEN jsonb_typeof(p_settings -> p_key) <> 'number' THEN false
    ELSE coalesce((p_settings ->> p_key)::numeric = trunc((p_settings ->> p_key)::numeric)
                  AND (p_settings ->> p_key)::numeric BETWEEN p_min AND p_max, false)
  END
$function$;

-- The settings object (decision 27): known keys only, each in range.
CREATE OR REPLACE FUNCTION public.anw__settings_valid(p_settings jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN jsonb_typeof(p_settings) IS DISTINCT FROM 'object' THEN false ELSE coalesce(
         NOT EXISTS (
       SELECT 1 FROM jsonb_object_keys(p_settings) AS k
        WHERE k NOT IN ('schedule_minutes', 'summary_at', 'max_wakes_per_hour', 'max_sessions_per_day',
                        'max_thread_turns', 'run_timeout_minutes', 'cloud_runs_per_day',
                        'cloud_min_gap_minutes', 'project_folder', 'paused_by_chat_at')
     )
     AND public.anw__setting_in_range(p_settings, 'schedule_minutes', 5, 240)
     AND public.anw__setting_in_range(p_settings, 'max_wakes_per_hour', 1, 30)
     AND public.anw__setting_in_range(p_settings, 'max_sessions_per_day', 1, 300)
     AND public.anw__setting_in_range(p_settings, 'max_thread_turns', 2, 100)
     AND public.anw__setting_in_range(p_settings, 'run_timeout_minutes', 5, 120)
     AND public.anw__setting_in_range(p_settings, 'cloud_runs_per_day', 0, 50)
     AND public.anw__setting_in_range(p_settings, 'cloud_min_gap_minutes', 5, 120)
     AND (NOT (p_settings ? 'summary_at')
          OR coalesce(p_settings ->> 'summary_at', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
     AND (NOT (p_settings ? 'project_folder') OR jsonb_typeof(p_settings -> 'project_folder') = 'boolean')
     AND (NOT (p_settings ? 'paused_by_chat_at')
          OR jsonb_typeof(p_settings -> 'paused_by_chat_at') IN ('null', 'string')), false) END
$function$;

COMMENT ON FUNCTION public.anw__settings_valid(jsonb) IS
  'ANW-2: a D.I. settings object holds only the hands-off keys of spec decision 27, each in its range. Pure; called by the delegated_identities CHECK.';

-- Called by a CHECK, so client roles keep EXECUTE; they read only their arguments.
REVOKE ALL ON FUNCTION public.anw__mandate_valid(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw__mandate_valid(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.anw__setting_in_range(jsonb, text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw__setting_in_range(jsonb, text, int, int) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.anw__settings_valid(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw__settings_valid(jsonb) TO authenticated, service_role;

-- ── The table ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.delegated_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  -- Whom it acts for; the D.I. goes with the account (erasure).
  principal_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- Who answers for it; its person in v1.
  sponsor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mandate jsonb NOT NULL
    DEFAULT '{"notes": "watch", "tasks": "pencil", "calendar": "pencil", "contacts": "watch", "chat": "watch"}'::jsonb
    CONSTRAINT delegated_identities_mandate_check CHECK (public.anw__mandate_valid(mandate)),
  state text NOT NULL DEFAULT 'active'
    CONSTRAINT delegated_identities_state_check CHECK (state IN ('active','paused','revoked')),
  requests_from_others text NOT NULL DEFAULT 'answer'
    CONSTRAINT delegated_identities_requests_check CHECK (requests_from_others IN ('answer','propose','act','off')),
  hands_off boolean NOT NULL DEFAULT false,
  settings jsonb NOT NULL
    DEFAULT '{"schedule_minutes": 15, "summary_at": "08:00", "max_wakes_per_hour": 8, "max_sessions_per_day": 100, "max_thread_turns": 20, "run_timeout_minutes": 20, "cloud_runs_per_day": 10, "cloud_min_gap_minutes": 15, "project_folder": false}'::jsonb
    CONSTRAINT delegated_identities_settings_check CHECK (public.anw__settings_valid(settings)),
  playbook_note_id uuid REFERENCES public.notes(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT delegated_identities_revoked_check CHECK ((state = 'revoked') = (revoked_at IS NOT NULL))
);

COMMENT ON TABLE public.delegated_identities IS
  'ANW Delegated Identities (ANW-2, specs/anw-v1.md decision 5): one live D.I. per (workspace, person), named "D.I. <first name>" on read. Members read through RLS while ANW is on; writes only through anw_op_di_*.';

-- One live (not revoked) D.I. per person per workspace.
CREATE UNIQUE INDEX IF NOT EXISTS delegated_identities_one_live
  ON public.delegated_identities (workspace_id, principal_id) WHERE state <> 'revoked';
CREATE INDEX IF NOT EXISTS delegated_identities_principal
  ON public.delegated_identities (principal_id);
CREATE INDEX IF NOT EXISTS delegated_identities_sponsor
  ON public.delegated_identities (sponsor_id);
CREATE INDEX IF NOT EXISTS delegated_identities_playbook
  ON public.delegated_identities (playbook_note_id) WHERE playbook_note_id IS NOT NULL;

ALTER TABLE public.delegated_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.delegated_identities FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.delegated_identities TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.delegated_identities TO service_role;

-- Every member of a workspace with ANW on reads its D.I.s; nobody else.
-- anw_workspace_enabled reads the viewer from auth.uid() and answers only members.
DROP POLICY IF EXISTS delegated_identities_select ON public.delegated_identities;
CREATE POLICY delegated_identities_select ON public.delegated_identities
  FOR SELECT TO authenticated
  USING (public.anw_workspace_enabled(workspace_id));

-- ── Internal: the derived name ──────────────────────────────────────────────

-- "D.I. " + the first word of the person's display name, "D.I. member" when
-- they have none (never their email: other members read this name).
CREATE OR REPLACE FUNCTION public.anw__di_name(p_person uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT 'D.I. ' || coalesce(
    nullif(split_part(btrim((SELECT p.display_name FROM public.profiles p WHERE p.id = p_person)), ' ', 1), ''),
    'member')
$function$;

COMMENT ON FUNCTION public.anw__di_name(uuid) IS
  'ANW-2: "D.I. <first name>" for a person (first word of profiles.display_name, else "member"). Internal: the service role only.';

REVOKE ALL ON FUNCTION public.anw__di_name(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_name(uuid) TO service_role;

-- One D.I. as the app and the connector read it.
CREATE OR REPLACE FUNCTION public.anw__di_json(p_di public.delegated_identities)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'id', p_di.id,
    'workspace_id', p_di.workspace_id,
    'principal_id', p_di.principal_id,
    'name', public.anw__di_name(p_di.principal_id),
    'mandate', p_di.mandate,
    'state', p_di.state,
    'requests_from_others', p_di.requests_from_others,
    'hands_off', p_di.hands_off,
    'created_at', p_di.created_at,
    'updated_at', p_di.updated_at,
    'revoked_at', p_di.revoked_at)
$function$;

REVOKE ALL ON FUNCTION public.anw__di_json(public.delegated_identities) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_json(public.delegated_identities) TO service_role;

-- The caller's own D.I., locked, for a lifecycle op: refuses a D.I. the caller
-- can't see as "D.I. not found.", one in a workspace with ANW off as the gate
-- does, and someone else's as theirs to change.
CREATE OR REPLACE FUNCTION public.anw__di_for_principal(p_di_id uuid)
 RETURNS public.delegated_identities
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_di public.delegated_identities;
BEGIN
  -- Only the person, in the app: a key (a connection, a D.I.-bound session)
  -- must never lift its own D.I.'s mandate cap or state.
  IF public.module_api_key_id() IS NOT NULL THEN
    RAISE EXCEPTION 'Only the person a D.I. acts for can change it, in Moduo.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = p_di_id FOR UPDATE;
  IF NOT FOUND OR v_me IS NULL OR NOT public.chat_is_workspace_member(v_di.workspace_id, v_me) THEN
    RAISE EXCEPTION 'D.I. not found.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.anw__guard(v_di.workspace_id);
  IF v_di.principal_id <> v_me THEN
    RAISE EXCEPTION 'Only the person a D.I. acts for can change it.' USING ERRCODE = '42501';
  END IF;
  IF v_di.state = 'revoked' THEN
    RAISE EXCEPTION 'This D.I. is revoked.' USING ERRCODE = '55000';
  END IF;
  RETURN v_di;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__di_for_principal(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_for_principal(uuid) TO service_role;

-- A mandate patch merged over a base, refused unless the result is valid.
CREATE OR REPLACE FUNCTION public.anw__mandate_merge(p_base jsonb, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v jsonb;
BEGIN
  IF p_patch IS NOT NULL AND jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'A mandate is one level per module: watch, pencil or act.' USING ERRCODE = '22023';
  END IF;
  v := p_base || coalesce(p_patch, '{}'::jsonb);
  IF NOT public.anw__mandate_valid(v) THEN
    RAISE EXCEPTION 'A mandate is one level per module: watch, pencil or act.' USING ERRCODE = '22023';
  END IF;
  RETURN v;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__mandate_merge(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__mandate_merge(jsonb, jsonb) TO service_role;

-- ── Ops ─────────────────────────────────────────────────────────────────────

-- Create my D.I. in a workspace. p_mandate may name some modules; the rest
-- take the defaults (Pencil for Tasks and Calendar, Watch for the rest).
CREATE OR REPLACE FUNCTION public.anw_op_di_create(p_workspace_id uuid, p_mandate jsonb DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_di public.delegated_identities;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  -- Only the person, in the app: a key (a connection, a D.I.-bound session)
  -- must never lift its own D.I.'s mandate cap or state.
  IF public.module_api_key_id() IS NOT NULL THEN
    RAISE EXCEPTION 'Only the person a D.I. acts for can change it, in Moduo.' USING ERRCODE = '42501';
  END IF;
  -- One at a time per person: a second concurrent create waits, then sees the first.
  PERFORM pg_advisory_xact_lock(hashtextextended('anw_di:' || p_workspace_id::text || ':' || v_me::text, 0));
  IF EXISTS (SELECT 1 FROM public.delegated_identities
              WHERE workspace_id = p_workspace_id AND principal_id = v_me AND state <> 'revoked') THEN
    RAISE EXCEPTION 'You already have a D.I. in this workspace.' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.delegated_identities (workspace_id, principal_id, sponsor_id, mandate)
  VALUES (p_workspace_id, v_me, v_me,
          public.anw__mandate_merge(
            '{"notes": "watch", "tasks": "pencil", "calendar": "pencil", "contacts": "watch", "chat": "watch"}'::jsonb,
            p_mandate))
  RETURNING * INTO v_di;
  RETURN public.anw__di_json(v_di);
END;
$function$;

-- Change my D.I.'s mandate: the modules named change, the others stay.
CREATE OR REPLACE FUNCTION public.anw_op_di_set_mandate(p_di_id uuid, p_mandate jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di public.delegated_identities := public.anw__di_for_principal(p_di_id);
BEGIN
  PERFORM public.anw__guard(v_di.workspace_id);
  UPDATE public.delegated_identities
     SET mandate = public.anw__mandate_merge(v_di.mandate, p_mandate), updated_at = now()
   WHERE id = v_di.id
  RETURNING * INTO v_di;
  RETURN public.anw__di_json(v_di);
END;
$function$;

-- Pause my D.I. (a paused one stays paused).
CREATE OR REPLACE FUNCTION public.anw_op_di_pause(p_di_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di public.delegated_identities := public.anw__di_for_principal(p_di_id);
BEGIN
  PERFORM public.anw__guard(v_di.workspace_id);
  IF v_di.state <> 'paused' THEN
    UPDATE public.delegated_identities SET state = 'paused', updated_at = now()
     WHERE id = v_di.id RETURNING * INTO v_di;
  END IF;
  RETURN public.anw__di_json(v_di);
END;
$function$;

-- Resume my paused D.I. (an active one stays active).
CREATE OR REPLACE FUNCTION public.anw_op_di_resume(p_di_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di public.delegated_identities := public.anw__di_for_principal(p_di_id);
BEGIN
  PERFORM public.anw__guard(v_di.workspace_id);
  IF v_di.state <> 'active' THEN
    UPDATE public.delegated_identities SET state = 'active', updated_at = now()
     WHERE id = v_di.id RETURNING * INTO v_di;
  END IF;
  RETURN public.anw__di_json(v_di);
END;
$function$;

-- Revoke my D.I. for good. The row stays (its history keeps the name); I may
-- create a new one. The cascade (keys, leases, proposals) is ANW-14's.
CREATE OR REPLACE FUNCTION public.anw_op_di_revoke(p_di_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di public.delegated_identities := public.anw__di_for_principal(p_di_id);
BEGIN
  PERFORM public.anw__guard(v_di.workspace_id);
  UPDATE public.delegated_identities SET state = 'revoked', revoked_at = now(), updated_at = now()
   WHERE id = v_di.id RETURNING * INTO v_di;
  RETURN public.anw__di_json(v_di);
END;
$function$;

-- ── Read ────────────────────────────────────────────────────────────────────

-- Every live D.I. in the workspace, for any member: whom it acts for, its
-- derived name, mandate and state. Mine first, then by name.
CREATE OR REPLACE FUNCTION public.anw_dis(p_workspace_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := public.perm_actor_id();
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(j ORDER BY (j ->> 'principal_id')::uuid = v_me DESC, j ->> 'name', j ->> 'id')
      FROM (
        SELECT public.anw__di_json(d) AS j
          FROM public.delegated_identities d
         WHERE d.workspace_id = p_workspace_id
           AND d.state <> 'revoked'
           AND public.chat_is_workspace_member(p_workspace_id, d.principal_id)
      ) s
  ), '[]'::jsonb);
END;
$function$;

COMMENT ON FUNCTION public.anw_dis(uuid) IS
  'ANW-2: every live D.I. in the workspace (id, principal_id, name "D.I. <first name>", mandate, state, …), the caller''s first. Members only; refuses while ANW is off.';

-- The ops and the read: signed-in people and the connector, never anon.
REVOKE ALL ON FUNCTION public.anw_op_di_create(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_create(uuid, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.anw_op_di_set_mandate(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_set_mandate(uuid, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.anw_op_di_pause(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_pause(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.anw_op_di_resume(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_resume(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.anw_op_di_revoke(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_revoke(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.anw_dis(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_dis(uuid) TO authenticated, service_role;
