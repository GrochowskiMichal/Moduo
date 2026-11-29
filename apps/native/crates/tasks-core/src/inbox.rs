//! The Inbox's triage (`inbox-triage.ts`, tasks-v3 §8; TV-U15), pure: the four keys (1 Accept, 2 Decline,
//! 3 Duplicate of…, H Snooze), snoozes that come back on their day or as soon as someone comments,
//! Decline's two ways, where a task came from, and the comment a Duplicate leaves.
//!
//! The traps this file exists for:
//!   - **The keys never act with a modifier** (⌘1 switches modules; ⌥1 is the OS's).
//!   - **A snooze with no comment stamp now holds**: only a stamp that moved wakes it (at a boot the
//!     comments aren't read yet).

use std::collections::HashMap;

use jiff::civil::Date;
use jiff::ZonedDateTime;
use moduo_contracts::model::Task;

use crate::dates::{format_date, format_day};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TriageAction {
    Accept,
    Decline,
    Duplicate,
    Snooze,
}

/// The triage actions in the bottom bar's order, with their keys.
pub const TRIAGE_ACTIONS: [(TriageAction, &str, &str); 4] = [
    (TriageAction::Accept, "Accept", "1"),
    (TriageAction::Decline, "Decline", "2"),
    (TriageAction::Duplicate, "Duplicate", "3"),
    (TriageAction::Snooze, "Snooze", "H"),
];

/// The triage action a key asks for (no modifiers), or None.
pub fn triage_action_for(key: &str, meta: bool, ctrl: bool, alt: bool) -> Option<TriageAction> {
    if meta || ctrl || alt {
        return None;
    }
    match key {
        "1" => Some(TriageAction::Accept),
        "2" => Some(TriageAction::Decline),
        "3" => Some(TriageAction::Duplicate),
        "h" | "H" => Some(TriageAction::Snooze),
        _ => None,
    }
}

/// One snooze (`TasksInboxSnooze`): until a day, and the comment stamp when it was made.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct InboxSnooze {
    pub until: String,
    pub stamp: Option<String>,
}

/// Whether a snooze still holds: before its day, and no comment since.
pub fn snooze_holds(entry: &InboxSnooze, today: &str, stamp_now: Option<&str>) -> bool {
    if entry.until.as_str() <= today {
        return false;
    }
    stamp_now.is_none() || stamp_now == entry.stamp.as_deref()
}

/// The Inbox's open tasks split by their snoozes.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SnoozeSplit {
    pub active: Vec<String>,
    /// Folded into "Snoozed · n", in the order they come back.
    pub snoozed: Vec<String>,
    /// Their snooze ended: back on top.
    pub woken: Vec<String>,
    /// Snoozes of tasks no longer in the Inbox: forgotten.
    pub stale: Vec<String>,
}

pub fn split_snoozed(
    tasks: &[String],
    snoozes: &[(String, InboxSnooze)],
    today: &str,
    stamps: &HashMap<String, String>,
) -> SnoozeSplit {
    let mut out = SnoozeSplit {
        stale: snoozes
            .iter()
            .filter(|(id, _)| !tasks.contains(id))
            .map(|(id, _)| id.clone())
            .collect(),
        ..SnoozeSplit::default()
    };
    let entry = |id: &str| snoozes.iter().find(|(s, _)| s == id).map(|(_, e)| e);
    for id in tasks {
        match entry(id) {
            None => out.active.push(id.clone()),
            Some(e) if snooze_holds(e, today, stamps.get(id).map(String::as_str)) => {
                out.snoozed.push(id.clone())
            }
            Some(_) => {
                out.woken.push(id.clone());
                out.active.push(id.clone());
            }
        }
    }
    out.snoozed.sort_by(|a, b| {
        let (x, y) = (
            entry(a).map(|e| e.until.clone()),
            entry(b).map(|e| e.until.clone()),
        );
        x.cmp(&y)
    });
    out
}

