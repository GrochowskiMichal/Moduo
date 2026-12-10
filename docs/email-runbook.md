# Email runbook

How Moduo's own emails are switched on, checked and rolled back. The build plan was specs/transactional-email.md (removed 2026-11-26; in git history; decisions in [decisions/email.md](decisions/email.md)); every TX block adds its section here. Never paste a secret into a chat or a doc: set it in your own terminal.

## Pieces

| Piece | Where | Notes |
| --- | --- | --- |
| Template kit | `supabase/functions/_shared/email/` | One renderer for HTML + plain text. Preview: Storybook → Email/Transactional emails. |
| Sender | Resend, domain `moduo.app` (eu-west-1) | From "Moduo &lt;hello@moduo.app&gt;". Open/click tracking stays off. |
| Sign-in emails | Supabase Auth → Send Email Hook → Edge Function `auth-email-hook` | Since TX-2. Signed requests (Standard Webhooks). |
| Log | `public.email_outbox` | One row per email: who, which kind, sent or failed, Resend's id. Never the code. Deleted after 30 days; rows tied to a deleted account go at the next daily run after an hour's grace, so within about 25 hours (pg_cron `email-outbox-purge`, 03:17 UTC). A failed send for an invite or first sign-in names no account, so it stays the full 30 days. |
| Logos | `https://app.moduo.app/email/{lockup,mark}-{light,dark}@2x.png` | From BRAND-1's export in `public/email/`. Served once the web app is deployed with them. |
| Queue | `public.email_outbox` + Edge Function `email-worker` | Since TX-3. Features call `email_enqueue(...)`; an insert trigger and the pg_cron job `email-outbox-worker` (every minute) kick the worker over pg_net. One run at a time (`email_outbox_runner` lease). Temporary failures are tried again after 1, 5, 15 and 60 minutes, then marked failed. Every send carries `Idempotency-Key = dedupe_key`. |
| Suppressions | `public.email_suppressions` + Edge Function `resend-webhook` | Since TX-3. Hard bounces and spam complaints from Resend; such an address gets nothing more except sign-in codes. |
| Invite-only gate | Postgres auth hook `public.hook_before_user_created` | Since TX-4. Auth asks it before creating any user; it lets in an address that is invited on the waitlist, has a pending unexpired workspace invite, or is in `founder_emails`, and refuses anyone else with `invite_only`. Existing users never pass through it. |
| Waitlist invites | `public.waitlist` + the `waitlist_invite_*` helpers | Since TX-4. A row becoming `invited` queues B1 once. The row is deleted when the account is created (a build-updates request moves to `email_subscriptions`); unused invites go 12 months after `invited_at` (pg_cron `waitlist-purge`, 03:29 UTC). |
| Alerts | pg_cron `email-outbox-health` (every 5 minutes) | One `ops_alert` to hello@ when a sign-in code failed or 3+ emails failed in 10 minutes (counting emails still retrying after two failures); at most one per 30 minutes. If Resend itself is down the alert can't go out either: Resend's status page is the backstop. |

### Secrets (Edge Functions)

| Secret | Used by | Set by |
| --- | --- | --- |
| `RESEND_API_KEY` | every sender | already set |
| `SEND_EMAIL_HOOK_SECRET` | `auth-email-hook` | Maciej, from the dashboard's hook dialog (TX-2 step 5) |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEYS` | `auth-email-hook` (invite link, log insert), `email-worker`, `resend-webhook` | the platform |
| `RESEND_WEBHOOK_SECRET` | `resend-webhook` | Maciej, from the Resend dashboard's webhook page (TX-3 step 4) |

The worker's own secret is not an Edge Function secret: the TX-3 migration generates it inside the database and keeps it in Vault (`email_worker_secret`). pg_net sends it with every kick and the worker hands it back to the database to check, so nobody ever sees or sets it.

## TX-2 · Sign-in codes through Resend: going live

**Live since 2026-11-22.** The hook was switched on that day; the first designed code went out at 03:53 UTC. Checked 2026-11-29: `supabase config diff` shows the Send Email hook enabled at the URL below and Email OTP Expiration `600`; the dashboard shows the email rate limit at `300` per hour; a real code arrived in the designed template with the logo. The capacity test and the rollback drill in step 8 have not been run.

Run in this order. Steps 2–3 are agent steps that need Maciej's OK in the session; steps 4–8 are Maciej's, in the Supabase dashboard (project `wtoonrvuqumihpkbvwvs`) and his own terminal.

