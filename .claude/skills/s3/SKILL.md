---
name: s3
description: Stage 3 — Wrap. Use at the end of a session to land its work — the PR body with a short Test-this, commit, push the task branch, PR + merge into the personal branch, and a develop sync in batches (standing authorization). Never a release (the person types /release for that). Lean mode, so only worthwhile decisions/gotchas are recorded. Names the next ready block IDs.
effort: medium
---

# /s3 — wrap: finalize the session safely

Close out the session so nothing is lost and the next one picks up cleanly. **The designer runs this at the end of almost every session; never make them retype the steps.**

## Rules that always hold
- **Never push a release tag or run a prod workflow**: releasing is the person's `/release`. Never push directly to `develop`; it changes only through PRs. The `guard-git.sh` hook blocks direct pushes.
- **Merging into the personal branch (`mike`/`maciej`) is pre-authorized** (standing, 2026-06-27), with a merge commit, never a fast-forward.
- **Merging personal → `develop` is pre-authorized, in batches** (standing, 2026-08-17): a finished feature, end of day, or when the other person needs it. Not after every block.
- **The duplication guard gates every auto-merge.** If a competing open PR touches the same migration, DB object or block, stop and surface it.
- **Lean mode (pre-alpha):** the review already ran in `/s2` (step 6), so `/s3` adds none. `/code-review ultra`, the `claude-security` scan and per-PR `/code-review` are paused until the live beta (designer's call, 2026-10-15 and 2026-10-16): don't run, ask for or block on them.
- Force-push only your own task branch, only with `--force-with-lease`.
- **Moduo mirrors the hand-back** through the [moduo-agent](../moduo-agent/SKILL.md) skill (`tools/claude-plugins/moduo-agent/skills/moduo-agent/SKILL.md`), and skips quietly without the `moduo` connector or its key. Anything that needs the other founder goes as a comment on the block's Moduo task (`comments_add`, addressed to them), never as an instruction to their agent.

Shipping to prod is not part of `/s3`: the person types `/release` for that ([docs/release.md](../../../docs/release.md)).

## Steps
1. **PR body.** Call `mattpocock-skills:pr` to write it. Include a Test-this of 3 to 5 steps (step → expected → surface), live-verified where you can, and any review finding from `/s2` left open with its reason. No separate checklist file.
1b. **Release note.** For each block landing in this PR, write `.changes/<block-id-lowercase>.md` following [docs/release-notes.md](../../../docs/release-notes.md): front matter `type: new|improved|fixed|security`, `internal: true|false`, optional `highlight: true`, then one or two plain sentences (at most 200 characters) about what people can now do. A block people can't notice (refactor, tests, tooling, CI, docs, infra) gets the same file with `internal: true`. Never name code, files, block IDs, database objects or infrastructure; a security fix is `type: security` with exactly "Security and reliability improvements." `bun run verify` runs the leak check (`lint:notes`); rewrite the note until it passes. Notes publish with no human review.
2. **Memory (only what's worth it).** A non-obvious decision goes at the top of `docs/decisions/<area>.md` with its `status:` line (a replacement names what it `supersedes:`), then `bun run docs:index`; a trap that cost more than a few minutes goes in `docs/gotchas/<area>.md`.
3. **Lane check.** A fast-lane change (the diff fits one sentence) has no spec, block or Moduo task: skip every Moduo step, and land it through steps 4–6.
4. **Commit** explicit paths (`git add <file>…`, never `-A` or a whole directory: another session may share the checkout) with a concise present-tense imperative subject, a short body and the Co-Authored-By trailer. `guard-secrets.sh` scans the staged changes.
5. **Push the task branch** (`t/<owner>/<kebab>`).
6. **PR + merge into the personal branch.** Mark the `/s2` draft PR ready (`gh pr ready <n>`) or open one into `maciej`/`mike`. Before merging, run `gh pr list --base <personal> --state open` and stop only if another PR touches the same migration, DB object or block. Merge a conflict-free PR with `gh pr merge <n> --merge`; if it conflicts, merge the personal branch in, resolve, re-run `bun run verify`, then merge. Only the fast secret scan runs on this PR.
   - **Moduo** (when this session took a block's task: `.claude/MODUO_TASK` exists): once the PR is ready, post `ready` with the PR link and a hand-back summary (Changed + Test this; moduo-agent §Hand back). Tick the subtasks you finished. Don't move the task's stage: marking the PR ready moves it to In review, the merge to Awaiting release and the release tag to Shipped, by themselves (§Finish). A block that doesn't land keeps its task open; if it now waits on the other founder, hand off with a comment (§Hand off).
6b. **Sync personal → `develop`, in batches** (a finished feature, end of day, or when the other person needs it; skip for a lone doc nit). Open `<personal> → develop`; the required `static-checks` job runs once there (`gh pr checks <n> --watch --required`); merge with `gh pr merge <n> --merge` once it passes, then merge `origin/develop` back into the personal branch. If it fails, fix it on the personal branch and never bypass the ruleset.
7. **Report**, short: **Status: Landed · Built, not landed · Blocked** with PR links; **Changed**; **❓ Needs you** and **⚠ Broke** only if applicable; **Session** ("Safe to archive" or "Keep: <why>", plus "Moduo: off (<reason>)" when it was skipped). End with one line naming the next ready block IDs from `bun run queue --moduo <file>` (the connector loop; no ready-to-paste prompts).
