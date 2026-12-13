//! The Focus screen's rules (`apps/app/src/features/tasks/focus-screen.ts`, TV-F7 and TV-F8,
//! specs/tasks-v3.md §7): what the Now card holds, how Up next reads, what the timer pill says,
//! today's scheduled rows of the empty state, the done line, the meeting divider, "Arrange by
//! project", the along-the-way offer and In flight. Times are epoch milliseconds, as in the TS.
//!
//! The traps this file exists for:
//! - Now is the session's task wherever it sits in the line-up (a reorder never moves the clock),
//!   so a move inside Up next places the moved task by its Up next neighbours and leaves Now's
//!   slot alone (`up_next_move`, `arranged_queue`).
//! - A `tmp-` task is listed but never Now: it has no id to time yet.
//! - Past the estimate the pill stays neutral: only the words change, never a colour.
//! - "Today" for the empty state is the device's day (`now`'s zone), so it shifts at midnight.
//! - A reminder set before the wait began is not a check-back (a minute's slack for clocks).

use std::sync::Arc;

use std::collections::{HashMap, HashSet};

use chrono::TimeZone as _;
use jiff::{Timestamp, ZonedDateTime};
use moduo_contracts::model::{AgentSession, Task, TaskReminder, TaskSession, TaskWaitingEntry};
use moduo_contracts::vocab::{AgentSessionState, PriorityLevel};

use crate::repeat::recurrence::{from_floating, to_floating};
use crate::upcoming::format_duration;
use crate::{estimate_of, is_open_task, is_unsaved_task_id};

fn ms_of(iso: &str) -> Option<i64> {
    iso.parse::<Timestamp>().ok().map(|t| t.as_millisecond())
}

/// An assignee or session owner that is someone other than me ("" is nobody yet).
fn someone_else(who: Option<&str>, me: Option<&str>) -> bool {
    who.is_some_and(|w| !w.is_empty() && Some(w) != me)
}

fn is_high(task: &Task) -> bool {
    task.priority == Some(PriorityLevel::High)
}

/// "4:12" under an hour, "1:04:12" from an hour on (`formatFocusClock`).
pub fn format_focus_clock(total_seconds: i64) -> String {
    let s = total_seconds.max(0);
    let (h, m, sec) = (s / 3600, (s % 3600) / 60, s % 60);
    if h > 0 {
        format!("{h}:{m:02}:{sec:02}")
    } else {
        format!("{m}:{sec:02}")
    }
}

// ── the line-up ──

/// The Now card's task and the rest of the line-up (`FocusLineup`).
#[derive(Clone, Debug, PartialEq)]
pub struct FocusLineup {
    /// What the card shows: the session's task, else the head of Up next.
    pub now: Option<Arc<Task>>,
    /// My open queued tasks after Now, in line-up order.
    pub up_next: Vec<Arc<Task>>,
}

/// Now is the session's open task, else the first saved open task lined up; Up next is every
/// other open queued task not in flight (`focusLineup`).
pub fn focus_lineup(
    queued: &[Arc<Task>],
    session_task: Option<&Arc<Task>>,
    in_flight: &HashSet<String>,
) -> FocusLineup {
    let open: Vec<&Arc<Task>> = queued
        .iter()
        .filter(|t| is_open_task(t) && !in_flight.contains(&t.id))
        .collect();
    let live = session_task.filter(|t| is_open_task(t));
    let now = live
        .or_else(|| open.iter().copied().find(|t| !is_unsaved_task_id(&t.id)))
        .cloned();
    let up_next = open
        .into_iter()
        .filter(|t| now.as_ref().is_none_or(|n| n.id != t.id))
        .cloned()
        .collect();
    FocusLineup { now, up_next }
}

/// One line of Up next (`UpNextLine`): a project divider, the next meeting, or a task (from 1).
#[derive(Clone, Debug, PartialEq)]
pub enum UpNextLine {
    Divider {
        key: String,
        project_id: String,
    },
    Meeting {
        key: String,
        title: String,
        starts_at: i64,
    },
    Task {
        key: String,
        task: Arc<Task>,
        number: usize,
    },
}

