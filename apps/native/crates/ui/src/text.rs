//! Type roles (`docs/DESIGN_RULES.md` R4, R9): what a piece of text is decides its face, size,
//! weight and leading, all from tokens. One font axis moves every role together.

use gpui_kit::{
    prelude::*, relative, size, App, Bounds, Element, ElementId, FontWeight, GlobalElementId,
    InspectorElementId, LayoutId, Pixels, ShapedLine, SharedString, Style, TextAlign, Window,
};
use moduo_tokens::{Resolved, Token};

/// Draws an element's text in a role: face, size, weight and leading from tokens. GPUI has no
/// letter spacing, so `TextStyle::tracking` and `uppercase` are for the caller (upper-case the
/// string; tracking waits for GPUI).
pub fn styled<E: Styled>(element: E, role: TextRole, cx: &App) -> E {
    let s = role.style(crate::theme::tokens(cx));
    element
        .font_family(s.face)
        .text_size(gpui_kit::px(s.size))
        .font_weight(FontWeight(s.weight))
        .line_height(relative(s.line_height))
}

/// What a piece of text is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TextRole {
    /// Content: titles, values, descriptions, metadata (`font-sans text-base`).
    Body,
    /// Chrome: control labels and button text (`font-display text-base font-medium`).
    Chrome,
    /// Section labels (`eyebrow.tsx`: `font-sans text-2xs font-medium uppercase tracking-wide`).
    Eyebrow,
    /// Code only (`font-mono text-sm`).
    Mono,
    /// Page headings (`time-report-sheet.tsx`, `view-export-menu.tsx`: `font-display text-2xl
    /// font-semibold`).
    Heading,
}

/// A role's text, resolved.
#[derive(Clone, Debug, PartialEq)]
pub struct TextStyle {
    /// The first family of the token's stack, as the web app names it.
    pub family: String,
    /// The face to draw with: the first family in the stack the app bundles, else Geist, so a
    /// font choice the app can't draw yet falls back to the default (specs/native-foundation.md).
    pub face: String,
    /// Pixels.
    pub size: f32,
    pub weight: f32,
    /// A multiple of the size.
    pub line_height: f32,
    /// Letter spacing in pixels.
    pub tracking: f32,
    pub uppercase: bool,
}

// Line heights: the web app keeps Tailwind's per-size companions (text-base 1.5, text-sm 1.43,
// text-2xl 1.33; an eyebrow inherits its parent's). The nearest leading tokens stand in: normal for
// base and inherited, normal for mono (1.5 against 1.43), snug for headings (1.35 against 1.33).
impl TextRole {
    pub fn style(self, t: &Resolved) -> TextStyle {
        let (family, size, weight, leading, tracking, uppercase) = match self {
            TextRole::Body => (
                Token::FontBody,
                Token::TextBase,
                Token::FontWeightRegular,
                Token::LeadingNormal,
                None,
                false,
            ),
            TextRole::Chrome => (
                Token::FontDisplay,
                Token::TextBase,
                Token::FontWeightMedium,
                Token::LeadingNormal,
                None,
                false,
            ),
            TextRole::Eyebrow => (
                Token::FontBody,
                Token::Text2xs,
                Token::FontWeightMedium,
                Token::LeadingNormal,
                Some(Token::TrackingWide),
                true,
            ),
            TextRole::Mono => (
                Token::FontMono,
                Token::TextSm,
                Token::FontWeightRegular,
                Token::LeadingNormal,
                None,
                false,
            ),
            TextRole::Heading => (
                Token::FontDisplay,
                Token::Text2xl,
                Token::FontWeightSemibold,
                Token::LeadingSnug,
                None,
                false,
            ),
        };
        // Every token named here exists (`Token` is generated from them); a missing value reads 0.
        let size = t.px(size).unwrap_or_default();
        let stack = t.fonts(family).unwrap_or_default();
        let bundled = crate::fonts::FAMILIES;
        TextStyle {
            family: stack.first().map(|s| s.to_string()).unwrap_or_default(),
            face: stack
                .iter()
                .find(|f| bundled.contains(f))
                .unwrap_or(&bundled[0])
                .to_string(),
            size,
            weight: t.number(weight).unwrap_or_default(),
            line_height: t.number(leading).unwrap_or_default(),
            // Tracking tokens are in em: they scale with the text they space.
            tracking: tracking.and_then(|token| t.em(token)).unwrap_or_default() * size,
            uppercase,
        }
    }
}

