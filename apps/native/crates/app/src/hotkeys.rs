//! The shortcut registry (`lib/hotkeys/registry.ts`, `use-app-hotkeys.ts`, `lib/shortcuts.ts`):
//! one table of bindings, each with its scope, label and keys. A scope is a key context on the view
//! that owns it, so GPUI's dispatch from the focused element outward makes the narrowest scope win
//! and a handled action stop there. A binding not marked for fields leaves out every text field
//! (`!Input`), so typing never fires it. The shortcuts sheet and tooltips read the same table.
//!
//! macOS keeps ⌘H, ⌘M, ⌘Q and ⌃⌘F for the menu bar (NF-29). Module scopes arrive with their modules:
//! Tasks' (NT-15) binds the List's movement keys, whose actions live in `moduo_tasks_ui::keys`;
//! the Timeline's (NT-53) sit in their own context inside it, so its t and d win over the List's.

use moduo_ui::gpui::{self, actions, App, KeyBinding};

actions!(
    moduo,
    [
        Palette,
        Capture,
        NewItem,
        NewNote,
        Settings,
        WorkspaceSwitcher,
        Notifications,
        Help,
        Module1,
        Module2,
        Module3,
        Module4,
        Module5,
        Module6,
        Module7,
        PanelBack,
        PanelView1,
        PanelView2,
        PanelView3,
        PanelView4,
        PanelView5,
        PanelView6,
        PanelView7,
        PanelView8,
        PanelView9,
    ]
);

/// Where a binding is live, widest first.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Scope {
    /// The whole window (the app chrome).
    Global,
    /// The right panel, while focus is in it.
    Panel,
    /// The Tasks List, while focus is in it.
    Tasks,
    /// The Tasks Board, inside the Tasks scope (NT-38).
    Board,
    /// The Focus screen (NT-40).
    Focus,
    /// The Tasks Timeline, inside the Tasks scope (NT-53): its letters (t, d) beat the List's.
    Timeline,
    /// The full-page task (NT-55): Esc and ⌘[ close it, ↑ k and ↓ j walk the view.
    TaskPage,
}

impl Scope {
    /// The key context the owning view sets.
    pub const fn context(self) -> &'static str {
        match self {
            Self::Global => "Moduo",
            Self::Panel => "Panel",
            Self::Tasks => moduo_tasks_ui::keys::KEY_CONTEXT,
            Self::Board => moduo_tasks_ui::keys::BOARD_CONTEXT,
            Self::Focus => moduo_tasks_ui::focus_view::FOCUS_CONTEXT,
            Self::Timeline => moduo_tasks_ui::keys::TIMELINE_CONTEXT,
            Self::TaskPage => moduo_tasks_ui::keys::TASK_PAGE_CONTEXT,
        }
    }
}

/// One shortcut. Keys are GPUI keystrokes, written for macOS: `cmd` binds as Ctrl elsewhere.
pub struct Binding {
    pub id: &'static str,
    pub scope: Scope,
    pub label: &'static str,
    pub keys: &'static [&'static str],
    /// Fires from a text field too. Off by default.
    pub in_inputs: bool,
    bind: fn(&'static str, Option<&str>) -> KeyBinding,
}

macro_rules! binding {
    ($id:literal, $scope:ident, $label:literal, [$($key:literal),+], $action:path $(, $in:ident)?) => {
        Binding {
            id: $id,
            scope: Scope::$scope,
            label: $label,
            keys: &[$($key),+],
            in_inputs: binding!(@in $($in)?),
            bind: |k, c| KeyBinding::new(k, $action, c),
        }
    };
    (@in) => { false };
    (@in in_inputs) => { true };
}

