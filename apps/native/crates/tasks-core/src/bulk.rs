//! Bulk edits on a selection (`bulk.ts`, tasks-v3 §4, calls 82b and e; TV-U12), pure: a bar
//! action, a key or the panel's "Mixed" editor turns into one `BulkChange`; `plan_bulk` turns it into
//! one write per task (skipping the tasks it wouldn't change), and the commands' `bulk_write` saves
//! them as one store write with one Undo.
//!
//! The traps this file exists for:
//!   - **A task that already has the value is skipped**, so the toast counts what changed.
//!   - **A finished parent brings its open subtasks** (call 87), counted apart and never named.
//!   - **A repeat under a bulk Date moves its occurrence**, its pattern only when asked.

use std::sync::Arc;

use jiff::civil::Date;
use jiff::ZonedDateTime;
use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::task_rows::due_on_to_local_instant;
use moduo_contracts::vocab::{PriorityLevel, TaskStatusCategory};

use crate::dates::format_day;
use crate::order::positions::between_positions;
use crate::repeat::recurrence::{change_pattern_rule, RecurrenceRule};
use crate::statuses::{category_label, StatusKey, StatusTarget};
use crate::write_plan::BulkWrite;

/// Where a bulk Date goes: a day, each task's own date moved by n days, or none.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BulkDate {
    Day(String),
    Shift(i32),
    Clear,
}

/// What a repeat does under a bulk Date: its occurrence, by default.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RepeatChoice {
    #[default]
    One,
    Pattern,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BulkChange {
    /// Finish them (their open subtasks too), or reopen them all when every one is closed.
    Complete,
    Status(StatusTarget),
    Assign(Option<String>),
    Priority(Option<PriorityLevel>),
    Project(String),
    /// A section of `project_id`; None clears the section of every task.
    Section {
        section_id: Option<String>,
        project_id: Option<String>,
    },
    Team(Option<String>),
    Date {
        to: BulkDate,
        repeats: RepeatChoice,
    },
}

pub type NameOf = Box<dyn Fn(&str) -> String>;
pub type NameOfOpt = Box<dyn Fn(Option<&str>) -> String>;

/// Names the toast says, looked up by the page.
pub struct BulkNames {
    pub project: NameOf,
    pub person: NameOf,
    /// A section's name; None: "No section".
    pub section: NameOfOpt,
    /// A team's name; None: "No team".
    pub team: NameOfOpt,
}

/// What the planner looks things up in.
pub struct BulkContext<'a> {
    /// Every task, in position order.
    pub all: &'a [Arc<Task>],
    /// A project's status set.
    pub statuses_for: &'a dyn Fn(&str) -> Vec<ProjectStatus>,
    pub names: BulkNames,
    /// Now, in the person's zone (a day is read there).
    pub now: ZonedDateTime,
}

pub type BulkLabel = Box<dyn Fn(usize, usize) -> String>;

pub struct BulkPlan {
    pub writes: Vec<BulkWrite>,
    /// Tasks the change brought along (a finished parent's open subtasks).
    pub followers: Vec<String>,
    /// What the toast says once `main` selected and `followers` brought along changed.
    pub label: BulkLabel,
}

/// "1 task", "4 tasks".
pub fn tasks_word(n: usize) -> String {
    if n == 1 {
        "1 task".into()
    } else {
        format!("{n} tasks")
    }
}

fn subtasks_word(n: usize) -> String {
    if n == 1 {
        "1 subtask".into()
    } else {
        format!("{n} subtasks")
    }
}

/// A task's due day ("2026-10-13"), or None.
pub fn due_day_of(task: &Task, now: &ZonedDateTime) -> Option<String> {
    task.due_on.clone().or_else(|| {
        crate::dates::day_in(task.due_date.as_deref()?, now.time_zone()).map(|d| d.to_string())
    })
}

fn parse_day(day: &str) -> Option<Date> {
    day.parse().ok()
}

/// A day key `days` after another.
pub fn shift_day_key(day: &str, days: i32) -> String {
    parse_day(day)
        .and_then(|d| d.checked_add(jiff::Span::new().days(days as i64)).ok())
        .map(|d| d.to_string())
        .unwrap_or_else(|| day.to_string())
}

/// "Tomorrow", "Thu", "Oct 30" for a day key.
pub fn day_word_of(day: &str, now: &ZonedDateTime) -> String {
    match parse_day(day) {
        Some(d) => format_day(d, now.date()),
        None => day.to_string(),
    }
}

