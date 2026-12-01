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

/// `leading-snug`: dense titles (a row's, a card's).
pub fn snug<E: Styled>(element: E, cx: &App) -> E {
    let t = crate::theme::tokens(cx);
    element.line_height(relative(t.number(Token::LeadingSnug).unwrap_or(1.35)))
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
}

impl Label {
    pub fn new(text: impl Into<SharedString>) -> Self {
        Self { text: text.into() }
    }
}

/// Shapes the label's text in the inherited text style.
fn shape_label(text: &SharedString, window: &mut Window) -> (ShapedLine, Pixels) {
    let style = window.text_style();
    let font_size = style.font_size.to_pixels(window.rem_size());
    let line_height = style.line_height_in_pixels(window.rem_size());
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
        let width = Pixels::from((f32::from(line.width) * scale).round() / scale);
        let size = size(width, line_height);
        let style = Style {
            flex_shrink: 0.,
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
        _bounds: Bounds<Pixels>,
        _request_layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        _cx: &mut App,
    ) -> Self::PrepaintState {
        Some(shape_label(&self.text, window))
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
            line.paint(
                bounds.origin,
                line_height,
                TextAlign::Left,
                None,
                window,
                cx,
            )
            .ok();
        }
    }
}
