-- ANW-14 (specs/anw-v1.md AC6, AC20): revocation, leaving and erasure.
--
-- AC6: revoking a D.I. at once stops every bound key, its runner and its cloud
-- fallback, releases its leases and cancels its open proposals and questions.
-- Pausing already stops its keys (anw__key_mandate_cap answers 'none'), its
-- runner (anw_runner_heartbeat) and the cloud (anw__cloud_claim) while paused;
-- the runner hears both changes on Realtime, so delegated_identities joins
-- the publication here.
-- AC20: removing a member revokes their D.I. in that workspace; account
-- erasure (PRIV-2b's account_erase_workspace_data) removes the person's D.I.s
-- everywhere, and with them (ON DELETE CASCADE) their proposals, questions,
-- leases, wakes, runner presence and cloud trigger, and forgets them as the
-- asker of another D.I.'s wake.
-- The export gets anw_export: the caller's own D.I.s in a workspace with what
-- they hold, never a cloud trigger's URL path or token.
--
-- Re-runnable: CREATE OR REPLACE, DROP … IF EXISTS, guarded publication add,
-- and recut steps that skip a body already cut.

-- ── The cascade ─────────────────────────────────────────────────────────────

-- Stops and cleans up everything a revoked D.I. holds. Internal: the revoke
-- trigger below calls it; every write is scoped to the one D.I.
CREATE OR REPLACE FUNCTION public.anw__di_stop(p_di_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  VOLATILE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di public.delegated_identities;
  v_name text;
  r record;
BEGIN
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = p_di_id;
  IF v_di.id IS NULL THEN
    RETURN;
  END IF;
  v_name := public.anw__di_name(v_di.principal_id, v_di.workspace_id);

  -- Every bound key stops for good.
  UPDATE public.workspace_api_keys SET revoked_at = now()
   WHERE di_id = v_di.id AND revoked_at IS NULL;

  -- Its leases end now.
  UPDATE public.anw_leases SET released_at = now()
   WHERE di_id = v_di.id AND released_at IS NULL;

  -- Its pending proposals are cancelled, and their approval messages say so.
  FOR r IN
    UPDATE public.anw_proposals
       SET state = 'cancelled', decided_at = now(), updated_at = now(),
           error = v_name || ' was revoked, so nothing was applied.'
     WHERE di_id = v_di.id AND state = 'pending'
    RETURNING message_id
  LOOP
    PERFORM public.anw__mark_message(r.message_id, 'cancelled');
  END LOOP;

  -- Its open questions are cancelled; their cards re-read.
  FOR r IN
    UPDATE public.anw_questions SET state = 'cancelled', updated_at = now()
     WHERE di_id = v_di.id AND state = 'open'
    RETURNING message_id
  LOOP
    PERFORM public.anw__question_touch(r.message_id);
  END LOOP;

  -- Its waiting and running wakes end; no runner or cloud takes them.
  UPDATE public.anw_wakes SET done_at = now(), outcome = 'revoked', updated_at = now()
   WHERE di_id = v_di.id AND done_at IS NULL;

  -- The runner is gone and the cloud fallback with it (the token too).
  DELETE FROM public.anw_runner_presence WHERE di_id = v_di.id;
  DELETE FROM public.anw_cloud_triggers WHERE di_id = v_di.id;
END;
$$;

COMMENT ON FUNCTION public.anw__di_stop(uuid) IS
  'ANW-14 (AC6): a revoked D.I. stops at once: bound keys revoked, leases released, pending proposals and open questions cancelled, wakes ended (outcome revoked), runner presence and cloud trigger deleted. Internal: the revoke trigger only.';

REVOKE ALL ON FUNCTION public.anw__di_stop(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_stop(uuid) TO service_role;

-- Every way a D.I. becomes revoked (the op, member removal) runs the cascade.
CREATE OR REPLACE FUNCTION public.anw__di_revoked()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  PERFORM public.anw__di_stop(NEW.id);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.anw__di_revoked() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_revoked() TO service_role;

DROP TRIGGER IF EXISTS anw_di_revoked ON public.delegated_identities;
CREATE TRIGGER anw_di_revoked AFTER UPDATE OF state ON public.delegated_identities
  FOR EACH ROW WHEN (NEW.state = 'revoked' AND OLD.state IS DISTINCT FROM 'revoked')
  EXECUTE FUNCTION public.anw__di_revoked();

-- ── Leaving ─────────────────────────────────────────────────────────────────

-- A member removed from a workspace: their live D.I. there is revoked. An
-- account deletion or a workspace deletion also deletes the membership; then
-- the profile or the workspace is already gone and the cascade erases the D.I.
-- itself, so this stays out of its way.
CREATE OR REPLACE FUNCTION public.anw__member_removed()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = OLD.user_id)
     OR NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) THEN
    RETURN NULL;
  END IF;
  UPDATE public.delegated_identities
     SET state = 'revoked', revoked_at = now(), updated_at = now()
   WHERE workspace_id = OLD.workspace_id AND principal_id = OLD.user_id AND state <> 'revoked';
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.anw__member_removed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__member_removed() TO service_role;

DROP TRIGGER IF EXISTS anw_member_removed ON public.workspace_members;
CREATE TRIGGER anw_member_removed AFTER DELETE ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION public.anw__member_removed();

-- ── Realtime: the runner stops on pause and revoke ──────────────────────────

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                      WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                        AND tablename = 'delegated_identities') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.delegated_identities;
  END IF;
