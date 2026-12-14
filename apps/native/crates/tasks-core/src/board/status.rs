//! Status columns: one project's own statuses, the shared names across projects, or the five
//! categories.

use std::sync::Arc;

use std::collections::HashMap;

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::TaskStatusCategory;

use crate::helpers::GroupBy;
use crate::statuses::{
    category_key, first_status_of, sort_statuses, status_key_of, status_set_for, StatusKey,
};

use super::{board_project, group_add_state, BoardAdd, BoardColumn, BoardContext, BoardMark};
use super::{AddSeed, BoardTarget};

/// The cross-project order: Backlog first (folded), Won't do last.
const CATEGORY_KEYS: [StatusKey; 5] = [
    StatusKey::Backlog,
    StatusKey::Todo,
    StatusKey::InProgress,
    StatusKey::Done,
    StatusKey::Archived,
];

pub(super) fn status_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    let project = board_project(ctx);
    let set = project.map_or_else(Vec::new, |p| {
        status_set_for(&ctx.statuses, Some((&p.id, p.is_system)))
    });
    if !set.is_empty() {
        return project_status_columns(tasks, &set, ctx);
    }
    if project.is_none() {
        if let Some(shared) = shared_status_names(tasks, ctx) {
            return named_status_columns(tasks, &shared, ctx);
        }
    }
    category_columns(tasks, ctx)
}

/// Whether a status column shows: always, except Won't do (only while a card needs it) and hidden
/// statuses (only while in use); a Status filter shows what it lets through, plus any column a
/// kept card needs (U2-4).
fn status_shows(
    key: StatusKey,
    has: bool,
    ctx: &BoardContext,
    hidden: bool,
    backlog_when_empty: bool,
    status_id: Option<&str>,
) -> bool {
    if has {
        return true;
    }
    if let Some(f) = &ctx.status_filter {
        return f.has(key, status_id);
    }
    if hidden {
        return false;
    }
    match key {
        StatusKey::Archived => false,
        StatusKey::Backlog => backlog_when_empty,
        _ => true,
    }
}

/// A status column's "+": its category, and its own status when it isn't the category's first
/// where the new task files. `own` picks it from the set of where the "+" files: the board's
/// project, or (with no project) your Inbox's, the workspace default.
fn status_add(
    ctx: &BoardContext,
    key: StatusKey,
    own: impl Fn(&[ProjectStatus]) -> Option<ProjectStatus>,
) -> BoardAdd {
    let add = group_add_state(
        &ctx.scope,
        GroupBy::Status,
        key.as_str(),
        ctx.can_edit,
        ctx.inbox_id.as_deref(),
        &[],
    );
    let BoardAdd::Add {
        project_id,
        section_id,
        seed,
    } = add
    else {
        return add;
    };
    let files = project_id
        .as_deref()
        .or(ctx.inbox_id.as_deref())
        .and_then(|id| ctx.bucket(id));
    let set = status_set_for(&ctx.statuses, files.map(|b| (b.id.as_str(), b.is_system)));
    let status = own(&set);
    // The category's first is what the capture picks anyway: no chip for it.
    let seed = match status {
        Some(s) if first_status_of(&set, s.category).map(|f| f.id) != Some(s.id.clone()) => {
            AddSeed {
                status_id: Some(s.id),
                status_name: Some(s.name),
                ..seed
            }
        }
        _ => seed,
    };
    BoardAdd::Add {
        project_id,
        section_id,
        seed,
    }
}

fn folds(category: TaskStatusCategory) -> bool {
    matches!(
        category,
        TaskStatusCategory::Backlog | TaskStatusCategory::WontDo
    )
}

fn project_status_columns(
    tasks: &[Arc<Task>],
    set: &[ProjectStatus],
    ctx: &BoardContext,
) -> Vec<BoardColumn> {
    let mut by_status: HashMap<String, Vec<Arc<Task>>> = HashMap::new();
    let mut orphans = vec![];
    for task in tasks {
        // Its own status, else its category's first (a status not read yet).
        let home = task
            .status_id
            .clone()
            .filter(|id| set.iter().any(|s| &s.id == id))
            .or_else(|| first_status_of(set, task.category()).map(|s| s.id));
        match home {
            Some(h) => by_status.entry(h).or_default().push(task.clone()),
            None => orphans.push(task.clone()),
        }
    }
    let mut columns: Vec<BoardColumn> = sort_statuses(set)
        .into_iter()
        .filter(|s| {
            let has = by_status.get(&s.id).is_some_and(|l| !l.is_empty());
            // A project's Backlog is part of its shape (the folded button).
            status_shows(
                category_key(s.category),
                has,
                ctx,
                s.hidden,
                true,
                Some(&s.id),
            )
        })
        .collect::<Vec<_>>()
        .into_iter()
        .map(|s| {
            let key = category_key(s.category);
            let id = s.id.clone();
            BoardColumn {
                id: format!("col:status:{}", s.id),
                key: s.id.clone(),
                label: s.name.clone(),
                mark: Some(BoardMark::Status {
                    category: s.category,
                }),
                target: Some(BoardTarget::Status {
                    key,
                    status_id: Some(s.id.clone()),
                    name: None,
                }),
                persistent: true,
                starts_folded: folds(s.category),
                add: status_add(ctx, key, |into| into.iter().find(|x| x.id == id).cloned()),
                tasks: by_status.remove(&s.id).unwrap_or_default(),
                category: Some(s.category),
                status_id: Some(s.id),
                section_id: None,
            }
        })
        .collect();
    // A card is never lost: one whose category the set lacks goes first.
    if let Some(first) = columns.first_mut() {
        if !orphans.is_empty() {
            orphans.append(&mut first.tasks);
            first.tasks = orphans;
        }
    }
    columns
}

