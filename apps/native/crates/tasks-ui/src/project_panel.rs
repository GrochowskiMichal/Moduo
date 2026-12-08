//! The project panel (NT-35; `project-panel.tsx` :122, `project-overview-parts.tsx`): a project's overview in the
//! right pane when nothing is selected in it. The title, Status (Active, On hold, Done), Start and
//! Target, the description (plain text), Progress ("2 of 5 done"), Sections with their own counts
//! (add, rename, delete), and the ways into "Edit statuses…" and drift triage.
//!
//! The traps this file exists for:
//!   - **It reports, the owner writes** (`ProjectIntent`); it draws the snapshot it is handed.
//!   - **Counts read the project's live tasks**: Won't do counts as neither open nor done.
//!   - **A project's description is plain text** (`model.ts` :255-258), never markdown.

use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::{ProjectState, TaskStatusCategory};
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, Entity, SharedString, Subscription, Window,
};
use moduo_ui::primitives::{
    Button, CollectionHeader, ContextMenu, DetailTitle, DropdownMenu, EmptyState, MenuItem,
    MenuModel, Progress, PropertyRow, TextField, TextFieldEvent,
};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::words::Clock;

/// What the person asked the panel for (the owner runs the commands).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ProjectIntent {
    SetState {
        project_id: String,
        state: ProjectState,
    },
    EditStatuses {
        project_id: String,
    },
    Triage {
        project_id: String,
    },
    AddSection {
        project_id: String,
        name: String,
    },
    RenameSection {
        id: String,
        name: String,
    },
    DeleteSection {
        id: String,
    },
}

pub type OnProjectIntent = Rc<dyn Fn(ProjectIntent, &mut Window, &mut App)>;

type Field = (Entity<TextField>, Subscription);

pub struct ProjectPanel {
    snapshot: Arc<Snapshot>,
    clock: Clock,
    project_id: Option<String>,
    on_intent: Option<OnProjectIntent>,
    adding: Option<Field>,
    renaming: Option<(String, Field)>,
}

/// The progress facts of a project's tasks.
struct Facts {
    done: usize,
    total: usize,
    open: usize,
    in_progress: usize,
    backlog: usize,
}

fn facts<'a>(tasks: impl Iterator<Item = &'a Task>) -> Facts {
    let mut f = Facts {
        done: 0,
        total: 0,
        open: 0,
        in_progress: 0,
        backlog: 0,
    };
    for t in tasks {
        match t.category() {
            TaskStatusCategory::WontDo => continue,
            TaskStatusCategory::Done => f.done += 1,
            TaskStatusCategory::InProgress => {
                f.open += 1;
                f.in_progress += 1
            }
            TaskStatusCategory::Backlog => f.backlog += 1,
            _ => f.open += 1,
        }
        f.total += 1;
    }
    f
}

fn state_word(s: ProjectState) -> &'static str {
    match s.as_str() {
        "on_hold" => "On hold",
        "done" => "Done",
        _ => "Active",
    }
}

