-- Chat final, call 10: "Forward to…" posts a quoted card of a message in
-- another conversation (an ordinary send, chat_op_send). Before it does, the
-- app asks how many people there couldn't read the source, so Move's audience
-- warning shows first (CH55): "2 people who aren't in Founders will see this".
--
-- chat_forward_audience(message, target) is read-only and answers that count.
-- It checks what the forward itself would need: you can read the message's
-- conversation (a message that doesn't exist and one you can't read get the
-- same answer), and the target is a live conversation of the same workspace
-- that you can read and post in. The count is the same set difference as
-- chat_op_move_messages (chat__channel_readers of the target, minus those of
-- the source). Re-runnable.

CREATE OR REPLACE FUNCTION public.chat_forward_audience(
  p_message_id uuid,
  p_target_channel_id uuid
)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_source_id uuid;
  v_source public.chat_channels;
  v_target public.chat_channels;
  v_newly integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in to forward messages.' USING ERRCODE = '42501';
  END IF;
  SELECT m.channel_id INTO v_source_id
    FROM public.chat_messages m
   WHERE m.id = p_message_id AND m.deleted_at IS NULL AND m.kind = 'message';
  IF v_source_id IS NULL OR NOT public.chat_can_read_channel(v_source_id) THEN
    RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_source FROM public.chat_channels c WHERE c.id = v_source_id;

  -- The target: same workspace, live, readable (any other answers as missing).
  SELECT * INTO v_target FROM public.chat_channels c WHERE c.id = p_target_channel_id;
  IF v_target.id IS NULL OR v_target.deleted_at IS NOT NULL
     OR v_target.workspace_id <> v_source.workspace_id
     OR NOT public.chat_can_read_channel(v_target.id) THEN
    RAISE EXCEPTION 'That conversation no longer exists.' USING ERRCODE = 'P0002';
  END IF;
  IF v_target.archived_at IS NOT NULL OR NOT public.chat__can_post(v_target, v_me) THEN
    RAISE EXCEPTION 'You can''t post in that conversation.' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_newly
    FROM (SELECT public.chat__channel_readers(v_target.id)
          EXCEPT
          SELECT public.chat__channel_readers(v_source.id)) n;
  RETURN v_newly;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat_forward_audience(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_forward_audience(uuid, uuid) TO authenticated, service_role;
