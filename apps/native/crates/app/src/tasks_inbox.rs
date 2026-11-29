//! The Inbox's triage in the app (NT-37): each `InboxIntent` becomes a drop (one write, one Undo) and,
//! where React leaves a note, a comment; a snooze goes into this person's synced preferences
//! (`tasksInbox.snoozed[workspace][task]`), which the List reads back to hide it until its day.

use moduo_tasks_core::inbox::{decline_comment, duplicate_comment, InboxSnooze};
use moduo_tasks_core::statuses::StatusKey;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::list::InboxIntent;
use moduo_ui::gpui::{App, WeakEntity};
use serde_json::{json, Value};

use crate::tasks_frame::TasksFrame;

/// This person's snoozes in a workspace.
pub fn snoozes_of(value: &Value, workspace: &str) -> Vec<(String, InboxSnooze)> {
    value["tasksInbox"]["snoozed"][workspace]
        .as_object()
        .map(|o| {
            o.iter()
                .filter_map(|(id, e)| {
                    Some((
                        id.clone(),
                        InboxSnooze {
                            until: e["until"].as_str()?.to_string(),
                            stamp: e["stamp"].as_str().map(String::from),
                        },
                    ))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn set_snooze(value: &mut Value, workspace: &str, id: &str, until: &str) {
    if !value.is_object() {
        *value = json!({});
    }
    let inbox = &mut value["tasksInbox"];
    if !inbox.is_object() {
        *inbox = json!({});
    }
    let snoozed = &mut inbox["snoozed"];
    if !snoozed.is_object() {
        *snoozed = json!({});
    }
    let mine = &mut snoozed[workspace];
    if !mine.is_object() {
        *mine = json!({});
    }
    mine[id] = json!({ "until": until, "stamp": null });
}

/// Run one triage for the frame's person.
pub fn run(frame: &WeakEntity<TasksFrame>, intent: InboxIntent, cx: &mut App) {
    let Some(f) = frame.upgrade() else { return };
    let (user, ws, can_edit, snap) = {
        let f = f.read(cx);
        (
            f.user().to_string(),
            f.workspace().to_string(),
            f.can_edit(),
            f.snapshot(),
        )
    };
    let Some(engine) = crate::tasks_engine::engine(cx) else {
        return;
    };
    let drop = |write: BulkWrite| engine.drop_task(&user, &ws, can_edit, write);
    let write = |id: &str| BulkWrite {
        task_id: id.to_string(),
        ..BulkWrite::default()
    };
    match intent {
        InboxIntent::Accept { id, project_id } => drop(BulkWrite {
            bucket_id: Some(project_id),
            assignee_id: Some(Some(user.clone())),
            ..write(&id)
        }),
        InboxIntent::Decline {
            id,
            note,
            hand_back: true,
        } => {
            let creator = snap
                .tasks
                .iter()
                .find(|t| t.id == id)
                .map(|t| t.creator_id.clone());
            if let Some(creator) = creator {
                drop(BulkWrite {
                    assignee_id: Some(Some(creator)),
                    ..write(&id)
                });
                let body = decline_comment("a teammate", &note);
                crate::tasks_frame::send_edit(frame, TaskEdit::PostComment { id, body }, cx);
            }
        }
        InboxIntent::Decline { id, .. } => drop(BulkWrite {
            status: Some(StatusKey::Archived),
            ..write(&id)
        }),
        InboxIntent::Duplicate { id, original_id } => {
            let title = snap
                .tasks
                .iter()
                .find(|t| t.id == id)
                .map(|t| t.title.clone())
                .unwrap_or_default();
            drop(BulkWrite {
                status: Some(StatusKey::Archived),
                ..write(&id)
            });
            let body = duplicate_comment(&title, &[]);
            crate::tasks_frame::send_edit(
                frame,
                TaskEdit::PostComment {
                    id: original_id,
                    body,
                },
                cx,
            );
        }
        InboxIntent::Snooze { id, until } => {
            crate::prefs_domain::SyncedPrefs::update(cx, |v| set_snooze(v, &ws, &id, &until));
            if let Some(f) = frame.upgrade() {
                let snoozed = snoozes_of(&crate::prefs_domain::SyncedPrefs::value(cx), &ws);
                let list = f.read(cx).list().clone();
                list.update(cx, |l, cx| l.set_snoozed(snoozed, cx));
            }
        }
    }
}
