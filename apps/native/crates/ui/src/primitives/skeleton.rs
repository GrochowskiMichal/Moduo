//! A placeholder while something loads (`skeleton.tsx`: rounded-md bg-state-active, pulsing;
//! still under reduced motion).

use moduo_tokens::Token;
use rune::El;

use crate::space::sp;
use crate::theme;

/// A loading block (`<Skeleton>`), as wide as its parent, one line tall unless told otherwise.
#[derive(Clone, Debug, Default)]
pub struct Skeleton {
    key: Option<String>,
    height: Option<f32>,
}

impl Skeleton {
    pub fn new() -> Self {
        Self::default()
    }

    /// A key, when several skeletons sit side by side or a test looks for one.
    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    /// Its height (`h-4` by default).
    pub fn height(mut self, h: f32) -> Self {
        self.height = Some(h);
        self
    }

    /// Whether it pulses now: not under reduced motion (the movement tokens read 0 there).
    pub fn pulses() -> bool {
        !theme::reduced_motion()
    }

    pub fn build(self) -> El {
        let el = if Self::pulses() {
            // Tailwind's animate-pulse (2s, opacity 1 → 0.5 → 1), as the kit draws it.
            rune_kit::Skeleton::new()
                .color(theme::c(Token::StateActive))
                .radius(theme::px(Token::RadiusMd))
                .height(self.height.unwrap_or(sp(4.)))
                .build(&crate::kit::kit())
        } else {
            rune::el()
                .w_full()
                .h(self.height.unwrap_or(sp(4.)))
                .radius(theme::px(Token::RadiusMd))
                .fill(theme::c(Token::StateActive))
                .a11y_hidden()
        };
        match self.key {
            Some(k) => el.key(k),
            None => el,
        }
    }
}
