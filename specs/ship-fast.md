# Spec: Ship fast in alpha (SF)

> Status: **Draft** · Owner: mike (engineer mode) · Related: `docs/release.md`, `docs/decisions/workflow.md` (2026-11-26 release timing), `docs/decisions/desktop-release.md`, `docs/decisions/permissions.md:65` (analytics opt-in), `docs/posthog.md`

## Scope

Merging into `mike` is already fast: a task PR merges in a median of 16 minutes, and on 2026-11-29 53 PRs merged into `mike`. The CI/CD pipeline is also fast: after a tag, web is live in 4 minutes and desktop builds in 6–14. The time between a merge and the user is spent elsewhere:

- Every release with migrations or Edge Functions needs a person to apply them by hand. Prod's migration history doesn't match the repo, so this goes through a scratch folder.
- Every UI change reaches desktop users only through a signed native build, the updater and a restart.
- Unfinished work waits on a branch, because there is no way to ship it hidden.

Macro (macro-inc/macro) ships about 6 releases a week. The prod web deploy also publishes an over-the-air (OTA) web bundle that their installed apps reload into, and dark work hides behind PostHog flags. The full comparison is in `docs/local/competitors/macro-agentic/7-shipping-speed.md` (local only).

This spec delivers three things:

- **A. Migrations and Edge Functions ship from CI.** Prod's migration history is repaired once. After that, `release.yml` applies pending migrations and deploys changed functions once a founder clicks approve in GitHub.
- **B. Signed OTA UI updates for the Tauri desktop app.** A web release reaches desktop users without a native build. This is Macro's design, plus what Macro skips: a signature, health-based rollback, a staged rollout and a kill switch. Mike chose the full version on 2026-11-30, knowing the Tauri app retires at the native cutover (`specs/native-foundation.md`, row 13).
- **C. Feature flags.** Unfinished work merges and ships hidden. Flags are edited in PostHog and evaluated on our server, so no person's data goes to PostHog for it.

Auto-release (cutting tags without a person) is **out of scope**.

## Product behavior & UX

**A. Releasing (for the founders).**

1. `/release` no longer stops on migrations or functions. When the release contains them, it says so and says that CI will apply them once you approve.
2. The release run pauses at a `supabase` job and GitHub asks a founder to approve the `supabase-production` environment. One click, in the Actions tab or on GitHub mobile.
3. The job then:
   - checks that prod's history matches the repo;
   - dry-runs the migrations and confirms the list is exactly the pending files;
   - applies them, then verifies they landed;
   - deploys the changed functions.
4. Web, the MCP proxy and desktop start only after the job succeeds.
5. A release with no migrations and no function changes skips the job and asks nothing.

**B. Desktop updates (for anyone using the desktop app).**

1. About 8 seconds after launch, and every 60 minutes after that, the app asks the update server whether a newer UI bundle exists for its channel.
2. If one does, it downloads it in the background and verifies it.
3. Once ready, the existing update toast reads "Moduo {version} is ready", with **Reload** and "See what's new".
4. The new UI applies at the first of these moments:
   - the person clicks Reload;
   - the window is hidden (minimised, another app full-screen, or the window closed to the Dock);
   - the next launch.

   A reload takes about a second. Sign-in, drafts saved to the device and local data stay, because the app keeps the same origin.
5. A reload never happens while something would be lost. That means:
   - an unsent mail compose or chat draft not yet saved;
   - an OAuth sign-in in progress;
   - a native update relaunching.
6. Settings → About shows two lines: the app version (the native shell) and the UI build.
7. If a bundle needs a newer native app, the bundle isn't applied. The existing native updater offers the app update as it does today.

**C. Feature flags (for the founders and agents).**

1. A builder adds a flag key in code and gates the unfinished surface with it: a whole module tab, a route, or a component.
2. The flag is created in PostHog (EU project) and targeted at founders' user ids, a platform, an environment or a rollout percentage.
3. Every signed-in app (web and desktop) fetches its flag values:
   - at sign-in;
   - every 10 minutes;
   - on window focus, if the last fetch is over 10 minutes old.

   Turning a flag on in PostHog shows the surface within 10 minutes, with no release.
4. With no flag values (offline on first launch, PostHog down, no key), everything flagged stays hidden. The last values fetched for that person on that device are used until a fetch succeeds.
5. In dev and staging, `?flag=<key>` forces a flag on and `?flag=-<key>` forces it off for that browser profile; `?flag=reset` clears the overrides. Production ignores overrides.

## Edge cases

