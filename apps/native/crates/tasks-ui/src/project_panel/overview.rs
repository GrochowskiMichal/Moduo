//! The overview's lists (`project-overview.ts`): what waits, who's on it, how much was done this
//! month and what happened lately, all from the reader's own copy.

use std::sync::Arc;

use std::collections::{HashMap, HashSet};

use jiff::{Timestamp, ZonedDateTime};
use moduo_contracts::model::{Task, TaskWaitingEntry};
use moduo_contracts::vocab::{TaskStatusCategory, TaskWaitingKind};

use super::ProjectPanelState;
use crate::ui::Ctx;
use crate::words::{format_duration, format_short_date, Clock};

/// One waiting task: "Update the cookie banner", "on Ana Kowalska", " · Oct 7".
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WaitLine {
    pub id: String,
    pub title: String,
    pub category: TaskStatusCategory,
    pub who: String,
    /// " +1 · Oct 7".
    pub tail: String,
}

/// One person on the project.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PersonLine {
    pub id: String,
    /// Their own name, for the avatar's initials ("" when unknown).
    pub full: String,
    /// "Pat Morgan (you)".
    pub name: String,
    pub lead: bool,
    pub open: usize,
}

/// One thing that happened: "You added ", the task, "Oct 2".
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ActivityLine {
    pub id: String,
    pub what: String,
    pub title: String,
    pub day: String,
}

/// The overview's lists.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Overview {
    /// "Done this month · 4 · 1h 35m".
    pub done_line: String,
    pub waiting: Vec<WaitLine>,
    pub people: Vec<PersonLine>,
    pub recent: Vec<ActivityLine>,
}

fn local(iso: &str, clock: &Clock) -> Option<ZonedDateTime> {
    iso.parse::<Timestamp>()
        .ok()
        .map(|t| t.to_zoned_datetime(clock.now.time_zone().clone()))
}

fn closed(t: &Task) -> bool {
    matches!(
        t.category(),
        TaskStatusCategory::Done | TaskStatusCategory::WontDo
    )
}

impl ProjectPanelState {
    /// The overview's lists for the place's project.
    pub fn overview(&self, ctx: &Ctx) -> Option<Overview> {
        let project = self.project(ctx)?;
        let s = &ctx.snapshot;
        let clock = &ctx.clock;
        let me = s.user_id.as_str();
        let mine: Vec<&Arc<Task>> = s
            .tasks
            .iter()
            .filter(|t| t.bucket_id == project.id && t.deleted_at.is_none())
            .collect();
        let ids: HashSet<&str> = mine.iter().map(|t| t.id.as_str()).collect();
        let full = |id: &str| ctx.people.get(id).cloned().unwrap_or_default();
        let name_of = |id: Option<&str>| match id {
            Some(id) if id == me => "You".to_string(),
            Some(id) => Some(full(id))
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| "Former member".into()),
            None => "Someone".into(),
        };

        // Done this month, every completion counted; a done task with none by its completedAt.
        let today = clock.today();
        let this_month = |iso: &str| {
            local(iso, clock).is_some_and(|z| {
                z.date().year() == today.year() && z.date().month() == today.month()
            })
        };
        let mut recorded = HashSet::new();
        let mut done = 0;
        for c in s.completions.iter() {
            if !ids.contains(c.task_id.as_str()) {
                continue;
            }
            recorded.insert(c.task_id.as_str());
            if c.deleted_at.is_none() && this_month(&c.completed_at) {
                done += 1;
            }
        }
        for t in &mine {
            if !recorded.contains(t.id.as_str())
                && t.category() == TaskStatusCategory::Done
                && t.completed_at.as_deref().is_some_and(this_month)
            {
                done += 1;
            }
        }
        // The month's tracked time is the server's time report (`useProjectTime`): none while
        // it reads or when it can't be read.
        let seconds = Some(&self.server)
            .filter(|o| o.project_id == project.id)
            .and_then(|o| o.seconds)
            .unwrap_or(0);
        let mut done_line = format!("Done this month · {done}");
        if seconds > 0 {
            done_line.push_str(&format!(" · {}", format_duration(seconds / 60)));
        }

