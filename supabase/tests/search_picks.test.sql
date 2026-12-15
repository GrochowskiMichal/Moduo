-- SN-12: Search learns (specs/search-and-new.md AC16; Assumption 11).
-- "picks rank after exact titles, reset clears".
--
--   search_picks (user_id, workspace_id, query_key, entity_type, entity_id,
--                 picks, last_at): owner-only, read-only to clients.
--   search_op_record_pick(ws, query, type, id)  the bar's pick after typing
--   search_op_clear_picks()                     "Reset what Search learned"
--   search_all's learned band                   after exact titles
--
-- Cast: O owns workspaces W and W2; A and B are members of W, A of W2 too;
-- X is outside. Notes are shared with W unless a case says otherwise.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'B', 'X']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
-- B's name is a query too: a message's title is its author, never an exact title.
UPDATE public.profiles SET display_name = 'Wombat' WHERE id = test.id('B');
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'Picks W'),
  (test.id('W2'), test.id('O'), 'Picks W2');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('A'), 'member'),
  (test.id('W'), test.id('B'), 'member'),
  (test.id('W2'), test.id('A'), 'member');

-- "Wombat" is an exact title for the query "wombat"; the rest match it by a
-- word start. WB is the oldest, so it ranks last until someone picks it.
INSERT INTO test.notes_in (id, workspace_id, created_by, title, body_text, updated_at) VALUES
  (test.id('WX'), test.id('W'), test.id('O'), 'Wombat', '', now() - interval '20 days'),
  (test.id('WP'), test.id('W'), test.id('O'), 'Wombat plan', '', now()),
  (test.id('WN'), test.id('W'), test.id('O'), 'Wombat notes', '', now() - interval '1 day'),
  (test.id('WB'), test.id('W'), test.id('O'), 'Wombat budget', '', now() - interval '60 days'),
  (test.id('NP'), test.id('W'), test.id('O'), 'Wombat private', '', now()),
  (test.id('M1'), test.id('W2'), test.id('O'), 'Wombat elsewhere', '', now());
DELETE FROM public.resource_grants WHERE resource_type = 'note'
  AND resource_id IN (SELECT id FROM public.notes WHERE workspace_id IN (test.id('W'), test.id('W2')));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
SELECT n.workspace_id, 'note', n.id, 'workspace', NULL, 'view', test.id('O')
  FROM public.notes n
 WHERE n.workspace_id IN (test.id('W'), test.id('W2')) AND n.id <> test.id('NP');

INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by) VALUES
  (test.id('KA'), test.id('W'), 'A notes', 'mdo_kp', md5('db-test-kp'), '{"notes": "view"}'::jsonb, test.id('A'));

-- Record a pick as a person; the op's answer as text.
CREATE FUNCTION test.pick_as(p_who text, p_ws text, p_query text, p_type text, p_item text) RETURNS text
LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format($q$SELECT public.search_op_record_pick(%L, %L, %L, %L)::text$q$,
                                     test.id(p_ws), p_query, p_type, test.id(p_item)))
$$;

-- What the table holds for someone (read as the test's superuser).
CREATE FUNCTION test.picks_held(p_who text, p_ws text DEFAULT NULL) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM public.search_picks p
   WHERE p.user_id = test.id(p_who) AND (p_ws IS NULL OR p.workspace_id = test.id(p_ws))
$$;

-- search_all's note rows for a query, as a person, in order.
CREATE FUNCTION test.found_as(p_who text, p_query text) RETURNS uuid[] LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT coalesce(array_agg(h.entity_id ORDER BY o), '{}')::text
         FROM public.search_all(%L, %L, ARRAY['note']) WITH ORDINALITY AS h(entity_type, entity_id, title,
              context, snippet, icon, match, rank, updated_at, archived, score, type_total, top, o)$q$,
    test.id('W'), p_query))::uuid[]
$$;

CREATE TABLE test.said (k text PRIMARY KEY, v text);

-- ── Shape and access ─────────────────────────────────────────────────────────

