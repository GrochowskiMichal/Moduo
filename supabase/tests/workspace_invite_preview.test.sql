-- AO-S2 · Invite preview read (specs/auth-onboarding.md AC8, AC9;
-- supabase/migrations/20261201120200_workspace_invite_preview.sql).
--
--   bun run db:test workspace_invite_preview
--
-- Cast: O owns W ("Northwind Studio"); A, an admin, sends the invites. T
-- (tom@becker.studio) is invited; X is someone else signed in with T's link.
-- U is invited and joins (used). W2 is deleted after its invite went out.
-- The function is server only: every call here runs as service_role, the way
-- the workspace-invite-preview Edge Function calls it.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'T', 'X', 'U']) AS n;
UPDATE public.profiles SET plan_tier = 'founder' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Jamie Ross' WHERE id = test.id('A');
UPDATE public.profiles SET display_name = '  ' WHERE id = test.id('O');
UPDATE auth.users SET email = 'Tom@Becker.Studio' WHERE id = test.id('T');
UPDATE auth.users SET email = 'ula@becker.studio' WHERE id = test.id('U');
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'Northwind Studio'),
  (test.id('W2'), test.id('O'), 'Gone Studio');
INSERT INTO public.workspace_members (workspace_id, user_id, role, role_id)
VALUES (test.id('W'), test.id('A'), 'admin', public.perm_system_role_id(test.id('W'), 'admin'))
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_roles (id, workspace_id, name, permissions)
VALUES (test.id('Designer'), test.id('W'), 'Designer', '{}');