        // Waiting, the longest first.
        let mut by_task: HashMap<&str, Vec<&TaskWaitingEntry>> = HashMap::new();
        for w in s.waiting.iter() {
            by_task.entry(w.task_id.as_str()).or_default().push(w);
        }
        let mut waits: Vec<(String, WaitLine)> = Vec::new();
        for t in &mine {
            if closed(t) {
                continue;
            }
            let Some(list) = by_task.get(t.id.as_str()).filter(|l| !l.is_empty()) else {
                continue;
            };
            let since = list
                .iter()
                .map(|e| e.since.clone())
                .min()
                .unwrap_or_default();
            let first = list[0];
            let who = match first.kind {
                TaskWaitingKind::Person => {
                    let r = first.reference.as_deref();
                    match r {
                        Some(id) if id == me => "on you".to_string(),
                        Some(id) if !full(id).is_empty() => format!("on {}", full(id)),
                        Some(_) => "on a former member".into(),
                        None => "on someone".into(),
                    }
                }
                TaskWaitingKind::Email => match &first.label {
                    Some(l) => format!("on \u{201c}{l}\u{201d}"),
                    None => "on an email".into(),
                },
                TaskWaitingKind::Agent => match &first.label {
                    Some(l) => format!("on {l}"),
                    None => "on an agent".into(),
                },
                _ => match &first.label {
                    Some(l) => format!("on {l}"),
                    None => "on something".into(),
                },
            };
            let more = if list.len() > 1 {
                format!(" +{}", list.len() - 1)
            } else {
                String::new()
            };
            waits.push((
                since.clone(),
                WaitLine {
                    id: t.id.clone(),
                    title: if t.title.is_empty() {
                        "Untitled".into()
                    } else {
                        t.title.clone()
                    },
                    category: t.category(),
                    who,
                    tail: format!("{more} · {}", format_short_date(&since, clock)),
                },
            ));
        }
        waits.sort_by(|a, b| a.0.cmp(&b.0));

        // People: the lead, then the most open work.
        let lead = project.lead_id.clone().flatten();
        let mut counts: Vec<(String, usize)> = Vec::new();
        for t in &mine {
            let Some(a) = t.assignee_id.as_deref() else {
                continue;
            };
            if closed(t) {
                continue;
            }
            match counts.iter_mut().find(|(id, _)| id == a) {
                Some(c) => c.1 += 1,
                None => counts.push((a.to_string(), 1)),
            }
        }
        if let Some(l) = &lead {
            if !counts.iter().any(|(id, _)| id == l) {
                counts.push((l.clone(), 0));
            }
        }
        let mut people: Vec<PersonLine> = counts
            .into_iter()
            .map(|(id, open)| {
                let f = full(&id);
                let name = match (id == me, f.is_empty()) {
                    (true, false) => format!("{f} (you)"),
                    (true, true) => "You".into(),
                    (false, false) => f.clone(),
                    (false, true) => "Former member".into(),
                };
                PersonLine {
                    lead: lead.as_deref() == Some(id.as_str()),
                    id,
                    full: f,
                    name,
                    open,
                }
            })
            .collect();
        people.sort_by(|a, b| b.lead.cmp(&a.lead).then(b.open.cmp(&a.open)));

        // Recently: finished and added, newest first, six.
        let mut lines: Vec<(String, ActivityLine)> = Vec::new();
        let mut line = |at: &str, who: Option<&str>, verb: &str, t: &Task| {
            lines.push((
                at.to_string(),
                ActivityLine {
                    id: t.id.clone(),
                    what: format!("{} {verb} ", name_of(who)),
                    title: if t.title.is_empty() {
                        "Untitled".into()
                    } else {
                        t.title.clone()
                    },
                    day: format_short_date(at, clock),
                },
            ))
        };
        let by_id: HashMap<&str, &Arc<Task>> = mine.iter().map(|t| (t.id.as_str(), *t)).collect();
        let mut seen = HashSet::new();
        for c in s.completions.iter() {
            let Some(t) = by_id.get(c.task_id.as_str()) else {
                continue;
            };
            seen.insert(c.task_id.as_str());
            if c.deleted_at.is_none() {
                line(&c.completed_at, c.user_id.as_deref(), "finished", t);
            }
        }
        for t in &mine {
            if !seen.contains(t.id.as_str()) && t.category() == TaskStatusCategory::Done {
                if let Some(at) = &t.completed_at {
                    line(at, t.completed_by.as_deref(), "finished", t);
                }
            }
            let who =
                (!t.creator_unknown && !t.creator_id.is_empty()).then_some(t.creator_id.as_str());
            line(&t.created_at, who, "added", t);
        }
        lines.sort_by(|a, b| b.0.cmp(&a.0));
        lines.truncate(6);

        Some(Overview {
            done_line,
            waiting: waits.into_iter().map(|(_, w)| w).collect(),
            people,
            recent: lines.into_iter().map(|(_, l)| l).collect(),
        })
    }
}
