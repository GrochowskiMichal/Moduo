#!/usr/bin/env bash
# PreToolUse: ask the human before anything that writes to a Supabase project.
#   - Any Supabase MCP server's apply_migration / execute_sql / deploy_edge_function,
#     whichever connector (project .mcp.json or a claude.ai connector) it comes from.
#   - Bash: `supabase db push`, `supabase functions deploy`, and `supabase db query`,
#     `db reset` and `migration up|down|repair` aimed at a hosted project (`--remote`,
#     or the older `--linked`, `--project-ref`, `--db-url`). Global flags before the
#     subcommand (`supabase --yes db push`) are matched too.
#   - Bash: `scripts/release/db-release.ts` with any subcommand but `plan` (or none): `apply`
#     pushes migrations and deploys functions to prod (SF-2; release.yml runs it, not a session).
# Everything else gets no output, so the normal permission flow applies.
#
# The gate lives here, not in settings.json `permissions.ask`: an ask rule can't be
# lifted per person (it outranks every allow, and a hook's "allow" too), while this
# can. A developer who wants no prompt sets MODUO_SUPABASE_NO_PROMPT=1 in their own
# gitignored .claude/settings.local.json (`"env": {...}`); everyone else is asked.
command -v jq >/dev/null 2>&1 || { echo "guard-prod-db.sh: jq is missing (brew install jq)." >&2; exit 1; }
input=$(cat)
tool=$(jq -r '.tool_name // "this tool"' <<<"$input" 2>/dev/null)
reason="$tool writes to a Supabase project. Confirm the target project and the change before it runs."

if [ "$tool" = "Bash" ]; then
  cmd=$(jq -r '.tool_input.command // ""' <<<"$input" 2>/dev/null)
  # supabase, then any global flags (--yes, --workdir <dir>, --agent=no), then the subcommand.
  sb='(^|[^[:alnum:]_-])supabase[[:space:]]+(--?[[:alnum:]][[:alnum:]-]*(=[^[:space:]]+|[[:space:]]+[^-[:space:]][^[:space:]]*)?[[:space:]]+)*'
  if grep -Eq "${sb}(db[[:space:]]+push|functions[[:space:]]+deploy)" <<<"$cmd" ||
    grep -Eq "${sb}(db[[:space:]]+(query|reset)|migration[[:space:]]+(up|down|repair))([[:space:]].*)?--(linked|remote|project-ref|db-url)" <<<"$cmd"; then
    reason="This supabase command writes to the linked (cloud) project. Confirm the target project and the change before it runs."
  # Each db-release.ts in the command, with the word after it: only `plan` is read-only.
  elif grep -oE 'db-release\.ts([[:space:]]+[^[:space:]]+)?' <<<"$cmd" | grep -Eqv '^db-release\.ts[[:space:]]+plan$'; then
    reason="db-release.ts writes to prod Supabase (migrations, Edge Functions); only release.yml's approved supabase job should run it. Confirm before it runs."
  else
    exit 0
  fi
fi

# The opt-in only lifts this hook's forced ask; it never says "allow". A Bash command
# that merely contains `supabase db push` can carry anything else (`… && rm -rf x`),
# so the person's own permission rules still decide every call.
[ "${MODUO_SUPABASE_NO_PROMPT:-}" = "1" ] && exit 0
jq -cn --arg r "$reason" \
  '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $r}}'
exit 0
