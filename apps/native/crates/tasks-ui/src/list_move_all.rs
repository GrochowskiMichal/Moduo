//! Upcoming's Earlier "Move all…" (`upcoming-view.tsx` `MoveAllMenu`): Today · Tomorrow · Next week
//! for every open task in Earlier, as one move with one Undo. React's "Pick…" (a day picker
//! dialog) isn't offered yet.

use moduo_tasks_core::upcoming::{move_to_day, row_day, shift_day, UpcomingMove};
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_ui::gpui::{prelude::*, AnyElement, App, Context, WeakEntity, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{dropdown, Button, ButtonSize, ButtonVariant, MenuItem, MenuModel};

use super::TaskList;

/// The header's trigger and its menu.
pub(super) fn move_all(this: WeakEntity<TaskList>, count: usize, _cx: &App) -> AnyElement {
    let trigger = Button::new("group-earlier-move-all", "Move all…")
        .name(format!("Move all {count} earlier tasks"))
        .variant(ButtonVariant::Ghost)
        .size(ButtonSize::Sm)
        .quiet(true)
        .trailing(IconName::ChevronDown);
    dropdown("group-earlier-move-all-menu", trigger, move |_, _| {
        let item = |id: &'static str, label: &'static str, days: Option<i64>| {
            let this = this.clone();
            MenuItem::action(id, label).on_select(move |w, cx| {
                this.update(cx, |l, cx| l.move_earlier(days, w, cx)).ok();
            })
        };
        MenuModel::new(vec![
            item("move-all-today", "Today", Some(0)),
            item("move-all-tomorrow", "Tomorrow", Some(1)),
            item("move-all-next-week", "Next week", None),
        ])
    })
    .into_any_element()
}

impl TaskList {
    /// Every open task in Earlier to today + `days` (None: next Monday), one Undo.
    fn move_earlier(&mut self, days: Option<i64>, window: &mut Window, cx: &mut Context<Self>) {
        if !self.can_edit || self.place != "upcoming" {
            return;
        }
        let tz = self.clock.now.time_zone().clone();
        let today = self.clock.now.date();
        let key = |d: jiff::civil::Date| d.to_string();
        let ahead = days.unwrap_or_else(|| {
            moduo_tasks_core::filters::days_left_in_week(today, 1) + 1 // design-literal: weeks start on Monday
        });
        let day = shift_day(&key(today), ahead);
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
        if let Some(f) = self.on_drop_many.clone() {
            window.defer(cx, move |w, cx| f(writes, label, w, cx));
        } else if let Some(f) = self.on_drop.clone() {
            window.defer(cx, move |w, cx| {
                for write in writes {
                    f(write, w, cx);
                }
            });
        }
    }
}
