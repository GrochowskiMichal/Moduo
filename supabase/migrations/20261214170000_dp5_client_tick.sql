-- DP-5 (specs/data-plane.md AC9, AC10; Assumptions 7-8): one request a minute
-- from the leader tab, and one notes heartbeat per tab for all its open notes.
--
-- 1. client_tick(client, surface, active, shown, workspace): the leader tab's
--    request a minute. It replaces five polls by composing what they called,
--    each part under its own check: the client stamp (user_op_client_seen's
--    body, which decides which device rings and who gets away emails), the
--    held-notices count, chat_now, focus_claims and anw_workspace_enabled.
--    A hidden leader sends shown = false and gets the stamp alone; with no
--    workspace open there are no workspace parts. The 60 s cadence stays:
--    user_clients.last_seen_at drives the 3-minute ring window and the 1-hour
--    away-email window.
-- 2. The stamp moves into private.user_clients__seen, shared by client_tick
--    and user_op_client_seen (kept for old builds). Its keep-20 trim now runs
--    only when a client is new: a known client's stamp can't push anyone out.
-- 3. notes_live_here_many(notes, session, leaving): notes_live_here for all of
--    a tab's open notes in one call, answering { <note>: viewers | null }. It
--    keeps NR-7's shape (20261016120000_notes_live_channel): view access is
--    checked on every beat, the session decides who, a refusal answers NULL
--    (never an error, which would undo the forgetting). A tab that was already
--    here and still fresh only moves its seen_at and tells nobody (the fast
--    path); anything else runs notes_live_here's steps, viewers computed once
--    before and once after only then.
--
-- Old RPCs (user_op_client_seen, notes_live_here) stay for old builds until
-- DP-10. Bodies rebuilt from prod's pg_get_functiondef on 2026-12-14.

