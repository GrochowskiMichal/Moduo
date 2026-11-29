//! The Timeline's keys (NT-46; `timeline-keys.ts` `timelineKeyAction`, keymap.md "Timeline"):
//! the bindings in the `Timeline` context and what each does to the view.
//!
//! The traps this file exists for:
//!   - **The bindings mirror `timeline_key_action`** (`moduo_tasks_core::timeline::keys`): bare keys
//!     and ⇧ ones are the Timeline's; ⌘A selects all; ⌥ arrows move dates. Change both together.
//!   - **Editing keys only ask** (NT-47 writes): ⌥←/→, d, ⇧D and ⇧↑/↓ emit a `TimelineIntent`, and
//!     nothing at all without edit rights.

use moduo_tasks_core::timeline::{scroll_left_for, TimelineZoom, TIMELINE_ZOOMS};
use moduo_ui::gpui::{prelude::*, Context, Div, KeyBinding, Window};

use crate::keys::*;
use crate::timeline_view::{TimelineIntent, TimelineItemKind, TimelineView};

/// The Timeline's bindings, minus text fields, for the app's registry and the tests.
pub fn timeline_bindings() -> Vec<KeyBinding> {
    let c = format!("{TIMELINE_CONTEXT} && !Input");
    let c = Some(c.as_str());
    vec![
        KeyBinding::new("j", TimelineNext, c),
        KeyBinding::new("down", TimelineNext, c),
        KeyBinding::new("k", TimelinePrev, c),
        KeyBinding::new("up", TimelinePrev, c),
        KeyBinding::new("left", TimelineFold, c),
        KeyBinding::new("right", TimelineUnfold, c),
        KeyBinding::new("enter", TimelineOpen, c),
        KeyBinding::new("space", TimelineToggle, c),
        KeyBinding::new("t", TimelineToday, c),
        KeyBinding::new("=", TimelineZoomIn, c),
        KeyBinding::new("+", TimelineZoomIn, c),
        KeyBinding::new("shift-=", TimelineZoomIn, c),
        KeyBinding::new("-", TimelineZoomOut, c),
        KeyBinding::new("shift--", TimelineZoomOut, c),
        KeyBinding::new("shift-[", TimelineNameColumn, c),
        KeyBinding::new("{", TimelineNameColumn, c),
        KeyBinding::new("escape", TimelineClear, c),
        KeyBinding::new("shift-t", TimelineFit, c),
        KeyBinding::new("cmd-a", TimelineSelectAll, c),
        KeyBinding::new("ctrl-a", TimelineSelectAll, c),
        KeyBinding::new("shift-l", TimelineLate, c),
        KeyBinding::new("alt-left", TimelineShiftEarlier, c),
        KeyBinding::new("alt-right", TimelineShiftLater, c),
        KeyBinding::new("alt-shift-left", TimelineShiftEarlierWeek, c),
        KeyBinding::new("alt-shift-right", TimelineShiftLaterWeek, c),
        KeyBinding::new("d", TimelineDate, c),
        KeyBinding::new("shift-d", TimelineClearDate, c),
        KeyBinding::new("shift-down", TimelineExtendNext, c),
        KeyBinding::new("shift-up", TimelineExtendPrev, c),
    ]
}

impl TimelineView {
    pub(crate) fn with_actions(&self, root: Div, cx: &mut Context<Self>) -> Div {
        root.on_action(cx.listener(|v, _: &TimelineNext, _, cx| v.go(1, cx)))
            .on_action(cx.listener(|v, _: &TimelinePrev, _, cx| v.go(-1, cx)))
            .on_action(cx.listener(|v, _: &TimelineFold, _, cx| v.fold_cursor(true, cx)))
            .on_action(cx.listener(|v, _: &TimelineUnfold, _, cx| v.fold_cursor(false, cx)))
            .on_action(cx.listener(|v, _: &TimelineOpen, w, cx| v.open(w, cx)))
            .on_action(cx.listener(|v, _: &TimelineToggle, _, cx| v.toggle_selected(cx)))
            .on_action(cx.listener(|v, _: &TimelineToday, w, cx| {
                let tw = v.track_w(w);
                v.scroll_to_today(tw);
                cx.notify();
            }))
            .on_action(cx.listener(|v, _: &TimelineZoomIn, _, cx| {
                v.step(-1);
                cx.notify();
            }))
            .on_action(cx.listener(|v, _: &TimelineZoomOut, _, cx| {
                v.step(1);
                cx.notify();
            }))
            .on_action(cx.listener(|v, _: &TimelineNameColumn, _, cx| {
                v.names_shown = !v.names_shown;
                v.track_width.set(0.0);
                cx.notify();
            }))
            .on_action(cx.listener(|v, _: &TimelineClear, _, cx| {
                if v.cancel_drag(cx) {
                    return;
                }
                v.cursor = None;
                v.selected.clear();
                cx.notify();
            }))
            .on_action(cx.listener(|v, _: &TimelineFit, w, cx| v.fit(w, cx)))
            .on_action(cx.listener(|v, _: &TimelineSelectAll, _, cx| {
                v.selected = v.task_ids(|_| true);
                cx.notify();
            }))
            .on_action(cx.listener(|v, _: &TimelineLate, _, cx| v.select_late(cx)))
            .on_action(cx.listener(|v, _: &TimelineShiftEarlier, w, cx| v.shift(-1, w, cx)))
            .on_action(cx.listener(|v, _: &TimelineShiftLater, w, cx| v.shift(1, w, cx)))
            .on_action(cx.listener(|v, _: &TimelineShiftEarlierWeek, w, cx| v.shift(-7, w, cx)))
            .on_action(cx.listener(|v, _: &TimelineShiftLaterWeek, w, cx| v.shift(7, w, cx)))
            .on_action(
                cx.listener(|v, _: &TimelineDate, w, cx| v.edit(TimelineIntent::Date, w, cx)),
            )
            .on_action(cx.listener(|v, _: &TimelineClearDate, w, cx| {
                v.edit(TimelineIntent::ClearDate, w, cx)
            }))
            .on_action(cx.listener(|v, _: &TimelineExtendNext, w, cx| v.extend(1, w, cx)))
            .on_action(cx.listener(|v, _: &TimelineExtendPrev, w, cx| v.extend(-1, w, cx)))
    }

