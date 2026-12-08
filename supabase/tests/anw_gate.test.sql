-- ANW-1 (specs/anw-v1.md, decisions 1-4): the per-workspace switch.
-- AC1: in a workspace where ANW is off, every ANW server function refuses with
-- "Not available in this workspace."; a non-member learns nothing about
-- whether a workspace has ANW.
--
-- Cast: O owns W, A is a member of W, X owns WX and is not in W. The switch is
-- flipped the way the operator command does (a service-role write of the one
-- workspace_features row). Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'X']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'ANW on and off'),
  (test.id('WX'), test.id('X'), 'Elsewhere');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES (test.id('W'), test.id('A'), 'member') ON CONFLICT (workspace_id, user_id) DO NOTHING;

-- The switch, as the operator flips it.
CREATE FUNCTION test.anw(p_ws text, p_on boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_on THEN
    INSERT INTO public.workspace_features (workspace_id, feature, note)
    VALUES (test.id(p_ws), 'anw', 'anw_gate.test.sql')
    ON CONFLICT (workspace_id, feature) DO NOTHING;
  ELSE
    DELETE FROM public.workspace_features WHERE workspace_id = test.id(p_ws) AND feature = 'anw';
  END IF;
END;
$$;

-- What anw__guard says for a workspace: 'ok', or '<sqlstate> <message>'.
CREATE FUNCTION test.guard(p_ws text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.anw__guard(test.id(p_ws));
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE || ' ' || SQLERRM;
END;
$$;

-- The client read as the connector (the service role) makes it.
CREATE FUNCTION test.enabled_for_service(p_ws text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  v boolean;
  v_was text := coalesce(current_setting('request.jwt.claims', true), '');
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  v := public.anw_workspace_enabled(test.id(p_ws));
  PERFORM set_config('request.jwt.claims', v_was, true);
  RETURN v;
END;
$$;

CREATE FUNCTION test.enabled_as(p_who text, p_ws text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format('SELECT public.anw_workspace_enabled(%L)::text', test.id(p_ws)))
$$;

-- ── The table: server-only, one row per workspace and feature ───────────────
DO $$
DECLARE
  v_role text;
  v_verb text;
  v_client_bad text := '';
  v_service_bad text := '';
BEGIN
  PERFORM test.ok(
    (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.workspace_features'::regclass),
    'workspace_features has RLS on');
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH v_verb IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
      IF has_table_privilege(v_role, 'public.workspace_features', v_verb) THEN
        v_client_bad := v_client_bad || v_role || ':' || v_verb || ' ';
      END IF;
    END LOOP;
  END LOOP;
  FOREACH v_verb IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT has_table_privilege('service_role', 'public.workspace_features', v_verb) THEN
      v_service_bad := v_service_bad || v_verb || ' ';
    END IF;
  END LOOP;
  PERFORM test.ok(v_client_bad = '', 'no client role holds any privilege on workspace_features', v_client_bad);
  PERFORM test.ok(v_service_bad = '', 'the service role reads and writes workspace_features', v_service_bad);
  PERFORM test.ok(
    EXISTS (SELECT 1 FROM pg_constraint
             WHERE conrelid = 'public.workspace_features'::regclass AND contype = 'f'
               AND confrelid = 'public.workspaces'::regclass AND confdeltype = 'c'),
    'a workspace''s features go with the workspace (FK ON DELETE CASCADE)');
END;
$$;

DO $$
DECLARE
  v_state text;
BEGIN
  BEGIN
    INSERT INTO public.workspace_features (workspace_id, feature) VALUES (test.id('W'), 'not-a-feature');
    v_state := 'ok';
  EXCEPTION WHEN OTHERS THEN
    v_state := SQLSTATE;
  END;
  PERFORM test.ok(v_state = '23514', 'the CHECK refuses a feature outside WORKSPACE_FEATURES', v_state);

  PERFORM test.anw('W', true);
  BEGIN
    INSERT INTO public.workspace_features (workspace_id, feature) VALUES (test.id('W'), 'anw');
    v_state := 'ok';
  EXCEPTION WHEN OTHERS THEN
    v_state := SQLSTATE;
  END;
  PERFORM test.ok(v_state = '23505', 'one row per workspace and feature', v_state);
  PERFORM test.ok(
    (SELECT enabled_at IS NOT NULL FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw'),
    'enabled_at is stamped by default');
  PERFORM test.anw('W', false);
END;
$$;

-- ── The functions keep their definer settings and grants ────────────────────
DO $$
DECLARE
  v_fn regprocedure;
  v_bad text := '';
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['public.anw__workspace_enabled(uuid)'::regprocedure,
                              'public.anw__guard(uuid)'::regprocedure,
                              'public.anw_workspace_enabled(uuid)'::regprocedure] LOOP
    IF NOT (SELECT p.prosecdef
                   AND EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%')
                   AND NOT EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')
              FROM pg_proc p WHERE p.oid = v_fn) THEN
      v_bad := v_bad || v_fn::text || ' ';
    END IF;
  END LOOP;
  PERFORM test.ok(v_bad = '', 'definers: SECURITY DEFINER, search_path pinned, no PUBLIC EXECUTE', v_bad);

  PERFORM test.ok(
    NOT has_function_privilege('anon', 'public.anw__workspace_enabled(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__workspace_enabled(uuid)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.anw__workspace_enabled(uuid)', 'EXECUTE'),
    'anw__workspace_enabled: the service role only');
  PERFORM test.ok(
    NOT has_function_privilege('anon', 'public.anw__guard(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__guard(uuid)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.anw__guard(uuid)', 'EXECUTE'),
    'anw__guard: the service role only');
  PERFORM test.ok(
    (SELECT p.provolatile = 's' FROM pg_proc p WHERE p.oid = 'public.anw_workspace_enabled(uuid)'::regprocedure)
    AND NOT has_function_privilege('anon', 'public.anw_workspace_enabled(uuid)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.anw_workspace_enabled(uuid)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.anw_workspace_enabled(uuid)', 'EXECUTE'),
    'anw_workspace_enabled: STABLE, signed-in people and the connector may ask, anon may not');
END;
$$;

-- ── every anw_* function refuses when the workspace is off ─────────────────
DO $$
DECLARE
  v_missing text;
BEGIN
  -- Off: the internal read is false and the guard refuses with the one sentence.
  PERFORM test.ok(public.anw__workspace_enabled(test.id('W')) = false, 'off: anw__workspace_enabled is false');
  PERFORM test.ok(test.guard('W') = '42501 Not available in this workspace.',
    'off: anw__guard refuses with "Not available in this workspace."', test.guard('W'));
  PERFORM test.ok(public.anw__workspace_enabled(test.id('nowhere')) = false
                  AND test.guard('nowhere') = '42501 Not available in this workspace.',
    'a workspace that doesn''t exist reads as off, in the same words');

  -- On: both pass.
  PERFORM test.anw('W', true);
  PERFORM test.ok(public.anw__workspace_enabled(test.id('W')) = true, 'on: anw__workspace_enabled is true');
  PERFORM test.ok(test.guard('W') = 'ok', 'on: anw__guard passes', test.guard('W'));
  PERFORM test.ok(public.anw__workspace_enabled(test.id('WX')) = false,
    'the switch is per workspace: another workspace stays off');

  -- A deleted workspace is off even with its row.
  UPDATE public.workspaces SET deleted_at = now() WHERE id = test.id('W');
  PERFORM test.ok(public.anw__workspace_enabled(test.id('W')) = false
                  AND test.guard('W') = '42501 Not available in this workspace.',
    'a deleted workspace reads as off');
  UPDATE public.workspaces SET deleted_at = NULL WHERE id = test.id('W');

  -- Off again: refused again.
  PERFORM test.anw('W', false);
  PERFORM test.ok(test.guard('W') = '42501 Not available in this workspace.', 'turned off again: refused again');

  -- Every ANW server function guards on the switch: each public anw_* function
  -- (other than the switch read itself and the internal anw__ helpers) calls
  -- anw__guard. Later blocks' functions fall under this check as they land.
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.proname)
    INTO v_missing
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.prokind = 'f'
     AND p.proname LIKE 'anw\_%'
     AND p.proname NOT LIKE 'anw\_\_%'
     AND p.proname <> 'anw_workspace_enabled'
     -- A person's own data export works whether or not ANW is on (ANW-14).
     AND p.proname <> 'anw_export'
     AND p.prosrc NOT LIKE '%anw\_\_guard(%';
  PERFORM test.ok(v_missing IS NULL, 'every anw_* function calls anw__guard', v_missing);
END;
$$;

-- ── anw_workspace_enabled answers only members ─────────────────────────────
DO $$
BEGIN
  PERFORM test.ok(test.enabled_as('O', 'W') = 'false' AND test.enabled_as('A', 'W') = 'false',
    'off: the owner and a member read false');

  PERFORM test.anw('W', true);
  PERFORM test.ok(test.enabled_as('O', 'W') = 'true', 'on: the owner reads true', test.enabled_as('O', 'W'));
  PERFORM test.ok(test.enabled_as('A', 'W') = 'true', 'on: a member reads true', test.enabled_as('A', 'W'));
  PERFORM test.ok(test.enabled_as('X', 'W') = 'false', 'on: a non-member reads false', test.enabled_as('X', 'W'));
  PERFORM test.ok(test.enabled_for_service('W') = true, 'on: the service role (the connector) reads true');
  PERFORM test.ok(test.enabled_as('X', 'WX') = 'false', 'X''s own workspace is still off');

  -- A member who leaves stops learning anything.
  DELETE FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('A');
  PERFORM test.ok(test.enabled_as('A', 'W') = 'false', 'a former member reads false', test.enabled_as('A', 'W'));

  -- Off again: the owner reads false (the data that made it on is the only thing gone).
  PERFORM test.anw('W', false);
  PERFORM test.ok(test.enabled_as('O', 'W') = 'false', 'turned off: the owner reads false');
END;
$$;
