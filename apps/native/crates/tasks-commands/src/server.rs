//! The op calls the commands make beyond the store's own (`runtime.tasks` in the web app): edits,
//! deletes, the assign and schedule ops and blocked-by edges (a drop's status op is the store's
//! server's own, `Store::server`). A trait, so the
//! tests answer it with a stateful fake; the signed-in app answers it with `ClientServer`, which
//! goes through NT-11's `TaskOps` (the one place the `p_*` argument names live).
//!
//! The trap it exists for: every answer is the server's row (snake_case), so it lands in the store
//! as any server row does, and every failure is a lost network or a refusal: the first is Offline,
//! the second says why.

use std::future::Future;

use jiff::tz::TimeZone;
use moduo_contracts::task_rows::TaskFieldPatch;
use moduo_supabase::Client;
use moduo_tasks_store::ops::TaskOps;
use moduo_tasks_store::store::ServerError;
use moduo_tasks_store::time::{TaskTimeResult, TimeOps, TrackTimeInput};
use serde_json::Value;

use crate::rows::{relation_to_row, task_to_row};
use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_core::trash::TrashKind;
use moduo_tasks_store::templates::{
    ApplyTaskTemplate, ProjectCopy, Template, TemplateApplied, TemplateOps, TemplatePatch,
    TemplateWithBody,
};

const TRASH_HERE: &str = "Recently deleted can't be changed here.";
/// The deleted (projects, tasks) rows.
pub type TrashRows = (Vec<Value>, Vec<Value>);
const TEMPLATES_HERE: &str = "Templates can't be saved here.";
const IMPORTS_HERE: &str = "Imports can't be saved here.";
use crate::import_cmds::{read_imports, ImportOp, ImportRows};

