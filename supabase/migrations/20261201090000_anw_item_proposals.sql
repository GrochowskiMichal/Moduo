-- ANW-9 (specs/anw-v1.md AC12): the item's line to its approval message.
--
-- anw_item_proposals(ws, type, id): the pending proposals on one item, newest
-- first, with the message each one posted in the D.I. channel, for whoever can
-- see the item. The task panel draws "D.I. <name> proposes a change" from it
-- and opens the message. Read-only, one answer (empty) for missing and hidden.
-- Additive and re-runnable.

SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
  IF to_regprocedure('public.anw_proposal(uuid, uuid)') IS NULL
     OR to_regprocedure('public.anw__di_name(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'ANW-8 (20261201050000) is not applied; apply it first.';
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.anw_item_proposals(p_workspace_id uuid, p_entity_type text, p_entity_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  -- anw_proposals.entity_type: only tasks are proposed today (ANW-10 adds events).
  IF p_entity_type IS DISTINCT FROM 'task' OR p_entity_id IS NULL
     OR public.perm_actor_id() IS NULL
     OR public.tasks_module_permission(p_workspace_id) = 'none'
     OR NOT coalesce(public.perm_can_see_entity(p_workspace_id, p_entity_type, p_entity_id), false) THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', p.id,
             'di_id', p.di_id,
             'di_name', public.anw__di_name(d.principal_id, d.workspace_id),
             'message_id', p.message_id,
             'channel_id', m.channel_id,
             'created_at', p.created_at)
           ORDER BY p.created_at DESC, p.id)
      FROM public.anw_proposals p
      JOIN public.delegated_identities d ON d.id = p.di_id
      JOIN public.chat_messages m ON m.id = p.message_id AND m.deleted_at IS NULL
     WHERE p.workspace_id = p_workspace_id
       AND p.entity_type = p_entity_type
       AND p.entity_id = p_entity_id
       AND p.state = 'pending'), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_item_proposals(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_item_proposals(uuid, text, uuid) TO authenticated, service_role;
