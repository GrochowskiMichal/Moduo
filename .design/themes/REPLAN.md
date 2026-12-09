# Themes: a lighter default dark, plus personalization

## Status (re-entry point)

- **Phase:** planning done 2026-11-29. Spec: `specs/themes.md` (removed 2026-12-09; in git history) (Ready, blocks TH-1…TH-7). All seven blocks merged into maciej: TH-1 #984, TH-2 #1087, TH-3 #1102, TH-4 #1106, TH-5 #1108, TH-6 #1114, TH-7 #1116. Alpha pass (calls 16–31) built 2026-12-08 on `t/maciej/themes-polish`.
- **Decided:** Dark is the default (panel #161616); a lighter Black stays as the darker alternative; the surfaces are Black, Dark and Light; brand keeps pure-black Canvas (3a); everyone moves to Dark (5a); Contrast Standard/High following macOS (6a); text stays #fafafa (7a); no named presets (11a); no theme switch outside Settings (12c).
- **Also decided (round 2):** Black = pure canvas + #0e0e0e panels (1a); tints = presets + Custom Hue/Amount (4a); accents = 8 presets + Custom Hue (9a); one Light, white panels (10a); Zoom row + keys (14a).
- **Also decided:** 13 follow-up = eight tints (Maciej, "Eight tints, write spec").
- **Parked:** call 15, an e-ink "Paper" mode, until after launch and market research ([eink.html](./prototypes/eink.html), https://claude.ai/artifact/8TDs3ny1YhspnM3sL77ZUC). **Open:** nothing.
- **Building:** TH-2…TH-7 run as nested sessions from the themes session (Maciej, 2026-12-01: "go through all tasks in nested sessions and finish this"). Order: TH-2, then TH-3 and TH-4 side by side, TH-6, TH-5, TH-7. Focus ring drawn at full strength in TH-2 (Maciej, in the TH-1 session).
- **Prototypes:** round 2 = [round-2.html](./prototypes/round-2.html), artifact https://claude.ai/artifact/BTo4BKNiJo1va213nMGkvf (Compare Black, Black/Dark/Light, preset + custom tint and accent with live checks). Round 1 = [round-1.html](./prototypes/round-1.html), https://claude.ai/artifact/TMVjUeq8MtPWLas9jtzbYx.
- **Evidence:** [research/measurements.md](./research/measurements.md), §2 and §4b below.
- **Branch:** `t/maciej/themes-replan` off `origin/maciej` e566e71ef.
- **Scope change:** call 10 brings light themes into this project, which AGENTS.md lists as out of scope ("light-mode tuning"). The AGENTS.md line needs an edit when this lands.
- **Seams:** #1 Settings hosts the pickers and must wait for calls 4 and 9; #3 login/onboarding; #5 keymap (⌘+ ⌘− ⌘0 for zoom); #7 nav layout; #8 widgets and #2 dock render through these tokens. See §6.
- **TH-2 focus on filled controls (2026-12-01):** the full outer ring plus a 2px inner gap in the panel colour on filled controls (primary and destructive buttons and badges, a checked checkbox or switch, the done toggle, the selected calendar day); option A of [th-2-focus-options.png](./screenshots/th-2-focus-options.png). Agent's choice, deferred to Maciej: it keeps his full-strength ring and makes it visible on filled controls; rejected B (grows controls 4px, breaks the no ring-offset rule) and C (focus invisible on primary buttons). Confirmed for building, revisitable.
- **From TH-2, settled by calls 21 and 22 (2026-12-08):** bare text fields have no focus mark (the caret is the mark); a field's focus edge is `border-ring` at full strength.
- **TH-7 (2026-12-01, PR #1116):** the cross-module visual pass. `scripts/agent/e2e.sh --project=themes` shoots every anchor page on Black, Dark and Light at both contrasts from a seeded workspace and fails on invisible text or a hard-coded surface; review grid [th-7-grid-standard.jpg](./screenshots/th-7-grid-standard.jpg) and [th-7-grid-high.jpg](./screenshots/th-7-grid-high.jpg). Fixed and logged findings: [docs/gotchas/design-system.md](../../docs/gotchas/design-system.md).
- **Alpha pass calls 16–31 (Maciej, 2026-12-08: "All recs", the last pass before alpha):** 16 the off Switch track is a new `--control-track` token at 3:1; 17 the Eyebrow's quiet tones move to the tertiary level; 18 `--warning-text` (and, the agent's choice, `--danger-text`) for status words on their own wash; 19 selected-row secondary text left; 20 Mono's Light selection kept at 18% (12% fails the selected-vs-pressed floor; 16% offered as call 32); 21 full-strength field focus edge; 22 no ring on frameless fields; 23 focus option A kept; 24 inner gap on accent swatches; 25 zoom keys on the shortcut sheet, desktop only; 26 email body stays white; 27 Mail's flush layout goes to Mail v4; 28 NATIVE_API 4 noted; 29 no security scan or ultra review; 30 sync maciej → develop; 31 window colour latest-wins, no cloud snap mid-drag, Storybook alias left until the auth-onboarding PRs land. Decisions: `docs/decisions/design-system.md` 2026-12-08; findings: `docs/gotchas/design-system.md`.
- **Next:** nothing in this project. Call 32 built (Mono selects at 16% on Light). Call 33 closed: the dark destructive button already sets near-black text (about 5.9:1), so the logged 3.31:1 measured white text nothing uses; Maciej kept it as it is.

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

## 4. Round 1 calls (answered 2026-11-29)

### 1. Which lightness becomes the default dark?

Today's Black stays as an option either way (your words). Open the prototype on "Compare lightness" to see all four on the same task list.
- a) **Dark −**: an exact Linear match (panel #131313). It's also where today's tinted shades sit.
- b) **Dark**: a hair lighter than Linear (panel #161616), on the brand's existing "Reading" black (oklch 0.20). Still in the near-black band, so Moduo stays a dark app, not a grey one.
- c) **Dim**: the level of Notion, macOS and Discord's default Dark (panel #202020). Softest for long reading; reads grey next to Linear.

a and b are close (you may barely tell them apart in the compare view), so a vs b is really "match Linear" vs "use the brand's Reading black"; c is the genuinely different option.

**Recommendation: b.** It answers "slightly less dark" without leaving the near-black band, and it reuses a black the brand already named instead of inventing one.

**Answer (Maciej, 2026-11-29):** "something between today and linear level should be the darker, alternative theme. Closer to linear level than today, but still a bit darker than linear. the proposed default works well for me as the default. notion/macos is too bright for me and I don't think we should add it, but it could also be another theme for those that like something like that if you think it adds value (but I don't think it does)." → Dark (b) is the default. Black is re-tuned; re-asked in round 2 under this number.

### 2. How many lightness steps ship?

- a) Two: Black and Dark.
- b) **Three: Black, Dark and Dim.** One for each band people come from (Discord Onyx, Linear, Notion and macOS).
- c) Four: add Dark − between Black and Dark.

