//! Up next's facts (`focus-up-next.tsx` :39; old `focus_up_next.rs`): "Up next · 4 · ~1h", then
//! numbered rows with a project line where the project changes. Pure: the drawing lays them out
//! (a row's ▶ and ✕ show on hover and send `FocusState::promote` / `remove`).

use std::sync::Arc;

use std::collections::HashSet;

use moduo_contracts::model::Task;
use moduo_tasks_core::focus::{up_next_lines, up_next_summary, UpNextLine};
use moduo_tasks_store::store::Snapshot;

use super::card::{project_color, project_name, title_of};
use crate::words::format_duration;

/// Said under the Now card when nothing else is lined up.
pub const LAST_ONE: &str = "Last one. Nothing else is lined up.";

/// One line of Up next.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum UpNextRow {
    /// A project line where the project changes. `key`: its element key (`focus-divider-<id>`,
    /// with the line's index when a project comes back).
    Divider {
        key: String,
        project_id: String,
        name: String,
        color: Option<String>,
    },
    /// A numbered task row (`focus-next-<id>`).
    Task {
        id: String,
        number: usize,
        title: String,
        files: usize,
        /// "~30m" when it has an estimate.
        estimate: Option<String>,
    },
}

/// "Up next · 4 · ~1h" (the header's words and its findable label).
pub fn up_next_label(rest: &[Arc<Task>]) -> String {
    format!("Up next {}", up_next_summary(rest))
}

/// Up next's lines, in order.
pub fn up_next_rows(rest: &[Arc<Task>], s: &Snapshot) -> Vec<UpNextRow> {
    let mut seen: HashSet<String> = HashSet::new();
    up_next_lines(rest, None)
        .into_iter()
        .enumerate()
        .filter_map(|(i, line)| match line {
            UpNextLine::Divider { project_id, .. } => {
                let key = if seen.insert(project_id.clone()) {
                    format!("focus-divider-{project_id}")
                } else {
                    format!("focus-divider-{project_id}-{i}")
                };
                Some(UpNextRow::Divider {
                    key,
                    name: project_name(s, &project_id),
                    color: project_color(s, &project_id),
                    project_id,
                })
            }
            UpNextLine::Task { task, number, .. } => Some(UpNextRow::Task {
                id: task.id.clone(),
                number,
                title: title_of(&task),
                files: s.attachment_counts.get(&task.id).copied().unwrap_or(0),
                estimate: moduo_tasks_core::estimate_of(&task)
                    .filter(|e| *e > 0)
                    .map(|m| format!("~{}", format_duration(m))),
            }),
            UpNextLine::Meeting { .. } => None,
        })
        .collect()
}
