//! Per-project statuses (`statuses.ts`, TV-D9, REPLAN 53/53a): each project names its own
//! statuses inside five fixed categories, and the category carries the behaviour.
//!
//! The trap: the server's rules (`supabase/migrations/20261010170000_project_statuses.sql`) are
//! the truth; these mirror them so a change shows before the server answers. A category write keeps
//! a status already in that category, and a category's first status is its first visible one.

use std::cmp::Ordering;
use std::collections::HashMap;

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};

/// The status lists, boards and Filter → Status group by: the legacy value, with Backlog its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum StatusKey {
    Backlog,
    Todo,
    InProgress,
    Done,
    Archived,
}

impl StatusKey {
    pub fn as_str(self) -> &'static str {
        match self {
            StatusKey::Backlog => "backlog",
            StatusKey::Todo => "todo",
            StatusKey::InProgress => "in_progress",
            StatusKey::Done => "done",
            StatusKey::Archived => "archived",
        }
    }

    /// A stored value that is a status key (`isStatusKey`), else None (a project status id).
    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "backlog" => StatusKey::Backlog,
            "todo" => StatusKey::Todo,
            "in_progress" => StatusKey::InProgress,
            "done" => StatusKey::Done,
            "archived" => StatusKey::Archived,
            _ => return None,
        })
    }

    /// `STATUS_KEY_LABELS`: "archived" reads "Won’t do".
    pub fn label(self) -> &'static str {
        match self {
            StatusKey::Backlog => "Backlog",
            StatusKey::Todo => "To do",
            StatusKey::InProgress => "In progress",
            StatusKey::Done => "Done",
            StatusKey::Archived => "Won’t do",
        }
    }

    /// The category a key stands for (`statusKeyCategory`).
    pub fn category(self) -> TaskStatusCategory {
        TaskStatusCategory::normalize(self.as_str())
    }
}

fn legacy_key(status: TaskStatus) -> StatusKey {
    match status {
        TaskStatus::Todo => StatusKey::Todo,
        TaskStatus::InProgress => StatusKey::InProgress,
        TaskStatus::Done => StatusKey::Done,
        TaskStatus::Archived => StatusKey::Archived,
    }
}

/// A category's status key (`categoryKey`).
pub fn category_key(category: TaskStatusCategory) -> StatusKey {
    match category {
        TaskStatusCategory::Backlog => StatusKey::Backlog,
        c => legacy_key(c.legacy_status()),
    }
}

/// A task's status key (`statusKeyOf`).
pub fn status_key_of(task: &Task) -> StatusKey {
    category_key(task.category())
}

/// What each category is called (`CATEGORY_LABELS`).
pub fn category_label(category: TaskStatusCategory) -> &'static str {
    match category {
        TaskStatusCategory::Backlog => "Backlog",
        TaskStatusCategory::Todo => "To do",
        TaskStatusCategory::InProgress => "In progress",
        TaskStatusCategory::Done => "Done",
        TaskStatusCategory::WontDo => "Won’t do",
    }
}

/// One line on what a category means (`CATEGORY_HINTS`).
pub fn category_hint(category: TaskStatusCategory) -> &'static str {
    match category {
        TaskStatusCategory::Backlog => {
            "Not planned yet. Out of counts, My tasks, Upcoming and Focus."
        }
        TaskStatusCategory::Todo => "Planned, not started.",
        TaskStatusCategory::InProgress => "Being worked on.",
        TaskStatusCategory::Done => "Finished.",
        TaskStatusCategory::WontDo => "Closed without doing it.",
    }
}

/// The five categories in their fixed order.
pub const CATEGORIES: [TaskStatusCategory; 5] = [
    TaskStatusCategory::Backlog,
    TaskStatusCategory::Todo,
    TaskStatusCategory::InProgress,
    TaskStatusCategory::Done,
    TaskStatusCategory::WontDo,
];

fn rank(c: TaskStatusCategory) -> usize {
    CATEGORIES.iter().position(|x| *x == c).unwrap_or(0)
}

/// Statuses in display order: category, position, created, id (`sortStatuses`).
pub fn sort_statuses(list: &[ProjectStatus]) -> Vec<ProjectStatus> {
    let mut out = list.to_vec();
    out.sort_by(|a, b| {
        rank(a.category)
            .cmp(&rank(b.category))
            .then(
                a.position
                    .partial_cmp(&b.position)
                    .unwrap_or(Ordering::Equal),
            )
            .then_with(|| a.created_at.cmp(&b.created_at))
            .then_with(|| a.id.cmp(&b.id))
    });
    out
}

/// The workspace default set, in order.
pub fn default_status_set(statuses: &[ProjectStatus]) -> Vec<ProjectStatus> {
    let own: Vec<ProjectStatus> = statuses
        .iter()
        .filter(|s| s.project_id.is_none())
        .cloned()
        .collect();
    sort_statuses(&own)
}

/// The statuses a project's tasks use (`statusSetFor`): `bucket` is (id, is_system); the Inbox
/// takes the default set; a project this reader can't see (None) has none.
pub fn status_set_for(
    statuses: &[ProjectStatus],
    bucket: Option<(&str, bool)>,
) -> Vec<ProjectStatus> {
    let Some((id, is_system)) = bucket else {
        return Vec::new();
    };
    if is_system {
        return default_status_set(statuses);
    }
    let own: Vec<ProjectStatus> = statuses
        .iter()
        .filter(|s| s.project_id.as_deref() == Some(id))
        .cloned()
        .collect();
    sort_statuses(&own)
}

