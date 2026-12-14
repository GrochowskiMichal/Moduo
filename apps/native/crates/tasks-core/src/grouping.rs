//! The List's groups (`helpers.ts` `groupTasks`, `groupKeyFor`, `dateGroupOf`, `dateGroupLabel`):
//! sort first, then group, so each group keeps the order; every task is in exactly one group.
//!
//! The traps this file exists for:
//!   - **No grouping is `GroupBy::None`**, and Section with no sections yet is the plain list too
//!     (one group keyed "all"), or a drop writes a section called "all" (`tasks-ui.md`).
//!   - **The Date groups are rolling** (Earlier · Today · Tomorrow · five day names · Later · No
//!     date): calendar days in the person's zone, never through UTC.
//!   - **A task's group is its own field**, never its parent's.

use std::sync::Arc;

use std::collections::HashMap;

use jiff::civil::Date;
use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime as Zoned};
use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::PriorityLevel;

use crate::helpers::GroupBy;
use crate::statuses::{status_group_key, status_group_of, status_key_of, StatusKey};

/// One group: its key, its header, its tasks in order.
#[derive(Clone, Debug, PartialEq)]
pub struct TaskGroup {
    pub key: String,
    pub label: String,
    pub tasks: Vec<Arc<Task>>,
}

/// What the groups are named and ordered by.
#[derive(Clone, Debug, Default)]
pub struct GroupContext {
    /// Project names by id (Project grouping).
    pub bucket_names: HashMap<String, String>,
    /// The project's sections: id, name, position.
    pub sections: Vec<(String, String, f64)>,
    /// The workspace's teams: id, name.
    pub teams: Vec<(String, String)>,
    /// Project groups follow the rail (Inbox first).
    pub bucket_order: Vec<String>,
    /// Members in picker order (me first): user id, name.
    pub assignees: Vec<(String, String)>,
    /// One project's own statuses (Status grouping inside it).
    pub statuses: Vec<ProjectStatus>,
    /// Now, in the person's zone (the Date groups).
    pub now: Option<Zoned>,
}

const NO_KEY: &str = "none";

/// The Date groups, in order.
pub const DATE_GROUPS: [&str; 10] = [
    "earlier", "today", "tomorrow", "day2", "day3", "day4", "day5", "day6", "later", "none",
];

fn day_of(iso: &Option<String>, tz: &TimeZone) -> Option<Date> {
    let s = iso.as_deref().filter(|s| !s.is_empty())?;
    s.parse::<Timestamp>()
        .ok()
        .map(|t| t.to_zoned_datetime(tz.clone()).date())
}

fn offset(day: Date, today: Date) -> i64 {
    (day - today).get_days() as i64
}

/// The day a task's row date stands for: its scheduled time or its due date, whichever comes first.
pub fn row_day_of(task: &Task, tz: &TimeZone) -> Option<Date> {
    let scheduled = day_of(&task.scheduled_at, tz);
    let due = day_of(&task.due_date, tz);
    match (scheduled, due) {
        (Some(s), Some(d)) => Some(if d < s { d } else { s }),
        (s, d) => s.or(d),
    }
}

/// A task's Date group (`dateGroupOf`).
pub fn date_group_of(task: &Task, now: &Zoned) -> &'static str {
    let Some(day) = row_day_of(task, now.time_zone()) else {
        return "none";
    };
    match offset(day, now.date()) {
        o if o < 0 => "earlier",
        0 => "today",
        1 => "tomorrow",
        o @ 2..=6 => DATE_GROUPS[o as usize + 1],
        _ => "later",
    }
}

/// A Date group's header (`dateGroupLabel`): "Earlier", "Today", "Thursday", "No date".
pub fn date_group_label(group: &str, now: &Zoned) -> String {
    match group {
        "earlier" => "Earlier".into(),
        "today" => "Today".into(),
        "tomorrow" => "Tomorrow".into(),
        "later" => "Later".into(),
        "none" => "No date".into(),
        g => {
            let n: i64 = g.trim_start_matches("day").parse().unwrap_or(0);
            let day = now
                .date()
                .checked_add(jiff::Span::new().days(n))
                .unwrap_or(now.date());
            day.strftime("%A").to_string()
        }
    }
}

fn priority_key(p: Option<PriorityLevel>) -> &'static str {
    match p {
        Some(PriorityLevel::High) => "high",
        Some(PriorityLevel::Medium) => "medium",
        Some(PriorityLevel::Low) => "low",
        None => "unset",
    }
}

fn inner(v: &Option<Option<String>>) -> Option<&str> {
    v.as_ref()
        .and_then(|x| x.as_deref())
        .filter(|s| !s.is_empty())
}

/// The group a task falls in under `by` (`groupKeyFor`).
pub fn group_key_for(task: &Task, by: GroupBy, now: &Zoned, statuses: &[ProjectStatus]) -> String {
    match by {
        GroupBy::Status if !statuses.is_empty() => status_group_key(task, statuses),
        GroupBy::Status => status_key_of(task).as_str().to_string(),
        GroupBy::Bucket => task.bucket_id.clone(),
        GroupBy::Assignee => task.assignee_id.clone().unwrap_or_else(|| NO_KEY.into()),
        GroupBy::Priority => priority_key(task.priority).into(),
        GroupBy::Date => date_group_of(task, now).into(),
        GroupBy::Section => inner(&task.section_id).unwrap_or(NO_KEY).into(),
        GroupBy::Team => inner(&task.team_id).unwrap_or(NO_KEY).into(),
        GroupBy::None => "all".into(),
    }
}

const STATUS_ORDER: [StatusKey; 5] = [
    StatusKey::InProgress,
    StatusKey::Todo,
    StatusKey::Done,
    StatusKey::Archived,
    StatusKey::Backlog,
];