END;
$do$;

-- Every published table refuses app tokens (20261022230000_app_token_lockout.sql):
-- Realtime reads through each subscriber's RLS, so it takes the restrictive policy.
DROP POLICY IF EXISTS app_tokens_refused ON public.delegated_identities;
CREATE POLICY app_tokens_refused ON public.delegated_identities AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.request_app_client_id()) IS NULL)
  WITH CHECK ((SELECT public.request_app_client_id()) IS NULL);

-- ── Erasure (PRIV-2b), changed in place from its live body ─────────────────

CREATE OR REPLACE FUNCTION pg_temp.recut(p_fn regprocedure, p_old text, p_new text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_def text := pg_get_functiondef(p_fn);
BEGIN
  -- Already cut (a re-run): the new text may contain the old, so look for it first.
  IF position(p_new IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(p_old IN v_def) = 0 THEN
    RAISE EXCEPTION '% isn''t the body this migration expects; redefine it by hand.', p_fn;
  END IF;
  EXECUTE replace(v_def, p_old, p_new);
END;
$$;

SELECT pg_temp.recut('public.account_erase_workspace_data(uuid, boolean)'::regprocedure,
$o$  v_search_recents integer;
$o$,
$n$  v_search_recents integer;
  v_anw_dis uuid[];
  v_anw jsonb;
$n$);
SELECT pg_temp.recut('public.account_erase_workspace_data(uuid, boolean)'::regprocedure,
$o$  SELECT count(*) INTO v_search_recents FROM public.search_recents x WHERE x.user_id = p_user;
$o$,
$n$  SELECT count(*) INTO v_search_recents FROM public.search_recents x WHERE x.user_id = p_user;
  -- ANW-14: their D.I.s in every workspace, and what those hold.
  SELECT coalesce(array_agg(d.id), '{}') INTO v_anw_dis
    FROM public.delegated_identities d WHERE d.principal_id = p_user;
  v_anw := jsonb_build_object(
    'anw_dis_deleted', cardinality(v_anw_dis),
    'anw_proposals_deleted', (SELECT count(*) FROM public.anw_proposals x WHERE x.di_id = ANY (v_anw_dis)),
    'anw_questions_deleted', (SELECT count(*) FROM public.anw_questions x WHERE x.di_id = ANY (v_anw_dis)),
    'anw_leases_deleted', (SELECT count(*) FROM public.anw_leases x WHERE x.di_id = ANY (v_anw_dis)),
    'anw_wakes_deleted', (SELECT count(*) FROM public.anw_wakes x WHERE x.di_id = ANY (v_anw_dis)),
    'anw_cloud_triggers_deleted', (SELECT count(*) FROM public.anw_cloud_triggers x WHERE x.di_id = ANY (v_anw_dis)));
$n$);
SELECT pg_temp.recut('public.account_erase_workspace_data(uuid, boolean)'::regprocedure,
$o$  ) || jsonb_build_object('search_recents_deleted', v_search_recents);$o$,
$n$  ) || jsonb_build_object('search_recents_deleted', v_search_recents) || v_anw;$n$);
SELECT pg_temp.recut('public.account_erase_workspace_data(uuid, boolean)'::regprocedure,
$o$  DELETE FROM public.search_recents x WHERE x.user_id = p_user;
$o$,
$n$  DELETE FROM public.search_recents x WHERE x.user_id = p_user;
  -- ANW-14: another D.I.'s wakes forget them as the asker; their own D.I.s go,
  -- and with them (ON DELETE CASCADE) proposals, questions, leases, wakes,
  -- runner presence and the cloud trigger.
  UPDATE public.anw_wakes x
     SET asked_by = CASE WHEN x.asked_by = p_user THEN NULL ELSE x.asked_by END,
         asked_by_di = CASE WHEN x.asked_by_di = ANY (v_anw_dis) THEN NULL ELSE x.asked_by_di END,
         messages = coalesce((SELECT jsonb_agg(CASE WHEN m ->> 'asked_by' = p_user::text
                                                      OR m ->> 'asked_by_di' = ANY (v_anw_dis::text[])
                                                    THEN m || '{"asked_by": null, "asked_by_di": null}'::jsonb
                                                    ELSE m END ORDER BY ord)
                                FROM jsonb_array_elements(x.messages) WITH ORDINALITY AS e(m, ord)), '[]'::jsonb)
   WHERE (x.asked_by = p_user OR x.asked_by_di = ANY (v_anw_dis)
          OR x.messages @> jsonb_build_array(jsonb_build_object('asked_by', p_user)))
     AND NOT (x.di_id = ANY (v_anw_dis));
  DELETE FROM public.delegated_identities x WHERE x.id = ANY (v_anw_dis);
  -- ANW-14: the trail keeps what their D.I.s did, without their name: a D.I.'s
  -- rows lose "D.I. <name>" and the person id, an approval of its proposal
  -- loses the proposer's label, and a run they asked for loses "asked by".
  UPDATE public.module_activity a
     SET actor_label = CASE
           WHEN a.actor_type = 'di' AND a.actor_id = ANY (v_anw_dis) THEN NULL
           WHEN a.payload -> 'asked_by' ->> 'person_id' = p_user::text
             THEN nullif(split_part(a.actor_label, ' · asked by ', 1), '')
           ELSE a.actor_label END,
         payload = CASE WHEN a.payload ->> 'di_person_id' = p_user::text
                        THEN a.payload - 'di_person_id' - 'proposed_by_label' ELSE a.payload END
                   - CASE WHEN a.payload -> 'asked_by' ->> 'person_id' = p_user::text
                          THEN 'asked_by' ELSE '' END
   WHERE a.workspace_id <> ALL (v_owned)
     AND ((a.actor_type = 'di' AND a.actor_id = ANY (v_anw_dis))
          OR a.payload ->> 'di_person_id' = p_user::text
          OR a.payload -> 'asked_by' ->> 'person_id' = p_user::text);
$n$);

