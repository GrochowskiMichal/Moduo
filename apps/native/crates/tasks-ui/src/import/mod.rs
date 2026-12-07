//! "Import tasks…" (NT-50, NT-54; `importers/ui/import-dialog.tsx`, `use-task-import.tsx`,
//! TV-U18): one dialog, four steps.
//!   1. Pick a file — the dialog asks the app to pick one ([`ImportIntent::PickFile`]). Your earlier
//!      imports are listed with "Undo this import".
//!   2. The preview — "12 tasks, 1 project, 3 skipped": each project, the statuses with their
//!      categories to confirm, the people in the file mapped to members, what won't come across,
//!      and the two choices ([`preview`]).
//!   3. Importing — a progress strip and Stop. The run is the app's (`ImportIntent::Run`, the
//!      commands' `start_import`), so closing the dialog never stops it.
//!   4. Done — what the server says it made, what it refused, Undo.
//!
//! **Parsing runs off the UI thread.** GPUI parsed the file's text inside `file_picked`, on the
//! UI thread; a 10 MB export stalled a frame. Here the app reads *and parses* the picked file in
//! the background with [`parse_import`] (the zone is the clock's, [`import_zone`]) and delivers
//! the result as `Reply::ImportFile { name, plan }`; [`ImportState::file_picked`] only takes the
//! plan (or the problem) into the preview. A file too big to read is an `Err` from
//! `size_problem` the app sends the same way.
//!
//! Other answers: `Reply::ImportProgress`, `Reply::ImportFinished`, `Reply::ImportUndone` (also an
//! Undo made from the toast, so Undo is offered once), `Reply::PastImports` (asked with
//! `TasksIntent::ReadImports` when the dialog opens) and `Reply::ImportMembers` (else the members
//! are `Ctx::people`). What's in the workspace (`ImportContext`) is worked out here from the
//! snapshot while the dialog is open.
//!
//! The traps: the preview reads people only from what the member list shows (no lookups), and
//! Undo is offered once.

pub mod preview;

use std::collections::HashMap;

use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::importers::count_words;
use moduo_tasks_core::importers::outcome::{done_lines, failed_line, past_import_line, PastImport};
use moduo_tasks_core::importers::plan::{ImportPlan, Member, IMPORT_MAX_BYTES, IMPORT_MAX_TASKS};
use moduo_tasks_core::importers::read::{read_import_text, size_problem};
use moduo_tasks_core::importers::run::{ContextTask, ImportContext, ImportOutcome, NamedProject};
use moduo_tasks_core::importers::sources::source_label;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::rune::{self, El};

use crate::host::TasksHost;
use crate::intent::{ImportIntent, TasksIntent};
use crate::ui::{Ctx, Out, Surface, TasksUi, UiRequest};

pub use preview::{preview_line, PreviewFacts};

/// Reads and parses a picked file's text into a plan, or says what's wrong. The app runs it off
/// the UI thread and sends the result as `Reply::ImportFile`.
pub fn parse_import(name: &str, text: &str, zone: &str) -> Result<ImportPlan, String> {
    read_import_text(name, text, zone, None)
}

/// A file of `bytes` too big to read: said before reading it (`Reply::ImportFile`'s `Err`).
pub fn too_big(bytes: usize) -> Option<String> {
    size_problem(bytes)
}

/// Time & region's zone: moments in a file land in it.
pub fn import_zone(ctx: &Ctx) -> String {
    ctx.clock
        .now
        .time_zone()
        .iana_name()
        .unwrap_or("UTC")
        .to_string()
}

/// The preview's choices.
#[derive(Clone, Debug, PartialEq)]
pub struct PreviewState {
    pub plan: ImportPlan,
    pub file_name: String,
    pub include_finished: bool,
    pub assign_nobody_to_me: bool,
    pub categories: HashMap<String, HashMap<String, TaskStatusCategory>>,
    /// The importer's own picks, per person in the file (over the suggestions).
    pub picked: HashMap<String, Option<String>>,
}

