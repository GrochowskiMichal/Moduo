-- SN-15: Module filters on the server (specs/search-and-new.md AC9, call 10 a).
-- "each filter narrows rows, never widens them past what the caller can see,
-- and an API key gets the same filtering".
--
--   search_all(…, p_filters)  {"notes": {folder, tag, edited},
--                              "calendar": {calendar, date},
--                              "contacts": {company, tag, status}}
--   search_filter_choices(ws, module)  what each chip's menu offers
--
-- Cast: O owns workspace W; A is a member; X is signed in elsewhere. KA is A's
-- key (notes, calendar and contacts at view). Every searchable title carries
-- the word "quokka".

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'X']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'Filters W'),
  (test.id('W2'), test.id('X'), 'Elsewhere');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('A'), 'member');
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by) VALUES
  (test.id('KA'), test.id('W'), 'A reads', 'mdo_kf15', md5('db-test-kf15'),
   '{"notes": "view", "calendar": "view", "contacts": "view"}'::jsonb, test.id('A'));

CREATE TABLE test.names (id uuid PRIMARY KEY, name text NOT NULL);
-- Values the server answers with, read as their fixture names.
CREATE FUNCTION test.named(p_ids text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(coalesce(n.name, x), ',' ORDER BY coalesce(n.name, x)), '')
    FROM unnest(string_to_array(nullif(p_ids, ''), ',')) AS x
    LEFT JOIN test.names n ON n.id::text = x
$$;

-- search_all's rows as a person, for some types and filters.
CREATE FUNCTION test.found_as(p_who text, p_types text[], p_filters jsonb, p_query text DEFAULT 'quokka')
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text := test.value_as(p_who, format(
    $q$SELECT coalesce(string_agg(h.entity_id::text, ','), '')
         FROM public.search_all(%L, %L, %L::text[], 50, NULL, NULL, %L::jsonb) h$q$,
    test.id('W'), p_query, p_types, p_filters));
BEGIN
  IF v LIKE 'ERROR%' THEN RETURN v; END IF;
  RETURN test.named(v);
END;
$$;

-- Filters written as text (a literal, or text pasted together).
CREATE FUNCTION test.found_as(p_who text, p_types text[], p_filters text) RETURNS text LANGUAGE sql AS $$
  SELECT test.found_as(p_who, p_types, p_filters::jsonb)
$$;

-- The same, as an API key (service_role + its header), through a temp table.
CREATE FUNCTION test.found_as_key(p_key text, p_types text[], p_filters jsonb) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS key_rows (entity_id uuid) ON COMMIT DROP;
  GRANT ALL ON key_rows TO service_role;
  DELETE FROM key_rows;
  v := test.as_key(p_key, format(
    $q$INSERT INTO pg_temp.key_rows
       SELECT h.entity_id FROM public.search_all(%L, 'quokka', %L::text[], 50, NULL, NULL, %L::jsonb) h$q$,
    test.id('W'), p_types, p_filters));
  IF v NOT LIKE 'ok%' THEN RETURN v; END IF;
  RETURN test.named((SELECT string_agg(k.entity_id::text, ',') FROM key_rows k));
END;
$$;

CREATE FUNCTION test.found_as_key(p_key text, p_types text[], p_filters text) RETURNS text LANGUAGE sql AS $$
  SELECT test.found_as_key(p_key, p_types, p_filters::jsonb)
$$;

