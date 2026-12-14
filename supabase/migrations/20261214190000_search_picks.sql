-- SN-12: Search learns (specs/search-and-new.md AC16; Assumption 11; call 36 a).
--
-- When you open a result after typing, the bar remembers that pick for those
-- letters; next time the same letters rank it right after exact titles.
-- "Reset what Search learned" (Settings → Keyboard) clears it.
--
--   1. search_picks (user_id, workspace_id, query_key, entity_type, entity_id,
--      picks, last_at): what a query led you to open, per workspace, private to
--      you. Clients read their own rows (search_all is SECURITY INVOKER and reads
--      them under RLS); every write goes through the ops below.
--   2. search__fold(text): a query or title folded (unaccented, lower case,
--      punctuation as spaces, spaces collapsed); search__pick_key(text): a query's first three folded
--      letters, the key a pick is kept under (null under two letters).
--   3. search_op_record_pick(ws, query, type, id): the bar records a pick. An
--      API key's call records nothing (agents never teach Search). Only an item
--      in that workspace the caller can see. Pruned to 500 per person per
--      workspace. search_op_clear_picks() clears every workspace's (the Reset
--      lives in personal Settings).
--   4. search__picked(picks, last_at): the learned term in 0..1 (log-scaled,
--      10 picks = 1, halving every 30 days; under 0.05 it is forgotten).
--   5. search_all: a rank band of its own for picked rows, cut into the live
--      body (pg_temp.recut, as GS-8 cut search__frecency):
--        0 a task's exact handle;
--        1 an exact title (the folded title is the folded query; a message's
--          title is its author's name, so never a message);
--        2 picked for these letters;
--        3 the other exact hits;
--        4 typo-forgiven titles.
--      Picked rows order by the learned term, then the score. The score itself
--      (0.55 text, 0.15 recency, 0.20 your opens, 0.10 context) is unchanged.
--      The signature is unchanged too (SN-15 adds p_filters later).
--   6. account_erase_workspace_data removes the person's picks; the foreign
--      keys cascade with the account and the workspace too.

-- ── 1. The table ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.search_picks (
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  query_key text NOT NULL CHECK (char_length(query_key) BETWEEN 2 AND 3),
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  picks integer NOT NULL DEFAULT 1 CHECK (picks >= 1),
  last_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, workspace_id, query_key, entity_type, entity_id)
);

-- Pruning reads a person's rows in a workspace, newest first.
CREATE INDEX IF NOT EXISTS search_picks_recent_idx
  ON public.search_picks (user_id, workspace_id, last_at DESC);
-- A workspace's delete cascades here (DP-9: every foreign key has an index).
CREATE INDEX IF NOT EXISTS search_picks_workspace_idx
  ON public.search_picks (workspace_id);

COMMENT ON TABLE public.search_picks IS
  'Search (SN-12): what a query''s first letters led a person to open, per workspace, for search_all''s learned band. Private to its person; written only through search_op_record_pick and search_op_clear_picks.';

ALTER TABLE public.search_picks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS search_picks_select_own ON public.search_picks;
CREATE POLICY search_picks_select_own ON public.search_picks
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.search_picks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.search_picks TO authenticated;
GRANT ALL ON public.search_picks TO service_role;

-- ── 2. Folding and the key ───────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.search__fold(p_text text)
  RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  SET search_path = ''
AS $$
  -- Punctuation is no letter: a quoted query ("Wombat") or "e-mail" folds as its words.
  SELECT pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.regexp_replace(
           pg_catalog.lower(public.search__unaccent(coalesce(p_text, ''))),
           '[^[:alnum:]]+', ' ', 'g'), '\s+', ' ', 'g'))
$$;

COMMENT ON FUNCTION public.search__fold(text) IS
  'Search (SN-12): text folded for comparing a title with a query: unaccented, lower case, punctuation as spaces, spaces collapsed.';

CREATE OR REPLACE FUNCTION public.search__pick_key(p_query text)
  RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  SET search_path = ''
