-- Chat scheduled send (CF-8, call 14: supabase/migrations/20261208205000_chat_scheduled_send.sql).
-- "Send later": a scheduled message is its author's alone until it goes; at
-- its time the minute job sends it through chat_op_send as its author (every
-- rule, limit and plan check at that moment); if they can no longer post
-- there it stays as a failed row (the text kept) and a quiet Catch up line
-- says so; Cancel, Edit and Send now work on your own rows only.
--
-- Cast: O owns workspace W (Duo); A and B are members; X is in no workspace;
-- K is A's API key with Chat at Edit. A makes the public channel L (with B),
-- the private channel P (with B; B is removed later), the public channel R
-- (archived later) and a direct message D with B. A check never shares a
-- statement with the op it looks at.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'B', 'C', 'X']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Scheduled');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT test.id('W'), test.id(n), 'member' FROM unnest(ARRAY['A', 'B', 'C']) AS n
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by)
VALUES (test.id('K'), test.id('W'), 'Claude Desktop', 'mdo_test', md5('db-test-key-cf8-scheduled'),
        '{"chat": "edit"}'::jsonb, test.id('A'));

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;
CREATE FUNCTION test.sid(p_name text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT test.id('sched:' || p_name)
$$;
-- Schedule a message as p_who, p_in from now (an interval), optionally a reply.
CREATE FUNCTION test.schedule(p_who text, p_name text, p_conv text, p_body text, p_in interval,
                              p_reply uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT test.as_user(p_who, format(
    $q$SELECT public.chat_op_schedule(%L::uuid, %L::uuid, %L::text, %L::timestamptz, %L::uuid)$q$,
    test.sid(p_name), test.ref(p_conv), p_body, now() + p_in, p_reply))
$$;
-- Time passes for W's scheduled rows; then the minute job runs.
CREATE FUNCTION test.fire(p_by interval) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.chat_scheduled_messages SET send_at = send_at - p_by WHERE workspace_id = test.id('W');
  RETURN public.chat__send_scheduled(now());
END;
$$;
-- A scheduled row's state: 'none' (gone), 'waiting', 'failed: <why>'.
CREATE FUNCTION test.state(p_name text) RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT coalesce((SELECT CASE WHEN s.failed_at IS NULL THEN 'waiting' ELSE 'failed: ' || s.failed_reason END
                     FROM public.chat_scheduled_messages s WHERE s.id = test.sid(p_name)), 'none')
$$;
-- Whether the message went: its author and body, or 'none'.
CREATE FUNCTION test.sent(p_name text) RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT coalesce((SELECT p.display_name || ': ' || m.body || CASE WHEN m.reply_to_id IS NOT NULL THEN ' (reply)' ELSE '' END
                     FROM public.chat_messages m JOIN public.profiles p ON p.id = m.author_id
                    WHERE m.id = test.sid(p_name)), 'none')
$$;

-- Losing a conversation fails its waiting rows at the end of the transaction
-- (deferred triggers): this test's one transaction settles them by hand.
CREATE FUNCTION test.settle() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET CONSTRAINTS public.chat_members_scheduled_gone, public.chat_channels_scheduled_gone IMMEDIATE;
  SET CONSTRAINTS public.chat_members_scheduled_gone, public.chat_channels_scheduled_gone DEFERRED;
END;
$$;

-- Others' scheduled rows on the shared stack are set aside for this run (rolled back).
UPDATE public.chat_scheduled_messages SET send_at = 'infinity' WHERE workspace_id <> test.id('W');

DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('A', format($q$SELECT public.chat_op_bootstrap(%L)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: General exists', v);
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'Plans', '', false, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v = 'ok 1', 'setup: A makes the public channel L with B', v);
  INSERT INTO test.ids SELECT 'L', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'Plans';
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'Secret', '', true, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v = 'ok 1', 'setup: A makes the private channel P with B', v);
  INSERT INTO test.ids SELECT 'P', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'Secret';
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'Retired', '', false, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v = 'ok 1', 'setup: A makes the public channel R with B', v);
  INSERT INTO test.ids SELECT 'R', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'Retired';
  v := test.value_as('A', format($q$SELECT id::text FROM public.chat_op_open_dm(%L, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: A opens a direct message D with B', v);
  INSERT INTO test.ids VALUES ('D', v::uuid);
END;
$$;

-- ── Grants and the job ──────────────────────────────────────────────────────
SELECT test.ok(
  has_function_privilege('authenticated', 'public.chat_op_schedule(uuid, uuid, text, timestamptz, uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.chat_op_schedule_edit(uuid, text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.chat_op_schedule_cancel(uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.chat_op_schedule_send_now(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.chat_op_schedule(uuid, uuid, text, timestamptz, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.chat_op_schedule_send_now(uuid)', 'EXECUTE'),
  'grants: the scheduling ops are for signed-in people, never anon');
SELECT test.ok(
  has_function_privilege('service_role', 'public.chat__send_scheduled(timestamptz, integer)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.chat__send_scheduled(timestamptz, integer)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.chat__send_scheduled(timestamptz, integer)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.chat__send_scheduled_one(public.chat_scheduled_messages)', 'EXECUTE'),
  'grants: the minute job and its step are server-only');
SELECT test.ok(EXISTS (SELECT 1 FROM private.job_steps WHERE name = 'chat-send-scheduled' AND period_min = 1),
  'the job runs every minute');
SELECT test.ok(
  has_table_privilege('authenticated', 'public.chat_scheduled_messages', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.chat_scheduled_messages', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.chat_scheduled_messages', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.chat_scheduled_messages', 'DELETE')
  AND NOT has_table_privilege('anon', 'public.chat_scheduled_messages', 'SELECT'),
  'grants: people read the table (their own rows) and write only through the ops');

-- ── Scheduling and author-only reads ────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.schedule('A', 'l1', 'L', 'Morning! The review moved to 10:00.', interval '1 hour');
  PERFORM test.ok(v = 'ok 1', 'A schedules a message in L', v);
  PERFORM test.ok(test.state('l1') = 'waiting', 'it waits', test.state('l1'));
  PERFORM test.ok(test.sent('l1') = 'none', 'nothing is sent yet', test.sent('l1'));
  v := test.schedule('A', 'l1', 'L', 'Morning! The review moved to 10:00.', interval '1 hour');
  PERFORM test.ok(v = 'ok 1', 'scheduling the same id again returns the stored row', v);

  v := test.value_as('A', format($q$SELECT count(*)::text FROM public.chat_scheduled_messages WHERE id = %L$q$, test.sid('l1')));
  PERFORM test.ok(v = '1', 'A reads their scheduled message', v);
  v := test.value_as('B', format($q$SELECT count(*)::text FROM public.chat_scheduled_messages WHERE id = %L$q$, test.sid('l1')));
  PERFORM test.ok(v = '0', 'B, in the same channel, doesn''t see it', v);
  v := test.value_as('O', format($q$SELECT count(*)::text FROM public.chat_scheduled_messages WHERE id = %L$q$, test.sid('l1')));
  PERFORM test.ok(v = '0', 'the workspace owner doesn''t see it either', v);
  v := test.value_as('B', format($q$SELECT count(*)::text FROM public.chat_messages WHERE id = %L$q$, test.sid('l1')));
  PERFORM test.ok(v = '0', 'it isn''t in anyone''s stream', v);
  v := test.try('A', format(
    $q$INSERT INTO public.chat_scheduled_messages (id, workspace_id, channel_id, author_id, body, send_at)
       VALUES (gen_random_uuid(), %L, %L, %L, 'direct', now() + interval '1 hour')$q$,
    test.id('W'), test.ref('L'), test.id('A')));
  PERFORM test.ok(v LIKE '42501%', 'a direct insert is refused', v);
  v := test.try('A', format($q$UPDATE public.chat_scheduled_messages SET send_at = now() WHERE id = %L$q$, test.sid('l1')));
  PERFORM test.ok(v LIKE '42501%', 'a direct update is refused', v);
END;
$$;

-- ── Refusals when scheduling ────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.try('A', format($q$SELECT public.chat_op_schedule(gen_random_uuid(), %L, 'late', now() - interval '1 minute')$q$, test.ref('L')));
  PERFORM test.ok(v LIKE '22023%Pick a time in the future%', 'a time in the past is refused', v);
  v := test.try('A', format($q$SELECT public.chat_op_schedule(gen_random_uuid(), %L, 'far', now() + interval '400 days')$q$, test.ref('L')));
  PERFORM test.ok(v LIKE '22023%within a year%', 'beyond a year is refused', v);
  v := test.try('A', format($q$SELECT public.chat_op_schedule(gen_random_uuid(), %L, '   ', now() + interval '1 hour')$q$, test.ref('L')));
  PERFORM test.ok(v LIKE '22023%empty%', 'an empty message is refused', v);
  v := test.try('A', format($q$SELECT public.chat_op_schedule(gen_random_uuid(), %L, repeat('x', 8001), now() + interval '1 hour')$q$, test.ref('L')));
  PERFORM test.ok(v LIKE '22023%8,000%', 'over 8,000 characters is refused', v);
  v := test.try('X', format($q$SELECT public.chat_op_schedule(gen_random_uuid(), %L, 'hi', now() + interval '1 hour')$q$, test.ref('L')));
  PERFORM test.ok(v LIKE '42501%', 'someone outside the workspace is refused', v);
  v := test.as_key('K', format($q$SELECT public.chat_op_schedule(gen_random_uuid(), %L, 'hi', now() + interval '1 hour')$q$, test.ref('L')));
  PERFORM test.ok(v LIKE '42501%Sign in first%', 'a key is refused (person-only)', v);
  v := test.try('B', format($q$SELECT public.chat_op_schedule(%L, %L, 'mine now', now() + interval '1 hour')$q$, test.sid('l1'), test.ref('L')));
  PERFORM test.ok(v LIKE '22023%already used%', 'B can''t take A''s scheduled id', v);
END;
$$;

-- ── Edit and Cancel ─────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.try('B', format($q$SELECT public.chat_op_schedule_edit(%L, 'hijacked')$q$, test.sid('l1')));
  PERFORM test.ok(v LIKE 'P0002%', 'B can''t edit A''s scheduled message', v);
  v := test.as_user('A', format($q$SELECT public.chat_op_schedule_edit(%L, 'Morning! The review moved to 10:30.')$q$, test.sid('l1')));
  PERFORM test.ok(v = 'ok 1', 'A edits it', v);
  PERFORM test.ok((SELECT body FROM public.chat_scheduled_messages WHERE id = test.sid('l1')) = 'Morning! The review moved to 10:30.',
    'the edit is kept, its time too');

  v := test.schedule('A', 'c1', 'L', 'Never mind', interval '2 hours');
  PERFORM test.ok(v = 'ok 1', 'A schedules another', v);
  v := test.value_as('B', format($q$SELECT public.chat_op_schedule_cancel(%L)::text$q$, test.sid('c1')));
  PERFORM test.ok(v = 'false', 'B''s Cancel of A''s message does nothing', v);
  PERFORM test.ok(test.state('c1') = 'waiting', 'it still waits', test.state('c1'));
  v := test.value_as('A', format($q$SELECT public.chat_op_schedule_cancel(%L)::text$q$, test.sid('c1')));
  PERFORM test.ok(v = 'true', 'A cancels it', v);
  PERFORM test.ok(test.state('c1') = 'none', 'it is gone', test.state('c1'));
  PERFORM test.ok(test.fire(interval '3 hours') >= 0 AND test.sent('c1') = 'none', 'a cancelled message never goes');
END;
$$;

-- ── Sending at its time ─────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
  n int;
BEGIN
  v := test.schedule('A', 'd1', 'D', 'See you at 9', interval '1 hour');
  PERFORM test.ok(v = 'ok 1', 'A schedules a direct message to B', v);
  n := public.chat__send_scheduled(now());
  PERFORM test.ok(test.sent('d1') = 'none', 'before its time the job leaves it', test.sent('d1'));
  n := test.fire(interval '61 minutes');
  PERFORM test.ok(test.sent('d1') = 'A: See you at 9', 'at its time it is sent as A', test.sent('d1'));
  PERFORM test.ok(test.state('d1') = 'none', 'the scheduled row is gone once sent', test.state('d1'));
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_catchup k
                           WHERE k.user_id = test.id('B') AND k.message_id = test.sid('d1') AND k.reason = 'dm'),
    'B gets the usual Catch up item (normal fan-out)');
  v := test.value_as('B', format($q$SELECT count(*)::text FROM public.chat_messages WHERE id = %L$q$, test.sid('d1')));
  PERFORM test.ok(v = '1', 'B reads it in the conversation', v);
  PERFORM test.ok(test.sent('l1') = 'A: Morning! The review moved to 10:30.', 'the edited one went too', test.sent('l1'));
END;
$$;

-- ── A reply whose message is gone goes as a plain message ───────────────────
DO $$
DECLARE
  v text;
  n int;
BEGIN
  v := test.as_user('B', format($q$SELECT public.chat_op_send(%L, %L, 'Question?')$q$, test.id('msg:q'), test.ref('L')));
  PERFORM test.ok(v = 'ok 1', 'B asks in L', v);
  UPDATE public.chat_messages SET created_at = now() - interval '10 minutes' WHERE id = test.id('msg:q');
  v := test.schedule('A', 'r1', 'L', 'Answer later', interval '1 hour', test.id('msg:q'));
  PERFORM test.ok(v = 'ok 1', 'A schedules a reply to it', v);
  v := test.as_user('B', format($q$SELECT public.chat_op_delete(%L)$q$, test.id('msg:q')));
  PERFORM test.ok(v = 'ok 1', 'B deletes the question', v);
  n := test.fire(interval '61 minutes');
  PERFORM test.ok(test.sent('r1') = 'A: Answer later', 'the reply goes without its quote', test.sent('r1'));
END;
$$;

-- ── Refused at send time: removed, archived ─────────────────────────────────
DO $$
DECLARE
  v text;
  n int;
BEGIN
  v := test.schedule('B', 'p1', 'P', 'Secret plan', interval '1 hour');
  PERFORM test.ok(v = 'ok 1', 'B schedules in the private channel P', v);
  v := test.schedule('B', 'x1', 'R', 'Retired note', interval '1 hour');
  PERFORM test.ok(v = 'ok 1', 'B schedules in R', v);
  v := test.schedule('B', 'a1', 'L', 'Plans update', interval '1 hour');
  PERFORM test.ok(v = 'ok 1', 'B schedules in L', v);
  v := test.as_user('A', format($q$SELECT public.chat_op_set_announcement(%L, true)$q$, test.ref('L')));
  PERFORM test.ok(v LIKE 'ok %', 'A (its manager) makes L an announcement channel', v);
  v := test.as_user('A', format($q$SELECT public.chat_op_remove_member(%L::uuid, %L::uuid)$q$, test.ref('P'), test.id('B')));
  PERFORM test.ok(v LIKE 'ok %', 'A removes B from P', v);
  PERFORM test.settle();
  PERFORM test.ok(test.state('p1') = 'failed: You were removed from this conversation.',
    'B''s row in P fails at once, before its time', test.state('p1'));
  v := test.as_user('A', format($q$SELECT public.chat_op_update_channel(%L::uuid, 'Acquisition talks', NULL)$q$, test.ref('P')));
  PERFORM test.ok(v LIKE 'ok %', 'then A renames P', v);
  v := test.as_user('A', format($q$SELECT public.chat_op_archive_channel(%L::uuid, true)$q$, test.ref('R')));
  PERFORM test.ok(v LIKE 'ok %', 'A archives R', v);
  n := test.fire(interval '61 minutes');
  PERFORM test.ok(test.sent('p1') = 'none', 'nothing goes to P', test.sent('p1'));
  PERFORM test.ok(test.state('p1') LIKE 'failed: %', 'its row stays, failed, the text kept', test.state('p1'));
  PERFORM test.ok((SELECT body FROM public.chat_scheduled_messages WHERE id = test.sid('p1')) = 'Secret plan',
    'the text is recoverable');
  PERFORM test.ok(test.sent('x1') = 'none' AND test.state('x1') = 'failed: This channel is archived.',
    'nothing goes to the archived R; it says why', test.state('x1'));
  v := test.value_as('B', format($q$SELECT count(*)::text FROM public.chat_scheduled_messages WHERE id = %L AND failed_at IS NOT NULL$q$, test.sid('p1')));
  PERFORM test.ok(v = '1', 'B still reads their failed message', v);
  PERFORM test.ok((SELECT count(*) FROM public.chat_catchup k
                    WHERE k.user_id = test.id('B') AND k.channel_id = test.ref('P') AND k.reason = 'send_failed'
                      AND k.done_at IS NULL AND k.channel_name = 'Secret') = 1,
    'B gets one quiet Catch up line, naming the conversation as it was when B scheduled');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_catchup k
                               WHERE k.user_id = test.id('B') AND k.channel_name = 'Acquisition talks'),
    'no line of B''s carries P''s name from after B was removed');
  v := test.value_as('B', format($q$SELECT string_agg(coalesce(channel_name, '-'), ',') FROM public.chat_catchup_open(%L) WHERE reason = 'send_failed' AND channel_id = %L$q$,
    test.id('W'), test.ref('P')));
  PERFORM test.ok(v = 'Secret', 'Catch up shows B the name from when B scheduled', v);
  v := test.value_as('B', format($q$SELECT count(*)::text FROM public.chat_catchup_open(%L) WHERE reason = 'send_failed' AND channel_id = %L$q$,
    test.id('W'), test.ref('P')));
  PERFORM test.ok(v = '1', 'Catch up lists it though B can no longer read P', v);
  PERFORM test.ok(test.sent('a1') = 'none' AND test.state('a1') = 'failed: Only managers can post in this channel.',
    'nothing goes to L, now announcements only', test.state('a1'));
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_catchup k
                           WHERE k.user_id = test.id('B') AND k.channel_id = test.ref('L') AND k.reason = 'send_failed'
                             AND k.done_at IS NULL),
    'B gets the quiet line for L, which B still reads');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat__open_catchup_counts(test.id('W'), test.id('B')) o
                               WHERE o.channel_id = test.ref('L')),
    'a quiet line adds nothing to the counts');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.notice_deliveries d
                               WHERE d.user_id = test.id('B') AND d.channel_id IN (test.ref('P'), test.ref('R'), test.ref('L'))),
    'and no device notice (quiet)');
  n := test.fire(interval '1 minute');
  PERFORM test.ok((SELECT count(*) FROM public.chat_catchup k
                    WHERE k.user_id = test.id('B') AND k.channel_id = test.ref('P') AND k.reason = 'send_failed') = 1,
    'a failed row is never tried again by the job');
