---
name: release
description: Release Moduo to production, the only way to release. Use when the person types `/release` (prepare the next version from develop) or `/release <tag>` (finish an open release PR, a hand-off). Not for landing blocks (that is /s3). `/release` prepares notes, version, risk and manual prerequisites, then asks one question, ship it yourself now or hand it to the other founder. guard-release.sh blocks release tags and prod workflows started any other way.
effort: high
disable-model-invocation: true
---

# /release: release develop to production

This skill was `/ship` until 2026-11-26. Claude Code now has a built-in `/ship` (commit, push and open a pull request), and a built-in command wins over a project skill of the same name, so a typed `/ship` no longer reached this file.

**Versions** (calendar versions, decision 2026-12-09 in `docs/decisions/desktop-release.md`; `scripts/release/version.mjs`): `<version>` is the app version, the release date in Warsaw and that day's revision, YYYY.MMDD.N (`2026.1209.0`; January drops the zero: `2027.105.0`). It goes in VERSION, releases.json, the PR title and the marker. `<tag>` is its release tag, vYYYY.M.D.N (`v2026.12.9.0`): `node scripts/release/version.mjs tag <version>` prints it and `… version <tag>` goes back. 1.x tags (vX.Y.Z) are history: they count as previous releases and never ship again.

One release = one `release/<tag> → develop` PR (VERSION, `release-notes/releases.json`, `CHANGELOG.md`, consumed `.changes/` removed), merged with a merge commit, and an annotated tag `<tag>` on that merge commit. The tag starts `release.yml`, which ships web, landing and (when needed) desktop from that commit. Why: specs/release-v2.md; runbook: [docs/release.md](../../../docs/release.md).

## Rules
- **Nothing outward-facing before the person answers the ship question** (AC3): no branch push, no PR, no comment. Reading (`git fetch`, `gh pr list`, `gh run list`, `curl`) is fine.
- **Never apply migrations or deploy Edge Functions, and never approve the `supabase-production` environment.** The release run's `supabase` job does both after a founder approves it in GitHub; that approval is the person's OK for the prod write (rule 11). `guard-prod-db.sh` still holds for you.
- **Before each production action, say in one line what it will do** (merge into develop, push the tag).
- Work in a scratch worktree off `origin/develop`, never in the person's checkout. Commands that need the release marker run from the session's own checkout (the guard looks for the marker there).
- Pass PR bodies and comments with `--body-file`/`-F`: `guard-release.sh` (and `guard-git.sh`) read the whole command, so an inline body that quotes a tag push or a prod workflow run is blocked too.
- Only you write the marker, and only right after the person's "Ship now" (or "Ship Release <version> now?" on a resume).
- One release at a time: refuse to start while a release PR is open or a `release` run is queued or running.
- Logins: Mike = `GrochowskiMichal`, Maciej = `En5hi`. You = `gh api user -q .login`; the other founder is the other one.

