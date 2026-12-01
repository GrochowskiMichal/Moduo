-- ANW-8 (specs/anw-v1.md decisions 10-12, 14; AC12, AC13, AC14): proposals.
--
-- Cast: O owns W (Duo, chat on, ANW on). M is an admin whose D.I. has Pencil
-- for Tasks, bound to key KM. N is a member with Edit on the project SB, X a
-- member who only views it. T1..T7 are SB's tasks. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N', 'X']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Nora Ng' WHERE id = test.id('N');
UPDATE public.profiles SET display_name = 'Xavi Xu' WHERE id = test.id('X');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'ANW on');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'member'),
  (test.id('W'), test.id('X'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_proposals.test.sql')
ON CONFLICT DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001');
-- Everyone views SB; M and N edit it; X only views.
DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id = test.id('SB');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('W'), 'bucket', test.id('SB'), 'workspace', NULL, 'view', test.id('O')),
  (test.id('W'), 'bucket', test.id('SB'), 'member', test.id('M'), 'edit', test.id('O')),
  (test.id('W'), 'bucket', test.id('SB'), 'member', test.id('N'), 'edit', test.id('O'));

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

CREATE FUNCTION test.room() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.chat_channels WHERE workspace_id = test.id('W') AND anw_room
$$;

-- M's D.I. proposes through KM: the proposal's id, or the error.
CREATE FUNCTION test.propose(p_op text, p_args jsonb, p_reason text) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val('KM', format(
    $q$SELECT (public.anw_op_propose(%L, %L, %L::jsonb, %L)) ->> 'id'$q$,
    test.id('W'), p_op, p_args, p_reason))
$$;

-- A person's reply in the proposal's thread: 'ok …' or the error.
CREATE FUNCTION test.reply(p_who text, p_proposal uuid, p_body text) RETURNS text LANGUAGE sql AS $$
  SELECT test.as_user(p_who, format(
    $q$SELECT (public.chat_op_send(gen_random_uuid(), %L, %L, %L)).id$q$,
    test.room(), p_body, (SELECT message_id FROM public.anw_proposals WHERE id = p_proposal)))
$$;

CREATE FUNCTION test.state(p_proposal uuid) RETURNS text LANGUAGE sql AS $$
  SELECT state FROM public.anw_proposals WHERE id = p_proposal
$$;

-- The thread's server lines (replies with no author) after the proposal's message.
CREATE FUNCTION test.server_lines(p_proposal uuid) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(m.body, ' | ' ORDER BY m.body)
    FROM public.chat_messages m
   WHERE m.parent_id = (SELECT message_id FROM public.anw_proposals WHERE id = p_proposal)
     AND m.author_id IS NULL AND m.api_key_id IS NULL
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('M', format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act", "tasks": "pencil"}'::jsonb)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I. with Pencil for Tasks', v);
  v := test.value_as('M', format(
    $q$SELECT (public.workspace_api_keys_create(%L, 'KM', '{"tasks": "edit", "chat": "edit"}'::jsonb, NULL, %L)).id::text$q$,
    test.id('W'), test.di('M')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: M binds KM to the D.I.', v);
  INSERT INTO test.ids VALUES ('KM', v::uuid);
  v := test.as_user('M', format('SELECT public.chat_op_bootstrap(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W', v);
  PERFORM public.anw__enable_workspace(test.id('W'));
  PERFORM test.ok(test.room() IS NOT NULL, 'setup: the D.I. channel exists');

  INSERT INTO public.tasks (id, workspace_id, owner_id, bucket_id, title, status) VALUES
    (test.id('T1'), test.id('W'), test.id('O'), test.id('SB'), 'Old title', 'todo'),
    (test.id('T2'), test.id('W'), test.id('O'), test.id('SB'), 'Second', 'todo'),
    (test.id('T3'), test.id('W'), test.id('O'), test.id('SB'), 'Third', 'todo'),
    (test.id('T4'), test.id('W'), test.id('O'), test.id('SB'), 'Fourth', 'todo'),
    (test.id('T5'), test.id('W'), test.id('O'), test.id('SB'), 'Fifth', 'todo'),
    (test.id('T6'), test.id('W'), test.id('O'), test.id('SB'), 'Sixth', 'todo'),
    (test.id('T7'), test.id('W'), test.id('O'), test.id('SB'), 'Seventh', 'todo');
  PERFORM test.ok(
    test.value_as('X', format($q$SELECT public.can_access('task', %L, 'edit')::text$q$, test.id('T1'))) = 'false'
    AND test.value_as('N', format($q$SELECT public.can_access('task', %L, 'edit')::text$q$, test.id('T1'))) = 'true',
    'setup: N edits SB''s tasks, X only views them');
END $$;

-- ── AC12, AC13: proposing posts a message; approve, reject and feedback by reply ──
DO $$
DECLARE
  v text;
  p uuid;
  m public.chat_messages;
  r public.anw_proposals;
  t public.tasks;
BEGIN
  -- The D.I. can't write directly under Pencil (ANW-4); it proposes instead.
  v := test.propose('tasks_op_update_with',
    jsonb_build_object('p_task_id', test.id('T1'), 'p_patch', jsonb_build_object('title', 'New title')),
    'A clearer title');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'proposing posts a message; approve, reject and feedback by reply: the D.I. proposes', v);
  p := v::uuid;
  INSERT INTO test.ids VALUES ('P1', p);
  SELECT * INTO r FROM public.anw_proposals WHERE id = p;
  SELECT * INTO t FROM public.tasks WHERE id = test.id('T1');
  PERFORM test.ok(r.state = 'pending' AND r.entity_type = 'task' AND r.entity_id = test.id('T1')
                  AND r.di_id = test.di('M') AND r.op_name = 'tasks_op_update_with'
                  AND r.args #>> '{__before,title}' = 'Old title' AND r.base_updated_at = t.updated_at
                  AND r.reason = 'A clearer title',
    'proposing posts a message; approve, reject and feedback by reply: a pending proposal with the item, the before and its version',
    row_to_json(r)::text);
  PERFORM test.ok(t.title = 'Old title', 'proposing posts a message; approve, reject and feedback by reply: nothing is applied yet');
  SELECT * INTO m FROM public.chat_messages WHERE id = r.message_id;
  PERFORM test.ok(m.channel_id = test.room() AND m.parent_id IS NULL AND m.di_id = test.di('M')
                  AND m.di_act = 'propose' AND m.topic_type = 'task' AND m.topic_id = test.id('T1')
                  AND m.anw_ref_type = 'proposal' AND m.anw_ref_id = p AND m.anw_state = 'pending'
                  AND test.id('M') = ANY (m.mentioned_user_ids),
    'proposing posts a message; approve, reject and feedback by reply: a PROPOSE message in the D.I. channel @mentions the D.I.''s person',
    row_to_json(m)::text);
  PERFORM test.ok(m.body_text LIKE '%A clearer title%' AND m.body_text LIKE '%Old title%'
                  AND m.body_text LIKE '%New title%' AND position('→' IN m.body_text) > 0,
    'proposing posts a message; approve, reject and feedback by reply: the message shows the reason and before → after',
    m.body_text);

  -- A person's approving reply applies it as the replier, proposed by the D.I.
  v := test.reply('N', p, 'Approve!');
  PERFORM test.ok(v LIKE 'ok %', 'proposing posts a message; approve, reject and feedback by reply: N replies "Approve!"', v);
  SELECT * INTO r FROM public.anw_proposals WHERE id = p;
  PERFORM test.ok(r.state = 'approved' AND r.decided_by = test.id('N') AND r.decided_at IS NOT NULL,
    'proposing posts a message; approve, reject and feedback by reply: approve applies it', row_to_json(r)::text);
  PERFORM test.ok((SELECT title FROM public.tasks WHERE id = test.id('T1')) = 'New title',
    'proposing posts a message; approve, reject and feedback by reply: the task has the new title');
  PERFORM test.ok(EXISTS (
      SELECT 1 FROM public.module_activity a
       WHERE a.entity_id = test.id('T1') AND a.actor_type = 'user' AND a.actor_id = test.id('N')
         AND a.payload ->> 'proposed_by_di' = test.di('M')::text
         AND a.payload ->> 'proposal_id' = p::text),
    'proposing posts a message; approve, reject and feedback by reply: recorded as N, proposed by the D.I.',
    (SELECT string_agg(a.actor_type || ' ' || a.op || ' ' || a.payload::text, E'\n')
       FROM public.module_activity a WHERE a.entity_id = test.id('T1')));
  PERFORM test.ok((SELECT anw_state FROM public.chat_messages WHERE id = r.message_id) = 'approved',
    'proposing posts a message; approve, reject and feedback by reply: the message shows the outcome');

  -- The D.I. reads the outcome through the connector's read.
  v := test.key_val('KM', format($q$SELECT public.anw_proposal(%L, %L) ->> 'state'$q$, test.id('W'), p));
  PERFORM test.ok(v = 'approved', 'proposing posts a message; approve, reject and feedback by reply: the D.I. reads the outcome', v);

  -- "tak" approves too (an assignment).
  v := test.propose('tasks_op_assign',
    jsonb_build_object('p_task_id', test.id('T4'), 'p_assignee_id', test.id('N')), 'Nora owns this');
  p := v::uuid;
  v := test.reply('N', p, 'Tak, dzięki');
  PERFORM test.ok(test.state(p) = 'approved'
                  AND (SELECT assignee_id FROM public.tasks WHERE id = test.id('T4')) = test.id('N'),
    'proposing posts a message; approve, reject and feedback by reply: "tak" approves an assignment', v);

  -- A create proposal (about its project) applies on "ok".
  v := test.propose('tasks_op_create_with',
    jsonb_build_object('p_task', jsonb_build_object('title', 'Proposed new task', 'bucket_id', test.id('SB'))),
    'Missing follow-up');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'proposing posts a message; approve, reject and feedback by reply: a create is proposed', v);
  p := v::uuid;
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.tasks WHERE workspace_id = test.id('W') AND title = 'Proposed new task'),
    'proposing posts a message; approve, reject and feedback by reply: no task before the reply');
  v := test.reply('M', p, 'ok');
  PERFORM test.ok(test.state(p) = 'approved'
                  AND EXISTS (SELECT 1 FROM public.tasks WHERE workspace_id = test.id('W')
                                AND bucket_id = test.id('SB') AND title = 'Proposed new task' AND deleted_at IS NULL),
    'proposing posts a message; approve, reject and feedback by reply: "ok" creates the task', v);

  -- Reject.
  v := test.propose('tasks_op_set_status',
    jsonb_build_object('p_task_id', test.id('T2'), 'p_status', 'done'), 'Looks finished');
  p := v::uuid;
  PERFORM test.ok((SELECT args #>> '{__before,status}' FROM public.anw_proposals WHERE id = p) = 'todo',
    'proposing posts a message; approve, reject and feedback by reply: a status proposal keeps the status before');
  v := test.reply('N', p, 'nie.');
  PERFORM test.ok(test.state(p) = 'rejected' AND (SELECT status FROM public.tasks WHERE id = test.id('T2')) = 'todo'
                  AND (SELECT anw_state FROM public.chat_messages
                        WHERE id = (SELECT message_id FROM public.anw_proposals WHERE id = p)) = 'rejected',
    'proposing posts a message; approve, reject and feedback by reply: "nie" rejects it, nothing applied', v);

  -- Feedback.
  v := test.propose('tasks_op_reschedule',
    jsonb_build_object('p_task_id', test.id('T3'), 'p_scheduled_at', '2027-01-04T09:00:00Z'), 'Free on Monday');
  p := v::uuid;
  INSERT INTO test.ids VALUES ('P3', p);
  v := test.reply('N', p, 'Could you make it Friday instead?');
  PERFORM test.ok(v LIKE 'ok %' AND test.state(p) = 'pending'
                  AND (SELECT scheduled_at FROM public.tasks WHERE id = test.id('T3')) IS NULL,
    'proposing posts a message; approve, reject and feedback by reply: any other reply decides nothing', v);
  PERFORM test.ok((SELECT jsonb_array_length(feedback) FROM public.anw_proposals WHERE id = p) = 1
                  AND (SELECT feedback -> 0 ->> 'by' FROM public.anw_proposals WHERE id = p) = test.id('N')::text,
    'proposing posts a message; approve, reject and feedback by reply: it is feedback for the D.I.',
    (SELECT feedback::text FROM public.anw_proposals WHERE id = p));

  -- Replies by D.I.s never decide.
  v := test.key_val('KM', format($q$SELECT (public.chat_op_agent_post(%L, NULL, 'approve', %L, 'answer')).id::text$q$,
    test.id('W'), (SELECT message_id FROM public.anw_proposals WHERE id = p)));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$' AND test.state(p) = 'pending',
    'proposing posts a message; approve, reject and feedback by reply: a D.I.''s "approve" decides nothing', v);
END $$;

-- ── AC5, AC13: who may propose, and the refusals ─────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.propose('tasks_op_delete', jsonb_build_object('p_task_id', test.id('T1')), 'x');
  PERFORM test.ok(v LIKE '22023 %', 'proposing an op that isn''t proposable is refused', v);
  v := test.as_user('M', format($q$SELECT public.anw_op_propose(%L, 'tasks_op_assign', %L::jsonb, 'x')$q$,
    test.id('W'), jsonb_build_object('p_task_id', test.id('T1'), 'p_assignee_id', test.id('M'))));
  PERFORM test.ok(v LIKE '42501 %', 'only a D.I. proposes', v);
  PERFORM test.ok(NOT has_function_privilege('authenticated', 'public.anw__proposal_decide(uuid, text, uuid, uuid)', 'EXECUTE')
                  AND NOT has_function_privilege('anon', 'public.anw__apply(uuid)', 'EXECUTE')
                  AND NOT has_table_privilege('authenticated', 'public.anw_proposals', 'INSERT')
                  AND NOT has_table_privilege('authenticated', 'public.anw_proposals', 'UPDATE'),
    'proposals are written only by their ops');
  v := test.as_user('X', format($q$UPDATE public.chat_messages SET anw_state = 'approved' WHERE id = %L$q$,
    (SELECT message_id FROM public.anw_proposals WHERE id = test.ref('P3'))));
  PERFORM test.ok(v NOT LIKE 'ok 1' AND (SELECT anw_state FROM public.chat_messages
      WHERE id = (SELECT message_id FROM public.anw_proposals WHERE id = test.ref('P3'))) = 'pending',
    'a client can''t set a message''s ANW state', v);
END $$;

-- ── AC13: approving by reply needs edit access ──────────────────────────────
DO $$
DECLARE
  v text;
  p uuid;
BEGIN
  v := test.propose('tasks_op_update_with',
    jsonb_build_object('p_task_id', test.id('T5'), 'p_patch', jsonb_build_object('title', 'Fifth, renamed')), 'Rename');
  p := v::uuid;
  v := test.reply('X', p, 'yes');
  PERFORM test.ok(v LIKE 'ok %', 'approving by reply needs edit access: X can still reply', v);
  PERFORM test.ok(test.state(p) = 'pending' AND (SELECT title FROM public.tasks WHERE id = test.id('T5')) = 'Fifth',
    'approving by reply needs edit access: X''s "yes" applies nothing', test.state(p));
  PERFORM test.ok(test.server_lines(p) LIKE '%edit access%',
    'approving by reply needs edit access: the thread says why', test.server_lines(p));
  v := test.reply('N', p, 'yes');
  PERFORM test.ok(test.state(p) = 'approved' AND (SELECT title FROM public.tasks WHERE id = test.id('T5')) = 'Fifth, renamed',
    'approving by reply needs edit access: N''s "yes" applies it', v);
  -- A decided proposal stays decided.
  v := test.reply('N', p, 'no');
  PERFORM test.ok(test.state(p) = 'approved', 'approving by reply needs edit access: a later "no" changes nothing', v);
END $$;

-- ── AC14: an approving reply on a changed or deleted item marks it stale ────
DO $$
DECLARE
  v text;
  p6 uuid;
  p7 uuid;
BEGIN
  p6 := test.propose('tasks_op_update_with',
    jsonb_build_object('p_task_id', test.id('T6'), 'p_patch', jsonb_build_object('title', 'Sixth, by the D.I.')), 'Rename')::uuid;
  p7 := test.propose('tasks_op_set_status',
    jsonb_build_object('p_task_id', test.id('T7'), 'p_status', 'done'), 'Done?')::uuid;
  v := test.as_user('N', format($q$SELECT public.tasks_op_update(%L, %L, '{"title": "Sixth, by Nora"}'::jsonb)$q$,
    test.id('W'), test.id('T6')));
  PERFORM test.ok(v LIKE 'ok %', 'an approving reply on a changed or deleted item marks it stale: N edits T6 first', v);
  UPDATE public.tasks SET deleted_at = now() WHERE id = test.id('T7');

  v := test.reply('N', p6, 'approve');
  PERFORM test.ok(test.state(p6) = 'stale' AND (SELECT title FROM public.tasks WHERE id = test.id('T6')) = 'Sixth, by Nora',
    'an approving reply on a changed or deleted item marks it stale: a changed task isn''t overwritten', test.state(p6) || ' ' || v);
  PERFORM test.ok(test.server_lines(p6) LIKE '%changed%'
                  AND (SELECT anw_state FROM public.chat_messages
                        WHERE id = (SELECT message_id FROM public.anw_proposals WHERE id = p6)) = 'stale',
    'an approving reply on a changed or deleted item marks it stale: the message says why', test.server_lines(p6));

  v := test.reply('N', p7, 'approve');
  PERFORM test.ok(test.state(p7) = 'stale' AND (SELECT status FROM public.tasks WHERE id = test.id('T7')) = 'todo',
    'an approving reply on a changed or deleted item marks it stale: a deleted task isn''t touched', test.state(p7) || ' ' || v);
  PERFORM test.ok(test.server_lines(p7) LIKE '%deleted%',
    'an approving reply on a changed or deleted item marks it stale: the message says it was deleted', test.server_lines(p7));
END $$;

-- ── Validator findings: what is applied is what the message shows ───────────
DO $$
DECLARE
  v text;
  p uuid;
BEGIN
  v := test.propose('tasks_op_update_with',
    jsonb_build_object('p_task_id', test.id('T5'), 'p_patch', jsonb_build_object('deleted_at', now())), 'x');
  PERFORM test.ok(v LIKE '22023 %', 'a proposal can''t delete or set bookkeeping fields', v);
  v := test.propose('tasks_op_create_with',
    jsonb_build_object('p_task', jsonb_build_object('title', 'x', 'bucket_id', test.id('SB')),
                       'p_with', jsonb_build_object('import_id', gen_random_uuid())), 'x');
  PERFORM test.ok(v LIKE '22023 %', 'a proposal carries no import or reminders', v);
  p := test.propose('tasks_op_update_with',
    jsonb_build_object('p_task_id', test.id('T4'), 'p_patch', jsonb_build_object('title', 'Fourth, renamed')), 'x')::uuid;
  v := test.as_user('M', format($q$SELECT (public.chat_op_edit(%L, 'priority: — → high')).id$q$,
    (SELECT message_id FROM public.anw_proposals WHERE id = p)));
  PERFORM test.ok(v LIKE '42501 %' AND (SELECT body_text FROM public.chat_messages
      WHERE id = (SELECT message_id FROM public.anw_proposals WHERE id = p)) LIKE '%Fourth, renamed%',
    'the D.I.''s person can''t rewrite a proposal''s message', v);
END $$;

-- ── ANW-10 (AC12, AC15): calendar create and move proposals apply on an approving reply ──
-- M's D.I. gets Pencil for Calendar and a key KC (Calendar: Edit, Chat: Edit).
-- E1 is M's event, E2 M's weekly repeat, E3 M's event to delete. Events are
-- their owner's (PERM-0): only M approves; N, who edits tasks, can't.
DO $$
DECLARE
  v text;
  p_create uuid;
  p_move uuid;
  p_occ uuid;
  p_del uuid;
  p_stale uuid;
  r public.anw_proposals;
  m public.chat_messages;
  e public.calendar_events;
  v_list jsonb;
  t0 timestamptz := date_trunc('hour', now()) + interval '2 days';
BEGIN
  v := test.as_user('M', format($q$SELECT public.anw_op_di_set_mandate(%L, '{"calendar": "pencil"}'::jsonb)$q$, test.di('M')));
  PERFORM test.ok(v LIKE 'ok %', 'calendar: M gives the D.I. Pencil for Calendar', v);
  v := test.value_as('M', format(
    $q$SELECT (public.workspace_api_keys_create(%L, 'KC', '{"calendar": "edit", "chat": "edit"}'::jsonb, NULL, %L)).id::text$q$,
    test.id('W'), test.di('M')));
  INSERT INTO test.ids VALUES ('KC', v::uuid);
  INSERT INTO public.calendar_events (id, workspace_id, owner_id, calendar_id, title, start_time, end_time, status, updated_at) VALUES
    (test.id('E1'), test.id('W'), test.id('M'), 'moduo', 'Design review', t0, t0 + interval '1 hour', 'confirmed', now() - interval '1 minute'),
    (test.id('E3'), test.id('W'), test.id('M'), 'moduo', 'Old sync', t0, t0 + interval '30 minutes', 'confirmed', now() - interval '1 minute');
  INSERT INTO public.calendar_events (id, workspace_id, owner_id, calendar_id, title, start_time, end_time, status,
                                      recurring, recurrence_rule, updated_at) VALUES
    (test.id('E2'), test.id('W'), test.id('M'), 'moduo', 'Weekly', t0, t0 + interval '1 hour', 'confirmed',
     true, 'FREQ=WEEKLY', now() - interval '1 minute');

  -- Create: a pending proposal, a message that @mentions M with the new event.
  v := test.key_val('KC', format($q$SELECT (public.anw_op_propose(%L, 'calendar_op_event_create', %L::jsonb, 'Prep time')) ->> 'id'$q$,
    test.id('W'), jsonb_build_object('p_title', 'Prep block', 'p_starts_at', t0 + interval '3 hours',
                                     'p_ends_at', t0 + interval '4 hours')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'calendar create and move proposals apply on an approving reply: the D.I. proposes a new event', v);
  p_create := v::uuid;
  SELECT * INTO r FROM public.anw_proposals WHERE id = p_create;
  SELECT * INTO m FROM public.chat_messages WHERE id = r.message_id;
  PERFORM test.ok(r.entity_type = 'event' AND r.entity_id IS NULL AND r.state = 'pending'
      AND m.anw_ref_type = 'proposal' AND m.body_text LIKE '%a new event on their calendar%'
      AND m.body_text NOT LIKE '%Prep block%' AND m.body_text NOT LIKE '%Prep time%'
      AND test.id('M') = ANY (m.mentioned_user_ids),
    'calendar: the create''s message @mentions M and keeps the event private (decision 14)', m.body);
  v := test.value_as('M', format('SELECT public.anw_proposal(%L, %L)::text', test.id('W'), p_create));
  PERFORM test.ok(CASE WHEN v LIKE '{%' THEN v::jsonb #>> '{args,p_title}' = 'Prep block' ELSE false END,
    'calendar: M reads the new event''s details through anw_proposal', v);
  v := test.value_as('N', format('SELECT public.anw_proposal(%L, %L)::text', test.id('W'), p_create));
  PERFORM test.ok(v LIKE '%That proposal isn''t there.%', 'calendar: another member can''t read the new event''s details', v);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE workspace_id = test.id('W') AND title = 'Prep block'),
    'calendar: nothing is created before the reply');

  -- Move: before → after for the times.
  v := test.key_val('KC', format($q$SELECT (public.anw_op_propose(%L, 'calendar_op_event_update', %L::jsonb, 'Clash')) ->> 'id'$q$,
    test.id('W'), jsonb_build_object('p_event_id', test.id('E1'), 'p_patch',
      jsonb_build_object('startsAt', t0 + interval '1 day', 'endsAt', t0 + interval '1 day 1 hour'))));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'calendar: the D.I. proposes a move', v);
  p_move := v::uuid;
  SELECT * INTO r FROM public.anw_proposals WHERE id = p_move;
  SELECT * INTO m FROM public.chat_messages WHERE id = r.message_id;
  PERFORM test.ok(r.entity_type = 'event' AND r.entity_id = test.id('E1')
      AND m.body_text LIKE '%a change to an event not everyone here can see%'
      AND m.body_text NOT LIKE '%Design review%' AND m.body_text NOT LIKE '%startsAt%'
      AND m.topic_type = 'event' AND m.topic_id = test.id('E1'),
    'calendar: the move''s message keeps the event private (decision 14)', m.body);
  v := test.value_as('M', format('SELECT public.anw_proposal(%L, %L)::text', test.id('W'), p_move));
  PERFORM test.ok(CASE WHEN v LIKE '{%' THEN (v::jsonb #> '{args,p_patch}') ? 'startsAt' AND (v::jsonb -> 'before') ? 'startsAt'
                       ELSE false END,
    'calendar: M reads the move''s before → after through anw_proposal', v);

  -- One occurrence of a repeat proposes the occurrence form.
  v := test.key_val('KC', format($q$SELECT (public.anw_op_propose(%L, 'calendar_op_event_occurrence_update', %L::jsonb, 'Just this week')) ->> 'id'$q$,
    test.id('W'), jsonb_build_object('p_series_id', test.id('E2'), 'p_original_start', t0 + interval '7 days',
      'p_patch', jsonb_build_object('startsAt', t0 + interval '7 days 2 hours', 'endsAt', t0 + interval '7 days 3 hours'))));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'calendar: the D.I. proposes moving one occurrence', v);
  p_occ := v::uuid;
  v := test.key_val('KC', format($q$SELECT (public.anw_op_propose(%L, 'calendar_op_event_delete', %L::jsonb, 'Not needed')) ->> 'id'$q$,
    test.id('W'), jsonb_build_object('p_event_id', test.id('E3'))));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'calendar: the D.I. proposes a delete', v);
  p_del := v::uuid;
  PERFORM test.ok((SELECT body_text FROM public.chat_messages
                    WHERE id = (SELECT message_id FROM public.anw_proposals WHERE id = p_del))
                  LIKE '%deleting an event not everyone here can see%',
    'calendar: a private delete still says it deletes');
  v := test.key_val('KC', format($q$SELECT (public.anw_op_propose(%L, 'calendar_op_event_update', %L::jsonb, 'x')) ->> 'id'$q$,
    test.id('W'), jsonb_build_object('p_event_id', test.id('E1'), 'p_patch', jsonb_build_object('allDay', 'x'))));
  PERFORM test.ok(v LIKE '22023 %', 'calendar: a flag that isn''t true or false is refused', v);

  -- AC15's read: M's calendar gets the pending create and moves, N's nothing.
  v_list := test.value_as('M', format('SELECT public.anw_calendar_proposals(%L)::text', test.id('W')))::jsonb;
  PERFORM test.ok(
    (SELECT count(*) FROM jsonb_array_elements(v_list) x WHERE x ->> 'id' IN (p_create::text, p_move::text, p_occ::text)) = 3
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_list) x WHERE x ->> 'id' = p_del::text)
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_list) x WHERE x ->> 'id' = p_move::text
                  AND (x ->> 'starts_at')::timestamptz = t0 + interval '1 day' AND x ->> 'event_id' = test.id('E1')::text
                  AND x ->> 'message_id' IS NOT NULL AND x ->> 'channel_id' = test.room()::text
                  AND x ->> 'title' = 'Design review')
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_list) x WHERE x ->> 'id' = p_create::text
                  AND x ->> 'title' = 'Prep block' AND x ->> 'kind' = 'create'
                  AND x ->> 'reason' = 'Prep time' AND x ->> 'op_name' = 'calendar_op_event_create'
                  AND x #>> '{args,p_title}' = 'Prep block'),
    'calendar: the person''s calendar reads the pending create and moves with their new times', v_list::text);
  v := test.value_as('N', format('SELECT jsonb_array_length(public.anw_calendar_proposals(%L))::text', test.id('W')));
  PERFORM test.ok(v = '0', 'calendar: another member''s calendar shows none of them', v);
  v := test.value_as('M', format($q$SELECT jsonb_array_length(public.anw_item_proposals(%L, 'event', %L))::text$q$, test.id('W'), test.id('E1')));
  PERFORM test.ok(v = '1', 'calendar: the event''s line finds its pending proposal', v);

  -- Only the event's person approves: N's "ok" is refused in the thread.
  v := test.reply('N', p_move, 'ok');
  PERFORM test.ok(test.state(p_move) = 'pending' AND test.server_lines(p_move) LIKE '%Only%',
    'calendar: someone else''s approving reply is refused', coalesce(test.server_lines(p_move), v));

  -- M approves each one: applied as M, recorded as proposed by the D.I.
  v := test.reply('M', p_create, 'ok');
  SELECT * INTO e FROM public.calendar_events WHERE workspace_id = test.id('W') AND title = 'Prep block' AND deleted_at IS NULL;
  PERFORM test.ok(test.state(p_create) = 'approved' AND e.owner_id = test.id('M')
      AND e.start_time = t0 + interval '3 hours'
      AND (SELECT result ->> 'event_id' FROM public.anw_proposals WHERE id = p_create) = e.id::text,
    'calendar: an approving reply creates the event', coalesce(test.server_lines(p_create), v));
  v := test.reply('M', p_move, 'approve');
  SELECT * INTO e FROM public.calendar_events WHERE id = test.id('E1');
  PERFORM test.ok(test.state(p_move) = 'approved' AND e.start_time = t0 + interval '1 day'
      AND (SELECT anw_state FROM public.chat_messages WHERE id = (SELECT message_id FROM public.anw_proposals WHERE id = p_move)) = 'approved',
    'calendar: an approving reply moves the event', coalesce(test.server_lines(p_move), v));
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.module_activity a
      WHERE a.entity_id = test.id('E1') AND a.op = 'calendar.event_update' AND a.actor_id = test.id('M')
        AND a.payload ->> 'proposal_id' = p_move::text),
    'calendar: the move is recorded as proposed by the D.I.');
  v := test.reply('M', p_occ, 'tak');
  PERFORM test.ok(test.state(p_occ) = 'approved' AND EXISTS (SELECT 1 FROM public.calendar_events
      WHERE series_id = test.id('E2') AND original_start = t0 + interval '7 days'
        AND start_time = t0 + interval '7 days 2 hours' AND deleted_at IS NULL),
    'calendar: an approving reply moves only that occurrence', coalesce(test.server_lines(p_occ), v));
  v := test.reply('M', p_del, 'yes');
  PERFORM test.ok(test.state(p_del) = 'approved'
      AND (SELECT deleted_at FROM public.calendar_events WHERE id = test.id('E3')) IS NOT NULL,
    'calendar: an approving reply deletes the event', coalesce(test.server_lines(p_del), v));
  v_list := test.value_as('M', format('SELECT public.anw_calendar_proposals(%L)::text', test.id('W')))::jsonb;
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_list) x
      WHERE x ->> 'id' IN (p_create::text, p_move::text, p_occ::text)),
    'calendar: a decided proposal leaves the calendar', v_list::text);

  -- An event changed after the proposal: the approving reply marks it stale.
  p_stale := (test.key_val('KC', format($q$SELECT (public.anw_op_propose(%L, 'calendar_op_event_update', %L::jsonb, 'Rename')) ->> 'id'$q$,
    test.id('W'), jsonb_build_object('p_event_id', test.id('E1'), 'p_patch', jsonb_build_object('title', 'Renamed')))))::uuid;
  UPDATE public.calendar_events SET title = 'Changed by hand', updated_at = clock_timestamp() WHERE id = test.id('E1');
  v := test.reply('M', p_stale, 'ok');
  PERFORM test.ok(test.state(p_stale) = 'stale'
      AND (SELECT title FROM public.calendar_events WHERE id = test.id('E1')) = 'Changed by hand',
    'calendar: an approving reply on a changed event marks it stale', coalesce(test.server_lines(p_stale), v));

  -- Someone else's event, a mirrored field or a Watch mandate: refused.
  v := test.key_val('KC', format($q$SELECT (public.anw_op_propose(%L, 'calendar_op_event_update', %L::jsonb, 'x')) ->> 'id'$q$,
    test.id('W'), jsonb_build_object('p_event_id', test.id('E1'), 'p_patch', jsonb_build_object('owner_id', test.id('N')))));
  PERFORM test.ok(v LIKE '22023 %', 'calendar: a proposal changes only an event''s own fields', v);
  v := test.as_user('M', format($q$SELECT public.anw_op_di_set_mandate(%L, '{"calendar": "watch"}'::jsonb)$q$, test.di('M')));
  v := test.key_val('KC', format($q$SELECT (public.anw_op_propose(%L, 'calendar_op_event_delete', %L::jsonb, 'x')) ->> 'id'$q$,
    test.id('W'), jsonb_build_object('p_event_id', test.id('E1'))));
  PERFORM test.ok(v LIKE '42501 %', 'calendar: a D.I. with Watch for Calendar can''t propose', v);
