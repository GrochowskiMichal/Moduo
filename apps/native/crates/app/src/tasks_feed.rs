//! A task's thread for the pane (NT-26): its trail from `module_activity` and its comments, read as
//! the signed-in person; the comment ops (`comments_op_add`, `_edit`, `_delete`). Comments don't sit
//! in the Tasks store: the pane reads the thread when it opens a task and again whenever the store's
//! comment count for it changes.

use moduo_supabase::{Client, Order};
use moduo_tasks_core::activity::ActorType;
use moduo_tasks_core::feed::{ActivityEntry, Comment};
use moduo_tasks_ui::feed::FeedData;
use moduo_ui::gpui::App;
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
) -> (FeedData, Vec<moduo_tasks_ui::feed::Reaction>) {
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
) -> Vec<moduo_tasks_ui::feed::Reaction> {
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
            Some(moduo_tasks_ui::feed::Reaction {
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
) -> Vec<moduo_tasks_ui::detail_attachments::Attachment> {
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
            Some(moduo_tasks_ui::detail_attachments::Attachment {
                id: s(r, "id")?,
                file_name: s(r, "file_name").unwrap_or_default(),
                mime: s(r, "mime").unwrap_or_default(),
                size_bytes: r.get("size_bytes").and_then(Value::as_i64).unwrap_or(0),
                preview: s(r, "preview_path").is_some(),
            })
        })
        .collect()
}

/// Read a task's thread and hand it to the pane.
pub fn load_feed(
    frame: &moduo_ui::gpui::WeakEntity<crate::tasks_frame::TasksFrame>,
    task_id: String,
    cx: &mut App,
) {
    let Some(f) = frame.upgrade() else { return };
    let Some(conn) = cx
        .try_global::<crate::tasks_frame::TasksConnection>()
        .cloned()
    else {
        return;
    };
    let ws = f.read(cx).workspace().to_string();
    let detail = f.read(cx).detail().clone();
    let id = task_id.clone();
    let history = crate::runtime::spawn_io(
        cx,
        read_history(conn.client.clone(), ws.clone(), task_id.clone()),
    );
    let files = crate::runtime::spawn_io(
        cx,
        read_attachments(conn.client.clone(), ws.clone(), task_id.clone()),
    );
    let task = crate::runtime::spawn_io(cx, read_thread(conn.client, ws, task_id));
    cx.spawn(async move |cx| {
        let (data, reactions) = task.await;
        let cycles = history.await;
        let files = files.await;
        cx.update(|cx| {
            detail.update(cx, |d, cx| {
                d.set_feed(&id, data, cx);
                d.set_reactions(&id, reactions, cx);
                d.set_history(&id, cycles, cx);
                d.set_attachments(&id, files, cx);
            })
        });
    })
    .detach();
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