END;
$$;

-- ── Send now ────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.schedule('A', 'n1', 'L', 'Actually, now', interval '5 hours');
  PERFORM test.ok(v = 'ok 1', 'A schedules for later', v);
  v := test.try('B', format($q$SELECT public.chat_op_schedule_send_now(%L)$q$, test.sid('n1')));
  PERFORM test.ok(v LIKE 'P0002%', 'B can''t send A''s message', v);
  PERFORM test.ok(test.sent('n1') = 'none', 'nothing went', test.sent('n1'));
  v := test.as_user('A', format($q$SELECT public.chat_op_schedule_send_now(%L)$q$, test.sid('n1')));
  PERFORM test.ok(v = 'ok 1', 'A sends it now', v);
  PERFORM test.ok(test.sent('n1') = 'A: Actually, now', 'it is in the conversation', test.sent('n1'));
  PERFORM test.ok(test.state('n1') = 'none', 'and no longer scheduled', test.state('n1'));
  v := test.as_user('A', format($q$SELECT public.chat_op_schedule_send_now(%L)$q$, test.sid('n1')));
  PERFORM test.ok(v = 'ok 1', 'Send now again answers with the sent message (the job got there first)', v);
  v := test.try('B', format($q$SELECT public.chat_op_schedule_send_now(%L)$q$, test.sid('p1')));
  PERFORM test.ok(v LIKE '42501%', 'Send now on a failed row still checks: B can''t post in P', v);
  PERFORM test.ok(test.state('p1') LIKE 'failed: %', 'the failed row stays', test.state('p1'));
