//! The property menus (`task-detail-properties.tsx`, `task-row-cells.tsx` `ProjectMenu`): one model
//! per property, drawn under the pane's value or on the cursor's row (⇧S, b). Each item reports a
//! `TaskEdit`; item ids are `<property>-<value>`.

use moduo_contracts::model::Task;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::statuses::{first_status_of, StatusKey, StatusTarget, CATEGORIES};
use moduo_tasks_store::store::Snapshot;
use moduo_ui::primitives::{MenuItem, MenuModel};

use crate::edit::{OnEdit, TaskEdit};

fn item(id: String, label: String, checked: bool, on: &OnEdit, edit: TaskEdit) -> MenuItem {
    let on = on.clone();
    MenuItem::radio(id, label, checked).on_select(move |w, cx| on(edit.clone(), w, cx))
}

fn patch(id: &str, change: TaskChange) -> TaskEdit {
    TaskEdit::Patch {
        id: id.into(),
        change,
    }
}

/// The task's project's statuses, or the categories where it has none of its own.
pub fn project_statuses<'a>(
    t: &Task,
    s: &'a Snapshot,
) -> Vec<&'a moduo_contracts::model::ProjectStatus> {
    let mut v: Vec<_> = s
        .statuses
        .iter()
        .filter(|st| st.project_id.as_deref() == Some(t.bucket_id.as_str()) && !st.hidden)
        .collect();
    v.sort_by(|a, b| {
        let ca = CATEGORIES.iter().position(|c| *c == a.category);
        let cb = CATEGORIES.iter().position(|c| *c == b.category);
        ca.cmp(&cb).then(
            a.position
                .partial_cmp(&b.position)
                .unwrap_or(std::cmp::Ordering::Equal),
        )
    });
    v
}

/// The status a task shows: its own when its project holds it, else that project's first of the
/// same category (a task moved in with another project's status), else the category's label.
pub fn shown_status(t: &Task, s: &Snapshot) -> (Option<String>, String) {
    let set: Vec<_> = s
        .statuses
        .iter()
        .filter(|st| st.project_id.as_deref() == Some(t.bucket_id.as_str()))
        .cloned()
        .collect();
    if let Some(own) = t
        .status_id
        .as_ref()
        .and_then(|id| set.iter().find(|st| &st.id == id))
    {
        return (Some(own.id.clone()), own.name.clone());
    }
    if let Some(first) = first_status_of(&set, t.category()) {
        return (Some(first.id.clone()), first.name);
    }
    (
        None,
        moduo_tasks_core::statuses::status_key_of(t)
            .label()
            .to_string(),
    )
}

/// A status's glyph before its name, muted (`<StatusIcon className="text-muted-foreground">`).
fn status_lead(
    category: moduo_contracts::vocab::TaskStatusCategory,
) -> impl Fn(&moduo_ui::gpui::App) -> moduo_ui::gpui::AnyElement {
    use moduo_contracts::vocab::TaskStatusCategory as C;
    use moduo_ui::gpui::IntoElement as _;
    use moduo_ui::primitives::{StatusGlyph, StatusIcon};
    let glyph = match category {
        C::Backlog => StatusGlyph::Backlog,
        C::Todo => StatusGlyph::Todo,
        C::InProgress => StatusGlyph::InProgress,
        C::Done => StatusGlyph::Done,
        _ => StatusGlyph::WontDo,
    };
    move |cx| {
        StatusIcon::new(glyph)
            .color(moduo_ui::theme::color(
                cx,
                moduo_tokens::Token::MutedForeground,
            ))
            .into_any_element()
    }
}

