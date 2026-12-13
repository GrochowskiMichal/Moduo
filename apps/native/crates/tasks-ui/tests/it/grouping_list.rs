//! NT-18 contract (AC7): grouping and folds; a fold reset keeps the selected task's group open;
//! → and ← expand and collapse subtasks. React: `task-list-view.tsx` :457-631 (groups, the
//! Backlog line), :1867-1942 (headers), `task-list-parts.tsx`, `list-keys.ts` :113-116.
//!
//! The traps: no grouping is `GroupBy::None` (one group "all"); folds are remembered per
//! workspace, place and grouping (`LoadFolds`, `SaveFold`).
//!
//! Waiting for drawing: the sticky header staying on top while scrolled into its group, and the
//! header's own press (here the fold is toggled by key).

use crate::list_support;

use list_support::*;
use moduo_contracts::model::Task;
use moduo_tasks_core::folds::FoldChoices;
use moduo_tasks_core::GroupBy;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::layout::Item;
use moduo_tasks_ui::{Reply, TasksIntent, TasksUi};

fn two_projects(n: usize) -> TasksUi {
    let tasks: Vec<Task> = (0..n)
        .map(|i| Task {
            bucket_id: if i < n / 2 { "b1".into() } else { "b2".into() },
            ..task(i)
        })
        .collect();
    let mut t = ui(tasks, "b1");
    // A place showing both projects, grouped by project: My tasks with everything mine.
    let mine: Vec<Task> = (0..n)
        .map(|i| Task {
            bucket_id: if i < n / 2 { "b1".into() } else { "b2".into() },
            assignee_id: Some("u1".into()),
            ..task(i)
        })
        .collect();
    t.set_snapshot(std::sync::Arc::new(snapshot(mine)));
    t.pick("mine");
    list(&mut t, |l, ctx, out| {
        l.set_group_by(GroupBy::Bucket, ctx, out)
    });
    t.take_intents();
    t
}

fn has(t: &TasksUi, id: &str) -> bool {
    rows(t).iter().any(|r| r == id)
}

#[test]
fn grouping_and_folds() {
    let mut t = two_projects(200);
    let header = t.list.items().iter().find_map(|i| match i {
        Item::Header { key, label, .. } if key == "b1" => Some(label.clone()),
        _ => None,
    });
    assert_eq!(
        header.as_deref(),
        Some("Acme rebrand"),
        "a header per project"
    );

    // Folding the first project hides its rows and brings the second's up.
    list(&mut t, |l, ctx, out| l.toggle_fold("b1", ctx, out));
    let saved: Vec<_> = t
        .take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::SaveFold { group, folded, .. } => Some((group, folded)),
            _ => None,
        })
        .collect();
    assert_eq!(saved, vec![("b1".to_string(), true)], "the fold is kept");
    assert!(!has(&t, "t0"), "a folded group's rows go");
    assert!(has(&t, "t100"), "the next group's rows follow");
    list(&mut t, |l, ctx, out| l.toggle_fold("b1", ctx, out));
    assert!(has(&t, "t0"), "unfolds");

    // Remembered folds come back folded.
    let key = t.list.fold_key().to_string();
    assert!(
        key.ends_with(":mine:bucket"),
        "per place and grouping: {key}"
    );
    cursor(&mut t, "t0");
    let folds: FoldChoices = [("b2".to_string(), true)].into_iter().collect();
    t.reply(Reply::Folds { key, folds });
    assert!(!has(&t, "t100"));
    // Another key's folds (an older place's answer) are ignored.
    let folds: FoldChoices = [("b1".to_string(), true)].into_iter().collect();
    t.reply(Reply::Folds {
        key: "w:b1:none".into(),
        folds,
    });
    assert!(has(&t, "t0"));
}

#[test]
fn a_new_grouping_asks_for_its_folds() {
    let mut t = two_projects(4);
    list(&mut t, |l, ctx, out| {
        l.set_group_by(GroupBy::Status, ctx, out)
    });
    let key = t.list.fold_key().to_string();
    assert!(t.take_intents().contains(&TasksIntent::LoadFolds { key }));
}

#[test]
fn a_fold_reset_keeps_the_selected_tasks_group_open() {
    let mut t = two_projects(20);
    let key = t.list.fold_key().to_string();
    let folds: FoldChoices = [("b2".to_string(), true)].into_iter().collect();
    t.reply(Reply::Folds { key, folds });
    assert!(!has(&t, "t15"));
    // A deep link (or the panel) selects a task in the folded group: the group opens for it.
    cursor(&mut t, "t15");
    assert!(has(&t, "t15"), "the selected task's row is there");
    assert_eq!(t.cursor(), Some("t15"));
}

#[test]
fn right_and_left_expand_and_collapse_subtasks() {
    let mut tasks: Vec<Task> = (0..5).map(task).collect();
    for i in [10, 11] {
        tasks.push(Task {
            parent_id: Some("t1".into()),
            ..task(i)
        });
    }
    let mut t = ui(tasks, "b1");
    click(&mut t, "t1");
    assert!(!has(&t, "t10"), "subtasks start folded");
    t.key(TaskKey::ExpandRow);
    assert!(has(&t, "t10") && has(&t, "t11"), "→ shows them");
    t.key(TaskKey::CursorNext);
    assert_eq!(t.cursor(), Some("t10"), "j walks into them");
    t.key(TaskKey::CollapseRow);
    assert_eq!(t.cursor(), Some("t1"), "← on a subtask goes to its parent");
    t.key(TaskKey::CollapseRow);
    assert!(!has(&t, "t10"), "← folds them");
}
