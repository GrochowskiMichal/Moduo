//! What a Board drop does (`dnd/board-drop.ts`, TV-U4, TV-U11), pure: no UI, no IO.
//!
//! Within a cell (a column, or a column's part of a lane) it reorders, only where the board is one
//! project's manual order; sorted, it asks to switch back; across projects there's nothing to
//! reorder. Into another column the column's field changes (a status, a section, a person, a team,
//! a priority, a project: its subtasks follow), and into another lane the lane's; the place only
//! where the order is manual. The result is a `BulkWrite`, saved by the existing drop command.
//!
//! The traps this file exists for:
//!   - **A project task never goes into the Inbox column**: a shared task never turns private by a
//!     drop (`target_accepts`, `can_move_into`).
//!   - **Project lanes never move a project**: a lane without a target takes no moves, so moving a
//!     task to another project stays a deliberate Move (call 85). A column without a field (an
//!     area) takes nothing either.

use std::sync::Arc;

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::TaskWaitingKind;

use super::{can_move_into, project_move_write};
use crate::board::{status_name_key, BoardTarget};
use crate::order::reorder::board_drop_position;
use crate::order::DragOrder;
use crate::write_plan::BulkWrite;

/// A cell's column.
#[derive(Clone, Debug, PartialEq)]
pub struct BoardCellColumn {
    pub id: String,
    pub label: String,
    pub target: Option<BoardTarget>,
}

/// A cell's lane, when the board has lanes.
#[derive(Clone, Debug, PartialEq)]
pub struct BoardCellLane {
    pub key: String,
    pub label: String,
    pub target: Option<BoardTarget>,
}

/// One place on the board a card can be dropped.
#[derive(Clone, Debug, PartialEq)]
pub struct BoardCellRef {
    /// The droppable's id.
    pub id: String,
    pub column: BoardCellColumn,
    pub lane: Option<BoardCellLane>,
    /// Every task in the cell, in order, hidden completed ones included.
    pub all: Vec<Arc<Task>>,
}

/// The Waiting on entry a drop adds (TV-U12).
#[derive(Clone, Debug, PartialEq)]
pub struct BoardWaitingEntry {
    pub kind: TaskWaitingKind,
    pub reference: Option<String>,
    pub label: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
#[expect(
    clippy::large_enum_variant,
    reason = "one short-lived value per drop; boxing would only add an allocation"
)]
pub enum BoardDropDecision {
    /// Nothing happens.
    None,
    /// Sorted: nothing moves; the toast asks to go back to manual order.
    AskManual,
    Write {
        write: BulkWrite,
        label: String,
    },
    /// Into a Waiting on column: the task waits on that one too.
    Waiting {
        entry: BoardWaitingEntry,
        label: String,
    },
}

pub struct BoardDropContext<'a> {
    pub inbox_id: Option<&'a str>,
    /// A project's statuses (the Inbox's: the workspace default).
    pub statuses_for: &'a dyn Fn(&str) -> Vec<ProjectStatus>,
    /// The task's parent, when it has one (a project move may detach it).
    pub parent: Option<&'a Task>,
    /// The reader, so a toast says "Assigned to you" (MOD-137).
    pub self_id: Option<&'a str>,
}

/// Whether a column or lane is the reader's own: theirs to take, or waiting on them (MOD-137).
pub fn is_self_target(target: Option<&BoardTarget>, self_id: Option<&str>) -> bool {
    let Some(me) = self_id.filter(|s| !s.is_empty()) else {
        return false;
    };
    match target {
        Some(BoardTarget::Assignee { value }) => value.as_deref() == Some(me),
        Some(BoardTarget::Waiting {
            kind: TaskWaitingKind::Person,
            reference,
            ..
        }) => reference.as_deref() == Some(me),
        _ => false,
    }
}

/// A target's name inside a sentence: "you" when it names the reader, else the label.
pub fn target_name(target: Option<&BoardTarget>, label: &str, self_id: Option<&str>) -> String {
    if is_self_target(target, self_id) {
        "you".into()
    } else {
        label.into()
    }
}

/// Whether a target takes this task: never the Inbox for a project's task.
pub fn target_accepts(target: Option<&BoardTarget>, task: &Task, inbox_id: Option<&str>) -> bool {
    match target {
        None => false,
        Some(BoardTarget::Project { value }) => can_move_into(value, task, inbox_id),
        Some(_) => true,
    }
}