/// The meeting divider's place in Up next (64): before the task at `index` (`MeetingLine`).
#[derive(Clone, Debug, PartialEq)]
pub struct MeetingLine {
    pub index: usize,
    pub title: String,
    pub starts_at: i64,
}

/// Up next in order with a divider at each project change (none in one project), the next
/// meeting where it falls, ahead of that place's divider (`upNextLines`).
pub fn up_next_lines(up_next: &[Arc<Task>], meeting: Option<&MeetingLine>) -> Vec<UpNextLine> {
    let projects: HashSet<&str> = up_next.iter().map(|t| t.bucket_id.as_str()).collect();
    let divided = projects.len() > 1;
    let meeting_line = meeting.map(|m| UpNextLine::Meeting {
        key: format!("meeting-{}", m.starts_at),
        title: m.title.clone(),
        starts_at: m.starts_at,
    });
    let mut out = Vec::new();
    let mut last: Option<&str> = None;
    for (i, task) in up_next.iter().enumerate() {
        if let (Some(line), Some(m)) = (&meeting_line, meeting) {
            if m.index == i {
                out.push(line.clone());
            }
        }
        if divided && last != Some(task.bucket_id.as_str()) {
            out.push(UpNextLine::Divider {
                key: format!("div-{i}-{}", task.bucket_id),
                project_id: task.bucket_id.clone(),
            });
        }
        last = Some(&task.bucket_id);
        out.push(UpNextLine::Task {
            key: task.id.clone(),
            task: task.clone(),
            number: i + 1,
        });
    }
    if let (Some(line), Some(m)) = (meeting_line, meeting) {
        if m.index >= up_next.len() {
            out.push(line);
        }
    }
    out
}

/// A move inside Up next as the whole line-up's new order (`upNextMove`): the moved task goes
/// right after the Up next task it now follows, or at the top right before the one it now
/// precedes; Now and the rest keep their places. None when nothing moved.
pub fn up_next_move(
    queue_ids: &[&str],
    up_next_ids: &[&str],
    task_id: &str,
    to: i64,
) -> Option<Vec<String>> {
    let from = up_next_ids.iter().position(|id| *id == task_id)?;
    let to = usize::try_from(to).ok()?;
    if to >= up_next_ids.len() || from == to {
        return None;
    }
    let mut order: Vec<&str> = up_next_ids
        .iter()
        .copied()
        .filter(|id| *id != task_id)
        .collect();
    order.insert(to, task_id);
    let mut rest: Vec<&str> = queue_ids
        .iter()
        .copied()
        .filter(|id| *id != task_id)
        .collect();
    let anchor = if to > 0 {
        order.get(to - 1)
    } else {
        order.get(1)
    }?;
    let at = rest.iter().position(|id| id == anchor)?;
    rest.insert(if to > 0 { at + 1 } else { at }, task_id);
    Some(rest.into_iter().map(String::from).collect())
}

/// "· 4 · ~1h": how many, and the estimates that are there (`upNextSummary`).
pub fn up_next_summary(up_next: &[Arc<Task>]) -> String {
    if up_next.is_empty() {
        return String::new();
    }
    let minutes: i64 = up_next.iter().map(|t| estimate_of(t).unwrap_or(0)).sum();
    if minutes > 0 {
        format!("· {} · ~{}", up_next.len(), format_duration(minutes))
    } else {
        format!("· {}", up_next.len())
    }
}

// ── the pill ──

/// What the Per task pill reads from (`pillReading`'s input).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PillInput {
    /// Seconds on the task this sitting.
    pub sitting: f64,
    /// Everything tracked on the task: its saved total plus what isn't saved yet.
    pub total: f64,
    pub estimate_minutes: Option<i64>,
    pub countdown: bool,
}

/// What the Per task pill says next to its clock (`PillReading`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PillReading {
    /// "18:02", or the countdown "26:58", or "+2:10" past it.
    pub clock: String,
    /// "of ~45m", "~12m left", "+5m"; None with no estimate.
    pub note: Option<String>,
    /// Past the estimate: still neutral (never red), only the words change.
    pub over: bool,
}

