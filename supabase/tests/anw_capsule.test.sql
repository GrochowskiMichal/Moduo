-- ANW-13 (specs/anw-v1.md decision 16, AC19): the capsule.
-- AC19: a D.I. can request a capsule of any item it can see: linked items
-- ranked by link kind, recency and human involvement, filtered by access,
-- within the requested token budget, saying when it was trimmed.
--
-- "ranked, access-filtered, trimmed to budget"
--
-- Cast: O owns W (ANW on) and WX (ANW off). M (admin) and N (member) are in W;
-- Z is in neither. SB is a bucket the whole of W can view; PB is O's alone.
-- The focus F is a task in SB. Around it (hop 1):
--   TS  spawned-from (5)          TB  blocks (4)
--   NR  references (3), a note    E   references (3), M's mail, 2 h old
--   TA  references (3), registry 40 days old, but worked on an hour ago
--   BUSY references (3), a day old, two people worked on it
--   QUIET references (3), a day old, only a D.I. worked on it (its id sorts
--        before BUSY's, so only human involvement puts BUSY first)
--   TR2 references (3), ten days old
--   C   works-at (2), a contact   X   mentions (1)
-- and, hidden or gone: TP (blocks, in PB), EN (N's mail), TD (tombstoned),
-- TL (its link deleted). Hop 2: H2 (spawned-from TS), TQ (only through TP).
-- Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'N', 'Z']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'Capsule on'),
  (test.id('WX'), test.id('O'), 'Capsule off');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin'),
  (test.id('W'), test.id('N'), 'member'),
  (test.id('WX'), test.id('M'), 'admin')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_capsule.test.sql')
ON CONFLICT DO NOTHING;

INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position) VALUES
  (test.id('SB'), test.id('W'), test.id('O'), 'Shared', false, '0001'),
  (test.id('PB'), test.id('W'), test.id('O'), 'Private', false, '0002'),
  (test.id('XB'), test.id('WX'), test.id('O'), 'Off', false, '0001');
DELETE FROM public.resource_grants WHERE workspace_id = test.id('W');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'bucket', test.id('SB'), 'workspace', NULL, 'view', test.id('O'));

INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status, description) VALUES
  (test.id('F'), test.id('W'), test.id('SB'), test.id('O'), 'Launch plan', 'todo', 'Ship the beta on Friday.'),
  (test.id('TS'), test.id('W'), test.id('SB'), test.id('O'), 'Spec', 'todo', 'The spec this came from.'),
  (test.id('TB'), test.id('W'), test.id('SB'), test.id('O'), 'Blocker', 'todo', ''),
  (test.id('TA'), test.id('W'), test.id('SB'), test.id('O'), 'Active again', 'todo', ''),
  (test.id('BUSY'), test.id('W'), test.id('SB'), test.id('O'), 'Handled', 'todo', ''),
  (test.id('QUIET'), test.id('W'), test.id('SB'), test.id('O'), 'Hands off', 'todo', ''),
  (test.id('TR2'), test.id('W'), test.id('SB'), test.id('O'), 'Older ref', 'todo', ''),
  (test.id('X'), test.id('W'), test.id('SB'), test.id('O'), 'Mentioned', 'todo', ''),
  (test.id('TD'), test.id('W'), test.id('SB'), test.id('O'), 'Gone', 'todo', ''),
  (test.id('TL'), test.id('W'), test.id('SB'), test.id('O'), 'Unlinked', 'todo', ''),
  (test.id('H2'), test.id('W'), test.id('SB'), test.id('O'), 'Two hops', 'todo', ''),
  (test.id('TQ'), test.id('W'), test.id('SB'), test.id('O'), 'Behind a wall', 'todo', ''),
  (test.id('TP'), test.id('W'), test.id('PB'), test.id('O'), 'Hidden plan', 'todo', 'PRIVATE-PLAN'),
  (test.id('XF'), test.id('WX'), test.id('XB'), test.id('O'), 'Off item', 'todo', '');
