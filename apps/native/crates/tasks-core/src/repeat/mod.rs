//! The repeat picker's rules (`repeat.ts`, Tasks v3 call 27i) and the capture pill's presets
//! (`parse/recurrence.ts`): presets, a Custom rule (frequency, interval, days, the nth weekday, an
//! end, on schedule or after completion) and the one plain summary line ("Every 3rd Friday, until
//! Dec 15"). Rules are RRULE strings the server's engine and rrule.js both read (TV-D8).
//!
//! The trap (HV-15 509-4): "Ends on Dec 15" is written `UNTIL=20261215T235959Z`, the person's wall
//! clock at the end of that day, never shifted to a zone; reading it back gives the same day. The
//! strings are written in rrule.js's order (FREQ, INTERVAL, the BY parts, then UNTIL or COUNT).

pub mod history;
pub mod recurrence;

use jiff::civil::{Date, DateTime};
use jiff::tz::TimeZone;
use jiff::{Timestamp, ToSpan};
use moduo_contracts::task_rows::iso_string;

use crate::dates::format_date;
use crate::repeat::recurrence::{occurrence_after, RecurrenceRule, ONE_SECOND};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RepeatFrequency {
    Daily,
    Weekly,
    Monthly,
    Yearly,
}

impl RepeatFrequency {
    fn word(self) -> &'static str {
        match self {
            RepeatFrequency::Daily => "DAILY",
            RepeatFrequency::Weekly => "WEEKLY",
            RepeatFrequency::Monthly => "MONTHLY",
            RepeatFrequency::Yearly => "YEARLY",
        }
    }
}

/// Weekdays as RRULE writes them, Monday first.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum WeekdayCode {
    Mo,
    Tu,
    We,
    Th,
    Fr,
    Sa,
    Su,
}

pub const WEEKDAYS: [WeekdayCode; 7] = [
    WeekdayCode::Mo,
    WeekdayCode::Tu,
    WeekdayCode::We,
    WeekdayCode::Th,
    WeekdayCode::Fr,
    WeekdayCode::Sa,
    WeekdayCode::Su,
];

impl WeekdayCode {
    pub fn code(self) -> &'static str {
        ["MO", "TU", "WE", "TH", "FR", "SA", "SU"][self as usize]
    }

    pub fn parse(code: &str) -> Option<Self> {
        WEEKDAYS
            .iter()
            .copied()
            .find(|d| d.code().eq_ignore_ascii_case(code))
    }

    fn name(self) -> &'static str {
        [
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
            "Sunday",
        ][self as usize]
    }

    fn short(self) -> &'static str {
        &self.name()[..3]
    }
}

/// Monthly: on a day of the month, or on the nth weekday (-1 = the last).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum MonthlyRule {
    Day(i64),
    Nth(i64, WeekdayCode),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RepeatEnd {
    Never,
    /// The last local day (YYYY-MM-DD) it may come back.
    Until(String),
    Count(i64),
}

/// What the Custom form edits (`RepeatSpec`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RepeatSpec {
    pub frequency: RepeatFrequency,
    /// Every n days / weeks / months / years (1–999).
    pub interval: i64,
    /// Weekly: which days (empty = the anchor's day).
    pub weekdays: Vec<WeekdayCode>,
    pub monthly: MonthlyRule,
    pub end: RepeatEnd,
    /// On the schedule, or counted from when it was done (27b).
    pub after_completion: bool,
}

/// The RRULE body for a spec, no DTSTART line (`specToRrule`).
pub fn spec_to_rrule(spec: &RepeatSpec) -> String {
    let mut parts = vec![
        format!("FREQ={}", spec.frequency.word()),
        format!("INTERVAL={}", spec.interval.clamp(1, 999)),
    ];
    if spec.frequency == RepeatFrequency::Weekly && !spec.weekdays.is_empty() {
        let days: Vec<&str> = spec.weekdays.iter().map(|d| d.code()).collect();
        parts.push(format!("BYDAY={}", days.join(",")));
    }
    if spec.frequency == RepeatFrequency::Monthly {
        match &spec.monthly {
            MonthlyRule::Day(day) => parts.push(format!("BYMONTHDAY={}", day.clamp(&1, &31))),
            MonthlyRule::Nth(nth, day) => {
                let sign = if *nth > 0 { "+" } else { "" };
                parts.push(format!("BYDAY={sign}{nth}{}", day.code()));
            }
        }
    }
    match &spec.end {
        // The person's wall clock at the end of the day, as written (both engines float it).
        RepeatEnd::Until(day) => parts.push(format!("UNTIL={}T235959Z", day.replace('-', ""))),
        RepeatEnd::Count(n) => parts.push(format!("COUNT={}", n.clamp(&1, &999))),
        RepeatEnd::Never => {}
    }
    parts.join(";")
}

/// The picker's default "On a date" end: 30 days from today on this device's calendar
/// (`defaultEndDay`), from the local wall clock `now`.
pub fn default_end_day(now: DateTime) -> String {
    now.date()
        .checked_add(30.days())
        .map_or_else(|_| now.date().to_string(), |d| d.to_string())
}

