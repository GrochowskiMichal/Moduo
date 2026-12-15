-- SN-15: Module filters on the server (specs/search-and-new.md AC9, call 10 a).
--
-- Scoped Search shows each module's own filter chips. Tasks, Mail and Chat
-- filter through engines that already read their filters (SN-3); Notes,
-- Calendar and Contacts filter here, on the server, before each module's limit.
--
--   1. Pure readers of a filter value: search__filter_uuid, search__filter_text,
--      search__filter_range. An absent key (or JSON null) is no filter; a value
--      of the wrong shape matches nothing, so a broken filter never widens.
--   2. search__tagged(ws, type, id, tag): the item carries that live tag.
--   3. search_all gains one optional `p_filters jsonb` and hands each module
--      its own part:
--        {"notes":    {"folder": <note id> | "inbox" | "pages",
--                      "tag": <tag id>,
--                      "edited": {"from": <instant>, "to": <instant>}},
--         "calendar": {"calendar": <calendar id>,
--                      "date": {"from": <instant>, "to": <instant>}},
--         "contacts": {"company": <company id>, "tag": <tag id>, "status": <text>}}
--      Unknown keys are ignored. A module's filters narrow only that module's
--      rows; the others' come through as before. Every module function still
--      resolves the caller (perm_actor_id(): a person or an API key's person)
--      and checks each row as it did, so a filter only narrows.
--        - notes__search: "folder" keeps the notes inside a page you can see
--          (any depth, not the page itself), or inside Inbox or Pages; "tag"
--          the notes tagged so; "edited" those last edited (updated_at, what
--          Notes shows as Edited) in [from, to).
--        - events__search: "calendar" keeps that calendar's events; "date"
--          the events that overlap [from, to). A repeating event's row is its
--          first occurrence: it is kept when the series starts before `to`
--          and its UNTIL (if any) is not before `from` (a COUNT-limited
--          series reads as ongoing).
--        - contacts__search and companies__search: "company" keeps that
--          company's people and the company's own row; "tag" the people and
--          companies tagged so; "status" the people with that status ("" is
--          no status), never a company.
--      The new signatures replace the old ones (dropped, so PostgREST never
--      sees two): every call that names fewer arguments still resolves.
--   4. search_filter_choices(ws, module): the values a chip's menu offers,
--      found with each search function's own rule (only what that search
--      could return for the caller): Notes' folders and tags, Calendar's
--      calendars, Contacts' companies, tags and statuses.
--
-- search_all stays SECURITY INVOKER (GS-3) and keeps both personal terms
-- (search__frecency, GS-8; search__picked, SN-12) and the band ordering; the
-- closing DO block checks it.

-- Refuse first: this builds on SN-12's search_all body (20261214190000).
-- (A re-run finds the new signature and goes on: plpgsql doesn't promise to
-- skip the rest of an AND, so the checks are nested.)
DO $do$
DECLARE
  v_old regprocedure := to_regprocedure('public.search_all(uuid, text, text[], integer, text, uuid)');
BEGIN
  IF to_regprocedure('public.search_all(uuid, text, text[], integer, text, uuid, jsonb)') IS NULL THEN
    IF v_old IS NULL THEN
      RAISE EXCEPTION 'SN-15 needs SN-12''s search_all (20261214190000_search_picks.sql) first.';
    END IF;
    IF position('search__picked' IN pg_get_functiondef(v_old)) = 0 THEN
      RAISE EXCEPTION 'SN-15 needs SN-12''s search_all (20261214190000_search_picks.sql) first.';
    END IF;
  END IF;
END;
$do$;