/// The Per task pill (REPLAN 62, 62a, 63; `pillReading`).
pub fn pill_reading(input: PillInput) -> PillReading {
    let sitting = (input.sitting.floor() as i64).max(0);
    let total = sitting.max(input.total.floor() as i64);
    let est = input
        .estimate_minutes
        .filter(|e| *e > 0)
        .map_or(0, |e| e * 60);
    let reading =
        |clock: String, note: Option<String>, over: bool| PillReading { clock, note, over };
    if est == 0 {
        return reading(format_focus_clock(sitting), None, false);
    }
    let left = est - total;
    let ceil_minutes = |secs: i64| (secs + 59).div_euclid(60);
    if input.countdown {
        return if left > 0 {
            reading(format_focus_clock(left), Some("left".into()), false)
        } else {
            reading(format!("+{}", format_focus_clock(-left)), None, true)
        };
    }
    if left < 0 {
        let note = format!("+{}", format_duration(ceil_minutes(-left)));
        return reading(format_focus_clock(sitting), Some(note), true);
    }
    let note = if total - sitting >= 60 {
        format!("~{} left", format_duration(ceil_minutes(left)))
    } else {
        format!("of ~{}", format_duration(est / 60))
    };
    reading(format_focus_clock(sitting), Some(note), false)
}

// ── the empty state and the done line ──

/// One of today's scheduled tasks on the empty state (`ScheduledToday`).
#[derive(Clone, Debug, PartialEq)]
pub struct ScheduledToday {
    pub task: Arc<Task>,
    pub at: i64,
}

/// What `scheduled_today` reads.
#[derive(Clone, Copy, Debug)]
pub struct ScheduledTodayInput<'a> {
    pub tasks: &'a [Arc<Task>],
    pub sessions: &'a [TaskSession],
    pub me: Option<&'a str>,
    /// Now in the device's zone: "today" is its day.
    pub now: &'a ZonedDateTime,
    pub queued_ids: &'a HashSet<String>,
}

/// "Or start from what's scheduled today" (call 66; `scheduledToday`): my open tasks with a work
/// session today (or, with no session known, their scheduled time today), each once at its first
/// time, in time order. Queued and Backlog tasks stay out; a session is mine or nobody's.
pub fn scheduled_today(input: ScheduledTodayInput<'_>) -> Vec<ScheduledToday> {
    let ScheduledTodayInput {
        tasks,
        sessions,
        me,
        now,
        queued_ids,
    } = input;
    let tz = now.time_zone().clone();
    let start = now.start_of_day().map(|z| z.timestamp().as_millisecond());
    let end = now
        .date()
        .tomorrow()
        .ok()
        .and_then(|d| d.to_zoned_datetime(tz).ok())
        .map(|z| z.timestamp().as_millisecond());
    let (Ok(start), Some(end)) = (start, end) else {
        return Vec::new();
    };
    let today = |iso: &str| ms_of(iso).filter(|ms| *ms >= start && *ms < end);
    let mut first: Vec<(String, i64)> = Vec::new();
    let mut take = |task_id: &str, at: i64| match first.iter_mut().find(|(id, _)| id == task_id) {
        Some(entry) => entry.1 = entry.1.min(at),
        None => first.push((task_id.to_string(), at)),
    };
    let mut with_sessions: HashSet<&str> = HashSet::new();
    for s in sessions {
        with_sessions.insert(&s.task_id);
        if someone_else(s.user_id.as_deref(), me) {
            continue;
        }
        if let Some(at) = today(&s.starts_at) {
            take(&s.task_id, at);
        }
    }
    for t in tasks {
        let Some(scheduled) = t.scheduled_at.as_deref() else {
            continue;
        };
        if with_sessions.contains(t.id.as_str()) || someone_else(t.assignee_id.as_deref(), me) {
            continue;
        }
        if let Some(at) = today(scheduled) {
            take(&t.id, at);
        }
    }
    let by_id: HashMap<&str, &Arc<Task>> = tasks.iter().map(|t| (t.id.as_str(), t)).collect();
    let mut out: Vec<ScheduledToday> = first
        .into_iter()
        .filter_map(|(id, at)| {
            let task = by_id.get(id.as_str())?;
            let category = task.category();
            let skip = task.deleted_at.is_some()
                || queued_ids.contains(&id)
                || category.is_closed()
                || category == moduo_contracts::vocab::TaskStatusCategory::Backlog
                || is_unsaved_task_id(&id);
            (!skip).then(|| ScheduledToday {
                task: (*task).clone(),
                at,
            })
        })
        .collect();
    out.sort_by(|a, b| {
        a.at.cmp(&b.at)
            .then_with(|| a.task.title.cmp(&b.task.title))
    });
    out
}

