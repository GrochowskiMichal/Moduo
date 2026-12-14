-- Catch up's Done and the bell's Mark all read acknowledge only what the person
-- saw (supabase/migrations/20261201103000_catchup_done_seen_bound.sql). A chain
-- or an Every-message line is one item that moves to the newest message: Done
-- names the message the person was shown, and an item that moved past it
-- stays open (Macro's FeedRevision.attention_through). Mark all read names the
-- newest row the bell showed (as_of), and a row that arrived later stays unread.
--
-- Cast: SO owns workspace SW; SA and SB are members. SA makes the public
-- channel SG with SB. SB asks in SG (chain root s0), SA replies; SB hears the
-- chain. SB is on Every message in SG for the line checks.

SELECT test.person(n) FROM unnest(ARRAY['SO', 'SA', 'SB']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('SO');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('SW'), test.id('SO'), 'Seen');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT test.id('SW'), test.id(n), 'member' FROM unnest(ARRAY['SA', 'SB']) AS n
ON CONFLICT (workspace_id, user_id) DO NOTHING;

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;
CREATE FUNCTION test.mid(p_name text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT test.id('seen-msg:' || p_name)
$$;
CREATE FUNCTION test.at(p_n int) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$
  SELECT '2026-10-01 09:00:00+00'::timestamptz + make_interval(mins => p_n)
$$;
-- Send as a person, then move the message (and its bell rows) to minute p_n.
CREATE FUNCTION test.send(p_who text, p_msg text, p_body text, p_n int, p_reply text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  v := test.as_user(p_who, format(
    $q$SELECT public.chat_op_send(%L::uuid, %L::uuid, %L::text, %L::uuid)$q$,
    test.mid(p_msg), test.ref('SG'), p_body, CASE WHEN p_reply IS NOT NULL THEN test.mid(p_reply) END));
  UPDATE public.chat_messages SET created_at = test.at(p_n) WHERE id = test.mid(p_msg);
  UPDATE public.module_activity SET created_at = test.at(p_n)
   WHERE workspace_id = test.id('SW') AND payload ->> 'message_id' = test.mid(p_msg)::text;
  RETURN v;
END;
$$;
-- SB's open item of a reason in SG: the message it is on, or 'closed:<how>' / 'none'.
CREATE FUNCTION test.on(p_reason text) RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT coalesce((
    SELECT CASE WHEN k.done_at IS NULL
                THEN coalesce((SELECT n.name FROM test.ids n WHERE n.id = k.message_id), k.message_id::text)
                ELSE 'closed:' || k.done_how END
      FROM public.chat_catchup k
     WHERE k.user_id = test.id('SB') AND k.channel_id = test.ref('SG') AND k.reason = p_reason
     ORDER BY k.done_at IS NULL DESC, k.done_at DESC
     LIMIT 1), 'none')
$$;
CREATE FUNCTION test.item(p_reason text) RETURNS uuid LANGUAGE sql VOLATILE AS $$
  SELECT k.id FROM public.chat_catchup k
   WHERE k.user_id = test.id('SB') AND k.channel_id = test.ref('SG') AND k.reason = p_reason
   ORDER BY k.done_at IS NULL DESC, k.done_at DESC LIMIT 1
$$;
-- Done as SB with (item, seen message) pairs; seen names a message or NULL.
CREATE FUNCTION test.done_seen(p_item uuid, p_seen text) RETURNS text LANGUAGE sql AS $$
  SELECT test.as_user('SB', format(
    $q$SELECT public.chat_op_catchup_done(ARRAY[%L]::uuid[], ARRAY[%L]::uuid[])$q$,
    p_item, CASE WHEN p_seen IS NOT NULL THEN test.mid(p_seen) END))
$$;
-- Whether SB's bell row about a message is dismissed / read.
CREATE FUNCTION test.bell(p_msg text) RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT coalesce((
    SELECT CASE WHEN ns.dismissed_at IS NOT NULL THEN 'dismissed' WHEN ns.read_at IS NOT NULL THEN 'read' ELSE 'unread' END
      FROM public.module_activity a
      LEFT JOIN public.notification_state ns ON ns.activity_id = a.id AND ns.user_id = test.id('SB')
     WHERE a.workspace_id = test.id('SW') AND a.payload ->> 'message_id' = test.mid(p_msg)::text
     LIMIT 1), 'none')
$$;

DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('SA', format($q$SELECT public.chat_op_bootstrap(%L)$q$, test.id('SW')));
  v := test.as_user('SA', format($q$SELECT public.chat_op_create_channel(%L, 'Seen', '', false, ARRAY[%L]::uuid[])$q$,
    test.id('SW'), test.id('SB')));
  PERFORM test.ok(v = 'ok 1', 'setup: SA makes the public channel SG with SB', v);
  INSERT INTO test.ids SELECT 'SG', id FROM public.chat_channels WHERE workspace_id = test.id('SW') AND name = 'Seen';
  INSERT INTO test.ids SELECT n, test.mid(n) FROM unnest(ARRAY['s0', 's1', 's2', 's3', 'e1', 'e2', 'e3', 'x0']) n;
END;
$$;

-- ── 1. A chain item moved past what Done saw stays open ─────────────────────
DO $$
DECLARE
  v text;
  v_item uuid;
BEGIN
  v := test.send('SB', 's0', 'which logo?', 1);
  v := v || ' ' || test.send('SA', 's1', 'the round one', 2, 's0');
  PERFORM test.ok(v = 'ok 1 ok 1' AND test.on('reply') = 's1', 'chain: SA''s reply gives SB a chain item on s1', v);
  v_item := test.item('reply');
  -- SB is shown s1; SA replies again before SB presses Done.
  v := test.send('SA', 's2', 'or the square', 3, 's0');
  PERFORM test.ok(v = 'ok 1' AND test.item('reply') = v_item AND test.on('reply') = 's2',
    'chain: a second reply moves the same item to s2', v);
  v := test.done_seen(v_item, 's1');
  PERFORM test.ok(v = 'ok 1' AND test.on('reply') = 's2' AND test.bell('s2') = 'unread',
    'chain: Done having seen s1 leaves the item open on s2, and s2''s bell row active', v);
  PERFORM test.ok(test.value_as('SB', format($q$SELECT public.chat_op_catchup_done(ARRAY[%L]::uuid[], ARRAY[%L]::uuid[])::text$q$,
                    v_item, test.mid('s1'))) = '0',
    'chain: and closes nothing (0)');
  v := test.done_seen(v_item, 's2');
  PERFORM test.ok(v = 'ok 1' AND test.on('reply') = 'closed:done' AND test.bell('s2') = 'dismissed',
    'chain: Done having seen s2 closes it and dismisses its bell row', v);
  PERFORM test.ok(test.value_as('SB', format($q$SELECT public.chat_op_catchup_reopen(ARRAY[%L]::uuid[])::text$q$, v_item)) = '1'
                  AND test.on('reply') = 's2',
    'chain: Undo brings it back on s2');
END;
$$;

-- ── 2. An Every-message line moved past what Done saw stays open ───────────
DO $$
DECLARE
  v text;
  v_item uuid;
BEGIN
  PERFORM test.as_user('SB', format($q$SELECT public.chat_op_set_prefs(%L, 'all', NULL)$q$, test.ref('SG')));
  v := test.send('SA', 'e1', 'one', 10);
  PERFORM test.ok(v = 'ok 1' AND test.on('every_message') = 'e1', 'line: SB, on Every message, has a line on e1', v);
  v_item := test.item('every_message');
  v := test.send('SA', 'e2', 'two', 11);
  PERFORM test.ok(v = 'ok 1' AND test.item('every_message') = v_item AND test.on('every_message') = 'e2',
    'line: e2 moves the same line to e2', v);
  v := test.done_seen(v_item, 'e1');
  PERFORM test.ok(v = 'ok 1' AND test.on('every_message') = 'e2', 'line: Done having seen e1 leaves it open on e2', v);
  -- A deleted newest message: seeing what is shown covers it (chat__read_covers).
  v := test.send('SA', 'e3', 'three', 12);
  UPDATE public.chat_messages SET deleted_at = now() WHERE id = test.mid('e3');
  v := test.done_seen(v_item, 'e2');
  PERFORM test.ok(v = 'ok 1' AND test.on('every_message') = 'closed:done',
    'line: Done having seen e2 closes the line on deleted e3 (nothing shown after e2)', v);
END;
$$;

-- ── 3. What Done can't place stays open; the old call still closes ─────────
DO $$
DECLARE
  v text;
  v_item uuid;
  v_other uuid;
BEGIN
  v := test.send('SA', 's3', 'and the circle', 20, 's0');
  v_item := test.item('reply');
  PERFORM test.ok(v = 'ok 1' AND test.on('reply') = 's3', 'setup: a third reply opens SB''s chain item on s3', v);
  v := test.as_user('SB', format($q$SELECT public.chat_op_catchup_done(ARRAY[%L]::uuid[], ARRAY[gen_random_uuid()])$q$, v_item));
  PERFORM test.ok(v = 'ok 1' AND test.on('reply') = 's3', 'unknown: a seen message that isn''t there closes nothing', v);
  -- A newer message of another conversation doesn't cover this one.
  SELECT id INTO v_other FROM public.chat_channels WHERE workspace_id = test.id('SW') AND name <> 'Seen' LIMIT 1;
  INSERT INTO public.chat_messages (id, workspace_id, channel_id, author_id, body, created_at)
  VALUES (test.mid('x0'), test.id('SW'), v_other, test.id('SA'), 'elsewhere', test.at(99));
  v := test.done_seen(v_item, 'x0');
  PERFORM test.ok(v = 'ok 1' AND test.on('reply') = 's3', 'other conversation: a newer message elsewhere closes nothing', v);
  v := test.as_user('SB', format($q$SELECT public.chat_op_catchup_done(ARRAY[%L, %L]::uuid[], ARRAY[%L]::uuid[])$q$,
    v_item, gen_random_uuid(), test.mid('s3')));
  PERFORM test.ok(v = '22023 Name the message seen for each item.' AND test.on('reply') = 's3',
    'pairs: ids and seen messages must line up', v);
  v := test.done_seen(v_item, NULL);
  PERFORM test.ok(v = 'ok 1' AND test.on('reply') = 'closed:done', 'no message named: the item closes as before', v);
  PERFORM test.as_user('SB', format($q$SELECT public.chat_op_catchup_reopen(ARRAY[%L]::uuid[])$q$, v_item));
  v := test.as_user('SB', format($q$SELECT public.chat_op_catchup_done(ARRAY[%L]::uuid[])$q$, v_item));
  PERFORM test.ok(v = 'ok 1' AND test.on('reply') = 'closed:done',
    'compat: an older app''s call with ids only still closes (as it always did)', v);
END;
$$;

-- ── 4. Mark all read reads up to what the bell showed ──────────────────────
DO $$
DECLARE
  v text;
BEGIN
  UPDATE public.notification_state SET read_at = NULL, dismissed_at = NULL
   WHERE user_id = test.id('SB') AND workspace_id = test.id('SW');
  -- s1 at minute 2 and s3 at minute 20 are SB's reply bell rows.
  v := test.as_user('SB', format($q$SELECT public.notifications_op_mark_all_read(%L, %L::timestamptz)$q$,
    test.id('SW'), test.at(3)));
  PERFORM test.ok(v = 'ok 1' AND test.bell('s1') = 'read' AND test.bell('s2') = 'read' AND test.bell('s3') = 'unread',
    'mark all read: as of minute 3, s1 and s2 are read and s3, which came later, stays unread', v);
  v := test.as_user('SB', format($q$SELECT public.notifications_op_mark_all_read(%L, %L::timestamptz)$q$,
    test.id('SW'), test.at(20)));
  PERFORM test.ok(v = 'ok 1' AND test.bell('s3') = 'read', 'mark all read: as of s3''s time, s3 is read (inclusive)', v);
  UPDATE public.notification_state SET read_at = NULL WHERE user_id = test.id('SB') AND workspace_id = test.id('SW');
  v := test.as_user('SB', format($q$SELECT public.notifications_op_mark_all_read(%L)$q$, test.id('SW')));
  PERFORM test.ok(v = 'ok 1' AND test.bell('s1') = 'read' AND test.bell('s3') = 'read',
    'compat: an older app''s call without as_of still reads everything', v);
END;
$$;

-- ── 5. Grants ──────────────────────────────────────────────────────────────
DO $$
BEGIN
  PERFORM test.ok(has_function_privilege('authenticated', 'public.chat_op_catchup_done(uuid[], uuid[])', 'EXECUTE')
                  AND NOT has_function_privilege('anon', 'public.chat_op_catchup_done(uuid[], uuid[])', 'EXECUTE')
                  AND to_regprocedure('public.chat_op_catchup_done(uuid[])') IS NULL
                  AND has_function_privilege('authenticated', 'public.notifications_op_mark_all_read(uuid, timestamptz)', 'EXECUTE')
                  AND NOT has_function_privilege('anon', 'public.notifications_op_mark_all_read(uuid, timestamptz)', 'EXECUTE')
                  AND to_regprocedure('public.notifications_op_mark_all_read(uuid)') IS NULL,
    'grants: one signature each, for signed-in people only');
END;
$$;
