//! The Tasks op calls (NT-11, \`runtime.web.tasks.ts\`): typed calls for the server functions that
//! write tasks, statuses and the queue, and the few table writes the web client still makes (the
//! "bucket" alias, tags, tag links, relations, the Inbox seed). Each runs as the signed-in person.
//!
//! The traps it exists for: argument names are \`p_*\` and must match the web client's exactly (a
//! wrong one is a call the server can't match); below the minimum build \`moduo-supabase\` refuses
//! every write and its \`Error::ReadOnly\` comes back unchanged; and a failed "is this project live?"
//! or "does this task exist?" read is an error, never "no", so a move never lands in the Inbox and
//! a re-save never goes down the create path because a read failed (HV-15, 509-1).

use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::model::{
    Bucket, ProjectStatus, Tag, TagLink, Task, TaskQueueEntry, TaskRelation,
};
use moduo_contracts::task_rows::{
    bucket_row_to_model, iso_string, project_status_row_to_model, tag_link_row_to_model,
    tag_row_to_model, task_queue_row_to_model, task_relation_row_to_model, task_row_to_model,
    RowError,
};
use moduo_contracts::task_rows::{
    editable_task_fields, task_create_op_input, task_patch_to_op_fields, TaskFieldPatch,
};
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_supabase::{Client, Error};
use serde_json::{json, Map, Value};

use crate::reads::sort_queue_entries;

/// A status edit (\`project_statuses_op_update\`'s \`p_patch\`): only the set fields go.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct StatusPatch {
    pub name: Option<String>,
    pub hidden: Option<bool>,
    /// \`Some(None)\`: first in its category.
    pub after: Option<Option<String>>,
}

/// What deleting a status did: its tasks moved to \`moved_to\`.
#[derive(Clone, Debug, PartialEq)]
pub struct StatusDeleted {
    pub moved: i64,
    pub moved_to: Option<String>,
    pub moved_to_name: Option<String>,
}

/// One item of \`tasks_op_catch_up\` (\`TasksCatchUpItem\`).
#[derive(Clone, Debug, PartialEq)]
pub struct CatchUpItem {
    pub task_id: String,
    pub kind: String,
    pub status: Option<String>,
    pub scheduled_at: Option<String>,
    /// \`None\` leaves the key out, as the web's \`undefined\` does.
    pub recurrence: Option<Value>,
    pub clear_commit: bool,
}

/// A repeat's cycle (\`TaskCycle\`, \`taskCyclesFromJson\`).
#[derive(Clone, Debug, PartialEq)]
pub struct TaskCycle {
    /// \`done\` or \`skipped\`.
    pub kind: String,
    pub at: String,
    pub cycle: Option<String>,
    pub by: Option<String>,
    pub my_seconds: f64,
}

/// The op calls of one signed-in person; \`tz\` reads a task's due day as they entered it.
pub struct TaskOps<'a> {
    client: &'a Client,
    user_id: &'a str,
    tz: TimeZone,
}

fn now() -> String {
    iso_string(Timestamp::now())
}

fn said(message: &str) -> Error {
    Error::Refused {
        status: 200,
        code: None,
        message: message.into(),
        details: None,
        hint: None,
    }
}

/// An answer with no row where one was due: unreadable, never a refusal the server didn't make.
fn empty(what: &str) -> Error {
    Error::Decode(what.into())
}

fn unreadable(e: RowError) -> Error {
    Error::Decode(e.to_string())
}

fn list(data: Value) -> Vec<Value> {
    match data {
        Value::Array(rows) => rows,
        _ => vec![],
    }
}

/// The rows a mapper can read (\`mapKnownRows\`): the next sync brings any other.
fn known<T>(data: Value, map: impl Fn(&Value) -> Result<T, RowError>) -> Vec<T> {
    list(data).iter().filter_map(|r| map(r).ok()).collect()
}

/// The first row of a set-returning answer, or the answer itself.
fn first(data: Value) -> Option<Value> {
    match data {
        Value::Array(mut rows) if !rows.is_empty() => Some(rows.swap_remove(0)),
        Value::Array(_) | Value::Null => None,
        row => Some(row),
    }
}

fn str_of(v: &Value) -> Option<String> {
    v.as_str().map(String::from)
}

