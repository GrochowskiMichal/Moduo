-- TV-D16 · The agent delegate round-trip, as the MCP connector calls it
-- (service_role + the key header; supabase/functions/moduo-mcp/modules/tasks*.ts).
-- specs/tasks-v3.md §12, §Assumptions #14; AC3.4, AC12.1. The connector's own
-- shaping is tested in moduo-mcp/tasks-v3.test.ts.
--
-- Cast: O owns workspace W. E and F are members who work on tasks. SB is a
-- shared project with an "In review" status; PB is O's private project. K is
-- E's key ("Claude Desktop", Tasks + Links edit), KF is F's key, KV E's view-only
-- key. Team D (Design) has F in it.

SELECT test.person(n) FROM unnest(ARRAY['O', 'E', 'F']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Moduo Labs');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('E'), 'member'),
  (test.id('W'), test.id('F'), 'member');
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001'),
  (test.id('PB'), test.id('W'), test.id('O'), 'O private', false, '0002');
DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id = test.id('PB');
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by) VALUES
  (test.id('K'), test.id('W'), 'Claude Desktop', 'mdo_k', md5('db-test-k'), '{"tasks": "edit", "links": "edit"}'::jsonb, test.id('E')),
  (test.id('KF'), test.id('W'), 'F agent', 'mdo_kf', md5('db-test-kf'), '{"tasks": "edit"}'::jsonb, test.id('F')),
  (test.id('KV'), test.id('W'), 'Reader', 'mdo_kv', md5('db-test-kv'), '{"tasks": "view"}'::jsonb, test.id('E'));