fn ordered_keys(by: GroupBy, keys: &[String], ctx: &GroupContext) -> Vec<String> {
    let present = |k: &str| keys.iter().any(|x| x == k);
    let rest = |known: &[String]| -> Vec<String> {
        keys.iter()
            .filter(|k| k.as_str() != NO_KEY && !known.contains(k))
            .cloned()
            .collect()
    };
    let none_tail = || -> Vec<String> {
        if present(NO_KEY) {
            vec![NO_KEY.into()]
        } else {
            vec![]
        }
    };
    match by {
        GroupBy::Status => {
            let rank = |k: &str| {
                status_group_of(k, &ctx.statuses)
                    .and_then(|g| STATUS_ORDER.iter().position(|s| *s == g.key))
                    .unwrap_or(STATUS_ORDER.len())
            };
            let pos = |k: &str| {
                ctx.statuses
                    .iter()
                    .find(|s| s.id == k)
                    .map_or(-1.0, |s| s.position)
            };
            let mut v = keys.to_vec();
            v.sort_by(|a, b| {
                rank(a).cmp(&rank(b)).then(
                    pos(a)
                        .partial_cmp(&pos(b))
                        .unwrap_or(std::cmp::Ordering::Equal),
                )
            });
            v
        }
        GroupBy::Priority => ["high", "medium", "low", "unset"]
            .iter()
            .filter(|k| present(k))
            .map(|k| k.to_string())
            .collect(),
        GroupBy::Bucket => {
            let mut v: Vec<String> = ctx
                .bucket_order
                .iter()
                .filter(|id| present(id))
                .cloned()
                .collect();
            v.extend(
                keys.iter()
                    .filter(|k| !ctx.bucket_order.contains(k))
                    .cloned(),
            );
            v
        }
        GroupBy::Assignee => {
            let known: Vec<String> = ctx
                .assignees
                .iter()
                .map(|(id, _)| id.clone())
                .filter(|id| present(id))
                .collect();
            [known.clone(), rest(&known), none_tail()].concat()
        }
        GroupBy::Date => DATE_GROUPS
            .iter()
            .filter(|g| present(g))
            .map(|g| g.to_string())
            .collect(),
        GroupBy::Section => {
            let mut s = ctx.sections.clone();
            s.sort_by(|a, b| a.2.partial_cmp(&b.2).unwrap_or(std::cmp::Ordering::Equal));
            let known: Vec<String> = s
                .into_iter()
                .map(|x| x.0)
                .filter(|id| present(id))
                .collect();
            [none_tail(), known.clone(), rest(&known)].concat()
        }
        GroupBy::Team => {
            let mut t = ctx.teams.clone();
            t.sort_by(|a, b| a.1.cmp(&b.1));
            let known: Vec<String> = t
                .into_iter()
                .map(|x| x.0)
                .filter(|id| present(id))
                .collect();
            [known.clone(), rest(&known), none_tail()].concat()
        }
        GroupBy::None => keys.to_vec(),
    }
}

fn label_of(by: GroupBy, key: &str, ctx: &GroupContext, now: &Zoned) -> String {
    match by {
        GroupBy::Status => status_group_of(key, &ctx.statuses)
            .map(|g| {
                g.status
                    .map_or_else(|| g.key.label().to_string(), |s| s.name)
            })
            .unwrap_or_else(|| key.to_string()),
        GroupBy::Bucket => ctx
            .bucket_names
            .get(key)
            .cloned()
            .unwrap_or_else(|| key.to_string()),
        GroupBy::Priority => match key {
            "high" => "High priority",
            "medium" => "Medium priority",
            "low" => "Low priority",
            _ => "Unset",
        }
        .into(),
        GroupBy::Assignee if key == NO_KEY => "Unassigned".into(),
        GroupBy::Assignee => ctx
            .assignees
            .iter()
            .find(|(id, _)| id == key)
            .map_or_else(|| "Former member".into(), |(_, n)| n.clone()),
        GroupBy::Date => date_group_label(key, now),
        GroupBy::Section if key == NO_KEY => "No section".into(),
        GroupBy::Section => ctx
            .sections
            .iter()
            .find(|s| s.0 == key)
            .map_or_else(|| "Deleted section".into(), |s| s.1.clone()),
        GroupBy::Team if key == NO_KEY => "No team".into(),
        GroupBy::Team => ctx
            .teams
            .iter()
            .find(|t| t.0 == key)
            .map_or_else(|| "Former team".into(), |t| t.1.clone()),
        GroupBy::None => String::new(),
    }
}

/// Partition tasks into ordered, labelled groups (`groupTasks`).
pub fn group_tasks(tasks: &[Arc<Task>], by: GroupBy, ctx: &GroupContext) -> Vec<TaskGroup> {
    if by == GroupBy::None || (by == GroupBy::Section && ctx.sections.is_empty()) {
        return vec![TaskGroup {
            key: "all".into(),
            label: String::new(),
            tasks: tasks.to_vec(),
        }];
    }
    let now = ctx.now.clone().unwrap_or_else(Zoned::now);
    let mut order: Vec<String> = Vec::new();
    let mut map: HashMap<String, Vec<Arc<Task>>> = HashMap::new();
    for t in tasks {
        let key = group_key_for(t, by, &now, &ctx.statuses);
        map.entry(key.clone())
            .or_insert_with(|| {
                order.push(key.clone());
                Vec::new()
            })
            .push(t.clone());
    }
    ordered_keys(by, &order, ctx)
        .into_iter()
        .map(|key| TaskGroup {
            label: label_of(by, &key, ctx, &now),
            tasks: map.remove(&key).unwrap_or_default(),
            key,
        })
        .collect()
}
