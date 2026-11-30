//! Recently deleted (`trash.ts`, TV-U6, REPLAN 78 + 98): what the list shows, and its words
//! (`recently-deleted-view.tsx` `trashEntryMeta`, `trashLeftLabel`, the Delete forever question).
//! Pure.
//!
//! The traps this file exists for:
//!   - **A project is one entry** with the finished tasks deleted with it (they share its batch and
//!     come back with it); the open ones its delete sent to Inboxes are counted on it.
//!   - **Entries leave the list when their 30 days are up** (the daily purge then removes them).

use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::vocab::LabelColor;
use serde_json::Value;

use crate::sidebar::bucket_dot_color;
use crate::TRASH_DAYS;

const DAY_MS: i64 = 86_400_000;

/// A deleted project as Recently deleted reads it (`TrashedBucket`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TrashedBucket {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    pub deleted_at: Option<String>,
    pub batch_id: Option<String>,
    pub moved_task_ids: Vec<String>,
}

/// A deleted task (`TrashedTask`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TrashedTask {
    pub id: String,
    pub title: String,
    pub bucket_id: String,
    pub deleted_at: Option<String>,
    pub batch_id: Option<String>,
}

/// What `listTrash` answers (`TasksTrash`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TasksTrash {
    pub buckets: Vec<TrashedBucket>,
    pub tasks: Vec<TrashedTask>,
}

/// What a Restore or a Delete forever names (`TrashTarget.kind`; the ops' `p_entity_type`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum TrashKind {
    Bucket,
    Task,
}

impl TrashKind {
    pub fn as_str(self) -> &'static str {
        match self {
            TrashKind::Bucket => "bucket",
            TrashKind::Task => "task",
        }
    }
}

/// One row of Recently deleted.
#[derive(Clone, Debug, PartialEq)]
pub enum TrashEntry {
    Bucket {
        id: String,
        name: String,
        color: LabelColor,
        deleted_at: String,
        /// Finished tasks deleted together with it (they come back with a Restore).
        deleted_tasks: usize,
        /// Open tasks its delete sent to Inboxes.
        moved_tasks: usize,
    },
    Task {
        id: String,
        title: String,
        deleted_at: String,
        /// The project it was in, when it still has a name to show.
        bucket_name: Option<String>,
    },
}

impl TrashEntry {
    pub fn kind(&self) -> TrashKind {
        match self {
            TrashEntry::Bucket { .. } => TrashKind::Bucket,
            TrashEntry::Task { .. } => TrashKind::Task,
        }
    }
    pub fn id(&self) -> &str {
        match self {
            TrashEntry::Bucket { id, .. } | TrashEntry::Task { id, .. } => id,
        }
    }
    /// Its name or title.
    pub fn label(&self) -> &str {
        match self {
            TrashEntry::Bucket { name, .. } => name,
            TrashEntry::Task { title, .. } => title,
        }
    }
    pub fn deleted_at(&self) -> &str {
        match self {
            TrashEntry::Bucket { deleted_at, .. } | TrashEntry::Task { deleted_at, .. } => {
                deleted_at
            }
        }
    }
}

fn ms(iso: &str) -> Option<i64> {
    iso.parse::<Timestamp>().ok().map(|t| t.as_millisecond())
}

/// Whole days left before the purge; 0 on the last day.
pub fn trash_days_left(deleted_at: &str, now: Timestamp) -> i64 {
    let Some(at) = ms(deleted_at) else { return 0 };
    let left = at + TRASH_DAYS * DAY_MS - now.as_millisecond();
    left.div_euclid(DAY_MS).max(0)
}

/// "Deleted today" / "Deleted yesterday" / "Deleted 3 days ago", in local days.
pub fn trash_age_label(deleted_at: &str, now: Timestamp, tz: &TimeZone) -> String {
    let days = deleted_at
        .parse::<Timestamp>()
        .ok()
        .and_then(|at| {
            let from = at.to_zoned_datetime(tz.clone()).date();
            let to = now.to_zoned_datetime(tz.clone()).date();
            from.until(to).ok().map(|s| i64::from(s.get_days()))
        })
        .unwrap_or(0);
    match days {
        d if d <= 0 => "Deleted today".into(),
        1 => "Deleted yesterday".into(),
        d => format!("Deleted {d} days ago"),
    }
}

