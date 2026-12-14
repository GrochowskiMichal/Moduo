//! The Timeline's rows (`timeline-rows.ts`, TV-TL1, REPLAN 67, 68, 68a): what each row is and
//! what is drawn on it, in day numbers, so the view only turns days into pixels. Pure.
//! The builder itself is in `build.rs`.

use std::sync::Arc;

use std::collections::HashSet;

use jiff::tz::TimeZone;
use jiff::Timestamp;

use super::scale::{day_num_of_instant, day_num_of_key, key_of_day, Day, Extent};
use crate::{is_late, is_open_task, Area, Bucket, Section, Task, TaskSession};

/// How rows are grouped (Display → Group by), per scope.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum TimelineGroup {
    Area,
    Section,
    Project,
    Assignee,
    None,
}

/// Subtasks: hidden by default (67); nested under their parent when shown.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum TimelineSubtasks {
    Hidden,
    Nested,
}

/// Which shape of rows a scope gets.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TimelineScope {
    Workspace,
    Project(String),
    Tasks,
}

/// The kind of a scope, for [`timeline_groups_for`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TimelineScopeKind {
    Workspace,
    Project,
    Tasks,
}

/// The Group by choices a scope offers, its default first.
pub fn timeline_groups_for(scope: TimelineScopeKind) -> &'static [TimelineGroup] {
    use TimelineGroup as G;
    match scope {
        TimelineScopeKind::Workspace => &[G::Area, G::None],
        TimelineScopeKind::Project => &[G::Section, G::Assignee, G::None],
        TimelineScopeKind::Tasks => &[G::Project, G::Assignee, G::None],
    }
}

/// A day span, both ends included.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DaySpan {
    pub start: Day,
    pub end: Day,
}

/// A filled point on the due day, or a hollow one on the next session.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PointKind {
    Due,
    Session,
}

/// A task's mark.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TimelinePoint {
    pub day: Day,
    pub kind: PointKind,
    pub late: bool,
    /// Done or Won't do (shown only when Display shows done).
    pub closed: bool,
    pub repeat: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BarSegment {
    pub start: Day,
    pub end: Day,
    pub section_id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BarMilestone {
    pub section_id: String,
    pub name: String,
    pub day: Day,
}

/// A project's bar (68, 68a).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectBar {
    pub start: Day,
    pub end: Day,
    /// Both dates set by a person: solid. Otherwise an outline over its work.
    pub solid: bool,
    pub segments: Vec<BarSegment>,
    pub milestones: Vec<BarMilestone>,
}

/// Done / all.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Progress {
    pub done: usize,
    pub total: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub enum TimelineRow<'a> {
    Area {
        key: String,
        label: String,
    },
    Group {
        key: String,
        label: String,
        color: Option<String>,
        count: usize,
    },
    Project {
        key: String,
        project: &'a Bucket,
        depth: usize,
        bar: Option<ProjectBar>,
        progress: Progress,
        expandable: bool,
        expanded: bool,
        muted: bool,
    },
    Section {
        key: String,
        project_id: String,
        /// None: the project's tasks with no section.
        section: Option<&'a Section>,
        depth: usize,
        done: usize,
        total: usize,
        band: Option<DaySpan>,
        milestone: Option<Day>,
        folded: bool,
    },
    Task {
        key: String,
        task: &'a Task,
        depth: usize,
        point: Option<TimelinePoint>,
        band: Option<DaySpan>,
        session_days: Vec<Day>,
    },
}

impl TimelineRow<'_> {
    pub fn key(&self) -> &str {
        match self {
            TimelineRow::Area { key, .. }
            | TimelineRow::Group { key, .. }
            | TimelineRow::Project { key, .. }
            | TimelineRow::Section { key, .. }
            | TimelineRow::Task { key, .. } => key,
        }
    }
}

pub struct TimelineRowsInput<'a> {
    pub scope: TimelineScope,
    /// The scope's tasks after Filter and search; done ones included.
    pub tasks: &'a [Arc<Task>],
    /// Every task of the workspace (a project's progress line); None: `tasks`.
    pub all_tasks: Option<&'a [Arc<Task>]>,
    /// Projects in the sidebar's order.
    pub projects: &'a [Bucket],
    pub areas: &'a [Area],
    pub sections: &'a [Section],
    pub sessions: &'a [TaskSession],
    pub group: TimelineGroup,
    pub subtasks: TimelineSubtasks,
    pub show_undated: bool,
    pub show_sessions: bool,
    /// Display hides this (finished) task.
    pub is_hidden: &'a dyn Fn(&Task) -> bool,
    /// Projects expanded at All (by id).
    pub expanded: &'a HashSet<String>,
    /// Section rows folded (by row key).
    pub folded: &'a HashSet<String>,
    pub today: Day,
    pub now: Timestamp,
    pub filtering: bool,
    pub inbox_id: Option<&'a str>,
    pub person_name: &'a dyn Fn(&str) -> String,
    /// The device's zone: instants are read as its calendar days.
    pub tz: &'a TimeZone,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TimelineRowsResult<'a> {
    pub rows: Vec<TimelineRow<'a>>,
    pub extent: Option<Extent>,
    /// Due days of the scope's open tasks, folded away or not.
    pub due_days: Vec<Day>,
    /// Open tasks with no date and no session.
    pub undated: usize,
    pub has_marks: bool,
}

// ── Keys ────────────────────────────────────────────────────────────────────

pub fn area_row_key(area_id: &str) -> String {
    format!("area:{area_id}")
}
pub fn project_row_key(project_id: &str) -> String {
    format!("project:{project_id}")
}
pub fn section_row_key(project_id: &str, section_id: Option<&str>) -> String {
    format!("section:{project_id}:{}", section_id.unwrap_or("none"))
}
pub fn task_row_key(task_id: &str) -> String {
    format!("task:{task_id}")
}