**Recommendation: b.** Three steps cover the measured range with clear jumps; four puts two steps too close to tell apart (0.185 vs 0.20).

**Answer (Maciej, 2026-11-29):** "black (between linear and today) and dark are in, and the dim version only if valuable enough to maintain." → **Agent's choice, deferred to by Maciej (confirmed for building, may be reconsidered):** Dim is dropped. Why: Light now covers people who want less dark, and a third dark step is another ladder to test on every change. Rejected: shipping Dim as a niche option.

### 3. Does a lighter app default fit "black is the brand's home"?

Brand decisions #37 and #39 name two blacks, Canvas (pure) and Reading (oklch 0.2), and say black is the brand's home. The 2026-07-27 design decision says the app's look is "black + gray + white" and pre-workspace screens are always monochrome.
- a) **The app defaults to Dark; the brand keeps pure-black Canvas** for the landing page, OG images, social and decks. Dark's panels are the brand's Reading black, so the app still uses the brand's blacks. Record it as an amendment to #39.
- b) The app keeps Black as the default; Dark is opt-in.
- c) Everything, the brand included, moves lighter.

**Recommendation: a.** Monochrome is kept (no hue enters); only which brand black carries the panels changes.

**Answer (Maciej, 2026-11-29):** "a".

### 4. Lightness and tint: one row or two?

