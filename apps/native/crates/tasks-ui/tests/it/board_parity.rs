//! NV-13 contract (AC10): what the Board draws, as React says it (`task-board-view.tsx` :1042,
//! :1195-1370, `board-parts.tsx` :87-206, `task-card.tsx` :157-468): a header of mark, name, count
//! and "+"; a folded column's button names its count; a card leads with its status and carries one
//! meta line (date, counts, avatar). Widths, heights and the avatars' initials wait for the drawing.

use crate::board_fixtures;

use std::collections::HashMap;
use std::sync::Arc;

use board_fixtures::*;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::board::{add_label, assignee_label, column_menu, folded_label, initials};
use moduo_tasks_ui::{TasksIntent, TasksUi};

fn mounted() -> TasksUi {
    let mut t0 = card("t0", "a", "s-todo");
    t0.assignee_id = Some("u1".into());
    t0.priority = Some(PriorityLevel::High);
    t0.due_on = Some("2026-10-12".into());
    let mut t1 = card("t1", "b", "s-todo");
    t1.assignee_id = Some("u2".into());
    let tasks = vec![
        t0,
        t1,
        card("tb", "c", "s-backlog"),
        card("t2", "d", "s-doing"),
    ];
    let mut t = mount(tasks.iter().map(|t| t.to_owned_row()).collect());
    let mut comments = HashMap::new();
    comments.insert("t0".to_string(), 2usize);
    let base = snap(tasks);
    t.set_snapshot(Arc::new(
        Snapshot {
            comment_counts: Arc::new(comments),
            ..(*base).clone()
        }
        .indexed(),
    ));
    t.set_people(
        [
            ("u1".to_string(), "Pat Morgan".to_string()),
            ("u2".to_string(), "Ana Kowalska".to_string()),
        ]
        .into_iter()
        .collect(),
    );
    t
}

#[test]
fn columns_take_the_board_width_and_a_header_with_count_and_add() {
    let t = mounted();
    let c = column(&t, "s-todo");
    assert_eq!(c.tasks.len(), 2, "the count");
    assert_eq!(add_label(c), "Add a task to To do");
    assert!(c.mark.is_some(), "the status mark");
}

#[test]
fn a_columns_menu_folds_it() {
    let mut t = mounted();
    let menu = column_menu(column(&t, "s-todo"));
    assert_eq!(menu.labels(), vec!["Fold"]);
    let pick = menu
        .find("board-fold")
        .and_then(|c| c.pick.clone())
        .unwrap();
    t.act(|t| pick.run(t));
    assert!(t.board.folded(column(&t, "s-todo")));
    assert!(t.take_intents().iter().any(
        |i| matches!(i, TasksIntent::SaveFold { group, folded: true, .. } if group == "s-todo")
    ));
}

#[test]
fn a_folded_column_is_a_small_button_with_its_count() {
    let t = mounted();
    assert_eq!(
        folded_label(column(&t, "s-backlog")),
        "Backlog, 1 task, unfold"
    );
    assert_eq!(initials("In progress"), "IP");
    assert_eq!(initials("Backlog"), "BA");
}

#[test]
fn a_card_leads_with_its_glyph_and_carries_its_meta() {
    let t = mounted();
    let f = t.board.facts("t0").expect("t0's facts");
    assert_eq!(f.status_name, "To do");
    assert!(f.date.is_some(), "the due date");
    assert_eq!(f.comments, 2);
    assert_eq!(f.priority, 3);
    assert_eq!(assignee_label(f).as_deref(), Some("Assignee: Pat Morgan"));
    let f1 = t.board.facts("t1").unwrap();
    assert_eq!(
        assignee_label(f1).as_deref(),
        Some("Assignee: Ana Kowalska")
    );
    assert!(t.board.show_assignee(), "two people: the avatar shows");
}