/// The commands' op calls. Each answers the server's row(s).
pub trait CommandServer {
    /// A field-level edit; the task's row.
    fn update_task(
        &self,
        workspace_id: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    /// The edit op that carries a parent's subtasks into another project (TV-D8): every row it
    /// changed, the task first.
    fn op_update_task(
        &self,
        workspace_id: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>>;
    /// Soft delete; its live subtasks move to the top level in the same op.
    fn delete_task(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    fn assign(
        &self,
        workspace_id: &str,
        task_id: &str,
        assignee_id: Option<&str>,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    fn reschedule(
        &self,
        workspace_id: &str,
        task_id: &str,
        scheduled_at: &str,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    fn unschedule(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    /// A blocker → blocked edge; the relation's row.
    fn create_relation(
        &self,
        workspace_id: &str,
        blocker_task_id: &str,
        blocked_task_id: &str,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    fn delete_relation(
        &self,
        workspace_id: &str,
        relation_id: &str,
    ) -> impl Future<Output = Result<(), ServerError>>;
    /// The detail pane's ops (NT-52): waiting marks and one occurrence's move.
    fn detail_op(
        &self,
        ws: &str,
        op: crate::DetailOp,
    ) -> impl Future<Output = Result<Value, ServerError>> {
        let _ = (ws, op);
        async { Err(ServerError::Refused("This can't be saved here.".into())) }
    }
    /// Work sessions and reminders (NT-23): each answers that table's rows for the task.
    fn session_add(
        &self,
        workspace_id: &str,
        task_id: &str,
        starts_at: &str,
        ends_at: &str,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, task_id, starts_at, ends_at);
        async { Err(ServerError::Refused("This can't be saved here.".into())) }
    }
    fn session_update(
        &self,
        workspace_id: &str,
        session_id: &str,
        starts_at: &str,
        ends_at: &str,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, session_id, starts_at, ends_at);
        async { Err(ServerError::Refused("This can't be saved here.".into())) }
    }
    fn session_remove(
        &self,
        workspace_id: &str,
        session_id: &str,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, session_id);
        async { Err(ServerError::Refused("This can't be saved here.".into())) }
    }
    fn reminder_add(
        &self,
        workspace_id: &str,
        task_id: &str,
        kind: moduo_contracts::vocab::TaskReminderKind,
        at: Option<&str>,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, task_id, kind, at);
        async { Err(ServerError::Refused("This can't be saved here.".into())) }
    }
    fn reminder_remove(
        &self,
        workspace_id: &str,
        reminder_id: &str,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, reminder_id);
        async { Err(ServerError::Refused("This can't be saved here.".into())) }
    }
    fn reminders_restore(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, task_id);
        async { Err(ServerError::Refused("This can't be saved here.".into())) }
    }
    /// One time write (TV-D3, `tasks_op_track_time`): the server's answer and totals.
    fn track_time(
        &self,
        input: &TrackTimeInput,
    ) -> impl Future<Output = Result<TaskTimeResult, ServerError>> {
        let _ = input;
        async { Err(ServerError::Refused("Time can't be saved here.".into())) }
    }
    /// A project's fields (NT-34, `projects_op_update`): the project's row.
    fn update_project(
        &self,
        workspace_id: &str,
        project_id: &str,
        patch: &serde_json::Map<String, Value>,
    ) -> impl Future<Output = Result<Value, ServerError>> {
        let _ = (workspace_id, project_id, patch);
        async { Err(ServerError::Refused("Projects can't be saved here.".into())) }
    }
    /// A new project (`projects_op_create`): its row.
    fn create_project(
        &self,
        workspace_id: &str,
        fields: &serde_json::Map<String, Value>,
    ) -> impl Future<Output = Result<Value, ServerError>> {
        let _ = (workspace_id, fields);
        async { Err(ServerError::Refused("Projects can't be saved here.".into())) }
    }
    /// Into an area (None: none) and to a place (`projects_op_move`): the project's row.
    fn move_project(
        &self,
        workspace_id: &str,
        project_id: &str,
        area_id: Option<&str>,
        position: Option<&str>,
    ) -> impl Future<Output = Result<Value, ServerError>> {
        let _ = (workspace_id, project_id, area_id, position);
        async { Err(ServerError::Refused("Projects can't be saved here.".into())) }
    }
    /// Delete a project (`projects_op_delete`): its open work goes to Inboxes.
    fn delete_project(
        &self,
        workspace_id: &str,
        project_id: &str,
    ) -> impl Future<Output = Result<(), ServerError>> {
        let _ = (workspace_id, project_id);
        async {
            Err(ServerError::Refused(
                "Projects can't be deleted here.".into(),
            ))
        }
    }
    /// Recently deleted (`listTrash`): the deleted projects' and tasks' rows of the last 30 days.
    fn list_trash(&self, ws: &str) -> impl Future<Output = Result<TrashRows, ServerError>> {
        let _ = ws;
        async { Err(ServerError::Refused(TRASH_HERE.into())) }
    }
    /// Restore (`tasks_op_trash_restore`) or delete forever (`tasks_op_trash_purge`).
    fn trash_op(
        &self,
        ws: &str,
        kind: TrashKind,
        id: &str,
        purge: bool,
    ) -> impl Future<Output = Result<(), ServerError>> {
        let _ = (ws, kind, id, purge);
        async { Err(ServerError::Refused(TRASH_HERE.into())) }
    }
    /// Bring a project back from Recently deleted (`tasks_op_trash_restore`).
    fn restore_project(
        &self,
        workspace_id: &str,
        project_id: &str,
    ) -> impl Future<Output = Result<(), ServerError>> {
        let _ = (workspace_id, project_id);
        async {
            Err(ServerError::Refused(
                "Projects can't be restored here.".into(),
            ))
        }
    }
    /// A new area at the end (`areas_op_create`): every area's row.
    fn create_area(
        &self,
        workspace_id: &str,
        name: &str,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, name);
        async { Err(ServerError::Refused("Areas can't be saved here.".into())) }
    }
    /// Rename or delete an area (`areas_op_update`): every area's row.
    fn update_area(
        &self,
        workspace_id: &str,
        area_id: &str,
        name: Option<&str>,
        deleted: bool,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, area_id, name, deleted);
        async { Err(ServerError::Refused("Areas can't be saved here.".into())) }
    }
    /// A new section at the end of a project (`sections_op_create`): the project's sections.
    fn create_section(
        &self,
        workspace_id: &str,
        project_id: &str,
        name: &str,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, project_id, name);
        async { Err(ServerError::Refused("Sections can't be saved here.".into())) }
    }
    /// A section's dates (`sections_op_update`); None clears a day.
    fn set_section_dates(
        &self,
        workspace_id: &str,
        section_id: &str,
        starts_on: Option<&str>,
        ends_on: Option<&str>,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, section_id, starts_on, ends_on);
        async { Err(ServerError::Refused("Sections can't be saved here.".into())) }
    }
    /// Rename or delete a section (`sections_op_update`): its project's sections.
    fn update_section(
        &self,
        workspace_id: &str,
        section_id: &str,
        name: Option<&str>,
        deleted: bool,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, section_id, name, deleted);
        async { Err(ServerError::Refused("Sections can't be saved here.".into())) }
    }
    /// A status op (`project_statuses_op_*`); the answer's rows come back with the next sync.
    fn status_op(
        &self,
        workspace_id: &str,
        op: StatusEdit,
    ) -> impl Future<Output = Result<Option<String>, ServerError>> {
        let _ = (workspace_id, op);
        async { Err(ServerError::Refused("Statuses can't be saved here.".into())) }
    }
    /// A queue op (NT-40, `tasks_op_queue_*`): my whole queue as it is now (the slice it replaces).
    fn queue_op(
        &self,
        workspace_id: &str,
        op: QueueEdit,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        let _ = (workspace_id, op);
        async {
            Err(ServerError::Refused(
                "The queue can't be saved here.".into(),
            ))
        }
    }
    /// A new workspace tag by name (TV-T1); the tag's row.
    fn create_tag(
        &self,
        workspace_id: &str,
        name: &str,
    ) -> impl Future<Output = Result<Value, ServerError>> {
        let _ = (workspace_id, name);
        async { Err(ServerError::Refused("Tags can't be saved here.".into())) }
    }
    /// Put a tag on a task (idempotent); the link's row.
    fn attach_tag(
        &self,
        workspace_id: &str,
        tag_id: &str,
        task_id: &str,
    ) -> impl Future<Output = Result<Value, ServerError>> {
        let _ = (workspace_id, tag_id, task_id);
        async { Err(ServerError::Refused("Tags can't be saved here.".into())) }
    }
    fn detach_tag(
        &self,
        workspace_id: &str,
        tag_id: &str,
        task_id: &str,
    ) -> impl Future<Output = Result<(), ServerError>> {
        let _ = (workspace_id, tag_id, task_id);
        async { Err(ServerError::Refused("Tags can't be saved here.".into())) }
    }
    /// "Save as template" on a task (NT-48, `task_templates_op_save`).
    fn save_task_template(
        &self,
        workspace_id: &str,
        task_id: &str,
        name: Option<&str>,
    ) -> impl Future<Output = Result<Template, ServerError>> {
        let _ = (workspace_id, task_id, name);
        async { Err(ServerError::Refused(TEMPLATES_HERE.into())) }
    }
    /// "Save as template" on a project (`project_templates_op_save`).
    fn save_project_template(
        &self,
        workspace_id: &str,
        project_id: &str,
        name: Option<&str>,
    ) -> impl Future<Output = Result<Template, ServerError>> {
        let _ = (workspace_id, project_id, name);
        async { Err(ServerError::Refused(TEMPLATES_HERE.into())) }
    }
    /// Rename, share, edit, delete or restore a template (`templates_op_update`).
    fn update_template(
        &self,
        workspace_id: &str,
        kind: TemplateKind,
        template_id: &str,
        patch: &TemplatePatch,
    ) -> impl Future<Output = Result<TemplateWithBody, ServerError>> {
        let _ = (workspace_id, kind, template_id, patch);
        async { Err(ServerError::Refused(TEMPLATES_HERE.into())) }
    }
    /// A task from a template (`task_templates_op_apply`): every row it made.
    fn apply_task_template(
        &self,
        workspace_id: &str,
        template_id: &str,
        input: &ApplyTaskTemplate,
    ) -> impl Future<Output = Result<TemplateApplied, ServerError>> {
        let _ = (workspace_id, template_id, input);
        async { Err(ServerError::Refused(TEMPLATES_HERE.into())) }
    }
    /// A project from a template (`project_templates_op_apply`).
    fn apply_project_template(
        &self,
        workspace_id: &str,
        template_id: &str,
        input: &ProjectCopy,
    ) -> impl Future<Output = Result<TemplateApplied, ServerError>> {
        let _ = (workspace_id, template_id, input);
        async { Err(ServerError::Refused(TEMPLATES_HERE.into())) }
    }
    /// May you copy this project or task (`templates_can_copy`, Edit on it, D15-11)?
    fn can_copy(
        &self,
        kind: TemplateKind,
        id: &str,
    ) -> impl Future<Output = Result<bool, ServerError>> {
        let _ = (kind, id);
        async { Err(ServerError::Refused(TEMPLATES_HERE.into())) }
    }
    /// An import op (NT-50, `crate::ImportOp`): the op's answer as the server sent it.
    fn import_op(
        &self,
        ws: &str,
        op: ImportOp,
    ) -> impl Future<Output = Result<Value, ServerError>> {
        let _ = (ws, op);
        async { Err(ServerError::Refused(IMPORTS_HERE.into())) }
    }
    /// Your import runs and their rows (`listImports`).
    fn list_imports(&self, ws: &str) -> impl Future<Output = Result<ImportRows, ServerError>> {
        let _ = ws;
        async { Err(ServerError::Refused(IMPORTS_HERE.into())) }
    }
    /// "Duplicate project…" (`projects_op_duplicate`).
    fn duplicate_project(
        &self,
        workspace_id: &str,
        project_id: &str,
        input: &ProjectCopy,
    ) -> impl Future<Output = Result<TemplateApplied, ServerError>> {
        let _ = (workspace_id, project_id, input);
        async { Err(ServerError::Refused(TEMPLATES_HERE.into())) }
    }
}

