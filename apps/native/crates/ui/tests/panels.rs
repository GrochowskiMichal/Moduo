//! NF-22 resizable panels: a drag resizes and stops at the minimums (and maximums), a 16 px grab
//! area inside the 8 px gap that reaches over both panels' edges, a hidden panel gives its space
//! back and keeps its size, sizes reported once per drag end.

use moduo_ui::primitives::{Panel, PanelGroup, PanelGroupState};
use moduo_ui::rune::{col, el, Cx, El, Env, Runtime};
use moduo_ui::{theme, Token};

struct S {
    panels: PanelGroupState,
    right: bool,
    right_max: Option<f32>,
    reports: Vec<Vec<f32>>,
    pressed: usize,
}

fn view(s: &S, _: &mut Cx<S>) -> El {
    let mut right = Panel::new("right")
        .size(320.0)
        .min(280.0)
        .visible(s.right)
        .child(el().w_full().h_full());
    if let Some(m) = s.right_max {
        right = right.max(m);
    }
    col().w_full().h_full().child(
        col().w(1200.0).h(600.0).child(
            PanelGroup::new("pg", &s.panels, |s: &mut S| &mut s.panels)
                .panel(
                    Panel::new("left")
                        .size(300.0)
                        .min(240.0)
                        .child(el().w_full().h_full()),
                )
                .panel(
                    Panel::new("middle").min(200.0).child(
                        el().key("middle-fill")
                            .w_full()
                            .h_full()
                            .on_press(|s: &mut S| s.pressed += 1),
                    ),
                )
                .panel(right)
                .on_resize(|s: &mut S, w: &[f32]| s.reports.push(w.to_vec()))
                .build(),
        ),
    )
}

