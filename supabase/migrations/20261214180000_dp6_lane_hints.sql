-- DP-6 (specs/data-plane.md AC11, AC12; decisions 5–6): lane hints. A write to
-- a Tasks-family table no longer travels to clients as rows over Postgres
-- Changes. Instead each transaction tells the workspace's private topic
-- `ws:<id>` which lanes changed (sync_pull's lane names), once, at commit, and
-- clients pull those lanes through sync_pull, where RLS reads every row once.
--
-- Why this shape:
--   - Statement triggers with transition tables note (topic, lane) once per
--     statement, not once per row: a 5,000-row import costs one insert here.
--   - private.hint_pending gathers a transaction's lanes; a deferred
--     constraint trigger sends one message per topic at commit, so a burst of
--     writes in one transaction is one message, and a rolled-back write says
--     nothing (the pattern of 20261016120000_notes_live_channel.sql).
--   - A message carries lane names only, never ids or titles: Realtime keeps
--     messages for days, out of reach of erasure.
--   - Sending never fails the user's commit: every send is guarded and only
--     warns.
--   - Members read `ws:<id>`, each person reads their own `u:<id>` (for lanes
--     that are one person's, later), and nobody sends on either: there is no
--     INSERT policy, only the definer sender writes.
-- The supabase_realtime publication stays as is: older builds still listen
-- with Postgres Changes until they update.

-- 57 triggers on 19 busy tables, each locking out writes until this commits:
-- give up rather than queue everyone behind one long writer.
SET LOCAL lock_timeout = '5s';

-- ── What a transaction changed, waiting for its commit ───────────────────────

CREATE TABLE IF NOT EXISTS private.hint_pending (
  tx    bigint NOT NULL DEFAULT txid_current(),
  topic text   NOT NULL,
  lane  text   NOT NULL,
  -- One row per topic and lane per transaction, however many rows it wrote.
  PRIMARY KEY (tx, topic, lane)
);
ALTER TABLE private.hint_pending ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.hint_pending FROM PUBLIC, anon, authenticated;

-- ── The collector: one per statement ─────────────────────────────────────────

-- TG_ARGV[0] is the lane; TG_ARGV[1] = 'task' keeps only rows on a task (the
-- comment and attachment tables also hold other modules' rows). The transition
-- tables are read through EXECUTE because the filter column exists only on
-- some tables.
CREATE OR REPLACE FUNCTION private.hints__collect() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_only text := CASE WHEN TG_NARGS > 1 THEN ' AND r.entity_type = ''task''' ELSE '' END;
  v_rel text;
BEGIN
  FOREACH v_rel IN ARRAY CASE TG_OP
    WHEN 'INSERT' THEN ARRAY['new_rows']
    WHEN 'DELETE' THEN ARRAY['old_rows']
    ELSE ARRAY['old_rows', 'new_rows'] END
  LOOP
    EXECUTE format(
      'INSERT INTO private.hint_pending (topic, lane)
       SELECT DISTINCT ''ws:'' || r.workspace_id::text, $1 FROM %I r
       WHERE r.workspace_id IS NOT NULL%s
       ON CONFLICT DO NOTHING', v_rel, v_only)
    USING TG_ARGV[0];
  END LOOP;
  RETURN NULL;
END;
$fn$;

-- ── The sender: once per transaction, at commit ─────────────────────────────

CREATE OR REPLACE FUNCTION private.hints__send() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  r record;
BEGIN
  -- The first deferred firing of the transaction sends everything; the rest
  -- find nothing left. Nothing here may fail the commit.
  BEGIN
    FOR r IN
      WITH mine AS (
        DELETE FROM private.hint_pending p WHERE p.tx = txid_current() RETURNING p.topic, p.lane
      )
      SELECT m.topic, array_agg(DISTINCT m.lane ORDER BY m.lane) AS lanes FROM mine m GROUP BY m.topic
    LOOP
      BEGIN
        PERFORM realtime.send(jsonb_build_object('lanes', to_jsonb(r.lanes)), 'changed', r.topic, true);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'hints__send: % (topic %)', SQLERRM, r.topic;
      END;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'hints__send: %', SQLERRM;
  END;
  RETURN NULL;
END;
$fn$;

DROP TRIGGER IF EXISTS hints_send ON private.hint_pending;
CREATE CONSTRAINT TRIGGER hints_send
  AFTER INSERT ON private.hint_pending
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.hints__send();

REVOKE ALL ON FUNCTION private.hints__collect() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.hints__send() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.hints__collect() TO service_role;
GRANT EXECUTE ON FUNCTION private.hints__send() TO service_role;

-- ── Every Tasks-family table → its lane ─────────────────────────────────────

DO $do$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('tasks', 'tasks', false),
    ('buckets', 'buckets', false),
    ('project_statuses', 'statuses', false),
    ('task_completions', 'completions', false),
    ('tags', 'tags', false),
    ('comments', 'comments', true),
    ('task_queue', 'queue', false),
    ('tag_links', 'tagLinks', false),
    ('task_relations', 'relations', false),
    ('areas', 'areas', false),
    ('sections', 'sections', false),
    ('teams', 'teams', false),
    ('team_members', 'teamMembers', false),
    ('task_sessions', 'sessions', false),
    ('task_reminders', 'reminders', false),
    ('task_waiting', 'waiting', false),
    ('task_views', 'views', false),
    ('agent_sessions', 'agentSessions', false),
    ('attachments', 'attachments', true)
  ) AS v(tbl, lane, only_tasks)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS hints_insert ON public.%I', f.tbl);
    EXECUTE format('DROP TRIGGER IF EXISTS hints_update ON public.%I', f.tbl);
    EXECUTE format('DROP TRIGGER IF EXISTS hints_delete ON public.%I', f.tbl);
    EXECUTE format(
      'CREATE TRIGGER hints_insert AFTER INSERT ON public.%I REFERENCING NEW TABLE AS new_rows
       FOR EACH STATEMENT EXECUTE FUNCTION private.hints__collect(%L%s)',
      f.tbl, f.lane, CASE WHEN f.only_tasks THEN ', ''task''' ELSE '' END);
    EXECUTE format(
      'CREATE TRIGGER hints_update AFTER UPDATE ON public.%I REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
       FOR EACH STATEMENT EXECUTE FUNCTION private.hints__collect(%L%s)',
      f.tbl, f.lane, CASE WHEN f.only_tasks THEN ', ''task''' ELSE '' END);
    EXECUTE format(
      'CREATE TRIGGER hints_delete AFTER DELETE ON public.%I REFERENCING OLD TABLE AS old_rows
       FOR EACH STATEMENT EXECUTE FUNCTION private.hints__collect(%L%s)',
      f.tbl, f.lane, CASE WHEN f.only_tasks THEN ', ''task''' ELSE '' END);
  END LOOP;
END;
$do$;

-- ── Who may listen ───────────────────────────────────────────────────────────

-- The join check reads the caller itself and never takes a person. A topic
-- that isn't a well-formed `ws:<uuid>` or the caller's own `u:<id>` is
-- refused, never an error.
CREATE OR REPLACE FUNCTION public.realtime_hint_topic_allowed(p_topic text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL OR p_topic IS NULL THEN
    RETURN false;
  END IF;
  IF p_topic = 'u:' || v_me::text THEN
    RETURN true;
  END IF;
  IF p_topic ~ '^ws:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN coalesce(public.tasks__is_member(substr(p_topic, 4)::uuid, v_me), false);
  END IF;
  RETURN false;
END;
$fn$;

REVOKE ALL ON FUNCTION public.realtime_hint_topic_allowed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.realtime_hint_topic_allowed(text) TO authenticated, service_role;

DROP POLICY IF EXISTS realtime_hints_read ON realtime.messages;
CREATE POLICY realtime_hints_read ON realtime.messages FOR SELECT TO authenticated
  USING (realtime.messages.extension = 'broadcast'
         AND (SELECT public.realtime_hint_topic_allowed((SELECT realtime.topic()))));
-- (No INSERT policy: a client can't broadcast or track presence on a hint topic.)

-- ── Assert ───────────────────────────────────────────────────────────────────

DO $do$
DECLARE
  fn text;
  missing text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['private.hints__collect()', 'private.hints__send()'] LOOP
    IF has_function_privilege('authenticated', fn, 'EXECUTE')
       OR has_function_privilege('anon', fn, 'EXECUTE')
       OR NOT has_function_privilege('service_role', fn, 'EXECUTE') THEN
      RAISE EXCEPTION '% is internal: no client may call it.', fn;
    END IF;
  END LOOP;
  IF has_function_privilege('anon', 'public.realtime_hint_topic_allowed(text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.realtime_hint_topic_allowed(text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.realtime_hint_topic_allowed(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'realtime_hint_topic_allowed must be callable by signed-in people and the service role only.';
  END IF;
  IF has_table_privilege('authenticated', 'private.hint_pending', 'SELECT,INSERT,UPDATE,DELETE')
     OR has_table_privilege('anon', 'private.hint_pending', 'SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'Clients must hold nothing on private.hint_pending.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'realtime' AND tablename = 'messages'
                 AND policyname = 'realtime_hints_read' AND cmd = 'SELECT')
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'realtime' AND tablename = 'messages'
                AND policyname LIKE 'realtime_hints%' AND cmd <> 'SELECT') THEN
    RAISE EXCEPTION 'The hint policy is not as intended (read-only).';
  END IF;
  SELECT string_agg(t.tbl, ', ') INTO missing
  FROM unnest(ARRAY['tasks', 'buckets', 'project_statuses', 'task_completions', 'tags', 'comments', 'task_queue', 'tag_links', 'task_relations', 'areas', 'sections', 'teams', 'team_members', 'task_sessions', 'task_reminders', 'task_waiting', 'task_views', 'agent_sessions', 'attachments']) AS t(tbl)
  WHERE (SELECT count(*) FROM pg_trigger g
         WHERE g.tgrelid = ('public.' || t.tbl)::regclass AND NOT g.tgisinternal
           AND g.tgname IN ('hints_insert', 'hints_update', 'hints_delete')) <> 3;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Tasks-family tables without their three hint triggers: %', missing;
  END IF;
  -- realtime.send inserts as the function's owner and turns a refusal into a
  -- warning, so the owner must bypass RLS on realtime.messages.
  IF NOT (SELECT r.rolbypassrls FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
          WHERE p.oid = 'private.hints__send()'::regprocedure) THEN
    RAISE EXCEPTION 'hints__send must be owned by a role that bypasses RLS (postgres).';
  END IF;
END;
$do$;
