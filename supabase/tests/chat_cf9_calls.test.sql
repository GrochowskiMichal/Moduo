-- Chat final pass, calls 26, 33 and 34 (.design/chat-final/SPEC.md;
-- supabase/migrations/20261208130000_chat_cf9_calls.sql).
--
--   Call 33: a conversation's reference in a notice's text reads its name as
--   typed, with no "#" (the titles are checked in chat_notices / chat_later).
--   Call 26: Settings → Storage's largest files list Chat's files, with the
--   conversation's name, to the conversation's readers only; never deletable
--   there; a deleted message's file isn't listed.
--   Call 34: a conversation picked with @ in a note or a task writes a plain
--   reference (references / mention) when the text is saved, and loses it
--   when the chip goes; a message stays a chip with no link; Chat's own
--   "Mentioned in" row for the pair doesn't stop it; someone who can't read
--   the conversation writes nothing.
--
-- Cast: O owns workspace W (Duo). A, B and C are members. A makes the private
-- channel P with B, the public channel Q and a direct message D with B.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'B', 'C']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Alex Rivera' WHERE id = test.id('A');
UPDATE public.profiles SET display_name = 'Bożena Wróbel' WHERE id = test.id('B');
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Kestrel');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT test.id('W'), test.id(n), 'member' FROM unnest(ARRAY['A', 'B', 'C']) AS n
ON CONFLICT (workspace_id, user_id) DO NOTHING;

