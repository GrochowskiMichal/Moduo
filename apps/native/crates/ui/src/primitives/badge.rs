//! A small status pill (`badge.tsx`: rounded-full px-2 py-0.5 text-xs font-medium).

use moduo_tokens::Token;
use rune::{Color, El};

use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BadgeVariant {
    #[default]
    Default,
    Secondary,
    Destructive,
    Outline,
    Success,
    Warning,
    Info,
}

impl BadgeVariant {
    pub const ALL: [BadgeVariant; 7] = [
        Self::Default,
        Self::Secondary,
        Self::Destructive,
        Self::Outline,
        Self::Success,
        Self::Warning,
        Self::Info,
    ];

    /// Fill and text.
    pub fn colors(self) -> (Option<Token>, Token) {
        match self {
            Self::Default => (Some(Token::Primary), Token::PrimaryForeground),
            Self::Secondary => (Some(Token::StateActive), Token::Foreground),
            Self::Destructive => (Some(Token::Destructive), Token::DestructiveForeground),
            Self::Outline => (None, Token::Foreground),
            Self::Success => (Some(Token::Success), Token::SuccessForeground),
            Self::Warning => (Some(Token::Warning), Token::WarningForeground),
            Self::Info => (Some(Token::Info), Token::InfoForeground),
        }
    }
}

/// A status pill (`<Badge>`).
#[derive(Clone, Debug)]
pub struct Badge {
    text: String,
    variant: BadgeVariant,
    key: Option<String>,
}

impl Badge {
    pub fn new(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            variant: BadgeVariant::default(),
            key: None,
        }
    }

    pub fn variant(mut self, variant: BadgeVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn build(self) -> El {
        let (fill, fg) = self.variant.colors();
        let edge = if self.variant == BadgeVariant::Outline {
            theme::c(Token::Hairline)
        } else {
            Color::TRANSPARENT
        };
        let style = text::font(Family::Sans, Token::TextXs, Token::FontWeightMedium);
        let el = rune::row()
            .center_y()
            .gap(sp(1.))
            .px(sp(2.))
            .py(sp(0.5))
            .radius(theme::px(Token::RadiusFull))
            .border(1.0, edge)
            .border_layout()
            .fill(fill.map(theme::c).unwrap_or(Color::TRANSPARENT))
            .child(rune::text(self.text).font(style).color(theme::c(fg)));
        match self.key {
            Some(k) => el.key(k),
            None => el,
        }
    }
}
