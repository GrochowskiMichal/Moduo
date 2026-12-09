#!/usr/bin/env bash
# PreToolUse (Bash): a production release starts only through /release (specs/release-v2.md, REL-3,
# AC6). Fails closed. Blocks, unless /release wrote the one-time marker
# .claude/release-approved/<version>, named by the app version the tag ships (VER-2, specs/calver.md:
# v2026.12.9.0 → 2026.1209.0; a 1.x tag vX.Y.Z → X.Y.Z):
#   - `git … push` of a vN.N… tag (by name, tags/…, refs/tags/…, src:dst)
#   - `gh … workflow run` of release, deploy-prod or Desktop Release (production), by file, name
#     or numeric ID, keyed by -f tag=<tag>
# A vN.N… tag that is neither a calendar tag nor a 1.x tag is always blocked.
# Always blocks (no marker helps): pushes with --tags, --follow-tags, --mirror, a glob or a shell
# variable in the refspecs, `gh api …/actions/workflows/…/dispatches`, and approving a run's pending
# deployment through the API (…/pending_deployments or …/deployment_protection_rule with a body, a
# method or curl; the GraphQL approve/reject/reviewDeployments mutations): the release's
# supabase-production approval is a person's prod DB write (SF-2, rule 11).
# An allowed command consumes its markers; a marker older than 60 minutes doesn't count.
# Deleting a tag (`--delete`/`-d`, `:refs/tags/v…`) ships nothing and is allowed.
# Only Claude's Bash tool passes through here: a person in a terminal is never blocked.
# Exit 2 = block, stderr = the reason Claude sees. Tested by guard-release.test.sh.
command -v jq >/dev/null 2>&1 || { echo "guard-release.sh: jq is missing (brew install jq)." >&2; exit 1; }
input=$(cat)
cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // ""' 2>/dev/null)
cwd=$(printf '%s' "$input" | jq -r '.cwd // ""' 2>/dev/null)
approvals='pending_deployments|deployment_protection_rule|(approve|reject|review)Deployments'
printf '%s' "$cmd" | grep -Eq "push|workflow|dispatches|$approvals" || exit 0

roots=()
[ -n "${CLAUDE_PROJECT_DIR:-}" ] && roots+=("$CLAUDE_PROJECT_DIR")
top=$(git -C "${cwd:-.}" rev-parse --show-toplevel 2>/dev/null) && roots+=("$top")

block() {
  echo "Blocked: $1 A production release starts only through /release, after the person answers its ship-now-or-hand-off question. Don't write the release marker yourself: ask the person to run /release (or /release vX.Y.Z for an open release PR). docs/release.md §1." >&2
  exit 2
}

# The fresh marker for a version, or nothing.
marker_for() {
  local root
  for root in "${roots[@]}"; do
    local m="$root/.claude/release-approved/$1"
    if [ -f "$m" ] && [ -n "$(find "$m" -mmin -60 2>/dev/null)" ]; then
      printf '%s\n' "$m"
      return 0
    fi
  done
  return 1
}

