-- RLS-1: the set-based read rules of tasks, buckets, sections, project
-- statuses and areas answer exactly as the per-row rules they replace
-- (specs/rls-set-based.md AC1, Assumptions 3 and 7). The reference for each
-- row is the old rule spelled with the person-argument functions, which stay
-- in place (RPCs, triggers and write policies still call them):
--   tasks            can_access('task', id) OR can_access('bucket', bucket_id)
--   buckets          can_access('bucket', id) OR (owner_id = me AND tasks.view in its workspace)
--   sections         tasks.view in its workspace AND projects__visible_to(project_id)
--   project_statuses tasks.view in its workspace AND (no project OR can_access('bucket', project_id))
--   areas            tasks.view in its workspace AND areas__visible_to(id)
-- and the new rule is whatever RLS lets the person read.
--
-- A property test: three rounds, each with two workspaces and random content:
--   Wa  owned by O1; AD an admin, E a member, V a viewer, N a member whose
--       role lost tasks.*, O2 a member
--   Wb  owned by O2; E a member, O1 a viewer (in round 2 Wb is in the trash)
--   X   outside both (owns an empty workspace of their own)
-- Each workspace gets 4 areas (some shared, some trashed by someone), a system
-- inbox per member, 10 projects (random owner, most in an area, some trashed), 2 sections
-- per project, the seeded statuses, and 100 tasks (a quarter in a random inbox,
-- so many are handed to someone else's; random owner, sometimes X; 10%
-- creator_unknown, set past the trigger that clears it; 8% trashed). Grants are random on every project, inbox and
-- task: the workspace at freebusy, view or edit, each person at any level, and
-- one in ten recorded under the other workspace's id.
-- Tasks always sit in a project of their own workspace (the preflight's
-- precondition; the write rules forbid anything else).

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

SELECT test.ok((SELECT count(*) FROM public.project_statuses WHERE workspace_id IN (SELECT ws FROM test.round_ws) AND project_id IS NULL) > 0
           AND (SELECT count(*) FROM public.project_statuses WHERE workspace_id IN (SELECT ws FROM test.round_ws) AND project_id IS NOT NULL) > 0,
  'the worlds hold workspace statuses and project statuses');

DO $$
DECLARE
  v_round int;
  v_wss uuid[];
  v_who text;
  v_u uuid;
  v_vis uuid[];
  v_bad int;
  v_seen int;
  v_total int;
