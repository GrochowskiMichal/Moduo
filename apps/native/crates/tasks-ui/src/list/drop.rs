//! What a List drag does beyond one row in its own group (NT-33; `dnd/rail-drop.ts`,
//! `dnd/multi-drop.ts`, `row-keys.ts` `stepPosition`; old `list_drop.rs`): a drop on a rail row,
//! a whole selection dragged as one change, which groups take a row, and the ⌥⇧↑ ⌥⇧↓ steps.
//!
//! The traps this file exists for:
//!   - **The Inbox row swallows a drop**: a project task never turns private by a drag
//!     (`rail_drop_action` answers None for it).
//!   - **With no grouping the planner sees `none`** (`.claude/rules/tasks-ui.md`).

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_core::drops::{
    group_accepts, multi_drop_label, multi_drop_writes, rail_drop_action, step_position, DropNames,
    RailDropAction, RailDropTarget,
};
use moduo_tasks_core::order::{drag_order_for, DragOrder};
use moduo_tasks_core::write_plan::BulkWrite;

use super::ListState;
use crate::layout::Item;
use crate::ui::{Ctx, Out};
use crate::TasksIntent;

fn inbox_id(ctx: &Ctx) -> Option<String> {
    let s = &ctx.snapshot;
    s.buckets
        .iter()
        .find(|b| b.is_system && b.owner_id == s.user_id)
        .or_else(|| s.buckets.iter().find(|b| b.is_system))
        .map(|b| b.id.clone())
}

impl ListState {
    /// Whether a row may move into another group, whose field it then takes.
    pub(crate) fn accepts_into(&self, key: &str, active: &Task, ctx: &Ctx) -> bool {
        let mut assignable: Vec<String> = vec![ctx.snapshot.user_id.clone()];
        assignable.extend(
            ctx.snapshot
                .tasks
                .iter()
                .filter_map(|t| t.assignee_id.clone()),
        );
        let inbox = inbox_id(ctx);
        group_accepts(
            self.effective_group_by(),
            key,
            active,
            inbox.as_deref(),
            &assignable,
        )
    }

    /// What a drop of `id` on the rail row `target` does (None: swallowed).
    pub(crate) fn rail_action(
        &self,
        id: &str,
        target: &RailDropTarget,
        ctx: &Ctx,
    ) -> Option<RailDropAction> {
        let task = self.kept.get(id).map(|k| k.task.clone())?;
        let me = ctx.snapshot.user_id.clone();
        let queued: Vec<String> = ctx
            .snapshot
            .queue
            .iter()
            .filter(|q| q.user_id == me)
            .map(|q| q.task_id.clone())
            .collect();
        let inbox = inbox_id(ctx);
        let me = Some(me.as_str()).filter(|m| !m.is_empty());
        rail_drop_action(target, &task, &queued, me, inbox.as_deref())
    }

    fn drop_names(ctx: &Ctx) -> DropNames {
        let (s1, s2, s3) = (
            (*ctx.snapshot).clone(),
            (*ctx.snapshot).clone(),
            (*ctx.snapshot).clone(),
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
    pub(crate) fn emit_drop(
        &self,
        write: BulkWrite,
        held: &Arc<Task>,
        all: &[Arc<Task>],
        ctx: &Ctx,
        out: &mut Out,
    ) {
        let selected = self.selected();
        if selected.len() >= 2 && selected.contains(&held.id) {
            let writes = multi_drop_writes(&write, held, &selected, all);
            let label = multi_drop_label(&write, writes.len(), &Self::drop_names(ctx));
            if !writes.is_empty() {
                out.push(TasksIntent::DropMany { writes, label });
            }
            return;
        }
        out.push(TasksIntent::Drop(write));
    }

    /// ⌥⇧↑ (-1) ⌥⇧↓ (1): the cursor's row one place up or down among its siblings, manual only.
    pub fn step_move(&mut self, step: i32, ctx: &Ctx, out: &mut Out) {
        if !*ctx.can_edit || self.is_multi() {
            return;
        }
        if drag_order_for(&self.place, self.display().order) != DragOrder::Manual {
            return;
        }
        let Some(id) = (*ctx.cursor).clone() else {
            return;
        };
        let Some(task) = self.kept.get(&id).map(|k| k.task.clone()) else {
            return;
        };
        // Siblings: the rows at its depth, under its parent, in its group, as the view lists them.
        let mut group: Option<&str> = None;
        let mut rows: Vec<(Option<&str>, &Arc<Task>)> = Vec::new();
        for item in self.items.iter() {
            match item {
                Item::Header { key, .. } => group = Some(key.as_str()),
                Item::Task { facts, .. } => {
                    if let Some(k) = self.kept.get(facts.id.as_str()) {
                        rows.push((group, &k.task));
                    }
                }
                _ => {}
            }
        }
        let mine = rows.iter().find(|(_, t)| t.id == id).map(|(g, _)| *g);
        let siblings: Vec<Arc<Task>> = rows
            .iter()
            .filter(|(g, t)| Some(*g) == mine && t.parent_id == task.parent_id)
            .map(|(_, t)| Arc::clone(t))
            .collect();
        let mut all: Vec<Arc<Task>> = ctx.snapshot.tasks.to_vec();
        all.sort_by(|a, b| a.position.cmp(&b.position));
        let Some(position) = step_position(&all, &siblings, &task, step) else {
            return;
        };
        out.push(TasksIntent::Drop(BulkWrite {
            task_id: id,
            position: Some(position),
            ..BulkWrite::default()
        }));
    }

    /// Upcoming's ⌥← ⌥→ (a day) and ⇧ (a week): the cursor's task moves its own date (a session
    /// keeps its time of day), from where it is now.
    pub fn move_days(&mut self, days: i64, ctx: &Ctx, out: &mut Out) {
        use moduo_tasks_core::upcoming::{move_to_day, row_day, shift_day, UpcomingMove};
        if !*ctx.can_edit || self.place != "upcoming" {
            return;
        }
        let Some(id) = (*ctx.cursor).clone() else {
            return;
        };
        let Some(task) = self.kept.get(&id).map(|k| k.task.clone()) else {
            return;
        };
        let tz = ctx.clock.now.time_zone().clone();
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
        out.push(TasksIntent::Drop(write));
    }
}
