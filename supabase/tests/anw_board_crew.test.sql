-- CREW-7 (specs/anw-crew.md AC14): anw_board's "At work" rows carry each
-- agent's face, colour, its person's first name, and what it's doing: working
-- while it has a running run, and that run's latest progress phrase when the
-- caller can read the conversation the line is in.
--
-- Cast: O owns WK (Duo, ANW on). M (Mike Grochowski) has two agents, K and A;
-- X is a member with an empty name. The room is a public channel; HUSH is a
-- private one only M belongs to. Runs, lines and runner presence are written
-- straight in. A run counts only while it's live by anw__runner_expire's rule
-- (its computer seen in the last 2 minutes, inside its timeout), so a run left
-- "running" by a computer that went away reads idle. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['OK7', 'MK7', 'XK7']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('OK7');
UPDATE public.profiles SET display_name = 'Mike Grochowski' WHERE id = test.id('MK7');
UPDATE public.profiles SET display_name = '' WHERE id = test.id('XK7');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('WK'), test.id('OK7'), 'CREW-7');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('WK'), test.id('MK7'), 'admin'),
  (test.id('WK'), test.id('XK7'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('WK'), 'anw', 'anw_board_crew.test.sql')
ON CONFLICT DO NOTHING;

CREATE FUNCTION test.board7(p_who text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT CASE WHEN v LIKE '{%' THEN v::jsonb ELSE to_jsonb(v) END
    FROM (SELECT test.value_as(p_who, format($q$SELECT public.anw_board(%L)::text$q$, test.id('WK'))) AS v) s
$$;

-- One agent's row on the board, by id.
CREATE FUNCTION test.at_work(p_board jsonb, p_di uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT e FROM jsonb_array_elements(p_board -> 'dis') e WHERE e ->> 'id' = p_di::text
$$;

DO $$
DECLARE
  v text;
  j jsonb;
  r jsonb;
  dk uuid;
  da uuid;
  dx uuid;
  room uuid := gen_random_uuid();
  hush uuid := gen_random_uuid();
  root_room uuid := gen_random_uuid();
  root_hush uuid := gen_random_uuid();
  line_room uuid := gen_random_uuid();
  line_hush uuid := gen_random_uuid();
BEGIN
  v := test.as_user('MK7', format($q$SELECT public.anw_op_di_create(%L)$q$, test.id('WK')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a first agent', v);
  v := test.as_user('MK7', format($q$SELECT public.anw_op_di_create(%L)$q$, test.id('WK')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a second agent', v);
  v := test.as_user('XK7', format($q$SELECT public.anw_op_di_create(%L)$q$, test.id('WK')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: X has an agent', v);
  SELECT id INTO dk FROM public.delegated_identities
   WHERE workspace_id = test.id('WK') AND principal_id = test.id('MK7') ORDER BY created_at, id LIMIT 1;
  SELECT id INTO da FROM public.delegated_identities
   WHERE workspace_id = test.id('WK') AND principal_id = test.id('MK7') AND id <> dk;
  SELECT id INTO dx FROM public.delegated_identities
   WHERE workspace_id = test.id('WK') AND principal_id = test.id('XK7');
  UPDATE public.delegated_identities SET name = 'Kestrel7', face = 'f3', color = 'amber' WHERE id = dk;
  UPDATE public.delegated_identities SET name = 'Atlas7', face = 'f5', color = NULL WHERE id = da;

  -- Identity: face, colour and the person's first name.
  j := test.board7('XK7');
  r := test.at_work(j, dk);
  PERFORM test.ok(r ->> 'name' = 'Kestrel7' AND r ->> 'face' = 'f3' AND r ->> 'color' = 'amber',
    'an agent carries its name, face and colour', r::text);
  PERFORM test.ok(r ->> 'person' = 'Mike', 'an agent carries its person''s first name', r::text);
  r := test.at_work(j, da);
  PERFORM test.ok(r ->> 'face' = 'f5' AND r ? 'color' AND r -> 'color' = 'null'::jsonb,
    'no stored colour reads null (the client takes the person''s hue)', r::text);
  r := test.at_work(j, dx);
  PERFORM test.ok(r ? 'person' AND r -> 'person' = 'null'::jsonb,
    'a person with no name set reads null', r::text);

  -- Idle: no running run.
  r := test.at_work(j, dk);
  PERFORM test.ok((r ->> 'working')::boolean IS FALSE AND r -> 'activity' = 'null'::jsonb,
    'an agent with no running run is idle', r::text);

  -- Two conversations and a run in each, with its progress line.
  INSERT INTO public.chat_channels (id, workspace_id, kind, name, created_by, is_private) VALUES
    (room, test.id('WK'), 'channel', 'crew7-room', test.id('OK7'), false),
    (hush, test.id('WK'), 'channel', 'crew7-hush', test.id('MK7'), true);
  INSERT INTO public.chat_members (workspace_id, channel_id, user_id) VALUES (test.id('WK'), hush, test.id('MK7'))
  ON CONFLICT DO NOTHING;
  INSERT INTO public.chat_messages (id, workspace_id, channel_id, author_id, body) VALUES
    (root_room, test.id('WK'), room, test.id('MK7'), 'Kestrel7, draft the launch note'),
    (root_hush, test.id('WK'), hush, test.id('MK7'), 'Atlas7, look at the salaries');
  INSERT INTO public.chat_messages (id, workspace_id, channel_id, parent_id, author_id, di_id, body) VALUES
    (line_room, test.id('WK'), room, root_room, test.id('MK7'), dk, 'Reading NT-34 · Writing the second draft'),
    (line_hush, test.id('WK'), hush, root_hush, test.id('MK7'), da, 'Reading the salary sheet');
  INSERT INTO public.anw_runs (workspace_id, di_id, thread_root_id, runner_device, progress_message_id, state) VALUES
    (test.id('WK'), dk, root_room, 'crew7-mac', line_room, 'running'),
    (test.id('WK'), da, root_hush, 'crew7-mac', line_hush, 'running');
  INSERT INTO public.anw_runner_presence (di_id, device, last_seen_at) VALUES
    (dk, 'crew7-mac', now()),
    (da, 'crew7-mac', now());

  j := test.board7('XK7');
  r := test.at_work(j, dk);
  PERFORM test.ok((r ->> 'working')::boolean AND r ->> 'activity' = 'Writing the second draft',
    'a running agent is working, on its line''s latest phrase', r::text);
  r := test.at_work(j, da);
  PERFORM test.ok((r ->> 'working')::boolean AND r -> 'activity' = 'null'::jsonb,
    'a line in a conversation the caller can''t read shows no words, only working', r::text);
  PERFORM test.ok(position('salar' IN j::text) = 0, 'nothing of the private line reaches X', j::text);

  j := test.board7('MK7');
  r := test.at_work(j, da);
  PERFORM test.ok(r ->> 'activity' = 'Reading the salary sheet',
    'a member of that conversation reads the line', r::text);

  -- A deleted line shows no words.
  UPDATE public.chat_messages SET deleted_at = now() WHERE id = line_room;
  r := test.at_work(test.board7('XK7'), dk);
  PERFORM test.ok((r ->> 'working')::boolean AND r -> 'activity' = 'null'::jsonb,
    'a deleted line shows no words', r::text);
  UPDATE public.chat_messages SET deleted_at = NULL WHERE id = line_room;

  -- A run whose computer stopped answering (no presence for 2 minutes) isn't work.
  UPDATE public.anw_runner_presence SET last_seen_at = now() - interval '3 minutes'
   WHERE di_id = dk AND device = 'crew7-mac';
  r := test.at_work(test.board7('XK7'), dk);
  PERFORM test.ok((r ->> 'working')::boolean IS FALSE AND r -> 'activity' = 'null'::jsonb,
    'a run whose computer went quiet leaves the agent idle', r::text);
  -- Presence on another computer doesn't keep this run alive.
  UPDATE public.anw_runner_presence SET device = 'crew7-laptop', last_seen_at = now()
   WHERE di_id = dk AND device = 'crew7-mac';
  r := test.at_work(test.board7('XK7'), dk);
  PERFORM test.ok((r ->> 'working')::boolean IS FALSE,
    'presence on another computer doesn''t keep the run alive', r::text);
  UPDATE public.anw_runner_presence SET device = 'crew7-mac' WHERE di_id = dk AND device = 'crew7-laptop';
  -- A run past its timeout (20 minutes by default, plus 5) isn't work either.
  UPDATE public.anw_runs SET started_at = now() - interval '26 minutes' WHERE di_id = dk;
  r := test.at_work(test.board7('XK7'), dk);
  PERFORM test.ok((r ->> 'working')::boolean IS FALSE,
    'a run past its timeout leaves the agent idle', r::text);
  UPDATE public.anw_runs SET started_at = now() WHERE di_id = dk;
  r := test.at_work(test.board7('XK7'), dk);
  PERFORM test.ok((r ->> 'working')::boolean AND r ->> 'activity' = 'Writing the second draft',
    'back on its computer, inside its timeout: working again', r::text);

  -- A finished run: idle again.
  UPDATE public.anw_runs SET state = 'done', ended_at = now() WHERE di_id = dk;
  r := test.at_work(test.board7('XK7'), dk);
  PERFORM test.ok((r ->> 'working')::boolean IS FALSE AND r -> 'activity' = 'null'::jsonb,
    'a finished run leaves the agent idle', r::text);
END;
$$;

SELECT test.ok(has_function_privilege('authenticated', 'public.anw_board(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.anw_board(uuid)', 'EXECUTE'),
  'anw_board keeps its grants');
