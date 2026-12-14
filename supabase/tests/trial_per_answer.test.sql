-- AO-S1 · Trial per answer (supabase/migrations/20261208120400_ao_s1_trial_per_answer.sql;
-- REPLAN calls 25a, 27b, 33a). start-trial's own rules (the plan per answer,
-- joiners start nothing) are in supabase/functions/_shared/trial-request.test.ts.
--
-- Cast: O owns W and runs through a Team trial, its end, Pro, then Duo. M is a
-- member of W. P is invited during the trial and accepts after it ends. K owns
-- WK on Free and never had a plan; L is a member there (unchanged by 27b).
-- X is an outsider. Plans come from rows in the Stripe mirror, through the
-- real sync trigger and recompute_entitlement.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'P', 'K', 'L', 'X', 'T', 'S', 'N', 'I', 'J', 'Y', 'A']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'Northwind Studio'),
  (test.id('WK'), test.id('K'), 'Kept Free'),
  (test.id('WS'), test.id('S'), 'Switched in place'),
  (test.id('WI'), test.id('I'), 'Unfinished checkout'),
  (test.id('WY'), test.id('Y'), 'Paid Team');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'member'),
  (test.id('WK'), test.id('L'), 'member'),
  (test.id('W'), test.id('A'), 'admin'),
  (test.id('WS'), test.id('N'), 'member'),
  (test.id('WI'), test.id('J'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by) VALUES
  (test.id('KM'), test.id('W'), 'M agent', 'mdo_ao_s1', md5('db-test-ao-s1'), '{"contacts": "edit"}'::jsonb, test.id('M'));

-- A price per plan, and a subscription row the way the Sync Engine writes them.
INSERT INTO stripe.accounts (_raw_data) VALUES ('{"id": "acct_db_test", "object": "account"}'::jsonb)
ON CONFLICT DO NOTHING;
INSERT INTO stripe.prices (_account_id, _raw_data)
SELECT 'acct_db_test', jsonb_build_object('id', 'price_db_test_' || t, 'object', 'price',
                                           'metadata', jsonb_build_object('plan_tier', t))
  FROM unnest(ARRAY['pro', 'duo', 'team']) AS t
ON CONFLICT DO NOTHING;

CREATE FUNCTION test.sub(p_id text, p_who text, p_tier text, p_status text, p_source text, p_qty int)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO stripe.subscriptions (_account_id, _raw_data)
  VALUES ('acct_db_test', jsonb_build_object(
    'id', p_id, 'object', 'subscription', 'customer', 'cus_db_test_' || lower(p_who), 'status', p_status,
    'created', extract(epoch FROM now())::bigint,
    'trial_end', CASE WHEN p_status = 'trialing' THEN extract(epoch FROM now() + interval '14 days')::bigint END,
    'current_period_end', extract(epoch FROM now() + interval '14 days')::bigint,
    'metadata', jsonb_strip_nulls(jsonb_build_object('supabase_user_id', test.id(p_who), 'source', p_source)),
    'items', jsonb_build_object('data', jsonb_build_array(jsonb_build_object(
      'price', jsonb_build_object('id', 'price_db_test_' || p_tier), 'quantity', p_qty)))))
$$;
CREATE FUNCTION test.set_status(p_id text, p_status text) RETURNS void LANGUAGE sql AS $$
  UPDATE stripe.subscriptions SET _raw_data = jsonb_set(_raw_data, '{status}', to_jsonb(p_status))
   WHERE id = p_id
$$;
CREATE FUNCTION test.set_price(p_id text, p_tier text) RETURNS void LANGUAGE sql AS $$
  UPDATE stripe.subscriptions
     SET _raw_data = jsonb_set(_raw_data, '{items,data,0,price,id}', to_jsonb('price_db_test_' || p_tier))
   WHERE id = p_id
$$;
CREATE FUNCTION test.writes(p_ws text, p_who text) RETURNS boolean LANGUAGE sql AS $$
  SELECT 'contacts.create' = ANY (perms) FROM public.workspace_members
   WHERE workspace_id = test.id(p_ws) AND user_id = test.id(p_who)
$$;
CREATE FUNCTION test.invite(p_email text) RETURNS text LANGUAGE sql AS $$
  SELECT test.as_user('O', format($q$INSERT INTO public.workspace_invites (workspace_id, created_by, email, role)
    VALUES (%L, %L, %L, 'member')$q$, test.id('W'), test.id('O'), p_email))
$$;
CREATE FUNCTION test.add_contact(p_who text, p_name text) RETURNS text LANGUAGE sql AS $$
  SELECT test.try(p_who, format($q$SELECT public.contacts_op_create(%L, %L)$q$, test.id('W'), p_name))
$$;
CREATE FUNCTION test.state(p_who text, p_ws text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format('SELECT public.billing_plan_state(%L)',
    CASE WHEN p_ws IS NULL THEN NULL ELSE test.id(p_ws) END))::jsonb
$$;

DO $$
DECLARE
  r text;
  s jsonb;
  i int;
BEGIN
  -- Before any plan: the trial is still available.
  s := test.state('O', 'W');
  PERFORM test.ok(s->>'state' = 'trial_available' AND s->>'plan' = 'free', 'a new person can still start a trial', s::text);
  PERFORM test.ok((s->'workspace'->>'seat_limit')::int = 1, 'Free has one seat', s::text);

  -- 25a + 33a: a Team trial from start-trial (3 seats in Stripe).
  PERFORM test.sub('sub_db_test_o_trial', 'O', 'team', 'trialing', 'auto_trial', 3);
  s := test.state('O', 'W');
  PERFORM test.ok(s->>'state' = 'trialing' AND s->>'plan' = 'team', 'the Team trial reads as trialing on Team', s::text);
  PERFORM test.ok(s->>'trial_ends_at' IS NOT NULL, 'the trial''s end is reported', s::text);
  PERFORM test.ok((s->'workspace'->>'seat_limit')::int = 10, 'a Team trial lets the workspace reach 10', s::text);
  PERFORM test.ok((s->'workspace'->>'trial_seats')::int = 3, 'a Team trial starts at 3 seats', s::text);
  PERFORM test.ok((s->'workspace'->>'read_only')::boolean = false, 'nobody reads only during the trial', s::text);

  r := test.add_contact('M', 'During the trial');
  PERFORM test.ok(r = 'ok 1', 'a member adds a contact during the trial', r);

  -- Invites during the trial: one seat each past 3, up to 10 people.
  r := test.invite('db-test-p@example.com');
  PERFORM test.ok(r = 'ok 1', 'the owner invites a third person', r);
  r := test.invite('db-test-q@example.com');
  PERFORM test.ok(r = 'ok 1', 'and a fourth', r);
  s := test.state('M', 'W');
  PERFORM test.ok((s->'workspace'->>'seats_used')::int = 5 AND (s->'workspace'->>'trial_seats')::int = 5,
    'each invite past 3 people adds a seat (O, M, A and two invites)', s::text);
  FOR i IN 1..5 LOOP
    r := test.invite('db-test-more' || i || '@example.com');
  END LOOP;
  s := test.state('O', 'W');
  PERFORM test.ok((s->'workspace'->>'seats_used')::int = 10 AND (s->'workspace'->>'trial_seats')::int = 10,
    'invites fill the trial to 10 seats', s::text);
  r := test.invite('db-test-eleventh@example.com');
  PERFORM test.ok(r LIKE '42501%', 'an 11th invite is refused', r);
  -- Free up one seat for the late joiner below to stay within 10.
  DELETE FROM public.workspace_invites WHERE workspace_id = test.id('W') AND email = 'db-test-more5@example.com';

  -- A paid Team keeps its paid seats (unchanged): the trial's 10 is only for start-trial's trial.
  PERFORM test.ok(public.workspace_seat_cap(test.id('O')) = 10, 'server code reads the trial''s cap');

  -- 27b: the trial ends unpaid.
  PERFORM test.set_status('sub_db_test_o_trial', 'canceled');
  PERFORM test.ok((SELECT plan_tier::text FROM public.profiles WHERE id = test.id('O')) = 'free',
    'the owner is on Free after the trial');
  PERFORM test.ok(NOT (SELECT 'contacts.create' = ANY (perms) FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('M')),
    'the member''s permissions drop to view');
  PERFORM test.ok((SELECT 'contacts.view' = ANY (perms) FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('M')),
    'and the member still reads');
  r := test.add_contact('M', 'After the trial');
  PERFORM test.ok(r = 'P0001 You don''t have edit access to Contacts in this workspace.', 'a member can''t add a contact after the trial', r);
  PERFORM test.ok((SELECT m.role = 'viewer' AND r.system_key = 'admin'
                      FROM public.workspace_members m JOIN public.workspace_roles r ON r.id = m.role_id
                     WHERE m.workspace_id = test.id('W') AND m.user_id = test.id('A')),
    'an admin reads as a viewer after the trial, and keeps the admin role underneath');
  PERFORM test.ok(NOT test.writes('W', 'A'), 'and has view permissions only');
  r := test.as_user('O', format($q$SELECT public.contacts_op_create(%L, 'Owner after the trial')$q$, test.id('W')));
  PERFORM test.ok(r = 'ok 1', 'the owner still writes', r);
  r := test.as_key('KM', format($q$SELECT public.contacts_op_create(%L, 'Agent')$q$, test.id('W')));
  PERFORM test.ok(r = 'P0001 You don''t have edit access to Contacts in this workspace.', 'the member''s agent key can''t write either', r);
  r := test.value_as('M', format($q$SELECT public.perm_can_view(%L, 'contacts') AND public.perm_can_view(%L, 'tasks')$q$,
    test.id('W'), test.id('W')));
  PERFORM test.ok(r = 'true', 'the member still opens Contacts and Tasks', r);

  s := test.state('M', 'W');
  PERFORM test.ok((s->'workspace'->>'read_only')::boolean, 'the plan read tells the member they read only', s::text);
  s := test.state('O', 'W');
  PERFORM test.ok(s->>'state' = 'trial_used' AND s->>'plan' = 'free', 'the owner''s trial reads as used', s::text);
  PERFORM test.ok((s->'workspace'->>'read_only')::boolean = false, 'the owner doesn''t read only', s::text);
  PERFORM test.ok(s->'workspace'->'trial_seats' = 'null'::jsonb, 'no trial seats once the trial ended', s::text);

  -- A person invited during the trial who accepts after it ends reads only too.
  r := test.as_user('P', format('SELECT public.workspace_op_accept_invite(%L)',
    (SELECT token FROM public.workspace_invites WHERE workspace_id = test.id('W') AND email = 'db-test-p@example.com')));
  PERFORM test.ok(r = 'ok 1', 'P accepts the invite sent during the trial', r);
  PERFORM test.ok(NOT (SELECT 'contacts.create' = ANY (perms) FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('P')),
    'a late joiner reads only');

  -- Pro is one person: members still read only.
  PERFORM test.sub('sub_db_test_o_pro', 'O', 'pro', 'active', NULL, 1);
  PERFORM test.ok((SELECT plan_tier::text FROM public.profiles WHERE id = test.id('O')) = 'pro', 'the owner picks Pro');
  r := test.add_contact('M', 'On Pro');
  PERFORM test.ok(r = 'P0001 You don''t have edit access to Contacts in this workspace.', 'members still read only on Pro', r);

  -- Picking Duo or Team gives writing back to everyone.
  PERFORM test.sub('sub_db_test_o_duo', 'O', 'duo', 'active', NULL, 1);
  PERFORM test.ok((SELECT plan_tier::text FROM public.profiles WHERE id = test.id('O')) = 'duo', 'the owner picks Duo');
  r := test.add_contact('M', 'On Duo');
  PERFORM test.ok(r = 'ok 1', 'the member writes again', r);
  PERFORM test.ok((SELECT 'contacts.create' = ANY (perms) FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('P')),
    'and so does the late joiner');
  PERFORM test.ok((SELECT role FROM public.workspace_members
                     WHERE workspace_id = test.id('W') AND user_id = test.id('A')) = 'admin'
                AND test.writes('W', 'A'),
    'the admin is an admin again on Duo');
  s := test.state('O', 'W');
  PERFORM test.ok(s->>'state' = 'paying' AND s->>'plan' = 'duo', 'a paid Duo reads as paying', s::text);

  -- An owner who never had Duo or Team keeps today's behaviour.
  PERFORM test.ok((SELECT 'contacts.create' = ANY (perms) FROM public.workspace_members WHERE workspace_id = test.id('WK') AND user_id = test.id('L')),
    'a member of a Free workspace that never had a team plan still writes');
  s := test.state('L', 'WK');
  PERFORM test.ok((s->'workspace'->>'read_only')::boolean = false, 'and isn''t told they read only', s::text);

  -- The plan read answers only about the caller and their own workspaces.
  s := test.state('X', 'W');
  PERFORM test.ok(s->'workspace' = 'null'::jsonb, 'an outsider gets no workspace facts', s::text);
  s := test.state('X', NULL);
  PERFORM test.ok(s->>'state' = 'trial_available', 'the read works without a workspace', s::text);
  r := test.try(NULL, 'SELECT public.billing_plan_state(NULL)');
  PERFORM test.ok(r = '42501 not authenticated', 'signed out, the read is refused', r);

  -- The owner changes: the new owner's plan decides. O's plans end, so W's
  -- members read only, in the email lane too; then O hands W to T, who pays
  -- for Team, and the members write again (re-resolved under O's own call).
  PERFORM test.set_status('sub_db_test_o_duo', 'canceled');
  PERFORM test.set_status('sub_db_test_o_pro', 'canceled');
  PERFORM test.ok((SELECT plan_tier::text FROM public.profiles WHERE id = test.id('O')) = 'free', 'O''s plans end');
  PERFORM test.ok(public.module_member_permission(test.id('W'), test.id('M'), 'email') = 'view',
    'a member who reads only gets view in the email lane');
  PERFORM test.ok(public.module_member_permission(test.id('WK'), test.id('L'), 'email') = 'edit',
    'the email lane is unchanged elsewhere');
  PERFORM test.sub('sub_db_test_t_team', 'T', 'team', 'active', NULL, 5);
  INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('W'), test.id('T'), 'member');
  r := test.as_user('O', format('SELECT public.workspace_op_transfer_ownership(%L)',
    (SELECT id FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('T'))));
  PERFORM test.ok(r = 'ok 1', 'O hands the workspace to T', r);
  PERFORM test.ok((SELECT 'contacts.create' = ANY (perms) FROM public.workspace_members
                    WHERE workspace_id = test.id('W') AND user_id = test.id('M')),
    'members write again under the new owner''s Team plan');
  PERFORM test.ok(public.module_member_permission(test.id('W'), test.id('M'), 'email') = 'edit',
    'and the email lane gives edit again');
  PERFORM test.ok((SELECT 'contacts.create' = ANY (perms) FROM public.workspace_members
                    WHERE workspace_id = test.id('W') AND user_id = test.id('O')),
    'the outgoing owner, now an admin, writes too');
  PERFORM test.set_status('sub_db_test_t_team', 'canceled');
  PERFORM test.ok((SELECT NOT ('contacts.create' = ANY (perms)) FROM public.workspace_members
                    WHERE workspace_id = test.id('W') AND user_id = test.id('O')),
    'when T''s Team ends, the outgoing owner reads only like any member');

  -- A dated plan grant on the workspace (TX-9b's function; a stub here when it
  -- isn't there yet) keeps the plan on, as chat reads it.
  PERFORM test.ok(NOT test.writes('W', 'M'), 'setup: W''s members read only after T''s Team ends');
  IF to_regprocedure('public.plan_grant_effective_tier(uuid)') IS NULL THEN
    EXECUTE format($f$CREATE FUNCTION public.plan_grant_effective_tier(p_workspace_id uuid) RETURNS text
      LANGUAGE sql STABLE AS $b$ SELECT 'team'::text WHERE p_workspace_id = %L::uuid $b$ $f$, test.id('W'));
    PERFORM public.plan__reresolve_members(test.id('W'), NULL);
    PERFORM test.ok(test.writes('W', 'M'), 'a Team grant on the workspace lets members write');
    DROP FUNCTION public.plan_grant_effective_tier(uuid);
    PERFORM public.plan__reresolve_members(test.id('W'), NULL);
    PERFORM test.ok(NOT test.writes('W', 'M'), 'and without it they read only again');
  END IF;

  -- The workspace keeps its history across a hand-off: T (whose Team ended)
  -- hands W to P, who never had a plan, and the members still read only.
  r := test.as_user('T', format('SELECT public.workspace_op_transfer_ownership(%L)',
    (SELECT id FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('P'))));
  PERFORM test.ok(r = 'ok 1', 'T hands W to P', r);
  PERFORM test.ok(NOT test.writes('W', 'M') AND NOT test.writes('W', 'T'),
    'members still read only under an owner who never had a plan');

  -- A Team trial switched to Pro in place (create-checkout-session updates the
  -- subscription's price): the Team still counts once it was on Team.
  PERFORM test.sub('sub_db_test_s_trial', 'S', 'team', 'trialing', 'auto_trial', 3);
  PERFORM test.ok((SELECT team_plan_since IS NOT NULL FROM public.workspaces WHERE id = test.id('WS')),
    'reaching Team stamps the workspace''s team_plan_since');
  PERFORM test.ok((SELECT team_plan_since IS NULL FROM public.workspaces WHERE id = test.id('WK')),
    'a workspace whose owner never had Duo or Team has none');
  PERFORM test.ok(test.writes('WS', 'N'), 'a member writes during the Team trial');
  PERFORM test.set_price('sub_db_test_s_trial', 'pro');
  PERFORM test.ok((SELECT plan_tier::text FROM public.profiles WHERE id = test.id('S')) = 'pro',
    'the trial is switched to Pro in place');
  PERFORM test.ok(NOT test.writes('WS', 'N'), 'members read only once the plan is below Duo');
  PERFORM test.set_status('sub_db_test_s_trial', 'canceled');
  PERFORM test.ok(NOT test.writes('WS', 'N'), 'and still after the switched trial ends');
  r := test.as_user('S', format($q$UPDATE public.workspaces SET team_plan_since = NULL WHERE id = %L$q$, test.id('WS')));
  PERFORM test.ok((SELECT team_plan_since IS NOT NULL FROM public.workspaces WHERE id = test.id('WS')),
    'the owner can''t clear team_plan_since', r);
  r := test.as_user('K', format($q$UPDATE public.workspaces SET team_plan_since = now(), name = 'Kept Free' WHERE id = %L$q$, test.id('WK')));
  PERFORM test.ok((SELECT team_plan_since IS NULL FROM public.workspaces WHERE id = test.id('WK')),
    'nor set one: a client''s value is ignored', r);

  -- A checkout that never finished doesn't count as Duo or Team, or as a used trial.
  PERFORM test.sub('sub_db_test_i_incomplete', 'I', 'team', 'incomplete_expired', NULL, 3);
  PERFORM test.ok(test.writes('WI', 'J'), 'an unfinished Team checkout doesn''t make members read only');
  s := test.state('I', 'WI');
  PERFORM test.ok((s->'workspace'->>'read_only')::boolean = false, 'nor tells them they read only', s::text);
  PERFORM test.ok(s->>'state' = 'trial_used',
    'it does use the one trial per person, as start-trial counts it', s::text);

  -- A paid Team keeps its paid seats; so does a checkout trial (not start-trial's).
  PERFORM test.sub('sub_db_test_y_team', 'Y', 'team', 'active', NULL, 5);
  PERFORM test.ok(public.workspace_seat_cap(test.id('Y')) = 5, 'a paid Team with 5 seats caps at 5');
  PERFORM test.set_status('sub_db_test_y_team', 'trialing');
  PERFORM test.ok(public.workspace_seat_cap(test.id('Y')) = 5, 'a checkout Team trial keeps its 5 seats');
  s := test.state('Y', 'WY');
  PERFORM test.ok(s->'workspace'->'trial_seats' = 'null'::jsonb, 'and has no start-trial seat count', s::text);

  -- Founders: no limit and their own state.
  UPDATE public.profiles SET plan_tier = 'founder' WHERE id = test.id('K');
  s := test.state('K', 'WK');
  PERFORM test.ok(s->>'state' = 'founder' AND s->'workspace'->'seat_limit' = 'null'::jsonb,
    'a founder reads as founder with no seat limit', s::text);

  -- And the reverse: K's workspace (K is a founder now), which never had Duo or Team, handed to
  -- T (whose own Team ended, and who owns nothing now) doesn't lock its members.
  INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('WK'), test.id('T'), 'member');
  r := test.as_user('K', format('SELECT public.workspace_op_transfer_ownership(%L)',
    (SELECT id FROM public.workspace_members WHERE workspace_id = test.id('WK') AND user_id = test.id('T'))));
  PERFORM test.ok(r = 'ok 1', 'K hands WK to T', r);
  PERFORM test.ok(test.writes('WK', 'L'), 'a workspace that never had Duo or Team stays writable for its members');

  -- Grants.
  PERFORM test.ok(has_function_privilege('authenticated', 'public.billing_plan_state(uuid)', 'EXECUTE'),
    'the app can call billing_plan_state');
  PERFORM test.ok(NOT has_function_privilege('anon', 'public.billing_plan_state(uuid)', 'EXECUTE'),
    'anon can''t');
  PERFORM test.ok(NOT has_function_privilege('authenticated', 'public.plan__members_read_only(uuid)', 'EXECUTE')
              AND NOT has_function_privilege('anon', 'public.plan__members_read_only(uuid)', 'EXECUTE')
              AND has_function_privilege('service_role', 'public.plan__members_read_only(uuid)', 'EXECUTE'),
    'plan__members_read_only is server-only');
  PERFORM test.ok(NOT has_function_privilege('authenticated', 'public.plan__subscriptions_of(uuid)', 'EXECUTE')
              AND NOT has_function_privilege('anon', 'public.plan__subscriptions_of(uuid)', 'EXECUTE')
              AND has_function_privilege('service_role', 'public.plan__subscriptions_of(uuid)', 'EXECUTE'),
    'plan__subscriptions_of is server-only');
  PERFORM test.ok(NOT has_function_privilege('authenticated', 'private.profiles__plan_reresolve_members()', 'EXECUTE')
              AND NOT has_function_privilege('anon', 'private.profiles__plan_reresolve_members()', 'EXECUTE')
              AND NOT has_function_privilege('authenticated', 'private.workspaces__owner_reresolve_members()', 'EXECUTE')
              AND NOT has_function_privilege('authenticated', 'public.plan__reresolve_members(uuid, uuid)', 'EXECUTE')
              AND NOT has_function_privilege('anon', 'public.plan__reresolve_members(uuid, uuid)', 'EXECUTE')
              AND has_function_privilege('service_role', 'public.plan__reresolve_members(uuid, uuid)', 'EXECUTE'),
    'the re-resolve functions are server-only');
  PERFORM test.ok(NOT has_function_privilege('authenticated', 'public.module_member_permission(uuid, uuid, text)', 'EXECUTE')
              AND NOT has_function_privilege('anon', 'public.module_member_permission(uuid, uuid, text)', 'EXECUTE'),
    'module_member_permission keeps its server-only grants');
  PERFORM test.ok(coalesce(current_setting('plan.reresolve', true), '') = '',
    'the re-resolve flag is cleared after every re-resolve');
END;
$$;
