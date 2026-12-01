-- ANW-18 (specs/anw-v1.md decision 26; AC26): cloud fallback.
--
-- * anw_runner_presence: one row per (D.I., device), stamped by a runner's
--   heartbeat (anw_runner_heartbeat). "Online" = seen in the last 2 minutes.
--   The cloud fallback and the Board read it. This block defines both first,
--   ahead of the desktop runner: ANW-16 (built in parallel) reuses this table
--   and this heartbeat as they are and must not redefine them; a change it
--   needs is a new migration that builds on these bodies.
-- * anw_cloud_triggers: a person's Claude Code routine trigger (URL + token,
--   the token AES-GCM encrypted by the anw-wake Edge Function with
--   MODUO_TOKEN_ENCRYPTION_SECRET, keyed per person as integration tokens are).
--   Service role only: the token never reaches a client after it's saved.
--   The daily budget and the gap between calls are the D.I.'s settings
--   (cloud_runs_per_day, cloud_min_gap_minutes; defaults 10 and 15).
-- * anw-wake (Edge Function) runs from cron every minute when an unclaimed
--   wake exists (anw__cloud_tick, Vault secret anw_wake_secret). It reads
--   anw__cloud_pending, claims with anw__cloud_claim (which re-checks gap and
--   budget under a row lock, so two ticks never both call), POSTs, and on any
--   non-2xx hands the wakes back with anw__cloud_release.
-- * Without a trigger, or over budget, the thread says so once per wake
--   (anw_wakes.offline_noted_at, anw__cloud_note_offline) and the wake waits.
-- * anw_cloud_trigger_status(di): what Settings shows (saved, host, budget use).
-- * Both client calls check the caller owns the D.I. first, then anw__guard,
--   so a stranger learns nothing about the switch. The worker's helpers are
--   anw__cloud_* (service role only); they skip and refuse workspaces with ANW
--   off. They were first applied as anw_cloud__*, dropped below.
-- Erasure: both tables cascade from delegated_identities, which cascades from
-- the person's profile.

DROP FUNCTION IF EXISTS public.anw_cloud__save(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.anw_cloud__pending();
DROP FUNCTION IF EXISTS public.anw_cloud__claim(uuid, uuid[]);
DROP FUNCTION IF EXISTS public.anw_cloud__release(uuid, uuid[]);
DROP FUNCTION IF EXISTS public.anw_cloud__note_offline(uuid[], text);
DROP FUNCTION IF EXISTS public.anw_cloud__authorize(text);
DROP FUNCTION IF EXISTS public.anw_cloud__tick();

-- ── Presence ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.anw_runner_presence (
  di_id uuid NOT NULL REFERENCES public.delegated_identities (id) ON DELETE CASCADE,
  device text NOT NULL CHECK (char_length(device) BETWEEN 1 AND 200),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (di_id, device)
);

ALTER TABLE public.anw_runner_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.anw_runner_presence FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.anw_runner_presence TO authenticated;
GRANT ALL ON TABLE public.anw_runner_presence TO service_role;
DROP POLICY IF EXISTS anw_runner_presence_select ON public.anw_runner_presence;
CREATE POLICY anw_runner_presence_select ON public.anw_runner_presence FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.delegated_identities d
                  WHERE d.id = anw_runner_presence.di_id AND d.principal_id = (SELECT auth.uid())));

