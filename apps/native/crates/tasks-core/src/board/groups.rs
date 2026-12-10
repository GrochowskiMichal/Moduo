//! The other columns: sections, people, teams, priorities (the List's groups and labels),
//! projects, areas and Waiting on (TV-U12).

use std::sync::Arc;

use std::collections::HashMap;

use moduo_contracts::model::{Task, TaskWaitingEntry};
use moduo_contracts::vocab::TaskWaitingKind;

use crate::grouping::group_tasks;
use crate::helpers::GroupBy;

use super::{board_project, group_add_state, priority_of, BoardAdd, NONE};
use super::{BoardColumn, BoardContext, BoardMark, BoardTarget};

/// The "+" of a column, by the List's rule (U10-6).
fn add_for(ctx: &BoardContext, group_by: GroupBy, key: &str) -> BoardAdd {
    group_add_state(
        &ctx.scope,
        group_by,
        key,
        ctx.can_edit,
        ctx.inbox_id.as_deref(),
        &[],
    )
}

fn column(id: String, key: &str, label: String) -> BoardColumn {
    BoardColumn {
        id,
        key: key.into(),
        label,
        mark: None,
        target: None,
        persistent: false,
        starts_folded: false,
        add: BoardAdd::None,
        tasks: vec![],
        category: None,
        status_id: None,
        section_id: None,
    }
}

pub(super) fn section_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    let project = board_project(ctx).map(|p| p.id.as_str());
    let mut sections: Vec<_> = ctx
        .sections
        .iter()
        .filter(|s| Some(s.project_id.as_str()) == project)
        .collect();
    sections.sort_by(|a, b| a.position.total_cmp(&b.position));
    let mut by_section: HashMap<String, Vec<Arc<Task>>> = HashMap::new();
    for task in tasks {
        let key = task
            .section_id
            .clone()
            .flatten()
            .filter(|id| sections.iter().any(|s| &s.id == id))
            .unwrap_or_else(|| NONE.into());
        by_section.entry(key).or_default().push(task.clone());
    }
    let mut make = |key: &str, label: &str| {
        let real = (key != NONE).then(|| key.to_string());
        BoardColumn {
            target: Some(BoardTarget::Section {
                value: real.clone(),
            }),
            persistent: true,
            add: add_for(ctx, GroupBy::Section, key),
            tasks: by_section.remove(key).unwrap_or_default(),
            section_id: real,
            ..column(format!("col:section:{key}"), key, label.into())
        }
    };
    // "No section" first: the top of the project, as in the List.
    let mut out = vec![make(NONE, "No section")];
    out.extend(sections.iter().map(|s| make(&s.id, &s.name)));
    out
}

/// One column per group the List would show, plus the empty ones a board keeps: the candidates
/// in their order (empty ones too), then whatever else has tasks (a former member, a team gone),
/// with the no-value group last.
fn list_group_columns(
    tasks: &[Arc<Task>],
    ctx: &BoardContext,
    group_by: GroupBy,
    candidates: &[String],
    persistent: bool,
    target: impl Fn(&str) -> Option<BoardTarget>,
    label: impl Fn(&str) -> String,
) -> Vec<BoardColumn> {
    let groups = group_tasks(tasks, group_by, &ctx.group_context());
    let mut by_key: HashMap<String, _> = groups.iter().map(|g| (g.key.clone(), g)).collect();
    let mut keys: Vec<String> = candidates.iter().filter(|k| *k != NONE).cloned().collect();
    keys.extend(
        groups
            .iter()
            .map(|g| g.key.clone())
            .filter(|k| !candidates.contains(k)),
    );
    if candidates.iter().any(|k| k == NONE) {
        keys.push(NONE.into());
    }
    keys.iter()
        .map(|key| {
            let g = by_key.remove(key);
            BoardColumn {
                mark: Some(BoardMark::Group {
                    group_by,
                    key: key.clone(),
                }),
                target: target(key),
                persistent,
                add: add_for(ctx, group_by, key),
                tasks: g.map(|g| g.tasks.clone()).unwrap_or_default(),
                ..column(
                    format!("col:{}:{key}", group_by.as_str()),
                    key,
                    g.map_or_else(|| label(key), |g| g.label.clone()),
                )
            }
        })
        .collect()
}