pub fn status_menu(t: &Task, s: &Snapshot, on: &OnEdit) -> MenuModel {
    let own = project_statuses(t, s);
    let (current, _) = shown_status(t, s);
    let items = if own.is_empty() {
        [
            StatusKey::Backlog,
            StatusKey::Todo,
            StatusKey::InProgress,
            StatusKey::Done,
            StatusKey::Archived,
        ]
        .iter()
        .map(|k| {
            item(
                format!("status-{}", k.as_str()),
                k.label().into(),
                moduo_tasks_core::statuses::status_key_of(t) == *k,
                on,
                TaskEdit::Status {
                    id: t.id.clone(),
                    target: StatusTarget::Category(k.category()),
                },
            )
            .leading(status_lead(k.category()))
        })
        .collect()
    } else {
        // Grouped by category, a separator between groups (`statusChoiceGroups`).
        let mut items = Vec::new();
        let mut last = None;
        for st in own {
            if last.is_some_and(|c| c != st.category) {
                items.push(MenuItem::separator());
            }
            last = Some(st.category);
            items.push(
                item(
                    format!("status-{}", st.id),
                    st.name.clone(),
                    current.as_deref() == Some(st.id.as_str()),
                    on,
                    TaskEdit::Status {
                        id: t.id.clone(),
                        target: StatusTarget::StatusId(st.id.clone()),
                    },
                )
                .leading(status_lead(st.category)),
            );
        }
        items
    };
    MenuModel::new(items)
}

pub fn project_menu(t: &Task, s: &Snapshot, on: &OnEdit) -> MenuModel {
    let mut buckets: Vec<_> = s
        .buckets
        .iter()
        .filter(|b| b.deleted_at.is_none())
        .collect();
    // The Inbox first, then the rail's order.
    buckets.sort_by_key(|b| !b.is_system);
    MenuModel::new(
        buckets
            .into_iter()
            .map(|b| {
                let name = if b.is_system {
                    "Inbox".to_string()
                } else {
                    b.name.clone()
                };
                item(
                    format!("project-{}", b.id),
                    name,
                    b.id == t.bucket_id,
                    on,
                    patch(
                        &t.id,
                        TaskChange {
                            bucket_id: Some(b.id.clone()),
                            ..TaskChange::default()
                        },
                    ),
                )
            })
            .collect(),
    )
}

pub fn priority_menu(t: &Task, on: &OnEdit) -> MenuModel {
    let levels = [
        (None, "none", "None"),
        (Some(PriorityLevel::Low), "low", "Low"),
        (Some(PriorityLevel::Medium), "medium", "Medium"),
        (Some(PriorityLevel::High), "high", "High"),
    ];
    MenuModel::new(
        levels
            .iter()
            .map(|(v, key, label)| {
                item(
                    format!("priority-{key}"),
                    label.to_string(),
                    t.priority == *v,
                    on,
                    patch(
                        &t.id,
                        TaskChange {
                            priority: Some(*v),
                            ..TaskChange::default()
                        },
                    ),
                )
            })
            .collect(),
    )
}

pub fn energy_menu(t: &Task, on: &OnEdit) -> MenuModel {
    use moduo_contracts::vocab::EnergyLevel as E;
    let levels = [
        (None, "none", "None"),
        (Some(E::Low), "low", "Low"),
        (Some(E::Medium), "medium", "Medium"),
        (Some(E::High), "high", "High"),
    ];
    MenuModel::new(
        levels
            .iter()
            .map(|(v, key, label)| {
                item(
                    format!("energy-{key}"),
                    label.to_string(),
                    t.energy_level == *v,
                    on,
                    patch(
                        &t.id,
                        TaskChange {
                            energy_level: Some(*v),
                            ..TaskChange::default()
                        },
                    ),
                )
            })
            .collect(),
    )
}

pub fn assignee_menu(t: &Task, s: &Snapshot, on: &OnEdit) -> MenuModel {
    let me = s.user_id.clone();
    MenuModel::new(vec![
        item(
            "assignee-me".into(),
            "You".into(),
            t.assignee_id.as_deref() == Some(me.as_str()),
            on,
            patch(
                &t.id,
                TaskChange {
                    assignee_id: Some(Some(me.clone())),
                    ..TaskChange::default()
                },
            ),
        ),
        item(
            "assignee-none".into(),
            "Unassigned".into(),
            t.assignee_id.is_none(),
            on,
            patch(
                &t.id,
                TaskChange {
                    assignee_id: Some(None),
                    ..TaskChange::default()
                },
            ),
        ),
    ])
}

