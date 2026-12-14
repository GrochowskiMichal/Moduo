//! Drift triage for a project (NT-35; `drift-triage-dialog.tsx`): its drifted tasks (an open task whose
//! scheduled time already passed), each with Reschedule to tomorrow or next week, Archive, or Ignore
//! (clear the stale time), and the same for all at once.
//!
//! The trap: soft and pressure-free copy, factual, never "overdue", never red.

use std::rc::Rc;

use moduo_contracts::model::Task;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, App, Context, SharedString, Window};
use moduo_ui::primitives::Button;
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::words::Clock;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TriageIntent {
    Reschedule {
        ids: Vec<String>,
        days: i64,
    },
    Archive {
        ids: Vec<String>,
    },
    /// Clear the past scheduled time: the task stays, the drift clears.
    Ignore {
        ids: Vec<String>,
    },
    Close,
}

pub type OnTriageIntent = Rc<dyn Fn(TriageIntent, &mut Window, &mut App)>;

pub struct DriftTriage {
    project_name: String,
    tasks: Vec<Task>,
    can_edit: bool,
    clock: Clock,
    on_intent: Option<OnTriageIntent>,
}

impl DriftTriage {
    pub fn new(project_name: String, tasks: Vec<Task>, can_edit: bool, clock: Clock) -> Self {
        Self {
            project_name,
            tasks,
            can_edit,
            clock,
            on_intent: None,
        }
    }

    pub fn set_tasks(&mut self, tasks: Vec<Task>, cx: &mut Context<Self>) {
        self.tasks = tasks;
        cx.notify();
    }

    pub fn on_intent(&mut self, f: impl Fn(TriageIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    fn button(
        &self,
        id: String,
        label: &str,
        intent: TriageIntent,
        cx: &mut Context<Self>,
    ) -> Button {
        let me = cx.entity().downgrade();
        Button::new(SharedString::from(id), label.to_string()).on_click(move |w, cx| {
            let intent = intent.clone();
            me.update(cx, |t, cx| {
                if let Some(f) = t.on_intent.clone() {
                    w.defer(cx, move |w, cx| f(intent, w, cx));
                }
            })
            .ok();
        })
    }
}

impl Render for DriftTriage {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let title = format!("{} · {} drifted", self.project_name, self.tasks.len());
        let all: Vec<String> = self.tasks.iter().map(|t| t.id.clone()).collect();
        let mut body = div().flex().flex_col().gap(sp(2.));
        if self.tasks.is_empty() {
            body = body.child(div().text_color(muted).child("Nothing drifting here."));
        } else if self.can_edit {
            body = body.child(
                div()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .gap(sp(2.))
                    .child(div().text_color(muted).child("Apply to all"))
                    .child(self.button(
                        "triage-all-tomorrow".into(),
                        "To tomorrow",
                        TriageIntent::Reschedule {
                            ids: all.clone(),
                            days: 1,
                        },
                        cx,
                    ))
                    .child(self.button(
                        "triage-all-week".into(),
                        "To next week",
                        TriageIntent::Reschedule {
                            ids: all.clone(),
                            days: 7,
                        },
                        cx,
                    ))
                    .child(self.button(
                        "triage-all-archive".into(),
                        "Archive",
                        TriageIntent::Archive { ids: all.clone() },
                        cx,
                    ))
                    .child(self.button(
                        "triage-all-ignore".into(),
                        "Ignore",
                        TriageIntent::Ignore { ids: all.clone() },
                        cx,
                    )),
            );
        }
        let tasks = self.tasks.clone();
        for t in &tasks {
            let when = t
                .scheduled_at
                .as_deref()
                .map(|iso| crate::words::format_short_date(iso, &self.clock))
                .unwrap_or_default();
            let title = if t.title.is_empty() {
                "Untitled".to_string()
            } else {
                t.title.clone()
            };
            let mut row = findable(
                div()
                    .id(SharedString::from(format!("triage-{}", t.id)))
                    .aria_label(SharedString::from(title.clone())),
            )
            .flex()
            .items_center()
            .gap(sp(2.))
            .child(
                div()
                    .flex_1()
                    .flex()
                    .flex_col()
                    .child(div().text_color(fg).child(title))
                    .child(div().text_color(muted).child(when)),
            );
            if self.can_edit {
                let one = vec![t.id.clone()];
                row = row
                    .child(self.button(
                        format!("triage-{}-tomorrow", t.id),
                        "Reschedule to tomorrow",
                        TriageIntent::Reschedule {
                            ids: one.clone(),
                            days: 1,
                        },
                        cx,
                    ))
                    .child(self.button(
                        format!("triage-{}-week", t.id),
                        "Reschedule to next week",
                        TriageIntent::Reschedule {
                            ids: one.clone(),
                            days: 7,
                        },
                        cx,
                    ))
                    .child(self.button(
                        format!("triage-{}-archive", t.id),
                        "Archive",
                        TriageIntent::Archive { ids: one.clone() },
                        cx,
                    ))
                    .child(self.button(
                        format!("triage-{}-ignore", t.id),
                        "Ignore (clear time)",
                        TriageIntent::Ignore { ids: one },
                        cx,
                    ));
            }
            body = body.child(row);
        }
        div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(4.))
            .child(findable(div().id("triage-title").aria_label(SharedString::from(title.clone()))).text_color(fg).child(title))
            .child(div().text_color(muted).child(
                "Scheduled times that already passed. Triage at your own pace — nothing here is overdue. Ignore keeps the task and just drops the stale time.",
            ))
            .child(body)
            .child(self.button("triage-done".into(), "Done", TriageIntent::Close, cx))
    }
}
