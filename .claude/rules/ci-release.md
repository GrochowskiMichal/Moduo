---
paths: [".github/**", "infra/**", "scripts/release/**"]
incident: "oven-sh/setup-bun ran unpinned next to the signing keys (2026-10-23, CodeQL triage), and RELEASES_REPO_TOKEN was readable from any branch (2026-10-24, MOD-552)"
expires: 2027-01-31
---

# CI, release and infra workflows

Workflow invariants that bit once are tested in `scripts/ci/config-traps.test.ts`; Cloudflare traps are in `.claude/rules/cloudflare.md`. Locked calls: [docs/decisions/desktop-release.md](../../docs/decisions/desktop-release.md).

- **Both desktop release channels share `_desktop-release.yml`.** Fix a problem there once instead of in `desktop-release.yml` or `desktop-release-prod.yml`.
- **Mac builds send three notarizations at once** (`.dmg` plus a zip per arch, REL-5). A slow run is usually Apple's queue; use *Re-run failed jobs*, which never resubmits.
- **A tag push runs the workflow file from the tagged commit,** not from `develop`: `release.yml` and `scripts/release/check-tag.sh` must already be on that commit.
- **GitHub keeps one waiting run per concurrency group,** even with `cancel-in-progress: false`: a manual re-run started while a release job waits in the same group cancels that job.
- **`checks.yml` covers `bun run verify`** plus the gitleaks secret scan: add any new check to both. Tests run through Turborepo (`turbo run test test:scripts -- --shard N/3`), so every suite takes the same shard. A docs-only diff skips lint and tests (the `scan` job decides), but release notes (`.changes/`, `release-notes/`, `CHANGELOG.md`) never count as docs-only. **Oracles (HV-4):** `db-test`, `rust-check`, `native-check` and `e2e-smoke` run only when `oracle-paths` finds their files in the diff; `static-checks` needs each to pass or be skipped. `db-test` restores prod's schema snapshot that `db-snapshot.yml` caches nightly from develop, encrypted with the repo secret `DB_SNAPSHOT_KEY`; `SUPABASE_ACCESS_TOKEN` lives in the `supabase-snapshot` environment (develop only).
- **`ai-review.yml` is advisory and must stay so** (HV-6): never in `static-checks` or a ruleset's required checks. `CLAUDE_CODE_OAUTH_TOKEN` lives only in the `ai-review` environment (no branch policy: any branch's workflow can read it). Setup: `claude setup-token` (Max account), then `gh secret set CLAUDE_CODE_OAUTH_TOKEN --env ai-review`. **Catching tests (HV-27)** run there on Tier 2 PRs: Claude only proposes tests, and a job with no secrets runs them (`scripts/ci/catching-tests.ts`). `scripts/ci/ai-review.test.ts` guards the permissions. The model is pinned to `claude-sonnet-5`; a new action pin can change the effort table, so re-check. Keep the develop ruleset's "require conversation resolution" off, or open AI threads would block merges.
- **The Turborepo remote cache decides what runs, not `--affected`** (which misses the app's alias inputs). A task whose declared inputs didn't change is restored from the cache. If a task reads a file outside its package, declare it in that package's `turbo.json` `inputs` (`$TURBO_ROOT$/…`), or the cache will replay a stale result.
- **The desktop app is in `apps/desktop`.** `_desktop-release.yml` locates it (`DESKTOP_DIR`); the root fallback is for pre-move commits.
- Workflow changes are Tier 2 risk (see `/s3`). Watch a release run with `/loop`, not by polling.

## Release reality

How a release is applied: [docs/release.md](../../docs/release.md).

- Desktop builds publish only to R2 through the update server. Release notes are GitHub releases `<tag>` in this repo (`release.yml` job `notes`); `GrochowskiMichal/moduo-releases` is archived: nothing writes there.
- **One version, from `VERSION`** (`scripts/release/version.mjs`), `YYYY.MMDD.N` (docs/release.md §1): **bump `VERSION` before every production desktop release**, or the `version` job fails up front.
- Staging deploys (`app-staging.yml`, `landing-deploy.yml`) run only after `checks` passed on a develop push (`workflow_run`). Production is `release.yml`, on a pushed `vYYYY.M.D.N` tag whose commit is on develop, passed `checks` and has that `VERSION` (`scripts/release/check-tag.sh`); `deploy-prod.yml` and `desktop-release-prod.yml` re-run one half from a tag (owner-only, same check). The web deploy lives once in `_deploy-web.yml`; its app half is a canary (`scripts/release/canary.ts`): never put a plain `wrangler deploy` back there. Runbook: `docs/release.md` §4. Prod is tags only, no mirror branches (REL-6); `scripts/release/branch-audit.ts` lists the remote branches for a cleanup.
- Third-party actions outside `actions/*` are pinned to commit SHAs, with the tag in a comment (`oven-sh/setup-bun@<sha> # v2.2.0`): they run next to the signing keys and deploy tokens, and a moved tag would run new code there. Bun itself is pinned by `.bun-version`.
- After a prod run, confirm the Mac notarize steps actually ran (not skipped) before calling the build shippable.

## Desktop update server (PLAT-6)

- Installed apps ask `infra/update-server` at https://updates.moduo.app first (the repo variable `UPDATE_SERVER_URL`), the same Worker on workers.dev second (older builds list GitHub third). Builds from rc.43 up to PLAT-8 know only the workers.dev address, so `workers_dev` stays on. Releases go to R2 `moduo-releases` under `desktop/<channel>/<version>/` (never overwritten), and the channel pointer is written last. Deploy: `update-server.yml`.
- **The GitHub `latest.json` is frozen at each channel's bridge release** (`"bridge": true`) in the archived `moduo-releases` repo. Never delete it or the repo: pre-PLAT-6 installs read only GitHub. Never add a GitHub endpoint or a GitHub publish step back: a moving GitHub manifest would bypass the kill switch. Signing keys per channel and the bridge: [docs/release.md](../../docs/release.md) §7.
- Rollout and kill switch: `desktop-rollout.yml` (channel, kind native|bundle, rollout 0–100, paused); no downgrades. Bad OTA bundle: `revoke`, unpaused.

## MCP connector address

- `https://mcp.moduo.app` is the Worker `infra/mcp-proxy` (`moduo-mcp-proxy`), forwarding to the `moduo-mcp` Edge Function. It deploys with every release tag (`release.yml` job `mcp` → `_deploy-mcp-proxy.yml`; re-run: `deploy-prod.yml` target `mcp`), never from a branch push. It needs the `supabase` job, which deploys the function serving the public address first. Prod config is `env.production` (`wrangler deploy --env production`). Decision: [docs/decisions/mcp.md](../../docs/decisions/mcp.md) (2026-10-23).

## Mac build runner (PLAT-7)

- The signing jobs run in the `desktop-signing` environment (develop, mike, `v*` only), so a build started from a task branch stops there. Test `_desktop-release.yml` changes by landing them on `mike` and starting the staging build from `mike`.

- The Mac runner has only what `infra/mac-runner/setup.sh` installs (no Homebrew, jq or system Node). A new tool in the Mac build needs an install there or a setup step guarded by `runner.environment == 'self-hosted'`.
- `build-mac` runs on Mike's Mac (`moduo-mac`, set up by `infra/mac-runner/setup.sh`) when `pick-runner` finds it online and idle, otherwise on `macos-latest`. Steps that differ use `runner.environment == 'self-hosted'`; keep the GitHub-hosted path working on its own.
- Only pushes to `develop`/`mike`, `v*` tags and the owner's manual runs may use it; the Mac's job-started hook refuses anything else. Never point a `pull_request` job at it. Any re-run builds on GitHub.

## Turborepo remote cache

The Worker is `infra/turbo-cache` (`moduo-turbo-cache` on workers.dev, R2 bucket `moduo-turbo-cache`, objects expire after 30 days), deployed by `turbo-cache.yml` when it changes on `develop`/`mike` or by hand.

| Name | Kind | Where | Used by |
| --- | --- | --- | --- |
| `TURBO_READ_TOKEN` | secret | repo | PR runs of `checks.yml`; set on the Worker as `READ_TOKEN`. The Worker refuses writes with it (403). |
| `TURBO_WRITE_TOKEN` | secret | environment `turbo-cache-write` | push runs of `checks.yml`; the Worker's `WRITE_TOKEN`. |
| `TURBO_REMOTE_CACHE_SIGNATURE_KEY` | secret | repo | every `checks.yml` run: turbo signs on write and can't verify a read without it. |
| `TURBO_API` | variable | repo | the Worker URL. Unset → CI runs without the remote cache (and sends no token). |
| `TURBO_TEAM` | variable | repo | the cache namespace (`moduo`). |

- **`turbo-cache-write` may only be used by `develop`, `mike`, `maciej` and `v*` tags** (`cloudflare-deploy`: `develop`, `mike` and `v*` tags) (deployment branch policy). A job that needs the write token names the environment; a PR job never does.
- **Rotate** a token: `openssl rand -hex 32 | gh secret set TURBO_READ_TOKEN` (add `--env turbo-cache-write` for the write token), then run `turbo-cache.yml` by hand so the Worker gets it. A new signing key invalidates every stored artifact (they become misses), which is harmless.
- PR runs use `TURBO_CACHE=local:rw,remote:r`; `TURBO_REMOTE_CACHE_READ_ONLY` is deprecated in turbo 2.11.

## Moduo sync (HV-7)

- `moduo-sync.yml` moves a block's Moduo task from GitHub events (table: `scripts/agent/moduo-sync.ts`). Its `pull_request_target` runs **`develop`'s copy** of the workflow and script whatever the PR's base: changes apply once on `develop`. Test locally with a fixture event (`GITHUB_EVENT_NAME=pull_request_target GITHUB_EVENT_PATH=… bun scripts/agent/moduo-sync.ts --dry-run`). Never check out or run PR code in it.
- **GitHub blocks `pull_request_target` on public repos by default (since 2026-12-02: `startup_failure`).** The repo Actions policy 28220 (Settings → Actions → Policies) allows it, with `workflow_run` and `workflow_dispatch`, for `moduo-sync.yml` only. Keep it; any other such workflow needs its own.
- `MODUO_CI_KEY` (a Moduo API key named "CI": Tasks at Edit, Links at Edit for the closed-PR comment, everything else None) is an environment secret of `moduo-sync`, whose deployment branches are `develop` only. **Create the environment with that policy before adding the secret:** a job naming a missing environment creates it with no policy. The release half runs on `workflow_run` of `release`.
