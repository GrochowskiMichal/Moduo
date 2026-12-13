//! The op calls the commands make beyond the store's own (`runtime.tasks` in the web app): edits,
//! deletes, the assign and schedule ops and blocked-by edges (a drop's status op is the store's
//! server's own, `Store::server`). A trait, so the
//! tests answer it with a stateful fake; the signed-in app answers it with the adapter's
//! `moduo_tasks_supabase::SupabaseTasks` (NB-2), which goes through NT-11's `TaskOps` (the one
//! place the `p_*` argument names live).
//!
//! The trap it exists for: every answer is the server's row (snake_case), so it lands in the store
//! as any server row does, and every failure is a lost network or a refusal: the first is Offline,
//! the second says why.

use std::future::Future;

use moduo_contracts::task_rows::TaskFieldPatch;
use moduo_tasks_store::focus_run::{FocusRun, FocusRunOp};
use moduo_tasks_store::store::ServerError;
use moduo_tasks_store::time::{
    TaskTimeEntry, TaskTimeResult, TimeReport, TimeReportQuery, TrackTimeInput,
};
use serde_json::Value;

use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_core::trash::TrashKind;
use moduo_tasks_store::templates::{
    ApplyTaskTemplate, ProjectCopy, Template, TemplateApplied, TemplatePatch, TemplateWithBody,
};

const TRASH_HERE: &str = "Recently deleted can't be changed here.";
/// The deleted (projects, tasks) rows.
pub type TrashRows = (Vec<Value>, Vec<Value>);
const TEMPLATES_HERE: &str = "Templates can't be saved here.";
const IMPORTS_HERE: &str = "Imports can't be saved here.";
use crate::import_cmds::{ImportOp, ImportRows};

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
    /// My Focus run (NT-56, `focus_op_run_*`, or my latest run): the run after the op.
    fn focus_run(
        &self,
        op: FocusRunOp,
    ) -> impl Future<Output = Result<Option<FocusRun>, ServerError>> {
        let _ = op;
        async {
            Err(ServerError::Refused(
                "The timer can't be saved here.".into(),
            ))
        }
    }
    /// Your own entries on a task, newest first (NT-56, read on demand).
    fn time_entries(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> impl Future<Output = Result<Vec<TaskTimeEntry>, ServerError>> {
        let _ = (workspace_id, task_id);
        async { Err(ServerError::Refused("Time can't be read here.".into())) }
    }
    /// The time report (NT-56, `tasks_time_report`).
    fn time_report(
        &self,
        query: &TimeReportQuery,
    ) -> impl Future<Output = Result<TimeReport, ServerError>> {
        let _ = query;
        async { Err(ServerError::Refused("Time can't be read here.".into())) }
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
