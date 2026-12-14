#!/bin/sh
# Builds prototypes/round-1.html from the sources in src/ (a throwaway prototype, not app code).
# shell.css is copied from the Calendar round 3 prototype, which copies apps/app/src/styles/tokens.css.
set -e
D=$(cd "$(dirname "$0")" && pwd)
OUT="$D/../round-1.html"
{
  cat "$D/head.html"
  echo "<style>"
  echo "/* biome-ignore-all lint: a throwaway static prototype, not app code */"
  cat "$D/shell.css"
  cat "$D/contacts.css"
  echo "</style>"
  cat "$D/body.html"
  echo "<script>"
  cat "$D/harness.js"
  cat "$D/data.js"
  cat "$D/surfaces.js"
  cat "$D/frames.js"
  cat "$D/calls.js"
  cat "$D/guide.js"
  echo "render();"
  echo "</script>"
  echo "</body>"
  echo "</html>"
} > "$OUT"
echo "built $OUT ($(wc -c < "$OUT") bytes)"
