//! Keyboard focus: a ring only when focus came from the keyboard (`focus-visible`), outside the
//! box in the ring colour at half strength (`focus-visible:ring-2 ring-ring/50`, button.tsx).
//! Rune draws it outside the border box, so it moves nothing and keeps a control's own border.
//!
//! Rune tracks focus-visible itself: a press focuses without a ring, Tab and the arrows with
//! one. A handler that needs to know asks [`ring_visible`]; tests read `focus_visible` on the
//! element.

use moduo_tokens::Token;
use rune::{Color, El, Shadow, Tx};

use crate::theme;

/// The ring's width (`ring-2`).
pub const RING_WIDTH: f32 = 2.0; // design-literal: ring-2

/// Whether a focus change a handler sees should show the ring: focused, and the last input
/// was a key.
pub fn ring_visible(focused: bool, tx: &Tx) -> bool {
    focused && tx.focus_visible()
}

/// The ring's colour (`ring-ring/50`).
pub fn ring_color() -> Color {
    theme::c_alpha(Token::Ring, 50.0)
}

/// The ring as a shadow: two points outside the box, sharp (for a box that draws its own
/// focus, such as a text field's shell).
pub fn ring_shadow() -> Shadow {
    shadow_in(ring_color())
}

/// The invalid ring (`aria-invalid:ring-destructive/40`), as a shadow.
pub fn invalid_ring_shadow() -> Shadow {
    shadow_in(theme::c_alpha(Token::Destructive, 40.0))
}

fn shadow_in(color: Color) -> Shadow {
    Shadow {
        x: 0.0,
        y: 0.0,
        blur: 0.0,
        spread: RING_WIDTH,
        color,
        inset: false,
    }
}

/// Shows the ring on a focusable element while it has keyboard focus.
pub fn ring(el: El) -> El {
    el.focus_ring(RING_WIDTH, 0.0, ring_color()) // design-literal: no offset, outside the box
}

/// Shows the ring on a box while focus is anywhere inside it, from the pointer or the keyboard
/// (a text field's shell: `focus-within`).
pub fn within_ring(el: El) -> El {
    el.focus_within_ring(RING_WIDTH, 0.0, ring_color()) // design-literal: no offset, outside the box
}