/// The done line ("2 done · 1h 12m"); under Off just the count (`doneLineText`).
pub fn done_line_text(done: usize, seconds: i64, timed: bool) -> String {
    let count = format!("{done} done");
    if !timed || seconds < 60 {
        return count;
    }
    format!("{count} · {}", format_duration(seconds / 60))
}

// ── the next meeting (TV-F8, call 64) ──

/// A meeting shows when it starts within two hours, or before the line-up runs out.
pub const MEETING_HORIZON_MS: i64 = 2 * 60 * 60_000;

/// The next meeting I'm attending: its title and start, epoch ms (`NextMeeting`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NextMeeting {
    pub title: String,
    pub starts_at: i64,
}

/// The calendar event fields the meeting divider reads (`MeetingEvent`). The Calendar has no
/// Rust model yet, so this is the TS `Pick<CalendarEventModel, …>` as a struct.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MeetingEvent {
    pub id: String,
    pub title: String,
    pub starts_at: String,
    pub ends_at: String,
    pub all_day: bool,
    /// An RFC 5545 RRULE body (no "RRULE:" prefix), or None for a one-off.
    pub rrule: Option<String>,
    pub status: String,
    pub deleted_at: Option<String>,
    pub owner_id: String,
}

/// What `next_meeting` reads.
#[derive(Clone, Copy, Debug)]
pub struct NextMeetingInput<'a> {
    pub me: Option<&'a str>,
    pub now_ms: i64,
    pub horizon_ms: Option<i64>,
    /// The device's zone (IANA), for the wall-clock expansion of a series.
    pub zone: &'a str,
}

/// Most occurrences one series yields in the window (`MAX_OCCURRENCES`).
const MAX_OCCURRENCES: u16 = 100;

/// The starts (epoch ms) of `event`'s occurrences overlapping [from, to) (`expandEventOccurrences`,
/// exdates aside): wall-clock in `zone`; a malformed rule reads as a one-off.
fn occurrence_starts(event: &MeetingEvent, from: i64, to: i64, zone: &str) -> Vec<i64> {
    let (Some(start), Some(end)) = (ms_of(&event.starts_at), ms_of(&event.ends_at)) else {
        return Vec::new();
    };
    let duration = (end - start).max(0);
    let single = || {
        if start < to && end > from {
            vec![start]
        } else {
            Vec::new()
        }
    };
    let Some(rule) = event.rrule.as_deref().filter(|r| !r.is_empty()) else {
        return single();
    };
    let floating = |ms: i64| {
        Timestamp::from_millisecond(ms)
            .ok()
            .map(|t| to_floating(t, zone))
    };
    let (Some(anchor), Some(lo), Some(hi)) =
        (floating(start), floating(from - duration), floating(to))
    else {
        return single();
    };
    let text = format!(
        "DTSTART:{}\nRRULE:{rule}",
        anchor.strftime("%Y%m%dT%H%M%SZ")
    );
    let Ok(set) = text.parse::<rrule::RRuleSet>() else {
        return single();
    };
    let utc = |t: Timestamp| {
        rrule::Tz::UTC
            .timestamp_millis_opt(t.as_millisecond())
            .single()
    };
    let (Some(lo), Some(hi)) = (utc(lo), utc(hi)) else {
        return single();
    };
    set.after(lo)
        .before(hi)
        .all(MAX_OCCURRENCES)
        .dates
        .into_iter()
        .filter_map(|d| Timestamp::from_millisecond(d.timestamp_millis()).ok())
        .map(|t| from_floating(t, zone).as_millisecond())
        .filter(|s| *s < to && s + duration > from)
        .collect()
}

