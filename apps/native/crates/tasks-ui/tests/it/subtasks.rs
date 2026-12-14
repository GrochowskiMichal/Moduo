//! Subtasks, tags and the description (old `tests/subtasks.rs`, `description.rs`).
//! The description's fold mask and line measuring wait for the Rune drawing.

use crate::detail_support;

use detail_support::*;
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_ui::rune::TextEdit;

#[test]
fn a_subtask_is_added_under_the_open_task() {
    let mut t = mount(snapshot(vec![task(1)]));
    open(&mut t, "t1");
    t.take_intents();
    t.act(|t| t.detail.start_subtask(&t.ctx, &mut t.out));
    assert!(t.detail.subtask_adding);
    t.detail.subtask_draft = TextEdit::new("Write copy");
    t.act(|t| t.detail.commit_subtask(&t.ctx, &mut t.out));
    let e = edits(&mut t);
    assert!(
        matches!(e.as_slice(), [TaskEdit::AddSubtask { parent, title }] if parent == "t1" && title == "Write copy"),
        "{e:?}"
    );
}

#[test]
fn subtasks_list_with_their_count() {
    let mut sub = task(2);
    sub.parent_id = Some("t1".into());
    sub.status = TaskStatus::Done;
    let mut t = mount(snapshot(vec![task(1), sub]));
    open(&mut t, "t1");
    let f = t.detail.subtasks(&t.ctx).expect("the section");
    assert_eq!(f.rows.len(), 1);
    assert!(f.count.unwrap_or_default().contains('1'));
}

#[test]
fn ticking_a_subtask_saves_its_status() {
    let mut sub = task(2);
    sub.parent_id = Some("t1".into());
    let mut t = mount(snapshot(vec![task(1), sub]));
    open(&mut t, "t1");
    t.take_intents();
    t.act(|t| t.detail.toggle_subtask("t2", &t.ctx, &mut t.out));
    assert!(matches!(
        edits(&mut t).as_slice(),
        [TaskEdit::Status { .. }]
    ));
}

#[test]
fn an_empty_description_shows_its_hint_and_edits() {
    let mut t = mount(snapshot(vec![task(1)]));
    open(&mut t, "t1");
    t.take_intents();
    let d = t
        .detail
        .description(&t.ctx, false)
        .expect("the description");
    assert!(d.empty);
    t.act(|t| t.detail.start_description(&t.ctx, &mut t.out));
    let (edit, _) = t.detail.desc_editing.as_mut().expect("editing");
    *edit = TextEdit::new("A plan");
    t.act(|t| t.detail.finish_description(true, &mut t.out));
    assert_eq!(edits(&mut t).len(), 1);
    assert!(t.detail.desc_editing.is_none());
}

#[test]
fn a_cancelled_description_sends_nothing() {
    let mut t = mount(snapshot(vec![task(1)]));
    open(&mut t, "t1");
    t.take_intents();
    t.act(|t| t.detail.start_description(&t.ctx, &mut t.out));
    let (edit, _) = t.detail.desc_editing.as_mut().expect("editing");
    *edit = TextEdit::new("Nope");
    t.act(|t| t.detail.finish_description(false, &mut t.out));
    assert!(edits(&mut t).is_empty());
}

#[test]
fn a_long_description_folds() {
    let mut long = task(1);
    long.description = (1..=30).map(|i| format!("Line {i}\n\n")).collect();
    let mut t = mount(snapshot(vec![long]));
    open(&mut t, "t1");
    let d = t.detail.description(&t.ctx, false).unwrap();
    assert!(d.folded);
    assert!(d.toggle.is_some());
    t.detail.toggle_description();
    assert!(!t.detail.description(&t.ctx, false).unwrap().folded);
}
