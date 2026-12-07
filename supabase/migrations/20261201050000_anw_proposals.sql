-- ANW-8 (specs/anw-v1.md decisions 10-12, 14; AC12, AC13, AC14): proposals.
--
-- * anw_proposals: a D.I.'s proposed task write (ANW_PROPOSABLE_OPS), with the
--   item's fields before it and the item's version (base_updated_at).
-- * anw_op_propose(ws, op, args, reason): an active D.I. (through its bound key)
--   proposes; a PROPOSE message in the D.I. channel @mentions its person, shows
--   the item, the reason and before → after per field, and carries the
--   proposal (chat_messages.anw_ref_type/anw_ref_id, ANW_REF_TYPES; anw_state
--   mirrors the proposal's state for the app).
-- * Reply-only answers: an AFTER INSERT trigger on chat_messages reads a
--   person's reply to that message. First word approve|yes|ok|tak approves,
--   reject|no|nie rejects (anw__proposal_decide, as the replier), anything else
--   is feedback for the D.I. A refusal (no edit access, stale, failed) is a
--   server line in the thread. Replies by D.I.s never decide.
-- * anw__apply: one hand-written branch per op, never a dynamic EXECUTE. It
--   runs as the replier, with 'anw.proposal_id' set so module_activity_log
--   records "proposed by D.I. <name>" (redefined from 20261201040000's body).
-- * anw_proposal(ws, id): the read the D.I. uses through the connector.
-- Additive and re-runnable.

SET LOCAL lock_timeout = '5s';

-- module_activity_log is built on ANW-3's fixed body (20261201040000).
DO $guard$
BEGIN
  IF position('d.workspace_id = p_workspace_id' IN (SELECT prosrc FROM pg_proc
       WHERE oid = 'public.module_activity_log(uuid, text, text, uuid, text, jsonb)'::regprocedure)) = 0
     OR to_regprocedure('public.chat_op_agent_post(uuid, uuid, text, uuid, text, text, uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'ANW-3 and ANW-7 (20261201020000, 20261201040000) are not applied; apply them first.';
  END IF;
END;
$guard$;

-- ── chat_messages: what a reply decides ─────────────────────────────────────

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS anw_ref_type text,
  ADD COLUMN IF NOT EXISTS anw_ref_id uuid,
  ADD COLUMN IF NOT EXISTS anw_state text;
CREATE INDEX IF NOT EXISTS chat_messages_anw_ref
  ON public.chat_messages (anw_ref_type, anw_ref_id) WHERE anw_ref_id IS NOT NULL;

-- The pair's CHECK has the name ANW-11 (questions) uses for the same columns:
-- whichever block lands second widens ANW_REF_TYPES in it. The state has its
-- own CHECK and guard, so a later redefinition of the pair's guard keeps it.
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_anw_ref_check') THEN
    -- ANW_REF_TYPES (supabase/functions/_shared/contracts/vocabularies.ts).
    ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_anw_ref_check CHECK (
      (anw_ref_type IS NULL) = (anw_ref_id IS NULL)
      AND (anw_ref_type IS NULL OR anw_ref_type IN ('proposal'))
    ) NOT VALID;
    ALTER TABLE public.chat_messages VALIDATE CONSTRAINT chat_messages_anw_ref_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_anw_state_check') THEN
    -- ANW_PROPOSAL_STATES; only a marked message has a state.
    ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_anw_state_check CHECK (
      (anw_state IS NULL OR anw_state IN ('pending', 'approved', 'rejected', 'stale', 'cancelled', 'failed'))
      AND (anw_state IS NULL OR anw_ref_type IS NOT NULL)
    ) NOT VALID;
    ALTER TABLE public.chat_messages VALIDATE CONSTRAINT chat_messages_anw_state_check;
  END IF;
END $do$;

-- Only ANW's own definer writes set them (the transaction-local mark
-- 'anw.ref_write', set around each write; ANW-11 uses the same mark).
CREATE OR REPLACE FUNCTION public.anw__ref_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.anw_ref_type IS NOT DISTINCT FROM OLD.anw_ref_type
     AND NEW.anw_ref_id IS NOT DISTINCT FROM OLD.anw_ref_id THEN
    RETURN NEW;
  END IF;
  IF (NEW.anw_ref_type IS NOT NULL OR NEW.anw_ref_id IS NOT NULL OR TG_OP = 'UPDATE')
     AND coalesce(current_setting('anw.ref_write', true), '') <> '1' THEN
    RAISE EXCEPTION 'Only Moduo marks a D.I. channel message.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__ref_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__ref_guard() TO service_role;
DROP TRIGGER IF EXISTS anw_ref_guard ON public.chat_messages;
CREATE TRIGGER anw_ref_guard BEFORE INSERT OR UPDATE OF anw_ref_type, anw_ref_id
  ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION public.anw__ref_guard();

-- The proposal's state on its message, under the same mark.
CREATE OR REPLACE FUNCTION public.anw__state_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  IF (CASE WHEN TG_OP = 'INSERT' THEN NEW.anw_state IS NOT NULL
           ELSE NEW.anw_state IS DISTINCT FROM OLD.anw_state END)
     AND coalesce(current_setting('anw.ref_write', true), '') <> '1' THEN
    RAISE EXCEPTION 'Only Moduo marks a proposal''s outcome.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__state_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__state_guard() TO service_role;
DROP TRIGGER IF EXISTS anw_state_guard ON public.chat_messages;
CREATE TRIGGER anw_state_guard BEFORE INSERT OR UPDATE OF anw_state
  ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION public.anw__state_guard();

-- A proposal's message says what an approval applies: nobody edits its text
-- (its author is the D.I.'s person, whom chat_op_edit would otherwise let).
CREATE OR REPLACE FUNCTION public.anw__ref_body_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  IF OLD.anw_ref_type IS NOT NULL AND NEW.body IS DISTINCT FROM OLD.body
     AND coalesce(current_setting('anw.ref_write', true), '') <> '1' THEN
    RAISE EXCEPTION 'A proposal''s message can''t be edited; ask for a new proposal.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__ref_body_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__ref_body_guard() TO service_role;
DROP TRIGGER IF EXISTS anw_ref_body_guard ON public.chat_messages;
CREATE TRIGGER anw_ref_body_guard BEFORE UPDATE OF body
  ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION public.anw__ref_body_guard();

-- ── anw_proposals ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.anw_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  di_id uuid NOT NULL REFERENCES public.delegated_identities (id) ON DELETE CASCADE,
  -- ANW_PROPOSABLE_OPS.
  op_name text NOT NULL CONSTRAINT anw_proposals_op_check CHECK (
    op_name IN ('tasks_op_create_with', 'tasks_op_update_with', 'tasks_op_set_status', 'tasks_op_reschedule', 'tasks_op_assign')),
  -- The op's resolved arguments (no p_workspace_id), plus __before: the
  -- changed fields as they were when proposed.
  args jsonb NOT NULL CHECK (jsonb_typeof(args) = 'object'),
  entity_type text NOT NULL CHECK (entity_type IN ('task')),
  -- NULL for a create; then bucket_id is the project it goes into.
  entity_id uuid,
  bucket_id uuid,
  reason text CHECK (reason IS NULL OR char_length(reason) <= 2000),
  base_updated_at timestamptz,
  -- ANW_PROPOSAL_STATES.
  state text NOT NULL DEFAULT 'pending' CONSTRAINT anw_proposals_state_check CHECK (
    state IN ('pending', 'approved', 'rejected', 'stale', 'cancelled', 'failed')),
  decided_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  decided_at timestamptz,
  error text,
  result jsonb,
  message_id uuid REFERENCES public.chat_messages (id) ON DELETE SET NULL,
  -- Replies that neither approve nor reject: {message_id, by, at}. ANW-15's
  -- wakes take them to the D.I.; until then they wait here.
  feedback jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(feedback) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((entity_id IS NULL) = (op_name = 'tasks_op_create_with')),
  CHECK (entity_id IS NOT NULL OR bucket_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS anw_proposals_entity
  ON public.anw_proposals (workspace_id, entity_type, entity_id) WHERE state = 'pending';
CREATE INDEX IF NOT EXISTS anw_proposals_di ON public.anw_proposals (di_id, created_at DESC);
CREATE INDEX IF NOT EXISTS anw_proposals_message ON public.anw_proposals (message_id);
CREATE INDEX IF NOT EXISTS anw_proposals_decided_by ON public.anw_proposals (decided_by) WHERE decided_by IS NOT NULL;

-- Written and read only through the definer functions below.
ALTER TABLE public.anw_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.anw_proposals FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.anw_proposals TO service_role;

-- ── Helpers ─────────────────────────────────────────────────────────────────

-- A proposal as the connector and the app read it.
CREATE OR REPLACE FUNCTION public.anw__proposal_json(p public.anw_proposals)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', p.id,
    'di_id', p.di_id,
    'op_name', p.op_name,
    'args', p.args - '__before',
    'before', coalesce(p.args -> '__before', '{}'::jsonb),
    'entity_type', p.entity_type,
    'entity_id', p.entity_id,
    'bucket_id', p.bucket_id,
    'reason', p.reason,
    'state', p.state,
    'decided_by', p.decided_by,
    'decided_at', p.decided_at,
    'error', p.error,
    'result', p.result,
    'message_id', p.message_id,
    'feedback', p.feedback,
    'created_at', p.created_at)
$$;
REVOKE ALL ON FUNCTION public.anw__proposal_json(public.anw_proposals) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__proposal_json(public.anw_proposals) TO service_role;

-- Text as one plain line of the message: no line breaks, no markup or
-- mentions (<@…>), at most p_max characters.
CREATE OR REPLACE FUNCTION public.anw__plain(p_text text, p_max integer)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  SET search_path = ''
AS $$
  SELECT CASE WHEN char_length(v) > p_max THEN left(v, p_max - 1) || '…' ELSE v END
    FROM (SELECT btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[\r\n]+', ' ', 'g'),
                                      '[*_`<>~|\[\]#@]', '', 'g')) AS v) x
$$;
REVOKE ALL ON FUNCTION public.anw__plain(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__plain(text, integer) TO service_role;

-- One field's value as the message shows it (a person by name, null as "—").
CREATE OR REPLACE FUNCTION public.anw__proposal_value(p_field text, p_value jsonb)
  RETURNS text
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  v text;
BEGIN
  IF p_value IS NULL OR jsonb_typeof(p_value) = 'null' THEN
    RETURN '—';
  END IF;
  v := CASE jsonb_typeof(p_value) WHEN 'string' THEN p_value #>> '{}' ELSE p_value::text END;
  IF p_field IN ('assignee_id', 'owner_id') AND v ~ '^[0-9a-f-]{36}$' THEN
    v := coalesce((SELECT nullif(btrim(pr.display_name), '') FROM public.profiles pr WHERE pr.id = v::uuid), 'someone');
  END IF;
  -- One line each: markup characters and line breaks don't reach the message.
  RETURN public.anw__plain(v, 200);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__proposal_value(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__proposal_value(text, jsonb) TO service_role;

-- Sets a proposal's message state (the app shows the outcome from it).
CREATE OR REPLACE FUNCTION public.anw__mark_message(p_message_id uuid, p_state text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_bypass text := current_setting('share.bypass', true);
BEGIN
  IF p_message_id IS NULL THEN
    RETURN;
  END IF;
  PERFORM set_config('share.bypass', '1', true);
  PERFORM set_config('anw.ref_write', '1', true);
  UPDATE public.chat_messages SET anw_state = p_state WHERE id = p_message_id;
  PERFORM set_config('anw.ref_write', '', true);
  PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__mark_message(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__mark_message(uuid, text) TO service_role;

-- ── anw_op_propose ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.anw_op_propose(
  p_workspace_id uuid, p_op_name text, p_args jsonb, p_reason text DEFAULT NULL)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_di_id uuid := public.perm_di_id();
  v_key uuid := public.module_api_key_id();
  v_di public.delegated_identities;
  v_name text;
  v_args jsonb;
  v_task public.tasks;
  v_task_id uuid;
  v_bucket uuid;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_room uuid;
  v_p public.anw_proposals;
  v_msg public.chat_messages;
  v_body text;
  v_what text;
  v_lines text := '';
  v_field text;
  v_bypass text;
  v_allowed text[];
  v_with jsonb;
  v_hidden boolean;
  v_shortened boolean := false;
  v_raw text;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_di_id IS NULL OR v_key IS NULL THEN
    RAISE EXCEPTION 'Only a D.I. proposes; people make the change themselves.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = v_di_id;
  IF v_di.id IS NULL OR v_di.workspace_id <> p_workspace_id OR v_di.state <> 'active' THEN
    RAISE EXCEPTION 'This D.I. can''t propose in this workspace.' USING ERRCODE = '42501';
  END IF;
  v_name := public.anw__di_name(v_di.principal_id, v_di.workspace_id);
  IF p_op_name IS NULL
     OR p_op_name NOT IN ('tasks_op_create_with', 'tasks_op_update_with', 'tasks_op_set_status', 'tasks_op_reschedule', 'tasks_op_assign') THEN
    RAISE EXCEPTION 'A D.I. proposes only a task''s create, edit, status, schedule or assignee.' USING ERRCODE = '22023';
  END IF;
  -- Watch only reads; Pencil and Act may propose. The key itself must be able
  -- to write tasks (its own scope, before the mandate caps it).
  IF coalesce(v_di.mandate ->> 'tasks', 'watch') NOT IN ('pencil', 'act') THEN
    RAISE EXCEPTION '% has Watch for Tasks; ask %.', v_name,
      coalesce((SELECT nullif(split_part(btrim(pr.display_name), ' ', 1), '') FROM public.profiles pr
                 WHERE pr.id = v_di.principal_id), 'its person')
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.workspace_api_keys k
                  WHERE k.id = v_key AND k.workspace_id = p_workspace_id AND k.scopes ->> 'tasks' = 'edit') THEN
    RAISE EXCEPTION 'This API key can''t change tasks: it needs Tasks: Edit.' USING ERRCODE = '42501';
  END IF;
  IF p_args IS NULL OR jsonb_typeof(p_args) <> 'object' THEN
    RAISE EXCEPTION 'A proposal''s arguments are an object.' USING ERRCODE = '22023';
  END IF;
  -- Each op's arguments by name: anything else is refused, so what is applied
  -- is what the message shows. A status's recurrence pointer and position and
  -- a reschedule's day count are the connector's own; the op works them out.
  v_allowed := CASE p_op_name
    WHEN 'tasks_op_create_with' THEN ARRAY['p_task', 'p_with']
    WHEN 'tasks_op_update_with' THEN ARRAY['p_task_id', 'p_patch', 'p_with']
    WHEN 'tasks_op_set_status' THEN ARRAY['p_task_id', 'p_status', 'p_recurrence', 'p_position']
    WHEN 'tasks_op_reschedule' THEN ARRAY['p_task_id', 'p_scheduled_at', 'p_days']
    WHEN 'tasks_op_assign' THEN ARRAY['p_task_id', 'p_assignee_id'] END;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_args - 'p_workspace_id') k WHERE k <> ALL (v_allowed)) THEN
    RAISE EXCEPTION 'A proposal of % takes only %.', p_op_name, array_to_string(v_allowed, ', ') USING ERRCODE = '22023';
  END IF;
  v_args := p_args - 'p_workspace_id' - 'p_recurrence' - 'p_position' - 'p_days';
  -- What else a create or an edit carries: tags only (no reminders, sessions or imports).
  v_with := coalesce(v_args -> 'p_with', '{}'::jsonb);
  IF jsonb_typeof(v_with) <> 'object' OR EXISTS (
       SELECT 1 FROM jsonb_object_keys(v_with) k
        WHERE k <> ALL (CASE WHEN p_op_name = 'tasks_op_create_with' THEN ARRAY['tags'] ELSE ARRAY['tags_add', 'tags_remove'] END)) THEN
    RAISE EXCEPTION 'A proposal carries tags only, beside the task''s fields.' USING ERRCODE = '22023';
  END IF;
  v_args := v_args - 'p_with' || CASE WHEN v_with = '{}'::jsonb THEN '{}'::jsonb ELSE jsonb_build_object('p_with', v_with) END;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(v_args -> 'p_task') = 'object' THEN v_args -> 'p_task'
                                                 WHEN jsonb_typeof(v_args -> 'p_patch') = 'object' THEN v_args -> 'p_patch'
                                                 ELSE '{}'::jsonb END) k
              WHERE k <> ALL (ARRAY['title', 'description', 'status', 'priority', 'energy_level', 'estimate_minutes',
                                    'duration_minutes', 'due_on', 'due_time', 'scheduled_at', 'starts_at', 'ends_at',
                                    'recurrence', 'section_id', 'team_id', 'bucket_id', 'parent_id', 'assignee_id'])) THEN
    -- The fields the task tools send; never a delete, an archive or bookkeeping.
    RAISE EXCEPTION 'A proposal changes only a task''s title, description, status, priority, energy, estimate, dates, repeat, section, team, project, parent or assignee.'
      USING ERRCODE = '22023';
  END IF;

  IF p_op_name = 'tasks_op_create_with' THEN
    IF jsonb_typeof(v_args -> 'p_task') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'A proposed task needs its fields (p_task).' USING ERRCODE = '22023';
    END IF;
    v_bucket := public.tasks__try_uuid(v_args #>> '{p_task,bucket_id}');
    IF v_bucket IS NULL THEN
      RAISE EXCEPTION 'A proposed task needs its project (bucket_id).' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.buckets b
                    WHERE b.id = v_bucket AND b.workspace_id = p_workspace_id AND b.deleted_at IS NULL)
       OR NOT coalesce(public.perm_can_see_entity(p_workspace_id, 'bucket', v_bucket), false) THEN
      RAISE EXCEPTION 'That project isn''t there.' USING ERRCODE = 'P0002';
    END IF;
    -- Every field it is made with is shown.
    v_after := (v_args -> 'p_task') || v_with;
    v_what := 'a new task in ' || coalesce((SELECT '"' || public.anw__proposal_value('name', to_jsonb(b.name)) || '"'
                                             FROM public.buckets b WHERE b.id = v_bucket), 'a project');
  ELSE
    v_task_id := public.tasks__try_uuid(v_args ->> 'p_task_id');
    SELECT * INTO v_task FROM public.tasks t
     WHERE t.id = v_task_id AND t.workspace_id = p_workspace_id AND t.deleted_at IS NULL;
    IF v_task.id IS NULL OR NOT coalesce(public.perm_can_see_entity(p_workspace_id, 'task', v_task.id), false) THEN
      RAISE EXCEPTION 'That task isn''t there.' USING ERRCODE = 'P0002';
    END IF;
    v_bucket := v_task.bucket_id;
    CASE p_op_name
      WHEN 'tasks_op_update_with' THEN
        IF jsonb_typeof(v_args -> 'p_patch') IS DISTINCT FROM 'object' THEN
          RAISE EXCEPTION 'A proposed edit needs its changes (p_patch).' USING ERRCODE = '22023';
        END IF;
        v_after := (v_args -> 'p_patch') || v_with;
        SELECT coalesce(jsonb_object_agg(k, to_jsonb(v_task) -> k), '{}'::jsonb) INTO v_before
          FROM jsonb_object_keys(v_args -> 'p_patch') k;
      WHEN 'tasks_op_set_status' THEN
        v_after := jsonb_build_object('status', v_args -> 'p_status');
        v_before := jsonb_build_object('status', v_task.status);
      WHEN 'tasks_op_reschedule' THEN
        v_after := jsonb_build_object('scheduled_at', v_args -> 'p_scheduled_at');
        v_before := jsonb_build_object('scheduled_at', v_task.scheduled_at);
      WHEN 'tasks_op_assign' THEN
        v_after := jsonb_build_object('assignee_id', v_args -> 'p_assignee_id');
        v_before := jsonb_build_object('assignee_id', v_task.assignee_id);
    END CASE;
    v_what := 'a change to "' || public.anw__proposal_value('title', to_jsonb(v_task.title)) || '"';
  END IF;

  SELECT c.id INTO v_room FROM public.chat_channels c
   WHERE c.workspace_id = p_workspace_id AND c.anw_room AND c.deleted_at IS NULL AND c.archived_at IS NULL;
  IF v_room IS NULL THEN
    RAISE EXCEPTION 'This workspace has no D.I. channel yet.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.anw_proposals
    (workspace_id, di_id, op_name, args, entity_type, entity_id, bucket_id, reason, base_updated_at)
  VALUES
    (p_workspace_id, v_di.id, p_op_name, v_args || jsonb_build_object('__before', v_before), 'task',
     v_task.id, v_bucket, left(v_reason, 2000), v_task.updated_at)
  RETURNING * INTO v_p;

  -- Someone in the D.I. channel who can't see the item gets no detail of it
  -- (decision 14): the message names neither the item nor its values, and
  -- those who can see it read them through anw_proposal.
  v_hidden := EXISTS (
    SELECT 1 FROM (SELECT wm.user_id FROM public.workspace_members wm WHERE wm.workspace_id = p_workspace_id
                   UNION SELECT w.owner_id FROM public.workspaces w WHERE w.id = p_workspace_id) u
     WHERE u.user_id IS NOT NULL
       AND NOT coalesce(CASE WHEN v_task.id IS NULL THEN public.can_access('bucket', v_bucket, 'view', u.user_id)
                             ELSE public.can_access('task', v_task.id, 'view', u.user_id) END, false));
  IF v_hidden THEN
    v_what := CASE WHEN v_task.id IS NULL THEN 'a new task in a project' ELSE 'a change to a task' END
              || ' not everyone here can see; open it to read the details';
    v_after := '{}'::jsonb;
  END IF;

  -- The message: its person @mentioned, the item, the reason, before → after.
  FOR v_field IN SELECT k FROM jsonb_object_keys(v_after) k ORDER BY k LOOP
    -- A value the line can't show as it is (long, markup, line breaks) says so.
    v_raw := CASE jsonb_typeof(v_after -> v_field) WHEN 'string' THEN v_after ->> v_field
                                                  WHEN 'null' THEN NULL ELSE (v_after -> v_field)::text END;
    IF v_raw IS NOT NULL AND v_field NOT IN ('assignee_id', 'owner_id')
       AND public.anw__proposal_value(v_field, v_after -> v_field) IS DISTINCT FROM v_raw THEN
      v_shortened := true;
    END IF;
    v_lines := v_lines || E'\n• ' || public.anw__plain(v_field, 40) || ': '
      || CASE WHEN v_task.id IS NULL THEN '' ELSE public.anw__proposal_value(v_field, v_before -> v_field) || ' → ' END
      || public.anw__proposal_value(v_field, v_after -> v_field);
  END LOOP;
  v_body := '<@' || v_di.principal_id::text || '> **' || v_name || ' proposes ' || v_what || '.**'
    || CASE WHEN v_reason IS NOT NULL AND NOT v_hidden
            THEN E'\nWhy: ' || public.anw__plain(v_reason, 1000) ELSE '' END
    || v_lines
    || CASE WHEN v_shortened THEN E'\nSome values are shortened here: open the proposal for the exact change.' ELSE '' END
    || E'\nReply approve or reject; anything else goes back to ' || v_name || '.';
  -- Never cut: a message too long to show the change is refused.
  IF char_length(v_body) > 7900 THEN
    RAISE EXCEPTION 'This proposal changes too much for one message: propose fewer fields at a time.' USING ERRCODE = '22023';
  END IF;
  v_msg := public.chat_op_agent_post(p_workspace_id, v_room, v_body, NULL, 'propose',
    CASE WHEN v_task.id IS NULL THEN 'bucket' ELSE 'task' END, coalesce(v_task.id, v_bucket), NULL);

  v_bypass := current_setting('share.bypass', true);
  PERFORM set_config('share.bypass', '1', true);
  PERFORM set_config('anw.ref_write', '1', true);
  UPDATE public.chat_messages
     SET anw_ref_type = 'proposal', anw_ref_id = v_p.id, anw_state = 'pending'
   WHERE id = v_msg.id;
  PERFORM set_config('anw.ref_write', '', true);
  PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);

  UPDATE public.anw_proposals SET message_id = v_msg.id WHERE id = v_p.id RETURNING * INTO v_p;
  RETURN public.anw__proposal_json(v_p);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_op_propose(uuid, text, jsonb, text) FROM PUBLIC, anon, authenticated;
