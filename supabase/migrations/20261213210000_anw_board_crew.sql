-- CREW-7 (specs/anw-crew.md AC14): the Board's "At work" with the crew.
--
-- anw_board's agent rows gain what the widget draws: the agent's face and
-- colour (CREW-1's columns; a null colour takes its person's hue in the app),
-- its person's first name ("Kestrel · Mike"), and what it's doing: `working`
-- while it has a live run (anw__runner_expire's rule: its computer seen in the
-- last 2 minutes, inside its timeout), and `activity`, that run's latest
-- progress phrase (the last of the runner's "A · B · C" line), only when the
-- caller can read the conversation the line was posted in. Leases, approvals and
-- questions are unchanged.
--
-- Builds on the live body of anw_board after CREW-2
-- (20261213190000_anw_crew_names.sql, which re-cut it to anw__di_label), and
-- refuses to run without CREW-1's columns. Re-runnable.

SET LOCAL lock_timeout = '5s';

DO $do$
BEGIN
  IF to_regprocedure('public.anw__di_label(uuid)') IS NULL
     OR to_regprocedure('public.chat__can_read_channel_as(uuid,uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'delegated_identities' AND column_name = 'face')
     OR NOT EXISTS (SELECT 1 FROM pg_proc
                     WHERE oid = 'public.anw_board(uuid)'::regprocedure AND prosrc LIKE '%anw__di_label(d.id)%') THEN
    RAISE EXCEPTION 'CREW-7 needs CREW-1 and CREW-2 (20261213180000_anw_crew.sql, 20261213190000_anw_crew_names.sql) applied first.';
  END IF;
END;
$do$;

CREATE OR REPLACE FUNCTION public.anw_board(p_workspace_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := public.perm_actor_id();
  v_room uuid;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;

  SELECT c.id INTO v_room FROM public.chat_channels c
   WHERE c.workspace_id = p_workspace_id AND c.anw_room;

  RETURN jsonb_build_object(
    'channel_id', v_room,
    -- CREW-7 (AC14): each agent's face, colour, its person's first name and
    -- what it's doing: working while it has a live run, and that run's
    -- latest progress phrase when the caller can read the conversation the
    -- line is in (a private channel's line shows no words, only "working").
    'dis', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', d.id,
               'principal_id', d.principal_id,
               'name', public.anw__di_label(d.id),
               'face', d.face,
               'color', d.color,
               'person', nullif((regexp_split_to_array(btrim(coalesce(pr.display_name, '')), '\s+'))[1], ''),
               'working', w.working,
               'activity', w.activity,
               'available_now', public.anw__di_available(d.id))
             ORDER BY d.principal_id = v_me DESC,
                      public.anw__di_label(d.id), d.id)
        FROM public.delegated_identities d
        LEFT JOIN public.profiles pr ON pr.id = d.principal_id
        -- A run counts only while it's live by anw__runner_expire's rule: its
        -- computer seen in the last 2 minutes and inside its timeout (plus 5
        -- minutes). A run left "running" by a computer that quit or slept is
        -- failed only on the next claim, so without this it would read as work.
        -- The phrase is the newest live run's that the caller can read.
        CROSS JOIN LATERAL (
          SELECT count(*) > 0 AS working,
                 (array_agg(nullif(btrim(regexp_replace(m.body, '^.* · ', '')), '')
                            ORDER BY r.started_at DESC, r.id)
                    FILTER (WHERE m.id IS NOT NULL
                              AND public.chat__can_read_channel_as(m.channel_id, v_me)))[1] AS activity
            FROM public.anw_runs r
            LEFT JOIN public.chat_messages m ON m.id = r.progress_message_id AND m.deleted_at IS NULL
           WHERE r.di_id = d.id AND r.state = 'running'
             AND r.started_at >= now() - make_interval(mins =>
                   least(greatest(coalesce((d.settings ->> 'run_timeout_minutes')::int, 20), 1), 120) + 5)
             AND EXISTS (SELECT 1 FROM public.anw_runner_presence p
                          WHERE p.di_id = r.di_id AND p.device = r.runner_device
                            AND p.last_seen_at > now() - interval '2 minutes')
        ) w
       WHERE d.workspace_id = p_workspace_id
         AND d.state = 'active'
         AND public.chat_is_workspace_member(p_workspace_id, d.principal_id)), '[]'::jsonb),
    'leases', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'entity_type', l.entity_type,
               'entity_id', l.entity_id,
               'title', public.anw__item_title(l.entity_type, l.entity_id),
               'di_id', l.di_id,
               'di_name', public.anw__di_label(d.id),
               'expires_at', l.expires_at)
             ORDER BY l.expires_at, l.id)
        FROM public.anw_leases l
        JOIN public.delegated_identities d ON d.id = l.di_id
       WHERE l.workspace_id = p_workspace_id
         AND l.released_at IS NULL AND l.expires_at > now()
         AND coalesce(public.perm_can_see_entity(p_workspace_id, l.entity_type, l.entity_id), false)),
      '[]'::jsonb),
    'approvals', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', p.id,
               'di_id', p.di_id,
               'di_name', public.anw__di_label(d.id),
               'entity_type', p.entity_type,
               'entity_id', p.entity_id,
               'title', CASE WHEN p.entity_id IS NULL THEN p.args #>> '{p_task,title}'
                             ELSE public.anw__item_title(p.entity_type, p.entity_id) END,
               'message_id', p.message_id,
               'channel_id', m.channel_id,
               'created_at', p.created_at)
             ORDER BY p.created_at DESC, p.id)
        FROM public.anw_proposals p
        JOIN public.delegated_identities d ON d.id = p.di_id
        JOIN public.chat_messages m ON m.id = p.message_id AND m.deleted_at IS NULL
       WHERE p.workspace_id = p_workspace_id
         AND p.state = 'pending'
         AND d.principal_id = v_me
         AND (CASE WHEN p.entity_id IS NULL
                   THEN coalesce(public.perm_can_see_entity(p_workspace_id, 'bucket', p.bucket_id), false)
                   ELSE coalesce(public.perm_can_see_entity(p_workspace_id, p.entity_type, p.entity_id), false)
              END)), '[]'::jsonb),
    'questions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', q.id,
               'di_id', q.di_id,
               'di_name', public.anw__di_label(d.id),
               'question', q.question,
               'entity_type', q.entity_type,
               'entity_id', q.entity_id,
               'message_id', q.message_id,
               'channel_id', m.channel_id,
               'due_at', q.due_at,
               'created_at', q.created_at)
             ORDER BY q.due_at NULLS LAST, q.created_at DESC, q.id)
        FROM public.anw_questions q
        JOIN public.delegated_identities d ON d.id = q.di_id
        JOIN public.chat_messages m ON m.id = q.message_id AND m.deleted_at IS NULL
       WHERE q.workspace_id = p_workspace_id
         AND q.state = 'open'
         AND q.addressed_to = v_me
         AND (q.entity_id IS NULL
              OR coalesce(public.perm_can_see_entity(p_workspace_id, q.entity_type, q.entity_id), false))),
      '[]'::jsonb)
  );
END;
$function$;

COMMENT ON FUNCTION public.anw_board(uuid) IS
  'ANW-12, CREW-7: the Board for the caller: agents at work (face, colour, person, working, activity, available now), live leases on items they can see, pending proposals of their own agents, open questions addressed to them.';

REVOKE ALL ON FUNCTION public.anw_board(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw_board(uuid) TO authenticated, service_role;
