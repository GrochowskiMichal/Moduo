-- ANW-11 (specs/anw-v1.md decisions 12–14; AC16, AC17): a D.I.'s questions.
--
-- * chat_messages.anw_ref_type/anw_ref_id, their CHECK and anw__ref_guard are
--   ANW-8's (20261201050000): this file widens the CHECK (ANW_REF_TYPES) to
--   'question' and refuses to run without them.
-- * anw_questions: what a D.I. asked whom, with or without an item, with 2–4
--   numbered options, a default and a due time; state ANW_QUESTION_STATES.
-- * anw_op_ask (API key of a D.I.): posts the question in the D.I. channel,
--   authored by the D.I., @mentioning the asked person (chat's mention notice).
--   When not every member can see the item, the message says only who was
--   asked about an item (as ANW-8's proposals do); the anw_questions row, read
--   only by those who see the item, carries the text and the card reads it.
-- * anw__question_reply (chat_messages AFTER INSERT): the asked person's first
--   reply answers; a number 1–4 or an option's label picks that option,
--   anything else is a free-text answer. Replies by D.I.s and anyone else are
--   ordinary thread messages.
-- * anw__questions_due (cron every 5 minutes): an open question past its due
--   time takes its default, or expires. It locks the message, then the
--   question (a reply's order), skipping locked ones.
-- * anw_question(ws, id): the D.I. reads its question and the answer.
-- ANW-8's anw__reply_decide (proposals) runs beside this trigger, not in it.
-- Additive and re-runnable.

SET LOCAL lock_timeout = '5s';

-- ANW-8's message mark must be there: this file builds on it.
DO $guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.chat_messages'::regclass
                  AND attname = 'anw_ref_type' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.chat_messages'::regclass
                     AND attname = 'anw_ref_id' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_anw_ref_check'
                     AND conrelid = 'public.chat_messages'::regclass)
     OR to_regprocedure('public.anw__ref_guard()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'anw_ref_guard'
                     AND tgrelid = 'public.chat_messages'::regclass)
     OR to_regprocedure('public.anw__guard(uuid)') IS NULL THEN
    RAISE EXCEPTION 'ANW-8 (20261201050000_anw_proposals.sql) is not applied; apply it first.';
  END IF;
END;
$guard$;

-- ── chat_messages: questions join the ANW mark ─────────────────────────────

DO $do$
BEGIN
  -- ANW-8's CHECK allows proposals only: widen it (once).
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_anw_ref_check'
              AND conrelid = 'public.chat_messages'::regclass
              AND pg_get_constraintdef(oid) NOT LIKE '%question%') THEN
    ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_anw_ref_check;
    -- ANW_REF_TYPES (supabase/functions/_shared/contracts/vocabularies.ts).
    ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_anw_ref_check CHECK (
      (anw_ref_type IS NULL) = (anw_ref_id IS NULL)
      AND (anw_ref_type IS NULL OR anw_ref_type IN ('proposal', 'question'))
    ) NOT VALID;
    ALTER TABLE public.chat_messages VALIDATE CONSTRAINT chat_messages_anw_ref_check;
  END IF;
END $do$;

-- ── anw_questions ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.anw_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  di_id uuid NOT NULL REFERENCES public.delegated_identities (id) ON DELETE CASCADE,
  -- The D.I.'s person, who is accountable for the question.
  asked_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  addressed_to uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  entity_type text,
  entity_id uuid,
  question text NOT NULL,
  options jsonb,
  -- 1-based index into options.
  default_option smallint,
  due_at timestamptz,
  state text NOT NULL DEFAULT 'open',
  answer text,
  -- 1-based; NULL for a free-text answer.
  answer_option smallint,
  answered_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  answered_at timestamptz,
  message_id uuid REFERENCES public.chat_messages (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT anw_questions_state_check
    -- ANW_QUESTION_STATES (supabase/functions/_shared/contracts/vocabularies.ts).
    CHECK (state IN ('open', 'answered', 'defaulted', 'expired', 'cancelled')),
  CONSTRAINT anw_questions_entity_check
    CHECK ((entity_type IS NULL) = (entity_id IS NULL)
           AND (entity_type IS NULL OR entity_type IN ('task', 'event', 'note', 'bucket'))),
  CONSTRAINT anw_questions_text_check
    CHECK (length(btrim(question)) BETWEEN 1 AND 2000),
  CONSTRAINT anw_questions_options_check
    CHECK (options IS NULL OR (jsonb_typeof(options) = 'array'
                               AND jsonb_array_length(options) BETWEEN 2 AND 4)),
  CONSTRAINT anw_questions_default_check
    CHECK (default_option IS NULL OR (options IS NOT NULL
           AND default_option BETWEEN 1 AND jsonb_array_length(options))),
  CONSTRAINT anw_questions_answer_check
    CHECK ((state <> 'open' OR (answered_at IS NULL AND answer IS NULL AND answer_option IS NULL))
           AND (state <> 'answered' OR (answered_by IS NOT NULL AND answered_at IS NOT NULL))
           AND (state <> 'defaulted' OR (answer_option IS NOT NULL AND answered_at IS NOT NULL)))
);
CREATE INDEX IF NOT EXISTS anw_questions_due
  ON public.anw_questions (due_at) WHERE state = 'open' AND due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS anw_questions_di ON public.anw_questions (di_id, created_at DESC);
CREATE INDEX IF NOT EXISTS anw_questions_addressed
  ON public.anw_questions (addressed_to) WHERE state = 'open';
CREATE INDEX IF NOT EXISTS anw_questions_message ON public.anw_questions (message_id);

ALTER TABLE public.anw_questions ENABLE ROW LEVEL SECURITY;
-- Members read a question as they read its message: the D.I. channel is every
-- member's; a question about an item only for those who can see the item.
DROP POLICY IF EXISTS anw_questions_select ON public.anw_questions;
CREATE POLICY anw_questions_select ON public.anw_questions
  FOR SELECT TO authenticated
  USING (
    -- A member's read, while ANW is on (false for anyone else).
    public.anw_workspace_enabled(workspace_id)
    AND (entity_id IS NULL OR public.perm_can_see_entity(workspace_id, entity_type, entity_id))
  );
-- Writes go only through the definer ops and triggers below.
REVOKE ALL ON public.anw_questions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.anw_questions TO authenticated;
GRANT ALL ON public.anw_questions TO service_role;

-- ── Shapes ──────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw__question_json(p_q public.anw_questions)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', p_q.id,
    'workspace_id', p_q.workspace_id,
    'di_id', p_q.di_id,
    'asked_by', p_q.asked_by,
    'addressed_to', p_q.addressed_to,
    'entity_type', p_q.entity_type,
    'entity_id', p_q.entity_id,
    'question', p_q.question,
    'options', p_q.options,
    'default_option', p_q.default_option,
    'due_at', p_q.due_at,
    'state', p_q.state,
    'answer', p_q.answer,
    'answer_option', p_q.answer_option,
    'answered_by', p_q.answered_by,
    'answered_at', p_q.answered_at,
    'message_id', p_q.message_id,
    'created_at', p_q.created_at)