pub const BINDINGS: &[Binding] = &[
    // ⌘K and ⌘⇧K reach you mid-typing: search and capture are not text-editing keys.
    binding!(
        "palette",
        Global,
        "Command palette",
        ["cmd-k"],
        Palette,
        in_inputs
    ),
    binding!(
        "capture",
        Global,
        "Quick capture",
        ["cmd-shift-k"],
        Capture,
        in_inputs
    ),
    binding!("new-item", Global, "New item", ["cmd-n"], NewItem),
    binding!("new-note", Global, "New note", ["cmd-shift-n"], NewNote),
    binding!("settings", Global, "Settings", ["cmd-,"], Settings),
    binding!(
        "workspace-switcher",
        Global,
        "Workspace switcher",
        ["cmd-shift-w"],
        WorkspaceSwitcher
    ),
    binding!(
        "notifications",
        Global,
        "Notifications",
        ["cmd-/"],
        Notifications
    ),
    binding!("help", Global, "Keyboard shortcuts", ["shift-/"], Help),
    binding!("module-1", Global, "Module 1", ["cmd-1"], Module1),
    binding!("module-2", Global, "Module 2", ["cmd-2"], Module2),
    binding!("module-3", Global, "Module 3", ["cmd-3"], Module3),
    binding!("module-4", Global, "Module 4", ["cmd-4"], Module4),
    binding!("module-5", Global, "Module 5", ["cmd-5"], Module5),
    binding!("module-6", Global, "Module 6", ["cmd-6"], Module6),
    binding!("module-7", Global, "Module 7", ["cmd-7"], Module7),
    binding!(
        "panel.back",
        Panel,
        "Back out of the open item",
        ["escape"],
        PanelBack
    ),
    binding!("panel.view-1", Panel, "Panel view 1", ["alt-1"], PanelView1),
    binding!("panel.view-2", Panel, "Panel view 2", ["alt-2"], PanelView2),
    binding!("panel.view-3", Panel, "Panel view 3", ["alt-3"], PanelView3),
    binding!("panel.view-4", Panel, "Panel view 4", ["alt-4"], PanelView4),
    binding!("panel.view-5", Panel, "Panel view 5", ["alt-5"], PanelView5),
    binding!("panel.view-6", Panel, "Panel view 6", ["alt-6"], PanelView6),
    binding!("panel.view-7", Panel, "Panel view 7", ["alt-7"], PanelView7),
    binding!("panel.view-8", Panel, "Panel view 8", ["alt-8"], PanelView8),
    binding!("panel.view-9", Panel, "Panel view 9", ["alt-9"], PanelView9),
    binding!(
        "tasks.next",
        Tasks,
        "Next task",
        ["down", "j"],
        moduo_tasks_ui::keys::CursorNext
    ),
    binding!(
        "tasks.prev",
        Tasks,
        "Previous task",
        ["up", "k"],
        moduo_tasks_ui::keys::CursorPrev
    ),
    binding!(
        "tasks.clear",
        Tasks,
        "Clear the selection",
        ["escape"],
        moduo_tasks_ui::keys::ClearCursor
    ),
    binding!(
        "tasks.toggle-done",
        Tasks,
        "Mark done or not done",
        ["space", "x"],
        moduo_tasks_ui::keys::ToggleDone
    ),
    binding!(
        "tasks.edit",
        Tasks,
        "Rename",
        ["e"],
        moduo_tasks_ui::keys::EditTitle
    ),
    binding!(
        "tasks.delete",
        Tasks,
        "Delete",
        ["cmd-backspace", "cmd-delete"],
        moduo_tasks_ui::keys::DeleteTask
    ),
    binding!(
        "tasks.expand",
        Tasks,
        "Show subtasks",
        ["right"],
        moduo_tasks_ui::keys::ExpandRow
    ),
    binding!(
        "tasks.collapse",
        Tasks,
        "Hide subtasks, or go to the parent",
        ["left"],
        moduo_tasks_ui::keys::CollapseRow
    ),
    binding!(
        "tasks.status",
        Tasks,
        "Change status",
        ["shift-s"],
        moduo_tasks_ui::keys::OpenStatus
    ),
    binding!(
        "tasks.project",
        Tasks,
        "Move to project",
        ["b"],
        moduo_tasks_ui::keys::OpenProject
    ),
    binding!(
        "tasks.schedule",
        Tasks,
        "Schedule",
        ["s"],
        moduo_tasks_ui::keys::OpenSchedule
    ),
    binding!(
        "tasks.due",
        Tasks,
        "Set due date",
        ["d"],
        moduo_tasks_ui::keys::OpenDue
    ),
    binding!(
        "tasks.nest",
        Tasks,
        "Nest under the task above",
        ["shift-."],
        moduo_tasks_ui::keys::Nest
    ),
    binding!(
        "tasks.unnest",
        Tasks,
        "Move to the top level",
        ["shift-,"],
        moduo_tasks_ui::keys::Unnest
    ),
    binding!(
        "tasks.capture",
        Tasks,
        "New task here",
        ["c"],
        moduo_tasks_ui::keys::Capture
    ),
    binding!(
        "tasks.new",
        Tasks,
        "New task",
        ["cmd-n"],
        moduo_tasks_ui::keys::NewTask,
        in_inputs
    ),
    binding!(
        "tasks.search",
        Tasks,
        "Search",
        ["/"],
        moduo_tasks_ui::keys::FocusSearch
    ),
    binding!(
        "tasks.filter",
        Tasks,
        "Filter",
        ["f"],
        moduo_tasks_ui::keys::OpenFilter
    ),
    binding!(
        "tasks.extend_next",
        Tasks,
        "Extend the selection down",
        ["shift-j", "shift-down"],
        moduo_tasks_ui::keys::ExtendNext
    ),
    binding!(
        "tasks.extend_prev",
        Tasks,
        "Extend the selection up",
        ["shift-k", "shift-up"],
        moduo_tasks_ui::keys::ExtendPrev
    ),
    binding!(
        "tasks.select_all",
        Tasks,
        "Select every task shown",
        ["cmd-a"],
        moduo_tasks_ui::keys::SelectAll
    ),
    binding!(
        "tasks.bulk_delete",
        Tasks,
        "Delete the selected tasks",
        ["backspace", "delete"],
        moduo_tasks_ui::keys::BulkDelete
    ),
    binding!(
        "tasks.assign_me",
        Tasks,
        "Assign to me",
        ["i"],
        moduo_tasks_ui::keys::AssignToMe
    ),
    binding!(
        "tasks.move_up",
        Tasks,
        "Move up",
        ["alt-shift-up"],
        moduo_tasks_ui::keys::MoveUp
    ),
    binding!(
        "tasks.move_down",
        Tasks,
        "Move down",
        ["alt-shift-down"],
        moduo_tasks_ui::keys::MoveDown
    ),
    binding!(
        "tasks.day_later",
        Tasks,
        "A day later (Upcoming)",
        ["alt-right"],
        moduo_tasks_ui::keys::DayLater
    ),
    binding!(
        "tasks.day_earlier",
        Tasks,
        "A day earlier (Upcoming)",
        ["alt-left"],
        moduo_tasks_ui::keys::DayEarlier
    ),
    binding!(
        "tasks.week_later",
        Tasks,
        "A week later (Upcoming)",
        ["alt-shift-right"],
        moduo_tasks_ui::keys::WeekLater
    ),
    binding!(
        "tasks.week_earlier",
        Tasks,
        "A week earlier (Upcoming)",
        ["alt-shift-left"],
        moduo_tasks_ui::keys::WeekEarlier
    ),
    binding!(
        "tasks.triage_accept",
        Tasks,
        "Accept (Inbox)",
        ["1"],
        moduo_tasks_ui::keys::TriageAccept
    ),
    binding!(
        "tasks.triage_decline",
        Tasks,
        "Decline (Inbox)",
        ["2"],
        moduo_tasks_ui::keys::TriageDecline
    ),
    binding!(
        "tasks.triage_duplicate",
        Tasks,
        "Duplicate of… (Inbox)",
        ["3"],
        moduo_tasks_ui::keys::TriageDuplicate
    ),
    binding!(
        "tasks.triage_snooze",
        Tasks,
        "Snooze (Inbox)",
        ["h"],
        moduo_tasks_ui::keys::TriageSnooze
    ),
    binding!(
        "tasks.board_move_left",
        Board,
        "Move to the column before",
        ["alt-shift-left"],
        moduo_tasks_ui::keys::MoveLeft
    ),
    binding!(
        "tasks.board_move_right",
        Board,
        "Move to the next column",
        ["alt-shift-right"],
        moduo_tasks_ui::keys::MoveRight
    ),
    binding!(
        "tasks.toggle_queue",
        Tasks,
        "Add to or remove from Focus",
        ["q"],
        moduo_tasks_ui::keys::ToggleQueue
    ),
    binding!(
        "tasks.focus_on",
        Tasks,
        "Focus on this",
        ["shift-f"],
        moduo_tasks_ui::keys::FocusOn
    ),
    binding!(
        "tasks.open",
        Tasks,
        "Open the task",
        ["enter"],
        moduo_tasks_ui::keys::OpenTask
    ),
    // The full-page task (NT-55; `registry.ts` :127-129).
    binding!(
        "task-page.close",
        TaskPage,
        "Back to the list",
        ["escape", "cmd-["],
        moduo_tasks_ui::keys::ClosePage
    ),
    binding!(
        "task-page.prev",
        TaskPage,
        "Previous task",
        ["up", "k"],
        moduo_tasks_ui::keys::PagePrev
    ),
    binding!(
        "task-page.next",
        TaskPage,
        "Next task",
        ["down", "j"],
        moduo_tasks_ui::keys::PageNext
    ),
    binding!(
        "focus.enter",
        Focus,
        "Done · take the offer",
        ["enter"],
        moduo_tasks_ui::keys::FocusEnter
    ),
    binding!(
        "focus.decline",
        Focus,
        "Decline the offer",
        ["escape"],
        moduo_tasks_ui::keys::FocusDecline
    ),
    binding!(
        "focus.capture",
        Focus,
        "Capture",
        ["c"],
        moduo_tasks_ui::keys::FocusCapture
    ),
    binding!(
        "focus.skip",
        Focus,
        "Skip",
        ["s"],
        moduo_tasks_ui::keys::FocusSkip
    ),
    binding!(
        "focus.hand-off",
        Focus,
        "Hand off",
        ["w"],
        moduo_tasks_ui::keys::FocusHandOff
    ),
    binding!(
        "focus.promote",
        Focus,
        "Make it the Now card",
        ["shift-f"],
        moduo_tasks_ui::keys::FocusPromote
    ),
    // The Timeline (NT-53; `timeline-keys.ts`, mirrors `timeline_bindings`).
    binding!(
        "timeline.next",
        Timeline,
        "Next row",
        ["j", "down"],
        moduo_tasks_ui::keys::TimelineNext
    ),
    binding!(
        "timeline.prev",
        Timeline,
        "Previous row",
        ["k", "up"],
        moduo_tasks_ui::keys::TimelinePrev
    ),
    binding!(
        "timeline.fold",
        Timeline,
        "Fold the row",
        ["left"],
        moduo_tasks_ui::keys::TimelineFold
    ),
    binding!(
        "timeline.unfold",
        Timeline,
        "Open the row",
        ["right"],
        moduo_tasks_ui::keys::TimelineUnfold
    ),
    binding!(
        "timeline.open",
        Timeline,
        "Open the task",
        ["enter"],
        moduo_tasks_ui::keys::TimelineOpen
    ),
    binding!(
        "timeline.toggle",
        Timeline,
        "Add to or take from the selection",
        ["space"],
        moduo_tasks_ui::keys::TimelineToggle
    ),
    binding!(
        "timeline.today",
        Timeline,
        "Go to today",
        ["t"],
        moduo_tasks_ui::keys::TimelineToday
    ),
    binding!(
        "timeline.zoom-in",
        Timeline,
        "Zoom in",
        ["=", "+", "shift-="],
        moduo_tasks_ui::keys::TimelineZoomIn
    ),
    binding!(
        "timeline.zoom-out",
        Timeline,
        "Zoom out",
        ["-", "shift--"],
        moduo_tasks_ui::keys::TimelineZoomOut
    ),
    binding!(
        "timeline.name-column",
        Timeline,
        "Show or hide the names",
        ["shift-[", "{"],
        moduo_tasks_ui::keys::TimelineNameColumn
    ),
    binding!(
        "timeline.clear",
        Timeline,
        "Clear the selection",
        ["escape"],
        moduo_tasks_ui::keys::TimelineClear
    ),
    binding!(
        "timeline.fit",
        Timeline,
        "Fit every date in view",
        ["shift-t"],
        moduo_tasks_ui::keys::TimelineFit
    ),
    binding!(
        "timeline.select-all",
        Timeline,
        "Select every task",
        ["cmd-a"],
        moduo_tasks_ui::keys::TimelineSelectAll
    ),
    binding!(
        "timeline.late",
        Timeline,
        "Select the late tasks",
        ["shift-l"],
        moduo_tasks_ui::keys::TimelineLate
    ),
    binding!(
        "timeline.shift-earlier",
        Timeline,
        "A day earlier",
        ["alt-left"],
        moduo_tasks_ui::keys::TimelineShiftEarlier
    ),
    binding!(
        "timeline.shift-later",
        Timeline,
        "A day later",
        ["alt-right"],
        moduo_tasks_ui::keys::TimelineShiftLater
    ),
    binding!(
        "timeline.shift-earlier-week",
        Timeline,
        "A week earlier",
        ["alt-shift-left"],
        moduo_tasks_ui::keys::TimelineShiftEarlierWeek
    ),
    binding!(
        "timeline.shift-later-week",
        Timeline,
        "A week later",
        ["alt-shift-right"],
        moduo_tasks_ui::keys::TimelineShiftLaterWeek
    ),
    binding!(
        "timeline.date",
        Timeline,
        "Set the date",
        ["d"],
        moduo_tasks_ui::keys::TimelineDate
    ),
    binding!(
        "timeline.clear-date",
        Timeline,
        "Clear the date",
        ["shift-d"],
        moduo_tasks_ui::keys::TimelineClearDate
    ),
    binding!(
        "timeline.extend-next",
        Timeline,
        "Extend the selection down",
        ["shift-down"],
        moduo_tasks_ui::keys::TimelineExtendNext
    ),
    binding!(
        "timeline.extend-prev",
        Timeline,
        "Extend the selection up",
        ["shift-up"],
        moduo_tasks_ui::keys::TimelineExtendPrev
    ),
];