END;
$$;

-- ── The sending limit holds a burst back a minute; it doesn't fail it ───────
DO $$
DECLARE
  i int;
  n int;
  v_left int;
BEGIN
  FOR i IN 1..12 LOOP
    PERFORM test.schedule('A', 'burst' || i, 'D', 'Burst ' || i, interval '1 hour');
  END LOOP;
  n := test.fire(interval '61 minutes');
  SELECT count(*) INTO v_left FROM public.chat_scheduled_messages
   WHERE author_id = test.id('A') AND body LIKE 'Burst %';
  PERFORM test.ok(v_left > 0, 'the sending limit holds some back', v_left::text);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_scheduled_messages
                               WHERE author_id = test.id('A') AND body LIKE 'Burst %' AND failed_at IS NOT NULL),
    'none of them fails for it');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_catchup k
                               WHERE k.user_id = test.id('A') AND k.reason = 'send_failed'),
    'and A gets no failure line');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_scheduled_messages
                           WHERE author_id = test.id('A') AND body LIKE 'Burst %' AND attempts > 0),
    'held ones count their tries');
END;
$$;

-- ── Failed rows count toward the cap, and go 30 days after they failed ──────
DO $$
DECLARE
  v text;
  v_have int;
  n int;
BEGIN
  SELECT count(*) INTO v_have FROM public.chat_scheduled_messages
   WHERE author_id = test.id('B') AND workspace_id = test.id('W');
  INSERT INTO public.chat_scheduled_messages
    (id, workspace_id, channel_id, author_id, body, send_at, failed_at, failed_reason)
  SELECT test.id('capfail:' || i), test.id('W'), test.ref('D'), test.id('B'), 'Old ' || i,
         now() - interval '40 days', now() - interval '35 days', 'This channel is archived.'
    FROM generate_series(1, 100 - v_have) AS i;
  v := test.try('B', format($q$SELECT public.chat_op_schedule(gen_random_uuid(), %L, 'one more', now() + interval '1 hour')$q$, test.ref('D')));
  PERFORM test.ok(v LIKE '22023%up to 100%', 'with 100 rows, failed ones included, B can''t schedule more', v);
  n := public.chat__purge_scheduled(1000);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_scheduled_messages WHERE id = test.id('capfail:1')),
    'the purge drops failed rows 30 days on');
  PERFORM test.ok(test.state('p1') LIKE 'failed: %', 'a recent failed row stays (its text still recoverable)', test.state('p1'));
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_scheduled_messages
                           WHERE author_id = test.id('A') AND body LIKE 'Burst %' AND failed_at IS NULL),
    'and a waiting one is never purged');
  v := test.schedule('B', 'cap2', 'D', 'one more', interval '1 hour');
  PERFORM test.ok(v = 'ok 1', 'after the purge B can schedule again', v);
