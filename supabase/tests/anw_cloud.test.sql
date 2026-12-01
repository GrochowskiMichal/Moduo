-- ANW-18 (specs/anw-v1.md decision 26; AC26): the cloud fallback.
-- When no runner of a D.I. has been online for 2 minutes and its person saved
-- a cloud routine trigger, a wake calls that routine at most once per 15
-- minutes, within a daily budget; a failed call gives the wakes back and still
-- counts. The trigger's token never reaches a client.
--
-- Cast: O owns W (Duo, ANW on); M is an admin with a D.I.; S is a stranger
-- with no D.I. in W. WX is S's workspace with ANW off. The worker's helpers
-- (anw__cloud_*) are called the way the anw-wake Edge Function calls them,
-- with the service role. Everything rolls back.

SELECT test.person(n) FROM unnest(ARRAY['O', 'M', 'S']) AS n;
UPDATE public.profiles SET plan_tier = 'duo' WHERE id = test.id('O');
UPDATE public.profiles SET display_name = 'Maciej Mazur' WHERE id = test.id('M');
INSERT INTO public.workspaces (id, owner_id, name) VALUES
  (test.id('W'), test.id('O'), 'ANW on'),
  (test.id('WX'), test.id('S'), 'ANW off');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  (test.id('W'), test.id('M'), 'admin')
ON CONFLICT (workspace_id, user_id) DO NOTHING;
INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES
  (test.id('W'), 'anw', 'anw_cloud.test.sql')
ON CONFLICT DO NOTHING;

CREATE FUNCTION test.di() RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.delegated_identities
   WHERE workspace_id = test.id('W') AND principal_id = test.id('M') AND state <> 'revoked'
$$;

-- A due, unclaimed wake for M's D.I.
CREATE FUNCTION test.wake(p_name text) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.anw_wakes (id, workspace_id, di_id, reason, messages)
  VALUES (test.id(p_name), test.id('W'), test.di(), 'mention', '[]'::jsonb)
  RETURNING id
$$;

CREATE FUNCTION test.claim(p_wakes text[]) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.anw__cloud_claim(test.di(), (SELECT array_agg(test.id(n)) FROM unnest(p_wakes) AS n))
$$;

-- The trigger's call state, set by hand: used today, minutes since the last call.
CREATE FUNCTION test.trigger_state(p_used integer, p_mins_ago integer) RETURNS void LANGUAGE sql AS $$
  UPDATE public.anw_cloud_triggers
     SET used_today = p_used, used_on = (now() AT TIME ZONE 'utc')::date,
         last_called_at = CASE WHEN p_mins_ago IS NULL THEN NULL ELSE now() - make_interval(mins => p_mins_ago) END
   WHERE di_id = test.di()
$$;

CREATE FUNCTION test.seen(p_secs integer) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.anw_runner_presence (di_id, device, last_seen_at)
  VALUES (test.di(), 'laptop', now() - make_interval(secs => p_secs))
  ON CONFLICT (di_id, device) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at
$$;

CREATE FUNCTION test.unclaim() RETURNS void LANGUAGE sql AS $$
  UPDATE public.anw_wakes SET claimed_by_runner = NULL, claimed_at = NULL WHERE di_id = test.di()
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.as_user('M', format($q$SELECT public.anw_op_di_create(%L, '{"chat": "act"}'::jsonb)$q$, test.id('W')));
  PERFORM test.ok(v LIKE 'ok %' AND test.di() IS NOT NULL, 'setup: M has a D.I.', v);
  PERFORM test.ok(public.anw__cloud_save(test.id('M'), test.di(), 'https://api.anthropic.com/v1/claude_code/routines/r1/fire', 'CIPHER-SECRET'),
    'setup: M saves a routine trigger');
  PERFORM test.wake('W1');
  PERFORM test.ok(EXISTS (SELECT 1 FROM public.anw_wakes WHERE id = test.id('W1')), 'setup: a due wake waits');
END $$;

-- ── Grants: the worker's helpers are the service role's only ───────────────
DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.anw__cloud_save(uuid, uuid, text, text)', 'public.anw__cloud_pending()',
    'public.anw__cloud_claim(uuid, uuid[])', 'public.anw__cloud_release(uuid, uuid[])',
    'public.anw__cloud_note_offline(uuid[], text)', 'public.anw__cloud_authorize(text)',
    'public.anw__cloud_tick()'
  ] LOOP
    PERFORM test.ok(NOT has_function_privilege('anon', f, 'EXECUTE')
                    AND NOT has_function_privilege('authenticated', f, 'EXECUTE')
                    AND has_function_privilege('service_role', f, 'EXECUTE'),
      f || ': the service role only');
  END LOOP;
  PERFORM test.ok(to_regproc('public.anw_cloud__claim') IS NULL AND to_regproc('public.anw_cloud__tick') IS NULL,
    'the first names (anw_cloud__*) are gone');
  PERFORM test.ok(NOT has_table_privilege('authenticated', 'public.anw_cloud_triggers', 'SELECT'),
    'clients can''t read anw_cloud_triggers');
