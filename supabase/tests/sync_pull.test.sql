-- DP-3 · sync_pull (specs/data-plane.md AC6, AC12): a Tasks catch-up or a
-- first-load phase is one invoker RPC returning every lane, and for every
-- person each lane holds exactly what the per-table read (SYNC_SOURCES,
-- apps/app/src/lib/runtime.web.tasks.ts) returns under RLS: rows, tombstones,
-- paging by key and the first load's open/rest parts.
--
-- Cast: owner owns W; member may edit project P, viewer may view it; outsider
-- owns W2 and is no member of W. PO is owner's own project (no grants). T1 is
-- open and T2 done in P, T3 open in PO, T4 trashed in P.

SELECT test.person(n) FROM unnest(ARRAY['owner', 'member', 'viewer', 'outsider']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('owner'), 'Pull'),
  (test.id('W2'), test.id('outsider'), 'Elsewhere');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('member'), 'member'),
  (test.id('W'), test.id('viewer'), 'member');
INSERT INTO public.areas (id, workspace_id, name, shared, created_by) VALUES
  (test.id('AR'), test.id('W'), 'Area', false, test.id('owner'));
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, area_id) VALUES
  (test.id('P'), test.id('W'), test.id('owner'), 'Shared project', false, test.id('AR')),
  (test.id('PO'), test.id('W'), test.id('owner'), 'Owner only', false, NULL),
  (test.id('P2'), test.id('W2'), test.id('outsider'), 'Outsider project', false, NULL);
DELETE FROM public.resource_grants WHERE workspace_id IN (test.id('W'), test.id('W2'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'bucket', test.id('P'), 'member', test.id('member'), 'edit', test.id('owner')),
       (test.id('W'), 'bucket', test.id('P'), 'member', test.id('viewer'), 'view', test.id('owner'));
INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status) VALUES
  (test.id('T1'), test.id('W'), test.id('P'), test.id('owner'), 'Open in P', 'todo'),
  (test.id('T2'), test.id('W'), test.id('P'), test.id('owner'), 'Done in P', 'done'),
  (test.id('T3'), test.id('W'), test.id('PO'), test.id('owner'), 'Open in PO', 'todo'),
  (test.id('T4'), test.id('W'), test.id('P'), test.id('owner'), 'Trashed in P', 'todo'),
  (test.id('TX'), test.id('W2'), test.id('P2'), test.id('outsider'), 'Outsider task', 'todo');
UPDATE public.tasks SET deleted_at = now() WHERE id = test.id('T4');
INSERT INTO public.sections (id, workspace_id, project_id, name, position) VALUES
  (test.id('SE'), test.id('W'), test.id('P'), 'Section of P', 1),
  (test.id('SEO'), test.id('W'), test.id('PO'), 'Section of PO', 1);
INSERT INTO public.task_completions (workspace_id, task_id, cycle_key) VALUES
  (test.id('W'), test.id('T2'), 'once'),
  (test.id('W'), test.id('T3'), 'once');
INSERT INTO public.tags (id, workspace_id, name) VALUES (test.id('TG'), test.id('W'), 'pull-tag');
INSERT INTO public.tag_links (id, workspace_id, tag_id, entity_type, entity_id) VALUES
  (test.id('L1'), test.id('W'), test.id('TG'), 'task', test.id('T1')),
  (test.id('L3'), test.id('W'), test.id('TG'), 'task', test.id('T3')),
  (test.id('LG'), test.id('W'), test.id('TG'), 'task', test.id('T2'));
INSERT INTO public.task_relations (id, workspace_id, blocker_task_id, blocked_task_id) VALUES
  (test.id('R1'), test.id('W'), test.id('T1'), test.id('T2')),
  (test.id('R3'), test.id('W'), test.id('T1'), test.id('T3')),
  (test.id('RG'), test.id('W'), test.id('T2'), test.id('T3'));
