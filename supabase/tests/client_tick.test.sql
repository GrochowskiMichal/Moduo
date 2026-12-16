-- DP-5 · client_tick (specs/data-plane.md AC9, Assumption 8): the leader tab's
-- one request a minute. It answers what the five separate calls answer
-- (user_op_client_seen, chat_now, focus_claims, anw_workspace_enabled and the
-- held-notices count), each part under its own check, and records the client
-- as seen. A hidden leader asks only for the stamp. The keep-20 trim runs
-- only when a client is new.
--
-- Cast: O owns W; A and B are members; X is in another workspace W2; C is a
-- member with many apps. PM is a project O, A and B see; TA is A's task in it.
-- B focuses on TA and has a status; ANW is on in W; Focus holds two of A's
-- notices. K is an API key in W.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'B', 'C', 'X']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'Acme'),
  (test.id('W2'), test.id('X'), 'Elsewhere');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT test.id('W'), test.id(n), 'member' FROM unnest(ARRAY['A', 'B', 'C']) AS n
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by)
VALUES (test.id('K'), test.id('W'), 'Claude Desktop', 'mdo_test', md5('db-test-key-dp5-client-tick'),
        '{"chat": "view", "tasks": "view"}'::jsonb, test.id('A'));
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('PM'), test.id('W'), test.id('O'), 'O, A and B', false, '0001');
DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id = test.id('PM');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'bucket', test.id('PM'), 'member', test.id('A'), 'edit', test.id('O')),
       (test.id('W'), 'bucket', test.id('PM'), 'member', test.id('B'), 'edit', test.id('O'));
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('A', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('TA'), 'title', 'Draft the pitch', 'bucket_id', test.id('PM'))));
  PERFORM test.ok(v LIKE 'ok %', 'setup: A makes TA in PM', v);
  v := test.as_user('B', $q$SELECT public.user_op_set_status('{"emoji": "🚆", "text": "Commuting", "preset": "commuting"}'::jsonb)$q$);
  PERFORM test.ok(v LIKE 'ok %', 'setup: B sets a status', v);
END;
$$;
-- B is focusing on TA right now.
INSERT INTO public.focus_runs (workspace_id, user_id, status, mode, phase, phase_started_at, phase_seconds,
                               now_task_id, device_id, seen_at)
VALUES (test.id('W'), test.id('B'), 'running', 'pomodoro', 'work', now() - interval '5 minutes', 1500,
        test.id('TA'), 'db-test-device', now());
-- ANW is on in W.
INSERT INTO public.workspace_features (workspace_id, feature, note)
VALUES (test.id('W'), 'anw', 'client_tick.test.sql')
ON CONFLICT (workspace_id, feature) DO NOTHING;
-- Four of A's notices: Focus holds two that are still open.
INSERT INTO public.notice_deliveries (id, user_id, workspace_id, kind, title)
SELECT test.id('nd' || i), test.id('A'), test.id('W'), 'reminder', 'Reminder ' || i FROM generate_series(1, 4) AS i;
UPDATE public.notice_deliveries SET held_for_focus = true WHERE id IN (test.id('nd1'), test.id('nd2'), test.id('nd3'));
UPDATE public.notice_deliveries SET acked_at = now() WHERE id = test.id('nd3');

-- One tick as someone, as text (an error reads 'ERROR …').
CREATE FUNCTION test.tick(p_who text, p_client text, p_surface text, p_active boolean, p_shown boolean, p_ws text)
RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT test.value_as(p_who, format($q$SELECT public.client_tick(%L, %L, %L, %L, %L)::text$q$,
    test.id(p_client), p_surface, p_active, p_shown, CASE WHEN p_ws IS NOT NULL THEN test.id(p_ws) END))
$$;
-- The same call through test.try, for refusals ('<sqlstate> <message>').
CREATE FUNCTION test.tick_try(p_who text, p_client text, p_surface text) RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT test.try(p_who, format($q$SELECT public.client_tick(%L, %L, true, true, %L)$q$,
    test.id(p_client), p_surface, test.id('W')))
$$;
-- What the separate calls answer, as the same person.
CREATE FUNCTION test.alone(p_who text, p_ws text, p_part text) RETURNS jsonb LANGUAGE sql VOLATILE AS $$
  SELECT (test.value_as(p_who, CASE p_part
    WHEN 'now' THEN format($q$SELECT public.chat_now(%L)::text$q$, test.id(p_ws))
    WHEN 'claims' THEN format($q$SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)::text FROM public.focus_claims(%L) c$q$, test.id(p_ws))
    WHEN 'anw' THEN format($q$SELECT to_jsonb(public.anw_workspace_enabled(%L))::text$q$, test.id(p_ws))
    WHEN 'held' THEN $q$SELECT to_jsonb(count(*))::text FROM public.notice_deliveries WHERE held_for_focus AND acked_at IS NULL$q$
  END))::jsonb
$$;

