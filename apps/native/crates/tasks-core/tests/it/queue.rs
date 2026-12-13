//! NT-10: the queue rules, ported one to one from `apps/app/src/features/tasks/queue.test.ts` (13
//! cases), plus two cases NT-9 deferred here: `restoreFocusPlace` from `check-off.test.ts` and the
//! Queue half of "never drifts and never counts in the Queue" from `model.test.ts`.
//!
//! The trap: queue keys compare bytewise, and a drag's anchor is only a task still queued on the
//! server (a just-finished one still showing never counts).

use std::sync::Arc;

use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::queue::{
    also_in_label, claim_label, claims_by_task, end_of_queue, moved_position, open_queue_count,
    queue_entries_of, queue_move, queue_tasks, restore_focus_place, with_own_queue, without_task,
    QueueMove, QueueOps,
};
use moduo_tasks_core::{Task, TaskQueueEntry};

const ME: &str = "u-me";
const MIKE: &str = "u-mike";
const OLA: &str = "u-ola";

fn entry_at(user_id: &str, task_id: &str, position: &str, queued_at: &str) -> TaskQueueEntry {
    TaskQueueEntry {
        id: format!("{user_id}:{task_id}"),
        workspace_id: "w1".into(),
        user_id: user_id.into(),
        task_id: task_id.into(),
        position: position.into(),
        queued_at: queued_at.into(),
        updated_at: queued_at.into(),
    }
}

fn entry(user_id: &str, task_id: &str, position: &str) -> TaskQueueEntry {
    entry_at(user_id, task_id, position, "2026-10-08T10:00:00Z")
}

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "b1".into(),
        title: id.into(),
        position: id.into(),
        ..Task::default()
    }
}

fn with_status(id: &str, status: TaskStatus) -> Task {
    Task { status, ..task(id) }
}

fn ids(tasks: &[Arc<Task>]) -> Vec<&str> {
    tasks.iter().map(|t| t.id.as_str()).collect()
}

fn mv(task_id: &str, after: Option<&str>) -> Option<QueueMove> {
    Some(QueueMove {
        task_id: task_id.into(),
        after_task_id: after.map(Into::into),
    })
}

// queueEntriesOf

#[test]
fn is_one_persons_line_up_by_position_compared_bytewise() {
    let rows = vec![
        entry(ME, "b", "000000mh34"),
        entry(MIKE, "x", "0000000001"),
        entry(ME, "a", "0000000zzz"),
        // A subdivided key sorts by its bytes: right after the key it extends.
        entry(ME, "c", "000000mh34i"),
    ];
    let mine: Vec<String> = queue_entries_of(&rows, Some(ME))
        .into_iter()
        .map(|e| e.task_id)
        .collect();
    assert_eq!(mine, ["a", "b", "c"]);
    assert!(queue_entries_of(&rows, None).is_empty());
}

// claimsByTask

#[test]
fn lists_who_else_has_each_task_queued_earliest_first_never_me() {
    let rows = vec![
        entry(ME, "t1", "1"),
        entry_at(OLA, "t1", "1", "2026-10-08T12:00:00Z"),
        entry_at(MIKE, "t1", "5", "2026-10-08T09:00:00Z"),
        entry(MIKE, "t2", "1"),
    ];
    let claims = claims_by_task(&rows, Some(ME));
    assert_eq!(
        claims.get("t1"),
        Some(&vec![MIKE.to_string(), OLA.to_string()])
    );
    assert_eq!(claims.get("t2"), Some(&vec![MIKE.to_string()]));
    assert!(!claims.contains_key("t3"));
}

// queueTasks + openQueueCount

#[test]
fn maps_my_rows_to_tasks_in_order_keeps_just_completed_ones_in_place_drops_archived_and_unknown() {
    let tasks = vec![
        task("t1"),
        with_status("t2", TaskStatus::Done),
        with_status("t3", TaskStatus::Archived),
        task("t4"),
    ];
    let mine = vec![
        entry(ME, "t4", "3"),
        entry(ME, "t1", "1"),
        entry(ME, "t3", "4"),
        entry(ME, "gone", "5"),
    ];
    let kept = vec![entry(ME, "t2", "2")];
    let tasks: Vec<Arc<Task>> = tasks.into_iter().map(Arc::new).collect();
    let queued = queue_tasks(&queue_entries_of(&mine, Some(ME)), &kept, &tasks);
    assert_eq!(ids(&queued), ["t1", "t2", "t4"]);
    // The rail counts open ones only.
    assert_eq!(open_queue_count(&queued), 2);
}

#[test]
fn drops_a_kept_row_once_its_task_is_reopened() {
    let tasks = vec![Arc::new(task("t1")), Arc::new(task("t2"))];
    let queued = queue_tasks(&[entry(ME, "t1", "1")], &[entry(ME, "t2", "2")], &tasks);
    assert_eq!(ids(&queued), ["t1"]);
}

// withOwnQueue / withoutTask

#[test]
fn replaces_only_my_rows_in_that_workspace_with_an_ops_answer() {
    let other = TaskQueueEntry {
        workspace_id: "w2".into(),
        ..entry(ME, "t9", "1")
    };
    let rows = vec![entry(ME, "t1", "1"), entry(MIKE, "t1", "1"), other.clone()];
    let next = with_own_queue(&rows, "w1", ME, &[entry(ME, "t2", "1")]);
    let mut got: Vec<String> = next.into_iter().map(|e| e.id).collect();
    got.sort();
    let mut want = vec![other.id, format!("{MIKE}:t1"), format!("{ME}:t2")];
    want.sort();
    assert_eq!(got, want);
}