/// The list, newest first. `bucket_name` names a live bucket (a task deleted on its own shows
/// where it was); deleted buckets name themselves. None (not read yet) lists nothing.
pub fn trash_entries(
    trash: Option<&TasksTrash>,
    bucket_name: impl Fn(&str) -> Option<String>,
    now: Timestamp,
) -> Vec<TrashEntry> {
    let Some(trash) = trash else {
        return Vec::new();
    };
    let cutoff = now.as_millisecond() - TRASH_DAYS * DAY_MS;
    let fresh = |iso: &Option<String>| iso.as_deref().and_then(ms).is_some_and(|t| t > cutoff);
    let mut batches: std::collections::HashMap<&str, usize> = Default::default();
    let mut deleted_names: std::collections::HashMap<&str, &str> = Default::default();
    for b in &trash.buckets {
        if let Some(batch) = b.batch_id.as_deref() {
            batches.insert(batch, 0);
        }
        deleted_names.insert(&b.id, &b.name);
    }
    let mut out = Vec::new();
    for t in &trash.tasks {
        if !fresh(&t.deleted_at) {
            continue;
        }
        if let Some(n) = t.batch_id.as_deref().and_then(|b| batches.get_mut(b)) {
            *n += 1;
            continue;
        }
        let title = t.title.trim();
        out.push(TrashEntry::Task {
            id: t.id.clone(),
            title: if title.is_empty() {
                "Untitled".into()
            } else {
                title.into()
            },
            deleted_at: t.deleted_at.clone().unwrap_or_default(),
            bucket_name: bucket_name(&t.bucket_id).or_else(|| {
                deleted_names
                    .get(t.bucket_id.as_str())
                    .map(|s| s.to_string())
            }),
        });
    }
    for b in &trash.buckets {
        if !fresh(&b.deleted_at) {
            continue;
        }
        out.push(TrashEntry::Bucket {
            id: b.id.clone(),
            name: b.name.clone(),
            color: bucket_dot_color(b.color.as_deref()),
            deleted_at: b.deleted_at.clone().unwrap_or_default(),
            deleted_tasks: b
                .batch_id
                .as_deref()
                .and_then(|x| batches.get(x).copied())
                .unwrap_or(0),
            moved_tasks: b.moved_task_ids.len(),
        });
    }
    out.sort_by(|a, b| {
        ms(b.deleted_at())
            .cmp(&ms(a.deleted_at()))
            .then_with(|| a.label().to_lowercase().cmp(&b.label().to_lowercase()))
    });
    out
}

/// The deleted rows as the server answers them (`trashFromRows`): a system bucket never lists.
pub fn trash_from_rows(buckets: &[Value], tasks: &[Value]) -> TasksTrash {
    let s = |r: &Value, k: &str| r.get(k).and_then(Value::as_str).map(str::to_string);
    TasksTrash {
        buckets: buckets
            .iter()
            .filter(|r| !r.get("is_system").and_then(Value::as_bool).unwrap_or(false))
            .filter_map(|r| {
                Some(TrashedBucket {
                    id: s(r, "id")?,
                    name: s(r, "name").unwrap_or_default(),
                    color: s(r, "color"),
                    deleted_at: s(r, "deleted_at"),
                    batch_id: s(r, "deleted_batch_id"),
                    moved_task_ids: r
                        .get("trash_moved_task_ids")
                        .and_then(Value::as_array)
                        .map(|a| {
                            a.iter()
                                .filter_map(|v| v.as_str().map(str::to_string))
                                .collect()
                        })
                        .unwrap_or_default(),
                })
            })
            .collect(),
        tasks: tasks
            .iter()
            .filter_map(|r| {
                Some(TrashedTask {
                    id: s(r, "id")?,
                    title: s(r, "title").unwrap_or_default(),
                    bucket_id: s(r, "bucket_id").unwrap_or_default(),
                    deleted_at: s(r, "deleted_at"),
                    batch_id: s(r, "deleted_batch_id"),
                })
            })
            .collect(),
    }
}

/// The quiet line under an entry (`trashEntryMeta`).
pub fn trash_entry_meta(entry: &TrashEntry) -> String {
    let n = |c: usize| {
        if c == 1 {
            "1 task".to_string()
        } else {
            format!("{c} tasks")
        }
    };
    match entry {
        TrashEntry::Task { bucket_name, .. } => match bucket_name {
            Some(b) => format!("Task · {b}"),
            None => "Task".into(),
        },
        TrashEntry::Bucket {
            deleted_tasks,
            moved_tasks,
            ..
        } => {
            let mut parts = vec!["Project".to_string()];
            if *deleted_tasks > 0 {
                parts.push(format!("{} deleted with it", n(*deleted_tasks)));
            }
            if *moved_tasks > 0 {
                parts.push(format!("{} sent to Inboxes", n(*moved_tasks)));
            }
            parts.join(" · ")
        }
    }
}

/// "27 days left", "1 day left", "Last day" (`trashLeftLabel`).
pub fn trash_left_label(deleted_at: &str, now: Timestamp) -> String {
    match trash_days_left(deleted_at, now) {
        0 => "Last day".into(),
        1 => "1 day left".into(),
        d => format!("{d} days left"),
    }
}

/// Delete forever's question: its title and description (`DeleteForeverDialog`).
pub fn delete_forever_words(entry: &TrashEntry) -> (String, String) {
    let title = format!("Delete “{}” forever?", entry.label());
    let (what, moved) = match entry {
        TrashEntry::Bucket {
            deleted_tasks,
            moved_tasks,
            ..
        } => (
            match deleted_tasks {
                0 => "It’s".to_string(),
                1 => "It and the task deleted with it are".to_string(),
                n => format!("It and the {n} tasks deleted with it are"),
            },
            *moved_tasks > 0,
        ),
        TrashEntry::Task { .. } => ("It’s".to_string(), false),
    };
    let mut description = format!("{what} deleted now, files included. This can’t be undone.");
    if moved {
        description.push_str(" The tasks it sent to Inboxes stay there.");
    }
    (title, description)
}
