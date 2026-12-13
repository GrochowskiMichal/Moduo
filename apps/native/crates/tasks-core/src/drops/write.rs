//! A drop's write (`dnd/drop-write.ts`): the plan flattened into the one write shape every surface
//! saves, the Undo that never overwrites a newer change, and what its toast says.
//!
//! The trap: Undo compares a status by its exact `key|statusId`, not just the category, so a
//! teammate's move to another status of the same category is a newer change Undo keeps.

use moduo_contracts::model::Task;

use super::ListDropPlan;
use crate::statuses::status_key_of;
use crate::write_plan::BulkWrite;

/// A status as an Undo compares it: the exact `key|statusId`.
pub fn status_exact(t: &Task) -> String {
    format!(
        "{}|{}",
        status_key_of(t).as_str(),
        t.status_id.as_deref().unwrap_or("")
    )
}

/// The plan as the one write shape (`writeFromPlan`).
pub fn write_from_plan(plan: &ListDropPlan) -> BulkWrite {
    let f = plan.fields.clone().unwrap_or_default();
    BulkWrite {
        task_id: plan.task_id.clone(),
        parent_id: plan.parent_id.clone(),
        bucket_id: plan.bucket_id.clone(),
        position: plan.position.clone(),
        priority: f.priority,
        status: f.status,
        status_id: f.status_id,
        assignee_id: f.assignee_id,
        section_id: f.section_id,
        team_id: f.team_id,
        ..BulkWrite::default()
    }
}

pub type NameOf = Box<dyn Fn(&str) -> String>;
pub type MaybeNameOf = Box<dyn Fn(&str) -> Option<String>>;

/// Names the toast says, looked up by the page.
pub struct DropNames {
    pub bucket_name: NameOf,
    pub assignee_name: NameOf,
    pub task_title: NameOf,
    /// A project status's name (a drop that sets one).
    pub status_name: MaybeNameOf,
}

/// What the Undo toast says: the most telling change ("Moved to Website", "Assigned to Sam").
pub fn drop_label(write: &BulkWrite, names: &DropNames, before_parent: Option<&str>) -> String {
    if let Some(Some(parent)) = &write.parent_id {
        return format!("Moved under “{}”", (names.task_title)(parent));
    }
    if let Some(bucket) = &write.bucket_id {
        return format!("Moved to {}", (names.bucket_name)(bucket));
    }
    if let Some(key) = write.status {
        let own = write
            .status_id
            .as_deref()
            .and_then(|id| (names.status_name)(id));
        return format!(
            "Moved to {}",
            own.unwrap_or_else(|| key.label().to_string())
        );
    }
    if let Some(a) = &write.assignee_id {
        return match a {
            Some(a) => format!("Assigned to {}", (names.assignee_name)(a)),
            None => "Unassigned".into(),
        };
    }
    if let Some(p) = write.priority {
        return match p.map(|p| p.as_str()) {
            Some("low") => "Set to Low priority".into(),
            Some("medium") => "Set to Medium priority".into(),
            Some(_) => "Set to High priority".into(),
            None => "Priority cleared".into(),
        };
    }
    if let Some(s) = &write.section_id {
        return if s.is_some() {
            "Moved to a section".into()
        } else {
            "Moved to No section".into()
        };
    }
    if let Some(t) = &write.team_id {
        return if t.is_some() {
            "Routed to a team".into()
        } else {
            "Team cleared".into()
        };
    }
    if let (Some(None), Some(parent)) = (&write.parent_id, before_parent) {
        return format!("Moved out of “{}”", (names.task_title)(parent));
    }
    "Moved".into()
}

/// Undo's write, and the fields it left alone because they changed again since.
#[derive(Clone, Debug, PartialEq)]
pub struct UndoWrite {
    pub write: Option<BulkWrite>,
    pub kept: Vec<&'static str>,
}

/// The fields a drop can change, in the order Undo checks them.
const DROP_FIELDS: [&str; 8] = [
    "parent_id",
    "bucket_id",
    "position",
    "priority",
    "section_id",
    "team_id",
    "status",
    "assignee_id",
];

fn written(w: &BulkWrite, field: &str) -> bool {
    match field {
        "parent_id" => w.parent_id.is_some(),
        "bucket_id" => w.bucket_id.is_some(),
        "position" => w.position.is_some(),
        "priority" => w.priority.is_some(),
        "section_id" => w.section_id.is_some(),
        "team_id" => w.team_id.is_some(),
        "status" => w.status.is_some(),
        _ => w.assignee_id.is_some(),
    }
}

/// A field as compared: a status by its exact `key|statusId`.
fn exact(t: &Task, field: &str) -> Option<String> {
    match field {
        "parent_id" => t.parent_id.clone(),
        "bucket_id" => Some(t.bucket_id.clone()),
        "position" => Some(t.position.clone()),
        "priority" => t.priority.map(|p| p.as_str().to_string()),
        "section_id" => t.section_id.clone().flatten(),
        "team_id" => t.team_id.clone().flatten(),
        "status" => Some(status_exact(t)),
        _ => t.assignee_id.clone(),
    }
}

fn revert(out: &mut BulkWrite, before: &Task, field: &str) {
    match field {
        "parent_id" => out.parent_id = Some(before.parent_id.clone()),
        "bucket_id" => out.bucket_id = Some(before.bucket_id.clone()),
        "position" => out.position = Some(before.position.clone()),
        "priority" => out.priority = Some(before.priority),
        "section_id" => out.section_id = Some(before.section_id.clone().flatten()),
        "team_id" => out.team_id = Some(before.team_id.clone().flatten()),
        "status" => {
            out.status = Some(status_key_of(before));
            // By id, so its project's own name comes back too.
            out.status_id = before.status_id.clone().filter(|s| !s.is_empty());
        }
        _ => out.assignee_id = Some(before.assignee_id.clone()),
    }
}

/// Each field the drop changed goes back, unless it changed again since (`undoWrite`). `write`
/// is the one that was saved; `after` the row it saved; `current` the row now.
pub fn undo_write(write: &BulkWrite, before: &Task, after: &Task, current: &Task) -> UndoWrite {
    let mut out = BulkWrite {
        task_id: write.task_id.clone(),
        ..BulkWrite::default()
    };
    let mut kept = Vec::new();
    let mut any = false;
    for field in DROP_FIELDS {
        if !written(write, field) {
            continue;
        }
        if exact(current, field) != exact(after, field) {
            kept.push(field);
            continue;
        }
        if exact(before, field) == exact(current, field) {
            continue;
        }
        revert(&mut out, before, field);
        any = true;
    }
    UndoWrite {
        write: any.then_some(out),
        kept,
    }
}
