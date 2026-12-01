-- RLS-2: the set-based read rules of the task child tables answer exactly as
-- the per-row rules they replace (specs/rls-set-based.md AC1, Assumption 4).
-- The reference for each row is the old rule spelled with the person-argument
-- functions, which stay in place (RPCs, triggers and write policies call them):
--   task_completions   tasks.view in its workspace AND can_access('task', task_id)
--   task_relations     tasks.view in its workspace AND can_access both ends
--   task_sessions      tasks__visible_to(task_id)
--   task_reminders     mine AND tasks__visible_to(task_id)
--   task_waiting       tasks__visible_to(task_id)
--   task_time_entries  mine AND tasks.view in its workspace AND tasks__visible_to(task_id)
-- and the new rule is whatever RLS lets the person read.
--
-- The worlds are RLS-1's (rls_set_parity_tasks.test.sql): three rounds, two
-- workspaces each, random projects, inboxes, tasks and grants, a member whose
-- role lost tasks.*, a trashed workspace and an outsider. On top, each
-- workspace gets random child rows of every table, about one in ten filed
-- under the other workspace's id (the row's own workspace is a term of some
-- old rules and not of others, so both must hold).

SELECT test.person(n) FROM unnest(ARRAY['O1', 'O2', 'AD', 'E', 'V', 'N', 'X']) AS n;

CREATE TABLE test.round_ws (round int, ws uuid, other uuid, people text[]);

DO $$
DECLARE
  v_round int;
  v_side text;
  v_ws uuid;
  v_other uuid;
  v_people text[];
  v_buckets uuid[];
  v_inboxes uuid[];
  v_areas uuid[];
  v_id uuid;
  v_who text;
  v_owner text;
  v_level text;
  v_gws uuid;
BEGIN
  FOR v_round IN 1..3 LOOP
    PERFORM setseed(0.17 * v_round);
    INSERT INTO public.workspaces (id, owner_id, name) VALUES
      (test.id(v_round || 'a'), test.id('O1'), 'Parity ' || v_round || 'a'),
      (test.id(v_round || 'b'), test.id('O2'), 'Parity ' || v_round || 'b'),
      (test.id(v_round || 'x'), test.id('X'), 'Outsider ' || v_round);
    INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
      (test.id(v_round || 'a'), test.id('AD'), 'admin'),
      (test.id(v_round || 'a'), test.id('E'), 'member'),
      (test.id(v_round || 'a'), test.id('V'), 'viewer'),
      (test.id(v_round || 'a'), test.id('N'), 'member'),
      (test.id(v_round || 'a'), test.id('O2'), 'member'),
      (test.id(v_round || 'b'), test.id('E'), 'member'),
      (test.id(v_round || 'b'), test.id('O1'), 'viewer');
    INSERT INTO test.round_ws VALUES
      (v_round, test.id(v_round || 'a'), test.id(v_round || 'b'), ARRAY['O1', 'AD', 'E', 'V', 'N', 'O2']),
      (v_round, test.id(v_round || 'b'), test.id(v_round || 'a'), ARRAY['O2', 'E', 'O1']);

    FOREACH v_side IN ARRAY ARRAY['a', 'b'] LOOP
      SELECT ws, other, people INTO v_ws, v_other, v_people FROM test.round_ws
       WHERE round = v_round AND ws = test.id(v_round || v_side);

      v_areas := ARRAY[]::uuid[];
      FOR i IN 1..4 LOOP
        v_id := test.id(v_round || v_side || ':area' || i);
        INSERT INTO public.areas (id, workspace_id, name, shared, created_by)
        VALUES (v_id, v_ws, 'Area ' || i, random() < 0.3, test.id(v_people[1 + floor(random() * cardinality(v_people))::int]));
        IF random() < 0.3 THEN
          UPDATE public.areas SET deleted_at = now(),
                 deleted_by = test.id(v_people[1 + floor(random() * cardinality(v_people))::int])
           WHERE id = v_id;
        END IF;
        v_areas := v_areas || v_id;
      END LOOP;

      v_inboxes := ARRAY[]::uuid[];
      FOREACH v_who IN ARRAY v_people LOOP
        v_id := test.id(v_round || v_side || ':inbox:' || v_who);
        INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system)
        VALUES (v_id, v_ws, test.id(v_who), 'Inbox', true);
        v_inboxes := v_inboxes || v_id;
      END LOOP;

      v_buckets := ARRAY[]::uuid[];
      FOR i IN 1..10 LOOP
        v_id := test.id(v_round || v_side || ':p' || i);
        INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system)
        VALUES (v_id, v_ws, test.id(v_people[1 + floor(random() * cardinality(v_people))::int]), 'Project ' || i, false);
        IF random() < 0.1 THEN
          UPDATE public.buckets SET deleted_at = now() WHERE id = v_id;
        END IF;
        INSERT INTO public.sections (workspace_id, project_id, name, position) VALUES
          (v_ws, v_id, 'First', 1), (v_ws, v_id, 'Second', 2);
        v_buckets := v_buckets || v_id;
      END LOOP;

      FOR i IN 1..100 LOOP
        v_id := test.id(v_round || v_side || ':t' || i);
        v_owner := CASE WHEN random() < 0.05 THEN 'X' ELSE v_people[1 + floor(random() * cardinality(v_people))::int] END;
        INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status)
        VALUES (v_id, v_ws,
                CASE WHEN random() < 0.25 THEN v_inboxes[1 + floor(random() * cardinality(v_inboxes))::int]
                     ELSE v_buckets[1 + floor(random() * 10)::int] END,
                test.id(v_owner), 'Task ' || i, 'todo');
        IF random() < 0.08 THEN
          UPDATE public.tasks SET deleted_at = now() WHERE id = v_id;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END;
