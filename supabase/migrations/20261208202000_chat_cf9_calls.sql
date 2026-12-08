-- Chat final pass · CF-9 and calls 26, 33, 34 (.design/chat-final/SPEC.md;
-- decided by Maciej 2026-12-08, "all as recommended"). Every function here is
-- redefined from its live body (identical to its last migration), with grants
-- restated by name.
--
--   1. Call 33: no "#" before a channel's name in what the server writes:
--      device and browser notice titles (chat__notify_devices), Later's
--      reminder titles (chat__fire_later) and a conversation's reference in
--      a notice's text (chat__notice_ref). Names show as typed.
--   2. Call 26: Settings → Storage's largest files include Chat's files, with
--      the conversation's name (attachments_largest).
--   3. Call 34: a conversation picked with @ in a note or a task writes a
--      plain reference link when the text is saved (spine__sync_refs), so the
--      conversation can list the note or task under "Mentioned in".
--
-- CF-9's search additions need no server change: the date range's end rides
-- on chat_search's existing p_before (a null p_before_id reads as "strictly
-- older"), and the typed filters are read in the app.

SET LOCAL lock_timeout = '5s';

-- ── 1. No "#" before a channel's name (call 33) ──────────────────────────────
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
      SELECT nullif(btrim(c.name), '') INTO v FROM public.chat_channels c WHERE c.id = p_id;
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

CREATE OR REPLACE FUNCTION public.chat__notify_devices(
  p_channel public.chat_channels,
  p_msg public.chat_messages,
  p_actor uuid,
  p_reason text,
  p_users uuid[])
  RETURNS void
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
DECLARE
  v_kind text := CASE p_reason
    WHEN 'dm' THEN 'chat_message'
    WHEN 'every_message' THEN 'chat_message'
    WHEN 'mention' THEN 'chat_mention'
    WHEN 'team_mention' THEN 'chat_mention'
    WHEN 'everyone' THEN 'chat_mention'
    WHEN 'reply' THEN 'chat_reply'
    WHEN 'announcement' THEN 'chat_announcement' END;
  v_now timestamptz := now();
  -- CV-21: a post the key is making now rings its creator too.
  v_skip uuid := CASE WHEN p_msg.api_key_id IS NOT NULL
                           AND public.module_api_key_id() IS NOT DISTINCT FROM p_msg.api_key_id
                      THEN NULL ELSE p_actor END;
  v_tag text;
  v_title text;
  v_url text;
BEGIN
  IF v_kind IS NULL OR cardinality(coalesce(p_users, '{}'::uuid[])) = 0 THEN
    RETURN;
  END IF;
  v_tag := 'chat:' || p_channel.id
           || CASE WHEN p_reason = 'reply' AND p_msg.parent_id IS NOT NULL THEN ':' || p_msg.parent_id ELSE '' END;
  v_title := left(public.chat__sender_label(p_msg, p_actor)
                  || CASE WHEN p_channel.kind <> 'dm' AND nullif(btrim(p_channel.name), '') IS NOT NULL
                          THEN ' · ' || left(btrim(p_channel.name), 80) ELSE '' END
                  || coalesce(' · ' || (SELECT left(nullif(btrim(w.name), ''), 80)
                                          FROM public.workspaces w WHERE w.id = p_channel.workspace_id), ''),
                  300);
  v_url := '/chat?c=' || p_channel.id || '&m=' || p_msg.id;

  -- CV-18: what waits while the gate drops it, or its switch is off, is held.
  UPDATE public.chat_catchup k SET held_at = v_now
   WHERE k.message_id = p_msg.id AND k.user_id = ANY (p_users)
     AND k.held_at IS NULL AND k.done_at IS NULL
     AND (public.notice__gate(k.user_id, p_channel.workspace_id, v_kind, v_now) = 'drop'
          OR NOT public.chat__notice_switch_on(k.user_id, p_reason));

  -- One statement for everyone, so the kick runs once.
  INSERT INTO public.notice_deliveries
    (user_id, workspace_id, kind, title, body, url, channel_id, message_id, tag, push_after, held_for_focus)
  SELECT x.u, p_channel.workspace_id, v_kind, v_title,
         left(CASE WHEN x.burst > 1
                   THEN x.burst || ' messages' || coalesce(': ' || x.words, '')
                   ELSE x.words END, 500),
         v_url, p_channel.id, p_msg.id, v_tag, v_now + interval '8 seconds', x.gate = 'hold'
    FROM (
      SELECT g.u, g.gate,
             CASE WHEN coalesce(up.notice_show_text, true)
                  THEN public.chat__notice_text(p_msg.body, p_channel.workspace_id, g.u) END AS words,
             -- Earlier notices on the tag about messages still unread.
             1 + (SELECT count(*) FROM public.notice_deliveries d
                    JOIN public.chat_messages pm ON pm.id = d.message_id AND pm.deleted_at IS NULL
                   WHERE d.user_id = g.u AND d.tag = v_tag AND d.acked_at IS NULL
                     AND d.message_id <> p_msg.id
                     AND d.created_at > v_now - interval '10 minutes'
                     AND pm.created_at > coalesce(mem.last_read_at, '-infinity'::timestamptz)) AS burst
        FROM (SELECT DISTINCT u, public.notice__gate(u, p_channel.workspace_id, v_kind, v_now) AS gate
                FROM unnest(p_users) AS u) g
        LEFT JOIN public.user_preferences up ON up.user_id = g.u
        LEFT JOIN public.chat_members mem
          ON mem.channel_id = p_channel.id AND mem.user_id = g.u AND mem.left_at IS NULL
       WHERE g.u IS NOT NULL AND g.u IS DISTINCT FROM v_skip
         AND g.gate IN ('send', 'hold')
         AND public.chat__notice_switch_on(g.u, p_reason)
         -- Nothing: Catch up only, no notice (CH40).
         AND coalesce(mem.notify_level, 'mentions') <> 'none'
         AND public.chat__can_read_channel_as(p_channel.id, g.u)
    ) x;
