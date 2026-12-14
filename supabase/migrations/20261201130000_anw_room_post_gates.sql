-- Security (anw-room-post-gates): anw_op_ask inserted its question's message
-- in the D.I. channel after chat__key_actor('edit') and the post cap only,
-- skipping the channel gates chat_op_agent_post runs: the key reads the
-- channel, it isn't archived, its person wasn't removed from it, and a
-- managers-only channel takes managers only. The gates now live once, in
-- chat__agent_post_gate, called by chat_op_agent_post (unchanged answers, same
-- order) and anw_op_ask. anw_op_propose posts through chat_op_agent_post and
-- selects only a live, unarchived room, so it needs no change; anw__reply_decide's
-- server line answers a person's reply that already passed chat_op_send's gates.
-- Both functions are redefined from their latest bodies
-- (chat_op_agent_post: 20261201020000_anw_channel.sql; anw_op_ask:
-- 20261201060000_anw_questions.sql). Grants re-stated.

-- Refuse on a database without the bodies this builds on.
DO $do$
BEGIN
  IF to_regprocedure('public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid)') IS NULL
     OR to_regprocedure('public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid)') IS NULL
     OR position('anw.room_post' IN (SELECT prosrc FROM pg_proc
          WHERE oid = 'public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid)'::regprocedure)) = 0
     OR position('A D.I. message here needs a type' IN (SELECT prosrc FROM pg_proc
          WHERE oid = 'public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid)'::regprocedure)) = 0
     OR position('anw_ref_type, anw_ref_id' IN (SELECT prosrc FROM pg_proc
          WHERE oid = 'public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid)'::regprocedure)) = 0
     OR position('chat__can_read_channel_as(v_channel.id, v_to)' IN (SELECT prosrc FROM pg_proc
          WHERE oid = 'public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'chat_op_agent_post (20261201020000) or anw_op_ask (20261201060000) is missing: apply them first.';
  END IF;
END
$do$;

-- ── chat__agent_post_gate ───────────────────────────────────────────────────

-- May a key whose creator is p_creator (private channels per p_private_ok)
-- post in p_channel_id? Raises chat_op_agent_post's answers, in its order:
-- one answer for a direct message, a private channel the key doesn't read, a
-- deleted one and one that isn't there; then archived; then capped by its
-- creator: their role, their removal, a managers-only channel.
CREATE OR REPLACE FUNCTION public.chat__agent_post_gate(p_channel_id uuid, p_creator uuid, p_private_ok boolean)
  RETURNS void
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_channel public.chat_channels;
BEGIN
  SELECT * INTO v_channel FROM public.chat_channels c WHERE c.id = p_channel_id;
  IF v_channel.id IS NULL
     OR NOT public.chat__key_reads_channel(v_channel.id, p_creator, p_private_ok) THEN
    RAISE EXCEPTION 'Apps can only post in channels their key can read.' USING ERRCODE = 'P0002';
  END IF;
  IF v_channel.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'This channel is archived.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.chat_has_cap(v_channel.workspace_id, p_creator, 'post') THEN
    RAISE EXCEPTION 'Your role can''t post in chat.' USING ERRCODE = '42501';
  END IF;
  IF public.chat__was_removed(v_channel.id, p_creator) THEN
    RAISE EXCEPTION 'You were removed from this conversation.' USING ERRCODE = '42501';
  END IF;
  IF v_channel.managers_only AND NOT public.chat__is_manager(v_channel, p_creator) THEN
    RAISE EXCEPTION 'Only managers can post in this channel.' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.chat__agent_post_gate(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat__agent_post_gate(uuid, uuid, boolean) TO service_role;

-- ── chat_op_agent_post (from 20261201020000) ───────────────────────────────

CREATE OR REPLACE FUNCTION public.chat_op_agent_post(
  p_workspace_id uuid,
  p_channel_id uuid,
  p_body text,
  p_parent_id uuid DEFAULT NULL,
  p_act text DEFAULT NULL,
  p_topic_type text DEFAULT NULL,
  p_topic_id uuid DEFAULT NULL,
  p_addressed_di uuid DEFAULT NULL)
  RETURNS public.chat_messages
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  -- p_parent_id: the message this answers (its chain's root reads as before).
  v_key uuid := public.module_api_key_id();
  v_actor record;
  v_label text;
  v_channel public.chat_channels;
  v_channel_id uuid := p_channel_id;
  v_quoted public.chat_messages;
  v_root public.chat_messages;
  v_root_id uuid;
  v_msg public.chat_messages;
  v_body text := coalesce(p_body, '');
  v_stored text;
  v_people uuid[];
  v_teams uuid[];
  v_everyone boolean;
  -- ANW-7: a typed message, and the D.I. the key is bound to.
  v_act text := nullif(lower(btrim(coalesce(p_act, ''))), '');
  v_typed boolean := p_act IS NOT NULL OR p_topic_type IS NOT NULL OR p_topic_id IS NOT NULL
                     OR p_addressed_di IS NOT NULL;
  v_di uuid := public.perm_di_id();
  v_topic_type text := p_topic_type;
  v_topic_id uuid := p_topic_id;
BEGIN
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'Only an API key can post as an app.' USING ERRCODE = '42501';
  END IF;
  -- An active D.I. posts in the D.I. channel whatever its Chat mandate (its
  -- person's Chat access and the key's scope still apply): the cap reads this
  -- transaction-local mark (anw__key_mandate_cap), cleared after the insert.
  IF v_di IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.chat_channels c
        WHERE c.anw_room
          AND c.id = coalesce(p_channel_id,
                              (SELECT q.channel_id FROM public.chat_messages q WHERE q.id = p_parent_id))) THEN
    PERFORM set_config('anw.room_post', v_di::text, true);
  END IF;
  v_actor := public.chat__key_actor('edit');
  IF p_workspace_id IS DISTINCT FROM v_actor.workspace_id THEN
    RAISE EXCEPTION 'This API key belongs to another workspace.' USING ERRCODE = '42501';
  END IF;

  -- A reply may name only what it answers; the conversation is that message's.
  IF p_parent_id IS NOT NULL THEN
    SELECT * INTO v_quoted FROM public.chat_messages
     WHERE id = p_parent_id AND workspace_id = v_actor.workspace_id;
    IF v_quoted.id IS NULL OR v_quoted.deleted_at IS NOT NULL
       OR (v_channel_id IS NOT NULL AND v_quoted.channel_id <> v_channel_id)
       OR NOT public.chat__key_reads_channel(v_quoted.channel_id, v_actor.creator, v_actor.private_ok) THEN
      RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
    END IF;
    v_channel_id := v_quoted.channel_id;
  END IF;

  SELECT * INTO v_channel FROM public.chat_channels
   WHERE id = v_channel_id AND workspace_id = v_actor.workspace_id;
  -- The channel gates every post through a key passes (chat__agent_post_gate).
  PERFORM public.chat__agent_post_gate(v_channel.id, v_actor.creator, v_actor.private_ok);

  -- ANW-7: the D.I. channel and typed messages are ANW's; with ANW off the
  -- channel is hidden and takes no posts.
  IF (v_typed OR v_channel.anw_room) AND NOT public.anw__workspace_enabled(v_channel.workspace_id) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  IF v_typed AND NOT v_channel.anw_room THEN
    RAISE EXCEPTION 'Typed messages go only in the D.I. channel.' USING ERRCODE = '22023';
  END IF;
  IF v_typed AND v_di IS NULL THEN
    RAISE EXCEPTION 'Only a D.I. posts typed messages.' USING ERRCODE = '42501';
  END IF;
  -- In the D.I. channel a D.I. writes only typed messages, each thread about one item.
  IF v_channel.anw_room AND v_di IS NOT NULL THEN
    IF v_quoted.id IS NULL AND (p_topic_type IS NULL OR p_topic_id IS NULL) THEN
      RAISE EXCEPTION 'A D.I. thread is about one item: give the item''s type and id.' USING ERRCODE = '22023';
    END IF;
    IF v_act IS NULL THEN
      RAISE EXCEPTION 'A D.I. message here needs a type (OPEN, ASK, ANSWER, INFORM, PROPOSE, OBJECT, AGREE, COMMIT, REVIEW or HANDOFF).'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_act IS NOT NULL
     AND v_act NOT IN ('open', 'ask', 'answer', 'inform', 'propose', 'object', 'agree', 'commit', 'review', 'handoff') THEN
    RAISE EXCEPTION 'Unknown message type "%".', p_act USING ERRCODE = '22023';
  END IF;
  IF (p_topic_type IS NULL) <> (p_topic_id IS NULL) THEN
    RAISE EXCEPTION 'A D.I. thread is about one item: give the item''s type and id.' USING ERRCODE = '22023';
  END IF;
  IF p_topic_type IS NOT NULL AND p_topic_type NOT IN ('task', 'event', 'note', 'bucket') THEN
    RAISE EXCEPTION 'A D.I. thread is about a task, event, note or project.' USING ERRCODE = '22023';
  END IF;
  IF p_addressed_di IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.delegated_identities d
        WHERE d.id = p_addressed_di AND d.workspace_id = v_channel.workspace_id AND d.state = 'active') THEN
    RAISE EXCEPTION 'Address a message to a live D.I. of this workspace.' USING ERRCODE = '22023';
  END IF;

  -- A person's send's rules, on what's typed and on what's stored: apps write
  -- v1's markup (<@USER_ID>, **bold**), the stored form is v2's.
  PERFORM public.chat__check_body(v_body);
  v_stored := public.chat__v1_to_v2(v_body);
  PERFORM public.chat__check_body(v_stored);

  -- A reply joins the chain of what it answers (as chat_op_send does): the
  -- quoted message and its root locked in id order, then read again.
  IF v_quoted.id IS NOT NULL THEN
    IF v_quoted.kind <> 'message' THEN
      RAISE EXCEPTION 'Only a message can be replied to.' USING ERRCODE = '22023';
    END IF;
    v_root_id := coalesce(v_quoted.parent_id, v_quoted.id);
    PERFORM 1 FROM public.chat_messages
     WHERE id IN (v_quoted.id, v_root_id)
     ORDER BY id FOR UPDATE;
    SELECT * INTO v_quoted FROM public.chat_messages WHERE id = p_parent_id;
    SELECT * INTO v_root FROM public.chat_messages WHERE id = coalesce(v_quoted.parent_id, v_quoted.id);
    IF v_quoted.channel_id <> v_channel.id OR v_quoted.deleted_at IS NOT NULL
       OR v_root.id IS NULL OR v_root.channel_id <> v_channel.id THEN
      RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
    END IF;
    IF v_root.id <> v_root_id OR v_root.parent_id IS NOT NULL THEN
      RAISE EXCEPTION 'That conversation just changed. Try again.' USING ERRCODE = '40001';
    END IF;
  END IF;

  -- ANW-7: a typed reply is about its thread's item; a root names its own.
  IF v_act IS NOT NULL THEN
    IF v_root.topic_id IS NOT NULL THEN
      IF p_topic_id IS NOT NULL
         AND (p_topic_id <> v_root.topic_id OR p_topic_type <> v_root.topic_type) THEN
        RAISE EXCEPTION 'A D.I. thread stays about one item.' USING ERRCODE = '22023';
      END IF;
      v_topic_type := v_root.topic_type;
      v_topic_id := v_root.topic_id;
    ELSIF v_topic_id IS NULL THEN
      RAISE EXCEPTION 'A D.I. thread is about one item: give the item''s type and id.' USING ERRCODE = '22023';
    END IF;
    -- Never a thread about an item its person can't see (one answer for
    -- missing and hidden).
    IF NOT public.perm_can_see_entity(v_channel.workspace_id, v_topic_type, v_topic_id) THEN
      RAISE EXCEPTION 'That item isn''t there.' USING ERRCODE = 'P0002';
    END IF;
  ELSE
    v_topic_type := NULL;
    v_topic_id := NULL;
  END IF;

  -- Who it mentions, as a person's send reads it: @channel only if the creator may.
  SELECT mt.people, mt.teams, mt.everyone INTO v_people, v_teams, v_everyone
    FROM public.chat__read_mentions(v_channel, v_stored, v_actor.creator) mt;

  SELECT k.name INTO v_label FROM public.workspace_api_keys k WHERE k.id = v_key;

  INSERT INTO public.chat_messages
    (workspace_id, channel_id, parent_id, reply_to_id, author_id, author_kind, author_label, api_key_id,
     body, format_version, mentioned_user_ids, mentioned_team_ids, mentions_everyone,
     di_act, topic_type, topic_id, addressed_di)
  VALUES
    (v_channel.workspace_id, v_channel.id, v_root.id, v_quoted.id, v_actor.creator, 'api_key',
     left(coalesce(nullif(btrim(v_label), ''), 'An app'), 80), v_key,
     v_stored, 2, v_people, v_teams, v_everyone,
     v_act, v_topic_type, v_topic_id, p_addressed_di)
  RETURNING * INTO v_msg;

  IF v_root.id IS NOT NULL THEN
    UPDATE public.chat_messages
       SET reply_count = reply_count + 1,
           last_reply_at = v_msg.created_at,
           reply_user_ids = (
             SELECT coalesce(array_agg(u), '{}') FROM (
               SELECT u FROM unnest(array[v_actor.creator] || array_remove(reply_user_ids, v_actor.creator))
                        WITH ORDINALITY t(u, o)
                ORDER BY o LIMIT 5) s)
     WHERE id = v_root.id
    RETURNING * INTO v_root;
    PERFORM public.chat__reopen_chain(v_root, v_actor.creator, v_msg.created_at);
  END IF;
  UPDATE public.chat_channels SET last_message_at = v_msg.created_at
   WHERE id = v_channel.id AND (last_message_at IS NULL OR last_message_at < v_msg.created_at);

  -- Its references show "Mentioned in" (CV-10), as its creator may see them.
  PERFORM public.chat__link_mentions(v_msg, v_actor.creator);
  -- Catch up, the bell and devices (CV-5). The creator's read mark stays: a
  -- post through a key is new to them too.
  PERFORM public.chat__fan_out(v_msg, v_channel, v_actor.creator);
  PERFORM set_config('anw.room_post', '', true);
  RETURN v_msg;
END;
$$;
REVOKE ALL ON FUNCTION public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid) TO service_role;