AS $$
  SELECT CASE WHEN pg_catalog.char_length(public.search__fold(p_query)) < 2 THEN NULL
              ELSE pg_catalog.left(public.search__fold(p_query), 3) END
$$;

COMMENT ON FUNCTION public.search__pick_key(text) IS
  'Search (SN-12): the key a pick is kept under: the query''s first three folded letters; null under two.';

-- ── 3. Recording and clearing ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.search_op_record_pick(p_workspace_id uuid, p_query text,
                                                        p_entity_type text, p_entity_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_key text := public.search__pick_key(p_query);
  v_type text := CASE lower(btrim(coalesce(p_entity_type, '')))
                   WHEN 'chat_message' THEN 'chat_message'
                   WHEN 'chat_channel' THEN 'chat_channel'
                   ELSE public.search__recent_type(p_entity_type) END;
BEGIN
  -- Only a person's own picks teach Search: an API key (its agent) never does.
  IF v_me IS NULL OR public.module_api_key_id() IS NOT NULL
     OR p_workspace_id IS NULL OR p_entity_id IS NULL OR v_type IS NULL OR v_key IS NULL THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.workspace_members m
                  WHERE m.workspace_id = p_workspace_id AND m.user_id = v_me) THEN
    RETURN false;
  END IF;
  -- An item in this workspace the caller may open: Recent's check for the
  -- registry's types, the registry's own for a conversation or a message
  -- (perm_can_see_entity checks their workspace).
  IF v_type IN ('chat_message', 'chat_channel') THEN
    IF NOT coalesce(public.perm_can_see_entity(p_workspace_id, v_type, p_entity_id), false) THEN
      RETURN false;
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.search__recent_item(p_workspace_id, v_type, p_entity_id)) THEN
    RETURN false;
  END IF;

  INSERT INTO public.search_picks AS p (user_id, workspace_id, query_key, entity_type, entity_id, picks, last_at)
  VALUES (v_me, p_workspace_id, v_key, v_type, p_entity_id, 1, now())
  ON CONFLICT (user_id, workspace_id, query_key, entity_type, entity_id)
  DO UPDATE SET last_at = now(), picks = least(p.picks, 999999) + 1;

  -- Keep the 500 newest per person per workspace.
  DELETE FROM public.search_picks p
   WHERE p.user_id = v_me AND p.workspace_id = p_workspace_id
     AND (p.query_key, p.entity_type, p.entity_id) IN (
       SELECT k.query_key, k.entity_type, k.entity_id FROM public.search_picks k
        WHERE k.user_id = v_me AND k.workspace_id = p_workspace_id
        ORDER BY k.last_at DESC, k.query_key, k.entity_type, k.entity_id
        OFFSET 500);
  RETURN true;
END;
$$;

COMMENT ON FUNCTION public.search_op_record_pick(uuid, text, text, uuid) IS
  'Search (SN-12): records that the caller opened an item they can see after typing a query, under the query''s first three letters. An API key records nothing. Keeps the 500 newest per person per workspace. True when recorded.';

CREATE OR REPLACE FUNCTION public.search_op_clear_picks()
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_n integer;
BEGIN
  IF v_me IS NULL OR public.module_api_key_id() IS NOT NULL THEN
    RETURN 0;
  END IF;
  DELETE FROM public.search_picks p WHERE p.user_id = v_me;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

COMMENT ON FUNCTION public.search_op_clear_picks() IS
  'Search (SN-12): "Reset what Search learned": clears every pick of the caller''s, in every workspace. Returns how many it removed.';

-- ── 4. The learned term ──────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.search__picked(p_picks integer, p_last timestamptz)
  RETURNS real
  LANGUAGE sql STABLE
  SET search_path = ''
AS $$
  -- Under 0.05 a pick is forgotten (0): one pick lifts for about 11 weeks, ten for
  -- about 4 months, so an old habit doesn't sit above fresh exact hits for good.
  SELECT CASE WHEN v < 0.05 THEN 0::real ELSE v::real END
    FROM (SELECT CASE WHEN p_picks IS NULL OR p_picks < 1 OR p_last IS NULL THEN 0
            ELSE least(1.0, ln(1 + p_picks) / ln(11.0)
                   * power(0.5, greatest(extract(epoch FROM (now() - p_last)), 0) / (30 * 86400.0)))
          END AS v) x
