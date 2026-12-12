//! What each key means in each Tasks scope, independent of how it reaches us. In GPUI these were
//! `actions!` bound by the app's registry (`moduo_app::hotkeys`, NF-28) in key contexts; on Rune
//! the focused surface's `.on_key` handler asks [`key_action`] what the event means in its scopes
//! (narrowest first) and hands the [`TaskKey`] to [`crate::TasksUi::key`], which returns whether
//! it was handled (false: let it bubble). The table [`BINDINGS`] is the one list: the shortcuts
//! sheet, tooltips and the router read it.
//!
//! The traps this file exists for:
//!   - **Modified keys aren't the List's** (`docs/decisions/tasks.md`, TV-Q1): only bare keys bind
//!     here; ⌘/Ctrl/Alt combos stay the app's and the OS's, save the few listed.
//!   - **A field or a menu keeps its keys**: no binding here fires from a text field unless it is
//!     marked `in_inputs` (⌘N); a menu handles its own arrows and Esc before they bubble.
//!   - Keys that change data (NT-17): Space and x toggle done, e edits the title in place, ⌘⌫ and
//!     ⌘⌦ delete. They act on the cursor's task and only with edit rights; the multi-selection's
//!     (NT-31): ⇧J ⇧K extend, ⌘A selects the view, a bare ⌫ deletes the selection and i assigns
//!     it to me (`use-bulk-actions.tsx` :213).
//!   - **The narrowest scope wins**: the Timeline's t and d beat the List's; the Board's ⌥⇧←/→
//!     beat Upcoming's week moves.

use moduo_ui::rune::{Chord, KeyEvent};

/// Where a binding is live. A surface lists its scopes narrowest first.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum KeyScope {
    /// The List (and the centre around it, while focus is in it).
    Tasks,
    /// The Board, inside `Tasks`.
    Board,
    /// The Focus screen.
    Focus,
    /// The Timeline, inside `Tasks`: its letters beat the List's.
    Timeline,
    /// The full-page task.
    TaskPage,
}

/// What a key means.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum TaskKey {
    // The List (`Tasks` scope).
    CursorNext,
    CursorPrev,
    ClearCursor,
    ToggleDone,
    EditTitle,
    DeleteTask,
    ExpandRow,
    CollapseRow,
    OpenStatus,
    OpenProject,
    OpenSchedule,
    OpenDue,
    Nest,
    Unnest,
    Capture,
    NewTask,
    FocusSearch,
    OpenFilter,
    ExtendNext,
    ExtendPrev,
    SelectAll,
    BulkDelete,
    AssignToMe,
    MoveUp,
    MoveDown,
    DayLater,
    DayEarlier,
    WeekLater,
    WeekEarlier,
    TriageAccept,
    TriageDecline,
    TriageDuplicate,
    TriageSnooze,
    ToggleQueue,
    OpenTask,
    FocusOn,
    // The Board.
    MoveLeft,
    MoveRight,
    // The Focus screen.
    FocusEnter,
    FocusDecline,
    FocusCapture,
    FocusSkip,
    FocusHandOff,
    FocusPromote,
    // The full page.
    ClosePage,
    PagePrev,
    PageNext,
    // The Timeline (`timeline-keys.ts`, NT-46/47).
    TimelineNext,
    TimelinePrev,
    TimelineFold,
    TimelineUnfold,
    TimelineOpen,
    TimelineToggle,
    TimelineToday,
    TimelineZoomIn,
    TimelineZoomOut,
    TimelineNameColumn,
    TimelineClear,
    TimelineFit,
    TimelineSelectAll,
    TimelineLate,
    TimelineShiftEarlier,
    TimelineShiftLater,
    TimelineShiftEarlierWeek,
    TimelineShiftLaterWeek,
    TimelineDate,
    TimelineClearDate,
    TimelineExtendNext,
    TimelineExtendPrev,
}

/// One shortcut: its id, scope, label, chords (Rune's syntax, `mod` is ⌘ on macOS) and action.
#[derive(Clone, Copy, Debug)]
pub struct Binding {
    pub id: &'static str,
    pub scope: KeyScope,
    pub label: &'static str,
    pub keys: &'static [&'static str],
    pub action: TaskKey,
    /// Fires from a text field too. Off by default.
    pub in_inputs: bool,
}