-- ── Grants ──────────────────────────────────────────────────────────────────
DO $$
BEGIN
  PERFORM test.ok(
    has_function_privilege('authenticated', 'public.client_tick(uuid, text, boolean, boolean, uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.client_tick(uuid, text, boolean, boolean, uuid)', 'EXECUTE'),
    'grants: signed-in people may tick, anon may not');
  PERFORM test.ok(
    (SELECT p.prosecdef AND p.provolatile = 'v' FROM pg_proc p
      WHERE p.oid = 'public.client_tick(uuid, text, boolean, boolean, uuid)'::regprocedure),
    'shape: a volatile definer function (it stamps the client)');
  PERFORM test.ok(
    has_function_privilege('authenticated', 'public.user_op_client_seen(uuid, text, boolean)', 'EXECUTE'),
    'old builds: user_op_client_seen stays');
END;
$$;

-- ── The tick answers what the five calls answer ─────────────────────────────
DO $$
DECLARE
  v jsonb;
  p text;
BEGIN
  v := test.tick('A', 'cA', 'web', true, true, 'W')::jsonb;
  FOREACH p IN ARRAY ARRAY['now', 'claims', 'anw', 'held'] LOOP
    PERFORM test.ok(v -> p = test.alone('A', 'W', p),
      format('A''s tick: %s is what the call alone answers', p), format('%s vs %s', v -> p, test.alone('A', 'W', p)));
  END LOOP;
  PERFORM test.ok(
    v -> 'claims' @> jsonb_build_array(jsonb_build_object('user_id', test.id('B'), 'task_id', test.id('TA')))
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(v -> 'now') e
                 WHERE e ->> 'user_id' = test.id('B')::text AND (e ->> 'focusing')::boolean)
    AND v -> 'anw' = 'true'::jsonb AND v -> 'held' = '2'::jsonb,
    'A''s tick carries B on TA, B focusing, ANW on and two held notices', v::text);

  -- Each part keeps its own check: someone outside W hears nothing about it.
  v := test.tick('X', 'cX', 'web', true, true, 'W')::jsonb;
  FOREACH p IN ARRAY ARRAY['now', 'claims', 'anw', 'held'] LOOP
    PERFORM test.ok(v -> p = test.alone('X', 'W', p),
      format('X''s tick about W: %s is what the call alone answers', p), format('%s vs %s', v -> p, test.alone('X', 'W', p)));
  END LOOP;
  PERFORM test.ok(v -> 'now' = '[]'::jsonb AND v -> 'claims' = '[]'::jsonb AND v -> 'anw' = 'false'::jsonb
                  AND v -> 'held' = '0'::jsonb,
    'someone outside W: nobody, no claims, ANW off, nothing held', v::text);

  -- B's own run is not a claim B hears about.
  v := test.tick('B', 'cB', 'web', true, true, 'W')::jsonb;
  PERFORM test.ok(v -> 'claims' = test.alone('B', 'W', 'claims') AND v -> 'claims' = '[]'::jsonb,
    'B''s tick: no claim of B''s own', v::text);
END;
$$;

-- ── The held count follows the notices' read rules ──────────────────────────
-- Focus also holds two notices A can no longer read: one about a task in a
-- project only O sees, one about a private channel A isn't in.
DO $$
DECLARE
  v text;
BEGIN
  INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position)
  VALUES (test.id('PO'), test.id('W'), test.id('O'), 'O alone', false, '0002');
  DELETE FROM public.resource_grants WHERE resource_type = 'bucket' AND resource_id = test.id('PO');
  v := test.as_user('O', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('TO'), 'title', 'Board notes', 'bucket_id', test.id('PO'))));
  PERFORM test.ok(v LIKE 'ok %', 'setup: O makes TO in a project of O''s own', v);
  INSERT INTO public.chat_channels (id, workspace_id, kind, name, is_private, created_by)
  VALUES (test.id('CO'), test.id('W'), 'channel', 'board-only', true, test.id('O'));
  INSERT INTO public.notice_deliveries (id, user_id, workspace_id, kind, title, task_id, channel_id) VALUES
    (test.id('nd5'), test.id('A'), test.id('W'), 'reminder', 'About TO', test.id('TO'), NULL),
    (test.id('nd6'), test.id('A'), test.id('W'), 'chat_message', 'About CO', NULL, test.id('CO'));
  UPDATE public.notice_deliveries SET held_for_focus = true WHERE id IN (test.id('nd5'), test.id('nd6'));
  PERFORM test.ok(
    (SELECT count(*) = 4 FROM public.notice_deliveries
      WHERE user_id = test.id('A') AND held_for_focus AND acked_at IS NULL),
    'setup: Focus holds four open notices of A''s, two about things A can''t see');
  v := test.tick('A', 'cA', 'web', true, true, 'W');
  PERFORM test.ok(v::jsonb -> 'held' = '2'::jsonb AND v::jsonb -> 'held' = test.alone('A', 'W', 'held'),
    'held: a notice about a task or channel A can''t see isn''t counted, as RLS has it', v);
END;
$$;

