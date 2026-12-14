//! A task dropped on the Tasks rail (`dnd/rail-drop.ts`), a drag of a whole selection
//! (`dnd/multi-drop.ts`) and the move keys' step (`row-keys.ts` `stepPosition`).
//!
//! The traps this file exists for:
//!   - **A project task never goes into the Inbox by a drag**: the Inbox row takes the drop and does
//!     nothing, so it can't fall through to whatever lies under it.
//!   - **A drop on a project row carries the subtasks** and lands at the end of that project.
//!   - **A selection's drop is the held task's change copied** to the rest, as one write.

use std::sync::Arc;

use moduo_contracts::model::Task;

use super::{position_next_to, DropNames, DropRef, Edge, Point};
use crate::bulk::{end_positions, positions_after, tasks_word};
use crate::order::positions::between_positions;
use crate::statuses::status_key_of;
use crate::write_plan::BulkWrite;

pub const RAIL_DROP_PREFIX: &str = "rail:";
pub const RAIL_SORT_PREFIX: &str = "railsort:";

/// A box in window px.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RailDropTarget {
    Bucket(String),
    Queue,
    Mine,
}

pub fn rail_droppable_id(target: &RailDropTarget) -> String {
    match target {
        RailDropTarget::Bucket(id) => format!("{RAIL_DROP_PREFIX}bucket:{id}"),
        RailDropTarget::Queue => format!("{RAIL_DROP_PREFIX}queue"),
        RailDropTarget::Mine => format!("{RAIL_DROP_PREFIX}mine"),
    }
}

pub fn as_rail_drop_target(id: &str) -> Option<RailDropTarget> {
    let rest = id.strip_prefix(RAIL_DROP_PREFIX)?;
    match rest {
        "queue" => Some(RailDropTarget::Queue),
        "mine" => Some(RailDropTarget::Mine),
        _ => rest
            .strip_prefix("bucket:")
            .filter(|b| !b.is_empty())
            .map(|b| RailDropTarget::Bucket(b.to_string())),
    }
}

/// Whether a droppable belongs to the rail or the hub, never the centre view's.
pub fn is_side_droppable(id: &str) -> bool {
    id.starts_with(RAIL_DROP_PREFIX) || id.starts_with(RAIL_SORT_PREFIX) || id.starts_with("link:")
}

