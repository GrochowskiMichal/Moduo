-- DP-0 (specs/data-plane.md AC1): the 5- and 15-minute pg_cron jobs are spread
-- over the hour, so no minute starts more than two of them (they all started at
-- :00, beside the every-minute jobs), and each keeps its cadence. Six 5-minute
-- jobs share five offsets, so two per minute is the floor.

CREATE TEMP TABLE dp0_jobs ON COMMIT DROP AS
SELECT j.jobname,
       j.schedule,
       split_part(j.schedule, ' ', 1) AS minute_field,
       CASE WHEN j.jobname IN ('email-outbox-health', 'chat-waiting-emails', 'user-statuses-expire',
                               'focus-release-stale-holds', 'anw-questions-due', 'calendar-server-sync')
            THEN 5 ELSE 15 END AS period
FROM cron.job j
WHERE j.jobname IN ('email-outbox-health', 'chat-waiting-emails', 'user-statuses-expire',
                    'focus-release-stale-holds', 'anw-questions-due', 'calendar-server-sync',
                    'tasks-roll-over', 'tasks-session-mirror', 'tasks-team-check-backs',
                    'slot-offers-expire');

SELECT test.ok((SELECT count(*) FROM dp0_jobs) = 10, 'the ten 5- and 15-minute jobs exist',
  (SELECT string_agg(jobname, ', ') FROM dp0_jobs));

SELECT test.ok(bool_and(split_part(minute_field, '/', 2) = period::text
                        AND split_part(schedule, ' ', 2) = '*' AND split_part(schedule, ' ', 3) = '*'
                        AND split_part(schedule, ' ', 4) = '*' AND split_part(schedule, ' ', 5) = '*'),
  'each job keeps its 5- or 15-minute cadence, every hour of every day',
  string_agg(jobname || ' ' || schedule, '; '))
FROM dp0_jobs;

WITH minutes AS (
  SELECT jobname,
         generate_series(
           CASE WHEN split_part(minute_field, '/', 1) = '*' THEN 0
                ELSE split_part(split_part(minute_field, '/', 1), '-', 1)::int END,
           CASE WHEN split_part(minute_field, '/', 1) LIKE '%-%'
                THEN split_part(split_part(minute_field, '/', 1), '-', 2)::int ELSE 59 END,
           split_part(minute_field, '/', 2)::int) AS minute
  FROM dp0_jobs
  WHERE minute_field LIKE '%/%'
), busy AS (
  SELECT minute, count(*) AS n, string_agg(jobname, ', ') AS who FROM minutes GROUP BY minute
)
SELECT test.ok(max(n) <= 2, 'no minute starts more than two of the 5- and 15-minute jobs',
  (SELECT minute || ': ' || who FROM busy ORDER BY n DESC, minute LIMIT 1))
FROM busy;
