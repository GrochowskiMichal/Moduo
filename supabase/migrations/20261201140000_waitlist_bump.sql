-- Waitlist bump (AO-S3, specs/auth-onboarding.md call 35a): on S6b, either
-- "Good boy" moves the address up 10 places in the waitlist, once per address.
-- The waitlist-bump Edge Function calls public.waitlist_bump(); the app shows
-- S6c when the answer is the first bump and S6d when an earlier one happened.
--
-- The line. Invites go out in line order: a row's place is queue_place, or
-- its join time in epoch seconds when it never moved (then id, as before).
-- created_at stays the join time. A bump puts the row halfway between the
-- pending row 10 places in front and the row just ahead of that one (one
-- second before the head when fewer than 10 are ahead), and stamps bumped_at,
-- so a row moves at most once. numeric halves exactly, so later bumps aimed at
-- the same row never tie. waitlist_invite_next sorts on that place.
--
-- Once per address, without saying who joined. The answer comes from a ledger
-- of addresses Tobi was asked about (waitlist_bumps), not from the waitlist:
-- an address that never joined answers first, then already, exactly like one
-- that did, and gets no waitlist row. The ledger holds a keyed hash of the
-- address (HMAC-SHA256 with the project's secret key, computed by the Edge
-- Function; _shared/waitlist-bump.ts), never the address. Rows go after 12
-- months (a daily pg_cron job; the ask ledger after 2 days), and
-- delete-account removes an account's row. After that, or after the secret key
-- rotates, the address answers first again, without moving (it moved once).
-- An address asked about before it joined moves on its first press after
-- joining (the row still has no bumped_at); that press answers already.
--
-- Abuse: the Edge Function checks the origin and the body size; here, 20 asks
-- an hour per IP hash and 500 per 10 minutes overall, counted atomically in
-- their own ledger (joining doesn't spend the bump's budget, or the reverse).
--
-- Needs TX-4's waitlist_invite_next (20261010155652); refuses to run on any
-- other body. Re-runnable. Independent of 20261201120000 (AO-2).
-- Order on prod: this migration, then deploy waitlist-bump and delete-account,
-- then an app release whose S6b calls it (AO-8).

BEGIN;

-- 0. Refuse on a waitlist_invite_next this file wasn't cut from -----------------
DO $do$
DECLARE
  v_src text;
BEGIN
  SELECT p.prosrc INTO v_src
    FROM pg_proc p
   WHERE p.oid = to_regprocedure('public.waitlist_invite_next(integer)');
  IF v_src IS NULL THEN
    RAISE EXCEPTION 'AO-S3: public.waitlist_invite_next(integer) is missing; apply TX-4 (20261010155652) first';
  END IF;
  IF position('ORDER BY w.created_at, w.id' IN v_src) = 0
     AND position('ORDER BY coalesce(w.queue_place, extract(epoch FROM w.created_at)), w.id' IN v_src) = 0 THEN
    RAISE EXCEPTION 'AO-S3: waitlist_invite_next has a body this migration was not cut from; re-cut it from the live one';
  END IF;
END
$do$;

-- 1. A place in the line --------------------------------------------------------
ALTER TABLE public.waitlist ADD COLUMN IF NOT EXISTS queue_place numeric;
ALTER TABLE public.waitlist ADD COLUMN IF NOT EXISTS bumped_at timestamptz;

-- Only a bump moves a row.
ALTER TABLE public.waitlist DROP CONSTRAINT IF EXISTS waitlist_queue_place_check;
ALTER TABLE public.waitlist ADD CONSTRAINT waitlist_queue_place_check
  CHECK (queue_place IS NULL OR bumped_at IS NOT NULL);

COMMENT ON COLUMN public.waitlist.queue_place IS
  'The row''s place in the line after Tobi moved it (AO-S3), in epoch seconds; NULL means its join time. Invites go out by coalesce(queue_place, extract(epoch FROM created_at)), id.';
COMMENT ON COLUMN public.waitlist.bumped_at IS
  'When Tobi moved the row up 10 places (AO-S3, call 35a). Set once; a row with it set never moves again.';

