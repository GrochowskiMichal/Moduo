//! NF-13 SegmentedControl: a single choice, always one chosen, arrows move it.

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_tokens::Token;
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};
use moduo_ui::primitives::{SegmentedControl, SegmentedSize};
use moduo_ui::theme;

struct Harness {
    value: Rc<RefCell<String>>,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let value = self.value.clone();
        div().flex().child(
            SegmentedControl::new("seg", self.value.borrow().clone())
                .size(SegmentedSize::Sm)
                .item("list", "List")
                .item("board", "Board")
                .item("cal", "Calendar")
                .on_change(move |v, window, _| {
                    *value.borrow_mut() = v.to_string();
                    window.refresh();
                }),
        )
    }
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

fn chosen(cx: &mut TestAppContext, h: AnyWindowHandle) -> Vec<&'static str> {
    cx.update_window(h, |_, window, cx| {
        window.render_frame(cx);
        ["seg-list", "seg-board", "seg-cal"]
            .into_iter()
            .filter(|id| window.find(*id).checked() == Some(true))
            .collect()
    })
    .unwrap()
}

#[gpui::test]
fn arrows_move_the_choice_one_is_always_chosen(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let value = Rc::new(RefCell::new("list".to_string()));
    let v = value.clone();
    let window = cx.add_window(move |_, _| Harness { value: v });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();

    assert_eq!(chosen(cx, h), ["seg-list"], "exactly one is chosen");
    act(cx, h, |w, cx| w.click("seg-board", cx));
    assert_eq!(*value.borrow(), "board", "a press chooses");
    assert!(focused(cx, h, "seg"), "and focuses the control");
    act(cx, h, |w, cx| w.press("right", cx));
    assert_eq!(chosen(cx, h), ["seg-cal"], "Right moves the choice");
    act(cx, h, |w, cx| w.press("right", cx));
    assert_eq!(chosen(cx, h), ["seg-list"], "and wraps on its own");
    act(cx, h, |w, cx| w.press("left", cx));
    assert_eq!(chosen(cx, h), ["seg-cal"]);
    act(cx, h, |w, cx| w.click("seg-cal", cx));
    assert_eq!(
        chosen(cx, h),
        ["seg-cal"],
        "pressing the chosen one keeps it chosen"
    );

    let (height, want) = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            (
                window.find("seg").bounds().size.height,
                theme::px(cx, Token::CtrlHSm),
            )
        })
        .unwrap();
    assert_eq!(height, want, "size sm is the small control height");
}
