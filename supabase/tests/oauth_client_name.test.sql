-- macro-oauth-client-name · What an OAuth app may call itself in Moduo
-- (supabase/migrations/20261201105000_oauth_client_name.sql). The name an app
-- registers lands on the consent screen and in every trail line it writes
-- ("Alex · via <name>"), so only ASCII letters, digits, spaces and a small
-- punctuation set survive, whitespace collapses, it stops at 64 characters,
-- and a name that reads as Moduo itself or as one of the person's teammates
-- is refused: the app is then named by the domain it returns to.
--
-- Cast: E owns W, where Alex Smith (A) is a member. Q owns W3 and shares no
-- workspace with E. Every app returns to app.example.

SELECT test.person(n) FROM unnest(ARRAY['E', 'A', 'Q']) AS n;
UPDATE public.profiles SET display_name = 'Alex Smith' WHERE id = test.id('A');
UPDATE public.profiles SET display_name = 'Quinn Jones' WHERE id = test.id('Q');
UPDATE public.profiles SET display_name = 'Łukasz Żółw' WHERE id = test.id('E');
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('E'), 'Moduo Labs'),
  (test.id('W3'), test.id('Q'), 'Elsewhere');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('A'), 'member');

-- An app registered under p_name, returning to app.example.
CREATE FUNCTION test.client(p_tag text, p_name text) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO auth.oauth_clients
    (id, registration_type, redirect_uris, grant_types, client_name, client_type, token_endpoint_auth_method)
  VALUES (test.id(p_tag), 'dynamic', 'https://app.example/cb', 'authorization_code,refresh_token',
          p_name, 'public', 'none')
  RETURNING id