$$;

-- Grants from scratch, past the share triggers (they would refuse a grant to
-- the outsider or under the wrong workspace; the rules must agree anyway).
DELETE FROM public.resource_grants WHERE workspace_id IN (SELECT ws FROM test.round_ws);
SET LOCAL session_replication_role = replica;
DO $$
DECLARE
  r record;
  v_who text;
  v_gws uuid;
BEGIN
  PERFORM setseed(0.42);
  FOR r IN
    SELECT 'bucket' AS t, b.id, rw.ws, rw.other FROM public.buckets b JOIN test.round_ws rw ON rw.ws = b.workspace_id
    UNION ALL
    SELECT 'task', t.id, rw.ws, rw.other FROM public.tasks t JOIN test.round_ws rw ON rw.ws = t.workspace_id
    ORDER BY 1, 2
  LOOP
    v_gws := CASE WHEN random() < 0.1 THEN r.other ELSE r.ws END;
    IF random() < (CASE WHEN r.t = 'bucket' THEN 0.3 ELSE 0.08 END) THEN
      INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
      VALUES (v_gws, r.t, r.id, 'workspace', NULL, (ARRAY['freebusy', 'view', 'edit'])[1 + floor(random() * 3)::int], test.id('O1'));
    END IF;
    FOREACH v_who IN ARRAY ARRAY['O1', 'O2', 'AD', 'E', 'V', 'N', 'X'] LOOP
      IF random() < (CASE WHEN r.t = 'bucket' THEN 0.12 ELSE 0.06 END) THEN
        INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
        VALUES (v_gws, r.t, r.id, 'member', test.id(v_who),
                (ARRAY['freebusy', 'view', 'edit', 'full'])[1 + floor(random() * 4)::int], test.id('O1'));
      END IF;
    END LOOP;
  END LOOP;
END;
$$;
-- Projects join areas here, past the guard that refuses a trashed area (a
-- live project in a trashed area still counts for areas__visible_to).
UPDATE public.buckets b
   SET area_id = test.id(rw.round || CASE WHEN rw.ws = test.id(rw.round || 'a') THEN 'a' ELSE 'b' END
                         || ':area' || (1 + floor(random() * 4)::int))
  FROM test.round_ws rw
 WHERE rw.ws = b.workspace_id AND NOT b.is_system AND random() < 0.6;