CREATE FUNCTION test.trail(p_task text, p_op text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT actor_type || ':' || actor_label FROM public.module_activity
  WHERE entity_id = test.id(p_task) AND op = p_op ORDER BY created_at DESC LIMIT 1
$$;

DO $$
DECLARE
  r text;
BEGIN
  PERFORM test.as_user('O', format($q$SELECT * FROM public.project_statuses_op_create(%L, %L, 'in_progress', 'In review')$q$,
    test.id('W'), test.id('SB')));
  PERFORM test.as_user('O', format($q$SELECT public.teams_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('D'), 'name', 'Design', 'members', jsonb_build_array(test.id('F')))));

  -- create · file · status by name · assign · team · session
  r := test.as_key('K', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('T1'), 'title', 'Ship the importer', 'bucket_id', test.id('SB'), 'status', 'In review',
      'priority', 'high', 'estimate_minutes', 90),
    jsonb_build_object('tags', jsonb_build_array('agents'))));
  PERFORM test.ok(r = 'ok 1'
              AND (SELECT s.name FROM public.tasks t JOIN public.project_statuses s ON s.id = t.status_id WHERE t.id = test.id('T1')) = 'In review'
              AND test.trail('T1', 'tasks.create') = 'api_key:E · via Claude Desktop',
    'a key creates and files a task with a project''s own status name, attributed "via" the key', r);
  r := test.as_key('K', format($q$SELECT public.tasks_op_set_status(%L, %L, 'done')$q$, test.id('W'), test.id('T1')));
  PERFORM test.ok(r = 'ok 1' AND (SELECT status_category FROM public.tasks WHERE id = test.id('T1')) = 'done'
              AND test.trail('T1', 'tasks.set_status') = 'api_key:E · via Claude Desktop',
    'a category word completes it', r);
  r := test.as_key('K', format($q$SELECT public.tasks_op_set_status(%L, %L, 'in review')$q$, test.id('W'), test.id('T1')));
  PERFORM test.ok(r = 'ok 1' AND (SELECT status_category FROM public.tasks WHERE id = test.id('T1')) = 'in_progress',
    'a status name, in any case, reopens it there', r);
  r := test.as_key('K', format($q$SELECT public.tasks_op_set_status(%L, %L, 'Shipped')$q$, test.id('W'), test.id('T1')));
  PERFORM test.ok(r LIKE '22023%This project''s statuses:%In review%', 'an unknown name is refused with the project''s list', r);
  r := test.as_key('K', format($q$SELECT public.tasks_op_assign(%L, %L, %L)$q$, test.id('W'), test.id('T1'), test.id('F')));
  PERFORM test.ok(r = 'ok 1' AND (SELECT assignee_id FROM public.tasks WHERE id = test.id('T1')) = test.id('F')
              AND test.value_as('F', format($q$SELECT count(*)::text FROM public.notifications_list(%L, 200)
                    WHERE op = 'tasks.assigned'$q$, test.id('W'))) = '1',
    'assigning through a key notifies the assignee', r);
  r := test.as_key('K', format($q$SELECT * FROM public.tasks_op_update(%L, %L, %L::jsonb)$q$, test.id('W'), test.id('T1'),
    jsonb_build_object('team_id', test.id('D'), 'assignee_id', NULL)));
  PERFORM test.ok(r LIKE 'ok%' AND (SELECT team_id FROM public.tasks WHERE id = test.id('T1')) = test.id('D')
              AND test.trail('T1', 'tasks.update') = 'api_key:E · via Claude Desktop',
    'routing it to a team', r);
  r := test.as_key('KF', format($q$SELECT public.tasks_op_claim(%L, %L)$q$, test.id('W'), test.id('T1')));
  PERFORM test.ok(r = 'ok 1' AND (SELECT assignee_id FROM public.tasks WHERE id = test.id('T1')) = test.id('F'),
    'a team member''s key takes it', r);
  r := test.as_key('K', format($q$SELECT public.tasks_op_agent_report(%L, %L, '{"state": "working", "note": "Wiring the tools"}'::jsonb)$q$,
    test.id('W'), test.id('T1')));
  PERFORM test.ok(r = 'ok 1', 'and posts its session status', r);
  r := test.as_key('K', format($q$SELECT * FROM public.tasks_op_reminder_add(%L, %L, 'at', '2030-01-01T09:00:00Z')$q$,
    test.id('W'), test.id('T1')));
  PERFORM test.ok(r = 'ok 1' AND (SELECT user_id FROM public.task_reminders WHERE task_id = test.id('T1')) = test.id('E'),
    'a reminder set through a key is its person''s own', r);
  r := test.as_key('K', format($q$SELECT * FROM public.tasks_op_session_add(%L, %L, '{"starts_at": "2030-01-02T09:00:00Z", "ends_at": "2030-01-02T10:00:00Z", "user_id": "%s"}'::jsonb)$q$,
    test.id('W'), test.id('T1'), test.id('O')));
  PERFORM test.ok(r LIKE '%own calendar or the assignee%', 'a work session goes to its person or the assignee only (the op''s gate)', r);
  r := test.as_key('K', format($q$SELECT public.comments_op_add(%L, 'task', %L, 'Done, see PR #42')$q$, test.id('W'), test.id('T1')));
  PERFORM test.ok(r = 'ok 1' AND (SELECT author_kind || ':' || author_label FROM public.comments WHERE entity_id = test.id('T1'))
                  = 'api_key:Claude Desktop',
    'a comment when asked reads as the app that wrote it', r);

  -- Search answers a key, with the task gate per match.
  PERFORM test.as_user('O', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('TS'), 'title', 'Ship notes (private)', 'bucket_id', test.id('PB'))));
  PERFORM test.ok(test.as_key('K', format($q$SELECT * FROM public.tasks_search(%L, 'ship', 50)$q$, test.id('W'))) = 'ok 1',
    'tasks_search finds a key''s matches and leaves out the private one (2 matches, 1 seen)');
  PERFORM test.ok(test.as_key('K', format($q$SELECT * FROM public.tasks_search(%L, 'Ship notes (private)', 50)$q$, test.id('W'))) = 'ok 0',
    'a key whose person can''t see a task finds nothing by its exact title');
  PERFORM test.ok(test.as_key('KV', format($q$SELECT * FROM public.tasks_search(%L, 'ship', 50)$q$, test.id('W'))) = 'ok 1',
    'a view-only key searches too, and gets only the matches its person sees');
  INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by, revoked_at)
  VALUES (test.id('KR'), test.id('W'), 'Revoked', 'mdo_kr', md5('db-test-kr'), '{"tasks": "edit"}'::jsonb, test.id('O'), now());
  PERFORM test.ok(test.as_key('KR', format($q$SELECT * FROM public.tasks_search(%L, 'ship', 50)$q$, test.id('W'))) = 'ok 0',
    'a revoked key (no person behind it) finds nothing, even what its person could see');

  -- A disallowed write is refused whole.
  r := test.as_key('K', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('T2'), 'title', 'Two'),
    jsonb_build_object('tags', jsonb_build_array(repeat('x', 51)))));
  PERFORM test.ok(r LIKE '22023%at most 50%' AND NOT EXISTS (SELECT 1 FROM public.tasks WHERE id = test.id('T2')),
    'a create whose tag is refused leaves no task behind', r);
  r := test.as_key('KV', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('T3'), 'title', 'Three')));
  PERFORM test.ok(r LIKE '%edit access to Tasks%' AND NOT EXISTS (SELECT 1 FROM public.tasks WHERE id = test.id('T3')),
    'a view-only key writes nothing', r);
  PERFORM test.as_key('K', format($q$SELECT public.imports_op_begin(%L, 'todoist', 'Scoped run')$q$, test.id('W')));
  r := test.as_key('KV', format($q$SELECT public.imports_op_finish(%L, %L)$q$, test.id('W'),
    (SELECT id FROM public.imports WHERE label = 'Scoped run')));
  PERFORM test.ok(r LIKE '%edit access to Tasks%' AND (SELECT finished_at FROM public.imports WHERE label = 'Scoped run') IS NULL,
    'nor finishes its person''s import run', r);
  r := test.as_key('KV', format($q$SELECT public.imports_op_undo(%L, %L)$q$, test.id('W'),
    (SELECT id FROM public.imports WHERE label = 'Scoped run')));
  PERFORM test.ok(r LIKE '%edit access to Tasks%' AND (SELECT undone_at FROM public.imports WHERE label = 'Scoped run') IS NULL,
    'nor undoes one', r);
  r := test.as_key('KV', format($q$SELECT public.tasks_op_agent_session_dismiss(%L, %L)$q$, test.id('W'),
    (SELECT id FROM public.agent_sessions WHERE task_id = test.id('T1') LIMIT 1)));
  PERFORM test.ok(r LIKE '42501%', 'nor clears a session''s line', r);
  r := test.as_key('KV', format($q$SELECT public.tasks_agent_sessions(%L, %L)$q$, test.id('W'), test.id('T1')));
  PERFORM test.ok(r = 'ok 1', 'but reads its person''s sessions', r);
  r := test.as_key('K', format($q$SELECT * FROM public.tasks_op_update(%L, %L, '{"deleted_at": "2030-01-01T00:00:00Z"}'::jsonb)$q$,
    test.id('W'), test.id('TP-none')));
  PERFORM test.ok(r LIKE '%Task not found in this workspace.%', 'a task that isn''t there reads as missing', r);
  PERFORM test.as_user('O', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('TP'), 'title', 'O private', 'bucket_id', test.id('PB'))));
  r := test.as_key('K', format($q$SELECT * FROM public.tasks_op_update(%L, %L, '{"deleted_at": "2030-01-01T00:00:00Z"}'::jsonb)$q$,
    test.id('W'), test.id('TP')));
  PERFORM test.ok(r LIKE '%Task not found in this workspace.%' AND (SELECT deleted_at FROM public.tasks WHERE id = test.id('TP')) IS NULL,
    'and so does one its person can''t see', r);