$$;
CREATE FUNCTION test.sign_in(p_who text, p_client text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_id text := 'auth-' || gen_random_uuid();
BEGIN
  INSERT INTO auth.oauth_authorizations
    (id, authorization_id, client_id, user_id, redirect_uri, scope, status, created_at, expires_at)
  SELECT gen_random_uuid(), v_id, c.id, test.id(p_who), split_part(c.redirect_uris, ',', 1), 'openid',
         'pending'::auth.oauth_authorization_status, now() - interval '1 minute', now() + interval '3 minutes'
  FROM auth.oauth_clients c WHERE c.id = test.id(p_client);
  RETURN v_id;
END;
$$;
-- What the consent screen reads as the app's name (NULL: the screen uses the domain).
CREATE FUNCTION test.shown(p_client text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as('E', format(
    $q$SELECT public.workspace_api_keys_oauth_request(%L)::text$q$, test.sign_in('E', p_client)))::jsonb
    ->> 'app_name'
$$;
-- E connects the app to W; the name the connection (and so the trail) gets.
CREATE FUNCTION test.stored(p_client text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_auth text := test.sign_in('E', p_client);
  v_res text;
BEGIN
  v_res := test.as_user('E', format(
    $q$SELECT * FROM public.workspace_api_keys_connect_oauth(%L, %L, '{"tasks": "view"}'::jsonb, 90, false)$q$,
    test.id('W'), v_auth));
  IF v_res NOT LIKE 'ok%' THEN
    RETURN 'connect failed: ' || v_res;
  END IF;
  RETURN (SELECT k.name FROM public.workspace_api_keys k
          WHERE k.oauth_client_id = test.id(p_client) AND k.revoked_at IS NULL);
END;
$$;

SELECT test.client(t, n) FROM (VALUES
  ('ok', 'Claude'),
  ('mention', 'Claude Code (moduo)'),
  ('moduo', 'Moduo'),
  ('support', '  moduo   SUPPORT! '),
  ('dotted', 'M.o.d.u.o A.I.'),
  ('team', 'Moduo-Team'),
  ('zw', E'Cla\u200Bude\u202E Code\u2066'),
  ('ctl', E'Evil\nApp\t\u0007'),
  ('markup', '<b>@alex</b> #general [x]'),
  ('nbsp', E'Claude\u00A0\u2003Code'),
  ('wide', E'\uFF2D\uFF4F\uFF44\uFF55\uFF4F'),
  ('zwmoduo', E'Mo\u200Bduo'),
  ('long', repeat('a', 63) || ' bcdef'),
  ('mate', 'alex  SMITH'),
  ('matedi', 'D.I. Alex'),
  ('me', 'Lukasz Zolw'),
  ('stranger', 'Quinn Jones'),
  ('blank', E'\u200B\u200B '),
  ('dashes', '- ... ---'),
  ('meaccent', 'Łukasz Żółw'),
  ('mediaccent', 'D.I. Łukasz'),
  ('umlaut', 'Mödüo'),
  ('alexa', 'D.I. Alexa')
) AS v(t, n);

-- ── kept, cleaned ────────────────────────────────────────────────────────────
SELECT test.ok(test.shown('ok') = 'Claude', 'a plain name is shown as it is');
SELECT test.ok(test.stored('ok') = 'Claude', 'and the connection keeps it');
SELECT test.ok(test.shown('mention') = 'Claude Code (moduo)', 'an app may mention Moduo inside a longer name');
SELECT test.ok(test.shown('zw') = 'Claude Code', 'zero-width and bidi characters are dropped');
SELECT test.ok(test.stored('zw') = 'Claude Code', 'from the stored name too');
SELECT test.ok(test.shown('ctl') = 'Evil App', 'control characters go, whitespace becomes one space');
SELECT test.ok(test.shown('markup') = 'balex/b general x', 'mention and markup characters are dropped');
SELECT test.ok(test.shown('nbsp') = 'Claude Code', 'unicode spaces collapse to one space');
SELECT test.ok(test.shown('long') = repeat('a', 63), 'cut to 64 characters, trailing space trimmed');
SELECT test.ok(test.shown('stranger') = 'Quinn Jones', 'a name of someone E shares no workspace with is kept');

-- ── refused: the domain instead ──────────────────────────────────────────────
SELECT test.ok(test.shown('moduo') IS NULL, '"Moduo" is refused on the consent screen');
SELECT test.ok(test.stored('moduo') = 'app.example', 'and the connection is named by its domain');
SELECT test.ok(test.shown('support') IS NULL, 'a reserved name is matched ignoring case, spaces and punctuation');
SELECT test.ok(test.shown('dotted') IS NULL, '"M.o.d.u.o A.I." reads as Moduo AI');
SELECT test.ok(test.stored('team') = 'app.example', '"Moduo-Team" is stored as the domain');
SELECT test.ok(test.shown('zwmoduo') IS NULL, 'a zero-width break doesn''t get past the reserved list');
SELECT test.ok(test.shown('wide') IS NULL, 'fullwidth lookalikes leave nothing, so the domain is used');
SELECT test.ok(test.shown('blank') IS NULL, 'a name of invisible characters is no name');
SELECT test.ok(test.shown('mate') IS NULL, 'a teammate''s display name is refused');
SELECT test.ok(test.stored('mate') = 'app.example', 'so the trail never reads "E · via Alex Smith"');
SELECT test.ok(test.shown('matedi') IS NULL, 'a teammate''s D.I. name is refused');
SELECT test.ok(test.shown('me') IS NULL, 'the person''s own name is refused, accents aside');
SELECT test.ok(test.shown('meaccent') IS NULL, 'and spelled with its accents');
SELECT test.ok(test.shown('mediaccent') IS NULL, 'and as their D.I., with accents');
SELECT test.ok(test.shown('umlaut') IS NULL, '"Mödüo" reads as Moduo');
SELECT test.ok(test.shown('alexa') = 'D.I. Alexa', 'a D.I. name no one here has is kept');
SELECT test.ok(test.shown('dashes') IS NULL, 'a name of punctuation alone is no name');

-- ── the same app, replaced ───────────────────────────────────────────────────
-- A second registration of the refused "Moduo" app finds the connections
-- named app.example above ("Moduo", "Moduo-Team", "alex  SMITH"), so the
-- screen can offer to replace them.
SELECT test.client('moduo2', 'Moduo');
SELECT test.ok(
  jsonb_array_length(test.value_as('E', format(
    $q$SELECT public.workspace_api_keys_oauth_request(%L)::text$q$, test.sign_in('E', 'moduo2')))::jsonb
    -> 'others') = 3,
  'another registration of a refused app matches the first connection by its domain name');

-- ── stored names ─────────────────────────────────────────────────────────────
-- Connections named by the old rule (the raw client name, trimmed, 80 chars)
-- are renamed; one the person renamed is left alone.
SELECT test.client('old', 'Moduo Support');
SELECT test.client('oldzw', E'Cla\u200Bude');
SELECT test.client('renamed', 'Moduo');
INSERT INTO public.workspace_api_keys
  (id, workspace_id, created_by, name, scopes, oauth_client_id, oauth_client_domain, oauth_client_scheme)
VALUES
  (test.id('k-old'), test.id('W'), test.id('E'), 'Moduo Support', '{"tasks": "view"}', test.id('old'), 'app.example', 'https'),
  (test.id('k-oldzw'), test.id('W'), test.id('E'), E'Cla\u200Bude', '{"tasks": "view"}', test.id('oldzw'), 'app.example', 'https'),
  (test.id('k-renamed'), test.id('W'), test.id('E'), 'My Moduo helper', '{"tasks": "view"}', test.id('renamed'), 'app.example', 'https');
SELECT test.ok(public.workspace_api_keys__renormalize_oauth_names() >= 2, 'the re-normalize renames old rows');
SELECT test.ok((SELECT name FROM public.workspace_api_keys WHERE id = test.id('k-old')) = 'app.example',
  'an old reserved name becomes the domain');
SELECT test.ok((SELECT name FROM public.workspace_api_keys WHERE id = test.id('k-oldzw')) = 'Claude',
  'an old name with a zero-width character is cleaned');
SELECT test.ok((SELECT name FROM public.workspace_api_keys WHERE id = test.id('k-renamed')) = 'My Moduo helper',
  'a connection the person renamed keeps its name');
SELECT test.ok(public.workspace_api_keys__renormalize_oauth_names() = 0, 'a second run changes nothing');

-- ── grants ───────────────────────────────────────────────────────────────────
SELECT test.ok(NOT has_function_privilege(r, f, 'EXECUTE'), r || ' can''t call ' || f)
  FROM unnest(ARRAY['anon', 'authenticated']) AS r,
       unnest(ARRAY['public.workspace_api_keys__oauth_name_key(text)',
                    'public.workspace_api_keys__oauth_client_name(text, uuid)',
                    'public.workspace_api_keys__oauth_app_name(text, text)',
                    'public.workspace_api_keys__renormalize_oauth_names()']) AS f;
