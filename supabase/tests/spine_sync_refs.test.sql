-- Mention links follow the text that holds them (macro-mention-refs-sync,
-- supabase/migrations/20261201104000_spine_sync_refs.sql). Every write of a
-- task's description or a note's Markdown re-reads its moduo:// references on
-- the server and replaces the source's links with origin 'mention' in the same
-- transaction: a chip that goes takes its link with it, one that comes back
-- brings it back, links made any other way stay, and an item the writer can't
-- open is never linked.
--
-- Cast: O owns W; E is a member. N, N2 and N3 are O's notes E can view; H is
-- O's note nobody else can open; NC is a page under O's note NO. KE is E's key
-- with Tasks at Edit only, KL E's key with Links at Edit too.

SELECT test.person(n) FROM unnest(ARRAY['O', 'E']) AS n;
INSERT INTO public.workspaces (id, owner_id, name) VALUES (test.id('W'), test.id('O'), 'Refs sync');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (test.id('W'), test.id('E'), 'member')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_api_keys (id, workspace_id, name, key_prefix, key_hash, scopes, created_by) VALUES
  (test.id('KE'), test.id('W'), 'Agent', 'mdo_refs', md5('db-test-refs-ke'), '{"tasks": "edit"}', test.id('E')),
  (test.id('KL'), test.id('W'), 'Linker', 'mdo_refl', md5('db-test-refs-kl'), '{"tasks": "edit", "links": "edit"}', test.id('E'));

INSERT INTO test.notes_in (id, workspace_id, created_by, title, body_md, body_text, position) VALUES
  (test.id('N'), test.id('W'), test.id('O'), 'Shared', '', '', 'a'),
  (test.id('N2'), test.id('W'), test.id('O'), 'Shared two', '', '', 'b'),
  (test.id('N3'), test.id('W'), test.id('O'), 'Shared three', '', '', 'c'),
  (test.id('H'), test.id('W'), test.id('O'), 'Hidden', '', '', 'd'),
  (test.id('NO'), test.id('W'), test.id('O'), 'Parent', '', '', 'e');
INSERT INTO test.notes_in (id, workspace_id, created_by, title, body_md, body_text, position, parent_id) VALUES
  (test.id('NC'), test.id('W'), test.id('O'), 'Child', '', '', 'a', test.id('NO'));
UPDATE public.notes SET share_mode = 'custom', workspace_shared = false
  WHERE id IN (test.id('N'), test.id('N2'), test.id('N3'), test.id('H'), test.id('NO'), test.id('NC'));
DELETE FROM public.resource_grants WHERE resource_type = 'note'
  AND resource_id IN (test.id('N'), test.id('N2'), test.id('N3'), test.id('H'), test.id('NO'), test.id('NC'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
SELECT test.id('W'), 'note', test.id(n), 'member', test.id('E'), 'view', test.id('O')
FROM unnest(ARRAY['N', 'N2', 'N3']) AS n;
-- notes_op_create registers a note; these were inserted directly.
INSERT INTO public.entities (workspace_id, entity_type, entity_id, label)
SELECT test.id('W'), 'note', test.id(n), n FROM unnest(ARRAY['N', 'N2', 'N3', 'H', 'NO', 'NC']) AS n
ON CONFLICT DO NOTHING;

-- A reference as the description and the note Markdown store it.
CREATE FUNCTION test.ref(p_type text, p_name text) RETURNS text LANGUAGE sql AS $$
  SELECT format('[%s](moduo://%s/%s)', p_type, p_type, test.id(p_name))
$$;
-- Live links from one item to another, by origin ('*' for any).
CREATE FUNCTION test.links(p_st text, p_s text, p_tt text, p_t text, p_origin text DEFAULT 'mention')
RETURNS int LANGUAGE sql AS $$
  SELECT count(*)::int FROM public.entity_links l
  WHERE l.workspace_id = test.id('W') AND l.deleted_at IS NULL
    AND l.source_type = p_st AND l.source_id = test.id(p_s)
    AND l.target_type = p_tt AND l.target_id = test.id(p_t)
    AND (p_origin = '*' OR l.origin = p_origin)
$$;
CREATE FUNCTION test.describe(p_who text, p_task text, p_md text) RETURNS text LANGUAGE sql AS $$
  SELECT test.as_user(p_who, format($q$SELECT public.tasks_op_update(%L, %L, %L::jsonb)$q$,
    test.id('W'), test.id(p_task), jsonb_build_object('description', p_md)))
$$;

-- ── Tasks: the description owns its mention links ──────────────────────────

DO $$
DECLARE
  r text;
BEGIN
  r := test.as_user('E', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('T'), 'title', 'Refs',
      'description', 'See ' || test.ref('note', 'N') || ' and ' || test.ref('note', 'H'))));
  PERFORM test.ok(r = 'ok 1', 'E creates a task whose description references N and H', r);