$$;
REVOKE ALL ON FUNCTION public.anw__question_json(public.anw_questions) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__question_json(public.anw_questions) TO service_role;

-- The question's message changed state: bump its row so chat's sync and
-- Realtime bring the card's new state to every reader (zz_stamp_updated_at).
CREATE OR REPLACE FUNCTION public.anw__question_touch(p_message_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_bypass text;
BEGIN
  IF p_message_id IS NULL THEN
    RETURN;
  END IF;
  v_bypass := current_setting('share.bypass', true);
  PERFORM set_config('share.bypass', '1', true);
  UPDATE public.chat_messages SET updated_at = clock_timestamp() WHERE id = p_message_id;
  PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__question_touch(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__question_touch(uuid) TO service_role;

-- ── anw_op_ask ──────────────────────────────────────────────────────────────

DROP FUNCTION IF EXISTS public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid);
CREATE FUNCTION public.anw_op_ask(
  p_workspace_id uuid,
  p_question text,
  p_addressed_to uuid DEFAULT NULL,
  p_options jsonb DEFAULT NULL,
  p_default_option integer DEFAULT NULL,
  p_due_at timestamptz DEFAULT NULL,
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_key uuid := public.module_api_key_id();
  v_di public.delegated_identities;
  v_actor record;
  v_label text;
  v_channel public.chat_channels;
  v_to uuid;
  v_text text := btrim(coalesce(p_question, ''));
  v_options jsonb;
  v_opt text;
  v_body text;
  v_stored text;
  v_people uuid[];
  v_teams uuid[];
  v_everyone boolean;
  v_q public.anw_questions;
  v_msg public.chat_messages;
  v_hidden boolean := false;
  i integer;
BEGIN
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'Only a D.I. asks questions.' USING ERRCODE = '42501';
  END IF;
  -- The key's own workspace first, then the switch (a key's binding is
  -- dormant while ANW is off, so the D.I. checks come after it).
  IF NOT EXISTS (SELECT 1 FROM public.workspace_api_keys k
                  WHERE k.id = v_key AND k.workspace_id = p_workspace_id) THEN
    RAISE EXCEPTION 'This API key belongs to another workspace.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(p_workspace_id);
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = public.perm_di_id();
  IF v_di.id IS NULL OR v_di.state <> 'active' THEN
    RAISE EXCEPTION 'Only a D.I. asks questions.' USING ERRCODE = '42501';
  END IF;
  IF v_di.workspace_id IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'This API key belongs to another workspace.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_channel FROM public.chat_channels
   WHERE workspace_id = p_workspace_id AND anw_room AND deleted_at IS NULL;
  IF v_channel.id IS NULL THEN
    RAISE EXCEPTION 'This workspace has no D.I. channel.' USING ERRCODE = 'P0002';
  END IF;
  -- The D.I. posts in its channel whatever its Chat mandate (as chat_op_agent_post).
  PERFORM set_config('anw.room_post', v_di.id::text, true);
  v_actor := public.chat__key_actor('edit');
  IF v_actor.workspace_id IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'This API key belongs to another workspace.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.chat_has_cap(p_workspace_id, v_actor.creator, 'post') THEN
    RAISE EXCEPTION 'Your role can''t post in chat.' USING ERRCODE = '42501';
  END IF;

  -- Whom: its person by default, or any member who reads the D.I. channel.
  v_to := coalesce(p_addressed_to, v_di.principal_id);
  IF NOT public.chat_is_workspace_member(p_workspace_id, v_to)
     OR NOT public.chat__can_read_channel_as(v_channel.id, v_to) THEN
    RAISE EXCEPTION 'Ask a member of this workspace.' USING ERRCODE = '22023';
  END IF;

  IF v_text = '' THEN
    RAISE EXCEPTION 'Write the question.' USING ERRCODE = '22023';
  END IF;
  IF length(v_text) > 2000 THEN
    RAISE EXCEPTION 'A question is at most 2000 characters.' USING ERRCODE = '22023';
  END IF;

  -- Options: none, or 2–4 distinct non-empty labels.
  IF p_options IS NOT NULL AND jsonb_typeof(p_options) <> 'null' THEN
    IF jsonb_typeof(p_options) <> 'array' OR jsonb_array_length(p_options) NOT BETWEEN 2 AND 4 THEN
      RAISE EXCEPTION 'Give 2 to 4 options, or none.' USING ERRCODE = '22023';
    END IF;
    v_options := '[]'::jsonb;
    FOR i IN 0 .. jsonb_array_length(p_options) - 1 LOOP
      IF jsonb_typeof(p_options -> i) <> 'string' THEN
        RAISE EXCEPTION 'Each option is a short text.' USING ERRCODE = '22023';
      END IF;
      v_opt := btrim(p_options ->> i);
      IF v_opt = '' OR length(v_opt) > 200 THEN
        RAISE EXCEPTION 'Each option is a short text (1–200 characters).' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_options) e WHERE lower(e) = lower(v_opt)) THEN
        RAISE EXCEPTION 'Options must differ.' USING ERRCODE = '22023';
      END IF;
      v_options := v_options || to_jsonb(v_opt);
    END LOOP;
  END IF;
  IF p_default_option IS NOT NULL
     AND (v_options IS NULL OR p_default_option NOT BETWEEN 1 AND jsonb_array_length(v_options)) THEN
    RAISE EXCEPTION 'The default is the number of one of the options.' USING ERRCODE = '22023';
  END IF;
  IF p_due_at IS NOT NULL AND p_due_at <= now() THEN
    RAISE EXCEPTION 'The due time is in the past.' USING ERRCODE = '22023';
  END IF;

  -- About an item, or not; never one its person can't see (one answer for
  -- missing and hidden).
  IF (p_entity_type IS NULL) <> (p_entity_id IS NULL) THEN
    RAISE EXCEPTION 'A question about an item gives the item''s type and id.' USING ERRCODE = '22023';
  END IF;
  IF p_entity_type IS NOT NULL AND p_entity_type NOT IN ('task', 'event', 'note', 'bucket') THEN
    RAISE EXCEPTION 'A question is about a task, event, note or project.' USING ERRCODE = '22023';
  END IF;
  IF p_entity_id IS NOT NULL
     AND NOT public.perm_can_see_entity(p_workspace_id, p_entity_type, p_entity_id) THEN
    RAISE EXCEPTION 'That item isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  IF p_entity_id IS NOT NULL AND NOT public.can_access(p_entity_type, p_entity_id, 'view', v_to) THEN
    RAISE EXCEPTION 'They can''t see that item; ask about it someone who can.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.anw_questions
    (workspace_id, di_id, asked_by, addressed_to, entity_type, entity_id, question, options,
     default_option, due_at)
  VALUES
    (p_workspace_id, v_di.id, v_di.principal_id, v_to, p_entity_type, p_entity_id, v_text, v_options,
     p_default_option, p_due_at)
  RETURNING * INTO v_q;

  -- Someone in the D.I. channel who can't see the item gets no detail of it
  -- (decision 14, as ANW-8's proposals): the message says only who was asked
  -- about an item; those who see it read the question row (the card).
  IF p_entity_id IS NOT NULL THEN
    v_hidden := EXISTS (
      SELECT 1 FROM (SELECT wm.user_id FROM public.workspace_members wm WHERE wm.workspace_id = p_workspace_id
                     UNION SELECT w.owner_id FROM public.workspaces w WHERE w.id = p_workspace_id) u
       WHERE u.user_id IS NOT NULL
         AND NOT coalesce(public.can_access(p_entity_type, p_entity_id, 'view', u.user_id), false));
  END IF;

  -- The message: @asked person, the question, its numbered options (v1 markup,
  -- stored as v2, as chat_op_agent_post writes). The card renders the rest.
  IF v_hidden THEN
    v_body := format('%s asked <@%s> about an item not everyone here can see; open it to read the question.',
                     public.anw__di_name(v_di.principal_id, v_di.workspace_id), v_to);
  ELSE
    v_body := format('<@%s> %s', v_to, v_text);
  END IF;
  IF v_options IS NOT NULL AND NOT v_hidden THEN
    SELECT v_body || string_agg(E'\n' || o.n || '. ' || o.label, '' ORDER BY o.n)
      INTO v_body
      FROM jsonb_array_elements_text(v_options) WITH ORDINALITY o(label, n);
  END IF;
  PERFORM public.chat__check_body(v_body);
  v_stored := public.chat__v1_to_v2(v_body);
  PERFORM public.chat__check_body(v_stored);
  SELECT mt.people, mt.teams, mt.everyone INTO v_people, v_teams, v_everyone
    FROM public.chat__read_mentions(v_channel, v_stored, v_actor.creator) mt;
  SELECT k.name INTO v_label FROM public.workspace_api_keys k WHERE k.id = v_key;

  PERFORM set_config('anw.ref_write', '1', true);
  INSERT INTO public.chat_messages
    (workspace_id, channel_id, author_id, author_kind, author_label, api_key_id,
     body, format_version, mentioned_user_ids, mentioned_team_ids, mentions_everyone,
     di_act, topic_type, topic_id, anw_ref_type, anw_ref_id)
  VALUES
    (p_workspace_id, v_channel.id, v_actor.creator, 'api_key',
     left(coalesce(nullif(btrim(v_label), ''), 'An app'), 80), v_key,
     v_stored, 2, v_people, v_teams, v_everyone,
     CASE WHEN p_entity_id IS NOT NULL THEN 'ask' END, p_entity_type, p_entity_id,
     'question', v_q.id)
  RETURNING * INTO v_msg;
  PERFORM set_config('anw.ref_write', '', true);

  UPDATE public.anw_questions SET message_id = v_msg.id WHERE id = v_q.id RETURNING * INTO v_q;
  UPDATE public.chat_channels SET last_message_at = v_msg.created_at
   WHERE id = v_channel.id AND (last_message_at IS NULL OR last_message_at < v_msg.created_at);
  PERFORM public.chat__link_mentions(v_msg, v_actor.creator);
  -- The mention is the notice (decision 14; the quiet channel lets it through).
  PERFORM public.chat__fan_out(v_msg, v_channel, v_actor.creator);
  PERFORM set_config('anw.room_post', '', true);
  RETURN public.anw__question_json(v_q);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_op_ask(uuid, text, uuid, jsonb, integer, timestamptz, text, uuid) TO service_role;

-- ── The answer: the asked person's first reply ─────────────────────────────

-- Which option a reply picks: a number 1–n ("2", "2.", "2)") or an option's
-- label (case-insensitive, outer spaces and end punctuation ignored); NULL
-- for a free-text answer. Pure: reads only its arguments.
CREATE OR REPLACE FUNCTION public.anw__question_pick(p_options jsonb, p_text text)
  RETURNS smallint
  LANGUAGE sql
  IMMUTABLE
  SET search_path = ''
AS $$
  WITH t AS (
    SELECT lower(btrim(coalesce(p_text, ''), E' \t\r\n.!?)')) AS s
  )
  SELECT CASE
    WHEN p_options IS NULL OR jsonb_typeof(p_options) <> 'array' THEN NULL
    WHEN t.s ~ '^[1-4]$' AND t.s::int <= jsonb_array_length(p_options) THEN t.s::smallint
    ELSE (SELECT o.n::smallint
            FROM jsonb_array_elements_text(p_options) WITH ORDINALITY o(label, n)
           WHERE lower(btrim(o.label, E' \t\r\n.!?')) = t.s AND t.s <> ''
           ORDER BY o.n LIMIT 1)
  END
  FROM t
$$;
REVOKE ALL ON FUNCTION public.anw__question_pick(jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__question_pick(jsonb, text) TO service_role;

CREATE OR REPLACE FUNCTION public.anw__question_reply()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_root record;
  v_q public.anw_questions;
  v_pick smallint;
  v_text text;
BEGIN
  -- A person's reply only: D.I.s and apps never answer (decision 12).
  IF NEW.parent_id IS NULL OR NEW.di_id IS NOT NULL OR NEW.author_kind IS DISTINCT FROM 'user'
     OR NEW.kind IS DISTINCT FROM 'message' OR NEW.deleted_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  SELECT r.anw_ref_type, r.anw_ref_id INTO v_root
    FROM public.chat_messages r WHERE r.id = NEW.parent_id;
  IF v_root.anw_ref_type IS DISTINCT FROM 'question' THEN
    RETURN NULL;
  END IF;
  -- The message first, then the question: the reaper locks in the same order.
  PERFORM 1 FROM public.chat_messages r WHERE r.id = NEW.parent_id FOR UPDATE;
  -- The first reply of the asked person wins; later ones are thread messages.
  SELECT * INTO v_q FROM public.anw_questions
   WHERE id = v_root.anw_ref_id AND state = 'open' AND addressed_to = NEW.author_id
   FOR UPDATE;
  IF v_q.id IS NULL THEN
    RETURN NULL;
  END IF;
  v_text := btrim(coalesce(NEW.body_text, ''));
  IF v_text = '' THEN
    RETURN NULL;
  END IF;
  v_pick := public.anw__question_pick(v_q.options, v_text);
  UPDATE public.anw_questions
     SET state = 'answered',
         answer_option = v_pick,
         answer = CASE WHEN v_pick IS NOT NULL THEN v_q.options ->> (v_pick - 1) ELSE left(v_text, 4000) END,
         answered_by = NEW.author_id,
         answered_at = clock_timestamp(),
         updated_at = clock_timestamp()
   WHERE id = v_q.id;
  PERFORM public.anw__question_touch(v_q.message_id);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__question_reply() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__question_reply() TO service_role;
DROP TRIGGER IF EXISTS anw_question_reply ON public.chat_messages;
CREATE TRIGGER anw_question_reply AFTER INSERT ON public.chat_messages
  FOR EACH ROW WHEN (NEW.parent_id IS NOT NULL AND NEW.di_id IS NULL)
  EXECUTE FUNCTION public.anw__question_reply();

-- ── Due questions ───────────────────────────────────────────────────────────

-- Only open questions past their due time (the partial index): the default,
-- or expired. Returns how many it closed.
CREATE OR REPLACE FUNCTION public.anw__questions_due(p_now timestamptz DEFAULT now(), p_limit integer DEFAULT 500)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_c record;
  v_q public.anw_questions;
  v_n integer := 0;
BEGIN
  FOR v_c IN
    SELECT q.id, q.message_id FROM public.anw_questions q
     WHERE q.state = 'open' AND q.due_at IS NOT NULL AND q.due_at <= p_now
     ORDER BY q.due_at
     LIMIT greatest(coalesce(p_limit, 500), 1)
  LOOP
    -- A reply locks the question's message, then the question
    -- (anw__question_reply): take them in that order, and skip either one a
    -- reply holds; the next run picks it up if it's still open.
    IF v_c.message_id IS NOT NULL THEN
      PERFORM 1 FROM public.chat_messages m WHERE m.id = v_c.message_id FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
    END IF;
    SELECT * INTO v_q FROM public.anw_questions q
     WHERE q.id = v_c.id AND q.state = 'open' AND q.due_at <= p_now
     FOR UPDATE SKIP LOCKED;
    CONTINUE WHEN v_q.id IS NULL;
    UPDATE public.anw_questions
       SET state = CASE WHEN v_q.default_option IS NOT NULL THEN 'defaulted' ELSE 'expired' END,
           answer_option = v_q.default_option,
           answer = CASE WHEN v_q.default_option IS NOT NULL THEN v_q.options ->> (v_q.default_option - 1) END,
           answered_at = clock_timestamp(),
           updated_at = clock_timestamp()
     WHERE id = v_q.id;
    PERFORM public.anw__question_touch(v_q.message_id);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__questions_due(timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__questions_due(timestamptz, integer) TO service_role;

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'anw-questions-due') THEN
    PERFORM cron.unschedule('anw-questions-due');
  END IF;
END $do$;
SELECT cron.schedule(
  'anw-questions-due',
  '*/5 * * * *',
  $cron$SET statement_timeout = '50s'; SELECT public.anw__questions_due(now(), 500);$cron$
);

-- ── anw_question: the D.I. reads its question ──────────────────────────────

-- For a key: its D.I.'s question, or one its person asked or was asked. One
-- answer for missing and not yours.
CREATE OR REPLACE FUNCTION public.anw_question(p_workspace_id uuid, p_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_di uuid := public.perm_di_id();
  v_q public.anw_questions;
BEGIN
  -- Membership first: a non-member doesn't learn whether ANW is on.
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not a member of this workspace.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.anw__guard(p_workspace_id);
  SELECT * INTO v_q FROM public.anw_questions q
   WHERE q.id = p_id AND q.workspace_id = p_workspace_id
     AND (q.di_id = v_di OR q.asked_by = v_me OR q.addressed_to = v_me)
     AND (q.entity_id IS NULL
          OR coalesce(public.perm_can_see_entity(p_workspace_id, q.entity_type, q.entity_id), false));
  IF v_q.id IS NULL THEN
    RAISE EXCEPTION 'That question isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  RETURN public.anw__question_json(v_q);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_question(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_question(uuid, uuid) TO authenticated, service_role;
