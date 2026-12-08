//! The row's menu (`task-context-menu.tsx` :112-220, `w-48`; old `row_menu.rs`): one menu over all
//! the List's rows (NT-58). A right press on a row records it (`open_row_menu`); the menu acts on
//! that row, never the cursor's. Without edit rights the write items are disabled.

use std::marker::PhantomData;

use moduo_tokens::Token;
use moduo_ui::primitives::{ContextMenu, MenuModel, MenuState, Overlays};
use moduo_ui::rune::{self, El, PointerPress, TextEdit};
use moduo_ui::{sp, theme};

use super::draw::{menu_model, EditField};
use super::{ListState, Picker};
use crate::choices::{Choice, Choices};
use crate::edit::TaskEdit;
use crate::facts::Glyph;
use crate::host::TasksHost;
use crate::intent::{ListIntent, TasksIntent};
use crate::ui::{Ctx, TasksUi};

/// The menu's status item: "Mark not done" on a done task, "Reopen" on another closed one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToggleLabel {
    MarkDone,
    MarkNotDone,
    Reopen,
}

impl ToggleLabel {
    pub fn words(self) -> &'static str {
        match self {
            ToggleLabel::MarkDone => "Mark done",
            ToggleLabel::MarkNotDone => "Mark not done",
            ToggleLabel::Reopen => "Reopen",
        }
    }
}

/// The menu's status item from a row's glyph (its category).
pub fn toggle_label_of(glyph: Glyph) -> ToggleLabel {
    match glyph {
        Glyph::Done => ToggleLabel::MarkNotDone,
        Glyph::WontDo => ToggleLabel::Reopen,
        _ => ToggleLabel::MarkDone,
    }
}

impl ListState {
    /// A right press on a row: the row menu will act on it.
    pub fn open_row_menu(&mut self, id: &str) {
        self.menu_target = Some(id.to_string());
    }

    /// The row the menu acts on.
    pub fn menu_target(&self) -> Option<&str> {
        self.menu_target.as_deref()
    }

    pub fn close_row_menu(&mut self) {
        self.menu_target = None;
    }

    /// The open row menu's choices, on its row.
    pub fn row_menu(&self, ctx: &Ctx) -> Option<Choices> {
        self.menu_target
            .as_deref()
            .map(|id| self.row_menu_for(id, ctx))
    }

