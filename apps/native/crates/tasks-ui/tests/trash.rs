//! NT-49 contract (the Recently deleted case of the old `misc.rs`): Recently deleted restores and
//! asks before a delete for good (`recently-deleted-view.tsx`).
//!
//! The trap: Delete forever has no Undo, so it answers only through its alert dialog.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_tasks_core::trash::{TasksTrash, TrashKind, TrashedBucket, TrashedTask};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::intent::{TasksIntent, TrashIntent};
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksUi};
use serde_json::json;

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn inbox() -> moduo_contracts::model::Bucket {
    moduo_contracts::task_rows::bucket_row_to_model(&json!({
        "id": "inbox", "workspace_id": "w", "owner_id": "u1", "name": "Inbox", "is_system": true,
        "position": "a", "created_at": "", "updated_at": "", "deleted_at": null,
    }))
    .unwrap()
}

fn trash() -> TasksTrash {
    TasksTrash {
        buckets: vec![TrashedBucket {
            id: "mkt".into(),
            name: "Marketing".into(),
            color: Some("teal".into()),
            deleted_at: Some("2026-10-08T12:00:00Z".into()),
            batch_id: Some("b1".into()),
            moved_task_ids: vec![],
        }],
        tasks: vec![
            TrashedTask {
                id: "m1".into(),
                title: "Brief".into(),
                bucket_id: "mkt".into(),
                deleted_at: Some("2026-10-08T12:00:00Z".into()),
                batch_id: Some("b1".into()),
            },
            TrashedTask {
                id: "solo".into(),
                title: "Call Ola".into(),
                bucket_id: "inbox".into(),
                deleted_at: Some("2026-10-09T06:00:00Z".into()),
                batch_id: None,
            },
        ],
    }
}

fn trash_intents(t: &mut TasksUi) -> Vec<TrashIntent> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Trash(x) => Some(x),
            _ => None,
        })
        .collect()
}

#[test]
fn restore_and_delete_for_good() {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            buckets: Arc::new(vec![inbox()]),
            ..Snapshot::default()
        }
        .indexed(),
    ));
    t.take_intents();
    t.act(|t| t.pick("trash"));
    assert!(
        t.take_intents().contains(&TasksIntent::ReadTrash),
        "read when it opens"
    );
    t.reply(Reply::Trash(trash()));

    let solo = t.trash.entry("solo").expect("the task row");
    assert_eq!(solo.label(), "Call Ola");
    assert!(t.trash.entry("mkt").is_some(), "the project is one row");
    assert!(
        t.trash.entry("m1").is_none(),
        "its finished task comes back with it, not on its own"
    );

    t.act(|t| t.trash.restore("solo", &t.ctx, &mut t.out));
    assert_eq!(
        trash_intents(&mut t),
        vec![TrashIntent::Restore {
            kind: TrashKind::Task,
            id: "solo".into(),
            label: "Call Ola".into(),
        }]
    );

    t.act(|t| t.trash.ask_delete("mkt", &t.ctx));
    assert!(
        t.trash.confirm_words().is_some(),
        "Delete forever asks first"
    );
    assert!(
        trash_intents(&mut t).is_empty(),
        "nothing is deleted before the answer"
    );
    t.act(|t| t.trash.cancel_delete());
    assert!(t.trash.confirm_words().is_none());
    assert!(trash_intents(&mut t).is_empty(), "Cancel deletes nothing");

    t.act(|t| t.trash.ask_delete("mkt", &t.ctx));
    t.act(|t| t.trash.confirm_delete(&mut t.out));
    assert_eq!(
        trash_intents(&mut t),
        vec![TrashIntent::DeleteForever {
            kind: TrashKind::Bucket,
            id: "mkt".into(),
        }]
    );
}

#[test]
fn without_edit_rights_nothing_is_restored_or_deleted() {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_can_edit(false);
    t.reply(Reply::Trash(trash()));
    t.act(|t| t.trash.restore("solo", &t.ctx, &mut t.out));
    t.act(|t| t.trash.ask_delete("mkt", &t.ctx));
    assert!(t.trash.confirm_words().is_none());
    assert!(trash_intents(&mut t).is_empty());
}