fn status_key_for(category: TaskStatusCategory) -> StatusKey {
    if category == TaskStatusCategory::Backlog {
        return StatusKey::Backlog;
    }
    StatusKey::parse(category.legacy_status().as_str()).unwrap_or(StatusKey::Todo)
}

fn is_closed(t: &Task) -> bool {
    t.category().is_closed()
}

fn priority_word(p: PriorityLevel) -> &'static str {
    match p.as_str() {
        "low" => "Low priority",
        "medium" => "Medium priority",
        _ => "High priority",
    }
}

/// `count` places at the end of a project, one after another: where tasks moved there land.
pub fn end_positions(
    count: usize,
    bucket_id: &str,
    all: &[Arc<Task>],
    moving: &[String],
) -> Vec<String> {
    let rest: Vec<&Arc<Task>> = all.iter().filter(|t| !moving.contains(&t.id)).collect();
    let last = rest.iter().rposition(|t| t.bucket_id == bucket_id);
    let mut prev = match last {
        Some(i) => Some(rest[i].position.clone()),
        None => rest.last().map(|t| t.position.clone()),
    };
    let next = last
        .and_then(|i| rest.get(i + 1))
        .map(|t| t.position.clone());
    let mut out = Vec::with_capacity(count);
    for _ in 0..count {
        let p = between_positions(prev.as_deref(), next.as_deref());
        prev = Some(p.clone());
        out.push(p);
    }
    out
}

/// `count` places right after `after`, before the next task that isn't moving.
pub fn positions_after(
    after: &str,
    count: usize,
    all: &[Arc<Task>],
    moving: &[String],
) -> Vec<String> {
    let next = all
        .iter()
        .filter(|t| !moving.contains(&t.id) && t.position.as_str() > after)
        .map(|t| t.position.as_str())
        .min()
        .map(str::to_string);
    let mut prev = after.to_string();
    let mut out = Vec::with_capacity(count);
    for _ in 0..count {
        let p = between_positions(Some(&prev), next.as_deref());
        prev = p.clone();
        out.push(p);
    }
    out
}

/// Open subtasks a finished parent takes along (call 87), not already chosen.
fn finish_followers<'a>(
    parents: &[&Arc<Task>],
    all: &'a [Arc<Task>],
    chosen: &[String],
) -> Vec<&'a Arc<Task>> {
    let finishing: Vec<&str> = parents
        .iter()
        .filter(|p| p.parent_id.is_none() && p.recurrence.is_none() && !is_closed(p))
        .map(|p| p.id.as_str())
        .collect();
    if finishing.is_empty() {
        return Vec::new();
    }
    all.iter()
        .filter(|t| {
            t.parent_id
                .as_deref()
                .is_some_and(|p| finishing.contains(&p))
                && !chosen.contains(&t.id)
                && t.deleted_at.is_none()
                && !is_closed(t)
        })
        .collect()
}

fn write(id: &str) -> BulkWrite {
    BulkWrite {
        task_id: id.to_string(),
        ..BulkWrite::default()
    }
}