-- The runner's heartbeat: only the D.I.'s own person, only an active D.I.
CREATE OR REPLACE FUNCTION public.anw_runner_heartbeat(p_di_id uuid, p_device text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_ws uuid;
BEGIN
  SELECT workspace_id INTO v_ws FROM public.delegated_identities
   WHERE id = p_di_id AND principal_id = auth.uid() AND state = 'active';
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'not your D.I.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(v_ws);
  INSERT INTO public.anw_runner_presence (di_id, device, last_seen_at)
  VALUES (p_di_id, left(p_device, 200), now())
  ON CONFLICT (di_id, device) DO UPDATE SET last_seen_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.anw_runner_heartbeat(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_runner_heartbeat(uuid, text) TO authenticated, service_role;

-- ── Triggers ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.anw_cloud_triggers (
  di_id uuid PRIMARY KEY REFERENCES public.delegated_identities (id) ON DELETE CASCADE,
  url text NOT NULL CHECK (url LIKE 'https://api.anthropic.com/%' AND char_length(url) <= 500),
  token_ciphertext text NOT NULL,
  used_today integer NOT NULL DEFAULT 0 CHECK (used_today >= 0),
  used_on date NOT NULL DEFAULT (now() AT TIME ZONE 'utc')::date,
  last_called_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.anw_cloud_triggers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.anw_cloud_triggers FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.anw_cloud_triggers TO service_role;

ALTER TABLE public.anw_wakes ADD COLUMN IF NOT EXISTS offline_noted_at timestamptz;

-- Settings' view of the trigger: never the token.
CREATE OR REPLACE FUNCTION public.anw_cloud_trigger_status(p_di_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di public.delegated_identities;
  v_t public.anw_cloud_triggers;
BEGIN
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = p_di_id AND principal_id = auth.uid();
  IF v_di.id IS NULL THEN
    RAISE EXCEPTION 'not your D.I.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(v_di.workspace_id);
  SELECT * INTO v_t FROM public.anw_cloud_triggers WHERE di_id = p_di_id;
  RETURN jsonb_build_object(
    'saved', v_t.di_id IS NOT NULL,
    'host', CASE WHEN v_t.di_id IS NULL THEN NULL ELSE substring(v_t.url FROM '^https://([^/]+)') END,
    'daily_budget', coalesce((v_di.settings ->> 'cloud_runs_per_day')::integer, 10),
    'used_today', CASE WHEN v_t.used_on = (now() AT TIME ZONE 'utc')::date THEN coalesce(v_t.used_today, 0) ELSE 0 END,
    'last_called_at', v_t.last_called_at,
    'runner_seen_at', (SELECT max(last_seen_at) FROM public.anw_runner_presence WHERE di_id = p_di_id));
END;
$$;
REVOKE ALL ON FUNCTION public.anw_cloud_trigger_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_cloud_trigger_status(uuid) TO authenticated;

-- Save or remove (p_url NULL) a trigger. The Edge Function calls this with the
-- service role after checking the caller's JWT and encrypting the token.
CREATE OR REPLACE FUNCTION public.anw__cloud_save(p_user uuid, p_di_id uuid, p_url text, p_cipher text)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.delegated_identities
                  WHERE id = p_di_id AND principal_id = p_user
                    AND public.anw__workspace_enabled(workspace_id)) THEN
    RETURN false;
  END IF;
  IF p_url IS NULL THEN
    DELETE FROM public.anw_cloud_triggers WHERE di_id = p_di_id;
    RETURN true;
  END IF;
  INSERT INTO public.anw_cloud_triggers (di_id, url, token_ciphertext)
  VALUES (p_di_id, p_url, p_cipher)
  ON CONFLICT (di_id) DO UPDATE
    SET url = EXCLUDED.url, token_ciphertext = EXCLUDED.token_ciphertext, updated_at = now();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__cloud_save(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__cloud_save(uuid, uuid, text, text) TO service_role;

-- ── The worker's reads and writes ───────────────────────────────────────────

-- Every active D.I. with due, unclaimed wakes, with what the handler decides on.
CREATE OR REPLACE FUNCTION public.anw__cloud_pending()
  RETURNS jsonb
  LANGUAGE sql
  STABLE SECURITY DEFINER
  SET search_path = 'public'
AS $$
  SELECT coalesce(jsonb_agg(row_to_json(c)::jsonb), '[]'::jsonb) FROM (
    SELECT d.id AS di_id,
           d.workspace_id,
           d.principal_id,
           coalesce(nullif(split_part(btrim(p.display_name), ' ', 1), ''), 'its person') AS person_name,
           (SELECT max(r.last_seen_at) FROM public.anw_runner_presence r WHERE r.di_id = d.id) AS last_seen_at,
           t.di_id IS NOT NULL AS has_trigger,
           t.url,
           t.token_ciphertext,
           coalesce((d.settings ->> 'cloud_runs_per_day')::integer, 10) AS daily_budget,
           coalesce((d.settings ->> 'cloud_min_gap_minutes')::integer, 15) AS min_gap_minutes,
           CASE WHEN t.used_on = (now() AT TIME ZONE 'utc')::date THEN coalesce(t.used_today, 0) ELSE 0 END AS used_today,
           t.last_called_at,
           (SELECT jsonb_agg(jsonb_build_object(
                     'id', w.id, 'thread_root_id', w.thread_root_id, 'reason', w.reason,
                     'offline_noted', w.offline_noted_at IS NOT NULL,
                     'messages', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                                     'message_id', m ->> 'message_id',
                                     'body', left(cm.body_text, 2000)) ORDER BY ord), '[]'::jsonb)
                                    FROM jsonb_array_elements(w.messages) WITH ORDINALITY AS e(m, ord)
                                    LEFT JOIN LATERAL (
                                      SELECT coalesce(nullif(x.body_text, ''), x.body) AS body_text
                                        FROM public.chat_messages x
                                       WHERE x.id = (m ->> 'message_id')::uuid) cm ON true))
                     ORDER BY w.created_at)
              FROM public.anw_wakes w
             WHERE w.di_id = d.id AND w.claimed_at IS NULL AND w.done_at IS NULL
               AND w.not_before <= now()) AS wakes
      FROM public.delegated_identities d
      JOIN public.profiles p ON p.id = d.principal_id
      LEFT JOIN public.anw_cloud_triggers t ON t.di_id = d.id
     WHERE d.state = 'active'
       AND public.anw__workspace_enabled(d.workspace_id)
       AND EXISTS (SELECT 1 FROM public.anw_wakes w
                    WHERE w.di_id = d.id AND w.claimed_at IS NULL AND w.done_at IS NULL
                      AND w.not_before <= now())
     ORDER BY t.di_id IS NULL, d.id
     LIMIT 200) c;
