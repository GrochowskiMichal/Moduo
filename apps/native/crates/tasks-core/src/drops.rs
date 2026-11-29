//! Where a List drag lands (`dnd/drop-mode.ts`, tasks-v3 §4, TV-U4), pure: one gesture, two outcomes,
//! decided from the raw pointer. Left of the subtask indent (`NEST_INDENT_PX` into the row) reorders,
//! drawn as an insertion line on the hovered row's top or bottom; right of it makes a subtask of the
//! hovered row. Dropping into another group rewrites that group's field. A reorder writes a
//! position only in one project's manual order; sorted, it's refused and the line becomes the
//! sorted note; across projects there's no reorder and no position at all.
//!
//! The traps this file exists for:
//!   - **Resolve from the raw pointer and the rects measured now**, on every move and again at the
//!     drop, so what the line shows is what the drop does (`.claude/rules/ui-drag.md`).
//!   - **A position lands next to the ref among every task** (`position_next_to`), done and hidden
//!     ones included, so it can never equal a hidden task's key.
//!   - **A placed move into another project keeps its place** when it's already there, or the move
//!     would send it to the project's end (#329).

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::PriorityLevel;

use crate::order::DragOrder;
use crate::positions::between_positions;
use crate::statuses::{status_group_of, StatusKey};
use crate::subtasks::can_nest_under;
use crate::GroupBy;

#[path = "drop_write.rs"]
mod write;
pub use write::{drop_label, undo_write, write_from_plan, DropNames, UndoWrite};
#[path = "drop_rail.rs"]
mod rail;
pub use rail::*;
#[path = "drop_board.rs"]
mod board;
pub use board::*;

/// How far into a row (px) the pointer must be to nest instead of reorder: the nested-row indent.
pub const NEST_INDENT_PX: f32 = 40.0;

/// The "no value" key of the assignee, section and team groupings.
const NO_KEY: &str = "none";

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

/// A row's box in window px, measured now.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RowRect {
    pub left: f32,
    pub top: f32,
    pub height: f32,
}

/// What the pointer is over in the List, measured at the moment of asking.
#[derive(Clone, Debug, PartialEq)]
#[expect(
    clippy::large_enum_variant,
    reason = "one short-lived value per pointer move; boxing would only add an allocation"
)]
pub enum ListPointerTarget {
    Row {
        task: Task,
        /// 0 = a top-level row, 1 = a subtask nested under its parent here.
        depth: u8,
        /// The group the row is listed in (a subtask: its parent's group).
        group_key: String,
        rect: RowRect,
        /// An expanded parent: the last of its subtasks showing beneath it.
        last_child_id: Option<String>,
    },
    Group {
        group_key: String,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Edge {
    Before,
    After,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LineEdge {
    Top,
    Bottom,
}

/// The task the dragged one lands next to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DropRef {
    pub id: String,
    pub edge: Edge,
}

/// Where the insertion line is drawn.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DropLine {
    pub id: String,
    pub edge: LineEdge,
}

/// What a drop here would do, as the List draws it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ListDropHover {
    Reorder {
        reference: DropRef,
        line: DropLine,
        depth: u8,
        /// The new parent (None = top level).
        parent_id: Option<String>,
        /// The group the task lands in (top level only).
        group_key: Option<String>,
    },
    /// A reorder a sorted order refuses: the sorted note takes the line's place.
    Sorted { line: DropLine },
    /// Make the dragged task a subtask of `target_id`.
    Nest { target_id: String },
    /// Into a group as a whole: its field changes. `place`: it goes first in it.
    Group {
        group_key: String,
        parent_id: Option<String>,
        place: bool,
    },
}

