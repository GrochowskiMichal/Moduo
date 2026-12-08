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
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, CollectionHeader, CompleteToggle, DropdownMenu, IconButton,
    MenuItem, MenuModel, TextField,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::edit::{OnEdit, TaskEdit};
use crate::words::{format_short_date, Clock};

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

/// Where the header's "+" goes (it shows the add line).
pub type OnAdd = Box<dyn Fn(&mut moduo_ui::gpui::Window, &mut App)>;

/// The section, or nothing for a viewer when there are no subtasks: the CollectionHeader with its
/// count and "+", then each subtask as toggle · title · its due · its assignee when it isn't the
/// parent's (`SubtaskRow`), then the add line while adding.
#[allow(clippy::too_many_arguments)]
pub fn subtasks_section(
    t: &Task,
    s: &Snapshot,
    on: &OnEdit,
    editable: bool,
    field: Option<Entity<TextField>>,
    on_add: Option<OnAdd>,
    clock: &Clock,
    people: &std::collections::HashMap<String, String>,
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
    let mut head = CollectionHeader::new("Subtasks");
    if p.total > 0 {
        head = head.count(format!("{}/{}", p.done, p.total));
    }
    if let Some(f) = on_add {
        head = head.action(
            IconButton::new("detail-subtask-add", IconName::Plus, "Add subtask")
                .on_click(move |w, cx| f(w, cx)),
        );
    }
    let header = findable(
        div()
            .id("detail-subtasks")
            .aria_label(SharedString::from(label.clone())),
    )
    .child(head);
    let mut rows = div().flex().flex_col();
    for (i, sub) in subs.iter().enumerate() {
        let done = sub.status == TaskStatus::Done;
        let closed = matches!(
            sub.category(),
            TaskStatusCategory::Done | TaskStatusCategory::WontDo
        );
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
            // The toggle's own 24 px target, as the web's button has it.
            div()
                .flex_none()
                .size(theme::px(cx, Token::CtrlHXs))
                .flex()
                .items_center()
                .justify_center()
                .child(
                    CompleteToggle::new(
                        SharedString::from(format!("subtask-{}-check", sub.id)),
                        done,
                    )
                    .disabled(!editable)
                    .on_toggle(move |w, cx| on(edit.clone(), w, cx)),
                )
        };
        let title = if sub.title.is_empty() {
            "Untitled".to_string()
        } else {
            sub.title.clone()
        };
        let name = text::font(
            findable(
                div()
                    .id(SharedString::from(format!("subtask-{}", sub.id)))
                    .aria_label(SharedString::from(title.clone())),
            ),
            Family::Sans,
            Token::TextBase,
            Token::FontWeightRegular,
            cx,
        )
        .flex_1()
        .min_w_0()
        .py(sp(0.5))
        .text_color(if closed {
            muted
        } else {
            theme::color(cx, Token::Foreground)
        })
        .when(closed, |el| el.line_through())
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
        let due = sub.due_date.as_deref().map(|d| {
            text::tabular(text::font(
                div().flex_none().whitespace_nowrap().text_color(muted),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            ))
            .child(format_short_date(d, clock))
        });
        // The avatar only when it isn't the parent's assignee (research §11).
        let face = sub
            .assignee_id
            .as_ref()
            .filter(|a| Some(*a) != t.assignee_id.as_ref())
            .map(|uid| {
                let a = AssigneeAvatar::new(format!("subtask-{}-face", sub.id))
                    .size(AssigneeSize::Icon);
                match people.get(uid).filter(|n| !n.is_empty()) {
                    Some(n) => a.person(uid.clone(), n.clone(), None),
                    None => a.unknown(),
                }
            });
        let hover = theme::color(cx, Token::StateHover);
        rows = rows.child(
            div()
                .flex()
                .items_center()
                .gap(sp(2.))
                .min_h(theme::px(cx, Token::RowH))
                .px(sp(1.))
                .rounded(theme::px(cx, Token::RadiusMd))
                .hover(move |s| s.bg(hover))
                .child(check)
                .child(div().flex_1().min_w_0().child(name))
                .children(due)
                .children(face),
        );
    }
    let has_rows = !subs.is_empty();
    Some(
        div()
            .flex()
            .flex_col()
            .child(header.when(has_rows, |el| el.mb(sp(1.))))
            .child(rows)
            .children(field.filter(|_| editable).map(|f| {
                div()
                    .w_full()
                    .mt(sp(1.))
                    // A press in the field stays the field's (the pane's own press would blur it).
                    .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                        cx.stop_propagation()
                    })
                    .child(f)
            }))
            .into_any_element(),
    )
}