Today "Shade" mixes them: Black is the dark one, and every tint is also the lighter one.
- a) **Two rows: Surface (Black, Dark, Dim) and Tint (Neutral, Warm, Cool, Slate, Plum, Forest).** Every tint works at every lightness. On Black the canvas stays pure black and only the panels take the tint (Discord Onyx's model). 18 looks from 9 swatches. Try it in the prototype.
- b) One row of eight: Black, Dark, Dim, Warm, Cool, Slate, Plum, Forest. Tints stay at one lightness.
- c) Keep today's row and only add Dark and Dim to it.

**Recommendation: a.** Two short rows are fewer decisions than one long mixed row, and nobody has to take a hue to get a lighter app. Today's tint users land on Tint + Dark, a touch lighter than now (0.185 → 0.20).

**Answer (Maciej, 2026-11-29):** "a but consider light themes as well, some will prefer them. not sure if only one light theme is enough or if we should have 2 levels as well. I'd prefer to go with black, dark and light for the surfaces, without overcomplicating it. I also want to rethink the tints and which ones deserve to stay, and how to handle them. Figure out if we should have more tints, keep what we have, give the users a hue/saturation slider to cover it, or have a tint selection and a \"custom\" one which is the slider. Also consider the accents and how these should be managed. This is important to figure out before we start working on the settings screen." → Surfaces are Black, Dark, Light. Tint and accent models re-asked in round 2 (4, 9, 13).

### 5. Who moves to the new default?

The app stores "black" for everyone, chosen or not, so it can't tell your choice from the old default.
- a) **Everyone moves to Dark, without a notice.** Black is one click away in Settings.
- b) Existing accounts stay on Black; only new accounts get Dark.
- c) Everyone moves, with a one-time "New default theme" notice.

**Recommendation: a.** The alpha is small (I haven't counted accounts), the quiet-UI rule argues against a notice, and you'll set Black yourself.

**Answer (Maciej, 2026-11-29):** "a, we have no users yet."

### 6. A contrast setting?

- a) **Contrast: Standard or High,** and High switches on by itself when macOS "Increase contrast" is on (the user can still override it). High = stronger borders and hairlines and brighter secondary text. Try it in the prototype.
- b) Only follow the OS setting; no picker.
- c) Not now.

**Recommendation: a.** It's cheap (token values only), it's an accessibility win, and it gives anyone who finds the lighter default too soft a way to sharpen it.

**Answer (Maciej, 2026-11-29):** "a".

### 7. Primary text brightness

Moduo's text is #fafafa (17.3:1 on Dark). Linear uses pure white; Discord and Slack soften to #d4–#e3, which reads calmer on lighter greys but less crisp.
- a) **Keep #fafafa on every step.**
- b) Soften to about #ececec on Dark and Dim only.

**Recommendation: a.** The measurements show Moduo isn't brighter than Linear, and High contrast (call 6) covers the opposite need.

**Answer (Maciej, 2026-11-29):** "a".

### 8. Bring text size back as its own setting?

Retired 2026-06-13: "density is the size axis". But density changes rows, controls and icons, not type: body text stays 14 px at every density, while Linear's sidebar and list text measured 13 px (12 px for meta). So the densest Moduo still reads larger than Linear, the gap you raised in June.
- a) **Add Text size: Small (13), Default (14), Large (15),** independent of density and per device.
- b) Keep density as the only size axis, and make Dense also drop body text to 13.
- c) Keep today's behaviour.

