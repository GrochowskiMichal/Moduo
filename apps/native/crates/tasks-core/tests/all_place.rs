//! NV-20: All lists every project's tasks but the Inbox's (`allView`, `my-tasks.ts`).

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_core::place::all_scope;

fn task(id: &str, bucket_id: &str) -> Task {
    Task {
        id: id.into(),
        bucket_id: bucket_id.into(),
        ..Task::default()
    }
}

#[test]
fn all_leaves_the_inbox_out() {
    let tasks = [task("a", "inbox"), task("b", "p1"), task("c", "p2")].map(Arc::new);
    let ids: Vec<String> = all_scope(&tasks, Some("inbox"))
        .into_iter()
        .map(|t| t.id.clone())
        .collect();
    assert_eq!(ids, ["b", "c"]);
    assert_eq!(all_scope(&tasks, None).len(), 3, "no Inbox yet: every task");
}