/// The writes a bulk change makes, the tasks it brings along, and its words.
pub fn plan_bulk(tasks: &[Arc<Task>], change: &BulkChange, ctx: &BulkContext<'_>) -> BulkPlan {
    let chosen: Vec<String> = tasks.iter().map(|t| t.id.clone()).collect();
    let n = tasks_word;
    match change {
        BulkChange::Complete => {
            if !tasks.is_empty() && tasks.iter().all(|t| is_closed(t)) {
                return BulkPlan {
                    writes: tasks
                        .iter()
                        .map(|t| BulkWrite {
                            status: Some(StatusKey::Todo),
                            ..write(&t.id)
                        })
                        .collect(),
                    followers: Vec::new(),
                    label: Box::new(move |main, _| format!("Reopened {}", n(main))),
                };
            }
            let open: Vec<&Arc<Task>> = tasks.iter().filter(|t| !is_closed(t)).collect();
            let along = finish_followers(&open, ctx.all, &chosen);
            let writes = open
                .iter()
                .chain(along.iter())
                .map(|t| BulkWrite {
                    status: Some(StatusKey::Done),
                    ..write(&t.id)
                })
                .collect();
            BulkPlan {
                writes,
                followers: along.iter().map(|t| t.id.clone()).collect(),
                label: Box::new(move |main, followers| {
                    if followers > 0 {
                        format!("Completed {} · also {}", n(main), subtasks_word(followers))
                    } else {
                        format!("Completed {}", n(main))
                    }
                }),
            }
        }
        BulkChange::Status(target) => plan_status(tasks, target, &chosen, ctx),
        BulkChange::Assign(to) => {
            let writes = tasks
                .iter()
                .filter(|t| t.assignee_id.as_deref().filter(|s| !s.is_empty()) != to.as_deref())
                .map(|t| BulkWrite {
                    assignee_id: Some(to.clone()),
                    ..write(&t.id)
                })
                .collect();
            let who = to.as_deref().map(|id| (ctx.names.person)(id));
            BulkPlan {
                writes,
                followers: Vec::new(),
                label: Box::new(move |main, _| match &who {
                    Some(w) => format!("Assigned {} to {w}", n(main)),
                    None => format!("Unassigned {}", n(main)),
                }),
            }
        }
        BulkChange::Priority(p) => {
            let p = *p;
            let writes = tasks
                .iter()
                .filter(|t| t.priority != p)
                .map(|t| BulkWrite {
                    priority: Some(p),
                    ..write(&t.id)
                })
                .collect();
            BulkPlan {
                writes,
                followers: Vec::new(),
                label: Box::new(move |main, _| match p {
                    Some(level) => format!("Set {} to {}", n(main), priority_word(level)),
                    None => format!("Cleared the priority of {}", n(main)),
                }),
            }
        }
        BulkChange::Project(bucket) => {
            // A subtask goes with its parent when both move (the server carries it).
            let moving: Vec<&Arc<Task>> = tasks
                .iter()
                .filter(|t| {
                    t.bucket_id != *bucket
                        && !t.parent_id.as_ref().is_some_and(|p| chosen.contains(p))
                })
                .collect();
            let mut moving_ids: Vec<String> = moving.iter().map(|t| t.id.clone()).collect();
            for t in ctx.all {
                if t.parent_id.as_ref().is_some_and(|p| moving_ids.contains(p)) {
                    moving_ids.push(t.id.clone());
                }
            }
            let places = end_positions(moving.len(), bucket, ctx.all, &moving_ids);
            let writes = moving
                .iter()
                .zip(places)
                .map(|(t, position)| {
                    let parent = t
                        .parent_id
                        .as_ref()
                        .and_then(|p| ctx.all.iter().find(|x| &x.id == p));
                    let leaves_parent =
                        t.parent_id.is_some() && parent.map(|p| &p.bucket_id) != Some(bucket);
                    BulkWrite {
                        bucket_id: Some(bucket.clone()),
                        parent_id: leaves_parent.then_some(None),
                        position: Some(position),
                        ..write(&t.id)
                    }
                })
                .collect();
            let where_ = (ctx.names.project)(bucket);
            BulkPlan {
                writes,
                followers: Vec::new(),
                label: Box::new(move |main, _| format!("Moved {} to {where_}", n(main))),
            }
        }
        BulkChange::Section {
            section_id,
            project_id,
        } => {
            let writes = tasks
                .iter()
                .filter(|t| {
                    project_id.as_ref().is_none_or(|p| &t.bucket_id == p)
                        && t.section_id.clone().flatten() != *section_id
                })
                .map(|t| BulkWrite {
                    section_id: Some(section_id.clone()),
                    ..write(&t.id)
                })
                .collect();
            let where_ = (ctx.names.section)(section_id.as_deref());
            BulkPlan {
                writes,
                followers: Vec::new(),
                label: Box::new(move |main, _| format!("Moved {} to {where_}", n(main))),
            }
        }
        BulkChange::Team(team) => {
            let writes = tasks
                .iter()
                .filter(|t| t.team_id.clone().flatten() != *team)
                .map(|t| BulkWrite {
                    team_id: Some(team.clone()),
                    ..write(&t.id)
                })
                .collect();
            let name = team.as_deref().map(|id| (ctx.names.team)(Some(id)));
            BulkPlan {
                writes,
                followers: Vec::new(),
                label: Box::new(move |main, _| match &name {
                    Some(t) => format!("Routed {} to {t}", n(main)),
                    None => format!("Cleared the team of {}", n(main)),
                }),
            }
        }
        BulkChange::Date { to, repeats } => plan_date(tasks, to, *repeats, ctx),
    }
}