impl ProjectPanel {
    pub fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        Self {
            snapshot,
            clock,
            project_id: None,
            on_intent: None,
            adding: None,
            renaming: None,
        }
    }

    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if !Arc::ptr_eq(&snapshot, &self.snapshot) {
            self.snapshot = snapshot;
            cx.notify();
        }
    }

    pub fn set_clock(&mut self, clock: Clock) {
        self.clock = clock;
    }

    pub fn set_project(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if id != self.project_id {
            self.project_id = id;
            self.adding = None;
            self.renaming = None;
            cx.notify();
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(ProjectIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    fn say(&self, intent: ProjectIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    fn project(&self) -> Option<Bucket> {
        let id = self.project_id.as_ref()?;
        self.snapshot
            .buckets
            .iter()
            .chain(self.snapshot.archived_buckets.iter())
            .find(|b| &b.id == id)
            .cloned()
    }

    fn name_field(
        &mut self,
        id: String,
        value: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
        on: impl Fn(&mut Self, String, &mut Window, &mut Context<Self>) + 'static,
    ) -> Field {
        let value = value.to_string();
        let field = cx.new(|cx| {
            let mut f = TextField::single_line(SharedString::from(id), window, cx);
            f.set_value(value, window, cx);
            f
        });
        let sub = cx.subscribe_in(
            &field,
            window,
            move |p, _, e: &TextFieldEvent, w, cx| match e {
                TextFieldEvent::Commit(v) => {
                    let v = v.trim().to_string();
                    on(p, v, w, cx);
                    cx.notify();
                }
                TextFieldEvent::Cancel => {
                    p.adding = None;
                    p.renaming = None;
                    cx.notify();
                }
                TextFieldEvent::Change(_) => {}
            },
        );
        let handle = field.read(cx).focus_handle(cx);
        window.defer(cx, move |w, cx| handle.focus(w, cx));
        (field, sub)
    }

    /// "+ Add section": the new section's name field (the List's end line asks too, NV-10).
    pub fn start_add(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(pid) = self.project_id.clone() else {
            return;
        };
        let f = self.name_field(
            "project-new-section".into(),
            "",
            window,
            cx,
            move |p, name, w, cx| {
                p.adding = None;
                if !name.is_empty() {
                    p.say(
                        ProjectIntent::AddSection {
                            project_id: pid.clone(),
                            name,
                        },
                        w,
                        cx,
                    );
                }
            },
        );
        self.adding = Some(f);
        cx.notify();
    }

    fn start_rename(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        let Some(old) = self
            .snapshot
            .sections
            .iter()
            .find(|s| s.id == id)
            .map(|s| s.name.clone())
        else {
            return;
        };
        let sid = id.clone();
        let shown = old.clone();
        let f = self.name_field(
            format!("project-section-{id}-field"),
            &shown,
            window,
            cx,
            move |p, name, w, cx| {
                p.renaming = None;
                if !name.is_empty() && name != old {
                    p.say(
                        ProjectIntent::RenameSection {
                            id: sid.clone(),
                            name,
                        },
                        w,
                        cx,
                    );
                }
            },
        );
        self.renaming = Some((id, f));
        cx.notify();
    }

    fn sections(&self, project: &Bucket, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let mut list: Vec<_> = self
            .snapshot
            .sections
            .iter()
            .filter(|s| s.project_id == project.id)
            .cloned()
            .collect();
        list.sort_by(|a, b| {
            a.position
                .partial_cmp(&b.position)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        let me = cx.entity().downgrade();
        let mut out = vec![CollectionHeader::new("Sections")
            .count(list.len().to_string())
            .into_any_element()];
        for s in &list {
            if let Some((_, (field, _))) = self.renaming.as_ref().filter(|(id, _)| *id == s.id) {
                out.push(div().px(sp(1.)).child(field.clone()).into_any_element());
                continue;
            }
            let f = facts(self.snapshot.tasks.iter().filter(|t| {
                t.deleted_at.is_none()
                    && t.section_id.clone().flatten().as_deref() == Some(s.id.as_str())
            }));
            let label = format!("{} · {} of {}", s.name, f.done, f.total);
            let row = findable(
                div()
                    .id(SharedString::from(format!("project-section-{}", s.id)))
                    .aria_label(SharedString::from(label)),
            )
            .flex()
            .items_center()
            .gap(sp(2.))
            .px(sp(1.))
            .child(div().flex_1().text_color(fg).child(s.name.clone()))
            .child(
                div()
                    .text_color(muted)
                    .child(format!("{} of {}", f.done, f.total)),
            );
            let (a, b, m1, m2) = (s.id.clone(), s.id.clone(), me.clone(), me.clone());
            let model =
                MenuModel::new(vec![
                    MenuItem::action(format!("project-section-{}-rename", s.id), "Rename")
                        .on_select(move |w, cx| {
                            let id = a.clone();
                            m1.update(cx, |p, cx| p.start_rename(id, w, cx)).ok();
                        }),
                    MenuItem::action(format!("project-section-{}-delete", s.id), "Delete")
                        .on_select(move |w, cx| {
                            let id = b.clone();
                            m2.update(cx, |p, cx| {
                                p.say(ProjectIntent::DeleteSection { id }, w, cx)
                            })
                            .ok();
                        }),
                ]);
            out.push(
                ContextMenu::new(format!("project-section-{}-ctx", s.id), row, move |_, _| {
                    model.clone()
                })
                .into_any_element(),
            );
        }
        match &self.adding {
            Some((field, _)) => out.push(div().px(sp(1.)).child(field.clone()).into_any_element()),
            None => out.push(
                Button::new("project-add-section", "Add section")
                    .on_click(move |w, cx| {
                        me.update(cx, |p, cx| p.start_add(w, cx)).ok();
                    })
                    .into_any_element(),
            ),
        }
        out
    }
}

impl Render for ProjectPanel {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(project) = self.project() else {
            return div()
                .size_full()
                .child(
                    EmptyState::new("No project here")
                        .hint("Open a project, or pick a task in one."),
                )
                .into_any_element();
        };
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let live: Vec<&Task> = self
            .snapshot
            .tasks
            .iter()
            .filter(|t| {
                t.bucket_id == project.id && t.deleted_at.is_none() && t.parent_id.is_none()
            })
            .collect();
        let f = facts(live.iter().copied());
        let now = self.clock.now.timestamp();
        let drift = live
            .iter()
            .filter(|t| moduo_tasks_core::is_drifted(t, now))
            .count();
        let state = project.status.unwrap_or(ProjectState::normalize("active"));
        let me = cx.entity().downgrade();
        let pid = project.id.clone();
        let state_menu = {
            let (me, pid) = (me.clone(), pid.clone());
            DropdownMenu::new(
                "project-state-menu",
                findable(
                    div()
                        .id("project-state")
                        .aria_label(SharedString::from(format!("Status: {}", state_word(state)))),
                )
                .text_color(fg)
                .child(state_word(state)),
                move |_, _| {
                    let items = ["active", "on_hold", "done"]
                        .into_iter()
                        .map(|w| {
                            let s = ProjectState::normalize(w);
                            let (me, pid) = (me.clone(), pid.clone());
                            MenuItem::action(format!("project-state-{w}"), state_word(s)).on_select(
                                move |win, cx| {
                                    let project_id = pid.clone();
                                    me.update(cx, |p, cx| {
                                        p.say(
                                            ProjectIntent::SetState {
                                                project_id,
                                                state: s,
                                            },
                                            win,
                                            cx,
                                        )
                                    })
                                    .ok();
                                },
                            )
                        })
                        .collect();
                    MenuModel::new(items)
                },
            )
        };
        let day =
            |d: Option<Option<String>>, none: &str| d.flatten().unwrap_or_else(|| none.to_string());
        let mut open_line = format!("{} open", f.open);
        if f.in_progress > 0 {
            open_line.push_str(&format!(" · {} in progress", f.in_progress));
        }
        if f.backlog > 0 {
            open_line.push_str(&format!(" · Backlog {}", f.backlog));
        }
        let progress = format!("{} of {} done", f.done, f.total);
        let (m1, m2, p1, p2) = (me.clone(), me.clone(), pid.clone(), pid.clone());
        let sections = self.sections(&project, cx);
        let description = project.description.clone().unwrap_or_default();
        div()
            .size_full()
            .flex()
            .flex_col()
            .gap(sp(4.))
            .p(sp(1.))
            .child(
                findable(
                    div()
                        .id("project-title")
                        .aria_label(SharedString::from(project.name.clone())),
                )
                .child(DetailTitle::new(project.name.clone())),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .child(PropertyRow::new("Status").child(state_menu))
                    .child(
                        PropertyRow::new("Start").child(
                            div()
                                .text_color(muted)
                                .child(day(project.starts_on.clone(), "Set a start")),
                        ),
                    )
                    .child(
                        PropertyRow::new("Target").child(
                            div()
                                .text_color(muted)
                                .child(day(project.target_on.clone(), "Set a target")),
                        ),
                    ),
            )
            .children((!description.is_empty()).then(|| div().text_color(fg).child(description)))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(1.5))
                    .child(CollectionHeader::new("Progress").count(progress.clone()))
                    .child(
                        findable(
                            div()
                                .id("project-progress")
                                .aria_label(SharedString::from(progress)),
                        )
                        .child(Progress::new(
                            f.done as f32,
                            f.total.max(1) as f32,
                            "Done",
                        )),
                    )
                    .child(div().text_color(muted).child(open_line)),
            )
            .child(div().flex().flex_col().children(sections))
            .child(
                div()
                    .flex()
                    .gap(sp(2.))
                    .child(
                        Button::new("project-edit-statuses", "Edit statuses…").on_click(
                            move |w, cx| {
                                let project_id = p1.clone();
                                m1.update(cx, |p, cx| {
                                    p.say(ProjectIntent::EditStatuses { project_id }, w, cx)
                                })
                                .ok();
                            },
                        ),
                    )
                    .children((drift > 0).then(|| {
                        Button::new("project-triage", format!("Triage {drift} drifted…")).on_click(
                            move |w, cx| {
                                let project_id = p2.clone();
                                m2.update(cx, |p, cx| {
                                    p.say(ProjectIntent::Triage { project_id }, w, cx)
                                })
                                .ok();
                            },
                        )
                    })),
            )
            .into_any_element()
    }
}
