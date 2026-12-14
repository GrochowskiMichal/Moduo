//! NF-30 (AC11): three resizable panels per module, sizes and open state kept per device with the
//! minimums held, and a bottom bar whose toggles hide a panel and hand focus to the centre.

use std::path::PathBuf;

use std::cell::RefCell;
use std::rc::Rc;

use moduo_app::panels::{BarAction, Layouts, PanelsShell, LEFT_MIN, RIGHT_MIN};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{self, prelude::*, px, size, Entity, TestAppContext};

fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("moduo-panels-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[test]
fn sizes_and_open_state_persist_minimums_hold() {
    let d = dir("persist");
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
    let d = dir("per-module");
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

#[gpui::test]
fn a_toggle_hides_a_panel_and_gives_focus_to_the_centre(cx: &mut TestAppContext) {
    let d = dir("toggle");
    cx.update(moduo_ui::init);
    let (_shell, vcx) = cx.add_window_view(move |window, cx| {
        let layouts: Entity<Layouts> = cx.new(|_| Layouts::new(&d));
        PanelsShell::new("tasks", layouts, window, cx)
    });
    vcx.simulate_resize(size(px(1280.), px(800.)));
    vcx.update(|window, _| window.activate_window());
    vcx.run_until_parked();
    vcx.update(|window, cx| {
        assert!(window.find("panel-left").visible());
        assert!(window.find("panel-right").visible());
        assert_eq!(
            window.find("toggle-left").label(),
            Some("Collapse left panel")
        );
        window.click("toggle-left", cx);
    });
    vcx.run_until_parked();
    vcx.update(|window, cx| {
        assert!(
            window.try_find("panel-left").is_none_or(|p| !p.visible()),
            "the left panel is hidden"
        );
        assert_eq!(
            window.find("panel-center").focused(),
            Some(true),
            "focus goes to the centre"
        );
        assert_eq!(
            window.find("toggle-left").label(),
            Some("Expand left panel")
        );
        window.click("toggle-right", cx);
    });
    vcx.run_until_parked();
    vcx.update(|window, _| {
        assert!(window.try_find("panel-right").is_none_or(|p| !p.visible()));
        assert_eq!(window.find("panel-center").focused(), Some(true));
    });
}

/// NV-7 (AC5): the bottom bar's centre holds Search, Quick capture and Create new
/// (`global-bottom-bar.tsx`), each named with its key, and each hands its stand-in to the module:
/// Search opens the module's search, Quick capture a quick add into the Inbox, + the quick add.
#[gpui::test]
fn the_bottom_bar_buttons_open_their_stand_ins(cx: &mut TestAppContext) {
    let d = dir("bar");
    cx.update(moduo_ui::init);
    let seen: Rc<RefCell<Vec<BarAction>>> = Rc::default();
    let log = seen.clone();
    let (_shell, vcx) = cx.add_window_view(move |window, cx| {
        let layouts: Entity<Layouts> = cx.new(|_| Layouts::new(&d));
        PanelsShell::new("tasks", layouts, window, cx)
            .on_bar(move |action, _, _| log.borrow_mut().push(action))
    });
    vcx.simulate_resize(size(px(1280.), px(800.)));
    vcx.update(|window, _| window.activate_window());
    vcx.run_until_parked();
    vcx.update(|window, cx| {
        assert_eq!(window.find("bar-search").label(), Some("Search (⌘K)"));
        assert_eq!(
            window.find("bar-compose").label(),
            Some("Quick capture (⌘⇧K)")
        );
        assert_eq!(window.find("bar-create").label(), Some("Create new (⌘N)"));
        window.click("bar-search", cx);
        window.click("bar-compose", cx);
        window.click("bar-create", cx);
    });
    vcx.run_until_parked();
    assert_eq!(
        *seen.borrow(),
        vec![BarAction::Search, BarAction::Compose, BarAction::Create]
    );
}
