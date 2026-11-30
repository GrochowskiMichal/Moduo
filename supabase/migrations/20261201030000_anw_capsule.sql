-- ANW-13 (specs/anw-v1.md decision 16, AC19): the capsule.
--
-- anw_capsule(ws, type, id, budget_tokens default 4000, types default NULL):
-- a ranked, access-filtered, budgeted pack of context around any item the
-- caller (a person, or a D.I. through its key: perm_actor_id() is the person)
-- can see. One hop, then two, one query each. Within a hop: link kind
-- (spawned-from 5, blocks 4, references 3, conversation-of 3, works-at 2,
-- others 1), then recency (the registry's updated_at), then human involvement
-- (how many people worked on it in module_activity; a D.I. or an app doesn't
-- count). Access through perm_can_see_entity, item by item; hop 2 is reached
-- only through items the caller can see. Tokens ≈ characters ÷ 4. Mail, chat
-- and accounts give their title only; tasks, notes, events, contacts and
-- companies add their text. `types` is the connector's: the entity types the
-- key may see. Nothing here writes. New functions only; nothing is redefined.

-- ── Human involvement, by item ──────────────────────────────────────────────
-- module_activity_entity_idx leads with module, which a capsule doesn't know;
-- this partial index counts a person's rows by item alone.
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS module_activity_user_entity_idx
  ON public.module_activity (workspace_id, entity_type, entity_id)
  WHERE actor_type = 'user';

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
  v_hit1 boolean;
  v_hit2 boolean;
  v_me uuid := public.perm_actor_id();
  v_budget int := coalesce(p_budget_tokens, 4000);
  v_title text;
  v_text text;
  v_room int;
  v_used int;
  v_truncated boolean := false;
  v_item_only boolean := false;
  v_hop1 jsonb;
  v_hop2 jsonb;
  v_ft text[];
  v_fi uuid[];
  v_items jsonb := '[]'::jsonb;
  v_it jsonb;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  IF v_budget < 1 THEN
    RAISE EXCEPTION 'The budget must be at least one token.' USING ERRCODE = '22023';
  END IF;

  -- The item: live in the registry, of a type the key may see, and visible.
  -- Missing and private answer the same.
  SELECT e.label INTO v_title
    FROM public.entities e
   WHERE e.workspace_id = p_workspace_id AND e.entity_type = p_type AND e.entity_id = p_id
     AND e.deleted_at IS NULL
     AND (p_types IS NULL OR p_type = ANY (p_types));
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
       AND (p_types IS NULL OR l.t = ANY (p_types))
     ORDER BY l.t, l.i, public.anw__capsule_weight(l.k) DESC, l.k
  ), live AS MATERIALIZED (
    SELECT b.t, b.i, b.k, b.w, e.label, e.updated_at,
           row_number() OVER (ORDER BY b.w DESC, e.updated_at DESC, b.t, b.i) AS r
      FROM best b
      JOIN public.entities e
        ON e.workspace_id = p_workspace_id AND e.entity_type = b.t AND e.entity_id = b.i
       AND e.deleted_at IS NULL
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
    SELECT r.*, row_number() OVER (ORDER BY r.w DESC, r.updated_at DESC, r.people DESC, r.t, r.i) AS o
      FROM ranked r
  )
  SELECT jsonb_agg(jsonb_build_object(
           'type', tp.t, 'id', tp.i, 'title', tp.label, 'text', public.anw__capsule_text(tp.t, tp.i),
           'kind', tp.k, 'hop', 1, 'via', NULL, 'at', tp.updated_at, 'people', tp.people) ORDER BY tp.o),
         (array_agg(tp.t ORDER BY tp.o))[1:c_front], (array_agg(tp.i ORDER BY tp.o))[1:c_front],
         (SELECT count(*) > c_scan FROM seen)
    INTO v_hop1, v_ft, v_fi, v_hit1
    FROM top tp;
  v_hop1 := coalesce(v_hop1, '[]'::jsonb);
  v_truncated := v_truncated OR coalesce(v_hit1, false);

  -- Hop 2: the live links of the hop-1 items, to anything not already in.
  -- Per item its heaviest link, through the best-ranked hop-1 item.
  IF v_ft IS NOT NULL AND cardinality(v_ft) > 0 THEN
    WITH f AS MATERIALIZED (
      SELECT u.t, u.i, u.o FROM unnest(v_ft, v_fi) WITH ORDINALITY AS u(t, i, o)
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
         AND NOT EXISTS (SELECT 1 FROM f WHERE f.t = l.t AND f.i = l.i)
         AND (p_types IS NULL OR l.t = ANY (p_types))
       ORDER BY l.t, l.i, public.anw__capsule_weight(l.k) DESC, l.o
    ), live AS MATERIALIZED (
      SELECT b.*, e.label, e.updated_at,
             row_number() OVER (ORDER BY b.w DESC, e.updated_at DESC, b.t, b.i) AS r
        FROM best b
        JOIN public.entities e
          ON e.workspace_id = p_workspace_id AND e.entity_type = b.t AND e.entity_id = b.i
         AND e.deleted_at IS NULL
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
      SELECT r.*, row_number() OVER (ORDER BY r.w DESC, r.updated_at DESC, r.people DESC, r.t, r.i) AS o2
        FROM ranked r
    )
    SELECT jsonb_agg(jsonb_build_object(
             'type', tp.t, 'id', tp.i, 'title', tp.label, 'text', public.anw__capsule_text(tp.t, tp.i),
             'kind', tp.k, 'hop', 2, 'via', jsonb_build_object('type', tp.vt, 'id', tp.vi),
             'at', tp.updated_at, 'people', tp.people) ORDER BY tp.o2),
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
  IF ceil(char_length(concat_ws(' ', v_title, v_text)) / 4.0)::int > v_budget THEN
    v_truncated := true;
    v_item_only := true;
    v_room := v_budget * 4 - char_length(v_title) - 1;
    v_text := CASE WHEN v_text IS NOT NULL AND v_room >= 1 THEN left(v_text, v_room) END;
  END IF;
  v_used := ceil(char_length(concat_ws(' ', v_title, v_text)) / 4.0)::int;

  -- Then the neighbours in rank order, until one doesn't fit. A smaller one
  -- further down never jumps it: the ranking holds.
  FOR v_it IN
    SELECT x.j || jsonb_build_object('tokens',
             ceil(char_length(concat_ws(' ', x.j ->> 'title', x.j ->> 'text')) / 4.0)::int)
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
    'item', jsonb_build_object(
      'type', p_type, 'id', p_id, 'title', v_title, 'text', v_text,
      'tokens', ceil(char_length(concat_ws(' ', v_title, v_text)) / 4.0)::int),
    'items', v_items,
    'budget_tokens', v_budget,
    'used_tokens', v_used,
    'truncated', v_truncated);
END;
$function$;

COMMENT ON FUNCTION public.anw_capsule(uuid, text, uuid, integer, text[]) IS
  'ANW-13: a capsule of context around an item the caller can see: {item, items[{type, id, title, text, kind, hop, via, at, people, tokens}], budget_tokens, used_tokens, truncated}. Hop 1 then hop 2, ranked by link kind, recency, human involvement; access per item (perm_can_see_entity); tokens ≈ characters ÷ 4; mail titles only. p_types narrows to the types a key may see. Members only; refuses while ANW is off; "Not found." for a missing or hidden item.';

REVOKE ALL ON FUNCTION public.anw_capsule(uuid, text, uuid, integer, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_capsule(uuid, text, uuid, integer, text[]) TO authenticated, service_role;
