//! A count with its icon in a row's metadata (`meta-count.tsx`). Nothing at zero.

use moduo_tokens::Token;
use rune::El;

use crate::icon::{self, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

/// A count with its icon (`<MetaCount>`).
#[derive(Clone, Debug)]
pub struct MetaCount {
    icon: IconName,
    count: i64,
    /// What one of them is called ("comments"): the spoken text is "3 comments".
    label: String,
    key: Option<String>,
}

impl MetaCount {
    pub fn new(icon: IconName, count: i64, label: impl Into<String>) -> Self {
        Self {
            icon,
            count,
            label: label.into(),
            key: None,
        }
    }

    /// The element key (default `meta-<icon>-<label>`).
    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn build(self) -> El {
        if self.count <= 0 {
            return rune::el();
        }
        let key = self
            .key
            .unwrap_or_else(|| format!("meta-{}-{}", self.icon.name(), self.label));
        let fg = theme::c(Token::MutedForeground);
        let style = text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular);
        rune::row()
            .key(key)
            .role("label")
            .label(format!("{} {}", self.count, self.label))
            .center_y()
            .gap(sp(0.5))
            .child(icon::icon(self.icon, IconSize::Xs, fg))
            .child(rune::text(self.count.to_string()).font(style).color(fg))
    }
}
