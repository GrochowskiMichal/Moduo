-- ANW-16 (specs/anw-v1.md decisions 22–24; AC23): the desktop runner's ops.
--
-- Cast: O owns W (Duo, chat on, ANW on). M and N are admins with a D.I. each.
-- Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Maciej Mazur' WHERE id = test.id('M');
UPDATE public.profiles SET display_name = 'Nora Ng' WHERE id = test.id('N');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'ANW on');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'admin')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_runner.test.sql')
ON CONFLICT DO NOTHING;

CREATE FUNCTION test.di(p_who text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.delegated_identities
   WHERE workspace_id = test.id('W') AND principal_id = test.id(p_who) AND state <> 'revoked'
$$;
CREATE FUNCTION test.room() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.chat_channels WHERE workspace_id = test.id('W') AND anw_room
$$;
CREATE FUNCTION test.say(p_who text, p_body text, p_parent uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT (public.chat_op_send(gen_random_uuid(), %L, %L, %L)).id::text$q$,
    test.room(), p_body, p_parent))
$$;
CREATE FUNCTION test.claim(p_who text, p_device text DEFAULT 'Mac') RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format('SELECT public.anw_op_wake_claim(%L, %L)::text', test.di('M'), p_device))
$$;
-- The thread's replies, oldest first, as "label: body".
CREATE FUNCTION test.replies(p_root uuid) RETURNS text[] LANGUAGE sql AS $$
  SELECT coalesce(array_agg(author_label || ': ' || body ORDER BY created_at, id), '{}')
    FROM public.chat_messages WHERE parent_id = p_root AND deleted_at IS NULL
$$;

DO $$
DECLARE
  v text;
  w text;
BEGIN
  FOREACH w IN ARRAY ARRAY['M', 'N'] LOOP
    v := test.as_user(w, format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act"}'::jsonb)$q$, test.id('W')));
    PERFORM test.ok(v LIKE 'ok %', 'setup: ' || w || ' has a D.I.', v);
  END LOOP;
  v := test.as_user('M', format('SELECT public.chat_op_bootstrap(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: chat starts in W', v);
  PERFORM public.anw__enable_workspace(test.id('W'));
  PERFORM test.ok(test.room() IS NOT NULL, 'setup: the D.I. channel exists');
END $$;

-- ── a wake claims once, starts or resumes, streams progress ────────────────
DO $$
DECLARE
  r1 uuid;
  c jsonb;
  c2 text;
  run1 uuid;
  v text;
BEGIN
  r1 := test.say('M', 'Hey moduo://di/' || test.di('M') || ' look at this')::uuid;
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.anw_wakes WHERE thread_root_id = r1 AND claimed_at IS NULL),
    'setup: the mention waits as a wake');

  -- Nobody but the D.I.'s person claims; then one claim, and only one.
  v := test.value_as('N', format('SELECT public.anw_op_wake_claim(%L, %L)::text', test.di('M'), 'Mac'));
  PERFORM test.ok(v LIKE 'ERROR%isn''t yours%', 'claim: someone else can''t claim the D.I.''s wake', v);
  c := test.claim('M')::jsonb;
  run1 := (c ->> 'run_id')::uuid;
  PERFORM test.ok(run1 IS NOT NULL AND (c ->> 'thread_root_id')::uuid = r1 AND c ->> 'resume_session_id' IS NULL
                  AND (c ->> 'timeout_minutes')::int = 20,
    'claim: the first wake starts a new session with the 20-minute timeout', c::text);
  PERFORM test.ok((SELECT claimed_by_runner FROM public.anw_wakes WHERE id = (c ->> 'wake_id')::uuid) = 'desktop:Mac',
    'claim: the wake is claimed by this device');
  c2 := test.claim('M', 'Laptop');
  PERFORM test.ok(c2 IS NULL, 'claim: a second device claims nothing', c2);
  PERFORM test.ok(test.replies(r1) @> ARRAY['D.I. Maciej: D.I. Maciej is on it'],
    'claim: the thread says "D.I. Maciej is on it"', test.replies(r1)::text);

  -- A follow-up while the run is busy waits; it is never a second session.
  v := test.say('M', 'moduo://di/' || test.di('M') || ' and this', r1);
  PERFORM test.ok(test.claim('M') IS NULL, 'claim: a wake on a thread with a running run waits');

  -- Progress is one line edited in place; the session id is kept.
  v := test.value_as('M', format('SELECT public.anw_op_run_progress(%L, %L)::text', run1, 'Reading tasks'));
  PERFORM test.ok(v = 'true', 'progress: posted', v);
  v := test.value_as('M', format('SELECT public.anw_op_run_progress(%L, %L)::text', run1, 'Reading tasks · Writing a note'));
  PERFORM test.ok((SELECT count(*) FROM public.chat_messages WHERE parent_id = r1 AND body LIKE 'Reading tasks%') = 1
                  AND test.replies(r1) @> ARRAY['D.I. Maciej: Reading tasks · Writing a note'],
    'progress: one line, edited in place', test.replies(r1)::text);
  v := test.value_as('M', format('SELECT public.anw_op_run_session(%L, %L)::text', run1, 'not a session; drop'));
  PERFORM test.ok(v LIKE 'ERROR%session id%', 'session: a malformed id is refused', v);
  v := test.value_as('M', format('SELECT public.anw_op_run_session(%L, %L)::text', run1, '0b6f7a2e-1111-4222-8333-944455556666'));
  v := test.value_as('M', format('SELECT public.anw_op_run_finish(%L, %L, %L, NULL)', run1, 'done', 'Here is my answer.'));
  PERFORM test.ok(v = 'done' AND test.replies(r1) @> ARRAY['D.I. Maciej: Here is my answer.'],
    'finish: the reply appears in the thread', v);
  PERFORM test.ok((SELECT done_at IS NOT NULL AND outcome = 'done' FROM public.anw_wakes WHERE id = (c ->> 'wake_id')::uuid),
    'finish: the wake is done');

  -- The follow-up now resumes the thread's session.
  c := test.claim('M')::jsonb;
  PERFORM test.ok(c ->> 'resume_session_id' = '0b6f7a2e-1111-4222-8333-944455556666',
    'claim: a follow-up resumes the thread''s session', c::text);
  -- A stopped run reports false to progress; finishing it keeps "stopped".
  UPDATE public.anw_runs SET state = 'stopped', ended_at = now() WHERE id = (c ->> 'run_id')::uuid;
  v := test.value_as('M', format('SELECT public.anw_op_run_progress(%L, %L)::text', c ->> 'run_id', 'x'));
  PERFORM test.ok(v = 'false', 'progress: a stopped run answers false (the runner kills it)', v);
  v := test.value_as('M', format('SELECT public.anw_op_run_finish(%L, %L, %L, NULL)', c ->> 'run_id', 'done', 'late'));
  PERFORM test.ok(v = 'stopped' AND NOT (test.replies(r1) @> ARRAY['D.I. Maciej: late']),
    'finish: a stopped run stays stopped and posts nothing', v);

  -- Someone else can't touch the run; a failure names the reason.
  v := test.value_as('N', format('SELECT public.anw_op_run_progress(%L, %L)::text', run1, 'x'));
  PERFORM test.ok(v LIKE 'ERROR%isn''t there%', 'progress: someone else''s run isn''t there', v);
