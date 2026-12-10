//! NF-30 (AC11): three resizable panels per module, sizes and open state kept per device with the
//! minimums held, and a bottom bar whose toggles hide a panel and hand focus to the centre.

mod support;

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

/// NV-7 (AC5): the bottom bar's centre holds Search, Quick capture and Create new, each named
/// with its key, and each hands its stand-in to the module.
#[test]
fn the_bottom_bar_buttons_open_their_stand_ins() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 800.0));
    if cfg!(target_os = "macos") {
        assert_eq!(label(&rt, "bar-search").as_deref(), Some("Search (⌘K)"));
        assert_eq!(
            label(&rt, "bar-compose").as_deref(),
            Some("Quick capture (⌘⇧K)")
        );
        assert_eq!(label(&rt, "bar-create").as_deref(), Some("Create new (⌘N)"));
    }
    // Quick capture opens a dialog over the bar: one window per button.
    for (key, want) in [
        ("bar-search", BarAction::Search),
        ("bar-compose", BarAction::Compose),
        ("bar-create", BarAction::Create),
    ] {
        let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 800.0));
        click(&mut rt, key);
        assert_eq!(rt.state.bar_requests, [want], "{key}");
    }
    click(&mut rt, "bar-compose");
    use moduo_tasks_ui::TasksHost as _;
    assert_eq!(
        rt.state.tasks().place(),
        "inbox",
        "Quick capture lands in the Inbox"
    );
}
