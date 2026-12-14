-- ANW-5 (specs/anw-v1.md decision 9, AC7, AC8): leases.
-- AC7: a D.I. writing a task or calendar event holds its lease for the
-- workspace's lease length (15 min), renewed by each write or heartbeat;
-- another D.I.'s write is refused (55P03, naming the holder and the expiry);
-- a person's write is never refused because of a lease.
-- AC8: a lease that isn't renewed is freed by the reaper (every minute).
--
-- Cast: O owns W (Duo, ANW on). M and N are admins, each with a D.I. (Act on
-- Tasks and Calendar) and a key bound to it (KM, KN). KP is M's unbound key.
-- X is an outsider. T is a shared task. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N', 'X']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Nora North' WHERE id = test.id('N');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'ANW leases');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'admin')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_leases.test.sql')
ON CONFLICT DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001');

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;

-- A key call's single value, or '<sqlstate> <message>'.
CREATE FUNCTION test.key_val(p_key text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  PERFORM set_config('request.headers', json_build_object('x-moduo-key-id', test.ref(p_key))::text, true);
  SET LOCAL ROLE service_role;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.headers', '{}', true);
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.headers', '{}', true);
  RETURN SQLSTATE || ' ' || SQLERRM;
END;
$$;

CREATE FUNCTION test.di(p_who text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.delegated_identities
   WHERE workspace_id = test.id('W') AND principal_id = test.id(p_who) AND state <> 'revoked'
$$;

CREATE FUNCTION test.make_key(p_who text, p_name text, p_di uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  v := test.value_as(p_who, format(
    $q$SELECT (public.workspace_api_keys_create(%L, %L, '{"tasks": "edit", "calendar": "edit"}'::jsonb, NULL, %L)).id::text$q$,
    test.id('W'), p_name, p_di));
  IF v ~ '^[0-9a-f-]{36}$' THEN
    INSERT INTO test.ids VALUES (p_name, v::uuid) ON CONFLICT (name) DO UPDATE SET id = EXCLUDED.id;
    RETURN 'ok';
  END IF;
  RETURN v;
END;
$$;

-- The live lease on an item, if any.
CREATE FUNCTION test.live(p_type text, p_id uuid) RETURNS public.anw_leases LANGUAGE sql AS $$
  SELECT * FROM public.anw_leases WHERE entity_type = p_type AND entity_id = p_id AND released_at IS NULL
$$;

CREATE FUNCTION test.set_title(p_key text, p_title text) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format($q$SELECT (public.tasks_op_update(%L, %L, %L::jsonb)).title$q$,
    test.id('W'), test.ref('T'), jsonb_build_object('title', p_title)))
$$;

CREATE FUNCTION test.set_status(p_key text, p_status text) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format($q$SELECT (public.tasks_op_set_status(%L, %L, %L)).status$q$,
    test.id('W'), test.ref('T'), p_status))
$$;

CREATE FUNCTION test.set_status_of(p_key text, p_task text, p_status text) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format($q$SELECT (public.tasks_op_set_status(%L, %L, %L)).status$q$,
    test.id('W'), test.ref(p_task), p_status))
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
  v_act text := '{"tasks": "act", "calendar": "act", "notes": "act", "contacts": "act", "chat": "act"}';
BEGIN
  v := test.as_user('M', format('SELECT public.anw_op_di_create(%L, %L::jsonb)', test.id('W'), v_act));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I.', v);
  v := test.as_user('N', format('SELECT public.anw_op_di_create(%L, %L::jsonb)', test.id('W'), v_act));
  PERFORM test.ok(v LIKE 'ok %', 'setup: N has a D.I.', v);
  PERFORM test.ok(test.make_key('M', 'KM', test.di('M')) = 'ok', 'setup: KM is bound to M''s D.I.');
  PERFORM test.ok(test.make_key('N', 'KN', test.di('N')) = 'ok', 'setup: KN is bound to N''s D.I.');
  PERFORM test.ok(test.make_key('M', 'KP', NULL) = 'ok', 'setup: KP is M''s unbound key');
  v := test.value_as('M', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb) #>> '{task,id}'$q$,
    test.id('W'), jsonb_build_object('title', 'Shared work', 'bucket_id', test.id('SB'))));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: M (the person) creates task T', v);
  INSERT INTO test.ids VALUES ('T', v::uuid);
  PERFORM test.ok(test.live('task', test.ref('T')) IS NULL, 'a person''s write takes no lease');
