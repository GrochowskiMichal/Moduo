//! NF-19 NavRow: inline rename (F2, double press, Enter, Esc, blur), one menu from ⋯ and a right
//! press, the neutral current state, focus back on the row, the count swapping with the actions.

use moduo_ui::primitives::{
    nav_row_fill, root, MenuItem, MenuModel, MenuState, NavRenameState, NavRow, Overlays,
};
use moduo_ui::rune::{col, Cx, El, Env, Key, KeyEvent, Mods, Runtime, Tx};
use moduo_ui::{theme, Token};

#[derive(Default)]
struct S {
    name: String,
    rename: NavRenameState,
    more: MenuState,
    ctx: MenuState,
    selected: usize,
    added: usize,
}

fn view(s: &S, cx: &mut Cx<S>) -> El {
    let mut overlays = Overlays::new(cx);
    let label = s.name.clone();
    let model = MenuModel::new(vec![
        MenuItem::action("inbox-m-rename", "Rename")
            .after_close()
            .on_select_tx(move |s: &mut S, tx: &mut Tx| s.rename.start(tx, "inbox", &label)),
        MenuItem::action("inbox-m-hide", "Hide"),
    ]);
    let body = col()
        .w(256.0)
        .child(
            NavRow::new("inbox", s.name.clone())
                .count(3)
                .current(true)
                .on_select(|s: &mut S| s.selected += 1)
                .on_add("", |s: &mut S| s.added += 1)
                .rename(
                    &s.rename,
                    |s: &mut S| &mut s.rename,
                    |s: &mut S, next| s.name = next.to_string(),
                )
                .menu(
                    model,
                    (&s.more, |s: &mut S| &mut s.more),
                    (&s.ctx, |s: &mut S| &mut s.ctx),
                )
                .build(&mut overlays),
        )
        .child(
            NavRow::<S>::new("later", "Later")
                .count(1)
                .build(&mut overlays),
        );
    root(body, overlays)
}

fn mount() -> Runtime<S> {
    let s = S {
        name: "Inbox".into(),
        ..S::default()
    };
    let mut rt = Runtime::new(s, view, (800.0, 600.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<S>) {
    for _ in 0..20 {
        rt.frame(1.0 / 60.0);
    }
    rt.settle_all();
    rt.frame(1.0 / 60.0);
}

fn info(rt: &Runtime<S>, key: &str) -> Option<moduo_ui::rune::runtime::ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| !e.exiting && e.key.as_deref() == Some(key))
}

fn shown(rt: &Runtime<S>, key: &str) -> bool {
    info(rt, key).is_some()
}

fn focused(rt: &Runtime<S>, key: &str) -> bool {
    info(rt, key).is_some_and(|e| e.focused)
}

fn press(rt: &mut Runtime<S>, key: Key, cmd: bool) {
    rt.key(KeyEvent {
        key,
        mods: Mods {
            cmd,
            ..Mods::default()
        },
    });
    settle(rt);
}

fn retype(rt: &mut Runtime<S>, text: &str) {
    press(rt, Key::Command('a'), true);
    press(rt, Key::Backspace, false);
    if !text.is_empty() {
        press(rt, Key::Text(text.into()), false);
    }
}

fn center(rt: &Runtime<S>, key: &str) -> (f32, f32) {
    let r = info(rt, key).unwrap_or_else(|| panic!("{key}")).rect;
    (r[0] + r[2] / 2.0, r[1] + r[3] / 2.0)
}

fn right_press(rt: &mut Runtime<S>, key: &str) {
    let (x, y) = center(rt, key);
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.secondary_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.secondary_up(x, y);
    settle(rt);
}

