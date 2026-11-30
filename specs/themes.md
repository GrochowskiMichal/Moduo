# Spec: Themes (Black, Dark, Light, tints, accents, contrast, zoom)

> Status: **Ready** · Owner: maciej · Plan and every decision: [.design/themes/REPLAN.md](../.design/themes/REPLAN.md) (calls 1–14, answered 2026-11-29) · Prototypes: [round-2.html](../.design/themes/prototypes/round-2.html) (https://claude.ai/artifact/BTo4BKNiJo1va213nMGkvf), [round-1.html](../.design/themes/prototypes/round-1.html) · Measurements: [.design/themes/research/measurements.md](../.design/themes/research/measurements.md)

## Scope

Moduo's only dark look (pure-black canvas, #090909 panels) is a full step darker than Linear and every mainstream app. This spec ships three surfaces: **Dark** (the new default, a little lighter than Linear), **Black** (the darker alternative, between today and Linear), and a tuned **Light**, plus "Match system". Personalization becomes a small, coherent model: tints and accents are each a row of presets plus a Custom hue picker, with lightness fixed by the surface so every choice stays readable. Contrast gets a High level that follows macOS. The retired text-size setting goes away; the desktop app gets zoom instead. Every choice routes through the existing tokens, so no module component changes.

## Product behavior & UX

### Surfaces

| Surface | Canvas | Panels | Menus, wells | Borders, hover fill | Text / secondary |
| --- | --- | --- | --- | --- | --- |
| **Dark** (default) | #0b0b0b (oklch 0.15) | #161616 (0.20, the brand's Reading black) | #1f1f1f (0.24) | #2a2a2a (0.285) | #fafafa / oklch 0.73 |
| **Black** | #000000 (0, the brand's Canvas black) | #0e0e0e (0.165) | #171717 (0.205) | #222222 (0.25) | #fafafa / oklch 0.72 |
| **Light** | #f3f3f3 (0.965) | #ffffff | wells oklch 0.975, menus #ffffff | #e3e3e3 (0.915) | oklch 0.18 / oklch 0.45 |

Frames: round-2 "Black, Dark, Light" view; Black 1 and Light 1 are the ratified looks (REPLAN calls 1a, 10a).

- **Match system:** a switch beside the surface choice. On, the app follows macOS (or the browser) live: Light by day, and at night the dark surface the user picked (Dark or Black; Dark if they had Light selected). Off (the default), the chosen surface stays.
- The hover, pressed, selected, hairline and raised-segment states keep their current recipe (translucent text colour or accent over the surface). On Light the selected tint is 18% instead of 13%, so "selected" never reads as "hover".

### Tints

- A row of ten swatches: **Neutral, Sand, Rust, Olive, Forest, Teal, Slate, Indigo, Plum, Custom** (REPLAN 13 follow-up). Neutral is the default.
- A tint is a hue and an amount; lightness comes from the surface. Presets are fixed points: Sand 70°, Rust 35°, Olive 115°, Forest 160°, Teal 195°, Slate 255°, Indigo 280°, Plum 320°, each at a tuned amount (0.5–0.6 of the range).
- **Custom** reveals two sliders, **Hue** (0–359, a hue gradient track) and **Amount** (0 to the cap). The app re-tints live while dragging.
- A tint colours canvas, panels, menus, wells, borders and secondary text on Black and Dark. On Light the panels and menus stay white; the tint shows in the canvas, wells, borders and secondary text, at about a third of the dark strength.

### Accents

- **Mono** (default), **Blue, Violet, Pink, Red, Amber, Green, Teal**, then **Custom**, which reveals one **Hue** slider (REPLAN 9a).
- Every accent, preset or custom, uses one lightness per surface type (dark surfaces 0.70, rising to 0.80 around yellow; Light 0.53) and the most vivid colour the screen can show at that lightness. Button text on an accent is dark or white, whichever reads better. Mono stays near-white on dark and near-black on Light.
- Pre-workspace screens (sign-in, setup, public pages) always use Mono, as today.

### Contrast

- **Contrast: Standard / High / Match system** (default Match system, which picks High when macOS "Increase contrast" or the browser's `prefers-contrast: more` is on).
- High makes borders stronger (+0.075 lightness on dark, −0.09 on Light), hairlines 16% instead of 10%, and secondary text brighter (0.80 on dark, 0.40 on Light). Primary text and accents don't change.

### Paper (e-ink, hidden) — REPLAN call 15a

- **What it is:** a mode for e-ink screens. White canvas, panels and menus; black text; borders at 45% black; secondary text #474747-ish (OKLCH 0.38); no hover fills; "pressed" and "current" as a 14% black fill plus bold; "selected" as a 2px black outline; tag chips outlined; no shadows and no scrim (dialogs and menus get a 2px black border); Mono accent (black button, white text). Tints and the accent choice are ignored while it's on. Prototype: `.design/themes/prototypes/eink.html`.
- **Motion:** while Paper is on, motion is reduced as if the Reduced motion preference were set (without changing that stored preference), and looping animations (spinners, pulses) stop and show a static icon, because each frame makes an e-ink panel flash.
- **Hidden:** it isn't in the Contrast row until it's on. It's turned on by opening Settings → Appearance with `?paper=on` in the address; from then on the Contrast row shows a fourth option, "Paper (e-ink)", so it can be turned off. It can't be detected automatically (an e-ink monitor reports itself as an ordinary display).
- **Per device:** Paper describes the screen, not the person, so it stays on the device that turned it on and doesn't sync. On that device it overrides the surface (Paper is always white) and Match system.
- **Not covered here:** places that carry meaning only through colour (project dots, tag colours, calendar event colours, status colours) turn grey on e-ink. Fixing those is accessibility work (WCAG 1.4.1) tracked separately; until it lands, Paper stays hidden.

### Zoom (desktop app)

- ⌘+ and ⌘− step through 67, 75, 80, 90, 100, 110, 125, 150, 175 and 200%; ⌘0 resets to 100%. The level is remembered on that device and restored at launch.
- **Settings → Appearance → Zoom**: the current percentage between − and + buttons, and Reset (shown only when not 100%). The row is desktop-only: in a browser the browser's own zoom and its own indicator do this.
- There is no text-size setting.

### Where the settings live

Appearance in Settings shows, in this order: Surface (Black, Dark, Light) with Match system; Tint; Contrast; Accent; then the existing Font, Density, Radius, Tabs rows; Zoom (desktop). Surface, Match system, tint, contrast and accent follow the user across devices; density, tabs and zoom stay on the device. Settings v2 (mini-project #1) owns the final placement and can move these rows; this spec builds them inside today's Appearance section so the feature works now.

### Moving existing accounts

All accounts open in Dark after the update (REPLAN 5a). An account on today's Light stays on Light. A tint carries over: Warm becomes Sand, Cool and Slate become Slate, Plum and Forest stay.

## Edge cases

- **First launch, nothing stored:** Dark, Neutral, Mono, Contrast Match system, Match system off, zoom 100%.
- **No flash at launch:** the stored surface paints before the app renders, in the browser (synchronous pre-paint, as today) and on desktop (the window background is set to the stored canvas before the webview shows; first-ever launch uses Dark's canvas).
- **An older desktop build syncs appearance:** it writes only theme, shade, accent, radius and font, which replaces the newer keys on the server. The new client reads those legacy keys too, so the user keeps their surface family and preset tint; a Custom tint or accent falls back to its nearest preset. Accepted: both founders run current builds and there are no outside users.
- **Unknown or invalid stored values** (a removed option, a bad hue) fall back to the default for that field only.
- **Match system flips while Settings is open:** the surface swatch shows the effective surface and Match system stays on; picking a surface by hand turns Match system off.
- **Custom accent on a strongly tinted surface of the same hue** (a blue accent on a blue tint at full amount): the tint amount cap keeps "selected" distinguishable; the selected row's hairline marks it in any case.
- **Custom accent near a status colour** (a red accent next to a red "overdue"): allowed. Status colours never come from the accent, so meaning is unaffected.
- **Scoped previews** (a swatch that previews another surface, tint or accent) render their own value without changing the app, as accent swatches do today.
- **Print** keeps its own light print styles; it does not follow the surface.
- **Zoom at the limits:** ⌘+ at 200% and ⌘− at 67% do nothing.
- **Paper on, then the user picks Black in the Surface row:** the surface choice is stored (and syncs as usual) but Paper keeps rendering white on this device until Paper is turned off; the Surface row shows a note "Paper is on for this screen".
- **Paper link opened on a device that's signed out:** the parameter is kept through sign-in and applied after.
- **Pilat** stays out of scope here (a font-picker cleanup); `textSize` and `data-text-size` are deleted.

## Acceptance criteria

- **AC1** — With nothing stored, the app opens in Dark: canvas #0b0b0b, panels #161616, menus #1f1f1f, borders #2a2a2a.
- **AC2** — Choosing Black shows a pure-black canvas with #0e0e0e panels; choosing Light shows #f3f3f3 canvas, white panels and #e3e3e3 borders. The change applies everywhere at once, without a reload.
- **AC3** — With Match system on, switching macOS between light and dark switches the app between Light and the user's chosen dark surface within a second, without a reload.
- **AC4** — The tint row offers Neutral, Sand, Rust, Olive, Forest, Teal, Slate, Indigo, Plum and Custom; Custom's Hue and Amount sliders re-tint the app live; on Light the panels stay white.
- **AC5** — The accent row offers Mono, Blue, Violet, Pink, Red, Amber, Green, Teal and Custom; Custom's Hue slider recolours buttons, focus rings and selections live, on all three surfaces.
- **AC6** — Every combination of surface, tint (any hue, any amount up to the cap), accent (any hue) and contrast keeps: secondary and tertiary text at 4.5:1 or more; button text at 4.5:1 or more; the focus ring at 3:1 or more against its panel; and "selected" visibly apart from "hover" and "pressed" (OKLab ΔE ≥ 0.024) on canvas, panels, menus and wells.
- **AC7** — Contrast: High strengthens borders, hairlines and secondary text; Match system turns High on when macOS "Increase contrast" is on, and off when it's off.
- **AC8** — Surface, Match system, tint, contrast and accent follow the user to another device; density, tabs and zoom don't.
- **AC9** — An account that had the old Black opens in Dark; old Light stays Light; old Warm, Cool, Slate, Plum and Forest map to Sand, Slate, Slate, Plum and Forest.
- **AC10** — In the desktop app, ⌘+, ⌘− and ⌘0 zoom the whole app in the listed steps; the level survives a restart; Settings shows it with −, + and Reset. In a browser there is no Zoom row.
- **AC11** — There is no text-size setting anywhere, and no `data-text-size` attribute on the page.
- **AC12** — Launching the desktop app or loading the web app shows the stored surface from the first frame (no black or white flash for the other surfaces).
- **AC13** — Sign-in, setup and public pages use the Mono accent on every surface.
- **AC14** — Every module's main screens (Home, Tasks, Notes, Calendar, Email, Contacts, Chat, Settings) render readably on Black, Dark and Light: no invisible text, no hard-coded black or white surface, status and event colours readable.
- **AC15** — Opening Settings → Appearance with `?paper=on` turns Paper on for this device only: every surface is white, text black, borders 45% black, no hover fill, selection a 2px outline, no shadows, motion reduced, spinners static. The Contrast row then shows "Paper (e-ink)" and turning it off restores the stored surface. Without the link the option never appears. Under a 16-grey quantisation every state (border, pressed, selected) stays at least two grey levels from its panel and secondary text stays at 7:1 or more.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `apps/app/src/lib/theme-model.test.ts` · "surface ladders match the ratified values" | AC1, AC2 | Dark, Black and Light resolve to the hex values in this spec. |
| `apps/app/src/lib/theme-model.test.ts` · "every combination passes the readability rules" | AC6 | Sweeps every surface × tint hue (every 15°) × two amounts × accent hue (every 5°) × contrast, on four surface types, and checks text, button, ring and selected-vs-hover thresholds. |
| `apps/app/src/lib/theme-model.test.ts` · "presets are points on the model" | AC4, AC5 | Each named tint and accent equals the model's output for its hue, so presets and Custom can't drift. |
| `apps/app/src/styles/tokens.test.ts` · "generated theme blocks match the model" | AC2, AC4, AC5 | The surface, tint-preset and accent-preset blocks in tokens.css byte-match what the model generates (drift guard). |
| `apps/app/src/styles/tokens.test.ts` · existing DS-1 suite, extended to `data-surface` and `data-contrast` scopes | AC6 | The state layer re-resolves inside every new scope. |
| `apps/app/src/lib/appearance.test.ts` · "defaults" | AC1, AC7 | Nothing stored gives Dark, Neutral, Mono, contrast Match system, Match system off. |
| `apps/app/src/lib/appearance.test.ts` · "migrates legacy values" | AC9 | Old theme/shade values map to the new surface and tint as listed; unknown values fall back per field. |
| `apps/app/src/lib/appearance.test.ts` · "syncs only the follow-me keys" | AC8 | The pushed subset holds surface, matchSystem, tint, tintHue, tintAmount, accent, accentHue, contrast, radius, font, and never density, tabs or zoom. |
| `apps/app/src/lib/appearance.test.ts` · "follows the system" | AC3, AC7 | With matchSystem on, a `prefers-color-scheme` change switches Light ↔ the chosen dark; with contrast system, a `prefers-contrast` change switches High. |
| `apps/app/src/lib/appearance.test.ts` · "custom hue sets root properties" | AC4, AC5 | Custom tint and accent write the hue/amount/chroma properties on `<html>` and nothing else. |
| `apps/app/src/lib/zoom.test.ts` · "steps, limits, persistence" | AC10 | ⌘+/⌘−/⌘0 walk the step list, stop at the ends and store the level per device. |
| `apps/app/src/features/settings/sections/appearance-section.test.tsx` · "rows and order" | AC2, AC4, AC5, AC7, AC10, AC11 | The section renders Surface + Match system, Tint, Contrast, Accent, Font, Density, Radius, Tabs, Zoom (desktop only), and no text-size row; Custom reveals its sliders. |
| `apps/app/src/styles/tokens.test.ts` · existing "keeps preWorkspace()'s scoped accent a data-accent wrapper", extended to a custom accent on `<html>` | AC13 | Pre-workspace routes stay inside the Mono wrapper, and a custom accent set on the page root doesn't leak into them. |
| `apps/app/src/lib/appearance.test.ts` · "pre-paint stamps the stored surface" (new file) | AC12 | The synchronous pre-paint sets `data-surface` before React mounts. |
| Manual (desktop) · launch on Light and on Black | AC12 | No flash of the wrong surface at launch. |
| `apps/app/src/lib/theme-model.test.ts` · "Paper survives 16 greys" | AC15 | Quantises Paper's panel, border, pressed, selected-outline and secondary-text colours to 16 grey levels and checks each pair is at least two levels apart and secondary text is 7:1 or more. |
| `apps/app/src/lib/appearance.test.ts` · "Paper is hidden, per device and overrides the surface" | AC15 | `?paper=on` sets the device key; it's never in the synced subset; with it on, `data-paper` is stamped and the rendered surface is white whatever the stored surface; off restores it. |
| `apps/app/src/features/settings/sections/appearance-section.test.tsx` · "Paper option appears only once on" | AC15 | The Contrast row has three options normally and a fourth, "Paper (e-ink)", only when the device key is set. |
| Playwright `tests/visual/themes.spec.ts` · screenshot each anchor page on Black, Dark, Light | AC14 | Home, Tasks, Notes, Calendar, Email, Contacts, Chat and Settings captured per surface; reviewed against the round-2 frames. |

## Assumptions & technical decisions

All are agent's choices unless noted; the product calls are Maciej's (REPLAN calls 1–15).

- **Paper's storage and entry (agent's choice, revisitable).** A per-device key in the appearance localStorage mirror (like density), never in the synced subset, because Paper describes the screen. Entry by `?paper=on` on Settings → Appearance, so it can be shared as a support link without a visible option. Rejected: a fourth synced contrast value (it would turn a person's normal laptop white too), and a hidden keyboard chord (undiscoverable even for support).

- **One theme model, `apps/app/src/lib/theme-model.ts`.** Pure functions: surface ladders, tint (hue, amount) → surface colours, accent (hue, mode) → fill + text colour, with sRGB gamut search. Used by the token generator, `appearance.ts` (custom values) and the tests. Rejected: hand-tuned values per preset (no Light versions, drift).
- **Tokens stay attribute-driven.** `data-surface=black|dark|light` (replaces `data-theme` for surfaces; `data-theme` is kept as `dark|light` derived from the surface, so existing `[data-theme="light"]` rules keep working), `data-tint=<preset>|custom`, `data-accent=<preset>|custom`, `data-contrast=standard|high`. Preset blocks are generated into a marked region of tokens.css by `bun run tokens:themes` (script in `scripts/design/`), checked by the drift test. Custom tint and accent set `--tint-h`, `--tint-c`, `--accent-h`, `--accent-c`, `--accent-l`, `--accent-on` on `<html>` from `applyAppearance` (CSS can't search the sRGB gamut). Rejected: a CSS-only `oklch()` with clipping (browsers clip per channel and shift hue).
- **Surface tokens compose:** each surface sets lightness steps (`--s-bg`, `--s-card`, `--s-pop`, `--s-well`, `--s-line`, `--s-muted`); the semantic tokens (`--background`, `--card`, …) are `oklch(var(--s-*) calc(var(--tint-c) * k) var(--tint-h))`, declared on every appearance scope like §5b so scoped previews re-resolve.
- **The §5b state layer is unchanged** except `--state-selected` reads `var(--sel-pct)` (13% dark, 18% Light). `--accent`, `--secondary`, `--border` keep their meaning (round 1's rule: never redefine them in place, only re-value them per surface).
- **Light status colours:** status and label colours get Light variants where they're used as text (success, warning, info, danger, presence; calendar event text). Decided in TH-3 by measuring each against the Light panels.
- **Appearance data:** no database migration. `user_preferences.appearance` is a jsonb domain; the client adds keys `surface`, `matchSystem`, `tint`, `tintHue`, `tintAmount`, `accentHue`, `contrast`, and keeps writing the legacy `theme` and `shade` (derived) so an older build still reads something sensible. Rejected: renaming `shade` values in place (an older build would `.catch()` them to its default and write that back).
- **Defaults:** Dark, Neutral, Mono, contrast Match system, Match system off. Agent's choice: Match system off because Maciej ratified Dark as the default (call 1); reconsider if most users turn it on.
- **Zoom:** `@tauri-apps/api` `getCurrentWebview().setZoom()` (needs the `core:webview:allow-set-webview-zoom` capability), keys handled in the app's key layer (reserved with mini-project #5), level in localStorage `moduo.zoom`. Web: no handler, the browser zooms. Rejected: CSS `zoom` on the root (breaks measurement in virtual lists and popovers).
- **Window background:** `tauri.conf.json` `backgroundColor` becomes Dark's canvas; at launch the app calls the window's `setBackgroundColor` with the stored canvas before showing it. A `theme-color` meta follows the surface on web.
- **Brand:** brand decision #39 gets a dated amendment: the app defaults to Dark (panels on the Reading black); brand surfaces keep the pure Canvas black (REPLAN 3a). Recorded in `.design/brand/DECISIONS.md` and `docs/decisions/brand.md`.
- **AGENTS.md:** "light-mode tuning" leaves the out-of-scope list (REPLAN 10a brought Light into scope).
- **Settings placement:** the rows are built in today's `AppearanceSection` so the feature works now; Settings v2 (#1) may move them. Rejected: waiting for Settings v2.

## Execution blocks

Blocks run in this order; each ends with `bun run verify`, the validator and before/after screenshots of the round-2 frames it touches.

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| 1 | **TH-1** Theme model + dark surfaces + tints | `theme-model.ts` and its sweep test; `tokens:themes` generator; tokens.css: `data-surface` black/dark (light stub keeps today's values), composed semantic tokens, tint presets + custom properties, `data-contrast=high`; `data-theme` derived; DS-1 suite extended; docs (DESIGN_SYSTEM theme section, decisions entry) | AC1, AC2 (dark), AC4 (dark), AC6 (dark), AC7 (tokens) | — |
| 2 | **TH-2** Accent model | Presets regenerated on the model (dark and light values), `data-accent=custom` + root properties, button text colour per accent, preWorkspace Mono check | AC5, AC6 (accents), AC13 | TH-1 |
| 3 | **TH-3** Light surface | Light ladder from the model, 18% selection, light tint behaviour (white panels), Light status/label/event colours, light shadows and raised plate checked, AGENTS.md scope line, screenshots of every anchor page on Light | AC2 (light), AC4 (light), AC6 (light), AC14 | TH-1, TH-2 |
| 4 | **TH-4** Appearance state, sync and system following | `appearance.ts` keys, defaults, legacy migration and legacy write-back, sync subset, `applyAppearance` root properties, `prefers-color-scheme` and `prefers-contrast` listeners, pre-paint, `theme-color` meta, Storybook toolbar, `textSize` deleted | AC1, AC3, AC7, AC8, AC9, AC11, AC12 (web) | TH-1, TH-2 |
| 5 | **TH-5** Appearance pickers | Settings → Appearance rows: Surface + Match system, Tint (10 swatches, Custom sliders), Contrast, Accent (9 swatches, Custom Hue slider), Zoom row (desktop); scoped swatch previews; brand amendment and decisions entries | AC2–AC5, AC7, AC10 (row), AC11 | TH-4 |
| 6 | **TH-6** Desktop zoom + launch colour | ⌘+ ⌘− ⌘0 with steps and persistence, webview zoom capability, window background at launch, `tauri.conf.json` | AC10, AC12 (desktop) | TH-4 |
| 7 | **TH-7** Cross-module visual pass | Playwright screenshots of every anchor page on Black, Dark, Light (standard and High); fixes for any surface that bypasses tokens; findings logged in `docs/gotchas/design-system.md` | AC14 | TH-3, TH-5 |
| 8 | **TH-8** Paper (e-ink, hidden) | `data-paper` token block on the Light ladder (state-layer overrides, outlines, no shadows or scrim, Mono), reduced motion and static spinners under `data-paper`, the per-device key and `?paper=on` entry, the fourth Contrast option shown only when on, the 16-grey test, Playwright shots of Tasks and Calendar under Paper | AC15 | TH-3, TH-4, TH-5 |

## Out of scope

- A Dim surface, a second Light level, named theme presets (call 11), shareable themes, a saturation slider for accents (call 9), and theme commands or shortcuts outside Settings (call 12c).
- Re-shooting the onboarding welcome screenshots for each surface (mini-project #3 owns them).
- Settings v2's final layout (mini-project #1).
- Mobile and tablet layouts.
- Removing Pilat from the font picker (logged under Found in REPLAN).
- Giving colour-only cues (project dots, tag and event colours, status) a non-colour mark. That's accessibility work Paper depends on before it becomes visible; it needs its own spec.
- Making Paper visible in the picker, and colour e-ink (Kaleido) tuning.

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are filled and unambiguous.
- [x] **Every acceptance criterion has at least one test** with its plain-English note.
- [x] **Open questions is empty.**
- [x] **Data model is named and Supabase-first:** appearance stays in `user_preferences.appearance` (jsonb); no migration.
- [x] Module feature checklist: not a module (app-wide appearance); no spine wiring, MCP tools or widget.
- [x] **Execution blocks** are decomposed, sequenced and context-sized.
- [x] **Design constraints acknowledged:** tokens only (the generator writes tokens.css; components don't change), shadcn-wrapped primitives for the pickers, DESIGN_RULES R1–R10.
- [x] **Manual-test surfaces identified:** Settings → Appearance (each row), switching macOS appearance and Increase contrast, desktop launch on Light and Black, ⌘+ ⌘− ⌘0.

**Ready to execute.**

## Open questions

- [ ] (none)
