//! Writing a plan through the import engine (`run.ts`; TV-D16's engine, the same one MCP imports
//! use): `imports_op_begin` → the run's projects and sections (recorded for Undo) → the statuses a
//! project needs → each task through `tasks_op_create_with` with its key and tags → comments →
//! `imports_op_finish`. Every write is an op under the person's own rights; what the server refuses
//! is counted, never named as made.
//!
//! Re-running the same file finds what the last run made (your own live tasks with those keys) and
//! updates them in place; where a task lives and its status, assignee and comments stay as they are.
//! Nothing is ever duplicated.
//!
//! Plain functions over a small async API (`ImportApi`), so tests drive them with a fake. One
//! difference from the web app: tasks go one at a time (the web app sends six at once); the order
//! and every answer are the same.

use std::cell::Cell;
use std::collections::HashMap;
use std::future::Future;
use std::rc::Rc;

use moduo_contracts::model::{ImportedFrom, ProjectStatus, Section};
use moduo_contracts::vocab::TaskStatusCategory;
use serde_json::{Map, Value};

use super::plan::{plan_tasks, ImportPlan, PlanComment};
pub use super::run_tasks::run_import;
use super::sources::source_label;

/// What the server answered for one task.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TaskAction {
    Created,
    Updated,
    Existing,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TaskAnswer {
    pub action: TaskAction,
    pub id: String,
}

/// A project or section by id and name.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct NamedProject {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NewImportProject {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
}

/// The server's own count of what a run made (`imports_op_finish`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct ImportCounts {
    pub tasks_created: usize,
    pub tasks_updated: usize,
    pub projects_created: usize,
    pub sections_created: usize,
}

/// What the run needs from the server. Every error is the server's words.
pub trait ImportApi {
    /// `imports_op_begin`: the run's id.
    fn begin_import(
        &self,
        ws: &str,
        source: &str,
        label: &str,
    ) -> impl Future<Output = Result<String, String>>;
    /// `imports_op_project_create`: the project as the server named it.
    fn create_import_project(
        &self,
        ws: &str,
        import_id: &str,
        project: &NewImportProject,
    ) -> impl Future<Output = Result<NamedProject, String>>;
    /// `imports_op_section_create`: the section's id.
    fn create_import_section(
        &self,
        ws: &str,
        import_id: &str,
        project_id: &str,
        section: &NamedProject,
    ) -> impl Future<Output = Result<String, String>>;
    /// `tasks_op_create_with`: a key you already used on a live task of yours updates that task.
    fn create_import_task(
        &self,
        ws: &str,
        import_id: &str,
        task: &Map<String, Value>,
        tags: Option<&[String]>,
    ) -> impl Future<Output = Result<TaskAnswer, String>>;
    /// `imports_op_finish`.
    fn finish_import(
        &self,
        ws: &str,
        import_id: &str,
    ) -> impl Future<Output = Result<ImportCounts, String>>;
    /// Every status in the workspace.
    fn list_statuses(&self, ws: &str) -> impl Future<Output = Result<Vec<ProjectStatus>, String>>;
    /// `project_statuses_op_create`: the project's statuses after it.
    fn create_status(
        &self,
        ws: &str,
        project_id: &str,
        category: TaskStatusCategory,
        name: &str,
    ) -> impl Future<Output = Result<Vec<ProjectStatus>, String>>;
    /// `comments_op_add` on a task.
    fn add_comment(
        &self,
        ws: &str,
        task_id: &str,
        body: &str,
    ) -> impl Future<Output = Result<(), String>>;
}

/// A task already here, as the run needs it.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct ContextTask {
    pub id: String,
    pub bucket_id: String,
    pub parent_id: Option<String>,
    pub position: String,
    pub creator_id: String,
    pub imported_from: Option<ImportedFrom>,
    pub section_id: Option<String>,
}

