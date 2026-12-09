#!/usr/bin/env bash
# Tests for session-title.sh: titles are per session (.claude/session-titles/<session_id>), never per
# checkout, so a new session never inherits the last session's title.
#   bash .claude/hooks/session-title.test.sh   (also run by scripts/agent/hooks.test.ts)
set -u
here="$(cd "$(dirname "$0")" && pwd)"
hook="$here/session-title.sh"
fails=0
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/.claude/session-titles"
# The old per-checkout file, left behind by an earlier session.
printf '%s\n' "[Multi] Macro-inspired fixes 1-7" > "$tmp/.claude/SESSION_TITLE"
printf '%s\n' "[Landing] Hero copy" > "$tmp/.claude/session-titles/sess-b"

run() { # run <event> <session_id> <source> [env file]
  local input
  input=$(printf '{"hook_event_name":"%s","session_id":"%s","source":"%s","cwd":"%s"}' "$1" "$2" "$3" "$tmp")
  printf '%s' "$input" | CLAUDE_PROJECT_DIR="$tmp" CLAUDE_ENV_FILE="${4:-}" bash "$hook" 2>&1
  echo "exit=$?"
}
check() { # check <has|lacks> <text> <output> <label>
  local hit=1
  printf '%s' "$3" | grep -qF -- "$2" && hit=0
  if { [ "$1" = has ] && [ "$hit" = 0 ]; } || { [ "$1" = lacks ] && [ "$hit" = 1 ]; }; then echo "ok   $4"; else
    echo "FAIL $4 ($1 '$2')"; fails=$((fails + 1)); fi
}

out=$(run SessionStart sess-a startup)
check lacks "sessionTitle" "$out" 'startup with a stale SESSION_TITLE and no per-session file: no title'
check lacks "Macro-inspired" "$out" 'the old per-checkout file is never read'
check has "exit=0" "$out" 'startup exits 0'

out=$(run SessionStart sess-b resume)
check has '"sessionTitle":"[Landing] Hero copy"' "$out" 'resume with its own file: that title'
check has '"hookEventName":"SessionStart"' "$out" 'resume names SessionStart'

envf="$tmp/env.sh"; : > "$envf"
out=$(run SessionStart sess-a startup "$envf")
check has "export MODUO_SESSION_ID=sess-a" "$(cat "$envf")" 'CLAUDE_ENV_FILE gets the session id'
check has "export MODUO_SESSION_TITLE_FILE=$tmp/.claude/session-titles/sess-a" "$(cat "$envf")" 'CLAUDE_ENV_FILE gets the absolute title file'
check has "exit=0" "$out" 'env write exits 0'

out=$(run UserPromptSubmit sess-b "")
check has '"sessionTitle":"[Landing] Hero copy"' "$out" 'UserPromptSubmit emits the per-session title'
check has '"hookEventName":"UserPromptSubmit"' "$out" 'UserPromptSubmit names its event'

out=$(run UserPromptSubmit sess-a "")
check lacks "sessionTitle" "$out" 'UserPromptSubmit without a per-session file: nothing'
check has "exit=0" "$out" 'UserPromptSubmit exits 0'

out=$(run UserPromptSubmit "../SESSION_TITLE" "")
check lacks "Macro-inspired" "$out" 'a session id with a path in it reads nothing'

out=$(printf 'not json' | CLAUDE_PROJECT_DIR="$tmp" bash "$hook" 2>&1; echo "exit=$?")
check has "exit=0" "$out" 'garbage input exits 0'
check lacks "sessionTitle" "$out" 'garbage input: no title'

# Without jq: the sed fallback still reads the id and emits valid JSON.
nojq="$tmp/nojq"; mkdir -p "$nojq"
for b in bash cat head tr sed; do ln -s "$(command -v "$b")" "$nojq/$b"; done
printf '%s\n' 'Say "hi"' > "$tmp/.claude/session-titles/sess-c"
out=$(printf '{"hook_event_name": "UserPromptSubmit", "session_id": "sess-c"}' | env -i PATH="$nojq" CLAUDE_PROJECT_DIR="$tmp" "$nojq/bash" "$hook" 2>&1; echo "exit=$?")
check has '"sessionTitle":"Say \"hi\""' "$out" 'without jq: the title, escaped'
check has "exit=0" "$out" 'without jq: exits 0'

if [ "$fails" -eq 0 ]; then echo "session-title: all passed"; exit 0; fi
echo "session-title: $fails failed"; exit 1