fn category_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    let mut by_key: HashMap<StatusKey, Vec<Arc<Task>>> = HashMap::new();
    for task in tasks {
        by_key
            .entry(status_key_of(task))
            .or_default()
            .push(task.clone());
    }
    CATEGORY_KEYS
        .into_iter()
        .filter(|k| status_shows(*k, by_key.contains_key(k), ctx, false, false, None))
        .collect::<Vec<_>>()
        .into_iter()
        .map(|key| BoardColumn {
            id: format!("col:status:{}", key.as_str()),
            key: key.as_str().into(),
            label: key.label().into(),
            mark: Some(BoardMark::Status {
                category: key.category(),
            }),
            target: Some(BoardTarget::Status {
                key,
                status_id: None,
                name: None,
            }),
            persistent: true,
            starts_folded: matches!(key, StatusKey::Backlog | StatusKey::Archived),
            add: status_add(ctx, key, |_| None),
            tasks: by_key.remove(&key).unwrap_or_default(),
            category: Some(key.category()),
            status_id: None,
            section_id: None,
        })
        .collect()
}

/// A status name compared: case, spaces and the apostrophe's shape don't count.
pub fn status_name_key(name: &str) -> String {
    let lower = name.trim().to_lowercase().replace(['’', '‘', '`'], "'");
    lower.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// One status name every project in view shares.
#[derive(Clone, Debug, PartialEq)]
pub struct SharedStatus {
    pub name: String,
    pub name_key: String,
    pub category: TaskStatusCategory,
    pub hidden: bool,
}

/// The status names every project in view shares (53a: "if every project in view uses the same
/// names, they group by name"), or None. None too when the shared set is just the five
/// categories by their usual names: the category columns are the same board.
pub fn shared_status_names(tasks: &[Arc<Task>], ctx: &BoardContext) -> Option<Vec<SharedStatus>> {
    let mut project_ids: Vec<&str> = vec![];
    for t in tasks {
        if !project_ids.contains(&t.bucket_id.as_str()) {
            project_ids.push(&t.bucket_id);
        }
    }
    let mut shared: Option<(String, Vec<SharedStatus>)> = None;
    for id in project_ids {
        let bucket = ctx.bucket(id).map(|b| (b.id.as_str(), b.is_system));
        let set = status_set_for(&ctx.statuses, bucket);
        if set.is_empty() {
            return None;
        }
        let list: Vec<SharedStatus> = set
            .iter()
            .map(|s| SharedStatus {
                name: s.name.clone(),
                name_key: status_name_key(&s.name),
                category: s.category,
                hidden: s.hidden,
            })
            .collect();
        let sig = list
            .iter()
            .map(|s| format!("{}:{}", s.category.as_str(), s.name_key))
            .collect::<Vec<_>>()
            .join("|");
        match &shared {
            None => shared = Some((sig, list)),
            Some((had, _)) if *had != sig => return None,
            _ => {}
        }
    }
    let (_, shared) = shared?;
    let plain = shared.len() == CATEGORY_KEYS.len()
        && shared
            .iter()
            .all(|s| s.name_key == status_name_key(category_key(s.category).label()));
    (!plain).then_some(shared)
}

fn named_status_columns(
    tasks: &[Arc<Task>],
    shared: &[SharedStatus],
    ctx: &BoardContext,
) -> Vec<BoardColumn> {
    let mut by_name: HashMap<String, Vec<Arc<Task>>> = HashMap::new();
    for task in tasks {
        let own = task
            .status_id
            .as_deref()
            .and_then(|id| ctx.statuses.iter().find(|s| s.id == id));
        let category = task.category();
        let name_key = match own {
            Some(o) if o.category == category => Some(status_name_key(&o.name)),
            _ => shared
                .iter()
                .find(|s| s.category == category)
                .map(|s| s.name_key.clone()),
        };
        let key = name_key
            .or_else(|| shared.first().map(|s| s.name_key.clone()))
            .unwrap_or_default();
        by_name.entry(key).or_default().push(task.clone());
    }
    shared
        .iter()
        .filter(|s| {
            let has = by_name.get(&s.name_key).is_some_and(|l| !l.is_empty());
            status_shows(category_key(s.category), has, ctx, s.hidden, false, None)
        })
        .collect::<Vec<_>>()
        .into_iter()
        .map(|s| {
            let key = category_key(s.category);
            BoardColumn {
                id: format!("col:status:name:{}", s.name_key),
                key: s.name_key.clone(),
                label: s.name.clone(),
                mark: Some(BoardMark::Status {
                    category: s.category,
                }),
                target: Some(BoardTarget::Status {
                    key,
                    status_id: None,
                    name: Some(s.name_key.clone()),
                }),
                persistent: true,
                starts_folded: folds(s.category),
                // Where the "+" files (your Inbox, from My tasks): its status of this name.
                add: status_add(ctx, key, |into| {
                    into.iter()
                        .find(|x| {
                            x.category == s.category && status_name_key(&x.name) == s.name_key
                        })
                        .cloned()
                }),
                tasks: by_name.remove(&s.name_key).unwrap_or_default(),
                category: Some(s.category),
                status_id: None,
                section_id: None,
            }
        })
        .collect()
}
