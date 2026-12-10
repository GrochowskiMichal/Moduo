//! What the gallery's tests share: mounting the window headless, settling, finding and pressing.
#![allow(dead_code)]

use moduo_gallery::{view, Gallery, WINDOW};
use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{Env, Runtime};

/// The gallery window, `setup` applied to its first state, settled.
pub fn mount(setup: impl FnOnce(&mut Gallery)) -> Runtime<Gallery> {
    mount_sized(setup, WINDOW)
}

pub fn mount_sized(setup: impl FnOnce(&mut Gallery), size: (f32, f32)) -> Runtime<Gallery> {
    let mut g = Gallery::default();
    setup(&mut g);
    let mut rt = Runtime::new(g, view, size, Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

/// Runs frames until entrances and exits settle.
pub fn settle<S: 'static>(rt: &mut Runtime<S>) {
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
}

/// The live (mounted, not leaving) element keyed `key`.
pub fn live<S: 'static>(rt: &Runtime<S>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

/// A left click at the middle of `key`, then settles.
pub fn click<S: 'static>(rt: &mut Runtime<S>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    settle(rt);
}

/// Reads something from the window's state.
pub fn read<T: 'static>(rt: &mut Runtime<Gallery>, f: impl FnOnce(&Gallery) -> T) -> T {
    let mut out = None;
    rt.update(|s, _| out = Some(f(s)));
    out.expect("update ran")
}
