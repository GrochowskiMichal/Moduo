-- Chat final fixes, batch C (supabase/migrations/20261208200000_chat_final_fixes.sql):
-- Done on a deleted newest message checks the item's own scope; Catch up's
-- count covers conversations you read but aren't in; Later holds the waiting
-- email; Undo keeps a held push; the D.I. channel's counts follow its quiet
-- rule and the ANW switch; chat_catchup_counts matches chat_unread_counts;
-- chat_unread_counts reads past the mark by index; chat_people, chat_sync_ids
-- and chat_catchup_open read from indexes and the readable set.
--
-- Cast: FO owns workspace FW (Duo); FA, FB and FC are members. FA makes the
-- public channel FG with FB; FC isn't in it. Messages are written straight
-- into the tables at fixed minutes and fanned out as chat_op_send does.

SELECT test.person(n) FROM unnest(ARRAY['FO', 'FA', 'FB', 'FC']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('FO');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('FW'), test.id('FO'), 'Final');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT test.id('FW'), test.id(n), 'member' FROM unnest(ARRAY['FA', 'FB', 'FC']) AS n
ON CONFLICT (workspace_id, user_id) DO NOTHING;

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;
CREATE FUNCTION test.mid(p_name text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT test.id('final-msg:' || p_name)
$$;
CREATE FUNCTION test.at(p_n int) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$
  SELECT '2026-10-01 09:00:00+00'::timestamptz + make_interval(mins => p_n)
$$;
-- A message by p_who in p_conv at minute p_n (a reply under p_root), then its
-- Catch up items, bell rows and pushes, as chat_op_send writes them.
CREATE FUNCTION test.put(p_conv text, p_who text, p_msg text, p_n int, p_root text DEFAULT NULL,
                         p_mentions text[] DEFAULT '{}', p_everyone boolean DEFAULT false)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.chat_messages
    (id, workspace_id, channel_id, author_id, body, created_at, parent_id, reply_to_id,
     mentioned_user_ids, mentions_everyone)
  VALUES
    (test.mid(p_msg), test.id('FW'), test.ref(p_conv), test.id(p_who), 'hello ' || p_msg, test.at(p_n),
     CASE WHEN p_root IS NOT NULL THEN test.mid(p_root) END,
     CASE WHEN p_root IS NOT NULL THEN test.mid(p_root) END,
     ARRAY(SELECT test.id(u) FROM unnest(p_mentions) u), p_everyone);
  SELECT public.chat__fan_out(m, c, m.author_id)
    FROM public.chat_messages m JOIN public.chat_channels c ON c.id = m.channel_id
   WHERE m.id = test.mid(p_msg);
$$;
-- A person's open item of a reason in a conversation.
CREATE FUNCTION test.item(p_who text, p_conv text, p_reason text) RETURNS uuid LANGUAGE sql VOLATILE AS $$
  SELECT k.id FROM public.chat_catchup k
   WHERE k.user_id = test.id(p_who) AND k.channel_id = test.ref(p_conv) AND k.reason = p_reason
     AND k.done_at IS NULL
   ORDER BY k.created_at DESC LIMIT 1
$$;
-- Done as p_who for one item, having seen p_seen: the op's answer.
CREATE FUNCTION test.done_seen(p_who text, p_item uuid, p_seen text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT public.chat_op_catchup_done(ARRAY[%L]::uuid[], ARRAY[%L]::uuid[])::text$q$,
    p_item, test.mid(p_seen)))
