-- Chat final fixes, batch C (the server side of Catch up, counts and notices,
-- and three hot reads). Every redefined function starts from its live body
-- (develop through 20261201230000_anw_take_over); grants are restated by name
-- as prod has them. Re-runnable. The app changes that go with it
-- (apps/app/src/features/chat/shell/chat-tab.ts, lib/notices/chat-counts.ts)
-- ship together with this migration.
--
-- 1. Done on a chain or Every-message line whose newest message was deleted
--    checks only the item's own messages (chat__covers_item): another
--    conversation's or chain's messages in between no longer keep it open.
--    Reading the stream past it (chat__close_read) uses the same rule.
-- 2. Catch up's count covers every open item Catch up lists: per readable
--    conversation (chat__open_catchup_counts), so an @mention in a public
--    conversation you aren't in, or left, counts too. chat_unread_counts
--    returns a row for such a conversation (unread 0, catchup n).
-- 3. A message put off with Later isn't emailed as waiting until it's back.
-- 4. Undoing a delete within its 10 s keeps the message's push: unpushed
--    deliveries are held (push_after = infinity) instead of dropped, released
--    by chat_op_restore, and dropped by chat__blank_deleted once Undo is over.
-- 5. The D.I. channel's counts follow its quiet rule (on the default level only
--    a mention of you is addressed to you, as chat__fan_out decides) and count
--    nothing while ANW is off for the workspace.
-- 6. chat_unread_counts reads only what lies past each read mark (an index
--    range on chat_messages_stream_idx per conversation), not every message
--    of the conversation.
-- 7. chat_catchup_counts(workspaces): the open Catch up count per workspace in
--    one call (the switcher and the dock badge used one chat_unread_counts per
--    other workspace).
-- 8. chat_people takes the workspace's distinct authors from a new index and
--    checks each against the readable conversations, instead of reading every
--    message.
-- 9. chat_catchup_open computes the readable conversations once.
-- 10. chat_sync_ids' moved-message events read from a partial index.
--
-- The two new indexes on chat_messages build inside this transaction (no
-- CONCURRENTLY in a migration): each takes a SHARE lock that blocks writes to
-- chat_messages while it builds (both are partial and narrow; seconds at
-- today's size). lock_timeout makes the apply fail fast rather than queue
-- behind a long transaction; re-run it in a quiet moment.

SET LOCAL lock_timeout = '5s';

DO $do$
BEGIN
  IF to_regprocedure('public.chat_op_catchup_done(uuid[], uuid[])') IS NULL
     OR to_regprocedure('public.chat__close(uuid, uuid[], text, public.chat_messages)') IS NULL
     OR to_regprocedure('public.chat__readable_channel_ids(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'Chat v2 and 20261201103000_catchup_done_seen_bound must be applied first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute
                  WHERE attrelid = 'public.chat_channels'::regclass AND attname = 'anw_room' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'chat_channels.anw_room (20261201020000_anw_channel) must be applied first';
  END IF;
END;
$do$;

-- ── Indexes ────────────────────────────────────────────────────────────────

-- chat_people: one skip per distinct author of a workspace.
CREATE INDEX IF NOT EXISTS chat_messages_ws_author_idx
  ON public.chat_messages (workspace_id, author_id)
  WHERE kind = 'message' AND author_id IS NOT NULL;

-- chat_sync_ids: a workspace's events (moved_out / moved_in) by update time.
CREATE INDEX IF NOT EXISTS chat_messages_events_delta_idx
  ON public.chat_messages (workspace_id, updated_at)
  WHERE kind = 'event';

-- ── 1. Done and reading cover an item by its own messages ──────────────────

-- Whether the message p_upto (the one shown, or the read mark) covers the
-- item: its message is at or before p_upto, or it was deleted and nothing of
-- the item's own lies between p_upto and it. A chain's own is its live replies
-- from others (or through your key); an Every-message line's, the
-- conversation's live messages from others (chat_catchup_open's stand-in rule);
-- any other item keeps chat__read_covers' rule (the conversation's messages).
CREATE OR REPLACE FUNCTION public.chat__covers_item(p_upto public.chat_messages, p_item public.chat_catchup)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_messages m
     WHERE m.id = p_item.message_id
       AND ((m.created_at, m.id) <= (p_upto.created_at, p_upto.id)
            OR (m.deleted_at IS NOT NULL
                AND CASE p_item.reason
                      WHEN 'reply' THEN NOT EXISTS (
                        SELECT 1 FROM public.chat_messages x
                         WHERE x.parent_id = p_item.chain_root_id AND x.channel_id = m.channel_id
                           AND x.kind = 'message' AND x.deleted_at IS NULL
                           AND (x.author_id IS DISTINCT FROM p_item.user_id OR x.api_key_id IS NOT NULL)
                           AND (x.created_at, x.id) > (p_upto.created_at, p_upto.id)
                           AND (x.created_at, x.id) <= (m.created_at, m.id))
                      WHEN 'every_message' THEN NOT EXISTS (
                        SELECT 1 FROM public.chat_messages x
                         WHERE x.channel_id = m.channel_id
                           AND x.kind = 'message' AND x.deleted_at IS NULL
                           AND (x.author_id IS DISTINCT FROM p_item.user_id OR x.api_key_id IS NOT NULL)
                           AND (x.created_at, x.id) > (p_upto.created_at, p_upto.id)
                           AND (x.created_at, x.id) <= (m.created_at, m.id))
                      ELSE NOT EXISTS (
                        SELECT 1 FROM public.chat_messages x
                         WHERE x.channel_id = m.channel_id AND x.deleted_at IS NULL
                           AND (x.created_at, x.id) > (p_upto.created_at, p_upto.id)
                           AND (x.created_at, x.id) <= (m.created_at, m.id))
                    END)))