SELECT test.ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.search_picks'::regclass),
  'search_picks has RLS on');
SELECT test.ok(has_table_privilege('authenticated', 'public.search_picks', 'SELECT')
           AND NOT has_table_privilege('authenticated', 'public.search_picks', 'INSERT')
           AND NOT has_table_privilege('authenticated', 'public.search_picks', 'UPDATE')
           AND NOT has_table_privilege('authenticated', 'public.search_picks', 'DELETE')
           AND NOT has_table_privilege('anon', 'public.search_picks', 'SELECT'),
  'people may only read the table; every write goes through the ops; anon gets nothing');

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.search_op_record_pick(uuid, text, text, uuid)',
                           'public.search_op_clear_picks()',
                           'public.search__fold(text)',
                           'public.search__pick_key(text)',
                           'public.search__picked(integer, timestamptz)'] LOOP
    PERFORM test.ok(has_function_privilege('authenticated', f, 'EXECUTE')
                AND has_function_privilege('service_role', f, 'EXECUTE')
                AND NOT has_function_privilege('anon', f, 'EXECUTE'),
      format('%s: authenticated and service_role, never anon', f));
  END LOOP;
END;
$$;

SELECT test.ok(EXISTS (SELECT 1 FROM pg_constraint c
                        WHERE c.conrelid = 'public.search_picks'::regclass AND c.contype = 'f'
                          AND c.confrelid = 'public.profiles'::regclass AND c.confdeltype = 'c')
           AND EXISTS (SELECT 1 FROM pg_constraint c
                        WHERE c.conrelid = 'public.search_picks'::regclass AND c.contype = 'f'
                          AND c.confrelid = 'public.workspaces'::regclass AND c.confdeltype = 'c'),
  'a row goes with its person and with its workspace (ON DELETE CASCADE)');

DO $$
DECLARE
  v_def text := pg_get_functiondef('public.search_all(uuid, text, text[], integer, text, uuid, jsonb)'::regprocedure);
BEGIN
  PERFORM test.ok(position('search__frecency' IN v_def) > 0 AND position('search__picked' IN v_def) > 0,
    'search_all keeps both personal terms (GS-8, SN-12)');
  PERFORM test.ok(NOT (SELECT prosecdef FROM pg_proc
                        WHERE oid = 'public.search_all(uuid, text, text[], integer, text, uuid, jsonb)'::regprocedure),
    'search_all stays SECURITY INVOKER (GS-3)');
END;
$$;

-- ── The key: a query's first three folded letters ────────────────────────────

SELECT test.ok(public.search__pick_key('Wombat budget') = 'wom'
           AND public.search__pick_key('  WÓMB ') = 'wom'
           AND public.search__pick_key('Zażółć') = 'zaz'
           AND public.search__pick_key('ab') = 'ab'
           AND public.search__pick_key('a') IS NULL
           AND public.search__pick_key('   ') IS NULL
           AND public.search__pick_key(NULL) IS NULL,
  'the key is the first three letters, unaccented and in lower case; none under two');
SELECT test.ok(public.search__fold('  Wómbat   Plan ') = 'wombat plan'
           AND public.search__fold('"Wombat"') = 'wombat'
           AND public.search__fold('E-mail, draft!') = 'e mail draft'
           AND public.search__pick_key('"wombat"') = 'wom',
  'folding unaccents, lowers, reads punctuation as spaces and collapses them');

-- ── Recording a pick ─────────────────────────────────────────────────────────

INSERT INTO test.said VALUES ('WB', test.pick_as('A', 'W', 'Wombat', 'note', 'WB'));
SELECT test.ok((SELECT v FROM test.said WHERE k = 'WB') = 'true'
           AND (SELECT query_key FROM public.search_picks
                 WHERE user_id = test.id('A') AND entity_id = test.id('WB')) = 'wom',
  'opening a result after typing records it under the query''s first letters');
SELECT test.pick_as('A', 'W', 'womb', 'note', 'WB');
SELECT test.ok((SELECT picks FROM public.search_picks
                 WHERE user_id = test.id('A') AND entity_id = test.id('WB')) = 2
           AND test.picks_held('A', 'W') = 1,
  'the same letters again count again on the same row');