/// Snooze's choices: Tomorrow, and Next week (the coming week's first day; `week_start` 0 is
/// Sunday, 1 Monday).
pub fn snooze_choices(now: &ZonedDateTime, week_start: i8) -> Vec<(String, String)> {
    let today = now.date();
    let day = |n: i64| {
        today
            .checked_add(jiff::Span::new().days(n))
            .unwrap_or(today)
    };
    let wd = today.weekday().to_sunday_zero_offset();
    // Days left in this week, then the next week's first day.
    let left = (week_start - wd - 1).rem_euclid(7) as i64;
    let tomorrow = day(1);
    let next_week = day(left + 1);
    let mut out = vec![("Tomorrow".to_string(), tomorrow.to_string())];
    if next_week != tomorrow && next_week > today {
        out.push(("Next week".to_string(), next_week.to_string()));
    }
    out
}

/// A snooze choice's calendar day: "Wed, Oct 14".
pub fn snooze_day_label(until: &str, now: &ZonedDateTime) -> String {
    match until.parse::<Date>() {
        Ok(d) => format!("{}, {}", d.strftime("%a"), format_date(d, now.date())),
        Err(_) => until.to_string(),
    }
}

/// A snoozed row's date words: "until Tomorrow", "until Mon", "until Nov 3".
pub fn snoozed_until_label(until: &str, now: &ZonedDateTime) -> String {
    match until.parse::<Date>() {
        Ok(d) => format!("until {}", format_day(d, now.date())),
        Err(_) => format!("until {until}"),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeclineMode {
    /// Someone else's task goes back to them with a note.
    HandBack,
    /// Your own (or one whose maker isn't known) becomes Won't do.
    WontDo,
}

pub fn decline_mode(task: &Task, me: Option<&str>) -> DeclineMode {
    match me {
        Some(me)
            if !task.creator_unknown && !task.creator_id.is_empty() && task.creator_id != me =>
        {
            DeclineMode::HandBack
        }
        _ => DeclineMode::WontDo,
    }
}

/// The comment a declined task carries back: "Declined by Maciej: not mine".
pub fn decline_comment(by_name: &str, note: &str) -> String {
    match note.trim() {
        "" => format!("Declined by {by_name}."),
        n => format!("Declined by {by_name}: {n}"),
    }
}

/// Where an Inbox task came from: "from Mike", "via Claude Desktop", "from Mike via Cursor".
pub fn inbox_source_label(
    task: &Task,
    me: Option<&str>,
    first_name_of: &dyn Fn(&str) -> Option<String>,
    agent_via: Option<&str>,
) -> Option<String> {
    let via = agent_via.map(|a| format!("via {a}"));
    let from_other = !task.creator_unknown
        && !task.creator_id.is_empty()
        && me.is_some_and(|m| m != task.creator_id);
    let name = from_other
        .then(|| first_name_of(&task.creator_id))
        .flatten();
    match (name, via) {
        (Some(n), Some(v)) => Some(format!("from {n} {v}")),
        (Some(n), None) => Some(format!("from {n}")),
        (None, v) => v,
    }
}

/// The key's name in a key-made trail row's label ("Alex · via Claude Desktop" → "Claude Desktop").
pub fn agent_via_of(label: Option<&str>) -> Option<String> {
    let text = label.unwrap_or("").trim();
    if text.is_empty() {
        return None;
    }
    let name = match text.find(" · via ") {
        Some(at) => text[at + " · via ".len()..].trim(),
        None => text,
    };
    (!name.is_empty()).then(|| name.to_string())
}

/// The comment "Duplicate of…" leaves on the task it keeps, the duplicate's comments copied over.
pub fn duplicate_comment(duplicate_title: &str, comments: &[(&str, &str)]) -> String {
    let title = if duplicate_title.is_empty() {
        "Untitled"
    } else {
        duplicate_title
    };
    let head = format!("Merged “{title}” into this task.");
    let lines: Vec<String> = comments
        .iter()
        .map(|(a, b)| (a, b.trim()))
        .filter(|(_, b)| !b.is_empty())
        .map(|(a, b)| format!("{a}: {b}"))
        .collect();
    if lines.is_empty() {
        head
    } else {
        format!("{head}\n\n{}", lines.join("\n\n"))
    }
}