/// A status edit (NT-35).
#[derive(Clone, Debug, PartialEq)]
pub enum StatusEdit {
    Create {
        project_id: Option<String>,
        category: moduo_contracts::vocab::TaskStatusCategory,
        name: String,
    },
    Update {
        id: String,
        patch: moduo_tasks_store::ops::StatusPatch,
    },
    Delete {
        id: String,
    },
}

/// A queue edit (NT-40).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum QueueEdit {
    /// `at`: "end" (the default) or "top".
    Add {
        task_id: String,
        at: String,
    },
    Remove {
        task_id: String,
    },
    /// Right after `after`, or first when None.
    Reorder {
        task_id: String,
        after: Option<String>,
    },
    MoveToEnd {
        task_id: String,
    },
}

/// The signed-in person's op calls.
pub struct ClientServer {
    pub client: Client,
    pub user_id: String,
    /// A task's due day is read in it.
    pub tz: TimeZone,
}

impl ClientServer {
    fn ops(&self) -> TaskOps<'_> {
        TaskOps::new(&self.client, &self.user_id, self.tz.clone())
    }
}

impl ClientServer {
    async fn structure_rpc(&self, f: &str, args: Value) -> Result<Value, ServerError> {
        Ok(self.client.rpc::<Value>(f, args).await?)
    }