/// What `resolve_list_hover` reads.
pub struct HoverInput<'a> {
    pub active: &'a Task,
    /// The dragged row is a subtask nested under its parent in this view.
    pub active_nested: bool,
    /// The group key the active task's own field puts it in.
    pub active_group_key: &'a str,
    pub has_children: &'a dyn Fn(&str) -> bool,
    pub pointer: Point,
    pub over: Option<&'a ListPointerTarget>,
    pub order: DragOrder,
    /// Whether the task may move into another group (`group_accepts`).
    pub accepts: &'a dyn Fn(&str) -> bool,
    /// Whether it may become a subtask of the parent (the parent's project).
    pub can_nest_into: &'a dyn Fn(&Task) -> bool,
}

/// Whether a task may be dropped into another group, whose field it then takes.
pub fn group_accepts(
    group_by: GroupBy,
    key: &str,
    active: &Task,
    inbox_id: Option<&str>,
    assignable: &[String],
) -> bool {
    match group_by {
        GroupBy::Status | GroupBy::Priority | GroupBy::Section | GroupBy::Team => true,
        GroupBy::Assignee => key == NO_KEY || assignable.iter().any(|a| a == key),
        GroupBy::Bucket => can_move_into(key, active, inbox_id),
        _ => false,
    }
}

/// A task can move to a project; into the Inbox only from the Inbox.
pub fn can_move_into(bucket_id: &str, active: &Task, inbox_id: Option<&str>) -> bool {
    Some(bucket_id) != inbox_id || Some(active.bucket_id.as_str()) == inbox_id
}

fn group(key: &str, parent: Option<String>, place: bool) -> ListDropHover {
    ListDropHover::Group {
        group_key: key.to_string(),
        parent_id: parent,
        place,
    }
}

pub fn resolve_list_hover(input: &HoverInput<'_>) -> Option<ListDropHover> {
    let active = input.active;
    let over = input.over?;
    let manual = input.order == DragOrder::Manual;
    // Where the task sits now, in this view's terms.
    let current_parent = if input.active_nested {
        active.parent_id.clone()
    } else {
        None
    };
    // At top level: keep a not-nested-here subtask's parent; a nested one comes out.
    let top_parent = if input.active_nested {
        None
    } else {
        active.parent_id.clone()
    };

    let (target, depth, group_key, rect, last_child_id) = match over {
        ListPointerTarget::Group { group_key } => {
            if group_key != input.active_group_key {
                if !(input.accepts)(group_key) {
                    return None;
                }
                return Some(group(group_key, top_parent, manual));
            }
            if manual {
                return Some(group(group_key, top_parent, true));
            }
            return input.active_nested.then(|| group(group_key, None, false));
        }
        ListPointerTarget::Row {
            task,
            depth,
            group_key,
            rect,
            last_child_id,
        } => (task, *depth, group_key, rect, last_child_id),
    };
    if target.id == active.id {
        return None;
    }

    let in_nest_zone = input.pointer.x >= rect.left + NEST_INDENT_PX;
    if depth == 0
        && in_nest_zone
        && can_nest_under(active, target, input.has_children)
        && (input.can_nest_into)(target)
    {
        return Some(ListDropHover::Nest {
            target_id: target.id.clone(),
        });
    }

    let lower = input.pointer.y >= rect.top + rect.height / 2.0;
    let edge = if lower { Edge::After } else { Edge::Before };
    let line_edge = if lower {
        LineEdge::Bottom
    } else {
        LineEdge::Top
    };

    if depth == 1 {
        let parent_id = target.parent_id.clone().filter(|p| !p.is_empty())?;
        if parent_id == active.id || (input.has_children)(&active.id) {
            return None;
        }
        let line = DropLine {
            id: target.id.clone(),
            edge: line_edge,
        };
        // A parent's subtasks keep their own order in every view.
        if manual || current_parent.as_deref() == Some(parent_id.as_str()) {
            return Some(ListDropHover::Reorder {
                reference: DropRef {
                    id: target.id.clone(),
                    edge,
                },
                line,
                depth: 1,
                parent_id: Some(parent_id),
                group_key: None,
            });
        }
        return Some(ListDropHover::Nest {
            target_id: parent_id,
        });
    }

    // Below an expanded parent the line sits under its last subtask.
    let line = match (lower, last_child_id) {
        (true, Some(last)) => DropLine {
            id: last.clone(),
            edge: LineEdge::Bottom,
        },
        _ => DropLine {
            id: target.id.clone(),
            edge: line_edge,
        },
    };
    let changes_group = group_key != input.active_group_key;
    if changes_group && !(input.accepts)(group_key) {
        return None;
    }
    if manual {
        return Some(ListDropHover::Reorder {
            reference: DropRef {
                id: target.id.clone(),
                edge,
            },
            line,
            depth: 0,
            parent_id: top_parent,
            group_key: Some(group_key.clone()),
        });
    }
    if !changes_group && !input.active_nested {
        return (input.order == DragOrder::Sorted).then_some(ListDropHover::Sorted { line });
    }
    Some(group(group_key, top_parent, false))
}