fn parse_parts(rrule: &str) -> Option<Vec<(String, String)>> {
    let body = rrule
        .lines()
        .map(str::trim)
        .find(|l| !l.to_uppercase().starts_with("DTSTART"))?;
    let body = body.strip_prefix("RRULE:").unwrap_or(body);
    body.split(';')
        .filter(|p| !p.trim().is_empty())
        .map(|p| {
            let (k, v) = p.split_once('=')?;
            Some((k.trim().to_uppercase(), v.trim().to_string()))
        })
        .collect()
}

/// "+3FR" → (Some(3), FR); "MO" → (None, MO).
fn parse_byday(item: &str) -> Option<(Option<i64>, WeekdayCode)> {
    let split = item.len().checked_sub(2)?;
    let (n, code) = item.split_at(split);
    let day = WeekdayCode::parse(code)?;
    if n.is_empty() {
        return Some((None, day));
    }
    Some((Some(n.trim_start_matches('+').parse().ok()?), day))
}

/// The spec a stored rule reads as, or None when the form can't show it (`rruleToSpec`).
pub fn rrule_to_spec(rule: &RecurrenceRule) -> Option<RepeatSpec> {
    let parts = parse_parts(&rule.rrule)?;
    let get = |key: &str| {
        parts
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.as_str())
    };
    let frequency = match get("FREQ")?.to_uppercase().as_str() {
        "DAILY" => RepeatFrequency::Daily,
        "WEEKLY" => RepeatFrequency::Weekly,
        "MONTHLY" => RepeatFrequency::Monthly,
        "YEARLY" => RepeatFrequency::Yearly,
        _ => return None,
    };
    let days: Vec<(Option<i64>, WeekdayCode)> = get("BYDAY")
        .map(|v| v.split(',').filter_map(parse_byday).collect())
        .unwrap_or_default();
    let month_day = get("BYMONTHDAY").and_then(|v| v.split(',').next()?.parse::<i64>().ok());
    let nth = days
        .iter()
        .find_map(|(n, d)| n.filter(|n| *n != 0).map(|n| (n, *d)));
    let monthly = match (frequency, nth) {
        (RepeatFrequency::Monthly, Some((n, d))) => MonthlyRule::Nth(n, d),
        _ => MonthlyRule::Day(month_day.unwrap_or(1)),
    };
    let end = if let Some(until) = get("UNTIL").filter(|u| u.len() >= 8) {
        // UNTIL's digits are the local wall clock: its day is the picked local day.
        RepeatEnd::Until(format!("{}-{}-{}", &until[..4], &until[4..6], &until[6..8]))
    } else if let Some(count) = get("COUNT").and_then(|c| c.parse::<i64>().ok()) {
        RepeatEnd::Count(count)
    } else {
        RepeatEnd::Never
    };
    Some(RepeatSpec {
        frequency,
        interval: get("INTERVAL").and_then(|v| v.parse().ok()).unwrap_or(1),
        weekdays: if frequency == RepeatFrequency::Weekly {
            days.iter().map(|(_, d)| *d).collect()
        } else {
            Vec::new()
        },
        monthly,
        end,
        after_completion: rule.is_after_completion(),
    })
}

/// 9:00 today in `tz`: a rule's anchor when the task has no date.
pub fn nine_today(now: Timestamp, tz: &TimeZone) -> Timestamp {
    let date = now.to_zoned_datetime(tz.clone()).date();
    date.at(9, 0, 0, 0)
        .to_zoned_datetime(tz.clone())
        .map_or(now, |z| z.timestamp())
}

fn anchored(rrule: String, anchor: Timestamp) -> RecurrenceRule {
    let dtstart = iso_string(anchor);
    let mut rule = RecurrenceRule::new(&rrule, Some(&dtstart));
    let first = anchor
        .checked_sub(ONE_SECOND)
        .ok()
        .and_then(|before| occurrence_after(&rule, before, None, "UTC"))
        .unwrap_or(anchor);
    rule.next_occurrence = Some(iso_string(first));
    rule
}

/// A rule from a spec, anchored to the task's next date (or `nine_today`) (`ruleFromSpec`).
pub fn rule_from_spec(spec: &RepeatSpec, anchor: Timestamp) -> RecurrenceRule {
    let mut rule = anchored(spec_to_rrule(spec), anchor);
    if spec.after_completion {
        rule.mode = Some("after_completion".into());
    }
    rule
}

/// The capture pill's cadences (`RecurrencePreset`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RecurrencePreset {
    Daily,
    Weekdays,
    Weekly,
    Monthly,
}

impl RecurrencePreset {
    pub const ALL: [RecurrencePreset; 4] = [
        RecurrencePreset::Daily,
        RecurrencePreset::Weekdays,
        RecurrencePreset::Weekly,
        RecurrencePreset::Monthly,
    ];

