//! Icons: lucide's, as the web app draws them, sized on the density ladder. The SVGs are embedded
//! at build time (`build.rs` makes one `rune::Icon` per file in `assets/icons`).

use moduo_tokens::{Resolved, Token};
use rune::{Color, El};

use crate::theme;

include!(concat!(env!("OUT_DIR"), "/icon_name.rs"));

/// The icon ladder (`--icon-xs` … `--icon-lg`): it scales with density, so an icon inside a
/// control grows and shrinks with the control.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum IconSize {
    /// Dense inline meta.
    Xs,
    /// The default inside a control or a row.
    #[default]
    Sm,
    /// A primary, standalone icon.
    Md,
    /// Emphasis.
    Lg,
}

impl IconSize {
    pub fn token(self) -> Token {
        match self {
            IconSize::Xs => Token::IconXs,
            IconSize::Sm => Token::IconSm,
            IconSize::Md => Token::Icon,
            IconSize::Lg => Token::IconLg,
        }
    }

    /// Points in `tokens`.
    pub fn px_in(self, tokens: &Resolved) -> f32 {
        tokens.px(self.token()).unwrap_or_default()
    }

    /// Points in the current appearance.
    pub fn px(self) -> f32 {
        theme::px(self.token())
    }
}

/// One icon at a size on the ladder, in `color`.
pub fn icon(name: IconName, size: IconSize, color: Color) -> El {
    rune::icon(name.icon(), size.px()).color(color)
}

/// One icon at a size on the ladder, in a colour token.
pub fn icon_in(name: IconName, size: IconSize, color: Token) -> El {
    icon(name, size, theme::c(color))
}

/// One icon at an exact size in points (a glyph the web app sizes in `size-*` classes).
pub fn icon_px(name: IconName, size: f32, color: Color) -> El {
    rune::icon(name.icon(), size).color(color)
}