/// Which face a piece of text is set in (`font-sans`, `font-display`, `font-mono`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Family {
    Sans,
    Display,
    Mono,
}

/// Sets a face, a size token and a weight token: the Tailwind `font-* text-* font-*` triple.
pub fn font<E: Styled>(element: E, family: Family, size: Token, weight: Token, cx: &App) -> E {
    let t = crate::theme::tokens(cx);
    let token = match family {
        Family::Sans => Token::FontBody,
        Family::Display => Token::FontDisplay,
        Family::Mono => Token::FontMono,
    };
    let stack = t.fonts(token).unwrap_or_default();
    let bundled = crate::fonts::FAMILIES;
    let face = stack
        .iter()
        .find(|f| bundled.contains(f))
        .unwrap_or(&bundled[0])
        .to_string();
    element
        .font_family(face)
        .text_size(gpui_kit::px(t.px(size).unwrap_or_default()))
        .font_weight(FontWeight(t.number(weight).unwrap_or_default()))
        .line_height(relative(companion_leading(size, t)))
}

/// The line height Tailwind pairs with each size (`--text-*--line-height`), as the web app's text
/// gets it; sizes the app added itself (2xs, md) inherit the body's normal leading. A primitive that
/// sets `leading-snug` on the web overrides this with [`snug`].
pub fn companion_leading(size: Token, t: &Resolved) -> f32 {
    match size {
        Token::TextXs => 1.0 / 0.75,
        Token::TextSm => 1.25 / 0.875,
        Token::TextLg => 1.75 / 1.125,
        Token::TextXl => 1.75 / 1.25,
        Token::Text2xl => 2.0 / 1.5,
        Token::Text3xl => 1.2,
        Token::Text4xl => 2.5 / 2.25,
        Token::Text5xl => 1.0,
        _ => t.number(Token::LeadingNormal).unwrap_or(1.5),
    }
}

/// One `ch` (the advance of "0") of a face at a size token, as CSS measures it: the List's sized
/// columns are so many `ch` wide.
pub fn ch_px(window: &mut Window, family: Family, size: Token, cx: &App) -> f32 {
    let t = crate::theme::tokens(cx);
    let token = match family {
        Family::Sans => Token::FontBody,
        Family::Display => Token::FontDisplay,
        Family::Mono => Token::FontMono,
    };
    let stack = t.fonts(token).unwrap_or_default();
    let bundled = crate::fonts::FAMILIES;
    let face = stack
        .iter()
        .find(|f| bundled.contains(f))
        .unwrap_or(&bundled[0])
        .to_string();
    let px_size = gpui_kit::px(t.px(size).unwrap_or_default());
    let mut style = window.text_style();
    style.font_family = face.into();
    style.font_size = px_size.into();
    let run = style.to_run(1);
    let line = window
        .text_system()
        .shape_line(SharedString::from("0"), px_size, &[run], None);
    f32::from(line.width)
}

