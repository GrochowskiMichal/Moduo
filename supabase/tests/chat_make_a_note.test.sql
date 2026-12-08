-- Chat final · CF-11 "Make a note" from messages (call 22; Notes' N19;
-- supabase/migrations/20261208206000_chat_make_a_note.sql). One op,
-- notes_op_capture_from_chat: the caller must read every picked message (one
-- conversation, live messages only), the note lands in their Notes Inbox,
-- private to them, with the content the app built, and the first message
-- gets a `spawned-from` link from the note: one row, read from both ends
-- ("Became a note" under the message, the message in the note's links),
-- written by the op itself. A retry with the same note id returns the note it
-- made, even after a quoted message is gone. A note from a private
-- conversation is private to its maker; one from a public channel follows the
-- workspace's sharing default, as any new note, unless someone in the
-- workspace can't read Chat.
--
-- Cast: O owns workspace W (Duo, an admin). A and B are members; X is a
-- member outside the private channel P (A and B); V is a viewer. K is A's
-- API key.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'B', 'X', 'V']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Notes from chat');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('A'), 'member'),
  (test.id('W'), test.id('B'), 'member'),
  (test.id('W'), test.id('X'), 'member'),
  (test.id('W'), test.id('V'), 'viewer')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by)
VALUES (test.id('K'), test.id('W'), 'Claude Desktop', 'mdo_test', md5('db-test-key-cf11'),
        '{"chat": "edit", "notes": "edit"}'::jsonb, test.id('A'));

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;
CREATE FUNCTION test.mid(p_name text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT test.id('msg:' || p_name)
$$;
CREATE FUNCTION test.nid(p_name text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT test.id('note:' || p_name)
$$;
CREATE SEQUENCE test.tick;
CREATE FUNCTION test.post(p_who text, p_conv text, p_name text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  v := test.as_user(p_who, format($q$SELECT id FROM public.chat_op_send(%L::uuid, %L::uuid, %L::text)$q$,
    test.mid(p_name), test.ref(p_conv), 'message ' || p_name));
  -- Older than the sending limit's window, in posting order.
  UPDATE public.chat_messages SET created_at = now() - interval '1 hour' + nextval('test.tick') * interval '1 second'
   WHERE id = test.mid(p_name);
  RETURN v;
END;
$$;
-- The op's SQL for note p_note from the named messages, with a body whose
-- first line is the "From <conversation>" chip.
CREATE FUNCTION test.capture_sql(p_note text, p_names text[], p_conv text DEFAULT 'P') RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT format($q$SELECT public.notes_op_capture_from_chat(%L::uuid, %L::uuid[], %L, %L, %L, %L)::text$q$,
    test.nid(p_note), ARRAY(SELECT test.mid(n) FROM unnest(p_names) n), 'pair, Dec 8, 2026', 'AAEC',
    'From conversation' || E'\n\n' || 'message',
    'From [conversation](moduo://chat_channel/' || coalesce(test.ref(p_conv)::text, '') || ')' || E'\n\n' || 'message')
$$;
-- Run it as p_who (through RLS): the op's answer, or "<sqlstate> <message>".
CREATE FUNCTION test.capture(p_who text, p_note text, p_names text[], p_conv text DEFAULT 'P') RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v text;
  v_state text;
  v_msg text;
  v_sql text := test.capture_sql(p_note, p_names, p_conv);
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', test.id(p_who), 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    EXECUTE v_sql INTO v;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '{}', true);
    RETURN v;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '{}', true);
    RETURN v_state || ' ' || v_msg;
  END;
END;
$$;
-- How many live links p_who reads (through RLS) matching the filter.
CREATE FUNCTION test.links_seen(p_who text, p_where text) RETURNS integer LANGUAGE sql AS $$
  SELECT nullif(test.value_as(p_who, 'SELECT count(*)::text FROM public.entity_links WHERE deleted_at IS NULL AND ' || p_where), '')::integer
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('A', format($q$SELECT public.chat_op_bootstrap(%L)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: General exists', v);
  INSERT INTO test.ids SELECT 'G', id FROM public.chat_channels
   WHERE workspace_id = test.id('W') AND is_default;
  v := test.as_user('A', format($q$SELECT public.chat_op_create_channel(%L, 'pair', '', true, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: A makes the private channel P with B', v);
  INSERT INTO test.ids SELECT 'P', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND name = 'pair';
  PERFORM test.ok(test.post('A', 'P', 'a1') LIKE 'ok %', 'setup: A posts a1 in P');
  PERFORM test.ok(test.post('B', 'P', 'b1') LIKE 'ok %', 'setup: B posts b1 in P');
  PERFORM test.ok(test.post('A', 'P', 'a2') LIKE 'ok %', 'setup: A posts a2 in P');
  PERFORM test.ok(test.post('A', 'G', 'g1') LIKE 'ok %', 'setup: A posts g1 in General');
  PERFORM test.ok(test.post('A', 'P', 'gone') LIKE 'ok %', 'setup: A posts "gone" in P');
  UPDATE public.chat_messages SET deleted_at = now(), deleted_by = test.id('A') WHERE id = test.mid('gone');
  INSERT INTO public.chat_messages (id, workspace_id, channel_id, author_id, kind, event, body, created_at)
  VALUES (test.mid('line'), test.id('W'), test.ref('P'), test.id('A'), 'event',
          jsonb_build_object('type', 'moved_in', 'from', 'moduo://chat_channel/' || test.ref('G'), 'count', 1), '', now() - interval '2 hours');
END;
$$;

-- ── Who may, and what ───────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.capture('X', 'nx', ARRAY['a1']);
  PERFORM test.ok(v LIKE 'P0002 %', 'X, outside P, can''t make a note from its message (it answers as missing)', v);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.notes WHERE id = test.nid('nx')), 'nothing was made for X');

  v := test.capture('A', 'nmix', ARRAY['a1', 'g1']);
  PERFORM test.ok(v LIKE '22023 %', 'messages from two conversations are refused', v);

  v := test.capture('A', 'ngone', ARRAY['a1', 'gone']);
  PERFORM test.ok(v LIKE 'P0002 %', 'a deleted message is refused', v);

  v := test.capture('A', 'nline', ARRAY['line']);
  PERFORM test.ok(v LIKE '22023 %', 'an event line is refused', v);

  v := test.capture('A', 'nmissing', ARRAY['nobody-posted-this']);
  PERFORM test.ok(v LIKE 'P0002 %', 'a message that doesn''t exist is refused', v);

  v := test.capture('A', 'nnone', ARRAY[]::text[]);
  PERFORM test.ok(v LIKE '22023 %', 'no messages is refused', v);

  v := test.capture('V', 'nv', ARRAY['g1'], 'G');
  PERFORM test.ok(v LIKE '42501 %' OR v LIKE 'P0001 %', 'a viewer can''t make a note', v);

  v := test.as_key('K', test.capture_sql('nk', ARRAY['a1']));
  PERFORM test.ok(v LIKE '42501 %', 'an API key can''t (chat is for people)', v);

  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.notes WHERE id IN (test.nid('nmix'), test.nid('ngone'),
                    test.nid('nline'), test.nid('nmissing'), test.nid('nnone'), test.nid('nv'), test.nid('nk'))),
    'no refused call left a note behind');
END;
$$;

-- ── A makes a note from a1, b1 and a2 ──────────────────────────────────────
DO $$
DECLARE
  v text;
  j jsonb;
  n public.notes;
  b public.note_bodies;
BEGIN
  v := test.capture('A', 'n1', ARRAY['a1', 'b1', 'a2']);
  j := v::jsonb;
  PERFORM test.ok(j ->> 'id' = test.nid('n1')::text AND (j ->> 'created')::boolean,
    'A makes the note, with the id the app chose', v);
  SELECT * INTO n FROM public.notes WHERE id = test.nid('n1');
  SELECT * INTO b FROM public.note_bodies WHERE note_id = test.nid('n1');
  PERFORM test.ok(n.workspace_id = test.id('W') AND n.created_by = test.id('A') AND n.in_inbox
              AND n.parent_id IS NULL AND n.share_mode = 'custom' AND NOT n.workspace_shared
              AND n.title = 'pair, Dec 8, 2026' AND n.deleted_at IS NULL,
    'it''s A''s, in the Notes Inbox, titled as asked, not shared (P is private)');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.resource_grants WHERE resource_type = 'note' AND resource_id = test.nid('n1')),
    'it has no grants');
  PERFORM test.ok(b.doc_state = 'AAEC' AND b.doc_version = 0
              AND b.body_md LIKE 'From [conversation](moduo://chat_channel/%' AND b.body_text LIKE 'From conversation%',
    'it holds the content the app built (the doc, its text and markdown)');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.entities WHERE workspace_id = test.id('W')
                            AND entity_type = 'note' AND entity_id = test.nid('n1') AND label = 'pair, Dec 8, 2026'),
    'the note is in the registry under its title');

  -- The link: one row, note → first message, spawned-from.
  PERFORM test.ok((SELECT count(*) FROM public.entity_links WHERE deleted_at IS NULL
                     AND source_type = 'note' AND source_id = test.nid('n1')
                     AND target_type = 'chat_message' AND relation_kind = 'spawned-from') = 1
              AND EXISTS (SELECT 1 FROM public.entity_links WHERE deleted_at IS NULL
                     AND source_type = 'note' AND source_id = test.nid('n1')
                     AND target_type = 'chat_message' AND target_id = test.mid('a1')
                     AND relation_kind = 'spawned-from' AND created_by = test.id('A')),
    'the note is linked spawned-from the first picked message, once');
  -- Read from the message's end ("Became a note", runtime.chat.madeFrom's read).
  PERFORM test.ok(test.links_seen('B', format($w$target_type = 'chat_message' AND target_id = %L
                    AND relation_kind = 'spawned-from' AND source_type = 'note'$w$, test.mid('a1'))) = 1,
    'B, a reader of P, sees the link under a1 ("Became a note")');
  -- Read from the note's end (its links).
  PERFORM test.ok(test.links_seen('A', format($w$source_type = 'note' AND source_id = %L
                    AND target_type = 'chat_message'$w$, test.nid('n1'))) = 1,
    'A sees the message in the note''s links');
  PERFORM test.ok(test.links_seen('X', format($w$target_type = 'chat_message' AND target_id = %L$w$,
                    test.mid('a1'))) = 0,
    'X, outside P, sees no link to its message');

  -- Private to A.
  PERFORM test.ok(test.value_as('A', format($q$SELECT count(*)::text FROM public.notes WHERE id = %L$q$, test.nid('n1'))) = '1',
    'A reads the note');
  PERFORM test.ok(test.value_as('B', format($q$SELECT count(*)::text FROM public.notes WHERE id = %L$q$, test.nid('n1'))) = '0'
              AND NOT public.can_access('note', test.nid('n1'), 'view', test.id('B')),
    'B, though in P, can''t read A''s note');
  PERFORM test.ok(test.value_as('O', format($q$SELECT count(*)::text FROM public.notes WHERE id = %L$q$, test.nid('n1'))) = '0',
    'nor can the workspace''s owner');

  PERFORM test.ok(EXISTS (SELECT 1 FROM public.module_activity WHERE workspace_id = test.id('W')
                            AND op = 'notes.capture_from_chat' AND entity_id = test.nid('n1')
                            AND actor_id = test.id('A') AND (payload ->> 'messages')::int = 3),
    'History records it');