    fn first_row(data: Value) -> Result<Value, ServerError> {
        match data {
            Value::Array(mut rows) if !rows.is_empty() => Ok(rows.swap_remove(0)),
            Value::Array(_) | Value::Null => Err(ServerError::Refused(
                "The operation returned nothing.".into(),
            )),
            row => Ok(row),
        }
    }
}

impl CommandServer for ClientServer {
    /// Through `TimeOps`, the one place the time op's `p_*` names live.
    async fn track_time(&self, input: &TrackTimeInput) -> Result<TaskTimeResult, ServerError> {
        Ok(TimeOps::new(&self.client).track_time(input).await?)
    }

    /// The queue ops' names and arguments are NT-11's (`TaskOps::queue_*`); the rows come back raw.
    async fn queue_op(&self, ws: &str, op: QueueEdit) -> Result<Vec<Value>, ServerError> {
        let (f, args) = match op {
            QueueEdit::Add { task_id, at } => (
                "tasks_op_queue_add",
                serde_json::json!({ "p_workspace_id": ws, "p_task_id": task_id, "p_at": at }),
            ),
            QueueEdit::Remove { task_id } => (
                "tasks_op_queue_remove",
                serde_json::json!({ "p_workspace_id": ws, "p_task_id": task_id }),
            ),
            QueueEdit::Reorder { task_id, after } => (
                "tasks_op_queue_reorder",
                serde_json::json!({ "p_workspace_id": ws, "p_task_id": task_id, "p_after_task_id": after }),
            ),
            QueueEdit::MoveToEnd { task_id } => (
                "tasks_op_queue_move_to_end",
                serde_json::json!({ "p_workspace_id": ws, "p_task_id": task_id }),
            ),
        };
        Ok(match self.structure_rpc(f, args).await? {
            Value::Array(rows) => rows,
            _ => Vec::new(),
        })
    }