/// The advance width of a string in a face, size and weight, from the font's own advances (no
/// window needed: a render that must count what fits a measured line).
pub fn advance_width(cx: &App, family: Family, size: Token, weight: Token, s: &str) -> f32 {
    let t = crate::theme::tokens(cx);
    let token = match family {
        Family::Sans => Token::FontBody,
        Family::Display => Token::FontDisplay,
        Family::Mono => Token::FontMono,
    };
    let stack = t.fonts(token).unwrap_or_default();
    let bundled = crate::fonts::FAMILIES;
    let face = stack
        .iter()
        .find(|f| bundled.contains(f))
        .unwrap_or(&bundled[0])
        .to_string();
    let mut font = gpui_kit::font(face);
    font.weight = FontWeight(t.number(weight).unwrap_or_default());
    let px_size = gpui_kit::px(t.px(size).unwrap_or_default());
    let ts = cx.text_system();
    let id = ts.resolve_font(&font);
    s.chars()
        .map(|c| {
            ts.advance(id, px_size, c)
                .map(|a| f32::from(a.width))
                .unwrap_or(0.)
        })
        .sum()
}

/// A line's shaped width (kerning kept) in a face, size and weight: what `Label` lays out.
pub fn line_width(
    window: &mut Window,
    family: Family,
    size: Token,
    weight: Token,
    s: &str,
    cx: &App,
) -> f32 {
    let t = crate::theme::tokens(cx);
    let token = match family {
        Family::Sans => Token::FontBody,
        Family::Display => Token::FontDisplay,
        Family::Mono => Token::FontMono,
    };
    let stack = t.fonts(token).unwrap_or_default();
    let bundled = crate::fonts::FAMILIES;
    let face = stack
        .iter()
        .find(|f| bundled.contains(f))
        .unwrap_or(&bundled[0])
        .to_string();
    let px_size = gpui_kit::px(t.px(size).unwrap_or_default());
    let mut style = window.text_style();
    style.font_family = face.into();
    style.font_size = px_size.into();
    style.font_weight = FontWeight(t.number(weight).unwrap_or_default());
    let run = style.to_run(s.len());
    let line =
        window
            .text_system()
            .shape_line(SharedString::from(s.to_string()), px_size, &[run], None);
    f32::from(line.width)
}

/// `tabular-nums`: figures on equal advances (a handle, a count).
pub fn tabular<E: Styled>(element: E) -> E {
    element.font_features(gpui_kit::FontFeatures(std::sync::Arc::new(vec![(
        "tnum".into(),
        1,
    )])))
}

/// One `leading-snug` line of a text size, in px (`h-lh` beside a snug title).
pub fn snug_line(size: Token, cx: &App) -> gpui_kit::Pixels {
    let t = crate::theme::tokens(cx);
    crate::theme::px(cx, size) * t.number(Token::LeadingSnug).unwrap_or(1.35)
}

/// One line of a size at its companion leading, floored to Chromium's 1/64 px layout unit.
pub fn exact_line(size: Token, cx: &App) -> gpui_kit::Pixels {
    let t = crate::theme::tokens(cx);
    let lh = f32::from(crate::theme::px(cx, size)) * companion_leading(size, t);
    gpui_kit::px((lh * 64.).floor() / 64.)
}

/// `leading-snug`: dense titles (a row's, a card's).
pub fn snug<E: Styled>(element: E, cx: &App) -> E {
    let t = crate::theme::tokens(cx);
    element.line_height(relative(t.number(Token::LeadingSnug).unwrap_or(1.35)))
}

/// `leading-relaxed`: reading text (a comment's body).
pub fn relaxed<E: Styled>(element: E, cx: &App) -> E {
    let t = crate::theme::tokens(cx);
    element.line_height(relative(t.number(Token::LeadingRelaxed).unwrap_or(1.65)))
}

/// Where Chromium puts a line's baseline below the line's top: the font's ascent and descent
/// rounded to whole pixels, and the half-leading floored (Blink's `FontHeight::AddLeading`; the
/// line height is in its 1/64 px layout units). GPUI centres the unrounded ascent and descent in
/// the line instead, which sets text up to a device pixel lower (a group header's 13 px label in an
/// 18.57 px line sits 0.84 px lower). Measured against Chromium at scale 2 (NV-20): with the
/// line's top rounded to a whole pixel, this lands every size and leading the app uses.
pub fn blink_baseline(line_height: Pixels, ascent: Pixels, descent: Pixels) -> Pixels {
    let lh = (f32::from(line_height) * 64.).round() / 64.;
    let (a, d) = (f32::from(ascent).round(), f32::from(descent).round());
    Pixels::from(a + ((lh - a - d) / 2.).floor())
}

