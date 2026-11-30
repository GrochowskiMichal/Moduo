//! Templates and "Duplicate project…" (NT-48; `use-template-actions.tsx`): save a task or a project as
//! a template, apply one, edit, share or delete one, and duplicate a project. Thin: each is one op
//! through `CommandServer`; an apply or a duplicate shows the new project at once and settles every
//! row it made in one step.
//!
//! The traps: templates are read on demand, never synced, so these commands answer the saved
//! template back to the caller (the Templates place keeps its own list); a copy's tag links can
//! name a tag this device hasn't synced yet, so the store syncs once when one does; and a deleted
//! template is offered back once (Undo), as the web app does.

use std::collections::HashSet;

use futures::FutureExt as _;
use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{Overlay, TasksServer};
use moduo_tasks_store::templates::{
    copy_name, ApplyTaskTemplate, ProjectCopy, Template, TemplateApplied, TemplatePatch,
    TemplateWithBody,
};
use serde_json::{json, Value};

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
    /// The rows an apply or a duplicate made, per store table.
    fn answers(made: &TemplateApplied) -> Vec<(SyncTable, Vec<Value>)> {
        LANDS
            .iter()
            .map(|(key, table)| (*table, made.rows(key)))
            .filter(|(_, rows)| !rows.is_empty())
            .collect()
    }

    /// A copy's tag link naming a tag this device doesn't have: sync once so the tag arrives.
    async fn sync_for_new_tags(&self, made: &TemplateApplied) {
        let links = made.rows("tagLinks");
        if links.is_empty() {
            return;
        }
        let known: HashSet<String> = self
            .0
            .store
            .snapshot()
            .tags
            .iter()
            .map(|t| t.id.clone())
            .collect();
        let missing = links.iter().any(|l| {
            l.get("tag_id")
                .and_then(Value::as_str)
                .is_some_and(|id| !known.contains(id))
        });
        if missing {
            self.0.store.sync_now().await;
        }
    }

    /// May you copy this task or project (Edit on it)? None while it can't be asked.
    pub async fn can_copy_source(&self, kind: TemplateKind, id: &str) -> Option<bool> {
        let ctx = &self.0;
        if ctx.offline() {
            return None;
        }
        match ctx.server.can_copy(kind, id).await {
            Ok(yes) => Some(yes),
            Err(moduo_tasks_store::store::ServerError::Network) => None,
            Err(_) => Some(false),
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

    /// Rename, share, edit, delete or restore a template; the saved template, or None. Says
    /// nothing on success (the callers below do).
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

    /// The editor's Save: "Template saved".
    pub async fn save_template_edit(
        &self,
        kind: TemplateKind,
        id: &str,
        patch: &TemplatePatch,
    ) -> Option<TemplateWithBody> {
        let saved = self.update_template(kind, id, patch).await?;
        self.0.say(Toast::info("Template saved"));
        Some(saved)
    }

    /// Share with the workspace, or stop sharing.
    pub async fn share_template(
        &self,
        kind: TemplateKind,
        id: &str,
        shared: bool,
    ) -> Option<TemplateWithBody> {
        let patch = TemplatePatch {
            shared: Some(shared),
            ..TemplatePatch::default()
        };
        let saved = self.update_template(kind, id, &patch).await?;
        let name = &saved.template.name;
        self.0.say(Toast::info(if shared {
            format!("“{name}” is shared with the workspace")
        } else {
            format!("“{name}” is only yours now")
        }));
        Some(saved)
    }

    /// Delete a template: "Deleted “X”" with Undo (it restores it).
    pub async fn delete_template(&self, kind: TemplateKind, id: &str, name: &str) -> bool {
        let patch = TemplatePatch {
            deleted: Some(true),
            ..TemplatePatch::default()
        };
        if self.update_template(kind, id, &patch).await.is_none() {
            return false;
        }
        let (me, id) = (self.clone(), id.to_string());
        self.0.notifier.undo_toast(
            &format!("Deleted “{name}”"),
            Box::new(move || {
                async move {
                    let back = TemplatePatch {
                        deleted: Some(false),
                        ..TemplatePatch::default()
                    };
                    me.update_template(kind, &id, &back).await;
                }
                .boxed_local()
            }),
        );
        true
    }

    /// A task from a template; the new task's id (the minted root).
    pub async fn apply_task_template(
        &self,
        template_id: &str,
        input: &ApplyTaskTemplate,
    ) -> Option<String> {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return None;
        }
        let write = ctx.store.begin(vec![]);
        match ctx
            .server
            .apply_task_template(&ctx.ws, template_id, input)
            .await
        {
            Ok(made) => {
                write.settle(Self::answers(&made));
                self.sync_for_new_tags(&made).await;
                Some(made.task_id(&input.id))
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn't create the task.");
                None
            }
        }
    }

    /// A project from a template (`Some(template_id)`) or a duplicate of `project_id`; the new
    /// project's id. The new project shows at once, under the minted id.
    pub async fn copy_project(
        &self,
        template_id: Option<&str>,
        project_id: Option<&str>,
        input: &ProjectCopy,
    ) -> Option<String> {
        let ctx = &self.0;
        if (template_id.is_none() && project_id.is_none()) || ctx.edit_blocked() {
            return None;
        }
        let source_name = project_id.and_then(|p| {
            ctx.store
                .snapshot()
                .buckets
                .iter()
                .find(|b| b.id == p)
                .map(|b| b.name.clone())
        });
        let typed = input
            .name
            .as_deref()
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(str::to_string);
        let shown_name = typed
            .clone()
            .or_else(|| source_name.as_deref().map(copy_name))
            .unwrap_or_default();
        let row = json!({
            "id": input.id, "workspace_id": ctx.ws, "owner_id": ctx.user_id,
            "name": shown_name, "is_system": false, "group_label": null, "position": "~",
            "created_at": "", "updated_at": "", "deleted_at": null,
        });
        let write = ctx
            .store
            .begin(vec![Overlay::insert(SyncTable::Buckets, row)]);
        let made = match (template_id, project_id) {
            (Some(t), _) => ctx.server.apply_project_template(&ctx.ws, t, input).await,
            (None, Some(p)) => ctx.server.duplicate_project(&ctx.ws, p, input).await,
            (None, None) => unreachable!("checked above"),
        };
        match made {
            Ok(made) => {
                write.settle(Self::answers(&made));
                self.sync_for_new_tags(&made).await;
                let name = typed
                    .or_else(|| made.project_name(&input.id))
                    .unwrap_or(shown_name);
                ctx.say(Toast::info(format!("Created “{name}”")));
                Some(made.project_id(&input.id))
            }
            Err(e) => {
                write.fail();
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
