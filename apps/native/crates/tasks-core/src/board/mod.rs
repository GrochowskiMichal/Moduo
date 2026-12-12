//! The Board's columns and lanes (`board-columns.ts`, TV-U11; tasks-v3 §5, calls 22, 22a, 53a, 53b,
//! 85, 86, default o) and its cursor keys (`ui/board-keys.ts` `moveInGrid`): which columns a board
//! shows and in what order, what each holds, what a drop into one writes, and what its "+" adds.
//!
//! - One project's board grouped by status shows the project's own statuses (53a), each with its
//!   category's icon; the Inbox uses the workspace default set. Boards across projects show the
//!   five categories, or the shared names when every project in view uses the same ones.
//! - Statuses, sections and priorities always show (they're the project's shape and its drop
//!   targets); assignee, team, project and area columns hide when empty (default o).
//! - Backlog and Won't do start folded (53b); Won't do shows only while a card needs it or
//!   Filter → Status asks for it (U2-4).
//! - The UI says "section", never "column" (22a): these are the Board's own words, never shown.
//!
//! The traps this file exists for:
//!   - **Every task is in exactly one column**: a task whose status isn't read yet goes to its
//!     category's first, and one whose category the set lacks goes into the first column.
//!   - **A status "+" reads the set of where the task files** (the project, or your Inbox's
//!     default set), and names its own status only when it isn't the category's first.
//!   - **A former member, a viewer, a gone team and an area take no drops** (target None).
//!   - **Project lanes never move a task to another project**: a move stays a deliberate Move.

use std::sync::Arc;

mod add;
mod groups;
mod status;

use std::collections::HashMap;

use moduo_contracts::model::{ProjectStatus, Task, TaskWaitingEntry};
use moduo_contracts::vocab::{PriorityLevel, TaskStatusCategory, TaskWaitingKind};

use crate::display::{is_project_scope, BoardGroupBy, BoardLanes};
use crate::filters::StatusFilter;
use crate::grouping::{group_tasks, GroupContext};
use crate::helpers::GroupBy;
use crate::statuses::StatusKey;

pub use add::{group_add_state, AddSeed, BoardAdd};
pub use status::{shared_status_names, status_name_key, SharedStatus};

/// The no-value key of the assignee, section and team groupings.
pub(crate) const NONE: &str = "none";

/// What a drop into a column (or a lane) writes.
#[derive(Clone, Debug, PartialEq)]
pub enum BoardTarget {
    /// A status: by id (one project's), by name (shared names across projects: each task takes
    /// its own project's status of that name), or by category (the project's first of it).
    Status {
        key: StatusKey,
        status_id: Option<String>,
        name: Option<String>,
    },
    Priority {
        value: Option<PriorityLevel>,
    },
    Assignee {
        value: Option<String>,
    },
    Section {
        value: Option<String>,
    },
    Team {
        value: Option<String>,
    },
    Project {
        value: String,
    },
    /// Waiting on someone or something (TV-U12): a drop adds the entry, it writes no field.
    Waiting {
        kind: TaskWaitingKind,
        reference: Option<String>,
        label: Option<String>,
    },
}

/// What a column or lane leads with (None in a column: nothing).
#[derive(Clone, Debug, PartialEq)]
pub enum BoardMark {
    Status {
        category: TaskStatusCategory,
    },
    /// The List's group mark for the same grouping (priority, project, person, team).
    Group {
        group_by: GroupBy,
        key: String,
    },
    /// An area's dot.
    Dot {
        color: Option<String>,
    },
}

/// One column of the board.
#[derive(Clone, Debug, PartialEq)]
pub struct BoardColumn {
    /// The droppable's id: `col:<dim>:<key>`.
    pub id: String,
    pub key: String,
    pub label: String,
    pub mark: Option<BoardMark>,
    /// What a drop writes; None: it takes no drops (an area, a former member).
    pub target: Option<BoardTarget>,
    /// Shown even when empty (statuses, sections, priorities).
    pub persistent: bool,
    /// Folded until unfolded (Backlog, Won't do).
    pub starts_folded: bool,
    /// The header's "+" (default n).
    pub add: BoardAdd,
    /// Every task in it, in the board's order (completed ones included).
    pub tasks: Vec<Arc<Task>>,
    /// A status column's category: a card names its own status when it differs.
    pub category: Option<TaskStatusCategory>,
    /// One project's own status (its ⋯ edits the project's statuses).
    pub status_id: Option<String>,
    /// A section of the project (its ⋯: Rename, Delete).
    pub section_id: Option<String>,
}

