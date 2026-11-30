//! NF-22 pane scroll: the gutter is stable whether or not the content overflows.

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, px, Context, TestAppContext, Window};
use moduo_ui::primitives::PaneScroll;

struct Harness;

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let pane = |id: &'static str, rows: usize| {
            div().w(px(300.)).h(px(200.)).child(
                PaneScroll::new(id).child(
                    div()
                        .flex()
                        .flex_col()
                        .children((0..rows).map(|i| div().h(px(30.)).child(format!("Row {i}")))),
                ),
            )
        };
        div()
            .flex()
            .gap_4()
            .child(pane("short", 2))
            .child(pane("long", 40))
    }
}

#[gpui::test]
fn the_gutter_is_stable_whether_or_not_content_overflows(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, _| Harness);
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    let (short, long, pane) = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            (
                window.find("short-content").bounds(),
                window.find("long-content").bounds(),
                window.find("long").bounds(),
            )
        })
        .unwrap();
    assert_eq!(
        short.size.width, long.size.width,
        "content is as wide with or without a scrollbar"
    );
    assert!(long.size.width < pane.size.width, "the gutter is reserved");
    assert!(
        pane.size.height <= px(200.),
        "the pane scrolls instead of growing"
    );
}