END;
$$;
SELECT test.ok(
  has_function_privilege('service_role', 'public.chat__purge_scheduled(integer)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.chat__purge_scheduled(integer)', 'EXECUTE'),
  'grants: the purge is server-only');
SELECT test.ok(EXISTS (SELECT 1 FROM private.job_steps WHERE name = 'chat-purge-scheduled' AND period_min = 60 AND offset_min = 29),
  'the purge runs hourly');

-- ── Losing the conversation fails waiting rows at once ──────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'Quiet', '', true, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v = 'ok 1', 'setup: A makes the private channel Q with B', v);
  INSERT INTO test.ids SELECT 'Q', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'Quiet';
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'Temp', '', false, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v = 'ok 1', 'setup: A makes the public channel T with B', v);
  INSERT INTO test.ids SELECT 'T', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'Temp';
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'Open', '', false, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v = 'ok 1', 'setup: A makes the public channel U with B (C isn''t in it)', v);
  INSERT INTO test.ids SELECT 'U', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'Open';

  PERFORM test.schedule('B', 'q1', 'Q', 'In Quiet', interval '1 hour');
  PERFORM test.schedule('B', 't1', 'T', 'In Temp', interval '1 hour');
  PERFORM test.schedule('C', 'u1', 'U', 'From outside', interval '1 hour');
  PERFORM test.schedule('B', 'u2', 'U', 'From inside', interval '1 hour');
  PERFORM test.ok(test.state('q1') = 'waiting' AND test.state('t1') = 'waiting'
                  AND test.state('u1') = 'waiting' AND test.state('u2') = 'waiting', 'setup: four waiting');

  v := test.as_user('B', format($q$SELECT public.chat_op_leave(%L::uuid)$q$, test.ref('Q')));
  PERFORM test.ok(v LIKE 'ok %', 'B leaves the private Q', v);
  PERFORM test.settle();
  PERFORM test.ok(test.state('q1') = 'failed: You left this conversation.', 'B''s row there fails at once', test.state('q1'));
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_catchup k
                           WHERE k.user_id = test.id('B') AND k.channel_id = test.ref('Q')
                             AND k.reason = 'send_failed' AND k.channel_name = 'Quiet'),
    'with a quiet line naming it as scheduled');

  v := test.as_user('A', format($q$SELECT public.chat_op_delete_channel(%L::uuid)$q$, test.ref('T')));
  PERFORM test.ok(v LIKE 'ok %', 'A deletes T', v);
  PERFORM test.settle();
  PERFORM test.ok(test.state('t1') = 'failed: That conversation no longer exists.', 'B''s row in T fails at once', test.state('t1'));
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_catchup k
                           WHERE k.user_id = test.id('B') AND k.channel_id = test.ref('T')
                             AND k.reason = 'send_failed' AND k.done_at IS NULL),
    'its line stays open though the delete closed T''s items');

  v := test.as_user('A', format($q$SELECT public.chat_op_make_private(%L::uuid)$q$, test.ref('U')));
  PERFORM test.ok(v LIKE 'ok %', 'A makes U private', v);
  PERFORM test.settle();
  PERFORM test.ok(test.state('u1') LIKE 'failed: %', 'C, outside it now, has their row failed at once', test.state('u1'));
  PERFORM test.ok(test.state('u2') = 'waiting', 'B, a member, keeps theirs', test.state('u2'));
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_catchup k
                               WHERE k.user_id = test.id('B') AND k.channel_id = test.ref('U') AND k.reason = 'send_failed'),
    'and B gets no line for it');

  DELETE FROM public.workspace_members WHERE workspace_id = test.id('W') AND user_id = test.id('C');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_scheduled_messages
                               WHERE workspace_id = test.id('W') AND author_id = test.id('C')),
    'out of the workspace: C''s rows in it are gone');
