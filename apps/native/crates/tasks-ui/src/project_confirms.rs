//! The confirms a project's ⋯ opens in the rail (NT-57; `delete-bucket-dialog.tsx`): Delete
//! project… names the project and says where its tasks go; Archive… asks what happens to its open
//! work ("3 open tasks — Won't do · Move · Keep"). Each reports its answer; the owner writes.
//!
//! The traps this file exists for:
//!   - **Cancel writes nothing**: only an answer button reports.
//!   - **Move sends the open tasks to another live project**, never the one being archived or the
//!     Inbox, and needs one picked before it can run.

use std::rc::Rc;

use moduo_tasks_core::sidebar::ProjectDeleteSummary;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, App, Context, SharedString, Window};
use moduo_ui::primitives::{Button, ButtonVariant};
use moduo_ui::space::sp;
use moduo_ui::theme;

fn tasks_word(n: usize) -> String {
    if n == 1 {
        "1 task".into()
    } else {
        format!("{n} tasks")
    }
}

/// What the delete confirm says (`projectDeleteLines`): where the open work goes, that the
/// finished work goes with the project.
pub fn project_delete_lines(summary: &ProjectDeleteSummary) -> Vec<String> {
    let ProjectDeleteSummary {
        moving,
        to_you,
        finished,
    } = *summary;
    if moving == 0 && finished == 0 {
        return vec!["It has no tasks.".into()];
    }
    let mut lines = Vec::new();
    if moving > 0 {
        let open = if moving == 1 {
            "Its open task goes".to_string()
        } else {
            format!("Its {moving} open tasks go")
        };
        if to_you == moving {
            lines.push(format!("{open} to your Inbox."));
        } else if to_you == 0 {
            let whose = if moving == 1 {
                "its assignee’s"
            } else {
                "their assignees’"
            };
            lines.push(format!("{open} to {whose} Inbox."));
        } else {
            lines.push(format!(
                "{open} to their assignees’ Inboxes ({} to yours).",
                tasks_word(to_you)
            ));
        }
    }
    if finished > 0 {
        lines.push(if finished == 1 {
            "Its finished task goes with it to Recently deleted.".into()
        } else {
            format!("Its {finished} finished tasks go with it to Recently deleted.")
        });
    }
    lines
}

/// The delete confirm's words: its title and what it says, footnote last.
pub fn project_delete_text(name: &str, summary: &ProjectDeleteSummary) -> (String, String) {
    let mut said = project_delete_lines(summary).join(" ");
    said.push(' ');
    if summary.moving > summary.to_you {
        said.push_str("Each assignee gets one quiet notice. ");
    }
    said.push_str("Restore it from Recently deleted within 30 days.");
    (format!("Delete “{name}”?"), said)
}

/// What Archive… was answered with.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ArchiveAnswer {
    /// Each open task is marked Won't do.
    WontDo,
    /// The open tasks (with their subtasks) move to this project.
    Move(String),
    /// They stay open where they are.
    Keep,
    Cancel,
}

pub type OnArchiveAnswer = Rc<dyn Fn(ArchiveAnswer, &mut Window, &mut App)>;

/// The archive confirm (`ArchiveProjectDialog`), for a project with open work.
pub struct ArchiveDialog {
    name: String,
    open_count: usize,
    /// Where Move can send them: the other live projects (id, name).
    others: Vec<(String, String)>,
    moving: bool,
    target: Option<String>,
    on_answer: Option<OnArchiveAnswer>,
}

impl ArchiveDialog {
    pub fn new(name: &str, open_count: usize, others: Vec<(String, String)>) -> Self {
        Self {
            name: name.into(),
            open_count,
            others,
            moving: false,
            target: None,
            on_answer: None,
        }
    }

    pub fn on_answer(&mut self, f: impl Fn(ArchiveAnswer, &mut Window, &mut App) + 'static) {
        self.on_answer = Some(Rc::new(f));
    }

    fn say(&self, answer: ArchiveAnswer, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_answer.clone() {
            window.defer(cx, move |w, cx| f(answer, w, cx));
        }
    }

    fn answer_button(
        &self,
        id: &'static str,
        label: &'static str,
        variant: ButtonVariant,
        answer: ArchiveAnswer,
        cx: &mut Context<Self>,
    ) -> Button {
        let me = cx.entity().downgrade();
        Button::new(id, label)
            .variant(variant)
            .on_click(move |w, cx| {
                let answer = answer.clone();
                me.update(cx, |d, cx| d.say(answer, w, cx)).ok();
            })
    }
}

impl Render for ArchiveDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let count = format!(
            "{} — Won’t do · Move · Keep",
            if self.open_count == 1 {
                "1 open task".to_string()
            } else {
                format!("{} open tasks", self.open_count)
            }
        );
        let title = format!("Archive “{}”?", self.name);
        let mut body = div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .child(
                findable(
                    div()
                        .id("project-archive-title")
                        .aria_label(SharedString::from(title.clone())),
                )
                .text_color(fg)
                .child(title),
            )
            .child(
                findable(
                    div()
                        .id("project-archive-count")
                        .aria_label(SharedString::from(count.clone())),
                )
                .text_color(muted)
                .child(count),
            )
            .child(div().text_color(muted).child(
                "Archived projects leave the sidebar and every list; search still finds their tasks.",
            ));
        if self.moving {
            let mut list = div()
                .flex()
                .flex_col()
                .gap(sp(1.))
                .child(div().text_color(muted).child("Move them to…"));
            for (id, name) in &self.others {
                let me = cx.entity().downgrade();
                let pick = id.clone();
                list = list.child(
                    Button::new(
                        SharedString::from(format!("project-archive-to-{id}")),
                        name.clone(),
                    )
                    .variant(ButtonVariant::Ghost)
                    .pressed(self.target.as_deref() == Some(id.as_str()))
                    .on_click(move |_, cx| {
                        let pick = pick.clone();
                        me.update(cx, |d, cx| {
                            d.target = Some(pick);
                            cx.notify();
                        })
                        .ok();
                    }),
                );
            }
            body = body.child(list);
        }
        let mut footer =
            div()
                .flex()
                .items_center()
                .justify_end()
                .gap(sp(2.))
                .child(self.answer_button(
                    "project-archive-cancel",
                    "Cancel",
                    ButtonVariant::Ghost,
                    ArchiveAnswer::Cancel,
                    cx,
                ));
        if self.moving {
            let me = cx.entity().downgrade();
            let target = self.target.clone();
            footer = footer.child(
                Button::new("project-archive-move-confirm", "Move and archive")
                    .disabled(target.is_none())
                    .on_click(move |w, cx| {
                        if let Some(to) = target.clone() {
                            me.update(cx, |d, cx| d.say(ArchiveAnswer::Move(to), w, cx))
                                .ok();
                        }
                    }),
            );
        } else {
            let me = cx.entity().downgrade();
            footer = footer
                .child(self.answer_button(
                    "project-archive-wont-do",
                    "Won’t do",
                    ButtonVariant::Secondary,
                    ArchiveAnswer::WontDo,
                    cx,
                ))
                .child(
                    Button::new("project-archive-move", "Move…")
                        .variant(ButtonVariant::Secondary)
                        .disabled(self.others.is_empty())
                        .on_click(move |_, cx| {
                            me.update(cx, |d, cx| {
                                d.moving = true;
                                cx.notify();
                            })
                            .ok();
                        }),
                )
                .child(self.answer_button(
                    "project-archive-keep",
                    "Keep",
                    ButtonVariant::Default,
                    ArchiveAnswer::Keep,
                    cx,
                ));
        }
        body.child(footer)
    }
}