-- A chip's menu as a person: "filter:name" pairs, sorted.
CREATE FUNCTION test.choices_as(p_who text, p_module text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text := test.value_as(p_who, format(
    $q$SELECT coalesce(string_agg(c.filter || ':' || c.value, ','), '')
         FROM public.search_filter_choices(%L, %L) c$q$, test.id('W'), p_module));
BEGIN
  IF v LIKE 'ERROR%' THEN RETURN v; END IF;
  RETURN coalesce((SELECT string_agg(split_part(x, ':', 1) || ':' || coalesce(n.name, split_part(x, ':', 2)), ','
                                     ORDER BY split_part(x, ':', 1) || ':' || coalesce(n.name, split_part(x, ':', 2)))
                     FROM unnest(string_to_array(nullif(v, ''), ',')) AS x
                     LEFT JOIN test.names n ON n.id::text = split_part(x, ':', 2)), '');
END;
$$;

CREATE FUNCTION test.choices_as_key(p_key text, p_module text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS key_choices (filter text, value text) ON COMMIT DROP;
  GRANT ALL ON key_choices TO service_role;
  DELETE FROM key_choices;
  v := test.as_key(p_key, format(
    $q$INSERT INTO pg_temp.key_choices SELECT c.filter, c.value FROM public.search_filter_choices(%L, %L) c$q$,
    test.id('W'), p_module));
  IF v NOT LIKE 'ok%' THEN RETURN v; END IF;
  RETURN coalesce((SELECT string_agg(k.filter || ':' || coalesce(n.name, k.value), ','
                                     ORDER BY k.filter || ':' || coalesce(n.name, k.value))
                     FROM key_choices k LEFT JOIN test.names n ON n.id::text = k.value), '');
END;
$$;

-- ── Fixture: Notes ───────────────────────────────────────────────────────────
-- F is a page (folder) with FC1 inside and FC2 inside FC1; FP is O's private
-- note inside F. HF is O's private folder holding HC, which the workspace sees.
-- NI is in the Inbox, NP a page at the top, NO last edited 60 days ago.
INSERT INTO test.notes_in (id, workspace_id, created_by, title, parent_id, in_inbox, body_text, updated_at) VALUES
  (test.id('F'), test.id('W'), test.id('O'), 'Quokka folder', NULL, false, '', now()),
  (test.id('HF'), test.id('W'), test.id('O'), 'Hidden folder', NULL, false, '', now()),
  (test.id('NI'), test.id('W'), test.id('O'), 'Quokka inbox', NULL, true, '', now()),
  (test.id('NP'), test.id('W'), test.id('O'), 'Quokka page', NULL, false, '', now()),
  (test.id('NO'), test.id('W'), test.id('O'), 'Quokka old', NULL, false, '', now() - interval '60 days');
INSERT INTO test.notes_in (id, workspace_id, created_by, title, parent_id, in_inbox, body_text, updated_at) VALUES
  (test.id('FC1'), test.id('W'), test.id('O'), 'Quokka child', test.id('F'), false, '', now()),
  (test.id('FP'), test.id('W'), test.id('O'), 'Quokka private', test.id('F'), false, '', now()),
  (test.id('HC'), test.id('W'), test.id('O'), 'Quokka under hidden', test.id('HF'), false, '', now());
INSERT INTO test.notes_in (id, workspace_id, created_by, title, parent_id, in_inbox, body_text, updated_at) VALUES
  (test.id('FC2'), test.id('W'), test.id('O'), 'Quokka grandchild', test.id('FC1'), false, '', now());
UPDATE public.notes SET updated_at = now() - interval '60 days' WHERE id = test.id('NO');
-- A note made inside a page inherits its sharing; FP and HC keep their own.
UPDATE public.notes SET share_mode = 'custom' WHERE id IN (test.id('FP'), test.id('HC'));
DELETE FROM public.resource_grants WHERE resource_type = 'note'
  AND resource_id IN (SELECT id FROM public.notes WHERE workspace_id = test.id('W'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
SELECT n.workspace_id, 'note', n.id, 'workspace', NULL, 'view', test.id('O')
  FROM public.notes n
 WHERE n.workspace_id = test.id('W') AND n.id NOT IN (test.id('FP'), test.id('HF'));

-- Tags: T1 on FC1, NI and O's private FP; T3 only on FP; T2 on a person and a company.
INSERT INTO public.tags (id, workspace_id, owner_id, name) VALUES
  (test.id('T1'), test.id('W'), test.id('O'), 'one'),
  (test.id('T2'), test.id('W'), test.id('O'), 'two'),
  (test.id('T3'), test.id('W'), test.id('O'), 'three'),
  (test.id('TD'), test.id('W'), test.id('O'), 'gone');
INSERT INTO public.tag_links (workspace_id, tag_id, entity_type, entity_id) VALUES
  (test.id('W'), test.id('T1'), 'note', test.id('FC1')),
  (test.id('W'), test.id('T1'), 'note', test.id('NI')),
  (test.id('W'), test.id('T1'), 'note', test.id('FP')),
  (test.id('W'), test.id('T3'), 'note', test.id('FP')),
  (test.id('W'), test.id('TD'), 'note', test.id('NP'));
-- A deleted tag keeps nothing (its links may outlive it for a moment).
SET LOCAL session_replication_role = replica;
UPDATE public.tags SET deleted_at = now() WHERE id = test.id('TD');
SET LOCAL session_replication_role = origin;

-- ── Fixture: Calendar ────────────────────────────────────────────────────────
-- CAL is O's, shared with A to view; CAL2 is O's alone; CA is A's own.
INSERT INTO public.calendars (id, workspace_id, owner_id, name, kind) VALUES
  (test.id('CAL'), test.id('W'), test.id('O'), 'Work', 'custom'),
  (test.id('CAL2'), test.id('W'), test.id('O'), 'Private', 'custom'),
  (test.id('CA'), test.id('W'), test.id('A'), 'Mine', 'custom');
DELETE FROM public.resource_grants WHERE resource_type = 'calendar'
  AND resource_id IN (test.id('CAL'), test.id('CAL2'), test.id('CA'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('W'), 'calendar', test.id('CAL'), 'member', test.id('A'), 'view', test.id('O'));
-- ER repeats weekly from January, ERU stopped in March; EP is O's private event.
INSERT INTO public.calendar_events (id, workspace_id, owner_id, calendar_ref, title, start_time, end_time,
                                    recurrence_rule, is_private) VALUES
  (test.id('E1'), test.id('W'), test.id('O'), test.id('CAL'), 'Quokka standup',
   '2026-11-03 14:00+00', '2026-11-03 15:00+00', NULL, false),
  (test.id('E2'), test.id('W'), test.id('O'), test.id('CAL'), 'Quokka review',
   '2026-11-10 09:00+00', '2026-11-10 10:00+00', NULL, false),
  (test.id('E3'), test.id('W'), test.id('O'), test.id('CAL2'), 'Quokka solo',
   '2026-11-03 09:00+00', '2026-11-03 10:00+00', NULL, false),
  (test.id('E4'), test.id('W'), test.id('A'), test.id('CA'), 'Quokka lunch',
   '2026-11-03 12:00+00', '2026-11-03 13:00+00', NULL, false),
  (test.id('EP'), test.id('W'), test.id('O'), test.id('CAL'), 'Quokka secret',
   '2026-11-03 16:00+00', '2026-11-03 17:00+00', NULL, true),
  (test.id('ER'), test.id('W'), test.id('O'), test.id('CAL'), 'Quokka weekly',
   '2026-01-05 10:00+00', '2026-01-05 11:00+00', 'FREQ=WEEKLY;BYDAY=MO', false),
  (test.id('ERU'), test.id('W'), test.id('O'), test.id('CAL'), 'Quokka winter',
   '2026-01-06 10:00+00', '2026-01-06 11:00+00', 'FREQ=WEEKLY;UNTIL=20260301T000000Z', false);

-- ── Fixture: Contacts ────────────────────────────────────────────────────────
-- P1 and P2 the workspace sees; P3 is O's private person at Acme, the only one
-- with status "vip", and the only person at Gamma. P4 has no status.
INSERT INTO public.companies (id, workspace_id, owner_id, name, domains) VALUES
  (test.id('ACME'), test.id('W'), test.id('O'), 'Quokka Acme', '{}'),
  (test.id('BETA'), test.id('W'), test.id('O'), 'Quokka Beta', '{}'),
  (test.id('GAMMA'), test.id('W'), test.id('O'), 'Quokka Gamma', '{}');
INSERT INTO public.contacts (id, workspace_id, owner_id, name, company_id, status) VALUES
  (test.id('P1'), test.id('W'), test.id('O'), 'Quokka one', test.id('ACME'), 'lead'),
  (test.id('P2'), test.id('W'), test.id('O'), 'Quokka two', test.id('BETA'), 'active'),
  (test.id('P3'), test.id('W'), test.id('O'), 'Quokka three', test.id('GAMMA'), 'vip'),
  (test.id('P4'), test.id('W'), test.id('O'), 'Quokka four', NULL, '');
UPDATE public.contacts SET company_id = test.id('ACME') WHERE id = test.id('P3');
INSERT INTO public.contacts (id, workspace_id, owner_id, name, company_id, status) VALUES
  (test.id('P5'), test.id('W'), test.id('O'), 'Quokka five', test.id('GAMMA'), 'lead');
DELETE FROM public.resource_grants WHERE resource_type = 'contact'
  AND resource_id IN (SELECT id FROM public.contacts WHERE workspace_id = test.id('W'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('W'), 'contact', test.id('P1'), 'workspace', NULL, 'view', test.id('O')),
  (test.id('W'), 'contact', test.id('P2'), 'workspace', NULL, 'view', test.id('O')),
  (test.id('W'), 'contact', test.id('P4'), 'workspace', NULL, 'view', test.id('O'));
INSERT INTO public.tag_links (workspace_id, tag_id, entity_type, entity_id) VALUES
  (test.id('W'), test.id('T2'), 'contact', test.id('P1')),
  (test.id('W'), test.id('T2'), 'company', test.id('BETA')),
  (test.id('W'), test.id('T3'), 'contact', test.id('P3'));

INSERT INTO test.names (id, name)
SELECT test.id(n), n FROM unnest(ARRAY['F', 'HF', 'NI', 'NP', 'NO', 'FC1', 'FP', 'HC', 'FC2',
                                       'T1', 'T2', 'T3', 'TD', 'CAL', 'CAL2', 'CA',
                                       'E1', 'E2', 'E3', 'E4', 'EP', 'ER', 'ERU',
                                       'ACME', 'BETA', 'GAMMA', 'P1', 'P2', 'P3', 'P4', 'P5']) n;
-- Each member gets a calendar of their own on joining.
INSERT INTO test.names (id, name)
SELECT c.id, 'MINE_' || CASE c.owner_id WHEN test.id('A') THEN 'A' ELSE 'O' END
  FROM public.calendars c
 WHERE c.workspace_id = test.id('W') AND c.kind = 'moduo' AND c.deleted_at IS NULL;

-- ── Shape and access ─────────────────────────────────────────────────────────

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.search_all(uuid, text, text[], integer, text, uuid, jsonb)',
                           'public.search_filter_choices(uuid, text)',
                           'public.notes__search(uuid, text, integer, jsonb)',
                           'public.events__search(uuid, text, integer, jsonb)',
                           'public.contacts__search(uuid, text, integer, jsonb)',
                           'public.companies__search(uuid, text, integer, jsonb)',
                           'public.search__filter_uuid(jsonb)',
                           'public.search__filter_text(jsonb)',
                           'public.search__filter_range(jsonb)'] LOOP
    PERFORM test.ok(to_regprocedure(f) IS NOT NULL
                AND has_function_privilege('authenticated', f, 'EXECUTE')
                AND has_function_privilege('service_role', f, 'EXECUTE')
                AND NOT has_function_privilege('anon', f, 'EXECUTE'),
      format('%s: authenticated and service_role, never anon', f));
  END LOOP;
END;
$$;
SELECT test.ok(NOT has_function_privilege('authenticated', 'public.search__tagged(uuid, text, uuid, uuid)', 'EXECUTE')
           AND has_function_privilege('service_role', 'public.search__tagged(uuid, text, uuid, uuid)', 'EXECUTE'),
  'search__tagged reads tag links for the definer search functions only');
SELECT test.ok(to_regprocedure('public.search_all(uuid, text, text[], integer, text, uuid)') IS NULL
           AND to_regprocedure('public.notes__search(uuid, text, integer)') IS NULL
           AND to_regprocedure('public.events__search(uuid, text, integer)') IS NULL
           AND to_regprocedure('public.contacts__search(uuid, text, integer)') IS NULL
           AND to_regprocedure('public.companies__search(uuid, text, integer)') IS NULL,
  'the old signatures are gone, so PostgREST never sees two');
SELECT test.ok(NOT (SELECT prosecdef FROM pg_proc
                     WHERE oid = 'public.search_all(uuid, text, text[], integer, text, uuid, jsonb)'::regprocedure)
           AND (SELECT prosecdef FROM pg_proc WHERE oid = 'public.search_filter_choices(uuid, text)'::regprocedure),
  'search_all stays SECURITY INVOKER (GS-3); the menus read as a definer that resolves the caller');
SELECT test.ok(position('search__frecency' IN pg_get_functiondef(
                 'public.search_all(uuid, text, text[], integer, text, uuid, jsonb)'::regprocedure)) > 0
           AND position('search__picked' IN pg_get_functiondef(
                 'public.search_all(uuid, text, text[], integer, text, uuid, jsonb)'::regprocedure)) > 0,
  'search_all keeps both personal terms (GS-8, SN-12)');

-- Calls that name fewer arguments still resolve (the app before this block, native, the connector).
SELECT test.ok(test.value_as('A', format($q$SELECT count(*)::text FROM public.search_all(%L, 'quokka', ARRAY['note'])$q$,
                                         test.id('W')))::int > 0
           AND test.value_as('A', format($q$SELECT count(*)::text FROM public.notes__search(%L, 'quokka', 50)$q$,
                                         test.id('W')))::int > 0,
  'search_all and notes__search still answer the old argument lists');

-- The readers of a value.
SELECT test.ok(public.search__filter_uuid(NULL) IS NULL
           AND public.search__filter_uuid('null'::jsonb) IS NULL
           AND public.search__filter_uuid(to_jsonb(test.id('F')::text)) = test.id('F')
           AND public.search__filter_uuid('"nope"'::jsonb) = '00000000-0000-0000-0000-000000000000'
           AND public.search__filter_uuid('12'::jsonb) = '00000000-0000-0000-0000-000000000000',
  'an id: none when absent, the id when it is one, the nil uuid otherwise');
SELECT test.ok(public.search__filter_text('" Lead "'::jsonb) = 'lead'
           AND public.search__filter_text(NULL) IS NULL
           AND public.search__filter_text('true'::jsonb) = chr(1),
  'a word is trimmed and lower case; one that isn''t text matches nothing');
SELECT test.ok(public.search__filter_range('{}'::jsonb) IS NULL
           AND public.search__filter_range('{"from": "2026-11-01T00:00:00Z"}'::jsonb)
               = tstzrange('2026-11-01 00:00+00', NULL, '[)')
           AND isempty(public.search__filter_range('{"from": "soon"}'::jsonb))
           AND isempty(public.search__filter_range('{"from": 5}'::jsonb))
           AND isempty(public.search__filter_range('"today"'::jsonb))
           AND isempty(public.search__filter_range('{"from": "2026-11-05T00:00:00Z", "to": "2026-11-01T00:00:00Z"}'::jsonb)),
  'a span: either end open, {} is none, anything malformed is empty');

-- ── Notes ────────────────────────────────────────────────────────────────────

SELECT test.ok(test.found_as('A', ARRAY['note'], NULL) = 'F,FC1,FC2,HC,NI,NO,NP',
  'no filter: every note A can see', test.found_as('A', ARRAY['note'], NULL));
SELECT test.ok(test.found_as('A', ARRAY['note'], '{"notes": {"folder": "' || test.id('F') || '"}}') = 'FC1,FC2',
  'Folder keeps what is inside the page at any depth, not the page, never O''s private note',
  test.found_as('A', ARRAY['note'], '{"notes": {"folder": "' || test.id('F') || '"}}'));
SELECT test.ok(test.found_as('O', ARRAY['note'], '{"notes": {"folder": "' || test.id('F') || '"}}') = 'FC1,FC2,FP',
  'the owner finds their private note in the folder too');
SELECT test.ok(test.found_as('A', ARRAY['note'], '{"notes": {"folder": "' || test.id('HF') || '"}}') = ''
           AND test.found_as('O', ARRAY['note'], '{"notes": {"folder": "' || test.id('HF') || '"}}') = 'HC',
  'a folder A can''t see finds nothing for A, even what A could see inside it',
  test.found_as('A', ARRAY['note'], '{"notes": {"folder": "' || test.id('HF') || '"}}'));
SELECT test.ok(test.found_as('A', ARRAY['note'], '{"notes": {"folder": "inbox"}}') = 'NI'
           AND test.found_as('A', ARRAY['note'], '{"notes": {"folder": "Pages"}}') = 'F,FC1,FC2,HC,NO,NP',
  'Inbox keeps the Inbox; Pages everything A can see in Pages (HC too: its page is hidden, not its section)',
  test.found_as('A', ARRAY['note'], '{"notes": {"folder": "Pages"}}'));
SELECT test.ok(test.found_as('A', ARRAY['note'], '{"notes": {"tag": "' || test.id('T1') || '"}}') = 'FC1,NI'
           AND test.found_as('O', ARRAY['note'], '{"notes": {"tag": "' || test.id('T1') || '"}}') = 'FC1,FP,NI',
  'Tag keeps the tagged notes the caller can see',
  test.found_as('A', ARRAY['note'], '{"notes": {"tag": "' || test.id('T1') || '"}}'));
SELECT test.ok(test.found_as('A', ARRAY['note'], '{"notes": {"tag": "' || test.id('TD') || '"}}') = '',
  'a deleted tag keeps nothing');
SELECT test.ok(test.found_as('A', ARRAY['note'],
                 jsonb_build_object('notes', jsonb_build_object('edited',
                   jsonb_build_object('from', now() - interval '7 days')))) = 'F,FC1,FC2,HC,NI,NP',
  'Edited keeps what was last edited in the span',
  test.found_as('A', ARRAY['note'], jsonb_build_object('notes', jsonb_build_object('edited',
                   jsonb_build_object('from', now() - interval '7 days')))));
SELECT test.ok(test.found_as('A', ARRAY['note'],
                 jsonb_build_object('notes', jsonb_build_object('tag', test.id('T1'), 'folder', test.id('F')))) = 'FC1',
  'filters together keep what matches all of them');
SELECT test.ok(test.found_as('A', ARRAY['note'], '{"notes": {"folder": 7}}') = ''
           AND test.found_as('A', ARRAY['note'], '{"notes": {"folder": "somewhere"}}') = ''
           AND test.found_as('A', ARRAY['note'], '{"notes": {"tag": "nope"}}') = ''
           AND test.found_as('A', ARRAY['note'], '{"notes": {"edited": "yesterday"}}') = ''
           AND test.found_as('A', ARRAY['note'], '{"notes": {"edited": {"from": "soon"}}}') = '',
  'a malformed filter matches nothing, and never errors');
SELECT test.ok(test.found_as('A', ARRAY['note'], '{"notes": {"colour": "red"}, "weather": 1}') = 'F,FC1,FC2,HC,NI,NO,NP'
           AND test.found_as('A', ARRAY['note'], '[1, 2]') = 'F,FC1,FC2,HC,NI,NO,NP'
           AND test.found_as('A', ARRAY['note'], '{"notes": 3}') = 'F,FC1,FC2,HC,NI,NO,NP',
  'unknown keys, and filters that aren''t an object, are ignored');
SELECT test.ok(test.found_as('A', ARRAY['note', 'contact'], '{"notes": {"folder": "inbox"}}') = 'NI,P1,P2,P4',
  'a module''s filters narrow only that module''s rows',
  test.found_as('A', ARRAY['note', 'contact'], '{"notes": {"folder": "inbox"}}'));
SELECT test.ok(test.found_as('X', ARRAY['note'], '{"notes": {"folder": "inbox"}}') = '',
  'an outsider finds nothing, filtered or not');

-- ── Calendar ─────────────────────────────────────────────────────────────────

SELECT test.ok(test.found_as('A', ARRAY['event'], NULL) = 'E1,E2,E4,ER,ERU',
  'no filter: A''s own events and those on a calendar shared to view, never a private one',
  test.found_as('A', ARRAY['event'], NULL));
SELECT test.ok(test.found_as('A', ARRAY['event'], '{"calendar": {"calendar": "' || test.id('CAL') || '"}}') = 'E1,E2,ER,ERU',
  'Calendar keeps that calendar''s events');
SELECT test.ok(test.found_as('A', ARRAY['event'], '{"calendar": {"calendar": "' || test.id('CAL2') || '"}}') = ''
           AND test.found_as('O', ARRAY['event'], '{"calendar": {"calendar": "' || test.id('CAL2') || '"}}') = 'E3',
  'a calendar A can''t see finds nothing for A');
SELECT test.ok(test.found_as('A', ARRAY['event'],
                 '{"calendar": {"date": {"from": "2026-11-03T00:00:00Z", "to": "2026-11-04T00:00:00Z"}}}') = 'E1,E4,ER',
  'Date keeps the events on those days, a series running then too, never one that ended',
  test.found_as('A', ARRAY['event'],
                 '{"calendar": {"date": {"from": "2026-11-03T00:00:00Z", "to": "2026-11-04T00:00:00Z"}}}'));
SELECT test.ok(test.found_as('A', ARRAY['event'],
                 '{"calendar": {"date": {"from": "2026-11-03T15:00:00Z", "to": "2026-11-04T00:00:00Z"}}}') = 'ER'
           AND test.found_as('A', ARRAY['event'],
                 '{"calendar": {"date": {"from": "2026-11-03T14:59:00Z", "to": "2026-11-04T00:00:00Z"}}}') = 'E1,ER',
  'an event ending as the span starts is not in it (an end at midnight stays on its day)');
SELECT test.ok(test.found_as('A', ARRAY['event'], '{"calendar": {"date": {"to": "2026-11-04T00:00:00Z"}}}') = 'E1,E4,ER,ERU'
           AND test.found_as('A', ARRAY['event'], '{"calendar": {"date": {"from": "2026-11-04T00:00:00Z"}}}') = 'E2,ER',
  'a span open at either end');
SELECT test.ok(test.found_as('A', ARRAY['event'], jsonb_build_object('calendar', jsonb_build_object(
                 'calendar', test.id('CAL'),
                 'date', '{"from": "2026-11-03T00:00:00Z", "to": "2026-11-04T00:00:00Z"}'::jsonb))) = 'E1,ER',
  'Calendar and Date together');
SELECT test.ok(test.found_as('A', ARRAY['event'], '{"calendar": {"date": {"from": "x"}}}') = ''
           AND test.found_as('A', ARRAY['event'], '{"calendar": {"calendar": "work"}}') = ''
           AND test.found_as('A', ARRAY['event'],
                 '{"calendar": {"date": {"from": "2026-11-05T00:00:00Z", "to": "2026-11-01T00:00:00Z"}}}') = '',
  'a malformed calendar or span matches nothing');

-- ── Contacts ─────────────────────────────────────────────────────────────────

SELECT test.ok(test.found_as('A', ARRAY['contact', 'company'], NULL) = 'ACME,BETA,P1,P2,P4',
  'no filter: the people A can see and their companies', test.found_as('A', ARRAY['contact', 'company'], NULL));
SELECT test.ok(test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"company": "' || test.id('ACME') || '"}}') = 'ACME,P1'
           AND test.found_as('O', ARRAY['contact', 'company'], '{"contacts": {"company": "' || test.id('ACME') || '"}}') = 'ACME,P1,P3',
  'Company keeps its people and its own row, never O''s private person for A',
  test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"company": "' || test.id('ACME') || '"}}'));
SELECT test.ok(test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"company": "' || test.id('GAMMA') || '"}}') = '',
  'a company A sees no one at finds nothing for A');
