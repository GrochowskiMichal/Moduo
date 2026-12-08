-- CalDAV and ICS for always-fresh availability (booking-live-availability): a
-- host may give the server a CalDAV calendar's password or an ICS feed's address
-- so booking can read it live and calendar-sync can mirror it. Each is kept on
-- user_integrations, encrypted like a Microsoft refresh token
-- (refresh_token_enc): provider caldav, account_key the server and username
-- (_shared/caldav.ts caldavCredentialKey); provider ics, account_key the
-- calendar row's feed id (_shared/ics-feed.ts icsFeedKey). The provider list is
-- INTEGRATION_PROVIDERS (_shared/contracts/vocabularies.ts). Re-runnable.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.user_integrations
  DROP CONSTRAINT IF EXISTS user_integrations_provider_check;

ALTER TABLE public.user_integrations
  ADD CONSTRAINT user_integrations_provider_check
  CHECK (provider = ANY (ARRAY[
    'zoom'::text,
    'google_meet'::text,
    'google_calendar'::text,
    'microsoft_calendar'::text,
    'caldav'::text,
    'ics'::text
  ]));
