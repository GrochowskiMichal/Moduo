//! A project's statuses (NT-35; `statuses-dialog.tsx`): grouped by the five fixed categories, each
//! renamed in place, added, hidden, moved up or down inside its category and deleted. A deleted
//! status's tasks go to the category's first other status (the server's replacement); a category
//! always keeps one status.
//!
//! The traps this file exists for:
//!   - **Five fixed categories; names inside them are per project.** The category decides how
//!     Moduo treats a status, so it isn't editable here.
//!   - **Up and down move inside a category** (`after` the status to follow, None for first).

use std::collections::HashMap;
use std::rc::Rc;

use moduo_contracts::model::ProjectStatus;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::statuses::category_label;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, Entity, SharedString, Subscription, Window,
};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{Button, IconButton, TextField, TextFieldEvent};
use moduo_ui::space::sp;
use moduo_ui::theme;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StatusIntent {
    Create {
        category: TaskStatusCategory,
        name: String,
    },
    Rename {
        id: String,
        name: String,
    },
    SetHidden {
        id: String,
        hidden: bool,
    },
    /// After this status (None: first in its category).
    Move {
        id: String,
        after: Option<String>,
    },
    Delete {
        id: String,
    },
    Close,
}

pub type OnStatusIntent = Rc<dyn Fn(StatusIntent, &mut Window, &mut App)>;

const CATEGORIES: [TaskStatusCategory; 5] = [
    TaskStatusCategory::Backlog,
    TaskStatusCategory::Todo,
    TaskStatusCategory::InProgress,
    TaskStatusCategory::Done,
    TaskStatusCategory::WontDo,
];

pub struct StatusesDialog {
    project_name: Option<String>,
    statuses: Vec<ProjectStatus>,
    can_edit: bool,
    on_intent: Option<OnStatusIntent>,
    names: HashMap<String, (Entity<TextField>, Subscription)>,
    adding: Option<(TaskStatusCategory, Entity<TextField>, Subscription)>,
}

impl StatusesDialog {
    pub fn new(project_name: Option<String>, statuses: Vec<ProjectStatus>, can_edit: bool) -> Self {
        Self {
            project_name,
            statuses,
            can_edit,
            on_intent: None,
            names: HashMap::new(),
            adding: None,
        }
    }