-- An invite as the app sends it (runtime.workspace.issueInvite), as p_who.
CREATE FUNCTION test.invite(p_who text, p_ws text, p_email text, p_role text DEFAULT 'member',
                            p_role_id uuid DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT test.as_user(p_who, format(
    $q$INSERT INTO public.workspace_invites (workspace_id, email, role, role_id)
       VALUES (%L, %L, %L, %L)$q$,
    test.id(p_ws), p_email, p_role, p_role_id))
$$;
CREATE FUNCTION test.token(p_email text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT token FROM public.workspace_invites WHERE email = p_email ORDER BY created_at DESC, id LIMIT 1
$$;
-- The read as the Edge Function makes it: service_role, the verified caller
-- (a test person, or NULL signed out) and an IP hash.
CREATE FUNCTION test.preview(p_token text, p_who text DEFAULT NULL, p_ip text DEFAULT 'ip-hash-default-0001')
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_user uuid := CASE WHEN p_who IS NULL THEN NULL ELSE test.id(p_who) END;
  v jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  SET LOCAL ROLE service_role;
  v := public.workspace_invite_preview(p_token, v_user, p_ip);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  RETURN v;
END;
$$;
CREATE FUNCTION test.keys(p jsonb) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) AS k
$$;

SELECT test.ok(test.invite('A', 'W', 'Tom@Becker.Studio') = 'ok 1', 'A invites Tom as a member');
SELECT test.ok(test.invite('A', 'W', 'ula@becker.studio') = 'ok 1', 'A invites Ula');
SELECT test.ok(test.invite('O', 'W', 'designer@becker.studio', 'member', test.id('Designer')) = 'ok 1',
  'O invites someone as Designer (a custom role)');
SELECT test.ok(test.invite('A', 'W', 'viewer@becker.studio', 'viewer') = 'ok 1', 'A invites a viewer');
SELECT test.ok(test.invite('A', 'W', 'revoked@becker.studio') = 'ok 1'
           AND test.invite('A', 'W', 'expired@becker.studio') = 'ok 1'
           AND test.invite('A', 'W', 'late@becker.studio') = 'ok 1'
           AND test.invite('O', 'W2', 'gone@becker.studio') = 'ok 1',
  'four more invites');

-- Withdrawn as the app does it; the others as server SQL (no signed-in
-- person, which the validate trigger lets change dates and status).
SELECT test.ok(test.as_user('A', format(
  $q$UPDATE public.workspace_invites SET status = 'revoked' WHERE email = %L$q$, 'revoked@becker.studio')) = 'ok 1',
  'A withdraws an invite');
UPDATE public.workspace_invites SET status = 'expired' WHERE email = 'expired@becker.studio';
UPDATE public.workspace_invites SET expires_at = now() - interval '1 minute' WHERE email = 'late@becker.studio';
UPDATE public.workspaces SET deleted_at = now() WHERE id = test.id('W2');

-- ── Who can call it ─────────────────────────────────────────────────────────

SELECT test.ok(NOT has_function_privilege('anon', 'public.workspace_invite_preview(text, uuid, text)', 'EXECUTE')
           AND NOT has_function_privilege('authenticated', 'public.workspace_invite_preview(text, uuid, text)', 'EXECUTE')
           AND has_function_privilege('service_role', 'public.workspace_invite_preview(text, uuid, text)', 'EXECUTE'),
  'only service_role may call the read (the Edge Function)');
SELECT test.ok(test.as_user('T', format('SELECT public.workspace_invite_preview(%L, NULL, %L)',
                 test.token('tom@becker.studio'), 'ip-hash-default-0001')) LIKE '42501 %',
  'a signed-in person can''t call it directly');
SELECT test.ok(NOT has_table_privilege('anon', 'public.workspace_invite_preview_misses', 'SELECT')
           AND NOT has_table_privilege('authenticated', 'public.workspace_invite_preview_misses', 'SELECT')
           AND NOT has_table_privilege('authenticated', 'public.workspace_invite_preview_misses', 'INSERT'),
  'no client reads or writes the ledger');
SELECT test.ok((SELECT proconfig @> ARRAY['search_path=""'] FROM pg_proc
                 WHERE oid = 'public.workspace_invite_preview(text, uuid, text)'::regprocedure),
  'the read pins an empty search_path');

-- ── valid ───────────────────────────────────────────────────────────────────

SELECT test.ok(test.preview(test.token('tom@becker.studio')) = jsonb_build_object(
    'state', 'valid', 'workspace_name', 'Northwind Studio', 'inviter_name', 'Jamie Ross',
    'role_name', (SELECT name FROM public.workspace_roles WHERE id = public.perm_system_role_id(test.id('W'), 'member')),
    'role_key', 'member', 'email', 'tom@becker.studio'),
  'signed out: valid, with the workspace, inviter, role and the invited address (I1)',
  test.preview(test.token('tom@becker.studio'))::text);
SELECT test.ok(test.preview(test.token('tom@becker.studio'), 'T') = test.preview(test.token('tom@becker.studio')),
  'signed in as the invited address (any case): the same valid answer (I3)');
SELECT test.ok(test.preview(test.token('viewer@becker.studio')) ->> 'role_key' = 'viewer',
  'a viewer invite names the viewer role');
SELECT test.ok(test.preview(test.token('designer@becker.studio')) ->> 'role_name' = 'Designer'
           AND test.preview(test.token('designer@becker.studio')) -> 'role_key' = 'null'::jsonb,
  'a custom role reads by its name, with no system key');
SELECT test.ok(test.preview(test.token('tom@becker.studio')) ->> 'state' = 'valid'
           AND test.preview(test.token('designer@becker.studio')) -> 'inviter_name' = 'null'::jsonb,
  'an inviter without a name reads as null, never their address');

-- The token as the accept op reads it: trimmed, a space back to '+' (a link
-- whose '+' was decoded as a space).
UPDATE public.workspace_invites SET token = 'db+test/preview+token+0000000000000=' WHERE email = 'viewer@becker.studio';
SELECT test.ok(test.preview('  db test/preview token 0000000000000= ') ->> 'state' = 'valid'
           AND test.preview('db+test/preview+token+0000000000000=') ->> 'state' = 'valid',
  'a token whose + became a space still previews, as it still accepts');

-- ── other_address ───────────────────────────────────────────────────────────

SELECT test.ok(test.preview(test.token('tom@becker.studio'), 'X') = jsonb_build_object(
    'state', 'other_address', 'workspace_name', 'Northwind Studio', 'inviter_name', 'Jamie Ross',
    'email_hint', 't•••@becker.studio'),
  'signed in as another address: other_address with the masked hint, no address, no role (I4)',
  test.preview(test.token('tom@becker.studio'), 'X')::text);
CREATE FUNCTION test.accept_hint(p_who text, p_token text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_hint text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', test.id(p_who), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.workspace_op_accept_invite(p_token);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  RETURN v_hint;
END;
$$;
SELECT test.ok(test.preview(test.token('tom@becker.studio'), 'X') ->> 'email_hint'
               = test.accept_hint('X', test.token('tom@becker.studio')),
  'the hint is the one the accept refusal carries');

-- ── used ────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  v_token text := test.token('ula@becker.studio');
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', test.id('U'), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.workspace_op_accept_invite(v_token);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
END;
$$;
SELECT test.ok((SELECT status FROM public.workspace_invites WHERE email = 'ula@becker.studio') = 'accepted',
  'Ula joins through her invite');
SELECT test.ok(test.preview(test.token('ula@becker.studio')) = jsonb_build_object(
    'state', 'used', 'workspace_name', 'Northwind Studio', 'inviter_name', 'Jamie Ross'),
  'a used invite: used, with the names only (I6)',
  test.preview(test.token('ula@becker.studio'))::text);
SELECT test.ok(test.preview(test.token('ula@becker.studio'), 'X') ->> 'state' = 'used'
           AND test.preview(test.token('ula@becker.studio'), 'U') ->> 'state' = 'used',
  'used reads as used whoever opens it');

-- ── expired or withdrawn ────────────────────────────────────────────────────

SELECT test.ok(test.preview(test.token('revoked@becker.studio')) = jsonb_build_object(
    'state', 'expired', 'workspace_name', 'Northwind Studio', 'inviter_name', 'Jamie Ross'),
  'a withdrawn invite: expired, with the names only (I5)',
  test.preview(test.token('revoked@becker.studio'))::text);
SELECT test.ok(test.preview(test.token('expired@becker.studio')) = test.preview(test.token('revoked@becker.studio'))
           AND test.preview(test.token('late@becker.studio')) = test.preview(test.token('revoked@becker.studio')),
  'expired by status and pending past its date answer exactly as withdrawn (Moduo doesn''t say which)');
SELECT test.ok(test.preview(test.token('revoked@becker.studio'), 'X') ->> 'state' = 'expired',
  'expired comes before the address check');

-- ── not_found ───────────────────────────────────────────────────────────────

SELECT test.ok(test.preview('no-such-token-at-all-0000000000') = '{"state": "not_found"}'::jsonb
           AND test.preview('') = '{"state": "not_found"}'::jsonb
           AND test.preview(NULL) = '{"state": "not_found"}'::jsonb
           AND test.preview(repeat('x', 300)) = '{"state": "not_found"}'::jsonb,
  'unknown, empty, NULL and oversized tokens: not_found and nothing else');
SELECT test.ok(test.preview('no-such-token-at-all-0000000000', 'T') = '{"state": "not_found"}'::jsonb,
  'the same signed in');
SELECT test.ok(test.preview(test.token('gone@becker.studio'), NULL, 'ip-hash-gone-000001') = '{"state": "not_found"}'::jsonb,
  'an invite to a deleted workspace: not_found, no names');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM public.workspace_invite_preview_misses WHERE ip_hash = 'ip-hash-gone-000001'),
  'a deleted workspace''s invite isn''t counted as a guess');
