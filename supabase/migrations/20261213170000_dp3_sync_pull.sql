-- DP-3 (specs/data-plane.md AC6, AC12; decision 4): sync_pull, one read for
-- a Tasks catch-up or a first-load phase. Each lane is one of the store's
-- tables (SYNC_SOURCES in apps/app/src/lib/runtime.web.tasks.ts), read exactly
-- as its per-table read reads it: the same table, columns and filters, a
-- first load's live rows by id (tasks in two parts, open first) or a delta's
-- rows stamped since the cursor, deleted ones included, by (updated_at, id).
-- The hard-delete lanes (queue, tag links, relations) also read their
-- tombstones since the cursor, by (deleted_at, row_id).
--
-- SECURITY INVOKER and STABLE: every read runs under the caller's RLS, as the
-- per-table reads do, in one snapshot. The kernel computes every cursor and
-- keyset and passes them in; the server computes none.
--
-- Input: a JSON array of lanes, each
--   {lane, since (text|null), part ('open'|'rest'|null), after ({stamp, id}|null),
--    limit, tombstones_after ({stamp, id}|null), tombstones_limit}.
-- Output: one entry per lane, in the order asked,
--   {lane, rows, more, tombstones, tombstones_more}.
-- A lane reads at most 5,000 rows (and 5,000 tombstones), and one call at most
-- 20,000 in all: a lane past either says more, and the client asks again with
-- its keyset, so no call runs near the 8 s statement timeout PostgREST gives
-- authenticated. Timestamps stay text in the JSON (kernel/stamps.ts).

