//! A key hint (`kbd.tsx`: rounded (`--radius`) border bg-muted px-1 py-0.5 font-mono text-2xs muted text).
//! Inside a button it goes bare (`bg-transparent`), and on the primary fill it takes the fill's
//! text and a 30 % edge of it (`border-primary-foreground/30 text-primary-foreground`, the Focus
//! card's Done ⏎).

use moduo_tokens::Token;
use rune::{Color, El};

use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

/// How a key hint sits on what's under it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum KbdTone {
    /// On a surface: the muted fill.
    #[default]
    Muted,
    /// Inside a quiet button: no fill.
    Bare,
    /// Inside a primary button: the fill's own text colour.
    OnPrimary,
}

/// A key hint (`<Kbd>`).
#[derive(Clone, Debug)]
pub struct Kbd {
    keys: String,
    tone: KbdTone,
    key: Option<String>,
    inline: bool,
}

impl Kbd {
    pub fn new(keys: impl Into<String>) -> Self {
        Self {
            keys: keys.into(),
            tone: KbdTone::Muted,
            key: None,
            inline: false,
        }
    }

    pub fn tone(mut self, tone: KbdTone) -> Self {
        self.tone = tone;
        self
    }

    /// Inline in a line of words (`<kbd>` inside a `<p>`): its box is the glyphs' own height,
    /// not the line's, padding and border around that.
    pub fn inline(mut self) -> Self {
        self.inline = true;
        self
    }

    /// Findable by this key (and named by its keys).
    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    /// Border, fill and text colours of a tone.
    pub fn colors(tone: KbdTone) -> (Color, Option<Color>, Color) {
        match tone {
            KbdTone::Muted => (
                theme::c(Token::Border),
                Some(theme::c(Token::Muted)),
                theme::c(Token::MutedForeground),
            ),
            KbdTone::Bare => (
                theme::c(Token::Border),
                None,
                theme::c(Token::MutedForeground),
            ),
            KbdTone::OnPrimary => (
                theme::c_alpha(Token::PrimaryForeground, 30.0),
                None,
                theme::c(Token::PrimaryForeground),
            ),
        }
    }

    pub fn build(self) -> El {
        let (border, fill, fg) = Self::colors(self.tone);
        let mut style = text::font(Family::Mono, Token::Text2xs, Token::FontWeightRegular);
        if self.inline {
            // An inline box's content area is 1em.
            style = style.lh(style.size);
        }
        let el = rune::el()
            .px(sp(1.))
            .py(sp(0.5))
            .radius(theme::px(Token::Radius))
            .border(1.0, border)
            .border_layout()
            .child(rune::text(self.keys.clone()).font(style).color(fg));
        let el = match fill {
            Some(f) => el.fill(f),
            None => el,
        };
        match self.key {
            Some(k) => el.key(k).label(self.keys),
            None => el,
        }
    }
}
