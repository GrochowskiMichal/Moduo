//! A repeat's cycle history in the detail panel (`repeat-history.ts`, TV-D12's
//! `tasks_op_history`, TV-U13b): the Repeat row's quiet "4 done · last Oct 10", and one line per
//! cycle. Pure.
//!
//! The trap: each person sees only their own time in a cycle, and a cycle is dated by the occurrence
//! it was for (its key), not by when it closed, unless the key is a one-off ("once").

use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::model::TaskCompletion;

use crate::dates::{day_in, format_day, format_tracked};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CycleKind {
    Done,
    Skipped,
}

/// One closed cycle (`TaskCycle`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TaskCycle {
    pub kind: CycleKind,
    pub at: String,
    /// The occurrence it was for, "once", or None.
    pub cycle: Option<String>,
    pub by: Option<String>,
    pub my_seconds: i64,
}

/// One cycle as its line reads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CycleLine {
    pub day: String,
    pub what: String,
    pub mine: Option<String>,
}

fn day_word(iso: &str, now: Timestamp, tz: &TimeZone) -> String {
    let today = now.to_zoned_datetime(tz.clone()).date();
    day_in(iso, tz).map_or_else(String::new, |d| format_day(d, today))
}

/// "4 done · last Oct 10" from the store's completions; "History" with none yet.
pub fn history_summary(
    completions: &[TaskCompletion],
    task_id: &str,
    now: Timestamp,
    tz: &TimeZone,
) -> String {
    let live = completions
        .iter()
        .filter(|c| c.task_id == task_id && c.deleted_at.is_none());
    let (count, last) = live.fold((0, None::<&str>), |(n, last), c| {
        let later = last.is_none_or(|l| c.completed_at.as_str() > l);
        (
            n + 1,
            if later {
                Some(c.completed_at.as_str())
            } else {
                last
            },
        )
    });
    match last {
        Some(last) if count > 0 => format!("{count} done · last {}", day_word(last, now, tz)),
        _ => "History".into(),
    }
}

/// The day a cycle was for: its occurrence when the key is one, else when it closed.
fn cycle_day(cycle: &TaskCycle) -> &str {
    match cycle.cycle.as_deref() {
        Some(key) if key != "once" && key.parse::<Timestamp>().is_ok() => key,
        _ => &cycle.at,
    }
}

/// One cycle's line: "Oct 6 · Done by Mike · your time 25m". `name_of` gives a member's first
/// name, or None.
pub fn cycle_line(
    cycle: &TaskCycle,
    me: Option<&str>,
    name_of: impl Fn(&str) -> Option<String>,
    now: Timestamp,
    tz: &TimeZone,
) -> CycleLine {
    let verb = match cycle.kind {
        CycleKind::Done => "Done",
        CycleKind::Skipped => "Skipped",
    };
    let who = match cycle.by.as_deref() {
        None | Some("") => None,
        Some(by) if Some(by) == me => Some("you".to_string()),
        Some(by) => name_of(by),
    };
    CycleLine {
        day: day_word(cycle_day(cycle), now, tz),
        what: who.map_or_else(|| verb.to_string(), |w| format!("{verb} by {w}")),
        mine: (cycle.my_seconds > 0)
            .then(|| format!("your time {}", format_tracked(cycle.my_seconds))),
    }
}
