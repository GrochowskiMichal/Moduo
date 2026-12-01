//! NF-21 DisplayMenu: the trigger compacts to an icon when its container is narrow.

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, px, Context, TestAppContext, Window};
use moduo_ui::primitives::{DisplayMenu, DisplayRow};

struct Harness;

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let menu = |id: &'static str| {
            DisplayMenu::new(id).content(|_, _| {
                DisplayRow::new("Group by", div().child("Status")).into_any_element()
            })
        };
        div()
            .flex()
            .flex_col()
            .child(div().w(px(600.)).child(menu("wide")))
            .child(div().w(px(100.)).child(menu("narrow")))
    }
}

#[gpui::test]
fn compacts_when_narrow(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, _| Harness);
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    let (wide, narrow) = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.render_frame(cx);
            (window.find("wide").bounds(), window.find("narrow").bounds())
        })
        .unwrap();
    assert!(
        wide.size.width > wide.size.height * 1.5,
        "wide: icon and label"
    );
    assert_eq!(
        narrow.size.width, narrow.size.height,
        "narrow: a square icon button"
    );
    cx.update_window(h, |_, w, cx| w.click("narrow", cx))
        .unwrap();
    cx.run_until_parked();
    let open = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window
                .try_find("narrow-popover-surface")
                .is_some_and(|s| s.visible())
        })
        .unwrap();
    assert!(open, "and still opens the menu");
}
