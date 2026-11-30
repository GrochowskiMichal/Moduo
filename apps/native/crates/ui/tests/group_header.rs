//! NF-17 GroupHeader: a collapsible header; the chevron turns and a press folds.

use std::cell::Cell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, px, Context, TestAppContext, Window};
use moduo_ui::primitives::{chevron_turn, GroupHeader};

struct Harness {
    collapsed: Rc<Cell<bool>>,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let flag = self.collapsed.clone();
        div().w(px(400.)).child(
            GroupHeader::new("g", "Marketing launch")
                .count("5")
                .collapsed(self.collapsed.get())
                .on_toggle(move |window, _| {
                    flag.set(!flag.get());
                    window.refresh();
                }),
        )
    }
}

#[gpui::test]
fn the_chevron_turns_a_press_folds(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let collapsed = Rc::new(Cell::new(false));
    let c = collapsed.clone();
    let window = cx.add_window(move |_, _| Harness { collapsed: c });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    let expanded = |cx: &mut TestAppContext| {
        cx.update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.find("g-toggle").expanded()
        })
        .unwrap()
    };
    assert_eq!(expanded(cx), Some(true));
    cx.update_window(h, |_, w, cx| w.click("g-toggle", cx))
        .unwrap();
    cx.run_until_parked();
    assert!(collapsed.get(), "a press folds the group");
    assert_eq!(expanded(cx), Some(false), "and it says so");
    assert_eq!(chevron_turn(false), 0.0, "open: the chevron points down");
    assert_eq!(
        chevron_turn(true),
        -90.0,
        "folded: it turns a quarter, never text"
    );
}