INSERT INTO public.task_queue (id, workspace_id, user_id, task_id, position) VALUES
  (test.id('QO'), test.id('W'), test.id('owner'), test.id('T1'), 'a0'),
  (test.id('QO3'), test.id('W'), test.id('owner'), test.id('T3'), 'a1'),
  (test.id('QM'), test.id('W'), test.id('member'), test.id('T1'), 'a0'),
  (test.id('QG'), test.id('W'), test.id('member'), test.id('T2'), 'a1');
INSERT INTO public.comments (id, workspace_id, entity_type, entity_id, created_by, body) VALUES
  (test.id('C1'), test.id('W'), 'task', test.id('T1'), test.id('owner'), 'On T1'),
  (test.id('C3'), test.id('W'), 'task', test.id('T3'), test.id('owner'), 'On T3');
INSERT INTO public.teams (id, workspace_id, name, mark) VALUES (test.id('TM'), test.id('W'), 'Pullers', 'P');
INSERT INTO public.team_members (workspace_id, team_id, user_id) VALUES (test.id('W'), test.id('TM'), test.id('member'));
INSERT INTO public.task_sessions (workspace_id, task_id, user_id, starts_at, ends_at) VALUES
  (test.id('W'), test.id('T1'), test.id('owner'), now(), now() + interval '1 hour'),
  (test.id('W'), test.id('T3'), test.id('owner'), now(), now() + interval '1 hour');
INSERT INTO public.task_reminders (workspace_id, task_id, user_id, kind) VALUES
  (test.id('W'), test.id('T1'), test.id('owner'), 'day_before'),
  (test.id('W'), test.id('T1'), test.id('member'), 'day_before');
INSERT INTO public.task_waiting (workspace_id, task_id, kind, label) VALUES
  (test.id('W'), test.id('T1'), 'text', 'the client'),
  (test.id('W'), test.id('T3'), 'text', 'the bank');
INSERT INTO public.task_views (workspace_id, owner_id, name, scope) VALUES
  (test.id('W'), test.id('owner'), 'Mine', 'mine'),
  (test.id('W'), test.id('member'), 'Theirs', 'all');
INSERT INTO public.agent_sessions (workspace_id, task_id, user_id, agent, state, note) VALUES
  (test.id('W'), test.id('T1'), test.id('owner'), 'Claude', 'working', 'pulling');
INSERT INTO public.attachments (workspace_id, entity_type, entity_id, file_name, mime, size_bytes, object_path, status, uploader_id) VALUES
  (test.id('W'), 'task', test.id('T1'), 'ready.txt', 'text/plain', 3, 'pull/ready.txt', 'ready', test.id('owner')),
  (test.id('W'), 'task', test.id('T1'), 'pending.txt', 'text/plain', 3, 'pull/pending.txt', 'pending', test.id('owner')),
  (test.id('W'), 'task', test.id('T3'), 'private.txt', 'text/plain', 3, 'pull/private.txt', 'ready', test.id('owner'));
-- Hard deletes leave tombstones (TV-D11b).
DELETE FROM public.task_queue WHERE id IN (test.id('QG'), test.id('QO3'));
DELETE FROM public.tag_links WHERE id = test.id('LG');
DELETE FROM public.task_relations WHERE id = test.id('RG');

