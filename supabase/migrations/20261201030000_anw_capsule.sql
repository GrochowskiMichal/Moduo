-- ANW-13 (specs/anw-v1.md decision 16, AC19): the capsule.
--
-- anw_capsule(ws, type, id, budget_tokens default 4000, types default NULL):
-- a ranked, access-filtered, budgeted pack of context around any item the
-- caller (a person, or a D.I. through its key: perm_actor_id() is the person)
-- can see. One hop, then two, one query each; hop 2 only through hop-1 items
-- the caller can see, and never an item already in hop 1.
--
-- Ranking within a hop: link kind (spawned-from 5, blocks 4, references 3,
-- conversation-of 3, works-at 2, others 1), then recency (the later of the
-- registry row and the item's latest module_activity: a task's registry row
-- moves only on a title change), then human involvement (how many people
-- worked on it in module_activity; a D.I. or an app doesn't count).
--
-- Access: perm_can_see_entity per item, on the types a capsule serves. A key
-- gets only its own workspace and the types of the modules it holds View on
-- (as registry__search), never chat; `types` narrows further (the connector
-- passes the key's registry types).
--
-- Budget: tokens ≈ characters ÷ 4 of each item as it is returned (its JSON),
-- so the budget bounds what the agent reads. Mail, chat and buckets give their
-- title only; tasks, notes, events, contacts and companies add their text.
-- Nothing here writes. New functions only; nothing is redefined.

-- ── Activity, by item ───────────────────────────────────────────────────────
-- module_activity_entity_idx leads with module, which a capsule doesn't know;
-- this one finds an item's latest activity and its people by item alone.
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS module_activity_item_idx
  ON public.module_activity (workspace_id, entity_type, entity_id, created_at DESC);

-- ── Helpers ─────────────────────────────────────────────────────────────────

-- Link kind weight (decision 16).
CREATE OR REPLACE FUNCTION public.anw__capsule_weight(p_kind text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE p_kind
    WHEN 'spawned-from' THEN 5
    WHEN 'blocks' THEN 4
    WHEN 'references' THEN 3
    WHEN 'conversation-of' THEN 3
    WHEN 'works-at' THEN 2
    ELSE 1
  END
$function$;

COMMENT ON FUNCTION public.anw__capsule_weight(text) IS
  'ANW-13: a link kind''s weight in a capsule (spec decision 16). Internal.';

REVOKE ALL ON FUNCTION public.anw__capsule_weight(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__capsule_weight(text) TO service_role;

-- An item's text beyond its title, at most 2000 characters, or NULL. Mail is
-- titles only (its body never leaves the mailbox), and so are chat and every
-- other type. Callers check access first.
CREATE OR REPLACE FUNCTION public.anw__capsule_text(p_type text, p_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT nullif(btrim(left(CASE p_type
    WHEN 'task' THEN (SELECT t.description FROM public.tasks t WHERE t.id = p_id)
    WHEN 'note' THEN (SELECT b.body_text FROM public.note_bodies b WHERE b.note_id = p_id)
    WHEN 'event' THEN (SELECT e.description FROM public.calendar_events e WHERE e.id = p_id)
    WHEN 'contact' THEN (SELECT c.notes_inline FROM public.contacts c WHERE c.id = p_id)
    WHEN 'company' THEN (SELECT c.notes_inline FROM public.companies c WHERE c.id = p_id)
  END, 2000)), '')
$function$;

COMMENT ON FUNCTION public.anw__capsule_text(text, uuid) IS
  'ANW-13: an item''s text for a capsule (task description, note body, event description, contact or company notes), at most 2000 characters; NULL for mail and every other type. No access check: the caller''s. Internal.';

REVOKE ALL ON FUNCTION public.anw__capsule_text(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__capsule_text(text, uuid) TO service_role;

-- What an item costs: its JSON as returned, ÷ 4, rounded up.
CREATE OR REPLACE FUNCTION public.anw__capsule_tokens(p_item jsonb)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT ceil(char_length((p_item - 'tokens')::text) / 4.0)::int
$function$;

COMMENT ON FUNCTION public.anw__capsule_tokens(jsonb) IS
  'ANW-13: a capsule entry''s tokens, its JSON (without the tokens key) in characters ÷ 4, rounded up. Internal.';

REVOKE ALL ON FUNCTION public.anw__capsule_tokens(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__capsule_tokens(jsonb) TO service_role;

-- ── The capsule ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw_capsule(
  p_workspace_id uuid,
  p_type text,
  p_id uuid,
  p_budget_tokens integer DEFAULT 4000,
  p_types text[] DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- A hub item stays cheap: per hop, candidates are access-checked in order
  -- of the cheap keys (link weight, recency) until c_scan + 1 visible ones
  -- are found, and never more than c_check of them; only the first c_scan
  -- visible get the people count. Hop 2 starts from the c_front best hop-1
  -- items. A visible item left out is trimming. What lies past c_check isn't
  -- looked at and isn't flagged: flagging it would tell the caller how many
  -- hidden neighbours an item has.
  c_scan constant int := 400;
  c_check constant int := 2000;
  c_front constant int := 50;
  v_me uuid := public.perm_actor_id();
  v_key uuid := public.module_api_key_id();
  v_budget int := coalesce(p_budget_tokens, 4000);
  v_types text[];
  v_title text;
  v_text text;
  v_item jsonb;
  v_over int;
  v_used int;
  v_truncated boolean := false;
  v_item_only boolean := false;
  v_hit1 boolean;
  v_hit2 boolean;
  v_hop1 jsonb;
  v_hop2 jsonb;
  v_ht text[];
  v_hi uuid[];
  v_items jsonb := '[]'::jsonb;
  v_it jsonb;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  -- A key answers only in its own workspace.
  IF v_key IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.workspace_api_keys k
        WHERE k.id = v_key AND k.workspace_id = p_workspace_id AND k.revoked_at IS NULL
          AND (k.expires_at IS NULL OR k.expires_at > now())) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  IF v_budget < 1 THEN
    RAISE EXCEPTION 'The budget must be at least one token.' USING ERRCODE = '22023';
  END IF;

  -- The types a capsule serves, narrowed by p_types; for a key, only those of
  -- modules it holds View on, and never chat (perm_can_see_entity refuses it).
  v_types := ARRAY(
    SELECT s.t
      FROM (SELECT x AS t,
                   CASE x WHEN 'task' THEN 'tasks' WHEN 'bucket' THEN 'tasks' WHEN 'note' THEN 'notes'
                          WHEN 'contact' THEN 'contacts' WHEN 'company' THEN 'contacts'
                          WHEN 'event' THEN 'calendar' WHEN 'email_thread' THEN 'email'
                          WHEN 'chat_channel' THEN 'chat' END AS m
              FROM unnest(ARRAY['task', 'bucket', 'note', 'contact', 'company', 'event',
                                'email_thread', 'chat_channel']) AS x
             WHERE p_types IS NULL OR x = ANY (p_types)) s
     WHERE v_key IS NULL
        OR (s.m <> 'chat' AND public.module_api_key_scope(p_workspace_id, s.m, s.m) IN ('view', 'edit')));

  -- The item: live in the registry, of a type served, and visible. Missing
  -- and private answer the same.
  SELECT e.label INTO v_title
    FROM public.entities e
   WHERE e.workspace_id = p_workspace_id AND e.entity_type = p_type AND e.entity_id = p_id
     AND e.deleted_at IS NULL
     AND p_type = ANY (v_types);
  IF NOT FOUND OR NOT coalesce(public.perm_can_see_entity(p_workspace_id, p_type, p_id), false) THEN
    RAISE EXCEPTION 'Not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Hop 1: every live link touching the item, either direction; per neighbour
  -- its heaviest link.
  WITH l AS (
    SELECT CASE WHEN el.source_type = p_type AND el.source_id = p_id THEN el.target_type ELSE el.source_type END AS t,
           CASE WHEN el.source_type = p_type AND el.source_id = p_id THEN el.target_id ELSE el.source_id END AS i,
           el.relation_kind AS k
      FROM public.entity_links el
     WHERE el.workspace_id = p_workspace_id AND el.deleted_at IS NULL
       AND ((el.source_type = p_type AND el.source_id = p_id)
         OR (el.target_type = p_type AND el.target_id = p_id))
  ), best AS MATERIALIZED (
    SELECT DISTINCT ON (l.t, l.i) l.t, l.i, l.k, public.anw__capsule_weight(l.k) AS w
      FROM l
     WHERE NOT (l.t = p_type AND l.i = p_id)
       AND l.t = ANY (v_types)
     ORDER BY l.t, l.i, public.anw__capsule_weight(l.k) DESC, l.k
  ), live AS MATERIALIZED (
    SELECT c.*, row_number() OVER (ORDER BY c.w DESC, c.at DESC, c.t, c.i) AS r
      FROM (SELECT b.t, b.i, b.k, b.w, e.label,
                   greatest(e.updated_at,
                            (SELECT a.created_at FROM public.module_activity a
                              WHERE a.workspace_id = p_workspace_id AND a.entity_type = b.t AND a.entity_id = b.i
                              ORDER BY a.created_at DESC LIMIT 1)) AS at
              FROM best b
              JOIN public.entities e
                ON e.workspace_id = p_workspace_id AND e.entity_type = b.t AND e.entity_id = b.i
               AND e.deleted_at IS NULL) c
  ), seen AS MATERIALIZED (
    -- Sorted first (OFFSET 0 keeps the check out of the sort), so the
    -- check runs in rank order and stops at the limit.
    SELECT lv.*
      FROM (SELECT * FROM live WHERE live.r <= c_check ORDER BY live.r OFFSET 0) lv
     WHERE coalesce(public.perm_can_see_entity(p_workspace_id, lv.t, lv.i), false)
     LIMIT c_scan + 1
  ), ranked AS (
    SELECT s.*,
           (SELECT count(DISTINCT a.actor_id)::int FROM public.module_activity a
             WHERE a.workspace_id = p_workspace_id AND a.entity_type = s.t AND a.entity_id = s.i
               AND a.actor_type = 'user') AS people
      FROM seen s
     WHERE s.r <= (SELECT max(x.r) FROM (SELECT y.r FROM seen y ORDER BY y.r LIMIT c_scan) x)
  ), top AS (
    SELECT r.*, row_number() OVER (ORDER BY r.w DESC, r.at DESC, r.people DESC, r.t, r.i) AS o
      FROM ranked r
  )
  SELECT jsonb_agg(jsonb_build_object(
           'type', tp.t, 'id', tp.i, 'title', tp.label, 'text', public.anw__capsule_text(tp.t, tp.i),
           'kind', tp.k, 'hop', 1, 'via', NULL, 'at', tp.at, 'people', tp.people) ORDER BY tp.o),
         array_agg(tp.t ORDER BY tp.o), array_agg(tp.i ORDER BY tp.o),
         (SELECT count(*) > c_scan FROM seen)
    INTO v_hop1, v_ht, v_hi, v_hit1
    FROM top tp;
  v_hop1 := coalesce(v_hop1, '[]'::jsonb);
  v_truncated := v_truncated OR coalesce(v_hit1, false);

  -- Hop 2: the live links of the best hop-1 items, to anything not in hop 1.
  -- Per item its heaviest link, through the best-ranked hop-1 item.
  IF v_ht IS NOT NULL AND cardinality(v_ht) > 0 THEN
    WITH h AS MATERIALIZED (
      SELECT u.t, u.i, u.o FROM unnest(v_ht, v_hi) WITH ORDINALITY AS u(t, i, o)
    ), f AS MATERIALIZED (
      SELECT h.t, h.i, h.o FROM h WHERE h.o <= c_front
    ), l AS (
      SELECT f.o, f.t AS vt, f.i AS vi, el.target_type AS t, el.target_id AS i, el.relation_kind AS k
        FROM f JOIN public.entity_links el
          ON el.workspace_id = p_workspace_id AND el.deleted_at IS NULL
         AND el.source_type = f.t AND el.source_id = f.i
      UNION ALL
      SELECT f.o, f.t, f.i, el.source_type, el.source_id, el.relation_kind
        FROM f JOIN public.entity_links el
          ON el.workspace_id = p_workspace_id AND el.deleted_at IS NULL
         AND el.target_type = f.t AND el.target_id = f.i
    ), best AS MATERIALIZED (
      SELECT DISTINCT ON (l.t, l.i) l.t, l.i, l.k, l.vt, l.vi, public.anw__capsule_weight(l.k) AS w
        FROM l
       WHERE NOT (l.t = p_type AND l.i = p_id)
         AND NOT EXISTS (SELECT 1 FROM h WHERE h.t = l.t AND h.i = l.i)
         AND l.t = ANY (v_types)
       ORDER BY l.t, l.i, public.anw__capsule_weight(l.k) DESC, l.o
    ), live AS MATERIALIZED (
      SELECT c.*, row_number() OVER (ORDER BY c.w DESC, c.at DESC, c.t, c.i) AS r
        FROM (SELECT b.t, b.i, b.k, b.vt, b.vi, b.w, e.label,
                     greatest(e.updated_at,
                              (SELECT a.created_at FROM public.module_activity a
                                WHERE a.workspace_id = p_workspace_id AND a.entity_type = b.t AND a.entity_id = b.i
                                ORDER BY a.created_at DESC LIMIT 1)) AS at
                FROM best b
                JOIN public.entities e
                  ON e.workspace_id = p_workspace_id AND e.entity_type = b.t AND e.entity_id = b.i
                 AND e.deleted_at IS NULL) c
    ), seen AS MATERIALIZED (
      SELECT lv.*
        FROM (SELECT * FROM live WHERE live.r <= c_check ORDER BY live.r OFFSET 0) lv
       WHERE coalesce(public.perm_can_see_entity(p_workspace_id, lv.t, lv.i), false)
       LIMIT c_scan + 1
    ), ranked AS (
      SELECT s.*,
             (SELECT count(DISTINCT a.actor_id)::int FROM public.module_activity a
               WHERE a.workspace_id = p_workspace_id AND a.entity_type = s.t AND a.entity_id = s.i
                 AND a.actor_type = 'user') AS people
        FROM seen s
       WHERE s.r <= (SELECT max(x.r) FROM (SELECT y.r FROM seen y ORDER BY y.r LIMIT c_scan) x)
    ), top AS (
      SELECT r.*, row_number() OVER (ORDER BY r.w DESC, r.at DESC, r.people DESC, r.t, r.i) AS o2
        FROM ranked r
    )
    SELECT jsonb_agg(jsonb_build_object(
             'type', tp.t, 'id', tp.i, 'title', tp.label, 'text', public.anw__capsule_text(tp.t, tp.i),
             'kind', tp.k, 'hop', 2, 'via', jsonb_build_object('type', tp.vt, 'id', tp.vi),
             'at', tp.at, 'people', tp.people) ORDER BY tp.o2),
           (SELECT count(*) > c_scan FROM seen)
      INTO v_hop2, v_hit2
      FROM top tp;
  END IF;
  v_hop2 := coalesce(v_hop2, '[]'::jsonb);
  -- Hop-1 items past the frontier may have had hop-2 neighbours.
  v_truncated := v_truncated OR coalesce(v_hit2, false)
    OR jsonb_array_length(v_hop1) > c_front;

  -- The item first: its title always, its text as far as the budget goes.
  v_text := public.anw__capsule_text(p_type, p_id);
  v_item := jsonb_build_object('type', p_type, 'id', p_id, 'title', v_title, 'text', v_text);
  IF public.anw__capsule_tokens(v_item) > v_budget THEN
    v_truncated := true;
    v_item_only := true;
    -- Cut the text by what's over (JSON escapes can cost more than one
    -- character each, hence the loop), or drop it.
    FOR n IN 1..8 LOOP
      v_over := public.anw__capsule_tokens(v_item) - v_budget;
      EXIT WHEN v_over <= 0 OR v_text IS NULL;
      v_text := nullif(left(v_text, char_length(v_text) - v_over * 4), '');
      v_item := jsonb_set(v_item, '{text}', coalesce(to_jsonb(v_text), 'null'::jsonb));
    END LOOP;
    IF public.anw__capsule_tokens(v_item) > v_budget THEN
      v_text := NULL;
      v_item := jsonb_set(v_item, '{text}', 'null'::jsonb);
    END IF;
  END IF;
  v_item := v_item || jsonb_build_object('tokens', public.anw__capsule_tokens(v_item));
  v_used := (v_item ->> 'tokens')::int;

  -- Then the neighbours in rank order, until one doesn't fit. A smaller one
  -- further down never jumps it: the ranking holds.
  FOR v_it IN
    SELECT x.j || jsonb_build_object('tokens', public.anw__capsule_tokens(x.j))
      FROM jsonb_array_elements(v_hop1 || v_hop2) WITH ORDINALITY AS x(j, o)
     ORDER BY x.o
  LOOP
    -- An item that didn't fit whole comes alone (spec: the item only).
    IF v_item_only OR v_used + (v_it ->> 'tokens')::int > v_budget THEN
      v_truncated := true;
      EXIT;
    END IF;
    v_items := v_items || jsonb_build_array(v_it);
    v_used := v_used + (v_it ->> 'tokens')::int;
  END LOOP;

  RETURN jsonb_build_object(
    'item', v_item,
    'items', v_items,
    'budget_tokens', v_budget,
    'used_tokens', v_used,
    'truncated', v_truncated);
END;
$function$;

COMMENT ON FUNCTION public.anw_capsule(uuid, text, uuid, integer, text[]) IS
  'ANW-13: a capsule of context around an item the caller can see: {item, items[{type, id, title, text, kind, hop, via, at, people, tokens}], budget_tokens, used_tokens, truncated}. Hop 1 then hop 2, ranked by link kind, recency (registry or latest activity), human involvement; access per item (perm_can_see_entity), a key only on its modules'' types; tokens ≈ characters ÷ 4 of each entry''s JSON; mail titles only. p_types narrows the types. Members only; refuses while ANW is off; "Not found." for a missing or hidden item.';

REVOKE ALL ON FUNCTION public.anw_capsule(uuid, text, uuid, integer, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_capsule(uuid, text, uuid, integer, text[]) TO authenticated, service_role;
