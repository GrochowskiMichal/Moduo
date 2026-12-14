//! Import (NT-50; `runtime.web.agents.ts` :220-370, `import-dialog.tsx`, `run.ts`): your earlier runs,
//! a run of a file's plan through the import engine, and Undo of a whole run. The plan, the run and
//! every word live in `moduo_tasks_core::importers`; this file answers its `ImportApi` with
//! `CommandServer::import_op`, the one place the import ops' `p_*` names live.
//!
//! The traps: the run is a future the app spawns on its own (not the dialog's), so closing the
//! dialog never stops it; it reports progress through a callback and stops between tasks only when
//! asked. What the run made lands in the store with a sync once it finishes; Undo is offered once,
//! as a toast, and again from the dialog and "Your imports" by id (`undo_import`). Old ids stay
//! findable: every task carries `imported_from` with the source's own key, and search reads it.

use std::cell::{Cell, RefCell};
use std::rc::Rc;

use futures::future::LocalBoxFuture;
use futures::FutureExt as _;
use moduo_contracts::model::ProjectStatus;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_supabase::{Client, Order};
use moduo_tasks_core::importers::outcome::{
    done_lines, past_imports, undone_sentence, PastImport, UndoCounts,
};
use moduo_tasks_core::importers::plan::ImportPlan;
use moduo_tasks_core::importers::run::{
    resolve_plan, run_import, ContextTask, ImportApi, ImportContext, ImportCounts, ImportOutcome,
    ImportPeople, NamedProject, NewImportProject, ProjectTarget, RunOptions, TaskAction,
    TaskAnswer,
};
use moduo_tasks_store::store::{ServerError, TasksServer};
use serde_json::{json, Map, Value};

use crate::shared::NO_EDIT;
use crate::{CommandServer, TaskCommands, Toast};

/// Your import runs and what each made (`imports`, `import_rows`).
pub type ImportRows = (Vec<Value>, Vec<Value>);

/// One import op (`runtime.web.agents.ts` :268-370), plus the two the run needs beside them
/// (`project_statuses_op_create`, `comments_op_add`).
#[derive(Clone, Debug, PartialEq)]
pub enum ImportOp {
    Begin {
        source: String,
        label: String,
    },
    ProjectCreate {
        import_id: String,
        project: Value,
    },
    SectionCreate {
        import_id: String,
        project_id: String,
        section: Value,
    },
    /// `with`: `{ import_id, tags? }`.
    TaskCreateWith {
        task: Value,
        with: Value,
    },
    Finish {
        import_id: String,
    },
    Undo {
        import_id: String,
    },
    StatusCreate {
        project_id: String,
        category: TaskStatusCategory,
        name: String,
    },
    Comment {
        task_id: String,
        body: String,
    },
}

/// Every op the import calls, by name: none looks anyone up.
pub const IMPORT_RPCS: [&str; 8] = [
    "imports_op_begin",
    "imports_op_project_create",
    "imports_op_section_create",
    "tasks_op_create_with",
    "imports_op_finish",
    "imports_op_undo",
    "project_statuses_op_create",
    "comments_op_add",
];