END $$;

DO $$
DECLARE
  r2 uuid;
  c jsonb;
  v text;
BEGIN
  r2 := test.say('M', 'moduo://di/' || test.di('M') || ' second thread')::uuid;
  c := test.claim('M')::jsonb;
  v := test.value_as('M', format('SELECT public.anw_op_run_finish(%L, %L, NULL, %L)', c ->> 'run_id', 'failed', 'Claude Code is signed out'));
  PERFORM test.ok(v = 'failed' AND test.replies(r2) @> ARRAY['D.I. Maciej: D.I. Maciej couldn''t start: Claude Code is signed out'],
    'finish: a failure says why in the thread', test.replies(r2)::text);
  -- Presence is ANW-18's: one heartbeat, reused; ANW-16's own is gone.
  PERFORM test.ok(to_regprocedure('public.anw_op_runner_heartbeat(uuid, text, boolean)') IS NULL
                  AND to_regprocedure('public.anw_runner_heartbeat(uuid, text)') IS NOT NULL,
    'presence: one heartbeat, anw_runner_heartbeat');
  -- One transaction: age the thread so far past chat's send limit window.
  UPDATE public.chat_messages SET created_at = created_at - interval '2 minutes' WHERE workspace_id = test.id('W');
  -- Pausing stops the running run and closes its wake; the runner's next
  -- progress answers false, and finishing posts nothing.
  r2 := test.say('M', 'moduo://di/' || test.di('M') || ' third thread')::uuid;
  c := test.claim('M')::jsonb;
  PERFORM test.ok((c ->> 'from_principal')::boolean, 'claim: the person''s own message is from_principal', c::text);
  v := test.as_op('M', format('SELECT public.anw_op_di_pause(%L)', test.di('M')));
  PERFORM test.ok((SELECT state = 'stopped' AND ended_at IS NOT NULL FROM public.anw_runs WHERE id = (c ->> 'run_id')::uuid)
                  AND (SELECT outcome = 'stopped' FROM public.anw_wakes WHERE id = (c ->> 'wake_id')::uuid),
    'pause: the running run is stopped and its wake closed');
  v := test.value_as('M', format('SELECT public.anw_op_run_progress(%L, %L)::text', c ->> 'run_id', 'x'));
  PERFORM test.ok(v = 'false', 'pause: progress answers false', v);
  v := test.value_as('M', format('SELECT public.anw_op_run_finish(%L, %L, %L, NULL)', c ->> 'run_id', 'done', 'after pause'));
  PERFORM test.ok(v = 'stopped' AND NOT (test.replies(r2) @> ARRAY['D.I. Maciej: after pause']),
    'pause: finishing posts nothing', v);
  -- A paused D.I. claims nothing.
  v := test.value_as('M', format('SELECT public.anw_op_wake_claim(%L, %L)::text', test.di('M'), 'Mac'));
  PERFORM test.ok(v LIKE 'ERROR%paused%', 'claim: a paused D.I. claims nothing', v);
  -- Grants.
  PERFORM test.ok(NOT has_function_privilege('anon', 'public.anw_op_wake_claim(uuid, text)', 'EXECUTE')
                  AND NOT has_function_privilege('authenticated', 'public.anw__runner_post(public.anw_runs, text)', 'EXECUTE')
                  AND NOT has_function_privilege('authenticated', 'public.anw__runner_live(public.anw_runs)', 'EXECUTE')
                  AND NOT has_table_privilege('authenticated', 'public.anw_runs', 'INSERT')
                  AND has_table_privilege('authenticated', 'public.anw_runs', 'SELECT'),
    'grants: clients only read runs and call the ops');
  PERFORM test.ok(test.value_as('N', format('SELECT count(*) FROM public.anw_runs WHERE di_id = %L', test.di('M'))) = '0',
    'rls: someone else reads none of the D.I.''s runs');
