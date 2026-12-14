//! The shaped widths `text::Label::exact` lays out, kept for a builder that places a run of them on
//! the next frame (a row's counts). GPUI takes a measured text box up to the next device pixel, so
//! boxes side by side drift by up to half a pixel each; knowing the exact widths, a builder can cut
//! each box from snapped cumulative offsets instead, as Chromium's one inline run lands.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;

use gpui_kit::SharedString;

type Key = (SharedString, u32, bool);

thread_local! {
    static WIDTHS: RefCell<HashMap<Key, f32>> = RefCell::new(HashMap::new());
    static SCALE: Cell<f32> = const { Cell::new(2.) };
}

fn key(text: &SharedString, font_px: f32, tabular: bool) -> Key {
    (text.clone(), (font_px * 64.).round() as u32, tabular)
}

/// Notes a laid-out label's shaped width and the window's scale.
pub(crate) fn record(text: &SharedString, font_px: f32, tabular: bool, width: f32, scale: f32) {
    SCALE.with(|s| s.set(scale));
    WIDTHS.with(|w| {
        w.borrow_mut().insert(key(text, font_px, tabular), width);
    });
}

/// A label's shaped width at a size, once one has been laid out.
pub fn width(text: &str, font_px: f32, tabular: bool) -> Option<f32> {
    WIDTHS.with(|w| {
        w.borrow()
            .get(&key(
                &SharedString::from(text.to_string()),
                font_px,
                tabular,
            ))
            .copied()
    })
}

/// A length on the device pixel grid the last label was laid out on (half up, as the layout).
pub fn snap(x: f32) -> f32 {
    let s = SCALE.with(Cell::get);
    (x * s + 0.5).floor() / s
}
