-- The sync's provider cursor (macro-calendar-change-feed): only the connecting
-- user stores it, only on a live account, and it never touches the CalDAV/ICS
-- connection descriptor in sync_token.
--
-- Cast: O owns workspace W with a Google calendar (AO, a descriptor in
-- sync_token for the check) and a removed one (AR); K is a member of W.

SELECT test.person(n) FROM unnest(ARRAY['O', 'K']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Hale & Co');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('K'), 'member')
ON CONFLICT DO NOTHING;
INSERT INTO public.calendar_accounts (id, workspace_id, owner_id, provider, external_id, display_label, status, sync_token, deleted_at) VALUES
  (test.id('AO'), test.id('W'), test.id('O'), 'google', 'google:robin@example.com:family', 'Family', 'ok', 'descriptor', NULL),
  (test.id('AR'), test.id('W'), test.id('O'), 'google', 'google:robin@example.com:work', 'Work', 'ok', NULL, now());

-- Google reuses one event id across a login's calendars, and the mirror keeps one
-- row per id: 'shared' is on work (EK), 'gone' on family (EF); a repeat has an
-- instance on each (SF, SK).
INSERT INTO public.calendar_events (id, workspace_id, owner_id, source_account_id, external_event_id, external_series_id, calendar_id, title, start_time, end_time) VALUES
  (test.id('EF'), test.id('W'), test.id('O'), test.id('AO'), 'gone', NULL, 'google:robin@example.com:family', 'Gone', '2028-01-05T09:00Z', '2028-01-05T10:00Z'),
  (test.id('EK'), test.id('W'), test.id('O'), test.id('AO'), 'shared', NULL, 'google:robin@example.com:work', 'Shared', '2028-01-05T09:00Z', '2028-01-05T10:00Z'),
  (test.id('SF'), test.id('W'), test.id('O'), test.id('AO'), 'standup_1', 'standup', 'google:robin@example.com:family', 'Standup', '2028-01-06T09:00Z', '2028-01-06T10:00Z'),
  (test.id('SK'), test.id('W'), test.id('O'), test.id('AO'), 'standup_2', 'standup', 'google:robin@example.com:work', 'Standup', '2028-01-07T09:00Z', '2028-01-07T10:00Z');

CREATE FUNCTION pg_temp.removals(p_json text) RETURNS text LANGUAGE sql AS $$
  SELECT format($q$SELECT public.calendar_op_mirror_removals(%L, %L, %L::jsonb)$q$,
    md5('db-test:W')::uuid, md5('db-test:AO')::uuid, p_json)
$$;
CREATE FUNCTION pg_temp.live(p_event text) RETURNS boolean LANGUAGE sql AS $$
  SELECT deleted_at IS NULL FROM public.calendar_events WHERE id = md5('db-test:' || p_event)::uuid
$$;

CREATE FUNCTION pg_temp.store(p_account text, p_cursor text) RETURNS text LANGUAGE sql AS $$
  SELECT format($q$SELECT public.calendar_op_account_cursor(%L, %L, %L)$q$,
    md5('db-test:W')::uuid, md5('db-test:' || p_account)::uuid, p_cursor)
$$;
CREATE FUNCTION pg_temp.cursor_of(p_account text) RETURNS text LANGUAGE sql AS $$
  SELECT provider_cursor FROM public.calendar_accounts WHERE id = md5('db-test:' || p_account)::uuid
$$;

DO $$
BEGIN
  PERFORM test.as_user('O', pg_temp.store('AO', '{"v":1}'));
  PERFORM test.ok(pg_temp.cursor_of('AO') = '{"v":1}'
      AND (SELECT sync_token FROM public.calendar_accounts WHERE id = test.id('AO')) = 'descriptor',
    'the owner stores the cursor, and the CalDAV/ICS descriptor stays');

  PERFORM test.as_user('K', pg_temp.store('AO', '{"v":"teammate"}'));
  PERFORM test.ok(pg_temp.cursor_of('AO') = '{"v":1}', 'a teammate cannot write another person''s cursor');

  PERFORM test.as_user('O', pg_temp.store('AR', '{"v":1}'));
  PERFORM test.ok(pg_temp.cursor_of('AR') IS NULL, 'a removed account keeps no cursor');

  PERFORM test.as_user('O', pg_temp.store('AO', repeat('x', 262145)));
  PERFORM test.ok(pg_temp.cursor_of('AO') IS NULL, 'an oversized cursor is not kept');

  PERFORM test.as_user('O', pg_temp.store('AO', NULL));
  PERFORM test.ok(pg_temp.cursor_of('AO') IS NULL, 'null clears it (the next sync takes a full snapshot)');

  PERFORM test.as_user('O', pg_temp.removals(
    '[{"calendarId":"google:robin@example.com:family","id":"shared"},{"calendarId":"google:robin@example.com:family","id":"gone"},{"calendarId":"google:robin@example.com:family","id":"standup"}]'));
  PERFORM test.ok(NOT pg_temp.live('EF') AND NOT pg_temp.live('SF') AND pg_temp.live('EK') AND pg_temp.live('SK'),
    'a removal tombstones the id and the repeat''s instances on its own calendar only; the same id on another calendar stays');

  PERFORM test.as_user('O', pg_temp.removals('[{"id":"shared"},{"calendarId":"","id":"standup"},"x"]'));
  PERFORM test.ok(pg_temp.live('EK') AND pg_temp.live('SK'), 'an entry without a calendar removes nothing');

  PERFORM test.as_user('K', pg_temp.removals('[{"calendarId":"google:robin@example.com:work","id":"shared"}]'));
  PERFORM test.ok(pg_temp.live('EK'), 'a teammate cannot remove another person''s mirrored events');

  PERFORM test.ok(NOT has_function_privilege('anon', 'public.calendar_op_mirror_removals(uuid, uuid, jsonb)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.calendar_op_mirror_removals(uuid, uuid, jsonb)', 'EXECUTE'),
    'removals: signed-in people only');

  PERFORM test.ok(NOT has_function_privilege('anon', 'public.calendar_op_account_cursor(uuid, uuid, text)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.calendar_op_account_cursor(uuid, uuid, text)', 'EXECUTE'),
    'signed-in people only');
END;
$$;
