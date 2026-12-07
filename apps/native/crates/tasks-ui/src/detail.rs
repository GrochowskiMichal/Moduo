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

use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{EnergyLevel, PriorityLevel, TaskStatusCategory};
use moduo_tasks_core::estimate_of;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, Entity, SharedString, Subscription, Window,
};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    DetailTitle, DropdownMenu, EmptyState, MenuModel, PropertyRow, TextField,
};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::date_pickers::{
    add_session_menu, due_menu, due_time_menu, estimate_menu, is_paused, reminder_label,
    reminder_menu, schedule_menu, session_menu,
};
use crate::edit::{OnEdit, TaskEdit};
use crate::pickers::{
    assignee_menu, energy_menu, priority_menu, project_menu, section_menu, shown_status,
    status_menu, tag_menu, team_menu,
};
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

/// Where the pane asks for a task's thread.
pub type OnFeedRequest = Rc<dyn Fn(String, crate::feed::FeedReason, &mut App)>;

#[path = "detail_extras.rs"]
mod extras;
#[path = "detail_fields.rs"]
mod fields;

pub struct TaskDetail {
    snapshot: Arc<Snapshot>,
    clock: Clock,
    task_id: Option<String>,
    can_edit: bool,
    on_edit: Option<OnEdit>,
    /// "Add tag": a typed name attaches that tag or makes it (NT-21).
    tag_field: Option<(Entity<TextField>, Subscription)>,
    /// "Add subtask" (NT-24).
    subtask_field: Option<(Entity<TextField>, Subscription)>,
    /// The description's source box while editing, its subscriptions, and the text it opened on.
    desc_editing: Option<(Entity<TextField>, Vec<Subscription>, String)>,
    /// The description shows whole (Show more).
    desc_expanded: bool,
    /// The pane's own focus: a press outside a field takes it, so the field's blur ends its edit.
    focus: Option<moduo_ui::gpui::FocusHandle>,
    /// The feed (NT-26): the thread read for a task, how it shows, its composer.
    feed: Option<(String, crate::feed::FeedData)>,
    feed_opened: std::collections::HashSet<String>,
    feed_comments_only: bool,
    composer: Option<(Entity<TextField>, Subscription)>,
    /// The comment the composer edits, when it does.
    editing_comment: Option<String>,
    on_feed_request: Option<OnFeedRequest>,
    /// Two or more selected (NT-31): the pane is the bulk panel.
    selection: Vec<String>,
    /// With no task open: the project panel (NT-35).
    project_view: Option<moduo_ui::gpui::AnyView>,
    extras: extras::Extras,
}

