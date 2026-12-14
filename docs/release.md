# Release runbook

How a change gets from `develop` to prod. **`/release` is the only way to release** (since REL-3, 2026-10-19): it prepares the release, asks one question and does the rest; this file is what it runs and what to do by hand when something breaks. Why it works this way: [decisions/workflow.md](./decisions/workflow.md) (2026-10-19, 2026-10-17, 2026-10-14). Traps: [gotchas/supabase.md](./gotchas/supabase.md), [gotchas/build-ci.md](./gotchas/build-ci.md).

Every prod database or function write waits for a person: a session's is asked first (`guard-prod-db.sh`), and a release's waits for a founder to approve the `supabase-production` environment (§2). Every release tag and prod workflow run needs `/release`'s approval (`guard-release.sh`).

## 1. Releasing: `/release`

**Versions** (calendar versions since 2026-12-09, `specs/calver.md` (removed 2026-12-09; in git history); `scripts/release/version.mjs` converts each way). A release has three forms of one number: the tag `vYYYY.M.D.N` (`v2026.12.9.0`), the app version `YYYY.MMDD.N` (`2026.1209.0`: `VERSION`, `releases.json`, the updater, the changelog; January drops the zero, `2027.105.0`) and the build number `YYYYMMDDNNNN` (`202612090000`: macOS `CFBundleVersion` and Settings → About on desktop). The date is the day the release is prepared in Europe/Warsaw, and N is that day's next free revision in `releases.json`, from 0. A handed-off release keeps the date it was prepared on. Staging desktop stays `<VERSION>-rc.<run>` (web staging `<VERSION>-rc`); Windows ships NSIS only. 1.x tags (`v1.9.3` and before) are history: they still count as the previous release, and never ship again. `node scripts/release/version.mjs tag|version|build|today` prints each form.

Blocks land on the personal branch with a release note (`.changes/`, written by `/s3`), then sync to `develop` in batches. When `develop` has something worth shipping, either founder runs **`/release`** in Claude ([.claude/skills/release/SKILL.md](../.claude/skills/release/SKILL.md)):