-- ── anw_op_ask (from 20261201060000) ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw_op_ask(
  p_workspace_id uuid,
  p_question text,
  p_addressed_to uuid DEFAULT NULL,
  p_options jsonb DEFAULT NULL,
  p_default_option integer DEFAULT NULL,
  p_due_at timestamptz DEFAULT NULL,
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_key uuid := public.module_api_key_id();
  v_di public.delegated_identities;
  v_actor record;
  v_label text;
  v_channel public.chat_channels;
  v_to uuid;
  v_text text := btrim(coalesce(p_question, ''));
  v_options jsonb;
  v_opt text;
  v_body text;
  v_stored text;
  v_people uuid[];
  v_teams uuid[];
  v_everyone boolean;
  v_q public.anw_questions;
  v_msg public.chat_messages;
  v_hidden boolean := false;
  i integer;
BEGIN
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'Only a D.I. asks questions.' USING ERRCODE = '42501';
  END IF;
  -- The key's own workspace first, then the switch (a key's binding is
  -- dormant while ANW is off, so the D.I. checks come after it).
  IF NOT EXISTS (SELECT 1 FROM public.workspace_api_keys k
                  WHERE k.id = v_key AND k.workspace_id = p_workspace_id) THEN
    RAISE EXCEPTION 'This API key belongs to another workspace.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(p_workspace_id);
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = public.perm_di_id();
  IF v_di.id IS NULL OR v_di.state <> 'active' THEN
    RAISE EXCEPTION 'Only a D.I. asks questions.' USING ERRCODE = '42501';
  END IF;
  IF v_di.workspace_id IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'This API key belongs to another workspace.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_channel FROM public.chat_channels
   WHERE workspace_id = p_workspace_id AND anw_room AND deleted_at IS NULL;
  IF v_channel.id IS NULL THEN
    RAISE EXCEPTION 'This workspace has no D.I. channel.' USING ERRCODE = 'P0002';
  END IF;
  -- The D.I. posts in its channel whatever its Chat mandate (as chat_op_agent_post).
  PERFORM set_config('anw.room_post', v_di.id::text, true);
  v_actor := public.chat__key_actor('edit');
  IF v_actor.workspace_id IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'This API key belongs to another workspace.' USING ERRCODE = '42501';
  END IF;
  -- chat_op_agent_post's channel gates: the key reads the room, it isn't
  -- archived, its person may post, wasn't removed, and managers-only holds.
  PERFORM public.chat__agent_post_gate(v_channel.id, v_actor.creator, v_actor.private_ok);

  -- Whom: its person by default, or any member who reads the D.I. channel.
  v_to := coalesce(p_addressed_to, v_di.principal_id);
  IF NOT public.chat_is_workspace_member(p_workspace_id, v_to)
     OR NOT public.chat__can_read_channel_as(v_channel.id, v_to) THEN
    RAISE EXCEPTION 'Ask a member of this workspace.' USING ERRCODE = '22023';
  END IF;

  IF v_text = '' THEN
    RAISE EXCEPTION 'Write the question.' USING ERRCODE = '22023';
  END IF;
  IF length(v_text) > 2000 THEN
    RAISE EXCEPTION 'A question is at most 2000 characters.' USING ERRCODE = '22023';
  END IF;

  -- Options: none, or 2–4 distinct non-empty labels.
  IF p_options IS NOT NULL AND jsonb_typeof(p_options) <> 'null' THEN
    IF jsonb_typeof(p_options) <> 'array' OR jsonb_array_length(p_options) NOT BETWEEN 2 AND 4 THEN
      RAISE EXCEPTION 'Give 2 to 4 options, or none.' USING ERRCODE = '22023';
    END IF;
    v_options := '[]'::jsonb;
    FOR i IN 0 .. jsonb_array_length(p_options) - 1 LOOP
      IF jsonb_typeof(p_options -> i) <> 'string' THEN
        RAISE EXCEPTION 'Each option is a short text.' USING ERRCODE = '22023';
      END IF;
      v_opt := btrim(p_options ->> i);
      IF v_opt = '' OR length(v_opt) > 200 THEN
        RAISE EXCEPTION 'Each option is a short text (1–200 characters).' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_options) e WHERE lower(e) = lower(v_opt)) THEN
        RAISE EXCEPTION 'Options must differ.' USING ERRCODE = '22023';
      END IF;
      v_options := v_options || to_jsonb(v_opt);
    END LOOP;
  END IF;
  IF p_default_option IS NOT NULL
     AND (v_options IS NULL OR p_default_option NOT BETWEEN 1 AND jsonb_array_length(v_options)) THEN
    RAISE EXCEPTION 'The default is the number of one of the options.' USING ERRCODE = '22023';
  END IF;
  IF p_due_at IS NOT NULL AND p_due_at <= now() THEN
    RAISE EXCEPTION 'The due time is in the past.' USING ERRCODE = '22023';
  END IF;

  -- About an item, or not; never one its person can't see (one answer for
  -- missing and hidden).
  IF (p_entity_type IS NULL) <> (p_entity_id IS NULL) THEN
    RAISE EXCEPTION 'A question about an item gives the item''s type and id.' USING ERRCODE = '22023';
  END IF;
  IF p_entity_type IS NOT NULL AND p_entity_type NOT IN ('task', 'event', 'note', 'bucket') THEN
    RAISE EXCEPTION 'A question is about a task, event, note or project.' USING ERRCODE = '22023';
  END IF;
  IF p_entity_id IS NOT NULL
     AND NOT public.perm_can_see_entity(p_workspace_id, p_entity_type, p_entity_id) THEN
    RAISE EXCEPTION 'That item isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  IF p_entity_id IS NOT NULL AND NOT public.can_access(p_entity_type, p_entity_id, 'view', v_to) THEN
    RAISE EXCEPTION 'They can''t see that item; ask about it someone who can.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.anw_questions
    (workspace_id, di_id, asked_by, addressed_to, entity_type, entity_id, question, options,
     default_option, due_at)
  VALUES
    (p_workspace_id, v_di.id, v_di.principal_id, v_to, p_entity_type, p_entity_id, v_text, v_options,
     p_default_option, p_due_at)
  RETURNING * INTO v_q;

  -- Someone in the D.I. channel who can't see the item gets no detail of it
  -- (decision 14, as ANW-8's proposals): the message says only who was asked
  -- about an item; those who see it read the question row (the card).
  IF p_entity_id IS NOT NULL THEN
    v_hidden := EXISTS (
      SELECT 1 FROM (SELECT wm.user_id FROM public.workspace_members wm WHERE wm.workspace_id = p_workspace_id
                     UNION SELECT w.owner_id FROM public.workspaces w WHERE w.id = p_workspace_id) u
       WHERE u.user_id IS NOT NULL
         AND NOT coalesce(public.can_access(p_entity_type, p_entity_id, 'view', u.user_id), false));
  END IF;

  -- The message: @asked person, the question, its numbered options (v1 markup,
  -- stored as v2, as chat_op_agent_post writes). The card renders the rest.
  IF v_hidden THEN
    v_body := format('%s asked <@%s> about an item not everyone here can see; open it to read the question.',
                     public.anw__di_name(v_di.principal_id, v_di.workspace_id), v_to);
  ELSE
    v_body := format('<@%s> %s', v_to, v_text);
  END IF;
  IF v_options IS NOT NULL AND NOT v_hidden THEN
    SELECT v_body || string_agg(E'\n' || o.n || '. ' || o.label, '' ORDER BY o.n)
      INTO v_body
      FROM jsonb_array_elements_text(v_options) WITH ORDINALITY o(label, n);
  END IF;
  PERFORM public.chat__check_body(v_body);
  v_stored := public.chat__v1_to_v2(v_body);
  PERFORM public.chat__check_body(v_stored);
  SELECT mt.people, mt.teams, mt.everyone INTO v_people, v_teams, v_everyone
    FROM public.chat__read_mentions(v_channel, v_stored, v_actor.creator) mt;
  SELECT k.name INTO v_label FROM public.workspace_api_keys k WHERE k.id = v_key;

  PERFORM set_config('anw.ref_write', '1', true);
  INSERT INTO public.chat_messages
    (workspace_id, channel_id, author_id, author_kind, author_label, api_key_id,
     body, format_version, mentioned_user_ids, mentioned_team_ids, mentions_everyone,
     di_act, topic_type, topic_id, anw_ref_type, anw_ref_id)
  VALUES
    (p_workspace_id, v_channel.id, v_actor.creator, 'api_key',
     left(coalesce(nullif(btrim(v_label), ''), 'An app'), 80), v_key,
     v_stored, 2, v_people, v_teams, v_everyone,
     CASE WHEN p_entity_id IS NOT NULL THEN 'ask' END, p_entity_type, p_entity_id,
     'question', v_q.id)
  RETURNING * INTO v_msg;
  PERFORM set_config('anw.ref_write', '', true);

  UPDATE public.anw_questions SET message_id = v_msg.id WHERE id = v_q.id RETURNING * INTO v_q;
  UPDATE public.chat_channels SET last_message_at = v_msg.created_at
   WHERE id = v_channel.id AND (last_message_at IS NULL OR last_message_at < v_msg.created_at);
  PERFORM public.chat__link_mentions(v_msg, v_actor.creator);
  -- The mention is the notice (decision 14; the quiet channel lets it through).
  PERFORM public.chat__fan_out(v_msg, v_channel, v_actor.creator);
  PERFORM set_config('anw.room_post', '', true);
  RETURN public.anw__question_json(v_q);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid) TO service_role;
