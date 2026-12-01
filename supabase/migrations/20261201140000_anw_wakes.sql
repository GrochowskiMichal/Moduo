-- ANW-15 (specs/anw-v1.md decision 21; AC21, AC22): mentions and wakes.
--
-- * anw_wakes: one row per (D.I., thread) waiting for its runner. Messages in
--   the same thread coalesce into the unclaimed row (`messages`, newest last).
-- * A chat AFTER INSERT trigger wakes a D.I. on an @mention of it
--   (`moduo://di/<id>`) or a typed ASK, PROPOSE, REVIEW or HANDOFF addressed to
--   it; never on INFORM, AGREE, COMMIT or its own message, and never by looking
--   at `hands_off` on either side. ANW-8's feedback insert and a person's answer
--   to the D.I.'s question (ANW-11) also wake it.
-- * Requests from others (AC22): the D.I.'s person's messages are
--   instructions; anyone else's (a D.I.'s counts as its person's) is a request
--   under the D.I.'s `requests_from_others`. Off creates no wake and posts
--   "D.I. <Person> only takes requests from <Person>" in the thread.
-- * Limits: every new wake counts toward `max_wakes_per_hour` (default 8).
--   Over it, the wake is stored with `not_before` (when the hour frees) and a
--   server line says when it will run.
-- * anw_wakes_pending (connector tool): what is waiting for the calling D.I.
-- * anw__wake_shared: an answer draws only on items both the asker and the
--   person can see. A run's key calls carry the wake (anw__run_wakes: the
--   header, else the D.I.'s claimed wakes), the per-item reads the connector
--   goes through narrow to the askers' view, and below May act the run writes
--   nothing but chat (20261201140500).
-- * Account erasure clears the person's id from every wake (no foreign keys).
-- * May act: a run's key calls carry `x-moduo-wake-id`; module_activity_log
--   (from 20261201050000's body) labels the row "D.I. <Person> · asked by
--   <asker>" and adds payload.asked_by when the wake holds a request under act.
-- Delivery (claim, runner, cloud) is ANW-16/18.

-- ── anw_wakes ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.anw_wakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  di_id uuid NOT NULL REFERENCES public.delegated_identities (id) ON DELETE CASCADE,
  reason text NOT NULL,
  thread_root_id uuid REFERENCES public.chat_messages (id) ON DELETE CASCADE,
  message_id uuid REFERENCES public.chat_messages (id) ON DELETE SET NULL,
  -- Filled by the insert trigger from message_id when not given. No foreign
  -- keys: an account deletion's own cascade can write a wake naming the D.I.
  -- being deleted (anw_channel.test.sql), and these are a record, not a link.
  asked_by uuid,
  asked_by_di uuid,
  -- Each coalesced message: {message_id, reason, asked_by, asked_by_di, policy, at}.
  messages jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(messages) = 'array'),
  not_before timestamptz NOT NULL DEFAULT now(),
  limited text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  claimed_by_runner text,
  claimed_at timestamptz,
  done_at timestamptz,
  outcome text,
  -- ANW_WAKE_REASONS (supabase/functions/_shared/contracts/vocabularies.ts).
  CONSTRAINT anw_wakes_reason_check
    CHECK (reason IN ('mention', 'request', 'feedback', 'schedule', 'summary', 'answer')),
  CONSTRAINT anw_wakes_limited_check CHECK (limited IS NULL OR limited IN ('hour')),
  CONSTRAINT anw_wakes_claim_check CHECK ((claimed_at IS NULL) = (claimed_by_runner IS NULL))
);

ALTER TABLE public.anw_wakes DROP CONSTRAINT IF EXISTS anw_wakes_asked_by_fkey;
ALTER TABLE public.anw_wakes DROP CONSTRAINT IF EXISTS anw_wakes_asked_by_di_fkey;

CREATE UNIQUE INDEX IF NOT EXISTS anw_wakes_open_thread
  ON public.anw_wakes (di_id, thread_root_id)
  WHERE claimed_at IS NULL AND done_at IS NULL AND thread_root_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS anw_wakes_di_created ON public.anw_wakes (di_id, created_at DESC);
