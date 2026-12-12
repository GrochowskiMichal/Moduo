//! A one-pixel rule in the border colour (`separator.tsx`).

use moduo_tokens::Token;
use rune::El;

use crate::space::sp;
use crate::theme;

/// A rule (`<Separator>`), across its parent or down it.
#[derive(Clone, Copy, Debug)]
pub struct Separator {
    vertical: bool,
}

impl Separator {
    pub fn horizontal() -> Self {
        Self { vertical: false }
    }

    pub fn vertical() -> Self {
        Self { vertical: true }
    }

    pub fn build(self) -> El {
        let line = rune::el().fill(theme::c(Token::Border));
        if self.vertical {
            // As tall as the row it sits in.
            line.w(sp(0.25)).self_stretch()
        } else {
            line.h(sp(0.25)).w_full()
        }
    }
}
