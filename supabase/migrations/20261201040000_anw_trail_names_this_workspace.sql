-- The trail names only this workspace's key or D.I. (cross-workspace leak fix).
--
-- 20261013268000_agents_privacy_fix.sql made module_activity_log name a key only when the key
-- belongs to the workspace the row is written into ("a key of another workspace is never
-- named in this one's trail", supabase/tests/agents_privacy.test.sql). ANW-3's
-- 20261130210000_anw_binding_attribution.sql redefined the function from the body before that
-- fix, so a key of another workspace again wrote its name and its person's name into this
-- workspace's trail, and its new D.I. branch named a D.I. of another workspace the same way.
-- This puts the workspace check back on the key and adds it to the D.I., in module_activity_log
-- and in the two places that mirror its attribution: chat__activity and anw__stamp_di (the
-- validator's review; neither is reachable today, since a key's D.I. is pinned to the key's
-- workspace, but each names only a D.I. of the row's own workspace from here on).
--
-- Re-runnable (CREATE OR REPLACE). Reaches prod only through a release's `supabase` job, after a
-- founder approves the supabase-production environment (SF-2).

-- These bodies are ANW-3's with the workspace checks added: refuse unless ANW-3's versions are what
-- is live (a release applies the files in order; this stops a hand-applied file going in alone).
DO $guard$
BEGIN
  IF position('anw__di_actor' IN (SELECT prosrc FROM pg_proc
       WHERE oid = 'public.module_activity_log(uuid, text, text, uuid, text, jsonb)'::regprocedure)) = 0
     OR position('anw__di_actor' IN (SELECT prosrc FROM pg_proc
       WHERE oid = 'public.chat__activity(public.chat_channels, public.chat_messages, uuid, text, text, uuid[], uuid[])'::regprocedure)) = 0
     OR to_regprocedure('public.anw__stamp_di()') IS NULL THEN
    RAISE EXCEPTION 'ANW-3 (20261130210000_anw_binding_attribution.sql) is not applied; apply it first.';
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.module_activity_log(
  p_workspace_id uuid, p_module text, p_entity_type text, p_entity_id uuid, p_op text, p_payload jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key uuid;
  v_label text;
  v_person text;
  v_di record;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    INSERT INTO public.module_activity
      (workspace_id, module, entity_type, entity_id, op,
       actor_type, actor_id, actor_label, payload)
    VALUES (
      p_workspace_id, p_module, p_entity_type, p_entity_id, p_op,
      'user', auth.uid(),
      (SELECT p.display_name FROM public.profiles p WHERE p.id = auth.uid()),
      coalesce(p_payload, '{}'::jsonb)
    );
    RETURN;
  END IF;
  v_key := public.module_api_key_id();
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'No actor context for activity attribution.';
  END IF;
  -- ANW-3: a key bound to a D.I. writes as "D.I. <first name>".
  SELECT * INTO v_di FROM public.anw__di_actor();
  -- Only a D.I. of this workspace is named; a key bound elsewhere falls through and, as a key
  -- of another workspace, is named nowhere either.
  IF v_di.o_di_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.delegated_identities d
        WHERE d.id = v_di.o_di_id AND d.workspace_id = p_workspace_id) THEN
    INSERT INTO public.module_activity
      (workspace_id, module, entity_type, entity_id, op,
       actor_type, actor_id, actor_label, payload)
    VALUES (
      p_workspace_id, p_module, p_entity_type, p_entity_id, p_op,
      'di', v_di.o_di_id, v_di.o_label,
      -- The person it acts for: the trail colours the D.I.'s avatar by them.
      coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('di_person_id', v_di.o_principal_id)
    );
    RETURN;
  END IF;
  -- TV-D16 (REPLAN 51, 52): the trail says whom the agent works for and
  -- through which key, "Alex · via Claude Desktop". A key whose person has no
  -- name keeps the key's name alone; a key of another workspace is never named.
  SELECT k.name, nullif(btrim(p.display_name), '')
    INTO v_label, v_person
  FROM public.workspace_api_keys k
  LEFT JOIN public.profiles p ON p.id = k.created_by
  WHERE k.id = v_key AND k.workspace_id = p_workspace_id;
  IF v_person IS NOT NULL THEN
    v_label := v_person || ' · via ' || coalesce(nullif(btrim(v_label), ''), 'an API key');
  END IF;
  INSERT INTO public.module_activity
    (workspace_id, module, entity_type, entity_id, op,
     actor_type, actor_id, actor_label, payload)
  VALUES (
    p_workspace_id, p_module, p_entity_type, p_entity_id, p_op,
    'api_key', v_key, v_label, coalesce(p_payload, '{}'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.module_activity_log(uuid, text, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.module_activity_log(uuid, text, text, uuid, text, jsonb) TO service_role;

-- ── chat__activity mirrors it (supabase-sql.md: change one, change the other) ──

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
    INSERT INTO public.module_activity
      (workspace_id, module, entity_type, entity_id, op, actor_type, actor_id, actor_label, payload)
    VALUES
      (p_channel.workspace_id, 'chat', 'chat_channel', p_channel.id, p_op, 'di', v_di.o_di_id, v_di.o_label,
       v_payload || jsonb_build_object('di_person_id', v_di.o_principal_id))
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

-- ── anw__stamp_di: a D.I. stamps only a row of its own workspace ──

CREATE OR REPLACE FUNCTION public.anw__stamp_di()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di record;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- The FK's own ON DELETE SET NULL (account or D.I. deleted) goes through.
    IF NEW.di_id IS NULL AND NOT EXISTS (
         SELECT 1 FROM public.delegated_identities d WHERE d.id = OLD.di_id) THEN
      RETURN NEW;
    END IF;
    NEW.di_id := OLD.di_id;
    RETURN NEW;
  END IF;
  SELECT * INTO v_di FROM public.anw__di_actor();
  -- Only a D.I. of the row's own workspace stamps it.
  IF v_di.o_di_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.delegated_identities d
        WHERE d.id = v_di.o_di_id AND d.workspace_id = NEW.workspace_id) THEN
    v_di.o_di_id := NULL;
  END IF;
  NEW.di_id := v_di.o_di_id;
  IF v_di.o_di_id IS NOT NULL THEN
    NEW.author_label := v_di.o_label;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__stamp_di() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__stamp_di() TO service_role;
