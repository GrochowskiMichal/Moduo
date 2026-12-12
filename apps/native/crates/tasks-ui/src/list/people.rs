//! What the List knows beyond the snapshot (NV-10; old `list_people.rs`): names for rows and the
//! Inbox's "from Ana", Display's completed tasks shown or not, "+ Add section",
//! and the Inbox's note.

use std::sync::Arc;

use moduo_contracts::model::Task;

use super::ListState;
use crate::ui::{Ctx, Out};

/// The Inbox's note under the header (`inbox-view.tsx`).
pub const INBOX_NOTE: &str =
    "Only you see your Inbox. File a task into a project or assign it, and it moves.";

/// A name's first word ("Ana Kowalska" → "Ana").
pub fn first_name(name: &str) -> Option<String> {
    name.split_whitespace().next().map(str::to_string)
}

/// A date field as seconds (a timestamp, or a bare day at its start).
fn seconds(s: Option<&str>) -> Option<i64> {
    let s = s?;
    if let Ok(t) = s.parse::<jiff::Timestamp>() {
        return Some(t.as_second());
    }
    let d: jiff::civil::Date = s.get(..10)?.parse().ok()?;
    d.at(0, 0, 0, 0)
        .to_zoned_datetime(jiff::tz::TimeZone::UTC)
        .ok()
        .map(|z| z.timestamp().as_second())
}

/// My tasks' own order (`orderMyTasks`): by the row's date (earliest first, none last), then
/// priority (high to none); a task waiting on someone sinks to the end. Stable.
pub fn order_my_tasks(tasks: &mut [Arc<Task>], waiting: &dyn Fn(&str) -> bool) {
    tasks.sort_by_key(|t| my_tasks_key(t, waiting));
}

/// Where a task sorts in My tasks without a Display (`order_my_tasks` sorts by it, stable):
/// waiting last, then the sooner of its day and due, then priority.
pub fn my_tasks_key(t: &Task, waiting: &dyn Fn(&str) -> bool) -> (bool, i64, u8) {
    use moduo_contracts::vocab::PriorityLevel;
    let at = |t: &Task| {
        let s = seconds(t.scheduled_at.as_deref());
        let d = seconds(t.due_date.as_deref());
        match (s, d) {
            (Some(s), Some(d)) => Some(if d / 86_400 < s / 86_400 { d } else { s }),
            (s, d) => s.or(d),
        }
        .unwrap_or(i64::MAX)
    };
    let rank = |t: &Task| match t.priority {
        Some(PriorityLevel::High) => 0,
        Some(PriorityLevel::Medium) => 1,
        Some(PriorityLevel::Low) => 2,
        None => 3,
    };
    (waiting(&t.id), at(t), rank(t))
}

impl ListState {
    /// "N completed · Show" / "Hide": lists what Display hides, until the place changes.
    pub fn toggle_done_shown(&mut self, ctx: &Ctx) {
        self.done_shown = !self.done_shown;
        self.rebuild(ctx);
    }

    pub fn done_shown(&self) -> bool {
        self.done_shown
    }

    /// "+ Add section": the project panel opens its name field for this project.
    pub fn add_section(&mut self, ctx: &Ctx, out: &mut Out) {
        if *ctx.can_edit && self.adds_section {
            out.request(crate::ui::UiRequest::StartAddSection);
        }
    }

    /// The quiet note under the header (the Inbox's).
    pub fn note(&self) -> Option<&'static str> {
        (self.place == "inbox").then_some(INBOX_NOTE)
    }
}
