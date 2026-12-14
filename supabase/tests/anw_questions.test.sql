-- ANW-11 (specs/anw-v1.md decisions 12–14; AC16, AC17): a D.I.'s questions.
--
-- Cast: O owns W (Duo, chat on, ANW on). M and N are admins with D.I.s and
-- bound keys KM and KN; X is a member. SB is a shared project, PB M's private
-- one. T1 (SB) is assigned to N, T2 (PB) only M sees. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N', 'X']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Nora Ng' WHERE id = test.id('N');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'ANW on');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'admin'),
  (test.id('W'), test.id('X'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_questions.test.sql')
ON CONFLICT DO NOTHING;
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001'),
  (test.id('PB'), test.id('W'), test.id('M'), 'Mine', false, '0002');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'bucket', test.id('SB'), 'workspace', NULL, 'edit', test.id('O'))
ON CONFLICT DO NOTHING;
DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id = test.id('PB') AND subject_type = 'workspace';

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
    $q$SELECT (public.workspace_api_keys_create(%L, %L, '{"tasks": "edit", "chat": "edit"}'::jsonb, NULL, %L)).id::text$q$,
    test.id('W'), p_name, p_di));
  IF v ~ '^[0-9a-f-]{36}$' THEN
    INSERT INTO test.ids VALUES (p_name, v::uuid) ON CONFLICT (name) DO UPDATE SET id = EXCLUDED.id;
    RETURN 'ok';
  END IF;
  RETURN v;
END;
$$;

-- A D.I. asks through its key: the question's id, or the error.
CREATE FUNCTION test.ask(p_key text, p_question text, p_to uuid DEFAULT NULL, p_options jsonb DEFAULT NULL,
                         p_default integer DEFAULT NULL, p_due timestamptz DEFAULT NULL,
                         p_type text DEFAULT NULL, p_id uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT test.key_val(p_key, format(
    $q$SELECT public.anw_op_ask(%L, %L, %L, %L, %L, %L, %L, %L) ->> 'id'$q$,
    test.id('W'), p_question, p_to, p_options, p_default, p_due, p_type, p_id))
$$;

-- A person's reply in the question's thread: the reply's id, or the error.
CREATE FUNCTION test.reply(p_who text, p_question uuid, p_body text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT (public.chat_op_send(gen_random_uuid(), %L, %L, %L)).id::text$q$,
    (SELECT channel_id FROM public.chat_messages WHERE id = (SELECT message_id FROM public.anw_questions WHERE id = p_question)),
    p_body,
    (SELECT message_id FROM public.anw_questions WHERE id = p_question)))
$$;

CREATE FUNCTION test.q(p_id uuid) RETURNS public.anw_questions LANGUAGE sql STABLE AS $$
  SELECT * FROM public.anw_questions WHERE id = p_id
$$;