impl TaskDetail {
    pub fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        Self {
            snapshot,
            clock,
            task_id: None,
            can_edit: true,
            on_edit: None,
            tag_field: None,
            subtask_field: None,
            desc_editing: None,
            desc_expanded: false,
            focus: None,
            feed: None,
            feed_opened: Default::default(),
            feed_comments_only: false,
            composer: None,
            editing_comment: None,
            on_feed_request: None,
            selection: Vec::new(),
            project_view: None,
            extras: Default::default(),
        }
    }

    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if Arc::ptr_eq(&snapshot, &self.snapshot) {
            return;
        }
        // A comment of this task changed (a post, an edit, a delete, live): read its thread again.
        if let Some(id) = self.task_id.clone() {
            if self.snapshot.comment_counts.get(&id) != snapshot.comment_counts.get(&id) {
                self.request_feed(id, crate::feed::FeedReason::Changed, cx);
            }
        }
        // Only a change to this task (or to whether it can be found) redraws the pane.
        let before = self.task().cloned();
        let rest = self.snapshot.rest_loaded;
        self.snapshot = snapshot;
        self.extras_snapshot(cx);
        if self.task().cloned() != before
            || rest != self.snapshot.rest_loaded
            || self.selection.len() >= 2
        {
            cx.notify();
        }
    }

    /// The task the pane shows (the cursor's), or none.
    pub fn set_task(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if id != self.task_id {
            self.task_id = id;
            self.desc_expanded = false;
            self.desc_editing = None;
            self.feed_opened.clear();
            self.editing_comment = None;
            if let Some(id) = self.task_id.clone() {
                self.request_feed(id, crate::feed::FeedReason::Opened, cx);
            }
            cx.notify();
        }
    }

    /// The multi-selection, in the view's order: two or more show the bulk panel.
    pub fn set_selection(&mut self, ids: Vec<String>, cx: &mut Context<Self>) {
        if ids != self.selection {
            self.selection = ids;
            cx.notify();
        }
    }

    /// What shows with no task open (the project panel).
    pub fn set_project_view(
        &mut self,
        view: Option<moduo_ui::gpui::AnyView>,
        cx: &mut Context<Self>,
    ) {
        self.project_view = view;
        cx.notify();
    }

    /// Where property edits are reported (the owner runs the commands).
    pub fn on_edit(&mut self, f: impl Fn(TaskEdit, &mut Window, &mut App) + 'static) {
        self.on_edit = Some(Rc::new(f));
    }

    /// Reports through whatever `on_edit` holds when an item is picked.
    fn edits(&self, cx: &mut Context<Self>) -> OnEdit {
        let me = cx.entity().downgrade();
        Rc::new(move |e, w, cx| {
            if let Some(f) = me.upgrade().and_then(|d| d.read(cx).on_edit.clone()) {
                f(e, w, cx);
            }
        })
    }

    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        if can_edit != self.can_edit {
            self.can_edit = can_edit;
            cx.notify();
        }
    }

    /// The clock the view reads dates on.
    pub fn clock(&self) -> &Clock {
        &self.clock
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

/// A value that opens its menu when the person may edit, a plain value otherwise.
fn picker(
    id: &str,
    label: String,
    shown: String,
    editable: bool,
    model: impl Fn() -> MenuModel + 'static,
    cx: &App,
) -> AnyElement {
    let value = value_text(id, label, shown, cx);
    if !editable {
        return value;
    }
    DropdownMenu::new(format!("{id}-menu"), value, move |_, _| model()).into_any_element()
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

    fn panel(&mut self, t: &Task, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let on = self.edits(cx);
        let editable = self.can_edit;
        let (mut repeat, relations) = (
            Some(self.repeat_value(t, editable, cx)),
            self.relations_section(t, cx),
        );
        if editable {
            self.ensure_tag_field(window, cx);
            self.ensure_subtask_field(window, cx);
        }
        let subtask_field = self.subtask_field.as_ref().map(|(f, _)| f.clone());
        self.ensure_composer(window, cx);
        let composer = self.composer.as_ref().map(|(f, _)| f.clone());
        let feed_on: crate::feed::OnFeedPress = {
            let me = cx.entity().downgrade();
            Rc::new(move |p, w, cx| {
                me.update(cx, |d, cx| d.feed_press(p, w, cx)).ok();
            })
        };
        let tag_field = self.tag_field.as_ref().map(|(f, _)| f.clone());
        let snap = self.snapshot.clone();
        let task = t.clone();
        let menu = |f: fn(&Task, &Snapshot, &OnEdit) -> MenuModel| {
            let (t, s, on) = (task.clone(), snap.clone(), on.clone());
            move || f(&t, &s, &on)
        };
        let clock = self.clock.clone();
        let dmenu = |f: fn(&Task, &Clock, &OnEdit) -> MenuModel| {
            let (t, c, on) = (task.clone(), clock.clone(), on.clone());
            move || f(&t, &c, &on)
        };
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
            .child(picker(
                "detail-project",
                format!("Project: {project}"),
                project.clone(),
                editable,
                menu(project_menu),
                cx,
            ));
        if has_sections {
            crumbs = crumbs.child("›").child(picker(
                "detail-section",
                format!("Section: {section}"),
                section,
                editable,
                menu(section_menu),
                cx,
            ));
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

        let (_, status_name) = shown_status(t, s);
        let assignee = match t.assignee_id.as_deref() {
            None => "Unassigned".to_string(),
            Some(a) if a == s.user_id => "You".to_string(),
            Some(_) => "A member".to_string(),
        };
        let mut rows: Vec<AnyElement> = vec![
            PropertyRow::new("Status")
                .child(picker(
                    "detail-status",
                    format!("Status: {status_name}"),
                    status_name.clone(),
                    editable,
                    menu(status_menu),
                    cx,
                ))
                .into_any_element(),
            PropertyRow::new("Assignee")
                .child(picker(
                    "detail-assignee",
                    format!("Assignee: {assignee}"),
                    assignee.clone(),
                    editable,
                    menu(assignee_menu),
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
                    picker(
                        "detail-team",
                        label,
                        team.unwrap_or_else(|| "Team".into()),
                        editable,
                        menu(team_menu),
                        cx,
                    )
                }))
                .into_any_element(),
            PropertyRow::new("Priority")
                .child(picker(
                    "detail-priority",
                    format!("Priority: {}", level_word(t.priority)),
                    if t.priority.is_some() {
                        level_word(t.priority).to_string()
                    } else {
                        "None".into()
                    },
                    editable,
                    menu(|t, _, on| priority_menu(t, on)),
                    cx,
                ))
                .into_any_element(),
            {
                let due = due_label(t, &self.clock);
                let time = t.due_time.clone();
                PropertyRow::new("Due")
                    .child(picker(
                        "detail-due",
                        format!("Due: {}", due.clone().unwrap_or_else(|| "none".into())),
                        due.clone().unwrap_or_else(|| "No date".into()),
                        editable,
                        dmenu(due_menu),
                        cx,
                    ))
                    .child({
                        picker(
                            "detail-due-time",
                            format!(
                                "Due time: {}",
                                time.clone().unwrap_or_else(|| "none".into())
                            ),
                            time.clone().unwrap_or_else(|| "Add time".into()),
                            editable,
                            dmenu(due_time_menu),
                            cx,
                        )
                    })
                    .into_any_element()
            },
        ];
        let set = set_properties(t, s);
        let sessions: Vec<_> = s
            .sessions
            .iter()
            .filter(|x| x.task_id == t.id)
            .cloned()
            .collect();
        if let Some(e) = t.energy_level {
            rows.push(
                PropertyRow::new("Energy")
                    .child(picker(
                        "detail-energy",
                        format!("Energy: {}", energy_word(e)),
                        energy_word(e).into(),
                        editable,
                        menu(|t, _, on| energy_menu(t, on)),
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
                    .child(picker(
                        "detail-scheduled",
                        format!("Scheduled: {}", when.clone().unwrap_or_default()),
                        when.unwrap_or_default(),
                        editable,
                        dmenu(schedule_menu),
                        cx,
                    ))
                    .children(sessions.iter().map(|ss| {
                        let when = format_short_date(&ss.starts_at, &self.clock);
                        let value =
                            labelled(format!("session-{}", ss.id), format!("Session: {when}"))
                                .text_color(theme::color(cx, Token::Foreground))
                                .child(when);
                        if !editable {
                            return value.into_any_element();
                        }
                        let (ss2, on, ck) = (ss.clone(), on.clone(), self.clock.clone());
                        DropdownMenu::new(format!("session-{}-menu", ss.id), value, move |_, _| {
                            session_menu(&ss2, &ck, &on)
                        })
                        .into_any_element()
                    }))
                    .children(editable.then(|| {
                        let open = dmenu(add_session_menu);
                        DropdownMenu::new(
                            "add-session-menu",
                            labelled("add-session", "Add session")
                                .text_color(muted)
                                .child("+ Session"),
                            move |_, _| open(),
                        )
                        .into_any_element()
                    }))
                    .into_any_element(),
            );
        }
        if set.contains(&"estimate") {
            let shown = moduo_tasks_core::estimate_of(t)
                .map(|m| format!("~{}", crate::words::format_duration(m)))
                .unwrap_or_else(|| "Tracked".into());
            rows.push(
                PropertyRow::new("Estimate")
                    .child(picker(
                        "detail-estimate",
                        format!("Estimate: {shown}"),
                        shown,
                        editable,
                        dmenu(estimate_menu),
                        cx,
                    ))
                    .into_any_element(),
            );
        }
        if set.contains(&"reminder") {
            let mine: Vec<_> = s
                .reminders
                .iter()
                .filter(|r| r.task_id == t.id && r.user_id == s.user_id)
                .cloned()
                .collect();
            let first = mine.first().map(|r| {
                format!(
                    "{}{}",
                    reminder_label(r, &self.clock),
                    if is_paused(r) { " · paused" } else { "" }
                )
            });
            let (tt, cc, on2, mine2) = (t.clone(), self.clock.clone(), on.clone(), mine.clone());
            rows.push(
                PropertyRow::new("Reminder")
                    .child(picker(
                        "detail-reminder",
                        format!(
                            "Reminder: {}",
                            first.clone().unwrap_or_else(|| "add one".into())
                        ),
                        first.unwrap_or_else(|| "Add reminder".into()),
                        // Anyone who can see the task keeps their own reminders (D10-10).
                        true,
                        move || reminder_menu(&tt, &mine2, &cc, &on2),
                        cx,
                    ))
                    .into_any_element(),
            );
        }
        {
            if let (true, Some(r)) = (set.contains(&"repeat"), repeat.take()) {
                rows.push(PropertyRow::new("Repeat").child(r).into_any_element());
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
                .child(picker(
                    "detail-tags",
                    tags_label,
                    if tags.is_empty() {
                        "Add tag".into()
                    } else {
                        tags.join(" · ")
                    },
                    editable,
                    menu(tag_menu),
                    cx,
                ))
                .children(tag_field.map(|f| {
                    div()
                        .w_full()
                        .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                            cx.stop_propagation()
                        })
                        .child(f)
                }))
                .into_any_element(),
        );
        let quiet: Vec<&str> = OPTIONAL_PROPERTIES
            .iter()
            .filter(|(k, _)| !set.contains(k))
            .map(|(_, n)| *n)
            .collect();
        let add_line = (!quiet.is_empty()).then(|| {
            // Picking a name opens its editor (the row shows once set).
            let mut line = labelled(
                "detail-add-property",
                format!("Add property: {}", quiet.join(" · ")),
            )
            .flex()
            .flex_wrap()
            .items_center()
            .gap(sp(1.))
            .text_color(muted)
            .child("+");
            for (n, name) in quiet.iter().enumerate() {
                if n > 0 {
                    line = line.child("·");
                }
                let open: Option<Box<dyn Fn() -> MenuModel>> = match *name {
                    "Energy" => Some(Box::new(menu(|t, _, on| energy_menu(t, on)))),
                    "Scheduled" => Some(Box::new(dmenu(schedule_menu))),
                    "Estimate" => Some(Box::new(dmenu(estimate_menu))),
                    "Reminder" => {
                        let (tt, cc, on2) = (task.clone(), clock.clone(), on.clone());
                        Some(Box::new(move || reminder_menu(&tt, &[], &cc, &on2)))
                    }
                    _ => None,
                };
                let key = name.to_lowercase().replace(' ', "-");
                // A reminder is your own: anyone who can see the task may set one.
                let allowed = editable || *name == "Reminder";
                line = match open.filter(|_| allowed) {
                    Some(open) => line.child(DropdownMenu::new(
                        format!("add-{key}-menu"),
                        labelled(format!("add-{key}"), format!("Add {name}"))
                            .child(name.to_string()),
                        move |_, _| open(),
                    )),
                    None => line.child(name.to_string()),
                };
            }
            line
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
        findable(div().id("detail-panel"))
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
            .child(match self.desc_editing.as_ref() {
                Some((field, _, _)) => div()
                    .w_full()
                    // A press in the box stays the box's (the pane's own press would blur it).
                    .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                        cx.stop_propagation()
                    })
                    .child(field.clone())
                    .into_any_element(),
                None => {
                    let me = cx.entity().downgrade();
                    let me2 = me.clone();
                    crate::detail_description::description_view(
                        t,
                        &self.snapshot,
                        self.desc_expanded,
                        move |_, cx| {
                            me.update(cx, |d, cx| {
                                d.desc_expanded = !d.desc_expanded;
                                cx.notify();
                            })
                            .ok();
                        },
                        editable.then(|| -> crate::detail_description::OnPress {
                            Box::new(move |w, cx| {
                                me2.update(cx, |d, cx| d.start_description(w, cx)).ok();
                            })
                        }),
                        cx,
                    )
                }
            })
            .child(crate::feed::feed_view(
                t,
                &self.snapshot.user_id,
                self.feed
                    .as_ref()
                    .filter(|(id, _)| *id == t.id)
                    .map(|(_, d)| d),
                self.feed_comments_only,
                &self.feed_opened,
                self.clock.now.time_zone(),
                feed_on,
                cx,
            ))
            .children(composer.map(|f| {
                div()
                    .w_full()
                    .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                        cx.stop_propagation()
                    })
                    .child(f)
            }))
            .children(crate::detail_subtasks::subtasks_section(
                t,
                &self.snapshot,
                &on,
                editable,
                subtask_field,
                cx,
            ))
            .child(relations)
            .into_any_element()
    }
}

impl Render for TaskDetail {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let found = self.task().cloned();
        let body = match (&self.task_id, found) {
            _ if self.selection.len() >= 2 => {
                crate::detail_bulk::bulk_panel(&self.selection, &self.snapshot, &self.clock, cx)
            }
            (None, _) => match &self.project_view {
                Some(v) => v.clone().into_any_element(),
                None => self.empty(),
            },
            (Some(_), Some(t)) => self.panel(&t, window, cx),
            // Not read yet: a Done or Won't do task may still be on its way.
            (Some(_), None) if !self.snapshot.rest_loaded => div().into_any_element(),
            (Some(_), None) => self.private(cx),
        };
        let focus = self.focus.get_or_insert_with(|| cx.focus_handle()).clone();
        let take = focus.clone();
        div()
            .size_full()
            .track_focus(&focus)
            .on_mouse_down(moduo_ui::gpui::MouseButton::Left, move |_, w, cx| {
                take.focus(w, cx)
            })
            .child(body)
    }
}