impl Binding {
    /// The context predicate: the scope, minus text fields unless the binding works in them.
    pub fn predicate(&self) -> String {
        if self.in_inputs {
            self.scope.context().to_string()
        } else {
            format!("{} && !Input", self.scope.context())
        }
    }

    pub fn key_bindings(&self) -> impl Iterator<Item = KeyBinding> + '_ {
        let predicate = self.predicate();
        self.keys
            .iter()
            .map(move |k| (self.bind)(k, Some(&predicate)))
    }
}

/// Registers every binding once (at start-up).
pub fn init(cx: &mut App) {
    cx.bind_keys(BINDINGS.iter().flat_map(Binding::key_bindings));
}

/// The binding of an id, for a tooltip or the sheet.
pub fn find(id: &str) -> Option<&'static Binding> {
    BINDINGS.iter().find(|b| b.id == id)
}

/// A keystroke as people read it: "⌘⇧K" on macOS, "Ctrl Shift K" elsewhere (`shortcuts.ts`).
pub fn display(keystroke: &str, mac: bool) -> String {
    if keystroke == "shift-/" {
        return "?".into();
    }
    // The minus key alone (the Timeline's zoom out).
    if keystroke == "-" {
        return "-".into();
    }
    let parts: Vec<&str> = match keystroke.strip_suffix("--") {
        // A binding of the minus key itself: "cmd--".
        Some(rest) => rest
            .split('-')
            .chain(["-"])
            .filter(|p| !p.is_empty())
            .collect(),
        None => keystroke.split('-').collect(),
    };
    let Some((key, mods)) = parts.split_last() else {
        return String::new();
    };
    let mut out: Vec<String> = mods
        .iter()
        .map(|m| {
            match (*m, mac) {
                ("secondary" | "cmd", true) => "⌘",
                ("secondary" | "ctrl", false) | ("cmd", false) => "Ctrl",
                ("ctrl", true) => "⌃",
                ("alt", true) => "⌥",
                ("alt", false) => "Alt",
                ("shift", true) => "⇧",
                ("shift", false) => "Shift",
                (other, _) => other,
            }
            .to_string()
        })
        .collect();
    out.push(match *key {
        "escape" => "Esc".into(),
        "enter" => {
            if mac {
                "↵".into()
            } else {
                "Enter".into()
            }
        }
        "space" => "Space".into(),
        "up" => "↑".into(),
        "down" => "↓".into(),
        "left" => "←".into(),
        "right" => "→".into(),
        k => k.to_uppercase(),
    });
    out.join(if mac { "" } else { " " })
}