CREATE INDEX IF NOT EXISTS anw_wakes_workspace ON public.anw_wakes (workspace_id);

ALTER TABLE public.anw_wakes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.anw_wakes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.anw_wakes TO authenticated;
GRANT ALL ON TABLE public.anw_wakes TO service_role;
-- A person reads their own D.I.'s wakes (the runner's Realtime subscription).
DROP POLICY IF EXISTS anw_wakes_select ON public.anw_wakes;
CREATE POLICY anw_wakes_select ON public.anw_wakes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.delegated_identities d
                  WHERE d.id = anw_wakes.di_id AND d.principal_id = (SELECT auth.uid())));

-- ── A server line in a thread ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw__thread_line(p_root_id uuid, p_text text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_root public.chat_messages;
  v_bypass text;
BEGIN
  SELECT * INTO v_root FROM public.chat_messages WHERE id = p_root_id;
  IF v_root.id IS NULL THEN
    RETURN;
  END IF;
  v_bypass := current_setting('share.bypass', true);
  PERFORM set_config('share.bypass', '1', true);
  INSERT INTO public.chat_messages
    (workspace_id, channel_id, parent_id, author_id, author_kind, author_label, body, format_version, created_at)
  VALUES
    (v_root.workspace_id, v_root.channel_id, v_root.id, NULL, 'api_key', 'Moduo', left(p_text, 4000), 2,
     clock_timestamp());
  UPDATE public.chat_messages
     SET reply_count = reply_count + 1, last_reply_at = clock_timestamp()
   WHERE id = v_root.id;
  PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__thread_line(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__thread_line(uuid, text) TO service_role;

-- ── Coalescing, policy and limits: every wake insert goes through here ─────

CREATE OR REPLACE FUNCTION public.anw__wake_before_insert()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di public.delegated_identities;
  v_msg public.chat_messages;
  v_asker_di public.delegated_identities;
  v_person uuid;
  v_policy text;
  v_name text;
  v_open public.anw_wakes;
  v_max integer;
  v_count integer;
  v_free timestamptz;
  v_line text;
  v_tz text;
BEGIN
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = NEW.di_id;
  IF v_di.id IS NULL OR v_di.state <> 'active' OR v_di.workspace_id <> NEW.workspace_id THEN
    RETURN NULL;
  END IF;

  -- Who asked: given, or the message's author (a D.I.'s message is its person's).
  IF NEW.asked_by IS NULL AND NEW.asked_by_di IS NULL AND NEW.message_id IS NOT NULL THEN
    SELECT * INTO v_msg FROM public.chat_messages WHERE id = NEW.message_id;
    NEW.asked_by_di := v_msg.di_id;
    NEW.asked_by := CASE WHEN v_msg.di_id IS NOT NULL
                         THEN (SELECT principal_id FROM public.delegated_identities WHERE id = v_msg.di_id)
                         ELSE v_msg.author_id END;
  END IF;
  -- A D.I. is never woken by its own message.
  IF NEW.asked_by_di IS NOT NULL AND NEW.asked_by_di = NEW.di_id THEN
    RETURN NULL;
  END IF;
  -- Its own schedule and summary (ANW-19) are its person's: instructions.
  IF NEW.reason IN ('schedule', 'summary') AND NEW.asked_by IS NULL AND NEW.asked_by_di IS NULL THEN
    NEW.asked_by := v_di.principal_id;
  END IF;
  -- An asker whose account is gone (an erasure's own cascade) is no one.
  IF NEW.asked_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.asked_by) THEN
    NEW.asked_by := NULL;
    NEW.asked_by_di := NULL;
  END IF;
  v_person := NEW.asked_by;

  IF v_person IS NOT NULL AND v_person = v_di.principal_id THEN
    v_policy := 'instruction';
  ELSIF NEW.reason IN ('feedback', 'answer', 'schedule', 'summary') THEN
    -- Replies to what the D.I. itself asked or proposed: read and answer.
    v_policy := CASE WHEN v_di.requests_from_others IN ('propose', 'act')
                     THEN v_di.requests_from_others ELSE 'answer' END;
  ELSE
    v_policy := v_di.requests_from_others;
  END IF;

  IF v_policy = 'off' THEN
    v_name := coalesce(nullif(split_part(btrim(
                (SELECT display_name FROM public.profiles WHERE id = v_di.principal_id)), ' ', 1), ''), 'its person');
    v_line := public.anw__di_name(v_di.principal_id, v_di.workspace_id) || ' only takes requests from ' || v_name;
    -- Once per thread: a busy thread doesn't repeat it.
    IF NOT EXISTS (SELECT 1 FROM public.chat_messages m
                    WHERE m.parent_id = NEW.thread_root_id AND m.author_id IS NULL
                      AND m.api_key_id IS NULL AND m.body = v_line) THEN
      PERFORM public.anw__thread_line(NEW.thread_root_id, v_line);
    END IF;
    RETURN NULL;
  END IF;

  NEW.messages := jsonb_build_array(jsonb_build_object(
    'message_id', NEW.message_id, 'reason', NEW.reason, 'asked_by', NEW.asked_by,
    'asked_by_di', NEW.asked_by_di, 'policy', v_policy, 'at', now()));

  -- Coalesce into the thread's unclaimed wake.
  IF NEW.thread_root_id IS NOT NULL THEN
    SELECT * INTO v_open FROM public.anw_wakes
     WHERE di_id = NEW.di_id AND thread_root_id = NEW.thread_root_id
       AND claimed_at IS NULL AND done_at IS NULL
     FOR UPDATE;
    IF v_open.id IS NOT NULL THEN
      UPDATE public.anw_wakes
         SET messages = messages || NEW.messages,
             message_id = coalesce(NEW.message_id, message_id),
             updated_at = now()
       WHERE id = v_open.id;
      RETURN NULL;
    END IF;
  END IF;

  -- Every wake counts toward the D.I.'s hourly limit; past it, it waits.
  v_max := coalesce((v_di.settings ->> 'max_wakes_per_hour')::integer, 8);
  SELECT count(*), min(created_at) + interval '1 hour'
    INTO v_count, v_free
    FROM (SELECT created_at FROM public.anw_wakes
           WHERE di_id = NEW.di_id AND created_at > now() - interval '1 hour'
           ORDER BY created_at DESC LIMIT v_max) w;
  IF v_count >= v_max THEN
    NEW.not_before := greatest(v_free, now());
    NEW.limited := 'hour';
    -- In its person's time zone when they set one (Time & region), else UTC.
    v_tz := (SELECT p.time_zone FROM public.user_preferences p WHERE p.user_id = v_di.principal_id);
    IF v_tz IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = v_tz) THEN
      v_tz := NULL;
    END IF;
    PERFORM public.anw__thread_line(NEW.thread_root_id,
      public.anw__di_name(v_di.principal_id, v_di.workspace_id)
      || ' reached its hourly limit; it will pick this up at '
      || to_char(NEW.not_before AT TIME ZONE coalesce(v_tz, 'UTC'), 'HH24:MI')
      || CASE WHEN v_tz IS NULL THEN ' UTC' ELSE '' END);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__wake_before_insert() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__wake_before_insert() TO service_role;
DROP TRIGGER IF EXISTS anw_wake_before_insert ON public.anw_wakes;
CREATE TRIGGER anw_wake_before_insert BEFORE INSERT ON public.anw_wakes
  FOR EACH ROW EXECUTE FUNCTION public.anw__wake_before_insert();

-- ── The chat trigger: mentions and addressed typed requests ─────────────────

CREATE OR REPLACE FUNCTION public.anw__message_wakes()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di uuid;
  v_reason text;
  v_root uuid;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR NOT public.anw__workspace_enabled(NEW.workspace_id) THEN
    RETURN NULL;
  END IF;
  v_root := coalesce(NEW.parent_id, NEW.id);
  FOR v_di, v_reason IN
    SELECT t.di, min(t.reason) FROM (
      -- An @mention of a D.I. of this workspace.
      SELECT d.id AS di, 'mention' AS reason
        -- chat's own reference reader: never inside code, only well-formed ids.
        FROM (SELECT DISTINCT b.ref_id AS id FROM public.chat__body_refs(NEW.body) b
               WHERE b.ref_type = 'di') m
        JOIN public.delegated_identities d ON d.id = m.id AND d.workspace_id = NEW.workspace_id
      UNION ALL
      -- A typed ASK, PROPOSE, REVIEW or HANDOFF addressed to it.
      SELECT NEW.addressed_di, 'request'
       WHERE NEW.addressed_di IS NOT NULL AND NEW.di_act IN ('ask', 'propose', 'review', 'handoff')
    ) t
    WHERE t.di IS DISTINCT FROM NEW.di_id
    GROUP BY t.di
  LOOP
    -- Only where the D.I.'s person can read: a mention in a conversation
    -- they're not in wakes nothing and says nothing there.
    CONTINUE WHEN NOT coalesce(public.chat__can_read_channel_as(NEW.channel_id,
      (SELECT d.principal_id FROM public.delegated_identities d WHERE d.id = v_di)), false);
    BEGIN
      INSERT INTO public.anw_wakes (workspace_id, di_id, reason, thread_root_id, message_id)
      VALUES (NEW.workspace_id, v_di, v_reason, v_root, NEW.id);
    EXCEPTION WHEN unique_violation THEN
      -- A concurrent insert opened the thread's wake: coalesce into it.
      INSERT INTO public.anw_wakes (workspace_id, di_id, reason, thread_root_id, message_id)
      VALUES (NEW.workspace_id, v_di, v_reason, v_root, NEW.id);
    END;
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__message_wakes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__message_wakes() TO service_role;
DROP TRIGGER IF EXISTS anw_message_wakes ON public.chat_messages;
CREATE TRIGGER anw_message_wakes AFTER INSERT ON public.chat_messages
  FOR EACH ROW
  WHEN (NEW.kind = 'message' AND (NEW.addressed_di IS NOT NULL OR strpos(NEW.body, 'moduo://di/') > 0))
  EXECUTE FUNCTION public.anw__message_wakes();

-- ── A person's answer to the D.I.'s question wakes it ──────────────────────

CREATE OR REPLACE FUNCTION public.anw__question_answer_wake()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  INSERT INTO public.anw_wakes (workspace_id, di_id, reason, thread_root_id, message_id, asked_by)
  VALUES (NEW.workspace_id, NEW.di_id, 'answer', NEW.message_id, NEW.message_id, NEW.answered_by);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__question_answer_wake() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__question_answer_wake() TO service_role;
DROP TRIGGER IF EXISTS anw_question_answer_wake ON public.anw_questions;
CREATE TRIGGER anw_question_answer_wake AFTER UPDATE OF state ON public.anw_questions
  FOR EACH ROW
  WHEN (OLD.state = 'open' AND NEW.state = 'answered' AND NEW.answered_by IS NOT NULL)
  EXECUTE FUNCTION public.anw__question_answer_wake();

-- ── Shared items only ───────────────────────────────────────────────────────

-- Whether one person may view one item, by the canonical per-item check
-- (can_access) for the types it knows; mail and calendar accounts are their
-- owner's alone, chat is read through the chat tools only, and a type with no
-- per-item rule follows the person's module permission (perm_can_view_entity's
-- rule, for this person).
CREATE OR REPLACE FUNCTION public.anw__person_sees(p_workspace_id uuid, p_user uuid, p_type text, p_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  IF p_user IS NULL OR p_id IS NULL OR p_type IS NULL THEN
    RETURN false;
  END IF;
  IF p_type IN ('note', 'task', 'bucket', 'contact', 'company', 'event', 'calendar') THEN
    RETURN coalesce(public.can_access(p_type, p_id, 'view', p_user), false);
  ELSIF p_type = 'task_project' THEN
    RETURN coalesce(public.can_access('task', p_id, 'view', p_user), false);
  ELSIF p_type = 'email_thread' THEN
    RETURN EXISTS (SELECT 1 FROM public.email_refs r WHERE r.id = p_id AND r.owner_id = p_user);
  ELSIF p_type = 'email_account' THEN
    RETURN EXISTS (SELECT 1 FROM public.email_accounts a WHERE a.id = p_id AND a.owner_id = p_user);
  ELSIF p_type = 'calendar_account' THEN
    RETURN EXISTS (SELECT 1 FROM public.calendar_accounts a WHERE a.id = p_id AND a.owner_id = p_user);
  ELSIF p_type IN ('chat_channel', 'chat_message', 'api_key') THEN
    RETURN false;
  END IF;
  RETURN public.perm_entity_module(p_type) IS NULL
      OR coalesce(public.perm_user_has(p_workspace_id, p_user, public.perm_entity_module(p_type) || '.view'), false);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__person_sees(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__person_sees(uuid, uuid, text, uuid) TO service_role;

-- The people who asked in this wake other than its D.I.'s person (a D.I.'s
-- message counts as its person's); an asker erased since is no one.
CREATE OR REPLACE FUNCTION public.anw__wake_askers(p_wake_id uuid)
  RETURNS uuid[]
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  RETURN coalesce((
    SELECT array_agg(DISTINCT (e ->> 'asked_by')::uuid)
      FROM public.anw_wakes w
      JOIN public.delegated_identities d ON d.id = w.di_id
     CROSS JOIN LATERAL jsonb_array_elements(w.messages) e
     WHERE w.id = p_wake_id
       AND coalesce(e ->> 'policy', '') <> 'instruction'
       AND coalesce(e ->> 'asked_by', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       AND (e ->> 'asked_by')::uuid <> d.principal_id), '{}'::uuid[]);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__wake_askers(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__wake_askers(uuid) TO service_role;

-- Whether every one of those askers may view the item (true when there is none).
CREATE OR REPLACE FUNCTION public.anw__wake_askers_see(p_wake_id uuid, p_type text, p_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_ws uuid;
BEGIN
  SELECT w.workspace_id INTO v_ws FROM public.anw_wakes w WHERE w.id = p_wake_id;
  RETURN public.anw__askers_see(v_ws, public.anw__wake_askers(p_wake_id), p_type, p_id);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__wake_askers_see(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__wake_askers_see(uuid, text, uuid) TO service_role;

-- Whether an answer for this wake may draw on the item: its person and every
-- other asker in it must see it. Service-role only.
CREATE OR REPLACE FUNCTION public.anw__wake_shared(p_wake_id uuid, p_type text, p_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_ws uuid;
  v_person uuid;
BEGIN
  SELECT w.workspace_id, d.principal_id INTO v_ws, v_person
    FROM public.anw_wakes w
    JOIN public.delegated_identities d ON d.id = w.di_id
   WHERE w.id = p_wake_id;
  IF v_person IS NULL THEN
    RETURN false;
  END IF;
  RETURN public.anw__person_sees(v_ws, v_person, p_type, p_id)
     AND public.anw__wake_askers_see(p_wake_id, p_type, p_id);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__wake_shared(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__wake_shared(uuid, text, uuid) TO service_role;

-- The wakes a D.I.'s key call is working on: the one its run names (header
-- x-moduo-wake-id, sent by the connector for a D.I. key) when it is this D.I.'s;
-- otherwise every wake of this D.I. that a runner has claimed and not finished
-- (ANW-16 and ANW-18 claim), so a run that names none is narrowed anyway.
-- Empty for a signed-in person and for any key not bound to a D.I.
CREATE OR REPLACE FUNCTION public.anw__run_wakes()
  RETURNS uuid[]
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_raw text;
  v_di uuid;
  v_wake uuid;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    RETURN '{}'::uuid[];
  END IF;
  v_di := public.perm_di_id();
  IF v_di IS NULL THEN
    RETURN '{}'::uuid[];
  END IF;
  v_raw := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb ->> 'x-moduo-wake-id';
  IF v_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    -- The named wake only while it is unfinished; it adds to the claimed
    -- wakes, never replaces them, so a header can't drop another wake's askers.
    SELECT w.id INTO v_wake FROM public.anw_wakes w
     WHERE w.id = v_raw::uuid AND w.di_id = v_di AND w.done_at IS NULL;
  END IF;
  RETURN coalesce((SELECT array_agg(DISTINCT w.id) FROM public.anw_wakes w
                    WHERE w.di_id = v_di AND w.done_at IS NULL
                      AND (w.claimed_at IS NOT NULL OR w.id = v_wake)), '{}'::uuid[]);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__run_wakes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__run_wakes() TO service_role;

-- Everyone other than the D.I.'s person who asked in the run's wakes. The
-- per-item reads the connector goes through (perm_can_see_entity,
-- share_visible_ids, notes__visible_ids, calendar_events_visible, chat's
-- key reads: 20261201140500) answer only for items each of them sees too.
CREATE OR REPLACE FUNCTION public.anw__run_askers()
  RETURNS uuid[]
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  RETURN coalesce((SELECT array_agg(DISTINCT a)
                     FROM unnest(public.anw__run_wakes()) AS w(id)
                    CROSS JOIN LATERAL unnest(public.anw__wake_askers(w.id)) AS a), '{}'::uuid[]);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__run_askers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__run_askers() TO service_role;

-- The weakest Requests-from-others rule among the run's messages from others
-- (answer < propose < act), NULL when there are none. Below act, the run's
-- key writes nothing but chat (module_api_key_scope, 20261201140500).
CREATE OR REPLACE FUNCTION public.anw__run_policy()
  RETURNS text
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  RETURN (SELECT e ->> 'policy'
            FROM unnest(public.anw__run_wakes()) AS r(id)
            JOIN public.anw_wakes w ON w.id = r.id
           CROSS JOIN LATERAL jsonb_array_elements(w.messages) e
           WHERE e ->> 'policy' IN ('answer', 'propose', 'act')
           ORDER BY CASE e ->> 'policy' WHEN 'answer' THEN 0 WHEN 'propose' THEN 1 ELSE 2 END
           LIMIT 1);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__run_policy() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__run_policy() TO service_role;

-- Whether every one of p_askers may view the item (true when there is none).
CREATE OR REPLACE FUNCTION public.anw__askers_see(p_workspace_id uuid, p_askers uuid[], p_type text, p_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  RETURN NOT EXISTS (
    SELECT 1 FROM unnest(coalesce(p_askers, '{}'::uuid[])) AS a(asker)
     WHERE NOT public.anw__person_sees(p_workspace_id, a.asker, p_type, p_id));
END;
$$;
REVOKE ALL ON FUNCTION public.anw__askers_see(uuid, uuid[], text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__askers_see(uuid, uuid[], text, uuid) TO service_role;

-- ── anw_wakes_pending: what waits for the calling D.I. ─────────────────────

CREATE OR REPLACE FUNCTION public.anw_wakes_pending(p_workspace_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di uuid;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  v_di := public.perm_di_id();
  IF v_di IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.delegated_identities d WHERE d.id = v_di AND d.workspace_id = p_workspace_id) THEN
    RAISE EXCEPTION 'Only a D.I.''s key reads its wakes.' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', w.id, 'reason', w.reason, 'thread_root_id', w.thread_root_id,
             'message_id', w.message_id, 'messages', w.messages,
             'not_before', w.not_before, 'limited', w.limited, 'created_at', w.created_at)
           ORDER BY w.created_at)
      FROM public.anw_wakes w
     WHERE w.di_id = v_di AND w.workspace_id = p_workspace_id
       AND w.claimed_at IS NULL AND w.done_at IS NULL), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_wakes_pending(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_wakes_pending(uuid) TO service_role;

-- ── May act: "D.I. <Person> · asked by <asker>" ─────────────────────────────

-- The run's wake (header x-moduo-wake-id) when it belongs to the key's D.I.
-- and holds a request from someone else under May act: the asker's label.
CREATE OR REPLACE FUNCTION public.anw__wake_asked_by(p_di_id uuid)
  RETURNS TABLE(o_asked_by uuid, o_asked_by_di uuid, o_label text)
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_wake uuid;
  e jsonb;
BEGIN
  BEGIN
    v_wake := nullif(coalesce(current_setting('request.headers', true), '{}')::jsonb ->> 'x-moduo-wake-id', '')::uuid;
  EXCEPTION WHEN OTHERS THEN
    RETURN;
  END;
  IF v_wake IS NULL THEN
    RETURN;
  END IF;
  SELECT m INTO e
    FROM public.anw_wakes w, jsonb_array_elements(w.messages) m
   WHERE w.id = v_wake AND w.di_id = p_di_id AND m ->> 'policy' = 'act'
   ORDER BY (m ->> 'at') DESC
   LIMIT 1;
  IF e IS NULL THEN
    RETURN;
  END IF;
  o_asked_by := nullif(e ->> 'asked_by', '')::uuid;
  o_asked_by_di := nullif(e ->> 'asked_by_di', '')::uuid;
  o_label := CASE
    WHEN o_asked_by_di IS NOT NULL THEN
      (SELECT public.anw__di_name(d.principal_id, d.workspace_id) FROM public.delegated_identities d WHERE d.id = o_asked_by_di)
    ELSE (SELECT nullif(btrim(p.display_name), '') FROM public.profiles p WHERE p.id = o_asked_by) END;
  o_label := coalesce(o_label, 'someone');
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__wake_asked_by(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__wake_asked_by(uuid) TO service_role;

-- 20261201050000's body; the D.I. branch adds the asker under May act.
CREATE OR REPLACE FUNCTION public.module_activity_log(
  p_workspace_id uuid, p_module text, p_entity_type text, p_entity_id uuid, p_op text, p_payload jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key uuid;
  v_label text;
  v_person text;
  v_di record;
  v_ask record;
  v_prop_id uuid;
  v_prop_di uuid;
  v_prop_label text;
  v_prop_person uuid;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    -- ANW-8: a person applying a D.I.'s proposal (anw__apply marks it).
    IF coalesce(current_setting('anw.proposal_id', true), '') ~ '^[0-9a-f-]{36}$' THEN
      SELECT pr.id, pr.di_id, public.anw__di_name(d.principal_id, d.workspace_id), d.principal_id
        INTO v_prop_id, v_prop_di, v_prop_label, v_prop_person
        FROM public.anw_proposals pr
        JOIN public.delegated_identities d ON d.id = pr.di_id
       WHERE pr.id = current_setting('anw.proposal_id', true)::uuid
         AND pr.workspace_id = p_workspace_id AND pr.state = 'pending';
    END IF;
    INSERT INTO public.module_activity
      (workspace_id, module, entity_type, entity_id, op,
       actor_type, actor_id, actor_label, payload)
    VALUES (
      p_workspace_id, p_module, p_entity_type, p_entity_id, p_op,
      'user', auth.uid(),
      (SELECT p.display_name FROM public.profiles p WHERE p.id = auth.uid()),
      coalesce(p_payload, '{}'::jsonb)
        || CASE WHEN v_prop_id IS NOT NULL
                THEN jsonb_build_object('proposal_id', v_prop_id, 'proposed_by_di', v_prop_di,
                                        'proposed_by_label', v_prop_label, 'di_person_id', v_prop_person)
                ELSE '{}'::jsonb END
    );
    RETURN;
  END IF;
  v_key := public.module_api_key_id();
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'No actor context for activity attribution.';
  END IF;
  -- ANW-3: a key bound to a D.I. writes as "D.I. <first name>".
  SELECT * INTO v_di FROM public.anw__di_actor();
  -- Only a D.I. of this workspace is named; a key bound elsewhere falls through and, as a key
  -- of another workspace, is named nowhere either.
  IF v_di.o_di_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.delegated_identities d
        WHERE d.id = v_di.o_di_id AND d.workspace_id = p_workspace_id) THEN
    -- ANW-15: a run for someone else's request under May act names the asker.
    SELECT * INTO v_ask FROM public.anw__wake_asked_by(v_di.o_di_id);
    INSERT INTO public.module_activity
      (workspace_id, module, entity_type, entity_id, op,
       actor_type, actor_id, actor_label, payload)
    VALUES (
      p_workspace_id, p_module, p_entity_type, p_entity_id, p_op,
      'di', v_di.o_di_id,
      v_di.o_label || CASE WHEN v_ask.o_label IS NOT NULL THEN ' · asked by ' || v_ask.o_label ELSE '' END,
      -- The person it acts for: the trail colours the D.I.'s avatar by them.
      coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('di_person_id', v_di.o_principal_id)
        || CASE WHEN v_ask.o_label IS NOT NULL
                THEN jsonb_build_object('asked_by', jsonb_build_object(
                       'person_id', v_ask.o_asked_by, 'di_id', v_ask.o_asked_by_di, 'label', v_ask.o_label))
                ELSE '{}'::jsonb END
    );
    RETURN;
  END IF;
  -- TV-D16 (REPLAN 51, 52): the trail says whom the agent works for and
  -- through which key, "Alex · via Claude Desktop". A key whose person has no
  -- name keeps the key's name alone; a key of another workspace is never named.
  SELECT k.name, nullif(btrim(p.display_name), '')
    INTO v_label, v_person
  FROM public.workspace_api_keys k
  LEFT JOIN public.profiles p ON p.id = k.created_by
  WHERE k.id = v_key AND k.workspace_id = p_workspace_id;
  IF v_person IS NOT NULL THEN
    v_label := v_person || ' · via ' || coalesce(nullif(btrim(v_label), ''), 'an API key');
  END IF;
  INSERT INTO public.module_activity
    (workspace_id, module, entity_type, entity_id, op,
     actor_type, actor_id, actor_label, payload)
  VALUES (
    p_workspace_id, p_module, p_entity_type, p_entity_id, p_op,
    'api_key', v_key, v_label, coalesce(p_payload, '{}'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.module_activity_log(uuid, text, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.module_activity_log(uuid, text, text, uuid, text, jsonb) TO service_role;

-- ── Account erasure: a wake keeps no asker who is gone ─────────────────────
-- asked_by and asked_by_di have no foreign keys (see the table), so when a
-- profile goes (delete-account removes the auth user last, and the profile
-- with it) its id is cleared from every wake, in the row and in each message.
CREATE OR REPLACE FUNCTION public.anw__wakes_forget_person()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  UPDATE public.anw_wakes w
     SET asked_by = CASE WHEN w.asked_by = OLD.id THEN NULL ELSE w.asked_by END,
         asked_by_di = CASE WHEN w.asked_by = OLD.id THEN NULL ELSE w.asked_by_di END,
         messages = (SELECT coalesce(jsonb_agg(CASE WHEN x.e ->> 'asked_by' = OLD.id::text
                                                    THEN x.e || '{"asked_by": null, "asked_by_di": null}'::jsonb
                                                    ELSE x.e END ORDER BY x.o), '[]'::jsonb)
                       FROM jsonb_array_elements(w.messages) WITH ORDINALITY AS x(e, o))
   WHERE w.asked_by = OLD.id
      OR w.messages @> jsonb_build_array(jsonb_build_object('asked_by', OLD.id));
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__wakes_forget_person() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__wakes_forget_person() TO service_role;
DROP TRIGGER IF EXISTS anw_wakes_forget_person ON public.profiles;
CREATE TRIGGER anw_wakes_forget_person AFTER DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.anw__wakes_forget_person();