    fn task_ids(&self, keep: impl Fn(&crate::timeline_view::TimelineItem) -> bool) -> Vec<String> {
        self.items
            .iter()
            .filter(|i| keep(i))
            .filter_map(|i| i.task_id.clone())
            .collect()
    }

    fn cursor_index(&self) -> Option<usize> {
        let c = self.cursor.as_deref()?;
        self.items.iter().position(|i| i.key == c)
    }

    /// ↓ j / ↑ k: the next or previous row; from nothing, the first or last.
    fn go(&mut self, step: i32, cx: &mut Context<Self>) {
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
        cx.notify();
    }

    /// ← folds the cursor's row, → opens it; a group's fold is the view's, others the model's.
    fn fold_cursor(&mut self, fold: bool, cx: &mut Context<Self>) {
        let Some(item) = self.cursor_index().map(|i| self.items[i].clone()) else {
            return;
        };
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
        self.rebuild();
        cx.notify();
    }

    fn open(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(id) = self
            .cursor_index()
            .and_then(|i| self.items[i].task_id.clone())
        {
            self.emit(TimelineIntent::Open(id), window, cx);
        }
    }

    fn toggle_selected(&mut self, cx: &mut Context<Self>) {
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
        cx.notify();
    }

    /// ⇧L: the late tasks selected, the cursor on the first.
    fn select_late(&mut self, cx: &mut Context<Self>) {
        self.selected = self.task_ids(|i| i.point.is_some_and(|p| p.late));
        let first = self
            .selected
            .first()
            .map(|id| moduo_tasks_core::timeline::task_row_key(id));
        if first.is_some() {
            self.set_cursor_row(first);
        }
        cx.notify();
    }

    /// ⇧T: the closest zoom that shows every dated item, scrolled to the first.
    fn fit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(e) = self.extent else {
            return;
        };
        let tw = self.track_w(window);
        let days = (e.max - e.min + 1) as f64;
        let zoom = TIMELINE_ZOOMS
            .into_iter()
            .find(|z| days * z.day_width() <= tw * 0.9)
            .unwrap_or(TimelineZoom::Year);
        self.zoom = zoom;
        let mid = e.min + (e.max - e.min) / 2;
        self.scroll_left = scroll_left_for(self.range, zoom.day_width(), mid, tw, 0.5);
        cx.notify();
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

    fn edit(
        &mut self,
        make: fn(Vec<String>) -> TimelineIntent,
        w: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let ids = self.targets();
        if self.can_edit && !ids.is_empty() {
            self.emit(make(ids), w, cx);
        }
    }

    fn shift(&mut self, days: i64, w: &mut Window, cx: &mut Context<Self>) {
        let ids = self.targets();
        if self.can_edit && !ids.is_empty() {
            self.emit(
                TimelineIntent::Shift {
                    task_ids: ids,
                    days,
                },
                w,
                cx,
            );
        }
    }

    fn extend(&mut self, step: i32, w: &mut Window, cx: &mut Context<Self>) {
        if self.can_edit && self.cursor.is_some() {
            self.emit(TimelineIntent::Extend(step), w, cx);
        }
    }
}

fn toggle(set: &mut std::collections::HashSet<String>, key: String, on: bool) {
    if on {
        set.insert(key);
    } else {
        set.remove(&key);
    }
}