END $$;

-- ── The 2-minute presence rule ──────────────────────────────────────────────
DO $$
BEGIN
  PERFORM test.seen(119);
  PERFORM test.ok(NOT test.claim(ARRAY['W1']), '2 minutes: a runner seen 1:59 ago keeps the wake');
  PERFORM test.ok((SELECT claimed_at IS NULL FROM public.anw_wakes WHERE id = test.id('W1')), '2 minutes: the wake stays unclaimed');
  PERFORM test.seen(121);
  PERFORM test.ok(test.claim(ARRAY['W1']), '2 minutes: a runner seen 2:01 ago lets the cloud claim');
  PERFORM test.ok((SELECT claimed_by_runner FROM public.anw_wakes WHERE id = test.id('W1')) = 'cloud',
    '2 minutes: the wake is claimed by the cloud');
  PERFORM test.ok((SELECT used_today FROM public.anw_cloud_triggers WHERE di_id = test.di()) = 1,
    '2 minutes: the call counts');
  PERFORM test.unclaim();
END $$;

-- ── The 15-minute gap ───────────────────────────────────────────────────────
DO $$
BEGIN
  PERFORM test.trigger_state(1, 14);
  PERFORM test.ok(NOT test.claim(ARRAY['W1']), '15 minutes: a call 14 minutes ago blocks the next');
  PERFORM test.trigger_state(1, 16);
  PERFORM test.ok(test.claim(ARRAY['W1']), '15 minutes: a call 16 minutes ago lets the next through');
  PERFORM test.unclaim();
END $$;

-- ── The daily budget; failed calls count ────────────────────────────────────
DO $$
BEGIN
  UPDATE public.delegated_identities SET settings = settings || '{"cloud_runs_per_day": 2}'::jsonb WHERE id = test.di();
  PERFORM test.trigger_state(2, NULL);
  PERFORM test.ok(NOT test.claim(ARRAY['W1']), 'budget: 2 of 2 used today refuses');
  -- A count from yesterday doesn't hold today.
  UPDATE public.anw_cloud_triggers SET used_on = (now() AT TIME ZONE 'utc')::date - 1 WHERE di_id = test.di();
  PERFORM test.ok(test.claim(ARRAY['W1']), 'budget: yesterday''s count starts over');
  PERFORM test.ok((SELECT used_today FROM public.anw_cloud_triggers WHERE di_id = test.di()) = 1,
    'budget: today''s count is 1');

  -- The routine answers non-2xx: the wakes go back, the call still counts.
  PERFORM public.anw__cloud_release(test.di(), ARRAY[test.id('W1')]);
  PERFORM test.ok((SELECT claimed_at IS NULL AND claimed_by_runner IS NULL AND done_at IS NULL
                     FROM public.anw_wakes WHERE id = test.id('W1')),
    'release on failure: the wake goes back to the runner');
  PERFORM test.ok((SELECT used_today FROM public.anw_cloud_triggers WHERE di_id = test.di()) = 1,
    'budget: a failed call still counts');
  PERFORM test.trigger_state(1, 16);
  PERFORM test.ok(test.claim(ARRAY['W1']), 'budget: the second call of the day goes');
  PERFORM public.anw__cloud_release(test.di(), ARRAY[test.id('W1')]);
  PERFORM test.trigger_state(2, 16);
  PERFORM test.ok(NOT test.claim(ARRAY['W1']), 'budget: two failed calls use up a budget of 2');
  UPDATE public.delegated_identities SET settings = settings - 'cloud_runs_per_day' WHERE id = test.di();
  PERFORM test.trigger_state(0, NULL);
END $$;

-- ── Release only touches the cloud's own claims ─────────────────────────────
DO $$
BEGIN
  UPDATE public.anw_wakes SET claimed_by_runner = 'laptop', claimed_at = now() WHERE id = test.id('W1');
  PERFORM public.anw__cloud_release(test.di(), ARRAY[test.id('W1')]);
  PERFORM test.ok((SELECT claimed_by_runner FROM public.anw_wakes WHERE id = test.id('W1')) = 'laptop',
    'release: a runner''s claim stays');
  PERFORM test.unclaim();
END $$;

-- ── Save: only the D.I.'s own person ────────────────────────────────────────
DO $$
BEGIN
  PERFORM test.ok(NOT public.anw__cloud_save(test.id('S'), test.di(), 'https://api.anthropic.com/v1/x', 'STRANGER'),
    'a stranger can''t save');
  PERFORM test.ok(NOT public.anw__cloud_save(test.id('S'), test.di(), NULL, NULL), 'a stranger can''t remove');
  PERFORM test.ok((SELECT token_ciphertext FROM public.anw_cloud_triggers WHERE di_id = test.di()) = 'CIPHER-SECRET',
    'the stranger''s calls changed nothing');
  PERFORM test.ok(test.as_user('M', format($q$SELECT public.anw__cloud_save(%L, %L, 'https://api.anthropic.com/v1/x', 'X')$q$,
                                           test.id('M'), test.di())) LIKE '42501 %',
    'even its person can''t call the save helper directly');
