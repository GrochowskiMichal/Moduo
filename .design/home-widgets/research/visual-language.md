# Home widgets: visual language research (research pass, step 1)

Started 2026-12-01, after Maciej asked for "heavy exploration, inspiration and decision passes" so that Home is "beautiful as potentially the main command center of each user". `platforms-and-competitors.md` covers the mechanics: sizes, interactivity and data. This file covers **how widgets look**.

**Provenance.**
- **Seen:** opened in a browser this session (2026-12-01) and checked against the page.
- **Known:** from prior knowledge, not re-checked this session. Treat these as weaker. Pages that failed to load are listed at the end.

## 1. What the references do well

### Faces: Apple Watch (seen: support.apple.com, "Apple Watch faces and their features")

The strongest precedent for H28. Every face is **one layout plus a few settings, never more than four**. The settings come from a small common set:
- Color;
- Style: numbered variants ("I, II, III, IV") or named ones;
- Dial: full screen or circular, black or white;
- Numerals or Typeface: Arabic, Roman, pills, Devanagari…;
- Background: on or off.

The faces fall into six families:

| Family | Faces | What it teaches Moduo |
| --- | --- | --- |
| Typographic | Numerals Mono and Duo (huge numbers, Filled or Outline), Typograph (three custom fonts), Metropolitan (weight changes), X-Large, Contour (numerals hug the edge; the current hour is emphasised), Flux (colour fills from the bottom as seconds pass) | The time *is* the picture. Weight, size and outline do all the work, with no ornament. |
| Classic dial | Simple (four levels of detail), California (numeral sets), Meridian (black or white dial), Utility | "Level of detail" is a good setting: the same dial with more or fewer ticks and numbers. |
| Information-dense | Modular, Modular Duo, Infograph | Slots of data around the time. Home already has widgets for that, so a clock face shouldn't become a dashboard. |
| Sky and time of day | Solar Dial (a 24-hour sun path), Solar Graph, Lunar, World Time (24 zones with a day and night band), GMT (a second zone on a 24-hour ring) | The best fit for a **multi-zone Clock** and for Weather: time as a place in the day, not as digits. |
| Generative | Artist, Stripes (count, colour, angle), Kaleidoscope, Palette | Pure decoration. Stripes shows how few settings decoration needs. |
| Night Mode | Wayfinder, Modular Ultra | Every element in one colour. This is the same idea as a **monochrome rendering** (native tinted mode, the island's black surface). |

**Faces break the one-font rule.** Typograph, Metropolitan and Numerals ship their own typefaces. Moduo's R9 says one font, so this is call H30.

### Weather: Mercury Weather (seen: mercuryweather.app)

- The temperature is a huge numeral, with tiny secondary labels.
- Charts (an hourly line, precipitation bars) are the hero, not icons.
- Small tiles show one big number and a one-word label.

Its colour comes from purple-to-blue gradients, which Moduo can't copy (R6 and the brand rules: no glow). The structure carries over without it: **one number, one chart, one label**.

### Calm lists: Things (seen: culturedcode.com/things/features)

- Its stated principle is "a clean, crisp piece of paper": details stay tucked away until needed.
- Progress pies show how far a project has come at a glance.
- Today puts calendar events together above the to-dos.

What carries over:
- generous row height;
- one quiet secondary line;
- the progress pie as a compact project glyph (Hub, Portfolio, Countdown).

### Command-centre layout: Linear dashboards (seen: linear.app/docs/dashboards)

Charts, metric blocks and tables sit together on one page, and each block filters independently. Home is the same idea for one person instead of a team.

What carries over: **metric blocks**, meaning a number, a label and a delta, are a legitimate widget form. A count is allowed to be the hero, as long as it isn't repeated (round 2's audit).

### Make it yours: Widgetsmith (seen: widgetsmith.app) and Pretty Progress's theme list

- Widgetsmith's pitch is "Make your phone your own": every widget gets its own colour, font and style.
- Pretty Progress sells style packs: Swiss, Minimal, Aqua, Retro OS, Frosted Glass, Neo-Brutalism.

The lesson is the risk. Free per-widget styling turns a home screen into a collage. Moduo's answer is already set: per-widget colour waits for the themes system (H17 c with #6), and faces are curated, not free-form.

### Known, not re-checked this session

- **Braun clocks (Dieter Rams, Dietrich Lubs).** Plain dials, thin ticks, and one coloured element: the second hand. That's the same discipline as R5, where the accent goes only on "now" marks. A face can use the accent on its second hand and stay inside the rules.
- **Teenage Engineering.** Monospaced numerals, tiny labels, a visible grid, numbers aligned in columns. This is the instrument look.
- **Nothing OS.** Dot-matrix numerals, monochrome plus one red mark.
- **iOS StandBy.** Full-screen clock faces for a desk, plus a red night mode. Home on a second monitor is the same situation.
- **Apple's macOS desktop widgets.** On the desktop they turn monochrome and translucent while an app is in front, and full colour when the desktop is shown. That's the monochrome rendering again.

## 2. The axes a direction chooses

A direction is a position on each axis, not a skin. The three directions in `prototypes/visual-directions.html` differ on at least four axes each.

| Axis | The choices |
| --- | --- |
| **What carries hierarchy** | Numbers (big tabular numerals) / words (titles and rows) / structure (rules, columns, grid) |
| **Surface** | Filled card with a hairline / lighter card, no border / no card: widgets sit on the canvas, separated by space and rules |
| **Title row** | Sentence-case title with count / tiny label / none (the content says what it is) |
| **Rows and density** | Airy two-line rows / compact one-line rows with a right column / ledger rows with aligned columns |
| **Numbers** | Light and huge / semibold and inline / tabular, column-aligned |
| **Faces** | Instrument (dials, ticks, one accent mark) / typographic (numerals as the picture) / sky (the day as a band of time and light) |

## 3. Rules every direction keeps by default

- **One font** (R9): Geist; hierarchy comes from weight and size; `tabular-nums` on numbers.
- **The accent only where R5 allows it:** the done check, focus, selection, and "now" and "today" marks. The default accent is mono, so in the prototype it reads white.
- **No blur, glow or sparkle** (R6, decision 53). Motion arrives and stops.
- **Tokens only:** surfaces from `data-surface` (Black, Dark, Light: TH-1, on `origin/maciej`), text from foreground, muted and subtle.
- **Three text levels** (R11). Done is a state: strikethrough, not a colour.

Anything beyond these sits behind the prototype's **"Beyond today's rules"** switch. It affects ambient faces only, and each break is a call (H30–H32 in REPLAN §7).

## 4. Pages that didn't load (not used)

- nothing.tech/pages/nothing-os (404 behind a region modal);
- braun-clocks.com/clocks (404);
- flexibits.com/fantastical/widgets (404);
- apple.com/watchos (marketing carousel, no face detail).
