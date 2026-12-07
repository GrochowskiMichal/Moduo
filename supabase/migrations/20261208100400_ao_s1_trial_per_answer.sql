-- AO-S1 · Trial per answer (specs/auth-onboarding.md; REPLAN calls 25a,
-- 26a, 27b, 33a; Mike OK'd them 2026-11-29).
--
--   * Team trial seats (33a): an automatic Team trial lets the workspace grow
--     to 10 people. Its seat count starts at 3 and gains one per invite, up
--     to 10 (billing_plan_state reports it). A paid Team keeps its paid seats.
--   * Members read only after a team plan ends (27b): workspaces.team_plan_since
--     records when the workspace first had Duo or Team through its owner's
--     plan (trial or paid; it never clears). While it has one and its owner is
--     below Duo (Free or Pro), every member except the owner reads as a viewer: view permissions
--     only and the role text 'viewer', through perm_members_resolve. So every
--     check that reads workspace_members.perms or .role follows (perm_user_has,
--     perm_enforce_write, perm_ceiling_rank, the ops, the app's gates), and the
--     email lane (module_member_permission) gives view. The member's own role
--     (role_id) is kept. A change of the owner's plan, or of the owner,
--     re-resolves the members, both ways. Workspaces whose owner never had Duo
--     or Team are unchanged.
--   * billing_plan_state(workspace) is the read onboarding needs for its last
--     line and the invite step: trial available / trialing / trial used /
--     paying / founder, the plan, the trial's end, and for a workspace the
--     seats used, the seat limit, a Team trial's seat count and whether the
--     caller reads only. Its states are PLAN_STATES in @contracts (no column,
--     so no CHECK; drift-gates.test.ts checks the list below).
--   * Joiners (26a) are start-trial's: it starts nothing for a person who owns
--     no live workspace.
--
-- Builds on workspace_seat_cap from 20261022100000_plan_helpers_caller_scope
-- and perm_members_resolve from 20261024133000_member_overrides_grant_checks;
-- refuses to run on an older body.
-- Verified on the local stack by supabase/tests/trial_per_answer.test.sql.

-- Fail fast instead of queueing the app behind this migration's table locks
-- (workspaces' new column, the triggers on profiles, workspaces and members).
SET LOCAL lock_timeout = '5s';

DO $do$
BEGIN
  IF position('plan__caller_may_ask_about' IN (
       SELECT prosrc FROM pg_proc WHERE oid = 'public.workspace_seat_cap(uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'AO-S1 expects workspace_seat_cap from 20261022100000_plan_helpers_caller_scope.';
  END IF;
  IF position('MOD-573' IN (
       SELECT prosrc FROM pg_proc WHERE oid = 'public.perm_members_resolve()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'AO-S1 expects perm_members_resolve from 20261024133000_member_overrides_grant_checks.';
  END IF;
  IF position('permissions_email' IN (
       SELECT prosrc FROM pg_proc WHERE oid = 'public.module_member_permission(uuid,uuid,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'AO-S1 expects module_member_permission from 20261006200000_perm1_roles_overrides.';
  END IF;
END
$do$;

-- 0. When a workspace first had a Duo or Team plan: its owner was on Duo or
--    Team (trial or paid) while owning it. Kept on the workspace, so a hand-off
--    to someone else doesn't change it, and stamped from the owner's plan_tier
--    (written only by recompute_entitlement), so a plan switched in place on
--    the same subscription still counts. The trigger owns the column: it never
--    clears, and a client's write to it is ignored. Server code stamps a value
--    of its own (the backfill below) under the transaction-local flag
--    plan.stamp.
ALTER TABLE public.workspaces ADD COLUMN IF NOT EXISTS team_plan_since timestamptz;
COMMENT ON COLUMN public.workspaces.team_plan_since IS
  'AO-S1: when this workspace first had a Duo or Team plan (its owner''s). Never cleared; rows backfilled by 20261208100400 carry that migration''s date. Members other than the owner read only while the owner is below Duo (call 27b).';

CREATE OR REPLACE FUNCTION public.workspaces__stamp_team_plan()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.team_plan_since IS NOT NULL THEN
    NEW.team_plan_since := OLD.team_plan_since;
  ELSIF coalesce(current_setting('plan.stamp', true), '') = '1' THEN
    NULL;  -- server code's own value
  ELSIF public.plan__tier_of(NEW.owner_id) IN ('duo', 'team') THEN
    NEW.team_plan_since := now();
  ELSE
    NEW.team_plan_since := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.workspaces__stamp_team_plan() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspaces__stamp_team_plan() TO service_role;

DROP TRIGGER IF EXISTS workspaces_stamp_team_plan ON public.workspaces;
CREATE TRIGGER workspaces_stamp_team_plan
  BEFORE INSERT OR UPDATE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.workspaces__stamp_team_plan();

-- 1. The Stripe mirror, per person: matched the way recompute_entitlement
--    matches (subscription metadata, the profile's customer, customer metadata).
--    Only subscriptions that ever gave a plan (not an unfinished checkout).
CREATE OR REPLACE FUNCTION public.plan__subscriptions_of(p_user uuid)
RETURNS TABLE (o_status text, o_tier text, o_source text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, stripe AS $$
  SELECT s.status,
         coalesce(pr.metadata->>'plan_tier', 'free'),
         s.metadata->>'source'
    FROM stripe.subscriptions s
    LEFT JOIN stripe.prices pr
      ON pr.id = coalesce(s.items->'data'->0->'price'->>'id', s.items->'data'->0->'plan'->>'id')
   WHERE s.status IN ('active', 'trialing', 'past_due', 'canceled', 'unpaid', 'paused')
     AND (   s.metadata->>'supabase_user_id' = p_user::text
          OR s.customer IN (SELECT p.stripe_customer_id FROM public.profiles p WHERE p.id = p_user)
          OR s.customer IN (SELECT c.id FROM stripe.customers c WHERE c.metadata->>'supabase_user_id' = p_user::text))
$$;

-- 2. Members read only (27b): the workspace had Duo or Team and its owner is
--    below Duo now.
--    (Defined after plan__subscriptions_of, which the backfill below reads.)
CREATE OR REPLACE FUNCTION public.plan__members_read_only(p_workspace_id uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_lapsed boolean;
  v_grant text;
BEGIN
  SELECT public.plan_tier_rank(coalesce(p.plan_tier::text, 'free')) < public.plan_tier_rank('duo')
         AND w.team_plan_since IS NOT NULL
    INTO v_lapsed
    FROM public.workspaces w
    JOIN public.profiles p ON p.id = w.owner_id
   WHERE w.id = p_workspace_id;
  IF NOT coalesce(v_lapsed, false) THEN
    RETURN false;
  END IF;
  -- A dated plan grant (TX-9b) on the workspace keeps the plan on, read the
  -- way chat__workspace_enabled reads it, when its function exists.
  IF to_regprocedure('public.plan_grant_effective_tier(uuid)') IS NULL THEN
    RETURN true;
  END IF;
  BEGIN
    v_grant := public.plan_grant_effective_tier(p_workspace_id)::text;
  EXCEPTION WHEN OTHERS THEN
    RETURN true;
  END;
  RETURN public.plan_tier_rank(v_grant) < public.plan_tier_rank('duo');
END;
$$;

-- Existing workspaces whose owner is, or was, on Duo or Team (as far as the
-- Stripe mirror still shows it).
DO $do$
BEGIN
  PERFORM set_config('plan.stamp', '1', true);
  UPDATE public.workspaces w
     SET team_plan_since = now()
   WHERE w.team_plan_since IS NULL
     AND (public.plan__tier_of(w.owner_id) IN ('duo', 'team')
          OR EXISTS (SELECT 1 FROM public.plan__subscriptions_of(w.owner_id) s WHERE s.o_tier IN ('duo', 'team')));
  PERFORM set_config('plan.stamp', '', true);
END
$do$;

REVOKE ALL ON FUNCTION public.plan__subscriptions_of(uuid), public.plan__members_read_only(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plan__subscriptions_of(uuid), public.plan__members_read_only(uuid)
  TO service_role;

-- 3. perm_members_resolve: the body from 20261024133000, with the read-only
--    rule above folded into the role's read_only.
CREATE OR REPLACE FUNCTION public.perm_members_resolve()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r public.workspace_roles;
  v_is_owner boolean;
  v_role_changed boolean;
  v_added text[];
  v_lapsed boolean;
BEGIN
  -- Ownership comes only from workspaces.owner_id — never from the role text
  -- (a written 'owner' must not mint an unremovable super-admin).
  v_is_owner := EXISTS (
    SELECT 1 FROM public.workspaces w WHERE w.id = NEW.workspace_id AND w.owner_id = NEW.user_id);

  IF TG_OP = 'INSERT' THEN
    v_role_changed := NEW.role_id IS NOT NULL;
  ELSE
    v_role_changed := NEW.role_id IS DISTINCT FROM OLD.role_id;
  END IF;

  -- A tier text written without a role id (legacy clients, transfer ownership,
  -- invite acceptance from an old row) picks the matching system role.
  IF NEW.role_id IS NULL OR (NOT v_role_changed AND TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role) THEN
    NEW.role_id := public.perm_system_role_id(NEW.workspace_id, NEW.role);
  END IF;

  SELECT * INTO r FROM public.workspace_roles WHERE id = NEW.role_id;
  IF r.id IS NULL OR r.workspace_id <> NEW.workspace_id THEN
    RAISE EXCEPTION 'That role doesn''t belong to this workspace.';
  END IF;

  IF jsonb_typeof(coalesce(NEW.overrides, '{}'::jsonb)) <> 'object' THEN
    NEW.overrides := '{}'::jsonb;
  END IF;

  -- AO-S1 (call 27b): after a Duo or Team plan ends unpaid, everyone but the
  -- owner reads as a viewer until the owner picks Duo, Team or founders. The
  -- role itself (role_id) is kept and comes back then.
  v_lapsed := NOT v_is_owner AND public.plan__members_read_only(NEW.workspace_id);
  IF v_is_owner THEN
    NEW.role := 'owner';
  ELSIF v_lapsed THEN
    NEW.role := 'viewer';
  ELSE
    NEW.role := public.perm_role_tier(r);
  END IF;
  NEW.perms := public.perm_resolve(r.permissions, r.read_only OR v_lapsed, NEW.overrides);
  -- Keep the legacy lanes truthful for clients that still read them (desktop
  -- builds ≤ 1.0.9 gate their nav on these two columns).
  NEW.permissions_notes := CASE
    WHEN NEW.perms && ARRAY['notes.create','notes.edit','notes.delete'] THEN 'write'
    WHEN 'notes.view' = ANY (NEW.perms) THEN 'read' ELSE 'none' END;
  NEW.permissions_tasks := CASE
    WHEN NEW.perms && ARRAY['tasks.create','tasks.edit','tasks.delete'] THEN 'write'
    WHEN 'tasks.view' = ANY (NEW.perms) THEN 'read' ELSE 'none' END;
  IF v_is_owner THEN
    NEW.permissions_notes := 'write';
    NEW.permissions_tasks := 'write';
  END IF;

  -- A direct insert of SOMEONE ELSE's row (the legacy insert policy) can't hand
  -- out more than the inserter holds. Definer ops insert the caller's own row
  -- (accept invite, ownership hand-off) and pass through.
  IF TG_OP = 'INSERT' AND NOT v_is_owner AND auth.uid() IS NOT NULL AND auth.uid() <> NEW.user_id
     AND (NOT public.perm_can_grant(NEW.workspace_id, auth.uid(), NEW.perms)
          OR (NOT public.perm_is_owner(NEW.workspace_id, auth.uid())
              AND NEW.perms && ARRAY['ws.manage_members', 'ws.manage_roles'])) THEN
    RAISE EXCEPTION 'You can''t give someone permissions you don''t have.' USING ERRCODE = '42501';
  END IF;
  -- MOD-573: a change that adds permissions to a member (a role edit or
  -- deletion switching on stored exceptions, a reassignment) is held to the
  -- same rules for whoever makes it. The outgoing owner's own demotion in a
  -- transfer is the owner's act and passes.
  -- AO-S1: a plan re-resolve (plan__reresolve_members) only re-derives the
  -- permissions a member's own role and exceptions already give.
  IF TG_OP = 'UPDATE' AND NOT v_is_owner AND auth.uid() IS NOT NULL
     AND coalesce(current_setting('plan.reresolve', true), '') <> '1'
     AND OLD.role IS DISTINCT FROM 'owner'
     AND NOT public.perm_is_owner(NEW.workspace_id, auth.uid()) THEN
    v_added := ARRAY(SELECT k FROM unnest(NEW.perms) k
                     WHERE NOT k = ANY (coalesce(OLD.perms, '{}'::text[])));
    IF cardinality(v_added) > 0
       AND (NOT public.perm_can_grant(NEW.workspace_id, auth.uid(), v_added)
            OR v_added && ARRAY['ws.manage_members', 'ws.manage_roles']) THEN
      RAISE EXCEPTION 'Only the owner can do this: it would give someone permissions you can''t give.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;


REVOKE EXECUTE ON FUNCTION public.perm_members_resolve() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.perm_members_resolve() TO service_role;

-- 4. Re-resolve a workspace's members (everyone but its owner and p_skip)
--    when what decides 27b changes: the owner's plan, or the owner. It only
--    re-derives each member's permissions from their own role and exceptions,
--    so perm_members_resolve's grant check (MOD-573) stands aside for it.
CREATE OR REPLACE FUNCTION public.plan__reresolve_members(p_workspace_id uuid, p_skip uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_prev text := coalesce(current_setting('plan.reresolve', true), '');
BEGIN
  PERFORM set_config('plan.reresolve', '1', true);
  UPDATE public.workspace_members m
     SET role_id = m.role_id
    FROM public.workspaces w
   WHERE w.id = p_workspace_id
     AND m.workspace_id = w.id
     AND m.user_id <> w.owner_id
     AND m.user_id IS DISTINCT FROM p_skip;
  PERFORM set_config('plan.reresolve', v_prev, true);
EXCEPTION WHEN others THEN
  PERFORM set_config('plan.reresolve', v_prev, true);
  RAISE;
END;
$$;
REVOKE ALL ON FUNCTION public.plan__reresolve_members(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plan__reresolve_members(uuid, uuid) TO service_role;

-- 4a. The owner's plan changed (recompute_entitlement's write, from the Stripe
--     sync trigger). It must never fail that write: a failure is a warning,
--     and the plan still changes.
CREATE OR REPLACE FUNCTION public.profiles__plan_reresolve_members()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ws uuid;
BEGIN
  FOR v_ws IN SELECT w.id FROM public.workspaces w WHERE w.owner_id = NEW.id LOOP
    BEGIN
      -- Reaching Duo or Team stamps the workspace (workspaces__stamp_team_plan).
      IF NEW.plan_tier::text IN ('duo', 'team') THEN
        UPDATE public.workspaces SET team_plan_since = team_plan_since
         WHERE id = v_ws AND team_plan_since IS NULL;
      END IF;
      PERFORM public.plan__reresolve_members(v_ws, NULL);
    EXCEPTION WHEN others THEN
      RAISE WARNING 'profiles__plan_reresolve_members failed for workspace %: %', v_ws, sqlerrm;
    END;
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.profiles__plan_reresolve_members() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profiles__plan_reresolve_members() TO service_role;

DROP TRIGGER IF EXISTS profiles_plan_reresolve_members ON public.profiles;
CREATE TRIGGER profiles_plan_reresolve_members
  AFTER UPDATE OF plan_tier ON public.profiles
  FOR EACH ROW WHEN (OLD.plan_tier IS DISTINCT FROM NEW.plan_tier)
  EXECUTE FUNCTION public.profiles__plan_reresolve_members();

-- 4b. The workspace changed owner (workspace_op_transfer_ownership): the new
--     owner's plan decides now. The outgoing owner's row is the transfer's own.
CREATE OR REPLACE FUNCTION public.workspaces__owner_reresolve_members()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.plan__reresolve_members(NEW.id, OLD.owner_id);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.workspaces__owner_reresolve_members() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspaces__owner_reresolve_members() TO service_role;

DROP TRIGGER IF EXISTS workspaces_owner_reresolve_members ON public.workspaces;
CREATE TRIGGER workspaces_owner_reresolve_members
  AFTER UPDATE OF owner_id ON public.workspaces
  FOR EACH ROW WHEN (OLD.owner_id IS DISTINCT FROM NEW.owner_id)
  EXECUTE FUNCTION public.workspaces__owner_reresolve_members();

-- 5. Seat cap: an automatic Team trial (start-trial's, source auto_trial) lets
--    the workspace reach 10 (TEAM_TRIAL_SEATS.max). Otherwise unchanged.
CREATE OR REPLACE FUNCTION public.workspace_seat_cap(p_owner uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'stripe'
AS $function$
  SELECT CASE public.plan__tier_of(p_owner)
    WHEN 'founder' THEN 1000000
    WHEN 'team' THEN COALESCE(
      (SELECT CASE WHEN s.status = 'trialing' AND s.metadata->>'source' = 'auto_trial'
                   THEN GREATEST((s.items->'data'->0->>'quantity')::int, 10)
                   ELSE GREATEST((s.items->'data'->0->>'quantity')::int, 3) END
         FROM public.profiles p JOIN stripe.subscriptions s ON s.id = p.stripe_subscription_id
        WHERE p.id = p_owner), 3)
    WHEN 'duo' THEN 2
    ELSE 1
  END
  WHERE public.plan__caller_may_ask_about(p_owner)
$function$;
REVOKE ALL ON FUNCTION public.workspace_seat_cap(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_seat_cap(uuid) TO authenticated, service_role;

-- 6. The plan state onboarding reads (PLAN_STATES in @contracts).
CREATE OR REPLACE FUNCTION public.billing_plan_state(p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, stripe AS $$
DECLARE
  v_me uuid := auth.uid();
  v_tier text;
  v_status text;
  v_end timestamptz;
  v_state text;
  v_owner uuid;
  v_owner_tier text;
  v_used int;
  v_cap int;
  v_team_trial boolean := false;
  v_ws jsonb;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(p.plan_tier::text, 'free'), p.subscription_status, p.current_period_end
    INTO v_tier, v_status, v_end
    FROM public.profiles p WHERE p.id = v_me;

  v_state := CASE
    WHEN v_tier = 'founder' THEN 'founder'
    WHEN v_status = 'trialing' THEN 'trialing'
    WHEN v_status IN ('active', 'past_due') THEN 'paying'
    WHEN v_status = 'canceled' OR EXISTS (SELECT 1 FROM public.plan__subscriptions_of(v_me)) THEN 'trial_used'
    ELSE 'trial_available'
  END;

  IF p_workspace_id IS NOT NULL THEN
    SELECT w.owner_id INTO v_owner
      FROM public.workspaces w
     WHERE w.id = p_workspace_id AND w.deleted_at IS NULL
       AND (w.owner_id = v_me OR EXISTS (SELECT 1 FROM public.workspace_members m
                                          WHERE m.workspace_id = w.id AND m.user_id = v_me));
    IF v_owner IS NOT NULL THEN
      v_owner_tier := public.plan__tier_of(v_owner);
      v_used := public.workspace_seats_used(p_workspace_id);
      v_cap := public.workspace_seat_cap(v_owner);
      IF v_owner_tier = 'team' THEN
        v_team_trial := EXISTS (
          SELECT 1 FROM public.profiles p JOIN stripe.subscriptions s ON s.id = p.stripe_subscription_id
           WHERE p.id = v_owner AND s.status = 'trialing' AND s.metadata->>'source' = 'auto_trial');
      END IF;
      v_ws := jsonb_build_object(
        'owner_plan', v_owner_tier,
        'seats_used', v_used,
        -- Founders have no limit.
        'seat_limit', CASE WHEN v_owner_tier = 'founder' THEN NULL ELSE v_cap END,
        -- A Team trial's seats: 3, then one per invite, up to 10 (33a).
        'trial_seats', CASE WHEN v_team_trial THEN GREATEST(3, LEAST(10, v_used)) END,
        'read_only', v_owner <> v_me AND public.plan__members_read_only(p_workspace_id));
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'state', v_state,
    'plan', v_tier,
    'trial_ends_at', CASE WHEN v_state = 'trialing' THEN v_end END,
    'workspace', v_ws);
END;
$$;
REVOKE ALL ON FUNCTION public.billing_plan_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.billing_plan_state(uuid) TO authenticated, service_role;

-- 6a. The email lane reads the member's role and email setting, not perms:
--     a member who reads only gets view there too. module_member_permission's
--     body from 20261006200000_perm1_roles_overrides, one line added.
CREATE OR REPLACE FUNCTION public.module_member_permission(p_workspace_id uuid, p_user_id uuid, p_lane text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  m public.workspace_members;
  v_mods text[];
BEGIN
  IF p_user_id IS NULL THEN RETURN 'none'; END IF;
  IF public.perm_is_owner(p_workspace_id, p_user_id) THEN RETURN 'admin'; END IF;
  SELECT * INTO m FROM public.workspace_members
   WHERE workspace_id = p_workspace_id AND user_id = p_user_id LIMIT 1;
  IF m.id IS NULL THEN RETURN 'none'; END IF;

  IF p_lane = 'email' THEN
    -- AO-S1 (27b): after a Duo or Team plan ends, members read only (their
    -- role reads 'viewer' then, so this comes first: no more than they had).
    IF public.plan__members_read_only(p_workspace_id) THEN
      RETURN CASE WHEN lower(coalesce(m.permissions_email, 'edit')) = 'none' THEN 'none' ELSE 'view' END;
    END IF;
    IF m.role = 'viewer' THEN RETURN 'view'; END IF;
    RETURN CASE lower(coalesce(m.permissions_email, 'edit'))
      WHEN 'none' THEN 'none' WHEN 'read' THEN 'view' WHEN 'view' THEN 'view' ELSE 'edit' END;
  END IF;

  v_mods := CASE WHEN p_lane = 'spine' THEN ARRAY['notes','tasks','calendar','contacts','chat']
                 ELSE ARRAY[p_lane] END;
  IF EXISTS (SELECT 1 FROM unnest(m.perms) k
             WHERE split_part(k, '.', 1) = ANY (v_mods)
               AND split_part(k, '.', 2) IN ('create', 'edit', 'delete')) THEN
    RETURN 'edit';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(m.perms) k
             WHERE split_part(k, '.', 1) = ANY (v_mods) AND split_part(k, '.', 2) = 'view') THEN
    RETURN 'view';
  END IF;
  RETURN 'none';
END;
$function$;
REVOKE ALL ON FUNCTION public.module_member_permission(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.module_member_permission(uuid, uuid, text) TO service_role;

-- 7. Existing members of workspaces that read only from now on (an owner whose
--    Duo or Team already ended) are re-resolved once.
DO $do$
DECLARE
  v_ws uuid;
BEGIN
  FOR v_ws IN SELECT w.id FROM public.workspaces w WHERE public.plan__members_read_only(w.id) LOOP
    PERFORM public.plan__reresolve_members(v_ws, NULL);
  END LOOP;
END
$do$;
