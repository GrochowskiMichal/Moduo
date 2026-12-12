//! NF-22 pane scroll: the gutter is stable whether or not the content overflows, the pane scrolls
//! instead of growing, and the thumb drags the pane.

use moduo_ui::primitives::{scroll_gutter, PaneScroll};
use moduo_ui::rune::{col, el, row, Cx, El, Env, Runtime};
use moduo_ui::sp;

fn pane(id: &str, rows: usize) -> El {
    col().w(300.0).h(200.0).child(
        PaneScroll::new(id)
            .children((0..rows).map(|i| el().key(format!("{id}-row-{i}")).w_full().h(30.0)))
            .build(),
    )
}

fn view(_: &(), _: &mut Cx<()>) -> El {
    row()
        .gap(sp(4.0))
        .child(pane("short", 2))
        .child(pane("long", 50))
}

fn mount() -> Runtime<()> {
    let mut rt = Runtime::new((), view, (800.0, 400.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<()>) {
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
    rt.settle_all();
    rt.frame(1.0 / 60.0);
}

fn rect(rt: &Runtime<()>, key: &str) -> [f32; 4] {
    rt.elements()
        .into_iter()
        .find(|e| !e.exiting && e.key.as_deref() == Some(key))
        .unwrap_or_else(|| panic!("{key} is drawn"))
        .rect
}

#[test]
fn the_gutter_is_stable_whether_or_not_content_overflows() {
    let rt = mount();
    let (short, long, pane) = (
        rect(&rt, "short-content"),
        rect(&rt, "long-content"),
        rect(&rt, "long"),
    );
    assert_eq!(
        short[2], long[2],
        "content is as wide with or without a scrollbar"
    );
    assert_eq!(
        rect(&rt, "long-row-0")[2],
        pane[2] - scroll_gutter(),
        "the gutter is reserved"
    );
    assert!(pane[3] <= 200.0, "the pane scrolls instead of growing");
}

#[test]
fn the_thumb_drags_the_pane() {
    let mut rt = mount();
    let thumbs: Vec<[f32; 4]> = rt
        .elements()
        .into_iter()
        .filter(|e| e.key.as_deref() == Some("thumb") && e.rect[3] > 0.0)
        .map(|e| e.rect)
        .collect();
    let pane = rect(&rt, "long");
    let bar = *thumbs
        .iter()
        .find(|r| r[0] >= pane[0] && r[0] < pane[0] + pane[2])
        .expect("the long pane shows a thumb");
    assert!(bar[3] > 0.0, "sized to the visible share");
    let before = rect(&rt, "long-row-0")[1];
    let (x, y) = (bar[0] + bar[2] / 2.0, bar[1] + sp(2.0));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    for step in 1..=4 {
        rt.pointer_move(x, y + 20.0 * step as f32);
        rt.frame(1.0 / 60.0);
    }
    rt.pointer_up(x, y + 80.0);
    settle(&mut rt);
    let after = rect(&rt, "long-row-0")[1];
    assert!(
        after < before - 100.0,
        "dragging the thumb down scrolls the content up ({before} → {after})"
    );
}
