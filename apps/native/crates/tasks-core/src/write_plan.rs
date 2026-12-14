//! One task's write, decided before anything is sent (`write-plan.ts`, Track A3). A single edit, a
//! drop and a selection's change each ask `plan_task_write` what the write is: whether it may
//! start, what the task shows at once (and the rows that move or leave with it), and the parts each
//! server op is sent. Pure, over plain data: the commands (NT-12) keep their own I/O.
//!
//! The traps: a write is refused without an edit right, on a deleted task, while it (or a subtask a
//! move would carry, MOD-733) is still saving, and in an archived project. Done, Won't do and
//! Backlog leave every queue, but on done my own queue row stays on show until the next reload
//! (`queue_follow_of`). Moving a parent carries its subtasks, done and Won't do ones too. A status
//! change on a repeat advances its pointer unless the change carries the rule itself.

use std::sync::Arc;

use std::collections::{HashMap, HashSet};

use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::model::{Bucket, ProjectStatus, Task, TaskQueueEntry};
use moduo_contracts::task_rows::{
    due_on_to_local_instant, iso_string, with_due_on, TaskFieldPatch,
};
use moduo_contracts::vocab::{PriorityLevel, TaskStatusCategory};
use serde_json::Value;

use crate::change::TaskChange;
use crate::is_unsaved_task_id;
use crate::repeat::recurrence::{recurrence_on_status_change, RecurrenceRule};
use crate::statuses::{
    first_status_of, optimistic_status, status_set_for, StatusFields, StatusKey, StatusTarget,
};
use crate::subtasks::subtasks_by_parent;

/// The commands' "is this task still saving" (`stillSaving`).
pub type StillSaving = Box<dyn Fn(&str) -> bool>;

/// What a write is decided against: plain data, read from the store now (`WritePlanContext`).
pub struct WritePlanContext {
    pub user_id: Option<String>,
    /// May this person edit Tasks here (and is there a store and runtime to write to)?
    pub can_edit: bool,
    /// Tasks of archived projects: read-only until unarchived (TV-U6).
    pub archived_task_ids: HashSet<String>,
    /// Every project, archived ones too.
    pub buckets_by_id: HashMap<String, Bucket>,
    pub statuses: Vec<ProjectStatus>,
    /// Live subtasks by parent, done and Won't do ones too (`children_by_parent_of`).
    pub subtasks_by_parent: HashMap<String, Vec<Arc<Task>>>,
    /// A task the server doesn't have yet (the commands' `stillSaving`); without it, only a
    /// `tmp-` id counts.
    pub still_saving: Option<StillSaving>,
    /// Every queue row I can see, anyone's (TV-D2), and my own line-up.
    pub queue_rows: Vec<TaskQueueEntry>,
    pub my_queue_entries: Vec<TaskQueueEntry>,
    pub now: Timestamp,
    /// The recurrence engine's zone, also the one a due date's day is read in.
    pub zone: String,
}

impl WritePlanContext {
    fn tz(&self) -> TimeZone {
        TimeZone::get(&self.zone).unwrap_or(TimeZone::UTC)
    }

    fn is_still_saving(&self, id: &str) -> bool {
        self.still_saving
            .as_ref()
            .map_or_else(|| is_unsaved_task_id(id), |f| f(id))
    }
}

/// Why a write can't start. `Deleted` is quiet; the rest say so.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WriteRefusal {
    NoEdit,
    Deleted,
    StillSaving,
    Archived,
}

/// The status op's part (`tasks_op_set_status`): the place and the rule ride with it.
#[derive(Clone, Debug, PartialEq)]
pub struct StatusOp {
    pub category: TaskStatusCategory,
    /// What the op is sent: the named status's id, else the category's word.
    pub status: String,
    pub recurrence: Option<Option<Value>>,
    pub position: Option<String>,
}

/// One change the write shows at once (`OverlayChange`).
#[derive(Clone, Debug, PartialEq)]
#[expect(
    clippy::large_enum_variant,
    reason = "short-lived values in a Vec, built once per write; boxing would only add allocations"
)]
pub enum OverlayChange {
    TaskPatch { id: String, fields: TaskChange },
    QueueRemove { id: String },
}

