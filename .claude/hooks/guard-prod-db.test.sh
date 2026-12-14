#!/usr/bin/env bash
# Tests for guard-prod-db.sh: asks by default, allows only with the local opt-in,
# stays silent for unrelated Bash.
#   bash .claude/hooks/guard-prod-db.test.sh   (also run by scripts/agent/hooks.test.ts)
set -u
here="$(cd "$(dirname "$0")" && pwd)"
hook="$here/guard-prod-db.sh"
fails=0

decide() { # decide <tool> <command> [optin] → the hook's decision, or "none"
  local out
  out=$(jq -n --arg t "$1" --arg c "$2" '{tool_name: $t, tool_input: {command: $c}}' |
    MODUO_SUPABASE_NO_PROMPT="${3:-}" bash "$hook" 2>/dev/null)
  [ -z "$out" ] && { echo none; return; }
  jq -r '.hookSpecificOutput.permissionDecision' <<<"$out"
}
expect() { # expect <want> <tool> <command> <optin> <label>
  local got
  got=$(decide "$2" "$3" "$4")
  if [ "$got" = "$1" ]; then echo "ok   $5"; else echo "FAIL $5 (got $got, want $1)"; fails=$((fails + 1)); fi
}

# MCP tools: asked by default, allowed with the opt-in, still asked for any other value.
expect ask mcp__supabase__execute_sql 'select 1' '' 'MCP execute_sql asks'
expect ask mcp__claude_ai_Supabase__apply_migration '' '' 'claude.ai connector apply_migration asks'
expect ask mcp__supabase__deploy_edge_function '' '' 'deploy_edge_function asks'
expect none mcp__supabase__execute_sql 'select 1' 1 'opt-in lifts the ask for execute_sql'
expect none mcp__supabase__apply_migration '' 1 'opt-in lifts the ask for apply_migration'
expect ask mcp__supabase__execute_sql 'select 1' true 'only "1" opts in'

# Bash: the cloud-writing CLI commands.
expect ask Bash 'supabase db push' '' 'db push asks'
expect ask Bash 'bunx supabase db push --include-all' '' 'db push through bunx asks'
expect ask Bash 'supabase functions deploy moduo-mcp' '' 'functions deploy asks'
expect ask Bash 'supabase db query --linked "select 1"' '' 'db query --linked asks'
expect ask Bash 'supabase db query -f x.sql --linked' '' 'db query … --linked asks'
expect ask Bash 'supabase db query --remote "select 1"' '' 'db query --remote asks'
expect ask Bash 'supabase db query --read-only -f x.sql --remote=abcdefghijklmnopqrst' '' 'db query … --remote=<ref> asks'
expect ask Bash 'supabase db query --project-ref abcdefghijklmnopqrst "select 1"' '' 'db query --project-ref asks'
expect ask Bash 'supabase db query --db-url postgresql://u@db.abc.supabase.co/postgres "select 1"' '' 'db query --db-url asks'
# Global flags may sit before the subcommand; CLI 3 needs --yes for an unattended hosted write.
expect ask Bash 'supabase --yes db push --remote' '' 'db push after --yes asks'
expect ask Bash 'supabase --workdir /tmp/scratch db push --remote --include-all' '' 'db push after --workdir <dir> asks'
expect ask Bash 'supabase --yes db query --remote -f x.sql' '' 'db query after --yes asks'
expect ask Bash 'supabase --agent=no --yes functions deploy moduo-mcp' '' 'functions deploy after global flags asks'
expect ask Bash 'supabase migration up --remote' '' 'migration up --remote asks'
expect ask Bash 'supabase migration down --remote --yes' '' 'migration down --remote asks'
expect ask Bash 'supabase migration repair 20261129000000 --status applied --remote' '' 'migration repair --remote asks'
expect ask Bash 'supabase db reset --remote' '' 'db reset --remote asks'
expect none Bash 'supabase migration up' '' 'local migration up is not gated'
expect none Bash 'supabase --workdir /tmp/eval status -o json' '' 'status after a global flag is not gated'
expect none Bash 'supabase db push' 1 'opt-in lifts the ask for db push'
# Never "allow": a compound command must still go through the normal rules.
expect none Bash 'supabase db push && rm -rf /tmp/x' 1 'opt-in never auto-allows a compound command'

# Bash: release.yml's apply step (SF-2) pushes migrations and deploys functions; only `plan` reads.
expect ask Bash 'bun scripts/release/db-release.ts apply --base v1.9.0 --head abc1234' '' 'db-release apply asks'
expect ask Bash 'GITHUB_ACTIONS=true bun scripts/release/db-release.ts apply' '' 'db-release apply with a faked CI asks'
expect ask Bash 'bun scripts/release/db-release.ts' '' 'db-release with no subcommand asks'
expect ask Bash 'bun scripts/release/db-release.ts plan --base v1 --head x && bun scripts/release/db-release.ts apply' '' 'plan then apply asks'
expect none Bash 'bun scripts/release/db-release.ts plan --base v1.9.0 --head abc1234' '' 'db-release plan is not gated'
expect none Bash 'bun test scripts/release/db-release.test.ts' '' 'its tests are not gated'

# Bash: everything else is left to the normal flow.
expect none Bash 'supabase db query "select 1"' '' 'local db query is not gated'
expect none Bash 'supabase start' '' 'supabase start is not gated'
expect none Bash 'git status' '' 'unrelated command'
# A command that only mentions one (a grep) is still asked about: matching errs
# toward a prompt, never toward a silent push.
expect ask Bash 'grep -n "supabase db push" docs/release.md' '' 'a mention errs toward asking'

if [ "$fails" -eq 0 ]; then echo "guard-prod-db: all passed"; else echo "guard-prod-db: $fails failed"; exit 1; fi