-- The client's per-table read of each lane (SYNC_SOURCES): table, columns
-- (NULL: every column), the extra filter, and whether deletes are tombstones.
CREATE TABLE test.lanes (lane text PRIMARY KEY, tbl text, cols text[], filter text, tomb boolean);
INSERT INTO test.lanes VALUES
  ('tasks', 'tasks', NULL, 'true', false),
  ('buckets', 'buckets', NULL, 'true', false),
  ('statuses', 'project_statuses', NULL, 'true', false),
  ('completions', 'task_completions', NULL, 'true', false),
  ('tags', 'tags', NULL, 'true', false),
  ('comments', 'comments', ARRAY['id', 'entity_id', 'updated_at', 'deleted_at'], 'entity_type = ''task''', false),
  ('queue', 'task_queue', NULL, 'true', true),
  ('tagLinks', 'tag_links', NULL, 'true', true),
  ('relations', 'task_relations', NULL, 'true', true),
  ('areas', 'areas', NULL, 'true', false),
  ('sections', 'sections', NULL, 'true', false),
  ('teams', 'teams', NULL, 'true', false),
  ('teamMembers', 'team_members', NULL, 'true', false),
  ('sessions', 'task_sessions', NULL, 'true', false),
  ('reminders', 'task_reminders', NULL, 'true', false),
  ('waiting', 'task_waiting', NULL, 'true', false),
  ('views', 'task_views', NULL, 'true', false),
  ('agentSessions', 'agent_sessions', NULL, 'true', false),
  ('attachments', 'attachments', ARRAY['id', 'entity_id', 'status', 'updated_at', 'deleted_at'],
   'entity_type = ''task'' AND status = ''ready''', false);
GRANT SELECT ON test.lanes TO authenticated;

-- A lane's row as the per-table read spells it.
CREATE FUNCTION test.row_json(p_cols text[]) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_cols IS NULL THEN 'to_jsonb(t)'
    ELSE 'jsonb_build_object(' || (SELECT string_agg(format('%L, t.%I', c, c), ', ') FROM unnest(p_cols) c) || ')' END
$$;

-- What the per-table read returns: a first load (p_since NULL: live rows by
-- id, with the tasks part) or a delta (rows stamped since, deleted ones too).
CREATE FUNCTION test.expected(p_who text, p_lane text, p_since text, p_part text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  l test.lanes;
  v_where text;
  v_order text;
BEGIN
  SELECT * INTO l FROM test.lanes WHERE lane = p_lane;
  v_where := format('t.workspace_id = %L AND %s', test.id('W'), l.filter);
  IF p_since IS NULL THEN
    IF NOT l.tomb THEN v_where := v_where || ' AND t.deleted_at IS NULL'; END IF;
    IF p_part = 'open' THEN v_where := v_where || ' AND t.status_category IN (''todo'', ''in_progress'')'; END IF;
    IF p_part = 'rest' THEN
      v_where := v_where || ' AND (t.status_category IS NULL OR t.status_category NOT IN (''todo'', ''in_progress''))';
    END IF;
    v_order := 't.id';
  ELSE
    v_where := v_where || format(' AND t.updated_at >= %L::timestamptz', p_since);
    v_order := 't.updated_at, t.id';
  END IF;
  RETURN test.value_as(p_who, format('SELECT coalesce(jsonb_agg(%s ORDER BY %s), ''[]'')::text FROM public.%I t WHERE %s',
    test.row_json(l.cols), v_order, l.tbl, v_where));
END;
$$;

-- A tombstoned lane's tombstones since a stamp, as the per-table read sees them.
CREATE FUNCTION test.expected_graves(p_who text, p_lane text, p_since text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    'SELECT coalesce(jsonb_agg(jsonb_build_object(''row_id'', g.row_id, ''deleted_at'', g.deleted_at) ORDER BY g.deleted_at, g.row_id), ''[]'')::text
       FROM public.sync_tombstones g WHERE g.workspace_id = %L AND g.table_name = %L AND g.deleted_at >= %L::timestamptz',
    test.id('W'), (SELECT tbl FROM test.lanes WHERE lane = p_lane), p_since))
$$;

-- One sync_pull call as a person; the answer as text.
CREATE FUNCTION test.pull(p_who text, p_lanes jsonb, p_ws text DEFAULT 'W') RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format('SELECT public.sync_pull(%L::uuid, %L::jsonb)::text', test.id(p_ws), p_lanes))
$$;