-- creator_unknown is set past the insert trigger, which clears it.
UPDATE public.tasks SET creator_unknown = true
 WHERE workspace_id IN (SELECT ws FROM test.round_ws) AND random() < 0.1;
-- N's role loses tasks.* everywhere (the trigger would put it back); round 2's Wb goes to the trash.
UPDATE public.workspace_members
   SET perms = ARRAY(SELECT p FROM unnest(perms) p WHERE p NOT LIKE 'tasks.%')
 WHERE user_id = test.id('N') AND workspace_id IN (SELECT ws FROM test.round_ws);
UPDATE public.workspaces SET deleted_at = now() WHERE id = test.id('2b');
SET LOCAL session_replication_role = origin;

-- Child rows, past the triggers (they would refuse some of the odd ones; the
-- rules must agree anyway).
SET LOCAL session_replication_role = replica;
DO $$
DECLARE
  r record;
  v_tasks uuid[];
  v_people text[];
  v_ws uuid;
  v_a uuid;
  v_b uuid;
  v_who uuid;
BEGIN
  PERFORM setseed(0.77);
  FOR r IN SELECT * FROM test.round_ws ORDER BY round, ws LOOP
    v_tasks := ARRAY(SELECT id FROM public.tasks WHERE workspace_id = r.ws ORDER BY id);
    v_people := r.people || ARRAY['X'];
    FOR i IN 1..60 LOOP
      v_ws := CASE WHEN random() < 0.1 THEN r.other ELSE r.ws END;
      v_a := v_tasks[1 + floor(random() * cardinality(v_tasks))::int];
      v_b := v_tasks[1 + floor(random() * cardinality(v_tasks))::int];
      v_who := test.id(v_people[1 + floor(random() * cardinality(v_people))::int]);

      INSERT INTO public.task_completions (workspace_id, task_id, user_id, cycle_key, deleted_at)
      VALUES (v_ws, v_a, v_who, 'parity-' || i, CASE WHEN random() < 0.1 THEN now() END);

      IF v_a <> v_b THEN
        INSERT INTO public.task_relations (workspace_id, blocker_task_id, blocked_task_id)
        VALUES (v_ws, v_a, v_b) ON CONFLICT DO NOTHING;
      END IF;

      INSERT INTO public.task_sessions (workspace_id, task_id, user_id, starts_at, ends_at)
      VALUES (v_ws, v_b, v_who, now() + i * interval '1 hour', now() + (i + 1) * interval '1 hour');

      INSERT INTO public.task_reminders (workspace_id, task_id, user_id, kind, at)
      VALUES (v_ws, v_a, v_who, 'at', now() + i * interval '1 day');

      INSERT INTO public.task_waiting (workspace_id, task_id, kind, label)
      VALUES (v_ws, v_b, 'text', 'Waiting ' || i);

      INSERT INTO public.task_time_entries (workspace_id, task_id, user_id, kind, seconds)
      VALUES (v_ws, v_a, test.id(v_people[1 + floor(random() * cardinality(v_people))::int]), 'adjustment', 60);
    END LOOP;
  END LOOP;
END;
$$;
SET LOCAL session_replication_role = origin;

-- The ids of one table the person reads through RLS, within the given workspaces.
CREATE FUNCTION test.visible(p_who uuid, p_sql text, p_wss uuid[]) RETURNS uuid[] LANGUAGE plpgsql AS $$
DECLARE
  v uuid[];
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_who, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql INTO v USING p_wss;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  RETURN coalesce(v, '{}');
END;
$$;

-- One table: how many rows the person's RLS read and the old rule disagree on.
-- p_ref is the old rule as an expression over the row `c` and the person `$1`.
CREATE FUNCTION test.disagree(p_who uuid, p_table text, p_ref text, p_wss uuid[], OUT bad int, OUT seen int, OUT total int)
LANGUAGE plpgsql AS $$
DECLARE
  v_vis uuid[];
