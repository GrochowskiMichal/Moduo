//! The List's key-driven property edits (NT-21 to NT-24): the pickers a key opens on the cursor's
//! row and `>` / `<` nesting, apart from the host in `list.rs`.

use std::cell::Cell;
use std::rc::Rc;

use moduo_ui::gpui::{prelude::*, App, Context, SharedString, Window};
use moduo_ui::primitives::{TextField, TextFieldEvent};

use super::ListIntent;

use super::{Picker, TaskList};

impl TaskList {
    pub(super) fn edit(&self, e: crate::edit::TaskEdit, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_edit.clone() {
            window.defer(cx, move |w, cx| f(e, w, cx));
        }
    }

    /// `>`: nest the cursor's task under the top-level row above it (one level of subtasks).
    pub(super) fn nest(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(id) = self.cursor_target(window, cx) else {
            return;
        };
        if self.children.get(&id).is_some_and(|k| !k.is_empty()) {
            return;
        }
        let order = self.order();
        let Some(i) = order.iter().position(|x| *x == id) else {
            return;
        };
        let above = order[..i]
            .iter()
            .rev()
            .find(|x| {
                self.kept
                    .get(*x)
                    .is_some_and(|k| k.task.parent_id.is_none())
            })
            .cloned();
        if let Some(parent) = above {
            self.edit(
                crate::edit::TaskEdit::SetParent {
                    id,
                    parent: Some(parent),
                },
                window,
                cx,
            );
        }
    }

    /// `<`: a subtask moves to the top level.
    pub(super) fn unnest(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(id) = self.cursor_target(window, cx) else {
            return;
        };
        if self
            .kept
            .get(&id)
            .is_some_and(|k| k.task.parent_id.is_some())
        {
            self.edit(
                crate::edit::TaskEdit::SetParent { id, parent: None },
                window,
                cx,
            );
        }
    }

    /// A picker on a given row, the cursor left where it is (the row menu's Status…, a right press
    /// on the glyph, a press on the date).
    pub(crate) fn open_picker_on(&mut self, kind: Picker, id: String, cx: &mut Context<Self>) {
        if !self.can_edit || !self.kept.contains_key(&id) {
            return;
        }
        self.picker = Some((kind, id, Rc::new(Cell::new(true))));
        cx.notify();
    }

    /// What the row menu needs of a row: its task, the snapshot, the edit sink and whether the
    /// workspace has someone to hand it to.
    pub(crate) fn menu_inputs(
        &self,
        id: &str,
    ) -> Option<(
        moduo_contracts::model::Task,
        std::sync::Arc<moduo_tasks_store::store::Snapshot>,
        Option<crate::edit::OnEdit>,
        bool,
    )> {
        let task = self.kept.get(id)?.task.clone();
        Some((
            task,
            self.snapshot.clone(),
            self.on_edit.clone(),
            self.people.len() >= 2,
        ))
    }

    /// The picker is done (a pick landed): its row's slot goes back to the bare glyph or date.
    pub(crate) fn close_picker(&mut self, cx: &mut Context<Self>) {
        if self.picker.take().is_some() {
            cx.notify();
        }
    }

    pub(crate) fn picker_state(&self) -> Option<(Picker, String, Rc<Cell<bool>>)> {
        self.picker.clone()
    }

    pub(crate) fn clock_ref(&self) -> &crate::words::Clock {
        &self.clock
    }

    /// ⇧F's and Q's callbacks, for the row menu's Focus items.
    pub(crate) fn focus_callbacks(&self) -> (Option<super::OnCursorId>, Option<super::OnCursorId>) {
        (self.on_focus_on.clone(), self.on_toggle_queue.clone())
    }

    pub(super) fn open_picker(
        &mut self,
        kind: Picker,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if let Some(id) = self.cursor_target(window, cx) {
            let request = Rc::new(Cell::new(true));
            self.picker = Some((kind, id, request));
            cx.notify();
        }
    }
    /// Opens the title editor on a row (e, or the menu's Rename).
    pub fn start_edit(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        if !self.can_edit {
            return;
        }
        let Some(title) = self.kept.get(&id).map(|k| k.task.title.clone()) else {
            return;
        };
        let field_id = SharedString::from(format!("task-{id}-editor"));
        let field = cx.new(|cx| {
            let mut f = TextField::single_line(field_id, window, cx);
            f.set_value(title.clone(), window, cx);
            f
        });
        let sub = cx.subscribe_in(
            &field,
            window,
            move |l, _, e: &TextFieldEvent, w, cx| match e {
                TextFieldEvent::Commit(_) => l.finish_edit(true, true, w, cx),
                TextFieldEvent::Cancel => l.finish_edit(false, true, w, cx),
                TextFieldEvent::Change(_) => {}
            },
        );
        let handle = field.read(cx).focus_handle(cx);
        // Focus leaving the field ends the edit (`TitleEditor`'s blur), saving a change, and
        // leaves focus where it went.
        let blur = cx.on_blur(&handle, window, |l, w, cx| {
            l.finish_edit(true, false, w, cx)
        });
        handle.focus(window, cx);
        self.editing = Some((id, field, vec![sub, blur]));
        cx.notify();
    }

    /// Ends the edit once: saves a trimmed, changed title when `commit`, and hands focus back to
    /// the list when `refocus` (Enter, Esc; not a blur to somewhere else).
    pub(super) fn finish_edit(
        &mut self,
        commit: bool,
        refocus: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some((id, field, _subs)) = self.editing.take() else {
            return;
        };
        if commit {
            let next = field.read(cx).value(cx).trim().to_string();
            let old = self.kept.get(&id).map(|k| k.task.title.clone());
            if !next.is_empty() && old.as_deref() != Some(next.as_str()) {
                self.intent(ListIntent::Rename { id, title: next }, window, cx);
            }
        }
        if refocus {
            self.focus_handle(cx).focus(window, cx);
        }
        cx.notify();
    }
}