// ── turning a hover into writes ──────────────────────────────────────────────

/// The group's field (status / priority / assignee / section / team).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct GroupFieldPatch {
    pub status: Option<StatusKey>,
    pub status_id: Option<String>,
    pub priority: Option<Option<PriorityLevel>>,
    pub assignee_id: Option<Option<String>>,
    pub section_id: Option<Option<String>>,
    pub team_id: Option<Option<String>>,
}

/// The writes a List drop makes. Absent fields don't change.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ListDropPlan {
    pub task_id: String,
    pub parent_id: Option<Option<String>>,
    pub position: Option<String>,
    pub fields: Option<GroupFieldPatch>,
    pub bucket_id: Option<String>,
}

fn none_or(key: &str) -> Option<String> {
    (key != NO_KEY).then(|| key.to_string())
}

/// The field a group stands for, for a task dropped into it. None: nothing to write.
pub fn group_field_patch(
    group_by: GroupBy,
    key: &str,
    statuses: &[ProjectStatus],
) -> Option<GroupFieldPatch> {
    let p = GroupFieldPatch::default();
    Some(match group_by {
        GroupBy::Status => {
            let g = status_group_of(key, statuses)?;
            GroupFieldPatch {
                status: Some(g.key),
                status_id: g.status.map(|s| s.id),
                ..p
            }
        }
        GroupBy::Priority => GroupFieldPatch {
            priority: Some(match key {
                "high" => Some(PriorityLevel::High),
                "medium" => Some(PriorityLevel::Medium),
                "low" => Some(PriorityLevel::Low),
                _ => None,
            }),
            ..p
        },
        GroupBy::Assignee => GroupFieldPatch {
            assignee_id: Some(none_or(key)),
            ..p
        },
        GroupBy::Section => GroupFieldPatch {
            section_id: Some(none_or(key)),
            ..p
        },
        GroupBy::Team => GroupFieldPatch {
            team_id: Some(none_or(key)),
            ..p
        },
        _ => return None,
    })
}

/// A key right next to `reference` among every task, wherever it lives.
pub fn position_next_to(all: &[Task], reference: &DropRef, moving_id: &str) -> Option<String> {
    let rest: Vec<&Task> = all.iter().filter(|t| t.id != moving_id).collect();
    let i = rest.iter().position(|t| t.id == reference.id)?;
    let at = rest[i].position.as_str();
    // A neighbour with the ref's own key can't be split from it: the nearest different key.
    match reference.edge {
        Edge::Before => {
            let prev = rest[..i].iter().rev().find(|t| t.position.as_str() < at);
            Some(between_positions(
                prev.map(|t| t.position.as_str()),
                Some(at),
            ))
        }
        Edge::After => {
            let next = rest[i + 1..].iter().find(|t| t.position.as_str() > at);
            Some(between_positions(
                Some(at),
                next.map(|t| t.position.as_str()),
            ))
        }
    }
}

fn already_there(all: &[Task], reference: &DropRef, moving_id: &str) -> bool {
    let i = all.iter().position(|t| t.id == moving_id);
    let j = all.iter().position(|t| t.id == reference.id);
    match (i, j) {
        (Some(i), Some(j)) => match reference.edge {
            Edge::Before => i + 1 == j,
            Edge::After => i == j + 1,
        },
        _ => false,
    }
}