-- ── 1. Reading a filter value ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.search__filter_uuid(p_value jsonb)
  RETURNS uuid
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  SET search_path = ''
AS $$
  -- The nil uuid is no row's id: a malformed id matches nothing.
  SELECT CASE
           WHEN p_value IS NULL OR pg_catalog.jsonb_typeof(p_value) = 'null' THEN NULL
           WHEN pg_catalog.jsonb_typeof(p_value) = 'string'
                AND (p_value #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             THEN (p_value #>> '{}')::uuid
           ELSE '00000000-0000-0000-0000-000000000000'::uuid
         END
$$;

COMMENT ON FUNCTION public.search__filter_uuid(jsonb) IS
  'Search (SN-15): a filter''s id. Null when the key is absent or null; the nil uuid (matches nothing) when it is not an id.';

CREATE OR REPLACE FUNCTION public.search__filter_text(p_value jsonb)
  RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  SET search_path = ''
AS $$
  -- Trimmed and lower case, as statuses and folder words are kept; U+0001 is
  -- no stored value, so a filter that isn't text matches nothing.
  SELECT CASE
           WHEN p_value IS NULL OR pg_catalog.jsonb_typeof(p_value) = 'null' THEN NULL
           WHEN pg_catalog.jsonb_typeof(p_value) = 'string'
             THEN pg_catalog.lower(pg_catalog.btrim(pg_catalog.left(p_value #>> '{}', 200)))
           ELSE pg_catalog.chr(1)
         END
$$;

COMMENT ON FUNCTION public.search__filter_text(jsonb) IS
  'Search (SN-15): a filter''s word, trimmed and lower case. Null when the key is absent or null; a value nothing is stored as when it is not text.';

CREATE OR REPLACE FUNCTION public.search__filter_range(p_value jsonb)
  RETURNS tstzrange
  LANGUAGE plpgsql STABLE
  SET search_path = ''
AS $$
DECLARE
  v_from timestamptz;
  v_to timestamptz;
BEGIN
  IF p_value IS NULL OR pg_catalog.jsonb_typeof(p_value) = 'null' THEN
    RETURN NULL;
  END IF;
  IF pg_catalog.jsonb_typeof(p_value) <> 'object' THEN
    RETURN 'empty'::tstzrange;
  END IF;
  -- Either end may be left open; {} is no filter.
  IF NOT (p_value ? 'from') AND NOT (p_value ? 'to') THEN
    RETURN NULL;
  END IF;
  BEGIN
    IF p_value ? 'from' AND pg_catalog.jsonb_typeof(p_value -> 'from') <> 'null' THEN
      IF pg_catalog.jsonb_typeof(p_value -> 'from') <> 'string' THEN
        RETURN 'empty'::tstzrange;
      END IF;
      v_from := (p_value ->> 'from')::timestamptz;
    END IF;
    IF p_value ? 'to' AND pg_catalog.jsonb_typeof(p_value -> 'to') <> 'null' THEN
      IF pg_catalog.jsonb_typeof(p_value -> 'to') <> 'string' THEN
        RETURN 'empty'::tstzrange;
      END IF;
      v_to := (p_value ->> 'to')::timestamptz;
    END IF;
    RETURN pg_catalog.tstzrange(v_from, v_to, '[)');
  EXCEPTION WHEN OTHERS THEN
    -- Not an instant, or `to` before `from`: matches nothing.
    RETURN 'empty'::tstzrange;
  END;
END;
$$;

COMMENT ON FUNCTION public.search__filter_range(jsonb) IS
  'Search (SN-15): a filter''s span, {"from", "to"} instants, either end open, as [from, to). Null when the key is absent, null or {}; empty (matches nothing) when it is malformed.';

-- ── 2. Tagged ────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.search__tagged(p_workspace_id uuid, p_entity_type text,
                                                 p_entity_id uuid, p_tag_id uuid)
  RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.tag_links tl
      JOIN public.tags t ON t.id = tl.tag_id AND t.deleted_at IS NULL
     WHERE tl.workspace_id = p_workspace_id
       AND tl.entity_type = p_entity_type
       AND tl.entity_id = p_entity_id
       AND tl.tag_id = p_tag_id)
$$;

COMMENT ON FUNCTION public.search__tagged(uuid, text, uuid, uuid) IS
  'Search (SN-15): the item carries that live tag. Called by the module search functions (SECURITY DEFINER) on rows they have already checked.';

-- ── 3. The module functions and search_all ───────────────────────────────────
-- Each is cut from its live body, one text at a time; each text must occur
-- exactly once. The new signature is created beside the old, which is then
-- dropped. A re-run finds the new signature and skips.

CREATE OR REPLACE FUNCTION pg_temp.recut_to(p_old regprocedure, p_new text, p_cuts text[])
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_def text;
  i integer;
BEGIN
  IF to_regprocedure(p_new) IS NOT NULL THEN
    RETURN;
  END IF;
  v_def := pg_get_functiondef(p_old);
  FOR i IN 1 .. array_length(p_cuts, 1) / 2 LOOP
    IF (length(v_def) - length(replace(v_def, p_cuts[2 * i - 1], ''))) / length(p_cuts[2 * i - 1]) <> 1 THEN
      RAISE EXCEPTION '% isn''t the body this migration expects (cut %); redefine it by hand.', p_old, i;
    END IF;
    v_def := replace(v_def, p_cuts[2 * i - 1], p_cuts[2 * i]);
  END LOOP;
  EXECUTE v_def;
  IF to_regprocedure(p_new) IS NULL THEN
    RAISE EXCEPTION 'cutting % did not make %.', p_old, p_new;
  END IF;
  EXECUTE format('DROP FUNCTION %s', p_old);
END;
$$;

-- (a) notes__search: folder, tag, edited.
SELECT pg_temp.recut_to(
  to_regprocedure('public.notes__search(uuid, text, integer)'),
  'public.notes__search(uuid, text, integer, jsonb)',
  ARRAY[
$o$p_limit integer)
 RETURNS TABLE($o$,
$n$p_limit integer, p_filters jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE($n$,

$o$  v_kinds text[] := '{}';
BEGIN
$o$,
$n$  v_kinds text[] := '{}';
  -- SN-15: Search's Notes filters (unknown keys ignored; a malformed value matches nothing).
  v_folder text := public.search__filter_text(p_filters -> 'folder');
  v_folder_id uuid;
  v_tag uuid := public.search__filter_uuid(p_filters -> 'tag');
  v_edited tstzrange := public.search__filter_range(p_filters -> 'edited');
  v_pick uuid[];
BEGIN
$n$,

$o$  IF cardinality(v_vis) = 0 THEN
    RETURN;
  END IF;
$o$,
$n$  IF cardinality(v_vis) = 0 THEN
    RETURN;
  END IF;
  -- SN-15: the notes the filters keep, out of those visible (the parent paths
  -- below still read every visible note). A folder is a page you can see.
  v_pick := v_vis;
  IF v_folder IS NOT NULL OR v_tag IS NOT NULL OR v_edited IS NOT NULL THEN
    IF v_folder IS NOT NULL AND v_folder NOT IN ('inbox', 'pages') THEN
      v_folder_id := public.search__filter_uuid(pg_catalog.to_jsonb(v_folder));
      IF NOT (v_folder_id = ANY (v_vis)) THEN
        RETURN;
      END IF;
    END IF;
    v_pick := ARRAY(
      WITH RECURSIVE tree(id, depth) AS (
        SELECT n.id, 0
          FROM public.notes n
         WHERE v_folder IS NOT NULL
           AND n.workspace_id = p_workspace_id
           AND n.deleted_at IS NULL
           AND CASE v_folder
                 WHEN 'inbox' THEN n.parent_id IS NULL AND n.in_inbox
                 WHEN 'pages' THEN n.parent_id IS NULL AND NOT n.in_inbox
                 ELSE n.parent_id = v_folder_id
               END
        UNION ALL
        SELECT c.id, t.depth + 1
          FROM tree t
          JOIN public.notes c ON c.parent_id = t.id
         WHERE c.workspace_id = p_workspace_id
           AND c.deleted_at IS NULL
           AND t.depth < 32
      )
      SELECT n.id
        FROM unnest(v_vis) AS u(id)
        JOIN public.notes n ON n.id = u.id
       WHERE (v_folder IS NULL OR n.id IN (SELECT tree.id FROM tree))
         AND (v_tag IS NULL OR n.id IN (
               SELECT tl.entity_id
                 FROM public.tag_links tl
                 JOIN public.tags t ON t.id = tl.tag_id AND t.deleted_at IS NULL
                WHERE tl.workspace_id = p_workspace_id
                  AND tl.entity_type = 'note'
                  AND tl.tag_id = v_tag))
         AND (v_edited IS NULL OR n.updated_at OPERATOR(pg_catalog.<@) v_edited));
    IF cardinality(v_pick) = 0 THEN
      RETURN;
    END IF;
  END IF;
$n$,

$o$  vis AS MATERIALIZED (SELECT u.id FROM unnest(v_vis) AS u(id)),
  ranked AS ($o$,
$n$  vis AS MATERIALIZED (SELECT u.id FROM unnest(v_pick) AS u(id)),
  ranked AS ($n$,

$o$      vis AS MATERIALIZED (SELECT u.id FROM unnest(v_vis) AS u(id)),
      fuzzy AS ($o$,
$n$      vis AS MATERIALIZED (SELECT u.id FROM unnest(v_pick) AS u(id)),
      fuzzy AS ($n$
  ]);

-- (b) events__search: calendar, date.
CREATE OR REPLACE FUNCTION public.events__search_keep(p_calendar_ref uuid, p_start timestamptz,
                                                      p_end timestamptz, p_rule text,
                                                      p_calendar uuid, p_date tstzrange)
  RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = ''
AS $$
  SELECT (p_calendar IS NULL OR p_calendar_ref = p_calendar)
     AND (p_date IS NULL
          OR CASE
               WHEN p_rule IS NOT NULL THEN
                 -- A series: it has started by the span's end and hasn't ended before it.
                 NOT pg_catalog.isempty(p_date)
                 AND (pg_catalog.upper_inf(p_date) OR p_start < pg_catalog.upper(p_date))
                 -- UNTIL's digits compared as text: a rule with an impossible date
                 -- (no CHECK guards it) never makes the whole search fail.
                 AND (pg_catalog.lower_inf(p_date)
                      OR pg_catalog.substring(p_rule, 'UNTIL=([0-9]{8})') IS NULL
                      OR pg_catalog.substring(p_rule, 'UNTIL=([0-9]{8})')
                           >= pg_catalog.to_char((pg_catalog.lower(p_date) AT TIME ZONE 'UTC')::date - 1,
                                                 'YYYYMMDD'))
               ELSE
                 -- [start, end): an event ending at midnight isn't on the next day.
                 -- A zero-length event is the one instant [start, start].
                 pg_catalog.tstzrange(p_start, greatest(p_end, p_start),
                                      CASE WHEN p_end > p_start THEN '[)' ELSE '[]' END)
                   OPERATOR(pg_catalog.&&) p_date
             END)
$$;

COMMENT ON FUNCTION public.events__search_keep(uuid, timestamptz, timestamptz, text, uuid, tstzrange) IS
  'Search (SN-15): an event row Calendar''s filters keep: on that calendar, and overlapping the span with its [start, end) (a series: started by its end, its UNTIL not before its start; a COUNT-limited series reads as ongoing).';

SELECT pg_temp.recut_to(
  to_regprocedure('public.events__search(uuid, text, integer)'),
  'public.events__search(uuid, text, integer, jsonb)',
  ARRAY[
$o$p_limit integer)
 RETURNS TABLE($o$,
$n$p_limit integer, p_filters jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE($n$,

$o$  v_threshold text;
BEGIN
$o$,
$n$  v_threshold text;
  -- SN-15: Search's Calendar filters (unknown keys ignored; a malformed value matches nothing).
  v_calendar uuid := public.search__filter_uuid(p_filters -> 'calendar');
  v_date tstzrange := public.search__filter_range(p_filters -> 'date');
BEGIN
$n$,

$o$       AND public.events__search_tsv(e.title, e.description, e.location, e.attendees) OPERATOR(pg_catalog.@@) v_q
  ),$o$,
$n$       AND public.events__search_tsv(e.title, e.description, e.location, e.attendees) OPERATOR(pg_catalog.@@) v_q
       AND public.events__search_keep(e.calendar_ref, e.start_time, e.end_time, e.recurrence_rule, v_calendar, v_date)
  ),$n$,

$o$           AND v_fuzzy OPERATOR(extensions.<%) pg_catalog.lower(public.search__unaccent(e.title))
$o$,
$n$           AND v_fuzzy OPERATOR(extensions.<%) pg_catalog.lower(public.search__unaccent(e.title))
           AND public.events__search_keep(e.calendar_ref, e.start_time, e.end_time, e.recurrence_rule, v_calendar, v_date)
$n$
  ]);

-- (c) contacts__search: company, tag, status.
SELECT pg_temp.recut_to(
  to_regprocedure('public.contacts__search(uuid, text, integer)'),
  'public.contacts__search(uuid, text, integer, jsonb)',
  ARRAY[
$o$p_limit integer)
 RETURNS TABLE($o$,
$n$p_limit integer, p_filters jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE($n$,

$o$  r record;
BEGIN
$o$,
$n$  r record;
  -- SN-15: Search's Contacts filters (unknown keys ignored; a malformed value matches nothing).
  v_company uuid := public.search__filter_uuid(p_filters -> 'company');
  v_tag uuid := public.search__filter_uuid(p_filters -> 'tag');
  v_status text := public.search__filter_text(p_filters -> 'status');
BEGIN
$n$,

$o$         AND public.contacts__search_tsv(c.name, c.title, c.email, c.emails) OPERATOR(pg_catalog.@@) v_q
    )$o$,
$n$         AND public.contacts__search_tsv(c.name, c.title, c.email, c.emails) OPERATOR(pg_catalog.@@) v_q
         AND (v_company IS NULL OR c.company_id = v_company)
         AND (v_status IS NULL OR c.status = v_status)
         AND (v_tag IS NULL OR public.search__tagged(p_workspace_id, 'contact', c.id, v_tag))
    )$n$,

$o$             AND v_fuzzy OPERATOR(extensions.<%) pg_catalog.lower(public.search__unaccent(c.name))
$o$,
$n$             AND v_fuzzy OPERATOR(extensions.<%) pg_catalog.lower(public.search__unaccent(c.name))
             AND (v_company IS NULL OR c.company_id = v_company)
             AND (v_status IS NULL OR c.status = v_status)
             AND (v_tag IS NULL OR public.search__tagged(p_workspace_id, 'contact', c.id, v_tag))
$n$
  ]);

-- (d) companies__search: company (its own row), tag; a status filter is for people.
SELECT pg_temp.recut_to(
  to_regprocedure('public.companies__search(uuid, text, integer)'),
  'public.companies__search(uuid, text, integer, jsonb)',
  ARRAY[
$o$p_limit integer)
 RETURNS TABLE($o$,
$n$p_limit integer, p_filters jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE($n$,

$o$  r record;
BEGIN
$o$,
$n$  r record;
  -- SN-15: Search's Contacts filters (unknown keys ignored; a malformed value matches nothing).
  v_company uuid := public.search__filter_uuid(p_filters -> 'company');
  v_tag uuid := public.search__filter_uuid(p_filters -> 'tag');
  v_status text := public.search__filter_text(p_filters -> 'status');
BEGIN
$n$,

$o$  v_q := public.search__query(p_query);
  IF v_q IS NULL THEN
    RETURN;
  END IF;
$o$,
$n$  v_q := public.search__query(p_query);
  IF v_q IS NULL THEN
    RETURN;
  END IF;
  -- A status belongs to people: no company has one.
  IF v_status IS NOT NULL THEN
    RETURN;
  END IF;
$n$,

$o$         AND public.companies__search_tsv(co.name, co.domains, co.website) OPERATOR(pg_catalog.@@) v_q
    )$o$,
$n$         AND public.companies__search_tsv(co.name, co.domains, co.website) OPERATOR(pg_catalog.@@) v_q
         AND (v_company IS NULL OR co.id = v_company)
         AND (v_tag IS NULL OR public.search__tagged(p_workspace_id, 'company', co.id, v_tag))
    )$n$,

$o$             AND v_fuzzy OPERATOR(extensions.<%) pg_catalog.lower(public.search__unaccent(co.name))
$o$,
$n$             AND v_fuzzy OPERATOR(extensions.<%) pg_catalog.lower(public.search__unaccent(co.name))
             AND (v_company IS NULL OR co.id = v_company)
             AND (v_tag IS NULL OR public.search__tagged(p_workspace_id, 'company', co.id, v_tag))
$n$
  ]);

-- (e) search_all: p_filters, each module's part handed down.
SELECT pg_temp.recut_to(
  to_regprocedure('public.search_all(uuid, text, text[], integer, text, uuid)'),
  'public.search_all(uuid, text, text[], integer, text, uuid, jsonb)',
  ARRAY[
$o$p_context_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE($o$,
$n$p_context_id uuid DEFAULT NULL::uuid, p_filters jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE($n$,

$o$public.notes__search(p_workspace_id, p_query, 50) n$o$,
$n$public.notes__search(p_workspace_id, p_query, 50, v_filters -> 'notes') n$n$,

$o$public.contacts__search(p_workspace_id, p_query, 50) c$o$,
$n$public.contacts__search(p_workspace_id, p_query, 50, v_filters -> 'contacts') c$n$,

$o$public.companies__search(p_workspace_id, p_query, 50) c$o$,
$n$public.companies__search(p_workspace_id, p_query, 50, v_filters -> 'contacts') c$n$,

$o$public.events__search(p_workspace_id, p_query, 50) e$o$,
$n$public.events__search(p_workspace_id, p_query, 50, v_filters -> 'calendar') e$n$,

$o$  v_ctx boolean := false;
$o$,
$n$  v_ctx boolean := false;
  -- SN-15: each module's own filters (an object per module; anything else is none).
  v_filters jsonb := CASE WHEN pg_catalog.jsonb_typeof(p_filters) = 'object' THEN p_filters END;
$n$
  ]);

COMMENT ON FUNCTION public.search_all(uuid, text, text[], integer, text, uuid, jsonb) IS
  'Search (GS-3, GS-8, SN-12, SN-15): ⌘K''s one search. Merges every module''s <module>__search (registry__search for types not yet on the contract), orders by band (a task''s handle, exact titles, what you picked for these letters, other exact hits, typo-forgiven titles), then score (0.55 text, 0.15 recency, 0.20 your own opens, 0.10 context), and returns up to limit_per_type rows per type with the type''s total and one Top result. p_filters holds each module''s own filters ({"notes": {folder, tag, edited}, "calendar": {calendar, date}, "contacts": {company, tag, status}}); they narrow that module''s rows only, unknown keys ignored. SECURITY INVOKER: every hit comes from a module function that resolves the caller.';

COMMENT ON FUNCTION public.notes__search(uuid, text, integer, jsonb) IS
  'Search (GS-2, SN-15): notes the caller can open matching the query, titles before bodies, typo-forgiven titles when exact matching finds fewer than 3. p_filters: folder (a page''s id, inbox or pages), tag, edited {from, to}.';
COMMENT ON FUNCTION public.events__search(uuid, text, integer, jsonb) IS
  'Search (GS-5, SN-15): events the caller can see matching the query. p_filters: calendar, date {from, to}.';
COMMENT ON FUNCTION public.contacts__search(uuid, text, integer, jsonb) IS
  'Search (GS-5, SN-15): people the caller can see matching the query. p_filters: company, tag, status.';
COMMENT ON FUNCTION public.companies__search(uuid, text, integer, jsonb) IS
  'Search (GS-5, SN-15): companies the caller can see matching the query. p_filters: company (its own row), tag; a status keeps none.';

-- ── 4. A chip's menu ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.search_filter_choices(p_workspace_id uuid, p_module text)
  RETURNS TABLE(filter text, value text, label text, detail text)
  LANGUAGE plpgsql
  STABLE SECURITY DEFINER
  SET search_path = ''
  SET statement_timeout = '5s'
AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := public.perm_actor_id();
  v_module text := lower(btrim(coalesce(p_module, '')));
  v_vis uuid[];
  v_n integer;
  r record;
BEGIN
  IF v_actor IS NULL OR p_workspace_id IS NULL THEN
    RETURN;
  END IF;

  IF v_module = 'notes' THEN
    IF public.notes_module_permission(p_workspace_id) NOT IN ('view', 'edit', 'admin') THEN
      RETURN;
    END IF;
    v_vis := public.notes__visible_ids(p_workspace_id, v_actor);
    IF cardinality(v_vis) = 0 THEN
      RETURN;
    END IF;
    -- Folders: pages you can see with a page you can see inside, named with
    -- their parent when you can see it.
    RETURN QUERY
      WITH vis AS MATERIALIZED (SELECT u.id FROM unnest(v_vis) AS u(id))
      SELECT 'folder'::text, f.id::text,
             coalesce(nullif(pg_catalog.btrim(f.title), ''), 'Untitled'),
             nullif(pg_catalog.btrim(p.title), '')
        FROM public.notes f
        JOIN vis ON vis.id = f.id
        LEFT JOIN public.notes p ON p.id = f.parent_id AND p.deleted_at IS NULL
                                 AND p.id IN (SELECT vis.id FROM vis)
       WHERE f.workspace_id = p_workspace_id
         AND f.deleted_at IS NULL
         AND EXISTS (SELECT 1 FROM public.notes c JOIN vis cv ON cv.id = c.id
                      WHERE c.parent_id = f.id AND c.deleted_at IS NULL)
       ORDER BY pg_catalog.lower(coalesce(nullif(pg_catalog.btrim(f.title), ''), 'Untitled')), f.id
       LIMIT 100;
    -- Tags on a note you can see.
    RETURN QUERY
      SELECT 'tag'::text, t.id::text, t.name, NULL::text
        FROM public.tags t
       WHERE t.workspace_id = p_workspace_id
         AND t.deleted_at IS NULL
         AND EXISTS (SELECT 1 FROM public.tag_links tl
                      WHERE tl.workspace_id = p_workspace_id AND tl.tag_id = t.id
                        AND tl.entity_type = 'note' AND tl.entity_id = ANY (v_vis))
       ORDER BY pg_catalog.lower(t.name), t.id
       LIMIT 100;
    RETURN;
  END IF;

  IF v_module = 'calendar' THEN
    -- events__search's rule: your calendars, and those shared with you to view.
    IF public.calendar_module_permission(p_workspace_id) NOT IN ('view', 'edit', 'admin')
       OR public.perm_ceiling_rank(p_workspace_id, v_actor, 'calendar') < 2 THEN
      RETURN;
    END IF;
    RETURN QUERY
      SELECT 'calendar'::text, c.id::text,
             coalesce(nullif(pg_catalog.btrim(c.name), ''), 'Calendar'),
             CASE WHEN c.owner_id = v_actor THEN NULL
                  ELSE nullif(pg_catalog.btrim(pr.display_name), '') END
        FROM public.calendars c
        LEFT JOIN public.profiles pr ON pr.id = c.owner_id
       WHERE c.workspace_id = p_workspace_id
         AND c.deleted_at IS NULL
         AND (c.owner_id = v_actor OR public.share_direct_rank('calendar', c.id, v_actor) >= 2)
       ORDER BY (c.owner_id = v_actor) DESC, pg_catalog.lower(c.name), c.id
       LIMIT 50;
    RETURN;
  END IF;

  IF v_module = 'contacts' THEN
    IF public.contacts_module_permission(p_workspace_id) NOT IN ('view', 'edit', 'admin') THEN
      RETURN;
    END IF;
    -- Companies you can see, as companies__search checks them (first 100 of the first 1000).
    v_n := 0;
    FOR r IN
      SELECT co.id, co.name FROM public.companies co
       WHERE co.workspace_id = p_workspace_id AND co.deleted_at IS NULL
       ORDER BY pg_catalog.lower(co.name), co.id
       LIMIT 1000
    LOOP
      EXIT WHEN v_n >= 100;
      IF public.can_access('company', r.id, 'view', v_actor) THEN
        v_n := v_n + 1;
        filter := 'company'; value := r.id::text;
        label := coalesce(nullif(pg_catalog.btrim(r.name), ''), 'Untitled'); detail := NULL;
        RETURN NEXT;
      END IF;
    END LOOP;
    -- Tags on a person or company you can see.
    FOR r IN
      SELECT t.id, t.name FROM public.tags t
       WHERE t.workspace_id = p_workspace_id AND t.deleted_at IS NULL
       ORDER BY pg_catalog.lower(t.name), t.id
       LIMIT 200
    LOOP
      IF EXISTS (SELECT 1 FROM (SELECT tl.entity_type, tl.entity_id FROM public.tag_links tl
                                 WHERE tl.workspace_id = p_workspace_id AND tl.tag_id = r.id
                                   AND tl.entity_type IN ('contact', 'company')
                                 LIMIT 50) l
                  WHERE public.can_access(l.entity_type, l.entity_id, 'view', v_actor)) THEN
        filter := 'tag'; value := r.id::text; label := r.name; detail := NULL;
        RETURN NEXT;
      END IF;
    END LOOP;
    -- Statuses a person you can see has ("" when one has none: the app's "No status").
    FOR r IN
      SELECT DISTINCT c.status FROM public.contacts c
       WHERE c.workspace_id = p_workspace_id AND c.deleted_at IS NULL
       ORDER BY c.status
       LIMIT 50
    LOOP
      IF EXISTS (SELECT 1 FROM (SELECT c.id FROM public.contacts c
                                 WHERE c.workspace_id = p_workspace_id AND c.deleted_at IS NULL
                                   AND c.status = r.status
                                 LIMIT 50) x
                  WHERE public.can_access('contact', x.id, 'view', v_actor)) THEN
        filter := 'status'; value := r.status; label := r.status; detail := NULL;
        RETURN NEXT;
      END IF;
    END LOOP;
    RETURN;
  END IF;
END;
$$;

COMMENT ON FUNCTION public.search_filter_choices(uuid, text) IS
  'Search (SN-15): what a scoped Search''s filter chips offer, by the module search''s own rule: notes (folders: pages you can see with a page inside, and tags on notes you can see), calendar (your calendars and those shared with you to view), contacts (companies, tags and statuses of people and companies you can see). An unknown module answers nothing.';

-- ── 5. Grants ────────────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION public.search_all(uuid, text, text[], integer, text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_all(uuid, text, text[], integer, text, uuid, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.search_filter_choices(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_filter_choices(uuid, text) TO authenticated, service_role;

-- The module functions keep their grants (GS-2, GS-5): search_all is SECURITY
-- INVOKER, so a client holds EXECUTE on what it calls; each resolves the caller.
REVOKE ALL ON FUNCTION public.notes__search(uuid, text, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notes__search(uuid, text, integer, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.events__search(uuid, text, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.events__search(uuid, text, integer, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.contacts__search(uuid, text, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contacts__search(uuid, text, integer, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.companies__search(uuid, text, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.companies__search(uuid, text, integer, jsonb) TO authenticated, service_role;

-- Pure readers of the filter values: they read only their arguments.
REVOKE ALL ON FUNCTION public.search__filter_uuid(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search__filter_uuid(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.search__filter_text(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search__filter_text(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.search__filter_range(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search__filter_range(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.events__search_keep(uuid, timestamptz, timestamptz, text, uuid, tstzrange) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.events__search_keep(uuid, timestamptz, timestamptz, text, uuid, tstzrange) TO authenticated, service_role;

-- search__tagged reads tag links: only the definer search functions call it.
REVOKE ALL ON FUNCTION public.search__tagged(uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search__tagged(uuid, text, uuid, uuid) TO service_role;

DO $do$
DECLARE
  f text;
  v_def text := pg_get_functiondef('public.search_all(uuid, text, text[], integer, text, uuid, jsonb)'::regprocedure);
BEGIN
  FOREACH f IN ARRAY ARRAY['public.search_all(uuid, text, text[], integer, text, uuid, jsonb)',
                           'public.search_filter_choices(uuid, text)',
                           'public.notes__search(uuid, text, integer, jsonb)',
                           'public.events__search(uuid, text, integer, jsonb)',
                           'public.contacts__search(uuid, text, integer, jsonb)',
                           'public.companies__search(uuid, text, integer, jsonb)',
                           'public.search__filter_uuid(jsonb)',
                           'public.search__filter_text(jsonb)',
                           'public.search__filter_range(jsonb)',
                           'public.events__search_keep(uuid, timestamp with time zone, timestamp with time zone, text, uuid, tstzrange)'] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', f, 'EXECUTE')
       OR NOT has_function_privilege('service_role', f, 'EXECUTE') THEN
      RAISE EXCEPTION '% must be callable by authenticated and service_role, never anon.', f;
    END IF;
  END LOOP;
  IF has_function_privilege('anon', 'public.search__tagged(uuid, text, uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.search__tagged(uuid, text, uuid, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.search__tagged(uuid, text, uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'search__tagged is for the definer search functions and service_role only.';
  END IF;
  -- The old signatures are gone, so PostgREST never sees two.
  IF to_regprocedure('public.search_all(uuid, text, text[], integer, text, uuid)') IS NOT NULL
     OR to_regprocedure('public.notes__search(uuid, text, integer)') IS NOT NULL
     OR to_regprocedure('public.events__search(uuid, text, integer)') IS NOT NULL
     OR to_regprocedure('public.contacts__search(uuid, text, integer)') IS NOT NULL
     OR to_regprocedure('public.companies__search(uuid, text, integer)') IS NOT NULL THEN
    RAISE EXCEPTION 'an old search signature is still there.';
  END IF;
  -- Every full rewrite of search_all keeps both personal terms, the band
  -- ordering in both windows, SECURITY INVOKER and its 5 s cap (GS-3, GS-8, SN-12).
  IF position('search__frecency' IN v_def) = 0 OR position('search__picked' IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_all lost a personal term (search__frecency, search__picked).';
  END IF;
  IF (length(v_def) - length(replace(v_def, 'ORDER BY s.band, s.picked DESC, s.sc DESC', '')))
       / length('ORDER BY s.band, s.picked DESC, s.sc DESC') <> 2 THEN
    RAISE EXCEPTION 'search_all must order both windows by band, picked, score.';
  END IF;
  IF (SELECT prosecdef FROM pg_proc
       WHERE oid = 'public.search_all(uuid, text, text[], integer, text, uuid, jsonb)'::regprocedure) THEN
    RAISE EXCEPTION 'search_all must stay SECURITY INVOKER (GS-3).';
  END IF;
  IF NOT coalesce((SELECT 'statement_timeout=5s' = ANY (proconfig) FROM pg_proc
                    WHERE oid = 'public.search_all(uuid, text, text[], integer, text, uuid, jsonb)'::regprocedure), false) THEN
    RAISE EXCEPTION 'search_all must keep its 5 s statement_timeout.';
  END IF;
  -- Each module function is still a definer that hands its filters on.
  FOREACH f IN ARRAY ARRAY['public.notes__search(uuid, text, integer, jsonb)',
                           'public.events__search(uuid, text, integer, jsonb)',
                           'public.contacts__search(uuid, text, integer, jsonb)',
                           'public.companies__search(uuid, text, integer, jsonb)'] LOOP
    IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = f::regprocedure)
       OR position('p_filters' IN pg_get_functiondef(f::regprocedure)) = 0 THEN
      RAISE EXCEPTION '% must stay SECURITY DEFINER and read p_filters.', f;
    END IF;
  END LOOP;
END;
$do$;