impl<'a> TaskOps<'a> {
    pub fn new(client: &'a Client, user_id: &'a str, tz: TimeZone) -> Self {
        TaskOps {
            client,
            user_id,
            tz,
        }
    }

    async fn rpc(&self, f: &str, args: Value) -> Result<Value, Error> {
        self.client.rpc::<Value>(f, args).await
    }

    /// A single-task op (\`taskOpRpc\`): its one row, as a task.
    async fn task_op(&self, f: &str, args: Value) -> Result<Task, Error> {
        let row = first(self.rpc(f, args).await?)
            .ok_or_else(|| empty("The operation returned nothing."))?;
        task_row_to_model(&row, &self.tz).map_err(unreadable)
    }

    /// A queue op (\`queueOpRpc\`): my queue, in order.
    async fn queue_op(&self, f: &str, args: Value) -> Result<Vec<TaskQueueEntry>, Error> {
        let data = self.rpc(f, args).await?;
        Ok(sort_queue_entries(known(data, task_queue_row_to_model)))
    }

    /// The first row of a read, or none (\`.maybeSingle()\`).
    async fn maybe_one(
        &self,
        table: &str,
        columns: &str,
        id: &str,
    ) -> Result<Option<Value>, Error> {
        let rows: Vec<Value> = self
            .client
            .from(table)
            .select(columns)
            .eq("id", id)
            .limit(1)
            .fetch()
            .await?;
        Ok(rows.into_iter().next())
    }

    async fn find_inbox(&self, workspace_id: &str) -> Result<Option<Value>, Error> {
        let rows: Vec<Value> = self
            .client
            .from("buckets")
            .select("*")
            .eq("workspace_id", workspace_id)
            .eq("is_system", "true")
            .eq("owner_id", self.user_id)
            .is_null("deleted_at")
            .limit(1)
            .fetch()
            .await?;
        Ok(rows.into_iter().next())
    }

    /// My Inbox in a workspace, made when missing (\`ensureWebInbox\`, idempotent).
    pub async fn seed_inbox(&self, workspace_id: &str) -> Result<Bucket, Error> {
        if let Some(row) = self.find_inbox(workspace_id).await? {
            return bucket_row_to_model(&row).map_err(unreadable);
        }
        let at = now();
        let inserted = self
            .client
            .from("buckets")
            .insert_returning::<Value>(json!({
                "workspace_id": workspace_id,
                "owner_id": self.user_id,
                "name": "Inbox",
                "is_system": true,
                "position": "a0",
                "created_at": at,
                "updated_at": at,
            }))
            .await;
        let row = match inserted {
            Ok(rows) => rows
                .into_iter()
                .next()
                .ok_or_else(|| empty("The Inbox wasn't made."))?,
            // Lost a create race (a unique partial index): read the winner.
            Err(e) => match self.find_inbox(workspace_id).await {
                Ok(Some(row)) => row,
                _ => return Err(e),
            },
        };
        bucket_row_to_model(&row).map_err(unreadable)
    }

    /// The project a task may live in (\`liveBucketOrInbox\`): an empty, unknown, deleted or other
    /// workspace's project is the Inbox. A failed read is an error, never the Inbox.
    async fn live_bucket_or_inbox(
        &self,
        workspace_id: &str,
        bucket_id: &str,
    ) -> Result<String, Error> {
        if !bucket_id.is_empty() {
            if let Some(b) = self
                .maybe_one("buckets", "workspace_id,deleted_at", bucket_id)
                .await?
            {
                if b["workspace_id"] == workspace_id && b["deleted_at"].is_null() {
                    return Ok(bucket_id.to_string());
                }
            }
        }
        Ok(self.seed_inbox(workspace_id).await?.id)
    }

    /// Create a task under its own id (\`tasks_op_create\`, idempotent on a resent id); no id: a new one.
    pub async fn create_task(&self, task: &Task) -> Result<Task, Error> {
        let at = now();
        let mut created = task.to_owned_row();
        if created.id.trim().is_empty() {
            created.id = uuid::Uuid::new_v4().to_string();
        }
        if created.created_at.is_empty() {
            created.created_at = at.clone();
        }
        created.updated_at = at;
        let args = json!({
            "p_workspace_id": task.workspace_id,
            "p_task": task_create_op_input(&created, &self.tz),
        });
        let row = first(self.rpc("tasks_op_create", args).await?)
            .ok_or_else(|| empty("The operation returned nothing."))?;
        task_row_to_model(&row, &self.tz).map_err(unreadable)
    }

