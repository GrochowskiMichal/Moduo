//! The shared interaction styling: the state layer (`docs/DESIGN_RULES.md`, "state-layer ladder"),
//! the focus ring, the minimum pointer target, the two selection recipes and the floating
//! surface. Every primitive styles itself through these, never with its own colours.

use moduo_tokens::Token;
use rune::{Color, El, Shadow};

use crate::theme;

/// How a control answers hover and press.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tone {
    /// Transparent at rest: hover is `state-hover`, press `state-active` (ghost buttons, rows).
    Quiet,
    /// Filled at rest with `state-active`: hover and press go one step up the ladder.
    Raised,
    /// Selected: `state-selected`, hover one step up.
    Selected,
}

/// The fills of one tone: rest, hover, active.
pub fn fills(tone: Tone) -> (Option<Color>, Color, Color) {
    let c = theme::c;
    match tone {
        Tone::Quiet => (None, c(Token::StateHover), c(Token::StateActive)),
        Tone::Raised => (
            Some(c(Token::StateActive)),
            c(Token::StateActiveHover),
            c(Token::StateActiveHover),
        ),
        Tone::Selected => (
            Some(c(Token::StateSelected)),
            c(Token::StateSelectedHover),
            c(Token::StateSelectedHover),
        ),
    }
}

/// Gives an interactive element its state layer and focus ring. A disabled one sits at half
/// opacity and answers nothing.
pub fn state_layer(el: El, tone: Tone, disabled: bool) -> El {
    let (rest, hover, active) = fills(tone);
    let el = match rest {
        Some(fill) => el.fill(fill),
        None => el.fill(Color::default()),
    };
    if disabled {
        return el.opacity(0.5).disabled(true);
    }
    ring(el).hover_fill(hover).press(active)
}

/// The keyboard focus ring (`focus-visible:ring-2 ring-ring`): two points, outside the box.
pub fn ring(el: El) -> El {
    el.focus_ring(2.0, 0.0, theme::c(Token::Ring)) // design-literal: ring-2, no offset
}

/// The smallest pointer target (`--hit-min`, `.hit-min` in global.css).
pub fn hit_min(el: El) -> El {
    let min = theme::px(Token::HitMin);
    el.min_w(min).min_h(min)
}

/// A selected row: the tint and an inset ring at the selection edge (`SELECTED_ROW`). The ring is
/// an inset shadow, as in CSS, so selecting a row never moves its content.
pub fn selected_row(el: El) -> El {
    el.fill(theme::c(Token::StateSelected))
        .box_shadow(inset_ring(theme::c(Token::StateSelectedEdge)))
}

/// A one-point ring drawn inside the box.
pub fn inset_ring(color: Color) -> Shadow {
    Shadow {
        x: 0.0,
        y: 0.0,
        blur: 0.0,
        spread: 1.0, // design-literal: ring-1
        color,
        inset: true,
    }
}

/// A selected card or option: the tint and the 32% ring (`SELECTED_OPTION`). Its unselected
/// state carries a transparent 1px border too, so the box keeps its size.
pub fn selected_option(el: El) -> El {
    el.fill(theme::c(Token::StateSelected))
        .border(1.0, theme::c(Token::StateSelectedRing))
}

/// Anything that floats (popovers, menus, tooltips): the popover fill, a hairline, radius md and
/// the medium shadow (`FLOATING_SURFACE`; `docs/DESIGN_RULES.md` R13).
pub fn floating_surface(el: El) -> El {
    let mut el = el
        .fill(theme::c(Token::Popover))
        .border(1.0, theme::c(Token::Hairline))
        .radius(theme::px(Token::RadiusMd));
    for s in shadow(Token::ShadowMd) {
        el = el.box_shadow(s);
    }
    el
}

/// A hairline border (`border border-hairline`).
pub fn hairline(el: El) -> El {
    el.border(1.0, theme::c(Token::Hairline))
}

/// A shadow token as Rune shadows (one element can carry several).
pub fn shadow(token: Token) -> Vec<Shadow> {
    theme::tokens()
        .shadows(token)
        .unwrap_or_default()
        .iter()
        .map(|s| Shadow {
            x: s.x,
            y: s.y,
            blur: s.blur,
            spread: s.spread,
            color: theme::to_color(s.color),
            inset: s.inset,
        })
        .collect()
}

/// Applies every shadow of a token.
pub fn with_shadow(mut el: El, token: Token) -> El {
    for s in shadow(token) {
        el = el.box_shadow(s);
    }
    el
}