# The app version a release tag ships, as scripts/release/version.mjs versionForTag (kept in bash: a
# hook can't count on node): v2026.12.9.0 → 2026.1209.0, v1.9.3 → 1.9.3; fails on anything else.
tag_version() {
  local t="${1#v}" n='(0|[1-9][0-9]*)'
  if [[ "$t" =~ ^([0-9]{4})\.$n\.$n\.$n$ ]]; then
    local y=$((10#${BASH_REMATCH[1]})) m=$((10#${BASH_REMATCH[2]})) d=$((10#${BASH_REMATCH[3]})) r=$((10#${BASH_REMATCH[4]}))
    local days=(0 31 28 31 30 31 30 31 31 30 31 30 31)
    if (( y % 4 == 0 && (y % 100 != 0 || y % 400 == 0) )); then days[2]=29; fi
    (( y >= 2000 && m >= 1 && m <= 12 && d >= 1 && d <= days[m] && r <= 9999 )) || return 1
    printf '%s.%s.%s\n' "$y" "$((m * 100 + d))" "$r"
  elif [[ "$t" =~ ^([0-9]+)\.[0-9]+\.[0-9]+$ ]] && (( 10#${BASH_REMATCH[1]} < 2000 )); then
    printf '%s\n' "$t"
  else
    return 1
  fi
}

consume=()
need() { # need <version> <what>
  local m
  m=$(marker_for "$1") || block "$2 has no /release approval for $1."
  consume+=("$m")
}

# Approving (or rejecting) a run's pending deployment: the GraphQL mutations named anywhere, curl or
# wget at the REST endpoints, or `gh api` there with a body or a method in any form gh accepts
# (-fstate=…, -XPOST, --method=POST, --input). Only a bare read of the pending list passes.
approve_reason="Approving a pending deployment (supabase-production) is for Mike or Maciej in GitHub, never a session: it writes to prod Supabase (rule 11)."
if printf '%s' "$cmd" | grep -Eq '(approve|reject|review)Deployments'; then block "$approve_reason"; fi
if printf '%s' "$cmd" | grep -Eq 'pending_deployments|deployment_protection_rule'; then
  if printf '%s' "$cmd" | grep -Eq '(^|[[:space:](;&|])(curl|wget|http|https|xh)[[:space:]]' ||
    printf '%s' "$cmd" | grep -Eq -- '(^|[[:space:]])(-[fFXd][^[:space:]]*|--(raw-)?field([[:space:]=]|$)|--input|--method|--data[^[:space:]]*|--request|--json|--form)'; then
    block "$approve_reason"
  fi
fi

set -f # don't glob-expand the tokens below
# Join backslash-newline continuations, then look at each command on its own (split on &&, ||,
# ;, | and newlines).
pieces=$(printf '%s\n' "$cmd" | awk '{ if (sub(/\\$/, "")) { printf "%s ", $0 } else { print } }' \
  | awk '{ gsub(/&&|\|\||;|\|/, "\n"); print }')
while IFS= read -r seg; do
  [ -n "$seg" ] || continue

  # git, any global options, push.
  if printf '%s' "$seg" | grep -Eq '(^|[ (])git( [^ ]+)* push( |$)'; then
    args="${seg#* push}"
    deleting=0
    printf '%s' "$args" | grep -Eq -- '(^| )(-d|--delete)( |$)' && deleting=1
    for t in $args; do
      t="${t//\"/}"; t="${t//\'/}"
      case "$t" in
        --tags|--follow-tags|--mirror)
          block "\`git push $t\` would push release tags." ;;
        *'$'*|*'*'*|*'`'*)
          block "A push refspec with a variable or a glob ($t) can't be checked: push the tag by its literal name." ;;
      esac
      [ "$deleting" = 1 ] && continue
      case "$t" in :*) continue ;; esac # :refs/tags/v… deletes the tag
      dst="${t##*:}"; dst="${dst#+}"; dst="${dst#refs/}"; dst="${dst#tags/}"
      if printf '%s' "$dst" | grep -Eq '^v[0-9]+\.[0-9]+'; then
        v=$(tag_version "$dst") || block "$dst is not a release tag (vYYYY.M.D.N)."
        need "$v" "Pushing the tag $dst"
      fi
    done
  fi

  if printf '%s' "$seg" | grep -Eq 'actions/workflows/[^ ]+/dispatches'; then
    block "Dispatching a workflow through the API is not allowed: use gh workflow run."
  fi

  # gh, any global options, workflow run.
  if printf '%s' "$seg" | grep -Eq '(^|[ (])gh( [^ ]+)* workflow( [^ ]+)* run( |$)'; then
    args="${seg#* workflow}"; args="${args#* run}"
    if printf '%s' "$args" | grep -Eq "(^|[ \"'=])(release|deploy-prod|desktop-release-prod)(\.ya?ml)?([ \"']|$)|Desktop Release \(production\)|(^|[ \"'])[0-9]+([ \"']|$)"; then
      tag=$(printf '%s' "$args" | grep -oE "(-f|-F|--field|--raw-field)[ =][\"']?tag=[\"']?v[0-9][^ \"']*" | head -1 | sed -E 's/.*tag=["'\'']?//')
      [ -n "$tag" ] || block "Running a production workflow (or one by numeric ID) without -f tag=<release tag>."
      v=$(tag_version "$tag") || block "$tag is not a release tag (vYYYY.M.D.N)."
      need "$v" "Running a production workflow for $tag"
    fi
  fi
done <<< "$pieces"

for m in "${consume[@]}"; do rm -f "$m"; done
exit 0
