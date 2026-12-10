//! The Moduo logomark, from the brand master (written by `bun run native:icons`).

use moduo_tokens::Token;
use rune::{Color, El};

use crate::icon::IconSize;
use crate::theme;

/// The mark's asset path.
pub const MODUO_MARK_PATH: &str = "brand/moduo-mark.svg";

/// The mark, ready for `rune::icon` (it fills in its element's colour).
pub static MODUO_MARK: rune::Icon = rune::Icon::svg(
    "moduo-mark",
    include_str!("../../../assets/brand/moduo-mark.svg"),
);

/// The mark on the icon ladder.
#[derive(Clone, Copy, Debug)]
pub struct ModuoMark {
    size: IconSize,
    color: Option<Color>,
}

impl ModuoMark {
    pub fn new(size: IconSize) -> Self {
        Self { size, color: None }
    }

    /// Its colour: Rune has no inherited text colour, so the caller's (the foreground otherwise).
    pub fn color(mut self, color: Color) -> Self {
        self.color = Some(color);
        self
    }

    pub fn build(self) -> El {
        let color = self.color.unwrap_or_else(|| theme::c(Token::Foreground));
        rune::icon(&MODUO_MARK, self.size.px()).color(color)
    }
}
