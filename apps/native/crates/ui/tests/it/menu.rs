//! NF-12 menus: one model, drawn as a dropdown from a trigger or as a context menu at the pointer.

use crate::overlay_support;

use moduo_ui::primitives::{
    root, Button, ContextMenu, DropdownMenu, MenuItem, MenuModel, MenuState, Overlays,
};
use moduo_ui::rune::{self, Cx, El, Env, Key, Runtime, Tx};
use overlay_support::*;

#[derive(Default)]
struct App {
    more: MenuState,
    long: MenuState,
    area: MenuState,
    pinned: bool,
    renamed: bool,
}

fn model(s: &App) -> MenuModel<App> {
    MenuModel::new(vec![
        MenuItem::label("Task"),
        MenuItem::action("rename", "Rename")
            .shortcut("⌘R")
            .on_select(|s: &mut App| s.renamed = true),
        MenuItem::action("dup", "Duplicate"),
        MenuItem::checkbox("pin", "Pinned", s.pinned)
            .keep_open()
            .on_select(|s: &mut App| s.pinned = !s.pinned),
        MenuItem::submenu(
            "move",
            "Move to",
            vec![
                MenuItem::action("inbox", "Inbox"),
                MenuItem::action("later", "Later"),
            ],
        ),
        MenuItem::separator(),
        MenuItem::action("delete", "Delete…")
            .destructive()
            .after_close()
            .on_select_tx(|_: &mut App, tx: &mut Tx| tx.focus("dialog", true)),
    ])
}

fn long_model() -> MenuModel<App> {
    MenuModel::new(
        (0..60)
            .map(|i| MenuItem::action(format!("row-{i}"), format!("Project {i}")))
            .collect(),
    )
}

fn view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    let more = DropdownMenu::new(
        "more",
        Button::new("More").key("more-btn").build(),
        model(s),
        &s.more,
        |s: &mut App| &mut s.more,
    )
    .build(&mut ov);
    let long = DropdownMenu::new(
        "long",
        Button::new("Projects").key("long-btn").build(),
        long_model(),
        &s.long,
        |s: &mut App| &mut s.long,
    )
    .build(&mut ov);
    let area = ContextMenu::new(
        "area",
        rune::el().key("area").w_full(),
        model(s),
        &s.area,
        |s: &mut App| &mut s.area,
    )
    .build(&mut ov);
    let dialog = rune::el().key("dialog").w(32.0).h(32.0).focusable(true);
    let body = rune::col()
        .w_full()
        .h_full()
        .child(rune::row().gap(16.0).child(more).child(long).child(dialog))
        .child(area);
    root(body, ov)
}