fn mount() -> Runtime<S> {
    let s = S {
        panels: PanelGroupState::new(),
        right: true,
        right_max: None,
        reports: Vec::new(),
        pressed: 0,
    };
    let mut rt = Runtime::new(s, view, (1200.0, 600.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<S>) {
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
    rt.settle_all();
    rt.frame(1.0 / 60.0);
}

fn rect(rt: &Runtime<S>, key: &str) -> [f32; 4] {
    rt.elements()
        .into_iter()
        .find(|e| !e.exiting && e.key.as_deref() == Some(key))
        .unwrap_or_else(|| panic!("{key} is drawn"))
        .rect
}

fn width(rt: &Runtime<S>, key: &str) -> f32 {
    rect(rt, key)[2]
}

fn drag_by(rt: &mut Runtime<S>, from_x: f32, dx: f32) {
    let sep = rect(rt, "pg-sep-0");
    let y = sep[1] + sep[3] / 2.0;
    rt.pointer_move(from_x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(from_x, y);
    rt.frame(1.0 / 60.0);
    for step in 1..=4 {
        rt.pointer_move(from_x + dx * step as f32 / 4.0, y);
        rt.frame(1.0 / 60.0);
    }
    rt.pointer_up(from_x + dx, y);
    settle(rt);
}

fn center(rt: &Runtime<S>) -> f32 {
    let sep = rect(rt, "pg-sep-0");
    sep[0] + sep[2] / 2.0
}

#[test]
fn a_drag_resizes_and_stops_at_the_minimums() {
    let mut rt = mount();
    assert_eq!(width(&rt, "left"), 300.0);
    let c = center(&rt);
    drag_by(&mut rt, c, -100.0);
    assert_eq!(
        width(&rt, "left"),
        240.0,
        "the left panel stops at its minimum"
    );
    let c = center(&rt);
    drag_by(&mut rt, c, 150.0);
    assert_eq!(width(&rt, "left"), 390.0, "and grows by the drag");
    let c = center(&rt);
    drag_by(&mut rt, c, 2000.0);
    assert!(
        width(&rt, "middle") >= 200.0,
        "the middle keeps its minimum"
    );
    assert!(width(&rt, "right") >= 280.0, "and so does the right");
}

#[test]
fn a_drag_stops_at_the_maximum() {
    let mut rt = mount();
    rt.update(|s, _| s.right_max = Some(360.0));
    settle(&mut rt);
    let sep = rect(&rt, "pg-sep-1");
    let (x, y) = (sep[0] + sep[2] / 2.0, sep[1] + sep[3] / 2.0);
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    for step in 1..=4 {
        rt.pointer_move(x - 200.0 * step as f32 / 4.0, y);
        rt.frame(1.0 / 60.0);
    }
    rt.pointer_up(x - 200.0, y);
    settle(&mut rt);
    assert_eq!(
        width(&rt, "right"),
        360.0,
        "the right panel stops at its maximum"
    );
}

#[test]
fn the_separator_grabs_over_16_px_inside_an_8_px_gap() {
    let mut rt = mount();
    let gap = theme::px(Token::PanelGap);
    let sep = rect(&rt, "pg-sep-0");
    assert_eq!(sep[2], gap, "the separator is the panel gap");
    assert_eq!(width(&rt, "pg-sep-0-hit"), 16.0, "its grab area is 16 px");
    // Grab 3 px outside the gap, over the left panel's edge.
    drag_by(&mut rt, sep[0] - 3.0, 40.0);
    assert_eq!(
        width(&rt, "left"),
        340.0,
        "a grab just outside the gap still drags"
    );
}

#[test]
fn the_grab_area_reaches_over_the_right_hand_panel() {
    let mut rt = mount();
    let sep = rect(&rt, "pg-sep-0");
    drag_by(&mut rt, sep[0] + sep[2] + 3.0, 50.0);
    assert_eq!(
        width(&rt, "left"),
        350.0,
        "a grab 3 px into the right panel drags"
    );
    assert_eq!(
        rt.state.pressed, 0,
        "and the panel under it never hears the press"
    );
}

#[test]
fn a_hidden_panel_gives_its_space_back_and_keeps_its_size() {
    let mut rt = mount();
    let before = width(&rt, "middle");
    let sep = rect(&rt, "pg-sep-1");
    drag_by_sep1(&mut rt, sep[0] + sep[2] / 2.0, -20.0);
    assert_eq!(width(&rt, "right"), 340.0);
    rt.update(|s, _| s.right = false);
    settle(&mut rt);
    let gap = theme::px(Token::PanelGap);
    assert_eq!(
        width(&rt, "middle"),
        before - 20.0 + 340.0 + gap,
        "the middle takes the right's width and its gap"
    );
    rt.update(|s, _| s.right = true);
    settle(&mut rt);
    assert_eq!(
        width(&rt, "right"),
        340.0,
        "expanded, it is as wide as it was"
    );
}

fn drag_by_sep1(rt: &mut Runtime<S>, x: f32, dx: f32) {
    let sep = rect(rt, "pg-sep-1");
    let y = sep[1] + sep[3] / 2.0;
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x + dx / 2.0, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x + dx, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x + dx, y);
    settle(rt);
}

#[test]
fn sizes_are_reported_once_per_drag_end() {
    let mut rt = mount();
    let c = center(&rt);
    drag_by(&mut rt, c, 60.0);
    assert_eq!(rt.state.reports.len(), 1, "one report for the drag");
    let last = rt.state.reports.last().cloned().unwrap();
    assert_eq!(last.len(), 3, "a width per visible panel");
    assert_eq!(last[0], 360.0);
    assert_eq!(
        rt.state.panels.size("left"),
        Some(360.0),
        "the state keeps it"
    );
    assert_eq!(
        rt.state.panels.size("middle"),
        None,
        "the centre stays flexible"
    );
}

#[test]
fn remembered_sizes_seed_the_group() {
    let s = S {
        panels: PanelGroupState::with_sizes([("left", 280.0)]),
        right: true,
        right_max: None,
        reports: Vec::new(),
        pressed: 0,
    };
    let mut rt = Runtime::new(s, view, (1200.0, 600.0), Env::new(true, 2.0));
    settle(&mut rt);
    assert_eq!(width(&rt, "left"), 280.0);
}