fn plan_status(
    tasks: &[Arc<Task>],
    target: &StatusTarget,
    chosen: &[String],
    ctx: &BulkContext<'_>,
) -> BulkPlan {
    let named: Option<ProjectStatus> = match target {
        StatusTarget::StatusId(id) => tasks
            .iter()
            .flat_map(|t| (ctx.statuses_for)(&t.bucket_id))
            .find(|s| &s.id == id),
        StatusTarget::Category(_) => None,
    };
    let category = match target {
        StatusTarget::StatusId(_) => named.as_ref().map(|s| s.category),
        StatusTarget::Category(c) => Some(*c),
    };
    let Some(category) = category else {
        return BulkPlan {
            writes: Vec::new(),
            followers: Vec::new(),
            label: Box::new(|_, _| String::new()),
        };
    };
    let key = status_key_for(category);
    let mut writes = Vec::new();
    let mut moved: Vec<&Arc<Task>> = Vec::new();
    for t in tasks {
        // A named status goes by id to the tasks whose project has it; the rest take its category.
        let own = match target {
            StatusTarget::StatusId(id) => {
                (ctx.statuses_for)(&t.bucket_id).iter().any(|s| &s.id == id)
            }
            StatusTarget::Category(_) => false,
        };
        if own {
            let StatusTarget::StatusId(id) = target else {
                continue;
            };
            if t.status_id.as_ref() == Some(id) {
                continue;
            }
            writes.push(BulkWrite {
                status: Some(key),
                status_id: Some(id.clone()),
                ..write(&t.id)
            });
        } else {
            if t.category() == category {
                continue;
            }
            writes.push(BulkWrite {
                status: Some(key),
                ..write(&t.id)
            });
        }
        moved.push(t);
    }
    let along = if category == TaskStatusCategory::Done {
        finish_followers(&moved, ctx.all, chosen)
    } else {
        Vec::new()
    };
    for t in &along {
        writes.push(BulkWrite {
            status: Some(StatusKey::Done),
            ..write(&t.id)
        });
    }
    let name = named
        .map(|s| s.name)
        .unwrap_or_else(|| category_label(category).to_string());
    BulkPlan {
        writes,
        followers: along.iter().map(|t| t.id.clone()).collect(),
        label: Box::new(move |main, followers| {
            if followers > 0 {
                format!(
                    "Moved {} to {name} · also {}",
                    tasks_word(main),
                    subtasks_word(followers)
                )
            } else {
                format!("Moved {} to {name}", tasks_word(main))
            }
        }),
    }
}

fn plan_date(
    tasks: &[Arc<Task>],
    to: &BulkDate,
    repeats: RepeatChoice,
    ctx: &BulkContext<'_>,
) -> BulkPlan {
    let now = &ctx.now;
    let tz = now.time_zone().clone();
    let zone = tz.iana_name().unwrap_or("UTC").to_string();
    let today = now.date().to_string();
    let mut writes = Vec::new();
    let mut days: Vec<String> = Vec::new();
    for t in tasks {
        let current = due_day_of(t, now);
        let day = match to {
            BulkDate::Clear => {
                if current.is_some() {
                    writes.push(BulkWrite {
                        due_date: Some(None),
                        ..write(&t.id)
                    });
                }
                continue;
            }
            BulkDate::Day(d) => d.clone(),
            // A dateless task moves from today: "+1 day" makes it due tomorrow.
            BulkDate::Shift(by) => shift_day_key(current.as_deref().unwrap_or(&today), *by),
        };
        if current.as_deref() == Some(day.as_str()) {
            continue;
        }
        if !days.contains(&day) {
            days.push(day.clone());
        }
        let rule = t.recurrence.as_ref().and_then(RecurrenceRule::from_value);
        if let (Some(rule), Some(_)) = (rule, current.as_ref()) {
            if repeats == RepeatChoice::Pattern {
                let at = parse_day(&day)
                    .and_then(|d| d.to_zoned_datetime(tz.clone()).ok())
                    .map(|z| z.timestamp());
                if let Some(at) = at {
                    writes.push(BulkWrite {
                        recurrence: Some(Some(change_pattern_rule(&rule, at, &zone).to_value())),
                        due_date: Some(due_on_to_local_instant(Some(&day), &tz)),
                        ..write(&t.id)
                    });
                }
            } else {
                writes.push(BulkWrite {
                    occurrence_on: Some(day),
                    ..write(&t.id)
                });
            }
            continue;
        }
        writes.push(BulkWrite {
            due_date: Some(due_on_to_local_instant(Some(&day), &tz)),
            ..write(&t.id)
        });
    }
    let to = to.clone();
    let now = now.clone();
    let label: BulkLabel = Box::new(move |main, _| {
        let n = tasks_word(main);
        match &to {
            BulkDate::Clear => format!("Cleared the due date of {n}"),
            BulkDate::Day(d) => format!("{n} due {}", day_word_of(d, &now)),
            BulkDate::Shift(_) if days.len() <= 1 => match days.first() {
                Some(d) => format!("{n} due {}", day_word_of(d, &now)),
                None => format!("Moved {n}"),
            },
            BulkDate::Shift(by) => {
                // Each from its own date: "Moved 4 tasks a day later".
                let abs = by.unsigned_abs();
                let span = match abs {
                    1 => "a day".to_string(),
                    7 => "a week".to_string(),
                    _ => format!("{abs} days"),
                };
                let way = if *by < 0 { "earlier" } else { "later" };
                format!("Moved {n} {span} {way}")
            }
        }
    });
    BulkPlan {
        writes,
        followers: Vec::new(),
        label,
    }
}

