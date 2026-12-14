//! The faces the app draws text with: Geist and Geist Mono, at the weights it uses. They are the
//! web app's own files (`apps/app/src/global.css` imports the @fontsource woff2), unpacked to
//! TTF by `bun run native:fonts` so text measures the same in both apps. OFL,
//! `assets/fonts/OFL.txt`. Geist's latin file covers Polish (`tests/text.rs` checks it); Geist
//! Mono's latin file does not, and the web app's second latin-ext file can't join it here, so
//! Polish letters in code fall back to the system font.

use std::borrow::Cow;

use gpui_kit::App;

macro_rules! face {
    ($name:literal) => {
        (
            $name,
            include_bytes!(concat!("../../../assets/fonts/", $name, ".ttf")) as &[u8],
        )
    };
}

/// The families the faces belong to, the default first.
pub const FAMILIES: [&str; 2] = ["Geist", "Geist Mono"];

/// Every bundled face, by file name.
pub static FACES: &[(&str, &[u8])] = &[
    face!("Geist-Regular"),
    face!("Geist-Medium"),
    face!("Geist-SemiBold"),
    face!("Geist-Bold"),
    face!("GeistMono-Regular"),
    face!("GeistMono-Medium"),
];

/// Hands every face to GPUI's text system. Call once, before the first window draws.
pub fn load(cx: &mut App) {
    let faces = FACES
        .iter()
        .map(|(_, bytes)| Cow::Borrowed(*bytes))
        .collect();
    cx.text_system()
        .add_fonts(faces)
        .expect("the bundled fonts load");
}