BEGIN
  FOR v_round IN 1..3 LOOP
    v_wss := ARRAY(SELECT ws FROM test.round_ws WHERE round = v_round);
    SELECT count(*) INTO v_total FROM public.tasks WHERE workspace_id = ANY (v_wss);
    FOREACH v_who IN ARRAY ARRAY['O1', 'O2', 'AD', 'E', 'V', 'N', 'X'] LOOP
      v_u := test.id(v_who);

      v_vis := test.visible(v_u, 'SELECT array_agg(id) FROM public.tasks WHERE workspace_id = ANY ($1)', v_wss);
      SELECT count(*) FILTER (WHERE (t.id = ANY (v_vis)) IS DISTINCT FROM
                                    (public.can_access('task', t.id, 'view', v_u)
                                     OR public.can_access('bucket', t.bucket_id, 'view', v_u)))
        INTO v_bad FROM public.tasks t WHERE t.workspace_id = ANY (v_wss);
      v_seen := cardinality(v_vis);
      PERFORM test.ok(v_bad = 0,
        format('round %s, %s: visible tasks equal can_access (%s of %s seen)', v_round, v_who, v_seen, v_total),
        v_bad || ' tasks disagree');
      IF v_who = 'E' THEN
        PERFORM test.ok(v_seen > 0 AND v_seen < v_total,
          format('round %s: E sees some tasks and not others, so the check means something', v_round),
          v_seen || ' of ' || v_total);
      ELSIF v_who = 'X' THEN
        PERFORM test.ok(v_seen = 0, format('round %s: the outsider sees no task, grants or not', v_round), v_seen::text);
      END IF;

      v_vis := test.visible(v_u, 'SELECT array_agg(id) FROM public.buckets WHERE workspace_id = ANY ($1)', v_wss);
      SELECT count(*) FILTER (WHERE (b.id = ANY (v_vis)) IS DISTINCT FROM
                                    (public.can_access('bucket', b.id, 'view', v_u)
                                     OR (b.owner_id = v_u AND public.perm_user_has(b.workspace_id, v_u, 'tasks.view')))),
             count(*)
        INTO v_bad, v_total FROM public.buckets b WHERE b.workspace_id = ANY (v_wss);
      PERFORM test.ok(v_bad = 0,
        format('round %s, %s: projects agree (%s of %s seen)', v_round, v_who, cardinality(v_vis), v_total),
        v_bad || ' projects disagree');

      v_vis := test.visible(v_u, 'SELECT array_agg(id) FROM public.areas WHERE workspace_id = ANY ($1)', v_wss);
      SELECT count(*) FILTER (WHERE (a.id = ANY (v_vis)) IS DISTINCT FROM
                                    (public.perm_user_has(a.workspace_id, v_u, 'tasks.view')
                                     AND public.areas__visible_to(a.id, v_u))),
             count(*)
        INTO v_bad, v_total FROM public.areas a WHERE a.workspace_id = ANY (v_wss);
      PERFORM test.ok(v_bad = 0,
        format('round %s, %s: areas agree (%s of %s seen)', v_round, v_who, cardinality(v_vis), v_total),
        v_bad || ' areas disagree');

      v_vis := test.visible(v_u, 'SELECT array_agg(id) FROM public.sections WHERE workspace_id = ANY ($1)', v_wss);
      SELECT count(*) FILTER (WHERE (s.id = ANY (v_vis)) IS DISTINCT FROM
                                    (public.perm_user_has(s.workspace_id, v_u, 'tasks.view')
                                     AND public.projects__visible_to(s.project_id, v_u))),
             count(*)
        INTO v_bad, v_total FROM public.sections s WHERE s.workspace_id = ANY (v_wss);
      PERFORM test.ok(v_bad = 0,
        format('round %s, %s: sections agree (%s of %s seen)', v_round, v_who, cardinality(v_vis), v_total),
        v_bad || ' sections disagree');

      v_vis := test.visible(v_u, 'SELECT array_agg(id) FROM public.project_statuses WHERE workspace_id = ANY ($1)', v_wss);
      SELECT count(*) FILTER (WHERE (s.id = ANY (v_vis)) IS DISTINCT FROM
                                    (public.perm_user_has(s.workspace_id, v_u, 'tasks.view')
                                     AND (s.project_id IS NULL OR public.can_access('bucket', s.project_id, 'view', v_u)))),
             count(*)
        INTO v_bad, v_total FROM public.project_statuses s WHERE s.workspace_id = ANY (v_wss);
      PERFORM test.ok(v_bad = 0,
        format('round %s, %s: statuses agree (%s of %s seen)', v_round, v_who, cardinality(v_vis), v_total),
        v_bad || ' statuses disagree');

      SELECT count(*) INTO v_total FROM public.tasks WHERE workspace_id = ANY (v_wss);
    END LOOP;
  END LOOP;
END;
$$;

-- The random worlds reach every path of the task rule: a task someone sees
-- only through its own grant, and one they see only because they handed it,
-- unfiled, to someone else's Inbox (TV-D13 20a).
SELECT test.ok(count(*) FILTER (WHERE direct) > 0 AND count(*) FILTER (WHERE handed) > 0,
  'some tasks are visible only through a task grant, others only as a handed task',
  format('%s via grant, %s handed', count(*) FILTER (WHERE direct), count(*) FILTER (WHERE handed)))
  FROM (
    SELECT public.share_direct_rank('task', t.id, test.id(p)) >= 2 AS direct,
           public.share_direct_rank('task', t.id, test.id(p)) < 2 AND t.owner_id = test.id(p) AS handed
      FROM public.tasks t
      JOIN test.round_ws rw ON rw.ws = t.workspace_id
      CROSS JOIN unnest(ARRAY['O1', 'O2', 'AD', 'E', 'V', 'N', 'X']) p
     WHERE public.can_access('task', t.id, 'view', test.id(p))
       AND NOT public.can_access('bucket', t.bucket_id, 'view', test.id(p))
  ) s;

-- Hand-built cases, one per edge the spec names, beside the random worlds.
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('WH'), test.id('O1'), 'Hand-built');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('WH'), test.id('E'), 'member'), (test.id('WH'), test.id('V'), 'viewer'), (test.id('WH'), test.id('N'), 'member');
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system) VALUES
  (test.id('H-inbox-O1'), test.id('WH'), test.id('O1'), 'Inbox', true),
  (test.id('H-inbox-V'), test.id('WH'), test.id('V'), 'Inbox', true),
  (test.id('H-private'), test.id('WH'), test.id('O1'), 'Private', false);
INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status) VALUES
  (test.id('H-handed'), test.id('WH'), test.id('H-inbox-O1'), test.id('E'), 'Handed by E', 'todo'),
  (test.id('H-unknown'), test.id('WH'), test.id('H-inbox-O1'), test.id('E'), 'Handed, creator unknown', 'todo'),
  (test.id('H-direct'), test.id('WH'), test.id('H-private'), test.id('O1'), 'Shared with V alone', 'todo'),
  (test.id('H-in-v-inbox'), test.id('WH'), test.id('H-inbox-V'), test.id('V'), 'In V''s inbox', 'todo'),
  (test.id('H-trashed'), test.id('WH'), test.id('H-private'), test.id('O1'), 'Trashed', 'todo');
