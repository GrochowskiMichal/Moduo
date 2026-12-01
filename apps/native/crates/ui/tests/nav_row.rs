//! NF-19 NavRow: inline rename (F2, double press, Enter, Esc), one menu from ⋯ and a right press,
//! the neutral current state, and focus back on the row.

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::test::{ClickOptions, TestWindowExt as _};
use gpui_kit::AnyWindowHandle;
use moduo_tokens::Token;
use moduo_ui::gpui::{self, div, prelude::*, Context, MouseButton, TestAppContext, Window};
use moduo_ui::primitives::{nav_row_fill, MenuItem, MenuModel, NavRow};
use moduo_ui::theme;

struct Harness {
    name: Rc<RefCell<String>>,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let name = self.name.clone();
        div()
            .w(gpui::px(256.))
            .flex()
            .flex_col()
            .child(
                NavRow::new("inbox", self.name.borrow().clone())
                    .count(3)
                    .current(true)
                    .on_rename(move |next, window, _| {
                        *name.borrow_mut() = next.to_string();
                        window.refresh();
                    })
                    .menu(|rename| {
                        MenuModel::new(vec![
                            MenuItem::action("inbox-m-rename", "Rename")
                                .after_close()
                                .on_select(move |window, cx| rename.start(window, cx)),
                            MenuItem::action("inbox-m-hide", "Hide"),
                        ])
                    }),
            )
            .child(NavRow::new("later", "Later").count(1))
    }
}

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Rc<RefCell<String>>) {
    cx.update(moduo_ui::init);
    let name = Rc::new(RefCell::new("Inbox".to_string()));
    let n = name.clone();
    let window = cx.add_window(move |_, _| Harness { name: n });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), name)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.try_find(id).is_some_and(|s| s.visible())
    })
    .unwrap()
}

fn focused(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.try_find(id).and_then(|s| s.focused()) == Some(true)
    })
    .unwrap()
}

fn retype(cx: &mut TestAppContext, h: AnyWindowHandle, text: &'static str) {
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    if text.is_empty() {
        act(cx, h, |w, cx| w.press("backspace", cx));
    } else {
        act(cx, h, move |w, cx| w.input(text, cx));
    }
}

#[gpui::test]
fn f2_and_double_press_start_a_rename_enter_saves_esc_restores(cx: &mut TestAppContext) {
    let (h, name) = mount(cx);
    act(cx, h, |w, cx| w.click("inbox", cx));
    act(cx, h, |w, cx| w.press("f2", cx));
    assert!(
        focused(cx, h, "inbox-name"),
        "F2 opens the name field, focused"
    );
    retype(cx, h, "Triage");
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(*name.borrow(), "Triage", "Enter saves");
    assert!(!shown(cx, h, "inbox-name"));
    assert!(focused(cx, h, "inbox"), "focus is back on the row");

    act(cx, h, |w, cx| w.double_click("inbox", cx));
    assert!(focused(cx, h, "inbox-name"), "a double press renames too");
    retype(cx, h, "Nope");
    act(cx, h, |w, cx| w.press("escape", cx));
    assert_eq!(*name.borrow(), "Triage", "Esc throws the draft away");
    assert!(focused(cx, h, "inbox"));

    act(cx, h, |w, cx| w.press("f2", cx));
    retype(cx, h, "");
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(*name.borrow(), "Triage", "an empty name keeps the old one");
}

#[gpui::test]
fn the_same_menu_opens_from_the_button_and_from_a_right_press(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    act(cx, h, |w, cx| w.click("inbox-more", cx));
    assert!(shown(cx, h, "inbox-more-menu"), "⋯ opens the menu");
    assert!(shown(cx, h, "inbox-m-hide"));
    act(cx, h, |w, cx| w.press("escape", cx));
    assert!(!shown(cx, h, "inbox-more-menu"));
    act(cx, h, |w, cx| {
        w.click_with_options(
            "inbox",
            ClickOptions::new().with_button(MouseButton::Right),
            cx,
        )
    });
    assert!(
        shown(cx, h, "inbox-ctx-menu"),
        "a right press opens it as a context menu"
    );
    assert!(shown(cx, h, "inbox-m-hide"), "with the same items");
}

#[gpui::test]
fn current_uses_the_neutral_active_state_not_the_accent(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    let (fill, active, accent) = cx.update(|cx| {
        (
            nav_row_fill(true, false, cx),
            theme::color(cx, Token::StateActive),
            theme::color(cx, Token::Primary),
        )
    });
    assert_eq!(
        fill,
        Some(active),
        "the current destination is state-active"
    );
    assert_ne!(fill, Some(accent), "never the accent");
    assert_eq!(cx.update(|cx| nav_row_fill(false, false, cx)), None);
    let (inbox, later) = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            (
                window.find("inbox").selected(),
                window.find("later").selected(),
            )
        })
        .unwrap();
    assert_eq!(
        (inbox, later),
        (Some(true), Some(false)),
        "the current row says so"
    );
}

#[gpui::test]
fn focus_returns_to_the_row_after_a_menu_or_a_rename(cx: &mut TestAppContext) {
    let (h, name) = mount(cx);
    act(cx, h, |w, cx| {
        w.click_with_options(
            "inbox",
            ClickOptions::new().with_button(MouseButton::Right),
            cx,
        )
    });
    act(cx, h, |w, cx| w.press("escape", cx));
    assert!(
        focused(cx, h, "inbox"),
        "after the context menu, focus is on the row"
    );

    act(cx, h, |w, cx| w.click("inbox-more", cx));
    act(cx, h, |w, cx| w.click("inbox-m-rename", cx));
    assert!(
        focused(cx, h, "inbox-name"),
        "the menu's Rename opens the field after the menu closed"
    );
    retype(cx, h, "Today");
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(*name.borrow(), "Today");
    assert!(focused(cx, h, "inbox"), "and focus is back on the row");
}
