//! Recently deleted (NT-54; `recently-deleted-view.tsx`, TV-U6, REPLAN 78 + 98): every task and
//! project deleted in the last 30 days, newest first, each with Restore and Delete forever.
//!
//! The traps this file exists for:
//!   - **Delete forever asks first** with an alert dialog (it can't be undone), never a toast:
//!     [`TrashState::ask_delete`] opens it, only [`TrashState::confirm_delete`] sends the intent.
//!   - **A project is one row** with the finished tasks deleted with it (`moduo_tasks_core::trash`).
//!   - **Read on demand**: the trash is not in the snapshot. When the place opens, `sync` pushes
//!     [`TasksIntent::ReadTrash`]; the app answers with `Reply::Trash`, and again after each
//!     Restore or Delete forever it ran (the old `Places::reread`).

use moduo_contracts::vocab::LabelColor;
use moduo_tasks_core::trash::{
    delete_forever_words, trash_entries, trash_entry_meta, trash_left_label, TasksTrash, TrashEntry,
};
use moduo_ui::icon::{icon_in, IconName, IconSize};
use moduo_ui::primitives::{
    nav_row_dot, AlertDialog, AvatarHue, Button, ButtonSize, ButtonVariant, EmptyState, Overlays,
};
use moduo_ui::rune::{self, El};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::{theme, Token};

use crate::host::{on, TasksHost};
use crate::intent::{TasksIntent, TrashIntent};
use crate::ui::{Ctx, Out, Surface, TasksUi};

/// The page's title.
pub const TRASH_TITLE: &str = "Recently deleted";
/// The line under the title.
pub const TRASH_SAYS: &str =
    "Deleted tasks and projects stay here for 30 days. After that they’re gone for good, with their files.";
/// The empty state's title and description.
pub const TRASH_EMPTY: (&str, &str) = (
    "Nothing here",
    "Deleted tasks and projects show up here for 30 days.",
);

/// Recently deleted's state (the old `RecentlyDeletedView`).
#[derive(Default)]
pub struct TrashState {
    /// The trash as read (None: not yet).
    pub trash: Option<TasksTrash>,
    /// Its rows, newest first, worked out from the trash, the projects' names and the clock.
    pub entries: Vec<TrashEntry>,
    /// The row whose "Delete forever" waits on the alert's answer.
    pub confirming: Option<TrashEntry>,
    /// The place showed Recently deleted at the last sync (a fresh open reads it again).
    here: bool,
}

impl TrashState {
    /// The trash as read.
    pub fn set_trash(&mut self, trash: TasksTrash, ctx: &Ctx) {
        self.trash = Some(trash);
        self.rebuild(ctx);
    }

    fn rebuild(&mut self, ctx: &Ctx) {
        let snap = &ctx.snapshot;
        let name = |id: &str| {
            snap.buckets
                .iter()
                .find(|b| b.id == id)
                .map(|b| b.name.clone())
        };
        self.entries = trash_entries(self.trash.as_ref(), name, ctx.clock.now.timestamp());
        if let Some(c) = &self.confirming {
            if !self.entries.iter().any(|e| e.id() == c.id()) {
                self.confirming = None;
            }
        }
    }

    pub fn entry(&self, id: &str) -> Option<&TrashEntry> {
        self.entries.iter().find(|e| e.id() == id)
    }

    /// Restore: back where it was (a project with its finished tasks).
    pub fn restore(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if !*ctx.can_edit {
            return;
        }
        let Some(e) = self.entry(id) else {
            return;
        };
        out.push(TasksIntent::Trash(TrashIntent::Restore {
            kind: e.kind(),
            id: e.id().to_string(),
            label: e.label().to_string(),
        }));
    }

    /// "Delete forever": opens the alert; nothing is deleted yet.
    pub fn ask_delete(&mut self, id: &str, ctx: &Ctx) {
        if *ctx.can_edit {
            self.confirming = self.entry(id).cloned();
        }
    }

    /// The alert's Cancel.
    pub fn cancel_delete(&mut self) {
        self.confirming = None;
    }

    /// The alert's "Delete forever": the only way the delete is sent.
    pub fn confirm_delete(&mut self, out: &mut Out) {
        if let Some(e) = self.confirming.take() {
            out.push(TasksIntent::Trash(TrashIntent::DeleteForever {
                kind: e.kind(),
                id: e.id().to_string(),
            }));
        }
    }

    /// The alert's title and description, while it is open.
    pub fn confirm_words(&self) -> Option<(String, String)> {
        self.confirming.as_ref().map(delete_forever_words)
    }
}

impl Surface for TrashState {
    fn stale(&self, ctx: &Ctx) -> bool {
        // Away from Recently deleted, its rows wait (a fresh open reads them again).
        let here = *ctx.place == "trash";
        here || here != self.here || self.confirming.is_some()
    }

    fn sync(&mut self, ctx: &Ctx, out: &mut Out) {
        let here = *ctx.place == "trash";
        if here && !self.here {
            out.push(TasksIntent::ReadTrash);
        }
        if !here {
            self.confirming = None;
        }
        self.here = here;
        self.rebuild(ctx);
    }
}

