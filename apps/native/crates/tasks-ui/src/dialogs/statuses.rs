//! A project's statuses (NT-35; `statuses-dialog.tsx`; old `statuses_dialog.rs` and the app's
//! `tasks_project.rs` `open_statuses`): grouped by the five fixed categories, each renamed in
//! place, added, hidden, moved up or down inside its category and deleted. A deleted status's
//! tasks go to the category's first other status (the server's replacement); a category always
//! keeps one status.
//!
//! The traps:
//!   - **Five fixed categories; names inside them are per project.** The category isn't editable.
//!   - **Up and down move inside a category** (`after` the status to follow, None for first).

use std::collections::HashMap;

use moduo_contracts::model::ProjectStatus;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::statuses::category_label;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::primitives::{ButtonVariant, IconButton, IconButtonSize, Overlays};
use moduo_ui::rune::{self, El, TextEdit};
use moduo_ui::space::sp;
use moduo_ui::IconName;

use super::draw;
use crate::host::{on, TasksHost};
use crate::intent::{StatusIntent, TasksIntent};
use crate::ui::{Ctx, Out, Surface, TasksUi};

/// The categories, in the dialog's order.
pub const CATEGORIES: [TaskStatusCategory; 5] = [
    TaskStatusCategory::Backlog,
    TaskStatusCategory::Todo,
    TaskStatusCategory::InProgress,
    TaskStatusCategory::Done,
    TaskStatusCategory::WontDo,
];

/// A project's own statuses, else the workspace's defaults.
pub fn statuses_of(snap: &Snapshot, project_id: &str) -> Vec<ProjectStatus> {
    let own: Vec<_> = snap
        .statuses
        .iter()
        .filter(|s| s.project_id.as_deref() == Some(project_id))
        .cloned()
        .collect();
    if own.is_empty() {
        snap.statuses
            .iter()
            .filter(|s| s.project_id.is_none())
            .cloned()
            .collect()
    } else {
        own
    }
}

/// The statuses dialog's state.
#[derive(Clone, Debug, Default)]
pub struct StatusesState {
    /// The project whose statuses show; None: closed.
    pub project_id: Option<String>,
    /// The project's name (None: "Default statuses").
    pub project_name: Option<String>,
    pub statuses: Vec<ProjectStatus>,
    /// Each status's name field, keyed by status id (`status-<id>-name`).
    pub names: HashMap<String, TextEdit>,
    /// The "Add status" field of one category (`statuses-new-<category>`).
    pub adding: Option<(TaskStatusCategory, TextEdit)>,
    /// Where a keystroke lands that arrives after the add field closed (it is thrown away).
    pub closed_draft: TextEdit,
}

impl StatusesState {
    pub fn is_open(&self) -> bool {
        self.project_id.is_some()
    }

    /// "Edit statuses…" on a project.
    pub fn open(&mut self, project_id: &str, ctx: &Ctx) {
        *self = Self {
            project_id: Some(project_id.into()),
            ..Self::default()
        };
        self.refresh(ctx);
    }

    /// Done or Esc.
    pub fn close(&mut self) {
        *self = Self::default();
    }

    fn refresh(&mut self, ctx: &Ctx) {
        let Some(id) = self.project_id.clone() else {
            return;
        };
        self.project_name = ctx
            .snapshot
            .buckets
            .iter()
            .find(|b| b.id == id)
            .map(|b| b.name.clone());
        let set = statuses_of(&ctx.snapshot, &id);
        if set != self.statuses {
            self.names = set
                .iter()
                .map(|s| (s.id.clone(), TextEdit::new(s.name.clone())))
                .collect();
            self.statuses = set;
        }
    }

    /// The title: "Statuses · Acme", or "Default statuses".
    pub fn title(&self) -> String {
        match &self.project_name {
            Some(n) => format!("Statuses · {n}"),
            None => "Default statuses".to_string(),
        }
    }