**Recommendation: a.** It closes the Linear gap for people who want it without making Dense cramped for those who only want tighter rows. (This is a Settings #1 seam: the row would sit under Type.)

**Answer (Maciej, 2026-11-29):** "Can we cover this need by just using UI zoom and have one less thing to maintain? It's what I do with most apps like Notion and similar, just cmd and + or - until it feels right. Not sure if there's value in changing font sizes, and if there is, I don't think it's worth the maintenance." → Yes: no text-size setting. See call 14.

### 9. Accent: keep the eight presets, or add a custom colour?

- a) **Keep the eight presets, mono default.** Each is tuned to stay readable as a fill and a selection tint on every lightness.
- b) Add a custom hue picker (Linear's custom theme does this).

**Recommendation: a** for now: a free hue can fail contrast on Dim or with High contrast, and nobody has asked for it yet.

**Answer (Maciej, 2026-11-29):** "a works for now, but as mentioned above, I think we could figure it out by using hue and saturation, and lightness/brightness could be harcoded to just work and have enough contrast across the range. if that's okay, I'd prefer talking about it for accents and tints before I decide to drop it for now." → Re-asked in round 2 with the test results.

### 10. Light themes in this project?

AGENTS.md puts light-mode tuning out of scope.
- a) **No. Dark only now; light gets its own project later.**
- b) Add a "System" option now that follows the OS between today's (untuned) light and the dark default.
- c) Tune light now (changes the AGENTS.md scope).

**Recommendation: a.** Offering System would ship the untuned light theme to anyone whose Mac switches at sunset.

**Answer (Maciej, 2026-11-29):** "b plus what I mentioned above" → a "Match system" option plus a tuned Light surface. Re-asked in round 2 (Light look, one level or two).

### 11. Named theme presets?

- a) **Knobs only** (Surface, Tint, Contrast, Accent, Text size, Density, Radius, Font).
- b) Knobs plus four to six named presets that set several knobs at once ("Midnight" = Black + Cool + blue accent).
- c) Shareable custom themes (Linear, Slack).

**Recommendation: a** now, b later if people ask: presets add a second way to reach the same result.

**Answer (Maciej, 2026-11-29):** "a".

### 12. Switching themes outside Settings

- a) **Command palette entries only:** "Switch to Black / Dark / Dim", "Toggle high contrast" (registered through #5's command registry, no default keys).
- b) Also a quick switch in the avatar menu in the top bar.
- c) Settings only.

**Recommendation: a.** Fast for keyboard users, no new chrome.

**Answer (Maciej, 2026-11-29):** "I think c works best for me now, but if there's good reason for something else then explain it to me" → c. The only case for a palette command was people who flip themes by hand during the day; "Match system" (call 10) covers that, so there's no strong reason. #5 can add the commands later at no design cost.

## 4b. Round 2 (answered 2026-11-29)

### What round 2 found

- **Light, measured live:** Linear is #efeff0 sidebar and #f9f9fa main; Notion #f9f8f7 and #ffffff; GitHub #f6f8fa and #ffffff; Discord #f3f3f4 and #ffffff; macOS 27 #f6f6f6 and #ffffff. Two looks exist: white panels on a light-grey canvas (Notion, GitHub, Discord, macOS), and soft off-white panels (Linear).
- **Tints work with only a hue and an amount.** Lightness stays fixed by the surface, so every hue at every amount keeps text contrast (worst tertiary text, the faintest readable level, 4.8:1 across all combinations).
- **Accents work with only a hue.** With lightness and vividness fixed per surface, every hue from 0 to 359 passes: button text at least 4.7:1, focus ring at least 3:1, "selected" clearly apart from "hover" (on Light the selection tint goes from 13% to 18%).
- **A saturation slider for accents breaks "selected".** As saturation drops, a selected row's tint turns grey and looks like a hovered or pressed row. Up to 37% of combinations failed at low saturation; no floor short of "fairly vivid" fixed it. Try "Saturation (test only)" under Custom accent in the prototype: the frame label turns red.
- **One edge case:** an accent whose hue matches a maxed-out tint (blue accent on a strong blue tint) sits just under the threshold in 0.13% of cases; the selected row's hairline still marks it. The build caps the tint amount where the test fails.

### 1. (re-ask) Which Black?