/// What a status change does to the queues (`QueueFollow`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct QueueFollow {
    /// Overlay changes taking the task out of the queues shown.
    pub changes: Vec<OverlayChange>,
    /// The queue rows the server drops with it.
    pub row_ids: Vec<String>,
    /// My row, kept on show until the next reload (a done task of mine).
    pub keep: Option<TaskQueueEntry>,
    /// Reopened: no longer kept on show.
    pub unkeep: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FollowUps {
    /// "Done — next: Tomorrow, 9:00 AM".
    pub next_occurrence: Option<String>,
    /// Out of Backlog or Won't do into an open status: paused reminders may come back.
    pub restore_reminders: bool,
    /// "Still in Backlog · Move to To do" (REPLAN 53).
    pub move_to_todo: bool,
    /// Call 87: into Done from an open status finishes the open subtasks.
    pub finish_open_subtasks: bool,
}

/// A write that may start (`TaskWrite`).
#[derive(Clone, Debug, PartialEq)]
pub struct TaskWrite {
    pub task_id: String,
    /// What the task shows at once: the whole change, normalised.
    pub shown: TaskChange,
    /// Every column one field-level write sends.
    pub columns: TaskFieldPatch,
    /// The field-level part when the status, the scheduled time and the assignee go by their own ops.
    pub fields: TaskFieldPatch,
    pub status: Option<StatusOp>,
    pub assignee_id: Option<Option<String>>,
    pub scheduled_at: Option<Option<String>>,
    pub occurrence_on: Option<String>,
    /// Into another project: one op that carries the subtasks (TV-D8).
    pub moving: bool,
    pub moved_child_ids: Vec<String>,
    pub queue: QueueFollow,
    /// Everything the write shows at once: the task's own patch first.
    pub overlay: Vec<OverlayChange>,
    /// The overlay without the task's own patch.
    pub alongside: Vec<OverlayChange>,
    /// The repeat rule a check-off advanced; None when the change carried its own.
    pub advanced_recurrence: Option<RecurrenceRule>,
    pub follow_ups: FollowUps,
}

#[derive(Clone, Debug, PartialEq)]
pub enum WritePlan {
    Refused {
        reason: WriteRefusal,
        /// The archived project's name, for its refusal.
        project_name: Option<String>,
    },
    Noop,
    Write(Box<TaskWrite>),
}

/// Mirror the server (`queueFollowOf`): done, Won't do, Backlog or deleted (`None`) leaves every
/// queue (TV-D2, TV-D9). A done task of mine stays on show until the next reload; reopening drops it.
pub fn queue_follow_of(
    task_id: &str,
    category: Option<TaskStatusCategory>,
    queue_rows: &[TaskQueueEntry],
    my_queue_entries: &[TaskQueueEntry],
) -> QueueFollow {
    if category.is_some_and(TaskStatusCategory::is_open) {
        return QueueFollow {
            unkeep: true,
            ..QueueFollow::default()
        };
    }
    let rows: Vec<&TaskQueueEntry> = queue_rows.iter().filter(|e| e.task_id == task_id).collect();
    QueueFollow {
        changes: rows
            .iter()
            .map(|e| OverlayChange::QueueRemove { id: e.id.clone() })
            .collect(),
        row_ids: rows.iter().map(|e| e.id.clone()).collect(),
        keep: (category == Some(TaskStatusCategory::Done))
            .then(|| {
                my_queue_entries
                    .iter()
                    .find(|e| e.task_id == task_id)
                    .cloned()
            })
            .flatten(),
        unkeep: false,
    }
}

/// Live subtasks by parent, Won't do ones too: what a move takes along (`childrenByParentOf`).
/// The lists' `subtasks_by_parent_of` leaves Won't do out.
pub fn children_by_parent_of(live_tasks: &[Arc<Task>]) -> HashMap<String, Vec<Arc<Task>>> {
    subtasks_by_parent(live_tasks)
}

/// Someone else's unfiled task handed on into another Inbox (TV-D13) is out of my sight once the
/// assignment saved: it and the steps that went with it are dropped (`handedOutOfSight`).
pub fn handed_out_of_sight(saved: &Task, before: &Task, ctx: &WritePlanContext) -> Vec<String> {
    if saved.bucket_id == before.bucket_id
        || ctx.buckets_by_id.contains_key(&saved.bucket_id)
        || Some(&saved.creator_id) == ctx.user_id.as_ref()
        || saved.assignee_id == ctx.user_id
    {
        return Vec::new();
    }
    let steps = ctx.subtasks_by_parent.get(&saved.id).into_iter().flatten();
    std::iter::once(saved.id.clone())
        .chain(
            steps
                .filter(|t| t.bucket_id == before.bucket_id)
                .map(|t| t.id.clone()),
        )
        .collect()
}