END;
$$;
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 1, 'creating the task links the note it references');
-- What the editor used to write on chip insert (links_op_create, origin
-- 'mention'): a no-op once the server owns it, the link to remove before.
SELECT test.as_user('E', format($q$SELECT public.links_op_create(%L, 'task', %L, 'note', %L, 'mentions', 'mention')$q$,
  test.id('W'), test.id('T'), test.id('N')));
SELECT test.ok(test.links('task', 'T', 'note', 'H', '*') = 0, 'a note E can''t open is never linked');

-- A link made another way survives every description write.
DO $$
DECLARE
  r text;
BEGIN
  r := test.as_user('E', format($q$SELECT public.links_op_create(%L, 'task', %L, 'note', %L, 'references', 'manual')$q$,
    test.id('W'), test.id('T'), test.id('N2')));
  PERFORM test.ok(r = 'ok 1', 'E links N2 to the task by hand', r);
END;
$$;

SELECT test.ok(test.describe('E', 'T', 'Nothing referenced now') = 'ok 1', 'E removes the chip');
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 0, 'removing the chip removes its link');
SELECT test.ok(EXISTS (SELECT 1 FROM public.entity_links l WHERE l.source_id = test.id('T')
  AND l.target_id = test.id('N') AND l.deleted_at IS NOT NULL), 'the link is soft-deleted, not erased');
SELECT test.ok(test.links('task', 'T', 'note', 'N2', 'manual') = 1, 'the hand-made link stays');

SELECT test.ok(test.describe('E', 'T', 'Back: ' || test.ref('note', 'N')) = 'ok 1', 'E puts the chip back');
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 1, 're-adding the chip restores its link, once');

-- Typing elsewhere in the text changes nothing.
SELECT test.describe('E', 'T', 'Back again: ' || test.ref('note', 'N') || ' ' || test.ref('note', 'N'));
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 1, 'a second chip for the same note is still one link');

-- A chip for something already linked by hand adds no second link, and its
-- removal leaves the hand-made one alone.
SELECT test.describe('E', 'T', test.ref('note', 'N2'));
SELECT test.ok(test.links('task', 'T', 'note', 'N2', '*') = 1 AND test.links('task', 'T', 'note', 'N2', 'manual') = 1,
  'a chip for a hand-linked note adds no second link');
SELECT test.describe('E', 'T', '');
SELECT test.ok(test.links('task', 'T', 'note', 'N2', 'manual') = 1, 'and clearing the text keeps the hand-made link');
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 0, 'clearing the text removes the mention link');

-- A reference shown as code (a backtick fence or an inline span) links nothing.
SELECT test.describe('E', 'T', E'```\n' || test.ref('note', 'N') || E'\n```\nand `' || test.ref('note', 'N2') || '`');
SELECT test.ok(test.links('task', 'T', 'note', 'N', '*') = 0, 'a reference inside a fenced block links nothing');
SELECT test.ok(test.links('task', 'T', 'note', 'N2', '*') = 1, 'nor one in an inline code span (only the hand-made link)');
SELECT test.describe('E', 'T', E'\\`' || test.ref('note', 'N') || '`');
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 1, 'an escaped backtick opens no span: that one links');
SELECT test.describe('E', 'T', '');

-- A reference E can't open, still in the text, keeps the link someone who
-- can made (here written straight in, as O's edit would have).
INSERT INTO public.entity_links (workspace_id, source_type, source_id, target_type, target_id, relation_kind, origin, created_by)
VALUES (test.id('W'), 'task', test.id('T'), 'note', test.id('H'), 'mentions', 'mention', test.id('O'));
SELECT test.describe('E', 'T', 'Still ' || test.ref('note', 'H') || ', and ' || test.ref('note', 'N'));
SELECT test.ok(test.links('task', 'T', 'note', 'H') = 1, 'a hidden reference still in the text keeps its link');
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 1, 'and the visible one beside it is linked');
SELECT test.describe('E', 'T', 'Only ' || test.ref('note', 'N'));
SELECT test.ok(test.links('task', 'T', 'note', 'H') = 0, 'once the text drops it, that link goes too');

