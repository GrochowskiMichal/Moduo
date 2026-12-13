//! A task's thread for the pane (NT-26): its trail from `module_activity` and its comments, read as
//! the signed-in person; the comment ops (`comments_op_add`, `_edit`, `_delete`). Comments don't sit
//! in the Tasks store: the pane reads the thread when it opens a task and again whenever the store's
//! comment count for it changes.

use moduo_supabase::{Client, Order};
use moduo_tasks_core::activity::ActorType;
use moduo_tasks_core::feed::{ActivityEntry, Comment};
use moduo_tasks_ui::detail::{Attachment, FeedData, Reaction};
use moduo_tasks_ui::Reply;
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

/// The thread and the reactions on its comments.
pub async fn read_thread(
    client: Client,
    workspace: String,
    task_id: String,
) -> (FeedData, Vec<Reaction>) {
    let data = read_feed(client.clone(), workspace.clone(), task_id).await;
    let ids = data.comments.iter().map(|c| c.id.clone()).collect();
    let reactions = read_reactions(client, workspace, ids).await;
    (data, reactions)
}

/// The reactions on these comments (`comment_reactions`), oldest first; none when unreadable.
pub async fn read_reactions(
    client: Client,
    workspace: String,
    comment_ids: Vec<String>,
) -> Vec<Reaction> {
    if comment_ids.is_empty() {
        return Vec::new();
    }
    let ids: Vec<&str> = comment_ids.iter().map(String::as_str).collect();
    let rows: Vec<Value> = client
        .from("comment_reactions")
        .select("comment_id,user_id,reaction")
        .eq("workspace_id", &workspace)
        .in_("comment_id", &ids)
        .order("created_at", Order::Asc)
        .fetch()
        .await
        .unwrap_or_default();
    rows.iter()
        .filter_map(|r| {
            Some(Reaction {
                comment_id: s(r, "comment_id")?,
                emoji: s(r, "reaction")?,
                user_id: s(r, "user_id")?,
            })
        })
        .collect()
}

/// A task's ready files, oldest first (`listAttachments`); none when unreadable.
pub async fn read_attachments(
    client: Client,
    workspace: String,
    task_id: String,
) -> Vec<Attachment> {
    let rows: Vec<Value> = client
        .from("attachments")
        .select("id,file_name,mime,size_bytes,preview_path")
        .eq("workspace_id", &workspace)
        .eq("entity_type", "task")
        .eq("entity_id", &task_id)
        .eq("status", "ready")
        .is_null("deleted_at")
        .order("created_at", Order::Asc)
        .order("id", Order::Asc)
        .limit(500)
        .fetch()
        .await
        .unwrap_or_default();
    rows.iter()
        .filter_map(|r| {
            Some(Attachment {
                id: s(r, "id")?,
                file_name: s(r, "file_name").unwrap_or_default(),
                mime: s(r, "mime").unwrap_or_default(),
                size_bytes: r.get("size_bytes").and_then(Value::as_i64).unwrap_or(0),
                preview: s(r, "preview_path").is_some(),
            })
        })
        .collect()
}

/// The workspace's list's longest read (`listAttachments`): a full list may hold more.
const FILES_LIMIT: usize = 500;

/// The ready files on a project's tasks, newest first (`useProjectFiles`): the workspace's
/// list kept to `task_ids`, and whether that list was cut.
pub async fn read_project_files(
    client: Client,
    workspace: String,
    task_ids: Vec<String>,
) -> (Vec<moduo_tasks_ui::project_panel::ProjectFile>, bool) {
    let rows: Vec<Value> = client
        .from("attachments")
        .select("id,file_name,entity_id")
        .eq("workspace_id", &workspace)
        .eq("entity_type", "task")
        .eq("status", "ready")
        .is_null("deleted_at")
        .order("created_at", Order::Desc)
        .order("id", Order::Desc)
        .limit(FILES_LIMIT)
        .fetch()
        .await
        .unwrap_or_default();
    let ids: std::collections::HashSet<&str> = task_ids.iter().map(String::as_str).collect();
    let files = rows
        .iter()
        .filter_map(|r| {
            let task_id = s(r, "entity_id")?;
            ids.contains(task_id.as_str())
                .then(|| moduo_tasks_ui::project_panel::ProjectFile {
                    file_name: s(r, "file_name").unwrap_or_default(),
                    task_id,
                })
        })
        .collect();
    (files, rows.len() >= FILES_LIMIT)
}

/// Read a task's thread, its reactions, files and repeat cycles: the pane's four answers.
pub async fn read_all(client: Client, workspace: String, task_id: String) -> Vec<Reply> {
    let (data, reactions) = read_thread(client.clone(), workspace.clone(), task_id.clone()).await;
    let cycles = read_history(client.clone(), workspace.clone(), task_id.clone()).await;
    let files = read_attachments(client, workspace, task_id.clone()).await;
    vec![
        Reply::Feed {
            task_id: task_id.clone(),
            data,
        },
        Reply::Reactions {
            task_id: task_id.clone(),
            reactions,
        },
        Reply::History {
            task_id: task_id.clone(),
            cycles,
        },
        Reply::Attachments { task_id, files },
    ]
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
) -> Vec<moduo_tasks_core::repeat::history::TaskCycle> {
    use moduo_tasks_core::repeat::history::{CycleKind, TaskCycle};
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