END;
$$;

-- ── The job's send reads nothing for its author ─────────────────────────────
DO $$
DECLARE
  v text;
  v_mark uuid;
  n int;
BEGIN
  -- Earlier sends here are minutes old (the sending limit counts them).
  UPDATE public.chat_messages SET created_at = now() - interval '10 minutes'
   WHERE workspace_id = test.id('W') AND created_at > now() - interval '1 minute';
  v := test.schedule('B', 'rd1', 'D', 'Monday note', interval '1 hour');
  PERFORM test.ok(v = 'ok 1', 'B schedules in D', v);
  v := test.as_user('A', format($q$SELECT public.chat_op_send(%L, %L, 'Weekend news')$q$, test.id('msg:wk'), test.ref('D')));
  PERFORM test.ok(v = 'ok 1', 'A writes to B in D meanwhile', v);
  UPDATE public.chat_messages SET created_at = now() - interval '5 minutes' WHERE id = test.id('msg:wk');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_catchup k
                           WHERE k.user_id = test.id('B') AND k.message_id = test.id('msg:wk') AND k.done_at IS NULL),
    'B has A''s message open in Catch up');
  SELECT last_read_id INTO v_mark FROM public.chat_members WHERE channel_id = test.ref('D') AND user_id = test.id('B');
  n := test.fire(interval '61 minutes');
  PERFORM test.ok(test.sent('rd1') = 'B: Monday note', 'B''s message went', test.sent('rd1'));
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_catchup k
                           WHERE k.user_id = test.id('B') AND k.message_id = test.id('msg:wk') AND k.done_at IS NULL),
    'A''s message is still open for B');
  PERFORM test.ok((SELECT last_read_id FROM public.chat_members WHERE channel_id = test.ref('D') AND user_id = test.id('B'))
                  IS NOT DISTINCT FROM v_mark,
    'and B''s read mark there didn''t move');
