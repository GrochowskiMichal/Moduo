# Dark-theme measurements (2026-11-29)

How the numbers were taken, so a later round can redo them.

## Method

- **Live apps (high confidence):** opened in Chrome while signed in, then read with JS: the resolved CSS custom properties of the app's theme, and the computed background of the element under five fixed screen points (sidebar, main, top, right), walking up through translucent layers. Colours were resolved to sRGB hex through a 1×1 canvas. Nothing was clicked or changed. Discord's Ash and Dark were read by swapping the theme class on `<html>` for a moment (the account is on Onyx) and restoring it.
- **Shipped CSS or token files (high):** fetched by a research subagent: GitHub `@primer/primitives@11.10.0` (`dark.css`, `dark-dimmed.css`), Notion `_assets/*.css` (`.notion-dark-theme`), Superhuman `style.page.*.css` (`[data-origin-mode=dark]`), Figma `fpl-tokens-v2-color-*.css`, Discord `assets/*.css` (2025 refresh, `--neutral-N` resolved). macOS from AppKit `NSColor` under `.darkAqua` on this Mac (27.2).
- **Lightness** is OKLCH L from the hex; **contrast** is WCAG 2 relative luminance. The script is [ladder-check.ts](./ladder-check.ts).

## Raw values

| App | Role | Hex | Source | Confidence |
|---|---|---|---|---|
| Linear app | sidebar / canvas | #09090a | live `--bg-sidebar-color` | high |
| | main panel | #121213 | live `--color-bg-primary` | high |
| | bg secondary / tertiary / quaternary | #161617 / #17181a / #1a1a1b | live | high |
| | borders 1 / 2 / 3 | #1a1b1d / #232426 / #28282b | live | high |
| | text 1 / 2 / 3 / 4 | #ffffff / #e3e4e6 / #959597 / #565759 | live | high |
| Notion | page / sidebar / popover | #191919 / #202020 / #252525 | live + `.notion-dark-theme` | high |
| | borders | #383836, #2c2c2b, rgba(255,255,235,.10) | live | high |
| | text 1 / 2 / 3 | #f0efed / #ada9a3 (#bcbab6 most used) / #7d7a75 | live + CSS | high |
| Slack | rail / sidebar / main | #0d0f0e / #111214 at 60% over the rail / #1a1d21 | live | high (rail and sidebar follow the workspace theme: medium) |
| | border | rgba(123,123,129,.30) | live | high |
| | text | #f8f8f8 / #d1d2d3 / #ababad | live | high |
| Discord Onyx (`theme-midnight`) | base / surfaces high, higher, highest | #000000 / #0a0a0c, #121214, #17181b; chat #101013 | live vars; chat from CSS | high |
| Discord Dark (`theme-darker`) | base lowest / lower / low / surfaces | #121214 / #1a1a1e / #202024 / #242429, #28282d, #2c2d32 | live vars | high |
| Discord Ash (`theme-dark`) | base lowest / lower / low / surfaces | #2c2d32 / #323339 / #36373e / #393a41, #3c3d45, #3f4048 | live vars | high |
| Discord message pane | Onyx / Dark / Ash | #101013 / #222327 / #393a41 (`--chat-background-default`; the Friends home pane is #000000 / #1a1a1e / #323339) | live, checked 2026-11-29 | high |
| Discord (all) | borders, mod fills | #97979f at 12% / 20% / 44% | live | high |
| GitHub dark | page / muted / inset / border | #0d1117 / #151b23 / #010409 / #3d444d | live Primer vars | high |
| | text 1 / 2 | #f0f6fc / #9198a1 | live | high |
| GitHub dimmed | page / muted / overlay / border | #212830 / #262c36 / #2a313c / #3d444d | Primer token file | high |
| Superhuman (Origin dark) | canvas / panel / raised / border | #1f1e1d / #292827 / #383735 / #474543 | shipped CSS | high |
| Figma editor | UI / recessed / hover / menu | #212121 / #1b1b1b / #292929 / #353535 | shipped CSS | high |
| macOS 27 dark | window / underPage / separator | #1e1e1e / #282828 / #ffffff1f | AppKit | high |
| Raycast Dark | all surfaces | #000 at 40% over macOS blur | reverse-engineered theme dump | medium |
| Arc, Things 3 | — | nothing published or extractable | — | — |

Superhuman's web app wasn't signed in, so its values come only from its CSS.

## Light themes (measured live 2026-11-29)

| App | Canvas / sidebar | Main panel | Border | Text 1 / 2 | Source |
|---|---|---|---|---|---|
| Linear | #efeff0 | #f9f9fa | #e2e2e2 | — | live splash vars |
| Notion | #f9f8f7 | #ffffff | #e6e5e3 | #2c2c2b / #7d7a75 (3rd #a19e99) | live `.notion-light-theme` vars |
| GitHub | #f6f8fa | #ffffff | #d1d9e0 | #1f2328 / #59636e | live Primer vars |
| Discord | #f3f3f4 frame, #fbfbfb sidebar | #ffffff | #97979e at 28% | #2e2e34 / #6c6d76 | live vars (`theme-light`) |
| macOS 27 | #f6f6f6 underPage | #ffffff window | black at 10% | black at 85% / 50% | AppKit on this Mac |