- **A: history drift after the repair.** Someone applies SQL in the editor and prod gains a version the repo doesn't have. The `supabase` job fails before writing anything and names each version.
- **A: another session applies a migration between the dry run and the push.** The job re-reads prod's history immediately before pushing. If it changed, the job fails without writing.
- **A: a migration fails mid-push.** The CLI applies each file in its own transaction. The job fails; the files before it are recorded and the failed one isn't. A person fixes it forward with a new migration, never by editing the applied file. Web, mcp and desktop don't run.
- **A: approval never arrives.** GitHub waits up to 30 days, then the run fails. Re-running the release run's failed jobs asks again.
- **A: a `_shared` change.** Every function that imports the changed file redeploys.
- **A: `moduo-mcp` changed.** It deploys inside the `supabase` job, before the `mcp` job checks discovery.
- **A: the repair finds a file whose objects aren't in prod.** It stops and names the file, the object it looked for, and that the file must be applied, not marked.
- **B: offline.** Checks fail quietly and retry on the next interval. A half-downloaded bundle resumes or restarts on the next check.
- **B: the update server is down or returns an error.** Treated as "nothing new" (fail closed).
- **B: a bundle with a bad signature, a checksum mismatch, the wrong channel, a lower build, or a manifest that doesn't match the offer.** It is deleted and never applied; the app keeps what it runs. The failure goes to the app log.
- **B: the new UI crashes on start.** The page doesn't acknowledge within 30 seconds, or two launches in a row never acknowledge. The shell switches back to the last good bundle, or to the built-in one, and marks that build bad on this install so it is never offered again.
- **B: a lazy chunk from the old build is requested after a switch.** Hashed files fall back to the previous generation, so an open view keeps working until it reloads.
- **B: the app-cache folder is purged by the OS.** Bundles live in the app's data folder, and a completion record lists every file. A bundle with a missing file is refused at start, and the built-in UI is used.
- **B: a revoked build.** The server answers `clear`, and installs running it go back to the built-in UI on the next check.
- **B: the native shell auto-updates while an OTA bundle is active.** The new shell's built-in UI is used if it is newer than the saved bundle; otherwise the saved bundle stays.
- **B: staging and production installs on one Mac.** Each channel has its own signing key and storage, so a staging bundle never verifies on production.
- **C: a flag key in code that PostHog doesn't know.** It evaluates to off.
- **C: a flag condition the evaluator doesn't support** (cohorts, multivariate, a property we don't send). It evaluates to off, and the function logs the key once per instance.
- **C: a person switches workspace.** Flags re-fetch with the new workspace id.
- **C: signed out.** Flags are all off, and the cache for that user stays on the device.
- **C: a hidden module's URL opened directly.** It redirects as an unknown route, the same as a module the person has no permission for.

## Acceptance criteria

**A. Migrations and functions from CI**

- **AC1:** After the one-time repair:
  - Prod's `supabase_migrations.schema_migrations` lists exactly the repo's file versions, except files not yet applied, which are all listed as pending.
  - A copy of the table from before the repair is kept in `supabase_migrations.schema_migrations_pre_sf1`.
  - No table, function or policy changes.
- **AC2:** The repo files that have no counterpart in prod by version or by name (`contacts_v2`, `companies_delete`, `api_key_expiry` as of 2026-11-30) are marked applied only after a catalog check finds what each one creates. A failed check stops the repair and names it.
- **AC3:** For a release whose diff since the last tag contains migrations:
  - Once a founder approves the `supabase-production` environment, CI applies exactly the pending files, in version order.
  - Each one is recorded under its file version.
  - The web, mcp and desktop jobs start only after that succeeds.
- **AC4:** If prod has a version the repo doesn't, or the dry run lists anything other than the expected pending set, or prod's history changes between the check and the push, the job fails before writing and names each mismatch.
- **AC5:** Functions:
  - Changed Edge Functions deploy after the migrations, with the right flags: import map where needed, and `--no-verify-jwt`.
  - A `_shared` change redeploys every function that imports it.
  - `moduo-mcp` deploys before the `mcp` job.
  - A release with no migrations and no function changes skips the job and asks for no approval.
- **AC6:** `/release`, `docs/release.md` and the rules describe the new flow. A Claude session still cannot write to prod Supabase without asking.

**B. Desktop OTA**

- **AC7:** A production web release reaches a running production desktop app with no native build and no install, within its next launch or 60 minutes of it being open. Sign-in, local data and preferences are kept.
- **AC8:** A bundle is never applied unless its manifest signature verifies against that channel's key, the zip's SHA-256 matches the signed manifest, and the channel matches. Its build must also be newer than the running one, and its native requirement must be met.
- **AC9:** A bundle whose UI doesn't acknowledge within 30 seconds of loading, or that fails to acknowledge on two launches in a row, is replaced by the last good bundle or the built-in UI. That build is never offered to this install again.
- **AC10:** A bundle that needs a newer native shell is not applied, and the native updater path offers the shell update.
- **AC11:** Each channel has its own bundle kill switch and rollout share, separate from the native ones, and can revoke a build. A revoked build is cleared on the next check.
- **AC12:** A pending bundle applies on Reload, when the window is hidden, or at the next launch, and never while a reload hold is active.
- **AC13:** Settings → About shows the app version and the UI build. The `min_build` read-only gate compares the UI's version.
- **AC14:** The bundle publishes only after the release canary passes. A release whose changes are UI-only, with the native API unchanged, builds no native desktop app.

**C. Feature flags**

