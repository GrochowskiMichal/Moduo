//! A section's header inside a pane (`collection-header.tsx`): one small control tall, the label in
//! the display face, a quiet count, one action flush right.

use moduo_tokens::Token;
use rune::El;

use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

/// A section's header (`<CollectionHeader>`).
pub struct CollectionHeader {
    label: String,
    count: Option<String>,
    action: Option<El>,
    key: Option<String>,
}

impl CollectionHeader {
    pub fn new(label: impl Into<String>) -> Self {
        Self {
            label: label.into(),
            count: None,
            action: None,
            key: None,
        }
    }

    /// "3" or "1/3".
    pub fn count(mut self, count: impl Into<String>) -> Self {
        self.count = Some(count.into());
        self
    }

    /// One control, flush right.
    pub fn action(mut self, action: El) -> Self {
        self.action = Some(action);
        self
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn build(self) -> El {
        let label = text::font(Family::Display, Token::TextSm, Token::FontWeightMedium);
        let count = self.count.map(|c| {
            let tabular = text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular)
                .features("'tnum' 1");
            rune::text(c)
                .font(tabular)
                .color(theme::c(Token::SubtleForeground))
        });
        let mut el = rune::row()
            .center_y()
            .min_w(0.0)
            .gap(sp(1.5))
            .h(theme::px(Token::CtrlHSm))
            .child(
                rune::text(self.label)
                    .font(label)
                    .color(theme::c(Token::Foreground))
                    .truncate(),
            )
            .children(count);
        if let Some(a) = self.action {
            el = el
                .child(rune::spacer())
                .child(rune::row().center_y().child(a));
        }
        match self.key {
            Some(k) => el.key(k),
            None => el,
        }
    }
}
