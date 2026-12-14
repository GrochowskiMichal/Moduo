-- Calendar sync reads the provider's change feed (macro-calendar-change-feed).
-- Each synced account keeps a provider cursor: per provider calendar, Google's
-- nextSyncToken or Graph's deltaLink and the range the snapshot that minted it
-- enumerated (JSON, written and read only by the sync; see
-- supabase/functions/_shared/calendar-feed.ts). Its own column: sync_token
-- already carries the CalDAV/ICS connection descriptor.
--
--   calendar_accounts.provider_cursor  new column, NULL = take a full snapshot
--   calendar_op_account_cursor         stores it, for the caller's own live account
--   calendar_op_mirror_removals        tombstones what a feed reports gone, on the
--                                      calendar that reported it (Google reuses one
--                                      event id across a login's calendars)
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

-- A feed's removals the app hasn't loaded, as [{ calendarId, id }]: the row with
-- that external id, or the instances of the repeat with that id, on that calendar
-- only. Tombstoned as calendar_op_mirror_events tombstones. Answers the count.
CREATE OR REPLACE FUNCTION public.calendar_op_mirror_removals(
  p_workspace_id uuid,
  p_account_id uuid,
  p_removals jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a public.calendar_accounts;
  r jsonb;
  v_id uuid;
  v_removed integer := 0;
BEGIN
  PERFORM public.calendar_op__guard(p_workspace_id);
  SELECT * INTO a FROM public.calendar_accounts
    WHERE id = p_account_id AND workspace_id = p_workspace_id AND deleted_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Calendar account not found in this workspace.';
  END IF;
  IF a.owner_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the connecting user can sync this account.';
  END IF;
  IF p_removals IS NULL OR jsonb_typeof(p_removals) <> 'array' THEN
    RETURN 0;
  END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(p_removals) LOOP
    -- An entry without both keys names nothing: never a wider match.
    CONTINUE WHEN jsonb_typeof(r) <> 'object'
      OR NULLIF(r->>'calendarId', '') IS NULL OR NULLIF(r->>'id', '') IS NULL;
    FOR v_id IN
      UPDATE public.calendar_events AS ce
         SET deleted_at = now(), updated_at = now()
       WHERE ce.source_account_id = a.id
         AND ce.calendar_id = r->>'calendarId'
         AND (ce.external_event_id = r->>'id' OR ce.external_series_id = r->>'id')
         AND ce.deleted_at IS NULL
      RETURNING ce.id
    LOOP
      PERFORM public.entities_op_tombstone(p_workspace_id, 'event', v_id);
      v_removed := v_removed + 1;
    END LOOP;
  END LOOP;
  RETURN v_removed;
END;
$$;

REVOKE ALL ON FUNCTION public.calendar_op_mirror_removals(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calendar_op_mirror_removals(uuid, uuid, jsonb) TO authenticated, service_role;