UPDATE public.tasks SET deleted_at = now() WHERE id = test.id('H-trashed');
DELETE FROM public.resource_grants WHERE workspace_id = test.id('WH');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('WH'), 'task', test.id('H-direct'), 'member', test.id('V'), 'view', test.id('O1')),
  (test.id('WH'), 'task', test.id('H-direct'), 'member', test.id('N'), 'view', test.id('O1')),
  (test.id('WH'), 'bucket', test.id('H-inbox-V'), 'workspace', NULL, 'edit', test.id('O1'));
SET LOCAL session_replication_role = replica;
UPDATE public.tasks SET creator_unknown = true WHERE id = test.id('H-unknown');
UPDATE public.workspace_members
   SET perms = ARRAY(SELECT p FROM unnest(perms) p WHERE p NOT LIKE 'tasks.%')
 WHERE user_id = test.id('N') AND workspace_id = test.id('WH');
SET LOCAL session_replication_role = origin;

CREATE FUNCTION test.sees(p_who text, p_table text, p_name text) RETURNS boolean LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format('SELECT count(*) FROM public.%I WHERE id = %L', p_table, test.id(p_name))) = '1'
$$;

SELECT test.ok(test.sees('E', 'tasks', 'H-handed'),
  'a task E made and handed, unfiled, to O1''s Inbox stays visible to E');
SELECT test.ok(NOT test.sees('E', 'tasks', 'H-unknown'),
  'not when its creator is unknown');
SELECT test.ok(test.sees('V', 'tasks', 'H-direct') AND NOT test.sees('V', 'buckets', 'H-private'),
  'a task shared directly in a private project: V sees the task, not the project');
SELECT test.ok(NOT test.sees('N', 'tasks', 'H-direct'),
  'a member whose role lost tasks.view sees nothing, even with a direct grant');
SELECT test.ok(NOT test.sees('E', 'tasks', 'H-in-v-inbox') AND NOT test.sees('E', 'buckets', 'H-inbox-V')
           AND test.sees('V', 'tasks', 'H-in-v-inbox'),
  'a system Inbox is its owner''s alone: a workspace grant on it shows nothing to others');
SELECT test.ok(test.sees('O1', 'tasks', 'H-trashed'),
  'trashed tasks stay readable to whoever could read them (callers filter deleted_at)');

-- The rules really are the set-based ones: no per-row helper is left in them.
SELECT test.ok(count(*) = 5
               AND bool_and(qual LIKE '%rls\_\_%')
               AND NOT bool_or(qual ~ '(can_access|perm_can_view|projects__visible|areas__visible)\('),
  'the five read rules use the rls__ sets and no per-row access function',
  string_agg(tablename || ': ' || qual, ' | '))
  FROM pg_policies
 WHERE schemaname = 'public' AND cmd = 'SELECT'
   AND (tablename, policyname) IN (('tasks', 'tasks_read'), ('buckets', 'buckets_read'), ('sections', 'sections_read'),
                                   ('project_statuses', 'project_statuses_read'), ('areas', 'areas_read'));

SELECT test.ok(bool_and(roles = '{authenticated}'),
  'every read rule is TO authenticated')
  FROM pg_policies
 WHERE schemaname = 'public' AND cmd = 'SELECT'
   AND tablename IN ('tasks', 'buckets', 'sections', 'project_statuses', 'areas');

-- Table grants re-asserted with the policies: authenticated reads (and, on
-- tasks and buckets, writes through the write rules); anon holds nothing.
SELECT test.ok(bool_and(has_table_privilege('authenticated', t, 'SELECT'))
               AND NOT bool_or(has_table_privilege('anon', t, 'SELECT'))
               AND NOT bool_or(has_table_privilege('authenticated', t, 'TRUNCATE')),
  'authenticated can SELECT the five tables, anon can''t, nobody signed in can TRUNCATE')
  FROM unnest(ARRAY['public.tasks', 'public.buckets', 'public.sections', 'public.project_statuses', 'public.areas']) t;
SELECT test.ok(bool_and(has_table_privilege('authenticated', t, 'INSERT') AND has_table_privilege('authenticated', t, 'UPDATE')
                        AND has_table_privilege('authenticated', t, 'DELETE')),
  'authenticated keeps INSERT, UPDATE and DELETE on tasks and buckets (their write rules decide)')
  FROM unnest(ARRAY['public.tasks', 'public.buckets']) t;
