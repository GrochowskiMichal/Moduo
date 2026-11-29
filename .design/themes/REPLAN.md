# Themes: a lighter default dark, plus personalization

## Status (re-entry point)

- **Phase:** round 1 of calls sent 2026-11-29. Nothing built. Read-only until Maciej ratifies.
- **Open:** calls 1–12 below, all unanswered.
- **Prototype:** [round-1.html](./prototypes/round-1.html), published as artifact `TMVjUeq8MtPWLas9jtzbYx` (https://claude.ai/artifact/TMVjUeq8MtPWLas9jtzbYx). The real 3×3 shell in four lightness steps × six tints × two contrast levels × eight accents × three densities, with a "Compare lightness" 4-up view and the measured ladder chart.
- **Evidence:** [research/measurements.md](./research/measurements.md) (competitor values, sources, confidence) and §2 below.
- **Branch:** `t/maciej/themes-replan` off `origin/maciej` e566e71ef.
- **Seams:** #1 Settings hosts the pickers; #3 login/onboarding (pre-workspace surfaces, welcome images); #5 command registry (theme commands); #7 nav layout is a sibling axis; #8 widgets and #2 dock render through these tokens. See §6.
- **Next:** record answers under each call, then round 2 (only what answers open), then the spec and blocks.

## 1. Where themes stand today (audit)

- **Mechanism.** `<html>` carries `data-theme` (dark, light), `data-shade` (black, warm, cool, slate, plum, forest), `data-accent` (8, mono default), `data-density` (3), `data-radius` (3) and `data-font` (7). `apps/app/src/lib/appearance.ts` stamps them, mirrors them to localStorage for a flash-free first paint and syncs theme, shade, accent, radius and font through `user_preferences`. Density and module navigation stay per device.
- **Surface ladder (dark, default "Black").** Canvas `#000000` (OKLCH L 0), panel cards `#090909` (0.14), popover and wells `#121212` (0.18), border, hover fill and secondary `#1b1b1b` (0.22). Text `#fafafa`, secondary `#a4a4a4` (8.0:1 on the panel).
- **The tinted shades are already a lighter theme.** Every tinted preset lifts the ladder to canvas 0.13, panel 0.185, popover 0.225, border 0.27. That is Linear's level. Today the only way to get a lighter Moduo is to also take a hue.
- **The state layer is lightness-proof.** Hover, active, selected, hairline, tag chip, raised segment, subtle text and scrollbars are translucent foreground or accent over whatever surface they sit on (tokens.css §5b). A new lightness needs only new surface values; no component changes.
- **Token discipline is high.** `lint:tw` is clean. Raw colour outside tokens: 88 hex literals, 80 of them in mindmap (out of the product), the rest in data (calendar colours, capture grammar); 6 inline colour functions, 1 `bg-black/45` (mindmap). Nothing in a shell surface bypasses tokens.
- **Black hard-coded outside tokens** (each needs a change if the default moves):
  - Tauri `backgroundColor: "#000000"` (apps/desktop/src-tauri/tauri.conf.json): the window flashes black before the first paint.
  - `apps/app/public/welcome/tasks-*.jpg`: onboarding screenshots baked in Black.
  - No `theme-color` meta in `index.html` (fine today, worth adding with a lighter default).
- **Retired or stale axes.** `textSize` is still typed and stamped (`data-text-size`) but inert since 2026-06-13. `pilat` is still in the font list although the brand made Geist the only face.

## 2. Measurements (summary; full table in research/measurements.md)

OKLCH lightness, measured live in Chrome on 2026-11-29 or read from each app's shipped CSS or token files.

| App | Canvas | Main panel | Raised | Border | Text / secondary on panel |
|---|---|---|---|---|---|
| **Moduo Black (today)** | #000000 · 0.000 | #090909 · 0.140 | #121212 · 0.182 | #1b1b1b · 0.222 | 19.1 / 8.0 |
| Discord Onyx | #000000 · 0.000 | #101013 message pane · 0.174 | #17181b · 0.209 | #2a2a2d · 0.286 | 12.9 / 5.0 |
| **Linear (app, live)** | #09090a · 0.140 | #121213 · 0.183 | #1a1a1b · 0.218 | #232426 · 0.260 | 18.7 (#fff) / 6.3 |
| GitHub dark | #0d1117 page · 0.176 | #151b23 sidebar · 0.220 | — | #3d444d · 0.384 | 15.9 / 5.9 |
| Slack (dark) | #0d0f0e · 0.166 | #1a1d21 · 0.229 | — | #35373b · 0.336 | 11.2 / 7.4 |
| Discord Dark (default) | #121214 · 0.183 | #222327 message pane · 0.257 (home #1a1a1e) | #28282d · 0.279 | #29292e · 0.283 | 13.7 / 5.4 |
| Notion | #202020 sidebar · 0.244 | #191919 page · 0.213 | #252525 · 0.264 | #383836 · 0.340 | 15.3 / 7.5 |
| Figma editor | #1b1b1b · 0.222 | #212121 · 0.248 | #292929 · 0.281 | #353535 · 0.329 | 14.8 / — |
| macOS 27 dark | #1e1e1e · 0.235 | #1e1e1e · 0.235 | #282828 · 0.277 | #393939 · 0.345 | — |
| Superhuman (Origin) | #1f1e1d · 0.236 | #292827 · 0.278 | #383735 · 0.337 | #474543 · 0.392 | 14.7 / 7.8 |
| GitHub dimmed | #212830 · 0.274 | #262c36 · 0.292 | #2a313c · 0.311 | #3d444d · 0.384 | 9.7 / 4.8 |
| Discord Ash | #2c2d32 · 0.298 | #393a41 message pane · 0.350 | #3c3d45 | #3c3d44 · 0.362 | 9.9 / 3.9 |

Raycast is black at 40% over the macOS blur, so it has no single hex. Arc and Things publish nothing measurable (Arc's colours are the user's own gradient).

What it says:
- **Moduo is one full step darker than Linear.** Moduo's panels (#090909) sit where Linear's *canvas and sidebar* sit; Linear's main panel is #121213. Maciej's read is right, and it's measurable.
- **Three bands.** Near-black (Linear, GitHub, Slack: panels 0.18–0.23), neutral #19–#23 (Notion, Figma, macOS, Discord's default Dark: 0.21–0.26), mid-grey (Superhuman, GitHub dimmed, Discord Ash: 0.28–0.35). Only Discord Onyx and Raycast (black over macOS blur) are as dark as Moduo Black.
- **Moduo's text isn't the outlier.** Linear's primary text is pure white (18.7:1). Moduo's secondary text is the strongest of the set (8.0:1).
- **Steps between surfaces** run 0.04–0.08 L in every app. Moduo's ladder already uses 0.04–0.08; only the starting point is low.

## 3. Candidates (in the prototype)

All four use today's token structure; only the surface values change. Each passes the repo's invariants (the DS-1 method): adjacent state steps ΔE(OKLab) ≥ 0.024 on card, canvas, popover and wells; subtle text ≥ 4.5:1; presence green ≥ 3:1 (worst 7.5:1).

| Step | Canvas | Panel | Popover / wells | Border, hover fill | Anchor |
|---|---|---|---|---|---|
| Black (today) | #000000 (0) | #090909 (0.14) | #121212 (0.18) | #1b1b1b (0.22) | Discord Onyx |
| Dark − | #070707 (0.13) | #131313 (0.185) | #1c1c1c (0.225) | #262626 (0.27) | Linear; today's tint lightness |
| **Dark (proposed default)** | #0b0b0b (0.15) | #161616 (0.20) | #1f1f1f (0.24) | #2a2a2a (0.285) | panel = the brand's "Reading" black (DECISIONS #37) |
| Dim | #161616 (0.20) | #202020 (0.245) | #292929 (0.28) | #343434 (0.325) | Notion, Figma, macOS |

High contrast (any step): borders +0.075 L, hairlines 16% instead of 10%, secondary text 0.80 L (9.7:1 on Dark). Primary text stays #fafafa: pure white made "selected" too close to "active" on the mono accent.

The full sweep, every surface × tint × contrast × accent × surface type (1,152 cases), passes; worst state step ΔE 0.0249 (Black + Cool, teal accent, menu), worst subtle text 5.2:1 (Dim + Warm, menu).

## 4. Round 1 calls

### 1. Which lightness becomes the default dark?

Today's Black stays as an option either way (your words). Open the prototype on "Compare lightness" to see all four on the same task list.
- a) **Dark −**: an exact Linear match (panel #131313). It's also where today's tinted shades sit.
- b) **Dark**: a hair lighter than Linear (panel #161616), on the brand's existing "Reading" black (oklch 0.20). Still in the near-black band, so Moduo stays a dark app, not a grey one.
- c) **Dim**: the level of Notion, macOS and Discord's default Dark (panel #202020). Softest for long reading; reads grey next to Linear.