/// One swimlane.
#[derive(Clone, Debug, PartialEq)]
pub struct BoardLane {
    pub key: String,
    pub label: String,
    pub mark: Option<BoardMark>,
    /// What a drop into another lane writes; None: lanes here take no moves (Project lanes).
    pub target: Option<BoardTarget>,
    /// Every task in it, in the board's order.
    pub tasks: Vec<Arc<Task>>,
}

/// A project as the board needs it.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct BoardBucket {
    pub id: String,
    pub is_system: bool,
    pub area_id: Option<String>,
}

/// A section of a project.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct BoardSection {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub position: f64,
}

impl BoardSection {
    pub fn new(id: &str, project_id: &str, name: &str, position: f64) -> Self {
        BoardSection {
            id: id.into(),
            project_id: project_id.into(),
            name: name.into(),
            position,
        }
    }
}

/// A member, in picker order.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct BoardAssignee {
    pub user_id: String,
    pub name: String,
    pub can_take_tasks: bool,
}

impl BoardAssignee {
    pub fn new(user_id: &str, name: &str, can_take_tasks: bool) -> Self {
        BoardAssignee {
            user_id: user_id.into(),
            name: name.into(),
            can_take_tasks,
        }
    }
}

/// An area.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct BoardArea {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    pub position: f64,
}

/// What the board is built from.
#[derive(Clone, Debug, PartialEq)]
pub struct BoardContext {
    /// The page's selection: "all" | "mine" | "today" | "upcoming" | "inbox" | a project id.
    pub scope: String,
    pub group_by: BoardGroupBy,
    pub inbox_id: Option<String>,
    pub can_edit: bool,
    /// Today's date key (the "+" of date-like groups counts from it).
    pub today: String,
    /// Every status this reader can see (the default set and each project's).
    pub statuses: Vec<ProjectStatus>,
    /// The projects in rail order (the Inbox may be among them).
    pub buckets: Vec<BoardBucket>,
    /// Project names by id (an unknown id reads as itself).
    pub bucket_names: HashMap<String, String>,
    pub sections: Vec<BoardSection>,
    /// Teams: id, name.
    pub teams: Vec<(String, String)>,
    /// Members in picker order (me first).
    pub assignees: Vec<BoardAssignee>,
    pub areas: Vec<BoardArea>,
    /// What Filter → Status lets through (None: no Status filter).
    pub status_filter: Option<StatusFilter>,
    /// Waiting on entries of the tasks in view (Group by Waiting on).
    pub waiting: Vec<TaskWaitingEntry>,
}

impl BoardContext {
    pub(crate) fn bucket(&self, id: &str) -> Option<&BoardBucket> {
        self.buckets.iter().find(|b| b.id == id)
    }

    pub(crate) fn bucket_name(&self, id: &str) -> String {
        self.bucket_names
            .get(id)
            .cloned()
            .unwrap_or_else(|| id.to_string())
    }

    pub(crate) fn group_context(&self) -> GroupContext {
        GroupContext {
            bucket_names: self.bucket_names.clone(),
            teams: self.teams.clone(),
            assignees: self
                .assignees
                .iter()
                .map(|a| (a.user_id.clone(), a.name.clone()))
                .collect(),
            ..GroupContext::default()
        }
    }

    /// The Inbox first, then the rail's order.
    pub(crate) fn bucket_order(&self) -> Vec<String> {
        let inbox = self.inbox_id.as_deref();
        inbox
            .map(str::to_string)
            .into_iter()
            .chain(
                self.buckets
                    .iter()
                    .map(|b| b.id.clone())
                    .filter(|id| Some(id.as_str()) != inbox),
            )
            .collect()
    }
}

/// The project a board is one of (a project, or the Inbox), else None.
pub fn board_project(ctx: &BoardContext) -> Option<&BoardBucket> {
    let id = if ctx.scope == "inbox" {
        ctx.inbox_id.as_deref()
    } else if is_project_scope(&ctx.scope) {
        Some(ctx.scope.as_str())
    } else {
        None
    }?;
    ctx.bucket(id)
}

/// The Group by a board really uses: Section only inside a project with a place for sections,
/// Project and Area only across projects.
pub fn effective_board_group(ctx: &BoardContext) -> BoardGroupBy {
    let across = ctx.scope == "all" || ctx.scope == "mine";
    match ctx.group_by {
        BoardGroupBy::Section => match board_project(ctx) {
            Some(p) if !p.is_system => BoardGroupBy::Section,
            _ => BoardGroupBy::Status,
        },
        BoardGroupBy::Bucket | BoardGroupBy::Area if !across => BoardGroupBy::Status,
        g => g,
    }
}

