//! The List's groups, folds and subtask expansion (NT-18), apart from the host in `list.rs`.

use std::rc::Rc;

use moduo_tasks_core::folds::FoldChoices;
use moduo_tasks_core::GroupBy;
use moduo_ui::gpui::{App, Context, Window};

use super::TaskList;
use crate::layout::{layout, Item, LayoutInput};

impl TaskList {
    /// The grouping in force: the chosen one, else the place's default (All by project, a
    /// project by section; the Display menu chooses from NT-29).
    pub fn effective_group_by(&self) -> GroupBy {
        if let Some(d) = self.displays.get(&self.place) {
            return d.group;
        }
        if let Some(by) = self.group_by {
            return by;
        }
        match self.place.as_str() {
            "all" => GroupBy::Bucket,
            // My tasks groups by status (`tasksDisplayDefaults`).
            "mine" => GroupBy::Status,
            "inbox" | "today" | "upcoming" => GroupBy::None,
            p if self.snapshot.sections.iter().any(|s| s.project_id == p) => GroupBy::Section,
            _ => GroupBy::None,
        }
    }

    /// Choose the grouping (None goes back to the place's default with `clear_group_by`).
    pub fn set_group_by(&mut self, by: GroupBy, cx: &mut Context<Self>) {
        self.group_by = Some(by);
        self.rebuild();
        cx.notify();
    }

    /// The remembered folds for this place and grouping.
    pub fn set_folds(&mut self, folds: FoldChoices, cx: &mut Context<Self>) {
        self.folds = folds;
        self.relayout();
        cx.notify();
    }

    /// Where a fold the person chose is reported.
    pub fn on_fold(&mut self, f: impl Fn(String, bool, &mut Window, &mut App) + 'static) {
        self.on_fold = Some(Rc::new(f));
    }

    pub(super) fn relayout(&mut self) {
        let kept = &self.kept;
        let facts = |id: &str| kept.get(id).map(|k| k.facts.clone());
        let by = self.effective_group_by();
        let adds_section = self.can_edit
            && moduo_tasks_core::display::is_project_scope(&self.place)
            && (by == GroupBy::Section
                || (by == GroupBy::None
                    && self.group_by.is_none()
                    && !self.displays.contains_key(&self.place)));
        let grouped = !(self.groups.len() == 1
            && self.groups[0].key == "all"
            && self.groups[0].label.is_empty());
        let items = layout(&LayoutInput {
            groups: &self.groups,
            grouped,
            status_grouping: by == GroupBy::Status,
            statuses: &self.statuses,
            facts: &facts,
            children: &self.children,
            folds: &self.folds,
            expanded: &self.expanded,
            open_backlogs: &self.open_backlogs,
            cursor: self.cursor.as_deref(),
            // A project grouped by section (its default, sections or not) ends with "+ Add section".
            add_section: adds_section,
            completed: (self.hidden_done, self.done_shown),
        });
        self.items = Rc::new(items);
        self.adds_section = adds_section;
    }

    pub(super) fn toggle_fold(&mut self, key: String, window: &mut Window, cx: &mut Context<Self>) {
        let folded = self
            .items
            .iter()
            .any(|i| matches!(i, Item::Header { key: k, folded: true, .. } if k.as_ref() == key));
        let next = !folded;
        self.folds.insert(key.clone(), next);
        let lets_go = next
            && self
                .cursor
                .as_deref()
                .is_some_and(|c| self.group_of(c).as_deref() == Some(key.as_str()));
        self.relayout();
        if lets_go {
            // Folding the cursor's group hands the cursor to the first row still shown.
            let first = self
                .order()
                .into_iter()
                .find(|id| self.group_of(id).as_deref() != Some(key.as_str()));
            self.report(first, window, cx);
        }
        if let Some(f) = self.on_fold.clone() {
            window.defer(cx, move |w, cx| f(key, next, w, cx));
        }
        cx.notify();
    }

    /// Whether the group shown under this label is folded; None when no group has it.
    pub fn group_folded(&self, label: &str) -> Option<bool> {
        let key = &self.groups.iter().find(|g| g.label == label)?.key;
        Some(self.items.iter().any(
            |i| matches!(i, Item::Header { key: k, folded: true, .. } if k.as_ref() == key.as_str()),
        ))
    }

    /// Folds the group shown under this label, as its header's chevron does (and is kept the same
    /// way); false when no group has the label. An already folded group stays folded.
    pub fn fold_group(&mut self, label: &str, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let Some(folded) = self.group_folded(label) else {
            return false;
        };
        if !folded {
            let key = self
                .groups
                .iter()
                .find(|g| g.label == label)
                .map(|g| g.key.clone());
            if let Some(key) = key {
                self.toggle_fold(key, window, cx);
            }
        }
        true
    }

    /// The group keys, in order.
    pub fn group_keys(&self) -> Vec<String> {
        self.groups.iter().map(|g| g.key.clone()).collect()
    }

    /// A link opened this task (NT-55): its group unfolds so the row shows; when every group was
    /// folded the reset keeps all but this one folded (`fold_reset_keeping_open`).
    pub fn reveal(&mut self, task_id: &str, cx: &mut Context<Self>) {
        let Some(group) = self.group_of(task_id) else {
            return;
        };
        let keys = self.group_keys();
        let all_folded = keys
            .iter()
            .all(|k| self.folds.get(k).copied().unwrap_or(false));
        if all_folded {
            self.folds =
                moduo_tasks_core::deep_link::fold_reset_keeping_open(&keys, true, Some(&group));
        } else {
            self.folds.insert(group, false);
        }
        self.relayout();
        cx.notify();
    }

    /// The task is one of the place's rows, folded away or under a closed parent included.
    pub fn holds(&self, task_id: &str) -> bool {
        self.group_of(task_id).is_some()
    }

    fn group_of(&self, task_id: &str) -> Option<String> {
        let top = self
            .children
            .iter()
            .find(|(_, kids)| kids.iter().any(|k| k == task_id))
            .map_or(task_id, |(p, _)| p.as_str());
        self.groups
            .iter()
            .find(|g| g.tasks.iter().any(|t| t.id == top))
            .map(|g| g.key.clone())
    }

    pub(super) fn toggle_backlog(&mut self, key: String, cx: &mut Context<Self>) {
        if !self.open_backlogs.remove(&key) {
            self.open_backlogs.insert(key);
        }
        self.relayout();
        cx.notify();
    }

    pub(super) fn expand(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) {
            return;
        }
        let Some(id) = self.cursor.clone() else {
            return;
        };
        if self.children.get(&id).is_some_and(|k| !k.is_empty()) && self.expanded.insert(id) {
            self.relayout();
            cx.notify();
        }
    }

    pub(super) fn collapse(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) {
            return;
        }
        let Some(id) = self.cursor.clone() else {
            return;
        };
        if let Some(parent) = self
            .children
            .iter()
            .find(|(_, kids)| kids.contains(&id))
            .map(|(p, _)| p.clone())
        {
            // On a subtask: to its parent.
            self.expanded.insert(parent.clone());
            self.report(Some(parent), window, cx);
            return;
        }
        if self.expanded.remove(&id) {
            self.relayout();
            cx.notify();
        }
    }
}