CREATE OR REPLACE FUNCTION public.sync_pull(p_workspace_id uuid, p_lanes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  c_lane_cap constant integer := 5000;
  c_lanes_cap constant integer := 64;
  v_budget integer := 20000;
  v_out jsonb := '[]'::jsonb;
  v_in jsonb;
  v_lane text;
  v_tbl text;
  v_cols text[];
  v_filter text;
  v_tomb boolean;
  v_since timestamptz;
  v_part text;
  v_after_id uuid;
  v_after_stamp timestamptz;
  v_limit integer;
  v_json text;
  v_where text;
  v_stamp text;
  v_rows jsonb;
  v_more boolean;
  v_glimit integer;
  v_gafter_id uuid;
  v_gafter_stamp timestamptz;
  v_graves jsonb;
  v_gmore boolean;
BEGIN
  IF jsonb_typeof(p_lanes) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'sync_pull: lanes must be a JSON array' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_lanes) > c_lanes_cap THEN
    RAISE EXCEPTION 'sync_pull: at most % lanes a call', c_lanes_cap USING ERRCODE = '22023';
  END IF;

  FOR v_in IN SELECT x.e FROM jsonb_array_elements(p_lanes) WITH ORDINALITY AS x(e, n) ORDER BY x.n LOOP
    v_lane := v_in ->> 'lane';
    -- The lane's table, columns (NULL: every column), filter and kind, as
    -- SYNC_SOURCES reads them.
    SELECT m.tbl, m.cols, m.filter, m.tomb INTO v_tbl, v_cols, v_filter, v_tomb
    FROM (VALUES
      ('tasks', 'tasks', NULL::text[], NULL::text, false),
      ('buckets', 'buckets', NULL, NULL, false),
      ('statuses', 'project_statuses', NULL, NULL, false),
      ('completions', 'task_completions', NULL, NULL, false),
      ('tags', 'tags', NULL, NULL, false),
      ('comments', 'comments', ARRAY['id', 'entity_id', 'updated_at', 'deleted_at'],
       't.entity_type = ''task''', false),
      ('queue', 'task_queue', NULL, NULL, true),
      ('tagLinks', 'tag_links', NULL, NULL, true),
      ('relations', 'task_relations', NULL, NULL, true),
      ('areas', 'areas', NULL, NULL, false),
      ('sections', 'sections', NULL, NULL, false),
      ('teams', 'teams', NULL, NULL, false),
      ('teamMembers', 'team_members', NULL, NULL, false),
      ('sessions', 'task_sessions', NULL, NULL, false),
      ('reminders', 'task_reminders', NULL, NULL, false),
      ('waiting', 'task_waiting', NULL, NULL, false),
      ('views', 'task_views', NULL, NULL, false),
      ('agentSessions', 'agent_sessions', NULL, NULL, false),
      ('attachments', 'attachments', ARRAY['id', 'entity_id', 'status', 'updated_at', 'deleted_at'],
       't.entity_type = ''task'' AND t.status = ''ready''', false)
    ) AS m(lane, tbl, cols, filter, tomb)
    WHERE m.lane = v_lane;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'sync_pull: unknown lane %', coalesce(v_lane, '(none)') USING ERRCODE = '22023';
    END IF;

    v_part := v_in ->> 'part';
    IF v_part IS NOT NULL AND v_part NOT IN ('open', 'rest') THEN
      RAISE EXCEPTION 'sync_pull: unknown tasks part %', v_part USING ERRCODE = '22023';
    END IF;
    v_since := (v_in ->> 'since')::timestamptz;
    v_after_id := (v_in -> 'after' ->> 'id')::uuid;
    v_after_stamp := (v_in -> 'after' ->> 'stamp')::timestamptz;
    IF v_since IS NOT NULL AND (v_after_id IS NULL) <> (v_after_stamp IS NULL) THEN
      RAISE EXCEPTION 'sync_pull: a delta reads on after a stamp and an id' USING ERRCODE = '22023';
    END IF;
    IF v_since IS NULL AND v_after_stamp IS NOT NULL AND v_after_id IS NULL THEN
      RAISE EXCEPTION 'sync_pull: a first load reads on after an id' USING ERRCODE = '22023';
    END IF;
    v_limit := least(greatest(coalesce((v_in ->> 'limit')::integer, c_lane_cap), 0), c_lane_cap, v_budget);

    -- The row as the per-table read selects it.
    IF v_cols IS NULL THEN
      v_json := 'to_jsonb(t)';
    ELSE
      SELECT 'jsonb_build_object(' || string_agg(format('%L, t.%I', c, c), ', ' ORDER BY n) || ')'
        INTO v_json FROM unnest(v_cols) WITH ORDINALITY AS u(c, n);
    END IF;

    v_where := 't.workspace_id = $1';
    IF v_filter IS NOT NULL THEN
      v_where := v_where || ' AND ' || v_filter;
    END IF;
    IF v_since IS NULL THEN
      -- A first load: live rows by id (a tombstoned table has no deleted_at).
      IF NOT v_tomb THEN
        v_where := v_where || ' AND t.deleted_at IS NULL';
      END IF;
      IF v_lane = 'tasks' AND v_part = 'open' THEN
        v_where := v_where || ' AND t.status_category IN (''todo'', ''in_progress'')';
      ELSIF v_lane = 'tasks' AND v_part = 'rest' THEN
        v_where := v_where
          || ' AND (t.status_category IS NULL OR t.status_category NOT IN (''todo'', ''in_progress''))';
      END IF;
      IF v_after_id IS NOT NULL THEN
        v_where := v_where || ' AND t.id > $3';
      END IF;
      v_stamp := 'NULL::timestamptz';
    ELSE
      -- A delta: every row stamped since, deleted ones included, by (updated_at, id).
      v_where := v_where || ' AND t.updated_at >= $2';
      IF v_after_id IS NOT NULL THEN
        v_where := v_where || ' AND (t.updated_at, t.id) > ($4, $3)';
      END IF;
      v_stamp := 't.updated_at';
    END IF;

    -- One past the limit tells whether more remain. A stream the client has
    -- read through asks for nothing (limit 0): it isn't read again. A lane cut
    -- to 0 by the call's budget still is, to say whether more remain.
    IF (v_in ->> 'limit')::integer = 0 THEN
      v_rows := '[]'::jsonb;
    ELSE
      EXECUTE format(
        'SELECT coalesce(jsonb_agg(s.j ORDER BY s.stamp, s.id), ''[]''::jsonb)
           FROM (SELECT %1$s AS j, %2$s AS stamp, t.id
                   FROM public.%3$I t
                  WHERE %4$s
                  ORDER BY %2$s, t.id
                  LIMIT $5) s',
        v_json, v_stamp, v_tbl, v_where)
        INTO v_rows
        USING p_workspace_id, v_since, v_after_id, v_after_stamp, v_limit + 1;
    END IF;
    v_more := jsonb_array_length(v_rows) > v_limit;
    IF v_more THEN
      v_rows := v_rows - v_limit;
    END IF;
    v_budget := v_budget - jsonb_array_length(v_rows);

    -- A hard-delete lane's delta: its tombstones since, by (deleted_at, row_id).
    v_graves := '[]'::jsonb;
    v_gmore := false;
    IF v_tomb AND v_since IS NOT NULL AND (v_in ->> 'tombstones_limit')::integer IS DISTINCT FROM 0 THEN
      v_glimit := least(greatest(coalesce((v_in ->> 'tombstones_limit')::integer, c_lane_cap), 0),
                        c_lane_cap, v_budget);
      v_gafter_id := (v_in -> 'tombstones_after' ->> 'id')::uuid;
      v_gafter_stamp := (v_in -> 'tombstones_after' ->> 'stamp')::timestamptz;
      IF (v_gafter_id IS NULL) <> (v_gafter_stamp IS NULL) THEN
        RAISE EXCEPTION 'sync_pull: tombstones read on after a stamp and an id' USING ERRCODE = '22023';
      END IF;
      SELECT coalesce(jsonb_agg(jsonb_build_object('row_id', s.row_id, 'deleted_at', s.deleted_at)
                                ORDER BY s.deleted_at, s.row_id), '[]'::jsonb)
        INTO v_graves
        FROM (SELECT g.row_id, g.deleted_at
                FROM public.sync_tombstones g
               WHERE g.workspace_id = p_workspace_id
                 AND g.table_name = v_tbl
                 AND g.deleted_at >= v_since
                 AND (v_gafter_id IS NULL OR (g.deleted_at, g.row_id) > (v_gafter_stamp, v_gafter_id))
               ORDER BY g.deleted_at, g.row_id
               LIMIT v_glimit + 1) s;
      v_gmore := jsonb_array_length(v_graves) > v_glimit;
      IF v_gmore THEN
        v_graves := v_graves - v_glimit;
      END IF;
      v_budget := v_budget - jsonb_array_length(v_graves);
    END IF;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'lane', v_lane,
      'rows', v_rows,
      'more', v_more,
      'tombstones', v_graves,
      'tombstones_more', v_gmore));
  END LOOP;
  RETURN v_out;
END;
$fn$;

COMMENT ON FUNCTION public.sync_pull(uuid, jsonb) IS
  'DP-3: a Tasks catch-up or first-load phase in one read, every lane under the caller''s RLS.';

REVOKE ALL ON FUNCTION public.sync_pull(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_pull(uuid, jsonb) TO authenticated, service_role;