INSERT INTO test.notes_in (id, workspace_id, created_by, title, body_text) VALUES
  (test.id('NR'), test.id('W'), test.id('O'), 'Research', 'Three users asked for it.');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'note', test.id('NR'), 'workspace', NULL, 'view', test.id('O'))
ON CONFLICT DO NOTHING;
INSERT INTO public.contacts (id, workspace_id, owner_id, name, notes_inline) VALUES
  (test.id('C'), test.id('W'), test.id('O'), 'Ana Nowak', 'Owns the launch on their side.');
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'contact', test.id('C'), 'workspace', NULL, 'view', test.id('O'))
ON CONFLICT DO NOTHING;
INSERT INTO public.email_refs (id, workspace_id, owner_id, thread_key, subject, snippet) VALUES
  (test.id('E'), test.id('W'), test.id('M'), 'thread-anw13-m', 'Invoice question', 'SECRET-MAIL-BODY'),
  (test.id('EN'), test.id('W'), test.id('N'), 'thread-anw13-n', 'Nora private mail', 'SECRET-MAIL-BODY');

INSERT INTO public.entities (workspace_id, entity_type, entity_id, label, updated_at, deleted_at)
SELECT test.id('W'), t, test.id(n), l, now() - a, CASE WHEN n = 'TD' THEN now() END
  FROM (VALUES
    ('task', 'F', 'Launch plan', interval '0'),
    ('task', 'TS', 'Spec', interval '30 days'),
    ('task', 'TB', 'Blocker', interval '20 days'),
    ('note', 'NR', 'Research', interval '0'),
    ('email_thread', 'E', 'Invoice question', interval '2 hours'),
    ('task', 'TA', 'Active again', interval '40 days'),
    ('task', 'BUSY', 'Handled', interval '1 day'),
    ('task', 'QUIET', 'Hands off', interval '1 day'),
    ('task', 'TR2', 'Older ref', interval '10 days'),
    ('contact', 'C', 'Ana Nowak', interval '0'),
    ('task', 'X', 'Mentioned', interval '0'),
    ('task', 'TD', 'Gone', interval '0'),
    ('task', 'TL', 'Unlinked', interval '0'),
    ('task', 'H2', 'Two hops', interval '0'),
    ('task', 'TQ', 'Behind a wall', interval '0'),
    ('task', 'TP', 'Hidden plan', interval '0'),
    ('email_thread', 'EN', 'Nora private mail', interval '0')
  ) AS v(t, n, l, a)
ON CONFLICT (workspace_id, entity_type, entity_id) DO UPDATE
  SET label = EXCLUDED.label, updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at;
INSERT INTO public.entities (workspace_id, entity_type, entity_id, label)
VALUES (test.id('WX'), 'task', test.id('XF'), 'Off item')
ON CONFLICT DO NOTHING;

INSERT INTO public.entity_links
  (workspace_id, source_type, source_id, target_type, target_id, relation_kind, created_by, deleted_at)
SELECT test.id('W'), st, test.id(s), tt, test.id(t), k, test.id('O'), CASE WHEN t = 'TL' THEN now() END
  FROM (VALUES
    -- Direction doesn't matter: both ends count.
    ('task', 'F', 'task', 'TS', 'spawned-from'),
    ('task', 'TB', 'task', 'F', 'blocks'),
    ('task', 'F', 'note', 'NR', 'references'),
    ('email_thread', 'E', 'task', 'F', 'references'),
    ('task', 'F', 'task', 'TA', 'references'),
    ('task', 'F', 'task', 'BUSY', 'references'),
    ('task', 'F', 'task', 'QUIET', 'references'),
    ('task', 'F', 'task', 'TR2', 'references'),
    ('contact', 'C', 'task', 'F', 'works-at'),
    ('task', 'F', 'task', 'X', 'mentions'),
    ('task', 'F', 'task', 'TD', 'references'),
    ('task', 'F', 'task', 'TL', 'spawned-from'),
    ('task', 'TP', 'task', 'F', 'blocks'),
    ('email_thread', 'EN', 'task', 'F', 'references'),
    -- Hop 2.
    ('task', 'H2', 'task', 'TS', 'spawned-from'),
    ('task', 'TP', 'task', 'TQ', 'spawned-from'),
    -- A second link to an item already in hop 1 doesn't make it hop 2.
    ('task', 'TS', 'task', 'TB', 'references')
  ) AS v(st, s, tt, t, k);

