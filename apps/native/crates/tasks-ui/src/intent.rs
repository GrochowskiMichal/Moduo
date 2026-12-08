//! Everything that leaves the Tasks views: one enum, [`TasksIntent`], that the app drains after
//! every handler (`TasksHost::run`). In GPUI each view had its own `on_intent` callback
//! (`OnIntent`, `OnBulk`, `OnRailIntent`, …) that the frame wired to `TasksEngine`; on Rune a view
//! pushes the same payloads here, and the app's one `run` sends each to the stores' thread, a
//! device file, a dialog or the OS. The per-surface enums keep their GPUI names and fields so the
//! app's runners (`tasks_ops::run`, `run_bulk`, `run_drop`, …) port unchanged.
//!
//! The rule (see the crate doc): a change inside `TasksUi` is a method call; a change outside it is
//! an intent. Nothing here holds a closure, so every intent is data a test can compare.

use moduo_contracts::vocab::{ProjectState, TaskStatusCategory, TasksRole, TemplateKind};
use moduo_tasks_core::bulk::BulkChange;
use moduo_tasks_core::display::{TasksDisplay, TasksViewPrefs};
use moduo_tasks_core::drops::RailDropAction;
use moduo_tasks_core::importers::plan::ImportPlan;
use moduo_tasks_core::importers::run::ImportPeople;
use moduo_tasks_core::time_report::ReportPeriod;
use moduo_tasks_core::timeline::drag::SpanEdge;
use moduo_tasks_core::timeline::DaySpan;
use moduo_tasks_core::trash::TrashKind;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::templates::TemplatePatch;
use serde_json::Value;

use crate::edit::TaskEdit;

/// One message from the views to the app. Grouped by the surface that sends it.
#[allow(clippy::large_enum_variant)]
#[derive(Clone, Debug, PartialEq)]
pub enum TasksIntent {
    // ── writes (the stores' thread runs them; their toasts and Undo come back as `Reply`) ──
    /// A row's write: toggle done, rename, delete (NT-17).
    List(ListIntent),
    /// A property change from a picker, the detail pane, quick add (NT-21 on).
    Edit(TaskEdit),
    /// A write on the whole multi-selection (NT-31).
    Bulk(BulkIntent),
    /// A List or Board drop (NT-32, NT-38): one write, one Undo.
    Drop(BulkWrite),
    /// Upcoming's "Move all" and other many-task drops: one Undo for all, said with `label`.
    DropMany {
        writes: Vec<BulkWrite>,
        label: String,
    },
    /// A row dropped on a rail target (a project, My tasks, Focus).
    RailDrop(RailDropAction),
    Rail(RailIntent),
    Inbox(InboxIntent),
    Timeline(TimelineIntent),
    Focus(FocusIntent),
    HandOff(HandOff),
    Time(TimeIntent),
    Template(TemplateIntent),
    Import(ImportIntent),
    View(ViewIntent),
    /// A statuses dialog's write, on this project's statuses (None: the workspace's defaults).
    Status {
        project_id: Option<String>,
        intent: StatusIntent,
    },
    Project(ProjectIntent),
    Relation(RelationIntent),
    Repeat(RepeatIntent),
    Trash(TrashIntent),
    Welcome(WelcomeIntent),
    Export(ExportIntent),
    Triage(TriageIntent),
    Header(HeaderIntent),
    Archive {
        project_id: String,
        answer: ArchiveAnswer,
    },
    /// q: the task in or out of my queue (NT-40).
    ToggleQueue(String),
    /// ⇧F: "Focus on this" (NT-57).
    FocusOn(String),
    /// "+ Add section" on a project grouped by section.
    AddSection {
        project_id: String,
    },

    // ── reads the app answers with a `Reply` ──
    /// A search the server is asked (NT-30): answered with `Reply::ServerMatches`.
    ServerSearch(String),
    /// The task's comments and activity, for the detail pane's feed (NT-26).
    FeedRequest {
        id: String,
        reason: FeedReason,
    },
    /// The remembered folds for this key (`list_fold_key`): answered with `Reply::Folds`.
    LoadFolds {
        key: String,
    },
    /// The remembered Display for this place: answered with `Reply::Display`.
    LoadDisplay {
        place: String,
    },
    /// The workspace's templates (read on demand when Templates opens): `Reply::Templates`.
    ReadTemplates,
    /// Recently deleted (read on demand when the place opens): `Reply::Trash`.
    ReadTrash,
    /// Your earlier imports (`list_imports`, when the import dialog opens): `Reply::PastImports`.
    ReadImports,
    /// The project overview's two server reads (`use-project-overview-data.ts`): the seconds
    /// tracked this month on the project (the time report) and the files on its tasks (the
    /// workspace's attachments list): `Reply::ProjectOverview`.
    ReadProjectOverview {
        project_id: String,
        task_ids: Vec<String>,
    },

