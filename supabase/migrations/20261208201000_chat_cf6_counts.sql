-- Chat final pass CF-6 (.design/chat-final/SPEC.md §9, "Decided (CF-6, no call)"):
-- reopening a Catch up item clears Later.
--
-- Catch up's Undo after Done (chat_op_catchup_reopen, through chat__reopen)
-- brought an item back with its later_until and later_notified_at kept, so an
-- item put off with Later and then cleared came back still put off until its
-- old time (or with its old "returned" time on top). Undo now clears both: the
-- item is simply open again, listed and counted at its message's place. A
-- reminder keeps its time, as chat_op_remind's clear leaves reminders alone.
--
-- Only this op changes. chat__reopen's other callers (Mark unread reopening
-- what reading closed, and the bell's undismiss) keep an item's Later: there
-- the person didn't take it back from Later themselves.
--
-- The other CF-6 rules are the client's: Catch up's header and "N left" count
-- only items that can ping (catchup/model.ts pingCount), and the bell's chat
-- excerpt formats a date chip (spine/activity.ts chatExcerptText).
--
-- Builds on the live body from 20261017106000_chat_v2_catchup.sql (the latest
-- definition); the guard refuses if a newer one has replaced it.

DO $do$
DECLARE
  v_src text := (SELECT prosrc FROM pg_proc WHERE oid = 'public.chat_op_catchup_reopen(uuid[])'::regprocedure);
BEGIN
  IF v_src IS NULL
     OR position('RETURN public.chat__reopen(auth.uid(), p_item_ids);' IN v_src) = 0
        AND position('v_n := public.chat__reopen(auth.uid(), p_item_ids);' IN v_src) = 0 THEN
    RAISE EXCEPTION 'chat_op_catchup_reopen is not the body this migration builds on (20261017106000); rebase it on the live one.';
  END IF;
END;
$do$;

CREATE OR REPLACE FUNCTION public.chat_op_catchup_reopen(p_item_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  IF cardinality(coalesce(p_item_ids, '{}'::uuid[])) > 1000 THEN
    RAISE EXCEPTION 'Up to 1,000 items at a time.' USING ERRCODE = '22023';
  END IF;
  v_n := public.chat__reopen(auth.uid(), p_item_ids);
  -- CF-6: what Undo brought back is open again, not put off (a reminder keeps its time).
  UPDATE public.chat_catchup k
     SET later_until = NULL, later_notified_at = NULL
   WHERE k.user_id = auth.uid() AND k.id = ANY (p_item_ids)
     AND k.done_at IS NULL AND k.reason <> 'reminder'
     AND (k.later_until IS NOT NULL OR k.later_notified_at IS NOT NULL);
  RETURN v_n;
END;
$function$;

-- Grants as before (20261017106000): signed-in people and the service role, never anon.
DO $$
BEGIN
  REVOKE ALL ON FUNCTION public.chat_op_catchup_reopen(uuid[]) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.chat_op_catchup_reopen(uuid[]) TO authenticated, service_role;
  IF has_function_privilege('anon', 'public.chat_op_catchup_reopen(uuid[])', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.chat_op_catchup_reopen(uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'Grants on chat_op_catchup_reopen are not as intended: signed-in people, never anon.';
  END IF;
END;
$$;