#[test]
fn drops_every_persons_row_for_a_task() {
    let rows = vec![
        entry(ME, "t1", "1"),
        entry(MIKE, "t1", "1"),
        entry(MIKE, "t2", "2"),
    ];
    let left: Vec<String> = without_task(&rows, "t1")
        .iter()
        .map(|e| e.task_id.clone())
        .collect();
    assert_eq!(left, ["t2"]);
    // Nothing to drop: the very same rows (TypeScript's `toBe(rows)`).
    assert!(matches!(
        without_task(&rows, "nope"),
        std::borrow::Cow::Borrowed(_)
    ));
}

// positions

#[test]
fn end_of_queue_sorts_after_the_last_row() {
    let mine = vec![entry(ME, "a", "000000mh34"), entry(ME, "b", "00000168g8")];
    assert!(end_of_queue(&mine).as_str() > "00000168g8");
    assert_eq!(end_of_queue(&[]), "000000mh34");
}

#[test]
fn moved_position_lands_between_the_new_neighbours() {
    let mine = vec![
        entry(ME, "a", "000000mh34"),
        entry(ME, "b", "00000168g8"),
        entry(ME, "c", "000001ilsc"),
    ];
    let top = moved_position(&mine, "c", None);
    assert!(top.as_str() < "000000mh34");
    let middle = moved_position(&mine, "c", Some("a"));
    assert!(middle.as_str() > "000000mh34" && middle.as_str() < "00000168g8");
    let last = moved_position(&mine, "a", Some("c"));
    assert!(last.as_str() > "000001ilsc");
}

// queueMove

const QUEUED: [&str; 4] = ["a", "b", "c", "d"];

#[test]
fn finds_the_one_task_that_moved_and_what_it_now_follows() {
    assert_eq!(queue_move(&QUEUED, &["c", "a", "b", "d"]), mv("c", None));
    assert_eq!(
        queue_move(&QUEUED, &["b", "c", "a", "d"]),
        mv("a", Some("c"))
    );
    assert_eq!(
        queue_move(&QUEUED, &["a", "b", "d", "c"]),
        mv("d", Some("b"))
    );
}

#[test]
fn is_none_when_nothing_moved() {
    assert_eq!(queue_move(&QUEUED, &["a", "b", "c", "d"]), None);
}

#[test]
fn anchors_only_on_tasks_still_in_the_queue() {
    // "x" is done and shown in place but no longer queued on the server.
    assert_eq!(
        queue_move(&QUEUED, &["a", "x", "c", "b", "d"]),
        mv("c", Some("a"))
    );
}

#[test]
fn works_on_a_filtered_view_the_anchor_is_the_visible_queued_task_before_it() {
    assert_eq!(
        queue_move(&["a", "b", "c", "d"], &["d", "b"]),
        mv("d", None)
    );
}

// claim wording (D4-2)

#[test]
fn names_one_or_more_people() {
    assert_eq!(claim_label(&["Mike"]), "In Mike’s Focus");
    assert_eq!(claim_label(&["Mike", "Ola"]), "In Mike’s and Ola’s Focus");
    assert_eq!(
        claim_label(&["Mike", "Ola", "Sam"]),
        "In Mike’s, Ola’s and Sam’s Focus"
    );
    assert_eq!(claim_label(&[]), "");
    assert_eq!(also_in_label(&["Mike"]), "Also in Mike’s Focus");
}

// check-off.test.ts: restoreFocusPlace (deferred by NT-9)

struct FakeQueue {
    calls: Vec<String>,
}

impl QueueOps for FakeQueue {
    fn op_queue_add(
        &mut self,
        _workspace_id: &str,
        _task_id: &str,
    ) -> Result<Vec<TaskQueueEntry>, String> {
        self.calls.push("add".into());
        // On the server "b" has left the line-up meanwhile; the copy may not know yet.
        let e = |id: &str| TaskQueueEntry {
            id: id.into(),
            workspace_id: "w1".into(),
            user_id: "me".into(),
            task_id: id.into(),
            position: id.into(),
            queued_at: String::new(),
            updated_at: String::new(),
        };
        Ok(vec![e("a"), e("d"), e("c")])
    }

    fn op_queue_reorder(
        &mut self,
        _workspace_id: &str,
        _task_id: &str,
        after_task_id: Option<&str>,
    ) -> Result<Vec<TaskQueueEntry>, String> {
        self.calls
            .push(format!("after:{}", after_task_id.unwrap_or("null")));
        Ok(Vec::new())
    }
}

#[test]
fn restore_focus_place_adds_it_back_then_places_it_by_the_servers_line_up() {
    let mut ops = FakeQueue { calls: Vec::new() };
    restore_focus_place(&mut ops, "w1", "c", &["a", "b", "c", "d"]).expect("restored");
    assert_eq!(ops.calls, ["add", "after:a"]);
}

// model.test.ts: the Queue half of "never drifts and never counts in the Queue" (deferred by NT-9)

#[test]
fn a_backlog_task_never_counts_in_the_queue() {
    let open = Task {
        status_category: Some(TaskStatusCategory::Todo),
        ..task("open")
    };
    let parked = Task {
        status_category: Some(TaskStatusCategory::Backlog),
        ..task("parked")
    };
    assert_eq!(open_queue_count(&[Arc::new(open), Arc::new(parked)]), 1);
}
