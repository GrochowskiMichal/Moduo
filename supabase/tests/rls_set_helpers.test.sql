-- RLS-1: the six rls__* set helpers answer only the caller's own sets
-- (specs/rls-set-based.md, Assumptions 2, AC1, AC5). The Tasks read rules
-- call them once per statement, so each must be exactly the set form of the
-- per-row check it stands for, read the person from the session, and be
-- callable by authenticated (policies call them) but never by anon.
--
-- One hand-built world:
--   W   owned by O; A a member, V a viewer, N a member whose role lost tasks.*
--   W2  owned by A (A is owner there)
--   WX  owned by X, the outsider; a project there is shared with A, who isn't a member
--
-- Projects in W:
--   P   O's, shared with the workspace at view
--   PE  O's, shared with A at edit
--   PF  O's, shared with A at freebusy (below view: not visible)
--   PO  O's, private
--   PA  A's own, nothing shared
--   PT  O's, shared with A at view, in the trash (can_access doesn't hide trashed)
--   PX  O's, shared with X at view (X is outside W: still nothing)
--   IA  A's system inbox
--   IO  O's system inbox, with a workspace grant (system buckets ignore grants)
-- In W2: Q2 (A's) and IA2 (A's inbox). In WX: PXX (X's, shared with A at view).
--
-- Tasks, all in PO unless named: TG shared with A at view, TW shared with the
-- workspace at view, TF shared with A at freebusy, TXX in PXX shared with A.
-- Areas in W: AR1 holds P, AR2 holds PO, AR3 holds only the trashed PT.

SELECT test.person(n) FROM unnest(ARRAY['O', 'A', 'V', 'N', 'X']) AS n;

INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'Helpers'),
  (test.id('W2'), test.id('A'), 'A''s own'),
  (test.id('WX'), test.id('X'), 'Elsewhere');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('A'), 'member'),
  (test.id('W'), test.id('V'), 'viewer'),
  (test.id('W'), test.id('N'), 'member');

INSERT INTO public.areas (id, workspace_id, name, shared, created_by) VALUES
  (test.id('AR1'), test.id('W'), 'Area one', false, test.id('O')),
  (test.id('AR2'), test.id('W'), 'Area two', false, test.id('O')),
  (test.id('AR3'), test.id('W'), 'Area three', false, test.id('O'));

INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system, area_id) VALUES
  (test.id('P'), test.id('W'), test.id('O'), 'Shared', false, test.id('AR1')),
  (test.id('PE'), test.id('W'), test.id('O'), 'Edit for A', false, NULL),
  (test.id('PF'), test.id('W'), test.id('O'), 'Freebusy for A', false, NULL),
  (test.id('PO'), test.id('W'), test.id('O'), 'Private', false, test.id('AR2')),
  (test.id('PA'), test.id('W'), test.id('A'), 'A''s project', false, NULL),
  (test.id('PT'), test.id('W'), test.id('O'), 'Trashed', false, test.id('AR3')),
  (test.id('PX'), test.id('W'), test.id('O'), 'For the outsider', false, NULL),
  (test.id('IA'), test.id('W'), test.id('A'), 'Inbox', true, NULL),
  (test.id('IO'), test.id('W'), test.id('O'), 'Inbox', true, NULL),
  (test.id('Q2'), test.id('W2'), test.id('A'), 'A''s other project', false, NULL),
  (test.id('IA2'), test.id('W2'), test.id('A'), 'Inbox', true, NULL),
  (test.id('PXX'), test.id('WX'), test.id('X'), 'X''s project', false, NULL);
UPDATE public.buckets SET deleted_at = now() WHERE id = test.id('PT');

INSERT INTO public.tasks (id, workspace_id, bucket_id, owner_id, title, status) VALUES
  (test.id('TG'), test.id('W'), test.id('PO'), test.id('O'), 'Granted to A', 'todo'),
  (test.id('TW'), test.id('W'), test.id('PO'), test.id('O'), 'Granted to the workspace', 'todo'),
  (test.id('TF'), test.id('W'), test.id('PO'), test.id('O'), 'Freebusy for A', 'todo'),
  (test.id('TXX'), test.id('WX'), test.id('PXX'), test.id('X'), 'X''s task', 'todo');

