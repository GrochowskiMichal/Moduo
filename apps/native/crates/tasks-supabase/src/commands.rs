//! `SupabaseTasks` as the commands' server (`CommandServer`, `ViewServer`): the signed-in person's
//! op calls, through NT-11's `TaskOps` and the other ops' one home each for their `p_*` names.
//! Moved from tasks-commands' `ClientServer` (NB-2), with the reads only the Supabase client
//! answers: a task handle's lookup, your import runs and Recently deleted.

use moduo_contracts::task_rows::TaskFieldPatch;
use moduo_contracts::vocab::TemplateKind;
use moduo_supabase::{Client, Order};
use moduo_tasks_commands::rows::{relation_to_row, task_to_row};
use moduo_tasks_commands::{
    handle_with_current_key, CommandServer, DetailOp, ImportOp, ImportRows, QueueEdit, StatusEdit,
    TrashRows, ViewOp, ViewServer,
};
use moduo_tasks_core::search::normalize_handle;
use moduo_tasks_core::trash::TrashKind;
use moduo_tasks_core::TRASH_DAYS;
use moduo_tasks_store::focus_run::{FocusRun, FocusRunOp};
use moduo_tasks_store::store::ServerError;
use moduo_tasks_store::templates::{
    ApplyTaskTemplate, ProjectCopy, Template, TemplateApplied, TemplatePatch, TemplateWithBody,
};
use moduo_tasks_store::time::{
    TaskTimeEntry, TaskTimeResult, TimeReport, TimeReportQuery, TrackTimeInput,
};
use serde_json::Value;

use crate::focus_run::FocusRunOps;
use crate::ops::TaskOps;
use crate::templates::TemplateOps;
use crate::time::TimeOps;
use crate::{server_error, SupabaseTasks};

impl SupabaseTasks {
    fn ops(&self) -> TaskOps<'_> {
        TaskOps::new(&self.client, &self.user_id, self.tz.clone())
    }
}

impl SupabaseTasks {
    async fn structure_rpc(&self, f: &str, args: Value) -> Result<Value, ServerError> {
        self.client
            .rpc::<Value>(f, args)
            .await
            .map_err(server_error)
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

impl CommandServer for SupabaseTasks {
    /// Through `TimeOps`, the one place the time op's `p_*` names live.
    async fn track_time(&self, input: &TrackTimeInput) -> Result<TaskTimeResult, ServerError> {
        TimeOps::new(&self.client)
            .track_time(input)
            .await
            .map_err(server_error)
    }

    /// Through `FocusRunOps`, the one place the run ops' `p_*` names live.
    async fn focus_run(&self, op: FocusRunOp) -> Result<Option<FocusRun>, ServerError> {
        FocusRunOps::new(&self.client)
            .run(&op)
            .await
            .map_err(server_error)
    }

    async fn time_entries(
        &self,
        ws: &str,
        task_id: &str,
    ) -> Result<Vec<TaskTimeEntry>, ServerError> {
        TimeOps::new(&self.client)
            .time_entries(ws, task_id)
            .await
            .map_err(server_error)
    }

    async fn time_report(&self, query: &TimeReportQuery) -> Result<TimeReport, ServerError> {
        TimeOps::new(&self.client)
            .time_report(query)
            .await
            .map_err(server_error)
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
                    .await
                    .map_err(server_error)?;
                Ok(None)
            }
            StatusEdit::Update { id, patch } => {
                ops.update_status(ws, &id, &patch)
                    .await
                    .map_err(server_error)?;
                Ok(None)
            }
            StatusEdit::Delete { id } => {
                let d = ops.delete_status(ws, &id).await.map_err(server_error)?;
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
        read_trash(&self.client, ws).await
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
            &self
                .ops()
                .update_task(ws, task_id, patch)
                .await
                .map_err(server_error)?,
        ))
    }