    // ── device and synced prefs (the app writes them) ──
    /// The place to reopen on, per person and workspace (`tasks-places.json`).
    RememberPlace(String),
    /// A Display chosen for a place (`tasks-display.json`).
    SaveDisplay {
        place: String,
        display: TasksDisplay,
    },
    /// A fold the person chose, kept under `key` in the synced prefs.
    SaveFold {
        key: String,
        group: String,
        folded: bool,
    },

    // ── the app's own surfaces ──
    /// A toast press: run the Undo (or the action) kept under this id (`tasks_ops::Undos`).
    Undo(u64),
    /// Copy text to the clipboard ("Copy link").
    Copy(String),
}

/// A write the List asks for (NT-17).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ListIntent {
    /// Complete an open task, reopen a done one.
    ToggleDone(String),
    /// The title edited in place, trimmed and changed.
    Rename {
        id: String,
        title: String,
    },
    Delete(String),
}

/// A write on the multi-selection (NT-31).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BulkIntent {
    /// One change on every selected task, in the view's order.
    Change {
        ids: Vec<String>,
        change: BulkChange,
    },
    Delete(Vec<String>),
}

/// The Inbox's triage (NT-37).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum InboxIntent {
    /// File it into a project, assigned to you.
    Accept { id: String, project_id: String },
    /// `hand_back`: someone else's goes back to them with the note; else Won't do.
    Decline {
        id: String,
        note: String,
        hand_back: bool,
    },
    /// Its links move over and its comments are copied to `original_id`, then Won't do.
    Duplicate { id: String, original_id: String },
    /// Out of the list until `until` (a day key) or a comment.
    Snooze { id: String, until: String },
}

/// The rail's writes and dialogs (NT-34, NT-54).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RailIntent {
    CreateProject {
        name: String,
    },
    RenameProject {
        id: String,
        name: String,
    },
    /// A label hue name, None for neutral.
    ColorProject {
        id: String,
        color: Option<String>,
    },
    /// The reader's new order of every project, and the area the dragged one lands in.
    ReorderProject {
        id: String,
        order: Vec<String>,
        area_id: Option<String>,
        area_changed: bool,
    },
    ArchiveProject {
        id: String,
    },
    DeleteProject {
        id: String,
    },
    UnarchiveProject {
        id: String,
    },
    CreateArea {
        name: String,
    },
    RenameArea {
        id: String,
        name: String,
    },
    /// "Duplicate project…": the app opens its dialog.
    DuplicateProject {
        id: String,
    },
    /// "New project from template…": the app opens its dialog.
    NewProjectFromTemplate,
    DeleteArea {
        id: String,
    },
    /// "Import tasks…" (the hairline's ⋯): the app opens its dialog.
    Import,
    /// "New view": the rail opens the name field under the views; the app may follow it.
    NewView,
    /// A project row's +: a new task in that project.
    NewTaskIn {
        id: String,
    },
}

/// What a Timeline band's dates belong to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SpanTarget {
    Project(String),
    Section(String),
}

/// The Timeline's writes (NT-46, NT-47).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TimelineIntent {
    /// Enter: open the task.
    Open(String),
    /// ⌥←/→ (⇧ a week): move these tasks' dates by `days`.
    Shift { task_ids: Vec<String>, days: i64 },
    /// d: pick a date for these tasks.
    Date(Vec<String>),
    /// ⇧D: clear these tasks' dates.
    ClearDate(Vec<String>),
    /// ⇧↓/↑: extend from the cursor, one row down (1) or up (−1).
    Extend(i32),
    /// A point dragged from one day to another (its due date, or its session's day).
    Move {
        task_id: String,
        from: String,
        to: String,
    },
    /// A band moved or resized from an edge: a section's dates, a project's.
    Resize {
        target: SpanTarget,
        edge: SpanEdge,
        from: DaySpan,
        to: DaySpan,
    },
    /// A task from the no-date panel dropped on the track: due on `day` ("2026-10-14").
    DropUndated { task_id: String, day: String },
}