/// What `plan_list_drop` reads.
pub struct PlanInput<'a> {
    pub hover: &'a ListDropHover,
    pub active: &'a Task,
    pub active_group_key: &'a str,
    pub group_by: GroupBy,
    /// Every task, in position order.
    pub all_by_position: &'a [Task],
    /// Each group's task ids in order, hidden completed ones included.
    pub group_tasks: &'a dyn Fn(&str) -> Vec<String>,
    pub statuses: &'a [ProjectStatus],
}

pub fn plan_list_drop(input: &PlanInput<'_>) -> Option<ListDropPlan> {
    let active = input.active;
    let all = input.all_by_position;
    let by_id = |id: &str| all.iter().find(|t| t.id == id);
    let mut plan = ListDropPlan {
        task_id: active.id.clone(),
        ..ListDropPlan::default()
    };
    match input.hover {
        ListDropHover::Sorted { .. } => return None,
        ListDropHover::Nest { target_id } => {
            plan.parent_id = Some(Some(target_id.clone()));
            if let Some(parent) = by_id(target_id).filter(|p| p.bucket_id != active.bucket_id) {
                plan.bucket_id = Some(parent.bucket_id.clone());
            }
            return Some(plan);
        }
        _ => {}
    }
    let into_group = |plan: &mut ListDropPlan, key: &str| {
        if key == input.active_group_key {
            return;
        }
        if input.group_by == GroupBy::Bucket {
            plan.bucket_id = Some(key.to_string());
        } else if let Some(f) = group_field_patch(input.group_by, key, input.statuses) {
            plan.fields = Some(f);
        }
    };
    let place_at = |plan: &mut ListDropPlan, reference: &DropRef| {
        if already_there(all, reference, &active.id) {
            if plan.bucket_id.is_some() {
                plan.position = Some(active.position.clone());
            }
            return;
        }
        if let Some(p) = position_next_to(all, reference, &active.id) {
            plan.position = Some(p);
        }
    };
    let hover_parent = match input.hover {
        ListDropHover::Reorder { parent_id, .. } | ListDropHover::Group { parent_id, .. } => {
            parent_id.clone()
        }
        _ => None,
    };
    if active.parent_id != hover_parent {
        plan.parent_id = Some(hover_parent.clone());
    }
    match input.hover {
        ListDropHover::Group {
            group_key, place, ..
        } => {
            into_group(&mut plan, group_key);
            if *place {
                let first = (input.group_tasks)(group_key)
                    .into_iter()
                    .find(|id| *id != active.id);
                if let Some(first) = first {
                    place_at(
                        &mut plan,
                        &DropRef {
                            id: first,
                            edge: Edge::Before,
                        },
                    );
                }
            }
        }
        ListDropHover::Reorder {
            reference,
            depth,
            parent_id,
            group_key,
            ..
        } => {
            if *depth == 0 {
                if let Some(k) = group_key {
                    into_group(&mut plan, k);
                }
            }
            if *depth == 1 {
                if let Some(parent) = parent_id
                    .as_deref()
                    .and_then(by_id)
                    .filter(|p| p.bucket_id != active.bucket_id)
                {
                    plan.bucket_id = Some(parent.bucket_id.clone());
                }
            }
            place_at(&mut plan, reference);
        }
        _ => {}
    }
    // A subtask moved to another project on its own comes out to the top level there.
    let parent_after = match &plan.parent_id {
        Some(p) => p.clone(),
        None => active.parent_id.clone(),
    };
    if let (Some(bucket), Some(parent)) = (&plan.bucket_id, parent_after) {
        if by_id(&parent).is_none_or(|p| &p.bucket_id != bucket) {
            plan.parent_id = Some(None);
        }
    }
    let writes = plan.parent_id.is_some()
        || plan
            .position
            .as_ref()
            .is_some_and(|p| *p != active.position)
        || plan.fields.is_some()
        || plan.bucket_id.is_some();
    writes.then_some(plan)
}
