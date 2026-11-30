-- Security (anw-question-scope): anw_question returned a question's text,
-- options and answer to any API key in the workspace, checking only
-- membership and the ANW switch, so a key without Chat: View read the text of
-- questions posted in chat. Redefined from its latest body
-- (20261201060000_anw_questions.sql), as 20261201070000_anw_threads_key_scope.sql
-- did for anw_threads_for_me: through an API key it now refuses below Chat:
-- View (in chat__key_actor's words), and the question names its item (type,
-- id, title) only when the key holds View on that item's module; otherwise
-- it's about nothing. A signed-in person's read is unchanged, plus the item's
-- title. Grants re-stated.

-- Refuse on a database without the body this builds on.
DO $do$
BEGIN
  IF to_regprocedure('public.anw_question(uuid, uuid)') IS NULL
     OR to_regprocedure('public.anw__question_json(public.anw_questions)') IS NULL
     OR position('anw__question_json' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.anw_question(uuid, uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'anw_question from 20261201060000_anw_questions.sql is missing: apply it first.';
  END IF;
END
$do$;

-- anw_question(ws, id): for a key, its D.I.'s question, or one its person
-- asked or was asked. One answer for missing and not yours.
CREATE OR REPLACE FUNCTION public.anw_question(p_workspace_id uuid, p_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_di uuid := public.perm_di_id();
  v_key uuid := public.module_api_key_id();
  v_types text[] := ARRAY['task', 'bucket', 'note', 'event'];
  v_q public.anw_questions;
  v_title text;
BEGIN
  -- Membership first: a non-member doesn't learn whether ANW is on.
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not a member of this workspace.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(p_workspace_id);
  IF v_key IS NOT NULL THEN
    -- A key answers only in its own workspace, and the question is chat text:
    -- Chat: View (capped by its creator and its D.I.'s mandate), as chat__key_actor.
    IF NOT EXISTS (
         SELECT 1 FROM public.workspace_api_keys k
          WHERE k.id = v_key AND k.workspace_id = p_workspace_id AND k.revoked_at IS NULL
            AND (k.expires_at IS NULL OR k.expires_at > now())) THEN
      RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
    END IF;
    IF public.module_api_key_scope(p_workspace_id, 'chat', 'chat') NOT IN ('view', 'edit') THEN
      RAISE EXCEPTION 'This API key can''t read chat — give it Chat: View in Workspace settings → API keys.'
        USING ERRCODE = '42501';
    END IF;
    -- The question names its item only for types of modules the key holds View on.
    v_types := ARRAY(
      SELECT x FROM unnest(v_types) AS x
       WHERE public.module_api_key_scope(p_workspace_id,
               CASE x WHEN 'note' THEN 'notes' WHEN 'event' THEN 'calendar' ELSE 'tasks' END,
               CASE x WHEN 'note' THEN 'notes' WHEN 'event' THEN 'calendar' ELSE 'tasks' END) IN ('view', 'edit'));
  END IF;
  SELECT * INTO v_q FROM public.anw_questions q
   WHERE q.id = p_id AND q.workspace_id = p_workspace_id
     AND (q.di_id = v_di OR q.asked_by = v_me OR q.addressed_to = v_me)
     AND (q.entity_id IS NULL
          OR coalesce(public.perm_can_see_entity(p_workspace_id, q.entity_type, q.entity_id), false));
  IF v_q.id IS NULL THEN
    RAISE EXCEPTION 'That question isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  IF v_q.entity_id IS NOT NULL AND NOT (v_q.entity_type = ANY (v_types)) THEN
    RETURN public.anw__question_json(v_q)
      || jsonb_build_object('entity_type', NULL, 'entity_id', NULL, 'entity_title', NULL);
  END IF;
  IF v_q.entity_id IS NOT NULL THEN
    SELECT coalesce(
             (SELECT en.label FROM public.entities en
               WHERE en.workspace_id = p_workspace_id AND en.entity_type = v_q.entity_type
                 AND en.entity_id = v_q.entity_id),
             CASE WHEN v_q.entity_type = 'task' THEN (SELECT t.title FROM public.tasks t WHERE t.id = v_q.entity_id) END)
      INTO v_title;
  END IF;
  RETURN public.anw__question_json(v_q) || jsonb_build_object('entity_title', v_title);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_question(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_question(uuid, uuid) TO authenticated, service_role;