$function$;

REVOKE ALL ON FUNCTION public.chat__covers_item(public.chat_messages, public.chat_catchup) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat__covers_item(public.chat_messages, public.chat_catchup) FROM anon;
REVOKE ALL ON FUNCTION public.chat__covers_item(public.chat_messages, public.chat_catchup) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.chat__covers_item(public.chat_messages, public.chat_catchup) TO service_role;

CREATE OR REPLACE FUNCTION public.chat__close(p_user uuid, p_ids uuid[], p_how text, p_upto public.chat_messages DEFAULT NULL::public.chat_messages)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_n integer;
BEGIN
  WITH closed AS (
    UPDATE public.chat_catchup k
       SET done_at = now(), done_how = p_how
     WHERE k.user_id = p_user AND k.id = ANY (coalesce(p_ids, '{}'::uuid[])) AND k.done_at IS NULL
       AND (p_upto.id IS NULL OR public.chat__covers_item(p_upto, k))
    RETURNING k.workspace_id, k.activity_id
  ), dismissed AS (
    INSERT INTO public.notification_state (workspace_id, user_id, activity_id, dismissed_at)
    SELECT DISTINCT c.workspace_id, p_user, c.activity_id, now()
      FROM closed c WHERE c.activity_id IS NOT NULL
    ON CONFLICT (user_id, activity_id) DO UPDATE
      SET dismissed_at = coalesce(public.notification_state.dismissed_at, EXCLUDED.dismissed_at)
    RETURNING 1
  )
  SELECT count(*)::int INTO v_n FROM closed;
  RETURN v_n;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat__close(uuid, uuid[], text, public.chat_messages) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat__close(uuid, uuid[], text, public.chat_messages) FROM anon;
REVOKE ALL ON FUNCTION public.chat__close(uuid, uuid[], text, public.chat_messages) FROM authenticated;
GRANT ALL ON FUNCTION public.chat__close(uuid, uuid[], text, public.chat_messages) TO service_role;

CREATE OR REPLACE FUNCTION public.chat__close_read(p_user uuid, p_channel_id uuid, p_upto public.chat_messages)
 RETURNS integer
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  SELECT public.chat__close(p_user, ARRAY(
    SELECT k.id
      FROM public.chat_catchup k
     WHERE k.user_id = p_user AND k.channel_id = p_channel_id AND k.done_at IS NULL
       AND k.reason IN ('dm', 'mention', 'team_mention', 'everyone', 'reply', 'announcement', 'every_message')
       AND public.chat__covers_item(p_upto, k)
       -- CV-12: a reply in a wrapped chain isn't drawn in the stream, so
       -- reading the stream past it doesn't read it.
       AND NOT EXISTS (SELECT 1
                         FROM public.chat_messages m
                         JOIN public.chat_messages r ON r.id = m.parent_id
                        WHERE m.id = k.message_id AND r.wrapped_at IS NOT NULL)), 'read', p_upto)
$function$;

REVOKE ALL ON FUNCTION public.chat__close_read(uuid, uuid, public.chat_messages) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat__close_read(uuid, uuid, public.chat_messages) FROM anon;
REVOKE ALL ON FUNCTION public.chat__close_read(uuid, uuid, public.chat_messages) FROM authenticated;
GRANT ALL ON FUNCTION public.chat__close_read(uuid, uuid, public.chat_messages) TO service_role;

-- ── 2 and 5. Open Catch up items per readable conversation ─────────────────