END $$;

-- ── a D.I. write takes the lease; another D.I. is refused; a person is not ──
DO $$
DECLARE
  l public.anw_leases;
  v text;
BEGIN
  v := test.set_status('KM', 'in_progress');
  PERFORM test.ok(v = 'in_progress', 'M''s D.I. writes T', v);
  l := test.live('task', test.ref('T'));
  PERFORM test.ok(l.di_id = test.di('M'), 'and holds T''s lease', coalesce(l.di_id::text, 'no lease'));
  PERFORM test.ok(l.expires_at = now() + interval '15 minutes', 'for 15 minutes', l.expires_at::text);
  PERFORM test.ok(l.workspace_id = test.id('W'), 'in T''s workspace');

  -- Each write renews it.
  UPDATE public.anw_leases SET expires_at = now() + interval '1 minute' WHERE id = l.id;
  v := test.set_title('KM', 'Shared work, renamed');
  PERFORM test.ok(v = 'Shared work, renamed', 'M''s D.I. writes T again (an update, not a guarded op)', v);
  l := test.live('task', test.ref('T'));
  PERFORM test.ok(l.expires_at = now() + interval '15 minutes', 'the write renewed the lease', l.expires_at::text);
  PERFORM test.ok((SELECT count(*) FROM public.anw_leases WHERE entity_id = test.ref('T')) = 1,
    'renewing keeps one lease row');

  -- Another D.I. is refused, by the holder's name and the expiry time.
  v := test.set_status('KN', 'done');
  PERFORM test.ok(v = '55P03 Held by Mike''s agent until ' || to_char(l.expires_at AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC.',
    'another D.I.''s guarded write is refused, naming the holder and the expiry', v);
  v := test.set_title('KN', 'Nora was here');
  PERFORM test.ok(v LIKE '55P03 Held by Mike''s agent until %', 'and so is its plain update', v);
  PERFORM test.ok((SELECT title FROM public.tasks WHERE id = test.ref('T')) = 'Shared work, renamed'
                  AND (SELECT status FROM public.tasks WHERE id = test.ref('T')) <> 'done',
    'the refused writes changed nothing');
  PERFORM test.ok((test.live('task', test.ref('T'))).di_id = test.di('M'), 'M''s D.I. still holds T');

  -- A person is never refused, and takes no lease.
  v := test.value_as('N', format($q$SELECT (public.tasks_op_update(%L, %L, '{"title": "Nora by hand"}'::jsonb)).title$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok(v = 'Nora by hand', 'a person''s write goes through while a D.I. holds the lease', v);
  v := test.value_as('N', format($q$SELECT (public.tasks_op_set_status(%L, %L, 'todo')).status$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok(v = 'todo', 'so does a person''s guarded op', v);
  PERFORM test.ok((test.live('task', test.ref('T'))).di_id = test.di('M'), 'and leaves the D.I.''s lease alone');

  -- An unbound key is its person: never refused, no lease.
  v := test.key_val('KP', format($q$SELECT (public.tasks_op_update(%L, %L, '{"title": "Unbound"}'::jsonb)).title$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok(v = 'Unbound', 'an unbound key writes through a lease', v);
END $$;

-- ── Heartbeat and release ───────────────────────────────────────────────────
DO $$
DECLARE
  l public.anw_leases;
  v text;
BEGIN
  l := test.live('task', test.ref('T'));
  UPDATE public.anw_leases SET expires_at = now() + interval '2 minutes' WHERE id = l.id;
  v := test.key_val('KM', format($q$SELECT (public.anw_op_lease_heartbeat(%L, 'task', %L)).expires_at::text$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok((test.live('task', test.ref('T'))).expires_at = now() + interval '15 minutes',
    'a heartbeat renews the holder''s lease', v);
  v := test.key_val('KN', format($q$SELECT (public.anw_op_lease_heartbeat(%L, 'task', %L)).expires_at::text$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok(v LIKE '55P03 Held by Mike''s agent until %', 'another D.I.''s heartbeat is refused', v);
  v := test.key_val('KN', format($q$SELECT (public.anw_op_lease_release(%L, 'task', %L))::text$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok(v LIKE '55P03 Held by Mike''s agent until %', 'and so is its release', v);
  v := test.as_user('M', format($q$SELECT public.anw_op_lease_heartbeat(%L, 'task', %L)$q$, test.id('W'), test.ref('T')));
  PERFORM test.ok(v NOT LIKE 'ok %', 'a person can''t heartbeat (leases are a D.I.''s)', v);

  v := test.key_val('KM', format($q$SELECT (public.anw_op_lease_release(%L, 'task', %L))::text$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok(test.live('task', test.ref('T')) IS NULL, 'the holder releases the lease', v);
  PERFORM test.ok((SELECT released_at FROM public.anw_leases WHERE id = l.id) = now(),
    'release is an UPDATE: the row stays, released');
  v := test.key_val('KM', format($q$SELECT (public.anw_op_lease_release(%L, 'task', %L))::text$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok(v NOT LIKE '55P03%' AND v NOT LIKE 'P0001%', 'releasing again is a no-op', v);

  v := test.set_status('KN', 'in_progress');
  PERFORM test.ok(v = 'in_progress', 'once released, another D.I. writes', v);
  PERFORM test.ok((test.live('task', test.ref('T'))).di_id = test.di('N'), 'and takes the lease');
END $$;

-- ── An expired lease frees the item ─────────────────────────────────────────
DO $$
DECLARE
  l public.anw_leases;
  v text;
BEGIN
  l := test.live('task', test.ref('T'));
  UPDATE public.anw_leases SET expires_at = now() - interval '1 second' WHERE id = l.id;
  v := test.set_status('KM', 'todo');
  PERFORM test.ok(v = 'todo', 'an expired lease doesn''t refuse another D.I.', v);
  PERFORM test.ok((test.live('task', test.ref('T'))).di_id = test.di('M'), 'which takes the lease');
  PERFORM test.ok((SELECT released_at FROM public.anw_leases WHERE id = l.id) IS NOT NULL,
    'the expired lease was released, not deleted');
END $$;

-- ── an expired lease is freed by the reaper ─────────────────────────────────
DO $$
DECLARE
  l public.anw_leases;
  n integer;
BEGIN
  l := test.live('task', test.ref('T'));
  UPDATE public.anw_leases SET expires_at = now() - interval '30 seconds' WHERE id = l.id;
  n := public.anw__leases_reap();
  PERFORM test.ok(n >= 1, 'the reaper frees expired leases', n::text);
  PERFORM test.ok(test.live('task', test.ref('T')) IS NULL, 'T has no live lease after the reaper ran');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.anw_leases WHERE id = l.id AND released_at IS NOT NULL),
    'the reaper releases by UPDATE');
  PERFORM test.ok(EXISTS (SELECT 1 FROM private.job_steps WHERE name = 'anw-leases-reap' AND period_min = 1
                            AND sql LIKE '%anw__leases_reap%'),
    'the reaper runs every minute (freed within a minute of expiry)');
  PERFORM test.ok(public.anw__leases_reap() = 0, 'a live or released lease is left alone');
END $$;

-- ── The workspace's lease length ────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  INSERT INTO public.anw_workspace_state (workspace_id, lease_minutes) VALUES (test.id('W'), 30)
  ON CONFLICT (workspace_id) DO UPDATE SET lease_minutes = 30;
  v := test.set_status('KN', 'in_progress');
  PERFORM test.ok((test.live('task', test.ref('T'))).expires_at = now() + interval '30 minutes',
    'the lease runs for the workspace''s lease length', v);
  BEGIN
    UPDATE public.anw_workspace_state SET lease_minutes = 4 WHERE workspace_id = test.id('W');
    PERFORM test.ok(false, 'a lease length under 5 minutes is refused');
  EXCEPTION WHEN check_violation THEN
    PERFORM test.ok(true, 'a lease length under 5 minutes is refused');
  END;
  UPDATE public.anw_workspace_state SET lease_minutes = 15 WHERE workspace_id = test.id('W');
END $$;

-- ── Calendar events ─────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
  l public.anw_leases;
BEGIN
  v := test.key_val('KM', format($q$SELECT (public.calendar_op_event_create(p_workspace_id => %L, p_title => 'Sync',
    p_starts_at => '2030-03-05 09:00+00', p_ends_at => '2030-03-05 10:00+00')).id::text$q$, test.id('W')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'M''s D.I. creates an event', v);
  INSERT INTO test.ids VALUES ('E', v::uuid);
  v := test.key_val('KM', format($q$SELECT (public.calendar_op_event_update(%L, %L, '{"title": "Sync, moved"}'::jsonb)).title$q$,
    test.id('W'), test.ref('E')));
  PERFORM test.ok(v = 'Sync, moved', 'and updates it', v);
  l := test.live('event', test.ref('E'));
  PERFORM test.ok(l.di_id = test.di('M') AND l.expires_at = now() + interval '15 minutes',
    'the event write takes the event''s lease', coalesce(l.di_id::text, 'no lease'));
  v := test.value_as('M', format($q$SELECT (public.calendar_op_event_update(%L, %L, '{"title": "By hand"}'::jsonb)).title$q$,
    test.id('W'), test.ref('E')));
  PERFORM test.ok(v = 'By hand', 'the person writes their event while their D.I. holds it', v);
  -- Another D.I. holding the event's lease refuses this one's write.
  UPDATE public.anw_leases SET di_id = test.di('N') WHERE id = l.id;
  v := test.key_val('KM', format($q$SELECT (public.calendar_op_event_update(%L, %L, '{"title": "Again"}'::jsonb)).title$q$,
    test.id('W'), test.ref('E')));
  PERFORM test.ok(v LIKE '55P03 Held by Nora''s agent until %', 'an event held by another D.I. is refused', v);
  UPDATE public.anw_leases SET di_id = test.di('M') WHERE id = l.id;
END $$;

-- ── A heartbeat needs write access to the item ──────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  PERFORM test.value_as('M', format($q$SELECT public.workspace_api_keys_set_scopes(%L, '{"tasks": "view", "calendar": "edit"}'::jsonb)$q$,
    test.ref('KM')));
  PERFORM public.anw__lease_touch(test.id('W'), 'task', test.ref('T')) ;  -- no-op: no key context
  UPDATE public.anw_leases SET di_id = test.di('M') WHERE entity_id = test.ref('T') AND released_at IS NULL;
  v := test.key_val('KM', format($q$SELECT (public.anw_op_lease_heartbeat(%L, 'task', %L)).expires_at::text$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok(v LIKE '42501 You can''t write to this item%', 'a D.I. whose key lost Tasks: Edit can''t renew its lease', v);
  v := test.key_val('KM', format($q$SELECT (public.anw_op_lease_release(%L, 'task', %L))::text$q$,
    test.id('W'), test.ref('T')));
  PERFORM test.ok(v = 'true', 'but can still release it', v);
  PERFORM test.value_as('M', format($q$SELECT public.workspace_api_keys_set_scopes(%L, '{"tasks": "edit", "calendar": "edit"}'::jsonb)$q$,
    test.ref('KM')));
  v := test.set_status('KN', 'in_progress');
  PERFORM test.ok(v = 'in_progress', 'setup: N''s D.I. holds T again', v);
END $$;

-- ── A system write under share.bypass takes no lease ───────────────────────
-- Deleting a parent moves its subtasks to the top level as Moduo's own work
-- (share.bypass): that isn't the D.I. writing the subtask, so it neither takes
-- the subtask's lease nor is refused by another D.I.'s.
DO $$
DECLARE
  v text;
BEGIN
  v := test.value_as('M', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb) #>> '{task,id}'$q$,
    test.id('W'), jsonb_build_object('title', 'Parent', 'bucket_id', test.id('SB'))));
  INSERT INTO test.ids VALUES ('P', v::uuid);
  v := test.value_as('M', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb) #>> '{task,id}'$q$,
    test.id('W'), jsonb_build_object('title', 'Held child', 'bucket_id', test.id('SB'), 'parent_id', test.ref('P'))));
  INSERT INTO test.ids VALUES ('C1', v::uuid);
  v := test.value_as('M', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb) #>> '{task,id}'$q$,
    test.id('W'), jsonb_build_object('title', 'Free child', 'bucket_id', test.id('SB'), 'parent_id', test.ref('P'))));
  INSERT INTO test.ids VALUES ('C2', v::uuid);
  PERFORM test.ok((SELECT count(*) FROM public.tasks WHERE parent_id = test.ref('P')) = 2, 'setup: P has two subtasks');

  v := test.key_val('KN', format($q$SELECT (public.tasks_op_update(%L, %L, '{"title": "Held child, Nora''s"}'::jsonb)).title$q$,
    test.id('W'), test.ref('C1')));
  PERFORM test.ok((test.live('task', test.ref('C1'))).di_id = test.di('N'), 'setup: N''s D.I. holds subtask C1', v);

  v := test.key_val('KM', format($q$SELECT (public.tasks_op_update(%L, %L, '{"deleted_at": "2030-01-01T00:00:00Z"}'::jsonb)).id::text$q$,
    test.id('W'), test.ref('P')));
  PERFORM test.ok(v = test.ref('P')::text, 'M''s D.I. deletes P although N''s D.I. holds its subtask', v);
  PERFORM test.ok((SELECT parent_id FROM public.tasks WHERE id = test.ref('C1')) IS NULL
                  AND (SELECT parent_id FROM public.tasks WHERE id = test.ref('C2')) IS NULL,
    'its subtasks moved to the top level');
  PERFORM test.ok((test.live('task', test.ref('C1'))).di_id = test.di('N'),
    'the held subtask''s lease stays N''s D.I.''s');
  PERFORM test.ok(test.live('task', test.ref('C2')) IS NULL,
    'the free subtask takes no lease (the move was Moduo''s, not the D.I.''s)');
  PERFORM test.ok((test.live('task', test.ref('P'))).di_id = test.di('M'), 'the deleted parent is M''s D.I.''s');
END $$;

-- ── Purging a trashed item: no lease, but refused while another D.I. holds it
DO $$
DECLARE
  v text;
BEGIN
  v := test.key_val('KN', format($q$SELECT public.tasks_op_trash_purge(%L, 'task', %L)::text$q$,
    test.id('W'), test.ref('P')));
  PERFORM test.ok(v LIKE '55P03 Held by Mike''s agent until %', 'N''s D.I. can''t purge a trashed task M''s D.I. holds', v);
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.tasks WHERE id = test.ref('P')), 'and the task is still there');
  v := test.key_val('KM', format($q$SELECT public.tasks_op_trash_purge(%L, 'task', %L)::text$q$,
    test.id('W'), test.ref('P')));
  PERFORM test.ok(v LIKE '{%"tasks": 1%', 'the holder''s D.I. purges it', v);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.tasks WHERE id = test.ref('P')), 'the task is gone');
  PERFORM test.ok(test.live('task', test.ref('P')) IS NULL, 'and its lease is released, not left on a gone item');

  -- A task trashed by its person, then purged by a D.I.: no lease row at all.
  v := test.value_as('M', format($q$SELECT (public.tasks_op_update(%L, %L, '{"deleted_at": "2030-01-01T00:00:00Z"}'::jsonb)).id::text$q$,
    test.id('W'), test.ref('C2')));
  PERFORM test.ok(v = test.ref('C2')::text, 'setup: M (the person) trashes C2', v);
  v := test.key_val('KN', format($q$SELECT public.tasks_op_trash_purge(%L, 'task', %L)::text$q$,
    test.id('W'), test.ref('C2')));
  PERFORM test.ok(v LIKE '{%"tasks": 1%', 'N''s D.I. purges a trashed task nobody holds', v);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.anw_leases WHERE entity_id = test.ref('C2')),
    'the purge takes no lease on the vanishing task');

  UPDATE public.anw_leases SET released_at = now() WHERE entity_id = test.ref('C1') AND released_at IS NULL;
END $$;

-- ── anw_my_leases lists only the items the D.I.'s person can see ────────────
DO $$
DECLARE
  v text;
BEGIN
  -- H sits in N's own Inbox, which M can't see.
  v := test.value_as('N', format($q$SELECT public.tasks_op_create_with(%L, '{"title": "Nora''s own"}'::jsonb, '{}'::jsonb) #>> '{task,id}'$q$,
    test.id('W')));
  INSERT INTO test.ids VALUES ('H', v::uuid);
  PERFORM test.ok(NOT public.can_access('task', test.ref('H'), 'view', test.id('M')), 'setup: M can''t see H');
  INSERT INTO public.anw_leases (workspace_id, entity_type, entity_id, di_id, expires_at)
  VALUES (test.id('W'), 'task', test.ref('H'), test.di('M'), now() + interval '15 minutes');

  v := test.key_val('KM', format($q$SELECT coalesce(string_agg(entity_type || ':' || entity_id, ',' ORDER BY entity_type), '')
    FROM public.anw_my_leases(%L)$q$, test.id('W')));
  PERFORM test.ok(v NOT LIKE '%' || test.ref('H') || '%', 'a lease on an item the person can''t see isn''t listed', v);
  PERFORM test.ok(v LIKE '%event:' || test.ref('E') || '%', 'the D.I.''s visible event lease is listed', v);

  UPDATE public.anw_leases SET released_at = now() WHERE entity_id = test.ref('H') AND released_at IS NULL;
END $$;

-- ── An item the D.I.'s person can't see answers as if nobody held it ───────
-- Probing an id it can't see tells a D.I. nothing: not that the item exists,
-- nor which D.I. holds it. H sits in N's own Inbox and HE is N's own event.
DO $$
DECLARE
  v text;
  v_hb text;
  v_rel text;
  v_set text;
  v_ehb text;
  v_erel text;
BEGIN
  v := test.value_as('N', format($q$SELECT (public.calendar_op_event_create(p_workspace_id => %L, p_title => 'Nora''s own',
    p_starts_at => '2030-03-06 09:00+00', p_ends_at => '2030-03-06 10:00+00')).id::text$q$, test.id('W')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: N (the person) creates event HE', v);
  INSERT INTO test.ids VALUES ('HE', v::uuid);
  PERFORM test.ok(NOT public.can_access('event', test.ref('HE'), 'view', test.id('M')), 'setup: M can''t see HE');
  PERFORM test.ok(test.live('task', test.ref('H')) IS NULL AND test.live('event', test.ref('HE')) IS NULL,
    'setup: nobody holds H or HE');

  -- What M's D.I. hears about them while nobody holds them.
  v_hb := test.key_val('KM', format($q$SELECT (public.anw_op_lease_heartbeat(%L, 'task', %L)).id::text$q$,
    test.id('W'), test.ref('H')));
  v_rel := test.key_val('KM', format($q$SELECT public.anw_op_lease_release(%L, 'task', %L)::text$q$,
    test.id('W'), test.ref('H')));
  v_set := test.set_status_of('KM', 'H', 'done');
  v_ehb := test.key_val('KM', format($q$SELECT (public.anw_op_lease_heartbeat(%L, 'event', %L)).id::text$q$,
    test.id('W'), test.ref('HE')));
  v_erel := test.key_val('KM', format($q$SELECT public.anw_op_lease_release(%L, 'event', %L)::text$q$,
    test.id('W'), test.ref('HE')));
  PERFORM test.ok(v_hb LIKE 'P0002 You don''t hold%', 'unheld: the heartbeat says M''s D.I. holds no lease', v_hb);
  PERFORM test.ok(v_rel = 'false', 'unheld: the release releases nothing', v_rel);

  -- N's D.I. holds both.
  INSERT INTO public.anw_leases (workspace_id, entity_type, entity_id, di_id, expires_at) VALUES
    (test.id('W'), 'task', test.ref('H'), test.di('N'), now() + interval '15 minutes'),
    (test.id('W'), 'event', test.ref('HE'), test.di('N'), now() + interval '15 minutes');

  v := test.key_val('KM', format($q$SELECT (public.anw_op_lease_heartbeat(%L, 'task', %L)).id::text$q$,
    test.id('W'), test.ref('H')));
  PERFORM test.ok(v = v_hb, 'held by another D.I.: a heartbeat on a task M can''t see answers as if unheld', v);
  v := test.key_val('KM', format($q$SELECT public.anw_op_lease_release(%L, 'task', %L)::text$q$,
    test.id('W'), test.ref('H')));
  PERFORM test.ok(v = v_rel, 'and so does its release', v);
  v := test.set_status_of('KM', 'H', 'done');
  PERFORM test.ok(v = v_set, 'and a write to it (the task reads as missing, never as held)', v);
  v := test.key_val('KM', format($q$SELECT (public.anw_op_lease_heartbeat(%L, 'event', %L)).id::text$q$,
    test.id('W'), test.ref('HE')));
  PERFORM test.ok(v = v_ehb, 'a heartbeat on an event M can''t see answers as if unheld', v);
  v := test.key_val('KM', format($q$SELECT public.anw_op_lease_release(%L, 'event', %L)::text$q$,
    test.id('W'), test.ref('HE')));
  PERFORM test.ok(v = v_erel, 'and so does its release', v);
  PERFORM test.ok((test.live('task', test.ref('H'))).di_id = test.di('N')
                  AND (test.live('event', test.ref('HE'))).di_id = test.di('N'),
    'N''s D.I. still holds both');

  UPDATE public.anw_leases SET released_at = now()
   WHERE entity_id IN (test.ref('H'), test.ref('HE')) AND released_at IS NULL;
END $$;

-- ── Reads: members while ANW is on; no client writes ────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.value_as('O', format('SELECT count(*)::text FROM public.anw_leases WHERE workspace_id = %L AND released_at IS NULL',
    test.id('W')));
  PERFORM test.ok(v = '1', 'a member reads the live leases on items they can see (the shared task)', v);
  v := test.value_as('M', format('SELECT count(*)::text FROM public.anw_leases WHERE workspace_id = %L AND released_at IS NULL',
    test.id('W')));
  PERFORM test.ok(v = '2', 'and the event''s owner reads its lease too (a lease is never more visible than its item)', v);
  v := test.value_as('X', format('SELECT count(*)::text FROM public.anw_leases WHERE workspace_id = %L', test.id('W')));
  PERFORM test.ok(v = '0', 'an outsider reads none', v);
  v := test.as_user('M', format($q$UPDATE public.anw_leases SET released_at = now() WHERE workspace_id = %L$q$, test.id('W')));
  PERFORM test.ok(v NOT LIKE 'ok %' OR v = 'ok 0', 'a client can''t release leases by hand', v);
  PERFORM test.ok(EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
                            AND schemaname = 'public' AND tablename = 'anw_leases'),
    'leases are published to realtime');
  PERFORM test.ok(EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'anw_leases'
                            AND policyname = 'app_tokens_refused' AND permissive = 'RESTRICTIVE'),
    'and refuse an app''s token, as every published table does');

  -- ANW off: the binding is dormant, so a bound key's writes take no lease and aren't refused.
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw';
  v := test.value_as('O', format('SELECT count(*)::text FROM public.anw_leases WHERE workspace_id = %L', test.id('W')));
  PERFORM test.ok(v = '0', 'with ANW off, members read no leases', v);
  v := test.set_title('KN', 'ANW off');
  PERFORM test.ok(v = 'ANW off', 'with ANW off, a bound key isn''t refused by a lease', v);
END $$;