/// A drop's or a selection's write (`TaskDropWrite & BulkWrite`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct BulkWrite {
    pub task_id: String,
    pub parent_id: Option<Option<String>>,
    pub bucket_id: Option<String>,
    pub position: Option<String>,
    pub priority: Option<Option<PriorityLevel>>,
    /// A status key (Backlog is its own), saved as its category (TV-D9).
    pub status: Option<StatusKey>,
    /// The exact status, with `status` as its key.
    pub status_id: Option<String>,
    pub assignee_id: Option<Option<String>>,
    pub section_id: Option<Option<String>>,
    pub team_id: Option<Option<String>>,
    pub due_date: Option<Option<String>>,
    pub occurrence_on: Option<String>,
    pub recurrence: Option<Option<Value>>,
    pub scheduled_at: Option<String>,
}

/// A drop's or a selection's write as the change `plan_task_write` takes (`patchOfWrite`).
pub fn patch_of_write(write: &BulkWrite) -> TaskChange {
    let category = write.status.map(StatusKey::category);
    TaskChange {
        parent_id: write.parent_id.clone(),
        bucket_id: write.bucket_id.clone(),
        position: write.position.clone(),
        priority: write.priority,
        section_id: write.section_id.clone(),
        team_id: write.team_id.clone(),
        assignee_id: write.assignee_id.clone(),
        status_category: category.map(Some),
        status: category.map(TaskStatusCategory::legacy_status),
        status_id: write.status_id.clone().filter(|s| !s.is_empty()).map(Some),
        due_date: write.due_date.clone(),
        occurrence_on: write.occurrence_on.clone(),
        recurrence: write.recurrence.clone(),
        scheduled_at: write.scheduled_at.clone().map(Some),
        ..TaskChange::default()
    }
}

/// Moving a task carries its subtasks in the same server call, but one still saving isn't on the
/// server to carry (MOD-733): the move waits instead.
fn moves_unsaved_subtask(before: &Task, patch: &TaskChange, ctx: &WritePlanContext) -> bool {
    let Some(bucket) = &patch.bucket_id else {
        return false;
    };
    if *bucket == before.bucket_id {
        return false;
    }
    ctx.subtasks_by_parent.get(&before.id).is_some_and(|kids| {
        kids.iter()
            .any(|t| t.deleted_at.is_none() && ctx.is_still_saving(&t.id))
    })
}

fn refusal_of(before: &Task, patch: &TaskChange, ctx: &WritePlanContext) -> Option<WritePlan> {
    let refuse = |reason, project_name| {
        Some(WritePlan::Refused {
            reason,
            project_name,
        })
    };
    if !ctx.can_edit {
        return refuse(WriteRefusal::NoEdit, None);
    }
    if before.deleted_at.is_some() {
        return refuse(WriteRefusal::Deleted, None);
    }
    if is_unsaved_task_id(&before.id) || moves_unsaved_subtask(before, patch, ctx) {
        return refuse(WriteRefusal::StillSaving, None);
    }
    if ctx.archived_task_ids.contains(&before.id) {
        let name = ctx
            .buckets_by_id
            .get(&before.bucket_id)
            .map(|b| b.name.clone());
        return refuse(WriteRefusal::Archived, name);
    }
    None
}

/// Two scheduled times that are the same instant ("…+00:00" and "….000Z").
fn same_instant(a: Option<&str>, b: Option<&str>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => match (a.parse::<Timestamp>(), b.parse::<Timestamp>()) {
            (Ok(x), Ok(y)) => x == y,
            _ => a == b,
        },
        (a, b) => a.is_none() && b.is_none(),
    }
}

fn name_key(name: &str) -> String {
    name.trim().to_lowercase()
}

/// The status a task keeps in `category` once it's in `set`, as the server picks it: its own
/// when the set has it; moved, the status of the same name there, else the category's first. A
/// set this reader can't see (empty) keeps the task's own.
fn kept_status_id(
    before: &Task,
    category: TaskStatusCategory,
    set: &[ProjectStatus],
    statuses: &[ProjectStatus],
) -> Option<String> {
    let own_id = before.status_id.clone().filter(|s| !s.is_empty());
    let Some(id) = own_id else {
        return first_status_of(set, category).map(|s| s.id);
    };
    if set.is_empty() || set.iter().any(|s| s.id == id) {
        return Some(id);
    }
    let same_name = statuses.iter().find(|s| s.id == id).and_then(|own| {
        set.iter()
            .find(|s| s.category == category && name_key(&s.name) == name_key(&own.name))
    });
    same_name
        .map(|s| s.id.clone())
        .or_else(|| first_status_of(set, category).map(|s| s.id))
        .or(Some(id))
}

