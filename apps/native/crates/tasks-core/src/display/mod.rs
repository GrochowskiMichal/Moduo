//! Tasks' Display menu (\`display.ts\`, tasks-v2 §7): the per-place display value (layout, Group
//! by, order and direction, completed, subtasks, rows preset, row properties, Detailed columns,
//! the Board's and the Timeline's own choices), each place's defaults and controls, and the
//! stored JSON shape the web app persists (\`moduo:tasks:view:<workspace>:<scope>\`), so the
//! value can live in synced preferences.
//!
//! The trap: the sanitiser falls back per field. A stored choice a scope doesn't offer (Project
//! grouping inside one project) takes the scope's default, never the global one.

mod controls;
mod sort;

pub use controls::*;
pub use sort::*;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::helpers::GroupBy;
use crate::order::{drag_order_for, DragOrder, TaskOrder};

/// A closed vocabulary stored as its key: \`key\`, \`from_key\`, \`ALL\` and serde as the key.
macro_rules! vocab {
    ($t:ty { $($v:ident => $s:literal),+ $(,)? }) => {
        impl $t {
            /// Every value, in the menu's order.
            pub const ALL: &'static [$t] = &[$(<$t>::$v),+];
            /// The stored key.
            pub fn key(self) -> &'static str {
                match self { $(<$t>::$v => $s),+ }
            }
            /// The value for a stored key.
            pub fn from_key(s: &str) -> Option<Self> {
                match s { $($s => Some(<$t>::$v),)+ _ => None }
            }
        }
        impl Serialize for $t {
            fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
                s.serialize_str(self.key())
            }
        }
        impl<'de> Deserialize<'de> for $t {
            fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
                let s = String::deserialize(d)?;
                <$t>::from_key(&s).ok_or_else(|| serde::de::Error::custom(format!("unknown value {s}")))
            }
        }
    };
}

