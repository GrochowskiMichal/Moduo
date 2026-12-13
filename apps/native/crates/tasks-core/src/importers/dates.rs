//! Dates as exports write them (`dates.ts`). A due date stays the date it was (the same date for
//! everyone, TV-D9); a due time stays the wall clock it was written at. A moment (Trello's and
//! Linear's ISO times) becomes the date and time it was in the person's zone (TV-D14).

use std::sync::LazyLock;

use jiff::civil::{Date, DateTime};
use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime};
use regex::Regex;

use crate::capture_parser::{parse_capture, CaptureParseOptions};
use crate::repeat::recurrence::RecurrenceRule;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DueParts {
    pub due_on: String,
    /// HH:MM, the wall clock it was due at.
    pub due_time: Option<String>,
}

fn valid_day(y: i64, m: i64, d: i64) -> Option<String> {
    let (y, m, d) = (
        i16::try_from(y).ok()?,
        i8::try_from(m).ok()?,
        i8::try_from(d).ok()?,
    );
    Date::new(y, m, d).ok().map(|d| d.to_string())
}

fn num(s: Option<regex::Match<'_>>) -> i64 {
    s.and_then(|m| m.as_str().parse().ok()).unwrap_or(-1)
}

static ISO_DAY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(\d{4})-(\d{2})-(\d{2})").unwrap());
static DATE_ONLY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{4}-\d{2}-\d{2}$").unwrap());

/// "2026-10-20" (or the date at the start of an ISO time).
pub fn iso_day(value: &str) -> Option<String> {
    let m = ISO_DAY.captures(value.trim())?;
    valid_day(num(m.get(1)), num(m.get(2)), num(m.get(3)))
}

/// An ISO moment's date and wall time in `zone`; midnight reads as a date alone.
pub fn due_from_instant(value: &str, zone: &str) -> Option<DueParts> {
    let v = value.trim();
    if v.is_empty() {
        return None;
    }
    // A date alone is that date, never shifted by a zone.
    if DATE_ONLY.is_match(v) {
        return iso_day(v).map(|due_on| DueParts {
            due_on,
            due_time: None,
        });
    }
    let tz = TimeZone::get(zone).unwrap_or(TimeZone::UTC);
    let wall = match v.parse::<Timestamp>() {
        Ok(at) => at.to_zoned_datetime(tz).datetime(),
        // No offset: a wall clock already (the web app reads it as local time).
        Err(_) => v.parse::<DateTime>().ok()?,
    };
    let (h, min) = (wall.hour(), wall.minute());
    Some(DueParts {
        due_on: wall.date().to_string(),
        due_time: (h != 0 || min != 0).then(|| format!("{h:02}:{min:02}")),
    })
}

const MONTHS: [&str; 12] = [
    "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
];

static JIRA_ISO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?").unwrap());
static JIRA_WORDS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"^(\d{1,2})/([A-Za-z]{3})[a-z]*/(\d{2,4})(?:\s+(\d{1,2}):(\d{2})\s*([AaPp][Mm])?)?$",
    )
    .unwrap()
});

/// Jira's export dates: "13/Oct/26 10:15 AM", "13/Oct/2026", "2026-10-13 10:15" — the wall clock
/// of whoever exported it.
pub fn jira_due(value: &str) -> Option<DueParts> {
    let v = value.trim();
    if v.is_empty() {
        return None;
    }
    if let Some(iso) = JIRA_ISO.captures(v) {
        let day = valid_day(num(iso.get(1)), num(iso.get(2)), num(iso.get(3)))?;
        return Some(DueParts {
            due_on: day,
            due_time: clock(iso.get(4), iso.get(5), None),
        });
    }
    let m = JIRA_WORDS.captures(v)?;
    let mon = m.get(2)?.as_str().to_lowercase();
    let month = MONTHS
        .iter()
        .position(|x| *x == mon)
        .map_or(0, |i| i as i64 + 1);
    let y = m.get(3)?.as_str();
    let year = if y.len() == 2 {
        2000 + num(m.get(3))
    } else {
        num(m.get(3))
    };
    let day = valid_day(year, month, num(m.get(1)))?;
    Some(DueParts {
        due_on: day,
        due_time: clock(m.get(4), m.get(5), m.get(6).map(|a| a.as_str())),
    })
}

