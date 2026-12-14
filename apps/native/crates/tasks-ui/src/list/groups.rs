//! The List's groups, folds and subtask expansion (NT-18; old `list_groups.rs`).

use std::rc::Rc;

use moduo_tasks_core::folds::{list_fold_key, FoldChoices};
use moduo_tasks_core::GroupBy;

use super::ListState;
use crate::intent::TasksIntent;
use crate::layout::{layout, reveal_of, Item, LayoutInput, Reveal, RevealInput};
use crate::ui::{Ctx, Out};
use moduo_ui::rune::Tracked;

impl ListState {
    /// The grouping in force: the chosen one, else the place's default (All by project, My tasks
    /// by status, a project with sections by section).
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
            _ if self.place_has_sections => GroupBy::Section,
            _ => GroupBy::None,
        }
    }

    /// Choose the grouping without a Display (kept for the place until it changes).
    pub fn set_group_by(&mut self, by: GroupBy, ctx: &Ctx, out: &mut Out) {
        self.group_by = Some(by);
        self.rebuild(ctx);
        self.check_fold_key(ctx, out);
    }

    /// The remembered folds for a fold key (`Reply::Folds`): kept when still the List's key.
    pub fn set_folds(&mut self, key: &str, folds: FoldChoices, ctx: &Ctx) {
        if key != self.fold_key {
            return;
        }
        self.folds = folds;
        self.relayout(ctx);
    }

    /// The fold key the List shows now.
    pub fn fold_key(&self) -> &str {
        &self.fold_key
    }

    /// A new place or grouping: its folds are asked for once per change of key.
    pub(crate) fn check_fold_key(&mut self, ctx: &Ctx, out: &mut Out) {
        let by = self.effective_group_by();
        let key = list_fold_key(&ctx.snapshot.workspace_id, &self.place, by.as_str());
        if key == self.fold_key {
            return;
        }
        self.fold_key = key.clone();
        self.folds = FoldChoices::new();
        self.relayout(ctx);
        out.push(TasksIntent::LoadFolds { key });
    }

    /// What the cursor opens in the layout (`layout::reveal_of`).
    pub(crate) fn reveal_for(&self, cursor: Option<&str>) -> Reveal {
        let kept = &self.kept;
        reveal_of(
            cursor,
            &RevealInput {
                groups: &self.groups,
                status_grouping: self.effective_group_by() == GroupBy::Status,
                statuses: &self.statuses,
                children: &self.children,
                folds: &self.folds,
                expanded: &self.expanded,
                open_backlogs: &self.open_backlogs,
                task: &|id: &str| kept.get(id).map(|k| k.task.clone()),
            },
        )
    }

    pub(crate) fn relayout(&mut self, ctx: &Ctx) {
        self.reveal = self.reveal_for(ctx.cursor.as_deref());
        let kept = &self.kept;
        let facts = |id: &str| kept.get(id).map(|k| k.facts.clone());
        let by = self.effective_group_by();
        let adds_section = *ctx.can_edit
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
            count_open: by != GroupBy::Status && by != GroupBy::Section,
            statuses: &self.statuses,
            facts: &facts,
            children: &self.children,
            folds: &self.folds,
            expanded: &self.expanded,
            open_backlogs: &self.open_backlogs,
            reveal: &self.reveal,
            // A project grouped by section (its default, sections or not) ends with "+ Add section".
            add_section: adds_section,
            completed: (self.hidden_done, self.done_shown),
        });
        let ids = items.iter().filter_map(Item::task_id);
        if !ids.eq(self.order_ids.iter().map(String::as_str)) {
            self.order_ids = Rc::new(
                items
                    .iter()
                    .filter_map(|i| i.task_id().map(str::to_string))
                    .collect(),
            );
        }
        self.items = Rc::new(items);
        self.adds_section = adds_section;
        self.index_rows(ctx);
    }

    /// A group header's chevron: fold or unfold, kept for this List (`SaveFold`). Folding the
    /// cursor's group hands the cursor to the first row still shown.
    pub fn toggle_fold(&mut self, key: &str, ctx: &Ctx, out: &mut Out) {
        let folded = self
            .items
            .iter()
            .any(|i| matches!(i, Item::Header { key: k, folded: true, .. } if k == key));
        let next = !folded;
        self.folds.insert(key.to_string(), next);
        let lets_go = next
            && ctx
                .cursor
                .as_deref()
                .is_some_and(|c| self.group_of(c).as_deref() == Some(key));
        // The cursor's group opens for it in the layout: lay out as if it had gone.
        let cursorless = Ctx {
            cursor: Tracked::new(if lets_go { None } else { (*ctx.cursor).clone() }),
            ..ctx.clone()
        };
        self.relayout(&cursorless);
        if lets_go {
            let first = self
                .order()
                .into_iter()
                .find(|id| self.group_of(id).as_deref() != Some(key));
            out.cursor(first);
        }
        out.push(TasksIntent::SaveFold {
            key: self.fold_key.clone(),
            group: key.to_string(),
            folded: next,
        });
    }

    /// Whether the group shown under this label is folded; None when no group has it.
    pub fn group_folded(&self, label: &str) -> Option<bool> {
        let key = &self.groups.iter().find(|g| g.label == label)?.key;
        Some(
            self.items.iter().any(
                |i| matches!(i, Item::Header { key: k, folded: true, .. } if k == key.as_str()),
            ),
        )
    }

    /// Folds the group shown under this label, as its chevron does; false when no group has it.
    /// An already folded group stays folded.
    pub fn fold_group(&mut self, label: &str, ctx: &Ctx, out: &mut Out) -> bool {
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
                self.toggle_fold(&key, ctx, out);
            }
        }
        true
    }

    /// The group keys, in order.
    pub fn group_keys(&self) -> Vec<String> {
        self.groups.iter().map(|g| g.key.clone()).collect()
    }

    /// A link opened this task (NT-55): its group unfolds; when every group was folded the reset
    /// keeps all but this one folded (`fold_reset_keeping_open`).
    pub fn reveal(&mut self, task_id: &str, ctx: &Ctx) {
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
        self.relayout(ctx);
    }

    /// The task is one of the place's rows, folded away or under a closed parent included.
    pub fn holds(&self, task_id: &str) -> bool {
        self.group_of(task_id).is_some()
    }

    pub(crate) fn group_of(&self, task_id: &str) -> Option<String> {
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

    /// "Backlog · n": its tasks in or out.
    pub fn toggle_backlog(&mut self, key: &str, ctx: &Ctx) {
        if !self.open_backlogs.remove(key) {
            self.open_backlogs.insert(key.to_string());
        }
        self.relayout(ctx);
    }

    /// → on the cursor's row: its subtasks show.
    pub fn expand(&mut self, ctx: &Ctx) {
        let Some(id) = (*ctx.cursor).clone() else {
            return;
        };
        if self.children.get(&id).is_some_and(|k| !k.is_empty()) && self.expanded.insert(id) {
            self.relayout(ctx);
        }
    }

    /// ← on a subtask goes to its parent; on a parent its subtasks fold.
    pub fn collapse(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(id) = (*ctx.cursor).clone() else {
            return;
        };
        if let Some(parent) = self
            .children
            .iter()
            .find(|(_, kids)| kids.contains(&id))
            .map(|(p, _)| p.clone())
        {
            self.expanded.insert(parent.clone());
            out.cursor(Some(parent));
            return;
        }
        if self.expanded.remove(&id) {
            self.relayout(ctx);
        }
    }

    /// A row's chevron: its subtasks in or out.
    pub fn toggle_expand(&mut self, id: &str, ctx: &Ctx) {
        if !self.expanded.remove(id) {
            self.expanded.insert(id.to_string());
        }
        self.relayout(ctx);
    }
}