- **AC15:** A flag is off whenever no value has been fetched for this person on this device. Otherwise the last fetched value holds while offline or on error.
- **AC16:** Flag evaluation sends no data about the person to PostHog, and posthog-js still loads only after analytics opt-in.
- **AC17:** Changing a flag in PostHog shows or hides the gated surface on web and desktop within 10 minutes (or on the next focus after 10 minutes), with no release.
- **AC18:** A module hidden by a flag loses its tab, its ⌘N shortcut and its capture entry, and its route redirects.
- **AC19:** Overrides work in dev and on staging (`?flag=`) and are ignored in production.
- **AC20:** A flag key declared but used nowhere fails CI.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `scripts/release/migration-history.test.ts` · "plans a repair from prod and repo lists" | AC1 | given prod rows and repo files, the plan deletes prod-only rows, inserts the missing repo versions, and leaves pending files out |
| same · "matches renamed files by name, unmatched ones need a check" | AC2 | a file applied under another version is matched by name; one with no name match is put on the check list, not marked |
| same · "refuses when a catalog check is missing or fails" | AC2 | the plan can't be rendered while an unmatched file has no passing check |
| `scripts/release/migration-history.test.ts` · "drift: prod-only version fails" | AC4 | after the repair, any prod version not in the repo is reported, and the job's check exits non-zero |
| `scripts/release/db-release.test.ts` · "pending set equals the dry run" | AC3, AC4 | a dry-run list with an extra or missing file fails; an exact one passes |
| same · "functions to deploy from a diff" | AC5 | a `_shared` change yields every importer; a test-only change yields nothing; `moduo-mcp` sorts first |
| same · "deploy flags per function" | AC5 | functions that import zod get the import map; all get `--no-verify-jwt` |
| `scripts/ci/workflows.test.ts` · "release.yml: supabase job gates web, mcp, desktop" | AC3, AC5 | the web, mcp and desktop jobs `need` supabase; the job uses the `supabase-production` environment and is skipped when nothing changed |
| `.claude/hooks/guard-prod-db.test.sh` (unchanged, still green) | AC6 | a session's `db push`, functions deploy and prod SQL still ask |
| `apps/desktop/src-tauri/src/bundle/resolver.rs` · tests | AC7, AC8 | the active OTA serves its files; extensionless paths get `index.html`; hashed misses fall back to the previous generation; `..` is refused |
| `apps/desktop/src-tauri/src/bundle/verify.rs` · tests | AC8 | a bad signature, wrong channel, checksum mismatch, lower build or unmet native API is each rejected |
| `apps/desktop/src-tauri/src/bundle/startup.rs` · tests | AC9, AC10 | startup prefers a newer verified pending bundle; refuses incomplete or outdated ones; reverts after a missed ack or two unacked launches; a bad build stays bad |
| `infra/update-server/src/server.test.ts` · "bundle check" | AC10, AC11 | the decision order: paused → 204, revoked → clear, not newer → 204, native API too low → `native_update_required`, out of rollout → 204, else update |
| `apps/app/src/features/updater/use-bundle-updater.test.ts` | AC12 | applies on Reload, on hidden, and on launch; not while a hold is set |
| `apps/app/src/features/settings/about.test.ts` · "shows shell and UI versions" | AC13 | About renders both lines, and `min_build` uses the UI version |
| `scripts/release/ota-manifest.test.ts` | AC8, AC14 | the manifest is canonical; the signature verifies with the channel key and fails with the other channel's |
| `scripts/ci/native-api.test.ts` | AC10, AC14 | changing the command list or capabilities without bumping `NATIVE_API` fails |
| `scripts/ci/workflows.test.ts` · "release.yml: bundle publishes after web, native build skipped for UI-only" | AC14 | the publish job needs the web jobs; the desktop native build is skipped when `NATIVE_API` and the shell paths are unchanged |
| `supabase/functions/feature-flags/evaluate.test.ts` | AC15, AC17 | the evaluator matches PostHog's rollout hash on known vectors; property filters work; unsupported conditions evaluate off |
| `supabase/functions/feature-flags/index.test.ts` | AC16 | the function calls PostHog only for the definitions, never with the user id; it refuses without a valid JWT |
| `apps/app/src/lib/flags.test.ts` | AC15, AC19 | defaults off; the cache is used offline; overrides apply in dev/staging only; refetch on the interval and on focus |
| `apps/app/src/lib/analytics.test.ts` (unchanged, still green) | AC16 | posthog-js stays configured with flags disabled |
| `apps/app/src/components/app/app-chrome-constants.test.ts` · "flagged module hidden" | AC18 | a flagged-off module is left out of the nav, ⌘N and capture, and its route is not reachable |
| `scripts/ci/flags.test.ts` | AC20 | every key in `FLAG_KEYS` is referenced outside `lib/flags.ts` |

## Assumptions & technical decisions

**A.**