/// The next event I'm attending (64; `nextMeeting`): my own calendar's timed events, not
/// cancelled, starting after now and within two hours (or `horizon_ms` when longer).
pub fn next_meeting(events: &[MeetingEvent], input: NextMeetingInput<'_>) -> Option<NextMeeting> {
    let me = input.me?;
    let now = input.now_ms;
    let until = now + input.horizon_ms.unwrap_or(0).max(MEETING_HORIZON_MS);
    let mut best: Option<NextMeeting> = None;
    for e in events {
        if e.deleted_at.is_some() || e.all_day || e.status == "cancelled" || e.owner_id != me {
            continue;
        }
        for start in occurrence_starts(e, now, until, input.zone) {
            if start <= now || start > until {
                continue;
            }
            if best.as_ref().is_none_or(|b| start < b.starts_at) {
                let title = e.title.trim();
                let title = if title.is_empty() { "A meeting" } else { title };
                best = Some(NextMeeting {
                    title: title.into(),
                    starts_at: start,
                });
            }
        }
    }
    best
}

/// What `meeting_slot` reads.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MeetingSlotInput {
    pub now_ms: i64,
    pub starts_at: i64,
    pub has_now: bool,
    pub now_left_minutes: Option<f64>,
}

/// Where the meeting divider goes (64; `meetingSlot`): the index in Up next it goes before, after
/// the tasks whose estimates fit (Now's remaining estimate first). An unknown estimate stops it.
pub fn meeting_slot(up_next: &[Arc<Task>], input: MeetingSlotInput) -> usize {
    if input.has_now && input.now_left_minutes.is_none() {
        return 0;
    }
    let mut free =
        (input.starts_at - input.now_ms) as f64 / 60_000.0 - input.now_left_minutes.unwrap_or(0.0);
    for (i, t) in up_next.iter().enumerate() {
        let Some(est) = estimate_of(t).filter(|e| *e > 0) else {
            return i;
        };
        free -= est as f64;
        if free < 0.0 {
            return i;
        }
    }
    up_next.len()
}

/// Minutes left of a task's estimate, tracked and unsaved seconds off (`minutesLeft`).
pub fn minutes_left(task: &Task, unsaved_seconds: f64) -> Option<f64> {
    let est = estimate_of(task).filter(|e| *e > 0)?;
    Some((est as f64 - (task.time_spent_seconds as f64 + unsaved_seconds) / 60.0).max(0.0))
}

// ── Arrange by project (TV-F8, calls 57, 62) ──

/// How many times a sequence changes project (`projectSwitches`).
pub fn project_switches(project_ids: &[&str]) -> usize {
    project_ids.windows(2).filter(|w| w[0] != w[1]).count()
}

/// Up next grouped by project, and how many switches that saves (`Arrangement`).
#[derive(Clone, Debug, PartialEq)]
pub struct Arrangement {
    pub order: Vec<Arc<Task>>,
    pub saved: usize,
}

/// "Arrange by project" (57; `arrangeByProject`): Now's project first, then projects holding a
/// high-priority task, then the rest as they first appear; your order kept inside each group.
pub fn arrange_by_project(now: Option<&Task>, up_next: &[Arc<Task>]) -> Arrangement {
    let mut groups: Vec<(&str, Vec<&Arc<Task>>)> = Vec::new();
    for t in up_next {
        match groups.iter_mut().find(|(k, _)| *k == t.bucket_id) {
            Some((_, list)) => list.push(t),
            None => groups.push((&t.bucket_id, vec![t])),
        }
    }
    let rank = |key: &str, list: &[&Arc<Task>]| {
        if now.is_some_and(|n| n.bucket_id == key) {
            0
        } else if list.iter().any(|t| is_high(t)) {
            1
        } else {
            2
        }
    };
    // A stable sort keeps first appearance inside a rank.
    groups.sort_by_key(|(key, list)| rank(key, list));
    let order: Vec<Arc<Task>> = groups.into_iter().flat_map(|(_, l)| l).cloned().collect();
    let head: Vec<&str> = now.map(|n| n.bucket_id.as_str()).into_iter().collect();
    let switches = |list: &[Arc<Task>]| {
        let ids: Vec<&str> = head
            .iter()
            .copied()
            .chain(list.iter().map(|t| t.bucket_id.as_str()))
            .collect();
        project_switches(&ids)
    };
    let saved = switches(up_next).saturating_sub(switches(&order));
    Arrangement { order, saved }
}

