-- Chat final pass CF-6 (.design/chat-final/SPEC.md §9, "Decided (CF-6, no call)"):
-- reopening a Catch up item clears Later.
--
-- chat__reopen (Undo after Done, chat_op_catchup_reopen) brought an item back
-- with its later_until and later_notified_at kept, so an item put off with
-- Later and then cleared came back still put off until its old time (or with
-- its old "returned" time on top). Reopening now clears both: the item is
-- simply open again, listed and counted at its message's place. A reminder
-- item keeps its time, as chat_op_remind's clear leaves reminders alone.
--
-- The other CF-6 rules are the client's: Catch up's header and "N left" count
-- only items that can ping (catchup/model.ts pingCount), and the bell's chat
-- excerpt formats a date chip (spine/activity.ts chatExcerptText).
--
-- Builds on the live body from 20261017113000_chat_v2_later.sql (the latest
-- definition); the guard refuses if a newer one has replaced it.

DO $do$
DECLARE
  v_src text := (SELECT prosrc FROM pg_proc WHERE oid = 'public.chat__reopen(uuid, uuid[])'::regprocedure);
BEGIN
  IF v_src IS NULL
     OR position('SET done_at = NULL, done_how = NULL' IN v_src) = 0
     OR position('k.done_how <> ''closed''' IN v_src) = 0 THEN
    RAISE EXCEPTION 'chat__reopen is not the body this migration builds on (20261017113000); rebase it on the live one.';
  END IF;
END;
$do$;

CREATE OR REPLACE FUNCTION public.chat__reopen(p_user uuid, p_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_n integer;
BEGIN
  WITH cand AS (
    SELECT k.id, k.reason, k.channel_id, k.chain_root_id,
           coalesce(m.created_at, k.created_at) AS at, coalesce(m.id, k.id) AS tie
      FROM public.chat_catchup k
      LEFT JOIN public.chat_messages m ON m.id = k.message_id
     WHERE k.user_id = p_user AND k.id = ANY (coalesce(p_ids, '{}'::uuid[]))
       AND k.done_at IS NOT NULL AND k.done_how <> 'closed'
       AND (public.chat__can_read_channel_as(k.channel_id, p_user)
            OR (k.reason = 'removed' AND k.message_id IS NULL
                AND public.chat__reads_workspace(k.workspace_id, p_user)))
       AND NOT (k.reason = 'reply' AND EXISTS (
             SELECT 1 FROM public.chat_chain_mutes cm
              WHERE cm.user_id = p_user AND cm.root_id = k.chain_root_id))
  ), grouped AS (
    SELECT DISTINCT ON (c.reason, coalesce(c.chain_root_id, c.channel_id))
           c.id, c.reason, c.channel_id, c.chain_root_id, c.at, c.tie
      FROM cand c
     WHERE c.reason IN ('reply', 'every_message')
     ORDER BY c.reason, coalesce(c.chain_root_id, c.channel_id), c.at DESC, c.tie DESC
  ), pick AS (
    SELECT c.id FROM cand c WHERE c.reason NOT IN ('reply', 'every_message')
    UNION ALL
    SELECT g.id FROM grouped g
     WHERE NOT EXISTS (
       SELECT 1 FROM public.chat_catchup o
         LEFT JOIN public.chat_messages om ON om.id = o.message_id
        WHERE o.user_id = p_user AND o.reason = g.reason AND o.id <> g.id
          AND CASE WHEN g.reason = 'reply' THEN o.chain_root_id = g.chain_root_id
                   ELSE o.channel_id = g.channel_id END
          AND (o.done_at IS NULL
               OR (coalesce(om.created_at, o.created_at), coalesce(om.id, o.id)) > (g.at, g.tie)))
  ), opened AS (
    -- CF-6: reopening clears Later; the item is open again, not put off. A
    -- reminder keeps its time: that's what it is (as chat_op_remind's clear).
    UPDATE public.chat_catchup k
       SET done_at = NULL, done_how = NULL,
           later_until = CASE WHEN k.reason = 'reminder' THEN k.later_until END,
           later_notified_at = CASE WHEN k.reason = 'reminder' THEN k.later_notified_at END
      FROM pick
     WHERE k.id = pick.id
    RETURNING k.activity_id
  ), shown AS (
    UPDATE public.notification_state ns
       SET dismissed_at = NULL
      FROM opened o
     WHERE ns.user_id = p_user AND ns.activity_id = o.activity_id AND ns.dismissed_at IS NOT NULL
    RETURNING 1
  )
  SELECT count(*)::int INTO v_n FROM opened;
  RETURN v_n;
END;
$function$;

-- Grants as before (20261017113000): server-only, Undo's helper.
DO $$
BEGIN
  REVOKE ALL ON FUNCTION public.chat__reopen(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat__reopen(uuid, uuid[]) TO service_role;
  IF has_function_privilege('authenticated', 'public.chat__reopen(uuid, uuid[])', 'EXECUTE')
     OR has_function_privilege('anon', 'public.chat__reopen(uuid, uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'Grants on chat__reopen are not as intended.';
  END IF;
END;
$$;