-- 2. Who Tobi was asked about (once per address) ---------------------------------
CREATE TABLE IF NOT EXISTS public.waitlist_bumps (
  email_hash text PRIMARY KEY CHECK (email_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS waitlist_bumps_created_idx ON public.waitlist_bumps (created_at);
ALTER TABLE public.waitlist_bumps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.waitlist_bumps FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.waitlist_bumps TO service_role;
COMMENT ON TABLE public.waitlist_bumps IS
  'Addresses Tobi was asked about (AO-S3), as HMAC-SHA256 of the lowercased address keyed with the project secret key. Decides first vs already without reading the waitlist. Kept 12 months; delete-account removes the account''s row. Service role only.';

-- 3. Rate-limit ledger (every ask, first or not) --------------------------------
CREATE TABLE IF NOT EXISTS public.waitlist_bump_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ip_hash text NOT NULL CHECK (char_length(ip_hash) <= 128),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS waitlist_bump_attempts_ip_created_idx
  ON public.waitlist_bump_attempts (ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS waitlist_bump_attempts_created_idx
  ON public.waitlist_bump_attempts (created_at);
ALTER TABLE public.waitlist_bump_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.waitlist_bump_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.waitlist_bump_attempts TO service_role;

-- 4. Expiry: ask ledger after 2 days, Tobi's ledger after 12 months ---------------
-- Daily (pg_cron waitlist-bump-purge), so rows go even when nobody presses.
CREATE OR REPLACE FUNCTION public.waitlist__bump_purge()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_attempts integer;
  v_bumps integer;
BEGIN
  DELETE FROM public.waitlist_bump_attempts WHERE created_at < now() - interval '2 days';
  GET DIAGNOSTICS v_attempts = ROW_COUNT;
  DELETE FROM public.waitlist_bumps WHERE created_at < now() - interval '12 months';
  GET DIAGNOSTICS v_bumps = ROW_COUNT;
  RETURN v_attempts + v_bumps;
END;
$$;

REVOKE ALL ON FUNCTION public.waitlist__bump_purge() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.waitlist__bump_purge() TO service_role;

-- cron.schedule with an existing job name replaces that job.
SELECT cron.schedule('waitlist-bump-purge', '41 3 * * *', $job$SELECT public.waitlist__bump_purge()$job$);

-- 5. The bump ---------------------------------------------------------------------
-- Returns 'first' | 'already' | 'rate_limited'. Raises 22023 on invalid input.
CREATE OR REPLACE FUNCTION public.waitlist_bump(
  p_email text,
  p_email_hash text,
  p_ip_hash text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ip_hits int;
  v_global_hits int;
  v_first boolean;
  v_id uuid;
  v_place numeric;
  v_target_id uuid;
  v_target numeric;
  v_before numeric;
BEGIN
  IF char_length(v_email) NOT BETWEEN 3 AND 254
     OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'invalid_email' USING ERRCODE = '22023';
  END IF;
  IF p_email_hash IS NULL OR p_email_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid_email_hash' USING ERRCODE = '22023';
  END IF;
  IF p_ip_hash IS NULL OR char_length(p_ip_hash) NOT BETWEEN 16 AND 128 THEN
    RAISE EXCEPTION 'invalid_ip_hash' USING ERRCODE = '22023';
  END IF;

  -- Serialise per IP so parallel bursts can't slip past the count.
  PERFORM pg_advisory_xact_lock(hashtext('waitlist_bump:' || p_ip_hash));

  SELECT count(*) INTO v_ip_hits
    FROM public.waitlist_bump_attempts
   WHERE ip_hash = p_ip_hash AND created_at > now() - interval '1 hour';
  IF v_ip_hits >= 20 THEN
    RETURN 'rate_limited';
  END IF;

  SELECT count(*) INTO v_global_hits
    FROM public.waitlist_bump_attempts
   WHERE created_at > now() - interval '10 minutes';
  IF v_global_hits >= 500 THEN
    RETURN 'rate_limited';
  END IF;

  INSERT INTO public.waitlist_bump_attempts (ip_hash) VALUES (p_ip_hash);
  -- An expired ledger row must not answer "already" (the cron may run later).
  PERFORM public.waitlist__bump_purge();

  -- The answer: was this the first time anyone asked for this address?
  INSERT INTO public.waitlist_bumps (email_hash) VALUES (p_email_hash)
  ON CONFLICT (email_hash) DO NOTHING;
  v_first := FOUND;

  -- The move: a pending row that hasn't moved yet, whatever the answer. One
  -- move at a time, so two bumps never read the line half-changed.
  PERFORM pg_advisory_xact_lock(hashtext('waitlist_bump:line'));

  SELECT w.id, coalesce(w.queue_place, extract(epoch FROM w.created_at)) INTO v_id, v_place
    FROM public.waitlist w
   WHERE w.email = v_email AND w.status = 'pending' AND w.bumped_at IS NULL
   FOR UPDATE;

  -- No row to move: read the line from where a newcomer would stand, so the
  -- answer takes about as long whether or not the address is in the line.
  IF v_id IS NULL THEN
    v_place := extract(epoch FROM now());
  END IF;

  -- The farthest of the (up to) 10 pending rows just ahead.
  SELECT ahead.place, ahead.id INTO v_target, v_target_id
    FROM (
      SELECT coalesce(w.queue_place, extract(epoch FROM w.created_at)) AS place, w.id
        FROM public.waitlist w
       WHERE w.status = 'pending'
         AND (coalesce(w.queue_place, extract(epoch FROM w.created_at)), w.id)
             < (v_place, coalesce(v_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
       ORDER BY 1 DESC, 2 DESC
       LIMIT 10
    ) ahead
   ORDER BY ahead.place, ahead.id
   LIMIT 1;

  IF v_target_id IS NOT NULL THEN
    -- The row just ahead of it, if any.
    SELECT max(coalesce(w.queue_place, extract(epoch FROM w.created_at))) INTO v_before
      FROM public.waitlist w
     WHERE w.status = 'pending'
       AND (coalesce(w.queue_place, extract(epoch FROM w.created_at)), w.id) < (v_target, v_target_id);
    -- Halfway between (numeric * 0.5 is exact), or a second before the head.
    -- Two rows that joined in the same transaction share a place and fall back
    -- to id order; nothing but a bulk insert does that.
    v_place := CASE WHEN v_before IS NULL THEN v_target - 1
                    ELSE (v_before + v_target) * 0.5 END;
  ELSE
    -- Nobody ahead: it stays where it is.
    v_place := NULL;
  END IF;

  IF v_id IS NOT NULL THEN
    UPDATE public.waitlist w
       SET queue_place = coalesce(v_place, w.queue_place),
           bumped_at = now(),
           updated_at = now()
     WHERE w.id = v_id;
  END IF;

  RETURN CASE WHEN v_first THEN 'first' ELSE 'already' END;
END;
$$;

COMMENT ON FUNCTION public.waitlist_bump(text, text, text) IS
  'Tobi''s "Good boy" (AO-S3): moves a pending address up 10 places once and answers first | already from waitlist_bumps, the same for any address. Rate-limited per IP hash. Called by the waitlist-bump Edge Function only.';

REVOKE ALL ON FUNCTION public.waitlist_bump(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.waitlist_bump(text, text, text) TO service_role;

-- 6. Invites follow the line ---------------------------------------------------------
-- TX-4's body (20261010155652) with only the ORDER BY changed.
CREATE OR REPLACE FUNCTION public.waitlist_invite_next(p_count integer DEFAULT 20)
RETURNS TABLE (address text, outcome text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer;
BEGIN
  IF p_count IS NULL OR p_count < 1 THEN
    RAISE EXCEPTION 'waitlist_invite_next: invite at least 1' USING ERRCODE = '22023';
  END IF;
  v_limit := least(p_count, 50);
  IF p_count > 50 THEN
    RAISE NOTICE 'waitlist_invite_next: at most 50 per call, inviting 50';
  END IF;

  RETURN QUERY
  WITH picked AS (
    SELECT w.id
      FROM public.waitlist w
     WHERE w.status = 'pending'
       AND NOT EXISTS (SELECT 1 FROM public.email_suppressions s WHERE s.email = w.email)
       AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = w.email)
     ORDER BY coalesce(w.queue_place, extract(epoch FROM w.created_at)), w.id
     LIMIT v_limit
     FOR UPDATE OF w SKIP LOCKED
  )
  UPDATE public.waitlist w
     SET status = 'invited'
    FROM picked
   WHERE w.id = picked.id
  RETURNING w.email, 'invited'::text;
END;
$$;

REVOKE ALL ON FUNCTION public.waitlist_invite_next(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.waitlist_invite_next(integer) TO service_role;

COMMIT;
