-- Tobi's bump (AO-S3, supabase/migrations/20261208120200_waitlist_bump.sql;
-- specs/auth-onboarding.md call 35a, AC15): "Good boy" moves a waitlisted
-- address up 10 places, once, and answers first or already the same way for an
-- address that never joined.
--
-- The line is global and the stack is shared, so the cast joins in 2000: it sits
-- together at the head, and every order check reads the cast's rows only.
-- Cast: t01…t15 pending, one minute apart; gone (cancelled); late (joins after
-- being asked about); stranger (never joins).

CREATE FUNCTION test.addr(p_name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT 'ao-s3-' || p_name || '@example.test'
$$;
-- Stands in for the Edge Function's HMAC: any 64 hex characters per address.
CREATE FUNCTION test.hash(p_name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT md5('bump:' || p_name) || md5('bump2:' || p_name)
$$;
CREATE FUNCTION test.ip(p_name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT md5('ip:' || p_name)
$$;

CREATE TABLE test.answer (n serial PRIMARY KEY, who text, answer text);
CREATE FUNCTION test.bump(p_name text, p_ip text DEFAULT 'tobi') RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  v := public.waitlist_bump(test.addr(p_name), test.hash(p_name), test.ip(p_ip));
  INSERT INTO test.answer (who, answer) VALUES (p_name, v);
  RETURN v;
END;
$$;

-- 1-based place of a cast row in the line, among the cast only.
CREATE FUNCTION test.place(p_name text) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT r.place FROM (
    SELECT w.email, row_number() OVER (ORDER BY coalesce(w.queue_place, extract(epoch FROM w.created_at)), w.id) AS place
      FROM public.waitlist w
     WHERE w.email LIKE 'ao-s3-%@example.test' AND w.status = 'pending'
  ) r WHERE r.email = test.addr(p_name)
$$;

INSERT INTO public.waitlist (email, source, status, created_at)
SELECT test.addr('t' || lpad(i::text, 2, '0')), 'hero', 'pending',
       timestamptz '2000-01-01 00:00:00+00' + make_interval(mins => i)
  FROM generate_series(1, 15) AS i;
INSERT INTO public.waitlist (email, source, status, created_at)
VALUES (test.addr('gone'), 'hero', 'cancelled', timestamptz '2000-01-01 00:30:00+00');

SELECT test.ok(test.place('t15') = 15, 't15 starts 15th');

-- Only the service role calls it ------------------------------------------------
SELECT test.ok(NOT has_function_privilege('anon', 'public.waitlist_bump(text, text, text)', 'execute')
           AND NOT has_function_privilege('authenticated', 'public.waitlist_bump(text, text, text)', 'execute')
           AND has_function_privilege('service_role', 'public.waitlist_bump(text, text, text)', 'execute'),
  'only service_role executes waitlist_bump');
SELECT test.ok(NOT has_table_privilege('anon', 'public.waitlist_bumps', 'select')
           AND NOT has_table_privilege('authenticated', 'public.waitlist_bumps', 'select')
           AND NOT has_table_privilege('anon', 'public.waitlist_bump_attempts', 'insert')
           AND NOT has_table_privilege('authenticated', 'public.waitlist_bump_attempts', 'insert'),
  'clients can neither read the ledger nor write the attempts');
SELECT test.ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.waitlist_bumps'::regclass)
           AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.waitlist_bump_attempts'::regclass),
  'RLS is on for both new tables');

-- 10 places, once ------------------------------------------------------------------
SELECT test.bump('t15');
SELECT test.ok((SELECT answer FROM test.answer WHERE who = 't15' ORDER BY n DESC LIMIT 1) = 'first',
  'the first press answers first');
SELECT test.ok(test.place('t15') = 5, 'Good boy moves t15 from 15th to 5th', test.place('t15')::text);
SELECT test.ok(test.place('t05') = 6 AND test.place('t14') = 15,
  'the 10 it passed each move back one place');
SELECT test.ok((SELECT created_at FROM public.waitlist WHERE email = test.addr('t15'))
               = timestamptz '2000-01-01 00:15:00+00',
  'the join time stays as it was');

SELECT test.bump('t15');
SELECT test.ok((SELECT answer FROM test.answer WHERE who = 't15' ORDER BY n DESC LIMIT 1) = 'already',
  'a second press answers already');
SELECT test.ok(test.place('t15') = 5, 'and moves nothing');

-- Fewer than 10 ahead: to the head of the line ------------------------------------
SELECT test.bump('t03');
SELECT test.ok(test.place('t03') = 1, 't03, with 2 ahead, goes to the head of the line');

SELECT test.ok(test.place('t01') = 2 AND test.place('t15') = 5, 'everyone else keeps their order');

-- Not pending: answers the same, moves nothing ----------------------------------------
SELECT test.bump('gone');
SELECT test.ok((SELECT answer FROM test.answer WHERE who = 'gone') = 'first'
           AND (SELECT queue_place IS NULL AND bumped_at IS NULL FROM public.waitlist WHERE email = test.addr('gone')),
  'a cancelled row answers first and doesn''t move');

-- Never joined: first, then already, and no waitlist row -------------------------------
SELECT test.bump('stranger');
SELECT test.bump('stranger');
SELECT test.ok((SELECT array_agg(answer ORDER BY n) FROM test.answer WHERE who = 'stranger') = ARRAY['first', 'already'],
  'an address that never joined answers first, then already, like one that did');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM public.waitlist WHERE email = test.addr('stranger')),
  'and gets no waitlist row');
SELECT test.ok((SELECT count(*) FROM public.waitlist_bumps WHERE email_hash = test.hash('stranger')) = 1,
  'the ledger holds its hash once');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM public.waitlist_bumps WHERE email_hash LIKE '%@%'),
  'the ledger holds no address');