/// What's already in the workspace, from the store.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct ImportContext {
    pub workspace_id: String,
    pub user_id: String,
    /// Live projects you can add tasks to (archived ones left out).
    pub projects: Vec<NamedProject>,
    pub sections: Vec<Section>,
    pub tasks: Vec<ContextTask>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ProjectTarget {
    New,
    /// A re-run: the project the last run's tasks are in.
    Existing {
        project_id: String,
        name: String,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExistingTask {
    pub id: String,
    pub bucket_id: String,
    pub section_id: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct ResolvedCounts {
    pub new_tasks: usize,
    pub updated_tasks: usize,
    pub new_projects: usize,
    /// New tasks with no assignee in the export.
    pub nobody_on_it: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ResolvedPlan {
    pub plan: ImportPlan,
    pub targets: Vec<ProjectTarget>,
    /// Plan key → your live task with that key (a re-run updates it).
    pub existing: HashMap<String, ExistingTask>,
    pub counts: ResolvedCounts,
}

/// How the plan meets what's there: which tasks are new, which projects reused.
pub fn resolve_plan(plan: ImportPlan, ctx: &ImportContext) -> ResolvedPlan {
    let source = plan.source.as_str();
    let mut mine: HashMap<String, ExistingTask> = HashMap::new();
    for t in &ctx.tasks {
        let Some(from) = t.imported_from.as_ref().filter(|f| f.source == source) else {
            continue;
        };
        if t.creator_id != ctx.user_id {
            continue;
        }
        mine.insert(
            from.key.clone(),
            ExistingTask {
                id: t.id.clone(),
                bucket_id: t.bucket_id.clone(),
                section_id: t.section_id.clone(),
            },
        );
    }
    let mut existing = HashMap::new();
    let mut targets = Vec::new();
    let mut counts = ResolvedCounts::default();
    for project in &plan.projects {
        let mut tally: Vec<(String, usize)> = Vec::new();
        for t in &project.tasks {
            if let Some(found) = mine.get(&t.key) {
                existing.insert(t.key.clone(), found.clone());
                counts.updated_tasks += 1;
                if ctx.projects.iter().any(|p| p.id == found.bucket_id) {
                    match tally.iter_mut().find(|(id, _)| *id == found.bucket_id) {
                        Some(e) => e.1 += 1,
                        None => tally.push((found.bucket_id.clone(), 1)),
                    }
                }
            } else {
                counts.new_tasks += 1;
                // Only a new task takes an assignee (a re-run keeps who's on it).
                if t.assignee.is_none() {
                    counts.nobody_on_it += 1;
                }
            }
        }
        let best = tally.iter().fold(None::<&(String, usize)>, |b, e| match b {
            Some(b) if b.1 >= e.1 => Some(b),
            _ => Some(e),
        });
        let reused = best.and_then(|(id, _)| ctx.projects.iter().find(|p| &p.id == id));
        targets.push(match reused {
            Some(p) => ProjectTarget::Existing {
                project_id: p.id.clone(),
                name: p.name.clone(),
            },
            None => ProjectTarget::New,
        });
    }
    counts.new_projects = targets.iter().filter(|t| **t == ProjectTarget::New).count();
    ResolvedPlan {
        plan,
        targets,
        existing,
        counts,
    }
}

/// The preview's picks for the people in the file.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct ImportPeople {
    /// Tasks nobody is on in the export go to you.
    pub assign_nobody_to_me: bool,
    /// Each person (`person_key`) → the member picked, or None (Unassigned).
    pub assignee_of: HashMap<String, Option<String>>,
}

/// How the run goes.
pub struct RunOptions {
    /// Tasks nobody is on in the export go to you (else they stay unassigned).
    pub assign_nobody_to_me: bool,
    /// Each person the file names (`person_key`) → the member picked, or None (Unassigned).
    pub assignee_of: HashMap<String, Option<String>>,
    /// Called after each task: (done, total).
    pub on_progress: Option<Box<dyn FnMut(usize, usize)>>,
    /// Set to stop between tasks (what's done stays, and can be undone).
    pub stop: Option<Rc<Cell<bool>>>,
    /// Mints the ids of what the run makes (a UUID in the app).
    pub new_id: Box<dyn FnMut() -> String>,
}

impl Default for RunOptions {
    fn default() -> Self {
        let n = Rc::new(Cell::new(0u64));
        Self {
            assign_nobody_to_me: false,
            assignee_of: HashMap::new(),
            on_progress: None,
            stop: None,
            new_id: Box::new(move || {
                n.set(n.get() + 1);
                format!("import-{}", n.get())
            }),
        }
    }
}

/// A run that began: what it made, refused and left.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct ImportDone {
    pub import_id: String,
    /// The server's own count of what the run made (what you can see).
    pub made: ImportCounts,
    /// Projects this run made, as the server named them.
    pub projects: Vec<NamedProject>,
    pub failed: usize,
    /// The first refusal, in the server's words.
    pub first_error: Option<String>,
    /// Tasks made without their tags (you can't make tags here).
    pub tags_left_off: usize,
    pub comments: usize,
    pub comments_failed: usize,
    pub unassigned: usize,
    /// Tasks the app took for new that the server matched to an earlier import of yours.
    pub matched_earlier: usize,
    /// The server's count couldn't be read (the tasks landed; Undo works).
    pub counts_unknown: bool,
    pub stopped: bool,
}

/// The run's outcome: Err with why it couldn't begin.
pub type ImportOutcome = Result<ImportDone, String>;

const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/// "Riley · in Trello · Oct 6, 2026\nOption two."
pub fn comment_body(c: &PlanComment, source: super::sources::ImportSource) -> String {
    let when =
        c.on.as_deref()
            .and_then(|d| d.parse::<jiff::civil::Date>().ok())
            .map(|d| {
                format!(
                    "{} {}, {}",
                    MONTHS[(d.month() - 1) as usize],
                    d.day(),
                    d.year()
                )
            });
    let source_part = format!("in {}", source_label(source));
    let head: Vec<&str> = [
        c.author.as_deref(),
        Some(source_part.as_str()),
        when.as_deref(),
    ]
    .into_iter()
    .flatten()
    .collect();
    format!("{}\n{}", head.join(" · "), c.text)
}

/// Tasks in a plan.
pub fn plan_total(plan: &ImportPlan) -> usize {
    plan_tasks(plan).len()
}