END;
$$;
REVOKE ALL ON FUNCTION public.chat__notify_devices(public.chat_channels, public.chat_messages, uuid, text, uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat__notify_devices(public.chat_channels, public.chat_messages, uuid, text, uuid[])
  TO service_role;

CREATE OR REPLACE FUNCTION public.chat__fire_later(p_now timestamptz DEFAULT now(), p_limit integer DEFAULT 500)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  r record;
  v_n integer := 0;
  v_channel public.chat_channels;
  v_msg public.chat_messages;
  v_alive public.chat_messages;
  v_readable boolean;
  v_newest uuid;
  v_gate text;
  v_where text;
  v_ws text;
BEGIN
  FOR r IN
    SELECT k.id, k.user_id, k.workspace_id, k.channel_id, k.message_id, k.reason, k.activity_id, k.chain_root_id
      FROM public.chat_catchup k
     WHERE k.done_at IS NULL AND k.later_notified_at IS NULL AND k.later_until <= p_now
     ORDER BY k.later_until, k.id
     LIMIT greatest(least(coalesce(p_limit, 500), 5000), 1)
     FOR UPDATE OF k SKIP LOCKED
  LOOP
    -- One item at a time: an item that fails comes back without a notice
    -- (and is logged) instead of holding up everyone's due items each minute.
    <<one_item>>
    BEGIN
      v_n := v_n + 1;
      v_msg := NULL;
      v_alive := NULL;
      v_newest := NULL;
      SELECT c.* INTO v_channel FROM public.chat_channels c WHERE c.id = r.channel_id;
      v_readable := public.chat__can_read_channel_as(r.channel_id, r.user_id);

      -- A conversation's reminder brings back its newest message (unless you
      -- already keep a reminder on that one: then it stays the conversation's).
      IF r.message_id IS NULL AND r.reason = 'reminder' AND v_readable THEN
        SELECT m.id INTO v_newest FROM public.chat_messages m
         WHERE m.channel_id = r.channel_id AND m.kind = 'message' AND m.deleted_at IS NULL
         ORDER BY m.created_at DESC, m.id DESC LIMIT 1;
        IF v_newest IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM public.chat_catchup o
              WHERE o.user_id = r.user_id AND o.message_id = v_newest AND o.reason = 'reminder') THEN
          r.message_id := v_newest;
        END IF;
      END IF;

      UPDATE public.chat_catchup k
         SET later_notified_at = p_now, message_id = r.message_id
       WHERE k.id = r.id;

      IF r.message_id IS NOT NULL THEN
        SELECT m.* INTO v_msg FROM public.chat_messages m WHERE m.id = r.message_id;
        -- A chain or Every-message line whose newest message was deleted rings
        -- about the message Catch up lists it on: its newest live one from
        -- someone else, still unread (chat_catchup_open).
        IF v_msg.id IS NOT NULL AND v_msg.deleted_at IS NOT NULL AND r.reason IN ('reply', 'every_message') THEN
          SELECT x.* INTO v_alive
            FROM public.chat_messages x
            LEFT JOIN public.chat_members mem
              ON mem.channel_id = x.channel_id AND mem.user_id = r.user_id AND mem.left_at IS NULL
            LEFT JOIN public.chat_messages rm ON rm.id = mem.last_read_id
           WHERE x.channel_id = v_msg.channel_id AND x.kind = 'message' AND x.deleted_at IS NULL
             AND x.author_id IS DISTINCT FROM r.user_id
             AND (r.reason = 'every_message' OR x.parent_id = r.chain_root_id)
             AND (x.created_at, x.id) < (v_msg.created_at, v_msg.id)
             AND (mem.channel_id IS NULL
                  OR CASE WHEN rm.id IS NULL THEN x.created_at > coalesce(mem.last_read_at, '-infinity'::timestamptz)
                          ELSE (x.created_at, x.id) > (rm.created_at, rm.id) END)
           ORDER BY x.created_at DESC, x.id DESC
           LIMIT 1;
          IF v_alive.id IS NOT NULL THEN
            v_msg := v_alive;
          END IF;
        END IF;
        v_readable := v_msg.id IS NOT NULL AND v_msg.deleted_at IS NULL
                      AND public.chat__can_read_channel_as(v_msg.channel_id, r.user_id);
        IF v_readable AND v_msg.channel_id <> v_channel.id THEN
          SELECT c.* INTO v_channel FROM public.chat_channels c WHERE c.id = v_msg.channel_id;
        END IF;
      END IF;

      -- One notice, through the gate; nothing about what they can't read.
      EXIT one_item WHEN NOT v_readable OR v_channel.id IS NULL;

      -- Its bell twin shows again (only for what they can still read).
      IF r.activity_id IS NOT NULL THEN
        UPDATE public.notification_state ns SET dismissed_at = NULL
         WHERE ns.user_id = r.user_id AND ns.activity_id = r.activity_id AND ns.dismissed_at IS NOT NULL;
      END IF;

      v_gate := public.notice__gate(r.user_id, v_channel.workspace_id, 'chat_reminder', p_now);
      EXIT one_item WHEN v_gate NOT IN ('send', 'hold');

      v_where := CASE WHEN v_channel.kind <> 'dm' AND nullif(btrim(v_channel.name), '') IS NOT NULL
                      THEN left(btrim(v_channel.name), 80) ELSE 'Direct message' END;
      SELECT left(nullif(btrim(w.name), ''), 80) INTO v_ws
        FROM public.workspaces w WHERE w.id = v_channel.workspace_id;

      INSERT INTO public.notice_deliveries
        (user_id, workspace_id, kind, title, body, url, channel_id, message_id, tag, push_after, held_for_focus)
      SELECT r.user_id, v_channel.workspace_id, 'chat_reminder',
             left('Reminder · '
                  || CASE WHEN v_msg.id IS NOT NULL
                          THEN public.chat__sender_label(v_msg, v_msg.author_id) || ' · ' ELSE '' END
                  || v_where || coalesce(' · ' || v_ws, ''), 300),
             CASE WHEN v_msg.id IS NOT NULL AND coalesce(up.notice_show_text, true)
                  THEN left(public.chat__notice_text(v_msg.body, v_channel.workspace_id, r.user_id), 500) END,
             '/chat?c=' || v_channel.id || coalesce('&m=' || v_msg.id, ''),
             v_channel.id, v_msg.id,
             'chat:' || v_channel.id || ':remind:' || r.id,
             p_now, v_gate = 'hold'
        FROM (SELECT 1) one
        LEFT JOIN public.user_preferences up ON up.user_id = r.user_id;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'chat__fire_later: item % failed: %', r.id, SQLERRM;
      UPDATE public.chat_catchup k SET later_notified_at = p_now WHERE k.id = r.id;
    END;
  END LOOP;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.chat__fire_later(timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat__fire_later(timestamptz, integer) TO service_role;

-- ── 2. Settings → Storage lists Chat's files too (call 26) ──────────────────
-- attachments_largest (20261013272000) listed task files only. Now a chat
-- message's finished file is listed as well, for whoever reads its
-- conversation now, with the conversation's name: a channel's own, a direct
-- message's other people. It can't be deleted from here (a chat file goes
-- with its message), so can_delete is false. The new columns go last and a
-- chat row's task_id is null, so an app from before reads its task rows as
-- it did and drops the chat rows it can't place. New out-columns are a new
-- return type: DROP, CREATE, grants restated from 20261013272000.

DROP FUNCTION IF EXISTS public.attachments_largest(uuid, integer);
CREATE FUNCTION public.attachments_largest(p_workspace_id uuid, p_limit integer DEFAULT 50)
RETURNS TABLE (
  id                uuid,
  task_id           uuid,
  task_title        text,
  file_name         text,
  mime              text,
  size_bytes        bigint,
  uploader_id       uuid,
  created_at        timestamptz,
  can_delete        boolean,
  entity_type       text,
  channel_id        uuid,
  message_id        uuid,
  chain_id          uuid,
  conversation_name text
)
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tasks_module_can_access_workspace(p_workspace_id) THEN
    RAISE EXCEPTION 'workspace_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN QUERY
  WITH picked AS MATERIALIZED (
    SELECT a.id AS f_id, a.entity_type AS f_type, a.entity_id AS f_entity, a.file_name AS f_name,
           a.mime AS f_mime, a.size_bytes AS f_size, a.uploader_id AS f_uploader,
           a.created_at AS f_at
      FROM public.attachments a
     WHERE a.workspace_id = p_workspace_id
       AND a.status = 'ready'
       AND a.deleted_at IS NULL
       AND (
         (a.entity_type = 'task'
          AND EXISTS (SELECT 1 FROM public.tasks t
                       WHERE t.id = a.entity_id AND t.workspace_id = a.workspace_id
                         AND t.deleted_at IS NULL)
          -- RLS already filters both tables; asked again so the list never
          -- depends on the caller's role honouring it.
          AND public.can_access('task', a.entity_id, 'view'))
         OR
         -- A sent message's file, in a live conversation the caller reads now
         -- (asked again for the same reason).
         (a.entity_type = 'chat_message'
          AND EXISTS (SELECT 1 FROM public.chat_messages m
                        JOIN public.chat_channels c ON c.id = m.channel_id AND c.deleted_at IS NULL
                       WHERE m.id = a.entity_id AND m.workspace_id = a.workspace_id
                         AND m.deleted_at IS NULL
                         AND public.chat_can_read_channel(m.channel_id)))
       )
     ORDER BY a.size_bytes DESC, a.id
     LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  )
  SELECT p.f_id,
         t.id,
         t.title,
         p.f_name, p.f_mime, p.f_size, p.f_uploader, p.f_at,
         CASE WHEN p.f_type = 'task' THEN public.can_access('task', p.f_entity, 'edit') ELSE false END,
         p.f_type,
         m.channel_id,
         m.id,
         m.parent_id,
         CASE WHEN c.id IS NULL THEN NULL
              WHEN c.kind = 'channel' THEN coalesce(nullif(btrim(c.name), ''), 'Channel')
              ELSE coalesce(
                (SELECT string_agg(coalesce(nullif(btrim(pr.display_name), ''), 'Former member'), ', '
                                   ORDER BY k.ord)
                   FROM unnest(string_to_array(c.dm_key, ',')) WITH ORDINALITY AS k(uid, ord)
                   LEFT JOIN public.profiles pr ON pr.id::text = k.uid
                  WHERE k.uid <> v_me::text),
                'Direct message') END
    FROM picked p
    LEFT JOIN public.tasks t ON p.f_type = 'task' AND t.id = p.f_entity
    LEFT JOIN public.chat_messages m ON p.f_type = 'chat_message' AND m.id = p.f_entity
    LEFT JOIN public.chat_channels c ON c.id = m.channel_id
   ORDER BY p.f_size DESC, p.f_id;
END;
$$;

-- A signed-in person only (auth.uid()); restated by name from 20261013272000.
REVOKE ALL ON FUNCTION public.attachments_largest(uuid, integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.attachments_largest(uuid, integer) TO authenticated;

-- ── 3. @conversation in a note or a task writes a reference (call 34) ───────

CREATE OR REPLACE FUNCTION public.spine__sync_refs(
  p_workspace_id uuid, p_source_type text, p_source_id uuid, p_body text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := public.perm_actor_id();
  v_refs jsonb;
  v_limit integer := CASE WHEN p_source_type = 'task' THEN 50000 ELSE 150000 END;
BEGIN
  -- Only a writer who may make and remove links here syncs them: the Links
  -- lane at Edit (a key: its links scope), as links_op_create and
  -- links_op_delete ask. Otherwise the text saves and its links stay as they
  -- are. A text past what the app reads (a description's CONVERT_LIMIT, the
  -- note search's 150,000) is not parsed and changes no link either.
  IF v_actor IS NULL
     OR coalesce(public.spine_module_permission(p_workspace_id), 'none') NOT IN ('edit', 'admin')
     OR length(coalesce(p_body, '')) > v_limit THEN
    RETURN;
  END IF;

  SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('t', r.target_type, 'id', r.target_id)), '[]'::jsonb)
    INTO v_refs FROM public.spine__body_refs(p_body) r;

  -- Gone from the text: its mention link goes (soft delete, as links_op_delete).
  -- "Gone" is judged against every reference the text holds, seen or not, so
  -- a reference this writer can't open keeps the link someone else made.
  UPDATE public.entity_links l SET deleted_at = now()
   WHERE l.workspace_id = p_workspace_id
     AND l.source_type = p_source_type AND l.source_id = p_source_id
     AND l.origin = 'mention' AND l.deleted_at IS NULL
     AND NOT v_refs @> jsonb_build_array(jsonb_build_object('t', l.target_type, 'id', l.target_id))
     -- One live link serves both directions (pair_key): when the other item's
     -- own text still references this one, the link is its mention too and
     -- stays (A mentions B, B mentions A, A drops its chip).
     AND NOT public.spine__text_references(l.target_type, l.target_id, p_source_type, p_source_id);

  IF jsonb_array_length(v_refs) = 0 THEN
    RETURN;
  END IF;
  -- The link's source end must be registered (the FK); its own op normally did.
  PERFORM public.entities_op_ensure(p_workspace_id, p_source_type, p_source_id, NULL, NULL);

  INSERT INTO public.entity_links
    (workspace_id, source_type, source_id, target_type, target_id, relation_kind, origin, created_by)
  -- A conversation picked with @ (chat-final call 34) is a plain reference:
  -- "mentions" with a chat end is Chat's own line, written by its send alone.
  -- The conversation lists the note or task under "Mentioned in". A message
  -- stays a chip with no link.
  SELECT p_workspace_id, p_source_type, p_source_id, f.t, f.id,
         CASE WHEN f.t = 'chat_channel' THEN 'references' ELSE 'mentions' END, 'mention', v_actor
    FROM jsonb_to_recordset(v_refs) AS f(t text, id uuid)
   WHERE NOT (f.t = p_source_type AND f.id = p_source_id)
     AND f.t <> 'chat_message'
     -- Linked already, any way round and of any kind: nothing to add. Chat's
     -- own rows for the pair (its "Mentioned in" line the other way, a
     -- conversation's linked item) don't count: they come and go with Chat.
     AND NOT EXISTS (
       SELECT 1 FROM public.entity_links x
        WHERE x.workspace_id = p_workspace_id AND x.deleted_at IS NULL
          AND x.pair_key = public.spine_pair_key(p_source_type, p_source_id, f.t, f.id)
          AND NOT (f.t = 'chat_channel'
                   AND (x.relation_kind IN ('mentions', 'conversation-of') OR x.origin = 'ref')))
     -- A page under the note is its row, not a mention.
     AND NOT (p_source_type = 'note' AND f.t = 'note' AND EXISTS (
       SELECT 1 FROM public.notes c WHERE c.id = f.id AND c.parent_id = p_source_id))
     AND EXISTS (
       SELECT 1 FROM public.entities e
        WHERE e.workspace_id = p_workspace_id AND e.entity_type = f.t
          AND e.entity_id = f.id AND e.deleted_at IS NULL)
     AND public.perm_can_see_entity(p_workspace_id, f.t, f.id)
     -- links__assert_may_link's rule, without raising: the writer edits one end.
     AND (public.perm_can_edit_entity(p_workspace_id, p_source_type, p_source_id)
          OR public.perm_can_edit_entity(p_workspace_id, f.t, f.id))
  ON CONFLICT (workspace_id, pair_key, relation_kind) WHERE deleted_at IS NULL
  DO NOTHING;
END;
$$;

COMMENT ON FUNCTION public.spine__sync_refs(uuid, text, uuid, text) IS
  'Replaces the source''s origin-mention links with the moduo:// references its stored text holds (macro-mention-refs-sync); a conversation is a plain reference (chat-final call 34).';

REVOKE ALL ON FUNCTION public.spine__sync_refs(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spine__sync_refs(uuid, text, uuid, text) TO service_role;
