-- Chat CF-7: previews of outside links (chat final pass, call 13).
--
-- A message's first outside link shows one card under it (title, site,
-- image; richer for Figma, Loom, YouTube, GitHub and Google Docs). The page is
-- read by the Edge Function `chat-link-preview`, never by the browser; this
-- file holds what the function and the app need:
--
--   1. chat_messages.link_preview_hidden_at: the sender removed the preview.
--      Stored on the message, so it follows the message's read rule and
--      reaches every reader over Realtime (zz_stamp_updated_at restamps it).
--   2. user_preferences.link_previews: "Show link previews for my messages"
--      (on by default). Off: the sender's direct messages show no previews,
--      the earlier ones included (checked when a preview is served).
--   3. user_chat_prefs / user_op_set_chat_prefs / the prefs guard learn it
--      (cut from the live bodies of 20261017107000 / 20261017108000).
--   4. chat_op_remove_link_preview(message): the author only.
--   5. chat_link_preview__targets(user, messages): what the function may
--      preview for a person: the readable messages' bodies and whether each
--      may show a preview. Service only.
--   6. chat_link_previews: the cache, one row per page (keyed by a hash of
--      the normalized URL), shared by every workspace. Service only.
--   7. chat_link_preview_fetches + chat_link_preview__rate_check(user, workspace): a
--      person's page fetches (cache misses only), capped. Service only.
--   8. Storage bucket chat-link-previews (private): the cached images, served
--      through short-lived signed URLs, so a reader's browser never asks the
--      page's own server.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ── 1. The sender's removal, on the message ────────────────────────────────
-- Nullable, no default: a metadata-only change on a big table.
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS link_preview_hidden_at timestamptz;
COMMENT ON COLUMN public.chat_messages.link_preview_hidden_at IS
  'CF-7: when the author removed the link preview (null = shown). Written only by chat_op_remove_link_preview.';

-- ── 2. The personal switch ─────────────────────────────────────────────────
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS link_previews boolean NOT NULL DEFAULT true;

-- ── 3. Prefs read, write and guard ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.user_preferences__chat_prefs_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.reaction_row := NULL;
    NEW.show_online := true;
    NEW.show_focus_task := false;
    NEW.notice_show_text := true;
    NEW.email_when_away := true;
    NEW.link_previews := true;
  ELSE
    NEW.reaction_row := OLD.reaction_row;
    NEW.show_online := OLD.show_online;
    NEW.show_focus_task := OLD.show_focus_task;
    NEW.notice_show_text := OLD.notice_show_text;
    NEW.email_when_away := OLD.email_when_away;
    NEW.link_previews := OLD.link_previews;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.user_chat_prefs()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'reaction_row', to_jsonb(up.reaction_row),
    'show_online', coalesce(up.show_online, true),
    'show_focus_task', coalesce(up.show_focus_task, false),
    'notice_show_text', coalesce(up.notice_show_text, true),
    'email_when_away', coalesce(up.email_when_away, true),
    'link_previews', coalesce(up.link_previews, true))
    FROM (SELECT auth.uid() AS uid) me
    LEFT JOIN public.user_preferences up ON up.user_id = me.uid
   WHERE me.uid IS NOT NULL
$function$;