/// Where Chromium paints a wrapped line's top: its exact top rounded to a whole pixel (the baseline
/// under it is whole too), so a 21.44 px line steps 21, 21, 22 px down the page. Measured on a
/// three-line comment and one with a chip in it (NV-19).
pub fn line_top(box_top: Pixels, offset: Pixels) -> Pixels {
    (box_top + offset).round()
}

/// The origin to hand GPUI's line painter so the baseline lands where Chromium's does, for a line
/// whose exact top is `top`: Chromium paints a line from its top rounded to a whole pixel, the
/// baseline `blink_baseline` below (GPUI paints it `(lh - ascent - descent) / 2 + ascent` below).
pub fn blink_origin(
    x: Pixels,
    top: Pixels,
    line_height: Pixels,
    ascent: Pixels,
    descent: Pixels,
) -> gpui_kit::Point<Pixels> {
    let gpui = (line_height - ascent - descent) / 2. + ascent;
    gpui_kit::point(
        x,
        top.round() + blink_baseline(line_height, ascent, descent) - gpui,
    )
}

/// One line of text laid out at the width Chromium gives it.
///
/// GPUI's own text element rounds a line's width up to a whole logical pixel
/// (`size.width.ceil()` in `elements/text.rs`), so a word in a button or a header lays out up to a
/// pixel wider than the web app sets it, and every control after it shifts. Chromium keeps the
/// fractional advance sum (HarfBuzz, kerning on; the glyphs CoreText places here are the same).
/// `Label` measures the shaped line exactly and lays it out at the nearest device pixel (the
/// header's Filter and Display words, NV-9). It never wraps or truncates: use a plain string for text that may.
pub struct Label {
    text: SharedString,
    truncate: bool,
    exact: bool,
}

impl Label {
    pub fn new(text: impl Into<SharedString>) -> Self {
        Self {
            text: text.into(),
            truncate: false,
            exact: false,
        }
    }

    /// Lays out at the shaped width itself, unsnapped: a run of short marks (a row's counts) whose
    /// rounding would add up across them.
    pub fn exact(mut self) -> Self {
        self.exact = true;
        self
    }

    /// Gives way when its line is short of room, ending in "…" (a row's title, `truncate`).
    pub fn truncate(mut self) -> Self {
        self.truncate = true;
        self
    }
}

/// The inherited line height as Chromium keeps it: GPUI's `line_height_in_pixels` rounds it to a
/// whole pixel (a 13 px label's 18.57 px line to 19, a 13 px body's 19.5 to 20), which moves the
/// text and, line after line, a paragraph.
pub fn exact_line_height(window: &Window) -> Pixels {
    let style = window.text_style();
    let rem = window.rem_size();
    style.line_height.to_pixels(style.font_size, rem)
}

/// Shapes the label's text in the inherited text style.
fn shape_label(text: &SharedString, window: &mut Window) -> (ShapedLine, Pixels) {
    let style = window.text_style();
    let font_size = style.font_size.to_pixels(window.rem_size());
    let line_height = exact_line_height(window);
    let run = style.to_run(text.len());
    let line = window
        .text_system()
        .shape_line(text.clone(), font_size, &[run], None);
    (line, line_height)
}