macro_rules! vocab_enum {
    ($(#[$m:meta])* $name:ident { $($v:ident => $s:literal),+ $(,)? }) => {
        $(#[$m])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
        pub enum $name { $($v),+ }
        vocab!($name { $($v => $s),+ });
    };
}

vocab!(GroupBy {
    Section => "section", Status => "status", Priority => "priority", Assignee => "assignee",
    Team => "team", Date => "date", Bucket => "bucket", None => "none",
});
vocab!(TaskOrder {
    Manual => "manual", Due => "due", Scheduled => "scheduled", Priority => "priority",
    Created => "created", Updated => "updated", Title => "title", Status => "status", Id => "id",
});

vocab_enum!(/// List, Board or Timeline.
    TaskLayout { List => "list", Board => "board", Timeline => "timeline" });
vocab_enum!(/// The Board's Group by (TV-U11, call 22); "bucket" is Project.
    BoardGroupBy {
    Status => "status", Section => "section", Assignee => "assignee", Team => "team",
    Priority => "priority", Bucket => "bucket", Area => "area", Waiting => "waiting",
});
vocab_enum!(/// The Board's lanes (call 85).
    BoardLanes { None => "none", Assignee => "assignee", Priority => "priority", Bucket => "bucket", Team => "team" });
vocab_enum!(/// The card's description preview (AC7.4).
    CardDescription { Hidden => "hidden", Preview => "preview" });
vocab_enum!(/// Which way a sort runs; Asc is each order's natural one.
    OrderDirection { Asc => "asc", Desc => "desc" });
vocab_enum!(/// Display → Completed.
    CompletedMode { Hidden => "hidden", Week => "week", All => "all" });
vocab_enum!(/// Subtasks nested under their parent, or flat.
    SubtaskMode { Nested => "nested", Flat => "flat" });
vocab_enum!(/// Display → Rows.
    RowPreset { Standard => "standard", Detailed => "detailed" });
vocab_enum!(/// Display → Show on rows.
    RowProperty { Priority => "priority", Energy => "energy", Date => "date", Assignee => "assignee" });
vocab_enum!(/// Display → Columns: the Detailed list's own columns, in column order.
    DetailedColumn {
    Handle => "handle", Project => "project", Status => "status", Time => "time",
    Waiting => "waiting", Updated => "updated",
});
vocab_enum!(/// The Timeline's zoom.
    TimelineZoom { Week => "week", Month => "month", Quarter => "quarter", Year => "year" });
vocab_enum!(/// The Timeline's Group by.
    TimelineGroup { Area => "area", Section => "section", Project => "project", Assignee => "assignee", None => "none" });
vocab_enum!(/// The Timeline's Colour by.
    TimelineColorBy { None => "none", Project => "project", Status => "status" });
vocab_enum!(/// What the Timeline adds when asked.
    TimelineShow { Undated => "undated", Sessions => "sessions", Repeats => "repeats", DuePerWeek => "duePerWeek" });
vocab_enum!(/// The Timeline's subtasks.
    TimelineSubtasks { Hidden => "hidden", Nested => "nested" });
vocab_enum!(/// The Timeline's "waits on" lines.
    TimelineDeps { Off => "off", Selected => "selected", All => "all" });

/// Group by's choices, in the menu's order (\`GROUP_BYS\`).
pub const GROUP_BYS: [GroupBy; 8] = [
    GroupBy::Section,
    GroupBy::Status,
    GroupBy::Priority,
    GroupBy::Assignee,
    GroupBy::Team,
    GroupBy::Date,
    GroupBy::Bucket,
    GroupBy::None,
];

/// One scope's Display value, serialised in the web app's stored shape.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TasksDisplay {
    pub layout: TaskLayout,
    pub group: GroupBy,
    pub board_group: BoardGroupBy,
    pub board_lanes: BoardLanes,
    pub card_description: CardDescription,
    pub order: TaskOrder,
    pub order_dir: OrderDirection,
    pub completed: CompletedMode,
    pub subtasks: SubtaskMode,
    pub rows: RowPreset,
    pub properties: Vec<RowProperty>,
    pub detailed_columns: Vec<DetailedColumn>,
    pub timeline_zoom: TimelineZoom,
    pub timeline_group: TimelineGroup,
    pub color_by: TimelineColorBy,
    pub timeline_show: Vec<TimelineShow>,
    pub timeline_subtasks: TimelineSubtasks,
    pub timeline_deps: TimelineDeps,
}

impl TasksDisplay {
    /// Whether rows keep their manual (position) order: the only order a drag may reorder (TV-U4).
    pub fn is_manual_order(&self) -> bool {
        self.order == TaskOrder::Manual
    }

    /// How a drag treats this value's order in a scope.
    pub fn drag_order(&self, scope: &str) -> DragOrder {
        drag_order_for(scope, self.order)
    }
}

/// What one scope remembers: its Display plus its filters (kept as stored condition objects,
/// cleaned by \`sanitize_task_filters\`).
#[derive(Clone, Debug, PartialEq)]
pub struct TasksViewPrefs {
    pub display: TasksDisplay,
    pub filters: Vec<Value>,
}

impl TasksViewPrefs {
    /// The stored JSON object: the Display's fields plus \`filters\`.
    pub fn to_json(&self) -> Value {
        let mut v = serde_json::to_value(&self.display).unwrap_or(Value::Null);
        if let Value::Object(map) = &mut v {
            map.insert("filters".into(), Value::Array(self.filters.clone()));
        }
        v
    }
}

/// \`TASKS_DISPLAY_DEFAULTS\`.
pub fn tasks_display_base() -> TasksDisplay {
    TasksDisplay {
        layout: TaskLayout::List,
        group: GroupBy::None,
        board_group: BoardGroupBy::Status,
        board_lanes: BoardLanes::None,
        card_description: CardDescription::Hidden,
        order: TaskOrder::Manual,
        order_dir: OrderDirection::Asc,
        completed: CompletedMode::Hidden,
        subtasks: SubtaskMode::Nested,
        rows: RowPreset::Standard,
        properties: vec![
            RowProperty::Priority,
            RowProperty::Date,
            RowProperty::Assignee,
        ],
        detailed_columns: detailed_columns_default("all"),
        timeline_zoom: TimelineZoom::Month,
        timeline_group: TimelineGroup::Project,
        color_by: TimelineColorBy::None,
        timeline_show: vec![],
        timeline_subtasks: TimelineSubtasks::Hidden,
        timeline_deps: TimelineDeps::Selected,
    }
}

/// List scopes grouped by project by default (\`groupsByBucket\`).
pub fn groups_by_bucket(scope: &str) -> bool {
    matches!(scope, "all" | "mine" | "wontdo")
}

/// Whether a scope is one project (\`isProjectScope\`).
pub fn is_project_scope(scope: &str) -> bool {
    !matches!(
        scope,
        "all" | "mine" | "today" | "inbox" | "upcoming" | "wontdo" | "archived" | "trash"
    )
}

/// Display → Columns as a scope starts: all but Updated; Project only across projects.
pub fn detailed_columns_default(scope: &str) -> Vec<DetailedColumn> {
    let across = crate::helpers::spans_projects(scope);
    DetailedColumn::ALL
        .iter()
        .copied()
        .filter(|c| *c != DetailedColumn::Updated && (*c != DetailedColumn::Project || across))
        .collect()
}

/// Which shape of Timeline rows a scope gets (\`TimelineScope[kind]\`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TimelineScopeKind {
    Workspace,
    Project,
    Tasks,
}