REVOKE ALL ON FUNCTION public.account_erase_workspace_data(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_erase_workspace_data(uuid, boolean) TO service_role;

-- ── Export ──────────────────────────────────────────────────────────────────

-- The caller's own D.I.s in a workspace (revoked ones too) with their
-- proposals, questions, leases and wakes, for Settings → Export. A cloud
-- trigger shows as saved and its host only. Members only. Not gated on the
-- ANW switch: people can always export their own data, so anw_gate.test.sql
-- lists it as the one exception.
CREATE OR REPLACE FUNCTION public.anw_export(p_workspace_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
BEGIN
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('delegated_identities', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', d.id, 'mandate', d.mandate, 'state', d.state,
             'requests_from_others', d.requests_from_others, 'hands_off', d.hands_off,
             'settings', d.settings, 'created_at', d.created_at, 'revoked_at', d.revoked_at,
             'cloud_trigger', (SELECT jsonb_build_object('host', substring(t.url FROM '^https://([^/]+)'),
                                                         'created_at', t.created_at)
                                 FROM public.anw_cloud_triggers t WHERE t.di_id = d.id),
             'proposals', coalesce((SELECT jsonb_agg(jsonb_build_object(
                             'id', p.id, 'op_name', p.op_name, 'args', p.args, 'entity_type', p.entity_type,
                             'entity_id', p.entity_id, 'reason', p.reason, 'state', p.state,
                             'error', p.error, 'created_at', p.created_at, 'decided_at', p.decided_at)
                             ORDER BY p.created_at, p.id)
                             FROM public.anw_proposals p WHERE p.di_id = d.id), '[]'::jsonb),
             'questions', coalesce((SELECT jsonb_agg(jsonb_build_object(
                             'id', q.id, 'question', q.question, 'options', q.options, 'state', q.state,
                             'answer', q.answer, 'entity_type', q.entity_type, 'entity_id', q.entity_id,
                             'created_at', q.created_at, 'answered_at', q.answered_at)
                             ORDER BY q.created_at, q.id)
                             FROM public.anw_questions q WHERE q.di_id = d.id), '[]'::jsonb),
             'leases', coalesce((SELECT jsonb_agg(jsonb_build_object(
                             'entity_type', l.entity_type, 'entity_id', l.entity_id, 'taken_at', l.taken_at,
                             'expires_at', l.expires_at, 'released_at', l.released_at)
                             ORDER BY l.taken_at, l.id)
                             FROM public.anw_leases l WHERE l.di_id = d.id), '[]'::jsonb),
             'wakes', coalesce((SELECT jsonb_agg(jsonb_build_object(
                             'id', w.id, 'reason', w.reason, 'created_at', w.created_at,
                             'done_at', w.done_at, 'outcome', w.outcome)
                             ORDER BY w.created_at, w.id)
                             FROM public.anw_wakes w WHERE w.di_id = d.id), '[]'::jsonb))
           ORDER BY d.created_at, d.id)
      FROM public.delegated_identities d
     WHERE d.workspace_id = p_workspace_id AND d.principal_id = v_me), '[]'::jsonb));
END;
$$;

COMMENT ON FUNCTION public.anw_export(uuid) IS
  'ANW-14: the caller''s own D.I.s in a workspace (revoked too) with proposals, questions, leases and wakes, for the data export. Never a cloud trigger''s token or URL path. Members only; works whether or not ANW is on (a person''s own data).';

REVOKE ALL ON FUNCTION public.anw_export(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_export(uuid) TO authenticated, service_role;