-- The fixture is real: the owner sees rows in every lane.
SELECT test.ok(test.expected('owner', lane, NULL) NOT IN ('[]') AND test.expected('owner', lane, NULL) NOT LIKE 'ERROR%',
  format('fixture: the owner sees %s rows', lane), test.expected('owner', lane, NULL))
FROM test.lanes;

-- ── The function itself ─────────────────────────────────────────────────────
SELECT test.ok(
  (SELECT NOT p.prosecdef AND p.provolatile = 's' FROM pg_proc p WHERE p.oid = 'public.sync_pull(uuid, jsonb)'::regprocedure),
  'sync_pull is SECURITY INVOKER and STABLE, so RLS decides');
SELECT test.ok(has_function_privilege('authenticated', 'public.sync_pull(uuid, jsonb)', 'EXECUTE'),
  'a signed-in person can call sync_pull');
SELECT test.ok(NOT has_function_privilege('anon', 'public.sync_pull(uuid, jsonb)', 'EXECUTE'),
  'anon cannot call sync_pull');
SELECT test.ok(test.pull('owner', '[{"lane": "nope", "since": null, "limit": 10}]') LIKE 'ERROR%',
  'an unknown lane is refused');
SELECT test.ok(test.pull('owner', '[{"lane": "tasks", "since": null, "part": "most", "limit": 10}]') LIKE 'ERROR%',
  'an unknown tasks part is refused');

-- Every lane answers in input order, one result per lane asked.
SELECT test.ok(
  (SELECT jsonb_agg(r->>'lane' ORDER BY n) FROM jsonb_array_elements(
     test.pull('owner', (SELECT jsonb_agg(jsonb_build_object('lane', lane, 'since', NULL, 'limit', 5000) ORDER BY lane DESC) FROM test.lanes))::jsonb
   ) WITH ORDINALITY AS x(r, n))
  = (SELECT jsonb_agg(lane ORDER BY lane DESC) FROM test.lanes),
  'one call answers every lane, in the order asked');

-- ── Parity per lane, per person (AC6, AC12) ─────────────────────────────────

-- A first load (since null), every lane, as owner, member, viewer, outsider.
SELECT test.ok(
  got = want AND got NOT LIKE 'ERROR%',
  format('first load: %s as %s matches the per-table read', lane, who),
  format('got %s want %s', got, want))
FROM test.lanes, unnest(ARRAY['owner', 'member', 'viewer', 'outsider']) AS who,
LATERAL (SELECT test.expected(who, lane, NULL) AS want,
                (test.pull(who, jsonb_build_array(jsonb_build_object('lane', lane, 'since', NULL, 'limit', 5000)))::jsonb
                  -> 0 -> 'rows')::text AS got) x;

-- The first load's two parts for tasks (open first, then the rest).
SELECT test.ok(
  got = want,
  format('first load: tasks part %s as %s matches the per-table read', part, who),
  format('got %s want %s', got, want))
FROM unnest(ARRAY['open', 'rest']) AS part, unnest(ARRAY['owner', 'member', 'viewer', 'outsider']) AS who,
LATERAL (SELECT test.expected(who, 'tasks', NULL, part) AS want,
                (test.pull(who, jsonb_build_array(jsonb_build_object('lane', 'tasks', 'since', NULL, 'part', part, 'limit', 5000)))::jsonb
                  -> 0 -> 'rows')::text AS got) x;

-- A delta from long ago: every row stamped since, deleted ones included.
SELECT test.ok(
  got = want,
  format('delta: %s as %s matches the per-table read', lane, who),
  format('got %s want %s', got, want))
FROM test.lanes, unnest(ARRAY['owner', 'member', 'viewer', 'outsider']) AS who,
LATERAL (SELECT test.expected(who, lane, '2000-01-01T00:00:00+00:00') AS want,
                (test.pull(who, jsonb_build_array(jsonb_build_object('lane', lane, 'since', '2000-01-01T00:00:00+00:00', 'limit', 5000)))::jsonb
                  -> 0 -> 'rows')::text AS got) x;

