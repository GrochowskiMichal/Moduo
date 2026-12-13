-- CREW-2 (specs/anw-crew.md AC4, AC5, AC10): stored names everywhere on the server.
--
-- AC4: every server-made text that named "D.I. <first name>" (labels,
-- refusals, lease refusals, notices, the daily summary, limit lines, chat
-- command confirmations, the runner's claim) now names the agent's stored
-- name, through anw__di_label. The derived anw__di_name is dropped.
-- The connector's read (anw_key_di) answers the name and the person apart;
-- the cloud fallback's read carries the name for its offline line; the
-- runner's claim carries the agent's model and effort (for CREW-6).
-- AC5: "addressed to my D.I." means any of my live agents (anw_threads_for_me);
-- Board approvals already cover every agent of mine (principal = me), and a
-- sibling's mention is already its person's instruction (anw__wake_before_insert
-- resolves asked_by to the asking agent's person).
-- AC10: "@<Name> pause|resume|stop" already loops per mentioned agent; its
-- confirmations now read the agent's name.
-- M3: the "D.I." channel is "Crew": new ones (anw__enable_workspace) and
-- existing ones (anw__crew_rename_rooms, "Crew 2" when the name is taken).
-- OAuth apps can't take the name of an agent in a workspace they'd reach.
--
-- Builds on the live bodies (pg_get_functiondef) of every function that
-- called anw__di_name, and on CREW-1 (20261213180000_anw_crew.sql).
-- Re-runnable.

SET LOCAL lock_timeout = '5s';

DO $do$
BEGIN
  IF to_regprocedure('public.anw__di_label(uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'delegated_identities' AND column_name = 'name') THEN
    RAISE EXCEPTION 'CREW-2 needs CREW-1 (20261213180000_anw_crew.sql) applied first.';
  END IF;
END;
$do$;

-- ── The label: the stored name, never derived from the person ───────────────

-- A row from before crews that the backfill skipped (a revoked one) reads
-- "<first name>'s agent", as CREW-1 names live ones.
CREATE OR REPLACE FUNCTION public.anw__di_label(p_di_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(d.name,
           coalesce(left(nullif((regexp_split_to_array(btrim(coalesce(p.display_name, '')), '\s+'))[1], ''), 12),
                    'Member') || '''s agent')
    FROM public.delegated_identities d
    LEFT JOIN public.profiles p ON p.id = d.principal_id
   WHERE d.id = p_di_id
$function$;

COMMENT ON FUNCTION public.anw__di_label(uuid) IS
  'CREW-2: an agent''s name: the stored one, else "<first name>''s agent" (a row from before crews). Internal: the service role only.';

REVOKE ALL ON FUNCTION public.anw__di_label(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_label(uuid) TO service_role;

-- ── Every caller of anw__di_name, re-cut from its live body ────────────────
-- Each call has the form anw__di_name(x.principal_id, x.workspace_id) for a
-- delegated_identities row x; it becomes anw__di_label(x.id). CREATE OR
-- REPLACE keeps each function's grants, owner and comment. A call in any
-- other form stops the migration.

DO $do$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname IN ('public', 'private')
       AND p.proname <> 'anw__di_name'
       AND p.prosrc ~ 'anw__di_name\('
     ORDER BY 1
  LOOP
    v_def := pg_get_functiondef(r.fn);
    v_new := regexp_replace(v_def,
      'public\.anw__di_name\((\w+)\.principal_id, \1\.workspace_id\)', 'public.anw__di_label(\1.id)', 'g');
    IF v_new ~ 'anw__di_name\(' THEN
      RAISE EXCEPTION '% calls anw__di_name in a form this migration doesn''t know; redefine it by hand.', r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END;
$do$;

-- Small wording, changed in place from the live bodies.
CREATE OR REPLACE FUNCTION pg_temp.recut(p_fn regprocedure, p_old text, p_new text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_def text := pg_get_functiondef(p_fn);
BEGIN
  -- Already cut (a re-run): the new text may contain the old, so look for it first.
  IF position(p_new IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(p_old IN v_def) = 0 THEN
    RAISE EXCEPTION '% isn''t the body this migration expects; redefine it by hand.', p_fn;
  END IF;
  EXECUTE replace(v_def, p_old, p_new);
END;
$$;

SELECT pg_temp.recut('public.anw__lease_refuse(public.anw_leases)'::regprocedure,
  $o$coalesce(v_name, 'another D.I.')$o$, $n$coalesce(v_name, 'another agent')$n$);
SELECT pg_temp.recut('private.anw__chat_command()'::regprocedure,
  $o$'Stopped. No D.I. will continue this thread.'$o$, $n$'Stopped. No agent will continue this thread.'$n$);
SELECT pg_temp.recut('private.anw__chat_command()'::regprocedure,
  $o$-- "@D.I. <Person> pause|resume|stop" from that D.I.'s own person.$o$,
  $n$-- "@<Name> pause|resume|stop" from that agent's own person, per agent (CREW-2).$n$);

-- M3: every refusal, notice and playbook line that sends someone to "the
-- D.I. channel" names "the Crew channel" (the channel is renamed below; an
-- agent that looks it up by name must find it).
DO $do$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname IN ('public', 'private') AND p.prosrc LIKE '%D.I. channel%'
     ORDER BY 1
  LOOP
    EXECUTE replace(pg_get_functiondef(r.fn), 'D.I. channel', 'Crew channel');
  END LOOP;
END;
$do$;

-- ── The connector's read: name and person apart ────────────────────────────

CREATE OR REPLACE FUNCTION public.anw_key_di(p_key_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ws   uuid;
  v_di   public.delegated_identities;
BEGIN
  SELECT k.workspace_id INTO v_ws FROM public.workspace_api_keys k WHERE k.id = p_key_id;
  IF v_ws IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM public.anw__guard(v_ws);
  SELECT d.* INTO v_di
    FROM public.workspace_api_keys k
    JOIN public.delegated_identities d ON d.id = k.di_id AND d.workspace_id = k.workspace_id
   WHERE k.id = p_key_id;
  IF v_di.id IS NULL THEN
    RETURN NULL;
  END IF;
  -- CREW-2: the agent's stored name and its person's first name, apart.
  RETURN jsonb_build_object(
    'id', v_di.id,
    'name', public.anw__di_label(v_di.id),
    'person', coalesce(nullif(split_part(btrim(
                (SELECT p.display_name FROM public.profiles p WHERE p.id = v_di.principal_id)), ' ', 1), ''), 'its person'),
    'state', v_di.state,
    'mandate', v_di.mandate);
END;
$function$;

-- ── AC5: addressed to any of my agents ─────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw_threads_for_me(p_workspace_id uuid)
 RETURNS TABLE(root_id uuid, di_act text, topic_type text, topic_id uuid, topic_label text, body text, di_id uuid, author_label text, addressed_di uuid, addressed_to_me boolean, reply_count integer, last_reply_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_key uuid := public.module_api_key_id();
  v_my_dis uuid[];
  v_types text[] := ARRAY['task', 'bucket', 'note', 'event'];
BEGIN
  -- Membership first: a non-member learns nothing, not even the switch.
  IF v_me IS NULL OR NOT (
       EXISTS (SELECT 1 FROM public.workspace_members wm WHERE wm.workspace_id = p_workspace_id AND wm.user_id = v_me)
       OR EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id AND w.owner_id = v_me)) THEN
    RAISE EXCEPTION 'Not a member of this workspace.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(p_workspace_id);
  IF v_key IS NOT NULL THEN
    -- A key answers only in its own workspace, and the list is chat text:
    -- Chat: View (capped by its creator and its D.I.'s mandate), as chat__key_actor.
    IF NOT EXISTS (
         SELECT 1 FROM public.workspace_api_keys k
          WHERE k.id = v_key AND k.workspace_id = p_workspace_id AND k.revoked_at IS NULL
            AND (k.expires_at IS NULL OR k.expires_at > now())) THEN
      RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
    END IF;
    IF public.module_api_key_scope(p_workspace_id, 'chat', 'chat') NOT IN ('view', 'edit') THEN
      RAISE EXCEPTION 'This API key can''t read chat — give it Chat: View in Workspace settings → API keys.'
        USING ERRCODE = '42501';
    END IF;
    -- A thread names its item only for types of modules the key holds View on.
    v_types := ARRAY(
      SELECT x FROM unnest(v_types) AS x
       WHERE public.module_api_key_scope(p_workspace_id,
               CASE x WHEN 'note' THEN 'notes' WHEN 'event' THEN 'calendar' ELSE 'tasks' END,
               CASE x WHEN 'note' THEN 'notes' WHEN 'event' THEN 'calendar' ELSE 'tasks' END) IN ('view', 'edit'));
  END IF;
  -- CREW-2: addressed to any of my live agents, not just one; a key bound to
  -- an agent answers for that agent alone, so siblings don't both take a thread.
  v_my_dis := CASE WHEN v_key IS NOT NULL AND public.perm_di_id() IS NOT NULL
                   THEN ARRAY[public.perm_di_id()]
                   ELSE ARRAY(SELECT d.id FROM public.delegated_identities d
                               WHERE d.workspace_id = p_workspace_id AND d.principal_id = v_me AND d.state <> 'revoked')
              END;

  RETURN QUERY
  WITH readable AS (
    SELECT unnest(ARRAY(SELECT public.chat__readable_channel_ids(p_workspace_id, v_me))) AS id
  ), roots AS (
    SELECT m.*
      FROM public.chat_messages m
      JOIN public.chat_channels c ON c.id = m.channel_id AND c.anw_room AND c.deleted_at IS NULL
      JOIN readable r ON r.id = m.channel_id
     WHERE m.workspace_id = p_workspace_id AND m.parent_id IS NULL AND m.kind = 'message'
       AND m.topic_id IS NOT NULL AND m.wrapped_at IS NULL AND m.deleted_at IS NULL
  )
  SELECT rt.id, rt.di_act,
         CASE WHEN rt.topic_type = ANY (v_types) THEN rt.topic_type END,
         CASE WHEN rt.topic_type = ANY (v_types) THEN rt.topic_id END,
         CASE WHEN rt.topic_type = ANY (v_types) THEN
           coalesce(en.label, CASE WHEN rt.topic_type = 'task' THEN (SELECT t.title FROM public.tasks t WHERE t.id = rt.topic_id) END)
         END,
         rt.body, rt.di_id, rt.author_label, rt.addressed_di,
         ((rt.addressed_di = ANY (v_my_dis) OR EXISTS (
            SELECT 1 FROM public.chat_messages y
             WHERE y.parent_id = rt.id AND y.addressed_di = ANY (v_my_dis) AND y.deleted_at IS NULL))),
         rt.reply_count, rt.last_reply_at, rt.created_at
    FROM roots rt
    LEFT JOIN public.entities en
      ON en.workspace_id = p_workspace_id AND en.entity_type = rt.topic_type AND en.entity_id = rt.topic_id
   WHERE (
           public.anw__connected(p_workspace_id, v_me, rt.topic_type, rt.topic_id)
           -- Addressed to any of my agents (the root or a reply in its thread).
           OR ((rt.addressed_di = ANY (v_my_dis) OR EXISTS (
                 SELECT 1 FROM public.chat_messages y
                  WHERE y.parent_id = rt.id AND y.addressed_di = ANY (v_my_dis) AND y.deleted_at IS NULL)))
           OR v_me = ANY (coalesce(rt.mentioned_user_ids, '{}'::uuid[]))
           OR EXISTS (SELECT 1 FROM public.chat_messages y
                       WHERE y.parent_id = rt.id AND y.deleted_at IS NULL
                         AND v_me = ANY (coalesce(y.mentioned_user_ids, '{}'::uuid[])))
           OR EXISTS (SELECT 1 FROM public.entity_links l
                       WHERE l.workspace_id = p_workspace_id
                         AND l.deleted_at IS NULL
                         AND ((l.source_type = rt.topic_type AND l.source_id = rt.topic_id
                               AND public.anw__connected(p_workspace_id, v_me, l.target_type, l.target_id))
                           OR (l.target_type = rt.topic_type AND l.target_id = rt.topic_id
                               AND public.anw__connected(p_workspace_id, v_me, l.source_type, l.source_id))))
         )
     AND public.perm_can_see_entity(p_workspace_id, rt.topic_type, rt.topic_id)
   ORDER BY coalesce(rt.last_reply_at, rt.created_at) DESC, rt.id
   LIMIT 200;
END;
$function$;

-- ── The runner's claim carries the agent's model and effort ────────────────

CREATE OR REPLACE FUNCTION public.anw_op_wake_claim(p_di_id uuid, p_device text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_device text := public.anw__runner_device(p_device);
  v_di public.delegated_identities;
  v_wake public.anw_wakes;
  v_run public.anw_runs;
  v_session text;
  v_name text;
  v_folder boolean;
BEGIN
  SELECT * INTO v_di FROM public.delegated_identities d
   WHERE d.id = p_di_id AND d.principal_id = auth.uid() AND auth.uid() IS NOT NULL;
  IF v_di.id IS NULL THEN
    RAISE EXCEPTION 'That D.I. isn''t yours.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(v_di.workspace_id);
  IF v_di.state <> 'active' THEN
    RAISE EXCEPTION 'This D.I. is %.', v_di.state USING ERRCODE = '55000';
  END IF;

  PERFORM public.anw__runner_expire(v_di);

  SELECT w.* INTO v_wake FROM public.anw_wakes w
   WHERE w.di_id = v_di.id AND w.claimed_at IS NULL AND w.done_at IS NULL
     AND w.not_before <= now()
     AND NOT EXISTS (SELECT 1 FROM public.anw_runs r
                      WHERE r.di_id = w.di_id
                        AND r.thread_root_id IS NOT DISTINCT FROM w.thread_root_id
                        AND (r.state = 'running' OR public.anw__run_held(r)))
   ORDER BY w.created_at, w.id
   LIMIT 1
   FOR UPDATE SKIP LOCKED;
  IF v_wake.id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.anw_wakes
     SET claimed_by_runner = 'desktop:' || v_device, claimed_at = now(), updated_at = now()
   WHERE id = v_wake.id;

  v_folder := coalesce(public.anw__runner_folder_ok(v_di, v_wake), false);

  IF v_wake.thread_root_id IS NOT NULL THEN
    SELECT r.session_id INTO v_session FROM public.anw_runs r
     WHERE r.di_id = v_di.id AND r.thread_root_id = v_wake.thread_root_id AND r.session_id IS NOT NULL
       AND r.used_project_folder = v_folder
     ORDER BY r.started_at DESC, r.id DESC LIMIT 1;
  END IF;

  INSERT INTO public.anw_runs
    (workspace_id, di_id, wake_ids, thread_root_id, runner_device, source, state, used_project_folder)
  VALUES
    (v_di.workspace_id, v_di.id, ARRAY[v_wake.id], v_wake.thread_root_id, v_device, 'desktop', 'running', v_folder)
  RETURNING * INTO v_run;

  v_name := public.anw__di_label(v_di.id);
  PERFORM public.anw__runner_post(v_run, v_name || ' is on it');

  RETURN jsonb_build_object(
    'run_id', v_run.id,
    'wake_id', v_wake.id,
    'workspace_id', v_di.workspace_id,
    'di_id', v_di.id,
    'di_name', v_name,
    -- CREW-2: the agent's model and effort, for the runner's claude flags (CREW-6).
    'model', v_di.model,
    'effort', v_di.effort,
    'reason', v_wake.reason,
    'thread_root_id', v_wake.thread_root_id,
    'message_id', v_wake.message_id,
    'messages', v_wake.messages,
    'resume_session_id', v_session,
    'from_principal', v_folder,
    'hands_off', v_di.hands_off,
    'playbook_note_id', v_di.playbook_note_id,
    'playbook', coalesce((SELECT left(nullif(btrim(b.body_md), ''), 20000) FROM public.note_bodies b
                            JOIN public.notes n ON n.id = b.note_id AND n.deleted_at IS NULL
                           WHERE b.note_id = v_di.playbook_note_id),
                         CASE WHEN v_di.hands_off THEN public.anw__playbook_template(v_name) END),
    'timeout_minutes', least(greatest(coalesce((v_di.settings ->> 'run_timeout_minutes')::int, 20), 1), 120));
END;
$function$;

-- ── The cloud fallback's read carries the agent's name ─────────────────────

CREATE OR REPLACE FUNCTION public.anw__cloud_pending()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(jsonb_agg(row_to_json(c)::jsonb), '[]'::jsonb) FROM (
    SELECT d.id AS di_id,
           d.workspace_id,
           d.principal_id,
           coalesce(nullif(split_part(btrim(p.display_name), ' ', 1), ''), 'its person') AS person_name,
           -- CREW-2: the agent's stored name, for the offline line and the routine.
           public.anw__di_label(d.id) AS di_name,
           (SELECT max(r.last_seen_at) FROM public.anw_runner_presence r WHERE r.di_id = d.id) AS last_seen_at,
           t.di_id IS NOT NULL AS has_trigger,
           t.url,
           t.token_ciphertext,
           coalesce((d.settings ->> 'cloud_runs_per_day')::integer, 10) AS daily_budget,
           coalesce((d.settings ->> 'cloud_min_gap_minutes')::integer, 15) AS min_gap_minutes,
           CASE WHEN t.used_on = (now() AT TIME ZONE 'utc')::date THEN coalesce(t.used_today, 0) ELSE 0 END AS used_today,
           t.last_called_at,
           (SELECT jsonb_agg(jsonb_build_object(
                     'id', w.id, 'thread_root_id', w.thread_root_id, 'reason', w.reason,
                     'offline_noted', w.offline_noted_at IS NOT NULL,
                     'messages', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                                     'message_id', m ->> 'message_id',
                                     'body', left(cm.body_text, 2000)) ORDER BY ord), '[]'::jsonb)
                                    FROM jsonb_array_elements(w.messages) WITH ORDINALITY AS e(m, ord)
                                    LEFT JOIN LATERAL (
                                      SELECT coalesce(nullif(x.body_text, ''), x.body) AS body_text
                                        FROM public.chat_messages x
                                       WHERE x.id = (m ->> 'message_id')::uuid) cm ON true))
                     ORDER BY w.created_at)
              FROM public.anw_wakes w
             WHERE w.di_id = d.id AND w.claimed_at IS NULL AND w.done_at IS NULL
               AND w.not_before <= now()) AS wakes
      FROM public.delegated_identities d
      JOIN public.profiles p ON p.id = d.principal_id
      LEFT JOIN public.anw_cloud_triggers t ON t.di_id = d.id
     WHERE d.state = 'active'
       AND public.anw__workspace_enabled(d.workspace_id)
       AND EXISTS (SELECT 1 FROM public.anw_wakes w
                    WHERE w.di_id = d.id AND w.claimed_at IS NULL AND w.done_at IS NULL
                      AND w.not_before <= now())
     ORDER BY t.di_id IS NULL, d.id
     LIMIT 200) c;
$function$;

-- ── OAuth apps can't take an agent's name ──────────────────────────────────

CREATE OR REPLACE FUNCTION public.workspace_api_keys__oauth_client_name(p_raw text, p_person uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_kept text;
  v_key text;
  v_plain text;
BEGIN
  -- Every Unicode whitespace character (Rust's char::is_whitespace) becomes a space.
  -- whitespace: \t\n\v\f\r 0085 00A0 1680 2000-200A 2028 2029 202F 205F 3000
  v_kept := regexp_replace(coalesce(p_raw, ''),
    '[\t\n\v\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]', ' ', 'g');
  -- punctuation: -_.,:()&+'/!
  v_kept := regexp_replace(v_kept, '[^A-Za-z0-9 _.,:()&+''/!-]', '', 'g');
  v_kept := btrim(regexp_replace(v_kept, ' {2,}', ' ', 'g'));
  v_kept := rtrim(left(v_kept, 64));
  v_key := public.workspace_api_keys__oauth_name_key(v_kept);
  -- Nothing left, or only punctuation ("---"): no name.
  IF v_key = '' THEN
    RETURN NULL;
  END IF;
  -- The same key read through unaccent, so "Michał" (kept as "Micha") is
  -- still matched against "Michal": both keys are checked below.
  v_plain := public.workspace_api_keys__oauth_name_key(extensions.unaccent(coalesce(p_raw, '')));
  -- Names that read as Moduo itself, matched as a whole name, so an app may
  -- still mention Moduo ("Claude Code (moduo)").
  IF EXISTS (SELECT 1 FROM unnest(ARRAY[
    -- reserved:start
    'Moduo',
    'Moduo AI',
    'Moduo Agent',
    'Moduo Assistant',
    'Moduo Bot',
    'Moduo Team',
    'Moduo Support',
    'Moduo Security',
    'Moduo System',
    'Moduo Admin',
    'Moduo App'
    -- reserved:end
  ]) AS r WHERE public.workspace_api_keys__oauth_name_key(r) IN (v_key, v_plain)) THEN
    RETURN NULL;
  END IF;

  -- The person's own name and those of everyone they share a workspace with,
  -- as written and as their old D.I. name ("D.I. Alex", "D.I. Alex S."), and the
  -- names of the agents in those workspaces ("Kestrel"), accents aside.
  IF p_person IS NOT NULL AND EXISTS (
    WITH ws AS (
      SELECT w.id, w.owner_id FROM public.workspaces w
       WHERE w.deleted_at IS NULL
         AND (w.owner_id = p_person OR EXISTS (
               SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = w.id AND m.user_id = p_person))
    ), people AS (
      SELECT p_person AS id
      UNION SELECT ws.owner_id FROM ws
      UNION SELECT m.user_id FROM public.workspace_members m JOIN ws ON ws.id = m.workspace_id
    ), names AS (
      SELECT regexp_split_to_array(btrim(extensions.unaccent(p.display_name)), '\s+') AS words
        FROM people JOIN public.profiles p ON p.id = people.id
       WHERE nullif(btrim(p.display_name), '') IS NOT NULL
    ), keys AS (
      SELECT public.workspace_api_keys__oauth_name_key(array_to_string(words, ' ')) AS k FROM names
      UNION ALL
      SELECT 'di' || public.workspace_api_keys__oauth_name_key(words[1]) FROM names
      UNION ALL
      SELECT 'di' || public.workspace_api_keys__oauth_name_key(words[1] || left(words[cardinality(words)], 1))
        FROM names WHERE cardinality(words) > 1
      UNION ALL
      -- CREW-2: the stored names of every live agent in those workspaces.
      SELECT public.workspace_api_keys__oauth_name_key(extensions.unaccent(d.name))
        FROM public.delegated_identities d JOIN ws ON ws.id = d.workspace_id
       WHERE d.state <> 'revoked' AND d.name IS NOT NULL
    )
    SELECT 1 FROM keys
     WHERE keys.k IN (v_key, v_plain)
       AND keys.k NOT IN ('', 'di'))
  THEN
    RETURN NULL;
  END IF;
  RETURN v_kept;
END;
$function$;

-- ── M3: the channel is "Crew" ──────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw__enable_workspace(p_workspace_id uuid)
 RETURNS chat_channels
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_room public.chat_channels;
  v_owner uuid;
  v_name text;
  v_bypass text;
BEGIN
  IF NOT public.anw__workspace_enabled(p_workspace_id) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('anw__enable_workspace:' || p_workspace_id::text, 0));

  SELECT * INTO v_room FROM public.chat_channels WHERE workspace_id = p_workspace_id AND anw_room;
  SELECT owner_id INTO v_owner FROM public.workspaces WHERE id = p_workspace_id;
  IF v_room.id IS NULL THEN
    v_bypass := current_setting('share.bypass', true);
    PERFORM set_config('share.bypass', '1', true);
    FOR i IN 1..50 LOOP
      -- CREW-2 (M3): the channel is "Crew", numbered when the name is taken.
      v_name := CASE WHEN i = 1 THEN 'Crew' ELSE 'Crew ' || i END;
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.chat_channels c
                             WHERE c.workspace_id = p_workspace_id AND c.kind = 'channel'
                               AND lower(c.name) = lower(v_name) AND c.deleted_at IS NULL);
      INSERT INTO public.chat_channels (workspace_id, kind, name, topic, created_by, anw_room)
      VALUES (p_workspace_id, 'channel', v_name, 'Where agents work things out', v_owner, true)
      RETURNING * INTO v_room;
      EXIT;
    END LOOP;
    PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
    IF v_room.id IS NULL THEN
      RAISE EXCEPTION 'The Crew channel couldn''t be made.' USING ERRCODE = '23505';
    END IF;
    -- For ⌘K, as General is (entities_op_upsert needs a signed-in member).
    INSERT INTO public.entities (workspace_id, entity_type, entity_id, label)
    VALUES (p_workspace_id, 'chat_channel', v_room.id, v_room.name)
    ON CONFLICT DO NOTHING;
  END IF;

  IF v_room.archived_at IS NULL AND v_room.deleted_at IS NULL THEN
    INSERT INTO public.chat_members (channel_id, user_id, workspace_id)
    SELECT v_room.id, u.user_id, p_workspace_id
      FROM (SELECT wm.user_id FROM public.workspace_members wm WHERE wm.workspace_id = p_workspace_id
            UNION
            SELECT v_owner) u
     WHERE u.user_id IS NOT NULL
    ON CONFLICT (channel_id, user_id) DO NOTHING;
  END IF;
  RETURN v_room;
END;
$function$;

CREATE OR REPLACE FUNCTION private.anw__room_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT NEW.anw_room THEN
    RAISE EXCEPTION 'The Crew channel stays the Crew channel.' USING ERRCODE = '22023';
  END IF;
  IF NEW.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'The Crew channel can''t be deleted.' USING ERRCODE = '22023';
  END IF;
  IF NEW.archived_at IS NOT NULL AND NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
    RAISE EXCEPTION 'The Crew channel can''t be archived.' USING ERRCODE = '22023';
  END IF;
  -- CREW-2: only Moduo's own rename (anw__crew_rename_rooms) changes its name.
  IF NEW.name IS DISTINCT FROM OLD.name
     AND coalesce(current_setting('anw.room_rename', true), '') <> '1' THEN
    RAISE EXCEPTION 'The Crew channel can''t be renamed.' USING ERRCODE = '22023';
  END IF;
  IF NEW.is_private AND NOT OLD.is_private THEN
    RAISE EXCEPTION 'The Crew channel stays public.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$function$;

-- Renames every "D.I." / "D.I. <n>" channel to "Crew", or "Crew <n>" when a
-- channel of the workspace already has the name (any case). Re-runnable.
CREATE OR REPLACE FUNCTION public.anw__crew_rename_rooms()
 RETURNS integer
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  v_name text;
  v_n integer := 0;
  v_rename text := current_setting('anw.room_rename', true);
  v_bypass text := current_setting('share.bypass', true);
BEGIN
  PERFORM set_config('anw.room_rename', '1', true);
  PERFORM set_config('share.bypass', '1', true);
  FOR r IN SELECT c.id, c.workspace_id FROM public.chat_channels c
            WHERE c.anw_room AND c.name ~ '^D\.I\.( [0-9]+)?$'
            ORDER BY c.id FOR UPDATE LOOP
    FOR i IN 1..50 LOOP
      v_name := CASE WHEN i = 1 THEN 'Crew' ELSE 'Crew ' || i END;
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.chat_channels c
                             WHERE c.workspace_id = r.workspace_id AND c.kind = 'channel' AND c.id <> r.id
                               AND lower(c.name) = lower(v_name) AND c.deleted_at IS NULL);
      UPDATE public.chat_channels
         SET name = v_name,
             topic = CASE WHEN topic = 'Where D.I.s work things out' THEN 'Where agents work things out' ELSE topic END
       WHERE id = r.id;
      -- ⌘K finds it by its new name.
      UPDATE public.entities SET label = v_name
       WHERE workspace_id = r.workspace_id AND entity_type = 'chat_channel' AND entity_id = r.id;
      v_n := v_n + 1;
      EXIT;
    END LOOP;
  END LOOP;
  PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
  PERFORM set_config('anw.room_rename', coalesce(v_rename, ''), true);
  RETURN v_n;
END;
$function$;

COMMENT ON FUNCTION public.anw__crew_rename_rooms() IS
  'CREW-2 (M3): renames the "D.I." channels to "Crew" ("Crew <n>" when taken). Re-runnable. Internal: the service role only.';

REVOKE ALL ON FUNCTION public.anw__crew_rename_rooms() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__crew_rename_rooms() TO service_role;

SELECT public.anw__crew_rename_rooms();

-- ── The derived name goes ──────────────────────────────────────────────────

DROP FUNCTION IF EXISTS public.anw__di_name(uuid, uuid);
DROP FUNCTION IF EXISTS public.anw__di_name(uuid);

DO $do$
DECLARE
  v text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('public', 'private')
     AND (p.prosrc ~ 'anw__di_name\(' OR p.prosrc ~ $re$'D\.I\. '\s*\|\|$re$);
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'Still naming "D.I. <first name>": %', v;
  END IF;
END;
$do$;