    pub fn hint(&self) -> &'static str {
        if self.project_name.is_some() {
            "Each status belongs to one of five categories, and the category decides how Moduo treats it."
        } else {
            "New projects start with these, and the Inbox uses them."
        }
    }

    /// One category's statuses, in order.
    pub fn of(&self, category: TaskStatusCategory) -> Vec<&ProjectStatus> {
        let mut list: Vec<_> = self
            .statuses
            .iter()
            .filter(|s| s.category == category)
            .collect();
        list.sort_by(|a, b| {
            a.position
                .partial_cmp(&b.position)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.id.cmp(&b.id))
        });
        list
    }

    fn place_of(&self, id: &str) -> Option<(Vec<&ProjectStatus>, usize)> {
        let s = self.statuses.iter().find(|s| s.id == id)?;
        let list = self.of(s.category);
        let i = list.iter().position(|x| x.id == id)?;
        Some((list, i))
    }

    /// Up: the status to follow (Some(None): first), None when it is first already.
    pub fn up_after(&self, id: &str) -> Option<Option<String>> {
        let (list, i) = self.place_of(id)?;
        (i > 0).then(|| i.checked_sub(2).map(|j| list[j].id.clone()))
    }

    /// Down: the status to follow, None when it is last already.
    pub fn down_after(&self, id: &str) -> Option<String> {
        let (list, i) = self.place_of(id)?;
        list.get(i + 1).map(|n| n.id.clone())
    }

    /// Whether it can be deleted (a category always keeps one status).
    pub fn can_delete(&self, id: &str) -> bool {
        self.place_of(id).is_some_and(|(list, _)| list.len() > 1)
    }

    /// The hide button's label.
    pub fn hide_label(s: &ProjectStatus) -> String {
        if s.hidden {
            format!("Show {}", s.name)
        } else {
            format!("Hide {}", s.name)
        }
    }

    /// The delete button's label.
    pub fn delete_label(&self, s: &ProjectStatus) -> String {
        if self.can_delete(&s.id) {
            format!("Delete {}", s.name)
        } else {
            "A category always keeps one status".into()
        }
    }

    /// The add field's placeholder.
    pub fn add_placeholder(category: TaskStatusCategory) -> String {
        format!("New {} status", category_label(category).to_lowercase())
    }

    fn say(&self, intent: StatusIntent, ctx: &Ctx, out: &mut Out) {
        if *ctx.can_edit && self.is_open() {
            out.push(TasksIntent::Status {
                project_id: self.project_id.clone(),
                intent,
            });
        }
    }

    /// "Add status" in a category: its name field, focused.
    pub fn start_add(&mut self, category: TaskStatusCategory, ctx: &Ctx, out: &mut Out) {
        if !*ctx.can_edit {
            return;
        }
        self.adding = Some((category, TextEdit::new("")));
        out.focus(format!("statuses-new-{}", category.as_str()));
    }

    /// Enter in the add field.
    pub fn commit_add(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some((category, edit)) = self.adding.take() else {
            return;
        };
        let name = edit.text.trim().to_string();
        if !name.is_empty() {
            self.say(StatusIntent::Create { category, name }, ctx, out);
        }
    }

    pub fn cancel_add(&mut self) {
        self.adding = None;
    }

    /// Enter in a status's name field: a changed, non-empty name is sent.
    pub fn commit_rename(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        let Some(old) = self
            .statuses
            .iter()
            .find(|s| s.id == id)
            .map(|s| s.name.clone())
        else {
            return;
        };
        let Some(edit) = self.names.get(id) else {
            return;
        };
        let name = edit.text.trim().to_string();
        if !name.is_empty() && name != old {
            self.say(
                StatusIntent::Rename {
                    id: id.into(),
                    name,
                },
                ctx,
                out,
            );
        }
    }

    pub fn toggle_hidden(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if let Some(s) = self.statuses.iter().find(|s| s.id == id) {
            let intent = StatusIntent::SetHidden {
                id: id.into(),
                hidden: !s.hidden,
            };
            self.say(intent, ctx, out);
        }
    }

    pub fn move_up(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if let Some(after) = self.up_after(id) {
            self.say(
                StatusIntent::Move {
                    id: id.into(),
                    after,
                },
                ctx,
                out,
            );
        }
    }

    pub fn move_down(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if let Some(after) = self.down_after(id) {
            let intent = StatusIntent::Move {
                id: id.into(),
                after: Some(after),
            };
            self.say(intent, ctx, out);
        }
    }

    /// Delete: its tasks go to the category's first other status; never a category's last.
    pub fn delete(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if self.can_delete(id) {
            self.say(StatusIntent::Delete { id: id.into() }, ctx, out);
        }
    }
}

impl Surface for StatusesState {
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        if !*ctx.can_edit {
            self.adding = None;
        }
        self.refresh(ctx);
    }
}

