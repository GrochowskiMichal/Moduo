//! One task's change, as the commands and the write plan pass it (`Partial<Task>` in TypeScript).
//!
//! The trap: a change tells "not set" from "set to nothing". A field that can be null is
//! `Option<Option<T>>` (`None` not set, `Some(None)` cleared); one that is never null in the model
//! is `Option<T>`. Applying a change touches only what it sets.

use moduo_contracts::model::Task;
use moduo_contracts::task_rows::TaskFieldPatch;
use moduo_contracts::vocab::{EnergyLevel, PriorityLevel, TaskStatus, TaskStatusCategory};
use serde_json::Value;

/// A task's change (`Partial<Task>`, plus a repeat's occurrence moving to a day: `WritePatch`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TaskChange {
    pub title: Option<String>,
    pub description: Option<String>,
    pub bucket_id: Option<String>,
    pub parent_id: Option<Option<String>>,
    pub assignee_id: Option<Option<String>>,
    pub due_date: Option<Option<String>>,
    pub due_on: Option<Option<String>>,
    pub due_time: Option<Option<String>>,
    pub scheduled_at: Option<Option<String>>,
    pub duration_minutes: Option<Option<i64>>,
    pub estimate_minutes: Option<Option<i64>>,
    pub recurrence: Option<Option<Value>>,
    pub energy_level: Option<Option<EnergyLevel>>,
    pub priority: Option<Option<PriorityLevel>>,
    pub status: Option<TaskStatus>,
    pub status_id: Option<Option<String>>,
    pub status_category: Option<Option<TaskStatusCategory>>,
    pub committed_for: Option<Option<String>>,
    pub commit_order: Option<Option<i64>>,
    pub reschedule_count: Option<i64>,
    pub position: Option<String>,
    pub section_id: Option<Option<String>>,
    pub team_id: Option<Option<String>>,
    pub completed_at: Option<Option<String>>,
    pub completed_by: Option<Option<String>>,
    pub deleted_at: Option<Option<String>>,
    pub updated_at: Option<String>,
    /// A repeat's one occurrence moves to this day (`tasks_op_move_occurrence`): never a column.
    pub occurrence_on: Option<String>,
}

fn set<T: Clone>(target: &mut T, value: &Option<T>) {
    if let Some(v) = value {
        *target = v.clone();
    }
}

impl TaskChange {
    /// The task as it shows with this change (`{ ...task, ...change }`).
    pub fn apply_to(&self, task: &Task) -> Task {
        let mut t = task.to_owned_row();
        set(&mut t.title, &self.title);
        set(&mut t.description, &self.description);
        set(&mut t.bucket_id, &self.bucket_id);
        set(&mut t.parent_id, &self.parent_id);
        set(&mut t.assignee_id, &self.assignee_id);
        set(&mut t.due_date, &self.due_date);
        set(&mut t.due_on, &self.due_on);
        set(&mut t.due_time, &self.due_time);
        set(&mut t.scheduled_at, &self.scheduled_at);
        set(&mut t.duration_minutes, &self.duration_minutes);
        if let Some(v) = self.estimate_minutes {
            t.estimate_minutes = Some(v);
        }
        set(&mut t.recurrence, &self.recurrence);
        set(&mut t.energy_level, &self.energy_level);
        set(&mut t.priority, &self.priority);
        set(&mut t.status, &self.status);
        set(&mut t.status_id, &self.status_id);
        set(&mut t.status_category, &self.status_category);
        set(&mut t.committed_for, &self.committed_for);
        set(&mut t.commit_order, &self.commit_order);
        set(&mut t.reschedule_count, &self.reschedule_count);
        set(&mut t.position, &self.position);
        if let Some(v) = &self.section_id {
            t.section_id = Some(v.clone());
        }
        if let Some(v) = &self.team_id {
            t.team_id = Some(v.clone());
        }
        set(&mut t.completed_at, &self.completed_at);
        set(&mut t.completed_by, &self.completed_by);
        set(&mut t.deleted_at, &self.deleted_at);
        set(&mut t.updated_at, &self.updated_at);
        t
    }

    /// The fields of it an edit can send (`editableTaskFields` on a partial task).
    pub fn editable_fields(&self) -> TaskFieldPatch {
        TaskFieldPatch {
            title: self.title.clone(),
            description: self.description.clone(),
            bucket_id: self.bucket_id.clone(),
            parent_id: self.parent_id.clone(),
            due_date: self.due_date.clone(),
            due_time: self.due_time.clone(),
            scheduled_at: self.scheduled_at.clone(),
            duration_minutes: self.duration_minutes,
            recurrence: self.recurrence.clone(),
            energy_level: self.energy_level,
            priority: self.priority,
            status: self.status,
            status_id: self.status_id.clone(),
            status_category: self.status_category,
            committed_for: self.committed_for.clone(),
            commit_order: self.commit_order,
            reschedule_count: self.reschedule_count,
            position: self.position.clone(),
            deleted_at: self.deleted_at.clone(),
            section_id: self.section_id.clone(),
            team_id: self.team_id.clone(),
            estimate_minutes: self.estimate_minutes,
        }
    }
}
