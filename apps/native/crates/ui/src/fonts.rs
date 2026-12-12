//! The faces the app draws text with: Geist and Geist Mono, at the weights it uses. They are the
//! web app's own files (`apps/app/src/global.css` imports the @fontsource woff2), unpacked to
//! TTF by `bun run native:fonts` so text measures the same in both apps. OFL,
//! `assets/fonts/OFL.txt`. Rune's `AppSpec::fonts` replaces its built-in Inter with these, and
//! `AppSpec::families` makes them the sans and mono slots.

macro_rules! face {
    ($name:literal) => {
        include_bytes!(concat!("../../../assets/fonts/", $name, ".ttf")) as &[u8]
    };
}

/// The sans and mono families, as `AppSpec::families` takes them.
pub const FAMILIES: (&str, &str) = ("Geist", "Geist Mono");

/// Every bundled face.
pub static FACES: &[&[u8]] = &[
    face!("Geist-Regular"),
    face!("Geist-Medium"),
    face!("Geist-SemiBold"),
    face!("Geist-Bold"),
    face!("GeistMono-Regular"),
    face!("GeistMono-Medium"),
];
