//! Text, as the web app sets it: five roles (`docs/DESIGN_RULES.md`, "type roles") and the
//! Tailwind `font-* text-* font-*` triple, resolved from tokens into Rune's [`TextStyle`].
//!
//! Faces: the app bundles Geist and Geist Mono (`fonts.rs`), which are Rune's sans and mono
//! slots; a font choice the app can't draw yet falls back to Geist (specs/native-foundation.md).

use moduo_tokens::{Resolved, Token};
use rune::tok::{Family as RuneFamily, TextStyle};
use rune::El;

use crate::theme;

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
    /// Page headings (`font-display text-2xl font-semibold`).
    Heading,
}

/// Which face a piece of text is set in (`font-sans`, `font-display`, `font-mono`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Family {
    Sans,
    Display,
    Mono,
}

impl TextRole {
    /// The role's style in the current appearance.
    pub fn style(self) -> TextStyle {
        self.style_in(&theme::tokens())
    }

    /// The role's style in `t`.
    pub fn style_in(self, t: &Resolved) -> TextStyle {
        let (family, size, weight, leading, tracking) = match self {
            TextRole::Body => (
                Family::Sans,
                Token::TextBase,
                Token::FontWeightRegular,
                None,
                None,
            ),
            TextRole::Chrome => (
                Family::Display,
                Token::TextBase,
                Token::FontWeightMedium,
                None,
                None,
            ),
            TextRole::Eyebrow => (
                Family::Sans,
                Token::Text2xs,
                Token::FontWeightMedium,
                Some(Token::LeadingNormal),
                Some(Token::TrackingWide),
            ),
            TextRole::Mono => (
                Family::Mono,
                Token::TextSm,
                Token::FontWeightRegular,
                Some(Token::LeadingNormal),
                None,
            ),
            TextRole::Heading => (
                Family::Display,
                Token::Text2xl,
                Token::FontWeightSemibold,
                Some(Token::LeadingSnug),
                None,
            ),
        };
        let mut style = font_in(t, family, size, weight);
        let px = t.px(size).unwrap_or_default();
        if let Some(leading) = leading {
            style = style.lh(px * t.number(leading).unwrap_or(1.5));
        }
        if let Some(tracking) = tracking {
            // Tracking tokens are in em: they scale with the text they space.
            style = style.tracking(t.em(tracking).unwrap_or_default() * px);
        }
        style
    }

    /// Eyebrows are uppercase (CSS `uppercase`): Rune has no text transform, so the string is.
    pub fn uppercase(self) -> bool {
        self == TextRole::Eyebrow
    }
}

/// The Tailwind triple: a face, a size token and a weight token, with the size's companion
/// line height.
pub fn font(family: Family, size: Token, weight: Token) -> TextStyle {
    font_in(&theme::tokens(), family, size, weight)
}

pub fn font_in(t: &Resolved, family: Family, size: Token, weight: Token) -> TextStyle {
    let px = t.px(size).unwrap_or_default();
    let rune_family = match family {
        Family::Sans | Family::Display => RuneFamily::Sans,
        Family::Mono => RuneFamily::Mono,
    };
    TextStyle::new(px, t.number(weight).unwrap_or(400.0))
        .family(rune_family)
        .lh(px * companion_leading(size, t))
}

/// `font-sans` at a size token, regular.
pub fn body(size: Token) -> TextStyle {
    font(Family::Sans, size, Token::FontWeightRegular)
}

/// `leading-snug` on top of a style (the web overrides Tailwind's companion with it).
pub fn snug(style: TextStyle) -> TextStyle {
    let lh = style.size * theme::number(Token::LeadingSnug);
    style.lh(lh)
}

/// The line height Tailwind pairs with each size (`--text-*--line-height`), as the web app's text
/// gets it; sizes the app added itself (2xs, md) inherit the body's normal leading.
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

/// Text in a role, in the role's colour (`foreground`; eyebrows `muted-foreground`).
pub fn role_text(role: TextRole, content: impl Into<String>) -> El {
    let content: String = content.into();
    let content = if role.uppercase() {
        content.to_uppercase()
    } else {
        content
    };
    let color = match role {
        TextRole::Eyebrow => theme::c(Token::MutedForeground),
        _ => theme::c(Token::Foreground),
    };
    rune::text(content).font(role.style()).color(color)
}

/// Text in a style and colour token.
pub fn styled(content: impl Into<String>, style: TextStyle, color: Token) -> El {
    rune::text(content).font(style).color(theme::c(color))
}

/// One `ch` (the advance of "0") of a face at a size token, as CSS measures it: the List's sized
/// columns are so many `ch` wide. Read from the fonts' `hmtx`: Geist's "0" advances 672 of 1000
/// units, every Geist Mono glyph 600.
pub fn ch_px(family: Family, size: Token) -> f32 {
    let em = match family {
        Family::Mono => 0.6, // design-literal: Geist Mono's advance, 600 of 1000 units
        _ => 0.672,          // design-literal: Geist Regular's "0" advance, 672 of 1000 units
    };
    theme::px(size) * em
}