SELECT test.ok(test.keys(test.preview(test.token('tom@becker.studio'))) = ARRAY['email', 'inviter_name', 'role_key', 'role_name', 'state', 'workspace_name']
           AND test.keys(test.preview(test.token('tom@becker.studio'), 'X')) = ARRAY['email_hint', 'inviter_name', 'state', 'workspace_name']
           AND test.keys(test.preview(test.token('ula@becker.studio'))) = ARRAY['inviter_name', 'state', 'workspace_name']
           AND test.keys(test.preview(test.token('revoked@becker.studio'))) = ARRAY['inviter_name', 'state', 'workspace_name'],
  'each state answers exactly its keys');

-- ── guessing ────────────────────────────────────────────────────────────────

SELECT test.ok(test.as_op(NULL, $q$SELECT public.workspace_invite_preview('x', NULL, 'short')$q$) LIKE '22023 %',
  'a missing or short IP hash is refused');
SELECT test.preview('guess-' || g, NULL, 'ip-hash-guesser-0001') FROM generate_series(1, 20) AS g;
SELECT test.ok((SELECT count(*) FROM public.workspace_invite_preview_misses WHERE ip_hash = 'ip-hash-guesser-0001') = 20,
  'each unknown token is one miss for its caller');
SELECT test.ok(test.preview(test.token('tom@becker.studio'), NULL, 'ip-hash-guesser-0001') = '{"state": "rate_limited"}'::jsonb,
  'after 20 misses in an hour, that caller reads nothing, a real token included');
SELECT test.ok(test.preview(test.token('tom@becker.studio'), NULL, 'ip-hash-someone-0001') ->> 'state' = 'valid',
  'another caller still reads it');
SELECT test.preview(test.token('tom@becker.studio'), NULL, 'ip-hash-office-00001') FROM generate_series(1, 25);
SELECT test.ok(test.preview(test.token('tom@becker.studio'), NULL, 'ip-hash-office-00001') ->> 'state' = 'valid'
           AND NOT EXISTS (SELECT 1 FROM public.workspace_invite_preview_misses WHERE ip_hash = 'ip-hash-office-00001'),
  'reads of real invites never count');
UPDATE public.workspace_invite_preview_misses SET created_at = now() - interval '61 minutes'
 WHERE ip_hash = 'ip-hash-guesser-0001';
SELECT test.ok(test.preview(test.token('tom@becker.studio'), NULL, 'ip-hash-guesser-0001') ->> 'state' = 'valid',
  'an hour later the caller reads again');
INSERT INTO public.workspace_invite_preview_misses (ip_hash, created_at)
VALUES ('ip-hash-old-0000001', now() - interval '3 days');
SELECT test.preview('one-more-guess', NULL, 'ip-hash-pruner-00001');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM public.workspace_invite_preview_misses WHERE ip_hash = 'ip-hash-old-0000001'),
  'misses older than two days are pruned');
SELECT test.ok((SELECT array_agg(attname::text ORDER BY attnum) FROM pg_attribute
                 WHERE attrelid = 'public.workspace_invite_preview_misses'::regclass AND attnum > 0 AND NOT attisdropped)
               = ARRAY['id', 'ip_hash', 'created_at'],
  'the ledger keeps no token, account or address');