impl Element for Label {
    type RequestLayoutState = ();
    type PrepaintState = Option<(ShapedLine, Pixels)>;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector_id: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let text = self.text.clone();
        let (line, line_height) = shape_label(&text, window);
        // The layout rounds a measured leaf up to a device pixel; Chromium's snapping lands nearer
        // the exact width, so hand it the nearest device pixel (the ink overhangs a fraction at most).
        let scale = window.scale_factor();
        let width = if self.exact {
            let style = window.text_style();
            let tabular = style
                .font_features
                .tag_value_list()
                .iter()
                .any(|(t, v)| t == "tnum" && *v == 1);
            crate::measured::record(
                &text,
                f32::from(line.font_size),
                tabular,
                f32::from(line.width),
                scale,
            );
            line.width
        } else {
            Pixels::from((f32::from(line.width) * scale).round() / scale)
        };
        let size = size(width, line_height);
        let style = Style {
            flex_shrink: if self.truncate { 1. } else { 0. },
            min_size: gpui_kit::Size {
                width: if self.truncate {
                    gpui_kit::px(0.).into() // design-literal: min-w-0, so it gives way
                } else {
                    gpui_kit::Length::Auto
                },
                height: gpui_kit::Length::Auto,
            },
            ..Style::default()
        };
        let _ = cx;
        (
            window.request_measured_layout(style, move |_, _, _, _| size),
            (),
        )
    }

    fn prepaint(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector_id: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _request_layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        _cx: &mut App,
    ) -> Self::PrepaintState {
        let (line, line_height) = shape_label(&self.text, window);
        // A device pixel of slack: the layout had the width rounded to one.
        let slack = gpui_kit::px(0.5); // design-literal: the layout width was rounded to a pixel
        if !self.truncate || line.width <= bounds.size.width + slack {
            return Some((line, line_height));
        }
        // Chromium's `text-overflow: ellipsis`: the longest start of the shaped line (kerning kept)
        // that fits with the "…" after it. GPUI's own truncation sums per-character advances,
        // which overestimates and cuts a character early.
        let (ellipsis, _) = shape_label(&SharedString::from("…"), window);
        let room = bounds.size.width + slack - ellipsis.width;
        // A glyph's x is the width of the text before it.
        let mut cut = 0;
        for run in line.runs.iter() {
            for g in run.glyphs.iter() {
                if g.position.x <= room {
                    cut = cut.max(g.index);
                }
            }
        }
        let kept = &self.text[..cut];
        let text = SharedString::from(format!("{kept}…"));
        let (line, line_height) = shape_label(&text, window);
        Some((line, line_height))
    }

    fn paint(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector_id: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _request_layout: &mut Self::RequestLayoutState,
        shaped: &mut Self::PrepaintState,
        window: &mut Window,
        cx: &mut App,
    ) {
        if let Some((line, line_height)) = shaped.take() {
            // The box is the line rounded up to a device pixel and centred where Chromium centres
            // the exact line: the line's top is half the rounding below the box's.
            let top = bounds.origin.y + (bounds.size.height - line_height) / 2.;
            let origin = blink_origin(bounds.origin.x, top, line_height, line.ascent, line.descent);
            line.paint(origin, line_height, TextAlign::Left, None, window, cx)
                .ok();
        }
    }
}

/// Text set with letter spacing (`tracking-*`), wrapping at spaces.
///
/// GPUI has no letter spacing, so this shapes the text once (kerning kept), moves every glyph
/// after the first by the tracking, as Chromium does, and wraps whole words at the tracked widths.
/// A detail title's `tracking-tight` (DetailTitle Lead, NV-11) is what keeps it on one line.
pub struct TrackedText {
    text: SharedString,
    tracking: f32,
    /// A paragraph (`text::Text`) is its lines' exact height; a title, the web's textarea's.
    paragraph: bool,
}

impl TrackedText {
    /// `tracking` in logical px per character (negative tightens).
    pub fn new(text: impl Into<SharedString>, tracking: f32) -> Self {
        Self {
            text: text.into(),
            tracking,
            paragraph: false,
        }
    }
}

/// One line of text that gives way with "…" (`min-w-0 truncate`), at `Label`'s exact width.
pub fn line(text: impl Into<SharedString>) -> gpui_kit::Div {
    gpui_kit::div()
        .min_w_0()
        .flex()
        .child(Label::new(text).truncate())
}