Black now sits between today and Linear: panels #0e0e0e (today #090909, Linear #121213, Dark #161616). The three options differ in the canvas around the panels. "Compare Black" in the prototype shows all three next to Dark.
- a) **Black 1: pure-black canvas**, panels #0e0e0e. The name stays literally true and it keeps the brand's Canvas black; the panels do the lightening.
- b) Black 2: near-black canvas #050505, the same panels. Barely different from a; softer edges between canvas and panels.
- c) Black 3: Linear's canvas level (#090909) with panels #0f0f0f, a notch darker than Linear's #121213. The flattest of the three.

**Recommendation: a.** Black should feel like a choice, not a slightly darker Dark; the pure canvas gives it that with the panels already near Linear.

**Answer (Maciej, 2026-11-29):** "1a" → Black = pure-black canvas, panels #0e0e0e (oklch 0.165).

### 4. (re-ask) How tints work

Lightness is fixed by the surface; a tint is a hue plus an amount.
- a) **Presets plus Custom.** A short row of named tints (call 13), and Custom opens two sliders: Hue and Amount (0 to a capped maximum, so a tint never overwhelms text or the accent). Works on Black, Dark and Light (on Light the same amount is about a third as strong, because tints show more on white).
- b) Sliders only (Hue and Amount, with Neutral at zero amount).
- c) Presets only, as today.

**Recommendation: a.** Presets are one click for most people; Custom covers everyone else without more presets to maintain.

**Answer (Maciej, 2026-11-29):** "4a" → presets plus Custom (Hue, Amount).

### 9. (re-ask) How accents work

- a) **Presets plus Custom hue.** The eight presets stay (mono default). Custom opens one Hue slider; lightness and vividness are fixed per surface, so any hue is readable as a button, a ring and a selection, on Black, Dark and Light. The presets become named points on the same model, so each gets a correct Light version for free (Blue, Violet and Red move about 0.04 lighter on dark).
- b) Presets plus Custom hue and saturation, restricted to "calm to vivid", with the selection tint raised to 16% everywhere. Still 2% of combinations fail; the calm end barely differs from vivid.
- c) Presets only.

**Recommendation: a.** It gives you the free choice you asked for where it's safe (hue), and drops the one knob the tests show breaks selection.

**Answer (Maciej, 2026-11-29):** "9a" → eight presets plus Custom Hue; presets re-derived on the shared model.

### 10. (re-ask) Light: which look, and one level or two?

- a) **One Light, "white panels":** canvas #f3f3f3, panels #ffffff, borders #e3e3e3. Like Notion, GitHub, Discord and macOS; the three panels read clearly as cards.
- b) One Light, "soft panels": canvas #ededed, panels #fafafa, borders #dedede. Like Linear; less glare, panels a touch flatter.
- c) Both, as two light levels.

**Recommendation: a**, one level. White panels on grey are what most light apps do, and one Light keeps the surface row at three (your "without overcomplicating it").

**Answer (Maciej, 2026-11-29):** "10a" → one Light, white panels on a grey canvas.

### 13. Which tint presets stay?

Today: Warm (hue 60), Cool (245), Slate (260), Plum (325), Forest (160). Cool and Slate are the same blue-grey at two strengths.
- a) **Neutral, Warm, Slate, Forest, Plum, then Custom.** Cool and Slate merge into one Slate at a middle strength.
- b) Keep all five tints, plus Custom.
- c) Neutral, Warm, Slate, then Custom (fewer presets; Custom covers green and purple).

**Recommendation: a.** It removes the one duplicate and keeps a warm, a cool, a green and a purple family.

**Answer (Maciej, 2026-11-29):** "13a, but is that enough? seems like it doesn't cover the potential user needs and it costs us nothing to have a richer selection of presets. I'm not sure what the users would expect here so this is just a question." → Follow-up proposed under 13 below (eight tints).

