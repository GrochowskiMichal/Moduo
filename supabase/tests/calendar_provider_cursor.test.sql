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

  PERFORM test.ok(NOT has_function_privilege('anon', 'public.calendar_op_account_cursor(uuid, uuid, text)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.calendar_op_account_cursor(uuid, uuid, text)', 'EXECUTE'),
    'signed-in people only');
END;
$$;
