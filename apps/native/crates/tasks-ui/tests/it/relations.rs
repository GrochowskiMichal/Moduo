//! The pane's Waiting, Blocked by, Blocks and Linked sections (old `tests/relations.rs`, NT-43).
//! The traps: a cycle is refused before anything is written; a task already linked is not linked
//! again.

use crate::detail_support;

use std::sync::Arc;

use detail_support::*;
use moduo_contracts::model::{TaskRelation, TaskWaitingEntry};
use moduo_contracts::vocab::TaskWaitingKind;
use moduo_tasks_ui::detail::relations::CYCLE;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::intent::RelationIntent;
use moduo_tasks_ui::TasksUi;
use moduo_ui::rune::TextEdit;

fn relation(blocker: &str, blocked: &str) -> TaskRelation {
    TaskRelation {
        id: format!("r-{blocker}-{blocked}"),
        workspace_id: "w".into(),
        blocker_task_id: blocker.into(),
        blocked_task_id: blocked.into(),
        created_at: "2026-10-01T00:00:00Z".into(),
    }
}

fn waiting(id: &str, label: &str) -> TaskWaitingEntry {
    TaskWaitingEntry {
        id: id.into(),
        workspace_id: "w".into(),
        task_id: "t1".into(),
        kind: TaskWaitingKind::Text,
        reference: None,
        label: Some(label.into()),
        since: "2026-10-10T00:00:00Z".into(),
        created_by: Some("u1".into()),
        updated_at: String::new(),
    }
}

fn pane(relations: Vec<TaskRelation>, marks: Vec<TaskWaitingEntry>) -> TasksUi {
    let mut s = snapshot((1..=3).map(task).collect());
    s.relations = Arc::new(relations);
    s.waiting = Arc::new(marks);
    let mut t = mount(s);
    open(&mut t, "t1");
    t.take_intents();
    t
}

#[test]
fn add_and_remove_a_waiting_mark() {
    let mut t = pane(vec![], vec![waiting("w1", "Legal review")]);
    let f = t.detail.relations.facts(&t.ctx);
    assert!(f.waiting_shown);
    assert_eq!(f.waiting[0].id, "relations-waiting-w1");
    assert!(f.waiting[0].text.contains("Legal review"));

    t.act(|t| t.detail.relations.start_waiting(&mut t.out));
    t.detail.relations.adding = Some(TextEdit::new("Client sign-off"));
    t.act(|t| t.detail.relations.commit_waiting(&t.ctx, &mut t.out));
    assert_eq!(
        edits(&mut t),
        vec![TaskEdit::AddWaiting {
            id: "t1".into(),
            label: "Client sign-off".into()
        }]
    );

    let remove = f.waiting[0].remove.clone().expect("an ×");
    t.act(|t| t.detail.relations.remove(remove, &t.ctx, &mut t.out));
    assert_eq!(
        edits(&mut t),
        vec![TaskEdit::RemoveWaiting {
            entry_id: "w1".into()
        }]
    );
}

#[test]
fn an_empty_waiting_note_writes_nothing() {
    let mut t = pane(vec![], vec![]);
    assert!(!t.detail.relations.facts(&t.ctx).waiting_shown);
    t.act(|t| t.detail.relations.start_waiting(&mut t.out));
    assert!(t.detail.relations.facts(&t.ctx).waiting_shown);
    t.detail.relations.adding = Some(TextEdit::new("   "));
    t.act(|t| t.detail.relations.commit_waiting(&t.ctx, &mut t.out));
    assert!(edits(&mut t).is_empty());
    assert!(t.detail.relations.adding.is_none());
}

#[test]
fn pick_a_blocker() {
    let mut t = pane(vec![], vec![]);
    t.detail.relations.toggle_picking();
    let picks = t.detail.relations.facts(&t.ctx).blocker_picks;
    assert!(picks.iter().any(|(id, _)| id == "t2"), "{picks:?}");
    assert!(!picks.iter().any(|(id, _)| id == "t1"), "never itself");
    t.act(|t| {
        t.detail
            .relations
            .pick_blocker("t2".into(), &t.ctx, &mut t.out)
    });
    assert_eq!(
        edits(&mut t),
        vec![TaskEdit::AddBlocker {
            id: "t1".into(),
            blocker_id: "t2".into()
        }]
    );
    assert!(!t.detail.relations.picking);
}

#[test]
fn a_blocker_lists_with_its_remove() {
    let t = pane(vec![relation("t2", "t1")], vec![]);
    let f = t.detail.relations.facts(&t.ctx);
    assert_eq!(f.blocked_by[0].id, "relations-blocked-by-t2");
    assert_eq!(
        f.blocked_by[0].remove,
        Some(RelationIntent::RemoveBlocker {
            task_id: "t1".into(),
            blocker_id: "t2".into()
        })
    );
}

#[test]
fn a_cycle_is_refused() {
    // t1 already blocks t2: t2 can't block t1.
    let mut t = pane(vec![relation("t1", "t2")], vec![]);
    let f = t.detail.relations.facts(&t.ctx);
    assert_eq!(f.blocks[0].id, "relations-blocks-t2");
    t.act(|t| {
        t.detail
            .relations
            .pick_blocker("t2".into(), &t.ctx, &mut t.out)
    });
    assert!(edits(&mut t).is_empty());
    assert_eq!(t.detail.relations.error.as_deref(), Some(CYCLE));
    assert!(CYCLE.contains("cycle"));
}

#[test]
fn dropping_a_task_on_the_pane_links_it_once() {
    let mut t = pane(vec![], vec![]);
    t.detail.relations.links = vec!["t3".into()];
    assert_eq!(
        t.detail.relations.facts(&t.ctx).linked[0].id,
        "relations-linked-t3"
    );
    for id in ["t2", "t3", "t1", "t2"] {
        let id = id.to_string();
        t.act(|t| t.detail.drop_task(id, &t.ctx, &mut t.out));
    }
    assert_eq!(
        edits(&mut t),
        vec![TaskEdit::Link {
            id: "t1".into(),
            other_id: "t2".into()
        }]
    );
}