/// The page's rail branch: the rail rows the pointer is over, none without a pointer.
pub fn rail_hit(pointer: Option<Point>, rects: &[(String, Rect)]) -> Vec<String> {
    let Some(p) = pointer else { return Vec::new() };
    rects
        .iter()
        .filter(|(id, r)| {
            id.starts_with(RAIL_DROP_PREFIX)
                && p.x >= r.left
                && p.x <= r.left + r.width
                && p.y >= r.top
                && p.y <= r.top + r.height
        })
        .map(|(id, _)| id.clone())
        .collect()
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RailDropAction {
    Move { task_id: String, bucket_id: String },
    Queue { task_id: String },
    AssignMe { task_id: String, user_id: String },
}

/// What a drop on a rail row does, or None (the Inbox row; nothing to change).
pub fn rail_drop_action(
    target: &RailDropTarget,
    task: &Task,
    queued: &[String],
    current_user: Option<&str>,
    inbox_id: Option<&str>,
) -> Option<RailDropAction> {
    match target {
        RailDropTarget::Bucket(b) => {
            if Some(b.as_str()) == inbox_id || task.bucket_id == *b {
                return None;
            }
            Some(RailDropAction::Move {
                task_id: task.id.clone(),
                bucket_id: b.clone(),
            })
        }
        RailDropTarget::Queue => {
            if task.category().is_closed() || queued.contains(&task.id) {
                return None;
            }
            Some(RailDropAction::Queue {
                task_id: task.id.clone(),
            })
        }
        RailDropTarget::Mine => {
            let me = current_user?;
            if task.assignee_id.as_deref() == Some(me) {
                return None;
            }
            Some(RailDropAction::AssignMe {
                task_id: task.id.clone(),
                user_id: me.to_string(),
            })
        }
    }
}

/// Moving a task to another project by a drop: a subtask on its own comes out of its parent.
pub fn project_move_write(task: &Task, bucket_id: &str, parent: Option<&Task>) -> BulkWrite {
    let leaves =
        task.parent_id.is_some() && parent.map(|p| p.bucket_id.as_str()) != Some(bucket_id);
    BulkWrite {
        task_id: task.id.clone(),
        bucket_id: Some(bucket_id.to_string()),
        parent_id: leaves.then_some(None),
        ..BulkWrite::default()
    }
}

/// The end of a project's manual order (an empty project takes the very end).
pub fn bucket_end_position(moving: &[String], bucket_id: &str, all: &[Arc<Task>]) -> String {
    let rest: Vec<&Arc<Task>> = all.iter().filter(|t| !moving.contains(&t.id)).collect();
    match rest.iter().rposition(|t| t.bucket_id == bucket_id) {
        None => between_positions(rest.last().map(|t| t.position.as_str()), None),
        Some(i) => between_positions(
            Some(&rest[i].position),
            rest.get(i + 1).map(|t| t.position.as_str()),
        ),
    }
}

/// Every selected task's write for a drop planned on `held`.
pub fn multi_drop_writes(
    write: &BulkWrite,
    held: &Arc<Task>,
    ids: &[String],
    all: &[Arc<Task>],
) -> Vec<BulkWrite> {
    let by_id = |id: &str| all.iter().find(|t| t.id == id);
    let mut chosen: Vec<&Arc<Task>> = ids.iter().filter_map(|id| by_id(id)).collect();
    if !chosen.iter().any(|t| t.id == held.id) {
        chosen.insert(0, held);
    }
    let has_children = |id: &str| all.iter().any(|t| t.parent_id.as_deref() == Some(id));
    let moving: Vec<String> = chosen.iter().map(|t| t.id.clone()).collect();
    let new_parent = write.parent_id.clone().flatten();
    let fits: Vec<&Arc<Task>> = chosen
        .into_iter()
        .filter(|t| {
            if t.id == held.id {
                return true;
            }
            if write.bucket_id.is_some()
                && t.parent_id.as_ref().is_some_and(|p| moving.contains(p))
                && write.parent_id.is_none()
            {
                return false;
            }
            if let Some(p) = &new_parent {
                if t.id == *p || has_children(&t.id) {
                    return false;
                }
                if by_id(p).and_then(|x| x.parent_id.as_deref()) == Some(t.id.as_str()) {
                    return false;
                }
            }
            true
        })
        .collect();
    let rest: Vec<&Arc<Task>> = fits.iter().copied().filter(|t| t.id != held.id).collect();
    let places = write
        .position
        .as_ref()
        .map(|p| positions_after(p, rest.len(), all, &moving));
    let end_places = match (&write.position, &write.bucket_id) {
        (None, Some(b)) => Some(end_positions(fits.len(), b, all, &moving)),
        _ => None,
    };
    let mut out = Vec::new();
    for (i, t) in fits.iter().enumerate() {
        let mut w = BulkWrite {
            task_id: t.id.clone(),
            ..BulkWrite::default()
        };
        if let Some(p) = &write.parent_id {
            if t.parent_id != *p {
                w.parent_id = Some(p.clone());
            }
        }
        if let Some(b) = &write.bucket_id {
            if t.bucket_id != *b {
                w.bucket_id = Some(b.clone());
                let parent = t.parent_id.as_deref().and_then(by_id);
                if w.parent_id.is_none()
                    && parent.is_some_and(|p| !moving.contains(&p.id) && p.bucket_id != *b)
                {
                    w.parent_id = Some(None);
                }
            }
        }
        if let Some(p) = write.priority {
            if t.priority != p {
                w.priority = Some(p);
            }
        }
        if let Some(s) = &write.section_id {
            if t.section_id.clone().flatten() != *s {
                w.section_id = Some(s.clone());
            }
        }
        if let Some(s) = &write.team_id {
            if t.team_id.clone().flatten() != *s {
                w.team_id = Some(s.clone());
            }
        }
        if let Some(a) = &write.assignee_id {
            if t.assignee_id.clone().filter(|x| !x.is_empty()) != *a {
                w.assignee_id = Some(a.clone());
            }
        }
        if let Some(key) = write.status {
            let exact = write.status_id.as_ref();
            if status_key_of(t) != key || exact.is_some_and(|e| t.status_id.as_ref() != Some(e)) {
                w.status = Some(key);
                let bucket = w.bucket_id.as_ref().unwrap_or(&t.bucket_id);
                if exact.is_some() && *bucket == held.bucket_id {
                    w.status_id = write.status_id.clone();
                }
            }
        }
        if t.id == held.id {
            if write.position.is_some() {
                w.position = write.position.clone();
            } else if let (Some(e), true) = (&end_places, w.bucket_id.is_some()) {
                w.position = Some(e[i].clone());
            }
        } else if let Some(p) = &places {
            if let Some(j) = rest.iter().position(|r| r.id == t.id) {
                w.position = Some(p[j].clone());
            }
        } else if let (Some(e), true) = (&end_places, w.bucket_id.is_some()) {
            w.position = Some(e[i].clone());
        }
        if w != (BulkWrite {
            task_id: t.id.clone(),
            ..BulkWrite::default()
        }) {
            out.push(w);
        }
    }
    out
}

/// What the toast says for several ("Moved 4 tasks to Website"), in a drop's grammar.
pub fn multi_drop_label(write: &BulkWrite, n: usize, names: &DropNames) -> String {
    let many = tasks_word(n);
    if let Some(Some(p)) = &write.parent_id {
        return format!("Moved {many} under “{}”", (names.task_title)(p));
    }
    if let Some(b) = &write.bucket_id {
        return format!("Moved {many} to {}", (names.bucket_name)(b));
    }
    if let Some(key) = write.status {
        let own = write
            .status_id
            .as_deref()
            .and_then(|id| (names.status_name)(id));
        return format!(
            "Moved {many} to {}",
            own.unwrap_or_else(|| key.label().to_string())
        );
    }
    if let Some(a) = &write.assignee_id {
        return match a {
            Some(a) => format!("Assigned {many} to {}", (names.assignee_name)(a)),
            None => format!("Unassigned {many}"),
        };
    }
    if let Some(p) = write.priority {
        return match p.map(|p| p.as_str()) {
            Some("low") => format!("Set {many} to Low priority"),
            Some("medium") => format!("Set {many} to Medium priority"),
            Some(_) => format!("Set {many} to High priority"),
            None => format!("Cleared the priority of {many}"),
        };
    }
    if write.section_id.is_some() {
        return format!("Moved {many} to a section");
    }
    if let Some(t) = &write.team_id {
        return match t {
            Some(_) => format!("Routed {many} to a team"),
            None => format!("Cleared the team of {many}"),
        };
    }
    if write.parent_id == Some(None) {
        return format!("Moved {many} out of their parents");
    }
    format!("Moved {many}")
}

/// A Board drop's own words for several: "Moved to In progress · 4 tasks".
pub fn many_label(label: &str, n: usize) -> String {
    if n == 1 {
        label.to_string()
    } else {
        format!("{label} · {}", tasks_word(n))
    }
}

/// ⌥⇧↑ (-1) and ⌥⇧↓ (1): a key past the neighbour among `siblings`, or None at an end.
pub fn step_position(
    all: &[Arc<Task>],
    siblings: &[Arc<Task>],
    task: &Task,
    step: i32,
) -> Option<String> {
    let at = siblings.iter().position(|t| t.id == task.id)?;
    let neighbour = siblings.get(at.checked_add_signed(step as isize)?)?;
    let edge = if step < 0 { Edge::Before } else { Edge::After };
    position_next_to(
        all,
        &DropRef {
            id: neighbour.id.clone(),
            edge,
        },
        &task.id,
    )
}

pub fn step_label(step: i32) -> &'static str {
    if step < 0 {
        "Moved up"
    } else {
        "Moved down"
    }
}
