//! The parity capture's hands and camera (NV-3, `specs/native-visual-parity.md`): a scene step
//! presses what a person would press, through the kit's test pointer on the real window, and the
//! picture is the window's own last frame (`Window::render_to_image`, a Metal readback on macOS),
//! not a screen grab. Test-support only: the app reaches it through its dev-only `parity` feature.

use std::path::Path;

use gpui_kit::test::{TestEventExt as _, TestWindowExt as _};

use crate::gpui::{point, px, App, ScrollDelta, SharedString, Window};

fn find(window: &Window, id: &str) -> Option<gpui_kit::base::test_support::ElementSnapshot> {
    window
        .try_find(SharedString::from(id.to_string()))
        .filter(|s| s.visible())
}

/// Whether an element with this id was drawn, and shows, in the last frame.
pub fn shown(window: &Window, id: &str) -> bool {
    find(window, id).is_some()
}

/// A click (the secondary button when `secondary`) on the element; false when it isn't shown.
pub fn click(window: &mut Window, id: &str, secondary: bool, cx: &mut App) -> bool {
    if !shown(window, id) {
        return false;
    }
    let id = SharedString::from(id.to_string());
    if secondary {
        window.right_click(id, cx);
    } else {
        window.click(id, cx);
    }
    true
}

/// The pointer over the element; false when it isn't shown.
pub fn hover(window: &mut Window, id: &str, cx: &mut App) -> bool {
    if !shown(window, id) {
        return false;
    }
    window.hover(SharedString::from(id.to_string()), cx);
    true
}

/// The pointer off the window: nothing shows a hover the scene didn't ask for.
pub fn park(window: &mut Window, cx: &mut App) {
    window.pointer_move(point(px(-100.), px(-100.)), None, cx); // design-literal: a pointer position off the window, not a look
}

/// Scrolls `region` until `target`'s top meets the region's top. True once it does (or the
/// region can scroll no further); false when either isn't shown.
pub fn scroll_to(window: &mut Window, region: &str, target: &str, cx: &mut App) -> bool {
    // The target may sit below the region's fold: drawn, but clipped out of sight.
    let t = window.try_find(SharedString::from(target.to_string()));
    let (Some(r), Some(t)) = (find(window, region), t) else {
        return false;
    };
    let dy = f32::from(t.bounds().top()) - f32::from(r.bounds().top());
    if dy.abs() < 1.0 {
        return true;
    }
    window.scroll(
        SharedString::from(region.to_string()),
        ScrollDelta::Pixels(point(px(0.), px(-dy))), // design-literal: a scroll distance, not a look
        cx,
    );
    true
}

/// Every findable element shown in the last frame: its id and its box (logical px, window
/// coordinates), for the parity report's box comparison.
pub fn boxes(window: &Window) -> Vec<(String, [f32; 4])> {
    gpui_kit::base::test_support::snapshots(window)
        .into_iter()
        .filter(|s| s.visible())
        .filter_map(|s| {
            let id = s.path().last()?.to_string();
            let b = s.bounds();
            Some((
                id,
                [
                    f32::from(b.origin.x),
                    f32::from(b.origin.y),
                    f32::from(b.size.width),
                    f32::from(b.size.height),
                ],
            ))
        })
        .collect()
}

/// Writes the window's last drawn frame to `path` as a PNG, at the window's scale.
pub fn write_png(window: &Window, path: &Path) -> Result<(), String> {
    let image = window
        .render_to_image()
        .map_err(|e| format!("render_to_image: {e}"))?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    image
        .save(path)
        .map_err(|e| format!("{}: {e}", path.display()))
}