-- The open items Catch up's count takes (CV-5): showing now (not put off with
-- Later), not about being added or removed or a level reset, never on
-- Nothing, never a team mention while your teams' notices are off, never a
-- chain you stopped following, no Every-message line unless you're on Every
-- message, and never a deleted message's, unless it's a chain's or a line's
-- whose newest message was deleted while an older one of it is still unread
-- (past your read mark; everything is unread where you aren't a member). Per
-- conversation you can read (chat__readable_channel_ids: the D.I. channel only
-- while ANW is on), archived ones left out, member or not.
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
     AND k.reason NOT IN ('added', 'removed', 'level_reset')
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

REVOKE ALL ON FUNCTION public.chat__open_catchup_counts(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat__open_catchup_counts(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.chat__open_catchup_counts(uuid, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.chat__open_catchup_counts(uuid, uuid) TO service_role;

-- ── 2, 5 and 6. chat_unread_counts ─────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.chat_unread_counts(p_workspace_id uuid)
 RETURNS TABLE(channel_id uuid, unread integer, mentions integer, addressed integer, catchup integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH me AS (
    SELECT auth.uid() AS id
  ), mine AS (
    -- The read mark as one (created_at, id) bound: without a mark message,
    -- the read time with the largest id (nothing at that instant is past it).
    SELECT mb.channel_id, mb.notify_level, c.kind, c.managers_only,
           CASE WHEN r.id IS NULL THEN mb.last_read_at ELSE r.created_at END AS b_at,
           coalesce(r.id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid) AS b_id,
           -- ANW-7: the D.I. channel is quiet on the default level.
           (c.anw_room AND mb.notify_level <> 'all') AS quiet
      FROM public.chat_members mb
      JOIN public.chat_channels c ON c.id = mb.channel_id
      LEFT JOIN public.chat_messages r ON r.id = mb.last_read_id
     WHERE mb.user_id = (SELECT id FROM me) AND mb.workspace_id = p_workspace_id
       AND mb.left_at IS NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL
       AND public.chat__reads_workspace(p_workspace_id, (SELECT id FROM me))
       -- ANW-7: the D.I. channel counts only while ANW is on.
       AND (NOT c.anw_room
            OR EXISTS (SELECT 1 FROM public.workspace_features f
                        WHERE f.workspace_id = c.workspace_id AND f.feature = 'anw'))
  ), teams AS (
    SELECT coalesce(array_agg(tm.team_id), '{}'::uuid[]) AS ids,
           public.chat__team_muted((SELECT id FROM me)) AS muted
      FROM public.team_members tm
     WHERE tm.user_id = (SELECT id FROM me) AND tm.workspace_id = p_workspace_id AND tm.deleted_at IS NULL
  ), fresh AS (
    SELECT mi.channel_id, mi.notify_level, mi.kind, m.id, m.parent_id,
           -- A team mention counts only while your teams' notices are on (CV-5);
           -- in a quiet D.I. channel only a mention of you does.
           ((SELECT id FROM me) = ANY (m.mentioned_user_ids)
            OR (NOT mi.quiet
                AND (m.mentions_everyone
                     OR (m.mentioned_team_ids && (SELECT ids FROM teams) AND NOT (SELECT muted FROM teams))))) AS mentioned,
           (NOT mi.quiet AND mi.managers_only AND m.parent_id IS NULL) AS announced,
           -- CV-21: your key's post brings you into its chain only through
           -- that key's notification switch.
           (NOT mi.quiet
            AND m.parent_id IS NOT NULL
            -- your own key's reply is new to you, not addressed to you
            AND NOT (m.api_key_id IS NOT NULL AND m.author_id = (SELECT id FROM me))
            AND NOT EXISTS (SELECT 1 FROM public.chat_chain_mutes cm
                             WHERE cm.user_id = (SELECT id FROM me) AND cm.root_id = m.parent_id)
            AND (EXISTS (SELECT 1 FROM public.chat_messages q
                          WHERE q.id = m.reply_to_id AND q.author_id = (SELECT id FROM me)
                            AND public.chat__key_replies_on(q.author_id, q.api_key_id))
                 OR EXISTS (SELECT 1 FROM public.chat_messages rt
                             WHERE rt.id = m.parent_id
                               AND ((rt.author_id = (SELECT id FROM me)
                                     AND public.chat__key_replies_on(rt.author_id, rt.api_key_id))
                                    OR (SELECT id FROM me) = ANY (rt.mentioned_user_ids)))
                 OR EXISTS (SELECT 1 FROM public.chat_messages x
                             WHERE x.parent_id = m.parent_id
                               AND (x.created_at, x.id) < (m.created_at, m.id)
                               AND ((x.author_id = (SELECT id FROM me)
                                     AND public.chat__key_replies_on(x.author_id, x.api_key_id))
                                    OR (SELECT id FROM me) = ANY (x.mentioned_user_ids))))) AS in_chain
      FROM mine mi
      -- Past the read mark: per conversation, an index range on
      -- chat_messages_stream_idx (channel_id, created_at, id). OFFSET 0 keeps
      -- it a per-conversation probe; joined flat, the planner may read every
      -- message of the conversations and filter.
      CROSS JOIN LATERAL (
        SELECT m.* FROM public.chat_messages m
         WHERE m.channel_id = mi.channel_id
           AND (m.created_at, m.id) > (mi.b_at, mi.b_id)
           AND m.kind = 'message' AND m.deleted_at IS NULL
           -- A post through your key is new to you (CV-21).
           AND (m.author_id IS DISTINCT FROM (SELECT id FROM me) OR m.api_key_id IS NOT NULL)
        OFFSET 0
      ) m
     WHERE NOT (m.v1_thread_reply AND EXISTS (
             SELECT 1 FROM public.chat_messages rt
              WHERE rt.id = m.parent_id
                AND (rt.created_at, rt.id) <= (mi.b_at, mi.b_id)))
  ), items AS (
    SELECT f.channel_id, f.mentioned,
           CASE WHEN f.notify_level = 'none' THEN NULL
                WHEN f.kind = 'dm' OR f.mentioned OR f.announced THEN 'm:' || f.id::text
                WHEN f.in_chain THEN 'c:' || f.parent_id::text
                WHEN f.notify_level = 'all' THEN 'all'
           END AS item
      FROM fresh f
  ), open_items AS (
    SELECT o.channel_id, o.n FROM public.chat__open_catchup_counts(p_workspace_id, (SELECT id FROM me)) o
  )
  SELECT mi.channel_id,
         count(i.channel_id)::int,
         (count(i.channel_id) FILTER (WHERE i.mentioned))::int,
         (CASE WHEN mi.notify_level = 'none' THEN 0
               WHEN mi.kind = 'dm' OR mi.notify_level = 'all' THEN count(i.channel_id)
               ELSE count(i.item) END)::int,
         coalesce(oi.n, 0)::int
    FROM mine mi
    LEFT JOIN items i ON i.channel_id = mi.channel_id
    LEFT JOIN open_items oi ON oi.channel_id = mi.channel_id
   GROUP BY mi.channel_id, mi.notify_level, mi.kind, oi.n
  UNION ALL
  -- A conversation you read but aren't in (an @mention in a public channel,
  -- one you left): only its Catch up items count.
  SELECT oi.channel_id, 0, 0, 0, oi.n
    FROM open_items oi
   WHERE oi.n > 0 AND NOT EXISTS (SELECT 1 FROM mine mi WHERE mi.channel_id = oi.channel_id)
$function$;

REVOKE ALL ON FUNCTION public.chat_unread_counts(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat_unread_counts(uuid) FROM anon;
GRANT ALL ON FUNCTION public.chat_unread_counts(uuid) TO authenticated;

-- ── 7. One call for every other workspace's Catch up count ─────────────────

-- Your open Catch up items per workspace (the switcher and the dock badge):
-- the same count as the sum of chat_unread_counts' catchup column. Up to 100
-- workspaces a call; a workspace whose chat you can't read is left out.
CREATE OR REPLACE FUNCTION public.chat_catchup_counts(p_workspace_ids uuid[])
 RETURNS TABLE(workspace_id uuid, catchup integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH me AS (
    SELECT auth.uid() AS id
  ), ws AS (
    SELECT DISTINCT w.id FROM unnest((coalesce(p_workspace_ids, '{}'::uuid[]))[1:100]) AS w(id)
     WHERE w.id IS NOT NULL
  )
  SELECT ws.id,
         coalesce((SELECT sum(o.n) FROM public.chat__open_catchup_counts(ws.id, me.id) o), 0)::int
    FROM ws, me
   WHERE me.id IS NOT NULL AND public.chat__reads_workspace(ws.id, me.id)
$function$;

REVOKE ALL ON FUNCTION public.chat_catchup_counts(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat_catchup_counts(uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.chat_catchup_counts(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_catchup_counts(uuid[]) TO service_role;

-- ── 9. chat_catchup_open: the readable conversations once ──────────────────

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
     -- Readable conversations only; "X removed you from Q" is the one line
     -- about a conversation you can no longer read (no message, its stored name).
     AND (coalesce(m.channel_id, k.channel_id) = ANY (v_readable)
          OR (k.reason = 'removed' AND k.message_id IS NULL
              AND public.chat__reads_workspace(p_workspace_id, v_me)))
   ORDER BY 10 DESC, k.id DESC
   LIMIT 2000;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat_catchup_open(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat_catchup_open(uuid) FROM anon;
GRANT ALL ON FUNCTION public.chat_catchup_open(uuid) TO authenticated;

-- ── 3. Later holds the waiting email ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.chat__queue_waiting_emails(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record;
  v_n integer := 0;
  v_hour text := to_char(date_trunc('hour', p_now AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24');
  v_ids uuid[];
  v_count integer;
  v_msg public.chat_messages;
  v_channel public.chat_channels;
  v_show boolean;
  v_text text;
  v_to text;
  v_gate text;
BEGIN
  FOR r IN
    SELECT DISTINCT k.user_id, k.channel_id, k.workspace_id
      FROM public.chat_catchup k
      JOIN public.chat_messages m ON m.id = k.message_id AND m.deleted_at IS NULL
     WHERE k.reason IN ('dm', 'mention', 'team_mention')
       AND k.done_at IS NULL AND k.emailed_at IS NULL AND k.held_at IS NULL
       -- Not while put off with Later.
       AND (k.later_until IS NULL OR k.later_until <= p_now)
       AND public.chat__notice_switch_on(k.user_id, k.reason)
       AND k.created_at <= p_now - interval '1 hour'
       -- Nothing older than a week (a backlog is for Catch up, not the inbox).
       AND k.created_at > p_now - interval '7 days'
  LOOP
    -- Email when away (on by default).
    CONTINUE WHEN NOT coalesce((SELECT up.email_when_away FROM public.user_preferences up
                                 WHERE up.user_id = r.user_id), true);
    -- Nothing while paused, in quiet hours or on do not disturb (CV-18): what
    -- waits then is stamped held and never emails, so nothing pings after.
    v_gate := public.notice__gate(r.user_id, r.workspace_id, 'chat_message', p_now);
    IF v_gate = 'drop' THEN
      UPDATE public.chat_catchup k SET held_at = p_now
       WHERE k.user_id = r.user_id AND k.channel_id = r.channel_id
         AND k.reason IN ('dm', 'mention', 'team_mention')
         AND k.done_at IS NULL AND k.emailed_at IS NULL AND k.held_at IS NULL
         -- What is put off with Later isn't waiting now: it isn't held either.
         AND (k.later_until IS NULL OR k.later_until <= p_now);
    END IF;
    CONTINUE WHEN v_gate <> 'send';
    -- Away: we know their apps, and none was seen in the last hour.
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.user_clients c WHERE c.user_id = r.user_id);
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.user_clients c
                           WHERE c.user_id = r.user_id AND c.last_seen_at > p_now - interval '1 hour');
    -- Not on Nothing (Catch up only, CH40).
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.chat_members mem
                           WHERE mem.channel_id = r.channel_id AND mem.user_id = r.user_id
                             AND mem.left_at IS NULL AND mem.notify_level = 'none');
    -- Still theirs to read, and an address to write to.
    CONTINUE WHEN NOT public.chat__can_read_channel_as(r.channel_id, r.user_id);
    v_to := lower(btrim(coalesce((SELECT u.email FROM auth.users u WHERE u.id = r.user_id), '')));
    CONTINUE WHEN v_to !~ '^[^[:space:]@]+@[^[:space:]@]+$';
    -- One email per person, conversation and hour.
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.chat_catchup e
                           WHERE e.user_id = r.user_id AND e.channel_id = r.channel_id
                             AND e.emailed_at > p_now - interval '1 hour');

    -- Everything waiting in that conversation goes in this one email (what is
    -- put off with Later waits for it to come back).
    SELECT array_agg(k.id), count(*)
      INTO v_ids, v_count
      FROM public.chat_catchup k
      JOIN public.chat_messages m ON m.id = k.message_id AND m.deleted_at IS NULL
     WHERE k.user_id = r.user_id AND k.channel_id = r.channel_id
       AND k.reason IN ('dm', 'mention', 'team_mention')
       AND k.done_at IS NULL AND k.emailed_at IS NULL AND k.held_at IS NULL
       AND (k.later_until IS NULL OR k.later_until <= p_now)
       AND public.chat__notice_switch_on(k.user_id, k.reason)
       AND k.created_at > p_now - interval '7 days';
    CONTINUE WHEN coalesce(v_count, 0) = 0;
    SELECT m.* INTO v_msg
      FROM public.chat_catchup k
      JOIN public.chat_messages m ON m.id = k.message_id
     WHERE k.id = ANY (v_ids)
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT 1;
    SELECT c.* INTO v_channel FROM public.chat_channels c WHERE c.id = r.channel_id;
    v_show := coalesce((SELECT up.notice_show_text FROM public.user_preferences up
                         WHERE up.user_id = r.user_id), true);
    v_text := CASE WHEN v_show THEN public.chat__notice_text(v_msg.body, r.workspace_id, r.user_id) END;

    PERFORM public.email_enqueue(
      'chat_waiting',
      v_to,
      r.user_id,
      jsonb_build_object(
        'workspace_name', (SELECT left(w.name, 80) FROM public.workspaces w WHERE w.id = r.workspace_id),
        'conversation_kind', CASE WHEN v_channel.kind = 'dm' THEN 'dm' ELSE 'channel' END,
        'conversation_name', CASE WHEN v_channel.kind <> 'dm' THEN left(v_channel.name, 80) END,
        'sender_name', public.chat__sender_label(v_msg, v_msg.author_id),
        'count', v_count,
        'text', v_text,
        'path', '/chat?c=' || r.channel_id || '&m=' || v_msg.id,
        'channel_id', r.channel_id),
      'chat_waiting:' || r.user_id || ':' || r.channel_id || ':' || v_hour,
      p_now);
    UPDATE public.chat_catchup k SET emailed_at = p_now WHERE k.id = ANY (v_ids);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat__queue_waiting_emails(timestamp with time zone) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat__queue_waiting_emails(timestamp with time zone) FROM anon;
REVOKE ALL ON FUNCTION public.chat__queue_waiting_emails(timestamp with time zone) FROM authenticated;
GRANT ALL ON FUNCTION public.chat__queue_waiting_emails(timestamp with time zone) TO service_role;

-- ── 4. A delete holds its unsent pushes; Undo releases them ────────────────

CREATE OR REPLACE FUNCTION public.chat__notices_follow_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    -- Unsent pushes wait while Undo can bring the message back: held (never
    -- due), released by chat_op_restore, dropped by chat__blank_deleted once
    -- the 10 s are over. notice_deliveries__claim never sends a deleted
    -- message's. One already shown in the app (acknowledged) just goes.
    DELETE FROM public.notice_deliveries d
     WHERE d.message_id = NEW.id AND d.pushed_at IS NULL AND d.acked_at IS NOT NULL;
    UPDATE public.notice_deliveries d SET push_after = 'infinity'::timestamptz
     WHERE d.message_id = NEW.id AND d.pushed_at IS NULL AND d.acked_at IS NULL;
    -- Its words leave every notice about it at once, held ones too (Undo
    -- writes them again).
    UPDATE public.notice_deliveries d SET body = NULL
     WHERE d.message_id = NEW.id AND d.body IS NOT NULL;
    UPDATE public.email_outbox o SET payload = o.payload || '{"text": null}'::jsonb
     WHERE o.kind = 'chat_waiting' AND o.created_at > now() - interval '8 days'
       AND o.payload ->> 'text' IS NOT NULL
       AND o.payload ->> 'path' LIKE '%&m=' || NEW.id::text;
  ELSE
    -- Only rows that carry words ("Show message text" was on); a burst keeps
    -- its count.
    UPDATE public.notice_deliveries d
       SET body = left(CASE WHEN x.burst IS NOT NULL THEN x.burst || coalesce(': ' || x.words, '')
                            ELSE x.words END, 500)
      FROM (SELECT d2.id, substring(d2.body FROM '^([0-9]+ messages)(: |$)') AS burst,
                   CASE WHEN coalesce(up.notice_show_text, true)
                        THEN public.chat__notice_text(NEW.body, NEW.workspace_id, d2.user_id) END AS words
              FROM public.notice_deliveries d2
              LEFT JOIN public.user_preferences up ON up.user_id = d2.user_id
             WHERE d2.message_id = NEW.id AND d2.body IS NOT NULL) x
     WHERE d.id = x.id;
    UPDATE public.email_outbox o
       SET payload = o.payload || jsonb_build_object('text',
             public.chat__notice_text(NEW.body, NEW.workspace_id, o.to_user_id))
     WHERE o.kind = 'chat_waiting' AND o.status = 'queued' AND o.created_at > now() - interval '8 days'
       AND o.payload ->> 'text' IS NOT NULL
       AND public.chat__can_read_channel_as(NEW.channel_id, o.to_user_id)
       AND o.payload ->> 'path' LIKE '%&m=' || NEW.id::text;
  END IF;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat__notices_follow_message() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat__notices_follow_message() FROM anon;
REVOKE ALL ON FUNCTION public.chat__notices_follow_message() FROM authenticated;
GRANT ALL ON FUNCTION public.chat__notices_follow_message() TO service_role;

CREATE OR REPLACE FUNCTION public.chat__blank_deleted(p_limit integer DEFAULT 5000)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  -- Pushes a delete held (chat__notices_follow_message) go once Undo is over;
  -- a message a restore holds right now is skipped (its Undo keeps them).
  DELETE FROM public.notice_deliveries d
   WHERE d.pushed_at IS NULL AND d.acked_at IS NULL AND d.push_after = 'infinity'::timestamptz
     AND d.message_id IN (
       SELECT m.id FROM public.chat_messages m
        WHERE m.id IN (SELECT h.message_id FROM public.notice_deliveries h
                        WHERE h.pushed_at IS NULL AND h.acked_at IS NULL
                          AND h.push_after = 'infinity'::timestamptz)
          AND m.deleted_at IS NOT NULL
          AND m.deleted_at < clock_timestamp() - interval '10 seconds'
          FOR UPDATE OF m SKIP LOCKED);
  WITH due AS (
    SELECT m.id FROM public.chat_messages m
     WHERE m.deleted_at IS NOT NULL
       AND (m.body <> '' OR m.reactions <> '{}'::jsonb OR m.pinned_at IS NOT NULL
            OR m.mentioned_user_ids <> '{}'::uuid[] OR m.mentioned_team_ids <> '{}'::uuid[]
            OR m.mentions_everyone)
       AND m.deleted_at < clock_timestamp() - interval '10 seconds'
     ORDER BY m.deleted_at
     LIMIT greatest(coalesce(p_limit, 5000), 1)
     FOR UPDATE SKIP LOCKED
  ), blanked AS (
    UPDATE public.chat_messages m
       SET body = '',
           mentioned_user_ids = '{}',
           mentioned_team_ids = '{}',
           mentions_everyone = false,
           reactions = '{}'::jsonb,
           pinned_at = NULL,
           pinned_by = NULL
      FROM due
     WHERE m.id = due.id
    RETURNING m.id, m.workspace_id, m.channel_id
  ), bell AS (
    -- The bell's excerpt of a deleted message goes with its text.
    UPDATE public.module_activity a
       SET payload = jsonb_set(a.payload, '{excerpt}', '""'::jsonb)
      FROM blanked b
     WHERE a.workspace_id = b.workspace_id AND a.module = 'chat'
       AND a.entity_type = 'chat_channel' AND a.entity_id = b.channel_id
       AND a.payload ->> 'message_id' = b.id::text
       AND coalesce(a.payload ->> 'excerpt', '') <> ''
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM blanked;
  RETURN v_count;
END
$function$;

REVOKE ALL ON FUNCTION public.chat__blank_deleted(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat__blank_deleted(integer) FROM anon;
REVOKE ALL ON FUNCTION public.chat__blank_deleted(integer) FROM authenticated;
GRANT ALL ON FUNCTION public.chat__blank_deleted(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.chat_op_restore(p_message_id uuid)
 RETURNS public.chat_messages
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_msg public.chat_messages;
  v_unpin boolean;
  v_was timestamptz;
  v_owner uuid;
BEGIN
  SELECT * INTO v_msg FROM public.chat_messages WHERE id = p_message_id FOR UPDATE;
  IF v_msg.id IS NULL THEN
    RAISE EXCEPTION 'That message no longer exists.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.chat_op__channel(v_msg.channel_id);
  IF v_msg.deleted_at IS NULL THEN
    IF NOT public.chat__may_delete(v_msg, auth.uid()) THEN
      RAISE EXCEPTION 'You can only delete your own messages.' USING ERRCODE = '42501';
    END IF;
    RETURN v_msg;
  END IF;
  -- The Undo is the deleter's (while they may still delete it), or anyone's who
  -- may delete others' messages: an author can't undo a delete by someone else.
  IF NOT (coalesce(v_msg.deleted_by = auth.uid(), false) AND public.chat__may_delete(v_msg, auth.uid())
          OR public.chat_has_cap(v_msg.workspace_id, auth.uid(), 'delete_others')) THEN
    RAISE EXCEPTION 'Only the person who deleted it can undo that.' USING ERRCODE = '42501';
  END IF;
  IF clock_timestamp() - v_msg.deleted_at > interval '10 seconds' THEN
    RAISE EXCEPTION 'It''s too late to undo that delete.' USING ERRCODE = '22023';
  END IF;
  v_was := v_msg.deleted_at;
  -- Back unpinned if its conversation filled its 100 pins meanwhile.
  IF v_msg.pinned_at IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('chat_pin:' || v_msg.channel_id::text));
  END IF;
  v_unpin := v_msg.pinned_at IS NOT NULL
             AND (SELECT count(*) FROM public.chat_messages p
                   WHERE p.channel_id = v_msg.channel_id AND p.pinned_at IS NOT NULL
                     AND p.deleted_at IS NULL) >= 100;
  UPDATE public.chat_messages
     SET deleted_at = NULL, deleted_by = NULL,
         pinned_at = CASE WHEN v_unpin THEN NULL ELSE pinned_at END,
         pinned_by = CASE WHEN v_unpin THEN NULL ELSE pinned_by END
   WHERE id = p_message_id
  RETURNING * INTO v_msg;
  -- CV-9: the files its delete took come back with it.
  UPDATE public.attachments
     SET deleted_at = NULL, deleted_reason = NULL, deleted_batch_id = NULL, updated_at = now()
   WHERE entity_type = 'chat_message' AND entity_id = p_message_id
     AND deleted_reason = 'chat_message' AND deleted_at = v_was;
  IF FOUND THEN
    SELECT w.owner_id INTO v_owner FROM public.workspaces w WHERE w.id = v_msg.workspace_id;
    PERFORM public.attachments__alert(v_msg.workspace_id, v_owner);
  END IF;
  -- The pushes its delete held go out (after their own 8 s wait, as
  -- chat__notify_devices set it), with its words again where the
  -- person shows message text (chat__notices_follow_message took them; a
  -- burst's "N messages" prefix isn't rebuilt).
  UPDATE public.notice_deliveries d
     SET push_after = greatest(d.created_at + interval '8 seconds', now()),
         body = CASE WHEN coalesce((SELECT up.notice_show_text FROM public.user_preferences up
                                     WHERE up.user_id = d.user_id), true)
                     THEN left(public.chat__notice_text(v_msg.body, v_msg.workspace_id, d.user_id), 500) END
   WHERE d.message_id = p_message_id AND d.pushed_at IS NULL AND d.acked_at IS NULL
     AND d.push_after = 'infinity'::timestamptz;
  IF FOUND THEN
    PERFORM public.notice_deliveries__kick();
  END IF;
  IF v_msg.parent_id IS NOT NULL THEN
    PERFORM public.chat__chain_refresh(v_msg.parent_id);
  END IF;
  PERFORM public.module_activity_log(v_msg.workspace_id, 'chat', 'chat_channel', v_msg.channel_id,
    'chat.message_restore', jsonb_build_object('message_id', v_msg.id));
  IF v_unpin THEN
    PERFORM public.module_activity_log(v_msg.workspace_id, 'chat', 'chat_channel', v_msg.channel_id,
      'chat.pin', jsonb_build_object('message_id', v_msg.id, 'pinned', false));
  END IF;
  RETURN v_msg;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat_op_restore(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat_op_restore(uuid) FROM anon;
GRANT ALL ON FUNCTION public.chat_op_restore(uuid) TO authenticated;
GRANT ALL ON FUNCTION public.chat_op_restore(uuid) TO service_role;

-- ── 8. chat_people: distinct authors from the index ────────────────────────

CREATE OR REPLACE FUNCTION public.chat_people(p_workspace_id uuid)
 RETURNS TABLE(user_id uuid, display_name text, avatar_url text, former boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH RECURSIVE me AS (
    SELECT auth.uid() AS id
  ), readable AS (
    SELECT r.id FROM me, public.chat__readable_channel_ids(p_workspace_id, me.id) AS r(id)
  ), authors AS (
    -- The workspace's distinct authors, one index probe each
    -- (chat_messages_ws_author_idx; Postgres 17 has no skip scan).
    SELECT (SELECT m.author_id FROM public.chat_messages m
             WHERE m.workspace_id = p_workspace_id AND m.kind = 'message' AND m.author_id IS NOT NULL
             ORDER BY m.author_id LIMIT 1) AS author_id
    UNION ALL
    SELECT (SELECT m.author_id FROM public.chat_messages m
             WHERE m.workspace_id = p_workspace_id AND m.kind = 'message' AND m.author_id > a.author_id
             ORDER BY m.author_id LIMIT 1)
      FROM authors a
     WHERE a.author_id IS NOT NULL
  ), people AS (
    SELECT mb.user_id FROM public.chat_members mb JOIN readable r ON r.id = mb.channel_id
     WHERE mb.left_at IS NULL
    UNION
    -- An author counts where you read one of their messages.
    SELECT a.author_id FROM authors a
     WHERE a.author_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.chat_messages m
                    WHERE m.author_id = a.author_id AND m.workspace_id = p_workspace_id
                      AND m.kind = 'message'
                      AND m.channel_id IN (SELECT r.id FROM readable r))
    UNION
    SELECT me.id FROM me WHERE public.chat__reads_workspace(p_workspace_id, me.id)
  )
  SELECT p.id, p.display_name, p.avatar_url,
         NOT public.chat_is_workspace_member(p_workspace_id, p.id)
    FROM people x
    JOIN public.profiles p ON p.id = x.user_id
$function$;

REVOKE ALL ON FUNCTION public.chat_people(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat_people(uuid) FROM anon;
GRANT ALL ON FUNCTION public.chat_people(uuid) TO authenticated;
