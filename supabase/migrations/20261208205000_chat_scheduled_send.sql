-- Chat scheduled send (CF-8, call 14; .design/chat-final/SPEC.md §4).
--
-- "Send later" on the Send button: Tomorrow 9:00, Monday 9:00 or a picked
-- time, in the sender's own zone (the app turns that into an instant).
--   • chat_scheduled_messages: one row per message waiting to go. Only its
--     author reads it (RLS); every write is an op. Its id is the id the message
--     is sent under, so the job's send and Send now are idempotent through
--     chat_op_send's resent-id path. A sent row is deleted (the message now
--     exists under the same id); a cancelled one too. A row the job couldn't
--     send stays with failed_at and the reason: that is the recoverable copy
--     of its text (drafts live on the device; the server can't write one).
--   • chat_op_schedule / _edit / _cancel / _send_now: the author's ops, for
--     signed-in people only (a key has no person: "Sign in first.").
--     Scheduling checks what a send checks now (access, plan, archived,
--     removed, announcements), a time in the future within a year, the body,
--     and at most 100 per person and workspace, failed ones included. The
--     conversation's name is kept from when it was scheduled. Text only: files wait
--     a day at most before the server drops them, so the app offers Send later
--     only without files.
--   • chat__send_scheduled_run(), every minute (a procedure: one transaction
--     per row, oldest time first, so same-time messages go in the order they
--     were scheduled; 40 s at most a run): each due row goes through
--     chat_op_send as its author (the request's claims set to them, as
--     calendar_sync__write and anw__summary_thread do), so every permission,
--     the sending limit, the plan and the normal fan-out, notices and Catch up
--     apply at that moment. The author's read mark and Catch up items there
--     are put back after it (a message going on its own reads nothing for
--     them). The sending limit or a lock holds a row back to
--     the next minute (30 tries at most); any other refusal fails it, and its
--     author gets one quiet Catch up line, `send_failed` ("Couldn't send your
--     scheduled message to …"): listed, never counted, never a ping, and
--     listed even when they can no longer read the conversation (as
--     `removed`), naming the conversation as it was when scheduled. A
--     scheduled reply whose message is gone goes as a plain message.
--   • chat__purge_scheduled(), hourly: failed rows go 30 days after they
--     failed.
--   • When the author can no longer read the conversation (removed, left a
--     private one, the channel deleted or made private), their waiting rows
--     there fail at once, with the same quiet line; leaving the workspace
--     deletes their rows in it.
--   • chat__open_catchup_counts and chat_catchup_open learn the new quiet
--     reason (bodies from 20261208200000_chat_final_fixes, the live ones).

SET LOCAL lock_timeout = '5s';

-- The two Catch up bodies below are 20261208200000's: refuse to replace an older one.
DO $do$
BEGIN
  IF to_regprocedure('public.chat__open_catchup_counts(uuid, uuid)') IS NULL
     OR to_regprocedure('public.chat__readable_channel_ids(uuid, uuid)') IS NULL
     OR to_regprocedure('public.chat_op_send(uuid, uuid, text, uuid)') IS NULL THEN
    RAISE EXCEPTION '20261208200000_chat_final_fixes must be applied first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc
                  WHERE oid = 'public.chat_catchup_open(uuid)'::regprocedure
                    AND prosrc LIKE '%v_readable := ARRAY(SELECT r.id FROM public.chat__readable_channel_ids%') THEN
    RAISE EXCEPTION 'chat_catchup_open is older than 20261208200000_chat_final_fixes: apply that first';
  END IF;
END;
$do$;

-- ── 1. The table ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.chat_scheduled_messages (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- The message it answers; a gone one sends it as a plain message.
  reply_to_id uuid REFERENCES public.chat_messages(id) ON DELETE SET NULL,
  body text NOT NULL,
  -- The conversation's name when it was scheduled (null for a direct message).
  channel_name text,
  send_at timestamptz NOT NULL,
  -- Times the sending limit or a lock held it back.
  attempts integer NOT NULL DEFAULT 0,
  failed_at timestamptz,
  failed_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT chat_scheduled_messages_body_check CHECK (char_length(body) BETWEEN 1 AND 8000),
  CONSTRAINT chat_scheduled_messages_failed_shape CHECK ((failed_at IS NULL) = (failed_reason IS NULL)),
  CONSTRAINT chat_scheduled_messages_reason_check
    CHECK (failed_reason IS NULL OR char_length(failed_reason) BETWEEN 1 AND 300),
  CONSTRAINT chat_scheduled_messages_attempts_check CHECK (attempts >= 0),
  CONSTRAINT chat_scheduled_messages_channel_name_check
    CHECK (channel_name IS NULL OR char_length(channel_name) <= 200)
);
-- Re-runnable on a stack that has the table without it.
ALTER TABLE public.chat_scheduled_messages ADD COLUMN IF NOT EXISTS channel_name text;

COMMENT ON TABLE public.chat_scheduled_messages IS
  'Chat messages waiting to be sent at send_at (CF-8). Author-only; written by chat_op_schedule*, sent by chat__send_scheduled.';

-- The job's queue, and the app's list per conversation.
CREATE INDEX IF NOT EXISTS chat_scheduled_messages_due_idx
  ON public.chat_scheduled_messages (send_at, id) WHERE failed_at IS NULL;
CREATE INDEX IF NOT EXISTS chat_scheduled_messages_author_idx
  ON public.chat_scheduled_messages (author_id, channel_id, send_at);
CREATE INDEX IF NOT EXISTS chat_scheduled_messages_channel_idx
  ON public.chat_scheduled_messages (channel_id);
CREATE INDEX IF NOT EXISTS chat_scheduled_messages_workspace_idx
  ON public.chat_scheduled_messages (workspace_id);
-- The hourly purge of failed rows.
CREATE INDEX IF NOT EXISTS chat_scheduled_messages_failed_idx
  ON public.chat_scheduled_messages (failed_at) WHERE failed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_scheduled_messages_reply_idx
  ON public.chat_scheduled_messages (reply_to_id) WHERE reply_to_id IS NOT NULL;

ALTER TABLE public.chat_scheduled_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chat_scheduled_messages_own_read ON public.chat_scheduled_messages;
CREATE POLICY chat_scheduled_messages_own_read ON public.chat_scheduled_messages
  FOR SELECT TO authenticated
  USING (author_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.chat_scheduled_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.chat_scheduled_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.chat_scheduled_messages TO service_role;

-- ── 2. A quiet Catch up reason ──────────────────────────────────────────────

ALTER TABLE public.chat_catchup DROP CONSTRAINT IF EXISTS chat_catchup_reason_check;
ALTER TABLE public.chat_catchup ADD CONSTRAINT chat_catchup_reason_check
  CHECK (reason IN ('dm','mention','team_mention','everyone','reply','announcement','every_message','reminder','added','removed','level_reset','send_failed'));

-- ── 3. The ops ──────────────────────────────────────────────────────────────

-- Schedule a message (the app mints p_id, as for a send). The same id again
-- answers with the stored row.
CREATE OR REPLACE FUNCTION public.chat_op_schedule(p_id uuid, p_channel_id uuid, p_body text,
                                                   p_send_at timestamptz, p_reply_to_id uuid DEFAULT NULL)
RETURNS public.chat_scheduled_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_channel public.chat_channels;
  v_row public.chat_scheduled_messages;
  v_quoted public.chat_messages;
  v_waiting integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'A message needs its id.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.chat_scheduled_messages s WHERE s.id = p_id;
  IF v_row.id IS NOT NULL THEN
    IF v_row.author_id = v_me AND v_row.channel_id = p_channel_id THEN
      RETURN v_row;
    END IF;
    RAISE EXCEPTION 'That message id is already used.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = p_id) THEN
    RAISE EXCEPTION 'That message id is already used.' USING ERRCODE = '22023';
  END IF;
  IF p_send_at IS NULL THEN
    RAISE EXCEPTION 'Pick a date and a time.' USING ERRCODE = '22023';
  END IF;
  IF p_send_at <= now() THEN
    RAISE EXCEPTION 'Pick a time in the future.' USING ERRCODE = '22023';
  END IF;
  IF p_send_at > now() + interval '1 year' THEN
    RAISE EXCEPTION 'Pick a time within a year.' USING ERRCODE = '22023';
  END IF;

  -- What a send checks now (chat_op_send), in its order and words.
  v_channel := public.chat_op__channel(p_channel_id);
  IF NOT public.chat_has_cap(v_channel.workspace_id, v_me, 'post') THEN
    RAISE EXCEPTION 'Your role can''t post in chat.' USING ERRCODE = '42501';
  END IF;
  IF v_channel.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'This channel is archived.' USING ERRCODE = '42501';
  END IF;
  IF public.chat__was_removed(p_channel_id, v_me) THEN
    RAISE EXCEPTION 'You were removed from this conversation.' USING ERRCODE = '42501';
  END IF;
  IF v_channel.managers_only AND NOT public.chat__is_manager(v_channel, v_me) THEN
    RAISE EXCEPTION 'Only managers can post in this channel.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.chat__check_body(p_body);
  IF p_reply_to_id IS NOT NULL THEN
    SELECT * INTO v_quoted FROM public.chat_messages m WHERE m.id = p_reply_to_id;
    IF v_quoted.id IS NULL OR v_quoted.channel_id <> p_channel_id OR v_quoted.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
    END IF;
    IF v_quoted.kind <> 'message' THEN
      RAISE EXCEPTION 'Only a message can be replied to.' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- At most 100 per person and workspace, failed ones included (one at a
  -- time, so the count holds).
  PERFORM pg_advisory_xact_lock(hashtextextended('chat_schedule:' || v_me::text || ':' || v_channel.workspace_id::text, 0));
  SELECT count(*) INTO v_waiting FROM public.chat_scheduled_messages s
   WHERE s.author_id = v_me AND s.workspace_id = v_channel.workspace_id;
  IF v_waiting >= 100 THEN
    RAISE EXCEPTION 'You can have up to 100 scheduled messages.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.chat_scheduled_messages
    (id, workspace_id, channel_id, author_id, reply_to_id, body, channel_name, send_at)
  VALUES (p_id, v_channel.workspace_id, p_channel_id, v_me, p_reply_to_id, p_body,
          CASE WHEN v_channel.kind <> 'dm' THEN left(nullif(btrim(v_channel.name), ''), 200) END,
          p_send_at)
  ON CONFLICT (id) DO NOTHING
  RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    -- The same id scheduled twice at once: the first one won.
    SELECT * INTO v_row FROM public.chat_scheduled_messages s WHERE s.id = p_id;
    IF v_row.author_id = v_me AND v_row.channel_id = p_channel_id THEN
      RETURN v_row;
    END IF;
    RAISE EXCEPTION 'That message id is already used.' USING ERRCODE = '22023';
  END IF;
  RETURN v_row;
END;
$function$;

-- Edit a waiting message's text (its time stays).
CREATE OR REPLACE FUNCTION public.chat_op_schedule_edit(p_id uuid, p_body text)
RETURNS public.chat_scheduled_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.chat_scheduled_messages;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.chat__check_body(p_body);
  -- Waits for the job if it is sending this one right now; then it's gone.
  SELECT * INTO v_row FROM public.chat_scheduled_messages s
   WHERE s.id = p_id AND s.author_id = v_me AND s.failed_at IS NULL
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'That scheduled message was already sent or cancelled.' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.chat_scheduled_messages s
     SET body = p_body, updated_at = clock_timestamp()
   WHERE s.id = v_row.id
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$function$;

-- Cancel your own waiting (or failed) message. False: nothing of yours by that id.
CREATE OR REPLACE FUNCTION public.chat_op_schedule_cancel(p_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_n integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.chat_scheduled_messages s WHERE s.id = p_id AND s.author_id = v_me;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n > 0;
END;
$function$;

-- A scheduled reply whose message is gone, deleted or moved goes as a plain message.
CREATE OR REPLACE FUNCTION public.chat__scheduled_reply(p_row public.chat_scheduled_messages)
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT m.id FROM public.chat_messages m
   WHERE m.id = p_row.reply_to_id AND m.channel_id = p_row.channel_id
     AND m.deleted_at IS NULL AND m.kind = 'message'
$function$;

-- Send your own scheduled (or failed) message now, as you: chat_op_send's
-- rules apply and its refusal comes back to you (the row stays as it was).
CREATE OR REPLACE FUNCTION public.chat_op_schedule_send_now(p_id uuid)
RETURNS public.chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.chat_scheduled_messages;
  v_msg public.chat_messages;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM public.chat_scheduled_messages s
   WHERE s.id = p_id AND s.author_id = v_me
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    -- The job got there first: the message, if it's yours.
    SELECT * INTO v_msg FROM public.chat_messages m
     WHERE m.id = p_id AND m.author_id = v_me AND m.deleted_at IS NULL;
    IF v_msg.id IS NOT NULL AND public.chat__can_read_channel_as(v_msg.channel_id, v_me) THEN
      RETURN v_msg;
    END IF;
    RAISE EXCEPTION 'That scheduled message was already sent or cancelled.' USING ERRCODE = 'P0002';
  END IF;
  v_msg := public.chat_op_send(v_row.id, v_row.channel_id, v_row.body, public.chat__scheduled_reply(v_row));
  DELETE FROM public.chat_scheduled_messages s WHERE s.id = v_row.id;
  RETURN v_msg;
END;
$function$;

-- ── 4. The minute job ───────────────────────────────────────────────────────

-- One due row, as its author: 'sent', 'held' (the sending limit or a lock:
-- next minute) or 'failed' (the row keeps its text; one quiet Catch up line).
CREATE OR REPLACE FUNCTION public.chat__send_scheduled_one(p_row public.chat_scheduled_messages)
RETURNS text
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_state text;
  v_text text;
  v_mark public.chat_members;
  v_items uuid[];
  v_twins uuid[];
BEGIN
  SELECT coalesce(array_agg(k.id), '{}'), coalesce(array_agg(k.activity_id) FILTER (
           WHERE k.activity_id IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM public.notification_state ns
              WHERE ns.user_id = k.user_id AND ns.activity_id = k.activity_id AND ns.dismissed_at IS NOT NULL)), '{}')
    INTO v_items, v_twins
    FROM public.chat_catchup k
   WHERE k.user_id = p_row.author_id AND k.channel_id = p_row.channel_id AND k.done_at IS NULL;
  BEGIN
    -- What the author had read here: a send reads the conversation up to it
    -- for its sender, but a message that goes on its own at 9:00 Monday
    -- mustn't read the weekend for them. Put back after the send. The row is
    -- locked until the job's transaction ends, so a read mark the author
    -- moves meanwhile waits and lands after: the mark never goes backwards.
    -- A lock that can't be had is "held" (the next minute tries again).
    SELECT m.* INTO v_mark FROM public.chat_members m
     WHERE m.channel_id = p_row.channel_id AND m.user_id = p_row.author_id
     FOR UPDATE;
    -- The app's own op, as the author (the cron has no caller of its own).
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', p_row.author_id, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', p_row.author_id::text, true);
    PERFORM public.chat_op_send(p_row.id, p_row.channel_id, p_row.body, public.chat__scheduled_reply(p_row));
    PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    PERFORM set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
    IF v_mark.channel_id IS NOT NULL THEN
      UPDATE public.chat_members m
         SET last_read_id = v_mark.last_read_id, last_read_at = v_mark.last_read_at
       WHERE m.channel_id = p_row.channel_id AND m.user_id = p_row.author_id;
    END IF;
    UPDATE public.chat_catchup k SET done_at = NULL, done_how = NULL
     WHERE k.id = ANY (v_items) AND k.done_how = 'read';
    UPDATE public.notification_state ns SET dismissed_at = NULL
     WHERE ns.user_id = p_row.author_id AND ns.activity_id = ANY (v_twins) AND ns.dismissed_at IS NOT NULL;
    DELETE FROM public.chat_scheduled_messages s WHERE s.id = p_row.id;
    RETURN 'sent';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_text = MESSAGE_TEXT;
  END;
  PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);

  -- Too quick, or a conversation busy right now: the next minute tries again.
  IF v_state IN ('PT429', '40001', '40P01', '55P03', '57014') AND p_row.attempts < 30 THEN
    UPDATE public.chat_scheduled_messages s
       SET attempts = s.attempts + 1, updated_at = clock_timestamp()
     WHERE s.id = p_row.id;
    RETURN 'held';
  END IF;

  -- It can't go: the row stays with the reason (the app's words for a refusal).
  IF v_state NOT IN ('42501', 'P0002', '22023') THEN
    RAISE WARNING 'chat__send_scheduled: % failed: % %', p_row.id, v_state, v_text;
    v_text := 'Something went wrong.';
  END IF;
  UPDATE public.chat_scheduled_messages s
     SET failed_at = clock_timestamp(),
         failed_reason = left(coalesce(nullif(btrim(v_text), ''), 'Something went wrong.'), 300),
         attempts = s.attempts + 1,
         updated_at = clock_timestamp()
   WHERE s.id = p_row.id;
  -- One open quiet line per person and conversation says so, naming the
  -- conversation as it was when the message was scheduled.
  IF EXISTS (SELECT 1 FROM public.chat_channels c WHERE c.id = p_row.channel_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.chat_catchup k
        WHERE k.user_id = p_row.author_id AND k.channel_id = p_row.channel_id
          AND k.reason = 'send_failed' AND k.done_at IS NULL) THEN
    INSERT INTO public.chat_catchup (workspace_id, user_id, channel_id, reason, channel_name)
    VALUES (p_row.workspace_id, p_row.author_id, p_row.channel_id, 'send_failed', p_row.channel_name);
  END IF;
  RETURN 'failed';
