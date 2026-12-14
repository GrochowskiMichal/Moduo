//! The tooltip (`tooltip.tsx`): a small floating surface with the label, after 150ms of hover.
//!
//! Rune draws tooltips itself from an element's help text ([`rune::El::help`]), so a tooltip is
//! not an overlay a view mounts: give the element its text with [`tooltip`] (or
//! [`tooltip_hint`] for a key after it) and the window draws it in Moduo's look, which
//! [`super::popover::Overlays::new`] installs on every view pass ([`install`]). The look is the
//! floating surface (`style::floating_surface`): the popover fill, a hairline, radius md and the
//! medium shadow, `px-2 py-1` round `text-xs`.

use std::time::Duration;

use moduo_tokens::Token;
use rune::{Color, Cx, El, HelpLook};

use crate::space::sp;
use crate::text::{self, Family};
use crate::{motion, style, theme};

/// How long a pointer rests before the tooltip shows (the provider's delay in tooltip.tsx).
pub const TOOLTIP_DELAY: Duration = Duration::from_millis(150);

/// Radix's `skipDelayDuration`: moving to the next tooltip within this shows it at once.
const SKIP_DELAY: Duration = Duration::from_millis(300);

/// Moduo's tooltip look, from tokens in the current appearance.
pub fn tooltip_look() -> HelpLook {
    let t = theme::tokens();
    let pop = motion::spec(motion::Pattern::Pop, &t);
    let font = text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular);
    // `global-bottom-bar.tsx` BarButton: the key is `ml-2 font-mono text-xs text-muted-foreground`.
    let key_font = text::font(Family::Mono, Token::TextXs, Token::FontWeightRegular);
    HelpLook::system(theme::is_dark())
        .fill(theme::c(Token::Popover))
        .ink(theme::c(Token::PopoverForeground))
        .ring(1.0, theme::c(Token::Hairline)) // design-literal: the surface's hairline, 1px
        .radius(theme::px(Token::RadiusMd))
        .padding(sp(2.), sp(1.))
        .font(font)
        .max_width(None)
        .gap(sp(1.))
        .margin(sp(2.))
        .delay(TOOLTIP_DELAY.as_secs_f64())
        .skip_delay(SKIP_DELAY.as_secs_f64())
        .on_focus(true)
        .fade(
            pop.fade.as_secs_f64(),
            pop.fade.as_secs_f64(),
            pop.scale_from,
        )
        .shadows(style::shadow(Token::ShadowMd))
        .keycaps(
            Color::TRANSPARENT,
            theme::c(Token::MutedForeground),
            key_font,
            false,
        )
        .keycap_shape(key_font.line_height, 0.0, 0.0, 0.0, sp(2.))
}

/// Sets Moduo's tooltip look for this window's view pass. [`super::popover::Overlays::new`]
/// calls it, so a window that mounts its overlays through [`super::popover::root`] needs nothing
/// more.
pub fn install<S: 'static>(cx: &mut Cx<S>) {
    cx.help_look(tooltip_look());
}

/// Gives `el` a tooltip (and its accessible description).
pub fn tooltip(el: El, text: impl Into<String>) -> El {
    el.help(text)
}

/// A tooltip whose text is followed by its key (`global-bottom-bar.tsx` BarButton: `ml-2
/// font-mono text-xs text-muted-foreground`).
pub fn tooltip_hint(el: El, text: impl Into<String>, hint: Option<&str>) -> El {
    let el = el.help(text);
    match hint {
        Some(h) if !h.is_empty() => el.help_keys([h]),
        _ => el,
    }
}
