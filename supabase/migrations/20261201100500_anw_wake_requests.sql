-- ANW-15 (specs/anw-v1.md decision 21; AC22), after 20261201100000_anw_wakes.sql:
-- requests from others, in three places.
--
-- * Shared items only. A D.I.'s run carries its wake's id (the connector sends
--   x-moduo-wake-id for a D.I. key; anw__run_wake reads it). While that wake
--   holds a message from someone other than the D.I.'s person, the per-item
--   reads every connector read goes through answer only for items each asker
--   can see too: perm_can_see_entity (item reads, anw_capsule, anw_threads,
--   search_all, links_suggest), share_visible_ids (the list reads) and
--   notes__visible_ids (the notes reads and search). Each is redefined from its
--   latest body (20261023120000, 20261006250000, 20261028230000) with that one
--   narrowing; nothing changes for a signed-in person or a run without a wake.
-- * chat__activity mirrors module_activity_log's "asked by" (supabase-sql.md:
--   change one, change the other), from its latest body (20261201040000).
-- * anw_op_di_set_requests: the person sets their D.I.'s Requests from others.
-- * chat__notice_ref names a D.I. mention ("@D.I. <Name>") in notices and
--   excerpts, from its latest body (20261017107000).

-- Refuse on a database without the bodies this builds on.
DO $do$
BEGIN
  IF to_regclass('public.anw_wakes') IS NULL
     OR to_regprocedure('public.anw__run_wake()') IS NULL
     OR to_regprocedure('public.anw__wake_askers_see(uuid, text, uuid)') IS NULL
     OR to_regprocedure('public.anw__wake_asked_by(uuid)') IS NULL THEN
    RAISE EXCEPTION '20261201100000_anw_wakes.sql is missing: apply it first.';
  END IF;
  IF position('''api_key''' IN (SELECT prosrc FROM pg_proc
       WHERE oid = 'public.perm_can_see_entity(uuid, text, uuid)'::regprocedure)) = 0
     OR position('public.calendars' IN (SELECT prosrc FROM pg_proc
       WHERE oid = 'public.share_visible_ids(uuid, text)'::regprocedure)) = 0
     OR position('granted AS' IN (SELECT prosrc FROM pg_proc
       WHERE oid = 'public.notes__visible_ids(uuid, uuid)'::regprocedure)) = 0
     OR position('chat_channel' IN (SELECT prosrc FROM pg_proc
       WHERE oid = 'public.chat__notice_ref(uuid, text, uuid, uuid)'::regprocedure)) = 0
     OR position('anw__di_actor' IN (SELECT prosrc FROM pg_proc
       WHERE oid = 'public.chat__activity(public.chat_channels, public.chat_messages, uuid, text, text, uuid[], uuid[])'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'A body this migration builds on is older than expected: apply the migrations before it first.';
  END IF;
END
$do$;

-- ── Shared items only (AC22) ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.perm_can_see_entity(p_workspace_id uuid, p_type text, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_wake uuid;
BEGIN
  -- ANW-15 (AC22): a D.I.'s run for someone else's request sees only what
  -- every asker sees too. NULL at once for a signed-in person.
  v_wake := public.anw__run_wake();
  IF v_wake IS NOT NULL AND NOT public.anw__wake_askers_see(v_wake, p_type, p_id) THEN
    RETURN false;
  END IF;
  IF p_type = 'note' THEN RETURN public.can_access('note', p_id, 'view');
  ELSIF p_type IN ('task', 'task_project') THEN RETURN public.can_access('task', p_id, 'view');
  ELSIF p_type = 'bucket' THEN RETURN public.can_access('bucket', p_id, 'view');
  ELSIF p_type = 'contact' THEN RETURN public.can_access('contact', p_id, 'view');
  ELSIF p_type = 'company' THEN RETURN public.can_access('company', p_id, 'view');
  ELSIF p_type = 'event' THEN RETURN public.can_access('event', p_id, 'view');
  ELSIF p_type = 'email_thread' THEN
    RETURN EXISTS (SELECT 1 FROM public.email_refs r WHERE r.id = p_id AND r.owner_id = public.perm_actor_id());
  ELSIF p_type = 'email_account' THEN
    RETURN EXISTS (SELECT 1 FROM public.email_accounts a WHERE a.id = p_id AND a.owner_id = public.perm_actor_id());
  ELSIF p_type = 'calendar_account' THEN
    RETURN EXISTS (SELECT 1 FROM public.calendar_accounts a WHERE a.id = p_id AND a.owner_id = public.perm_actor_id());
  -- A conversation, and anything about it, is readable by the people who can
  -- read the conversation: every member with chat for a public channel, its
  -- members for a private channel or a direct message (chat_can_read_channel).
  -- Apps read chat through the chat tools alone, never through the spine.
  ELSIF p_type = 'chat_channel' THEN
    IF public.module_api_key_id() IS NULL THEN
      RETURN EXISTS (SELECT 1 FROM public.chat_channels c
                     WHERE c.id = p_id AND c.workspace_id = p_workspace_id)
         AND public.chat_can_read_channel(p_id);
    END IF;
    RETURN false;
  ELSIF p_type = 'chat_message' THEN
    IF public.module_api_key_id() IS NULL THEN
      RETURN EXISTS (SELECT 1 FROM public.chat_messages m
                     WHERE m.id = p_id AND m.workspace_id = p_workspace_id
                       AND public.chat_can_read_channel(m.channel_id));
    END IF;
    RETURN false;
  -- MCPO-3: a key or connection (its connection notice) is its person's.
  ELSIF p_type = 'api_key' THEN
    IF public.module_api_key_id() IS NULL THEN
      RETURN EXISTS (SELECT 1 FROM public.workspace_api_keys k
                     WHERE k.id = p_id AND k.workspace_id = p_workspace_id AND k.created_by = public.perm_actor_id());
    END IF;
    RETURN false;
  ELSE
    RETURN public.perm_can_view_entity(p_workspace_id, p_type);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.perm_can_see_entity(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perm_can_see_entity(uuid, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.share_visible_ids(p_workspace_id uuid, p_resource_type text)
RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid := public.perm_actor_id();
  v_ids uuid[];
  v_wake uuid;
BEGIN
  IF p_resource_type = 'note' THEN
    v_ids := coalesce((SELECT array_agg(id) FROM public.notes n
      WHERE n.workspace_id = p_workspace_id AND public.can_access('note', n.id, 'view', v_user)), '{}');
  ELSIF p_resource_type = 'task' THEN
    v_ids := coalesce((SELECT array_agg(id) FROM public.tasks t
      WHERE t.workspace_id = p_workspace_id AND public.can_access('task', t.id, 'view', v_user)), '{}');
  ELSIF p_resource_type = 'bucket' THEN
    v_ids := coalesce((SELECT array_agg(id) FROM public.buckets b
      WHERE b.workspace_id = p_workspace_id AND b.deleted_at IS NULL
        AND public.can_access('bucket', b.id, 'view', v_user)), '{}');
  ELSIF p_resource_type = 'contact' THEN
    v_ids := coalesce((SELECT array_agg(id) FROM public.contacts c
      WHERE c.workspace_id = p_workspace_id AND c.deleted_at IS NULL
        AND public.can_access('contact', c.id, 'view', v_user)), '{}');
  ELSIF p_resource_type = 'company' THEN
    v_ids := coalesce((SELECT array_agg(id) FROM public.companies c
      WHERE c.workspace_id = p_workspace_id AND c.deleted_at IS NULL
        AND public.can_access('company', c.id, 'view', v_user)), '{}');
  ELSIF p_resource_type = 'calendar' THEN
    v_ids := coalesce((SELECT array_agg(id) FROM public.calendars c
      WHERE c.workspace_id = p_workspace_id AND c.deleted_at IS NULL
        AND public.can_access('calendar', c.id, 'view', v_user)), '{}');
  ELSE
    RETURN '{}';
  END IF;
  -- ANW-15 (AC22): a D.I.'s run for someone else's request lists only what
  -- every asker sees too.
  v_wake := public.anw__run_wake();
  IF v_wake IS NOT NULL THEN
    v_ids := ARRAY(SELECT x FROM unnest(v_ids) AS x WHERE public.anw__wake_askers_see(v_wake, p_resource_type, x));
  END IF;
  RETURN v_ids;
END;
$$;
REVOKE ALL ON FUNCTION public.share_visible_ids(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.share_visible_ids(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.notes__visible_ids(p_workspace_id uuid, p_actor uuid)
  RETURNS uuid[]
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_ids uuid[];
  v_wake uuid;
  v_asker uuid;
  v_theirs uuid[];
BEGIN
  IF p_workspace_id IS NULL OR p_actor IS NULL
     OR public.perm_ceiling_rank(p_workspace_id, p_actor, 'notes') < 2 THEN
    RETURN '{}';
  END IF;
  v_ids := coalesce((
    WITH RECURSIVE
      granted AS (
        SELECT g.resource_id AS id,
               max(CASE g.level WHEN 'freebusy' THEN 1 WHEN 'view' THEN 2
                                WHEN 'edit' THEN 3 WHEN 'full' THEN 4 ELSE 0 END) AS rank
          FROM public.resource_grants g
         WHERE g.resource_type = 'note'
           AND (g.subject_type = 'workspace' OR (g.subject_type = 'member' AND g.subject_id = p_actor))
           AND g.resource_id IN (SELECT n.id FROM public.notes n WHERE n.workspace_id = p_workspace_id)
         GROUP BY g.resource_id
      ),
      own AS (
        SELECT n.id, n.parent_id, n.share_mode,
               greatest(CASE WHEN n.created_by = p_actor THEN 4 ELSE 0 END, coalesce(gr.rank, 0)) AS rank
          FROM public.notes n
          LEFT JOIN granted gr ON gr.id = n.id
         WHERE n.workspace_id = p_workspace_id
      ),
      tree AS (
        SELECT o.id, o.rank, 1 AS depth
          FROM own o
         WHERE o.share_mode IS DISTINCT FROM 'inherit' OR o.parent_id IS NULL
        UNION ALL
        SELECT c.id, greatest(c.rank, t.rank), t.depth + 1
          FROM tree t
          JOIN own c ON c.parent_id = t.id AND c.share_mode = 'inherit'
         WHERE t.depth < 100
      )
    SELECT array_agg(t.id) FROM tree t WHERE t.rank >= 2
  ), '{}');
  -- ANW-15 (AC22): for the caller itself, a D.I.'s run for someone else's
  -- request keeps only the notes every asker sees too (the askers' own lists
  -- are for another person, so they don't narrow again).
  IF p_actor = public.perm_actor_id() THEN
    v_wake := public.anw__run_wake();
    IF v_wake IS NOT NULL THEN
      FOREACH v_asker IN ARRAY public.anw__wake_askers(v_wake) LOOP
        v_theirs := public.notes__visible_ids(p_workspace_id, v_asker);
        v_ids := ARRAY(SELECT x FROM unnest(v_ids) AS x WHERE x = ANY (v_theirs));
      END LOOP;
    END IF;
  END IF;
  RETURN v_ids;
END;
$$;
REVOKE ALL ON FUNCTION public.notes__visible_ids(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notes__visible_ids(uuid, uuid) TO service_role;

-- ── chat__activity mirrors module_activity_log's "asked by" ────────────────

CREATE OR REPLACE FUNCTION public.chat__activity(p_channel chat_channels, p_msg chat_messages, p_actor uuid, p_op text, p_reason text, p_users uuid[], p_team_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_key uuid;
  v_label text;
  v_person text;
  v_payload jsonb;
  v_di record;
  v_ask record;
BEGIN
  IF cardinality(coalesce(p_users, '{}'::uuid[])) = 0 THEN
    RETURN NULL;
  END IF;
  v_payload := jsonb_build_object(
    'message_id', p_msg.id,
    'parent_id', p_msg.parent_id,
    'reply_to_id', p_msg.reply_to_id,
    'channel_name', p_channel.name,
    'channel_kind', p_channel.kind,
    -- CV-9: a message of files only says so (else the notice reads blank).
    'excerpt', CASE
      WHEN btrim(coalesce(p_msg.body, ''), E' \n\t') = '' AND coalesce(p_msg.file_count, 0) > 0 THEN
        CASE WHEN p_msg.file_count = 1 THEN 'Sent a file'
             ELSE 'Sent ' || p_msg.file_count || ' files' END
      ELSE public.chat__excerpt(p_msg.body)
    END,
    'format_version', 2,
    'notify_user_ids', to_jsonb(ARRAY(SELECT DISTINCT u::text FROM unnest(p_users) u ORDER BY 1)));
  IF p_reason IS NOT NULL THEN
    v_payload := v_payload || jsonb_build_object('reason', p_reason);
  END IF;
  IF cardinality(coalesce(p_team_ids, '{}'::uuid[])) > 0 THEN
    v_payload := v_payload || jsonb_build_object('team_ids', to_jsonb(p_team_ids));
  END IF;

  -- CV-21: what a key does now keeps the key's attribution ("<person> · via
  -- <key>"), even though its creator is the actor; a person's edit is theirs.
  IF p_actor IS NOT NULL AND public.module_api_key_id() IS NULL THEN
    INSERT INTO public.module_activity
      (workspace_id, module, entity_type, entity_id, op, actor_type, actor_id, actor_label, payload)
    VALUES
      (p_channel.workspace_id, 'chat', 'chat_channel', p_channel.id, p_op, 'user', p_actor,
       (SELECT p.display_name FROM public.profiles p WHERE p.id = p_actor), v_payload)
    RETURNING id INTO v_id;
    RETURN v_id;
  END IF;

  v_key := public.module_api_key_id();
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'No actor context for activity attribution.';
  END IF;
  -- ANW-3: mirrors module_activity_log, a key bound to a D.I. writes as it.
  SELECT * INTO v_di FROM public.anw__di_actor();
  -- Only a D.I. of this channel's workspace is named.
  IF v_di.o_di_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.delegated_identities d
        WHERE d.id = v_di.o_di_id AND d.workspace_id = p_channel.workspace_id) THEN
    -- ANW-15: a run for someone else's request under May act names the asker,
    -- as module_activity_log does.
    SELECT * INTO v_ask FROM public.anw__wake_asked_by(v_di.o_di_id);
    INSERT INTO public.module_activity
      (workspace_id, module, entity_type, entity_id, op, actor_type, actor_id, actor_label, payload)
    VALUES
      (p_channel.workspace_id, 'chat', 'chat_channel', p_channel.id, p_op, 'di', v_di.o_di_id,
       v_di.o_label || CASE WHEN v_ask.o_label IS NOT NULL THEN ' · asked by ' || v_ask.o_label ELSE '' END,
       v_payload || jsonb_build_object('di_person_id', v_di.o_principal_id)
         || CASE WHEN v_ask.o_label IS NOT NULL
                 THEN jsonb_build_object('asked_by', jsonb_build_object(
                        'person_id', v_ask.o_asked_by, 'di_id', v_ask.o_asked_by_di, 'label', v_ask.o_label))
                 ELSE '{}'::jsonb END)
    RETURNING id INTO v_id;
    RETURN v_id;
  END IF;
  SELECT k.name, nullif(btrim(p.display_name), '')
    INTO v_label, v_person
    FROM public.workspace_api_keys k
    LEFT JOIN public.profiles p ON p.id = k.created_by
   WHERE k.id = v_key AND k.workspace_id = p_channel.workspace_id;
  IF v_person IS NOT NULL THEN
    v_label := v_person || ' · via ' || coalesce(nullif(btrim(v_label), ''), 'an API key');
  END IF;
  INSERT INTO public.module_activity
    (workspace_id, module, entity_type, entity_id, op, actor_type, actor_id, actor_label, payload)
  VALUES
    (p_channel.workspace_id, 'chat', 'chat_channel', p_channel.id, p_op, 'api_key', v_key, v_label, v_payload)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.chat__activity(public.chat_channels, public.chat_messages, uuid, text, text, uuid[], uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat__activity(public.chat_channels, public.chat_messages, uuid, text, text, uuid[], uuid[]) TO service_role;

-- ── A D.I. mention in a notice ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.chat__notice_ref(p_workspace_id uuid, p_type text, p_id uuid, p_user uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v text;
BEGIN
  IF p_type = 'person' THEN
    SELECT '@' || nullif(btrim(p.display_name), '') INTO v
      FROM public.profiles p
     WHERE p.id = p_id
       AND (EXISTS (SELECT 1 FROM public.workspace_members wm
                     WHERE wm.workspace_id = p_workspace_id AND wm.user_id = p_id)
            OR EXISTS (SELECT 1 FROM public.workspaces w
                        WHERE w.id = p_workspace_id AND w.owner_id = p_id));
  ELSIF p_type = 'team' THEN
    SELECT '@' || nullif(btrim(t.name), '') INTO v
      FROM public.teams t
     WHERE t.id = p_id AND t.workspace_id = p_workspace_id AND t.deleted_at IS NULL;
  ELSIF p_type = 'task' THEN
    IF public.tasks__visible_to(p_id, p_user) THEN
      SELECT nullif(btrim(t.title), '') INTO v FROM public.tasks t
       WHERE t.id = p_id AND t.workspace_id = p_workspace_id AND t.deleted_at IS NULL;
    END IF;
  ELSIF p_type = 'note' THEN
    IF public.spine__visible_to(p_workspace_id, 'note', p_id, p_user) THEN
      SELECT nullif(btrim(n.title), '') INTO v FROM public.notes n
       WHERE n.id = p_id AND n.workspace_id = p_workspace_id AND n.deleted_at IS NULL;
    END IF;
  ELSIF p_type = 'chat_channel' THEN
    IF public.spine__visible_to(p_workspace_id, 'chat_channel', p_id, p_user) THEN
      SELECT '#' || nullif(btrim(c.name), '') INTO v FROM public.chat_channels c WHERE c.id = p_id;
    END IF;
  -- ANW-15: a D.I. mention reads as its name, "@D.I. <first name>".
  ELSIF p_type = 'di' THEN
    SELECT '@' || public.anw__di_name(d.principal_id, d.workspace_id) INTO v
      FROM public.delegated_identities d
     WHERE d.id = p_id AND d.workspace_id = p_workspace_id AND d.state <> 'revoked';
  END IF;
  RETURN left(coalesce(v, 'Private item'), 80);
END;
$function$;
REVOKE ALL ON FUNCTION public.chat__notice_ref(uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat__notice_ref(uuid, text, uuid, uuid) TO service_role;

-- ── anw_op_di_set_requests: Requests from others (AC22) ─────────────────────

-- Set my D.I.'s Requests from others: answer (default), propose, act or off
-- (DI_REQUEST_POLICIES, the CHECK delegated_identities_requests_check). Only
-- its person, in Moduo, never through a key (anw__di_for_principal).
CREATE OR REPLACE FUNCTION public.anw_op_di_set_requests(p_di_id uuid, p_requests text)
  RETURNS jsonb
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di public.delegated_identities := public.anw__di_for_principal(p_di_id);
BEGIN
  PERFORM public.anw__guard(v_di.workspace_id);
  IF p_requests IS NULL OR p_requests NOT IN ('answer','propose','act','off') THEN
    RAISE EXCEPTION 'Requests from others is one of: answer, propose, act, off.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.delegated_identities
     SET requests_from_others = p_requests, updated_at = now()
   WHERE id = v_di.id AND requests_from_others IS DISTINCT FROM p_requests
  RETURNING * INTO v_di;
  IF NOT FOUND THEN
    SELECT * INTO v_di FROM public.delegated_identities WHERE id = p_di_id;
  END IF;
  RETURN public.anw__di_json(v_di);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_di_set_requests(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_set_requests(uuid, text) TO authenticated, service_role;
