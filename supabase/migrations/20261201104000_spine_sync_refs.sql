-- macro-mention-refs-sync · Mention links follow the text that holds them.
--
-- A chip in a task's description or a note wrote its link once, from the
-- client (executeMention, the typed-handle autolink, quick capture) or the
-- connector (linkDescribed), and nothing removed it when the chip went, so a
-- deleted reference left a backlink forever. Now the server owns them: every
-- write of a task's description or a note's Markdown reads the moduo://
-- references out of the stored text and replaces the source's links with
-- origin 'mention' in the same transaction:
--   * a reference with no live link between the two items is linked
--     ('mentions', origin 'mention', created by the writer) when it is a live
--     registered item in this workspace the writer can see
--     (perm_can_see_entity); never a conversation or a message (Chat's own),
--     never the item itself, never a page row (a note's child note);
--   * a live 'mention' link from the source whose target is no longer in the
--     text is soft-deleted, whoever wrote it;
--   * links made any other way (manual, drag, ref, suggest) are never touched.
-- Only a writer with the Links lane at Edit (an API key: its links scope)
-- syncs; without it, or without an actor (a system write), or past the
-- length the app reads, the text saves and no link changes. Chat keeps its own rule (chat__link_mentions): a mention there is
-- history.

-- The two triggers below lock tasks and note_bodies (hot tables): wait briefly
-- rather than queue every write behind this file.
SET LOCAL lock_timeout = '5s';

-- ── The references a stored text holds ─────────────────────────────────────
-- The form description-markdown.ts (DESCRIPTION_LINK) and the Notes Markdown
-- export write: [label](moduo://<type>/<uuid>) with an optional "link"/"chip"/
-- "card" title. A task's handle or a date is not a uuid and is skipped. The
-- connector's kind words map to registry types as its reachType does. A
-- reference met twice comes back twice; spine__sync_refs dedupes.
CREATE OR REPLACE FUNCTION public.spine__body_refs(p_body text)
RETURNS TABLE (target_type text, target_id uuid)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_line text;
  v_fence integer := 0;  -- the open fence's backtick count, 0 outside one
  v_open text;
  v_kept text;
  v_until bigint;
  s record;
BEGIN
  IF position('moduo://' IN coalesce(p_body, '')) = 0 THEN
    RETURN;
  END IF;
  -- Line by line (never character by character): a reference inside a fenced
  -- block or an inline code span is shown as code, so it links nothing, as
  -- description-markdown.ts's codeRanges decides. Only backtick fences count.
  FOREACH v_line IN ARRAY string_to_array(p_body, E'\n') LOOP
    v_open := substring(v_line FROM '^[ \t]*(`{3,})');
    IF v_fence > 0 THEN
      IF v_open IS NOT NULL AND length(v_open) >= v_fence AND btrim(v_line) = v_open THEN
        v_fence := 0;
      END IF;
      CONTINUE;
    ELSIF v_open IS NOT NULL THEN
      v_fence := length(v_open);
      CONTINUE;
    END IF;
    IF position('moduo://' IN v_line) = 0 THEN
      CONTINUE;
    END IF;
    IF position('`' IN v_line) > 0 THEN
      -- Inline code spans in one linear pass: the line as (words, backtick
      -- run) pieces; a run that isn't escaped opens a span closed by the next
      -- run of the same length (lead() over the runs of each length), and one
      -- with no closer is a literal backtick. What a span holds is dropped.
      v_kept := '';
      v_until := 0;
      FOR s IN
        SELECT p.i, p.words, p.run,
               lead(p.i) OVER (PARTITION BY p.run ORDER BY p.i) AS closer
          FROM (SELECT m.i, m.piece[1] AS words, length(m.piece[2]) AS run
                  FROM regexp_matches(v_line, '([^`]*)(`*)', 'g') WITH ORDINALITY AS m(piece, i)) p
         ORDER BY p.i
      LOOP
        IF v_until > 0 THEN
          -- Inside a span: skip to its closing run (that piece's words are
          -- the span's last; its run closes it).
          IF s.i = v_until THEN
            v_until := 0;
          END IF;
          CONTINUE;
        END IF;
        v_kept := v_kept || s.words;
        IF s.run > 0 AND s.closer IS NOT NULL
           AND (length(s.words) - length(rtrim(s.words, '\'))) % 2 = 0 THEN
          v_until := s.closer;
        ELSE
          v_kept := v_kept || repeat('`', s.run);
        END IF;
      END LOOP;
      v_line := v_kept;
    END IF;
    RETURN QUERY
      SELECT CASE m[1] WHEN 'project' THEN 'bucket' WHEN 'email' THEN 'email_thread' ELSE m[1] END,
             m[2]::uuid
        FROM regexp_matches(v_line,
          '\[[^][\n]*\]\(moduo://([a-z][a-z_-]*)/([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})(?: "(?:link|chip|card)")?\)',
          'g') AS m;
  END LOOP;
END;
$$;

-- ── The stored text of an item whose text owns its mentions ───────────────
-- A task's description or a note's Markdown; NULL for anything else, and for
-- a text past what the sync parses (the limits spine__sync_refs uses).
CREATE OR REPLACE FUNCTION public.spine__source_text(p_type text, p_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v text;
BEGIN
  IF p_type = 'task' THEN
    SELECT t.description INTO v FROM public.tasks t WHERE t.id = p_id;
    RETURN CASE WHEN length(v) <= 50000 THEN v END;
  ELSIF p_type = 'note' THEN
    SELECT b.body_md INTO v FROM public.note_bodies b WHERE b.note_id = p_id;
    RETURN CASE WHEN length(v) <= 150000 THEN v END;
  END IF;
  RETURN NULL;
END;
$$;

-- Does an item's stored text reference (p_type, p_id)? A plain search for the
-- id first; the full parse only when it's there.
CREATE OR REPLACE FUNCTION public.spine__text_references(
  p_from_type text, p_from_id uuid, p_type text, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v text := public.spine__source_text(p_from_type, p_from_id);
BEGIN
  IF v IS NULL OR strpos(lower(v), p_id::text) = 0 THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.spine__body_refs(v) r
                  WHERE r.target_type = p_type AND r.target_id = p_id);
END;
$$;

-- ── Replace a source's mention links with what its text references ─────────
CREATE OR REPLACE FUNCTION public.spine__sync_refs(
  p_workspace_id uuid, p_source_type text, p_source_id uuid, p_body text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := public.perm_actor_id();
  v_refs jsonb;
  v_limit integer := CASE WHEN p_source_type = 'task' THEN 50000 ELSE 150000 END;
BEGIN
  -- Only a writer who may make and remove links here syncs them: the Links
  -- lane at Edit (a key: its links scope), as links_op_create and
  -- links_op_delete ask. Otherwise the text saves and its links stay as they
  -- are. A text past what the app reads (a description's CONVERT_LIMIT, the
  -- note search's 150,000) is not parsed and changes no link either.
  IF v_actor IS NULL
     OR coalesce(public.spine_module_permission(p_workspace_id), 'none') NOT IN ('edit', 'admin')
     OR length(coalesce(p_body, '')) > v_limit THEN
    RETURN;
  END IF;

  SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('t', r.target_type, 'id', r.target_id)), '[]'::jsonb)
    INTO v_refs FROM public.spine__body_refs(p_body) r;

  -- Gone from the text: its mention link goes (soft delete, as links_op_delete).
  -- "Gone" is judged against every reference the text holds, seen or not, so
  -- a reference this writer can't open keeps the link someone else made.
  UPDATE public.entity_links l SET deleted_at = now()
   WHERE l.workspace_id = p_workspace_id
     AND l.source_type = p_source_type AND l.source_id = p_source_id
     AND l.origin = 'mention' AND l.deleted_at IS NULL
     AND NOT v_refs @> jsonb_build_array(jsonb_build_object('t', l.target_type, 'id', l.target_id))
     -- One live link serves both directions (pair_key): when the other item's
     -- own text still references this one, the link is its mention too and
     -- stays (A mentions B, B mentions A, A drops its chip).
     AND NOT public.spine__text_references(l.target_type, l.target_id, p_source_type, p_source_id);

  IF jsonb_array_length(v_refs) = 0 THEN
    RETURN;
  END IF;
  -- The link's source end must be registered (the FK); its own op normally did.
  PERFORM public.entities_op_ensure(p_workspace_id, p_source_type, p_source_id, NULL, NULL);

  INSERT INTO public.entity_links
    (workspace_id, source_type, source_id, target_type, target_id, relation_kind, origin, created_by)
  SELECT p_workspace_id, p_source_type, p_source_id, f.t, f.id, 'mentions', 'mention', v_actor
    FROM jsonb_to_recordset(v_refs) AS f(t text, id uuid)
   WHERE NOT (f.t = p_source_type AND f.id = p_source_id)
     AND f.t NOT IN ('chat_channel', 'chat_message')
     -- Linked already, any way round and of any kind: nothing to add.
     AND NOT EXISTS (
       SELECT 1 FROM public.entity_links x
        WHERE x.workspace_id = p_workspace_id AND x.deleted_at IS NULL
          AND x.pair_key = public.spine_pair_key(p_source_type, p_source_id, f.t, f.id))
     -- A page under the note is its row, not a mention.
     AND NOT (p_source_type = 'note' AND f.t = 'note' AND EXISTS (
       SELECT 1 FROM public.notes c WHERE c.id = f.id AND c.parent_id = p_source_id))
     AND EXISTS (
       SELECT 1 FROM public.entities e
        WHERE e.workspace_id = p_workspace_id AND e.entity_type = f.t
          AND e.entity_id = f.id AND e.deleted_at IS NULL)
     AND public.perm_can_see_entity(p_workspace_id, f.t, f.id)
     -- links__assert_may_link's rule, without raising: the writer edits one end.
     AND (public.perm_can_edit_entity(p_workspace_id, p_source_type, p_source_id)
          OR public.perm_can_edit_entity(p_workspace_id, f.t, f.id))
  ON CONFLICT (workspace_id, pair_key, relation_kind) WHERE deleted_at IS NULL
  DO NOTHING;
END;
$$;

COMMENT ON FUNCTION public.spine__sync_refs(uuid, text, uuid, text) IS
  'Replaces the source''s origin-mention links with the moduo:// references its stored text holds (macro-mention-refs-sync).';

-- ── Where the text is written ──────────────────────────────────────────────
-- Triggers, so every writer is covered in the write's own transaction:
-- tasks_op_create / tasks_op_update (and the _with ops, imports, restores and
-- recurrence that go through them or the table), and every notes op that
-- stores body_md (apply_updates, save_snapshot, seed_doc, import, duplicate).
-- tasks_sync_refs sorts after tasks_registry_sync, which registers the task.
CREATE OR REPLACE FUNCTION public.tasks__sync_refs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.description IS NOT DISTINCT FROM OLD.description THEN
    RETURN NULL;
  END IF;
  -- Nothing to do only when the text holds no reference, before or after,
  -- and no live mention link starts here (most writes). A text that drops
  -- its last chip, or one whose link outlived it, still syncs.
  IF position('moduo://' IN coalesce(NEW.description, '')) = 0
     AND (TG_OP = 'INSERT' OR position('moduo://' IN coalesce(OLD.description, '')) = 0)
     AND NOT EXISTS (SELECT 1 FROM public.entity_links l
                      WHERE l.workspace_id = NEW.workspace_id AND l.source_type = 'task'
                        AND l.source_id = NEW.id AND l.origin = 'mention' AND l.deleted_at IS NULL) THEN
    RETURN NULL;
  END IF;
  PERFORM public.spine__sync_refs(NEW.workspace_id, 'task', NEW.id, NEW.description);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS tasks_sync_refs ON public.tasks;
CREATE TRIGGER tasks_sync_refs
  AFTER INSERT OR UPDATE OF description ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.tasks__sync_refs();

CREATE OR REPLACE FUNCTION public.note_bodies__sync_refs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.body_md IS NOT DISTINCT FROM OLD.body_md THEN
    RETURN NULL;
  END IF;
  IF position('moduo://' IN coalesce(NEW.body_md, '')) = 0
     AND (TG_OP = 'INSERT' OR position('moduo://' IN coalesce(OLD.body_md, '')) = 0)
     AND NOT EXISTS (SELECT 1 FROM public.entity_links l
                      WHERE l.workspace_id = NEW.workspace_id AND l.source_type = 'note'
                        AND l.source_id = NEW.note_id AND l.origin = 'mention' AND l.deleted_at IS NULL) THEN
    RETURN NULL;
  END IF;
  PERFORM public.spine__sync_refs(NEW.workspace_id, 'note', NEW.note_id, NEW.body_md);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS note_bodies_sync_refs ON public.note_bodies;
CREATE TRIGGER note_bodies_sync_refs
  AFTER INSERT OR UPDATE OF body_md ON public.note_bodies
  FOR EACH ROW EXECUTE FUNCTION public.note_bodies__sync_refs();

-- ── Links written before the server owned them ─────────────────────────────
-- Until now an origin-'mention' link from a task or a note was written by the
-- client at chip insert, and by quick capture for the title's things (never
-- in the description). The sync above deletes any 'mention' link its text
-- doesn't reference, so on the first save those title links (and links whose
-- chip had already gone) would vanish. Once, at deploy: every live 'mention'
-- link from a task or a note whose target its current text doesn't reference
-- becomes origin 'ref', a link the sync never touches, so it stays as it was.
-- Links the text does reference stay 'mention' and follow the text from now
-- on. Chosen over a created_at cutoff, which would also freeze every legacy
-- chip's link (removing the chip would never remove it).
CREATE OR REPLACE FUNCTION public.spine__retag_legacy_mentions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.entity_links l SET origin = 'ref'
   WHERE l.deleted_at IS NULL AND l.origin = 'mention'
     AND l.source_type IN ('task', 'note')
     AND NOT public.spine__text_references(l.source_type, l.source_id, l.target_type, l.target_id);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- ── Grants: internal helpers, no client may call them ──────────────────────
DO $do$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'spine__body_refs(text)',
    'spine__sync_refs(uuid, text, uuid, text)',
    'tasks__sync_refs()',
    'note_bodies__sync_refs()',
    'spine__source_text(text, uuid)',
    'spine__text_references(text, uuid, text, uuid)',
    'spine__retag_legacy_mentions()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
  END LOOP;
END;
$do$;

-- Run once, at deploy (after the grants: it needs nothing from a client).
SELECT public.spine__retag_legacy_mentions();