1. **Preflight** (read-only): no other release PR open and no release running; the notes since the last release tag (`changes.ts status` and the leak check `lint:notes`); a release PR merged without its tag (it offers to tag it) and the next version (today in Warsaw, that day's next free revision); the risk label (**Higher** when the release touches migrations, RLS/policies, auth, billing, account deletion, `moduo-mcp`, the updater or signing; else **Normal**); whether desktop will build (§5).
2. **Database and functions:** `bun scripts/release/db-release.ts plan --base <web> --head origin/develop`, where `<web>` is the commit production web serves (the release run plans from it too). Anything listed means the release run will pause at its `supabase` job until Mike or Maciej approves the `supabase-production` environment, which then applies and deploys it (§2–3). `/release` lists it in the summary, says who must approve, and never applies anything itself.
3. **One question:** ship it yourself now, or hand it to the other founder (Mike `GrochowskiMichal` ↔ Maciej `En5hi`). Higher risk recommends the hand-off; nothing is forced.
4. **Either way** it opens the PR **Release YYYY.MMDD.N** (`release/vYYYY.M.D.N → develop`): `changes.ts prepare` bumps `VERSION`, adds the release to `release-notes/releases.json`, rewrites `CHANGELOG.md` and removes the consumed notes. The PR body is the release summary and the record of the release.
   - **Ship now:** it waits for the PR's checks (failing → it stops, no tag), merges with a merge commit, writes the one-time marker `.claude/release-approved/<version>` (gitignored, named by the app version), pushes the annotated tag `vYYYY.M.D.N` on the merge commit, watches `release.yml` (§4) and reports what's live (§6).
   - **Hand off:** the PR stays open, assigned to the other founder. `/release vYYYY.M.D.N` (from either of you) finishes it, under the version it was prepared with.
5. **Nothing user-facing** since the last tag: `/release` asks whether to ship a release whose one item is "Reliability improvements." or not ship.

**Risky releases ship small.** Anything Higher-risk ships on its own, not bundled into a large release, and a fix a real user is blocked by goes out the same day.

**By hand** (only if `/release` can't run): a person runs the same steps in a terminal; `guard-release.sh` only sees Claude's commands, so nothing blocks a person. An agent never writes the marker itself: only `/release` does, after the person answers "Ship now" (or "Ship Release <version> now?" on a resume). The marker works once, for 60 minutes.

## 2. Database migrations

**A release applies them** (since SF-2, 2026-11-30). When the diff since the commit production web serves (`app.moduo.app/config.json`, else the previous release tag) adds a migration or changes a function, `release.yml`'s `supabase` job runs after `resolve` and before `web`, `mcp` and `desktop`. It runs in the GitHub environment **`supabase-production`**, so the run pauses until Mike or Maciej approves it (Actions → the release run → **Review deployments**). That approval is the person's OK for the prod write (rule 11): read the job's plan in the run summary first. A release with neither skips the job without asking, and the rest of the release goes on.

**A client that needs a new RPC waits for its migration's release.** Staging web (every `develop` push) and `env:cloud` dev run on the prod database, which only a release writes. So a client change that calls a new function with no fallback (DP-3's `sync_pull`) breaks staging from the moment it reaches `develop` until the migration is applied. Land the migration (with its SQL tests) on its own, release it, then land the client.

What the job does (`scripts/release/db-release.ts apply`, every step against prod with `--remote=<ref>`):

1. **Check:** reads `supabase_migrations.schema_migrations` read-only and compares it with `supabase/migrations/` (`checkDrift`, from SF-1's `migration-history.ts`). A version prod has and the repo doesn't fails the job, naming it. Every repo file prod lacks is **pending**, whether or not this release added it.
2. **Dry run** from a scratch copy of `supabase/` (the repo's migrations and `templates/`, and `config.toml` with `[db.migrations] enabled = true` in the copy only): `db push --include-all --skip-vault --dry-run` must list exactly the pending files, in version order. Anything else fails the job, naming each file.
3. **Re-check:** reads the history again; any change since step 1 (someone applied something meanwhile) fails the job, naming the versions.
4. **Push:** `db push --remote=<ref> --include-all --skip-vault --yes` from the scratch copy. Nothing is pushed when nothing is pending.
5. **Verify:** every pending version is now in the history under its file's name, and nothing else changed.
6. **Functions** (§3).

Steps 1–3 fail before anything is written. A failure after the push (verify, a function) leaves what was applied in place: read the job log, fix forward with a new release, or finish by hand below. `web`, `mcp` and `desktop` run only when the job succeeded or was skipped; a rejected approval stops the release there.

**One-time setup (a person, in GitHub settings), in this order:** create the environment `supabase-production` with deployment tags `v*` only and required reviewers Mike and Maciej, *then* add its secrets `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_URL`. A release that names a missing environment makes GitHub create it with no rules, so the job's first step refuses unless the environment requires a reviewer and has a custom deployment policy. Make the token a scoped one, for the prod project only, with what CLI 3.4.0 lists for these commands: `database_read`, `database_write`, `edge_functions_read`, `edge_functions_write`, `projects_read`, `database_pooling_config_read` (a personal access token reaches every project on the account). `SUPABASE_DB_URL` is the project's **session pooler** URL (Dashboard → Connect → Session pooler, port 5432, `postgres.<ref>` as the user, with the database password): the push needs it because the direct connection is IPv6 only and GitHub's runners are IPv4 only (v1.9.0 failed on that). The script refuses a direct or transaction-mode (6543) URL and never logs the password. Reads and function deploys still go through the token's API. Without either secret the job fails before writing.

**Writing a migration** (still yours, before it lands):

- Test on the local stack (apply it on top with `psql … -1 -f <file>`, rule 13).
- **Check prod's real function bodies first.** A migration that `CREATE OR REPLACE`s a function must start from prod's `pg_get_functiondef`, not from this branch's newest file, or it silently drops another branch's change. Restate grants by name.
- Stamp the file newer than every file on `develop`: the push applies pending files in version order.

**By hand** (a hotfix that can't wait for a release, or finishing a failed job): prod's history matches the repo since SF-1, so the scratch folder is the repo's `supabase/` copied with `[db.migrations] enabled = true` in its `config.toml` (`supabase/templates/` too: the auth email templates are config paths, and without the flag the push silently says "up to date"). Check first with `bun scripts/release/migration-history.ts check --prod <rows.json>`, then `supabase db push --remote --include-all --skip-vault --dry-run` from it (only your files), then the same without `--dry-run`. Always `--skip-vault`: without it the CLI writes `config.toml`'s Vault secrets to prod. Never MCP `apply_migration`: it stamps the apply time, not the file version. A session is asked first (`guard-prod-db.sh`), and the default answer is No.

**`--remote` is what makes it prod.** Supabase CLI 3 sends `db push`, `db query`, `db dump` and `migration list` to this Mac's local stack unless the command says `--remote` (the linked project) or `--remote=<ref>`. A run with no terminal, such as an agent's, fails unless it passes `--yes`: add it only after the person has confirmed (rule 11).

**After a hand-applied migration, verify:** `schema_migrations` has the new versions under the files' names; catalog checks for what the migration adds (`pg_proc` signatures and argument counts, `pg_constraint`, `pg_policies`, grants via `has_function_privilege`); and the release's own read-only checks of the data it converts.

## 3. Edge Functions

The release's `supabase` job deploys them after the migrations (§2): every function whose files changed since the commit production web serves (the same base as §2), every function that imports `_shared/` when `_shared/` changed, and all of them when `supabase/functions/deno.json` or `deno.lock` changed (test files don't count). A deleted function is not deployed, and stays live on prod until someone deletes it there. **`moduo-mcp` goes first**, and `mcp.moduo.app`'s Worker (the `mcp` job) deploys only after the whole job succeeded: that job refuses while the function still names only its Supabase URL in discovery. The first failing deploy stops the job, naming the function.

Each deploy is `supabase functions deploy <name> --remote=<ref> --use-api --yes` plus the flags its `[functions.<name>]` block in `supabase/config.toml` pins (`verify_jwt = false` → `--no-verify-jwt`, the import map). A function without a block there fails the job: add one (every function does its own auth, so `verify_jwt = false`, and `import_map = "./functions/deno.json"`, which the hosted bundler needs for `zod`).

The job deploys functions after migrations. A function a migration needs first (one it queues work for) ships in its own earlier release, or by hand before the approval.

**By hand** (a hotfix): `supabase functions deploy <name> --use-api` from the repo root, from a commit already on `develop`; `config.toml` supplies the flags. A release deploys from `develop`, so a function deployed from anything newer (a personal branch, a `maciej` + `mike` merge) is rolled back by the next release that touches it or `_shared/`.

## 4. Web

Web and landing run on Cloudflare Workers (since PLAT-8, 2026-10-17); moduo.app's DNS is a Cloudflare zone.

| Host | Worker | Deployed by |
| --- | --- | --- |
| app.staging.moduo.app | `moduo-app-staging` | `app-staging.yml`, after `checks` passes on a develop push |
| staging.moduo.app | `moduo-landing-staging` | `landing-deploy.yml`, same trigger |
| app.moduo.app | `moduo-app-production` | `release.yml`, on a `vYYYY.M.D.N` tag (re-run: `deploy-prod.yml`) |
| moduo.app | `moduo-landing-production` | `release.yml`, same (re-run: `deploy-prod.yml`) |
| www.moduo.app | none: a zone Redirect Rule, 308 to https://moduo.app | n/a |
| updates.moduo.app | `moduo-update-server` | `update-server.yml` |
| mcp.moduo.app | `moduo-mcp-proxy` (forwards to the `moduo-mcp` Edge Function) | `release.yml`'s `mcp` job, on a `vYYYY.M.D.N` tag (re-run: `deploy-prod.yml` target `mcp`) |

Every PR that touches the app or the landing also gets a preview URL comment on workers.dev (`app-preview.yml`, `landing-preview.yml`). Custom domains are declared in each `wrangler.jsonc` (`routes` with `custom_domain`), so a deploy keeps them.

**To ship: a release tag** (since REL-2, 2026-10-19). A release is one commit on `develop` whose `VERSION` and `release-notes/releases.json` already name the new version (the release PR). Pushing its tag `vYYYY.M.D.N` starts **release** (`release.yml`), which ships that commit everywhere:

1. `resolve` refuses the tag unless its commit is on `develop`, `checks` passed on a push of it (it waits up to 40 minutes for a run still going) or, when the merge changed nothing (its tree is the release PR head's), on that PR's head, the tag is a calendar tag `vYYYY.M.D.N`, `VERSION` equals the app version it converts to (`v2026.12.9.0` → `2026.1209.0`) and `releases.json` has that version. A 1.x tag is refused. Every failing reason is listed in the run summary.
2. `supabase` applies the pending migrations and deploys the changed functions, after a founder approves the `supabase-production` environment (§2–3). Skipped, with no approval asked, when the release changes neither; `web`, `mcp` and `desktop` wait for it either way.
3. `web` rebuilds the commit with the production version (`VERSION`, no `-rc`), ships the app as a **canary** and then the landing (`_deploy-web.yml`), keeps the previous 3 builds' files and smoke-tests both hosts. A canary that rolls back fails `web`, so the landing, desktop and the notes don't ship.
4. `desktop` builds the production desktop app from the tag's commit (§5) alongside `web` and publishes it only after both `web` jobs succeeded (a Mac that never starts is cancelled only once web is done), but only when `apps/app`, `apps/desktop`, `packages`, `supabase/functions/_shared`, `assets`, `bun.lock`, `package.json`, `tsconfig.base.json` or `.bun-version` changed since the tag of the version production desktop runs now (`updates.moduo.app/desktop/production/latest.json`). Otherwise the summary says "Desktop: skipped" and why. With no tag for that version (the first tag release), it always builds.
5. `notes` creates the GitHub release `vYYYY.M.D.N` (titled with the app version) in **this repo**, on the tag that shipped, with that version's notes from `releases.json` (the job's own token; no extra secret).

`/release` (§1) makes the release PR, merges it and pushes the tag. Releases run one at a time (`release-production`); GitHub keeps only one waiting, so a third tag cancels the waiting one, and `/release` refuses to start while a release runs.

**Re-runs:** a failed job → **Re-run failed jobs** on the release run. To redeploy web from a tag (after a rollback, or one target alone), run **deploy-prod** (owner only) with `tag` and `target`; it runs the same check and the same deploy, but not the `supabase` job. Never run it for a tag whose `supabase` job didn't succeed or skip: web would run ahead of prod's database, and the next release plans from the commit web then serves, so that tag's functions would never be deployed. From Claude, `gh workflow run` of deploy-prod or Desktop Release (production) is blocked unless `/release` approved that version; a person can run them from the Actions tab or a terminal. There are no mirror branches (REL-6 retired `prod-app`, `staging-app`, `prod-landing`, `staging-landing` and `main`): what's live is the newest release tag that `release.yml` finished.

**1.x tags can't be redeployed.** Once the calendar-version check (VER-2) is on `develop`, `check-tag.sh` refuses every 1.x tag, so neither deploy-prod nor Desktop Release (production) can re-run a 1.x release (`v1.9.3` and before), for a rollback or anything else. Until the first date-tagged release ships, there is no tag those two can redeploy: fix forward with a new release. The first `vYYYY.M.D.N` release closes the gap.

**The canary** (HV-28, `scripts/release/canary.ts`). The app Worker is not deployed in one go: the job uploads the build as a version (`wrangler versions upload`), then

1. **0%:** once a request with the `Cloudflare-Workers-Version-Overrides` header is answered by the new version (a fresh deployment can take a few seconds to honour it; the canary waits up to a minute), the full hosting smoke test runs against the new version alone, through that header. No visitor sees it. A failure ends here.
2. **10% for the soak** (repo variable `CANARY_SOAK_MINUTES`: 3 in lean mode, set it to 15 before the first external alpha): every 30 s a probe round (the shell, a deep link, `/config.json` naming the build) hits the new version; every minute the Workers analytics compare its error rate with the old version's. A **spike** is two failed probe rounds in a row, or an error rate over max(2%, 2× the old version's) on at least 20 requests.
3. **100%**, or on a spike the old version back at 100% (rollback by version id) and a red job. The run summary shows each stage, the soak's numbers and any rollback reason.

It refuses to start while the Worker is split (a previous rollout half-done), and it never touches a deployment someone else made meanwhile. A cancelled job puts the old version back (the "Undo an unfinished canary" step). The soak adds its length to the release.

**Version affinity (one-time zone setup, required for the 10% stage).** During a split, a page from one build must not fetch its hashed chunks from the other, which doesn't have them. Cloudflare keeps a visitor on one version when the request carries `Cloudflare-Workers-Version-Key`. Set it once on the moduo.app zone: Rules → Transform Rules → **Modify Request Header** → name "Workers version affinity", expression `(http.host in {"app.moduo.app" "app.staging.moduo.app" "moduo.app"})`, **Set dynamic** `Cloudflare-Workers-Version-Key` = `ip.src`. (moduo.app is in the list because the landing forwards `/book` and `/static` to the app Worker.) The canary checks for affinity after moving to 10% (40 requests from one client must all name one build). A failed request during that check doesn't count as "no affinity"; only two different builds do. **Without it, it promotes straight to 100% with a warning** (an annotation on the run and a line in the summary), which is a plain deploy with a 0% smoke in front: the release still ships, without the soak.

**Analytics:** the error rate leaves out the canary's own probe requests. The error-rate half needs `CLOUDFLARE_API_TOKEN` to carry *Account Analytics: Read*. Without it the summary says "Workers analytics unavailable" and the probes decide alone.

**Rehearsal:** `canary-rehearsal.yml` proves the rollback on staging: it uploads the commit to `moduo-app-staging` with `CANARY_FORCE_ERROR_AFTER` set three minutes ahead (the edge Worker throws after that time, on staging only), runs the same canary with a short soak, and passes only when the canary rolled the version back. It runs when the canary or the edge Worker changes on `develop`, and from the Actions tab (it isn't a prod workflow, so `guard-release.sh` leaves it alone). Its version stays in staging's version list with the forced error armed: never roll back to a version whose message says "canary rehearsal".

**Not versioned:** `versions upload` doesn't push a Worker's non-versioned settings (`observability`, `logpush`, `tail_consumers` in `apps/app/wrangler.jsonc`); `wrangler deploy` did. A change to those reaches production only through a one-off `npx wrangler@4.147.0 deploy --env production` by a person, or the dashboard.

**Roll back (under a minute):** Cloudflare dashboard → Workers & Pages → `moduo-app-production` (or `moduo-landing-production`) → Deployments → the previous version → Rollback. From a terminal: `npx wrangler rollback --env production` in `apps/app` (or `apps/landing-legacy`). A rollback keeps the custom domain; run deploy-prod with the release's tag to move forward again (it runs the canary again, on a fresh upload). **A Worker left split** (a canary job killed so hard its cleanup didn't run): Deployments shows two versions; roll back to the old one as above, or `npx wrangler@4.147.0 versions deploy <old-version-id>@100 --env production -y` in `apps/app`.

**www and the wildcard:** the www Redirect Rule (`http.host eq "www.moduo.app"` → `https://moduo.app${http.request.uri.path}`, 308, query kept) only runs on proxied traffic, so `www` has a proxied placeholder record (AAAA `100::`). There is no `*` record: Vercel's wildcard is deleted at cutover, so an unnamed subdomain doesn't resolve rather than pointing at a provider we left. Cutover order (each step keeps every host up): deploy-prod (app.moduo.app and moduo.app get their own records) → the Redirect Rule, then the www placeholder → delete the wildcard → remove Vercel.

**DNS** is edited in the Cloudflare dashboard. Mail records (Hostinger MX, SPF, the `hostingermail-*` DKIM CNAMEs, Resend's `send.*` and `resend._domainkey`, DMARC) must stay DNS-only (grey cloud): a proxied record answers with Cloudflare addresses. `scripts/dns-diff.ts` was the pre-cutover gate (Vercel vs Cloudflare); it needs a Vercel token, so it can't run once the Vercel account is gone.

## 5. Desktop

The desktop app has two layers: the native shell and the UI. The shell is built, signed and installed through the updater with a restart. The UI is a signed OTA bundle (SF-3 to SF-5, `specs/ship-fast.md`) the running app downloads and swaps in, with no reinstall.

**A UI change (OTA bundle).**
- Every release, once `web` (the canary) succeeds, runs job `bundle` (`_publish-bundle.yml`). It builds the desktop-target UI, signs it with `MODUO_OTA_KEY_PRODUCTION` (`desktop-signing`), checks it against the public key in `apps/desktop/src-tauri/src/bundle/keys.rs`, and publishes it to R2 under `desktop/production/bundles/<build>/`. The pointer `bundle.json` is written last and only moves forward.
- Staging does the same after each staging deploy (`app-staging.yml`).
- `<build>` is the commit's time. A native build of the same commit carries the same number, so it isn't offered its own bundle.
- Installed apps check 8 s after launch and hourly. They download and verify the bundle, then apply it on Reload (the toast), when the window is hidden, or at the next launch. They never apply while a compose, chat draft, OAuth sign-in or native update is in progress.
- A bundle whose UI doesn't start (no ack in 30 s, or two launches) reverts on that install and is never used there again.

**Pulling a bad bundle.**
- Run `desktop-rollout.yml` with kind `bundle`, the channel and `revoke: <build>`. Leave `paused` off, because a paused channel never tells installs to clear.
- The server stops offering that build. Installs running it go back to the previous good bundle, or the UI built into the app, at their next check.
- Kind `bundle` also sets the bundle rollout share and pause, separate from the native ones.
- The current bundle: `curl -s https://updates.moduo.app/desktop/production/bundle/darwin/aarch64?build=0\&native_api=99` answers the published build while the channel isn't paused and its rollout is 100% (with no install id, a partial rollout may answer 204; staging: `/desktop/staging/`).

**When the native app builds.**
- The release builds it (`scripts/release/desktop-needed.ts`, SF-6) only when one of these holds:
  - a shell file changed since the tag production desktop runs (`SHELL_PATHS`: `apps/desktop`, `supabase/functions/_shared`, the lockfile and toolchain files, `_desktop-release.yml` and the CI scripts it runs from the tag; not `apps/app`, `packages` or `assets`);
  - `NATIVE_API` differs from that tag's;
  - that tag is a week old, so the website `.dmg` a new install starts from carries a recent UI.
- A UI-only release builds no native app.
- Bump `NATIVE_API` (`apps/desktop/src-tauri/src/native_api.rs`, then `bun scripts/ci/native-api.ts --write`) whenever the commands, capabilities or plugins change; CI fails otherwise. A bundle needing a higher level than an install's shell isn't applied there, and the server answers `native_update_required`.

**Signing keys.**
- `bun scripts/release/ota-keygen.ts --out ~/.moduo-ota-keys` writes a new key pair per channel outside the repo. It prints only the public halves and the `gh secret set` commands.
- A shell trusts one key per channel. A rotation ships a native build with the new public key in `keys.rs`, then swaps the secret in `desktop-signing`. Installs that haven't taken that native update get no bundles until they do.

- **The build** (`_desktop-release.yml`, channel production, from the tag): the signed Mac universal `.dmg` (the website download), per-arch Mac updater bundles (`darwin-aarch64`, `darwin-x86_64`; REL-5) and the Windows NSIS installer, published with `latest.json` for the in-app updater through the update server (R2 `moduo-releases`). The manifest's notes are that version's entry in `releases.json`, as Markdown (`changes.ts notes`); the update toast shows its two highlights. Staging's manifest carries the pending `.changes` notes as "Coming next".
- **Desktop Release (production)** (`desktop-release-prod.yml`, manual, owner only) builds a tag again: a release whose desktop job failed, or one that skipped desktop. It takes `tag` and runs the same check as the release.
- **Download links:** Settings → About's "Download for Mac/Windows" open `updates.moduo.app/download/desktop/<channel>/latest/Moduo_universal.dmg` (or `Moduo_x64-setup.exe`), which redirects to that file in the version `latest.json` names (or, when that version has no Windows installer, the newest earlier one that does). The rollout share and the kill switch don't apply to downloads. **To stop handing out a bad build**, point the channel back at the previous version's sealed manifest: `npx wrangler@4.147.0 r2 object get moduo-releases/desktop/production/<previous>/latest.json --remote --file prev.json`, then `npx wrangler@4.147.0 r2 object put moduo-releases/desktop/production/latest.json --remote --file prev.json --content-type application/json --cache-control no-store`. Staging is the same with `desktop/staging/`. That also stops the updater offering the bad version; the next release moves the pointer forward again.
- **Notarization:** `build-mac` waits up to 20 minutes for Apple and staples. `notarize-mac` runs only when Apple was slower; "skipped" is normal when `build-mac`'s log says the staple worked (the 2026-10-16 run). A skipped `notarize-mac` with no staple in `build-mac` is a problem.
- **Not the source of truth:** this repo's old `prod-latest` release (last published 2026-10-05) is stale; don't judge what's live from it. Release notes are GitHub releases here, one per tag, from the first release after 2026-12-07; earlier ones (v1.9.3 and before) stay in the archived `moduo-releases` repo.
- **Bump `VERSION` first.** Production ships the `VERSION` file as is (staging adds `-rc.<run>`), and the updater only installs a higher version, so a production run on an unchanged `VERSION` fails in its `version` job before any build starts. The release PR bumps it. After a run has published, use **Re-run failed jobs**, not "Re-run all jobs": a full re-run asks for the same version again and the check refuses it.

**Moduo Native (the GPUI app, `specs/native-distribution.md`).** The same Worker serves it under its own paths, apart from the Tauri app. R2 holds `native/<channel>/builds/<build>/` (`manifest-<arch>.json` and `.sig`, `Moduo-Native_<arch>.zip`, `Moduo-Native.dmg`; written once), then the pointer `native/<channel>/latest.json` `{"build": N}`, written last. Installs check `/native/<channel>/darwin/<arch>?build=&install=` and get 204 or an `update` offer with the signed manifest text. Files download from `/download/native/<channel>/builds/<build>/<file>`, and the website's `/download/native/<channel>/latest/Moduo-Native.dmg` redirects to the current build's .dmg (no rollout or kill switch, as for the Tauri downloads). `desktop-rollout.yml` with kind `app` sets its share and pause (KV `native:<channel>`); `native-health.yml` (ND-9) pauses it unattended every 30 minutes when the newest build's crash-free rate drops under 97% (environment `native-health`, develop only, no reviewers, secret `NATIVE_HEALTH_KV_TOKEN`: Workers KV Storage: Edit only; it never resumes), and `revoke: <build>` adds a build to `native-revoked:<channel>`, which the server never offers again. Any error or malformed value answers 204. To stop handing out a bad .dmg, point `latest.json` back at the previous build.

**Moduo Native builds (ND-5).** `native-release.yml` runs `_native-release.yml` on every push to `mike` or `develop` that touches `apps/native/**` (or by hand) and publishes to staging. The build number is the commit's time, so a re-run of a commit never publishes it under a new number, and the `version` job skips the build when the channel already has that build or a newer one. `build-native` (desktop-signing, the Mac `_pick-mac-runner.yml` picks) bundles each arch and the universal app with `bun run native:bundle`, zips each arch with `ditto -c -k --keepParent`, makes and signs the `.dmg`, signs `manifest-<arch>.json` with `MODUO_NATIVE_KEY_STAGING` in one step, and notarizes all three (`notarize-native` keeps waiting when Apple is slow). `publish` (cloudflare-deploy) verifies the manifests against `apps/native/crates/updater/src/keys.rs`, uploads with `scripts/release/native-publish.ts publish` (files first, the pointer last and only forward; a build's files are rewritten only while no pointer has named them), then `native-publish.ts check` asks the live server for the offer, every file and the `latest` redirect (a 204 fails unless KV `native:<channel>` says paused or partly rolled out). While a Tauri build may want the Mac, the native build takes GitHub's (`avoid_workflows`). `symbols` uploads the .dSYMs with `posthog-cli dsym upload` once the `HOG_PERSONAL_API_KEY` secret and the `HOG_PROJECT_ID` and `HOG_HOST` variables exist; the repo variables `PUBLIC_POSTHOG_KEY` / `PUBLIC_POSTHOG_HOST` turn on the build's crash and launch reports.

## 6. Verify what's live

- **Web:** `curl -s https://app.moduo.app/config.json | jq -r .build` is the short commit production serves (staging: app.staging.moduo.app). After a Cloudflare rollback it is older than the newest tag.
- **Database:** `select version, name from supabase_migrations.schema_migrations order by version desc limit 20;`
- **Functions:** `supabase functions list` (version and updated time per function); call one new tool through the connector.
- **Desktop:** `curl -s https://updates.moduo.app/desktop/production/latest.json | jq '.version,.notes'` (staging: `/desktop/staging/`). The notes are the release's Markdown notes from `releases.json` (since REL-2; 1.1.0's note still names a commit, `37bb493`, while it was built from `0670dbe`); the build is in About. The archived `moduo-releases` repo's `prod-latest` manifest is frozen at the bridge release (1.1.0), so it doesn't show what's live.

## 7. Updater trust: who writes the manifests, signing keys and the GitHub bridge

An installed desktop app takes an update when the manifest it fetches offers a higher version whose bundle carries a valid minisign signature for the one public key built into it (`plugins.updater.pubkey`). The manifest's `version`, `url` and `notes` are not signed. So whoever can write a manifest an install reads, and holds a bundle signed with that key, decides what the install runs. MOD-552 (2026-10-24) narrows both.

**Who can write the manifests.**

| Manifest | Read by | Written with | Who can reach it |
| --- | --- | --- | --- |
| R2 `desktop/<channel>/latest.json` (updates.moduo.app) | every build since PLAT-6 (first) | `CLOUDFLARE_API_TOKEN` | environment `cloudflare-deploy` (develop, mike, `v*`) |
| GitHub `moduo-releases/prod-latest/latest.json` | production builds before 1.1.0 (only endpoint); 1.1.0 up to MOD-552 (third endpoint) | nothing: the repo is archived (read-only) | nobody |
| GitHub `moduo-releases/staging-latest/latest.json` | staging builds before rc.43; rc.43 up to MOD-552 | nothing: the repo is archived (read-only) | nobody |

- **The tag is the gate.** `desktop-signing` and `cloudflare-deploy` trust any `v*` tag, and a tag push runs the tagged commit's own workflow file. A tag ruleset on `v*` (create and update limited to the founders, no deletion, no force-update) keeps that to `/release`.

**Signing keys: one per channel.** Today staging and production share one minisign keypair (public key id `A61FF79D41AB1E26`, `TAURI_SIGNING_PRIVATE_KEY` in `desktop-signing`), so every staging rc is a validly signed update for production installs, and a rewritten manifest could hand one to them. The change:

1. **Production keeps the current keypair.** Every production install trusts it, and Tauri v2 builds trust exactly one key, so rotating production needs a transition release signed with the old key that carries the new public key, and any install that skips that release is stranded (the update server offers only the newest version). Rotate production only if its private key leaks.
2. **Staging gets a new keypair** (`bunx tauri signer generate -w ~/.tauri/moduo-staging.key`, with a password). Staging builds then embed the staging public key in their CI Tauri config and sign with the staging private key; production builds keep the checked-in key. A staging rc then fails signature checks on a production install whatever manifest offers it.
3. **The workflow change** (a follow-up once the keys exist): `_desktop-release.yml` writes `plugins.updater.pubkey` from the repo variable `TAURI_UPDATER_PUBKEY_STAGING` into the staging CI config, and staging's build steps read `TAURI_SIGNING_PRIVATE_KEY_STAGING` (+ `_PASSWORD`), failing if either is missing. To keep the production private key away from branch builds too, move it into a `v*`-only environment (`desktop-signing-production`, holding copies of the Apple secrets) and pick the build jobs' environment by channel.
4. **Staging installs reinstall once.** The first staging build signed with the new key fails the old staging installs' check; download the staging `.dmg` (Settings → About on app.staging.moduo.app) and install it over the old one. Only the founders run staging.

**The GitHub bridge (retired 2026-12-07).** Installs older than PLAT-6 (production before 1.1.0, staging before rc.43) know only GitHub. Each channel's last GitHub manifest (`"bridge": true`: prod 1.1.0, staging 1.1.0-rc.43) offers them one update, to a build that checks the update server. Nothing writes to `GrochowskiMichal/moduo-releases` any more: release builds list only the update server (the GitHub URL left in the checked-in `tauri.conf.json` is a local-build default that CI replaces; removing it would force a `NATIVE_API` bump), the workflows publish only to R2, release notes are GitHub releases in this repo, and the repo is archived, so its files stay downloadable and can't change.

- **Never delete the two `latest.json` files or the repo.** Old installs still fetch them (download counts on 2026-12-07: prod 29, staging 83): `gh api repos/GrochowskiMichal/moduo-releases/releases/tags/prod-latest --jq '.assets[] | select(.name == "latest.json") | .download_count'`.
- **Re-issuing a bridge** (a broken bridge build) means unarchiving the repo and uploading a new `latest.json` by hand, signed bundle included. Ask both founders first: it is the one write that bypasses the kill switch.
- Left over after the retirement, in repo settings: the `RELEASES_REPO_TOKEN` secrets and the `releases-production` and `releases-staging` environments are unused and can be deleted; revoke the PAT itself on GitHub. After that, *Re-run failed jobs* on a release from a tag cut before the retirement fails in `notes` (its old workflow names `releases-production`, which a re-run silently recreates with no rules): re-run `notes` only from a later tag. This repo's old `prod-latest` and `staging-latest` releases can go in the same cleanup.
