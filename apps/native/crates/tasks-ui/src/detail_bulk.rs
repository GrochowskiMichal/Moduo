//! The right pane on a selection (`bulk-panel.tsx`, NT-31; tasks-v3 §4, call 82): "4 tasks" in the
//! title row, the first tasks by name, then the values they share and "Mixed" where they differ,
//! as in Figma.
//!
//! The trap: it reads the selected tasks by id from the snapshot, in the view's order the List
//! handed over; a task that left the copy is simply not listed.

use moduo_contracts::model::Task;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::bulk::{day_word_of, due_day_of, shared_value, Shared};
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString};
use moduo_ui::primitives::{DetailTitle, PropertyRow};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::pickers::shown_status;
use crate::words::Clock;

/// How many of the selected tasks the panel lists before "and n more".
const LISTED: usize = 8;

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

fn value(id: &str, label: &str, text: String, cx: &App) -> AnyElement {
    findable(
        div()
            .id(SharedString::from(id.to_string()))
            .aria_label(SharedString::from(format!("{label}: {text}"))),
    )
    .text_color(theme::color(cx, Token::Foreground))
    .child(text)
    .into_any_element()
}

/// The selected tasks found in the copy, in the order given.
pub fn selected_tasks(ids: &[String], s: &Snapshot) -> Vec<Task> {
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

/// The bulk panel for `ids` (two or more).
pub fn bulk_panel(ids: &[String], s: &Snapshot, clock: &Clock, cx: &App) -> AnyElement {
    let tasks = selected_tasks(ids, s);
    let muted = theme::color(cx, Token::MutedForeground);
    let fg = theme::color(cx, Token::Foreground);
    let title = format!("{} tasks", ids.len());
    let status = shared_value(&tasks, |t| shown_status(t, s).1);
    let assignee = shared_value(&tasks, |t| t.assignee_id.clone().filter(|a| !a.is_empty()));
    let priority = shared_value(&tasks, |t| t.priority);
    let due = shared_value(&tasks, |t| due_day_of(t, &clock.now));
    let project = shared_value(&tasks, |t| t.bucket_id.clone());
    let me = s.user_id.clone();
    let names = tasks.iter().take(LISTED).map(|t| {
        div().text_color(fg).child(if t.title.is_empty() {
            "Untitled".to_string()
        } else {
            t.title.clone()
        })
    });
    let more = (tasks.len() > LISTED).then(|| {
        div()
            .text_color(muted)
            .child(format!("and {} more", tasks.len() - LISTED))
    });
    findable(div().id("bulk-panel").aria_label("Selected tasks"))
        .flex()
        .flex_col()
        .gap(sp(4.))
        .p(sp(4.))
        .child(
            findable(
                div()
                    .id("bulk-title")
                    .aria_label(SharedString::from(title.clone())),
            )
            .child(DetailTitle::new(title)),
        )
        .child(
            div()
                .flex()
                .flex_col()
                .gap(sp(1.))
                .children(names)
                .children(more),
        )
        .child(
            div()
                .flex()
                .flex_col()
                .child(PropertyRow::new("Status").child(value(
                    "bulk-status",
                    "Status",
                    shown(status, Some),
                    cx,
                )))
                .child(PropertyRow::new("Assignee").child(value(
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
                    cx,
                )))
                .child(PropertyRow::new("Priority").child(value(
                    "bulk-priority",
                    "Priority",
                    shown(priority, |p| p.map(level)),
                    cx,
                )))
                .child(PropertyRow::new("Due").child(value(
                    "bulk-due",
                    "Due",
                    shown(due, |d| d.map(|d| day_word_of(&d, &clock.now))),
                    cx,
                )))
                .child(PropertyRow::new("Project").child(value(
                    "bulk-project",
                    "Project",
                    shown(project, |id| {
                        s.buckets
                            .iter()
                            .find(|b| b.id == id)
                            .map(|b| b.name.clone())
                    }),
                    cx,
                ))),
        )
        .into_any_element()
}
