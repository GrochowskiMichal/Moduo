#!/usr/bin/env bash
# NT-16 Gate A: the native app's release binary size, and the Tauri bundle's when one is built.
# Builds `cargo build --release -p moduo-app`; never builds Tauri (`bun run build:desktop` does).
# Run from anywhere: scripts/native/perf-sizes.sh
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
native="$root/apps/native"

(cd "$native" && cargo build --release -p moduo-app)

size() { # path -> "<bytes> bytes (<MB> MB)"
  local kb bytes
  if [ -d "$1" ]; then
    kb=$(du -sk "$1" | cut -f1)
    bytes=$((kb * 1024))
  else
    bytes=$(stat -f %z "$1" 2>/dev/null || stat -c %s "$1")
  fi
  awk -v b="$bytes" 'BEGIN { printf "%d bytes (%.1f MB)", b, b / 1048576 }'
}

bin="$native/target/release/moduo-app"
echo "native binary  $(size "$bin")  $bin"

found=0
for dir in "$root/apps/desktop/src-tauri/target/release" "$root/target/release" "$root/apps/desktop/target/release"; do
  for app in "$dir"/bundle/macos/*.app; do
    [ -d "$app" ] || continue
    found=1
    echo "tauri bundle   $(size "$app")  $app"
    for exe in "$app"/Contents/MacOS/*; do
      [ -f "$exe" ] && echo "tauri binary   $(size "$exe")  $exe"
    done
  done
  for dmg in "$dir"/bundle/dmg/*.dmg; do
    [ -f "$dmg" ] && echo "tauri dmg      $(size "$dmg")  $dmg"
  done
done
[ "$found" = 1 ] || echo "tauri bundle   none found (build one with: bun run build:desktop)"
