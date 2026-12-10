//! Tasks' first visit and the role's defaults (`onboarding.ts`, `features/first-visit/first-visit.ts`,
//! TV-U17, AO-10). Tasks' welcome is its first-visit modal now: it opens by itself only when Tasks
//! is opened on purpose (its tab or its ⌘ number), once per person, after their preferences and the
//! workspace's tasks have been read, so a new device never flashes it; someone who already made tasks
//! here is stamped without seeing it. The role question moved to onboarding's O3 (AO-5): Tasks only
//! reads the answer. Pure: the seen stamp comes in from the synced preferences.

use moduo_contracts::vocab::TasksRole;

use crate::display::RowPreset;

/// What an on-purpose open does on this read (`FirstVisitDecision`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FirstVisitDecision {
    /// Not everything is read yet: ask again later.
    Wait,
    /// Seen already: nothing.
    None,
    Show,
    /// They already know the module (Tasks: they made tasks here): stamp it without showing.
    Skip,
}

/// What the rule reads (`FirstVisitGate`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FirstVisitGate {
    /// This person's synced preferences have been read this session.
    pub prefs_ready: bool,
    /// The module has what it needs to judge (Tasks: its tasks came from the server).
    pub module_ready: bool,
    pub seen: bool,
    /// The module says this person already knows it (Tasks: they made tasks here).
    pub experienced: bool,
}

/// `firstVisitDecision`: wait for the facts, nothing once seen, else show or skip.
pub fn first_visit_decision(gate: FirstVisitGate) -> FirstVisitDecision {
    if !gate.prefs_ready {
        return FirstVisitDecision::Wait;
    }
    if gate.seen {
        return FirstVisitDecision::None;
    }
    if !gate.module_ready {
        return FirstVisitDecision::Wait;
    }
    if gate.experienced {
        FirstVisitDecision::Skip
    } else {
        FirstVisitDecision::Show
    }
}

/// Does this decision stamp the first visit (shown or skipped)? Seen the moment it shows, so a
/// reload mid-way doesn't bring it back.
pub fn marks_seen(decision: FirstVisitDecision) -> bool {
    matches!(
        decision,
        FirstVisitDecision::Show | FirstVisitDecision::Skip
    )
}

/// Where a role opens Tasks (`FirstView`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FirstView {
    /// A sidebar scope: "inbox", "upcoming" or "all".
    Scope(&'static str),
    /// The first project, as its Board.
    ProjectBoard,
}

/// What a role sets, only defaults (`RoleDefaults`): it never turns a feature on or off. The
/// answer's words are onboarding's (O3).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RoleDefaults {
    pub first_view: FirstView,
    /// Display → Rows for every view that doesn't remember its own.
    pub rows: RowPreset,
    /// The Timeline counts due dates per week.
    pub due_per_week: bool,
    /// The starter template it adds (`STARTER_TEMPLATES`).
    pub starter: Option<&'static str>,
}

/// `ROLE_DEFAULTS`. `personal` (AO-5) is the Inbox, Standard rows, no starter.
pub fn role_defaults(role: TasksRole) -> RoleDefaults {
    let d = |first_view, rows, due_per_week, starter| RoleDefaults {
        first_view,
        rows,
        due_per_week,
        starter,
    };
    match role {
        TasksRole::ClientWork => d(
            FirstView::Scope("all"),
            RowPreset::Standard,
            false,
            Some("client_onboarding"),
        ),
        TasksRole::Founder => d(
            FirstView::Scope("inbox"),
            RowPreset::Standard,
            false,
            Some("monthly_close"),
        ),
        TasksRole::Developer => d(FirstView::Scope("inbox"), RowPreset::Detailed, false, None),
        TasksRole::Creator => d(
            FirstView::ProjectBoard,
            RowPreset::Standard,
            false,
            Some("episode"),
        ),
        TasksRole::Student => d(
            FirstView::Scope("upcoming"),
            RowPreset::Standard,
            true,
            None,
        ),
        TasksRole::Personal => d(FirstView::Scope("inbox"), RowPreset::Standard, false, None),
    }
}

/// The row preset a view starts with when it remembers none (`defaultRowsFor`).
pub fn default_rows_for(role: Option<TasksRole>) -> RowPreset {
    role.map_or(RowPreset::Standard, |r| role_defaults(r).rows)
}

/// The sidebar place a role opens on (`firstViewFor`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FirstViewPick {
    pub selection: String,
    /// Open the project as its Board.
    pub board: bool,
}

/// A scope, or the first project as its Board; a Board with no project is All, no role the Inbox.
pub fn first_view_for(role: Option<TasksRole>, project_ids: &[String]) -> FirstViewPick {
    let pick = |selection: &str, board| FirstViewPick {
        selection: selection.to_string(),
        board,
    };
    match role.map(|r| role_defaults(r).first_view) {
        None => pick("inbox", false),
        Some(FirstView::Scope(scope)) => pick(scope, false),
        Some(FirstView::ProjectBoard) => match project_ids.first() {
            Some(p) => pick(p, true),
            None => pick("all", false),
        },
    }
}