-- A person gets the D.I.-only refusal; the connector calls it as a key.
GRANT EXECUTE ON FUNCTION public.anw_op_propose(uuid, text, jsonb, text) TO authenticated, service_role;

-- ── anw__apply: one branch per op, as the replier ───────────────────────────

CREATE OR REPLACE FUNCTION public.anw__apply(p_proposal_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  p public.anw_proposals;
  a jsonb;
  v_task public.tasks;
  v_out jsonb;
BEGIN
  SELECT * INTO p FROM public.anw_proposals WHERE id = p_proposal_id;
  IF p.id IS NULL THEN
    RAISE EXCEPTION 'That proposal isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  a := p.args;
  -- module_activity_log reads it: "proposed by D.I. <name>".
  PERFORM set_config('anw.proposal_id', p.id::text, true);
  CASE p.op_name
    WHEN 'tasks_op_create_with' THEN
      v_out := public.tasks_op_create_with(p.workspace_id, a -> 'p_task', coalesce(a -> 'p_with', '{}'::jsonb));
      v_out := jsonb_build_object('task_id', v_out #>> '{task,id}');
    WHEN 'tasks_op_update_with' THEN
      SELECT * INTO v_task FROM public.tasks_op_update_with(p.workspace_id, p.entity_id,
        a -> 'p_patch', coalesce(a -> 'p_with', '{}'::jsonb)) LIMIT 1;
      v_out := jsonb_build_object('task_id', p.entity_id);
    WHEN 'tasks_op_set_status' THEN
      v_task := public.tasks_op_set_status(p.workspace_id, p.entity_id, a ->> 'p_status', NULL, NULL);
      v_out := jsonb_build_object('task_id', p.entity_id);
    WHEN 'tasks_op_reschedule' THEN
      v_task := public.tasks_op_reschedule(p.workspace_id, p.entity_id,
        (a ->> 'p_scheduled_at')::timestamptz, NULL);
      v_out := jsonb_build_object('task_id', p.entity_id);
    WHEN 'tasks_op_assign' THEN
      v_task := public.tasks_op_assign(p.workspace_id, p.entity_id, (a ->> 'p_assignee_id')::uuid);
      v_out := jsonb_build_object('task_id', p.entity_id);
  END CASE;
  PERFORM set_config('anw.proposal_id', '', true);
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__apply(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__apply(uuid) TO service_role;

-- ── anw__proposal_decide ────────────────────────────────────────────────────

-- Decide a pending proposal as p_by, who must be the signed-in replier. Returns
-- the words the thread gets when nothing was applied (a refusal, stale, failed,
-- already decided), or NULL when the verdict went through.
CREATE OR REPLACE FUNCTION public.anw__proposal_decide(p_id uuid, p_verdict text, p_by uuid, p_message_id uuid)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  p public.anw_proposals;
  v_di public.delegated_identities;
  v_name text;
  v_task public.tasks;
  v_can_edit boolean;
  v_result jsonb;
  v_error text;
BEGIN
  IF p_by IS NULL OR p_by IS DISTINCT FROM auth.uid() OR p_verdict NOT IN ('approve', 'reject') THEN
    RETURN NULL;
  END IF;
  SELECT * INTO p FROM public.anw_proposals WHERE id = p_id FOR UPDATE;
  IF p.id IS NULL THEN
    RETURN NULL;
  END IF;
  IF p.state <> 'pending' THEN
    RETURN 'This proposal is already ' || p.state || '; nothing changed.';
  END IF;
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = p.di_id;
  v_name := public.anw__di_name(v_di.principal_id, v_di.workspace_id);

  v_can_edit := CASE WHEN p.entity_id IS NULL
                     THEN coalesce(public.can_access('bucket', p.bucket_id, 'edit', p_by), false)
                     ELSE coalesce(public.can_access('task', p.entity_id, 'edit', p_by), false) END;

  IF p_verdict = 'reject' THEN
    IF NOT v_can_edit AND p_by IS DISTINCT FROM v_di.principal_id THEN
      RETURN 'Only someone with edit access to this task, or ' || v_name || '''s person, can reject it.';
    END IF;
    UPDATE public.anw_proposals
       SET state = 'rejected', decided_by = p_by, decided_at = now(), updated_at = now()
     WHERE id = p.id;
    PERFORM public.anw__mark_message(p.message_id, 'rejected');
    RETURN NULL;
  END IF;

  IF NOT v_can_edit THEN
    RETURN 'Only someone with edit access to this task can approve it.';
  END IF;
  -- A D.I. paused, revoked or held to Watch since it proposed gets nothing applied.
  IF v_di.id IS NULL OR v_di.state <> 'active' OR coalesce(v_di.mandate ->> 'tasks', 'watch') NOT IN ('pencil', 'act') THEN
    UPDATE public.anw_proposals
       SET state = 'cancelled', decided_by = p_by, decided_at = now(), updated_at = now(),
           error = v_name || ' can no longer propose this, so nothing was applied.'
     WHERE id = p.id;
    PERFORM public.anw__mark_message(p.message_id, 'cancelled');
    RETURN v_name || ' can no longer propose this, so nothing was applied.';
  END IF;

  -- AC14: a task deleted or changed since the proposal isn't touched.
  IF p.entity_id IS NOT NULL THEN
    SELECT * INTO v_task FROM public.tasks WHERE id = p.entity_id FOR UPDATE;
    IF v_task.id IS NULL OR v_task.deleted_at IS NOT NULL THEN
      v_error := 'The task was deleted after ' || v_name || ' proposed this, so nothing was applied.';
    ELSIF v_task.updated_at IS DISTINCT FROM p.base_updated_at THEN
      v_error := 'The task changed after ' || v_name || ' proposed this, so nothing was applied. Ask for a new proposal.';
    END IF;
    IF v_error IS NOT NULL THEN
      UPDATE public.anw_proposals
         SET state = 'stale', decided_by = p_by, decided_at = now(), error = v_error, updated_at = now()
       WHERE id = p.id;
      PERFORM public.anw__mark_message(p.message_id, 'stale');
      RETURN v_error;
    END IF;
  END IF;

  BEGIN
    v_result := public.anw__apply(p.id);
  EXCEPTION WHEN OTHERS THEN
    v_error := SQLERRM;
  END;
  PERFORM set_config('anw.proposal_id', '', true);
  IF v_error IS NOT NULL THEN
    UPDATE public.anw_proposals
       SET state = 'failed', decided_by = p_by, decided_at = now(), error = v_error, updated_at = now()
     WHERE id = p.id;
    PERFORM public.anw__mark_message(p.message_id, 'failed');
    RETURN 'Couldn''t apply it: ' || v_error;
  END IF;
  UPDATE public.anw_proposals
     SET state = 'approved', decided_by = p_by, decided_at = now(), result = v_result, updated_at = now()
   WHERE id = p.id;
  PERFORM public.anw__mark_message(p.message_id, 'approved');
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__proposal_decide(uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__proposal_decide(uuid, text, uuid, uuid) TO service_role;

-- ── Reply-only answers ──────────────────────────────────────────────────────

-- A person's reply in a proposal's thread decides it or is feedback. The reply
-- itself is never updated here (its own AFTER INSERT); the root's state, the
-- proposal and a server line are other rows.
CREATE OR REPLACE FUNCTION public.anw__reply_decide()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_root public.chat_messages;
  p public.anw_proposals;
  v_word text;
  v_line text;
  v_bypass text;
BEGIN
  -- Replies by D.I.s and apps never decide (the WHEN clause has the rest).
  IF NEW.di_id IS NOT NULL OR NEW.deleted_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_root FROM public.chat_messages WHERE id = NEW.parent_id;
  IF v_root.anw_ref_type IS DISTINCT FROM 'proposal' OR v_root.channel_id <> NEW.channel_id THEN
    RETURN NULL;
  END IF;
  SELECT * INTO p FROM public.anw_proposals WHERE id = v_root.anw_ref_id AND workspace_id = NEW.workspace_id;
  IF p.id IS NULL THEN
    RETURN NULL;
  END IF;

  -- The first word, lower-cased, punctuation stripped.
  v_word := regexp_replace(
    lower(coalesce(substring(btrim(coalesce(NEW.body_text, '')) FROM '^[^[:space:]]+'), '')),
    '[[:punct:]]', '', 'g');

  IF v_word IN ('approve', 'yes', 'ok', 'tak') THEN
    v_line := public.anw__proposal_decide(p.id, 'approve', NEW.author_id, NEW.id);
  ELSIF v_word IN ('reject', 'no', 'nie') THEN
    v_line := public.anw__proposal_decide(p.id, 'reject', NEW.author_id, NEW.id);
  ELSE
    UPDATE public.anw_proposals
       SET feedback = feedback || jsonb_build_array(jsonb_build_object(
             'message_id', NEW.id, 'by', NEW.author_id, 'at', NEW.created_at)),
           updated_at = now()
     WHERE id = p.id;
    -- ANW-15's wakes, once they exist (the statement resolves only when run).
    IF to_regclass('public.anw_wakes') IS NOT NULL THEN
      BEGIN
        INSERT INTO public.anw_wakes (workspace_id, di_id, reason, thread_root_id, message_id)
        VALUES (NEW.workspace_id, p.di_id, 'feedback', v_root.id, NEW.id);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'anw__reply_decide: feedback wake not written: %', SQLERRM;
      END;
    END IF;
    RETURN NULL;
  END IF;

  -- A refusal or a stale or failed apply: a server line in the thread.
  IF v_line IS NOT NULL THEN
    v_bypass := current_setting('share.bypass', true);
    PERFORM set_config('share.bypass', '1', true);
    INSERT INTO public.chat_messages
      (workspace_id, channel_id, parent_id, reply_to_id, author_id, author_kind, author_label, body, format_version, created_at)
    VALUES
      (NEW.workspace_id, NEW.channel_id, v_root.id, NEW.id, NULL, 'api_key', 'Moduo', left(v_line, 4000), 2,
       greatest(clock_timestamp(), NEW.created_at + interval '1 millisecond'));
    UPDATE public.chat_messages
       SET reply_count = reply_count + 1,
           last_reply_at = greatest(coalesce(last_reply_at, NEW.created_at), NEW.created_at)
     WHERE id = v_root.id;
    PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__reply_decide() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__reply_decide() TO service_role;
DROP TRIGGER IF EXISTS anw_reply_decide ON public.chat_messages;
CREATE TRIGGER anw_reply_decide AFTER INSERT ON public.chat_messages
  FOR EACH ROW
  WHEN (NEW.parent_id IS NOT NULL AND NEW.author_kind = 'user' AND NEW.kind = 'message')
  EXECUTE FUNCTION public.anw__reply_decide();

-- ── anw_proposal: the read ──────────────────────────────────────────────────

-- A proposal by id, for whoever can see its item (the D.I. through its key:
-- perm_actor_id() is its person). One answer for missing and hidden.
CREATE OR REPLACE FUNCTION public.anw_proposal(p_workspace_id uuid, p_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  p public.anw_proposals;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF public.perm_actor_id() IS NULL OR public.tasks_module_permission(p_workspace_id) = 'none' THEN
    RAISE EXCEPTION 'That proposal isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO p FROM public.anw_proposals WHERE id = p_id AND workspace_id = p_workspace_id;
  IF p.id IS NULL
     OR NOT coalesce(CASE WHEN p.entity_id IS NULL
                          THEN public.perm_can_see_entity(p_workspace_id, 'bucket', p.bucket_id)
                          ELSE public.perm_can_see_entity(p_workspace_id, p.entity_type, p.entity_id) END, false) THEN
    RAISE EXCEPTION 'That proposal isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  RETURN public.anw__proposal_json(p);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_proposal(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_proposal(uuid, uuid) TO authenticated, service_role;

-- ── module_activity_log: "proposed by D.I. <name>" ──────────────────────────
-- 20261201040000's body; the signed-in branch adds the proposal it applies.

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
    INSERT INTO public.module_activity
      (workspace_id, module, entity_type, entity_id, op,
       actor_type, actor_id, actor_label, payload)
    VALUES (
      p_workspace_id, p_module, p_entity_type, p_entity_id, p_op,
      'di', v_di.o_di_id, v_di.o_label,
      -- The person it acts for: the trail colours the D.I.'s avatar by them.
      coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('di_person_id', v_di.o_principal_id)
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
