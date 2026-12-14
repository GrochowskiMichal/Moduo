//! Keyboard focus: a ring only when focus came from the keyboard (`focus-visible`), outside the
//! box in the ring colour at full strength (`focus-visible:ring-2 ring-ring`, button.tsx; TH-2,
//! Maciej's call). Rune draws it outside the border box, so it moves nothing and keeps a
//! control's own border.
//!
//! A filled control (a primary or destructive button, a checked checkbox or switch, the done
//! toggle, the selected calendar day) adds [`inner_gap`]: a 2 px band in the panel colour inside
//! its box, or the ring would vanish into a fill of its own colour
//! (`focus-visible:inset-ring-2 inset-ring-card`, TH-2 option A).
//!
//! A text field marks focus on its own 1 px edge in the ring colour, also at full strength
//! (`border-ring`, themes call 21: [`edge_color`]); a frameless one draws nothing, its caret is
//! the mark (themes call 22).
//!
//! Rune tracks focus-visible itself: a press focuses without a ring, Tab and the arrows with
//! one. A handler that needs to know asks [`ring_visible`]; tests read `focus_visible` on the
//! element.

use moduo_tokens::Token;
use rune::{Color, El, Shadow, Tx};

use crate::theme;

/// The ring's width (`ring-2`).
pub const RING_WIDTH: f32 = 2.0; // design-literal: ring-2

/// The inner gap's width on a filled control (`inset-ring-2`).
pub const GAP_WIDTH: f32 = 2.0; // design-literal: inset-ring-2

/// A field's focus edge, and a rail rename row's (`ring-1`, `FIELD_EDGE` in nav-row.tsx).
pub const EDGE_WIDTH: f32 = 1.0; // design-literal: a 1 px edge

/// Whether a focus change a handler sees should show the ring: focused, and the last input
/// was a key.
pub fn ring_visible(focused: bool, tx: &Tx) -> bool {
    focused && tx.focus_visible()
}

/// The ring's colour (`ring-ring`, full strength since TH-2).
pub fn ring_color() -> Color {
    theme::c(Token::Ring)
}

/// A focused field's 1 px edge (`focus-visible:border-ring`, full strength since themes call 21).
pub fn edge_color() -> Color {
    theme::c(Token::Ring)
}

/// The ring as a shadow: two points outside the box, sharp (for a box that draws its own
/// focus, such as a read-only frameless field's shell).
pub fn ring_shadow() -> Shadow {
    shadow_in(ring_color())
}

/// The invalid ring (`aria-invalid:ring-destructive/40`), as a shadow.
pub fn invalid_ring_shadow() -> Shadow {
    shadow_in(theme::c_alpha(Token::Destructive, 40.0))
}

/// The inner gap as an inset shadow, for a box that knows it has keyboard focus itself (a
/// calendar day under the grid's cursor).
pub fn inner_gap_shadow() -> Shadow {
    Shadow {
        x: 0.0,
        y: 0.0,
        blur: 0.0,
        spread: GAP_WIDTH,
        color: theme::c(Token::Card),
        inset: true,
    }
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

/// Shows the ring on a box while focus is anywhere inside it, from the pointer or the keyboard.
pub fn within_ring(el: El) -> El {
    el.focus_within_ring(RING_WIDTH, 0.0, ring_color()) // design-literal: no offset, outside the box
}

/// The 1 px focus edge on a row that holds a text field (a rail rename, a new view's name):
/// drawn while the field has focus, from the pointer or the keyboard (`ring-1 ring-ring`).
pub fn within_edge(el: El) -> El {
    el.focus_within_ring(EDGE_WIDTH, 0.0, edge_color()) // design-literal: no offset, outside the box
}

/// The key of the gap layer [`inner_gap`] lays over the control keyed `key`.
pub fn gap_key(key: &str) -> String {
    format!("{key}-focus-gap")
}

/// A filled control's inner gap: a layer over the control keyed `key` that draws a band in the
/// panel colour just inside its box while the keyboard has that control focused, so the ring
/// outside reads against the fill. Add it as the control's last child; `radius` is the control's.
pub fn inner_gap(key: &str, radius: f32) -> El {
    rune::el()
        .key(gap_key(key))
        .pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0))
        .radius(radius)
        .focus_ring_for(key, GAP_WIDTH, -GAP_WIDTH, theme::c(Token::Card)) // design-literal: inside the box
}
