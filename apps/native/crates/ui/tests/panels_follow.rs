//! NF-22 follow-up: the grab area reaches over the right-hand panel too, and the scrollbar's thumb
//! drags and answers hover.

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, point, prelude::*, px, Context, Pixels, TestAppContext, Window};
use moduo_ui::primitives::{PaneScroll, Panel, PanelGroup};

struct Harness;

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .child(
                div().w(px(1000.)).h(px(200.)).flex().child(
                    PanelGroup::new("pg")
                        .panel(
                            Panel::new("left")
                                .size(px(300.))
                                .min(px(100.))
                                .child(div().size_full()),
                        )
                        .panel(
                            Panel::new("right")
                                .min(px(100.))
                                .child(div().id("right-fill").size_full().on_click(|_, _, _| {})),
                        ),
                ),
            )
            .child(
                div().w(px(300.)).h(px(200.)).child(
                    PaneScroll::new("ps").child(
                        div()
                            .flex()
                            .flex_col()
                            .children((0..50).map(|i| div().h(px(30.)).child(format!("Row {i}")))),
                    ),
                ),
            )
    }
}

fn mount(cx: &mut TestAppContext) -> AnyWindowHandle {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, _| Harness);
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    window.into()
}

fn bounds(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> gpui::Bounds<Pixels> {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.find(id).bounds()
    })
    .unwrap()
}

#[gpui::test]
fn the_grab_area_reaches_over_the_right_hand_panel(cx: &mut TestAppContext) {
    let h = mount(cx);
    let sep = bounds(cx, h, "pg-sep-0");
    let (x, y) = (sep.right() + px(3.), sep.center().y);
    cx.update_window(h, move |_, w, cx| {
        w.drag(point(x, y), point(x + px(50.), y), cx)
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(
        bounds(cx, h, "left").size.width,
        px(350.),
        "a grab 3 px into the right panel drags"
    );
}

#[gpui::test]
fn the_thumb_drags_the_pane(cx: &mut TestAppContext) {
    let h = mount(cx);
    let bar = bounds(cx, h, "ps-bar");
    let before = bounds(cx, h, "ps-content").top();
    let x = bar.center().x;
    let y = bar.top() + px(10.);
    cx.update_window(h, move |_, w, cx| {
        w.drag(point(x, y), point(x, y + px(80.)), cx)
    })
    .unwrap();
    cx.run_until_parked();
    let after = bounds(cx, h, "ps-content").top();
    assert!(
        after < before - px(100.),
        "dragging the thumb down scrolls the content up ({before:?} → {after:?})"
    );
}