END;
$$;

-- ── A retry, and someone else's id ─────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.capture('A', 'n1', ARRAY['a1', 'b1', 'a2']);
  PERFORM test.ok((v::jsonb) ->> 'id' = test.nid('n1')::text AND NOT ((v::jsonb) ->> 'created')::boolean,
    'a retry with the same id returns the note it made', v);
  PERFORM test.ok((SELECT count(*) FROM public.notes WHERE id = test.nid('n1')) = 1
              AND (SELECT count(*) FROM public.entity_links WHERE deleted_at IS NULL
                     AND source_type = 'note' AND source_id = test.nid('n1') AND target_type = 'chat_message') = 1,
    'and makes nothing twice');

  v := test.capture('B', 'n1', ARRAY['b1']);
  PERFORM test.ok(v LIKE '22023 %' OR v LIKE '42501 %', 'B can''t claim A''s note id', v);
  PERFORM test.ok((SELECT created_by FROM public.notes WHERE id = test.nid('n1')) = test.id('A'),
    'A''s note is untouched');

  -- B quotes A's message in P: allowed, B's own note.
  v := test.capture('B', 'n2', ARRAY['a2']);
  PERFORM test.ok((v::jsonb) ->> 'id' = test.nid('n2')::text, 'B, a reader of P, makes a note from A''s message', v);
  PERFORM test.ok(test.value_as('A', format($q$SELECT count(*)::text FROM public.notes WHERE id = %L$q$, test.nid('n2'))) = '0',
    'A can''t read B''s note');