/// Where the dialog is.
#[derive(Clone, Debug, PartialEq)]
pub enum ImportStep {
    Pick {
        error: Option<String>,
    },
    Preview(Box<PreviewState>),
    Running {
        done: usize,
        total: usize,
    },
    Done {
        lines: Vec<String>,
        failed: Option<String>,
        import_id: String,
        project: Option<String>,
        undone: Option<String>,
        busy: bool,
    },
}

/// The import dialog's state (the old `TaskImportDialog`, plus the app's open flag).
pub struct ImportState {
    /// The dialog is showing. Closing it keeps the step: a run goes on, and reopening shows it.
    pub open: bool,
    pub step: ImportStep,
    /// Your earlier runs, each with its day ("Oct 6").
    pub past: Vec<(PastImport, String)>,
    /// The earlier run being undone.
    pub undoing: Option<String>,
    /// The members the app sent (`Reply::ImportMembers`), and your email.
    members: Option<Vec<Member>>,
    email: Option<String>,
    /// What's in the workspace now (from the snapshot, while open).
    pub context: ImportContext,
    /// The preview's facts, worked out on each change of choices or context.
    pub preview: Option<PreviewFacts>,
}

impl Default for ImportState {
    fn default() -> Self {
        Self {
            open: false,
            step: ImportStep::Pick { error: None },
            past: Vec::new(),
            undoing: None,
            members: None,
            email: None,
            context: ImportContext::default(),
            preview: None,
        }
    }
}

/// "Oct 6" from an ISO time.
pub fn short_day(iso: &str) -> String {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    iso.get(..10)
        .and_then(|d| d.parse::<jiff::civil::Date>().ok())
        .map(|d| format!("{} {}", MONTHS[(d.month() - 1) as usize], d.day()))
        .unwrap_or_default()
}

/// What's in the workspace now, as the run reads it (`TaskCommands::import_context`).
pub fn context_of(snap: &Snapshot) -> ImportContext {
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
        workspace_id: snap.workspace_id.clone(),
        user_id: snap.user_id.clone(),
        projects,
        sections: snap.sections.as_ref().clone(),
        tasks,
    }
}

impl ImportState {
    /// "Import tasks…": the dialog (the one already running, when there is one), with your
    /// earlier imports read again.
    pub fn open(&mut self, ctx: &Ctx, out: &mut Out) {
        self.open = true;
        self.context = context_of(&ctx.snapshot);
        self.refresh(ctx);
        out.push(TasksIntent::ReadImports);
    }

    /// The dialog's close (×, Esc, Done). A run goes on.
    pub fn close(&mut self) {
        self.open = false;
    }

    /// The members the pickers offer: the app's list, else the workspace's people, else you.
    pub fn members(&self, ctx: &Ctx) -> Vec<Member> {
        if let Some(m) = &self.members {
            return m.clone();
        }
        let mut people: Vec<Member> = ctx
            .people
            .iter()
            .map(|(id, name)| Member {
                user_id: id.clone(),
                full_name: name.clone(),
                can_take_tasks: true,
            })
            .collect();
        if people.is_empty() {
            if let Some(u) = ctx.user() {
                people.push(Member {
                    user_id: u.into(),
                    full_name: "You".into(),
                    can_take_tasks: true,
                });
            }
        }
        people.sort_by(|a, b| {
            a.full_name
                .cmp(&b.full_name)
                .then(a.user_id.cmp(&b.user_id))
        });
        people
    }

    pub fn email(&self) -> Option<&str> {
        self.email.as_deref()
    }

    /// The workspace's members and your email (`Reply::ImportMembers`).
    pub fn set_members(&mut self, members: Vec<Member>, email: Option<String>, ctx: &Ctx) {
        self.members = Some(members);
        self.email = email;
        self.refresh(ctx);
    }

    /// Your earlier runs (the commands' `list_imports`).
    pub fn set_past_imports(&mut self, runs: Vec<PastImport>) {
        self.past = runs
            .into_iter()
            .map(|r| {
                let d = short_day(&r.started_at);
                (r, d)
            })
            .collect();
    }

