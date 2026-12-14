-- DP-9 · schema hygiene (specs/data-plane.md AC14, Assumptions 11; DB-PERF-1).
--
-- 1. Every trigger function in public moves to the non-exposed private schema, so
--    PostgREST's schema cache stops carrying ~160 functions nobody can call over
--    the API. ALTER FUNCTION … SET SCHEMA keeps the function's OID, so every
--    trigger stays bound and its grants stay as they were; a trigger fires its
--    function by OID, so clients need no USAGE on private. Refuses first when a
--    function body names one of them (public.<fn> or <fn>(…)): that call would break,
--    and when one is owned by a role the applying role can't act for (leaving it
--    behind would split it: later files redefine it as private.<fn> while its
--    trigger keeps firing the public copy).
--    From here on a trigger function is created in private (migration-lint
--    trigger-functions-private), never as public.<fn>, which would make a second copy.
-- 2. The 7 leading-prefix indexes go: each is the leading column(s) of a longer
--    non-partial btree on the same table, which serves every reader and the FK. Each
--    drop refuses when that longer index is missing.
-- 3. The 14 foreign keys with no index whose leading columns hold their columns get
--    one (the Supabase advisor's unindexed_foreign_keys rule). Where an existing
--    single-column index would become the leading prefix of the new one, the new one
--    replaces it (notes_parent_idx, note_favorites_note_idx).
-- 4. The app roles end idle-in-transaction sessions after 60 s.
--
-- One transaction, so no CONCURRENTLY: the tables are small, and lock_timeout makes
-- a busy table fail the release fast instead of queueing writes behind it.

SET LOCAL lock_timeout = '5s';

-- ── 1. Trigger functions → private ──────────────────────────────────────────
DO $do$
DECLARE
  v_callers text;
  r record;
BEGIN
  SELECT string_agg(DISTINCT format('%s.%s names %s', cn.nspname, c.proname, t.proname), '; ')
    INTO v_callers
    FROM pg_proc t
    JOIN pg_proc c ON c.oid <> t.oid
    JOIN pg_namespace cn ON cn.oid = c.pronamespace
   WHERE t.pronamespace = 'public'::regnamespace
     AND t.prorettype = 'trigger'::regtype
     AND cn.nspname NOT IN ('pg_catalog', 'information_schema')
     AND (c.prosrc ~ ('\mpublic\.' || t.proname || '\M') OR c.prosrc ~ ('\m' || t.proname || '\s*\('));
  IF v_callers IS NOT NULL THEN
    RAISE EXCEPTION 'DP-9: a function body names a trigger function that is moving to private: %', v_callers;
  END IF;

  SELECT string_agg(format('%s (owner %s)', p.proname, p.proowner::regrole), ', ') INTO v_callers
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.prorettype = 'trigger'::regtype
     AND NOT pg_has_role(current_user, p.proowner, 'USAGE');
  IF v_callers IS NOT NULL THEN
    RAISE EXCEPTION 'DP-9: % can''t move these trigger functions to private: %', current_user, v_callers;
  END IF;

  FOR r IN
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.prorettype = 'trigger'::regtype
       AND NOT EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
     ORDER BY p.proname
  LOOP
    EXECUTE format('ALTER FUNCTION public.%I(%s) SET SCHEMA private', r.proname, r.args);
  END LOOP;
END;
$do$;

-- ── 2. Leading-prefix indexes ───────────────────────────────────────────────
DO $do$
DECLARE
  v_name text;
  v_idx pg_index;
BEGIN
  FOREACH v_name IN ARRAY ARRAY[
    'idx_workspace_members_workspace_id', 'buckets_workspace_id_idx', 'tasks_workspace_id_idx',
    'tag_links_workspace_id_idx', 'task_relations_workspace_id_idx', 'chat_messages_workspace_id_idx',
    'resource_grants_resource_idx'] LOOP
    SELECT * INTO v_idx FROM pg_index WHERE indexrelid = to_regclass('public.' || v_name);
    CONTINUE WHEN v_idx.indexrelid IS NULL;
    IF NOT EXISTS (
      SELECT 1 FROM pg_index o JOIN pg_class oc ON oc.oid = o.indexrelid
       WHERE o.indrelid = v_idx.indrelid AND o.indexrelid <> v_idx.indexrelid
         AND o.indisvalid AND o.indpred IS NULL AND o.indnkeyatts > v_idx.indnkeyatts
         AND oc.relam = (SELECT oid FROM pg_am WHERE amname = 'btree')
         AND (o.indkey::int2[])[0:v_idx.indnkeyatts - 1] = (v_idx.indkey::int2[])[0:v_idx.indnkeyatts - 1]
         AND o.indexprs IS NULL) THEN
      RAISE EXCEPTION 'DP-9: no longer btree leads with the columns of %, refusing to drop it', v_name;
    END IF;
    EXECUTE format('DROP INDEX public.%I', v_name);
  END LOOP;
END;
$do$;

-- ── 3. Indexes for the uncovered foreign keys ───────────────────────────────
-- notes (workspace_id, parent_id) → notes: replaces notes_parent_idx (parent_id).
CREATE INDEX IF NOT EXISTS notes_parent_ws_idx ON public.notes (parent_id, workspace_id) WHERE parent_id IS NOT NULL;
DROP INDEX IF EXISTS public.notes_parent_idx;
-- note_favorites (workspace_id, note_id) → notes: replaces note_favorites_note_idx (note_id).
CREATE INDEX IF NOT EXISTS note_favorites_note_ws_idx ON public.note_favorites (note_id, workspace_id);
DROP INDEX IF EXISTS public.note_favorites_note_idx;
CREATE INDEX IF NOT EXISTS note_updates_note_ws_idx ON public.note_updates (note_id, workspace_id);
CREATE INDEX IF NOT EXISTS note_bodies_note_ws_idx ON public.note_bodies (note_id, workspace_id);
CREATE INDEX IF NOT EXISTS search_recents_workspace_idx ON public.search_recents (workspace_id);
CREATE INDEX IF NOT EXISTS slot_offers_workspace_idx ON public.slot_offers (workspace_id);
CREATE INDEX IF NOT EXISTS anw_questions_workspace ON public.anw_questions (workspace_id);
CREATE INDEX IF NOT EXISTS anw_questions_asked_by ON public.anw_questions (asked_by);
CREATE INDEX IF NOT EXISTS anw_questions_answered_by ON public.anw_questions (answered_by) WHERE answered_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS anw_wakes_message ON public.anw_wakes (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS anw_wakes_thread_root ON public.anw_wakes (thread_root_id) WHERE thread_root_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS anw_runs_progress_message ON public.anw_runs (progress_message_id) WHERE progress_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS anw_runs_thread_root ON public.anw_runs (thread_root_id) WHERE thread_root_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS anw_workspace_state_paused_all_by ON public.anw_workspace_state (paused_all_by) WHERE paused_all_by IS NOT NULL;

-- ── 4. Idle-in-transaction timeout on the app roles ─────────────────────────
-- authenticator is PostgREST's login role (applies at connect); PostgREST also
-- applies the impersonated role's settings per request.
ALTER ROLE authenticator SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE authenticated SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE anon SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE service_role SET idle_in_transaction_session_timeout = '60s';

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