#[test]
fn f2_and_double_press_start_a_rename_enter_saves_esc_restores() {
    let mut rt = mount();
    rt.click("inbox");
    settle(&mut rt);
    assert_eq!(rt.state.selected, 1, "a press selects");
    press(&mut rt, Key::Function(2), false);
    assert!(
        focused(&rt, "inbox-name"),
        "F2 opens the name field, focused"
    );
    retype(&mut rt, "Triage");
    press(&mut rt, Key::Enter, false);
    assert_eq!(rt.state.name, "Triage", "Enter saves");
    assert!(!shown(&rt, "inbox-name"));
    assert!(focused(&rt, "inbox"), "focus is back on the row");

    let (x, y) = center(&rt, "inbox");
    for _ in 0..2 {
        rt.pointer_down(x, y);
        rt.frame(1.0 / 60.0);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);
    }
    settle(&mut rt);
    assert!(focused(&rt, "inbox-name"), "a double press renames too");
    retype(&mut rt, "Nope");
    press(&mut rt, Key::Escape, false);
    assert_eq!(rt.state.name, "Triage", "Esc throws the draft away");
    assert!(focused(&rt, "inbox"));

    press(&mut rt, Key::Function(2), false);
    retype(&mut rt, "");
    press(&mut rt, Key::Enter, false);
    assert_eq!(rt.state.name, "Triage", "an empty name keeps the old one");
}

#[test]
fn leaving_the_field_saves() {
    let mut rt = mount();
    rt.click("inbox");
    settle(&mut rt);
    press(&mut rt, Key::Function(2), false);
    retype(&mut rt, "Later today");
    rt.click("later");
    settle(&mut rt);
    assert_eq!(rt.state.name, "Later today");
    assert!(!shown(&rt, "inbox-name"));
}

#[test]
fn the_same_menu_opens_from_the_button_and_from_a_right_press() {
    let mut rt = mount();
    rt.click("inbox-more");
    settle(&mut rt);
    assert!(shown(&rt, "inbox-more-menu"), "⋯ opens the menu");
    assert!(shown(&rt, "inbox-m-hide"));
    press(&mut rt, Key::Escape, false);
    assert!(!shown(&rt, "inbox-more-menu"));
    right_press(&mut rt, "inbox");
    assert!(
        shown(&rt, "inbox-ctx-menu"),
        "a right press opens it as a context menu"
    );
    assert!(shown(&rt, "inbox-m-hide"), "with the same items");
    press(&mut rt, Key::Escape, false);
    assert!(!shown(&rt, "inbox-ctx-menu"));
    assert!(
        focused(&rt, "inbox"),
        "after the context menu, focus is on the row"
    );
}

#[test]
fn the_menus_rename_opens_the_field_after_the_menu_closed() {
    let mut rt = mount();
    rt.click("inbox-more");
    settle(&mut rt);
    rt.click("inbox-m-rename");
    settle(&mut rt);
    assert!(!shown(&rt, "inbox-more-menu"));
    assert!(focused(&rt, "inbox-name"), "the field is focused");
    retype(&mut rt, "Today");
    press(&mut rt, Key::Enter, false);
    assert_eq!(rt.state.name, "Today");
    assert!(focused(&rt, "inbox"), "and focus is back on the row");
}

#[test]
fn current_uses_the_neutral_active_state_not_the_accent() {
    let rt = mount();
    let fill = nav_row_fill(true, false);
    assert_eq!(
        fill,
        Some(theme::c(Token::StateActive)),
        "the current destination is state-active"
    );
    assert_ne!(fill, Some(theme::c(Token::Primary)), "never the accent");
    assert_eq!(nav_row_fill(false, false), None);
    assert!(
        info(&rt, "inbox").unwrap().item_selected,
        "the current row says so"
    );
    assert!(!info(&rt, "later").unwrap().item_selected);
}

#[test]
fn the_count_and_the_actions_share_one_slot() {
    let mut rt = mount();
    let count = info(&rt, "inbox-count").expect("the count").rect;
    let add = info(&rt, "inbox-add").expect("the add action").rect;
    let more = info(&rt, "inbox-more").expect("⋯").rect;
    assert!(add[0] < more[0], "+ sits just before ⋯");
    assert!(
        count[0] + count[2] <= more[0] + more[2] + 0.5,
        "the count is in the slot"
    );
    assert_eq!(
        info(&rt, "inbox-add").unwrap().label.as_deref(),
        Some("Add to Inbox"),
        "the default add label"
    );
    let (x, y) = center(&rt, "inbox");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert_eq!(
        info(&rt, "inbox-count").unwrap().rect,
        count,
        "hovering moves nothing"
    );
    rt.click("inbox-add");
    settle(&mut rt);
    assert_eq!(rt.state.added, 1);
}
