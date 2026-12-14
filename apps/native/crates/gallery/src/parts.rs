//! The page furniture every section shares: a titled block, a wrapping line, a column, text.

use moduo_tokens::Token;
use moduo_ui::primitives::Eyebrow;
use moduo_ui::rune::{col, row, El};
use moduo_ui::{text, theme, TextRole};

/// A titled block: the eyebrow, then the body, with the page's gap below.
pub fn block(title: &str, body: El) -> El {
    col()
        .gap(theme::px(Token::PanelGap))
        .pb(theme::px(Token::PanelInset))
        .child(Eyebrow::new(title).build())
        .child(body)
}

/// A wrapping row of things, centred on one line.
pub fn line() -> El {
    row().flex_wrap().center_y().gap(theme::px(Token::PanelGap))
}

/// A column of things at the panel gap.
pub fn stack() -> El {
    col().gap(theme::px(Token::PanelGap))
}

/// The rail's width: the unit the pages size their demos in.
pub fn rail() -> f32 {
    theme::px(Token::WidthRail)
}

/// Body text.
pub fn body(content: impl Into<String>) -> El {
    text::role_text(TextRole::Body, content)
}

/// Body text, muted.
pub fn muted(content: impl Into<String>) -> El {
    text::styled(content, TextRole::Body.style(), Token::MutedForeground)
}

/// A hairline frame round `el`, for demos that need an edge to be seen.
pub fn framed(el: El) -> El {
    col()
        .radius(theme::px(Token::RadiusMd))
        .border(1.0, theme::c(Token::Hairline))
        .child(el)
}
