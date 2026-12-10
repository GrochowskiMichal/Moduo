//! The component library's theme, pointed at Moduo's tokens: rune-kit draws its own parts (text
//! editors, scroll bars, date grids) from a `Kit`, so nothing it draws strays from the tokens.
//! Built per view pass from the current appearance; only `moduo-ui` sees it.

use moduo_tokens::Token;
use rune_kit::{Kit, PaletteSeed, StateColors};

use crate::theme::{c, is_dark, px};

/// The kit in the current appearance.
pub(crate) fn kit() -> Kit {
    let mut k = Kit::from_palette(PaletteSeed {
        bg: c(Token::Background),
        fg: c(Token::Foreground),
        accent: c(Token::Primary),
    });
    k.dark = is_dark();
    let p = &mut k.c;
    p.page = c(Token::Background);
    p.bg_base = c(Token::Background);
    p.layer_01 = c(Token::Card);
    p.layer_02 = c(Token::Popover);
    p.layer_03 = c(Token::StateActive);
    p.bg_accent = c(Token::Primary);
    p.text_base = c(Token::Foreground);
    p.text_muted = c(Token::MutedForeground);
    p.text_faint = c(Token::MutedForeground);
    p.text_accent = c(Token::Primary);
    p.icon_base = c(Token::Foreground);
    p.icon_muted = c(Token::MutedForeground);
    p.icon_faint = c(Token::MutedForeground);
    p.border_muted = c(Token::Hairline);
    p.border_base = c(Token::Hairline);
    p.border_strong = c(Token::Input);
    p.border_focus = c(Token::Ring);
    p.hover = c(Token::StateHover);
    p.pressed = c(Token::StateActive);
    let state = |bg: Token, fg: Token| StateColors {
        bg: c(bg),
        fg: c(fg),
        border: c(bg),
        icon: c(bg),
    };
    p.success = state(Token::Success, Token::SuccessForeground);
    p.warning = state(Token::Warning, Token::WarningForeground);
    p.danger = state(Token::Danger, Token::DangerForeground);
    p.info = state(Token::Info, Token::InfoForeground);
    let _ = px(Token::RadiusMd);
    k
}