-- ── 2. The stamp ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.user_clients__seen(p_user uuid, p_client_id uuid, p_surface text, p_active boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_headers jsonb;
  v_agent text;
  v_id uuid;
  v_surface text;
  v_seen timestamptz;
  v_active timestamptz;
  v_new boolean;
BEGIN
  IF p_client_id IS NULL THEN
    RAISE EXCEPTION 'Send this app''s id.' USING ERRCODE = '22023';
  END IF;
  IF p_surface IS NULL OR p_surface NOT IN ('desktop', 'web') THEN
    RAISE EXCEPTION 'Unknown surface.' USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_headers := NULL;
  END;
  v_agent := left(nullif(btrim(v_headers ->> 'user-agent'), ''), 300);

  INSERT INTO public.user_clients AS c (id, user_id, surface, user_agent, last_seen_at, last_active_at)
  VALUES (p_client_id, p_user, p_surface, v_agent, now(), CASE WHEN coalesce(p_active, false) THEN now() END)
  ON CONFLICT (id) DO UPDATE
    SET surface = EXCLUDED.surface,
        user_agent = coalesce(EXCLUDED.user_agent, c.user_agent),
        last_seen_at = now(),
        last_active_at = CASE WHEN coalesce(p_active, false) THEN now() ELSE c.last_active_at END
    WHERE c.user_id = p_user
  RETURNING c.id, c.surface, c.last_seen_at, c.last_active_at, (c.xmax = 0)
    INTO v_id, v_surface, v_seen, v_active, v_new;
  IF v_id IS NULL THEN
    -- Another person's app minted the same id: this app mints a new one.
    RAISE EXCEPTION 'Unknown client.' USING ERRCODE = '22023';
  END IF;

  -- Twenty apps and tabs per person; the longest unseen go. Only a new client
  -- can make it more than twenty, so a known one's stamp skips the trim.
  IF v_new THEN
    DELETE FROM public.user_clients c
     WHERE c.user_id = p_user
       AND c.id IN (SELECT o.id FROM public.user_clients o WHERE o.user_id = p_user
                     ORDER BY o.last_seen_at DESC, o.id OFFSET 20);
  END IF;

  RETURN jsonb_build_object(
    'id', v_id,
    'surface', v_surface,
    'last_seen_at', v_seen,
    'last_active_at', v_active,
    -- The one that rings: the most recently active of the apps still open.
    'latest', v_active IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.user_clients o
       WHERE o.user_id = p_user AND o.id <> v_id
         AND o.last_seen_at > now() - interval '3 minutes'
         AND o.last_active_at > v_active));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.user_op_client_seen(p_client_id uuid, p_surface text, p_active boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  RETURN private.user_clients__seen(v_user, p_client_id, p_surface, p_active);
END;
$fn$;

-- ── 1. client_tick ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.client_tick(
  p_client_id uuid,
  p_surface text,
  p_active boolean,
  p_shown boolean,
  p_workspace_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_user uuid := auth.uid();
  v_out jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  v_out := jsonb_build_object('seen', private.user_clients__seen(v_user, p_client_id, p_surface, p_active));
  -- A hidden leader: the stamp alone (which device rings depends on it).
  IF NOT coalesce(p_shown, false) THEN
    RETURN v_out;
  END IF;
  -- The person's own notices a running Focus holds. The client read them through
  -- RLS, which a definer function skips: the same rules as notice_deliveries_own_read,
  -- so a notice about a task or conversation they can't see isn't counted.
  v_out := v_out || jsonb_build_object('held', (
    SELECT count(*) FROM public.notice_deliveries d
     WHERE d.user_id = v_user AND d.held_for_focus AND d.acked_at IS NULL
       AND (d.task_id IS NULL OR public.tasks__visible(d.task_id))
       AND ((d.channel_id IS NULL AND d.message_id IS NULL)
            OR public.notice_deliveries__chat_visible(d.channel_id, d.message_id))));
  IF p_workspace_id IS NULL THEN
    RETURN v_out;
  END IF;
  -- Each keeps its own check: a non-member hears nobody, no claims, ANW off.
  RETURN v_out || jsonb_build_object(
    'now', public.chat_now(p_workspace_id),
    'claims', (SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) FROM public.focus_claims(p_workspace_id) c),
    'anw', public.anw_workspace_enabled(p_workspace_id));
END;
$fn$;

-- ── 3. notes_live_here_many ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.notes_live_here_many(p_note_ids uuid[], p_session_id text, p_leaving boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_user uuid := auth.uid();
  v_leaving boolean := coalesce(p_leaving, false);
  v_out jsonb := '{}'::jsonb;
  v_note uuid;
  v_before uuid[];
  v_after uuid[];
  v_gone int;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  IF p_session_id IS NULL OR length(p_session_id) NOT BETWEEN 1 AND 64 THEN
    RAISE EXCEPTION 'Invalid session.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(cardinality(p_note_ids), 0) > 100 THEN
    RAISE EXCEPTION 'At most 100 notes in one beat.' USING ERRCODE = '22023';
  END IF;

  FOR v_note IN
    SELECT DISTINCT n FROM unnest(coalesce(p_note_ids, '{}'::uuid[])) AS n WHERE n IS NOT NULL ORDER BY 1
  LOOP
    IF v_leaving OR NOT public.can_access('note', v_note, 'view', v_user) THEN
      DELETE FROM public.note_live_viewers
      WHERE note_id = v_note AND user_id = v_user AND session_id = p_session_id;
      GET DIAGNOSTICS v_gone = ROW_COUNT;
      -- Someone who leaves (or just lost access) was here: the others must hear it.
      IF v_gone > 0 THEN
        PERFORM public.notes_live__tell(v_note, 'viewers',
          jsonb_build_object('viewers', to_jsonb(public.notes_live__viewers(v_note))));
      END IF;
      -- Refused is an answer, not an error: an error would undo the forgetting.
      v_out := v_out || jsonb_build_object(v_note::text, CASE WHEN v_leaving THEN '[]'::jsonb ELSE 'null'::jsonb END);
      CONTINUE;
    END IF;

    -- The fast path: this tab was here and still fresh, so nobody's view of
    -- who is here changes. Only seen_at moves, and nobody is told.
    UPDATE public.note_live_viewers
       SET seen_at = now()
     WHERE note_id = v_note AND user_id = v_user AND session_id = p_session_id
       AND seen_at > now() - public.notes_live__fresh();
    IF FOUND THEN
      v_out := v_out || jsonb_build_object(v_note::text, to_jsonb(public.notes_live__viewers(v_note)));
      CONTINUE;
    END IF;

    -- A new arrival (or one back from going quiet): notes_live_here's steps.
    v_before := public.notes_live__viewers(v_note);
    DELETE FROM public.note_live_viewers
    WHERE note_id = v_note AND seen_at <= now() - public.notes_live__fresh();
    INSERT INTO public.note_live_viewers (note_id, user_id, session_id)
    VALUES (v_note, v_user, p_session_id)
    ON CONFLICT (note_id, user_id, session_id) DO UPDATE SET seen_at = now();
    -- At most a few tabs per person per note: made-up session ids can't pile up.
    DELETE FROM public.note_live_viewers x
    WHERE x.note_id = v_note AND x.user_id = v_user
      AND x.session_id NOT IN (SELECT y.session_id FROM public.note_live_viewers y
                               WHERE y.note_id = v_note AND y.user_id = v_user
                               ORDER BY y.seen_at DESC LIMIT 5);
    v_after := public.notes_live__viewers(v_note);
    IF v_after IS DISTINCT FROM v_before THEN
      PERFORM public.notes_live__tell(v_note, 'viewers', jsonb_build_object('viewers', to_jsonb(v_after)));
    END IF;
    v_out := v_out || jsonb_build_object(v_note::text, to_jsonb(v_after));
  END LOOP;
  RETURN v_out;
END;
$fn$;

-- ── Grants, by name ─────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION private.user_clients__seen(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.user_clients__seen(uuid, uuid, text, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.user_op_client_seen(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_op_client_seen(uuid, text, boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.client_tick(uuid, text, boolean, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.client_tick(uuid, text, boolean, boolean, uuid) TO authenticated, service_role;
-- As notes_live_here: signed-in people only (the service role has no session).
REVOKE ALL ON FUNCTION public.notes_live_here_many(uuid[], text, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.notes_live_here_many(uuid[], text, boolean) TO authenticated;

-- ── Assert ──────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.client_tick(uuid, text, boolean, boolean, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.client_tick(uuid, text, boolean, boolean, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'client_tick must be callable by signed-in people only.';
  END IF;
  IF has_function_privilege('anon', 'public.notes_live_here_many(uuid[], text, boolean)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.notes_live_here_many(uuid[], text, boolean)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.notes_live_here_many(uuid[], text, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'notes_live_here_many must be callable by signed-in people only.';
  END IF;
  IF has_function_privilege('authenticated', 'private.user_clients__seen(uuid, uuid, text, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.user_clients__seen(uuid, uuid, text, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'private.user_clients__seen is internal: no client may call it.';
  END IF;
END;
$$;
