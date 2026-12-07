//! What a place shows when it has nothing (`empty-state.tsx`): an icon, a title, a description, an
//! action and a quiet hint, centred.

use moduo_tokens::Token;
use rune::{Align, El};

use crate::icon::{self, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum EmptySize {
    /// Fills its place and centres.
    #[default]
    Page,
    /// Sits in a section.
    Inline,
}

/// An empty state (`<EmptyState>`).
pub struct EmptyState {
    title: String,
    icon: Option<IconName>,
    description: Option<String>,
    action: Option<El>,
    hint: Option<String>,
    hint_el: Option<El>,
    size: EmptySize,
    key: Option<String>,
}

/// One centred line (or lines) of the empty state, in a size and colour token.
fn line(t: String, size: Token, color: Token) -> El {
    rune::text(t)
        .font(text::font(Family::Sans, size, Token::FontWeightRegular))
        .color(theme::c(color))
        .align(Align::Center)
        .wrap()
}

impl EmptyState {
    pub fn new(title: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            icon: None,
            description: None,
            action: None,
            hint: None,
            hint_el: None,
            size: EmptySize::default(),
            key: None,
        }
    }

    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    pub fn description(mut self, text: impl Into<String>) -> Self {
        self.description = Some(text.into());
        self
    }

    pub fn action(mut self, action: El) -> Self {
        self.action = Some(action);
        self
    }

    pub fn hint(mut self, text: impl Into<String>) -> Self {
        self.hint = Some(text.into());
        self
    }

    /// A hint with more than words in it ("or press [C] to capture"): its pieces in a row, each
    /// set in [`EmptyState::hint_style`] by the caller.
    pub fn hint_with(mut self, hint: El) -> Self {
        self.hint_el = Some(hint);
        self
    }

    /// The hint's face (`text-2xs`), for the pieces of [`EmptyState::hint_with`].
    pub fn hint_style() -> rune::tok::TextStyle {
        text::font(Family::Sans, Token::Text2xs, Token::FontWeightRegular)
    }

    pub fn size(mut self, size: EmptySize) -> Self {
        self.size = size;
        self
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn build(self) -> El {
        let el = rune::col().items_center().gap(sp(2.));
        let mut el = match self.size {
            EmptySize::Page => el.w_full().h_full().justify_center().px(sp(6.)),
            EmptySize::Inline => el.px(sp(3.)).py(sp(4.)),
        };
        if let Some(i) = self.icon {
            el = el.child(icon::icon_in(i, IconSize::Lg, Token::SubtleForeground));
        }
        el = el.child(line(self.title, Token::TextSm, Token::Foreground));
        if let Some(d) = self.description {
            // max-w-xs: a long description wraps under the title.
            el = el.child(line(d, Token::TextXs, Token::MutedForeground).max_w(sp(80.)));
        }
        if let Some(a) = self.action {
            el = el.child(rune::el().mt(sp(1.)).child(a));
        }
        if let Some(h) = self.hint {
            el = el.child(line(h, Token::Text2xs, Token::SubtleForeground));
        }
        if let Some(h) = self.hint_el {
            // The line is the text's own height plus the pixel a key cap inline in a <p> grows
            // it by (the web's <p> measures 16.5); the words sit that pixel lower.
            let t = theme::tokens();
            let lh = t.px(Token::Text2xs).unwrap_or_default()
                * text::companion_leading(Token::Text2xs, &t)
                + sp(0.25);
            el = el.child(
                rune::row()
                    .h(lh)
                    .pt(sp(0.25))
                    .center_y()
                    .gap(sp(1.))
                    .child(h),
            );
        }
        match self.key {
            Some(k) => el.key(k),
            None => el,
        }
    }
}