pub fn timeline_scope_of(scope: &str) -> TimelineScopeKind {
    if scope == "all" {
        TimelineScopeKind::Workspace
    } else if is_project_scope(scope) {
        TimelineScopeKind::Project
    } else {
        TimelineScopeKind::Tasks
    }
}

/// The Timeline's Group by choices for a scope, its default first.
pub fn timeline_groups_for(kind: TimelineScopeKind) -> Vec<TimelineGroup> {
    use TimelineGroup::*;
    match kind {
        TimelineScopeKind::Workspace => vec![Area, None],
        TimelineScopeKind::Project => vec![Section, Assignee, None],
        TimelineScopeKind::Tasks => vec![Project, Assignee, None],
    }
}

/// What a person's role changes in the Timeline's defaults.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TimelineRoleDefaults {
    pub due_per_week: bool,
}

/// A scope's defaults (\`tasksDisplayDefaults\`).
pub fn tasks_display_defaults(
    scope: &str,
    rows: RowPreset,
    role: TimelineRoleDefaults,
) -> TasksDisplay {
    let kind = timeline_scope_of(scope);
    let mut d = TasksDisplay {
        rows,
        detailed_columns: detailed_columns_default(scope),
        timeline_zoom: if kind == TimelineScopeKind::Workspace {
            TimelineZoom::Quarter
        } else {
            TimelineZoom::Month
        },
        timeline_group: timeline_groups_for(kind)[0],
        timeline_show: if role.due_per_week {
            vec![TimelineShow::DuePerWeek]
        } else {
            vec![]
        },
        ..tasks_display_base()
    };
    if scope == "mine" {
        d.group = GroupBy::Status;
    } else if scope == "upcoming" {
        d.group = GroupBy::Date;
        d.order = TaskOrder::Manual;
        d.subtasks = SubtaskMode::Flat;
    } else if groups_by_bucket(scope) {
        d.group = GroupBy::Bucket;
    } else if is_project_scope(scope) {
        d.group = GroupBy::Section;
    }
    d
}

/// \`tasksViewDefaults\`: a scope's defaults, the old workspace-wide layout, no filters.
pub fn tasks_view_defaults(
    scope: &str,
    layout: Option<TaskLayout>,
    rows: Option<RowPreset>,
    role: Option<TimelineRoleDefaults>,
) -> TasksViewPrefs {
    let mut display = tasks_display_defaults(
        scope,
        rows.unwrap_or(RowPreset::Standard),
        role.unwrap_or_default(),
    );
    if let Some(layout) = layout {
        display.layout = layout;
    }
    TasksViewPrefs {
        display,
        filters: vec![],
    }
}

/// Where a scope's value lives: \`moduo:tasks:view:<workspace>:<scope>\`; None without either.
pub fn tasks_display_key(workspace_id: &str, scope: &str) -> Option<String> {
    if workspace_id.is_empty() || scope.is_empty() {
        return None;
    }
    Some(format!("moduo:tasks:view:{workspace_id}:{scope}"))
}