const fn b(
    id: &'static str,
    scope: KeyScope,
    label: &'static str,
    keys: &'static [&'static str],
    action: TaskKey,
) -> Binding {
    Binding {
        id,
        scope,
        label,
        keys,
        action,
        in_inputs: false,
    }
}

use KeyScope::{Board, Focus, TaskPage, Tasks, Timeline};
use TaskKey as K;

/// Every Tasks shortcut, as the app's registry listed them.
pub const BINDINGS: &[Binding] = &[
    b(
        "tasks.next",
        Tasks,
        "Next task",
        &["down", "j"],
        K::CursorNext,
    ),
    b(
        "tasks.prev",
        Tasks,
        "Previous task",
        &["up", "k"],
        K::CursorPrev,
    ),
    b(
        "tasks.clear",
        Tasks,
        "Clear the selection",
        &["escape"],
        K::ClearCursor,
    ),
    b(
        "tasks.toggle-done",
        Tasks,
        "Mark done or not done",
        &["space", "x"],
        K::ToggleDone,
    ),
    b("tasks.edit", Tasks, "Rename", &["e"], K::EditTitle),
    b(
        "tasks.delete",
        Tasks,
        "Delete",
        &["mod+backspace", "mod+delete"],
        K::DeleteTask,
    ),
    b(
        "tasks.expand",
        Tasks,
        "Show subtasks",
        &["right"],
        K::ExpandRow,
    ),
    b(
        "tasks.collapse",
        Tasks,
        "Hide subtasks, or go to the parent",
        &["left"],
        K::CollapseRow,
    ),
    b(
        "tasks.status",
        Tasks,
        "Change status",
        &["shift+s"],
        K::OpenStatus,
    ),
    b(
        "tasks.project",
        Tasks,
        "Move to project",
        &["b"],
        K::OpenProject,
    ),
    b("tasks.schedule", Tasks, "Schedule", &["s"], K::OpenSchedule),
    b("tasks.due", Tasks, "Set due date", &["d"], K::OpenDue),
    b(
        "tasks.nest",
        Tasks,
        "Nest under the task above",
        &["shift+."],
        K::Nest,
    ),
    b(
        "tasks.unnest",
        Tasks,
        "Move to the top level",
        &["shift+,"],
        K::Unnest,
    ),
    b("tasks.capture", Tasks, "New task here", &["c"], K::Capture),
    Binding {
        in_inputs: true,
        ..b("tasks.new", Tasks, "New task", &["mod+n"], K::NewTask)
    },
    b("tasks.search", Tasks, "Search", &["/"], K::FocusSearch),
    b("tasks.filter", Tasks, "Filter", &["f"], K::OpenFilter),
    b(
        "tasks.extend_next",
        Tasks,
        "Extend the selection down",
        &["shift+j", "shift+down"],
        K::ExtendNext,
    ),
    b(
        "tasks.extend_prev",
        Tasks,
        "Extend the selection up",
        &["shift+k", "shift+up"],
        K::ExtendPrev,
    ),
    b(
        "tasks.select_all",
        Tasks,
        "Select every task shown",
        &["mod+a"],
        K::SelectAll,
    ),
    b(
        "tasks.bulk_delete",
        Tasks,
        "Delete the selected tasks",
        &["backspace", "delete"],
        K::BulkDelete,
    ),
    b(
        "tasks.assign_me",
        Tasks,
        "Assign to me",
        &["i"],
        K::AssignToMe,
    ),
    b(
        "tasks.move_up",
        Tasks,
        "Move up",
        &["alt+shift+up"],
        K::MoveUp,
    ),
    b(
        "tasks.move_down",
        Tasks,
        "Move down",
        &["alt+shift+down"],
        K::MoveDown,
    ),
    b(
        "tasks.day_later",
        Tasks,
        "A day later (Upcoming)",
        &["alt+right"],
        K::DayLater,
    ),
    b(
        "tasks.day_earlier",
        Tasks,
        "A day earlier (Upcoming)",
        &["alt+left"],
        K::DayEarlier,
    ),
    b(
        "tasks.week_later",
        Tasks,
        "A week later (Upcoming)",
        &["alt+shift+right"],
        K::WeekLater,
    ),
    b(
        "tasks.week_earlier",
        Tasks,
        "A week earlier (Upcoming)",
        &["alt+shift+left"],
        K::WeekEarlier,
    ),
    b(
        "tasks.triage_accept",
        Tasks,
        "Accept (Inbox)",
        &["1"],
        K::TriageAccept,
    ),
    b(
        "tasks.triage_decline",
        Tasks,
        "Decline (Inbox)",
        &["2"],
        K::TriageDecline,
    ),
    b(
        "tasks.triage_duplicate",
        Tasks,
        "Duplicate of… (Inbox)",
        &["3"],
        K::TriageDuplicate,
    ),
    b(
        "tasks.triage_snooze",
        Tasks,
        "Snooze (Inbox)",
        &["h"],
        K::TriageSnooze,
    ),
    b(
        "tasks.board_move_left",
        Board,
        "Move to the column before",
        &["alt+shift+left"],
        K::MoveLeft,
    ),
    b(
        "tasks.board_move_right",
        Board,
        "Move to the next column",
        &["alt+shift+right"],
        K::MoveRight,
    ),
    b(
        "tasks.toggle_queue",
        Tasks,
        "Add to or remove from Focus",
        &["q"],
        K::ToggleQueue,
    ),
    b(
        "tasks.focus_on",
        Tasks,
        "Focus on this",
        &["shift+f"],
        K::FocusOn,
    ),
    b(
        "tasks.open",
        Tasks,
        "Open the task",
        &["enter"],
        K::OpenTask,
    ),
    // The full-page task (NT-55; `registry.ts` :127-129).
    b(
        "task-page.close",
        TaskPage,
        "Back to the list",
        &["escape", "mod+["],
        K::ClosePage,
    ),
    b(
        "task-page.prev",
        TaskPage,
        "Previous task",
        &["up", "k"],
        K::PagePrev,
    ),
    b(
        "task-page.next",
        TaskPage,
        "Next task",
        &["down", "j"],
        K::PageNext,
    ),
    b(
        "focus.enter",
        Focus,
        "Done · take the offer",
        &["enter"],
        K::FocusEnter,
    ),
    b(
        "focus.decline",
        Focus,
        "Decline the offer",
        &["escape"],
        K::FocusDecline,
    ),
    b("focus.capture", Focus, "Capture", &["c"], K::FocusCapture),
    b("focus.skip", Focus, "Skip", &["s"], K::FocusSkip),
    b("focus.hand-off", Focus, "Hand off", &["w"], K::FocusHandOff),
    b(
        "focus.promote",
        Focus,
        "Make it the Now card",
        &["shift+f"],
        K::FocusPromote,
    ),
    // The Timeline (NT-53; `timeline-keys.ts`).
    b(
        "timeline.next",
        Timeline,
        "Next row",
        &["j", "down"],
        K::TimelineNext,
    ),
    b(
        "timeline.prev",
        Timeline,
        "Previous row",
        &["k", "up"],
        K::TimelinePrev,
    ),
    b(
        "timeline.fold",
        Timeline,
        "Fold the row",
        &["left"],
        K::TimelineFold,
    ),
    b(
        "timeline.unfold",
        Timeline,
        "Open the row",
        &["right"],
        K::TimelineUnfold,
    ),
    b(
        "timeline.open",
        Timeline,
        "Open the task",
        &["enter"],
        K::TimelineOpen,
    ),
    b(
        "timeline.toggle",
        Timeline,
        "Add to or take from the selection",
        &["space"],
        K::TimelineToggle,
    ),
    b(
        "timeline.today",
        Timeline,
        "Go to today",
        &["t"],
        K::TimelineToday,
    ),
    b(
        "timeline.zoom-in",
        Timeline,
        "Zoom in",
        &["=", "shift+="],
        K::TimelineZoomIn,
    ),
    b(
        "timeline.zoom-out",
        Timeline,
        "Zoom out",
        &["-", "shift+-"],
        K::TimelineZoomOut,
    ),
    b(
        "timeline.name-column",
        Timeline,
        "Show or hide the names",
        &["shift+["],
        K::TimelineNameColumn,
    ),
    b(
        "timeline.clear",
        Timeline,
        "Clear the selection",
        &["escape"],
        K::TimelineClear,
    ),
    b(
        "timeline.fit",
        Timeline,
        "Fit every date in view",
        &["shift+t"],
        K::TimelineFit,
    ),
    b(
        "timeline.select-all",
        Timeline,
        "Select every task",
        &["mod+a"],
        K::TimelineSelectAll,
    ),
    b(
        "timeline.late",
        Timeline,
        "Select the late tasks",
        &["shift+l"],
        K::TimelineLate,
    ),
    b(
        "timeline.shift-earlier",
        Timeline,
        "A day earlier",
        &["alt+left"],
        K::TimelineShiftEarlier,
    ),
    b(
        "timeline.shift-later",
        Timeline,
        "A day later",
        &["alt+right"],
        K::TimelineShiftLater,
    ),
    b(
        "timeline.shift-earlier-week",
        Timeline,
        "A week earlier",
        &["alt+shift+left"],
        K::TimelineShiftEarlierWeek,
    ),
    b(
        "timeline.shift-later-week",
        Timeline,
        "A week later",
        &["alt+shift+right"],
        K::TimelineShiftLaterWeek,
    ),
    b(
        "timeline.date",
        Timeline,
        "Set the date",
        &["d"],
        K::TimelineDate,
    ),
    b(
        "timeline.clear-date",
        Timeline,
        "Clear the date",
        &["shift+d"],
        K::TimelineClearDate,
    ),
    b(
        "timeline.extend-next",
        Timeline,
        "Extend the selection down",
        &["shift+down"],
        K::TimelineExtendNext,
    ),
    b(
        "timeline.extend-prev",
        Timeline,
        "Extend the selection up",
        &["shift+up"],
        K::TimelineExtendPrev,
    ),
];

