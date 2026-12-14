//! NV-20 contract tests (specs/native-visual-parity.md): All leaves the Inbox out, as the web's
//! `allView` does (`my-tasks.ts`), and the full page counts like the web's `pageOrder`
//! (`use-plan-panel-state.tsx`): every top-level task of the place, a folded group's too.

use crate::list_support;

use list_support::*;
use moduo_contracts::model::Task;

#[test]
fn all_leaves_the_inbox_out() {
    let in_inbox = Task {
        bucket_id: "inbox-b".into(),
        ..task(1)
    };
    let snap = snapshot(vec![in_inbox, task(2), task(3)]);
    let ids: Vec<String> = moduo_tasks_ui::list::place_tasks(&snap, "all")
        .into_iter()
        .map(|t| t.id.clone())
        .collect();
    assert_eq!(ids, ["t2", "t3"]);
}

#[test]
fn the_full_page_counts_a_folded_groups_tasks() {
    let other = Task {
        bucket_id: "b2".into(),
        ..task(3)
    };
    let mut t = ui(vec![task(1), task(2), other], "all");
    let mut folded = false;
    list(&mut t, |l, ctx, out| folded = l.fold_group("Ops", ctx, out));
    assert!(folded, "Ops folds");
    assert_eq!(
        rows(&t),
        ["t1", "t2"],
        "the folded group's row is not listed"
    );
    assert_eq!(
        t.list.page_order(),
        ["t1", "t2", "t3"],
        "but the page counts it"
    );
}