/// Reads a scope's stored value back (\`sanitizeTasksView\`): every unknown choice, and every
/// choice the scope doesn't offer, takes the default; toggles come back in the menu's order.
pub fn sanitize_tasks_view(raw: &Value, defaults: &TasksViewPrefs, scope: &str) -> TasksViewPrefs {
    let empty = Map::new();
    let stored = raw.as_object().unwrap_or(&empty);
    let Ok(Value::Object(mut out)) = serde_json::to_value(&defaults.display) else {
        return defaults.clone();
    };
    for control in scope_controls(scope) {
        let offered: Vec<&str> = control.options.iter().map(|o| o.value).collect();
        match (control.kind, stored.get(control.id)) {
            (ControlKind::Toggles, Some(Value::Array(values))) => {
                let kept: Vec<Value> = offered
                    .iter()
                    .filter(|v| values.iter().any(|x| x.as_str() == Some(**v)))
                    .map(|v| Value::from(*v))
                    .collect();
                out.insert(control.id.into(), Value::Array(kept));
            }
            (ControlKind::Toggles, _) => {}
            (_, Some(Value::String(s))) if offered.contains(&s.as_str()) => {
                out.insert(control.id.into(), Value::from(s.as_str()));
            }
            _ => {}
        }
    }
    // The direction and the zoom have no menu control.
    if let Some(dir) = stored
        .get("orderDir")
        .and_then(Value::as_str)
        .and_then(OrderDirection::from_key)
    {
        out.insert("orderDir".into(), Value::from(dir.key()));
    }
    if let Some(zoom) = stored
        .get("timelineZoom")
        .and_then(Value::as_str)
        .and_then(TimelineZoom::from_key)
    {
        out.insert("timelineZoom".into(), Value::from(zoom.key()));
    }
    let display =
        serde_json::from_value(Value::Object(out)).unwrap_or_else(|_| defaults.display.clone());
    TasksViewPrefs {
        display,
        filters: sanitize_task_filters(stored.get("filters")),
    }
}

/// The Tasks filter dimensions (\`TASK_FILTER_DIMENSIONS\`).
pub const TASK_FILTER_DIMENSIONS: [&str; 17] = [
    "project",
    "assignee",
    "team",
    "creator",
    "tag",
    "status",
    "completed",
    "priority",
    "energy",
    "due",
    "scheduled",
    "queued",
    "blocked",
    "waiting",
    "recurring",
    "subtasks",
    "attachments",
];

/// Stored filters read back (\`sanitizeTaskFilters\`): malformed conditions and unknown
/// dimensions are dropped; values are deduped and the operator fitted to their count.
/// Simplification: per-dimension operator sets and single-pick dimensions aren't modelled.
pub fn sanitize_task_filters(raw: Option<&Value>) -> Vec<Value> {
    let Some(Value::Array(items)) = raw else {
        return vec![];
    };
    let mut out = vec![];
    for item in items {
        let Some(obj) = item.as_object() else {
            continue;
        };
        let Some(dimension) = obj.get("dimension").and_then(Value::as_str) else {
            continue;
        };
        let Some(operator) = obj.get("operator").and_then(Value::as_str) else {
            continue;
        };
        let Some(values) = obj.get("values").and_then(Value::as_array) else {
            continue;
        };
        if !TASK_FILTER_DIMENSIONS.contains(&dimension)
            || !matches!(operator, "is" | "is_not" | "any_of")
        {
            continue;
        }
        let mut kept: Vec<&str> = vec![];
        for v in values.iter().filter_map(Value::as_str) {
            if !kept.contains(&v) {
                kept.push(v);
            }
        }
        if kept.is_empty() {
            continue;
        }
        let operator = match (operator, kept.len()) {
            ("is", n) if n > 1 => "any_of",
            ("any_of", 1) => "is",
            (op, _) => op,
        };
        out.push(
            serde_json::json!({ "dimension": dimension, "operator": operator, "values": kept }),
        );
    }
    out
}