CREATE OR REPLACE FUNCTION public.user_op_set_chat_prefs(p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_key text;
  v_row text[];
  v_item text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'Send the settings to change.' USING ERRCODE = '22023';
  END IF;
  FOR v_key IN SELECT jsonb_object_keys(p_patch) LOOP
    IF v_key NOT IN ('reaction_row', 'show_online', 'show_focus_task', 'notice_show_text', 'email_when_away',
                     'link_previews') THEN
      RAISE EXCEPTION 'Unknown setting: %', v_key USING ERRCODE = '22023';
    END IF;
    IF v_key <> 'reaction_row' AND jsonb_typeof(p_patch -> v_key) <> 'boolean' THEN
      RAISE EXCEPTION '% is on or off.', v_key USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- Your quick reactions: null is Moduo's six; at most six, each once. A key
  -- is a reaction key (public.reactions__key_ok, shared with chat and comments).
  IF p_patch ? 'reaction_row' AND jsonb_typeof(p_patch -> 'reaction_row') <> 'null' THEN
    IF jsonb_typeof(p_patch -> 'reaction_row') <> 'array'
       OR jsonb_array_length(p_patch -> 'reaction_row') > 6 THEN
      RAISE EXCEPTION 'Pick up to six reactions.' USING ERRCODE = '22023';
    END IF;
    v_row := '{}'::text[];
    FOR v_item IN SELECT e FROM jsonb_array_elements(p_patch -> 'reaction_row') AS x(e) LOOP
      IF jsonb_typeof(v_item::jsonb) <> 'string' THEN
        RAISE EXCEPTION 'A reaction is an emoji.' USING ERRCODE = '22023';
      END IF;
      v_item := public.reactions__key_canonical(v_item::jsonb #>> '{}');
      IF NOT public.reactions__key_ok(v_item) THEN
        RAISE EXCEPTION 'A reaction is an emoji.' USING ERRCODE = '22023';
      END IF;
      IF v_item = ANY (v_row) THEN
        RAISE EXCEPTION 'Each reaction once.' USING ERRCODE = '22023';
      END IF;
      v_row := v_row || v_item;
    END LOOP;
  END IF;

  INSERT INTO public.user_preferences (user_id) VALUES (v_user)
  ON CONFLICT (user_id) DO NOTHING;
  UPDATE public.user_preferences p SET
    reaction_row = CASE WHEN p_patch ? 'reaction_row' THEN v_row ELSE p.reaction_row END,
    show_online = coalesce((p_patch ->> 'show_online')::boolean, p.show_online),
    show_focus_task = coalesce((p_patch ->> 'show_focus_task')::boolean, p.show_focus_task),
    notice_show_text = coalesce((p_patch ->> 'notice_show_text')::boolean, p.notice_show_text),
    email_when_away = coalesce((p_patch ->> 'email_when_away')::boolean, p.email_when_away),
    link_previews = coalesce((p_patch ->> 'link_previews')::boolean, p.link_previews)
  WHERE p.user_id = v_user;
  RETURN public.user_chat_prefs();
END;
$function$;

-- ── 4. Remove a preview (the author) ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.chat_op_remove_link_preview(p_message_id uuid)
 RETURNS public.chat_messages
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_msg public.chat_messages;
  v_channel public.chat_channels;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_msg FROM public.chat_messages WHERE id = p_message_id FOR UPDATE;
  IF v_msg.id IS NULL OR v_msg.deleted_at IS NOT NULL
     OR NOT public.chat__can_read_channel_as(v_msg.channel_id, v_me) THEN
    RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
  END IF;
  IF v_msg.author_id IS DISTINCT FROM v_me OR v_msg.kind <> 'message' THEN
    RAISE EXCEPTION 'Only the sender can remove a preview.' USING ERRCODE = '42501';
  END IF;
  v_channel := public.chat_op__channel(v_msg.channel_id);
  IF v_channel.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'This channel is archived.' USING ERRCODE = '42501';
  END IF;
  IF v_msg.link_preview_hidden_at IS NOT NULL THEN
    RETURN v_msg;
  END IF;
  -- Not an edit: edited_at stays; zz_stamp_updated_at restamps updated_at,
  -- which carries the removal to every reader.
  UPDATE public.chat_messages SET link_preview_hidden_at = now()
   WHERE id = p_message_id
  RETURNING * INTO v_msg;
  RETURN v_msg;
END;
$function$;

-- ── 5. What a person may preview ───────────────────────────────────────────
-- For each message the person can read (by its conversation, checked once
-- per conversation): its body and whether a preview may show. Not shown: a
-- deleted message, an event, a removed preview, and a direct message whose
-- author turned previews off. Unreadable or unknown ids are left out.
DROP FUNCTION IF EXISTS public.chat_link_preview__targets(uuid, uuid[]);
CREATE FUNCTION public.chat_link_preview__targets(p_user uuid, p_message_ids uuid[])
 RETURNS TABLE (o_id uuid, o_workspace_id uuid, o_body text, o_show boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_user IS NULL OR p_message_ids IS NULL OR cardinality(p_message_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_message_ids) > 50 THEN
    RAISE EXCEPTION 'Ask about up to 50 messages at once.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH msgs AS MATERIALIZED (
    SELECT m.id, m.workspace_id, m.channel_id, m.author_id, m.body, m.kind, m.deleted_at, m.link_preview_hidden_at
      FROM public.chat_messages m
     WHERE m.id = ANY (p_message_ids)
  ), readable AS MATERIALIZED (
    SELECT c.id, c.kind
      FROM public.chat_channels c
     WHERE c.id IN (SELECT DISTINCT msgs.channel_id FROM msgs)
       AND public.chat__can_read_channel_as(c.id, p_user)
  )
  SELECT msgs.id, msgs.workspace_id, msgs.body,
         (msgs.kind = 'message' AND msgs.deleted_at IS NULL AND msgs.link_preview_hidden_at IS NULL
          AND NOT (readable.kind = 'dm' AND coalesce((
                SELECT up.link_previews FROM public.user_preferences up WHERE up.user_id = msgs.author_id
              ), true) = false))
    FROM msgs
    JOIN readable ON readable.id = msgs.channel_id;
END;
$function$;

-- ── 6. The cache ───────────────────────────────────────────────────────────
-- One row per page, for every workspace: the key is a SHA-256 of the
-- normalized URL, so the table never lists the links people post. A failed
-- read is cached too (ok = false), for less time.
CREATE TABLE IF NOT EXISTS public.chat_link_previews (
  url_hash text PRIMARY KEY CHECK (url_hash ~ '^[0-9a-f]{64}$'),
  ok boolean NOT NULL,
  preview jsonb CHECK (preview IS NULL OR (jsonb_typeof(preview) = 'object' AND pg_column_size(preview) <= 16384)),
  image_path text CHECK (image_path IS NULL OR image_path ~ '^[0-9a-f]{64}$'),
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_link_previews_expires_idx ON public.chat_link_previews (expires_at);
ALTER TABLE public.chat_link_previews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.chat_link_previews FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.chat_link_previews TO service_role;

-- ── 7. The fetch cap ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.chat_link_preview_fetches (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_link_preview_fetches_user_idx
  ON public.chat_link_preview_fetches (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS chat_link_preview_fetches_workspace_idx
  ON public.chat_link_preview_fetches (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS chat_link_preview_fetches_created_idx
  ON public.chat_link_preview_fetches (created_at);
ALTER TABLE public.chat_link_preview_fetches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.chat_link_preview_fetches FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.chat_link_preview_fetches TO service_role;
REVOKE ALL ON SEQUENCE public.chat_link_preview_fetches_id_seq FROM PUBLIC, anon, authenticated;

-- 'ok' (the read is recorded), 'rate_limited' (this person: 30 page reads a
-- minute, 300 an hour) or 'workspace_busy' (the workspace the link was posted
-- in: 300 an hour). Cache hits never count; a refused read isn't recorded.
-- Rows older than a day go.
CREATE OR REPLACE FUNCTION public.chat_link_preview__rate_check(p_user uuid, p_workspace uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_minute int;
  v_hour int;
  v_workspace int;
BEGIN
  IF p_user IS NULL OR p_workspace IS NULL THEN
    RAISE EXCEPTION 'invalid_caller' USING ERRCODE = '22023';
  END IF;
  -- Person first, then workspace, always: two calls can't deadlock.
  PERFORM pg_advisory_xact_lock(hashtext('chat_link_preview__rate_check:' || p_user::text));
  PERFORM pg_advisory_xact_lock(hashtext('chat_link_preview__rate_check:ws:' || p_workspace::text));
  SELECT count(*) FILTER (WHERE f.created_at > now() - interval '1 minute'), count(*)
    INTO v_minute, v_hour
    FROM public.chat_link_preview_fetches f
   WHERE f.user_id = p_user AND f.created_at > now() - interval '1 hour';
  IF v_minute >= 30 OR v_hour >= 300 THEN
    RETURN 'rate_limited';
  END IF;
  SELECT count(*) INTO v_workspace
    FROM public.chat_link_preview_fetches f
   WHERE f.workspace_id = p_workspace AND f.created_at > now() - interval '1 hour';
  IF v_workspace >= 300 THEN
    RETURN 'workspace_busy';
  END IF;
  INSERT INTO public.chat_link_preview_fetches (user_id, workspace_id) VALUES (p_user, p_workspace);
  DELETE FROM public.chat_link_preview_fetches WHERE created_at < now() - interval '1 day';
  RETURN 'ok';
END;
$function$;

-- ── 8. The image bucket ────────────────────────────────────────────────────
-- Private, written and signed only by the function (service role): no
-- storage.objects policy, so no client reads or writes it directly.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types, type)
VALUES ('chat-link-previews', 'chat-link-previews', false, 3145728,
        ARRAY['image/png', 'image/jpeg', 'image/gif', 'image/webp'], 'STANDARD')
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ── Grants ─────────────────────────────────────────────────────────────────
DO $do$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['chat_link_preview__targets(uuid, uuid[])', 'chat_link_preview__rate_check(uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['chat_op_remove_link_preview(uuid)', 'user_chat_prefs()', 'user_op_set_chat_prefs(jsonb)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', fn);
  END LOOP;
END
$do$;

COMMIT;