END;
$$;

-- CALR-15 (specs/calendar-rethink.md AC28): the connector lists events through
-- calendar_events_visible, so a key reads a teammate's private event as "Busy"
-- (its person can only see the time), and its own person's events whole.
-- KC is E's Calendar key; O's calendar OC is shared with E at All details.
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by) VALUES
  (test.id('KC'), test.id('W'), 'E calendar', 'mdo_kc', md5('db-test-kc'), '{"calendar": "view"}'::jsonb, test.id('E'));
INSERT INTO public.calendars (id, workspace_id, owner_id, name, kind) VALUES
  (test.id('OC'), test.id('W'), test.id('O'), 'O work', 'custom');
DELETE FROM public.resource_grants WHERE resource_type = 'calendar' AND resource_id = test.id('OC');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'calendar', test.id('OC'), 'member', test.id('E'), 'view', test.id('O'));

DO $$
DECLARE
  r text;
BEGIN
  PERFORM test.as_user('O', format($q$SELECT public.calendar_op_event_create(p_workspace_id => %L,
    p_title => 'Offsite planning', p_starts_at => '2030-03-04 10:00+00', p_ends_at => '2030-03-04 11:00+00',
    p_location => 'The barn', p_calendar_id => %L, p_is_private => true)$q$, test.id('W'), test.id('OC')));
  PERFORM test.as_user('E', format($q$SELECT public.calendar_op_event_create(p_workspace_id => %L,
    p_title => 'Dentist', p_starts_at => '2030-03-04 15:00+00', p_ends_at => '2030-03-04 16:00+00', p_is_private => true)$q$,
    test.id('W')));
  r := test.as_key('KC', format($q$SELECT 1 FROM public.calendar_events_visible(%L, '2030-03-04 00:00+00', '2030-03-05 00:00+00') e
    WHERE e.title = 'Busy' AND e.location IS NULL AND e.owner_id = %L$q$, test.id('W'), test.id('O')));
  PERFORM test.ok(r = 'ok 1', 'calendar_events_visible: a key reads its person''s teammate''s private event as "Busy"', r);
  r := test.as_key('KC', format($q$SELECT 1 FROM public.calendar_events_visible(%L, '2030-03-04 00:00+00', '2030-03-05 00:00+00') e
    WHERE e.title IN ('Offsite planning', 'Dentist')$q$, test.id('W')));
  PERFORM test.ok(r = 'ok 1', 'and its own person''s private event by its title, never the teammate''s', r);
  r := test.as_key('K', format($q$SELECT 1 FROM public.calendar_events_visible(%L, '2030-03-04 00:00+00', '2030-03-05 00:00+00')$q$, test.id('W')));
  PERFORM test.ok(r = 'ok 0', 'a key without Calendar reads no events', r);
