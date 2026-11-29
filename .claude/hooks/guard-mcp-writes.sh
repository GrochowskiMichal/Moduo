#!/usr/bin/env bash
# PreToolUse (matcher mcp__.*): ask the human before a write through a third-party
# business connector — Stripe, Resend, PostHog or Cloudflare — whichever route it comes
# from (the project's .mcp.json, a claude.ai connector, a plugin).
#   - On a server whose name says stripe / resend / posthog / cloudflare, a tool passes only
#     when its name reads as a read (list, get, retrieve, search, query, docs, …) and carries
#     no write verb. Everything else asks, so a tool we have never seen fails closed
#     (Stripe's finalize_invoice, PostHog's experiment-launch). Cloudflare's `execute` runs
#     any API call, so it always asks.
#   - Some routes name the server by a UUID (the desktop app's claude.ai connectors), so
#     the outward and money-moving tools also ask by tool name alone: Resend's send /
#     reply / forward / schedule, Stripe's `stripe_api_write` and money tools, and `execute`.
# Everything else gets no output, so the normal permission flow applies. Supabase writes
# are guard-prod-db.sh's; the Moduo connector is ours and passes.
#
# A hook, not a `permissions.ask` rule, for the same reason as guard-prod-db.sh: a
# developer can lift it for their own sessions with MODUO_MCP_WRITES_NO_PROMPT=1 in
# their gitignored .claude/settings.local.json; everyone else is asked.
command -v jq >/dev/null 2>&1 || { echo "guard-mcp-writes.sh: jq is missing (brew install jq)." >&2; exit 1; }
ask_json() {
  [ "${MODUO_MCP_WRITES_NO_PROMPT:-}" = "1" ] && exit 0
  jq -cn --arg r "$1 Confirm the account (live or sandbox) and the change before it runs." \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $r}}'
  exit 0
}
input=$(cat)
if ! tool=$(jq -er '.tool_name' <<<"$input" 2>/dev/null); then
  ask_json "This MCP call's input couldn't be read, so guard-mcp-writes.sh can't tell a read from a write."
fi
case "$tool" in mcp__*__*) ;; *) exit 0 ;; esac

server=${tool#mcp__}
server=${server%%__*}
name=${tool#mcp__"$server"__}
lc_server=$(tr '[:upper:]' '[:lower:]' <<<"$server")
# Words of the tool name: split camelCase, then lowercase, one word per line.
words=$(sed -E 's/([a-z0-9])([A-Z])/\1_\2/g' <<<"$name" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9\n' '\n' | grep -v '^$')
has_word() { grep -Eqx "$1" <<<"$words"; }
lc_name=$(tr '\n' '_' <<<"$words")
lc_name=${lc_name%_}

write_words='create|update|delete|destroy|remove|add|set|patch|put|upsert|edit|send|reply|forward|schedule|cancel|finalize|void|close|refund|pay|charge|capture|transfer|invite|unsubscribe|subscribe|enable|disable|launch|stop|pause|resume|archive|restore|revoke|rotate|publish|write|execute|duplicate|import|upload|compose|replay|verify|manage|merge|purge|move'
read_words='list|get|retrieve|read|search|fetch|query|docs|documentation|whoami|details|definition|definitions|describe|find|show|count|stats|info|balance|summary|planner|switch'

service=""
case "$lc_server" in
*stripe*) service="Stripe" ;;
*resend*) service="Resend" ;;
*posthog*) service="PostHog" ;;
*cloudflare*) service="Cloudflare" ;;
esac

if [ -n "$service" ]; then
  if [ "$service" = "Cloudflare" ] && [ "$lc_name" = "execute" ]; then
    ask_json "Cloudflare's execute runs an arbitrary Cloudflare API call (it can change DNS, Workers or zone settings)."
  fi
  # A read verb with a write noun (retrieve_charge, get_refund) is a read; a write verb
  # anywhere but in read position (insight_create_from_query) is a write.
  if has_word "$read_words" && ! grep -Eqx "$write_words" <<<"$(grep -Evx "$read_words" <<<"$words" | grep -Evx 'charge|refund|transfer|capture|pay|set')"; then
    exit 0
  fi
  ask_json "$tool may change data in $service."
fi

case "$lc_name" in
send_email | send_batch_emails | send_broadcast | send_inbox_draft | send_new_inbox_email | reply_to_inbox_thread_email | forward_inbox_thread_email | schedule_email)
  ask_json "$tool sends email to real people." ;;
stripe_api_write | create_refund | cancel_subscription | update_subscription | finalize_invoice | void_invoice | create_invoice | create_payment_link)
  ask_json "$tool writes to a Stripe account." ;;
execute)
  ask_json "$tool runs an arbitrary API call on a connector named by a UUID (Cloudflare's server does this)." ;;
esac
exit 0