$$;

COMMENT ON FUNCTION public.search__picked(integer, timestamptz) IS
  'Search (SN-12): how strongly a query''s letters led to an item, in 0..1 (log-scaled, 10 picks = 1, halving every 30 days); 0 without a pick or under 0.05 (forgotten). search_all''s learned band.';

-- ── 5. search_all ────────────────────────────────────────────────────────────
-- Cut into the live body, one step at a time, each compiling alone. A re-run
-- finds each new text and skips it.

CREATE OR REPLACE FUNCTION pg_temp.recut(p_fn regprocedure, p_old text, p_new text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_def text := pg_get_functiondef(p_fn);
BEGIN
  IF position(p_new IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(p_old IN v_def) = 0 THEN
    RAISE EXCEPTION '% isn''t the body this migration expects; redefine it by hand.', p_fn;
  END IF;
  EXECUTE replace(v_def, p_old, p_new);
END;
$$;

-- (a) The folded query and its key, once per call.
SELECT pg_temp.recut('public.search_all(uuid, text, text[], integer, text, uuid)'::regprocedure,
$o$  v_ctx boolean := false;
$o$,
$n$  v_ctx boolean := false;
  -- SN-12: an exact title is the folded query; picks are kept under its first letters.
  v_fold text := public.search__fold(p_query);
  v_pick_key text := public.search__pick_key(p_query);
$n$);

-- (b) Each row's learned term and its band. A key (no auth.uid()) reads no
-- picks, and says so outright.
SELECT pg_temp.recut('public.search_all(uuid, text, text[], integer, text, uuid)'::regprocedure,
$o$             (count(*) OVER (PARTITION BY o.entity_type))::integer AS total
        FROM kept o
$o$,
$n$             (count(*) OVER (PARTITION BY o.entity_type))::integer AS total,
             pk.v AS picked,
             CASE WHEN o.tier = 0 THEN 0
                  -- A message's title is its author's name, never an exact title.
                  WHEN o.entity_type <> 'chat_message' AND public.search__fold(o.title) = v_fold THEN 1
                  WHEN pk.v > 0 THEN 2
                  ELSE 2 + o.tier END AS band
        FROM kept o
        CROSS JOIN LATERAL (
          SELECT coalesce((SELECT public.search__picked(sp.picks, sp.last_at)
                             FROM public.search_picks sp
                            WHERE sp.user_id = auth.uid() AND public.module_api_key_id() IS NULL
                              AND sp.workspace_id = p_workspace_id AND sp.query_key = v_pick_key
                              AND sp.entity_type = o.entity_type AND sp.entity_id = o.entity_id), 0)::real AS v
        ) pk
$n$);

-- (c) Order by band (both the list and each type's rows).
SELECT pg_temp.recut('public.search_all(uuid, text, text[], integer, text, uuid)'::regprocedure,
$o$ORDER BY s.tier, s.sc DESC,$o$,
$n$ORDER BY s.band, s.picked DESC, s.sc DESC,$n$);

COMMENT ON FUNCTION public.search_all(uuid, text, text[], integer, text, uuid) IS
  'Search (GS-3, GS-8, SN-12): ⌘K''s one search. Merges every module''s <module>__search (registry__search for types not yet on the contract), orders by band (a task''s handle, exact titles, what you picked for these letters, other exact hits, typo-forgiven titles), then score (0.55 text, 0.15 recency, 0.20 your own opens, 0.10 context), and returns up to limit_per_type rows per type with the type''s total and one Top result. SECURITY INVOKER: every hit comes from a module function that resolves the caller.';

-- ── 6. Account erasure ───────────────────────────────────────────────────────

SELECT pg_temp.recut('public.account_erase_workspace_data(uuid, boolean)'::regprocedure,
$o$  v_search_recents integer;
$o$,
$n$  v_search_recents integer;
  v_search_picks integer;
$n$);
SELECT pg_temp.recut('public.account_erase_workspace_data(uuid, boolean)'::regprocedure,
$o$  SELECT count(*) INTO v_search_recents FROM public.search_recents x WHERE x.user_id = p_user;
$o$,
$n$  SELECT count(*) INTO v_search_recents FROM public.search_recents x WHERE x.user_id = p_user;
  -- SN-12: what their searches learned, in every workspace.
  SELECT count(*) INTO v_search_picks FROM public.search_picks x WHERE x.user_id = p_user;
$n$);
SELECT pg_temp.recut('public.account_erase_workspace_data(uuid, boolean)'::regprocedure,
$o$jsonb_build_object('search_recents_deleted', v_search_recents)$o$,
$n$jsonb_build_object('search_recents_deleted', v_search_recents, 'search_picks_deleted', v_search_picks)$n$);
SELECT pg_temp.recut('public.account_erase_workspace_data(uuid, boolean)'::regprocedure,
$o$  DELETE FROM public.search_recents x WHERE x.user_id = p_user;
$o$,
$n$  DELETE FROM public.search_recents x WHERE x.user_id = p_user;
  DELETE FROM public.search_picks x WHERE x.user_id = p_user;
$n$);

-- ── 7. Grants ────────────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION public.account_erase_workspace_data(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_erase_workspace_data(uuid, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.search_all(uuid, text, text[], integer, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_all(uuid, text, text[], integer, text, uuid) TO authenticated, service_role;

-- App RPCs: the caller is read from the request, never an argument.
REVOKE ALL ON FUNCTION public.search_op_record_pick(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_op_record_pick(uuid, text, text, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.search_op_clear_picks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_op_clear_picks() TO authenticated, service_role;

-- Pure helpers search_all (SECURITY INVOKER) calls: they read only their
-- arguments (and the clock), so a client may hold EXECUTE.
REVOKE ALL ON FUNCTION public.search__fold(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search__fold(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.search__pick_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search__pick_key(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.search__picked(integer, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search__picked(integer, timestamptz) TO authenticated, service_role;

DO $do$
DECLARE
  f text;
  v_def text := pg_get_functiondef('public.search_all(uuid, text, text[], integer, text, uuid)'::regprocedure);
BEGIN
  FOREACH f IN ARRAY ARRAY['public.search_op_record_pick(uuid, text, text, uuid)',
                           'public.search_op_clear_picks()',
                           'public.search_all(uuid, text, text[], integer, text, uuid)',
                           'public.search__fold(text)',
                           'public.search__pick_key(text)',
                           'public.search__picked(integer, timestamptz)'] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', f, 'EXECUTE')
       OR NOT has_function_privilege('service_role', f, 'EXECUTE') THEN
      RAISE EXCEPTION '% must be callable by authenticated and service_role, never anon.', f;
    END IF;
  END LOOP;
  IF has_table_privilege('anon', 'public.search_picks', 'SELECT')
     OR has_table_privilege('authenticated', 'public.search_picks', 'INSERT')
     OR has_table_privilege('authenticated', 'public.search_picks', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.search_picks', 'DELETE') THEN
    RAISE EXCEPTION 'search_picks: clients may only read their own rows.';
  END IF;
  -- Every later full rewrite of search_all keeps both personal terms and stays
  -- SECURITY INVOKER (GS-3, GS-8).
  IF position('search__frecency' IN v_def) = 0 OR position('search__picked' IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_all lost a personal term (search__frecency, search__picked).';
  END IF;
  IF (SELECT prosecdef FROM pg_proc
       WHERE oid = 'public.search_all(uuid, text, text[], integer, text, uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'search_all must stay SECURITY INVOKER (GS-3).';
  END IF;
  IF position('search_picks' IN pg_get_functiondef(
       'public.account_erase_workspace_data(uuid, boolean)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'account erasure must remove search_picks.';
  END IF;
END;
$do$;