-- The connector's path (tasks_op_update_with, as E's key) is the same write,
-- and asks the key's links scope as links_op_create does.
DO $$
DECLARE
  r text;
BEGIN
  r := test.as_key('KE', format($q$SELECT public.tasks_op_update_with(%L, %L, %L::jsonb)$q$,
    test.id('W'), test.id('T'), jsonb_build_object('description', test.ref('note', 'N3'))));
  PERFORM test.ok(r LIKE 'ok %', 'E''s key without Links writes a description', r);
END;
$$;
SELECT test.ok(test.links('task', 'T', 'note', 'N3', '*') = 0, 'a key without Links at Edit links nothing');
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 1, 'and unlinks nothing: N''s link stays though its chip went');
DO $$
DECLARE
  r text;
BEGIN
  r := test.as_key('KL', format($q$SELECT public.tasks_op_update_with(%L, %L, %L::jsonb)$q$,
    test.id('W'), test.id('T'), jsonb_build_object('description', test.ref('note', 'N3') || test.ref('note', 'H'))));
  PERFORM test.ok(r LIKE 'ok %', 'E''s key with Links writes a description with references', r);
END;
$$;
SELECT test.ok(test.links('task', 'T', 'note', 'N3') = 1, 'an agent''s description links what it references');
SELECT test.ok(test.links('task', 'T', 'note', 'H', '*') = 0, 'and never what its person can''t open');
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 0, 'and unlinks what left the text');

-- Past the length the app reads, the text isn't parsed.
SELECT test.describe('E', 'T', test.ref('note', 'N') || repeat('x', 50001));
SELECT test.ok(test.links('task', 'T', 'note', 'N', '*') = 0 AND test.links('task', 'T', 'note', 'N3') = 1,
  'a description past 50,000 characters changes no link');

-- A crafted run of backticks is read in one pass.
SELECT test.ok((SELECT count(*) FROM public.spine__body_refs(
    repeat('`', 1) || repeat('a``', 3000) || test.ref('note', 'N') || repeat('```a', 3000))) >= 0,
  'many backtick runs on one line are read without blowing up');
SELECT test.ok((SELECT count(*) FROM public.spine__body_refs('a `x` ' || test.ref('note', 'N') || ' ``y`` z')) = 1,
  'text between two code spans is read');

-- ── Notes: the saved Markdown owns the note's mention links ────────────────

DO $$
DECLARE
  r text;
BEGIN
  r := test.as_user('O', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('TO'), 'title', 'Owner task')));
  PERFORM test.ok(r = 'ok 1', 'O makes a task', r);
END;
$$;

CREATE FUNCTION test.save_note(p_note text, p_md text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_seq int;
BEGIN
  SELECT count(*)::int + 1 INTO v_seq FROM public.note_updates u WHERE u.note_id = test.id(p_note);
  RETURN test.value_as('O', format(
    $q$SELECT public.notes_op_apply_updates(%L, %L, 'refs-sync', %L::jsonb, %L, %L)::text$q$,
    test.id('W'), test.id(p_note),
    jsonb_build_array(jsonb_build_object('clientSeq', v_seq, 'updateB64', 'AQ==')), p_md, p_md));
END;
$$;

SELECT test.ok(test.save_note('NO', 'Plan ' || test.ref('task', 'TO') || E'\n[Child](moduo://note/' || test.id('NC') || ')')
  NOT LIKE 'ERROR %', 'O saves a note referencing a task and holding a page');
SELECT test.ok(test.links('note', 'NO', 'task', 'TO') = 1, 'a note''s saved text links the task it references');
SELECT test.ok(test.links('note', 'NO', 'note', 'NC', '*') = 0, 'a page row under the note is not a mention');
SELECT test.ok(test.save_note('NO', 'Plan, no task') NOT LIKE 'ERROR %', 'O removes the chip');
SELECT test.ok(test.links('note', 'NO', 'task', 'TO') = 0, 'removing a note''s chip removes its link');

-- ── Two items that mention each other share one link ──────────────────────

DO $$
DECLARE
  r text;
BEGIN
  r := test.as_user('E', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('T2'), 'title', 'Other')));
  PERFORM test.ok(r = 'ok 1', 'E makes a second task', r);