    async fn create_section(
        &self,
        ws: &str,
        project_id: &str,
        name: &str,
    ) -> Result<Vec<Value>, ServerError> {
        let args = serde_json::json!({"p_workspace_id": ws, "p_project_id": project_id, "p_section": {"name": name}});
        Ok(
            match self.structure_rpc("sections_op_create", args).await? {
                Value::Array(rows) => rows,
                _ => Vec::new(),
            },
        )
    }

    async fn set_section_dates(
        &self,
        ws: &str,
        section_id: &str,
        starts_on: Option<&str>,
        ends_on: Option<&str>,
    ) -> Result<Vec<Value>, ServerError> {
        let patch = serde_json::json!({"starts_on": starts_on, "ends_on": ends_on});
        let args =
            serde_json::json!({"p_workspace_id": ws, "p_section_id": section_id, "p_patch": patch});
        Ok(
            match self.structure_rpc("sections_op_update", args).await? {
                Value::Array(rows) => rows,
                _ => Vec::new(),
            },
        )
    }

    async fn update_section(
        &self,
        ws: &str,
        section_id: &str,
        name: Option<&str>,
        deleted: bool,
    ) -> Result<Vec<Value>, ServerError> {
        let mut patch = serde_json::Map::new();
        if let Some(n) = name {
            patch.insert("name".into(), serde_json::json!(n));
        }
        if deleted {
            let at = moduo_contracts::task_rows::iso_string(jiff::Timestamp::now());
            patch.insert("deleted_at".into(), serde_json::json!(at));
        }
        let args =
            serde_json::json!({"p_workspace_id": ws, "p_section_id": section_id, "p_patch": patch});
        Ok(
            match self.structure_rpc("sections_op_update", args).await? {
                Value::Array(rows) => rows,
                _ => Vec::new(),
            },
        )
    }

