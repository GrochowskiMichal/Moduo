-- The trail names only this workspace's key or D.I. (cross-workspace leak fix).
--
-- 20261013268000_agents_privacy_fix.sql made module_activity_log name a key only when the key
-- belongs to the workspace the row is written into ("a key of another workspace is never
-- named in this one's trail", supabase/tests/agents_privacy.test.sql). ANW-3's
-- 20261130210000_anw_binding_attribution.sql redefined the function from the body before that
-- fix, so a key of another workspace again wrote its name and its person's name into this
-- workspace's trail, and its new D.I. branch named a D.I. of another workspace the same way.
-- This puts the workspace check back on the key and adds it to the D.I.
--
-- Re-runnable (CREATE OR REPLACE). Reaches prod only through a release's `supabase` job, after a
-- founder approves the supabase-production environment (SF-2).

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
