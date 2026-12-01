//! NF-17 drag visuals: every variant renders where it should.

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use gpui_kit::TestSupportExt as _;
use moduo_ui::gpui::{self, div, prelude::*, px, Context, TestAppContext, Window};
use moduo_ui::primitives::{
    DragOverlaySurface, InsertionEdge, InsertionLine, NestPreview, SortedNote,
};

struct All;

impl Render for All {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let row = |id: &'static str| {
            div()
                .id(id)
                .test_support()
                .relative()
                .w(px(400.))
                .h(px(32.))
        };
        div()
            .flex()
            .flex_col()
            .gap_4()
            .p_4()
            .child(row("r-top").child(InsertionLine::new("line-top", InsertionEdge::Top, px(0.))))
            .child(row("r-bottom").child(InsertionLine::new(
                "line-bottom",
                InsertionEdge::Bottom,
                px(0.),
            )))
            .child(row("r-indent").child(InsertionLine::new(
                "line-indent",
                InsertionEdge::Top,
                px(24.),
            )))
            .child(
                div()
                    .id("nest-box")
                    .test_support()
                    .w(px(400.))
                    .child(NestPreview::new("nest", px(24.), "Draft the brief")),
            )
            .child(
                div()
                    .w(px(300.))
                    .child(DragOverlaySurface::new("ov-one", 1).child("One task")),
            )
            .child(
                div()
                    .w(px(300.))
                    .child(DragOverlaySurface::new("ov-three", 3).child("Three tasks")),
            )
            .child(row("r-sorted").child(SortedNote::new(
                "sorted",
                InsertionEdge::Top,
                "Sorted by due date",
            )))
    }
}

fn mount(cx: &mut TestAppContext, view: All) -> AnyWindowHandle {
    cx.update(moduo_ui::init);
    let window = cx.add_window(move |_, _| view);
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    window.into()
}

fn bounds(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    id: &'static str,
) -> gpui::Bounds<gpui::Pixels> {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.find(id).bounds()
    })
    .unwrap()
}

#[gpui::test]
fn renders_every_variant(cx: &mut TestAppContext) {
    let h = mount(cx, All);
    let top = bounds(cx, h, "r-top");
    let line = bounds(cx, h, "line-top");
    assert!(
        (line.top() - top.top()).abs() <= px(1.5),
        "a top line sits on the row's top edge"
    );
    let bottom = bounds(cx, h, "r-bottom");
    let line = bounds(cx, h, "line-bottom");
    assert!(
        (line.bottom() - bottom.bottom()).abs() <= px(1.5),
        "a bottom line sits on its bottom edge"
    );
    let indent = bounds(cx, h, "r-indent");
    let line = bounds(cx, h, "line-indent");
    assert!(
        line.left() - indent.left() >= px(23.),
        "an indented line starts at the drop depth"
    );

    let nest = bounds(cx, h, "nest");
    let nest_box = bounds(cx, h, "nest-box");
    assert_eq!(
        nest.left() - nest_box.left(),
        px(24.),
        "the nest preview is indented a level"
    );

    let badge = |cx: &mut TestAppContext, id: &'static str| {
        cx.update_window(h, move |_, window, cx| {
            window.render_frame(cx);
            window.try_find(id).is_some_and(|s| s.visible())
        })
        .unwrap()
    };
    assert!(
        badge(cx, "ov-three-count"),
        "several items carry a count badge"
    );
    assert!(!badge(cx, "ov-one-count"), "one item does not");
    assert!(badge(cx, "sorted"), "the sorted note shows");
}