/// A selection's tasks that repeat and have a due date (a bulk Date asks about them).
pub fn repeats_among(tasks: &[Arc<Task>], now: &ZonedDateTime) -> usize {
    tasks
        .iter()
        .filter(|t| t.recurrence.is_some() && due_day_of(t, now).is_some())
        .count()
}

// ── the outcome ─────────────────────────────────────────────────────────────

/// A task the server refused, as the toast may name it (it's in the selection).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BulkRefusal {
    pub title: String,
    pub message: String,
    /// Part of its change saved before this was refused (Undo puts that back).
    pub partial: bool,
}

/// A refusal that means the person can't edit that task.
pub fn is_access_refusal(message: &str) -> bool {
    let m = message.to_lowercase();
    [
        "access",
        "read-only",
        "permission",
        "not found",
        "can't edit",
        "can’t edit",
        "viewer",
    ]
    .iter()
    .any(|w| m.contains(w))
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BulkText {
    pub title: String,
    pub description: Option<String>,
}

fn quoted(title: &str) -> String {
    format!("“{}”", if title.is_empty() { "Untitled" } else { title })
}

/// What the toast says: the change, or "3 of 4 changed" with why the rest didn't.
pub fn bulk_result_text(
    label: &str,
    changed: usize,
    total: usize,
    refused: &[BulkRefusal],
) -> BulkText {
    let Some(first) = refused.first() else {
        return BulkText {
            title: label.to_string(),
            description: None,
        };
    };
    let partly = refused.iter().any(|r| r.partial);
    let access = !partly && refused.iter().all(|r| is_access_refusal(&r.message));
    let description = if refused.len() == 1 {
        if first.partial {
            format!(
                "{} changed only in part: {}",
                quoted(&first.title),
                first.message
            )
        } else if access {
            format!("{} is read-only to you.", quoted(&first.title))
        } else {
            format!(
                "{} couldn’t change: {}",
                quoted(&first.title),
                first.message
            )
        }
    } else if access {
        format!("{} are read-only to you.", refused.len())
    } else {
        let what = if partly {
            "didn’t change fully"
        } else {
            "couldn’t change"
        };
        format!("{} {what}: {}", refused.len(), first.message)
    };
    let title = if changed > 0 {
        format!("{changed} of {total} changed")
    } else if partly {
        "Changed only in part".into()
    } else {
        "Nothing changed".into()
    };
    BulkText {
        title,
        description: Some(description),
    }
}

// ── the panel's "Mixed" ─────────────────────────────────────────────────────

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Shared<T> {
    Mixed,
    Value(T),
}

/// One value every task shares, or Mixed (call 82: as in Figma).
pub fn shared_value<T: PartialEq>(tasks: &[Arc<Task>], get: impl Fn(&Task) -> T) -> Shared<T> {
    let Some((first, rest)) = tasks.split_first() else {
        return Shared::Mixed;
    };
    let v = get(first);
    if rest.iter().any(|t| get(t) != v) {
        return Shared::Mixed;
    }
    Shared::Value(v)
}

/// The one project every task is in, or None when they're in several.
pub fn single_project(tasks: &[Arc<Task>]) -> Option<String> {
    match shared_value(tasks, |t| t.bucket_id.clone()) {
        Shared::Value(v) => Some(v),
        Shared::Mixed => None,
    }
}