    pub fn label(self) -> &'static str {
        match self {
            RecurrencePreset::Daily => "Every day",
            RecurrencePreset::Weekdays => "Every weekday",
            RecurrencePreset::Weekly => "Every week",
            RecurrencePreset::Monthly => "Every month",
        }
    }

    fn rrule(self) -> &'static str {
        match self {
            RecurrencePreset::Daily => "FREQ=DAILY;INTERVAL=1",
            RecurrencePreset::Weekdays => "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
            RecurrencePreset::Weekly => "FREQ=WEEKLY;INTERVAL=1",
            RecurrencePreset::Monthly => "FREQ=MONTHLY;INTERVAL=1",
        }
    }
}

/// A rule from a preset, anchored to a scheduled time or 9:00 today (`recurrenceFromPreset`).
pub fn recurrence_from_preset(preset: RecurrencePreset, anchor: Timestamp) -> RecurrenceRule {
    anchored(preset.rrule().to_string(), anchor)
}

fn ordinal(n: i64) -> String {
    match n {
        -1 => "last".into(),
        1 => "1st".into(),
        2 => "2nd".into(),
        3 => "3rd".into(),
        n => format!("{n}th"),
    }
}

fn plural(n: i64, word: &str) -> String {
    if n == 1 {
        word.into()
    } else {
        format!("{n} {word}s")
    }
}

fn day_ordinal(day: i64) -> String {
    let suffix = match (day % 100, day % 10) {
        (11..=13, _) => "th",
        (_, 1) => "st",
        (_, 2) => "nd",
        (_, 3) => "rd",
        _ => "th",
    };
    format!("{day}{suffix}")
}

/// The one plain line a rule reads as (`repeatSummary`): "Every day", "Every 2 weeks on Mon,
/// Wed", "Every 3rd Friday, until Dec 15", "Monthly on the 15th, 10 times", "Every 7 days after
/// it’s done". `today` decides whether the end date names its year.
pub fn repeat_summary(rule: &RecurrenceRule, today: Date) -> String {
    let Some(spec) = rrule_to_spec(rule) else {
        return "Repeats".into();
    };
    let n = spec.interval;
    let mut line = match spec.frequency {
        RepeatFrequency::Daily if n == 1 => "Every day".to_string(),
        RepeatFrequency::Daily => format!("Every {}", plural(n, "day")),
        RepeatFrequency::Weekly => {
            let mut days = spec.weekdays.clone();
            days.sort();
            let weekdays_only = days
                == [
                    WeekdayCode::Mo,
                    WeekdayCode::Tu,
                    WeekdayCode::We,
                    WeekdayCode::Th,
                    WeekdayCode::Fr,
                ];
            if n == 1 && weekdays_only {
                "Every weekday".into()
            } else if let (1, [only]) = (n, days.as_slice()) {
                format!("Every {}", only.name())
            } else {
                let base = if n == 1 {
                    "Every week".to_string()
                } else {
                    format!("Every {}", plural(n, "week"))
                };
                if days.is_empty() {
                    base
                } else {
                    let names: Vec<&str> = days.iter().map(|d| d.short()).collect();
                    format!("{base} on {}", names.join(", "))
                }
            }
        }
        RepeatFrequency::Monthly => match &spec.monthly {
            MonthlyRule::Nth(nth, day) => {
                let what = format!("{} {}", ordinal(*nth), day.name());
                if n == 1 {
                    format!("Every {what}")
                } else {
                    format!("Every {} on the {what}", plural(n, "month"))
                }
            }
            MonthlyRule::Day(day) => {
                let day = day_ordinal(*day);
                if n == 1 {
                    format!("Monthly on the {day}")
                } else {
                    format!("Every {} on the {day}", plural(n, "month"))
                }
            }
        },
        RepeatFrequency::Yearly if n == 1 => "Every year".into(),
        RepeatFrequency::Yearly => format!("Every {}", plural(n, "year")),
    };
    if spec.after_completion {
        line.push_str(" after it’s done");
    }
    match &spec.end {
        RepeatEnd::Until(day) => {
            if let Ok(d) = day.parse::<Date>() {
                line.push_str(&format!(", until {}", format_date(d, today)));
            }
        }
        RepeatEnd::Count(1) => line.push_str(", once"),
        RepeatEnd::Count(c) => line.push_str(&format!(", {c} times")),
        RepeatEnd::Never => {}
    }
    line
}

/// A Custom form's starting point: the task's rule, else weekly on today's weekday
/// (`defaultSpec`).
pub fn default_spec(rule: Option<&RecurrenceRule>, today: Date) -> RepeatSpec {
    if let Some(spec) = rule.and_then(rrule_to_spec) {
        return spec;
    }
    let weekday = WEEKDAYS[today.weekday().to_monday_zero_offset() as usize];
    RepeatSpec {
        frequency: RepeatFrequency::Weekly,
        interval: 1,
        weekdays: vec![weekday],
        monthly: MonthlyRule::Day(i64::from(today.day())),
        end: RepeatEnd::Never,
        after_completion: false,
    }
}