END;
$function$;

-- Every minute: the due rows, oldest time first, each on its own.
CREATE OR REPLACE FUNCTION public.chat__send_scheduled(p_now timestamptz DEFAULT now(), p_limit integer DEFAULT 500)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  r public.chat_scheduled_messages;
  v_n integer := 0;
BEGIN
  FOR r IN
    SELECT s.* FROM public.chat_scheduled_messages s
     WHERE s.failed_at IS NULL AND s.send_at <= p_now
     ORDER BY s.send_at, s.created_at, s.id
     LIMIT greatest(least(coalesce(p_limit, 500), 5000), 1)
     FOR UPDATE OF s SKIP LOCKED
  LOOP
    IF public.chat__send_scheduled_one(r) = 'sent' THEN
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RETURN v_n;
END;
$function$;

-- Hourly: failed rows go 30 days after they failed (small batches).
CREATE OR REPLACE FUNCTION public.chat__purge_scheduled(p_limit integer DEFAULT 1000)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_n integer;
BEGIN
  DELETE FROM public.chat_scheduled_messages s
   WHERE s.id IN (
     SELECT x.id FROM public.chat_scheduled_messages x
      WHERE x.failed_at IS NOT NULL AND x.failed_at < now() - interval '30 days'
      ORDER BY x.failed_at
      LIMIT greatest(least(coalesce(p_limit, 1000), 10000), 1)
      FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- The minute job: each due row in its own transaction, oldest time first
-- (one sent message's created_at after the last's, so same-time messages go
-- in the order they were scheduled), for at most p_budget_s seconds; a row
-- the sending limit holds back waits for the next run. A procedure, so no
-- SET clause and no SECURITY DEFINER (both forbid COMMIT): every name is
-- qualified. chat__send_scheduled (one transaction) stays for tests and by hand.
CREATE OR REPLACE PROCEDURE public.chat__send_scheduled_run(p_budget_s integer DEFAULT 40)
LANGUAGE plpgsql
AS $procedure$
DECLARE
  r public.chat_scheduled_messages;
  v_until timestamptz := clock_timestamp() + make_interval(secs => greatest(least(coalesce(p_budget_s, 40), 50), 1));
  v_held uuid[] := '{}';
BEGIN
  LOOP
    EXIT WHEN clock_timestamp() >= v_until;
    PERFORM set_config('lock_timeout', '5s', true);
    r := NULL;
    SELECT s.* INTO r FROM public.chat_scheduled_messages s
     WHERE s.failed_at IS NULL AND s.send_at <= now() AND NOT (s.id = ANY (v_held))
     ORDER BY s.send_at, s.created_at, s.id
     LIMIT 1
     FOR UPDATE OF s SKIP LOCKED;
    EXIT WHEN r.id IS NULL;
    IF public.chat__send_scheduled_one(r) = 'held' THEN
      v_held := v_held || r.id;
    END IF;
    COMMIT;
  END LOOP;
END;
$procedure$;

-- ── 4b. Losing the conversation fails its waiting rows at once ─────────────

-- The waiting rows in a conversation whose author can't read it any more
-- (all authors, or one): failed with `p_reason`, one quiet line per author,
-- named as when scheduled. The number of rows failed.
CREATE OR REPLACE FUNCTION public.chat__fail_scheduled_unreadable(p_channel_id uuid, p_user uuid, p_reason text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_n integer;
BEGIN
  WITH gone AS (
    UPDATE public.chat_scheduled_messages s
       SET failed_at = clock_timestamp(), failed_reason = p_reason, updated_at = clock_timestamp()
     WHERE s.channel_id = p_channel_id AND s.failed_at IS NULL
       AND (p_user IS NULL OR s.author_id = p_user)
       AND (NOT public.chat__can_read_channel_as(s.channel_id, s.author_id)
            OR public.chat__was_removed(s.channel_id, s.author_id))
    RETURNING s.workspace_id, s.author_id, s.channel_id, s.channel_name, s.created_at
  ), firsts AS (
    SELECT DISTINCT ON (g.author_id) g.* FROM gone g ORDER BY g.author_id, g.created_at
  ), lines AS (
    INSERT INTO public.chat_catchup (workspace_id, user_id, channel_id, reason, channel_name)
    SELECT f.workspace_id, f.author_id, f.channel_id, 'send_failed', f.channel_name
      FROM firsts f
     WHERE NOT EXISTS (
       SELECT 1 FROM public.chat_catchup k
        WHERE k.user_id = f.author_id AND k.channel_id = f.channel_id
          AND k.reason = 'send_failed' AND k.done_at IS NULL)
    RETURNING 1
  )
  SELECT count(*)::int INTO v_n FROM gone;
  RETURN v_n;
END;
$function$;

-- Removed from, or left, a conversation.
CREATE OR REPLACE FUNCTION public.chat__scheduled_member_gone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.chat_scheduled_messages s
              WHERE s.channel_id = NEW.channel_id AND s.author_id = NEW.user_id AND s.failed_at IS NULL) THEN
    PERFORM public.chat__fail_scheduled_unreadable(NEW.channel_id, NEW.user_id,
      CASE WHEN NEW.removed_at IS NOT NULL THEN 'You were removed from this conversation.'
           ELSE 'You left this conversation.' END);
  END IF;
  RETURN NULL;
END;
$function$;

-- At the end of the transaction: the op that removes someone closes their
-- Catch up items in the conversation after this update, the line included.
DROP TRIGGER IF EXISTS chat_members_scheduled_gone ON public.chat_members;
CREATE CONSTRAINT TRIGGER chat_members_scheduled_gone
  AFTER UPDATE OF left_at, removed_at ON public.chat_members
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN ((NEW.left_at IS NOT NULL AND OLD.left_at IS NULL) OR (NEW.removed_at IS NOT NULL AND OLD.removed_at IS NULL))
  EXECUTE FUNCTION public.chat__scheduled_member_gone();

-- The channel deleted, or made private.
CREATE OR REPLACE FUNCTION public.chat__scheduled_channel_gone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.chat_scheduled_messages s
              WHERE s.channel_id = NEW.id AND s.failed_at IS NULL) THEN
    PERFORM public.chat__fail_scheduled_unreadable(NEW.id, NULL,
      CASE WHEN NEW.deleted_at IS NOT NULL THEN 'That conversation no longer exists.'
           ELSE 'You''re not a member of this conversation.' END);
  END IF;
  RETURN NULL;