$$;

-- Claims the wakes for the cloud when the gap and budget still allow; counts the call.
CREATE OR REPLACE FUNCTION public.anw__cloud_claim(p_di_id uuid, p_wake_ids uuid[])
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_t public.anw_cloud_triggers;
  v_di public.delegated_identities;
  v_today date := (now() AT TIME ZONE 'utc')::date;
  v_used integer;
BEGIN
  SELECT * INTO v_t FROM public.anw_cloud_triggers WHERE di_id = p_di_id FOR UPDATE;
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = p_di_id;
  IF v_t.di_id IS NULL OR v_di.state <> 'active' OR NOT public.anw__workspace_enabled(v_di.workspace_id) THEN
    RETURN false;
  END IF;
  -- A runner that came online since the read takes the wakes itself.
  IF EXISTS (SELECT 1 FROM public.anw_runner_presence
              WHERE di_id = p_di_id AND last_seen_at > now() - interval '2 minutes') THEN
    RETURN false;
  END IF;
  v_used := CASE WHEN v_t.used_on = v_today THEN v_t.used_today ELSE 0 END;
  IF v_used >= coalesce((v_di.settings ->> 'cloud_runs_per_day')::integer, 10) THEN
    RETURN false;
  END IF;
  IF v_t.last_called_at IS NOT NULL
     AND v_t.last_called_at > now() - make_interval(mins => coalesce((v_di.settings ->> 'cloud_min_gap_minutes')::integer, 15)) THEN
    RETURN false;
  END IF;
  UPDATE public.anw_wakes
     SET claimed_by_runner = 'cloud', claimed_at = now(), updated_at = now()
   WHERE id = ANY (p_wake_ids) AND di_id = p_di_id AND claimed_at IS NULL AND done_at IS NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE public.anw_cloud_triggers
     SET used_today = v_used + 1, used_on = v_today, last_called_at = now()
   WHERE di_id = p_di_id;
  RETURN true;