END;
$$;

-- CALR-21 (specs/calendar-rethink.md AC46): the connector's calendar_who_sees
-- and calendar_event_occurrences answer for the key's person: E's key reads
-- who sees E's own private Dentist (nobody in full), the occurrences of what
-- E can see, and a key without Calendar reads neither.
DO $$
DECLARE
  r text;
BEGIN
  r := test.as_key('KC', format($q$SELECT * FROM public.calendar_who_sees(%L, (SELECT id FROM public.calendar_events
    WHERE workspace_id = %L AND title = 'Dentist'))$q$, test.id('W'), test.id('W')));
  PERFORM test.ok(r LIKE 'ok %' AND r <> 'ok 0', 'calendar_who_sees: a key reads who sees its person''s own event', r);
  r := test.as_key('KC', format($q$SELECT * FROM public.calendar_who_sees(%L, (SELECT id FROM public.calendar_events
    WHERE workspace_id = %L AND title = 'Dentist')) WHERE sees = 'all'$q$, test.id('W'), test.id('W')));
  PERFORM test.ok(r = 'ok 0', 'and nobody sees a private event in full', r);
  r := test.as_key('KC', format($q$SELECT * FROM public.calendar_who_sees(%L, (SELECT id FROM public.calendar_events
    WHERE workspace_id = %L AND title = 'Offsite planning'))$q$, test.id('W'), test.id('W')));
  PERFORM test.ok(r LIKE '%Event not found in this workspace.%', 'but not a teammate''s', r);
  r := test.as_key('K', format($q$SELECT * FROM public.calendar_who_sees(%L, NULL)$q$, test.id('W')));
  PERFORM test.ok(r = 'ok 0', 'a key without Calendar reads no sharing', r);
  r := test.as_key('KC', format($q$SELECT 1 FROM public.calendar_event_occurrences(%L, '2030-03-04 00:00+00', '2030-03-05 00:00+00') o
    JOIN public.calendar_events e ON e.id = o.event_id WHERE e.title IN ('Offsite planning', 'Dentist')$q$, test.id('W')));
  PERFORM test.ok(r = 'ok 2', 'calendar_event_occurrences: a key reads the occurrences its person can see', r);
  r := test.as_key('K', format($q$SELECT 1 FROM public.calendar_event_occurrences(%L, '2030-03-04 00:00+00', '2030-03-05 00:00+00')$q$, test.id('W')));
  PERFORM test.ok(r = 'ok 0', 'a key without Calendar reads no occurrences', r);
END;
$$;

-- CALR-21 AC46: an assistant's event with a place, a link and privacy, and its
-- offer of times, are recorded as the key's.
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by) VALUES
  (test.id('KCE'), test.id('W'), 'E planner', 'mdo_kce', md5('db-test-kce'), '{"calendar": "edit"}'::jsonb, test.id('E'));
