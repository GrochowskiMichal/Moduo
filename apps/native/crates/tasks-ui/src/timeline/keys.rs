//! The Timeline's keys (NT-46; `timeline-keys.ts` `timelineKeyAction`, keymap.md "Timeline"): what
//! each `KeyScope::Timeline` key does to the view.
//!
//! The traps this file exists for:
//!   - **The bindings mirror `timeline_key_action`** (`moduo_tasks_core::timeline::keys`, and
//!     `crate::keys::BINDINGS`): change both together.
//!   - **Editing keys only ask** (NT-47 writes): ⌥←/→ and ⇧D push a `TimelineIntent`; d opens the
//!     due picker; ⇧↑/↓ extend the selection; nothing at all without edit rights.
//!   - **Enter hands the page's cursor the task** (the old app's `TimelineIntent::Open` → select).

use std::collections::HashSet;

use moduo_tasks_core::timeline::{scroll_left_for, task_row_key, TimelineZoom, TIMELINE_ZOOMS};

use super::{TimelineItem, TimelineItemKind, TimelineState};
use crate::intent::{TasksIntent, TimelineIntent};
use crate::keys::TaskKey;
use crate::ui::{Ctx, Out};

impl TimelineState {
    /// A Timeline key; false for keys that aren't the Timeline's (they bubble).
    pub(crate) fn handle_key(&mut self, key: TaskKey, ctx: &Ctx, out: &mut Out) -> bool {
        match key {
            TaskKey::TimelineNext => self.go(1),
            TaskKey::TimelinePrev => self.go(-1),
            TaskKey::TimelineFold => self.fold_cursor(true, ctx),
            TaskKey::TimelineUnfold => self.fold_cursor(false, ctx),
            TaskKey::TimelineOpen => self.open(out),
            TaskKey::TimelineToggle => self.toggle_selected(),
            TaskKey::TimelineToday => self.scroll_to_today(ctx),
            TaskKey::TimelineZoomIn => self.step(-1, ctx),
            TaskKey::TimelineZoomOut => self.step(1, ctx),
            TaskKey::TimelineNameColumn => self.toggle_names(),
            TaskKey::TimelineClear => {
                if !self.cancel_drag() {
                    self.cursor = None;
                    self.selected.clear();
                }
            }
            TaskKey::TimelineFit => self.fit(),
            TaskKey::TimelineSelectAll => self.selected = self.task_ids(|_| true),
            TaskKey::TimelineLate => self.select_late(),
            TaskKey::TimelineShiftEarlier => self.shift(-1, ctx, out),
            TaskKey::TimelineShiftLater => self.shift(1, ctx, out),
            TaskKey::TimelineShiftEarlierWeek => self.shift(-7, ctx, out),
            TaskKey::TimelineShiftLaterWeek => self.shift(7, ctx, out),
            TaskKey::TimelineDate => {
                let ids = self.targets();
                if *ctx.can_edit {
                    self.open_date_picker(ids);
                }
            }
            TaskKey::TimelineClearDate => {
                let ids = self.targets();
                if *ctx.can_edit && !ids.is_empty() {
                    out.push(TasksIntent::Timeline(TimelineIntent::ClearDate(ids)));
                }
            }
            TaskKey::TimelineExtendNext => self.extend(1, ctx),
            TaskKey::TimelineExtendPrev => self.extend(-1, ctx),
            _ => return false,
        }
        true
    }

    fn task_ids(&self, keep: impl Fn(&TimelineItem) -> bool) -> Vec<String> {
        self.items
            .iter()
            .filter(|i| keep(i))
            .filter_map(|i| i.task_id.clone())
            .collect()
    }

    /// ↓ j / ↑ k: the next or previous row; from nothing, the first or last.
    pub fn go(&mut self, step: i32) {
        let n = self.items.len();
        if n == 0 {
            return;
        }
        let next = match self.cursor_index() {
            None if step > 0 => 0,
            None => n - 1,
            Some(i) => (i as i64 + step as i64).clamp(0, n as i64 - 1) as usize,
        };
        self.set_cursor_row(Some(self.items[next].key.clone()));
    }