// ── Dates of one task ───────────────────────────────────────────────────────

pub(crate) fn is_closed(task: &Task) -> bool {
    task.category().is_closed()
}

/// A task's due day (its date key first; the instant for an older row).
pub fn due_day_of(task: &Task, tz: &TimeZone) -> Option<Day> {
    day_num_of_key(task.due_on.as_deref())
        .or_else(|| day_num_of_instant(task.due_date.as_deref(), tz))
}

fn ts(s: &str) -> Option<Timestamp> {
    s.parse().ok()
}

/// The session a row shows: the next one not ended, else the latest.
fn shown_session_start(sessions: &[TaskSession], now: Timestamp) -> Option<&str> {
    let mut next: Option<(&TaskSession, Timestamp)> = None;
    let mut latest: Option<(&TaskSession, Timestamp)> = None;
    for s in sessions {
        let Some(start) = ts(&s.starts_at) else {
            continue;
        };
        if ts(&s.ends_at).is_some_and(|e| e > now) && next.is_none_or(|(_, n)| start < n) {
            next = Some((s, start));
        }
        if latest.is_none_or(|(_, l)| start > l) {
            latest = Some((s, start));
        }
    }
    next.or(latest).map(|(s, _)| s.starts_at.as_str())
}

/// A task's point: its due day, else its next session (hollow), else none. Without
/// sessions the mirrored `scheduled_at` stands in.
pub fn point_of(
    task: &Task,
    sessions: &[TaskSession],
    today: Day,
    now: Timestamp,
    tz: &TimeZone,
) -> Option<TimelinePoint> {
    let closed = is_closed(task);
    let repeat = task.recurrence.as_ref().is_some_and(|r| !r.is_null());
    if let Some(day) = due_day_of(task, tz) {
        return Some(TimelinePoint {
            day,
            kind: PointKind::Due,
            late: is_late(task, &key_of_day(today), tz),
            closed,
            repeat,
        });
    }
    let start = if sessions.is_empty() {
        task.scheduled_at.as_deref()
    } else {
        shown_session_start(sessions, now)
    };
    let day = day_num_of_instant(start, tz)?;
    Some(TimelinePoint {
        day,
        kind: PointKind::Session,
        late: false,
        closed,
        repeat,
    })
}

/// A real parent id (not itself).
pub(crate) fn parent_of(task: &Task) -> Option<&str> {
    task.parent_id.as_deref().filter(|p| *p != task.id)
}

/// The open tasks with no date and no work session (the "No date · n" count); a subtask
/// whose parent is in the place goes with its parent.
pub fn undated_tasks<'a>(
    tasks: &'a [Arc<Task>],
    sessions: &[TaskSession],
    today: Day,
    now: Timestamp,
    tz: &TimeZone,
) -> Vec<&'a Task> {
    let ids: HashSet<&str> = tasks.iter().map(|t| t.id.as_str()).collect();
    let with_sessions: HashSet<&str> = sessions.iter().map(|s| s.task_id.as_str()).collect();
    tasks
        .iter()
        .filter(|task| {
            is_open_task(task)
                && !parent_of(task).is_some_and(|p| ids.contains(p))
                && !with_sessions.contains(task.id.as_str())
                && point_of(task, &[], today, now, tz).is_none()
        })
        .map(|t| &**t)
        .collect()
}

pub(crate) fn section_span(section: &Section) -> (Option<DaySpan>, Option<Day>) {
    let end = day_num_of_key(section.ends_on.as_deref());
    let start = day_num_of_key(section.starts_on.as_deref());
    match (start, end) {
        (_, None) => (None, None),
        (None, Some(e)) => (None, Some(e)),
        (Some(s), Some(e)) => (
            Some(DaySpan {
                start: s.min(e),
                end: s.max(e),
            }),
            None,
        ),
    }
}

/// A project's bar: start → target, solid when both are set (68); otherwise an outline over
/// its dated sections and open tasks (68a); None when nothing is dated.
pub fn project_bar_of(
    starts_on: Option<&str>,
    target_on: Option<&str>,
    sections: &[&Section],
    open_task_days: &[Day],
) -> Option<ProjectBar> {
    let mut segments = Vec::new();
    let mut milestones = Vec::new();
    let mut span: Option<(Day, Day)> = None;
    let mut take = |d: Day| {
        span = Some(span.map_or((d, d), |(a, b)| (a.min(d), b.max(d))));
    };
    for section in sections {
        match section_span(section) {
            (Some(band), _) => {
                segments.push(BarSegment {
                    start: band.start,
                    end: band.end,
                    section_id: section.id.clone(),
                    name: section.name.clone(),
                });
                take(band.start);
                take(band.end);
            }
            (None, Some(day)) => {
                milestones.push(BarMilestone {
                    section_id: section.id.clone(),
                    name: section.name.clone(),
                    day,
                });
                take(day);
            }
            _ => {}
        }
    }
    for d in open_task_days {
        take(*d);
    }
    let start = day_num_of_key(starts_on);
    let target = day_num_of_key(target_on);
    if let (Some(s), Some(t)) = (start, target) {
        return Some(ProjectBar {
            start: s.min(t),
            end: s.max(t),
            solid: true,
            segments,
            milestones,
        });
    }
    start.into_iter().chain(target).for_each(&mut take);
    let (min, max) = span?;
    Some(ProjectBar {
        start: min,
        end: max,
        solid: false,
        segments,
        milestones,
    })
}
