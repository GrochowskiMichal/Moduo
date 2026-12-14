-- DP-0 (specs/data-plane.md): two duplications the 2026-12-12 prod audit found,
-- on the database side.
--
-- 1. email_settings_items' read rule called auth.uid() once per row (the
--    performance advisor's only auth_rls_initplan warning). Wrapped as
--    (SELECT auth.uid()) it runs once per statement (DB-PERF-1). Grants are
--    re-stated with the policy, as every policy change does.
-- 2. The ten 5- and 15-minute pg_cron jobs all started at :00, beside the nine
--    every-minute jobs, each on a fresh backend: at :00, :15, :30 and :45 up to
--    19 backends started in the same second, and on prod some couldn't start
--    within pg_cron's startup timeout. Spread over the hour, no minute starts
--    more than two of them (six 5-minute jobs share five offsets). Cadence is
--    unchanged; only the minute moves, by at most 9 minutes. DP-4 replaces
--    these schedules with one dispatcher.
--    cron.alter_job keeps each job's command (cron.schedule by a role that
--    doesn't own a job would add a second one: pg_cron keys jobs by name and
--    owner). A job this database doesn't have (an older local stack) is
--    skipped; one owned by another role fails the migration loudly. On prod
--    all ten are owned by postgres (checked 2026-12-12). stripe-sync-worker
--    belongs to the Stripe Sync integration and is left alone.

SET LOCAL lock_timeout = '5s';

ALTER POLICY email_settings_items_select_own ON public.email_settings_items
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.email_settings_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.email_settings_items TO authenticated;
GRANT ALL ON public.email_settings_items TO service_role;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT v.jobname, v.schedule
    FROM (VALUES
      -- every 5 minutes, offsets 0-4
      ('anw-questions-due', '*/5 * * * *'),
      ('email-outbox-health', '1-59/5 * * * *'),
      ('calendar-server-sync', '1-59/5 * * * *'),
      ('chat-waiting-emails', '2-59/5 * * * *'),
      ('user-statuses-expire', '3-59/5 * * * *'),
      ('focus-release-stale-holds', '4-59/5 * * * *'),
      -- every 15 minutes, each beside one 5-minute job at most
      ('tasks-roll-over', '*/15 * * * *'),
      ('slot-offers-expire', '7-59/15 * * * *'),
      ('tasks-session-mirror', '8-59/15 * * * *'),
      ('tasks-team-check-backs', '9-59/15 * * * *')
    ) AS v(jobname, schedule)
  LOOP
    PERFORM cron.alter_job(j.jobid, schedule := r.schedule)
    FROM cron.job j
    WHERE j.jobname = r.jobname;
  END LOOP;
END
$$;