-- Only these grants: whatever a default shared goes.
DELETE FROM public.resource_grants WHERE workspace_id IN (test.id('W'), test.id('W2'), test.id('WX'));
INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by) VALUES
  (test.id('W'), 'bucket', test.id('P'), 'workspace', NULL, 'view', test.id('O')),
  (test.id('W'), 'bucket', test.id('PE'), 'member', test.id('A'), 'edit', test.id('O')),
  (test.id('W'), 'bucket', test.id('PF'), 'member', test.id('A'), 'freebusy', test.id('O')),
  (test.id('W'), 'bucket', test.id('PT'), 'member', test.id('A'), 'view', test.id('O')),
  (test.id('W'), 'bucket', test.id('PX'), 'member', test.id('X'), 'view', test.id('O')),
  (test.id('W'), 'bucket', test.id('IO'), 'workspace', NULL, 'view', test.id('O')),
  (test.id('W'), 'task', test.id('TG'), 'member', test.id('A'), 'view', test.id('O')),
  (test.id('W'), 'task', test.id('TW'), 'workspace', NULL, 'view', test.id('O')),
  (test.id('W'), 'task', test.id('TF'), 'member', test.id('A'), 'freebusy', test.id('O')),
  (test.id('WX'), 'bucket', test.id('PXX'), 'member', test.id('A'), 'view', test.id('X')),
  (test.id('WX'), 'task', test.id('TXX'), 'member', test.id('A'), 'view', test.id('X'));

-- N's role loses tasks.* (the trigger would put it back).
SET LOCAL session_replication_role = replica;
UPDATE public.workspace_members
   SET perms = ARRAY(SELECT p FROM unnest(perms) p WHERE p NOT LIKE 'tasks.%')
 WHERE user_id = test.id('N') AND workspace_id = test.id('W');
SET LOCAL session_replication_role = origin;