/// One status's row: its name field, "Hidden", and hide · up · down · delete with edit rights.
fn status_row<S: TasksHost>(t: &TasksUi, s: &ProjectStatus) -> El {
    let st = &t.dialogs.statuses;
    let id = s.id.clone();
    let name: El = match st.names.get(&id).filter(|_| *t.ctx.can_edit) {
        Some(edit) => {
            let (lens_id, submit_id, cancel_id) = (id.clone(), id.clone(), id.clone());
            draw::name_field::<S>(
                &format!("status-{id}-name"),
                edit,
                "",
                move |t| t.dialogs.statuses.names.entry(lens_id.clone()).or_default(),
                move |t| {
                    t.dialogs
                        .statuses
                        .commit_rename(&submit_id, &t.ctx, &mut t.out)
                },
                move |t| {
                    let st = &mut t.dialogs.statuses;
                    let was = st
                        .statuses
                        .iter()
                        .find(|s| s.id == cancel_id)
                        .map(|s| s.name.clone());
                    if let Some(was) = was {
                        st.names.insert(cancel_id.clone(), TextEdit::new(was));
                    }
                },
            )
        }
        None => draw::line(s.name.clone(), false).key(format!("status-{id}-name")),
    };
    let mut row = rune::row()
        .key(format!("status-{id}"))
        .items_center()
        .gap(sp(2.))
        .child(rune::row().grow(1.0).min_w(0.0).child(name));
    if s.hidden {
        row = row.child(draw::line("Hidden", true));
    }
    if !*t.ctx.can_edit {
        return row;
    }
    let act =
        |suffix: &str, icon: IconName, label: String, live: bool, f: fn(&mut TasksUi, &str)| {
            let id = id.clone();
            IconButton::new(icon, label)
                .key(format!("status-{id}-{suffix}"))
                .size(IconButtonSize::Sm)
                .disabled(!live)
                .on_press(on::<S>(move |t| f(t, &id)))
                .build()
        };
    row.child(act(
        "hide",
        IconName::EyeOff,
        StatusesState::hide_label(s),
        true,
        |t, id| t.dialogs.statuses.toggle_hidden(id, &t.ctx, &mut t.out),
    ))
    .child(act(
        "up",
        IconName::ArrowUp,
        format!("Move {} up", s.name),
        st.up_after(&id).is_some(),
        |t, id| t.dialogs.statuses.move_up(id, &t.ctx, &mut t.out),
    ))
    .child(act(
        "down",
        IconName::ArrowDown,
        format!("Move {} down", s.name),
        st.down_after(&id).is_some(),
        |t, id| t.dialogs.statuses.move_down(id, &t.ctx, &mut t.out),
    ))
    .child(act(
        "delete",
        IconName::Trash2,
        st.delete_label(s),
        st.can_delete(&id),
        |t, id| t.dialogs.statuses.delete(id, &t.ctx, &mut t.out),
    ))
}

/// The statuses dialog (`statuses-dialog`): the title and hint, the five categories with their
/// statuses and "Add status" (or its name field), and Done.
pub fn statuses_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    let st = &t.dialogs.statuses;
    if !st.is_open() {
        return;
    }
    let mut body = rune::col().gap(sp(4.));
    for category in CATEGORIES {
        let mut section = rune::col()
            .key(format!("statuses-cat-{}", category.as_str()))
            .gap(sp(1.))
            .child(draw::line(category_label(category), false));
        for s in st.of(category) {
            section = section.child(status_row::<S>(t, s));
        }
        if *t.ctx.can_edit {
            section = section.child(match &st.adding {
                Some((c, edit)) if *c == category => draw::name_field::<S>(
                    &format!("statuses-new-{}", category.as_str()),
                    edit,
                    &StatusesState::add_placeholder(category),
                    |t| {
                        let st = &mut t.dialogs.statuses;
                        match &mut st.adding {
                            Some((_, edit)) => edit,
                            None => &mut st.closed_draft,
                        }
                    },
                    |t| t.dialogs.statuses.commit_add(&t.ctx, &mut t.out),
                    |t| t.dialogs.statuses.cancel_add(),
                ),
                _ => rune::row().child(
                    draw::button::<S>(
                        format!("statuses-add-{}", category.as_str()),
                        "Add status",
                        ButtonVariant::Ghost,
                        move |t| t.dialogs.statuses.start_add(category, &t.ctx, &mut t.out),
                    )
                    .leading(IconName::Plus)
                    .build(),
                ),
            });
        }
        body = body.child(section);
    }
    let title = st.title();
    let content = rune::col()
        .gap(sp(3.))
        .child(draw::title("statuses-title", &title))
        .child(draw::line(st.hint(), true))
        .child(body)
        .child(
            rune::row().child(
                draw::button::<S>("statuses-done", "Done", ButtonVariant::Default, |t| {
                    t.dialogs.statuses.close()
                })
                .build(),
            ),
        );
    draw::dialog::<S>(
        "statuses-dialog",
        &title,
        content,
        |t| t.dialogs.statuses.close(),
        true,
        ov,
    );
}
