//! The controls each scope offers for a layout (\`tasksDisplayControls\`).

use super::*;

/// How a control picks.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ControlKind {
    Segmented,
    Select,
    Toggles,
}

/// One choice; \`icon\` names a lucide icon where the menu shows one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DisplayOption {
    pub value: &'static str,
    pub label: &'static str,
    pub icon: Option<&'static str>,
}

/// One Display menu control; \`id\` is the stored field it edits.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DisplayControl {
    pub kind: ControlKind,
    pub id: &'static str,
    pub label: &'static str,
    pub icon_only: bool,
    pub options: Vec<DisplayOption>,
}

/// What a scope's Group by can offer beyond the scope itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GroupChoices {
    pub teams: bool,
    pub areas: bool,
}

impl GroupChoices {
    /// Every grouping (the sanitiser's view: teams may load late).
    pub const ALL: GroupChoices = GroupChoices {
        teams: true,
        areas: true,
    };
}

fn ctl(
    kind: ControlKind,
    id: &'static str,
    label: &'static str,
    opts: &[(&'static str, &'static str)],
) -> DisplayControl {
    DisplayControl {
        kind,
        id,
        label,
        icon_only: false,
        options: opts
            .iter()
            .map(|&(value, label)| DisplayOption {
                value,
                label,
                icon: None,
            })
            .collect(),
    }
}

use ControlKind::*;

pub fn group_label(g: GroupBy) -> &'static str {
    match g {
        GroupBy::Section => "Section",
        GroupBy::Status => "Status",
        GroupBy::Priority => "Priority",
        GroupBy::Assignee => "Assignee",
        GroupBy::Team => "Team",
        GroupBy::Date => "Date",
        GroupBy::Bucket => "Project",
        GroupBy::None => "None",
    }
}

pub fn board_group_label(g: BoardGroupBy) -> &'static str {
    match g {
        BoardGroupBy::Status => "Status",
        BoardGroupBy::Section => "Section",
        BoardGroupBy::Assignee => "Assignee",
        BoardGroupBy::Team => "Team",
        BoardGroupBy::Priority => "Priority",
        BoardGroupBy::Bucket => "Project",
        BoardGroupBy::Area => "Area",
        BoardGroupBy::Waiting => "Waiting on",
    }
}

pub fn board_lane_label(l: BoardLanes) -> &'static str {
    match l {
        BoardLanes::None => "None",
        BoardLanes::Assignee => "Assignee",
        BoardLanes::Priority => "Priority",
        BoardLanes::Bucket => "Project",
        BoardLanes::Team => "Team",
    }
}

pub fn timeline_group_label(g: TimelineGroup) -> &'static str {
    match g {
        TimelineGroup::Area => "Area",
        TimelineGroup::Section => "Section",
        TimelineGroup::Project => "Project",
        TimelineGroup::Assignee => "Assignee",
        TimelineGroup::None => "None",
    }
}

pub fn column_label(c: DetailedColumn) -> &'static str {
    match c {
        DetailedColumn::Handle => "ID",
        DetailedColumn::Project => "Project",
        DetailedColumn::Status => "Status",
        DetailedColumn::Time => "Time",
        DetailedColumn::Waiting => "Waiting on",
        DetailedColumn::Updated => "Updated",
    }
}

fn layout_control() -> DisplayControl {
    let opt = |value, label, icon| DisplayOption {
        value,
        label,
        icon: Some(icon),
    };
    DisplayControl {
        kind: Segmented,
        id: "layout",
        label: "Layout",
        icon_only: true,
        options: vec![
            opt("list", "List", "List"),
            opt("board", "Board", "Columns3"),
            opt("timeline", "Timeline", "ChartGantt"),
        ],
    }
}

fn group_control(scope: &str, choices: GroupChoices) -> DisplayControl {
    let mut c = ctl(Select, "group", "Group by", &[]);
    c.options = GROUP_BYS
        .iter()
        .filter(|g| {
            (**g != GroupBy::Bucket || groups_by_bucket(scope))
                && (**g != GroupBy::Section || is_project_scope(scope))
                && (**g != GroupBy::Team || choices.teams)
        })
        .map(|g| DisplayOption {
            value: g.key(),
            label: group_label(*g),
            icon: None,
        })
        .collect();
    c
}

/// What the Board can be grouped by in a scope (TV-U11, call 22).
pub fn board_groups_for(scope: &str, choices: GroupChoices) -> Vec<BoardGroupBy> {
    let across = groups_by_bucket(scope);
    BoardGroupBy::ALL
        .iter()
        .copied()
        .filter(|g| {
            (*g != BoardGroupBy::Section || is_project_scope(scope))
                && (*g != BoardGroupBy::Team || choices.teams)
                && (*g != BoardGroupBy::Bucket || across)
                && (*g != BoardGroupBy::Area || (across && choices.areas))
        })
        .collect()
}

fn board_group_control(scope: &str, choices: GroupChoices) -> DisplayControl {
    let mut c = ctl(Select, "boardGroup", "Group by", &[]);
    c.options = board_groups_for(scope, choices)
        .into_iter()
        .map(|g| DisplayOption {
            value: g.key(),
            label: board_group_label(g),
            icon: None,
        })
        .collect();
    c
}

