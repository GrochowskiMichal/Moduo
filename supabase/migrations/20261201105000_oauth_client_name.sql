-- macro-oauth-client-name: what an OAuth app may call itself in Moduo.
--
-- An app names itself when it registers (dynamic client registration), and
-- that name was taken almost as it came (trimmed, 80 characters): it is the
-- consent screen's title and, as the connection's name, half of every trail
-- line the app writes ("Alex · via <name>", module_activity_log,
-- chat__sender_label). So any app could call itself "Moduo Support" or a
-- teammate's name, or hide control, bidi and zero-width characters in it.
--
-- The rule follows Macro's MCP broker (services/mcp_auth_proxy/src/domain/
-- client_name.rs): keep only ASCII letters, digits, spaces and a small
-- punctuation set, so no control, bidi, zero-width or lookalike character
-- (nor the mention and markup characters <>@#[]) survives; turn every kind of
-- whitespace into one space; stop at 64 characters; and refuse a name that,
-- ignoring case, spaces and punctuation, is one of Moduo's own names or the
-- display name (or D.I. name) of someone who shares a workspace with the
-- person approving. Macro refuses the registration; Supabase Auth registers
-- the app here, so a refused or empty name is no name and the app goes by the
-- domain it returns to, as it already did without one.
--
-- The TypeScript twin is supabase/functions/_shared/contracts/oauth-client-name.ts
-- (the consent screen); its test reads the reserved list and the rules below.
--
-- Stored names: a live or ended connection still named exactly what the old
-- rule gave it (the raw client name) is renamed by the new rule, once, here;
-- one the person renamed keeps their name. Trail lines already written
-- (module_activity.actor_label, chat author labels) are history and stay.
--
-- workspace_api_keys__oauth_app_name keeps its signature; it now reads the
-- person approving from auth.uid() (every caller is a definer function run
-- for that person), so connect_oauth (20261130210000) needs no re-cut.
-- workspace_api_keys_oauth_request is the 20261024160000 body with app_name
-- cleaned; it refuses to replace a different body.

DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
     WHERE oid = to_regprocedure('public.workspace_api_keys_oauth_request(text)')
       AND prosrc LIKE '%''others'', v_others%'
       AND (prosrc LIKE '%''app_name'', left(nullif(btrim(coalesce(v_client_name, '''')), ''''), 80)%'
            -- this file applied already (a re-run on the local stack)
            OR prosrc LIKE '%''app_name'', public.workspace_api_keys__oauth_client_name(v_client_name, v_me)%')) THEN
    RAISE EXCEPTION 'workspace_api_keys_oauth_request is not the 20261024160000 body: re-cut this migration from the live one';
  END IF;
END;
$do$;

