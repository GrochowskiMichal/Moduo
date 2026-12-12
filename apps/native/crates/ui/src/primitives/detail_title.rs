//! A detail pane's title (`detail-title.tsx`: font-sans; rail text-md medium, lead text-lg
//! semibold snug, page text-2xl).

use moduo_tokens::Token;
use rune::El;

use crate::text::{self, Family};
use crate::theme;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum DetailTitleSize {
    #[default]
    Rail,
    Lead,
    Page,
}

/// A detail pane's title (`<DetailTitle>`); it wraps.
#[derive(Clone, Debug)]
pub struct DetailTitle {
    text: String,
    size: DetailTitleSize,
    key: Option<String>,
}

impl DetailTitle {
    pub fn new(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            size: DetailTitleSize::default(),
            key: None,
        }
    }

    pub fn size(mut self, size: DetailTitleSize) -> Self {
        self.size = size;
        self
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn build(self) -> El {
        let (size, weight) = match self.size {
            DetailTitleSize::Rail => (Token::TextMd, Token::FontWeightMedium),
            DetailTitleSize::Lead => (Token::TextLg, Token::FontWeightSemibold),
            DetailTitleSize::Page => (Token::Text2xl, Token::FontWeightSemibold),
        };
        let t = theme::tokens();
        let px = t.px(size).unwrap_or_default();
        let mut style = text::font(Family::Sans, size, weight);
        // `tracking-tight` on the lead and page titles (`task-detail-panel.tsx` TitleField).
        if self.size != DetailTitleSize::Rail {
            style = style.tracking(t.em(Token::TrackingTight).unwrap_or_default() * px);
        }
        let mut el = rune::text(self.text)
            .font(style)
            .color(theme::c(Token::Foreground))
            .wrap();
        // The lead's lines sit `leading-snug` apart, the block as tall as one line at the size's
        // own leading (the web's one-row textarea): half the difference above and below.
        if self.size == DetailTitleSize::Lead {
            let snug = t.number(Token::LeadingSnug).unwrap_or_default();
            let pad = (text::companion_leading(size, &t) - snug) * px / 2.;
            el = el.font(style.lh(px * snug)).py(pad);
        }
        match self.key {
            Some(k) => el.key(k),
            None => el,
        }
    }
}