fn board_lanes_control(scope: &str, choices: GroupChoices) -> DisplayControl {
    let mut c = ctl(Select, "boardLanes", "Lanes", &[]);
    c.options = BoardLanes::ALL
        .iter()
        .filter(|l| {
            (**l != BoardLanes::Bucket || groups_by_bucket(scope))
                && (**l != BoardLanes::Team || choices.teams)
        })
        .map(|l| DisplayOption {
            value: l.key(),
            label: board_lane_label(*l),
            icon: None,
        })
        .collect();
    c
}

fn description_control() -> DisplayControl {
    ctl(
        Segmented,
        "cardDescription",
        "Description",
        &[("hidden", "Hidden"), ("preview", "Preview")],
    )
}

fn rows_control() -> DisplayControl {
    ctl(
        Segmented,
        "rows",
        "Rows",
        &[("standard", "Standard"), ("detailed", "Detailed")],
    )
}

fn order_control() -> DisplayControl {
    ctl(
        Select,
        "order",
        "Order by",
        &[
            ("manual", "Manual"),
            ("due", "Due date"),
            ("scheduled", "Scheduled"),
            ("priority", "Priority"),
            ("created", "Created"),
            ("updated", "Updated"),
            ("title", "Title"),
            ("status", "Status"),
            ("id", "ID"),
        ],
    )
}

const COMPLETED_OPTIONS: [(&str, &str); 3] =
    [("hidden", "Hidden"), ("week", "7 days"), ("all", "All")];

fn completed_control() -> DisplayControl {
    ctl(Segmented, "completed", "Completed", &COMPLETED_OPTIONS)
}

fn subtasks_control() -> DisplayControl {
    ctl(
        Segmented,
        "subtasks",
        "Subtasks",
        &[("nested", "Nested"), ("flat", "Flat")],
    )
}

fn properties_control(label: &'static str) -> DisplayControl {
    ctl(
        Toggles,
        "properties",
        label,
        &[
            ("priority", "Priority"),
            ("energy", "Energy"),
            ("date", "Date"),
            ("assignee", "Assignee"),
        ],
    )
}

fn columns_control() -> DisplayControl {
    let mut c = ctl(Toggles, "detailedColumns", "Columns", &[]);
    c.options = DetailedColumn::ALL
        .iter()
        .map(|d| DisplayOption {
            value: d.key(),
            label: column_label(*d),
            icon: None,
        })
        .collect();
    c
}

fn timeline_controls(scope: &str) -> Vec<DisplayControl> {
    let kind = timeline_scope_of(scope);
    let mut group = ctl(Select, "timelineGroup", "Group by", &[]);
    group.options = timeline_groups_for(kind)
        .into_iter()
        .map(|g| DisplayOption {
            value: g.key(),
            label: timeline_group_label(g),
            icon: None,
        })
        .collect();
    let mut color: Vec<(&'static str, &'static str)> = vec![("none", "None")];
    if kind != TimelineScopeKind::Project {
        color.push(("project", "Project"));
    }
    color.push(("status", "Status"));
    vec![
        group,
        ctl(Segmented, "completed", "Show done", &COMPLETED_OPTIONS),
        ctl(Segmented, "colorBy", "Colour by", &color),
        ctl(
            Segmented,
            "timelineDeps",
            "Dependencies",
            &[("off", "Off"), ("selected", "Selected"), ("all", "All")],
        ),
        ctl(
            Toggles,
            "timelineShow",
            "Show",
            &[
                ("undated", "No date"),
                ("sessions", "Sessions"),
                ("repeats", "Repeats"),
                ("duePerWeek", "Due per week"),
            ],
        ),
        ctl(
            Segmented,
            "timelineSubtasks",
            "Subtasks",
            &[("hidden", "Hidden"), ("nested", "Nested")],
        ),
    ]
}

/// The controls a scope offers for a layout (\`tasksDisplayControls\`).
pub fn tasks_display_controls(
    scope: &str,
    layout: TaskLayout,
    choices: GroupChoices,
    rows: RowPreset,
) -> Vec<DisplayControl> {
    let mut out = vec![layout_control()];
    if layout == TaskLayout::Timeline {
        out.extend(timeline_controls(scope));
        return out;
    }
    let columns = rows == RowPreset::Detailed;
    let board = layout == TaskLayout::Board;
    if scope == "upcoming" && !board {
        out.extend([
            completed_control(),
            rows_control(),
            properties_control("Show on rows"),
        ]);
    } else if scope == "today" {
        if board {
            out.extend([
                rows_control(),
                properties_control("Show on cards"),
                description_control(),
            ]);
            return out;
        }
        out.extend([rows_control(), properties_control("Show on rows")]);
    } else if board {
        out.extend([
            board_group_control(scope, choices),
            board_lanes_control(scope, choices),
            order_control(),
            completed_control(),
            subtasks_control(),
            rows_control(),
            properties_control("Show on cards"),
            description_control(),
        ]);
        return out;
    } else {
        out.extend([
            group_control(scope, choices),
            order_control(),
            completed_control(),
            subtasks_control(),
            rows_control(),
            properties_control("Show on rows"),
        ]);
    }
    if columns {
        out.push(columns_control());
    }
    out
}

/// Every control a scope can show, whatever the layout: the sanitiser's view.
pub(super) fn scope_controls(scope: &str) -> Vec<DisplayControl> {
    let all = GroupChoices::ALL;
    let mut out = vec![
        layout_control(),
        group_control(scope, all),
        board_group_control(scope, all),
        board_lanes_control(scope, all),
        description_control(),
        order_control(),
        completed_control(),
        subtasks_control(),
        rows_control(),
        properties_control("Show on rows"),
        columns_control(),
    ];
    out.extend(timeline_controls(scope));
    out
}
