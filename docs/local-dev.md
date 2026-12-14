# Local development stack

The whole loop runs on your Mac: Postgres, Auth, Storage, Realtime, Edge Functions, email (Mailpit) and Stripe test events. Prod (`wtoonrvuqumihpkbvwvs`) is only touched by a release: releases go out via `/release` and `.github/workflows/release.yml` ([release.md](release.md)).

## One-time setup (per machine)

| Need | Install |
| --- | --- |
| Docker runtime | `brew install --cask orbstack`, then open OrbStack once |
| Supabase CLI 3 or newer | `brew install supabase/tap/supabase` (logged in: `supabase login`). From CLI 2: `brew upgrade supabase/tap/supabase`; `stack.sh` refuses an older one. CI pins its version in `checks.yml` and `db-snapshot.yml`. |
| `psql` | `brew install libpq && brew link --force libpq` |
| Stripe CLI | runs in Docker, nothing to install; log in once: `docker run --rm -it -v "$HOME/.config/stripe:/root/.config/stripe" stripe/stripe-cli login` |

Homebrew's `stripe` formula refuses to install while the Xcode Command Line Tools are outdated, so the Docker image is the default.

## Daily loop

```bash
bun run local:up          # start the stack (bootstraps the DB the first time) + point .env.local at it
bun run dev:web           # app on http://127.0.0.1:8081, talking to the local stack
bun run local:functions   # optional: serve every Edge Function with hot reload
bun run local:stripe      # optional: print Stripe test-mode events as JSON (stripe listen --print-json; forwards nowhere)
bun run env:cloud         # switch .env.local back to the cloud project
bun run local:down        # stop (data kept)
```

- **Sign in:** `dev@moduo.local`. The app emails a 6-digit code; read it in Mailpit at http://127.0.0.1:54324. Nothing leaves the machine.
- **Studio** (tables, SQL, auth users): http://127.0.0.1:54323.
- **One stack for all worktrees:** `project_id = "moduo"`, so every worktree shares the same containers and data. Only one can run at a time, which is the point.

## OrbStack and DOCKER_CONTEXT

- The stack runs under **OrbStack** at `127.0.0.1:54322` (Postgres) and `:54321` (API). If Docker's machine-wide context points at another engine (Docker Desktop), Supabase CLI commands can't find it ("No such container: supabase_db_moduo"): prefix your own commands with `DOCKER_CONTEXT=orbstack` and never switch the context back. `scripts/agent/e2e.sh` sets it for you when OrbStack holds the stack.
- A worktree whose `.env.local` points at the cloud project makes `dev:web` and e2e talk to **prod**: run `DOCKER_CONTEXT=orbstack bun run env:local` first and check it prints `→ local stack (http://127.0.0.1:54321)`.

## How the database is built

`supabase db reset` cannot work yet: 22 of prod's tables have no migration file ([gotchas/supabase.md](gotchas/supabase.md)). So `scripts/local/stack.sh`:

1. dumps prod's **schema only** (no rows) into `~/.cache/moduo/supabase-snapshot/`, outside the repo and shared by every worktree (`bun run local:snapshot` refreshes it; it is a read);
2. loads `public`, `private` and `stripe`, plus prod's storage policies and its triggers on `auth.users`;
3. applies every repo migration **newer than the snapshot**: your unreleased migration runs locally first;
4. runs `supabase/seed.sql` (buckets, test user).

`bun run local:reset` wipes the local DB and repeats all of it in about 20 seconds. Prod only sees a migration on release day.

