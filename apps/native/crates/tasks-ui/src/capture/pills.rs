//! Quick add's menus (old `quick_add.rs` `header`, `pills`; the detail pane's pickers in old
//! `pickers.rs`): each runs against the draft, so a pick changes `QuickAdd::draft` (a
//! `Pick::Ui`), never the store. Item ids are `<property>-<value>` as in the detail's pickers.
//!
//! The date pickers (`crate::date_pickers`) build their rows for a real task; [`on_draft`] turns
//! their writes into draft edits. Project, assignee, priority and energy are built here until the
//! detail pane's pickers land in this crate (then [`on_draft`] wraps those too).

use moduo_contracts::vocab::{EnergyLevel, PriorityLevel};
use moduo_tasks_core::change::TaskChange;
use moduo_ui::IconName;

use super::quick_add::{QuickAdd, DRAFT};
use crate::choices::{Choice, ChoiceKind, Choices, Pick};
use crate::date_pickers::{due_menu, estimate_menu, schedule_menu};
use crate::edit::TaskEdit;
use crate::intent::TasksIntent;
use crate::ui::{Ctx, TasksUi};

/// Applies a draft edit to the open quick add.
fn to_draft(edit: TaskEdit) -> Pick {
    Pick::ui(move |t: &mut TasksUi| {
        if let Some(q) = t.capture.quick.as_mut() {
            q.apply(&edit);
        }
    })
}

/// A menu whose rows write a task, turned onto the draft (submenus too).
pub fn on_draft(choices: Choices) -> Choices {
    fn walk(items: Vec<Choice>) -> Vec<Choice> {
        items
            .into_iter()
            .map(|mut c| {
                if let Some(Pick::Out(TasksIntent::Edit(e))) = &c.pick {
                    c.pick = Some(to_draft(e.clone()));
                }
                if let ChoiceKind::Submenu(sub) = c.kind {
                    c.kind = ChoiceKind::Submenu(walk(sub));
                }
                c
            })
            .collect()
    }
    Choices {
        items: walk(choices.items),
        ..choices
    }
}

/// A radio row that patches the draft.
fn radio(id: String, label: &str, on: bool, change: TaskChange) -> Choice {
    Choice::radio(id, label, on).on_pick(to_draft(TaskEdit::Patch {
        id: DRAFT.into(),
        change,
    }))
}

/// "Task" ▾: the capture's type (only Task on this app).
pub fn type_menu() -> Choices {
    Choices::new(vec![Choice::radio("capture-type-task", "Task", true)])
}

/// The destination ▾: the Inbox first, then the projects (`min-w-56`).
pub fn destination_menu(q: &QuickAdd, ctx: &Ctx) -> Choices {
    let mut buckets: Vec<_> = ctx
        .snapshot
        .buckets
        .iter()
        .filter(|b| b.deleted_at.is_none())
        .collect();
    buckets.sort_by_key(|b| !b.is_system);
    let items = buckets
        .into_iter()
        .map(|b| {
            let name = if b.is_system {
                "Inbox"
            } else {
                b.name.as_str()
            };
            radio(
                format!("project-{}", b.id),
                name,
                b.id == q.draft.bucket_id,
                TaskChange {
                    bucket_id: Some(b.id.clone()),
                    ..TaskChange::default()
                },
            )
        })
        .collect();
    Choices::new(items).width_steps(56.)
}

/// Assign: You, or Unassigned (`min-w-56`).
pub fn assign_menu(q: &QuickAdd, ctx: &Ctx) -> Choices {
    let me = ctx.snapshot.user_id.clone();
    let who = q.draft.assignee_id.as_deref();
    Choices::new(vec![
        radio(
            "assignee-me".into(),
            "You",
            who == Some(me.as_str()),
            TaskChange {
                assignee_id: Some(Some(me.clone())),
                ..TaskChange::default()
            },
        ),
        radio(
            "assignee-none".into(),
            "Unassigned",
            who.is_none(),
            TaskChange {
                assignee_id: Some(None),
                ..TaskChange::default()
            },
        ),
    ])
    .width_steps(56.)
}

/// Due: the detail's due presets, on the draft.
pub fn due_choices(q: &QuickAdd, ctx: &Ctx) -> Choices {
    on_draft(due_menu(&q.draft, &ctx.clock))
}

/// Tags: a checkbox per tag, kept open; none yet says how to make one.
pub fn tags_menu(q: &QuickAdd, ctx: &Ctx) -> Choices {
    let items: Vec<Choice> = ctx
        .snapshot
        .tags
        .iter()
        .filter(|t| t.deleted_at.is_none())
        .map(|t| {
            Choice::checkbox(
                format!("tag-{}", t.id),
                t.name.clone(),
                q.tags.contains(&t.id),
            )
            .keep_open()
            .on_pick(to_draft(TaskEdit::ToggleTag {
                id: DRAFT.into(),
                tag_id: t.id.clone(),
            }))
        })
        .collect();
    if items.is_empty() {
        Choices::new(vec![Choice::action(
            "tags-none",
            "Type # in the title to make a tag.",
        )
        .disabled(true)])
    } else {
        Choices::new(items).width_steps(48.)
    }
}

/// Priority: None · Low · Medium · High.
pub fn priority_menu(q: &QuickAdd) -> Choices {
    let levels = [
        (None, "none", "None"),
        (Some(PriorityLevel::Low), "low", "Low"),
        (Some(PriorityLevel::Medium), "medium", "Medium"),
        (Some(PriorityLevel::High), "high", "High"),
    ];
    Choices::new(
        levels
            .iter()
            .map(|(v, key, label)| {
                radio(
                    format!("priority-{key}"),
                    label,
                    q.draft.priority == *v,
                    TaskChange {
                        priority: Some(*v),
                        ..TaskChange::default()
                    },
                )
            })
            .collect(),
    )
}

/// Energy: None · Low · Medium · High.
pub fn energy_menu(q: &QuickAdd) -> Choices {
    let levels = [
        (None, "none", "None"),
        (Some(EnergyLevel::Low), "low", "Low"),
        (Some(EnergyLevel::Medium), "medium", "Medium"),
        (Some(EnergyLevel::High), "high", "High"),
    ];
    Choices::new(
        levels
            .iter()
            .map(|(v, key, label)| {
                radio(
                    format!("energy-{key}"),
                    label,
                    q.draft.energy_level == *v,
                    TaskChange {
                        energy_level: Some(*v),
                        ..TaskChange::default()
                    },
                )
            })
            .collect(),
    )
}

/// More: the rest of the task's fields, each the detail pane's picker.
pub fn more_menu(q: &QuickAdd, ctx: &Ctx) -> Choices {
    let d = &q.draft;
    Choices::new(vec![
        Choice::submenu(
            "more-scheduled",
            "Scheduled",
            on_draft(schedule_menu(d, &ctx.clock)).into_items(),
        )
        .icon(IconName::CalendarDays),
        Choice::submenu(
            "more-estimate",
            "Estimate",
            on_draft(estimate_menu(d, &ctx.clock)).into_items(),
        ),
        Choice::submenu("more-energy", "Energy", energy_menu(q).into_items()),
    ])
}