-- Human involvement: BUSY was worked on by two people, QUIET by a D.I. alone,
-- both a day ago. Recency: TA was worked on (by an app) an hour ago.
INSERT INTO public.module_activity
  (workspace_id, module, entity_type, entity_id, op, actor_type, actor_id, actor_label, created_at)
VALUES
  (test.id('W'), 'tasks', 'task', test.id('BUSY'), 'update', 'user', test.id('M'), 'M', now() - interval '1 day'),
  (test.id('W'), 'tasks', 'task', test.id('BUSY'), 'update', 'user', test.id('N'), 'N', now() - interval '1 day'),
  (test.id('W'), 'tasks', 'task', test.id('BUSY'), 'update', 'user', test.id('N'), 'N', now() - interval '1 day'),
  (test.id('W'), 'tasks', 'task', test.id('QUIET'), 'update', 'di', gen_random_uuid(), 'D.I. Mike', now() - interval '1 day'),
  (test.id('W'), 'tasks', 'task', test.id('QUIET'), 'update', 'di', gen_random_uuid(), 'D.I. Mike', now() - interval '1 day'),
  (test.id('W'), 'tasks', 'task', test.id('TA'), 'update', 'api_key', gen_random_uuid(), 'App', now() - interval '1 hour');

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE TABLE test.caps (name text PRIMARY KEY, j jsonb);

-- Names for the ids a capsule returns.
CREATE FUNCTION test.names(p jsonb) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(
    coalesce((SELECT n FROM unnest(ARRAY['F','TS','TB','NR','E','TA','BUSY','QUIET','TR2','C','X','TD','TL','H2','TQ','TP','EN'])
                AS n WHERE test.id(n) = (i ->> 'id')::uuid), '?'), ',' ORDER BY o), '')
    FROM jsonb_array_elements(p -> 'items') WITH ORDINALITY AS a(i, o)
$$;

-- A capsule as p_who, kept under p_name; or the error.
CREATE FUNCTION test.cap(p_who text, p_name text, p_focus text, p_budget int DEFAULT NULL,
                         p_ws text DEFAULT 'W', p_type text DEFAULT 'task') RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  v := test.value_as(p_who, CASE WHEN p_budget IS NULL
    THEN format('SELECT public.anw_capsule(%L, %L, %L)::text', test.id(p_ws), p_type, test.id(p_focus))
    ELSE format('SELECT public.anw_capsule(%L, %L, %L, %s)::text', test.id(p_ws), p_type, test.id(p_focus), p_budget) END);
  IF v LIKE '{%' THEN
    INSERT INTO test.caps VALUES (p_name, v::jsonb) ON CONFLICT (name) DO UPDATE SET j = EXCLUDED.j;
    RETURN 'ok';
  END IF;
  RETURN v;
END;
$$;
CREATE FUNCTION test.c(p_name text) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT j FROM test.caps WHERE name = p_name
$$;