- **The repair rewrites history rows; it does not baseline the schema.** 22 of 44 tables were created outside any migration (`docs/decisions/data.md:130`), and CI tests on a prod snapshot (`scripts/local/stack.sh`), so a fresh baseline would be a rewrite with no payoff.
  - The repair copies the table, then deletes prod-only rows and inserts the repo versions, in one transaction. A person runs it, and `guard-prod-db.sh` asks (rule 11).
  - *Rejected:* `supabase migration repair` per version, about 110 CLI calls with no single transaction.
  - Measured 2026-11-30: prod 282 rows, repo 250 files. About 80 repo files were applied under other versions. 3 have no name match. `20261129200000_rls_set_tasks_read` (RLS-4) is genuinely pending.
- **CI applies with the Supabase CLI** pinned at 3.4.0, as in `checks.yml:317`:
  - `db push --remote --include-all --skip-vault --yes`;
  - from a scratch copy of `config.toml` with `[db.migrations] enabled = true` and `supabase/templates/` (`docs/release.md:41`);
  - credentials `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` in a new environment, `supabase-production`: `v*` tags only, required reviewers Mike and Maciej, "prevent self-review" off.
  - *Rejected:* MCP `apply_migration` (it stamps the apply time); a separate dispatch workflow (it would need its own guard and concurrency).
- **Rule 11 is rephrased, not dropped:** "A session never writes to prod Supabase without asking; CI writes only after a founder approves `supabase-production`." `guard-prod-db.sh`, `risk-hook.ts` and the lane deny list stay as they are.
- **Functions take their flags from `config.toml`.** The four functions missing there (`auth-email-hook`, `email-worker`, `purge-deleted`, `resend-webhook`) get `[functions.*]` entries, so a plain `functions deploy --use-api` is right for every function.
- **The maciej+mike merge rule for shared functions** (`docs/release.md:63`) is moot: CI deploys from the tagged develop commit, which contains both branches.

**B.**

- **Override the `tauri` scheme itself** with `register_asynchronous_uri_scheme_protocol("tauri", …)`. The origin then stays `tauri://localhost` (Windows: `http(s)://tauri.localhost`), so localStorage, IndexedDB and cookies are kept.
  - Upstream Tauri 2.12 keeps `protocol::tauri::get` private, so embedded files are served through the public `AppHandle::asset_resolver()`. *Rejected:* forking Tauri, as Macro does.
- **Signed manifests, per-channel ed25519 keys:**
  - `manifest.json` = `{kind:"moduo-ota-bundle", schema:1, channel, build, version, gitSha, minNativeApi, zipSha256, zipSize}`, with a detached `manifest.sig`.
  - Public keys are compiled into the shell (`bundle/keys.rs`). Private keys are `MODUO_OTA_KEY_STAGING` and `MODUO_OTA_KEY_PRODUCTION` in `desktop-signing`.
  - Signing uses Node's `crypto.sign` (ed25519); verifying uses `ed25519-dalek`, which is already a dependency.
  - *Rejected:* reusing the Tauri updater's minisign key. Staging and production share it, and a native-update signature must never pass as a bundle.
- **Build numbers:** `build` = epoch seconds at bundle build, monotonic per channel.
  - The shell's built-in UI carries its own `bundle-manifest.json`, so "newer than built-in" is comparable.
  - `NATIVE_API` is an integer in `apps/desktop/src-tauri/src/native_api.rs`, held by `native-api.lock`: a hash of the `generate_handler!` list, the capabilities and the plugin list. `scripts/ci/native-api.test.ts` fails when the hash changes without a bump.
- **The update server owns the decision:** `GET /desktop/<channel>/bundle/<target>/<arch>?build=&native_api=&install=`.
  - Rollout and pause live in KV `bundle:<channel>`, separate from the native `channel:<channel>`; revoked builds live in KV `bundle-revoked:<channel>`.
  - R2 layout: `desktop/<channel>/bundles/<build>/{bundle.zip,manifest.json,manifest.sig}`, written once, then the forward-only pointer `desktop/<channel>/bundle.json`, the same seal-then-point pattern as `_desktop-release.yml:1012-1055`.
- **The bundle is a desktop-target build** (`MODUO_TARGET=desktop` with the desktop `PUBLIC_*` values), never `dist/web`, which stubs out Tauri (`rsbuild.config.ts:159-177`).
  - It is built and signed in `desktop-signing` and uploaded in `cloudflare-deploy`, mirroring `build-mac` → `publish`.
  - Production publishes from `release.yml` after `web` succeeds; staging from `app-staging.yml`.
- **Health:** after loading a new bundle, the page calls `bundle_ack(build)` once AppChrome has mounted. With no ack in 30 seconds, or two launches with the build unacked, the shell reverts. Bad builds are kept in `bad-builds.json` in the data folder. Macro has no such rollback.
- **Storage:** bundles live in the app data folder, not the cache folder (`<data>/ota/<channel>/<build>/`). Each has a completion record (file count, sizes, paths), as in Macro's `completion.rs`. The two newest generations are kept.

**C.**

