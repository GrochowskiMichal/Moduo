//! The appearance the app draws in, and the tokens it resolves to. Switching it (theme, shade,
//! accent, density, radius, font, motion) re-resolves every token; the next view pass draws in
//! the new values everywhere, without a restart (specs/native-foundation.md, AC3).
//!
//! Rune runs every view and handler on the UI thread, so the current theme is a thread-local:
//! a primitive reads `theme::c(Token::Primary)` without a context argument, the way a React
//! component reads a CSS variable.

use std::cell::RefCell;
use std::rc::Rc;
use std::time::Duration;

use moduo_tokens::{Appearance, Resolved, Rgba, Token, Tokens};
use rune::Color;

struct Theme {
    tokens: Rc<Tokens>,
    appearance: Appearance,
    resolved: Rc<Resolved>,
    no_caret: bool,
    /// Bumped by every switch: a cached subtree (`rune::memo`, `rune::region`) keys on it.
    epoch: u64,
}

impl Theme {
    fn new(tokens: Rc<Tokens>, appearance: Appearance) -> Self {
        let resolved = Rc::new(tokens.resolve(&appearance));
        Theme {
            tokens,
            appearance,
            resolved,
            no_caret: false,
            epoch: 0,
        }
    }
}

thread_local! {
    static THEME: RefCell<Theme> = RefCell::new(Theme::new(Rc::new(Tokens::load()), Appearance::default()));
}

/// Switches the appearance everywhere: the next view pass draws in it.
pub fn set_appearance(appearance: Appearance) {
    THEME.with(|t| {
        let mut t = t.borrow_mut();
        let tokens = t.tokens.clone();
        let (no_caret, epoch) = (t.no_caret, t.epoch);
        *t = Theme::new(tokens, appearance);
        t.no_caret = no_caret;
        t.epoch = epoch + 1;
    });
}

/// Hide every text field's caret from now on, for still captures (the parity harness).
pub fn hide_caret() {
    THEME.with(|t| {
        let mut t = t.borrow_mut();
        t.no_caret = true;
        t.epoch += 1;
    });
}

/// Which appearance the tokens resolve in, as a number that changes with every switch. Rune's
/// own memo version covers dark mode and scale only, so a subtree cached across view passes
/// (a list row's `rune::memo`, a surface's region) puts this in its version.
pub fn epoch() -> u64 {
    THEME.with(|t| t.borrow().epoch)
}

pub fn caret_hidden() -> bool {
    THEME.with(|t| t.borrow().no_caret)
}

/// A text field's caret colour: `fg`, or transparent while a still capture hides carets.
pub fn caret(fg: Color) -> Color {
    if caret_hidden() {
        Color::TRANSPARENT
    } else {
        fg
    }
}

/// The current appearance.
pub fn appearance() -> Appearance {
    THEME.with(|t| t.borrow().appearance.clone())
}

/// Every token in the current appearance.
pub fn tokens() -> Rc<Resolved> {
    THEME.with(|t| t.borrow().resolved.clone())
}

/// True unless the appearance asks for the light theme.
pub fn is_dark() -> bool {
    THEME.with(|t| t.borrow().appearance.attr("theme") != Some("light"))
}

/// A colour token, ready to draw. A token that is not a colour draws transparent.
pub fn c(token: Token) -> Color {
    to_color(tokens().color(token).unwrap_or(Rgba::TRANSPARENT))
}

/// A colour token at `pct`% of its alpha (`bg-primary/90`).
pub fn c_alpha(token: Token, pct: f32) -> Color {
    to_color(
        tokens()
            .color(token)
            .unwrap_or(Rgba::TRANSPARENT)
            .alpha(pct),
    )
}

/// A length token, in points (a CSS pixel is a point). A token that is not a length reads 0.
pub fn px(token: Token) -> f32 {
    tokens().px(token).unwrap_or_default()
}

/// A number token (weights, leading, scale).
pub fn number(token: Token) -> f32 {
    tokens().number(token).unwrap_or_default()
}

/// A duration token. Under reduced motion the movement ones read 0.
pub fn duration(token: Token) -> Duration {
    duration_of(&tokens(), token)
}

/// A duration token in whole microseconds: a token says 180ms, and 180ms is what it reads.
pub fn duration_of(tokens: &Resolved, token: Token) -> Duration {
    Duration::from_micros((tokens.ms(token).unwrap_or_default() * 1000.0).round() as u64)
}

/// A token colour (gamma-encoded sRGB, straight alpha, as CSS has it) as Rune's linear colour.
pub fn to_color(c: Rgba) -> Color {
    let c = c.clipped();
    Color {
        r: rune::color::srgb_decode(c.r),
        g: rune::color::srgb_decode(c.g),
        b: rune::color::srgb_decode(c.b),
        a: c.a,
    }
}

/// True when movement is off (the app's motion setting or the system's): the movement tokens
/// resolve to 0 then, so every pattern becomes a fade.
pub fn reduced_motion() -> bool {
    duration(Token::MotionBase).is_zero()
}
