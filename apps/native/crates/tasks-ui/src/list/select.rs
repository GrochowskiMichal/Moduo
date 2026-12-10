//! The List's multi-selection and its bulk keys (NT-31; `selection.ts`, `list-keys.ts` :99-107,
//! `use-bulk-actions.tsx` :213; old `list_select.rs`).
//!
//! The traps this file exists for:
//!   - **The view hands its visible order with each gesture**: the selection keeps no order of
//!     its own, so a range is what the person sees and a bulk change goes in the view's order.
//!   - **The cursor keeps one owner**: a gesture reports the cursor (`out.cursor`) and the set
//!     (`UiRequest::Selection`, the detail pane's bulk panel).
//!   - **While several are selected, one task's keys are swallowed** (e, s, d, b, the moves).

use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::bulk::BulkChange;
use moduo_tasks_core::selection::{
    extend_selection, in_view_order, is_multi, prune_selection, select_all, select_with,
    SelectMods, SelectResult, TaskSelection,
};
use moduo_tasks_core::statuses::StatusTarget;

use super::{ListState, LIST_KEY};
use crate::choices::{Choice, Choices};
use crate::intent::{BulkIntent, TasksIntent};
use crate::ui::{Ctx, Out, UiRequest};

/// The status menu's choices for a selection.
const STATUSES: [(&str, &str, TaskStatusCategory); 5] = [
    ("backlog", "Backlog", TaskStatusCategory::Backlog),
    ("todo", "To do", TaskStatusCategory::Todo),
    ("in_progress", "In progress", TaskStatusCategory::InProgress),
    ("done", "Done", TaskStatusCategory::Done),
    ("wont_do", "Won’t do", TaskStatusCategory::WontDo),
];

impl ListState {
    /// Two or more tasks are selected.
    pub fn is_multi(&self) -> bool {
        is_multi(&self.selection)
    }

    /// The selected ids in the view's order (empty while the cursor is alone).
    pub fn selected(&self) -> Vec<String> {
        if !self.is_multi() {
            return Vec::new();
        }
        in_view_order(&self.selection.ids, &self.order())
    }

    /// Whether a row is drawn selected: the cursor's, or one of the set.
    pub fn is_selected(&self, id: &str, ctx: &Ctx) -> bool {
        ctx.cursor.as_deref() == Some(id)
            || (self.is_multi() && self.selection.ids.iter().any(|s| s == id))
    }

    fn apply_selection(&mut self, r: SelectResult, ctx: &Ctx, out: &mut Out) {
        let was = self.selected();
        self.selection = r.selection;
        if r.cursor != *ctx.cursor {
            out.cursor(r.cursor);
        }
        let now = self.selected();
        if now != was {
            out.request(UiRequest::Selection(now));
        }
    }

    /// A row press with its modifiers: ⇧ a range, ⌘/Ctrl one more or one less, else one task.
    /// The List takes focus; a title being edited elsewhere ends, saving a change (its blur).
    pub fn click(&mut self, id: &str, mods: SelectMods, ctx: &Ctx, out: &mut Out) {
        if self.editing.as_ref().is_some_and(|(e, _)| e != id) {
            self.finish_edit(true, false, ctx, out);
        }
        out.focus(LIST_KEY);
        let order = self.order();
        let r = select_with(&self.selection, ctx.cursor.as_deref(), id, mods, &order);
        self.apply_selection(r, ctx, out);
    }

    /// ⇧J ⇧↓ (1) and ⇧K ⇧↑ (-1): the range to the row below or above the cursor.
    pub fn extend(&mut self, step: i32, ctx: &Ctx, out: &mut Out) {
        let order = self.order();
        if let Some(r) = extend_selection(&self.selection, ctx.cursor.as_deref(), step, &order) {
            self.apply_selection(r, ctx, out);
        }
    }

    /// ⌘A: every task the view shows.
    pub fn select_every(&mut self, ctx: &Ctx, out: &mut Out) {
        let order = self.order();
        if let Some(r) = select_all(ctx.cursor.as_deref(), &order) {
            self.apply_selection(r, ctx, out);
        }
    }

    /// Esc with several selected: back to the cursor alone. False when there was no set.
    pub fn clear_selection(&mut self, ctx: &Ctx, out: &mut Out) -> bool {
        if !self.is_multi() {
            return false;
        }
        let r = SelectResult {
            selection: TaskSelection {
                ids: Vec::new(),
                anchor: (*ctx.cursor).clone(),
            },
            cursor: (*ctx.cursor).clone(),
        };
        self.apply_selection(r, ctx, out);
        true
    }

    /// Tasks that left the view drop out; one left alone is the cursor again.
    pub(crate) fn prune_selection(&mut self, ctx: &Ctx, out: &mut Out) {
        if self.selection.ids.is_empty() {
            return;
        }
        let was = self.selected();
        let order = self.order();
        let keep = |id: &str| order.iter().any(|o| o == id);
        if let Some(r) = prune_selection(&self.selection, ctx.cursor.as_deref(), keep, &order) {
            self.selection = r.selection;
        }
        let now = self.selected();
        if now != was {
            out.request(UiRequest::Selection(now));
        }
    }

    /// A bulk key: only with several selected. True when the key was the selection's (acted on
    /// with edit rights, or swallowed).
    pub(crate) fn bulk_key(
        &mut self,
        change: Option<BulkChange>,
        ctx: &Ctx,
        out: &mut Out,
    ) -> bool {
        if !self.is_multi() {
            return false;
        }
        if let (Some(change), true) = (change, *ctx.can_edit) {
            let ids = self.selected();
            out.push(TasksIntent::Bulk(BulkIntent::Change { ids, change }));
        }
        true
    }

    /// ⌫ (and ⌘⌫) with several selected: delete them all, one Undo.
    pub(crate) fn bulk_delete(&mut self, ctx: &Ctx, out: &mut Out) -> bool {
        if !self.is_multi() {
            return false;
        }
        if *ctx.can_edit {
            out.push(TasksIntent::Bulk(BulkIntent::Delete(self.selected())));
        }
        true
    }

    /// ⇧S with several selected: the status menu for all of them.
    pub(crate) fn open_bulk_status(&mut self, ctx: &Ctx, out: &mut Out) -> bool {
        if !self.bulk_key(None, ctx, out) {
            return false;
        }
        if *ctx.can_edit {
            self.bulk_status_open = true;
        }
        true
    }

    /// The selection's status menu (⇧S): one change on all, in the view's order.
    pub fn bulk_status_choices(&self) -> Choices {
        let ids = self.selected();
        Choices::new(
            STATUSES
                .iter()
                .map(|&(key, label, category)| {
                    Choice::action(format!("bulk-status-{key}"), label).out(TasksIntent::Bulk(
                        BulkIntent::Change {
                            ids: ids.clone(),
                            change: BulkChange::Status(StatusTarget::Category(category)),
                        },
                    ))
                })
                .collect(),
        )
    }
}