-- The expected sets, spelled out by name (sorted text, to compare with what
-- the caller reads; the test schema can't be read as authenticated).
CREATE FUNCTION test.set_of(p_names text[]) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(array_agg(test.id(n) ORDER BY test.id(n)), '{}')::text FROM unnest(p_names) n
$$;
CREATE FUNCTION test.read_set(p_fn text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT coalesce(array_agg(x ORDER BY x), ''{}'')::text FROM public.%s x', p_fn)
$$;

-- A: a member of W, the owner of W2.
SELECT test.ok(test.value_as('A', test.read_set('rls__workspace_ids(''tasks'')')) = test.set_of(ARRAY['W', 'W2']),
  'A: workspace_ids(tasks) is the workspaces A can read Tasks in (W as member, W2 as owner), not WX',
  test.value_as('A', test.read_set('rls__workspace_ids(''tasks'')')));
SELECT test.ok(test.value_as('A', test.read_set('rls__member_workspace_ids()')) = test.set_of(ARRAY['W', 'W2']),
  'A: member_workspace_ids is W and W2');
SELECT test.ok(test.value_as('A', test.read_set('rls__bucket_ids()')) = test.set_of(ARRAY['P', 'PE', 'PA', 'PT', 'IA', 'Q2', 'IA2']),
  'A: bucket_ids holds the projects shared at view or more, A''s own, the trashed shared one and A''s inboxes; not freebusy, private, others'' inboxes or WX',
  test.value_as('A', test.read_set('rls__bucket_ids()')));
SELECT test.ok(test.value_as('A', test.read_set('rls__system_bucket_ids()')) = test.set_of(ARRAY['IA', 'IO', 'IA2']),
  'A: system_bucket_ids is every system inbox in A''s Tasks workspaces');
SELECT test.ok(test.value_as('A', test.read_set('rls__granted_task_ids()')) = test.set_of(ARRAY['TG', 'TW']),
  'A: granted_task_ids holds tasks shared to A or the workspace at view or more; not freebusy, not a workspace A isn''t in',
  test.value_as('A', test.read_set('rls__granted_task_ids()')));
SELECT test.ok(test.value_as('A', test.read_set('rls__area_ids()')) = test.set_of(ARRAY['AR1']),
  'A: area_ids holds areas of live projects A can open; not a private project''s, not a trashed project''s');

-- N: lost tasks.* in W.
SELECT test.ok(test.value_as('N', test.read_set('rls__workspace_ids(''tasks'')')) = '{}',
  'N: no tasks.view, so no Tasks workspace');
SELECT test.ok(test.value_as('N', test.read_set('rls__workspace_ids(''notes'')')) = test.set_of(ARRAY['W']),
  'N: the module argument picks the module (N still has notes.view in W)');
SELECT test.ok(test.value_as('N', test.read_set('rls__member_workspace_ids()')) = test.set_of(ARRAY['W']),
  'N: still a member of W');
SELECT test.ok(test.value_as('N', test.read_set('rls__bucket_ids()')) = '{}'
           AND test.value_as('N', test.read_set('rls__system_bucket_ids()')) = '{}'
           AND test.value_as('N', test.read_set('rls__granted_task_ids()')) = '{}'
           AND test.value_as('N', test.read_set('rls__area_ids()')) = '{}',
  'N: the ceiling caps everything: no projects, inboxes, granted tasks or areas');

-- V: a viewer sees what is shared with the workspace.
SELECT test.ok(test.value_as('V', test.read_set('rls__bucket_ids()')) = test.set_of(ARRAY['P']),
  'V: bucket_ids is only the workspace-shared project (a system inbox''s workspace grant counts for nothing)');

-- X: outside W, a grant there shows nothing.
SELECT test.ok(test.value_as('X', test.read_set('rls__workspace_ids(''tasks'')')) = test.set_of(ARRAY['WX'])
           AND test.value_as('X', test.read_set('rls__bucket_ids()')) = test.set_of(ARRAY['PXX']),
  'X: only WX and X''s own project; the grant on PX in W shows nothing');

-- No person: every set is empty.
DO $$
DECLARE
  v_rows int := 0;
  v_n int;
  fn text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "authenticated"}', true);
  SET LOCAL ROLE authenticated;
  FOREACH fn IN ARRAY ARRAY['rls__workspace_ids(''tasks'')', 'rls__member_workspace_ids()', 'rls__bucket_ids()',
                            'rls__system_bucket_ids()', 'rls__granted_task_ids()', 'rls__area_ids()'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%s', fn) INTO v_n;
    v_rows := v_rows + v_n;
  END LOOP;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM test.ok(v_rows = 0, 'no person in the session: every helper is empty', v_rows::text);
END;
$$;

-- Grants and shape: callable by authenticated (policies call them), never anon.
SELECT test.ok(bool_and(has_function_privilege('authenticated', f, 'EXECUTE')
                        AND NOT has_function_privilege('anon', f, 'EXECUTE')
                        AND has_function_privilege('service_role', f, 'EXECUTE')),
  'each helper is executable by authenticated and service_role, never anon')
  FROM unnest(ARRAY['public.rls__workspace_ids(text)', 'public.rls__member_workspace_ids()', 'public.rls__bucket_ids()',
                    'public.rls__system_bucket_ids()', 'public.rls__granted_task_ids()', 'public.rls__area_ids()']) f;

SELECT test.ok(count(*) = 6
               AND bool_and(p.prosecdef) AND bool_and(p.provolatile = 's') AND bool_and(p.proretset)
               AND bool_and(p.prorows = 50)
               AND bool_and(p.proconfig @> ARRAY['search_path=""']),
  'the six helpers are SECURITY DEFINER, STABLE, SETOF, ROWS 50, with an empty search_path')
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('rls__workspace_ids', 'rls__member_workspace_ids', 'rls__bucket_ids',
                     'rls__system_bucket_ids', 'rls__granted_task_ids', 'rls__area_ids');

SELECT test.ok(NOT EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rls\_\_%'
       AND p.proargtypes::oid[] && ARRAY['uuid'::regtype::oid]),
  'no helper takes a person (or any uuid) as an argument');

-- One-row reads (and Realtime checks) pay each helper in full: plpgsql keeps
-- its plans for the session where a definer SQL function is planned on every
-- statement, and each body reads the actor and the workspace list once, not
-- once per scanned row (20261130020000).
SELECT test.ok(count(*) = 6 AND bool_and(l.lanname = 'plpgsql'),
  'the six helpers are plpgsql', string_agg(p.proname || ':' || l.lanname, ', '))
  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('rls__workspace_ids', 'rls__member_workspace_ids', 'rls__bucket_ids',
                     'rls__system_bucket_ids', 'rls__granted_task_ids', 'rls__area_ids');
SELECT test.ok(bool_and((length(p.prosrc) - length(replace(p.prosrc, 'perm_actor_id(', ''))) / length('perm_actor_id(') <= 1
                        AND (length(p.prosrc) - length(replace(p.prosrc, 'rls__workspace_ids(', ''))) / length('rls__workspace_ids(') <= 1),
  'each helper reads the actor and the workspace list at most once',
  string_agg(p.proname, ', ') FILTER (WHERE p.prosrc ~ 'perm_actor_id\(.*perm_actor_id\(' OR p.prosrc ~ 'rls__workspace_ids\(.*rls__workspace_ids\('))
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rls\_\_%';
