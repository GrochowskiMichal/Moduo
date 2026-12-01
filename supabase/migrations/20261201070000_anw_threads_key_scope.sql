-- Security (anw-threads-scope): anw_threads_for_me returned chat text and
-- item titles to any API key whose workspace had ANW on, whatever its scopes.
-- Redefined from its latest body (20261201020000_anw_channel.sql): through an
-- API key it now refuses below Chat: View (in chat__key_actor's words), and a
-- thread names its item (type, id, title) only when the key holds View on that
-- item's module; otherwise the thread is listed about nothing. A signed-in
-- person's list is unchanged. Grants re-stated.

-- Refuse on a database without the body this builds on.
DO $do$
BEGIN
  IF to_regprocedure('public.anw_threads_for_me(uuid)') IS NULL
     OR position('anw__connected' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.anw_threads_for_me(uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'anw_threads_for_me from 20261201020000_anw_channel.sql is missing: apply it first.';
  END IF;
END
$do$;

-- anw_threads_for_me(ws): the open D.I. threads (not wrapped, not deleted)
-- about items the caller's person is connected to and can see. The person is
-- perm_actor_id(): the signed-in member, or a key's creator (its D.I.'s person).
CREATE OR REPLACE FUNCTION public.anw_threads_for_me(p_workspace_id uuid)
  RETURNS TABLE (
    root_id uuid, di_act text, topic_type text, topic_id uuid, topic_label text,
    body text, di_id uuid, author_label text, addressed_di uuid, addressed_to_me boolean,
    reply_count integer, last_reply_at timestamptz, created_at timestamptz)
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_key uuid := public.module_api_key_id();
  v_my_di uuid;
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
  SELECT d.id INTO v_my_di FROM public.delegated_identities d
   WHERE d.workspace_id = p_workspace_id AND d.principal_id = v_me AND d.state <> 'revoked';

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
         (v_my_di IS NOT NULL AND (rt.addressed_di = v_my_di OR EXISTS (
            SELECT 1 FROM public.chat_messages y
             WHERE y.parent_id = rt.id AND y.addressed_di = v_my_di AND y.deleted_at IS NULL))),
         rt.reply_count, rt.last_reply_at, rt.created_at
    FROM roots rt
    LEFT JOIN public.entities en
      ON en.workspace_id = p_workspace_id AND en.entity_type = rt.topic_type AND en.entity_id = rt.topic_id
   WHERE (
           public.anw__connected(p_workspace_id, v_me, rt.topic_type, rt.topic_id)
           -- Addressed to my D.I. (the root or a reply in its thread).
           OR (v_my_di IS NOT NULL AND (rt.addressed_di = v_my_di OR EXISTS (
                 SELECT 1 FROM public.chat_messages y
                  WHERE y.parent_id = rt.id AND y.addressed_di = v_my_di AND y.deleted_at IS NULL)))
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
$$;
REVOKE ALL ON FUNCTION public.anw_threads_for_me(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_threads_for_me(uuid) TO authenticated, service_role;