    async fn op_update_task(
        &self,
        ws: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Vec<Value>, ServerError> {
        let rows = self
            .ops()
            .op_update_task(ws, task_id, patch)
            .await
            .map_err(server_error)?;
        Ok(rows.iter().map(task_to_row).collect())
    }

    async fn delete_task(&self, ws: &str, task_id: &str) -> Result<Value, ServerError> {
        Ok(task_to_row(
            &self
                .ops()
                .delete_task(ws, task_id)
                .await
                .map_err(server_error)?,
        ))
    }

    async fn assign(
        &self,
        ws: &str,
        task_id: &str,
        assignee_id: Option<&str>,
    ) -> Result<Value, ServerError> {
        Ok(task_to_row(
            &self
                .ops()
                .assign(ws, task_id, assignee_id)
                .await
                .map_err(server_error)?,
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
                .await
                .map_err(server_error)?,
        ))
    }

    async fn unschedule(&self, ws: &str, task_id: &str) -> Result<Value, ServerError> {
        Ok(task_to_row(
            &self
                .ops()
                .unschedule(ws, task_id)
                .await
                .map_err(server_error)?,
        ))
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
                .await
                .map_err(server_error)?,
        ))
    }

    async fn delete_relation(&self, ws: &str, relation_id: &str) -> Result<(), ServerError> {
        self.ops()
            .delete_task_relation(ws, relation_id)
            .await
            .map_err(server_error)
    }

    async fn detail_op(&self, ws: &str, op: DetailOp) -> Result<Value, ServerError> {
        let (f, args) = op.rpc(ws);
        self.client
            .rpc::<Value>(f, args)
            .await
            .map_err(server_error)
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
        let t = self.ops().upsert_tag(&tag).await.map_err(server_error)?;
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
        let l = self
            .ops()
            .attach_tag(ws, tag_id, "task", task_id)
            .await
            .map_err(server_error)?;
        Ok(serde_json::json!({
            "id": l.id, "workspace_id": l.workspace_id, "tag_id": l.tag_id,
            "entity_type": l.entity_type, "entity_id": l.entity_id, "created_at": l.created_at,
        }))
    }

    async fn detach_tag(&self, ws: &str, tag_id: &str, task_id: &str) -> Result<(), ServerError> {
        self.ops()
            .detach_tag(ws, tag_id, "task", task_id)
            .await
            .map_err(server_error)
    }

    async fn session_add(
        &self,
        ws: &str,
        task_id: &str,
        starts_at: &str,
        ends_at: &str,
    ) -> Result<Vec<Value>, ServerError> {
        self.ops()
            .session_add(ws, task_id, starts_at, ends_at)
            .await
            .map_err(server_error)
    }

    async fn session_update(
        &self,
        ws: &str,
        session_id: &str,
        starts_at: &str,
        ends_at: &str,
    ) -> Result<Vec<Value>, ServerError> {
        self.ops()
            .session_update(ws, session_id, Some(starts_at), Some(ends_at))
            .await
            .map_err(server_error)
    }

    async fn session_remove(&self, ws: &str, session_id: &str) -> Result<Vec<Value>, ServerError> {
        self.ops()
            .session_remove(ws, session_id)
            .await
            .map_err(server_error)
    }

    async fn reminder_add(
        &self,
        ws: &str,
        task_id: &str,
        kind: moduo_contracts::vocab::TaskReminderKind,
        at: Option<&str>,
    ) -> Result<Vec<Value>, ServerError> {
        self.ops()
            .reminder_add(ws, task_id, kind, at)
            .await
            .map_err(server_error)
    }

    async fn reminder_remove(
        &self,
        ws: &str,
        reminder_id: &str,
    ) -> Result<Vec<Value>, ServerError> {
        self.ops()
            .reminder_remove(ws, reminder_id)
            .await
            .map_err(server_error)
    }

    async fn reminders_restore(&self, ws: &str, task_id: &str) -> Result<Vec<Value>, ServerError> {
        self.ops()
            .reminders_restore(ws, task_id)
            .await
            .map_err(server_error)
    }
    /// Through `TemplateOps`, the one place the template ops' `p_*` names live.
    async fn save_task_template(
        &self,
        ws: &str,
        task_id: &str,
        name: Option<&str>,
    ) -> Result<Template, ServerError> {
        TemplateOps::new(&self.client)
            .save_task_template(ws, task_id, None, name)
            .await
            .map_err(server_error)
    }

    async fn save_project_template(
        &self,
        ws: &str,
        project_id: &str,
        name: Option<&str>,
    ) -> Result<Template, ServerError> {
        TemplateOps::new(&self.client)
            .save_project_template(ws, project_id, None, name)
            .await
            .map_err(server_error)
    }

    async fn update_template(
        &self,
        ws: &str,
        kind: TemplateKind,
        template_id: &str,
        patch: &TemplatePatch,
    ) -> Result<TemplateWithBody, ServerError> {
        TemplateOps::new(&self.client)
            .update_template(ws, kind, template_id, patch)
            .await
            .map_err(server_error)
    }

    async fn apply_task_template(
        &self,
        ws: &str,
        template_id: &str,
        input: &ApplyTaskTemplate,
    ) -> Result<TemplateApplied, ServerError> {
        TemplateOps::new(&self.client)
            .apply_task_template(ws, template_id, input)
            .await
            .map_err(server_error)
    }

    async fn apply_project_template(
        &self,
        ws: &str,
        template_id: &str,
        input: &ProjectCopy,
    ) -> Result<TemplateApplied, ServerError> {
        TemplateOps::new(&self.client)
            .apply_project_template(ws, template_id, input)
            .await
            .map_err(server_error)
    }

    async fn can_copy(&self, kind: TemplateKind, id: &str) -> Result<bool, ServerError> {
        TemplateOps::new(&self.client)
            .can_copy(kind, id)
            .await
            .map_err(server_error)
    }

    async fn duplicate_project(
        &self,
        ws: &str,
        project_id: &str,
        input: &ProjectCopy,
    ) -> Result<TemplateApplied, ServerError> {
        TemplateOps::new(&self.client)
            .duplicate_project(ws, project_id, input)
            .await
            .map_err(server_error)
    }
}