/// Plain text that wraps where Chromium wraps it: the exact advances `Label` measures, Chromium's
/// exact line height and baseline. GPUI's own text element rounds each line's height to a whole
/// pixel and its width up to one, so a paragraph drifts a pixel a line and breaks a word early.
/// Use it for text that may wrap (descriptions, dialog copy); `Label` for one line that may
/// truncate. A `whitespace_nowrap` parent keeps it on one line.
pub struct Text;

impl Text {
    #[allow(clippy::new_ret_no_self)]
    pub fn new(text: impl Into<SharedString>) -> TrackedText {
        TrackedText {
            paragraph: true,
            ..TrackedText::new(text, 0.)
        }
    }
}

/// One shaped glyph, at its tracked x.
#[doc(hidden)]
#[derive(Clone)]
pub struct TrackedGlyph {
    font_id: gpui_kit::FontId,
    id: gpui_kit::GlyphId,
    x: f32,
    index: usize,
    emoji: bool,
}

#[doc(hidden)]
pub struct Tracked {
    glyphs: Vec<TrackedGlyph>,
    /// The tracked width of the whole text.
    width: f32,
    font_size: Pixels,
    ascent: Pixels,
    descent: Pixels,
    line_height: Pixels,
}

fn shape_tracked(text: &SharedString, tracking: f32, window: &mut Window) -> Tracked {
    let (line, line_height) = shape_label(text, window);
    let mut glyphs = Vec::new();
    for run in line.runs.iter() {
        for g in run.glyphs.iter() {
            glyphs.push(TrackedGlyph {
                font_id: run.font_id,
                id: g.id,
                x: f32::from(g.position.x),
                index: g.index,
                emoji: g.is_emoji,
            });
        }
    }
    glyphs.sort_by_key(|g| g.index);
    // Each character carries the spacing after it (CSS letter-spacing).
    let chars: Vec<usize> = text.char_indices().map(|(i, _)| i).collect();
    let before = |index: usize| chars.partition_point(|&c| c < index) as f32;
    for g in glyphs.iter_mut() {
        g.x += before(g.index) * tracking;
    }
    Tracked {
        width: f32::from(line.width) + chars.len() as f32 * tracking,
        glyphs,
        font_size: line.font_size,
        ascent: line.ascent,
        descent: line.descent,
        line_height,
    }
}

/// How far a line may overrun the width it is given and stay one line: the layout hands back the
/// measured width rounded to the nearest device pixel, which can be a fraction short of the text.
/// Chromium draws Apple Color Emoji's bitmap smaller than GPUI's rasteriser does at the same font
/// size (a 14 px thumbs-up inks 13.5 px wide there, 16 px here, NV-19).
const EMOJI_INK: f32 = 0.84; // design-literal: Chromium's emoji bitmap scale

const WRAP_SLACK: f32 = 0.5; // design-literal: half a pixel of rounding

/// The glyph ranges of each wrapped line: greedy, breaking after a space.
fn wrap_tracked(t: &Tracked, text: &str, max: Option<f32>) -> Vec<(usize, usize)> {
    let n = t.glyphs.len();
    let Some(max) = max else {
        return vec![(0, n)];
    };
    let x_at = |i: usize| if i < n { t.glyphs[i].x } else { t.width };
    let is_space = |i: usize| text[t.glyphs[i].index..].starts_with(' ');
    let mut lines = Vec::new();
    let mut start = 0;
    while start < n {
        let x0 = x_at(start);
        let mut end = n;
        let mut last_break = None;
        for i in start..n {
            if is_space(i) {
                // The words before this space fit: a break may land here.
                if x_at(i) - x0 <= max + WRAP_SLACK {
                    last_break = Some(i);
                } else {
                    break;
                }
            }
        }
        if x_at(n) - x0 > max + WRAP_SLACK {
            if let Some(b) = last_break {
                end = b;
            }
        }
        lines.push((start, end));
        start = end;
        while start < n && is_space(start) {
            start += 1;
        }
    }
    if lines.is_empty() {
        lines.push((0, 0));
    }
    lines
}