CREATE TABLE test.ids (name text PRIMARY KEY, id uuid NOT NULL);
CREATE FUNCTION test.ref(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM test.ids WHERE name = p_name
$$;
CREATE FUNCTION test.mid(p_name text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT test.id('msg:' || p_name)
$$;
CREATE FUNCTION test.send(p_who text, p_conv text, p_msg text, p_body text) RETURNS text LANGUAGE sql AS $$
  SELECT test.as_user(p_who, format($q$SELECT public.chat_op_send(%L::uuid, %L::uuid, %L::text, NULL::uuid)$q$,
    test.mid(p_msg), test.ref(p_conv), p_body))
$$;
-- A finished file on a sent message (the upload's own path is chat_files.test.sql's).
CREATE FUNCTION test.file_on(p_who text, p_msg text, p_file text, p_size bigint) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.attachments (workspace_id, entity_type, entity_id, uploader_id, file_name, mime,
                                  size_bytes, object_path, status)
  VALUES (test.id('W'), 'chat_message', test.mid(p_msg), test.id(p_who), p_file, 'image/png', p_size,
          'db-test/cf9/' || p_file, 'ready')
$$;
-- The largest-files list as a person: "file:kind:where:can_delete", biggest first.
CREATE FUNCTION test.largest(p_who text) RETURNS text LANGUAGE sql AS $$
  SELECT test.value_as(p_who, format(
    $q$SELECT coalesce(string_agg(file_name || ':' || entity_type || ':'
                                  || coalesce(conversation_name, task_title, '?') || ':' || can_delete,
                                  ',' ORDER BY size_bytes DESC, id), '')
       FROM public.attachments_largest(%L)$q$, test.id('W')))
$$;

DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('A', format($q$SELECT public.chat_op_bootstrap(%L)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: General exists', v);
  PERFORM test.ok(test.as_user('A', format(
    $q$SELECT public.chat_op_create_channel(%L, 'Kestrel launch', '', true, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B'))) LIKE 'ok %', 'setup: A makes the private channel P with B');
  INSERT INTO test.ids SELECT 'P', id FROM public.chat_channels
   WHERE workspace_id = test.id('W') AND name = 'Kestrel launch';
  PERFORM test.ok(test.as_user('A', format(
    $q$SELECT public.chat_op_create_channel(%L, 'open-plans', '', false, '{}'::uuid[])$q$,
    test.id('W'))) LIKE 'ok %', 'setup: A makes the public channel Q');
  INSERT INTO test.ids SELECT 'Q', id FROM public.chat_channels
   WHERE workspace_id = test.id('W') AND name = 'open-plans';
  PERFORM test.ok(test.as_user('A', format($q$SELECT public.chat_op_open_dm(%L, ARRAY[%L]::uuid[])$q$,
    test.id('W'), test.id('B'))) LIKE 'ok %', 'setup: A opens a direct message D with B');
  INSERT INTO test.ids SELECT 'D', id FROM public.chat_channels WHERE workspace_id = test.id('W') AND kind = 'dm';

  PERFORM test.ok(test.send('A', 'P', 'p1', 'the deck') = 'ok 1', 'setup: A posts in P');
  PERFORM test.ok(test.send('A', 'Q', 'q1', 'the logo') = 'ok 1', 'setup: A posts in Q');
  PERFORM test.ok(test.send('A', 'D', 'd1', 'the contract') = 'ok 1', 'setup: A posts in D');
  PERFORM test.ok(test.send('A', 'Q', 'q2', 'an old draft') = 'ok 1', 'setup: A posts a second time in Q');
END;
$$;

-- ── Call 33: a conversation's reference in a notice's text ──────────────────

SELECT test.ok(public.chat__notice_ref(test.id('W'), 'chat_channel', test.ref('P'), test.id('B')) = 'Kestrel launch',
  'call 33: a channel in a notice''s text reads its name as typed, no "#"');
SELECT test.ok(public.chat__notice_ref(test.id('W'), 'chat_channel', test.ref('P'), test.id('C')) = 'Private item',
  'call 33: still "Private item" for someone who can''t read it');

-- ── Call 26: Chat's files in Settings → Storage ─────────────────────────────

SELECT test.file_on('A', 'p1', 'deck.pdf', 4000);
SELECT test.file_on('A', 'q1', 'logo.png', 3000);
SELECT test.file_on('A', 'd1', 'contract.pdf', 2000);
SELECT test.file_on('A', 'q2', 'draft.png', 1000);

SELECT test.ok(test.largest('B') =
  'deck.pdf:chat_message:Kestrel launch:false,logo.png:chat_message:open-plans:false,'
  || 'contract.pdf:chat_message:Alex Rivera:false,draft.png:chat_message:open-plans:false',
  'call 26: B sees every chat file he reads, biggest first, with the conversation''s name (a DM by its other people)',
  test.largest('B'));
SELECT test.ok(test.largest('A') LIKE '%contract.pdf:chat_message:Bożena Wróbel:false%',
  'call 26: a direct message reads as the other person for each side', test.largest('A'));
SELECT test.ok(test.largest('C') = 'logo.png:chat_message:open-plans:false,draft.png:chat_message:open-plans:false',
  'call 26: C (not in P or D) sees only the public channel''s files', test.largest('C'));
SELECT test.ok(test.value_as('B', format(
    $q$SELECT count(*)::text FROM public.attachments_largest(%L)
        WHERE entity_type = 'chat_message' AND task_id IS NULL AND task_title IS NULL
          AND channel_id IS NOT NULL AND message_id IS NOT NULL$q$, test.id('W'))) = '4',
  'call 26: a chat row carries its conversation and message, no task (an older app drops it)');
SELECT test.ok(test.value_as('B', format(
    $q$SELECT (channel_id = %L AND message_id = %L)::text FROM public.attachments_largest(%L)
        WHERE file_name = 'deck.pdf'$q$, test.ref('P'), test.mid('p1'), test.id('W'))) = 'true',
  'call 26: the row opens the message it came with');

DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('A', format($q$SELECT public.chat_op_delete(%L)$q$, test.mid('q2')));
  PERFORM test.ok(v LIKE 'ok %', 'setup: A deletes the message with draft.png', v);
END;
$$;
SELECT test.ok(test.largest('C') = 'logo.png:chat_message:open-plans:false',
  'call 26: a deleted message''s file leaves the list', test.largest('C'));
SELECT test.ok(test.value_as('C', format($q$SELECT count(*)::text FROM public.attachments_largest(%L, 1)$q$,
    test.id('W'))) = '1', 'call 26: the limit holds across task and chat files');

-- ── Call 34: @conversation in a note or a task ──────────────────────────────

INSERT INTO test.notes_in (id, workspace_id, created_by, title, body_md, body_text, position) VALUES
  (test.id('N'), test.id('W'), test.id('A'), 'Launch notes', '', '', 'a');
INSERT INTO public.entities (workspace_id, entity_type, entity_id, label)
VALUES (test.id('W'), 'note', test.id('N'), 'Launch notes') ON CONFLICT DO NOTHING;

CREATE FUNCTION test.save_note(p_who text, p_note text, p_md text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_seq int;
BEGIN
  SELECT count(*)::int + 1 INTO v_seq FROM public.note_updates u WHERE u.note_id = test.id(p_note);
  RETURN test.value_as(p_who, format(
    $q$SELECT public.notes_op_apply_updates(%L, %L, 'cf9', %L::jsonb, %L, %L)::text$q$,
    test.id('W'), test.id(p_note),
    jsonb_build_array(jsonb_build_object('clientSeq', v_seq, 'updateB64', 'AQ==')), p_md, p_md));
END;
$$;
CREATE FUNCTION test.conv(p_name text) RETURNS text LANGUAGE sql AS $$
  SELECT format('[%s](moduo://chat_channel/%s)', p_name, test.ref(p_name))
$$;
-- Live links from an item to a conversation: "relation/origin", or '' for none.
CREATE FUNCTION test.link_to(p_st text, p_sid uuid, p_conv text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(l.relation_kind || '/' || l.origin, ',' ORDER BY l.relation_kind), '')
    FROM public.entity_links l
   WHERE l.workspace_id = test.id('W') AND l.deleted_at IS NULL
     AND l.source_type = p_st AND l.source_id = p_sid
     AND l.target_type = 'chat_channel' AND l.target_id = test.ref(p_conv)
$$;

SELECT test.ok(test.save_note('A', 'N', 'Talk in ' || test.conv('P')) NOT LIKE 'ERROR %', 'A saves a note referencing P');
SELECT test.ok(test.link_to('note', test.id('N'), 'P') = 'references/mention',
  'call 34: the note''s @conversation writes a plain reference (not Chat''s "mentions")',
  test.link_to('note', test.id('N'), 'P'));
SELECT test.ok(test.value_as('B', format($q$SELECT count(*)::text FROM public.entity_links
    WHERE target_type = 'chat_channel' AND target_id = %L AND source_type = 'note' AND source_id = %L
      AND deleted_at IS NULL$q$, test.ref('P'), test.id('N'))) = '1',
  'call 34: a reader of the conversation reads the link (its "Mentioned in")');
SELECT test.ok(test.value_as('C', format($q$SELECT count(*)::text FROM public.entity_links
    WHERE target_type = 'chat_channel' AND target_id = %L AND deleted_at IS NULL$q$, test.ref('P'))) = '0',
  'call 34: someone who can''t read the conversation never reads the link');
SELECT test.ok(test.save_note('A', 'N', 'No conversation now') NOT LIKE 'ERROR %', 'A removes the chip');
SELECT test.ok(test.link_to('note', test.id('N'), 'P') = '', 'call 34: removing the chip removes the link');

-- A message stays a chip with no link.
SELECT test.ok(test.save_note('A', 'N', format('See [msg](moduo://chat_message/%s)', test.mid('p1')))
  NOT LIKE 'ERROR %', 'A saves a note referencing a message');
SELECT test.ok((SELECT count(*) FROM public.entity_links l
                 WHERE l.workspace_id = test.id('W') AND l.deleted_at IS NULL
                   AND l.source_type = 'note' AND l.source_id = test.id('N')
                   AND l.target_type = 'chat_message') = 0,
  'call 34: a message referenced in a note still writes no link');

-- Chat's own "Mentioned in" row for the pair (Q mentions the note) doesn't stop the reference.
INSERT INTO public.entity_links (workspace_id, source_type, source_id, target_type, target_id, relation_kind,
                                 origin, created_by)
VALUES (test.id('W'), 'chat_channel', test.ref('Q'), 'note', test.id('N'), 'mentions', 'ref', test.id('A'));
SELECT test.ok(test.save_note('A', 'N', 'Plans in ' || test.conv('Q')) NOT LIKE 'ERROR %',
  'A saves the note referencing Q, which already mentions it');
SELECT test.ok(test.link_to('note', test.id('N'), 'Q') = 'references/mention',
  'call 34: Chat''s own row for the pair doesn''t stop the reference', test.link_to('note', test.id('N'), 'Q'));

-- A task's description does the same; someone who can't read the conversation links nothing.
DO $$
DECLARE
  r text;
BEGIN
  r := test.as_user('A', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('T'), 'title', 'Ship it', 'description', 'Ask in ' || test.conv('P'))));
  PERFORM test.ok(r = 'ok 1', 'A creates a task whose description references P', r);
  r := test.as_user('C', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('TC'), 'title', 'Peek', 'description', 'Ask in ' || test.conv('P'))));
  PERFORM test.ok(r = 'ok 1', 'C creates a task whose description references P (C can''t read it)', r);
END;
$$;
SELECT test.ok(test.link_to('task', test.id('T'), 'P') = 'references/mention',
  'call 34: a task''s @conversation writes the reference too', test.link_to('task', test.id('T'), 'P'));
SELECT test.ok(test.link_to('task', test.id('TC'), 'P') = '',
  'call 34: a conversation the writer can''t read is never linked', test.link_to('task', test.id('TC'), 'P'));
DO $$
DECLARE
  r text;
BEGIN
  r := test.as_user('A', format($q$SELECT public.tasks_op_update(%L, %L, %L::jsonb)$q$,
    test.id('W'), test.id('T'), jsonb_build_object('description', 'Asked already')));
  PERFORM test.ok(r LIKE 'ok %', 'A removes the chip from the description', r);
END;
$$;
SELECT test.ok(test.link_to('task', test.id('T'), 'P') = '', 'call 34: the description''s link goes with its chip');

-- ── Grants, restated ────────────────────────────────────────────────────────

DO $$
BEGIN
  PERFORM test.ok(has_function_privilege('authenticated', 'public.attachments_largest(uuid, integer)', 'EXECUTE')
              AND NOT has_function_privilege('anon', 'public.attachments_largest(uuid, integer)', 'EXECUTE')
              AND NOT has_function_privilege('service_role', 'public.attachments_largest(uuid, integer)', 'EXECUTE')
              AND NOT (SELECT p.prosecdef FROM pg_proc p
                        WHERE p.oid = 'public.attachments_largest(uuid, integer)'::regprocedure),
    'grants: the largest-files list is a signed-in person''s, as the caller');
  PERFORM test.ok(NOT has_function_privilege('authenticated', 'public.spine__sync_refs(uuid, text, uuid, text)', 'EXECUTE')
              AND NOT has_function_privilege('anon', 'public.spine__sync_refs(uuid, text, uuid, text)', 'EXECUTE')
              AND NOT has_function_privilege('authenticated', 'public.chat__notice_ref(uuid, text, uuid, uuid)', 'EXECUTE')
              AND NOT has_function_privilege('authenticated', 'public.chat__fire_later(timestamptz, integer)', 'EXECUTE')
              AND NOT has_function_privilege('authenticated',
                    'public.chat__notify_devices(public.chat_channels, public.chat_messages, uuid, text, uuid[])', 'EXECUTE'),
    'grants: the redefined helpers stay the server''s');
END;
$$;

-- ── Call 15 (CF-9): the end of days you pick rides on chat_search's p_before ─
-- With no key id, p_before is "strictly older": the range's end, no new argument.
SELECT test.ok(test.value_as('B', format(
    $q$SELECT count(*)::text FROM public.chat_search(%L, 'deck', NULL, now() + interval '1 second', NULL, 50)$q$,
    test.id('W'))) = '1'
  AND test.value_as('B', format(
    $q$SELECT count(*)::text FROM public.chat_search(%L, 'deck', NULL, now(), NULL, 50)$q$,
    test.id('W'))) = '0',
  'call 15: a range''s end keeps what came before it and leaves out what came at or after it');