CREATE FUNCTION test.room() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.chat_channels WHERE workspace_id = test.id('W') AND anw_room
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('M', format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act", "tasks": "act"}'::jsonb)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I.', v);
  v := test.as_user('N', format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act", "tasks": "act"}'::jsonb)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: N has a D.I.', v);
  PERFORM test.ok(test.make_key('M', 'KM', test.di('M')) = 'ok', 'setup: M''s D.I. key');
  PERFORM test.ok(test.make_key('N', 'KN', test.di('N')) = 'ok', 'setup: N''s D.I. key');
  v := test.as_user('M', format('SELECT public.chat_op_bootstrap(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W', v);
  PERFORM public.anw__enable_workspace(test.id('W'));
  PERFORM test.ok(test.room() IS NOT NULL, 'setup: the D.I. channel exists');
  INSERT INTO public.tasks (id, workspace_id, owner_id, bucket_id, title, assignee_id) VALUES
    (test.id('T1'), test.id('W'), test.id('O'), test.id('SB'), 'Assigned to N', test.id('N')),
    (test.id('T2'), test.id('W'), test.id('M'), test.id('PB'), 'Private to M', NULL);
END $$;

-- ── AC16: ask a member, the first reply answers, numbers and labels pick options ──
DO $$
DECLARE
  v text;
  q public.anw_questions;
  m public.chat_messages;
  pfx constant text := 'ask a member, the first reply answers, numbers and labels pick options: ';
BEGIN
  -- M's D.I. asks N about T1, with two options.
  v := test.ask('KM', 'Which day suits the review?', test.id('N'), '["Friday", "Monday"]'::jsonb,
                NULL, NULL, 'task', test.id('T1'));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', pfx || 'a D.I. asks a member about an item', v);
  INSERT INTO test.ids VALUES ('Q1', v::uuid);
  q := test.q(test.ref('Q1'));
  SELECT * INTO m FROM public.chat_messages WHERE id = q.message_id;
  PERFORM test.ok(q.state = 'open' AND q.di_id = test.di('M') AND q.asked_by = test.id('M')
                  AND q.addressed_to = test.id('N') AND q.options = '["Friday", "Monday"]'::jsonb,
    pfx || 'the question is stored open, from M''s D.I., to N', q.state);
  PERFORM test.ok(m.channel_id = test.room() AND m.anw_ref_type = 'question' AND m.anw_ref_id = q.id
                  AND m.di_id = test.di('M') AND m.di_act = 'ask' AND m.topic_id = test.id('T1')
                  AND test.id('N') = ANY (m.mentioned_user_ids),
    pfx || 'its message is in the D.I. channel, by the D.I., @mentioning N, marked as the question',
    format('%s %s %s', m.anw_ref_type, m.di_act, m.mentioned_user_ids));
  PERFORM test.ok(m.body LIKE '%1. Friday%' AND m.body LIKE '%2. Monday%',
    pfx || 'the message lists the numbered options', m.body);
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.notice_deliveries d
                           WHERE d.user_id = test.id('N') AND d.message_id = m.id),
    pfx || 'N is notified (chat''s mention notice)');

  -- Someone else's reply doesn't answer.
  v := test.reply('X', q.id, '1');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', pfx || 'X replies in the thread', v);
  PERFORM test.ok((test.q(q.id)).state = 'open', pfx || 'only the asked person''s reply answers');

  -- A D.I.'s reply doesn't answer either (N's own D.I.).
  v := test.key_val('KN', format($q$SELECT (public.chat_op_agent_post(%L, NULL, 'Friday', %L, 'answer')).id::text$q$,
                                 test.id('W'), q.message_id));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', pfx || 'N''s D.I. replies in the thread', v);
  PERFORM test.ok((test.q(q.id)).state = 'open', pfx || 'a D.I.''s reply never answers');

  -- N's first reply, a number, picks that option.
  v := test.reply('N', q.id, '2');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', pfx || 'N replies "2"', v);
  q := test.q(q.id);
  PERFORM test.ok(q.state = 'answered' AND q.answer_option = 2 AND q.answer = 'Monday'
                  AND q.answered_by = test.id('N') AND q.answered_at IS NOT NULL,
    pfx || 'a number picks that option', format('%s %s %s', q.state, q.answer_option, q.answer));
  PERFORM test.ok((SELECT updated_at FROM public.chat_messages WHERE id = q.message_id) > m.updated_at,
    pfx || 'the question''s message is touched, so readers see the answer');

  -- A later reply is an ordinary thread message.
  v := test.reply('N', q.id, 'Friday');
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$' AND (test.q(q.id)).answer = 'Monday',
    pfx || 'the first reply wins; later ones change nothing', (test.q(q.id)).answer);

  -- Its person, by default, with no item; a label picks (case and full stop ignored).
  v := test.ask('KM', 'Ship tonight?', NULL, '["Yes", "No"]'::jsonb);
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', pfx || 'a D.I. asks its own person, about no item', v);
  INSERT INTO test.ids VALUES ('Q2', v::uuid);
  q := test.q(test.ref('Q2'));
  PERFORM test.ok(q.addressed_to = test.id('M') AND q.entity_id IS NULL
                  AND (SELECT di_act IS NULL AND topic_id IS NULL FROM public.chat_messages WHERE id = q.message_id),
    pfx || 'it''s addressed to its person, about nothing');
  v := test.reply('M', q.id, 'no.');
  q := test.q(q.id);
  PERFORM test.ok(q.state = 'answered' AND q.answer_option = 2 AND q.answer = 'No',
    pfx || 'an option''s label picks it', format('%s %s %s', q.state, q.answer_option, q.answer));

  -- A reply that matches no option is a free-text answer.
  v := test.ask('KM', 'Which room?', test.id('X'), '["Blue", "Green"]'::jsonb);
  INSERT INTO test.ids VALUES ('Q3', v::uuid);
  v := test.reply('X', test.ref('Q3'), 'The big one upstairs');
  q := test.q(test.ref('Q3'));
  PERFORM test.ok(q.state = 'answered' AND q.answer_option IS NULL AND q.answer = 'The big one upstairs',
    pfx || 'a reply matching no option is free text', format('%s %s %s', q.state, q.answer_option, q.answer));

  -- No options: the reply is the answer; "3" stays text.
  v := test.ask('KM', 'How many guests?', test.id('X'));
  INSERT INTO test.ids VALUES ('Q4', v::uuid);
  v := test.reply('X', test.ref('Q4'), '3');
  q := test.q(test.ref('Q4'));
  PERFORM test.ok(q.state = 'answered' AND q.answer_option IS NULL AND q.answer = '3',
    pfx || 'without options a reply is free text', format('%s %s %s', q.state, q.answer_option, q.answer));

  -- The D.I. reads the answer through its key.
  v := test.key_val('KM', format($q$SELECT public.anw_question(%L, %L)::text$q$, test.id('W'), test.ref('Q1')));
  PERFORM test.ok(v::jsonb @> '{"state": "answered", "answer": "Monday", "answer_option": 2}'::jsonb
                  AND v::jsonb ->> 'answered_by' = test.id('N')::text,
    pfx || 'the D.I. reads the answer (anw_question)', v);
  v := test.key_val('KN', format($q$SELECT public.anw_question(%L, %L)::text$q$, test.id('W'), test.ref('Q2')));
  PERFORM test.ok(v LIKE 'P0002 %', pfx || 'another D.I. doesn''t read a question that isn''t its person''s', v);

  -- Refusals.
  v := test.ask('KM', 'Pick', NULL, '["a", "b", "c", "d", "e"]'::jsonb);
  PERFORM test.ok(v LIKE '22023 %', pfx || 'more than 4 options is refused', v);
  v := test.ask('KM', 'Pick', NULL, '["a"]'::jsonb);
  PERFORM test.ok(v LIKE '22023 %', pfx || 'one option is refused', v);
  v := test.ask('KM', 'Pick', NULL, '["a", "A"]'::jsonb);
  PERFORM test.ok(v LIKE '22023 %', pfx || 'equal options are refused', v);
  v := test.ask('KM', 'Pick', NULL, '["a", "b"]'::jsonb, 3);
  PERFORM test.ok(v LIKE '22023 %', pfx || 'a default outside the options is refused', v);
  v := test.ask('KM', '   ');
  PERFORM test.ok(v LIKE '22023 %', pfx || 'an empty question is refused', v);
  v := test.ask('KM', 'Who?', test.id('O'), NULL, NULL, now() - interval '1 minute');
  PERFORM test.ok(v LIKE '22023 %', pfx || 'a due time in the past is refused', v);
  v := test.ask('KN', 'About M''s task?', test.id('M'), NULL, NULL, NULL, 'task', test.id('T2'));
  PERFORM test.ok(v = 'P0002 That item isn''t there.', pfx || 'never about an item its person can''t see', v);
  v := test.ask('KM', 'About my task?', test.id('N'), NULL, NULL, NULL, 'task', test.id('T2'));
  PERFORM test.ok(v LIKE '22023 They can''t see that item%', pfx || 'never asks someone about an item they can''t see', v);
  v := test.ask('KM', 'Outsider?', gen_random_uuid());
  PERFORM test.ok(v LIKE '22023 %', pfx || 'only a member is asked', v);
  v := test.value_as('M', format($q$SELECT public.anw_op_ask(%L, 'By hand?')::text$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ERROR %', pfx || 'a person can''t call anw_op_ask', v);

  -- Nobody marks a message as a question by hand.
  v := test.as_op('M', format($q$UPDATE public.chat_messages SET anw_ref_type = NULL, anw_ref_id = NULL WHERE id = %L$q$,
                              (test.q(test.ref('Q2'))).message_id));
  PERFORM test.ok(v LIKE '42501 %', pfx || 'the question mark can''t be changed by hand', v);

  -- Readers: a question about an item only for those who see it.
  v := test.ask('KM', 'Keep this private?', NULL, NULL, NULL, NULL, 'task', test.id('T2'));
  INSERT INTO test.ids VALUES ('Q5', v::uuid);
  PERFORM test.ok(test.value_as('M', format('SELECT count(*)::text FROM public.anw_questions WHERE id = %L', test.ref('Q5'))) = '1'
                  AND test.value_as('N', format('SELECT count(*)::text FROM public.anw_questions WHERE id = %L', test.ref('Q5'))) = '0'
                  AND test.value_as('N', format('SELECT count(*)::text FROM public.anw_questions WHERE id = %L', test.ref('Q1'))) = '1',
    pfx || 'a question about an item reads only for those who see the item');
  -- Not everyone in the D.I. channel sees T2: the message names neither the
  -- item nor the question; those who see it read the question row (the card).
  SELECT * INTO m FROM public.chat_messages WHERE id = (test.q(test.ref('Q5'))).message_id;
  PERFORM test.ok(m.body NOT LIKE '%Keep this private%' AND m.body LIKE '%asked%about an item%'
                  AND m.anw_ref_type = 'question' AND test.id('M') = ANY (m.mentioned_user_ids),
    pfx || 'a question about an item not everyone sees leaves its text out of the message', m.body);
  PERFORM test.ok(test.value_as('N', format('SELECT count(*)::text FROM public.chat_messages WHERE id = %L AND body NOT LIKE %L',
                                            m.id, '%Keep this private%')) = '1',
    pfx || 'N reads the message, without the question');
  v := test.key_val('KM', format($q$SELECT public.anw_question(%L, %L) ->> 'question'$q$, test.id('W'), test.ref('Q5')));
  PERFORM test.ok(v = 'Keep this private?', pfx || 'the D.I. reads the full question from its row', v);
  -- Everyone sees T1: Q1's message carries the question.
  PERFORM test.ok((SELECT body LIKE '%Which day suits the review?%' FROM public.chat_messages
                    WHERE id = (test.q(test.ref('Q1'))).message_id),
    pfx || 'a question about an item everyone sees is in its message');
  PERFORM test.ok(NOT has_table_privilege('authenticated', 'public.anw_questions', 'INSERT')
                  AND NOT has_table_privilege('authenticated', 'public.anw_questions', 'UPDATE')
                  AND NOT has_table_privilege('anon', 'public.anw_questions', 'SELECT')
                  AND has_table_privilege('authenticated', 'public.anw_questions', 'SELECT'),
    pfx || 'people only read questions');
  PERFORM test.ok(NOT has_function_privilege('authenticated', 'public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid)', 'EXECUTE')
                  AND NOT has_function_privilege('anon', 'public.anw__questions_due(timestamptz, integer)', 'EXECUTE')
                  AND NOT has_function_privilege('authenticated', 'public.anw__questions_due(timestamptz, integer)', 'EXECUTE'),
    pfx || 'asking and the reaper are server-only');
END $$;

-- ── AC17: past due takes the default or expires ────────────────────────────
DO $$
DECLARE
  v text;
  n integer;
  q public.anw_questions;
  before_at timestamptz;
  pfx constant text := 'past due takes the default or expires: ';
BEGIN
  v := test.ask('KM', 'Lunch?', test.id('N'), '["Pizza", "Sushi"]'::jsonb, 2, now() + interval '1 hour');
  INSERT INTO test.ids VALUES ('D1', v::uuid);
  v := test.ask('KM', 'Any blockers?', test.id('N'), NULL, NULL, now() + interval '1 hour');
  INSERT INTO test.ids VALUES ('D2', v::uuid);
  v := test.ask('KM', 'Later?', test.id('N'), NULL, NULL, now() + interval '5 hours');
  INSERT INTO test.ids VALUES ('D3', v::uuid);
  v := test.ask('KM', 'Answered in time?', test.id('N'), '["Yes", "No"]'::jsonb, 2, now() + interval '1 hour');
  INSERT INTO test.ids VALUES ('D4', v::uuid);
  PERFORM test.reply('N', test.ref('D4'), 'yes');
  PERFORM test.ok((SELECT count(*) FROM public.anw_questions
                    WHERE id IN (test.ref('D1'), test.ref('D2'), test.ref('D3'), test.ref('D4'))) = 4,
    pfx || 'setup: four questions with due times');
  before_at := (SELECT updated_at FROM public.chat_messages WHERE id = (test.q(test.ref('D1'))).message_id);

  -- Only this test's rows are due: the others on the shared stack stay out of reach.
  UPDATE public.anw_questions SET due_at = NULL
   WHERE workspace_id <> test.id('W') AND state = 'open' AND due_at IS NOT NULL;
  n := public.anw__questions_due(now() + interval '2 hours', 500);
  q := test.q(test.ref('D1'));
  PERFORM test.ok(q.state = 'defaulted' AND q.answer_option = 2 AND q.answer = 'Sushi'
                  AND q.answered_by IS NULL AND q.answered_at IS NOT NULL,
    pfx || 'a due question with a default takes it', format('%s %s %s', q.state, q.answer_option, q.answer));
  PERFORM test.ok((SELECT updated_at FROM public.chat_messages WHERE id = q.message_id) > before_at,
    pfx || 'its message is touched, so the card shows which');
  q := test.q(test.ref('D2'));
  PERFORM test.ok(q.state = 'expired' AND q.answer IS NULL AND q.answer_option IS NULL,
    pfx || 'a due question without a default expires', q.state);
  PERFORM test.ok((test.q(test.ref('D3'))).state = 'open', pfx || 'a question not yet due stays open');
  PERFORM test.ok((test.q(test.ref('D4'))).state = 'answered' AND (test.q(test.ref('D4'))).answer = 'Yes',
    pfx || 'an answered question stays answered');

  -- A reply after it closed doesn't answer.
  PERFORM test.reply('N', test.ref('D2'), 'none');
  PERFORM test.ok((test.q(test.ref('D2'))).state = 'expired', pfx || 'a reply after expiry changes nothing');

  -- The D.I. can tell which.
  v := test.key_val('KM', format($q$SELECT public.anw_question(%L, %L) ->> 'state'$q$, test.id('W'), test.ref('D1')))
       || ' ' || test.key_val('KM', format($q$SELECT public.anw_question(%L, %L) ->> 'state'$q$, test.id('W'), test.ref('D2')));
  PERFORM test.ok(v = 'defaulted expired', pfx || 'the D.I. reads defaulted and expired', v);

  -- The jobs dispatcher (DP-4) runs the reaper every 5 minutes.
  PERFORM test.ok(EXISTS (SELECT 1 FROM private.job_steps WHERE name = 'anw-questions-due'
                           AND period_min = 5 AND sql LIKE '%anw__questions_due%'),
    pfx || 'the reaper is scheduled every 5 minutes');
END $$;

-- ── The reaper and a reply take locks in one order ─────────────────────────
DO $$
DECLARE
  v_due text := (SELECT prosrc FROM pg_proc WHERE oid = 'public.anw__questions_due(timestamptz, integer)'::regprocedure);
  v_reply text := (SELECT prosrc FROM pg_proc WHERE oid = 'private.anw__question_reply()'::regprocedure);
  pfx constant text := 'no deadlock between the reaper and a reply: ';
BEGIN
  -- Two sessions can't run here: hold the order in the bodies.
  PERFORM test.ok(v_due ~ 'chat_messages m WHERE m\.id = v_c\.message_id FOR UPDATE SKIP LOCKED.*anw_questions q\s+WHERE q\.id = v_c\.id[^;]*FOR UPDATE SKIP LOCKED',
    pfx || 'the reaper locks the message, then the question, skipping locked rows');
  PERFORM test.ok(v_due ~ 'LIMIT greatest\(coalesce\(p_limit, 500\), 1\)\s+LOOP',
    pfx || 'the candidate scan itself locks nothing');
  PERFORM test.ok(position('FROM public.chat_messages r WHERE r.id = NEW.parent_id FOR UPDATE' IN v_reply) > 0
                  AND position('FROM public.chat_messages r WHERE r.id = NEW.parent_id FOR UPDATE' IN v_reply)
                      < position('FROM public.anw_questions' IN v_reply),
    pfx || 'a reply locks the message, then the question');
END $$;

-- ── A key reads a question only with Chat: View (security, anw-question-scope) ──
-- M's keys without a D.I.: KQ0 has no Chat scope, KQC only Chat: View, KQT
-- Chat: View and Tasks: View.
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by) VALUES
  (test.id('KQ0'), test.id('W'), 'KQ0', 'mdo_kq0', md5('db-test-key-anw-q0'), '{"tasks": "edit"}'::jsonb, test.id('M')),
  (test.id('KQC'), test.id('W'), 'KQC', 'mdo_kqc', md5('db-test-key-anw-qc'), '{"chat": "view"}'::jsonb, test.id('M')),
  (test.id('KQT'), test.id('W'), 'KQT', 'mdo_kqt', md5('db-test-key-anw-qt'), '{"chat": "view", "tasks": "view"}'::jsonb, test.id('M'));
INSERT INTO test.ids SELECT n, test.id(n) FROM unnest(ARRAY['KQ0', 'KQC', 'KQT']) AS n;

DO $$
DECLARE
  v text;
  pfx constant text := 'a key reads a question only with Chat: View: ';
  about constant text := $q$SELECT coalesce(x ->> 'entity_type', '-') || '|' || coalesce(x ->> 'entity_id', '-') || '|'
                                   || coalesce(x ->> 'entity_title', '-') || '|' || (x ->> 'question')
                              FROM public.anw_question(%L, %L) AS x$q$;
BEGIN
  v := test.as_key('KQ0', format('SELECT public.anw_question(%L, %L)', test.id('W'), test.ref('Q1')));
  PERFORM test.ok(v LIKE '42501%Chat: View%', pfx || 'a key without Chat: View is refused', v);
  v := test.as_key('KQ0', format('SELECT public.anw_question(%L, %L)', test.id('W'), test.ref('Q2')));
  PERFORM test.ok(v LIKE '42501%Chat: View%', pfx || 'also for a question about no item', v);
  v := test.as_key('KQC', format('SELECT public.anw_question(%L, %L)', test.id('W'), test.ref('Q1')));
  PERFORM test.ok(v = 'ok 1', pfx || 'a key with Chat: View reads it', v);
  v := test.key_val('KQC', format(about, test.id('W'), test.ref('Q1')));
  PERFORM test.ok(v = '-|-|-|Which day suits the review?', pfx || 'without Tasks: View it reads the question without its item', v);
  v := test.key_val('KQT', format(about, test.id('W'), test.ref('Q1')));
  PERFORM test.ok(v = 'task|' || test.id('T1') || '|Assigned to N|Which day suits the review?',
    pfx || 'with Tasks: View it reads the item and its title', v);
  v := test.value_as('M', format(about, test.id('W'), test.ref('Q1')));
  PERFORM test.ok(v = 'task|' || test.id('T1') || '|Assigned to N|Which day suits the review?',
    pfx || 'a signed-in person reads the item and its title', v);
END $$;

-- ── The switch: every ANW-11 function refuses while ANW is off ─────────────
DO $$
DECLARE
  v text;
  pfx constant text := 'the switch: ';
BEGIN
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw';
  v := test.ask('KM', 'Still there?');
  PERFORM test.ok(v = '42501 Not available in this workspace.', pfx || 'anw_op_ask refuses while ANW is off', v);
  v := test.key_val('KM', format($q$SELECT public.anw_question(%L, %L)::text$q$, test.id('W'), test.ref('Q1')));
  PERFORM test.ok(v = '42501 Not available in this workspace.', pfx || 'anw_question refuses a member while ANW is off', v);
  INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES (test.id('W'), 'anw', 'anw_questions.test.sql');
  -- A non-member learns nothing about the switch.
  PERFORM test.person('Z');
  v := test.value_as('Z', format($q$SELECT public.anw_question(%L, %L)::text$q$, test.id('W'), test.ref('Q1')));
  PERFORM test.ok(v LIKE '%Not a member of this workspace.%', pfx || 'a non-member is told only that', v);
END $$;

-- ── Room gates: a D.I. asks only where its person may post ─────────────────
-- (anw-room-post-gates) anw_op_ask ran chat__key_actor and the post cap only,
-- not chat_op_agent_post's channel gates: removal and an archived room.
DO $$
DECLARE
  v text;
  n_before integer;
  pfx constant text := 'room gates: ';
BEGIN
  SELECT count(*) INTO n_before FROM public.anw_questions WHERE workspace_id = test.id('W');
  -- A manager removed M from the D.I. channel: M's D.I. can't ask there.
  UPDATE public.chat_members SET left_at = now(), removed_at = now(), removed_by = test.id('O')
   WHERE channel_id = test.room() AND user_id = test.id('M');
  v := test.ask('KM', 'Still asking after removal?', test.id('N'));
  PERFORM test.ok(v = '42501 You were removed from this conversation.',
    pfx || 'a D.I. whose person was removed from the D.I. channel can''t ask', v);
  UPDATE public.chat_members SET left_at = NULL, removed_at = NULL, removed_by = NULL
   WHERE channel_id = test.room() AND user_id = test.id('M');

  -- An archived D.I. channel (from before its guard) takes no questions.
  PERFORM set_config('session_replication_role', 'replica', true);
  UPDATE public.chat_channels SET archived_at = now() WHERE id = test.room();
  PERFORM set_config('session_replication_role', 'origin', true);
  v := test.ask('KM', 'Asking in an archived room?', test.id('N'));
  PERFORM test.ok(v = '42501 This channel is archived.', pfx || 'an archived D.I. channel refuses a question', v);
  PERFORM set_config('session_replication_role', 'replica', true);
  UPDATE public.chat_channels SET archived_at = NULL WHERE id = test.room();
  PERFORM set_config('session_replication_role', 'origin', true);

  PERFORM test.ok((SELECT count(*) FROM public.anw_questions WHERE workspace_id = test.id('W')) = n_before,
    pfx || 'a refused question stores nothing');
  PERFORM test.ok(NOT has_function_privilege('authenticated', 'public.chat__agent_post_gate(uuid, uuid, boolean)', 'EXECUTE')
                  AND NOT has_function_privilege('anon', 'public.chat__agent_post_gate(uuid, uuid, boolean)', 'EXECUTE')
                  AND has_function_privilege('service_role', 'public.chat__agent_post_gate(uuid, uuid, boolean)', 'EXECUTE'),
    pfx || 'the gate helper is the server''s alone');
END $$;
