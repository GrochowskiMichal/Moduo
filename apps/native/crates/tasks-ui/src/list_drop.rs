//! What a List drag does beyond one row in its own group (NT-33; `dnd/rail-drop.ts`,
//! `dnd/multi-drop.ts`, `row-keys.ts` `stepPosition`): a drop on a rail row, a whole selection
//! dragged as one change, which groups take a row, and the ⌥⇧↑ ⌥⇧↓ steps. Apart from the List host
//! to keep it under 32 KB.
//!
//! The traps this file exists for:
//!   - **One collision order**: rail rows by the pointer first, then the list's own rows.
//!   - **The Inbox row swallows a drop**: a project task never turns private by a drag.
//!   - **With no grouping the planner sees `none`** (`.claude/rules/tasks-ui.md`).

use std::rc::Rc;

use moduo_contracts::model::Task;
use moduo_tasks_core::drops::{
    group_accepts, multi_drop_label, multi_drop_writes, rail_drop_action, step_label,
    step_position, DropNames, RailDropAction,
};
use moduo_tasks_core::order::{drag_order_for, DragOrder};
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_ui::gpui::{
    anchored, deferred, div, point, prelude::*, AnyElement, App, Context, MouseButton, Pixels,
    Window,
};

use super::TaskList;
use crate::layout::Item;
use crate::rail::RailZones;

pub type OnRailDrop = Rc<dyn Fn(RailDropAction, &mut Window, &mut App)>;
pub type OnDropMany = Rc<dyn Fn(Vec<BulkWrite>, String, &mut Window, &mut App)>;

impl TaskList {
    pub fn on_rail_drop(&mut self, f: impl Fn(RailDropAction, &mut Window, &mut App) + 'static) {
        self.on_rail_drop = Some(Rc::new(f));
    }

    pub fn on_drop_many(
        &mut self,
        f: impl Fn(Vec<BulkWrite>, String, &mut Window, &mut App) + 'static,
    ) {
        self.on_drop_many = Some(Rc::new(f));
    }

    fn inbox_id(&self) -> Option<String> {
        let s = &self.snapshot;
        s.buckets
            .iter()
            .find(|b| b.is_system && b.owner_id == s.user_id)
            .or_else(|| s.buckets.iter().find(|b| b.is_system))
            .map(|b| b.id.clone())
    }

    /// Whether a row may move into another group, whose field it then takes.
    pub(super) fn accepts_into(&self, key: &str, active: &Task) -> bool {
        let mut assignable: Vec<String> = vec![self.snapshot.user_id.clone()];
        assignable.extend(
            self.snapshot
                .tasks
                .iter()
                .filter_map(|t| t.assignee_id.clone()),
        );
        let inbox = self.inbox_id();
        group_accepts(
            self.effective_group_by(),
            key,
            active,
            inbox.as_deref(),
            &assignable,
        )
    }

    /// Over a rail row: what a drop there does (Some(None): swallowed). None off the rail.
    pub(super) fn rail_at(
        &self,
        id: &str,
        p: moduo_ui::gpui::Point<Pixels>,
        cx: &App,
    ) -> Option<Option<RailDropAction>> {
        let target = RailZones::hit(cx, p)?;
        let Some(target) = target else {
            return Some(None);
        };
        let task = self.kept.get(id).map(|k| k.task.clone())?;
        let me = self.snapshot.user_id.clone();
        let queued: Vec<String> = self
            .snapshot
            .queue
            .iter()
            .filter(|q| q.user_id == me)
            .map(|q| q.task_id.clone())
            .collect();
        let inbox = self.inbox_id();
        let me = Some(me.as_str()).filter(|m| !m.is_empty());
        Some(rail_drop_action(
            &target,
            &task,
            &queued,
            me,
            inbox.as_deref(),
        ))
    }

    fn drop_names(&self) -> DropNames {
        let (s1, s2, s3) = (
            self.snapshot.clone(),
            self.snapshot.clone(),
            self.snapshot.clone(),
        );
        DropNames {
            bucket_name: Box::new(move |id| {
                s1.buckets
                    .iter()
                    .find(|b| b.id == id)
                    .map_or_else(|| "a project".into(), |b| b.name.clone())
            }),
            assignee_name: Box::new(move |id| {
                if id == s2.user_id {
                    "you".into()
                } else {
                    "a member".into()
                }
            }),
            task_title: Box::new(move |id| {
                s3.tasks
                    .iter()
                    .find(|t| t.id == id)
                    .map_or_else(|| "Untitled".into(), |t| t.title.clone())
            }),
            status_name: Box::new(|_| None),
        }
    }

