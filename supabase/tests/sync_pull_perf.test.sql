-- DP-3 · sync_pull at size (specs/data-plane.md AC6): in a 10k-task world a
-- catch-up of every lane is one call, well inside the 8 s statement timeout
-- PostgREST gives authenticated, and so is a first-load phase. A lane's
-- limit is capped on the server, so one call can't run past it.

SELECT test.person(n) FROM unnest(ARRAY['owner', 'member']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('owner'), 'Big');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('W'), test.id('member'), 'member');
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system) VALUES
  (test.id('P'), test.id('W'), test.id('owner'), 'Big project', false);
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'bucket', test.id('P'), 'member', test.id('member'), 'edit', test.id('owner'));
-- 10,000 tasks, half open, with a tag link, a comment and a queue entry on some.
INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status)
SELECT test.id('T' || i), test.id('W'), test.id('P'), test.id('owner'), 'Task ' || i,
       CASE WHEN i % 2 = 0 THEN 'todo' ELSE 'done' END
FROM generate_series(1, 10000) i;
INSERT INTO public.tags (id, workspace_id, name) VALUES (test.id('TG'), test.id('W'), 'big');
INSERT INTO public.tag_links (workspace_id, tag_id, entity_type, entity_id)
SELECT test.id('W'), test.id('TG'), 'task', test.id('T' || i) FROM generate_series(1, 10000, 5) i;
INSERT INTO public.comments (workspace_id, entity_type, entity_id, created_by, body)
SELECT test.id('W'), 'task', test.id('T' || i), test.id('owner'), 'c' FROM generate_series(1, 10000, 10) i;
INSERT INTO public.task_queue (workspace_id, user_id, task_id, position)
SELECT test.id('W'), test.id('member'), test.id('T' || i), 'a' || lpad(i::text, 5, '0') FROM generate_series(2, 400, 2) i;

-- 500 tasks change after the cursor.
CREATE TABLE test.mark (since text);
INSERT INTO test.mark SELECT clock_timestamp()::text;
UPDATE public.tasks SET title = title || ' (edited)' WHERE id IN (SELECT test.id('T' || i) FROM generate_series(1, 1000, 2) i);

CREATE TABLE test.timing (what text PRIMARY KEY, ms numeric, answer jsonb, error text);
CREATE FUNCTION test.timed(p_what text, p_who text, p_lanes jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  t0 timestamptz := clock_timestamp();
  v text;
BEGIN
  v := test.value_as(p_who, format('SELECT public.sync_pull(%L::uuid, %L::jsonb)::text', test.id('W'), p_lanes));
  INSERT INTO test.timing VALUES (p_what, extract(epoch FROM clock_timestamp() - t0) * 1000,
    CASE WHEN v LIKE 'ERROR%' THEN '[]' ELSE v::jsonb END, CASE WHEN v LIKE 'ERROR%' THEN v END);
END;
$$;

-- Every lane the store reads, as a catch-up from the cursor.
SELECT test.timed('catch-up', 'member', (
  SELECT jsonb_agg(jsonb_build_object('lane', l, 'since', (SELECT since FROM test.mark), 'limit', 5000))
  FROM unnest(ARRAY['buckets', 'areas', 'teams', 'teamMembers', 'views', 'queue', 'tagLinks', 'relations',
                    'statuses', 'sections', 'tasks', 'tags', 'completions', 'comments', 'sessions',
                    'reminders', 'waiting', 'agentSessions', 'attachments']) l));
-- The first load's first phase: the open tasks and everything small.
SELECT test.timed('first phase', 'member', (
  SELECT jsonb_agg(jsonb_build_object('lane', l, 'since', NULL, 'limit', 5000,
                                      'part', CASE WHEN l = 'tasks' THEN 'open' END))
  FROM unnest(ARRAY['buckets', 'areas', 'teams', 'teamMembers', 'views', 'queue', 'tagLinks', 'relations',
                    'statuses', 'sections', 'tasks', 'tags']) l));
-- A lane asking for more than the server allows.
SELECT test.timed('greedy', 'member', '[{"lane": "tasks", "since": null, "limit": 100000}]');

SELECT test.ok(error IS NULL, format('%s answered', what), error) FROM test.timing;

SELECT test.ok(
  (SELECT jsonb_array_length(r -> 'rows') = 500 AND NOT (r ->> 'more')::boolean
   FROM test.timing, jsonb_array_elements(answer) r WHERE what = 'catch-up' AND r ->> 'lane' = 'tasks'),
  'the catch-up brings the 500 changed tasks in the one call');
SELECT test.ok(
  (SELECT bool_and(NOT (r ->> 'more')::boolean) FROM test.timing, jsonb_array_elements(answer) r WHERE what = 'catch-up'),
  'the catch-up reads every lane to its end in the one call');
SELECT test.ok(ms < 2000, 'a 10k-task catch-up takes well under the 8 s timeout (< 2 s)', ms::text || ' ms')
FROM test.timing WHERE what = 'catch-up';

SELECT test.ok(
  (SELECT jsonb_array_length(r -> 'rows') = 5000 FROM test.timing, jsonb_array_elements(answer) r
   WHERE what = 'first phase' AND r ->> 'lane' = 'tasks'),
  'the first phase brings the 5,000 open tasks');
SELECT test.ok(ms < 4000, 'a 10k-task first phase takes well under the 8 s timeout (< 4 s)', ms::text || ' ms')
FROM test.timing WHERE what = 'first phase';

SELECT test.ok(
  (SELECT jsonb_array_length(r -> 'rows') <= 5000 AND (r ->> 'more')::boolean
   FROM test.timing, jsonb_array_elements(answer) r WHERE what = 'greedy'),
  'a lane''s limit is capped on the server (at most 5,000 rows a call), and says more remain');
