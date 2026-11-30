//! Recently deleted (`recently-deleted-view.tsx`, TV-U6, REPLAN 78 + 98): every task and project
//! deleted in the last 30 days, newest first, each with Restore and Delete forever.
//!
//! The traps this file exists for:
//!   - **Delete forever asks first** with an alert dialog (it can't be undone), never a toast.
//!   - **A project is one row** with the finished tasks deleted with it (`moduo_tasks_core::trash`).

use std::rc::Rc;

use jiff::Timestamp;
use moduo_contracts::vocab::LabelColor;
use moduo_tasks_core::trash::{
    delete_forever_words, trash_entries, trash_entry_meta, trash_left_label, TasksTrash,
    TrashEntry, TrashKind,
};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, SharedString, Window};
use moduo_ui::icon::{Icon, IconName};
use moduo_ui::primitives::{
    open_alert, AlertDialog, AvatarHue, Button, ButtonSize, ButtonVariant, EmptyState, NavRowDot,
};
use moduo_ui::space::sp;
use moduo_ui::theme;

/// What the view asks its owner for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TrashIntent {
    Restore {
        kind: TrashKind,
        id: String,
        label: String,
    },
    /// Asked and answered: delete it forever.
    DeleteForever { kind: TrashKind, id: String },
}

pub type OnTrashIntent = Rc<dyn Fn(TrashIntent, &mut Window, &mut App)>;

pub struct RecentlyDeletedView {
    entries: Vec<TrashEntry>,
    now: Timestamp,
    can_edit: bool,
    on_intent: Option<OnTrashIntent>,
}

fn hue(color: LabelColor) -> AvatarHue {
    match color {
        LabelColor::Blue => AvatarHue::Blue,
        LabelColor::Green => AvatarHue::Green,
        LabelColor::Amber | LabelColor::Red => AvatarHue::Amber,
        LabelColor::Violet => AvatarHue::Violet,
        LabelColor::Teal => AvatarHue::Teal,
        LabelColor::Pink => AvatarHue::Pink,
        LabelColor::Gray => AvatarHue::Gray,
    }
}

impl RecentlyDeletedView {
    pub fn new(can_edit: bool) -> Self {
        Self {
            entries: Vec::new(),
            now: moduo_ui::clock::now().timestamp(),
            can_edit,
            on_intent: None,
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(TrashIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    /// The trash as read (None: not yet), `bucket_name` naming a live project.
    pub fn set_trash(
        &mut self,
        trash: Option<&TasksTrash>,
        bucket_name: impl Fn(&str) -> Option<String>,
        now: Timestamp,
        cx: &mut Context<Self>,
    ) {
        self.now = now;
        self.entries = trash_entries(trash, bucket_name, now);
        cx.notify();
    }

    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        self.can_edit = can_edit;
        cx.notify();
    }

    pub fn entries(&self) -> &[TrashEntry] {
        &self.entries
    }

    fn say(&self, intent: TrashIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    fn confirm(&self, entry: &TrashEntry, window: &mut Window, cx: &mut Context<Self>) {
        let (title, description) = delete_forever_words(entry);
        let intent = TrashIntent::DeleteForever {
            kind: entry.kind(),
            id: entry.id().to_string(),
        };
        let me = cx.entity().downgrade();
        open_alert(
            window,
            cx,
            AlertDialog::new("trash-confirm")
                .title(title)
                .description(description)
                .action("Delete forever")
                .destructive()
                .on_action(move |w, cx| {
                    let intent = intent.clone();
                    me.update(cx, |v, cx| v.say(intent, w, cx)).ok();
                }),
        );
    }

    fn row(&self, entry: &TrashEntry, cx: &mut Context<Self>) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let label = entry.label().to_string();
        let id = entry.id().to_string();
        let mark = match entry {
            TrashEntry::Bucket { color, .. } => NavRowDot::new(hue(*color)).into_any_element(),
            TrashEntry::Task { .. } => Icon::new(IconName::Circle).into_any_element(),
        };
        let mut row = findable(
            div()
                .id(SharedString::from(format!("trash-{id}")))
                .aria_label(SharedString::from(label.clone())),
        )
        .flex()
        .items_center()
        .gap(sp(2.5))
        .px(sp(2.))
        .py(sp(1.))
        .child(div().flex_none().text_color(muted).child(mark))
        .child(
            div()
                .flex()
                .flex_1()
                .min_w_0()
                .items_baseline()
                .gap(sp(2.))
                .child(div().text_color(fg).truncate().child(label.clone()))
                .child(div().text_color(muted).child(trash_entry_meta(entry))),
        );
        if self.can_edit {
            let me = cx.entity().downgrade();
            let (kind, rid, rl) = (entry.kind(), id.clone(), label.clone());
            let restore = Button::new(SharedString::from(format!("trash-restore-{id}")), "Restore")
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .tooltip(format!("Restore {label}"))
                .on_click(move |w, cx| {
                    let intent = TrashIntent::Restore {
                        kind,
                        id: rid.clone(),
                        label: rl.clone(),
                    };
                    me.update(cx, |v, cx| v.say(intent, w, cx)).ok();
                });
            let me = cx.entity().downgrade();
            let held = entry.clone();
            let forever = Button::new(
                SharedString::from(format!("trash-delete-{id}")),
                "Delete forever",
            )
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .tooltip(format!("Delete {label} forever"))
            .on_click(move |w, cx| {
                me.update(cx, |v, cx| v.confirm(&held, w, cx)).ok();
            });
            row = row.child(
                div()
                    .flex()
                    .flex_none()
                    .gap(sp(1.))
                    .child(restore)
                    .child(forever),
            );
        }
        row.child(
            div()
                .flex_none()
                .text_color(muted)
                .child(trash_left_label(entry.deleted_at(), self.now)),
        )
        .into_any_element()
    }
}

impl Render for RecentlyDeletedView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let head = div()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .mb(sp(3.))
            .child(div().text_color(fg).child("Recently deleted"))
            .child(div().text_color(muted).child(
                "Deleted tasks and projects stay here for 30 days. After that they’re gone for good, with their files.",
            ));
        let body = if self.entries.is_empty() {
            EmptyState::new("Nothing here")
                .icon(IconName::Trash2)
                .description("Deleted tasks and projects show up here for 30 days.")
                .into_any_element()
        } else {
            let rows: Vec<AnyElement> = self
                .entries
                .clone()
                .iter()
                .map(|e| self.row(e, cx))
                .collect();
            findable(div().id("trash-list").aria_label("Recently deleted"))
                .flex()
                .flex_col()
                .children(rows)
                .into_any_element()
        };
        div().flex().flex_col().size_full().child(head).child(body)
    }
}
