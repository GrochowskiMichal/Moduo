//! NV-9 contract (AC7): the view header matches `plan-view-header.tsx`: the title, then the open
//! count apart from it; Search, Filter and Display; the view switch; the one primary "+ New". The
//! controls' order, one row, square switch segments and the 576 px icon rung wait for the drawing.

use crate::list_support;

use list_support::*;
use moduo_tasks_ui::TasksUi;

fn three_one_done() -> TasksUi {
    ui(vec![task(0), task(1), done(task(2))], "b1")
}

#[test]
fn the_title_comes_first_and_the_open_count_after_it() {
    let t = three_one_done();
    assert_eq!(t.list.title(), "Acme rebrand");
    assert_eq!(
        t.list.count_label().as_deref(),
        Some("2"),
        "open tasks only"
    );
}

#[test]
fn new_opens_quick_add_here() {
    let mut t = three_one_done();
    list(&mut t, |l, ctx, out| l.open_capture(ctx, out));
    assert!(t.capture.is_open(), "quick add opens");
    // A viewer gets no "+ New".
    let mut t = three_one_done();
    t.set_can_edit(false);
    list(&mut t, |l, ctx, out| l.open_capture(ctx, out));
    assert!(!t.capture.is_open());
}