impl ViewServer for SupabaseTasks {
    async fn view_op(&self, ws: &str, op: ViewOp) -> Result<Value, ServerError> {
        let (f, args) = op.rpc(ws);
        self.client
            .rpc::<Value>(f, args)
            .await
            .map_err(server_error)
    }
}

const RUNS_CAP: usize = 2000;
const ROWS_CAP: usize = 100_000;

/// Your runs in a workspace and their rows (RLS: only yours).
async fn read_imports(client: &Client, ws: &str) -> Result<ImportRows, ServerError> {
    let runs = client
        .from("imports")
        .select("id, source, label, started_at, finished_at, undone_at, key_id")
        .eq("workspace_id", ws)
        .order("started_at", Order::Desc)
        .limit(RUNS_CAP)
        .fetch::<Value>();
    let rows = client
        .from("import_rows")
        .select("id, import_id, entity_type, entity_id, action, logged_at")
        .eq("workspace_id", ws)
        .limit(ROWS_CAP)
        .fetch::<Value>();
    let (runs, rows) = futures::join!(runs, rows);
    Ok((runs.map_err(server_error)?, rows.map_err(server_error)?))
}

/// Rows read per table (the web app's read caps page through more; a 30-day trash stays small).
const TRASH_CAP: usize = 5000;

/// The deleted projects and tasks of the last 30 days that the reader can see, newest first.
async fn read_trash(client: &Client, ws: &str) -> Result<TrashRows, ServerError> {
    let since =
        (jiff::Timestamp::now() - jiff::SignedDuration::from_hours(24 * TRASH_DAYS)).to_string();
    let read = |table: &'static str| {
        client
            .from(table)
            .select("*")
            .eq("workspace_id", ws)
            .gte("deleted_at", &since)
            .order("deleted_at", Order::Desc)
            .order("id", Order::Asc)
            .limit(TRASH_CAP)
            .fetch::<Value>()
    };
    let (buckets, tasks) = futures::join!(read("buckets"), read("tasks"));
    Ok((buckets.map_err(server_error)?, tasks.map_err(server_error)?))
}

fn text(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

impl SupabaseTasks {
    /// The task a handle names in this workspace, None when nothing does (`runtime.web.previews.ts`
    /// resolveHandle, MOD-28, NT-55): a deep link to "MOD-142" that isn't loaded here asks the
    /// server which task it names. Copied from the web app: the handle is read upper-case and must
    /// look like one ("mod 142" reads as "MOD-142", as the app's search does); a handle typed with an
    /// earlier key of the workspace means the same task under its current key; the answer is the
    /// `entities` row.
    ///
    /// The trap: a failed read is an error (asked again in 30 s), never "gone"; only the entities
    /// read can fail the lookup (the workspace read falls back to the handle as typed, as the web
    /// app's).
    pub async fn resolve_handle(
        &self,
        ws: &str,
        handle: &str,
    ) -> Result<Option<String>, ServerError> {
        let Some(typed) = normalize_handle(handle) else {
            return Ok(None);
        };
        let row = self
            .client
            .from("workspaces")
            .select("task_key, task_key_aliases")
            .eq("id", ws)
            .limit(1)
            .fetch::<Value>()
            .await
            .ok()
            .and_then(|mut rows| rows.pop());
        let key = text(row.as_ref().and_then(|r| r.get("task_key")));
        let aliases: Vec<String> = row
            .as_ref()
            .and_then(|r| r.get("task_key_aliases"))
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        let current = handle_with_current_key(&typed, key.as_deref(), &aliases);
        let rows = self
            .client
            .from("entities")
            .select("entity_id")
            .eq("workspace_id", ws)
            .eq("entity_type", "task")
            .eq("handle", &current)
            .limit(1)
            .fetch::<Value>()
            .await
            .map_err(server_error)?;
        Ok(rows.first().and_then(|r| text(r.get("entity_id"))))
    }
}