-- ── It records the client as seen, as user_op_client_seen does ──────────────
DO $$
DECLARE
  v jsonb;
  r public.user_clients;
BEGIN
  SELECT * INTO r FROM public.user_clients WHERE id = test.id('cA');
  PERFORM test.ok(r.user_id = test.id('A') AND r.surface = 'web' AND r.last_seen_at = now()
                  AND r.last_active_at = now(),
    'the tick stamps the client for the person in the session, active when it has their attention');

  v := test.tick('A', 'cA', 'web', true, true, 'W')::jsonb;
  PERFORM test.ok(v -> 'seen' ?& ARRAY['id', 'surface', 'last_seen_at', 'last_active_at', 'latest']
                  AND v -> 'seen' ->> 'id' = test.id('cA')::text AND (v -> 'seen' ->> 'latest')::boolean,
    'seen: the same answer as user_op_client_seen, and this client rings', v::text);

  -- A newer active app takes the ring; the web tab, not active, no longer has it.
  v := test.tick('A', 'cA2', 'desktop', true, false, NULL)::jsonb;
  PERFORM test.ok((v -> 'seen' ->> 'latest')::boolean, 'the most recently active open client rings', v::text);
  UPDATE public.user_clients SET last_active_at = now() - interval '1 minute' WHERE id = test.id('cA');
  v := test.tick('A', 'cA', 'web', false, true, 'W')::jsonb;
  PERFORM test.ok(NOT (v -> 'seen' ->> 'latest')::boolean
                  AND (SELECT last_active_at FROM public.user_clients WHERE id = test.id('cA')) = now() - interval '1 minute',
    'a tick without attention stamps seen only and leaves the ring where it is', v::text);
  PERFORM test.ok(
    test.value_as('A', format($q$SELECT (public.user_op_client_seen(%L, 'web', false) ->> 'latest')$q$, test.id('cA'))) = 'false',
    'old builds: user_op_client_seen agrees on which client rings');
END;
$$;

-- ── A hidden leader asks only for the stamp; no workspace, no workspace parts ──
DO $$
DECLARE
  v jsonb;
BEGIN
  v := test.tick('A', 'cA', 'web', false, false, 'W')::jsonb;
  PERFORM test.ok(v ? 'seen' AND NOT (v ?| ARRAY['now', 'claims', 'anw', 'held']),
    'hidden: the tick carries only the stamp', v::text);
  v := test.tick('A', 'cA', 'web', false, true, NULL)::jsonb;
  PERFORM test.ok(v ? 'seen' AND v -> 'held' = '2'::jsonb AND NOT (v ?| ARRAY['now', 'claims', 'anw']),
    'no workspace open: the stamp and the held count only', v::text);
END;
$$;

-- ── Refusals ────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.tick_try('A', 'cB', 'web');
  PERFORM test.ok(v LIKE '22023 Unknown client%' AND (SELECT user_id FROM public.user_clients WHERE id = test.id('cB')) = test.id('B'),
    'someone else''s client id is refused (the app mints a new one) and the row stays B''s', v);
  v := test.tick_try('A', 'cA3', 'phone');
  PERFORM test.ok(v LIKE '22023%', 'an unknown surface is refused', v);
  v := test.as_key('K', format($q$SELECT public.client_tick(%L, 'web', true, true, %L)$q$, test.id('cK'), test.id('W')));
  PERFORM test.ok(v LIKE '42501%', 'a key has no session to stamp: refused', v);
END;
$$;

-- ── Twenty apps per person, trimmed only when a new one arrives ─────────────
INSERT INTO public.user_clients (id, user_id, surface, last_seen_at)
SELECT test.id('cc' || i), test.id('C'), 'web', now() - make_interval(mins => i) FROM generate_series(1, 22) AS i;
DO $$
BEGIN
  PERFORM test.tick('C', 'cc1', 'web', false, true, 'W');
  PERFORM test.ok((SELECT count(*) FROM public.user_clients WHERE user_id = test.id('C')) = 22,
    'a known client''s stamp deletes nothing');
  PERFORM test.as_user('C', format($q$SELECT public.user_op_client_seen(%L, 'web', false)$q$, test.id('cc2')));
  PERFORM test.ok((SELECT count(*) FROM public.user_clients WHERE user_id = test.id('C')) = 22,
    'old builds: user_op_client_seen on a known client deletes nothing either');
  PERFORM test.tick('C', 'ccnew', 'web', false, true, 'W');
  PERFORM test.ok((SELECT count(*) FROM public.user_clients WHERE user_id = test.id('C')) = 20
                  AND EXISTS (SELECT 1 FROM public.user_clients WHERE id = test.id('ccnew'))
                  AND NOT EXISTS (SELECT 1 FROM public.user_clients WHERE id IN (test.id('cc21'), test.id('cc22'))),
    'a new client keeps the twenty most recently seen');
  PERFORM test.ok((SELECT count(*) FROM public.user_clients WHERE user_id = test.id('A')) = 2,
    'another person''s apps are untouched');
END;
$$;
