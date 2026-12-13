-- DP-9 · schema hygiene (specs/data-plane.md AC14, Assumptions 11, DB-PERF-1).
-- Trigger functions live in the non-exposed private schema; the 7 leading-prefix
-- indexes are gone; every foreign key has an index whose leading columns cover it;
-- the app roles end idle-in-transaction sessions after 60 s.

-- ── Trigger functions: none in an exposed schema ────────────────────────────
-- Exposed = supabase/config.toml [api] schemas. Extension members are the
-- extension's own and move with ALTER EXTENSION, so they are left out.
SELECT test.ok(NOT EXISTS (
         SELECT 1 FROM pg_proc p
          WHERE p.prorettype = 'trigger'::regtype
            AND p.pronamespace IN ('public'::regnamespace, 'graphql_public'::regnamespace)
            AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass
                              AND d.objid = p.oid AND d.deptype = 'e')),
  'no trigger function lives in an exposed schema (public, graphql_public)',
  (SELECT string_agg(p.oid::regprocedure::text, ', ') FROM pg_proc p
    WHERE p.prorettype = 'trigger'::regtype
      AND p.pronamespace IN ('public'::regnamespace, 'graphql_public'::regnamespace)));

SELECT test.ok(NOT EXISTS (
         SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
          WHERE NOT t.tgisinternal
            AND p.pronamespace IN ('public'::regnamespace, 'graphql_public'::regnamespace)),
  'no trigger fires a function in an exposed schema');

SELECT test.ok(to_regprocedure('private.perm_enforce_write()') IS NOT NULL
               AND to_regprocedure('private.tasks_notify_spine()') IS NOT NULL
               AND to_regprocedure('private.perm_members_resolve()') IS NOT NULL
               AND to_regprocedure('public.perm_enforce_write()') IS NULL,
  'the trigger functions moved to private under their own names');

SELECT test.ok((SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
                 WHERE NOT t.tgisinternal AND p.pronamespace = 'private'::regnamespace
                   AND t.tgrelid = 'public.workspace_members'::regclass
                   AND p.proname = 'perm_members_resolve') = 1,
  'the triggers stay bound to the moved functions');

SELECT test.ok(NOT has_schema_privilege('authenticated', 'private', 'USAGE')
               AND NOT has_schema_privilege('anon', 'private', 'USAGE'),
  'clients get no usage on private');

-- A moved trigger still fires, for a client too (no USAGE on private needed).
SELECT test.person('O');
SELECT test.person('E');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Hygiene Labs');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('W'), test.id('E'), 'member');
SELECT test.ok((SELECT cardinality(perms) > 0 FROM public.workspace_members
                 WHERE workspace_id = test.id('W') AND user_id = test.id('E')),
  'perm_members_resolve (now in private) still fills a new member''s perms');
INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, position, updated_at)
VALUES (test.id('B'), test.id('W'), test.id('E'), 'Mine', false, '0001', '2000-01-01');
SELECT test.ok(test.as_user('E', format('UPDATE public.buckets SET name = %L WHERE id = %L', 'Renamed', test.id('B'))) = 'ok 1',
  'a member''s own write goes through the moved triggers');
SELECT test.ok((SELECT updated_at > '2001-01-01' FROM public.buckets WHERE id = test.id('B')),
  'the moved stamp trigger still stamps updated_at on a client write');

-- ── Leading-prefix indexes: gone (a longer index leads with the same columns) ─
SELECT test.ok(NOT EXISTS (
         SELECT 1 FROM unnest(ARRAY['idx_workspace_members_workspace_id', 'buckets_workspace_id_idx',
                                    'tasks_workspace_id_idx', 'tag_links_workspace_id_idx',
                                    'task_relations_workspace_id_idx', 'chat_messages_workspace_id_idx',
                                    'resource_grants_resource_idx']) AS i
          WHERE to_regclass('public.' || i) IS NOT NULL),
  'the 7 leading-prefix indexes are dropped',
  (SELECT string_agg(i, ', ') FROM unnest(ARRAY['idx_workspace_members_workspace_id', 'buckets_workspace_id_idx',
                                    'tasks_workspace_id_idx', 'tag_links_workspace_id_idx',
                                    'task_relations_workspace_id_idx', 'chat_messages_workspace_id_idx',
                                    'resource_grants_resource_idx']) AS i
    WHERE to_regclass('public.' || i) IS NOT NULL));

SELECT test.ok((SELECT count(*) FROM pg_index i
                 WHERE i.indrelid = r::regclass AND i.indpred IS NULL
                   AND (SELECT array_agg(a.attname::text ORDER BY k.n)
                          FROM unnest(i.indkey) WITH ORDINALITY k(att, n)
                          JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.att
                         WHERE k.n <= cardinality(c)) = c) > 0,
  format('%s still has an index leading with (%s)', r, array_to_string(c, ', ')))
  FROM (VALUES ('public.workspace_members', ARRAY['workspace_id']), ('public.buckets', ARRAY['workspace_id']),
               ('public.tasks', ARRAY['workspace_id']), ('public.tag_links', ARRAY['workspace_id']),
               ('public.task_relations', ARRAY['workspace_id']), ('public.chat_messages', ARRAY['workspace_id']),
               ('public.resource_grants', ARRAY['resource_type', 'resource_id'])) AS v(r, c);

-- ── Foreign keys: each covered by an index whose leading columns hold its columns ─
SELECT test.ok(NOT EXISTS (
         SELECT 1 FROM pg_constraint c
          WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
            AND NOT EXISTS (SELECT 1 FROM pg_index i
                             WHERE i.indrelid = c.conrelid AND i.indisvalid
                               AND (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey)),
  'every foreign key in public has a covering index',
  (SELECT string_agg(c.conrelid::regclass || '.' || c.conname, ', ') FROM pg_constraint c
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
      AND NOT EXISTS (SELECT 1 FROM pg_index i
                       WHERE i.indrelid = c.conrelid AND i.indisvalid
                         AND (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey)));

SELECT test.ok((SELECT count(*) FROM pg_constraint c
                 WHERE c.contype = 'f' AND c.conname IN (
                   'notes_parent_id_fkey', 'note_updates_note_id_fkey', 'note_favorites_note_id_fkey',
                   'note_bodies_note_id_fkey', 'search_recents_workspace_id_fkey', 'slot_offers_workspace_id_fkey',
                   'anw_questions_workspace_id_fkey', 'anw_questions_asked_by_fkey', 'anw_questions_answered_by_fkey',
                   'anw_wakes_message_id_fkey', 'anw_wakes_thread_root_id_fkey', 'anw_runs_progress_message_id_fkey',
                   'anw_runs_thread_root_id_fkey', 'anw_workspace_state_paused_all_by_fkey')
                   AND EXISTS (SELECT 1 FROM pg_index i
                                WHERE i.indrelid = c.conrelid AND i.indisvalid
                                  AND (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey)) = 14,
  'the 14 foreign keys the audit found uncovered now have an index');

-- ── Idle-in-transaction timeout on the app roles ────────────────────────────
SELECT test.ok(EXISTS (SELECT 1 FROM pg_db_role_setting s
                        WHERE s.setrole = r::regrole AND s.setdatabase = 0
                          AND 'idle_in_transaction_session_timeout=60s' = ANY (s.setconfig)),
  format('%s ends idle-in-transaction sessions after 60 s', r))
  FROM unnest(ARRAY['authenticator', 'authenticated', 'anon', 'service_role']) AS r;
