//! NF-15 toasts: a host at the bottom right, stacked, timed, with an action; pressable over dialogs.

use std::cell::Cell;
use std::rc::Rc;
use std::time::Duration;

use gpui_kit::base::Root;
use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};
use moduo_ui::primitives::{
    open_dialog, toast, undo_toast, Button, Dialog, Toast, TOAST_DURATION, UNDO_TOAST_DURATION,
};

struct Harness;

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .child(Button::new("open", "Open").on_click(|window, cx| {
                open_dialog(window, cx, Dialog::new("dlg").title("Edit"));
            }))
            .child(Button::new("elsewhere", "Elsewhere"))
    }
}

fn mount(cx: &mut TestAppContext) -> AnyWindowHandle {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|window, cx| {
        let view = cx.new(|_| Harness);
        Root::new(view, window, cx)
    });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    window.into()
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = id.to_string();
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window
            .try_find(gpui::ElementId::Name(id.into()))
            .is_some_and(|s| s.visible())
    })
    .unwrap()
}

fn wait(cx: &mut TestAppContext, h: AnyWindowHandle, d: Duration) {
    cx.executor().advance_clock(d);
    cx.run_until_parked();
    act(cx, h, |w, cx| w.render_frame(cx));
}

#[gpui::test]
fn a_toast_press_over_a_dialog_reaches_the_toast_and_keeps_the_dialog(cx: &mut TestAppContext) {
    let h = mount(cx);
    act(cx, h, |w, cx| w.click("open", cx));
    let undone = Rc::new(Cell::new(false));
    let u = undone.clone();
    cx.update(|cx| {
        toast(
            cx,
            Toast::new("Task deleted")
                .id("t1")
                .action("Undo", move |_, _| u.set(true)),
        );
    });
    cx.run_until_parked();
    assert!(shown(cx, h, "t1"), "the toast shows over the dialog");
    act(cx, h, |w, cx| w.click("t1-action", cx));
    assert!(undone.get(), "the press reaches the toast");
    assert!(shown(cx, h, "dlg"), "and does not close the dialog");
}

#[gpui::test]
fn toasts_stack_newest_on_top_and_leave_after_their_time(cx: &mut TestAppContext) {
    let h = mount(cx);
    cx.update(|cx| {
        toast(cx, Toast::new("First").id("t1"));
    });
    cx.run_until_parked();
    wait(cx, h, Duration::from_secs(1));
    cx.update(|cx| {
        toast(cx, Toast::new("Second").id("t2"));
    });
    cx.run_until_parked();
    let (a, b, v) = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            (
                window.find("t1").bounds(),
                window.find("t2").bounds(),
                window.viewport_size(),
            )
        })
        .unwrap();
    assert!(
        b.right() <= v.width && b.right() > v.width / 2.,
        "the host sits at the right"
    );
    assert!(b.bottom() > v.height / 2., "and at the bottom");
    assert!(
        b.top() > a.top(),
        "the newest sits nearest the corner, older ones above"
    );

    wait(cx, h, TOAST_DURATION - Duration::from_millis(500));
    assert!(!shown(cx, h, "t1"), "the first leaves after its time");
    assert!(shown(cx, h, "t2"), "the second still has time left");
    wait(cx, h, Duration::from_secs(2));
    assert!(!shown(cx, h, "t2"));
}

#[gpui::test]
fn hovering_pauses_the_timer(cx: &mut TestAppContext) {
    let h = mount(cx);
    cx.update(|cx| {
        toast(cx, Toast::new("Saved").id("t1"));
    });
    cx.run_until_parked();
    act(cx, h, |w, cx| w.hover("t1", cx));
    wait(cx, h, TOAST_DURATION * 3);
    assert!(shown(cx, h, "t1"), "a hovered toast stays");
    act(cx, h, |w, cx| w.hover("elsewhere", cx));
    wait(cx, h, TOAST_DURATION + Duration::from_secs(1));
    assert!(
        !shown(cx, h, "t1"),
        "the clock runs again once the pointer leaves"
    );
}

#[gpui::test]
fn undo_runs_once_and_dismisses(cx: &mut TestAppContext) {
    let h = mount(cx);
    let count = Rc::new(Cell::new(0));
    let c = count.clone();
    let id = cx.update(|cx| undo_toast(cx, "Task deleted", move |_, _| c.set(c.get() + 1)));
    cx.run_until_parked();
    let action = format!("{}-action", id.element_id());
    assert!(shown(cx, h, &action), "Undo is the action");
    let target = action.clone();
    act(cx, h, move |w, cx| {
        w.click(gpui::ElementId::Name(target.into()), cx)
    });
    assert_eq!(count.get(), 1, "Undo ran");
    assert!(!shown(cx, h, &id.element_id()), "and the toast left");
    assert!(
        UNDO_TOAST_DURATION > TOAST_DURATION,
        "the undo window is the long one"
    );
}