**The stack is shared** by every worktree, Claude session and dev server on this Mac (AGENTS.md rule 13). A reset wipes the rows and migrations other sessions are testing with, and `local:down` breaks their running servers. So both refuse unless `MODUO_SHARED_STACK_OK=1` is set, which you set only after the user confirms nobody else needs the stack; `.claude/settings.json` denies the raw `supabase db reset` and `supabase stop --no-backup`. To test a migration while others work, apply it on top: `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -v ON_ERROR_STOP=1 -1 -f <file>` (write it to be re-runnable, and leave other sessions' test data alone).

**Proper fix (open, needs Maciej + Mike):** commit a `00000000000000_baseline.sql` captured from prod and archive the pre-baseline files, so `supabase db reset` works for everyone and the snapshot step goes away.

## Edge Functions

`bun run local:functions` copies `supabase/functions/.env.example` to `supabase/functions/.env` (gitignored) on first run. Fill in **test-mode** Stripe keys there. `SUPABASE_URL` and the service key are injected by the CLI. `config.toml` pins `verify_jwt = false` for every function, matching prod.

## Stripe

Billing runs on Supabase's **Stripe Sync Engine** ([decisions/billing.md](decisions/billing.md), 2026-10-06): an integration installed from the Supabase dashboard that owns the `stripe-webhook`, `stripe-setup` and `stripe-worker` functions and mirrors Stripe into the `stripe.*` schema. Its code is not ours and must never be committed or redeployed over. Locally the `stripe.*` tables exist but nothing fills them, so:

- **Plan and limit behavior:** insert rows into `stripe.subscriptions` / `stripe.prices` in Studio (or SQL). `recompute_entitlement()` then sets the profile's plan exactly as on prod.
- **Checkout, portal, trials** (`create-checkout-session`, `create-portal-session`, `start-trial`, `extend-trial`) run locally with test keys in `supabase/functions/.env`. They create real test-mode objects in Stripe, but the local DB only sees them after you mirror them by hand.
- **A full webhook round trip** (Stripe → Sync Engine → trigger) is tested on cloud with test mode, before a release.

`bun run local:stripe` (Stripe CLI in Docker; log in once with `docker run --rm -it -v "$HOME/.config/stripe:/root/.config/stripe" stripe/stripe-cli login`) is there for watching and triggering test events.

## The 10,000-task perf gate (TV-D11b)

Tasks must stay instant at 10,000 tasks: opening a task, searching and switching views under 200 ms (spec §Assumptions #8, AC12.3, AC12.4). The gate runs on the local stack only; CI's stack (the `db-test` job) holds no rows and its e2e run is the signed-out smoke.

```bash
bun run perf:seed            # the fixture: perf@moduo.local's own workspace "Perf 10k", 10,000 tasks (idempotent; --force reseeds)
MODUO_TARGET=web ./node_modules/.bin/rsbuild dev --host 127.0.0.1 --port 8131   # or bun run dev:web
E2E_BASE_URL=http://127.0.0.1:8131 bun run perf   # seeds (or keeps) the fixture, then the Playwright `perf` project
```

- **The fixture** (`scripts/perf/seed-tasks-10k.ts`): 20 projects plus the Inbox, about 1,900 open tasks, 200 Backlog, 7,600 done and 300 Won't do; HTML descriptions, subtasks, dates, tags, blockers, a queue and comments. Task descriptions are Markdown since #408; the seed still writes the old HTML, which the app reads as Markdown (`htmlToMarkdown` in `supabase/functions/_shared/description-markdown.ts`). Every 500th task carries "quokka" (the spec searches it). Sign in as `perf@moduo.local` (the password is in the script) to look around.
- **The spec** (`e2e/tests/perf/tasks-10k.spec.ts`) times real input inside the page, from the input's first event to the frame that shows the result (median of three), checks that long lists and Board columns draw only a screenful, drags a card out of a 1,200-card column, and checks that adding or renaming a project never blocks the page for 200 ms. It logs every number; compare runs on the same machine.

## Apps signing in (OAuth server, MCPO)

`supabase/config.toml` turns Supabase Auth's OAuth 2.1 server on (`[auth.oauth_server]`, consent at `/oauth/consent`, dynamic registration on), so apps like Claude sign in locally as they will on prod (specs/mcp-oauth.md, removed 2026-11-26; in git history; decisions in [decisions/mcp.md](decisions/mcp.md)). The stack picks that up on its next restart. Until then, and whenever a restart would cut off other sessions, run a second Auth with it on, against the same database:

```bash
scripts/local/oauth-auth.sh up      # http://127.0.0.1:54399; `down` removes it
MODUO_OAUTH_AUTH_URL=http://127.0.0.1:54399 bun scripts/oauth-lockout-probe.ts
```

The probe runs a real authorization (register, authorize, consent, token) and checks that the app's token gets nothing from the Data API, Storage or the Edge Functions (served by the stack's edge runtime: after editing a function, `docker restart supabase_edge_runtime_moduo` before probing it). `supabase/tests/app_token_lockout.test.sql` is the same lockout in SQL.

## Not local (on purpose)

- **pg_cron jobs** (e.g. `purge-deleted` at 04:23 UTC) aren't in the snapshot; call the function by hand.
- **OAuth providers** (Google, Zoom) need real client IDs and redirect URLs; test those against cloud.
- **Desktop app:** `bun run dev:desktop` reads the same `.env.local`, so it uses the local stack too.

## Tests and the local stack

- **DB-backed tests run inside `bun run verify` whenever the local stack answers.** `apps/app/src/features/chat/privacy-rules.test.ts` probes `127.0.0.1:54322` with `psql` (override with `MODUO_DB_URL`) and runs `supabase/tests/*.sql`; with no stack it skips with a warning.
- **A red result there may come from the stack, not your code.** The snapshot has no `realtime` schema, so `chat_privacy.test.sql` fails its `realtime.messages` checks after `local:reset` ([gotcha](./gotchas/supabase.md)). `bun run local:down` (with the user's go-ahead, since it stops the shared stack) restores the default (skipped); `env:cloud` alone does not, since the test reads the DB URL, not `.env.local`.
- **Local sign-in:** a user created through the admin API can't sign in with a password. Set it in SQL with `extensions.crypt('<pw>', extensions.gen_salt('bf'))`, as `supabase/seed.sql` does.
- **Replay prod's function grants before trusting a local probe**: the snapshot grants `anon`/`authenticated` EXECUTE on every function ([gotcha](./gotchas/supabase.md)).