## 1. Preflight (read-only)
1. `git fetch origin --tags --prune`. Note `origin/develop`'s commit; everything below is about it.
2. **Open release?** `gh pr list --state open --base develop --json number,title,headRefName,assignees,url` and keep heads starting `release/v`.
   - With `/release <tag>`: it must be `release/<tag>`; go to **§5 Resume**.
   - Without an argument and one is open: show it (version, who it's assigned to, link) and ask "Continue Release <version>, or stop?" Continue = §5. Never open a second one.
   - **Merged but never tagged?** `gh pr list --state merged --base develop --search "Release in:title" -L 5 --json number,headRefName,mergeCommit` and `git ls-remote --tags origin 'v*'`: a merged `release/<tag>` with no `<tag>` tag (a run that died between merge and tag) → say so and offer to tag it (§4a.3–7) before anything else; otherwise its notes would never reach anyone.
3. **Release running?** `gh run list --workflow release.yml -L 5 --json status,headBranch,url`: any status other than `completed` → stop and report it.
4. **Base.** `git describe --tags --abbrev=0 --match 'v[0-9]*' origin/develop`. No tag yet (the first tag release) → the commit production web serves: `curl -s https://app.moduo.app/config.json | jq -r .build`. Call it `<base>`.
5. **Scratch worktree:** `git worktree add --detach <scratchpad>/ship origin/develop` and run the steps below inside it (`bun install --frozen-lockfile` once if `node_modules` is missing; the release scripts need only Bun).
6. **Notes and version:** `bun run lint:notes` (the leak check: a failing note → stop and name it; a release can't be cut over it), then `bun scripts/release/changes.ts status`. It prints the next version (today's date in Warsaw and that day's next free revision; another date only when the person asks, via `--date`) and the public notes. Its tag: `node scripts/release/version.mjs tag <version>`.
   - **Nothing user-facing** (0 public notes): say so and ask "Ship a release with 'Reliability improvements.', or don't ship?" Don't ship → clean up and end. Ship → use `prepare --reliability` in §3.
7. **Risk label.** `git diff --name-only <base>..origin/develop`. **Higher risk** if any path matches: `supabase/migrations/`, a policy or RLS change, auth (`apps/app/src/components/auth/`, `apps/app/src/lib/auth-url*`, `supabase/functions/auth-email-hook/`), billing (`apps/app/src/features/billing/`, `supabase/functions/{create-checkout-session,create-portal-session,start-trial,extend-trial,issue-founder-coupon}/`), `supabase/functions/delete-account/`, `supabase/functions/moduo-mcp/`, the updater or signing (`apps/app/src/features/updater/`, `apps/desktop/src-tauri/src/lib.rs` (the updater wiring), `apps/desktop/src-tauri/tauri.conf.json`, `apps/desktop/src-tauri/capabilities/`, `.github/workflows/_desktop-release.yml`, `.github/workflows/desktop-rollout.yml`, `scripts/tauri-signed-build.sh`, `infra/update-server/`), the connector's address (`infra/mcp-proxy/`, `.github/workflows/_deploy-mcp-proxy.yml`). Otherwise **Normal**. Name the paths that made it Higher.
8. **Database and functions.** `bun scripts/release/db-release.ts plan --base <web> --head origin/develop`, where `<web>` is the commit production web serves (`curl -s https://app.moduo.app/config.json | jq -r .build`, the base the release run uses; `<base>` if that fails), (read-only, no Supabase) prints the migration files and the functions the release's `supabase` job will deploy (`_shared/` → every importer, `moduo-mcp` first) and whether the job runs. When it runs, the release pauses until Mike or Maciej approves the `supabase-production` environment, and that job applies **every** migration prod lacks, including any an earlier release left (docs/release.md §2). Show the list; nothing to confirm here. Never apply anything.
9. **Desktop?** It builds when `apps/app`, `apps/desktop`, `packages`, `supabase/functions/_shared`, `assets`, `bun.lock`, `package.json`, `tsconfig.base.json` or `.bun-version` changed since the tag of the production desktop version (`curl -s https://updates.moduo.app/desktop/production/latest.json | jq -r .version`, then `node scripts/release/version.mjs tag <that version>`); no such tag → it builds.
10. **Contents:** the PRs merged since `<base>`: `git log --first-parent --merges --format='%s' <base>..origin/develop`. Mention any substantial work that has no public note (it ships silently).

## 2. The question
Show, short: version (`current → next`), risk label (with why), the public notes grouped New/Improved/Fixed, the contents, desktop yes/no, the migrations and functions the `supabase` job will apply (or "none: no approval needed"). Then ONE `AskUserQuestion`:

> Ship it yourself now, or hand it to <Maciej|Mike> to look at first?

Options "Ship now" and "Hand off to <name>". **Higher risk → hand-off first, marked (Recommended)**; Normal → ship now first. Never forced, never assumed.

## 3. Release PR (both answers)
In the scratch worktree:
1. `git switch -c release/<tag>`
2. `bun scripts/release/changes.ts prepare` (add `--reliability` or `--date YYYY-MM-DD` when decided above). Check the diff: `VERSION`, `release-notes/releases.json`, `CHANGELOG.md`, deleted `.changes/*.md` (never `README.md`), nothing else.
3. `bun run lint:notes`, then commit those paths explicitly: `Release <version>` + the Co-Authored-By trailer.
4. `git push -u origin release/<tag>` and `gh pr create --base develop --head release/<tag> --title "Release <version>" --body-file <scratchpad>/release-body.md` with the body: the summary from §2 (notes as they'll read, risk + why, migrations and functions + "the run waits for a founder to approve `supabase-production`" when there are any, desktop yes/no, contents) and a **Ship** line: "Merge with a merge commit, then tag the merge commit: run `/release <tag>`."

## 4a. Ship now
1. `gh pr checks <n> --watch --required` (run it in the background if it may take over 2 minutes). Failing → **stop**: report the failing check and the PR link, leave the PR open, no tag. The fix lands through a normal PR into develop; then `/release <tag>` after rebasing the release branch, or close the PR and start over.
2. Say "Merging Release <version> into develop", then `gh pr merge <n> --merge` (GitHub deletes `release/<tag>` on merge; don't delete it yourself). Get the commit: `gh pr view <n> --json mergeCommit -q .mergeCommit.oid`.
3. `git fetch origin develop --tags` and `git tag -a <tag> -m "Moduo <version>" <merge sha>` (verify `git show <merge sha>:VERSION` is <version> first).
4. **Marker, in its own Bash call from the session's checkout:** `d="$(git rev-parse --show-toplevel)/.claude/release-approved"; mkdir -p "$d" && date -u > "$d/<version>"`. The marker is named by the app version (`2026.1209.0`), never the tag: `guard-release.sh` converts the tag and looks for that name. It is valid for 60 minutes and one command.
5. Say "Pushing tag <tag>: this starts the production release (web, landing, desktop when needed)", then, in a separate Bash call: `git push origin <tag>`. The guard consumes the marker; `rm -f` it afterwards anyway.
6. **Watch:** `gh run list --workflow release.yml --event push -L 5 --json databaseId,headBranch,url` → the run whose `headBranch` is `<tag>`. With a `supabase` job, say once: "Release <tag> waits for Mike or Maciej to approve supabase-production: <run url> → Review deployments" (web, mcp and desktop start after it). Then `gh run watch <id> --exit-status` in the background (about 8 minutes without desktop; desktop builds alongside web and publishes after it: about 15 on moduo-mac, up to 25 on GitHub's Mac). A failed job → report which, with its log tail; re-run per docs/release.md §4 (re-runs need a fresh marker: steps 4–5 with `gh workflow run … -f tag=<tag>`).
7. **Report what's live, each with its proof:**
   - web: `curl -s https://app.moduo.app/config.json | jq -r .build` equals `git rev-parse --short=7 <merge sha>` (7 characters, as the deploy writes it)
   - desktop: `curl -s https://updates.moduo.app/desktop/production/latest.json | jq '.version,.notes'` shows <version> and the notes (or "skipped", with the run summary's reason; Windows left out if its build failed)
   - `curl -s https://moduo.app/changelog | grep -c <version>` is non-zero
   - the GitHub release `<tag>` in GrochowskiMichal/Moduo
   - links: the release PR, the tag, the run. Add them to the PR as a comment.
8. **Moduo:** nothing to move by hand. Once `release.yml` succeeds, the sync (`moduo-sync.yml`) moves every block task whose `[ID]` PR merged since the previous tag to **Shipped**. Check that its run moved them; if it missed the tag, start it on `develop`: `gh workflow run moduo-sync.yml --ref develop -f tag=<tag>`.

## 4b. Hand off
Leave the PR open. `gh pr edit <n> --add-assignee <other login>`. The PR body is the summary; post nothing else. Report the PR link and that `/release <tag>` (theirs or yours) finishes it.

## 5. Resume (`/release <tag>`)
1. Find the open PR with head `release/<tag>` (none → say so; maybe it merged: check for the tag and offer to tag it via §4a.3–7 if `develop` has the commit but no tag exists).
2. Re-run §1 steps 3, 4, 5, 7 and 8 against `origin/develop` (new migrations or functions since the hand-off need confirming too). If develop moved past the release branch's base, that's fine: the release ships the merge commit, which includes them; list what's new in the summary.
3. Show the PR body's summary, then ask "Ship Release <version> now?" (Ship now / Leave it open). Ship now → §4a.

## Clean up
`git worktree remove <scratchpad>/ship` and `git branch -D release/<tag>` (local only; a hand-off keeps the remote branch). Remove any leftover marker. The personal branches pick the release commit up on their next develop merge-back.