**13 follow-up (sent 2026-11-29): a richer row.** He's right that it costs almost nothing: tints come from one model (hue + amount), so a preset is one line and the sweep test covers it. What people expect: Slack and Discord ship long theme lists, Linear a handful plus custom; with Custom there, presets are quick picks, so the row should cover the hue wheel evenly and stop at one row of swatches.
- a) **Neutral, Sand, Rust, Olive, Forest, Teal, Slate, Indigo, Plum, then Custom** (8 tints, about every 40° of hue; 10 swatches, one row). "Warm" becomes Sand.
- b) Twelve tints (every 30°), two rows.
- c) The five from 13a.

**Recommendation: a.** Even coverage in one row; anything in between is one Custom drag away. A rose tint is left out on purpose so no surface reads pink by default; Custom still reaches it. On Light the panels stay white and the tint shows in the canvas, wells and borders (white can't carry a tint).

**Answer (Maciej, 2026-11-29):** "Eight tints, write spec" → a.

### 14. A zoom control in Settings?

From call 8: no text-size setting; zoom covers it. In a browser that's the browser's own ⌘+ and ⌘−. The desktop app has no zoom today, so it gets ⌘+, ⌘− and ⌘0, remembered per device.
- a) **Keys plus a small Zoom row in Settings → Appearance** (the current %, − and +, Reset), because a desktop app's zoom is otherwise invisible.
- b) Keys only.

**Recommendation: a.** People who don't know the keys can still find it, and it shows when zoom is why the app looks "too big".

**Answer (Maciej, 2026-11-29):** "14a" → ⌘+ ⌘− ⌘0 on desktop plus a Zoom row in Appearance.

### 15. An e-ink mode ("Paper")? (asked 2026-11-30)

Maciej: "verify it and either drop it forever or add it", hidden at first is fine.

**Who it's for.** Moduo is desktop-only, so the realistic user has an e-ink monitor on a Mac (Boox Mira Pro, Dasung Paperlike; 25", 16 greys, about US$1,900) or runs the web app on a large Boox tablet. Readwise Reader is the one well-known app with an "E Ink mode"; Notion, Linear and Slack have none.

**Can we detect it?** No. An e-ink monitor reports itself as an ordinary display, so `@media (update: slow)` and `(monochrome)` don't fire. It has to be a manual switch.

**What the simulation shows** ([eink.html](./prototypes/eink.html), artifact https://claude.ai/artifact/8TDs3ny1YhspnM3sL77ZUC: greyscale, then 16 grey levels; an approximation, since real panels aren't linear):
- **Light** comes closest but loses two things: panels and canvas become the same grey (#f3f3f3 and white land in one level), and hover disappears (0 steps).
- **Black and Dark** keep hover by one grey step, but Black's panels merge with its canvas. Dark interfaces also ghost more on e-ink.
- **Paper** (white everywhere, black text, 45% borders, no hover fills, a 2px outline for selection, no shadows or scrim, mono accent) keeps every state. Borders are 10 steps from the panel, secondary text is 9.7:1 and the button is 21:1.

**Cost.**
- **Build:** small. Paper is Light plus about 20 lines of state-layer overrides on the TH-1 model, plus "force Reduced motion" (the `data-motion` setting already zeroes every motion token). One block after TH-7, with the AC6 sweep extended to cover it.
- **Ongoing:** two things Paper can't fix alone. Colour-only meaning (project dots, tag colours, calendar event colours, status colours) turns into grey on grey. That's already an accessibility gap for colour-blind people (WCAG 1.4.1), so fixing it isn't extra work for Paper. And 33 spinners or pulses would make the panel flash; Reduced motion stops transitions but not every spinner.

- a) **Add it, hidden:** build "Paper" as one small block (TH-8) after TH-7, as a contrast level that only applies on Light. It stays out of the picker at first and is reachable only from a link (agent's choice, revisitable). We go back to it once the colour-only cues are fixed.
- b) **Drop it for good.** Record it as a non-goal so it isn't re-proposed.
- c) **Add it, visible:** as a third Contrast option ("Standard, High, E-ink") in TH-5.

**Recommendation: a.** It costs one small block, the model already supports it, and most of the maintenance overlaps with accessibility work we owe anyway. Keeping it hidden avoids promising e-ink support while the colour-coded parts (Calendar especially) still lean on colour.