BEGIN
  v_vis := test.visible(p_who, format('SELECT array_agg(id) FROM public.%I WHERE workspace_id = ANY ($1)', p_table), p_wss);
  EXECUTE format('SELECT count(*) FILTER (WHERE (c.id = ANY ($2)) IS DISTINCT FROM coalesce((%s), false)), count(*)
                    FROM public.%I c WHERE c.workspace_id = ANY ($3)', p_ref, p_table)
    INTO bad, total USING p_who, v_vis, p_wss;
  seen := cardinality(v_vis);
END;
$$;

CREATE TABLE test.rule (tbl text PRIMARY KEY, ref text NOT NULL);
INSERT INTO test.rule VALUES
  ('task_completions',
   'public.perm_user_has(c.workspace_id, $1, ''tasks.view'') AND public.can_access(''task'', c.task_id, ''view'', $1)'),
  ('task_relations',
   'public.perm_user_has(c.workspace_id, $1, ''tasks.view'') AND public.can_access(''task'', c.blocker_task_id, ''view'', $1)
    AND public.can_access(''task'', c.blocked_task_id, ''view'', $1)'),
  ('task_sessions', 'public.tasks__visible_to(c.task_id, $1)'),
  ('task_reminders', 'c.user_id = $1 AND public.tasks__visible_to(c.task_id, $1)'),
  ('task_waiting', 'public.tasks__visible_to(c.task_id, $1)'),
  ('task_time_entries',
   'c.user_id = $1 AND public.perm_user_has(c.workspace_id, $1, ''tasks.view'') AND public.tasks__visible_to(c.task_id, $1)');

SELECT test.ok((SELECT count(*) FROM public.task_relations WHERE workspace_id IN (SELECT ws FROM test.round_ws)) > 100
           AND (SELECT count(*) FROM public.task_completions c JOIN public.tasks t ON t.id = c.task_id
                 WHERE c.workspace_id IN (SELECT ws FROM test.round_ws) AND c.workspace_id <> t.workspace_id) > 0,
  'the worlds hold child rows of every table, some filed under the other workspace');

DO $$
DECLARE
  v_round int;
  v_wss uuid[];
  v_who text;
  r record;
  d record;
BEGIN
  FOR v_round IN 1..3 LOOP
    v_wss := ARRAY(SELECT ws FROM test.round_ws WHERE round = v_round);
    FOR r IN SELECT * FROM test.rule ORDER BY tbl LOOP
      FOREACH v_who IN ARRAY ARRAY['O1', 'O2', 'AD', 'E', 'V', 'N', 'X'] LOOP
        d := test.disagree(test.id(v_who), r.tbl, r.ref, v_wss);
        PERFORM test.ok(d.bad = 0,
          format('round %s, %s, %s: visible rows equal the old rule (%s of %s seen)', v_round, r.tbl, v_who, d.seen, d.total),
          d.bad || ' rows disagree');
        IF v_who = 'E' THEN
          PERFORM test.ok(d.seen > 0 AND d.seen < d.total,
            format('round %s, %s: E sees some rows and not others, so the check means something', v_round, r.tbl),
            d.seen || ' of ' || d.total);
        ELSIF v_who = 'X' THEN
          PERFORM test.ok(d.seen = 0, format('round %s, %s: the outsider sees nothing', v_round, r.tbl), d.seen::text);
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END;
$$;

-- Hand-built cases beside the random worlds.
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('WH'), test.id('O1'), 'Hand-built');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('WH'), test.id('E'), 'member'), (test.id('WH'), test.id('V'), 'viewer');
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system) VALUES
  (test.id('H-shared'), test.id('WH'), test.id('O1'), 'Shared', false),
  (test.id('H-private'), test.id('WH'), test.id('O1'), 'Private', false);
INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status) VALUES
  (test.id('H-open'), test.id('WH'), test.id('H-shared'), test.id('O1'), 'In the shared project', 'todo'),
  (test.id('H-hidden'), test.id('WH'), test.id('H-private'), test.id('O1'), 'In the private project', 'todo'),
  (test.id('H-trashed'), test.id('WH'), test.id('H-shared'), test.id('O1'), 'Trashed', 'todo');
INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status) VALUES
  (test.id('H-open2'), test.id('WH'), test.id('H-shared'), test.id('O1'), 'Second open task', 'todo');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('WZ'), test.id('O1'), 'No Tasks for E');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('WZ'), test.id('E'), 'member');
UPDATE public.tasks SET deleted_at = now() WHERE id = test.id('H-trashed');
DELETE FROM public.resource_grants WHERE workspace_id = test.id('WH');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('WH'), 'bucket', test.id('H-shared'), 'workspace', NULL, 'view', test.id('O1'));
SET LOCAL session_replication_role = replica;
INSERT INTO public.task_relations (id, workspace_id, blocker_task_id, blocked_task_id) VALUES
  (test.id('R-both'), test.id('WH'), test.id('H-open'), test.id('H-trashed')),
  (test.id('R-half'), test.id('WH'), test.id('H-open'), test.id('H-hidden'));
INSERT INTO public.task_reminders (id, workspace_id, task_id, user_id, kind) VALUES
  (test.id('M-e'), test.id('WH'), test.id('H-open'), test.id('E'), 'day_before'),
  (test.id('M-v'), test.id('WH'), test.id('H-open'), test.id('V'), 'day_before');
INSERT INTO public.task_waiting (id, workspace_id, task_id, kind, label) VALUES
  (test.id('W-trashed'), test.id('WH'), test.id('H-trashed'), 'text', 'On a trashed task');
-- Rows filed under a workspace where E can't read Tasks (WZ, where E's role
-- lost tasks.*), on a task E can read in WH: the rules with a workspace term
-- hide them, the rules without one still show them.
UPDATE public.workspace_members SET perms = ARRAY(SELECT p FROM unnest(perms) p WHERE p NOT LIKE 'tasks.%')
 WHERE user_id = test.id('E') AND workspace_id = test.id('WZ');
INSERT INTO public.task_completions (id, workspace_id, task_id, user_id, cycle_key) VALUES
  (test.id('Z-completion'), test.id('WZ'), test.id('H-open'), test.id('E'), 'elsewhere');
INSERT INTO public.task_relations (id, workspace_id, blocker_task_id, blocked_task_id) VALUES
  (test.id('Z-relation'), test.id('WZ'), test.id('H-open'), test.id('H-open2'));
INSERT INTO public.task_time_entries (id, workspace_id, task_id, user_id, kind, seconds) VALUES
  (test.id('Z-entry'), test.id('WZ'), test.id('H-open'), test.id('E'), 'adjustment', 60);
INSERT INTO public.task_sessions (id, workspace_id, task_id, user_id, starts_at, ends_at) VALUES
  (test.id('Z-session'), test.id('WZ'), test.id('H-open'), test.id('E'), now(), now() + interval '1 hour');
INSERT INTO public.task_waiting (id, workspace_id, task_id, kind, label) VALUES
  (test.id('Z-waiting'), test.id('WZ'), test.id('H-open'), 'text', 'Filed elsewhere');
INSERT INTO public.task_reminders (id, workspace_id, task_id, user_id, kind) VALUES
  (test.id('Z-reminder'), test.id('WZ'), test.id('H-open'), test.id('E'), 'hour_before');
SET LOCAL session_replication_role = origin;

CREATE FUNCTION test.sees(p_who text, p_table text, p_name text) RETURNS boolean LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format('SELECT count(*) FROM public.%I WHERE id = %L', p_table, test.id(p_name))) = '1'
$$;

SELECT test.ok(test.sees('E', 'task_relations', 'R-both') AND NOT test.sees('E', 'task_relations', 'R-half'),
  'a relation shows only when both ends do');
SELECT test.ok(test.sees('E', 'task_reminders', 'M-e') AND NOT test.sees('E', 'task_reminders', 'M-v'),
  'a reminder is its person''s alone, even on a task both can read');