$$;
-- One person's counts for one conversation: 'unread/mentions/addressed/catchup', or 'none'.
CREATE FUNCTION test.counts(p_who text, p_conv text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(test.value_as(p_who, format(
    $q$SELECT concat_ws('/', unread, mentions, addressed, catchup) FROM public.chat_unread_counts(%L)
        WHERE channel_id = %L$q$, test.id('FW'), test.ref(p_conv))), 'none')
$$;
-- A person's Catch up total from chat_unread_counts and from chat_catchup_counts.
CREATE FUNCTION test.total(p_who text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(test.value_as(p_who, format(
    $q$SELECT coalesce(sum(catchup), 0)::text FROM public.chat_unread_counts(%L)$q$, test.id('FW'))), '?')
    || '=' || coalesce(test.value_as(p_who, format(
    $q$SELECT coalesce(sum(catchup), 0)::text FROM public.chat_catchup_counts(ARRAY[%L]::uuid[])$q$,
    test.id('FW'))), 'none')
$$;

DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('FA', format($q$SELECT public.chat_op_bootstrap(%L)$q$, test.id('FW')));
  v := test.as_user('FA', format($q$SELECT public.chat_op_create_channel(%L, 'Final', '', false, ARRAY[%L]::uuid[])$q$,
    test.id('FW'), test.id('FB')));
  PERFORM test.ok(v = 'ok 1', 'setup: FA makes the public channel FG with FB', v);
  INSERT INTO test.ids SELECT 'FG', id FROM public.chat_channels WHERE workspace_id = test.id('FW') AND name = 'Final';
  INSERT INTO test.ids SELECT n, test.mid(n)
    FROM unnest(ARRAY['R', 'r1', 'S', 'r2', 'Q', 'q1', 'q2', 'q3', 'mC', 'mL', 'w1', 'w2', 'u1',
                      'T', 't1', 'U', 'V', 't2', 'pr1']) n;
  -- Everyone's read mark before minute 0.
  UPDATE public.chat_members SET last_read_id = NULL, last_read_at = test.at(-1)
   WHERE channel_id = test.ref('FG');
END;
$$;

-- ── #9. Done on a chain whose newest reply was deleted ─────────────────────
DO $$
DECLARE
  v_item uuid;
BEGIN
  -- FB asks (R), FA replies r1, FA posts S at the top level, FA replies r2 and
  -- deletes it: FB's chain item stays on r2, and Catch up shows r1.
  PERFORM test.put('FG', 'FB', 'R', 1);
  PERFORM test.put('FG', 'FA', 'r1', 2, 'R');
  PERFORM test.put('FG', 'FA', 'S', 3);
  PERFORM test.put('FG', 'FA', 'r2', 4, 'R');
  UPDATE public.chat_messages SET deleted_at = now() WHERE id = test.mid('r2');
  v_item := test.item('FB', 'FG', 'reply');
  PERFORM test.ok(v_item IS NOT NULL
                  AND (SELECT message_id FROM public.chat_catchup WHERE id = v_item) = test.mid('r2'),
    'done: FB''s chain item is on the deleted r2');
  PERFORM test.ok(test.value_as('FB', format($q$SELECT message_id::text FROM public.chat_catchup_open(%L) WHERE id = %L$q$,
                    test.id('FW'), v_item)) = test.mid('r1')::text,
    'done: Catch up shows r1 in its place');
  PERFORM test.ok(test.done_seen('FB', v_item, 'r1') = '1',
    'done: Done having seen r1 closes it (S, outside the chain, lies between)', test.done_seen('FB', v_item, 'r1'));

  -- Negative: a live reply between what was seen and the deleted one keeps it open.
  PERFORM test.put('FG', 'FB', 'Q', 10);
  PERFORM test.put('FG', 'FA', 'q1', 11, 'Q');
  PERFORM test.put('FG', 'FA', 'q2', 12, 'Q');
  PERFORM test.put('FG', 'FA', 'q3', 13, 'Q');
  UPDATE public.chat_messages SET deleted_at = now() WHERE id = test.mid('q3');
  v_item := test.item('FB', 'FG', 'reply');
  PERFORM test.ok(test.done_seen('FB', v_item, 'q1') = '0',
    'done: having seen q1 leaves it open (q2, a live reply, lies between)');
  PERFORM test.ok(test.done_seen('FB', v_item, 'q2') = '1', 'done: having seen q2 closes it');
END;
$$;

-- ── #9 (reading). Reading the stream past a chain's deleted newest reply ───
DO $$
DECLARE
  v_item uuid;
  v text;
BEGIN
  -- FB asks (T), FA replies t1, posts U and V at the top level, replies t2 and
  -- deletes it. FB reads the stream up to U: the chain's live replies are all
  -- read (t1), so its item is covered, though V (not the chain's) lies after U.
  PERFORM test.put('FG', 'FB', 'T', 60);
  PERFORM test.put('FG', 'FA', 't1', 61, 'T');
  PERFORM test.put('FG', 'FA', 'U', 62);
  PERFORM test.put('FG', 'FA', 'V', 63);
  PERFORM test.put('FG', 'FA', 't2', 64, 'T');
  UPDATE public.chat_messages SET deleted_at = now() WHERE id = test.mid('t2');
  v_item := test.item('FB', 'FG', 'reply');
  v := test.as_user('FB', format($q$SELECT public.chat_op_mark_read(%L::uuid, %L::uuid)$q$, test.ref('FG'), test.mid('U')));
  PERFORM test.ok(v LIKE 'ok %' AND (SELECT done_how FROM public.chat_catchup WHERE id = v_item) = 'read',
    'read: reading past t1 covers the chain item on deleted t2 (V, outside the chain, lies between)', v);
END;
$$;

-- ── #9 (lines). An Every-message line whose newest message was deleted ─────
DO $$
DECLARE
  v_item uuid;
BEGIN
  PERFORM test.as_user('FB', format($q$SELECT public.chat_op_set_prefs(%L, 'all', NULL)$q$, test.ref('FG')));
  PERFORM test.put('FG', 'FA', 'w1', 20);
  -- FB's own message lies between: it isn't the line's.
  PERFORM test.put('FG', 'FB', 'u1', 21);
  PERFORM test.put('FG', 'FA', 'w2', 22);
  UPDATE public.chat_messages SET deleted_at = now() WHERE id = test.mid('w2');
  v_item := test.item('FB', 'FG', 'every_message');
  PERFORM test.ok(test.done_seen('FB', v_item, 'w1') = '1',
    'done: a line on deleted w2, seen at w1, closes (only FB''s own message lies between)');
  PERFORM test.as_user('FB', format($q$SELECT public.chat_op_set_prefs(%L, 'mentions', NULL)$q$, test.ref('FG')));
END;
$$;

-- ── #10 and #16. Counted where you read but aren't in ──────────────────────
DO $$
BEGIN
  -- FA @mentions FC in FG, which FC isn't in.
  PERFORM test.put('FG', 'FA', 'mC', 30, NULL, ARRAY['FC']);
  PERFORM test.ok(test.value_as('FC', format($q$SELECT count(*)::text FROM public.chat_catchup_open(%L) WHERE reason = 'mention'$q$,
                    test.id('FW'))) = '1',
    'count: Catch up lists FC''s mention in FG');
  PERFORM test.ok(test.counts('FC', 'FG') = '0/0/0/1',
    'count: chat_unread_counts gives FC a row for FG with its one open item', test.counts('FC', 'FG'));
  PERFORM test.ok(test.total('FC') = '1=1', 'count: chat_catchup_counts agrees (1)', test.total('FC'));

  -- FB leaves FG with a mention open: still listed, still counted.
  PERFORM test.put('FG', 'FA', 'mL', 31, NULL, ARRAY['FB']);
  UPDATE public.chat_members SET left_at = now() WHERE channel_id = test.ref('FG') AND user_id = test.id('FB');
  PERFORM test.ok(test.counts('FB', 'FG') LIKE '0/0/0/%' AND test.counts('FB', 'FG') <> '0/0/0/0',
    'count: FB, who left FG, keeps its open mention counted', test.counts('FB', 'FG'));
  PERFORM test.ok(split_part(test.total('FB'), '=', 1) = split_part(test.total('FB'), '=', 2),
    'count: chat_catchup_counts equals the sum of chat_unread_counts'' catchup', test.total('FB'));
  UPDATE public.chat_members SET left_at = NULL WHERE channel_id = test.ref('FG') AND user_id = test.id('FB');

  -- Only the caller's, only workspaces they read.
  PERFORM test.ok(test.value_as('FC', format($q$SELECT count(*)::text FROM public.chat_catchup_counts(ARRAY[%L, %L]::uuid[])$q$,
                    test.id('FW'), test.id('nowhere'))) = '1',
    'counts: a workspace the caller isn''t in is left out');
  PERFORM test.ok(CASE WHEN to_regprocedure('public.chat_catchup_counts(uuid[])') IS NULL
                    OR to_regprocedure('public.chat__covers_item(public.chat_messages, public.chat_catchup)') IS NULL
                  THEN false ELSE has_function_privilege('authenticated', 'public.chat_catchup_counts(uuid[])', 'EXECUTE')
                  AND NOT has_function_privilege('anon', 'public.chat_catchup_counts(uuid[])', 'EXECUTE')
                  AND NOT has_function_privilege('authenticated', 'public.chat__open_catchup_counts(uuid, uuid)', 'EXECUTE')
                  AND NOT has_function_privilege('authenticated', 'public.chat__covers_item(public.chat_messages, public.chat_catchup)', 'EXECUTE') END,
    'grants: chat_catchup_counts for signed-in people only; the helpers server-only');
END;
$$;

-- ── #11. Later holds the waiting email ─────────────────────────────────────
DO $$
DECLARE
  v_item uuid;
BEGIN
  -- FC's mention (mC) waits; FC has an app, not seen for two hours.
  INSERT INTO public.user_clients (id, user_id, surface, last_seen_at)
  VALUES (test.id('fc-client'), test.id('FC'), 'web', now() - interval '3 hours');
  v_item := test.item('FC', 'FG', 'mention');
  UPDATE public.chat_catchup SET created_at = now() - interval '2 hours', later_until = now() + interval '1 day'
   WHERE id = v_item;
  PERFORM public.chat__queue_waiting_emails(now());
  PERFORM test.ok((SELECT emailed_at IS NULL FROM public.chat_catchup WHERE id = v_item)
                  AND NOT EXISTS (SELECT 1 FROM public.email_outbox o
                                   WHERE o.kind = 'chat_waiting' AND o.to_user_id = test.id('FC')),
    'email: a mention put off with Later isn''t emailed as waiting');
  UPDATE public.chat_catchup SET later_until = now() - interval '1 minute' WHERE id = v_item;
  PERFORM public.chat__queue_waiting_emails(now());
  PERFORM test.ok((SELECT emailed_at IS NOT NULL FROM public.chat_catchup WHERE id = v_item),
    'email: once it''s back from Later, it is');
END;
$$;

-- ── #12. Undo within the wait keeps the push ───────────────────────────────
DO $$
DECLARE
  v_d uuid;
BEGIN
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
  VALUES (test.id('FB'), 'https://fcm.googleapis.com/fcm/send/db-test-final', repeat('k', 87), repeat('a', 22));
  INSERT INTO test.ids VALUES ('p1', test.mid('p1')), ('p2', test.mid('p2'));
  -- FA mentions FB (p1) through the op, so FA may undo its own delete.
  PERFORM test.as_user('FA', format($q$SELECT public.chat_op_send(%L::uuid, %L::uuid, %L::text, NULL::uuid)$q$,
    test.mid('p1'), test.ref('FG'), 'ping @FB'));
  UPDATE public.chat_messages SET mentioned_user_ids = ARRAY[test.id('FB')], created_at = test.at(40)
   WHERE id = test.mid('p1');
  IF NOT EXISTS (SELECT 1 FROM public.notice_deliveries WHERE message_id = test.mid('p1') AND user_id = test.id('FB')) THEN
    PERFORM public.chat__fan_out(m, c, m.author_id)
      FROM public.chat_messages m JOIN public.chat_channels c ON c.id = m.channel_id WHERE m.id = test.mid('p1');
  END IF;
  SELECT id INTO v_d FROM public.notice_deliveries WHERE message_id = test.mid('p1') AND user_id = test.id('FB');
  PERFORM test.ok(v_d IS NOT NULL, 'push: FB has an unsent push about p1');

  PERFORM test.as_user('FA', format($q$SELECT public.chat_op_delete(%L)$q$, test.mid('p1')));
  PERFORM test.ok((SELECT deleted_at IS NOT NULL FROM public.chat_messages WHERE id = test.mid('p1'))
                  AND EXISTS (SELECT 1 FROM public.notice_deliveries WHERE id = v_d AND pushed_at IS NULL),
    'push: deleting p1 holds the push rather than dropping it');
  PERFORM test.ok((SELECT body IS NULL FROM public.notice_deliveries WHERE id = v_d),
    'push: the held push keeps none of p1''s words');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.notice_deliveries__claim(500) c WHERE c.id = v_d),
    'push: a held push isn''t sent while the message is deleted');

  -- Undo after the push's own 8 s wait: it is due at once.
  UPDATE public.notice_deliveries SET created_at = now() - interval '9 seconds' WHERE id = v_d;
  PERFORM test.as_user('FA', format($q$SELECT public.chat_op_restore(%L)$q$, test.mid('p1')));
  PERFORM test.ok((SELECT deleted_at IS NULL FROM public.chat_messages WHERE id = test.mid('p1'))
                  AND (SELECT push_after <= now() FROM public.notice_deliveries WHERE id = v_d),
    'push: Undo releases it, due now');
  PERFORM test.ok((SELECT body FROM public.notice_deliveries WHERE id = v_d) LIKE '%ping%',
    'push: with p1''s words again', (SELECT body FROM public.notice_deliveries WHERE id = v_d));
  UPDATE public.notice_deliveries SET push_claimed_at = NULL WHERE id = v_d;
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.notice_deliveries__claim(500) c WHERE c.id = v_d),
    'push: and it is sent');

  -- Deleted for good: once Undo is over, the held push goes.
  PERFORM test.as_user('FA', format($q$SELECT public.chat_op_send(%L::uuid, %L::uuid, %L::text, NULL::uuid)$q$,
    test.mid('p2'), test.ref('FG'), 'again @FB'));
  UPDATE public.chat_messages SET mentioned_user_ids = ARRAY[test.id('FB')], created_at = test.at(41)
   WHERE id = test.mid('p2');
  IF NOT EXISTS (SELECT 1 FROM public.notice_deliveries WHERE message_id = test.mid('p2') AND user_id = test.id('FB')) THEN
    PERFORM public.chat__fan_out(m, c, m.author_id)
      FROM public.chat_messages m JOIN public.chat_channels c ON c.id = m.channel_id WHERE m.id = test.mid('p2');
  END IF;
  PERFORM test.as_user('FA', format($q$SELECT public.chat_op_delete(%L)$q$, test.mid('p2')));
  UPDATE public.chat_messages SET deleted_at = clock_timestamp() - interval '1 minute' WHERE id = test.mid('p2');
  PERFORM public.chat__blank_deleted(5000);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.notice_deliveries WHERE message_id = test.mid('p2')),
    'push: after the undo window the held push is dropped');
