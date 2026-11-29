//! The right pane (`task-detail-panel.tsx`, NT-20): the selected task, read-only. A header with the
//! project and section crumbs, the title, the done or won't-do line and the property rows
//! (`task-detail-properties.tsx`), with the optional properties not set yet named in one quiet
//! "Add property" line (`detail-properties.ts`). No selection, the hint; a task you can't see,
//! "Private item".
//!
//! The traps this file exists for:
//!   - **Its own entity, reading one task by id**: a List redraw doesn't redraw it, and the other
//!     way round. It takes the snapshot and the id; nothing else.
//!   - **"Gone" only once the rest has loaded**: a Done task may simply not be read yet.
//!   - **Nothing about a task you can't open leaks**: no title, no project, never "Inbox".
//!   - Four pixels of side padding so focus rings aren't clipped.

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{EnergyLevel, PriorityLevel, TaskStatusCategory};
use moduo_tasks_core::estimate_of;
use moduo_tasks_core::statuses::status_key_of;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, SharedString, Window};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{DetailTitle, EmptyState, PropertyRow};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::words::{due_label, format_short_date, Clock};

/// The optional rows, in panel order, and their names.
pub const OPTIONAL_PROPERTIES: [(&str, &str); 6] = [
    ("energy", "Energy"),
    ("scheduled", "Scheduled"),
    ("reminder", "Reminder"),
    ("estimate", "Estimate"),
    ("repeat", "Repeat"),
    ("waiting", "Waiting on"),
];

pub struct TaskDetail {
    snapshot: Arc<Snapshot>,
    clock: Clock,
    task_id: Option<String>,
    can_edit: bool,
}

impl TaskDetail {
    pub fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        Self {
            snapshot,
            clock,
            task_id: None,
            can_edit: true,
        }
    }

    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if Arc::ptr_eq(&snapshot, &self.snapshot) {
            return;
        }
        // Only a change to this task (or to whether it can be found) redraws the pane.
        let before = self.task().cloned();
        let rest = self.snapshot.rest_loaded;
        self.snapshot = snapshot;
        if self.task().cloned() != before || rest != self.snapshot.rest_loaded {
            cx.notify();
        }
    }

    /// The task the pane shows (the cursor's), or none.
    pub fn set_task(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if id != self.task_id {
            self.task_id = id;
            cx.notify();
        }
    }

    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        if can_edit != self.can_edit {
            self.can_edit = can_edit;
            cx.notify();
        }
    }

    pub fn set_clock(&mut self, clock: Clock, cx: &mut Context<Self>) {
        if clock != self.clock {
            self.clock = clock;
            cx.notify();
        }
    }

    fn task(&self) -> Option<&Task> {
        let id = self.task_id.as_deref()?;
        self.snapshot
            .tasks
            .iter()
            .chain(self.snapshot.archived_tasks.iter())
            .find(|t| t.id == id)
    }
}

fn labelled(
    id: impl Into<SharedString>,
    label: impl Into<SharedString>,
) -> impl IntoElement + ParentElement + Styled {
    findable(div().id(id.into()).aria_label(label.into()))
}

fn level_word(p: Option<PriorityLevel>) -> &'static str {
    match p {
        Some(PriorityLevel::High) => "High",
        Some(PriorityLevel::Medium) => "Medium",
        Some(PriorityLevel::Low) => "Low",
        None => "none",
    }
}

fn energy_word(e: EnergyLevel) -> &'static str {
    match e {
        EnergyLevel::High => "High",
        EnergyLevel::Medium => "Medium",
        EnergyLevel::Low => "Low",
    }
}

fn value_text(id: &str, label: String, shown: String, cx: &App) -> AnyElement {
    labelled(id.to_string(), label)
        .text_color(theme::color(cx, Token::Foreground))
        .child(shown)
        .into_any_element()
}

/// The optional properties a task has a value for (`isPropertySet`).
pub fn set_properties(task: &Task, s: &Snapshot) -> Vec<&'static str> {
    let me = s.user_id.as_str();
    let sessions = s.sessions.iter().any(|x| x.task_id == task.id);
    let reminders = s
        .reminders
        .iter()
        .any(|r| r.task_id == task.id && r.user_id == me);
    let waiting = s.waiting.iter().any(|w| w.task_id == task.id);
    OPTIONAL_PROPERTIES
        .iter()
        .map(|(k, _)| *k)
        .filter(|k| match *k {
            "energy" => task.energy_level.is_some(),
            "scheduled" => sessions || task.scheduled_at.is_some(),
            "reminder" => reminders,
            "estimate" => estimate_of(task).is_some() || task.time_spent_seconds > 0,
            "repeat" => task.recurrence.is_some(),
            "waiting" => waiting,
            _ => false,
        })
        .collect()
}