END;
$$;

-- Non-2xx: the wakes go back to the runner. The call still counts toward the
-- gap and the budget, so a dead trigger is tried at most daily-budget times a day.
CREATE OR REPLACE FUNCTION public.anw__cloud_release(p_di_id uuid, p_wake_ids uuid[])
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  UPDATE public.anw_wakes
     SET claimed_by_runner = NULL, claimed_at = NULL, updated_at = now()
   WHERE id = ANY (p_wake_ids) AND di_id = p_di_id AND claimed_by_runner = 'cloud' AND done_at IS NULL;
END;
$$;

-- "D.I. <Person> is offline…": once per wake, in its thread.
CREATE OR REPLACE FUNCTION public.anw__cloud_note_offline(p_wake_ids uuid[], p_text text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_w public.anw_wakes;
BEGIN
  FOR v_w IN
    UPDATE public.anw_wakes SET offline_noted_at = now()
     WHERE id = ANY (p_wake_ids) AND offline_noted_at IS NULL AND claimed_at IS NULL AND done_at IS NULL
    RETURNING *
  LOOP
    IF v_w.thread_root_id IS NOT NULL THEN
      PERFORM public.anw__thread_line(v_w.thread_root_id, p_text);
    END IF;
  END LOOP;
END;
$$;

-- ── Cron ────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'anw_wake_secret') THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'anw_wake_secret',
      'Authorizes the cron kicks of the anw-wake Edge Function (ANW-18). Read only by anw__cloud_tick and anw__cloud_authorize.'
    );
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.anw__cloud_authorize(p_secret text)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_secret text;
BEGIN
  IF char_length(coalesce(p_secret, '')) < 32 THEN
    RETURN false;
  END IF;
  SELECT s.decrypted_secret INTO v_secret FROM vault.decrypted_secrets s WHERE s.name = 'anw_wake_secret';
  IF v_secret IS NULL THEN
    RETURN false;
  END IF;
  RETURN sha256(convert_to(p_secret, 'UTF8')) = sha256(convert_to(v_secret, 'UTF8'));
END;
$$;

-- Every minute; posts only when an unclaimed, due wake exists.
CREATE OR REPLACE FUNCTION public.anw__cloud_tick()
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_secret text;
  v_url text;
BEGIN
  -- A wake the routine accepted is its to answer; after an hour it is done
  -- (the routine has no done call yet), so it stops counting as a live claim.
  UPDATE public.anw_wakes
     SET done_at = now(), outcome = 'cloud_sent', updated_at = now()
   WHERE claimed_by_runner = 'cloud' AND done_at IS NULL AND claimed_at < now() - interval '1 hour';
  IF NOT EXISTS (SELECT 1 FROM public.anw_wakes
                  WHERE claimed_at IS NULL AND done_at IS NULL AND not_before <= now()) THEN
    RETURN NULL;
  END IF;
  SELECT s.decrypted_secret INTO v_secret FROM vault.decrypted_secrets s WHERE s.name = 'anw_wake_secret';
  -- The function's URL lives in Vault (anw_wake_url), set per project by hand:
  -- without it (the local stack) the tick does nothing.
  SELECT s.decrypted_secret INTO v_url FROM vault.decrypted_secrets s WHERE s.name = 'anw_wake_url';
  IF v_secret IS NULL OR v_url IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-anw-wake-secret', v_secret),
    timeout_milliseconds := 10000
  );
END;
$$;

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.anw__cloud_pending()',
    'public.anw__cloud_claim(uuid, uuid[])',
    'public.anw__cloud_release(uuid, uuid[])',
    'public.anw__cloud_note_offline(uuid[], text)',
    'public.anw__cloud_authorize(text)',
    'public.anw__cloud_tick()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$$;

SELECT cron.schedule('anw-cloud-wake', '* * * * *', $job$SELECT public.anw__cloud_tick()$job$);
