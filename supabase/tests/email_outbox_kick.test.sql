-- DP-4 · the email outbox kick (specs/data-plane.md AC8, decision 10).
-- A statement-level AFTER INSERT trigger on email_outbox kicks the email worker
-- (email_outbox__kick, pg_net) once per transaction, for rows due now, so a
-- queued email leaves within seconds. There is no throttle across
-- transactions: an email queued a moment after another, in its own
-- transaction, gets its own kick. The dispatcher's email-outbox-worker step
-- stays the net for a kick that was skipped or failed.
--
-- pg_net queues a request in net.http_request_queue and sends it only after
-- the transaction commits; this run rolls back, so nothing is ever sent (the
-- local stack never calls a deployed function). Counts are scoped to the
-- worker's URL and taken as differences. This file is one transaction, so a
-- new transaction is staged by clearing the per-transaction marker
-- (test.next_transaction()).

CREATE FUNCTION test.email_kicks() RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM net.http_request_queue WHERE url LIKE '%/functions/v1/email-worker'
$$;
CREATE FUNCTION test.queue_email(p_key text, p_after timestamptz DEFAULT NULL) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.email_enqueue('ops_alert', 'dp4-kick@example.com', NULL, '{}'::jsonb, 'dp4-kick:' || p_key, p_after)
$$;
CREATE FUNCTION test.next_transaction() RETURNS void LANGUAGE sql AS $$
  SELECT set_config('email_outbox.kicked', '', true)
$$;

-- ── Shape ───────────────────────────────────────────────────────────────────
SELECT test.ok(EXISTS (SELECT 1 FROM pg_trigger t
                       WHERE t.tgrelid = 'public.email_outbox'::regclass AND NOT t.tgisinternal
                         AND (t.tgtype & 1) = 0      -- FOR EACH STATEMENT
                         AND (t.tgtype & 2) = 0      -- AFTER
                         AND (t.tgtype & 4) = 4      -- INSERT
                         AND t.tgnewtable IS NOT NULL),
  'email_outbox has a statement-level AFTER INSERT trigger that reads the inserted rows');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM pg_trigger
                           WHERE tgrelid = 'public.email_outbox'::regclass AND tgname = 'email_outbox_kick_worker'),
  'the old row-level kick trigger is gone (one kicker, not two)');
SELECT test.ok(NOT has_function_privilege('authenticated', 'private.email_outbox__kick_after_insert()', 'EXECUTE')
           AND NOT has_function_privilege('anon', 'private.email_outbox__kick_after_insert()', 'EXECUTE'),
  'grants: the trigger''s function is server-only');

-- ── No Vault secret: no call (the local stack's case) ──────────────────────
DELETE FROM vault.secrets WHERE name = 'email_worker_secret';
SELECT test.next_transaction();
CREATE TEMP TABLE dp4_n ON COMMIT DROP AS SELECT test.email_kicks() AS before;
SELECT test.queue_email('no-vault');
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n),
  'without the worker secret in Vault an insert sends nothing',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);

-- ── With the secret: one kick per transaction ───────────────────────────────
SELECT vault.create_secret(repeat('k', 48), 'email_worker_secret', 'dp4 test, rolled back');
SELECT test.next_transaction();
UPDATE dp4_n SET before = test.email_kicks();

SELECT test.queue_email('a');
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n) + 1,
  'a queued, due email kicks the worker at once',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);

SELECT test.queue_email('b');
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n) + 1,
  'a second email in the same transaction rides on that kick (it is sent after commit)',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);

SELECT test.next_transaction();
SELECT test.queue_email('c');
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n) + 2,
  'an email in the next transaction kicks again at once, however soon after (no throttle across transactions)',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);

SELECT test.next_transaction();
SELECT test.queue_email('later', now() + interval '1 hour');
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n) + 2,
  'an email queued for later kicks nothing (the tick sends it when it is due)',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);
SELECT test.queue_email('after-later');
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n) + 3,
  'and doesn''t use up the transaction''s kick: a due email after it still kicks',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);

SELECT test.next_transaction();
INSERT INTO public.email_outbox (kind, stream, to_email, payload, dedupe_key)
SELECT 'ops_alert', 'account', 'dp4-kick@example.com', '{}'::jsonb, 'dp4-kick:many-' || g
FROM generate_series(1, 3) g;
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n) + 4,
  'three emails in one statement kick once',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);

SELECT test.next_transaction();
INSERT INTO public.email_outbox (kind, stream, to_email, payload, dedupe_key)
VALUES ('ops_alert', 'account', 'dp4-kick@example.com', '{}'::jsonb, 'dp4-kick:a')
ON CONFLICT (dedupe_key) DO NOTHING;
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n) + 4,
  'an insert that adds no row (a repeated dedupe key) kicks nothing',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);

-- The Edge Functions insert as the service role: the trigger still kicks.
SELECT test.next_transaction();
SET LOCAL ROLE service_role;
INSERT INTO public.email_outbox (kind, stream, to_email, payload, dedupe_key)
VALUES ('ops_alert', 'account', 'dp4-kick@example.com', '{}'::jsonb, 'dp4-kick:service');
RESET ROLE;
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n) + 5,
  'an insert by the service role kicks too',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);

-- ── A failing kick never fails the insert ───────────────────────────────────
DO $$
DECLARE
  v_ok boolean := false;
  v_err text;
BEGIN
  BEGIN
    CREATE OR REPLACE FUNCTION public.email_outbox__kick() RETURNS bigint LANGUAGE plpgsql AS $f$
    BEGIN RAISE EXCEPTION 'dp4: pg_net is down'; END $f$;
    PERFORM test.next_transaction();
    BEGIN
      v_ok := test.queue_email('kick-fails') IS NOT NULL;
    EXCEPTION WHEN OTHERS THEN
      v_err := SQLERRM;
    END;
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'undo the broken kick';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN
    NULL;
  END;
  PERFORM test.ok(v_ok, 'when the kick raises, the email is still queued', v_err);
END;
$$;

-- ── The tick drains what a kick missed ──────────────────────────────────────
-- This transaction has kicked already, so its next email gets no kick of its
-- own (as if that kick had failed); the minute tick sends it.
SELECT set_config('email_outbox.kicked', 'yes', true);
UPDATE dp4_n SET before = test.email_kicks();
SELECT test.queue_email('missed');
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n),
  'an email whose transaction kicked already waits without a kick of its own');
CALL private.jobs__dispatch(now(), false, ARRAY['email-outbox-worker']);
SELECT test.ok(test.email_kicks() = (SELECT before FROM dp4_n) + 1,
  'the dispatcher''s email-outbox-worker step kicks the worker for it',
  (test.email_kicks() - (SELECT before FROM dp4_n))::text);