pub fn team_menu(t: &Task, s: &Snapshot, on: &OnEdit) -> MenuModel {
    let current = t.team_id.clone().flatten();
    let mut items = vec![item(
        "team-none".into(),
        "No team".into(),
        current.is_none(),
        on,
        patch(
            &t.id,
            TaskChange {
                team_id: Some(None),
                ..TaskChange::default()
            },
        ),
    )];
    items.extend(s.teams.iter().map(|tm| {
        item(
            format!("team-{}", tm.id),
            tm.name.clone(),
            current.as_deref() == Some(tm.id.as_str()),
            on,
            patch(
                &t.id,
                TaskChange {
                    team_id: Some(Some(tm.id.clone())),
                    ..TaskChange::default()
                },
            ),
        )
    }));
    MenuModel::new(items)
}

pub fn section_menu(t: &Task, s: &Snapshot, on: &OnEdit) -> MenuModel {
    let current = t.section_id.clone().flatten();
    let mut sections: Vec<_> = s
        .sections
        .iter()
        .filter(|x| x.project_id == t.bucket_id)
        .collect();
    sections.sort_by(|a, b| {
        a.position
            .partial_cmp(&b.position)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut items = vec![item(
        "section-none".into(),
        "No section".into(),
        current.is_none(),
        on,
        patch(
            &t.id,
            TaskChange {
                section_id: Some(None),
                ..TaskChange::default()
            },
        ),
    )];
    items.extend(sections.into_iter().map(|x| {
        item(
            format!("section-{}", x.id),
            x.name.clone(),
            current.as_deref() == Some(x.id.as_str()),
            on,
            patch(
                &t.id,
                TaskChange {
                    section_id: Some(Some(x.id.clone())),
                    ..TaskChange::default()
                },
            ),
        )
    }));
    MenuModel::new(items)
}

/// The tags attached to a task.
pub fn task_tag_ids(t: &Task, s: &Snapshot) -> Vec<String> {
    s.tag_links
        .iter()
        .filter(|l| l.entity_type == "task" && l.entity_id == t.id)
        .map(|l| l.tag_id.clone())
        .collect()
}

pub fn tag_menu(t: &Task, s: &Snapshot, on: &OnEdit) -> MenuModel {
    let attached = task_tag_ids(t, s);
    MenuModel::new(
        s.tags
            .iter()
            .filter(|tg| tg.deleted_at.is_none())
            .map(|tg| {
                let on = on.clone();
                let edit = TaskEdit::ToggleTag {
                    id: t.id.clone(),
                    tag_id: tg.id.clone(),
                };
                MenuItem::checkbox(
                    format!("tag-{}", tg.id),
                    tg.name.clone(),
                    attached.contains(&tg.id),
                )
                .on_select(move |w, cx| on(edit.clone(), w, cx))
            })
            .collect(),
    )
}

/// A typed tag name: the existing tag with that name (any case) toggles on, else a new one.
pub fn tag_from_name(t: &Task, s: &Snapshot, name: &str) -> Option<TaskEdit> {
    let name = name.trim();
    if name.is_empty() {
        return None;
    }
    let lower = name.to_lowercase();
    Some(
        match s
            .tags
            .iter()
            .find(|tg| tg.deleted_at.is_none() && tg.name.to_lowercase() == lower)
        {
            Some(tg) => TaskEdit::ToggleTag {
                id: t.id.clone(),
                tag_id: tg.id.clone(),
            },
            None => TaskEdit::CreateTag {
                id: t.id.clone(),
                name: name.into(),
            },
        },
    )
}
