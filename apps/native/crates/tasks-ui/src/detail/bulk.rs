//! The right pane on a selection (`bulk-panel.tsx`, NT-31; tasks-v3 §4, call 82): "4 tasks" in the
//! title row, the first tasks by name, then the values they share and "Mixed" where they differ.
//!
//! The trap: it reads the selected tasks by id from the snapshot, in the view's order the List
//! handed over; a task that left the copy is simply not listed (old `detail_bulk.rs`).

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::bulk::{day_word_of, due_day_of, shared_value, Shared};
use moduo_tasks_store::store::Snapshot;

use crate::pickers::shown_status;
use crate::ui::Ctx;

/// How many of the selected tasks the panel lists before "and n more".
pub const LISTED: usize = 8;

fn shown<T>(s: Shared<T>, word: impl Fn(T) -> Option<String>) -> String {
    match s {
        Shared::Mixed => "Mixed".into(),
        Shared::Value(v) => word(v).unwrap_or_else(|| "None".into()),
    }
}

fn level(p: PriorityLevel) -> String {
    match p {
        PriorityLevel::High => "High",
        PriorityLevel::Medium => "Medium",
        PriorityLevel::Low => "Low",
    }
    .into()
}

/// The selected tasks found in the copy, in the order given.
pub fn selected_tasks(ids: &[String], s: &Snapshot) -> Vec<Arc<Task>> {
    ids.iter()
        .filter_map(|id| {
            s.tasks
                .iter()
                .chain(s.archived_tasks.iter())
                .find(|t| &t.id == id)
        })
        .cloned()
        .collect()
}

/// The bulk panel as drawn.
#[derive(Clone, Debug, PartialEq)]
pub struct BulkFacts {
    /// "4 tasks".
    pub title: String,
    /// The first tasks' titles.
    pub names: Vec<String>,
    /// "and 3 more".
    pub more: Option<String>,
    /// Each shared value: element id, row name, words ("Mixed" where they differ).
    pub values: Vec<(&'static str, &'static str, String)>,
}

impl BulkFacts {
    /// A value's label ("Status: Mixed").
    pub fn label(&self, id: &str) -> Option<String> {
        self.values
            .iter()
            .find(|(i, _, _)| *i == id)
            .map(|(_, n, v)| format!("{n}: {v}"))
    }
}

/// The bulk panel for `ids` (two or more).
pub fn bulk_facts(ids: &[String], ctx: &Ctx) -> BulkFacts {
    let s = &ctx.snapshot;
    let clock = &ctx.clock;
    let tasks = selected_tasks(ids, s);
    let me = s.user_id.clone();
    let status = shared_value(&tasks, |t| shown_status(t, s).1);
    let assignee = shared_value(&tasks, |t| t.assignee_id.clone().filter(|a| !a.is_empty()));
    let priority = shared_value(&tasks, |t| t.priority);
    let due = shared_value(&tasks, |t| due_day_of(t, &clock.now));
    let project = shared_value(&tasks, |t| t.bucket_id.clone());
    BulkFacts {
        title: format!("{} tasks", ids.len()),
        names: tasks
            .iter()
            .take(LISTED)
            .map(|t| super::props::untitled(&t.title))
            .collect(),
        more: (tasks.len() > LISTED).then(|| format!("and {} more", tasks.len() - LISTED)),
        values: vec![
            ("bulk-status", "Status", shown(status, Some)),
            (
                "bulk-assignee",
                "Assignee",
                shown(assignee, |a| {
                    a.map(|a| {
                        if a == me {
                            "You".into()
                        } else {
                            "A member".into()
                        }
                    })
                }),
            ),
            (
                "bulk-priority",
                "Priority",
                shown(priority, |p| p.map(level)),
            ),
            (
                "bulk-due",
                "Due",
                shown(due, |d| d.map(|d| day_word_of(&d, &clock.now))),
            ),
            (
                "bulk-project",
                "Project",
                shown(project, |id| {
                    s.buckets
                        .iter()
                        .find(|b| b.id == id)
                        .map(|b| b.name.clone())
                }),
            ),
        ],
    }
}