-- A key call's single value, or '<sqlstate> <message>' (as anw_attribution.test.sql).
CREATE FUNCTION test.key_val(p_key text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
  v_key uuid := (SELECT id FROM test.ids WHERE name = p_key);
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  PERFORM set_config('request.headers', json_build_object('x-moduo-key-id', v_key)::text, true);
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

-- ── The gate ─────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  PERFORM test.ok(to_regprocedure('public.anw_capsule(uuid,text,uuid,integer,text[])') IS NOT NULL,
    'anw_capsule(ws, type, id, budget_tokens, types) exists');
  PERFORM test.ok(
    NOT has_function_privilege('authenticated', 'public.anw__capsule_text(text,uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw__capsule_text(text,uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__capsule_weight(text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw__capsule_weight(text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.anw__capsule_tokens(jsonb)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw__capsule_tokens(jsonb)', 'EXECUTE'),
    'the helpers are the service role''s');
  PERFORM test.ok(
    has_function_privilege('authenticated', 'public.anw_capsule(uuid,text,uuid,integer,text[])', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.anw_capsule(uuid,text,uuid,integer,text[])', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.anw_capsule(uuid,text,uuid,integer,text[])', 'EXECUTE'),
    'members and the connector may call it, anon may not');
  v := test.cap('M', 'off', 'XF', NULL, 'WX');
  PERFORM test.ok(v LIKE '%Not available in this workspace.%', 'refused while ANW is off in the workspace', v);
  v := test.cap('Z', 'outsider', 'F');
  PERFORM test.ok(v LIKE '%Not available in this workspace.%', 'refused to someone outside the workspace', v);
  v := test.cap('M', 'hidden', 'TP');
  PERFORM test.ok(v LIKE '%Not found.%', 'an item M can''t see is "Not found."', v);
  v := test.cap('M', 'missing', 'NOPE');
  PERFORM test.ok(v LIKE '%Not found.%', 'the same words as an item that doesn''t exist', v);
  v := test.cap('M', 'gone', 'TD');
  PERFORM test.ok(v LIKE '%Not found.%', 'a tombstoned item is "Not found." too', v);
  v := test.cap('M', 'zero', 'F', 0);
  PERFORM test.ok(v LIKE '%budget%', 'a budget below one token is refused', v);
END $$;

-- ── Ranked and access-filtered ──────────────────────────────────────────────
DO $$
DECLARE
  v text;
  j jsonb;
BEGIN
  v := test.cap('M', 'full', 'F', 100000);
  PERFORM test.ok(v = 'ok', 'M gets a capsule of a task M can see', v);
  j := test.c('full');
  PERFORM test.ok(j #>> '{item,id}' = test.id('F')::text AND j #>> '{item,type}' = 'task'
              AND j #>> '{item,title}' = 'Launch plan' AND j #>> '{item,text}' = 'Ship the beta on Friday.',
    'the capsule leads with the item itself, its title and text', j ->> 'item');
  PERFORM test.ok(test.names(j) = 'TS,TB,NR,TA,E,BUSY,QUIET,TR2,C,X,H2',
    'ranked: link kind first, then recency (registry or latest activity), then human involvement; hop 1 before hop 2',
    test.names(j));
  PERFORM test.ok(j::text NOT LIKE '%Hidden plan%' AND j::text NOT LIKE '%PRIVATE-PLAN%'
              AND j::text NOT LIKE '%Nora private mail%' AND j::text NOT LIKE '%Behind a wall%',
    'what M can''t see is dropped, and so is what sits only behind it');
  PERFORM test.ok(j::text NOT LIKE '%Gone%' AND j::text NOT LIKE '%Unlinked%',
    'tombstoned items and deleted links are not followed');
  PERFORM test.ok(
    (SELECT i ->> 'kind' = 'references' AND i ->> 'title' = 'Invoice question' AND i ->> 'text' IS NULL
       FROM jsonb_array_elements(j -> 'items') i WHERE i ->> 'id' = test.id('E')::text)
    AND j::text NOT LIKE '%SECRET-MAIL-BODY%',
    'mail: the title only, never its body');
  PERFORM test.ok(
    (SELECT i ->> 'text' FROM jsonb_array_elements(j -> 'items') i WHERE i ->> 'id' = test.id('NR')::text)
      = 'Three users asked for it.'
    AND (SELECT i ->> 'text' FROM jsonb_array_elements(j -> 'items') i WHERE i ->> 'id' = test.id('C')::text)
      = 'Owns the launch on their side.',
    'a note brings its text, a contact its notes');
  PERFORM test.ok(
    (SELECT (i ->> 'hop')::int = 1 AND i ->> 'kind' = 'spawned-from' FROM jsonb_array_elements(j -> 'items') i
      WHERE i ->> 'id' = test.id('TS')::text)
    AND (SELECT (i ->> 'hop')::int = 2 AND i #>> '{via,id}' = test.id('TS')::text AND i #>> '{via,type}' = 'task'
           FROM jsonb_array_elements(j -> 'items') i WHERE i ->> 'id' = test.id('H2')::text)
    AND (SELECT (i ->> 'hop')::int = 1 AND i ->> 'kind' = 'blocks' FROM jsonb_array_elements(j -> 'items') i
          WHERE i ->> 'id' = test.id('TB')::text),
    'each item says its hop, its link kind and, at hop 2, what it came through');
  PERFORM test.ok(
    (SELECT (i ->> 'people')::int FROM jsonb_array_elements(j -> 'items') i WHERE i ->> 'id' = test.id('BUSY')::text) = 2
    AND (SELECT (i ->> 'people')::int FROM jsonb_array_elements(j -> 'items') i WHERE i ->> 'id' = test.id('QUIET')::text) = 0,
    'human involvement counts the people who worked on it, never a D.I.');
  PERFORM test.ok(
    NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'items') i
                 WHERE (i ->> 'tokens')::int <> ceil(char_length((i - 'tokens')::text) / 4.0)::int)
    AND (j #>> '{item,tokens}')::int = ceil(char_length(((j -> 'item') - 'tokens')::text) / 4.0)::int,
    'tokens are the characters of each entry as returned ÷ 4, rounded up');
  PERFORM test.ok((j ->> 'truncated')::boolean = false AND (j ->> 'budget_tokens')::int = 100000
              AND (j ->> 'used_tokens')::int = (j #>> '{item,tokens}')::int
                + (SELECT sum((i ->> 'tokens')::int) FROM jsonb_array_elements(j -> 'items') i),
    'room for everything: not truncated, and used_tokens adds up', (j - 'items' - 'item')::text);

  -- N sees N's mail instead of M's, and the default budget is 4000.
  v := test.cap('N', 'nora', 'F');
  j := test.c('nora');
  PERFORM test.ok(v = 'ok' AND j::text LIKE '%Nora private mail%' AND j::text NOT LIKE '%Invoice question%'
              AND (j ->> 'budget_tokens')::int = 4000,
    'the same item for N: N''s mail, not M''s; 4000 tokens by default', coalesce(v, '') || ' ' || coalesce(j::text, ''));

  -- A capsule of a note, from the other side of a link.
  v := test.cap('M', 'note', 'NR', NULL, 'W', 'note');
  j := test.c('note');
  PERFORM test.ok(v = 'ok' AND test.names(j) LIKE 'F,%', 'any item M can see has a capsule: a note leads to its task',
    coalesce(v, '') || ' ' || test.names(j));
END $$;

-- ── Trimmed to budget ───────────────────────────────────────────────────────
DO $$
DECLARE
  full_ jsonb := test.c('full');
  v_item int := (full_ #>> '{item,tokens}')::int;
  v_ts int := (SELECT (i ->> 'tokens')::int FROM jsonb_array_elements(full_ -> 'items') i
                WHERE i ->> 'id' = test.id('TS')::text);
  v text;
  j jsonb;
BEGIN
  v := test.cap('M', 'two', 'F', v_item + v_ts);
  j := test.c('two');
  PERFORM test.ok(v = 'ok' AND test.names(j) = 'TS' AND (j ->> 'truncated')::boolean
              AND (j ->> 'used_tokens')::int = v_item + v_ts,
    'a budget for the item and one more: the best-ranked one, truncated', coalesce(v, '') || ' ' || test.names(j));
  v := test.cap('M', 'tight', 'F', v_item + v_ts + 1);
  j := test.c('tight');
  PERFORM test.ok(v = 'ok' AND (j ->> 'used_tokens')::int <= (j ->> 'budget_tokens')::int
              AND test.names(j) = 'TS' AND (j ->> 'truncated')::boolean,
    'never over budget, and ranking is kept (a lower item doesn''t jump a higher one that didn''t fit)',
    coalesce(v, '') || ' ' || test.names(j));
  v := test.cap('M', 'one', 'F', 1);
  j := test.c('one');
  PERFORM test.ok(v = 'ok' AND jsonb_array_length(j -> 'items') = 0 AND (j ->> 'truncated')::boolean
              AND j #>> '{item,id}' = test.id('F')::text,
    'a budget smaller than one item: the item only, truncated', coalesce(v, '') || ' ' || coalesce(j::text, ''));
  PERFORM test.ok(j #>> '{item,title}' = 'Launch plan' AND j #>> '{item,text}' IS NULL
              AND (j ->> 'used_tokens')::int = (j #>> '{item,tokens}')::int,
    'the item keeps its title; text that doesn''t fit is left out', j ->> 'item');
  v := test.cap('M', 'cut', 'F', (j #>> '{item,tokens}')::int + 2);
  j := test.c('cut');
  PERFORM test.ok(v = 'ok' AND j #>> '{item,text}' = left('Ship the beta on Friday.', char_length(j #>> '{item,text}'))
              AND char_length(j #>> '{item,text}') BETWEEN 1 AND 23
              AND (j ->> 'used_tokens')::int <= (j ->> 'budget_tokens')::int AND (j ->> 'truncated')::boolean,
    'room for part of its text: the text is cut to the budget, truncated', coalesce(v, '') || ' ' || coalesce(j ->> 'item', ''));
END $$;

-- ── Through a D.I.'s key ────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
  j jsonb;
BEGIN
  v := test.as_user('M', format('SELECT public.anw_op_di_create(%L)', test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: M has a D.I. in W', v);
  v := test.value_as('M', format(
    $q$SELECT (public.workspace_api_keys_create(%L, 'capsule',
       '{"tasks": "view", "notes": "view", "contacts": "view", "email": "view", "links": "view"}'::jsonb, NULL,
       (SELECT id FROM public.delegated_identities WHERE workspace_id = %L AND principal_id = %L AND state <> 'revoked'))).id::text$q$,
    test.id('W'), test.id('W'), test.id('M')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: a key bound to M''s D.I.', v);
  INSERT INTO test.ids VALUES ('KD', v::uuid);
  v := test.value_as('M', format(
    $q$SELECT (public.workspace_api_keys_create(%L, 'tasks only', '{"tasks": "view", "links": "view"}'::jsonb, NULL,
       (SELECT id FROM public.delegated_identities WHERE workspace_id = %L AND principal_id = %L AND state <> 'revoked'))).id::text$q$,
    test.id('W'), test.id('W'), test.id('M')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: a Tasks-only key bound to M''s D.I.', v);
  INSERT INTO test.ids VALUES ('KT', v::uuid);

  v := test.key_val('KD', format('SELECT public.anw_capsule(%L, %L, %L, 100000)::text', test.id('W'), 'task', test.id('F')));
  PERFORM test.ok(v LIKE '{%', 'the D.I. asks for a capsule through its key', v);
  j := v::jsonb;
  PERFORM test.ok(test.names(j) = 'TS,TB,NR,TA,E,BUSY,QUIET,TR2,C,X,H2',
    'the D.I. sees what its person sees, ranked the same', test.names(j));

  -- The server holds the key to its modules, whatever the caller passes.
  v := test.key_val('KT', format('SELECT public.anw_capsule(%L, %L, %L, 100000)::text', test.id('W'), 'task', test.id('F')));
  PERFORM test.ok(v LIKE '{%' AND test.names(v::jsonb) = 'TS,TB,TA,BUSY,QUIET,TR2,X,H2',
    'a key with Tasks alone gets tasks alone: no note, mail or contact', v);
  v := test.key_val('KT', format($q$SELECT public.anw_capsule(%L, 'task', %L, 100000, ARRAY['task', 'note', 'email_thread'])::text$q$,
    test.id('W'), test.id('F')));
  PERFORM test.ok(v LIKE '{%' AND test.names(v::jsonb) = 'TS,TB,TA,BUSY,QUIET,TR2,X,H2',
    'and asking for more types doesn''t widen it', v);
  v := test.key_val('KT', format('SELECT public.anw_capsule(%L, %L, %L)::text', test.id('WX'), 'task', test.id('XF')));
  PERFORM test.ok(v LIKE '%Not available in this workspace.%', 'a key answers only in its own workspace', v);
  PERFORM test.ok(j::text NOT LIKE '%Hidden plan%' AND j::text NOT LIKE '%SECRET-MAIL-BODY%'
              AND j::text NOT LIKE '%Nora private mail%',
    'and nothing its person can''t see');

  v := test.key_val('KD', format($q$SELECT public.anw_capsule(%L, 'task', %L, 100000, ARRAY['task'])::text$q$,
    test.id('W'), test.id('F')));
  PERFORM test.ok(v LIKE '{%' AND test.names(v::jsonb) = 'TS,TB,TA,BUSY,QUIET,TR2,X,H2',
    'the types the connector passes narrow the capsule', v);
  v := test.key_val('KD', format($q$SELECT public.anw_capsule(%L, 'note', %L, 100000, ARRAY['task'])::text$q$,
    test.id('W'), test.id('NR')));
  PERFORM test.ok(v LIKE '%Not found.%', 'a focus outside those types is "Not found."', v);
END $$;

-- ── Hub items: hop 2 never repeats hop 1 ────────────────────────────────────
-- Sixty more weight-1 neighbours, older than everything: some fall past the
-- hop-2 frontier (the 50 best hop-1 items). The last of them is also linked
-- to TS, which is in the frontier; it stays a hop-1 item, once.
DO $$
DECLARE
  v text;
  j jsonb;
BEGIN
  INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status, description)
  SELECT test.id('FILL' || g), test.id('W'), test.id('SB'), test.id('O'), 'Filler ' || g, 'todo', ''
    FROM generate_series(1, 60) g;
  INSERT INTO public.entities (workspace_id, entity_type, entity_id, label, updated_at)
  SELECT test.id('W'), 'task', test.id('FILL' || g), 'Filler ' || g, now() - interval '100 days' - g * interval '1 hour'
    FROM generate_series(1, 60) g
  ON CONFLICT (workspace_id, entity_type, entity_id) DO UPDATE SET updated_at = EXCLUDED.updated_at;
  INSERT INTO public.entity_links (workspace_id, source_type, source_id, target_type, target_id, relation_kind, created_by)
  SELECT test.id('W'), 'task', test.id('F'), 'task', test.id('FILL' || g), 'mentions', test.id('O')
    FROM generate_series(1, 60) g;
  INSERT INTO public.entity_links (workspace_id, source_type, source_id, target_type, target_id, relation_kind, created_by)
  VALUES (test.id('W'), 'task', test.id('TS'), 'task', test.id('FILL60'), 'references', test.id('O'));

  v := test.cap('M', 'hub', 'F', 100000);
  j := test.c('hub');
  PERFORM test.ok(v = 'ok' AND jsonb_array_length(j -> 'items')
                = (SELECT count(DISTINCT i ->> 'id') FROM jsonb_array_elements(j -> 'items') i),
    'no item comes twice', v);
  PERFORM test.ok(
    (SELECT (i ->> 'hop')::int FROM jsonb_array_elements(j -> 'items') i WHERE i ->> 'id' = test.id('FILL60')::text) = 1,
    'a hop-1 item past the frontier stays hop 1');
  PERFORM test.ok((j ->> 'truncated')::boolean,
    'hop-1 items past the frontier weren''t followed: the capsule says it was trimmed');
END $$;