    /// The status ops go through `TaskOps` (NT-11's names); a delete says where its tasks went.
    async fn status_op(&self, ws: &str, op: StatusEdit) -> Result<Option<String>, ServerError> {
        let ops = self.ops();
        match op {
            StatusEdit::Create {
                project_id,
                category,
                name,
            } => {
                ops.create_status(ws, project_id.as_deref(), category, &name)
                    .await?;
                Ok(None)
            }
            StatusEdit::Update { id, patch } => {
                ops.update_status(ws, &id, &patch).await?;
                Ok(None)
            }
            StatusEdit::Delete { id } => {
                let d = ops.delete_status(ws, &id).await?;
                Ok((d.moved > 0).then(|| {
                    let to = d.moved_to_name.unwrap_or_else(|| "another status".into());
                    let n = if d.moved == 1 {
                        "1 task".to_string()
                    } else {
                        format!("{} tasks", d.moved)
                    };
                    format!("Moved {n} to {to}")
                }))
            }
        }
    }

    async fn update_project(
        &self,
        ws: &str,
        project_id: &str,
        patch: &serde_json::Map<String, Value>,
    ) -> Result<Value, ServerError> {
        let args =
            serde_json::json!({"p_workspace_id": ws, "p_project_id": project_id, "p_patch": patch});
        Self::first_row(self.structure_rpc("projects_op_update", args).await?)
    }

    async fn create_project(
        &self,
        ws: &str,
        fields: &serde_json::Map<String, Value>,
    ) -> Result<Value, ServerError> {
        let args = serde_json::json!({"p_workspace_id": ws, "p_project": fields});
        Self::first_row(self.structure_rpc("projects_op_create", args).await?)
    }

    async fn move_project(
        &self,
        ws: &str,
        project_id: &str,
        area_id: Option<&str>,
        position: Option<&str>,
    ) -> Result<Value, ServerError> {
        let args = serde_json::json!({"p_workspace_id": ws, "p_project_id": project_id, "p_area_id": area_id, "p_position": position});
        Self::first_row(self.structure_rpc("projects_op_move", args).await?)
    }

    async fn delete_project(&self, ws: &str, project_id: &str) -> Result<(), ServerError> {
        let args = serde_json::json!({"p_workspace_id": ws, "p_project_id": project_id});
        self.structure_rpc("projects_op_delete", args)
            .await
            .map(|_| ())
    }

    async fn import_op(&self, ws: &str, op: ImportOp) -> Result<Value, ServerError> {
        self.structure_rpc(op.rpc_name(), op.args(ws)).await
    }

    async fn list_imports(&self, ws: &str) -> Result<ImportRows, ServerError> {
        read_imports(&self.client, ws).await
    }

    async fn list_trash(&self, ws: &str) -> Result<TrashRows, ServerError> {
        crate::trash_cmds::read_trash(&self.client, ws).await
    }

    async fn trash_op(
        &self,
        ws: &str,
        kind: TrashKind,
        id: &str,
        purge: bool,
    ) -> Result<(), ServerError> {
        let f = if purge {
            "tasks_op_trash_purge"
        } else {
            "tasks_op_trash_restore"
        };
        let args = serde_json::json!({"p_workspace_id": ws, "p_entity_type": kind.as_str(), "p_entity_id": id});
        self.structure_rpc(f, args).await.map(|_| ())
    }

    async fn restore_project(&self, ws: &str, project_id: &str) -> Result<(), ServerError> {
        let args = serde_json::json!({"p_workspace_id": ws, "p_entity_type": "bucket", "p_entity_id": project_id});
        self.structure_rpc("tasks_op_trash_restore", args)
            .await
            .map(|_| ())
    }

    async fn update_area(
        &self,
        ws: &str,
        area_id: &str,
        name: Option<&str>,
        deleted: bool,
    ) -> Result<Vec<Value>, ServerError> {
        let mut patch = serde_json::Map::new();
        if let Some(n) = name {
            patch.insert("name".into(), serde_json::json!(n));
        }
        if deleted {
            let at = moduo_contracts::task_rows::iso_string(jiff::Timestamp::now());
            patch.insert("deleted_at".into(), serde_json::json!(at));
        }
        let args =
            serde_json::json!({"p_workspace_id": ws, "p_area_id": area_id, "p_patch": patch});
        Ok(match self.structure_rpc("areas_op_update", args).await? {
            Value::Array(rows) => rows,
            _ => Vec::new(),
        })
    }