a and b are close (you may barely tell them apart in the compare view), so a vs b is really "match Linear" vs "use the brand's Reading black"; c is the genuinely different option.

**Recommendation: b.** It answers "slightly less dark" without leaving the near-black band, and it reuses a black the brand already named instead of inventing one.

### 2. How many lightness steps ship?

- a) Two: Black and Dark.
- b) **Three: Black, Dark and Dim.** One for each band people come from (Discord Onyx, Linear, Notion and macOS).
- c) Four: add Dark − between Black and Dark.

**Recommendation: b.** Three steps cover the measured range with clear jumps; four puts two steps too close to tell apart (0.185 vs 0.20).

### 3. Does a lighter app default fit "black is the brand's home"?

Brand decisions #37 and #39 name two blacks, Canvas (pure) and Reading (oklch 0.2), and say black is the brand's home. The 2026-07-27 design decision says the app's look is "black + gray + white" and pre-workspace screens are always monochrome.
- a) **The app defaults to Dark; the brand keeps pure-black Canvas** for the landing page, OG images, social and decks. Dark's panels are the brand's Reading black, so the app still uses the brand's blacks. Record it as an amendment to #39.
- b) The app keeps Black as the default; Dark is opt-in.
- c) Everything, the brand included, moves lighter.

**Recommendation: a.** Monochrome is kept (no hue enters); only which brand black carries the panels changes.