/// The Focus screen's writes (NT-40).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FocusIntent {
    Done {
        id: String,
    },
    /// To the end of my queue.
    Skip {
        id: String,
    },
    Capture,
    HandOff {
        id: String,
    },
    /// "Focus on this": it becomes the Now card.
    Promote {
        id: String,
    },
    Remove {
        id: String,
    },
    /// Right after `after`, or first.
    Reorder {
        id: String,
        after: Option<String>,
    },
    /// Add these to my queue (the empty state's "Add to Focus").
    LineUp {
        ids: Vec<String>,
    },
    /// A subtask on the Now card checked off (or back on).
    Check {
        id: String,
        done: bool,
    },
}

/// A hand-off (`focus_hand_off.rs`): who it now waits on, when to check back, the note.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HandOff {
    pub task_id: String,
    /// Who or what the task now waits on.
    pub target: String,
    /// When to check back (ISO), or None for none.
    pub check_back_at: Option<String>,
    /// Where I left off; becomes a comment on the task (empty: none).
    pub note: String,
}

/// The timer, entries and report (NT-56).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TimeIntent {
    Start {
        task_id: String,
    },
    Stop {
        task_id: String,
    },
    Add {
        task_id: String,
        seconds: i64,
        day: String,
        note: Option<String>,
    },
    /// `was`: the entry's length before (Undo puts it back).
    Edit {
        task_id: String,
        entry_id: String,
        seconds: i64,
        was: i64,
    },
    Remove {
        task_id: String,
        entry_id: String,
        seconds: i64,
    },
    Export {
        csv: String,
        file_name: String,
    },
    /// The report's period changed: the owner reads its rows again.
    Period(ReportPeriod),
    /// Export PDF (React prints the page).
    ExportPdf,
    /// Read the timer again, and with a task its entries (the Tracked row opened; the app also
    /// reads after each time write and once a minute): answered with `Reply::TimeRunning` and
    /// `Reply::TimeEntries`.
    Read {
        task_id: Option<String>,
    },
}

/// Templates (NT-54).
#[derive(Clone, Debug, PartialEq)]
pub enum TemplateIntent {
    Open {
        id: String,
        kind: TemplateKind,
    },
    Use {
        id: String,
        kind: TemplateKind,
    },
    NewProjectFromTemplate,
    Share {
        id: String,
        kind: TemplateKind,
        shared: bool,
    },
    Delete {
        id: String,
        kind: TemplateKind,
    },
    /// "Save as template" on a task or a project.
    SaveAs {
        kind: TemplateKind,
        source_id: String,
        name: String,
    },
    /// A task from a task template. `project_id`: None keeps the template's, Some(None) is the
    /// Inbox.
    ApplyTask {
        template_id: String,
        title: String,
        project_id: Option<Option<String>>,
        date: Option<String>,
    },
    /// A project from a template, or a duplicate of a project.
    CopyProject {
        template_id: Option<String>,
        project_id: Option<String>,
        name: String,
        starts_on: Option<String>,
        keep_people: bool,
    },
    /// The editor's Save: only what changed.
    Save {
        id: String,
        kind: TemplateKind,
        patch: TemplatePatch,
    },
    Close,
}

/// The import dialog (NT-54).
#[derive(Clone, Debug, PartialEq)]
pub enum ImportIntent {
    /// Pick an export file (CSV or JSON); the app answers with `Reply::ImportFile`.
    PickFile,
    /// Run this chosen plan with these picks; progress comes back as `Reply::ImportProgress`.
    Run {
        plan: ImportPlan,
        people: ImportPeople,
    },
    /// Stop the run between tasks.
    Stop,
    /// Undo a whole run (`undo_import`); answered with `Reply::ImportUndone`.
    Undo {
        import_id: String,
    },
    OpenProject(String),
    Close,
}