    /// Save a whole task (\`upsertTask\`): one that exists gets its editable fields only, never its
    /// creator or assignee; a failed existence read is an error, never a create.
    pub async fn upsert_task(&self, task: &Task) -> Result<Task, Error> {
        let bucket_id = self
            .live_bucket_or_inbox(&task.workspace_id, &task.bucket_id)
            .await?;
        if !task.id.trim().is_empty() && self.maybe_one("tasks", "id", &task.id).await?.is_some() {
            let patch = TaskFieldPatch {
                bucket_id: Some(bucket_id),
                ..editable_task_fields(task)
            };
            // The project is resolved already: the edit op doesn't look it up again.
            let saved = self
                .op_update_resolved(&task.workspace_id, &task.id, &patch)
                .await?;
            return saved
                .into_iter()
                .next()
                .ok_or_else(|| empty("The task edit returned nothing."));
        }
        let mut created = task.to_owned_row();
        created.bucket_id = bucket_id;
        self.create_task(&created).await
    }

    /// Edit a task (\`updateTask\`): only the patched fields go; the task's row.
    pub async fn update_task(
        &self,
        workspace_id: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Task, Error> {
        let rows = self.op_update_task(workspace_id, task_id, patch).await?;
        rows.into_iter()
            .next()
            .ok_or_else(|| empty("The task edit returned nothing."))
    }

    /// The edit op (\`tasks_op_update\`): the task, then any subtasks it carried along.
    pub async fn op_update_task(
        &self,
        workspace_id: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Vec<Task>, Error> {
        let mut fields = patch.clone();
        if let Some(bucket_id) = &patch.bucket_id {
            fields.bucket_id = Some(self.live_bucket_or_inbox(workspace_id, bucket_id).await?);
        }
        self.op_update_resolved(workspace_id, task_id, &fields)
            .await
    }

    /// `tasks_op_update` with the project already resolved (`live_bucket_or_inbox`).
    async fn op_update_resolved(
        &self,
        workspace_id: &str,
        task_id: &str,
        fields: &TaskFieldPatch,
    ) -> Result<Vec<Task>, Error> {
        let args = json!({
            "p_workspace_id": workspace_id,
            "p_task_id": task_id,
            "p_patch": task_patch_to_op_fields(fields, &self.tz),
        });
        let data = self.rpc("tasks_op_update", args).await?;
        let rows = known(data, |r| task_row_to_model(r, &self.tz));
        if rows.is_empty() {
            return Err(empty("The task edit returned nothing."));
        }
        Ok(rows)
    }

    /// Soft-delete through the edit op: its live subtasks move to the top level.
    pub async fn delete_task(&self, workspace_id: &str, task_id: &str) -> Result<Task, Error> {
        self.task_op(
            "tasks_op_update",
            json!({
                "p_workspace_id": workspace_id,
                "p_task_id": task_id,
                "p_patch": { "deleted_at": now() },
            }),
        )
        .await
    }

    /// The pre-TV-D10 project save (\`upsertBucket\`): an update of the editable columns for one that
    /// exists, else an insert that carries its owner and workspace.
    pub async fn upsert_bucket(&self, bucket: &Bucket) -> Result<Bucket, Error> {
        let id = match bucket.id.trim() {
            "" => uuid::Uuid::new_v4().to_string(),
            id => id.to_string(),
        };
        let at = now();
        // The web reads this without its error: a failed read is "new", and the insert says no.
        let prev = self.maybe_one("buckets", "id", &id).await.ok().flatten();
        let editable = json!({
            "name": bucket.name,
            "group_label": bucket.group,
            "position": bucket.position,
            "updated_at": at,
            "deleted_at": bucket.deleted_at,
        });
        let rows: Vec<Value> = if prev.is_some() {
            self.client
                .from("buckets")
                .eq("id", &id)
                .update_returning(editable)
                .await?
        } else {
            let mut row = editable;
            let owner = if bucket.owner_id.is_empty() {
                self.user_id
            } else {
                &bucket.owner_id
            };
            let created = if bucket.created_at.is_empty() {
                at
            } else {
                bucket.created_at.clone()
            };
            if let Some(o) = row.as_object_mut() {
                o.insert("id".into(), json!(id));
                o.insert("workspace_id".into(), json!(bucket.workspace_id));
                o.insert("owner_id".into(), json!(owner));
                o.insert("is_system".into(), json!(false));
                o.insert("created_at".into(), json!(created));
            }
            self.client.from("buckets").insert_returning(row).await?
        };
        let row = rows.into_iter().next().ok_or(Error::NotFound)?;
        bucket_row_to_model(&row).map_err(unreadable)
    }

    /// Save a tag (\`upsertTag\`): as \`upsert_bucket\`, its owner and workspace fixed once saved.
    pub async fn upsert_tag(&self, tag: &Tag) -> Result<Tag, Error> {
        let id = match tag.id.trim() {
            "" => uuid::Uuid::new_v4().to_string(),
            id => id.to_string(),
        };
        let at = now();
        let prev = self.maybe_one("tags", "id", &id).await.ok().flatten();
        let editable = json!({
            "name": tag.name,
            "color": tag.color,
            "updated_at": at,
            "deleted_at": tag.deleted_at,
        });
        let rows: Vec<Value> = if prev.is_some() {
            self.client
                .from("tags")
                .eq("id", &id)
                .update_returning(editable)
                .await?
        } else {
            let mut row = editable;
            let owner = if tag.owner_id.is_empty() {
                self.user_id
            } else {
                &tag.owner_id
            };
            let created = if tag.created_at.is_empty() {
                at
            } else {
                tag.created_at.clone()
            };
            if let Some(o) = row.as_object_mut() {
                o.insert("id".into(), json!(id));
                o.insert("workspace_id".into(), json!(tag.workspace_id));
                o.insert("owner_id".into(), json!(owner));
                o.insert("created_at".into(), json!(created));
            }
            self.client.from("tags").insert_returning(row).await?
        };
        let row = rows.into_iter().next().ok_or(Error::NotFound)?;
        tag_row_to_model(&row).map_err(unreadable)
    }

    /// Delete a tag softly; the server takes it off everything it was on.
    pub async fn delete_tag(&self, tag_id: &str) -> Result<(), Error> {
        let at = now();
        let rows: Vec<Value> = self
            .client
            .from("tags")
            .select("id")
            .eq("id", tag_id)
            .update_returning(json!({ "deleted_at": at, "updated_at": at }))
            .await?;
        // An update the server's rules filter out matches no row and no error.
        if rows.is_empty() {
            return Err(said("You can't delete this tag."));
        }
        // Already gone on a server with that rule; kept for one without it.
        let _ = self
            .client
            .from("tag_links")
            .eq("tag_id", tag_id)
            .delete()
            .await;
        Ok(())
    }

    /// Put a tag on an entity; idempotent (an existing link answers itself).
    pub async fn attach_tag(
        &self,
        workspace_id: &str,
        tag_id: &str,
        entity_type: &str,
        entity_id: &str,
    ) -> Result<TagLink, Error> {
        let existing: Vec<Value> = self
            .client
            .from("tag_links")
            .select("*")
            .eq("workspace_id", workspace_id)
            .eq("tag_id", tag_id)
            .eq("entity_type", entity_type)
            .eq("entity_id", entity_id)
            .limit(1)
            .fetch()
            .await
            .unwrap_or_default();
        if let Some(row) = existing.first() {
            return tag_link_row_to_model(row).map_err(unreadable);
        }
        let rows: Vec<Value> = self
            .client
            .from("tag_links")
            .insert_returning(json!({
                "workspace_id": workspace_id,
                "tag_id": tag_id,
                "entity_type": entity_type,
                "entity_id": entity_id,
            }))
            .await?;
        let row = rows.into_iter().next().ok_or(Error::NotFound)?;
        tag_link_row_to_model(&row).map_err(unreadable)
    }

    pub async fn detach_tag(
        &self,
        workspace_id: &str,
        tag_id: &str,
        entity_type: &str,
        entity_id: &str,
    ) -> Result<(), Error> {
        self.client
            .from("tag_links")
            .eq("workspace_id", workspace_id)
            .eq("tag_id", tag_id)
            .eq("entity_type", entity_type)
            .eq("entity_id", entity_id)
            .delete()
            .await
    }

    /// A blocked-by edge (blocker → blocked); idempotent like \`attach_tag\`.
    pub async fn create_task_relation(
        &self,
        workspace_id: &str,
        blocker_task_id: &str,
        blocked_task_id: &str,
    ) -> Result<TaskRelation, Error> {
        let existing: Vec<Value> = self
            .client
            .from("task_relations")
            .select("*")
            .eq("workspace_id", workspace_id)
            .eq("blocker_task_id", blocker_task_id)
            .eq("blocked_task_id", blocked_task_id)
            .limit(1)
            .fetch()
            .await
            .unwrap_or_default();
        if let Some(row) = existing.first() {
            return task_relation_row_to_model(row).map_err(unreadable);
        }
        let rows: Vec<Value> = self
            .client
            .from("task_relations")
            .insert_returning(json!({
                "workspace_id": workspace_id,
                "blocker_task_id": blocker_task_id,
                "blocked_task_id": blocked_task_id,
            }))
            .await?;
        let row = rows.into_iter().next().ok_or(Error::NotFound)?;
        task_relation_row_to_model(&row).map_err(unreadable)
    }

    pub async fn delete_task_relation(
        &self,
        workspace_id: &str,
        relation_id: &str,
    ) -> Result<(), Error> {
        self.client
            .from("task_relations")
            .eq("workspace_id", workspace_id)
            .eq("id", relation_id)
            .delete()
            .await
    }

    /// Add a status at the end of its category (\`project_id\` None: the workspace default set).
    pub async fn create_status(
        &self,
        workspace_id: &str,
        project_id: Option<&str>,
        category: TaskStatusCategory,
        name: &str,
    ) -> Result<Vec<ProjectStatus>, Error> {
        let data = self
            .rpc(
                "project_statuses_op_create",
                json!({
                    "p_workspace_id": workspace_id,
                    "p_project_id": project_id,
                    "p_category": category.as_str(),
                    "p_name": name,
                }),
            )
            .await?;
        Ok(known(data, project_status_row_to_model))
    }

    /// Rename, hide or show, or reorder a status; the whole set, in order.
    pub async fn update_status(
        &self,
        workspace_id: &str,
        status_id: &str,
        patch: &StatusPatch,
    ) -> Result<Vec<ProjectStatus>, Error> {
        let mut p = Map::new();
        if let Some(name) = &patch.name {
            p.insert("name".into(), json!(name));
        }
        if let Some(hidden) = patch.hidden {
            p.insert("hidden".into(), json!(hidden));
        }
        if let Some(after) = &patch.after {
            p.insert("after".into(), json!(after));
        }
        let data = self
            .rpc(
                "project_statuses_op_update",
                json!({ "p_workspace_id": workspace_id, "p_status_id": status_id, "p_patch": p }),
            )
            .await?;
        Ok(known(data, project_status_row_to_model))
    }

    /// Delete a status: its tasks move to the first other status of its category.
    pub async fn delete_status(
        &self,
        workspace_id: &str,
        status_id: &str,
    ) -> Result<StatusDeleted, Error> {
        let data = self
            .rpc(
                "project_statuses_op_delete",
                json!({ "p_workspace_id": workspace_id, "p_status_id": status_id }),
            )
            .await?;
        Ok(StatusDeleted {
            moved: data["moved"].as_i64().unwrap_or(0),
            moved_to: str_of(&data["moved_to"]),
            moved_to_name: str_of(&data["moved_to_name"]),
        })
    }

    /// Line a task up in my queue: \`at\` is \`end\` (the default) or \`top\`.
    pub async fn queue_add(
        &self,
        workspace_id: &str,
        task_id: &str,
        at: Option<&str>,
    ) -> Result<Vec<TaskQueueEntry>, Error> {
        self.queue_op(
            "tasks_op_queue_add",
            json!({ "p_workspace_id": workspace_id, "p_task_id": task_id, "p_at": at.unwrap_or("end") }),
        )
        .await
    }

    pub async fn queue_remove(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> Result<Vec<TaskQueueEntry>, Error> {
        self.queue_op(
            "tasks_op_queue_remove",
            json!({ "p_workspace_id": workspace_id, "p_task_id": task_id }),
        )
        .await
    }

    /// Place a task right after \`after_task_id\`, or first when None.
    pub async fn queue_reorder(
        &self,
        workspace_id: &str,
        task_id: &str,
        after_task_id: Option<&str>,
    ) -> Result<Vec<TaskQueueEntry>, Error> {
        self.queue_op(
            "tasks_op_queue_reorder",
            json!({ "p_workspace_id": workspace_id, "p_task_id": task_id, "p_after_task_id": after_task_id }),
        )
        .await
    }

    pub async fn queue_move_to_end(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> Result<Vec<TaskQueueEntry>, Error> {
        self.queue_op(
            "tasks_op_queue_move_to_end",
            json!({ "p_workspace_id": workspace_id, "p_task_id": task_id }),
        )
        .await
    }

    /// Set a status: a legacy status, a category word, a status id or name.
    pub async fn set_status(
        &self,
        workspace_id: &str,
        task_id: &str,
        status: &str,
        recurrence: Option<&Value>,
        position: Option<&str>,
    ) -> Result<Task, Error> {
        self.task_op(
            "tasks_op_set_status",
            json!({
                "p_workspace_id": workspace_id,
                "p_task_id": task_id,
                "p_status": status,
                "p_recurrence": recurrence,
                "p_position": position,
            }),
        )
        .await
    }

    /// Assign, or with None unassign.
    pub async fn assign(
        &self,
        workspace_id: &str,
        task_id: &str,
        assignee_id: Option<&str>,
    ) -> Result<Task, Error> {
        self.task_op(
            "tasks_op_assign",
            json!({ "p_workspace_id": workspace_id, "p_task_id": task_id, "p_assignee_id": assignee_id }),
        )
        .await
    }

    /// Take an unclaimed task of a team you're in.
    pub async fn claim(&self, workspace_id: &str, task_id: &str) -> Result<Task, Error> {
        self.task_op(
            "tasks_op_claim",
            json!({ "p_workspace_id": workspace_id, "p_task_id": task_id }),
        )
        .await
    }

    pub async fn reschedule(
        &self,
        workspace_id: &str,
        task_id: &str,
        scheduled_at: &str,
        days: Option<i64>,
    ) -> Result<Task, Error> {
        self.task_op(
            "tasks_op_reschedule",
            json!({
                "p_workspace_id": workspace_id,
                "p_task_id": task_id,
                "p_scheduled_at": scheduled_at,
                "p_days": days,
            }),
        )
        .await
    }

    /// An op that answers rows of one table (sessions: the task's; reminders: mine).
    async fn rows_op(&self, f: &str, args: Value) -> Result<Vec<Value>, Error> {
        Ok(match self.rpc(f, args).await? {
            Value::Array(rows) => rows,
            Value::Null => Vec::new(),
            row => vec![row],
        })
    }

    /// Schedule a work session; the task's sessions in time order.
    pub async fn session_add(
        &self,
        workspace_id: &str,
        task_id: &str,
        starts_at: &str,
        ends_at: &str,
    ) -> Result<Vec<Value>, Error> {
        self.rows_op(
            "tasks_op_session_add",
            json!({
                "p_workspace_id": workspace_id,
                "p_task_id": task_id,
                "p_session": { "starts_at": starts_at, "ends_at": ends_at },
            }),
        )
        .await
    }

    /// Move or resize a session (only what changes is sent); its person stays.
    pub async fn session_update(
        &self,
        workspace_id: &str,
        session_id: &str,
        starts_at: Option<&str>,
        ends_at: Option<&str>,
    ) -> Result<Vec<Value>, Error> {
        let mut patch = serde_json::Map::new();
        if let Some(s) = starts_at {
            patch.insert("starts_at".into(), json!(s));
        }
        if let Some(e) = ends_at {
            patch.insert("ends_at".into(), json!(e));
        }
        self.rows_op(
            "tasks_op_session_update",
            json!({ "p_workspace_id": workspace_id, "p_session_id": session_id, "p_patch": patch }),
        )
        .await
    }

    pub async fn session_remove(
        &self,
        workspace_id: &str,
        session_id: &str,
    ) -> Result<Vec<Value>, Error> {
        self.rows_op(
            "tasks_op_session_remove",
            json!({ "p_workspace_id": workspace_id, "p_session_id": session_id }),
        )
        .await
    }

    /// One of my reminders: at a time, or a day or an hour before due.
    pub async fn reminder_add(
        &self,
        workspace_id: &str,
        task_id: &str,
        kind: moduo_contracts::vocab::TaskReminderKind,
        at: Option<&str>,
    ) -> Result<Vec<Value>, Error> {
        self.rows_op(
            "tasks_op_reminder_add",
            json!({
                "p_workspace_id": workspace_id,
                "p_task_id": task_id,
                "p_kind": kind.as_str(),
                "p_at": at,
            }),
        )
        .await
    }

    pub async fn reminder_remove(
        &self,
        workspace_id: &str,
        reminder_id: &str,
    ) -> Result<Vec<Value>, Error> {
        self.rows_op(
            "tasks_op_reminder_remove",
            json!({ "p_workspace_id": workspace_id, "p_reminder_id": reminder_id }),
        )
        .await
    }

    /// Bring back reminders Backlog or Won't do paused, once the task is open again (TV-D12).
    pub async fn reminders_restore(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> Result<Vec<Value>, Error> {
        self.rows_op(
            "tasks_op_reminders_restore",
            json!({ "p_workspace_id": workspace_id, "p_task_id": task_id }),
        )
        .await
    }

    pub async fn unschedule(&self, workspace_id: &str, task_id: &str) -> Result<Task, Error> {
        self.task_op(
            "tasks_op_unschedule",
            json!({ "p_workspace_id": workspace_id, "p_task_id": task_id }),
        )
        .await
    }

    pub async fn skip_occurrence(
        &self,
        workspace_id: &str,
        task_id: &str,
        scheduled_at: &str,
        recurrence: &Value,
        release_commit: bool,
    ) -> Result<Task, Error> {
        self.task_op(
            "tasks_op_skip_occurrence",
            json!({
                "p_workspace_id": workspace_id,
                "p_task_id": task_id,
                "p_scheduled_at": scheduled_at,
                "p_recurrence": recurrence,
                "p_release_commit": release_commit,
            }),
        )
        .await
    }

    /// "Move just this one": this cycle's due day or its session's start (one of the two).
    pub async fn move_occurrence(
        &self,
        workspace_id: &str,
        task_id: &str,
        due_on: Option<&str>,
        starts_at: Option<&str>,
    ) -> Result<Task, Error> {
        self.task_op(
            "tasks_op_move_occurrence",
            json!({
                "p_workspace_id": workspace_id,
                "p_task_id": task_id,
                "p_due_on": due_on,
                "p_starts_at": starts_at,
            }),
        )
        .await
    }

    /// A repeat's cycles, newest first, with my own tracked time.
    pub async fn history(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> Result<Vec<TaskCycle>, Error> {
        let data = self
            .rpc(
                "tasks_op_history",
                json!({ "p_workspace_id": workspace_id, "p_task_id": task_id }),
            )
            .await?;
        let mut out: Vec<TaskCycle> = list(data)
            .iter()
            .filter_map(|e| {
                let kind = e["kind"]
                    .as_str()
                    .filter(|k| *k == "done" || *k == "skipped")?;
                Some(TaskCycle {
                    kind: kind.into(),
                    at: str_of(&e["at"])?,
                    cycle: str_of(&e["cycle"]),
                    by: str_of(&e["by"]),
                    my_seconds: e["my_seconds"].as_f64().filter(|s| *s > 0.0).unwrap_or(0.0),
                })
            })
            .collect();
        out.sort_by(|a, b| b.at.cmp(&a.at));
        Ok(out)
    }

    /// Roll this workspace's repeats over now: what changed, plus the tasks named in \`items\`.
    pub async fn catch_up(
        &self,
        workspace_id: &str,
        items: &[CatchUpItem],
    ) -> Result<Vec<Task>, Error> {
        let items: Vec<Value> = items
            .iter()
            .map(|i| {
                let mut o = json!({
                    "task_id": i.task_id,
                    "kind": i.kind,
                    "status": i.status,
                    "scheduled_at": i.scheduled_at,
                    "clear_commit": i.clear_commit,
                });
                if let (Some(r), Some(m)) = (&i.recurrence, o.as_object_mut()) {
                    m.insert("recurrence".into(), r.clone());
                }
                o
            })
            .collect();
        let data = self
            .rpc(
                "tasks_op_catch_up",
                json!({ "p_workspace_id": workspace_id, "p_items": items }),
            )
            .await?;
        Ok(known(data, |r| task_row_to_model(r, &self.tz)))
    }
}
