//! The Now card's facts (`focus-now-card.tsx` :126-330; old `focus_card.rs`): the quiet line's
//! words, the subtasks and their progress, whether the description folds. Pure: the drawing lays
//! them out.

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{PriorityLevel, TaskStatus};
use moduo_tasks_store::store::Snapshot;

use crate::words::Clock;

/// A task's title, or "Untitled".
pub fn title_of(t: &Task) -> String {
    if t.title.is_empty() {
        "Untitled".into()
    } else {
        t.title.clone()
    }
}

/// A project's name, or "Private project" for one this person can't see.
pub fn project_name(s: &Snapshot, bucket_id: &str) -> String {
    s.buckets
        .iter()
        .find(|b| b.id == bucket_id)
        .map_or_else(|| "Private project".to_string(), |b| b.name.clone())
}

/// A project's colour name (the dot), when it has one.
pub fn project_color(s: &Snapshot, bucket_id: &str) -> Option<String> {
    s.buckets
        .iter()
        .find(|b| b.id == bucket_id)
        .and_then(|b| b.color.clone())
}

/// "Mon": the due day in the one grammar (`formatDay`).
pub fn due_word(t: &Task, clock: &Clock) -> Option<String> {
    let tz = clock.now.time_zone().clone();
    let day = match t.due_date.as_deref() {
        Some(d) => d
            .parse::<jiff::Timestamp>()
            .ok()?
            .to_zoned_datetime(tz)
            .date(),
        None => t.due_on.as_deref()?.parse::<jiff::civil::Date>().ok()?,
    };
    Some(moduo_ui::dates::format_day(day, clock.now.date()))
}

/// The quiet line, part by part: what the drawing shows between its separators.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MetaLine {
    pub project_id: String,
    pub project: String,
    /// The parent's title, else the section's name (after "›").
    pub under: Option<String>,
    /// "Due Mon".
    pub due: Option<String>,
    pub files: usize,
    pub high_priority: bool,
}

impl MetaLine {
    /// The words, as the line reads aloud: "Website · Due Mon · 2 files · High priority".
    pub fn words(&self) -> String {
        let mut words = vec![self.project.clone()];
        words.extend(self.under.clone());
        words.extend(self.due.clone());
        if self.files > 0 {
            words.push(format!("{} {}", self.files, files_word(self.files)));
        }
        if self.high_priority {
            words.push("High priority".into());
        }
        words.join(" · ")
    }
}

/// "file" or "files".
pub fn files_word(n: usize) -> &'static str {
    if n == 1 {
        "file"
    } else {
        "files"
    }
}

/// The Now card's quiet line: project › section or parent · Due · files, the priority when high.
pub fn meta_line(t: &Task, s: &Snapshot, clock: &Clock) -> MetaLine {
    let parent = t
        .parent_id
        .as_deref()
        .and_then(|p| s.tasks.iter().find(|x| x.id == p));
    let section = if parent.is_none() {
        t.section_id.clone().flatten().and_then(|id| {
            s.sections
                .iter()
                .find(|x| x.id == id && x.project_id == t.bucket_id)
                .map(|x| x.name.clone())
        })
    } else {
        None
    };
    MetaLine {
        project_id: t.bucket_id.clone(),
        project: project_name(s, &t.bucket_id),
        under: parent.map(|p| title_of(p)).or(section),
        due: due_word(t, clock).map(|d| format!("Due {d}")),
        files: s.attachment_counts.get(&t.id).copied().unwrap_or(0),
        high_priority: t.priority == Some(PriorityLevel::High),
    }
}

/// The Now card's subtasks, in their order.
pub fn subtasks_of(s: &Snapshot, parent: &str) -> Vec<Arc<Task>> {
    let mut subs: Vec<Arc<Task>> = s
        .tasks
        .iter()
        .filter(|t| t.parent_id.as_deref() == Some(parent) && t.deleted_at.is_none())
        .cloned()
        .collect();
    subs.sort_by(|a, b| a.position.cmp(&b.position).then_with(|| a.id.cmp(&b.id)));
    subs
}

/// "1/3": done of all.
pub fn subtask_progress(subs: &[Arc<Task>]) -> String {
    let done = subs.iter().filter(|t| t.status == TaskStatus::Done).count();
    format!("{done}/{}", subs.len())
}

/// Characters a description line holds at the card's measure.
pub const LINE_CHARS: usize = 90;

/// What the description takes at the card's measure: (lines, blocks). The drawing folds it past
/// `max-h-36` when `lines × line height + (blocks − 1) × sp(2)` is taller (`FoldedDescription`).
pub fn description_extent(description: &str) -> (usize, usize) {
    let lines: Vec<&str> = description
        .split('\n')
        .filter(|l| !l.trim().is_empty())
        .collect();
    let rows = lines
        .iter()
        .map(|l| l.chars().count().div_ceil(LINE_CHARS).max(1))
        .sum();
    (rows, lines.len())
}

/// "Show more" or "Show less".
pub fn fold_label(expanded: bool) -> &'static str {
    if expanded {
        "Show less"
    } else {
        "Show more"
    }
}
