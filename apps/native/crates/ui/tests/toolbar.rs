//! NF-13 Toolbar: one Tab stop with roving focus; a nested roving widget counts as one stop.

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};
use moduo_ui::primitives::{
    Button, SegmentedControl, Toolbar, ToolbarGroup, ToolbarPrimary, ToolbarSpacer,
};

struct Harness {
    view: Rc<RefCell<String>>,
}

impl Render for Harness {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let toolbar = Toolbar::new("tb", window, cx);
        let roving = toolbar.roving();
        let view = self.view.clone();
        div()
            .flex()
            .gap_4()
            .child(Button::new("before", "Before"))
            .child(
                toolbar
                    .child(
                        ToolbarGroup::new()
                            .child(Button::new("a", "Filter").roving(&roving))
                            .child(
                                SegmentedControl::new("seg", self.view.borrow().clone())
                                    .item("list", "List")
                                    .item("board", "Board")
                                    .item("cal", "Calendar")
                                    .roving(&roving)
                                    .on_change(move |v, window, _| {
                                        *view.borrow_mut() = v.to_string();
                                        window.refresh();
                                    }),
                            ),
                    )
                    .child(ToolbarSpacer::new())
                    .child(ToolbarPrimary::new().child(Button::new("b", "New").roving(&roving))),
            )
            .child(Button::new("after", "After"))
    }
}

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Rc<RefCell<String>>) {
    cx.update(moduo_ui::init);
    let view = Rc::new(RefCell::new("list".to_string()));
    let v = view.clone();
    let window = cx.add_window(move |_, _| Harness { view: v });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), view)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

fn focused(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.find(id).focused() == Some(true)
    })
    .unwrap()
}

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |window, cx| window.press(key, cx));
}

#[gpui::test]
fn one_tab_stop_arrows_move_a_nested_group_counts_once(cx: &mut TestAppContext) {
    let (h, view) = mount(cx);
    act(cx, h, |w, cx| w.click("before", cx));
    act(cx, h, |w, cx| w.focus_next(cx));
    assert!(
        focused(cx, h, "a"),
        "Tab enters the toolbar at its first control"
    );
    act(cx, h, |w, cx| w.focus_next(cx));
    assert!(focused(cx, h, "after"), "the next Tab leaves it: one stop");

    act(cx, h, |w, cx| w.click("a", cx));
    press(cx, h, "right");
    assert!(
        focused(cx, h, "seg"),
        "Right moves to the segmented control"
    );
    press(cx, h, "right");
    assert!(focused(cx, h, "seg"), "inside it, Right moves its choice");
    assert_eq!(*view.borrow(), "board");
    press(cx, h, "right");
    assert_eq!(*view.borrow(), "cal");
    press(cx, h, "right");
    assert!(
        focused(cx, h, "b"),
        "at its edge Right goes on: the group is one stop"
    );
    press(cx, h, "left");
    assert!(focused(cx, h, "seg"));

    // The toolbar remembers its stop: Tab comes back to the segmented control.
    act(cx, h, |w, cx| w.click("before", cx));
    act(cx, h, |w, cx| w.focus_next(cx));
    assert!(
        focused(cx, h, "seg"),
        "Tab returns to the last control used"
    );
}

#[gpui::test]
fn home_and_end_jump(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    act(cx, h, |w, cx| w.click("a", cx));
    press(cx, h, "end");
    assert!(focused(cx, h, "b"), "End jumps to the last control");
    press(cx, h, "home");
    assert!(focused(cx, h, "a"), "Home jumps to the first");
}