-- A delta from a row's own stamp: only what was stamped at or after it.
SELECT test.ok(
  got = want,
  format('delta from T2''s stamp: tasks as %s matches the per-table read', who),
  format('got %s want %s', got, want))
FROM unnest(ARRAY['owner', 'member', 'viewer', 'outsider']) AS who,
LATERAL (SELECT (SELECT updated_at::text FROM public.tasks WHERE id = test.id('T2')) AS since) s,
LATERAL (SELECT test.expected(who, 'tasks', s.since) AS want,
                (test.pull(who, jsonb_build_array(jsonb_build_object('lane', 'tasks', 'since', s.since, 'limit', 5000)))::jsonb
                  -> 0 -> 'rows')::text AS got) x;

-- Tombstones: a hard-delete lane's delta carries them, as the per-table read does.
SELECT test.ok(
  got = want,
  format('delta: %s tombstones as %s match the per-table read', lane, who),
  format('got %s want %s', got, want))
FROM (SELECT lane FROM test.lanes WHERE tomb) l, unnest(ARRAY['owner', 'member', 'viewer', 'outsider']) AS who,
LATERAL (SELECT test.expected_graves(who, lane, '2000-01-01T00:00:00+00:00') AS want,
                (test.pull(who, jsonb_build_array(jsonb_build_object('lane', lane, 'since', '2000-01-01T00:00:00+00:00', 'limit', 5000)))::jsonb
                  -> 0 -> 'tombstones')::text AS got) x;
SELECT test.ok(test.expected_graves('owner', 'tagLinks', '2000-01-01T00:00:00+00:00') LIKE '%' || test.id('LG') || '%',
  'fixture: the owner sees the deleted tag link''s tombstone');
SELECT test.ok(
  (test.pull('owner', '[{"lane": "tasks", "since": null, "limit": 5000}]')::jsonb -> 0 -> 'tombstones') IS NULL
  OR (test.pull('owner', '[{"lane": "tasks", "since": null, "limit": 5000}]')::jsonb -> 0 -> 'tombstones') = '[]',
  'a first load carries no tombstones');

-- Visibility unchanged (AC12): spot checks the parity rows rest on.
SELECT test.ok(test.pull('member', '[{"lane": "tasks", "since": null, "limit": 5000}]') NOT LIKE '%' || test.id('T3') || '%',
  'member does not get the owner-only task');
SELECT test.ok(test.pull('owner', '[{"lane": "tasks", "since": null, "limit": 5000}]') LIKE '%' || test.id('T3') || '%',
  'owner gets the owner-only task');
SELECT test.ok(
  (SELECT bool_and(r -> 'rows' = '[]'::jsonb) FROM jsonb_array_elements(
     test.pull('outsider', (SELECT jsonb_agg(jsonb_build_object('lane', lane, 'since', NULL, 'limit', 5000)) FROM test.lanes))::jsonb) r),
  'outsider gets nothing of W in any lane');
SELECT test.ok(test.pull(NULL::text, '[{"lane": "tasks", "since": null, "limit": 5000}]') LIKE 'ERROR%'
  OR test.pull(NULL::text, '[{"lane": "tasks", "since": null, "limit": 5000}]')::jsonb -> 0 -> 'rows' = '[]',
  'nobody signed in gets nothing');

