//! NF-14 modal layer: Dialog and AlertDialog on one layer with a scrim, a focus trap, layered Esc
//! and focus return.

use std::cell::Cell;
use std::rc::Rc;

use gpui_kit::base::Root;
use gpui_kit::test::{ClickOptions, TestWindowExt as _};
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, point, prelude::*, px, Context, TestAppContext, Window};
use moduo_ui::primitives::{
    open_alert, open_dialog, AlertDialog, Button, Dialog, DropdownMenu, MenuItem, MenuModel,
};

struct Harness {
    picked: Rc<Cell<bool>>,
}

fn second(window: &mut Window, cx: &mut gpui::App) {
    open_dialog(
        window,
        cx,
        Dialog::new("second")
            .title("Second")
            .content(|_, _, _| Button::new("s-a", "Inner").into_any_element()),
    );
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let picked = self.picked.clone();
        div()
            .size_full()
            .flex()
            .gap_4()
            .child(Button::new("open", "Rename").on_click(move |window, cx| {
                let picked = picked.clone();
                open_dialog(
                    window,
                    cx,
                    Dialog::new("rename")
                        .title("Rename")
                        .description("Give it a new name.")
                        .content(move |_, _, _| {
                            let picked = picked.clone();
                            div()
                                .flex()
                                .gap_2()
                                .child(Button::new("d-a", "One"))
                                .child(Button::new("open-second", "Two").on_click(second))
                                .child(DropdownMenu::new(
                                    "dm",
                                    Button::new("dm-btn", "More"),
                                    move |_, _| {
                                        let picked = picked.clone();
                                        MenuModel::new(vec![MenuItem::action("dm-item", "Pick")
                                            .on_select(move |_, _| picked.set(true))])
                                    },
                                ))
                                .into_any_element()
                        }),
                );
            }))
            .child(Button::new("open-alert", "Delete").on_click(|window, cx| {
                open_alert(
                    window,
                    cx,
                    AlertDialog::new("confirm")
                        .title("Delete the task?")
                        .description("This cannot be undone.")
                        .action("Delete")
                        .destructive(),
                );
            }))
    }
}

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Rc<Cell<bool>>) {
    cx.update(moduo_ui::init);
    let picked = Rc::new(Cell::new(false));
    let p = picked.clone();
    let window = cx.add_window(move |window, cx| {
        let view = cx.new(|_| Harness { picked: p });
        Root::new(view, window, cx)
    });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), picked)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |window, cx| window.press(key, cx));
}

fn is_open(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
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

#[gpui::test]
fn tab_cycles_inside_esc_closes_the_top_one_only(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    act(cx, h, |w, cx| w.click("open", cx));
    assert!(is_open(cx, h, "rename"), "the dialog opens");
    for _ in 0..8 {
        press(cx, h, "tab");
        assert!(
            ["d-a", "open-second", "dm-btn", "rename-close"]
                .into_iter()
                .any(|id| focused(cx, h, id)),
            "Tab keeps focus inside the dialog"
        );
        assert!(!focused(cx, h, "open"));
    }

    act(cx, h, |w, cx| w.click("open-second", cx));
    assert!(is_open(cx, h, "second"), "a dialog opens over a dialog");
    press(cx, h, "escape");
    assert!(!is_open(cx, h, "second"), "Esc closes the top one");
    assert!(is_open(cx, h, "rename"), "and only the top one");
    press(cx, h, "escape");
    assert!(!is_open(cx, h, "rename"));
}

#[gpui::test]
fn focus_returns_to_the_opener(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    act(cx, h, |w, cx| w.click("open", cx));
    act(cx, h, |w, cx| w.click("open-second", cx));
    press(cx, h, "escape");
    assert!(
        focused(cx, h, "open-second"),
        "closing the second gives focus back to what opened it"
    );
    act(cx, h, |w, cx| w.click("rename-close", cx));
    assert!(!is_open(cx, h, "rename"), "the close button closes");
    assert!(focused(cx, h, "open"), "focus is back on the first opener");
}

#[gpui::test]
fn an_outside_press_closes_a_dialog_and_not_an_alert_dialog(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    let corner = ClickOptions::new().with_offset(point(px(4.), px(4.)));
    act(cx, h, |w, cx| w.click("open", cx));
    act(cx, h, |w, cx| {
        w.click_with_options("rename-scrim", corner.clone(), cx)
    });
    assert!(
        !is_open(cx, h, "rename"),
        "a press on the scrim closes a dialog"
    );

    act(cx, h, |w, cx| w.click("open-alert", cx));
    act(cx, h, |w, cx| {
        w.click_with_options("confirm-scrim", corner, cx)
    });
    assert!(
        is_open(cx, h, "confirm"),
        "an alert dialog stays: it needs an answer"
    );
    assert!(is_open(cx, h, "confirm-action"));
    act(cx, h, |w, cx| w.click("confirm-cancel", cx));
    assert!(!is_open(cx, h, "confirm"), "Cancel answers it");
    assert!(focused(cx, h, "open-alert"));
}

#[gpui::test]
fn a_popover_inside_a_dialog_opens_above_it(cx: &mut TestAppContext) {
    let (h, picked) = mount(cx);
    act(cx, h, |w, cx| w.click("open", cx));
    act(cx, h, |w, cx| w.click("dm-btn", cx));
    assert!(is_open(cx, h, "dm-menu"));
    act(cx, h, |w, cx| w.click("dm-item", cx));
    assert!(picked.get(), "the press reached the menu, above the dialog");
    assert!(
        is_open(cx, h, "rename"),
        "and did not count as outside the dialog"
    );
}
