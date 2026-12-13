-- DP-0 then DP-4 (specs/data-plane.md AC1, AC7): the 5- and 15-minute work is
-- spread over the hour, so no minute starts more than two of it (it all started
-- at :00, beside the every-minute jobs), and each keeps its cadence. Since DP-4
-- it runs as steps of the one jobs dispatcher (private.job_steps), and the old
-- cron jobs are gone. Six 5-minute steps share five offsets, so two per minute
-- is the floor.

CREATE TEMP TABLE dp0_steps ON COMMIT DROP AS
SELECT s.name, s.period_min, s.offset_min,
       CASE WHEN s.name IN ('email-outbox-health', 'chat-waiting-emails', 'user-statuses-expire',
                            'focus-release-stale-holds', 'anw-questions-due', 'calendar-server-sync')
            THEN 5 ELSE 15 END AS period
FROM private.job_steps s
WHERE s.name IN ('email-outbox-health', 'chat-waiting-emails', 'user-statuses-expire',
                 'focus-release-stale-holds', 'anw-questions-due', 'calendar-server-sync',
                 'tasks-roll-over', 'tasks-session-mirror', 'tasks-team-check-backs',
                 'slot-offers-expire');

SELECT test.ok((SELECT count(*) FROM dp0_steps) = 10, 'the ten 5- and 15-minute steps exist',
  (SELECT string_agg(name, ', ') FROM dp0_steps));

SELECT test.ok(bool_and(period_min = period AND offset_min >= 0 AND offset_min < period_min),
  'each step keeps its 5- or 15-minute cadence, with an offset inside its period',
  string_agg(name || ' ' || period_min || '/' || offset_min, '; '))
FROM dp0_steps;

SELECT test.ok(NOT EXISTS (SELECT 1 FROM cron.job j JOIN dp0_steps s ON s.name = j.jobname),
  'none of them is a cron job of its own any more',
  (SELECT string_agg(j.jobname, ', ') FROM cron.job j JOIN dp0_steps s ON s.name = j.jobname));

WITH minutes AS (
  SELECT name, m AS minute
  FROM dp0_steps, generate_series(0, 59) AS m
  WHERE (m - offset_min) % period_min = 0
), busy AS (
  SELECT minute, count(*) AS n, string_agg(name, ', ') AS who FROM minutes GROUP BY minute
)
SELECT test.ok(max(n) <= 2, 'no minute starts more than two of the 5- and 15-minute steps',
  (SELECT minute || ': ' || who FROM busy ORDER BY n DESC, minute LIMIT 1))
FROM busy;
