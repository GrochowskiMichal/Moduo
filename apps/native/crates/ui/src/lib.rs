//! Moduo's primitives and the one door to Rune.
//!
//! Every other crate draws through this one: it is the only crate that may name the component
//! library (`rune_kit`; `apps/native/tests/boundaries.rs` fails otherwise), the way React features
//! use the shadcn wrappers and never Radix itself. Rune's core (elements, layout, text, the app
//! loop) is re-exported as [`rune`].
//!
//! The model (Rune's): a window holds one state value `S`; a view is a plain function
//! `fn(&S, &mut Cx<S>) -> El` that runs again after every handler; handlers are closures over
//! `&mut S`. Primitives here are builders that end in `.build()` and return an [`rune::El`];
//! the ones that call back are generic over the caller's state type (`on_press(|s: &mut S| ..)`).

pub use rune;

/// The design tokens, as the rest of the app names them.
pub use moduo_tokens as tokens;
pub use moduo_tokens::Token;

/// Civil dates (a due day is a calendar day, never an instant).
pub use jiff::civil;

pub mod clock;
pub mod dates;
pub mod focus;
pub mod fonts;
pub mod icon;
pub mod kit;
pub mod mark;
pub mod motion;
pub mod primitives;
pub mod region;
pub mod space;
pub mod style;
pub mod text;
pub mod theme;

pub use icon::{IconName, IconSize};
pub use space::sp;
pub use text::{Family, TextRole};

/// The smallest window (specs/native-foundation.md: never smaller than 1024×700).
pub const MIN_WINDOW: (f32, f32) = (1024.0, 700.0);

/// A window spec with Moduo's fonts, families and minimum size: every window the app opens
/// starts here.
pub fn spec<S: 'static>(
    title: &'static str,
    size: (f32, f32),
    init: fn() -> S,
    view: fn(&S, &mut rune::Cx<S>) -> rune::El,
) -> rune::AppSpec<S> {
    rune::AppSpec {
        min_size: Some(MIN_WINDOW),
        fonts: fonts::FACES,
        families: fonts::FAMILIES,
        ..rune::AppSpec::new(title, size, init, view)
    }
}