/// Saved views (NT-54).
#[derive(Clone, Debug, PartialEq)]
pub enum ViewIntent {
    /// Save as view: over this place ("all", "mine", "upcoming" or a project id).
    Create {
        name: String,
        place: String,
        filters: Value,
        display: Value,
    },
    Open {
        selection: String,
    },
    Update {
        id: String,
        filters: Value,
        display: Value,
    },
    Rename {
        id: String,
        name: String,
    },
    Delete {
        id: String,
    },
    /// Move one of your views a place up (`up`) or down.
    Move {
        id: String,
        up: bool,
    },
    /// Put the page's Filter and Display back to what the view stores.
    Reset {
        prefs: TasksViewPrefs,
    },
}

/// A project's statuses dialog (NT-35).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StatusIntent {
    Create {
        category: TaskStatusCategory,
        name: String,
    },
    Rename {
        id: String,
        name: String,
    },
    SetHidden {
        id: String,
        hidden: bool,
    },
    /// After this status (None: first in its category).
    Move {
        id: String,
        after: Option<String>,
    },
    Delete {
        id: String,
    },
    Close,
}

/// The project panel (NT-35).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ProjectIntent {
    SetState {
        project_id: String,
        state: ProjectState,
    },
    EditStatuses {
        project_id: String,
    },
    Triage {
        project_id: String,
    },
    AddSection {
        project_id: String,
        name: String,
    },
    RenameSection {
        id: String,
        name: String,
    },
    DeleteSection {
        id: String,
    },
}

/// Waiting on, blockers and links (NT-25).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RelationIntent {
    AddWaiting {
        task_id: String,
        label: String,
    },
    RemoveWaiting {
        id: String,
    },
    AddBlocker {
        task_id: String,
        blocker_id: String,
    },
    RemoveBlocker {
        task_id: String,
        blocker_id: String,
    },
    /// A task-to-task link through the spine.
    Link {
        task_id: String,
        other_id: String,
    },
}

/// Which occurrences a repeat move touches.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MoveScope {
    ThisOne,
    Series,
}

/// The repeat editor (NT-52).
#[derive(Clone, Debug, PartialEq)]
pub enum RepeatIntent {
    /// The task's rule, or None to stop repeating.
    Set {
        task_id: String,
        rule: Option<Value>,
    },
    MoveOccurrence {
        task_id: String,
        day: String,
        scope: MoveScope,
    },
}

/// Recently deleted (NT-54).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TrashIntent {
    Restore {
        kind: TrashKind,
        id: String,
        label: String,
    },
    /// Asked and answered: delete it forever.
    DeleteForever { kind: TrashKind, id: String },
}

/// The welcome dialog (NT-55).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WelcomeIntent {
    /// The role answer (None: Skip). The owner stores it and opens its first view.
    ChooseRole(Option<TasksRole>),
    /// Close the dialog.
    Close,
}

/// The view's ⋯ export menu (NT-54).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ExportIntent {
    /// Save `csv` as `file_name` ("acme-rebrand.csv").
    Csv { file_name: String, csv: String },
    /// "Save as view…" was picked.
    SaveAsView,
    /// "Time report" was picked, on the project with this id.
    TimeReport(String),
}

/// The drift triage dialog (NT-39).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TriageIntent {
    Reschedule {
        ids: Vec<String>,
        days: i64,
    },
    Archive {
        ids: Vec<String>,
    },
    /// Clear the past scheduled time: the task stays, the drift clears.
    Ignore {
        ids: Vec<String>,
    },
    Close,
}

/// The detail header's actions (NT-20, NT-55).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HeaderIntent {
    /// Add to Focus, or take it out (`queued` says which it is now).
    ToggleFocus { id: String, queued: bool },
    /// ↗ Open full page.
    OpenPage { id: String },
    /// ⤡ Back to the panel (on the full page).
    ClosePage,
    /// ⋯ → Save as template…
    SaveAsTemplate { id: String },
    /// ⋯ → Track time (opens the task's timer and entries).
    TrackTime { id: String },
}

/// The archive-project confirm's answer (`project_confirms.rs`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ArchiveAnswer {
    /// Each open task is marked Won't do.
    WontDo,
    /// The open tasks (with their subtasks) move to this project.
    Move(String),
    /// They stay open where they are.
    Keep,
    Cancel,
}

/// Why the feed is asked for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FeedReason {
    /// The pane opened on the task.
    Opened,
    /// The store saw a comment of this task change.
    Changed,
}
