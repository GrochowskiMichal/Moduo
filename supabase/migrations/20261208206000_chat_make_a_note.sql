-- Chat final · CF-11 "Make a note" from messages (call 22, decided
-- 2026-12-08; Notes' N19). One new op, nothing redefined.
--
-- notes_op_capture_from_chat makes a note in the caller's Notes Inbox from
-- one or more messages of one conversation, with the content the app built
-- (the doc as notes_op_import stores it: a version-0 snapshot plus its text
-- and markdown), and links it `spawned-from` the earliest of them, so the
-- message reads "Became a note" and the note lists the message. One link row
-- serves both ends (pair_key). It is written here, not through
-- links_op_create, whose Links lane follows the Tasks permission: someone who
-- may add notes and read the conversation needs nothing more. The body's
-- "From <conversation>" line is a live `moduo://chat_channel/…` chip; any
-- link it makes is the chip sync's (note_bodies__sync_refs), as for any chip.
--
-- Access:
-- - The caller reads the conversation (chat_op__reader: a signed-in member
--   of the workspace who can read it; an API key is refused, as Chat's other
--   ops refuse it), and every message is a live message of that one
--   conversation. A message the caller can't read answers as a missing one
--   (P0002), so a non-reader learns nothing about it.
-- - The caller may add notes (notes__require_module 'create').
-- - The note is a custom-shared Inbox root. It keeps the workspace's
--   default share (share_note_after), as any new note, only when everyone in
--   the workspace can read the source: a public channel that isn't a D.I.
--   room, in a workspace whose every member holds chat.view. Otherwise (a
--   private channel, a direct message, a D.I. room, or someone who can't read
--   Chat) it gets no grant at all: private to its maker. Readers of the
--   message see the link, and a note they can't open only as "Private item".
-- - A retry with the same note id returns that note (`created: false`)
--   before anything else is checked again, so a retry after a lost answer
--   finds it even if a quoted message has gone since; an id that belongs to
--   anything else (someone else's note, your own trashed one) is refused.
--
-- The workspace comes from the messages, never from the caller.

CREATE OR REPLACE FUNCTION public.notes_op_capture_from_chat(
  p_note_id uuid,
  p_message_ids uuid[],
  p_title text,
  p_doc_state_b64 text,
  p_body_text text,
  p_body_md text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ids uuid[];
  v_found integer;
  v_channels uuid[];
  v_channel public.chat_channels;
  v_first public.chat_messages;
  v_existing public.notes;
  v_actor uuid;
  v_title text := btrim(left(coalesce(p_title, ''), 500));
BEGIN
  IF p_note_id IS NULL THEN
    RAISE EXCEPTION 'A note id is required.' USING ERRCODE = '22023';
  END IF;
  v_ids := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_message_ids, '{}')) AS x WHERE x IS NOT NULL);
  IF cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'Pick at least one message.' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_ids) > 100 THEN
    RAISE EXCEPTION 'A note holds at most 100 messages.' USING ERRCODE = '22023';
  END IF;
  IF p_doc_state_b64 IS NULL OR btrim(p_doc_state_b64) = '' THEN
    RAISE EXCEPTION 'A doc state is required.' USING ERRCODE = '22023';
  END IF;

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to make a note from messages.' USING ERRCODE = '42501';
  END IF;

  -- A retry (the answer was lost) gets the note it made.
  SELECT * INTO v_existing FROM public.notes WHERE id = p_note_id;
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.created_by = auth.uid() AND v_existing.deleted_at IS NULL THEN
      RETURN jsonb_build_object('id', v_existing.id, 'created', false,
                                'workspace_id', v_existing.workspace_id, 'title', v_existing.title);
    END IF;
    RAISE EXCEPTION 'That note id is taken.' USING ERRCODE = '22023';
  END IF;

  -- Only messages in conversations the caller reads count as found, so a
  -- missing message and an unreadable one get the same answer. (At most 100
  -- ids, almost always one conversation: one check per distinct channel.)
  WITH found AS (
    SELECT m.channel_id FROM public.chat_messages m WHERE m.id = ANY (v_ids)
  ), readable AS (
    SELECT c.channel_id FROM (SELECT DISTINCT channel_id FROM found) c
     WHERE public.chat_can_read_channel(c.channel_id)
  )
  SELECT count(*), array_agg(DISTINCT f.channel_id)
    INTO v_found, v_channels
    FROM found f JOIN readable r ON r.channel_id = f.channel_id;
  IF v_found <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
  END IF;
  IF cardinality(v_channels) <> 1 THEN
    RAISE EXCEPTION 'Pick messages from one conversation.' USING ERRCODE = '22023';
  END IF;

  -- Signed in, in the workspace, reading the conversation (an API key is none).
  v_channel := public.chat_op__reader(v_channels[1]);

  IF EXISTS (SELECT 1 FROM public.chat_messages m
              WHERE m.id = ANY (v_ids) AND m.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.chat_messages m
              WHERE m.id = ANY (v_ids) AND m.kind <> 'message') THEN
    RAISE EXCEPTION 'Only messages can become a note.' USING ERRCODE = '22023';
  END IF;

  PERFORM public.notes__require_module(v_channel.workspace_id, 'create');
  v_actor := public.perm_actor_id();

  SELECT * INTO v_first FROM public.chat_messages m
   WHERE m.id = ANY (v_ids) ORDER BY m.created_at, m.id LIMIT 1;

  -- An Inbox root, custom-shared. share_note_after gives it the workspace's
  -- default grant, as any new note; it keeps it only when everyone that
  -- grant reaches can read the source conversation.
  INSERT INTO public.notes
    (id, workspace_id, created_by, parent_id, title, position, in_inbox, share_mode)
  VALUES
    (p_note_id, v_channel.workspace_id, v_actor, NULL, v_title, '', true, 'custom');
  IF v_channel.kind = 'dm' OR v_channel.is_private OR v_channel.anw_room
     OR EXISTS (SELECT 1 FROM public.workspace_members wm
                 WHERE wm.workspace_id = v_channel.workspace_id
                   AND NOT ('chat.view' = ANY (wm.perms))) THEN
    -- share_sync_note_flag clears workspace_shared with the grant.
    DELETE FROM public.resource_grants WHERE resource_type = 'note' AND resource_id = p_note_id;
  END IF;
  -- Its body row (made by notes__bodies_sync), as notes_op_import fills it:
  -- the first snapshot is version 0. Writing body_md runs the chip sync.
  UPDATE public.note_bodies SET
    doc_state = p_doc_state_b64,
    doc_version = 0,
    body_text = coalesce(p_body_text, ''),
    body_md = coalesce(p_body_md, '')
    WHERE note_id = p_note_id;
  PERFORM public.entities_op_upsert(
    v_channel.workspace_id, 'note', p_note_id, coalesce(nullif(v_title, ''), 'Untitled'), 'note');

  -- The backlink: note → its first message, one row read from both ends.
  -- The message's registry row (no label, as chat_op_register_message makes it).
  INSERT INTO public.entities (workspace_id, entity_type, entity_id, label, icon)
  VALUES (v_channel.workspace_id, 'chat_message', v_first.id, '', NULL)
  ON CONFLICT (workspace_id, entity_type, entity_id) DO NOTHING;
  INSERT INTO public.entity_links
    (workspace_id, source_type, source_id, target_type, target_id, relation_kind, origin, created_by)
  VALUES
    (v_channel.workspace_id, 'note', p_note_id, 'chat_message', v_first.id,
     'spawned-from', 'manual', v_actor)
  ON CONFLICT (workspace_id, pair_key, relation_kind) WHERE deleted_at IS NULL
  DO NOTHING;

  PERFORM public.module_activity_log(
    v_channel.workspace_id, 'notes', 'note', p_note_id, 'notes.capture_from_chat',
    jsonb_build_object('messages', cardinality(v_ids)));

  RETURN jsonb_build_object('id', p_note_id, 'created', true,
                            'workspace_id', v_channel.workspace_id, 'title', v_title);
END;
$function$;

COMMENT ON FUNCTION public.notes_op_capture_from_chat(uuid, uuid[], text, text, text, text) IS
  'Chat''s "Make a note" (CF-11): a private Inbox note from messages of one conversation the caller reads, linked spawned-from the first.';

REVOKE ALL ON FUNCTION public.notes_op_capture_from_chat(uuid, uuid[], text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notes_op_capture_from_chat(uuid, uuid[], text, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.notes_op_capture_from_chat(uuid, uuid[], text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.notes_op_capture_from_chat(uuid, uuid[], text, text, text, text) TO service_role;