SELECT test.ok(test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"tag": "' || test.id('T2') || '"}}') = 'BETA,P1'
           AND test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"tag": "' || test.id('T3') || '"}}') = ''
           AND test.found_as('O', ARRAY['contact', 'company'], '{"contacts": {"tag": "' || test.id('T3') || '"}}') = 'P3',
  'Tag keeps the tagged people and companies the caller can see',
  test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"tag": "' || test.id('T2') || '"}}'));
SELECT test.ok(test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"status": " Lead "}}') = 'P1'
           AND test.found_as('O', ARRAY['contact', 'company'], '{"contacts": {"status": "lead"}}') = 'P1,P5'
           AND test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"status": ""}}') = 'P4'
           AND test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"status": "vip"}}') = '',
  'Status keeps people with it ("" is none), never a company',
  test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"status": " Lead "}}'));
SELECT test.ok(test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"company": 5}}') = ''
           AND test.found_as('A', ARRAY['contact', 'company'], '{"contacts": {"status": ["lead"]}}') = '',
  'a malformed company or status matches nothing');

-- ── An API key filters the same way ──────────────────────────────────────────

SELECT test.ok(test.found_as_key('KA', ARRAY['note'], '{"notes": {"folder": "' || test.id('F') || '"}}') = 'FC1,FC2'
           AND test.found_as_key('KA', ARRAY['note'], '{"notes": {"folder": "' || test.id('HF') || '"}}') = ''
           AND test.found_as_key('KA', ARRAY['event'], '{"calendar": {"calendar": "' || test.id('CAL') || '"}}') = 'E1,E2,ER,ERU'
           AND test.found_as_key('KA', ARRAY['contact', 'company'], '{"contacts": {"company": "' || test.id('ACME') || '"}}') = 'ACME,P1',
  'A''s key gets A''s rows, filtered as A''s are',
  test.found_as_key('KA', ARRAY['note'], '{"notes": {"folder": "' || test.id('F') || '"}}'));

