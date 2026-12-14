//! A detail pane's title (`detail-title.tsx`: font-sans; rail text-md medium, lead text-lg
//! semibold snug, page text-2xl).

use gpui_kit::{div, prelude::*, relative, App, SharedString, Window};
use moduo_tokens::Token;

use crate::text::{self, Family};
use crate::theme;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum DetailTitleSize {
    #[default]
    Rail,
    Lead,
    Page,
}

#[derive(IntoElement)]
pub struct DetailTitle {
    text: SharedString,
    size: DetailTitleSize,
}

impl DetailTitle {
    pub fn new(text: impl Into<SharedString>) -> Self {
        Self {
            text: text.into(),
            size: DetailTitleSize::default(),
        }
    }

    pub fn size(mut self, size: DetailTitleSize) -> Self {
        self.size = size;
        self
    }
}

impl RenderOnce for DetailTitle {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let (size, weight) = match self.size {
            DetailTitleSize::Rail => (Token::TextMd, Token::FontWeightMedium),
            DetailTitleSize::Lead => (Token::TextLg, Token::FontWeightSemibold),
            DetailTitleSize::Page => (Token::Text2xl, Token::FontWeightSemibold),
        };
        let el = div().text_color(theme::color(cx, Token::Foreground));
        // `tracking-tight` on the lead title: GPUI has no letter spacing, so TrackedText sets it.
        // The page title is semibold, snug and tight too (`task-detail-panel.tsx` TitleField).
        let el = match self.size {
            DetailTitleSize::Lead | DetailTitleSize::Page => {
                let t = theme::tokens(cx);
                let tracking =
                    t.em(Token::TrackingTight).unwrap_or_default() * t.px(size).unwrap_or_default();
                el.child(text::TrackedText::new(self.text, tracking))
            }
            _ => el.child(text::Text::new(self.text)),
        };
        // The lead's `leading-snug` after the face: `text::font` sets the size's companion leading,
        // which the page title keeps (`text-2xl`'s own).
        let el = text::font(el, Family::Sans, size, weight, cx);
        match self.size {
            // Lines `leading-snug` apart, the block as tall as one line at the size's own leading
            // (the web's one-row textarea): half the difference above and below.
            DetailTitleSize::Lead => {
                let t = theme::tokens(cx);
                let snug = t.number(Token::LeadingSnug).unwrap_or_default();
                let pad =
                    (text::companion_leading(size, t) - snug) * t.px(size).unwrap_or_default() / 2.;
                el.line_height(relative(snug)).py(gpui_kit::px(pad))
            }
            _ => el,
        }
    }
}