impl ImportOp {
    pub fn rpc_name(&self) -> &'static str {
        IMPORT_RPCS[match self {
            ImportOp::Begin { .. } => 0,
            ImportOp::ProjectCreate { .. } => 1,
            ImportOp::SectionCreate { .. } => 2,
            ImportOp::TaskCreateWith { .. } => 3,
            ImportOp::Finish { .. } => 4,
            ImportOp::Undo { .. } => 5,
            ImportOp::StatusCreate { .. } => 6,
            ImportOp::Comment { .. } => 7,
        }]
    }

    /// The op's arguments, named exactly as the web runtime names them.
    pub fn args(&self, ws: &str) -> Value {
        match self {
            ImportOp::Begin { source, label } => {
                json!({ "p_workspace_id": ws, "p_source": source, "p_label": label })
            }
            ImportOp::ProjectCreate { import_id, project } => {
                json!({ "p_workspace_id": ws, "p_import_id": import_id, "p_project": project })
            }
            ImportOp::SectionCreate {
                import_id,
                project_id,
                section,
            } => {
                json!({ "p_workspace_id": ws, "p_import_id": import_id, "p_project_id": project_id, "p_section": section })
            }
            ImportOp::TaskCreateWith { task, with } => {
                json!({ "p_workspace_id": ws, "p_task": task, "p_with": with })
            }
            ImportOp::Finish { import_id } | ImportOp::Undo { import_id } => {
                json!({ "p_workspace_id": ws, "p_import_id": import_id })
            }
            ImportOp::StatusCreate {
                project_id,
                category,
                name,
            } => {
                json!({ "p_workspace_id": ws, "p_project_id": project_id, "p_category": category.as_str(), "p_name": name })
            }
            ImportOp::Comment { task_id, body } => {
                json!({ "p_workspace_id": ws, "p_entity_type": "task", "p_entity_id": task_id, "p_body": body, "p_mentioned_user_ids": [], "p_entity_label": null, "p_entity_icon": null })
            }
        }
    }
}

const RUNS_CAP: usize = 2000;
const ROWS_CAP: usize = 100_000;

/// Your runs in a workspace and their rows (RLS: only yours).
pub(crate) async fn read_imports(client: &Client, ws: &str) -> Result<ImportRows, ServerError> {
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
    Ok((runs?, rows?))
}

fn words(e: ServerError) -> String {
    e.to_string()
}

fn status_rows(data: Value) -> Vec<ProjectStatus> {
    let rows = match data {
        Value::Array(rows) => rows,
        _ => Vec::new(),
    };
    let s = |r: &Value, k: &str| r.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    rows.iter()
        .map(|r| ProjectStatus {
            id: s(r, "id"),
            workspace_id: s(r, "workspace_id"),
            project_id: r
                .get("project_id")
                .and_then(Value::as_str)
                .map(str::to_string),
            category: TaskStatusCategory::normalize(&s(r, "category")),
            name: s(r, "name"),
            position: r.get("position").and_then(Value::as_f64).unwrap_or(0.),
            hidden: r.get("hidden").and_then(Value::as_bool).unwrap_or(false),
            created_at: s(r, "created_at"),
            updated_at: s(r, "updated_at"),
        })
        .collect()
}

/// The core run's API over the commands' server.
struct ServerApi<C: CommandServer> {
    server: Rc<C>,
    statuses: Vec<ProjectStatus>,
}

impl<C: CommandServer> ImportApi for ServerApi<C> {
    async fn begin_import(&self, ws: &str, source: &str, label: &str) -> Result<String, String> {
        let op = ImportOp::Begin {
            source: source.into(),
            label: label.into(),
        };
        let row = self.server.import_op(ws, op).await.map_err(words)?;
        Ok(row
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string())
    }

    async fn create_import_project(
        &self,
        ws: &str,
        import_id: &str,
        p: &NewImportProject,
    ) -> Result<NamedProject, String> {
        let mut project = json!({ "id": p.id, "name": p.name });
        if let Some(d) = &p.description {
            project["description"] = json!(d);
        }
        let op = ImportOp::ProjectCreate {
            import_id: import_id.into(),
            project,
        };
        let row = self.server.import_op(ws, op).await.map_err(words)?;
        let get = |k: &str, or: &str| row.get(k).and_then(Value::as_str).unwrap_or(or).to_string();
        Ok(NamedProject {
            id: get("id", &p.id),
            name: get("name", &p.name),
        })
    }

    async fn create_import_section(
        &self,
        ws: &str,
        import_id: &str,
        project_id: &str,
        s: &NamedProject,
    ) -> Result<String, String> {
        let op = ImportOp::SectionCreate {
            import_id: import_id.into(),
            project_id: project_id.into(),
            section: json!({ "id": s.id, "name": s.name }),
        };
        self.server.import_op(ws, op).await.map_err(words)?;
        Ok(s.id.clone())
    }