1. **Logos are real files.** All four must answer `content-type: image/png` (a 200 alone proves nothing: a missing file returns the app's HTML). app.moduo.app first answers `307` to the `%40` spelling of `@`; `-L` follows it, as mail apps do. Expect `image/png` four times:
   ```bash
   for f in lockup-light lockup-dark mark-light mark-dark; do curl -sIL "https://app.moduo.app/email/$f@2x.png" | grep -i '^content-type'; done
   ```
   If any says `text/html`, the web app hasn't been deployed since BRAND-1 merged. Deploy it first; don't switch the hook on, or every code email shows a broken logo. app.moduo.app deploys from `vYYYY.M.D.N` tags through `/release` (docs/release.md; this step predates it). The files reached the retired `staging-app` branch on 2026-10-08, and Vercel's build of it served all four as PNGs at the contracted sizes, so one release is all step 1 needs. Steps 4 and 5 are safe before that (the hook stays off); 6 and 7 wait for it.
1b. **The privacy policy says it first.** Once the hook is on, Resend sends sign-in codes and `email_outbox` keeps a 30-day record, so moduo.app/privacy must already say both. The lines ship through PR #319 into `prod-landing` (Mike merges it with a merge commit). Check that the page shows the "Emails we sent you" entry:
   ```bash
   curl -s https://moduo.app/privacy | grep -c 'Emails we sent you'
   ```
   Expect `1`. Like step 1, this gates step 6.
2. ✅ (2026-10-08) **Migration** `20261008160000_email_outbox.sql` applied to prod (agent, with OK). Check: `select count(*) from public.email_outbox;` returns 0, and `select jobname from cron.job;` lists `email-outbox-purge`.
3. ✅ (2026-10-08, v1) **Function deployed** (agent, with OK):
   ```bash
   supabase functions deploy auth-email-hook --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
   then `bun run functions:reconcile`. Until the hook is switched on, nothing calls it.
4. ✅ (checked 2026-11-29: `600`) **Code lifetime.** Authentication → Sign In / Providers → Email → "Email OTP Expiration": `600` seconds. Save. (Dashboard invite links follow the same lifetime.)
5. ✅ (2026-11-22, secret set 00:35 UTC) **Create the hook, switched off.** Authentication → Auth Hooks → Add hook → "Send Email hook" → type HTTPS → URL `https://wtoonrvuqumihpkbvwvs.supabase.co/functions/v1/auth-email-hook` → "Generate secret". Leave **Enable** off and save. Copy the secret (`v1,whsec_…`), then in your own terminal:
   ```bash
   supabase secrets set --project-ref wtoonrvuqumihpkbvwvs SEND_EMAIL_HOOK_SECRET='<paste here>'
   ```
6. ✅ (2026-11-22) **Switch the hook on**, only once steps 1 and 1b pass. Same dialog → Enable → save. From now on Auth sends no email itself.
7. ✅ (checked 2026-11-29: `300`) **Rate limit.** Authentication → Rate Limits → "Rate limit for sending emails": `300` per hour. Save.
8. **Test** with the checklist that was in `docs/testing/t-maciej-tx-2-sign-in-codes.md` (removed with the testing folder; read it with `git show 0365de526^:docs/testing/t-maciej-tx-2-sign-in-codes.md`): web sign-in, desktop sign-in, 31+ codes in an hour, the rollback drill below.

Nothing about the old sender changes: the custom SMTP settings (Hostinger) stay as they are, unused while the hook is on.

### Rollback (any time)

Authentication → Auth Hooks → Send Email hook → switch **Enable** off → save. Auth goes back to the custom SMTP at once (Hostinger, 30 emails an hour, the old template). Nothing to deploy. Switch it back on the same way.

### When codes don't arrive

- **The sign-in screen says "We couldn't send your code."** The hook answered with an error. Look at the function's logs (Dashboard → Edge Functions → auth-email-hook → Logs): `send_failed` (Resend refused: see `error`), `signature_rejected` (secret mismatch: redo step 5 and set the secret again), `log_failed` (the email went out; only the log row is missing).
- **Which emails went out:**
  ```sql
  select created_at, to_email, payload->>'action' as action, status, last_error, provider_id
  from public.email_outbox order by created_at desc limit 20;
  ```
  `provider_id` is Resend's email id: search it in the Resend dashboard (Emails) to see delivery.
- **Hook switched on but the function isn't deployed, or the secret isn't set:** every sign-in fails. Switch the hook off (rollback) first, then fix.

### Dashboard invites until TX-4

Authentication → Users → "Send invitation" still works: the hook sends "You're invited to Moduo" with a "Confirm your address" button. The link confirms the address and opens the app; the person then signs in with a code. It works for as long as a code does (10 minutes after step 4). If it has expired, send the invitation again (if the dashboard refuses because the user already exists, delete that unconfirmed user first). TX-4 replaces this with the waitlist invite.

## TX-3 · The outbox worker: going live

Steps 1–3 are agent steps that need Maciej's OK in the session; step 4 is Maciej's, in the Resend dashboard and his own terminal. None of this touches the TX-2 go-live steps above, and none of it needs the Send Email Hook to be on.

1. ✅ (2026-10-09, both v1) **Functions** (agent, with OK):
   ```bash
   supabase functions deploy email-worker --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
   ```bash
   supabase functions deploy resend-webhook --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
   then `bun run functions:reconcile`. Deploy before the migration, so the first kick finds the worker.
2. ✅ (2026-10-09, history version `20261008233000`) **Migration** `20261008233000_email_outbox_worker.sql` (agent, with OK). Check:
   ```sql
   select jobname, schedule, active from cron.job where jobname like 'email-outbox-%' order by 1;
   ```
   Expect three rows: `email-outbox-health` `*/5 * * * *`, `email-outbox-purge` `17 3 * * *`, `email-outbox-worker` `* * * * *`. And `select count(*) from vault.secrets where name = 'email_worker_secret';` returns 1.
3. ✅ (2026-10-09: `sent` on attempt 1, 2.6 s after the insert) **Test send** (with OK; it emails hello@moduo.app):
   ```sql
   select public.email_enqueue('ops_alert', 'hello@moduo.app', null,
     jsonb_build_object('reason', 'test', 'requested_at', now()),
     'ops_alert:test:' || extract(epoch from now())::bigint, null);
   ```
   Within a minute hello@ gets "Email test: the outbox works", and the row reads `sent`:
   ```sql
   select status, attempts, provider_id, last_error from public.email_outbox
   where kind = 'ops_alert' order by created_at desc limit 1;
   ```
4. **Resend webhook** (Maciej), once the privacy policy mentions the do-not-email list (it holds addresses until they're erased): PR #350 into `prod-landing`, live when `curl -s https://moduo.app/privacy | grep -c 'Do-not-email list'` prints `1` (Mike merges and redeploys landing). Resend dashboard → Webhooks → Add endpoint → URL `https://wtoonrvuqumihpkbvwvs.supabase.co/functions/v1/resend-webhook`, events `email.bounced`, `email.complained`, `email.suppressed`, `email.delivered` → Add. Open the endpoint, copy its signing secret (`whsec_…`), then in your own terminal:
   ```bash
   supabase secrets set --project-ref wtoonrvuqumihpkbvwvs RESEND_WEBHOOK_SECRET='<paste here>'
   ```
   Check: send the step-3 test again; its row's `delivered_at` fills within a minute, and the function's logs (Edge Functions → resend-webhook → Logs) show no `signature_rejected`. Then the live checks in `docs/testing/t-maciej-tx-3-outbox-worker.md` (removed with the testing folder; in git history) (Resend's `bounced@resend.dev` / `complained@resend.dev`).

### Watching the queue

- **What's waiting or stuck:**
  ```sql
  select status, kind, count(*), min(send_after) as next_due, max(attempts) as most_attempts
  from public.email_outbox where status in ('queued', 'sending') group by 1, 2 order by 1, 2;
  ```
  A `sending` row whose lease (`locked_until`) has passed is picked up again by the next run; that's normal after a crash.
- **What failed lately:**
  ```sql
  select coalesce(last_attempt_at, created_at) as at, kind, attempts, last_error
  from public.email_outbox where status = 'failed' order by 1 desc limit 20;
  ```
  `no_template:<kind>` means a feature queued a kind the deployed worker can't render: deploy the worker from the branch that added the template. Such rows retry for about 80 minutes before they fail, so **every TX block that adds a queued kind deploys `email-worker` before (or together with) the migration that starts queueing it**. `render_failed:…` is a payload the template refused.
- **The worker's own log:** Edge Functions → email-worker → Logs: `run` (a summary per run that sent something, or `busy` when another run held the lease), `send_failed`, `unsendable`, `finish_failed`, `unauthorized`.
- **Nothing goes out and no alert comes:** the alert travels through the same queue, so a worker that isn't deployed, or a kick it refuses, silences both. Check what pg_net got back for the latest kicks (`200`/`202` is fine; `401` means the Vault secret and the database disagree, `404` that `email-worker` isn't deployed):
  ```sql
  select created, status_code, left(content, 120) as body from net._http_response order by created desc limit 5;
  ```
  pg_net keeps these for six hours. The oldest due row tells you how long it has been stuck: `select min(send_after) from public.email_outbox where status = 'queued' and send_after <= now();`

### Suppressions

- **Who is suppressed:** `select * from public.email_suppressions order by created_at desc;`
- **Suppress by hand:** `insert into public.email_suppressions (email, reason) values ('name@example.com', 'manual');`
- **Lift one** (the person asked, or it was a mistake): `delete from public.email_suppressions where email = 'name@example.com';`. If Resend also lists the address (it does after a hard bounce), remove it there too (Resend → Suppressions), or Resend keeps refusing it.

### Pause and resume

Pause everything except sign-in codes (queued email waits; nothing is lost):
```sql
select cron.unschedule('email-outbox-worker');
alter table public.email_outbox disable trigger email_outbox_kick_worker;
```
Resume:
```sql
alter table public.email_outbox enable trigger email_outbox_kick_worker;
select cron.schedule('email-outbox-worker', '* * * * *', $job$SELECT public.email_outbox__tick()$job$);
```
The next minute's run sends whatever came due while paused.

### Rotating the worker's secret

Only the database holds it, so rotation is one transaction and takes effect at once:
```sql
delete from vault.secrets where name = 'email_worker_secret';
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'email_worker_secret');
```


## TX-4 · Invite-only gate + waitlist invites: going live

Steps 1–2 are agent steps that need Maciej's OK in the session; steps 4–7 are Maciej's, in the Supabase dashboard (project `wtoonrvuqumihpkbvwvs`). Nothing here touches the TX-2 steps above, but step 6 waits for them: once sign-ups are on, a new person's first code is a `signup` email, which only `auth-email-hook` renders as A1.

1. ✅ (2026-10-10, v3, deployed from `maciej` at eeed2460, which held TX-4 but not yet TX-5) **Worker first** (agent, with OK). The B1 template (`waitlist_invite`) has to be in the deployed worker before anything can queue it. A deploy replaces the whole worker, so deploy from a branch whose `OUTBOX_TEMPLATES` (`_shared/email/outbox.ts`) holds every kind the live worker already sends: since TX-5 (PR #349) that means merging TX-5 in first, or deploying from `maciej` once both PRs are in; otherwise the booking emails drop out and their queued rows fail after about 80 minutes.
   ```bash
   supabase functions deploy email-worker --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
   then `bun run functions:reconcile`.
2. ✅ (2026-10-10, history version `20261010155652`; checks below all as expected, plus a rolled-back invite + sign-up on prod: one B1 queued, the waitlist row gone, the build-updates request pending, no password stored, the profile created) **Migration** `20261010155652_tx4_invite_only_gate.sql` (agent, with OK). It queues nothing by itself (no row is `invited` yet). Check:
   ```sql
   select public.hook_before_user_created('{"user":{"email":"nobody@example.com"}}');
   select jobname, schedule from cron.job where jobname = 'waitlist-purge';
   ```
   ```sql
   select has_schema_privilege('supabase_auth_admin', 'public', 'USAGE');
   select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal order by 1;
   ```
   Expect `{"error": {"message": "invite_only", "http_code": 403}}`, one row `29 3 * * *`, `true` (Auth can reach the hook), and a trigger list that includes `auth_users_no_password` and `on_auth_user_created`. From here every new account starts without a password: people sign in with codes, and that includes users you create under Authentication → Users.
3. **The app that asks to create accounts.** The sign-in screen now sends `shouldCreateUser: true`. With sign-ups still off that changes nothing, so it can ship any time before step 6: web through `develop` and the next `vYYYY.M.D.N` tag cut by `/release`; the Mac app with the next build. An older build keeps asking "never create a user", so an invitee on it is refused until they update.
4. **Switch the hook on** (Maciej). Authentication → Auth Hooks → Add hook → "Before User Created" → type Postgres → schema `public`, function `hook_before_user_created` → Enable → save. Existing users notice nothing.
5. **See it refuse** (Maciej), still with sign-ups off. Authentication → Users → "Send invitation" to an address nobody invited (a throwaway). Expect the dashboard to refuse it with `invite_only`, and no new row under Users. (A dashboard invitation goes through the hook; "Add user → Create new user" does not, so don't use that to test.)
6. **Sign-ups on** (Maciej), once TX-2 is live (its steps 1–8). First check Authentication → Sign In / Providers → Email → "Confirm email" is **on** (it must stay on: with it off, a sign-up gets a session before the address is proven). Then "Allow new users to sign up" on → save. Then at once, on app.moduo.app with a throwaway address nobody invited: ask for a code. Expect "Moduo is invite-only right now. Join the waitlist at moduo.app, or ask the person who invited you to use this address.", no email, and no new user. If a user appears, switch sign-ups off again (that is the rollback) and stop.
7. **One real invite** (Maciej) to a throwaway inbox you can read: `select public.waitlist_invite_email('<throwaway>');` → B1 arrives within a minute → open app.moduo.app, sign in with that address → the code arrives → you land in onboarding. Then `select count(*) from public.waitlist where email = '<throwaway>';` returns 0. Delete the throwaway account in Settings → Account when done. The full list was in `docs/testing/t-maciej-tx-4-invite-only-gate.md` (removed with the testing folder; in git history).

### Inviting people (flow 2)

Only after step 6. Before sign-ups are on, an invitee can't create an account: B1 would arrive and the sign-in screen would refuse them.

- **One person:** Table Editor → `waitlist` → set `status` to `invited` → save. B1 goes out within a minute; `invited_at` fills itself. If the address bounced before or already has an account, nothing is sent (the Table Editor doesn't show why; the helpers below say so). Setting it back to `pending` before B1 has gone out cancels it.
- **A batch, oldest first:** `select * from public.waitlist_invite_next(20);` (at most 50 a call). It skips addresses that bounced or complained and people who already have an account, and lists the addresses it invited.
- **Someone not on the list:** `select public.waitlist_invite_email('name@example.com');` adds them (source `manual`) and invites them.
- **Send it again:** `select public.waitlist_resend_invite('name@example.com');`.

The helpers answer in one word: `invited`, `queued`, `already_invited` (use resend), `already_queued` (the first one is still on its way), `not_invited` (invite first), `cancelled` (the row was cancelled; set it to `invited` in the Table Editor if you mean it), `suppressed` (the address bounced or complained: fix the address, or lift the suppression above), `already_a_user`. Check what went out:
```sql
select created_at, to_email, status, last_error from public.email_outbox
where kind = 'waitlist_invite' order by created_at desc limit 20;
```

**Dashboard invitations from now on:** "Send invitation" works only for an address the hook lets in, so invite it on the waitlist first; B1 is the invite email to use.

**Taking an invite back** works until the person asks for their first code. That request creates their account (unconfirmed), and an existing account never passes the hook again; to stop them then, delete the user under Authentication → Users.

### Rollback

- **Let nobody new in:** Authentication → Sign In / Providers → "Allow new users to sign up" off. Existing users keep signing in; invitees wait.
- **The hook misbehaves** (for example every new sign-up fails): switch sign-ups off first, then the hook (Auth Hooks → Before User Created → Enable off). Never leave sign-ups on with the hook off: then anyone can create an account.
- **Stop B1** without touching the rest of the queue: `alter table public.waitlist disable trigger waitlist_enqueue_invite;` (and `enable` to resume). Rows already queued still go out; cancel them with `select public.email_cancel('B1:');`.

## TX-5 · Booking emails: going live

All agent steps, each needing Maciej's OK in the session, in this order. The worker goes first: `booking-public` starts queueing the five booking kinds the moment it's deployed, and a worker without their templates only retries them (for up to ~80 minutes).

1. ✅ (2026-10-10, v4, deployed from `t/maciej/tx-5-booking-emails` at db2cb7e8 = `maciej` eeed2460 with TX-4 + TX-5) **Worker** (agent, with OK), **from `maciej` after TX-5 has merged** (and after TX-4 too, if TX-4 has merged by then). A function deploy replaces the whole bundle, and TX-4 adds its own template to the same registry: a deploy from either task branch drops the other block's kinds, and their queued emails retry for ~80 minutes, then fail. Check first that no newer worker is live (`supabase functions list --project-ref wtoonrvuqumihpkbvwvs`, then compare with the last deploy recorded here):
   ```bash
   supabase functions deploy email-worker --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
2. ✅ (2026-10-10, history version `20261010160147`; both ops carry `notify_user_ids`, grants service_role only) **Migration** `20261010160147_tx5_booking_bell.sql` (renamed from `20261010160000` to its prod version on 2026-10-14) (agent, with OK): the host's bell. Check:
   ```sql
   select position('notify_user_ids' in prosrc) > 0 from pg_proc where proname in ('booking_op_commit', 'booking_op_release');
   ```
   Expect two `true` rows. Until it's applied, bookings still work; the host just gets no bell line.
3. ✅ (2026-10-10, v24; `functions:reconcile` OK; smoke: unknown slug and token answer 404) **Booking function** (agent, with OK):
   ```bash
   supabase functions deploy booking-public --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
   then `bun run functions:reconcile`. From here on `booking-public` sends nothing itself (the old `sendGuestEmail` and its `RESEND_FROM` are gone).
4. **Booking page copy** ships with the app (develop, then the next `/release` release). Until then the confirmation keeps saying a calendar invite is coming on Zoom-only links.
5. **Live check:** book a slot on a Google-connected link and on a Zoom-only link (the TX-5 checklist in docs/testing/, removed; in git history), cancel each, and read the rows:
   ```sql
   select kind, status, attempts, last_error, dedupe_key from public.email_outbox
   where kind like 'booking_%' order by created_at desc limit 20;
   ```

## TX-6 · Reminders + host cancel: going live

Prod changes ship with a release (`/release`, [release.md](release.md)). In this order, each with Maciej's OK:

1. ✅ (2026-10-16, with Maciej's OK, one deploy for TX-6 + TX-7: `email-worker` v5 from `develop` 56c9c27d) **Worker** from a branch holding every kind the live worker sends (TX-4 + TX-5 + TX-6), then `bun run functions:reconcile`:
   ```bash
   supabase functions deploy email-worker --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
   It must be live before step 2: the migration's triggers start queueing C6/C7.
2. ✅ (2026-10-16, history `20261014170000`, pushed with TX-7's from a scratch folder; both triggers present, 3/3 links at 1440) **Migration** `20261014170000_tx6_booking_reminders.sql`. Check:
   ```sql
   select tgname from pg_trigger where tgname in ('calendar_events_booking_follow', 'slot_bookings_email_follow');
   select count(*) filter (where guest_reminder_minutes = 1440), count(*) from public.exposed_slot_links;
   ```
   Expect both triggers, and every existing link at 1440.
3. ✅ (2026-10-16, v25 from `develop` 56c9c27d; unknown slug answers 404) **Booking function** (`booking-public`), so new bookings save their email context:
   ```bash
   supabase functions deploy booking-public --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
4. **The app** (the link editor's "Remind guests") ships with the next `/release` release. Until then links keep the 24-hour default.
5. **Watch:** `select kind, status, send_after, last_error from public.email_outbox where kind in ('booking_guest_reminder', 'booking_guest_host_cancelled') order by created_at desc limit 20;`

Bookings confirmed before step 3 have no email context and get no reminder or C6.

## TX-7 · Workspace emails: going live

All agent steps, each needing Maciej's OK in the session, in this order. Until step 2, prod keeps its old invite trigger, which posts to `send-workspace-invite` and gets a 503 (no email, no harm), so don't undeploy that function before the migration.

1. ✅ (2026-10-16, v5 from `develop` 56c9c27d, together with TX-6) **Worker** (agent, with OK), **from `maciej` after TX-7 has merged.** It must hold every kind the live worker sends: `waitlist_invite` (TX-4), the five `booking_*` kinds of TX-5 and the two of TX-6 (`booking_guest_host_cancelled`, `booking_guest_reminder`), `ops_alert` (TX-3) and now `workspace_invite`, `workspace_owner`, `workspace_removed`. A test pins that list (`templates/workspace.test.ts` › "the worker's templates"). Check no newer worker is live first (`supabase functions list --project-ref wtoonrvuqumihpkbvwvs`):
   ```bash
   supabase functions deploy email-worker --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
2. ✅ (2026-10-16, history `20261015153935`; checks as expected, helpers closed to clients, a rolled-back invite on prod queued one B3 with a 7-day expiry) **Migration** `20261015153935_tx7_workspace_emails.sql` (agent, with OK, per the release rule). It drops `on_workspace_invite_inserted` and `trigger_send_workspace_invite()`, adds the B3 trigger, the 20-a-day cap, the address check on accept, and B4/B5. Check:
   ```sql
   select tgname from pg_trigger where tgrelid = 'public.workspace_invites'::regclass and not tgisinternal order by 1;
   select to_regprocedure('public.trigger_send_workspace_invite()');
   select position('invite_email_mismatch' in prosrc) > 0 from pg_proc where proname = 'workspace_op_accept_invite';
   ```
   Expect `perm_invites_validate` and `workspace_invites_enqueue_email` (no `on_workspace_invite_inserted`), `null`, `true`.
3. ✅ (2026-10-16: deleted, gateway `404 NOT_FOUND`, reconcile clean) **Retire the old function** (agent, with OK):
   ```bash
   supabase functions delete send-workspace-invite --project-ref wtoonrvuqumihpkbvwvs
   curl -s -o /dev/null -w '%{http_code}\n' https://wtoonrvuqumihpkbvwvs.supabase.co/functions/v1/send-workspace-invite
   bun run functions:reconcile
   ```
   Expect `404` (the gateway's `NOT_FOUND`) and a clean reconcile. Its secret `WORKSPACE_INVITE_WEBHOOK_SECRET` was never set, so there is nothing to remove.
4. **The app** (join page mismatch state, the pending-join fix, the "Invite sent" toast) ships through develop and the next `/release` release, **in the same release as step 2 or after it**: before the migration, the toast says "Invite sent" while the old trigger still sends nothing. Until then an invitee on the old build who signs in with a code lands in onboarding and has to open the invite link again, and a mismatched address sees the raw `invite_email_mismatch`.
5. **Live check** (the TX-7 checklist in docs/testing/, removed; in git history): invite a throwaway address you can read from Settings → Members and access → B3 "<you> invited you to <workspace>" from "<you> via Moduo", reply-to you → "Accept invite" opens `app.moduo.app/join?invite=…` → sign in with a code → you land in the workspace, not onboarding. Read the rows:
   ```sql
   select kind, status, attempts, last_error, dedupe_key from public.email_outbox
   where kind like 'workspace_%' order by created_at desc limit 20;
   ```

### Day to day

- **Invites** need the invite power (owners and admins, or a custom role that has it). 20 per workspace per 24 hours, counted from the emails queued, so revoking or deleting invites doesn't free a slot. The 21st says "You've sent 20 invites today. You can send more tomorrow."
- **Revoking** a pending invite cancels its B3 if it hasn't gone out, and takes the address off the allow-list (TX-4's hook stops matching). It can't undo an account the address already created by asking for a code.
- **An invite only works for its address.** Anyone else signed in sees "This invite is for t•••@becker.studio. Sign in with that address to join." with Sign out.
- **Stop B3** without touching the rest of the queue: `alter table public.workspace_invites disable trigger workspace_invites_enqueue_email;` (and `enable` to resume). The daily cap counts queued emails, so while it's off the cap only counts invite rows.

## TX-8 · Email settings + the "account deleted" email: going live

All agent steps, each needing Maciej's OK in the session, as part of a `/release` release (AGENTS.md rule 8). Order matters: the migration first, because the new `delete-account` reads `email_suppressions` and deletes from `email_subscriptions`, which exist already, but the Settings group and the worker's filter need the migration.

1. **Migration** `20261208100000_tx8_email_preferences.sql` (agent, with OK; verified on the local stack by `supabase/probes/email-prefs.probe.sql`). Checks after applying:
   ```sql
   select to_regclass('public.email_preferences') is not null,
          has_function_privilege('anon', 'public.email_prefs()', 'EXECUTE'),
          has_function_privilege('authenticated', 'public.email_prefs_set(boolean, boolean)', 'EXECUTE'),
          has_function_privilege('authenticated', 'public.email_outbox__claim(integer, integer)', 'EXECUTE'),
          position('skipped_pref' in (select prosrc from pg_proc where oid = 'public.email_outbox__claim(integer, integer)'::regprocedure)) > 0;
   ```
   Expect `true, false, true, false, true`. Until it's applied, the Settings group stays hidden and every booking/trial email sends.
2. **`email-worker`: no deploy.** The filter lives in the claim (SQL); `OUTBOX_TEMPLATES` is unchanged (`waitlist_invite`, `ops_alert`, TX-5's booking kinds).
   **`resend-webhook`: deploy** (agent, with OK, from `maciej`), before or with step 3: it now ignores a bounce, complaint or Resend refusal of A2 (tag `kind=account_deleted`), so a deleted address doesn't land back on the do-not-email list. Harmless until Maciej connects the Resend webhook.
   ```bash
   supabase functions deploy resend-webhook --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
3. **`delete-account`** (agent, with OK), **from `maciej` after TX-8 has merged**. It uses `RESEND_API_KEY` (already set); without it the deletion still finishes and logs `farewell_not_configured`.
   ```bash
   supabase functions deploy delete-account --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
   then `bun run functions:reconcile`.
4. **Settings → Preferences → Email** ships with the app (`develop`, then a `vYYYY.M.D.N` tag through `/release`).
5. **Policy:** the privacy policy needs its TX-8 lines before step 3 goes live: "Email settings" (the two switches and Build updates) and, under account deletion, the last email and that the do-not-email entry also goes. PR #387 carried them into the old `prod-landing` branch and was closed unmerged on 2026-10-19 after the landing moved into `apps/landing-legacy/`; redo them there (branch `t/maciej/tx-8-privacy-lines` has the text).
6. **Live check** (throwaway account): turn Bookings off, book one of its links from another browser, and read the rows; then delete the account and look for A2 in the inbox and for no rows left:
   ```sql
   select kind, status from public.email_outbox where to_email = '<address>' order by created_at desc;
   select count(*) from public.email_subscriptions where email = '<address>';
   ```
   Expect `booking_host_new | skipped_pref` before the deletion and nothing after it.
7. **A2 bounce check** (once the Resend webhook is connected): delete a throwaway account whose address is Resend's bounce test address (`bounced@resend.dev`), then `select * from public.email_suppressions where email = 'bounced@resend.dev';` must return nothing. A row means Resend's bounce event doesn't carry our `kind` tag and `resend-webhook` re-suppressed the deleted address: delete the row and fix the classifier.
8. **`suppression_not_erased`** in the `delete-account` logs means the do-not-email entry of a deleted account stayed behind (the step after the auth delete only warns). Delete it by hand: `delete from public.email_suppressions where email = '<address>';`.

### Rollback

The switches only ever stop email: to send everything again, `update public.email_preferences set bookings = true, trial_billing = true;`. An older `delete-account` still works with the table in place (it just doesn't erase email rows or send A2).

## TX-9a · Welcome and trial emails: going live

All agent steps, each needing Maciej's OK in the session, in this order.

1. **Worker** (agent, with OK), **from `maciej` after TX-9a has merged.** It must hold every kind the live worker sends: `waitlist_invite` (TX-4), the seven `booking_*` kinds (TX-5, TX-6), `ops_alert` (TX-3), the three `workspace_*` kinds (TX-7) and now `welcome`, `trial_ending`, `trial_ended`. The list is pinned in `templates/workspace.test.ts` › "the worker's templates". If TX-7's worker isn't live yet, this deploy carries it too, and TX-7's own steps still follow its order. Check no newer worker is live first (`supabase functions list --project-ref wtoonrvuqumihpkbvwvs`):
   ```bash
   supabase functions deploy email-worker --project-ref wtoonrvuqumihpkbvwvs --no-verify-jwt --import-map supabase/functions/deno.json --use-api
   ```
2. **Migration** `20261208110000_tx9a_welcome_trial.sql` (agent, with OK; before applying, confirm prod's client grants on `profiles` are exactly INSERT (id, display_name, avatar_url) and UPDATE (display_name, avatar_url, updated_at), since the migration re-asserts them (as of 2026-11-29 they are): `select grantee, privilege_type, column_name from information_schema.column_privileges where table_schema = 'public' and table_name = 'profiles' and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE');`; per the release rule; independent of TX-7's). It adds `profiles.welcome_email_at`, the D1 trigger on `workspaces`, the profile trigger (D3, and keeping a waiting D1 current), the hourly D2 sweep (`email-trial-ending`, minute 41) and re-asserts the client column grants on `profiles`. Check:
   ```sql
   select tgname from pg_trigger where tgname in ('workspaces_enqueue_welcome', 'profiles_trial_emails', 'profiles_forget_trial_emails');
   select count(*) from public.profiles p where p.welcome_email_at is null and exists (select 1 from public.workspace_members m where m.user_id = p.id);
   select jobname, schedule from cron.job where jobname = 'email-trial-ending';
   select has_column_privilege('authenticated', 'public.profiles', 'welcome_email_at', 'UPDATE');
   ```
   Expect the three triggers, `0` (everyone already in a workspace is marked welcomed), `email-trial-ending | 41 * * * *`, `false`. The first sweep queues D2 for every no-card trial already inside its last 72 hours (correct: their date is right).
3. **The app** (onboarding says "14-day trial") ships with the next app promotion; nothing depends on its order.
4. **Live check:** a fresh invited account that makes its first workspace gets D1 about 5 minutes later, greeting by first name, with its trial's end date. Read the rows:
   ```sql
   select kind, status, attempts, last_error, dedupe_key, send_after from public.email_outbox
   where kind in ('welcome', 'trial_ending', 'trial_ended') order by created_at desc limit 20;
   ```

### Day to day

- **D1** goes once per person, ever (`profiles.welcome_email_at`), about 5 minutes after the first workspace they own; never for someone who owned a workspace before, or who was in any workspace when TX-9a shipped. Someone who joins later through an invite gets it when they first make a workspace of their own. Deleting the account cancels a D1/D2/D3 still waiting. If the trial reaches the profile from Stripe during those 5 minutes, the email picks up its date; without a trial (founders) it leaves that line out.
- **D2** goes to no-card trials ending within 72 hours with no plan chosen: no card saved on the customer or the subscription, a trial no longer than the no-card 14 days (a longer one was extended by a card), no active or past-due subscription. A trial with a card turns into a paid plan, so it gets nothing.
- **D3** goes when the profile moves trialing → canceled on Free. Never when one of the person's subscriptions was canceled as "Moduo account deleted", and never when the subscription just disappears (`inactive`).
- **"Trial and billing" off** (TX-8) mutes D2 and D3 when the worker claims them; until TX-8 is live they always send.
- **Stop them** without touching the rest of the queue: `select cron.unschedule('email-trial-ending');` for D2 (re-run the migration's `cron.schedule` to resume), `alter table public.workspaces disable trigger workspaces_enqueue_welcome;` for D1, `alter table public.profiles disable trigger profiles_trial_emails;` for D3.

## Mail rebuild · OAuth console setup (desktop engine)

The desktop engine (`apps/desktop/src-tauri/src/mail/auth/`) signs in with PKCE on a loopback redirect, so both apps are "desktop/public" clients: nothing in the binary is a real secret (Google's desktop client secret is not confidential by Google's own rules). These are the only OAuth apps mail uses; the legacy engine and its commands were deleted in MR-16.

### Google (Gmail and Workspace)

1. Google Cloud console → the Moduo project → **APIs & Services → OAuth consent screen**: External, add the scopes `https://mail.google.com/`, `openid`, `email`. `mail.google.com` is a restricted scope: until the app passes Google's verification and security assessment, only listed **test users** (max 100) can sign in, and their refresh tokens expire after 7 days.
2. **Credentials → Create OAuth client ID → Desktop app.** Put the client id in `MODUO_EMAIL_GOOGLE_CLIENT_ID` and its secret in `MODUO_EMAIL_GOOGLE_CLIENT_SECRET` (read at runtime or baked in at build time, `apps/desktop/src-tauri/src/config.rs`; handed to the engine in `commands/auth.rs`). The loopback redirect `http://127.0.0.1:<random port>/oauth/callback` needs no registration for a Desktop app client.
3. Workspace accounts: a Workspace admin may need to allow the app under **Security → API controls → App access control** (an `admin_consent_required:google_workspace` error means this).

### Microsoft (Outlook.com and Microsoft 365)

1. Entra admin center → **App registrations → New registration**, "Accounts in any organizational directory and personal Microsoft accounts".
2. **Authentication → Add a platform → Mobile and desktop applications**, redirect `http://localhost`; turn **Allow public client flows** on.
3. **API permissions → Add → APIs my organization uses → Office 365 Exchange Online**: delegated `IMAP.AccessAsUser.All`, `SMTP.Send`; plus `offline_access`; and **Microsoft Graph** delegated `Mail.Send` (the sendMail fallback when SMTP AUTH is disabled, `535 5.7.139`).
4. Put the application (client) id in `MODUO_EMAIL_MICROSOFT_CLIENT_ID` at build time (it falls back to the calendar app id).
5. A tenant that blocks user consent returns `admin_consent_required:outlook`: its admin grants consent once from **Enterprise applications → Moduo → Permissions**. A tenant with SMTP AUTH off needs nothing extra: send goes through Graph.

### Upgrade cutover

The first launch of the new engine runs `mail::migrate::run`: legacy accounts (`email:accounts_v1` and `email_accounts_v2` in redb) are copied into SQLite with their ids unchanged, so the keychain entries `email_<user>_<account id>` are reused and nobody signs in again; then the redb mail tables are deleted and mail re-downloads. A row with an unknown provider is skipped and reported, never fatal; a row that won't decode stops the cutover before anything is dropped (it retries next launch). A fresh install has no redb mail tables at all: they are defined only in `store_redb/legacy_mail.rs`, outside `ALL_TABLES`.
