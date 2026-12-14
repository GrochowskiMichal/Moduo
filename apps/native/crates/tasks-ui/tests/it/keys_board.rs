//! NT-38 contract (AC8 its part): the Board's keys, one case each. React: `board-keys.ts`
//! (`boardKeyAction`, `moveInGrid` :71; ⌥⇧←/→ :31-34), `task-board-view.tsx` :861.
//!
//! The trap: ↑↓ stay inside a column, ←→ go to the nearest card of the next column that has cards;
//! ⌥⇧←/→ belong to the Board (`KeyScope::Board`), never Upcoming's day moves.

use crate::board_fixtures;

use board_fixtures::*;
use moduo_contracts::model::Task;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_ui::intent::ListIntent;
use moduo_tasks_ui::keys::{scope_of, KeyScope, TaskKey};
use moduo_tasks_ui::{TasksIntent, TasksUi};

fn tasks() -> Vec<Task> {
    vec![
        card("t0", "a", "s-todo"),
        card("t1", "b", "s-todo"),
        card("t2", "c", "s-doing"),
        card("t3", "d", "s-done"),
    ]
}

fn list_intents(t: &mut TasksUi) -> Vec<ListIntent> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::List(l) => Some(l),
            _ => None,
        })
        .collect()
}

fn drops(t: &mut TasksUi) -> Vec<BulkWrite> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Drop(w) => Some(w),
            _ => None,
        })
        .collect()
}

#[test]
fn down_and_j_move_down_a_column() {
    let mut t = mount(tasks());
    click(&mut t, "t0");
    t.key(TaskKey::CursorNext);
    assert_eq!(t.cursor(), Some("t1"));
    t.key(TaskKey::CursorNext);
    assert_eq!(t.cursor(), Some("t1"), "the column's end stays");
}

#[test]
fn up_and_k_move_up_a_column() {
    let mut t = mount(tasks());
    click(&mut t, "t1");
    t.key(TaskKey::CursorPrev);
    assert_eq!(t.cursor(), Some("t0"));
    t.key(TaskKey::CursorPrev);
    assert_eq!(t.cursor(), Some("t0"));
}

#[test]
fn right_and_left_go_to_the_nearest_card_of_the_next_column() {
    let mut t = mount(tasks());
    click(&mut t, "t1");
    t.key(TaskKey::ExpandRow);
    assert_eq!(t.cursor(), Some("t2"));
    t.key(TaskKey::ExpandRow);
    assert_eq!(t.cursor(), Some("t3"));
    t.key(TaskKey::CollapseRow);
    assert_eq!(t.cursor(), Some("t2"));
}

#[test]
fn space_and_x_finish() {
    let mut t = mount(tasks());
    click(&mut t, "t2");
    t.take_intents();
    assert!(t.key(TaskKey::ToggleDone));
    assert!(t.key(TaskKey::ToggleDone));
    assert_eq!(
        list_intents(&mut t),
        vec![
            ListIntent::ToggleDone("t2".into()),
            ListIntent::ToggleDone("t2".into())
        ]
    );
}

#[test]
fn cmd_backspace_deletes() {
    let mut t = mount(tasks());
    click(&mut t, "t3");
    t.take_intents();
    t.key(TaskKey::DeleteTask);
    assert_eq!(list_intents(&mut t), vec![ListIntent::Delete("t3".into())]);
}

#[test]
fn alt_shift_up_and_down_move_the_card_in_its_column() {
    let mut t = mount(tasks());
    click(&mut t, "t0");
    t.key(TaskKey::MoveDown);
    let d = drops(&mut t).last().cloned().expect("a move");
    assert_eq!(d.task_id, "t0");
    let p = d.position.unwrap();
    assert!(p.as_str() > "b" && p.as_str() < "c", "after t1: {p}");
}

#[test]
fn alt_shift_left_and_right_move_the_card_to_the_next_column() {
    let mut t = mount(tasks());
    click(&mut t, "t0");
    t.key(TaskKey::MoveRight);
    let d = drops(&mut t).last().cloned().expect("a move");
    assert_eq!(d.task_id, "t0");
    assert_eq!(d.status_id.as_deref(), Some("s-doing"));
    t.key(TaskKey::MoveLeft);
    let d = drops(&mut t).last().cloned().unwrap();
    assert_eq!(
        d.status_id.as_deref(),
        Some("s-backlog"),
        "to the column before To do"
    );
}

#[test]
fn alt_shift_left_and_right_are_the_boards_own() {
    assert_eq!(scope_of(TaskKey::MoveLeft), KeyScope::Board);
    assert_eq!(scope_of(TaskKey::MoveRight), KeyScope::Board);
}

#[test]
fn nothing_writes_without_edit_rights() {
    let mut t = mount(tasks());
    t.set_can_edit(false);
    click(&mut t, "t0");
    t.take_intents();
    t.key(TaskKey::ToggleDone);
    t.key(TaskKey::MoveRight);
    t.key(TaskKey::MoveDown);
    assert!(list_intents(&mut t).is_empty());
    assert!(drops(&mut t).is_empty());
}
