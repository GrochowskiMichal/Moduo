-- ANW-12 (specs/anw-v1.md decision 8 "Board widget", decision 14; AC18): the
-- Board's one read.
--
-- anw_board(ws) answers the caller, as a member of a workspace with ANW on:
-- * dis: the D.I.s at work (state active, their person still a member), each
--   with available_now: a runner of it reported presence in the last 2
--   minutes (the cloud fallback's window, decision 21). Presence is ANW-16's
--   anw_runner_presence (di_id, last_seen_at); until that table exists, or if
--   its shape differs, every D.I. reads as not available (never an error).
-- * leases: the live leases on items the caller can see, with the item's title.
-- * approvals: pending proposals of the caller's own D.I. (its PROPOSE message
--   @mentions its person, decision 14), on items the caller can see, whose
--   message is still there.
-- * questions: open questions addressed to the caller, on items they can see
--   (or about no item), whose message is still there.
-- * channel_id: the D.I. channel, for a row that opens it.
-- Each row carries what opens it: entity_type/entity_id, or message_id +
-- channel_id. Refuses (42501) outside an ANW workspace. Additive, re-runnable.

SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
  IF to_regclass('public.anw_questions') IS NULL
     OR to_regclass('public.anw_proposals') IS NULL
     OR to_regclass('public.anw_leases') IS NULL
     OR to_regprocedure('public.anw__di_name(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'ANW-5, ANW-8 and ANW-11 are not applied; apply them first.';
  END IF;
END;
$guard$;

-- Whether a runner of the D.I. is online. Reads ANW-16's presence only when it
-- is there; any other shape answers false.
CREATE OR REPLACE FUNCTION public.anw__di_available(p_di_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v boolean;
BEGIN
  IF to_regclass('public.anw_runner_presence') IS NULL THEN
    RETURN false;
  END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.anw_runner_presence
                           WHERE di_id = $1 AND last_seen_at > now() - interval ''2 minutes'')'
     INTO v USING p_di_id;
  RETURN coalesce(v, false);
EXCEPTION WHEN undefined_column OR undefined_table THEN
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__di_available(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_available(uuid) TO service_role;

-- The title of an item the Board names (task, event, note, project).
CREATE OR REPLACE FUNCTION public.anw__item_title(p_entity_type text, p_entity_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE p_entity_type
    WHEN 'task' THEN (SELECT t.title FROM public.tasks t WHERE t.id = p_entity_id)
    WHEN 'event' THEN (SELECT e.title FROM public.calendar_events e WHERE e.id = p_entity_id)
    WHEN 'note' THEN (SELECT n.title FROM public.notes n WHERE n.id = p_entity_id)
    WHEN 'bucket' THEN (SELECT b.name FROM public.buckets b WHERE b.id = p_entity_id)
  END
$function$;

REVOKE ALL ON FUNCTION public.anw__item_title(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__item_title(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.anw_board(p_workspace_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_room uuid;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;

  SELECT c.id INTO v_room FROM public.chat_channels c
   WHERE c.workspace_id = p_workspace_id AND c.anw_room;

  RETURN jsonb_build_object(
    'channel_id', v_room,
    'dis', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', d.id,
               'principal_id', d.principal_id,
               'name', public.anw__di_name(d.principal_id, d.workspace_id),
               'available_now', public.anw__di_available(d.id))
             ORDER BY d.principal_id = v_me DESC,
                      public.anw__di_name(d.principal_id, d.workspace_id), d.id)
        FROM public.delegated_identities d
       WHERE d.workspace_id = p_workspace_id
         AND d.state = 'active'
         AND public.chat_is_workspace_member(p_workspace_id, d.principal_id)), '[]'::jsonb),
    'leases', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'entity_type', l.entity_type,
               'entity_id', l.entity_id,
               'title', public.anw__item_title(l.entity_type, l.entity_id),
               'di_id', l.di_id,
               'di_name', public.anw__di_name(d.principal_id, d.workspace_id),
               'expires_at', l.expires_at)
             ORDER BY l.expires_at, l.id)
        FROM public.anw_leases l
        JOIN public.delegated_identities d ON d.id = l.di_id
       WHERE l.workspace_id = p_workspace_id
         AND l.released_at IS NULL AND l.expires_at > now()
         AND coalesce(public.perm_can_see_entity(p_workspace_id, l.entity_type, l.entity_id), false)),
      '[]'::jsonb),
    'approvals', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', p.id,
               'di_id', p.di_id,
               'di_name', public.anw__di_name(d.principal_id, d.workspace_id),
               'entity_type', p.entity_type,
               'entity_id', p.entity_id,
               'title', CASE WHEN p.entity_id IS NULL THEN p.args #>> '{p_task,title}'
                             ELSE public.anw__item_title(p.entity_type, p.entity_id) END,
               'message_id', p.message_id,
               'channel_id', m.channel_id,
               'created_at', p.created_at)
             ORDER BY p.created_at DESC, p.id)
        FROM public.anw_proposals p
        JOIN public.delegated_identities d ON d.id = p.di_id
        JOIN public.chat_messages m ON m.id = p.message_id AND m.deleted_at IS NULL
       WHERE p.workspace_id = p_workspace_id
         AND p.state = 'pending'
         AND d.principal_id = v_me
         AND (CASE WHEN p.entity_id IS NULL
                   THEN coalesce(public.perm_can_see_entity(p_workspace_id, 'bucket', p.bucket_id), false)
                   ELSE coalesce(public.perm_can_see_entity(p_workspace_id, p.entity_type, p.entity_id), false)
              END)), '[]'::jsonb),
    'questions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', q.id,
               'di_id', q.di_id,
               'di_name', public.anw__di_name(d.principal_id, d.workspace_id),
               'question', q.question,
               'entity_type', q.entity_type,
               'entity_id', q.entity_id,
               'message_id', q.message_id,
               'channel_id', m.channel_id,
               'due_at', q.due_at,
               'created_at', q.created_at)
             ORDER BY q.due_at NULLS LAST, q.created_at DESC, q.id)
        FROM public.anw_questions q
        JOIN public.delegated_identities d ON d.id = q.di_id
        JOIN public.chat_messages m ON m.id = q.message_id AND m.deleted_at IS NULL
       WHERE q.workspace_id = p_workspace_id
         AND q.state = 'open'
         AND q.addressed_to = v_me
         AND (q.entity_id IS NULL
              OR coalesce(public.perm_can_see_entity(p_workspace_id, q.entity_type, q.entity_id), false))),
      '[]'::jsonb)
  );
END;
$function$;

COMMENT ON FUNCTION public.anw_board(uuid) IS
  'ANW-12 (AC18): the Board widget''s read for the caller: D.I.s at work (available_now from runner presence), live leases on items they can see, their D.I.''s pending approvals and the open questions addressed to them. Members of an ANW workspace only.';

REVOKE ALL ON FUNCTION public.anw_board(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_board(uuid) TO authenticated, service_role;
