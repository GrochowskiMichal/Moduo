//! The pane's Subtasks (`task-detail-collections.tsx` `SubtasksSection`, NT-24): "Subtasks d/t", each
//! subtask with its check, its title and a menu that moves it among its siblings (⌥⇧↑/↓'s job until
//! the drag layer, NT-32), and the line that adds one.

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::statuses::StatusTarget;
use moduo_tasks_core::subtask_order::subtask_position_at;
use moduo_tasks_core::subtasks::subtask_progress;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Entity, SharedString};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{DropdownMenu, MenuItem, MenuModel, TextField};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::edit::{OnEdit, TaskEdit};

/// The task's subtasks, in their order.
pub fn subtasks_of(t: &Task, s: &Snapshot) -> Vec<Task> {
    let mut v: Vec<Task> = s
        .tasks
        .iter()
        .filter(|x| x.parent_id.as_deref() == Some(t.id.as_str()))
        .cloned()
        .collect();
    v.sort_by(|a, b| a.position.cmp(&b.position));
    v
}

fn move_item(
    id: String,
    label: &str,
    sub: &Task,
    siblings: &[Task],
    to: i64,
    s: &Snapshot,
    on: &OnEdit,
) -> Option<MenuItem> {
    let mut all: Vec<Task> = s.tasks.iter().cloned().collect();
    all.sort_by(|a, b| a.position.cmp(&b.position));
    let ids: Vec<&str> = siblings.iter().map(|x| x.id.as_str()).collect();
    let position = subtask_position_at(&all, &ids, &sub.id, to)?;
    let on = on.clone();
    let edit = TaskEdit::Patch {
        id: sub.id.clone(),
        change: moduo_tasks_core::change::TaskChange {
            position: Some(position),
            ..Default::default()
        },
    };
    Some(MenuItem::action(id, label.to_string()).on_select(move |w, cx| on(edit.clone(), w, cx)))
}

/// The section, or nothing for a viewer when there are no subtasks.
pub fn subtasks_section(
    t: &Task,
    s: &Snapshot,
    on: &OnEdit,
    editable: bool,
    field: Option<Entity<TextField>>,
    cx: &App,
) -> Option<AnyElement> {
    let subs = subtasks_of(t, s);
    if subs.is_empty() && !editable {
        return None;
    }
    let p = subtask_progress(&subs);
    let muted = theme::color(cx, Token::MutedForeground);
    let label = if p.total > 0 {
        format!("Subtasks {}/{}", p.done, p.total)
    } else {
        "Subtasks".into()
    };
    let header = findable(
        div()
            .id("detail-subtasks")
            .aria_label(SharedString::from(label.clone())),
    )
    .text_color(muted)
    .child(label);
    let mut rows = div().flex().flex_col().gap(sp(0.5));
    for (i, sub) in subs.iter().enumerate() {
        let done = sub.status == TaskStatus::Done;
        let check = {
            let on = on.clone();
            let target = if done {
                TaskStatusCategory::Todo
            } else {
                TaskStatusCategory::Done
            };
            let edit = TaskEdit::Status {
                id: sub.id.clone(),
                target: StatusTarget::Category(target),
            };
            findable(
                div()
                    .id(SharedString::from(format!("subtask-{}-check", sub.id)))
                    .aria_label(SharedString::from(if done {
                        "Mark not done"
                    } else {
                        "Mark done"
                    })),
            )
            .flex_none()
            .child(
                Icon::new(if done {
                    IconName::CircleCheck
                } else {
                    IconName::Circle
                })
                .size(IconSize::Sm)
                .color(muted),
            )
            .when(editable, |el| {
                el.on_click(move |_, w, cx| on(edit.clone(), w, cx))
            })
        };
        let title = if sub.title.is_empty() {
            "Untitled".to_string()
        } else {
            sub.title.clone()
        };
        let name = findable(
            div()
                .id(SharedString::from(format!("subtask-{}", sub.id)))
                .aria_label(SharedString::from(title.clone())),
        )
        .flex_1()
        .min_w_0()
        .truncate()
        .text_color(theme::color(
            cx,
            if done {
                Token::MutedForeground
            } else {
                Token::Foreground
            },
        ))
        .child(title);
        let name: AnyElement = if editable {
            let (sub2, subs2, snap, on2) = (sub.clone(), subs.clone(), s.clone(), on.clone());
            let n = i as i64;
            DropdownMenu::new(format!("subtask-{}-menu", sub.id), name, move |_, _| {
                let items: Vec<MenuItem> = [
                    move_item(
                        format!("subtask-{}-up", sub2.id),
                        "Move up",
                        &sub2,
                        &subs2,
                        n - 1,
                        &snap,
                        &on2,
                    ),
                    move_item(
                        format!("subtask-{}-down", sub2.id),
                        "Move down",
                        &sub2,
                        &subs2,
                        n + 1,
                        &snap,
                        &on2,
                    ),
                ]
                .into_iter()
                .flatten()
                .collect();
                MenuModel::new(items)
            })
            .into_any_element()
        } else {
            name.into_any_element()
        };
        rows = rows.child(
            div()
                .flex()
                .items_center()
                .gap(sp(2.))
                .child(check)
                .child(name),
        );
    }
    Some(
        div()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .child(header)
            .child(rows)
            .children(field.filter(|_| editable).map(|f| {
                div()
                    .w_full()
                    // A press in the field stays the field's (the pane's own press would blur it).
                    .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                        cx.stop_propagation()
                    })
                    .child(f)
            }))
            .into_any_element(),
    )
}
