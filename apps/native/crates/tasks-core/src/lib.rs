//! The Tasks model (`apps/app/src/features/tasks/model.ts`, specs/native-tasks.md NT-2): the
//! domain types from `moduo_contracts::model` and the rules on them. No GPUI: plain `cargo test`.

pub mod activity;
pub mod agent_mark;
pub mod board;
pub mod bulk;
pub mod capture_parser;
pub mod change;
pub mod check_off;
mod dates;
pub mod deep_link;
pub mod derived;
pub mod description;
pub mod display;
pub mod drops;
pub mod feed;
pub mod filters;
pub mod focus;
pub mod folds;
pub mod grouping;
mod helpers;
pub mod importers;
pub mod inbox;
pub mod index;
pub mod list_export;
pub mod live_order;
pub mod memo;
pub mod onboarding;
pub mod order;
pub mod place;
pub mod plan_state;
pub mod positions;
pub mod project_order;
pub mod queue;
pub mod recurrence;
pub mod reorder;
pub mod repeat;
pub mod repeat_history;
pub mod search;
pub mod selection;
pub mod sidebar;
pub mod statuses;
pub mod subtask_order;
pub mod subtasks;
pub mod table;
pub mod time_report;
pub mod timeline;
pub mod trash;
pub mod upcoming;
pub mod views;
pub mod write_plan;

pub use helpers::{make_task, show_bucket_pill, spans_projects, GroupBy, NewTask};

use jiff::tz::TimeZone;
use jiff::Timestamp;

pub use moduo_contracts::model::*;
pub use moduo_contracts::task_rows::{due_on_to_local_instant, local_day_of};

/// Name of the reserved system Inbox bucket.
pub const INBOX_BUCKET_NAME: &str = "Inbox";
/// What a task's project reads when you can't see that project (TV-P0).
pub const PRIVATE_PROJECT_LABEL: &str = "Private project";
/// Days a deleted task, project or file stays restorable.
pub const TRASH_DAYS: i64 = 30;

/// A task shown before the server has it (a `tmp-` id).
pub fn is_unsaved_task_id(id: &str) -> bool {
    id.starts_with("tmp-")
}

/// A task's estimate in minutes (`estimateOf`).
pub fn estimate_of(task: &Task) -> Option<i64> {
    task.estimate()
}

/// Open: To do or In progress (Backlog is parked).
pub fn is_open_task(task: &Task) -> bool {
    task.category().is_open()
}

/// Drifted (`isDrifted`): an open task whose scheduled time has passed. Backlog never drifts.
pub fn is_drifted(task: &Task, now: Timestamp) -> bool {
    if !is_open_task(task) {
        return false;
    }
    task.scheduled_at
        .as_deref()
        .and_then(|s| s.parse::<Timestamp>().ok())
        .is_some_and(|at| at < now)
}

/// Late (`isLate`): an open task whose due day is before `today` (YYYY-MM-DD in `tz`).
pub fn is_late(task: &Task, today: &str, tz: &TimeZone) -> bool {
    if !is_open_task(task) {
        return false;
    }
    let day = task
        .due_on
        .clone()
        .or_else(|| local_day_of(task.due_date.as_deref(), tz));
    day.is_some_and(|d| d.as_str() < today)
}

/// Who a task's attention goes to (`taskAttentionUserId`): its assignee, else a known creator.
pub fn task_attention_user_id(task: &Task) -> Option<&str> {
    if let Some(a) = task.assignee_id.as_deref().filter(|a| !a.is_empty()) {
        return Some(a);
    }
    if task.creator_unknown || task.creator_id.is_empty() {
        return None;
    }
    Some(&task.creator_id)
}