INSERT INTO public.exposed_slot_links
  (id, slot_id, workspace_id, owner_user_id, owner_email, name, link_name, slug, duration_minutes, video_provider)
VALUES (test.id('SL'), 'db-test-slot-sl21', test.id('W')::text, test.id('E')::text, 'db-test-e@example.com',
        'Intro call', 'Intro call', 'db-test-e-intro-21', 30, 'google_meet');

DO $$
DECLARE
  r text;
BEGIN
  r := test.as_key('KCE', format($q$SELECT public.calendar_op_event_create(p_workspace_id => %L,
    p_title => 'Investor prep', p_starts_at => '2030-03-05 09:00+00', p_ends_at => '2030-03-05 10:30+00',
    p_location => 'Hale office', p_conference_url => 'https://meet.google.com/abc-defg-hij', p_is_private => true)$q$, test.id('W')));
  PERFORM test.ok(r = 'ok 1', 'calendar_op_event_create: a key makes an event with a place, a link and privacy', r);
  PERFORM test.ok((SELECT actor_type || ':' || actor_label FROM public.module_activity
                    WHERE workspace_id = test.id('W') AND op = 'calendar.event_create'
                      AND entity_id = (SELECT id FROM public.calendar_events WHERE workspace_id = test.id('W') AND title = 'Investor prep'))
                  = 'api_key:E · via E planner', 'and it is recorded as the key''s');
  r := test.as_key('KCE', format($q$SELECT public.calendar_op_offer_create(%L, %L, ARRAY['2030-03-06 09:00+00', '2030-03-07 09:00+00']::timestamptz[])$q$,
    test.id('W'), test.id('SL')));
  PERFORM test.ok(r = 'ok 1', 'calendar_op_offer_create: a key offers two held times from its person''s link', r);
  PERFORM test.ok((SELECT actor_type || ':' || actor_label FROM public.module_activity
                    WHERE workspace_id = test.id('W') AND op = 'calendar.offer_create' ORDER BY created_at DESC LIMIT 1)
                  = 'api_key:E · via E planner', 'and the offer is recorded as the key''s');
END;
$$;

-- ANW-4 AC5: a key bound to a D.I. with Pencil on Tasks reads tasks but can't
-- write them directly, whatever the key's own scope says.
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
INSERT INTO public.workspace_features (workspace_id, feature, note)
  VALUES (test.id('W'), 'anw', 'mcp_tools.test.sql') ON CONFLICT DO NOTHING;

DO $$
DECLARE
  r text;
  v_di uuid;
BEGIN
  r := test.as_user('E', format($q$SELECT public.anw_op_di_create(%L,
    '{"tasks": "pencil", "calendar": "pencil", "notes": "watch", "contacts": "watch", "chat": "watch"}'::jsonb)$q$, test.id('W')));
  PERFORM test.ok(r LIKE 'ok %', 'setup: E has a D.I. with Pencil on Tasks', r);
  SELECT id INTO v_di FROM public.delegated_identities
   WHERE workspace_id = test.id('W') AND principal_id = test.id('E') AND state = 'active';
  INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by, di_id) VALUES
    (test.id('KDI'), test.id('W'), 'E D.I.', 'mdo_kdi', md5('db-test-kdi'), '{"tasks": "edit", "links": "edit"}'::jsonb,
     test.id('E'), v_di);

  r := test.as_key('KDI', format($q$SELECT public.module_api_key_scope(%L, 'tasks', 'tasks')$q$, test.id('W')));
  PERFORM test.ok(r = 'ok 1' AND public.module_api_key_effective_scopes(test.id('KDI')) ->> 'tasks' = 'view',
    'a Pencil D.I.''s Edit key reads Tasks only', r);
  r := test.as_key('KDI', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('TDI'), 'title', 'Pencil write', 'bucket_id', test.id('SB'))));
  PERFORM test.ok(r LIKE '%edit access to Tasks%' AND NOT EXISTS (SELECT 1 FROM public.tasks WHERE id = test.id('TDI')),
    'a Pencil D.I. can''t create a task directly', r);
  r := test.as_key('K', format($q$SELECT public.tasks_op_create_with(%L, %L::jsonb, '{}'::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('TDE'), 'title', 'Person write', 'bucket_id', test.id('SB'))));
  PERFORM test.ok(r = 'ok 1', 'E''s unbound key still writes tasks', r);
END;
$$;