- **Flags are evaluated on our server, from PostHog's definitions.** The `feature-flags` Edge Function:
  - verifies the caller's JWT itself;
  - fetches flag definitions with a server-only feature-flags secure key (`POSTHOG_FLAGS_KEY`), cached 60 seconds per instance;
  - evaluates locally for `distinct_id = user id` with the properties `platform`, `environment`, `workspace_id` and `build`;
  - returns `{flags: Record<key, boolean>, at}`.

  PostHog never receives the user id from this path, which keeps the 2026-10-07 opt-in decision (`permissions.md:65`) and the privacy policy true. *Rejected:* posthog-js flags (they load PostHog for everyone and send the id); the app Worker (desktop doesn't go through it).
- **The evaluator is our own small subset:** boolean flags; release conditions on those four properties plus `id`, with the operators exact, is_not, icontains and is_set; and the rollout percentage with PostHog's hash, `sha1("<key>.<distinct_id>")` → first 15 hex digits / 0xfffffffffffffff. Anything else evaluates off.
  - It has conformance vectors from PostHog's docs.
  - *Rejected:* posthog-node inside Deno (Node built-ins, a cold-start cost, and far more than we use).
- **Client side:**
  - `apps/app/src/lib/flags.ts` holds the `FLAG_KEYS` const union (each key with `owner` and `removeBy`), the fetch through `getRuntime()`, a localStorage cache per user (`moduo:flags:<userId>`), the overrides and a `useSyncExternalStore` store.
  - `apps/app/src/hooks/use-flag.ts` and a `<FlagGate>` component sit on top.
  - A flag key list is not a contracts vocabulary, since it has no Postgres column (`.claude/rules/contracts.md`).
- **Module hiding goes through `visibleModuleNavItems`** (`app-chrome-constants.ts:34`), so the unknown-route redirect, ⌘N and capture follow automatically.

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| SF-1 | Repair prod migration history | the plan and check script, the catalog checks for the 3 unmatched files, the repair run with Mike's OK, the drift check, and the 4 missing function config entries | AC1, AC2, AC4 | — |
| SF-2 | Migrations and functions from release.yml | the `supabase` job, the `supabase-production` environment, the functions diff and deploy, and the `/release` skill, docs and rule 11 wording | AC3, AC4, AC5, AC6 | SF-1 |
| SF-3 | Desktop shell serves the active bundle | the `tauri` scheme override, the resolver, the state, startup selection, `bundle_ack`, health revert, `NATIVE_API` and its lock and test | AC8, AC9 (local half) | — |
| SF-4 | Build, sign and publish bundles | the desktop-target bundle build, the manifest and signing, the keygen script, R2 publishing in release.yml and app-staging.yml, and the update-server bundle route with KV rollout, pause and revoke | AC8, AC10, AC11, AC14 (publish half) | SF-3 |
| SF-5 | Desktop checks, downloads and applies | the check loop, download, verify, unzip, the completion record, reload holds and apply moments, the toast, and About's two versions | AC7, AC9, AC10, AC12, AC13 | SF-3, SF-4 |
| SF-6 | Native build only when the shell changes | `release.yml` skips the native build for UI-only releases, a rehearsal on staging, and the runbook in `docs/release.md` §5 | AC14 | SF-5 |
| SF-7 | Flags service and client | the `feature-flags` Edge Function and evaluator, `lib/flags.ts`, `useFlag`, the overrides, the cache and the refetch | AC15, AC16, AC17, AC19 | — |
| SF-8 | Gating helpers and guardrails | `<FlagGate>`, flagged module nav, the unused-key CI test, the `.claude/rules/flags.md` path rule, and the how-to in `docs/posthog.md` | AC18, AC20 | SF-7 |

A (SF-1→2), B (SF-3→6) and C (SF-7→8) are independent tracks and can run in parallel sessions.

## Block briefs

### SF-1 · Repair prod migration history

- **Goal:** prod's `schema_migrations` matches the repo's file versions, with only genuinely pending files missing. A read-only drift check exists for SF-2 and for people.
- **Acceptance criteria:**
  - **AC1:** after the repair, prod lists exactly the repo's file versions except pending ones; a pre-repair copy is kept in `supabase_migrations.schema_migrations_pre_sf1`; no schema object changes.
  - **AC2:** repo files with no prod counterpart by version or name (`contacts_v2`, `companies_delete`, `api_key_expiry` as of 2026-11-30) are marked applied only after a catalog check finds what each creates; a failed check stops the repair and names it.
  - **AC4 (drift half):** a prod version the repo doesn't have is reported, and the check exits non-zero.
- **Tests:** `scripts/release/migration-history.test.ts`: "plans a repair from prod and repo lists", "matches renamed files by name, unmatched ones need a check", "refuses when a catalog check is missing or fails", "drift: prod-only version fails".
- **Start here:**
  - `scripts/local/stack.sh:133-152` already matches by version or name and skips files before `20261010000000`.
  - `docs/release.md:23-55` covers the history problem and the one-transaction insert.
  - Read prod with the Supabase Management API's SQL endpoint (or MCP `execute_sql` in a session, which asks).
  - Write `scripts/release/migration-history.ts` with the modes `plan`, `check` and `render-sql`, plus a `catalog-checks.ts` map from file to SQL probe (for example `api_key_expiry` → the function or column it adds).
  - Add `[functions.*]` entries for `auth-email-hook`, `email-worker`, `purge-deleted` and `resend-webhook` (`verify_jwt = false`, `import_map` for the first two), following `supabase/config.toml:423-489`.
- **Decisions that apply:**
  - `docs/decisions/data.md:130` (no baseline; 22 tables outside migrations).
  - `data.md:96` (history rows inserted by hand).
  - `docs/release.md:25` (never `apply_migration`).
- **Traps:**
  - Rule 11: the repair SQL is a prod write, so show it to Mike and run it only on his yes. `guard-prod-db.sh` will ask.
  - The `RLS-4` migration `20261129200000_rls_set_tasks_read` may get applied meanwhile: re-read prod right before rendering.
  - Never touch `statements` or `name` semantics beyond what the CLI expects; insert `ARRAY[]::text[]`.
  - Rule 5: never edit an applied file.
- **Not in this block:** applying migrations from CI (SF-2).

### SF-2 · Migrations and functions from release.yml

- **Goal:** a release with migrations or function changes pauses for one founder approval, then CI applies and deploys before web, mcp and desktop. `/release` and the docs say so.
- **Acceptance criteria:**
  - **AC3:** after approval, CI applies exactly the pending files in version order, each recorded under its file version; web, mcp and desktop start only after it succeeds.
  - **AC4:** a prod-only version, a dry run listing anything else than the expected pending set, or a history change between check and push fails the job before writing, naming each mismatch.
  - **AC5:** changed functions deploy after migrations with the right flags; a `_shared` change redeploys every importer; `moduo-mcp` deploys before the mcp job; a release with neither skips the job with no approval.
  - **AC6:** `/release`, `docs/release.md` and the rules describe the new flow; a session still can't write to prod Supabase without asking.
- **Tests:** `scripts/release/db-release.test.ts` ("pending set equals the dry run", "functions to deploy from a diff", "deploy flags per function"); `scripts/ci/workflows.test.ts` ("release.yml: supabase job gates web, mcp, desktop"); `guard-prod-db.test.sh` stays green.
- **Start here:**
  - `.github/workflows/release.yml:43-121` (resolve, web, mcp; the concurrency group `release-production` at :27).
  - The resolve job computes `changed` with `git diff <last tag>`, the way it already decides desktop (:67-94).
  - The new job `supabase` (`needs: resolve`, `if: changed`, `environment: supabase-production`) uses the CLI setup from `checks.yml:317-320` and calls `bun scripts/release/db-release.ts`, which runs check → dry-run → re-check → push → verify → functions.
  - `/release` skill step 8: `.claude/skills/release/SKILL.md:36,52,74`.
  - Docs: `docs/release.md:12` and §2–3; `AGENTS.md` rule 11 and `docs/agents/rules.md:15`.
- **Decisions that apply:**
  - `docs/decisions/workflow.md:154-168` (secrets in environments behind branch policies).
  - `docs/release.md:155` ("the tag is the gate").
  - `_deploy-mcp-proxy.yml:67-91` (mcp refuses until `moduo-mcp` is out).
- **Traps:**
  - `--skip-vault` always.
  - Without `[db.migrations] enabled = true` in the scratch config, the push is a silent no-op.
  - CLI 3 targets the local stack without `--remote`.
  - The environment needs `v*` tags only; a person creates it in GitHub settings (❓ Needs you).
  - AGENTS.md must stay under 6 KB (`lint:rules`).
- **Not in this block:** the history repair itself (SF-1).

### SF-3 · Desktop shell serves the active bundle

- **Goal:** the Tauri shell serves the UI from a verified local bundle directory when one is active, else from its built-in files, on the same `tauri://` origin. It reverts on a missed health ack. No network yet.
- **Acceptance criteria:**
  - **AC8 (local half):** a bundle directory without a valid completion record, with a build not newer than the built-in one, or with an unmet `NATIVE_API` is never served.
  - **AC9:** a bundle whose UI doesn't acknowledge within 30 s of loading, or fails to acknowledge on two launches in a row, is replaced by the last good bundle or the built-in UI, and that build is never used again on this install.
- **Tests:** `bundle/resolver.rs` tests (active files, `index.html` for extensionless paths, previous-generation fallback for hashed files, `..` refused), `bundle/startup.rs` tests, `scripts/ci/native-api.test.ts`.
- **Start here:**
  - `apps/desktop/src-tauri/src/lib.rs:392-440` (plugin setup; register the protocol in the builder).
  - `src/navigation.rs:19-36` (origins).
  - Upstream `AppHandle::asset_resolver()` for the built-in files.
  - Port the shape of Macro's `bundle_routes.rs:74-140` (`RwLock{active,fallback}`), `asset_service.rs:103-170`, `completion.rs:14-96` and `startup.rs:63-76` (copied to `scratchpad/macro-repo` this session; re-clone `macro-inc/macro` at `9ed57270` if gone).
  - New module `src/bundle/{mod,resolver,state,startup,keys}.rs`; `native_api.rs` and `native-api.lock`.
- **Decisions that apply:** `docs/decisions/desktop-release.md:56` (`csp: null`); the SF entry in `desktop-release.md` (2026-11-30).
- **Traps:**
  - `.claude/rules/desktop-rust.md` (Rust isn't in `verify`; run its gates).
  - Tier 2 path (updater), so the validator runs.
  - Windows origin is `http(s)://tauri.localhost`.
  - Never a new scheme: the origin must not change.
- **Not in this block:** downloading and verifying signatures (SF-5), the server (SF-4).

### SF-4 · Build, sign and publish bundles

- **Goal:** every production release and every staging deploy publishes a signed desktop-target UI bundle to R2, and the update server answers bundle checks with rollout, pause and revoke.
- **Acceptance criteria:**
  - **AC8 (publish half):** the manifest is signed with the channel's ed25519 key and names its kind, channel, build, version, gitSha, minNativeApi, zipSha256 and zipSize.
  - **AC10:** the server answers `native_update_required` when the bundle needs a newer `NATIVE_API`.
  - **AC11:** per-channel bundle kill switch and rollout share separate from native; a revoked build gets `clear`.
  - **AC14 (publish half):** production publishes only after the web jobs (the canary) succeed.
- **Tests:** `scripts/release/ota-manifest.test.ts`; `infra/update-server/src/server.test.ts` "bundle check"; `scripts/ci/workflows.test.ts` "bundle publishes after web".
- **Start here:**
  - `infra/update-server/src/server.ts:323-371` (routes; add a branch beside :349), :124-162 (KV and rollout bucket).
  - `_desktop-release.yml:526-546` (desktop env and signing secrets), :839-855 and :1012-1055 (publish and seal).
  - `release.yml:96-108` (web).
  - `desktop-rollout.yml:44-57` (add a `kind: native|bundle` input).
  - New: `scripts/release/ota-manifest.ts` (build, sign, verify) and `scripts/release/ota-keygen.ts`, which writes keys to files for a person to upload and never prints the private key.
- **Decisions that apply:** `desktop-release.md:44` (per-arch bundles), :53 (shared workflow); `docs/release.md:157-161` (one updater key for both channels, the reason for new keys).
- **Traps:**
  - The bundle must be a `MODUO_TARGET=desktop` build with the desktop `PUBLIC_*` values, never `dist/web`.
  - Signing secrets live only in `desktop-signing`.
  - `.claude/rules/ci-release.md`; Tier 2.
- **Not in this block:** the client (SF-5).

### SF-5 · Desktop checks, downloads and applies

- **Goal:** the desktop app finds, downloads, verifies and applies new UI bundles safely, with holds, the toast and About showing both versions.
- **Acceptance criteria:**
  - **AC7:** a production web release reaches a running production desktop app with no native build or install, within its next launch or 60 min of being open; sign-in, local data and preferences are kept.
  - **AC9:** see SF-3 (now end to end).
  - **AC10:** a bundle needing a newer shell isn't applied, and the native updater offers the shell update.
  - **AC12:** a pending bundle applies on Reload, when the window is hidden, or at next launch, never while a hold is active (unsent compose or chat draft, OAuth in progress, native relaunch).
  - **AC13:** About shows the app version and the UI build; `min_build` compares the UI version.
- **Tests:** `bundle/verify.rs` tests; `use-bundle-updater.test.ts`; `about.test.ts` "shows shell and UI versions".
- **Start here:**
  - Rust commands `bundle_check`, `bundle_status`, `bundle_apply`, `bundle_set_hold`, `bundle_ack` beside `lib.rs:471-587`.
  - Download with the existing `reqwest` stack, unzip with `zip` (in the lockfile), path checks as in Macro's `outbound/fs.rs:44-59`.
  - TS: `apps/app/src/features/updater/use-updater.ts:48-99`, `update-on-launch.tsx:13-41`, `update-toast.tsx:25-37`, `features/settings/about.ts:9-15`, `lib/min-build.ts`.
  - Reload with `window.location.reload()` from Rust `eval` (Macro `plugin.rs:345-356`).
- **Decisions that apply:** the SF entry in `desktop-release.md`.
- **Traps:**
  - The reload must keep the WKWebView cookie store.
  - Lazy chunks are prefetched (`rsbuild.config.ts:212-217`), but keep the fallback.
  - `__TAURI_INTERNALS__` detection (`.claude/rules/app-shell.md:17`).
  - Toast copy follows `docs/DESIGN_RULES.md`; Maciej ratifies the copy.
- **Not in this block:** skipping native builds (SF-6).

### SF-6 · Native build only when the shell changes

- **Goal:** UI-only releases build no native app; the full OTA path is rehearsed on staging; the runbook is written.
- **Acceptance criteria:**
  - **AC14:** the bundle publishes only after the canary passes, and a release whose changes are UI-only with `NATIVE_API` unchanged builds no native desktop app.
- **Tests:** `scripts/ci/workflows.test.ts` "native build skipped for UI-only".
- **Start here:**
  - `release.yml:67-94` (the desktop path list; drop `apps/app`, `packages` and `assets` from it, and add `NATIVE_API` changes).
  - `docs/release.md` §5.
  - Rehearse on staging: publish a bundle, see it apply, revoke it, see it clear.
- **Decisions that apply:** `workflow.md` 2026-11-26 (release timing); the SF entry.
- **Traps:** the website `.dmg` must still carry a recent UI, so build it weekly or on any shell change (record the choice).
- **Not in this block:** the native GPUI app's updates (native-foundation row 12).

### SF-7 · Flags service and client

- **Goal:** the app knows each flag's value for the signed-in person, from PostHog definitions evaluated on our server, cached per device and off by default.
- **Acceptance criteria:**
  - **AC15:** a flag is off when no value was ever fetched for this person on this device; otherwise the last fetched value holds offline or on error.
  - **AC16:** evaluation sends no data about the person to PostHog, and posthog-js still loads only after analytics opt-in.
  - **AC17:** a PostHog change shows or hides the gated surface on web and desktop within 10 min (or on the next focus after 10 min).
  - **AC19:** `?flag=` overrides work in dev and staging, and production ignores them.
- **Tests:** `supabase/functions/feature-flags/evaluate.test.ts`, `index.test.ts`; `apps/app/src/lib/flags.test.ts`; `analytics.test.ts` stays green.
- **Start here:**
  - Function auth pattern: any self-authing function (for example `supabase/functions/push-send`), with its config entry like `config.toml:423-489`.
  - Client: `apps/app/src/lib/analytics.ts:413-418` (how `platform` and `environment` are derived), `lib/public-config.ts`, `hooks/use-entitlement.ts:24-44` (the typed union precedent), `lib/prefs-sync.ts` (the cache pattern), `.claude/rules/ui-react.md` (stable snapshots).
- **Decisions that apply:** `permissions.md:65` (opt-in analytics); `docs/posthog.md:14-15,27-32` (the properties); `workflow.md:5` (PostHog MCP; writes ask first).
- **Traps:**
  - Boundaries: `lib/flags.ts` must not import from `features/` (`scripts/check-boundaries.ts`).
  - Supabase only through `getRuntime()`.
  - Tests run on rstest.
  - `POSTHOG_FLAGS_KEY` is set by a person (`supabase secrets set` asks).
- **Not in this block:** the gate component and nav hiding (SF-8).

### SF-8 · Gating helpers and guardrails

- **Goal:** builders hide a module, route or component behind a flag in one line, and CI catches dead flags.
- **Acceptance criteria:**
  - **AC18:** a module hidden by a flag loses its tab, ⌘N and capture entry, and its route redirects.
  - **AC20:** a declared but unused key fails CI.
- **Tests:** `app-chrome-constants.test.ts` "flagged module hidden"; `scripts/ci/flags.test.ts`.
- **Start here:**
  - `apps/app/src/components/app/app-chrome-constants.ts:34-49` (`visibleModuleNavItems`, `hiddenReachableRoutes`).
  - `app-chrome.tsx:329-339`, `use-unknown-route-redirect.ts:17-28`, `capture-shell.tsx:87`.
  - New `<FlagGate flag="…">`.
  - `.claude/rules/flags.md` (paths `apps/app/src/**`): how to add a flag (key + `owner` + `removeBy`, create in PostHog via MCP; the write asks) and remove one.
- **Decisions that apply:** AGENTS.md rule 7 (a flag never adds a route on its own).
- **Traps:**
  - Keep the rule file short (`lint:rules` budget).
  - `scripts/ci/config-traps.test.ts` for rule-file shape.
- **Not in this block:** flags in the native GPUI app.

## Out of scope

- Auto-release (cutting tags without a person); it is a separate decision on rule 8.
- OTA for the native GPUI app (it has no web bundle; its updates are native-foundation row 12).
- Mobile.
- Multivariate flags, experiments and cohorts.
- A Supabase schema baseline.

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are filled and unambiguous.
- [x] **Every acceptance criterion has at least one test** with its plain-English note.
- [x] **Open questions is empty.** Technical unknowns are researched and recorded above. Product copy for the OTA toast reuses the existing toast and is flagged for Maciej's ratification in SF-5.
- [x] **Data model:** no new tables. One backup table in `supabase_migrations` (SF-1), KV keys in the update server, and R2 objects.
- [x] Module feature: n/a (no new module).
- [x] **Execution blocks** are decomposed, sequenced and context-sized: three independent tracks.
- [x] **Every block has a brief** of at most 3 KB that stands alone.
- [x] Design constraints: the only UI is the existing update toast, About's extra line and flag-hidden surfaces. Tokens and primitives only.
- [x] **Manual-test surfaces:**
  - A: cut a release with a migration on staging data and approve the environment.
  - B: on a staging desktop install, publish a bundle; see the toast, Reload, About; revoke; see it clear.
  - C: create a flag in PostHog for your user id, see the gated tab appear within 10 minutes, turn it off, see it go.

**Ready to execute.**

## Open questions

- [ ] (none)