/// The binding with this id (the shortcuts sheet, a tooltip).
pub fn binding(id: &str) -> Option<&'static Binding> {
    BINDINGS.iter().find(|b| b.id == id)
}

/// The binding for an action in a scope (its first chord is the one a tooltip shows).
pub fn binding_of(action: TaskKey) -> Option<&'static Binding> {
    BINDINGS.iter().find(|b| b.action == action)
}

/// Whether a key event is one of a binding's chords.
pub fn matches(binding: &Binding, ev: &KeyEvent) -> bool {
    binding
        .keys
        .iter()
        .filter_map(|k| Chord::parse(k).ok())
        .any(|c| c.matches(ev))
}

/// What a key event means in these scopes, narrowest first. `in_field`: focus is in a text
/// field, where only `in_inputs` bindings fire.
pub fn key_action(scopes: &[KeyScope], ev: &KeyEvent, in_field: bool) -> Option<TaskKey> {
    scopes.iter().find_map(|scope| {
        BINDINGS
            .iter()
            .filter(|b| b.scope == *scope && (b.in_inputs || !in_field))
            .find(|b| matches(b, ev))
            .map(|b| b.action)
    })
}

/// The scope a key belongs to (a key never sits in two).
pub fn scope_of(action: TaskKey) -> KeyScope {
    binding_of(action).map_or(Tasks, |b| b.scope)
}

/// The scopes the List's container sets, narrowest first.
pub const LIST_SCOPES: &[KeyScope] = &[Tasks];
/// The Board's: its own, then the List's.
pub const BOARD_SCOPES: &[KeyScope] = &[Board, Tasks];
/// The Timeline's: its own, then the List's.
pub const TIMELINE_SCOPES: &[KeyScope] = &[Timeline, Tasks];
/// The Focus screen's.
pub const FOCUS_SCOPES: &[KeyScope] = &[Focus];
/// The full page's: its own, then the List's (its writes act on the page's task).
pub const PAGE_SCOPES: &[KeyScope] = &[TaskPage];