**Answer (Maciej, 2026-11-30):** first "15a, add it hidden", then "let's leave it out for now. I'll do proper market research in the future and it's going to be easier to add once the app is live" → **parked until after launch.** Not in the spec. If it comes back: Paper as a per-device mode on the Light ladder, entered by a link, per the simulation.

## 5. Agent's choices (technical; recorded, not asked)

- **Data model** (verify before the spec: how `prefs-sync.ts` merges an older client's write, so it can't drop the new keys). A new synced key `surface: black | dark | dim` and a synced `contrast: standard | high | system`. `shade` keeps its values, with `black` meaning "no tint", so an older desktop build that reads a new account doesn't hit an unknown value and fall back. Rejected: renaming `black` to `neutral` (an older client would `.catch()` it to the default and could write it back).
- **Tokens.** Surface blocks set lightness steps (`--s-bg`, `--s-card`, `--s-pop`, `--s-line`); tint blocks set `--tint-h` and `--tint-c`; the semantic tokens compose `oklch(var(--s-card) calc(var(--tint-c) * k) var(--tint-h))`, declared on every appearance scope like §5b. Rejected: 18 hand-written blocks (3 × 6 drift).
- **First paint.** Tauri's `backgroundColor` and a new `theme-color` meta follow the default canvas; `main.tsx` already stamps the stored attributes before React mounts.
- **Verification.** Extend `tokens.test.ts`'s DS-1 sweep to every surface × tint × contrast × accent.

- **Round 2 model (agent's choices, after Maciej's round-1 answers).**
  - Appearance keys: `surface: black | dark | light` (synced), `matchSystem: boolean` (synced; uses the chosen dark surface at night and Light by day), `tint: preset | custom` with `tintHue` and `tintAmount`, `accent: preset | custom` with `accentHue`, `contrast`, and per-device `zoom`. Rejected: a separate `theme` key beside `surface` (two settings for one choice).
  - Accent lightness and vividness are fixed per mode (dark 0.70, lifted to 0.80 around yellow; light 0.53), chroma = the most the sRGB gamut allows at that lightness, capped at 0.20. Button text picks dark or white by contrast. Rejected: hand-tuned per-preset values (no correct Light versions).
  - Selection tint: 13% on dark (unchanged), 18% on Light. Tint amount capped where the same-hue accent test fails.
  - The retired `textSize` key and `data-text-size` attribute are deleted. Desktop zoom uses the Tauri webview's zoom, stored per device.
  - Dim is not built (call 2).

## 6. Seams with the other mini-projects

- **#1 Settings:** Appearance → Color gets Surface (Black, Dark, Light) with "Match system", Tint (presets + Custom with Hue and Amount sliders), Contrast, Accent (presets + Custom with a Hue slider); a Zoom row if call 14 is a. No text-size row. Surface, tint, contrast and accent sync; zoom and density stay per device. Wait for calls 4, 9 and 13 before laying out the Color group.
- **Top bar:** develop has dropped the Moduo mark from the app's top bar (Mike, 2026-11-26, brand.md); the prototype follows develop.
- **#3 Login and onboarding:** pre-workspace screens are "always monochrome" (2026-07-27). Do they follow the Dark default? The welcome screenshots are baked in Black and need re-shooting after call 1. An onboarding "pick a look" step is possible but not proposed.
- **#5 Keymap:** reserve ⌘+, ⌘− and ⌘0 for zoom (desktop). No theme commands (call 12c).
- **#7 Nav layout:** another Appearance axis. Any new surface it adds must use `--background` and `--card`, never a literal.
- **#8 Widgets, #2 dock:** render through `--card`, `--popover` and the state layer; check on Black, Dark and Dim.

## 7. Found (not needed for this project)

- `pilat` is still in the font picker although the brand made Geist the only face.
- `textSize` is typed and stamped but inert (removed with call 8).
- Mindmap carries about 80 raw hex values (module is out of the product).
- The shade picker's description says "Black is the classic pure-black look"; it changes with call 4.