END;
$function$;

-- At the end of the transaction too (a delete closes the channel's items).
DROP TRIGGER IF EXISTS chat_channels_scheduled_gone ON public.chat_channels;
CREATE CONSTRAINT TRIGGER chat_channels_scheduled_gone
  AFTER UPDATE OF deleted_at, is_private ON public.chat_channels
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN ((NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL) OR (NEW.is_private AND NOT OLD.is_private))
  EXECUTE FUNCTION public.chat__scheduled_channel_gone();

-- Out of the workspace (also an account deletion): their rows in it go.
CREATE OR REPLACE FUNCTION public.chat__scheduled_left_workspace()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  DELETE FROM public.chat_scheduled_messages s
   WHERE s.workspace_id = OLD.workspace_id AND s.author_id = OLD.user_id;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS workspace_members_scheduled_gone ON public.workspace_members;
CREATE TRIGGER workspace_members_scheduled_gone
  AFTER DELETE ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION public.chat__scheduled_left_workspace();

-- ── 5. Catch up learns the quiet line (20261208200000's bodies + send_failed) ─

CREATE OR REPLACE FUNCTION public.chat__open_catchup_counts(p_workspace_id uuid, p_user uuid)
 RETURNS TABLE(channel_id uuid, n integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH readable AS (
    SELECT r.id FROM public.chat__readable_channel_ids(p_workspace_id, p_user) AS r(id)
  ), muted AS (
    SELECT public.chat__team_muted(p_user) AS teams
  )
  SELECT k.channel_id, count(*)::int
    FROM public.chat_catchup k
    JOIN readable rd ON rd.id = k.channel_id
    JOIN public.chat_channels c ON c.id = k.channel_id AND c.archived_at IS NULL
    LEFT JOIN public.chat_members mb
      ON mb.channel_id = k.channel_id AND mb.user_id = p_user AND mb.left_at IS NULL
    LEFT JOIN public.chat_messages rm ON rm.id = mb.last_read_id
    LEFT JOIN public.chat_messages km ON km.id = k.message_id
   WHERE k.user_id = p_user AND k.workspace_id = p_workspace_id AND k.done_at IS NULL
     AND (k.later_until IS NULL OR k.later_until <= now())
     AND k.reason NOT IN ('added', 'removed', 'level_reset', 'send_failed')
     AND coalesce(mb.notify_level, '') <> 'none'
     AND NOT (k.reason = 'team_mention' AND (SELECT teams FROM muted))
     AND NOT (k.reason = 'every_message' AND coalesce(mb.notify_level, '') <> 'all')
     AND (km.deleted_at IS NULL
          OR (k.reason IN ('reply', 'every_message') AND EXISTS (
                SELECT 1 FROM public.chat_messages x
                 WHERE x.channel_id = k.channel_id AND x.kind = 'message' AND x.deleted_at IS NULL
                   AND (x.author_id IS DISTINCT FROM p_user OR x.api_key_id IS NOT NULL)
                   AND (k.reason = 'every_message' OR x.parent_id = k.chain_root_id)
                   AND (x.created_at, x.id) < (km.created_at, km.id)
                   AND (mb.channel_id IS NULL
                        OR (x.created_at, x.id) > (CASE WHEN rm.id IS NULL THEN mb.last_read_at ELSE rm.created_at END,
                                                   coalesce(rm.id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))))))
     AND NOT (k.reason = 'reply' AND EXISTS (
           SELECT 1 FROM public.chat_chain_mutes cm
            WHERE cm.user_id = p_user AND cm.root_id = k.chain_root_id))
   GROUP BY k.channel_id
$function$;

CREATE OR REPLACE FUNCTION public.chat_catchup_open(p_workspace_id uuid)
 RETURNS TABLE(id uuid, channel_id uuid, message_id uuid, chain_root_id uuid, reason text, actor_id uuid, created_at timestamp with time zone, later_until timestamp with time zone, returned_at timestamp with time zone, at timestamp with time zone, channel_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_readable uuid[];
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  -- The conversations you read, once (moves stay inside the workspace).
  v_readable := ARRAY(SELECT r.id FROM public.chat__readable_channel_ids(p_workspace_id, v_me) AS r(id));
  RETURN QUERY
  SELECT k.id, coalesce(m.channel_id, k.channel_id),
         -- A chain or Every-message line whose newest message was deleted shows
         -- its newest live message from someone else (the count keeps it too).
         CASE WHEN m.deleted_at IS NULL THEN k.message_id ELSE alive.id END,
         k.chain_root_id, k.reason, k.actor_id,
         k.created_at, k.later_until, k.later_notified_at,
         greatest(coalesce(CASE WHEN m.deleted_at IS NULL THEN m.created_at ELSE alive.created_at END,
                           k.created_at),
                  coalesce(k.later_notified_at, '-infinity'::timestamptz)),
         k.channel_name
    FROM public.chat_catchup k
    LEFT JOIN public.chat_messages m ON m.id = k.message_id
    LEFT JOIN public.chat_members mem
      ON mem.channel_id = coalesce(m.channel_id, k.channel_id) AND mem.user_id = v_me AND mem.left_at IS NULL
    LEFT JOIN public.chat_messages rm ON rm.id = mem.last_read_id
    LEFT JOIN LATERAL (
      SELECT x.id, x.created_at FROM public.chat_messages x
       WHERE m.deleted_at IS NOT NULL AND k.reason IN ('reply', 'every_message')
         AND x.channel_id = m.channel_id AND x.kind = 'message' AND x.deleted_at IS NULL
         -- someone else's, or a post through your key (new to you, CV-21)
         AND (x.author_id IS DISTINCT FROM v_me OR x.api_key_id IS NOT NULL)
         AND (k.reason = 'every_message' OR x.parent_id = k.chain_root_id)
         AND (x.created_at, x.id) < (m.created_at, m.id)
         -- still unread (past your read mark), as chat_unread_counts keeps it
         AND (mem.channel_id IS NULL
              OR CASE WHEN rm.id IS NULL THEN x.created_at > coalesce(mem.last_read_at, '-infinity'::timestamptz)
                      ELSE (x.created_at, x.id) > (rm.created_at, rm.id) END)
       ORDER BY x.created_at DESC, x.id DESC
       LIMIT 1
    ) alive ON true
   WHERE k.user_id = v_me AND k.workspace_id = p_workspace_id AND k.done_at IS NULL
     AND (k.later_until IS NULL OR k.later_notified_at IS NOT NULL OR k.later_until <= now())
     AND (k.message_id IS NULL OR (m.id IS NOT NULL AND (m.deleted_at IS NULL OR alive.id IS NOT NULL)))
     AND NOT (k.reason = 'team_mention' AND public.chat__team_muted(v_me))
     AND NOT (k.reason = 'every_message' AND coalesce(mem.notify_level, '') <> 'all')
     AND NOT (k.reason = 'reply' AND EXISTS (
           SELECT 1 FROM public.chat_chain_mutes cm
            WHERE cm.user_id = v_me AND cm.root_id = k.chain_root_id))
     -- Readable conversations only; "X removed you from Q" and "Couldn't send
     -- your scheduled message to Q" (CF-8) are the lines about a conversation
     -- you may no longer read (no message, its stored name).
     AND (coalesce(m.channel_id, k.channel_id) = ANY (v_readable)
          OR (k.reason IN ('removed', 'send_failed') AND k.message_id IS NULL
              AND public.chat__reads_workspace(p_workspace_id, v_me)))
   ORDER BY 10 DESC, k.id DESC
   LIMIT 2000;
END;
$function$;

-- ── 6. Grants, by name ──────────────────────────────────────────────────────

DO $$
BEGIN
  -- The ops: signed-in people (a key reaches them as the service role and is refused inside).
  REVOKE ALL ON FUNCTION public.chat_op_schedule(uuid, uuid, text, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat_op_schedule(uuid, uuid, text, timestamptz, uuid) TO authenticated, service_role;
  REVOKE ALL ON FUNCTION public.chat_op_schedule_edit(uuid, text) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat_op_schedule_edit(uuid, text) TO authenticated, service_role;
  REVOKE ALL ON FUNCTION public.chat_op_schedule_cancel(uuid) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat_op_schedule_cancel(uuid) TO authenticated, service_role;
  REVOKE ALL ON FUNCTION public.chat_op_schedule_send_now(uuid) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat_op_schedule_send_now(uuid) TO authenticated, service_role;
  -- Server-only: the job, its step and the reply helper.
  REVOKE ALL ON FUNCTION public.chat__send_scheduled(timestamptz, integer) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat__send_scheduled(timestamptz, integer) TO service_role;
  REVOKE ALL ON FUNCTION public.chat__send_scheduled_one(public.chat_scheduled_messages) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat__send_scheduled_one(public.chat_scheduled_messages) TO service_role;
  REVOKE ALL ON FUNCTION public.chat__fail_scheduled_unreadable(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat__fail_scheduled_unreadable(uuid, uuid, text) TO service_role;
  REVOKE ALL ON FUNCTION public.chat__scheduled_member_gone() FROM PUBLIC, anon, authenticated;
  REVOKE ALL ON FUNCTION public.chat__scheduled_channel_gone() FROM PUBLIC, anon, authenticated;
  REVOKE ALL ON FUNCTION public.chat__scheduled_left_workspace() FROM PUBLIC, anon, authenticated;
  REVOKE ALL ON PROCEDURE public.chat__send_scheduled_run(integer) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON PROCEDURE public.chat__send_scheduled_run(integer) TO service_role;
  REVOKE ALL ON FUNCTION public.chat__purge_scheduled(integer) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat__purge_scheduled(integer) TO service_role;
  REVOKE ALL ON FUNCTION public.chat__scheduled_reply(public.chat_scheduled_messages) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat__scheduled_reply(public.chat_scheduled_messages) TO service_role;
  -- As 20261208200000 has them.
  REVOKE ALL ON FUNCTION public.chat__open_catchup_counts(uuid, uuid) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.chat__open_catchup_counts(uuid, uuid) TO service_role;
  REVOKE ALL ON FUNCTION public.chat_catchup_open(uuid) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.chat_catchup_open(uuid) TO authenticated;

  IF has_function_privilege('anon', 'public.chat_op_schedule(uuid, uuid, text, timestamptz, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.chat_op_schedule(uuid, uuid, text, timestamptz, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.chat__send_scheduled(timestamptz, integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.chat__send_scheduled_one(public.chat_scheduled_messages)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.chat__purge_scheduled(integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.chat__fail_scheduled_unreadable(uuid, uuid, text)', 'EXECUTE')
     OR has_table_privilege('anon', 'public.chat_scheduled_messages', 'SELECT')
     OR has_table_privilege('authenticated', 'public.chat_scheduled_messages', 'INSERT')
     OR has_table_privilege('authenticated', 'public.chat_scheduled_messages', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.chat_scheduled_messages', 'DELETE') THEN
    RAISE EXCEPTION 'Grants on the scheduled-send objects are not as intended.';
  END IF;
END;
$$;

-- ── 7. Every minute, and the hourly purge ──────────────────────────────────

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chat-send-scheduled') THEN
    PERFORM cron.unschedule('chat-send-scheduled');
  END IF;
END;
$$;
SELECT cron.schedule(
  'chat-send-scheduled',
  '* * * * *',
  -- One statement: a procedure commits only when CALLed on its own.
  $cron$CALL public.chat__send_scheduled_run(40)$cron$
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chat-purge-scheduled') THEN
    PERFORM cron.unschedule('chat-purge-scheduled');
  END IF;
END;
$$;
SELECT cron.schedule(
  'chat-purge-scheduled',
  '29 * * * *',
  $cron$SET statement_timeout = '50s'; SELECT public.chat__purge_scheduled(1000);$cron$
);