-- ── Paging per lane ─────────────────────────────────────────────────────────
-- Page a lane one row at a time by key; the pages together are the whole read.
CREATE FUNCTION test.paged(p_who text, p_lane text, p_since text, p_size int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_all jsonb := '[]';
  v_after jsonb := NULL;
  v_res jsonb;
  v_rows jsonb;
  v_last jsonb;
  v_n int := 0;
BEGIN
  LOOP
    v_n := v_n + 1;
    IF v_n > 100 THEN RETURN 'ERROR paging never ended'; END IF;
    v_res := test.pull(p_who, jsonb_build_array(jsonb_build_object(
      'lane', p_lane, 'since', p_since, 'after', v_after, 'limit', p_size)))::jsonb -> 0;
    v_rows := v_res -> 'rows';
    IF jsonb_array_length(v_rows) > p_size THEN RETURN 'ERROR a page past its limit'; END IF;
    v_all := v_all || v_rows;
    EXIT WHEN NOT (v_res ->> 'more')::boolean;
    v_last := v_rows -> (jsonb_array_length(v_rows) - 1);
    v_after := jsonb_build_object('stamp', CASE WHEN p_since IS NULL THEN NULL ELSE v_last ->> 'updated_at' END,
                                  'id', v_last ->> 'id');
  END LOOP;
  RETURN v_all::text;
END;
$$;

SELECT test.ok(test.paged(who, lane, NULL, 1) = test.expected(who, lane, NULL),
  format('paging: %s first load as %s, a row a page, adds up to the whole read', lane, who),
  test.paged(who, lane, NULL, 1))
FROM (VALUES ('tasks'), ('queue'), ('statuses')) l(lane), unnest(ARRAY['owner', 'member']) AS who;
SELECT test.ok(test.paged(who, lane, '2000-01-01T00:00:00+00:00', 1) = test.expected(who, lane, '2000-01-01T00:00:00+00:00'),
  format('paging: %s delta as %s, a row a page, adds up to the whole read', lane, who),
  test.paged(who, lane, '2000-01-01T00:00:00+00:00', 1))
FROM (VALUES ('tasks'), ('tagLinks'), ('sessions')) l(lane), unnest(ARRAY['owner', 'member']) AS who;

SELECT test.ok(
  (SELECT (r ->> 'more')::boolean AND jsonb_array_length(r -> 'rows') = 1
   FROM (SELECT test.pull('owner', '[{"lane": "tasks", "since": null, "limit": 1}]')::jsonb -> 0 AS r) x),
  'a lane cut at its limit says more remain');
SELECT test.ok(
  (SELECT NOT (r ->> 'more')::boolean
   FROM (SELECT test.pull('owner', '[{"lane": "tasks", "since": null, "limit": 5000}]')::jsonb -> 0 AS r) x),
  'a lane read to its end says nothing remains');

-- Tombstones page on their own key (deleted_at, row_id).
SELECT test.ok(
  (SELECT jsonb_array_length(r -> 'tombstones') = 1 AND (r ->> 'tombstones_more')::boolean
   FROM (SELECT test.pull('owner', jsonb_build_array(jsonb_build_object(
     'lane', 'queue', 'since', '2000-01-01T00:00:00+00:00', 'limit', 5000, 'tombstones_limit', 1)))::jsonb -> 0 AS r) x),
  'tombstones page by their own limit, and say more remain');
SELECT test.ok(
  (SELECT r -> 'tombstones' = '[]'::jsonb
   FROM (SELECT test.pull('owner', jsonb_build_array(jsonb_build_object(
     'lane', 'tagLinks', 'since', '2000-01-01T00:00:00+00:00', 'limit', 5000,
     'tombstones_after', jsonb_build_object('stamp', g.deleted_at::text, 'id', g.row_id))))::jsonb -> 0 AS r
         FROM public.sync_tombstones g WHERE g.row_id = test.id('LG')) x),
  'tombstones after the last one read are none');
SELECT test.ok(
  (SELECT jsonb_array_length(r -> 'rows') = 0 AND r -> 'tombstones' <> '[]'::jsonb
   FROM (SELECT test.pull('owner', jsonb_build_array(jsonb_build_object(
     'lane', 'tagLinks', 'since', '2000-01-01T00:00:00+00:00', 'limit', 0)))::jsonb -> 0 AS r) x),
  'a lane whose rows are read through (limit 0) still reads its tombstones');