SELECT test.ok(test.sees('E', 'task_waiting', 'W-trashed'),
  'a child of a trashed task stays readable to whoever could read the task (callers filter deleted_at)');
SELECT test.ok(NOT test.sees('E', 'task_completions', 'Z-completion') AND NOT test.sees('E', 'task_relations', 'Z-relation')
           AND NOT test.sees('E', 'task_time_entries', 'Z-entry'),
  'completions, relations and time entries filed where E can''t read Tasks stay hidden, on a task E can read');
SELECT test.ok(test.sees('E', 'task_sessions', 'Z-session') AND test.sees('E', 'task_waiting', 'Z-waiting')
           AND test.sees('E', 'task_reminders', 'Z-reminder'),
  'sessions, waiting lines and reminders have no workspace term: the task decides');

-- The rules really are the set-based ones: each reaches its task through an
-- EXISTS on tasks, and no per-row access function is left in them.
SELECT test.ok(count(*) = 6
               AND bool_and(qual ~* 'EXISTS' AND qual ~ 'FROM (public\.)?tasks ')
               AND NOT bool_or(qual ~ '(can_access|perm_can_view|tasks__visible|perm_user_has|perm_can_see_entity)\('),
  'the six read rules reach the task through EXISTS and call no per-row access function',
  string_agg(tablename || ': ' || qual, ' | '))
  FROM pg_policies
 WHERE schemaname = 'public' AND cmd = 'SELECT'
   AND (tablename, policyname) IN (('task_completions', 'task_completions_read'), ('task_relations', 'task_relations_read'),
                                   ('task_sessions', 'task_sessions_read'), ('task_reminders', 'task_reminders_read'),
                                   ('task_waiting', 'task_waiting_read'), ('task_time_entries', 'task_time_entries_read_own'));

SELECT test.ok(bool_and(roles = '{authenticated}'),
  'every child read rule is TO authenticated')
  FROM pg_policies
 WHERE schemaname = 'public' AND cmd = 'SELECT'
   AND tablename IN ('task_completions', 'task_relations', 'task_sessions', 'task_reminders', 'task_waiting', 'task_time_entries');

-- Table grants re-asserted with the policies: authenticated reads, anon holds
-- nothing, nobody signed in can TRUNCATE (it skips RLS); relations keep the
-- writes their insert and delete rules decide.
SELECT test.ok(bool_and(has_table_privilege('authenticated', t, 'SELECT'))
               AND NOT bool_or(has_table_privilege('anon', t, 'SELECT') OR has_table_privilege('anon', t, 'INSERT')
                               OR has_table_privilege('anon', t, 'TRUNCATE'))
               AND NOT bool_or(has_table_privilege('authenticated', t, 'TRUNCATE')),
  'authenticated can SELECT the six tables, anon holds nothing, nobody signed in can TRUNCATE')
  FROM unnest(ARRAY['public.task_completions', 'public.task_relations', 'public.task_sessions',
                    'public.task_reminders', 'public.task_waiting', 'public.task_time_entries']) t;
SELECT test.ok(has_table_privilege('authenticated', 'public.task_relations', 'INSERT')
               AND has_table_privilege('authenticated', 'public.task_relations', 'DELETE'),
  'authenticated keeps INSERT and DELETE on task_relations (its write rules decide)');
SELECT test.ok(NOT has_table_privilege('authenticated', 'public.task_relations', 'UPDATE')
               AND NOT bool_or(has_table_privilege('authenticated', t, 'INSERT') OR has_table_privilege('authenticated', t, 'UPDATE')
                               OR has_table_privilege('authenticated', t, 'DELETE'))
               AND NOT bool_or(has_table_privilege('anon', t, 'UPDATE') OR has_table_privilege('anon', t, 'DELETE')),
  'nobody signed in updates a relation; the other five are read-only for the app; anon writes nothing')
  FROM unnest(ARRAY['public.task_completions', 'public.task_sessions', 'public.task_reminders',
                    'public.task_waiting', 'public.task_time_entries']) t;