-- Asked about before joining: the first press after joining moves it ------------------
SELECT test.bump('late');
INSERT INTO public.waitlist (email, source, status, created_at)
VALUES (test.addr('late'), 'hero', 'pending', timestamptz '2000-01-01 00:20:00+00');
SELECT test.ok(test.place('late') = 16, 'late joins 16th');
SELECT test.bump('late');
SELECT test.ok((SELECT answer FROM test.answer WHERE who = 'late' ORDER BY n DESC LIMIT 1) = 'already'
           AND test.place('late') = 6,
  'its first press after joining answers already and still moves it 10 places', test.place('late')::text);
SELECT test.ok(test.place('t15') = 5,
  'aimed at the same row as t15 (t05), it lands behind t15, not on its place');
SELECT test.bump('late');
SELECT test.ok(test.place('late') = 6, 'and only once');

-- Invites follow the line ----------------------------------------------------------------
CREATE TABLE test.invited AS
  SELECT address FROM public.waitlist_invite_next(2);
SELECT test.ok((SELECT array_agg(address ORDER BY address) FROM test.invited)
               = ARRAY[test.addr('t01'), test.addr('t03')],
  'waitlist_invite_next takes the head of the bumped line (t03, then t01)');

-- Rate limit: 20 an hour per IP ------------------------------------------------------------
DO $$
BEGIN
  FOR i IN 1..20 LOOP
    PERFORM test.bump('rl' || i, 'burst');
  END LOOP;
END
$$;
SELECT test.bump('rl21', 'burst');
SELECT test.ok((SELECT count(*) FROM test.answer WHERE who LIKE 'rl%' AND answer = 'first') = 20
           AND (SELECT answer FROM test.answer WHERE who = 'rl21') = 'rate_limited',
  'the 21st ask in an hour from one IP is rate_limited');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM public.waitlist_bumps WHERE email_hash = test.hash('rl21')),
  'a rate-limited ask records nothing');
SELECT test.bump('rl21', 'other-ip');
SELECT test.ok((SELECT answer FROM test.answer WHERE who = 'rl21' ORDER BY n DESC LIMIT 1) = 'first',
  'another IP still gets through');

-- Bad input ----------------------------------------------------------------------------------
CREATE FUNCTION test.state(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE || ' ' || SQLERRM;
END;
$$;
SELECT test.ok(test.state(format('SELECT public.waitlist_bump(%L, %L, %L)', 'not an address', test.hash('x'), test.ip('x')))
               = '22023 invalid_email', 'a bad address raises invalid_email');
SELECT test.ok(test.state(format('SELECT public.waitlist_bump(%L, %L, %L)', test.addr('x'), 'ABC', test.ip('x')))
               = '22023 invalid_email_hash', 'a bad hash raises invalid_email_hash');
SELECT test.ok(test.state(format('SELECT public.waitlist_bump(%L, %L, %L)', test.addr('x'), test.hash('x'), 'short'))
               = '22023 invalid_ip_hash', 'a bad IP hash raises invalid_ip_hash');

-- Only a bump moves a row --------------------------------------------------------------------
SELECT test.ok(test.state(format(
  'UPDATE public.waitlist SET queue_place = 1 WHERE email = %L', test.addr('t02'))) LIKE '23514 %%waitlist_queue_place_check%%',
  'a place without bumped_at breaks waitlist_queue_place_check');

-- Expiry: the daily job, and what an expired row answers ---------------------------------
SELECT test.ok(EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'waitlist-bump-purge'
                         AND command LIKE '%waitlist__bump_purge()%'),
  'a daily job purges both ledgers even when nobody presses');
SELECT test.ok(NOT has_function_privilege('anon', 'public.waitlist__bump_purge()', 'execute')
           AND NOT has_function_privilege('authenticated', 'public.waitlist__bump_purge()', 'execute'),
  'clients can''t run the purge');
UPDATE public.waitlist_bumps SET created_at = now() - interval '13 months' WHERE email_hash = test.hash('t15');
UPDATE public.waitlist_bump_attempts SET created_at = now() - interval '3 days'
 WHERE ip_hash = test.ip('other-ip');
SELECT public.waitlist__bump_purge();
SELECT test.ok(NOT EXISTS (SELECT 1 FROM public.waitlist_bumps WHERE email_hash = test.hash('t15'))
           AND NOT EXISTS (SELECT 1 FROM public.waitlist_bump_attempts WHERE ip_hash = test.ip('other-ip')),
  'the purge drops ledger rows older than 12 months and asks older than 2 days');
CREATE TABLE test.before AS SELECT queue_place FROM public.waitlist WHERE email = test.addr('t15');
SELECT test.bump('t15', 'expiry');
SELECT test.ok((SELECT answer FROM test.answer WHERE who = 't15' ORDER BY n DESC LIMIT 1) = 'first'
           AND (SELECT queue_place FROM public.waitlist WHERE email = test.addr('t15'))
               = (SELECT queue_place FROM test.before),
  'after expiry the address answers first again but never moves a second time');

-- Global limit: 500 asks in 10 minutes from anywhere ----------------------------------------
INSERT INTO public.waitlist_bump_attempts (ip_hash)
SELECT test.ip('crowd-' || i) FROM generate_series(1, 500) AS i;
SELECT test.bump('crowded', 'fresh-ip');
SELECT test.ok((SELECT answer FROM test.answer WHERE who = 'crowded') = 'rate_limited'
           AND NOT EXISTS (SELECT 1 FROM public.waitlist_bumps WHERE email_hash = test.hash('crowded')),
  'past 500 asks in 10 minutes everyone is rate_limited, even a fresh IP');
