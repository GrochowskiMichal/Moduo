#!/usr/bin/env bash
# Tests for guard-mcp-writes.sh: business-connector writes ask, reads pass, the local
# opt-in lifts the ask, other servers stay silent.
#   bash .claude/hooks/guard-mcp-writes.test.sh   (also run by scripts/agent/hooks.test.ts)
set -u
here="$(cd "$(dirname "$0")" && pwd)"
hook="$here/guard-mcp-writes.sh"
fails=0

decide() { # decide <tool> [optin] → the hook's decision, or "none"
  local out
  out=$(jq -n --arg t "$1" '{tool_name: $t, tool_input: {}}' |
    MODUO_MCP_WRITES_NO_PROMPT="${2:-}" bash "$hook" 2>/dev/null)
  [ -z "$out" ] && { echo none; return; }
  jq -r '.hookSpecificOutput.permissionDecision' <<<"$out"
}
expect() { # expect <want> <tool> <optin> <label>
  local got
  got=$(decide "$2" "$3")
  if [ "$got" = "$1" ]; then echo "ok   $4"; else echo "FAIL $4 (got $got, want $1)"; fails=$((fails + 1)); fi
}

# Stripe
expect ask mcp__stripe__stripe_api_write '' 'Stripe API write asks'
expect ask mcp__stripe__create_refund '' 'Stripe refund asks'
expect ask mcp__claude_ai_Stripe__cancel_subscription '' 'claude.ai Stripe connector asks too'
expect none mcp__stripe__stripe_api_read '' 'Stripe API read passes'
expect none mcp__stripe__search_stripe_documentation '' 'Stripe docs pass'
expect none mcp__stripe__get_balance_summary '' 'Stripe balance read passes'

# Resend
expect ask mcp__resend__send-email '' 'Resend send asks'
expect ask mcp__resend__create-broadcast '' 'Resend broadcast asks'
expect ask mcp__resend__remove-contact '' 'Resend remove asks'
expect ask mcp__resend__update-domain '' 'Resend domain change asks'
expect none mcp__resend__list-emails '' 'Resend list passes'
expect none mcp__resend__get-email '' 'Resend get passes'

# PostHog
expect ask mcp__posthog__create-feature-flag '' 'PostHog flag create asks'
expect ask mcp__posthog__insight-delete '' 'PostHog insight delete asks'
expect ask mcp__posthog__update-feature-flag '' 'PostHog flag update asks'
expect none mcp__posthog__query-run '' 'PostHog query passes'
expect none mcp__posthog__insights-get-all '' 'PostHog read passes'
expect none mcp__posthog__docs-search '' 'PostHog docs pass'

# Cloudflare
expect ask mcp__cloudflare__execute '' 'Cloudflare execute asks'
expect none mcp__cloudflare__search '' 'Cloudflare search passes'
expect none mcp__cloudflare__whoami '' 'Cloudflare whoami passes'

# A UUID-named route (the desktop app's claude.ai connectors): outward tools ask by name.
expect ask mcp__1a937cc8-1e72-4264-8c7b-43a46412fd2d__send-email '' 'UUID Resend send asks'
expect ask mcp__0000__stripe_api_write '' 'UUID Stripe write asks'
expect none mcp__1a937cc8-1e72-4264-8c7b-43a46412fd2d__list-emails '' 'UUID Resend list passes'

# Unknown writes fail closed; noun-named reads pass.
expect ask mcp__stripe__finalize_invoice '' 'Stripe finalize_invoice asks'
expect ask mcp__stripe__void_invoice '' 'Stripe void_invoice asks'
expect ask mcp__stripe__close_dispute '' 'Stripe close_dispute asks'
expect none mcp__stripe__retrieve_charge '' 'Stripe retrieve_charge passes'
expect none mcp__stripe__get_refund '' 'Stripe get_refund passes'
expect none mcp__stripe__stripe_api_search '' 'Stripe API search passes'
expect none mcp__stripe__stripe_implementation_planner '' 'Stripe planner passes'
expect ask mcp__stripe__send_stripe_mcp_feedback '' 'Stripe feedback (outward) asks'
expect ask mcp__resend__schedule-email '' 'Resend schedule asks'
expect ask mcp__resend__unsubscribe-contact '' 'Resend unsubscribe asks'
expect ask mcp__posthog__experiment-launch '' 'PostHog experiment launch asks'
expect ask mcp__posthog__hog-function-edit '' 'PostHog hog function edit asks'
expect ask mcp__posthog__insight-create-from-query '' 'PostHog create-from-query asks'
expect ask mcp__posthog__createFeatureFlag '' 'camelCase write asks'
expect none mcp__posthog__getFeatureFlags '' 'camelCase read passes'
expect none mcp__posthog__switch-project '' 'PostHog switch-project passes'
expect none mcp__posthog__query-generate-hogql-from-question '' 'PostHog HogQL generation passes'
expect ask mcp__posthog__some-new-tool '' 'an unknown PostHog tool asks'
expect ask mcp__posthog__get-or-create-dashboard '' 'get-or-create asks'
expect ask mcp__0e80d6ce-3725-4afa-8570-38b3383322a6__execute '' 'UUID execute asks'
expect ask mcp__0000__finalize_invoice '' 'UUID Stripe finalize asks'
expect ask mcp__1a937cc8__schedule-email '' 'UUID Resend schedule asks'

# Unreadable input fails closed.
got=$(printf 'not json' | bash "$hook" 2>/dev/null | jq -r '.hookSpecificOutput.permissionDecision' 2>/dev/null)
if [ "$got" = "ask" ]; then echo "ok   unreadable input asks"; else echo "FAIL unreadable input asks (got $got)"; fails=$((fails + 1)); fi

# Not ours to gate.
expect none mcp__moduo__tasks_create '' 'Moduo connector passes'
expect none mcp__supabase__execute_sql '' 'Supabase is guard-prod-db.sh'"'"'s'
expect none Bash '' 'Bash passes'

# The opt-in lifts the ask; only "1" opts in.
expect none mcp__stripe__stripe_api_write 1 'opt-in lifts the ask'
expect ask mcp__resend__send-email true 'only "1" opts in'

if [ "$fails" -eq 0 ]; then echo "guard-mcp-writes: all passed"; else echo "guard-mcp-writes: $fails failed"; exit 1; fi
