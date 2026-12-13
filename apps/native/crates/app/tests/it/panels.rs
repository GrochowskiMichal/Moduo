//! NF-30 (AC11): three resizable panels per module, sizes and open state kept per device with the
//! minimums held, and a bottom bar whose toggles hide a panel and hand focus to the centre.

use crate::support;

use moduo_app::panels::{BarAction, Layouts, LEFT_MIN, RIGHT_MIN};
use moduo_app::workspaces::Access;
use support::*;

#[test]
fn sizes_and_open_state_persist_minimums_hold() {
    let d = dir("panels-persist");
    let mut layouts = Layouts::new(&d);
    layouts.set_sizes("tasks", 100.0, 120.0);
    let l = layouts.get("tasks");
    assert_eq!(
        (l.left, l.right),
        (LEFT_MIN, RIGHT_MIN),
        "never below 240 and 280"
    );
    layouts.set_sizes("tasks", 300.0, 420.0);
    layouts.toggle_left("tasks");
    let again = Layouts::new(&d).get("tasks");
    assert_eq!(
        (again.left, again.right),
        (300.0, 420.0),
        "sizes survive a restart"
    );
    assert!(!again.left_open, "and so does a closed panel");
    assert!(again.right_open);
}

#[test]
fn each_module_keeps_its_own_layout() {
    let d = dir("panels-per-module");
    let mut layouts = Layouts::new(&d);
    layouts.toggle_right("tasks");
    layouts.set_sizes("tasks", 320.0, 300.0);
    let notes = layouts.get("notes");
    assert!(
        notes.right_open && notes.left_open,
        "another module opens as it was"
    );
    assert_ne!(notes.left, 320.0);
}

#[test]
fn a_toggle_hides_a_panel_and_gives_focus_to_the_centre() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 800.0));
    assert!(shown(&rt, "panel-left"));
    assert!(shown(&rt, "panel-right"));
    assert_eq!(
        label(&rt, "toggle-left").as_deref(),
        Some("Collapse left panel")
    );
    click(&mut rt, "toggle-left");
    step(&mut rt);
    assert!(!shown(&rt, "panel-left"), "the left panel is hidden");
    assert_eq!(
        rt.presented_focus_key(),
        Some("panel-center"),
        "focus goes to the centre"
    );
    assert_eq!(
        label(&rt, "toggle-left").as_deref(),
        Some("Expand left panel")
    );
    click(&mut rt, "toggle-right");
    step(&mut rt);
    assert!(!shown(&rt, "panel-right"));
    assert_eq!(rt.presented_focus_key(), Some("panel-center"));
    assert!(
        !rt.state.layouts.get("tasks").left_open,
        "kept for the next start"
    );
}

/// LC-3: New and Search sit in the top bar, each named with its key, and hand their stand-ins to
/// the module; the bottom bar keeps none of them, and Quick capture keeps only its key (⌘⇧K).
#[test]
fn new_and_search_moved_to_the_top_bar_and_capture_keeps_its_key() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    if cfg!(target_os = "macos") {
        assert_eq!(label(&rt, "top-search").as_deref(), Some("Search (⌘K)"));
        assert_eq!(label(&rt, "top-new").as_deref(), Some("Create new (⌘N)"));
    }
    for gone in ["bar-search", "bar-compose", "bar-create"] {
        assert!(!shown(&rt, gone), "{gone} left the bottom bar");
    }
    for (key, want) in [
        ("top-search", BarAction::Search),
        ("top-new", BarAction::Create),
    ] {
        let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
        click(&mut rt, key);
        assert_eq!(rt.state.bar_requests, [want], "{key}");
    }
    chord(&mut rt, 'k', true);
    assert_eq!(
        rt.state.bar_requests,
        [BarAction::Compose],
        "⌘⇧K still captures"
    );
    use moduo_tasks_ui::TasksHost as _;
    assert_eq!(
        rt.state.tasks().place(),
        "inbox",
        "Quick capture lands in the Inbox"
    );
}
