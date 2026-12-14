//! The pane's one feed (`feed.ts`): comments and the quiet activity trail in one list, oldest first,
//! led by the task's creation. One person's changes within ten minutes merge into one line; a run
//! of changes between two comments folds once it has more than two rows; the run after the last
//! comment shows its latest five. "All · Comments" shows everything or the talk only. Pure.

use std::collections::HashSet;

use jiff::Timestamp;
use serde_json::Value;

use crate::activity::{is_trail_entry, ActorType};

#[derive(Clone, Debug, PartialEq)]
pub struct ActivityEntry {
    pub id: String,
    pub op: String,
    pub payload: Value,
    pub actor_type: ActorType,
    pub actor_id: Option<String>,
    pub actor_label: Option<String>,
    pub created_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Comment {
    pub id: String,
    pub body: String,
    pub author_id: Option<String>,
    pub author_label: Option<String>,
    pub created_at: String,
    pub edited_at: Option<String>,
    pub deleted_at: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum FeedItem {
    Created {
        id: String,
        at: String,
        actor_id: Option<String>,
    },
    Activity(ActivityEntry),
    Comment(Comment),
}

impl FeedItem {
    pub fn id(&self) -> &str {
        match self {
            FeedItem::Created { id, .. } => id,
            FeedItem::Activity(e) => &e.id,
            FeedItem::Comment(c) => &c.id,
        }
    }

    fn at(&self) -> &str {
        match self {
            FeedItem::Created { at, .. } => at,
            FeedItem::Activity(e) => &e.created_at,
            FeedItem::Comment(c) => &c.created_at,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum FeedRow {
    Line(FeedItem),
    Merged {
        id: String,
        entries: Vec<ActivityEntry>,
    },
    Comment(Comment),
    Fold {
        id: String,
        count: usize,
    },
}

pub const MERGE_WINDOW_MS: i64 = 10 * 60 * 1000;
pub const RUN_FOLD_AT: usize = 2;
pub const TAIL_VISIBLE: usize = 5;

fn ms(iso: &str) -> i64 {
    iso.parse::<Timestamp>().map_or(0, |t| t.as_millisecond())
}

/// The task's feed, oldest first, led by its creation (`buildTaskFeed`).
pub fn build_task_feed(
    task_id: &str,
    created_at: &str,
    creator: Option<&str>,
    activity: &[ActivityEntry],
    comments: &[Comment],
) -> Vec<FeedItem> {
    let create = activity.iter().find(|e| e.op == "tasks.create");
    let mut items: Vec<FeedItem> = activity
        .iter()
        .filter(|e| is_trail_entry(&e.op) && Some(*e) != create)
        .cloned()
        .map(FeedItem::Activity)
        .chain(
            comments
                .iter()
                .filter(|c| c.deleted_at.is_none())
                .cloned()
                .map(FeedItem::Comment),
        )
        .collect();
    items.sort_by(|a, b| ms(a.at()).cmp(&ms(b.at())).then(a.id().cmp(b.id())));
    let first = match create {
        Some(e) => FeedItem::Activity(e.clone()),
        None => FeedItem::Created {
            id: format!("created:{task_id}"),
            at: created_at.into(),
            actor_id: creator.map(String::from),
        },
    };
    std::iter::once(first).chain(items).collect()
}

fn field_word(f: &str) -> String {
    match f {
        "bucket_id" => "project",
        "parent_id" => "parent",
        "due_date" | "due_on" | "due_time" => "due",
        "scheduled_at" => "scheduled time",
        "duration_minutes" | "estimate_minutes" => "estimate",
        "recurrence" => "repeat",
        "energy_level" => "energy",
        "section_id" => "section",
        "team_id" => "team",
        other => other,
    }
    .to_string()
}

/// The short name a change goes by in a merged line, or None when it never merges.
pub fn change_word(e: &ActivityEntry) -> Option<String> {
    match e.op.as_str() {
        "tasks.update" => {
            let words: Vec<String> = e
                .payload
                .get("fields")
                .and_then(|f| f.as_array())
                .map(|a| {
                    a.iter()
                        .filter_map(|x| x.as_str())
                        .map(field_word)
                        .collect()
                })
                .unwrap_or_default();
            (!words.is_empty()).then(|| words.join(", "))
        }
        "tasks.set_status" => Some("status".into()),
        "tasks.assigned" => Some("assignee".into()),
        "tasks.reschedule" | "tasks.unschedule" => Some("scheduled time".into()),
        "tasks.session_add" | "tasks.session_move" | "tasks.session_remove" => {
            Some("sessions".into())
        }
        "tasks.waiting_add" | "tasks.waiting_remove" => Some("waiting on".into()),
        "tasks.queue_add" | "tasks.queue_remove" => Some("queue".into()),
        _ => None,
    }
}

/// "changed due, priority and 2 more" (`mergedLine`).
pub fn merged_line(entries: &[ActivityEntry]) -> String {
    let mut words: Vec<String> = Vec::new();
    for e in entries {
        for w in change_word(e).unwrap_or_default().split(", ") {
            if !w.is_empty() && !words.iter().any(|x| x == w) {
                words.push(w.into());
            }
        }
    }
    match words.len() {
        0 => "made changes".into(),
        1 => format!("changed {}", words[0]),
        2 | 3 => format!(
            "changed {} and {}",
            words[..words.len() - 1].join(", "),
            words[words.len() - 1]
        ),
        n => format!("changed {} and {} more", words[..2].join(", "), n - 2),
    }
}

fn actor_key(e: &ActivityEntry) -> String {
    format!(
        "{:?}:{}",
        e.actor_type,
        e.actor_id
            .clone()
            .or(e.actor_label.clone())
            .unwrap_or_default()
    )
}

fn merge_run(items: &[FeedItem]) -> Vec<FeedRow> {
    let mut rows = Vec::new();
    let mut group: Vec<ActivityEntry> = Vec::new();
    let flush = |group: &mut Vec<ActivityEntry>, rows: &mut Vec<FeedRow>| {
        match group.len() {
            0 => {}
            1 => rows.push(FeedRow::Line(FeedItem::Activity(group[0].clone()))),
            _ => rows.push(FeedRow::Merged {
                id: format!("merged:{}", group[0].id),
                entries: group.clone(),
            }),
        }
        group.clear();
    };
    for item in items {
        let FeedItem::Activity(e) = item else {
            flush(&mut group, &mut rows);
            rows.push(FeedRow::Line(item.clone()));
            continue;
        };
        if change_word(e).is_none() {
            flush(&mut group, &mut rows);
            rows.push(FeedRow::Line(item.clone()));
            continue;
        }
        if let Some(first) = group.first() {
            if actor_key(first) != actor_key(e)
                || ms(&e.created_at) - ms(&first.created_at) > MERGE_WINDOW_MS
            {
                flush(&mut group, &mut rows);
            }
        }
        group.push(e.clone());
    }
    flush(&mut group, &mut rows);
    rows
}

fn line_count(r: &FeedRow) -> usize {
    match r {
        FeedRow::Merged { entries, .. } => entries.len(),
        _ => 1,
    }
}

/// The rows the feed draws (`shapeFeed`).
pub fn shape_feed(
    items: &[FeedItem],
    comments_only: bool,
    opened: &HashSet<String>,
) -> Vec<FeedRow> {
    if comments_only {
        return items
            .iter()
            .filter_map(|i| match i {
                FeedItem::Comment(c) => Some(FeedRow::Comment(c.clone())),
                _ => None,
            })
            .collect();
    }
    let mut out = Vec::new();
    let Some((first, rest)) = items.split_first() else {
        return out;
    };
    out.push(FeedRow::Line(first.clone()));
    let mut runs: Vec<(Vec<FeedItem>, Option<Comment>)> = Vec::new();
    let mut changes = Vec::new();
    for item in rest {
        match item {
            FeedItem::Comment(c) => runs.push((std::mem::take(&mut changes), Some(c.clone()))),
            other => changes.push(other.clone()),
        }
    }
    runs.push((changes, None));
    let n = runs.len();
    for (index, (changes, comment)) in runs.into_iter().enumerate() {
        let rows = merge_run(&changes);
        let keep = if index == n - 1 {
            TAIL_VISIBLE
        } else if rows.len() > RUN_FOLD_AT {
            0
        } else {
            rows.len()
        };
        let hidden_len = rows.len().saturating_sub(keep);
        let fold_id = format!(
            "fold:{}",
            rows.first().map_or(index.to_string(), |r| match r {
                FeedRow::Line(i) => i.id().to_string(),
                FeedRow::Merged { id, .. } | FeedRow::Fold { id, .. } => id.clone(),
                FeedRow::Comment(c) => c.id.clone(),
            })
        );
        if hidden_len > 0 && !opened.contains(&fold_id) {
            let count = rows[..hidden_len].iter().map(line_count).sum();
            out.push(FeedRow::Fold { id: fold_id, count });
            out.extend(rows.into_iter().skip(hidden_len));
        } else {
            out.extend(rows);
        }
        if let Some(c) = comment {
            out.push(FeedRow::Comment(c));
        }
    }
    out
}

/// "Show 12 earlier changes" · "Show 1 earlier change".
pub fn fold_label(count: usize) -> String {
    format!(
        "Show {count} earlier {}",
        if count == 1 { "change" } else { "changes" }
    )
}