/// A former member or a viewer can't take tasks: their column (or lane) takes no drops.
pub(super) fn assignee_target(ctx: &BoardContext, key: &str) -> Option<BoardTarget> {
    if key == NONE {
        return Some(BoardTarget::Assignee { value: None });
    }
    ctx.assignees
        .iter()
        .any(|p| p.can_take_tasks && p.user_id == key)
        .then(|| BoardTarget::Assignee {
            value: Some(key.into()),
        })
}

/// A team gone takes no drops.
pub(super) fn team_target(ctx: &BoardContext, key: &str) -> Option<BoardTarget> {
    if key == NONE {
        return Some(BoardTarget::Team { value: None });
    }
    ctx.teams
        .iter()
        .any(|t| t.0 == key)
        .then(|| BoardTarget::Team {
            value: Some(key.into()),
        })
}

pub(super) fn assignee_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    let mut candidates: Vec<String> = ctx.assignees.iter().map(|p| p.user_id.clone()).collect();
    candidates.push(NONE.into());
    list_group_columns(
        tasks,
        ctx,
        GroupBy::Assignee,
        &candidates,
        false,
        |k| assignee_target(ctx, k),
        |k| {
            if k == NONE {
                return "Unassigned".into();
            }
            ctx.assignees
                .iter()
                .find(|p| p.user_id == k)
                .map_or_else(|| "Former member".into(), |p| p.name.clone())
        },
    )
}

pub(super) fn team_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    let mut teams = ctx.teams.clone();
    teams.sort_by(|a, b| a.1.cmp(&b.1));
    let mut candidates: Vec<String> = teams.iter().map(|t| t.0.clone()).collect();
    candidates.push(NONE.into());
    list_group_columns(
        tasks,
        ctx,
        GroupBy::Team,
        &candidates,
        false,
        |k| team_target(ctx, k),
        |k| {
            if k == NONE {
                return "No team".into();
            }
            teams
                .iter()
                .find(|t| t.0 == k)
                .map_or_else(|| "Former team".into(), |t| t.1.clone())
        },
    )
}

pub(super) fn priority_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    let candidates: Vec<String> = ["high", "medium", "low", "unset"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    list_group_columns(
        tasks,
        ctx,
        GroupBy::Priority,
        &candidates,
        true,
        |k| {
            Some(BoardTarget::Priority {
                value: priority_of(k),
            })
        },
        |k| {
            match k {
                "high" => "High priority",
                "medium" => "Medium priority",
                "low" => "Low priority",
                _ => "Unset",
            }
            .into()
        },
    )
}

pub(super) fn project_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    let mut by_project: HashMap<String, Vec<Arc<Task>>> = HashMap::new();
    let mut seen: Vec<String> = vec![];
    for task in tasks {
        if !seen.contains(&task.bucket_id) {
            seen.push(task.bucket_id.clone());
        }
        by_project
            .entry(task.bucket_id.clone())
            .or_default()
            .push(task.clone());
    }
    // The Inbox first, then the rail's order; a project the rail doesn't list (shared with you,
    // archived meanwhile) after them.
    let mut order = ctx.bucket_order();
    let rest: Vec<String> = seen.into_iter().filter(|id| !order.contains(id)).collect();
    order.extend(rest);
    order
        .into_iter()
        .map(|id| BoardColumn {
            mark: Some(BoardMark::Group {
                group_by: GroupBy::Bucket,
                key: id.clone(),
            }),
            target: Some(BoardTarget::Project { value: id.clone() }),
            add: add_for(ctx, GroupBy::Bucket, &id),
            tasks: by_project.remove(&id).unwrap_or_default(),
            ..column(format!("col:bucket:{id}"), &id, ctx.bucket_name(&id))
        })
        .collect()
}

