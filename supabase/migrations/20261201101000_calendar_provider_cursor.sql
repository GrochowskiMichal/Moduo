-- Calendar sync reads the provider's change feed (macro-calendar-change-feed).
-- Each synced account keeps a provider cursor: per provider calendar, Google's
-- nextSyncToken or Graph's deltaLink and the range the snapshot that minted it
-- enumerated (JSON, written and read only by the sync; see
-- supabase/functions/_shared/calendar-feed.ts). Its own column: sync_token
-- already carries the CalDAV/ICS connection descriptor.
--
--   calendar_accounts.provider_cursor  new column, NULL = take a full snapshot
--   calendar_op_account_cursor         stores it, for the caller's own live account
--
-- The sync stores the cursor only after the mirror write it belongs to, so a
-- failed mirror replays the same changes next time (the mirror op is idempotent).
-- Test: supabase/tests/calendar_provider_cursor.test.sql. Re-runnable.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.calendar_accounts ADD COLUMN IF NOT EXISTS provider_cursor text;

CREATE OR REPLACE FUNCTION public.calendar_op_account_cursor(
  p_workspace_id uuid,
  p_account_id uuid,
  p_cursor text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.calendar_op__guard(p_workspace_id);
  -- Only the connecting user syncs an account (calendar_op_mirror_events checks
  -- the same); a removed account keeps no cursor to carry on from.
  -- An oversized cursor isn't kept: the next sync takes a full snapshot instead.
  UPDATE public.calendar_accounts
     SET provider_cursor = CASE WHEN length(p_cursor) <= 262144 THEN NULLIF(p_cursor, '') END
   WHERE id = p_account_id
     AND workspace_id = p_workspace_id
     AND owner_id = auth.uid()
     AND deleted_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.calendar_op_account_cursor(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calendar_op_account_cursor(uuid, uuid, text) TO authenticated, service_role;
