-- Chat CF-7 link previews (supabase/migrations/20261208204000_chat_link_previews.sql):
-- who may have a message previewed (chat_link_preview__targets), the
-- sender's removal (chat_op_remove_link_preview), "Show link previews for my
-- messages" (direct messages only), the fetch cap, and that the cache, the
-- ledger and the image bucket are the service's alone.
--
-- Cast: LO owns workspace LW (Duo); LA, LB and LC are members. LA opens the
-- direct message LD with LB; LC isn't in it. #general (LG) has everyone.

SELECT test.person(n) FROM unnest(ARRAY['LO', 'LA', 'LB', 'LC']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('LO');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('LW'), test.id('LO'), 'Previews');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT test.id('LW'), test.id(n), 'member' FROM unnest(ARRAY['LA', 'LB', 'LC']) AS n
ON CONFLICT (workspace_id, user_id) DO NOTHING;

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;
-- A message written straight in (an old created_at, so no sending limit).
CREATE FUNCTION test.put(p_conv text, p_who text, p_msg text, p_body text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.chat_messages (id, workspace_id, channel_id, author_id, body, created_at)
  VALUES (test.id('lp-msg:' || p_msg), test.id('LW'), test.ref(p_conv), test.id(p_who), p_body,
          '2026-10-01 09:00:00+00');
  INSERT INTO test.ids VALUES (p_msg, test.id('lp-msg:' || p_msg));
$$;
-- What the function would be told for p_who about the named messages: 'name:show' pairs, sorted.
CREATE FUNCTION test.targets(p_who text, p_names text[]) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(i.name || ':' || t.o_show::text, ',' ORDER BY i.name), '')
    FROM public.chat_link_preview__targets(test.id(p_who), ARRAY(SELECT test.ref(n) FROM unnest(p_names) n)) t
    JOIN test.ids i ON i.id = t.o_id
$$;

DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('LA', format($q$SELECT public.chat_op_bootstrap(%L)$q$, test.id('LW')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: #general exists', v);
  INSERT INTO test.ids SELECT 'LG', id FROM public.chat_channels
    WHERE workspace_id = test.id('LW') AND kind = 'channel' AND is_default;
  v := test.as_user('LA', format($q$SELECT public.chat_op_open_dm(%L, ARRAY[%L]::uuid[])$q$,
    test.id('LW'), test.id('LB')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: LA opens the direct message LD with LB', v);
  INSERT INTO test.ids SELECT 'LD', id FROM public.chat_channels
    WHERE workspace_id = test.id('LW') AND kind = 'dm';

  PERFORM test.put('LG', 'LA', 'g1', 'see https://example.com/a');
  PERFORM test.put('LG', 'LB', 'g2', 'see https://example.com/b');
  PERFORM test.put('LD', 'LA', 'd1', 'dm https://example.com/c');
  PERFORM test.put('LD', 'LB', 'd2', 'dm https://example.com/d');
END;
$$;

-- ── Who may have a message previewed ───────────────────────────────────────
SELECT test.ok(test.targets('LA', ARRAY['g1', 'g2', 'd1', 'd2']) = 'd1:true,d2:true,g1:true,g2:true',
  'targets: LA reads all four, each may show', test.targets('LA', ARRAY['g1', 'g2', 'd1', 'd2']));
SELECT test.ok(test.targets('LC', ARRAY['g1', 'g2', 'd1', 'd2']) = 'g1:true,g2:true',
  'targets: LC, outside the direct message, gets only #general''s messages',
  test.targets('LC', ARRAY['g1', 'g2', 'd1', 'd2']));
SELECT test.ok((SELECT o_body FROM public.chat_link_preview__targets(test.id('LA'), ARRAY[test.ref('g1')]))
  = 'see https://example.com/a', 'targets: the body comes back for the function to find the link in');
SELECT test.ok(test.targets('LC', ARRAY[]::text[]) = '', 'targets: no ids, no rows');
DO $$
DECLARE
  v text;
BEGIN
  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM * FROM public.chat_link_preview__targets(gen_random_uuid(),
      ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 51)));
    v := 'none';
  EXCEPTION WHEN OTHERS THEN
    v := SQLSTATE;
  END;
  RESET ROLE;
  PERFORM test.ok(v = '22023', 'targets: more than 50 ids is refused', v);
END;
$$;

-- ── "Show link previews for my messages" ───────────────────────────────────
SELECT test.ok(test.value_as('LB', $q$SELECT public.user_chat_prefs() ->> 'link_previews'$q$) = 'true',
  'prefs: link previews are on by default');
SELECT test.ok(test.as_user('LB', $q$SELECT public.user_op_set_chat_prefs('{"link_previews": false}')$q$) = 'ok 1',
  'prefs: LB turns link previews off');
SELECT test.ok(test.value_as('LB', $q$SELECT public.user_chat_prefs() ->> 'link_previews'$q$) = 'false',
  'prefs: the read says off');
SELECT test.ok(test.try('LB', $q$SELECT public.user_op_set_chat_prefs('{"link_previews": "no"}')$q$) LIKE '22023%',
  'prefs: the switch takes only on or off');
SELECT test.ok(test.targets('LA', ARRAY['g1', 'g2', 'd1', 'd2']) = 'd1:true,d2:false,g1:true,g2:true',
  'prefs: LB''s direct message loses its preview; LB''s channel message and LA''s keep theirs',
  test.targets('LA', ARRAY['g1', 'g2', 'd1', 'd2']));
SELECT test.as_op('LB', $q$UPDATE public.user_preferences SET link_previews = true WHERE user_id = auth.uid()$q$);
SELECT test.ok(test.value_as('LB', $q$SELECT public.user_chat_prefs() ->> 'link_previews'$q$) = 'true',
  'prefs: (as the op, a direct write by the owner goes through: the guard only stops client roles)');
SELECT test.as_user('LB', $q$SELECT public.user_op_set_chat_prefs('{"link_previews": false}')$q$);
SELECT test.as_user('LB', $q$UPDATE public.user_preferences SET link_previews = true WHERE user_id = auth.uid()$q$);
SELECT test.ok(test.value_as('LB', $q$SELECT public.user_chat_prefs() ->> 'link_previews'$q$) = 'false',
  'prefs: a client''s direct write leaves the switch as it was (op only)');

-- ── Removing a preview ─────────────────────────────────────────────────────
SELECT test.ok(test.try('LB', format($q$SELECT public.chat_op_remove_link_preview(%L)$q$, test.ref('g1')))
  LIKE '42501 Only the sender%', 'remove: LB can''t remove LA''s preview',
  test.try('LB', format($q$SELECT public.chat_op_remove_link_preview(%L)$q$, test.ref('g1'))));
SELECT test.ok(test.try('LC', format($q$SELECT public.chat_op_remove_link_preview(%L)$q$, test.ref('d1')))
  LIKE 'P0002%', 'remove: LC, who can''t read the direct message, is told it doesn''t exist');
SELECT test.ok(test.try(NULL, format($q$SELECT public.chat_op_remove_link_preview(%L)$q$, test.ref('g1')))
  LIKE '42501%', 'remove: signed out is refused');
SELECT test.ok(test.as_user('LA', format($q$SELECT public.chat_op_remove_link_preview(%L)$q$, test.ref('g1'))) = 'ok 1',
  'remove: LA removes the preview of her own message');
SELECT test.ok((SELECT link_preview_hidden_at IS NOT NULL AND edited_at IS NULL
                  FROM public.chat_messages WHERE id = test.ref('g1')),
  'remove: it is stored on the message, and the message isn''t marked edited');
SELECT test.ok(test.value_as('LB', format(
    $q$SELECT (link_preview_hidden_at IS NOT NULL)::text FROM public.chat_messages WHERE id = %L$q$, test.ref('g1'))) = 'true',
  'remove: other readers see the removal on the message');
SELECT test.ok(test.targets('LC', ARRAY['g1', 'g2']) = 'g1:false,g2:true',
  'remove: nobody is served the removed preview again');
SELECT test.ok(test.as_user('LA', format($q$SELECT public.chat_op_remove_link_preview(%L)$q$, test.ref('g1'))) = 'ok 1',
  'remove: removing again is a no-op');
UPDATE public.chat_messages SET deleted_at = now() WHERE id = test.ref('g2');
SELECT test.ok(test.try('LB', format($q$SELECT public.chat_op_remove_link_preview(%L)$q$, test.ref('g2')))
  LIKE 'P0002%', 'remove: a deleted message has no preview to remove');
SELECT test.ok(test.targets('LA', ARRAY['g2']) = 'g2:false', 'targets: a deleted message shows none');

-- ── The fetch caps ─────────────────────────────────────────────────────────
DO $$
DECLARE
  v_user uuid := test.id('LC');
  v_other uuid := test.id('LB');
  v_ws uuid := test.id('LW');
  v_ok int := 0;
  v_last text;
  v_busy text;
  v_bad text;
BEGIN
  SET LOCAL ROLE service_role;
  FOR i IN 1..30 LOOP
    IF public.chat_link_preview__rate_check(v_user, v_ws) = 'ok' THEN v_ok := v_ok + 1; END IF;
  END LOOP;
  v_last := public.chat_link_preview__rate_check(v_user, v_ws);
  RESET ROLE;
  PERFORM test.ok(v_ok = 30, 'cap: 30 page reads a minute go through', v_ok::text);
  PERFORM test.ok(v_last = 'rate_limited', 'cap: the 31st in the minute is refused', v_last);
  PERFORM test.ok((SELECT count(*) FROM public.chat_link_preview_fetches WHERE user_id = test.id('LC')) = 30,
    'cap: a refused read isn''t recorded');

  -- The workspace's hour: 300 reads by its people (older than a minute), then
  -- anyone's next read there is refused, a person under their own cap included.
  INSERT INTO public.chat_link_preview_fetches (user_id, workspace_id, created_at)
  SELECT test.id('LA'), test.id('LW'), now() - interval '10 minutes' FROM generate_series(1, 270);
  SET LOCAL ROLE service_role;
  v_busy := public.chat_link_preview__rate_check(v_other, v_ws);
  BEGIN
    v_bad := public.chat_link_preview__rate_check(v_other, NULL);
  EXCEPTION WHEN invalid_parameter_value THEN
    v_bad := '22023';
  END;
  RESET ROLE;
  PERFORM test.ok(v_busy = 'workspace_busy', 'cap: 300 reads an hour in one workspace, then nobody there reads more', v_busy);
  PERFORM test.ok((SELECT count(*) FROM public.chat_link_preview_fetches WHERE user_id = test.id('LB')) = 0,
    'cap: the refused read isn''t recorded');
  PERFORM test.ok(v_bad = '22023', 'cap: a read with no workspace is refused', v_bad);
END;
$$;

-- ── The service's alone ────────────────────────────────────────────────────
SELECT test.ok(NOT has_function_privilege(r, 'public.chat_link_preview__targets(uuid, uuid[])', 'execute')
               AND NOT has_function_privilege(r, 'public.chat_link_preview__rate_check(uuid, uuid)', 'execute'),
  'grants: ' || r || ' can''t call the function''s helpers')
  FROM unnest(ARRAY['anon', 'authenticated']) r;
SELECT test.ok(has_function_privilege('service_role', 'public.chat_link_preview__targets(uuid, uuid[])', 'execute')
               AND has_function_privilege('service_role', 'public.chat_link_preview__rate_check(uuid, uuid)', 'execute'),
  'grants: the service calls both helpers');
SELECT test.ok(has_function_privilege('authenticated', 'public.chat_op_remove_link_preview(uuid)', 'execute')
               AND NOT has_function_privilege('anon', 'public.chat_op_remove_link_preview(uuid)', 'execute'),
  'grants: a signed-in person may call the remove op, anon may not');
SELECT test.ok(NOT has_table_privilege(r, 'public.' || t, 'select')
               AND NOT has_table_privilege(r, 'public.' || t, 'insert'),
  'grants: ' || r || ' can''t read or write ' || t)
  FROM unnest(ARRAY['anon', 'authenticated']) r,
       unnest(ARRAY['chat_link_previews', 'chat_link_preview_fetches']) t;
INSERT INTO public.chat_link_previews (url_hash, ok, preview, expires_at)
VALUES (repeat('a', 64), true, '{"title": "Hi"}', now() + interval '1 day');
SELECT test.ok(test.value_as('LA', $q$SELECT count(*)::text FROM public.chat_link_previews$q$)
  LIKE 'ERROR permission denied%', 'cache: a signed-in person can''t read it');
SELECT test.ok(test.try('LA', $q$INSERT INTO public.chat_link_previews (url_hash, ok, expires_at)
    VALUES (repeat('b', 64), true, now())$q$) LIKE '42501%', 'cache: a signed-in person can''t write it');
DO $$
DECLARE
  v text := 'none';
BEGIN
  BEGIN
    INSERT INTO public.chat_link_previews (url_hash, ok, expires_at)
    VALUES ('https://example.com/a', true, now());
  EXCEPTION WHEN check_violation THEN
    v := '23514';
  END;
  PERFORM test.ok(v = '23514', 'cache: the key is a SHA-256 hex, never a URL', v);
END;
$$;
SELECT test.ok((SELECT NOT public FROM storage.buckets WHERE id = 'chat-link-previews'),
  'bucket: the image bucket is private');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                             AND coalesce(qual, '') || coalesce(with_check, '') LIKE '%chat-link-previews%'),
  'bucket: no client policy names it');