END $$;

-- ── Requests from others get no project folder; revoke and the switch stop runs ──
DO $$
DECLARE
  r3 uuid;
  c jsonb;
  v text;
BEGIN
  -- One transaction: age the thread so far past chat's send limit window.
  UPDATE public.chat_messages SET created_at = created_at - interval '2 minutes' WHERE workspace_id = test.id('W');
  v := test.as_op('M', format('SELECT public.anw_op_di_resume(%L)', test.di('M')));
  -- Clear what's left from above so the next claim is this thread's.
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'test' WHERE di_id = test.di('M') AND done_at IS NULL;
  v := test.as_op('M', format('SELECT public.anw_op_di_set_requests(%L, %L)', test.di('M'), 'act'));
  r3 := test.say('N', 'moduo://di/' || test.di('M') || ' could you look at this?')::uuid;
  c := test.claim('M')::jsonb;
  PERFORM test.ok(c IS NOT NULL AND (c ->> 'thread_root_id')::uuid = r3 AND NOT (c ->> 'from_principal')::boolean,
    'claim: a request from someone else is not from_principal (no project folder)', coalesce(c::text, 'null'));

  -- The session op refuses nothing new but answers false once stopped.
  v := test.value_as('M', format('SELECT public.anw_op_run_session(%L, %L)::text', c ->> 'run_id', 'sess-1'));
  PERFORM test.ok(v = 'true', 'session: true while the run goes on', v);

  -- Switching ANW off stops the run; every op then refuses.
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw';
  PERFORM test.ok((SELECT state = 'stopped' FROM public.anw_runs WHERE id = (c ->> 'run_id')::uuid),
    'switch off: the running run is stopped');
  v := test.value_as('M', format('SELECT public.anw_op_run_progress(%L, %L)::text', c ->> 'run_id', 'x'));
  PERFORM test.ok(v LIKE 'ERROR%Not available in this workspace%', 'switch off: progress refuses', v);
  v := test.value_as('M', format('SELECT public.anw_op_run_finish(%L, %L, NULL, NULL)', c ->> 'run_id', 'done'));
  PERFORM test.ok(v LIKE 'ERROR%Not available in this workspace%', 'switch off: finish refuses', v);
  v := test.value_as('M', format('SELECT public.anw_op_wake_claim(%L, %L)::text', test.di('M'), 'Mac'));
  PERFORM test.ok(v LIKE 'ERROR%Not available in this workspace%', 'switch off: claim refuses', v);
  -- A stranger's claim says "isn't yours" whether ANW is on or off.
  v := test.value_as('N', format('SELECT public.anw_op_wake_claim(%L, %L)::text', test.di('M'), 'Mac'));
  PERFORM test.ok(v LIKE 'ERROR%isn''t yours%', 'switch off: a stranger learns nothing about the switch', v);
  INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES (test.id('W'), 'anw', 'anw_runner.test.sql');

  -- Revoking stops the running run too.
  r3 := test.say('M', 'moduo://di/' || test.di('M') || ' fourth thread')::uuid;
  c := test.claim('M')::jsonb;
  v := test.as_op('M', format('SELECT public.anw_op_di_revoke(%L)', (c ->> 'di_id')));
  PERFORM test.ok((SELECT state = 'stopped' FROM public.anw_runs WHERE id = (c ->> 'run_id')::uuid),
    'revoke: the running run is stopped', v);
END $$;