    async fn create_import_task(
        &self,
        ws: &str,
        import_id: &str,
        task: &Map<String, Value>,
        tags: Option<&[String]>,
    ) -> Result<TaskAnswer, String> {
        let mut with = json!({ "import_id": import_id });
        if let Some(t) = tags.filter(|t| !t.is_empty()) {
            with["tags"] = json!(t);
        }
        let op = ImportOp::TaskCreateWith {
            task: Value::Object(task.clone()),
            with,
        };
        let row = self.server.import_op(ws, op).await.map_err(words)?;
        let action = match row.get("action").and_then(Value::as_str) {
            Some("updated") => TaskAction::Updated,
            Some("existing") => TaskAction::Existing,
            _ => TaskAction::Created,
        };
        let id = row
            .pointer("/task/id")
            .or_else(|| task.get("id"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        Ok(TaskAnswer { action, id })
    }

    async fn finish_import(&self, ws: &str, import_id: &str) -> Result<ImportCounts, String> {
        let r = self
            .server
            .import_op(
                ws,
                ImportOp::Finish {
                    import_id: import_id.into(),
                },
            )
            .await
            .map_err(words)?;
        let n = |k: &str| r.get(k).and_then(Value::as_u64).unwrap_or(0) as usize;
        Ok(ImportCounts {
            tasks_created: n("tasks_created"),
            tasks_updated: n("tasks_updated"),
            projects_created: n("projects_created"),
            sections_created: n("sections_created"),
        })
    }

    async fn list_statuses(&self, _ws: &str) -> Result<Vec<ProjectStatus>, String> {
        Ok(self.statuses.clone())
    }

    async fn create_status(
        &self,
        ws: &str,
        project_id: &str,
        category: TaskStatusCategory,
        name: &str,
    ) -> Result<Vec<ProjectStatus>, String> {
        let op = ImportOp::StatusCreate {
            project_id: project_id.into(),
            category,
            name: name.into(),
        };
        Ok(status_rows(
            self.server.import_op(ws, op).await.map_err(words)?,
        ))
    }

    async fn add_comment(&self, ws: &str, task_id: &str, body: &str) -> Result<(), String> {
        let op = ImportOp::Comment {
            task_id: task_id.into(),
            body: body.into(),
        };
        self.server
            .import_op(ws, op)
            .await
            .map(|_| ())
            .map_err(words)
    }
}

/// A run in flight: stop it between tasks, or read how far it is.
#[derive(Clone, Default)]
pub struct ImportHandle {
    pub stop: Rc<Cell<bool>>,
    /// (done, total).
    pub progress: Rc<Cell<(usize, usize)>>,
    /// The outcome, once it's in.
    pub outcome: Rc<RefCell<Option<ImportOutcome>>>,
    /// What Undo said once the run was undone (from the toast or the dialog): the dialog's Done
    /// step shows it (`TaskImportDialog::undone`) instead of offering Undo again.
    pub undone: Rc<RefCell<Option<String>>>,
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// What's in the workspace now, as the run reads it (live projects, every task you can see).
    pub fn import_context(&self) -> ImportContext {
        let ctx = &self.0;
        let snap = ctx.store.snapshot();
        let projects = snap
            .buckets
            .iter()
            .filter(|b| !b.is_system && b.deleted_at.is_none() && b.archived_at.is_none())
            .map(|b| NamedProject {
                id: b.id.clone(),
                name: b.name.clone(),
            })
            .collect();
        let tasks = snap
            .tasks
            .iter()
            .chain(snap.archived_tasks.iter())
            .map(|t| ContextTask {
                id: t.id.clone(),
                bucket_id: t.bucket_id.clone(),
                parent_id: t.parent_id.clone(),
                position: t.position.clone(),
                creator_id: t.creator_id.clone(),
                imported_from: t.imported_from.clone().flatten(),
                section_id: t.section_id.clone().flatten(),
            })
            .collect();
        ImportContext {
            workspace_id: ctx.ws.clone(),
            user_id: ctx.user_id.clone(),
            projects,
            sections: snap.sections.as_ref().clone(),
            tasks,
        }
    }

    /// Start a run of a chosen plan: the handle, and the run itself for the app to spawn where it
    /// outlives the dialog. It reads what's here once more as it starts (the preview may be
    /// minutes old), lands what it made, and offers Undo of the whole run.
    pub fn start_import(
        &self,
        plan: ImportPlan,
        people: ImportPeople,
        new_id: Box<dyn FnMut() -> String>,
        mut on_progress: Option<Box<dyn FnMut(usize, usize)>>,
    ) -> (ImportHandle, LocalBoxFuture<'static, ImportOutcome>) {
        let handle = ImportHandle::default();
        let (me, h) = (self.clone(), handle.clone());
        let run = async move {
            let ctx = &me.0;
            if ctx.edit_blocked() {
                return Err(NO_EDIT.to_string());
            }
            let here = me.import_context();
            let resolved = resolve_plan(plan, &here);
            let total = resolved.plan.projects.iter().map(|p| p.tasks.len()).sum();
            h.progress.set((0, total));
            let api = ServerApi {
                server: ctx.server.clone(),
                statuses: ctx.store.snapshot().statuses.as_ref().clone(),
            };
            let progress = h.progress.clone();
            let opts = RunOptions {
                assign_nobody_to_me: people.assign_nobody_to_me,
                assignee_of: people.assignee_of,
                on_progress: Some(Box::new(move |done, all| {
                    progress.set((done, all));
                    if let Some(f) = on_progress.as_mut() {
                        f(done, all);
                    }
                })),
                stop: Some(h.stop.clone()),
                new_id,
            };
            let outcome = run_import(&api, &resolved, &here, opts).await;
            ctx.store.sync_now().await;
            match &outcome {
                Ok(done) => {
                    let mut names: Vec<String> =
                        done.projects.iter().map(|p| p.name.clone()).collect();
                    names.extend(resolved.targets.iter().filter_map(|t| match t {
                        ProjectTarget::Existing { name, .. } => Some(name.clone()),
                        ProjectTarget::New => None,
                    }));
                    let label = done_lines(done, &names).remove(0);
                    let (again, id, undone) =
                        (me.clone(), done.import_id.clone(), h.undone.clone());
                    ctx.notifier.undo_toast(
                        &label,
                        Box::new(move || {
                            async move {
                                if let Some(said) = again.undo_import(&id).await {
                                    *undone.borrow_mut() = Some(said);
                                }
                            }
                            .boxed_local()
                        }),
                    );
                }
                Err(why) => ctx.say(Toast::error(why.clone())),
            }
            *h.outcome.borrow_mut() = Some(outcome.clone());
            outcome
        }
        .boxed_local();
        (handle, run)
    }

    /// "Undo this import": the whole run's tasks to Recently deleted (those changed since stay).
    /// The sentence it said, or None when it didn't go through (said). Once undone, a second Undo
    /// of the same run answers the same sentence and sends nothing.
    pub async fn undo_import(&self, import_id: &str) -> Option<String> {
        let ctx = &self.0;
        if let Some(said) = ctx.undone_imports.borrow().get(import_id) {
            return Some(said.clone());
        }
        if ctx.edit_blocked() {
            return None;
        }
        match ctx
            .server
            .import_op(
                &ctx.ws,
                ImportOp::Undo {
                    import_id: import_id.into(),
                },
            )
            .await
        {
            Ok(row) => {
                ctx.store.sync_now().await;
                let said = undone_sentence(&UndoCounts::from_row(&row));
                ctx.undone_imports
                    .borrow_mut()
                    .insert(import_id.to_string(), said.clone());
                ctx.say(Toast::info(said.clone()));
                Some(said)
            }
            Err(ServerError::Network) => {
                ctx.failed(&ServerError::Network, "");
                None
            }
            Err(e) => {
                ctx.say(Toast::error("Couldn’t undo the import").with_description(e.to_string()));
                None
            }
        }
    }

    /// Your earlier runs here, newest first (eight, as the pick step lists them); empty when
    /// they can't be read.
    pub async fn list_imports(&self) -> Vec<PastImport> {
        let ctx = &self.0;
        match ctx.server.list_imports(&ctx.ws).await {
            Ok((runs, rows)) => past_imports(&runs, &rows, 8),
            Err(_) => Vec::new(),
        }
    }
}
