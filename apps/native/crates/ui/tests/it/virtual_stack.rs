//! NF-23 VirtualStack over Rune's virtual rows: only what is near the viewport is built, a
//! measured height replaces its estimate without a jump, known heights are exact, the active
//! group header sticks and hands over, the cursor's row is revealed once per change, and a short
//! stack builds every row in flow.

use std::borrow::Cow;
use std::cell::Cell;

use moduo_ui::primitives::VirtualStack;
use moduo_ui::rune::{col, el, text, Cx, El, Env, Runtime};

const GROUP: usize = 250;
const VIEW_H: f32 = 600.0;

thread_local! {
    static BUILT: Cell<usize> = const { Cell::new(0) };
}

struct S {
    count: usize,
    tall: bool,
    cursor: Option<String>,
    known: bool,
}

fn key(i: usize) -> String {
    if i.is_multiple_of(GROUP) {
        format!("h-{}", i / GROUP)
    } else {
        format!("r-{i}")
    }
}

fn height(s: &S, i: usize) -> f32 {
    if i.is_multiple_of(GROUP) {
        28.0
    } else if i == 8 && s.tall {
        80.0
    } else {
        34.0
    }
}

fn view(s: &S, _: &mut Cx<S>) -> El {
    let headers: Vec<usize> = (0..s.count).step_by(GROUP).collect();
    let mut stack = VirtualStack::new(
        "vs",
        s.count,
        34.0,
        |_: &S, i| Cow::Owned(key(i)),
        |s: &S, i| {
            BUILT.with(|b| b.set(b.get() + 1));
            el().w_full().h(height(s, i)).child(text(key(i)))
        },
    )
    .sticky(headers)
    .reveal(s.cursor.clone());
    if s.known {
        stack = stack.heights(|s: &S, i| Some(height(s, i)), None);
    }
    col().w(400.0).h(VIEW_H).child(stack.build())
}

fn mount(count: usize) -> Runtime<S> {
    BUILT.with(|b| b.set(0));
    let s = S {
        count,
        tall: false,
        cursor: None,
        known: false,
    };
    let mut rt = Runtime::new(s, view, (400.0, VIEW_H), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<S>) {
    for _ in 0..40 {
        rt.frame(1.0 / 60.0);
    }
    rt.settle_all();
    rt.frame(1.0 / 60.0);
}

fn info(rt: &Runtime<S>, key: &str) -> Option<moduo_ui::rune::runtime::ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| !e.exiting && e.key.as_deref() == Some(key))
}

fn top(rt: &Runtime<S>, key: &str) -> Option<f32> {
    info(rt, key).map(|e| e.rect[1])
}

fn shown(rt: &Runtime<S>, key: &str) -> bool {
    info(rt, key).is_some_and(|e| e.rect[1] >= -0.5 && e.rect[1] + e.rect[3] <= VIEW_H + 0.5)
}

fn ask(rt: &mut Runtime<S>, key: &str) {
    let key = key.to_string();
    rt.update(move |s, _| s.cursor = Some(key));
    settle(rt);
}

#[test]
fn only_items_near_the_viewport_are_built() {
    let rt = mount(10_000);
    let built = rt
        .elements()
        .iter()
        .filter(|e| e.key.as_deref().is_some_and(|k| k.starts_with("r-")))
        .count();
    assert!(built < 120, "{built} rows built for a 600 px viewport");
    assert!(info(&rt, "r-9000").is_none(), "far items are not built");
    assert!(
        BUILT.with(Cell::get) < 400,
        "the builder ran {} times",
        BUILT.with(Cell::get)
    );
}

#[test]
fn a_measured_height_replaces_its_estimate_without_a_jump() {
    let mut rt = mount(10_000);
    ask(&mut rt, "r-30");
    let before = top(&rt, "r-30").expect("built");
    rt.update(|s, _| s.tall = true); // r-8, above the view, now measures 80 instead of 34
    settle(&mut rt);
    let after = top(&rt, "r-30").expect("built");
    assert!(
        (after - before).abs() <= 1.0,
        "the row in view stays put ({before} → {after})"
    );
}

#[test]
fn known_heights_make_jumps_exact() {
    let mut rt = mount(10_000);
    rt.update(|s, _| s.known = true);
    settle(&mut rt);
    ask(&mut rt, "r-5001");
    assert!(shown(&rt, "r-5001"), "the jump lands on the row");
}

#[test]
fn the_active_group_header_sticks_and_hands_over_at_the_next_group() {
    let mut rt = mount(10_000);
    ask(&mut rt, "r-100");
    let h0 = info(&rt, "h-0").expect("the first group's header stays built");
    assert!(
        h0.rect[1].abs() <= 1.0,
        "at the top of the viewport ({:?})",
        h0.rect
    );
    ask(&mut rt, "r-400");
    let h1 = info(&rt, "h-1").expect("the second group's header took over");
    assert!(h1.rect[1].abs() <= 1.0, "pinned at the top ({:?})", h1.rect);
    assert!(
        info(&rt, "h-0").is_none_or(|h| h.rect[1] + h.rect[3] <= 1.0),
        "and the first let go"
    );
}

#[test]
fn the_cursor_row_is_revealed_once_per_change() {
    let mut rt = mount(10_000);
    ask(&mut rt, "r-5001");
    assert!(shown(&rt, "r-5001"), "the item asked for is in view");
    rt.wheel(200.0, 300.0, -2000.0);
    settle(&mut rt);
    rt.invalidate();
    settle(&mut rt);
    assert!(
        !shown(&rt, "r-5001"),
        "a scroll moves away, and the same cursor does not pull back"
    );
    ask(&mut rt, "r-5002");
    assert!(shown(&rt, "r-5002"), "a new cursor reveals its row");
    rt.wheel(200.0, 300.0, -2000.0);
    settle(&mut rt);
    rt.update(|_, tx| tx.scroll_into_view("r-5002"));
    settle(&mut rt);
    assert!(
        shown(&rt, "r-5002"),
        "and a handler reveals the same row again"
    );
}

#[test]
fn a_short_stack_builds_every_row_in_flow() {
    let rt = mount(50);
    let built = rt
        .elements()
        .iter()
        .filter(|e| {
            e.key
                .as_deref()
                .is_some_and(|k| k.starts_with("r-") || k.starts_with("h-"))
        })
        .count();
    assert_eq!(built, 50, "a short stack builds every item");
    let (a, b) = (top(&rt, "r-1").unwrap(), top(&rt, "r-2").unwrap());
    assert_eq!(b - a, 34.0, "one after another, in flow");
}
