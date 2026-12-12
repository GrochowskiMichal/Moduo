-- The server keeps calendars synced (booking-live-availability): pg_cron kicks
-- the calendar-sync function, which claims due Google, Outlook and CalDAV
-- accounts it holds a credential for, then writes each through the app's own
-- mirror ops as the account's owner, moving the cursor only if nobody moved it
-- since. A CalDAV password kept for live availability goes when the last
-- calendar that uses it is removed.
--
-- Cast: O owns workspace W. AG: Google with a stored token (due). AF: Google,
-- synced a minute ago by the app (not due). AN: Outlook with no server token.
-- AC: CalDAV with a stored password. AC2: a second CalDAV calendar on the same
-- server. AX: CalDAV on a server with no stored password. AR: Google, revoked.
-- AD: Google, removed. AI: an ICS feed with a stored address; AJ: one without.

SELECT test.person(n) FROM unnest(ARRAY['O', 'K']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Hale & Co');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('W'), test.id('K'), 'member')
ON CONFLICT DO NOTHING;

INSERT INTO public.calendar_accounts (id, workspace_id, owner_id, provider, external_id, display_label, status, last_sync_at, sync_token, provider_cursor, deleted_at) VALUES
  (test.id('AG'), test.id('W'), test.id('O'), 'google', 'google:robin@example.com:robin@example.com', 'Robin', 'ok', now() - interval '20 minutes', NULL, 'cursor-1', NULL),
  (test.id('AF'), test.id('W'), test.id('O'), 'google', 'google:robin@example.com:team', 'Team', 'ok', now() - interval '1 minute', NULL, NULL, NULL),
  (test.id('AN'), test.id('W'), test.id('O'), 'microsoft', 'outlook:robin@example.com', 'Outlook', 'ok', NULL, NULL, NULL, NULL),
  (test.id('AC'), test.id('W'), test.id('O'), 'caldav', 'https://dav.example.com/calendars/robin/work/', 'Work', 'ok', NULL,
    '{"kind":"caldav","serverUrl":"https://dav.example.com/","username":"robin","calendarUrl":"https://dav.example.com/calendars/robin/work/","calendarName":"Work"}', NULL, NULL),
  (test.id('AC2'), test.id('W'), test.id('O'), 'caldav', 'https://dav.example.com/calendars/robin/home/', 'Home', 'ok', NULL,
    '{"kind":"caldav","serverUrl":"https://dav.example.com/","username":"robin","calendarUrl":"https://dav.example.com/calendars/robin/home/","calendarName":"Home"}', NULL, NULL),
  (test.id('AX'), test.id('W'), test.id('O'), 'caldav', 'https://other.example.com/c/', 'Other', 'ok', NULL,
    '{"kind":"caldav","serverUrl":"https://other.example.com/","username":"robin","calendarUrl":"https://other.example.com/c/","calendarName":"Other"}', NULL, NULL),
  (test.id('AI'), test.id('W'), test.id('O'), 'ics', 'Uppa9axJuVpogbYM', 'Team feed', 'ok', NULL, '{"kind":"ics"}', NULL, NULL),
  (test.id('AJ'), test.id('W'), test.id('O'), 'ics', 'noAddressStored0', 'Other feed', 'ok', NULL, '{"kind":"ics"}', NULL, NULL),
  (test.id('AR'), test.id('W'), test.id('O'), 'google', 'google:gone@example.com:gone@example.com', 'Revoked', 'reauth', NULL, NULL, NULL, NULL),
  (test.id('AD'), test.id('W'), test.id('O'), 'google', 'google:robin@example.com:old', 'Old', 'ok', NULL, NULL, NULL, now());

INSERT INTO public.user_integrations (user_id, provider, account_key, access_token_enc, refresh_token_enc) VALUES
  (test.id('O')::text, 'google_calendar', 'robin@example.com', 'enc', 'enc'),
  (test.id('O')::text, 'google_calendar', 'gone@example.com', 'enc', 'enc'),
  (test.id('O')::text, 'caldav', 'https://dav.example.com/|robin', '', 'enc'),
  (test.id('O')::text, 'ics', 'Uppa9axJuVpogbYM', '', 'enc');

INSERT INTO public.calendar_events (id, workspace_id, owner_id, source_account_id, external_event_id, calendar_id, title, start_time, end_time) VALUES
  (test.id('E1'), test.id('W'), test.id('O'), test.id('AG'), 'stale', 'google:robin@example.com:robin@example.com', 'Stale', '2030-01-05T09:00Z', '2030-01-05T10:00Z'),
  (test.id('E2'), test.id('W'), test.id('O'), test.id('AG'), 'far', 'google:robin@example.com:robin@example.com', 'Far', '2031-01-05T09:00Z', '2031-01-05T10:00Z');

-- Runs SQL as the service role (the calendar-sync function).
CREATE FUNCTION pg_temp.as_service(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SET LOCAL ROLE service_role;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'ERROR ' || SQLERRM;
END;
$$;

DO $$
DECLARE
  v text;
  v_claims text;
BEGIN
  -- The shared stack holds other people's accounts: set them aside (rolled back).
  INSERT INTO public.calendar_server_sync (account_id, claimed_until)
  SELECT id, now() + interval '1 hour' FROM public.calendar_accounts WHERE owner_id IS DISTINCT FROM test.id('O')
  ON CONFLICT (account_id) DO UPDATE SET claimed_until = EXCLUDED.claimed_until;
  v := pg_temp.as_service($q$SELECT string_agg(external_id, ',' ORDER BY external_id COLLATE "C") FROM public.calendar_sync__claim(25, 240, 240)$q$);
  PERFORM test.ok(v = 'Uppa9axJuVpogbYM,google:robin@example.com:robin@example.com,https://dav.example.com/calendars/robin/home/,https://dav.example.com/calendars/robin/work/',
    'a claim takes the due accounts the server holds a credential for: not one the app just synced, nor one without a token, revoked or removed', v);

  v := pg_temp.as_service($q$SELECT count(*)::text FROM public.calendar_sync__claim(25, 240, 240)$q$);
  PERFORM test.ok(v = '0', 'a claimed account is not claimed again while its lease runs', v);

  -- The cursor moved since the claim (the app synced): nothing is written.
  v := pg_temp.as_service(format($q$SELECT public.calendar_sync__write(%L, 'cursor-0', 'cursor-2',
    '[{"externalEventId":"new","title":"New","startsAt":"2030-02-01T09:00:00Z","endsAt":"2030-02-01T10:00:00Z","calendarId":"google:robin@example.com:robin@example.com"}]'::jsonb,
    ARRAY['stale'], '[]'::jsonb, false)$q$, test.id('AG')));
  PERFORM test.ok(v = 'superseded', 'a write whose cursor moved since the claim is superseded', v);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE external_event_id = 'new')
      AND (SELECT provider_cursor FROM public.calendar_accounts WHERE id = test.id('AG')) = 'cursor-1',
    'a superseded write changes nothing');

  v_claims := current_setting('request.jwt.claims', true);
  v := pg_temp.as_service(format($q$SELECT public.calendar_sync__write(%L, 'cursor-1', 'cursor-2',
    '[{"externalEventId":"new","title":"New","startsAt":"2030-02-01T09:00:00Z","endsAt":"2030-02-01T10:00:00Z","calendarId":"google:robin@example.com:robin@example.com"}]'::jsonb,
    ARRAY['stale'], '[{"calendarId":"google:robin@example.com:robin@example.com","id":"far"}]'::jsonb, false)$q$, test.id('AG')));
  PERFORM test.ok(v = 'written', 'a write with the claimed cursor goes through', v);
  PERFORM test.ok((SELECT owner_id FROM public.calendar_events WHERE external_event_id = 'new' AND deleted_at IS NULL) = test.id('O'),
    'the event is mirrored as the owner''s, through calendar_op_mirror_events');
  PERFORM test.ok((SELECT deleted_at IS NOT NULL FROM public.calendar_events WHERE id = test.id('E1'))
      AND (SELECT deleted_at IS NOT NULL FROM public.calendar_events WHERE id = test.id('E2')),
    'deletions and unloaded removals are written through the same ops');
  PERFORM test.ok((SELECT a.provider_cursor = 'cursor-2' AND a.status = 'ok' AND a.last_sync_at = now() AND s.synced_at = now()
                          AND s.claimed_until IS NULL AND a.last_error IS NULL
                     FROM public.calendar_accounts a JOIN public.calendar_server_sync s ON s.account_id = a.id
                    WHERE a.id = test.id('AG')),
    'the cursor moves with its write, and the account is stamped synced and released');
  PERFORM test.ok(coalesce(current_setting('request.jwt.claims', true), '') = coalesce(v_claims, ''),
    'the caller''s claims are back after the write');

  -- A snapshot (CalDAV) keeps the stored cursor.
  UPDATE public.calendar_accounts SET provider_cursor = 'kept' WHERE id = test.id('AC');
  v := pg_temp.as_service(format($q$SELECT public.calendar_sync__write(%L, 'kept', NULL, '[]'::jsonb, '{}', '[]'::jsonb, true)$q$, test.id('AC')));
  PERFORM test.ok(v = 'written' AND (SELECT provider_cursor FROM public.calendar_accounts WHERE id = test.id('AC')) = 'kept',
    'a write that keeps the cursor leaves it', v);

  v := pg_temp.as_service(format($q$SELECT public.calendar_sync__write(%L, NULL, NULL, '[]'::jsonb, '{}', '[]'::jsonb, false)$q$, test.id('AD')));
  PERFORM test.ok(v = 'gone', 'a removed account answers gone', v);

  -- Failures: recorded on the server's own columns; a failure never flips the shared status.
  UPDATE public.calendar_accounts SET last_sync_at = '2030-01-01T00:00Z' WHERE id = test.id('AC2');
  PERFORM pg_temp.as_service(format($q$SELECT public.calendar_sync__finish(%L, 'error', 'caldav_report_failed:503')::text$q$, test.id('AC2')));
  PERFORM test.ok((SELECT a.status = 'ok' AND a.last_sync_at = '2030-01-01T00:00Z' AND s.error = 'caldav_report_failed:503'
                          AND s.synced_at = now() AND s.claimed_until IS NULL
                     FROM public.calendar_accounts a JOIN public.calendar_server_sync s ON s.account_id = a.id
                    WHERE a.id = test.id('AC2')),
    'an error is the server''s note; status and last sync stay');
  PERFORM pg_temp.as_service(format($q$SELECT public.calendar_sync__finish(%L, 'reauth', 'caldav_auth_failed')::text$q$, test.id('AC2')));
  PERFORM test.ok((SELECT status FROM public.calendar_accounts WHERE id = test.id('AC2')) = 'reauth',
    'a refused sign-in marks the account reauth');

  -- Reconnecting the last calendar on a server to another username forgets the old password.
  INSERT INTO public.user_integrations (user_id, provider, account_key, access_token_enc, refresh_token_enc)
  VALUES (test.id('O')::text, 'caldav', 'https://other.example.com/|robin', '', 'enc');
  UPDATE public.calendar_accounts
     SET sync_token = '{"kind":"caldav","serverUrl":"https://other.example.com/","username":"kim","calendarUrl":"https://other.example.com/c/","calendarName":"Other"}'
   WHERE id = test.id('AX');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.user_integrations WHERE provider = 'caldav' AND account_key = 'https://other.example.com/|robin'),
    'a calendar moved to another username forgets the old password');

  -- Removing a CalDAV calendar forgets its password once no calendar uses it.
  UPDATE public.calendar_accounts SET deleted_at = now() WHERE id = test.id('AC');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.user_integrations WHERE provider = 'caldav' AND user_id = test.id('O')::text),
    'the password stays while another calendar on that server uses it');
  UPDATE public.calendar_accounts SET deleted_at = now() WHERE id = test.id('AC2');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.user_integrations WHERE provider = 'caldav' AND user_id = test.id('O')::text),
    'removing the last calendar on that server deletes its stored password');

  -- Removing an ICS calendar forgets its stored address.
  UPDATE public.calendar_accounts SET deleted_at = now() WHERE id = test.id('AI');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.user_integrations WHERE provider = 'ics' AND user_id = test.id('O')::text),
    'removing an ICS calendar deletes its stored address');

  -- Who may call.
  PERFORM test.ok(
    NOT has_function_privilege('authenticated', 'public.calendar_sync__claim(integer, integer, integer)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.calendar_sync__claim(integer, integer, integer)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.calendar_sync__claim(integer, integer, integer)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.calendar_sync__write(uuid, text, text, jsonb, text[], jsonb, boolean)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.calendar_sync__write(uuid, text, text, jsonb, text[], jsonb, boolean)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.calendar_sync__finish(uuid, text, text)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.calendar_sync__finish(uuid, text, text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.calendar_sync__kick()', 'EXECUTE')
    AND NOT has_table_privilege('authenticated', 'public.calendar_server_sync', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.calendar_server_sync', 'SELECT'),
    'the sync ops are the service role''s alone');

  PERFORM test.ok(test.as_user('O', format($q$SELECT public.calendar_sync__write(%L, NULL, NULL, '[]'::jsonb, '{}', '[]'::jsonb, false)$q$, test.id('AG'))) LIKE '42501%',
    'a signed-in person can''t write through the server''s op');

  -- The kick does nothing without Vault's URL and secret, and the job runs every 5 minutes.
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name IN ('calendar_sync_url', 'calendar_sync_secret')) THEN
    PERFORM test.ok(public.calendar_sync__kick() IS NULL, 'no Vault secrets, no call');
  END IF;
  -- Every 5 minutes, at whatever offset in the hour DP-0 gave it.
  PERFORM test.ok((SELECT schedule ~ '^(\*|[0-9]+-59)/5 \* \* \* \*$' FROM cron.job WHERE jobname = 'calendar-server-sync'),
    'pg_cron runs the sync every 5 minutes');
END;
$$;
