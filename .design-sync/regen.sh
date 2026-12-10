#!/usr/bin/env bash
# Regenerate the design-sync generated inputs (reference storybook, compiled-css
# entry, tsc .d.ts tree). Run before the converter on every (re-)sync — this is
# cfg.buildCmd. Idempotent; safe to re-run. Adding/removing a *.stories.tsx also
# requires updating .design-sync/entry.tsx + cfg.titleMap by hand (see NOTES.md).
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"

MODS="ui/alert-dialog ui/avatar ui/badge ui/button ui/calendar ui/card ui/checkbox ui/chip ui/code-input ui/collection-header ui/command ui/complete-toggle ui/context-menu ui/date-field ui/detail-title ui/dialog ui/display-menu ui/drag-visuals ui/dropdown-menu ui/empty-state ui/eyebrow ui/feed ui/filter-bar ui/group-header ui/hover-card ui/icon ui/icon-button ui/input ui/input-otp ui/item-card ui/kbd ui/label ui/meta-count ui/nav-row ui/popover ui/progress ui/property-row ui/radio-group ui/reactions ui/resizable ui/row ui/scroll-area ui/segmented-control ui/select ui/separator ui/sheet ui/skeleton ui/slider ui/sonner ui/switch ui/tabs ui/tag-input ui/textarea ui/toolbar ui/tooltip ui/wait-orb notification-center tag-chip tag-picker workspace-switcher"

echo "[regen] 1/3 reference storybook -> .design-sync/sb-reference"
rm -rf .design-sync/sb-reference
./node_modules/.bin/storybook build -c .design-sync/sb-ref -o .design-sync/sb-reference >/dev/null 2>&1 || { echo "[regen] storybook build FAILED"; exit 1; }
test -s .design-sync/sb-reference/iframe.html || { echo "[regen] iframe.html missing"; exit 1; }

echo "[regen] 2/3 stable compiled css + dark-canvas override"
CSS=$(ls -S .design-sync/sb-reference/assets/*.css 2>/dev/null | head -1)
cp "$CSS" .design-sync/sb-reference/assets/_ds_compiled.css
cat >> .design-sync/sb-reference/assets/_ds_compiled.css <<'CSSEOF'

/* design-sync dark default canvas (overrides the preview template body{#fff}) */
html, body { background: var(--background) !important; color: var(--foreground); }
CSSEOF

echo "[regen] 3/3 tsc .d.ts tree -> .design-sync/ds-types (tsc may exit 2 on import.meta.env; emit still happens)"
rm -rf .design-sync/ds-types
./node_modules/.bin/tsc -p .design-sync/tsconfig.dts.json >/dev/null 2>&1
{ echo "// AUTO-GENERATED types index (re-exports the core components)."
  for m in $MODS; do echo "export * from \"./apps/app/src/components/$m\";"; done
} > .design-sync/ds-types/index.d.ts
N=$(find .design-sync/ds-types/apps/app/src/components -name '*.d.ts' 2>/dev/null | wc -l | tr -d ' ')
echo "[regen] done — $N component .d.ts emitted"
