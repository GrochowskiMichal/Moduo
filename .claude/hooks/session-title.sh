#!/usr/bin/env bash
# Claude Code SessionStart + UserPromptSubmit hook: session titles, one per session.
# A title lives in .claude/session-titles/<session_id> (gitignored), written by the agent once the
# session's purpose is clear (AGENTS.md "Session start"). Never a per-checkout file: that one leaked
# the last session's title into every new session in the shared checkout.
# SessionStart: exports MODUO_SESSION_ID and MODUO_SESSION_TITLE_FILE (absolute, so a session that
# works in a worktree still writes where this hook reads) through $CLAUDE_ENV_FILE, and on resume
# re-applies the session's own title (a fork has a new id, so it starts untitled). UserPromptSubmit: applies a title written
# since, on the next prompt. Prints nothing when there is no title; never blocks; exits 0.

input=$(cat 2>/dev/null || true)
field() { # field <name>: a top-level string from the hook input
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$input" | jq -r --arg k "$1" 'if type == "object" then (.[$k] // "") else "" end' 2>/dev/null
  else
    printf '%s' "$input" | sed -n "s/.*\"$1\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" | head -n 1
  fi
}
sid=$(field session_id)
event=$(field hook_event_name)
# Only a plain id names a file: nothing with a slash or dots gets out of session-titles/.
case "$sid" in "" | *[!A-Za-z0-9_-]*) exit 0 ;; esac
case "$event" in SessionStart | UserPromptSubmit) ;; *) event=SessionStart ;; esac

f="${CLAUDE_PROJECT_DIR:-$PWD}/.claude/session-titles/$sid"
if [ "$event" = SessionStart ] && [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  { printf 'export MODUO_SESSION_ID=%s\n' "$sid"
    printf 'export MODUO_SESSION_TITLE_FILE=%q\n' "$f"; } >>"$CLAUDE_ENV_FILE" 2>/dev/null || true
fi

[ -f "$f" ] || exit 0
title=$(head -c 200 "$f" | tr -d '[:cntrl:]' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
[ -n "$title" ] || exit 0
if command -v jq >/dev/null 2>&1; then
  esc=$(printf '%s' "$title" | jq -Rs .)
else
  esc="\"$(printf '%s' "$title" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')\""
fi
printf '{"hookSpecificOutput":{"hookEventName":"%s","sessionTitle":%s},"suppressOutput":true}\n' "$event" "$esc"
exit 0
