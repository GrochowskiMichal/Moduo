//! The List's key-driven property edits (NT-21 to NT-24): the pickers a key opens on the cursor's
//! row and `>` / `<` nesting, apart from the host in `list.rs`.

use std::cell::Cell;
use std::rc::Rc;

use moduo_ui::gpui::{App, Context, Window};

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
}