/// The header offers "Arrange by project" only when it saves this many switches (62).
pub const ARRANGE_MIN_SAVED: usize = 2;

/// The whole line-up after arranging: the Up next tasks take Up next's slots in their new order;
/// Now and the rest keep their places (`arrangedQueue`).
pub fn arranged_queue(
    queue_ids: &[&str],
    up_next_ids: &[&str],
    arranged_ids: &[&str],
) -> Vec<String> {
    let moving: HashSet<&str> = up_next_ids.iter().copied().collect();
    let mut next = arranged_ids.iter();
    queue_ids
        .iter()
        .map(|id| {
            if moving.contains(id) {
                next.next().unwrap_or(id).to_string()
            } else {
                id.to_string()
            }
        })
        .collect()
}

// ── the along-the-way offer (TV-F8, calls 57, 59a) ──

/// Quick tasks only: an estimate of this many minutes or less (57).
pub const ALONG_THE_WAY_MAX_MINUTES: i64 = 15;

/// After this many "Not now"s on one task, its offer becomes Shrink · Move · Let go (57).
pub const NOT_NOWS_TO_ASK: usize = 3;

/// What `along_the_way_offer` reads.
#[derive(Clone, Copy, Debug)]
pub struct AlongTheWayInput<'a> {
    pub leaving: &'a Task,
    pub next: Option<&'a Task>,
    pub tasks: &'a [Arc<Task>],
    pub lineup: &'a HashSet<String>,
    pub me: Option<&'a str>,
    pub blocked: &'a HashSet<String>,
    pub waiting: &'a HashSet<String>,
}

/// The one quick task offered between two tasks in different projects (57, 59a;
/// `alongTheWayOffer`): open, from the project you're leaving, 15 minutes or less, yours or
/// nobody's, not lined up, blocked or waiting. High priority, then soonest due, then smallest.
pub fn along_the_way_offer(input: AlongTheWayInput<'_>) -> Option<Arc<Task>> {
    let leaving = input.leaving;
    let next = input.next?;
    if next.bucket_id == leaving.bucket_id {
        return None;
    }
    let mut fits: Vec<&Arc<Task>> = input
        .tasks
        .iter()
        .filter(|t| {
            t.bucket_id == leaving.bucket_id
                && t.id != leaving.id
                && t.parent_id.as_deref() != Some(leaving.id.as_str())
                && t.deleted_at.is_none()
                && !is_unsaved_task_id(&t.id)
                && is_open_task(t)
                && !input.lineup.contains(&t.id)
                && !someone_else(t.assignee_id.as_deref(), input.me)
                && !input.blocked.contains(&t.id)
                && !input.waiting.contains(&t.id)
                && estimate_of(t).is_some_and(|e| e > 0 && e <= ALONG_THE_WAY_MAX_MINUTES)
        })
        .collect();
    let due = |t: &Task| t.due_date.clone().unwrap_or_else(|| "9999-12-31".into());
    fits.sort_by(|a, b| {
        is_high(b)
            .cmp(&is_high(a))
            .then_with(|| due(a).cmp(&due(b)))
            .then_with(|| {
                estimate_of(a)
                    .unwrap_or(0)
                    .cmp(&estimate_of(b).unwrap_or(0))
            })
            .then_with(|| a.position.cmp(&b.position))
    });
    fits.first().map(|t| (*t).clone())
}

// ── In flight (TV-F8; call 5's reshape of TV-F4) ──

/// One card of In flight: a hand-off, or my agent's work on a task (`InFlightItem`).
#[derive(Clone, Debug, PartialEq)]
pub struct InFlightItem {
    pub task: Arc<Task>,
    /// Its live Waiting on… entries, oldest first.
    pub waiting: Vec<TaskWaitingEntry>,
    /// My newest live agent session on it, if any.
    pub agent: Option<AgentSession>,
    /// When the wait (or the agent's run) began.
    pub since: String,
    /// My next check-back (epoch ms), if one is ahead.
    pub next_check_back: Option<i64>,
    /// A check-back passed with none ahead: time to look (the card brightens).
    pub due: bool,
    /// Due, or my agent needs me, is ready or failed.
    pub attention: bool,
}