    /// The pick area: ask the app for a file.
    pub fn pick_file(&mut self, out: &mut Out) {
        out.push(TasksIntent::Import(ImportIntent::PickFile));
    }

    /// A file too big to read: said before reading it.
    pub fn file_too_big(&mut self, bytes: usize) {
        self.step = ImportStep::Pick {
            error: size_problem(bytes),
        };
        self.preview = None;
    }

    /// The picked file, parsed off the UI thread: into the preview, or a plain problem.
    pub fn file_picked(
        &mut self,
        name: &str,
        plan: Result<ImportPlan, String>,
        ctx: &Ctx,
        _out: &mut Out,
    ) {
        self.step = match plan {
            Ok(plan) => ImportStep::Preview(Box::new(PreviewState {
                assign_nobody_to_me: plan.source.as_str() == "todoist",
                plan,
                file_name: name.into(),
                include_finished: true,
                categories: HashMap::new(),
                picked: HashMap::new(),
            })),
            Err(message) => ImportStep::Pick {
                error: Some(message),
            },
        };
        self.refresh(ctx);
    }

    /// The preview's facts worked out again.
    pub fn refresh(&mut self, ctx: &Ctx) {
        self.preview = match &self.step {
            ImportStep::Preview(p) => Some(PreviewFacts::of(
                p,
                &self.context,
                &self.members(ctx),
                ctx.user().unwrap_or_default(),
                self.email.as_deref(),
            )),
            _ => None,
        };
    }

    pub(crate) fn preview_state(&mut self) -> Option<&mut PreviewState> {
        match &mut self.step {
            ImportStep::Preview(p) => Some(p),
            _ => None,
        }
    }

    /// "Choose another file".
    pub fn back(&mut self) {
        self.step = ImportStep::Pick { error: None };
        self.preview = None;
    }

    /// "Import N tasks": the chosen plan and the picks go to the app's runner.
    pub fn run(&mut self, out: &mut Out) {
        let Some(f) = &self.preview else {
            return;
        };
        if f.task_count == 0 {
            return;
        }
        out.push(TasksIntent::Import(ImportIntent::Run {
            plan: f.chosen.clone(),
            people: f.people_picks.clone(),
        }));
        self.step = ImportStep::Running {
            done: 0,
            total: f.task_count,
        };
        self.preview = None;
    }

    pub fn set_progress(&mut self, done: usize, total: usize) {
        self.step = ImportStep::Running { done, total };
    }

    /// Stop: the run stops between tasks.
    pub fn stop(&mut self, out: &mut Out) {
        out.push(TasksIntent::Import(ImportIntent::Stop));
    }

    /// The run's outcome. `names`: the projects it made or filled (the server's names).
    pub fn finished(&mut self, outcome: ImportOutcome, names: Vec<String>) {
        self.step = match outcome {
            Ok(done) => ImportStep::Done {
                lines: done_lines(&done, &names),
                failed: failed_line(&done),
                project: done.projects.first().map(|p| p.id.clone()),
                import_id: done.import_id,
                undone: None,
                busy: false,
            },
            Err(message) => ImportStep::Pick {
                error: Some(message),
            },
        };
        self.preview = None;
    }

    /// Done's "Undo this import" (once; "Undoing…" while it runs).
    pub fn undo(&mut self, out: &mut Out) {
        if let ImportStep::Done {
            busy,
            undone,
            import_id,
            ..
        } = &mut self.step
        {
            if *busy || undone.is_some() {
                return;
            }
            *busy = true;
            out.push(TasksIntent::Import(ImportIntent::Undo {
                import_id: import_id.clone(),
            }));
        }
    }