    pub fn set_statuses(&mut self, statuses: Vec<ProjectStatus>, cx: &mut Context<Self>) {
        if statuses != self.statuses {
            self.statuses = statuses;
            self.names.clear();
            cx.notify();
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(StatusIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    fn say(&self, intent: StatusIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    fn of(&self, category: TaskStatusCategory) -> Vec<ProjectStatus> {
        let mut list: Vec<_> = self
            .statuses
            .iter()
            .filter(|s| s.category == category)
            .cloned()
            .collect();
        list.sort_by(|a, b| {
            a.position
                .partial_cmp(&b.position)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.id.cmp(&b.id))
        });
        list
    }

    fn ensure_name(
        &mut self,
        s: &ProjectStatus,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Entity<TextField> {
        if let Some((f, _)) = self.names.get(&s.id) {
            return f.clone();
        }
        let (id, old) = (s.id.clone(), s.name.clone());
        let value = old.clone();
        let field = cx.new(|cx| {
            let mut f =
                TextField::single_line(SharedString::from(format!("status-{id}-name")), window, cx);
            f.set_value(value, window, cx);
            f
        });
        let sid = id.clone();
        let sub = cx.subscribe_in(&field, window, move |d, _, e: &TextFieldEvent, w, cx| {
            if let TextFieldEvent::Commit(v) = e {
                let v = v.trim().to_string();
                if !v.is_empty() && v != old {
                    d.say(
                        StatusIntent::Rename {
                            id: sid.clone(),
                            name: v,
                        },
                        w,
                        cx,
                    );
                }
            }
        });
        self.names.insert(id, (field.clone(), sub));
        field
    }

    fn start_add(
        &mut self,
        category: TaskStatusCategory,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let field = cx.new(|cx| {
            TextField::single_line(
                SharedString::from(format!("statuses-new-{}", category.as_str())),
                window,
                cx,
            )
            .placeholder(format!(
                "New {} status",
                category_label(category).to_lowercase()
            ))
        });
        let sub = cx.subscribe_in(
            &field,
            window,
            move |d, _, e: &TextFieldEvent, w, cx| match e {
                TextFieldEvent::Commit(v) => {
                    let name = v.trim().to_string();
                    d.adding = None;
                    if !name.is_empty() {
                        d.say(StatusIntent::Create { category, name }, w, cx);
                    }
                    cx.notify();
                }
                TextFieldEvent::Cancel => {
                    d.adding = None;
                    cx.notify();
                }
                TextFieldEvent::Change(_) => {}
            },
        );
        let handle = field.read(cx).focus_handle(cx);
        window.defer(cx, move |w, cx| handle.focus(w, cx));
        self.adding = Some((category, field, sub));
        cx.notify();
    }

    fn row(
        &mut self,
        s: &ProjectStatus,
        i: usize,
        list: &[ProjectStatus],
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let name = self.ensure_name(s, window, cx);
        let me = cx.entity().downgrade();
        let mut row = div()
            .flex()
            .items_center()
            .gap(sp(2.))
            .child(div().flex_1().child(name));
        if s.hidden {
            row = row.child(div().text_color(muted).child("Hidden"));
        }
        if !self.can_edit {
            return row.into_any_element();
        }
        let only_one = list.len() == 1;
        let (id, hidden) = (s.id.clone(), s.hidden);
        let up_after = if i == 0 {
            None
        } else {
            Some(i.checked_sub(2).map(|j| list[j].id.clone()))
        };
        let down_after = list.get(i + 1).map(|n| Some(n.id.clone()));
        let act = |suffix: &str, icon: IconName, label: String, intent: Option<StatusIntent>| {
            let me = me.clone();
            let disabled = intent.is_none();
            let mut b = IconButton::new(
                SharedString::from(format!("status-{}-{suffix}", s.id)),
                icon,
                label,
            )
            .disabled(disabled);
            if let Some(intent) = intent {
                b = b.on_click(move |w, cx| {
                    let intent = intent.clone();
                    me.update(cx, |d, cx| d.say(intent, w, cx)).ok();
                });
            }
            b
        };
        row = row
            .child(act(
                "hide",
                IconName::EyeOff,
                if hidden {
                    format!("Show {}", s.name)
                } else {
                    format!("Hide {}", s.name)
                },
                Some(StatusIntent::SetHidden {
                    id: id.clone(),
                    hidden: !hidden,
                }),
            ))
            .child(act(
                "up",
                IconName::ArrowUp,
                format!("Move {} up", s.name),
                up_after.map(|after| StatusIntent::Move {
                    id: id.clone(),
                    after,
                }),
            ))
            .child(act(
                "down",
                IconName::ArrowDown,
                format!("Move {} down", s.name),
                down_after.map(|after| StatusIntent::Move {
                    id: id.clone(),
                    after,
                }),
            ))
            .child(act(
                "delete",
                IconName::Trash2,
                if only_one {
                    "A category always keeps one status".into()
                } else {
                    format!("Delete {}", s.name)
                },
                (!only_one).then(|| StatusIntent::Delete { id: id.clone() }),
            ));
        row.into_any_element()
    }
}

impl Render for StatusesDialog {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let title = match &self.project_name {
            Some(n) => format!("Statuses · {n}"),
            None => "Default statuses".to_string(),
        };
        let hint = if self.project_name.is_some() {
            "Each status belongs to one of five categories, and the category decides how Moduo treats it."
        } else {
            "New projects start with these, and the Inbox uses them."
        };
        let mut body = div().flex().flex_col().gap(sp(4.));
        for category in CATEGORIES {
            let list = self.of(category);
            let mut section = div()
                .flex()
                .flex_col()
                .gap(sp(1.))
                .child(div().text_color(fg).child(category_label(category)));
            for (i, s) in list.iter().enumerate() {
                section = section.child(self.row(s, i, &list, window, cx));
            }
            if self.can_edit {
                match &self.adding {
                    Some((c, field, _)) if *c == category => section = section.child(field.clone()),
                    _ => {
                        let me = cx.entity().downgrade();
                        section = section.child(
                            Button::new(
                                SharedString::from(format!("statuses-add-{}", category.as_str())),
                                "Add status",
                            )
                            .on_click(move |w, cx| {
                                me.update(cx, |d, cx| d.start_add(category, w, cx)).ok();
                            }),
                        );
                    }
                }
            }
            body = body.child(section);
        }
        let me = cx.entity().downgrade();
        div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(4.))
            .child(
                findable(
                    div()
                        .id("statuses-title")
                        .aria_label(SharedString::from(title.clone())),
                )
                .text_color(fg)
                .child(title),
            )
            .child(div().text_color(muted).child(hint))
            .child(body)
            .child(Button::new("statuses-done", "Done").on_click(move |w, cx| {
                me.update(cx, |d, cx| d.say(StatusIntent::Close, w, cx))
                    .ok();
            }))
    }
}
