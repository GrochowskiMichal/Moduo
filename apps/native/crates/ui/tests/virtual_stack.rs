//! NF-23 VirtualStack: only what is near the viewport is built, measured heights replace estimates
//! without a jump, the active group header sticks and hands over, scroll_to reveals once per
//! request, a pinned item stays mounted, and a short stack renders in flow.

use std::cell::{Cell, RefCell};
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::{AnyWindowHandle, ScrollDelta};
use moduo_ui::gpui::{
    self, div, point, prelude::*, px, Context, Pixels, SharedString, TestAppContext, Window,
};
use moduo_ui::primitives::VirtualStack;

const GROUP: usize = 250;

#[derive(Clone)]
struct Knobs {
    count: Rc<Cell<usize>>,
    built: Rc<Cell<usize>>,
    tall: Rc<Cell<bool>>,
    scroll_to: Rc<RefCell<Option<(SharedString, u64)>>>,
}

struct Harness {
    k: Knobs,
}

fn key(i: usize) -> SharedString {
    if i.is_multiple_of(GROUP) {
        format!("h-{}", i / GROUP).into()
    } else {
        format!("r-{i}").into()
    }
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let k = self.k.clone();
        k.built.set(0);
        let built = k.built.clone();
        let tall = k.tall.clone();
        let request = k.scroll_to.borrow().clone();
        let headers: Vec<usize> = (0..k.count.get()).step_by(GROUP).collect();
        div().w(px(400.)).h(px(600.)).child(
            VirtualStack::new("vs", k.count.get(), move |i, place, _, _| {
                built.set(built.get() + 1);
                let id = if place.sticky {
                    format!("{}-sticky", key(i))
                } else {
                    key(i).to_string()
                };
                let h = if i.is_multiple_of(GROUP) {
                    28.
                } else if i == 8 && tall.get() {
                    80.
                } else {
                    34.
                };
                div()
                    .id(SharedString::from(id))
                    .test_support_id()
                    .h(px(h))
                    .child(key(i))
                    .into_any_element()
            })
            .key(key)
            .estimate(|i| {
                if i.is_multiple_of(GROUP) {
                    px(28.)
                } else {
                    px(34.)
                }
            })
            .sticky(headers)
            .pinned(vec![9999])
            .scroll_to(request),
        )
    }
}

trait TestId {
    fn test_support_id(self) -> gpui_kit::base::ObservedElement<gpui::Stateful<gpui::Div>>;
}

impl TestId for gpui::Stateful<gpui::Div> {
    fn test_support_id(self) -> gpui_kit::base::ObservedElement<gpui::Stateful<gpui::Div>> {
        use gpui_kit::TestSupportExt as _;
        self.test_support()
    }
}

fn mount(cx: &mut TestAppContext, count: usize) -> (AnyWindowHandle, Knobs) {
    cx.update(moduo_ui::init);
    let k = Knobs {
        count: Rc::new(Cell::new(count)),
        built: Rc::new(Cell::new(0)),
        tall: Rc::new(Cell::new(false)),
        scroll_to: Rc::new(RefCell::new(None)),
    };
    let kk = k.clone();
    let window = cx.add_window(move |_, _| Harness { k: kk });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), k)
}

fn frame(cx: &mut TestAppContext, h: AnyWindowHandle) {
    cx.update_window(h, |_, w, cx| {
        w.refresh();
        w.render_frame(cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn top_of(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Option<(Pixels, bool)> {
    let id = id.to_string();
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(gpui::ElementId::Name(id.into()))
            .map(|s| (s.bounds().top(), s.visible()))
    })
    .unwrap()
}

fn ask(cx: &mut TestAppContext, h: AnyWindowHandle, k: &Knobs, key: &str, seq: u64) {
    *k.scroll_to.borrow_mut() = Some((key.to_string().into(), seq));
    frame(cx, h);
}

#[gpui::test]
fn only_items_near_the_viewport_are_built(cx: &mut TestAppContext) {
    let (h, k) = mount(cx, 10_000);
    frame(cx, h);
    assert!(
        k.built.get() < 60,
        "{} items built for a 600 px viewport",
        k.built.get()
    );
    assert!(top_of(cx, h, "r-9000").is_none(), "far items are not built");
}

#[gpui::test]
fn a_measured_height_replaces_its_estimate_without_a_jump(cx: &mut TestAppContext) {
    let (h, k) = mount(cx, 10_000);
    ask(cx, h, &k, "r-30", 1);
    let before = top_of(cx, h, "r-30").unwrap().0;
    k.tall.set(true); // r-8, above the view (built as overscan), measures 80 instead of 34
    frame(cx, h);
    frame(cx, h);
    let after = top_of(cx, h, "r-30").unwrap().0;
    assert!(
        (after - before).abs() <= px(1.),
        "the row in view stays put ({before:?} → {after:?})"
    );
}

#[gpui::test]
fn the_active_group_header_sticks_and_hands_over_at_the_next_group(cx: &mut TestAppContext) {
    let (h, k) = mount(cx, 10_000);
    ask(cx, h, &k, "r-100", 1);
    let (top, shown) = top_of(cx, h, "h-0-sticky").expect("the first group's header sticks");
    assert!(
        shown && top <= px(1.),
        "at the top of the viewport ({top:?})"
    );

    ask(cx, h, &k, "r-400", 2);
    assert!(
        top_of(cx, h, "h-1-sticky").is_some(),
        "the second group's header took over"
    );
    assert!(
        top_of(cx, h, "h-0-sticky").is_none(),
        "and the first let go"
    );
}

#[gpui::test]
fn scroll_to_key_reveals_the_item_once_per_request(cx: &mut TestAppContext) {
    let (h, k) = mount(cx, 10_000);
    ask(cx, h, &k, "r-5001", 1);
    let (_, shown) = top_of(cx, h, "r-5001").expect("built");
    assert!(shown, "the item asked for is in view");
    cx.update_window(h, |_, w, cx| {
        w.scroll("vs", ScrollDelta::Pixels(point(px(0.), px(2000.))), cx)
    })
    .unwrap();
    frame(cx, h);
    assert!(
        top_of(cx, h, "r-5001").is_none_or(|(_, v)| !v),
        "a scroll moves away, and the same request does not pull back"
    );
    ask(cx, h, &k, "r-5001", 2);
    assert!(
        top_of(cx, h, "r-5001").is_some_and(|(_, v)| v),
        "a new request reveals it again"
    );
}

#[gpui::test]
fn a_pinned_item_stays_mounted_off_screen(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, 10_000);
    frame(cx, h);
    assert!(
        top_of(cx, h, "r-9999").is_some(),
        "the pinned item is built though far below"
    );
}

#[gpui::test]
fn below_the_threshold_everything_renders_in_flow(cx: &mut TestAppContext) {
    let (h, k) = mount(cx, 50);
    frame(cx, h);
    assert_eq!(k.built.get(), 50, "a short stack builds every item");
    let (a, b) = (
        top_of(cx, h, "r-1").unwrap().0,
        top_of(cx, h, "r-2").unwrap().0,
    );
    assert_eq!(b - a, px(34.), "one after another, in flow");
}