INSERT INTO test.said VALUES ('NP', test.pick_as('A', 'W', 'wombat', 'note', 'NP'));
SELECT test.ok((SELECT v FROM test.said WHERE k = 'NP') = 'false'
           AND NOT EXISTS (SELECT 1 FROM public.search_picks WHERE entity_id = test.id('NP')),
  'an item you can''t see is never recorded');
INSERT INTO test.said VALUES ('M1', test.pick_as('A', 'W', 'wombat', 'note', 'M1'));
SELECT test.ok((SELECT v FROM test.said WHERE k = 'M1') = 'false',
  'an item from another workspace isn''t recorded under this one');
-- Chat: General (everyone), a private channel with A alone, a message in each.
DO $$
BEGIN
  PERFORM test.ok(test.as_user('A', format($q$SELECT public.chat_op_bootstrap(%L)$q$, test.id('W'))) LIKE 'ok %',
    'setup: General exists');
  PERFORM test.ok(test.as_user('A', format(
    $q$SELECT public.chat_op_create_channel(%L, 'wombat-den', '', true, '{}'::uuid[])$q$, test.id('W'))) LIKE 'ok %',
    'setup: A makes a private channel alone');
  PERFORM test.ok(test.as_user('B', format(
    $q$SELECT public.chat_op_send(%L::uuid, (SELECT id FROM public.chat_channels WHERE workspace_id = %L AND is_default AND kind = 'channel'), 'wombat sighting', NULL::uuid)$q$,
    test.id('MG'), test.id('W'))) LIKE 'ok %', 'setup: B (called Wombat) says something in General');
  PERFORM test.ok(test.as_user('A', format(
    $q$SELECT public.chat_op_send(%L::uuid, (SELECT id FROM public.chat_channels WHERE workspace_id = %L AND name = 'wombat-den'), 'wombat secret', NULL::uuid)$q$,
    test.id('MP'), test.id('W'))) LIKE 'ok %', 'setup: A says something in the private channel');
END;
$$;
INSERT INTO test.said VALUES
  ('MG', test.pick_as('B', 'W', 'wombat', 'chat_message', 'MG')),
  ('MP', test.pick_as('B', 'W', 'wombat', 'chat_message', 'MP')),
  ('MPA', test.pick_as('A', 'W', 'wombat', 'chat_message', 'MP')),
  ('MW2', test.value_as('A', format($q$SELECT public.search_op_record_pick(%L, 'wombat', 'chat_message', %L)::text$q$,
                                   test.id('W2'), test.id('MG'))));
INSERT INTO test.said
SELECT 'CP' || w, test.value_as(w, format($q$SELECT public.search_op_record_pick(%L, 'wombat', 'chat_channel', %L)::text$q$,
                                         test.id('W'), c.id))
  FROM public.chat_channels c, unnest(ARRAY['A', 'B']) AS w
 WHERE c.workspace_id = test.id('W') AND c.name = 'wombat-den';
SELECT test.ok((SELECT v FROM test.said WHERE k = 'MG') = 'true' AND (SELECT v FROM test.said WHERE k = 'MPA') = 'true'
           AND (SELECT v FROM test.said WHERE k = 'CPA') = 'true',
  'a message or a conversation you can read is recorded',
  (SELECT string_agg(k || '=' || v, ' ') FROM test.said));
SELECT test.ok((SELECT v FROM test.said WHERE k = 'MP') = 'false' AND (SELECT v FROM test.said WHERE k = 'CPB') = 'false',
  'a private conversation you aren''t in, or its message, is never recorded');
SELECT test.ok((SELECT v FROM test.said WHERE k = 'MW2') = 'false',
  'a message isn''t recorded under another workspace');
DELETE FROM public.search_picks WHERE user_id IN (test.id('A'), test.id('B')) AND entity_type LIKE 'chat%';
SELECT test.ok(test.pick_as('X', 'W', 'wombat', 'note', 'WP') = 'false' AND test.picks_held('X') = 0,
  'an outsider records nothing');
