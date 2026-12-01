//! NF-22 resizable panels: a drag resizes and stops at the minimums, a 16 px grab area inside the
//! 8 px gap, a hidden panel gives its space back, sizes reported once per drag end.

use std::cell::{Cell, RefCell};
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_tokens::Token;
use moduo_ui::gpui::{self, div, point, prelude::*, px, Context, Pixels, TestAppContext, Window};
use moduo_ui::primitives::{Panel, PanelGroup};
use moduo_ui::theme;

struct Harness {
    right: Rc<Cell<bool>>,
    reports: Rc<RefCell<Vec<Vec<Pixels>>>>,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let reports = self.reports.clone();
        div().w(px(1200.)).h(px(600.)).flex().child(
            PanelGroup::new("pg")
                .panel(
                    Panel::new("left")
                        .size(px(300.))
                        .min(px(240.))
                        .child(div().size_full()),
                )
                .panel(Panel::new("middle").min(px(200.)).child(div().size_full()))
                .panel(
                    Panel::new("right")
                        .size(px(320.))
                        .min(px(280.))
                        .visible(self.right.get())
                        .child(div().size_full()),
                )
                .on_resize(move |sizes, _, _| reports.borrow_mut().push(sizes.to_vec())),
        )
    }
}

type Reports = Rc<RefCell<Vec<Vec<Pixels>>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Rc<Cell<bool>>, Reports) {
    cx.update(moduo_ui::init);
    let right = Rc::new(Cell::new(true));
    let reports = Rc::new(RefCell::new(Vec::new()));
    let (r, rep) = (right.clone(), reports.clone());
    let window = cx.add_window(move |_, _| Harness {
        right: r,
        reports: rep,
    });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), right, reports)
}

fn bounds(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> gpui::Bounds<Pixels> {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.find(id).bounds()
    })
    .unwrap()
}

fn drag_by(cx: &mut TestAppContext, h: AnyWindowHandle, from_x: Pixels, dx: Pixels) {
    let sep = bounds(cx, h, "pg-sep-0");
    let y = sep.center().y;
    cx.update_window(h, move |_, w, cx| {
        w.drag(point(from_x, y), point(from_x + dx, y), cx)
    })
    .unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn a_drag_resizes_and_stops_at_the_minimums(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx);
    assert_eq!(bounds(cx, h, "left").size.width, px(300.));
    let center = bounds(cx, h, "pg-sep-0").center().x;
    drag_by(cx, h, center, px(-100.));
    assert_eq!(
        bounds(cx, h, "left").size.width,
        px(240.),
        "the left panel stops at its minimum"
    );
    let center = bounds(cx, h, "pg-sep-0").center().x;
    drag_by(cx, h, center, px(150.));
    assert_eq!(
        bounds(cx, h, "left").size.width,
        px(390.),
        "and grows by the drag"
    );
    let center = bounds(cx, h, "pg-sep-0").center().x;
    drag_by(cx, h, center, px(2000.));
    assert!(
        bounds(cx, h, "middle").size.width >= px(200.),
        "the middle keeps its minimum"
    );
    assert!(
        bounds(cx, h, "right").size.width >= px(280.),
        "and so does the right"
    );
}

#[gpui::test]
fn the_separator_grabs_over_16_px_inside_an_8_px_gap(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx);
    let gap = cx.update(|cx| theme::px(cx, Token::PanelGap));
    let sep = bounds(cx, h, "pg-sep-0");
    assert_eq!(sep.size.width, gap, "the separator is the panel gap");
    assert_eq!(
        bounds(cx, h, "pg-sep-0-hit").size.width,
        px(16.),
        "its grab area is 16 px"
    );
    // Grab 3 px outside the gap, over the left panel's edge.
    drag_by(cx, h, sep.left() - px(3.), px(40.));
    assert_eq!(
        bounds(cx, h, "left").size.width,
        px(340.),
        "a grab just outside the gap still drags"
    );
}

#[gpui::test]
fn a_hidden_panel_gives_its_space_back(cx: &mut TestAppContext) {
    let (h, right, _) = mount(cx);
    let before = bounds(cx, h, "middle").size.width;
    right.set(false);
    cx.update_window(h, |_, w, _| w.refresh()).unwrap();
    cx.run_until_parked();
    let gap = cx.update(|cx| theme::px(cx, Token::PanelGap));
    assert_eq!(
        bounds(cx, h, "middle").size.width,
        before + px(320.) + gap,
        "the middle takes the right's width and its gap"
    );
}

#[gpui::test]
fn sizes_are_reported_once_per_drag_end(cx: &mut TestAppContext) {
    let (h, _, reports) = mount(cx);
    let center = bounds(cx, h, "pg-sep-0").center().x;
    drag_by(cx, h, center, px(60.));
    assert_eq!(reports.borrow().len(), 1, "one report for the drag");
    let last = reports.borrow().last().cloned().unwrap();
    assert_eq!(last.len(), 3, "a width per visible panel");
    assert_eq!(last[0], px(360.));
}