### 4. Lightness and tint: one row or two?

Today "Shade" mixes them: Black is the dark one, and every tint is also the lighter one.
- a) **Two rows: Surface (Black, Dark, Dim) and Tint (Neutral, Warm, Cool, Slate, Plum, Forest).** Every tint works at every lightness. On Black the canvas stays pure black and only the panels take the tint (Discord Onyx's model). 18 looks from 9 swatches. Try it in the prototype.
- b) One row of eight: Black, Dark, Dim, Warm, Cool, Slate, Plum, Forest. Tints stay at one lightness.
- c) Keep today's row and only add Dark and Dim to it.

**Recommendation: a.** Two short rows are fewer decisions than one long mixed row, and nobody has to take a hue to get a lighter app. Today's tint users land on Tint + Dark, a touch lighter than now (0.185 → 0.20).

### 5. Who moves to the new default?

The app stores "black" for everyone, chosen or not, so it can't tell your choice from the old default.
- a) **Everyone moves to Dark, without a notice.** Black is one click away in Settings.
- b) Existing accounts stay on Black; only new accounts get Dark.
- c) Everyone moves, with a one-time "New default theme" notice.

**Recommendation: a.** The alpha is small (I haven't counted accounts), the quiet-UI rule argues against a notice, and you'll set Black yourself.

### 6. A contrast setting?

- a) **Contrast: Standard or High,** and High switches on by itself when macOS "Increase contrast" is on (the user can still override it). High = stronger borders and hairlines and brighter secondary text. Try it in the prototype.
- b) Only follow the OS setting; no picker.
- c) Not now.

**Recommendation: a.** It's cheap (token values only), it's an accessibility win, and it gives anyone who finds the lighter default too soft a way to sharpen it.

### 7. Primary text brightness

Moduo's text is #fafafa (17.3:1 on Dark). Linear uses pure white; Discord and Slack soften to #d4–#e3, which reads calmer on lighter greys but less crisp.
- a) **Keep #fafafa on every step.**
- b) Soften to about #ececec on Dark and Dim only.

**Recommendation: a.** The measurements show Moduo isn't brighter than Linear, and High contrast (call 6) covers the opposite need.

### 8. Bring text size back as its own setting?

Retired 2026-06-13: "density is the size axis". But density changes rows, controls and icons, not type: body text stays 14 px at every density, while Linear's sidebar and list text measured 13 px (12 px for meta). So the densest Moduo still reads larger than Linear, the gap you raised in June.
- a) **Add Text size: Small (13), Default (14), Large (15),** independent of density and per device.
- b) Keep density as the only size axis, and make Dense also drop body text to 13.
- c) Keep today's behaviour.