SELECT test.ok(test.pick_as('A', 'W', 'wombat', 'nonsense', 'WP') = 'false',
  'an unknown type records nothing');
SELECT test.ok(test.pick_as('A', 'W', 'w', 'note', 'WP') = 'false',
  'a one-letter query teaches nothing');

SELECT test.as_key('KA', format($q$SELECT public.search_op_record_pick(%L, 'wombat', 'note', %L)$q$,
                                test.id('W'), test.id('WN')));
SELECT test.ok(NOT EXISTS (SELECT 1 FROM public.search_picks WHERE entity_id = test.id('WN')),
  'an API key''s pick is never recorded, not even for its person');

SELECT test.ok(test.try('A', format($q$INSERT INTO public.search_picks (user_id, workspace_id, query_key, entity_type, entity_id)
                                       VALUES (%L, %L, 'wom', 'note', %L)$q$, test.id('A'), test.id('W'), test.id('WN')))
               LIKE '42501%',
  'a direct insert is refused');
SELECT test.ok(test.value_as('B', format($q$SELECT count(*) FROM public.search_picks WHERE user_id = %L$q$,
                                         test.id('A'))) = '0'
           AND test.value_as('A', format($q$SELECT count(*) FROM public.search_picks WHERE user_id = %L$q$,
                                         test.id('A'))) = '1',
  'A reads their own picks; a teammate can''t');

-- ── Picks rank after exact titles ────────────────────────────────────────────

DO $$
DECLARE
  a uuid[] := test.found_as('A', 'wombat');
  b uuid[] := test.found_as('B', 'wombat');
BEGIN
  PERFORM test.ok(a[1] = test.id('WX'),
    'an exact title still comes first', a::text);
  PERFORM test.ok(a[2] = test.id('WB'),
    'what you picked for these letters comes right after it', a::text);
  PERFORM test.ok(b[1] = test.id('WX') AND b[4] = test.id('WB'),
    'only for you: a teammate''s order is unchanged', b::text);
END;
$$;

DO $$
DECLARE
  a uuid[] := test.found_as('A', '"Wombat"');
BEGIN
  PERFORM test.ok(a[1:2] = ARRAY[test.id('WX'), test.id('WB')],
    'a quoted query reads as its words: the exact title, then the pick', a::text);
END;
$$;

-- B wrote "wombat sighting" and is called Wombat: the message is a match, but its
-- title (its author) is no exact title, so it never sits beside one.
DO $$
DECLARE
  v text := test.value_as('A', format(
    $q$SELECT string_agg(h.entity_type, ',' ORDER BY o)
         FROM public.search_all(%L, 'wombat', ARRAY['note', 'chat_message']) WITH ORDINALITY AS h(entity_type, entity_id,
              title, context, snippet, icon, match, rank, updated_at, archived, score, type_total, top, o)$q$,
    test.id('W')));
BEGIN
  PERFORM test.ok(v LIKE 'note,note,%chat_message%', 'a message by someone named like the query isn''t an exact title', v);
END;
$$;

-- A pick fades: an old one is forgotten and the order is everyone's again.
UPDATE public.search_picks SET last_at = now() - interval '200 days'
 WHERE user_id = test.id('A') AND entity_id = test.id('WB');
SELECT test.ok(test.found_as('A', 'wombat') = test.found_as('B', 'wombat'),
  'a pick unused for months is forgotten', test.found_as('A', 'wombat')::text);
UPDATE public.search_picks SET last_at = now()
 WHERE user_id = test.id('A') AND entity_id = test.id('WB');

DO $$
DECLARE
  a uuid[] := test.found_as('A', 'womb');
BEGIN
  PERFORM test.ok(a[1] = test.id('WB'),
    'the same first letters lift it too (no exact title for "womb")', a::text);
END;
$$;

DO $$
DECLARE
  a uuid[] := test.found_as('A', 'budget wombat');
  p uuid[] := test.found_as('A', 'plan');