/// A category's first status in a set: visible ones first (`firstStatusOf`, the server's
/// `tasks__first_status`).
pub fn first_status_of(
    set: &[ProjectStatus],
    category: TaskStatusCategory,
) -> Option<ProjectStatus> {
    let in_category: Vec<ProjectStatus> = set
        .iter()
        .filter(|s| s.category == category)
        .cloned()
        .collect();
    let sorted = sort_statuses(&in_category);
    sorted
        .iter()
        .find(|s| !s.hidden)
        .or_else(|| sorted.first())
        .cloned()
}

/// The status fields of a task. In a write, `status_id` None leaves it out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StatusFields {
    pub status: TaskStatus,
    pub status_id: Option<String>,
    pub status_category: TaskStatusCategory,
}

/// What a status change aims at.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StatusTarget {
    StatusId(String),
    Category(TaskStatusCategory),
}

/// The fields a status change sets, shown before the server answers (`optimisticStatus`).
pub fn optimistic_status(
    task: &Task,
    target: &StatusTarget,
    set: &[ProjectStatus],
) -> StatusFields {
    match target {
        StatusTarget::StatusId(id) => {
            let category = set
                .iter()
                .find(|s| &s.id == id)
                .map_or_else(|| task.category(), |s| s.category);
            StatusFields {
                status_id: Some(id.clone()),
                status_category: category,
                status: category.legacy_status(),
            }
        }
        StatusTarget::Category(category) => {
            let category = *category;
            let keep = task
                .status_id
                .as_ref()
                .filter(|id| !id.is_empty() && task.category() == category);
            let status_id = match keep {
                Some(id) => Some(id.clone()),
                None => first_status_of(set, category)
                    .map(|s| s.id)
                    .or_else(|| task.status_id.clone()),
            };
            StatusFields {
                status_id,
                status_category: category,
                status: category.legacy_status(),
            }
        }
    }
}

/// The name a task's status goes by: its project's, else its category's (`statusNameOf`).
pub fn status_name_of(task: &Task, by_id: &HashMap<String, ProjectStatus>) -> String {
    task.status_id
        .as_ref()
        .filter(|id| !id.is_empty())
        .and_then(|id| by_id.get(id))
        .map_or_else(
            || category_label(task.category()).to_string(),
            |s| s.name.clone(),
        )
}

/// One category's statuses.
#[derive(Clone, Debug, PartialEq)]
pub struct CategoryStatuses {
    pub category: TaskStatusCategory,
    pub statuses: Vec<ProjectStatus>,
}

/// A set grouped by category, every category present, in the fixed order (`statusesByCategory`).
pub fn statuses_by_category(set: &[ProjectStatus]) -> Vec<CategoryStatuses> {
    let sorted = sort_statuses(set);
    CATEGORIES
        .iter()
        .map(|&category| CategoryStatuses {
            category,
            statuses: sorted
                .iter()
                .filter(|s| s.category == category)
                .cloned()
                .collect(),
        })
        .collect()
}

/// What a status picker offers (`statusChoiceGroups`): hidden ones only while `keep` holds them,
/// empty categories left out.
pub fn status_choice_groups(
    set: &[ProjectStatus],
    keep: impl Fn(&ProjectStatus) -> bool,
) -> Vec<CategoryStatuses> {
    statuses_by_category(set)
        .into_iter()
        .map(|g| CategoryStatuses {
            category: g.category,
            statuses: g
                .statuses
                .into_iter()
                .filter(|s| !s.hidden || keep(s))
                .collect(),
        })
        .filter(|g| !g.statuses.is_empty())
        .collect()
}

/// A task's status group in one project's set (`statusGroupKey`, MOD-241).
pub fn status_group_key(task: &Task, set: &[ProjectStatus]) -> String {
    if let Some(id) = task.status_id.as_ref().filter(|id| !id.is_empty()) {
        if set.iter().any(|s| &s.id == id) {
            return id.clone();
        }
    }
    first_status_of(set, task.category())
        .map_or_else(|| status_key_of(task).as_str().to_string(), |s| s.id)
}

/// What a status group key stands for.
#[derive(Clone, Debug, PartialEq)]
pub struct StatusGroup {
    pub key: StatusKey,
    pub category: TaskStatusCategory,
    /// None for a key that is a category.
    pub status: Option<ProjectStatus>,
}

/// `statusGroupOf`: None for an id the set doesn't hold.
pub fn status_group_of(key: &str, set: &[ProjectStatus]) -> Option<StatusGroup> {
    if let Some(k) = StatusKey::parse(key) {
        return Some(StatusGroup {
            key: k,
            category: k.category(),
            status: None,
        });
    }
    let status = set.iter().find(|s| s.id == key)?;
    Some(StatusGroup {
        key: category_key(status.category),
        category: status.category,
        status: Some(status.clone()),
    })
}

/// Replace one set (a project's, or the default for None) with what an op answered.
pub fn replace_status_set(
    all: &[ProjectStatus],
    project_id: Option<&str>,
    set: &[ProjectStatus],
) -> Vec<ProjectStatus> {
    all.iter()
        .filter(|s| s.project_id.as_deref() != project_id)
        .chain(set.iter())
        .cloned()
        .collect()
}
