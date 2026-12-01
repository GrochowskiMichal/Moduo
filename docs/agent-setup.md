# Agent setup — Claude Code

How to run the agent workflow ([AGENTS.md](../AGENTS.md)) unsupervised. Moduo is built with **Claude Code only**, on Anthropic models (Claude Max plan). `AGENTS.md` is the single instruction file: Claude Code reads it natively (v2.1.277+), and there is deliberately no `CLAUDE.md`. Area rules in `.claude/rules/` load when a session views a matching file, including through a single-file `cat`, `sed -n`, `grep` or `head` (folder `AGENTS.md` files loaded only on Read, so HV-10 moved them there).

## What the repo provides (committed)

- **Skills** (`.claude/skills/`): `/s1` plan, `/s2` build one block, `/s3` wrap and land, `/release`, `variant-hunt`, `moduo-agent` (a link into `tools/claude-plugins/moduo-agent/`; see §Moduo connector).
- **Subagents** (`.claude/agents/`): `validator.md`, the skeptical staff review, runs on Tier 2 diffs only (see [agents/models-and-review.md](./agents/models-and-review.md)); `scout.md`, read-only recon on Haiku that returns files, symbols, current decisions and rules with line numbers.
- **Router** (`scripts/agent/router.ts`, a UserPromptSubmit hook): adds the lane and risk areas to each prompt as hidden context; never blocks. `MODUO_ROUTER=off` silences it, `haiku` asks Haiku within a budget.
- **Risk hook** (`scripts/agent/risk-hook.ts`, an async PreToolUse hook, shadow only): asks Haiku how risky each Bash, MCP and edit call is and logs the answer to `<git common dir>/moduo/risk-decisions.jsonl`; it never blocks. `bun scripts/agent/risk-hook.ts --summary` counts the log, `MODUO_RISK_HOOK=off` turns it off.
- **Build engine and measurement:** `bun run drafts` picks one of the three Tier 2 drafts (`/s2` step 4); `.claude/settings.implement.json` freezes contract tests while implementing; `bun run ab` (A/B rig and arms, `scripts/harness-ab/README.md`), `bun run mcp-eval` (the connector's agent-experience eval on its own stack) and `bun run eval:docs` (the docs eval) measure a harness change before it lands.
- **Plugins** (enabled in `.claude/settings.json`, installed for you on first trust):
  - `mattpocock-skills`: grilling, prototype, to-tickets, tdd, diagnosing-bugs, handoff, retro, improve-codebase-architecture. Configured through [docs/agents/](./agents/).
  - `supabase` + `postgres-best-practices`: Supabase and Postgres/RLS rules.
  - `claude-security`: a deep vulnerability scan of a diff or the repo (paused until beta).
  - `security-guidance`: reviews Claude's own edits for security issues.
  - `rust-analyzer-lsp`: Rust diagnostics after every edit.
  - `ts7-lsp` (ours, from `tools/claude-plugins/`, marketplace `moduo-local`): TypeScript 7's own language server (`tsc --lsp`) for go-to-definition, references, hover and symbols. It reports no type errors after edits; `bun run typecheck` does.
  - `skill-creator`: evals for our own skills.
- **Hooks** (`.claude/hooks/`, wired in `.claude/settings.json`):
  - `session-start.sh`: stale-base preflight, plus a warning when the session works in the shared main checkout or runs bypass outside the lane sandbox (no reading list). `session-title.sh` applies `.claude/SESSION_TITLE`.
  - `guard-git.sh`: blocks direct pushes to `develop`, deleting or force-pushing `develop`/`mike`/`maciej`, bare force-pushes, and branch switches in the main checkout while another Claude session works in it (tests: `guard-git.test.sh`).
  - `guard-glob.sh`: blocks a command with an unquoted glob that matches nothing (zsh would stop it with "no matches found", e.g. `--include=*.md`) and prints the quoted command.
  - `guard-lane.sh`: stops a session running bypass outside the lane sandbox, and in lanes denies production deploys and pushes to prod.
  - `guard-release.sh`: blocks release tag pushes and prod workflow runs without `/release`'s one-time marker.
  - `guard-secrets.sh`: gitleaks scan of staged changes on every commit.
  - `guard-prod-db.sh`: asks before any Supabase MCP `apply_migration` / `execute_sql` / `deploy_edge_function`.
  - `guard-mcp-writes.sh`: asks before a write through Stripe, Resend, PostHog or Cloudflare (a write verb in the tool name; Cloudflare's `execute` always), from any route, and before Resend sends and `stripe_api_write` even on a UUID-named claude.ai connector. Reads pass. `MODUO_MCP_WRITES_NO_PROMPT=1` in your own `settings.local.json` lifts it for you.
  - `guard-design-tokens.sh`: re-runs `lint:tw` + `lint:css` after UI edits, and wakes Claude only on a violation.
  - `notify.sh`: desktop notifications when a block finishes or Claude needs you.
  - Entire capture hooks.
  - Every guard fails closed (`onFailure: "block"` with a timeout): a guard that crashes, times out or can't find `jq` blocks the command it guards. All hook tests run in `verify` through `scripts/agent/hooks.test.ts`; the settings contract is `scripts/agent/settings.test.ts`.
- **Permission modes:** interactive sessions use **auto mode**. Claude Code ignores `defaultMode: "auto"` in project settings, so run `bun run agent:auto-mode` once per machine (writes it to `~/.claude/settings.json`) and pick Auto in the desktop app. Bypass runs only in unattended lanes inside the `srt` sandbox: `bash scripts/agent/lane.sh "<prompt>"` (needs `npm install -g @anthropic-ai/sandbox-runtime`, tested with 0.0.81; profile `.claude/sandbox/lane.srt.json`, lane rules `.claude/settings.lane.json`). **Frozen tests (implement phase):** `bash scripts/agent/lane.sh --implement "<prompt>"` adds `.claude/settings.implement.json` (Edit denied on `**/*.test.*`, `**/*.spec.*`, `supabase/tests/**`, `benchmarks/**`) and `.claude/sandbox/implement.srt.json` (shell writes denied there, macOS only), so the agent can't edit a test while it implements; an interactive session gets the file-tool half with `claude --settings .claude/settings.implement.json`. A one-machine stopgap while you switch: `"env": {"MODUO_ALLOW_BYPASS": "1"}` in your own `.claude/settings.local.json`.
- **`/release` is user-only** (`disable-model-invocation`): only a person typing it starts a release.
- **Permissions:** `.env` files can't be read, and production deploys and migrations (`supabase db push`, `supabase db query --remote`, `supabase functions deploy`, `scripts/release/db-release.ts apply`, `az deployment … create`, Supabase MCP `apply_migration` / `execute_sql` / `deploy_edge_function`) always ask first.
- **MCP servers** (`.mcp.json`), one per service, each the vendor's own remote server signing in with OAuth, so no key is in the file: `moduo` (our connector, see §Moduo connector), `supabase` (scoped to the Moduo project), `cloudflare` (`https://mcp.cloudflare.com/mcp`, the whole Cloudflare API through `search` + `execute`), `stripe`, `resend` and `posthog` (`https://mcp.posthog.com/mcp`, which routes to our EU project from the sign-in). What each is for and when an agent uses it: the `stack` skill. `scripts/agent/mcp-config.test.ts` holds the file to exactly these, and §One server per service removes the copies that come from elsewhere. There is no GitHub MCP: GitHub's server rejects Claude Code's sign-in (no dynamic client registration), and `gh` does everything. Google Analytics isn't used, so it has no server.
- **Review rules** ([REVIEW.md](../REVIEW.md)) and the risk tiers in `scripts/ci/tier.ts` (the Tier 2 steps are `/s2` step 6).

## What GitHub and the cloud provide

- **Branch ruleset** "Protect main and develop": both change only through a pull request whose `static-checks` job (`checks.yml`: verify, `bun lint`, gitleaks) passed. Force-pushes and deletion are blocked, and nobody bypasses it. `/s3` waits for the check before merging into `develop`. Personal and task branches are unprotected.
- **Routines** (HV-22): three Claude cloud routines on Mike's account and one scheduled task on his Mac, see §Routines. The old weekly knowledge gardener is gone (it died for want of the Claude GitHub App); the weekly retro took over its knowledge pruning.

## One-time setup per machine

1. **Claude Code ≥ 2.1.277** (`claude update`), signed in with your claude.ai account (Max).
2. **gitleaks** for the commit guard: `brew install gitleaks`.
3. **rust-analyzer** on PATH for Rust diagnostics: `rustup component add rust-analyzer`. The TypeScript server needs nothing extra: it runs from `node_modules` after `bun install`.
4. **MCP auth**, once per server and per Claude profile: start a session in the repo, open `/mcp` and sign in to `moduo`, `supabase`, `cloudflare`, `stripe` (pick the sandbox for everyday work), `resend` and `posthog`. `gh auth login` for GitHub.
   - **One server per service:** clean up the duplicate connections once, see §One server per service.
   - **Several claude.ai seats** (`claude1`/`claude2`/`claude3`): see §Several Claude seats on one machine.
   - **Storybook MCP** (optional, for UI work): `claude mcp add --transport http storybook http://localhost:6006/mcp`. It works only while `bun run storybook` runs, and gives Claude component docs, props and story previews.
5. **Trust the project** when Claude Code asks; that installs the project plugins and the Supabase skills marketplace.
5b. **Moduo connector** (optional, recommended): approve `moduo` and sign in, see §Moduo connector.
6. **Max plan only:** `/advisor fable`, which lets Fable 5.1 advise Opus 5.5 at decision points (saved in your user settings). On Pro, skip it: Fable bills usage credits there.
7. **Auto mode** for `/s2` runs (the default for new sessions on Pro and Max). Phone pushes need `agentPushNotifEnabled` / `inputNeededNotifEnabled` plus Remote Control.
8. **Personal notes** (optional): `docs/local/` (gitignored), or machine-wide rules in `~/.claude/CLAUDE.md`.

## One server per service

The 23 Oct audit found three Moduo connections and two (sometimes four) Supabase servers in every session: 471 tools, most of them twice. The project's `.mcp.json` is the one copy we keep of each service: `moduo` at `https://mcp.moduo.app` (OAuth sign-in, no key), `supabase` scoped to the project, and `cloudflare`, `stripe`, `resend` and `posthog` (added 2026-11-29). A user-scope server of the same name (an old `claude mcp add cloudflare …`) is shadowed by the project's in this repo and can stay for other projects. Everything else is personal and lives outside git. **Once per person:**

1. **The user-level `moduo`** (an old `claude mcp add` in `~/.claude.json`): `claude mcp list` shows it as user scope; remove it with `claude mcp remove moduo --scope user`.
2. **Old API keys made for agents** in Moduo (**Workspace settings → API keys**: a "Claude" connection, **MichaśAI** / **MaciuśAI**): revoke them, and drop any `MODUO_MCP_KEY` from your shell profile. The project server signs in with OAuth (its connection shows up in the same list).
3. **The claude.ai Moduo connector**, if you have one: reconnect it at `https://mcp.moduo.app` (claude.ai → Settings → Connectors). Claude Code then sees the same endpoint as the project's `moduo` and hides the connector (the project entry wins). A connector still on the old `…supabase.co/functions/v1/moduo-mcp` address is a different endpoint and loads as a second Moduo.
4. **Turn off the copies in your gitignored `.claude/settings.local.json`** (`bun run wt` copies it into each new worktree):
   ```json
   {
     "disableClaudeAiConnectors": true,
     "deniedMcpServers": [
       { "serverName": "plugin:supabase:supabase" },
       { "serverName": "plugin:postgres-best-practices:supabase" }
     ]
   }
   ```
   `disableClaudeAiConnectors` keeps every claude.ai connector (Supabase, Moduo, Figma, Stripe …) out of terminal and IDE sessions; leave it out and deny single ones instead with `{ "serverName": "claude.ai <name>" }` if you want some. The two plugin entries drop the Supabase plugins' servers and keep their skills (no settings key for one plugin server is documented; this denylist by name is the working route; the `/mcp` toggle does the same per project in `~/.claude.json`). Don't deny by `serverUrl`: that would also block the project's own server.
   - **Prefer the claude.ai Supabase connector** (it also works in cloud routines)? Then keep it and drop the project copy instead: `"disabledMcpjsonServers": ["supabase"]`, without `disableClaudeAiConnectors`. Either way, one Supabase. `guard-prod-db.sh` asks before production writes through both routes.
5. **The desktop app's Code tab** loads claude.ai connectors in-process and ignores the settings above. Disconnect the ones you don't want in sessions at claude.ai/customize/connectors (that also removes them from chat).
6. **The same holds for the other services.** If you connected Stripe, Resend, PostHog or Cloudflare as claude.ai connectors, the desktop Code tab loads them next to the project's servers (the Code tab names them by a UUID, so `guard-mcp-writes.sh` can only catch their sends and Stripe writes by tool name). Disconnect them at claude.ai/customize/connectors, and the old "Cloudflare Developer Platform" (`bindings.mcp.cloudflare.com`, deprecated) in any case. Keep only Moduo there if you run the cloud routines.
7. **Check:** `/mcp` in a new session lists `moduo`, `supabase`, `cloudflare`, `stripe`, `resend` and `posthog` once each (plus `moduo-local` if you test the connector), with any claude.ai duplicate marked hidden.

## Several Claude seats on one machine

Running two or three claude.ai seats side by side (Mike's `claude1`/`claude2`/`claude3`) means one
`CLAUDE_CONFIG_DIR` per seat, so each keeps its own sign-in, usage and history:

```sh
alias claude1='claude'                                        # ~/.claude, same as the desktop app
alias claude2='CLAUDE_CONFIG_DIR="$HOME/.claude-account2" claude'
alias claude3='CLAUDE_CONFIG_DIR="$HOME/.claude-account3" claude'
```

- **The repo's setup comes along by itself:** `.mcp.json`, `.claude/settings.json`, hooks, skills
  and path rules are read from the checkout, whichever profile runs.
- **Your personal setup is shared from `~/.claude`** with `bun run agent:profiles`
  (`scripts/agent/claude-profiles.ts`): each profile's `settings.json` becomes a copy of the base's
  (plus that profile's optional `settings.profile.json` overrides, e.g. `{"model": "sonnet"}`),
  your personal skills, agents and commands are linked in, and the base's enabled plugins are
  installed. Change settings in `~/.claude` (or the desktop app), then run it again;
  `--check` reports drift. Replaced files are kept in `<profile>/.pre-share/<time>/`. It finds every
  `~/.claude-account<n>` with a sign-in; name others with `CLAUDE_PROFILE_DIRS` or as arguments.
- **What stays per profile:** the claude.ai sign-in, each MCP server's OAuth sign-in, history,
  projects and sessions. So each profile signs in once to each MCP server (`/mcp`), and to the
  claude.ai seat itself.
- **Org connectors:** all seats are in the Moduo team org; connectors added on claude.ai are still
  connected per seat. We rely on the project's `.mcp.json` instead, so nothing needs doing there
  beyond the clean-up in §One server per service.

## Moduo connector (agents phase 0: dogfood)

Our agents track their build work in Moduo through our own connector, `moduo-mcp`: Mike's agent is **MichaśAI**, Maciej's **MaciuśAI**. `/s2` takes the block's task in the dogfood workspace's **Build** project and posts "working · step n of 7" with the draft PR; `/s3` posts "ready" with the PR and a summary, and completes the task after the merge; hand-offs to the other founder are comments on that task, never instructions to their agent ([decision](decisions/workflow.md), 2026-10-20). Without the connector, every Moduo step is skipped and nothing else changes.

**Once per person:**

1. Approve the project's `moduo` server when Claude Code asks (or in `/mcp`) and sign in to Moduo in the browser it opens. The connector signs in with OAuth: no key, no environment variable. It talks to `https://mcp.moduo.app`, which forwards to the `moduo-mcp` function; then do §One Moduo, one Supabase.
2. Optional: `export MODUO_AGENT_NAME="MichaśAI"` (or `"MaciuśAI"`) where Claude Code starts, for your name on the status line.
3. **Check:** ask Claude to call the `moduo` server's `tasks_list` with `assignee: "me"`. Your open tasks come back. If `/mcp` shows `moduo` as needing sign-in, sign in again there.

**Scripts reach Moduo through the session's connector, never with a key of their own** (decision 2026-11-29 in [decisions/workflow.md](decisions/workflow.md)). A script can't use the session's sign-in, so `bun run queue`, `queue:import`, `numbers -- --write` and `routine post | note | bug` take `--moduo <file>` (`scripts/agent/connector-bridge.ts`): they replay the connector's answers from that file, and when one is missing they print the calls still needed and exit 3. The agent makes each call with the `moduo` tool of the same name, records the answer (`bun scripts/agent/connector-bridge.ts record <file> <tool> '<args>'`, the answer on stdin; a call that failed with `--error '<message>'` instead, never as a plain answer) and runs the command again. Writes are replayed too, so a re-run never repeats one. Use a fresh file for each run: an old one replays old reads. Without `--moduo`, `bun run queue` reads only the specs, open PRs and git history, and says so.

API keys (Workspace settings → API keys) stay a product feature for clients that can't sign in with a browser; the harness doesn't use them, except the CI key `moduo-sync.yml` uses (`MODUO_CI_KEY`).

**Testing the connector itself** runs against the local stack, never the dogfood workspace. Register it only on your machine, named `moduo-local`, with a key made in the local app (`bun run local:up`):
```bash
claude mcp add --scope local --transport http moduo-local http://127.0.0.1:54321/functions/v1/moduo-mcp --header "Authorization: Bearer ${MODUO_LOCAL_MCP_KEY}"
```
(`--scope local` keeps it out of git: it lands in your user config for this project, key included, so use a local-stack key only.)

**How the pieces fit** (all in `tools/claude-plugins/moduo-agent/`, laid out as a Claude Code plugin):
- `.mcp.json`: the `moduo` server (OAuth, no key). The root `.mcp.json` carries the same entry for phase 0; keep them equal.
- `skills/moduo-agent/SKILL.md`: pick up, checkpoint, needs you, hand back, finish, hand off. `.claude/skills/moduo-agent` links to it; `/s2` and `/s3` follow it.
- Phase 2 (decision A9, needs Maciej) turns the folder into a plugin: add a plugin manifest (`plugin.json` in `.claude-plugin/`) and an entry in `.claude-plugin/marketplace.json`, and drop the root copies.

**The queue** is Moduo: one task per open block in the milestone projects, titled `<ID> — <block name>`, tagged `block`, with "blocks" edges for its dependencies (`bun run queue:import`, idempotent). `bun run queue --moduo <file>` reads it through your session's connector; GitHub events move each task's stage (`moduo-sync.yml`, the CI key). A task assigned to someone else is left alone.

## Routines

The learn loop's four scheduled jobs (specs/harness-v3.md HV-22, AC35). The prompts live in `.claude/routines/<id>.md` and the deterministic halves in `scripts/agent/routines.ts`; `bun run routine list` prints what follows. Each job runs where its data is:

| Routine | Cadence | Where, model | What it does | Needs |
| --- | --- | --- | --- | --- |
| Moduo nightly variant hunt (`variant-hunt`) | daily 01:00 UTC | cloud, Opus 5.5 | `bun run routine seed` picks an escape (a new one the night after it lands, else they take turns), then the `variant-hunt` skill; confirmed variants become parked proof tests on a `t/mike/hunt-<date>` draft PR into `mike` and `bug` tasks in the Moduo project. Quiet nights push nothing. | GitHub App, Moduo connector |
| Moduo weekly retro (`retro`) | Mondays 08:00 UTC | cloud, Opus 5.5 | `bun run routine retro-facts` (escapes, new gotchas and decisions, path-rule activity over 30 days) plus the weekly numbers; at most three lessons compiled into an ast-grep rule, hook or test, else a path rule with an incident and an expiry; stale or expired path rules deleted in the same draft PR into `mike`; a "Weekly retro · …" note under "Harness weekly retro". | GitHub App, Moduo connector |
| Moduo daily prod watch (`prod-watch`) | daily 06:00 UTC | cloud, Haiku 5.5, Bash and Read only | `bun run routine watch` (GET only: app and landing smoke, MCP connector, Supabase auth health, red Actions runs on shared branches, tags and schedules), then a digest of at most 12 lines to the Moduo chat channel `prod-watch`. One line when all is clear, so silence means the watch itself broke. | Moduo connector, network allowlist, the channel |
| Moduo weekly numbers (`numbers`) | Mondays 07:00 Warsaw | Mike's Mac, desktop scheduled task | `bun run numbers -- --save`, then `--write` through the connector, in a detached worktree at `origin/mike`. Local because the per-block usage section reads the Entire refs, which are never pushed. | the moduo connector signed in on the Mac, `gh` signed in |

**Read-only prod watch.** It has no file tools, its prompt allows only `watch` and `post`, its only Moduo tools are `chat_list_channels` and `chat_post`, and the cloud environment holds no Supabase or Cloudflare credentials, so it has no way to migrate or deploy. Its one write path to GitHub is the app's repo access every routine in the environment shares; the repo's guard hooks still apply in the cloud session (no pushes to shared branches, no release tags), and the rulesets hold server-side. Edge Function logs and database advisors aren't in it: they need a Supabase token, and every Supabase token can also write.

**Moduo writes** go only through the routine session's Moduo connector (`bun run routine post | note | bug --moduo <file>`), and every body passes the same leak check as the numbers note. `post` never creates a channel.

**Setting them up (Mike, once):**

1. Install the [Claude GitHub App](https://github.com/apps/claude) on `GrochowskiMichal/Moduo` (the hunt and the retro push branches). Done 2026-11-26, through Claude Ship's admin page; that page also has Review on for `Moduo` only (not `moduo-releases`, which never gets PRs), Steward and Approve off. See [agents/models-and-review.md](./agents/models-and-review.md).
2. Connect Moduo as a claude.ai connector (claude.ai/customize/connectors, `https://mcp.moduo.app`), signed in as the account the routines write as. In the cloud environment "Default" at claude.ai/code, allow network access to `app.moduo.app`, `moduo.app`, `mcp.moduo.app`, `*.supabase.co`, `api.github.com` and the npm registry (or use Full access).
3. Create each cloud routine from a session in this repo: `bun run --silent routine body <id> > /tmp/<id>.json`, then RemoteTrigger `create` with that file's JSON as the body (or `/schedule` and paste it). `--env <id>` names another environment. **Then strip every connector but Moduo:** the server attaches every claude.ai connector you have (Supabase, Stripe, Cloudflare, Resend, Moduo…) to a new routine, even with `mcp_connections: []` in the body, so follow each create with RemoteTrigger `update` leaving only the Moduo connection, and check that `get` lists Moduo alone. A routine with Supabase or Cloudflare attached is no longer read-only. The routines allow only the Moduo tools they call (`allowed_tools`, from `routines.ts`); after the first run, check with `get` that the connector's tool prefix matches `mcp__claude_ai_Moduo`.
4. Create the local task: `bun run --silent routine task numbers` prints the desktop app's `create_scheduled_task` arguments. Create it as a **Code** tab scheduled task, which runs on the Mac itself; a Cowork task runs in a Linux VM without `gh`, `bun`, the SSH key or the Moduo connector sign-in, and stops. It runs while the app is open, or at the next launch.
5. Run each once by hand (RemoteTrigger `run`, or Run now on the task) and check its output: the `prod-watch` post, the "Weekly numbers" note, and the hunt's and retro's run logs (`list_runs`, then `get_run_log`).

Manage them at [claude.ai/code/routines](https://claude.ai/code/routines) and in the desktop app's scheduled tasks. A routine can't be deleted from the API: delete it on that page.

## The unsupervised flow

1. **Day:** `/s1 <topic>`, the grilling, spec, blocks and Definition-of-Ready gate (read-only; plan mode works).
2. **Night shift:** one Claude Code desktop session per block (or a `claude agents` lane), each in its own worktree. For a worktree you start yourself, `bun run wt <name>` hands out a ready one (see §Worktree pool). Start each with the `/goal` template from the `/s2` skill, so the session keeps working until the block's definition of done holds. `/s2` claims its block with a draft PR, so parallel sessions never take the same one.
3. **Morning:** read each report's **Status** line first (Built, not landed · Blocked · Not started), then **Changed** and **Test this**, plus **❓ Needs you** / **⚠ Broke** when present. There is no manual checklist file: `/s3` puts Test this in the PR body, runs the validator on Tier 2 diffs only, merges into the personal branch, and syncs bigger chunks to `develop`.
4. **Large audits and migrations** across many files run as dynamic workflows (put `ultracode` in the prompt). Watch long CI or release runs with `/loop`.

The only two things you manage: **the work plan** and **your plan limits**.

## Worktree pool

Never work in the shared main checkout (two sessions there switch the branch under each other). `scripts/agent/wt.ts`:

- **`bun run wt <name>`** (from any checkout) makes `.claude/worktrees/<name>` on a new branch `t/<owner>/<name>` cut off `origin/<owner>` (the personal branch; `--base mike|maciej`, else `MODUO_OWNER`, else the owner of the branch you are on), with no upstream so it can't push into the personal branch. It copies your `.env.local`, `.env.cloud.local` and `.claude/settings.local.json`, runs `bun install --frozen-lockfile --prefer-offline` (Bun's global cache makes it a link step), and gives the worktree its own dev port from the `scripts/agent/e2e-env.ts` scheme (8200–8999, derived from its path, the same port `scripts/agent/e2e.sh` uses): the `web` entry in its `.claude/launch.json` starts Rsbuild on it, so `preview_start web` never collides with another worktree's 8081. `--no-install` skips the install.
- **`bun run wt:prune`** removes worktrees whose branch has a **merged PR** on GitHub (`gh`), and deletes that local branch. It keeps a worktree with uncommitted or untracked work, commits after the merged head that never landed in `develop`/`mike`/`maciej`, a lock, a detached HEAD, a personal or landing branch checked out (`mike` → `develop` PRs merge too), any worktree a running process has as its working directory (`lsof`: a live session or shell), the main checkout and the one you're in, and prints why for each. `--dry-run` shows what it would do. A clean worktree without a merged PR is always kept, even an empty fresh one.


## Known quirks

- **`.env.local` decides which database a worktree's dev server uses.** `bun run wt` copies the main checkout's, which may point at the cloud while the tests read the local stack. For local work write the worktree's own with `bun scripts/local/env.ts local` (safe while other sessions use the stack), and check the served bundle names `127.0.0.1:54321` before signing in. If `supabase status` finds nothing while the stack is up, the shell's Docker context isn't OrbStack's: prefix `DOCKER_HOST=unix://$HOME/.orbstack/run/docker.sock`.
- **`git push` 403s, or `gh`/git say the repository doesn't exist:** another session switched `gh`'s active account. `gh auth status` shows which one is active; switch back with `gh auth switch --user <yours>`, and confirm the remote with `git ls-remote --heads origin` before trusting any "unreachable" conclusion.
- **The TypeScript language server (`ts7-lsp`) reports no type errors** for `.ts`/`.tsx` files, only navigation; run `bun run typecheck`. `rust-analyzer-lsp` does report Rust diagnostics.
- **A worktree session's Bash guard refuses heredocs, `python3 -c`, `psql -c` strings and pipelines it can't parse.** Write SQL or a script to a file (scratch files in a per-block subfolder) and run it by absolute path. **The Write and Edit tools turn `\uXXXX` in file text into the literal character:** spell code points as numbers (`String.fromCodePoint(n)`, `chr(n)`) or build the regex from a string.
