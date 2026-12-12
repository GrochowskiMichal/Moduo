//! Upcoming's Earlier "Move all…" (`upcoming-view.tsx` `MoveAllMenu`; old `list_move_all.rs`):
//! Today · Tomorrow · Next week for every open task in Earlier, as one move with one Undo.
//! React's "Pick…" (a day picker dialog) isn't offered yet.

use moduo_tasks_core::upcoming::{move_to_day, row_day, shift_day, UpcomingMove};
use moduo_tasks_core::write_plan::BulkWrite;

use super::ListState;
use crate::choices::{Choice, Choices};
use crate::ui::{Ctx, Out};
use crate::TasksIntent;

/// The trigger's accessible name.
pub fn move_all_name(count: usize) -> String {
    format!("Move all {count} earlier tasks")
}

/// The header's "Move all…" menu.
pub fn move_all_choices() -> Choices {
    let item = |id: &'static str, label: &'static str, days: Option<i64>| {
        Choice::action(id, label).ui(move |t| t.list.move_earlier(days, &t.ctx, &mut t.out))
    };
    Choices::new(vec![
        item("move-all-today", "Today", Some(0)),
        item("move-all-tomorrow", "Tomorrow", Some(1)),
        item("move-all-next-week", "Next week", None),
    ])
}

impl ListState {
    /// Every open task in Earlier to today + `days` (None: next Monday), one Undo.
    pub fn move_earlier(&mut self, days: Option<i64>, ctx: &Ctx, out: &mut Out) {
        if !*ctx.can_edit || self.place != "upcoming" {
            return;
        }
        let tz = ctx.clock.now.time_zone().clone();
        let today = ctx.clock.now.date();
        let ahead = days.unwrap_or_else(|| {
            moduo_tasks_core::filters::days_left_in_week(today, 1) + 1 // design-literal: weeks start on Monday
        });
        let day = shift_day(&today.to_string(), ahead);
        let Some(group) = self.groups.iter().find(|g| g.key == "earlier") else {
            return;
        };
        let writes: Vec<BulkWrite> = group
            .tasks
            .iter()
            .filter(|t| moduo_tasks_core::is_open_task(t))
            .filter(|t| row_day(t, &tz).is_some())
            .filter_map(|t| {
                let mut write = BulkWrite {
                    task_id: t.id.clone(),
                    ..BulkWrite::default()
                };
                match move_to_day(t, &day, &tz)? {
                    UpcomingMove::Due { due_date, .. } => write.due_date = Some(Some(due_date)),
                    UpcomingMove::Session { scheduled_at, .. } => {
                        write.scheduled_at = Some(scheduled_at)
                    }
                }
                Some(write)
            })
            .collect();
        if writes.is_empty() {
            return;
        }
        let label = if writes.len() == 1 {
            "Moved 1 task".to_string()
        } else {
            format!("Moved {} tasks", writes.len())
        };
        out.push(TasksIntent::DropMany { writes, label });
    }
}
