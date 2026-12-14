//! A section label (`eyebrow.tsx`: font-sans text-2xs font-medium uppercase tracking-wide), for
//! fixed chrome only (`docs/DESIGN_RULES.md` R12).

use moduo_tokens::Token;
use rune::{Color, El};

use crate::text::TextRole;
use crate::theme;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum EyebrowTone {
    #[default]
    Default,
    /// The tertiary text level (`text-subtle-foreground`, themes call 17): a step quieter than
    /// default, still 4.5:1 on every surface.
    Muted,
    /// A tag-like label: regular weight, on the tertiary text level.
    Tag,
    /// Louder: semibold.
    Strong,
    /// The colour comes from the parent: Rune has no inherited text colour, so the caller passes
    /// it with [`Eyebrow::color`] (the foreground when it doesn't).
    Inherit,
}

impl EyebrowTone {
    pub const ALL: [EyebrowTone; 5] = [
        Self::Default,
        Self::Muted,
        Self::Tag,
        Self::Strong,
        Self::Inherit,
    ];
}

/// A section label (`<Eyebrow>`).
#[derive(Clone, Debug)]
pub struct Eyebrow {
    text: String,
    tone: EyebrowTone,
    color: Option<Color>,
    key: Option<String>,
}

impl Eyebrow {
    pub fn new(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            tone: EyebrowTone::default(),
            color: None,
            key: None,
        }
    }

    pub fn tone(mut self, tone: EyebrowTone) -> Self {
        self.tone = tone;
        self
    }

    /// The parent's colour, for [`EyebrowTone::Inherit`].
    pub fn color(mut self, color: Color) -> Self {
        self.color = Some(color);
        self
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn build(self) -> El {
        let weight = match self.tone {
            EyebrowTone::Tag => Token::FontWeightRegular,
            EyebrowTone::Strong => Token::FontWeightSemibold,
            _ => Token::FontWeightMedium,
        };
        let mut style = TextRole::Eyebrow.style();
        style.weight = theme::number(weight);
        let color = match self.tone {
            EyebrowTone::Default | EyebrowTone::Strong => theme::c(Token::MutedForeground),
            EyebrowTone::Muted | EyebrowTone::Tag => theme::c(Token::SubtleForeground),
            EyebrowTone::Inherit => self.color.unwrap_or_else(|| theme::c(Token::Foreground)),
        };
        let el = rune::text(self.text.to_uppercase())
            .font(style)
            .color(color);
        match self.key {
            Some(k) => el.key(k),
            None => el,
        }
    }
}
