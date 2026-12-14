//! Helpers the overlay tests share: finding elements, pressing keys and pointers, settling.
#![allow(dead_code)]

use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{Key, KeyEvent, Mods, Runtime};

/// Runs frames until the runtime rests (entrances and exits settled), at most two seconds.
pub fn settle<S: 'static>(rt: &mut Runtime<S>) {
    for _ in 0..120 {
        rt.frame(1.0 / 60.0);
    }
}

/// The live (mounted, not leaving) element keyed `key`.
pub fn live<S: 'static>(rt: &Runtime<S>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

pub fn is_open<S: 'static>(rt: &Runtime<S>, key: &str) -> bool {
    live(rt, key).is_some()
}

pub fn rect<S: 'static>(rt: &Runtime<S>, key: &str) -> [f32; 4] {
    live(rt, key).unwrap_or_else(|| panic!("no {key}")).rect
}

pub fn focused<S: 'static>(rt: &Runtime<S>, key: &str) -> bool {
    live(rt, key).is_some_and(|e| e.focused)
}

pub fn focused_key<S: 'static>(rt: &Runtime<S>) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|e| e.focused && !e.exiting)
        .and_then(|e| e.key)
}

/// Whether the row keyed `key` is the highlighted one.
pub fn highlighted<S: 'static>(rt: &Runtime<S>, key: &str) -> bool {
    live(rt, key).is_some_and(|e| e.item_selected)
}

/// The checked state assistive technology reads for `key`.
pub fn checked<S: 'static>(rt: &Runtime<S>, key: &str) -> Option<bool> {
    let tree = rt.accessibility_tree();
    tree.nodes
        .iter()
        .find(|(_, n)| n.author_id() == Some(key))
        .and_then(|(_, n)| match format!("{:?}", n.toggled()).as_str() {
            "Some(True)" => Some(true),
            "Some(False)" => Some(false),
            _ => None,
        })
}

/// A left click at the middle of `key`, then settles.
pub fn click<S: 'static>(rt: &mut Runtime<S>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    click_at(rt, x, y);
}

pub fn click_at<S: 'static>(rt: &mut Runtime<S>, x: f32, y: f32) {
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    settle(rt);
}

pub fn right_click_at<S: 'static>(rt: &mut Runtime<S>, x: f32, y: f32) {
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.secondary_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.secondary_up(x, y);
    settle(rt);
}

pub fn hover<S: 'static>(rt: &mut Runtime<S>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to hover"));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
}

pub fn key<S: 'static>(rt: &mut Runtime<S>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    settle(rt);
}

pub fn type_text<S: 'static>(rt: &mut Runtime<S>, text: &str) {
    for ch in text.chars() {
        key(rt, Key::Text(ch.to_string()));
    }
}
