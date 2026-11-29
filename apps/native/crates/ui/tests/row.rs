//! NF-17 Row: selected is a tint and an inset ring, hover actions keep their space, titles give way
//! first.

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_tokens::Token;
use moduo_ui::gpui::{self, div, prelude::*, px, Context, TestAppContext, Window};
use moduo_ui::primitives::{row_surface, Row};
use moduo_ui::theme;

struct Rows;

impl Render for Rows {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let row = |id: &'static str, selected: bool| {
            Row::new(id)
                .selected(selected)
                .title("Write the release notes for the native app")
                .meta(div().child("3"))
                .column(div().child("Oct 12"))
                .hover_actions(div().w(px(24.)).h(px(16.)))
        };
        div()
            .flex()
            .flex_col()
            .child(div().w(px(600.)).child(row("plain", false)))
            .child(div().w(px(600.)).child(row("picked", true)))
            .child(div().w(px(220.)).child(row("narrow", false)))
    }
}

fn mount(cx: &mut TestAppContext, view: Rows) -> AnyWindowHandle {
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
fn selected_is_a_tint_and_an_inset_ring_never_a_bar(cx: &mut TestAppContext) {
    let h = mount(cx, Rows);
    let (fill, ring, want) = cx.update(|cx| {
        let s = row_surface(true, false, cx);
        (s.fill, s.ring, theme::color(cx, Token::StateSelected))
    });
    assert_eq!(fill, Some(want), "the selected fill is the selection tint");
    let ring = ring.expect("a ring");
    assert!(ring.inset, "the ring is inset: it moves nothing");
    assert_eq!(cx.update(|cx| row_surface(false, false, cx).ring), None);
    // No bar: the title starts at the same place in a selected row.
    assert_eq!(
        bounds(cx, h, "picked-title").left(),
        bounds(cx, h, "plain-title").left(),
        "selecting a row moves nothing"
    );
}

#[gpui::test]
fn hover_actions_keep_their_space(cx: &mut TestAppContext) {
    let h = mount(cx, Rows);
    let (title, actions) = (bounds(cx, h, "plain-title"), bounds(cx, h, "plain-actions"));
    assert!(
        actions.size.width > px(0.),
        "the actions' slot is reserved at rest"
    );
    cx.update_window(h, |_, w, cx| w.hover("plain", cx))
        .unwrap();
    cx.run_until_parked();
    assert_eq!(
        bounds(cx, h, "plain-title"),
        title,
        "hovering shifts nothing"
    );
    assert_eq!(bounds(cx, h, "plain-actions"), actions);
}

#[gpui::test]
fn titles_give_way_first_when_narrow(cx: &mut TestAppContext) {
    let h = mount(cx, Rows);
    for part in ["meta", "columns"] {
        let wide: &'static str = Box::leak(format!("plain-{part}").into_boxed_str());
        let narrow: &'static str = Box::leak(format!("narrow-{part}").into_boxed_str());
        assert_eq!(
            bounds(cx, h, narrow).size.width,
            bounds(cx, h, wide).size.width,
            "{part} keeps its width in a narrow row"
        );
    }
    assert!(
        bounds(cx, h, "narrow-title").size.width < bounds(cx, h, "plain-title").size.width,
        "the title is what gives way"
    );
    let row = bounds(cx, h, "narrow");
    assert!(
        bounds(cx, h, "narrow-columns").right() <= row.right(),
        "nothing spills out"
    );
}