/// What `in_flight_items` reads.
#[derive(Clone, Copy, Debug)]
pub struct InFlightInput<'a> {
    pub tasks: &'a [Arc<Task>],
    pub waiting: &'a [TaskWaitingEntry],
    pub reminders: &'a [TaskReminder],
    pub agent_sessions: &'a [AgentSession],
    pub lineup: &'a HashSet<String>,
    pub me: Option<&'a str>,
    pub now_ms: i64,
}

/// What's in flight for me (call 5; `inFlightItems`): open tasks waiting on something I put
/// there, my lined-up tasks that wait on anything, and tasks my agent sessions are on. Cards
/// that need me first, then the longest-waiting.
pub fn in_flight_items(input: InFlightInput<'_>) -> Vec<InFlightItem> {
    let Some(me) = input.me else {
        return Vec::new();
    };
    let mut by_task: HashMap<&str, Vec<&TaskWaitingEntry>> = HashMap::new();
    for w in input.waiting {
        by_task.entry(&w.task_id).or_default().push(w);
    }
    let mut agents: HashMap<&str, &AgentSession> = HashMap::new();
    for s in input.agent_sessions {
        if s.deleted_at.is_some() || s.stopped_at.is_some() || s.user_id != me {
            continue;
        }
        let newer = agents
            .get(s.task_id.as_str())
            .is_none_or(|p| s.updated_at > p.updated_at);
        if newer {
            agents.insert(&s.task_id, s);
        }
    }
    let mut out = Vec::new();
    for task in input.tasks {
        if task.deleted_at.is_some() || !is_open_task(task) || is_unsaved_task_id(&task.id) {
            continue;
        }
        let mut waits: Vec<TaskWaitingEntry> = by_task
            .get(task.id.as_str())
            .map(|l| l.iter().map(|w| (*w).clone()).collect())
            .unwrap_or_default();
        waits.sort_by(|a, b| a.since.cmp(&b.since));
        let mine = waits.iter().any(|w| w.created_by.as_deref() == Some(me));
        let agent = agents.get(task.id.as_str()).map(|s| (*s).clone());
        if !mine && !(!waits.is_empty() && input.lineup.contains(&task.id)) && agent.is_none() {
            continue;
        }
        let since = waits
            .first()
            .map(|w| w.since.clone())
            .or_else(|| agent.as_ref().map(|a| a.started_at.clone()))
            .unwrap_or_else(|| task.updated_at.clone());
        let since_ms = ms_of(&since);
        let mut next: Option<i64> = None;
        let mut passed = false;
        if !waits.is_empty() {
            for r in input.reminders {
                if r.task_id != task.id || r.user_id != me || r.suspended_at.is_some() {
                    continue;
                }
                let Some(at) = r.at.as_deref().and_then(ms_of) else {
                    continue;
                };
                // A check-back is set for after the wait began (a minute's slack for clocks).
                if since_ms.is_some_and(|s| at < s - 60_000) {
                    continue;
                }
                if at <= input.now_ms {
                    passed = true;
                } else if next.is_none_or(|n| at < n) {
                    next = Some(at);
                }
            }
        }
        let due = passed && next.is_none();
        let attention = due
            || agent
                .as_ref()
                .is_some_and(|a| a.state != AgentSessionState::Working);
        out.push(InFlightItem {
            task: task.clone(),
            waiting: waits,
            agent,
            since,
            next_check_back: next,
            due,
            attention,
        });
    }
    out.sort_by(|a, b| {
        b.attention
            .cmp(&a.attention)
            .then_with(|| a.since.cmp(&b.since))
    });
    out
}

/// The tasks that wait on anything: lined up, they're In flight, not Up next (`waitingTaskIds`).
pub fn waiting_task_ids(waiting: &[TaskWaitingEntry]) -> HashSet<String> {
    waiting.iter().map(|w| w.task_id.clone()).collect()
}