/// The board's columns, in order, each with its tasks (`tasks` already in the board's order).
/// Every task is in exactly one column.
pub fn build_board_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    match effective_board_group(ctx) {
        BoardGroupBy::Section => groups::section_columns(tasks, ctx),
        BoardGroupBy::Assignee => groups::assignee_columns(tasks, ctx),
        BoardGroupBy::Team => groups::team_columns(tasks, ctx),
        BoardGroupBy::Priority => groups::priority_columns(tasks, ctx),
        BoardGroupBy::Bucket => groups::project_columns(tasks, ctx),
        BoardGroupBy::Area => groups::area_columns(tasks, ctx),
        BoardGroupBy::Waiting => groups::waiting_columns(tasks, ctx),
        BoardGroupBy::Status => status::status_columns(tasks, ctx),
    }
}

/// The List grouping a lane kind reads (None for no lanes).
fn lane_group_by(lanes: BoardLanes) -> Option<GroupBy> {
    match lanes {
        BoardLanes::None => None,
        BoardLanes::Assignee => Some(GroupBy::Assignee),
        BoardLanes::Priority => Some(GroupBy::Priority),
        BoardLanes::Bucket => Some(GroupBy::Bucket),
        BoardLanes::Team => Some(GroupBy::Team),
    }
}

pub(crate) fn priority_of(key: &str) -> Option<PriorityLevel> {
    PriorityLevel::parse(key)
}

/// The board's lanes, in the List's order for the same grouping; only lanes with tasks (empty
/// lanes hide, call 85). `BoardLanes::None` gives no lanes.
pub fn build_board_lanes(
    tasks: &[Arc<Task>],
    lanes: BoardLanes,
    ctx: &BoardContext,
) -> Vec<BoardLane> {
    let Some(group_by) = lane_group_by(lanes) else {
        return vec![];
    };
    let mut gctx = ctx.group_context();
    gctx.bucket_order = ctx.bucket_order();
    group_tasks(tasks, group_by, &gctx)
        .into_iter()
        .map(|g| {
            let target = match lanes {
                BoardLanes::Assignee => groups::assignee_target(ctx, &g.key),
                BoardLanes::Team => groups::team_target(ctx, &g.key),
                BoardLanes::Priority => Some(BoardTarget::Priority {
                    value: priority_of(&g.key),
                }),
                _ => None,
            };
            let mark = if lanes == BoardLanes::Priority && g.key == "unset" {
                None
            } else {
                Some(BoardMark::Group {
                    group_by,
                    key: g.key.clone(),
                })
            };
            BoardLane {
                key: g.key,
                label: g.label,
                mark,
                target,
                tasks: g.tasks,
            }
        })
        .collect()
}

/// The lanes a board can offer: Project only across projects.
pub fn effective_lanes(lanes: BoardLanes, scope: &str) -> BoardLanes {
    if lanes == BoardLanes::Bucket && scope != "all" && scope != "mine" {
        BoardLanes::None
    } else {
        lanes
    }
}

/// A cursor key on the board.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GridDir {
    Up,
    Down,
    Left,
    Right,
}

/// Where a cursor key takes the selection: the next card in the column (↑↓), or the nearest card
/// of the next column that has cards (←→). With nothing selected (or a selection off the board)
/// any key starts at the first card. None: nowhere to go. `grid` is (column id, card ids).
pub fn move_in_grid(
    grid: &[(String, Vec<String>)],
    selected: Option<&str>,
    dir: GridDir,
) -> Option<String> {
    let found = selected.and_then(|s| {
        grid.iter()
            .enumerate()
            .find_map(|(c, (_, ids))| ids.iter().position(|i| i == s).map(|at| (c, at)))
    });
    let Some((col, at)) = found else {
        return grid.iter().find_map(|(_, ids)| ids.first().cloned());
    };
    let ids = &grid[col].1;
    match dir {
        GridDir::Up => at.checked_sub(1).map(|i| ids[i].clone()),
        GridDir::Down => ids.get(at + 1).cloned(),
        GridDir::Left => grid[..col]
            .iter()
            .rev()
            .find(|(_, n)| !n.is_empty())
            .map(|(_, n)| n[at.min(n.len() - 1)].clone()),
        GridDir::Right => grid[col + 1..]
            .iter()
            .find(|(_, n)| !n.is_empty())
            .map(|(_, n)| n[at.min(n.len() - 1)].clone()),
    }
}