fn put_status(change: &mut TaskChange, fields: &StatusFields) {
    change.status = Some(fields.status);
    change.status_id = Some(fields.status_id.clone());
    change.status_category = Some(Some(fields.status_category));
}

/// Plan one task's write: refused (and why), nothing to send, or what it shows at once and sends
/// (`planTaskWrite`).
pub fn plan_task_write(before: &Task, patch: &TaskChange, ctx: &WritePlanContext) -> WritePlan {
    if let Some(refusal) = refusal_of(before, patch, ctx) {
        return refusal;
    }
    let tz = ctx.tz();

    // A new due date shows its day at once too (TV-D9).
    let mut change = patch.clone();
    let occurrence_on = change.occurrence_on.take();
    change.due_on = with_due_on(&change.due_date, change.due_on.take(), &tz);
    let assignee_id = change.assignee_id.clone();
    let scheduled_at = change.scheduled_at.clone();

    // A status by category shows the project's status for it at once; the server is told the
    // category. A named status is taken as it is. The set is the project the task ends in.
    let end_bucket = change.bucket_id.as_ref().unwrap_or(&before.bucket_id);
    let set = status_set_for(
        &ctx.statuses,
        ctx.buckets_by_id
            .get(end_bucket)
            .map(|b| (b.id.as_str(), b.is_system)),
    );
    let named_id = change.status_id.clone().flatten().filter(|s| !s.is_empty());
    let asked = change.status_category.flatten().or_else(|| {
        change
            .status
            .map(|s| TaskStatusCategory::normalize(s.as_str()))
    });
    let from = before.category();
    let mut category = None;
    let mut status_fields: Option<StatusFields> = None;
    if let Some(id) = &named_id {
        let c = set
            .iter()
            .find(|s| &s.id == id)
            .map(|s| s.category)
            .or(asked)
            .unwrap_or(from);
        category = Some(c);
        status_fields = Some(StatusFields {
            status_id: Some(id.clone()),
            status_category: c,
            status: c.legacy_status(),
        });
    } else if let Some(c) = asked {
        category = Some(c);
        status_fields = Some(if c == from {
            StatusFields {
                status_id: kept_status_id(before, c, &set, &ctx.statuses),
                status_category: c,
                status: c.legacy_status(),
            }
        } else {
            optimistic_status(before, &StatusTarget::Category(c), &set)
        });
    } else if change
        .bucket_id
        .as_ref()
        .is_some_and(|b| *b != before.bucket_id)
    {
        // Moved without a status change: shown at once, never sent.
        let id = kept_status_id(before, from, &set, &ctx.statuses);
        if id != before.status_id {
            status_fields = Some(StatusFields {
                status: before.status,
                status_id: id,
                status_category: from,
            });
        }
    }

    // Advance-on-done (spec §5d), unless the change carries the rule itself.
    let mut advanced_recurrence = None;
    let mut status_recurrence: Option<Option<Value>> = None;
    if let Some(c) = category {
        if change.recurrence.is_some() {
            status_recurrence = change.recurrence.clone();
        } else {
            advanced_recurrence =
                recurrence_on_status_change(before, c.legacy_status(), ctx.now, &ctx.zone);
            status_recurrence = advanced_recurrence.as_ref().map(|r| Some(r.to_value()));
        }
    }

    // Scheduling a backlog task moves it to To do on the server (REPLAN 53): shown, never sent.
    let to_todo = match (&category, &scheduled_at) {
        (None, Some(Some(at)))
            if !same_instant(Some(at), before.scheduled_at.as_deref())
                && from == TaskStatusCategory::Backlog =>
        {
            Some(optimistic_status(
                before,
                &StatusTarget::Category(TaskStatusCategory::Todo),
                &set,
            ))
        }
        _ => None,
    };

    let status = category.map(|c| StatusOp {
        category: c,
        status: named_id
            .clone()
            .unwrap_or_else(|| c.status_word().to_string()),
        recurrence: status_recurrence.clone(),
        position: change.position.clone(),
    });

    // A status shown by category goes to the server as the category.
    let mut sent = change.clone();
    sent.status_id = named_id.clone().map(Some);
    if let Some(c) = category {
        sent.status_category = Some(Some(c));
        sent.status = Some(c.legacy_status());
    }
    if status_recurrence.is_some() {
        sent.recurrence = status_recurrence.clone();
    }
    let columns = sent.editable_fields();
    let mut fields = columns.clone();
    fields.status = None;
    fields.status_id = None;
    fields.status_category = None;
    fields.scheduled_at = None;
    if status.is_some() {
        fields.recurrence = None;
        fields.position = None;
    }

    let nothing_else = status.is_none() && assignee_id.is_none() && occurrence_on.is_none();
    let empty = TaskFieldPatch::default();
    if nothing_else && columns == empty {
        return WritePlan::Noop;
    }
    // A scheduled time on its own that's already the task's changes nothing.
    if nothing_else
        && fields == empty
        && scheduled_at
            .as_ref()
            .is_some_and(|at| same_instant(at.as_deref(), before.scheduled_at.as_deref()))
    {
        return WritePlan::Noop;
    }

    let mut shown = change.clone();
    if let Some(day) = &occurrence_on {
        shown.due_on = Some(Some(day.clone()));
        shown.due_date = Some(due_on_to_local_instant(Some(day), &tz));
    }
    if let Some(f) = &status_fields {
        put_status(&mut shown, f);
    }
    if let Some(f) = &to_todo {
        put_status(&mut shown, f);
    }
    if status_recurrence.is_some() {
        shown.recurrence = status_recurrence.clone();
    }

    // Moving a parent takes its subtasks along (TV-P0, TV-D8).
    let moving = change
        .bucket_id
        .as_ref()
        .is_some_and(|b| *b != before.bucket_id);
    let moved_child_ids: Vec<String> = if moving {
        ctx.subtasks_by_parent
            .get(&before.id)
            .into_iter()
            .flatten()
            .filter(|t| {
                t.deleted_at.is_none()
                    && !is_unsaved_task_id(&t.id)
                    && Some(&t.bucket_id) != change.bucket_id.as_ref()
            })
            .map(|t| t.id.clone())
            .collect()
    } else {
        Vec::new()
    };

    // Done, Won't do or Backlog leaves every queue on the server (TV-D2).
    let queue = match category {
        None => QueueFollow::default(),
        Some(c) => queue_follow_of(&before.id, Some(c), &ctx.queue_rows, &ctx.my_queue_entries),
    };

    let alongside: Vec<OverlayChange> = moved_child_ids
        .iter()
        .map(|id| OverlayChange::TaskPatch {
            id: id.clone(),
            fields: TaskChange {
                bucket_id: change.bucket_id.clone(),
                ..TaskChange::default()
            },
        })
        .chain(queue.changes.iter().cloned())
        .collect();
    let own = OverlayChange::TaskPatch {
        id: before.id.clone(),
        fields: TaskChange {
            updated_at: Some(iso_string(ctx.now)),
            ..shown.clone()
        },
    };
    let overlay: Vec<OverlayChange> = std::iter::once(own)
        .chain(alongside.iter().cloned())
        .collect();

    let backlog = from == TaskStatusCategory::Backlog;
    let new_assignee =
        matches!(&assignee_id, Some(Some(a)) if Some(a) != before.assignee_id.as_ref());
    let new_due = matches!(&change.due_date, Some(Some(d)) if Some(d) != before.due_date.as_ref());
    let follow_ups = FollowUps {
        next_occurrence: (category == Some(TaskStatusCategory::Done))
            .then(|| {
                advanced_recurrence
                    .as_ref()
                    .and_then(|r| r.next_occurrence.clone())
            })
            .flatten(),
        restore_reminders: category.is_some_and(TaskStatusCategory::is_open)
            && matches!(
                from,
                TaskStatusCategory::Backlog | TaskStatusCategory::WontDo
            ),
        move_to_todo: backlog
            && category.is_none()
            && to_todo.is_none()
            && (new_assignee || new_due),
        finish_open_subtasks: category == Some(TaskStatusCategory::Done) && !from.is_closed(),
    };

    WritePlan::Write(Box::new(TaskWrite {
        task_id: before.id.clone(),
        shown,
        columns,
        fields,
        status,
        assignee_id,
        scheduled_at,
        occurrence_on,
        moving,
        moved_child_ids,
        queue,
        overlay,
        alongside,
        advanced_recurrence,
        follow_ups,
    }))
}
