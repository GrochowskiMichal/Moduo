-- Calendars stay synced with nobody's app open (booking-live-availability).
-- pg_cron calls the calendar-sync Edge Function every 5 minutes; it claims a
-- capped batch of due accounts the server holds a credential for (Google and
-- Outlook tokens, a CalDAV password or ICS address the host gave for live
-- availability),
-- reads each one's change feed (macro-calendar-change-feed), CalDAV window or ICS feed,
-- and writes through the app's own mirror ops as the account's owner.
-- Logic and tests: supabase/functions/_shared/calendar-server-sync.ts.
--
--   calendar_server_sync          the server's own per-account state (claim
--                                 lease, last run, last error). Its own table, so
--                                 a claim never stamps calendar_accounts or wakes
--                                 the app's Realtime. Service role only.
--   calendar__caldav_key          a CalDAV row's credential key (server and
--                                 username), as _shared/caldav.ts caldavCredentialKey
--   calendar_sync__claim          due accounts, FOR UPDATE SKIP LOCKED, under a lease
--   calendar_sync__write          the mirror write as the owner, only if the cursor
--                                 is still the claimed one; the cursor moves with it
--   calendar_sync__finish         a run that wrote nothing: skipped, error, reauth
--   calendar_sync__kick           pg_cron's call (Vault holds the URL and secret)
--   calendar_accounts_forget_caldav  removing the last CalDAV calendar on a server
--                                 deletes its stored password
--
-- A failed server run never flips calendar_accounts.status to error (the app
-- reports its own failures there; two writers would flap it): it is noted in
-- calendar_server_sync. A refused sign-in or password marks the account reauth.
--
-- Deploy: this migration, then the calendar-sync function with the function
-- secret CALENDAR_SYNC_SECRET; then Vault secrets calendar_sync_url (the
-- function's URL) and calendar_sync_secret (the same value). Without them the
-- kick does nothing. Test: supabase/tests/calendar_server_sync.test.sql.
-- Re-runnable.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.calendar_server_sync (
  account_id uuid PRIMARY KEY REFERENCES public.calendar_accounts(id) ON DELETE CASCADE,
  claimed_until timestamptz,
  synced_at timestamptz,
  error text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.calendar_server_sync ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.calendar_server_sync FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.calendar_server_sync TO service_role;

CREATE OR REPLACE FUNCTION public.calendar__caldav_key(p_sync_token text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  d jsonb;
  v_server text;
  v_user text;
  m text[];
BEGIN
  BEGIN
    d := p_sync_token::jsonb;
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;
  IF d IS NULL OR jsonb_typeof(d) <> 'object' OR (d->>'kind') IS DISTINCT FROM 'caldav' THEN
    RETURN NULL;
  END IF;
  v_server := btrim(coalesce(d->>'serverUrl', ''));
  v_user := coalesce(d->>'username', '');
  IF v_server = '' OR v_user = '' THEN
    RETURN NULL;
  END IF;
  m := regexp_match(v_server, '^([a-zA-Z][a-zA-Z0-9+.-]*://[^/?#]+)([^?#]*)');
  IF m IS NULL THEN
    RETURN v_server || '|' || v_user;
  END IF;
  RETURN lower(m[1]) || coalesce(nullif(m[2], ''), '/') || '|' || v_user;
END;
$$;

REVOKE ALL ON FUNCTION public.calendar__caldav_key(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calendar__caldav_key(text) TO service_role;

CREATE OR REPLACE FUNCTION public.calendar_sync__claim(p_limit integer, p_lease_seconds integer, p_min_age_seconds integer)
RETURNS TABLE (id uuid, workspace_id uuid, owner_id uuid, provider text, external_id text,
               provider_cursor text, sync_token text, time_zone text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  -- Row locks only (no write to calendar_accounts). Two overlapping runs can
  -- rarely take one account: the cursor check makes the second write superseded.
  SELECT array_agg(d.id) INTO v_ids FROM (
    SELECT a.id
      FROM public.calendar_accounts a
      LEFT JOIN public.calendar_server_sync s ON s.account_id = a.id
     WHERE a.deleted_at IS NULL
       AND a.provider IN ('google', 'microsoft', 'caldav', 'ics')
       AND a.status IS DISTINCT FROM 'reauth'
       AND (s.claimed_until IS NULL OR s.claimed_until < now())
       -- Synced by anyone (the app or this) in the last few minutes: not due.
       AND (a.last_sync_at IS NULL OR a.last_sync_at < now() - make_interval(secs => p_min_age_seconds))
       AND (s.synced_at IS NULL OR s.synced_at < now() - make_interval(secs => p_min_age_seconds))
       AND EXISTS (
         SELECT 1 FROM public.user_integrations ui
          WHERE ui.user_id = a.owner_id::text
            AND ui.refresh_token_enc IS NOT NULL
            AND ((a.provider = 'google' AND ui.provider = 'google_calendar'
                  AND (lower(ui.account_key) = lower(split_part(a.external_id, ':', 2)) OR ui.account_key = ''))
              OR (a.provider = 'microsoft' AND ui.provider = 'microsoft_calendar'
                  AND lower(ui.account_key) = lower(substr(a.external_id, length('outlook:') + 1)))
              OR (a.provider = 'caldav' AND ui.provider = 'caldav'
                  AND ui.account_key = public.calendar__caldav_key(a.sync_token))
              OR (a.provider = 'ics' AND ui.provider = 'ics' AND ui.account_key = a.external_id)))
     ORDER BY greatest(coalesce(a.last_sync_at, '-infinity'), coalesce(s.synced_at, '-infinity')), a.id
     LIMIT greatest(coalesce(p_limit, 0), 0)
       FOR UPDATE OF a SKIP LOCKED
  ) d;
  IF v_ids IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.calendar_server_sync AS s (account_id, claimed_until, updated_at)
  SELECT unnest(v_ids), now() + make_interval(secs => p_lease_seconds), now()
  ON CONFLICT (account_id) DO UPDATE SET claimed_until = EXCLUDED.claimed_until, updated_at = now();
  RETURN QUERY
  SELECT a.id, a.workspace_id, a.owner_id, a.provider, a.external_id, a.provider_cursor, a.sync_token,
         (SELECT nullif(up.time_zone, '') FROM public.user_preferences up WHERE up.user_id = a.owner_id)
    FROM public.calendar_accounts a
   WHERE a.id = ANY (v_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.calendar_sync__claim(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calendar_sync__claim(integer, integer, integer) TO service_role;

-- The run's note on an account, and its claim released.
CREATE OR REPLACE FUNCTION public.calendar_sync__note(p_account_id uuid, p_error text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.calendar_server_sync AS s (account_id, claimed_until, synced_at, error, updated_at)
  SELECT a.id, NULL, now(), left(p_error, 500), now() FROM public.calendar_accounts a WHERE a.id = p_account_id
  ON CONFLICT (account_id) DO UPDATE
    SET claimed_until = NULL, synced_at = now(), error = left(p_error, 500), updated_at = now();
$$;

REVOKE ALL ON FUNCTION public.calendar_sync__note(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calendar_sync__note(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.calendar_sync__write(
  p_account_id uuid,
  p_expected_cursor text,
  p_cursor text,
  p_events jsonb,
  p_deleted_external_ids text[],
  p_removals jsonb,
  p_keep_cursor boolean
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a public.calendar_accounts;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
BEGIN
  SELECT * INTO a FROM public.calendar_accounts WHERE id = p_account_id FOR UPDATE;
  IF a.id IS NULL OR a.deleted_at IS NOT NULL THEN
    RETURN 'gone';
  END IF;
  -- The app synced since the claim and stored a newer cursor: its write stands.
  IF a.provider_cursor IS DISTINCT FROM p_expected_cursor THEN
    PERFORM public.calendar_sync__note(a.id, NULL);
    RETURN 'superseded';
  END IF;
  -- The app's own ops, as the account's owner (they check auth.uid() is the
  -- connecting user and that they may still edit Calendar in the workspace).
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', a.owner_id, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', a.owner_id::text, true);
  PERFORM public.calendar_op_mirror_events(a.workspace_id, a.id, coalesce(p_events, '[]'::jsonb),
    coalesce(p_deleted_external_ids, '{}'::text[]));
  IF jsonb_typeof(p_removals) = 'array' AND jsonb_array_length(p_removals) > 0 THEN
    PERFORM public.calendar_op_mirror_removals(a.workspace_id, a.id, p_removals);
  END IF;
  PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  -- The cursor only with its write (as calendar_op_account_cursor stores it).
  UPDATE public.calendar_accounts SET
    provider_cursor = CASE WHEN p_keep_cursor THEN provider_cursor
                           WHEN length(p_cursor) <= 262144 THEN NULLIF(p_cursor, '') END,
    -- As calendar_op_mirror_events itself does: a sync that read the provider clears a reauth.
    status = 'ok',
    last_error = NULL,
    last_sync_at = now(),
    updated_at = now()
   WHERE id = a.id;
  PERFORM public.calendar_sync__note(a.id, NULL);
  RETURN 'written';
END;
$$;

REVOKE ALL ON FUNCTION public.calendar_sync__write(uuid, text, text, jsonb, text[], jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calendar_sync__write(uuid, text, text, jsonb, text[], jsonb, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.calendar_sync__finish(p_account_id uuid, p_outcome text, p_error text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('error', 'reauth', 'skipped') THEN
    RAISE EXCEPTION 'calendar_sync__finish: unknown outcome %', p_outcome;
  END IF;
  PERFORM public.calendar_sync__note(p_account_id, p_error);
  IF p_outcome = 'reauth' THEN
    UPDATE public.calendar_accounts
       SET status = 'reauth', last_error = coalesce(left(p_error, 500), last_error), updated_at = now()
     WHERE id = p_account_id AND deleted_at IS NULL AND status IS DISTINCT FROM 'reauth';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.calendar_sync__finish(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calendar_sync__finish(uuid, text, text) TO service_role;

-- pg_cron's call. Only when Vault holds both the function's URL and its secret
-- (prod sets them at release), so no stack ever calls another's function.
CREATE OR REPLACE FUNCTION public.calendar_sync__kick()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url text;
  v_secret text;
BEGIN
  SELECT s.decrypted_secret INTO v_url FROM vault.decrypted_secrets s WHERE s.name = 'calendar_sync_url';
  SELECT s.decrypted_secret INTO v_secret FROM vault.decrypted_secrets s WHERE s.name = 'calendar_sync_secret';
  IF v_url IS NULL OR v_secret IS NULL OR v_url !~ '^https?://' THEN
    RETURN NULL;
  END IF;
  RETURN net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-calendar-sync-secret', v_secret),
    timeout_milliseconds := 150000
  );
END;
$$;

REVOKE ALL ON FUNCTION public.calendar_sync__kick() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calendar_sync__kick() TO service_role;

-- Removing a CalDAV calendar (or reconnecting it to another server or username)
-- forgets the server's copy of its password once no live calendar of that
-- person uses the same server and username; removing an ICS calendar forgets
-- its address the same way. The desktop
-- keychain copy is the desktop's (caldav-connect.ts removes it).
CREATE OR REPLACE FUNCTION public.calendar_accounts__forget_caldav()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text;
BEGIN
  IF OLD.provider = 'ics' THEN
    -- An ICS feed's address is keyed by the row's feed id.
    IF TG_OP = 'UPDATE' AND (OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NULL) THEN
      RETURN NULL;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.calendar_accounts o
       WHERE o.owner_id = OLD.owner_id AND o.provider = 'ics' AND o.deleted_at IS NULL
         AND o.id <> OLD.id AND o.external_id = OLD.external_id) THEN
      DELETE FROM public.user_integrations
       WHERE user_id = OLD.owner_id::text AND provider = 'ics' AND account_key = OLD.external_id;
    END IF;
    RETURN NULL;
  END IF;
  IF OLD.provider IS DISTINCT FROM 'caldav' THEN
    RETURN NULL;
  END IF;
  -- Removed, or reconnected to another server or username: the old key may go.
  IF TG_OP = 'UPDATE' AND OLD.deleted_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  v_key := public.calendar__caldav_key(OLD.sync_token);
  IF v_key IS NULL THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.deleted_at IS NULL
     AND public.calendar__caldav_key(NEW.sync_token) IS NOT DISTINCT FROM v_key THEN
    RETURN NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.calendar_accounts o
     WHERE o.owner_id = OLD.owner_id AND o.provider = 'caldav' AND o.deleted_at IS NULL
       AND o.id <> OLD.id AND public.calendar__caldav_key(o.sync_token) = v_key) THEN
    RETURN NULL;
  END IF;
  DELETE FROM public.user_integrations
   WHERE user_id = OLD.owner_id::text AND provider = 'caldav' AND account_key = v_key;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.calendar_accounts__forget_caldav() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calendar_accounts__forget_caldav() TO service_role;

DROP TRIGGER IF EXISTS calendar_accounts_forget_caldav ON public.calendar_accounts;
CREATE TRIGGER calendar_accounts_forget_caldav
  AFTER UPDATE OF deleted_at, sync_token OR DELETE ON public.calendar_accounts
  FOR EACH ROW EXECUTE FUNCTION public.calendar_accounts__forget_caldav();

-- cron.schedule with an existing job name replaces that job.
SELECT cron.schedule('calendar-server-sync', '*/5 * * * *', $job$SELECT public.calendar_sync__kick()$job$);