BEGIN
  PERFORM test.ok(a[1] = test.id('WB'), 'a query that finds it by other words still finds it', a::text);
  PERFORM test.ok(p = ARRAY[test.id('WP')], 'other letters are untouched', p::text);
END;
$$;

-- Two picks for the same letters: the one picked more, and more lately, leads.
DO $$
BEGIN
  FOR i IN 1..4 LOOP
    PERFORM test.pick_as('A', 'W', 'wom', 'note', 'WN');
  END LOOP;
END;
$$;
DO $$
DECLARE
  a uuid[] := test.found_as('A', 'wombat');
BEGIN
  PERFORM test.ok(a[1:3] = ARRAY[test.id('WX'), test.id('WN'), test.id('WB')],
    'between two picks, the stronger leads; both stay under the exact title', a::text);
END;
$$;

CREATE TEMP TABLE key_wombat (id uuid, o bigint);
GRANT ALL ON key_wombat TO service_role;
SELECT test.as_key('KA', format($q$INSERT INTO pg_temp.key_wombat SELECT h.entity_id, h.o
                                    FROM public.search_all(%L, 'wombat', ARRAY['note']) WITH ORDINALITY AS h(entity_type, entity_id,
                                         title, context, snippet, icon, match, rank, updated_at, archived, score,
                                         type_total, top, o)$q$, test.id('W')));
SELECT test.ok((SELECT array_agg(id ORDER BY o) FROM key_wombat)
               = test.found_as('B', 'wombat'),
  'an API key''s search learns nothing from its person''s picks');

-- ── Pruned to 500 per person per workspace ───────────────────────────────────

SELECT test.pick_as('A', 'W2', 'wombat', 'note', 'M1');
DO $$
BEGIN
  -- 505 different three-letter keys for one note.
  FOR i IN 0..504 LOOP
    PERFORM test.pick_as('A', 'W', chr(97 + i / 676 % 26) || chr(97 + i / 26 % 26) || chr(97 + i % 26),
                         'note', 'WP');
  END LOOP;
END;
$$;
SELECT test.ok(test.picks_held('A', 'W') = 500, 'A keeps at most 500 picks in W', test.picks_held('A', 'W')::text);
SELECT test.ok(test.picks_held('A', 'W2') = 1, 'the cap is per workspace: W2''s pick stays');

-- ── Reset what Search learned ────────────────────────────────────────────────

SELECT test.pick_as('B', 'W', 'wombat', 'note', 'WP');
SELECT test.value_as('B', $q$SELECT public.search_op_clear_picks()$q$);
SELECT test.ok(test.picks_held('A') = 501 AND test.picks_held('B') = 0,
  'someone else''s reset clears only their own');
SELECT test.as_key('KA', $q$SELECT public.search_op_clear_picks()$q$);
SELECT test.ok(test.picks_held('A') = 501, 'an API key can''t reset its person''s');
INSERT INTO test.said VALUES ('reset', test.value_as('A', $q$SELECT public.search_op_clear_picks()::text$q$));
SELECT test.ok((SELECT v FROM test.said WHERE k = 'reset') = '501' AND test.picks_held('A') = 0,
  'Reset clears what Search learned, in every workspace');
DO $$
DECLARE
  a uuid[] := test.found_as('A', 'wombat');
BEGIN
  PERFORM test.ok(a = test.found_as('B', 'wombat'),
    'after Reset, A''s order is everyone''s again', a::text);
END;
$$;

-- ── Account erasure ──────────────────────────────────────────────────────────

SELECT test.pick_as('A', 'W', 'wombat', 'note', 'WB');
SELECT test.pick_as('A', 'W2', 'wombat', 'note', 'M1');
SELECT test.ok((public.account_erase_workspace_data(test.id('A'), true) ->> 'search_picks_deleted')::int = 2,
  'the erasure preview counts the person''s picks');
SELECT public.account_erase_workspace_data(test.id('A'), false);
SELECT test.ok(test.picks_held('A') = 0,
  'account erasure removes every pick of theirs, in every workspace');