END;
$$;

-- ── #13. The D.I. channel: quiet counts, and none while ANW is off ─────────
DO $$
DECLARE
  v text;
BEGIN
  INSERT INTO public.workspace_features (workspace_id, feature) VALUES (test.id('FW'), 'anw')
  ON CONFLICT DO NOTHING;
  PERFORM public.anw__enable_workspace(test.id('FW'));
  INSERT INTO test.ids SELECT 'DI', id FROM public.chat_channels WHERE workspace_id = test.id('FW') AND anw_room;
  INSERT INTO test.ids VALUES ('e1', test.mid('e1')), ('e2', test.mid('e2'));
  UPDATE public.chat_members SET last_read_id = NULL, last_read_at = test.at(-1), notify_level = 'mentions'
   WHERE channel_id = test.ref('DI');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.chat_members WHERE channel_id = test.ref('DI') AND user_id = test.id('FB')),
    'room: FB is in the D.I. channel on the default level');
  -- FA writes to everyone there: quiet for FB.
  PERFORM test.put('DI', 'FA', 'e1', 50, NULL, '{}', true);
  v := test.counts('FB', 'DI');
  PERFORM test.ok(v = '1/0/0/0', 'room: an @everyone is unread but neither a mention nor addressed to FB', v);
  -- A mention of FB is.
  PERFORM test.put('DI', 'FA', 'e2', 51, NULL, ARRAY['FB']);
  v := test.counts('FB', 'DI');
  PERFORM test.ok(v = '2/1/1/1', 'room: a mention of FB counts', v);
  -- On Every message the room isn't quiet: the @everyone is a mention too.
  UPDATE public.chat_members SET notify_level = 'all' WHERE channel_id = test.ref('DI') AND user_id = test.id('FB');
  v := test.counts('FB', 'DI');
  PERFORM test.ok(v LIKE '2/2/2/%', 'room: on Every message, @everyone counts as it does elsewhere', v);
  UPDATE public.chat_members SET notify_level = 'mentions' WHERE channel_id = test.ref('DI') AND user_id = test.id('FB');
  -- ANW off: the channel counts nothing.
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('FW') AND feature = 'anw';
  v := test.counts('FB', 'DI');
  PERFORM test.ok(v = 'none', 'room: with ANW off the D.I. channel has no counts', v);