END $$;

-- ── Status: what Settings shows, never the token ────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  v := test.value_as('M', format('SELECT public.anw_cloud_trigger_status(%L)::text', test.di()));
  PERFORM test.ok((v::jsonb ->> 'saved')::boolean AND v::jsonb ->> 'host' = 'api.anthropic.com',
    'status: saved, with the host', v);
  PERFORM test.ok(v NOT LIKE '%CIPHER-SECRET%' AND v NOT LIKE '%routines/r1%' AND NOT (v::jsonb ? 'token_ciphertext'),
    'status never returns the token or the URL', v);
  v := test.value_as('S', format('SELECT public.anw_cloud_trigger_status(%L)::text', test.di()));
  PERFORM test.ok(v = 'ERROR not your D.I.', 'status: a stranger is refused', v);
  v := test.as_user('S', format($q$SELECT public.anw_runner_heartbeat(%L, 'x')$q$, test.di()));
  PERFORM test.ok(v = '42501 not your D.I.', 'heartbeat: a stranger is refused', v);
  v := test.as_user('M', format($q$SELECT public.anw_runner_heartbeat(%L, 'laptop')$q$, test.di()));
  PERFORM test.ok(v LIKE 'ok %', 'heartbeat: its person stamps presence', v);
  PERFORM test.ok((SELECT last_seen_at = now() FROM public.anw_runner_presence WHERE di_id = test.di() AND device = 'laptop'),
    'heartbeat: last_seen_at is now');
END $$;

-- ── ANW off: the client calls refuse, the worker skips ──────────────────────
DO $$
DECLARE
  v text;
BEGIN
  DELETE FROM public.workspace_features WHERE workspace_id = test.id('W') AND feature = 'anw';
  v := test.value_as('M', format('SELECT public.anw_cloud_trigger_status(%L)::text', test.di()));
  PERFORM test.ok(v = 'ERROR Not available in this workspace.', 'off: status refuses', v);
  v := test.as_user('M', format($q$SELECT public.anw_runner_heartbeat(%L, 'laptop')$q$, test.di()));
  PERFORM test.ok(v = '42501 Not available in this workspace.', 'off: heartbeat refuses', v);
  PERFORM test.seen(600);
  PERFORM test.ok(NOT test.claim(ARRAY['W1']), 'off: the cloud doesn''t claim');
  PERFORM test.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.anw__cloud_pending()) e
                               WHERE e ->> 'di_id' = test.di()::text),
    'off: the D.I. isn''t pending');
  PERFORM test.ok(NOT public.anw__cloud_save(test.id('M'), test.di(), NULL, NULL), 'off: save refuses');
  INSERT INTO public.workspace_features (workspace_id, feature, note) VALUES (test.id('W'), 'anw', 'anw_cloud.test.sql');
END $$;

-- ── Pending: what the worker decides on ─────────────────────────────────────
DO $$
DECLARE
  v jsonb;
BEGIN
  SELECT e INTO v FROM jsonb_array_elements(public.anw__cloud_pending()) e WHERE e ->> 'di_id' = test.di()::text;
  PERFORM test.ok(v IS NOT NULL AND v ->> 'person_name' = 'Maciej' AND (v ->> 'has_trigger')::boolean
                  AND (v ->> 'daily_budget')::integer = 10 AND (v ->> 'min_gap_minutes')::integer = 15
                  AND jsonb_array_length(v -> 'wakes') = 1,
    'pending: the D.I. with its first name, trigger, defaults and its wake', v::text);
END $$;

-- ── Stale cloud claims finish ───────────────────────────────────────────────
DO $$
BEGIN
  PERFORM test.wake('W2');
  UPDATE public.anw_wakes SET claimed_by_runner = 'cloud', claimed_at = now() - interval '61 minutes' WHERE id = test.id('W1');
  UPDATE public.anw_wakes SET claimed_by_runner = 'cloud', claimed_at = now() - interval '59 minutes' WHERE id = test.id('W2');
  PERFORM public.anw__cloud_tick();
  PERFORM test.ok((SELECT done_at IS NOT NULL AND outcome = 'cloud_sent' FROM public.anw_wakes WHERE id = test.id('W1')),
    'stale: a cloud claim older than an hour is done');
  PERFORM test.ok((SELECT done_at IS NULL FROM public.anw_wakes WHERE id = test.id('W2')),
    'stale: a cloud claim under an hour stays live');
END $$;