    /// The row menu (`w-48`): Rename, Mark done, Status…, Focus on this ⇧F, Add to / Remove from
    /// Focus Q, | Schedule…, Set due date…, Move to project…, (Detach from parent), | Assign to ›,
    /// Priority ›, Energy ›, | Copy link, Delete.
    pub fn row_menu_for(&self, id: &str, ctx: &Ctx) -> Choices {
        let can_edit = *ctx.can_edit;
        let facts = self.facts_of(id);
        let done = facts
            .as_ref()
            .map_or(ToggleLabel::MarkDone, |f| toggle_label_of(f.glyph));
        let queued = facts.as_ref().is_some_and(|f| f.queued);
        let action = |key: &str, label: &str| Choice::action(format!("row-{key}"), label);
        let rename = {
            let id = id.to_string();
            action("rename", "Rename")
                .disabled(!can_edit)
                .after_close()
                .ui(move |t| t.list.start_edit(&id, &t.ctx, &mut t.out))
        };
        let toggle = Choice::action("row-done", done.words())
            .disabled(!can_edit)
            .out(TasksIntent::List(ListIntent::ToggleDone(id.to_string())));
        let picker = |key: &str, label: &str, kind: Picker| {
            let id = id.to_string();
            action(key, label)
                .disabled(!can_edit)
                .after_close()
                .ui(move |t| t.list.open_picker_on(kind, &id, &t.ctx))
        };
        let closed = done != ToggleLabel::MarkDone;
        let mut items = vec![rename, toggle, picker("status", "Status…", Picker::Status)];
        if !closed {
            items.push(
                action("focus-on", "Focus on this")
                    .disabled(!can_edit)
                    .shortcut("⇧F")
                    .out(TasksIntent::FocusOn(id.to_string())),
            );
            items.push(
                action(
                    "queue",
                    if queued {
                        "Remove from Focus"
                    } else {
                        "Add to Focus"
                    },
                )
                .disabled(!can_edit)
                .shortcut("Q")
                .out(TasksIntent::ToggleQueue(id.to_string())),
            );
        }
        items.extend([
            Choice::separator(),
            picker("schedule", "Schedule…", Picker::Schedule),
            picker("due", "Set due date…", Picker::Due),
            picker("move", "Move to project…", Picker::Project),
        ]);
        match self.kept.get(id).map(|k| &k.task) {
            Some(task) => {
                if task.parent_id.is_some() {
                    items.push(
                        action("detach", "Detach from parent")
                            .disabled(!can_edit)
                            .edit(TaskEdit::SetParent {
                                id: task.id.clone(),
                                parent: None,
                            }),
                    );
                }
                items.push(Choice::separator());
                let s = &ctx.snapshot;
                if ctx.people.len() >= 2 {
                    items.push(
                        Choice::submenu(
                            "row-assign",
                            "Assign to",
                            crate::pickers::assignee_menu(task, s).into_items(),
                        )
                        .disabled(!can_edit),
                    );
                }
                items.push(
                    Choice::submenu(
                        "row-priority",
                        "Priority",
                        crate::pickers::priority_menu(task).into_items(),
                    )
                    .disabled(!can_edit),
                );
                items.push(
                    Choice::submenu(
                        "row-energy",
                        "Energy",
                        crate::pickers::energy_menu(task).into_items(),
                    )
                    .disabled(!can_edit),
                );
            }
            None => {
                items.push(Choice::separator());
                items.push(Choice::submenu("row-priority", "Priority", Vec::new()).disabled(true));
                items.push(Choice::submenu("row-energy", "Energy", Vec::new()).disabled(true));
            }
        }
        items.push(Choice::separator());
        items.push(action("copy-link", "Copy link").out(TasksIntent::Copy(id.to_string())));
        items.push(
            action("delete", "Delete")
                .destructive()
                .disabled(!can_edit)
                .out(TasksIntent::List(ListIntent::Delete(id.to_string()))),
        );
        Choices::new(items).width_steps(48.)
    }
}

fn row_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().list.menus.row
}

/// Draws the row menu over the List's rows (`ContextMenu` `task-row`, `w-48`): a right press on a
/// row (found from the boxes measured now) records it and opens the menu at the pointer; a press
/// between rows opens nothing. Returns `area` wrapped.
pub fn row_menu_view<S: TasksHost>(t: &TasksUi, area: El, ov: &mut Overlays) -> El {
    let l = &t.list;
    let model = match l.row_menu(&t.ctx).filter(|_| l.menus.row.is_open()) {
        Some(c) => menu_model::<S>(&c, |t| t.list.close_row_menu()),
        None => MenuModel::new(Vec::new()),
    };
    ContextMenu::new("task-row", area, model, &l.menus.row, row_lens::<S>)
        .fill()
        .open_if(|s: &mut S, p: PointerPress| {
            let l = &mut s.tasks().list;
            match l.row_under(p.x, p.y) {
                Some(id) => {
                    l.open_row_menu(&id);
                    true
                }
                None => false,
            }
        })
        .build(ov)
}

fn title_edit(t: &mut TasksUi) -> &mut TextEdit {
    let l = &mut t.list;
    match &mut l.editing {
        Some((_, e)) => e,
        None => &mut l.scratch,
    }
}

/// Draws a row while its title is edited (`task-{id}-editing`, `min-h` the row's height): the
/// field in the title's place. Enter keeps it and the List takes focus back, Esc puts the title
/// back, focus leaving keeps it.
pub fn task_row_editing_view<S: TasksHost>(id: &str, edit: &TextEdit) -> El {
    let field = EditField::<S> {
        key: super::TITLE_EDIT_KEY,
        access: title_edit,
        placeholder: "",
        submit: |t| t.list.finish_edit(true, true, &t.ctx, &mut t.out),
        cancel: |t| t.list.finish_edit(false, true, &t.ctx, &mut t.out),
        change: None,
        blur: Some(|t| t.list.finish_edit(true, false, &t.ctx, &mut t.out)),
        _s: PhantomData,
    }
    .build(edit, Token::TextSm)
    .label("Task title");
    rune::row()
        .key(format!("task-{id}-editing"))
        .w_full()
        .items_center()
        .min_h(theme::px(Token::RowH))
        .px(sp(2.))
        .child(field)
}