/// A row's meta line ("Project · 3 tasks", "in Acme").
pub fn entry_meta(entry: &TrashEntry) -> String {
    trash_entry_meta(entry)
}

/// "29 days left" on the row's right.
pub fn left_label(entry: &TrashEntry, ctx: &Ctx) -> String {
    trash_left_label(entry.deleted_at(), ctx.clock.now.timestamp())
}

/// A project row's dot colour.
pub fn hue(color: LabelColor) -> AvatarHue {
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

/// Recently deleted: the head, the rows (`trash-list`) or the empty state, and the confirm alert
/// (into `ov`).
pub fn trash_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let head = rune::col()
        .gap(sp(1.))
        .mb(sp(3.))
        .child(
            text::styled(
                TRASH_TITLE,
                text::font(Family::Display, Token::TextLg, Token::FontWeightMedium),
                Token::Foreground,
            )
            .key("trash-title")
            .label(TRASH_TITLE),
        )
        .child(
            text::styled(
                TRASH_SAYS,
                text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                Token::MutedForeground,
            )
            .wrap(),
        );
    let body = if t.trash.entries.is_empty() {
        EmptyState::new(TRASH_EMPTY.0)
            .key("trash-empty")
            .icon(IconName::Trash2)
            .description(TRASH_EMPTY.1)
            .build()
    } else {
        rune::col()
            .key("trash-list")
            .role("list")
            .label(TRASH_TITLE)
            .w_full()
            .children(t.trash.entries.iter().map(|e| trash_row_view::<S>(t, e)))
    };
    trash_confirm_view::<S>(t, ov);
    rune::col()
        .key("trash")
        .w_full()
        .h_full()
        .min_h(0.0)
        .child(head)
        .child(
            rune::col()
                .key("trash-scroll")
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .scroll(rune::ScrollSpec::default())
                .child(body),
        )
}

/// One row (`trash-<id>`): mark, label, meta, Restore and Delete forever (with edit rights), days
/// left.
pub fn trash_row_view<S: TasksHost>(t: &TasksUi, entry: &TrashEntry) -> El {
    let label = entry.label().to_string();
    let id = entry.id().to_string();
    let mark = match entry {
        TrashEntry::Bucket { color, .. } => nav_row_dot(hue(*color)),
        TrashEntry::Task { .. } => icon_in(IconName::Circle, IconSize::Sm, Token::MutedForeground),
    };
    let muted = |words: String| {
        text::styled(
            words,
            text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
            Token::MutedForeground,
        )
    };
    let mut row = rune::row()
        .key(format!("trash-{id}"))
        .role("listitem")
        .label(label.clone())
        .items_center()
        .gap(sp(2.5))
        .px(sp(2.))
        .py(sp(1.))
        .child(
            rune::row()
                .w(theme::px(Token::Icon))
                .justify_center()
                .child(mark),
        )
        .child(
            rune::row()
                .grow(1.0)
                .min_w(0.0)
                .items_center()
                .gap(sp(2.))
                .child(
                    text::styled(
                        label.clone(),
                        text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                        Token::Foreground,
                    )
                    .truncate()
                    .shrink(),
                )
                .child(muted(entry_meta(entry))),
        );
    if *t.ctx.can_edit {
        let (rid, did) = (id.clone(), id.clone());
        row = row.child(
            rune::row()
                .gap(sp(1.))
                .child(
                    Button::new("Restore")
                        .key(format!("trash-restore-{id}"))
                        .variant(ButtonVariant::Ghost)
                        .size(ButtonSize::Sm)
                        .tooltip(format!("Restore {label}"))
                        .on_press(on::<S>(move |t| t.trash.restore(&rid, &t.ctx, &mut t.out)))
                        .build(),
                )
                .child(
                    Button::new("Delete forever")
                        .key(format!("trash-delete-{id}"))
                        .variant(ButtonVariant::Ghost)
                        .size(ButtonSize::Sm)
                        .tooltip(format!("Delete {label} forever"))
                        .on_press(on::<S>(move |t| t.trash.ask_delete(&did, &t.ctx)))
                        .build(),
                ),
        );
    }
    row.child(muted(left_label(entry, &t.ctx)))
}

/// The alert dialog for "Delete forever" (`trash-confirm`), while a row waits on it.
pub fn trash_confirm_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    let (Some(entry), Some((title, said))) = (t.trash.confirming.clone(), t.trash.confirm_words())
    else {
        return;
    };
    // The alert closes (Cancel's path) before its action runs: the action names the row.
    AlertDialog::<S>::new("trash-confirm")
        .title(title)
        .description(said)
        .action("Delete forever")
        .destructive()
        .on_close(on::<S>(|t| t.trash.cancel_delete()))
        .on_action(on::<S>(move |t| {
            t.trash.confirming = Some(entry.clone());
            t.trash.confirm_delete(&mut t.out);
        }))
        .build(ov);
}