END;
$$;

-- ── #15. chat_unread_counts reads past the mark only ───────────────────────
DO $$
DECLARE
  v_plan text;
  r record;
BEGIN
  -- The mark without a message: everything after the read time (unchanged).
  UPDATE public.chat_members SET last_read_id = NULL, last_read_at = test.at(30)
   WHERE channel_id = test.ref('FG') AND user_id = test.id('FB');
  PERFORM test.ok(split_part(test.counts('FB', 'FG'), '/', 1) =
                    (SELECT count(*)::text FROM public.chat_messages m
                      WHERE m.channel_id = test.ref('FG') AND m.kind = 'message' AND m.deleted_at IS NULL
                        AND m.author_id <> test.id('FB') AND m.created_at > test.at(30)),
    'mark: a read time without a message counts what came after it', test.counts('FB', 'FG'));
  -- The plan: the stream index is ranged by (created_at, id), not just the channel.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', test.id('FB'), 'role', 'authenticated')::text, true);
  -- (No seq scan: the fixture's conversations are too small to be worth an index.)
  SET LOCAL enable_seqscan = off;
  v_plan := '';
  FOR r IN EXECUTE 'EXPLAIN (COSTS OFF) ' || regexp_replace(
      (SELECT prosrc FROM pg_proc WHERE oid = 'public.chat_unread_counts(uuid)'::regprocedure),
      'p_workspace_id', quote_literal(test.id('FW')) || '::uuid', 'g')
  LOOP
    v_plan := v_plan || r."QUERY PLAN" || E'\n';
  END LOOP;
  PERFORM test.ok(v_plan ~ 'Index Cond: [^\n]*ROW\((m\.)?created_at, (m\.)?id\) > ROW\(mi(_[0-9]+)?\.b_at',
    'mark: the messages past the read mark are an index range', v_plan);
  RESET enable_seqscan;
  PERFORM set_config('request.jwt.claims', '{}', true);
END;
$$;

-- ── #17, #18, #19. Indexes and the readable set ────────────────────────────
DO $$
BEGIN
  PERFORM test.ok(to_regclass('public.chat_messages_ws_author_idx') IS NOT NULL
                  AND to_regclass('public.chat_messages_events_delta_idx') IS NOT NULL,
    'indexes: distinct authors per workspace, and events by update time');
  PERFORM test.ok(position('chat__can_read_channel_as' IN
                    (SELECT prosrc FROM pg_proc WHERE oid = 'public.chat_catchup_open(uuid)'::regprocedure)) = 0,
    'catchup_open: no per-item access check');
  -- chat_people: FC sees FA and FB (authors and members where FC reads).
  PERFORM test.ok(test.value_as('FC', format($q$SELECT count(*)::text FROM public.chat_people(%L)
                    WHERE user_id IN (%L, %L, %L)$q$, test.id('FW'), test.id('FA'), test.id('FB'), test.id('FC'))) = '3',
    'people: FA, FB and FC');
  -- FX, in no conversation and no longer in the workspace, wrote once in a
  -- private conversation of FA's: FA sees FX (a former member), FC doesn't.
  PERFORM test.person('FX');
  INSERT INTO public.chat_channels (id, workspace_id, kind, name, is_private, created_by)
  VALUES (test.id('FP'), test.id('FW'), 'channel', 'Final private', true, test.id('FA'));
  INSERT INTO public.chat_members (channel_id, user_id, workspace_id)
  VALUES (test.id('FP'), test.id('FA'), test.id('FW'));
  -- Written while FX could (the write checks would refuse it now).
  SET LOCAL session_replication_role = replica;
  INSERT INTO public.chat_messages (id, workspace_id, channel_id, author_id, body, created_at)
  VALUES (test.mid('pr1'), test.id('FW'), test.id('FP'), test.id('FX'), 'old note', test.at(70));
  SET LOCAL session_replication_role = origin;
  PERFORM test.ok(test.value_as('FA', format($q$SELECT former::text FROM public.chat_people(%L) WHERE user_id = %L$q$,
                    test.id('FW'), test.id('FX'))) = 'true'
                  AND test.value_as('FC', format($q$SELECT count(*)::text FROM public.chat_people(%L) WHERE user_id = %L$q$,
                    test.id('FW'), test.id('FX'))) = '0',
    'people: an author only in a private conversation shows to its reader, not to others');
END;
$$;