    async fn create_area(&self, ws: &str, name: &str) -> Result<Vec<Value>, ServerError> {
        let args = serde_json::json!({"p_workspace_id": ws, "p_name": name, "p_color": null});
        Ok(match self.structure_rpc("areas_op_create", args).await? {
            Value::Array(rows) => rows,
            _ => Vec::new(),
        })
    }

    async fn update_task(
        &self,
        ws: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Value, ServerError> {
        Ok(task_to_row(
            &self.ops().update_task(ws, task_id, patch).await?,
        ))
    }

    async fn op_update_task(
        &self,
        ws: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Vec<Value>, ServerError> {
        let rows = self.ops().op_update_task(ws, task_id, patch).await?;
        Ok(rows.iter().map(task_to_row).collect())
    }

    async fn delete_task(&self, ws: &str, task_id: &str) -> Result<Value, ServerError> {
        Ok(task_to_row(&self.ops().delete_task(ws, task_id).await?))
    }

    async fn assign(
        &self,
        ws: &str,
        task_id: &str,
        assignee_id: Option<&str>,
    ) -> Result<Value, ServerError> {
        Ok(task_to_row(
            &self.ops().assign(ws, task_id, assignee_id).await?,
        ))
    }

    async fn reschedule(
        &self,
        ws: &str,
        task_id: &str,
        scheduled_at: &str,
    ) -> Result<Value, ServerError> {
        Ok(task_to_row(
            &self
                .ops()
                .reschedule(ws, task_id, scheduled_at, None)
                .await?,
        ))
    }

    async fn unschedule(&self, ws: &str, task_id: &str) -> Result<Value, ServerError> {
        Ok(task_to_row(&self.ops().unschedule(ws, task_id).await?))
    }

    async fn create_relation(
        &self,
        ws: &str,
        blocker: &str,
        blocked: &str,
    ) -> Result<Value, ServerError> {
        Ok(relation_to_row(
            &self
                .ops()
                .create_task_relation(ws, blocker, blocked)
                .await?,
        ))
    }

    async fn delete_relation(&self, ws: &str, relation_id: &str) -> Result<(), ServerError> {
        Ok(self.ops().delete_task_relation(ws, relation_id).await?)
    }

    async fn detail_op(&self, ws: &str, op: crate::DetailOp) -> Result<Value, ServerError> {
        let (f, args) = op.rpc(ws);
        Ok(self.client.rpc::<Value>(f, args).await?)
    }

    async fn create_tag(&self, ws: &str, name: &str) -> Result<Value, ServerError> {
        let tag = moduo_contracts::model::Tag {
            id: String::new(),
            workspace_id: ws.into(),
            owner_id: self.user_id.clone(),
            name: name.into(),
            color: None,
            created_at: String::new(),
            updated_at: String::new(),
            deleted_at: None,
        };
        let t = self.ops().upsert_tag(&tag).await?;
        Ok(serde_json::json!({
            "id": t.id, "workspace_id": t.workspace_id, "owner_id": t.owner_id, "name": t.name,
            "color": t.color, "created_at": t.created_at, "updated_at": t.updated_at,
            "deleted_at": t.deleted_at,
        }))
    }

    async fn attach_tag(
        &self,
        ws: &str,
        tag_id: &str,
        task_id: &str,
    ) -> Result<Value, ServerError> {
        let l = self.ops().attach_tag(ws, tag_id, "task", task_id).await?;
        Ok(serde_json::json!({
            "id": l.id, "workspace_id": l.workspace_id, "tag_id": l.tag_id,
            "entity_type": l.entity_type, "entity_id": l.entity_id, "created_at": l.created_at,
        }))
    }

    async fn detach_tag(&self, ws: &str, tag_id: &str, task_id: &str) -> Result<(), ServerError> {
        Ok(self.ops().detach_tag(ws, tag_id, "task", task_id).await?)
    }

    async fn session_add(
        &self,
        ws: &str,
        task_id: &str,
        starts_at: &str,
        ends_at: &str,
    ) -> Result<Vec<Value>, ServerError> {
        Ok(self
            .ops()
            .session_add(ws, task_id, starts_at, ends_at)
            .await?)
    }

    async fn session_update(
        &self,
        ws: &str,
        session_id: &str,
        starts_at: &str,
        ends_at: &str,
    ) -> Result<Vec<Value>, ServerError> {
        Ok(self
            .ops()
            .session_update(ws, session_id, Some(starts_at), Some(ends_at))
            .await?)
    }

    async fn session_remove(&self, ws: &str, session_id: &str) -> Result<Vec<Value>, ServerError> {
        Ok(self.ops().session_remove(ws, session_id).await?)
    }

    async fn reminder_add(
        &self,
        ws: &str,
        task_id: &str,
        kind: moduo_contracts::vocab::TaskReminderKind,
        at: Option<&str>,
    ) -> Result<Vec<Value>, ServerError> {
        Ok(self.ops().reminder_add(ws, task_id, kind, at).await?)
    }

    async fn reminder_remove(
        &self,
        ws: &str,
        reminder_id: &str,
    ) -> Result<Vec<Value>, ServerError> {
        Ok(self.ops().reminder_remove(ws, reminder_id).await?)
    }

    async fn reminders_restore(&self, ws: &str, task_id: &str) -> Result<Vec<Value>, ServerError> {
        Ok(self.ops().reminders_restore(ws, task_id).await?)
    }
    /// Through `TemplateOps`, the one place the template ops' `p_*` names live.
    async fn save_task_template(
        &self,
        ws: &str,
        task_id: &str,
        name: Option<&str>,
    ) -> Result<Template, ServerError> {
        Ok(TemplateOps::new(&self.client)
            .save_task_template(ws, task_id, None, name)
            .await?)
    }

    async fn save_project_template(
        &self,
        ws: &str,
        project_id: &str,
        name: Option<&str>,
    ) -> Result<Template, ServerError> {
        Ok(TemplateOps::new(&self.client)
            .save_project_template(ws, project_id, None, name)
            .await?)
    }

    async fn update_template(
        &self,
        ws: &str,
        kind: TemplateKind,
        template_id: &str,
        patch: &TemplatePatch,
    ) -> Result<TemplateWithBody, ServerError> {
        Ok(TemplateOps::new(&self.client)
            .update_template(ws, kind, template_id, patch)
            .await?)
    }

    async fn apply_task_template(
        &self,
        ws: &str,
        template_id: &str,
        input: &ApplyTaskTemplate,
    ) -> Result<TemplateApplied, ServerError> {
        Ok(TemplateOps::new(&self.client)
            .apply_task_template(ws, template_id, input)
            .await?)
    }

    async fn apply_project_template(
        &self,
        ws: &str,
        template_id: &str,
        input: &ProjectCopy,
    ) -> Result<TemplateApplied, ServerError> {
        Ok(TemplateOps::new(&self.client)
            .apply_project_template(ws, template_id, input)
            .await?)
    }

    async fn can_copy(&self, kind: TemplateKind, id: &str) -> Result<bool, ServerError> {
        Ok(TemplateOps::new(&self.client).can_copy(kind, id).await?)
    }

    async fn duplicate_project(
        &self,
        ws: &str,
        project_id: &str,
        input: &ProjectCopy,
    ) -> Result<TemplateApplied, ServerError> {
        Ok(TemplateOps::new(&self.client)
            .duplicate_project(ws, project_id, input)
            .await?)
    }
}