pub(super) fn area_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    let mut areas: Vec<_> = ctx.areas.iter().collect();
    areas.sort_by(|a, b| a.position.total_cmp(&b.position));
    let mut by_area: HashMap<String, Vec<Arc<Task>>> = HashMap::new();
    for task in tasks {
        let key = ctx
            .bucket(&task.bucket_id)
            .and_then(|b| b.area_id.clone())
            .filter(|a| areas.iter().any(|x| &x.id == a))
            .unwrap_or_else(|| NONE.into());
        by_area.entry(key).or_default().push(task.clone());
    }
    // An area comes from its project: a card can't be dropped into one.
    let mut make = |key: &str, label: &str, mark: Option<BoardMark>| BoardColumn {
        mark,
        tasks: by_area.remove(key).unwrap_or_default(),
        ..column(format!("col:area:{key}"), key, label.into())
    };
    let mut out: Vec<BoardColumn> = areas
        .iter()
        .map(|a| {
            let dot = BoardMark::Dot {
                color: a.color.clone(),
            };
            make(&a.id, &a.name, Some(dot))
        })
        .collect();
    out.push(make(NONE, "No area", None));
    out
}

/// A waiting entry's column key: the person, or the words (any case).
fn waiting_key_of(entry: &TaskWaitingEntry) -> String {
    if entry.kind == TaskWaitingKind::Text {
        let words = entry.label.as_deref().unwrap_or("").trim().to_lowercase();
        return format!("text:{words}");
    }
    let what = entry
        .reference
        .as_deref()
        .or(entry.label.as_deref())
        .unwrap_or("");
    format!("{}:{what}", entry.kind.as_str())
}

/// One column per someone or something a task waits on, then "Not waiting". A task waiting on
/// several sits under the newest (a drop adds a newer one, so the card follows the drop). Columns
/// hide when empty (default o); "Not waiting" takes no drops: a wait ends when what it waits on
/// arrives, or from the panel.
pub(super) fn waiting_columns(tasks: &[Arc<Task>], ctx: &BoardContext) -> Vec<BoardColumn> {
    let mut newest: HashMap<&str, &TaskWaitingEntry> = HashMap::new();
    for entry in &ctx.waiting {
        if !tasks.iter().any(|t| t.id == entry.task_id) {
            continue;
        }
        match newest.get(entry.task_id.as_str()) {
            Some(had) if entry.since <= had.since => {}
            _ => {
                newest.insert(&entry.task_id, entry);
            }
        }
    }
    let mut order: Vec<(String, &TaskWaitingEntry, Vec<Arc<Task>>)> = vec![];
    let mut none = vec![];
    for task in tasks {
        let Some(entry) = newest.get(task.id.as_str()) else {
            none.push(task.clone());
            continue;
        };
        let key = waiting_key_of(entry);
        match order.iter_mut().find(|c| c.0 == key) {
            Some(c) => c.2.push(task.clone()),
            None => order.push((key, entry, vec![task.clone()])),
        }
    }
    let name_of = |e: &TaskWaitingEntry| -> String {
        if e.kind == TaskWaitingKind::Person {
            return ctx
                .assignees
                .iter()
                .find(|a| Some(a.user_id.as_str()) == e.reference.as_deref())
                .map(|a| a.name.clone())
                .or_else(|| e.label.clone())
                .unwrap_or_else(|| "A former member".into());
        }
        match e.label.as_deref().map(str::trim).filter(|l| !l.is_empty()) {
            Some(l) => l.into(),
            None if e.kind == TaskWaitingKind::Email => "An email".into(),
            None => "An agent".into(),
        }
    };
    let mut columns: Vec<BoardColumn> = order
        .into_iter()
        .map(|(key, entry, list)| BoardColumn {
            mark: match (&entry.kind, &entry.reference) {
                (TaskWaitingKind::Person, Some(r)) => Some(BoardMark::Group {
                    group_by: GroupBy::Assignee,
                    key: r.clone(),
                }),
                _ => None,
            },
            target: Some(BoardTarget::Waiting {
                kind: entry.kind,
                reference: entry.reference.clone(),
                label: entry.label.clone(),
            }),
            tasks: list,
            ..column(format!("col:waiting:{key}"), &key, name_of(entry))
        })
        .collect();
    columns.sort_by(|a, b| a.label.cmp(&b.label));
    columns.push(BoardColumn {
        persistent: true,
        add: add_for(ctx, GroupBy::None, NONE),
        tasks: none,
        ..column(format!("col:waiting:{NONE}"), NONE, "Not waiting".into())
    });
    columns
}