    /// ← folds the cursor's row, → opens it; a group's fold is the view's, others the model's.
    pub fn fold_cursor(&mut self, fold: bool, ctx: &Ctx) {
        let Some(item) = self.cursor_index().map(|i| self.items[i].clone()) else {
            return;
        };
        self.fold_row(&item, fold, ctx);
    }

    /// A row's chevron.
    pub fn toggle_row(&mut self, key: &str, ctx: &Ctx) {
        if let Some(item) = self.items.iter().find(|i| i.key == key).cloned() {
            self.fold_row(&item, !item.folded, ctx);
        }
    }

    fn fold_row(&mut self, item: &TimelineItem, fold: bool, ctx: &Ctx) {
        if !item.foldable || item.folded == fold {
            return;
        }
        let key = item.key.clone();
        match item.kind {
            TimelineItemKind::Group | TimelineItemKind::Area => {
                toggle(&mut self.group_folds, key, fold)
            }
            TimelineItemKind::Project => {
                let id = key.trim_start_matches("project:").to_string();
                toggle(&mut self.expanded, id, !fold);
            }
            _ => toggle(&mut self.folded, key, fold),
        }
        self.rebuild(ctx);
    }

    /// Enter: the cursor's task becomes the page's selected task (the right pane shows it).
    fn open(&mut self, out: &mut Out) {
        if let Some(id) = self
            .cursor_index()
            .and_then(|i| self.items[i].task_id.clone())
        {
            out.cursor(Some(id));
        }
    }

    /// Space: the cursor's task in or out of the selection.
    fn toggle_selected(&mut self) {
        let Some(id) = self
            .cursor_index()
            .and_then(|i| self.items[i].task_id.clone())
        else {
            return;
        };
        if let Some(p) = self.selected.iter().position(|s| *s == id) {
            self.selected.remove(p);
        } else {
            self.selected.push(id);
        }
    }

    /// ⇧L: the late tasks selected, the cursor on the first.
    fn select_late(&mut self) {
        self.selected = self.task_ids(|i| i.point.is_some_and(|p| p.late));
        let first = self.selected.first().map(|id| task_row_key(id));
        if first.is_some() {
            self.set_cursor_row(first);
        }
    }

    /// ⇧T: the closest zoom that shows every dated item, scrolled to the middle.
    pub fn fit(&mut self) {
        let Some(e) = self.extent else {
            return;
        };
        let tw = self.track_width;
        let days = (e.max - e.min + 1) as f64;
        let zoom = TIMELINE_ZOOMS
            .into_iter()
            .find(|z| days * z.day_width() <= tw * 0.9)
            .unwrap_or(TimelineZoom::Year);
        self.zoom = zoom;
        let mid = e.min + (e.max - e.min) / 2;
        self.scroll_left = scroll_left_for(self.range, zoom.day_width(), mid, tw, 0.5);
    }

    /// The tasks an editing key acts on: the selection, else the cursor's task.
    fn targets(&self) -> Vec<String> {
        if !self.selected.is_empty() {
            return self.selected.clone();
        }
        self.cursor_index()
            .and_then(|i| self.items[i].task_id.clone())
            .into_iter()
            .collect()
    }

    fn shift(&mut self, days: i64, ctx: &Ctx, out: &mut Out) {
        let ids = self.targets();
        if *ctx.can_edit && !ids.is_empty() {
            out.push(TasksIntent::Timeline(TimelineIntent::Shift {
                task_ids: ids,
                days,
            }));
        }
    }

    fn extend(&mut self, step: i32, ctx: &Ctx) {
        if *ctx.can_edit && self.cursor.is_some() {
            self.extend_selection(step);
        }
    }
}

fn toggle(set: &mut HashSet<String>, key: String, on: bool) {
    if on {
        set.insert(key);
    } else {
        set.remove(&key);
    }
}