impl Element for TrackedText {
    type RequestLayoutState = ();
    type PrepaintState = Option<(Tracked, Vec<(usize, usize)>)>;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector_id: Option<&InspectorElementId>,
        window: &mut Window,
        _cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let (text, tracking, paragraph) = (self.text.clone(), self.tracking, self.paragraph);
        let t = shape_tracked(&text, tracking, window);
        let scale = window.scale_factor();
        let nowrap = window.text_style().white_space == gpui_kit::WhiteSpace::Nowrap;
        let layout =
            window.request_measured_layout(Style::default(), move |known, available, _, _| {
                let max = known.width.map(f32::from).or(match available.width {
                    gpui_kit::AvailableSpace::Definite(w) => Some(f32::from(w)),
                    // CSS's min-content: the longest word.
                    gpui_kit::AvailableSpace::MinContent => Some(0.),
                    gpui_kit::AvailableSpace::MaxContent => None,
                });
                let max = if nowrap { None } else { max };
                let lines = wrap_tracked(&t, &text, max);
                let widest = lines
                    .iter()
                    .map(|&(s, e)| {
                        let x0 = t.glyphs.get(s).map(|g| g.x).unwrap_or(0.);
                        let x1 = t.glyphs.get(e).map(|g| g.x).unwrap_or(t.width);
                        x1 - x0
                    })
                    .fold(0., f32::max);
                let width = Pixels::from((widest * scale).round() / scale);
                // The titles this sets are the web's auto-growing textarea, whose height is a
                // whole pixel (`round(n * line)`): past the first line, grow by what it grows by.
                let lh = f32::from(t.line_height);
                let n = lines.len() as f32;
                let height = if paragraph {
                    // A block's lines, each Chromium's 1/64 px line.
                    (lh * 64.).floor() / 64. * n
                } else {
                    lh + (lh * n).round() - lh.round()
                };
                size(known.width.unwrap_or(width), Pixels::from(height))
            });
        (layout, ())
    }

    fn prepaint(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector_id: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _request_layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        _cx: &mut App,
    ) -> Self::PrepaintState {
        let t = shape_tracked(&self.text, self.tracking, window);
        let nowrap = window.text_style().white_space == gpui_kit::WhiteSpace::Nowrap;
        let max = (!nowrap).then(|| f32::from(bounds.size.width));
        let lines = wrap_tracked(&t, &self.text, max);
        Some((t, lines))
    }

    fn paint(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector_id: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _request_layout: &mut Self::RequestLayoutState,
        state: &mut Self::PrepaintState,
        window: &mut Window,
        _cx: &mut App,
    ) {
        let Some((t, lines)) = state.take() else {
            return;
        };
        let style = window.text_style();
        let color = style.color;
        let below = blink_baseline(t.line_height, t.ascent, t.descent);
        for (row, &(s, e)) in lines.iter().enumerate() {
            let x0 = t.glyphs.get(s).map(|g| g.x).unwrap_or(0.);
            // `text-center` / `text-right`: each line sits in the box's width.
            let x1 = t.glyphs.get(e).map(|g| g.x).unwrap_or(t.width);
            let room = f32::from(bounds.size.width) - (x1 - x0);
            let x0 = x0
                - match style.text_align {
                    TextAlign::Center => room / 2.,
                    TextAlign::Right => room,
                    _ => 0.,
                };
            let baseline = line_top(bounds.origin.y, t.line_height * row as f32) + below;
            for g in &t.glyphs[s..e] {
                let origin = gpui_kit::point(bounds.origin.x + Pixels::from(g.x - x0), baseline);
                if g.emoji {
                    window
                        .paint_emoji(origin, g.font_id, g.id, t.font_size * EMOJI_INK)
                        .ok();
                } else {
                    window
                        .paint_glyph(origin, g.font_id, g.id, t.font_size, color)
                        .ok();
                }
            }
        }
    }
}
