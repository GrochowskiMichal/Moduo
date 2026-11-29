-- RLS-1: reading the tasks table through RLS at 10,000 tasks
-- (specs/rls-set-based.md AC2, AC4). Before the set-based rules every row
-- ran two per-row definer checks: about 6 s for the store's whole read.
--
-- One workspace: O owns it, A is a member who reads. 20 projects of O's:
-- 10 shared with the workspace, 2 shared with A, 8 private. Inboxes for O and
-- A. 10,000 tasks: 9,500 spread over the projects, 300 handed by A, unfiled,
-- into O's Inbox (A sees them as their creator), 100 in private projects
-- shared with A one by one, 100 in A's own Inbox. Whole reads run once to
-- warm up, then 20 times timed; point reads of 200 random tasks run once to
-- warm up, then timed. Everything as A, through the role the app uses.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Tasks read perf');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('W'), test.id('A'), 'member');

INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system)
SELECT test.id('p' || i), test.id('W'), test.id('O'), 'Project ' || i, false FROM generate_series(1, 20) i;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system) VALUES
  (test.id('inbox-O'), test.id('W'), test.id('O'), 'Inbox', true),
  (test.id('inbox-A'), test.id('W'), test.id('A'), 'Inbox', true);
DELETE FROM public.resource_grants WHERE workspace_id = test.id('W') AND resource_type IN ('bucket', 'task');
-- p1..p10 shared with the workspace, p11..p12 with A; p13..p20 private.
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
SELECT test.id('W'), 'bucket', test.id('p' || i), 'workspace', NULL, CASE WHEN i % 2 = 0 THEN 'edit' ELSE 'view' END, test.id('O')
  FROM generate_series(1, 10) i
UNION ALL
SELECT test.id('W'), 'bucket', test.id('p' || i), 'member', test.id('A'), 'view', test.id('O')
  FROM generate_series(11, 12) i;

-- t1..t9500 over p1..p20 (owner O); t9501..t9800 handed by A to O's Inbox;
-- t9801..t9900 in p13..p20 shared with A one by one; t9901..t10000 in A's Inbox.
INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status)
SELECT test.id('t' || i), test.id('W'),
       CASE WHEN i <= 9500 THEN test.id('p' || (1 + i % 20))
            WHEN i <= 9800 THEN test.id('inbox-O')
            WHEN i <= 9900 THEN test.id('p' || (13 + i % 8))
            ELSE test.id('inbox-A') END,
       CASE WHEN i <= 9500 OR (i > 9800 AND i <= 9900) THEN test.id('O') ELSE test.id('A') END,
       'Task number ' || i, 'todo'
  FROM generate_series(1, 10000) i;
DELETE FROM public.resource_grants WHERE workspace_id = test.id('W') AND resource_type = 'task';
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
SELECT test.id('W'), 'task', test.id('t' || i), 'member', test.id('A'), 'view', test.id('O')
  FROM generate_series(9801, 9900) i;
ANALYZE public.tasks;
ANALYZE public.buckets;
ANALYZE public.resource_grants;

SELECT test.ok((SELECT count(*) FROM public.tasks WHERE workspace_id = test.id('W')) = 10000,
  'the workspace holds 10,000 tasks');

DO $$
DECLARE
  v_ws uuid := test.id('W');
  v_claims text := json_build_object('sub', test.id('A'), 'role', 'authenticated')::text;
  -- What A may read, counted from how the world was built: the 10 shared and
  -- 2 granted projects' tasks (12 of every 20 of t1..t9500), the 300 handed,
  -- the 100 shared one by one, the 100 in A's Inbox.
  v_expect int := (SELECT count(*) FROM generate_series(1, 9500) i WHERE 1 + i % 20 <= 12) + 300 + 100 + 100;
  v_ids uuid[] := ARRAY(SELECT test.id('t' || (1 + (i * 7919) % 10000)) FROM generate_series(1, 200) i);
  v_ms double precision[] := '{}';
  v_n int;
  v_len bigint;
  v_t timestamptz;
  v_warm double precision;
  v_p95 double precision;
  v_p50 double precision;
  v_point double precision;
  v_title text;
  v_found int := 0;
BEGIN
  PERFORM set_config('request.jwt.claims', v_claims, true);
  SET LOCAL ROLE authenticated;

  v_t := clock_timestamp();
  SELECT count(*), sum(length(title)) INTO v_n, v_len FROM public.tasks WHERE workspace_id = v_ws;
  v_warm := extract(epoch FROM clock_timestamp() - v_t) * 1000;
  -- Far over budget (the per-row rules): one read says enough.
  IF v_warm <= 800 THEN
    FOR i IN 1..20 LOOP
      v_t := clock_timestamp();
      SELECT count(*), sum(length(title)) INTO v_n, v_len FROM public.tasks WHERE workspace_id = v_ws;
      v_ms := v_ms || (extract(epoch FROM clock_timestamp() - v_t) * 1000);
    END LOOP;
  ELSE
    v_ms := ARRAY[v_warm];
  END IF;

  FOR i IN 1..200 LOOP
    SELECT title INTO v_title FROM public.tasks WHERE id = v_ids[i];
  END LOOP;
  v_t := clock_timestamp();
  FOR i IN 1..200 LOOP
    SELECT title INTO v_title FROM public.tasks WHERE id = v_ids[i];
    IF FOUND THEN v_found := v_found + 1; END IF;
  END LOOP;
  v_point := extract(epoch FROM clock_timestamp() - v_t) * 1000 / 200;

  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);

  SELECT percentile_cont(0.95) WITHIN GROUP (ORDER BY m), percentile_cont(0.5) WITHIN GROUP (ORDER BY m)
    INTO v_p95, v_p50 FROM unnest(v_ms) m;
  RAISE NOTICE 'tasks read through RLS at 10k tasks: % rows, p50 % ms, p95 % ms; point read % ms',
    v_n, round(v_p50::numeric, 1), round(v_p95::numeric, 1), round(v_point::numeric, 3);

  PERFORM test.ok(v_n = v_expect,
    'A reads exactly the tasks the world shares with A (the timing measures the real rule)',
    format('%s read, %s expected', v_n, v_expect));
  PERFORM test.ok(v_p95 <= 80, '10k tasks: p95 ≤ 80 ms',
    format('p50 %s ms, p95 %s ms', round(v_p50::numeric, 1), round(v_p95::numeric, 1)));
  PERFORM test.ok(v_found > 0 AND v_found < 200,
    'the point reads hit tasks A can read and tasks A can''t', v_found || ' of 200 found');
  PERFORM test.ok(v_point <= 2, 'single row ≤ 2 ms', round(v_point::numeric, 3) || ' ms a read');
END;
$$;