    /// "Undo this import" on an earlier run (one at a time).
    pub fn undo_past(&mut self, import_id: &str, out: &mut Out) {
        if self.undoing.is_some() {
            return;
        }
        let Some((run, _)) = self.past.iter().find(|(r, _)| r.id == import_id) else {
            return;
        };
        if run.undone_at.is_some() {
            return;
        }
        self.undoing = Some(import_id.to_string());
        out.push(TasksIntent::Import(ImportIntent::Undo {
            import_id: import_id.to_string(),
        }));
    }

    /// Undo went through (the sentence it said), or not (None: Undo is offered again).
    pub fn undone(&mut self, said: Option<String>) {
        if let ImportStep::Done { undone, busy, .. } = &mut self.step {
            *busy = false;
            *undone = said;
        }
        if let Some(id) = self.undoing.take() {
            self.past.retain(|(r, _)| r.id != id);
        }
    }

    /// Done's "Open project": the project opens, the dialog closes.
    pub fn open_project(&mut self, out: &mut Out) {
        if let ImportStep::Done {
            project: Some(p),
            undone: None,
            ..
        } = &self.step
        {
            out.request(UiRequest::Pick(p.clone()));
            self.open = false;
        }
    }

    /// The dialog's description under its title.
    pub fn description(&self) -> String {
        match &self.step {
            ImportStep::Preview(p) => format!("From {} · {}", source_label(p.plan.source), p.file_name),
            _ => "Bring a project over from Todoist, Trello, Linear, Jira or Asana. The file is read here; nothing is saved until you press Import.".into(),
        }
    }

    /// The progress line while running ("Imported 1 of 2 tasks…").
    pub fn progress_line(&self) -> Option<String> {
        match self.step {
            ImportStep::Running { done, total } => Some(
                moduo_tasks_core::importers::outcome::progress_line(done, total),
            ),
            _ => None,
        }
    }

    /// Each earlier run's line, and what its right side shows.
    pub fn past_rows(&self) -> Vec<PastRow> {
        let busy = self.undoing.is_some();
        self.past
            .iter()
            .map(|(run, day)| PastRow {
                id: run.id.clone(),
                line: past_import_line(run, day),
                state: if run.undone_at.is_some() {
                    PastState::Undone
                } else if self.undoing.as_deref() == Some(run.id.as_str()) {
                    PastState::Undoing
                } else if busy {
                    PastState::Waiting
                } else {
                    PastState::Undo
                },
            })
            .collect()
    }

    /// Done's Undo button: shown, and its label ("Undo this import" / "Undoing…").
    pub fn undo_label(&self) -> Option<&'static str> {
        match &self.step {
            ImportStep::Done {
                undone: None, busy, ..
            } => Some(if *busy {
                "Undoing…"
            } else {
                "Undo this import"
            }),
            _ => None,
        }
    }
}

/// An earlier run's right side.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PastState {
    Undo,
    Undoing,
    /// Another run is being undone.
    Waiting,
    Undone,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PastRow {
    pub id: String,
    pub line: String,
    pub state: PastState,
}

/// The pick area's small line.
pub fn limits_line() -> String {
    format!(
        "CSV or JSON · up to {} MB · {} tasks at a time",
        IMPORT_MAX_BYTES / (1024 * 1024),
        count_words(IMPORT_MAX_TASKS)
    )
}

/// The pick area's big line.
pub const PICK_LINE: &str = "Drop an export file here, or click to choose";

impl Surface for ImportState {
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        if self.open {
            self.context = context_of(&ctx.snapshot);
            self.refresh(ctx);
        }
    }
}

/// The dialog: its heading, then the step.
pub fn import_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `import_dialog.rs` `impl Render for TaskImportDialog`).
    rune::text("import")
}

/// Step 1: the pick area, an error, the sources, your imports.
pub fn import_pick_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `import_dialog.rs` `fn pick`).
    rune::text("import pick")
}

/// Step 3: the progress strip and Stop.
pub fn import_running_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `import_dialog.rs` `fn running`).
    rune::text("import running")
}

/// Step 4: what was made, what failed, Undo, Open project, Done.
pub fn import_done_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `import_dialog.rs` `fn done`).
    rune::text("import done")
}