END $$;

-- ── Room gates: a D.I. proposes only where its person may post ─────────────
-- (anw-room-post-gates) the proposal's message goes through the same gates as
-- chat_op_agent_post: removal and an archived room.
DO $$
DECLARE
  v text;
  n_before integer;
  args jsonb := jsonb_build_object('p_task_id', test.id('T5'), 'p_patch', jsonb_build_object('title', 'Gated'));
  pfx constant text := 'room gates: ';
BEGIN
  SELECT count(*) INTO n_before FROM public.anw_proposals WHERE workspace_id = test.id('W');
  UPDATE public.chat_members SET left_at = now(), removed_at = now(), removed_by = test.id('O')
   WHERE channel_id = test.room() AND user_id = test.id('M');
  v := test.propose('tasks_op_update_with', args, 'x');
  PERFORM test.ok(v = '42501 You were removed from this conversation.',
    pfx || 'a D.I. whose person was removed from the D.I. channel can''t propose', v);
  UPDATE public.chat_members SET left_at = NULL, removed_at = NULL, removed_by = NULL
   WHERE channel_id = test.room() AND user_id = test.id('M');

  PERFORM set_config('session_replication_role', 'replica', true);
  UPDATE public.chat_channels SET archived_at = now() WHERE id = test.room();
  PERFORM set_config('session_replication_role', 'origin', true);
  v := test.propose('tasks_op_update_with', args, 'x');
  PERFORM test.ok(v LIKE 'P0002 %' OR v = '42501 This channel is archived.',
    pfx || 'an archived D.I. channel refuses a proposal', v);
  PERFORM set_config('session_replication_role', 'replica', true);
  UPDATE public.chat_channels SET archived_at = NULL WHERE id = test.room();
  PERFORM set_config('session_replication_role', 'origin', true);

  PERFORM test.ok((SELECT count(*) FROM public.anw_proposals WHERE workspace_id = test.id('W')) = n_before,
    pfx || 'a refused proposal stores nothing');
END $$;
