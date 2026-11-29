//! Templates and "Duplicate project…" (NT-48; `use-template-actions.tsx`): save a task or a project as
//! a template, apply one, edit, share or delete one, and duplicate a project. Thin: each is one op
//! through `CommandServer`; an apply or a duplicate lands every row it made in the store at once.
//!
//! The trap: templates are read on demand, never synced, so these commands answer the saved
//! template back to the caller (the Templates place keeps its own list).

use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::TasksServer;
use moduo_tasks_store::templates::{
    ApplyTaskTemplate, ProjectCopy, Template, TemplateApplied, TemplatePatch, TemplateWithBody,
};

use crate::{CommandServer, TaskCommands, Toast};

const LANDS: [(&str, SyncTable); 6] = [
    ("buckets", SyncTable::Buckets),
    ("statuses", SyncTable::Statuses),
    ("sections", SyncTable::Sections),
    ("tasks", SyncTable::Tasks),
    ("tagLinks", SyncTable::TagLinks),
    ("relations", SyncTable::Relations),
];

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    fn land(&self, made: &TemplateApplied) {
        for (key, table) in LANDS {
            let rows = made.rows(key);
            if !rows.is_empty() {
                self.0.store.answer(table, rows);
            }
        }
    }

    /// "Save as template" on a task or a project: yours, not shared.
    pub async fn save_as_template(
        &self,
        kind: TemplateKind,
        source_id: &str,
        name: &str,
    ) -> Option<Template> {
        let ctx = &self.0;
        let name = name.trim();
        if name.is_empty() || ctx.edit_blocked() {
            return None;
        }
        let saved = match kind {
            TemplateKind::Task => {
                ctx.server
                    .save_task_template(&ctx.ws, source_id, Some(name))
                    .await
            }
            TemplateKind::Project => {
                ctx.server
                    .save_project_template(&ctx.ws, source_id, Some(name))
                    .await
            }
        };
        match saved {
            Ok(t) => {
                ctx.say(
                    Toast::info(format!("Saved “{}” as a template", t.name))
                        .with_description("Only you can use it until you share it."),
                );
                Some(t)
            }
            Err(e) => {
                ctx.failed(&e, "Couldn't save the template.");
                None
            }
        }
    }

    /// Rename, share, edit, delete or restore a template; the saved template, or None.
    pub async fn update_template(
        &self,
        kind: TemplateKind,
        id: &str,
        patch: &TemplatePatch,
    ) -> Option<TemplateWithBody> {
        let ctx = &self.0;
        if ctx.offline() {
            ctx.say_offline();
            return None;
        }
        match ctx.server.update_template(&ctx.ws, kind, id, patch).await {
            Ok(t) => Some(t),
            Err(e) => {
                ctx.failed(&e, "Couldn't change the template.");
                None
            }
        }
    }

    /// A task from a template; the new task's id.
    pub async fn apply_task_template(
        &self,
        template_id: &str,
        input: &ApplyTaskTemplate,
    ) -> Option<String> {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return None;
        }
        match ctx
            .server
            .apply_task_template(&ctx.ws, template_id, input)
            .await
        {
            Ok(made) => {
                self.land(&made);
                Some(made.task_id().unwrap_or_else(|| input.id.clone()))
            }
            Err(e) => {
                ctx.failed(&e, "Couldn't create the task.");
                None
            }
        }
    }

    /// A project from a template (`Some(template_id)`) or a duplicate of `project_id`; the new
    /// project's id.
    pub async fn copy_project(
        &self,
        template_id: Option<&str>,
        project_id: Option<&str>,
        input: &ProjectCopy,
    ) -> Option<String> {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return None;
        }
        let made = match (template_id, project_id) {
            (Some(t), _) => ctx.server.apply_project_template(&ctx.ws, t, input).await,
            (None, Some(p)) => ctx.server.duplicate_project(&ctx.ws, p, input).await,
            (None, None) => return None,
        };
        match made {
            Ok(made) => {
                self.land(&made);
                let name = input.name.clone().unwrap_or_default();
                ctx.say(Toast::info(format!("Created “{}”", name.trim())));
                Some(made.project_id().unwrap_or_else(|| input.id.clone()))
            }
            Err(e) => {
                ctx.failed(&e, "Couldn't create the project.");
                None
            }
        }
    }

    /// "Duplicate project…".
    pub async fn duplicate_project(&self, project_id: &str, input: &ProjectCopy) -> Option<String> {
        self.copy_project(None, Some(project_id), input).await
    }
}
