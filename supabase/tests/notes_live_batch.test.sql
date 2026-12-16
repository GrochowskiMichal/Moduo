-- DP-5 · notes-live batching (specs/data-plane.md AC10, Assumption 7):
-- notes_live_here_many(note_ids, session, leaving), one heartbeat per tab for
-- all its open notes. It keeps NR-7's shape (supabase/tests/notes_realtime.test.sql):
-- the server stamps who views from the session, checks view access on every
-- beat, answers who is viewing, and refuses with NULL (never an error, which
-- would undo the forgetting). An unchanged beat writes only seen_at and tells
-- nobody; compaction still refuses while someone views.
--
-- Cast: O owns workspace W. N1 and N2 are O's private notes: E has an edit
-- share on both, V a view share on N1 only. M is a member with no share.

SELECT test.person(n) FROM unnest(ARRAY['O', 'E', 'V', 'M']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Moduo Labs');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT test.id('W'), test.id(n), 'member' FROM unnest(ARRAY['E', 'V', 'M']) AS n
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO test.notes_in (id, workspace_id, created_by, title, share_mode, doc_state)
VALUES (test.id('N1'), test.id('W'), test.id('O'), 'Board plan', 'custom', 'SNAP-0'),
       (test.id('N2'), test.id('W'), test.id('O'), 'Hiring', 'custom', 'SNAP-0');
DELETE FROM public.resource_grants WHERE resource_type = 'note' AND resource_id IN (test.id('N1'), test.id('N2'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
VALUES (test.id('W'), 'note', test.id('N1'), 'member', test.id('E'), 'edit', test.id('O')),
       (test.id('W'), 'note', test.id('N2'), 'member', test.id('E'), 'edit', test.id('O')),
       (test.id('W'), 'note', test.id('N1'), 'member', test.id('V'), 'view', test.id('O'));
-- A few saved updates on N1, written before anyone opened it.
INSERT INTO public.note_updates (workspace_id, note_id, client_id, client_seq, update_b64)
SELECT test.id('W'), test.id('N1'), 'probe', i, 'row' || i FROM generate_series(1, 3) AS i;

-- One beat as someone: the answer as text ('ERROR …' on an error).
CREATE FUNCTION test.beat(p_who text, p_notes text[], p_session text DEFAULT 's1', p_leaving boolean DEFAULT false)
RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT test.value_as(p_who, format($q$SELECT public.notes_live_here_many(%L::uuid[], %L, %L)::text$q$,
    (SELECT array_agg(test.id(n)) FROM unnest(p_notes) AS n), p_session, p_leaving))
$$;
-- A note's entry in an answer: the viewer names, sorted, or 'null'.
CREATE FUNCTION test.entry(p_answer text, p_note text) RETURNS text LANGUAGE sql AS $$
  SELECT CASE
    WHEN NOT (p_answer::jsonb ? test.id(p_note)::text) THEN 'missing'
    WHEN jsonb_typeof(p_answer::jsonb -> test.id(p_note)::text) = 'null' THEN 'null'
    ELSE coalesce((SELECT string_agg(n, ',' ORDER BY n)
                     FROM jsonb_array_elements_text(p_answer::jsonb -> test.id(p_note)::text) AS e(id)
                     JOIN unnest(ARRAY['O', 'E', 'V', 'M']) AS n ON test.id(n)::text = e.id), '')
  END
$$;
-- Every message on the cast's own topics, of any event, about any note.
CREATE FUNCTION test.messages() RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM realtime.messages
  WHERE topic IN (SELECT 'notes-live:' || test.id(n)::text FROM unnest(ARRAY['O', 'E', 'V', 'M']) AS n)
$$;
-- A "viewers" message to p_who about p_note listing exactly p_names.
CREATE FUNCTION test.told(p_who text, p_note text, p_names text[]) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM realtime.messages
    WHERE topic = 'notes-live:' || test.id(p_who)::text AND event = 'viewers' AND private
      AND payload ->> 'noteId' = test.id(p_note)::text
      AND payload -> 'viewers' = (SELECT coalesce(jsonb_agg(test.id(n)::text ORDER BY test.id(n)), '[]'::jsonb)
                                    FROM unnest(p_names) AS n))
$$;
CREATE FUNCTION test.rows(p_who text, p_note text) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM public.note_live_viewers WHERE note_id = test.id(p_note) AND user_id = test.id(p_who)
$$;
-- The nightly compaction's call: the service role, no subject.
CREATE FUNCTION pg_temp.service(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  SET LOCAL ROLE service_role;
  BEGIN
    EXECUTE p_sql INTO v;
  EXCEPTION WHEN OTHERS THEN
    v := 'error ' || SQLSTATE || ' ' || SQLERRM;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  RETURN v;
END;
$$;

-- ── Grants ──────────────────────────────────────────────────────────────────
DO $$
BEGIN
  PERFORM test.ok(
    has_function_privilege('authenticated', 'public.notes_live_here_many(uuid[], text, boolean)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.notes_live_here_many(uuid[], text, boolean)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'public.notes_live_here_many(uuid[], text, boolean)', 'EXECUTE'),
    'grants: signed-in people only, as notes_live_here');
  PERFORM test.ok(has_function_privilege('authenticated', 'public.notes_live_here(uuid, text, boolean)', 'EXECUTE'),
    'old builds: notes_live_here stays');
END;
$$;

-- ── Many notes in one beat ──────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.beat('E', ARRAY['N1', 'N2']);
  PERFORM test.ok(test.entry(v, 'N1') = 'E' AND test.entry(v, 'N2') = 'E'
                  AND test.rows('E', 'N1') = 1 AND test.rows('E', 'N2') = 1,
    'one beat says E is here on both notes and answers each note''s viewers', v);

  -- V may view N1 only: N2 is refused with null, never an error, and V is not kept there.
  v := test.beat('V', ARRAY['N1', 'N2']);
  PERFORM test.ok(test.entry(v, 'N1') = 'E,V' AND test.entry(v, 'N2') = 'null'
                  AND test.rows('V', 'N1') = 1 AND test.rows('V', 'N2') = 0,
    'a refused note answers null and leaves no row; the others answer as usual', v);
  PERFORM test.ok(test.told('E', 'N1', ARRAY['E', 'V']) AND NOT test.told('V', 'N2', ARRAY['V']),
    'a join tells the note''s viewers who is there now');
  PERFORM test.ok(
    (v::jsonb -> test.id('N1')::text) = to_jsonb(public.notes_live__viewers(test.id('N1'))),
    'the viewers answered are notes_live__viewers'' list', v);

  -- Duplicates and NULLs in the list: one entry per note.
  v := test.value_as('E', format($q$SELECT public.notes_live_here_many(ARRAY[%L, %L, NULL]::uuid[], 's1', false)::text$q$,
    test.id('N1'), test.id('N1')));
  PERFORM test.ok((SELECT count(*) FROM jsonb_object_keys(v::jsonb)) = 1 AND test.entry(v, 'N1') = 'E,V',
    'a note asked twice (and a NULL) answers once', v);
  v := test.beat('E', ARRAY[]::text[]);
  PERFORM test.ok(v = '{}', 'no notes: an empty answer', v);
END;
$$;

-- ── An unchanged beat writes only seen_at and tells nobody ──────────────────
DO $$
DECLARE
  v text;
  v_before bigint;
BEGIN
  -- E's rows were stamped 30 s ago (still fresh); O has a stale row from a closed tab.
  UPDATE public.note_live_viewers SET seen_at = now() - interval '30 seconds'
  WHERE user_id = test.id('E');
  INSERT INTO public.note_live_viewers (note_id, user_id, session_id, seen_at)
  VALUES (test.id('N1'), test.id('O'), 'closed-tab', now() - interval '5 minutes');
  v_before := test.messages();
  v := test.beat('E', ARRAY['N1', 'N2']);
  PERFORM test.ok(test.messages() = v_before, 'an unchanged beat tells nobody', v);
  PERFORM test.ok(
    (SELECT bool_and(seen_at = now()) FROM public.note_live_viewers WHERE user_id = test.id('E'))
    AND test.rows('O', 'N1') = 1,
    'it moves only E''s seen_at: nothing else is written');
  PERFORM test.ok(test.entry(v, 'N1') = 'E,V' AND test.entry(v, 'N2') = 'E',
    'it still answers who is viewing (the facepile drops whoever went quiet)', v);

  -- A row that went quiet for a minute is a new arrival: the others hear it.
  UPDATE public.note_live_viewers SET seen_at = now() - interval '2 minutes'
  WHERE user_id = test.id('V') AND note_id = test.id('N1');
  v_before := test.messages();
  v := test.beat('V', ARRAY['N1']);
  PERFORM test.ok(test.messages() > v_before AND test.told('E', 'N1', ARRAY['E', 'V']) AND test.entry(v, 'N1') = 'E,V',
    'coming back after going quiet tells the others', v);
END;
$$;

-- ── Refused later, and leaving ──────────────────────────────────────────────
DO $$
DECLARE
  v text;
  v_before bigint;
BEGIN
  -- O takes V's share away: V's next beat answers null, forgets V, and E hears it.
  DELETE FROM public.resource_grants
  WHERE resource_type = 'note' AND resource_id = test.id('N1') AND subject_id = test.id('V');
  v_before := test.messages();
  v := test.beat('V', ARRAY['N1']);
  PERFORM test.ok(test.entry(v, 'N1') = 'null' AND test.rows('V', 'N1') = 0
                  AND test.messages() > v_before AND test.told('E', 'N1', ARRAY['E']),
    'a viewer whose share went is refused with null, forgotten, and the others hear it', v);

  -- At most five tabs per person per note.
  FOR i IN 2 .. 8 LOOP
    PERFORM test.beat('E', ARRAY['N1'], 's' || i);
  END LOOP;
  PERFORM test.ok(test.rows('E', 'N1') = 5, 'at most five tabs per person per note', test.rows('E', 'N1')::text);

  -- Leaving: the note answers an empty list, the row goes, and the others hear it.
  v := test.beat('E', ARRAY['N2'], 's1', true);
  PERFORM test.ok(test.entry(v, 'N2') = '' AND test.rows('E', 'N2') = 0,
    'leaving answers an empty list and forgets the tab', v);
END;
$$;

-- ── Compaction still refuses while someone views ────────────────────────────
DO $$
DECLARE
  v text;
  v_upto bigint := (SELECT max(id) FROM public.note_updates WHERE note_id = test.id('N1'));
BEGIN
  -- Nobody had it open; then E's tab beats with the batch.
  DELETE FROM public.note_live_viewers WHERE note_id = test.id('N1');
  PERFORM test.beat('E', ARRAY['N1']);
  PERFORM test.ok(NOT (test.id('N1') = ANY (pg_temp.service('SELECT public.notes__compact_candidates(100000)::text')::uuid[])),
    'compaction does not pick a note someone has open');
  v := pg_temp.service(format('SELECT public.notes__compact(%L, %L, %s, %s)::text', test.id('N1'), 'SNAP-1', v_upto, 0));
  PERFORM test.ok((v::jsonb ->> 'refused') = 'true'
                  AND (SELECT count(*) FROM public.note_updates WHERE note_id = test.id('N1')) = 3,
    'compaction refuses a note someone views (beats from the batch included)', v);
END;
$$;

-- ── Input ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.try('E', format($q$SELECT public.notes_live_here_many(%L::uuid[], 's1', false)$q$,
    (SELECT array_agg(gen_random_uuid()) FROM generate_series(1, 101))));
  PERFORM test.ok(v LIKE '22023%', 'more than 100 notes in one beat is refused', v);
  v := test.try('E', format($q$SELECT public.notes_live_here_many(ARRAY[%L]::uuid[], '', false)$q$, test.id('N1')));
  PERFORM test.ok(v LIKE '22023%', 'an empty session is refused', v);
  v := test.try('M', format($q$SELECT public.notes_live_here_many(ARRAY[%L]::uuid[], 's1', false)$q$, test.id('N1')));
  PERFORM test.ok(v = 'ok 1', 'a member without a share gets an answer, not an error', v);
END;
$$;