    /// A planned drop: the selection's when the held row is part of it, else the one row's.
    pub(super) fn emit_drop(
        &self,
        write: BulkWrite,
        held: &Task,
        all: &[Task],
        window: &mut Window,
        cx: &mut App,
    ) {
        let selected = self.selected();
        if selected.len() >= 2 && selected.contains(&held.id) {
            let writes = multi_drop_writes(&write, held, &selected, all);
            let label = multi_drop_label(&write, writes.len(), &self.drop_names());
            if let (false, Some(f)) = (writes.is_empty(), self.on_drop_many.clone()) {
                window.defer(cx, move |w, cx| f(writes, label, w, cx));
            }
            return;
        }
        if let Some(f) = self.on_drop.clone() {
            window.defer(cx, move |w, cx| f(write, w, cx));
        }
    }

    /// ⌥⇧↑ (-1) ⌥⇧↓ (1): the cursor's row one place up or down among its siblings, manual only.
    pub(super) fn step_move(&mut self, step: i32, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) || !self.can_edit || self.is_multi() {
            return;
        }
        if drag_order_for(&self.place, self.display().order) != DragOrder::Manual {
            return;
        }
        let Some(id) = self.cursor.clone() else {
            return;
        };
        let Some(task) = self.kept.get(&id).map(|k| k.task.clone()) else {
            return;
        };
        // Siblings: the rows at its depth, under its parent, in its group, as the view lists them.
        let mut group: Option<&str> = None;
        let mut rows: Vec<(Option<&str>, &Task)> = Vec::new();
        for item in self.items.iter() {
            match item {
                Item::Header { key, .. } => group = Some(key.as_ref()),
                Item::Task { facts, .. } => {
                    if let Some(k) = self.kept.get(facts.id.as_ref()) {
                        rows.push((group, &k.task));
                    }
                }
                _ => {}
            }
        }
        let mine = rows.iter().find(|(_, t)| t.id == id).map(|(g, _)| *g);
        let siblings: Vec<Task> = rows
            .iter()
            .filter(|(g, t)| Some(*g) == mine && t.parent_id == task.parent_id)
            .map(|(_, t)| (*t).clone())
            .collect();
        let mut all: Vec<Task> = self.snapshot.tasks.as_ref().clone();
        all.sort_by(|a, b| a.position.cmp(&b.position));
        let Some(position) = step_position(&all, &siblings, &task, step) else {
            return;
        };
        let write = BulkWrite {
            task_id: id,
            position: Some(position),
            ..BulkWrite::default()
        };
        let _ = step_label(step);
        if let Some(f) = self.on_drop.clone() {
            window.defer(cx, move |w, cx| f(write, w, cx));
        }
    }

    /// Upcoming's ⌥← ⌥→ (a day) and ⇧ (a week): the cursor's task moves its own date (a session
    /// keeps its time of day), from where it is now.
    pub(super) fn move_days(&mut self, days: i64, window: &mut Window, cx: &mut Context<Self>) {
        use moduo_tasks_core::upcoming::{move_to_day, row_day, shift_day, UpcomingMove};
        if !self.owns_key(window, cx) || !self.can_edit || self.place != "upcoming" {
            return;
        }
        let Some(id) = self.cursor.clone() else {
            return;
        };
        let Some(task) = self.kept.get(&id).map(|k| k.task.clone()) else {
            return;
        };
        let tz = self.clock.now.time_zone().clone();
        let Some(day) = row_day(&task, &tz) else {
            return;
        };
        let mut write = BulkWrite {
            task_id: id,
            ..BulkWrite::default()
        };
        match move_to_day(&task, &shift_day(&day, days), &tz) {
            Some(UpcomingMove::Due { due_date, .. }) => write.due_date = Some(Some(due_date)),
            Some(UpcomingMove::Session { scheduled_at, .. }) => {
                write.scheduled_at = Some(scheduled_at)
            }
            None => return,
        }
        if let Some(f) = self.on_drop.clone() {
            window.defer(cx, move |w, cx| f(write, w, cx));
        }
    }

    /// While dragging: a layer over the whole window takes the pointer (the rail included).
    pub(super) fn drag_capture(
        &self,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        self.drag.as_ref()?;
        let size = window.viewport_size();
        Some(
            deferred(
                anchored()
                    .position(point(Pixels::ZERO, Pixels::ZERO))
                    .child(
                        div()
                            .id("drag-capture")
                            .w(size.width)
                            .h(size.height)
                            .on_mouse_move(cx.listener(|l, e, w, cx| l.drag_move(e, w, cx)))
                            .on_mouse_up(
                                MouseButton::Left,
                                cx.listener(|l, e, w, cx| l.drag_up(e, w, cx)),
                            ),
                    ),
            )
            .into_any_element(),
        )
    }
}
