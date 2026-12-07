//! The List's multi-selection and its bulk keys (NT-31; `selection.ts`, `use-task-selection.ts`,
//! `list-keys.ts` :99-107, `use-bulk-actions.tsx` :213). Apart from the List host to keep it under
//! 32 KB.
//!
//! The traps this file exists for:
//!   - **The view hands its visible order with each gesture**: the selection keeps no order of
//!     its own, so a range is what the person sees and a bulk change goes in the view's order.
//!   - **The cursor keeps one owner**: a gesture reports the cursor through `on_cursor` and the set
//!     through `on_selection`; the List draws what it is handed back.
//!   - **While several are selected, one task's keys are swallowed** (e, s, d, b, the moves):
//!     they would act on the cursor alone.

use std::rc::Rc;

use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::bulk::BulkChange;
use moduo_tasks_core::selection::{
    extend_selection, in_view_order, is_multi, prune_selection, select_all, select_mods_of,
    select_with, SelectResult, TaskSelection,
};
use moduo_tasks_core::statuses::StatusTarget;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, Window};
use moduo_ui::primitives::{DropdownMenu, MenuItem, MenuModel};

use super::TaskList;

/// A write on the whole selection the list asks its owner for (one change, one Undo).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BulkIntent {
    /// One change on every selected task, in the view's order.
    Change {
        ids: Vec<String>,
        change: BulkChange,
    },
    Delete(Vec<String>),
}

/// Where the set is reported: the selected ids in the view's order while two or more are, empty
/// when the cursor is alone again.
pub type OnSelection = Rc<dyn Fn(Vec<String>, &mut Window, &mut App)>;
pub type OnBulk = Rc<dyn Fn(BulkIntent, &mut Window, &mut App)>;

/// The status menu's choices for a selection.
const STATUSES: [(&str, &str, TaskStatusCategory); 5] = [
    ("backlog", "Backlog", TaskStatusCategory::Backlog),
    ("todo", "To do", TaskStatusCategory::Todo),
    ("in_progress", "In progress", TaskStatusCategory::InProgress),
    ("done", "Done", TaskStatusCategory::Done),
    ("wont_do", "Won’t do", TaskStatusCategory::WontDo),
];

impl TaskList {
    pub fn on_selection(&mut self, f: impl Fn(Vec<String>, &mut Window, &mut App) + 'static) {
        self.on_selection = Some(Rc::new(f));
    }

    pub fn on_bulk(&mut self, f: impl Fn(BulkIntent, &mut Window, &mut App) + 'static) {
        self.on_bulk = Some(Rc::new(f));
    }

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

    fn apply_selection(&mut self, r: SelectResult, window: &mut Window, cx: &mut Context<Self>) {
        let was = self.selected();
        self.selection = r.selection;
        if r.cursor != self.cursor {
            self.report(r.cursor, window, cx);
        }
        let now = self.selected();
        if now != was {
            if let Some(f) = self.on_selection.clone() {
                window.defer(cx, move |w, cx| f(now, w, cx));
            }
        }
        cx.notify();
    }

    /// A row click with its modifiers: ⇧ a range, ⌘/Ctrl one more or one less, else one task.
    pub(super) fn click_with_mods(
        &mut self,
        id: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let m = window.modifiers();
        let mods = select_mods_of(m.shift, m.platform, m.control);
        let order = self.order();
        let r = select_with(&self.selection, self.cursor.as_deref(), &id, mods, &order);
        self.apply_selection(r, window, cx);
    }

    /// ⇧J ⇧↓ (1) and ⇧K ⇧↑ (-1): the range to the row below or above the cursor.
    pub(super) fn extend(&mut self, step: i32, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) {
            return;
        }
        let order = self.order();
        if let Some(r) = extend_selection(&self.selection, self.cursor.as_deref(), step, &order) {
            self.apply_selection(r, window, cx);
        }
    }

    /// ⌘A: every task the view shows.
    pub(super) fn select_every(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) {
            return;
        }
        let order = self.order();
        if let Some(r) = select_all(self.cursor.as_deref(), &order) {
            self.apply_selection(r, window, cx);
        }
    }

    /// Esc with several selected: back to the cursor alone. False when there was no set.
    pub(super) fn clear_selection(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if !self.is_multi() {
            return false;
        }
        let r = SelectResult {
            selection: TaskSelection {
                ids: Vec::new(),
                anchor: self.cursor.clone(),
            },
            cursor: self.cursor.clone(),
        };
        self.apply_selection(r, window, cx);
        true
    }

    /// Tasks that left the view drop out; one left alone is the cursor again.
    pub(super) fn prune_selection(&mut self) {
        let order = self.order();
        let keep = |id: &str| order.iter().any(|o| o == id);
        if let Some(r) = prune_selection(&self.selection, self.cursor.as_deref(), keep, &order) {
            self.selection = r.selection;
        }
    }

    /// A bulk key: only with several selected, the list holding focus and edit rights. True when
    /// the key was the selection's (acted on or swallowed).
    pub(super) fn bulk_key(
        &mut self,
        change: Option<BulkChange>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> bool {
        if !self.is_multi() {
            return false;
        }
        if !self.focus_handle(cx).is_focused(window) {
            cx.propagate();
            return true;
        }
        if let (Some(change), true) = (change, self.can_edit) {
            let ids = self.selected();
            self.bulk(BulkIntent::Change { ids, change }, window, cx);
        }
        true
    }

    pub(super) fn bulk_delete(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if !self.is_multi() {
            return false;
        }
        if !self.focus_handle(cx).is_focused(window) {
            cx.propagate();
            return true;
        }
        if self.can_edit {
            let ids = self.selected();
            self.bulk(BulkIntent::Delete(ids), window, cx);
        }
        true
    }

    /// ⇧S with several selected: the status menu for all of them.
    pub(super) fn open_bulk_status(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if !self.bulk_key(None, window, cx) {
            return false;
        }
        if self.can_edit {
            self.bulk_status_open.set(true);
            cx.notify();
        }
        true
    }

    /// b, s, d: one task's picker, swallowed while several are selected.
    pub(super) fn key_picker(
        &mut self,
        kind: super::Picker,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !self.bulk_key(None, window, cx) {
            self.open_picker(kind, window, cx);
        }
    }

    fn bulk(&self, intent: BulkIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_bulk.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    /// The selection's status menu (opened by ⇧S), anchored at the top of the list.
    pub(super) fn bulk_menu(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        if !self.is_multi() {
            return None;
        }
        let me = cx.entity().downgrade();
        Some(
            DropdownMenu::new("bulk-status-menu", div(), move |_, _| {
                let items = STATUSES
                    .iter()
                    .map(|&(key, label, category)| {
                        let me = me.clone();
                        MenuItem::action(format!("bulk-status-{key}"), label).on_select(
                            move |w, cx| {
                                me.update(cx, |l, cx| {
                                    let ids = l.selected();
                                    let change =
                                        BulkChange::Status(StatusTarget::Category(category));
                                    l.bulk(BulkIntent::Change { ids, change }, w, cx);
                                })
                                .ok();
                            },
                        )
                    })
                    .collect();
                MenuModel::new(items)
            })
            .toggle_on(self.bulk_status_open.clone())
            .into_any_element(),
        )
    }
}