END;
$$;

-- ── Removed from a public conversation fails waiting rows at once too ───────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'Pub', '', false, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v = 'ok 1', 'setup: A makes the public channel V with B', v);
  INSERT INTO test.ids SELECT 'V', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'Pub';
  PERFORM test.schedule('B', 'v1', 'V', 'In Pub', interval '1 hour');
  v := test.as_user('A', format($q$SELECT public.chat_op_remove_member(%L::uuid, %L::uuid)$q$, test.ref('V'), test.id('B')));
  PERFORM test.ok(v LIKE 'ok %', 'A removes B from the public V', v);
  PERFORM test.settle();
  PERFORM test.ok(test.state('v1') = 'failed: You were removed from this conversation.',
    'B''s row there fails at once, though V stays readable', test.state('v1'));
END;
$$;

-- ── The minute job commits message by message, oldest time first ──────────
SELECT test.ok(EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.chat__send_scheduled_run(integer)'::regprocedure AND prokind = 'p'),
  'the job is a procedure (it commits each message on its own)');
SELECT test.ok(EXISTS (SELECT 1 FROM private.job_steps WHERE name = 'chat-send-scheduled'
                         AND sql = 'CALL public.chat__send_scheduled_run(40)'),
  'the dispatcher CALLs it as its own statement (a procedure commits only when CALLed directly)');
