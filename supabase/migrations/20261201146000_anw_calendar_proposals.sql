-- ANW-10 (specs/anw-v1.md decision 10; AC12, AC15): calendar proposals.
--
-- * ANW_PROPOSABLE_OPS gains the calendar event ops: create, update (a move is
--   an update of its times), delete, and one occurrence of a repeat in its own
--   form (calendar_op_event_occurrence_update / _delete). anw_proposals takes
--   entity_type 'event'; entity_id is the event (the series for an occurrence),
--   NULL for a create.
-- * anw_op_propose: a calendar op goes to anw__propose_event, the task ops keep
--   20261201050000's body. The D.I. proposes only on its person's own native
--   events (PERM-0: an event is its owner's), under Pencil or Act for Calendar,
--   with a key that has Calendar: Edit.
-- * anw__apply: one hand-written branch per calendar op, as the replier.
-- * anw__proposal_decide: an event's proposal is decided only by the event's
--   owner (a create: the D.I.'s person), since only the owner can change it;
--   the event changed or deleted since the proposal makes it stale.
-- * anw_proposal / anw_item_proposals answer for events (Calendar permission).
-- * anw_calendar_proposals(ws): the caller's pending proposed creates and moves
--   with their new times, which the calendar draws as dashed blocks (AC15).
-- Additive and re-runnable. Built on 20261201050000 (propose, apply, decide,
-- read), 20261201090000 (anw_item_proposals) and 20261201130000 (a proposed
-- create's itemless message passes chat__agent_post_gate).
-- Decision 14 (CTO, 2026-12-01): an event proposal's message never names the
-- event while anyone in the D.I. channel can't see it; its person reads the
-- details on the event's line, the dashed block and anw_proposal.

SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
  IF to_regprocedure('public.anw_op_propose(uuid, text, jsonb, text)') IS NULL
     OR to_regprocedure('public.anw__proposal_decide(uuid, text, uuid, uuid)') IS NULL
     OR to_regprocedure('public.calendar_op_event_occurrence_update(uuid, uuid, timestamptz, jsonb)') IS NULL
     OR to_regprocedure('public.chat__key_actor(text)') IS NULL
     OR to_regprocedure('public.anw_item_proposals(uuid, text, uuid)') IS NULL
     OR to_regprocedure('public.chat__agent_post_gate(uuid, uuid, boolean)') IS NULL THEN
    RAISE EXCEPTION 'ANW-8, ANW-9, ANW-11, the room gates or CALR-11 (20261201050000, 20261201090000, 20261201060000, 20261201130000, 20261028170000) are not applied; apply them first.';
  END IF;
END;
$guard$;

-- ── anw_proposals: calendar ops and events ──────────────────────────────────

DO $do$
DECLARE
  r record;
BEGIN
  -- 20261201050000's unnamed CHECKs that name only tasks.
  FOR r IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'public.anw_proposals'::regclass AND contype = 'c'
              AND (pg_get_constraintdef(oid) LIKE '%(entity_id IS NULL) = (op_name = ''tasks_op_create_with''::text)%'
                   OR pg_get_constraintdef(oid) LIKE '%(entity_id IS NOT NULL) OR (bucket_id IS NOT NULL)%'
                   OR conname IN ('anw_proposals_entity_type_check', 'anw_proposals_op_check')) LOOP
    EXECUTE format('ALTER TABLE public.anw_proposals DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $do$;

-- ANW_PROPOSABLE_OPS (supabase/functions/_shared/contracts/vocabularies.ts).
ALTER TABLE public.anw_proposals ADD CONSTRAINT anw_proposals_op_check CHECK (
  op_name IN ('tasks_op_create_with', 'tasks_op_update_with', 'tasks_op_set_status', 'tasks_op_reschedule', 'tasks_op_assign', 'calendar_op_event_create', 'calendar_op_event_update', 'calendar_op_event_delete', 'calendar_op_event_occurrence_update', 'calendar_op_event_occurrence_delete'));
ALTER TABLE public.anw_proposals ADD CONSTRAINT anw_proposals_entity_type_check CHECK (
  entity_type IN ('task', 'event')
  AND (entity_type = 'event') = (op_name LIKE 'calendar\_op\_%'));
-- A create has no item yet; a task's create names its project.
ALTER TABLE public.anw_proposals ADD CONSTRAINT anw_proposals_entity_check CHECK (
  (entity_id IS NULL) = (op_name IN ('tasks_op_create_with', 'calendar_op_event_create'))
  AND (entity_type <> 'task' OR entity_id IS NOT NULL OR bucket_id IS NOT NULL));

-- ── Helpers ─────────────────────────────────────────────────────────────────

-- The calendar_op_event_update patch keys a proposal may carry, and the column
-- each reads before (the event's own fields; never its owner or bookkeeping).
CREATE OR REPLACE FUNCTION public.anw__event_field(p_key text)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  SET search_path = ''
AS $$
  SELECT CASE p_key
    WHEN 'title' THEN 'title'
    WHEN 'description' THEN 'description'
    WHEN 'startsAt' THEN 'start_time'
    WHEN 'endsAt' THEN 'end_time'
    WHEN 'allDay' THEN 'all_day'
    WHEN 'rrule' THEN 'recurrence_rule'
    WHEN 'location' THEN 'location'
    WHEN 'attendees' THEN 'attendees'
    WHEN 'conferenceUrl' THEN 'conference_url'
    WHEN 'isPrivate' THEN 'is_private'
    WHEN 'calendarId' THEN 'calendar_ref'
  END
$$;
REVOKE ALL ON FUNCTION public.anw__event_field(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__event_field(text) TO service_role;

-- What one occurrence is now: its live override, else the series at that start.
-- o_version is what a later change moves (the override's, else the series').
CREATE OR REPLACE FUNCTION public.anw__event_occurrence(p_series_id uuid, p_original_start timestamptz)
  RETURNS TABLE (o_event jsonb, o_starts timestamptz, o_ends timestamptz, o_version timestamptz)
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  s public.calendar_events;
  o public.calendar_events;
BEGIN
  SELECT * INTO s FROM public.calendar_events WHERE id = p_series_id;
  IF s.id IS NULL THEN
    RETURN;
  END IF;
  SELECT * INTO o FROM public.calendar_events
   WHERE series_id = s.id AND original_start = p_original_start AND deleted_at IS NULL;
  IF o.id IS NOT NULL THEN
    RETURN QUERY SELECT to_jsonb(o), o.start_time, o.end_time, greatest(s.updated_at, o.updated_at);
  ELSE
    RETURN QUERY SELECT to_jsonb(s) || jsonb_build_object('start_time', p_original_start,
                                                           'end_time', p_original_start + (s.end_time - s.start_time)),
                        p_original_start, p_original_start + (s.end_time - s.start_time), s.updated_at;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__event_occurrence(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__event_occurrence(uuid, timestamptz) TO service_role;

-- The version an event proposal was made against, now (NULL when the event
-- or its series is gone).
CREATE OR REPLACE FUNCTION public.anw__event_version(p public.anw_proposals)
  RETURNS timestamptz
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v timestamptz;
BEGIN
  IF p.entity_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE id = p.entity_id AND deleted_at IS NULL) THEN
    RETURN NULL;
  END IF;
  IF p.op_name IN ('calendar_op_event_occurrence_update', 'calendar_op_event_occurrence_delete') THEN
    SELECT o.o_version INTO v FROM public.anw__event_occurrence(p.entity_id, (p.args ->> 'p_original_start')::timestamptz) o;
    RETURN v;
  END IF;
  RETURN (SELECT updated_at FROM public.calendar_events WHERE id = p.entity_id);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__event_version(public.anw_proposals) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__event_version(public.anw_proposals) TO service_role;

-- ── anw__propose_event: a calendar op as a proposal ─────────────────────────

-- Called by anw_op_propose for a calendar op, after its D.I. checks.
CREATE OR REPLACE FUNCTION public.anw__propose_event(
  p_workspace_id uuid, p_di public.delegated_identities, p_op_name text, p_args jsonb, p_reason text)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_key uuid := public.module_api_key_id();
  v_name text := public.anw__di_name(p_di.principal_id, p_di.workspace_id);
  v_allowed text[];
  v_args jsonb;
  v_patch jsonb;
  e public.calendar_events;
  v_occ record;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_base timestamptz;
  v_what text;
  v_hidden boolean;
  v_p public.anw_proposals;
  v_msg public.chat_messages;
  v_room public.chat_channels;
  v_lines text := '';
  v_field text;
  v_raw text;
  v_shortened boolean := false;
  v_body text;
  v_bypass text;
  v_actor record;
  v_stored text;
  v_people uuid[];
  v_teams uuid[];
  v_everyone boolean;
  v_label text;
  v_starts timestamptz;
  v_ends timestamptz;
BEGIN
  -- Watch only reads; Pencil and Act may propose. The key must be able to
  -- write the calendar itself (its own scope, before the mandate caps it).
  IF coalesce(p_di.mandate ->> 'calendar', 'watch') NOT IN ('pencil', 'act') THEN
    RAISE EXCEPTION '% has Watch for Calendar; ask %.', v_name,
      coalesce((SELECT nullif(split_part(btrim(pr.display_name), ' ', 1), '') FROM public.profiles pr
                 WHERE pr.id = p_di.principal_id), 'its person')
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.workspace_api_keys k
                  WHERE k.id = v_key AND k.workspace_id = p_workspace_id AND k.scopes ->> 'calendar' = 'edit') THEN
    RAISE EXCEPTION 'This API key can''t change the calendar: it needs Calendar: Edit.' USING ERRCODE = '42501';
  END IF;
  IF p_args IS NULL OR jsonb_typeof(p_args) <> 'object' THEN
    RAISE EXCEPTION 'A proposal''s arguments are an object.' USING ERRCODE = '22023';
  END IF;
  -- Each op's arguments by name: what is applied is what the message shows.
  v_allowed := CASE p_op_name
    WHEN 'calendar_op_event_create' THEN ARRAY['p_title', 'p_starts_at', 'p_ends_at', 'p_all_day', 'p_rrule',
      'p_description', 'p_calendar_id', 'p_location', 'p_attendees', 'p_conference_url', 'p_is_private']
    WHEN 'calendar_op_event_update' THEN ARRAY['p_event_id', 'p_patch']
    WHEN 'calendar_op_event_delete' THEN ARRAY['p_event_id']
    WHEN 'calendar_op_event_occurrence_update' THEN ARRAY['p_series_id', 'p_original_start', 'p_patch']
    WHEN 'calendar_op_event_occurrence_delete' THEN ARRAY['p_series_id', 'p_original_start'] END;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_args - 'p_workspace_id') k WHERE k <> ALL (v_allowed)) THEN
    RAISE EXCEPTION 'A proposal of % takes only %.', p_op_name, array_to_string(v_allowed, ', ') USING ERRCODE = '22023';
  END IF;
  v_args := p_args - 'p_workspace_id';
  v_patch := v_args -> 'p_patch';
  IF p_op_name IN ('calendar_op_event_update', 'calendar_op_event_occurrence_update') THEN
    IF jsonb_typeof(v_patch) IS DISTINCT FROM 'object' OR v_patch = '{}'::jsonb THEN
      RAISE EXCEPTION 'A proposed edit needs its changes (p_patch).' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_patch) k WHERE public.anw__event_field(k) IS NULL)
       OR (p_op_name = 'calendar_op_event_occurrence_update' AND v_patch ? 'rrule') THEN
      RAISE EXCEPTION 'A proposal changes only an event''s title, notes, times, all-day, repeat, place, people, link, privacy or calendar (one occurrence: not its repeat).'
        USING ERRCODE = '22023';
    END IF;
    -- Times that can't be read are refused now, not at the approving reply.
    PERFORM (v_patch ->> 'startsAt')::timestamptz, (v_patch ->> 'endsAt')::timestamptz;
    -- So are flags that aren't true or false (the calendar's read casts them).
    IF coalesce(jsonb_typeof(v_patch -> 'allDay'), 'boolean') <> 'boolean'
       OR coalesce(jsonb_typeof(v_patch -> 'isPrivate'), 'boolean') <> 'boolean' THEN
      RAISE EXCEPTION 'allDay and isPrivate are true or false.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_op_name = 'calendar_op_event_create' THEN
    IF btrim(coalesce(v_args ->> 'p_title', '')) = '' THEN
      RAISE EXCEPTION 'A proposed event needs a title.' USING ERRCODE = '22023';
    END IF;
    v_starts := (v_args ->> 'p_starts_at')::timestamptz;
    v_ends := (v_args ->> 'p_ends_at')::timestamptz;
    IF v_starts IS NULL OR v_ends IS NULL OR v_ends <= v_starts THEN
      RAISE EXCEPTION 'A proposed event needs a valid time range.' USING ERRCODE = '22023';
    END IF;
    IF coalesce(jsonb_typeof(v_args -> 'p_all_day'), 'boolean') NOT IN ('boolean', 'null')
       OR coalesce(jsonb_typeof(v_args -> 'p_is_private'), 'boolean') NOT IN ('boolean', 'null') THEN
      RAISE EXCEPTION 'p_all_day and p_is_private are true or false.' USING ERRCODE = '22023';
    END IF;
    -- Every field it is made with is shown, by the patch's names.
    SELECT coalesce(jsonb_object_agg(CASE x.k WHEN 'p_title' THEN 'title' WHEN 'p_starts_at' THEN 'startsAt'
             WHEN 'p_ends_at' THEN 'endsAt' WHEN 'p_all_day' THEN 'allDay' WHEN 'p_rrule' THEN 'rrule'
             WHEN 'p_description' THEN 'description' WHEN 'p_calendar_id' THEN 'calendarId'
             WHEN 'p_location' THEN 'location' WHEN 'p_attendees' THEN 'attendees'
             WHEN 'p_conference_url' THEN 'conferenceUrl' WHEN 'p_is_private' THEN 'isPrivate' END, x.v), '{}'::jsonb)
      INTO v_after FROM jsonb_each(v_args) x(k, v);
    v_what := 'a new event "' || public.anw__proposal_value('title', v_args -> 'p_title') || '"';
  ELSE
    -- Only its person's own live native event (PERM-0: someone else's reads as absent).
    SELECT * INTO e FROM public.calendar_events ce
     WHERE ce.id = public.tasks__try_uuid(coalesce(v_args ->> 'p_event_id', v_args ->> 'p_series_id'))
       AND ce.workspace_id = p_workspace_id AND ce.deleted_at IS NULL
       AND ce.owner_id = p_di.principal_id;
    IF e.id IS NULL OR NOT coalesce(public.perm_can_see_entity(p_workspace_id, 'event', e.id), false) THEN
      RAISE EXCEPTION 'That event isn''t there.' USING ERRCODE = 'P0002';
    END IF;
    IF e.source_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'This event is managed in its source calendar and is read-only here.' USING ERRCODE = '22023';
    END IF;
    v_base := e.updated_at;
    IF p_op_name IN ('calendar_op_event_occurrence_update', 'calendar_op_event_occurrence_delete') THEN
      -- One occurrence of a repeat: the occurrence form (CALR-11).
      IF e.recurrence_rule IS NULL OR e.series_id IS NOT NULL THEN
        RAISE EXCEPTION 'This event doesn''t repeat, so it has no occurrences to change.' USING ERRCODE = '22023';
      END IF;
      IF (v_args ->> 'p_original_start')::timestamptz IS NULL
         OR (v_args ->> 'p_original_start')::timestamptz < e.start_time THEN
        RAISE EXCEPTION 'That isn''t an occurrence of this event.' USING ERRCODE = '22023';
      END IF;
      SELECT * INTO v_occ FROM public.anw__event_occurrence(e.id, (v_args ->> 'p_original_start')::timestamptz);
      v_base := v_occ.o_version;
      IF p_op_name = 'calendar_op_event_occurrence_update' THEN
        SELECT coalesce(jsonb_object_agg(k, v_occ.o_event -> public.anw__event_field(k)), '{}'::jsonb)
          INTO v_before FROM jsonb_object_keys(v_patch) k;
        v_after := v_patch;
        v_what := 'a change to one occurrence of "' || public.anw__proposal_value('title', to_jsonb(e.title)) || '"';
      ELSE
        v_before := jsonb_build_object('startsAt', v_occ.o_starts);
        v_what := 'deleting one occurrence of "' || public.anw__proposal_value('title', to_jsonb(e.title)) || '"';
      END IF;
    ELSIF p_op_name = 'calendar_op_event_update' THEN
      SELECT coalesce(jsonb_object_agg(k, to_jsonb(e) -> public.anw__event_field(k)), '{}'::jsonb)
        INTO v_before FROM jsonb_object_keys(v_patch) k;
      v_after := v_patch;
      v_what := 'a change to "' || public.anw__proposal_value('title', to_jsonb(e.title)) || '"'
        || CASE WHEN e.recurrence_rule IS NOT NULL THEN ' (every occurrence)' ELSE '' END;
    ELSE
      v_before := jsonb_build_object('startsAt', e.start_time);
      v_what := 'deleting "' || public.anw__proposal_value('title', to_jsonb(e.title)) || '"'
        || CASE WHEN e.recurrence_rule IS NOT NULL THEN ' and every occurrence' ELSE '' END;
    END IF;
  END IF;

  SELECT * INTO v_room FROM public.chat_channels c
   WHERE c.workspace_id = p_workspace_id AND c.anw_room AND c.deleted_at IS NULL AND c.archived_at IS NULL;
  IF v_room.id IS NULL THEN
    RAISE EXCEPTION 'This workspace has no D.I. channel yet.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.anw_proposals
    (workspace_id, di_id, op_name, args, entity_type, entity_id, bucket_id, reason, base_updated_at)
  VALUES
    (p_workspace_id, p_di.id, p_op_name, v_args || jsonb_build_object('__before', v_before), 'event',
     e.id, NULL, left(nullif(btrim(coalesce(p_reason, '')), ''), 2000), v_base)
  RETURNING * INTO v_p;

  -- Decision 14: someone in the D.I. channel who can't see the event gets no
  -- detail of it. A new event will be its person's alone, so a create is
  -- hidden whenever anyone else is here; its person reads it on the dashed
  -- block and through anw_proposal.
  v_hidden := EXISTS (
    SELECT 1 FROM (SELECT wm.user_id FROM public.workspace_members wm WHERE wm.workspace_id = p_workspace_id
                   UNION SELECT w.owner_id FROM public.workspaces w WHERE w.id = p_workspace_id) u
     WHERE u.user_id IS NOT NULL
       AND CASE WHEN e.id IS NULL THEN u.user_id <> p_di.principal_id
                ELSE NOT coalesce(public.can_access('event', e.id, 'view', u.user_id), false) END);
  IF v_hidden THEN
    -- The verb stays (it names nothing): a delete never reads as an edit.
    v_what := CASE
      WHEN e.id IS NULL THEN 'a new event on their calendar (a dashed block there until decided)'
      WHEN p_op_name = 'calendar_op_event_delete'
        THEN 'deleting an event not everyone here can see'
             || CASE WHEN e.recurrence_rule IS NOT NULL THEN ', every occurrence' ELSE '' END
             || '; its person reads the details on the event'
      WHEN p_op_name = 'calendar_op_event_occurrence_delete'
        THEN 'deleting one occurrence of an event not everyone here can see; its person reads the details on the event'
      WHEN p_op_name = 'calendar_op_event_occurrence_update'
        THEN 'a change to one occurrence of an event not everyone here can see; its person reads the details on the event'
      ELSE 'a change to an event not everyone here can see; its person reads the details on the event' END;
    v_after := '{}'::jsonb;
    v_before := '{}'::jsonb;
  END IF;

  -- The message: its person @mentioned, the event, the reason, before → after.
  FOR v_field IN SELECT k FROM jsonb_object_keys(v_after) k ORDER BY k LOOP
    v_raw := CASE jsonb_typeof(v_after -> v_field) WHEN 'string' THEN v_after ->> v_field
                                                  WHEN 'null' THEN NULL ELSE (v_after -> v_field)::text END;
    IF v_raw IS NOT NULL AND public.anw__proposal_value(v_field, v_after -> v_field) IS DISTINCT FROM v_raw THEN
      v_shortened := true;
    END IF;
    v_lines := v_lines || E'\n• ' || public.anw__plain(v_field, 40) || ': '
      || CASE WHEN e.id IS NULL THEN '' ELSE public.anw__proposal_value(v_field, v_before -> v_field) || ' → ' END
      || public.anw__proposal_value(v_field, v_after -> v_field);
  END LOOP;
  v_body := '<@' || p_di.principal_id::text || '> **' || v_name || ' proposes ' || v_what || '.**'
    || CASE WHEN nullif(btrim(coalesce(p_reason, '')), '') IS NOT NULL AND NOT v_hidden
            THEN E'\nWhy: ' || public.anw__plain(p_reason, 1000) ELSE '' END
    || v_lines
    || CASE WHEN v_shortened THEN E'\nSome values are shortened here: open the proposal for the exact change.' ELSE '' END
    || E'\nReply approve or reject; anything else goes back to ' || v_name || '.';
  IF char_length(v_body) > 7900 THEN
    RAISE EXCEPTION 'This proposal changes too much for one message: propose fewer fields at a time.' USING ERRCODE = '22023';
  END IF;

  IF e.id IS NOT NULL THEN
    -- A thread about the event, as the task proposals post.
    v_msg := public.chat_op_agent_post(p_workspace_id, v_room.id, v_body, NULL, 'propose', 'event', e.id, NULL);
    v_bypass := current_setting('share.bypass', true);
    PERFORM set_config('share.bypass', '1', true);
    PERFORM set_config('anw.ref_write', '1', true);
    UPDATE public.chat_messages
       SET anw_ref_type = 'proposal', anw_ref_id = v_p.id, anw_state = 'pending'
     WHERE id = v_msg.id;
    PERFORM set_config('anw.ref_write', '', true);
    PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
  ELSE
    -- A new event is no item yet, and a D.I. thread through chat_op_agent_post
    -- is about one: the message is written here, as ANW-11's itemless
    -- questions are (20261201060000's anw_op_ask), with no topic and so no
    -- type (chat_messages_topic_check: a typed message is about an item).
    PERFORM set_config('anw.room_post', p_di.id::text, true);
    v_actor := public.chat__key_actor('edit');
    IF v_actor.workspace_id IS DISTINCT FROM p_workspace_id THEN
      RAISE EXCEPTION 'This API key belongs to another workspace.' USING ERRCODE = '42501';
    END IF;
    -- The channel gates every post through a key passes (archived, removed,
    -- role, managers-only): 20261201130000's chat__agent_post_gate.
    PERFORM public.chat__agent_post_gate(v_room.id, v_actor.creator, v_actor.private_ok);
    PERFORM public.chat__check_body(v_body);
    v_stored := public.chat__v1_to_v2(v_body);
    PERFORM public.chat__check_body(v_stored);
    SELECT mt.people, mt.teams, mt.everyone INTO v_people, v_teams, v_everyone
      FROM public.chat__read_mentions(v_room, v_stored, v_actor.creator) mt;
    SELECT k.name INTO v_label FROM public.workspace_api_keys k WHERE k.id = v_key;
    PERFORM set_config('anw.ref_write', '1', true);
    INSERT INTO public.chat_messages
      (workspace_id, channel_id, author_id, author_kind, author_label, api_key_id,
       body, format_version, mentioned_user_ids, mentioned_team_ids, mentions_everyone,
       di_act, anw_ref_type, anw_ref_id, anw_state)
    VALUES
      (p_workspace_id, v_room.id, v_actor.creator, 'api_key',
       left(coalesce(nullif(btrim(v_label), ''), 'An app'), 80), v_key,
       v_stored, 2, v_people, v_teams, v_everyone,
       NULL, 'proposal', v_p.id, 'pending')
    RETURNING * INTO v_msg;
    PERFORM set_config('anw.ref_write', '', true);
    UPDATE public.chat_channels SET last_message_at = v_msg.created_at
     WHERE id = v_room.id AND (last_message_at IS NULL OR last_message_at < v_msg.created_at);
    PERFORM public.chat__link_mentions(v_msg, v_actor.creator);
    PERFORM public.chat__fan_out(v_msg, v_room, v_actor.creator);
    PERFORM set_config('anw.room_post', '', true);
  END IF;

  UPDATE public.anw_proposals SET message_id = v_msg.id WHERE id = v_p.id RETURNING * INTO v_p;
  RETURN public.anw__proposal_json(v_p);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__propose_event(uuid, public.delegated_identities, text, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__propose_event(uuid, public.delegated_identities, text, jsonb, text) TO service_role;

-- ── anw_op_propose: 20261201050000's body, calendar ops to the helper ───────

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
  -- ANW-10: the calendar's ops.
  IF p_op_name IN ('calendar_op_event_create', 'calendar_op_event_update', 'calendar_op_event_delete',
                   'calendar_op_event_occurrence_update', 'calendar_op_event_occurrence_delete') THEN
    RETURN public.anw__propose_event(p_workspace_id, v_di, p_op_name, p_args, p_reason);
  END IF;
  IF p_op_name IS NULL
     OR p_op_name NOT IN ('tasks_op_create_with', 'tasks_op_update_with', 'tasks_op_set_status', 'tasks_op_reschedule', 'tasks_op_assign') THEN
    RAISE EXCEPTION 'A D.I. proposes only a task''s create, edit, status, schedule or assignee, or an event''s create, edit or delete.' USING ERRCODE = '22023';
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

  FOR v_field IN SELECT k FROM jsonb_object_keys(v_after) k ORDER BY k LOOP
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
GRANT EXECUTE ON FUNCTION public.anw_op_propose(uuid, text, jsonb, text) TO authenticated, service_role;

-- ── anw__apply: 20261201050000's branches, plus the calendar's ──────────────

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
  v_event public.calendar_events;
  v_out jsonb;
BEGIN
  SELECT * INTO p FROM public.anw_proposals WHERE id = p_proposal_id;
  IF p.id IS NULL THEN
    RAISE EXCEPTION 'That proposal isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  a := p.args;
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
    -- ANW-10: the calendar's, each through its own op (as the replier: the
    -- event is theirs).
    WHEN 'calendar_op_event_create' THEN
      v_event := public.calendar_op_event_create(
        p.workspace_id, a ->> 'p_title', (a ->> 'p_starts_at')::timestamptz, (a ->> 'p_ends_at')::timestamptz,
        coalesce((a ->> 'p_all_day')::boolean, false), nullif(a ->> 'p_rrule', ''),
        coalesce(a ->> 'p_description', ''), (a ->> 'p_calendar_id')::uuid, a ->> 'p_location',
        coalesce(a -> 'p_attendees', '[]'::jsonb), a ->> 'p_conference_url', NULL,
        coalesce((a ->> 'p_is_private')::boolean, false));
      v_out := jsonb_build_object('event_id', v_event.id);
    WHEN 'calendar_op_event_update' THEN
      v_event := public.calendar_op_event_update(p.workspace_id, p.entity_id, a -> 'p_patch');
      v_out := jsonb_build_object('event_id', p.entity_id);
    WHEN 'calendar_op_event_delete' THEN
      PERFORM public.calendar_op_event_delete(p.workspace_id, p.entity_id);
      v_out := jsonb_build_object('event_id', p.entity_id);
    WHEN 'calendar_op_event_occurrence_update' THEN
      v_event := public.calendar_op_event_occurrence_update(p.workspace_id, p.entity_id,
        (a ->> 'p_original_start')::timestamptz, a -> 'p_patch');
      v_out := jsonb_build_object('event_id', v_event.id, 'series_id', p.entity_id);
    WHEN 'calendar_op_event_occurrence_delete' THEN
      PERFORM public.calendar_op_event_occurrence_delete(p.workspace_id, p.entity_id,
        (a ->> 'p_original_start')::timestamptz);
      v_out := jsonb_build_object('series_id', p.entity_id);
  END CASE;
  PERFORM set_config('anw.proposal_id', '', true);
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__apply(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__apply(uuid) TO service_role;

-- ── anw__proposal_decide: 20261201050000's body, events beside tasks ────────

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
  v_event boolean;
  v_noun text;
  v_owner uuid;
  v_module text;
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
  v_event := p.entity_type = 'event';
  v_noun := CASE WHEN v_event THEN 'event' ELSE 'task' END;
  v_module := CASE WHEN v_event THEN 'calendar' ELSE 'tasks' END;

  IF v_event THEN
    -- An event is its owner's (PERM-0): only they change it, so only they
    -- decide. A new one would be the D.I.'s person's.
    v_owner := CASE WHEN p.entity_id IS NULL THEN v_di.principal_id
                    ELSE (SELECT ce.owner_id FROM public.calendar_events ce WHERE ce.id = p.entity_id) END;
    v_can_edit := p_by = v_owner;
  ELSE
    v_can_edit := CASE WHEN p.entity_id IS NULL
                       THEN coalesce(public.can_access('bucket', p.bucket_id, 'edit', p_by), false)
                       ELSE coalesce(public.can_access('task', p.entity_id, 'edit', p_by), false) END;
  END IF;

  IF p_verdict = 'reject' THEN
    IF NOT v_can_edit AND p_by IS DISTINCT FROM v_di.principal_id THEN
      RETURN CASE WHEN v_event THEN 'Only ' || v_name || '''s person, whose calendar it is, can reject it.'
                  ELSE 'Only someone with edit access to this task, or ' || v_name || '''s person, can reject it.' END;
    END IF;
    UPDATE public.anw_proposals
       SET state = 'rejected', decided_by = p_by, decided_at = now(), updated_at = now()
     WHERE id = p.id;
    PERFORM public.anw__mark_message(p.message_id, 'rejected');
    RETURN NULL;
  END IF;

  IF NOT v_can_edit THEN
    RETURN CASE WHEN v_event THEN 'Only ' || v_name || '''s person, whose calendar it is, can approve it.'
                ELSE 'Only someone with edit access to this task can approve it.' END;
  END IF;
  IF v_di.id IS NULL OR v_di.state <> 'active' OR coalesce(v_di.mandate ->> v_module, 'watch') NOT IN ('pencil', 'act') THEN
    UPDATE public.anw_proposals
       SET state = 'cancelled', decided_by = p_by, decided_at = now(), updated_at = now(),
           error = v_name || ' can no longer propose this, so nothing was applied.'
     WHERE id = p.id;
    PERFORM public.anw__mark_message(p.message_id, 'cancelled');
    RETURN v_name || ' can no longer propose this, so nothing was applied.';
  END IF;

  -- AC14: an item deleted or changed since the proposal isn't touched.
  IF p.entity_id IS NOT NULL THEN
    IF v_event THEN
      PERFORM 1 FROM public.calendar_events WHERE id = p.entity_id FOR UPDATE;
      IF NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE id = p.entity_id AND deleted_at IS NULL) THEN
        v_error := 'The event was deleted after ' || v_name || ' proposed this, so nothing was applied.';
      ELSIF public.anw__event_version(p) IS DISTINCT FROM p.base_updated_at THEN
        v_error := 'The event changed after ' || v_name || ' proposed this, so nothing was applied. Ask for a new proposal.';
      END IF;
    ELSE
      SELECT * INTO v_task FROM public.tasks WHERE id = p.entity_id FOR UPDATE;
      IF v_task.id IS NULL OR v_task.deleted_at IS NOT NULL THEN
        v_error := 'The task was deleted after ' || v_name || ' proposed this, so nothing was applied.';
      ELSIF v_task.updated_at IS DISTINCT FROM p.base_updated_at THEN
        v_error := 'The task changed after ' || v_name || ' proposed this, so nothing was applied. Ask for a new proposal.';
      END IF;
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

-- ── Reads ───────────────────────────────────────────────────────────────────

-- Whether the caller may read an event proposal: its event, or (a create)
-- being the D.I.'s person, whose calendar it would go on.
CREATE OR REPLACE FUNCTION public.anw__event_proposal_visible(p public.anw_proposals)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
  SELECT public.calendar_module_permission(p.workspace_id) <> 'none'
     AND CASE WHEN p.entity_id IS NULL
              THEN public.perm_actor_id() = (SELECT d.principal_id FROM public.delegated_identities d WHERE d.id = p.di_id)
              ELSE coalesce(public.perm_can_see_entity(p.workspace_id, 'event', p.entity_id), false) END
$$;
REVOKE ALL ON FUNCTION public.anw__event_proposal_visible(public.anw_proposals) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__event_proposal_visible(public.anw_proposals) TO service_role;

-- anw_proposal (20261201050000), answering for events by Calendar permission.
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
  IF public.perm_actor_id() IS NULL THEN
    RAISE EXCEPTION 'That proposal isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO p FROM public.anw_proposals WHERE id = p_id AND workspace_id = p_workspace_id;
  IF p.id IS NULL
     OR (p.entity_type = 'event' AND NOT coalesce(public.anw__event_proposal_visible(p), false))
     OR (p.entity_type = 'task' AND (
           public.tasks_module_permission(p_workspace_id) = 'none'
           OR NOT coalesce(CASE WHEN p.entity_id IS NULL
                                THEN public.perm_can_see_entity(p_workspace_id, 'bucket', p.bucket_id)
                                ELSE public.perm_can_see_entity(p_workspace_id, p.entity_type, p.entity_id) END, false))) THEN
    RAISE EXCEPTION 'That proposal isn''t there.' USING ERRCODE = 'P0002';
  END IF;
  RETURN public.anw__proposal_json(p);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_proposal(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_proposal(uuid, uuid) TO authenticated, service_role;

-- anw_item_proposals (20261201090000), for events too.
CREATE OR REPLACE FUNCTION public.anw_item_proposals(p_workspace_id uuid, p_entity_type text, p_entity_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF p_entity_type IS NULL OR p_entity_type NOT IN ('task', 'event') OR p_entity_id IS NULL
     OR public.perm_actor_id() IS NULL
     OR (CASE WHEN p_entity_type = 'event' THEN public.calendar_module_permission(p_workspace_id)
              ELSE public.tasks_module_permission(p_workspace_id) END) = 'none'
     OR NOT coalesce(public.perm_can_see_entity(p_workspace_id, p_entity_type, p_entity_id), false) THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', p.id,
             'di_id', p.di_id,
             'di_name', public.anw__di_name(d.principal_id, d.workspace_id),
             'message_id', p.message_id,
             'channel_id', m.channel_id,
             'created_at', p.created_at)
           ORDER BY p.created_at DESC, p.id)
      FROM public.anw_proposals p
      JOIN public.delegated_identities d ON d.id = p.di_id
      JOIN public.chat_messages m ON m.id = p.message_id AND m.deleted_at IS NULL
     WHERE p.workspace_id = p_workspace_id
       AND p.entity_type = p_entity_type
       AND p.entity_id = p_entity_id
       AND p.state = 'pending'), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_item_proposals(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_item_proposals(uuid, text, uuid) TO authenticated, service_role;

-- AC15: the caller's pending proposed new and moved events, with the times
-- they'd have, for the calendar's dashed blocks, and what each proposes (op,
-- arguments, before, reason: decision 14 keeps them out of the D.I. channel's
-- message, so the block shows them). Only the caller's own D.I.'s proposals
-- on the caller's own events: one person's calendar. A move is an edit of the
-- times (of the event, or of one occurrence). Read-only; empty when Calendar
-- is none; anw__guard refuses while ANW is off.
CREATE OR REPLACE FUNCTION public.anw_calendar_proposals(p_workspace_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_me uuid := public.perm_actor_id();
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_me IS NULL OR public.calendar_module_permission(p_workspace_id) = 'none' THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', x.id,
             'di_id', x.di_id,
             'di_name', x.di_name,
             'kind', x.kind,
             'event_id', x.entity_id,
             'original_start', x.original_start,
             'title', x.title,
             'starts_at', x.starts_at,
             'ends_at', x.ends_at,
             'all_day', x.all_day,
             'message_id', x.message_id,
             'channel_id', x.channel_id,
             'op_name', x.op_name,
             'args', x.args - '__before',
             'before', coalesce(x.args -> '__before', '{}'::jsonb),
             'reason', x.reason,
             'created_at', x.created_at)
           ORDER BY x.starts_at, x.id)
      FROM (
        SELECT p.id, p.di_id, public.anw__di_name(d.principal_id, d.workspace_id) AS di_name,
               CASE WHEN p.op_name = 'calendar_op_event_create' THEN 'create' ELSE 'move' END AS kind,
               p.entity_id, (p.args ->> 'p_original_start')::timestamptz AS original_start,
               coalesce(p.args ->> 'p_title', p.args #>> '{p_patch,title}', o.o_event ->> 'title', e.title) AS title,
               coalesce((p.args ->> 'p_starts_at')::timestamptz, (p.args #>> '{p_patch,startsAt}')::timestamptz,
                        o.o_starts, e.start_time) AS starts_at,
               coalesce((p.args ->> 'p_ends_at')::timestamptz, (p.args #>> '{p_patch,endsAt}')::timestamptz,
                        o.o_ends, e.end_time) AS ends_at,
               coalesce((p.args ->> 'p_all_day')::boolean, (p.args #>> '{p_patch,allDay}')::boolean,
                        (o.o_event ->> 'all_day')::boolean, e.all_day, false) AS all_day,
               p.message_id, m.channel_id, p.op_name, p.args, p.reason, p.created_at
          FROM public.anw_proposals p
          JOIN public.delegated_identities d ON d.id = p.di_id AND d.principal_id = v_me
          JOIN public.chat_messages m ON m.id = p.message_id AND m.deleted_at IS NULL
          LEFT JOIN public.calendar_events e ON e.id = p.entity_id
          LEFT JOIN LATERAL public.anw__event_occurrence(p.entity_id, (p.args ->> 'p_original_start')::timestamptz) o
                 ON p.op_name = 'calendar_op_event_occurrence_update'
         WHERE p.workspace_id = p_workspace_id
           AND p.state = 'pending'
           AND (p.op_name = 'calendar_op_event_create'
                OR (p.op_name IN ('calendar_op_event_update', 'calendar_op_event_occurrence_update')
                    AND (p.args -> 'p_patch') ?| ARRAY['startsAt', 'endsAt', 'allDay']
                    AND e.id IS NOT NULL AND e.deleted_at IS NULL AND e.owner_id = v_me))
         ORDER BY p.created_at DESC
         LIMIT 200
      ) x
     WHERE x.starts_at IS NOT NULL AND x.ends_at IS NOT NULL), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.anw_calendar_proposals(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_calendar_proposals(uuid) TO authenticated, service_role;
