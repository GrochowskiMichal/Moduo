-- DP-6 · Lane hints (specs/data-plane.md AC11, AC12; decisions 5–6;
-- supabase/migrations/20261214180000_dp6_lane_hints.sql). A Tasks-family write
-- tells the workspace's private topic `ws:<id>` which lanes changed: one
-- message per topic per transaction, at commit, lane names only. Members join
-- `ws:` topics, each person only their own `u:` topic, and nobody sends on
-- either.
--
-- Cast: O owns W; M is a member of W; X owns W2 and is in no other workspace.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'X']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'Hints'),
  (test.id('W2'), test.id('X'), 'Elsewhere');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system) VALUES
  (test.id('P'), test.id('W'), test.id('O'), 'Secret launch plan', false),
  (test.id('P2'), test.id('W2'), test.id('X'), 'Elsewhere project', false);
DELETE FROM public.resource_grants WHERE workspace_id IN (test.id('W'), test.id('W2'));
INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status) VALUES
  (test.id('T1'), test.id('W'), test.id('P'), test.id('O'), 'Fire the vendor', 'todo'),
  (test.id('TX'), test.id('W2'), test.id('P2'), test.id('X'), 'Elsewhere task', 'todo');
INSERT INTO public.tags (id, workspace_id, name) VALUES (test.id('TG'), test.id('W'), 'hint-tag');
INSERT INTO public.notes (id, workspace_id, created_by, title, share_mode)
VALUES (test.id('N'), test.id('W'), test.id('O'), 'A note', 'custom');