END;
$$;
SELECT test.describe('E', 'T', 'Needs ' || test.ref('task', 'T2'));
SELECT test.describe('E', 'T2', 'Blocks ' || test.ref('task', 'T'));
CREATE FUNCTION test.pair(p_a text, p_b text) RETURNS int LANGUAGE sql AS $$
  SELECT count(*)::int FROM public.entity_links l
  WHERE l.workspace_id = test.id('W') AND l.deleted_at IS NULL
    AND l.pair_key = public.spine_pair_key('task', test.id(p_a), 'task', test.id(p_b))
$$;
SELECT test.ok(test.pair('T', 'T2') = 1, 'two tasks that mention each other have one link');
SELECT test.describe('E', 'T', 'No chip now');
SELECT test.ok(test.pair('T', 'T2') = 1, 'removing the chip in A keeps the link while B still mentions A');
SELECT test.ok(public.spine__text_references('task', test.id('T2'), 'task', test.id('T')),
  'the check finds B''s reference to A');
UPDATE public.tasks SET description = description || repeat('x', 50001) WHERE id = test.id('T2');
SELECT test.ok(NOT public.spine__text_references('task', test.id('T2'), 'task', test.id('T')),
  'a text past the limit is not parsed for the check');
UPDATE public.tasks SET description = 'Blocks ' || test.ref('task', 'T') WHERE id = test.id('T2');
SELECT test.describe('E', 'T2', 'No chip here either');
SELECT test.describe('E', 'T', 'Still none');
SELECT test.ok(test.pair('T', 'T2') = 0, 'once neither mentions the other, A''s next save removes it, though A holds no reference');

-- ── A task with a single chip ──────────────────────────────────────────────

DO $$
DECLARE
  r text;
BEGIN
  r := test.as_user('E', format($q$SELECT public.tasks_op_create(%L, %L::jsonb)$q$, test.id('W'),
    jsonb_build_object('id', test.id('T3'), 'title', 'One chip', 'description', test.ref('note', 'N'))));
  PERFORM test.ok(r = 'ok 1', 'E makes a task whose description is one chip', r);
END;
$$;
SELECT test.ok(test.links('task', 'T3', 'note', 'N') = 1, 'its one chip is linked');
SELECT test.describe('E', 'T3', 'Plain words');
SELECT test.ok(test.links('task', 'T3', 'note', 'N') = 0, 'removing the only chip removes its link');
SELECT test.describe('E', 'T3', '');
SELECT test.describe('E', 'T3', test.ref('note', 'N'));
SELECT test.ok(test.links('task', 'T3', 'note', 'N') = 1, 'putting it back links it again');
SELECT test.describe('E', 'T3', '');
SELECT test.ok(test.links('task', 'T3', 'note', 'N') = 0, 'clearing the description removes it');

-- ── Links from before the server owned them ────────────────────────────────

-- A title-token link from quick capture (origin 'mention', not in the text)
-- and a chip's link the text still holds, both written the old way.
SELECT test.describe('E', 'T', 'Old ' || test.ref('note', 'N'));
DELETE FROM public.entity_links WHERE workspace_id = test.id('W') AND source_id = test.id('T')
  AND target_id IN (test.id('N'), test.id('N2'), test.id('N3'));
INSERT INTO public.entity_links (workspace_id, source_type, source_id, target_type, target_id, relation_kind, origin, created_by)
VALUES (test.id('W'), 'task', test.id('T'), 'note', test.id('N3'), 'mentions', 'mention', test.id('E')),
       (test.id('W'), 'task', test.id('T'), 'note', test.id('N'), 'mentions', 'mention', test.id('E'));
SELECT test.ok(public.spine__retag_legacy_mentions() >= 1, 'the deploy step re-tags legacy links');
SELECT test.ok(test.links('task', 'T', 'note', 'N3', 'ref') = 1, 'a legacy link its text doesn''t reference becomes ref');
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 1, 'one its text references stays mention');
SELECT test.describe('E', 'T', 'Edited, chip gone');
SELECT test.ok(test.links('task', 'T', 'note', 'N3', 'ref') = 1, 'the title link survives the first description save');
SELECT test.ok(test.links('task', 'T', 'note', 'N') = 0, 'the legacy chip''s link follows the text from now on');

-- ── The helper is internal ─────────────────────────────────────────────────

SELECT test.ok(to_regprocedure('public.spine__sync_refs(uuid, text, uuid, text)') IS NOT NULL
  AND NOT has_function_privilege('anon', 'public.spine__sync_refs(uuid, text, uuid, text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.spine__sync_refs(uuid, text, uuid, text)', 'EXECUTE'),
  'spine__sync_refs exists and no client can call it');
