-- ANW-3 (specs/anw-v1.md decisions 6-7, AC4): binding and attribution.
--
-- A key or OAuth connection may be bound to its creator's own live D.I.
-- (workspace_api_keys.di_id). Everything written through a bound key is
-- attributed to the D.I.: module_activity actor_type 'di' (actor_id = the D.I.,
-- label "D.I. <first name>"), chat__activity mirrors it, and chat_messages and
-- comments carry di_id with the D.I.'s name as their author label.
-- Accountability stays with the person: perm_actor_id() still returns them.
--
-- The D.I. name: "D.I. <first name>", or "D.I. <first name> <last initial>."
-- when another member of the workspace shares the first name (CTO decision
-- 2026-11-30, pending the designer's confirmation).
--
-- Builds on the live bodies of workspace_api_keys_create (20261009210000),
-- workspace_api_keys_connect_oauth (20261024160000), module_activity_log
-- (20261013220000), chat__activity and chat__sender_label (20261017123000).
-- Re-runnable.

SET LOCAL lock_timeout = '5s';

-- ── The D.I. name ───────────────────────────────────────────────────────────

-- "D.I. " + the first word of the person's display name; with the last word's
-- initial added when another member of the workspace has the same first word
-- (case-insensitive); "D.I. member" when they have no name (never their email).
CREATE OR REPLACE FUNCTION public.anw__di_name(p_person uuid, p_workspace_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH me AS (
    SELECT regexp_split_to_array(btrim(coalesce(p.display_name, '')), '\s+') AS words
      FROM public.profiles p WHERE p.id = p_person
  ), parts AS (
    SELECT nullif(words[1], '') AS first,
           CASE WHEN cardinality(words) > 1 THEN words[cardinality(words)] END AS last
      FROM me
  )
  SELECT 'D.I. ' || coalesce(
    (SELECT CASE
       WHEN parts.last IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.workspace_members wm
           JOIN public.profiles o ON o.id = wm.user_id
          WHERE wm.workspace_id = p_workspace_id AND wm.user_id <> p_person
            AND lower((regexp_split_to_array(btrim(coalesce(o.display_name, '')), '\s+'))[1]) = lower(parts.first))
       THEN parts.first || ' ' || upper(left(parts.last, 1)) || '.'
       ELSE parts.first END
       FROM parts),
    'member')
$function$;

COMMENT ON FUNCTION public.anw__di_name(uuid, uuid) IS
  'ANW-3: "D.I. <first name>" for a person in a workspace, "D.I. <first name> <last initial>." when another member shares the first name, "D.I. member" without a name. Internal: the service role only.';

REVOKE ALL ON FUNCTION public.anw__di_name(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_name(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.anw__di_json(p_di public.delegated_identities)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'id', p_di.id,
    'workspace_id', p_di.workspace_id,
    'principal_id', p_di.principal_id,
    'name', public.anw__di_name(p_di.principal_id, p_di.workspace_id),
    'mandate', p_di.mandate,
    'state', p_di.state,
    'requests_from_others', p_di.requests_from_others,
    'hands_off', p_di.hands_off,
    'created_at', p_di.created_at,
    'updated_at', p_di.updated_at,
    'revoked_at', p_di.revoked_at)
$function$;

REVOKE ALL ON FUNCTION public.anw__di_json(public.delegated_identities) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_json(public.delegated_identities) TO service_role;

-- The workspace-blind name is gone: every caller now passes the workspace.
DROP FUNCTION IF EXISTS public.anw__di_name(uuid);

-- ── Columns ─────────────────────────────────────────────────────────────────

ALTER TABLE public.workspace_api_keys
  ADD COLUMN IF NOT EXISTS di_id uuid REFERENCES public.delegated_identities(id) ON DELETE SET NULL;
ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS di_id uuid REFERENCES public.delegated_identities(id) ON DELETE SET NULL;
ALTER TABLE public.comments
  ADD COLUMN IF NOT EXISTS di_id uuid REFERENCES public.delegated_identities(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS workspace_api_keys_di ON public.workspace_api_keys (di_id) WHERE di_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_messages_di ON public.chat_messages (di_id) WHERE di_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS comments_di ON public.comments (di_id) WHERE di_id IS NOT NULL;

-- workspace_api_keys has column-level SELECT grants: members read the binding.
GRANT SELECT (di_id) ON public.workspace_api_keys TO authenticated;

COMMENT ON COLUMN public.workspace_api_keys.di_id IS
  'ANW-3: the D.I. this key acts as (its creator''s own), or NULL for the person.';

-- ── perm_di_id() ────────────────────────────────────────────────────────────

-- The D.I. the calling key acts as; NULL for a signed-in person, an unbound
-- key, and while ANW is off in the key's workspace (AC1: the attribution change
-- doesn't exist there). Turning ANW off keeps the binding, so its writes go
-- back to the person while off and return to the D.I. when it's on again.
CREATE OR REPLACE FUNCTION public.perm_di_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT k.di_id
    FROM public.workspace_api_keys k
   WHERE k.id = public.module_api_key_id() AND k.revoked_at IS NULL
     AND public.anw__workspace_enabled(k.workspace_id)
$function$;

COMMENT ON FUNCTION public.perm_di_id() IS
  'ANW-3: the D.I. the current API key is bound to, or NULL (also while ANW is off in its workspace). perm_actor_id() still returns the person.';

REVOKE ALL ON FUNCTION public.perm_di_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.perm_di_id() TO service_role;

-- ── Binding check ───────────────────────────────────────────────────────────

-- A key binds only to its creator's own live D.I. in the key's workspace, with
-- ANW on there. NULL binds to nothing.
CREATE OR REPLACE FUNCTION public.anw__check_binding(p_workspace_id uuid, p_person uuid, p_di_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF p_di_id IS NULL THEN
    RETURN;
  END IF;
  IF NOT public.anw__workspace_enabled(p_workspace_id)
     OR NOT EXISTS (
       SELECT 1 FROM public.delegated_identities d
        WHERE d.id = p_di_id AND d.workspace_id = p_workspace_id
          AND d.principal_id = p_person AND d.state = 'active') THEN
    RAISE EXCEPTION 'A key can act only as your own active D.I.' USING ERRCODE = '42501';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__check_binding(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__check_binding(uuid, uuid, uuid) TO service_role;

-- ── workspace_api_keys_create(…, p_di_id) ───────────────────────────────────

-- The old signature goes (a defaulted trailing argument would shadow it).
DROP FUNCTION IF EXISTS public.workspace_api_keys_create(uuid, text, jsonb, integer);

CREATE OR REPLACE FUNCTION public.workspace_api_keys_create(p_workspace_id uuid, p_name text, p_scopes jsonb DEFAULT '{"tasks": "view"}'::jsonb, p_expires_in_days integer DEFAULT NULL::integer, p_di_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, name text, key_prefix text, scopes jsonb, created_at timestamp with time zone, expires_at timestamp with time zone, secret text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_name text;
  v_secret text;
  v_entry record;
BEGIN
  IF NOT public.workspace_api_keys_can_manage(p_workspace_id) THEN
    RAISE EXCEPTION 'Your role doesn''t include API keys in this workspace.';
  END IF;
  v_name := trim(coalesce(p_name, ''));
  IF v_name = '' OR length(v_name) > 80 THEN
    RAISE EXCEPTION 'Key name must be 1–80 characters.';
  END IF;
  IF p_expires_in_days IS NOT NULL AND (p_expires_in_days < 1 OR p_expires_in_days > 730) THEN
    RAISE EXCEPTION 'A key can last 1–730 days, or never expire.';
  END IF;
  -- A new key acts as the caller, who may give it up to their own access.
  PERFORM public.workspace_api_keys__check_scopes(p_workspace_id, auth.uid(), '{}'::jsonb, p_scopes, true);
  -- ANW-3: or as the caller's own live D.I.
  PERFORM public.anw__check_binding(p_workspace_id, auth.uid(), p_di_id);
  IF (SELECT count(*) FROM public.workspace_api_keys k
      WHERE k.workspace_id = p_workspace_id AND k.revoked_at IS NULL
        AND (k.expires_at IS NULL OR k.expires_at > now())) >= 20 THEN
    RAISE EXCEPTION 'This workspace already has 20 active keys — revoke one first.';
  END IF;

  v_secret := 'moduo_sk_' || encode(extensions.gen_random_bytes(24), 'hex');
  INSERT INTO public.workspace_api_keys
    (workspace_id, name, key_prefix, key_hash, scopes, created_by, expires_at, di_id)
  VALUES (
    p_workspace_id, v_name, left(v_secret, 15),
    encode(extensions.digest(v_secret, 'sha256'), 'hex'),
    p_scopes, auth.uid(),
    CASE WHEN p_expires_in_days IS NULL THEN NULL
         ELSE now() + make_interval(days => p_expires_in_days) END,
    p_di_id
  )
  RETURNING * INTO v_entry;

  RETURN QUERY SELECT v_entry.id, v_entry.name, v_entry.key_prefix,
                      v_entry.scopes, v_entry.created_at, v_entry.expires_at, v_secret;
END;
$function$;

REVOKE ALL ON FUNCTION public.workspace_api_keys_create(uuid, text, jsonb, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_create(uuid, text, jsonb, integer, uuid) TO authenticated, service_role;

-- ── workspace_api_keys_connect_oauth(…, p_di_id) ────────────────────────────

DROP FUNCTION IF EXISTS public.workspace_api_keys_connect_oauth(uuid, text, jsonb, integer, boolean, uuid[]);

CREATE OR REPLACE FUNCTION public.workspace_api_keys_connect_oauth(p_workspace_id uuid, p_authorization_id text, p_scopes jsonb DEFAULT '{"tasks": "view"}'::jsonb, p_expires_in_days integer DEFAULT 90, p_include_private_chat boolean DEFAULT false, p_replace_ids uuid[] DEFAULT NULL::uuid[], p_di_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, workspace_id uuid, name text, scopes jsonb, expires_at timestamp with time zone, include_private_chat boolean, created boolean, moved_from uuid, replaced uuid[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  v_me uuid := auth.uid();
  v_client_id uuid;
  v_redirect text;
  v_client_name text;
  v_domain text;
  v_scheme text;
  v_name text;
  v_expires timestamptz;
  v_old public.workspace_api_keys;
  v_row public.workspace_api_keys;
  v_moved uuid;
  v_app_name text;
  v_replaced uuid[] := '{}';
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in to connect an app.' USING ERRCODE = '42501';
  END IF;
  -- The sign-in being approved: this person's (Supabase Auth ties it to them
  -- when the consent page reads it) and not expired or denied. It may already
  -- read approved: when the person consented to the app before, Supabase Auth
  -- approves a new sign-in the moment the consent page reads it, and the page
  -- holds the redirect back until Approve here. The app, and the domain
  -- the person is sent back to, come from it, never from the browser: an app can
  -- register several redirects, and only the one in this sign-in is where the
  -- person's approval goes.
  SELECT a.client_id, a.redirect_uri, c.client_name INTO v_client_id, v_redirect, v_client_name
    FROM auth.oauth_authorizations a
    JOIN auth.oauth_clients c ON c.id = a.client_id AND c.deleted_at IS NULL
    WHERE a.authorization_id = p_authorization_id
      AND a.user_id = v_me
      AND a.status IN ('pending', 'approved')
      AND a.expires_at > now();
  IF v_client_id IS NULL THEN
    RAISE EXCEPTION 'This sign-in link has expired. Go back to the app and connect again.'
      USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.workspace_api_keys_can_manage(p_workspace_id) THEN
    RAISE EXCEPTION 'Your role doesn''t include API keys here. Ask the workspace owner.'
      USING ERRCODE = '42501';
  END IF;
  IF p_expires_in_days IS NOT NULL AND (p_expires_in_days < 1 OR p_expires_in_days > 730) THEN
    RAISE EXCEPTION 'A connection can last 1–730 days, or never expire.' USING ERRCODE = '22023';
  END IF;
  IF p_include_private_chat IS NULL THEN
    RAISE EXCEPTION 'Say whether to include private channels.' USING ERRCODE = '22023';
  END IF;
  -- The person gives the app at most their own access (as for a key they create).
  PERFORM public.workspace_api_keys__check_scopes(p_workspace_id, v_me, '{}'::jsonb, p_scopes, true);

  v_domain := public.workspace_api_keys__oauth_redirect_host(v_redirect);
  -- The scheme too: `someapp://claude.ai/cb` returns to a local program, not claude.ai.
  v_scheme := nullif(lower(substring(btrim(v_redirect) FROM '^([a-zA-Z][a-zA-Z0-9+.-]*):')), '');
  -- The name a new connection to this app gets, and what "the same app" is matched on.
  v_app_name := public.workspace_api_keys__oauth_app_name(v_client_name, v_domain);

  -- Approve clicked twice, or in two tabs: one connection. The workspace lock
  -- keeps two connects from both passing the cap.
  -- ANW-3: a connection may act as its person's own live D.I., nothing else.
  PERFORM public.anw__check_binding(p_workspace_id, v_me, p_di_id);

  PERFORM pg_advisory_xact_lock(hashtextextended('workspace_api_keys_connect_oauth:' || v_me || ':' || v_client_id, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('workspace_api_keys_cap:' || p_workspace_id, 0));

  SELECT * INTO v_old FROM public.workspace_api_keys k
    WHERE k.created_by = v_me AND k.oauth_client_id = v_client_id AND k.revoked_at IS NULL
    FOR UPDATE;

  -- MCPO-5 follow-up: the person chose to replace their other connections to
  -- this app (same name, scheme and domain, another registration; Claude
  -- registers anew on every Connect). Only those are ended: an id that isn't
  -- one (someone else's, a key, this app's own, already ended) is skipped,
  -- and what was ended is answered. Before the cap count, so a replaced
  -- connection frees its place.
  IF p_replace_ids IS NOT NULL AND cardinality(p_replace_ids) > 0 THEN
    WITH ended AS (
      UPDATE public.workspace_api_keys k SET revoked_at = now()
        WHERE k.id = ANY (p_replace_ids)
          AND public.workspace_api_keys__same_oauth_app(k, v_me, v_client_id, v_app_name, v_scheme, v_domain)
        RETURNING k.id
    )
    SELECT coalesce(array_agg(e.id ORDER BY e.id), '{}') INTO v_replaced FROM ended e;
  END IF;

  -- The 20 cap counts keys and connections alike; the connection being
  -- updated in place doesn't count against itself.
  IF (SELECT count(*) FROM public.workspace_api_keys k
      WHERE k.workspace_id = p_workspace_id AND k.revoked_at IS NULL
        AND (k.expires_at IS NULL OR k.expires_at > now())
        AND k.id IS DISTINCT FROM CASE WHEN v_old.workspace_id = p_workspace_id THEN v_old.id END) >= 20 THEN
    RAISE EXCEPTION 'This workspace has 20 keys and connections. Disconnect or revoke one in Settings → API keys first.'
      USING ERRCODE = '54000';
  END IF;

  v_expires := CASE WHEN p_expires_in_days IS NULL THEN NULL
                    ELSE now() + make_interval(days => p_expires_in_days) END;

  IF v_old.id IS NOT NULL AND v_old.workspace_id = p_workspace_id THEN
    -- A reconnect: the same row, with the access just approved. Its name
    -- stays (the person may have renamed it).
    UPDATE public.workspace_api_keys k
      SET scopes = p_scopes,
          expires_at = v_expires,
          include_private_chat = p_include_private_chat,
          oauth_client_domain = v_domain,
          oauth_client_scheme = v_scheme,
          di_id = p_di_id
      WHERE k.id = v_old.id
      RETURNING * INTO v_row;
    RETURN QUERY SELECT v_row.id, v_row.workspace_id, v_row.name, v_row.scopes, v_row.expires_at,
                        v_row.include_private_chat, false, NULL::uuid, v_replaced;
    RETURN;
  END IF;

  IF v_old.id IS NOT NULL THEN
    -- Moving to another workspace ends the connection in the first one.
    UPDATE public.workspace_api_keys k SET revoked_at = now() WHERE k.id = v_old.id;
    v_moved := v_old.workspace_id;
    v_name := v_old.name;
  ELSE
    v_name := v_app_name;
  END IF;

  INSERT INTO public.workspace_api_keys
    (workspace_id, name, scopes, created_by, expires_at, include_private_chat,
     oauth_client_id, oauth_client_domain, oauth_client_scheme, di_id)
  VALUES (p_workspace_id, v_name, p_scopes, v_me, v_expires, p_include_private_chat,
          v_client_id, v_domain, v_scheme, p_di_id)
  RETURNING * INTO v_row;

  -- The person's own bell, nobody else's: "Claude connected to Moduo · View:
  -- Tasks". module_activity rows reach only the people their payload names
  -- (spine_activity_targets_me) and are read only by the key's person
  -- (perm_can_see_entity's api_key branch below); no notice_deliveries row, so
  -- no push.
  INSERT INTO public.module_activity
    (workspace_id, module, entity_type, entity_id, op, actor_type, actor_id, actor_label, payload)
  VALUES (
    p_workspace_id, 'api_keys', 'api_key', v_row.id, 'api_keys.connected', 'api_key', v_row.id, v_row.name,
    jsonb_build_object(
      'notify_user_ids', jsonb_build_array(v_me::text),
      'app_name', v_row.name,
      'client_domain', v_domain,
      'client_scheme', v_scheme,
      'scopes', v_row.scopes,
      'include_private_chat', v_row.include_private_chat,
      'expires_at', v_row.expires_at,
      'moved_from', v_moved,
      'replaced', to_jsonb(v_replaced)
    )
  );

  RETURN QUERY SELECT v_row.id, v_row.workspace_id, v_row.name, v_row.scopes, v_row.expires_at,
                      v_row.include_private_chat, true, v_moved, v_replaced;
END;
$function$;

REVOKE ALL ON FUNCTION public.workspace_api_keys_connect_oauth(uuid, text, jsonb, integer, boolean, uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_connect_oauth(uuid, text, jsonb, integer, boolean, uuid[], uuid) TO authenticated, service_role;

-- ── Attribution: module_activity ────────────────────────────────────────────

ALTER TABLE public.module_activity DROP CONSTRAINT IF EXISTS module_activity_actor_type_check;
ALTER TABLE public.module_activity ADD CONSTRAINT module_activity_actor_type_check
  CHECK (actor_type IN ('user', 'agent', 'api_key', 'di'));

-- The key's D.I. as an activity actor: (id, label, its person), or no row for
-- an unbound key. The person colours the D.I.'s avatar, as in chat and comments.
DROP FUNCTION IF EXISTS public.anw__di_actor();
CREATE FUNCTION public.anw__di_actor()
 RETURNS TABLE(o_di_id uuid, o_label text, o_principal_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT d.id, public.anw__di_name(d.principal_id, d.workspace_id), d.principal_id
    FROM public.delegated_identities d
   WHERE d.id = public.perm_di_id()
$function$;

REVOKE ALL ON FUNCTION public.anw__di_actor() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_actor() TO service_role;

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
  IF v_di.o_di_id IS NOT NULL THEN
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
  -- name keeps the key's name alone.
  SELECT k.name, nullif(btrim(p.display_name), '')
    INTO v_label, v_person
  FROM public.workspace_api_keys k
  LEFT JOIN public.profiles p ON p.id = k.created_by
  WHERE k.id = v_key;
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

-- ── Attribution: chat ───────────────────────────────────────────────────────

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
  IF v_di.o_di_id IS NOT NULL THEN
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

CREATE OR REPLACE FUNCTION public.chat__sender_label(p_msg chat_messages, p_actor uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT left(coalesce(
    -- ANW-3: a post through a key bound to a D.I. reads as the D.I.
    CASE WHEN p_msg.di_id IS NOT NULL THEN nullif(btrim(p_msg.author_label), '') END,
    -- A post through a key: "<person> · via <key>".
    CASE WHEN p_msg.api_key_id IS NOT NULL THEN
      (SELECT nullif(btrim(p.display_name), '') FROM public.profiles p WHERE p.id = p_msg.author_id)
      || ' · via ' || coalesce(nullif(btrim(p_msg.author_label), ''), 'an API key') END,
    CASE WHEN p_msg.api_key_id IS NOT NULL THEN nullif(btrim(p_msg.author_label), '') END,
    CASE WHEN p_actor IS NOT NULL THEN
      (SELECT nullif(btrim(p.display_name), '') FROM public.profiles p WHERE p.id = p_actor) END,
    CASE WHEN p_actor IS NULL THEN nullif(btrim(p_msg.author_label), '') END,
    'Someone'), 80)
$function$;

REVOKE ALL ON FUNCTION public.chat__sender_label(public.chat_messages, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat__sender_label(public.chat_messages, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.module_activity_log(uuid, text, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.module_activity_log(uuid, text, text, uuid, text, jsonb) TO service_role;

-- ── Messages and comments carry the D.I. ────────────────────────────────────

-- A row written through a bound key carries its D.I. and reads as it ("D.I.
-- Mike" as the author label); nobody sets or changes di_id by hand. Definer:
-- perm_di_id is the service role's.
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
  NEW.di_id := v_di.o_di_id;
  IF v_di.o_di_id IS NOT NULL THEN
    NEW.author_label := v_di.o_label;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__stamp_di() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__stamp_di() TO service_role;

DROP TRIGGER IF EXISTS anw_stamp_di ON public.chat_messages;
CREATE TRIGGER anw_stamp_di BEFORE INSERT OR UPDATE OF di_id ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.anw__stamp_di();
DROP TRIGGER IF EXISTS anw_stamp_di ON public.comments;
CREATE TRIGGER anw_stamp_di BEFORE INSERT OR UPDATE OF di_id ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.anw__stamp_di();

-- ── Chat search and message references return the D.I. ──────────────────────

-- A D.I.'s post reads as the D.I. alone ("D.I. Mike"), never "Mike · via D.I.
-- Mike": chat_search and chat_message_refs answer its di_id. A new out-column
-- changes the return type, so both are dropped and re-made from their live
-- bodies (20261017123000, 20261017110000) with their grants and comment.
DROP FUNCTION IF EXISTS public.chat_search(uuid, text, uuid, timestamptz, uuid, integer, uuid, timestamptz, boolean);
CREATE FUNCTION public.chat_search(
  p_workspace_id uuid,
  p_query text,
  p_channel_id uuid DEFAULT NULL,
  p_before timestamptz DEFAULT NULL,
  p_before_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_from uuid DEFAULT NULL,
  p_after timestamptz DEFAULT NULL,
  p_has_file boolean DEFAULT false
)
  RETURNS TABLE (
    message_id uuid,
    channel_id uuid,
    channel_kind text,
    channel_name text,
    parent_id uuid,
    reply_to_id uuid,
    author_id uuid,
    author_kind text,
    author_label text,
    created_at timestamptz,
    snippet text,
    di_id uuid)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  SET statement_timeout = '5s'
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_channels uuid[];
BEGIN
  IF v_me IS NULL OR p_workspace_id IS NULL OR p_query IS NULL THEN
    RETURN;
  END IF;
  v_channels := ARRAY(SELECT public.chat__readable_channel_ids(p_workspace_id, v_me));
  IF p_channel_id IS NOT NULL THEN
    v_channels := CASE WHEN p_channel_id = ANY (v_channels)
                       THEN ARRAY[p_channel_id] ELSE '{}'::uuid[] END;
  END IF;
  RETURN QUERY
    SELECT s.message_id, s.channel_id, s.channel_kind, s.channel_name, s.parent_id, s.reply_to_id,
           s.author_id, s.author_kind, s.author_label, s.created_at, s.snippet, m.di_id
      FROM public.chat__search_in(v_channels, p_workspace_id, p_query, p_before,
             p_before_id, p_limit, p_from, p_after, p_has_file) s
      JOIN public.chat_messages m ON m.id = s.message_id
     ORDER BY s.created_at DESC, s.message_id DESC;
END;
$$;

COMMENT ON FUNCTION public.chat_search(uuid, text, uuid, timestamptz, uuid, integer, uuid, timestamptz, boolean) IS
  'Chat search (CV-19): messages of conversations the caller can read now, newest first, at most 50, with a marked snippet (U+E000/U+E001).';

-- chat_search answers people only (CV-19).
REVOKE ALL ON FUNCTION public.chat_search(uuid, text, uuid, timestamptz, uuid, integer, uuid, timestamptz, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.chat_search(uuid, text, uuid, timestamptz, uuid, integer, uuid, timestamptz, boolean)
  TO authenticated;

DROP FUNCTION IF EXISTS public.chat_message_refs(uuid[]);
CREATE FUNCTION public.chat_message_refs(p_ids uuid[])
 RETURNS TABLE(id uuid, workspace_id uuid, channel_id uuid, channel_kind text, channel_name text, channel_private boolean, parent_id uuid, author_id uuid, author_kind text, author_label text, created_at timestamp with time zone, edited_at timestamp with time zone, deleted boolean, excerpt text, di_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT m.id, m.workspace_id, m.channel_id, c.kind,
         CASE WHEN c.kind = 'channel' THEN c.name END,
         c.is_private, m.parent_id,
         CASE WHEN m.deleted_at IS NULL THEN m.author_id END,
         CASE WHEN m.deleted_at IS NULL THEN m.author_kind END,
         CASE WHEN m.deleted_at IS NULL THEN m.author_label END,
         m.created_at,
         CASE WHEN m.deleted_at IS NULL THEN m.edited_at END,
         m.deleted_at IS NOT NULL,
         CASE WHEN m.deleted_at IS NULL THEN left(m.body_text, 280) END,
         CASE WHEN m.deleted_at IS NULL THEN m.di_id END
    FROM public.chat_messages m
    JOIN public.chat_channels c ON c.id = m.channel_id AND c.deleted_at IS NULL
   WHERE auth.uid() IS NOT NULL
     AND m.id = ANY ((coalesce(p_ids, '{}'::uuid[]))[1:200])
     AND m.kind = 'message'
     AND public.chat_can_read_channel(m.channel_id)
$function$;

REVOKE ALL ON FUNCTION public.chat_message_refs(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_message_refs(uuid[]) TO authenticated, service_role;
