-- Catch up's Done and the bell's Mark all read acknowledge only what the person
-- saw (Macro's attention feed: FeedRevision.attention_through; its inbox clear
-- freezes as_of). A chain or an Every-message line is one item that moves to
-- the newest message, so a Done sent for what the list showed could close a
-- reply that arrived after. Done now names, per item, the message it showed,
-- and closes the item only while that message still covers it (chat__close's
-- reading path, chat__read_covers); an item that moved on stays open. Mark all
-- read takes the newest row the bell showed and reads nothing created after it.
--
-- Older apps keep working: the new arguments default to NULL, which is the old
-- behaviour (close / read everything). The old signatures are dropped, not
-- overloaded (one defaulted signature each, so PostgREST never sees two).
-- notifications_op_dismiss is already bound: a chain's item moves its
-- activity_id with its message, so dismissing an older row finds no twin.

DO $do$
BEGIN
  IF to_regprocedure('public.chat__close(uuid, uuid[], text, public.chat_messages)') IS NULL
     OR to_regprocedure('public.chat__read_covers(public.chat_messages, uuid)') IS NULL THEN
    RAISE EXCEPTION 'chat__close with p_upto and chat__read_covers (20261017106000) must be applied first';
  END IF;
END;
$do$;

-- ── Done names what it saw ─────────────────────────────────────────────────

DROP FUNCTION IF EXISTS public.chat_op_catchup_done(uuid[]);

-- Done: the items leave Catch up and their bell rows are dismissed. With
-- p_seen_message_ids (one per item, in order), an item closes only while the
-- message the person was shown covers the one it is on now: a chain or a line
-- that moved past it stays open. A NULL entry (an item with no message) closes
-- as before; a message that isn't there, or is in another conversation, closes
-- nothing.
CREATE OR REPLACE FUNCTION public.chat_op_catchup_done(p_item_ids uuid[], p_seen_message_ids uuid[] DEFAULT NULL)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_n integer := 0;
  v_pair record;
  v_seen public.chat_messages;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  IF cardinality(coalesce(p_item_ids, '{}'::uuid[])) > 1000 THEN
    RAISE EXCEPTION 'Up to 1,000 items at a time.' USING ERRCODE = '22023';
  END IF;
  IF p_seen_message_ids IS NULL THEN
    RETURN public.chat__close(v_me, p_item_ids, 'done');
  END IF;
  IF cardinality(p_seen_message_ids) <> cardinality(coalesce(p_item_ids, '{}'::uuid[])) THEN
    RAISE EXCEPTION 'Name the message seen for each item.' USING ERRCODE = '22023';
  END IF;

  FOR v_pair IN
    SELECT k.id, k.channel_id, s.seen
      FROM unnest(p_item_ids, p_seen_message_ids) AS s(item_id, seen)
      JOIN public.chat_catchup k ON k.id = s.item_id
     WHERE k.user_id = v_me AND k.done_at IS NULL
  LOOP
    IF v_pair.seen IS NULL THEN
      v_n := v_n + public.chat__close(v_me, ARRAY[v_pair.id], 'done');
      CONTINUE;
    END IF;
    SELECT * INTO v_seen FROM public.chat_messages
     WHERE id = v_pair.seen AND channel_id = v_pair.channel_id;
    -- An all-NULL row would read as "no bound" in chat__close: skip instead.
    IF v_seen.id IS NULL THEN
      CONTINUE;
    END IF;
    v_n := v_n + public.chat__close(v_me, ARRAY[v_pair.id], 'done', v_seen);
  END LOOP;
  RETURN v_n;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat_op_catchup_done(uuid[], uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat_op_catchup_done(uuid[], uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.chat_op_catchup_done(uuid[], uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_op_catchup_done(uuid[], uuid[]) TO service_role;

-- ── Mark all read stops at what the bell showed ────────────────────────────

DROP FUNCTION IF EXISTS public.notifications_op_mark_all_read(uuid);

-- Read marks for every targeting-me, unread activity row in the workspace
-- created at or before p_as_of (the newest row the bell showed; NULL: all).
-- created_at is its transaction's start, so a row committed just after the
-- bell read but begun before p_as_of still counts as seen: a tiny window,
-- the same any as-of cut has.
CREATE OR REPLACE FUNCTION public.notifications_op_mark_all_read(p_workspace_id uuid, p_as_of timestamptz DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NOT public.tasks_module_can_access_workspace(p_workspace_id) THEN
    RAISE EXCEPTION 'You don''t have access to this workspace.';
  END IF;

  INSERT INTO public.notification_state (workspace_id, user_id, activity_id, read_at)
  SELECT ma.workspace_id, auth.uid(), ma.id, now()
  FROM public.module_activity ma
  LEFT JOIN public.notification_state ns
    ON ns.activity_id = ma.id AND ns.user_id = auth.uid()
  WHERE ma.workspace_id = p_workspace_id
    AND (p_as_of IS NULL OR ma.created_at <= p_as_of)
    AND public.spine_activity_targets_me(ma)
    AND ns.read_at IS NULL
  ON CONFLICT (user_id, activity_id) DO UPDATE
    SET read_at = coalesce(public.notification_state.read_at, now());
END;
$function$;

REVOKE ALL ON FUNCTION public.notifications_op_mark_all_read(uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notifications_op_mark_all_read(uuid, timestamptz) FROM anon;
GRANT EXECUTE ON FUNCTION public.notifications_op_mark_all_read(uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.notifications_op_mark_all_read(uuid, timestamptz) TO service_role;
