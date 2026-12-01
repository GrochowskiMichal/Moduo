//! A task's thread for the pane (NT-26): its trail from `module_activity` and its comments, read as
//! the signed-in person; the comment ops (`comments_op_add`, `_edit`, `_delete`). Comments don't sit
//! in the Tasks store: the pane reads the thread when it opens a task and again whenever the store's
//! comment count for it changes.

use moduo_supabase::{Client, Order};
use moduo_tasks_core::activity::ActorType;
use moduo_tasks_core::feed::{ActivityEntry, Comment};
use moduo_tasks_ui::feed::FeedData;
use serde_json::{json, Value};

fn s(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(|x| x.as_str()).map(String::from)
}

fn activity_of(r: &Value) -> Option<ActivityEntry> {
    Some(ActivityEntry {
        id: s(r, "id")?,
        op: s(r, "op")?,
        payload: r.get("payload").cloned().unwrap_or(Value::Null),
        actor_type: ActorType::parse(&s(r, "actor_type").unwrap_or_default()),
        actor_id: s(r, "actor_id"),
        actor_label: s(r, "actor_label"),
        created_at: s(r, "created_at")?,
    })
}

fn comment_of(r: &Value) -> Option<Comment> {
    Some(Comment {
        id: s(r, "id")?,
        body: s(r, "body").unwrap_or_default(),
        author_id: s(r, "created_by"),
        author_label: s(r, "author_label"),
        created_at: s(r, "created_at")?,
        edited_at: s(r, "edited_at"),
        deleted_at: s(r, "deleted_at"),
    })
}

/// The task's trail (newest 50) and its live comments.
pub async fn read_feed(client: Client, workspace: String, task_id: String) -> FeedData {
    let activity: Vec<Value> = client
        .from("module_activity")
        .select("*")
        .eq("workspace_id", &workspace)
        .eq("entity_type", "task")
        .eq("entity_id", &task_id)
        .eq("module", "tasks")
        .order("created_at", Order::Desc)
        .limit(50)
        .fetch()
        .await
        .unwrap_or_default();
    let comments: Vec<Value> = client
        .from("comments")
        .select("*")
        .eq("workspace_id", &workspace)
        .eq("entity_type", "task")
        .eq("entity_id", &task_id)
        .is_null("deleted_at")
        .order("created_at", Order::Asc)
        .fetch()
        .await
        .unwrap_or_default();
    FeedData {
        activity: activity.iter().filter_map(activity_of).collect(),
        comments: comments.iter().filter_map(comment_of).collect(),
    }
}

/// A comment op; Err with the server's words when refused.
pub async fn comment_op(
    client: Client,
    workspace: String,
    op: moduo_tasks_ui::edit::TaskEdit,
) -> Result<(), String> {
    use moduo_tasks_ui::edit::TaskEdit;
    let (name, args) = match op {
        TaskEdit::PostComment { id, body } => (
            "comments_op_add",
            json!({ "p_workspace_id": workspace, "p_entity_type": "task", "p_entity_id": id, "p_body": body,
                    "p_mentioned_user_ids": [], "p_entity_label": null, "p_entity_icon": null }),
        ),
        TaskEdit::EditComment { comment_id, body } => (
            "comments_op_edit",
            json!({ "p_comment_id": comment_id, "p_body": body, "p_mentioned_user_ids": [] }),
        ),
        TaskEdit::DeleteComment { comment_id } => {
            ("comments_op_delete", json!({ "p_comment_id": comment_id }))
        }
        _ => return Ok(()),
    };
    client
        .rpc::<Value>(name, args)
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// A repeat's cycles, newest first (`tasks_op_history`, `taskCyclesFromJson`); empty when it
/// can't be read.
pub async fn read_history(
    client: Client,
    workspace: String,
    task_id: String,
) -> Vec<moduo_tasks_core::repeat_history::TaskCycle> {
    use moduo_tasks_core::repeat_history::{CycleKind, TaskCycle};
    let data = client
        .rpc::<Value>(
            "tasks_op_history",
            json!({ "p_workspace_id": workspace, "p_task_id": task_id }),
        )
        .await
        .unwrap_or(Value::Null);
    let mut out: Vec<TaskCycle> = data
        .as_array()
        .map(|a| a.as_slice())
        .unwrap_or_default()
        .iter()
        .filter_map(|e| {
            let kind = match e.get("kind")?.as_str()? {
                "done" => CycleKind::Done,
                "skipped" => CycleKind::Skipped,
                _ => return None,
            };
            Some(TaskCycle {
                kind,
                at: s(e, "at")?,
                cycle: s(e, "cycle"),
                by: s(e, "by"),
                my_seconds: e
                    .get("my_seconds")
                    .and_then(Value::as_i64)
                    .filter(|n| *n > 0)
                    .unwrap_or(0),
            })
        })
        .collect();
    out.sort_by(|a, b| b.at.cmp(&a.at));
    out
}