-- The Tasks-family tables and the lane each one names (sync_pull's lanes).
CREATE TABLE test.family (tbl text PRIMARY KEY, lane text NOT NULL);
INSERT INTO test.family VALUES
  ('tasks', 'tasks'), ('buckets', 'buckets'), ('project_statuses', 'statuses'),
  ('task_completions', 'completions'), ('tags', 'tags'), ('comments', 'comments'),
  ('task_queue', 'queue'), ('tag_links', 'tagLinks'), ('task_relations', 'relations'),
  ('areas', 'areas'), ('sections', 'sections'), ('teams', 'teams'),
  ('team_members', 'teamMembers'), ('task_sessions', 'sessions'),
  ('task_reminders', 'reminders'), ('task_waiting', 'waiting'), ('task_views', 'views'),
  ('agent_sessions', 'agentSessions'), ('attachments', 'attachments');

-- Hints are sent at commit. The test is one transaction that rolls back, so
-- "commit" is switching the deferred sender to immediate, which runs what is
-- waiting, then back.
CREATE FUNCTION test.commit_point() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET CONSTRAINTS private.hints_send IMMEDIATE;
  SET CONSTRAINTS private.hints_send DEFERRED;
END;
$$;
-- Messages on a topic, by when they were counted.
CREATE FUNCTION test.sent(p_topic text) RETURNS int LANGUAGE sql AS $$
  SELECT count(*)::int FROM realtime.messages WHERE topic = p_topic AND event = 'changed'
$$;
-- The lanes of every message on a topic, newest set of messages after p_skip.
CREATE FUNCTION test.lanes_after(p_topic text, p_skip int) RETURNS text[] LANGUAGE sql AS $$
  SELECT coalesce(array_agg(DISTINCT l ORDER BY l), '{}')
  FROM (SELECT m.payload FROM realtime.messages m
        WHERE m.topic = p_topic AND m.event = 'changed'
        ORDER BY m.inserted_at, m.id OFFSET p_skip) s,
       jsonb_array_elements_text(s.payload -> 'lanes') AS l
$$;
-- A join the way Realtime authorizes it: the topic for the connection, then the policy.
CREATE FUNCTION test.reads(p_who text, p_topic text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('realtime.topic', p_topic, true);
  v := test.value_as(p_who, format($q$SELECT count(*)::text FROM realtime.messages WHERE topic = %L$q$, p_topic));
  PERFORM set_config('realtime.topic', '', true);
  RETURN v;
END;
$$;
CREATE FUNCTION test.writes(p_who text, p_topic text, p_extension text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('realtime.topic', p_topic, true);
  v := test.as_user(p_who, format(
    $q$INSERT INTO realtime.messages (topic, extension, payload, event, private) VALUES (%L, %L, '{"lanes": ["tasks"]}'::jsonb, 'changed', true)$q$,
    p_topic, p_extension));
  PERFORM set_config('realtime.topic', '', true);
  RETURN v;
END;
$$;

DO $$
DECLARE
  w text := 'ws:' || test.id('W')::text;
  w2 text := 'ws:' || test.id('W2')::text;
  n0 int;
  n2 int;
  v text;
  bad int;
  r record;
BEGIN
  -- What the setup wrote goes out first.
  PERFORM test.commit_point();
  PERFORM test.ok(test.sent(w) = 1 AND test.sent(w2) = 1,
    'setup: one message per workspace topic for the whole transaction',
    format('%s / %s', test.sent(w), test.sent(w2)));
  PERFORM test.ok(test.lanes_after(w, 0) @> ARRAY['buckets', 'tags', 'tasks'],
    'setup: it names every lane written', test.lanes_after(w, 0)::text);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM private.hint_pending),
    'nothing is left waiting after commit');

  -- ── One message per topic per transaction, lanes only ────────────────────
  n0 := test.sent(w);
  INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status)
  SELECT test.id('B' || i), test.id('W'), test.id('P'), test.id('O'), 'Burst ' || i, 'todo'
  FROM generate_series(1, 20) AS i;
  UPDATE public.tasks SET title = title || '!' WHERE id = test.id('T1');
  UPDATE public.tasks SET title = title || '?' WHERE id = test.id('B1');
  INSERT INTO public.tag_links (id, workspace_id, tag_id, entity_type, entity_id)
  VALUES (test.id('L1'), test.id('W'), test.id('TG'), 'task', test.id('T1'));
  DELETE FROM public.tag_links WHERE id = test.id('L1');
  UPDATE public.tasks SET title = title || '.' WHERE id = test.id('TX');
  PERFORM test.commit_point();
  PERFORM test.ok(test.sent(w) = n0 + 1, 'burst: 24 rows over 6 statements are one message to W',
    (test.sent(w) - n0)::text);
  PERFORM test.ok(test.lanes_after(w, n0) @> ARRAY['tagLinks', 'tasks']
              AND NOT test.lanes_after(w, n0) && ARRAY['comments', 'views', 'teams'],
    'burst: it names the lanes written', test.lanes_after(w, n0)::text);
  PERFORM test.ok((SELECT bool_and(jsonb_array_length(m.payload -> 'lanes')
                                   = (SELECT count(DISTINCT x) FROM jsonb_array_elements_text(m.payload -> 'lanes') x))
                   FROM realtime.messages m WHERE m.topic IN (w, w2) AND m.event = 'changed'),
    'a message names each lane once');
  PERFORM test.ok(test.sent(w2) = 2, 'burst: W2''s write is one message to W2, not W');

  SELECT count(*) INTO bad FROM realtime.messages m
  WHERE m.topic IN (w, w2) AND m.event = 'changed'
    AND ((m.payload - 'lanes' - 'id') <> '{}'::jsonb
         OR jsonb_typeof(m.payload -> 'lanes') <> 'array'
         OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(m.payload -> 'lanes') l
                    WHERE l NOT IN (SELECT lane FROM test.family))
         OR m.payload::text ~* 'vendor|secret|burst|elsewhere'
         OR m.payload::text LIKE '%' || test.id('T1')::text || '%'
         OR m.payload::text LIKE '%' || test.id('W')::text || '%');
  PERFORM test.ok(bad = 0, 'messages carry lane names only: no ids, no titles, no workspace', bad::text);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM realtime.messages
                              WHERE topic IN (w, w2) AND event = 'changed' AND NOT private),
    'every hint is private');

  -- ── A rolled-back write says nothing ─────────────────────────────────────
  n0 := test.sent(w);
  BEGIN
    UPDATE public.tasks SET title = 'Undone' WHERE id = test.id('T1');
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN raise_exception THEN
    NULL;
  END;
  PERFORM test.commit_point();
  PERFORM test.ok(test.sent(w) = n0, 'a write that rolls back sends nothing');

  -- ── Each family table names its own lane, on insert, update and delete ──
  n0 := test.sent(w);
  INSERT INTO public.project_statuses (workspace_id, project_id, name, category, position)
  VALUES (test.id('W'), test.id('P'), 'Hinted', 'todo', 99);
  INSERT INTO public.task_queue (id, workspace_id, user_id, task_id, position)
  VALUES (test.id('Q1'), test.id('W'), test.id('O'), test.id('T1'), 'a0');
  DELETE FROM public.task_queue WHERE id = test.id('Q1');
  INSERT INTO public.task_relations (id, workspace_id, blocker_task_id, blocked_task_id)
  VALUES (test.id('R1'), test.id('W'), test.id('T1'), test.id('B2'));
  INSERT INTO public.comments (id, workspace_id, entity_type, entity_id, created_by, body)
  VALUES (test.id('C1'), test.id('W'), 'task', test.id('T1'), test.id('O'), 'On T1');
  INSERT INTO public.sections (id, workspace_id, project_id, name, position)
  VALUES (test.id('SE'), test.id('W'), test.id('P'), 'Section', 1);
  INSERT INTO public.areas (id, workspace_id, name, shared, created_by)
  VALUES (test.id('AR'), test.id('W'), 'Area', false, test.id('O'));
  INSERT INTO public.teams (id, workspace_id, name, mark) VALUES (test.id('TM'), test.id('W'), 'Hinters', 'H');
  INSERT INTO public.team_members (workspace_id, team_id, user_id) VALUES (test.id('W'), test.id('TM'), test.id('M'));
  INSERT INTO public.task_completions (workspace_id, task_id, cycle_key) VALUES (test.id('W'), test.id('T1'), 'once');
  INSERT INTO public.task_sessions (workspace_id, task_id, user_id, starts_at, ends_at)
  VALUES (test.id('W'), test.id('T1'), test.id('O'), now(), now() + interval '1 hour');
  INSERT INTO public.task_reminders (workspace_id, task_id, user_id, kind) VALUES (test.id('W'), test.id('T1'), test.id('O'), 'day_before');
  INSERT INTO public.task_waiting (workspace_id, task_id, kind, label) VALUES (test.id('W'), test.id('T1'), 'text', 'the client');
  INSERT INTO public.task_views (workspace_id, owner_id, name, scope) VALUES (test.id('W'), test.id('O'), 'Mine', 'mine');
  INSERT INTO public.agent_sessions (workspace_id, task_id, user_id, agent, state, note)
  VALUES (test.id('W'), test.id('T1'), test.id('O'), 'Claude', 'working', 'hinting');
  INSERT INTO public.attachments (workspace_id, entity_type, entity_id, file_name, mime, size_bytes, object_path, status, uploader_id)
  VALUES (test.id('W'), 'task', test.id('T1'), 'ready.txt', 'text/plain', 3, 'hints/ready.txt', 'ready', test.id('O'));
  PERFORM test.commit_point();
  PERFORM test.ok(test.sent(w) = n0 + 1, 'every family table in one transaction: still one message',
    (test.sent(w) - n0)::text);
  PERFORM test.ok(test.lanes_after(w, n0) @> ARRAY['agentSessions', 'areas', 'attachments', 'comments',
      'completions', 'queue', 'reminders', 'relations', 'sections', 'sessions', 'statuses', 'teamMembers',
      'teams', 'views', 'waiting'],
    'each table names its own lane', test.lanes_after(w, n0)::text);

  -- Comments and files on something other than a task aren't Tasks' lanes.
  n0 := test.sent(w);
  INSERT INTO public.comments (id, workspace_id, entity_type, entity_id, created_by, body)
  VALUES (test.id('CN'), test.id('W'), 'note', test.id('N'), test.id('O'), 'On a note');
  PERFORM test.commit_point();
  PERFORM test.ok(test.sent(w) = n0, 'a comment on a note sends no Tasks hint');

  -- An authenticated writer's own write is hinted too (the collector runs as
  -- its owner: clients hold nothing in the private schema).
  n0 := test.sent(w);
  v := test.as_user('M', format(
    $q$INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system) VALUES (%L, %L, %L, 'Mine', false)$q$,
    test.id('PM'), test.id('W'), test.id('M')));
  PERFORM test.commit_point();
  PERFORM test.ok(v = 'ok 1' AND test.sent(w) = n0 + 1 AND test.lanes_after(w, n0) @> ARRAY['buckets'],
    'a member''s own write is hinted', v);

  -- ── Who may listen ────────────────────────────────────────────────────────
  PERFORM realtime.send('{"lanes": ["notices"]}'::jsonb, 'changed', 'u:' || test.id('M')::text, true);
  v := test.reads('M', w);
  PERFORM test.ok(v::int > 0, 'join: a member reads the workspace topic', v);
  v := test.reads('O', w);
  PERFORM test.ok(v::int > 0, 'join: the owner reads the workspace topic', v);
  v := test.reads('X', w);
  PERFORM test.ok(v = '0', 'join: someone outside the workspace reads nothing of it', v);
  v := test.reads('M', w2);
  PERFORM test.ok(v = '0', 'join: a member of W reads nothing of W2', v);
  v := test.reads('M', 'u:' || test.id('M')::text);
  PERFORM test.ok(v = '1', 'join: a person reads their own topic', v);
  v := test.reads('O', 'u:' || test.id('M')::text);
  PERFORM test.ok(v = '0', 'join: nobody reads another person''s topic', v);
  v := test.reads(NULL, w);
  PERFORM test.ok(v = '0' OR v NOT SIMILAR TO '[0-9]+', 'join: signed out reads nothing', v);
  v := test.reads('M', 'ws:not-a-workspace');
  PERFORM test.ok(v = '0', 'join: a topic that isn''t a workspace id reads nothing (and doesn''t error)', v);

  -- A removed member can't join (again).
  DELETE FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('M');
  v := test.reads('M', w);
  PERFORM test.ok(v = '0', 'join: a removed member can''t join the workspace topic', v);

  -- ── Nobody sends ──────────────────────────────────────────────────────────
  FOREACH v IN ARRAY ARRAY[test.writes('O', w, 'broadcast'), test.writes('O', w, 'presence'),
                           test.writes('O', 'u:' || test.id('O')::text, 'broadcast'),
                           test.writes('O', 'u:' || test.id('O')::text, 'presence')] LOOP
    PERFORM test.ok(v NOT LIKE 'ok%', 'send: a client can''t write on a hint topic', v);
  END LOOP;

  -- ── The catalog ───────────────────────────────────────────────────────────
  SELECT count(*) INTO bad FROM test.family f
  WHERE (SELECT count(*) FROM pg_trigger t
         WHERE t.tgrelid = ('public.' || f.tbl)::regclass AND NOT t.tgisinternal
           AND t.tgname IN ('hints_insert', 'hints_update', 'hints_delete')) <> 3;
  PERFORM test.ok(bad = 0, 'every Tasks-family table has its three statement triggers', bad::text);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'realtime' AND tablename = 'messages'
                              AND policyname LIKE 'realtime_hints%' AND cmd <> 'SELECT'),
    'the hint policies only read');
  PERFORM test.ok(EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'realtime' AND tablename = 'messages'
                          AND policyname = 'realtime_hints_read' AND roles = '{authenticated}'),
    'the read policy is for signed-in people');
  PERFORM test.ok(NOT has_table_privilege('authenticated', 'private.hint_pending', 'SELECT,INSERT,UPDATE,DELETE')
              AND NOT has_table_privilege('anon', 'private.hint_pending', 'SELECT,INSERT,UPDATE,DELETE'),
    'clients hold nothing on hint_pending');
  FOR r IN SELECT p.oid::regprocedure AS fn FROM pg_proc p
           WHERE p.pronamespace = 'private'::regnamespace AND p.proname LIKE 'hints\_\_%' LOOP
    PERFORM test.ok(NOT has_function_privilege('authenticated', r.fn, 'EXECUTE')
                AND NOT has_function_privilege('anon', r.fn, 'EXECUTE')
                AND has_function_privilege('service_role', r.fn, 'EXECUTE'),
      format('%s is internal', r.fn));
  END LOOP;
  PERFORM test.ok(has_function_privilege('authenticated', 'public.realtime_hint_topic_allowed(text)', 'EXECUTE')
              AND NOT has_function_privilege('anon', 'public.realtime_hint_topic_allowed(text)', 'EXECUTE'),
    'the join check is for signed-in people');
  PERFORM test.ok((SELECT r.rolbypassrls FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
                   WHERE p.oid = 'private.hints__send()'::regprocedure),
    'the sender''s owner bypasses RLS on realtime.messages (realtime.send would warn and drop otherwise)');
END;
$$;