-- ── The chips' menus ─────────────────────────────────────────────────────────

SELECT test.ok(test.choices_as('A', 'notes') = 'folder:F,folder:FC1,tag:T1',
  'Notes: pages A can see with a page inside, and tags on notes A can see', test.choices_as('A', 'notes'));
SELECT test.ok(test.choices_as('O', 'notes') = 'folder:F,folder:FC1,folder:HF,tag:T1,tag:T3',
  'the owner''s menu holds their private folder and tag too', test.choices_as('O', 'notes'));
SELECT test.ok(test.choices_as('A', 'calendar') = 'calendar:CA,calendar:CAL,calendar:MINE_A',
  'Calendar: A''s own and those shared to view', test.choices_as('A', 'calendar'));
SELECT test.ok(test.value_as('A', format($q$SELECT c.detail FROM public.search_filter_choices(%L, 'calendar') c
                                            WHERE c.value = %L$q$, test.id('W'), test.id('CAL'))) = 'O',
  'a teammate''s calendar names its owner');
SELECT test.ok(test.choices_as('A', 'contacts') = 'company:ACME,company:BETA,status:,status:active,status:lead,tag:T2',
  'Contacts: companies, tags and statuses of what A can see', test.choices_as('A', 'contacts'));
SELECT test.ok(test.choices_as('O', 'contacts') = 'company:ACME,company:BETA,company:GAMMA,status:,status:active,status:lead,status:vip,tag:T2,tag:T3',
  'the owner''s menu holds the private ones', test.choices_as('O', 'contacts'));
SELECT test.ok(test.choices_as('X', 'notes') = '' AND test.choices_as('X', 'calendar') = ''
           AND test.choices_as('X', 'contacts') = '' AND test.choices_as('A', 'tasks') = '',
  'an outsider''s menus are empty; a module without server filters answers nothing');
SELECT test.ok(test.choices_as_key('KA', 'notes') = 'folder:F,folder:FC1,tag:T1'
           AND test.choices_as_key('KA', 'contacts') = test.choices_as('A', 'contacts'),
  'A''s key sees A''s menus', test.choices_as_key('KA', 'notes'));