-- A name lowercased with everything but ASCII letters and digits removed: how
-- reserved names are compared.
CREATE OR REPLACE FUNCTION public.workspace_api_keys__oauth_name_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT lower(regexp_replace(coalesce(p_name, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

-- The name an app may go by for p_person, or NULL (nothing left, or refused).
CREATE OR REPLACE FUNCTION public.workspace_api_keys__oauth_client_name(p_raw text, p_person uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_kept text;
  v_key text;
  v_plain text;
BEGIN
  -- Every Unicode whitespace character (Rust's char::is_whitespace) becomes a space.
  -- whitespace: \t\n\v\f\r 0085 00A0 1680 2000-200A 2028 2029 202F 205F 3000
  v_kept := regexp_replace(coalesce(p_raw, ''),
    '[\t\n\v\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]', ' ', 'g');
  -- punctuation: -_.,:()&+'/!
  v_kept := regexp_replace(v_kept, '[^A-Za-z0-9 _.,:()&+''/!-]', '', 'g');
  v_kept := btrim(regexp_replace(v_kept, ' {2,}', ' ', 'g'));
  v_kept := rtrim(left(v_kept, 64));
  v_key := public.workspace_api_keys__oauth_name_key(v_kept);
  -- Nothing left, or only punctuation ("---"): no name.
  IF v_key = '' THEN
    RETURN NULL;
  END IF;
  -- The same key read through unaccent, so "Michał" (kept as "Micha") is
  -- still matched against "Michal": both keys are checked below.
  v_plain := public.workspace_api_keys__oauth_name_key(extensions.unaccent(coalesce(p_raw, '')));
  -- Names that read as Moduo itself, matched as a whole name, so an app may
  -- still mention Moduo ("Claude Code (moduo)").
  IF EXISTS (SELECT 1 FROM unnest(ARRAY[
    -- reserved:start
    'Moduo',
    'Moduo AI',
    'Moduo Agent',
    'Moduo Assistant',
    'Moduo Bot',
    'Moduo Team',
    'Moduo Support',
    'Moduo Security',
    'Moduo System',
    'Moduo Admin',
    'Moduo App'
    -- reserved:end
  ]) AS r WHERE public.workspace_api_keys__oauth_name_key(r) IN (v_key, v_plain)) THEN
    RETURN NULL;
  END IF;

  -- The person's own name and those of everyone they share a workspace with,
  -- as written and as their D.I. ("D.I. Alex", "D.I. Alex S."), accents aside.
  IF p_person IS NOT NULL AND EXISTS (
    WITH ws AS (
      SELECT w.id, w.owner_id FROM public.workspaces w
       WHERE w.deleted_at IS NULL
         AND (w.owner_id = p_person OR EXISTS (
               SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = w.id AND m.user_id = p_person))
    ), people AS (
      SELECT p_person AS id
      UNION SELECT ws.owner_id FROM ws
      UNION SELECT m.user_id FROM public.workspace_members m JOIN ws ON ws.id = m.workspace_id
    ), names AS (
      SELECT regexp_split_to_array(btrim(extensions.unaccent(p.display_name)), '\s+') AS words
        FROM people JOIN public.profiles p ON p.id = people.id
       WHERE nullif(btrim(p.display_name), '') IS NOT NULL
    ), keys AS (
      SELECT public.workspace_api_keys__oauth_name_key(array_to_string(words, ' ')) AS k FROM names
      UNION ALL
      SELECT 'di' || public.workspace_api_keys__oauth_name_key(words[1]) FROM names
      UNION ALL
      SELECT 'di' || public.workspace_api_keys__oauth_name_key(words[1] || left(words[cardinality(words)], 1))
        FROM names WHERE cardinality(words) > 1
    )
    SELECT 1 FROM keys
     WHERE keys.k IN (v_key, v_plain)
       AND keys.k NOT IN ('', 'di'))
  THEN
    RETURN NULL;
  END IF;
  RETURN v_kept;
END;
$$;

-- The name a new connection to an app gets: its cleaned name, else the domain
-- it returns to, else "An app". The person is the one approving (auth.uid()).
CREATE OR REPLACE FUNCTION public.workspace_api_keys__oauth_app_name(p_client_name text, p_domain text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT coalesce(public.workspace_api_keys__oauth_client_name(p_client_name, auth.uid()), p_domain, 'An app')
$$;

-- Renames connections still named by the old rule (the raw client name,
-- trimmed, 80 characters) to what the new rule gives their person. Answers how
-- many changed; a second run changes nothing.
CREATE OR REPLACE FUNCTION public.workspace_api_keys__renormalize_oauth_names()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.workspace_api_keys k
     SET name = n.name
    FROM (SELECT k2.id,
                 coalesce(public.workspace_api_keys__oauth_client_name(c.client_name, k2.created_by),
                          k2.oauth_client_domain, 'An app') AS name
            FROM public.workspace_api_keys k2
            JOIN auth.oauth_clients c ON c.id = k2.oauth_client_id
           WHERE k2.name = left(nullif(btrim(coalesce(c.client_name, '')), ''), 80)) n
   WHERE k.id = n.id
     AND k.name IS DISTINCT FROM n.name;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.workspace_api_keys__oauth_name_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.workspace_api_keys__oauth_client_name(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.workspace_api_keys__oauth_app_name(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.workspace_api_keys__renormalize_oauth_names() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys__oauth_name_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys__oauth_client_name(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys__oauth_app_name(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys__renormalize_oauth_names() TO service_role;

CREATE OR REPLACE FUNCTION public.workspace_api_keys_oauth_request(p_authorization_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_client_id uuid;
  v_redirect text;
  v_client_name text;
  v_domain text;
  v_scheme text;
  v_conn public.workspace_api_keys;
  v_full jsonb;
  v_others jsonb;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in to connect an app.' USING ERRCODE = '42501';
  END IF;
  SELECT a.client_id, a.redirect_uri, c.client_name INTO v_client_id, v_redirect, v_client_name
    FROM auth.oauth_authorizations a
    JOIN auth.oauth_clients c ON c.id = a.client_id AND c.deleted_at IS NULL
    WHERE a.authorization_id = p_authorization_id
      AND a.user_id = v_me
      AND a.status IN ('pending', 'approved')
      AND a.expires_at > now();
  IF v_client_id IS NULL THEN
    RAISE EXCEPTION 'This sign-in link has expired. Go back to the app and connect again.'
      USING ERRCODE = 'P0002';
  END IF;

  -- As connect stores it (20261023200000): NULL, not '', when unreadable.
  v_scheme := nullif(lower(substring(btrim(v_redirect) FROM '^([a-zA-Z][a-zA-Z0-9+.-]*):')), '');
  -- The same host connect stores as oauth_client_domain.
  v_domain := public.workspace_api_keys__oauth_redirect_host(v_redirect);

  SELECT * INTO v_conn FROM public.workspace_api_keys k
    WHERE k.created_by = v_me AND k.oauth_client_id = v_client_id AND k.revoked_at IS NULL;

  SELECT coalesce(jsonb_agg(w.id ORDER BY w.id), '[]'::jsonb) INTO v_full
    FROM public.workspaces w
    WHERE w.deleted_at IS NULL
      AND (w.owner_id = v_me OR EXISTS (
            SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = w.id AND m.user_id = v_me))
      AND public.workspace_api_keys_can_manage(w.id)
      AND (SELECT count(*) FROM public.workspace_api_keys k
           WHERE k.workspace_id = w.id AND k.revoked_at IS NULL
             AND (k.expires_at IS NULL OR k.expires_at > now())
             AND k.id IS DISTINCT FROM v_conn.id) >= 20;

  -- MCPO-5 follow-up: the person's other live connections to the same app
  -- (Claude registers anew on every Connect, leaving identical "Claude"
  -- rows), newest use first, so the page can offer to replace them.
  -- recently_used: used in the last two minutes (the connector stamps
  -- last_used_at at most once a minute), so it may be the one in use now.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id,
           'workspace_id', o.workspace_id,
           'name', o.name,
           'created_at', o.created_at,
           'last_used_at', o.last_used_at,
           'recently_used', coalesce(o.last_used_at > now() - interval '2 minutes', false)
         ) ORDER BY o.last_used_at DESC NULLS LAST, o.created_at DESC, o.id), '[]'::jsonb)
    INTO v_others
    FROM (SELECT k.* FROM public.workspace_api_keys k
          WHERE public.workspace_api_keys__same_oauth_app(
                  k, v_me, v_client_id,
                  public.workspace_api_keys__oauth_app_name(v_client_name, v_domain), v_scheme, v_domain)
          ORDER BY k.last_used_at DESC NULLS LAST, k.created_at DESC, k.id
          LIMIT 10) o;

  RETURN jsonb_build_object(
    'client_id', v_client_id,
    -- macro-oauth-client-name: the cleaned name, NULL when nothing is left or
    -- it is refused (the screen then names the app by client_domain).
    'app_name', public.workspace_api_keys__oauth_client_name(v_client_name, v_me),
    'client_domain', v_domain,
    'client_scheme', v_scheme,
    'connection', CASE WHEN v_conn.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_conn.id,
      'workspace_id', v_conn.workspace_id,
      'name', v_conn.name,
      'scopes', v_conn.scopes,
      'expires_at', v_conn.expires_at,
      'include_private_chat', v_conn.include_private_chat
    ) END,
    'full_workspace_ids', v_full,
    'others', v_others
  );
END;
$$;

REVOKE ALL ON FUNCTION public.workspace_api_keys_oauth_request(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_api_keys_oauth_request(text) TO authenticated;

SELECT public.workspace_api_keys__renormalize_oauth_names();
