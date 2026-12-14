-- ANW-7 (specs/anw-v1.md decisions 15 and 21 "Quiet channel"; AC10, AC11, AC31):
-- the D.I. channel and its typed threads.
--
-- * chat_channels.anw_room marks the one "D.I." channel per workspace;
--   anw__enable_workspace(ws) (the operator's enable hook, scripts/anw/enable.ts)
--   makes it with every member in it, and new members join it.
-- * chat_messages.di_act (ANW_MESSAGE_TYPES) with topic_type/topic_id
--   (ANW_TOPIC_TYPES) and addressed_di: a D.I. thread is about one item, its
--   replies inherit the item. Only a D.I. writes them, only in the D.I. channel.
-- * chat_op_agent_post gains p_act, p_topic_type, p_topic_id, p_addressed_di
--   (built from 20261017123000's body; the four-argument signature is dropped).
-- * Quiet channel: chat__fan_out (from 20261017123000's body) reaches a member
--   of the D.I. channel on the default notice level ("mentions") only for a
--   mention of them; a member who chose "all" keeps every message.
-- * anw_threads_for_me(ws): the open threads about items the caller's person
--   is connected to (assigned, project member, mentioned, linked one hop away)
--   and can see.
-- Additive and re-runnable.

SET LOCAL lock_timeout = '5s';

-- ── Columns ─────────────────────────────────────────────────────────────────

ALTER TABLE public.chat_channels
  ADD COLUMN IF NOT EXISTS anw_room boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS chat_channels_anw_room_uq
  ON public.chat_channels (workspace_id) WHERE anw_room;

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS di_act text,
  ADD COLUMN IF NOT EXISTS topic_type text,
  ADD COLUMN IF NOT EXISTS topic_id uuid,
  ADD COLUMN IF NOT EXISTS addressed_di uuid REFERENCES public.delegated_identities (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS chat_messages_topic
  ON public.chat_messages (workspace_id, topic_type, topic_id) WHERE topic_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_messages_addressed_di
  ON public.chat_messages (addressed_di) WHERE addressed_di IS NOT NULL;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_di_act_check') THEN
    -- ANW_MESSAGE_TYPES (supabase/functions/_shared/contracts/vocabularies.ts).
    ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_di_act_check CHECK (
      di_act IS NULL OR di_act IN ('open', 'ask', 'answer', 'inform', 'propose', 'object', 'agree', 'commit', 'review', 'handoff')
    ) NOT VALID;
    ALTER TABLE public.chat_messages VALIDATE CONSTRAINT chat_messages_di_act_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_topic_check') THEN
    -- ANW_TOPIC_TYPES; a typed message is always about one item; only a typed
    -- message is addressed to a D.I.
    ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_topic_check CHECK (
      (topic_type IS NULL) = (topic_id IS NULL)
      AND (topic_type IS NULL OR topic_type IN ('task', 'event', 'note', 'bucket'))
      AND (di_act IS NULL OR topic_id IS NOT NULL)
      AND (addressed_di IS NULL OR di_act IS NOT NULL)
    ) NOT VALID;
    ALTER TABLE public.chat_messages VALIDATE CONSTRAINT chat_messages_topic_check;
  END IF;
END $do$;

-- Typed columns are a D.I.'s: a message without di_id (stamped by
-- anw_stamp_di, which fires first) can't carry them, whoever writes it.
CREATE OR REPLACE FUNCTION public.anw__typed_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  -- A D.I. deleted with its account nulls di_id (and addressed_di) on its
  -- messages: that keeps what was typed, so account erasure goes through.
  IF TG_OP = 'UPDATE'
     AND NEW.di_act IS NOT DISTINCT FROM OLD.di_act
     AND NEW.topic_type IS NOT DISTINCT FROM OLD.topic_type
     AND NEW.topic_id IS NOT DISTINCT FROM OLD.topic_id
     AND (NEW.addressed_di IS NULL OR NEW.addressed_di IS NOT DISTINCT FROM OLD.addressed_di) THEN
    RETURN NEW;
  END IF;
  IF (NEW.di_act IS NOT NULL OR NEW.topic_id IS NOT NULL OR NEW.addressed_di IS NOT NULL)
     AND NEW.di_id IS NULL THEN
    RAISE EXCEPTION 'Only a D.I. posts typed messages.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__typed_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__typed_guard() TO service_role;
DROP TRIGGER IF EXISTS anw_typed_guard ON public.chat_messages;
CREATE TRIGGER anw_typed_guard BEFORE INSERT OR UPDATE OF di_act, topic_type, topic_id, addressed_di, di_id
  ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION public.anw__typed_guard();

-- With ANW off the D.I. channel takes nothing new, from anyone, through any op
-- (chat_op_send, chat_op_agent_post, a move): it is hidden then.
CREATE OR REPLACE FUNCTION public.anw__room_closed_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.chat_channels c WHERE c.id = NEW.channel_id AND c.anw_room)
     AND NOT public.anw__workspace_enabled(NEW.workspace_id) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__room_closed_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__room_closed_guard() TO service_role;
DROP TRIGGER IF EXISTS anw_room_closed_guard ON public.chat_messages;
CREATE TRIGGER anw_room_closed_guard BEFORE INSERT OR UPDATE OF channel_id
  ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION public.anw__room_closed_guard();

-- Readers see the D.I. channel only while ANW is on. The rule is written out
-- (no nested definer hop: these run per row under RLS) in the three read
-- rules that must agree: chat__can_read_channel_as and chat_can_read_channel
-- (20261017100000, the RLS read rule of every chat table; a key's read by id
-- goes through the first) and chat__readable_channel_ids (20261017104000:
-- sync, people, search, ⌘K, Catch up, the connector's conversations).
-- anw_channel.test.sql checks they agree with the switch on and off.
DROP FUNCTION IF EXISTS public.chat__anw_room_open(uuid);

CREATE OR REPLACE FUNCTION public.chat__can_read_channel_as(p_channel_id uuid, p_user uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT p_user IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.chat_channels c
      JOIN public.workspaces w ON w.id = c.workspace_id AND w.deleted_at IS NULL
     WHERE c.id = p_channel_id
       -- the workspace part
       AND (w.owner_id = p_user
            OR EXISTS (SELECT 1 FROM public.workspace_members wm
                        WHERE wm.workspace_id = c.workspace_id AND wm.user_id = p_user
                          AND 'chat.view' = ANY (wm.perms)))
       -- the conversation part
       AND c.deleted_at IS NULL
       AND ((c.kind = 'channel' AND NOT c.is_private)
            OR EXISTS (SELECT 1 FROM public.chat_members m
                        WHERE m.channel_id = c.id AND m.user_id = p_user AND m.left_at IS NULL))
       -- ANW-7: the D.I. channel only while ANW is on
       AND (NOT c.anw_room
            OR EXISTS (SELECT 1 FROM public.workspace_features f
                        WHERE f.workspace_id = c.workspace_id AND f.feature = 'anw')))
$fn$;

CREATE OR REPLACE FUNCTION public.chat_can_read_channel(p_channel_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.chat_channels c
      JOIN public.workspaces w ON w.id = c.workspace_id AND w.deleted_at IS NULL
     WHERE c.id = p_channel_id
       AND (w.owner_id = auth.uid()
            OR EXISTS (SELECT 1 FROM public.workspace_members wm
                        WHERE wm.workspace_id = c.workspace_id AND wm.user_id = auth.uid()
                          AND 'chat.view' = ANY (wm.perms)))
       AND c.deleted_at IS NULL
       AND ((c.kind = 'channel' AND NOT c.is_private)
            OR EXISTS (SELECT 1 FROM public.chat_members m
                        WHERE m.channel_id = c.id AND m.user_id = auth.uid() AND m.left_at IS NULL))
       AND (NOT c.anw_room
            OR EXISTS (SELECT 1 FROM public.workspace_features f
                        WHERE f.workspace_id = c.workspace_id AND f.feature = 'anw')))
$function$;

CREATE OR REPLACE FUNCTION public.chat__readable_channel_ids(p_workspace_id uuid, p_user uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT c.id
    FROM public.chat_channels c
   WHERE c.workspace_id = p_workspace_id
     AND c.deleted_at IS NULL
     AND public.chat__reads_workspace(p_workspace_id, p_user)
     AND ((c.kind = 'channel' AND NOT c.is_private)
          OR EXISTS (SELECT 1 FROM public.chat_members m
                      WHERE m.channel_id = c.id AND m.user_id = p_user AND m.left_at IS NULL))
     AND (NOT c.anw_room
          OR EXISTS (SELECT 1 FROM public.workspace_features f
                      WHERE f.workspace_id = c.workspace_id AND f.feature = 'anw'))
$function$;

-- The D.I. channel stays what enabling made: public, named, live, marked. A
-- manager (the owner too) can't rename, archive, delete or close it, through
-- any op (chat_op_update_channel, _archive_channel, _delete_channel,
-- _make_private) or a direct write; its topic and people work as anywhere.
-- Taking back an archive or delete made before this guard stays allowed.
CREATE OR REPLACE FUNCTION public.anw__room_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF NOT NEW.anw_room THEN
    RAISE EXCEPTION 'The D.I. channel stays the D.I. channel.' USING ERRCODE = '22023';
  END IF;
  IF NEW.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'The D.I. channel can''t be deleted.' USING ERRCODE = '22023';
  END IF;
  IF NEW.archived_at IS NOT NULL AND NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
    RAISE EXCEPTION 'The D.I. channel can''t be archived.' USING ERRCODE = '22023';
  END IF;
  IF NEW.name IS DISTINCT FROM OLD.name THEN
    RAISE EXCEPTION 'The D.I. channel can''t be renamed.' USING ERRCODE = '22023';
  END IF;
  IF NEW.is_private AND NOT OLD.is_private THEN
    RAISE EXCEPTION 'The D.I. channel stays public.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__room_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS anw_room_guard ON public.chat_channels;
CREATE TRIGGER anw_room_guard BEFORE UPDATE OF name, archived_at, deleted_at, is_private, anw_room
  ON public.chat_channels FOR EACH ROW WHEN (OLD.anw_room)
  EXECUTE FUNCTION public.anw__room_guard();

-- ── The enable hook ─────────────────────────────────────────────────────────

-- anw__enable_workspace(ws): the D.I. channel exists and every member who has
-- no row in it joins it (someone who left stays out). Returns the channel.
CREATE OR REPLACE FUNCTION public.anw__enable_workspace(p_workspace_id uuid)
  RETURNS public.chat_channels
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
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
      v_name := CASE WHEN i = 1 THEN 'D.I.' ELSE 'D.I. ' || i END;
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.chat_channels c
                             WHERE c.workspace_id = p_workspace_id AND c.kind = 'channel'
                               AND lower(c.name) = lower(v_name) AND c.deleted_at IS NULL);
      INSERT INTO public.chat_channels (workspace_id, kind, name, topic, created_by, anw_room)
      VALUES (p_workspace_id, 'channel', v_name, 'Where D.I.s work things out', v_owner, true)
      RETURNING * INTO v_room;
      EXIT;
    END LOOP;
    PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
    IF v_room.id IS NULL THEN
      RAISE EXCEPTION 'The D.I. channel couldn''t be made.' USING ERRCODE = '23505';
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
$$;
REVOKE ALL ON FUNCTION public.anw__enable_workspace(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__enable_workspace(uuid) TO service_role;

-- New members of a workspace join its D.I. channel (as chat__join_general).
CREATE OR REPLACE FUNCTION public.anw__join_room()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.chat_members (channel_id, user_id, workspace_id)
  SELECT c.id, NEW.user_id, NEW.workspace_id
    FROM public.chat_channels c
   WHERE c.workspace_id = NEW.workspace_id AND c.anw_room
     AND c.deleted_at IS NULL AND c.archived_at IS NULL
  ON CONFLICT (channel_id, user_id) DO NOTHING;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__join_room() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__join_room() TO service_role;
DROP TRIGGER IF EXISTS anw_join_room ON public.workspace_members;
CREATE TRIGGER anw_join_room AFTER INSERT ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION public.anw__join_room();

-- ── The D.I. channel is outside the Chat mandate ───────────────────────────
-- anw__key_mandate_cap from ANW-4's body (20261201010000), plus: while
-- chat_op_agent_post posts an active D.I.'s message in the D.I. channel (the
-- transaction-local mark 'anw.room_post' names that D.I.), Chat isn't capped.
-- Everywhere else the mandate applies; the key's scope and its person's Chat
-- access still cap the post (module_api_key_scope).
CREATE OR REPLACE FUNCTION public.anw__key_mandate_cap(p_di_id uuid, p_workspace_id uuid, p_scope_key text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_state   text;
  v_mandate jsonb;
  v_level   text;
BEGIN
  IF p_di_id IS NULL THEN
    RETURN 'edit';
  END IF;
  SELECT d.state, d.mandate INTO v_state, v_mandate
    FROM public.delegated_identities d WHERE d.id = p_di_id;
  IF v_state IS DISTINCT FROM 'active' THEN
    RETURN 'none';
  END IF;
  IF NOT public.anw__workspace_enabled(p_workspace_id) THEN
    RETURN 'edit';
  END IF;
  IF p_scope_key = 'chat' AND current_setting('anw.room_post', true) = p_di_id::text THEN
    RETURN 'edit';
  END IF;
  v_level := CASE p_scope_key
    WHEN 'email' THEN 'watch'
    WHEN 'links' THEN (
      SELECT CASE min(CASE e.value WHEN 'act' THEN 2 WHEN 'pencil' THEN 1 ELSE 0 END)
               WHEN 2 THEN 'act' WHEN 1 THEN 'pencil' ELSE 'watch' END
        FROM jsonb_each_text(v_mandate) e)
    ELSE v_mandate ->> p_scope_key
  END;
  RETURN CASE v_level WHEN 'act' THEN 'edit' ELSE 'view' END;
END;
$function$;
REVOKE ALL ON FUNCTION public.anw__key_mandate_cap(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__key_mandate_cap(uuid, uuid, text) TO service_role;

-- ── chat_op_agent_post(…, p_act, p_topic_type, p_topic_id, p_addressed_di) ──

DROP FUNCTION IF EXISTS public.chat_op_agent_post(uuid, uuid, text, uuid);
DROP FUNCTION IF EXISTS public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid);
CREATE FUNCTION public.chat_op_agent_post(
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
  -- One answer for a direct message, a private channel the key doesn't read,
  -- a deleted one and one that isn't there.
  IF v_channel.id IS NULL
     OR NOT public.chat__key_reads_channel(v_channel.id, v_actor.creator, v_actor.private_ok) THEN
    RAISE EXCEPTION 'Apps can only post in channels their key can read.' USING ERRCODE = 'P0002';
  END IF;
  IF v_channel.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'This channel is archived.' USING ERRCODE = '42501';
  END IF;
  -- Capped by its creator: their role, their removal, an announcement channel.
  IF NOT public.chat_has_cap(v_channel.workspace_id, v_actor.creator, 'post') THEN
    RAISE EXCEPTION 'Your role can''t post in chat.' USING ERRCODE = '42501';
  END IF;
  IF public.chat__was_removed(v_channel.id, v_actor.creator) THEN
    RAISE EXCEPTION 'You were removed from this conversation.' USING ERRCODE = '42501';
  END IF;
  IF v_channel.managers_only AND NOT public.chat__is_manager(v_channel, v_actor.creator) THEN
    RAISE EXCEPTION 'Only managers can post in this channel.' USING ERRCODE = '42501';
  END IF;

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
GRANT EXECUTE ON FUNCTION public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid) TO service_role;

-- ── Quiet channel: chat__fan_out ────────────────────────────────────────────

-- From 20261017123000's body; one rule added (marked ANW-7).
CREATE OR REPLACE FUNCTION public.chat__fan_out(
  p_msg public.chat_messages,
  p_channel public.chat_channels,
  p_actor uuid,
  p_before public.chat_messages DEFAULT NULL::public.chat_messages)
  RETURNS void
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
DECLARE
  v_edit boolean := p_before.id IS NOT NULL;
  v_people uuid[] := coalesce(p_msg.mentioned_user_ids, '{}'::uuid[]);
  v_teams uuid[] := coalesce(p_msg.mentioned_team_ids, '{}'::uuid[]);
  v_everyone boolean := coalesce(p_msg.mentions_everyone, false);
  -- CV-21: a post the key is making now is new to its creator too, so nobody
  -- is skipped (an edit its creator makes in the app is theirs, as usual).
  v_skip uuid := CASE WHEN p_msg.api_key_id IS NOT NULL
                           AND public.module_api_key_id() IS NOT DISTINCT FROM p_msg.api_key_id
                      THEN NULL ELSE p_actor END;
  -- The key's creator, while their key posts: its replies are new to them,
  -- never a reply addressed to them.
  v_key_self uuid := CASE WHEN v_skip IS NULL AND p_msg.api_key_id IS NOT NULL THEN p_actor END;
  v_reason text;
  v_users uuid[];
  v_bell uuid[];
  v_activity uuid;
BEGIN
  IF p_msg.id IS NULL OR p_msg.kind <> 'message' OR p_msg.deleted_at IS NOT NULL
     OR p_channel.id IS DISTINCT FROM p_msg.channel_id THEN
    RETURN;
  END IF;
  IF v_edit THEN
    v_people := ARRAY(SELECT u FROM unnest(v_people) u
                       WHERE u <> ALL (coalesce(p_before.mentioned_user_ids, '{}'::uuid[])));
    v_teams := ARRAY(SELECT t FROM unnest(v_teams) t
                      WHERE t <> ALL (coalesce(p_before.mentioned_team_ids, '{}'::uuid[])));
    v_everyone := v_everyone AND NOT coalesce(p_before.mentions_everyone, false);
    IF cardinality(v_people) = 0 AND cardinality(v_teams) = 0 AND NOT v_everyone THEN
      RETURN;
    END IF;
  END IF;

  FOR v_reason, v_users, v_bell IN
  WITH mem AS (
    SELECT m.user_id, m.notify_level
      FROM public.chat_members m
     WHERE m.channel_id = p_channel.id AND m.left_at IS NULL
  ), team_people AS (
    SELECT DISTINCT tm.user_id
      FROM public.team_members tm
      JOIN public.teams t ON t.id = tm.team_id AND t.deleted_at IS NULL
     WHERE tm.team_id = ANY (v_teams) AND tm.deleted_at IS NULL
       AND tm.workspace_id = p_channel.workspace_id
       AND NOT public.chat__team_muted(tm.user_id)
  ), chain AS (
    -- A reply reaches its chain's people: the root's author, everyone who
    -- replied, everyone named in it, and the author of what it quotes, minus
    -- whoever stopped following. A post made through a key brings its creator
    -- in only while that key's notification switch is on (CV-21).
    SELECT DISTINCT x.u
      FROM (
        SELECT CASE WHEN public.chat__key_replies_on(rt.author_id, rt.api_key_id) THEN rt.author_id END AS a,
               rt.mentioned_user_ids AS named
          FROM public.chat_messages rt WHERE rt.id = p_msg.parent_id
        UNION ALL
        SELECT CASE WHEN public.chat__key_replies_on(y.author_id, y.api_key_id) THEN y.author_id END,
               y.mentioned_user_ids
          FROM public.chat_messages y
         WHERE y.parent_id = p_msg.parent_id AND y.id <> p_msg.id
           AND y.kind = 'message' AND y.deleted_at IS NULL
        UNION ALL
        SELECT CASE WHEN public.chat__key_replies_on(q.author_id, q.api_key_id) THEN q.author_id END,
               '{}'::uuid[]
          FROM public.chat_messages q WHERE q.id = p_msg.reply_to_id
      ) s
      CROSS JOIN LATERAL unnest(array[s.a] || coalesce(s.named, '{}'::uuid[])) AS x(u)
     WHERE NOT v_edit AND p_msg.parent_id IS NOT NULL AND x.u IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.chat_chain_mutes cm
                        WHERE cm.user_id = x.u AND cm.root_id = p_msg.parent_id)
  ), cand AS (
    SELECT u FROM unnest(v_people) u
    UNION
    SELECT user_id FROM team_people
    UNION
    SELECT u FROM chain
    UNION
    -- Members reached without being named: only when a rule can reach them.
    SELECT mem.user_id FROM mem
     WHERE v_everyone
        OR (NOT v_edit AND (p_channel.kind = 'dm' OR mem.notify_level = 'all'
                            OR (p_channel.managers_only AND p_msg.parent_id IS NULL)))
  ), decided AS (
    SELECT c.u,
           CASE
             WHEN p_channel.kind = 'dm' THEN
               CASE WHEN NOT v_edit AND mem.user_id IS NOT NULL AND mem.notify_level <> 'none' THEN 'dm'
                    WHEN mem.notify_level = 'none' AND c.u = ANY (v_people) THEN 'mention' END
             WHEN c.u = ANY (v_people) THEN 'mention'
             -- ANW-7: the D.I. channel is quiet on the default level: a mention of
             -- me only (questions and approvals mention whom they ask).
             WHEN p_channel.anw_room AND coalesce(mem.notify_level, 'mentions') <> 'all' THEN NULL
             WHEN tp.user_id IS NOT NULL THEN 'team_mention'
             WHEN mem.notify_level = 'none' THEN NULL
             WHEN v_everyone AND mem.user_id IS NOT NULL THEN 'everyone'
             WHEN v_edit THEN NULL
             WHEN p_channel.managers_only AND p_msg.parent_id IS NULL AND mem.user_id IS NOT NULL THEN 'announcement'
             WHEN ch.u IS NOT NULL AND c.u = v_key_self THEN
               CASE WHEN mem.notify_level = 'all' THEN 'every_message' END
             WHEN ch.u IS NOT NULL THEN 'reply'
             WHEN mem.notify_level = 'all' THEN 'every_message'
           END AS reason,
           (p_channel.kind <> 'dm' AND coalesce(mem.notify_level, 'mentions') <> 'none') AS bell_ok
      FROM cand c
      LEFT JOIN mem ON mem.user_id = c.u
      LEFT JOIN team_people tp ON tp.user_id = c.u
      LEFT JOIN chain ch ON ch.u = c.u
     WHERE c.u IS NOT NULL AND c.u IS DISTINCT FROM v_skip
       AND public.chat__can_read_channel_as(p_channel.id, c.u)
  )
  -- Per reason: who, and who of them gets the bell row.
  SELECT d.reason,
         array_agg(d.u),
         coalesce(array_agg(d.u) FILTER (
           WHERE d.bell_ok AND d.reason IN ('mention', 'team_mention', 'everyone', 'announcement', 'reply')),
           '{}'::uuid[])
    FROM decided d
   WHERE d.reason IS NOT NULL
     -- Once per message: a send never twice; an edit not to anyone named,
     -- or written to, before.
     AND NOT EXISTS (SELECT 1 FROM public.chat_catchup k
                      WHERE k.user_id = d.u AND k.message_id = p_msg.id
                        AND (NOT v_edit OR k.reason IN ('dm', 'mention', 'team_mention', 'everyone')))
   GROUP BY d.reason
  LOOP
    v_activity := public.chat__activity(p_channel, p_msg, p_actor,
      CASE v_reason WHEN 'reply' THEN 'chat.reply' WHEN 'announcement' THEN 'chat.announcement'
                    ELSE 'chat.mention' END,
      CASE v_reason WHEN 'mention' THEN 'person' WHEN 'team_mention' THEN 'team'
                    WHEN 'everyone' THEN 'everyone' END,
      v_bell,
      CASE WHEN v_reason = 'team_mention' THEN v_teams END);

    IF v_reason = 'reply' THEN
      -- One item per chain: it moves to the newest reply, and the bell keeps
      -- one row per chain (the twin it had is dismissed). An item already on
      -- a newer reply (a send that committed first) stays where it is.
      INSERT INTO public.notification_state (workspace_id, user_id, activity_id, dismissed_at)
      SELECT DISTINCT k.workspace_id, k.user_id, k.activity_id, now()
        FROM public.chat_catchup k
        JOIN public.chat_messages cur ON cur.id = k.message_id
       WHERE k.user_id = ANY (v_users) AND k.reason = 'reply' AND k.chain_root_id = p_msg.parent_id
         AND k.done_at IS NULL AND k.activity_id IS NOT NULL
         AND (cur.created_at, cur.id) < (p_msg.created_at, p_msg.id)
      ON CONFLICT (user_id, activity_id) DO UPDATE
        SET dismissed_at = coalesce(public.notification_state.dismissed_at, EXCLUDED.dismissed_at);
      INSERT INTO public.chat_catchup AS k
        (workspace_id, user_id, channel_id, message_id, chain_root_id, reason, actor_id, activity_id)
      SELECT p_channel.workspace_id, u, p_channel.id, p_msg.id, p_msg.parent_id, 'reply', p_actor,
             CASE WHEN u = ANY (v_bell) THEN v_activity END
        FROM unnest(v_users) u
      ON CONFLICT (user_id, chain_root_id) WHERE reason = 'reply' AND done_at IS NULL
      DO UPDATE SET message_id = EXCLUDED.message_id,
                    actor_id = EXCLUDED.actor_id,
                    activity_id = EXCLUDED.activity_id
       WHERE NOT EXISTS (SELECT 1 FROM public.chat_messages cur
                          WHERE cur.id = k.message_id
                            AND (cur.created_at, cur.id) > (p_msg.created_at, p_msg.id));
      -- Whoever's item stayed on a newer reply doesn't see this one's row either.
      IF v_activity IS NOT NULL THEN
        INSERT INTO public.notification_state (workspace_id, user_id, activity_id, dismissed_at)
        SELECT p_channel.workspace_id, u, v_activity, now()
          FROM unnest(v_bell) u
         WHERE NOT EXISTS (SELECT 1 FROM public.chat_catchup x
                            WHERE x.user_id = u AND x.activity_id = v_activity)
        ON CONFLICT (user_id, activity_id) DO NOTHING;
      END IF;
    ELSIF v_reason = 'every_message' THEN
      -- One line per conversation (CH73), pointing at its newest message.
      INSERT INTO public.chat_catchup AS k
        (workspace_id, user_id, channel_id, message_id, reason, actor_id)
      SELECT p_channel.workspace_id, u, p_channel.id, p_msg.id, 'every_message', p_actor
        FROM unnest(v_users) u
      ON CONFLICT (user_id, channel_id) WHERE reason = 'every_message' AND done_at IS NULL
      DO UPDATE SET message_id = EXCLUDED.message_id,
                    actor_id = EXCLUDED.actor_id
       WHERE NOT EXISTS (SELECT 1 FROM public.chat_messages cur
                          WHERE cur.id = k.message_id
                            AND (cur.created_at, cur.id) > (p_msg.created_at, p_msg.id));
    ELSE
      INSERT INTO public.chat_catchup
        (workspace_id, user_id, channel_id, message_id, chain_root_id, reason, actor_id, activity_id)
      SELECT p_channel.workspace_id, u, p_channel.id, p_msg.id, p_msg.parent_id, v_reason, p_actor,
             CASE WHEN u = ANY (v_bell) THEN v_activity END
        FROM unnest(v_users) u
      ON CONFLICT (user_id, message_id, reason) WHERE message_id IS NOT NULL DO NOTHING;
    END IF;
    -- Their devices (CV-6a), through the gate.
    PERFORM public.chat__notify_devices(p_channel, p_msg, p_actor, v_reason, v_users);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.chat__fan_out(public.chat_messages, public.chat_channels, uuid, public.chat_messages) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat__fan_out(public.chat_messages, public.chat_channels, uuid, public.chat_messages) TO service_role;

-- ── The audience read ───────────────────────────────────────────────────────

-- Is p_person directly connected to the item: assigned (a task), a member of
-- its project (the project's owner or lead, or shared with them by name), the
-- note's author, the event's owner or an attendee by email.
CREATE OR REPLACE FUNCTION public.anw__connected(p_workspace_id uuid, p_person uuid, p_type text, p_id uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT CASE p_type
    WHEN 'task' THEN EXISTS (
      SELECT 1 FROM public.tasks t
       WHERE t.id = p_id AND t.workspace_id = p_workspace_id
         AND (t.assignee_id = p_person
              OR EXISTS (SELECT 1 FROM public.buckets b
                          WHERE b.id = t.bucket_id AND (b.owner_id = p_person OR b.lead_id = p_person))
              OR EXISTS (SELECT 1 FROM public.resource_grants g
                          WHERE g.resource_type = 'bucket' AND g.resource_id = t.bucket_id
                            AND g.subject_type = 'member' AND g.subject_id = p_person)))
    WHEN 'bucket' THEN EXISTS (
      SELECT 1 FROM public.buckets b
       WHERE b.id = p_id AND b.workspace_id = p_workspace_id
         AND (b.owner_id = p_person OR b.lead_id = p_person
              OR EXISTS (SELECT 1 FROM public.resource_grants g
                          WHERE g.resource_type = 'bucket' AND g.resource_id = b.id
                            AND g.subject_type = 'member' AND g.subject_id = p_person)))
    WHEN 'note' THEN EXISTS (
      SELECT 1 FROM public.notes n
       WHERE n.id = p_id AND n.workspace_id = p_workspace_id AND n.created_by = p_person)
    WHEN 'event' THEN EXISTS (
      SELECT 1 FROM public.calendar_events e
       WHERE e.id = p_id AND e.workspace_id = p_workspace_id
         AND (e.owner_id = p_person
              OR EXISTS (SELECT 1 FROM auth.users u, jsonb_array_elements(
                                         CASE WHEN jsonb_typeof(e.attendees) = 'array' THEN e.attendees ELSE '[]'::jsonb END) a
                          WHERE u.id = p_person AND lower(a ->> 'email') = lower(u.email))))
    ELSE false
  END
$$;
REVOKE ALL ON FUNCTION public.anw__connected(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__connected(uuid, uuid, text, uuid) TO service_role;

-- anw_threads_for_me(ws): the open D.I. threads (not wrapped, not deleted)
-- about items the caller's person is connected to and can see. The person is
-- perm_actor_id(): the signed-in member, or a key's creator (its D.I.'s person).
DROP FUNCTION IF EXISTS public.anw_threads_for_me(uuid);
CREATE FUNCTION public.anw_threads_for_me(p_workspace_id uuid)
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
  v_my_di uuid;
BEGIN
  -- Membership first: a non-member learns nothing, not even the switch.
  IF v_me IS NULL OR NOT (
       EXISTS (SELECT 1 FROM public.workspace_members wm WHERE wm.workspace_id = p_workspace_id AND wm.user_id = v_me)
       OR EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id AND w.owner_id = v_me)) THEN
    RAISE EXCEPTION 'Not a member of this workspace.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(p_workspace_id);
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
  SELECT rt.id, rt.di_act, rt.topic_type, rt.topic_id,
         coalesce(en.label, CASE WHEN rt.topic_type = 'task' THEN (SELECT t.title FROM public.tasks t WHERE t.id = rt.topic_id) END),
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