fn mount() -> Runtime<App> {
    let mut rt = Runtime::new(App::default(), view, (1024.0, 700.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

#[test]
fn arrows_typeahead_submenu_esc_returns_focus() {
    let mut rt = mount();
    click(&mut rt, "more-btn");
    assert!(is_open(&rt, "more-menu"), "the trigger opens the menu");
    key(&mut rt, Key::Down);
    assert!(
        highlighted(&rt, "rename"),
        "Down highlights the first item, past the label"
    );
    key(&mut rt, Key::Down);
    assert!(highlighted(&rt, "dup"));
    key(&mut rt, Key::Up);
    assert!(highlighted(&rt, "rename"));
    key(&mut rt, Key::Text("m".into()));
    assert!(
        highlighted(&rt, "move"),
        "typing jumps to the item starting with that letter"
    );
    key(&mut rt, Key::Right);
    assert!(is_open(&rt, "move-sub"), "Right opens the submenu");
    assert!(highlighted(&rt, "inbox"), "and highlights its first item");
    key(&mut rt, Key::Escape);
    assert!(!is_open(&rt, "more-menu"), "Esc closes the whole menu");
    assert!(!is_open(&rt, "move-sub"));
    assert!(focused(&rt, "more-btn"), "focus is back on the trigger");
}

#[test]
fn home_end_and_enter() {
    let mut rt = mount();
    click(&mut rt, "more-btn");
    key(&mut rt, Key::End);
    assert!(highlighted(&rt, "delete"), "End reaches the last item");
    key(&mut rt, Key::Home);
    assert!(highlighted(&rt, "rename"), "Home the first, past the label");
    key(&mut rt, Key::Enter);
    assert!(rt.state.renamed, "Enter picks");
    assert!(!is_open(&rt, "more-menu"), "and closes");
}

#[test]
fn left_closes_a_submenu_only() {
    let mut rt = mount();
    click(&mut rt, "more-btn");
    key(&mut rt, Key::Text("m".into()));
    key(&mut rt, Key::Right);
    assert!(is_open(&rt, "move-sub"));
    key(&mut rt, Key::Left);
    assert!(!is_open(&rt, "move-sub"), "Left closes the submenu");
    assert!(is_open(&rt, "more-menu"), "the menu stays");
    assert!(highlighted(&rt, "move"), "with its trigger highlighted");
}

#[test]
fn a_checkbox_item_toggles_and_keeps_the_menu_open_when_asked() {
    let mut rt = mount();
    click(&mut rt, "more-btn");
    assert_eq!(checked(&rt, "pin"), Some(false));
    click(&mut rt, "pin");
    assert!(rt.state.pinned, "the press toggles it");
    assert!(is_open(&rt, "more-menu"), "keep_open leaves the menu up");
    assert_eq!(checked(&rt, "pin"), Some(true), "and shows the new state");
    click(&mut rt, "rename");
    assert!(rt.state.renamed);
    assert!(!is_open(&rt, "more-menu"), "a plain item closes the menu");
}

#[test]
fn an_action_that_opens_a_dialog_runs_after_the_menu_has_closed() {
    let mut rt = mount();
    click(&mut rt, "more-btn");
    click(&mut rt, "delete");
    assert!(!is_open(&rt, "more-menu"));
    assert!(
        focused(&rt, "dialog") && !focused(&rt, "more-btn"),
        "the dialog keeps focus: the closing menu does not take it back ({:?})",
        focused_key(&rt)
    );
}

#[test]
fn an_outside_press_closes_the_menu() {
    let mut rt = mount();
    click(&mut rt, "more-btn");
    assert!(is_open(&rt, "more-menu"));
    click_at(&mut rt, 900.0, 600.0);
    assert!(!is_open(&rt, "more-menu"));
}

#[test]
fn a_long_menu_scrolls_inside_the_window() {
    let mut rt = mount();
    click(&mut rt, "long-btn");
    let menu = rect(&rt, "long-menu");
    assert!(
        menu[1] + menu[3] <= 700.0 + 0.5,
        "{menu:?} runs past the window"
    );
    key(&mut rt, Key::End);
    assert!(highlighted(&rt, "row-59"), "End reaches the last item");
    let last = rect(&rt, "row-59");
    assert!(
        last[1] + last[3] <= menu[1] + menu[3] + 1.0,
        "the highlight scrolls into view: {last:?} in {menu:?}"
    );
}

#[test]
fn a_context_menu_opens_at_the_pointer_and_stays_inside() {
    let mut rt = mount();
    let area = rect(&rt, "area");
    let (px, py) = (area[0] + 200.0, area[1] + 150.0);
    right_click_at(&mut rt, px, py);
    let menu = rect(&rt, "area-menu");
    assert!(
        (menu[0] - px).abs() <= 3.0 && (menu[1] - py).abs() <= 3.0,
        "{menu:?} is not at the pointer ({px}, {py})"
    );
    key(&mut rt, Key::Escape);
    assert!(!is_open(&rt, "area-menu"));

    // Near the bottom-right corner it moves to stay inside the window.
    right_click_at(&mut rt, 1020.0, 696.0);
    let menu = rect(&rt, "area-menu");
    assert!(
        menu[0] + menu[2] <= 1024.0 + 0.5 && menu[1] + menu[3] <= 700.0 + 0.5,
        "{menu:?} leaves the window"
    );
}