**Recommendation: a.** It closes the Linear gap for people who want it without making Dense cramped for those who only want tighter rows. (This is a Settings #1 seam: the row would sit under Type.)

### 9. Accent: keep the eight presets, or add a custom colour?

- a) **Keep the eight presets, mono default.** Each is tuned to stay readable as a fill and a selection tint on every lightness.
- b) Add a custom hue picker (Linear's custom theme does this).

**Recommendation: a** for now: a free hue can fail contrast on Dim or with High contrast, and nobody has asked for it yet.

### 10. Light themes in this project?

AGENTS.md puts light-mode tuning out of scope.
- a) **No. Dark only now; light gets its own project later.**
- b) Add a "System" option now that follows the OS between today's (untuned) light and the dark default.
- c) Tune light now (changes the AGENTS.md scope).

**Recommendation: a.** Offering System would ship the untuned light theme to anyone whose Mac switches at sunset.

### 11. Named theme presets?

- a) **Knobs only** (Surface, Tint, Contrast, Accent, Text size, Density, Radius, Font).
- b) Knobs plus four to six named presets that set several knobs at once ("Midnight" = Black + Cool + blue accent).
- c) Shareable custom themes (Linear, Slack).

**Recommendation: a** now, b later if people ask: presets add a second way to reach the same result.

### 12. Switching themes outside Settings

- a) **Command palette entries only:** "Switch to Black / Dark / Dim", "Toggle high contrast" (registered through #5's command registry, no default keys).
- b) Also a quick switch in the avatar menu in the top bar.
- c) Settings only.

**Recommendation: a.** Fast for keyboard users, no new chrome.

## 5. Agent's choices (technical; recorded, not asked)

- **Data model** (verify before the spec: how `prefs-sync.ts` merges an older client's write, so it can't drop the new keys). A new synced key `surface: black | dark | dim` and a synced `contrast: standard | high | system`. `shade` keeps its values, with `black` meaning "no tint", so an older desktop build that reads a new account doesn't hit an unknown value and fall back. Rejected: renaming `black` to `neutral` (an older client would `.catch()` it to the default and could write it back).
- **Tokens.** Surface blocks set lightness steps (`--s-bg`, `--s-card`, `--s-pop`, `--s-line`); tint blocks set `--tint-h` and `--tint-c`; the semantic tokens compose `oklch(var(--s-card) calc(var(--tint-c) * k) var(--tint-h))`, declared on every appearance scope like §5b. Rejected: 18 hand-written blocks (3 × 6 drift).
- **First paint.** Tauri's `backgroundColor` and a new `theme-color` meta follow the default canvas; `main.tsx` already stamps the stored attributes before React mounts.
- **Verification.** Extend `tokens.test.ts`'s DS-1 sweep to every surface × tint × contrast × accent.

## 6. Seams with the other mini-projects

- **#1 Settings:** Appearance → Color gets Surface (3), Tint (6), Contrast (2 + "Match system"), Accent (8); Type gets Text size if call 8 is a. Surface, tint, contrast and accent sync; text size and density stay per device.
- **Top bar:** develop has dropped the Moduo mark from the app's top bar (Mike, 2026-11-26, brand.md); the prototype follows develop.
- **#3 Login and onboarding:** pre-workspace screens are "always monochrome" (2026-07-27). Do they follow the Dark default? The welcome screenshots are baked in Black and need re-shooting after call 1. An onboarding "pick a look" step is possible but not proposed.
- **#5 Command registry:** register the theme commands of call 12.
- **#7 Nav layout:** another Appearance axis. Any new surface it adds must use `--background` and `--card`, never a literal.
- **#8 Widgets, #2 dock:** render through `--card`, `--popover` and the state layer; check on Black, Dark and Dim.

## 7. Found (not needed for this project)

- `pilat` is still in the font picker although the brand made Geist the only face.
- `textSize` is typed and stamped but inert (call 8 either revives or removes it).
- Mindmap carries about 80 raw hex values (module is out of the product).
- The shade picker's description says "Black is the classic pure-black look"; it changes with call 4.