impl TaskDetail {
    fn empty(&self) -> AnyElement {
        let mut hint = String::from("↑ ↓ to move · ⏎ to open");
        if self.can_edit {
            hint.push_str(" · C to capture a new one");
        }
        labelled("detail-empty", "Select a task")
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .child(EmptyState::new("Select a task").hint(hint))
            .into_any_element()
    }

    fn private(&self, cx: &App) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        labelled("detail-private", "Private item")
            .size_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(sp(2.))
            .px(sp(2.))
            .child(Icon::new(IconName::Lock).size(IconSize::Md).color(muted))
            .child(
                div()
                    .text_color(theme::color(cx, Token::Foreground))
                    .child("Private item"),
            )
            .child(
                div()
                    .text_color(muted)
                    .child("Ask someone in its project to share it with you."),
            )
            .into_any_element()
    }

    fn state_line(&self, id: &str, label: String, icon: IconName, cx: &App) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        labelled(id.to_string(), label.clone())
            .flex()
            .items_center()
            .gap(sp(2.))
            .rounded(theme::px(cx, Token::RadiusMd))
            .bg(theme::color(cx, Token::Muted))
            .px(sp(2.))
            .py(sp(1.5))
            .text_color(muted)
            .child(Icon::new(icon).size(IconSize::Sm).color(muted))
            .child(div().min_w_0().flex_1().child(label))
            .into_any_element()
    }

    fn panel(&self, t: &Task, cx: &App) -> AnyElement {
        let s = &self.snapshot;
        let bucket = s
            .buckets
            .iter()
            .chain(s.archived_buckets.iter())
            .find(|b| b.id == t.bucket_id);
        let project = bucket.map_or_else(
            || "Private project".to_string(),
            |b| {
                if b.is_system {
                    "Inbox".to_string()
                } else {
                    b.name.clone()
                }
            },
        );
        let has_sections = s.sections.iter().any(|x| x.project_id == t.bucket_id);
        let section = t
            .section_id
            .clone()
            .flatten()
            .and_then(|id| {
                s.sections
                    .iter()
                    .find(|x| x.id == id)
                    .map(|x| x.name.clone())
            })
            .unwrap_or_else(|| "No section".into());
        let muted = theme::color(cx, Token::MutedForeground);
        let mut crumbs = div()
            .flex()
            .items_center()
            .gap(sp(1.))
            .text_color(muted)
            .child(
                labelled("detail-project", format!("Project: {project}")).child(project.clone()),
            );
        if has_sections {
            crumbs = crumbs
                .child("›")
                .child(labelled("detail-section", format!("Section: {section}")).child(section));
        }
        if let Some(parent) = t
            .parent_id
            .as_deref()
            .and_then(|p| s.tasks.iter().find(|x| x.id == p))
        {
            let title = if parent.title.is_empty() {
                "Untitled".to_string()
            } else {
                parent.title.clone()
            };
            crumbs = crumbs
                .child("›")
                .child(labelled("detail-parent", format!("Parent: {title}")).child(title));
        }

        let status_name = t
            .status_id
            .as_ref()
            .and_then(|id| s.statuses.iter().find(|st| &st.id == id))
            .map(|st| st.name.clone())
            .unwrap_or_else(|| status_key_of(t).label().to_string());
        let assignee = match t.assignee_id.as_deref() {
            None => "Unassigned".to_string(),
            Some(a) if a == s.user_id => "You".to_string(),
            Some(_) => "A member".to_string(),
        };
        let mut rows: Vec<AnyElement> = vec![
            PropertyRow::new("Status")
                .child(value_text(
                    "detail-status",
                    format!("Status: {status_name}"),
                    status_name.clone(),
                    cx,
                ))
                .into_any_element(),
            PropertyRow::new("Assignee")
                .child(value_text(
                    "detail-assignee",
                    format!("Assignee: {assignee}"),
                    assignee.clone(),
                    cx,
                ))
                .children((!s.teams.is_empty()).then(|| {
                    let team =
                        t.team_id.clone().flatten().and_then(|id| {
                            s.teams.iter().find(|x| x.id == id).map(|x| x.name.clone())
                        });
                    let label = team
                        .as_ref()
                        .map_or("Route to a team".to_string(), |n| format!("Team: {n}"));
                    value_text(
                        "detail-team",
                        label,
                        team.unwrap_or_else(|| "Team".into()),
                        cx,
                    )
                }))
                .into_any_element(),
            PropertyRow::new("Priority")
                .child(value_text(
                    "detail-priority",
                    format!("Priority: {}", level_word(t.priority)),
                    if t.priority.is_some() {
                        level_word(t.priority).to_string()
                    } else {
                        "None".into()
                    },
                    cx,
                ))
                .into_any_element(),
            {
                let due = due_label(t, &self.clock);
                PropertyRow::new("Due")
                    .child(value_text(
                        "detail-due",
                        format!("Due: {}", due.clone().unwrap_or_else(|| "none".into())),
                        due.unwrap_or_else(|| "No date".into()),
                        cx,
                    ))
                    .into_any_element()
            },
        ];
        let set = set_properties(t, s);
        if let Some(e) = t.energy_level {
            rows.push(
                PropertyRow::new("Energy")
                    .child(value_text(
                        "detail-energy",
                        format!("Energy: {}", energy_word(e)),
                        energy_word(e).into(),
                        cx,
                    ))
                    .into_any_element(),
            );
        }
        if set.contains(&"scheduled") {
            let when = t
                .scheduled_at
                .as_deref()
                .map(|at| format_short_date(at, &self.clock));
            rows.push(
                PropertyRow::new("Scheduled")
                    .child(value_text(
                        "detail-scheduled",
                        format!("Scheduled: {}", when.clone().unwrap_or_default()),
                        when.unwrap_or_default(),
                        cx,
                    ))
                    .into_any_element(),
            );
        }
        for (key, name) in [
            ("reminder", "Reminder"),
            ("estimate", "Estimate"),
            ("repeat", "Repeat"),
        ] {
            if set.contains(&key) {
                rows.push(
                    PropertyRow::new(name)
                        .child(value_text(
                            &format!("detail-{key}"),
                            format!("{name}: set"),
                            "Set".into(),
                            cx,
                        ))
                        .into_any_element(),
                );
            }
        }
        let tags: Vec<String> = s
            .tag_links
            .iter()
            .filter(|l| l.entity_type == "task" && l.entity_id == t.id)
            .filter_map(|l| {
                s.tags
                    .iter()
                    .find(|tg| tg.id == l.tag_id)
                    .map(|tg| tg.name.clone())
            })
            .collect();
        let tags_label = if tags.is_empty() {
            "Tags: none".to_string()
        } else {
            format!("Tags: {}", tags.join(", "))
        };
        rows.push(
            PropertyRow::new("Tags")
                .child(value_text(
                    "detail-tags",
                    tags_label,
                    if tags.is_empty() {
                        "Add tag".into()
                    } else {
                        tags.join(" · ")
                    },
                    cx,
                ))
                .into_any_element(),
        );
        let quiet: Vec<&str> = OPTIONAL_PROPERTIES
            .iter()
            .filter(|(k, _)| !set.contains(k))
            .map(|(_, n)| *n)
            .collect();
        let add_line = (!quiet.is_empty()).then(|| {
            labelled(
                "detail-add-property",
                format!("Add property: {}", quiet.join(" · ")),
            )
            .text_color(muted)
            .child(format!("+ {}", quiet.join(" · ")))
        });

        let category = t.category();
        let done_line = (category == TaskStatusCategory::Done).then(|| {
            let when = t
                .completed_at
                .as_deref()
                .map(|at| format_short_date(at, &self.clock));
            let by = t
                .completed_by
                .as_deref()
                .map(|b| if b == s.user_id { "you" } else { "a member" });
            let mut label = String::from("Done");
            if let Some(w) = when {
                label.push_str(&format!(" {w}"));
            }
            if let Some(b) = by {
                label.push_str(&format!(" by {b}"));
            }
            self.state_line("detail-done", label, IconName::Check, cx)
        });
        let wontdo_line = (category == TaskStatusCategory::WontDo)
            .then(|| self.state_line("detail-wontdo", "Won’t do".into(), IconName::Ban, cx));
        let title = if t.title.is_empty() {
            "Untitled".to_string()
        } else {
            t.title.clone()
        };
        div()
            .id("detail-panel")
            .size_full()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .px(sp(1.))
            .overflow_y_scroll()
            .child(crumbs)
            .child(labelled("detail-title", title.clone()).child(DetailTitle::new(title)))
            .children(done_line)
            .children(wontdo_line)
            .child(div().flex().flex_col().gap(sp(0.5)).children(rows))
            .children(add_line)
            .into_any_element()
    }
}

impl Render for TaskDetail {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let body = match (&self.task_id, self.task()) {
            (None, _) => self.empty(),
            (Some(_), Some(t)) => self.panel(&t.clone(), cx),
            // Not read yet: a Done or Won't do task may still be on its way.
            (Some(_), None) if !self.snapshot.rest_loaded => div().into_any_element(),
            (Some(_), None) => self.private(cx),
        };
        div().size_full().child(body)
    }
}