fn clock(
    h: Option<regex::Match<'_>>,
    min: Option<regex::Match<'_>>,
    ampm: Option<&str>,
) -> Option<String> {
    let (mut hour, minute) = (num(Some(h?)), num(Some(min?)));
    if let Some(a) = ampm {
        let pm = a.eq_ignore_ascii_case("pm");
        if hour == 12 {
            hour = if pm { 12 } else { 0 };
        } else if pm {
            hour += 12;
        }
    }
    if hour > 23 || minute > 59 || (hour == 0 && minute == 0) {
        return None;
    }
    Some(format!("{hour:02}:{minute:02}"))
}

static SLASH: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(\d{1,2})/(\d{1,2})/(\d{4})$").unwrap());

/// US-style exports ("10/20/2026"), Asana's when it isn't ISO.
pub fn slash_due(value: &str) -> Option<DueParts> {
    let m = SLASH.captures(value.trim())?;
    valid_day(num(m.get(3)), num(m.get(1)), num(m.get(2))).map(|due_on| DueParts {
        due_on,
        due_time: None,
    })
}

/// A date in words, as read.
#[derive(Clone, Debug, PartialEq)]
pub enum WordsDue {
    None,
    Date {
        due: DueParts,
        /// Boxed: a rule is far bigger than the other answers.
        recurrence: Option<Box<RecurrenceRule>>,
    },
    /// Words Moduo can't follow: keep them as text.
    Text {
        repeat: bool,
    },
}

static REPEAT_WORDS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(every|each|daily|weekly|monthly|yearly|annually)\b").unwrap()
});
static END_WORDS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(until|ending|ends|for \d+|starting|from)\b").unwrap());
static RULE_END: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(UNTIL|COUNT)=").unwrap());
static TIMED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\d(:\d{2})?\s*(am|pm)\b|\d{1,2}:\d{2}|\bnoon\b").unwrap());

/// A date written in words, as Todoist exports them ("every monday", "Oct 20 2026 15:00"): read
/// with capture's own reader (TV-U14), so a repeat lands only where Moduo's repeats can follow it
/// (TV-D12); anything it can't read whole is kept as text.
pub fn words_due(value: &str, now: &ZonedDateTime) -> WordsDue {
    let v = value.trim();
    if v.is_empty() {
        return WordsDue::None;
    }
    if let Some(day) = iso_day(v).filter(|_| DATE_ONLY.is_match(v)) {
        return WordsDue::Date {
            due: DueParts {
                due_on: day,
                due_time: None,
            },
            recurrence: None,
        };
    }
    let parsed = parse_capture(v, now, &CaptureParseOptions::default());
    let repeat = REPEAT_WORDS.is_match(v);
    // Read whole or not at all: words outside what the reader recognised mean part of it was
    // missed ("every 3rd workday"), and an end the rule doesn't carry would repeat for ever.
    if !parsed.matched || parsed.unparsed_recurrence || !covers_all(v, &parsed.spans) {
        return WordsDue::Text { repeat };
    }
    if parsed
        .recurrence
        .as_ref()
        .is_some_and(|r| END_WORDS.is_match(v) && !RULE_END.is_match(&r.rrule))
    {
        return WordsDue::Text { repeat: true };
    }
    if repeat && parsed.recurrence.is_none() {
        return WordsDue::Text { repeat: true };
    }
    let Some(at) = parsed
        .scheduled_at
        .clone()
        .or_else(|| {
            parsed
                .recurrence
                .as_ref()
                .map(|r| r.next_occurrence.clone())
        })
        .or_else(|| parsed.due_date.clone())
    else {
        return WordsDue::Text { repeat };
    };
    let timed = parsed.scheduled_at.is_some() || (parsed.recurrence.is_some() && TIMED.is_match(v));
    WordsDue::Date {
        due: DueParts {
            due_on: at.date().to_string(),
            due_time: timed.then(|| format!("{:02}:{:02}", at.hour(), at.minute())),
        },
        recurrence: parsed.recurrence.as_ref().map(|r| Box::new(r.to_rule())),
    }
}

/// Whether the recognised spans cover every non-space character.
fn covers_all(text: &str, spans: &[(usize, usize)]) -> bool {
    text.char_indices()
        .filter(|(_, c)| !c.is_whitespace())
        .all(|(i, _)| spans.iter().any(|&(a, b)| i >= a && i < b))
}
