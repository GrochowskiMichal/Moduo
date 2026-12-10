//! What comes back into the views from outside a handler: answers to read intents and the
//! progress of background work, delivered by the app's `AppSpec::poll` (or a `rune::Latest`
//! result) as `tasks.reply(Reply::…)`. In GPUI each of these was a setter the app called on an
//! entity from a spawned task (`set_server_matches`, `set_feed`, `file_picked`, …); here they are
//! data, applied in one place, so a test feeds them like the app does.
//!
//! A surface that needs a new answer adds a variant here and one arm in [`apply`] that calls its
//! own method. Nothing here runs work: parsing an import file, a server search, a report read all
//! run in the app (off the UI thread) and only their results arrive.

use moduo_tasks_core::display::TasksDisplay;
use moduo_tasks_core::folds::FoldChoices;
use moduo_tasks_core::importers::outcome::PastImport;
use moduo_tasks_core::importers::plan::{ImportPlan, Member};
use moduo_tasks_core::importers::run::ImportOutcome;
use moduo_tasks_core::trash::TasksTrash;
use moduo_tasks_store::templates::{Template, TemplateWithBody};

use crate::ui::TasksUi;

/// One answer or report for the views.
#[allow(clippy::large_enum_variant)]
#[derive(Clone, Debug)]
pub enum Reply {
    /// The server's matches for a search (`TasksIntent::ServerSearch`).
    ServerMatches { query: String, ids: Vec<String> },
    /// The remembered folds for a fold key (`TasksIntent::LoadFolds`).
    Folds { key: String, folds: FoldChoices },
    /// The remembered folds for a Board's fold key (`TasksIntent::LoadFolds` with a
    /// `board_fold_key`, `<ws>:<place>:board:<group>`).
    BoardFolds { key: String, folds: FoldChoices },
    /// The remembered Display for a place (`TasksIntent::LoadDisplay`); None: none kept.
    Display {
        place: String,
        display: Option<TasksDisplay>,
    },
    /// This person's Inbox snoozes in this workspace (synced prefs): task id and its snooze.
    Snoozed(Vec<(String, moduo_tasks_core::inbox::InboxSnooze)>),
    /// The workspace's templates (read when Templates opens, and after each change there).
    Templates(Vec<Template>),
    /// One template with its body, for the editor.
    TemplateBody(TemplateWithBody),
    /// Recently deleted (read when the place opens, and after each change there).
    Trash(TasksTrash),
    /// The file the import picker chose, read and parsed off the UI thread by the app
    /// (`import::parse_import`): its name and the plan, or what's wrong with it (too big,
    /// unreadable, not an export).
    ImportFile {
        name: String,
        plan: Result<ImportPlan, String>,
    },
    /// An import run's progress.
    ImportProgress { done: usize, total: usize },
    /// An import run was undone; the toast's words if any.
    ImportUndone(Option<String>),
    /// The reader's own project order (MOD-38), from the synced prefs.
    ProjectOrder(Vec<String>),
    /// The starter template a role answer added (the welcome says where it is).
    StarterTemplate(Option<String>),
    /// An import run finished: its outcome and the names of the projects it made or filled.
    ImportFinished {
        outcome: ImportOutcome,
        names: Vec<String>,
    },
    /// The project overview's reads (`TasksIntent::ReadProjectOverview`): the month's tracked
    /// seconds (None: unreadable), the files on its tasks newest first, and whether the list was cut.
    ProjectOverview {
        project_id: String,
        seconds: Option<i64>,
        files: Vec<crate::project_panel::ProjectFile>,
        partial: bool,
    },
    /// Your earlier imports (`TasksIntent::ReadImports`).
    PastImports(Vec<PastImport>),
    /// The workspace's members as the assignee pickers show them, and your email (the import
    /// preview maps the file's people to them). Unsent: the people in `Ctx` are used.
    ImportMembers {
        members: Vec<Member>,
        email: Option<String>,
    },
    /// A task's time entries as read (`TimeIntent::Read`); None: the read failed.
    TimeEntries {
        task_id: String,
        entries: Option<Vec<moduo_contracts::rows::TaskTimeEntryRow>>,
    },
    /// The timer as read: my open run's task and when its clock began (None: none runs).
    TimeRunning(Option<(String, jiff::Timestamp)>),
    /// The open time report's rows for its period (`TimeIntent::Period`); None: the read failed.
    TimeReport(Option<Vec<moduo_contracts::rows::TimeReportRow>>),
    /// A task's thread for the detail pane (`TasksIntent::FeedRequest`): its trail and comments.
    Feed {
        task_id: String,
        data: crate::detail::FeedData,
    },
    /// The reactions on that task's comments, read with its thread.
    Reactions {
        task_id: String,
        reactions: Vec<crate::detail::Reaction>,
    },
    /// That task's ready files, oldest first, read with its thread.
    Attachments {
        task_id: String,
        files: Vec<crate::detail::Attachment>,
    },
    /// That task's repeat cycles, newest first (`tasks_op_history`), read with its thread.
    History {
        task_id: String,
        cycles: Vec<moduo_tasks_core::repeat_history::TaskCycle>,
    },
    /// The workspace's task key ("MOD", from the workspaces list): the pane's handle.
    TaskKey(Option<String>),
}

/// Applies one reply to the state it answers (the caller flushes).
pub fn apply(t: &mut TasksUi, reply: Reply) {
    let ctx = &t.ctx;
    let out = &mut t.out;
    match reply {
        Reply::ServerMatches { query, ids } => t.list.set_server_matches(&query, ids, ctx),
        Reply::Folds { key, folds } => t.list.set_folds(&key, folds, ctx),
        Reply::BoardFolds { key, folds } => t.board.set_folds(&key, folds),
        Reply::Display { place, display } => {
            if let Some(d) = display {
                t.list.set_display(&place, d, ctx, out);
            }
        }
        Reply::Snoozed(list) => t.list.set_snoozed(list, ctx),
        Reply::Templates(list) => t.templates.set_templates(list, ctx),
        Reply::TemplateBody(body) => t.templates.set_template(body, ctx),
        Reply::Trash(trash) => t.trash.set_trash(trash, ctx),
        Reply::ImportFile { name, plan } => t.import.file_picked(&name, plan, ctx, out),
        Reply::ImportProgress { done, total } => t.import.set_progress(done, total),
        Reply::ImportUndone(said) => t.import.undone(said),
        Reply::ProjectOrder(order) => t.rail.set_order(order, ctx),
        Reply::StarterTemplate(name) => t.dialogs.welcome.set_starter_name(name),
        Reply::ImportFinished { outcome, names } => t.import.finished(outcome, names),
        Reply::PastImports(runs) => t.import.set_past_imports(runs),
        Reply::ProjectOverview {
            project_id,
            seconds,
            files,
            partial,
        } => t.project.set_overview(&project_id, seconds, files, partial),
        Reply::ImportMembers { members, email } => t.import.set_members(members, email, ctx),
        Reply::TimeEntries { task_id, entries } => t.time.set_entries(&task_id, entries),
        Reply::TimeRunning(running) => t.time.set_running(running),
        Reply::TimeReport(rows) => t.time.set_report(rows, ctx),
        Reply::Feed { task_id, data } => t.detail.set_feed(&task_id, data),
        Reply::Reactions { task_id, reactions } => t.detail.set_reactions(&task_id, reactions),
        Reply::Attachments { task_id, files } => t.detail.set_attachments(&task_id, files),
        Reply::History { task_id, cycles } => t.detail.set_history(&task_id, cycles),
        Reply::TaskKey(key) => t.detail.set_task_key(key),
    }
}
