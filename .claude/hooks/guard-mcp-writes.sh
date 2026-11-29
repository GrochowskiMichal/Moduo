#!/usr/bin/env bash
# PreToolUse (matcher mcp__.*): ask the human before a write through a third-party
# business connector — Stripe, Resend, PostHog or Cloudflare — whichever route it comes
# from (the project's .mcp.json, a claude.ai connector, a plugin).
#   - A tool on a server whose name says stripe / resend / posthog / cloudflare asks when
#     its name carries a write verb (create, update, delete, send, refund, …). Reads
#     (list, get, search, query, docs) pass. Cloudflare's `execute` runs any API call,
#     so it always asks.
#   - Some routes name the server by a UUID (the desktop app's claude.ai connectors), so
#     the outward and money-moving tools also ask by tool name alone: Resend's send /
#     reply / forward and Stripe's `stripe_api_write`.
# Everything else gets no output, so the normal permission flow applies. Supabase writes
# are guard-prod-db.sh's; the Moduo connector is ours and passes.
#
# A hook, not a `permissions.ask` rule, for the same reason as guard-prod-db.sh: a
# developer can lift it for their own sessions with MODUO_MCP_WRITES_NO_PROMPT=1 in
# their gitignored .claude/settings.local.json; everyone else is asked.
command -v jq >/dev/null 2>&1 || { echo "guard-mcp-writes.sh: jq is missing (brew install jq)." >&2; exit 1; }
tool=$(jq -r '.tool_name // ""' 2>/dev/null)
case "$tool" in mcp__*__*) ;; *) exit 0 ;; esac

server=${tool#mcp__}
server=${server%%__*}
name=${tool#mcp__"$server"__}
lc_server=$(tr '[:upper:]' '[:lower:]' <<<"$server")
lc_name=$(tr '[:upper:]' '[:lower:]' <<<"$name")

service=""
case "$lc_server" in
*stripe*) service="Stripe" ;;
*resend*) service="Resend" ;;
*posthog*) service="PostHog" ;;
*cloudflare*) service="Cloudflare" ;;
esac

ask=""
if [ -n "$service" ]; then
  verbs='(^|[-_])(create|update|delete|destroy|remove|add|set|patch|put|post|send|reply|forward|cancel|refund|capture|charge|pay|transfer|invite|enable|disable|archive|revoke|rotate|publish|write|execute|duplicate|import|compose|replay|verify|manage|upsert|merge|purge)([-_]|$)'
  if [ "$service" = "Cloudflare" ] && [ "$lc_name" = "execute" ]; then
    ask="Cloudflare's execute runs an arbitrary Cloudflare API call (it can change DNS, Workers or zone settings)."
  elif grep -Eq "$verbs" <<<"$lc_name"; then
    ask="$tool changes data in $service."
  fi
else
  case "$lc_name" in
  send-email | send-batch-emails | send-broadcast | send-inbox-draft | send-new-inbox-email | reply-to-inbox-thread-email | forward-inbox-thread-email)
    ask="$tool sends email to real people." ;;
  stripe_api_write)
    ask="$tool writes to a Stripe account." ;;
  esac
fi

[ -z "$ask" ] && exit 0
[ "${MODUO_MCP_WRITES_NO_PROMPT:-}" = "1" ] && exit 0
jq -cn --arg r "$ask Confirm the account (live or sandbox) and the change before it runs." \
  '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $r}}'
exit 0