/// The fields a target writes on one task, as a write without a position (None: it doesn't take it).
pub fn target_write(
    target: &BoardTarget,
    task: &Task,
    ctx: &BoardDropContext<'_>,
) -> Option<BulkWrite> {
    let base = BulkWrite {
        task_id: task.id.clone(),
        ..BulkWrite::default()
    };
    Some(match target {
        BoardTarget::Status {
            key,
            status_id,
            name,
        } => {
            // Shared names across projects: the task's own project's status of that name (53a),
            // else the category's first.
            let status_id = status_id.clone().or_else(|| {
                let name = name.as_deref()?;
                (ctx.statuses_for)(&task.bucket_id)
                    .into_iter()
                    .find(|s| status_name_key(&s.name) == name)
                    .map(|s| s.id)
            });
            BulkWrite {
                status: Some(*key),
                status_id,
                ..base
            }
        }
        BoardTarget::Priority { value } => BulkWrite {
            priority: Some(*value),
            ..base
        },
        BoardTarget::Assignee { value } => BulkWrite {
            assignee_id: Some(value.clone()),
            ..base
        },
        BoardTarget::Section { value } => BulkWrite {
            section_id: Some(value.clone()),
            ..base
        },
        BoardTarget::Team { value } => BulkWrite {
            team_id: Some(value.clone()),
            ..base
        },
        BoardTarget::Project { value } => {
            if !can_move_into(value, task, ctx.inbox_id) {
                return None;
            }
            project_move_write(task, value, ctx.parent)
        }
        // Not a field: `plan_board_drop` answers with the entry to add.
        BoardTarget::Waiting { .. } => return None,
    })
}

/// What the Undo toast says for a target, in the one grammar (TV-U4).
pub fn target_label(target: &BoardTarget, name: &str) -> String {
    match target {
        BoardTarget::Assignee { value } => match value {
            Some(_) => format!("Assigned to {name}"),
            None => "Unassigned".into(),
        },
        BoardTarget::Priority { value } => match value {
            Some(_) => format!("Set to {name}"),
            None => "Priority cleared".into(),
        },
        BoardTarget::Team { value } => match value {
            Some(_) => format!("Routed to {name}"),
            None => "Team cleared".into(),
        },
        BoardTarget::Waiting { .. } => format!("Waiting on {name}"),
        _ => format!("Moved to {name}"),
    }
}

/// Lays `fields` over `write`: every field `fields` sets wins.
fn merge(write: &mut BulkWrite, fields: BulkWrite) {
    macro_rules! take {
        ($($f:ident),*) => { $( if fields.$f.is_some() { write.$f = fields.$f; } )* };
    }
    take!(
        parent_id,
        bucket_id,
        position,
        priority,
        status,
        status_id,
        assignee_id,
        section_id,
        team_id,
        due_date,
        occurrence_on,
        recurrence,
        scheduled_at
    );
}

/// What `plan_board_drop` reads.
pub struct BoardDropInput<'a> {
    pub task: &'a Task,
    pub source: &'a BoardCellRef,
    pub dest: &'a BoardCellRef,
    /// The card it was dropped on, or None for the cell itself (its end).
    pub over_id: Option<&'a str>,
    pub order: DragOrder,
    pub ctx: &'a BoardDropContext<'a>,
}

pub fn plan_board_drop(input: &BoardDropInput<'_>) -> BoardDropDecision {
    let BoardDropInput {
        task,
        source,
        dest,
        order,
        ctx,
        ..
    } = *input;
    let same = source.id == dest.id;
    let position = (order == DragOrder::Manual)
        .then(|| {
            let dest_all = if same { &source.all } else { &dest.all };
            board_drop_position(&task.id, input.over_id, &source.all, dest_all)
        })
        .flatten();

    if same {
        return match (order, position) {
            (DragOrder::Sorted, _) => BoardDropDecision::AskManual,
            (DragOrder::Manual, Some(position)) => BoardDropDecision::Write {
                write: BulkWrite {
                    task_id: task.id.clone(),
                    position: Some(position),
                    ..BulkWrite::default()
                },
                label: "Moved".into(),
            },
            _ => BoardDropDecision::None,
        };
    }

    let column_moved = source.column.id != dest.column.id;
    let lane_key = |c: &BoardCellRef| c.lane.as_ref().map(|l| l.key.clone());
    let lane_moved = lane_key(source) != lane_key(dest);
    let mut write = BulkWrite {
        task_id: task.id.clone(),
        ..BulkWrite::default()
    };
    let mut label = "Moved".to_string();
    if column_moved {
        if let Some(
            target @ BoardTarget::Waiting {
                kind,
                reference,
                label: words,
            },
        ) = &dest.column.target
        {
            let name = target_name(Some(target), &dest.column.label, ctx.self_id);
            return BoardDropDecision::Waiting {
                entry: BoardWaitingEntry {
                    kind: *kind,
                    reference: reference.clone(),
                    label: words.clone(),
                },
                label: target_label(target, &name),
            };
        }
        let Some(target) = &dest.column.target else {
            return BoardDropDecision::None;
        };
        let Some(fields) = target_write(target, task, ctx) else {
            return BoardDropDecision::None;
        };
        merge(&mut write, fields);
        label = target_label(
            target,
            &target_name(Some(target), &dest.column.label, ctx.self_id),
        );
    }
    if lane_moved {
        let Some(lane) = &dest.lane else {
            return BoardDropDecision::None;
        };
        let Some(target) = &lane.target else {
            return BoardDropDecision::None;
        };
        let Some(fields) = target_write(target, task, ctx) else {
            return BoardDropDecision::None;
        };
        merge(&mut write, fields);
        if !column_moved {
            label = target_label(target, &target_name(Some(target), &lane.label, ctx.self_id));
        }
    }
    if position.is_some() {
        write.position = position;
    }
    BoardDropDecision::Write { write, label }
}