END;
$$;

-- ── From a public channel: the workspace's default, as any new note ────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.capture('A', 'n3', ARRAY['g1'], 'G');
  PERFORM test.ok((v::jsonb) ->> 'id' = test.nid('n3')::text, 'A makes a note from General', v);
  PERFORM test.ok((SELECT workspace_shared FROM public.notes WHERE id = test.nid('n3')),
    'it follows the workspace''s sharing default (shared)');
  PERFORM test.ok(test.value_as('B', format($q$SELECT count(*)::text FROM public.notes WHERE id = %L$q$, test.nid('n3'))) = '1',
    'B reads it, as any shared note');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.entity_links WHERE deleted_at IS NULL AND source_type = 'note'
                            AND source_id = test.nid('n3') AND target_id = test.mid('g1') AND relation_kind = 'spawned-from'),
    'linked spawned-from g1');
END;
$$;

-- ── From a direct message: private, as from a private channel ──────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.value_as('A', format($q$SELECT id::text FROM public.chat_op_open_dm(%L, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B')));
  PERFORM test.ok(v ~ '^[0-9a-f-]{36}$', 'setup: A opens a direct message with B', v);
  INSERT INTO test.ids VALUES ('D', v::uuid);
  PERFORM test.ok(test.post('B', 'D', 'd1') LIKE 'ok %', 'setup: B posts d1 in the direct message');
  v := test.capture('A', 'n4', ARRAY['d1'], 'D');
  PERFORM test.ok((v::jsonb) ->> 'id' = test.nid('n4')::text, 'A makes a note from B''s direct message', v);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.resource_grants WHERE resource_type = 'note' AND resource_id = test.nid('n4'))
              AND NOT (SELECT workspace_shared FROM public.notes WHERE id = test.nid('n4')),
    'it has no grants: private to A');
  PERFORM test.ok(test.value_as('B', format($q$SELECT count(*)::text FROM public.notes WHERE id = %L$q$, test.nid('n4'))) = '0',
    'B, the other person in the message, can''t read it');
  PERFORM test.ok(test.links_seen('B', format($w$target_type = 'chat_message' AND target_id = %L
                    AND relation_kind = 'spawned-from'$w$, test.mid('d1'))) = 1,
    'B sees "Became a note" under d1 (the note itself as "Private item")');
END;
$$;

-- ── A trashed note's id isn't a retry ───────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  UPDATE public.notes SET deleted_at = now() WHERE id = test.nid('n4');
  v := test.capture('A', 'n4', ARRAY['d1'], 'D');
  PERFORM test.ok(v LIKE '22023 %', 'a retry onto A''s own trashed note is refused, nothing revived', v);
  PERFORM test.ok((SELECT deleted_at IS NOT NULL FROM public.notes WHERE id = test.nid('n4')), 'it stays in the trash');
END;
$$;

-- ── A retry after a lost answer, a quoted message gone since ───────────────
DO $$
DECLARE
  v text;
BEGIN
  UPDATE public.chat_messages SET deleted_at = now(), deleted_by = test.id('A') WHERE id = test.mid('a2');
  v := test.capture('A', 'n1', ARRAY['a1', 'b1', 'a2']);
  PERFORM test.ok((v::jsonb) ->> 'id' = test.nid('n1')::text AND NOT ((v::jsonb) ->> 'created')::boolean,
    'the retry still returns the note it made', v);
END;
$$;

-- ── Someone who can't read Chat: a public channel's note stays private ─────
DO $$
DECLARE
  v text;
BEGIN
  UPDATE public.workspace_members SET overrides = '{"chat.view": false}'::jsonb
   WHERE workspace_id = test.id('W') AND user_id = test.id('X');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.workspace_members WHERE workspace_id = test.id('W')
                                AND user_id = test.id('X') AND 'chat.view' = ANY (perms)),
    'setup: X''s role can''t read Chat');
  PERFORM test.ok(test.post('A', 'G', 'g2') LIKE 'ok %', 'setup: A posts g2 in General');
  v := test.capture('A', 'n5', ARRAY['g2'], 'G');
  PERFORM test.ok((v::jsonb) ->> 'id' = test.nid('n5')::text, 'A makes a note from General', v);
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM public.resource_grants WHERE resource_type = 'note' AND resource_id = test.nid('n5'))
              AND NOT (SELECT workspace_shared FROM public.notes WHERE id = test.nid('n5')),
    'it isn''t shared: the workspace grant would reach X, who can''t read General');
  PERFORM test.ok(test.value_as('X', format($q$SELECT count(*)::text FROM public.notes WHERE id = %L$q$, test.nid('n5'))) = '0',
    'X can''t read the quoted messages through Notes');
END;
$$;