SELECT test.ok(NOT has_function_privilege('authenticated', 'public.chat__send_scheduled_run(integer)', 'EXECUTE'),
  'grants: the procedure is server-only');

-- An account and a workspace with scheduled rows still delete.
DO $$
DECLARE
  v_ok boolean := true;
  v_err text;
BEGIN
  BEGIN
    DELETE FROM auth.users WHERE id = test.id('B');
    DELETE FROM public.workspaces WHERE id = test.id('W');
  EXCEPTION WHEN OTHERS THEN
    v_ok := false;
    v_err := SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM test.ok(v_ok, 'deleting an account, then the workspace, with scheduled rows works', v_err);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.chat_scheduled_messages WHERE workspace_id = test.id('W')),
    'and leaves no scheduled rows');
END;
$$;

-- The author's member row is taken FOR UPDATE before the send (review fix):
-- a read mark they move meanwhile waits and lands after the restore, so the
-- mark never goes backwards. Two sessions can't race in one test file, so
-- this pins the lock in the deployed body.
DO $$
BEGIN
  PERFORM test.ok(
    (SELECT prosrc FROM pg_proc
      WHERE oid = 'public.chat__send_scheduled_one(public.chat_scheduled_messages)'::regprocedure)
      ~ 'FROM public\.chat_members m\s+WHERE m\.channel_id = p_row\.channel_id AND m\.user_id = p_row\.author_id\s+FOR UPDATE',
    'the author''s member row is locked before the send, so their read mark never moves back', '');
END;
$$;
